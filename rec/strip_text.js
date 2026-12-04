// Editor strip "טקסט" (docs/rec/text.md): texts and titles on the frames. "+ טקסט" adds a title at the playhead, 3 s,
// at the top; the panel opens with the words selected, so typing replaces them at once.
import { BRAND, light, TEXT_COLORS } from "./tokens.js";
import { newId } from "./edit.js";
import { SLIDE_DIRS, TEXT_ANIMS, TEXT_SPOTS, shownAt } from "./layers.js";
import { TEXT_STYLES, FONTS } from "./text.js";

export default {
  key: "text", name: "טקסט", add: { id: "ed-add-text", text: "+ טקסט" },
  list: (edit) => edit.texts,
  canvas: true,
  showAt: shownAt,
  blocks(E) {
    // the first line, on the text's own color (the box color for box / highlight)
    return E.S.edit.texts.map((x) => {
      const c = x.color || TEXT_STYLES[x.style]?.color || BRAND.cream;
      return { id: x.id, t: x.t, w: x.dur, bg: c, fg: light(c) ? BRAND.ink : BRAND.cream, label: "T " + (String(x.text || "").split("\n")[0] || "…") };
    });
  },
  onAdd(E) {
    const S = E.S;
    E.pause();
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500))), before = E.snap(), st = TEXT_STYLES.title;
    const x = { id: newId(), t, dur: Math.max(500, Math.min(3000, S.dur - t)), text: "כותרת", style: "title", font: st.font,
                color: st.color, size: st.size, x: TEXT_SPOTS.top.x, y: TEXT_SPOTS.top.y, rot: 0, anim: "pop", layer: "front" };
    S.edit.texts.push(x); E.changed(before); E.select(x.id);
    const ta = E.ui.shBody.querySelector("textarea");
    if (ta) { ta.focus(); ta.select(); }
  },
  panel(E, it) {
    const { S, el, chips, slider } = E, out = [];
    // the words: every keystroke shows at once; one undo step per editing session (focus -> blur)
    const wrap = el("div", "ed-field"), ta = el("textarea", "ed-text");
    ta.dir = "auto"; ta.rows = 2; ta.value = it.text || ""; ta.placeholder = "מה לכתוב? (Enter = שורה חדשה)";
    let before = null;
    ta.onfocus = () => { before = E.snap(); E.pause(); };
    ta.oninput = () => {
      if (!before) before = E.snap();
      it.text = ta.value; S.edit.updated = Date.now(); E.showSaved("dirty");
      if (S.tv < shownAt(it) || S.tv > it.t + it.dur - 260) E.seek(Math.min(shownAt(it), it.t + it.dur)); // keep it whole on screen
      E.draw();
    };
    ta.onblur = () => { if (before && before !== E.snap()) E.changed(before); before = null; };
    wrap.append(el("span", "ed-lbl2", "טקסט"), ta);
    out.push(wrap);
    out.push(chips("סגנון", Object.entries(TEXT_STYLES).map(([k, v]) => [k, v.name]), it.style, (v) => {
      const d = TEXT_STYLES[v]; it.style = v; it.font = d.font; it.color = d.color; it.size = d.size;
    }));
    const fw = el("div", "ed-field"), fr = el("div", "chips");
    fw.append(el("span", "ed-lbl2", "גופן"), fr);
    for (const [k, f] of Object.entries(FONTS)) {
      const b = el("button", "", f.name);
      b.style.fontFamily = `"${f.family}", system-ui`; b.style.fontWeight = f.weight; if (k === "karantina") b.style.fontSize = "19px";
      b.setAttribute("aria-pressed", String(it.font === k));
      b.onclick = () => { const bf = E.snap(); it.font = k; E.changed(bf); E.sheet(); };
      fr.append(b);
    }
    out.push(fw);
    out.push(E.swatches(it.style === "box" ? "צבע התיבה" : it.style === "mark" ? "צבע המרקר" : "צבע", TEXT_COLORS, String(it.color), (c) => { it.color = c; }));
    const spot = Object.keys(TEXT_SPOTS).find((k) => Math.abs(TEXT_SPOTS[k].x - it.x) < 0.01 && Math.abs(TEXT_SPOTS[k].y - it.y) < 0.01) ?? null;
    out.push(
      slider("גודל", 0.025, 0.3, 0.005, it.size, (v) => { it.size = v; }, ["קטן", "גדול"]),
      chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"], [Math.max(500, S.dur - it.t), "עד הסוף"]],
        it.dur, (v) => { it.dur = v; }),
      chips("כניסה", Object.entries(TEXT_ANIMS), it.anim, (v) => {
        it.anim = v; if (v === "slide" && !it.dir) it.dir = "right";
        if (!S.playing) E.seek(Math.min(shownAt(it), it.t + it.dur), true); // show it whole (typing takes longer)
      }),
    );
    if (it.anim === "slide") out.push(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
    out.push(
      chips("מיקום", Object.entries(TEXT_SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = TEXT_SPOTS[v].x; it.y = TEXT_SPOTS[v].y; }),
      slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
      chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
      el("p", "ed-tip", "אפשר גם לגרור את הטקסט על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל."),
    );
    return { title: "טקסט", fields: out };
  },
};
