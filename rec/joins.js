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
// Nothing is stored here: joinsOf(edit) is computed from the edit (cached until the cuts/drops/joins change).
import { normCuts, allCuts, outToTake, takeToOut } from "./edit.js?v=19";

export const JOIN_STYLES = { smooth: "חלק", angle: "זווית", swap: "יציאה וכניסה", cut: "חיתוך" };
export const SWAP_DIRS = { lr: "יוצא שמאלה, נכנס מימין", rl: "יוצא ימינה, נכנס משמאל" };
export const SWAP_MS = 350, SWAP_SLOW_MS = 600;
export const BLEND_MS = 300; // the longest blend (head, body); take.js uses the per-channel times

const cache = new WeakMap();
export function joinsOf(edit) {
  const key = JSON.stringify([edit.cuts, edit.drops, edit.joins, edit.joinStyle]);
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

function build(edit) {
  const def = edit.joinStyle || "smooth";
  const ranges = normCuts(allCuts(edit)), list = [];
  const mk = (before, after, owners, kind) => {
    const cfg = owners.find((x) => x.join)?.join || null;
    return { o: takeToOut(edit, after), before, after, kind, owners, cfg,
             style: cfg?.style || def, dir: cfg?.dir || "lr", slow: !!cfg?.slow };
  };
  for (const r of ranges) {
    if (r.from <= 0) continue; // a cut at the very start: nothing comes before it
    const owners = ownersOf(edit, r.from, r.to);
    const kind = owners.some((x) => x.t == null && edit.drops?.includes(x)) ? "drop" : owners.some((x) => edit.cuts?.includes(x)) ? "cut" : "pause";
    list.push(mk(r.from, r.to, owners, kind));
  }
  for (const p of edit.joins || []) {
    if (p.t <= 0 || ranges.some((r) => p.t >= r.from - 0.5 && p.t <= r.to + 0.5)) continue; // part of a cut's join
    list.push(mk(p.t, p.t, [p], "pause"));
  }
  list.sort((a, b) => a.o - b.o);
  // Two joins at the same output time are one (e.g. a pause point right where a drop starts).
  const joins = [];
  for (const j of list) {
    const last = joins[joins.length - 1];
    if (last && Math.abs(last.o - j.o) < 1) { last.owners.push(...j.owners); continue; }
    joins.push(j);
  }
  // Kept take ranges around each join (to fit the swap's exit/entry inside them).
  const fx = [];
  joins.forEach((j, i) => {
    if (j.style !== "swap") return;
    const d = j.slow ? SWAP_SLOW_MS : SWAP_MS;
    const prevEnd = i > 0 ? joins[i - 1].after : 0, nextStart = i + 1 < joins.length ? joins[i + 1].before : Infinity;
    const xs = Math.max(prevEnd, j.before - d), outDir = j.dir === "rl" ? "right" : "left", inDir = j.dir === "rl" ? "left" : "right";
    if (j.before - xs > 1) fx.push({ id: "jx" + i, t: xs, dur: j.before - xs, type: "exit", dir: outDir, strength: 1, virtual: true });
    fx.push({ id: "je" + i, t: j.after, dur: Math.max(1, Math.min(d, nextStart - j.after)), type: "enter", dir: inDir, strength: 1, virtual: true });
  });
  const angles = joins.filter((j) => j.style === "angle").map((j) => j.after);
  return {
    list: joins, fx,
    T: (o) => outToTake(edit, o),
    // flipped shot at take time t (a kept time): after an odd number of angle joins
    flipAt: (t) => { let n = 0; for (const a of angles) { if (a <= t) n++; else break; } return n % 2 === 1; },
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

// Sets how the output goes over join j (from joinsOf(edit).list): cfg = {style, dir?, slow?}, or null = the default.
export function setJoin(edit, j, cfg) {
  for (const x of j.owners) {
    const live = [...(edit.cuts || []), ...(edit.drops || []), ...(edit.joins || [])].find((y) => y.id === x.id && (y.t != null) === (x.t != null));
    if (!live) continue;
    if (cfg) live.join = { ...cfg }; else delete live.join;
  }
}
