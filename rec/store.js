// What the page keeps on this phone only (docs/rec/takes.md): IndexedDB "eliran-rec". Nothing here is ever uploaded.
//   store "files": the VRM under key "vrm" ({blob, name, at}); the editor's pictures and videos under "media:<id>"
//                  ({id, blob, name, type, w, h, at} + kind: "video", ms since version 8; layers.js, editor.js)
//   store "takes" (database version 2, 25.11): {id, name, base, at, ms, kind: "live"|"replay"|"render", from?, video,
//                  videoType, perf, dets, audio, edit? (edit.js, saved by the editor), exported?, render? ({w, h, fps,
//                  ss, codec, audio, secs} of a rendered take)}
// Every call opens and closes its own connection, and a connection closes on "versionchange", so an old tab never
// blocks an upgrade for long ("blocked" = another tab of an older page still holds the database).
import { mediaIds } from "./layers.js";

const DB = "eliran-rec", STORE = "files", TAKES = "takes";
function idb(mode, fn, store = STORE) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 2);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(TAKES)) db.createObjectStore(TAKES, { keyPath: "id" });
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("blocked"));
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => { db.close(); resolve(req?.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
export const saveModel = (file) => idb("readwrite", (s) => s.put({ blob: file, name: file.name, at: Date.now() }, "vrm"));
export const readModel = () => idb("readonly", (s) => s.get("vrm"));
export const putTake = (t) => idb("readwrite", (s) => s.put(t), TAKES);
export const allTakes = async () => ((await idb("readonly", (s) => s.getAll(), TAKES)) || []).sort((a, b) => b.at - a.at);
export const delTake = (id) => idb("readwrite", (s) => s.delete(id), TAKES);
export const putMedia = (m) => idb("readwrite", (s) => s.put(m, "media:" + m.id));
export const getMedia = (id) => idb("readonly", (s) => s.get("media:" + id));
// Drops the pictures/videos no take's edit uses any more (after a delete, when the editor closes). Rendered takes keep a
// copy of their edit, so their media stay.
export async function gcMedia() {
  try {
    const used = new Set();
    for (const t of await allTakes()) for (const id of mediaIds(t.edit)) used.add(id);
    const keys = (await idb("readonly", (s) => s.getAllKeys())) || [];
    const drop = keys.filter((k) => typeof k === "string" && k.startsWith("media:") && !used.has(k.slice(6)));
    if (drop.length) await idb("readwrite", (s) => { for (const k of drop) s.delete(k); });
    window.__rec.mediaGc = { kept: used.size, dropped: drop.length };
  } catch (e) { console.warn("media gc", e); }
}
