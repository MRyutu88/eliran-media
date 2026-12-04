// Small DOM helpers shared by the page's UI modules (app.js, editor.js, settings.js, takes.js). No state.
// The look of the controls lives in rec.css; the brand colors in tokens.js.
export const $ = (id) => document.getElementById(id);
// A new element with a class and text (null/undefined text = none).
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// m:ss (whole seconds), for take lengths and the record timer.
export const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
// m:ss.s, for the editor's playhead.
export const fmtT = (ms) => { const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`; };
// A toggle button's state (aria-pressed), returned for chaining.
export function toggle(btn, on) { btn.setAttribute("aria-pressed", String(on)); return on; }
// A button with text, a click handler and an optional class.
export function btn(text, fn, cls = "") { const b = el("button", cls, text); b.onclick = fn; return b; }
// Save a Blob as a file (the phone's downloads).
export function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
// 20261204-153012, for file names.
export const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
// Mixed Hebrew/numbers/Latin parts joined with "·": each part isolated (FSI..PDI) so RTL does not reorder the dots.
const FSI = String.fromCharCode(0x2068), PDI = String.fromCharCode(0x2069);
export const isolate = (parts) => parts.filter(Boolean).map((x) => FSI + x + PDI).join(" · ");
export const niceDate = (at) => new Date(at).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
