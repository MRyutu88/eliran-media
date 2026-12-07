// The editor (editor.js), the media window (session 6 of docs/upgrade_plan.md, sketch design/rec/png/p2_media.png):
// the "library" panel ("📚 מדיה" in the media tray) with three tabs:
//   בפרויקט   the pictures and videos of this edit, and what was pasted / uploaded / brought by a link here
//   המאגר שלי the asset library (assets.js), search by name or tag, tag chips; shared with the PC by the studio repo
//   קליפים    the studio's clips (p_library.js libraryPanel, as before)
//   📰 חומרים  (session 10, only on a take of a Newsroom ticket) the ticket's news stories (ticket.js mats: the take's
//             opMats, else the open ticket's, else tickets/<opId>.json in the studio repo): title, source, summary, the
//             article, its pictures (a tap brings one in by runLink) and its clips (▶: runLink, so the PC / the app / a
//             request downloads it)
// Actions: 📋 הדבק (navigator.clipboard.read: a picture, or a link), 🔗 קישור (links.js bring), ⬆ העלאה (a file).
// A selected tile shows the footer: "כתמונה קופצת" / "כווידאו קופץ", "כרקע", ⭐ (save to the library: name and tags);
// a library tile has ✎ (name, tags, delete) instead. A library item enters the edit as "media:a_<id>" (assets.toMedia).
// On a computer the panel is the side panel, and Ctrl+V anywhere in the editor pastes (desk.js -> cmd.paste / cmd.link).
import { VOL } from "../layers.js";
import { searchAssets, tagsOf, extOf, TAGS } from "../assets.js";
import { bring, findUrl } from "../links.js";
import { el } from "./util.js";

