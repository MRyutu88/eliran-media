// The editor (editor.js), markers and the cut / hold / subtitles add buttons.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId } from "../edit.js";
import { el } from "./util.js";

export function install(E) {
  const { ui } = E;
  const addCut = (...a) => E.addCut(...a);
  const changed = (...a) => E.changed(...a);
  const dirty = (...a) => E.dirty(...a);
  const draw = (...a) => E.draw(...a);
  const holdHere = (...a) => E.holdHere(...a);
  const pause = (...a) => E.pause(...a);
  const select = (...a) => E.select(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);

  // Markers: the user's points for Claude (a note, maybe a link); not in the video, sent with the take (studio.js).
  ui.addMark.onclick = () => {
    if (!E.S || E.S.rendering) return;
    pause();
    const before = snap(), m = { id: newId(), t: Math.round(E.S.tv), note: "" };
    E.S.edit.markers.push(m); changed(before); select(m.id);
    ui.shBody.querySelector("textarea")?.focus();
  };
  // session 5: "✂ חתוך כאן" in the transport row = the S key: the first tap marks the start (and opens the cuts panel,
  // with "הסר שתיקות"), the second removes from there to the playhead
  ui.addCut.onclick = () => { if (E.S && !E.S.rendering) { pause(); E.cmd.cut(); } };
  ui.addHold.onclick = () => { if (E.S && !E.S.rendering) holdHere(); }; // version 21
  ui.addSubs.onclick = () => { if (E.S && !E.S.rendering) { pause(); select("subs"); } };
  function markerPanel(it, body) {
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = it.note || ""; ta.placeholder = "מה לשים כאן? (למשל: כאן הטריילר)";
    let before = null;
    ta.onfocus = () => { before = snap(); pause(); };
    ta.oninput = () => { if (!before) before = snap(); it.note = ta.value; dirty(); draw(); };
    ta.onblur = () => { if (before && before !== snap()) changed(before); before = null; };
    wrap.append(el("span", "ed-lbl2", "הערה"), ta);
    const lw = el("div", "ed-field"), inp = el("input", "ed-text");
    Object.assign(inp, { type: "url", value: it.link || "", placeholder: "קישור (לא חובה)", dir: "ltr" });
    let lb = null;
    inp.onfocus = () => { lb = snap(); pause(); };
    inp.onchange = () => {
      const v = inp.value.trim();
      if (v) it.link = v; else delete it.link;
      if (lb && lb !== snap()) changed(lb);
      lb = snap();
    };
    lw.append(el("span", "ed-lbl2", "קישור"), inp);
    body.append(wrap, lw, el("p", "ed-tip", "סמנים לא נכנסים לסרטון. הם נשלחים לסטודיו עם ההקלטה (📤 לסטודיו), כדי ש-Claude יידע מה לשים ואיפה."));
  }

  Object.assign(E, { markerPanel });
}
