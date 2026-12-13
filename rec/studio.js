// The studio on the phone (version 16, docs/studio.md "The studio repo"): the private GitHub repo eliran-studio is
// the mailbox between this page, the PC (scripts/studio_sync.py) and Claude. From here:
//   - "📤 לסטודיו" on a take: inbox/<req>/ = take.eliperf + voice.<ext> + attached files + request.json (notes, links,
//     markers, the take's edit, opId).
//   - clips from this phone (version 12, the main way): the "אלירן" Android app (android/) downloads a section on the
//     phone and shares it to the installed page; sw.js stores it as "studio:clip:<lib>" and opens ?shared=<lib>
//     (received()). "📂 קליפ מהגלריה" stores a picked video the same way.
//   - "💻 אם המחשב דלוק" (the fallback): requests/<req>.json {url, from, to}; the PC downloads it and answers in the same file
//     (status working/done/failed, lib), with the cut 720p clip in media/<lib>/.
//   - the transcript of a sent take (version 13): the PC transcribes its voice and puts inbox/<req>/transcript.json
//     (words on the take clock); sync() stores it on the take (ctx.setTranscript) for "💬 כתוביות" in the editor.
//   - "✨ ערוך לי" (version 14, docs/studio.md "Claude as editor"): the send card's main button sends the take with
//     want "edit" (or inbox/<req>/want.json for a take sent before). The PC transcribes, cuts the silences, downloads
//     the links and runs Claude; inbox/<req>/edit.json tells how it goes (prep / working / done + project / failed),
//     shown on the sent take, and the project comes back like any other. With the PC off: "☁ ערוך בענן" writes
//     inbox/<req>/cloud.json (a cloud routine fires on that push; only when config.json says cloudEdit) or
//     "🤖 פתח בקלוד" copies a sentence and opens claude.ai/code.
//   - the phone's clips go with the take (version 15): the send card's "🎬 קליפים מהטלפון" (preselected: a clip of a
//     marker's link, of the card's links or notes, or one the take's edit uses) are pushed to media/<lib>/ like the
//     Android app does (clip.<ext> + info.json, skipped when already there) and listed in request.json "clips", so the
//     PC or the cloud edits with them and never downloads them again (YouTube is blocked in the cloud).
//   - clips and projects come back into IndexedDB ("files" store, keys "studio:clip:<lib>", no database upgrade, and
//     app.js gcMedia only drops "media:" keys). A project opens in the editor on its take: the clips it uses are
//     copied into "media:<id>" entries first.
//   - for the editor (version 16): "📚 מדיה" lists and downloads the clips (libraryList / libraryClip), "🎵 מוזיקה"
//     the studio's music (musicList / musicTrack: music/library.json + music/<file> in the repo, pushed by the PC from
//     brand/music/; a downloaded track is kept as "studio:music:<id>").
//   - on the computer (version 18, ctx.pc = pc.js): the card "💻 הספרייה במחשב הזה" connects to the PC's own studio
//     server: the whole library in "📚 מדיה", a download now, and a project whose take this browser does not have
//     fetches the take from the PC (ctx.importTake). The token and the repo work as on the phone.
//   - the motion presets (version 22): presets.json in the repo = body.js sharedPresets(); every sync merges it with this
//     browser's (mergePresets: per name the newest change or deletion wins) and pushes the result when it differs.
//     A change here pushes 1.5 s later (presetsChanged); opening "🕺 תנועה" re-reads at most every 20 s (refreshPresets).
//   - the shared gradients (session 7): shared/gradients.json = grads.js sharedGrads(), merged per id (mergeGrads)
//   - the title presets (version 23): titles.json = titles.js sharedTitles(), the same way (mergeTitles); opening
//     "⭐ כותרות" in the editor re-reads.
//   - the saved reactions (version 33): reactions.json = reacts.js sharedReacts(), the same way (mergeReacts).
//   - the asset library (session 6, assets.js): assets/index.json + assets/<file>; every sync merges the index with this
//     browser's (newest per id, tombstones stay), pushes the files the repo lacks and the index when it differs, and
//     drops the files of deleted items. Files come down only when used (assetFile). "קישור" with the PC off asks the
//     PC for a picture the browser cannot fetch: requests/<req>.json kind "image" (requestImage); the PC's sync puts it
//     in the library.
// Git Data API only (blobs, trees, commits, refs): GitHub refuses blobs over ~40 MB, so a file over PART is stored as
// <path>.000, .001, ... and joined when read (scripts/studio_sync.py does the same). The token (fine-grained, Contents
// read/write on eliran-studio only) is kept in this browser's localStorage and goes only to api.github.com.
import { readTake, EXT } from "./take.js";
import { libClips } from "./edit.js";
import { mediaIds } from "./layers.js";
import { desk } from "./desk.js";
import { mergePresets, sharedPresets, samePresets, checkPresets } from "./body.js";
import { mergeTitles, sharedTitles, sameTitles, checkTitles } from "./titles.js";
import { mergeReacts, sharedReacts, sameReacts, checkReacts } from "./reacts.js";
import { mergeGrads, sharedGrads, sameGrads, checkGrads, GRADS_PATH } from "./grads.js";
import { checkIndex, mergeAssets, sameIndex } from "./assets.js";

const CFG_KEY = "eliran-studio", STATE_KEY = "eliran-studio-state";
const REPO = "MRyutu88/eliran-studio", API = "https://api.github.com", PART = 32 * 2 ** 20;
const POLL_MS = 60_000;
const FSI = "⁨", PDI = "⁩";
const iso = (parts) => parts.filter(Boolean).map((x) => FSI + x + PDI).join(" · ");
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const mb = (n) => `${(n / 1e6).toFixed(1)}MB`;
const when = (at) => new Date(at).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---- settings and local state ---------------------------------------------------------------------------------
// localStorage "eliran-studio" = {token, repo?, api?, part?} (repo/api/part: only the tests change them)
function loadCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || "{}");
    return { token: typeof c.token === "string" ? c.token : "", repo: c.repo || REPO, api: (c.api || API).replace(/\/$/, ""), part: Number(c.part) || PART };
  } catch { return { token: "", repo: REPO, api: API, part: PART }; }
}
function saveCfg(c) {
  const out = { token: c.token };
  for (const k of ["repo", "api", "part"]) { const raw = JSON.parse(localStorage.getItem(CFG_KEY) || "{}")[k]; if (raw) out[k] = raw; }
  localStorage.setItem(CFG_KEY, JSON.stringify(out));
}
// localStorage "eliran-studio-state" = {requests: {id: {at, url}}, sent: {takeId: {req, at}}, seen: [paths], opened: {projectId: at},
//   dev (version 38: this browser's id, written into what it sends), got: {req: at} (takes taken from the other device), hide: [req]}
function loadState() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(STATE_KEY) || "{}") || {}; } catch {}
  const out = { requests: s.requests || {}, sent: s.sent || {}, seen: s.seen || [], opened: s.opened || {}, dev: s.dev || "", got: s.got || {}, hide: s.hide || [] };
  if (!out.dev) { out.dev = newId("d"); try { localStorage.setItem(STATE_KEY, JSON.stringify(out)); } catch {} }
  return out;
}
// version 38: the time in an inbox id (i + base-36 ms + 4 random)
const idTime = (id) => parseInt(String(id).slice(1, -4), 36) || 0;
const INCOMING_DAYS = 30, INCOMING_MAX = 8;

// ---- the GitHub API ---------------------------------------------------------------------------------------------
class ApiError extends Error { constructor(status, text) { super(`${status} ${text.slice(0, 200)}`); this.status = status; } }
function why(e) {
  if (e?.status === 401) return "הטוקן לא תקין או שפג תוקפו. אפשר ליצור חדש ולהדביק ב-⚙ הגדרות ← 🔗 סטודיו.";
  if (e?.status === 403) return "לטוקן אין הרשאה (צריך Contents: Read and write על eliran-studio).";
  if (e?.status === 404) return "הטוקן לא רואה את הריפו eliran-studio (בחרת אותו ב-Only select repositories?).";
  if (e?.status === 422) return "GitHub סירב לקובץ (גדול מדי?).";
  if (e instanceof TypeError || !navigator.onLine) return "אין חיבור לאינטרנט.";
  return "משהו נכשל: " + (e?.message || e);
}

function makeApi(cfg) {
  const base = `${cfg.api}/repos/${cfg.repo}`;
  async function gh(path, { method = "GET", body, raw = false } = {}) {
    for (let n = 0; ; n++) {
      let r;
      try {
        r = await fetch(base + path, {
          method, cache: "no-store", body: body == null ? undefined : typeof body === "string" ? body : JSON.stringify(body),
          headers: { Authorization: "Bearer " + cfg.token, "X-GitHub-Api-Version": "2022-11-28",
            Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", ...(body != null ? { "Content-Type": "application/json" } : {}) },
        });
      } catch (e) { if (n < 3) { await new Promise((ok) => setTimeout(ok, 1000 * 2 ** n)); continue; } throw e; } // dropped connection
      if (r.status >= 500 && n < 3) { await new Promise((ok) => setTimeout(ok, 1000 * 2 ** n)); continue; }
      if (!r.ok) throw new ApiError(r.status, await r.text());
      return raw ? r.blob() : r.json();
    }
  }
  const b64 = (blob) => new Promise((ok, bad) => {
    const f = new FileReader();
    f.onload = () => ok(f.result.slice(f.result.indexOf(",") + 1));
    f.onerror = () => bad(f.error);
    f.readAsDataURL(blob);
  });
  const api = {
    repo: () => gh(""),
    async head() {
      const ref = await gh("/git/ref/heads/main");
      const c = await gh("/git/commits/" + ref.object.sha);
      return { commit: c.sha, tree: c.tree.sha };
    },
    // {path: {sha, size}} of every file
    async tree(head) {
      const t = await gh(`/git/trees/${(head || (await api.head())).tree}?recursive=1`);
      const out = {};
      for (const e of t.tree) if (e.type === "blob") out[e.path] = { sha: e.sha, size: e.size || 0 };
      return out;
    },
    blob: (sha, type) => gh("/git/blobs/" + sha, { raw: true }).then((b) => (type ? new Blob([b], { type }) : b)),
    async json(sha) { return JSON.parse(await (await gh("/git/blobs/" + sha, { raw: true })).text()); },
    parts(tree, path) { const re = new RegExp("^" + path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\.\\d{3}$"); return Object.keys(tree).filter((p) => re.test(p)).sort(); },
    async read(tree, path, type, onBytes) {
      if (tree[path]) { const b = await api.blob(tree[path].sha, type); onBytes?.(b.size); return b; }
      const parts = api.parts(tree, path);
      if (!parts.length) return null;
      const out = [];
      for (const p of parts) { out.push(await api.blob(tree[p].sha)); onBytes?.(out.at(-1).size); }
      return new Blob(out, { type });
    },
    async putBlob(blob) {
      return (await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: await b64(blob), encoding: "base64" }) })).sha;
    },
    // {path: sha} for a file, split into parts when big
    async write(path, blob, onBytes) {
      const out = {};
      if (blob.size <= cfg.part) { out[path] = await api.putBlob(blob); onBytes?.(blob.size); return out; }
      for (let i = 0, k = 0; i < blob.size; i += cfg.part, k++) {
        const piece = blob.slice(i, i + cfg.part);
        out[`${path}.${String(k).padStart(3, "0")}`] = await api.putBlob(piece);
        onBytes?.(piece.size);
      }
      return out;
    },
    // one commit with {path: sha | null}; rebuilt on the new head when the PC committed in between
    async commit(changes, message) {
      for (let n = 0; ; n++) {
        const head = await api.head();
        const tree = await gh("/git/trees", { method: "POST", body: { base_tree: head.tree,
          tree: Object.entries(changes).map(([path, sha]) => ({ path, mode: "100644", type: "blob", sha })) } });
        const c = await gh("/git/commits", { method: "POST", body: { message, tree: tree.sha, parents: [head.commit] } });
        try { await gh("/git/refs/heads/main", { method: "PATCH", body: { sha: c.sha, force: false } }); return c.sha; }
        catch (e) { if (!(e.status === 422 || e.status === 409) || n >= 4) throw e; await new Promise((ok) => setTimeout(ok, 800 * (n + 1))); }
      }
    },
  };
  return api;
}

