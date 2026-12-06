// Joins (page version 19; docs/phone_recording.md, "Pause, segments and retakes"): the points where the output goes
// from one moment of the take to another. A join is made by every cut (the user's, the silences, Claude's), every
// thrown-away take ("↺ שוב" while recording, edit.drops) and every pause point (edit.joins). Each one has a style
// (edit.js header, `join`): "smooth" (default), "angle", "swap" or "cut".
// - smooth: the pose is blended over the join in take.js PoseTrack.atOut (the jump between the pose before and the
//   pose after fades out over ~300 ms for the head and body, 150 for the eyes/brows, 60 for the mouth, so the lips
//   stay on the voice), with a blink on a big jump; the hat springs are not reset.
// - angle: from the join to the next angle join the camera's shot is flipped (edit.js cameraAt flip).
// - swap: an exit before the join and an entry from the other side after it (virtual effects, edit.js effectsAt extra).
// - cut: a plain cut (the springs reset), as before version 19.
// Nothing is stored here: joinsOf(edit) is computed from the edit (cached until the cuts/drops/joins/holds/order change).
import { seqOf } from "./seq.js?v=24";
import { newId } from "./edit.js?v=24";

export const JOIN_STYLES = { smooth: "חלק", angle: "זווית", swap: "יציאה וכניסה", cut: "חיתוך" };
export const SWAP_DIRS = { lr: "יוצא שמאלה, נכנס מימין", rl: "יוצא ימינה, נכנס משמאל" };
export const SWAP_MS = 350, SWAP_SLOW_MS = 600;
export const BLEND_MS = 300; // the longest blend (head, body); take.js uses the per-channel times

const cache = new WeakMap();
export function joinsOf(edit) {
  const key = JSON.stringify([edit.cuts, edit.drops, edit.joins, edit.joinStyle, edit.holds, edit.order, edit.takeMs]);
  const c = cache.get(edit);
  if (c && c.key === key) return c.j;
  const j = build(edit);
  cache.set(edit, { key, j });
  return j;
}

// The objects that own a join: the cuts and the drops still out that overlap the left-out range, and the pause points
// inside it or at its edges. `join` is read from the first one that has it and written to all of them (setJoin).
function ownersOf(edit, from, to) {
  const inRange = (c) => c.from < to + 0.5 && c.to > from - 0.5;
  return [
    ...(edit.cuts || []).filter(inRange),
    ...(edit.drops || []).filter((d) => d.on !== false && inRange(d)),
    ...(edit.joins || []).filter((p) => p.t >= from - 0.5 && p.t <= to + 0.5),
  ];
}

// Since version 21 the joins come from the output sequence (seq.js): every place where the next piece is not the next
// moment of the take (a cut, a drop, a reordered take) or is another section (a pause point). A hold is not a join:
// it holds the moment it starts on, and the moment after it is the one that was held.
function build(edit) {
  const def = edit.joinStyle || "smooth", S = seqOf(edit), joins = [];
  const P = S.pieces;
  for (let i = 1; i < P.length; i++) {
    const p = P[i - 1], q = P[i];
    const before = p.kind === "hold" ? (p.hold.end ? p.hold.t : p.t1) : p.t1, after = q.t0;
    if (q.sec === p.sec && Math.abs(after - before) <= 1) continue;
    if (q.kind === "hold" && !q.hold.end && Math.abs(q.hold.t - before) <= 1 && q.sec === p.sec) continue;
    const back = after < before - 1;
    const owners = back ? ownersAt(edit, before, after) : ownersOf(edit, before, after);
    const kind = back || q.sec !== p.sec && !owners.length ? "order"
      : owners.some((x) => x.t == null && edit.drops?.includes(x)) ? "drop" : owners.some((x) => edit.cuts?.includes(x)) ? "cut" : "pause";
    const cfg = owners.find((x) => x.join)?.join || null;
    joins.push({ o: q.o0, before: p.kind === "hold" ? p.t1 : before, after, kind, owners, cfg, style: cfg?.style || def, dir: cfg?.dir || "lr", slow: !!cfg?.slow });
  }
  // the swap's exit before the join and entry after it, on the output clock (inside the pieces around it)
  const fx = [];
  joins.forEach((j, i) => {
    if (j.style !== "swap") return;
    const d = j.slow ? SWAP_SLOW_MS : SWAP_MS;
    const prev = i > 0 ? joins[i - 1].o : 0, next = i + 1 < joins.length ? joins[i + 1].o : S.outLen;
    const xs = Math.max(prev, j.o - d), outDir = j.dir === "rl" ? "right" : "left", inDir = j.dir === "rl" ? "left" : "right";
    if (j.o - xs > 1) fx.push({ id: "jx" + i, t: xs, dur: j.o - xs, type: "exit", dir: outDir, strength: 1, virtual: true });
    fx.push({ id: "je" + i, t: j.o, dur: Math.max(1, Math.min(d, next - j.o)), type: "enter", dir: inDir, strength: 1, virtual: true });
  });
  const angles = joins.filter((j) => j.style === "angle").map((j) => j.o);
  return {
    list: joins, fx, seq: S,
    T: (o) => S.at(o).t,
    frame: (o) => S.at(o),
    // flipped shot at output time o: after an odd number of angle joins
    flipAt: (o) => { let n = 0; for (const a of angles) { if (a <= o) n++; else break; } return n % 2 === 1; },
    // the last join at or before output time o, within `ms`
    lastBefore(o, ms) {
      for (let i = joins.length - 1; i >= 0; i--) { const j = joins[i]; if (j.o <= o) return o - j.o < ms ? j : null; }
      return null;
    },
    // the join at output time o (a physics step that goes over it), or null
    at(o0, o1) { return joins.find((j) => j.o > o0 + 1e-6 && j.o <= o1 + 1e-6) || null; },
    near(o, ms) { return joins.filter((j) => Math.abs(j.o - o) < ms); },
  };
}
// A reordered join (the output goes back on the take clock): the things at the end of the part before it and at the
// start of the part after it.
function ownersAt(edit, before, after) {
  const near = (a, b) => Math.abs(a - b) <= 1;
  return [
    ...(edit.joins || []).filter((p) => near(p.t, after) || near(p.t, before)),
    ...(edit.drops || []).filter((d) => d.on !== false && (near(d.to, after) || near(d.from, before))),
    ...(edit.cuts || []).filter((c) => near(c.to, after) || near(c.from, before)),
  ];
}

// Sets how the output goes over join j (from joinsOf(edit).list): cfg = {style, dir?, slow?}, or null = the default.
// A join with no owner (two takes put next to each other, no pause point there) gets a pause point at its after.
export function setJoin(edit, j, cfg) {
  if (!j.owners.length) { const p = { id: newId(), t: Math.round(j.after) }; (edit.joins ??= []).push(p); j.owners.push(p); }
  for (const x of j.owners) {
    const live = [...(edit.cuts || []), ...(edit.drops || []), ...(edit.joins || [])].find((y) => y.id === x.id && (y.t != null) === (x.t != null));
    if (!live) continue;
    if (cfg) live.join = { ...cfg }; else delete live.join;
  }
}
