// The post look inside the video (version 20, user 06.12): the "שער צבעוני" image post (templates/news_poster.html,
// poster.js) brought to the editor's frames. The category gradients (backgrounds, the "שער" panel, the box), the
// hand-cut edge and the lightly worn print, all drawn on a 2D canvas (no SVG filters, so the render and a worker
// draw the same). The colors are a copy of CAT_GRADIENT in templates/brand.js, the source of truth; tests/rec/look.mjs
// checks they still match.
//
// A gradient background is a segment field `grad`: "<cat>" (light: the category's gradient from its light end at the
// top down to its dark end) or "<cat>/night" (dark, in the category's hue, a soft glow behind Eliran). The segment's
// `color` stays a plain color (the gradient's main color), for the timeline and for readers that know no `grad`.

export const NIGHT = "#1B1030", WHITE = "#FFFDF6", DARK_TEXT = "#1C171B";
// The built-in defaults (what brand.js CAT_GRADIENT has; tests/rec/look.mjs compares them)
export const BASE_CATS = {
  gaming: { name: "גיימינג", g: ["#12A150", "#8FD63F", "#F2F06B"] },
  animation: { name: "אנימציה", g: ["#0E8FB8", "#37C9C2", "#C9F2A0"] },
  art: { name: "אמנות", g: ["#D92F86", "#FF8466", "#FFE08A"] },
  ai: { name: "AI", g: ["#E87800", "#FFBF1F", "#FFF3A6"] },
  three_d: { name: "תלת-ממד", g: ["#F04A1C", "#FF8A6B", "#FFB6EC"] },
  il_tech: { name: "הייטק ישראלי", g: ["#2438B8", "#6C85FF", "#FFC4E0"] },
  videos: { name: "סרטונים", g: ["#A81CA0", "#FF5D8F", "#FFD98A"] },
};
export const DEFAULT_CAT = "videos";

// ---- the live list (session 7: shared gradients, grads.js) ----------------------------------------------------------
// CATS = the built-in ones, with the colors the user changed ("override": same key) and the user's own ("u…", own: true).
// One object changed in place, so every module that imported CATS sees the change. {name, g: [dark, mid, light], own?}
export const CATS = {};
const HEX6 = /^#[0-9a-f]{6}$/i;
const okG = (g) => Array.isArray(g) && g.length === 3 && g.every((c) => typeof c === "string" && HEX6.test(c));
const sameG = (a, b) => a.length === b.length && a.every((c, i) => c.toUpperCase() === b[i].toUpperCase());
const EPH = new Map(); // gradients a project brought with it that this browser does not have (ensureGrads)
function rebuild(list) {
  for (const k of Object.keys(CATS)) delete CATS[k];
  for (const [k, c] of Object.entries(BASE_CATS)) CATS[k] = { name: c.name, g: [...c.g] };
  const own = [];
  for (const e of list) {
    if (!e || !okG(e.g)) continue;
    if (BASE_CATS[e.id]) CATS[e.id] = { name: BASE_CATS[e.id].name, g: [...e.g], changed: true };
    else if (/^u\w{2,24}$/.test(e.id)) own.push(e);
  }
  own.sort((a, b) => (a.at || 0) - (b.at || 0) || (a.id < b.id ? -1 : 1));
  for (const e of own) CATS[e.id] = { name: String(e.name || e.id).slice(0, 30), g: [...e.g], own: true };
  for (const [id, c] of EPH) if (!CATS[id] || (BASE_CATS[id] && !CATS[id].changed)) CATS[id] = c;
}
// store = grads.js checkGrads(): {list: [{id, name, g, at}], deleted}
export const applyGradients = (store) => rebuild(Array.isArray(store?.list) ? store.list : []);
rebuild([]);
// the user deleted / reset a gradient here: a copy a project brought is forgotten too (it comes back with the next project that has it)
export const forgetGrad = (id) => { EPH.delete(id); };
export const isOwnGrad = (id) => !!CATS[id]?.own;
// A project carries the gradients it uses that are not the built-in ones (an own one, or a built-in with changed colors):
// {id: {name, g}} (edit.grads). Only what is in use.
export function usedGrads(edit) {
  const ids = new Set(), add = (s) => { const o = gradOf(s); if (o) ids.add(o.cat); };
  add(edit?.bg0grad);
  for (const b of edit?.bg || []) add(b.grad);
  for (const t of edit?.texts || []) if (t?.cat && CATS[t.cat]) ids.add(t.cat);
  const out = {};
  for (const id of ids) {
    const c = CATS[id];
    if (c && (c.own || !sameG(c.g, BASE_CATS[id]?.g || []))) out[id] = { name: c.name, g: [...c.g] };
  }
  return out;
}
// A project opened here: the gradients it brought that this browser does not have are added (kept until the page closes,
// never saved to the list). A built-in one comes only if this browser has not changed it.
export function ensureGrads(edit) {
  const gs = edit?.grads;
  if (!gs || typeof gs !== "object") return 0;
  let n = 0;
  for (const [id, v] of Object.entries(gs)) {
    if (!okG(v?.g)) continue;
    const base = BASE_CATS[id];
    if (base ? !CATS[id] || CATS[id].changed || !sameG(CATS[id].g, base.g) : CATS[id] || !/^u\w{2,24}$/.test(id)) continue;
    const c = { name: String(v.name || base?.name || id).slice(0, 30), g: [...v.g], ...(base ? {} : { own: true }) };
    EPH.set(id, c); CATS[id] = c; n++;
  }
  return n;
}

