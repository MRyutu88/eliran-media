// The editor on a take (docs/phone_recording.md, "Editor"): Eliran on top, seven strips below (מצלמה / אפקטים / רקע / תמונות /
// טקסט since version 10, כתוביות / סמנים since version 13)
// like CapCut (the layout the user picked, 25.11). Time runs right to left (Hebrew), the playhead stays in the middle
// and the strips move under it: drag to scrub, tap a block to edit it below the strips, drag a selected block to move
// it. The edit (edit.js) is saved with the take on every change; "רנדר" makes the video offline (render.js).
// Since version 13 the timeline is the output: cut parts of the take (edit.cuts, "✂ חיתוך") are left out and the strips
// close over them (a ✂ mark on the ruler, tap = put it back); every time shown is output time, the edit keeps take time
// (O() / T() convert). Playback plays the output (the cut sound, cuts.js). Clips Claude suggested (approved: false)
// show "⏳" until the user approves or rejects them; the render leaves them out.
// Since version 16: "🎵 מוזיקה" (a track under the whole video, ducked while he talks, music.js; its own strip), pop-up
// videos (a media item with vid, in the "תמונות" strip) and "📚 מדיה" (search the studio's clips, add one as the
// background or as a pop-up).
// Text in Hebrew; values from the take are set with textContent.
import { readTake, PoseTrack } from "./take.js?v=27";
import { FaceRig } from "./mapping.js?v=27";
import { BG } from "./avatar.js?v=27";
import { newEdit, checkEdit, newId, sceneAt, sceneOut, applyScene, cameraAt, COLORS, EFFECTS, DIRS, SHOTS, takeToOut, outToTake, outLength,
         isCut, mergeCuts, keptRanges, pendingClips, setClipApproval, seedEdit, allCuts, moveItems } from "./edit.js?v=27";
import { seqOf, outView } from "./seq.js?v=27";
import { joinsOf, setJoin, JOIN_STYLES, SWAP_DIRS } from "./joins.js?v=27";
import { silenceCuts, findSilences, speechRanges, SILENCE } from "./cuts.js?v=27";
import { subPages, spreadWords, subStyle, SUB_SPOTS, SUB_COLORS } from "./subs.js?v=27";
import { renderTake, support, SIZES } from "./render.js?v=27";
import { BodyRig } from "./body.js?v=27";
import { processVoice, voiceKey } from "./voice.js?v=27";
import { composite, decode, mediaIds, hitImage, hitVideo, shownAt, segAt, videoNeeds, mixAudio, soundKey, layoutOf,
         SEG_KEYS, LAYOUTS, CORNER, VOL, ANIMS, SLIDE_DIRS, SPOTS, videoTime, clipEnd, TEXT_ANIMS, TEXT_SPOTS,
         sourceFor, releaseIdle } from "./layers.js?v=27";
import { addMusic, duckRanges, MUSIC_VOL, MUSIC_DUCK, DUCKS } from "./music.js?v=27";
import { IDLES, TEXT_IDLES, AMTS, BURSTS, AMBS } from "./fx.js?v=27";
import { loadFonts, TEXT_STYLES, TEXT_COLORS, FONTS, CAT_STYLES, gateY } from "./text.js?v=27";
import { CATS, DEFAULT_CAT, gradOf, gradColor, gradCss, colorsOf, videoCat } from "./look.js?v=27";
import { VideoSource, audioOf, drawVideo, supported as videoSupported } from "./video.js?v=27";
import { SOUNDS, SFX_VOL, synth, addSfx, sfxOut, sfxMediaIds, loadSounds, saveSounds, soundName } from "./sfx.js?v=27";
import { loadTitles, saveTitles, shownTitles, hiddenBuiltins, describe, applyTitle, captureTitle, putTitle, dropTitle, restoreBuiltins } from "./titles.js?v=27";

const $ = (id) => document.getElementById(id);
const fmtT = (ms) => {
  const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ROW = { takes: 0, camera: 1, effects: 2, bg: 3, media: 4, text: 5, subs: 6, markers: 7, sfx: 8, music: 9 }; // sfx / music: only when there are some (music moves up without sfx); takes since version 21, sfx since 23
const PANELS = ["cuts", "subs", "music", "library", "titles"]; // panels that are not an item on the strips
const RULER = 18, ROW_H = 25; // version 21: 25 (was 28), so the takes row fits in about the old height
const secs = (ms) => (ms / 1000).toFixed(1);
const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 150; };

