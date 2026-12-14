// Text and titles on the editor's frames (version 10, docs/phone_recording.md, "Text and titles"). A text item is drawn
// once into its own canvas (cached) at a fixed reference width, then placed on every frame by layers.js like an image:
// center x/y, rotation, the enter/leave animation. Its size is the font size as a fraction of the frame width (`size`),
// so a longer text gets wider, not smaller; lines wider than WRAP of the frame wrap at spaces.
// The look (version 20, user 06.12) is the "שער צבעוני" post's (look.js): white Karantina with a lightly worn print and a
// soft shadow, boxes with a hand-cut edge in the category gradient, and "gate" = the post's panel itself.
// Fonts: Karantina for titles, Secular One for the rest (the user's pick for subtitles, 06.12), and ten more (12 in all since 14.12), local copies of the Google Fonts
// subsets (SIL Open Font License) in fonts/, loaded with the FontFace API (no CSS), so the render never waits on a CDN.
// Hebrew is drawn right to left (canvas direction "rtl" per line when the line starts with a Hebrew letter).
import { CATS, DEFAULT_CAT, WHITE, DARK_TEXT, colorsOf, cutRect, wear, seedOf } from "./look.js";
const V = "23"; // the font files' own version (fonts/): bump only when they change, not on each publish
export const REF = 1080; // the text canvas is drawn for a frame this wide, then scaled to the output
const WRAP = 0.88;       // the widest line, as a fraction of the frame width

