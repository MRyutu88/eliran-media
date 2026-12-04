// Editor strip "אפקטים" (docs/rec/editor.md, "Effects"): effects on Eliran for a while. The effects themselves are
// effects.js (one entry each); this file is only their blocks and panel.
import { STRIP } from "./tokens.js";
import { newId } from "./edit.js";
import { EFFECTS, DIRS } from "./effects.js";

export default {
  key: "effects", name: "אפקטים", add: { id: "ed-add-fx", text: "+ אפקט" },
  list: (edit) => edit.effects,
  blocks(E) {
    return E.S.edit.effects.map((e) => ({ id: e.id, t: e.t, w: e.dur, bg: STRIP.effects,
      label: EFFECTS[e.type]?.name + (e.dir && EFFECTS[e.type]?.dirs ? " " + DIRS[e.dir] : "") }));
  },
  onAdd(E) {
    const S = E.S, before = E.snap(), fx = { id: newId(), t: Math.round(S.tv), type: "bounce", dur: EFFECTS.bounce.dur, strength: 1 };
    S.edit.effects.push(fx); E.changed(before); E.select(fx.id);
  },
  panel(E, it) {
    const { chips } = E, fields = [chips("סוג", Object.entries(EFFECTS).map(([k, v]) => [k, v.name]), it.type, (v) => {
      it.type = v; it.dur = EFFECTS[v].dur;
      if (EFFECTS[v].dirs && !it.dir) it.dir = "right";
    })];
    if (EFFECTS[it.type]?.dirs) fields.push(chips("כיוון", Object.entries(DIRS), it.dir, (v) => { it.dir = v; }));
    fields.push(
      chips("משך", [[300, "0.3 ש׳"], [600, "0.6 ש׳"], [900, "0.9 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"]], it.dur, (v) => { it.dur = v; }),
      chips("עוצמה", [[0.5, "עדין"], [1, "רגיל"], [1.5, "חזק"]], it.strength, (v) => { it.strength = v; }),
    );
    return { title: "אפקט", fields };
  },
};
