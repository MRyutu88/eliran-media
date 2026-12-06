// Text and titles on the editor's frames (version 10, docs/phone_recording.md, "Text and titles"). A text item is drawn
// once into its own canvas (cached) at a fixed reference width, then placed on every frame by layers.js like an image:
// center x/y, rotation, the enter/leave animation. Its size is the font size as a fraction of the frame width (`size`),
// so a longer text gets wider, not smaller; lines wider than WRAP of the frame wrap at spaces.
// The look (version 20, user 06.12) is the "שער צבעוני" post's (look.js): white Karantina with a lightly worn print and a
// soft shadow, boxes with a hand-cut edge in the category gradient, and "gate" = the post's panel itself.
// Fonts: Karantina for titles, Secular One for the rest (the user's pick for subtitles, 06.12), and three more, local copies of the Google Fonts
// subsets (SIL Open Font License) in fonts/, loaded with the FontFace API (no CSS), so the render never waits on a CDN.
// Hebrew is drawn right to left (canvas direction "rtl" per line when the line starts with a Hebrew letter).
import { CATS, DEFAULT_CAT, WHITE, DARK_TEXT, colorsOf, cutRect, wear, seedOf } from "./look.js?v=20";
const V = "20";
export const REF = 1080; // the text canvas is drawn for a frame this wide, then scaled to the output
const WRAP = 0.88;       // the widest line, as a fraction of the frame width

export const FONTS = {
  karantina: { name: "קרנטינה", family: "Karantina", weight: 700, file: "karantina", line: 0.92 },
  secular: { name: "סקולר", family: "Secular One", weight: 400, file: "secular-one", line: 1.2 },
  rubik: { name: "רוביק", family: "Rubik", weight: 800, file: "rubik", line: 1.18, range: "300 900" },
  suez: { name: "סואץ", family: "Suez One", weight: 400, file: "suez-one", line: 1.2 },
  fredoka: { name: "פרדוקה", family: "Fredoka", weight: 700, file: "fredoka", line: 1.15, range: "300 700" },
};
export const TEXT_STYLES = {
  title: { name: "כותרת", font: "karantina", color: WHITE, size: 0.15 },     // fill, lightly worn, soft shadow
  gate: { name: "שער", font: "karantina", color: WHITE, size: 0.12 },        // the post's panel across the frame
  box: { name: "תיבה", font: "secular", color: "#FF5D8F", size: 0.065 },     // a hand-cut box (the category gradient)
  mark: { name: "מרקר", font: "secular", color: "#FFD23F", size: 0.065 },    // a highlight behind each line
  plain: { name: "רגיל", font: "secular", color: WHITE, size: 0.06 },        // fill + soft shadow
};
export const TEXT_COLORS = [
  { name: "לבן", color: WHITE }, { name: "קרם", color: "#FFF6EE" }, { name: "צהוב", color: "#FFD23F" },
  { name: "ליים", color: "#8FD63F" }, { name: "טורקיז", color: "#37C9C2" }, { name: "אלמוג", color: "#FF8466" },
  { name: "זהב", color: "#FFBF1F" }, { name: "כחול", color: "#6C85FF" }, { name: "ורוד", color: "#FF5D8F" },
  { name: "דיו", color: "#16101C" },
];
// The styles drawn on a category gradient
export const CAT_STYLES = ["gate", "box"];
const GATE_COL = 0.88, GATE_EXT = 0.3; // the gate's lines fill this much of the width; its panel goes on this far (of REF) below them
// A gate is placed by the bottom of its lines (y = where they end, a frame fraction), so its panel always runs on past
// the frame's bottom however many lines it has; this is where it sits at first
export const gateY = () => 0.93;
const RANGES = {
  hebrew: "U+0307-0308, U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F",
  latin: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
};
export const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 150; };

