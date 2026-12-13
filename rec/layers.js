// Layers of a frame in the editor and the offline render (docs/phone_recording.md, "Images"): the background (a color
// or an image), images behind Eliran, Eliran (the WebGL canvas, rendered on a transparent clear), images in front.
// One function (composite) draws a frame into a 2D canvas, so the editor preview and the render show the same thing.
// The images are the user's own, picked from the phone and kept in IndexedDB only (key "media:<id>"); the edit holds
// only their ids. bitmaps = Map id -> ImageBitmap (decoded once, downscaled to MAX_SIDE), an Anim (an animated GIF /
// WebP, v38) or null (missing / unreadable).
// Since version 8 a background segment can be a video (video.js): videos = Map id -> VideoSource, whose `cur` frame
// the caller has set to the right time first (videoNeeds: the editor asks without waiting, the render waits).
// Layouts per segment: "full" (the video on the whole frame, Eliran over it), "split" (video in the top half, Eliran in
// the bottom half on the segment color), "corner" (a small window in front of Eliran, dragged like an image).
import { BG } from "./avatar.js";
import { drawVideo } from "./video.js";
import { textCanvas, charCount, REF } from "./text.js";
import { drawSubs } from "./subs.js";
import { softLimit } from "./music.js";
import { fillGrad, seedOf } from "./look.js";
import { screenAt, drawSpeed, drawFlash, applyGlitch, applyImpact, idleAt, letterAt, drawBurst, BURST_MS, drawAmbient, hash, drawReactions } from "./fx.js";
import { sortedT } from "./seq.js";

export const MAX_SIDE = 2048; // decode size cap: enough for 1080x1920 with the slow zoom, small enough for a phone
export const ANIMS = { pop: "צץ", slide: "החלקה", fade: "הופעה", cut: "חיתוך", stamp: "חותמת", drop: "נופל", spin: "מסתובב" }; // stamp / drop / spin: version 22
export const TEXT_ANIMS = { ...ANIMS, type: "הקלדה", words: "מילה אחרי מילה", scramble: "פענוח" }; // version 10: typed in, letter by letter; version 22: words, scramble
export const SLIDE_DIRS = { right: "מימין", left: "משמאל", up: "מלמעלה", down: "מלמטה" };
export const SPOTS = { // position presets: the image center as a fraction of the frame (x from the left, y from the top)
  top: { name: "למעלה", x: 0.5, y: 0.22 }, mid: { name: "מרכז", x: 0.5, y: 0.45 }, low: { name: "למטה", x: 0.5, y: 0.78 },
  tr: { name: "פינה ימין", x: 0.74, y: 0.16 }, tl: { name: "פינה שמאל", x: 0.26, y: 0.16 },
};
export const TEXT_SPOTS = { // texts: centered, top / middle / bottom (the bottom clear of the Reels caption area)
  top: { name: "למעלה", x: 0.5, y: 0.14 }, mid: { name: "מרכז", x: 0.5, y: 0.45 }, low: { name: "למטה", x: 0.5, y: 0.74 },
};
export const LAYOUTS = { full: "מלא", split: "מפוצל", corner: "בפינה" };
export const CORNER = { vx: 0.72, vy: 0.2, vw: 0.46 }; // the corner window at first: center (frame fractions), width
const IN = 300, OUT = 250; // ms of the enter / leave animation (cut down to half the image's time when it is short)
const IN_MS = { stamp: 280, drop: 560, spin: 450 }, OUT_MS = { stamp: 260, drop: 400, spin: 400 }; // version 22: longer ones

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const outCubic = (x) => 1 - Math.pow(1 - x, 3);
const inCubic = (x) => x * x * x;
const outBack = (x) => { const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const outBounce = (x) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};

// Every media id the edit uses (the background segments, the images and pop-up videos, a music file of the user's,
// the sound effects' files, a reaction's picture).
export function mediaIds(edit) {
  const ids = new Set();
  if (edit?.bg0img) ids.add(edit.bg0img);
  if (edit?.bg0vid) ids.add(edit.bg0vid);
  for (const b of edit?.bg || []) { if (b.img) ids.add(b.img); if (b.vid) ids.add(b.vid); }
  for (const m of edit?.media || []) { if (m.img) ids.add(m.img); if (m.vid) ids.add(m.vid); }
  if (edit?.music?.track?.startsWith("media:")) ids.add(edit.music.track.slice(6));
  for (const x of edit?.sfx || []) if (String(x.snd).startsWith("media:")) ids.add(x.snd.slice(6)); // version 23
  for (const x of edit?.effects || []) if (x.type === "react" && x.img) ids.add(x.img); // version 33: a reaction's picture
  return ids;
}

