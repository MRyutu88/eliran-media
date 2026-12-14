// Word-timed subtitles (version 13, docs/phone_recording.md, "Cuts, markers and subtitles"): the edit's `subs`
// (edit.js: {words [{w, t, d}], style}) shown a few words at a time, the word being spoken in the "hot" color, drawn on
// top of everything in every editor and render frame (layers.js composite). The words come from the transcript (the
// PC's Whisper through the studio repo, or a project), or are typed and spread over the speech (spreadWords).
// Pages and layout are plain functions, so Node tests run them; drawing needs a 2D context.
import { FONTS } from "./text.js";
import { SUB_STYLE, isCut, takeToOut, allCuts } from "./edit.js";
import { colorsOf, videoCat } from "./look.js";

const GAP_MS = 700;   // a pause longer than this starts a new page
const HOLD_MS = 350;  // a page stays this long after its last word (unless the next one starts first)
const WRAP = 0.9;     // the widest page, as a fraction of the frame width (wider: the font is scaled down)
const SHADE = "rgba(14,8,22,.55)"; // the thin edge under the letters
export const SUB_SPOTS = { top: { name: "למעלה", y: 0.2 }, mid: { name: "באמצע", y: 0.52 }, low: { name: "למטה", y: 0.74 } };
// white and cream, the brand yellow, then the light end of each category's gradient (look.js), then two strong ones
export const SUB_COLORS = ["#FFFDF6", "#FFF6EE", "#FFD23F", "#F2F06B", "#C9F2A0", "#FFE08A", "#FFF3A6", "#FFB6EC", "#FFC4E0", "#FFD98A", "#3DD9C9", "#FF5D8F"];

// The style with the defaults; with the edit, the spoken word's color defaults to the light end of the video's category
export const subStyle = (subs, edit) => {
  const st = { ...SUB_STYLE, ...(subs?.style || {}) }, cat = videoCat(edit);
  if (!subs?.style?.hot && cat) st.hot = colorsOf(cat).hot;
  return st;
};
const words = (subs) => [...(subs?.words || [])].filter((x) => String(x.w || "").trim()).sort((a, b) => a.t - b.t);

