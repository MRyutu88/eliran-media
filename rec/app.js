// The recording page flow (docs/phone_recording.md): pick VRM (once, kept in IndexedDB) -> camera + mic ->
// live tracking -> record a take (start/stop, up to MAX_MS) = the video + a performance file (take.js) -> takes list
// (play, share, save, delete) -> "נגן מחדש" drives Eliran from the file, and can record that to a new video ->
// "ערוך" opens the timeline editor on the take (editor.js), which renders the edit offline to an MP4 (render.js).
// Text in Hebrew; values from files are set with textContent.
import { createStage } from "./avatar.js";
import { createTracker } from "./tracking.js";
import { FaceRig } from "./mapping.js";
import { startRecording, pickType, frameDrawn } from "./recorder.js";
import { TakeWriter, readTake, createReplay, appendTake, EXT } from "./take.js";
import { checkEdit, newEdit, seedEdit, redoEdit, moreEdit } from "./edit.js";
import { createEditor } from "./editor.js";
import { mediaIds } from "./layers.js";
import { BodyRig, GROUPS, DEFAULTS, loadSettings, saveSettings, loadPresets, savePresets, checkPresets, buryPreset, checkSettings, sameSettings, PRESET_FILE } from "./body.js";
import { createStudio } from "./studio.js";
import { createAssets } from "./assets.js";
import { createCloud } from "./cloud.js";
import { createTicket } from "./ticket.js";
import { desk, initDesk } from "./desk.js";
import { createPC } from "./pc.js";
import { loadSounds } from "./sfx.js";
import { loadTitles, saveTitles } from "./titles.js";
import { loadReacts, saveReacts } from "./reacts.js";
import { loadGrads, saveGrads } from "./grads.js";
import { applyGradients } from "./look.js";
import { buildGradients } from "./gradui.js";
import { html as iconHtml } from "./ui_icons.js";
import { VOICE_PRESETS, VOICE_DEFAULTS, checkVoice, loadVoice, saveVoice, applyPreset, presetOf, processVoice, createLiveVoice, workletSupported } from "./voice.js";

// The one version number is <meta name="rec-version"> in index.html; its import map loads every local file as ?v=N.
// This file and its imports must carry that N. If not (a cached file from another version, or a browser that ignored
// the import map), reload once with a fresh URL (index.html then comes fresh and asks for matching files).
const REC_VERSION = document.querySelector('meta[name="rec-version"]')?.content;
const vOf = (u) => new URL(u, location.href).searchParams.get("v");
if (!REC_VERSION || vOf(import.meta.url) !== REC_VERSION || (import.meta.resolve && vOf(import.meta.resolve("./avatar.js")) !== REC_VERSION)) {
  const key = "rec-reload-" + REC_VERSION;
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, "1");
    location.replace(location.pathname + "?r=" + Date.now());
  }
  throw new Error("stale index.html");
}
const MAX_MS = 300_000; // longest take: 5 minutes since version 13 (studio plan, session 3; the render streams the MP4)
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const $ = (id) => document.getElementById(id);
// session 5: the line icons of the page (<i data-i="name"> in index.html -> the svg of ui_icons.js)
for (const i of document.querySelectorAll("i[data-i]")) i.outerHTML = iconHtml(i.dataset.i);
const ui = {
  view: $("view"), cam: $("cam"), status: $("status"), fps: $("fps"), dot: $("rec-dot"), hint: $("hint"),
  pick: $("pick"), input: $("pick-input"), start: $("start"), record: $("record"), chips: $("chips"),
  redoBar: $("redo-bar"), redoText: $("redo-text"), redoCancel: $("redo-cancel"),
  recCtl: $("rec-ctl"), recPause: $("rec-pause"), recRetake: $("rec-retake"), recGhost: $("rec-ghost-btn"),
  ghost: $("rec-ghost"), count: $("rec-count"),
  micRetry: $("mic-retry"), mirror: $("t-mirror"), showCam: $("t-cam"), fBody: $("f-body"), fClose: $("f-close"),
  calib: $("calib"), swap: $("swap"), devices: $("devices"), camSel: $("cam-sel"), micSel: $("mic-sel"), install: $("install"), importBtn: $("takes-import"), importPick: $("takes-pick"), takesBtn: $("takes-btn"), setBtn: $("set-btn"),
  set: $("settings"), setList: $("set-list"), setClose: $("set-close"), setReset: $("set-reset"),
  tabBody: $("tab-body"), tabVoice: $("tab-voice"), tabStudio: $("tab-studio"), tabGrads: $("tab-grads"), presetInput: $("preset-input"), resultNote: $("result-note"),
  result: $("result"), playback: $("playback"), meta: $("meta"), share: $("share"), save: $("save"), savePerf: $("save-perf"),
  resultReplay: $("result-replay"), resultEdit: $("result-edit"), resultMore: $("result-more"), again: $("again"), resultName: $("result-name"), resultDel: $("result-del"),
  takes: $("takes"), takesList: $("takes-list"), takesClose: $("takes-close"), takesNote: $("takes-note"),
  rpBar: $("replay-bar"), rpTitle: $("rp-title"), rpAgain: $("rp-again"), rpRec: $("rp-rec"), rpStop: $("rp-stop"),
};

function say(text, bad = false) {
  ui.status.hidden = !text;
  ui.status.textContent = text || "";
  ui.status.classList.toggle("bad", bad);
}
function show(...els) { for (const el of [ui.pick, ui.start, ui.record]) el.hidden = !els.includes(el); }
let shown = []; // the main button for the live flow, restored when a replay closes
function showMain(...els) { shown = els; if (!rp) show(...els); }