// An animated picture (GIF / animated WebP, rec v38): its frames as bitmaps, looped. width / height / close() like an
// ImageBitmap; draw frameOf(pic, ms) (ms since it came on screen). Until v37 a GIF showed its first frame only.
export class Anim {
  constructor(frames, durs) {
    this.frames = frames; this.durs = durs; this.total = durs.reduce((a, b) => a + b, 0) || 1;
    this.width = frames[0].width; this.height = frames[0].height;
  }
  at(ms) {
    let x = ((ms % this.total) + this.total) % this.total;
    for (let i = 0; i < this.frames.length; i++) { if (x < this.durs[i]) return this.frames[i]; x -= this.durs[i]; }
    return this.frames[this.frames.length - 1];
  }
  close() { for (const f of this.frames) f.close?.(); }
}
// What to draw of a picture at ms since it came on screen: the frame of an animated one, else the picture itself.
export const frameOf = (pic, ms) => (pic?.frames ? pic.at(ms || 0) : pic);
const ANIM_FRAMES = 300, ANIM_BYTES = 160e6; // at most 300 frames and ~160 MB of pixels (a phone)
async function sniffType(blob) {
  if (blob.type) return blob.type;
  const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return "";
}
// The frames of an animated GIF / WebP (WebCodecs ImageDecoder), or null (one frame, or no ImageDecoder: a still).
async function decodeAnim(blob) {
  const type = await sniffType(blob);
  if (!/gif|webp/i.test(type) || typeof ImageDecoder === "undefined") return null;
  let dec = null;
  const frames = [];
  try {
    if (!(await ImageDecoder.isTypeSupported(type))) return null;
    dec = new ImageDecoder({ data: await blob.arrayBuffer(), type });
    await dec.tracks.ready;
    const tr = dec.tracks.selectedTrack;
    if (!tr?.animated) return null;
    await dec.completed;
    const n = Math.min(ANIM_FRAMES, tr.frameCount || 1);
    if (n < 2) return null;
    const durs = [];
    let size = null;
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      if (!size) {
        const W = image.displayWidth, H = image.displayHeight;
        const s = Math.min(1, MAX_SIDE / Math.max(W, H), Math.sqrt(ANIM_BYTES / (4 * W * H * n)));
        size = { resizeWidth: Math.max(1, Math.round(W * s)), resizeHeight: Math.max(1, Math.round(H * s)), resizeQuality: "high" };
      }
      durs.push(Math.max(20, (image.duration ?? 100000) / 1000)); // µs; 0 / tiny = 100 ms like the browsers
      frames.push(await createImageBitmap(image, size));
      image.close();
    }
    return new Anim(frames, durs);
  } catch (e) {
    console.warn("animated picture", e);
    for (const f of frames) f.close();
    return null;
  } finally { dec?.close(); }
}
// Decode a picked image (Blob) to a bitmap no larger than MAX_SIDE. EXIF rotation is applied by the browser.
// An animated GIF / WebP comes back as an Anim (v38).
export async function decode(blob) {
  const anim = await decodeAnim(blob);
  if (anim) return anim;
  const full = await createImageBitmap(blob);
  const s = Math.min(1, MAX_SIDE / Math.max(full.width, full.height));
  if (s >= 1) return full;
  const w = Math.max(1, Math.round(full.width * s)), h = Math.max(1, Math.round(full.height * s));
  full.close();
  return createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
}

// ---- background ----------------------------------------------------------------------------------------------
// The segments as {t, color, img?, fit?, kb?, vid?, vfrom?, vto?, vend?, layout?, vol?, vx?, vy?, vw?}: the start
// (bg0*) then the changes, by time.
// lib / approved (version 13): the studio library id and the approval flag of a suggested clip (edit.js).
// grad (version 20): a category gradient behind everything, look.js ("gaming" or "gaming/night"; color stays a plain color).
// amb / ambAmt (version 22): the live background (fx.js AMBS) and how strong (0.5 | 1 | 1.5).
export const SEG_KEYS = ["grad", "img", "fit", "kb", "vid", "vfrom", "vto", "vend", "layout", "vol", "vx", "vy", "vw", "lib", "approved", "amb", "ambAmt"];
export function segments(edit) {
  const start = { id: "bg0", t: 0, color: edit.bg0 || BG, fade: 0 };
  for (const k of SEG_KEYS) start[k] = edit["bg0" + k];
  return [start, ...sortedT(edit.bg || [])];
}
// The segment shown at t, the one before it and how far the fade into it is (p = 1: done).
export function segAt(edit, t) {
  const segs = segments(edit);
  let i = 0;
  while (i + 1 < segs.length && segs[i + 1].t <= t) i++;
  const cur = segs[i], p = cur.fade > 0 && i > 0 ? clamp01((t - cur.t) / cur.fade) : 1;
  return { cur, prev: p < 1 ? segs[i - 1] : null, p, i, end: segs[i + 1]?.t ?? Infinity };
}
export const layoutOf = (seg) => (seg?.vid ? (LAYOUTS[seg.layout] ? seg.layout : "full") : "full");
// ms into the video of segment seg at take time t: from vfrom on, held at the trim end vto (version 9) when there is
// one; after the video's own end the source keeps its last frame.
export const videoTime = (seg, t) => {
  const v = Math.max(0, (seg.vfrom || 0) + (t - seg.t));
  return seg.vto != null ? Math.min(v, seg.vto) : v;
};
// The ms into the video where the segment's clip ends: the trim end, else the video's own end (srcMs, Infinity unknown).
export const clipEnd = (seg, srcMs = Infinity) => Math.min(seg.vto ?? Infinity, srcMs);
// True when the clip has ended and the segment is set to hide it then (vend "hide"; default "freeze" = the frame stays).
export const videoGone = (seg, t, srcMs = Infinity) =>
  seg.vend === "hide" && (seg.vfrom || 0) + (t - seg.t) >= clipEnd(seg, srcMs);
