// Effects drawn in 2D on the editor's frames and in the render (version 22, docs/phone_recording.md, "Effects"):
// the whole-screen effects of the effects strip (shake, flash, speed lines, glitch, impact frame), the motion of an
// image or text while it is on screen (float, swing, pulse), the particle bursts when one enters or leaves, and the
// live background of a background segment (bokeh, sparkles, grain, paper, moving dots or checks).
// Every function here is a pure function of the time (no state that builds up), with its randomness fixed by an id
// (look.js seedOf), so scrubbing back and forth, the preview and the frame-by-frame render all show the same frame.
// Sprites, noise tiles and the paper texture are drawn once and cached. layers.js composite calls all of this.
import { seedOf, rng, colorsOf, gradOf, mixHex, NIGHT } from "./look.js";

const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const outCubic = (x) => 1 - Math.pow(1 - x, 3);
const mkCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
};
// a fixed random in [0, 1) from integers (the same hash as templates/drafts/texture.js)
export const hash = (x, y, s = 0) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177) | 0;
  h = Math.imul(h ^ h >>> 13, 1103515245); h = Math.imul(h ^ h >>> 15, 2246822519);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
// a smooth wobble in [-1, 1] at time sec (seconds): three sines with frequencies and phases fixed by seed
export function wobble(seed, sec, speed = 1) {
  const r = rng(seed);
  let v = 0;
  for (const amp of [0.55, 0.3, 0.15]) {
    const f = (0.18 + r() * 0.3) * speed / amp ** 0.35, ph = r() * TAU;
    v += amp * Math.sin(sec * f * TAU + ph);
  }
  return v;
}
// the brand colors for confetti and sparkles (templates/brand.css)
const BRAND = ["#FFD23F", "#FF5D8F", "#3DD9C9", "#C77DFF", "#A6E35A", "#FFF6EE"];
const CREAM = "#FFFDF6";

