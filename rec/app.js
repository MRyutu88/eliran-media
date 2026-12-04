// The recording page flow (docs/phone_recording.md, docs/rec/live.md): pick VRM (once, kept in IndexedDB) -> camera +
// mic -> live tracking -> record a take (start/stop, up to MAX_MS) = the video + a performance file (take.js). The rest
// lives in its own module: the takes list and result sheet (takes.js), "נגן מחדש" (replay.js), "⚙ הגדרות"
// (settings.js), the editor and its offline render (editor.js, render.js), IndexedDB (store.js). This file wires them
// together and runs the page loop. Text in Hebrew; values from files are set with textContent.
import { $, fmt, toggle, stamp } from "./ui.js";
import { createStage } from "./avatar.js";
import { createTracker } from "./tracking.js";
import { FaceRig } from "./mapping.js";
import { startRecording, pickType, frameDrawn } from "./recorder.js";
import { TakeWriter } from "./take.js";
import { createEditor } from "./editor.js";
import { BodyRig, loadSettings } from "./body.js";
import { loadVoice, createLiveVoice } from "./voice.js";
import { saveModel, readModel, allTakes, putTake, putMedia, getMedia, gcMedia } from "./store.js";
import { createTakes } from "./takes.js";
import { createReplayer } from "./replay.js";
import { createSettings } from "./settings.js";

// Must match <meta name="rec-version"> in index.html. A different value = the phone mixed cached files from two
// versions: reload once with a fresh URL (index.html then comes fresh and asks for matching files).
const REC_VERSION = "11";
if (document.querySelector('meta[name="rec-version"]')?.content !== REC_VERSION) {
  const key = "rec-reload-" + REC_VERSION;
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, "1");
    location.replace(location.pathname + "?r=" + Date.now());
  }
  throw new Error("stale index.html");
}
const MAX_MS = 90_000; // longest take (25.11: 90 s until the user decides otherwise)
const ui = {
  view: $("view"), cam: $("cam"), status: $("status"), fps: $("fps"), dot: $("rec-dot"), hint: $("hint"),
  pick: $("pick"), input: $("pick-input"), start: $("start"), record: $("record"), chips: $("chips"),
  micRetry: $("mic-retry"), mirror: $("t-mirror"), showCam: $("t-cam"), fBody: $("f-body"), fClose: $("f-close"),
  calib: $("calib"), swap: $("swap"), takesBtn: $("takes-btn"),
};

function say(text, bad = false) {
  ui.status.hidden = !text;
  ui.status.textContent = text || "";
  ui.status.classList.toggle("bad", bad);
}
function show(...els) { for (const el of [ui.pick, ui.start, ui.record]) el.hidden = !els.includes(el); }
let shown = []; // the main button for the live flow, restored when a replay closes
function showMain(...els) { shown = els; if (!replayer?.active) show(...els); }

// ---- state ------------------------------------------------------------------------------------------------
const stage = createStage(ui.view);
let rig = null, tracker = null, media = null, wake = null, busy = false, modelInfo = null;
let take = null, liveRec = null; // the take being recorded: TakeWriter + recorder controller
let body = null;                 // BodyRig (body.js) on the loaded model, for live and replay
let actx = null;                 // one AudioContext for the live voice, replay, the editor and the voice test
const getAudio = () => (actx ??= new AudioContext());
const bodySettings = loadSettings(); // "⚙ הגדרות"; changed in place, so every rig that holds it sees changes at once
const voiceSettings = loadVoice();   // "⚙ הגדרות" -> "🎤 קול" (voice.js); also changed in place
let liveVoice = null;                // the live mic chain (voice.js createLiveVoice): its track goes into the video
const stats = { frames: 0, dets: 0, detMs: 0, t: performance.now(), face: false };
// For local tests. __rec.trace = [] collects {src, t, target, head} after every face update (live while recording,
// and in replay), to compare the two.
window.__rec = { stage, get body() { return body; }, bodySettings, voiceSettings, get presets() { return settings.presets; }, get liveVoice() { return liveVoice; }, get rig() { return rig; }, get tracker() { return tracker; }, get replay() { return replayer.state; }, stats, trace: null };
const trace = (src, r, t) => window.__rec.trace?.push({ src, t, target: { ...r.target }, head: { ...r.head } });