// ms into the video of a pop-up item at take time t (version 16): from vfrom on, held at vto; after the file's end the
// source keeps its last frame.
export const popTime = (m, t) => {
  const v = Math.max(0, (m.vfrom || 0) + (t - m.t));
  return m.vto != null ? Math.min(v, m.vto) : v;
};
// The video frames needed at t: [{vid, ms, key?}] (the background segment, the one before it during a fade, and the
// pop-up videos on screen; key = the item's id, which has its own reader of the file).
export function videoNeeds(edit, t) {
  const { cur, prev } = segAt(edit, t), out = [];
  for (const s of [cur, prev]) if (s?.vid && !videoGone(s, t) && !out.some((o) => o.vid === s.vid)) out.push({ vid: s.vid, ms: videoTime(s, t) });
  for (const m of edit.media || []) if (m.vid && t >= m.t && t <= m.t + m.dur) out.push({ vid: m.vid, ms: popTime(m, t), key: m.id });
  return out;
}
// The reader for one need (null / undefined when the file is missing).
export const sourceFor = (videos, need) => (need.key ? videos?.get(need.vid)?.clone(need.key) : videos?.get(need.vid));
// The pop-ups' decoders that are not needed now are closed (a phone has only a few).
export function releaseIdle(videos, needs) {
  const keep = new Set(needs.map((n) => n.key).filter(Boolean));
  for (const v of videos?.values() || []) v?.release(keep);
}
// Where Eliran is drawn for a segment: the whole frame, or the bottom half in "split" (9:16 kept, so he fits its height).
function eliranBox(seg, w, h) {
  if (layoutOf(seg) !== "split") return { x: 0, y: 0, w, h };
  const bh = h / 2, bw = bh * 9 / 16;
  return { x: (w - bw) / 2, y: h / 2, w: bw, h: bh };
}
// Where Eliran sits at output time t, as fractions of the frame ({x, y, w, h}; a fade between layouts moves it).
// The stage camera widens its view by this (avatar.js view, c.box), so the avatar canvas always covers the whole frame
// and nothing of him is cut at the box's edges (the brim / ear went past a narrow 9:16 box in "split", 06.12).
export function eliranAt(edit, t) {
  const at = segAt(edit, t), q = smooth(at.p), a = eliranBox(at.cur, 9, 16), b = at.prev ? eliranBox(at.prev, 9, 16) : a;
  const lerp = (k) => b[k] + (a[k] - b[k]) * q;
  return { x: lerp("x") / 9, y: lerp("y") / 16, w: lerp("w") / 9, h: lerp("h") / 16 };
}
// A source of sw x sh fitted into the box: cover (fills it, cut at the edges) or contain (whole).
function fitIn(sw, sh, x, y, bw, bh, cover) {
  const s = cover ? Math.max(bw / sw, bh / sh) : Math.min(bw / sw, bh / sh), dw = sw * s, dh = sh * s;
  return { x: x + (bw - dw) / 2, y: y + (bh - dh) / 2, w: dw, h: dh };
}
function drawSegVideo(g, w, h, seg, t, videos) {
  const src = videos?.get(seg.vid), lay = layoutOf(seg);
  if (!src?.cur || lay === "corner" || videoGone(seg, t, src.ms)) return;
  const box = lay === "split" ? { x: 0, y: 0, w, h: h / 2 } : { x: 0, y: 0, w, h };
  const r = fitIn(src.w, src.h, box.x, box.y, box.w, box.h, seg.fit !== "contain");
  g.save();
  g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
  drawVideo(g, src.cur, src.rot, r.x, r.y, r.w, r.h);
  g.restore();
}
// The corner window's box in output pixels (null without a frame size).
function cornerBox(seg, src, w, h) {
  if (!src) return null;
  const dw = (seg.vw ?? CORNER.vw) * w, dh = dw * src.h / src.w;
  return { cx: (seg.vx ?? CORNER.vx) * w, cy: (seg.vy ?? CORNER.vy) * h, dw, dh };
}
function drawCorner(g, w, h, seg, t, videos, alpha, selected) {
  const src = videos?.get(seg.vid), box = cornerBox(seg, src, w, h);
  if (!box || !src.cur || videoGone(seg, t, src.ms)) return;
  const { cx, cy, dw, dh } = box, pad = w * 0.012, r = w * 0.03;
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = "rgba(22,16,28,.5)"; g.shadowBlur = w * 0.025; g.shadowOffsetY = w * 0.008;
  g.fillStyle = "#FFF6EE";
  g.beginPath(); g.roundRect(cx - dw / 2 - pad, cy - dh / 2 - pad, dw + 2 * pad, dh + 2 * pad, r + pad); g.fill();
  g.shadowColor = "transparent";
  g.beginPath(); g.roundRect(cx - dw / 2, cy - dh / 2, dw, dh, r); g.clip();
  drawVideo(g, src.cur, src.rot, cx - dw / 2, cy - dh / 2, dw, dh);
  g.restore();
  if (selected) {
    g.save();
    g.setLineDash([w * 0.02, w * 0.012]); g.lineWidth = w * 0.006; g.strokeStyle = "#FFD23F";
    g.strokeRect(cx - dw / 2 - w * 0.02, cy - dh / 2 - w * 0.02, dw + w * 0.04, dh + w * 0.04);
    g.restore();
  }
}
function drawSeg(g, w, h, seg, t, bitmaps, videos) {
  drawSegBase(g, w, h, seg, t, bitmaps, videos);
  drawAmbient(g, w, h, seg, t); // version 22: the live background over it (fx.js)
}
function drawSegBase(g, w, h, seg, t, bitmaps, videos) {
  if (!fillGrad(g, w, h, seg.grad)) { g.fillStyle = seg.color || BG; g.fillRect(0, 0, w, h); }
  if (seg.vid) { drawSegVideo(g, w, h, seg, t, videos); return; }
  const bmp = seg.img ? bitmaps?.get(seg.img) : null;
  if (!bmp) return;
  const cover = seg.fit !== "contain";
  let s = cover ? Math.max(w / bmp.width, h / bmp.height) : Math.min(w / bmp.width, h / bmp.height);
  if (seg.kb) s *= 1 + Math.min(0.3, 0.025 * Math.max(0, t - seg.t) / 1000); // slow zoom in, up to 30%
  const dw = bmp.width * s, dh = bmp.height * s;
  g.drawImage(frameOf(bmp, t - seg.t), (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function drawBackground(g, w, h, at, t, bitmaps, videos) {
  const { cur, prev, p } = at;
  if (prev) {
    drawSeg(g, w, h, prev, t, bitmaps, videos);
    g.globalAlpha = smooth(p);
    drawSeg(g, w, h, cur, t, bitmaps, videos);
    g.globalAlpha = 1;
  } else drawSeg(g, w, h, cur, t, bitmaps, videos);
}

// ---- images and pop-up videos --------------------------------------------------------------------------------
// How long typing in a text takes: 55 ms a letter, at most 60% of its time and 2.5 s.
const typeMs = (m) => Math.max(1, Math.min(charCount(m) * 55, m.dur * 0.6, 2500));
// Version 22: the words of a text pop in one by one (280 ms a word), or its letters settle out of random ones.
const WORD_POP = 220;
const wordsMs = (m, n) => Math.max(1, Math.min(n * 280, m.dur * 0.6, 3000));
const scrambleMs = (m, n) => Math.max(1, Math.min(n * 45 + 300, m.dur * 0.6, 2200));
const wordCount = (m) => String(m.text || "").split(/\s+/).filter(Boolean).length;
// The entry and the exit (version 22: `out` = its own exit; absent = like the entry, and a fade after typing, words
// or scramble, as typing always had).
const LETTERS_IN = ["type", "words", "scramble"];
const outAnim = (m) => m.out || (LETTERS_IN.includes(m.anim) ? "fade" : m.anim || "pop");
const inMsOf = (m) => Math.min(IN_MS[m.anim] || IN, m.dur / 2);
const outMsOf = (m) => Math.min(OUT_MS[outAnim(m)] || OUT, m.dur / 2);
// One step of an entry or exit: q = 1 fully shown, 0 gone.
function step(st, m, anim, q, entering) {
  if (anim === "pop") st.scale *= Math.max(0.001, entering ? outBack(q) : outCubic(q));
  else if (anim === "fade") st.alpha *= smooth(q);
  else if (anim === "slide") {
    const d = entering ? 1 - outCubic(q) : inCubic(1 - q); // 0 in place, 1 off the frame
    const dir = m.dir || "right";
    if (dir === "right") st.dx += 1.2 * d; else if (dir === "left") st.dx -= 1.2 * d;
    else if (dir === "up") st.dy -= 1.2 * d; else st.dy += 1.2 * d;
  } else if (anim === "stamp") { // lands from big, hard; leaves growing and fading
    if (entering) { st.scale *= 1 + 1.3 * (1 - q) * (1 - q); st.alpha *= Math.min(1, q * 2.5); }
    else { st.scale *= 1 + 0.3 * (1 - q); st.alpha *= smooth(q); }
  } else if (anim === "drop") { // falls in from above with a bounce; leaves falling down, tipping over
    if (entering) st.dy -= 0.9 * (1 - outBounce(q));
    else { st.dy += 1.1 * inCubic(1 - q); st.rot += 0.5 * inCubic(1 - q); }
  } else if (anim === "spin") { // a full turn while growing in / shrinking out
    st.rot += (entering ? -1 : 1) * 2 * Math.PI * (1 - outCubic(q));
    st.scale *= Math.max(0.001, outCubic(q));
  }
}
// The state of image (or text) m at t, or null when it is not on screen: {alpha, scale, dx, dy, rot, pivot, chars, a}
// (dx/dy in frame fractions, rot in radians, pivot -0.5 = turns around its top edge, a = ms since it appeared).
function stateAt(m, t) {
  if (t < m.t || t > m.t + m.dur) return null;
  const inMs = inMsOf(m), outMs = outMsOf(m);
  const a = t - m.t, b = m.t + m.dur - t;
  const st = { alpha: 1, scale: 1, dx: 0, dy: 0, rot: 0, pivot: 0, chars: Infinity, a };
  const anim = m.anim || "pop";
  if (anim === "type") { // letters appear one by one (typeMs)
    const ms = typeMs(m);
    if (a < ms) st.chars = Math.floor(charCount(m) * a / ms);
  }
  if (!LETTERS_IN.includes(anim) && anim !== "cut" && a < inMs) step(st, m, anim, a / inMs, true);
  else if (b < outMs && outAnim(m) !== "cut") step(st, m, outAnim(m), b / outMs, false);
  if (anim === "stamp" && a >= inMs && a < inMs + 220) { // the landing shakes it a little
    const k = 1 - (a - inMs) / 220, n = Math.floor(a / 30), s = seedOf(m.id);
    st.dx += (hash(n, 1, s) - 0.5) * 0.02 * k; st.dy += (hash(n, 2, s) - 0.5) * 0.012 * k;
  }
  if (m.idle && m.idle !== "none") { // version 22: the motion while on screen, coming in softly
    const i = idleAt(m, a), k = m.idle === "drift" ? 1 : smooth(clamp01(a / 400)); // drift starts in place (version 35)
    st.dx += i.dx * k; st.dy += i.dy * k; st.rot += i.rot * k; st.scale *= 1 + (i.scale - 1) * k; st.pivot = i.pivot;
  }
  return st;
}
// The particle bursts of item m at t (version 22, fx.js): [kind, age ms, seed]. pin when it comes in (when it lands,
// for a stamp or a drop), pout when it starts to leave; each goes on for BURST_MS, also after the item is gone.
function burstsOf(m, t) {
  const out = [];
  if (m.pin && m.pin !== "none") {
    const at = m.t + (m.anim === "stamp" || m.anim === "drop" ? inMsOf(m) * 0.85 : m.anim === "pop" ? inMsOf(m) * 0.35 : 0);
    if (t >= at && t <= at + BURST_MS) out.push([m.pin, t - at, seedOf(m.id)]);
  }
  if (m.pout && m.pout !== "none") {
    const at = m.t + m.dur - outMsOf(m);
    if (t >= at && t <= at + BURST_MS) out.push([m.pout, t - at, seedOf(m.id) + 1]);
  }
  return out;
}
// The last box of each item, for a burst after it is gone (a pop-up video's size is known only while it plays).
const lastBox = new Map();
function drawBursts(g, w, m, t, box) {
  const list = burstsOf(m, t);
  if (!list.length) return;
  if (box) lastBox.set(m.id, box); else box = lastBox.get(m.id);
  if (!box) return;
  for (const [kind, age, seed] of list) drawBurst(g, w, kind, box, age, seed);
}
// The transform of an item: its center (moved by the state), its own rotation, then the state's rotation around the
// pivot (dh = its height, for a pivot at the top edge), then the state's scale.
function place(g, x, y, m, st, dh) {
  g.translate(x, y);
  g.rotate(((m.rot || 0) * Math.PI) / 180);
  if (st.rot) { g.translate(0, st.pivot * dh); g.rotate(st.rot); g.translate(0, -st.pivot * dh); }
  g.scale(st.scale, st.scale);
}
// What a media item shows: the bitmap, or for a pop-up video its reader {width, height, src} (null = missing).
function picOf(m, bitmaps, videos) {
  if (!m.vid) return bitmaps?.get(m.img) || null;
  const src = videos?.get(m.vid)?.clone(m.id);
  return src ? { width: src.w, height: src.h, src } : null;
}
// The item's box at full size, in output pixels: {cx, cy, dw, dh} (null without a picture).
function boxOf(m, bmp, w, h) {
  if (!bmp) return null;
  const dw = (m.w || 0.6) * w, dh = dw * bmp.height / bmp.width;
  return { cx: (m.x ?? 0.5) * w, cy: (m.y ?? 0.45) * h, dw, dh };
}
function drawImage(g, w, h, m, st, bmp, selected, age = 0) {
  const box = boxOf(m, bmp, w, h);
  if (!box || (bmp.src && !bmp.src.cur)) return null;
  const { dw, dh } = box, x = box.cx + st.dx * w, y = box.cy + st.dy * h;
  g.save();
  g.globalAlpha = st.alpha;
  place(g, x, y, m, st, dh);
  if (m.style === "sticker") {
    const pad = w * 0.018, r = w * 0.03;
    g.shadowColor = "rgba(22,16,28,.45)"; g.shadowBlur = w * 0.025; g.shadowOffsetY = w * 0.008;
    g.fillStyle = "#FFF6EE";
    g.beginPath(); g.roundRect(-dw / 2 - pad, -dh / 2 - pad, dw + 2 * pad, dh + 2 * pad, r + pad); g.fill();
    g.shadowColor = "transparent";
    g.beginPath(); g.roundRect(-dw / 2, -dh / 2, dw, dh, r); g.clip();
  }
  if (bmp.src) drawVideo(g, bmp.src.cur, bmp.src.rot, -dw / 2, -dh / 2, dw, dh);
  else g.drawImage(frameOf(bmp, age), -dw / 2, -dh / 2, dw, dh);
  g.restore();
  if (selected) { // the editor only: a dashed frame on the selected image
    g.save();
    place(g, x, y, m, st, dh);
    g.setLineDash([w * 0.02, w * 0.012]);
    g.lineWidth = w * 0.006; g.strokeStyle = "#FFD23F";
    g.strokeRect(-dw / 2 - w * 0.01, -dh / 2 - w * 0.01, dw + w * 0.02, dh + w * 0.02);
    g.restore();
  }
  return { cx: box.cx, cy: box.cy, bw: dw, bh: dh };
}
// ---- texts (version 10, text.js) -------------------------------------------------------------------------------
// The text's box at full size in output pixels: {cx, cy, dw, dh} (dw/dh from its canvas, drawn for a REF-wide frame).
function textBox(m, w, h) {
  const c = textCanvas(m); // (a gate's y is the bottom of its lines, text.js gateY)
  return { cx: (m.x ?? 0.5) * w, cy: (m.y ?? 0.45) * h - (c.anchor - c.h / 2) * w / REF, dw: c.w * w / REF, dh: c.h * w / REF };
}
const SCRAMBLE = { r: "אבגדהוזחטיכלמנסעפצקרשת#%&*@?!", l: "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*@?!" };
// Version 22: the letters one by one (text.js lettersOf): each letter's slice of the letters canvas, moved by the
// wave / jitter, popped in by words, or a random letter until it settles (scramble). In the text canvas's pixels.
function drawLetters(g, m, c, st, box) {
  const a = st.a, k = box.dw / c.w, N = c.glyphs.length, nw = c.words.length, seed = seedOf(m.id);
  const wMs = wordsMs(m, nw), sMs = scrambleMs(m, N);
  g.save();
  g.translate(-box.dw / 2, -box.dh / 2); g.scale(k, k);
  for (const q of c.glyphs) {
    let alpha = 1, s = 1, ox = 0, oy = 0, rot = 0, pcx = (q.x0 + q.x1) / 2, pcy = q.yc, ch = null;
    if (m.anim === "words") {
      const p = (a - (q.word / Math.max(1, nw)) * wMs) / WORD_POP;
      if (p <= 0) continue;
      if (p < 1) { s = Math.max(0.001, outBack(p)); alpha = Math.min(1, p * 2); const W = c.words[q.word]; pcx = W.cx; pcy = W.cy; }
    } else if (m.anim === "scramble") {
      const lock = sMs * (0.25 + 0.75 * q.i / Math.max(1, N - 1));
      if (a < lock) { const set = SCRAMBLE[q.dir === "r" ? "r" : "l"]; ch = set[Math.floor(hash(q.i, Math.floor(a / 55), seed) * set.length)]; alpha = Math.min(1, a / 120); }
    }
    const L = letterAt(m, q.i, a);
    if (L) { const e = smooth(clamp01(a / 400)); ox = L.dx * q.px * e; oy = L.dy * q.px * e; rot = L.rot * e; }
    const sw = q.sx1 - q.sx0, sh = q.sy1 - q.sy0;
    if (sw <= 0 || sh <= 0) continue;
    g.save();
    g.globalAlpha = st.alpha * alpha;
    if (ox || oy || rot || s !== 1) { g.translate(pcx + ox, pcy + oy); g.rotate(rot); g.scale(s, s); g.translate(-pcx, -pcy); }
    if (ch) {
      g.font = q.font; g.fillStyle = q.fill; g.textAlign = "center"; g.textBaseline = "middle"; g.direction = "ltr";
      g.fillText(ch, (q.x0 + q.x1) / 2, q.yc);
    } else g.drawImage(c.fg, q.sx0, q.sy0, sw, sh, q.sx0, q.sy0, sw, sh);
    g.restore();
  }
  g.restore();
}
function drawText(g, w, h, m, st, selected) {
  const box = textBox(m, w, h), c = textCanvas(m, st.chars), x = box.cx + st.dx * w, y = box.cy + st.dy * h;
  g.save();
  g.globalAlpha = st.alpha;
  place(g, x, y, m, st, box.dh);
  g.drawImage(c.canvas, -box.dw / 2, -box.dh / 2, box.dw, box.dh);
  if (c.glyphs) drawLetters(g, m, c, st, box);
  if (selected) {
    g.setLineDash([w * 0.02, w * 0.012]); g.lineWidth = w * 0.006; g.strokeStyle = "#FFD23F"; g.globalAlpha = 1;
    g.strokeRect(-box.dw / 2 - w * 0.01, -box.dh / 2 - w * 0.01, box.dw + w * 0.02, box.dh + w * 0.02);
  }
  g.restore();
}
function drawTexts(g, w, h, edit, t, layer, sel) {
  for (const m of edit.texts || []) {
    if ((m.layer === "back" ? "back" : "front") !== layer) continue;
    const st = stateAt(m, t);
    if (st) drawText(g, w, h, m, st, m.id === sel);
    if (m.pin || m.pout) {
      const b = burstsOf(m, t).length ? textBox(m, w, h) : null;
      if (b) drawBursts(g, w, m, t, { cx: b.cx, cy: b.cy, bw: b.dw, bh: b.dh });
    }
  }
}
function drawImages(g, w, h, edit, t, bitmaps, videos, layer, sel) {
  for (const m of edit.media || []) {
    if ((m.layer === "back" ? "back" : "front") !== layer) continue;
    const st = stateAt(m, t);
    const box = st ? drawImage(g, w, h, m, st, picOf(m, bitmaps, videos), m.id === sel, t - m.t) : null;
    if (m.pin || m.pout) {
      // a still image's box is known after it is gone too; a pop-up video's comes from its last frame (lastBox)
      const b = box || (!m.vid && burstsOf(m, t).length ? boxOf(m, bitmaps?.get(m.img), w, h) : null);
      drawBursts(g, w, m, t, b && (b.bw ? b : { cx: b.cx, cy: b.cy, bw: b.dw, bh: b.dh }));
    }
  }
}

// One frame: background (color, image or video), images and pop-up videos behind, Eliran (gl = the WebGL canvas, any size, 9:16; the
// bottom half in "split"), the corner video, images in front, texts, subtitles. opts.sel = the id of an image or background
// segment to mark (editor preview only); opts.pages = subs.js subPages(edit.subs, edit), so they are not grouped every frame.
// videos = Map id -> VideoSource (version 8).
// Version 22: the screen effects of the effects strip (fx.js): a shake moves the whole frame but the subtitles, speed
// lines go over the images and under the texts, and glitch, impact and flash work on the finished frame.
export function composite(g, w, h, edit, t, gl, bitmaps, opts = {}, videos = null) {
  const at = segAt(edit, t), q = smooth(at.p), fx = screenAt(edit.effects, t);
  g.save();
  if (fx.shake) { // the background under it first, so no edge shows where the shaken frame moves away
    drawBackground(g, w, h, at, t, bitmaps, videos);
    const k = fx.shake;
    g.translate(w / 2 + k.x * w, h / 2 + k.y * w); g.rotate(k.rot); g.scale(k.zoom, k.zoom); g.translate(-w / 2, -h / 2);
  }
  drawBackground(g, w, h, at, t, bitmaps, videos);
  drawImages(g, w, h, edit, t, bitmaps, videos, "back", opts.sel);
  drawTexts(g, w, h, edit, t, "back", opts.sel);
  // Eliran: the canvas covers the whole frame; the camera already placed him in his box (eliranAt, sceneOut)
  g.drawImage(gl, 0, 0, w, h);
  if (at.prev && layoutOf(at.prev) === "corner") drawCorner(g, w, h, at.prev, t, videos, 1 - q, false);
  if (layoutOf(at.cur) === "corner") drawCorner(g, w, h, at.cur, t, videos, q, opts.sel === at.cur.id);
  drawImages(g, w, h, edit, t, bitmaps, videos, "front", opts.sel);
  drawSpeed(g, w, h, fx.speed);
  drawTexts(g, w, h, edit, t, "front", opts.sel); // texts on top of everything
  drawReactions(g, w, h, edit.effects, t, bitmaps); // version 33: and the reactions flying over them
  g.restore();
  applyGlitch(g, fx.glitch);
  applyImpact(g, fx.impact);
  drawFlash(g, w, h, fx.flash);
  drawSubs(g, w, h, edit, opts.subT ?? t, opts.pages); // and the subtitles over them (version 13, subs.js; pages = subPages, cached; since version 21 on the take clock: opts.subT)
}

// The corner video under the point (fx, fy frame fractions) at t, or null: the segment shown then.
export function hitVideo(edit, t, fx, fy, videos) {
  const { cur } = segAt(edit, t);
  if (layoutOf(cur) !== "corner" || videoGone(cur, t, videos?.get(cur.vid)?.ms)) return null;
  const box = cornerBox(cur, videos?.get(cur.vid), 1, 1);
  if (!box) return null;
  const px = Math.abs(fx - box.cx), py = Math.abs(fy - box.cy) * 16 / 9; // in widths, as boxOf(.., 1, 1)
  return px <= box.dw / 2 + 0.03 && py <= box.dh / 2 + 0.03 ? cur : null;
}

// ---- sound -----------------------------------------------------------------------------------------------------
// The whole take's sound on the take clock (sample 0 = t 0): Eliran's voice (shifted by voiceStart ms, as the mic
// started after t0) + the sound of every video segment and pop-up video at its volume (vol 0..1, default VOL), from
// vfrom on, silent after the clip's end (the trim end vto, or the video's end). One function for the editor playback and
// the render, so they sound the same. The music is not here: it is added on the output clock, after the cuts (music.js).
// sounds = Map vid -> AudioBuffer at sampleRate (null = no sound). -> AudioBuffer, or null when there is nothing.
export const VOL = 0.5;
// Since version 21 the mix is made on the OUTPUT clock: edit = seq.js outView(edit) (the clips on the output clock),
// kept = seq.kept ([{from, to, o0}]: the voice's take ranges and where each plays, in output order; a 6 ms fade at
// each end so a join does not click), lengthMs = the output's length. Without kept it is the take clock, as before.
export function mixAudio({ voice, voiceStart = 0, edit, sounds, lengthMs, sampleRate, kept = null }) {
  const sr = voice?.sampleRate || sampleRate || 48000, n = Math.max(1, Math.round(lengthMs / 1000 * sr));
  const segs = segments(edit), used = [];
  // the same video going on across a segment change (a layout change mid-video) is not faded there
  const goesOn = (a, b) => a && b && a.vid === b.vid && Math.abs(videoTime(a, b.t) - (b.vfrom || 0)) < 1 && (a.vol ?? VOL) === (b.vol ?? VOL);
  // one clip's sound: on the take from `from` to `to` ms, the file read from vfrom (+ the file's length / trim end)
  const add = (x, from, to, fadeIn, fadeOut) => {
    const buf = x.vid ? sounds?.get(x.vid) : null, vol = x.vol ?? VOL;
    if (!buf || vol <= 0 || buf.sampleRate !== sr) return;
    const a = Math.round(from / 1000 * sr), off = Math.round((x.vfrom || 0) / 1000 * sr) - a;
    // the end, or the trim end if it comes first (a 10 ms fade there, as at any cut)
    let b = Math.min(n, Math.round(to / 1000 * sr));
    const trimmed = x.vto != null && Math.round(x.vto / 1000 * sr) - off < b;
    if (trimmed) b = Math.round(x.vto / 1000 * sr) - off;
    if (b > a) used.push({ buf, vol, a, b, off, fadeIn, fadeOut: fadeOut || trimmed });
  };
  segs.forEach((s, i) => add(s, s.t, segs[i + 1]?.t ?? lengthMs, !goesOn(segs[i - 1], s), !goesOn(s, segs[i + 1])));
  for (const m of edit.media || []) if (m.vid) add(m, m.t, m.t + m.dur, true, true);
  if (!voice && !used.length) return null;
  const ch = Math.min(2, Math.max(voice?.numberOfChannels || 1, ...used.map((u) => u.buf.numberOfChannels)));
  const out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr });
  const data = [...Array(ch)].map((_, c) => out.getChannelData(c));
  if (voice && kept) {
    const F = Math.max(1, Math.round(0.006 * sr));
    for (const r of kept) {
      const a = Math.round(r.o0 / 1000 * sr), len = Math.round((r.to - r.from) / 1000 * sr), src0 = Math.round((r.from - voiceStart) / 1000 * sr);
      for (let c = 0; c < ch; c++) {
        const src = voice.getChannelData(Math.min(c, voice.numberOfChannels - 1)), d = data[c];
        for (let i = 0; i < len; i++) {
          const o = a + i, j = src0 + i;
          if (o < 0 || j < 0) continue;
          if (o >= n || j >= src.length) break;
          const g = Math.min(1, (i + 1) / F, (len - i) / F);
          d[o] = src[j] * g;
        }
      }
    }
  } else if (voice) {
    const shift = Math.round(voiceStart / 1000 * sr);
    for (let c = 0; c < ch; c++) {
      const src = voice.getChannelData(Math.min(c, voice.numberOfChannels - 1)), d = data[c];
      for (let i = Math.max(0, shift); i < n; i++) { const j = i - shift; if (j >= src.length) break; d[i] = src[j]; }
    }
  }
  const RAMP = Math.round(0.01 * sr);
  for (const { buf, vol, a, b, off, fadeIn, fadeOut } of used) {
    for (let c = 0; c < ch; c++) {
      const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)), d = data[c];
      for (let i = a; i < b; i++) {
        const k = i + off;
        if (k < 0) continue;
        if (k >= src.length) break;
        let gn = vol;
        if (fadeIn && i - a < RAMP) gn *= (i - a) / RAMP;
        if (fadeOut && b - i < RAMP) gn *= (b - i) / RAMP;
        d[i] += src[k] * gn;
      }
    }
  }
  if (used.length) for (const d of data) softLimit(d);
  return out;
}
// A key that changes when the mix would (the editor re-mixes only then).
export const soundKey = (edit) => JSON.stringify([segments(edit).map((s) => [s.t, s.vid || 0, s.vfrom || 0, s.vto ?? -1, s.vol ?? VOL]),
  (edit.media || []).filter((m) => m.vid).map((m) => [m.t, m.dur, m.vid, m.vfrom || 0, m.vto ?? -1, m.vol ?? VOL])]);

