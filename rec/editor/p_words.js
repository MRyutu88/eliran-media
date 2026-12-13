// The editor (editor.js), the transcript editor (session 8 of docs/upgrade_plan.md, version 31): the words of the subtitles
// on a lane, each a block from its start to its end, with handles to drag its start and its end; add a word at the
// playhead, split a word in two, join it with the next one, listen to it, delete it. E = the editor's shared context.
// The words are edit.subs.words [{w, t, d}] on the take clock (subs.js); the lane shows a window of the take around the
// playhead (time runs right to left, like the strips). Words stay sorted by t (studio_edit.py check).
// rec 41: the cut parts are shaded on the lane; a word the output does not play (subs.js wordHeard) is greyed and is not
// in the subtitles (the main timeline's pages), so "＋ מילה כאן" puts the word inside the kept part, and an added or
// dragged word that still lands in a cut part gets a warning.
import { normCuts, allCuts } from "../edit.js";
import { wordHeard } from "../subs.js";
import { el } from "./util.js";

const MIN_D = 40;       // the shortest word (ms)
const WINS = [[3000, "3 ש׳"], [6000, "6 ש׳"], [12000, "12 ש׳"]];
const round = (x) => Math.round(x);

export function install(E) {
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const dirty = (...a) => E.dirty(...a);
  const flash = (...a) => E.flash(...a);
  const pause = (...a) => E.pause(...a);
  const play = (...a) => E.play(...a);
  const seek = (...a) => E.seek(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);

  const sortWords = () => E.S.edit.subs.words.sort((a, b) => a.t - b.t);
  // the word a drag or a button works on (the object stays the same across redraws; undo replaces it: then none)
  // after an undo the word objects are new ones: the same place in the order is the same word
  const pick = (w) => { E.S.wsel = w; E.S.wselIdx = w && E.S.edit.subs ? sortWords().indexOf(w) : -1; };
  function picked() {
    const ws = E.S.edit.subs?.words;
    if (!ws || !E.S.wsel) return null;
    if (ws.includes(E.S.wsel)) return E.S.wsel;
    const w = E.S.wselIdx >= 0 ? sortWords()[E.S.wselIdx] : null;
    if (w) E.S.wsel = w;
    return w || null;
  }

  // listening to one word: from its start to its end on the take clock (the output skips a cut part)
  let stopTimer = null;
  function listen(w) {
    clearTimeout(stopTimer);
    pause();
    seek(w.t, true);
    play();
    stopTimer = setTimeout(() => { if (E.S) pause(); }, Math.max(200, w.d) + 150);
  }

  function split(w, at) { // at: the character index in the word's text (null = the middle), the playhead splits the time when it is inside
    const text = String(w.w), n = text.length;
    if (n < 2) { flash("מילה של אות אחת לא מתפצלת.", true); return; }
    const cut = at > 0 && at < n ? at : Math.floor(n / 2), tv = round(E.S.tv);
    const when = tv > w.t + MIN_D && tv < w.t + w.d - MIN_D ? tv : round(w.t + w.d * cut / n);
    const before = snap(), end = w.t + w.d;
    const a = text.slice(0, cut).trim(), b = text.slice(cut).trim();
    if (!a || !b) { flash("אי אפשר לפצל שם: אחד הצדדים ריק.", true); return; }
    const second = { w: b, t: when, d: Math.max(MIN_D, end - when) };
    w.w = a; w.d = Math.max(MIN_D, when - w.t);
    E.S.edit.subs.words.push(second);
    sortWords();
    pick(second);
    changed(before); sheet();
  }
  function join(w) {
    const list = sortWords(), i = list.indexOf(w), next = list[i + 1];
    if (!next) { flash("אין מילה אחריה לאחד איתה.", true); return; }
    const before = snap();
    w.w = `${w.w} ${next.w}`.trim();
    w.d = Math.max(MIN_D, round(next.t + next.d - w.t));
    list.splice(i + 1, 1);
    changed(before); sheet();
  }
  const warnCut = (w) => { if (w && !wordHeard(E.S.edit, w)) flash("המילה בחלק שנחתך, ולכן לא תופיע בכתוביות. אפשר לגרור אותה לחלק שמושמע.", true); };
  // where a new word goes: at the playhead, 300 ms, but inside the kept part there (it ends before the next cut part;
  // at the very end of a kept part it ends there instead of starting there)
  function addSpot(tv) {
    const cuts = normCuts(allCuts(E.S.edit)), dur = E.S.dur;
    let t = Math.max(0, Math.min(dur, tv));
    const inside = cuts.find((c) => t >= c.from && t < c.to);
    if (inside) t = inside.to;
    const end = Math.min(dur, cuts.find((c) => c.from > t)?.from ?? dur);
    if (end - t >= 150) return { t, d: Math.min(300, end - t) };
    const start = Math.max(0, ...cuts.filter((c) => c.to <= t).map((c) => c.to));
    const t0 = Math.max(start, end - 300);
    return { t: t0, d: Math.max(MIN_D, end - t0) };
  }
  function add() {
    const before = snap(), w = { w: "מילה", ...addSpot(round(E.S.tv)) };
    E.S.edit.subs.words.push(w);
    sortWords();
    pick(w); E.S.wfocus = true;
    changed(before); sheet();
    warnCut(w);
  }
  function remove(w) {
    const before = snap();
    E.S.edit.subs.words = E.S.edit.subs.words.filter((x) => x !== w);
    if (!E.S.edit.subs.words.length) E.S.edit.subs = null;
    pick(null);
    changed(before);
    if (E.S.edit.subs) sheet(); else E.select("subs");
  }

  function wordsPanel(body) {
    const subs = E.S.edit.subs, tx = E.S.rec.transcript;
    if (!subs?.words?.length) {
      body.append(el("p", "ed-tip", tx?.words?.length ? "אין עדיין כתוביות בעריכה. אפשר להכניס אותן מהתמלול ואז לתקן כל מילה כאן." : "אין עדיין מילים. תמלול מגיע מהמחשב (💬 כתוביות ← רק תמלול), או אפשר להקליד טקסט ולפזר אותו על הדיבור."),
        buttons("", [tx?.words?.length && ["📝 הכנס כתוביות מהתמלול", () => {
          const before = snap();
          E.S.edit.subs = { words: tx.words.map((w) => ({ w: String(w.w).trim(), t: round(w.t), d: round(w.d) })).filter((w) => w.w), style: {} };
          changed(before); sheet();
        }, "main"], ["💬 לכתוביות", () => E.select("subs")]]));
      return;
    }
    const win = E.S.wWin || 6000, dur = E.S.dur;
    const view = { w0: 0 };
    const place0 = () => { view.w0 = Math.max(0, Math.min(Math.max(0, dur - win), round(E.S.tv - win / 2))); };
    place0();
    const lane = el("div", "wd-lane"), head = el("div", "wd-head"), cur = el("div", "wd-cur");
    lane.dir = "rtl";
    const pct = (t) => ((t - view.w0) / win) * 100;
    const paintBlock = (b, w) => {
      b.style.right = `${pct(w.t)}%`;
      b.style.width = `max(8px, ${(w.d / win) * 100}%)`;
    };
    const head0 = () => { head.textContent = `מ-${(view.w0 / 1000).toFixed(1)} עד ${((view.w0 + win) / 1000).toFixed(1)} ש׳ בהקלטה`; };
    function paintLane() {
      lane.replaceChildren(cur);
      for (const c of normCuts(allCuts(E.S.edit))) { // the cut parts: shaded, under the words
        const a = Math.max(c.from, view.w0), b = Math.min(c.to, view.w0 + win);
        if (b <= a) continue;
        const z = el("div", "wd-cutz", "");
        z.style.right = `${pct(a)}%`; z.style.width = `${((b - a) / win) * 100}%`;
        lane.append(z);
      }
      const list = sortWords(), sel = picked();
      let row = 0;
      for (const w of list) {
        if (w.t + w.d < view.w0 || w.t > view.w0 + win) continue;
        const b = el("div", "wd-w" + (w === sel ? " sel" : "") + (wordHeard(E.S.edit, w) ? "" : " cut"), "");
        b.append(el("span", "", w.w));
        b.dataset.row = String(row++ % 2);
        b._w = w;
        paintBlock(b, w);
        if (w === sel) { for (const edge of ["start", "end"]) { const h = el("i", "wd-h " + edge); h.dataset.edge = edge; b.append(h); } }
        lane.append(b);
      }
      paintCur();
      head0();
    }
    const paintCur = () => { cur.style.right = `${pct(E.S.tv)}%`; };
    // the playhead moves (scrub, play): the line follows; out of the window = the window follows
    E.S.wordsView = {
      sync() {
        if (drag) return;
        if (E.S.tv < view.w0 || E.S.tv > view.w0 + win) { place0(); paintLane(); } else paintCur();
      },
    };

    // dragging: an edge of the selected word, or the word itself; a tap on a word selects it; a tap on the lane moves the playhead
    let drag = null;
    const wd = () => lane.getBoundingClientRect().width || 1;
    lane.onpointerdown = (e) => {
      const blk = e.target.closest?.(".wd-w"), edge = e.target.closest?.(".wd-h")?.dataset.edge || null;
      drag = { x0: e.clientX, w: blk?._w || null, edge, moved: false, before: snap() };
      if (drag.w) Object.assign(drag, { t0: drag.w.t, d0: drag.w.d });
      lane.setPointerCapture(e.pointerId);
    };
    lane.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x0;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.w || (!drag.edge && drag.w !== picked())) return; // only the selected word is dragged; others: a tap
      drag.moved = true;
      const dt = -dx / wd() * win, w = drag.w;   // time runs right to left
      if (drag.edge === "start") { const t = Math.max(0, Math.min(drag.t0 + drag.d0 - MIN_D, round(drag.t0 + dt))); w.t = t; w.d = drag.t0 + drag.d0 - t; }
      else if (drag.edge === "end") w.d = Math.max(MIN_D, round(drag.d0 + dt));
      else w.t = Math.max(0, round(drag.t0 + dt));
      const b = [...lane.children].find((c) => c._w === w);
      if (b) { paintBlock(b, w); b.classList.toggle("cut", !wordHeard(E.S.edit, w)); }
      dirty();
    };
    const finish = (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) { sortWords(); changed(d.before); sheet(); warnCut(d.w); return; }
      if (d.w) { pick(d.w); pause(); seek(d.w.t + 1, true); sheet(); return; }
      const r = lane.getBoundingClientRect();
      pause(); seek(view.w0 + (r.right - e.clientX) / r.width * win, true); // a tap on the empty lane: the playhead there
      paintCur();
    };
    lane.onpointerup = finish;
    lane.onpointercancel = () => { drag = null; };

    body.append(
      head,
      lane,
      buttons("", [["◀ אחורה", () => { seek(E.S.tv - win / 2, true); sheet(); }], ["קדימה ▶", () => { seek(E.S.tv + win / 2, true); sheet(); }],
        ["＋ מילה כאן", add]]),
      chips("חלון", WINS, win, (v) => { E.S.wWin = v; }),
    );
    paintLane();

    const w = picked();
    if (!w) { body.append(el("p", "ed-tip", "ללחוץ על מילה כדי לתקן אותה. אחרי הבחירה אפשר לגרור את הקצה הימני (התחלה) והשמאלי (סוף), או את המילה כולה.")); return; }
    const box = el("div", "ed-field"), inp = el("input", "ed-word wd-in");
    inp.value = w.w; inp.dir = "auto"; inp.size = Math.max(6, w.w.length + 2);
    let before = null, orig = w.w;
    inp.onfocus = () => { before = snap(); orig = w.w; pause(); };
    inp.oninput = () => { w.w = inp.value; inp.size = Math.max(6, inp.value.length + 2); dirty(); const b = [...lane.children].find((c) => c._w === w); if (b) b.firstChild.textContent = inp.value; };
    inp.onblur = () => { // an empty word is not kept: the old text stays (to remove a word: 🗑)
      w.w = inp.value.trim() || orig;
      if (before && before !== snap()) changed(before);
      before = null;
    };
    box.append(el("span", "ed-lbl2", "מילה"), inp);
    body.append(box,
      el("p", "ed-tip", `${(w.t / 1000).toFixed(2)} ש׳ · ${w.d} מ״ש`),
      buttons("", [["▶ האזן", () => listen(w), "main"], ["✂ פצל", () => split(w, inp.selectionStart)], ["⊕ אחד עם הבאה", () => join(w)], ["🗑 מחק", () => remove(w), "danger"]]),
      el("p", "ed-tip", "פצל: במקום הסמן שבתוך המילה (בלי סמן: באמצע). הזמן מתפצל בנקודת ההשמעה כשהיא בתוך המילה."));
    if (E.S.wfocus) { E.S.wfocus = false; inp.focus(); inp.select(); }
  }

  Object.assign(E, { wordsPick: pick, wordsPanel, wordsSplit: split, wordsJoin: join, wordsAdd: add });
}
