// The edit on a take (docs/rec/editor.md, "Edit format"): camera keys, effects and background changes on a timeline.
// Plain data, saved with the take in IndexedDB (take.edit); the editor (editor.js) changes it and the offline render
// (render.js) reads it. Every time is in ms on the take's clock (0 = the take start, the same t as the performance file).
//
// Format "eliran-edit", version 1:
//   { format, version: 1, updated,
//     cam0:    {shot, zoom, panX, panY}       the camera before the first key (default: the take's framing)
//     camera:  [{id, t, shot: "body"|"close", zoom, panX, panY, move, ease}]
//              from t the camera moves to this view over `move` ms (0 = cut), ease "smooth" (in-out) or "linear".
//              zoom 1 = the shot as is (2 = twice as close); panX/panY = shift as a fraction of the frame (+ = right/up).
//     effects: [{id, t, dur, type, dir?, strength}]
//              type "punch" (quick zoom in and back), "bounce" (hops, with squash), "spin" (turn around),
//              "enter" / "exit" (dir "right" | "left" | "down" | "pop"); after an exit Eliran stays out of frame until
//              the next enter, and before a first enter he is out. strength 0.5 | 1 | 1.5.
//     bg0:     "#rrggbb"                       the background before the first change
//     bg:      [{id, t, color, fade, img?, fit?, kb?}]  from t the background turns to this over `fade` ms (0 = cut)
//     Since page version 7 (optional fields, layers.js):
//     bg0img, bg0fit, bg0kb / img, fit, kb on a change: a background image (a media id, IndexedDB "media:<id>"),
//              fit "cover" (fills the frame, default) | "contain" (whole, the color around it), kb = slow zoom in.
//     media:   [{id, t, dur, img, x, y, w, rot, anim, dir?, style, layer}]  images that pop up from t for dur ms:
//              x/y = center as a fraction of the frame (from the left / top), w = width as a fraction of the frame,
//              rot degrees, anim "pop"|"slide"|"fade"|"cut" (dir "right"|"left"|"up"|"down" for slide),
//              style "plain"|"sticker" (cream border + shadow), layer "front"|"back" (behind Eliran).
//     Since page version 8 (optional fields, video.js, layers.js): a background segment can be a video instead of an
//     image: vid (media id, IndexedDB "media:<id>" with kind "video"), vfrom (ms into the video at the segment start),
//     layout "full"|"split"|"corner", fit (as for images, full/split), vol (0..1, default 0.5), vx/vy/vw (the corner
//     window: center as frame fractions, width as a frame-width fraction); for the start segment bg0vid, bg0vfrom, …
//     After the video's end its last frame stays (silent) until the next change.
//     Since page version 9 (the trim, optional fields): vto = ms into the video where the clip ends (absent = the
//     video's end); vend "hide" = after the clip's end the video is not drawn (the segment color shows, Eliran stays
//     in his layout box), absent = "freeze" (the last frame stays, silent). bg0vto / bg0vend for the start segment.
//     "✂ חתוך כאן" in the editor = a new change at the playhead that goes on with the same video (vfrom = where it is).
//     Since page version 10 (optional field, text.js, layers.js):
//     texts:   [{id, t, dur, text, style, font, color, size, x, y, rot, anim, dir?, layer}]  text shown from t for dur ms:
//              text (lines split by "\n", long lines wrap), style "title"|"box"|"mark"|"plain", font "karantina"|"rubik"|
//              "suez"|"fredoka", color "#rrggbb" (the letters, or the box / highlight for box and mark), size = font size
//              as a fraction of the frame width, x/y/rot as for images, anim as for images or "type" (letter by letter),
//              layer "front"|"back". Texts are drawn above the images of the same layer. }
// A new optional field = same version; a changed meaning = version 2 (readers refuse newer versions).
import { BG, BG_COLORS } from "./tokens.js";
import { EFFECTS, DIRS } from "./effects.js";
import { clamp01, smooth, inOut } from "./ease.js";

export const EDIT_VERSION = 1;

// Background colors: the brand palette (tokens.js, from templates/brand.css) first, then green for keying.
export const COLORS = BG_COLORS;
export { EFFECTS, DIRS }; // effects.js: one entry per effect
export const SHOTS = { body: "מלא", close: "קרוב" };

let seq = 0;
export const newId = () => Date.now().toString(36) + (seq++).toString(36);