// ---- fonts ------------------------------------------------------------------------------------------------------
let fontsP = null, fontsGen = 0;
// Loads every font once (-> Promise, never rejects; a failed font falls back to the system font). The cache key
// carries fontsGen, so texts drawn before the fonts came are drawn again.
export function loadFonts() {
  if (fontsP) return fontsP;
  const base = new URL("./fonts/", import.meta.url);
  const all = [];
  for (const f of Object.values(FONTS)) for (const sub of ["hebrew", "latin"]) {
    const face = new FontFace(f.family, `url(${new URL(`${f.file}-${sub}.woff2?v=${V}`, base)}) format("woff2")`,
      { weight: f.range || String(f.weight), unicodeRange: RANGES[sub], display: "block" });
    all.push(face.load().then((ff) => { document.fonts.add(ff); }).catch((e) => console.warn("font", f.family, sub, e)));
  }
  fontsP = Promise.all(all).then(() => { fontsGen++; cache.clear(); });
  return fontsP;
}

// ---- layout -----------------------------------------------------------------------------------------------------
const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("he", { granularity: "grapheme" }) : null;
const graphemes = (s) => (seg ? [...seg.segment(s)].map((x) => x.segment) : Array.from(s));
const isRtl = (s) => { const m = s.match(/[A-Za-zÀ-ɏ֐-׿יִ-ﭏ]/); return !m || /[֐-׿יִ-ﭏ]/.test(m[0]); };
const fontOf = (m) => FONTS[m.font] || FONTS[TEXT_STYLES[m.style]?.font] || FONTS.rubik;
const styleOf = (m) => (TEXT_STYLES[m.style] ? m.style : "title");
// The visible characters of a text (for the typing animation): every grapheme but spaces and line breaks.
export const charCount = (m) => graphemes(String(m.text || "").replace(/\s+/g, "")).length;

function wrapLines(g, text, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/ +/);
    let line = "";
    for (const w of words) {
      const next = line ? line + " " + w : w;
      if (line && g.measureText(next).width > maxW) { out.push(line); line = w; } else line = next;
    }
    out.push(line);
  }
  return out;
}