// k = 0 is a, 1 is b (as in brand.js)
export const mixHex = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k)
  + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");

const catKey = (c) => (CATS[c] ? c : null);
// "gaming/night" -> {cat: "gaming", night: true}; anything else -> null
export function gradOf(spec) {
  if (typeof spec !== "string") return null;
  const [c, v] = spec.split("/"), cat = catKey(c);
  return cat ? { cat, night: v === "night" } : null;
}
// The category's colors for the gradient's parts
export const colorsOf = (cat) => colorsFrom((CATS[cat] || CATS[DEFAULT_CAT]).g);
// the same from three colors [dark, mid, light] (the gradients settings preview a gradient before it is saved)
export const colorsFrom = (g) => {
  return { g, glow: mixHex(g[0], NIGHT, 0.25), dark: mixHex(g[0], NIGHT, 0.72), floor: mixHex(g[0], NIGHT, 0.35),
           shade: mixHex(g[0], NIGHT, 0.45), hot: g[2] };
};
// The plain color that stands for a gradient (the segment's `color`)
export function gradColor(spec) {
  const o = gradOf(spec);
  if (!o) return null;
  const c = colorsOf(o.cat);
  return o.night ? c.dark : c.g[1];
}
// The category of the whole video: the one of its opening background (null: a plain color or a picture)
export const videoCat = (edit) => gradOf(edit?.bg0grad)?.cat || null;
// CSS for a swatch button
// A category's small swatch button (the text panel): its three colors, top to bottom (not gradCss's full background).
export const swatchCss = (c) => `linear-gradient(${c.g[2]}, ${c.g[1]} 50%, ${c.g[0]})`;
export const lightCss = (g) => { const c = colorsFrom(g); return `linear-gradient(${c.g[2]}, ${c.g[1]} 38%, ${c.g[0]} 75%, ${c.floor})`; };
export function gradCss(spec) {
  const o = gradOf(spec);
  if (!o) return "";
  const c = colorsOf(o.cat);
  return o.night ? `radial-gradient(circle at 50% 62%, ${c.glow}, ${c.dark} 80%)`
    : `linear-gradient(${c.g[2]}, ${c.g[1]} 38%, ${c.g[0]} 75%, ${c.floor})`;
}
// Paints the gradient over the whole w x h frame
export function fillGrad(g, w, h, spec) {
  const o = gradOf(spec);
  if (!o) return false;
  const c = colorsOf(o.cat);
  let gr;
  if (o.night) {
    gr = g.createRadialGradient(w * 0.5, h * 0.62, 0, w * 0.5, h * 0.62, Math.hypot(w * 0.5, h * 0.62) * 0.8);
    gr.addColorStop(0, c.glow); gr.addColorStop(1, c.dark);
  } else {
    gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, c.g[2]); gr.addColorStop(0.38, c.g[1]); gr.addColorStop(0.75, c.g[0]); gr.addColorStop(1, c.floor);
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  return true;
}

// ---- hand-cut edges and worn print -----------------------------------------------------------------------------
// A fixed random from a string (the item's id), so a text looks the same on every frame and in every render
export function seedOf(s) {
  let h = 2166136261;
  for (const ch of String(s || "x")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// One wobbly edge from (x0, y0) to (x1, y1): a slow wave (amp) and a small fast tremble, like scissors by hand
function edgePts(r, x0, y0, x1, y1, amp) {
  const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.ceil(len / Math.max(6, amp * 2.2)));
  const nx = -(y1 - y0) / len, ny = (x1 - x0) / len, ph1 = r() * 6.28, ph2 = r() * 6.28, f1 = 1 + r() * 1.2, f2 = 2.5 + r() * 2;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n, end = Math.sin(Math.PI * k); // the corners stay put
    const d = end * amp * (0.65 * Math.sin(ph1 + k * f1 * 6.28) + 0.35 * Math.sin(ph2 + k * f2 * 6.28)) + (r() - 0.5) * amp * 0.35 * Math.min(1, end * 4);
    pts.push([x0 + (x1 - x0) * k + nx * d, y0 + (y1 - y0) * k + ny * d]);
  }
  return pts;
}
// A rectangle path with hand-cut sides (cut: which sides wobble, by default all four). Adds to the current path.
export function cutRect(g, x, y, w, h, seed, amp, cut = { top: true, right: true, bottom: true, left: true }) {
  const r = rng(seed), A = (on) => (on ? amp : 0);
  const sides = [edgePts(r, x, y, x + w, y, A(cut.top)), edgePts(r, x + w, y, x + w, y + h, A(cut.right)),
                 edgePts(r, x + w, y + h, x, y + h, A(cut.bottom)), edgePts(r, x, y + h, x, y, A(cut.left))];
  g.moveTo(...sides[0][0]);
  for (const s of sides) for (const p of s.slice(1)) g.lineTo(...p);
  g.closePath();
}
// Lightly worn print: takes small soft specks out of what is already drawn in the box (x, y, w, h). F = the font size;
// k = how worn (1 = the user's "a little", 06.12: fewer and softer than the first try)
export function wear(g, x, y, w, h, F, seed, k = 1) {
  const r = rng(seed ^ 0x9e3779b9), n = Math.round((w * h) / (F * F) * 9 * k);
  g.save();
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < n; i++) {
    const px = x + r() * w, py = y + r() * h, rad = F * (0.008 + r() * r() * 0.026);
    g.globalAlpha = 0.35 + r() * 0.5;
    g.beginPath(); g.arc(px, py, rad, 0, 6.2832); g.fill();
  }
  g.restore();
}
