// Small helpers of the editor (editor.js and editor/*.js), moved from the top of editor.js in version 28.
export const $ = (id) => document.getElementById(id);
export const fmtT = (ms) => {
  const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// Session 5 (docs/rec_design.md): the strips in groups, one colour each (index.html --g-*); a group shows only its strips
// that have something (the takes, Eliran's opening framing and the opening background always do). The markers are pins
// on the ruler, not a strip.
export const GROUPS = [
  { g: "takes", name: "טייקים", icon: "film", rows: ["takes"] },
  { g: "eliran", name: "אלירן", icon: "eliran", rows: ["camera"] },
  { g: "text", name: "טקסט", icon: "text", rows: ["text", "subs"] },
  { g: "media", name: "מדיה", icon: "media", rows: ["bg", "media"] },
  { g: "fx", name: "אפקטים", icon: "fx", rows: ["effects"] },
  { g: "sound", name: "סאונד", icon: "sound", rows: ["music", "sfx"] },
];
export const GROUP_OF = Object.fromEntries(GROUPS.flatMap((x) => x.rows.map((r) => [r, x])));
export const PANELS = ["cuts", "subs", "music", "library", "titles", "words"]; // panels that are not an item on the strips
export const RULER = 18, ROW_H = 25, GROUP_GAP = 4; // version 21: 25 (was 28); session 5: a gap between groups
export const secs = (ms) => (ms / 1000).toFixed(1);
export { light } from "../text.js"; // a light color? (one copy since version 28)
// (the ui map in editor.js uses $; the modules import what they need)
