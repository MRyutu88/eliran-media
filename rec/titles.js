// Title presets (version 23, docs/phone_recording.md, "Title presets and sound effects"): "⭐ כותרות" in the editor puts
// a ready title at the playhead in one tap: a text (all its fields: style, font, color, entry, motion, particles...)
// plus the screen effects and sounds that go with it, each at its own offset from the title's start. After that they
// are ordinary items: every field can be changed. "⭐ שמור ככותרת מוכנה" on a text saves it back as a preset, with the
// effects and sounds that start while it is on screen.
// A preset: {name, at, icon?, text: {text, dur, style, font, color, cat?, size, x, y, rot, anim, dir?, out?, idle?,
//   idleAmt?, pin?, pout?, layer}, fx: [{type, at, dur, strength, dir?}], sfx: [{snd, at, vol}]}  (at = ms after the start)
// Kept in localStorage: {version: 1, list, deleted: [{name, at}]}; the built-in ones (BUILTIN) show unless the user
// saved one with the same name (that one wins) or deleted it. Synced through the studio repo as titles.json, merged by
// name, the newest change wins (studio.js, the same idea as the motion presets).
import { newId, EFFECTS } from "./edit.js";
import { SOUNDS } from "./sfx.js";

export const TITLES_FILE = "eliran-title-presets";
const TKEY = "eliran-rec-titles";
const T = (o) => ({ x: 0.5, rot: 0, layer: "front", ...o });
export const BUILTIN = [
  { name: "ספוילר", icon: "🚨", text: T({ text: "ספוילר!", dur: 2500, style: "box", font: "secular", color: "#FFD23F", size: 0.11, y: 0.3, rot: -4,
      anim: "stamp", idle: "pulse", idleAmt: 0.5, pin: "puff" }),
    fx: [{ type: "shake", at: 260, dur: 600, strength: 1 }], sfx: [{ snd: "alarm", at: 0, vol: 0.55 }, { snd: "boom", at: 260, vol: 0.8 }] },
  { name: "נודרררר", icon: "🤓", text: T({ text: "נודרררר", dur: 2500, style: "title", font: "fredoka", color: "#FFD23F", size: 0.14, y: 0.22,
      anim: "scramble", idle: "wave", idleAmt: 1, pin: "stars" }),
    fx: [{ type: "glitch", at: 0, dur: 600, strength: 1 }], sfx: [{ snd: "bleeps", at: 0, vol: 0.7 }] },
  { name: "וווייי", icon: "😱", text: T({ text: "וווייי", dur: 2500, style: "title", font: "karantina", color: "#FFFFFF", size: 0.22, y: 0.24,
      anim: "drop", idle: "jitter", idleAmt: 1, pout: "puff" }),
    fx: [{ type: "punch", at: 0, dur: 600, strength: 1 }, { type: "shake", at: 560, dur: 600, strength: 0.5 }], sfx: [{ snd: "slide", at: 0, vol: 0.8 }] },
  { name: "רגע, מה?!", icon: "🤨", text: T({ text: "רגע, מה?!", dur: 2200, style: "title", font: "karantina", color: "#FFFFFF", size: 0.17, y: 0.2, rot: 3,
      anim: "stamp", idle: "float", idleAmt: 0.5 }),
    fx: [{ type: "impact", at: 0, dur: 300, strength: 1 }], sfx: [{ snd: "scratch", at: 0, vol: 0.8 }] },
  { name: "סיכום שבועי", icon: "📅", text: T({ text: "סיכום שבועי", dur: 3500, style: "gate", font: "karantina", color: "#FFFFFF", size: 0.12, y: 0.93,
      anim: "words" }),
    fx: [{ type: "speed", at: 0, dur: 900, strength: 0.5 }], sfx: [{ snd: "whoosh", at: 0, vol: 0.7 }, { snd: "ding", at: 700, vol: 0.5 }] },
  { name: "דעה", icon: "💬", text: T({ text: "הדעה שלי", dur: 3000, style: "mark", font: "secular", color: "#FFD23F", size: 0.075, y: 0.14,
      anim: "type", idle: "float", idleAmt: 0.5 }),
    fx: [], sfx: [{ snd: "typing", at: 0, vol: 0.6 }] },
  // version 35 (the user, 13.12): a huge SLOP sliding left to right, slime green, over speed lines, with a deep echoing "SLOP"
  { name: "SLOP", icon: "🤢", text: T({ text: "SLOP", dur: 3000, style: "title", font: "rubik", color: "#8FD63F", size: 0.3, y: 0.42, rot: -3,
      anim: "slide", dir: "left", out: "fade", idle: "drift", idleAmt: 1.5, pin: "puff", pout: "puff" }),
    fx: [{ type: "impact", at: 0, dur: 200, strength: 1 }, { type: "shake", at: 0, dur: 700, strength: 0.8 },
         { type: "speed", at: 0, dur: 3000, strength: 0.6 }, { type: "glitch", at: 2500, dur: 450, strength: 0.6 }],
    sfx: [{ snd: "slop", at: 0, vol: 1 }] },
];
const BUILTIN_NAMES = new Set(BUILTIN.map((p) => p.name));
export const isBuiltin = (name) => BUILTIN_NAMES.has(name);