// ---- the parts in their own modules ---------------------------------------------------------------------------
const takes = createTakes({ say, startReplay: (t) => startReplay(t), openEditor: (t) => openEditor(t) });
const replayer = createReplayer({
  stage, view: ui.view, getBody: () => body, getAudio, voiceSettings, say, trace,
  hideMain: () => show(), restoreMain: () => show(...shown), storeTake: takes.storeTake, openResult: takes.openResult,
});
const settings = createSettings({
  bodySettings, voiceSettings, say, getAudio, isRecording: () => !!liveRec, getLiveVoice: () => liveVoice, micTrack: () => micTrack(),
  reopenMic: () => reopenMic(), onBodyChanged: () => editor.bodyChanged(), onVoiceChanged: () => editor.voiceChanged(),
});
const editor = createEditor({
  stage, getAudio, putTake, storeTake: takes.storeTake, openResult: takes.openResult, say, bodySettings, voiceSettings,
  openSettings: settings.open,
  media: { put: putMedia, get: getMedia },
  onClose: (saved) => {
    gcMedia();
    if (media) keepAwake();
    takes.countDrafts();
    if (saved) { say("📝 הטיוטה נשמרה. חוזרים אליה מ-🎞 הקלטות, ומרנדרים כשמוכנים."); setTimeout(() => say(""), 3500); }
  },
});
function startReplay(t) { if (!liveRec) replayer.start(t); }
function openEditor(t) {
  if (!stage.vrm || liveRec) return;
  replayer.stop();
  editor.open(t);
}

async function loadModel(blob, name) {
  say("טוען את אלירן…");
  try {
    const buf = await blob.arrayBuffer();
    const vrm = await stage.load(buf);
    const mirror = rig ? rig.mirror : true;
    rig = new FaceRig(vrm);
    rig.mirror = mirror;
    body = new BodyRig(vrm, stage, bodySettings);
    modelInfo = { name: name || "VRM", bytes: blob.size, expressions: Object.keys(vrm.expressionManager.expressionMap), driven: rig.driven };
    ui.chips.hidden = false;
    if (media) { showMain(ui.record); say(""); } else { showMain(ui.start); say(""); }
    ui.hint.hidden = false;
    ui.hint.textContent = `מודל: ${name || "VRM"} · ${(blob.size / 1e6).toFixed(1)}MB · ${rig.driven.length} הבעות מחוברות`;
    return true;
  } catch (e) {
    console.error(e);
    say(e.message === "not-vrm" ? "הקובץ הזה לא VRM. צריך קובץ ‎.vrm‎ של אלירן." : "לא הצלחתי לטעון את המודל.", true);
    showMain(ui.pick);
    return false;
  }
}

ui.pick.onclick = ui.swap.onclick = () => ui.input.click();
ui.input.onchange = async () => {
  const file = ui.input.files?.[0];
  ui.input.value = "";
  if (!file) return;
  if (await loadModel(file, file.name)) {
    try { await saveModel(file); navigator.storage?.persist?.(); } catch (e) { console.warn("could not keep the model", e); }
  }
};

