// The editor (editor.js), the preview: drawn() after each stage render, drag and pinch on the stage (images, the corner
// video, and since version 33 Eliran himself when one of his keys is selected: move, corners = size, circle = tilt).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { outView, inFrame } from "../seq.js";
import { composite, hitImage, hitVideo, layoutOf, CORNER } from "../layers.js";
import { $ } from "./util.js";
import { ELI_LIMITS } from "../edit.js";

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
    if (eliSel() && !E.S.playing) drawEliBox(g2, ui.comp.width, ui.comp.height);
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
  // ---- Eliran's box (version 33) -----------------------------------------------------------------------------------
  // The selected Eliran key (or the start) -> its box on the frame as fractions {cx, cy (the pivot = the middle of the shot,
  // at the frame's middle moved by x / y; the tilt turns around it, edit.js sceneOut), oy (the box's middle below the
  // pivot), w, h, rot (deg)}; the model's size from the stage's measure (avatar.js size).
  const TAN = Math.tan(14 * Math.PI / 180);
  const eliSel = () => (E.S?.sel && kindOf(E.S.sel) === "eliran" ? find(E.S.sel) : null);
  function eliBox(k) {
    const sh = stage.shots?.[k.shot] || stage.shots?.body, sz = stage.size;
    if (!sh || !sz) return null;
    const hw = 2 * (sh.dist / Math.max(0.2, k.size ?? 1)) * TAN; // the frame's height in metres at him
    const h = (sz.h / hw), w = sz.w / (hw * 9 / 16), mid = sz.bottom + sz.h / 2;
    return { cx: 0.5 + (k.x || 0), cy: 0.5 - (k.y || 0), oy: -(mid - sh.y) / hw, w: Math.min(w, 1.4), h: Math.min(h, 1.4), rot: k.rot || 0 };
  }
  const ROT_GAP = 0.07; // the tilt circle above the box, as a fraction of the frame's width
  function drawEliBox(g, W, H) {
    const b = eliBox(eliSel()); if (!b) return;
    const a = (-b.rot * Math.PI) / 180, bw = b.w * W, bh = b.h * H, hs = W * 0.022;
    g.save();
    g.translate(b.cx * W, b.cy * H); g.rotate(a); g.translate(0, b.oy * H);
    g.strokeStyle = "#C77DFF"; g.lineWidth = Math.max(2, W * 0.004); g.setLineDash([W * 0.015, W * 0.01]);
    g.strokeRect(-bw / 2, -bh / 2, bw, bh);
    g.setLineDash([]); g.fillStyle = "#FFF6EE";
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.fillRect(x * bw / 2 - hs / 2, y * bh / 2 - hs / 2, hs, hs); g.strokeRect(x * bw / 2 - hs / 2, y * bh / 2 - hs / 2, hs, hs); }
    const ry = Math.max(-bh / 2 - ROT_GAP * W, -(b.cy + b.oy) * H + hs); // kept inside the frame when he is big
    g.beginPath(); g.moveTo(0, -bh / 2); g.lineTo(0, ry); g.stroke();
    g.beginPath(); g.arc(0, ry, hs * 0.75, 0, Math.PI * 2); g.fill(); g.stroke();
    g.restore();
  }
  // Where a pointer at frame fractions (fx, fy) is on the box: "rot" | "size" | "move" | null.
  function eliHit(b, fx, fy, W, H) {
    const a = (b.rot * Math.PI) / 180, px = (fx - b.cx) * W, py = (fy - b.cy) * H;
    const lx = px * Math.cos(a) - py * Math.sin(a), ly = px * Math.sin(a) + py * Math.cos(a) - b.oy * H; // unrotated, in px
    const bw = b.w * W, bh = b.h * H, near = W * 0.06;
    const ry = Math.max(-bh / 2 - ROT_GAP * W, -(b.cy + b.oy) * H + W * 0.022);
    if (Math.hypot(lx, ly - ry) < near) return "rot";
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (Math.hypot(lx - x * bw / 2, ly - y * bh / 2) < near) return "size";
    return Math.abs(lx) <= bw / 2 && Math.abs(ly) <= bh / 2 ? "move" : null;
  }
  const L = ELI_LIMITS, clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v)), r3 = (v) => Math.round(v * 1000) / 1000;
  let eg = null; // an Eliran gesture: {k, mode, before, x0, y0, k0: {x, y, size, rot}, d0, a0}
  const angle = (r, x, y, b) => Math.atan2(-(y - (r.top + b.cy * r.height)), x - (r.left + b.cx * r.width)) * 180 / Math.PI;
  function eliDown(e) {
    const k = eliSel(); if (!k) return false;
    const r = ui.comp.getBoundingClientRect(), b = eliBox(k); if (!b) return false;
    if (pts.size === 2 && eg) {
      const [p, q] = [...pts.values()];
      Object.assign(eg, { mode: "pinch", k0: { ...eg.k0, size: k.size ?? 1, rot: k.rot || 0 }, d0: Math.hypot(p.x - q.x, p.y - q.y),
                          a0: Math.atan2(-(q.y - p.y), q.x - p.x) * 180 / Math.PI });
      return true;
    }
    const mode = eliHit(b, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width, r.height);
    if (!mode) return false;
    pause();
    eg = { k, mode, before: snap(), x0: e.clientX, y0: e.clientY, moved: false,
           k0: { x: k.x || 0, y: k.y || 0, size: k.size ?? 1, rot: k.rot || 0 }, d0: 0, a0: 0, b };
    if (mode === "size") eg.d0 = Math.hypot(e.clientX - (r.left + b.cx * r.width), e.clientY - (r.top + b.cy * r.height));
    if (mode === "rot") eg.a0 = angle(r, e.clientX, e.clientY, b);
    return true;
  }
  function eliMove(e) {
    const k = eg.k, r = ui.comp.getBoundingClientRect(), b = eg.b;
    if (pts.size >= 2 && eg.mode === "pinch") {
      const [p, q] = [...pts.values()], d = Math.hypot(p.x - q.x, p.y - q.y), a = Math.atan2(-(q.y - p.y), q.x - p.x) * 180 / Math.PI;
      if (eg.d0 > 0) k.size = r3(clamp(eg.k0.size * d / eg.d0, [0.5, 3]));
      k.rot = Math.round(clamp(eg.k0.rot + (a - eg.a0), L.rot));
    } else if (pts.size === 1) {
      const dx = e.clientX - eg.x0, dy = e.clientY - eg.y0;
      if (!eg.moved && Math.hypot(dx, dy) < 6) return;
      if (eg.mode === "move") { k.x = r3(clamp(eg.k0.x + dx / r.width, [-0.7, 0.7])); k.y = r3(clamp(eg.k0.y - dy / r.height, [-0.7, 0.7])); }
      else if (eg.mode === "size" && eg.d0 > 0) {
        const d = Math.hypot(e.clientX - (r.left + b.cx * r.width), e.clientY - (r.top + b.cy * r.height));
        k.size = r3(clamp(eg.k0.size * d / eg.d0, [0.5, 3]));
      } else if (eg.mode === "rot") {
        let da = angle(r, e.clientX, e.clientY, b) - eg.a0;
        da = ((da + 540) % 360) - 180;
        k.rot = Math.round(clamp(eg.k0.rot + da, L.rot));
      }
    }
    eg.moved = true;
    dirty();
  }

  // On the preview: tap an image to select it, drag it to move, pinch to resize (the selected image). The gestures
  // are on the whole stage area, so a pinch works when a finger lands beside the (small) preview.
  const pts = new Map(), surface = ui.comp.closest(".stage"); // the stage, not its .frame (version 29)
  let gest = null;
  surface.addEventListener("pointerdown", (e) => {
    if (!E.S || E.S.rendering) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    surface.setPointerCapture(e.pointerId);
    if ((pts.size === 1 || eg) && eliDown(e)) { gest = null; return; } // an Eliran key is selected and the finger is on him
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
    if (eg && pts.has(e.pointerId)) { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); eliMove(e); return; }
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
    if (eg) {
      if (pts.size === 1) { const [p] = [...pts.values()]; Object.assign(eg, { mode: "move", x0: p.x, y0: p.y, k0: { x: eg.k.x || 0, y: eg.k.y || 0, size: eg.k.size ?? 1, rot: eg.k.rot || 0 } }); return; }
      if (pts.size === 0) { const g = eg; eg = null; if (g.moved && E.S) { changed(g.before); sheet(); } }
      return;
    }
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

  Object.assign(E, { drawn, drawFrame, pts, surface, compUp, eliBox });
}
