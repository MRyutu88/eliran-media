// The output sequence (page version 21; docs/phone_recording.md, "Takes, holds and re-recording"): which moments of
// the take the video plays, in which order, and where it holds still. Built from the edit (cached) and used for every
// output time <-> take time question (edit.js outToTake / takeToOut / outLength / keptRanges call it).
//
// - Sections ("טייקים"): the take cut at its pause points (edit.joins) and at the edges of its thrown-away takes
//   (edit.drops). A section's id is its start on the take clock (a number). Sections play in take order unless
//   edit.order lists their starts in another order (the user dragged a take on the timeline); a section missing from
//   the list goes right after the one before it on the take clock.
// - Cuts and drops still out (edit.js allCuts) leave parts of a section out, as before.
// - Holds (edit.holds [{id, t, dur, end?}]): the output stops on take time t for dur ms (Eliran stays in that pose,
//   breathing and blinking; take.js PoseTrack.atOut), while everything on the output clock goes on (titles enter,
//   videos play, the music). A hold is placed before the moment t, or with end: true right after the part that ends
//   at t (the end of a section: "stretched" past its last moment). A hold inside a cut is left out with it.
// Pieces: [{kind: "play", t0, t1, o0, o1, sec} | {kind: "hold", hold, t0 = t1 = the frozen take time, o0, o1, sec}],
// in output order. Internally the holds are laid on a "U" clock = take time with the holds inserted, so cuts and
// holds can be subtracted and the sections cut out of one line.
const EPS = 0.5;

// The cuts sorted, overlaps and touching ranges merged, empty ones dropped.
export function normCuts(cuts) {
  const out = [];
  for (const c of [...(cuts || [])].filter((c) => c.to > c.from).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && c.from <= last.to) last.to = Math.max(last.to, c.to);
    else out.push({ from: Math.max(0, c.from), to: c.to });
  }
  return out;
}
// Everything left out of the output: the cuts and the thrown-away takes (version 19) that are still out.
export const allCuts = (edit) => [...(edit?.cuts || []), ...(edit?.drops || []).filter((d) => d.on !== false)];

// The section starts on the take clock (0 first).
export function sectionStarts(edit) {
  const s = new Set([0]);
  for (const p of edit?.joins || []) if (p.t > EPS) s.add(Math.round(p.t));
  for (const d of edit?.drops || []) { if (d.from > EPS) s.add(Math.round(d.from)); if (d.to > EPS) s.add(Math.round(d.to)); }
  return [...s].sort((a, b) => a - b);
}

const cache = new WeakMap();
// dur = the take's length (ms); default edit.takeMs (the editor keeps it there), else unknown (the last section runs on).
export function seqOf(edit, dur) {
  const D = dur ?? edit?.takeMs ?? Infinity;
  const key = JSON.stringify([edit?.cuts, edit?.drops, (edit?.joins || []).map((p) => p.t), edit?.holds, edit?.order, D]);
  let m = cache.get(edit);
  if (!m) { m = new Map(); if (edit && typeof edit === "object") cache.set(edit, m); }
  const c = m.get(D);
  if (c && c.key === key) return c.s;
  const s = build(edit || {}, D);
  m.set(D, { key, s });
  return s;
}

