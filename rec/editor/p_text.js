// The editor (editor.js), texts (version 10, text.js).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId } from "../edit.js";
import { shownAt, SLIDE_DIRS, TEXT_ANIMS, TEXT_SPOTS } from "../layers.js";
import { TEXT_STYLES, TEXT_COLORS, FONTS, CAT_STYLES, ALIGNS, gateY } from "../text.js";
import { CATS, DEFAULT_CAT, colorsOf, videoCat, swatchCss } from "../look.js";
import { $, el } from "./util.js";

export function install(E) {
  const { ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const dirty = (...a) => E.dirty(...a);
  const draw = (...a) => E.draw(...a);
  const find = (...a) => E.find(...a);
  const motionFields = (...a) => E.motionFields(...a);
  const pause = (...a) => E.pause(...a);
  const saveTitleFrom = (...a) => E.saveTitleFrom(...a);
  const seek = (...a) => E.seek(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const swatches = (...a) => E.swatches(...a);

  // ---- texts and titles (version 10, text.js) --------------------------------------------------------------------
  // "+ טקסט": a title at the playhead, 3 s, typed in, at the top; the panel opens with the words selected, so typing
  // replaces them at once.
  ui.addText.onclick = () => {
    if (!E.S || E.S.rendering) return;
    pause();
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500))), before = snap(), st = TEXT_STYLES.title;
    const x = { id: newId(), t, dur: Math.max(500, Math.min(3000, E.S.dur - t)), text: "כותרת", style: "title", font: st.font,
                color: st.color, size: st.size, x: TEXT_SPOTS.top.x, y: TEXT_SPOTS.top.y, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, layer: "front" };
    E.S.edit.texts.push(x); changed(before); select(x.id);
    const ta = ui.shBody.querySelector("textarea");
    if (ta) { ta.focus(); ta.select(); }
  };
  function textFields(it) {
    const out = [];
    // the words: every keystroke shows at once; one undo step per editing session (focus -> blur)
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = it.text || ""; ta.placeholder = "מה לכתוב? (Enter = שורה חדשה)";
    let before = null;
    ta.onfocus = () => { before = snap(); pause(); };
    ta.oninput = () => {
      if (!before) before = snap();
      it.text = ta.value; dirty();
      if (E.S.tv < shownAt(it) || E.S.tv > it.t + it.dur - 260) seek(Math.min(shownAt(it), it.t + it.dur)); // keep it whole on screen
      draw();
    };
    ta.onblur = () => { if (before && before !== snap()) changed(before); before = null; };
    wrap.append(el("span", "ed-lbl2", "טקסט"), ta);
    out.push(wrap);
    out.push(chips("סגנון", Object.entries(TEXT_STYLES).map(([k, v]) => [k, v.name]), it.style, (v) => {
      const d = TEXT_STYLES[v]; it.style = v; it.font = d.font; it.color = d.color; it.size = d.size;
      // on a category gradient (version 20): the video's category; a gate goes across the bottom, in front of Eliran
      if (CAT_STYLES.includes(v)) { it.cat = CATS[it.cat] ? it.cat : videoCat(E.S.edit) || DEFAULT_CAT; if (v === "box") it.color = colorsOf(it.cat).g[1]; }
      else delete it.cat;
      if (v === "gate") { it.x = 0.5; it.rot = 0; it.layer = "front"; it.y = gateY(it); }
    }));
    const fw = el("div", "ed-field"), fr = el("div", "chips");
    fw.append(el("span", "ed-lbl2", "גופן"), fr);
    for (const [k, f] of Object.entries(FONTS)) {
      const b = el("button", "", f.name);
      b.style.fontFamily = `"${f.family}", system-ui`; b.style.fontWeight = f.weight; if (k === "karantina") b.style.fontSize = "19px";
      b.setAttribute("aria-pressed", String(it.font === k));
      b.onclick = () => { const bf = snap(); it.font = k; changed(bf); sheet(); };
      fr.append(b);
    }
    out.push(fw);
    // session 8: the lines at the right / center / left edge of the block (absent = as before: centered)
    out.push(chips("יישור", ALIGNS, it.align || (it.style === "gate" ? null : "center"), (v) => { if (v === "center" && it.style !== "gate") delete it.align; else it.align = v; }));
    if (CAT_STYLES.includes(it.style)) { // the category gradient of a gate's panel or a box (version 20)
      const gw = el("div", "ed-field"), gr = el("div", "ed-swatches");
      gw.append(el("span", "ed-lbl2", it.style === "gate" ? "צבעי הפאנל" : "צבע התיבה"), gr);
      for (const [k, c] of Object.entries(CATS)) {
        const b = el("button", "sw sw-grad");
        b.style.background = swatchCss(c);
        b.title = b.ariaLabel = c.name;
        b.setAttribute("aria-pressed", String(it.cat === k));
        b.onclick = () => { const bf = snap(); it.cat = k; if (it.style === "box") it.color = c.g[1]; changed(bf); sheet(); };
        gr.append(b);
      }
      out.push(gw);
    }
    const cw = el("div", "ed-field"), cr = el("div", "ed-swatches");
    const boxed = it.style === "box" || it.style === "mark";
    cw.append(el("span", "ed-lbl2", it.style === "box" ? "או צבע אחד" : it.style === "mark" ? "צבע המרקר" : it.style === "gate" ? "צבע הכותרת" : "צבע"), cr);
    for (const c of TEXT_COLORS) {
      const b = el("button", "sw");
      b.style.background = c.color;
      b.title = b.ariaLabel = c.name;
      b.setAttribute("aria-pressed", String((!boxed || !it.cat) && c.color.toLowerCase() === String(it.color).toLowerCase()));
      b.onclick = () => { const bf = snap(); it.color = c.color; if (it.style === "box") delete it.cat; changed(bf); sheet(); };
      cr.append(b);
    }
    out.push(cw);
    const spot = Object.keys(TEXT_SPOTS).find((k) => Math.abs(TEXT_SPOTS[k].x - it.x) < 0.01 && Math.abs(TEXT_SPOTS[k].y - it.y) < 0.01) ?? null;
    out.push(
      slider("גודל", 0.025, 0.3, 0.005, it.size, (v) => { it.size = v; }, ["קטן", "גדול"]),
      chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"], [Math.max(500, E.S.dur - it.t), "עד הסוף"]],
        it.dur, (v) => { it.dur = v; }),
      chips("כניסה", Object.entries(TEXT_ANIMS), it.anim, (v) => {
        it.anim = v; if (v === "slide" && !it.dir) it.dir = "right";
        if (!E.S.playing) seek(Math.min(shownAt(it), it.t + it.dur), true); // show it whole (typing takes longer)
      }),
    );
    if (it.anim === "slide" || it.out === "slide") out.push(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
    out.push(
      chips("מיקום", Object.entries(TEXT_SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = TEXT_SPOTS[v].x; it.y = TEXT_SPOTS[v].y; }),
      slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
      chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
      motionFields(it, true),
      el("p", "ed-tip", "אפשר גם לגרור את הטקסט על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל."),
      buttons("", [["⭐ שמור ככותרת מוכנה", () => saveTitleFrom(it)]]),
    );
    return out;
  }

  Object.assign(E, { textFields });
}