export function newEdit(take) {
  const shot = take?.header?.settings?.framing === "close" ? "close" : "body";
  return { format: "eliran-edit", version: EDIT_VERSION, updated: Date.now(),
           cam0: { shot, zoom: 1, panX: 0, panY: 0 }, camera: [], effects: [], bg0: BG, bg: [], media: [], texts: [] };
}
export function checkEdit(e) {
  if (!e || e.format !== "eliran-edit") return null;
  if (e.version > EDIT_VERSION) throw new Error("edit-too-new");
  e.media ??= [];
  e.texts ??= [];
  return e;
}
export const isEmpty = (e) => !e.camera.length && !e.effects.length && !e.bg.length && !e.media?.length && !e.texts?.length && !e.bg0img && !e.bg0vid;

// ---- easing: ease.js ----------------------------------------------------------------------------------------
const sorted = (list) => [...list].sort((a, b) => a.t - b.t);

// ---- camera -------------------------------------------------------------------------------------------------
// A view {x, y, dist, z} for the stage (avatar.js view()). shots = stage.shots (measured on the rest pose).
const TAN = Math.tan((28 / 2) * Math.PI / 180); // the stage camera's vertical half-angle (fov 28)
function viewOf(k, shots) {
  const s = shots[k.shot] || shots.body, dist = s.dist / Math.max(0.2, k.zoom || 1);
  const h = 2 * dist * TAN, w = h * 9 / 16;
  return { x: (k.panX || 0) * w, y: s.y + (k.panY || 0) * h, dist, z: s.z };
}
function mix(a, b, f) {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f,
           dist: Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * f) }; // zoom feels even in log
}
export function cameraAt(edit, t, shots) {
  let cur = viewOf(edit.cam0, shots);
  for (const k of sorted(edit.camera)) {
    if (k.t > t) break;
    const target = viewOf(k, shots), p = k.move > 0 ? clamp01((t - k.t) / k.move) : 1;
    cur = mix(cur, target, k.ease === "linear" ? p : inOut(p));
  }
  return cur;
}

// ---- effects (effects.js) ------------------------------------------------------------------------------------
// -> {fx: {x, y, rotY, sx, sy, hidden} for stage.place(), zoom: camera distance factor (punch)}.
// size = stage.size (model width/height in m); side = how far "out of frame" is to the side (from the body shot).
const isIo = (e) => !!EFFECTS[e.type]?.io;
function inOutState(effects, t) {
  // Out of frame at t? = after an exit that ended with no enter since, or before a first enter.
  const io = sorted(effects.filter(isIo));
  let last = null;
  for (const e of io) { if (e.t <= t) last = e; else break; }
  if (!last) return EFFECTS[io[0]?.type]?.io === "in" ? io[0] : null;
  return EFFECTS[last.type].io === "out" && t >= last.t + last.dur ? last : null;
}
export function effectsAt(edit, t, size, shots) {
  const fx = { x: 0, y: 0, rotY: 0, sx: 1, sy: 1, hidden: false };
  let zoom = 1;
  const side = shots ? 2 * shots.body.dist * TAN * 9 / 16 * 0.5 + size.w * 0.6 : size.w * 1.5;
  const out = inOutState(edit.effects, t);
  if (out) { fx.hidden = true; return { fx, zoom }; }
  for (const e of edit.effects) {
    const def = EFFECTS[e.type];
    if (!def || t < e.t || t > e.t + e.dur) continue;
    const o = def.apply({ p: clamp01((t - e.t) / e.dur), s: e.strength || 1, e, size, side });
    if (o.zoom !== undefined) zoom *= o.zoom;
    if (o.x) fx.x += o.x; if (o.y) fx.y += o.y; if (o.rotY) fx.rotY += o.rotY;
    if (o.sx !== undefined) fx.sx *= o.sx; if (o.sy !== undefined) fx.sy *= o.sy;
  }
  return { fx, zoom };
}

// ---- background ---------------------------------------------------------------------------------------------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
export function backgroundAt(edit, t) {
  let cur = edit.bg0 || BG;
  for (const b of sorted(edit.bg)) {
    if (b.t > t) break;
    const p = b.fade > 0 ? clamp01((t - b.t) / b.fade) : 1;
    if (p >= 1) cur = b.color;
    else { const a = rgb(cur), c = rgb(b.color); cur = hex(a.map((v, i) => v + (c[i] - v) * smooth(p))); }
  }
  return cur;
}

// Everything at time t, for the stage: the view (with the punch zoom), the model placement, the background.
export function sceneAt(edit, t, stage) {
  const v = cameraAt(edit, t, stage.shots), { fx, zoom } = effectsAt(edit, t, stage.size, stage.shots);
  return { view: { ...v, dist: v.dist / zoom }, fx, bg: backgroundAt(edit, t) };
}
// The background is not set on the stage: the editor and the render clear it to transparent and draw the background
// (color or image) and the images as 2D layers around Eliran (layers.js composite).
export function applyScene(stage, sc) {
  stage.view(sc.view);
  stage.place(sc.fx);
}