// ---- the effects strip: whole-screen effects ---------------------------------------------------------------------
export const SCREEN_FX = ["shake", "flash", "speed", "glitch", "impact"];
export const isScreenFx = (type) => SCREEN_FX.includes(type);
// The screen effects at output time t: {shake: {x, y, rot, zoom} | null, flash, speed: [{a, seed}], glitch: [...], impact}.
// x/y in frame-width fractions, rot in radians, zoom = how much to blow the frame up so no edge shows.
export function screenAt(effects, t) {
  const out = { shake: null, flash: 0, speed: [], glitch: [], impact: 0 };
  for (const e of effects || []) {
    if (!isScreenFx(e.type) || t < e.t || t > e.t + e.dur) continue;
    const a = t - e.t, p = clamp01(a / e.dur), s = e.strength || 1, seed = seedOf(e.id);
    if (e.type === "shake") {
      const env = Math.min(1, a / 40) * Math.pow(1 - p, 1.4), sec = a / 1000;
      const sh = out.shake || (out.shake = { x: 0, y: 0, rot: 0, zoom: 1 });
      sh.x += 0.03 * s * env * wobble(seed, sec, 14);
      sh.y += 0.03 * s * env * wobble(seed + 7, sec, 14);
      sh.rot += 0.03 * s * env * wobble(seed + 13, sec, 10);
      sh.zoom = Math.max(sh.zoom, 1 + 0.08 * s * env);
    } else if (e.type === "flash") {
      const env = p < 0.08 ? p / 0.08 : 1 - smooth((p - 0.08) / 0.92);
      out.flash = Math.max(out.flash, env * Math.min(1, 0.3 + 0.45 * s));
    } else if (e.type === "speed") {
      const env = Math.min(1, p / 0.12, (1 - p) / 0.25);
      out.speed.push({ a: env, s, seed, step: Math.floor(a / 60) });
    } else if (e.type === "glitch") {
      const slice = Math.floor(a / 70);
      if (hash(slice, 1, seed) < 0.65) out.glitch.push({ s, seed, slice });
    } else if (e.type === "impact") {
      // two hits: on for the first 40%, off, on again from 55% to 80%
      const on = p < 0.4 || (p > 0.55 && p < 0.8);
      if (on) out.impact = Math.max(out.impact, s);
    }
  }
  return out;
}
// Manga speed lines: thin white wedges from the frame's edges toward a point a little above the middle.
export function drawSpeed(g, w, h, list) {
  for (const { a, s, seed, step } of list) {
    if (a <= 0) continue;
    const cx = w * 0.5, cy = h * 0.42, R = Math.hypot(w, h) * 0.62, n = Math.round(46 * s);
    g.save();
    g.fillStyle = CREAM;
    for (let i = 0; i < n; i++) {
      const r1 = hash(i, step, seed), r2 = hash(i, step, seed + 1), r3 = hash(i, step, seed + 2);
      const ang = (i + r1 * 0.8) / n * TAU, r0 = R * (0.42 + 0.3 * r2), half = (0.004 + 0.01 * r3) * TAU * 0.5;
      g.globalAlpha = a * (0.5 + 0.45 * r3);
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      g.lineTo(cx + Math.cos(ang - half) * R * 1.3, cy + Math.sin(ang - half) * R * 1.3);
      g.lineTo(cx + Math.cos(ang + half) * R * 1.3, cy + Math.sin(ang + half) * R * 1.3);
      g.closePath(); g.fill();
    }
    g.restore();
  }
}
export function drawFlash(g, w, h, a) {
  if (a <= 0) return;
  g.save(); g.globalAlpha = a; g.fillStyle = CREAM; g.fillRect(0, 0, w, h); g.restore();
}
// A copy of the canvas as it is now (one scratch canvas per size, reused)
let scratch = null;
function snapshot(g) {
  const c = g.canvas, W = c.width, H = c.height;
  if (!scratch || scratch.width !== W || scratch.height !== H) scratch = mkCanvas(W, H);
  const k = scratch.getContext("2d");
  k.globalCompositeOperation = "copy"; k.globalAlpha = 1;
  k.drawImage(c, 0, 0);
  k.globalCompositeOperation = "source-over";
  return scratch;
}
let tint = null;
function tinted(src, color) {
  if (!tint || tint.width !== src.width || tint.height !== src.height) tint = mkCanvas(src.width, src.height);
  const k = tint.getContext("2d");
  k.globalCompositeOperation = "copy"; k.drawImage(src, 0, 0);
  k.globalCompositeOperation = "multiply"; k.fillStyle = color; k.fillRect(0, 0, tint.width, tint.height);
  k.globalCompositeOperation = "source-over";
  return tint;
}
// Glitch: bands of the frame pushed sideways, and a red / cyan copy a little off. Works on the canvas pixels.
export function applyGlitch(g, list) {
  if (!list.length) return;
  const W = g.canvas.width, H = g.canvas.height;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  for (const { s, seed, slice } of list) {
    const snap = snapshot(g), off = W * 0.012 * s * (0.6 + hash(slice, 9, seed));
    // the color split
    g.globalCompositeOperation = "screen"; g.globalAlpha = 0.55;
    g.drawImage(tinted(snap, "#ff2040"), -off, 0);
    g.drawImage(tinted(snap, "#20e0ff"), off, 0);
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    // the bands
    const bands = 2 + Math.floor(hash(slice, 2, seed) * 4 * s);
    for (let i = 0; i < bands; i++) {
      const y = hash(slice, 10 + i, seed) * H, bh = H * (0.01 + 0.07 * hash(slice, 20 + i, seed));
      const dx = (hash(slice, 30 + i, seed) - 0.5) * W * 0.14 * s;
      g.drawImage(snap, 0, y, W, bh, dx, y, W, bh);
    }
  }
  g.restore();
}
// Impact frame: the whole frame turns hard black and white, inverted, like a hit in anime.
export function applyImpact(g, s) {
  if (s <= 0) return;
  const W = g.canvas.width, H = g.canvas.height;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  g.globalCompositeOperation = "saturation"; g.fillStyle = "#808080"; g.fillRect(0, 0, W, H); // gray
  for (let i = 0; i < (s > 1 ? 3 : 2); i++) { // more contrast: overlay the frame on itself
    const snap = snapshot(g);
    g.globalCompositeOperation = "overlay"; g.drawImage(snap, 0, 0);
  }
  g.globalCompositeOperation = "difference"; g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H); // inverted
  g.restore();
}