// "1:20", "80", "0:01:20" -> seconds | null; NaN when it is not a time
function parseTime(s) {
  s = String(s || "").trim();
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  return s.split(":").reduce((a, x) => a * 60 + Number(x), 0);
}
const safeName = (name) => (name || "file").normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^[._]+/, "").slice(-60) || "file";

// ---- the panel ----------------------------------------------------------------------------------------------------
// ctx: {idb(mode, fn, store?), allTakes, putTake, putMedia, getMedia, openEditor(take), openSettings(tab), download(blob, name), say,
//       pc (pc.js), importTake(blob, {id, name}) -> take}
export function createStudio(ctx) {
  const ui = { panel: document.getElementById("studio"), body: document.getElementById("st-body"), note: document.getElementById("st-note"),
    sync: document.getElementById("st-sync"), close: document.getElementById("st-close"), btn: document.getElementById("studio-btn") };
  let cfg = loadCfg(), api = cfg.token ? makeApi(cfg) : null, state = loadState();
  const emptyRemote = () => ({ head: null, tree: null, requests: [], media: {}, projects: [], received: new Set(), transcripts: new Map(),
    edits: new Map(), clouds: new Set(), wants: new Set(), config: {}, music: [], presets: null, titles: null, reacts: null, grads: null, assets: null,
    incoming: [], taken: new Set(), at: 0 });
  let remote = emptyRemote();
  let clips = new Map(); // lib -> local clip record (without the blob)
  let sending = null, busy = false, inflight = null, timer = null, lastErr = "", progress = null, viewing = null, viewUrl = null;
  let here = new Map(); // version 38: takes in this browser, id -> {edit (its updated), perf (bytes)}, for the incoming list
  let wanted = ""; // a link to bring (#get from the Newsroom), shown on top until done
  let arrived = null; // {ok, libs}: what came in by a share / the gallery, shown on top until "✓ הבנתי"
  const jsonCache = new Map(); // blob sha -> parsed JSON (immutable)

  const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const putClip = (c) => ctx.idb("readwrite", (s) => s.put(c, "studio:clip:" + c.lib));
  const getClip = (lib) => ctx.idb("readonly", (s) => s.get("studio:clip:" + lib));
  const delClip = (lib) => ctx.idb("readwrite", (s) => s.delete("studio:clip:" + lib));
  async function loadClips() {
    const keys = ((await ctx.idb("readonly", (s) => s.getAllKeys())) || []).filter((k) => typeof k === "string" && k.startsWith("studio:clip:"));
    const next = new Map();
    for (const k of keys) { const c = await ctx.idb("readonly", (s) => s.get(k)); if (c) { const { blob, ...meta } = c; next.set(c.lib, { ...meta, bytes: blob?.size || 0 }); } }
    clips = next;
  }
  async function readJson(sha) { if (!jsonCache.has(sha)) jsonCache.set(sha, await api.json(sha)); return jsonCache.get(sha); }

  // -- sync: read the repo's state, fetch the clips this phone asked for
  function sync(o) { // one at a time; a second call waits for the one that runs
    if (!api) return Promise.resolve();
    return (inflight ??= doSync(o).finally(() => { inflight = null; }));
  }
  async function doSync({ quiet = false } = {}) {
    busy = true; paint();
    try {
      const head = await api.head();
      if (head.commit !== remote.head) {
        const tree = await api.tree(head);
        const requests = [], media = {}, projects = [], received = new Set(), transcripts = new Map();
        const edits = new Map(), clouds = new Set(), wants = new Set(), mine = new Set(Object.values(state.sent).map((s) => s.req));
        let config = {}, music = [], presets = null, titles = null, reacts = null, grads = null, assets = null;
        const inbox = [], taken = new Set(); // version 38: inbox/<req>/request.json, read below for the newest ones
        const tickets = {}; // session 10: tickets/<opId>.json (the morning run copies the Newsroom's tickets): id -> sha, read on demand
        for (const [p, e] of Object.entries(tree)) {
          let m;
          if (/^requests\/[\w.-]+\.json$/.test(p)) requests.push(await readJson(e.sha));
          else if ((m = /^media\/([\w.-]+)\/info\.json$/.exec(p))) media[m[1]] = await readJson(e.sha);
          else if (/^projects\/[\w.-]+\/project\.json$/.test(p)) projects.push(await readJson(e.sha));
          else if ((m = /^inbox\/([\w.-]+)\/received\.json$/.exec(p))) received.add(m[1]);
          else if ((m = /^inbox\/([\w.-]+)\/request\.json$/.exec(p))) inbox.push([m[1], e.sha]);
          else if ((m = /^inbox\/([\w.-]+)\/taken\.json$/.exec(p))) taken.add(m[1]);
          else if ((m = /^inbox\/([\w.-]+)\/transcript\.json$/.exec(p))) transcripts.set(m[1], e.sha);
          else if ((m = /^inbox\/([\w.-]+)\/edit\.json$/.exec(p)) && mine.has(m[1])) edits.set(m[1], await readJson(e.sha));
          else if ((m = /^inbox\/([\w.-]+)\/cloud\.json$/.exec(p))) clouds.add(m[1]);
          else if ((m = /^inbox\/([\w.-]+)\/want\.json$/.exec(p))) wants.add(m[1]);
          else if (p === "config.json") config = (await readJson(e.sha)) || {};
          else if (p === "presets.json") presets = e.sha;
          else if (p === "titles.json") titles = e.sha;
          else if (p === "reactions.json") reacts = e.sha;
          else if (p === GRADS_PATH) grads = e.sha;
          else if (p === "assets/index.json") assets = e.sha;
          else if ((m = /^tickets\/([\w.-]+)\.json$/.exec(p))) tickets[m[1]] = e.sha;
          else if (p === "music/library.json") music = ((await readJson(e.sha))?.tracks || []).filter((x) => x?.id && x?.file);
        }
        requests.sort((a, b) => (b.at || 0) - (a.at || 0));
        projects.sort((a, b) => (b.updated || 0) - (a.updated || 0));
        const incoming = await readIncoming(inbox, tree);
        remote = { head: head.commit, tree, requests, media, projects, received, transcripts, edits, clouds, wants, config, music, presets, titles, reacts, grads, assets, tickets, incoming, taken, at: Date.now() };
      } else remote.at = Date.now();
      lastErr = "";
      await syncPresets();
      await syncTitles();
      await syncReacts();
      await syncGrads();
      await syncAssets();
      await loadClips();
      await loadHere();
      // the transcripts of this phone's sent takes go onto the takes (once; a newer one replaces it)
      for (const [takeId, s] of Object.entries(state.sent)) {
        const sha = remote.transcripts.get(s.req);
        if (!sha || s.tx === sha) continue;
        const tx = await readJson(sha);
        if (Array.isArray(tx?.words) && (await ctx.setTranscript(takeId, tx))) { s.tx = sha; saveState(); }
      }
      // the clips of this phone's own requests come by themselves
      for (const r of remote.requests) {
        if (r.status === "done" && r.lib && state.requests[r.id] && !clips.has(r.lib) && remote.media[r.lib]) await fetchClip(r.lib);
      }
    } catch (e) {
      console.warn("studio sync", e);
      lastErr = why(e);
    } finally {
      busy = false; progress = null;
      paint(); schedule();
    }
  }
  // ---- version 38: takes from the other device (the PC <-> the phone) -------------------------------------------
  // Every take in inbox/ that another browser sent (dev, or for an item from before 38 the side that sent it) is listed
  // in "📥 הקלטות מהמכשיר השני": the newest INCOMING_MAX of the last INCOMING_DAYS days, request.json read once per sha.
  const myKind = () => (desk() ? "pc" : "phone");
  function fromHere(req, meta) {
    if (meta?.dev) return meta.dev === state.dev;
    return Object.values(state.sent).some((s) => s.req === req) || (meta?.by || "phone") === myKind();
  }
  async function readIncoming(inbox, tree) {
    const since = Date.now() - INCOMING_DAYS * 864e5, hidden = new Set(state.hide), out = [];
    const list = inbox.filter(([req]) => idTime(req) >= since && !hidden.has(req)).sort((a, b) => idTime(b[0]) - idTime(a[0]));
    for (const [req, sha] of list) {
      if (out.length >= INCOMING_MAX) break;
      const meta = await readJson(sha).catch(() => null);
      if (meta?.kind !== "take" || !meta.take?.id || fromHere(req, meta)) continue;
      out.push({ req, meta, perf: sizeOf(tree, `inbox/${req}/take.${EXT}`) });
    }
    return out;
  }
  // bytes of a file in the tree, whole or in parts
  const sizeOf = (tree, path) => (tree[path] ? tree[path].size : api.parts(tree, path).reduce((a, x) => a + (tree[x]?.size || 0), 0));
  async function loadHere() {
    const next = new Map();
    for (const t of await ctx.allTakes()) if (t.kind !== "render") next.set(t.id, { edit: t.edit?.updated || 0, hasEdit: !!t.edit, perf: t.perf?.size || 0 });
    here = next;
  }
  // what a take from the other device is here: new | older (theirs is newer: perf or edit) | newer (ours is newer) | same
  function incomingState(x) {
    const h = here.get(x.meta.take.id);
    if (!h) return "new";
    const theirs = x.meta.edit?.updated || 0;
    if ((x.perf && h.perf !== x.perf) || (x.meta.edit && !h.hasEdit) || theirs > h.edit) return "older";
    return h.hasEdit && h.edit > theirs ? "newer" : "same";
  }
  const whoSent = (meta) => (meta.by === "pc" ? "מהמחשב" : meta.by === "phone" ? "מהטלפון" : "");

  // the clips of an edit that the studio keeps (lib): into "studio:clip:<lib>" (from the PC first), then each media id
  // that shows one into "media:<id>". -> the libs that could not be found
  async function bringClips(edit) {
    const missing = [];
    for (const lib of new Set(libClips(edit).map((c) => c.lib).filter(Boolean))) if (!clips.has(lib)) {
      if (await fetchFromPc(lib).catch(() => false)) continue;
      if (!remote.media[lib]) { missing.push(lib); continue; }
      await fetchClip(lib);
    }
    const pairs = [[edit.bg0vid, edit.bg0lib], ...(edit.bg || []).map((b) => [b.vid, b.lib]), ...(edit.media || []).map((m) => [m.vid || m.img, m.lib])];
    for (const [id, lib] of pairs) {
      if (!id || !lib || (await ctx.getMedia(id))) continue;
      const c = await getClip(lib);
      if (!c) continue;
      await ctx.putMedia({ id, blob: c.blob, name: `${safeName(c.title)}.mp4`, type: c.type || "video/mp4", kind: "video", w: c.w, h: c.h, ms: c.ms, at: Date.now() });
    }
    return missing;
  }

  // "⬇ פתח כאן": the take (its performance file, with the voice inside), the media of its edit, the edit, the transcript
  async function receiveTake(x) {
    const { req, meta } = x, tree = remote.tree || (await api.tree());
    let t = (await ctx.allTakes()).find((y) => y.id === meta.take.id);
    const theirs = meta.edit?.updated || 0;
    if (t?.edit && meta.edit && (t.edit.updated || 0) > theirs
      && !confirm(`העריכה של "${t.name}" כאן חדשה יותר מזו ש${whoSent(meta) ? "הגיעה " + whoSent(meta) : "הגיעה"}. להחליף אותה בכל זאת?`)) return;
    const needPerf = !t || (x.perf && t.perf?.size !== x.perf);
    const want = [];
    for (const m of meta.localMedia || []) if (!(await ctx.getMedia(m.id))) want.push(m);
    const total = (needPerf ? x.perf : 0) + want.reduce((a, m) => a + (m.bytes || 0), 0);
    let done = 0;
    const onBytes = (n) => { done += n; progress = { ...progress, done }; paintProgress(); };
    progress = { text: `⬇ מוריד את "${meta.take.name}"…`, done: 0, total }; paint();
    if (needPerf) {
      const perf = await api.read(tree, `inbox/${req}/take.${EXT}`, "application/octet-stream", onBytes);
      if (!perf) throw new Error("קובץ הביצוע חסר בסטודיו");
      if (!t) t = await ctx.importTake(perf, { id: meta.take.id, name: meta.take.name });
      else { // recorded on (➕ הקלט המשך) over there: the longer performance replaces ours
        const d = await readTake(perf);
        Object.assign(t, { perf, ms: Math.round(d.header.durationMs), dets: d.header.det.count, audio: !!d.audio });
      }
    }
    for (const m of want) {
      const blob = await api.read(tree, `inbox/${req}/${m.file}`, m.type, onBytes);
      if (!blob) continue;
      const { file, bytes, ...rec } = m;
      await ctx.putMedia({ ...rec, blob });
    }
    progress = { text: "⬇ מביא את הקליפים של העריכה…", done: 0, total: 0 }; paint();
    const missing = meta.edit ? await bringClips(meta.edit) : [];
    if (meta.edit) t.edit = JSON.parse(JSON.stringify(meta.edit));
    const tx = meta.transcript?.words ? meta.transcript : remote.transcripts.get(req) ? await readJson(remote.transcripts.get(req)).catch(() => null) : null;
    if (Array.isArray(tx?.words) && (!t.transcript || (tx.at || 0) > (t.transcript.at || 0)))
      t.transcript = { words: tx.words, lang: tx.lang || "", model: tx.model || "", at: tx.at || Date.now() };
    if (meta.opId && !t.opId) {
      const { materials, ...op } = meta.op || {};
      Object.assign(t, { opId: meta.opId, ...(meta.op ? { op } : {}), ...(materials?.length ? { opMats: materials } : {}), ...(meta.opLinks?.length ? { opLinks: meta.opLinks } : {}) });
    }
    await ctx.putTake(t);
    state.got[req] = Date.now(); saveState();
    progress = null;
    // the sender sees "✓ נפתח ב…" (inbox/<req>/taken.json); a failure here changes nothing on this side
    if (!remote.taken?.has(req)) putJson(`inbox/${req}/taken.json`, { format: "eliran-studio-taken", version: 1, id: req, by: myKind(), dev: state.dev, at: Date.now() },
      `${myKind()}: took ${req}`).then(() => remote.taken?.add(req)).catch((e) => console.warn("taken", e));
    await loadHere();
    if (missing.length) alert(`חסרים בסטודיו ${missing.length} קליפים של העריכה (${missing.join(", ")}). ההקלטה נפתחת בלעדיהם.`);
    close();
    ctx.openEditor(t);
  }

  // the motion presets: merge the repo's with this browser's; push when the merge has something the repo lacks
  async function syncPresets() {
    if (!ctx.presets) return;
    const theirs = remote.presets ? await readJson(remote.presets) : null;
    const mine = ctx.presets.get(), merged = mergePresets(mine, theirs);
    if (!samePresets(merged, mine)) ctx.presets.set(merged);
    const out = sharedPresets(merged);
    if (theirs ? JSON.stringify(sharedPresets(checkPresets(theirs))) === JSON.stringify(out) : !out.list.length && !out.deleted.length) return;
    await putJson("presets.json", out, `presets from ${desk() ? "the PC" : "the phone"} (${out.list.length})`);
  }
  // the title presets (version 23, titles.js): the same, as titles.json
  async function syncTitles() {
    if (!ctx.titles) return;
    const theirs = remote.titles ? await readJson(remote.titles) : null;
    const mine = ctx.titles.get(), merged = mergeTitles(mine, theirs);
    if (!sameTitles(merged, mine)) ctx.titles.set(merged);
    const out = sharedTitles(merged);
    if (theirs ? JSON.stringify(sharedTitles(checkTitles(theirs))) === JSON.stringify(out) : !out.list.length && !out.deleted.length) return;
    await putJson("titles.json", out, `title presets from ${desk() ? "the PC" : "the phone"} (${out.list.length})`);
  }
  // the saved reactions (version 33, reacts.js): the same, as reactions.json
  async function syncReacts() {
    if (!ctx.reacts) return;
    const theirs = remote.reacts ? await readJson(remote.reacts) : null;
    const mine = ctx.reacts.get(), merged = mergeReacts(mine, theirs);
    if (!sameReacts(merged, mine)) ctx.reacts.set(merged);
    const out = sharedReacts(merged);
    if (theirs ? JSON.stringify(sharedReacts(checkReacts(theirs))) === JSON.stringify(out) : !out.list.length && !out.deleted.length) return;
    await putJson("reactions.json", out, `reactions from ${desk() ? "the PC" : "the phone"} (${out.list.length})`);
  }
  // the shared gradients (session 7, grads.js): the same, as shared/gradients.json (the PC copies it to brand/gradients.json)
  async function syncGrads() {
    if (!ctx.grads) return;
    const theirs = remote.grads ? await readJson(remote.grads) : null;
    const mine = ctx.grads.get(), merged = mergeGrads(mine, theirs);
    if (!sameGrads(merged, mine)) ctx.grads.set(merged);
    const out = sharedGrads(merged);
    if (theirs ? JSON.stringify(sharedGrads(checkGrads(theirs))) === JSON.stringify(out) : !out.list.length && !out.deleted.length) return;
    await putJson(GRADS_PATH, out, `gradients from ${desk() ? "the PC" : "the phone"} (${out.list.length})`);
  }
  // the asset library (session 6, assets.js): the same merge, plus the files
  async function syncAssets() {
    if (!ctx.assets) return;
    const theirs = remote.assets ? checkIndex(await readJson(remote.assets)).list : [];
    const merged = mergeAssets(await ctx.assets.index(), theirs);
    if (await ctx.assets.apply(merged)) ctx.assetsSynced?.();
    const changes = {}, live = new Map(merged.filter((e) => !e.deleted).map((e) => [e.id, e]));
    const has = (path) => !!remote.tree?.[path] || api.parts(remote.tree || {}, path).length > 0;
    for (const r of await ctx.assets.withFiles()) {
      const e = live.get(r.id), path = `assets/${r.file}`;
      if (e && e.file === r.file && !has(path)) Object.assign(changes, await api.write(path, r.blob));
    }
    for (const x of theirs) { // a deleted item's file goes from the repo
      if (!x.file || live.has(x.id)) continue;
      const path = `assets/${x.file}`;
      if (remote.tree?.[path]) changes[path] = null;
      for (const q of api.parts(remote.tree || {}, path)) changes[q] = null;
    }
    if (!Object.keys(changes).length && (remote.assets ? sameIndex(merged, theirs) : !merged.length)) return;
    if ((await api.head()).commit !== remote.head) { remote.head = null; presetsChanged(); return; } // the PC wrote: merge again
    changes["assets/index.json"] = await api.putBlob(new Blob([JSON.stringify(checkIndex({ list: merged }), null, 1)], { type: "application/json" }));
    await api.commit(changes, `assets from ${desk() ? "the PC" : "the phone"} (${live.size})`);
    remote.head = null; // the next sync re-reads the tree
  }
  // the file of a library item, from the repo (assets.js blobOf keeps it here after)
  async function assetFile(e) {
    if (!api) return null;
    if (!remote.tree) await sync({ quiet: true });
    if (!remote.tree) return null;
    return api.read(remote.tree, `assets/${e.file}`, e.type);
  }
  // session 10: a Newsroom ticket as the morning run copied it ({id, title, type, status, materials: [mat]}), or null
  async function ticket(id) {
    if (!api || !/^[\w.-]{1,80}$/.test(id || "")) return null;
    if (!remote.tree) await sync({ quiet: true });
    const sha = remote.tickets?.[id];
    return sha ? readJson(sha).catch(() => null) : null;
  }
  let presetTimer = null;
  function presetsChanged() {
    if (!api) return;
    clearTimeout(presetTimer);
    presetTimer = setTimeout(() => { (inflight || Promise.resolve()).catch(() => {}).then(() => sync({ quiet: true })); }, 1500);
  }
  function refreshPresets() { if (api && !inflight && Date.now() - remote.at > 20_000) sync({ quiet: true }); }

  // poll while the panel is open, or while a request of this phone waits for the PC
  function schedule() {
    clearTimeout(timer);
    if (!api) return;
    const waiting = remote.requests.some((r) => state.requests[r.id] && (r.status === "new" || r.status === "working"))
      || Object.keys(state.requests).some((id) => !remote.requests.find((r) => r.id === id) && Date.now() - state.requests[id].at < 86_400_000)
      || Object.values(state.sent).some((s) => editState(s).waiting && Date.now() - (s.asked || s.at) < 6 * 3_600_000);
    if (!ui.panel.hidden || waiting) timer = setTimeout(() => sync({ quiet: true }), POLL_MS);
  }

  async function fetchClip(lib) {
    const info = remote.media[lib];
    if (!info) throw new Error("no clip " + lib);
    const total = info.repo?.bytes || 0;
    let got = 0;
    progress = { text: `⇩ ${info.title || lib}`, done: 0, total }; paint();
    const blob = await api.read(remote.tree, `media/${lib}/${info.repo?.clip || "clip.mp4"}`, "video/mp4", (n) => { got += n; progress = { ...progress, done: got }; paintProgress(); });
    if (!blob || (total && blob.size !== total)) throw new Error("the clip arrived incomplete");
    await putClip({ lib, blob, type: "video/mp4", title: info.title || lib, channel: info.channel || "", credit: info.credit || "",
      url: info.url || "", approved: info.approved !== false, ms: info.repo?.ms || Math.round((info.duration || 0) * 1000),
      w: info.repo?.w || 0, h: info.repo?.h || 0, at: Date.now() });
    progress = null;
    await loadClips();
  }

  // -- for the editor (version 16): the clips and the music, of the studio and of this phone
  async function fresh() { // what is on this phone, and the repo's list if it was not read in the last minute
    await loadClips();
    if (api && (!remote.head || Date.now() - remote.at > POLL_MS)) await sync({ quiet: true });
  }
  // The computer's library when "🔌" connected it: lib -> summary; pcError = why it did not answer.
  let pcLib = new Map(), pcError = "";
  async function readPc() {
    if (!ctx.pc?.on) { pcLib = new Map(); pcError = ""; return; }
    try { pcLib = new Map((await ctx.pc.library()).map((x) => [x.id, x])); pcError = ""; }
    catch (e) { console.warn("pc", e); pcLib = new Map(); pcError = "הסטודיו במחשב לא עונה."; }
  }
  async function libraryList() {
    await Promise.all([fresh(), readPc()]);
    const libs = [...new Set([...clips.keys(), ...pcLib.keys(), ...Object.keys(remote.media)])];
    const list = libs.map((lib) => {
      const info = remote.media[lib] || {}, c = clips.get(lib), m = pcLib.get(lib) || {};
      return { lib, title: c?.title || m.title || info.title || lib, channel: c?.channel || m.channel || info.channel || "",
        credit: c?.credit || m.credit || info.credit || "", url: c?.url || m.url || info.url || "",
        ms: c?.ms || Math.round((m.duration || 0) * 1000) || info.repo?.ms || Math.round((info.duration || 0) * 1000),
        bytes: c?.bytes || info.repo?.bytes || 0, local: !!c, pc: !c && pcLib.has(lib),
        approved: c ? c.approved !== false : (pcLib.has(lib) ? m.approved : info.approved) !== false,
        at: c?.at || Date.parse(m.added || info.repo?.pushed || "") || 0 };
    });
    const error = pcError || (api ? lastErr : "");
    return { connected: !!api || pcLib.size > 0, error, clips: list.sort((a, b) => b.at - a.at) };
  }
  // a clip from the computer's library into this page; false when it is not there
  async function fetchFromPc(lib) {
    if (!ctx.pc?.on) return false;
    if (!pcLib.has(lib)) await readPc();
    if (!pcLib.has(lib)) return false;
    await putClip(await withSize(await ctx.pc.clip(lib)));
    await loadClips();
    return true;
  }
  async function libraryClip(lib) {
    let c = await getClip(lib);
    if (!c?.blob) {
      if (!(await fetchFromPc(lib).catch((e) => { console.warn("pc clip", e); return false; }))) {
        await fresh();
        if (!remote.media[lib]) return null;
        await fetchClip(lib);
      }
      c = await getClip(lib);
    }
    return c ? { ...c, license: c.license || remote.media[lib]?.license || "" } : null;
  }
  const trackKey = (id) => "studio:music:" + id;
  async function localTracks() {
    const keys = ((await ctx.idb("readonly", (s) => s.getAllKeys())) || []).filter((k) => typeof k === "string" && k.startsWith("studio:music:"));
    const out = [];
    for (const k of keys) { const t = await ctx.idb("readonly", (s) => s.get(k)); if (t) { const { blob, ...meta } = t; out.push(meta); } }
    return out;
  }
  async function musicList() {
    await fresh();
    const here = await localTracks(), seen = new Set(remote.music.map((t) => t.id));
    return [...remote.music, ...here.filter((t) => !seen.has(t.id))]
      .map((t) => ({ id: t.id, title: t.title || t.id, credit: t.credit || "", license: t.license || "", source: t.source || "" }));
  }
  async function musicTrack(id) {
    const here = await ctx.idb("readonly", (s) => s.get(trackKey(id)));
    if (here?.blob) return here;
    await fresh();
    const t = remote.music.find((x) => x.id === id);
    if (!t || !api) return null;
    const type = /\.m4a$|\.mp4$/i.test(t.file) ? "audio/mp4" : /\.wav$/i.test(t.file) ? "audio/wav" : /\.ogg$/i.test(t.file) ? "audio/ogg" : "audio/mpeg";
    const blob = await api.read(remote.tree, `music/${t.file}`, type);
    if (!blob) return null;
    const rec = { id, blob, title: t.title || id, credit: t.credit || "", license: t.license || "", source: t.source || "", at: Date.now() };
    await ctx.idb("readwrite", (s) => s.put(rec, trackKey(id)));
    return rec;
  }

  // -- sending a take
  // move (version 38, "💻 העבר למחשב" / "📲 העבר לטלפון"): the edit always goes, with every clip of it this browser has,
  // the media of the edit that the studio does not keep (gallery videos, pictures, sounds: inbox/<req>/media/<id>,
  // listed in localMedia, not in files, so the PC's sync does not copy them), the transcript and the ticket's links.
  async function sendTake(t, { notes, links, withEdit, files, want = null, clips: libs = [], move = false }) {
    if (move) { withEdit = true; libs = [...new Set([...libs, ...(t.edit ? libClips(t.edit).map((c) => c.lib) : []).filter((l) => l && clips.has(l))])]; }
    const req = newId("i"), items = [{ name: `take.${EXT}`, blob: t.perf, type: "application/octet-stream" }];
    let audioStartMs = null; // where the voice starts on the take clock (the PC shifts the transcript by it)
    try {
      const data = await readTake(t.perf);
      audioStartMs = data.header.audio?.startMs ?? null;
      if (data.audio) {
        const ty = data.audio.type || "audio/webm";
        items.push({ name: `voice.${ty.includes("mp4") ? "m4a" : ty.includes("ogg") ? "ogg" : "webm"}`, blob: data.audio, type: ty });
      }
    } catch (e) { console.warn("voice", e); }
    files.forEach((f, i) => items.push({ name: `files/${i}-${safeName(f.name)}`, blob: f, type: f.type || "application/octet-stream", orig: f.name }));
    const up = []; // the phone's clips that are not in the studio yet
    for (const lib of libs) if (!remote.media[lib]) { const c = await getClip(lib); if (c?.blob) up.push(c); }
    const local = []; // move: the edit's own media
    if (move && t.edit) {
      const kept = new Set([...Object.keys(remote.media), ...up.map((c) => c.lib)]), byLib = new Set();
      const e = t.edit;
      for (const [id, lib] of [[e.bg0vid, e.bg0lib], ...(e.bg || []).map((b) => [b.vid, b.lib]), ...(e.media || []).map((m) => [m.vid || m.img, m.lib])])
        if (id && lib && kept.has(lib)) byLib.add(id);
      for (const id of mediaIds(e)) {
        if (byLib.has(id)) continue;
        const m = await ctx.getMedia(id);
        if (m?.blob) local.push(m);
      }
    }
    const total = [...items, ...up, ...local].reduce((a, x) => a + x.blob.size, 0);
    let done = 0;
    const onBytes = (n) => { done += n; progress = { ...progress, done }; paintProgress(); };
    progress = { text: up.length ? "📤 שולח את ההקלטה והקליפים…" : "📤 שולח…", done: 0, total }; paint();
    const changes = {}, pushed = {};
    for (const it of items) Object.assign(changes, await api.write(`inbox/${req}/${it.name}`, it.blob, onBytes));
    for (const c of up) {
      const name = `clip.${/webm/.test(c.type) ? "webm" : /quicktime/.test(c.type) ? "mov" : "mp4"}`;
      Object.assign(changes, await api.write(`media/${c.lib}/${name}`, c.blob, onBytes));
      pushed[c.lib] = clipInfo(c, name);
      changes[`media/${c.lib}/info.json`] = await api.putBlob(new Blob([JSON.stringify(pushed[c.lib], null, 1)], { type: "application/json" }));
    }
    const localMedia = [];
    for (const m of local) {
      const file = `media/${safeName(m.id)}`;
      Object.assign(changes, await api.write(`inbox/${req}/${file}`, m.blob, onBytes));
      const rec = {};
      for (const [k, v] of Object.entries(m)) if (k !== "blob" && (v == null || ["string", "number", "boolean"].includes(typeof v))) rec[k] = v;
      localMedia.push({ ...rec, file, bytes: m.blob.size, type: m.type || m.blob.type || "" });
    }
    const meta = { format: "eliran-studio-inbox", version: 1, id: req, kind: "take", by: myKind(), dev: state.dev, at: Date.now(),
      ...(move ? { move: true, ...(localMedia.length ? { localMedia } : {}), ...(t.transcript?.words?.length ? { transcript: t.transcript } : {}),
        ...(t.opLinks?.length ? { opLinks: t.opLinks } : {}) } : {}),
      take: { id: t.id, name: t.name, ms: t.ms, at: t.at, videoType: t.videoType, dets: t.dets, audioStartMs }, opId: t.opId || null, ...(t.op ? { op: { ...t.op, ...(t.opMats?.length ? { materials: t.opMats } : {}) } } : {}),
      notes, links, markers: t.edit?.markers || [], edit: withEdit && t.edit ? t.edit : null, ...(want ? { want } : {}),
      ...(libs.length ? { clips: libs } : {}),
      files: items.map((x) => ({ name: x.name, bytes: x.blob.size, type: x.type, ...(x.orig ? { orig: x.orig } : {}) })) };
    changes[`inbox/${req}/request.json`] = await api.putBlob(new Blob([JSON.stringify(meta, null, 1)], { type: "application/json" }));
    await api.commit(changes, `${myKind()}: ${move ? "move" : "take"} "${t.name}"` + (up.length ? ` + ${up.length} clip(s)` : ""));
    Object.assign(remote.media, pushed);
    state.sent[t.id] = { req, at: Date.now(), name: t.name, ...(want ? { want, asked: Date.now() } : {}), ...(move ? { move: true } : {}) };
    saveState();
    progress = null;
    return req;
  }

  async function requestDownload(url, from, to, note) {
    const id = newId("r"), now = Date.now();
    const body = { format: "eliran-studio-request", version: 1, id, kind: "download", url, from: from || null, to: to || null,
      note: note || "", by: "phone", at: now, status: "new", updated: now };
    const sha = await api.putBlob(new Blob([JSON.stringify(body, null, 1)], { type: "application/json" }));
    await api.commit({ [`requests/${id}.json`]: sha }, `phone: download request ${id}`);
    state.requests[id] = { at: now, url };
    saveState();
    remote.requests.unshift(body);
    remote.head = null; // the next sync re-reads the tree
    return id;
  }

  // a picture the browser could not fetch (CORS) and no PC is connected here: the PC's sync fetches it into the library
  async function requestImage(url, note) {
    const id = newId("r"), now = Date.now();
    const body = { format: "eliran-studio-request", version: 1, id, kind: "image", url, note: note || "", by: desk() ? "pc" : "phone",
      at: now, status: "new", updated: now };
    const sha = await api.putBlob(new Blob([JSON.stringify(body, null, 1)], { type: "application/json" }));
    await api.commit({ [`requests/${id}.json`]: sha }, `${desk() ? "browser" : "phone"}: image request ${id}`);
    state.requests[id] = { at: now, url };
    saveState();
    remote.requests.unshift(body);
    remote.head = null;
    return id;
  }

  // -- "✨ ערוך לי" (version 14): asking for an edit, the cloud, and what the sent take shows
  async function putJson(path, obj, message) {
    const sha = await api.putBlob(new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" }));
    await api.commit({ [path]: sha }, message);
    remote.head = null; // the next sync re-reads the tree
  }
  async function askEdit(s, note = "") {
    await putJson(`inbox/${s.req}/want.json`, { format: "eliran-studio-want", version: 1, id: s.req, want: "edit", note, at: Date.now() }, `phone: edit ${s.req}`);
    s.want = "edit"; s.asked = Date.now(); saveState();
  }
  // "💬 רק תמלול" (rec 31, session 8): only the words of a take, no Claude. A take not sent yet goes with want "transcribe";
  // one already sent gets inbox/<req>/transcribe.json. The PC's sync (or `studio.py edit-transcripts` in the cloud) writes
  // transcript.json, and the loop above puts it on the take. -> "sent" | "asked"
  async function askTranscript(t) {
    if (!api) throw new Error("הסטודיו לא מחובר (⚙ הגדרות ← 🔗 סטודיו)");
    const s = state.sent[t.id];
    if (s) {
      await putJson(`inbox/${s.req}/transcribe.json`, { format: "eliran-studio-want-transcript", version: 1, id: s.req, at: Date.now() }, `phone: transcript ${s.req}`);
      delete s.tx; saveState();
    } else await sendTake(t, { notes: "", links: [], withEdit: false, files: [], want: "transcribe", clips: [] });
    remote.head = null;
    sync({ quiet: true });
    return s ? "asked" : "sent";
  }
  async function askCloud(s) {
    await putJson(`inbox/${s.req}/cloud.json`, { format: "eliran-studio-cloud", version: 1, id: s.req, at: Date.now() }, `phone: edit ${s.req} in the cloud`);
    s.cloud = Date.now(); saveState();
  }
  // the sentence for a claude.ai/code session (environment "Eliran"), copied in the tap itself (clipboard needs the gesture)
  function openClaude(s) {
    const text = `ערוך את בקשת הסטודיו ${s.req} ("${s.name}"): Follow routines/edit_video.md, start with python scripts/studio.py edit-prep ${s.req}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    window.open("https://claude.ai/code", "_blank", "noopener");
    ctx.say?.("📋 המשפט הועתק. בסשן חדש של הפרויקט Eliran מדביקים ושולחים.");
    setTimeout(() => ctx.say?.(""), 6000);
  }
  // where the edit of a sent take is: {want, st (edit.json), project, waiting, cloud}
  function editState(s) {
    const st = remote.edits.get(s.req) || null;
    const want = s.want === "edit" || remote.wants.has(s.req);
    const asked = s.asked || s.at;
    const slack = st?.status === "failed" ? 0 : 5000; // a new ask always replaces a failure (rec 23: "☁ ערוך בענן" right after it)
    const stale = st && (st.updated || 0) < asked - slack && st.status !== "prep" && st.status !== "working"; // asked again after it
    const cur = stale ? null : st;
    const project = cur?.status === "done" ? remote.projects.find((p) => p.id === cur.project) || remote.projects.find((p) => p.inbox === s.req) : null;
    return { want, st: cur, project, cloud: remote.clouds.has(s.req) || !!s.cloud,
             waiting: want && (!cur || cur.status === "prep" || cur.status === "working") };
  }

  // -- a project from the studio (Claude / the PC) opens in the editor on its take
  async function openProject(p) {
    let t = (await ctx.allTakes()).find((x) => x.id === p.take);
    if (!t && ctx.pc?.on && p.take) { // recorded on the phone: the PC has the copy it received
      const perf = await ctx.pc.take(p.take).catch((e) => { console.warn("pc take", e); return null; });
      if (perf) t = await ctx.importTake(perf, { id: p.take, name: p.title || "הקלטה מהטלפון" });
    }
    if (!t) { alert("ההקלטה של הפרויקט הזה לא נמצאת " + (desk() ? "בדפדפן הזה" : "בטלפון הזה") + " (" + (p.take || "?") + ")."); return; }
    for (const lib of p.media || []) if (!clips.has(lib)) {
      if (await fetchFromPc(lib).catch(() => false)) continue;
      if (!remote.media[lib]) { alert(`הקליפ ${lib} חסר בסטודיו.`); return; }
      await fetchClip(lib);
    }
    const edit = JSON.parse(JSON.stringify(p.edit || {}));
    await bringClips(edit);
    if (t.edit && !confirm(`להחליף את העריכה של "${t.name}" בפרויקט "${p.title || p.id}" מהסטודיו? העריכה הנוכחית תוחלף.`)) return;
    edit.updated = Date.now();
    t.edit = edit;
    await ctx.putTake(t);
    state.opened[p.id] = Date.now(); saveState();
    close();
    ctx.openEditor(t);
  }

  // -- painting
  function paintProgress() {
    const bar = ui.body.querySelector(".st-progress");
    if (!bar || !progress) return;
    bar.querySelector("span").textContent = iso([progress.text, progress.total ? `${mb(progress.done)} / ${mb(progress.total)}` : ""]);
    bar.querySelector("i").style.width = `${progress.total ? Math.round((100 * progress.done) / progress.total) : 0}%`;
  }
  const card = (title, hint) => {
    const s = mk("section", "st-card");
    s.append(mk("h2", "", title));
    if (hint) s.append(mk("p", "st-hint", hint));
    ui.body.append(s);
    return s;
  };
  const button = (text, fn, cls = "") => { const b = mk("button", cls, text); b.onclick = fn; return b; };
  const run = (b, fn) => async () => {
    if (b.disabled) return;
    b.disabled = true;
    try { lastErr = ""; await fn(); } catch (e) { console.error(e); lastErr = why(e); progress = null; } finally { b.disabled = false; paint(); }
  };

  // The panel is rebuilt on every change (a sync every minute too), so what the user types lives here, and a
  // rebuild waits while a field of the panel has the focus.
  const form = { url: "", from: "", to: "", note: "", err: "", open: false };
  let sendForm = null; // {notes, links, files: File[], withEdit} for `sending`
  let paintLater = false;
  const typing = () => { const a = document.activeElement; return ui.body.contains(a) && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"); };
  // focus leaving the panel = paint now; to a button of the panel = its click paints (a rebuild first would lose the tap)
  ui.body.addEventListener("focusout", (e) => { if (paintLater && !ui.body.contains(e.relatedTarget)) setTimeout(() => { if (!typing()) paint(); }, 0); });
  const field = (tag, obj, key, props = {}) => {
    const e = mk(tag, "st-input");
    Object.assign(e, props);
    e.value = obj[key] || "";
    e.oninput = () => { obj[key] = e.value; };
    return e;
  };

  function paint() {
    const fresh = newCount();
    ui.btn.textContent = fresh ? `🎬 סטודיו (${fresh} חדש)` : "🎬 סטודיו";
    if (ui.panel.hidden) return;
    if (typing()) { paintLater = true; return; }
    paintLater = false;
    ui.body.replaceChildren();
    ui.sync.disabled = !api || busy;
    ui.note.textContent = !api ? "" : busy ? "⟳ בודק בסטודיו…" : remote.at ? `מחובר ל-${cfg.repo.split("/")[1]} · נבדק ${when(remote.at)}` : "";
    ui.note.classList.toggle("bad", !!lastErr);
    if (lastErr) ui.note.textContent = "⚠ " + lastErr;
    if (progress) {
      const p = mk("div", "st-progress"); p.append(mk("span"), mk("b")); p.querySelector("b").append(mk("i"));
      ui.body.append(p); paintProgress();
    }
    if (wanted) paintWanted();
    if (arrived) paintArrived();
    if (api && sending) paintSend();
    if (api) paintIncoming();
    paintPc();
    paintPhone(); // the main way to get a clip (version 12): the "אלירן" app on this phone, no PC
    paintClips();
    if (!api) {
      const c = card("🔗 עוד לא מחובר לסטודיו", "הסטודיו מחבר את הטלפון למחשב ול-Claude דרך הריפו הפרטי eliran-studio: לשלוח הקלטות, לקבל פרויקטים. מדביקים פעם אחת את הטוקן ב-⚙ הגדרות ← 🔗 סטודיו.");
      c.append(button("🔗 לחבר עכשיו", () => ctx.openSettings("studio")));
      return;
    }
    paintProjects();
    paintRequests();
    if (!ctx.pc?.on) paintRequestForm();
    paintSent();
  }

  // -- "שלח לסטודיו" on a link in the Newsroom (#get, version 17): the "אלירן" app takes it from the share sheet, or the PC
  function paintWanted() {
    const c = card("⬇ להביא לסטודיו", "בטלפון: משתפים לאפליקציה \"אלירן\", בוחרים התחלה וסוף ומורידים. או מבקשים מהמחשב (למטה, כשהוא דלוק).");
    c.append(mk("b", "st-url", wanted));
    const row = mk("div", "chips");
    if (navigator.share) row.append(button("📱 לשתף לאפליקציה אלירן", () => navigator.share({ url: wanted }).catch(() => {}), "st-main"));
    if (api) row.append(button("💻 שהמחשב יוריד", () => {
      Object.assign(form, { url: wanted, open: true, err: "" }); wanted = ""; paint();
      ui.body.querySelector(".st-more")?.scrollIntoView({ block: "center" });
    }));
    row.append(button("📋 להעתיק", () => navigator.clipboard?.writeText(wanted).catch(() => {})), button("✓ סיימתי", () => { wanted = ""; paint(); }));
    c.append(row);
  }
  function get(url) { wanted = url; open(); }

  // #project of a ticket: the newest project of its takes (or with this id) opens in the editor. -> false when none
  async function openFor(id, takeIds) {
    if (!api) return false;
    await loadClips().catch(() => {});
    await sync({ quiet: true });
    const reqs = takeIds.map((t) => state.sent[t]?.req).filter(Boolean);
    const p = remote.projects.filter((x) => x.id === id || takeIds.includes(x.take) || reqs.includes(x.inbox))
      .sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    if (!p) return false;
    // opened before and not updated since: the user's own work on it stays, no "replace?" question
    const t = (await ctx.allTakes()).find((x) => x.id === p.take);
    if (t?.edit && state.opened[p.id] >= (p.updated || 0)) ctx.openEditor(t);
    else await openProject(p);
    return true;
  }

  // -- a clip that came in by "שתף ← חדר ההקלטה" (sw.js) or from the gallery
  function paintArrived() {
    const c = card(arrived.ok ? "✓ הקליפ הגיע" : "⚠ הקליפ לא נשמר", arrived.ok
      ? "הוא שמור בטלפון (למטה, ב-🎬 קליפים). פרויקט מהסטודיו מכניס אותו לבד; בעורך: \"שמור\" ואז + רקע ← וידאו."
      : "השיתוף הגיע בלי קובץ וידאו, או שהשמירה בטלפון נכשלה. לנסות שוב מהאפליקציה (📲), או 📂 מהגלריה.");
    for (const lib of arrived.libs) { const x = clips.get(lib); if (x) c.append(mk("b", "", x.title)); }
    c.append(button("✓ הבנתי", () => { arrived = null; paint(); }));
  }

  // "💻 הספרייה במחשב הזה" (version 18): only on a computer (or once connected)
  const pcForm = { url: "", from: "", to: "", err: "", status: "" };
  function paintPc() {
    if (!ctx.pc || (!desk() && !ctx.pc.on)) return;
    if (!ctx.pc.on) {
      const c = card("💻 הספרייה במחשב הזה", "כשהסטודיו רץ במחשב: כל הקליפים ב-📚 מדיה בעורך, הורדה ותמלול מיד, בלי GitHub. אם Chrome שואל על גישה למכשיר, לאשר.");
      const b = button("🔌 לחבר", null, "st-main"), row = mk("div", "chips");
      b.onclick = run(b, async () => {
        pcForm.err = "";
        try { await ctx.pc.connect(); await readPc(); }
        catch (e) { console.warn("pc connect", e); pcForm.err = "הסטודיו במחשב לא עונה. להריץ python scripts/studio.py serve (או להתחבר מחדש ל-Windows) ולנסות שוב."; }
      });
      row.append(b);
      c.append(row, mk("p", "st-err", pcForm.err));
      return;
    }
    const c = card("💻 הספרייה במחשב הזה", pcError ? "" : `מחובר · ${pcLib.size} קליפים, כולם ב-📚 מדיה בעורך.`);
    if (pcError) c.append(mk("p", "st-err", pcError + " להפעיל: python scripts/studio.py serve, ואז ⟳."));
    const url = field("input", pcForm, "url", { type: "url", dir: "ltr", placeholder: "להוריד עכשיו: https://www.youtube.com/watch?v=…", autocomplete: "off" });
    const from = field("input", pcForm, "from", { dir: "ltr", placeholder: "0:30" }), to = field("input", pcForm, "to", { dir: "ltr", placeholder: "0:50" });
    from.classList.add("st-time"); to.classList.add("st-time");
    const times = mk("div", "st-times");
    times.append(mk("span", "", "מ-"), from, mk("span", "", "עד"), to);
    const go = button(pcForm.status ? "⬇ מוריד…" : "⬇ להוריד עכשיו", null, "st-main");
    go.disabled = !!pcForm.status;
    go.onclick = async () => {
      pcForm.err = "";
      const u = pcForm.url.trim(), f = parseTime(pcForm.from), e = parseTime(pcForm.to);
      if (!/^https?:\/\/\S+$/.test(u)) pcForm.err = "צריך קישור שמתחיל ב-https://";
      else if (Number.isNaN(f) || Number.isNaN(e)) pcForm.err = "זמן כמו 1:20 או 80";
      else if (f != null && e != null && e <= f) pcForm.err = "הסוף צריך להיות אחרי ההתחלה";
      if (pcForm.err) { paint(); return; }
      pcForm.status = "המחשב מוריד ומתמלל. זה לוקח עד כמה דקות.";
      go.blur(); paint();
      try {
        const lib = await ctx.pc.download(u, pcForm.from.trim(), pcForm.to.trim());
        await readPc(); await fetchFromPc(lib);
        Object.assign(pcForm, { url: "", from: "", to: "" });
        arrived = { ok: true, libs: [lib] };
      } catch (x) { console.warn("pc download", x); pcForm.err = "ההורדה נכשלה: " + (x.message || x.name); }
      pcForm.status = "";
      paint();
    };
    const row = mk("div", "chips");
    row.append(go, button("🗑 נתק", () => { ctx.pc.disconnect(); pcLib = new Map(); pcError = ""; paint(); }));
    c.append(url, times, row, mk("p", "st-hint", pcForm.status), mk("p", "st-err", pcForm.err));
  }
  function paintPhone() {
    const c = desk() ? card("📂 קליפ מקובץ", "קובץ וידאו מהמחשב (אפשר גם לגרור אותו לדף).") : card("📱 קליפ מ-YouTube, בטלפון", "ב-YouTube (או כל אתר): שתף ← אלירן, בוחרים התחלה וסוף, ⬇ הורד. האפליקציה מורידה כאן בטלפון, בלי המחשב, ושולחת לכאן (וגם לגלריה, Movies/Eliran).");
    if (!desk() && !standalone()) c.append(mk("p", "st-hint", "כדי שהקליפ יגיע לכאן לבד: להתקין את הדף כאפליקציה (ב-Chrome ⋮ ← הוספה למסך הבית / התקנה). בלי זה: 📂 לבחור אותו מהגלריה."));
    const pick = mk("input"); pick.type = "file"; pick.accept = "video/*"; pick.multiple = true; pick.hidden = true;
    pick.onchange = async () => {
      const files = [...pick.files]; pick.value = "";
      if (!files.length) return;
      const libs = [];
      try {
        for (const f of files) { const rec = await withSize(localClip(f)); await putClip(rec); libs.push(rec.lib); }
        arrived = { ok: true, libs };
      } catch (e) { console.error(e); arrived = { ok: false, libs: [] }; }
      await loadClips(); paint();
    };
    c.append(pick, button(desk() ? "📂 לבחור קובץ" : "📂 קליפ מהגלריה", () => pick.click()));
  }
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  async function addClips(files) {
    const libs = [];
    try {
      for (const f of files) { const rec = await withSize(localClip(f)); await putClip(rec); libs.push(rec.lib); }
      arrived = { ok: true, libs };
    } catch (e) { console.error(e); arrived = { ok: false, libs: [] }; }
    await loadClips(); open();
  }
  // the same record as sw.js clipRecord() for a file from another app
  function localClip(f) {
    const now = Date.now();
    return { lib: "phone_" + now.toString(36) + Math.random().toString(36).slice(2, 6), blob: f, type: f.type || "video/mp4",
      title: (f.name || "קליפ").replace(/\.[^.]+$/, "").slice(0, 200), channel: "", credit: "", url: "", approved: true, ms: 0, w: 0, h: 0, at: now, from: "gallery" };
  }
  // media/<lib>/info.json for a clip this phone pushes (the Android app's layout, Studio.kt pushClip)
  function clipInfo(c, name) {
    return { id: c.lib, title: c.title || c.lib, channel: c.channel || "", url: c.url || "", credit: c.credit || "",
      license: c.license || "", section: c.section || null, duration: c.ms ? c.ms / 1000 : null, width: c.w || null,
      height: c.h || null, approved: c.approved !== false, from: c.from || "phone",
      repo: { clip: name, bytes: c.blob.size, w: c.w || 0, h: c.h || 0, ms: c.ms || 0, pushed: new Date().toISOString().slice(0, 19) + "Z" } };
  }
  // the library id prefix of a link, as scripts/studio_edit.py video_key: yt_<id> (YouTube), vm_<id> (Vimeo)
  function videoKey(url) {
    const y = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(url || "");
    if (y) return "yt_" + y[1];
    const v = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url || "");
    return v ? "vm_" + v[1] : null;
  }
  // the phone's clips that belong to a take: one of a link it gives (a marker, the card's links or notes), or one its
  // edit already uses (a project opened before)
  function clipsFor(t, f) {
    const urls = [...(t.edit?.markers || []).map((m) => m.link), ...f.links.split(/\s+/), ...(f.notes.match(/https?:\/\/\S+/g) || [])];
    const keys = new Set(urls.map(videoKey).filter(Boolean));
    const used = new Set(t.edit && f.withEdit ? libClips(t.edit).map((x) => x.lib).filter(Boolean) : []);
    const ofKey = (c) => keys.has(videoKey(c.url)) || [...keys].some((k) => c.lib === k || c.lib.startsWith(k + "_"));
    return [...clips.values()].filter((c) => used.has(c.lib) || ofKey(c)).map((c) => c.lib);
  }
  // ms/w/h from the video itself, for clips that came without them
  function withSize(rec) {
    if (rec.ms && rec.w) return Promise.resolve(rec);
    return new Promise((resolve) => {
      const v = document.createElement("video"), url = URL.createObjectURL(rec.blob);
      const done = () => { URL.revokeObjectURL(url); resolve(rec); };
      v.preload = "metadata"; v.muted = true;
      v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) rec.ms = Math.round(v.duration * 1000); rec.w = v.videoWidth; rec.h = v.videoHeight; done(); };
      v.onerror = done; setTimeout(done, 8000);
      v.src = url;
    });
  }
  // the page opened with ?shared=<lib>,… (sw.js): show what came, fill in a missing size
  async function received(list) {
    const libs = list === "error" || list === "none" ? [] : list.split(",").filter((l) => /^[\w.-]+$/.test(l));
    for (const lib of libs) {
      const x = await getClip(lib).catch(() => null);
      if (x && !(x.ms && x.w)) await putClip(await withSize(x));
    }
    await loadClips();
    arrived = { ok: libs.some((l) => clips.has(l)), libs };
    open();
  }

  function paintSend() {
    const t = sending;
    sendForm ??= { notes: "", links: (t.opLinks || []).join("\n"), files: [], withEdit: !!t.edit, clips: null }; // clips null = chosen by clipsFor
    const f = sendForm;
    const c = card(`📤 לשלוח לסטודיו: ${t.name}`, iso([fmt(t.ms), `${mb(t.perf.size)} ביצוע`, t.edit ? "יש עריכה" : ""]));
    const notes = field("textarea", f, "notes", { rows: 3, placeholder: "מה לעשות עם ההקלטה? (הערות ל-Claude, לא חובה)" });
    const links = field("textarea", f, "links", { rows: 2, dir: "ltr", placeholder: "קישורים, אחד בכל שורה" });
    const files = mk("input"); files.type = "file"; files.multiple = true; files.hidden = true;
    const fileNote = mk("span", "st-hint", f.files.length ? iso([`📎 ${f.files.length} קבצים`, mb(f.files.reduce((a, x) => a + x.size, 0))]) : "");
    files.onchange = () => { f.files = [...f.files, ...files.files]; paint(); };
    const row = mk("div", "chips");
    row.append(button("📎 לצרף קבצים", () => files.click()));
    if (f.files.length) row.append(button("✕ בלי הקבצים", () => { f.files = []; paint(); }));
    if (t.edit) {
      const eb = button(f.withEdit ? "✓ עם העריכה" : "בלי העריכה", () => { f.withEdit = !f.withEdit; paint(); });
      eb.setAttribute("aria-pressed", String(f.withEdit));
      row.append(eb);
    }
    // version 15: the phone's clips go with the take (the cloud cannot download YouTube; the PC need not download again)
    const chosen = () => f.clips ?? clipsFor(t, f);
    const crow = mk("div", "chips st-clips");
    const marks = () => { // in place, never a repaint: a repaint on blur would swallow the tap on "send"
      const on = chosen();
      for (const b of crow.querySelectorAll("button")) {
        const c = clips.get(b.dataset.lib), yes = on.includes(c.lib);
        b.textContent = `${yes ? "✓ " : ""}${c.title || c.lib} · ${remote.media[c.lib] ? "כבר בסטודיו" : mb(c.bytes || 0)}`;
        b.setAttribute("aria-pressed", String(yes));
      }
    };
    if (clips.size) {
      crow.append(mk("span", "st-hint", desk() ? "🎬 קליפים מכאן:" : "🎬 קליפים מהטלפון:"));
      for (const c of clips.values()) {
        const b = button("", () => {
          const now = chosen();
          f.clips = now.includes(c.lib) ? now.filter((x) => x !== c.lib) : [...now, c.lib];
          marks();
        });
        b.dataset.lib = c.lib;
        crow.append(b);
      }
      marks();
      links.addEventListener("input", () => f.clips === null && marks()); // a pasted link chooses its clip
      notes.addEventListener("input", () => f.clips === null && marks());
    }
    const other = desk() ? "בטלפון" : "במחשב";
    const go = (want, move = false) => async () => {
      const list = f.links.split(/\s+/).map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x));
      await sendTake(t, { notes: f.notes.trim(), links: list, withEdit: f.withEdit, files: f.files, want, clips: chosen(), move });
      sending = null; sendForm = null;
      ctx.say?.(want ? "✓ נשלח. כשהמחשב דלוק הוא מכין הכל ו-Claude עורך; הפרויקט יחזור לכאן."
        : `✓ הועבר. ${other}: 🎬 סטודיו ← "📥 הקלטות מהמכשיר השני" ← ⬇ פתח כאן.`);
      setTimeout(() => ctx.say?.(""), 4500);
      remote.head = null;
      sync({ quiet: true });
    };
    // version 14: "✨ ערוך לי" is the main way: the PC transcribes, cuts the silences, gets the links, and Claude edits
    const edit = button("✨ ערוך לי", null, "st-main"), send = button(desk() ? "📲 העבר לטלפון" : "💻 העבר למחשב", null);
    edit.onclick = run(edit, go("edit"));
    send.onclick = run(send, go(null, true));
    const actions = mk("div", "chips");
    actions.append(edit, send, button("ביטול", () => { sending = null; sendForm = null; paint(); }));
    c.append(notes, links, row, crow, files, fileNote, actions,
      mk("p", "st-hint", `${desk() ? "📲 העבר לטלפון" : "💻 העבר למחשב"}: ההקלטה עם העריכה, הקליפים והתמונות שלה, כדי להמשיך לעבוד עליה ${other}. ההקלטה נשארת גם כאן.`),
      mk("p", "st-hint", "✨ ערוך לי: המחשב מתמלל, חותך שתיקות ומוריד את הקישורים שבסמנים, ו-Claude עורך: חיתוך טעויות, קליפים בסמנים, כותרת, כתוביות. קליפים ש-Claude מצא בעצמו ממתינים לאישור שלך. הדעה תמיד שלך."));
  }

  // the fallback (version 12): ask the PC, when it is on
  function paintRequestForm() {
    const c = card("");
    c.replaceChildren();
    const det = mk("details", "st-more"); det.open = form.open || !!form.url || !!form.err;
    det.ontoggle = () => { form.open = det.open; };
    det.append(mk("summary", "", "💻 אם המחשב דלוק: לבקש ממנו להוריד"));
    c.append(det);
    const body = mk("div", "st-card-body");
    det.append(mk("p", "st-hint", "המחשב מוריד (כשהוא דלוק) ושולח לכאן קטע חתוך וקטן, 720p. התחלה וסוף לא חובה."), body);
    const url = field("input", form, "url", { type: "url", dir: "ltr", placeholder: "https://www.youtube.com/watch?v=…", autocomplete: "off" });
    const from = field("input", form, "from", { dir: "ltr", placeholder: "0:30", inputMode: "numeric" });
    const to = field("input", form, "to", { dir: "ltr", placeholder: "0:50", inputMode: "numeric" });
    from.classList.add("st-time"); to.classList.add("st-time");
    const note = field("input", form, "note", { placeholder: "הערה (לא חובה)" });
    const times = mk("div", "st-times");
    times.append(mk("span", "", "מ-"), from, mk("span", "", "עד"), to);
    const go = button("⬇ שלח בקשה", null, "st-main");
    go.onclick = run(go, async () => {
      form.err = "";
      const u = form.url.trim(), f = parseTime(form.from), e = parseTime(form.to);
      if (!/^https?:\/\/\S+$/.test(u)) { form.err = "צריך קישור שמתחיל ב-https://"; return; }
      if (Number.isNaN(f) || Number.isNaN(e)) { form.err = "זמן כמו 1:20 או 80"; return; }
      if (f != null && e != null && e <= f) { form.err = "הסוף צריך להיות אחרי ההתחלה"; return; }
      await requestDownload(u, form.from.trim(), form.to.trim(), form.note.trim());
      Object.assign(form, { url: "", from: "", to: "", note: "" });
      schedule();
    });
    body.append(url, times, note, mk("p", "st-err", form.err), go);
  }

  const STATUS = { new: "⏳ ממתין למחשב", working: "⬇ המחשב מוריד…", done: "✓ מוכן", failed: "✗ נכשל" };
  function paintRequests() {
    const mine = Object.keys(state.requests);
    const list = [...remote.requests];
    for (const id of mine) if (!list.find((r) => r.id === id)) list.unshift({ id, url: state.requests[id].url, at: state.requests[id].at, status: "new" });
    if (!list.length) return;
    const c = card("בקשות הורדה");
    const ul = mk("ul", "st-list");
    for (const r of list.slice(0, 12)) {
      const li = mk("li"), head = mk("div", "st-row");
      head.append(mk("b", "st-url", r.url), mk("span", "badge st-" + r.status, STATUS[r.status] || r.status));
      li.append(head, mk("span", "st-meta", iso([when(r.at), r.from || r.to ? `${r.from || "0:00"}–${r.to || "סוף"}` : "", r.by === "phone" ? "" : r.by])));
      if (r.status === "failed" && r.error) li.append(mk("span", "st-err", r.error));
      if (r.status === "done" && r.lib && remote.media[r.lib]) li.append(mk("span", "st-meta", clips.has(r.lib) ? (desk() ? "✓ הקליפ כאן (למטה)" : "✓ הקליפ בטלפון (למטה)") : "הקליפ בסטודיו, למטה"));
      ul.append(li);
    }
    c.append(ul);
  }

  function paintClips() {
    const libs = [...new Set([...Object.keys(remote.media), ...clips.keys()])];
    if (!libs.length) return;
    const c = card("🎬 קליפים", desk() ? "קליפ שכבר כאן אפשר לשמור כקובץ ולבחור בעורך (+ רקע ← וידאו). פרויקט מהסטודיו מכניס אותם לבד." : "קליפ בטלפון אפשר לשמור לגלריה ולבחור בעורך (+ רקע ← וידאו). פרויקט מהסטודיו מכניס אותם לבד.");
    const ul = mk("ul", "st-list");
    for (const lib of libs) {
      const info = remote.media[lib] || {}, local = clips.get(lib);
      const li = mk("li"), row = mk("div", "chips");
      const title = mk("b", "", local?.title || info.title || lib);
      if ((local ? local.approved === false : info.approved === false)) title.append(mk("span", "badge st-new", "ממתין לאישור"));
      li.append(title, mk("span", "st-meta", iso([local?.credit || info.credit, fmt(local?.ms || info.repo?.ms || 0), mb(local?.bytes || info.repo?.bytes || 0), local ? (desk() ? "✓ כאן" : "✓ בטלפון") : "בסטודיו"])));
      if (local) {
        row.append(button(viewing === lib ? "■ סגור" : "▶ צפה", async () => { viewing = viewing === lib ? null : lib; paint(); }));
        row.append(button("שמור", async () => { const x = await getClip(lib); if (x) ctx.download(x.blob, `${safeName(x.title)}.mp4`); }));
        row.append(button(desk() ? "🗑 מהדפדפן" : "🗑 מהטלפון", async () => {
          if (!confirm(`למחוק את "${local.title}" ${desk() ? "מהדפדפן" : "מהטלפון"}? הוא נשאר בסטודיו.`)) return;
          await delClip(lib); if (viewing === lib) viewing = null; await loadClips(); paint();
        }, "danger"));
      } else if (remote.media[lib]) {
        const b = button(desk() ? "⇩ הורד לכאן" : "⇩ הורד לטלפון", null);
        b.onclick = run(b, () => fetchClip(lib));
        row.append(b);
      }
      li.append(row);
      if (viewing === lib && local) {
        const v = mk("video", "st-video"); v.controls = true; v.playsInline = true;
        getClip(lib).then((x) => { if (!x) return; if (viewUrl) URL.revokeObjectURL(viewUrl); viewUrl = URL.createObjectURL(x.blob); v.src = viewUrl; });
        li.append(v);
      }
      ul.append(li);
    }
    c.append(ul);
  }

  function paintProjects() {
    if (!remote.projects.length) return;
    const c = card("📁 פרויקטים מהסטודיו", "נפתחים בעורך על ההקלטה שלהם, עם הקליפים שהם צריכים.");
    const ul = mk("ul", "st-list");
    for (const p of remote.projects) {
      const li = mk("li"), row = mk("div", "chips");
      const title = mk("b", "", p.title || p.id);
      if (!state.opened[p.id]) title.append(mk("span", "badge", "חדש"));
      li.append(title, mk("span", "st-meta", iso([when(p.updated || 0), p.by, `${(p.media || []).length} קליפים`])));
      if (p.summary) li.append(mk("p", "st-sum", p.summary));
      const b = button("✂ פתח בעורך", null, "st-main");
      b.onclick = run(b, () => openProject(p));
      row.append(b);
      li.append(row);
      ul.append(li);
    }
    c.append(ul);
  }

  // version 38: "📥 הקלטות מהמכשיר השני"
  function paintIncoming() {
    const list = remote.incoming || [];
    if (!list.length) return;
    const c = card("📥 הקלטות מהמכשיר השני", "הקלטות ששלחת " + (desk() ? "מהטלפון" : "מהמחשב") + " (📤 בהקלטה). פותחים כאן וממשיכים לעבוד; העריכה עוברת איתן.");
    const ul = mk("ul", "st-list");
    for (const x of list) {
      const { meta } = x, st = incomingState(x), li = mk("li"), head = mk("div", "st-row"), row = mk("div", "chips");
      const name = mk("b", "", meta.take.name || x.req);
      if (!state.got[x.req] && st !== "same") name.append(mk("span", "badge", "חדש"));
      head.append(name);
      if (st === "same") head.append(mk("span", "badge done", "✓ כבר כאן"));
      else if (st === "newer") head.append(mk("span", "badge done", "✓ כאן, והעריכה כאן חדשה יותר"));
      else if (st === "older") head.append(mk("span", "badge st-new", "יש כאן גרסה ישנה יותר"));
      li.append(head, mk("span", "st-meta", iso([whoSent(meta), when(meta.at || idTime(x.req)), fmt(meta.take.ms || 0), x.perf ? mb(x.perf) : "",
        meta.edit ? "עם עריכה" : "", meta.want === "edit" ? "נשלחה לעריכה של Claude" : ""])));
      if (meta.notes) li.append(mk("p", "st-sum", meta.notes));
      if (st === "new" || st === "older") {
        const b = button(st === "new" ? "⬇ פתח כאן" : "⬇ קבל את הגרסה הזו", null, "st-main");
        b.onclick = run(b, () => receiveTake(x));
        row.append(b);
      } else {
        const b = button("✂ פתח בעורך", null);
        b.onclick = run(b, async () => { const t = (await ctx.allTakes()).find((y) => y.id === meta.take.id); if (t) { close(); ctx.openEditor(t); } });
        row.append(b);
        if (st === "newer") { const r = button("⬇ קבל בכל זאת", null); r.onclick = run(r, () => receiveTake(x)); row.append(r); }
      }
      row.append(button("✕ הסתר", () => { state.hide = [...state.hide, x.req].slice(-300); saveState(); remote.incoming = remote.incoming.filter((y) => y.req !== x.req); paint(); }));
      li.append(row);
      ul.append(li);
    }
    c.append(ul);
  }

  function paintSent() {
    const sent = Object.entries(state.sent).sort((a, b) => b[1].at - a[1].at).slice(0, 10);
    if (!sent.length) return;
    const c = card("📤 הקלטות שנשלחו");
    const ul = mk("ul", "st-list");
    for (const [, s] of sent) {
      const li = mk("li"), head = mk("div", "st-row");
      const got = remote.received.has(s.req);
      if (s.move) { // version 38: moved to the other device, not sent to the PC's studio
        const there = desk() ? "בטלפון" : "במחשב", took = remote.taken?.has(s.req);
        head.append(mk("b", "", s.name || s.req), mk("span", "badge " + (took ? "done" : "st-new"), took ? `✓ נפתח ${there}` : `⏳ מחכה ${there}`));
        li.append(head, mk("span", "st-meta", when(s.at)));
        ul.append(li);
        continue;
      }
      head.append(mk("b", "", s.name || s.req), mk("span", "badge " + (got ? "done" : "st-new"), got ? "✓ הגיע למחשב" : "⏳ עוד לא נאסף"));
      if (s.tx) head.append(mk("span", "badge done", "📝 תמלול בעורך"));
      li.append(head, mk("span", "st-meta", when(s.at)));
      paintEdit(li, s, got);
      ul.append(li);
    }
    c.append(ul);
  }

  // the edit of one sent take (version 14): ask, wait, the result, a failure, the cloud when the PC is off or failed
  // (version 23: also after a failure on the PC, and status "cloud" = the PC handed it to the cloud itself)
  function paintEdit(li, s, got) {
    const e = editState(s), row = mk("div", "chips"), where = (st) => (st.by === "cloud" ? "בענן" : "במחשב");
    const box = mk("div", "st-edit");
    if (!e.want) {
      const b = button("✨ ערוך לי", null);
      b.onclick = run(b, async () => { await askEdit(s); ctx.say?.("✓ ביקשתי עריכה."); setTimeout(() => ctx.say?.(""), 3000); sync({ quiet: true }); });
      row.append(b);
    } else if (e.st?.status === "prep" || e.st?.status === "working") {
      box.append(mk("span", "badge st-new", `⏳ ${e.st.note || "בעבודה"} (${where(e.st)})`));
    } else if (e.st?.status === "done") {
      box.append(mk("span", "badge done", "✨ ערוך"));
      if (e.st.note) box.append(mk("p", "st-sum", e.st.note));
      if (e.project) { const b = button("✂ פתח בעורך", null, "st-main"); b.onclick = run(b, () => openProject(e.project)); row.append(b); }
    } else if (e.st?.status === "cloud") { // the PC could not run Claude and handed it to the cloud itself
      box.append(mk("span", "badge st-new", "☁ נשלח לענן, מחכה ל-Claude"));
      if (e.st.note) box.append(mk("p", "st-sum", e.st.note));
    } else if (e.st?.status === "failed") {
      box.append(mk("span", "badge st-failed", "✗ העריכה נכשלה"), mk("p", "st-sum", e.st.error || ""));
      const b = button("✨ נסה שוב", null);
      b.onclick = run(b, async () => { await askEdit(s); sync({ quiet: true }); });
      row.append(b);
    } else {
      box.append(mk("span", "badge st-new", e.cloud ? "☁ נשלח לענן, מחכה ל-Claude" : got ? "⏳ ממתין לעריכה" : "✨ ממתין למחשב"));
    }
    // the PC did not take it (off?) or failed: the cloud, while nothing is working on it
    const failed = e.st?.status === "failed";
    if (e.want && (!got || failed) && !(e.st && ["prep", "working", "done", "cloud"].includes(e.st.status)) && !(e.cloud && !e.st)) {
      box.append(mk("p", "st-hint", (failed ? "או לערוך בענן" : "המחשב כבוי? אפשר לערוך בענן") + ", בלי הורדות מ-YouTube (קליפים מאפליקציית אלירן כן עוברים)."));
      if (remote.config?.cloudEdit) {
        const b = button("☁ ערוך בענן", null);
        b.onclick = run(b, async () => { await askCloud(s); if (e.st?.status === "failed") await askEdit(s); sync({ quiet: true }); });
        row.append(b);
      } else row.append(button("🤖 פתח בקלוד", () => openClaude(s)));
    }
    if (row.childElementCount) box.append(row);
    if (box.childElementCount) li.append(box);
  }

  // new for the chip: projects not opened yet + clips of own requests that arrived and were not seen in the panel
  function newCount() {
    const seen = new Set(state.seen);
    let n = remote.projects.filter((p) => !state.opened[p.id] && !seen.has("p:" + p.id + ":" + p.updated)).length;
    n += (remote.incoming || []).filter((x) => !state.got[x.req] && !seen.has("in:" + x.req) && !here.has(x.meta.take.id)).length;
    for (const lib of clips.keys()) if (!seen.has("c:" + lib)) n++;
    return n;
  }
  function markSeen() {
    state.seen = [...remote.projects.map((p) => "p:" + p.id + ":" + p.updated), ...[...clips.keys()].map((l) => "c:" + l),
      ...(remote.incoming || []).map((x) => "in:" + x.req)].slice(-200);
    saveState();
  }

  function open(take) {
    if (take && take !== sending) { sending = take; sendForm = null; }
    ui.panel.hidden = false;
    paint();
    markSeen();
    sync({ quiet: true });
    if (ctx.pc?.on) readPc().then(paint);
    loadHere().then(paint).catch(() => {});
  }
  function close() {
    ui.panel.hidden = true;
    viewing = null;
    if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
    markSeen(); paint(); schedule();
  }
  ui.btn.onclick = () => open();
  ui.close.onclick = close;
  ui.sync.onclick = () => { remote.head = null; sync(); };

  // ---- the "🔗 סטודיו" tab of ⚙ הגדרות -----------------------------------------------------------------------
  function buildSettings(list) {
    const box = mk("section");
    const top = mk("div", "set-top"); top.append(mk("b", "", "🔗 חיבור לסטודיו"));
    box.append(top, mk("p", "", "הטוקן נשמר רק בדפדפן הזה" + (desk() ? "" : " בטלפון") + ", ונשלח רק ל-GitHub. הוא מאפשר לשלוח הקלטות למחשב ול-Claude ולקבל מהם קליפים ופרויקטים (הריפו הפרטי eliran-studio)."));
    const status = mk("p", "set-note" + (api ? " ok" : ""), api ? `✓ מחובר (${cfg.repo})` : "עוד לא מחובר.");
    const input = mk("input", "st-input"); input.type = "password"; input.dir = "ltr"; input.autocomplete = "off"; input.spellcheck = false;
    input.placeholder = api ? "להדביק טוקן חדש כדי להחליף" : "github_pat_…";
    const row = mk("div", "chips");
    const save = button("💾 שמור ובדוק", null);
    const buildSettingsAgain = () => { list.replaceChildren(); buildSettings(list); };
    save.onclick = async () => {
      const token = input.value.trim();
      if (!/^(github_pat_|ghp_)[\w]+$/.test(token)) { status.className = "set-note"; status.textContent = "זה לא נראה כמו טוקן של GitHub (מתחיל ב-github_pat_)."; return; }
      save.disabled = true; status.className = "set-note"; status.textContent = "בודק…";
      const next = { ...loadCfg(), token };
      try {
        await makeApi(next).head();
        cfg = next; saveCfg(cfg); api = makeApi(cfg); input.value = "";
        status.className = "set-note ok"; status.textContent = `✓ מחובר (${cfg.repo}). אפשר לסגור.`;
        remote.head = null; sync({ quiet: true });
        buildSettingsAgain();
      } catch (e) { status.textContent = "⚠ " + why(e); }
      finally { save.disabled = false; }
    };
    row.append(save);
    if (api) row.append(button("🗑 נתק", () => {
      if (!confirm("למחוק את הטוקן " + (desk() ? "מהדפדפן הזה" : "מהטלפון") + "? הקלטות וקליפים שכבר כאן נשארים.")) return;
      cfg = { ...cfg, token: "" }; saveCfg(cfg); api = null; clearTimeout(timer);
      remote = emptyRemote();
      buildSettingsAgain(); paint();
    }, "danger"));
    box.append(input, row, status);
    const how = mk("p", "", "טוקן חדש: github.com ← Settings ← Developer settings ← Fine-grained tokens. Only select repositories = eliran-studio, ובהרשאות Contents: Read and write.");
    box.append(how);
    list.append(box);
  }

  // the first check a few seconds after the page opens (not during the camera start)
  if (api) setTimeout(async () => { await loadClips().catch(() => {}); sync({ quiet: true }); }, 4000);
  window.__studio = { sync, open, close, received, editState, ticket, get incoming() { return remote.incoming; }, get remote() { return remote; }, get state() { return state; }, get clips() { return clips; }, get busy() { return busy; }, cfg: () => cfg };
  return { addClips, open, close, sync, get, openFor, buildSettings, sent: (id) => state.sent[id] || null, loadClips, received, libraryList, libraryClip, musicList, musicTrack,
    presetsChanged, refreshPresets, connected: () => !!api, askTranscript, requestDownload: (url, note) => requestDownload(url, null, null, note), requestImage, assetFile, ticket };
}
