// The recording room's service worker (since version 12). It does one thing: the Web Share Target of
// manifest.webmanifest ("שתף ← חדר ההקלטה", from the "אלירן" Android app or any app). A shared video arrives as a POST
// to ./share; it is stored in IndexedDB as a studio clip ("files" store, key "studio:clip:<lib>", the same record as
// studio.js fetchClip) and the page opens with ?shared=<lib>[,<lib>…] (studio.js received() opens the panel on it).
// Nothing is cached: every other request goes to the network as before (the page has its own ?v= versioning).
// The text field of a share from the Android app is JSON {eliran: "clip", version 1, lib, title, channel, credit, url,
// section, license, ms, w, h, approved, subs {lang: vtt}} (android/…/Clips.kt shareText).
const DB = "eliran-rec", STORE = "files", TAKES = "takes";
const LIB_RE = /^[\w.-]{1,120}$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === "POST" && u.origin === location.origin && u.pathname.endsWith("/share")) e.respondWith(receive(e.request));
});

// the same database and upgrade as app.js idb() (version 2: "files" + "takes")
function put(value, key) {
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
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

function clipRecord(file, meta, form) {
  const now = Date.now();
  if (meta && LIB_RE.test(meta.lib || "")) {
    const s = (k) => (typeof meta[k] === "string" ? meta[k] : "");
    const n = (k) => (Number.isFinite(meta[k]) ? meta[k] : 0);
    return { lib: meta.lib, blob: file, type: file.type || "video/mp4", title: s("title") || meta.lib, channel: s("channel"),
      credit: s("credit"), url: s("url"), approved: meta.approved !== false, ms: n("ms"), w: n("w"), h: n("h"), at: now,
      section: meta.section || null, license: s("license"), subs: meta.subs && typeof meta.subs === "object" ? meta.subs : null,
      from: "android" };
  }
  // any other app (gallery, WhatsApp, …): a local clip; studio.js fills ms/w/h from the video when the page opens
  const name = (file.name || "").replace(/\.[^.]+$/, "");
  const link = /^https?:\/\/\S+$/.test(form.url || "") ? form.url : ((form.text || "").match(/https?:\/\/\S+/) || [""])[0];
  return { lib: "phone_" + now.toString(36) + Math.random().toString(36).slice(2, 6), blob: file, type: file.type || "video/mp4",
    title: (form.title || name || "קליפ").slice(0, 200), channel: "", credit: "", url: link, approved: true, ms: 0, w: 0, h: 0,
    at: now, from: "share" };
}

async function receive(req) {
  const libs = [];
  try {
    const form = await req.formData();
    const files = form.getAll("clip").filter((f) => f && typeof f !== "string" && f.size > 0 && /^video\//.test(f.type || "video/mp4"));
    const text = String(form.get("text") || ""), title = String(form.get("title") || ""), url = String(form.get("url") || "");
    let meta = null;
    try { const j = JSON.parse(text); if (j && j.eliran === "clip") meta = j; } catch { /* plain text */ }
    for (const f of files) {
      const rec = clipRecord(f, files.length === 1 ? meta : null, { title, text, url });
      await put(rec, "studio:clip:" + rec.lib);
      libs.push(rec.lib);
    }
  } catch (e) {
    console.warn("share", e);
    return Response.redirect("./?shared=error", 303);
  }
  return Response.redirect("./?shared=" + encodeURIComponent(libs.join(",") || "none"), 303);
}
