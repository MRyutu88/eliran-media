// The editor (editor.js), cuts, removing silences, joins and thrown-away takes (version 13, 19).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId, outLength, mergeCuts } from "../edit.js";
import { joinsOf, setJoin, JOIN_STYLES, SWAP_DIRS } from "../joins.js";
import { silenceCuts, SILENCE } from "../cuts.js";
import { $, fmtT, el, secs } from "./util.js";

export function install(E) {
  const { ctx } = E;
  const O = (...a) => E.O(...a);
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const draw = (...a) => E.draw(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const seek = (...a) => E.seek(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);
  const voiceStart = (...a) => E.voiceStart(...a);

  // Leaves take range [a, b) out of the output (the cuts kept as one tidy list, edit.js mergeCuts).
  function addCut(a, b) {
    const from = Math.round(Math.max(0, Math.min(a, b))), to = Math.round(Math.min(E.S.dur, Math.max(a, b)));
    if (to - from < 100) { flash("הקטע קצר מדי. להזיז את הציר רחוק יותר מהסימן.", true); return; }
    const cuts = mergeCuts([...E.S.edit.cuts, { id: newId(), from, to }]);
    if (outLength({ cuts }, E.S.dur) < 500) { flash("אי אפשר למחוק את כל ההקלטה.", true); return; }
    const before = snap();
    E.S.edit.cuts = cuts; E.S.cutA = null;
    changed(before); sheet();
    flash(`✂ נמחק קטע של ${secs(to - from)} ש׳. הסרטון עכשיו ${fmtT(outDur())}.`);
  }
  // "🔇 הסר שתיקות": the pauses in the voice become cuts (auto: true; the earlier silence cuts are replaced).
  function removeSilences() {
    pause();
    const found = silenceCuts(E.S.buffer, voiceStart(), E.S.silLevel).filter((c) => c.from < E.S.dur)
      .map((c) => ({ ...c, id: newId(), to: Math.min(c.to, E.S.dur) }));
    if (!found.length) { flash("לא מצאתי שתיקות ארוכות. אפשר לנסות \"הדוק\"."); return; }
    const cuts = mergeCuts([...E.S.edit.cuts.filter((c) => !c.auto), ...found]);
    if (outLength({ cuts }, E.S.dur) < 500) { flash("כל ההקלטה נשמעת שקטה, אז לא חתכתי.", true); return; }
    const before = snap();
    E.S.edit.cuts = cuts; E.S.cutA = null; // a start marked by "✂ חתוך כאן" is dropped (version 29)
    changed(before); sheet();
    const ms = found.reduce((a, c) => a + c.to - c.from, 0);
    flash(`🔇 הוסרו ${found.length} שתיקות (${secs(ms)} ש׳). הסרטון עכשיו ${fmtT(outDur())}.`);
  }
  function cutsPanel(body) {
    const n = E.S.edit.cuts.length, auto = E.S.edit.cuts.some((c) => c.auto);
    body.append(el("p", "ed-tip", `ההקלטה ${fmtT(E.S.dur)} · הסרטון ${fmtT(outDur())}` + (n ? ` · ${n} קטעים נמחקו (✂ על הציר: לחיצה מראה ומחזירה)` : "")));
    body.append(buttons("קטע", [
      [E.S.cutA == null ? "⟦ התחלה כאן" : "⟦ התחלה מחדש", () => { pause(); E.S.cutA = Math.round(E.S.tv); draw(); sheet(); }],
      E.S.cutA != null && [`🗑 מחק מ-${fmtT(O(E.S.cutA))} עד כאן`, () => { pause(); addCut(E.S.cutA, E.S.tv); }, "danger"],
      E.S.cutA != null && ["✕", () => { E.S.cutA = null; draw(); sheet(); }],
    ]));
    body.append(el("p", "ed-tip", E.S.cutA == null ? "מסמנים התחלה, גוררים את הציר לסוף הקטע, ולוחצים מחק."
      : "עכשיו לגרור את הציר לסוף הקטע (הוא מסומן באדום), ואז 🗑 מחק."));
    body.append(buttons("בנקודה", [
      ["✂ מחק מההתחלה עד כאן", () => { pause(); addCut(0, E.S.tv); }],
      ["✂ מחק מכאן עד הסוף", () => { pause(); addCut(E.S.tv, E.S.dur); }],
    ]));
    if (E.S.buffer) {
      body.append(buttons("שתיקות", Object.entries(SILENCE).map(([k, v]) => [v.name, () => { E.S.silLevel = k; sheet(); }, "", E.S.silLevel === k])));
      body.append(buttons("", [
        ["🔇 הסר שתיקות", removeSilences, "main"],
        auto && ["↺ החזר שתיקות", () => { const b = snap(); E.S.edit.cuts = E.S.edit.cuts.filter((c) => !c.auto); changed(b); sheet(); }],
      ]));
    } else body.append(el("p", "ed-tip", "אין קול בהקלטה הזאת, אז אין שתיקות להסיר."));
    if (n) body.append(buttons("", [["↺ החזר את כל מה שנמחק", () => { const b = snap(); E.S.edit.cuts = []; changed(b); sheet(); }]]));
    // version 19: how every join without its own choice looks
    const def = E.S.edit.joinStyle || "smooth", nj = joinsOf(E.S.edit).list.length;
    body.append(buttons("מעבר בכל החיבורים", Object.entries(JOIN_STYLES).map(([k, v]) => [v, () => {
      const b = snap(); if (k === "smooth") delete E.S.edit.joinStyle; else E.S.edit.joinStyle = k; changed(b); sheet();
    }, "", def === k])));
    body.append(el("p", "ed-tip", (nj ? `${nj === 1 ? "חיבור אחד" : `${nj} חיבורים`} בסרטון. ` : "") +
      "חלק = אלירן גולש לתנוחה החדשה; זווית = מלא↔קרוב; יציאה וכניסה = יוצא לצד אחד ונכנס מהשני. לכל חיבור אפשר לבחור לחוד (✂ / ⏸ / 🎬 על הציר)."));
  }
  // ---- joins (version 19): how the output goes over a cut, a thrown-away take or a pause point --------------------
  const joinOf = (x) => joinsOf(E.S.edit).list.find((j) => j.owners.some((y) => y.id === x.id && (y.t != null) === (x.t != null))) || null;
  function joinRow(j, body) {
    if (!j) return;
    const cur = j.cfg?.style || null, def = E.S.edit.joinStyle || "smooth";
    const set = (cfg) => { const b = snap(); setJoin(E.S.edit, j, cfg); changed(b); sheet(); };
    body.append(buttons("מעבר", Object.entries(JOIN_STYLES).map(([k, v]) => [v + (!cur && k === def ? " ·" : ""),
      () => set(k === def && !j.cfg?.dir && !j.cfg?.slow ? null : { style: k, ...(k === "swap" ? { dir: j.dir, slow: j.slow } : {}) }), "", j.style === k])));
    if (j.style === "swap") {
      body.append(buttons("כיוון", Object.entries(SWAP_DIRS).map(([k, v]) => [v, () => set({ style: "swap", dir: k, slow: j.slow }), "", j.dir === k])));
      body.append(buttons("מהירות", [["מהיר", () => set({ style: "swap", dir: j.dir, slow: false }), "", !j.slow],
        ["איטי", () => set({ style: "swap", dir: j.dir, slow: true }), "", j.slow]]));
    }
    body.append(el("p", "ed-tip", { smooth: "אלירן ממשיך לזוז וגולש מהתנוחה שלפני החיבור לזו שאחריו (כשליש שנייה; הפה מיד, כדי שיתאים לקול).",
      angle: "מכאן המצלמה מתחלפת בין מלא לקרוב, עד חיבור הזווית הבא. הקאט נראה מכוון.",
      swap: "אלירן יוצא מהמסך רגע לפני החיבור ונכנס מהצד השני אחריו.",
      cut: "חיתוך רגיל: קפיצה ישירה לתנוחה שאחרי החיבור." }[j.style]));
  }
  function joinPanel(j, body) {
    body.append(el("p", "ed-tip", "כאן ההקלטה הושהתה (⏸) והמשיכה."));
    joinRow(j, body);
  }
  function dropPanel(it, body) {
    const on = it.on !== false;
    body.append(el("p", "ed-tip", `טייק שהוסר בזמן ההקלטה (↺ שוב): בהקלטה ${fmtT(it.from)}–${fmtT(it.to)}, ${secs(it.to - it.from)} ש׳. `
      + (on ? "הוא לא נכנס לסרטון." : "הוא הוחזר ונכנס לסרטון.")));
    const toggle = (v) => () => { const b = snap(); it.on = v; changed(b); seek(v ? it.to : it.from, true); sheet(); };
    // the segment recorded right after it (the new try), from the performance file's segments
    const next = (E.S.data.header.segments || []).find((x) => Math.abs(x.from - it.to) < 1);
    body.append(buttons("", [
      on ? ["↺ החזר את הטייק", toggle(false), "main"] : ["✕ הסר אותו שוב", toggle(true)],
      on && next && ["⇄ השתמש בו במקום הטייק שאחריו", () => {
        const b = snap(); it.on = false;
        const d = E.S.edit.drops.find((x) => Math.abs(x.from - next.from) < 1);
        if (d) d.on = true; else E.S.edit.drops.push({ id: newId(), from: Math.round(next.from), to: Math.round(next.to), on: true });
        changed(b); seek(it.from, true); sheet();
      }],
      E.S.buffer && ["▶ שמע אותו", () => listen(it.from, it.to)],
    ]));
    if (on) joinRow(joinOf(it), body);
  }
  // Plays a take range of the voice (a thrown-away take is not on the output clock).
  function listen(from, to) {
    pause();
    const ac = ctx.getAudio();
    if (!ac || !E.S.buffer) return;
    try { E.S.src?.stop(); } catch { /* not started */ }
    const src = ac.createBufferSource();
    src.buffer = E.S.buffer; src.connect(ac.destination);
    const a = Math.max(0, (from - voiceStart()) / 1000);
    src.start(ac.currentTime + 0.03, a, Math.max(0.05, (to - from) / 1000));
    E.S.src = src;
  }
  function cutPanel(it, body) {
    body.append(el("p", "ed-tip", `בהקלטה ${fmtT(it.from)}–${fmtT(it.to)}, ${secs(it.to - it.from)} ש׳${it.auto ? " (שתיקה)" : ""}. הקטע הזה לא נכנס לסרטון.`));
    const nudge = (key, d) => () => {
      const before = snap(), id = it.id;
      it[key] = Math.round(Math.min(E.S.dur, Math.max(0, it[key] + d)));
      delete it.auto;
      E.S.edit.cuts = mergeCuts(E.S.edit.cuts.filter((c) => c.to - c.from >= 50));
      changed(before);
      if (!E.S.edit.cuts.some((c) => c.id === id)) { select(null); return; }
      seek(E.S.edit.cuts.find((c) => c.id === id).to, true);
      sheet();
    };
    body.append(
      buttons("התחלה", [["מוקדם יותר 0.1", nudge("from", -100)], ["מאוחר יותר 0.1", nudge("from", 100)]]),
      buttons("סוף", [["מוקדם יותר 0.1", nudge("to", -100)], ["מאוחר יותר 0.1", nudge("to", 100)]]),
      buttons("", [["↺ החזר את הקטע", () => { const b = snap(); E.S.edit.cuts = E.S.edit.cuts.filter((c) => c.id !== it.id); changed(b); select(null); }, "main"]]),
    );
    joinRow(joinOf(it), body);
  }

  Object.assign(E, { addCut, removeSilences, cutsPanel, joinOf, joinRow, joinPanel, dropPanel, listen, cutPanel });
}
