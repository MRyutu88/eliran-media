// The editor (editor.js), subtitles: spreading the words, transcribing, the subtitles and page panels.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { keptRanges } from "../edit.js";
import { findSilences, speechRanges, SILENCE } from "../cuts.js";
import { spreadWords, subStyle, SUB_SPOTS, SUB_COLORS } from "../subs.js";
import { FONTS } from "../text.js";
import { $, el } from "./util.js";

export function install(E) {
  const { ctx, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const dirty = (...a) => E.dirty(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const pause = (...a) => E.pause(...a);
  const seek = (...a) => E.seek(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const swatches = (...a) => E.swatches(...a);
  const voiceStart = (...a) => E.voiceStart(...a);

  // Subtitles: from the transcript (the PC's Whisper, studio.js puts it on the take), or typed and spread over the speech.
  function spread() {
    const text = E.S.subText.trim();
    if (!text) { flash("קודם להקליד את הטקסט.", true); return; }
    let speech = [{ from: 0, to: E.S.dur }];
    if (E.S.buffer) {
      const vs = voiceStart();
      speech = speechRanges(findSilences(E.S.buffer.getChannelData(0), E.S.buffer.sampleRate, SILENCE.tight), E.S.buffer.duration * 1000)
        .map((r) => ({ from: r.from + vs, to: Math.min(E.S.dur, r.to + vs) })).filter((r) => r.to > r.from);
    }
    const kept = keptRanges(E.S.edit, E.S.dur), ranges = []; // only what the video keeps
    for (const r of speech) for (const k of kept) { const a = Math.max(r.from, k.from), b = Math.min(r.to, k.to); if (b > a) ranges.push({ from: a, to: b }); }
    const words = spreadWords(text, ranges.length ? ranges : kept);
    if (E.S.edit.subs?.words?.length && !confirm("להחליף את הכתוביות הנוכחיות בטקסט שהוקלד?")) return;
    const before = snap();
    E.S.edit.subs = { words, style: E.S.edit.subs?.style || {} };
    changed(before); sheet();
    flash(`💬 ${words.length} מילים חולקו על הדיבור. אפשר לתקן כל עמוד ברצועת הכתוביות.`);
  }
  async function transcribeHere() {
    const s0 = E.S;
    if (!E.S || E.S.txBusy) return;
    E.S.txBusy = true; sheet();
    try {
      const tx = await ctx.pc.transcribe(E.S.data.audio), vs = voiceStart();
      const words = (tx.words || []).map((w) => ({ w: w.w, t: Math.round(w.t + vs), d: w.d }));
      if (!words.length) { flash("התמלול לא מצא מילים בהקלטה.", true); return; }
      s0.rec.transcript = { words, lang: tx.lang || "", model: tx.model || "", at: Date.now() };
      await ctx.putTake(s0.rec);
      if (E.S === s0) flash(`📝 התמלול מוכן (${words.length} מילים).`);
    } catch (e) {
      console.warn("transcribe", e);
      if (E.S === s0) flash("המחשב לא תמלל: " + (e.message || e.name), true);
    } finally {
      s0.txBusy = false;
      if (E.S === s0 && E.S.sel === "subs") sheet();
    }
  }
  async function askTranscript() {
    const s0 = E.S;
    if (!ctx.studio?.askTranscript || s0.txSending) return; // rec 39: one send at a time (a second tap sent the take twice)
    s0.txSending = true;
    if (E.S.sel === "subs") sheet(); // the button gives way to the meter at once, before the take is read
    try {
      await ctx.putTake(s0.rec); // the studio sends the saved take
      await ctx.studio.askTranscript(s0.rec);
      s0.txAsked = Date.now();
      flash("💬 ביקשתי תמלול. המילים יחזרו לכאן כשהמחשב מוכן.");
    } catch (e) {
      console.warn("askTranscript", e);
      flash("לא הצלחתי לבקש תמלול: " + (e.message || e.name), true);
    } finally {
      s0.txSending = false;
    }
    if (E.S === s0 && E.S.sel === "subs") sheet();
  }
  // -- the transcript meter (rec 39): 📤 שולח -> ⏳ ממתין למחשב -> 🎙 מתמלל -> ✓ מוכן, under "💬 כתוביות" while the
  // words of a sent take have not come back. The stage comes from studio.js txState; the studio calls E.txPaint on every
  // uploaded part and after every sync (every 15 s while a transcript is pending), and the meter repaints in place.
  const TX_STEPS = [["send", "📤 שולח"], ["wait", "⏳ ממתין למחשב"], ["work", "🎙 מתמלל"], ["done", "✓ מוכן"]];
  function txStage() {
    if (!E.S) return null;
    let st = ctx.studio?.txState?.(E.S.rec.id) || null;
    if (E.S.txSending && st?.stage !== "send") st = { stage: "send", done: 0, total: 0, known: true };
    if (!st && E.S.txAsked) st = { stage: "wait", asked: E.S.txAsked, known: false };
    return st?.stage === "done" ? null : st; // done: the words are on the take and the panel offers them
  }
  const mbs = (n) => (n / 2 ** 20).toFixed(n < 10 * 2 ** 20 ? 1 : 0);
  function fillMeter(box, st) {
    const at = TX_STEPS.findIndex((x) => x[0] === st.stage);
    const steps = el("div", "ed-txm-steps");
    TX_STEPS.forEach(([, label], i) => steps.append(el("span", i < at ? "past" : i === at ? "now" : "", label)));
    const pct = st.total ? Math.min(100, Math.round((100 * st.done) / st.total)) : 0;
    const bar = el("b", st.stage === "send" ? "" : "busy"), fill = el("i");
    if (st.stage === "send") fill.style.width = `${pct}%`;
    bar.append(fill);
    const mins = st.asked ? (Date.now() - st.asked) / 60000 : 0, late = st.stage !== "send" && mins > 5;
    const note = st.stage === "send" ? (st.total ? `נשלחו ${pct}% (${mbs(st.done)} מתוך ${mbs(st.total)} מ״ב). לא לסגור את הדף עד שזה נגמר.` : "מכין את ההקלטה לשליחה…")
      : !st.known ? "בודק מול הסטודיו…"
      : late ? "לוקח יותר מהרגיל. אם המחשב כבוי, זה ימשיך כשיידלק. בינתיים אפשר להקליד את הטקסט למטה ולפזר."
      : st.stage === "wait" ? "ההקלטה בסטודיו. המחשב ייקח אותה כשהוא דלוק (או כשסשן בענן רץ). בודק כל 15 שניות."
      : "המחשב מתמלל את ההקלטה. בדרך כלל פחות מדקה.";
    box.replaceChildren(steps, bar, el("p", "ed-tip", note));
    if (late) box.append(buttons("", [["💬 לבקש שוב", askTranscript]]));
  }
  function txPaint() {
    const box = ui.shBody?.querySelector(".ed-txm");
    if (!box || !E.S || E.S.sel !== "subs") return;
    const st = txStage();
    if (st) fillMeter(box, st); else sheet();
  }
  function subsPanel(body) {
    const subs = E.S.edit.subs, tx = E.S.rec.transcript;
    if (tx?.words?.length) {
      body.append(buttons("מהתמלול", [[`📝 ${subs?.words?.length ? "החלף ב" : "הכנס "}כתוביות מהתמלול (${tx.words.length} מילים)`, () => {
        if (subs?.words?.length && !confirm("להחליף את הכתוביות הנוכחיות במילים מהתמלול?")) return;
        const before = snap();
        E.S.edit.subs = { words: tx.words.map((w) => ({ w: String(w.w).trim(), t: Math.round(w.t), d: Math.round(w.d) })).filter((w) => w.w), style: subs?.style || {} };
        changed(before); sheet();
        flash("💬 הכתוביות נכנסו. לחיצה על עמוד ברצועה = לתקן מילים.");
      }, "main"]]));
    } else if (ctx.pc?.on && E.S.data.audio) {
      body.append(el("p", "ed-tip", "אין עדיין תמלול להקלטה הזאת."),
        buttons("במחשב", [[E.S.txBusy ? "⏳ מתמלל… (עד דקה)" : "🎙 תמלל עכשיו", transcribeHere, "main"]]));
    } else {
      // session 8, "💬 רק תמלול": the take goes to the studio with want "transcribe" (no Claude edits it); the PC, or a cloud
      // session (`studio.py edit-transcripts`), writes the words and the loop in studio.js puts them on the take
      // rec 39: once sent, the meter takes the button's place (txStage)
      const st = txStage();
      if (st) { const box = el("div", "ed-txm"); fillMeter(box, st); body.append(box); }
      else body.append(el("p", "ed-tip", "כתוביות מדויקות מגיעות מהתמלול: 💬 רק תמלול שולח את ההקלטה לסטודיו, והמילים עם הזמנים חוזרות לכאן (בלי ש-Claude יערוך). בינתיים אפשר להקליד:"),
        buttons("", [["💬 רק תמלול", askTranscript, "main"]]));
    }
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = E.S.subText; ta.placeholder = "מה נאמר בהקלטה";
    ta.onfocus = () => pause();
    ta.oninput = () => { E.S.subText = ta.value; };
    wrap.append(el("span", "ed-lbl2", "להקליד"), ta);
    body.append(wrap, buttons("", [["✎ פזר על הדיבור", spread]]));
    if (!subs?.words?.length) return;
    body.append(buttons("תיקון", [["✎ עורך תמלול (זמן של כל מילה)", () => E.select("words"), "main"]])); // session 8, p_words.js
    const st = subStyle(subs, E.S.edit), set = (k, v) => { E.S.edit.subs.style = { ...(E.S.edit.subs.style || {}), [k]: v }; };
    const fw = el("div", "ed-field"), fr = el("div", "chips");
    fw.append(el("span", "ed-lbl2", "גופן"), fr);
    for (const [k, f] of Object.entries(FONTS)) {
      const b = el("button", "", f.name);
      b.style.fontFamily = `"${f.family}", system-ui`; b.style.fontWeight = f.weight; if (f.chip) b.style.fontSize = f.chip;
      b.setAttribute("aria-pressed", String(st.font === k));
      b.onclick = () => { const bf = snap(); set("font", k); changed(bf); sheet(); };
      fr.append(b);
    }
    const spot = Object.keys(SUB_SPOTS).find((k) => Math.abs(SUB_SPOTS[k].y - st.y) < 0.01) ?? null;
    body.append(
      fw,
      swatches("צבע", SUB_COLORS, st.color, (c) => set("color", c)),
      swatches("המילה שנאמרת", SUB_COLORS, st.hot, (c) => set("hot", c)),
      slider("גודל", 0.04, 0.13, 0.005, st.size, (v) => set("size", v), ["קטן", "גדול"]),
      chips("מיקום", Object.entries(SUB_SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => set("y", SUB_SPOTS[v].y)),
      chips("מילים בשורה", [[2, "2"], [3, "3"], [4, "4"], [6, "6"]], st.words, (v) => set("words", v)),
      buttons("", [["🗑 מחק את כל הכתוביות", () => { const b = snap(); E.S.edit.subs = null; changed(b); sheet(); }, "danger"]]),
    );
  }
  function shiftPage(pg, d) { for (const x of pg.words) x.ref.t = Math.max(0, Math.round(x.ref.t + d)); }
  function pagePanel(pg, body) {
    const wrap = el("div", "ed-words");
    let before = null;
    for (const x of pg.words) {
      const inp = el("input", "ed-word");
      inp.value = x.ref.w; inp.dir = "auto"; inp.size = Math.max(2, x.ref.w.length + 1);
      inp.onfocus = () => { before = snap(); pause(); seek(x.ref.t + 1); };
      inp.oninput = () => { x.ref.w = inp.value; inp.size = Math.max(2, inp.value.length + 1); dirty(); };
      inp.onblur = () => {
        const gone = !inp.value.trim();
        if (gone) { E.S.edit.subs.words = E.S.edit.subs.words.filter((w) => w !== x.ref); if (!E.S.edit.subs.words.length) E.S.edit.subs = null; }
        else x.ref.w = inp.value.trim();
        if (before && before !== snap()) changed(before);
        before = null;
        if (gone) { if (E.S.sel && !find(E.S.sel)) select(null); else sheet(); }
      };
      wrap.append(inp);
    }
    const nudge = (d) => () => { const b = snap(); shiftPage(pg, d); changed(b); seek(pg.words[0].ref.t + 1, true); sheet(); };
    body.append(
      wrap,
      el("p", "ed-tip", "לתקן מילה: ללחוץ עליה ולכתוב. מילה ריקה נמחקת. ⇥ לסמן = העמוד מתחיל בנקודת הסמן."),
      buttons("זמן", [["מוקדם יותר 0.1", nudge(-100)], ["מאוחר יותר 0.1", nudge(100)]]),
      buttons("", [["🎨 עיצוב הכתוביות", () => select("subs")], ["✎ עורך תמלול", () => { E.wordsPick(pg.words[0]?.ref || null); select("words"); }]]),
    );
  }

  Object.assign(E, { spread, transcribeHere, subsPanel, shiftPage, pagePanel, txPaint });
}
