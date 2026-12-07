// The editor (editor.js), the preview: drawn() after each stage render, drag and pinch on the stage.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { outView, inFrame } from "../seq.js";
import { composite, hitImage, hitVideo, layoutOf, CORNER } from "../layers.js";
import { $ } from "./util.js";

export function install(E) {
  const { stage, ui } = E;
  const changed = (...a) => E.changed(...a);
  const curSeg = (...a) => E.curSeg(...a);
  const dirty = (...a) => E.dirty(...a);
  const find = (...a) => E.find(...a);
  const kindOf = (...a) => E.kindOf(...a);
  const onTop = (...a) => E.onTop(...a);
  const pause = (...a) => E.pause(...a);
  const pendingShown = (...a) => E.pendingShown(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);

  // The preview: background, images behind, Eliran, images in front (layers.js), drawn after every stage render.
  let g2 = null;
  function drawn() {
    try { drawFrame(); } finally { inFrame(null); }
  }
  function drawFrame() {
    if (!E.S || E.S.rendering) return;
    g2 ??= ui.comp.getContext("2d", { alpha: false });
    const sel = E.S.sel && (onTop(E.S.sel) || kindOf(E.S.sel) === "bg") ? E.S.sel : null;
    composite(g2, ui.comp.width, ui.comp.height, outView(E.S.edit, E.S.dur), E.S.o, stage.renderer.domElement, E.S.bmp, { sel, pages: E.S.pages, subT: E.S.tv }, E.S.videos);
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
  const pts = new Map(), surface = ui.comp.closest(".stage"); // the stage, not its .frame (version 29)
  let gest = null;
  surface.addEventListener("pointerdown", (e) => {
    if (!E.S || E.S.rendering) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    surface.setPointerCapture(e.pointerId);
    if (pts.size === 1) {
      const r = ui.comp.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      // an image first, then the corner video (version 8); else the selected one of them goes on moving
      const view = outView(E.S.edit, E.S.dur), hit = hitImage(view, E.S.o, fx, fy, E.S.bmp, E.S.videos), hitM = hit?.src || hit;
      const hitV = !hitM && hitVideo(view, E.S.o, fx, fy, E.S.videos);
      const selM = E.S.edit.media.find((x) => x.id === E.S.sel) || E.S.edit.texts.find((x) => x.id === E.S.sel);
      const selV = !selM && E.S.sel && kindOf(E.S.sel) === "bg" && curSeg().id === E.S.sel && layoutOf(find(E.S.sel)) === "corner";
      let m = null, keys = null;
      if (hitM || (!hitV && selM)) { m = hitM || selM; keys = ["x", "y", m.text != null ? "size" : "w"]; }
      else if (hitV || selV) {
        m = find(hitV ? hitV.id : E.S.sel); keys = ["vx", "vy", "vw"];
        for (const k of keys) m[k] ??= CORNER[k];
      }
      if (!m) { gest = null; return; }
      pause();
      if (m.id !== E.S.sel) select(m.id);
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
    dirty();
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
      if (g.moved && E.S) { changed(g.before); if (E.S.sel === g.m.id) sheet(); }
    }
  };
  surface.addEventListener("pointerup", compUp);
  surface.addEventListener("pointercancel", compUp);

  Object.assign(E, { drawn, drawFrame, pts, surface, compUp });
}