// ---- images and texts while on screen ------------------------------------------------------------------------------
export const IDLES = { none: "ללא", float: "ריחוף", swing: "נדנוד", pulse: "פעימה" };
export const TEXT_IDLES = { ...IDLES, wave: "גל אותיות", jitter: "רעד אותיות", drift: "סחיפה" }; // drift: version 35
export const AMTS = [[0.5, "עדין"], [1, "רגיל"], [1.5, "חזק"]];
// The whole item's motion at a ms after it appeared: {dx, dy (frame fractions), rot (radians), scale, pivot (0 = the
// center, -0.5 = turns around its top edge)}. Per-letter motions (wave, jitter) are in letterAt.
export function idleAt(m, a) {
  const k = m.idleAmt || 1, sec = a / 1000, seed = seedOf(m.id);
  const st = { dx: 0, dy: 0, rot: 0, scale: 1, pivot: 0 };
  if (m.idle === "float") {
    st.dx = 0.012 * k * wobble(seed, sec);
    st.dy = 0.008 * k * wobble(seed + 3, sec);
    st.rot = 0.045 * k * wobble(seed + 5, sec, 0.8);
  } else if (m.idle === "swing") {
    st.rot = 0.09 * k * Math.sin(sec * 0.55 * TAU + (seed % 100) / 16);
    st.pivot = -0.5;
  } else if (m.idle === "pulse") {
    st.scale = 1 + 0.035 * k * Math.sin(sec * 0.8 * TAU + (seed % 100) / 16);
  } else if (m.idle === "drift") { // version 35: the whole text moves left to right over its time, steadily (no soft start)
    st.dx = 0.15 * k * (2 * Math.min(1, a / Math.max(1, m.dur || 1)) - 1);
  }
  return st;
}
// One letter's motion (wave, jitter) for letter i at a ms: {dx, dy (in the letter's font px), rot}.
export function letterAt(m, i, a) {
  const k = m.idleAmt || 1, sec = a / 1000;
  if (m.idle === "wave") return { dx: 0, dy: -0.11 * k * Math.sin(sec * 1.2 * TAU - i * 0.55), rot: 0 };
  if (m.idle === "jitter") {
    const step = Math.floor(a / 83), seed = seedOf(m.id);
    return { dx: (hash(i, step, seed) - 0.5) * 0.07 * k, dy: (hash(i, step, seed + 1) - 0.5) * 0.07 * k,
             rot: (hash(i, step, seed + 2) - 0.5) * 0.14 * k };
  }
  return null;
}