function build(edit, D) {
  // holds on the U clock: by take time, the end holds of a point before the ones that start there
  const holds = (edit.holds || []).filter((h) => h.dur > 0 && h.t >= 0 && h.t <= D + EPS)
    .map((h) => ({ h, t: h.t, dur: h.dur, end: !!h.end }))
    .sort((a, b) => a.t - b.t || (a.end === b.end ? 0 : a.end ? -1 : 1));
  let acc = 0;
  for (const x of holds) { x.u0 = x.t + acc; acc += x.dur; x.u1 = x.u0 + x.dur; }
  // U of a point t: after the end holds at t, before the holds that start at t
  const upoint = (t) => {
    let u = t;
    for (const x of holds) { if (x.t < t - EPS || (Math.abs(x.t - t) <= EPS && x.end)) u += x.dur; else if (x.t > t + EPS) break; }
    return u;
  };
  // U -> take time, for a U that is not inside a hold
  const uTake = (u) => { let t = u; for (const x of holds) { if (x.u1 <= u + 1e-6) t -= x.dur; else break; } return t; };
  const holdAt = (u) => holds.find((x) => u >= x.u0 - 1e-6 && u < x.u1 - 1e-6) || null;

  const starts = sectionStarts(edit).filter((s) => s < D - EPS || s === 0);
  const secs = starts.map((from, i) => {
    const to = i + 1 < starts.length ? starts[i + 1] : D;
    return { id: from, from, to, n: 0, u0: upoint(from), u1: to === Infinity ? Infinity : upoint(to), pieces: [], o0: 0, o1: 0 };
  });
  // cuts on the U clock
  const cutsU = normCuts(allCuts(edit)).map((c) => [upoint(c.from), c.to === Infinity ? Infinity : upoint(c.to)]);
  for (const sec of secs) {
    // the section's U range minus the cuts
    let kept = [[sec.u0, sec.u1]];
    for (const [a, b] of cutsU) {
      if (b <= sec.u0 || a >= sec.u1) continue;
      kept = kept.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]].filter(([p, q]) => q - p > EPS)));
    }
    // split by the holds
    for (const [x, y] of kept) {
      let u = x;
      for (const hx of holds) {
        if (hx.u1 <= u + 1e-6 || hx.u0 >= y - 1e-6) continue;
        if (hx.u0 > u + 1e-6) sec.pieces.push(playPiece(u, hx.u0));
        const a = Math.max(u, hx.u0), b = Math.min(y, hx.u1);
        const t = hx.end ? Math.max(0, hx.t - 1) : hx.t; // an end hold shows the last moment before it
        sec.pieces.push({ kind: "hold", hold: hx.h, t0: t, t1: t, u0: a, u1: b, sec });
        u = b;
      }
      if (y - u > EPS) sec.pieces.push(playPiece(u, y));
    }
    function playPiece(a, b) { const t0 = uTake(a); return { kind: "play", t0, t1: t0 + (b - a), u0: a, u1: b, sec }; }
  }
  // "טייק n" in take order; a take recorded again ("🎙 הקלט מחדש", appended at the end of the take clock) counts where
  // the take it replaced was, so it keeps that take's number
  const redos = (edit.drops || []).filter((d) => d.redo != null).sort((a, b) => a.redo - b.redo);
  const key = (t, depth = 0) => { // (a take recorded again twice: the chain back to the first one; redo > from always)
    let r = null;
    for (const d of redos) if (d.redo <= t + 0.5 && d.from < d.redo) r = d;
    return r && depth < 20 ? key(r.from, depth + 1) + (t - r.redo) / 1e6 : t;
  };
  let k = 0;
  for (const sec of [...secs].sort((a, b) => key(a.from) - key(b.from))) if (sec.pieces.some((p) => p.kind === "play")) sec.n = ++k;
  // output order
  let order = secs;
  if (Array.isArray(edit.order) && edit.order.length && D < Infinity) {
    const byId = (id) => secs.find((s) => Math.abs(s.from - id) <= EPS);
    const listed = [];
    for (const id of edit.order) { const s = byId(id); if (s && !listed.includes(s)) listed.push(s); }
    for (const s of secs) {
      if (listed.includes(s)) continue;
      let at = -1;
      listed.forEach((x, i) => { if (x.from < s.from && (at < 0 || x.from > listed[at].from)) at = i; });
      listed.splice(at + 1, 0, s);
    }
    order = listed;
  }
  const pieces = [];
  let o = 0;
  for (const sec of order) {
    sec.o0 = o;
    for (const p of sec.pieces) { p.o0 = o; o += p.u1 - p.u0; p.o1 = o; pieces.push(p); }
    sec.o1 = o;
  }
  const outLen = o;
  const last = pieces[pieces.length - 1];

  // the piece at output time o (o in [o0, o1); the last one at its end)
  const pieceAt = (o) => {
    let lo = 0, hi = pieces.length - 1;
    if (hi < 0) return null;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pieces[mid].o0 <= o) lo = mid; else hi = mid - 1; }
    return pieces[lo];
  };
  // output time -> {o, t (take time), hold (the edit's hold object) | null, hu (ms into the hold), piece, sec}
  function at(o) {
    o = Math.max(0, Math.min(o, outLen));
    const p = pieceAt(o);
    if (!p) return { o, t: 0, hold: null, hu: 0, piece: null, sec: null };
    const x = Math.min(o - p.o0, p.u1 - p.u0);
    if (p.kind === "hold") return { o, t: p.t0, hold: p.hold, hu: x + (p.u0 - (holds.find((h) => h.h === p.hold)?.u0 ?? p.u0)), piece: p, sec: p.sec };
    return { o, t: p.t0 + x, hold: null, hu: 0, piece: p, sec: p.sec };
  }
  // U -> output: inside a piece its place; inside a cut where the output goes over it (the next kept moment of the
  // same section, or the section's end); in a section that is all out, the start of the next one that plays.
  function outOfU(u) {
    let si = secs.findIndex((s) => u >= s.u0 - 1e-6 && u < s.u1);
    if (si < 0) si = u < 0 ? 0 : secs.length - 1;
    const sec = secs[si];
    for (const p of sec.pieces) {
      if (p.u1 <= u + 1e-6) continue;
      return u >= p.u0 ? p.o0 + (u - p.u0) : p.o0;
    }
    if (sec.pieces.length) return sec.o1;
    const oi = order.indexOf(sec);
    for (let i = oi + 1; i < order.length; i++) if (order[i].pieces.length) return order[i].o0;
    return outLen;
  }
  const ucont = (t) => { let u = upoint(t); for (const x of holds) if (Math.abs(x.t - t) <= EPS && !x.end) u += x.dur; return u; };
  const takeToOut = (t) => outOfU(ucont(t));          // where the moment t plays (after the holds before it)
  const startOut = (t) => outOfU(upoint(t));          // where something placed at t starts (with a hold at t)
  // an item from take time t0 to t1 on the output: [o0, o1], cut at the end of its run when the next piece is not the
  // next moment of the take (a reordered take), so it never stretches over other takes
  function spanOut(t0, t1) {
    const a = startOut(t0);
    if (!(t1 > t0)) return [a, a];
    const ue = t1 === Infinity ? Infinity : upoint(t1);
    let p = pieceAt(a), i = pieces.indexOf(p), b = a;
    if (!p) return [a, a];
    while (i < pieces.length) {
      p = pieces[i];
      if (p.u0 >= ue - 1e-6) break;
      b = p.o0 + Math.min(p.u1, ue) - p.u0;
      if (p.u1 >= ue - 1e-6) break;
      const q = pieces[i + 1];
      if (!q || q.sec !== p.sec || q.u0 < p.u1 - 1e-6) break; // another take next, or back in time
      i++;
    }
    return [a, Math.max(a, b)];
  }
  // the output ranges where take range [t0, t1) is heard (play pieces only)
  function outRanges(t0, t1) {
    const out = [];
    for (const p of pieces) {
      if (p.kind !== "play" || p.t1 <= t0 || p.t0 >= t1) continue;
      out.push([p.o0 + Math.max(0, t0 - p.t0), p.o0 + Math.min(p.t1, t1) - p.t0]);
    }
    return out.sort((x, y) => x[0] - y[0]);
  }
  // the kept take ranges in output order, touching ones merged (what the voice plays)
  const kept = [];
  for (const p of pieces) {
    if (p.kind !== "play") continue;
    const l = kept[kept.length - 1];
    if (l && Math.abs(l.to - p.t0) <= EPS && l.o1 === p.o0) { l.to = p.t1; l.o1 = p.o1; } else kept.push({ from: p.t0, to: p.t1, o0: p.o0, o1: p.o1 });
  }
  return { pieces, sections: order, byTake: secs, outLen, holds: holds.map((x) => x.h), at, takeToOut, startOut, spanOut, outRanges,
           kept, ordered: order !== secs, last };
}

