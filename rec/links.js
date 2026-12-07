// A link pasted into the media window (session 6 of docs/upgrade_plan.md, "קישור" / "הדבק" / Ctrl+V): what it is and
// how its picture or clip gets into the editor.
//   - a video page (YouTube, Vimeo, TikTok, Instagram, X, Twitch, ...): the PC downloads it now when connected
//     (pc.download, the clip shows under "קליפים"); on an Android phone the "אלירן" app opens with the link
//     (eliran://get?url=, android/ MainActivity; the clip comes back by the share target, sw.js); else a download
//     request in the studio repo for the PC (studio.requestDownload).
//   - a picture, or a page (its og:image): fetched by the browser; when the site does not allow that (CORS), by the PC
//     (pc.image, studio.py /api/image); with no PC, an image request in the studio repo (the PC's sync puts the picture
//     in "המאגר שלי").
export const APP_ID = "com.eliran.clip"; // android/app/build.gradle.kts applicationId
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com|twitch\.tv|facebook\.com|fb\.watch|reddit\.com|redd\.it|dailymotion\.com|bilibili\.com|streamable\.com)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i, VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
const MAX = 40 * 2 ** 20;

// the first http(s) link in a text, or null
export function findUrl(text) {
  const m = /https?:\/\/[^\s<>"'`]+/i.exec(String(text || ""));
  if (!m) return null;
  try { const u = new URL(m[0].replace(/[),.;!?]+$/, "")); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}
// "video" | "image" | "page"
export function classify(url) {
  let u;
  try { u = new URL(url); } catch { return "page"; }
  if (IMAGE_EXT.test(u.pathname)) return "image";
  if (VIDEO_EXT.test(u.pathname) || VIDEO_HOSTS.test(u.hostname)) return "video";
  return "page";
}
export const appLink = (url) => `intent://get?url=${encodeURIComponent(url)}#Intent;scheme=eliran;package=${APP_ID};end`;
export const android = () => /Android/i.test(navigator.userAgent);

// the page's picture: og:image, twitter:image or rel=image_src, resolved against the page
export function pageImage(html, base) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const el = doc.querySelector('meta[property="og:image"], meta[property="og:image:url"], meta[name="twitter:image"], meta[property="twitter:image"], link[rel="image_src"]');
  const v = el?.getAttribute("content") || el?.getAttribute("href");
  if (!v) return null;
  try { return new URL(v, base).href; } catch { return null; }
}
const blocked = () => Object.assign(new Error("cors"), { cors: true });
// The browser fetches a picture (or the picture of a page) -> {blob, src}; throws {cors} when the site does not allow it.
export async function fetchImage(url, depth = 0) {
  let r;
  try { r = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" }); }
  catch { throw blocked(); } // CORS (or no network): the PC may still get it
  if (!r.ok) throw new Error(`האתר ענה ${r.status}.`);
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("image/") || (!type && IMAGE_EXT.test(new URL(url).pathname))) {
    const blob = await r.blob();
    if (blob.size > MAX) throw new Error("התמונה גדולה מדי (עד 40MB).");
    return { blob: blob.type ? blob : new Blob([blob], { type: "image/png" }), src: url };
  }
  if (type.includes("html") && depth === 0) {
    const img = pageImage(await r.text(), r.url || url);
    if (!img) throw new Error("לא מצאתי תמונה בדף הזה. להעתיק את התמונה עצמה (לחיצה ימנית ← העתק תמונה) ולהדביק.");
    return fetchImage(img, 1);
  }
  throw new Error("בקישור הזה אין תמונה.");
}
const fileName = (blob, src) => {
  const base = decodeURIComponent(new URL(src).pathname.split("/").pop() || "").replace(/\.\w{2,4}$/, "").slice(0, 60);
  const ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
  return `${base || "תמונה"}.${ext}`;
};

// ctx: {pc (pc.js), studio: {connected(), requestImage(url), requestDownload(url)}, open(url) (the app link), state(text)}
// -> {kind: "file", file, src} | {kind: "clip", lib} | {kind: "app"} | {kind: "request", what: "image"|"video"}; throws Error(Hebrew)
export async function bring(url, ctx) {
  const state = ctx.state || (() => {});
  if (classify(url) === "video") {
    if (ctx.pc?.on) {
      state("💻 המחשב מוריד את הקליפ…");
      try { return { kind: "clip", lib: await ctx.pc.download(url) }; }
      catch (e) { throw new Error(`המחשב לא הצליח להוריד: ${e.message}`); }
    }
    if (android()) { ctx.open(appLink(url)); return { kind: "app" }; }
    if (ctx.studio?.connected()) { state("שולח למחשב…"); await ctx.studio.requestDownload(url); return { kind: "request", what: "video" }; }
    throw new Error("כדי להוריד קליפ מקישור: לחבר את המחשב (🎬 סטודיו ← 💻), או את הסטודיו (⚙ הגדרות ← 🔗 סטודיו).");
  }
  state("⇩ מביא את התמונה…");
  try {
    const { blob, src } = await fetchImage(url);
    return { kind: "file", file: new File([blob], fileName(blob, src), { type: blob.type }), src };
  } catch (e) {
    if (!e.cors) throw e;
  }
  if (ctx.pc?.on) {
    state("💻 המחשב מביא את התמונה…");
    try {
      const { blob, src } = await ctx.pc.image(url);
      return { kind: "file", file: new File([blob], fileName(blob, src || url), { type: blob.type }), src: src || url };
    } catch (e) { throw new Error(`גם המחשב לא הצליח להביא את התמונה: ${e.message}`); }
  }
  if (ctx.studio?.connected()) { state("שולח למחשב…"); await ctx.studio.requestImage(url); return { kind: "request", what: "image" }; }
  throw new Error("האתר לא מרשה לדפדפן להוריד את התמונה. להעתיק את התמונה עצמה ולהדביק, או לחבר את המחשב (🎬 סטודיו ← 💻).");
}
