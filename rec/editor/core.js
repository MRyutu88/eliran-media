// The editor (editor.js), open / close, the sound (voice, music, sound effects mix), saving and undo, the clocks and playback, tick().
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { readTake, PoseTrack } from "../take.js";
import { FaceRig } from "../mapping.js";
import { BG } from "../avatar.js";
import { newEdit, checkEdit, withGrads, sceneOut, applyScene, takeToOut, outToTake, outLength, seedEdit } from "../edit.js";
import { seqOf, outView, track, bump, inFrame } from "../seq.js";
import { joinsOf } from "../joins.js";
import { subPages } from "../subs.js";
import { BodyRig } from "../body.js";
import { processVoice, voiceKey } from "../voice.js";
import { mediaIds, videoNeeds, mixAudio, soundKey, sourceFor, releaseIdle } from "../layers.js";
import { addMusic, duckRanges } from "../music.js";
import { loadFonts } from "../text.js";
import { audioOf } from "../video.js";
import { addSfx, sfxOut, sfxMediaIds } from "../sfx.js";
import { $ } from "./util.js";
import { html as iconHtml } from "../ui_icons.js";

export function install(E) {
  const { ctx, stage, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const credit = (...a) => E.credit(...a);
  const draw = (...a) => E.draw(...a);
  const drop = (...a) => E.drop(...a);
  const find = (...a) => E.find(...a);
  const jump = (...a) => E.jump(...a);
  const loadMedia = (...a) => E.loadMedia(...a);
  const place = (...a) => E.place(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const voiceStart = (...a) => E.voiceStart(...a);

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
    track(edit); // version 28: its revision lets a frame skip the cache keys (seq.js memo)
    const rig = new FaceRig(stage.vrm);
    const body = new BodyRig(stage.vrm, stage, ctx.bodySettings);
    E.S = { rec, data, edit, pose: new PoseTrack(data, rig, body), dur: data.header.durationMs, _tv: 0, o: 0, at: null, k: 0.06,
          playing: false, sel: null, undo: [], redo: [], buffer: null, raw: null, voiceKey: null, src: null, rendering: false,
          bmp: new Map(), thumbs: new Map(), videos: new Map(), sounds: new Map(), mix: null, mixKey: null, notes: new Map(),
          outMix: null, outKey: null, pages: subPages(edit.subs, edit), cutA: null, silLevel: "normal", subText: "",
          track: null, trackId: null, trackJob: Promise.resolve(), tracks: null, library: null, libQ: "",
          sfxFiles: new Map() }; // version 23: the user's sound files in edit.sfx, media id -> {blob, buf, ms}
    // the take time at the playhead; setting it (older code, tests) moves the playhead there on the output clock
    E.S.kept = keyed(edit); // the undo's view of the edit (undoStep)
    Object.defineProperty(E.S, "tv", { get() { return this._tv; }, set(t) { this._tv = t; this.o = O(t); this.at = null; } });
    await loadMedia(mediaIds(edit));
    await Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 4000))]); // local files; a slow one draws later
    if (data.audio) {
      try {
        const ac = ctx.getAudio(); await ac.resume();
        E.S.raw = await ac.decodeAudioData(await data.audio.arrayBuffer());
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
    window.__rec.editor = E.api;
  }
  async function close() {
    if (!E.S || E.S.rendering) return;
    pause();
    const had = !!E.S.rec.edit || saveTimer !== null;
    const ok = await flushSave();
    if (!E.S) return;
    for (const b of E.S.bmp.values()) b?.close?.();
    for (const v of E.S.videos.values()) v?.close?.();
    E.S = null;
    E.tray?.(null); E.menu?.(false); // session 5: the group tray and the ⋯ menu
    ui.root.hidden = true;
    document.body.classList.remove("editing");
    stage.place(null); stage.light(null);
    stage.background(BG);
    stage.frame(stage.framing);
    stage.vrm?.springBoneManager?.reset();
    ctx.onClose(had && ok !== false);
  }
  ui.close.onclick = close;
  ui.set.onclick = () => { if (E.S && !E.S.rendering) ctx.openSettings(); };
  // "⚙ הגדרות" changed: the body track of the whole take is computed again (a few ms).
  function bodyChanged() { if (E.S && !E.S.rendering) E.S.pose.setBody(ctx.bodySettings); }
  // "🎤 קול" changed: the take's sound is processed again (voice.js); playback goes on from the same point.
  async function voiceNow() {
    if (!E.S?.raw) return;
    const key = voiceKey(ctx.voiceSettings);
    if (key === E.S.voiceKey) return;
    const s0 = E.S, buf = await processVoice(E.S.raw, ctx.voiceSettings);
    if (E.S !== s0) return;
    E.S.buffer = buf; E.S.voiceKey = key;
    E.S.mixKey = null;
    remix();
  }
  // The sound played in the editor: the voice + the background videos' sound (layers.js mixAudio, as the render).
  // Mixed again only when the voice or the video segments change; playback goes on from the same point.
  // Since version 21 the mix is made on the output clock (the voice's kept parts where they play, silent in the holds,
  // the clips on the output clock: seq.js), so it is made again when the cuts, holds or the takes' order change too.
  function remix() {
    if (!E.S) return;
    const sr = E.S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000, Q = seqOf(E.S.edit, E.S.dur), view = outView(E.S.edit, E.S.dur);
    const key = soundKey(view) + "|" + E.S.voiceKey + "|" + sr + "|" + [...E.S.sounds.keys()].join(",") + "|" + JSON.stringify(Q.kept) + "|" + Q.outLen;
    if (key === E.S.mixKey) { recut(); return; } // the mix is the same; the music may have changed
    E.S.mixKey = key;
    const sounds = new Map([...E.S.sounds].filter(([, b]) => b && b.sampleRate === sr));
    E.S.mix = mixAudio({ voice: E.S.buffer, voiceStart: E.S.data.header.audio?.startMs ?? 0, edit: view, sounds, lengthMs: Q.outLen, sampleRate: sr, kept: Q.kept });
    E.S.outKey = null;
    recut();
  }
  // The output's sound: the mix, then the music under it, ducked while he talks (version 16, music.js).
  function recut() {
    if (!E.S) return;
    const m = E.S.edit.music, tr = m && E.S.track?.id === m.track ? E.S.track.buf : null;
    const fxs = sfxOut(E.S.edit, E.S.dur); // version 23: the sound effects on top (sfx.js, as the render)
    const key = JSON.stringify([E.S.mixKey, tr ? [m.track, m.vol, m.duck, m.from] : 0, fxs, [...E.S.sfxFiles.keys()]]);
    if (key === E.S.outKey) return;
    E.S.outKey = key;
    let out = E.S.mix;
    if (tr && (!out || out.sampleRate === tr.sampleRate))
      out = addMusic(out, tr, m, duckRanges(E.S.buffer, voiceStart(), E.S.edit), outLength(E.S.edit, E.S.dur));
    if (fxs.length) {
      const sr = out?.sampleRate || E.S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
      out = addSfx(out, fxs, new Map([...E.S.sfxFiles].map(([id, f]) => ["media:" + id, f.buf])), outLength(E.S.edit, E.S.dur), sr);
    }
    E.S.outMix = out;
    if (E.S.playing) { pause(); play(); }
  }
  // The decoded track of edit.music: a file of the user's ("media:<id>") or the studio's music library.
  function loadTrack() {
    if (!E.S) return Promise.resolve();
    const id = E.S.edit.music?.track || null;
    if (id === E.S.trackId) return E.S.trackJob;
    E.S.trackId = id; E.S.track = null;
    const s0 = E.S;
    return (E.S.trackJob = (async () => {
      let rec = null, buf = null;
      if (id) {
        try {
          rec = id.startsWith("media:") ? await ctx.media.get(id.slice(6)) : await ctx.tracks.get(id);
          if (rec?.blob) buf = await audioOf(rec.blob, E.S?.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000);
        } catch (e) { console.warn("music", id, e); }
      }
      if (E.S !== s0 || E.S.trackId !== id) return;
      E.S.track = id ? { id, buf, blob: buf ? rec.blob : null, title: rec?.title || rec?.name || id, credit: rec?.credit || "",
                       ms: buf ? Math.round(buf.duration * 1000) : 0 } : null;
      E.S.outKey = null; recut(); draw();
      if (E.S.sel === "music") sheet();
    })());
  }
  // The user's sound files used in edit.sfx (version 23), decoded at the mix's rate; each joins the sound when it is here.
  function loadSfxFiles() {
    if (!E.S) return;
    const s0 = E.S;
    for (const id of sfxMediaIds(E.S.edit)) {
      if (E.S.sfxFiles.has(id)) continue;
      E.S.sfxFiles.set(id, { blob: null, buf: null, ms: 0, loading: true });
      (async () => {
        const rec = await ctx.media.get(id).catch(() => null);
        const buf = rec?.blob ? await audioOf(rec.blob, E.S?.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000) : null;
        if (E.S !== s0) return;
        E.S.sfxFiles.set(id, { blob: buf ? rec.blob : null, buf, ms: buf ? Math.round(buf.duration * 1000) : 0 });
        E.S.outKey = null; recut(); draw();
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
    bump(E.S.edit);
    E.S.edit.updated = Date.now();
    const now = keyed(E.S.edit);
    if (snapshot) { E.S.undo.push(undoStep(snapshot, now)); if (E.S.undo.length > 50) E.S.undo.shift(); E.S.redo.length = 0; }
    E.S.kept = now;
    refix(); // the playhead stays on its moment (or in its hold); never inside a cut part
    E.S.pages = subPages(E.S.edit.subs, E.S.edit);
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
    if (!E.S || saveTimer === null) return Promise.resolve();
    clearTimeout(saveTimer); saveTimer = null;
    E.S.rec.edit = withGrads(structuredClone(E.S.edit));
    showSaved("saving");
    const s0 = E.S;
    return ctx.putTake(E.S.rec).then(() => { if (E.S === s0) showSaved("saved"); return true; })
      .catch((e) => { console.error(e); if (E.S === s0) showSaved("fail"); ctx.say("לא הצלחתי לשמור את הטיוטה (אין מקום בטלפון?).", true); return false; });
  }
  // The save state in the bar: new (nothing edited yet), dirty, saving, saved (with the time), fail.
  function showSaved(state) {
    const t = E.S?.rec.edit?.updated ? new Date(E.S.rec.edit.updated).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : "";
    const text = { new: "טיוטה חדשה", dirty: "• שומר…", saving: "• שומר…", saved: "✓ נשמר", fail: "⚠ לא נשמר" }[state];
    ui.saved.textContent = text;
    ui.saved.dataset.state = state;
    ui.saved.title = t ? `נשמר בטלפון ${t}` : "";
    if (window.__rec) window.__rec.draftState = state;
  }
  const snap = () => JSON.stringify(E.S.edit);
  // Undo (version 28): a step keeps only the top-level fields of the edit that the change touched, not a whole copy.
  // E.S.kept = the edit as of the last changed(): [[key, JSON]] in its key order. A step = {keys: the key order before,
  // put: {key: JSON before (null = absent)}}; when the snapshot taken before the change is not that state (something
  // changed the edit without changed()), the step is the whole snapshot string, as before.
  const keyed = (e) => Object.keys(e).map((k) => [k, JSON.stringify(e[k])]).filter(([, v]) => v !== undefined);
  const whole = (kv) => "{" + kv.map(([k, v]) => JSON.stringify(k) + ":" + v).join(",") + "}";
  function undoStep(before, now) {
    const was = E.S.kept;
    if (!was || whole(was) !== before) return before;
    const old = new Map(was), cur = new Map(now), put = {};
    for (const [k, v] of was) if (cur.get(k) !== v) put[k] = v;
    for (const [k] of now) if (!old.has(k)) put[k] = null;
    return { keys: was.map(([k]) => k), put };
  }
  function undoTo(step) {
    if (typeof step === "string") return JSON.parse(step);
    const e = {};
    for (const k of step.keys) e[k] = k in step.put ? JSON.parse(step.put[k]) : structuredClone(E.S.edit[k]);
    return e;
  }
  // A live change (a slider moving, typing, a drag on the preview) before changed() runs at its end.
  function dirty() { E.S.edit.updated = Date.now(); bump(E.S.edit); showSaved("dirty"); }
  // Version 28 (seq.js memo): anything the user does in the page may change the edit, so it moves the revision first.
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "input", "change", "click", "keydown", "wheel", "drop", "paste"]) {
    document.addEventListener(type, (e) => { if (E.S && (type !== "pointermove" || e.buttons)) bump(E.S.edit); }, true);
  }
  // Session 5: "↷" redo. An undo keeps the edit it left as a whole snapshot; a redo puts it back and keeps the edit
  // before it as an undo step (a whole snapshot too). A new change empties the redo list (changed()).
  function restore(edit) {
    E.S.edit = track(edit);
    if (E.S.sel && !find(E.S.sel)) select(null);
    changed(null);
    if (E.S.sel) sheet();
  }
  ui.undo.onclick = () => {
    if (!E.S?.undo.length) return;
    const now = snap();
    restore(undoTo(E.S.undo.pop()));
    E.S.redo.push(now); if (E.S.redo.length > 50) E.S.redo.shift();
    draw();
  };
  ui.redo.onclick = () => {
    if (!E.S?.redo.length) return;
    const now = snap();
    restore(JSON.parse(E.S.redo.pop()));
    E.S.undo.push(now); if (E.S.undo.length > 50) E.S.undo.shift();
    draw();
  };

  // ---- playback -----------------------------------------------------------------------------------------------
  // Output time <-> take time (version 13: the cut parts are left out of the output, edit.js).
  // Since version 21 the playhead is kept on the output clock (E.S.o; E.S.tv = the take time there, the held moment in a
  // hold; E.S.at = the hold it is in and how far, so an edit keeps it there): seq.js.
  const O = (t) => takeToOut(E.S.edit, t), T = (o) => outToTake(E.S.edit, o);
  const Q = () => seqOf(E.S.edit, E.S.dur);
  const outDur = () => Q().outLen;
  const span = (t, tEnd, free) => Q().spanOut(t, tEnd, free); // an item from take time t to tEnd on the output: [o0, o1]
  function setO(o) {
    const f = Q().at(Math.min(outDur(), Math.max(0, o)));
    E.S.o = f.o; E.S._tv = f.t; E.S.at = f.hold ? { hold: f.hold.id, hu: f.hu } : null;
  }
  function refix() {
    const h = E.S.at && Q().pieces.find((p) => p.kind === "hold" && p.hold.id === E.S.at.hold);
    if (h) setO(h.o0 + Math.min(E.S.at.hu, h.o1 - h.o0 - 1)); else setO(O(E.S.tv));
  }
  function play() {
    if (!E.S || E.S.playing) return;
    if (E.S.o >= outDur() - 10) seek(0);
    E.S.playing = true;
    ui.play.innerHTML = iconHtml("pause"); ui.play.ariaLabel = "עצור";
    const ac = ctx.getAudio(), now = performance.now(), out = E.S.o;
    E.S.p0 = { perf: now, out };
    if (E.S.outMix && ac) { // the output's sound (the mix on the take clock, the cuts taken out)
      const when = ac.currentTime + 0.06;
      const src = ac.createBufferSource();
      src.buffer = E.S.outMix;
      src.connect(ac.destination);
      src.start(when, Math.min(out / 1000, E.S.outMix.duration));
      E.S.src = src;
      E.S.p0 = { ac: when, out };
    }
  }
  function pause() {
    if (!E.S?.playing) return;
    E.S.playing = false;
    ui.play.innerHTML = iconHtml("play"); ui.play.ariaLabel = "נגן";
    try { E.S.src?.stop(); } catch { /* not started */ }
    E.S.src = null;
  }
  ui.play.onclick = () => (E.S?.playing ? pause() : play());
  function seek(t, jump = false) {
    setO(O(Math.min(E.S.dur, Math.max(0, t))));
    if (jump) stage.vrm.springBoneManager?.reset();
  }
  function seekOut(o, jump = false) {
    setO(o);
    if (jump) stage.vrm.springBoneManager?.reset();
  }

  // Called from the page loop before each render while the editor is open.
  function tick() {
    if (!E.S || E.S.rendering) { inFrame(null); return; }
    inFrame(E.S.edit); // until drawn(): the caches trust the edit's revision (seq.js memo)
    if (E.S.playing) { // on the output clock: the cut parts are skipped
      const ac = ctx.getAudio(), od = outDur();
      let o = E.S.p0.ac != null && ac ? E.S.p0.out + (ac.currentTime - (ac.outputLatency || 0) - E.S.p0.ac) * 1000
        : E.S.p0.out + (performance.now() - E.S.p0.perf);
      if (o >= od) { o = od; pause(); }
      const prevO = E.S.o;
      // over a join: a smooth one blends the pose (the hat goes on); the others start the hat at rest (version 19)
      const jo = o > prevO ? joinsOf(E.S.edit).at(prevO, o) : null;
      if (jo && jo.style !== "smooth") stage.vrm.springBoneManager?.reset();
      setO(o);
    }
    E.S.pose.atOut(E.S.o, joinsOf(E.S.edit));
    applyScene(stage, sceneOut(E.S.edit, E.S.o, stage));
    const needs = videoNeeds(outView(E.S.edit, E.S.dur), E.S.o);
    releaseIdle(E.S.videos, needs);
    for (const n of needs) sourceFor(E.S.videos, n)?.want(n.ms); // the preview: the latest frame wins
    place();
  }

  Object.assign(E, { open, close, bodyChanged, voiceNow, remix, recut, loadTrack, loadSfxFiles, remixSoon, voiceChanged, changed, flushSave, showSaved, snap, keyed, whole, undoStep, undoTo, dirty, O, T, Q, outDur, span, setO, refix, play, pause, seek, seekOut, tick });
}
