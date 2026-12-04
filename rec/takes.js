// The takes list ("🎞 הקלטות") and the result sheet after a take (docs/rec/takes.md): play, share, save the video or
// the performance file, rename, delete, and open a take in replay or in the editor. Drafts (an edit not rendered since
// its last change) come first. The takes themselves are in IndexedDB (store.js).
import { $, btn, download, fmt, isolate, niceDate } from "./ui.js";
import { putTake, allTakes, delTake, gcMedia } from "./store.js";
import { EXT } from "./take.js";

// ctx: {say(text, bad), startReplay(take), openEditor(take)}
export function createTakes(ctx) {
  const { say } = ctx;
  const ui = {
    takesBtn: $("takes-btn"), resultNote: $("result-note"),
    result: $("result"), playback: $("playback"), meta: $("meta"), share: $("share"), save: $("save"), savePerf: $("save-perf"),
    resultReplay: $("result-replay"), resultEdit: $("result-edit"), again: $("again"),
    takes: $("takes"), takesList: $("takes-list"), takesClose: $("takes-close"), takesNote: $("takes-note"),
  };
  let current = null, lastUrl = null;

  async function storeTake(rec) {
    try {
      await putTake(rec);
      navigator.storage?.persist?.();
      window.__rec.lastTake = { id: rec.id, ms: rec.ms, dets: rec.dets, perfBytes: rec.perf.size, videoBytes: rec.video.size, videoType: rec.videoType };
    } catch (e) {
      console.error("could not keep the take", e);
      say("לא הצלחתי לשמור את ההקלטה בטלפון (אין מקום?). אפשר עדיין לשמור אותה מכאן.", true);
    }
  }

  // ---- result sheet (a take: its video, share, save, performance file, replay) -----------------------------------
  const extOf = (type) => (type.includes("mp4") ? "mp4" : "webm");
  const videoFile = (t) => new File([t.video], `${t.base}.${extOf(t.videoType)}`, { type: t.videoType.split(";")[0] });
  function shareTake(t) {
    const f = videoFile(t);
    if (!(navigator.canShare && navigator.canShare({ files: [f] }))) { download(t.video, f.name); return; }
    navigator.share({ files: [f], title: "אלירן" }).catch((e) => {
      if (e?.name !== "AbortError") say("השיתוף לא נפתח. אפשר \"שמור\" ולשתף מהגלריה.", true);
    });
  }
  const savePerf = (t) => download(t.perf, `${t.base}.${EXT}`);

  function openResult(t) {
    current = t;
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(t.video);
    const f = videoFile(t);
    ui.playback.src = lastUrl;
    ui.save.href = lastUrl;
    ui.save.download = f.name;
    ui.meta.textContent = isolate([t.name, fmt(t.ms), `${(t.video.size / 1e6).toFixed(1)}MB`, t.audio ? "" : "בלי קול", t.videoType]);
    ui.share.hidden = !(navigator.canShare && navigator.canShare({ files: [f] }));
    ui.resultNote.textContent = t.kind === "render"
      ? "✓ הסרטון הערוך נשמר ב-🎞 הקלטות. הטיוטה נשארת: אפשר לחזור לערוך ולרנדר שוב."
      : "✓ ההקלטה נשמרה ב-🎞 הקלטות (הגולמי, עם קובץ הביצוע). אפשר לערוך עכשיו או לחזור אליה אחר כך, ולרנדר רק כשמוכנים.";
    ui.result.hidden = false;
    ui.playback.play().catch(() => {});
    window.__rec.last = { size: t.video.size, type: t.videoType, ms: t.ms, name: f.name };
  }
  function closeResult() { ui.playback.pause(); ui.result.hidden = true; }
  ui.share.onclick = () => current && shareTake(current);
  ui.savePerf.onclick = () => current && savePerf(current);
  ui.resultReplay.onclick = () => { if (current) { closeResult(); ctx.startReplay(current); } };
  ui.resultEdit.onclick = () => { if (current) { closeResult(); ctx.openEditor(current); } };
  ui.again.onclick = closeResult;

  // ---- takes list -------------------------------------------------------------------------------------------------
  ui.takesBtn.onclick = () => { ui.takes.hidden = false; renderTakes(); };
  ui.takesClose.onclick = () => { ui.takes.hidden = true; };
  // A draft = a take with an edit that was not rendered since its last change (editor.js sets `exported` on render).
  const isDraft = (t) => t.kind !== "render" && !!t.edit && !(t.exported >= (t.edit.updated || 0));
  async function countDrafts() {
    let n = 0;
    try { n = (await allTakes()).filter(isDraft).length; } catch { /* label only */ }
    ui.takesBtn.textContent = n ? `🎞 הקלטות (📝 ${n})` : "🎞 הקלטות";
    return n;
  }
  async function renderTakes() {
    let list = [];
    try { list = await allTakes(); } catch (e) { console.error(e); }
    ui.takesList.replaceChildren();
    const drafts = list.filter(isDraft).sort((a, b) => (b.edit.updated || 0) - (a.edit.updated || 0)), rest = list.filter((t) => !isDraft(t));
    ui.takesNote.textContent = list.length ? `${list.length} הקלטות, שמורות רק בדפדפן הזה בטלפון.${drafts.length ? ` ${drafts.length} טיוטות שעוד לא רונדרו.` : ""}` : "אין עדיין הקלטות.";
    const heading = (text) => { const h = document.createElement("h2"); h.textContent = text; ui.takesList.append(h); };
    if (drafts.length) heading("📝 טיוטות (עריכה שעוד לא יצאה לווידאו)");
    drafts.forEach((t) => takeItem(t, true));
    if (drafts.length && rest.length) heading("כל ההקלטות");
    rest.forEach((t) => takeItem(t, false));
    countDrafts();
  }
  function takeItem(t, draft) {
    const li = document.createElement("li"), head = document.createElement("div"), name = document.createElement("b");
    const meta = document.createElement("span"), row = document.createElement("div");
    name.textContent = t.name;
    if (draft || (t.edit && t.kind !== "render")) {
      const b = document.createElement("span"); b.className = "badge" + (draft ? "" : " done");
      b.textContent = draft ? "📝 טיוטה" : "✓ יצא לווידאו";
      name.append(b);
    }
    if (draft) li.className = "draft";
    meta.textContent = isolate([niceDate(t.at), fmt(t.ms), t.audio ? "" : "בלי קול",
      t.kind === "render" && t.render ? `ערוך ${t.render.h}p${t.render.fps}` : draft ? `נערך ${niceDate(t.edit.updated || t.at)}` : ""]);
    head.append(name, meta);
    row.className = "chips";
    row.append(
      btn("▶ צפה", () => { ui.takes.hidden = true; openResult(t); }),
      btn(draft ? "✂ המשך לערוך" : t.edit && t.kind !== "render" ? "✂ ערוך שוב" : "✂ ערוך", () => { ui.takes.hidden = true; ctx.openEditor(t); }),
      btn("↻ נגן מחדש", () => { ui.takes.hidden = true; ctx.startReplay(t); }),
      btn("שתף", () => shareTake(t)),
      btn("שמור וידאו", () => download(t.video, videoFile(t).name)),
      btn("שמור ביצוע", () => savePerf(t)),
      btn("✎ שם", async () => {
        const n = prompt("שם להקלטה:", t.name);
        if (n && n.trim()) { t.name = n.trim().slice(0, 60); await putTake(t); renderTakes(); }
      }),
      btn("🗑 מחק", async () => {
        if (!confirm(`למחוק את "${t.name}"? אי אפשר לשחזר.`)) return;
        await delTake(t.id); renderTakes(); gcMedia();
      }, "danger"),
    );
    li.append(head, row);
    ui.takesList.append(li);
  }

  return { storeTake, openResult, closeResult, renderTakes, countDrafts, lockButton: (on) => { ui.takesBtn.disabled = on; } };
}
