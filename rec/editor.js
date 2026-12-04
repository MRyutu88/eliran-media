// The editor on a take (docs/rec/editor.md, "Layout and timeline"): Eliran on top, strips below like CapCut (the layout
// the user picked, 25.11). Time runs right to left (Hebrew), the playhead stays in the middle and the strips move under
// it: drag to scrub, tap a block to edit it below the strips, drag a selected block to move it. The edit (edit.js) is
// saved with the take on every change; "רנדר" makes the video offline (editor_render.js, render.js).
// Each strip is a module (strip_*.js, the contract below): its blocks, its "+" button, what it adds and its panel. A new
// kind of item = a new strip module in STRIPS; this file only does the timeline, selection, undo, playback, the preview.
// Text in Hebrew; values from the take are set with textContent.
import { readTake, PoseTrack } from "./take.js";
import { FaceRig } from "./mapping.js";
import { BG } from "./tokens.js";
import { newEdit, checkEdit, sceneAt, applyScene } from "./edit.js";
import { BodyRig } from "./body.js";
import { processVoice, voiceKey } from "./voice.js";
import { composite, mediaIds, hitImage, hitVideo, segAt, videoNeeds, mixAudio, soundKey, layoutOf, CORNER } from "./layers.js";
import { loadFonts } from "./text.js";
import { $, el, fmtT } from "./ui.js";
import { createMediaKit } from "./editor_media.js";
import { createRenderSheet } from "./editor_render.js";
import camera from "./strip_camera.js";
import effects from "./strip_effects.js";
import bg from "./strip_bg.js";
import images from "./strip_images.js";
import text from "./strip_text.js";

// The strips, top to bottom. A strip module:
//   key, name (the label beside the row), add: {id, text} (its "+" button), list(edit) -> its items (each {id, t, ...}),
//   start?: the id of a fixed first item (not moved or deleted) and find?(edit) -> that item,
//   canvas?: drawn on the preview (selected = outlined; tapped / dragged there), showAt?(item) -> t where it is whole,
//   blocks(E) -> [{id, t, w (ms), label, bg, fg?, thumb? (a media id)}], onAdd(E) (may be async),
//   panel(E, item, fixed) -> {title, fields: [elements]}.
const STRIPS = [camera, effects, bg, images, text];
const RULER = 18, ROW_H = 34;

