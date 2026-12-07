// The shared gradients (session 7 of docs/upgrade_plan.md): "⚙ הגדרות" → "🎨 גרדיאנטים". A gradient = a name and three colors
// [dark, mid, light], drawn top (light) to bottom (dark) by look.js and by the post templates (templates/brand.js).
//   id = a category key (gaming, videos...) -> the user's colors for that category (an override of the built-in default;
//        "↺ לברירת מחדל" deletes it), or "u<base36>" -> an own gradient.
// Kept in localStorage {version: 1, list: [{id, name, g, at}], deleted: [{id, at}]}, and shared through the studio repo as
// shared/gradients.json (studio.js syncGrads): merged per id, the newest change (an entry or a deletion) wins. The PC's
// sync copies it to brand/gradients.json, and the morning run to the Newsroom's settings (docs/news/page_render.md).
import { BASE_CATS } from "./look.js";

export const GRADS_FILE = "eliran-gradients";
export const GRADS_PATH = "shared/gradients.json";
const GKEY = "eliran-rec-grads";
const HEX6 = /^#[0-9a-f]{6}$/i;
const OWN = /^u[a-z0-9]{2,24}$/;
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const okId = (id) => typeof id === "string" && (!!BASE_CATS[id] || OWN.test(id));

export const newGradId = () => "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const gname = (n) => (typeof n === "string" ? n.trim().slice(0, 30) : "");

function checkOne(e) {
  if (!e || !okId(e.id) || !Array.isArray(e.g) || e.g.length !== 3 || !e.g.every((c) => typeof c === "string" && HEX6.test(c))) return null;
  const name = BASE_CATS[e.id] ? BASE_CATS[e.id].name : gname(e.name) || "גרדיאנט";
  return { id: e.id, name, g: e.g.map((c) => c.toUpperCase()), at: num(e.at, 0) };
}
export function checkGrads(p) {
  const out = { version: 1, list: [], deleted: [] };
  if (!p || typeof p !== "object") return out;
  for (const x of Array.isArray(p.list) ? p.list : []) {
    const c = checkOne(x);
    if (c && !out.list.some((y) => y.id === c.id)) out.list.push(c);
  }
  const graves = new Map();
  for (const d of Array.isArray(p.deleted) ? p.deleted : []) {
    const at = num(d?.at, 0);
    if (okId(d?.id) && at > (graves.get(d.id) || 0)) graves.set(d.id, at);
  }
  out.deleted = [...graves].filter(([id]) => !out.list.some((y) => y.id === id && y.at >= graves.get(id))).map(([id, at]) => ({ id, at })).slice(-200);
  return out;
}
export function loadGrads() { try { return checkGrads(JSON.parse(localStorage.getItem(GKEY))); } catch { return checkGrads(null); } }
export function saveGrads(p) { try { localStorage.setItem(GKEY, JSON.stringify(checkGrads(p))); return true; } catch { return false; } }
export const sharedGrads = (p) => ({ format: GRADS_FILE, ...checkGrads(p) });
export const sameGrads = (a, b) => JSON.stringify(checkGrads(a)) === JSON.stringify(checkGrads(b));
// per id the newest change wins; a tie goes to the larger JSON, so both devices agree
export function mergeGrads(mine, theirs) {
  const a = checkGrads(mine), b = checkGrads(theirs), best = new Map();
  const offer = (id, at, entry) => {
    const cur = best.get(id), k = (e) => (e ? JSON.stringify(e) : "");
    if (!cur || at > cur.at || (at === cur.at && k(entry) > k(cur.entry))) best.set(id, { at, entry });
  };
  for (const g of [...a.list, ...b.list]) offer(g.id, g.at, g);
  for (const d of [...a.deleted, ...b.deleted]) offer(d.id, d.at, null);
  return checkGrads({ list: [...best.values()].map((v) => v.entry).filter(Boolean),
    deleted: [...best].filter(([, v]) => !v.entry).map(([id, v]) => ({ id, at: v.at })) });
}

// Saves a gradient (a new one: id from newGradId) / removes one: an own one is deleted, a built-in one goes back to its default.
export function putGrad(store, { id, name, g }) {
  const c = checkOne({ id, name, g, at: Date.now() });
  if (!c) return null;
  store.list = store.list.filter((x) => x.id !== id);
  store.list.push(c);
  store.deleted = store.deleted.filter((d) => d.id !== id);
  return c;
}
export function dropGrad(store, id) {
  store.list = store.list.filter((x) => x.id !== id);
  store.deleted = store.deleted.filter((d) => d.id !== id);
  store.deleted.push({ id, at: Date.now() });
}
