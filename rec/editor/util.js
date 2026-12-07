// Small helpers of the editor (editor.js and editor/*.js), moved from the top of editor.js in version 28.
export const $ = (id) => document.getElementById(id);
export const fmtT = (ms) => {
  const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const ROW = { takes: 0, camera: 1, effects: 2, bg: 3, media: 4, text: 5, subs: 6, markers: 7, sfx: 8, music: 9 }; // sfx / music: only when there are some (music moves up without sfx); takes since version 21, sfx since 23
export const PANELS = ["cuts", "subs", "music", "library", "titles"]; // panels that are not an item on the strips
export const RULER = 18, ROW_H = 25; // version 21: 25 (was 28), so the takes row fits in about the old height
export const secs = (ms) => (ms / 1000).toFixed(1);
export { light } from "../text.js"; // a light color? (one copy since version 28)
// (the ui map in editor.js uses $; the modules import what they need)