// The topmost image or text on screen at t under the point (fx, fy in frame fractions), or null. In drawing order
// from the top: front texts, front images, back texts, back images.
export function hitImage(edit, t, fx, fy, bitmaps, videos) {
  const imgs = [...(edit.media || [])], texts = [...(edit.texts || [])];
  const front = (l) => l.filter((m) => m.layer !== "back").reverse(), back = (l) => l.filter((m) => m.layer === "back").reverse();
  const order = [...front(texts), ...front(imgs), ...back(texts), ...back(imgs)];
  for (const m of order) {
    const st = stateAt(m, t), tb = st && m.text != null ? textBox(m, 1, 16 / 9) : null; // (a 9:16 frame in widths, so a gate's lift is right)
    const box = st && (tb ? { ...tb, cy: tb.cy * 9 / 16 } : boxOf(m, picOf(m, bitmaps, videos), 1, 1));
    if (!box) continue;
    // into the image's own frame (aspect 9:16 kept: x in widths, y in heights -> both in widths)
    const px = (fx - box.cx - st.dx), py = (fy - box.cy - st.dy) * 16 / 9;
    const a = -((m.rot || 0) * Math.PI) / 180, rx = (px * Math.cos(a) - py * Math.sin(a)) / st.scale, ry = (px * Math.sin(a) + py * Math.cos(a)) / st.scale;
    const hw = box.dw / 2 + 0.03, hh = box.dh / 2 + 0.03; // boxOf(.., 1, 1) gives dh in widths too
    if (Math.abs(rx) <= hw && Math.abs(ry) <= hh) return m;
  }
  return null;
}
// When the image is fully on screen (for the editor: show it while it is being edited).
export const shownAt = (m) => m.t + 20 + (m.anim === "type" ? typeMs(m) : m.anim === "words" ? wordsMs(m, wordCount(m)) + WORD_POP
  : m.anim === "scramble" ? scrambleMs(m, charCount(m)) : inMsOf(m) + (m.anim === "stamp" ? 220 : 0));