// ---- camera, mic, tracking ----------------------------------------------------------------------------------
// Camera and mic are asked for separately (25.11, phone bug): one combined call fails as a whole when only the mic is
// refused (site setting, or Chrome has no Android microphone permission), and the page then said "no permission"
// although the camera was allowed. Now a refused mic means recording without sound, and every error names the device.
const VIDEO = { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } };
const HOWTO = {
  camera: "בכרום: לחיצה על הסמל שליד הכתובת, \"הרשאות\", ולאפשר מצלמה. אם זה לא עוזר: הגדרות הטלפון, אפליקציות, Chrome, הרשאות, מצלמה.",
  mic: "בכרום: לחיצה על הסמל שליד הכתובת, \"הרשאות\", ולאפשר מיקרופון. אם זה לא עוזר: הגדרות הטלפון, אפליקציות, Chrome, הרשאות, מיקרופון.",
};
function deviceError(device, e) {
  const name = e?.name || "Error", what = device === "camera" ? "למצלמה" : "למיקרופון";
  if (name === "NotAllowedError" || name === "SecurityError") return `אין הרשאה ${what} (${name}). ${HOWTO[device]}`;
  if (name === "NotFoundError" || name === "OverconstrainedError") return `לא נמצא${device === "camera" ? "ה מצלמה" : " מיקרופון"} (${name}).`;
  if (name === "NotReadableError" || name === "AbortError") return `${device === "camera" ? "המצלמה תפוסה" : "המיקרופון תפוס"} באפליקציה אחרת (${name}). לסגור אותה ולנסות שוב.`;
  return `לא הצלחתי להפעיל ${device === "camera" ? "את המצלמה" : "את המיקרופון"} (${name}).`;
}
let micError = null;
// The mic without echo cancellation and auto gain (both colour the voice; the level is set in voice.js), noise
// suppression as set in "🎤 קול". Then the live chain (voice changer + clean-up) for the recorded video.
const micTrack = () => media?.getAudioTracks()[0] ?? null;
async function openMic() {
  for (const t of media.getAudioTracks()) { t.stop(); media.removeTrack(t); }
  liveVoice?.close(); liveVoice = null;
  try {
    const a = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, autoGainControl: false, noiseSuppression: voiceSettings.clean, channelCount: 1 } });
    for (const t of a.getAudioTracks()) media.addTrack(t);
    micError = null;
  } catch (e) {
    console.warn("mic", e);
    micError = e;
  }
  if (micTrack()) {
    try {
      const ac = getAudio();
      await ac.resume();
      liveVoice = await createLiveVoice(ac, micTrack(), voiceSettings);
      liveVoice.monitor(settings.monitorOn);
    } catch (e) { console.warn("live voice chain", e); liveVoice = null; }
  }
  showMicState();
}
function showMicState() {
  ui.micRetry.hidden = !micError;
  if (!liveRec) ui.record.textContent = `● התחל הקלטה${micError ? " (בלי קול)" : ""}`;
  if (micError) { ui.hint.hidden = false; ui.hint.textContent = "מקליט בלי קול: " + deviceError("mic", micError); }
}

ui.start.onclick = async () => {
  if (busy) return;
  busy = true;
  ui.start.disabled = true;
  let step = "camera";
  try {
    if (!media) {
      say("מבקש גישה למצלמה…");
      media = await navigator.mediaDevices.getUserMedia({ video: VIDEO });
      step = "mic";
      say("מבקש גישה למיקרופון…");
      await openMic();
      step = "camera";
      ui.cam.srcObject = media;
      await ui.cam.play().catch((e) => console.warn("preview play", e)); // muted, so this should not block
    }
    step = "tracker";
    say("טוען מעקב פנים… (בפעם הראשונה כמה שניות)");
    tracker = await createTracker();
    say("");
    showMain(ui.record);
    showMicState();
    keepAwake();
  } catch (e) {
    console.error(step, e);
    if (step === "tracker") {
      say(`המצלמה עובדת, אבל מעקב הפנים לא נטען (${e?.name || "Error"}). לבדוק חיבור לאינטרנט וללחוץ שוב.`, true);
    } else {
      media?.getTracks().forEach((t) => t.stop());
      media = null;
      say(deviceError("camera", e), true);
    }
  } finally {
    busy = false;
    ui.start.disabled = false;
  }
};
ui.micRetry.onclick = async () => {
  if (busy || !media) return;
  busy = true;
  await openMic();
  busy = false;
  if (!micError) { ui.hint.textContent = "המיקרופון עובד ✓"; }
};

async function keepAwake() {
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not critical */ }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && media) keepAwake(); });
async function reopenMic() {
  if (!media || liveRec || busy) return;
  busy = true;
  await openMic();
  busy = false;
}

