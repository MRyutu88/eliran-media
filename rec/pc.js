// The studio server of this computer (version 18, studio plan session 7): scripts/studio.py `serve` (the logon task's
// `sync` serves it too) on 127.0.0.1:8790. Used only after "🔌 לחבר" in 🎬 סטודיו, so a phone never asks for it:
// browse the whole library, download a clip now, transcribe a take now, and get a take the phone sent, without GitHub;
// since session 6 also a picture from a link the browser may not fetch (image).
// Chrome may ask the user to allow the page to reach this device. localStorage "eliran-pc" {on, base (tests only)}.
const KEY = "eliran-pc", BASE = "http://127.0.0.1:8790";

export function createPC() {
  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { /* start empty */ }
  const save = () => localStorage.setItem(KEY, JSON.stringify(cfg));

  // wait = ms until the answer's headers (0 = as long as it takes: a transcription, a big file)
  async function call(path, opts = {}, wait = 5000) {
    const ac = new AbortController(), timer = wait ? setTimeout(() => ac.abort(), wait) : null;
    try {
      const r = await fetch((cfg.base || BASE) + path, { ...opts, signal: ac.signal, cache: "no-store" });
      if (!r.ok) {
        let why = "";
        try { why = (await r.json()).error || ""; } catch { /* not JSON */ }
        const e = new Error(why || `שגיאה ${r.status}`);
        e.status = r.status;
        throw e;
      }
      return r;
    } finally { clearTimeout(timer); }
  }
  const json = async (path, opts, wait) => (await call(path, opts, wait)).json();
  const isStudio = (h) => h?.app === "eliran-studio" && h.version >= 2;

  // The first time: a long wait, the browser's permission question holds the request until the user answers.
  async function connect() {
    if (!isStudio(await json("/api/health", {}, 60_000))) throw new Error("שרת ישן: להפעיל מחדש את הסטודיו במחשב");
    cfg.on = true; save();
  }
  function disconnect() { delete cfg.on; save(); }

  const library = async () => (await json("/api/library")).filter((x) => x.files?.includes("proxy.mp4"));
  // A library item as a clip record of this page (the 720p proxy; studio.js fills w/h from the video).
  async function clip(lib) {
    const x = await json(`/api/library/${encodeURIComponent(lib)}`);
    const blob = await (await call(`/library/${encodeURIComponent(lib)}/proxy.mp4`, {}, 0)).blob();
    const info = x.info || {};
    return { lib, blob: new Blob([blob], { type: "video/mp4" }), type: "video/mp4", title: info.title || lib, channel: info.channel || "",
      credit: info.credit || "", url: info.url || "", license: info.license || "", approved: info.approved !== false,
      ms: Math.round((info.duration || 0) * 1000), w: 0, h: 0, at: Date.now(), from: "pc" };
  }
  // Downloads into the PC's library now -> the item's id.
  async function download(url, from, to) {
    const post = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, from, to }) };
    const { job } = await json("/api/get", post);
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      const j = await json(`/api/jobs/${job}`, {}, 15_000);
      if (j.status === "done") return j.lib;
      if (j.status === "failed") throw new Error(j.error || "ההורדה נכשלה");
    }
  }
  // A picture the browser may not fetch (CORS), or a page's og:image (session 6, the media window) -> {blob, src}.
  async function image(url) {
    const r = await call("/api/image", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }, 30_000);
    return { blob: await r.blob(), src: r.headers.get("X-Source") || url };
  }
  // The raw voice of a take -> {words [{w, t, d}] (ms from the voice's start), lang, model}.
  const transcribe = (voice) => json("/api/transcribe", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: voice }, 0);
  // The performance file of a take the phone sent, or null.
  async function take(id) {
    try { return await (await call(`/api/take/${encodeURIComponent(id)}`, {}, 0)).blob(); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  return { connect, disconnect, library, clip, download, image, transcribe, take, get on() { return !!cfg.on; } };
}
