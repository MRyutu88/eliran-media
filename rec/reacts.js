// Saved reactions (version 33, docs/phone_recording.md, "Eliran on the stage and reactions"): "🎉 ריאקשן" in the editor
// puts one at the playhead in one tap; "⭐ שמור כריאקשן" on a reaction saves its look under a name. The same pattern as
// the title presets (titles.js): kept in localStorage {version: 1, list, deleted: [{name, at}]}, the built-in ones show
// unless the user saved one with the same name or deleted it, and synced through the studio repo as reactions.json,
// merged by name, the newest change (an entry or a deletion) wins (studio.js syncReacts).
// A saved reaction: {name, at, emoji | img, dir, n, size, dur}. img = a library picture's media id ("a_<asset id>",
// assets.js toMedia), so another device can fetch the same picture from the library.
import { newId, REACT_EMOJI, REACT_DIRS, REACT_N, EFFECTS } from "./edit.js";

export const REACTS_FILE = "eliran-reactions";
const RKEY = "eliran-rec-reactions";
export const BUILTIN = [
  { name: "צחוק גדול", emoji: "😂", dir: "up", n: 24, size: 1, dur: 2000 },
  { name: "לבבות", emoji: "❤️", dir: "up", n: 18, size: 1, dur: 2000 },
  { name: "פיצוץ", emoji: "🔥", dir: "burst", n: 28, size: 1, dur: 1600 },
  { name: "חגיגה", emoji: "🎉", dir: "rain", n: 30, size: 0.9, dur: 2200 },
];
const pname = (n) => (typeof n === "string" ? n.trim().slice(0, 30) : "");
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// the look of a reaction (from a saved one or an effect item), checked: -> {emoji | img, dir, n, size, dur} or null
export function lookOf(x) {
  const emoji = typeof x?.emoji === "string" && x.emoji ? x.emoji.slice(0, 16) : null;
  const img = !emoji && typeof x?.img === "string" && /^[\w.-]+$/.test(x.img) ? x.img : null;
  if (!emoji && !img) return null;
  return { ...(emoji ? { emoji } : { img }), dir: REACT_DIRS[x.dir] ? x.dir : "up",
           n: Math.round(clamp(num(x.n, 24), REACT_N[0], REACT_N[1])), size: clamp(num(x.size, 1), 0.3, 3),
           dur: Math.round(clamp(num(x.dur, EFFECTS.react.dur), 500, 6000)) };
}
function checkOne(p) {
  const name = pname(p?.name), look = lookOf(p);
  return name && look ? { name, at: num(p.at, 0), ...look } : null;
}
export function checkReacts(p) {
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
export function loadReacts() { try { return checkReacts(JSON.parse(localStorage.getItem(RKEY))); } catch { return checkReacts(null); } }
export function saveReacts(p) { try { localStorage.setItem(RKEY, JSON.stringify(p)); return true; } catch { return false; } }
export const sharedReacts = (p) => ({ format: REACTS_FILE, ...checkReacts(p) });
export const sameReacts = (a, b) => JSON.stringify(checkReacts(a)) === JSON.stringify(checkReacts(b));
// per name the newest change wins; a tie goes to the larger JSON, so both devices agree (titles.js mergeTitles)
export function mergeReacts(mine, theirs) {
  const a = checkReacts(mine), b = checkReacts(theirs), best = new Map();
  const offer = (name, at, entry) => {
    const cur = best.get(name), k = (e) => (e ? JSON.stringify(e) : "");
    if (!cur || at > cur.at || (at === cur.at && k(entry) > k(cur.entry))) best.set(name, { at, entry });
  };
  for (const p of [...a.list, ...b.list]) offer(p.name, p.at, p);
  for (const d of [...a.deleted, ...b.deleted]) offer(d.name, d.at, null);
  const names = [...new Set([...a.list, ...b.list].map((p) => p.name))];
  return checkReacts({ list: names.map((n) => best.get(n).entry).filter(Boolean),
    deleted: [...best].filter(([, v]) => !v.entry).map(([name, v]) => ({ name, at: v.at })) });
}
// What the panel shows: the built-in ones (or the user's version) in their order, then the user's own.
export function shownReacts(store) {
  const mine = new Map(store.list.map((p) => [p.name, p])), gone = new Set(store.deleted.map((d) => d.name));
  const out = [];
  for (const b of BUILTIN) {
    if (mine.has(b.name)) out.push({ ...mine.get(b.name), builtin: true });
    else if (!gone.has(b.name)) out.push({ ...b, at: 0, builtin: true });
  }
  for (const p of store.list) if (!BUILTIN.some((b) => b.name === p.name)) out.push({ ...p, builtin: false });
  return out;
}
// Save (or replace) a reaction's look under name -> the new store.
export function putReact(store, name, look) {
  const c = checkOne({ name, at: Date.now(), ...look });
  if (!c) return store;
  return checkReacts({ list: [...store.list.filter((p) => p.name !== c.name), c],
                       deleted: store.deleted.filter((d) => d.name !== c.name) });
}
export function dropReact(store, name) {
  return checkReacts({ list: store.list.filter((p) => p.name !== name), deleted: [...store.deleted, { name, at: Date.now() }] });
}
// A new reaction effect item at take time t from a saved look.
export const reactItem = (look, t) => ({ id: newId(), t: Math.round(t), type: "react", ...lookOf(look) });
// The look the effect item has (to compare with the saved ones): the same fields, no id/t.
export const sameLook = (a, b) => JSON.stringify(lookOf(a)) === JSON.stringify(lookOf(b));
export { REACT_EMOJI };