export function install(E) {
  const { ctx } = E;
  const addImagePop = (...a) => E.addImagePop(...a);
  const addMedia = (...a) => E.addMedia(...a);
  const addPop = (...a) => E.addPop(...a);
  const addSegment = (...a) => E.addSegment(...a);
  const addVideo = (...a) => E.addVideo(...a);
  const credit = (...a) => E.credit(...a);
  const isVideoFile = (...a) => E.isVideo(...a);
  const libraryPanel = (...a) => E.libraryPanel(...a);
  const loadMedia = (...a) => E.loadMedia(...a);
  const pause = (...a) => E.pause(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const videoError = (...a) => E.videoError(...a);

  const urls = new Map(); // object URLs of tiles: "p:<mid>" / "a:<id>:<file>" (small, kept for the page's life)
  const urlOf = (key, blob) => { if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob)); return urls.get(key); };
  // The tile's checker under a transparent picture: light (most logos are dark), dark for a light picture (a white
  // logo). Measured once per picture on a 24 px copy: the mean brightness of its visible pixels.
  const light = new Map(); // src -> true (a light picture)
  function picImg(pic, src) {
    const i = el("img"); i.src = src; i.alt = ""; i.loading = "lazy";
    const mark = () => pic.classList.toggle("dark", !!light.get(src));
    if (light.has(src)) mark();
    else i.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 24;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(i, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        let sum = 0, n = 0;
        for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 80) { sum += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]; n++; }
        light.set(src, n > 0 && n < 24 * 24 * 0.9 && sum / n > 190); // an opaque picture covers its checker anyway
      } catch { light.set(src, false); }
      mark();
    };
    pic.append(i);
  }
  // the window's state on the open editor
  function st() {
    return (E.S.mw ??= { tab: "project", sel: null, q: "", tag: "", added: [], meta: new Map(), assets: null, note: "", bad: false,
      link: false, busy: false, star: false, loading: false, news: null, newsLoading: false });
  }
  // the ticket's stories (session 10), once per open editor
  const opId = () => E.S?.rec?.opId || "";
  function loadNews() {
    const mw = st(), s0 = E.S;
    if (mw.news || mw.newsLoading || !opId() || !ctx.ticketMats) return;
    mw.newsLoading = true;
    Promise.resolve(ctx.ticketMats(opId(), E.S.rec)).catch(() => []).then((list) => {
      if (E.S !== s0) return;
      mw.news = Array.isArray(list) ? list : []; mw.newsLoading = false; paint();
    });
  }
  const open = () => E.S?.sel === "library";
  const paint = () => { if (E.S && open()) sheet(); };
  const openLink = (u) => (window.__recOpenLink ? window.__recOpenLink(u) : location.assign(u));

  // ---- what is in the project ---------------------------------------------------------------------------------
  function projectIds() {
    const ed = E.S.edit, ids = [];
    const add = (x) => { if (x && !ids.includes(x)) ids.push(x); };
    add(ed.bg0img); add(ed.bg0vid);
    for (const b of ed.bg) { add(b.img); add(b.vid); }
    for (const m of ed.media) { add(m.img); add(m.vid); }
    for (const x of st().added) add(x);
    return ids;
  }
  async function loadMeta(ids) {
    const mw = st(), s0 = E.S;
    let got = false;
    for (const id of ids) {
      if (mw.meta.has(id)) continue;
      let m = null;
      try { m = await ctx.media.get(id); } catch (e) { console.warn("media", id, e); }
      if (E.S !== s0) return;
      mw.meta.set(id, m ? { name: m.name || "", type: m.type || "", kind: m.kind || "image", blob: m.blob, src: m.src } : { missing: true });
      got = true;
    }
    if (got) paint();
  }
  async function loadAssets() {
    const mw = st(), s0 = E.S;
    if (mw.loading || !ctx.assets) return;
    mw.loading = true;
    try { const list = await ctx.assets.all(); if (E.S === s0) mw.assets = list; }
    catch (e) { console.warn("assets", e); if (E.S === s0) mw.assets = []; }
    if (E.S === s0) { mw.loading = false; paint(); }
  }
  // the studio sync brought changes (studio.js syncAssets)
  function assetsSynced() { if (E.S?.mw) { E.S.mw.assets = null; if (open()) loadAssets(); } }

  // ---- in: a file, the clipboard, a link -------------------------------------------------------------------------
  async function addFile(file, src) {
    if (!E.S) return null;
    const image = file.type.startsWith("image/"), video = !image && isVideoFile(file);
    if (!image && !video) { note("⚠ אפשר להוסיף כאן תמונה או וידאו.", true); return null; }
    pause();
    const got = image ? await addMedia(file) : await addVideo(file);
    if (!got || !E.S) return null;
    if (src) { try { const m = await ctx.media.get(got.id); if (m) await ctx.media.put({ ...m, src }); } catch (e) { console.warn(e); } }
    const mw = st();
    if (!mw.added.includes(got.id)) mw.added.push(got.id);
    mw.meta.delete(got.id);
    Object.assign(mw, { tab: "project", sel: { type: "project", id: got.id }, star: false, link: false, note: "", bad: false });
    if (open()) sheet(); else select("library");
    return got.id;
  }
  function note(text, bad = false) { if (!E.S) return; const mw = st(); mw.note = text; mw.bad = bad; paint(); }
  async function runLink(url) {
    const s0 = E.S, mw = st();
    if (mw.busy) return;
    pause();
    Object.assign(mw, { busy: true, link: false, note: "", bad: false });
    if (!open()) select("library"); else sheet();
    let r = null, err = null;
    try {
      r = await bring(url, { pc: ctx.pc, studio: ctx.studio, open: openLink, state: (t) => { if (E.S === s0) { mw.note = t; paint(); } } });
    } catch (e) { err = e; }
    if (E.S !== s0) return;
    mw.busy = false;
    if (err) { note("⚠ " + err.message, true); return; }
    if (r.kind === "file") { mw.note = ""; await addFile(r.file, r.src); return; }
    if (r.kind === "clip") { E.S.library = null; mw.tab = "clips"; note("✓ הקליפ ירד למחשב: הוא ברשימה, ▭ כרקע או ⧉ קופץ."); return; }
    if (r.kind === "app") { note("📱 נפתחה אפליקציית אלירן עם הקישור: בוחרים קטע ו-⬇ הורד, והקליפ חוזר לכאן לבד."); return; }
    note(r.what === "image" ? "📨 נשלח למחשב: התמונה תופיע ב\"המאגר שלי\" אחרי הסנכרון הבא שלו."
      : "📨 נשלח למחשב: הקליפ יופיע ב\"קליפים\" כשהמחשב יוריד אותו.");
  }
  async function pasteButton() {
    pause();
    let items = null;
    try { items = await navigator.clipboard.read(); } catch { items = null; }
    if (!E.S) return;
    if (items) {
      for (const it of items) {
        const t = it.types.find((x) => x.startsWith("image/"));
        if (t) { const b = await it.getType(t); await addFile(new File([b], `הדבקה.${extOf(t)}`, { type: t })); return; }
      }
      for (const it of items) {
        if (!it.types.includes("text/plain")) continue;
        const u = findUrl(await (await it.getType("text/plain")).text());
        if (u) { await runLink(u); return; }
      }
    } else {
      try { const u = findUrl(await navigator.clipboard.readText()); if (u) { await runLink(u); return; } } catch { /* no access */ }
    }
    const mw = st();
    mw.link = true;
    note(items ? "בלוח אין תמונה או קישור. להעתיק תמונה או קישור ולנסות שוב, או להדביק כאן:"
      : "הדפדפן לא נתן לקרוא את הלוח. להדביק כאן (לחיצה ארוכה ← הדבק):");
  }
  function upload() {
    const inp = el("input");
    inp.type = "file"; inp.accept = "image/*,video/mp4,video/quicktime,video/*";
    inp.onchange = () => { const f = inp.files?.[0]; if (f) addFile(f); };
    inp.click();
  }

  // ---- out: into the edit ---------------------------------------------------------------------------------------
  async function use(as) {
    const mw = st(), s = mw.sel, s0 = E.S;
    if (!s) return;
    pause();
    let mid = s.id, entry = null;
    if (s.type === "asset") {
      note("⇩ מביא מהמאגר…");
      let r = null;
      try { r = await ctx.assets.toMedia(s.id); } catch (e) { console.warn("asset", e); }
      if (E.S !== s0) return;
      if (!r) { note("⚠ הקובץ לא ירד מהסטודיו. לבדוק את החיבור ולנסות שוב.", true); return; }
      mid = r.mid;
      const a = (mw.assets || []).find((x) => x.id === s.id);
      if (a?.src) entry = { title: a.name, url: a.src, credit: a.credit, lib: mid };
    } else {
      const m = mw.meta.get(mid);
      if (m?.src) entry = { title: m.name, url: m.src, lib: mid };
    }
    const rec = await ctx.media.get(mid);
    if (E.S !== s0) return;
    if (!rec?.blob) { note("⚠ הקובץ לא נמצא בטלפון.", true); return; }
    try { await loadMedia([mid]); } catch (e) { if (E.S === s0) note("⚠ " + videoError(e), true); return; }
    if (E.S !== s0) return;
    mw.note = ""; mw.bad = false;
    if (!mw.added.includes(mid)) mw.added.push(mid);
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500)));
    if (rec.kind === "video") {
      const src = E.S.videos.get(mid);
      if (!src) { note("⚠ הווידאו לא נפתח.", true); return; }
      if (as === "pop") addPop(mid, src, {}, entry);
      else addSegment({ vid: mid, vfrom: 0, layout: "full", vol: VOL }, entry);
      return;
    }
    if (!E.S.bmp.get(mid)) { note("⚠ לא הצלחתי לפתוח את התמונה.", true); return; }
    if (as === "react") { // version 33: the picture of the reaction that asked for it (pickReactImage)
      const fx = E.S.edit.effects.find((x) => x.id === mw.forReact);
      mw.forReact = null;
      if (fx) { const before = E.snap(); fx.img = mid; delete fx.emoji; E.changed(before); }
      select(fx?.id ?? null);
      return;
    }
    if (as === "pop") { if (entry) credit(entry); addImagePop({ id: mid, type: rec.type || "" }, t); }
    else addSegment({ img: mid, fit: "cover" }, entry);
  }
  // ⭐ from an item's panel: the window opens on that picture with the save form
  function starMedia(mid) {
    if (!E.S || !mid) return;
    const mw = st();
    if (!mw.added.includes(mid)) mw.added.push(mid);
    Object.assign(mw, { tab: "project", sel: { type: "project", id: mid }, star: true, note: "", bad: false });
    select("library");
  }

  // ---- the window ---------------------------------------------------------------------------------------------
  function mediaWindow(body) {
    const mw = st();
    if (!mw.assets) loadAssets();
    const ids = projectIds();
    loadMeta(ids);
    const shown = ids.filter((id) => { const m = mw.meta.get(id); return !m || (!m.missing && m.kind !== "audio"); });
    const live = (mw.assets || []).filter((a) => !a.deleted);

    // tabs
    const tabs = el("div", "seg mw-tabs");
    tabs.setAttribute("role", "tablist");
    if (opId()) loadNews();
    for (const [k, text, n] of [["project", "בפרויקט", shown.length], ["mine", "המאגר שלי", mw.assets ? live.length : null],
      ["clips", "קליפים", E.S.library?.clips?.length ?? null], ...(opId() ? [["news", "📰 חומרים", mw.news ? mw.news.length : null]] : [])]) {
      const b = el("button", "", n == null ? text : `${text} · ${n}`);
      b.dataset.tab = k;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-pressed", String(mw.tab === k));
      b.onclick = () => { Object.assign(mw, { tab: k, sel: null, star: false }); sheet(); };
      tabs.append(b);
    }
    // actions
    const acts = el("div", "mw-acts");
    const act = (id, text, fn) => { const b = el("button", "", text); b.id = id; b.disabled = mw.busy; b.onclick = fn; acts.append(b); };
    act("mw-paste", "📋 הדבק", pasteButton);
    act("mw-link", "🔗 קישור", () => { mw.link = !mw.link; mw.note = ""; sheet(); });
    act("mw-upload", "⬆ העלאה", upload);
    body.append(tabs, acts);
    if (mw.link) {
      const row = el("div", "mw-linkrow"), inp = el("input", "ed-word"), go = el("button", "st-main", "הבא");
      inp.type = "url"; inp.dir = "ltr"; inp.id = "mw-url"; inp.placeholder = "https://…";
      inp.addEventListener("paste", (e) => { // a picture pasted into the field
        const f = [...(e.clipboardData?.files || [])][0];
        if (f) { e.preventDefault(); addFile(f); }
      });
      const goOn = () => { const u = findUrl(inp.value); if (u) runLink(u); else note("⚠ זה לא נראה כמו קישור (https://…).", true); };
      inp.onkeydown = (e) => { if (e.key === "Enter") goOn(); };
      go.onclick = goOn;
      row.append(inp, go);
      body.append(row);
      setTimeout(() => inp.focus(), 0);
    }
    if (mw.note) { const p = el("p", mw.bad ? "ed-warn" : "ed-tip", mw.note); p.id = "mw-note"; body.append(p); }

    if (mw.tab === "clips") { libraryPanel(body); return; }
    if (mw.tab === "news") { newsPanel(body); return; }
    if (mw.tab === "project") {
      const grid = el("div", "mw-grid");
      if (!shown.length) body.append(el("p", "ed-tip", "עוד אין תמונות או סרטונים בפרויקט. 📋 הדבק, 🔗 קישור או ⬆ העלאה, או מ\"המאגר שלי\"."));
      for (const id of shown) grid.append(projectTile(id));
      body.append(grid);
    } else {
      const q = el("input", "ed-word ed-search"), chipsRow = el("div", "chips mw-tags"), grid = el("div", "mw-grid");
      q.type = "search"; q.dir = "auto"; q.placeholder = "🔎 חיפוש בשם או בתגית"; q.value = mw.q;
      const fill = () => {
        grid.replaceChildren();
        if (!mw.assets) { grid.append(el("p", "ed-tip", "טוען את המאגר…")); return; }
        const hits = searchAssets(mw.assets, mw.q, mw.tag);
        if (!hits.length) grid.append(el("p", "ed-tip", live.length ? "אין פריט שמתאים לחיפוש." : "המאגר ריק. ⭐ על תמונה בפרויקט שומר אותה כאן, לכל סרטון."));
        for (const a of hits) grid.append(assetTile(a));
      };
      for (const t of ["", ...tagsOf(live)]) {
        const b = el("button", "", t || "הכל");
        b.setAttribute("aria-pressed", String(mw.tag === t));
        b.onclick = () => { mw.tag = t; mw.sel = null; mw.star = false; sheet(); };
        chipsRow.append(b);
      }
      q.oninput = () => { mw.q = q.value; fill(); };
      body.append(q, chipsRow, grid);
      fill();
    }
    if (mw.sel) body.append(mw.star ? starForm() : footer());
  }
  // "📰 חומרים": a card per story of the ticket
  const SITE = { youtube: "YouTube", vimeo: "Vimeo", file: "וידאו" };
  function newsPanel(body) {
    const mw = st();
    if (!mw.news) { body.append(el("p", "ed-tip", "טוען את החומרים של הטיקט…")); return; }
    if (!mw.news.length) {
      body.append(el("p", "ed-tip", "אין ידיעות בטיקט הזה. בחדר החדשות: \"🔗 קשר לסרטון\" על ידיעה, ואז \"🎙 הקלט\" שוב מהטיקט (או אחרי ריצת הבוקר)."));
      return;
    }
    const list = el("div", "mw-news");
    mw.news.forEach((m, i) => {
      const card = el("article", "mw-story");
      card.dataset.i = String(i);
      const h = el("b", "", m.t || m.l); h.dir = "auto";
      card.append(h);
      if (m.src) card.append(el("small", "", m.src));
      if (m.s) { const p = el("p", "", m.s); p.dir = "auto"; card.append(p); }
      if (m.img.length || m.vid.length) {
        const row = el("div", "mw-srow");
        for (const u of m.img) {
          const b = el("button", "mw-spic");
          b.title = "להכניס את התמונה לפרויקט";
          b.setAttribute("aria-label", `תמונה מ"${m.t || "הידיעה"}": להכניס לפרויקט`);
          const img = el("img"); img.src = u; img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
          img.onerror = () => { img.remove(); b.textContent = "🖼"; };
          b.append(img);
          b.disabled = mw.busy;
          b.onclick = () => runLink(u);
          row.append(b);
        }
        for (const v of m.vid) {
          const b = el("button", "mw-svid", `▶ ${SITE[v.site] || "קליפ"}`);
          b.title = v.url; b.disabled = mw.busy;
          b.onclick = () => runLink(v.url);
          row.append(b);
        }
        card.append(row);
      }
      if (m.l) { const a = el("a", "mw-sl", "לכתבה ↗"); a.href = m.l; a.target = "_blank"; a.rel = "noopener"; card.append(a); }
      list.append(card);
    });
    body.append(el("p", "ed-tip", "הקשה על תמונה מכניסה אותה ל\"בפרויקט\"; ▶ מוריד את הקליפ (מחשב או אפליקציה)."), list);
  }
  function tile(key, name, sub, img, video) {
    const mw = st(), b = el("button", "mw-tile");
    b.dataset.key = key;
    const sel = mw.sel && `${mw.sel.type}:${mw.sel.id}` === key;
    b.setAttribute("aria-pressed", String(!!sel));
    const pic = el("span", "mw-pic");
    if (img) picImg(pic, img); else pic.append(el("span", "", video ? "🎬" : "🖼"));
    if (video) pic.append(el("i", "mw-vid", "▶"));
    b.append(pic, el("b", "", name || ""), el("small", "", sub || ""));
    return b;
  }
  function projectTile(id) {
    const mw = st(), m = mw.meta.get(id), video = m?.kind === "video";
    const img = m?.blob && !video ? urlOf("p:" + id, m.blob) : E.S.thumbs.get(id);
    const b = tile("project:" + id, m?.name?.replace(/\.\w{2,4}$/, "") || (video ? "וידאו" : "תמונה"), video ? "וידאו" : "תמונה", img, video);
    b.onclick = () => { mw.sel = { type: "project", id }; mw.star = false; sheet(); };
    return b;
  }
  function assetTile(a) {
    const mw = st(), video = /^video\//.test(a.type);
    let img = null;
    if (!video && a.here) img = urls.get(`a:${a.id}:${a.file}`) || null;
    const b = tile("asset:" + a.id, a.name, a.tags.join(" · "), img, video);
    if (!video && !img) { // the file: from IndexedDB, or from the studio repo once
      ctx.assets.blobOf(a.id).then((blob) => {
        if (!blob) return;
        const u = urlOf(`a:${a.id}:${a.file}`, blob), pic = b.querySelector(".mw-pic");
        a.here = true;
        if (pic) { pic.replaceChildren(); picImg(pic, u); }
      }).catch((e) => console.warn("asset", a.id, e));
    }
    b.onclick = () => { mw.sel = { type: "asset", id: a.id }; mw.star = false; sheet(); };
    return b;
  }
  function footer() {
    const mw = st(), s = mw.sel, foot = el("div", "mw-foot");
    const video = s.type === "asset" ? /^video\//.test((mw.assets || []).find((a) => a.id === s.id)?.type || "") : mw.meta.get(s.id)?.kind === "video";
    const b = (id, text, cls, fn) => { const x = el("button", cls, text); x.id = id; x.onclick = fn; foot.append(x); };
    if (mw.forReact && E.S.edit.effects.some((x) => x.id === mw.forReact)) { // version 33: picking a reaction's picture
      if (video) foot.append(el("span", "ed-tip", "לריאקשן רק תמונה."));
      else b("mw-react", "לריאקשן", "st-main", () => use("react"));
      return foot;
    }
    b("mw-pop", video ? "כווידאו קופץ" : "כתמונה קופצת", "st-main", () => use("pop"));
    b("mw-bg", "כרקע", "", () => use("bg"));
    if (s.type === "asset") b("mw-edit", "✎", "mw-icon", () => { mw.star = true; sheet(); });
    else if (s.id.startsWith("a_")) foot.append(el("span", "ed-tip", "⭐ מהמאגר"));
    else b("mw-star", "⭐", "mw-icon", () => { mw.star = true; sheet(); });
    foot.querySelector("#mw-edit, #mw-star")?.setAttribute("aria-label", s.type === "asset" ? "עריכה" : "שמור למאגר");
    return foot;
  }
  // ⭐ save to the library (a project picture) / ✎ edit a library item: name and tags
  function starForm() {
    const mw = st(), s = mw.sel, box = el("div", "mw-foot mw-star");
    const a = s.type === "asset" ? (mw.assets || []).find((x) => x.id === s.id) : null;
    const m = s.type === "project" ? mw.meta.get(s.id) : null;
    const name = el("input", "ed-word");
    name.id = "mw-name"; name.dir = "auto"; name.placeholder = "שם";
    name.value = (a?.name || m?.name || "").replace(/\.\w{2,4}$/, "");
    const tags = new Set(a?.tags || []), row = el("div", "chips mw-tags");
    const all = [...new Set([...TAGS, ...tagsOf(mw.assets || []), ...tags])];
    const paintTags = () => {
      row.replaceChildren();
      for (const t of all) {
        const b = el("button", "", t);
        b.setAttribute("aria-pressed", String(tags.has(t)));
        b.onclick = () => { if (tags.has(t)) tags.delete(t); else tags.add(t); paintTags(); };
        row.append(b);
      }
      const more = el("input", "ed-word mw-newtag");
      more.placeholder = "+ תגית"; more.dir = "auto";
      more.onkeydown = (e) => { if (e.key === "Enter" && more.value.trim()) { const t = more.value.trim().slice(0, 24); all.push(t); tags.add(t); paintTags(); } };
      row.append(more);
    };
    paintTags();
    const acts = el("div", "chips");
    const save = el("button", "st-main", a ? "✓ שמור" : "⭐ שמור למאגר");
    save.id = "mw-save";
    save.onclick = async () => {
      const s0 = E.S, extra = row.querySelector(".mw-newtag")?.value.trim();
      if (extra) tags.add(extra.slice(0, 24));
      save.disabled = true;
      try {
        if (a) await ctx.assets.update(a.id, { name: name.value, tags: [...tags] });
        else {
          const rec = await ctx.media.get(s.id);
          if (!rec?.blob) throw new Error("missing");
          await ctx.assets.saveFrom(rec, { name: name.value, tags: [...tags], src: m?.src });
        }
      } catch (e) { console.warn(e); if (E.S === s0) note("⚠ לא הצלחתי לשמור במאגר.", true); return; }
      if (E.S !== s0) return;
      Object.assign(mw, { star: false, assets: null, note: a ? "✓ נשמר." : "⭐ נשמר ב\"המאגר שלי\": שם הוא מחכה לכל סרטון, גם במחשב." , bad: false });
      sheet();
    };
    const cancel = el("button", "", "ביטול");
    cancel.onclick = () => { mw.star = false; sheet(); };
    acts.append(save, cancel);
    if (a) {
      const del = el("button", "danger", "🗑 מחק מהמאגר");
      del.id = "mw-del";
      del.onclick = async () => {
        if (!confirm(`למחוק את "${a.name}" מהמאגר? הוא יימחק גם מהמחשב ומהטלפון. סרטונים שכבר משתמשים בו לא משתנים.`)) return;
        const s0 = E.S;
        await ctx.assets.remove(a.id);
        if (E.S !== s0) return;
        Object.assign(mw, { star: false, sel: null, assets: null, note: "🗑 נמחק מהמאגר.", bad: false });
        sheet();
      };
      acts.append(del);
    }
    box.append(el("b", "", a ? "פריט במאגר" : "⭐ שמירה למאגר"), name, el("span", "ed-lbl2", "תגיות"), row, acts);
    return box;
  }

  // ---- Ctrl+V (desk.js): files into the project (or as a pop-up when the window is closed), a link to runLink --------
  async function paste(files, text) {
    if (!E.S || E.S.rendering) return;
    if (files?.length) {
      if (open()) { for (const f of files) await addFile(f); return; }
      await E.drop(files, "pop");
      return;
    }
    const u = findUrl(text);
    if (u) await runLink(u);
  }

  // version 33: "מהמאגר" in a reaction's panel: the window on the library (the "ריאקשן" tag when a picture has it); the
  // footer then puts the picked picture on that reaction
  function pickReactImage(id) {
    const mw = st(), live = (mw.assets || []).filter((a) => !a.deleted);
    Object.assign(mw, { tab: "mine", sel: null, star: false, forReact: id, tag: tagsOf(live).includes("ריאקשן") ? "ריאקשן" : "" });
    if (!mw.assets) loadAssets();
    select("library");
  }
  Object.assign(E, { mediaWindow, assetsSynced, starMedia, paste, runLink, addFile, pickReactImage });
}