// ---- checking (what is read from localStorage or the repo) ------------------------------------------------------
const TEXT_KEYS = ["text", "dur", "style", "font", "color", "cat", "size", "x", "y", "rot", "anim", "dir", "out", "idle", "idleAmt", "pin", "pout", "layer", "align"];
const pname = (n) => (typeof n === "string" ? n.trim().slice(0, 30) : "");
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
function checkOne(p) {
  const name = pname(p?.name);
  if (!name || !p.text || typeof p.text !== "object") return null;
  const text = {};
  for (const k of TEXT_KEYS) if (p.text[k] !== undefined && p.text[k] !== null) text[k] = p.text[k];
  text.text = String(text.text ?? name).slice(0, 200);
  text.dur = Math.max(500, Math.min(20000, num(text.dur, 3000)));
  if (typeof text.style !== "string") return null;
  const fx = (Array.isArray(p.fx) ? p.fx : []).filter((e) => EFFECTS[e?.type]).slice(0, 8)
    .map((e) => ({ type: e.type, at: Math.max(0, num(e.at, 0)), dur: Math.max(100, num(e.dur, EFFECTS[e.type].dur)), strength: num(e.strength, 1), ...(e.dir ? { dir: e.dir } : {}) }));
  const sfx = (Array.isArray(p.sfx) ? p.sfx : []).filter((s) => typeof s?.snd === "string" && (SOUNDS[s.snd] || s.snd.startsWith("media:"))).slice(0, 8)
    .map((s) => ({ snd: s.snd, at: Math.max(0, num(s.at, 0)), vol: Math.max(0, Math.min(1.5, num(s.vol, 0.8))), ...(s.name ? { name: String(s.name).slice(0, 30) } : {}) }));
  return { name, at: num(p.at, 0), ...(p.icon ? { icon: String(p.icon).slice(0, 4) } : {}), text, fx, sfx };
}
export function checkTitles(p) {
  const out = { version: 1, list: [], deleted: [] };
  if (!p || typeof p !== "object") return out;
  for (const x of Array.isArray(p.list) ? p.list : []) {
    const c = checkOne(x);
    if (c && !out.list.some((y) => y.name === c.name)) out.list.push(c);
  }
  const graves = new Map();
  for (const d of Array.isArray(p.deleted) ? p.deleted : []) {
    const name = pname(d?.name), at = num(d?.at, 0);
    if (name && at > (graves.get(name) || 0)) graves.set(name, at);
  }
  out.deleted = [...graves].filter(([n]) => !out.list.some((y) => y.name === n && y.at >= graves.get(n))).map(([name, at]) => ({ name, at })).slice(-200);
  return out;
}
export function loadTitles() { try { return checkTitles(JSON.parse(localStorage.getItem(TKEY))); } catch { return checkTitles(null); } }
export function saveTitles(p) { try { localStorage.setItem(TKEY, JSON.stringify(p)); return true; } catch { return false; } }
export const sharedTitles = (p) => ({ format: TITLES_FILE, ...checkTitles(p) });
export const sameTitles = (a, b) => JSON.stringify(checkTitles(a)) === JSON.stringify(checkTitles(b));
// per name the newest change (an entry or a deletion) wins; a tie goes to the larger JSON, so both devices agree
export function mergeTitles(mine, theirs) {
  const a = checkTitles(mine), b = checkTitles(theirs), best = new Map();
  const offer = (name, at, entry) => {
    const cur = best.get(name), k = (e) => (e ? JSON.stringify(e) : "");
    if (!cur || at > cur.at || (at === cur.at && k(entry) > k(cur.entry))) best.set(name, { at, entry });
  };
  for (const p of [...a.list, ...b.list]) offer(p.name, p.at, p);
  for (const d of [...a.deleted, ...b.deleted]) offer(d.name, d.at, null);
  const names = [...new Set([...a.list, ...b.list].map((p) => p.name))];
  return checkTitles({ list: names.map((n) => best.get(n).entry).filter(Boolean),
    deleted: [...best].filter(([, v]) => !v.entry).map(([name, v]) => ({ name, at: v.at })) });
}