// ---- particle bursts when an image or text enters / leaves ---------------------------------------------------------
export const BURSTS = { none: "ללא", sparkle: "נצנוצים", confetti: "קונפטי", puff: "ענן אבק", stars: "כוכבים" };
export const BURST_MS = 800;
const sprites = new Map();
function sprite(kind, color) {
  const key = kind + color;
  if (sprites.has(key)) return sprites.get(key);
  const S = 96, c = mkCanvas(S, S), g = c.getContext("2d"), m = S / 2;
  g.fillStyle = color;
  if (kind === "dot") { // a soft round dot
    const gr = g.createRadialGradient(m, m, 0, m, m, m);
    gr.addColorStop(0, color); gr.addColorStop(0.45, color + "cc"); gr.addColorStop(1, color + "00");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  } else if (kind === "spark") { // a four-point twinkle with a glow
    const gr = g.createRadialGradient(m, m, 0, m, m, m * 0.6);
    gr.addColorStop(0, color + "cc"); gr.addColorStop(1, color + "00");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = color; g.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? m * 0.24 : m * 0.95, an = i / 8 * TAU - Math.PI / 2;
      g.lineTo(m + Math.cos(an) * r, m + Math.sin(an) * r);
    }
    g.closePath(); g.fill();
  } else if (kind === "star") { // a five-point star with a dark rim
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? m * 0.42 : m * 0.9, an = i / 10 * TAU - Math.PI / 2;
      g.lineTo(m + Math.cos(an) * r, m + Math.sin(an) * r);
    }
    g.closePath(); g.lineJoin = "round"; g.lineWidth = S * 0.06; g.strokeStyle = "#1C171B"; g.stroke(); g.fill();
  } else if (kind === "puff") { // a cartoon cloud ball: cream with a soft shade at the bottom
    const gr = g.createRadialGradient(m * 0.8, m * 0.7, m * 0.1, m, m, m * 0.95);
    gr.addColorStop(0, "#FFFFFF"); gr.addColorStop(0.7, color); gr.addColorStop(1, mixHex(color, "#B9A7C9", 0.5));
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, m * 0.92, 0, TAU); g.fill();
  }
  sprites.set(key, c);
  return c;
}
// One burst around a box (cx, cy, bw, bh in output px), age ms after it started; seed = the item's.
export function drawBurst(g, w, kind, box, age, seed) {
  if (!kind || kind === "none" || age < 0 || age > BURST_MS) return;
  const p = age / BURST_MS, rx = box.bw / 2, ry = box.bh / 2, U = w; // sizes as frame-width fractions
  const r = rng(seed), n = { sparkle: 18, confetti: 40, puff: 11, stars: 10 }[kind] || 12;
  g.save();
  for (let i = 0; i < n; i++) {
    const an = (i + r() * 0.9) / n * TAU, sp = 0.6 + r() * 0.8, size = r(), spin = (r() - 0.5) * 2, c = BRAND[Math.floor(r() * BRAND.length)], lag = r() * 0.25;
    const q = clamp01((p - lag * 0.4) / (1 - lag * 0.4)); // a little stagger
    if (q <= 0) continue;
    const ex = Math.cos(an), ey = Math.sin(an);
    let x, y, s, alpha = 1, rot = 0, img, sx = 1;
    if (kind === "sparkle") {
      const d = outCubic(q) * U * 0.12 * sp;
      x = box.cx + ex * (rx * 0.85 + d); y = box.cy + ey * (ry * 0.85 + d);
      s = U * (0.06 + 0.05 * size) * Math.sin(Math.PI * Math.min(1, q * 1.15));
      img = sprite("spark", ["#FFD23F", "#FFFFFF", "#FF8FCF"][i % 3]);
    } else if (kind === "stars") {
      const d = outCubic(q) * U * 0.14 * sp;
      x = box.cx + ex * (rx * 0.7 + d); y = box.cy + ey * (ry * 0.7 + d) + U * 0.05 * q * q;
      s = U * (0.05 + 0.03 * size) * (q < 0.15 ? q / 0.15 : 1 - smooth((q - 0.5) / 0.5) * (q > 0.5 ? 1 : 0));
      rot = spin * 3 * q; img = sprite("star", "#FFD23F");
    } else if (kind === "confetti") {
      const d = outCubic(Math.min(1, q * 1.6)) * U * 0.2 * sp;
      x = box.cx + ex * (rx * 0.5 + d) + Math.sin(q * 9 + i) * U * 0.01;
      y = box.cy + ey * (ry * 0.5 + d * 0.8) - U * 0.06 * sp * Math.sin(Math.PI * Math.min(1, q * 1.3)) + U * 0.22 * q * q;
      s = U * (0.016 + 0.012 * size); rot = an + spin * 8 * q; sx = Math.cos(q * 14 + i); alpha = 1 - smooth(clamp01((q - 0.6) / 0.4));
      g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(rot); g.scale(sx, 1);
      g.fillStyle = c; g.fillRect(-s / 2, -s * 0.8, s, s * 1.6); g.restore();
      continue;
    } else if (kind === "puff") { // clouds around the lower half, swelling and fading
      const a2 = Math.PI * (0.05 + 0.9 * (i + r() * 0.5) / n), d = outCubic(q) * U * 0.06 * sp;
      x = box.cx + Math.cos(a2) * (rx * 0.95 + d) * (i % 2 ? 1 : -1); y = box.cy + Math.sin(a2) * (ry * 0.6 + d) + ry * 0.25;
      s = U * (0.07 + 0.06 * size) * (0.4 + 0.6 * outCubic(q)); alpha = 1 - smooth(clamp01((q - 0.35) / 0.65));
      img = sprite("puff", "#F4EEF6");
    }
    if (!img || s <= 0) continue;
    g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(rot);
    g.drawImage(img, -s / 2, -s / 2, s, s);
    g.restore();
  }
  g.restore();
}

