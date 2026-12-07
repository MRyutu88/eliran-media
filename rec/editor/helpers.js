// The editor (editor.js), the sheet's field helpers: chips, slider, motionFields, buttons, swatches, flash.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { ANIMS } from "../layers.js";
import { IDLES, TEXT_IDLES, AMTS, BURSTS } from "../fx.js";
import { el } from "./util.js";

export function install(E) {
  const { ctx } = E;
  const changed = (...a) => E.changed(...a);
  const dirty = (...a) => E.dirty(...a);
  const open = (...a) => E.open(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);

  // The panel under the strips for the selected block.
  function chips(label, values, current, set) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const [v, text] of values) {
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", String(v === current));
      b.onclick = () => { const before = snap(); set(v); changed(before); sheet(); };
      row.append(b);
    }
    return wrap;
  }
  function slider(label, min, max, step, value, set, ends, show) {
    const wrap = el("div", "ed-field ed-slide"), input = el("input"), val = show ? el("output", "ed-val") : null;
    Object.assign(input, { type: "range", min, max, step, value });
    input.dir = "ltr";
    let before = null;
    const paint = () => { if (val) val.textContent = show(Number(input.value)); };
    paint();
    input.onpointerdown = () => { before = snap(); };
    input.oninput = () => { if (!before) before = snap(); set(Number(input.value)); paint(); dirty(); };
    input.onchange = () => { changed(before); before = null; };
    const l = el("span", "ed-lbl2", label);
    const r = el("div", "ed-ends");
    if (ends) r.append(el("span", "", ends[0]), input, el("span", "", ends[1])); else r.append(input);
    wrap.append(l, r);
    if (val) wrap.append(val);
    return wrap;
  }
  // Version 22 (fx.js): the exit, the motion while on screen and the particle bursts of an image or text, folded under
  // one heading so the sheet stays short on a phone (it stays open across redraws).
  function motionFields(it, isText) {
    const d = el("details", "ed-more");
    d.open = !!E.S.fxOpen;
    d.ontoggle = () => { E.S.fxOpen = d.open; };
    const set = (k, none) => (v) => { if (v === none || v == null) delete it[k]; else it[k] = v; };
    d.append(el("summary", "", "✨ תנועה ואפקטים"),
      chips("יציאה", [[null, "כמו הכניסה"], ...Object.entries(ANIMS)], it.out ?? null, (v) => { set("out", null)(v); if (v === "slide" && !it.dir) it.dir = "right"; }),
      chips("בזמן שעל המסך", Object.entries(isText ? TEXT_IDLES : IDLES), it.idle || "none", set("idle", "none")));
    if (it.idle && it.idle !== "none") d.append(chips("חוזק התנועה", AMTS, it.idleAmt || 1, set("idleAmt", 1)));
    d.append(chips("פרטיקלס בכניסה", Object.entries(BURSTS), it.pin || "none", set("pin", "none")),
      chips("פרטיקלס ביציאה", Object.entries(BURSTS), it.pout || "none", set("pout", "none")));
    return d;
  }
  // ---- cuts, markers, subtitles, suggested clips (version 13) -----------------------------------------------------
  // A row of plain buttons (not edit fields): [[text, onclick, cls?, pressed?], …]; falsy entries are skipped.
  function buttons(label, list) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    if (label) wrap.append(el("span", "ed-lbl2", label));
    wrap.append(row);
    for (const x of list.filter(Boolean)) {
      const b = el("button", x[2] || "", x[0]);
      b.onclick = x[1];
      if (x[3] !== undefined) b.setAttribute("aria-pressed", String(!!x[3]));
      row.append(b);
    }
    return wrap;
  }
  function swatches(label, colors, current, set) {
    const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const c of colors) {
      const b = el("button", "sw");
      b.style.background = c; b.ariaLabel = c;
      b.setAttribute("aria-pressed", String(c.toLowerCase() === String(current).toLowerCase()));
      b.onclick = () => { const before = snap(); set(c); changed(before); sheet(); };
      row.append(b);
    }
    return wrap;
  }
  const flash = (text, bad = false) => { ctx.say(text, bad); setTimeout(() => ctx.say(""), 5000); };
  const voiceStart = () => E.S.data.header.audio?.startMs ?? 0;

  Object.assign(E, { chips, slider, motionFields, buttons, swatches, flash, voiceStart });
}
