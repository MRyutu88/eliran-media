// The asset library ("המאגר שלי", session 6 of docs/upgrade_plan.md): pictures and short videos the user keeps for
// any video (logos, backgrounds, Eliran's poses, reactions), with a name and tags. Kept in IndexedDB "files" under
// "asset:<id>" (no database upgrade; app.js gcMedia only drops "media:" keys), and shared between the phone and the PC
// through the studio repo (studio.js syncAssets):
//   assets/index.json = {format "eliran-assets", version 1, list: [{id, name, tags, file, type, w, h, ms?, at, src?,
//                        credit?, deleted?}]}, assets/<file> = the file (split into .000, .001 when big, like media/).
// Merge (mergeAssets): per id the newest "at" wins; a deletion is a tombstone (deleted = its time, no file), so it does
// not come back from the other device. A record here = the index entry + blob (null until the file is fetched).
// Using an item in an edit copies it into "media:a_<id>" (toMedia), so the edit, the render and gcMedia see an
// ordinary media entry; the library item itself never goes away with an edit.
export const TAGS = ["לוגו", "רקע", "אלירן", "ריאקשן"];
export const PREFIX = "asset:";
const META = ["id", "name", "tags", "file", "type", "w", "h", "ms", "at", "src", "credit", "deleted"];
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

export const newAssetId = () => "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const extOf = (type, name = "") => EXT[String(type).split(";")[0].trim().toLowerCase()]
  || (/\.(\w{2,4})$/.exec(name)?.[1] || "bin").toLowerCase();
export const isVideo = (a) => /^video\//.test(a?.type || "");

// the index entry of a record (no blob, no empty fields)
export function metaOf(r) {
  const out = {};
  for (const k of META) if (k !== "tags" && r[k] != null && r[k] !== "") out[k] = r[k];
  out.tags = cleanTags(r.tags);
  return out;
}
export function cleanTags(tags) {
  const out = [];
  for (const t of Array.isArray(tags) ? tags : []) { const x = String(t || "").trim().slice(0, 24); if (x && !out.includes(x)) out.push(x); }
  return out.slice(0, 8);
}
// A checked index (from the repo or from here) -> {format, version, list}
export function checkIndex(x) {
  const list = [];
  for (const e of Array.isArray(x?.list) ? x.list : []) {
    if (!e || typeof e.id !== "string" || !/^[\w.-]{1,64}$/.test(e.id) || !Number.isFinite(e.at)) continue;
    if (!e.deleted && (typeof e.file !== "string" || !/^[\w.-]{1,80}$/.test(e.file))) continue;
    list.push(metaOf({ ...e, name: String(e.name || e.id).slice(0, 80) }));
  }
  list.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
  return { format: "eliran-assets", version: 1, list };
}
// mine, theirs: lists of index entries -> the merged list (newest "at" per id; a tombstone wins a tie)
export function mergeAssets(mine, theirs) {
  const by = new Map();
  for (const e of [...(mine || []), ...(theirs || [])]) {
    const had = by.get(e.id);
    if (!had || e.at > had.at || (e.at === had.at && e.deleted && !had.deleted)) by.set(e.id, e);
  }
  return checkIndex({ list: [...by.values()] }).list;
}
export const sameIndex = (a, b) => JSON.stringify(checkIndex({ list: a }).list) === JSON.stringify(checkIndex({ list: b }).list);
// the living items that match a search (every word in the name or a tag) and a tag ("" = all)
export function searchAssets(list, q = "", tag = "") {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((a) => !a.deleted && (!tag || a.tags.includes(tag))
    && words.every((w) => [a.name, ...a.tags].join(" ").toLowerCase().includes(w)));
}
// the tags in use, the defaults first
export function tagsOf(list) {
  const out = [...TAGS];
  for (const a of list) if (!a.deleted) for (const t of a.tags) if (!out.includes(t)) out.push(t);
  return out;
}