export const FONTS = {
  karantina: { name: "קרנטינה", family: "Karantina", weight: 700, file: "karantina", line: 0.92, chip: "19px" },
  secular: { name: "סקולר", family: "Secular One", weight: 400, file: "secular-one", line: 1.2 },
  rubik: { name: "רוביק", family: "Rubik", weight: 800, file: "rubik", line: 1.18, range: "300 900" },
  suez: { name: "סואץ", family: "Suez One", weight: 400, file: "suez-one", line: 1.2 },
  fredoka: { name: "פרדוקה", family: "Fredoka", weight: 700, file: "fredoka", line: 1.15, range: "300 700" },
  // 14.12, the user's pick from the specimen sheet (all OFL, one weight each; brand/fonts.md). chip = the picker
  // button's font size, for the narrow faces
  handjet: { name: "הנדג'ט", family: "Handjet", weight: 700, file: "handjet", line: 1.05, chip: "19px" },
  bona: { name: "בונה נובה", family: "Bona Nova", weight: 700, file: "bona-nova", line: 1.15 },
  cascadia: { name: "קסקדיה", family: "Cascadia Code", weight: 700, file: "cascadia-code", line: 1.2 },
  amatic: { name: "אמטיק", family: "Amatic SC", weight: 700, file: "amatic-sc", line: 1.0, chip: "21px" },
  mplus: { name: "אם-פלוס", family: "M PLUS Rounded 1c", weight: 800, file: "m-plus-rounded-1c", line: 1.2 },
  lunasima: { name: "לונסימה", family: "Lunasima", weight: 700, file: "lunasima", line: 1.2 },
  miriam: { name: "מרים", family: "Miriam Libre", weight: 700, file: "miriam-libre", line: 1.15 },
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
// A line with any Hebrew letter (or no letters) reads right to left, also when it starts with English ("AI ...").
const isRtl = (s) => /[֐-׿יִ-ﭏ]/.test(s) || !/[A-Za-zÀ-ɏ]/.test(s);
const fontOf = (m) => FONTS[m.font] || FONTS[TEXT_STYLES[m.style]?.font] || FONTS.rubik;
const styleOf = (m) => (TEXT_STYLES[m.style] ? m.style : "title");
// Session 8 (docs/upgrade_plan.md): the alignment of the lines in a text, `align`: "right" | "center" | "left" | absent
// (absent = as before: centered, a gate's lines from the start edge of its column)
export const ALIGNS = [["right", "ימין"], ["center", "מרכז"], ["left", "שמאל"]];
const alignOf = (m) => (m.align === "right" || m.align === "left" || m.align === "center" ? m.align : null);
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
// The boxes of the letters of one line (version 22), in the visual order the canvas draws them: the line split into
// runs of one direction (Hebrew right to left, Latin letters and digits left to right; spaces and marks take the
// direction around them), each run placed from the line's start edge x. -> {out: [{x0, x1, ch, i, word, dir}], word, li}
// with i = the letter's place in reading order over the whole text (spaces not counted), word = the word's.
const RTL_CH = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/, LTR_CH = /[\p{L}\p{N}]/u;
function glyphBoxes(t, gs, x, rtl, word, li) {
  const base = rtl ? "r" : "l", d0 = gs.map((ch) => (RTL_CH.test(ch) ? "r" : LTR_CH.test(ch) ? "l" : "n"));
  const d = d0.map((v, i) => {
    if (v !== "n") return v;
    let a = i - 1; while (a >= 0 && d0[a] === "n") a--;
    let b = i + 1; while (b < d0.length && d0[b] === "n") b++;
    const L = a >= 0 ? d0[a] : base, R = b < d0.length ? d0[b] : base;
    return L === R ? L : base;
  });
  const runs = [];
  d.forEach((v, i) => { const r = runs[runs.length - 1]; if (r && r.dir === v) r.end = i + 1; else runs.push({ dir: v, start: i, end: i + 1 }); });
  const W = (a, b) => t.measureText(gs.slice(a, b).join("")).width;
  const out = [];
  let w = word, inWord = false;
  const wordOf = []; // the word of every letter, in reading order
  for (let i = 0; i < gs.length; i++) {
    if (gs[i] === " ") { if (inWord) { w++; inWord = false; } wordOf.push(-1); continue; }
    inWord = true; wordOf.push(w);
  }
  const lastWord = inWord ? w : w - 1;
  const idx = []; // reading-order index of each letter
  for (let i = 0; i < gs.length; i++) idx.push(gs[i] === " " ? -1 : li++);
  for (const r of runs) {
    const off = W(0, r.start), rw = W(r.start, r.end);
    const left = rtl ? x - off - rw : x + off; // the run's left edge on the canvas
    for (let j = r.start; j < r.end; j++) {
      if (gs[j] === " ") continue;
      const p = W(r.start, j), cw = W(r.start, j + 1) - p;
      const x0 = r.dir === "r" ? left + rw - p - cw : left + p;
      out.push({ x0, x1: x0 + cw, ch: gs[j], i: idx[j], word: wordOf[j], dir: r.dir });
    }
  }
  return { out, word: Math.max(word, lastWord), li };
}
// The slices of the letters canvas: every letter gets the part of its line from halfway to the letter before to
// halfway to the next one (the first and last reach the canvas edges), so the slices cover the canvas exactly once and
// a letter's shadow and worn edges move with it. Lines split halfway between them. Also each word's center.
function sliceGlyphs(glyphs, W, H) {
  const lines = new Map();
  for (const g of glyphs) { if (!lines.has(g.line)) lines.set(g.line, []); lines.get(g.line).push(g); }
  const keys = [...lines.keys()].sort((a, b) => a - b);
  keys.forEach((k, n) => {
    const row = lines.get(k).sort((a, b) => a.x0 - b.x0);
    const top = n === 0 ? 0 : (lines.get(keys[n - 1])[0].y1 + row[0].y0) / 2, bottom = n === keys.length - 1 ? H : (row[0].y1 + lines.get(keys[n + 1])[0].y0) / 2;
    row.forEach((g, j) => {
      g.sx0 = j === 0 ? 0 : (row[j - 1].x1 + g.x0) / 2;
      g.sx1 = j === row.length - 1 ? W : (g.x1 + row[j + 1].x0) / 2;
      g.sy0 = top; g.sy1 = bottom;
    });
  });
  const words = [];
  for (const g of glyphs) {
    const w = words[g.word] || (words[g.word] = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
    w.x0 = Math.min(w.x0, g.x0); w.x1 = Math.max(w.x1, g.x1); w.y0 = Math.min(w.y0, g.y0); w.y1 = Math.max(w.y1, g.y1);
  }
  for (const w of words) if (w) { w.cx = (w.x0 + w.x1) / 2; w.cy = (w.y0 + w.y1) / 2; }
  glyphs.sort((a, b) => a.i - b.i);
  return { glyphs, words: words.map((w) => w || { cx: W / 2, cy: H / 2 }) };
}
// Texts drawn letter by letter (version 22): the "words" and "scramble" entries and the "wave" / "jitter" motions.
export const LETTER_ANIMS = ["words", "scramble"], LETTER_IDLES = ["wave", "jitter"];
export const lettersOf = (m) => LETTER_ANIMS.includes(m.anim) || LETTER_IDLES.includes(m.idle);
export function textCanvas(m, n = Infinity) {
  const total = charCount(m), shown = Math.min(total, n);
  const split = lettersOf(m) && shown >= total; // the letters on their own canvas, with a box each (fx.js, layers.js)
  const style = styleOf(m), cat = CATS[m.cat] ? m.cat : null;
  const align = alignOf(m);
  const key = JSON.stringify([m.text, m.style, m.font, m.color, m.size, cat, shown >= total ? -1 : shown, fontsGen, split, align]);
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
  // split (version 22, letter effects): the letters on a canvas of their own (fg), with a box per letter (glyphs)
  const fgc = split ? (hit?.fg || document.createElement("canvas")) : c;
  if (split) { fgc.width = W; fgc.height = H; }
  const glyphs = split ? [] : null;
  let word = 0, li = 0;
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
  const L = worn ? document.createElement("canvas") : fgc;
  if (worn) { L.width = W; L.height = H; }
  const t = L.getContext("2d");
  t.textBaseline = "middle";
  // the lines: centered (a gate's: from the column's start edge); typing grows each line from its start edge.
  // m.align (session 8): "right" / "left" / "center" puts the lines at that edge of the text block (a gate: of its column)
  const area = gate ? [(REF - col) / 2, (REF + col) / 2] : [W / 2 - maxW / 2, W / 2 + maxW / 2];
  let left = shown, y = top;
  lines.forEach((line, i) => {
    const lh = lhs[i], yc = y + lh / 2 + px[i] * 0.02, lw = widths[i], rtl = isRtl(line);
    y += lh;
    const gs = graphemes(line);
    let j = 0;
    for (let seen = 0; j < gs.length; j++) { if (gs[j] !== " " && ++seen > left) break; }
    left = Math.max(0, left - gs.filter((x) => x !== " ").length);
    const part = j >= gs.length ? line : gs.slice(0, j).join("");
    // where the line starts: its left edge, then the x the text is drawn from (the start edge: the right one for Hebrew)
    const edge = align === "left" ? area[0] : align === "right" ? area[1] - lw : (area[0] + area[1]) / 2 - lw / 2;
    const lineLeft = gate && !align ? (rtl ? (REF + col) / 2 - lw : (REF - col) / 2) : edge;
    if (style === "mark" && line.trim()) {
      g.save();
      g.fillStyle = color;
      g.beginPath(); cutRect(g, lineLeft - F * 0.3, yc - lh * 0.46, lw + F * 0.6, lh * 0.92, seed + i, F * 0.035); g.fill();
      g.restore();
    }
    if (!part.trim()) { if (glyphs && i < lines.length - 1) word++; return; }
    t.font = fontAt(px[i]);
    t.direction = rtl ? "rtl" : "ltr";
    t.textAlign = "start";
    const x = rtl ? lineLeft + lw : lineLeft;
    if (glyphs) {
      const r = glyphBoxes(t, gs, x, rtl, word, li);
      for (const q of r.out) glyphs.push({ ...q, yc, y0: y - lh, y1: y, px: px[i], font: t.font, fill: fg, line: i });
      word = r.word + 1; li = r.li;
    }
    if (style === "plain") {
      t.save();
      t.shadowColor = light(fg) ? "rgba(14,8,22,.85)" : "rgba(255,253,246,.7)"; t.shadowBlur = F * 0.18; t.shadowOffsetY = F * 0.03;
      t.fillStyle = fg; t.fillText(part, x, yc);
      t.restore();
    } else { t.fillStyle = fg; t.fillText(part, x, yc); }
  });
  if (worn) {
    wear(t, 0, top - F * 0.2, W, textH + F * 0.4, F, seed);
    const g2 = fgc.getContext("2d");
    g2.save();
    g2.shadowColor = gate ? k.shade + "99" : light(fg) ? "rgba(14,8,22,.5)" : "rgba(255,253,246,.45)";
    g2.shadowBlur = F * 0.14; g2.shadowOffsetY = F * 0.04;
    g2.drawImage(L, 0, 0);
    g2.restore();
  }
  const out = { key, canvas: c, w: W, h: H, anchor: gate ? top + textH : H / 2 }; // anchor: the y that m.y places
  if (glyphs) Object.assign(out, sliceGlyphs(glyphs, W, H), { fg: fgc });
  cache.set(m.id, out);
  return out;
}
