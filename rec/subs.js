// Word-timed subtitles (version 13, docs/phone_recording.md, "Cuts, markers and subtitles"): the edit's `subs`
// (edit.js: {words [{w, t, d}], style}) shown a few words at a time, the word being spoken in the "hot" color, drawn on
// top of everything in every editor and render frame (layers.js composite). The words come from the transcript (the
// PC's Whisper through the studio repo, or a project), or are typed and spread over the speech (spreadWords).
// Pages and layout are plain functions, so Node tests run them; drawing needs a 2D context.
import { FONTS } from "./text.js?v=13";
import { SUB_STYLE } from "./edit.js?v=13";

const GAP_MS = 700;   // a pause longer than this starts a new page
const HOLD_MS = 350;  // a page stays this long after its last word (unless the next one starts first)
const WRAP = 0.9;     // the widest page, as a fraction of the frame width (wider: the font is scaled down)
const INK = "#16101C";
export const SUB_SPOTS = { top: { name: "למעלה", y: 0.2 }, mid: { name: "באמצע", y: 0.52 }, low: { name: "למטה", y: 0.74 } };
export const SUB_COLORS = ["#FFF6EE", "#FFD23F", "#3DD9C9", "#FF8FCF", "#A6E35A", "#E8456B", "#FFFFFF"];

export const subStyle = (subs) => ({ ...SUB_STYLE, ...(subs?.style || {}) });
const words = (subs) => [...(subs?.words || [])].filter((x) => String(x.w || "").trim()).sort((a, b) => a.t - b.t);

// The pages: [{i, from, to, show, words: [{w, t, d, ref}]}] (ref = the word object in subs.words, for editing).
// A page ends after `style.words` words, at a pause over GAP_MS, or after a word that ends a sentence (. ? ! …).
// show = until when it stays: HOLD_MS after its last word, cut short by the next page.
export function subPages(subs) {
  const st = subStyle(subs), max = Math.max(1, st.words | 0), list = words(subs), pages = [];
  let cur = null;
  list.forEach((x) => {
    const prev = cur?.words[cur.words.length - 1];
    const brk = !cur || cur.words.length >= max || x.t - (prev.t + prev.d) > GAP_MS || /[.?!…]["'”׳״]?$/.test(prev.w);
    if (brk) { cur = { i: pages.length, from: x.t, to: x.t + x.d, words: [] }; pages.push(cur); }
    cur.words.push({ ...x, ref: x });
    cur.to = Math.max(cur.to, x.t + x.d);
  });
  pages.forEach((p, i) => { p.show = Math.min(p.to + HOLD_MS, pages[i + 1]?.from ?? Infinity); });
  return pages;
}
// The page on screen at take time t, or null.
export function pageAt(subs, t, pages = subPages(subs)) {
  for (const p of pages) { if (t < p.from) return null; if (t < p.show) return p; }
  return null;
}

// Typed text spread over the speech ranges [{from, to}] (take ms) in order, each word's share by its length:
// a fallback when there is no transcript. -> [{w, t, d}].
export function spreadWords(text, ranges) {
  const ws = String(text || "").split(/\s+/).filter(Boolean), total = ranges.reduce((s, r) => s + Math.max(0, r.to - r.from), 0);
  if (!ws.length || total <= 0) return [];
  const weight = ws.map((w) => w.length + 2), sum = weight.reduce((a, b) => a + b, 0);
  const at = (ms) => { // speech ms -> take ms
    for (const r of ranges) { const n = r.to - r.from; if (ms <= n) return r.from + ms; ms -= n; }
    return ranges[ranges.length - 1].to;
  };
  let acc = 0;
  return ws.map((w, i) => {
    const a = acc; acc += weight[i] / sum * total;
    const t = at(a), end = at(acc - 1);
    return { w, t: Math.round(t), d: Math.max(80, Math.round(end - t)) };
  });
}

// ---- drawing ------------------------------------------------------------------------------------------------
const HEB = /[֐-׿יִ-ﭏ]/, LAT = /[A-Za-zÀ-ɏ]/;
const dirOf = (w) => (HEB.test(w) ? "rtl" : LAT.test(w) ? "ltr" : null); // numbers and signs follow the page
// The words in visual order with their x (left edge) and width: runs of the other direction stay in their own order.
// meas(word) -> width. -> {items: [{word, x, wd}], width}
export function layoutLine(list, meas, space) {
  const pageDir = list.map((x) => dirOf(x.w)).find(Boolean) || "rtl";
  const runs = [];
  for (const x of list) {
    const d = dirOf(x.w) || pageDir, last = runs[runs.length - 1];
    if (last && last.dir === d && d !== pageDir) last.words.push(x); // a run against the page direction stays together
    else runs.push({ dir: d, words: [x] });
  }
  const wd = new Map(list.map((x) => [x, meas(x.w)]));
  const runW = (r) => r.words.reduce((s, x) => s + wd.get(x), 0) + space * (r.words.length - 1);
  const width = runs.reduce((s, r) => s + runW(r), 0) + space * (runs.length - 1);
  const items = [];
  let edge = pageDir === "rtl" ? width : 0; // runs go from the page's start edge
  for (const r of runs) {
    const rw = runW(r), left = pageDir === "rtl" ? edge - rw : edge;
    let x = r.dir === "rtl" ? left + rw : left; // inside a run: its own direction
    for (const word of r.words) {
      const w = wd.get(word);
      if (r.dir === "rtl") { x -= w; items.push({ word, x, wd: w }); x -= space; } else { items.push({ word, x, wd: w }); x += w + space; }
    }
    edge = pageDir === "rtl" ? left - space : left + rw + space;
  }
  return { items, width };
}

// Draws the subtitle page of take time t into g (w x h output pixels): Rubik (or the style's font) in the style color
// with an ink outline, the spoken word in the hot color and a little bigger.
export function drawSubs(g, w, h, edit, t, pages) {
  const subs = edit.subs;
  if (!subs?.words?.length) return;
  const p = pageAt(subs, t, pages);
  if (!p) return;
  const st = subStyle(subs), font = FONTS[st.font] || FONTS.rubik;
  let F = Math.max(8, st.size * w);
  const fontStr = (px) => `${font.weight} ${px}px "${font.family}", system-ui, sans-serif`;
  g.save();
  g.font = fontStr(F);
  let space = F * 0.3, lay = layoutLine(p.words, (s) => g.measureText(s).width, space);
  if (lay.width > WRAP * w) { // too wide: one smaller font for the whole page
    F *= WRAP * w / lay.width; g.font = fontStr(F); space = F * 0.3;
    lay = layoutLine(p.words, (s) => g.measureText(s).width, space);
  }
  const x0 = (w - lay.width) / 2, y = st.y * h;
  g.textBaseline = "middle"; g.textAlign = "left"; g.lineJoin = "round"; g.direction = "ltr";
  for (const { word, x, wd } of lay.items) {
    const hot = t >= word.t && t < word.t + Math.max(word.d, 1), cx = x0 + x + wd / 2, k = hot ? 1.08 : 1;
    g.save();
    g.translate(cx, y); g.scale(k, k);
    g.direction = dirOf(word.w) === "rtl" ? "rtl" : "ltr"; g.textAlign = "center";
    g.lineWidth = F * 0.2; g.strokeStyle = INK;
    g.strokeText(word.w, 0, F * 0.03);
    g.fillStyle = hot ? st.hot : st.color;
    g.fillText(word.w, 0, F * 0.03);
    g.restore();
  }
  g.restore();
}