// The drawn text of item m with only the first n visible characters (n = Infinity: all). Its size depends only on the
// whole text, so a typing text does not move. -> {canvas, w, h} in REF pixels (the canvas is that size).
const cache = new Map();
export function textCanvas(m, n = Infinity) {
  const total = charCount(m), shown = Math.min(total, n);
  const style = styleOf(m), cat = CATS[m.cat] ? m.cat : null;
  const key = JSON.stringify([m.text, m.style, m.font, m.color, m.size, cat, shown >= total ? -1 : shown, fontsGen]);
  const hit = cache.get(m.id);
  if (hit && hit.key === key) return hit;
  const font = fontOf(m), color = m.color || TEXT_STYLES[style].color;
  const F = Math.max(8, (m.size || TEXT_STYLES[style].size) * REF);
  const fontAt = (px) => `${font.weight} ${px}px "${font.family}", system-ui, sans-serif`, fontStr = fontAt(F);
  const meas = (hit?.canvas || document.createElement("canvas")).getContext("2d");
  meas.font = fontStr;
  const gate = style === "gate", col = GATE_COL * REF;
  const lines = wrapLines(meas, String(m.text || " ").trim() || " ", gate ? col : WRAP * REF);
  const base = lines.map((l) => meas.measureText(l).width);
  // a gate's lines each fill the column (up to 1.9 times the size: short lines stay at the start edge), like the post's headline; the others keep one size
  const px = lines.map((l, i) => (gate && l.trim() ? Math.min(F * 1.9, F * col / Math.max(1, base[i])) : F));
  const widths = base.map((wd, i) => wd * px[i] / F), lhs = px.map((p) => p * font.line);
  const maxW = Math.max(1, ...widths), textH = lhs.reduce((a, b) => a + b, 0);
  // room around the glyphs: the shadow (title, plain), the box padding (box, mark), the panel (gate)
  const amp = REF * 0.013; // the gate's hand-cut edge (the post's is about 14 px on 1080)
  const padX = style === "title" ? F * 0.22 : style === "plain" ? F * 0.25 : F * 0.42;
  const padY = style === "title" ? F * 0.22 : style === "plain" ? F * 0.25 : F * 0.3;
  const top = gate ? amp * 5 + px[0] * 0.3 : padY; // where the first line's box starts
  const W = gate ? REF : Math.ceil(maxW + 2 * padX + F * 0.1);
  const H = Math.ceil(gate ? top + textH + GATE_EXT * REF : lines.length * lhs[0] + 2 * padY + F * 0.1);
  const c = hit?.canvas || document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.clearRect(0, 0, W, H);
  g.lineJoin = "round";
  const seed = seedOf(m.id), k = colorsOf(cat || DEFAULT_CAT);
  const onBox = style === "box" || style === "mark";
  const fg = onBox ? (light(style === "box" && cat ? k.g[1] : color) ? DARK_TEXT : WHITE) : color;
  if (style === "box") {
    g.save();
    g.shadowColor = "rgba(14,8,22,.4)"; g.shadowBlur = F * 0.25; g.shadowOffsetY = F * 0.06;
    if (cat) { const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, k.g[2]); gr.addColorStop(1, k.g[1]); g.fillStyle = gr; }
    else g.fillStyle = color;
    g.beginPath(); cutRect(g, F * 0.12, F * 0.1, W - F * 0.24, H - F * 0.24, seed, F * 0.045); g.fill();
    g.restore();
  }
  if (gate) { // the panel: the category's gradient from its dark end at the cut edge to its light end below the lines
    const y0 = amp * 4, end = Math.min(H, top + textH + GATE_EXT * REF * 0.45), gr = g.createLinearGradient(0, y0, 0, end);
    gr.addColorStop(0, k.g[0]); gr.addColorStop(0.55, k.g[1]); gr.addColorStop(1, k.g[2]);
    g.save();
    // a soft shade above the cut edge, so the panel stands out on a background of its own colors too
    g.shadowColor = k.shade + "aa"; g.shadowBlur = amp * 2.5; g.shadowOffsetY = -amp * 0.4;
    g.fillStyle = gr;
    g.beginPath(); cutRect(g, -40, y0, W + 80, H + 40, seed, amp, { top: true }); g.fill();
    g.restore();
  }
  // the letters on their own layer (title, gate: worn, then put down with a soft shadow); the others straight onto g
  const worn = style === "title" || gate;
  const L = worn ? document.createElement("canvas") : c;
  if (worn) { L.width = W; L.height = H; }
  const t = L.getContext("2d");
  t.textBaseline = "middle";
  // the lines: centered (a gate's: from the column's start edge); typing grows each line from its start edge
  let left = shown, y = top;
  lines.forEach((line, i) => {
    const lh = lhs[i], yc = y + lh / 2 + px[i] * 0.02, lw = widths[i], rtl = isRtl(line);
    y += lh;
    const gs = graphemes(line);
    let j = 0;
    for (let seen = 0; j < gs.length; j++) { if (gs[j] !== " " && ++seen > left) break; }
    left = Math.max(0, left - gs.filter((x) => x !== " ").length);
    const part = j >= gs.length ? line : gs.slice(0, j).join("");
    if (style === "mark" && line.trim()) {
      g.save();
      g.fillStyle = color;
      g.beginPath(); cutRect(g, W / 2 - lw / 2 - F * 0.3, yc - lh * 0.46, lw + F * 0.6, lh * 0.92, seed + i, F * 0.035); g.fill();
      g.restore();
    }
    if (!part.trim()) return;
    t.font = fontAt(px[i]);
    t.direction = rtl ? "rtl" : "ltr";
    t.textAlign = "start";
    const x = gate ? (rtl ? (REF + col) / 2 : (REF - col) / 2) : rtl ? W / 2 + lw / 2 : W / 2 - lw / 2;
    if (style === "plain") {
      t.save();
      t.shadowColor = light(fg) ? "rgba(14,8,22,.85)" : "rgba(255,253,246,.7)"; t.shadowBlur = F * 0.18; t.shadowOffsetY = F * 0.03;
      t.fillStyle = fg; t.fillText(part, x, yc);
      t.restore();
    } else { t.fillStyle = fg; t.fillText(part, x, yc); }
  });
  if (worn) {
    wear(t, 0, top - F * 0.2, W, textH + F * 0.4, F, seed);
    g.save();
    g.shadowColor = gate ? k.shade + "99" : light(fg) ? "rgba(14,8,22,.5)" : "rgba(255,253,246,.45)";
    g.shadowBlur = F * 0.14; g.shadowOffsetY = F * 0.04;
    g.drawImage(L, 0, 0);
    g.restore();
  }
  const out = { key, canvas: c, w: W, h: H, anchor: gate ? top + textH : H / 2 }; // anchor: the y that m.y places
  cache.set(m.id, out);
  return out;
}
