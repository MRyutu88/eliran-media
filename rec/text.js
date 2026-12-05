// Text and titles on the editor's frames (version 10, docs/phone_recording.md, "Text and titles"). A text item is drawn
// once into its own canvas (cached) at a fixed reference width, then placed on every frame by layers.js like an image:
// center x/y, rotation, the enter/leave animation. Its size is the font size as a fraction of the frame width (`size`),
// so a longer text gets wider, not smaller; lines wider than WRAP of the frame wrap at spaces.
// Fonts: the brand pair (Karantina for titles, Rubik for the body) and two more, local copies of the Google Fonts
// subsets (SIL Open Font License) in fonts/, loaded with the FontFace API (no CSS), so the render never waits on a CDN.
// Hebrew is drawn right to left (canvas direction "rtl" per line when the line starts with a Hebrew letter).
const V = "15";
export const REF = 1080; // the text canvas is drawn for a frame this wide, then scaled to the output
const WRAP = 0.88;       // the widest line, as a fraction of the frame width

export const FONTS = {
  karantina: { name: "קרנטינה", family: "Karantina", weight: 700, file: "karantina", line: 0.92 },
  rubik: { name: "רוביק", family: "Rubik", weight: 800, file: "rubik", line: 1.18, range: "300 900" },
  suez: { name: "סואץ", family: "Suez One", weight: 400, file: "suez-one", line: 1.2 },
  fredoka: { name: "פרדוקה", family: "Fredoka", weight: 700, file: "fredoka", line: 1.15, range: "300 700" },
};
export const TEXT_STYLES = {
  title: { name: "כותרת", font: "karantina", color: "#FFF6EE", size: 0.15 },  // fill + thick ink outline + hard shadow
  box: { name: "תיבה", font: "rubik", color: "#E8456B", size: 0.065 },        // one rounded box around the block
  mark: { name: "מרקר", font: "rubik", color: "#FFD23F", size: 0.065 },       // a highlight behind each line
  plain: { name: "רגיל", font: "rubik", color: "#FFF6EE", size: 0.06 },       // fill + soft shadow
};
export const TEXT_COLORS = [
  { name: "קרם", color: "#FFF6EE" }, { name: "צהוב", color: "#FFD23F" }, { name: "פטל", color: "#E8456B" },
  { name: "ורוד", color: "#FF8FCF" }, { name: "טורקיז", color: "#3DD9C9" }, { name: "ירוק ליים", color: "#A6E35A" },
  { name: "סגול", color: "#C77DFF" }, { name: "אפרסק", color: "#F6B48A" }, { name: "דיו", color: "#16101C" },
  { name: "לבן", color: "#FFFFFF" },
];
const INK = "#16101C", CREAM = "#FFF6EE";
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
  const key = JSON.stringify([m.text, m.style, m.font, m.color, m.size, shown >= total ? -1 : shown, fontsGen]);
  const hit = cache.get(m.id);
  if (hit && hit.key === key) return hit;
  const font = fontOf(m), style = styleOf(m), color = m.color || TEXT_STYLES[style].color;
  const F = Math.max(8, (m.size || TEXT_STYLES[style].size) * REF), lh = F * font.line;
  const fontStr = `${font.weight} ${F}px "${font.family}", system-ui, sans-serif`;
  const meas = (hit?.canvas || document.createElement("canvas")).getContext("2d");
  meas.font = fontStr;
  const lines = wrapLines(meas, String(m.text || " ").trim() || " ", WRAP * REF);
  const widths = lines.map((l) => meas.measureText(l).width);
  const maxW = Math.max(1, ...widths);
  // room around the glyphs: outline + shadow (title), the box padding (box/mark), the shadow blur (plain)
  const padX = style === "title" ? F * 0.14 : style === "plain" ? F * 0.25 : F * 0.42;
  const padY = style === "title" ? F * 0.16 : style === "plain" ? F * 0.25 : F * 0.26;
  const W = Math.ceil(maxW + 2 * padX + F * 0.1), H = Math.ceil(lines.length * lh + 2 * padY + F * 0.1);
  const c = hit?.canvas || document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.clearRect(0, 0, W, H);
  g.font = fontStr; // (meas may be this same context, reset by the resize above)
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const fg = style === "box" || style === "mark" ? (light(color) ? INK : CREAM) : color;
  if (style === "box") {
    g.save();
    g.shadowColor = "rgba(22,16,28,.45)"; g.shadowBlur = F * 0.25; g.shadowOffsetY = F * 0.06;
    g.fillStyle = color;
    g.beginPath(); g.roundRect(F * 0.05, F * 0.03, W - F * 0.1, H - F * 0.13, F * 0.32); g.fill();
    g.restore();
  }
  // the lines: centered; typing grows each line from its start edge (right for Hebrew), so nothing jumps
  let left = shown;
  lines.forEach((line, i) => {
    const y = padY + lh * (i + 0.5) + F * 0.02, lw = widths[i], rtl = isRtl(line);
    const gs = graphemes(line);
    let k = 0;
    for (let seen = 0; k < gs.length; k++) { if (gs[k] !== " " && ++seen > left) break; }
    left = Math.max(0, left - gs.filter((x) => x !== " ").length);
    const part = k >= gs.length ? line : gs.slice(0, k).join("");
    if (style === "mark" && line.trim()) {
      g.save();
      g.fillStyle = color;
      g.beginPath(); g.roundRect(W / 2 - lw / 2 - F * 0.3, y - lh * 0.48, lw + F * 0.6, lh * 0.96, F * 0.18); g.fill();
      g.restore();
    }
    if (!part.trim()) return;
    g.direction = rtl ? "rtl" : "ltr";
    g.textAlign = "start";
    const x = rtl ? W / 2 + lw / 2 : W / 2 - lw / 2;
    if (style === "title") {
      g.save();
      g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = F * 0.16;
      g.strokeText(part, x + F * 0.05, y + F * 0.06); g.fillText(part, x + F * 0.05, y + F * 0.06); // hard shadow
      g.strokeText(part, x, y);
      g.restore();
      g.fillStyle = fg; g.fillText(part, x, y);
    } else if (style === "plain") {
      g.save();
      g.shadowColor = light(fg) ? "rgba(22,16,28,.85)" : "rgba(255,246,238,.7)"; g.shadowBlur = F * 0.18; g.shadowOffsetY = F * 0.03;
      g.fillStyle = fg; g.fillText(part, x, y);
      g.restore();
    } else { g.fillStyle = fg; g.fillText(part, x, y); }
  });
  const out = { key, canvas: c, w: W, h: H };
  cache.set(m.id, out);
  return out;
}
