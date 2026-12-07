// The editor (editor.js), the studio's media library (version 16).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId, sceneAt } from "../edit.js";
import { VOL } from "../layers.js";
import { $, fmtT, el } from "./util.js";

export function install(E) {
  const { ctx, stage } = E;
  const addPop = (...a) => E.addPop(...a);
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const credit = (...a) => E.credit(...a);
  const loadVideo = (...a) => E.loadVideo(...a);
  const pause = (...a) => E.pause(...a);
  const pickVideo = (...a) => E.pickVideo(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const videoError = (...a) => E.videoError(...a);

  // ---- the studio's media (version 16): search the clips of the studio and of this phone, add one -----------------
  async function addClip(lib, as) {
    pause();
    const s0 = E.S, mid = "s_" + lib; // the media id Claude's projects use too
    ctx.say("⇩ מביא את הקליפ…");
    let c = null, src = null;
    try { c = await ctx.library.get(lib); } catch (e) { console.warn("library", lib, e); }
    if (E.S !== s0) return;
    if (!c?.blob) { ctx.say("הקליפ לא ירד. לבדוק את החיבור ולנסות שוב.", true); return; }
    try { src = E.S.videos.get(mid) || (await loadVideo(mid, c.blob)); }
    catch (e) { ctx.say(videoError(e), true); E.S?.videos.delete(mid); return; }
    if (!src || E.S !== s0) return;
    try {
      if (!(await ctx.media.get(mid)))
        await ctx.media.put({ id: mid, blob: c.blob, name: `${c.title || lib}.mp4`, type: c.type || "video/mp4", kind: "video",
                              w: src.w, h: src.h, ms: Math.round(src.ms), at: Date.now() });
    } catch (e) { console.error(e); ctx.say("לא הצלחתי לשמור את הקליפ בעריכה (אין מקום בטלפון?).", true); return; }
    if (E.S !== s0) return;
    ctx.say("");
    // a clip Claude suggested stays pending: the user approves it in the editor, also when he adds it himself
    const extra = { lib, ...(c.approved === false ? { approved: false } : {}) };
    const entry = { title: c.title || lib, channel: c.channel, url: c.url, credit: c.credit, license: c.license, lib };
    if (as === "pop") { addPop(mid, src, extra, entry); return; }
    addSegment({ vid: mid, vfrom: 0, layout: "full", vol: VOL, ...extra }, entry);
  }
  function addSegment(fields, entry = null) {
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500))), before = snap();
    const b = { id: newId(), t, color: sceneAt(E.S.edit, t, stage).bg, fade: 0, ...fields };
    E.S.edit.bg.push(b);
    if (entry) credit(entry);
    changed(before); select(b.id);
  }
  function libraryPanel(body) {
    body.append(buttons("מהטלפון", [["📱 וידאו קופץ מקובץ", async () => {
      pause();
      const got = await pickVideo();
      if (got && E.S) addPop(got.id, got.src);
    }]]));
    const q = el("input", "ed-word ed-search"), list = el("div", "ed-clips");
    q.type = "search"; q.dir = "auto"; q.placeholder = "🔎 חיפוש: שם, ערוץ, קרדיט"; q.value = E.S.libQ;
    const fill = () => {
      list.replaceChildren();
      const lib = E.S?.library;
      if (!lib) { list.append(el("p", "ed-tip", "טוען את הקליפים…")); return; }
      if (lib.error) list.append(el("p", "ed-warn", "⚠ " + lib.error));
      else if (!lib.connected) list.append(el("p", "ed-tip", "הסטודיו לא מחובר (⚙ הגדרות ← 🔗 סטודיו): מוצגים רק קליפים שבטלפון."));
      const words = E.S.libQ.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = lib.clips.filter((c) => {
        const text = [c.title, c.channel, c.credit, c.url, c.lib].join(" ").toLowerCase();
        return words.every((w) => text.includes(w));
      });
      if (!hits.length) list.append(el("p", "ed-tip", lib.clips.length ? "אין קליפ שמתאים לחיפוש."
        : "אין עדיין קליפים. באפליקציית אלירן (שתף ← אלירן) או ב-🎬 סטודיו."));
      for (const c of hits.slice(0, 40)) {
        const row = el("div", "ed-clip");
        row.dataset.lib = c.lib;
        row.append(el("b", "", (c.approved === false ? "⏳ " : "") + (c.title || c.lib)),
          el("span", "ed-tip", [c.credit || c.channel, c.ms ? fmtT(c.ms).replace(/\.\d$/, "") : "",
            c.local ? "✓ כאן" : c.pc ? "💻 בספרייה במחשב" : `בסטודיו${c.bytes ? ` ${(c.bytes / 1e6).toFixed(1)}MB` : ""}`].filter(Boolean).join(" · ")),
          buttons("", [["▭ כרקע", () => addClip(c.lib, "bg")], ["⧉ קופץ", () => addClip(c.lib, "pop")]]));
        list.append(row);
      }
    };
    q.oninput = () => { E.S.libQ = q.value; fill(); };
    body.append(q, list);
    fill();
    if (!E.S.library && !E.S.libraryJob) {
      const s0 = E.S;
      E.S.libraryJob = ctx.library.list().catch((e) => ({ clips: [], connected: true, error: String(e?.message || e) })).then((r) => {
        if (E.S !== s0) return;
        E.S.library = r; E.S.libraryJob = null;
        if (E.S.sel === "library") sheet();
      });
    }
  }

  Object.assign(E, { addClip, addSegment, libraryPanel });
}
