// The editor (editor.js), session 5 of docs/upgrade_plan.md (option A of docs/rec_design.md): the group bar and its
// tray, and the top bar's ⋯ menu. The five groups (אלירן · טקסט · מדיה · אפקטים · סאונד) each open a tray with the add
// buttons of that group (the buttons keep their ids and handlers from the item modules: #ed-add-text is p_text.js, ...).
// Phone: the bar is at the bottom and the tray opens above it; computer: the groups sit beside play, the tray under them.
// Selecting an item closes the tray (sheet.js select). The ⋯ menu holds what is not needed every minute: ✨ ערוך לי (the
// studio), zoom, settings.
import { GROUPS } from "./util.js";
import { html as iconHtml } from "../ui_icons.js";

export function install(E) {
  const { ui } = E;
  const pause = (...a) => E.pause(...a);

  // ---- the group bar and the tray ------------------------------------------------------------------------------
  function tray(g) {
    const open = !!g && ui.tray.dataset.g !== g;
    const grp = open && GROUPS.find((x) => x.g === g);
    ui.tray.hidden = !open;
    if (open) {
      ui.tray.dataset.g = g;
      ui.trayH.dataset.g = g;
      ui.trayH.innerHTML = iconHtml(grp.icon);
      ui.trayH.append(`${grp.name} · נכנס בנקודת הסמן`);
    } else delete ui.tray.dataset.g;
    for (const b of ui.groups.querySelectorAll("button")) b.setAttribute("aria-expanded", String(open && b.dataset.g === g));
  }
  ui.groups.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-g]");
    if (!b || !E.S || E.S.rendering) return;
    if (E.S.sel && ui.tray.dataset.g !== b.dataset.g) E.select(null); // the panel gives way to the tray
    tray(b.dataset.g);
  });
  // a tile's own handler runs first (on the button), then the tray closes
  ui.tray.addEventListener("click", (e) => { if (e.target.closest(".tile")) tray(null); });

  // ---- the ⋯ menu ----------------------------------------------------------------------------------------------
  function menu(open) { ui.menu.hidden = !open; ui.more.setAttribute("aria-expanded", String(open)); }
  ui.more.onclick = (e) => { e.stopPropagation(); menu(ui.menu.hidden); };
  // zoom keeps the menu open (a few taps in a row); the other items close it after their own handler
  ui.menu.addEventListener("click", (e) => { if (e.target.closest("button") && !e.target.closest(".menu-zoom")) menu(false); });
  document.addEventListener("click", (e) => { if (!ui.menu.hidden && !ui.menu.contains(e.target)) menu(false); });
  document.addEventListener("keydown", (e) => { if (e.code === "Escape") { menu(false); if (!E.S?.sel) tray(null); } });
  // "✨ ערוך לי" lives in the studio's card of the take: the editor closes (everything is saved) and the studio opens
  ui.editMe.onclick = async () => {
    if (!E.S || E.S.rendering) return;
    pause();
    await E.close();
    document.getElementById("studio-btn")?.click();
  };

  Object.assign(E, { tray, menu });
}
