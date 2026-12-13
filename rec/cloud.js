// The cloud (rec version 40, docs/phone_recording.md "The cloud"): takes kept in the studio repo (eliran-studio), so the
// phone and the computer open the same take without sending it around. "🎞 הקלטות" has three tabs: on this device
// (local, as before), ☁ ענן, and 🎬 סטודיו (what was sent to the PC's studio).
//
// In the repo:
//   cloud/<take>/take.json   {format "eliran-cloud-take", version 1, id, updated (ms), by "phone"|"pc", dev (the browser's id),
//                             take (the take record without its blobs: name, at, ms, kind, edit, transcript, ...),
//                             files {perf?: {path, bytes}, video?: {path, bytes, type}},
//                             media [{id, file?|lib?|asset?, bytes?, type, name, w, h, kind, ms, ...}] = every picture,
//                             clip and sound the edit uses: file = cloud/_media/<id> (uploaded from here), lib = the studio's
//                             clip media/<lib>/, asset = "המאגר שלי" (assets/)}
//   cloud/<take>/take.eliperf, cloud/<take>/video.<ext>   (split into .000, .001 … over the part size, like studio.js)
//   cloud/<take>/prev.json   the other device's version that a save from here replaced while both had it open
//   cloud/_media/<id>        a media file, shared by every cloud take that uses it (uploaded once)
// A cloud take is also kept in this browser (the "takes" store, as any take) once it was opened here; localStorage
// "eliran-cloud" = {dev, takes: {id: {v (the cloud version this copy is based on), perf, video (bytes in the cloud), dirty}}}.
// Every save of a cloud take (the editor, a rename, a transcript, a re-recording) marks it dirty and pushes it a few
// seconds later: take.json always, the performance / video only when their size changed, media files the cloud lacks.
// Before opening, the newer cloud version comes down. When both devices edit at once the last save wins (the other one
// is kept in prev.json) and a warning says so.
import { makeApi, loadCfg, why } from "./studio.js";
import { mediaIds } from "./layers.js";
import { EXT } from "./take.js";
import { desk } from "./desk.js";

const KEY = "eliran-cloud", DIR = "cloud", MDIR = "cloud/_media", SAVE_MS = 4000, RETRY_MS = 60_000;
const safe = (s) => String(s).replace(/[^\w.-]+/g, "_").slice(0, 80) || "x";
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const plain = (o) => { const out = {}; for (const [k, v] of Object.entries(o)) if (!(v instanceof Blob)) out[k] = v; return JSON.parse(JSON.stringify(out)); };
const vidExt = (type) => (/webm/.test(type) ? "webm" : /quicktime/.test(type) ? "mov" : "mp4");

function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch {}
  return { dev: s.dev || newId("d"), takes: s.takes || {} };
}