// ctx: {stage, getAudio() -> AudioContext, putTake(rec), storeTake(rec), openResult(rec), say(text, bad),
//       media: {put(rec), get(id)} (the picked images, app.js "media:<id>"),
//       bodySettings (body.js, the current "⚙ הגדרות"), voiceSettings (voice.js), openSettings(), onClose(saved)}
// Draft: the edit is the take's draft. It is saved on every change (400 ms later) and the bar says so ("✓ נשמר");
// "שמור וסגור" saves at once and leaves; the takes list shows it under "טיוטות" until it is rendered.
export function createEditor(ctx) {
  const { stage } = ctx;
  const ui = {
    root: $("editor"), title: $("ed-title"), play: $("ed-play"), time: $("ed-time"), undo: $("ed-undo"),
    zin: $("ed-zin"), zout: $("ed-zout"), set: $("ed-set"), tl: $("ed-tl"), content: $("ed-content"), add: $("ed-add"),
    pick: $("ed-pick"), pickVid: $("ed-pick-vid"), comp: $("ed-comp"),
    sheet: $("ed-sheet"), shTitle: $("ed-sh-title"), shBody: $("ed-sh-body"), shHere: $("ed-sh-here"),
    shDel: $("ed-sh-del"), shOk: $("ed-sh-ok"), close: $("ed-close"), saved: $("ed-saved"),
  };
  let S = null; // the open editor: {rec, data, pose, edit, dur, tv, k, playing, sel, ...}

  // The services the strip modules and the media / render parts use (E.S is the open editor, or null).
  const E = {
    get S() { return S; }, ctx, stage, ui, el, fmtT,
    snap: () => snap(), changed: (b) => changed(b), sheet: () => sheet(), select: (id) => select(id), seek: (t, j) => seek(t, j),
    pause: () => pause(), play: () => play(), draw: () => draw(), remix: () => remix(), showSaved: (s) => showSaved(s),
    flushSave: () => flushSave(), chips: (...a) => chips(...a), slider: (...a) => slider(...a), swatches: (...a) => swatches(...a),
  };
  E.media = createMediaKit(E);
  createRenderSheet(E);

  // the strip rows' names and "+" buttons, from STRIPS (the pick inputs stay in the HTML)
  const names = el("div", "ed-names");
  names.append(...STRIPS.map((s) => el("span", "", s.name)));
  ui.content.after(names);
  ui.tl.style.height = `${RULER + STRIPS.length * ROW_H + 2}px`;
  ui.add.prepend(...STRIPS.map((s) => {
    const b = el("button", "", s.add.text);
    b.id = s.add.id;
    b.onclick = () => { if (S && !S.rendering) s.onAdd(E); };
    return b;
  }));

  // ---- open / close -----------------------------------------------------------------------------------------
  async function open(rec) {
    if (!stage.vrm) return;
    ctx.say("פותח את העורך…");
    let data;
    try { data = await readTake(rec.perf); } catch (e) { console.error(e); ctx.say("קובץ הביצוע לא נקרא.", true); return; }
    let edit;
    try { edit = checkEdit(rec.edit) ? structuredClone(rec.edit) : newEdit(data); }
    catch { ctx.say("העריכה נשמרה בגרסה חדשה יותר של הדף. לרענן את הדף.", true); return; }
    const rig = new FaceRig(stage.vrm);
    const body = new BodyRig(stage.vrm, stage, ctx.bodySettings);
    S = { rec, data, edit, pose: new PoseTrack(data, rig, body), dur: data.header.durationMs, tv: 0, k: 0.06,
          playing: false, sel: null, undo: [], buffer: null, raw: null, voiceKey: null, src: null, rendering: false,
          bmp: new Map(), thumbs: new Map(), videos: new Map(), sounds: new Map(), mix: null, mixKey: null, notes: new Map() };
    await E.media.load(mediaIds(edit));
    await Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 4000))]); // local files; a slow one draws later
    if (data.audio) {
      try {
        const ac = ctx.getAudio(); await ac.resume();
        S.raw = await ac.decodeAudioData(await data.audio.arrayBuffer());
        await voiceNow();
      } catch (e) { console.warn("editor audio", e); }
    }
    remix();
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
  function remix() {
    if (!S) return;
    const sr = S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
    const key = soundKey(S.edit) + "|" + S.voiceKey + "|" + sr + "|" + [...S.sounds.keys()].join(",");
    if (key === S.mixKey) return;
    S.mixKey = key;
    const sounds = new Map([...S.sounds].filter(([, b]) => b && b.sampleRate === sr));
    S.mix = mixAudio({ voice: S.buffer, voiceStart: S.data.header.audio?.startMs ?? 0, edit: S.edit, sounds, lengthMs: S.dur, sampleRate: sr });
    if (S.playing) { pause(); play(); }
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
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 400);
    showSaved("dirty");
    remixSoon();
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
  function play() {
    if (!S || S.playing) return;
    if (S.tv >= S.dur - 10) seek(0);
    S.playing = true;
    ui.play.textContent = "❚❚";
    const ac = ctx.getAudio(), now = performance.now();
    S.p0 = { perf: now, tv: S.tv };
    if (S.mix && ac) { // the mix is on the take clock (layers.js mixAudio)
      const when = ac.currentTime + 0.06, off = S.tv / 1000;
      const src = ac.createBufferSource();
      src.buffer = S.mix;
      src.connect(ac.destination);
      src.start(when, Math.min(off, S.mix.duration));
      S.src = src;
      S.p0 = { ac: when, tv: S.tv };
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
    S.tv = Math.min(S.dur, Math.max(0, t));
    if (jump) stage.vrm.springBoneManager?.reset();
  }

  // Called from the page loop before each render while the editor is open.
  function tick() {
    if (!S || S.rendering) return;
    if (S.playing) {
      const ac = ctx.getAudio();
      if (S.p0.ac != null && ac) S.tv = S.p0.tv + (ac.currentTime - (ac.outputLatency || 0) - S.p0.ac) * 1000;
      else S.tv = S.p0.tv + (performance.now() - S.p0.perf);
      if (S.tv >= S.dur) { S.tv = S.dur; pause(); }
    }
    S.pose.at(S.tv);
    applyScene(stage, sceneAt(S.edit, S.tv, stage));
    for (const n of videoNeeds(S.edit, S.tv)) S.videos.get(n.vid)?.want(n.ms); // the preview: the latest frame wins
    place();
  }

  // ---- the strips ---------------------------------------------------------------------------------------------
  // #ed-content is anchored with its right edge at the middle (the playhead) and moved right by tv*k: the item at t
  // sits t*k from the content's right edge, so the time under the playhead is always tv.
  function place() {
    ui.content.style.transform = `translateX(${S.tv * S.k}px)`;
    ui.time.textContent = `${fmtT(S.tv)} / ${fmtT(S.dur)}`;
  }
  function draw() {
    if (!S) return;
    const { k, dur } = S, c = ui.content;
    c.replaceChildren();
    c.style.width = `${dur * k}px`;
    // ruler
    const ruler = el("div", "ed-ruler"); c.append(ruler);
    const step = k > 0.09 ? 500 : k > 0.03 ? 1000 : k > 0.012 ? 5000 : 10000;
    for (let t = 0; t <= dur; t += step) {
      const tick = el("span", (t / 1000) % 1 === 0 ? "" : "half", (t / 1000) % 1 === 0 ? fmtT(t).replace(/\.0$/, "") : "");
      tick.style.right = `${t * k}px`;
      ruler.append(tick);
    }
    STRIPS.forEach((strip, i) => {
      const row = el("div", "ed-row"); row.style.top = `${RULER + i * ROW_H}px`; c.append(row);
      for (const b of strip.blocks(E)) {
        const it = el("div", "it" + (S.sel === b.id ? " sel" : ""), b.label);
        it.dataset.id = b.id;
        it.style.right = `${b.t * k}px`;
        it.style.width = `${Math.max(18, b.w * k)}px`;
        it.style.background = b.bg;
        if (b.fg) it.style.color = b.fg;
        const u = b.thumb && S.thumbs.get(b.thumb);
        if (u) { it.style.backgroundImage = `url(${u})`; it.classList.add("img"); }
        row.append(it);
      }
    });
    place();
    ui.undo.disabled = !S.undo.length;
  }
  ui.zin.onclick = () => { if (S) { S.k = Math.min(0.3, S.k * 1.5); draw(); } };
  ui.zout.onclick = () => { if (S) { S.k = Math.max(0.006, S.k / 1.5); draw(); } };

  // drag = scrub (or move the selected block); a tap selects the block under the finger
  let drag = null;
  ui.tl.addEventListener("pointerdown", (e) => {
    if (!S || S.rendering) return;
    const id = e.target.closest?.(".it")?.dataset.id ?? null;
    const moving = id && id === S.sel && !isStart(id) ? find(id) : null;
    drag = { x0: e.clientX, tv0: S.tv, id, moving, t0: moving?.t, moved: false, before: moving ? snap() : null };
    ui.tl.setPointerCapture(e.pointerId);
    if (S.playing && !moving) pause();
  });
  ui.tl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true;
    if (drag.moving) {
      drag.moving.t = Math.round(Math.min(S.dur, Math.max(0, drag.t0 - dx / S.k)));
      draw();
    } else seek(drag.tv0 + dx / S.k);
  });
  const up = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moving && d.moved) { changed(d.before); sheet(); return; }
    if (!d.moved) select(d.id);
  };
  ui.tl.addEventListener("pointerup", up);
  ui.tl.addEventListener("pointercancel", up);

  // ---- items ---------------------------------------------------------------------------------------------------
  const isStart = (id) => STRIPS.some((s) => s.start === id);
  const stripOf = (id) => id && STRIPS.find((s) => s.start === id || s.list(S.edit).some((x) => x.id === id));
  function find(id) {
    const s = stripOf(id);
    if (!s) return null;
    return s.start === id ? s.find(S.edit) : s.list(S.edit).find((x) => x.id === id);
  }
  function select(id) {
    if (S) S.sel = id;
    const s = id && S && stripOf(id), m = s?.showAt && find(id);
    if (m && !S.playing && (S.tv < s.showAt(m) || S.tv > m.t + m.dur - 260)) seek(Math.min(s.showAt(m), m.t + m.dur), true);
    ui.sheet.hidden = !id;
    ui.add.hidden = !!id;
    if (id) sheet();
    draw();
  }
  ui.shOk.onclick = () => select(null);
  ui.shDel.onclick = () => {
    const id = S.sel, s = stripOf(id); if (!s || isStart(id)) return;
    const before = snap(), list = s.list(S.edit);
    list.splice(list.findIndex((x) => x.id === id), 1);
    S.sel = null; changed(before); select(null);
  };
  ui.shHere.onclick = () => {
    const it = find(S.sel); if (!it || isStart(S.sel)) return;
    const before = snap(); it.t = Math.round(S.tv); changed(before); sheet();
  };

  // The panel under the strips for the selected block, from its strip; the field builders below are for the strips.
  function sheet() {
    const id = S.sel, s = stripOf(id), it = s && find(id);
    if (!it) { select(null); return; }
    const fixed = isStart(id), { title, fields } = s.panel(E, it, fixed);
    ui.shDel.hidden = ui.shHere.hidden = fixed;
    ui.shTitle.textContent = `${title} · ${fixed ? "בפתיחה" : fmtT(it.t)}`;
    ui.shBody.replaceChildren(...fields);
  }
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
  // A row of color swatches ([{color, name}]); current is compared without case.
  function swatches(label, colors, current, set) {
    const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const c of colors) {
      const b = el("button", "sw");
      b.style.background = c.color;
      b.title = b.ariaLabel = c.name;
      b.setAttribute("aria-pressed", String(c.color.toLowerCase() === String(current).toLowerCase()));
      b.onclick = () => { const before = snap(); set(c.color); changed(before); sheet(); };
      row.append(b);
    }
    return wrap;
  }

  // The preview: background, images behind, Eliran, images in front (layers.js), drawn after every stage render.
  let g2 = null;
  function drawn() {
    if (!S || S.rendering) return;
    g2 ??= ui.comp.getContext("2d", { alpha: false });
    const sel = S.sel && stripOf(S.sel)?.canvas ? S.sel : null;
    composite(g2, ui.comp.width, ui.comp.height, S.edit, S.tv, stage.renderer.domElement, S.bmp, { sel }, S.videos);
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
      const hitM = hitImage(S.edit, S.tv, fx, fy, S.bmp), hitV = !hitM && hitVideo(S.edit, S.tv, fx, fy, S.videos);
      const selM = S.edit.media.find((x) => x.id === S.sel) || S.edit.texts.find((x) => x.id === S.sel);
      const selV = !selM && S.sel && stripOf(S.sel) === bg && segAt(S.edit, S.tv).cur.id === S.sel && layoutOf(find(S.sel)) === "corner";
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

  const api = { open, close, tick, drawn, bodyChanged, voiceChanged, flushSave, get active() { return !!S; }, get rendering() { return !!S?.rendering; }, get state() { return S; } };
  return api;
}
