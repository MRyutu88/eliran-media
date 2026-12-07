// "⚙ הגדרות" → "🎨 גרדיאנטים" (session 7 of docs/upgrade_plan.md, design/rec/p6_gradients.html): the list of gradients (the
// seven categories' and the user's own), one tap to edit: name, three colors (dark, middle, light) with a live preview,
// save / delete (own) / back to the default (a category's). The list is grads.js, shared through the studio repo and
// copied to the Newsroom; look.js CATS is what the editor and the render draw.
import { CATS, BASE_CATS, applyGradients, lightCss, forgetGrad } from "./look.js";
import { loadGrads, saveGrads, putGrad, dropGrad, newGradId } from "./grads.js";

const LABELS = ["כהה (למטה)", "אמצעי", "בהיר (למעלה)"];
const strip = (g) => `linear-gradient(90deg, ${g[2]}, ${g[1]}, ${g[0]})`;

// ctx: {mk(tag, cls, text), onChange() (a saved change: sync + repaint the editor), refresh() (ask the studio for news),
//       rebuild() (paint the whole settings list again)}
export function buildGradients(list, ctx) {
  const { mk } = ctx;
  let editing = null; // {id, name, g, isNew}
  ctx.refresh?.();
  const commit = (fn) => {
    const store = loadGrads();
    fn(store);
    for (const d of store.deleted) if (Date.now() - d.at < 2000) forgetGrad(d.id);
    saveGrads(store);
    applyGradients(loadGrads());
    ctx.onChange?.();
  };
  const note = (t) => mk("p", "set-note", t);

  function paintList() {
    list.replaceChildren();
    const top = mk("section"), head = mk("div", "set-top"), add = mk("button", "set-sw", "＋ חדש");
    head.append(mk("b", "", "🎨 גרדיאנטים"), add);
    add.onclick = () => { const b = CATS.videos.g; editing = { id: newGradId(), name: "", g: [...b], isNew: true }; paintEdit(); };
    top.append(head, note("אותם גרדיאנטים בטלפון, במחשב ובפוסטים של חדר החדשות. של הקטגוריות אפשר לשנות צבעים, ואפשר להוסיף משלך."));
    list.append(top);
    const sec = mk("section");
    for (const [id, c] of Object.entries(CATS)) {
      const row = mk("button", "grad-row"), sw = mk("i"), t = mk("span", "grad-name", c.name);
      sw.style.background = strip(c.g);
      const tag = mk("span", "grad-tag", c.own ? "שלי" : c.changed ? "שונה" : "ברירת מחדל");
      row.append(sw, t, tag);
      row.onclick = () => { editing = { id, name: c.name, g: [...c.g], isNew: false }; paintEdit(); };
      sec.append(row);
    }
    list.append(sec);
  }

  function paintEdit() {
    list.replaceChildren();
    const e = editing, base = BASE_CATS[e.id], own = !base;
    const sec = mk("section"), head = mk("div", "set-top"), back = mk("button", "set-sw", "→ חזרה");
    head.append(mk("b", "", e.isNew ? "גרדיאנט חדש" : e.name), back);
    back.onclick = () => { editing = null; paintList(); };
    const body = mk("div", "grad-edit"), prev = mk("i", "grad-prev"), form = mk("div", "grad-form");
    const paintPrev = () => { prev.style.background = lightCss(e.g); };
    if (own) {
      const inp = mk("input"); inp.type = "text"; inp.maxLength = 30; inp.placeholder = "שם הגרדיאנט"; inp.value = e.name;
      inp.setAttribute("aria-label", "שם");
      inp.oninput = () => { e.name = inp.value; };
      form.append(inp);
    }
    e.g.forEach((col, i) => {
      const row = mk("label", "set-row"), inp = mk("input");
      inp.type = "color"; inp.value = col; inp.setAttribute("aria-label", LABELS[i]);
      inp.oninput = () => { e.g[i] = inp.value.toUpperCase(); paintPrev(); };
      row.append(mk("span", "", LABELS[i]), inp);
      form.append(row);
    });
    body.append(prev, form);
    paintPrev();
    const acts = mk("div", "chips"), save = mk("button", "", "שמור");
    save.onclick = () => {
      const name = (e.name || "").trim();
      if (own && !name) { inp0()?.focus(); return; }
      const same = base && e.g.every((c, i) => c.toUpperCase() === base.g[i].toUpperCase());
      commit((store) => (same ? dropGrad(store, e.id) : putGrad(store, { id: e.id, name, g: e.g })));
      editing = null; paintList();
    };
    const inp0 = () => form.querySelector('input[type="text"]');
    acts.append(save);
    if (!e.isNew && own) {
      const del = mk("button", "", "🗑 מחק");
      del.onclick = () => {
        if (!confirm(`למחוק את "${e.name}"? פרויקטים שכבר משתמשים בו שומרים עותק של הצבעים.`)) return;
        commit((store) => dropGrad(store, e.id));
        editing = null; paintList();
      };
      acts.append(del);
    }
    if (base && CATS[e.id]?.changed) {
      const reset = mk("button", "", "↺ לברירת מחדל");
      reset.onclick = () => { commit((store) => dropGrad(store, e.id)); editing = null; paintList(); };
      acts.append(reset);
    }
    sec.append(head, body, acts);
    list.append(sec);
  }
  paintList();
}
