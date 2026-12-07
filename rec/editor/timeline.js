// The editor (editor.js), the strips: place(), draw(), zoom, dragging blocks and edges.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { COLORS, EFFECTS, DIRS, SHOTS, pendingClips } from "../edit.js";
import { track, bump } from "../seq.js";
import { joinsOf } from "../joins.js";
import { layoutOf, LAYOUTS } from "../layers.js";
import { TEXT_STYLES } from "../text.js";
import { CATS, gradOf } from "../look.js";
import { SOUNDS, loadSounds, soundName } from "../sfx.js";
import { $, fmtT, el, ROW, RULER, ROW_H, secs, light } from "./util.js";

export function install(E) {
  const { ui } = E;
  const O = (...a) => E.O(...a);
  const Q = (...a) => E.Q(...a);
  const T = (...a) => E.T(...a);
  const changed = (...a) => E.changed(...a);
  const find = (...a) => E.find(...a);
  const kindOf = (...a) => E.kindOf(...a);
  const movable = (...a) => E.movable(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const play = (...a) => E.play(...a);
  const reorder = (...a) => E.reorder(...a);
  const resize = (...a) => E.resize(...a);
  const seekOut = (...a) => E.seekOut(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const sizeRef = (...a) => E.sizeRef(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const tick = (...a) => E.tick(...a);

  // ---- the strips ---------------------------------------------------------------------------------------------
  // #ed-content is anchored with its right edge at the middle (the playhead) and moved right by tv*k: the item at t
  // sits t*k from the content's right edge, so the time under the playhead is always tv.
  function place() {
    const o = E.S.o, k = E.S.k;
    ui.content.style.transform = `translateX(${o * k}px)`;
    ui.time.textContent = `${fmtT(o)} / ${fmtT(outDur())}`;
    if (E.S.rangeEl && E.S.cutA != null) { // the part being marked for "🗑 מחק": from the start mark to the playhead
      const a = O(E.S.cutA), lo = Math.min(a, o), hi = Math.max(a, o);
      E.S.rangeEl.style.right = `${lo * k}px`; E.S.rangeEl.style.width = `${Math.max(2, (hi - lo) * k)}px`;
    }
  }
  const isCustom = (k) => Math.abs((k.zoom ?? 1) - 1) > 0.01 || Math.abs(k.panX || 0) > 0.005 || Math.abs(k.panY || 0) > 0.005;
  const camName = (k) => (isCustom(k) ? "מותאם" : SHOTS[k.shot] || "מלא");
  // Pending clips (approved: false) by media id: the slots that show them.
  const pendingIds = () => new Set(pendingClips(E.S.edit).map((c) => (c.start ? E.S.edit.bg0vid || E.S.edit.bg0img : c.item.vid || c.item.img)).filter(Boolean));
  function draw() {
    if (!E.S) return;
    bump(E.S.edit);
    const { k, dur, edit } = E.S, c = ui.content, od = outDur(), pend = pendingIds();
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
      const it = el("div", "it" + (E.S.sel === id ? " sel" : "") + (b - a < 1 && tEnd > t ? " gone" : ""), label);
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
      const id = "take:" + sec.from, it = el("div", "it take" + (sec.n % 2 ? "" : " alt") + (E.S.sel === id ? " sel" : ""),
        `🎬 ${sec.n} · ${secs(sec.o1 - sec.o0)}″`);
      it.dataset.id = id;
      it.style.right = `${sec.o0 * k}px`; it.style.width = `${Math.max(18, (sec.o1 - sec.o0) * k)}px`;
      if (E.S.sel === id) handles(it);
      rows[ROW.takes].append(it);
      for (const p of sec.pieces) {
        if (p.kind !== "hold") continue;
        const hid = "hold:" + p.hold.id, h = el("div", "it hold" + (E.S.sel === hid ? " sel" : ""), "⏸");
        h.dataset.id = hid;
        h.style.right = `${p.o0 * k}px`; h.style.width = `${Math.max(12, (p.o1 - p.o0) * k)}px`;
        if (E.S.sel === hid) handles(h, false);
        rows[ROW.takes].append(h);
      }
    });
    const withThumb = (it, img) => {
      const u = img && E.S.thumbs.get(img);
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
      const name = b.vid ? (E.S.videos.get(b.vid) ? "🎬 " + LAYOUTS[layoutOf(b)] + (b.vto != null ? " ✂" : "") : "⚠ וידאו חסר") : b.img ? "🖼 תמונה"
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
      if (m.vid ? !E.S.videos.get(m.vid) : !E.S.bmp.get(m.img)) it.textContent = "⚠ חסרה";
      pendMark(it, m.vid || m.img);
    }
    // texts: the first line, on the text's own color (the box color for box / highlight)
    for (const x of edit.texts) {
      const c = x.color || TEXT_STYLES[x.style]?.color || "#FFF6EE";
      item(ROW.text, x.id, x.t, x.t + x.dur, "T " + (String(x.text || "").split("\n")[0] || "…"), c, light(c) ? "#16101C" : "#FFF6EE");
    }
    const selEl = E.S.sel && ["effects", "media", "text"].includes(kindOf(E.S.sel)) ? c.querySelector(`.it[data-id="${CSS.escape(E.S.sel)}"]`) : null;
    if (selEl) handles(selEl);
    // subtitles (version 13): one block per page of words
    for (const pg of E.S.pages) item(ROW.subs, "sub:" + pg.i, pg.from, pg.show, pg.words.map((w) => w.w).join(" "), "#FFF6EE", "#16101C");
    // markers (version 13): a point with its note
    for (const m of edit.markers) item(ROW.markers, m.id, m.t, m.t, "📍 " + (String(m.note || "").split("\n")[0] || "…"), "#FFD23F", "#16101C", 64);
    // the sound effects (version 23): a block as long as the sound
    if (hasSfx) {
      const mine = loadSounds();
      // a block ends where the next sound starts, so sounds close together stay apart (each its start and name)
      const list = [...edit.sfx].sort((p, q) => p.t - q.t);
      list.forEach((x, i) => {
        const f = String(x.snd).startsWith("media:") ? E.S.sfxFiles.get(x.snd.slice(6)) : null;
        const ms = SOUNDS[x.snd]?.ms || f?.ms || 800, gone = !SOUNDS[x.snd] && (!f || (!f.loading && !f.buf));
        const end = Math.min(x.t + ms, list[i + 1] && list[i + 1].t > x.t ? list[i + 1].t : Infinity);
        item(ROW.sfx, x.id, x.t, end, (gone ? "⚠ " : "🔊 ") + soundName(x.snd, mine), "#6C85FF", "#FFFFFF", list[i + 1] ? 16 : 34);
      });
    }
    // the music (version 16): one block under the whole video
    if (edit.music) {
      const tr = E.S.track?.id === edit.music.track ? E.S.track : null;
      item(ROW.music, "music", 0, dur, "🎵 " + (tr ? (tr.buf ? tr.title : "⚠ המוזיקה חסרה") : "טוען…"), "#A6E35A", "#16101C");
    }
    // the cuts: a ✂ on the ruler where the output jumps over a cut part (tap = its panel, "↺ החזר")
    for (const cut of edit.cuts) {
      if (cut.from >= dur) continue;
      const m = el("div", "it cutmark" + (E.S.sel === cut.id ? " sel" : ""), "✂");
      m.dataset.id = cut.id;
      m.style.right = `${O(cut.from) * k - 11}px`;
      c.append(m);
    }
    // version 19: 🎬 a take thrown away while recording ("↺ שוב"; faded when it was brought back), ⏸ a pause point
    for (const d of edit.drops || []) {
      if (d.from >= dur) continue;
      const m = el("div", "it cutmark dropmark" + (d.on === false ? " off" : "") + (E.S.sel === d.id ? " sel" : ""), "🎬");
      m.dataset.id = d.id;
      m.style.right = `${O(d.from) * k - 11}px`;
      c.append(m);
    }
    for (const j of joinsOf(edit).list) {
      if (j.kind !== "pause") continue;
      const p = j.owners.find((x) => x.t != null), id = "join:" + p.id;
      const m = el("div", "it cutmark joinmark" + (E.S.sel === id ? " sel" : ""), "⏸");
      m.dataset.id = id;
      m.style.right = `${j.o * k - 11}px`;
      c.append(m);
    }
    E.S.rangeEl = null;
    if (E.S.cutA != null) { E.S.rangeEl = el("div", "ed-range"); c.append(E.S.rangeEl); }
    // "⏳ N קליפים ממתינים לאישור": tap = the first one
    ui.pending.hidden = !pend.size;
    ui.pending.textContent = `⏳ ${pend.size === 1 ? "קליפ אחד ממתין" : `${pend.size} קליפים ממתינים`} לאישור שלך · לחיצה = לבדוק`;
    place();
    ui.undo.disabled = !E.S.undo.length;
  }
  ui.zin.onclick = () => { if (E.S) { E.S.k = Math.min(0.3, E.S.k * 1.5); draw(); } };
  ui.zout.onclick = () => { if (E.S) { E.S.k = Math.max(0.006, E.S.k / 1.5); draw(); } };

  // drag = scrub (or move the selected block); a tap selects the block under the finger. Version 21: the edges of the
  // selected block (.hdl) make it shorter / longer; a selected take is dragged to another place in the order.
  let drag = null;
  ui.tl.addEventListener("pointerdown", (e) => {
    if (!E.S || E.S.rendering) return;
    const id = e.target.closest?.(".it")?.dataset.id ?? null, edge = e.target.closest?.(".hdl")?.dataset.edge || null;
    const sized = edge && id === E.S.sel ? id : null, take = !sized && id === E.S.sel && kindOf(id) === "take" ? id : null;
    const moving = !sized && !take && id && id === E.S.sel && movable(id) ? find(id) : null;
    drag = { x0: e.clientX, o0: E.S.o, id, moving, sized, edge, take, ot0: moving ? span(moving.t, moving.t)[0] : 0, moved: false,
             before: moving || sized || take ? snap() : null };
    if (sized) drag.ref = sizeRef(id);
    ui.tl.setPointerCapture(e.pointerId);
    if (E.S.playing && !moving && !sized && !take) pause();
  });
  ui.tl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true;
    const dO = -dx / E.S.k; // later on the output (time runs right to left)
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

  Object.assign(E, { place, isCustom, camName, pendingIds, draw, up });
}
