// The recording room's one line icon set (session 5 of docs/upgrade_plan.md; drawn in design/rec/_parts.py ICONS).
// icon(name) -> an <svg class="i"> element (24x24, stroke currentColor 1.8, set in index.html .i); html(name) -> its markup.
export const ICONS = {
  "play": "<path d=\"M7 4.5v15l13-7.5z\" style=\"fill:currentColor;stroke:none\"/>",
  "pause": "<path d=\"M8 5v14M16 5v14\"/>",
  "undo": "<path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 0 11H11\"/>",
  "redo": "<path d=\"m15 14 5-5-5-5\"/><path d=\"M20 9H9.5a5.5 5.5 0 0 0 0 11H13\"/>",
  "x": "<path d=\"M6 6l12 12M18 6 6 18\"/>",
  "more": "<circle cx=\"5\" cy=\"12\" r=\"1.3\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\"/><circle cx=\"19\" cy=\"12\" r=\"1.3\"/>",
  "check": "<path d=\"M5 12.5 10 17.5 19.5 7\"/>",
  "trash": "<path d=\"M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3\"/>",
  "cut": "<circle cx=\"6\" cy=\"6\" r=\"2.6\"/><circle cx=\"6\" cy=\"18\" r=\"2.6\"/><path d=\"M8 7.8 20 19M8 16.2 20 5\"/>",
  "eliran": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4.5 21a7.5 7.5 0 0 1 15 0\"/>",
  "text": "<path d=\"M5 7V5h14v2M12 5v14M9 19h6\"/>",
  "media": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><circle cx=\"9\" cy=\"10\" r=\"1.8\"/><path d=\"m21 16-5-5-9 9\"/>",
  "fx": "<path d=\"M11 3.5 12.9 9l5.6 1.9-5.6 1.9L11 18.4 9.1 12.8 3.5 10.9 9.1 9z\"/><path d=\"M19 15v5M16.5 17.5h5\"/>",
  "sound": "<path d=\"M9 18V5.5l11-2V16\"/><circle cx=\"6.5\" cy=\"18\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"16\" r=\"2.5\"/>",
  "subs": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2.5\"/><path d=\"M7 11h3M12.5 11H17M7 15h6M15 15h2\"/>",
  "star": "<path d=\"m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z\"/>",
  "react": "<circle cx=\"11\" cy=\"13\" r=\"7\"/><path d=\"M8 15.2c1.6 1.6 4.4 1.6 6 0\"/><path d=\"M8.6 11h.01M13.4 11h.01\"/><path d=\"M18.5 2.5v3M20 4h-3M21 8.5l-1.5 1\"/>",
  "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4\"/>",
  "pin": "<path d=\"M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.2\"/>",
  "search": "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"m20 20-4.3-4.3\"/>",
  "wand": "<path d=\"m4 20 10-10M14 4v2.5M19.5 9.5H17M17.9 6.1l-1.7 1.7M10.5 4.5l1 1M19 13.5l-1-1\"/>",
  "gear": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6\"/>",
  "film": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21\"/>",
  "menu": "<path d=\"M4 7h16M4 12h16M4 17h16\"/>",
  "camera": "<path d=\"m16 10 5-3v10l-5-3\"/><rect x=\"2.5\" y=\"6\" width=\"13.5\" height=\"12\" rx=\"2.5\"/>",
  "mirror": "<path d=\"M12 3v18\"/><path d=\"M8.5 7 3.5 12l5 5z\"/><path d=\"M15.5 7l5 5-5 5z\"/>",
  "target": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  "here": "<path d=\"M12 3v18\"/><path d=\"M20 12h-5M17 9l-3 3 3 3\"/>",
  "hold": "<rect x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"14\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/>",
  "retake": "<path d=\"M4 12a8 8 0 1 0 2.4-5.7\"/><path d=\"M4 4v5h5\"/>",
  "ghost": "<path d=\"M5 20V11a7 7 0 0 1 14 0v9l-2.3-1.6L14.3 20 12 18.4 9.7 20l-2.4-1.6z\"/><path d=\"M9.5 11h.01M14.5 11h.01\" style=\"stroke-width:2.6\"/>",
  "zoom": "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"m20 20-4.3-4.3M8.5 11h5M11 8.5v5\"/>",
  "upload": "<path d=\"M12 16V4M7 9l5-5 5 5M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16\"/>",
  "folder": "<path d=\"M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z\"/>",
  "speaker": "<path d=\"M11 5 6 9H3v6h3l5 4z\"/><path d=\"M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
};
export const html = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
export function icon(name, cls) {
  const t = document.createElement("template");
  t.innerHTML = html(name);
  const s = t.content.firstChild;
  if (cls) s.classList.add(cls);
  return s;
}