// ctx: {idb(mode, fn), putMedia, getMedia, changed() (a change to push), fetchFile(entry) -> Blob|null (the repo)}
export function createAssets(ctx) {
  const key = (id) => PREFIX + id;
  const get = (id) => ctx.idb("readonly", (s) => s.get(key(id)));
  const put = (r) => ctx.idb("readwrite", (s) => s.put(r, key(r.id)));
  async function all({ dead = false } = {}) {
    const keys = ((await ctx.idb("readonly", (s) => s.getAllKeys())) || []).filter((k) => typeof k === "string" && k.startsWith(PREFIX));
    const out = [];
    for (const k of keys) {
      const r = await ctx.idb("readonly", (s) => s.get(k));
      if (r && (dead || !r.deleted)) { const { blob, ...m } = r; out.push({ ...metaOf(m), here: !!blob, bytes: blob?.size || 0 }); }
    }
    return out.sort((a, b) => b.at - a.at);
  }
  // a new item from a file -> its record
  async function add(blob, { name, tags, src, credit, w, h, ms } = {}) {
    const id = newAssetId(), type = blob.type || "application/octet-stream";
    const r = { id, name: String(name || blob.name || "תמונה").replace(/\.\w{2,4}$/, "").slice(0, 80), tags: cleanTags(tags),
      file: `${id}.${extOf(type, blob.name)}`, type, w: w || 0, h: h || 0, ms: ms || undefined, at: Date.now(), src, credit, blob };
    await put(r);
    ctx.changed?.();
    return r;
  }
  async function update(id, fields) {
    const r = await get(id);
    if (!r || r.deleted) return null;
    if (fields.name != null) r.name = String(fields.name).trim().slice(0, 80) || r.name;
    if (fields.tags) r.tags = cleanTags(fields.tags);
    r.at = Date.now();
    await put(r);
    ctx.changed?.();
    return r;
  }
  // a tombstone: the file goes, the entry stays so the other device drops it too
  async function remove(id) {
    const r = await get(id);
    if (!r) return;
    const now = Date.now();
    await put({ id, name: r.name, tags: [], at: now, deleted: now, blob: null });
    ctx.changed?.();
  }
  // the file of an item: here, or fetched from the repo once (then kept here)
  async function blobOf(id) {
    const r = await get(id);
    if (!r || r.deleted) return null;
    if (r.blob) return r.blob;
    const b = await ctx.fetchFile?.(metaOf(r));
    if (!b) return null;
    const blob = b.type ? b : new Blob([b], { type: r.type });
    const now = await get(id);
    if (now && !now.deleted && now.file === r.file) await put({ ...now, blob });
    return blob;
  }
  // into an edit: "media:a_<id>" (once) -> {mid, rec} or null
  async function toMedia(id, info = {}) {
    const mid = "a_" + id;
    const had = await ctx.getMedia(mid);
    if (had) return { mid, rec: had };
    const r = await get(id), blob = await blobOf(id);
    if (!r || !blob) return null;
    const rec = { id: mid, blob, name: r.name, type: r.type, w: info.w || r.w, h: info.h || r.h, at: Date.now(),
      ...(isVideo(r) ? { kind: "video", ms: info.ms || r.ms } : {}) };
    await ctx.putMedia(rec);
    return { mid, rec };
  }
  // ⭐ on a media entry of an edit -> the new library record; an entry that came from the library updates its record
  async function saveFrom(m, { name, tags, src, credit } = {}) {
    if (m.id?.startsWith("a_")) { const r = await get(m.id.slice(2)); if (r && !r.deleted) return update(r.id, { name, tags }); }
    if (!m.blob) return null;
    const blob = m.blob.type ? m.blob : new Blob([m.blob], { type: m.type });
    return add(blob, { name: name || m.name, tags, src: src || m.src, credit: credit || m.credit, w: m.w, h: m.h, ms: m.ms });
  }
  // the shared index of this browser (tombstones too)
  async function index() { return checkIndex({ list: await all({ dead: true }) }).list; }
  // the merged index from the repo -> applied here (newer entries replace; a tombstone drops the file) -> how many changed
  async function apply(list) {
    let n = 0;
    for (const e of list) {
      const r = await get(e.id);
      if (r && r.at >= e.at) continue;
      const keep = r && !e.deleted && r.file === e.file ? r.blob : null;
      await put({ ...e, blob: e.deleted ? null : keep });
      n++;
    }
    return n;
  }
  // the records whose file is here (to push the ones the repo lacks)
  async function withFiles() {
    const out = [];
    for (const a of await all()) if (a.here) { const r = await get(a.id); if (r?.blob) out.push(r); }
    return out;
  }
  return { all, get, add, update, remove, blobOf, toMedia, saveFrom, index, apply, withFiles };
}