// The pages: [{i, from, to, show, words: [{w, t, d, ref}]}] (ref = the word object in subs.words, for editing).
// A page ends after `style.words` words, at a pause over GAP_MS, or after a word that ends a sentence (. ? ! …).
// show = until when it stays: HOLD_MS after its last word, cut short by the next page.
// edit (optional, version 14) = the edit whose cuts apply: a word the output (almost) never plays is left out (a cut
// mistake must not stay in its line; kept < 150 ms, or under half a short word), and a pause is measured on the output
// clock (a cut silence is no pause). A typed word spread over the speech can span a cut and still be heard: it stays.
const cutsOf = (edit) => (allCuts(edit || {}).length || edit?.holds?.length || edit?.order?.length ? edit : null);
const heardIn = (cut, x) => {
  if (!cut) return true;
  const k = takeToOut(cut, x.t + x.d) - takeToOut(cut, x.t);
  return k > 0 ? k >= Math.min(150, x.d / 2) : !isCut(cut, x.t);
};
// Does the output play word x {t, d} (take clock) enough for it to be in a page? The transcript editor (p_words.js, rec 41)
// greys a word that is not and warns when an added or dragged word lands there.
export const wordHeard = (edit, x) => heardIn(cutsOf(edit), x);
export function subPages(subs, edit = null) {
  const cut = cutsOf(edit), out = (t) => (cut ? takeToOut(cut, t) : t);
  const st = subStyle(subs), max = Math.max(1, st.words | 0), pages = [];
  const list = words(subs).filter((x) => heardIn(cut, x));
  let cur = null;
  list.forEach((x) => {
    const prev = cur?.words[cur.words.length - 1];
    const gap = cur ? out(x.t) - out(prev.t + prev.d) : 0; // < 0: the next word plays earlier (a reordered take, version 21)
    const brk = !cur || cur.words.length >= max || gap > GAP_MS || gap < -1 || /[.?!…]["'”׳״]?$/.test(prev.w);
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
const dirOf = (w) => (HEB.test(w) ? "rtl" : LAT.test(w) ? "ltr" : null); // numbers and signs: by their neighbours
const CLOSE = /[.,:;!?…"'”׳״)\]]+$/, OPEN = /^["'“„׳״(\[]+/; // signs that end / open a word
const DIGIT = /\d/;
// The words in visual order with their x (left edge) and width, by the rules of typed text (the Unicode bidi rules,
// word by word). The page reads right to left when it has a Hebrew word (or `dir` says so: the whole transcript is
// Hebrew), even when it starts with an English one ("ai יכול להיות מדהים": "ai" on the right). A run of the other
// direction stays in its own order. A word against the page direction gives its closing signs to the page when the
// run ends with it ("Zootopia 2." in a Hebrew page: the period lands after the whole English run, on its left) and its
// opening signs when the run starts with it ("(AI"); inside the run they stay ("Ghost, of Yotei"). A number after an
// English word joins its run ("Toy Story 5"), otherwise it follows the Hebrew ("פרק 2." drawn ".2"); a word of signs
// only ("-") takes the direction of the words around it, or the page's.
// meas(text) -> width. -> {items: [{word, text, dir, x, wd}], width, dir} (a word can give two or three items).
export function layoutLine(list, meas, space, dir) {
  const strong = list.map((x) => dirOf(x.w));
  const pageDir = dir || (strong.includes("rtl") ? "rtl" : strong.includes("ltr") ? "ltr" : "rtl");
  const res = []; // each word's resolved direction
  let prev = pageDir;
  list.forEach((x, i) => {
    if (strong[i]) { res[i] = prev = strong[i]; return; }
    if (DIGIT.test(x.w)) { res[i] = prev === "ltr" ? "ltr" : "rtl"; if (prev !== "ltr") prev = "rtl"; return; }
    res[i] = null; // signs only: resolved below
  });
  const near = (i, step) => { for (let j = i + step; j >= 0 && j < list.length; j += step) if (res[j]) return res[j]; return pageDir; };
  list.forEach((x, i) => { if (!res[i]) { const a = near(i, -1), b = near(i, 1); res[i] = a === b ? a : pageDir; } });
  const pieces = [];
  list.forEach((x, i) => {
    const d = res[i];
    let text = x.w, head = "", tail = "";
    if (d !== pageDir) {
      const o = near(i, -1) !== d ? text.match(OPEN) : null;
      if (o && o[0].length < text.length) { head = o[0]; text = text.slice(head.length); }
      const c = near(i, 1) !== d ? text.match(CLOSE) : null;
      if (c && c.index > 0) { tail = c[0]; text = text.slice(0, c.index); }
    }
    const sp = i > 0;
    if (head) pieces.push({ word: x, text: head, dir: pageDir, sp });
    pieces.push({ word: x, text, dir: d, sp: sp && !head });
    if (tail) pieces.push({ word: x, text: tail, dir: pageDir, sp: false });
  });
  const runs = [];
  for (const p of pieces) {
    p.wd = meas(p.text);
    const last = runs[runs.length - 1];
    if (last && last.dir === p.dir && p.dir !== pageDir) last.pieces.push(p); // a run against the page direction stays together
    else runs.push({ dir: p.dir, pieces: [p] });
  }
  const gap = (p, i) => (i === 0 || !p.sp ? 0 : space);
  const runW = (r) => r.pieces.reduce((s, p, i) => s + p.wd + gap(p, i), 0);
  const runGap = (r, i) => (i === 0 || !r.pieces[0].sp ? 0 : space);
  const width = runs.reduce((s, r, i) => s + runW(r) + runGap(r, i), 0);
  const items = [];
  let edge = pageDir === "rtl" ? width : 0; // runs go from the page's start edge
  runs.forEach((r, ri) => {
    edge += pageDir === "rtl" ? -runGap(r, ri) : runGap(r, ri);
    const rw = runW(r), left = pageDir === "rtl" ? edge - rw : edge;
    let x = r.dir === "rtl" ? left + rw : left; // inside a run: its own direction
    r.pieces.forEach((p, i) => {
      const item = { word: p.word, text: p.text, dir: p.dir, wd: p.wd };
      if (r.dir === "rtl") { x -= gap(p, i) + p.wd; item.x = x; } else { x += gap(p, i); item.x = x; x += p.wd; }
      items.push(item);
    });
    edge = pageDir === "rtl" ? left : left + rw;
  });
  return { items, width, dir: pageDir };
}

// The direction of the whole transcript: right to left when any word is Hebrew (an English-only page inside it still
// puts its closing period on the left, as typed Hebrew text does). Kept per words array.
const subsDir = new WeakMap();
function transcriptDir(words) {
  if (!subsDir.has(words)) subsDir.set(words, words.some((x) => HEB.test(x.w)) ? "rtl" : null);
  return subsDir.get(words);
}

// Draws the subtitle page of take time t into g (w x h output pixels): Secular One (or the style's font) in the style
// color on a soft dark shadow with a thin dark edge (version 20, the post look; before: a thick ink outline), the spoken
// word in the hot color and a little bigger.
export function drawSubs(g, w, h, edit, t, pages) {
  const subs = edit.subs;
  if (!subs?.words?.length) return;
  const p = pageAt(subs, t, pages || subPages(subs, edit));
  if (!p) return;
  const st = subStyle(subs, edit), font = FONTS[st.font] || FONTS.secular || FONTS.rubik;
  let F = Math.max(8, st.size * w);
  const fontStr = (px) => `${font.weight} ${px}px "${font.family}", system-ui, sans-serif`;
  g.save();
  g.font = fontStr(F);
  const tdir = transcriptDir(subs.words);
  let space = F * 0.3, lay = layoutLine(p.words, (s) => g.measureText(s).width, space, tdir);
  if (lay.width > WRAP * w) { // too wide: one smaller font for the whole page
    F *= WRAP * w / lay.width; g.font = fontStr(F); space = F * 0.3;
    lay = layoutLine(p.words, (s) => g.measureText(s).width, space, tdir);
  }
  const x0 = (w - lay.width) / 2, y = st.y * h;
  g.textBaseline = "middle"; g.textAlign = "left"; g.lineJoin = "round"; g.direction = "ltr";
  for (const { word, text, dir, x, wd } of lay.items) {
    const hot = t >= word.t && t < word.t + Math.max(word.d, 1), cx = x0 + x + wd / 2, k = hot ? 1.08 : 1;
    g.save();
    g.translate(cx, y); g.scale(k, k);
    g.direction = dir; g.textAlign = "center"; // a sign-only word ("2.") in the page's direction: ".2" in Hebrew
    g.shadowColor = "rgba(14,8,22,.8)"; g.shadowBlur = F * 0.3; g.shadowOffsetY = F * 0.05;
    g.lineWidth = F * 0.09; g.strokeStyle = SHADE;
    g.strokeText(text, 0, F * 0.03);
    g.shadowColor = "transparent";
    g.fillStyle = hot ? st.hot : st.color;
    g.fillText(text, 0, F * 0.03);
    g.restore();
  }
  g.restore();
}
