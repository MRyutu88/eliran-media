// The editor (editor.js), takes and holds (version 21, seq.js): trimming, holds, reordering, the take and hold panels.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId, isCut, mergeCuts, moveItems } from "../edit.js";
import { joinsOf } from "../joins.js";
import { shownAt } from "../layers.js";
import { $, fmtT, el, secs } from "./util.js";

export function install(E) {
  const { ctx, stage } = E;
  const O = (...a) => E.O(...a);
  const Q = (...a) => E.Q(...a);
  const T = (...a) => E.T(...a);
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const close = (...a) => E.close(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const joinRow = (...a) => E.joinRow(...a);
  const kindOf = (...a) => E.kindOf(...a);
  const pause = (...a) => E.pause(...a);
  const play = (...a) => E.play(...a);
  const seekOut = (...a) => E.seekOut(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const tick = (...a) => E.tick(...a);

  // ---- takes and holds (version 21, seq.js) ----------------------------------------------------------------------
  // A take = a section of the recording (between pause points / thrown-away takes). Its block on the "טייקים" strip:
  // drag it = another place in the order (edit.order), drag its edges = shorter (a cut at that end) or longer (the cut
  // part comes back, and past the recorded end a hold: Eliran waits). A hold (edit.holds) has its own block on it.
  const secOf = (id) => Q().byTake.find((x) => "take:" + x.from === id) || null;
  const plays = (sec) => sec.pieces.filter((p) => p.kind === "play");
  const firstKept = (sec) => plays(sec)[0]?.t0 ?? sec.from;
  const lastKept = (sec) => plays(sec).at(-1)?.t1 ?? sec.from;
  const holdAt = (t, end) => (E.S.edit.holds || []).find((h) => !!h.end === !!end && Math.abs(h.t - t) <= 1) || null;
  const r100 = (ms) => Math.round(ms / 100) * 100;
  // the take range [a, b) back in the video: the cuts over it are cut back (the thrown-away takes are not touched)
  function keepRange(a, b) {
    if (b - a < 1) return;
    const out = [];
    for (const c of E.S.edit.cuts) {
      if (c.to <= a || c.from >= b) { out.push(c); continue; }
      if (c.from < a) out.push({ ...c, to: a });
      if (c.to > b) out.push({ ...c, id: c.from < a ? newId() : c.id, from: b });
    }
    E.S.edit.cuts = mergeCuts(out);
  }
  function cutRange(a, b) { if (b - a >= 1) E.S.edit.cuts = mergeCuts([...E.S.edit.cuts, { id: newId(), from: Math.round(a), to: Math.round(b) }]); }
  // the take's first kept moment -> s (its start hold goes along)
  function trimStart(sec, s) {
    const f = firstKept(sec), h = holdAt(f, false);
    if (s < f) keepRange(s, f); else if (s > f) cutRange(f, s);
    if (h) h.t = Math.round(s);
  }
  // the take's kept end -> e (its end hold goes along)
  function trimEnd(sec, e) {
    const l = lastKept(sec), h = holdAt(l, true);
    if (e > l) keepRange(l, e); else if (e < l) cutRange(e, l);
    if (h) h.t = Math.round(e);
  }
  function setHold(t, end, dur) {
    let h = holdAt(t, end);
    if (dur < 100) { if (h) E.S.edit.holds = E.S.edit.holds.filter((x) => x !== h); return null; }
    if (!h) { h = { id: newId(), t: Math.round(t), dur: 0, ...(end ? { end: true } : {}) }; (E.S.edit.holds ??= []).push(h); }
    h.dur = Math.min(10000, r100(dur));
    return h;
  }
  // What an edge drag starts from (the block as it was).
  function sizeRef(id) {
    const k = kindOf(id), it = find(id);
    if (k === "take") return { sec: it.from };
    if (k === "hold") return { dur: it.dur };
    return { t: it.t, dur: it.dur, end: it.t + it.dur, o: span(it.t, it.t + it.dur, k === "media" || k === "text") };
  }
  // An edge moved by dO ms of output (+ = later). Every move starts again from the edit as it was (drag.before).
  function resize(d, dO) {
    const k = kindOf(d.sized), b = JSON.parse(d.before);
    if (k === "take") {
      E.S.edit.cuts = b.cuts; E.S.edit.holds = b.holds || [];
      const sec = Q().byTake.find((x) => x.from === d.ref.sec);
      if (!sec) return;
      // the edit as it was: its first / last kept moment, its holds at both ends, where the kept part plays
      const f = firstKept(sec), l = lastKept(sec), MIN = 300, Q0 = Q();
      const hs = holdAt(f, false)?.dur || 0, he = holdAt(l, true)?.dur || 0, c0 = sec.o0 + hs, c1 = sec.o1 - he;
      const tAt = (o) => Q0.at(Math.min(c1 - 1, Math.max(c0, o))).t; // the take moment at output o (inside the kept part)
      if (d.edge === "start") {
        const grow = -dO; // earlier = longer
        if (hs > 0 && hs + grow >= 100) setHold(f, false, hs + grow);   // a hold there: it changes first
        else if (grow > 0) {                                            // the cut part comes back, then a hold
          const s = Math.max(sec.from, f - grow), rest = grow - (f - s);
          trimStart(sec, s);
          if (rest >= 100) setHold(s, false, rest);
        } else {
          const shrink = -grow - hs, s = Math.min(l - MIN, tAt(c0 + shrink));
          if (hs) setHold(f, false, 0);
          trimStart(sec, Math.max(f, s));
        }
      } else {
        const grow = dO;
        if (he > 0 && he + grow >= 100) setHold(l, true, he + grow);
        else if (grow > 0) {
          const e = Math.min(sec.to, l + grow), rest = grow - (e - l);
          trimEnd(sec, e);
          if (rest >= 100) setHold(e, true, rest);
        } else {
          const shrink = -grow - he, e = Math.max(f + MIN, shrink > 0 ? tAt(c1 - shrink) : l);
          if (he) setHold(l, true, 0);
          trimEnd(sec, Math.min(l, e));
        }
      }
      return;
    }
    if (k === "hold") {
      const h = E.S.edit.holds.find((x) => "hold:" + x.id === d.sized);
      if (h) h.dur = Math.max(100, Math.min(10000, r100(d.ref.dur + dO)));
      return;
    }
    const it = find(d.sized), r = d.ref; // an effect, image or text: its start or end moves on the output
    if (d.edge === "end" && (k === "media" || k === "text")) // its end may be in a later take (v38): the length whose span ends there
      it.dur = Math.max(100, Q().durUntil(r.t, Math.max(r.o[0] + 100, r.o[1] + dO), Math.max(r.dur, E.S.dur - r.t, Q().outLen)));
    else if (d.edge === "end") it.dur = Math.max(100, Math.round(T(Math.max(r.o[0], r.o[1] + dO)) - r.t));
    else { const t = Math.round(T(Math.min(r.o[1] - 100, Math.max(0, r.o[0] + dO)))); it.t = Math.min(t, r.end - 100); it.dur = r.end - it.t; }
  }
  // The selected take dragged by dO ms: its place in the order among the takes that play.
  function reorder(d, dO) {
    const b = JSON.parse(d.before);
    if (b.order) E.S.edit.order = b.order; else delete E.S.edit.order;
    const all = [...Q().sections], me = all.find((x) => "take:" + x.from === d.take);
    if (!me) return;
    const c = (me.o0 + me.o1) / 2 + dO, rest = all.filter((x) => x !== me), vis = rest.filter((x) => plays(x).length);
    const i = vis.filter((x) => (x.o0 + x.o1) / 2 < c).length;
    if (i < vis.length) rest.splice(rest.indexOf(vis[i]), 0, me); else rest.splice(rest.indexOf(vis[vis.length - 1]) + 1, 0, me);
    const order = rest.map((x) => x.from);
    if (order.every((x, j) => j === 0 || x > order[j - 1])) delete E.S.edit.order; else E.S.edit.order = order;
  }
  // A take one step earlier / later (the panel's buttons).
  function stepTake(sec, dir) {
    const all = [...Q().sections], vis = all.filter((x) => plays(x).length), i = vis.indexOf(vis.find((x) => x.from === sec.from)), j = i + dir;
    if (i < 0 || j < 0 || j >= vis.length) return;
    const before = snap(), rest = all.filter((x) => x.from !== sec.from), me = all.find((x) => x.from === sec.from);
    if (dir < 0) rest.splice(rest.indexOf(vis[j]), 0, me); else rest.splice(rest.indexOf(vis[j]) + 1, 0, me);
    const order = rest.map((x) => x.from);
    if (order.every((x, k) => k === 0 || x > order[k - 1])) delete E.S.edit.order; else E.S.edit.order = order;
    changed(before); sheet();
  }
  function takePanel(sec, body) {
    const len = sec.o1 - sec.o0, vis = Q().sections.filter((x) => plays(x).length), pos = vis.indexOf(sec);
    const f = firstKept(sec), l = lastKept(sec), hs = holdAt(f, false), he = holdAt(l, true);
    body.append(el("p", "ed-tip", "גוררים את הטייק כדי לשנות את הסדר. מושכים קצה כדי לקצר או להאריך; משיכה מעבר לסוף = אלירן מחכה בשקט."));
    body.append(el("p", "ed-val", `${fmtT(len)} בסרטון · הוקלט ${fmtT(Math.min(sec.to, E.S.dur) - sec.from)}`));
    body.append(buttons("", [
      ["▶ נגן את הטייק", () => { seekOut(sec.o0, true); play(); }],
      ["🎙 הקלט מחדש", () => redo(sec)],
      ["➕ הקלט המשך", () => more(sec)],
    ]));
    if (vis.length > 1) body.append(buttons("מקום בסרטון", [
      pos > 0 && ["→ להקדים", () => stepTake(sec, -1)],
      pos < vis.length - 1 && ["להאחר ←", () => stepTake(sec, 1)],
    ]));
    body.append(buttons("אלירן מחכה", [
      [he ? `⏸ בסוף: ${secs(he.dur)} ש׳` : "⏸ החזקה בסוף", () => { if (he) select("hold:" + he.id); else { const before = snap(), h = setHold(l, true, 1000); changed(before); select("hold:" + h.id); } }],
      [hs ? `⏸ בהתחלה: ${secs(hs.dur)} ש׳` : "⏸ החזקה בהתחלה", () => { if (hs) select("hold:" + hs.id); else { const before = snap(), h = setHold(f, false, 1000); changed(before); select("hold:" + h.id); } }],
    ]));
    // a take recorded again ("🎙 הקלט מחדש"): the other version, one tap back
    const other = E.S.edit.drops.find((x) => x.on !== false && x.redo != null && Math.abs(x.redo - sec.from) <= 1)
      || E.S.edit.drops.find((x) => x.on !== false && x.redoOf != null && Math.abs(x.redoOf - sec.from) <= 1);
    if (other) body.append(buttons("", [["⇄ החזר את הגרסה הקודמת", () => swapVersion(sec, other)]]));
    const j = joinsOf(E.S.edit).list.find((x) => Math.abs(x.o - sec.o0) < 1);
    if (j) joinRow(j, body);
    if (E.S.edit.order?.length) body.append(buttons("", [["↺ הסדר המקורי של הטייקים", () => { const before = snap(); delete E.S.edit.order; changed(before); sheet(); }]]));
  }
  // The new version of a take and the old one change places (the old one plays where the new one played).
  function swapVersion(sec, d) {
    const before = snap(), oldFrom = d.from, oldTo = d.to, order = Q().sections.map((x) => (x.from === sec.from ? oldFrom : x.from === oldFrom ? sec.from : x.from));
    d.on = false; delete d.redo; delete d.redoOf;
    const nd = { id: newId(), from: sec.from, to: Math.min(sec.to, E.S.dur), on: true, redoOf: oldFrom };
    E.S.edit.drops.push(nd);
    E.S.edit.order = order;
    // the things placed on the take go with it
    moveItems(E.S.edit, sec.from, nd.to, oldFrom, oldTo);
    changed(before); select("take:" + oldFrom);
  }
  function holdPanel(h, body) {
    body.append(el("p", "ed-tip", "אלירן מחכה בתנוחה של הרגע הזה: נושם וממצמץ, הפה סגור, בלי קול. כותרות, תמונות, וידאו ומוזיקה ממשיכים."));
    body.append(chips("משך", [[500, "0.5 ש׳"], [1000, "1 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"]], h.dur, (v) => { h.dur = v; }));
    const fine = el("div", "ed-field"), row = el("div", "chips"), val = el("span", "ed-val", secs(h.dur) + "″");
    const step = (d) => { const before = snap(); h.dur = Math.max(100, Math.min(10000, r100(h.dur + d))); changed(before); sheet(); };
    const minus = el("button", "", "−0.1"), plus = el("button", "", "+0.1");
    minus.onclick = () => step(-100); plus.onclick = () => step(100);
    row.append(minus, val, plus); fine.append(el("span", "ed-lbl2", "דיוק"), row); body.append(fine);
  }
  // "⏸ אלירן מחכה לה" in the panel of an image / text: a hold where it starts, so it comes in while he is quiet.
  function waitFor(it) {
    const t = isCut(E.S.edit, it.t) ? T(O(it.t)) : it.t, h = holdAt(t, false);
    const entry = Math.max(800, Math.min(4000, r100(shownAt(it) - it.t + 1000)));
    if (!h) return buttons("", [["⏸ אלירן מחכה לה", () => { const before = snap(), x = setHold(t, false, entry); changed(before); seekOut(span(t, t)[0], true); sheet(); x && flash(`אלירן מחכה ${secs(x.dur)} ש׳ בזמן שהיא נכנסת. אפשר לשנות כאן.`); }]]);
    const wrap = el("div");
    wrap.append(chips("⏸ אלירן מחכה", [[0, "לא"], [800, "0.8 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [h.dur, `${secs(h.dur)} ש׳`]]
      .filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i), h.dur, (v) => { if (v) h.dur = v; else E.S.edit.holds = E.S.edit.holds.filter((x) => x !== h); }));
    return wrap;
  }
  // "⏸ החזק כאן": a hold at the playhead (in a hold: that hold).
  function holdHere() {
    pause();
    if (E.S.at) { select("hold:" + E.S.at.hold); return; }
    const t = Math.round(E.S.tv), before = snap(), h = setHold(t, false, holdAt(t, false)?.dur || 1000);
    changed(before); seekOut(span(t, t)[0], true); select("hold:" + h.id);
  }
  // "🎙 הקלט מחדש": the page records the take again (app.js) and appends it to this performance file.
  async function redo(sec) {
    if (!ctx.rerecord) return;
    pause();
    // the ghost to line up with: Eliran (no background) at the take's start, as the recording screen shows it
    seekOut(sec.o0 + 1, true); tick(); stage.renderer.render(stage.scene, stage.camera);
    const ghost = document.createElement("canvas"); ghost.width = 720; ghost.height = 1280;
    ghost.getContext("2d").drawImage(stage.renderer.domElement, 0, 0, 720, 1280);
    const info = { from: sec.from, to: Math.min(sec.to, E.S.dur), n: sec.n, ghost };
    const rec = E.S.rec;
    await close();
    ctx.rerecord(rec, info);
  }
  // "➕ הקלט המשך" (version 36): the page records more (app.js, the same screen as "🎙 הקלט מחדש") and appends it to
  // this performance file; its takes play right after this one (edit.js moreEdit). The ghost = Eliran at its end.
  async function more(sec) {
    if (!ctx.rerecord) return;
    pause();
    seekOut(Math.max(sec.o0, sec.o1 - 1), true); tick(); stage.renderer.render(stage.scene, stage.camera);
    const ghost = document.createElement("canvas"); ghost.width = 720; ghost.height = 1280;
    ghost.getContext("2d").drawImage(stage.renderer.domElement, 0, 0, 720, 1280);
    const info = { more: true, from: sec.from, to: Math.min(sec.to, E.S.dur), n: sec.n, ghost };
    const rec = E.S.rec;
    await close();
    ctx.rerecord(rec, info);
  }

  Object.assign(E, { secOf, plays, firstKept, lastKept, holdAt, r100, keepRange, cutRange, trimStart, trimEnd, setHold, sizeRef, resize, reorder, stepTake, takePanel, swapVersion, holdPanel, waitFor, holdHere, redo, more });
}