// ---- reactions (version 33): emoji or a library picture flying over the frame, from the effects strip ---------------
// e = {id, t, dur, type: "react", emoji | img, dir: "up" | "burst" | "rain", n, size}; age = ms since e.t; bmp = the
// edit's bitmaps (img = a media id). The emoji is drawn by the browser's own emoji font, so a phone (Noto) and the PC
// render (Segoe) show slightly different faces.
const emojiSprites = new Map();
function emojiSprite(ch) {
  if (emojiSprites.has(ch)) return emojiSprites.get(ch);
  const S = 128, c = mkCanvas(S, S), g = c.getContext("2d");
  g.font = `${Math.round(S * 0.78)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(ch, S / 2, S / 2 + S * 0.04);
  emojiSprites.set(ch, c);
  return c;
}
export function drawReaction(g, w, h, e, age, bmp) {
  const dur = e.dur || 2000;
  if (age < 0 || age > dur) return;
  const src = e.img ? (bmp?.get?.(e.img)?.frames ? bmp.get(e.img).at(age) : bmp?.get?.(e.img)) : e.emoji ? emojiSprite(e.emoji) : null;
  if (!src) return;
  const ar = e.img ? (src.width || 1) / (src.height || 1) : 1;
  const p = age / dur, U = w, n = Math.max(1, Math.min(60, Math.round(e.n || 24))), r = rng(seedOf(e.id || "react"));
  const dir = e.dir || "up", base = U * 0.11 * (e.size || 1);
  g.save();
  for (let i = 0; i < n; i++) {
    const rx = r(), ry = r(), rs = r(), rr = r(), rl = r(), ph = r() * TAU;
    let lag, life;
    if (dir === "burst") { lag = rl * 0.18; life = 0.82; } else if (dir === "rain") { lag = rl * 0.55; life = 0.45; } else { lag = rl * 0.45; life = 0.55; }
    const q = (p - lag) / life;
    if (q <= 0 || q >= 1) continue;
    const s = base * (0.65 + 0.7 * rs) * (q < 0.12 ? outCubic(q / 0.12) : 1);
    let x, y, rot = 0, alpha = 1 - smooth(clamp01((q - 0.75) / 0.25));
    if (dir === "burst") { // out from the middle, then falling
      const an = (i + rx * 0.8) / n * TAU, v = U * (0.35 + 0.45 * ry);
      x = w / 2 + Math.cos(an) * v * outCubic(q); y = h * 0.46 + Math.sin(an) * v * outCubic(q) * 0.9 + h * 0.35 * q * q;
      rot = (rr - 0.5) * 4 * q;
    } else if (dir === "rain") { // from above the frame down past its bottom
      x = w * (0.06 + 0.88 * rx) + Math.sin(q * 5 + ph) * U * 0.02; y = -s + (h + 2 * s) * q;
      rot = (rr - 0.5) * 1.6 * q + Math.sin(q * 4 + ph) * 0.15;
    } else { // up: from the bottom edge, swaying, fading near the top
      x = w * (0.08 + 0.84 * rx) + Math.sin(q * 6 + ph) * U * 0.035; y = h + s - (h * (0.75 + 0.3 * ry) + s) * q;
      rot = Math.sin(q * 5 + ph) * 0.22;
    }
    g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(rot);
    const dw = ar >= 1 ? s : s * ar, dh = ar >= 1 ? s / ar : s;
    g.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    g.restore();
  }
  g.restore();
}
export function drawReactions(g, w, h, effects, t, bmp) {
  for (const e of effects || []) if (e.type === "react" && t >= e.t && t <= e.t + (e.dur || 2000)) drawReaction(g, w, h, e, t - e.t, bmp);
}

// ---- the live background of a background segment -----------------------------------------------------------------
export const AMBS = { none: "ללא", bokeh: "בוקה", sparkle: "נצנוצים", grain: "גרעין", paper: "נייר", dots: "נקודות", checks: "משבצות" };
// light and dark colors for a segment (its category, else cream and ink)
function ambColors(seg) {
  const o = gradOf(seg.grad);
  if (!o) return { light: "#FFF6EE", dark: "#16101C" };
  const k = colorsOf(o.cat);
  return { light: mixHex(k.g[2], "#FFFDF0", 0.45), dark: mixHex(k.g[0], NIGHT, 0.4) };
}
let grainTiles = null;
function grain() {
  if (grainTiles) return grainTiles;
  grainTiles = [];
  for (let s = 0; s < 4; s++) {
    const N = 192, c = mkCanvas(N, N), k = c.getContext("2d"), im = k.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const v = 128 + (hash(i % N, (i / N) | 0, s + 40) + hash(i % N, (i / N) | 0, s + 80) - 1) * 150;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255;
    }
    k.putImageData(im, 0, 0);
    grainTiles.push(c);
  }
  return grainTiles;
}
// The "soft" texture of the post drafts (templates/drafts/texture.js): dark specks thinning out from the top, light
// ones gathering at the bottom. Drawn once per colors at 540 x 960 and scaled to the frame.
const papers = new Map();
function paper(light, dark) {
  const key = light + dark;
  if (papers.has(key)) return papers.get(key);
  const W = 540, H = 960, c = mkCanvas(W, H), k = c.getContext("2d"), im = k.createImageData(W, H), d = im.data;
  const sm = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const val = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j);
    return mix(mix(hash(i, j, s), hash(i + 1, j, s), u), mix(hash(i, j + 1, s), hash(i + 1, j + 1, s), u), v); };
  const fbm = (x, y, s, o) => { let r = 0, a = 0.5; for (let q = 0; q < o; q++, a /= 2, x *= 2.03, y *= 2.03) r += a * (val(x, y, s + q) - 0.5); return r; };
  const L = [1, 3, 5].map((i) => parseInt(light.slice(i, i + 2), 16)), D = [1, 3, 5].map((i) => parseInt(dark.slice(i, i + 2), 16));
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const X = x * 2, Y = y * 2, u = y / H; // on a 1080-wide grid, as the post
    const n = hash(X >> 1, Y >> 1, 3) * 0.55 + hash(X, Y, 4) * 0.45, cc = 0.08 * fbm(X / 260, Y / 260, 9, 2);
    const a = 0.46 * (1 - u / 0.8) + cc - n, b = n - 1 + 0.46 * (u - 0.25) / 0.75 - cc;
    const t = a > 0 ? -0.27 * Math.min(1, 0.5 + a * 4) : b > 0 ? 0.35 * Math.min(1, 0.5 + b * 4) : 0, p = t > 0 ? L : D;
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255 * Math.min(1, Math.abs(t));
  }
  k.putImageData(im, 0, 0);
  papers.set(key, c);
  return c;
}
const patterns = new Map();
function patternTile(kind, S, color) {
  const key = kind + S + color;
  if (patterns.has(key)) return patterns.get(key);
  const T = kind === "checks" ? 2 * S : S, c = mkCanvas(T, T), k = c.getContext("2d");
  k.fillStyle = color;
  if (kind === "dots") { k.beginPath(); k.arc(S / 2, S / 2, S * 0.13, 0, TAU); k.fill(); }
  else { k.fillRect(0, 0, S, S); k.fillRect(S, S, S, S); }
  patterns.set(key, c);
  return c;
}
// Draws segment seg's live background over its color / picture / video, at output time t (seconds of the whole
// video, so the particles do not start over at a background change). Uses g.globalAlpha as it is (a fade).
export function drawAmbient(g, w, h, seg, t) {
  const kind = seg.amb;
  if (!kind || kind === "none" || !AMBS[kind]) return;
  const k = seg.ambAmt || 1, sec = t / 1000, base = g.globalAlpha, seed = seedOf("amb" + kind), col = ambColors(seg);
  g.save();
  if (kind === "bokeh") {
    const n = Math.round(22 * k + 6), img = sprite("dot", col.light);
    for (let i = 0; i < n; i++) {
      const r = rng(seed + i * 7919), x0 = r(), y0 = r(), size = r(), sp = 0.012 + 0.03 * r(), ph = r() * TAU, sw = 0.01 + 0.03 * r();
      const s = w * (0.03 + 0.1 * size * size), y = (((y0 - sp * sec) % 1.25) + 1.25) % 1.25 - 0.125;
      const x = x0 + sw * Math.sin(sec * 0.25 * TAU + ph);
      g.globalAlpha = Math.min(1, base * (0.3 + 0.35 * (1 - size)) * Math.min(1.4, 0.6 + 0.4 * k) * (0.75 + 0.25 * Math.sin(sec * 0.4 * TAU + ph)));
      g.drawImage(img, x * w - s / 2, y * h - s / 2, s, s);
    }
  } else if (kind === "sparkle") {
    const n = Math.round(16 * k + 6);
    for (let i = 0; i < n; i++) {
      const r = rng(seed + i * 104729), P = 2.2 + 2 * r(), off = r() * P, cyc = Math.floor((sec + off) / P), f = ((sec + off) % P) / P;
      const x = hash(i, cyc, seed), y = hash(i, cyc, seed + 1), s = w * (0.05 + 0.05 * hash(i, cyc, seed + 2)) * Math.sin(Math.PI * f) ** 2;
      if (s < 0.5) continue;
      g.globalAlpha = base * Math.min(1, 0.7 + 0.3 * k);
      g.save(); g.translate(x * w, y * h); g.rotate(f * 0.8);
      g.drawImage(sprite("spark", i % 3 ? "#FFFFFF" : "#FFD23F"), -s / 2, -s / 2, s, s);
      g.restore();
    }
  } else if (kind === "grain") {
    const tiles = grain(), tile = tiles[Math.floor(sec * 12) % tiles.length], T = tile.width * Math.max(1, w / 720);
    const ox = -hash(Math.floor(sec * 12), 1, 5) * T, oy = -hash(Math.floor(sec * 12), 2, 5) * T;
    g.globalCompositeOperation = "overlay"; g.globalAlpha = base * Math.min(0.4, 0.22 * k);
    for (let y = oy; y < h; y += T) for (let x = ox; x < w; x += T) g.drawImage(tile, x, y, T, T);
  } else if (kind === "paper") {
    const tex = paper(col.light, col.dark), dx = w * 0.004 * Math.sin(sec * 0.3 * TAU), dy = h * 0.003 * Math.cos(sec * 0.23 * TAU);
    g.globalAlpha = base * Math.min(1, 0.55 + 0.35 * k);
    g.drawImage(tex, dx - w * 0.01, dy - h * 0.01, w * 1.02, h * 1.02);
  } else if (kind === "dots" || kind === "checks") {
    const S = Math.round(w * (kind === "dots" ? 0.075 : 0.09)), tile = patternTile(kind, S, col.light), T = tile.width;
    const off = (sec * S * 0.35) % T;
    g.globalAlpha = base * (kind === "dots" ? 0.16 : 0.07) * Math.min(1.6, 0.4 + 0.6 * k);
    for (let y = -T + off; y < h; y += T) for (let x = -T + off; x < w; x += T) g.drawImage(tile, x, y);
  }
  g.restore();
}