// The presets the panel shows: the built-in ones (or the user's version of them) in their order, then the user's own.
// -> [{...preset, builtin: bool, changed: bool}]
export function shownTitles(store) {
  const mine = new Map(store.list.map((p) => [p.name, p])), gone = new Set(store.deleted.map((d) => d.name));
  const out = [];
  for (const b of BUILTIN) {
    if (mine.has(b.name)) { const m = mine.get(b.name); out.push({ ...m, builtin: true, changed: !sameAsBuiltin(m, b) }); }
    else if (!gone.has(b.name)) out.push({ ...b, builtin: true, changed: false });
  }
  for (const p of store.list) if (!isBuiltin(p.name)) out.push({ ...p, builtin: false, changed: false });
  return out;
}
const strip = (p) => { const c = checkOne({ ...p, at: 0 }); return c && JSON.stringify(c); };
const sameAsBuiltin = (p, b) => strip(p) === strip(b);
// how many built-in ones are deleted or changed (then the panel offers "↺ להחזיר את המקוריות")
export const hiddenBuiltins = (store) => BUILTIN.filter((b) => store.deleted.some((d) => d.name === b.name)
  || store.list.some((p) => p.name === b.name && !sameAsBuiltin(p, b))).length;

// A short line about what a preset does ("חותמת · רעידה · אזעקה + בום").
export function describe(p, anims = {}, soundName = (s) => SOUNDS[s]?.name || "סאונד") {
  const parts = [anims[p.text.anim] || p.text.anim];
  for (const e of p.fx) parts.push(EFFECTS[e.type]?.name);
  if (p.sfx.length) parts.push("🔊 " + p.sfx.map((s) => s.name || soundName(s.snd)).join(" + "));
  return parts.filter(Boolean).join(" · ");
}

// ---- into an edit, and back --------------------------------------------------------------------------------------
// Puts preset p into edit at take time t (no longer than maxDur): -> the new text's id. cat = the category for a gate or
// a box that has none (the video's).
export function applyTitle(edit, p, t, maxDur, cat) {
  const text = { ...structuredClone(p.text), id: newId(), t };
  text.dur = Math.max(500, Math.min(text.dur, maxDur));
  if (text.style === "gate" && !text.cat && cat) text.cat = cat;
  edit.texts.push(text);
  for (const e of p.fx) if (e.at < text.dur) edit.effects.push({ id: newId(), t: t + e.at, type: e.type, dur: e.dur, strength: e.strength, ...(e.dir ? { dir: e.dir } : {}) });
  edit.sfx ??= [];
  for (const s of p.sfx) if (s.at < text.dur) edit.sfx.push({ id: newId(), t: t + s.at, snd: s.snd, vol: s.vol });
  return text.id;
}
// A preset from text x of edit: the text, and the effects and sounds that start while it is on screen (from 150 ms
// before it). The words, place and everything else as they are now.
export function captureTitle(edit, x, name, icon) {
  const text = {};
  for (const k of TEXT_KEYS) if (x[k] !== undefined && x[k] !== null) text[k] = structuredClone(x[k]);
  const inside = (t) => t >= x.t - 150 && t < x.t + x.dur;
  const fx = edit.effects.filter((e) => inside(e.t)).map((e) => ({ type: e.type, at: Math.max(0, e.t - x.t), dur: e.dur, strength: e.strength ?? 1, ...(e.dir ? { dir: e.dir } : {}) }));
  const sfx = (edit.sfx || []).filter((s) => inside(s.t)).map((s) => ({ snd: s.snd, at: Math.max(0, s.t - x.t), vol: s.vol ?? 0.8 }));
  return checkOne({ name, at: Date.now(), icon, text, fx, sfx });
}
// Saves preset p (replacing one with the same name) / deletes one by name / brings back every built-in one.
export function putTitle(store, p) {
  store.list = store.list.filter((x) => x.name !== p.name);
  store.list.push(p);
  store.deleted = store.deleted.filter((d) => d.name !== p.name);
}
export function dropTitle(store, name) {
  store.list = store.list.filter((x) => x.name !== name);
  store.deleted = store.deleted.filter((d) => d.name !== name);
  store.deleted.push({ name, at: Date.now() });
}
// "↺ להחזיר את המקוריות": each built-in one the user changed or deleted is saved again as it comes, as a newer change,
// so the other device takes it back too.
export function restoreBuiltins(store) {
  const now = Date.now();
  for (const b of BUILTIN) {
    if (!store.list.some((x) => x.name === b.name) && !store.deleted.some((d) => d.name === b.name)) continue;
    putTitle(store, checkOne({ ...structuredClone(b), at: now }));
  }
}