// ctx: {stage, getAudio() -> AudioContext, putTake(rec), storeTake(rec), openResult(rec), say(text, bad),
//       media: {put(rec), get(id)} (the picked images, videos and music files, app.js "media:<id>"),
//       library: {list(), get(lib)} (the studio's clips), tracks: {list(), get(id)} (its music) — studio.js,
//       pc (pc.js, this computer's studio server),
//       bodySettings (body.js, the current "⚙ הגדרות"), voiceSettings (voice.js), openSettings(), onClose(saved)}
// Draft: the edit is the take's draft. It is saved on every change (400 ms later) and the bar says so ("✓ נשמר");
// "שמור וסגור" saves at once and leaves; the takes list shows it under "טיוטות" until it is rendered.
export function createEditor(ctx) {
  const { stage } = ctx;
  const ui = {
    root: $("editor"), title: $("ed-title"), play: $("ed-play"), time: $("ed-time"), undo: $("ed-undo"),
    zin: $("ed-zin"), zout: $("ed-zout"), set: $("ed-set"), tl: $("ed-tl"), content: $("ed-content"), add: $("ed-add"),
    addCam: $("ed-add-cam"), addFx: $("ed-add-fx"), addBg: $("ed-add-bg"), addImg: $("ed-add-img"), addText: $("ed-add-text"), pick: $("ed-pick"),
    add2: $("ed-add2"), addCut: $("ed-add-cut"), addHold: $("ed-add-hold"), addMark: $("ed-add-mark"), addSubs: $("ed-add-subs"), pending: $("ed-pending"),
    pickVid: $("ed-pick-vid"), pickAudio: $("ed-pick-audio"), addMusic: $("ed-add-music"), addLib: $("ed-add-lib"),
    addTitle: $("ed-add-title"), addSfx: $("ed-add-sfx"),
    comp: $("ed-comp"),
    sheet: $("ed-sheet"), shTitle: $("ed-sh-title"), shBody: $("ed-sh-body"), shHere: $("ed-sh-here"),
    shDel: $("ed-sh-del"), shOk: $("ed-sh-ok"), close: $("ed-close"), render: $("ed-render"), saved: $("ed-saved"),
    rSheet: $("render"), rOpts: $("r-opts"), rNote: $("r-note"), rGo: $("r-go"), rGoAll: $("r-go-all"), rCancel: $("r-cancel"),
    rBar: $("r-bar"), rFill: $("r-fill"), rText: $("r-text"),
  };
  let S = null; // the open editor: {rec, data, pose, edit, dur, tv, k, playing, sel, ...}
  const opts = { size: "1080", fps: 30, ss: 1 };

  // ---- open / close -----------------------------------------------------------------------------------------
  async function open(rec) {
    if (!stage.vrm) return;
    ctx.say("פותח את העורך…");
    let data;
    try { data = await readTake(rec.perf); } catch (e) { console.error(e); ctx.say("קובץ הביצוע לא נקרא.", true); return; }
    let edit;
    try { edit = checkEdit(rec.edit) ? structuredClone(rec.edit) : newEdit(data); }
    catch { ctx.say("העריכה נשמרה בגרסה חדשה יותר של הדף. לרענן את הדף.", true); return; }
    seedEdit(edit, data.header); // version 19: the pause points and thrown-away takes of a take recorded in segments
    edit.takeMs = Math.round(data.header.durationMs); // version 21: the takes can play in another order (seq.js)
    const rig = new FaceRig(stage.vrm);
    const body = new BodyRig(stage.vrm, stage, ctx.bodySettings);
    S = { rec, data, edit, pose: new PoseTrack(data, rig, body), dur: data.header.durationMs, _tv: 0, o: 0, at: null, k: 0.06,
          playing: false, sel: null, undo: [], buffer: null, raw: null, voiceKey: null, src: null, rendering: false,
          bmp: new Map(), thumbs: new Map(), videos: new Map(), sounds: new Map(), mix: null, mixKey: null, notes: new Map(),
          outMix: null, outKey: null, pages: subPages(edit.subs, edit), cutA: null, silLevel: "normal", subText: "",
          track: null, trackId: null, trackJob: Promise.resolve(), tracks: null, library: null, libQ: "",
          sfxFiles: new Map() }; // version 23: the user's sound files in edit.sfx, media id -> {blob, buf, ms}
    // the take time at the playhead; setting it (older code, tests) moves the playhead there on the output clock
    Object.defineProperty(S, "tv", { get() { return this._tv; }, set(t) { this._tv = t; this.o = O(t); this.at = null; } });
    await loadMedia(mediaIds(edit));
    await Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 4000))]); // local files; a slow one draws later
    if (data.audio) {
      try {
        const ac = ctx.getAudio(); await ac.resume();
        S.raw = await ac.decodeAudioData(await data.audio.arrayBuffer());
        await voiceNow();
      } catch (e) { console.warn("editor audio", e); }
    }
    remix();
    loadTrack(); // the music file may still be coming from the studio: it joins the sound when it is here
    loadSfxFiles();
    showSaved(rec.edit ? "saved" : "new");
    ctx.say("");
    ui.title.textContent = rec.name;
    ui.root.hidden = false;
    document.body.classList.add("editing");
    stage.background(null); // Eliran on a transparent clear; the background and the images are 2D layers (drawn())
    stage.vrm.springBoneManager?.reset();
    select(null);
    draw();
    window.__rec.editor = api;
  }
  async function close() {
    if (!S || S.rendering) return;
    pause();
    const had = !!S.rec.edit || saveTimer !== null;
    const ok = await flushSave();
    if (!S) return;
    for (const b of S.bmp.values()) b?.close?.();
    for (const v of S.videos.values()) v?.close?.();
    S = null;
    ui.root.hidden = true;
    document.body.classList.remove("editing");
    stage.place(null);
    stage.background(BG);
    stage.frame(stage.framing);
    stage.vrm?.springBoneManager?.reset();
    ctx.onClose(had && ok !== false);
  }
  ui.close.onclick = close;
  ui.set.onclick = () => { if (S && !S.rendering) ctx.openSettings(); };
  // "⚙ הגדרות" changed: the body track of the whole take is computed again (a few ms).
  function bodyChanged() { if (S && !S.rendering) S.pose.setBody(ctx.bodySettings); }
  // "🎤 קול" changed: the take's sound is processed again (voice.js); playback goes on from the same point.
  async function voiceNow() {
    if (!S?.raw) return;
    const key = voiceKey(ctx.voiceSettings);
    if (key === S.voiceKey) return;
    const s0 = S, buf = await processVoice(S.raw, ctx.voiceSettings);
    if (S !== s0) return;
    S.buffer = buf; S.voiceKey = key;
    S.mixKey = null;
    remix();
  }
  // The sound played in the editor: the voice + the background videos' sound (layers.js mixAudio, as the render).
  // Mixed again only when the voice or the video segments change; playback goes on from the same point.
  // Since version 21 the mix is made on the output clock (the voice's kept parts where they play, silent in the holds,
  // the clips on the output clock: seq.js), so it is made again when the cuts, holds or the takes' order change too.
  function remix() {
    if (!S) return;
    const sr = S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000, Q = seqOf(S.edit, S.dur), view = outView(S.edit, S.dur);
    const key = soundKey(view) + "|" + S.voiceKey + "|" + sr + "|" + [...S.sounds.keys()].join(",") + "|" + JSON.stringify(Q.kept) + "|" + Q.outLen;
    if (key === S.mixKey) { recut(); return; } // the mix is the same; the music may have changed
    S.mixKey = key;
    const sounds = new Map([...S.sounds].filter(([, b]) => b && b.sampleRate === sr));
    S.mix = mixAudio({ voice: S.buffer, voiceStart: S.data.header.audio?.startMs ?? 0, edit: view, sounds, lengthMs: Q.outLen, sampleRate: sr, kept: Q.kept });
    S.outKey = null;
    recut();
  }
  // The output's sound: the mix, then the music under it, ducked while he talks (version 16, music.js).
  function recut() {
    if (!S) return;
    const m = S.edit.music, tr = m && S.track?.id === m.track ? S.track.buf : null;
    const fxs = sfxOut(S.edit, S.dur); // version 23: the sound effects on top (sfx.js, as the render)
    const key = JSON.stringify([S.mixKey, tr ? [m.track, m.vol, m.duck, m.from] : 0, fxs, [...S.sfxFiles.keys()]]);
    if (key === S.outKey) return;
    S.outKey = key;
    let out = S.mix;
    if (tr && (!out || out.sampleRate === tr.sampleRate))
      out = addMusic(out, tr, m, duckRanges(S.buffer, voiceStart(), S.edit), outLength(S.edit, S.dur));
    if (fxs.length) {
      const sr = out?.sampleRate || S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
      out = addSfx(out, fxs, new Map([...S.sfxFiles].map(([id, f]) => ["media:" + id, f.buf])), outLength(S.edit, S.dur), sr);
    }
    S.outMix = out;
    if (S.playing) { pause(); play(); }
  }
  // The decoded track of edit.music: a file of the user's ("media:<id>") or the studio's music library.
  function loadTrack() {
    if (!S) return Promise.resolve();
    const id = S.edit.music?.track || null;
    if (id === S.trackId) return S.trackJob;
    S.trackId = id; S.track = null;
    const s0 = S;
    return (S.trackJob = (async () => {
      let rec = null, buf = null;
      if (id) {
        try {
          rec = id.startsWith("media:") ? await ctx.media.get(id.slice(6)) : await ctx.tracks.get(id);
          if (rec?.blob) buf = await audioOf(rec.blob, S?.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000);
        } catch (e) { console.warn("music", id, e); }
      }
      if (S !== s0 || S.trackId !== id) return;
      S.track = id ? { id, buf, blob: buf ? rec.blob : null, title: rec?.title || rec?.name || id, credit: rec?.credit || "",
                       ms: buf ? Math.round(buf.duration * 1000) : 0 } : null;
      S.outKey = null; recut(); draw();
      if (S.sel === "music") sheet();
    })());
  }
  // The user's sound files used in edit.sfx (version 23), decoded at the mix's rate; each joins the sound when it is here.
  function loadSfxFiles() {
    if (!S) return;
    const s0 = S;
    for (const id of sfxMediaIds(S.edit)) {
      if (S.sfxFiles.has(id)) continue;
      S.sfxFiles.set(id, { blob: null, buf: null, ms: 0, loading: true });
      (async () => {
        const rec = await ctx.media.get(id).catch(() => null);
        const buf = rec?.blob ? await audioOf(rec.blob, S?.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000) : null;
        if (S !== s0) return;
        S.sfxFiles.set(id, { blob: buf ? rec.blob : null, buf, ms: buf ? Math.round(buf.duration * 1000) : 0 });
        S.outKey = null; recut(); draw();
      })();
    }
  }
  let mixTimer = null;
  const remixSoon = () => { clearTimeout(mixTimer); mixTimer = setTimeout(remix, 150); };
  let voiceTimer = null;
  function voiceChanged() { clearTimeout(voiceTimer); voiceTimer = setTimeout(() => voiceNow().catch((e) => console.warn("voice", e)), 250); }

  // ---- saving (debounced) and undo ------------------------------------------------------------------------------
  let saveTimer = null;
  function changed(snapshot) {
    if (snapshot) { S.undo.push(snapshot); if (S.undo.length > 50) S.undo.shift(); }
    S.edit.updated = Date.now();
    refix(); // the playhead stays on its moment (or in its hold); never inside a cut part
    S.pages = subPages(S.edit.subs, S.edit);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 400);
    showSaved("dirty");
    remixSoon();
    loadTrack();
    loadSfxFiles();
    draw();
  }
  // -> Promise: true saved, false failed, undefined nothing to save.
  function flushSave() {
    if (!S || saveTimer === null) return Promise.resolve();
    clearTimeout(saveTimer); saveTimer = null;
    S.rec.edit = structuredClone(S.edit);
    showSaved("saving");
    const s0 = S;
    return ctx.putTake(S.rec).then(() => { if (S === s0) showSaved("saved"); return true; })
      .catch((e) => { console.error(e); if (S === s0) showSaved("fail"); ctx.say("לא הצלחתי לשמור את הטיוטה (אין מקום בטלפון?).", true); return false; });
  }
  // The save state in the bar: new (nothing edited yet), dirty, saving, saved (with the time), fail.
  function showSaved(state) {
    const t = S?.rec.edit?.updated ? new Date(S.rec.edit.updated).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : "";
    const text = { new: "טיוטה חדשה", dirty: "• שומר…", saving: "• שומר…", saved: "✓ נשמר", fail: "⚠ לא נשמר" }[state];
    ui.saved.textContent = text;
    ui.saved.dataset.state = state;
    ui.saved.title = t ? `נשמר בטלפון ${t}` : "";
    if (window.__rec) window.__rec.draftState = state;
  }
  const snap = () => JSON.stringify(S.edit);
  ui.undo.onclick = () => {
    if (!S?.undo.length) return;
    S.edit = JSON.parse(S.undo.pop());
    if (S.sel && !find(S.sel)) select(null);
    changed(null);
    if (S.sel) sheet();
  };

  // ---- playback -----------------------------------------------------------------------------------------------
  // Output time <-> take time (version 13: the cut parts are left out of the output, edit.js).
  // Since version 21 the playhead is kept on the output clock (S.o; S.tv = the take time there, the held moment in a
  // hold; S.at = the hold it is in and how far, so an edit keeps it there): seq.js.
  const O = (t) => takeToOut(S.edit, t), T = (o) => outToTake(S.edit, o);
  const Q = () => seqOf(S.edit, S.dur);
  const outDur = () => Q().outLen;
  const span = (t, tEnd) => Q().spanOut(t, tEnd); // an item from take time t to tEnd on the output: [o0, o1]
  function setO(o) {
    const f = Q().at(Math.min(outDur(), Math.max(0, o)));
    S.o = f.o; S._tv = f.t; S.at = f.hold ? { hold: f.hold.id, hu: f.hu } : null;
  }
  function refix() {
    const h = S.at && Q().pieces.find((p) => p.kind === "hold" && p.hold.id === S.at.hold);
    if (h) setO(h.o0 + Math.min(S.at.hu, h.o1 - h.o0 - 1)); else setO(O(S.tv));
  }
  function play() {
    if (!S || S.playing) return;
    if (S.o >= outDur() - 10) seek(0);
    S.playing = true;
    ui.play.textContent = "❚❚";
    const ac = ctx.getAudio(), now = performance.now(), out = S.o;
    S.p0 = { perf: now, out };
    if (S.outMix && ac) { // the output's sound (the mix on the take clock, the cuts taken out)
      const when = ac.currentTime + 0.06;
      const src = ac.createBufferSource();
      src.buffer = S.outMix;
      src.connect(ac.destination);
      src.start(when, Math.min(out / 1000, S.outMix.duration));
      S.src = src;
      S.p0 = { ac: when, out };
    }
  }
  function pause() {
    if (!S?.playing) return;
    S.playing = false;
    ui.play.textContent = "▶";
    try { S.src?.stop(); } catch { /* not started */ }
    S.src = null;
  }
  ui.play.onclick = () => (S?.playing ? pause() : play());
  function seek(t, jump = false) {
    setO(O(Math.min(S.dur, Math.max(0, t))));
    if (jump) stage.vrm.springBoneManager?.reset();
  }
  function seekOut(o, jump = false) {
    setO(o);
    if (jump) stage.vrm.springBoneManager?.reset();
  }

  // Called from the page loop before each render while the editor is open.
  function tick() {
    if (!S || S.rendering) return;
    if (S.playing) { // on the output clock: the cut parts are skipped
      const ac = ctx.getAudio(), od = outDur();
      let o = S.p0.ac != null && ac ? S.p0.out + (ac.currentTime - (ac.outputLatency || 0) - S.p0.ac) * 1000
        : S.p0.out + (performance.now() - S.p0.perf);
      if (o >= od) { o = od; pause(); }
      const prevO = S.o;
      // over a join: a smooth one blends the pose (the hat goes on); the others start the hat at rest (version 19)
      const jo = o > prevO ? joinsOf(S.edit).at(prevO, o) : null;
      if (jo && jo.style !== "smooth") stage.vrm.springBoneManager?.reset();
      setO(o);
    }
    S.pose.atOut(S.o, joinsOf(S.edit));
    applyScene(stage, sceneOut(S.edit, S.o, stage));
    const needs = videoNeeds(outView(S.edit, S.dur), S.o);
    releaseIdle(S.videos, needs);
    for (const n of needs) sourceFor(S.videos, n)?.want(n.ms); // the preview: the latest frame wins
    place();
  }

  // ---- the strips ---------------------------------------------------------------------------------------------
  // #ed-content is anchored with its right edge at the middle (the playhead) and moved right by tv*k: the item at t
  // sits t*k from the content's right edge, so the time under the playhead is always tv.
  function place() {
    const o = S.o, k = S.k;
    ui.content.style.transform = `translateX(${o * k}px)`;
    ui.time.textContent = `${fmtT(o)} / ${fmtT(outDur())}`;
    if (S.rangeEl && S.cutA != null) { // the part being marked for "🗑 מחק": from the start mark to the playhead
      const a = O(S.cutA), lo = Math.min(a, o), hi = Math.max(a, o);
      S.rangeEl.style.right = `${lo * k}px`; S.rangeEl.style.width = `${Math.max(2, (hi - lo) * k)}px`;
    }
  }
  const isCustom = (k) => Math.abs((k.zoom ?? 1) - 1) > 0.01 || Math.abs(k.panX || 0) > 0.005 || Math.abs(k.panY || 0) > 0.005;
  const camName = (k) => (isCustom(k) ? "מותאם" : SHOTS[k.shot] || "מלא");
  // Pending clips (approved: false) by media id: the slots that show them.
  const pendingIds = () => new Set(pendingClips(S.edit).map((c) => (c.start ? S.edit.bg0vid || S.edit.bg0img : c.item.vid || c.item.img)).filter(Boolean));
  function draw() {
    if (!S) return;
    const { k, dur, edit } = S, c = ui.content, od = outDur(), pend = pendingIds();
    const hasSfx = !!edit.sfx?.length;
    ui.tl.classList.toggle("has-music", !!edit.music);
    ui.tl.classList.toggle("has-sfx", hasSfx);
    c.replaceChildren();
    c.style.width = `${od * k}px`;
    // ruler (output time)
    const ruler = el("div", "ed-ruler"); c.append(ruler);
    const step = k > 0.09 ? 500 : k > 0.03 ? 1000 : k > 0.012 ? 5000 : 10000;
    for (let t = 0; t <= od; t += step) {
      const tick = el("span", (t / 1000) % 1 === 0 ? "" : "half", (t / 1000) % 1 === 0 ? fmtT(t).replace(/\.0$/, "") : "");
      tick.style.right = `${t * k}px`;
      ruler.append(tick);
    }
    const rows = Object.keys(ROW).map((name) => {
      const i = name === "music" && !hasSfx ? ROW.sfx : ROW[name]; // without sounds the music strip moves up
      const r = el("div", "ed-row"); r.style.top = `${RULER + i * ROW_H}px`; c.append(r);
      if ((name === "sfx" && !hasSfx) || (name === "music" && !edit.music)) r.hidden = true;
      return r;
    });
    // a block from take time t to tEnd, placed on the output (a block inside a cut part shrinks to a stub at the cut)
    const item = (row, id, t, tEnd, label, bg, fg, minW = 18) => {
      const [a, b] = span(t, tEnd);
      const it = el("div", "it" + (S.sel === id ? " sel" : "") + (b - a < 1 && tEnd > t ? " gone" : ""), label);
      it.dataset.id = id;
      it.style.right = `${a * k}px`;
      it.style.width = `${Math.max(minW, (b - a) * k)}px`;
      it.style.background = bg;
      if (fg) it.style.color = fg;
      rows[row].append(it);
      return it;
    };
    // version 21: the takes (sections of the recording, seq.js) in output order, the holds on them, and the handles
    // of the selected block (drag an edge = shorter / longer)
    const handles = (it, start = true) => {
      for (const edge of start ? ["start", "end"] : ["end"]) { const h = el("div", "hdl " + edge); h.dataset.edge = edge; it.append(h); }
    };
    const Qs = Q();
    Qs.sections.forEach((sec) => {
      if (!sec.pieces.some((p) => p.kind === "play")) return;
      const id = "take:" + sec.from, it = el("div", "it take" + (sec.n % 2 ? "" : " alt") + (S.sel === id ? " sel" : ""),
        `🎬 ${sec.n} · ${secs(sec.o1 - sec.o0)}″`);
      it.dataset.id = id;
      it.style.right = `${sec.o0 * k}px`; it.style.width = `${Math.max(18, (sec.o1 - sec.o0) * k)}px`;
      if (S.sel === id) handles(it);
      rows[ROW.takes].append(it);
      for (const p of sec.pieces) {
        if (p.kind !== "hold") continue;
        const hid = "hold:" + p.hold.id, h = el("div", "it hold" + (S.sel === hid ? " sel" : ""), "⏸");
        h.dataset.id = hid;
        h.style.right = `${p.o0 * k}px`; h.style.width = `${Math.max(12, (p.o1 - p.o0) * k)}px`;
        if (S.sel === hid) handles(h, false);
        rows[ROW.takes].append(h);
      }
    });
    const withThumb = (it, img) => {
      const u = img && S.thumbs.get(img);
      if (!u) return;
      it.style.backgroundImage = `url(${u})`;
      it.classList.add("img");
    };
    const pendMark = (it, mid) => { if (mid && pend.has(mid)) { it.classList.add("pending"); it.textContent = "⏳ " + it.textContent; } };
    // camera: the start view, then each key with its move
    const keys = [...edit.camera].sort((a, b) => a.t - b.t);
    item(ROW.camera, "cam0", 0, Math.min(keys[0]?.t ?? dur, 1500), "פתיחה: " + camName(edit.cam0), "#8f63c2", "#fff");
    for (const key of keys) item(ROW.camera, key.id, key.t, key.t + (key.move || 0), `${camName(key)}${key.move ? "" : " ✂"}`, "#C77DFF");
    // effects
    for (const e of edit.effects) item(ROW.effects, e.id, e.t, e.t + e.dur, EFFECTS[e.type]?.name + (e.dir && (e.type === "enter" || e.type === "exit") ? " " + DIRS[e.dir] : ""), EFFECTS[e.type]?.screen ? "#FFB86B" : "#FF8FCF"); // version 22: screen effects in peach
    // background: segments to the next change
    const bgs = [...edit.bg].sort((a, b) => a.t - b.t);
    const segs = [{ id: "bg0", t: 0, color: edit.bg0, grad: edit.bg0grad, img: edit.bg0img, vid: edit.bg0vid, layout: edit.bg0layout, vto: edit.bg0vto }, ...bgs];
    segs.forEach((b, i) => {
      const end = segs[i + 1]?.t ?? dur;
      const gr = gradOf(b.grad);
      const name = b.vid ? (S.videos.get(b.vid) ? "🎬 " + LAYOUTS[layoutOf(b)] + (b.vto != null ? " ✂" : "") : "⚠ וידאו חסר") : b.img ? "🖼 תמונה"
        : gr ? CATS[gr.cat].name + (gr.night ? " · לילה" : "")
        : COLORS.find((x) => x.color.toLowerCase() === b.color.toLowerCase())?.name || b.color;
      const it = item(ROW.bg, b.id, b.t, end, name, b.color, light(b.color) ? "#16101C" : "#FFF6EE");
      withThumb(it, b.vid || b.img);
      pendMark(it, b.vid || b.img);
    });
    // images and pop-up videos (version 16)
    for (const m of edit.media) {
      const icon = m.vid ? "🎬" : "🖼";
      const it = item(ROW.media, m.id, m.t, m.t + m.dur, m.layer === "back" ? icon + " מאחור" : icon, "#3DD9C9", "#16101C");
      withThumb(it, m.vid || m.img);
      if (m.vid ? !S.videos.get(m.vid) : !S.bmp.get(m.img)) it.textContent = "⚠ חסרה";
      pendMark(it, m.vid || m.img);
    }
    // texts: the first line, on the text's own color (the box color for box / highlight)
    for (const x of edit.texts) {
      const c = x.color || TEXT_STYLES[x.style]?.color || "#FFF6EE";
      item(ROW.text, x.id, x.t, x.t + x.dur, "T " + (String(x.text || "").split("\n")[0] || "…"), c, light(c) ? "#16101C" : "#FFF6EE");
    }
    const selEl = S.sel && ["effects", "media", "text"].includes(kindOf(S.sel)) ? c.querySelector(`.it[data-id="${CSS.escape(S.sel)}"]`) : null;
    if (selEl) handles(selEl);
    // subtitles (version 13): one block per page of words
    for (const pg of S.pages) item(ROW.subs, "sub:" + pg.i, pg.from, pg.show, pg.words.map((w) => w.w).join(" "), "#FFF6EE", "#16101C");
    // markers (version 13): a point with its note
    for (const m of edit.markers) item(ROW.markers, m.id, m.t, m.t, "📍 " + (String(m.note || "").split("\n")[0] || "…"), "#FFD23F", "#16101C", 64);
    // the sound effects (version 23): a block as long as the sound
    if (hasSfx) {
      const mine = loadSounds();
      // a block ends where the next sound starts, so sounds close together stay apart (each its start and name)
      const list = [...edit.sfx].sort((p, q) => p.t - q.t);
      list.forEach((x, i) => {
        const f = String(x.snd).startsWith("media:") ? S.sfxFiles.get(x.snd.slice(6)) : null;
        const ms = SOUNDS[x.snd]?.ms || f?.ms || 800, gone = !SOUNDS[x.snd] && (!f || (!f.loading && !f.buf));
        const end = Math.min(x.t + ms, list[i + 1] && list[i + 1].t > x.t ? list[i + 1].t : Infinity);
        item(ROW.sfx, x.id, x.t, end, (gone ? "⚠ " : "🔊 ") + soundName(x.snd, mine), "#6C85FF", "#FFFFFF", list[i + 1] ? 16 : 34);
      });
    }
    // the music (version 16): one block under the whole video
    if (edit.music) {
      const tr = S.track?.id === edit.music.track ? S.track : null;
      item(ROW.music, "music", 0, dur, "🎵 " + (tr ? (tr.buf ? tr.title : "⚠ המוזיקה חסרה") : "טוען…"), "#A6E35A", "#16101C");
    }
    // the cuts: a ✂ on the ruler where the output jumps over a cut part (tap = its panel, "↺ החזר")
    for (const cut of edit.cuts) {
      if (cut.from >= dur) continue;
      const m = el("div", "it cutmark" + (S.sel === cut.id ? " sel" : ""), "✂");
      m.dataset.id = cut.id;
      m.style.right = `${O(cut.from) * k - 11}px`;
      c.append(m);
    }
    // version 19: 🎬 a take thrown away while recording ("↺ שוב"; faded when it was brought back), ⏸ a pause point
    for (const d of edit.drops || []) {
      if (d.from >= dur) continue;
      const m = el("div", "it cutmark dropmark" + (d.on === false ? " off" : "") + (S.sel === d.id ? " sel" : ""), "🎬");
      m.dataset.id = d.id;
      m.style.right = `${O(d.from) * k - 11}px`;
      c.append(m);
    }
    for (const j of joinsOf(edit).list) {
      if (j.kind !== "pause") continue;
      const p = j.owners.find((x) => x.t != null), id = "join:" + p.id;
      const m = el("div", "it cutmark joinmark" + (S.sel === id ? " sel" : ""), "⏸");
      m.dataset.id = id;
      m.style.right = `${j.o * k - 11}px`;
      c.append(m);
    }
    S.rangeEl = null;
    if (S.cutA != null) { S.rangeEl = el("div", "ed-range"); c.append(S.rangeEl); }
    // "⏳ N קליפים ממתינים לאישור": tap = the first one
    ui.pending.hidden = !pend.size;
    ui.pending.textContent = `⏳ ${pend.size === 1 ? "קליפ אחד ממתין" : `${pend.size} קליפים ממתינים`} לאישור שלך · לחיצה = לבדוק`;
    place();
    ui.undo.disabled = !S.undo.length;
  }
  ui.zin.onclick = () => { if (S) { S.k = Math.min(0.3, S.k * 1.5); draw(); } };
  ui.zout.onclick = () => { if (S) { S.k = Math.max(0.006, S.k / 1.5); draw(); } };

  // drag = scrub (or move the selected block); a tap selects the block under the finger. Version 21: the edges of the
  // selected block (.hdl) make it shorter / longer; a selected take is dragged to another place in the order.
  let drag = null;
  ui.tl.addEventListener("pointerdown", (e) => {
    if (!S || S.rendering) return;
    const id = e.target.closest?.(".it")?.dataset.id ?? null, edge = e.target.closest?.(".hdl")?.dataset.edge || null;
    const sized = edge && id === S.sel ? id : null, take = !sized && id === S.sel && kindOf(id) === "take" ? id : null;
    const moving = !sized && !take && id && id === S.sel && movable(id) ? find(id) : null;
    drag = { x0: e.clientX, o0: S.o, id, moving, sized, edge, take, ot0: moving ? span(moving.t, moving.t)[0] : 0, moved: false,
             before: moving || sized || take ? snap() : null };
    if (sized) drag.ref = sizeRef(id);
    ui.tl.setPointerCapture(e.pointerId);
    if (S.playing && !moving && !sized && !take) pause();
  });
  ui.tl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true;
    const dO = -dx / S.k; // later on the output (time runs right to left)
    if (drag.sized) { resize(drag, dO); draw(); }
    else if (drag.take) { reorder(drag, dO); draw(); }
    else if (drag.moving) { // moved on the output: lands on the take time there (never inside a cut part)
      drag.moving.t = Math.round(T(Math.min(outDur(), Math.max(0, drag.ot0 + dO))));
      draw();
    } else seekOut(drag.o0 - dO);
  });
  const up = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if ((d.moving || d.sized || d.take) && d.moved) { changed(d.before); sheet(); return; }
    if (!d.moved) select(d.id);
  };
  ui.tl.addEventListener("pointerup", up);
  ui.tl.addEventListener("pointercancel", up);

  // ---- takes and holds (version 21, seq.js) ----------------------------------------------------------------------
  // A take = a section of the recording (between pause points / thrown-away takes). Its block on the "טייקים" strip:
  // drag it = another place in the order (edit.order), drag its edges = shorter (a cut at that end) or longer (the cut
  // part comes back, and past the recorded end a hold: Eliran waits). A hold (edit.holds) has its own block on it.
  const secOf = (id) => Q().byTake.find((x) => "take:" + x.from === id) || null;
  const plays = (sec) => sec.pieces.filter((p) => p.kind === "play");
  const firstKept = (sec) => plays(sec)[0]?.t0 ?? sec.from;
  const lastKept = (sec) => plays(sec).at(-1)?.t1 ?? sec.from;
  const holdAt = (t, end) => (S.edit.holds || []).find((h) => !!h.end === !!end && Math.abs(h.t - t) <= 1) || null;
  const r100 = (ms) => Math.round(ms / 100) * 100;
  // the take range [a, b) back in the video: the cuts over it are cut back (the thrown-away takes are not touched)
  function keepRange(a, b) {
    if (b - a < 1) return;
    const out = [];
    for (const c of S.edit.cuts) {
      if (c.to <= a || c.from >= b) { out.push(c); continue; }
      if (c.from < a) out.push({ ...c, to: a });
      if (c.to > b) out.push({ ...c, id: c.from < a ? newId() : c.id, from: b });
    }
    S.edit.cuts = mergeCuts(out);
  }
  function cutRange(a, b) { if (b - a >= 1) S.edit.cuts = mergeCuts([...S.edit.cuts, { id: newId(), from: Math.round(a), to: Math.round(b) }]); }
  // the take's first kept moment -> s (its start hold goes along)
  function trimStart(sec, s) {
    const f = firstKept(sec), h = holdAt(f, false);
    if (s < f) keepRange(s, f); else if (s > f) cutRange(f, s);
    if (h) h.t = Math.round(s);
  }
  // the take's kept end -> e (its end hold goes along)
  function trimEnd(sec, e) {
    const l = lastKept(sec), h = holdAt(l, true);
    if (e > l) keepRange(l, e); else if (e < l) cutRange(e, l);
    if (h) h.t = Math.round(e);
  }
  function setHold(t, end, dur) {
    let h = holdAt(t, end);
    if (dur < 100) { if (h) S.edit.holds = S.edit.holds.filter((x) => x !== h); return null; }
    if (!h) { h = { id: newId(), t: Math.round(t), dur: 0, ...(end ? { end: true } : {}) }; (S.edit.holds ??= []).push(h); }
    h.dur = Math.min(10000, r100(dur));
    return h;
  }
  // What an edge drag starts from (the block as it was).
  function sizeRef(id) {
    const k = kindOf(id), it = find(id);
    if (k === "take") return { sec: it.from };
    if (k === "hold") return { dur: it.dur };
    return { t: it.t, dur: it.dur, end: it.t + it.dur, o: span(it.t, it.t + it.dur) };
  }
  // An edge moved by dO ms of output (+ = later). Every move starts again from the edit as it was (drag.before).
  function resize(d, dO) {
    const k = kindOf(d.sized), b = JSON.parse(d.before);
    if (k === "take") {
      S.edit.cuts = b.cuts; S.edit.holds = b.holds || [];
      const sec = Q().byTake.find((x) => x.from === d.ref.sec);
      if (!sec) return;
      // the edit as it was: its first / last kept moment, its holds at both ends, where the kept part plays
      const f = firstKept(sec), l = lastKept(sec), MIN = 300, Q0 = Q();
      const hs = holdAt(f, false)?.dur || 0, he = holdAt(l, true)?.dur || 0, c0 = sec.o0 + hs, c1 = sec.o1 - he;
      const tAt = (o) => Q0.at(Math.min(c1 - 1, Math.max(c0, o))).t; // the take moment at output o (inside the kept part)
      if (d.edge === "start") {
        const grow = -dO; // earlier = longer
        if (hs > 0 && hs + grow >= 100) setHold(f, false, hs + grow);   // a hold there: it changes first
        else if (grow > 0) {                                            // the cut part comes back, then a hold
          const s = Math.max(sec.from, f - grow), rest = grow - (f - s);
          trimStart(sec, s);
          if (rest >= 100) setHold(s, false, rest);
        } else {
          const shrink = -grow - hs, s = Math.min(l - MIN, tAt(c0 + shrink));
          if (hs) setHold(f, false, 0);
          trimStart(sec, Math.max(f, s));
        }
      } else {
        const grow = dO;
        if (he > 0 && he + grow >= 100) setHold(l, true, he + grow);
        else if (grow > 0) {
          const e = Math.min(sec.to, l + grow), rest = grow - (e - l);
          trimEnd(sec, e);
          if (rest >= 100) setHold(e, true, rest);
        } else {
          const shrink = -grow - he, e = Math.max(f + MIN, shrink > 0 ? tAt(c1 - shrink) : l);
          if (he) setHold(l, true, 0);
          trimEnd(sec, Math.min(l, e));
        }
      }
      return;
    }
    if (k === "hold") {
      const h = S.edit.holds.find((x) => "hold:" + x.id === d.sized);
      if (h) h.dur = Math.max(100, Math.min(10000, r100(d.ref.dur + dO)));
      return;
    }
    const it = find(d.sized), r = d.ref; // an effect, image or text: its start or end moves on the output
    if (d.edge === "end") it.dur = Math.max(100, Math.round(T(Math.max(r.o[0], r.o[1] + dO)) - r.t));
    else { const t = Math.round(T(Math.min(r.o[1] - 100, Math.max(0, r.o[0] + dO)))); it.t = Math.min(t, r.end - 100); it.dur = r.end - it.t; }
  }
  // The selected take dragged by dO ms: its place in the order among the takes that play.
  function reorder(d, dO) {
    const b = JSON.parse(d.before);
    if (b.order) S.edit.order = b.order; else delete S.edit.order;
    const all = [...Q().sections], me = all.find((x) => "take:" + x.from === d.take);
    if (!me) return;
    const c = (me.o0 + me.o1) / 2 + dO, rest = all.filter((x) => x !== me), vis = rest.filter((x) => plays(x).length);
    const i = vis.filter((x) => (x.o0 + x.o1) / 2 < c).length;
    if (i < vis.length) rest.splice(rest.indexOf(vis[i]), 0, me); else rest.splice(rest.indexOf(vis[vis.length - 1]) + 1, 0, me);
    const order = rest.map((x) => x.from);
    if (order.every((x, j) => j === 0 || x > order[j - 1])) delete S.edit.order; else S.edit.order = order;
  }
  // A take one step earlier / later (the panel's buttons).
  function stepTake(sec, dir) {
    const all = [...Q().sections], vis = all.filter((x) => plays(x).length), i = vis.indexOf(vis.find((x) => x.from === sec.from)), j = i + dir;
    if (i < 0 || j < 0 || j >= vis.length) return;
    const before = snap(), rest = all.filter((x) => x.from !== sec.from), me = all.find((x) => x.from === sec.from);
    if (dir < 0) rest.splice(rest.indexOf(vis[j]), 0, me); else rest.splice(rest.indexOf(vis[j]) + 1, 0, me);
    const order = rest.map((x) => x.from);
    if (order.every((x, k) => k === 0 || x > order[k - 1])) delete S.edit.order; else S.edit.order = order;
    changed(before); sheet();
  }
  function takePanel(sec, body) {
    const len = sec.o1 - sec.o0, vis = Q().sections.filter((x) => plays(x).length), pos = vis.indexOf(sec);
    const f = firstKept(sec), l = lastKept(sec), hs = holdAt(f, false), he = holdAt(l, true);
    body.append(el("p", "ed-tip", "גוררים את הטייק כדי לשנות את הסדר. מושכים קצה כדי לקצר או להאריך; משיכה מעבר לסוף = אלירן מחכה בשקט."));
    body.append(el("p", "ed-val", `${fmtT(len)} בסרטון · הוקלט ${fmtT(Math.min(sec.to, S.dur) - sec.from)}`));
    body.append(buttons("", [
      ["▶ נגן את הטייק", () => { seekOut(sec.o0, true); play(); }],
      ["🎙 הקלט מחדש", () => redo(sec)],
    ]));
    if (vis.length > 1) body.append(buttons("מקום בסרטון", [
      pos > 0 && ["→ להקדים", () => stepTake(sec, -1)],
      pos < vis.length - 1 && ["להאחר ←", () => stepTake(sec, 1)],
    ]));
    body.append(buttons("אלירן מחכה", [
      [he ? `⏸ בסוף: ${secs(he.dur)} ש׳` : "⏸ החזקה בסוף", () => { if (he) select("hold:" + he.id); else { const before = snap(), h = setHold(l, true, 1000); changed(before); select("hold:" + h.id); } }],
      [hs ? `⏸ בהתחלה: ${secs(hs.dur)} ש׳` : "⏸ החזקה בהתחלה", () => { if (hs) select("hold:" + hs.id); else { const before = snap(), h = setHold(f, false, 1000); changed(before); select("hold:" + h.id); } }],
    ]));
    // a take recorded again ("🎙 הקלט מחדש"): the other version, one tap back
    const other = S.edit.drops.find((x) => x.on !== false && x.redo != null && Math.abs(x.redo - sec.from) <= 1)
      || S.edit.drops.find((x) => x.on !== false && x.redoOf != null && Math.abs(x.redoOf - sec.from) <= 1);
    if (other) body.append(buttons("", [["⇄ החזר את הגרסה הקודמת", () => swapVersion(sec, other)]]));
    const j = joinsOf(S.edit).list.find((x) => Math.abs(x.o - sec.o0) < 1);
    if (j) joinRow(j, body);
    if (S.edit.order?.length) body.append(buttons("", [["↺ הסדר המקורי של הטייקים", () => { const before = snap(); delete S.edit.order; changed(before); sheet(); }]]));
  }
  // The new version of a take and the old one change places (the old one plays where the new one played).
  function swapVersion(sec, d) {
    const before = snap(), oldFrom = d.from, oldTo = d.to, order = Q().sections.map((x) => (x.from === sec.from ? oldFrom : x.from === oldFrom ? sec.from : x.from));
    d.on = false; delete d.redo; delete d.redoOf;
    const nd = { id: newId(), from: sec.from, to: Math.min(sec.to, S.dur), on: true, redoOf: oldFrom };
    S.edit.drops.push(nd);
    S.edit.order = order;
    // the things placed on the take go with it
    moveItems(S.edit, sec.from, nd.to, oldFrom, oldTo);
    changed(before); select("take:" + oldFrom);
  }
  function holdPanel(h, body) {
    body.append(el("p", "ed-tip", "אלירן מחכה בתנוחה של הרגע הזה: נושם וממצמץ, הפה סגור, בלי קול. כותרות, תמונות, וידאו ומוזיקה ממשיכים."));
    body.append(chips("משך", [[500, "0.5 ש׳"], [1000, "1 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"]], h.dur, (v) => { h.dur = v; }));
    const fine = el("div", "ed-field"), row = el("div", "chips"), val = el("span", "ed-val", secs(h.dur) + "″");
    const step = (d) => { const before = snap(); h.dur = Math.max(100, Math.min(10000, r100(h.dur + d))); changed(before); sheet(); };
    const minus = el("button", "", "−0.1"), plus = el("button", "", "+0.1");
    minus.onclick = () => step(-100); plus.onclick = () => step(100);
    row.append(minus, val, plus); fine.append(el("span", "ed-lbl2", "דיוק"), row); body.append(fine);
  }
  // "⏸ אלירן מחכה לה" in the panel of an image / text: a hold where it starts, so it comes in while he is quiet.
  function waitFor(it) {
    const t = isCut(S.edit, it.t) ? T(O(it.t)) : it.t, h = holdAt(t, false);
    const entry = Math.max(800, Math.min(4000, r100(shownAt(it) - it.t + 1000)));
    if (!h) return buttons("", [["⏸ אלירן מחכה לה", () => { const before = snap(), x = setHold(t, false, entry); changed(before); seekOut(span(t, t)[0], true); sheet(); x && flash(`אלירן מחכה ${secs(x.dur)} ש׳ בזמן שהיא נכנסת. אפשר לשנות כאן.`); }]]);
    const wrap = el("div");
    wrap.append(chips("⏸ אלירן מחכה", [[0, "לא"], [800, "0.8 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [h.dur, `${secs(h.dur)} ש׳`]]
      .filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i), h.dur, (v) => { if (v) h.dur = v; else S.edit.holds = S.edit.holds.filter((x) => x !== h); }));
    return wrap;
  }
  // "⏸ החזק כאן": a hold at the playhead (in a hold: that hold).
  function holdHere() {
    pause();
    if (S.at) { select("hold:" + S.at.hold); return; }
    const t = Math.round(S.tv), before = snap(), h = setHold(t, false, holdAt(t, false)?.dur || 1000);
    changed(before); seekOut(span(t, t)[0], true); select("hold:" + h.id);
  }
  // "🎙 הקלט מחדש": the page records the take again (app.js) and appends it to this performance file.
  async function redo(sec) {
    if (!ctx.rerecord) return;
    pause();
    // the ghost to line up with: Eliran (no background) at the take's start, as the recording screen shows it
    seekOut(sec.o0 + 1, true); tick(); stage.renderer.render(stage.scene, stage.camera);
    const ghost = document.createElement("canvas"); ghost.width = 720; ghost.height = 1280;
    ghost.getContext("2d").drawImage(stage.renderer.domElement, 0, 0, 720, 1280);
    const info = { from: sec.from, to: Math.min(sec.to, S.dur), n: sec.n, ghost };
    const rec = S.rec;
    await close();
    ctx.rerecord(rec, info);
  }

  // ---- items ---------------------------------------------------------------------------------------------------
  function find(id) {
    const e = S.edit;
    if (id === "cam0") return e.cam0;
    // the start segment: its fields live on the edit as bg0 (the color) and bg0<field> (layers.js SEG_KEYS)
    if (id === "bg0") return new Proxy({}, {
      get: (_, k) => (k === "id" ? "bg0" : k === "t" || k === "fade" ? 0 : k === "color" ? e.bg0 : SEG_KEYS.includes(k) ? e["bg0" + k] : undefined),
      set: (_, k, v) => {
        if (k === "color") e.bg0 = v;
        else if (SEG_KEYS.includes(k)) { if (v === undefined) delete e["bg0" + k]; else e["bg0" + k] = v; }
        return true;
      },
    });
    if (PANELS.includes(id)) return {}; // the "✂ חיתוך" / "💬 כתוביות" / "🎵 מוזיקה" / "📚 מדיה" panels (no item)
    if (String(id).startsWith("sub:")) return S.pages[Number(id.slice(4))] || null; // a page of subtitles
    if (String(id).startsWith("take:")) return secOf(id); // version 21: a take (seq.js section)
    if (String(id).startsWith("hold:")) return (e.holds || []).find((x) => x.id === id.slice(5)) || null;
    return e.camera.find((x) => x.id === id) || e.effects.find((x) => x.id === id) || e.bg.find((x) => x.id === id)
      || e.media.find((x) => x.id === id) || e.texts.find((x) => x.id === id) || e.cuts.find((x) => x.id === id)
      || e.markers.find((x) => x.id === id) || e.drops.find((x) => x.id === id) || (e.sfx || []).find((x) => x.id === id)
      || (String(id).startsWith("join:") ? e.joins.find((x) => x.id === id.slice(5)) : null) || null;
  }
  const FIXED_KINDS = ["cut", "page", "drop", "join", "take", "hold"];
  const movable = (id) => id !== "cam0" && id !== "bg0" && !PANELS.includes(id) && !FIXED_KINDS.includes(kindOf(id));
  const kindOf = (id) => (PANELS.includes(id) ? id : String(id).startsWith("sub:") ? "page"
    : id === "cam0" || S.edit.camera.some((x) => x.id === id) ? "camera"
    : S.edit.effects.some((x) => x.id === id) ? "effects" : S.edit.media.some((x) => x.id === id) ? "media"
    : S.edit.texts.some((x) => x.id === id) ? "text" : S.edit.cuts.some((x) => x.id === id) ? "cut"
    : S.edit.markers.some((x) => x.id === id) ? "marker" : S.edit.drops.some((x) => x.id === id) ? "drop"
    : S.edit.sfx?.some((x) => x.id === id) ? "sfx"
    : String(id).startsWith("join:") ? "join" : String(id).startsWith("take:") ? "take" : String(id).startsWith("hold:") ? "hold" : "bg");
  const onTop = (id) => !!id && (S.edit.media.some((x) => x.id === id) || S.edit.texts.some((x) => x.id === id));
  function select(id) {
    if (S) S.sel = id;
    const m = id && (S?.edit.media.find((x) => x.id === id) || S?.edit.texts.find((x) => x.id === id));
    if (m && !S.playing && (S.tv < shownAt(m) || S.tv > m.t + m.dur - 260)) seek(Math.min(shownAt(m), m.t + m.dur), true);
    if (id && S && !S.playing) { // a marker / a subtitle page / a cut: the playhead goes there
      const k = kindOf(id), it = find(id);
      if (k === "marker" || k === "sfx") seek(it.t, true);
      else if (k === "page" && it && (S.tv < it.from || S.tv >= it.show)) seek(it.from + 1, true);
      else if (k === "cut") seek(it.to, true);
      else if (k === "drop") seek(it.on === false ? it.from : it.to, true);
      else if (k === "join") seek(it.t, true);
      else if (k === "take" && it && (S.o < it.o0 || S.o >= it.o1)) seekOut(it.o0, true);
      else if (k === "hold" && it) { const p = Q().pieces.find((x) => x.hold === it); if (p && (S.o < p.o0 || S.o >= p.o1)) seekOut(p.o0, true); }
    }
    if (S && id !== "cuts") S.cutA = null;
    ui.sheet.hidden = !id;
    ui.add.hidden = ui.add2.hidden = !!id;
    if (id) sheet();
    draw();
  }
  ui.shOk.onclick = () => select(null);
  ui.shDel.onclick = () => {
    const id = S.sel; if (!id || id === "cam0" || id === "bg0") return;
    const before = snap();
    if (kindOf(id) === "take") { // the take out of the video: a cut over it ("✂" on the ruler puts it back)
      const sec = find(id);
      if (!sec || outDur() - (sec.o1 - sec.o0) < 500) { flash("אי אפשר להוציא את הטייק האחרון.", true); return; }
      cutRange(sec.from, Math.min(sec.to, S.dur)); S.sel = null; changed(before); select(null); return;
    }
    if (kindOf(id) === "hold") { S.edit.holds = S.edit.holds.filter((x) => "hold:" + x.id !== id); S.sel = null; changed(before); select(null); return; }
    if (kindOf(id) === "page") { // the page's words go
      const refs = new Set(find(id)?.words.map((w) => w.ref));
      S.edit.subs.words = S.edit.subs.words.filter((w) => !refs.has(w));
      if (!S.edit.subs.words.length) S.edit.subs = null;
    }
    for (const list of [S.edit.camera, S.edit.effects, S.edit.bg, S.edit.media, S.edit.texts, S.edit.markers, S.edit.sfx || []]) { const i = list.findIndex((x) => x.id === id); if (i >= 0) list.splice(i, 1); }
    S.sel = null; changed(before); select(null);
  };
  ui.shHere.onclick = () => {
    const it = find(S.sel); if (!it || S.sel === "cam0" || S.sel === "bg0") return;
    const before = snap();
    if (kindOf(S.sel) === "page") shiftPage(it, Math.round(S.tv) - it.from); else it.t = Math.round(S.tv);
    changed(before); sheet();
  };

  ui.addCam.onclick = () => {
    const before = snap(), now = cameraAt(outView(S.edit, S.dur), S.o, stage.shots);
    // the new key starts as the other framing (the usual "now go close"), keeping nothing custom
    const cur = [...S.edit.camera].filter((x) => x.t <= S.tv).sort((a, b) => b.t - a.t)[0] || S.edit.cam0;
    const shot = cur.shot === "close" && !isCustom(cur) ? "body" : (now.dist > stage.shots.close.dist * 1.2 ? "close" : "body");
    const key = { id: newId(), t: Math.round(S.tv), shot, zoom: 1, panX: 0, panY: 0, move: 600, ease: "smooth" };
    S.edit.camera.push(key); changed(before); select(key.id);
  };
  ui.addFx.onclick = () => {
    const before = snap(), fx = { id: newId(), t: Math.round(S.tv), type: "bounce", dur: EFFECTS.bounce.dur, strength: 1 };
    S.edit.effects.push(fx); changed(before); select(fx.id);
  };
  ui.addBg.onclick = () => {
    const before = snap(), t = Math.round(S.tv), seg = curSeg();
    let b;
    if (seg.vid) { // a change while a video plays: the same video goes on (to change the layout mid-video)
      b = { ...goOn(seg, t), layout: layoutOf(seg) === "full" ? "split" : "full" };
    } else {
      // the next category's gradient (version 20), in the same light or night as the one before
      const keys = Object.keys(CATS), o = gradOf(seg.grad) || { cat: keys[keys.length - 1], night: false };
      const grad = keys[(keys.indexOf(o.cat) + 1) % keys.length] + (o.night ? "/night" : "");
      b = { id: newId(), t, color: gradColor(grad), grad, fade: 0 };
    }
    S.edit.bg.push(b); changed(before); select(b.id);
  };

  // The background segment on screen at the playhead (version 21: on the output clock), as the edit's own object.
  function curSeg() {
    const c = segAt(outView(S.edit, S.dur), S.o).cur;
    return c.src || (c.id === "bg0" ? segAt(S.edit, -1).cur : c);
  }
  // A new background change at t that goes on with segment seg's video from where it is (same trim end, sound, window).
  function goOn(seg, t) {
    const v = outView(S.edit, S.dur), vs = v.bg.find((x) => x.id === seg.id) || segAt(v, -1).cur; // the video plays on the output clock (version 21)
    const b = { id: newId(), t, color: seg.color, fade: 0, vid: seg.vid, vfrom: Math.round(videoTime(vs, S.o)), vto: seg.vto,
                vend: seg.vend, layout: layoutOf(seg), fit: seg.fit, vol: seg.vol ?? VOL, vx: seg.vx, vy: seg.vy, vw: seg.vw,
                lib: seg.lib, approved: seg.approved }; // the same clip goes on (a suggested one stays pending)
    for (const k of Object.keys(b)) if (b[k] === undefined) delete b[k];
    return b;
  }

  // The panel under the strips for the selected block.
  function chips(label, values, current, set) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const [v, text] of values) {
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", String(v === current));
      b.onclick = () => { const before = snap(); set(v); changed(before); sheet(); };
      row.append(b);
    }
    return wrap;
  }
  function slider(label, min, max, step, value, set, ends, show) {
    const wrap = el("div", "ed-field ed-slide"), input = el("input"), val = show ? el("output", "ed-val") : null;
    Object.assign(input, { type: "range", min, max, step, value });
    input.dir = "ltr";
    let before = null;
    const paint = () => { if (val) val.textContent = show(Number(input.value)); };
    paint();
    input.onpointerdown = () => { before = snap(); };
    input.oninput = () => { if (!before) before = snap(); set(Number(input.value)); paint(); S.edit.updated = Date.now(); showSaved("dirty"); };
    input.onchange = () => { changed(before); before = null; };
    const l = el("span", "ed-lbl2", label);
    const r = el("div", "ed-ends");
    if (ends) r.append(el("span", "", ends[0]), input, el("span", "", ends[1])); else r.append(input);
    wrap.append(l, r);
    if (val) wrap.append(val);
    return wrap;
  }
  // Version 22 (fx.js): the exit, the motion while on screen and the particle bursts of an image or text, folded under
  // one heading so the sheet stays short on a phone (it stays open across redraws).
  function motionFields(it, isText) {
    const d = el("details", "ed-more");
    d.open = !!S.fxOpen;
    d.ontoggle = () => { S.fxOpen = d.open; };
    const set = (k, none) => (v) => { if (v === none || v == null) delete it[k]; else it[k] = v; };
    d.append(el("summary", "", "✨ תנועה ואפקטים"),
      chips("יציאה", [[null, "כמו הכניסה"], ...Object.entries(ANIMS)], it.out ?? null, (v) => { set("out", null)(v); if (v === "slide" && !it.dir) it.dir = "right"; }),
      chips("בזמן שעל המסך", Object.entries(isText ? TEXT_IDLES : IDLES), it.idle || "none", set("idle", "none")));
    if (it.idle && it.idle !== "none") d.append(chips("חוזק התנועה", AMTS, it.idleAmt || 1, set("idleAmt", 1)));
    d.append(chips("פרטיקלס בכניסה", Object.entries(BURSTS), it.pin || "none", set("pin", "none")),
      chips("פרטיקלס ביציאה", Object.entries(BURSTS), it.pout || "none", set("pout", "none")));
    return d;
  }
  function sheet() {
    const id = S.sel, it = find(id);
    if (!it) { select(null); return; }
    const kind = kindOf(id), body = ui.shBody, fixed = id === "cam0" || id === "bg0";
    body.replaceChildren();
    ui.shDel.hidden = ui.shHere.hidden = fixed || ["cut", "drop", "join", "take", "hold"].includes(kind) || PANELS.includes(kind);
    if (kind === "take" || kind === "hold") ui.shDel.hidden = false;
    const at = fixed ? "בפתיחה" : kind === "take" ? fmtT(it.o0) : kind === "hold" ? fmtT(Q().pieces.find((x) => x.hold === it)?.o0 ?? 0) : fmtT(O(it.t ?? it.from ?? 0)); // output time
    if (kind === "take") { ui.shTitle.textContent = `🎬 טייק ${it.n} · ${at}`; takePanel(it, body); return; }
    if (kind === "hold") { ui.shTitle.textContent = `⏸ אלירן מחכה · ${at}`; holdPanel(it, body); return; }
    if (kind === "cuts") { ui.shTitle.textContent = "✂ חיתוך ההקלטה"; cutsPanel(body); return; }
    if (kind === "cut") { ui.shTitle.textContent = `✂ קטע שנמחק · ${at}`; cutPanel(it, body); return; }
    if (kind === "drop") { ui.shTitle.textContent = `🎬 ${it.on === false ? "טייק שהוחזר" : "טייק שהוסר"} · ${at}`; dropPanel(it, body); return; }
    if (kind === "join") { ui.shTitle.textContent = `⏸ השהיה · ${at}`; joinPanel(joinOf(it), body); return; }
    if (kind === "marker") { ui.shTitle.textContent = `📍 סמן · ${at}`; markerPanel(it, body); return; }
    if (kind === "subs") { ui.shTitle.textContent = "💬 כתוביות"; subsPanel(body); return; }
    if (kind === "music") { ui.shTitle.textContent = "🎵 מוזיקה"; musicPanel(body); return; }
    if (kind === "library") { ui.shTitle.textContent = "📚 מדיה מהסטודיו"; libraryPanel(body); return; }
    if (kind === "titles") { ui.shTitle.textContent = "⭐ כותרות מוכנות"; titlesPanel(body); return; }
    if (kind === "sfx") { ui.shTitle.textContent = `🔊 סאונד · ${at}`; sfxPanel(it, body); return; }
    if (kind === "page") { ui.shTitle.textContent = `💬 כתוביות · ${at}`; pagePanel(it, body); return; }
    if (kind === "media" && it.approved === false) body.append(...pendingField(it.vid || it.img));
    if (kind === "bg" && it.approved === false) body.append(...pendingField(it.vid || it.img));
    if (kind === "camera") {
      ui.shTitle.textContent = `מצלמה · ${at}`;
      body.append(
        chips("מסגרת", [["body", "מלא"], ["close", "קרוב"]], isCustom(it) ? null : it.shot, (v) => { it.shot = v; it.zoom = 1; it.panX = 0; it.panY = 0; }),
        slider("זום", 0.5, 3, 0.05, it.zoom ?? 1, (v) => { it.zoom = v; }, ["רחוק", "קרוב"]),
        slider("הזזה לצדדים", -0.5, 0.5, 0.01, it.panX || 0, (v) => { it.panX = v; }, ["שמאלה", "ימינה"]),
        slider("גובה", -0.5, 0.5, 0.01, it.panY || 0, (v) => { it.panY = v; }, ["למטה", "למעלה"]),
      );
      if (!fixed) body.append(
        chips("מעבר", [[0, "חיתוך"], [300, "0.3 ש׳"], [600, "0.6 ש׳"], [1000, "1 ש׳"], [2000, "2 ש׳"], [4000, "4 ש׳"]], it.move, (v) => { it.move = v; }),
        chips("תנועה", [["smooth", "רכה"], ["linear", "קבועה"]], it.ease, (v) => { it.ease = v; }),
      );
    } else if (kind === "effects") {
      ui.shTitle.textContent = `אפקט · ${at}`;
      body.append(chips("סוג", Object.entries(EFFECTS).map(([k, v]) => [k, v.name]), it.type, (v) => {
        it.type = v; it.dur = EFFECTS[v].dur;
        if ((v === "enter" || v === "exit") && !it.dir) it.dir = "right";
      }));
      if (it.type === "enter" || it.type === "exit") body.append(chips("כיוון", Object.entries(DIRS), it.dir, (v) => { it.dir = v; }));
      body.append(
        chips("משך", [[300, "0.3 ש׳"], [600, "0.6 ש׳"], [900, "0.9 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"]], it.dur, (v) => { it.dur = v; }),
        chips("עוצמה", [[0.5, "עדין"], [1, "רגיל"], [1.5, "חזק"]], it.strength, (v) => { it.strength = v; }),
      );
    } else if (kind === "media") {
      ui.shTitle.textContent = `${it.vid ? "וידאו קופץ" : "תמונה"} · ${at}`;
      const spot = Object.keys(SPOTS).find((k) => Math.abs(SPOTS[k].x - it.x) < 0.01 && Math.abs(SPOTS[k].y - it.y) < 0.01) ?? null;
      if (it.vid) body.append(...popFields(it));
      else body.append(
        imageField(it, false),
        chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"]], it.dur, (v) => { it.dur = v; }),
      );
      body.append(
        chips("כניסה", Object.entries(ANIMS), it.anim, (v) => { it.anim = v; if (v === "slide" && !it.dir) it.dir = "right"; }),
      );
      if (it.anim === "slide" || it.out === "slide") body.append(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
      body.append(
        chips("מיקום", Object.entries(SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = SPOTS[v].x; it.y = SPOTS[v].y; }),
        slider("גודל", 0.1, 1.2, 0.01, it.w, (v) => { it.w = v; }, ["קטן", "גדול"]),
        slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
        chips("סגנון", [["plain", "רגיל"], ["sticker", "סטיקר"]], it.style, (v) => { it.style = v; }),
        chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
        motionFields(it, false),
        el("p", "ed-tip", `אפשר גם לגרור את ${it.vid ? "הווידאו" : "התמונה"} על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל.`),
        waitFor(it),
      );
    } else if (kind === "text") {
      ui.shTitle.textContent = `טקסט · ${at}`;
      body.append(...textFields(it), waitFor(it));
    } else {
      ui.shTitle.textContent = `רקע · ${at}`;
      body.append(videoField(it));
      if (it.vid) body.append(...videoOptions(it));
      else body.append(imageField(it, true));
      if (it.img && !it.vid) body.append(
        chips("התאמה", [["cover", "ממלאת את המסך"], ["contain", "כולה, צבע מסביב"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }),
        chips("תנועה", [[false, "סטטית"], [true, "זום איטי"]], !!it.kb, (v) => { it.kb = v; }),
      );
      // the category gradients (version 20, the post look), light and night, then the plain colors
      for (const [label, night] of [[it.img || it.vid ? "מסביב: צבעי קטגוריה" : "צבעי קטגוריה", false], ["לילה", true]]) {
        const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
        wrap.append(el("span", "ed-lbl2", label), row);
        for (const [k, c] of Object.entries(CATS)) {
          const grad = k + (night ? "/night" : ""), b = el("button", "sw sw-grad");
          b.style.background = gradCss(grad);
          b.title = b.ariaLabel = c.name + (night ? " · לילה" : "");
          b.setAttribute("aria-pressed", String(it.grad === grad));
          b.onclick = () => { const before = snap(); it.grad = grad; it.color = gradColor(grad); changed(before); sheet(); };
          row.append(b);
        }
        body.append(wrap);
      }
      const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
      wrap.append(el("span", "ed-lbl2", "צבע אחד"), row);
      for (const c of COLORS) {
        const b = el("button", "sw");
        b.style.background = c.color;
        b.title = b.ariaLabel = c.name;
        b.setAttribute("aria-pressed", String(!it.grad && c.color.toLowerCase() === it.color.toLowerCase()));
        b.onclick = () => { const before = snap(); it.grad = undefined; it.color = c.color; changed(before); sheet(); };
        row.append(b);
      }
      body.append(wrap);
      // version 22: the live background (fx.js), for this segment until the next change
      body.append(chips("רקע חי", Object.entries(AMBS), it.amb || "none", (v) => { if (v === "none") { it.amb = undefined; it.ambAmt = undefined; } else it.amb = v; }));
      if (it.amb) body.append(chips("עוצמה", AMTS, it.ambAmt || 1, (v) => { it.ambAmt = v === 1 ? undefined : v; }));
      if (!fixed) body.append(chips("מעבר", [[0, "חיתוך"], [300, "0.3 ש׳"], [1000, "1 ש׳"]], it.fade, (v) => { it.fade = v; }));
    }
  }

  // ---- cuts, markers, subtitles, suggested clips (version 13) -----------------------------------------------------
  // A row of plain buttons (not edit fields): [[text, onclick, cls?, pressed?], …]; falsy entries are skipped.
  function buttons(label, list) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    if (label) wrap.append(el("span", "ed-lbl2", label));
    wrap.append(row);
    for (const x of list.filter(Boolean)) {
      const b = el("button", x[2] || "", x[0]);
      b.onclick = x[1];
      if (x[3] !== undefined) b.setAttribute("aria-pressed", String(!!x[3]));
      row.append(b);
    }
    return wrap;
  }
  function swatches(label, colors, current, set) {
    const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const c of colors) {
      const b = el("button", "sw");
      b.style.background = c; b.ariaLabel = c;
      b.setAttribute("aria-pressed", String(c.toLowerCase() === String(current).toLowerCase()));
      b.onclick = () => { const before = snap(); set(c); changed(before); sheet(); };
      row.append(b);
    }
    return wrap;
  }
  const flash = (text, bad = false) => { ctx.say(text, bad); setTimeout(() => ctx.say(""), 5000); };
  const voiceStart = () => S.data.header.audio?.startMs ?? 0;

  // Leaves take range [a, b) out of the output (the cuts kept as one tidy list, edit.js mergeCuts).
  function addCut(a, b) {
    const from = Math.round(Math.max(0, Math.min(a, b))), to = Math.round(Math.min(S.dur, Math.max(a, b)));
    if (to - from < 100) { flash("הקטע קצר מדי. להזיז את הציר רחוק יותר מהסימן.", true); return; }
    const cuts = mergeCuts([...S.edit.cuts, { id: newId(), from, to }]);
    if (outLength({ cuts }, S.dur) < 500) { flash("אי אפשר למחוק את כל ההקלטה.", true); return; }
    const before = snap();
    S.edit.cuts = cuts; S.cutA = null;
    changed(before); sheet();
    flash(`✂ נמחק קטע של ${secs(to - from)} ש׳. הסרטון עכשיו ${fmtT(outDur())}.`);
  }
  // "🔇 הסר שתיקות": the pauses in the voice become cuts (auto: true; the earlier silence cuts are replaced).
  function removeSilences() {
    pause();
    const found = silenceCuts(S.buffer, voiceStart(), S.silLevel).filter((c) => c.from < S.dur)
      .map((c) => ({ ...c, id: newId(), to: Math.min(c.to, S.dur) }));
    if (!found.length) { flash("לא מצאתי שתיקות ארוכות. אפשר לנסות \"הדוק\"."); return; }
    const cuts = mergeCuts([...S.edit.cuts.filter((c) => !c.auto), ...found]);
    if (outLength({ cuts }, S.dur) < 500) { flash("כל ההקלטה נשמעת שקטה, אז לא חתכתי.", true); return; }
    const before = snap();
    S.edit.cuts = cuts;
    changed(before); sheet();
    const ms = found.reduce((a, c) => a + c.to - c.from, 0);
    flash(`🔇 הוסרו ${found.length} שתיקות (${secs(ms)} ש׳). הסרטון עכשיו ${fmtT(outDur())}.`);
  }
  function cutsPanel(body) {
    const n = S.edit.cuts.length, auto = S.edit.cuts.some((c) => c.auto);
    body.append(el("p", "ed-tip", `ההקלטה ${fmtT(S.dur)} · הסרטון ${fmtT(outDur())}` + (n ? ` · ${n} קטעים נמחקו (✂ על הציר: לחיצה מראה ומחזירה)` : "")));
    body.append(buttons("קטע", [
      [S.cutA == null ? "⟦ התחלה כאן" : "⟦ התחלה מחדש", () => { pause(); S.cutA = Math.round(S.tv); draw(); sheet(); }],
      S.cutA != null && [`🗑 מחק מ-${fmtT(O(S.cutA))} עד כאן`, () => { pause(); addCut(S.cutA, S.tv); }, "danger"],
      S.cutA != null && ["✕", () => { S.cutA = null; draw(); sheet(); }],
    ]));
    body.append(el("p", "ed-tip", S.cutA == null ? "מסמנים התחלה, גוררים את הציר לסוף הקטע, ולוחצים מחק."
      : "עכשיו לגרור את הציר לסוף הקטע (הוא מסומן באדום), ואז 🗑 מחק."));
    body.append(buttons("בנקודה", [
      ["✂ מחק מההתחלה עד כאן", () => { pause(); addCut(0, S.tv); }],
      ["✂ מחק מכאן עד הסוף", () => { pause(); addCut(S.tv, S.dur); }],
    ]));
    if (S.buffer) {
      body.append(buttons("שתיקות", Object.entries(SILENCE).map(([k, v]) => [v.name, () => { S.silLevel = k; sheet(); }, "", S.silLevel === k])));
      body.append(buttons("", [
        ["🔇 הסר שתיקות", removeSilences, "main"],
        auto && ["↺ החזר שתיקות", () => { const b = snap(); S.edit.cuts = S.edit.cuts.filter((c) => !c.auto); changed(b); sheet(); }],
      ]));
    } else body.append(el("p", "ed-tip", "אין קול בהקלטה הזאת, אז אין שתיקות להסיר."));
    if (n) body.append(buttons("", [["↺ החזר את כל מה שנמחק", () => { const b = snap(); S.edit.cuts = []; changed(b); sheet(); }]]));
    // version 19: how every join without its own choice looks
    const def = S.edit.joinStyle || "smooth", nj = joinsOf(S.edit).list.length;
    body.append(buttons("מעבר בכל החיבורים", Object.entries(JOIN_STYLES).map(([k, v]) => [v, () => {
      const b = snap(); if (k === "smooth") delete S.edit.joinStyle; else S.edit.joinStyle = k; changed(b); sheet();
    }, "", def === k])));
    body.append(el("p", "ed-tip", (nj ? `${nj === 1 ? "חיבור אחד" : `${nj} חיבורים`} בסרטון. ` : "") +
      "חלק = אלירן גולש לתנוחה החדשה; זווית = מלא↔קרוב; יציאה וכניסה = יוצא לצד אחד ונכנס מהשני. לכל חיבור אפשר לבחור לחוד (✂ / ⏸ / 🎬 על הציר)."));
  }
  // ---- joins (version 19): how the output goes over a cut, a thrown-away take or a pause point --------------------
  const joinOf = (x) => joinsOf(S.edit).list.find((j) => j.owners.some((y) => y.id === x.id && (y.t != null) === (x.t != null))) || null;
  function joinRow(j, body) {
    if (!j) return;
    const cur = j.cfg?.style || null, def = S.edit.joinStyle || "smooth";
    const set = (cfg) => { const b = snap(); setJoin(S.edit, j, cfg); changed(b); sheet(); };
    body.append(buttons("מעבר", Object.entries(JOIN_STYLES).map(([k, v]) => [v + (!cur && k === def ? " ·" : ""),
      () => set(k === def && !j.cfg?.dir && !j.cfg?.slow ? null : { style: k, ...(k === "swap" ? { dir: j.dir, slow: j.slow } : {}) }), "", j.style === k])));
    if (j.style === "swap") {
      body.append(buttons("כיוון", Object.entries(SWAP_DIRS).map(([k, v]) => [v, () => set({ style: "swap", dir: k, slow: j.slow }), "", j.dir === k])));
      body.append(buttons("מהירות", [["מהיר", () => set({ style: "swap", dir: j.dir, slow: false }), "", !j.slow],
        ["איטי", () => set({ style: "swap", dir: j.dir, slow: true }), "", j.slow]]));
    }
    body.append(el("p", "ed-tip", { smooth: "אלירן ממשיך לזוז וגולש מהתנוחה שלפני החיבור לזו שאחריו (כשליש שנייה; הפה מיד, כדי שיתאים לקול).",
      angle: "מכאן המצלמה מתחלפת בין מלא לקרוב, עד חיבור הזווית הבא. הקאט נראה מכוון.",
      swap: "אלירן יוצא מהמסך רגע לפני החיבור ונכנס מהצד השני אחריו.",
      cut: "חיתוך רגיל: קפיצה ישירה לתנוחה שאחרי החיבור." }[j.style]));
  }
  function joinPanel(j, body) {
    body.append(el("p", "ed-tip", "כאן ההקלטה הושהתה (⏸) והמשיכה."));
    joinRow(j, body);
  }
  function dropPanel(it, body) {
    const on = it.on !== false;
    body.append(el("p", "ed-tip", `טייק שהוסר בזמן ההקלטה (↺ שוב): בהקלטה ${fmtT(it.from)}–${fmtT(it.to)}, ${secs(it.to - it.from)} ש׳. `
      + (on ? "הוא לא נכנס לסרטון." : "הוא הוחזר ונכנס לסרטון.")));
    const toggle = (v) => () => { const b = snap(); it.on = v; changed(b); seek(v ? it.to : it.from, true); sheet(); };
    // the segment recorded right after it (the new try), from the performance file's segments
    const next = (S.data.header.segments || []).find((x) => Math.abs(x.from - it.to) < 1);
    body.append(buttons("", [
      on ? ["↺ החזר את הטייק", toggle(false), "main"] : ["✕ הסר אותו שוב", toggle(true)],
      on && next && ["⇄ השתמש בו במקום הטייק שאחריו", () => {
        const b = snap(); it.on = false;
        const d = S.edit.drops.find((x) => Math.abs(x.from - next.from) < 1);
        if (d) d.on = true; else S.edit.drops.push({ id: newId(), from: Math.round(next.from), to: Math.round(next.to), on: true });
        changed(b); seek(it.from, true); sheet();
      }],
      S.buffer && ["▶ שמע אותו", () => listen(it.from, it.to)],
    ]));
    if (on) joinRow(joinOf(it), body);
  }
  // Plays a take range of the voice (a thrown-away take is not on the output clock).
  function listen(from, to) {
    pause();
    const ac = ctx.getAudio();
    if (!ac || !S.buffer) return;
    try { S.src?.stop(); } catch { /* not started */ }
    const src = ac.createBufferSource();
    src.buffer = S.buffer; src.connect(ac.destination);
    const a = Math.max(0, (from - voiceStart()) / 1000);
    src.start(ac.currentTime + 0.03, a, Math.max(0.05, (to - from) / 1000));
    S.src = src;
  }
  function cutPanel(it, body) {
    body.append(el("p", "ed-tip", `בהקלטה ${fmtT(it.from)}–${fmtT(it.to)}, ${secs(it.to - it.from)} ש׳${it.auto ? " (שתיקה)" : ""}. הקטע הזה לא נכנס לסרטון.`));
    const nudge = (key, d) => () => {
      const before = snap(), id = it.id;
      it[key] = Math.round(Math.min(S.dur, Math.max(0, it[key] + d)));
      delete it.auto;
      S.edit.cuts = mergeCuts(S.edit.cuts.filter((c) => c.to - c.from >= 50));
      changed(before);
      if (!S.edit.cuts.some((c) => c.id === id)) { select(null); return; }
      seek(S.edit.cuts.find((c) => c.id === id).to, true);
      sheet();
    };
    body.append(
      buttons("התחלה", [["מוקדם יותר 0.1", nudge("from", -100)], ["מאוחר יותר 0.1", nudge("from", 100)]]),
      buttons("סוף", [["מוקדם יותר 0.1", nudge("to", -100)], ["מאוחר יותר 0.1", nudge("to", 100)]]),
      buttons("", [["↺ החזר את הקטע", () => { const b = snap(); S.edit.cuts = S.edit.cuts.filter((c) => c.id !== it.id); changed(b); select(null); }, "main"]]),
    );
    joinRow(joinOf(it), body);
  }

  // Markers: the user's points for Claude (a note, maybe a link); not in the video, sent with the take (studio.js).
  ui.addMark.onclick = () => {
    if (!S || S.rendering) return;
    pause();
    const before = snap(), m = { id: newId(), t: Math.round(S.tv), note: "" };
    S.edit.markers.push(m); changed(before); select(m.id);
    ui.shBody.querySelector("textarea")?.focus();
  };
  ui.addCut.onclick = () => { if (S && !S.rendering) { pause(); select("cuts"); } };
  ui.addHold.onclick = () => { if (S && !S.rendering) holdHere(); }; // version 21
  ui.addSubs.onclick = () => { if (S && !S.rendering) { pause(); select("subs"); } };
  function markerPanel(it, body) {
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = it.note || ""; ta.placeholder = "מה לשים כאן? (למשל: כאן הטריילר)";
    let before = null;
    ta.onfocus = () => { before = snap(); pause(); };
    ta.oninput = () => { if (!before) before = snap(); it.note = ta.value; S.edit.updated = Date.now(); showSaved("dirty"); draw(); };
    ta.onblur = () => { if (before && before !== snap()) changed(before); before = null; };
    wrap.append(el("span", "ed-lbl2", "הערה"), ta);
    const lw = el("div", "ed-field"), inp = el("input", "ed-text");
    Object.assign(inp, { type: "url", value: it.link || "", placeholder: "קישור (לא חובה)", dir: "ltr" });
    let lb = null;
    inp.onfocus = () => { lb = snap(); pause(); };
    inp.onchange = () => {
      const v = inp.value.trim();
      if (v) it.link = v; else delete it.link;
      if (lb && lb !== snap()) changed(lb);
      lb = snap();
    };
    lw.append(el("span", "ed-lbl2", "קישור"), inp);
    body.append(wrap, lw, el("p", "ed-tip", "סמנים לא נכנסים לסרטון. הם נשלחים לסטודיו עם ההקלטה (📤 לסטודיו), כדי ש-Claude יידע מה לשים ואיפה."));
  }

  // Subtitles: from the transcript (the PC's Whisper, studio.js puts it on the take), or typed and spread over the speech.
  function spread() {
    const text = S.subText.trim();
    if (!text) { flash("קודם להקליד את הטקסט.", true); return; }
    let speech = [{ from: 0, to: S.dur }];
    if (S.buffer) {
      const vs = voiceStart();
      speech = speechRanges(findSilences(S.buffer.getChannelData(0), S.buffer.sampleRate, SILENCE.tight), S.buffer.duration * 1000)
        .map((r) => ({ from: r.from + vs, to: Math.min(S.dur, r.to + vs) })).filter((r) => r.to > r.from);
    }
    const kept = keptRanges(S.edit, S.dur), ranges = []; // only what the video keeps
    for (const r of speech) for (const k of kept) { const a = Math.max(r.from, k.from), b = Math.min(r.to, k.to); if (b > a) ranges.push({ from: a, to: b }); }
    const words = spreadWords(text, ranges.length ? ranges : kept);
    if (S.edit.subs?.words?.length && !confirm("להחליף את הכתוביות הנוכחיות בטקסט שהוקלד?")) return;
    const before = snap();
    S.edit.subs = { words, style: S.edit.subs?.style || {} };
    changed(before); sheet();
    flash(`💬 ${words.length} מילים חולקו על הדיבור. אפשר לתקן כל עמוד ברצועת הכתוביות.`);
  }
  async function transcribeHere() {
    const s0 = S;
    if (!S || S.txBusy) return;
    S.txBusy = true; sheet();
    try {
      const tx = await ctx.pc.transcribe(S.data.audio), vs = voiceStart();
      const words = (tx.words || []).map((w) => ({ w: w.w, t: Math.round(w.t + vs), d: w.d }));
      if (!words.length) { flash("התמלול לא מצא מילים בהקלטה.", true); return; }
      s0.rec.transcript = { words, lang: tx.lang || "", model: tx.model || "", at: Date.now() };
      await ctx.putTake(s0.rec);
      if (S === s0) flash(`📝 התמלול מוכן (${words.length} מילים).`);
    } catch (e) {
      console.warn("transcribe", e);
      if (S === s0) flash("המחשב לא תמלל: " + (e.message || e.name), true);
    } finally {
      s0.txBusy = false;
      if (S === s0 && S.sel === "subs") sheet();
    }
  }
  function subsPanel(body) {
    const subs = S.edit.subs, tx = S.rec.transcript;
    if (tx?.words?.length) {
      body.append(buttons("מהתמלול", [[`📝 ${subs?.words?.length ? "החלף ב" : "הכנס "}כתוביות מהתמלול (${tx.words.length} מילים)`, () => {
        if (subs?.words?.length && !confirm("להחליף את הכתוביות הנוכחיות במילים מהתמלול?")) return;
        const before = snap();
        S.edit.subs = { words: tx.words.map((w) => ({ w: String(w.w).trim(), t: Math.round(w.t), d: Math.round(w.d) })).filter((w) => w.w), style: subs?.style || {} };
        changed(before); sheet();
        flash("💬 הכתוביות נכנסו. לחיצה על עמוד ברצועה = לתקן מילים.");
      }, "main"]]));
    } else if (ctx.pc?.on && S.data.audio) {
      body.append(el("p", "ed-tip", "אין עדיין תמלול להקלטה הזאת."),
        buttons("במחשב", [[S.txBusy ? "⏳ מתמלל… (עד דקה)" : "🎙 תמלל עכשיו", transcribeHere, "main"]]));
    } else {
      body.append(el("p", "ed-tip", "כתוביות מדויקות מגיעות מהתמלול במחשב: שולחים את ההקלטה לסטודיו (🎞 הקלטות ← 📤 לסטודיו), והמחשב מחזיר לכאן את המילים עם הזמנים. בינתיים אפשר להקליד:"));
    }
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = S.subText; ta.placeholder = "מה נאמר בהקלטה";
    ta.onfocus = () => pause();
    ta.oninput = () => { S.subText = ta.value; };
    wrap.append(el("span", "ed-lbl2", "להקליד"), ta);
    body.append(wrap, buttons("", [["✎ פזר על הדיבור", spread]]));
    if (!subs?.words?.length) return;
    const st = subStyle(subs, S.edit), set = (k, v) => { S.edit.subs.style = { ...(S.edit.subs.style || {}), [k]: v }; };
    const fw = el("div", "ed-field"), fr = el("div", "chips");
    fw.append(el("span", "ed-lbl2", "גופן"), fr);
    for (const [k, f] of Object.entries(FONTS)) {
      const b = el("button", "", f.name);
      b.style.fontFamily = `"${f.family}", system-ui`; b.style.fontWeight = f.weight;
      b.setAttribute("aria-pressed", String(st.font === k));
      b.onclick = () => { const bf = snap(); set("font", k); changed(bf); sheet(); };
      fr.append(b);
    }
    const spot = Object.keys(SUB_SPOTS).find((k) => Math.abs(SUB_SPOTS[k].y - st.y) < 0.01) ?? null;
    body.append(
      fw,
      swatches("צבע", SUB_COLORS, st.color, (c) => set("color", c)),
      swatches("המילה שנאמרת", SUB_COLORS, st.hot, (c) => set("hot", c)),
      slider("גודל", 0.04, 0.13, 0.005, st.size, (v) => set("size", v), ["קטן", "גדול"]),
      chips("מיקום", Object.entries(SUB_SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => set("y", SUB_SPOTS[v].y)),
      chips("מילים בשורה", [[2, "2"], [3, "3"], [4, "4"], [6, "6"]], st.words, (v) => set("words", v)),
      buttons("", [["🗑 מחק את כל הכתוביות", () => { const b = snap(); S.edit.subs = null; changed(b); sheet(); }, "danger"]]),
    );
  }
  function shiftPage(pg, d) { for (const x of pg.words) x.ref.t = Math.max(0, Math.round(x.ref.t + d)); }
  function pagePanel(pg, body) {
    const wrap = el("div", "ed-words");
    let before = null;
    for (const x of pg.words) {
      const inp = el("input", "ed-word");
      inp.value = x.ref.w; inp.dir = "auto"; inp.size = Math.max(2, x.ref.w.length + 1);
      inp.onfocus = () => { before = snap(); pause(); seek(x.ref.t + 1); };
      inp.oninput = () => { x.ref.w = inp.value; inp.size = Math.max(2, inp.value.length + 1); S.edit.updated = Date.now(); showSaved("dirty"); };
      inp.onblur = () => {
        const gone = !inp.value.trim();
        if (gone) { S.edit.subs.words = S.edit.subs.words.filter((w) => w !== x.ref); if (!S.edit.subs.words.length) S.edit.subs = null; }
        else x.ref.w = inp.value.trim();
        if (before && before !== snap()) changed(before);
        before = null;
        if (gone) { if (S.sel && !find(S.sel)) select(null); else sheet(); }
      };
      wrap.append(inp);
    }
    const nudge = (d) => () => { const b = snap(); shiftPage(pg, d); changed(b); seek(pg.words[0].ref.t + 1, true); sheet(); };
    body.append(
      wrap,
      el("p", "ed-tip", "לתקן מילה: ללחוץ עליה ולכתוב. מילה ריקה נמחקת. ⇥ לסמן = העמוד מתחיל בנקודת הסמן."),
      buttons("זמן", [["מוקדם יותר 0.1", nudge(-100)], ["מאוחר יותר 0.1", nudge(100)]]),
      buttons("", [["🎨 עיצוב הכתוביות", () => select("subs")]]),
    );
  }

  // Clips Claude suggested (approved: false): shown with ⏳, left out of the render until the user decides.
  const slotMid = (c) => (c.start ? S.edit.bg0vid || S.edit.bg0img : c.item.vid || c.item.img);
  function pendingField(mid) {
    const c = pendingClips(S.edit).find((x) => slotMid(x) === mid), src = c?.lib && S.edit.sources.find((x) => x.lib === c.lib);
    const name = src ? [src.title, src.credit || src.channel].filter(Boolean).join(" · ") : c?.lib || "קליפ";
    const decide = (ok) => () => {
      const before = snap();
      if (!setClipApproval(S.edit, mid, ok)) return;
      changed(before);
      if (S.sel && !find(S.sel)) select(null); else sheet();
      flash(ok ? "✓ הקליפ אושר ונכנס לסרטון." : "✕ הקליפ הוצא מהעריכה.");
    };
    return [el("p", "ed-pend", `⏳ קליפ ש-Claude הציע: ${name}. הוא לא ייכנס לסרטון בלי אישור.`),
            buttons("", [["✓ אשר", decide(true), "main"], ["✕ דחה", decide(false), "danger"]])];
  }
  ui.pending.onclick = () => {
    if (!S || S.rendering) return;
    const c = pendingClips(S.edit)[0];
    if (!c) return;
    pause();
    if (c.start) seek(0, true);
    else if (S.edit.bg.includes(c.item)) seek(c.item.t + 1, true); // a pop-up image: select() shows it
    select(c.start ? "bg0" : c.item.id);
  };
  // the pending clip on screen now (the preview shows a badge on it)
  function pendingShown() {
    const cur = curSeg();
    if (cur.approved === false && (cur.vid || cur.img)) return true;
    return S.edit.media.some((m) => m.approved === false && S.tv >= m.t && S.tv <= m.t + m.dur);
  }

  // ---- images (layers.js) ------------------------------------------------------------------------------------------
  // Picked from the phone, kept in IndexedDB ("media:<id>", never uploaded), decoded once into S.bmp.
  const thumbOf = (bmp) => {
    const c = document.createElement("canvas"), s = 64 / Math.max(bmp.width, bmp.height);
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  };
  async function loadMedia(ids) {
    for (const id of ids) {
      if (S.bmp.has(id) || S.videos.has(id)) continue;
      let m = null;
      try { m = await ctx.media.get(id); } catch (e) { console.warn("media", id, e); }
      if (m?.kind === "video") { await loadVideo(id, m.blob); continue; }
      if (m?.kind === "audio") continue; // a music file of the user's: loadTrack
      let bmp = null;
      try { if (m?.blob) bmp = await decode(m.blob); } catch (e) { console.warn("media", id, e); }
      S.bmp.set(id, bmp);
      if (bmp) S.thumbs.set(id, thumbOf(bmp));
    }
  }
  // A background video (video.js): the source (exact frames), a thumbnail of its first frame, its sound (in the
  // background; the mix follows). -> the source, or throws (the reason in e.message, see videoError).
  async function loadVideo(id, blob) {
    const s0 = S;
    let src = null;
    try {
      if (!blob) throw new Error("missing");
      src = await VideoSource.open(blob);
      const f = await src.frameAt(0), c = document.createElement("canvas"), k = 64 / Math.max(src.w, src.h);
      c.width = Math.max(1, Math.round(src.w * k)); c.height = Math.max(1, Math.round(src.h * k));
      const g = c.getContext("2d");
      drawVideo(g, f, src.rot, 0, 0, c.width, c.height);
      if (S !== s0) { src.close(); return null; }
      S.thumbs.set(id, c.toDataURL("image/png"));
      S.videos.set(id, src);
    } catch (e) {
      console.warn("video", id, e);
      src?.close();
      if (S === s0) S.videos.set(id, null);
      throw e;
    }
    if (src.audio) {
      const sr = S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
      audioOf(blob, sr).then((buf) => { if (S === s0 && S.videos.get(id) === src) { S.sounds.set(id, buf); S.mixKey = null; remix(); } });
    }
    return src;
  }
  const videoError = (e) => {
    const m = String(e?.message || "");
    if (m === "no-decoder") return "הדפדפן הזה לא יודע לפענח וידאו (WebCodecs). לפתוח את הדף ב-Chrome מעודכן.";
    if (m === "not-mp4" || m === "no-video") return "לא הצלחתי לקרוא את הווידאו. לבחור קובץ MP4 או MOV (כמו שהטלפון מצלם).";
    if (m.startsWith("codec:")) return `הטלפון לא יודע לפענח את הווידאו הזה (${m.slice(6)}). לבחור וידאו קטן יותר, עד 1080p, ב-H.264.`;
    return "לא הצלחתי לפתוח את הווידאו.";
  };
  // Opens the phone's picker -> {id, type} of the new media, or null (cancelled / unreadable / no room).
  function pickImage() {
    return new Promise((resolve) => {
      const inp = ui.pick;
      inp.value = "";
      inp.onchange = async () => { inp.onchange = inp.oncancel = null; const f = inp.files?.[0]; resolve(f ? await addMedia(f) : null); };
      inp.oncancel = () => { inp.onchange = inp.oncancel = null; resolve(null); };
      inp.click();
    });
  }
  async function addMedia(file) {
    if (!S) return null;
    ctx.say("טוען תמונה…");
    let bmp;
    try { bmp = await decode(file); } catch (e) {
      console.warn(e); ctx.say("לא הצלחתי לפתוח את התמונה. לבחור JPG או PNG.", true); return null;
    }
    const id = newId();
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, w: bmp.width, h: bmp.height, at: Date.now() }); }
    catch (e) { console.error(e); bmp.close(); ctx.say("לא הצלחתי לשמור את התמונה בטלפון (אין מקום?).", true); return null; }
    if (!S) { bmp.close(); return null; }
    S.bmp.set(id, bmp); S.thumbs.set(id, thumbOf(bmp));
    const gif = /gif/i.test(file.type);
    ctx.say(gif ? "GIF נכנס כתמונה (הפריים הראשון)." : "");
    if (gif) setTimeout(() => ctx.say(""), 3000);
    return { id, type: file.type || "" };
  }
  // The "תמונה" row of a panel: pick / replace (and for a background, remove).
  function imageField(it, removable) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", "תמונה"), row);
    const b = el("button", "", it.img ? "🖼 החלף תמונה" : "🖼 בחר תמונה");
    b.onclick = async () => {
      pause();
      const got = await pickImage();
      if (!got || !S) return;
      const before = snap(); it.img = got.id; changed(before); sheet();
    };
    row.append(b);
    if (removable && it.img) {
      const x = el("button", "", "✕ בלי תמונה");
      x.onclick = () => { const before = snap(); it.img = undefined; it.fit = undefined; it.kb = undefined; changed(before); sheet(); };
      row.append(x);
    }
    if (it.img && !S.bmp.get(it.img)) row.append(el("span", "ed-warn", "⚠ התמונה לא נמצאה בטלפון"));
    return wrap;
  }
  // ---- background video (version 8, video.js) -----------------------------------------------------------------
  function pickVideo() {
    return new Promise((resolve) => {
      const inp = ui.pickVid;
      inp.value = "";
      inp.onchange = async () => { inp.onchange = inp.oncancel = null; const f = inp.files?.[0]; resolve(f ? await addVideo(f) : null); };
      inp.oncancel = () => { inp.onchange = inp.oncancel = null; resolve(null); };
      inp.click();
    });
  }
  async function addVideo(file) {
    if (!S) return null;
    if (!videoSupported()) { ctx.say(videoError(new Error("no-decoder")), true); return null; }
    ctx.say("טוען וידאו…");
    const id = newId();
    let src;
    try { src = await loadVideo(id, file); } catch (e) { ctx.say(videoError(e), true); S?.videos.delete(id); return null; }
    if (!src || !S) return null;
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, kind: "video", w: src.w, h: src.h, ms: Math.round(src.ms), at: Date.now() }); }
    catch (e) { console.error(e); src.close(); S.videos.delete(id); ctx.say("לא הצלחתי לשמור את הווידאו בטלפון (אין מקום?). לנסות וידאו קצר יותר.", true); return null; }
    const notes = [];
    if (src.big) notes.push(`וידאו גדול (${src.w}×${src.h}): הרנדר יהיה איטי יותר. עדיף עד 1080p.`);
    if (src.hdr) notes.push("הווידאו ב-HDR: הצבעים עלולים לצאת שטוחים או דהויים. עדיף לצלם בלי HDR.");
    S.notes.set(id, notes);
    ctx.say(notes.join(" "));
    if (notes.length) setTimeout(() => ctx.say(""), 6000);
    return { id, src };
  }
  // The "וידאו" row of a background panel: pick / replace / remove.
  function videoField(it) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", "וידאו"), row);
    const b = el("button", "", it.vid ? "🎬 החלף וידאו" : "🎬 בחר וידאו");
    b.onclick = async () => {
      pause();
      const got = await pickVideo();
      if (!got || !S) return;
      const before = snap();
      it.vid = got.id; it.vfrom = 0; it.vto = undefined; it.vend = undefined; it.img = undefined; it.kb = undefined;
      if (!it.layout) it.layout = "full";
      if (it.vol === undefined) it.vol = VOL;
      changed(before); sheet();
    };
    row.append(b);
    if (it.vid) {
      const x = el("button", "", "✕ בלי וידאו");
      x.onclick = () => { const before = snap(); for (const k of ["vid", "vfrom", "vto", "vend", "layout", "vol", "vx", "vy", "vw", "fit", "lib", "approved"]) it[k] = undefined; changed(before); sheet(); };
      row.append(x);
    }
    return wrap;
  }
  function videoOptions(it) {
    const src = S.videos.get(it.vid), out = [];
    if (!src) { out.push(el("p", "ed-warn", "⚠ הווידאו לא נמצא בטלפון (או שלא נפתח). לבחור אותו שוב.")); return out; }
    const info = `${fmtT(src.ms).replace(/\.\d$/, "")} · ${src.w}×${src.h}${src.audio ? "" : " · בלי קול"}`;
    out.push(el("p", "ed-tip", info));
    for (const n of S.notes.get(it.vid) || []) out.push(el("p", "ed-warn", n));
    out.push(chips("פריסה", [["full", "מלא"], ["split", "מפוצל (וידאו למעלה)"], ["corner", "בפינה"]], layoutOf(it), (v) => {
      it.layout = v;
      if (v === "corner") for (const k of ["vx", "vy", "vw"]) it[k] ??= CORNER[k];
    }));
    if (layoutOf(it) !== "corner") out.push(chips("התאמה", [["cover", "ממלא"], ["contain", "כולו"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }));
    else out.push(el("p", "ed-tip", "גוררים את חלון הווידאו על המסך, וצובטים בשתי אצבעות כדי לשנות את הגודל."));
    // the trim (version 9): where in the video the clip starts and ends; the slider moves the playhead to that frame
    const max = Math.max(100, Math.floor(src.ms / 100) * 100), seg = segAt(S.edit, it.t), segEnd = seg.end === Infinity ? S.dur : seg.end;
    // the video plays on the output clock (version 21): the segment's start and end where they play
    const oa = span(it.t, it.t)[0], ob = segEnd >= S.dur ? outDur() : span(segEnd, segEnd)[0];
    const show = (v) => { if (!S.playing) seekOut(Math.min(ob, Math.max(oa, oa + v - (it.vfrom || 0))), true); };
    const from = slider("מאיפה בווידאו", 0, max, 100, it.vfrom || 0, (v) => {
      it.vfrom = Math.min(v, (it.vto ?? max) - 100); show(it.vfrom);
    }, null, (v) => fmtT(Math.min(v, (it.vto ?? max) - 100)));
    const to = slider("עד איפה בווידאו", 0, max, 100, Math.min(it.vto ?? max, max), (v) => {
      v = Math.max(v, (it.vfrom || 0) + 100);
      it.vto = v >= max ? undefined : v; show(v - 1);
    }, null, (v) => (v >= max ? "עד הסוף" : fmtT(Math.max(v, (it.vfrom || 0) + 100))));
    for (const w of [from, to]) w.querySelector("input").addEventListener("change", () => S && sheet());
    out.push(from, to);
    const clip = clipEnd(it, src.ms) - (it.vfrom || 0), room = ob - oa;
    const secs = (ms) => (ms / 1000).toFixed(1);
    out.push(el("p", "ed-tip", `אורך הקטע מהווידאו: ${secs(clip)} ש׳` + (clip < room - 50 ? `, והקטע ברצועה ארוך יותר (${secs(room)} ש׳).` : ".")));
    if (clip < room - 50) out.push(chips("כשהקטע נגמר", [["freeze", "התמונה האחרונה נשארת"], ["hide", "הווידאו נעלם"]],
      it.vend === "hide" ? "hide" : "freeze", (v) => { it.vend = v === "hide" ? "hide" : undefined; }));
    // cut at the playhead: a new segment from there that goes on with the same video; its start can then skip ahead
    const cutRow = el("div", "ed-field"), cutChips = el("div", "chips"), cut = el("button", "", "✂ חתוך כאן");
    cut.onclick = () => { // the playhead can move after the panel opened, so it is checked on the tap
      pause();
      const t = Math.round(S.tv), now = curSeg();
      if (now.id !== it.id || t <= it.t + 100 || t >= segEnd - 100) { ctx.say("קודם להזיז את הסמן לנקודה בתוך הקטע הזה, ואז ✂.", true); return; }
      const before = snap(), b = goOn(it, t);
      S.edit.bg.push(b); changed(before); select(b.id);
      ctx.say("נחתך. בחלק החדש: \"מאיפה בווידאו\" קדימה = דילוג על קטע, ואפשר גם פריסה אחרת.");
      setTimeout(() => ctx.say(""), 6000);
    };
    cutChips.append(cut);
    cutRow.append(el("span", "ed-lbl2", "חיתוך"), cutChips);
    out.push(cutRow);
    out.push(el("p", "ed-tip", "✂ חותך את הקטע בנקודת הסמן. כדי לחתוך החוצה קטע מהאמצע: לחתוך, ובחלק השני להזיז את \"מאיפה בווידאו\" קדימה."));
    if (src.audio) out.push(slider("עוצמת הקול", 0, 100, 5, Math.round((it.vol ?? VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`));
    return out;
  }

  ui.addImg.onclick = async () => {
    if (!S || S.rendering) return;
    pause();
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500)));
    const got = await pickImage();
    if (!got || !S) return;
    addImagePop(got, t);
  };
  function addImagePop(got, t, at = {}) {
    const bmp = S.bmp.get(got.id), before = snap();
    // as wide as 60% of the frame, but no taller than half of it
    const w = Math.min(0.6, 0.5 * (16 / 9) * bmp.width / bmp.height);
    // PNG/WebP/GIF are often cut-outs with a transparent background: no sticker frame around them by default
    const style = /png|gif|webp/i.test(got.type) ? "plain" : "sticker";
    const m = { id: newId(), t, dur: Math.max(500, Math.min(2000, S.dur - t)), img: got.id, x: 0.5, y: 0.45,
                w: Math.round(w * 100) / 100, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, style, layer: "front", ...at };
    S.edit.media.push(m); changed(before); select(m.id);
  }

  // ---- pop-up video (version 16): a media item with vid; its picture settings are the image's (sheet) -----------
  // item: {id, t, dur, vid, vfrom, vto?, vol, x, y, w, rot, anim, style, layer, lib?, approved?}
  function popFields(it) {
    const src = S.videos.get(it.vid);
    if (!src) return [el("p", "ed-warn", "⚠ הווידאו לא נמצא בטלפון (או שלא נפתח). אפשר למחוק ולהוסיף שוב מ-📚 מדיה.")];
    const max = Math.max(100, Math.floor(src.ms / 100) * 100), out = [];
    out.push(el("p", "ed-tip", `${fmtT(src.ms)} · ${src.w}×${src.h}${src.audio ? "" : " · בלי קול"}`));
    const whole = Math.round(Math.max(500, Math.min(clipEnd(it, src.ms) - (it.vfrom || 0), S.dur - it.t)));
    out.push(chips("משך", [[2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"], [whole, "כל הקטע"]], it.dur, (v) => { it.dur = v; }));
    const show = (v) => { if (!S.playing) seek(Math.min(it.t + it.dur, Math.max(it.t + 320, it.t + v - (it.vfrom || 0))), true); };
    const from = slider("מאיפה בווידאו", 0, max, 100, it.vfrom || 0, (v) => {
      it.vfrom = Math.min(v, (it.vto ?? max) - 100); show(it.vfrom);
    }, null, (v) => fmtT(Math.min(v, (it.vto ?? max) - 100)));
    const to = slider("עד איפה בווידאו", 0, max, 100, Math.min(it.vto ?? max, max), (v) => {
      v = Math.max(v, (it.vfrom || 0) + 100);
      if (v >= max) delete it.vto; else it.vto = v;
      show(v - 1);
    }, null, (v) => (v >= max ? "עד הסוף" : fmtT(Math.max(v, (it.vfrom || 0) + 100))));
    for (const w of [from, to]) w.querySelector("input").addEventListener("change", () => S && sheet());
    out.push(from, to);
    const clip = clipEnd(it, src.ms) - (it.vfrom || 0);
    if (clip < it.dur - 50) out.push(el("p", "ed-tip", `הקטע מהווידאו ${secs(clip)} ש׳: אחריו התמונה האחרונה נשארת.`));
    if (src.audio) out.push(slider("עוצמת הקול", 0, 100, 5, Math.round((it.vol ?? VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`));
    return out;
  }
  // a credit for the caption (edit.sources), once per library item
  function credit(entry) {
    if (!entry.url || S.edit.sources.some((x) => x.lib === entry.lib)) return;
    S.edit.sources.push(Object.fromEntries(Object.entries(entry).filter(([, v]) => v)));
  }
  // A new pop-up at the playhead (the video already loaded as media id mid). extra = {lib?, approved?}; src_ = credit.
  function addPop(mid, src, extra = {}, entry = null) {
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500))), before = snap();
    const w = Math.min(0.7, 0.45 * (16 / 9) * src.w / src.h); // at most 70% of the width, about 45% of the height
    const m = { id: newId(), t, dur: Math.round(Math.max(500, Math.min(5000, src.ms, S.dur - t))), vid: mid, vfrom: 0, vol: VOL,
                x: 0.5, y: 0.3, w: Math.round(w * 100) / 100, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, style: "sticker", layer: "front", ...extra };
    S.edit.media.push(m);
    if (entry) credit(entry);
    changed(before); select(m.id);
  }

  // ---- the studio's media (version 16): search the clips of the studio and of this phone, add one -----------------
  async function addClip(lib, as) {
    pause();
    const s0 = S, mid = "s_" + lib; // the media id Claude's projects use too
    ctx.say("⇩ מביא את הקליפ…");
    let c = null, src = null;
    try { c = await ctx.library.get(lib); } catch (e) { console.warn("library", lib, e); }
    if (S !== s0) return;
    if (!c?.blob) { ctx.say("הקליפ לא ירד. לבדוק את החיבור ולנסות שוב.", true); return; }
    try { src = S.videos.get(mid) || (await loadVideo(mid, c.blob)); }
    catch (e) { ctx.say(videoError(e), true); S?.videos.delete(mid); return; }
    if (!src || S !== s0) return;
    try {
      if (!(await ctx.media.get(mid)))
        await ctx.media.put({ id: mid, blob: c.blob, name: `${c.title || lib}.mp4`, type: c.type || "video/mp4", kind: "video",
                              w: src.w, h: src.h, ms: Math.round(src.ms), at: Date.now() });
    } catch (e) { console.error(e); ctx.say("לא הצלחתי לשמור את הקליפ בעריכה (אין מקום בטלפון?).", true); return; }
    if (S !== s0) return;
    ctx.say("");
    // a clip Claude suggested stays pending: the user approves it in the editor, also when he adds it himself
    const extra = { lib, ...(c.approved === false ? { approved: false } : {}) };
    const entry = { title: c.title || lib, channel: c.channel, url: c.url, credit: c.credit, license: c.license, lib };
    if (as === "pop") { addPop(mid, src, extra, entry); return; }
    addSegment({ vid: mid, vfrom: 0, layout: "full", vol: VOL, ...extra }, entry);
  }
  function addSegment(fields, entry = null) {
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500))), before = snap();
    const b = { id: newId(), t, color: sceneAt(S.edit, t, stage).bg, fade: 0, ...fields };
    S.edit.bg.push(b);
    if (entry) credit(entry);
    changed(before); select(b.id);
  }
  function libraryPanel(body) {
    body.append(buttons("מהטלפון", [["📱 וידאו קופץ מקובץ", async () => {
      pause();
      const got = await pickVideo();
      if (got && S) addPop(got.id, got.src);
    }]]));
    const q = el("input", "ed-word ed-search"), list = el("div", "ed-clips");
    q.type = "search"; q.dir = "auto"; q.placeholder = "🔎 חיפוש: שם, ערוץ, קרדיט"; q.value = S.libQ;
    const fill = () => {
      list.replaceChildren();
      const lib = S?.library;
      if (!lib) { list.append(el("p", "ed-tip", "טוען את הקליפים…")); return; }
      if (lib.error) list.append(el("p", "ed-warn", "⚠ " + lib.error));
      else if (!lib.connected) list.append(el("p", "ed-tip", "הסטודיו לא מחובר (⚙ הגדרות ← 🔗 סטודיו): מוצגים רק קליפים שבטלפון."));
      const words = S.libQ.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = lib.clips.filter((c) => {
        const text = [c.title, c.channel, c.credit, c.url, c.lib].join(" ").toLowerCase();
        return words.every((w) => text.includes(w));
      });
      if (!hits.length) list.append(el("p", "ed-tip", lib.clips.length ? "אין קליפ שמתאים לחיפוש."
        : "אין עדיין קליפים. באפליקציית אלירן (שתף ← אלירן) או ב-🎬 סטודיו."));
      for (const c of hits.slice(0, 40)) {
        const row = el("div", "ed-clip");
        row.dataset.lib = c.lib;
        row.append(el("b", "", (c.approved === false ? "⏳ " : "") + (c.title || c.lib)),
          el("span", "ed-tip", [c.credit || c.channel, c.ms ? fmtT(c.ms).replace(/\.\d$/, "") : "",
            c.local ? "✓ כאן" : c.pc ? "💻 בספרייה במחשב" : `בסטודיו${c.bytes ? ` ${(c.bytes / 1e6).toFixed(1)}MB` : ""}`].filter(Boolean).join(" · ")),
          buttons("", [["▭ כרקע", () => addClip(c.lib, "bg")], ["⧉ קופץ", () => addClip(c.lib, "pop")]]));
        list.append(row);
      }
    };
    q.oninput = () => { S.libQ = q.value; fill(); };
    body.append(q, list);
    fill();
    if (!S.library && !S.libraryJob) {
      const s0 = S;
      S.libraryJob = ctx.library.list().catch((e) => ({ clips: [], connected: true, error: String(e?.message || e) })).then((r) => {
        if (S !== s0) return;
        S.library = r; S.libraryJob = null;
        if (S.sel === "library") sheet();
      });
    }
  }

  // ---- music (version 16, music.js) --------------------------------------------------------------------------------
  function setMusic(track, from = null) {
    const before = snap(), cur = S.edit.music;
    S.edit.sources = S.edit.sources.filter((x) => !String(x.lib || "").startsWith("music:"));
    S.edit.music = { track, vol: cur?.vol ?? MUSIC_VOL, duck: cur?.duck ?? MUSIC_DUCK };
    if (from?.source) credit({ title: from.title, url: from.source, credit: from.credit, license: from.license, lib: "music:" + track });
    changed(before); sheet();
  }
  function pickAudio() {
    const inp = ui.pickAudio;
    inp.value = "";
    inp.onchange = () => { inp.onchange = null; if (inp.files?.[0]) useAudio(inp.files[0]); };
    inp.click();
  }
  async function useAudio(f) {
      const s0 = S;
      if (!S) return;
      ctx.say("טוען מוזיקה…");
      const ok = await audioOf(f, 48000);
      if (S !== s0) return;
      if (!ok) { ctx.say("לא הצלחתי לפתוח את הקובץ. לבחור MP3, M4A או WAV.", true); return; }
      const id = newId();
      try { await ctx.media.put({ id, blob: f, name: f.name.replace(/\.[^.]+$/, ""), type: f.type, kind: "audio", at: Date.now() }); }
      catch (e) { console.error(e); ctx.say("לא הצלחתי לשמור את הקובץ (אין מקום בטלפון?).", true); return; }
      if (S !== s0) return;
      ctx.say("");
      setMusic("media:" + id);
  }
  function musicPanel(body) {
    const m = S.edit.music, tr = m && S.track?.id === m.track ? S.track : null;
    body.append(el("p", "ed-tip", "רצועה אחת מתחת לכל הסרטון. היא יורדת כשאלירן מדבר. רק מוזיקה שמותר להשתמש בה ברשתות."));
    if (!S.tracks) {
      body.append(el("p", "ed-tip", "טוען את ספריית המוזיקה…"));
      if (!S.tracksJob) {
        const s0 = S;
        S.tracksJob = ctx.tracks.list().catch((e) => { console.warn("tracks", e); return []; }).then((r) => {
          if (S !== s0) return;
          S.tracks = r; S.tracksJob = null;
          if (S.sel === "music") sheet();
        });
      }
    } else if (S.tracks.length) {
      body.append(buttons("מהספרייה", S.tracks.map((t) => [`🎵 ${t.title || t.id}`, () => { pause(); setMusic(t.id, t); }, "", m?.track === t.id])));
    } else body.append(el("p", "ed-tip", "אין עדיין רצועות בספריית המוזיקה של הסטודיו. אפשר לבחור קובץ מהטלפון."));
    body.append(buttons("מהטלפון", [["📂 קובץ מוזיקה", () => { pause(); pickAudio(); }]]));
    if (!m) return;
    if (!tr) body.append(el("p", "ed-tip", "טוען את הרצועה…"));
    else if (!tr.buf) body.append(el("p", "ed-warn", "⚠ המוזיקה לא נמצאה, והסרטון ייצא בלעדיה."),
      buttons("", [["↻ נסה שוב", () => { S.trackId = null; loadTrack(); sheet(); }]]));
    else body.append(el("p", "ed-tip", [`🎵 ${tr.title}`, fmtT(tr.ms).replace(/\.\d$/, ""), tr.credit,
      tr.ms < outDur() ? "קצרה מהסרטון, ולכן חוזרת" : ""].filter(Boolean).join(" · ")));
    body.append(
      slider("עוצמה", 0, 100, 1, Math.round((m.vol ?? MUSIC_VOL) * 100), (v) => { m.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`),
      chips("הנמכה כשמדברים", DUCKS, m.duck ?? MUSIC_DUCK, (v) => { m.duck = v; }),
    );
    if (tr?.buf && tr.ms > 2000) body.append(slider("מתחילה מ-", 0, Math.floor((tr.ms - 1000) / 1000) * 1000, 1000, m.from || 0,
      (v) => { if (v) m.from = v; else delete m.from; }, null, (v) => fmtT(v).replace(/\.\d$/, "")));
    body.append(buttons("", [["✕ בלי מוזיקה", () => {
      const before = snap();
      S.edit.music = null;
      S.edit.sources = S.edit.sources.filter((x) => !String(x.lib || "").startsWith("music:"));
      changed(before); sheet();
    }, "danger"]]));
  }
  ui.addMusic.onclick = () => { if (!S || S.rendering) return; pause(); S.tracks = null; select("music"); };
  ui.addLib.onclick = () => { if (!S || S.rendering) return; pause(); S.library = null; S.libQ = ""; select("library"); };

  // ---- texts and titles (version 10, text.js) --------------------------------------------------------------------
  // "+ טקסט": a title at the playhead, 3 s, typed in, at the top; the panel opens with the words selected, so typing
  // replaces them at once.
  ui.addText.onclick = () => {
    if (!S || S.rendering) return;
    pause();
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500))), before = snap(), st = TEXT_STYLES.title;
    const x = { id: newId(), t, dur: Math.max(500, Math.min(3000, S.dur - t)), text: "כותרת", style: "title", font: st.font,
                color: st.color, size: st.size, x: TEXT_SPOTS.top.x, y: TEXT_SPOTS.top.y, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, layer: "front" };
    S.edit.texts.push(x); changed(before); select(x.id);
    const ta = ui.shBody.querySelector("textarea");
    if (ta) { ta.focus(); ta.select(); }
  };
  function textFields(it) {
    const out = [];
    // the words: every keystroke shows at once; one undo step per editing session (focus -> blur)
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = it.text || ""; ta.placeholder = "מה לכתוב? (Enter = שורה חדשה)";
    let before = null;
    ta.onfocus = () => { before = snap(); pause(); };
    ta.oninput = () => {
      if (!before) before = snap();
      it.text = ta.value; S.edit.updated = Date.now(); showSaved("dirty");
      if (S.tv < shownAt(it) || S.tv > it.t + it.dur - 260) seek(Math.min(shownAt(it), it.t + it.dur)); // keep it whole on screen
      draw();
    };
    ta.onblur = () => { if (before && before !== snap()) changed(before); before = null; };
    wrap.append(el("span", "ed-lbl2", "טקסט"), ta);
    out.push(wrap);
    out.push(chips("סגנון", Object.entries(TEXT_STYLES).map(([k, v]) => [k, v.name]), it.style, (v) => {
      const d = TEXT_STYLES[v]; it.style = v; it.font = d.font; it.color = d.color; it.size = d.size;
      // on a category gradient (version 20): the video's category; a gate goes across the bottom, in front of Eliran
      if (CAT_STYLES.includes(v)) { it.cat = CATS[it.cat] ? it.cat : videoCat(S.edit) || DEFAULT_CAT; if (v === "box") it.color = colorsOf(it.cat).g[1]; }
      else delete it.cat;
      if (v === "gate") { it.x = 0.5; it.rot = 0; it.layer = "front"; it.y = gateY(it); }
    }));
    const fw = el("div", "ed-field"), fr = el("div", "chips");
    fw.append(el("span", "ed-lbl2", "גופן"), fr);
    for (const [k, f] of Object.entries(FONTS)) {
      const b = el("button", "", f.name);
      b.style.fontFamily = `"${f.family}", system-ui`; b.style.fontWeight = f.weight; if (k === "karantina") b.style.fontSize = "19px";
      b.setAttribute("aria-pressed", String(it.font === k));
      b.onclick = () => { const bf = snap(); it.font = k; changed(bf); sheet(); };
      fr.append(b);
    }
    out.push(fw);
    if (CAT_STYLES.includes(it.style)) { // the category gradient of a gate's panel or a box (version 20)
      const gw = el("div", "ed-field"), gr = el("div", "ed-swatches");
      gw.append(el("span", "ed-lbl2", it.style === "gate" ? "צבעי הפאנל" : "צבע התיבה"), gr);
      for (const [k, c] of Object.entries(CATS)) {
        const b = el("button", "sw sw-grad");
        b.style.background = `linear-gradient(${c.g[2]}, ${c.g[1]} 50%, ${c.g[0]})`;
        b.title = b.ariaLabel = c.name;
        b.setAttribute("aria-pressed", String(it.cat === k));
        b.onclick = () => { const bf = snap(); it.cat = k; if (it.style === "box") it.color = c.g[1]; changed(bf); sheet(); };
        gr.append(b);
      }
      out.push(gw);
    }
    const cw = el("div", "ed-field"), cr = el("div", "ed-swatches");
    const boxed = it.style === "box" || it.style === "mark";
    cw.append(el("span", "ed-lbl2", it.style === "box" ? "או צבע אחד" : it.style === "mark" ? "צבע המרקר" : it.style === "gate" ? "צבע הכותרת" : "צבע"), cr);
    for (const c of TEXT_COLORS) {
      const b = el("button", "sw");
      b.style.background = c.color;
      b.title = b.ariaLabel = c.name;
      b.setAttribute("aria-pressed", String((!boxed || !it.cat) && c.color.toLowerCase() === String(it.color).toLowerCase()));
      b.onclick = () => { const bf = snap(); it.color = c.color; if (it.style === "box") delete it.cat; changed(bf); sheet(); };
      cr.append(b);
    }
    out.push(cw);
    const spot = Object.keys(TEXT_SPOTS).find((k) => Math.abs(TEXT_SPOTS[k].x - it.x) < 0.01 && Math.abs(TEXT_SPOTS[k].y - it.y) < 0.01) ?? null;
    out.push(
      slider("גודל", 0.025, 0.3, 0.005, it.size, (v) => { it.size = v; }, ["קטן", "גדול"]),
      chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"], [Math.max(500, S.dur - it.t), "עד הסוף"]],
        it.dur, (v) => { it.dur = v; }),
      chips("כניסה", Object.entries(TEXT_ANIMS), it.anim, (v) => {
        it.anim = v; if (v === "slide" && !it.dir) it.dir = "right";
        if (!S.playing) seek(Math.min(shownAt(it), it.t + it.dur), true); // show it whole (typing takes longer)
      }),
    );
    if (it.anim === "slide" || it.out === "slide") out.push(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
    out.push(
      chips("מיקום", Object.entries(TEXT_SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = TEXT_SPOTS[v].x; it.y = TEXT_SPOTS[v].y; }),
      slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
      chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
      motionFields(it, true),
      el("p", "ed-tip", "אפשר גם לגרור את הטקסט על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל."),
      buttons("", [["⭐ שמור ככותרת מוכנה", () => saveTitleFrom(it)]]),
    );
    return out;
  }

  // ---- title presets and sound effects (version 23, titles.js, sfx.js) -------------------------------------------
  // "🔊 סאונד": a sound at the playhead; its panel picks the sound (each tap plays it), the volume, or a file of the user's.
  let preview = null;
  function hear(snd, vol = SFX_VOL) {
    const ac = ctx.getAudio();
    if (!ac) return;
    ac.resume?.();
    const buf = SOUNDS[snd] ? synth(snd, ac.sampleRate) : S?.sfxFiles.get(String(snd).slice(6))?.buf;
    if (!buf) return;
    try { preview?.stop(); } catch { /* done */ }
    const src = ac.createBufferSource(), g = ac.createGain();
    g.gain.value = vol;
    src.buffer = buf; src.connect(g); g.connect(ac.destination); src.start();
    preview = src;
  }
  ui.addSfx.onclick = () => {
    if (!S || S.rendering) return;
    pause();
    const before = snap(), x = { id: newId(), t: Math.round(Math.min(S.tv, Math.max(0, S.dur - 100))), snd: "whoosh", vol: SFX_VOL };
    (S.edit.sfx ??= []).push(x); changed(before); select(x.id);
    hear(x.snd, x.vol);
  };
  function setSnd(it, snd) { const before = snap(); it.snd = snd; changed(before); sheet(); hear(snd, it.vol ?? SFX_VOL); }
  function sfxPanel(it, body) {
    const mine = loadSounds();
    body.append(
      buttons("סאונד", Object.entries(SOUNDS).map(([k, v]) => [v.name, () => setSnd(it, k), "", it.snd === k])),
      buttons("שלי", [...mine.map((x) => ["🎵 " + x.name, () => setSnd(it, x.id), "", it.snd === x.id]), ["📂 סאונד מהטלפון", () => { pause(); pickSound(it); }]]),
    );
    const f = String(it.snd).startsWith("media:") ? S.sfxFiles.get(it.snd.slice(6)) : null;
    if (f && !f.loading && !f.buf) body.append(el("p", "ed-warn", "⚠ קובץ הסאונד לא נמצא בטלפון הזה, והסרטון ייצא בלעדיו."));
    body.append(
      buttons("", [["▶ השמע", () => hear(it.snd, it.vol ?? SFX_VOL)]]),
      slider("עוצמה", 0, 150, 5, Math.round((it.vol ?? SFX_VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`),
    );
    if (mine.some((x) => x.id === it.snd)) body.append(buttons("", [["✕ להוציא מהרשימה שלי", () => {
      if (!confirm(`להוציא את "${soundName(it.snd, mine)}" מהרשימה? בסרטונים שכבר יש בהם הוא נשאר.`)) return;
      saveSounds(mine.filter((x) => x.id !== it.snd)); sheet();
    }]]));
    body.append(el("p", "ed-tip", "גוררים את הבלוק בפס \"סאונד\" כדי להזיז אותו. ⇥ לסמן = לשים אותו בנקודת הסמן."));
  }
  // A sound file of the user's: kept in the media store and in the list "שלי" of this device.
  function pickSound(it) {
    const inp = ui.pickAudio;
    inp.value = "";
    inp.onchange = async () => {
      inp.onchange = null;
      const f = inp.files?.[0], s0 = S;
      if (!f || !S) return;
      const buf = await audioOf(f, S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000);
      if (S !== s0) return;
      if (!buf) { flash("לא הצלחתי לפתוח את הקובץ. לבחור MP3, M4A או WAV.", true); return; }
      if (buf.duration > 20) { flash("הקובץ ארוך מ-20 שניות. לסאונד קצר; למוזיקה יש 🎵 מוזיקה.", true); return; }
      const id = newId(), name = f.name.replace(/\.[^.]+$/, "").slice(0, 30) || "סאונד";
      try { await ctx.media.put({ id, blob: f, name, type: f.type, kind: "audio", at: Date.now() }); }
      catch (e) { console.error(e); flash("לא הצלחתי לשמור את הקובץ (אין מקום בטלפון?).", true); return; }
      if (S !== s0) return;
      saveSounds([...loadSounds(), { id: "media:" + id, name, ms: Math.round(buf.duration * 1000) }]);
      S.sfxFiles.set(id, { blob: f, buf, ms: Math.round(buf.duration * 1000) });
      setSnd(it, "media:" + id);
    };
    inp.click();
  }

  // "⭐ כותרות": the presets (titles.js); a tap puts one at the playhead and opens its text with the words selected.
  ui.addTitle.onclick = () => { if (!S || S.rendering) return; pause(); select("titles"); ctx.refreshTitles?.(); };
  function addTitle(p) {
    if (!S || S.rendering) return;
    pause();
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500))), before = snap();
    const id = applyTitle(S.edit, p, t, Math.max(500, S.dur - t), videoCat(S.edit) || DEFAULT_CAT);
    const missing = p.sfx.filter((x) => x.snd.startsWith("media:") && !loadSounds().some((y) => y.id === x.snd)).length;
    changed(before); select(id);
    if (missing) flash("סאונד אחד או יותר של הכותרת לא נמצא בטלפון הזה.", true);
    const ta = ui.shBody.querySelector("textarea");
    if (ta) { ta.focus(); ta.select(); }
  }
  function titlesPanel(body) {
    const store = loadTitles(), list = shownTitles(store), mine = loadSounds();
    body.append(el("p", "ed-tip", "טקסט, אפקטים וסאונד בלחיצה אחת, בנקודת הסמן. אחר כך משנים הכל כמו בכל טקסט, ושומרים מהטקסט עצמו: \"⭐ שמור ככותרת מוכנה\"."));
    const grid = el("div", "ed-titles");
    for (const p of list) {
      const b = el("button", "ed-tpl"), name = el("b", "", `${p.icon || "⭐"} ${p.name}`), f = FONTS[p.text.font];
      if (f) { name.style.fontFamily = `"${f.family}", system-ui`; name.style.fontWeight = f.weight; }
      b.append(name, el("small", "", describe(p, TEXT_ANIMS, (x) => soundName(x, mine))));
      b.onclick = () => addTitle(p);
      grid.append(b);
    }
    if (!list.length) grid.append(el("p", "ed-tip", "אין כותרות מוכנות."));
    body.append(grid);
    const d = el("details", "ed-more");
    d.open = !!S.titlesOpen;
    d.ontoggle = () => { S.titlesOpen = d.open; };
    d.append(el("summary", "", "✎ ניהול"));
    for (const p of list) d.append(buttons(`${p.icon || "⭐"} ${p.name}${p.changed ? " · שונתה" : ""}`, [["🗑 מחק", () => {
      if (!confirm(`למחוק את הכותרת המוכנה "${p.name}"?`)) return;
      const st = loadTitles(); dropTitle(st, p.name); storeTitles(st); sheet();
    }, "danger"]]));
    if (hiddenBuiltins(store)) d.append(buttons("", [["↺ להחזיר את הכותרות המקוריות", () => {
      const st = loadTitles(); restoreBuiltins(st); storeTitles(st); sheet();
    }]]));
    body.append(d);
  }
  function storeTitles(st) {
    if (!saveTitles(st)) { flash("לא הצלחתי לשמור את הכותרות בדפדפן.", true); return false; }
    ctx.titlesChanged?.(); // to the studio repo, so the PC and the phone share them
    return true;
  }
  function saveTitleFrom(it) {
    const store = loadTitles(), shown = shownTitles(store);
    const n = prompt("שם לכותרת המוכנה:", String(it.text || "").split("\n")[0].trim().slice(0, 30) || "כותרת")?.trim().slice(0, 30);
    if (!n) return;
    const old = shown.find((p) => p.name === n);
    if (old && !confirm(`יש כבר כותרת בשם "${n}". להחליף אותה?`)) return;
    const p = captureTitle(S.edit, it, n, old?.icon || "⭐");
    if (!p) { flash("לא הצלחתי לשמור את הכותרת.", true); return; }
    putTitle(store, p);
    if (storeTitles(store)) flash(`⭐ "${n}" נשמרה${p.fx.length ? `, עם ${p.fx.length} אפקטים` : ""}${p.sfx.length ? ` ו-${p.sfx.length} סאונדים` : ""}. מוצאים אותה ב-⭐ כותרות.`);
  }

  // The preview: background, images behind, Eliran, images in front (layers.js), drawn after every stage render.
  let g2 = null;
  function drawn() {
    if (!S || S.rendering) return;
    g2 ??= ui.comp.getContext("2d", { alpha: false });
    const sel = S.sel && (onTop(S.sel) || kindOf(S.sel) === "bg") ? S.sel : null;
    composite(g2, ui.comp.width, ui.comp.height, outView(S.edit, S.dur), S.o, stage.renderer.domElement, S.bmp, { sel, pages: S.pages, subT: S.tv }, S.videos);
    if (pendingShown()) { // a suggested clip is on screen: it is not in the video until approved
      const w = ui.comp.width;
      g2.save();
      g2.font = `700 ${Math.round(w * 0.042)}px system-ui, sans-serif`; g2.direction = "rtl"; g2.textBaseline = "middle";
      const text = "⏳ ממתין לאישור", tw = g2.measureText(text).width, pad = w * 0.02, bh = w * 0.07;
      g2.fillStyle = "rgba(22,16,28,.85)"; g2.beginPath(); g2.roundRect(w - tw - 3 * pad, pad, tw + 2 * pad, bh, bh / 2); g2.fill();
      g2.fillStyle = "#FFD23F"; g2.textAlign = "right"; g2.fillText(text, w - 2 * pad, pad + bh / 2);
      g2.restore();
    }
  }
  // On the preview: tap an image to select it, drag it to move, pinch to resize (the selected image). The gestures
  // are on the whole stage area, so a pinch works when a finger lands beside the (small) preview.
  const pts = new Map(), surface = ui.comp.parentElement;
  let gest = null;
  surface.addEventListener("pointerdown", (e) => {
    if (!S || S.rendering) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    surface.setPointerCapture(e.pointerId);
    if (pts.size === 1) {
      const r = ui.comp.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      // an image first, then the corner video (version 8); else the selected one of them goes on moving
      const view = outView(S.edit, S.dur), hit = hitImage(view, S.o, fx, fy, S.bmp, S.videos), hitM = hit?.src || hit;
      const hitV = !hitM && hitVideo(view, S.o, fx, fy, S.videos);
      const selM = S.edit.media.find((x) => x.id === S.sel) || S.edit.texts.find((x) => x.id === S.sel);
      const selV = !selM && S.sel && kindOf(S.sel) === "bg" && curSeg().id === S.sel && layoutOf(find(S.sel)) === "corner";
      let m = null, keys = null;
      if (hitM || (!hitV && selM)) { m = hitM || selM; keys = ["x", "y", m.text != null ? "size" : "w"]; }
      else if (hitV || selV) {
        m = find(hitV ? hitV.id : S.sel); keys = ["vx", "vy", "vw"];
        for (const k of keys) m[k] ??= CORNER[k];
      }
      if (!m) { gest = null; return; }
      pause();
      if (m.id !== S.sel) select(m.id);
      const [kx, ky, kw] = keys;
      const [lo, hi] = kw === "size" ? [0.025, 0.4] : [0.08, 1.5];
      gest = { m, kx, ky, kw, lo, hi, before: snap(), x0: e.clientX, y0: e.clientY, mx: m[kx], my: m[ky], w0: m[kw], d0: 0, moved: false };
    } else if (gest && pts.size === 2) {
      const [a, b] = [...pts.values()];
      gest.d0 = Math.hypot(a.x - b.x, a.y - b.y); gest.w0 = gest.m[gest.kw];
    }
  });
  surface.addEventListener("pointermove", (e) => {
    if (!gest || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = gest.m, r = ui.comp.getBoundingClientRect();
    if (pts.size >= 2 && gest.d0 > 0) {
      const [a, b] = [...pts.values()];
      m[gest.kw] = Math.round(Math.min(gest.hi, Math.max(gest.lo, gest.w0 * Math.hypot(a.x - b.x, a.y - b.y) / gest.d0)) * 1000) / 1000;
    } else if (pts.size === 1) {
      const dx = e.clientX - gest.x0, dy = e.clientY - gest.y0;
      if (!gest.moved && Math.hypot(dx, dy) < 6) return;
      m[gest.kx] = Math.round(Math.min(1.2, Math.max(-0.2, gest.mx + dx / r.width)) * 1000) / 1000;
      m[gest.ky] = Math.round(Math.min(1.2, Math.max(-0.2, gest.my + dy / r.height)) * 1000) / 1000;
    }
    gest.moved = true;
    S.edit.updated = Date.now(); showSaved("dirty");
  });
  const compUp = (e) => {
    pts.delete(e.pointerId);
    if (!gest) return;
    if (pts.size === 1) { // the pinch ended with one finger left: go on dragging from here
      const [p] = [...pts.values()];
      Object.assign(gest, { x0: p.x, y0: p.y, mx: gest.m[gest.kx], my: gest.m[gest.ky], d0: 0 });
      return;
    }
    if (pts.size === 0) {
      const g = gest; gest = null;
      if (g.moved && S) { changed(g.before); if (S.sel === g.m.id) sheet(); }
    }
  };
  surface.addEventListener("pointerup", compUp);
  surface.addEventListener("pointercancel", compUp);

  // ---- render -----------------------------------------------------------------------------------------------------
  let can = null;
  ui.render.onclick = async () => {
    if (!S) return;
    pause();
    await flushSave();
    if (!S) return;
    ui.rSheet.hidden = false;
    ui.rBar.hidden = true;
    ui.rGo.hidden = false; ui.rGo.disabled = true;
    ui.rNote.textContent = "בודק מה הטלפון יודע לקודד…";
    drawOpts();
    can ??= await support().catch(() => ({ video: false }));
    window.__rec.renderSupport = can;
    if (!can.video) {
      ui.rNote.textContent = "הדפדפן הזה לא יודע לקודד H.264 (WebCodecs), אז אין כאן רנדר. אפשר במקום זה \"↻ נגן מחדש\" ואז \"● הקלט לוידאו חדש\" (בלי העריכה), או לפתוח את הדף ב-Chrome מעודכן.";
      return;
    }
    ui.rGo.disabled = false;
    const np = pendingIds().size;
    // clips Claude placed still wait for approval: say it on the main button, not only in the note (06.12: they
    // were silently missing from the video). The approval is the user's tap; "רנדר בלי הקליפים" leaves them out.
    ui.rGoAll.hidden = !np;
    if (np) ui.rGoAll.textContent = np === 1 ? "✓ אשר את הקליפ ורנדר" : `✓ אשר את ${np} הקליפים ורנדר`;
    ui.rGo.textContent = np ? "רנדר בלי הקליפים" : "התחל רנדר";
    ui.rGo.classList.toggle("main", !np);
    ui.rNote.textContent = (np ? `⏳ ${np === 1 ? "קליפ אחד עוד ממתין" : `${np} קליפים עוד ממתינים`} לאישור ולא ${np === 1 ? "ייכנס" : "ייכנסו"} לסרטון. ` : "") +
      (S.edit.cuts.length ? `הסרטון ${fmtT(outDur())} אחרי החיתוך. ` : "") +
      (S.buffer ? "" : "אין קול בהקלטה הזאת. ") +
      (S.edit.music && S.track && !S.track.buf ? "⚠ המוזיקה לא נמצאה: הסרטון ייצא בלעדיה. " : "") +
      (S.buffer && can.audio !== "aac" ? (can.audio ? "הקול יישמר ב-Opus (אין כאן קידוד AAC). " : "אין כאן קידוד קול: הווידאו ייצא בלי קול. ") : "") +
      "הרנדר עובר פריים אחרי פריים, ולכן יוצא חלק גם בטלפון איטי. צריך להשאיר את הדף פתוח עד הסוף.";
  };
  function drawOpts() {
    ui.rOpts.replaceChildren(
      optChips("גודל", [["720", "720×1280"], ["1080", "1080×1920"]], "size"),
      optChips("פריימים בשנייה", [[30, "30"], [60, "60"]], "fps"),
      optChips("איכות", [[1, "רגילה"], [2, "חדה (×2, איטי יותר)"]], "ss"),
    );
  }
  function optChips(label, values, key) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const [v, text] of values) {
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", String(opts[key] === v));
      b.onclick = () => { if (S?.rendering) return; opts[key] = v; drawOpts(); };
      row.append(b);
    }
    return wrap;
  }
  let job = null;
  ui.rCancel.onclick = () => { if (job) job.cancel = true; else ui.rSheet.hidden = true; };
  ui.rGoAll.onclick = () => {
    if (!S || S.rendering) return;
    const mids = [...pendingIds()];
    if (mids.length) {
      const before = snap();
      for (const mid of mids) setClipApproval(S.edit, mid, true);
      changed(before);
    }
    ui.rGo.onclick();
  };
  ui.rGo.onclick = async () => {
    if (!S || S.rendering) return;
    S.rendering = true;
    job = { cancel: false };
    ui.rGo.hidden = true; ui.rGoAll.hidden = true;
    ui.rBar.hidden = false;
    ui.rFill.style.width = "0%";
    ui.rText.textContent = "מתחיל…";
    ui.rCancel.textContent = "בטל רנדר";
    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not critical */ }
    const t0 = performance.now(), src = S.rec;
    try {
      await loadTrack(); // a track still on its way from the studio
      const res = await renderTake({
        stage, pose: S.pose, edit: S.edit, take: S.data, voice: ctx.voiceSettings, bitmaps: S.bmp, videos: S.videos,
        music: S.edit.music && S.track?.id === S.edit.music.track ? S.track.blob : null,
        sfxFiles: new Map([...S.sfxFiles].filter(([, f]) => f.blob).map(([id, f]) => [id, f.blob])),
        opts: { ...opts, signal: job, onProgress: ({ frame, frames, fps }) => {
          ui.rFill.style.width = `${(100 * frame / frames).toFixed(1)}%`;
          const left = (frames - frame) / Math.max(0.1, fps) * 1000;
          ui.rText.textContent = `פריים ${frame} / ${frames} · ${fps.toFixed(0)} בשנייה · נשאר בערך ${fmtT(left).replace(/\.\d$/, "")}`;
        } },
      });
      const at = Date.now();
      const rec = {
        id: String(at), name: `${src.name} (ערוך)`.slice(0, 60), base: `${src.base}-edit-${SIZES[opts.size][1]}p${res.fps}`, at,
        ms: res.ms, kind: "render", from: src.id, video: res.blob, videoType: "video/mp4", perf: src.perf, dets: src.dets,
        audio: !!res.audio, edit: structuredClone(S.edit),
        render: { w: res.w, h: res.h, fps: res.fps, ss: opts.ss, codec: res.codec, audio: res.audio, secs: (performance.now() - t0) / 1000 },
      };
      window.__rec.lastRender = { ...rec.render, bytes: res.blob.size, frames: res.frames, ms: res.ms };
      await ctx.storeTake(rec);
      // the draft is now exported (until it changes again): the takes list moves it out of "טיוטות"
      src.exported = S.edit.updated || at;
      src.edit = structuredClone(S.edit);
      await ctx.putTake(src).catch((e) => console.warn("mark exported", e));
      ui.rSheet.hidden = true;
      ctx.openResult(rec);
    } catch (e) {
      console.error(e);
      if (e?.message === "cancel") ui.rSheet.hidden = true;
      else { ui.rText.textContent = `הרנדר נכשל (${e?.name || "Error"}: ${e?.message || ""}).`; ui.rGo.hidden = false; }
      window.__rec.lastRenderError = String(e?.message || e);
    } finally {
      try { await wake?.release(); } catch { /* released */ }
      job = null;
      if (S) S.rendering = false;
      ui.rCancel.textContent = "סגור";
      stage.vrm?.springBoneManager?.reset();
    }
  };

  // ---- from the computer: keys, wheel, dropped files (desk.js, version 18) ------------------------------------------
  function jump(o) {
    const was = S.playing;
    pause();
    seekOut(o, true);
    if (was && o < outDur()) play();
    place();
  }
  const isVideo = (f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  async function drop(files, zone, at) {
    const s0 = S;
    if (!S) return;
    pause();
    let backgrounds = 0, skipped = 0;
    for (const f of files) {
      if (S !== s0) return;
      const image = f.type.startsWith("image/"), video = !image && isVideo(f), audio = !image && !video && f.type.startsWith("audio/");
      if (audio) { await useAudio(f); continue; }
      if (!image && !video) { skipped++; continue; }
      if (zone === "bg" && backgrounds++) { skipped++; continue; } // one background at a time
      const got = image ? await addMedia(f) : await addVideo(f);
      if (!got || S !== s0) continue;
      const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500)));
      if (zone === "bg") addSegment(image ? { img: got.id, fit: "cover" } : { vid: got.id, vfrom: 0, layout: "full", vol: VOL });
      else if (image) addImagePop(got, t, at || {});
      else addPop(got.id, got.src, at || {});
    }
    if (skipped) flash(zone === "bg" ? "נכנס רק קובץ אחד כרקע. את השאר אפשר לגרור על Eliran (קופץ)." : "חלק מהקבצים לא נתמכים (תמונה, וידאו או קול).", true);
  }
  const cmd = {
    toggle: () => ui.play.onclick(),
    jump: (o) => S && jump(o),
    nudge: (ms) => S && jump(Math.max(0, S.o + ms)),
    scroll(px) { if (S) { pause(); seekOut(S.o + px / S.k); place(); } },
    zoom(f) { if (S) { S.k = Math.min(0.3, Math.max(0.006, S.k * f)); draw(); } },
    undo: () => ui.undo.onclick(),
    // S marks where a cut starts, S again removes from there to the playhead
    cut() {
      if (!S) return;
      if (S.cutA != null) { pause(); addCut(S.cutA, S.tv); return; }
      select("cuts");
      S.cutA = Math.round(S.tv);
      draw(); sheet();
      flash("⟦ ההתחלה סומנה. לעבור לסוף הקטע ולהקיש S שוב (Esc = ביטול).");
    },
    del() {
      if (!S) return;
      if (S.cutA != null) { pause(); addCut(S.cutA, S.tv); return; }
      if (S.sel && S.sel !== "cam0" && S.sel !== "bg0" && !PANELS.includes(S.sel) && (!FIXED_KINDS.includes(kindOf(S.sel)) || ["take", "hold"].includes(kindOf(S.sel)))) ui.shDel.onclick();
    },
    escape() {
      if (!S) return;
      if (S.cutA != null) { S.cutA = null; draw(); sheet(); } else if (S.sel) select(null);
    },
    drop,
  };

  // version 21: after "🎙 הקלט מחדש" the page reopens the take on its new version
  // the take that starts at take time t (within 1 ms: the edit keeps whole ms)
  const selectTake = (t) => { const sec = S && Q().byTake.find((x) => Math.abs(x.from - t) <= 1); if (sec) select("take:" + sec.from); };
  const jumpTo = (o) => { if (S) { pause(); seekOut(o, true); place(); } }; // the playhead to output time o (tests)
  // the title presets changed on another device (studio sync): the open panel shows them
  const titlesSynced = () => { if (S?.sel === "titles") sheet(); };
  const api = { cmd, open, close, tick, drawn, selectTake, jumpTo, bodyChanged, voiceChanged, flushSave, titlesSynced, get active() { return !!S; }, get rendering() { return !!S?.rendering; }, get state() { return S; } };
  return api;
}