// The holds of an edit that sit inside a section, by id.
export const holdById = (edit, id) => (edit.holds || []).find((h) => h.id === id) || null;

// ---- the edit on the output clock ---------------------------------------------------------------------------------
// A copy of the edit whose camera keys, effects, background changes, images and texts are on the OUTPUT clock (the
// scene is computed there: edit.js sceneOut, layers.js composite), so a held moment lets them go on, a reordered take
// takes its things along and the background / the shot / Eliran in or out of frame carry on in output order.
// Cached until those lists or the sequence change. The subtitles stay on the take clock (layers.js composite opts.subT).
const views = new WeakMap();
export function outView(edit, dur) {
  const s = seqOf(edit, dur);
  const bg0 = Object.keys(edit).filter((k) => k.startsWith("bg0")).map((k) => [k, edit[k]]); // the start segment's fields (bg0amb, ...)
  const key = JSON.stringify([edit.camera, edit.effects, edit.bg, edit.media, edit.texts, edit.cam0, bg0, s.outLen]);
  const c = views.get(edit);
  if (c && c.key === key && c.s === s) return c.v;
  const map = (x, len) => {
    const [a, b] = s.spanOut(x.t, x.t + (len || 0));
    return { ...x, t: a, src: x };
  };
  const v = { ...edit,
    camera: (edit.camera || []).map((k) => { const y = map(k, k.move); if (k.move) y.move = Math.max(1, s.spanOut(k.t, k.t + k.move)[1] - y.t); return y; }),
    effects: (edit.effects || []).map((e) => { const y = map(e, e.dur); y.dur = Math.max(1, s.spanOut(e.t, e.t + e.dur)[1] - y.t); return y; }),
    bg: (edit.bg || []).map((b) => map(b, 0)),
    media: (edit.media || []).map((m) => { const y = map(m, m.dur); y.dur = Math.max(0, s.spanOut(m.t, m.t + m.dur)[1] - y.t); return y; }),
    texts: (edit.texts || []).map((m) => { const y = map(m, m.dur); y.dur = Math.max(0, s.spanOut(m.t, m.t + m.dur)[1] - y.t); return y; }),
  };
  views.set(edit, { key, s, v });
  return v;
}