// ---- toggles ------------------------------------------------------------------------------------------------
// Changes during a take are written to the performance file as events (take.js), so a replay follows them.
ui.mirror.onclick = () => {
  if (!rig || replayer.active) return;
  rig.mirror = toggle(ui.mirror, !rig.mirror);
  take?.event("mirror", { value: rig.mirror });
};
ui.showCam.onclick = () => { ui.cam.hidden = !toggle(ui.showCam, ui.cam.hidden); };
function setFrame(mode) {
  stage.frame(mode);
  toggle(ui.fBody, mode === "body"); toggle(ui.fClose, mode === "close");
  if (!replayer.active) take?.event("frame", { value: mode });
}
ui.fBody.onclick = () => setFrame("body");
ui.fClose.onclick = () => setFrame("close");
ui.calib.onclick = () => {
  if (replayer.active) return;
  if (!rig?.raw) { say("לא רואה פנים כרגע. הסתכל ישר למצלמה עם פנים רגילות ונסה שוב.", true); setTimeout(() => say(""), 2500); return; }
  rig.calibrate();
  take?.event("calib", { offset: { ...rig.offset }, base: { ...rig.base }, offsetPos: rig.offsetPos && { ...rig.offsetPos } });
  say("כויל ✓ הפנים האלה הן עכשיו \"רגיל\""); setTimeout(() => say(""), 1500);
};

// ---- record a take ------------------------------------------------------------------------------------------
// Start/stop (stops by itself at MAX_MS). Each take = the regular video + a performance file, kept in IndexedDB.
function takeInfo() {
  return {
    settings: { mirror: rig.mirror, framing: stage.framing, calibration: { offset: { ...rig.offset }, base: { ...rig.base }, offsetPos: rig.offsetPos && { ...rig.offsetPos } } },
    body: JSON.parse(JSON.stringify(bodySettings)),
    voice: { ...JSON.parse(JSON.stringify(voiceSettings)), live: !!liveVoice?.fx },
    model: modelInfo,
    tracker: { lib: "@mediapipe/tasks-vision@1.2.3", delegate: tracker?.delegate, video: { w: ui.cam.videoWidth, h: ui.cam.videoHeight } },
    stage: { w: ui.view.width, h: ui.view.height, fov: stage.camera.fov, framing: stage.framing },
  };
}
function lockUi(on) {
  for (const b of [ui.swap, ui.takesBtn, ui.micRetry]) b.disabled = on; // "⚙ הגדרות" stays open: it is the look, not the take
}

ui.record.onclick = async () => {
  if (liveRec) { liveRec.stop(); return; }
  if (busy || !media || !rig) return;
  let ctl;
  try {
    // the video gets the processed voice; the performance file the raw mic (so the voice can be changed later)
    ctl = startRecording(ui.view, liveVoice?.track ?? micTrack(), {
      maxMs: MAX_MS, separateAudio: true, rawTrack: micTrack(),
      onTick: (ms) => { ui.dot.textContent = `● ${fmt(ms)} / ${fmt(MAX_MS)}`; ui.record.textContent = `■ עצור (${fmt(ms)})`; },
    });
  } catch (e) {
    console.error(e);
    say("ההקלטה נכשלה בדפדפן הזה.", true);
    return;
  }
  busy = true;
  take = new TakeWriter(ctl.t0, rig, takeInfo());
  liveRec = ctl;
  lockUi(true);
  ui.record.classList.add("rec");
  ui.record.textContent = "■ עצור (0:00)";
  ui.dot.textContent = `● 0:00 / ${fmt(MAX_MS)}`;
  ui.dot.hidden = false;
  try {
    const out = await ctl.done;
    const writer = take;
    take = null;
    say("שומר…");
    const perf = await writer.finish(out);
    const at = Date.now(), base = `eliran-${stamp(new Date(at))}`;
    let n = 1;
    try { n = (await allTakes()).filter((t) => t.kind === "live").length + 1; } catch { /* name only */ }
    const rec = {
      id: String(at), name: `הקלטה ${n}`, base, at, ms: out.ms, kind: "live",
      video: out.video.blob, videoType: out.video.type, perf, dets: writer.frames.length, audio: !!out.audio,
    };
    await takes.storeTake(rec);
    say("");
    takes.openResult(rec);
  } catch (e) {
    console.error(e);
    say("ההקלטה נכשלה בדפדפן הזה.", true);
  } finally {
    take = null; liveRec = null; busy = false;
    lockUi(false);
    ui.dot.hidden = true;
    ui.record.classList.remove("rec");
    showMicState();
  }
};

