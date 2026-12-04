// Eliran's effects in the editor (docs/rec/editor.md, "Effects"): one entry per effect. A new effect = a new entry here
// (the editor's "אפקטים" strip, its panel and the render pick it up); its saved name (`type`) never changes once used.
// Each entry: name (Hebrew, the chip), dur (ms, the default), dirs (true: has a direction, DIRS), io ("in" | "out":
// enter/exit, which decide when Eliran is out of frame), and apply({p, s, e, size, side}) -> the change at progress p
// (0..1 through the effect, s = strength 0.5 | 1 | 1.5): {zoom} multiplies the camera distance factor, {x, y, rotY}
// add to the model's offset/turn (m, rad), {sx, sy} multiply its scale. Effects move the whole model (vrm.scene), so
// the hat springs react. size = the model's width/height (m); side = how far "out of frame" is to the side.
import { clamp01, smooth, inOut, outCubic, inCubic, outBack } from "./ease.js";

export const DIRS = { right: "מימין", left: "משמאל", down: "מלמטה", pop: "צץ" };

// q = 1 fully away, 0 in place.
function away(dir, q, size, side) {
  if (dir === "left") return { x: -side * q };
  if (dir === "down") return { y: -size.h * 1.15 * q };
  if (dir === "pop") return { sx: Math.max(0.001, 1 - q), sy: Math.max(0.001, 1 - q) };
  return { x: side * q }; // right
}

export const EFFECTS = {
  // quick zoom in, eases back
  punch: { name: "זום פאנץ'", dur: 600, apply: ({ p, s }) => {
    const env = p < 0.12 ? outCubic(p / 0.12) : 1 - inOut((p - 0.12) / 0.88);
    return { zoom: 1 + 0.35 * s * env };
  } },
  // a hop every ~0.45 s, squash at each landing
  bounce: { name: "קפיצה", dur: 900, apply: ({ p, s, e, size }) => {
    const hops = Math.max(1, Math.round(e.dur / 450)), q = (p * hops) % 1;
    const y = size.h * 0.22 * s * 4 * q * (1 - q);
    const land = 1 - smooth(clamp01(Math.min(q, 1 - q) / 0.12));
    const squash = p >= 1 ? 0 : 0.1 * s * land;
    return { y, sy: 1 - squash, sx: 1 + squash * 0.5 };
  } },
  // one turn (two at "חזק")
  spin: { name: "סיבוב", dur: 800, apply: ({ p, s }) => ({ rotY: 2 * Math.PI * (s > 1 ? 2 : 1) * inOut(p) }) },
  // in from a side / below / popping up; out the same way. After an exit Eliran stays out until the next enter.
  enter: { name: "כניסה", dur: 600, dirs: true, io: "in",
           apply: ({ p, e, size, side }) => away(e.dir, e.dir === "pop" ? 1 - outBack(p) : 1 - outCubic(p), size, side) },
  exit: { name: "יציאה", dur: 600, dirs: true, io: "out", apply: ({ p, e, size, side }) => away(e.dir, inCubic(p), size, side) },
};
