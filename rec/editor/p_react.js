// The editor (editor.js), reactions (version 33, session 9): "🎉 ריאקשן" in the effects tray puts one at the playhead
// (the last one used, else the first saved one); its panel: what flies (an emoji, or a library picture through the media
// window, p_mediawin.js pickReactImage), the direction, the amount, the size, the length, and the saved reactions
// (reacts.js; "⭐ שמור כריאקשן"). A reaction is an ordinary effect item {type: "react", ...} (edit.js, fx.js drawReaction).
import { EFFECTS, REACT_EMOJI, REACT_DIRS } from "../edit.js";
import { loadReacts, saveReacts, shownReacts, putReact, dropReact, reactItem, lookOf, sameLook } from "../reacts.js";
import { el } from "./util.js";

export function install(E) {
  const { ui, ctx } = E;
  const changed = (...a) => E.changed(...a);
  const pause = (...a) => E.pause(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);
  const chips = (...a) => E.chips(...a);
  const slider = (...a) => E.slider(...a);
  const buttons = (...a) => E.buttons(...a);
  const flash = (...a) => E.flash(...a);

  let last = null; // the look last put or changed in this page (the next "🎉 ריאקשן" starts from it)
  const reactDefault = () => lookOf(last) || lookOf(shownReacts(loadReacts())[0]) || lookOf({ emoji: "😂" });
  // a saved reaction's picture may be a library one that this device has not fetched yet (another device saved it)
  async function ensureImg(img) {
    if (!img || E.S?.bmp.get(img)) return;
    const s0 = E.S;
    try {
      if (img.startsWith("a_") && ctx.assets && !(await ctx.media.get(img))) await ctx.assets.toMedia(img.slice(2));
      if (E.S === s0) { await E.loadMedia([img]); if (E.S === s0) E.dirty(); }
    } catch (e) { console.warn("reaction picture", img, e); }
  }
  ui.addReact.onclick = () => {
    if (!E.S || E.S.rendering) return;
    pause();
    const before = snap(), it = reactItem(reactDefault(), E.S.tv);
    E.S.edit.effects.push(it); changed(before); select(it.id);
    ensureImg(it.img);
  };
  // the look of `look` onto the item (its emoji or its picture)
  function setLook(it, look) {
    const l = lookOf(look); if (!l) return;
    delete it.emoji; delete it.img;
    Object.assign(it, l);
    last = lookOf(it);
    ensureImg(it.img);
  }
  function reactPanel(it, body) {
    const keep = () => { last = lookOf(it); };
    body.append(
      chips("מה עף", REACT_EMOJI.map((e) => [e, e]), it.img ? null : it.emoji, (v) => { it.emoji = v; delete it.img; keep(); }),
      buttons("", [[it.img ? "🖼 תמונה מהמאגר · להחליף" : "🖼 מהמאגר", () => E.pickReactImage(it.id), "", !!it.img]]),
      chips("כיוון", Object.entries(REACT_DIRS), it.dir || "up", (v) => { it.dir = v; keep(); }),
      slider("כמות", 6, 40, 1, it.n || 24, (v) => { it.n = v; keep(); }, ["מעט", "הרבה"], (v) => String(v)),
      chips("גודל", [[0.6, "קטן"], [1, "רגיל"], [1.5, "גדול"], [2.2, "ענק"]], it.size || 1, (v) => { it.size = v; keep(); }),
      chips("משך", [[1000, "1 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"]], it.dur, (v) => { it.dur = v; keep(); }),
    );
    // the saved ones: a tap puts that look on this reaction
    const store = loadReacts(), shown = shownReacts(store);
    body.append(buttons("שמורים", shown.map((p) => [`${p.emoji || "🖼"} ${p.name}`, () => {
      const before = snap(); setLook(it, p); changed(before); sheet();
    }, "", sameLook(p, it)])));
    const mine = shown.find((p) => sameLook(p, it));
    const row = el("div", "ed-field react-save"), inp = el("input", "ed-word");
    inp.id = "react-name"; inp.placeholder = "שם לריאקשן"; inp.maxLength = 30;
    if (mine) inp.value = mine.name;
    const save = el("button", "", "⭐ שמור כריאקשן");
    save.id = "react-save";
    save.onclick = () => {
      const name = inp.value.trim();
      if (!name) { inp.focus(); flash("לתת שם לריאקשן.", true); return; }
      saveReacts(putReact(loadReacts(), name, lookOf(it)));
      ctx.reactsChanged?.(); // to the studio repo, so the PC and the phone share them
      flash(`⭐ "${name}" נשמר בריאקשנים.`);
      sheet();
    };
    row.append(inp, save);
    body.append(row);
    if (mine) {
      body.append(buttons("", [[mine.builtin ? "🗑 להסתיר מהשמורים" : "🗑 למחוק מהשמורים", () => {
        saveReacts(dropReact(loadReacts(), mine.name)); ctx.reactsChanged?.(); sheet();
      }]]));
    }
    ensureImg(it.img);
  }
  // the type chip turned an effect into a reaction / a reaction into another effect
  function toReact(it) { delete it.strength; delete it.dir; setLook(it, reactDefault()); }
  function fromReact(it) { for (const k of ["emoji", "img", "dir", "n", "size"]) delete it[k]; it.strength = 1; }
  // the studio sync brought other saved reactions: repaint an open reaction panel
  function reactsSynced() { if (E.S?.sel && E.S.edit.effects.some((x) => x.id === E.S.sel && x.type === "react")) sheet(); }

  Object.assign(E, { reactPanel, reactDefault, toReact, fromReact, reactsSynced, REACT_DUR: EFFECTS.react.dur });
}