// ---- the loop -----------------------------------------------------------------------------------------------
let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (editor.rendering) { requestAnimationFrame(loop); return; } // the offline render owns the stage
  if (editor.active) {
    editor.tick();
  } else if (replayer.active) {
    replayer.tick(now, dt); // the file drives the rig; the camera is not read
  } else {
    if (tracker && rig) {
      const r = tracker.detect(ui.cam);
      if (r) {
        stats.dets++; stats.detMs += r.ms; stats.face = !!r.face;
        if (r.face) window.__rec.shapes = r.face.shapes;
        rig.update(r.face, now);
        if (take) { take.det(now, r.face); if (r.face) trace("live", rig, now - take.t0); }
      }
    }
    rig?.apply(dt, now);
    if (rig && body) { body.update(BodyRig.input(rig), now); body.write(); }
  }
  stage.render(dt);
  if (editor.active) editor.drawn(); // the 2D layers (background, images) around Eliran
  frameDrawn();
  take?.frame(now);
  stats.frames++;
  if (now - stats.t >= 1000) {
    const sec = (now - stats.t) / 1000, fps = stats.frames / sec, tps = stats.dets / sec;
    const ms = stats.dets ? stats.detMs / stats.dets : 0;
    const cls = (v) => (v >= 24 ? "" : v >= 15 ? "warn" : "bad");
    ui.fps.innerHTML = `<span class="${cls(fps)}">render <b>${fps.toFixed(0)}</b></span> · ` +
      (editor.active ? "editor" : replayer.active ? "replay" : tracker ? `<span class="${cls(tps)}">face <b>${tps.toFixed(0)}</b></span> · ${ms.toFixed(0)}ms ${tracker.delegate}` +
        (stats.face ? "" : ` · <span class="warn">no face</span>`) : "tracking off");
    window.__rec.fps = { render: fps, face: tps, ms };
    stats.frames = stats.dets = stats.detMs = 0; stats.t = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.__recBooted = true; // index.html boot guard

// ---- boot ---------------------------------------------------------------------------------------------------
(async () => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    say("הדף צריך לרוץ ב-https כדי לגשת למצלמה.", true);
  }
  if (pickType() === null) ui.hint.textContent = "הדפדפן הזה לא יודע להקליט וידאו.";
  // WhatsApp / Instagram / Facebook / Gmail open links in their own WebView, which usually blocks the camera.
  if (/; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\//.test(navigator.userAgent)) {
    say("הדף נפתח בתוך אפליקציה, ושם המצלמה בדרך כלל חסומה. לפתוח ב-Chrome: בתפריט ⋮ לבחור \"פתיחה ב-Chrome\" (או להעתיק את הקישור ל-Chrome).", true);
    window.__rec.inApp = true;
    return;
  }
  let saved = null;
  try { saved = await readModel(); } catch (e) {
    console.warn(e);
    if (e?.message === "blocked") {
      say("הדף פתוח גם בלשונית אחרת עם גרסה ישנה. לסגור את הלשוניות האחרות של הדף ולרענן.", true);
      return;
    }
  }
  takes.countDrafts();
  if (saved?.blob) await loadModel(saved.blob, saved.name);
  else { say("בפעם הראשונה: בוחרים את קובץ ה-VRM של אלירן. הוא נשאר רק בטלפון ולא עולה לשום מקום."); showMain(ui.pick); }
})();