// ---- the model file, kept on this phone only -------------------------------------------------------------
// Version 2 (25.11) adds "takes": {id, name, base, at, ms, kind: "live"|"replay"|"render", from?, video, videoType, perf,
// dets, audio, edit? (edit.js, saved by the editor), render? ({w, h, fps, ss, codec, audio, secs} of a rendered take)}.
const DB = "eliran-rec", STORE = "files", TAKES = "takes";
function idb(mode, fn, store = STORE) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 2);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(TAKES)) db.createObjectStore(TAKES, { keyPath: "id" });
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("blocked"));
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => { db.close(); resolve(req?.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
const saveModel = (file) => idb("readwrite", (s) => s.put({ blob: file, name: file.name, at: Date.now() }, "vrm"));
const readModel = () => idb("readonly", (s) => s.get("vrm"));
// version 40: a save of a cloud take also goes up to the cloud a few seconds later (cloud.js touched); the cloud itself
// writes with putTakeRaw.
const putTakeRaw = (t) => idb("readwrite", (s) => s.put(t), TAKES);
let cloudTouched = () => {};
const putTake = (t) => putTakeRaw(t).then((r) => { try { cloudTouched(t.id); } catch (e) { console.warn("cloud", e); } return r; });
const getTake = (id) => idb("readonly", (s) => s.get(id), TAKES);
const allTakes = async () => ((await idb("readonly", (s) => s.getAll(), TAKES)) || []).sort((a, b) => b.at - a.at);
const delTake = (id) => idb("readwrite", (s) => s.delete(id), TAKES);
// Images for the editor (layers.js), version 7: in the same "files" store under "media:<id>" (no database upgrade):
// {id, blob, name, type, w, h, at} (+ kind: "video", ms since version 8). They stay while any take's edit uses them (gcMedia after a delete / editor close).
const putMedia = (m) => idb("readwrite", (s) => s.put(m, "media:" + m.id));
const getMedia = (id) => idb("readonly", (s) => s.get("media:" + id));
async function gcMedia() {
  try {
    const used = new Set();
    for (const t of await allTakes()) for (const id of mediaIds(t.edit)) used.add(id);
    // version 23: the user's sounds ("שלי" in the sound panel) and the sounds of their title presets stay too
    for (const x of loadSounds()) used.add(x.id.slice(6));
    for (const p of loadTitles().list) for (const x of p.sfx) if (x.snd.startsWith("media:")) used.add(x.snd.slice(6));
    for (const p of loadReacts().list) if (p.img) used.add(p.img); // version 33: the pictures of saved reactions
    const keys = (await idb("readonly", (s) => s.getAllKeys())) || [];
    const drop = keys.filter((k) => typeof k === "string" && k.startsWith("media:") && !used.has(k.slice(6)));
    if (drop.length) await idb("readwrite", (s) => { for (const k of drop) s.delete(k); });
    window.__rec.mediaGc = { kept: used.size, dropped: drop.length };
  } catch (e) { console.warn("media gc", e); }
}

// ---- state ------------------------------------------------------------------------------------------------
const stage = createStage(ui.view);
let rig = null, tracker = null, media = null, wake = null, busy = false, lastUrl = null, current = null, modelInfo = null;
let take = null, liveRec = null; // the take being recorded: TakeWriter + recorder controller
let rp = null;                   // replay state (startReplay)
let body = null;                 // BodyRig (body.js) on the loaded model, for live and replay
const bodySettings = loadSettings(); // "⚙ הגדרות"; changed in place, so every rig that holds it sees changes at once
const voiceSettings = loadVoice();   // "⚙ הגדרות" -> "🎤 קול" (voice.js); also changed in place
let presets = loadPresets();         // motion presets (body.js)
applyGradients(loadGrads());         // session 7: the shared gradients (grads.js) into look.js CATS, before anything draws
let liveVoice = null;                // the live mic chain (voice.js createLiveVoice): its track goes into the video
let monitorOn = false;               // "🎧 לשמוע בזמן אמת"
const stats = { frames: 0, dets: 0, detMs: 0, t: performance.now(), face: false };
// For local tests. __rec.trace = [] collects {src, t, target, head} after every face update (live while recording,
// and in replay), to compare the two.
window.__rec = { stage, get body() { return body; }, bodySettings, voiceSettings, get presets() { return presets; }, get liveVoice() { return liveVoice; }, get rig() { return rig; }, get liveRec() { return liveRec; }, get tracker() { return tracker; }, get replay() { return rp; }, stats, trace: null };
const trace = (src, r, t) => window.__rec.trace?.push({ src, t, target: { ...r.target }, head: { ...r.head } });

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
    document.body.classList.add("ready"); // the live row's side buttons (הקלטות, כייל)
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
if (desk()) { // on a computer the second step is in Windows
  HOWTO.camera = "בכרום: לחיצה על הסמל שליד הכתובת ולאפשר מצלמה. אם זה לא עוזר: הגדרות Windows, פרטיות, מצלמה.";
  HOWTO.mic = "בכרום: לחיצה על הסמל שליד הכתובת ולאפשר מיקרופון. אם זה לא עוזר: הגדרות Windows, פרטיות, מיקרופון.";
}
function deviceError(device, e) {
  const name = e?.name || "Error", what = device === "camera" ? "למצלמה" : "למיקרופון";
  if (name === "NotAllowedError" || name === "SecurityError") return `אין הרשאה ${what} (${name}). ${HOWTO[device]}`;
  if (name === "NotFoundError" || name === "OverconstrainedError") return `לא נמצא${device === "camera" ? "ה מצלמה" : " מיקרופון"} (${name}).`;
  if (name === "NotReadableError" || name === "AbortError") return `${device === "camera" ? "המצלמה תפוסה" : "המיקרופון תפוס"} באפליקציה אחרת (${name}). לסגור אותה ולנסות שוב.`;
  return `לא הצלחתי להפעיל ${device === "camera" ? "את המצלמה" : "את המיקרופון"} (${name}).`;
}
let micError = null;
// Which camera and mic (the computer's pickers, #devices): {cam, mic} device ids, kept in this browser.
const DEV_KEY = "eliran-devices";
const chosen = (() => { try { return JSON.parse(localStorage.getItem(DEV_KEY) || "{}") || {}; } catch { return {}; } })();
// the chosen device when it is plugged in, else the browser's own choice
async function openDevice(kind, base) {
  const id = chosen[kind === "video" ? "cam" : "mic"];
  if (id) {
    try { return await navigator.mediaDevices.getUserMedia({ [kind]: { ...base, deviceId: { exact: id } } }); }
    catch (e) { if (e?.name !== "OverconstrainedError" && e?.name !== "NotFoundError") throw e; }
  }
  return navigator.mediaDevices.getUserMedia({ [kind]: base });
}
async function listDevices() {
  if (!desk() || !media) return;
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  for (const [sel, kind, track, name] of [[ui.camSel, "videoinput", media.getVideoTracks()[0], "מצלמה"], [ui.micSel, "audioinput", media.getAudioTracks()[0], "מיקרופון"]]) {
    const list = all.filter((d) => d.kind === kind && d.deviceId);
    sel.replaceChildren(...list.map((d, i) => new Option(d.label || `${name} ${i + 1}`, d.deviceId)));
    sel.value = track?.getSettings().deviceId || "";
    sel.disabled = list.length < 2;
  }
  ui.devices.hidden = false;
}
async function switchDevice(which, id) {
  if (busy || !media) return;
  busy = true;
  chosen[which] = id;
  localStorage.setItem(DEV_KEY, JSON.stringify(chosen));
  try {
    if (which === "mic") await openMic();
    else {
      for (const t of media.getVideoTracks()) { t.stop(); media.removeTrack(t); }
      const v = await openDevice("video", VIDEO);
      for (const t of v.getVideoTracks()) media.addTrack(t);
      ui.cam.srcObject = media;
      await ui.cam.play().catch((e) => console.warn("preview play", e));
      say("");
    }
  } catch (e) {
    console.warn("switch device", e);
    say(deviceError(which === "mic" ? "mic" : "camera", e), true);
  }
  busy = false;
  listDevices();
}
navigator.mediaDevices?.addEventListener?.("devicechange", () => listDevices());
// The mic without echo cancellation and auto gain (both colour the voice; the level is set in voice.js), noise
// suppression as set in "🎤 קול". Then the live chain (voice changer + clean-up) for the recorded video.
const micTrack = () => media?.getAudioTracks()[0] ?? null;
async function openMic() {
  for (const t of media.getAudioTracks()) { t.stop(); media.removeTrack(t); }
  liveVoice?.close(); liveVoice = null;
  try {
    const a = await openDevice("audio", { echoCancellation: false, autoGainControl: false, noiseSuppression: voiceSettings.clean, channelCount: 1 });
    for (const t of a.getAudioTracks()) media.addTrack(t);
    micError = null;
  } catch (e) {
    console.warn("mic", e);
    micError = e;
  }
  if (micTrack()) {
    try {
      actx ??= new AudioContext();
      await actx.resume();
      liveVoice = await createLiveVoice(actx, micTrack(), voiceSettings);
      liveVoice.monitor(monitorOn);
    } catch (e) { console.warn("live voice chain", e); liveVoice = null; }
  }
  showMicState();
}
function showMicState() {
  ui.micRetry.hidden = !micError;
  if (!liveRec) ui.record.textContent = `התחל הקלטה${micError ? " (בלי קול)" : ""}`;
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
      media = await openDevice("video", VIDEO);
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
    listDevices();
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

// ---- toggles ------------------------------------------------------------------------------------------------
// Changes during a take are written to the performance file as events (take.js), so a replay follows them.
function toggle(btn, on) { btn.setAttribute("aria-pressed", String(on)); return on; }
ui.mirror.onclick = () => {
  if (!rig || rp) return;
  rig.mirror = toggle(ui.mirror, !rig.mirror);
  take?.event("mirror", { value: rig.mirror });
};
ui.showCam.onclick = () => { ui.cam.hidden = !toggle(ui.showCam, ui.cam.hidden); };
function setFrame(mode) {
  stage.frame(mode);
  toggle(ui.fBody, mode === "body"); toggle(ui.fClose, mode === "close");
  if (!rp) take?.event("frame", { value: mode });
}
ui.fBody.onclick = () => setFrame("body");
ui.fClose.onclick = () => setFrame("close");
ui.calib.onclick = () => {
  if (rp) return;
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
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
// Mixed Hebrew/numbers/Latin parts joined with "·": each part isolated (FSI..PDI) so RTL does not reorder the dots.
const FSI = String.fromCharCode(0x2068), PDI = String.fromCharCode(0x2069);
const isolate = (parts) => parts.filter(Boolean).map((x) => FSI + x + PDI).join(" · ");
const niceDate = (at) => new Date(at).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
function lockUi(on) {
  for (const b of [ui.swap, ui.takesBtn, ui.micRetry, ui.camSel, ui.micSel]) b.disabled = on; // "⚙ הגדרות" stays open: it is the look, not the take
  if (!on) listDevices(); // a list of one stays disabled
}

// ---- recording in segments (version 19, docs/phone_recording.md "Pause, segments and retakes") ----------------
// "⏸ השהה" pauses both recorders and the performance file (the take clock stops; recorder.js), "● המשך" goes on after a
// 3-2-1 count, "↺ שוב" (while paused) throws the last segment away (kept in the file as a drop; the editor leaves it
// out and can bring it back) and records it again after the count. While paused the live tracking goes on, with a
// "ghost" over it: the last kept frame at 35%, to line the head and body up with it (a smaller jump to blend).
const snaps = { start: newSnap(), end: newSnap() };
let snapWant = null, countdown = null, ghostOn = true, ghostSrc = null;
let redoing = null; // version 21: {rec, info} while a take of the editor is recorded again (startRedo); info.more (v36) = "➕ הקלט המשך"
function newSnap() { const c = document.createElement("canvas"); c.width = 720; c.height = 1280; return c; }
// The WebGL canvas can only be copied right after a render: the loop calls takeSnap() then.
function takeSnap() {
  if (!snapWant) return;
  const { which, then } = snapWant;
  snapWant = null;
  const g = snaps[which].getContext("2d");
  g.clearRect(0, 0, 720, 1280); g.drawImage(ui.view, 0, 0, 720, 1280);
  then?.();
}
function showGhost(src) {
  ghostSrc = src;
  if (src) {
    const g = ui.ghost.getContext("2d");
    g.clearRect(0, 0, 720, 1280); g.drawImage(src, 0, 0);
    const r = ui.view.getBoundingClientRect(), s = ui.view.parentElement.getBoundingClientRect();
    Object.assign(ui.ghost.style, { left: `${r.left - s.left}px`, top: `${r.top - s.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  recUi();
}
const keptSegs = (c) => c.segments.filter((s) => !c.drops.some((d) => d.from === s.from)).length;
const segWord = (n) => (n === 1 ? "קטע אחד" : `${n} קטעים`);
function recUi() {
  const c = liveRec, paused = !!c?.paused;
  ui.recCtl.hidden = !c;
  document.body.classList.toggle("recording", !!c); // session 5: השהה · stop · שוב in the live row
  if (!c) { ui.ghost.hidden = !(redoing && ghostOn && ghostSrc); ui.count.hidden = true; return; }
  ui.recPause.textContent = paused ? "● המשך" : "⏸ השהה";
  ui.recPause.classList.toggle("main", paused);
  ui.recPause.disabled = !!countdown;
  ui.recRetake.hidden = !paused;
  ui.recRetake.disabled = !!countdown || !keptSegs(c);
  ui.recGhost.hidden = !paused;
  ui.recGhost.textContent = ghostOn ? "👻 רוח ✓" : "👻 רוח";
  ui.recGhost.setAttribute("aria-pressed", String(ghostOn));
  ui.ghost.hidden = !(paused && ghostOn && ghostSrc);
  recTick(c.elapsed());
}
function recTick(ms) {
  const c = liveRec;
  if (!c) return;
  const kept = keptSegs(c);
  ui.dot.textContent = c.paused ? `⏸ ${fmt(ms)} / ${fmt(MAX_MS)} · ${segWord(kept)}`
    : `● ${fmt(ms)} / ${fmt(MAX_MS)}${kept ? ` · קטע ${kept + 1}` : ""}`;
  ui.dot.classList.toggle("paused", c.paused);
  ui.record.textContent = `סיים (${fmt(ms)})`;
}
function pauseRec() {
  const c = liveRec;
  if (!c || c.paused || countdown) return;
  c.pause();
  snapWant = { which: "end", then: () => showGhost(snaps.end) };
  say("⏸ מושהה. אפשר להתכונן לקטע הבא; ההקלטה ממשיכה מאותה נקודה.");
  recUi();
}
function resumeRec() {
  const c = liveRec;
  if (!c || !c.paused || countdown) return;
  let n = 3;
  const step = () => {
    if (n <= 0) { finishCount(); return; }
    ui.count.textContent = String(n--);
    countdown.timer = setTimeout(step, 1000);
  };
  countdown = { timer: 0 };
  ui.count.hidden = false;
  say("");
  step();
  recUi();
}
function finishCount() {
  if (!countdown) return;
  clearTimeout(countdown.timer);
  countdown = null;
  ui.count.hidden = true;
  const c = liveRec;
  if (c?.paused) { c.resume(); snapWant = { which: "start" }; }
  ghostSrc = null;
  recUi();
}
function cancelCount() { if (countdown) { clearTimeout(countdown.timer); countdown = null; ui.count.hidden = true; } }
function retakeRec() {
  const c = liveRec;
  if (!c || !c.paused || countdown) return;
  if (!c.drop()) return;
  showGhost(snaps.start); // where the thrown-away segment started = the end of the last kept one
  resumeRec();
  say("↺ הקטע האחרון הוסר (אפשר להחזיר אותו בעורך). מקליטים אותו שוב.");
}
ui.recPause.onclick = () => (liveRec?.paused ? resumeRec() : pauseRec());
ui.recRetake.onclick = retakeRec;
ui.recGhost.onclick = () => { ghostOn = !ghostOn; recUi(); };
ui.count.onclick = finishCount; // a tap skips the count
addEventListener("resize", () => { if (ghostSrc && !ui.ghost.hidden) showGhost(ghostSrc); });

ui.record.onclick = async () => {
  if (liveRec) { cancelCount(); liveRec.stop(); return; }
  if (busy || !media || !rig) return;
  let ctl;
  try {
    // the video gets the processed voice; the performance file the raw mic (so the voice can be changed later)
    ctl = startRecording(ui.view, liveVoice?.track ?? micTrack(), {
      maxMs: MAX_MS, separateAudio: true, rawTrack: micTrack(),
      onTick: recTick,
    });
  } catch (e) {
    console.error(e);
    say("ההקלטה נכשלה בדפדפן הזה.", true);
    return;
  }
  busy = true;
  const redo = redoing; let reopen = null;
  if (redo) { redoing = null; ui.redoBar.hidden = true; ghostSrc = null; }
  take = new TakeWriter(ctl.t0, rig, takeInfo(), ctl.toTake);
  liveRec = ctl;
  lockUi(true);
  ui.record.classList.add("rec");
  ui.dot.hidden = false;
  ghostSrc = null; snapWant = { which: "start" };
  recUi();
  try {
    const out = await ctl.done;
    const writer = take;
    take = null;
    say("שומר…");
    const perf = await writer.finish(out);
    if (redo) reopen = await finishRedo(redo, perf); // version 21: appended to the take it replaces
    else {
      const at = Date.now(), base = `eliran-${stamp(new Date(at))}`;
      let n = 1;
      try { n = (await allTakes()).filter((t) => t.kind === "live").length + 1; } catch { /* name only */ }
      const rec = {
        id: String(at), name: `הקלטה ${n}`, base, at, ms: out.ms, kind: "live",
        video: out.video.blob, videoType: out.video.type, perf, dets: writer.frames.length, audio: !!out.audio,
        ...(out.segments.length > 1 || out.drops.length ? { segs: out.segments.length - out.drops.length, drops: out.drops.length } : {}),
        ...ticket.stamp(),
      };
      await storeTake(rec);
      say("");
      openResult(rec);
    }
  } catch (e) {
    console.error(e);
    say("ההקלטה נכשלה בדפדפן הזה.", true);
  } finally {
    take = null; liveRec = null; busy = false;
    cancelCount(); ghostSrc = null; recUi();
    lockUi(false);
    ui.dot.hidden = true;
    ui.dot.classList.remove("paused");
    ui.record.classList.remove("rec");
    showMicState();
  }
  if (reopen) { await openEditor(reopen.take); editor.selectTake(reopen.at); }
};

// ---- "🎙 הקלט מחדש" (version 21): a take of the editor recorded again --------------------------------------------
// The editor closes and the recording screen says which take is recorded again, with the ghost of Eliran at its
// start. "● התחל" records as usual (pause and "↺ שוב" too); at "■ סיים" the new recording is appended to the same
// performance file (take.js appendTake) and the edit plays it in place of the old take (edit.js redoEdit), and the
// editor opens on it. "✕ ביטול" goes back to the editor with nothing changed.
function startRedo(rec, info) {
  redoing = { rec, info };
  ui.redoText.textContent = info.end
    ? `➕ ממשיכים את ${rec.name || "ההקלטה"} מהסוף. הרוח = איפה שהיא נגמרה.`
    : info.more
    ? `➕ ממשיכים את ${rec.name || "ההקלטה"}: הטייק החדש ייכנס אחרי טייק ${info.n}. הרוח = איפה שהוא נגמר.`
    : `🎙 מקליטים מחדש את טייק ${info.n} (${fmt(info.to - info.from)}). הרוח = איפה שהוא התחיל.`;
  ui.redoBar.hidden = false;
  ghostOn = true;
  showGhost(info.ghost);
  say(info.more ? "כשמוכנים: ● התחל הקלטה. אפשר להשהות ולהמשיך כרגיל, ובסוף ■ סיים."
    : "כשמוכנים: ● התחל הקלטה. הטייק החדש ייכנס במקום הישן (הישן נשמר, אפשר לחזור אליו).");
  setTimeout(() => say(""), 6000);
}
ui.redoCancel.onclick = async () => {
  const r = redoing;
  if (!r || liveRec) return;
  redoing = null; ui.redoBar.hidden = true; ghostSrc = null; recUi(); say("");
  const t = (await allTakes()).find((x) => x.id === r.rec.id) || r.rec;
  if (r.info.end) openResult(t); else openEditor(t); // version 37: from the result sheet, back to it
};
async function finishRedo({ rec, info }, perf) {
  say("מחבר את הטייק החדש להקלטה…");
  const orig = (await allTakes()).find((t) => t.id === rec.id) || rec;
  const A = await readTake(orig.perf), B = await readTake(perf);
  const ac = new OfflineAudioContext(1, 1, 48000);
  const { blob, at, header } = await appendTake(A, B, async (b) => ac.decodeAudioData(await b.arrayBuffer()));
  let edit = null;
  try { edit = orig.edit ? checkEdit(structuredClone(orig.edit)) : null; } catch { edit = null; }
  if (!edit) { edit = newEdit(A); seedEdit(edit, A.header); }
  edit.takeMs ??= Math.round(A.header.durationMs);
  if (info.more) moreEdit(edit, info.from, at, B.header); // version 36: after that take, nothing replaced
  else redoEdit(edit, info, at, B.header);
  edit.updated = Date.now();
  const segs = header.segments.length - header.drops.length;
  Object.assign(orig, { perf: blob, ms: header.durationMs, dets: header.det.count, edit, audio: orig.audio || !!B.audio,
                        segs, drops: header.drops.length, ...(info.more ? { more: (orig.more || 0) + 1 } : { redone: (orig.redone || 0) + 1 }) });
  await putTake(orig);
  say(info.more ? "✓ ההמשך נוסף להקלטה." : "✓ הטייק החדש במקום הישן. הישן נשמר: בעורך, בפאנל של הטייק, \"⇄ החזר את הגרסה הקודמת\".");
  setTimeout(() => say(""), 6000);
  return { take: orig, at };
}

async function storeTake(rec) {
  try {
    await putTake(rec);
    navigator.storage?.persist?.();
    window.__rec.lastTake = { id: rec.id, ms: rec.ms, dets: rec.dets, perfBytes: rec.perf.size, videoBytes: rec.video.size, videoType: rec.videoType };
  } catch (e) {
    console.error("could not keep the take", e);
    say("לא הצלחתי לשמור את ההקלטה בטלפון (אין מקום?). אפשר עדיין לשמור אותה מכאן.", true);
  }
}

// ---- result sheet (a take: its video, share, save, performance file, replay) ---------------------------------
const extOf = (type) => (type.includes("mp4") ? "mp4" : "webm");
const videoFile = (t) => new File([t.video], `${t.base}.${extOf(t.videoType)}`, { type: t.videoType.split(";")[0] });
function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
function shareTake(t) {
  const f = videoFile(t);
  if (!(navigator.canShare && navigator.canShare({ files: [f] }))) { download(t.video, f.name); return; }
  navigator.share({ files: [f], title: "אלירן" }).catch((e) => {
    if (e?.name !== "AbortError") say("השיתוף לא נפתח. אפשר \"שמור\" ולשתף מהגלריה.", true);
  });
}
const savePerf = (t) => download(t.perf, `${t.base}.${EXT}`);

function openResult(t) {
  if (!t.video) return;
  current = t;
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(t.video);
  const f = videoFile(t);
  ui.playback.src = lastUrl;
  ui.save.href = lastUrl;
  ui.save.download = f.name;
  ui.resultName.value = t.name;
  ui.meta.textContent = isolate([fmt(t.ms), t.segs ? segWord(t.segs) : "", t.drops ? (t.drops === 1 ? "טייק אחד הוסר" : `${t.drops} טייקים הוסרו`) : "",
    `${(t.video.size / 1e6).toFixed(1)}MB`, t.audio ? "" : "בלי קול", t.videoType]);
  ui.share.hidden = !(navigator.canShare && navigator.canShare({ files: [f] }));
  ui.resultMore.hidden = t.kind === "render" || !t.perf;
  ui.resultNote.textContent = t.kind === "render"
    ? "✓ הסרטון הערוך נשמר ב-🎞 הקלטות. הטיוטה נשארת: אפשר לחזור לערוך ולרנדר שוב."
    : "✓ ההקלטה נשמרה ב-🎞 הקלטות (הגולמי, עם קובץ הביצוע). אפשר לערוך עכשיו או לחזור אליה אחר כך, ולרנדר רק כשמוכנים.";
  ui.result.hidden = false;
  ui.playback.play().catch(() => {});
  window.__rec.last = { size: t.video.size, type: t.videoType, ms: t.ms, name: f.name };
}
ui.share.onclick = () => current && shareTake(current);
ui.savePerf.onclick = () => current && savePerf(current);
ui.resultReplay.onclick = () => { if (current) { closeResult(); startReplay(current); } };
ui.resultEdit.onclick = () => { if (current) { closeResult(); openEditor(current); } };
// Version 37: "➕ הקלט המשך" on the result sheet = the recording goes on from its end (the same screen as in the editor,
// startRedo with info.end; edit.js moreEdit after the last take). The ghost = the video's last frame. At "■ סיים" the
// editor opens on the new take (the sheet's video stays the first recording; the whole thing comes from the render).
ui.resultMore.onclick = async () => {
  const t = current;
  if (!t?.perf || t.kind === "render") return;
  const ghost = await lastFrame(ui.playback, t.ms);
  closeResult();
  startRedo(t, { more: true, end: true, from: null, ghost });
};
// The video's last frame as a 720x1280 canvas (null when the browser will not give it within 1.5 s).
function lastFrame(v, ms) {
  return new Promise((res) => {
    let over = false;
    const finish = (ok) => {
      if (over) return; over = true;
      v.removeEventListener("seeked", onSeek);
      if (!ok || !v.videoWidth) return res(null);
      try { const c = document.createElement("canvas"); c.width = 720; c.height = 1280; c.getContext("2d").drawImage(v, 0, 0, 720, 1280); res(c); }
      catch { res(null); }
    };
    const onSeek = () => finish(true);
    v.addEventListener("seeked", onSeek);
    setTimeout(() => finish(!!v.videoWidth), 1500);
    v.pause();
    try { v.currentTime = Math.max(0, (Number.isFinite(v.duration) ? v.duration * 1000 : ms) / 1000 - 0.1); } catch { finish(false); }
  });
}
function closeResult() { if (document.activeElement === ui.resultName) ui.resultName.blur(); ui.playback.pause(); ui.result.hidden = true; }
ui.again.onclick = closeResult;
// Version 37: rename and delete right on the result sheet, without going through 🎞 הקלטות.
async function renameCurrent() {
  const t = current, n = ui.resultName.value.trim().slice(0, 60);
  if (!t) return;
  if (!n) { ui.resultName.value = t.name; return; }
  if (n === t.name) return;
  t.name = n;
  try { await putTake(t); } catch (e) { console.error("rename", e); say("לא הצלחתי לשמור את השם.", true); return; }
  if (!ui.takes.hidden) renderTakes();
  say("✓ השם נשמר."); setTimeout(() => say(""), 2000);
}
ui.resultName.onchange = renameCurrent;
ui.resultName.onkeydown = (e) => {
  if (e.key === "Enter") { e.preventDefault(); ui.resultName.blur(); }
  else if (e.key === "Escape") { e.preventDefault(); ui.resultName.value = current?.name || ""; ui.resultName.blur(); }
};
ui.resultDel.onclick = async () => {
  const t = current;
  if (!t || !confirm(`בטוח שאתה רוצה למחוק את "${t.name}"?\nאי אפשר לשחזר אותה.`)) return;
  try { await delTake(t.id); } catch (e) { console.error("delete", e); say("לא הצלחתי למחוק את ההקלטה.", true); return; }
  current = null;
  closeResult();
  ui.playback.removeAttribute("src"); ui.playback.load();
  if (lastUrl) { URL.revokeObjectURL(lastUrl); lastUrl = null; }
  countDrafts(); if (!ui.takes.hidden) renderTakes(); gcMedia();
  say("🗑 ההקלטה נמחקה."); setTimeout(() => say(""), 2500);
};

// ---- a performance file from outside (version 18): dragged in, picked, or from the PC's copy of a sent take ---------
// Becomes a take without a video of its own (video null): the editor, "נגן מחדש" and the render work from the file.
async function importTake(file, { id, name } = {}) {
  const data = await readTake(file); // throws when it is not a performance file
  const list = await allTakes();
  const same = list.find((t) => (id && t.id === id) || (!id && t.imported && t.perf.size === file.size && t.ms === data.header.durationMs));
  if (same) return same;
  const at = Date.now();
  const rec = {
    id: id || String(at), name: (name || file.name?.replace(/\.eliperf$/i, "") || "הקלטה מיובאת").slice(0, 60), base: `eliran-${stamp(new Date(at))}`,
    at, ms: Math.round(data.header.durationMs), kind: "live", imported: true, video: null, videoType: "video/mp4",
    perf: new Blob([file], { type: "application/octet-stream" }), dets: data.header.det.count, audio: !!data.audio,
  };
  await putTake(rec);
  navigator.storage?.persist?.();
  return rec;
}
async function importTakes(files) {
  const got = [];
  for (const f of files) {
    try { got.push(await importTake(f)); }
    catch (e) { console.warn("import", f.name, e); say(`${f.name}: זה לא קובץ ביצוע שאפשר לפתוח.`, true); setTimeout(() => say(""), 4000); }
  }
  if (!got.length) return;
  countDrafts();
  if (!ui.takes.hidden) renderTakes();
  if (got.length === 1 && stage.vrm && !editor.active && !liveRec) { ui.takes.hidden = true; openEditor(got[0]); return; }
  say(`✓ ${got.length === 1 ? "ההקלטה נוספה" : `${got.length} הקלטות נוספו`} ל-🎞 הקלטות.`);
  setTimeout(() => say(""), 3500);
}
ui.importBtn.onclick = () => ui.importPick.click();
ui.importPick.onchange = () => { const files = [...ui.importPick.files]; ui.importPick.value = ""; importTakes(files); };

// ---- takes list ---------------------------------------------------------------------------------------------
// Version 40: three tabs. "📱 בטלפון" / "💻 במחשב" = takes kept only in this browser (as before); "☁ ענן" = takes in
// the studio repo (cloud.js), the same on every device; "🎬 סטודיו" = takes sent to the PC's studio (studio.js).
const TAB_KEY = "eliran-takes-tab";
let takesTab = ["local", "cloud", "studio"].includes(localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) : "local";
function openTakes(tab) {
  if (tab) { takesTab = tab; try { localStorage.setItem(TAB_KEY, tab); } catch {} }
  ui.takes.hidden = false;
  renderTakes();
  if (cloud.connected()) cloud.refresh().then(() => { if (!ui.takes.hidden) renderTakes(); });
}
ui.takesBtn.onclick = () => openTakes();
ui.takesClose.onclick = () => { ui.takes.hidden = true; };
for (const b of document.querySelectorAll("#takes-tabs button")) b.onclick = () => openTakes(b.dataset.tab);
window.__rec.openTakes = openTakes; // the tests
function btn(text, fn, cls = "") {
  const b = document.createElement("button");
  b.textContent = text; b.onclick = fn; if (cls) b.className = cls;
  return b;
}
// A draft = a take with an edit that was not rendered since its last change (editor.js sets `exported` on render).
const isDraft = (t) => t.kind !== "render" && !!t.edit && !(t.exported >= (t.edit.updated || 0));
async function countDrafts() {
  let n = 0;
  try { n = (await allTakes()).filter(isDraft).length; } catch { /* label only */ }
  $("takes-n").textContent = n ? (n === 1 ? "טיוטה אחת" : `${n} טיוטות`) : "";
  return n;
}
// a take of this device that the cloud also has (it was put there, or it came down from there)
const inCloud = (id) => cloud.isCloud(id) || !!cloud.list?.some((x) => x.id === id);
const here = () => (desk() ? "במחשב" : "בטלפון"), there = () => (desk() ? "בטלפון" : "במחשב");
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}MB` : `${Math.max(1, Math.round(n / 1e3))}KB`);
async function renderTakes() {
  let list = [];
  try { list = await allTakes(); } catch (e) { console.error(e); }
  for (const b of document.querySelectorAll("#takes-tabs button")) {
    b.setAttribute("aria-pressed", String(b.dataset.tab === takesTab));
    if (b.dataset.tab === "local") b.textContent = desk() ? "💻 במחשב" : "📱 בטלפון";
  }
  ui.takesList.replaceChildren();
  ui.takesList.dataset.tab = takesTab;
  if (takesTab === "cloud") renderCloud(list);
  else if (takesTab === "studio") renderStudio(list);
  else renderLocal(list.filter((t) => !inCloud(t.id)));
  countDrafts();
}
const heading = (text) => { const h = document.createElement("h2"); h.textContent = text; ui.takesList.append(h); };
function renderLocal(list) {
  const drafts = list.filter(isDraft).sort((a, b) => (b.edit.updated || 0) - (a.edit.updated || 0)), rest = list.filter((t) => !isDraft(t));
  ui.takesNote.textContent = list.length
    ? `${list.length} הקלטות, שמורות רק ${here()} (בדפדפן הזה). "☁ לענן" = פתוחה גם ${there()}.${drafts.length ? ` ${drafts.length} טיוטות שעוד לא רונדרו.` : ""}`
    : `אין הקלטות ששמורות רק ${here()}. הקלטה חדשה נשמרת כאן.`;
  if (drafts.length) heading("📝 טיוטות (עריכה שעוד לא יצאה לווידאו)");
  drafts.forEach((t) => takeItem(t, true));
  if (drafts.length && rest.length) heading("כל ההקלטות");
  rest.forEach((t) => takeItem(t, false));
}
function takeHead(li, t, draft) {
  const head = document.createElement("div"), name = document.createElement("b");
  name.textContent = t.name;
  if (draft || (t.edit && t.kind !== "render")) {
    const b = document.createElement("span"); b.className = "badge" + (draft ? "" : " done");
    b.textContent = draft ? "📝 טיוטה" : "✓ יצא לווידאו";
    name.append(b);
  }
  head.append(name);
  li.append(head);
  return { head, name };
}
async function toCloud(t) {
  if (!cloud.connected()) {
    if (confirm("הענן נמצא בסטודיו: צריך לחבר אותו פעם אחת בכל מכשיר (⚙ הגדרות ← 🔗 סטודיו). לפתוח עכשיו?")) { ui.takes.hidden = true; openSettings("studio"); }
    return;
  }
  try {
    await cloud.upload(t);
    say(`☁ "${t.name}" בענן. ${there()}: 🎞 הקלטות ← ☁ ענן.`); setTimeout(() => say(""), 5000);
    openTakes("cloud");
  } catch (e) { console.error(e); say("ההעלאה לענן נכשלה: " + (cloud.error || e.message || e), true); renderTakes(); }
}
function takeItem(t, draft) {
  {
    const li = document.createElement("li"), meta = document.createElement("span"), row = document.createElement("div");
    const { head } = takeHead(li, t, draft);
    if (draft) li.className = "draft";
    meta.textContent = isolate([niceDate(t.at), fmt(t.ms), t.audio ? "" : "בלי קול", t.video ? "" : "מקובץ ביצוע (אין וידאו עד רנדר)",
      t.kind === "render" && t.render ? `ערוך ${t.render.h}p${t.render.fps}` : draft ? `נערך ${niceDate(t.edit.updated || t.at)}` : ""]);
    head.append(meta);
    const up = cloud.busy(t.id);
    if (up) head.append(progressLine(up));
    row.className = "chips";
    row.append(
      ...(t.video ? [btn("▶ צפה", () => { ui.takes.hidden = true; openResult(t); })] : []),
      btn(draft ? "✂ המשך לערוך" : t.edit && t.kind !== "render" ? "✂ ערוך שוב" : "✂ ערוך", () => { ui.takes.hidden = true; openEditor(t); }),
      btn("☁ לענן", (e) => { e.target.disabled = true; toCloud(t); }, "cloud-up"),
      btn("↻ נגן מחדש", () => { ui.takes.hidden = true; startReplay(t); }),
      ...(t.kind === "render" ? [] : [btn(studio.sent(t.id) ? "📤 נשלח ✓ (שוב)" : "📤 לסטודיו", () => { ui.takes.hidden = true; studio.open(t); })]),
      ...(t.video ? [btn("שתף", () => shareTake(t)), btn("שמור וידאו", () => download(t.video, videoFile(t).name))] : []),
      btn("שמור ביצוע", () => savePerf(t)),
      btn("✎ שם", async () => {
        const n = prompt("שם להקלטה:", t.name);
        if (n && n.trim()) { t.name = n.trim().slice(0, 60); await putTake(t); renderTakes(); }
      }),
      btn("🗑 מחק", async () => {
        if (!confirm(`למחוק את "${t.name}"? אי אפשר לשחזר.`)) return;
        await delTake(t.id); renderTakes(); gcMedia();
      }, "danger"),
    );
    li.append(row);
    ui.takesList.append(li);
  }
}
function progressLine(p) {
  const s = document.createElement("span");
  s.className = "cloud-prog";
  s.textContent = p.total ? `${p.text}… ${Math.round((100 * p.done) / p.total)}% (${mb(p.done)} מתוך ${mb(p.total)})` : `${p.text}…`;
  return s;
}

// ☁ ענן: every take in the cloud (newest change first), with what this device has of it
function renderCloud(list) {
  if (!cloud.connected()) {
    ui.takesNote.textContent = `הענן שומר הקלטות בסטודיו, כדי לפתוח אותן גם ${there()} בלי להעביר. צריך לחבר את הסטודיו פעם אחת בכל מכשיר.`;
    const li = document.createElement("li");
    li.append(btn("🔗 לחבר את הסטודיו", () => { ui.takes.hidden = true; openSettings("studio"); }, "main"));
    ui.takesList.append(li);
    return;
  }
  const local = new Map(list.map((t) => [t.id, t]));
  const items = [...(cloud.list || [])];
  // cloud takes kept here that the list does not have (offline, or on their way up)
  for (const t of list) if (cloud.isCloud(t.id) && !items.some((x) => x.id === t.id)) items.push({ id: t.id, meta: null, t });
  const err = cloud.error;
  ui.takesNote.textContent = (cloud.list ? `${cloud.list.length} הקלטות בענן: נפתחות בטלפון ובמחשב. כל שינוי נשמר לענן לבד.`
    : "טוען את הענן…") + (err ? ` ⚠ ${err}` : "");
  if (!items.length && cloud.list) {
    const li = document.createElement("li");
    li.append(Object.assign(document.createElement("span"), { textContent: `עוד אין כאן כלום. בלשונית "${desk() ? "💻 במחשב" : "📱 בטלפון"}", "☁ לענן" בהקלטה מעלה אותה לכאן עם העריכה וכל התמונות והסרטונים שלה.` }));
    ui.takesList.append(li);
  }
  for (const x of items) cloudItem(x, local.get(x.id));
}
function cloudItem(x, t) {
  const m = x.meta, info = m?.take || t || {}, li = document.createElement("li"), meta = document.createElement("span"), row = document.createElement("div");
  const draft = isDraft(info);
  const { head, name } = takeHead(li, { ...info, name: info.name || x.id }, draft);
  if (draft) li.className = "draft";
  const state = m ? cloud.stateOf(x, t) : "ahead", mine = cloud.local(x.id), busy = cloud.busy(x.id);
  const tag = (text, cls = "") => { const b = document.createElement("span"); b.className = "badge " + cls; b.textContent = text; name.append(b); };
  if (busy) tag(busy.text.startsWith("⬇") ? "⬇ מוריד" : "⬆ שומר…", "st-new");
  else if (state === "none") tag("☁ רק בענן", "st-new");
  else if (state === "older") tag("⬇ בענן יש גרסה חדשה יותר", "st-new");
  else if (state === "both") tag("⚠ שתי גרסאות", "st-new");
  else if (state === "ahead" || mine?.dirty) tag(cloud.error ? "⚠ עוד לא עלה לענן" : "⏳ שומר לענן…", "st-new");
  else tag(`✓ גם ${here()}`, "done");
  const bytes = m ? (m.files?.perf?.bytes || 0) + (m.files?.video?.bytes || 0) + (m.media || []).reduce((s, y) => s + (y.bytes || 0), 0) : 0;
  meta.textContent = isolate([info.at ? niceDate(info.at) : "", info.ms ? fmt(info.ms) : "",
    m ? `נשמר ${m.by === "pc" ? "במחשב" : "בטלפון"} ${niceDate(m.updated)}` : "", m?.media?.length ? `${m.media.length} קבצי מדיה` : "", bytes ? mb(bytes) : "",
    info.kind === "render" && info.render ? `ערוך ${info.render.h}p${info.render.fps}` : ""]);
  head.append(meta);
  if (busy) head.append(progressLine(busy));
  // every action on the take first brings the newest version here
  const ready = async () => {
    try { const r = await cloud.prepare(x.id); if (!r) renderTakes(); return r; }
    catch (e) { console.error(e); say("לא הצלחתי להוריד מהענן: " + (cloud.error || e.message || e), true); renderTakes(); return null; }
  };
  const act = (text, fn, cls = "") => btn(text, async (e) => {
    e.target.disabled = true;
    const r = await ready();
    if (r) await fn(r); else e.target.disabled = false;
  }, cls);
  row.className = "chips";
  row.append(
    ...(m?.files?.video || t?.video ? [act("▶ צפה", (r) => { ui.takes.hidden = true; openResult(r); })] : []),
    ...(info.kind === "render" ? [] : [act(draft ? "✂ המשך לערוך" : info.edit ? "✂ ערוך שוב" : "✂ ערוך", (r) => { ui.takes.hidden = true; openEditor(r); }, state === "none" || state === "older" ? "cloud-up" : "")]),
    act("↻ נגן מחדש", (r) => { ui.takes.hidden = true; startReplay(r); }),
    ...(info.kind === "render" ? [] : [act(studio.sent(x.id) ? "📤 נשלח ✓ (שוב)" : "📤 לסטודיו", (r) => { ui.takes.hidden = true; studio.open(r); })]),
    act("✎ שם", async (r) => {
      const n = prompt("שם להקלטה:", r.name);
      if (n && n.trim()) { r.name = n.trim().slice(0, 60); await putTake(r); await cloud.flush(r.id); }
      renderTakes();
    }),
    ...(t ? [btn(`🧹 פנה מה${desk() ? "מחשב" : "טלפון"}`, async (e) => {
      if (!confirm(`להוריד את "${info.name}" מה${desk() ? "מחשב" : "טלפון"}? היא נשארת בענן, ואפשר לפתוח אותה שוב מכאן.`)) return;
      e.target.disabled = true;
      try { await cloud.dropLocal(x.id); gcMedia(); }
      catch (err) { console.error(err); say("היא עוד לא עלתה לענן, אז היא נשארת כאן. נסה שוב כשיש חיבור.", true); }
      renderTakes();
    })] : []),
    ...(m ? [btn("🗑 מחק מהענן", async (e) => {
      if (!confirm(`למחוק את "${info.name}" מהענן?${t ? ` העותק ${here()} יישאר, בלשונית "${desk() ? "💻 במחשב" : "📱 בטלפון"}".` : ` אין לה עותק ${here()}, אז היא תימחק לגמרי מכאן.`}`)) return;
      e.target.disabled = true;
      try { await cloud.remove(x.id); } catch (err) { console.error(err); say("המחיקה מהענן נכשלה: " + (err.message || err), true); }
      renderTakes();
    }, "danger")] : []),
  );
  li.append(row);
  ui.takesList.append(li);
}

// 🎬 סטודיו: the takes of this device sent to the PC's studio (📤 לסטודיו); the studio panel has their state
function renderStudio(list) {
  const sent = list.map((t) => [t, studio.sent(t.id)]).filter(([, s]) => s).sort((a, b) => b[1].at - a[1].at);
  ui.takesNote.textContent = sent.length
    ? `${sent.length} הקלטות נשלחו לסטודיו במחשב (תמלול, "✨ ערוך לי"). מה קורה עם כל אחת: 🎬 פתח את הסטודיו.`
    : "עוד לא נשלחו מכאן הקלטות לסטודיו. \"📤 לסטודיו\" בהקלטה שולח אותה למחשב: תמלול, חיתוך שתיקות, ו-\"✨ ערוך לי\" של Claude.";
  const top = document.createElement("li");
  top.append(btn("🎬 פתח את הסטודיו", () => { ui.takes.hidden = true; studio.open(); }, "main"));
  ui.takesList.append(top);
  for (const [t, s] of sent) {
    const li = document.createElement("li"), meta = document.createElement("span"), row = document.createElement("div");
    const { head } = takeHead(li, t, isDraft(t));
    meta.textContent = isolate([`נשלח ${niceDate(s.at)}`, fmt(t.ms), s.want === "edit" ? "✨ ערוך לי" : "", inCloud(t.id) ? "☁ בענן" : `שמורה ${here()}`]);
    head.append(meta);
    row.className = "chips";
    row.append(btn("✂ ערוך", async () => {
      const r = inCloud(t.id) && cloud.connected() ? await cloud.prepare(t.id).catch(() => t) : t;
      if (r) { ui.takes.hidden = true; openEditor(r); }
    }));
    li.append(row);
    ui.takesList.append(li);
  }
}

// ---- replay ("נגן מחדש"): drive Eliran from a performance file -------------------------------------------------
// Same mapping path as live (a fresh FaceRig restored to the take's start state, fed the recorded detections at their
// times). The mic audio plays in sync. The framing can be changed; "הקלט לוידאו חדש" records the replay to a new take.
let actx = null;
const LEAD_MS = 150; // start a little ahead so the audio can be scheduled exactly
async function startReplay(t) {
  if (!stage.vrm || liveRec) return;
  stopReplay();
  say("טוען את הביצוע…");
  let data;
  try { data = await readTake(t.perf); } catch (e) { console.error(e); say("קובץ הביצוע לא נקרא.", true); return; }
  rp = { t, data, rig: new FaceRig(stage.vrm), replay: null, p0: null, tv: 0, buffer: null, src: null, dest: null, recCtl: null };
  if (data.audio) {
    try {
      actx ??= new AudioContext();
      await actx.resume();
      rp.buffer = await processVoice(await actx.decodeAudioData(await data.audio.arrayBuffer()), voiceSettings);
      rp.dest = actx.createMediaStreamDestination();
    } catch (e) { console.warn("replay audio", e); rp.buffer = null; }
  }
  window.__rec.replayHeader = data.header;
  body?.reset();
  say("");
  show();
  ui.rpBar.hidden = false;
  playReplay(false);
}
function playReplay(recording) {
  if (!rp) return;
  rp.src?.stop(); rp.src = null;
  rp.replay = createReplay(rp.data, rp.rig, { onUpdate: (t) => trace("replay", rp.rig, t) });
  rp.ended = false;
  const now = performance.now();
  rp.p0 = now + LEAD_MS;
  if (rp.buffer && actx) {
    // Map the page clock to the audio clock. Recording: the stream gets samples as they are processed (currentTime);
    // listening: what is heard is the output (getOutputTimestamp).
    const ts = !recording && actx.getOutputTimestamp ? actx.getOutputTimestamp() : null;
    const ctxNow = ts?.contextTime ?? actx.currentTime, perfNow = ts?.performanceTime || now;
    const c0 = ctxNow + (rp.p0 - perfNow) / 1000;
    const when = c0 + (rp.data.header.audio?.startMs ?? 0) / 1000;
    const src = actx.createBufferSource();
    src.buffer = rp.buffer;
    src.connect(actx.destination);
    if (rp.dest) src.connect(rp.dest);
    if (when >= actx.currentTime) src.start(when); else src.start(actx.currentTime, actx.currentTime - when);
    rp.src = src;
  }
  updateReplayBar();
}
function updateReplayBar() {
  if (!rp?.replay) return; // still loading the file
  ui.rpTitle.textContent = `${rp.recCtl ? "● מקליט" : "▶ מנגן מחדש"}: ${rp.t.name} · ${fmt(Math.min(rp.tv, rp.replay.durationMs))} / ${fmt(rp.replay.durationMs)}`;
  ui.rpAgain.disabled = ui.rpRec.disabled = !!rp.recCtl;
  ui.rpRec.textContent = rp.recCtl ? "מקליט…" : "● הקלט לוידאו חדש";
}
setInterval(() => rp && updateReplayBar(), 250);
ui.rpAgain.onclick = () => playReplay(false);
ui.rpRec.onclick = () => {
  if (!rp || rp.recCtl || pickType() === null) return;
  const track = rp.dest?.stream.getAudioTracks()[0] ?? null;
  try {
    rp.recCtl = startRecording(ui.view, track, { maxMs: rp.data.header.durationMs + 5000 });
  } catch (e) { console.error(e); say("ההקלטה נכשלה בדפדפן הזה.", true); return; }
  ui.dot.hidden = false; ui.dot.textContent = "● הפעלה מחדש";
  playReplay(true);
};
ui.rpStop.onclick = () => { if (rp?.recCtl) endReplayRecording(); else stopReplay(); };
function endReplayRecording() {
  if (!rp?.recCtl || rp.finishing) return;
  rp.finishing = true;
  rp.recCtl.stop();
  finishReplayRecording();
}

// Called from the loop once the replay passed its end.
function replayEnded() {
  if (rp.ended) return;
  rp.ended = true;
  endReplayRecording();
  updateReplayBar();
}
async function finishReplayRecording() {
  const ctl = rp.recCtl, src = rp.t;
  try {
    const out = await ctl.done;
    const at = Date.now();
    const rec = {
      id: String(at), name: `${src.name} (מחדש)`.slice(0, 60), base: `eliran-${stamp(new Date(at))}-replay`, at, ms: out.ms,
      kind: "replay", from: src.id, video: out.video.blob, videoType: out.video.type, perf: src.perf, dets: src.dets, audio: src.audio,
    };
    await storeTake(rec);
    stopReplay();
    openResult(rec);
  } catch (e) {
    console.error(e);
    say("ההקלטה נכשלה בדפדפן הזה.", true);
    if (rp) { rp.recCtl = null; updateReplayBar(); }
  } finally {
    ui.dot.hidden = true;
  }
}
function stopReplay() {
  if (!rp) return;
  if (rp.recCtl) { const c = rp.recCtl; rp.recCtl = null; c.stop(); }
  rp.src?.stop();
  rp = null;
  ui.rpBar.hidden = true;
  show(...shown);
}

const pc = createPC(); // this computer's studio server (pc.js), used only after "🔌 לחבר"
// session 6: the asset library ("המאגר שלי", assets.js), shared through the studio repo (studio.js syncAssets)
const assets = createAssets({ idb, putMedia, getMedia, changed: () => studioNow()?.presetsChanged(),
  fetchFile: (e) => studioNow()?.assetFile(e) });
window.__rec.assets = assets; // the tests (tests/rec/media_test.py)
// version 40: ☁ the cloud (cloud.js): takes kept in the studio repo, opened from the phone and the computer alike
let takesPaint = null;
const cloud = createCloud({ allTakes, getTake, putTake: putTakeRaw, delTake, getMedia, putMedia, assets, say,
  changed: () => { if (ui.takes.hidden || takesPaint) return; takesPaint = setTimeout(() => { takesPaint = null; renderTakes(); }, 250); } });
cloudTouched = (id) => cloud.touched(id);
// ---- editor ("ערוך": timeline on a take, offline render; editor.js) -------------------------------------------------
const editor = createEditor({
  stage,
  getAudio: () => (actx ??= new AudioContext()),
  putTake, storeTake, openResult, say, bodySettings, voiceSettings, openSettings,
  media: { put: putMedia, get: getMedia },
  // version 16: the studio's clips and music (studio.js, made further down: only called from the editor's panels)
  library: { list: () => studio.libraryList(), get: (lib) => studio.libraryClip(lib) },
  tracks: { list: () => studio.musicList(), get: (id) => studio.musicTrack(id) },
  pc,
  assets, // session 6: the media window (editor/p_mediawin.js)
  ticketMats: (id, take) => ticket.mats(id, take), // session 10: the ticket's news stories ("📰 חומרים" in the media window)
  studio: { connected: () => !!studioNow()?.connected(), askTranscript: (t) => studioNow().askTranscript(t), requestImage: (url) => studioNow().requestImage(url),
            requestDownload: (url) => studioNow().requestDownload(url), txState: (id) => studioNow()?.txState(id) || null },
  rerecord: (rec, info) => startRedo(rec, info), // version 21: "🎙 הקלט מחדש" on a take in the editor (v36: info.more = "➕ הקלט המשך")
  // version 23: the title presets go through the studio repo like the motion presets (studio.js syncTitles)
  titlesChanged: () => studioNow()?.presetsChanged(), refreshTitles: () => studioNow()?.refreshPresets(),
  reactsChanged: () => studioNow()?.presetsChanged(), // version 33: the saved reactions, the same way (studio.js syncReacts)
  onClose: (saved) => {
    if (redoing) return; // the recording screen takes over (startRedo)
    gcMedia();
    if (media) keepAwake();
    countDrafts();
    const open = editor.state?.rec?.id ?? lastOpened;
    if (open != null && cloud.isCloud(open)) { // version 40: a cloud take goes up now, and says so
      say("☁ שומר בענן…");
      cloud.flush(open).then((ok) => { say(ok ? "☁ נשמר בענן: אפשר להמשיך מכל מכשיר." : "⚠ עוד לא עלה לענן (אין רשת?). נשמר כאן, ויעלה לבד כשיהיה חיבור.", !ok); setTimeout(() => say(""), 4500); });
    } else if (saved) { say("📝 הטיוטה נשמרה. חוזרים אליה מ-🎞 הקלטות, ומרנדרים כשמוכנים."); setTimeout(() => say(""), 3500); }
  },
});
// ---- settings ("⚙ הגדרות"): two tabs. "🕺 תנועה" = motion presets + the body extras (body.js); "🎤 קול" = voice.js ----
// A bottom sheet, so Eliran stays visible above it while tuning. Every change applies at once (live, replay, editor)
// and is kept in localStorage. Not take events: replay/editor/render always use the current settings.
let setTimer = null, setTab = "body";
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function section(title, hint) {
  const box = mk("section"), top = mk("div", "set-top");
  top.append(mk("b", "", title));
  box.append(top);
  if (hint) box.append(mk("p", "", hint));
  return box;
}
function slider(box, label, min, max, step, value, onInput, show) {
  const row = mk("label", "set-row"), input = mk("input"), val = mk("output");
  Object.assign(input, { type: "range", min, max, step, value });
  const paint = () => { val.textContent = show(Number(input.value)); };
  input.oninput = () => { onInput(Number(input.value)); paint(); };
  paint();
  row.append(mk("span", "", label), input, val);
  box.append(row);
  return input;
}
function settingsChanged() {
  saveSettings(bodySettings);
  clearTimeout(setTimer);
  setTimer = setTimeout(() => editor.bodyChanged(), 150); // the editor recomputes its body track
  paintPresets();
}

// -- motion presets (body.js loadPresets/savePresets): tap = apply; the active one shows "•" once changed ----------
let presetBox = null;
function paintPresets() { if (presetBox?.isConnected) fillPresets(presetBox); }
function storePresets() {
  if (!savePresets(presets)) say("לא הצלחתי לשמור את הפריסטים בדפדפן.", true);
  paintPresets();
  studioNow()?.presetsChanged(); // version 22: to the studio repo, so the PC and the phone share them
}
// the studio is made further down; the presets sheet can paint before that
const studioNow = () => { try { return studio; } catch { return null; } };
function fillPresets(box) {
  box.replaceChildren();
  const top = mk("div", "set-top");
  top.append(mk("b", "", "💾 פריסטים"));
  box.append(top);
  const cur = presets.list.find((p) => p.name === presets.active);
  const dirty = !!cur && !sameSettings(cur.body, bodySettings);
  box.append(mk("p", "", !presets.list.length ? "שומרים את ההגדרות של עכשיו בשם, וחוזרים אליהן בלחיצה."
    : cur ? (dirty ? `שינית מאז "${cur.name}". "עדכן" שומר את השינויים בתוכו, או לחיצה על פריסט מחזירה אותו.` : `פעיל: "${cur.name}" ✓`)
    : "לחיצה על פריסט מחזירה את ההגדרות שלו."));
  if (presets.list.length) {
    const row = mk("div", "chips");
    for (const p of presets.list) {
      const b = btn(p.name, () => applyBodyPreset(p.name), p.name === presets.active && dirty ? "dirty" : "");
      b.setAttribute("aria-pressed", String(p.name === presets.active));
      row.append(b);
    }
    box.append(row);
  }
  box.append(mk("p", "set-note" + (studioNow()?.connected() ? " ok" : ""), studioNow()?.connected()
    ? "☁ משותפים לכל מכשיר שמחובר לסטודיו (המחשב והטלפון)."
    : "נשמרים רק בדפדפן הזה. כדי שיהיו גם במחשב וגם בטלפון: לחבר את הסטודיו (🔗 סטודיו למעלה) בשני המכשירים."));
  const act = mk("div", "chips");
  act.append(btn("+ שמור כפריסט חדש", savePresetNew));
  if (cur) {
    const up = btn(`⟳ עדכן את "${cur.name}"`, () => { cur.body = checkSettings(bodySettings); cur.at = Date.now(); storePresets(); say("הפריסט עודכן ✓"); setTimeout(() => say(""), 1500); });
    up.disabled = !dirty;
    act.append(up,
      btn("✎ שם", () => {
        const n = prompt("שם חדש לפריסט:", cur.name)?.trim().slice(0, 40);
        if (!n || n === cur.name) return;
        if (presets.list.some((p) => p.name === n)) { alert(`כבר יש פריסט בשם "${n}".`); return; }
        buryPreset(presets, cur.name);
        cur.name = n; cur.at = Date.now(); presets.active = n; storePresets();
      }),
      btn("🗑 מחק", () => {
        if (!confirm(`למחוק את הפריסט "${cur.name}"? ההגדרות של עכשיו לא משתנות.`)) return;
        presets.list = presets.list.filter((p) => p !== cur); buryPreset(presets, cur.name); presets.active = null; storePresets();
      }, "danger"));
  }
  act.append(btn("⇩ גיבוי לקובץ", exportPresets), btn("⇧ טען מקובץ", () => ui.presetInput.click()));
  box.append(act);
}
function applyBodyPreset(name) {
  const p = presets.list.find((x) => x.name === name);
  if (!p) return;
  const d = checkSettings(p.body);
  for (const k of Object.keys(d)) bodySettings[k] = d[k];
  presets.active = name;
  savePresets(presets);
  settingsChanged();
  buildSettings();
}
function savePresetNew() {
  const name = prompt("שם לפריסט:", `פריסט ${presets.list.length + 1}`)?.trim().slice(0, 40);
  if (!name) return;
  const i = presets.list.findIndex((x) => x.name === name);
  if (i >= 0 && !confirm(`כבר יש פריסט בשם "${name}". להחליף אותו בהגדרות של עכשיו?`)) return;
  const entry = { name, at: Date.now(), body: checkSettings(bodySettings) };
  if (i >= 0) presets.list[i] = entry; else presets.list.push(entry);
  presets.active = name;
  storePresets();
  say(`נשמר: "${name}" ✓`); setTimeout(() => say(""), 1500);
}
// The backup file: every motion preset + the current voice settings.
function exportPresets() {
  const file = { format: PRESET_FILE, version: 1, saved: new Date().toISOString(), active: presets.active, list: presets.list, voice: { ...voiceSettings } };
  download(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }), `${PRESET_FILE}-${stamp()}.json`);
}
ui.presetInput.onchange = async () => {
  const f = ui.presetInput.files?.[0];
  ui.presetInput.value = "";
  if (!f) return;
  let j;
  try { j = JSON.parse(await f.text()); } catch { j = null; }
  if (!j || j.format !== PRESET_FILE) { say("זה לא קובץ פריסטים של הדף הזה.", true); setTimeout(() => say(""), 3000); return; }
  if (j.version > 1) { say("הקובץ נשמר בגרסה חדשה יותר של הדף. לרענן את הדף.", true); return; }
  const inc = checkPresets(j);
  for (const p of inc.list) {
    p.at = Date.now(); // a restore beats an older deletion or edit on the other devices
    const i = presets.list.findIndex((x) => x.name === p.name);
    if (i >= 0) presets.list[i] = p; else presets.list.push(p);
  }
  if (j.voice && confirm("בקובץ יש גם הגדרות קול. לטעון גם אותן?")) {
    const v = checkVoice(j.voice), clean = voiceSettings.clean;
    Object.assign(voiceSettings, v);
    voiceChanged();
    if (v.clean !== clean) reopenMic();
  }
  storePresets();
  buildSettings();
  say(`נטענו ${inc.list.length} פריסטים ✓`); setTimeout(() => say(""), 2000);
};

function buildBody(list) {
  presetBox = mk("section", "presets");
  fillPresets(presetBox);
  list.append(presetBox);
  studioNow()?.refreshPresets(); // the other device's latest presets (at most every 20 s; the sheet repaints)
  for (const g of GROUPS) {
    const st = bodySettings[g.key], box = section(g.name, g.hint);
    const on = mk("button", "set-on");
    const paint = () => {
      on.setAttribute("aria-pressed", String(st.on)); on.textContent = st.on ? "פועל" : "כבוי";
      box.classList.toggle("off", !st.on);
    };
    on.onclick = () => { st.on = !st.on; paint(); settingsChanged(); };
    box.firstChild.append(on);
    for (const [key, label, min, max, stepV] of g.sliders) {
      const input = slider(box, label, min, max, stepV, st[key], (v) => { st[key] = v; settingsChanged(); }, (v) => `${Math.round(v * 100)}%`);
      input.dataset.key = `${g.key}.${key}`;
    }
    for (const [key, label] of g.switches || []) {
      const b = mk("button", "set-sw");
      const p2 = () => { b.setAttribute("aria-pressed", String(st[key])); b.textContent = (st[key] ? "✓ " : "") + label; };
      b.onclick = () => { st[key] = !st[key]; p2(); settingsChanged(); };
      p2();
      box.append(b);
    }
    paint();
    list.append(box);
  }
}

// -- voice ("🎤 קול", voice.js) ------------------------------------------------------------------------------------------
function voiceChanged() {
  voiceSettings.preset = presetOf(voiceSettings);
  saveVoice(voiceSettings);
  liveVoice?.update(voiceSettings);
  editor.voiceChanged(); // the editor processes the take's sound again
}
async function reopenMic() {
  if (!media || liveRec || busy) return;
  busy = true;
  await openMic();
  busy = false;
}
const semis = (v) => (v > 0 ? `+${v}` : `${v}`);
const vtest = { rec: null, raw: null, src: null, busy: false }; // "🎙 ניסיון": 5 s of raw mic, played with the voice
async function voiceTestPlay() {
  if (!vtest.raw || vtest.busy) return;
  vtest.busy = true;
  try {
    try { vtest.src?.stop(); } catch { /* ended */ }
    const buf = await processVoice(vtest.raw, voiceSettings);
    const s = actx.createBufferSource();
    s.buffer = buf; s.connect(actx.destination); s.start();
    vtest.src = s;
  } catch (e) { console.warn("voice test", e); say("לא הצלחתי להשמיע את הניסיון.", true); }
  vtest.busy = false;
}
function voiceTestRecord() {
  if (vtest.rec) { vtest.rec.stop(); return; }
  if (!micTrack()) { say("צריך קודם \"הפעל מצלמה ומיקרופון\" (ושהמיקרופון יעבוד).", true); setTimeout(() => say(""), 3000); return; }
  const stream = new MediaStream([micTrack().clone()]), chunks = [];
  const r = new MediaRecorder(stream);
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  r.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    vtest.rec = null;
    try {
      actx ??= new AudioContext(); await actx.resume();
      vtest.raw = await actx.decodeAudioData(await new Blob(chunks, { type: r.mimeType }).arrayBuffer());
      window.__rec.voiceTest = { secs: vtest.raw.duration };
    } catch (e) { console.warn("voice test decode", e); }
    if (setTab === "voice" && !ui.set.hidden) buildSettings();
    voiceTestPlay();
  };
  r.start();
  vtest.rec = r;
  setTimeout(() => { if (r.state !== "inactive") r.stop(); }, 5000);
  buildSettings();
}
function buildVoice(list) {
  const fx = workletSupported();
  const box = section("🎤 הקול בווידאו", fx
    ? "הקול משתנה בכל וידאו: בהקלטה, ב\"נגן מחדש\" וברנדר. קובץ הביצוע שומר את הקול המקורי, אז אפשר להחליף קול גם אחרי שהקלטת ולרנדר שוב."
    : "הדפדפן הזה לא יודע לשנות קול (אין AudioWorklet), אז הקול יוצא מקורי. לנסות ב-Chrome מעודכן.");
  const row = mk("div", "chips"), cur = presetOf(voiceSettings);
  for (const p of VOICE_PRESETS) {
    const b = btn(p.name, () => { applyPreset(voiceSettings, p.id); voiceChanged(); buildSettings(); });
    b.setAttribute("aria-pressed", String(cur === p.id));
    row.append(b);
  }
  if (cur === "custom") { const b = mk("button", "", "מותאם"); b.setAttribute("aria-pressed", "true"); b.disabled = true; row.append(b); }
  box.append(row);
  const knobs = mk("div");
  knobs.style.cssText = "display:flex;flex-direction:column;gap:4px";
  if (!voiceSettings.on) knobs.style.opacity = ".4";
  const turnOn = () => { if (!voiceSettings.on) { voiceSettings.on = true; knobs.style.opacity = ""; } };
  const mark = () => { const p = presetOf(voiceSettings); row.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(VOICE_PRESETS[i]?.id === p))); };
  slider(knobs, "גובה", -12, 12, 1, voiceSettings.pitch, (v) => { turnOn(); voiceSettings.pitch = v; voiceChanged(); mark(); }, semis).dataset.key = "voice.pitch";
  slider(knobs, "גוון", -6, 6, 1, voiceSettings.formant, (v) => { turnOn(); voiceSettings.formant = v; voiceChanged(); mark(); }, semis).dataset.key = "voice.formant";
  knobs.append(mk("p", "", "גובה = כמה גבוה הקול (חצאי טונים). גוון = \"גודל\" הגרון: למעלה קטן ומצויר, למטה גדול. שניהם יחד מרחיקים מהקול האמיתי."));
  const rb = mk("button", "set-sw");
  const paintRb = () => { rb.setAttribute("aria-pressed", String(voiceSettings.robot)); rb.textContent = (voiceSettings.robot ? "✓ " : "") + "🤖 רובוטי (טון אחד קבוע)"; };
  rb.onclick = () => { turnOn(); voiceSettings.robot = !voiceSettings.robot; voiceChanged(); buildSettings(); };
  paintRb();
  knobs.append(rb);
  if (voiceSettings.robot) slider(knobs, "טון", 60, 300, 5, voiceSettings.robotHz, (v) => { voiceSettings.robotHz = v; voiceChanged(); }, (v) => `${v}Hz`);
  box.append(knobs);
  list.append(box);

  const test = section("🎧 לשמוע איך זה נשמע", "מקליטים 5 שניות ושומעים אותן עם הקול שנבחר. אחרי שינוי בהגדרות, \"השמע שוב\".");
  const tr = mk("div", "chips");
  const recB = btn(vtest.rec ? "■ עצור" : "🎙 הקלט ניסיון (5 ש׳)", voiceTestRecord);
  recB.disabled = !!liveRec;
  const playB = btn("▶ השמע שוב", voiceTestPlay);
  playB.disabled = !vtest.raw;
  const monB = btn((monitorOn ? "✓ " : "") + "🎧 בזמן אמת", () => { monitorOn = !monitorOn; liveVoice?.monitor(monitorOn); buildSettings(); });
  monB.setAttribute("aria-pressed", String(monitorOn));
  monB.disabled = !liveVoice;
  tr.append(recB, playB, monB);
  test.append(tr, mk("p", "set-note", "\"בזמן אמת\" רק עם אוזניות: בלי אוזניות הרמקול נכנס חזרה למיקרופון."));
  list.append(test);

  const q = section("✨ איכות הסאונד", "בכל ייצוא הקול מנוקה ומאוזן: מסנן רעש נמוך (רעידות, מזגן), דחיסה עדינה, עוצמה אחידה וחזקה (כמו בפודקאסט) ובלי עיוותים בשיא.");
  const cl = mk("button", "set-sw");
  cl.setAttribute("aria-pressed", String(voiceSettings.clean));
  cl.textContent = (voiceSettings.clean ? "✓ " : "") + "ניקוי רעשי רקע במיקרופון";
  cl.onclick = async () => { voiceSettings.clean = !voiceSettings.clean; saveVoice(voiceSettings); buildSettings(); await reopenMic(); };
  cl.disabled = !!liveRec;
  q.append(cl, mk("p", "set-note", "כבוי = הקול הכי טבעי בחדר שקט. דולק = פחות רעש רקע ברחוב או ליד מאוורר."));
  list.append(q);
}

function buildSettings() {
  ui.setList.replaceChildren();
  ui.tabBody.setAttribute("aria-pressed", String(setTab === "body"));
  ui.tabVoice.setAttribute("aria-pressed", String(setTab === "voice"));
  ui.tabStudio.setAttribute("aria-pressed", String(setTab === "studio"));
  ui.tabGrads.setAttribute("aria-pressed", String(setTab === "grads"));
  ui.setReset.hidden = setTab === "studio" || setTab === "grads";
  if (setTab === "voice") buildVoice(ui.setList); else if (setTab === "studio") studio.buildSettings(ui.setList);
  else if (setTab === "grads") buildGradients(ui.setList, { mk, refresh: () => studioNow()?.refreshPresets(), onChange: () => { studioNow()?.presetsChanged(); editor.gradsSynced?.(); }, rebuild: buildSettings });
  else { buildBody(ui.setList); ui.setList.append(perfSection()); }
}
// session 5: the FPS bar is a developer tool, so it is a switch here ("הצג ביצועים"), on by default only on a computer
const perfOn = () => (localStorage.getItem("rec-perf") ?? (desk() ? "1" : "0")) === "1";
ui.fps.hidden = !perfOn();
function perfSection() {
  const sec = mk("section"), top = mk("div", "set-top"), on = mk("button", "set-on");
  const paint = () => { const v = perfOn(); on.setAttribute("aria-pressed", String(v)); on.textContent = v ? "פועל" : "כבוי"; ui.fps.hidden = !v; };
  on.onclick = () => { localStorage.setItem("rec-perf", perfOn() ? "0" : "1"); paint(); };
  top.append(mk("b", null, "הצג ביצועים (FPS)"), on);
  sec.append(top, mk("p", null, "פריימים בשנייה וזיהוי הפנים, בשורה העליונה. כלי בדיקה."));
  paint();
  return sec;
}
// ---- the ☰ menu of the live screen (session 5): הגדרות, סטודיו, החלף מודל, להתקין ------------------------------
const menuBtn = $("menu-btn"), liveMenu = $("live-menu");
function setMenu(open) { liveMenu.hidden = !open; menuBtn.setAttribute("aria-expanded", String(open)); }
menuBtn.onclick = (e) => { e.stopPropagation(); setMenu(liveMenu.hidden); };
liveMenu.addEventListener("click", () => setMenu(false)); // after the item's own handler
document.addEventListener("click", (e) => { if (!liveMenu.hidden && !liveMenu.contains(e.target)) setMenu(false); });
function openSettings(tab) { if (tab === "body" || tab === "voice" || tab === "studio" || tab === "grads") setTab = tab; buildSettings(); ui.set.hidden = false; }
ui.setBtn.onclick = () => openSettings();
ui.tabBody.onclick = () => { setTab = "body"; buildSettings(); };
ui.tabVoice.onclick = () => { setTab = "voice"; buildSettings(); };
ui.tabStudio.onclick = () => { setTab = "studio"; buildSettings(); };
ui.tabGrads.onclick = () => { setTab = "grads"; buildSettings(); };
ui.setClose.onclick = () => { ui.set.hidden = true; };
ui.setReset.onclick = () => {
  if (setTab === "voice") {
    const clean = voiceSettings.clean;
    Object.assign(voiceSettings, JSON.parse(JSON.stringify(VOICE_DEFAULTS)), { clean });
    voiceChanged();
  } else {
    const d = JSON.parse(JSON.stringify(DEFAULTS));
    for (const k of Object.keys(d)) bodySettings[k] = d[k];
    settingsChanged();
  }
  buildSettings();
};

// ---- the studio ("🎬 סטודיו", studio.js): send takes, ask the PC for clips, get clips and projects back ----------------
const studio = createStudio({ idb, allTakes, putTake, putMedia, getMedia, openEditor: (t) => openEditor(t), openSettings, download, say, setTranscript, pc, importTake,
  txChanged: () => editor.cmd.txPaint?.(), // rec 39: the transcript meter in an open "💬 כתוביות" panel
  // version 22: the motion presets go through the studio repo (studio.js syncPresets, body.js mergePresets)
  presets: { get: () => presets, set: (p) => { presets = p; savePresets(presets); paintPresets(); } },
  titles: { get: loadTitles, set: (p) => { saveTitles(p); editor.titlesSynced(); } },
  reacts: { get: loadReacts, set: (p) => { saveReacts(p); editor.reactsSynced(); } }, // version 33
  // session 7: the shared gradients (grads.js, shared/gradients.json); a sync changed them: look.js CATS again, the open sheet repainted
  grads: { get: loadGrads, set: (p) => { saveGrads(p); applyGradients(loadGrads()); editor.gradsSynced?.(); if (setTab === "grads" && !ui.set.hidden && !ui.setList.querySelector(".grad-edit")) buildSettings(); } },
  assets, assetsSynced: () => editor.assetsSynced?.() });
initDesk({ editor, importTakes, addClips: (files) => studio.addClips(files), say,
  live: { active: () => !!liveRec, toggle: () => (liveRec?.paused ? (countdown ? finishCount() : resumeRec()) : pauseRec()), retake: retakeRec, stop: () => ui.record.click() } });

// "התקנה כאפליקציה" on a computer (the phone has it in Chrome's menu)
let installEvent = null;
addEventListener("beforeinstallprompt", (e) => { if (!desk()) return; e.preventDefault(); installEvent = e; ui.install.hidden = false; });
addEventListener("appinstalled", () => { ui.install.hidden = true; });
ui.install.onclick = async () => { const ev = installEvent; installEvent = null; ui.install.hidden = true; await ev?.prompt(); };
if (desk()) ui.pick.textContent = "בחר קובץ VRM מהמחשב";
ui.camSel.onchange = () => switchDevice("cam", ui.camSel.value);
ui.micSel.onchange = () => switchDevice("mic", ui.micSel.value);
// A video ticket of the Newsroom (ticket.js, version 17): the prompter, and #op / #send / #project / #get
const ticket = createTicket({ allTakes, studio, openEditor: (t) => openEditor(t), say, recording: () => !!liveRec, busy: () => !!liveRec || editor.rendering });
// The PC's transcript of a sent take (studio.js, version 13): kept on the take as `transcript` {words [{w, t, d}] on the
// take clock, lang, model, at}; the editor's "💬 כתוביות" offers it. -> true when stored.
async function setTranscript(takeId, tx) {
  const t = (await allTakes()).find((x) => x.id === takeId);
  if (!t) return false;
  const words = tx.words.filter((w) => typeof w?.w === "string" && Number.isFinite(w.t) && Number.isFinite(w.d));
  t.transcript = { words, lang: tx.lang || "", model: tx.model || "", at: tx.at || Date.now() };
  const open = editor.state?.rec;
  if (open?.id === takeId) open.transcript = t.transcript; // the editor saves its own record: keep it there too
  await putTake(open?.id === takeId ? open : t);
  if (open?.id === takeId) editor.cmd.transcriptArrived?.(); // session 8: an open "💬 כתוביות" panel shows the words at once
  return true;
}

// The service worker (sw.js, version 12) = the Web Share Target of manifest.webmanifest: "שתף ← חדר ההקלטה" stores the
// video as a studio clip and opens this page with ?shared=<lib>; the studio panel shows it. Nothing else is cached.
if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("sw", e));
{
  const shared = new URLSearchParams(location.search).get("shared");
  if (shared != null) {
    history.replaceState(null, "", location.pathname); // a refresh does not show it again
    studio.received(shared).catch((e) => console.warn("shared", e));
  }
}

let lastOpened = null; // the take the editor has (version 40: its cloud save when the editor closes)
function openEditor(t) {
  if (!stage.vrm || liveRec) return;
  stopReplay();
  lastOpened = t?.id ?? null;
  return editor.open(t);
}

// ---- the loop -----------------------------------------------------------------------------------------------
let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (editor.rendering) { requestAnimationFrame(loop); return; } // the offline render owns the stage
  if (editor.active) {
    editor.tick();
  } else if (rp) {
    // Replay: the file drives the rig; the camera is not read.
    rp.tv = rp.p0 == null ? -1e9 : now - rp.p0;
    rp.replay?.feed(rp.tv);
    if (rp.replay && rp.tv > rp.replay.durationMs) replayEnded();
    rp.rig.apply(dt, rp.tv);
    if (body) { body.update(BodyRig.input(rp.rig), rp.tv); body.write(); }
  } else {
    if (tracker && rig) {
      const r = tracker.detect(ui.cam);
      if (r) {
        stats.dets++; stats.detMs += r.ms; stats.face = !!r.face;
        if (r.face) window.__rec.shapes = r.face.shapes;
        rig.update(r.face, now);
        if (take && !liveRec?.paused) { take.det(now, r.face); if (r.face) trace("live", rig, take.clock(now)); }
      }
    }
    rig?.apply(dt, now);
    if (rig && body) { body.update(BodyRig.input(rig), now); body.write(); }
  }
  stage.render(dt);
  if (editor.active) editor.drawn(); // the 2D layers (background, images) around Eliran
  frameDrawn();
  takeSnap();
  if (!liveRec?.paused) take?.frame(now);
  stats.frames++;
  if (now - stats.t >= 1000) {
    const sec = (now - stats.t) / 1000, fps = stats.frames / sec, tps = stats.dets / sec;
    const ms = stats.dets ? stats.detMs / stats.dets : 0;
    const cls = (v) => (v >= 24 ? "" : v >= 15 ? "warn" : "bad");
    ui.fps.innerHTML = `<span class="${cls(fps)}">render <b>${fps.toFixed(0)}</b></span> · ` +
      (editor.active ? "editor" : rp ? "replay" : tracker ? `<span class="${cls(tps)}">face <b>${tps.toFixed(0)}</b></span> · ${ms.toFixed(0)}ms ${tracker.delegate}` +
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
  countDrafts();
  if (saved?.blob) await loadModel(saved.blob, saved.name);
  else { say(`בפעם הראשונה: בוחרים את קובץ ה-VRM של אלירן. הוא נשאר רק ${desk() ? "בדפדפן הזה" : "בטלפון"} ולא עולה לשום מקום.`); showMain(ui.pick); }
  addEventListener("hashchange", ticket.run); // the page is already open and the Newsroom's link lands on it
  await ticket.run(); // after the model: the editor opens only with Eliran there
})();