// ctx: {allTakes, getTake(id), putTake (raw: no push), delTake, getMedia, putMedia, assets (assets.js), say, changed() (repaint)}
export function createCloud(ctx) {
  let st = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  save();
  const kind = () => (desk() ? "pc" : "phone");
  let apiCache = null, apiToken = "";
  function api() {
    const cfg = loadCfg();
    if (!cfg.token) return null;
    if (cfg.token !== apiToken) { apiCache = makeApi(cfg); apiToken = cfg.token; }
    return apiCache;
  }
  const json = new Map(); // blob sha -> parsed (immutable)
  let list = null; // [{id, sha, meta}] from the last look at the repo
  let tree = null, lastErr = "";
  const busy = new Map(); // take id -> {text, done, total}
  let chain = Promise.resolve();
  const timers = new Map();
  const queue = (fn) => (chain = chain.then(fn, fn));
  const progress = (id, p) => { if (p) busy.set(id, p); else busy.delete(id); ctx.changed?.(); };

  async function readJson(sha) {
    if (!json.has(sha)) json.set(sha, await api().json(sha));
    return json.get(sha);
  }
  const has = (t, path) => !!t[path] || api().parts(t, path).length > 0;

  // the cloud's takes (newest change first); null when there is no token
  async function refresh() {
    const a = api();
    if (!a) { list = null; return null; }
    try {
      tree = await a.tree();
      const out = [];
      for (const [p, e] of Object.entries(tree)) {
        const m = /^cloud\/([\w.-]+)\/take\.json$/.exec(p);
        if (m && m[1] !== "_media") out.push({ id: m[1], sha: e.sha, meta: await readJson(e.sha) });
      }
      out.sort((x, y) => (y.meta.updated || 0) - (x.meta.updated || 0));
      list = out;
      lastErr = "";
    } catch (e) { lastErr = why(e); console.warn("cloud", e); }
    return list;
  }

  // ---- up ------------------------------------------------------------------------------------------------------------
  // the media of an edit -> [{id, ...meta, src: "file"|"lib"|"asset", blob?}]
  async function mediaOf(t, tr, known) {
    const e = t.edit;
    if (!e) return [];
    const libOf = new Map([[e.bg0vid, e.bg0lib], ...(e.bg || []).map((b) => [b.vid, b.lib]), ...(e.media || []).map((m) => [m.vid || m.img, m.lib])]);
    const out = [];
    for (const id of mediaIds(e)) {
      const rec = await ctx.getMedia(id);
      const meta = rec ? plain(rec) : { ...(known.get(id) || { id }) };
      delete meta.blob; delete meta.file; delete meta.lib; delete meta.asset; delete meta.bytes;
      const lib = libOf.get(id);
      if (lib && Object.keys(tr).some((p) => p.startsWith(`media/${lib}/clip.`))) { out.push({ ...meta, id, lib }); continue; }
      if (id.startsWith("a_")) {
        const a = await ctx.assets?.get(id.slice(2)).catch(() => null);
        if (a && !a.deleted && a.file && has(tr, `assets/${a.file}`)) { out.push({ ...meta, id, asset: id.slice(2) }); continue; }
      }
      const file = `${MDIR}/${safe(id)}`;
      if (has(tr, file)) { out.push({ ...meta, id, file, bytes: known.get(id)?.bytes || rec?.blob?.size || 0 }); continue; }
      if (!rec?.blob) { if (known.has(id)) out.push(known.get(id)); continue; } // not here: keep what the cloud says
      out.push({ ...meta, id, file, bytes: rec.blob.size, type: rec.type || rec.blob.type || "", blob: rec.blob });
    }
    return out;
  }

  // the take as it is here -> the cloud (one commit). first: "☁ העלה לענן".
  async function push(id, { first = false } = {}) {
    const a = api();
    if (!a) throw new Error("no token");
    const t = await ctx.getTake(id);
    if (!t) return;
    const mine = st.takes[id] || {};
    const tr = await a.tree();
    tree = tr;
    const path = `${DIR}/${safe(id)}`;
    const remote = tr[`${path}/take.json`] ? await readJson(tr[`${path}/take.json`].sha) : null;
    const known = new Map((remote?.media || []).map((m) => [m.id, m]));
    const media = await mediaOf(t, tr, known);
    const files = {}, up = [];
    if (t.perf) {
      const p = `${path}/take.${EXT}`;
      files.perf = { path: p, bytes: t.perf.size };
      if (remote?.files?.perf?.bytes !== t.perf.size || !has(tr, p)) up.push([p, t.perf]);
    }
    if (t.video) {
      const p = `${path}/video.${vidExt(t.videoType || t.video.type)}`;
      files.video = { path: p, bytes: t.video.size, type: t.videoType || t.video.type || "video/mp4" };
      if (remote?.files?.video?.bytes !== t.video.size || remote?.files?.video?.path !== p || !has(tr, p)) up.push([p, t.video]);
    }
    for (const m of media) if (m.blob) up.push([m.file, m.blob]);
    const total = up.reduce((s, [, b]) => s + b.size, 0);
    let done = 0;
    progress(id, { text: first ? "⬆ מעלה לענן" : "⬆ שומר בענן", done: 0, total });
    const changes = {};
    try {
      for (const [p, b] of up) Object.assign(changes, await a.write(p, b, (n) => { done += n; progress(id, { text: first ? "⬆ מעלה לענן" : "⬆ שומר בענן", done, total }); }));
      // both devices saved since this copy came down: the other one is kept, and the user is told
      const clash = remote && !first && mine.v && (remote.updated || 0) > mine.v && remote.dev !== st.dev;
      if (clash) changes[`${path}/prev.json`] = tr[`${path}/take.json`].sha;
      const meta = { format: "eliran-cloud-take", version: 1, id, updated: Date.now(), by: kind(), dev: st.dev, take: plain(t), files,
        media: media.map(({ blob, ...m }) => m) };
      delete meta.take.perf; delete meta.take.video;
      changes[`${path}/take.json`] = await a.putBlob(new Blob([JSON.stringify(meta, null, 1)], { type: "application/json" }));
      // a file the take no longer has (the video is gone, a different extension)
      for (const p of Object.keys(tr)) if (p.startsWith(`${path}/video.`) && (!files.video || !(p === files.video.path || p.startsWith(files.video.path + ".")))) changes[p] = null;
      await a.commit(changes, `${kind()}: cloud "${t.name}"`);
      st.takes[id] = { v: meta.updated, perf: files.perf?.bytes || 0, video: files.video?.bytes || 0, dirty: (st.takes[id]?.touched || 0) > meta.updated };
      if (!st.takes[id].dirty) delete st.takes[id].touched;
      save();
      if (list) { list = list.filter((x) => x.id !== id); list.unshift({ id, sha: changes[`${path}/take.json`], meta }); json.set(changes[`${path}/take.json`], meta); }
      if (clash) ctx.say?.(`⚠ "${t.name}" נשמרה גם ב${remote.by === "pc" ? "מחשב" : "טלפון"} בזמן שהייתה פתוחה כאן. נשמרה הגרסה מכאן (הקודמת נשמרה בצד).`, true);
      lastErr = "";
      return meta;
    } finally { progress(id, null); }
  }

  // "☁ העלה לענן": a take of this device becomes a cloud take (this copy stays as its local copy)
  async function upload(t) {
    if (!api()) throw new Error("no token");
    st.takes[t.id] = { ...(st.takes[t.id] || {}), dirty: true, touched: Date.now() };
    save();
    return queue(() => push(t.id, { first: true }));
  }

  // a save of a take here (app.js putTake): a cloud take goes up a few seconds later
  function touched(id) {
    const s = st.takes[id];
    if (!s) return;
    s.dirty = true; s.touched = Date.now(); save();
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => { timers.delete(id); flush(id); }, SAVE_MS));
  }
  // now (the editor closed, the page goes to the background, the network came back); -> true when it is in the cloud
  function flush(id) {
    clearTimeout(timers.get(id)); timers.delete(id);
    if (!st.takes[id]?.dirty || !api()) return Promise.resolve(!st.takes[id]?.dirty);
    return queue(async () => {
      if (!st.takes[id]?.dirty) return true;
      try { await push(id); return !st.takes[id]?.dirty; }
      catch (e) { lastErr = why(e); console.warn("cloud save", e); ctx.changed?.(); return false; }
    });
  }
  const flushAll = () => Promise.all(Object.keys(st.takes).filter((id) => st.takes[id].dirty).map(flush));
  addEventListener("online", () => flushAll());
  document.addEventListener("visibilitychange", () => { if (document.hidden) for (const id of [...timers.keys()]) flush(id); });
  setInterval(() => { if (navigator.onLine && Object.values(st.takes).some((s) => s.dirty) && !timers.size) flushAll(); }, RETRY_MS);

  // ---- down ----------------------------------------------------------------------------------------------------------
  // what this device has of a cloud take: none | same | older (the cloud is newer) | ahead (changes here not up yet) | both
  function stateOf(x, local) {
    const s = st.takes[x.id];
    if (!local) return "none";
    if (!s) return (local.edit?.updated || 0) > (x.meta.take?.edit?.updated || 0) ? "both" : "older"; // a copy from before the cloud
    const newer = (x.meta.updated || 0) > (s.v || 0);
    if (s.dirty) return newer && x.meta.dev !== st.dev ? "both" : "ahead";
    return newer ? "older" : "same";
  }

  // the cloud version -> this device (the take, its files, its media). -> the local take
  async function pull(x) {
    const a = api(), tr = tree || (await a.tree());
    const { meta } = x;
    let t = await ctx.getTake(meta.id);
    const want = [];
    const needPerf = meta.files?.perf && (!t?.perf || t.perf.size !== meta.files.perf.bytes);
    const needVideo = meta.files?.video && (!t?.video || t.video.size !== meta.files.video.bytes);
    const media = [];
    for (const m of meta.media || []) if (!(await ctx.getMedia(m.id))) media.push(m);
    if (needPerf) want.push(meta.files.perf.bytes);
    if (needVideo) want.push(meta.files.video.bytes);
    for (const m of media) want.push(m.bytes || 0);
    const total = want.reduce((p, b) => p + b, 0);
    let done = 0;
    const on = (n) => { done += n; progress(meta.id, { text: "⬇ מוריד מהענן", done, total }); };
    progress(meta.id, { text: "⬇ מוריד מהענן", done: 0, total });
    try {
      const perf = needPerf ? await a.read(tr, meta.files.perf.path, "application/octet-stream", on) : t?.perf || null;
      const video = needVideo ? await a.read(tr, meta.files.video.path, meta.files.video.type, on) : meta.files?.video ? t?.video || null : null;
      if (meta.files?.perf && !perf) throw new Error("קובץ הביצוע חסר בענן");
      for (const m of media) {
        const { file, lib, asset, bytes, ...rec } = m;
        let blob = null;
        if (file) blob = await a.read(tr, file, m.type, on);
        else if (lib) {
          const p = Object.keys(tr).find((k) => k.startsWith(`media/${lib}/clip.`))?.replace(/\.\d{3}$/, "");
          if (p) blob = await a.read(tr, p, m.type || "video/mp4", on);
        } else if (asset) { await ctx.assets?.toMedia(asset, m).catch((e) => console.warn("cloud asset", e)); continue; }
        if (blob) await ctx.putMedia({ ...rec, blob, at: rec.at || Date.now() });
        else console.warn("cloud: media missing", m.id);
      }
      t = { ...(t || {}), ...meta.take, id: meta.id, perf, video };
      await ctx.putTake(t);
      st.takes[meta.id] = { v: meta.updated, perf: meta.files?.perf?.bytes || 0, video: meta.files?.video?.bytes || 0, dirty: false };
      save();
      return t;
    } finally { progress(meta.id, null); }
  }

  // before opening a cloud take here: the newest version. -> the take to open, or null (cancelled / failed)
  async function prepare(id) {
    await refresh();
    const x = list?.find((y) => y.id === id);
    let t = await ctx.getTake(id);
    if (!x) {
      if (list && st.takes[id]) { delete st.takes[id]; save(); ctx.say?.("ההקלטה כבר לא בענן. העותק כאן נשאר במכשיר.", true); }
      return t || null;
    }
    const where = x.meta.by === "pc" ? "במחשב" : "בטלפון", mins = (Date.now() - (x.meta.updated || 0)) / 60000;
    const state = stateOf(x, t);
    if (state === "both" && !confirm(`ב-"${x.meta.take?.name}" יש כאן שינויים שלא עלו לענן, ובענן יש גרסה חדשה יותר ${where}.\nאישור = לקחת את הגרסה מהענן (השינויים כאן יוחלפו)\nביטול = להשאיר את מה שכאן ולהעלות אותו לענן`)) {
      st.takes[id] = { ...(st.takes[id] || {}), v: x.meta.updated, dirty: true, touched: Date.now() }; save();
      flush(id);
      return t;
    }
    if (x.meta.dev !== st.dev && mins < 10 && state !== "same" && state !== "ahead"
      && !confirm(`"${x.meta.take?.name}" נערכה ${where} לפני ${Math.max(1, Math.round(mins))} דקות. אם היא עדיין פתוחה שם, השמירה האחרונה תגבור.\nלפתוח כאן?`)) return null;
    if (state === "none" || state === "older" || state === "both") t = await pull(x);
    return t;
  }

  // "🗑 מחק מהענן": the take's folder and the media no other cloud take uses (the copy here stays, as a local take)
  async function remove(id) {
    const a = api();
    const tr = await a.tree();
    const path = `${DIR}/${safe(id)}/`, changes = {};
    for (const p of Object.keys(tr)) if (p.startsWith(path)) changes[p] = null;
    const others = new Set();
    for (const [p, e] of Object.entries(tr)) {
      const m = /^cloud\/([\w.-]+)\/take\.json$/.exec(p);
      if (m && m[1] !== safe(id)) for (const x of (await readJson(e.sha)).media || []) if (x.file) others.add(x.file);
    }
    const mine = tr[path + "take.json"] ? (await readJson(tr[path + "take.json"].sha)).media || [] : [];
    for (const x of mine) if (x.file && !others.has(x.file)) for (const p of [x.file, ...a.parts(tr, x.file)]) if (tr[p]) changes[p] = null;
    if (Object.keys(changes).length) await a.commit(changes, `${kind()}: cloud remove ${id}`);
    delete st.takes[id]; save();
    if (list) list = list.filter((x) => x.id !== id);
  }
  // "🧹 פנה מהמכשיר": only the copy here goes (the cloud keeps it)
  async function dropLocal(id) {
    if (st.takes[id]?.dirty && !(await flush(id))) throw new Error("not saved");
    await ctx.delTake(id);
    delete st.takes[id]; save();
  }

  const api0 = {
    connected: () => !!api(), refresh, upload, touched, flush, flushAll, prepare, pull, remove, dropLocal, stateOf,
    isCloud: (id) => !!st.takes[id], local: (id) => st.takes[id] || null, busy: (id) => busy.get(id) || null,
    get list() { return list; }, get error() { return lastErr; }, get dev() { return st.dev; },
  };
  window.__cloud = api0; // the tests (tests/rec/cloud_test.py)
  return api0;
}
