// The editor (editor.js), ready-made titles (version 23, titles.js).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { TEXT_ANIMS } from "../layers.js";
import { FONTS } from "../text.js";
import { DEFAULT_CAT, videoCat } from "../look.js";
import { loadSounds, soundName } from "../sfx.js";
import { loadTitles, saveTitles, shownTitles, hiddenBuiltins, describe, applyTitle, captureTitle, putTitle, dropTitle, restoreBuiltins } from "../titles.js";
import { $, el } from "./util.js";

export function install(E) {
  const { ctx, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const open = (...a) => E.open(...a);
  const pause = (...a) => E.pause(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const snap = (...a) => E.snap(...a);

  // "⭐ כותרות": the presets (titles.js); a tap puts one at the playhead and opens its text with the words selected.
  ui.addTitle.onclick = () => { if (!E.S || E.S.rendering) return; pause(); select("titles"); ctx.refreshTitles?.(); };
  function addTitle(p) {
    if (!E.S || E.S.rendering) return;
    pause();
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500))), before = snap();
    const id = applyTitle(E.S.edit, p, t, Math.max(500, E.S.dur - t), videoCat(E.S.edit) || DEFAULT_CAT);
    const missing = p.sfx.filter((x) => x.snd.startsWith("media:") && !loadSounds().some((y) => y.id === x.snd)).length;
    changed(before); select(id);
    if (missing) flash("סאונד אחד או יותר של הכותרת לא נמצא בטלפון הזה.", true);
    const ta = ui.shBody.querySelector("textarea");
    if (ta) { ta.focus(); ta.select(); }
  }
  function titlesPanel(body) {
    const store = loadTitles(), list = shownTitles(store), mine = loadSounds();
    body.append(el("p", "ed-tip", "טקסט, אפקטים וסאונד בלחיצה אחת, בנקודת הסמן. אחר כך משנים הכל כמו בכל טקסט, ושומרים מהטקסט עצמו: \"⭐ שמור ככותרת מוכנה\"."));
    const grid = el("div", "ed-titles");
    for (const p of list) {
      const b = el("button", "ed-tpl"), name = el("b", "", `${p.icon || "⭐"} ${p.name}`), f = FONTS[p.text.font];
      if (f) { name.style.fontFamily = `"${f.family}", system-ui`; name.style.fontWeight = f.weight; }
      b.append(name, el("small", "", describe(p, TEXT_ANIMS, (x) => soundName(x, mine))));
      b.onclick = () => addTitle(p);
      grid.append(b);
    }
    if (!list.length) grid.append(el("p", "ed-tip", "אין כותרות מוכנות."));
    body.append(grid);
    const d = el("details", "ed-more");
    d.open = !!E.S.titlesOpen;
    d.ontoggle = () => { E.S.titlesOpen = d.open; };
    d.append(el("summary", "", "✎ ניהול"));
    for (const p of list) d.append(buttons(`${p.icon || "⭐"} ${p.name}${p.changed ? " · שונתה" : ""}`, [["🗑 מחק", () => {
      if (!confirm(`למחוק את הכותרת המוכנה "${p.name}"?`)) return;
      const st = loadTitles(); dropTitle(st, p.name); storeTitles(st); sheet();
    }, "danger"]]));
    if (hiddenBuiltins(store)) d.append(buttons("", [["↺ להחזיר את הכותרות המקוריות", () => {
      const st = loadTitles(); restoreBuiltins(st); storeTitles(st); sheet();
    }]]));
    body.append(d);
  }
  function storeTitles(st) {
    if (!saveTitles(st)) { flash("לא הצלחתי לשמור את הכותרות בדפדפן.", true); return false; }
    ctx.titlesChanged?.(); // to the studio repo, so the PC and the phone share them
    return true;
  }
  function saveTitleFrom(it) {
    const store = loadTitles(), shown = shownTitles(store);
    const n = prompt("שם לכותרת המוכנה:", String(it.text || "").split("\n")[0].trim().slice(0, 30) || "כותרת")?.trim().slice(0, 30);
    if (!n) return;
    const old = shown.find((p) => p.name === n);
    if (old && !confirm(`יש כבר כותרת בשם "${n}". להחליף אותה?`)) return;
    const p = captureTitle(E.S.edit, it, n, old?.icon || "⭐");
    if (!p) { flash("לא הצלחתי לשמור את הכותרת.", true); return; }
    putTitle(store, p);
    if (storeTitles(store)) flash(`⭐ "${n}" נשמרה${p.fx.length ? `, עם ${p.fx.length} אפקטים` : ""}${p.sfx.length ? ` ו-${p.sfx.length} סאונדים` : ""}. מוצאים אותה ב-⭐ כותרות.`);
  }

  Object.assign(E, { addTitle, titlesPanel, storeTitles, saveTitleFrom });
}
