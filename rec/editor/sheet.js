// The editor (editor.js), the items: find / kindOf / select, the sheet's buttons, sheet() (with the Eliran, effect, image, text and background panels).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { COLORS, EFFECTS, DIRS, LIGHTS, ELI_IDLES } from "../edit.js";
import { bump } from "../seq.js";
import { shownAt, SEG_KEYS, ANIMS, SLIDE_DIRS, SPOTS } from "../layers.js";
import { AMTS, AMBS } from "../fx.js";
import { CATS, gradColor, gradCss } from "../look.js";
import { $, fmtT, el, PANELS, GROUPS } from "./util.js";
import { html as iconHtml } from "../ui_icons.js";

export function install(E) {
  const { ui } = E;
  const O = (...a) => E.O(...a);
  const Q = (...a) => E.Q(...a);
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const close = (...a) => E.close(...a);
  const cutPanel = (...a) => E.cutPanel(...a);
  const cutRange = (...a) => E.cutRange(...a);
  const cutsPanel = (...a) => E.cutsPanel(...a);
  const draw = (...a) => E.draw(...a);
  const drop = (...a) => E.drop(...a);
  const dropPanel = (...a) => E.dropPanel(...a);
  const flash = (...a) => E.flash(...a);
  const holdPanel = (...a) => E.holdPanel(...a);
  const imageField = (...a) => E.imageField(...a);
  const isCustom = (...a) => E.isCustom(...a);
  const joinOf = (...a) => E.joinOf(...a);
  const joinPanel = (...a) => E.joinPanel(...a);
  const markerPanel = (...a) => E.markerPanel(...a);
  const motionFields = (...a) => E.motionFields(...a);
  const musicPanel = (...a) => E.musicPanel(...a);
  const outDur = (...a) => E.outDur(...a);
  const pagePanel = (...a) => E.pagePanel(...a);
  const pendingField = (...a) => E.pendingField(...a);
  const popFields = (...a) => E.popFields(...a);
  const secOf = (...a) => E.secOf(...a);
  const seek = (...a) => E.seek(...a);
  const seekOut = (...a) => E.seekOut(...a);
  const sfxPanel = (...a) => E.sfxPanel(...a);
  const shiftPage = (...a) => E.shiftPage(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const subsPanel = (...a) => E.subsPanel(...a);
  const swatches = (...a) => E.swatches(...a);
  const takePanel = (...a) => E.takePanel(...a);
  const textFields = (...a) => E.textFields(...a);
  const titlesPanel = (...a) => E.titlesPanel(...a);
  const videoField = (...a) => E.videoField(...a);
  const videoOptions = (...a) => E.videoOptions(...a);
  const waitFor = (...a) => E.waitFor(...a);

  // ---- items ---------------------------------------------------------------------------------------------------
  function find(id) {
    const e = E.S.edit;
    if (id === "eliran0") return e.eliran0;
    // the start segment: its fields live on the edit as bg0 (the color) and bg0<field> (layers.js SEG_KEYS)
    if (id === "bg0") return new Proxy({}, {
      get: (_, k) => (k === "id" ? "bg0" : k === "t" || k === "fade" ? 0 : k === "color" ? e.bg0 : SEG_KEYS.includes(k) ? e["bg0" + k] : undefined),
      set: (_, k, v) => {
        if (k === "color") e.bg0 = v;
        else if (SEG_KEYS.includes(k)) { if (v === undefined) delete e["bg0" + k]; else e["bg0" + k] = v; }
        return true;
      },
    });
    if (PANELS.includes(id)) return {}; // the "✂ חיתוך" / "💬 כתוביות" / "🎵 מוזיקה" / "📚 מדיה" panels (no item)
    if (String(id).startsWith("sub:")) return E.S.pages[Number(id.slice(4))] || null; // a page of subtitles
    if (String(id).startsWith("take:")) return secOf(id); // version 21: a take (seq.js section)
    if (String(id).startsWith("hold:")) return (e.holds || []).find((x) => x.id === id.slice(5)) || null;
    return e.eliran.find((x) => x.id === id) || e.effects.find((x) => x.id === id) || e.bg.find((x) => x.id === id)
      || e.media.find((x) => x.id === id) || e.texts.find((x) => x.id === id) || e.cuts.find((x) => x.id === id)
      || e.markers.find((x) => x.id === id) || e.drops.find((x) => x.id === id) || (e.sfx || []).find((x) => x.id === id)
      || (String(id).startsWith("join:") ? e.joins.find((x) => x.id === id.slice(5)) : null) || null;
  }
  const FIXED_KINDS = ["cut", "page", "drop", "join", "take", "hold"];
  const movable = (id) => id !== "eliran0" && id !== "bg0" && !PANELS.includes(id) && !FIXED_KINDS.includes(kindOf(id));
  const kindOf = (id) => (PANELS.includes(id) ? id : String(id).startsWith("sub:") ? "page"
    : id === "eliran0" || E.S.edit.eliran.some((x) => x.id === id) ? "eliran"
    : E.S.edit.effects.some((x) => x.id === id) ? "effects" : E.S.edit.media.some((x) => x.id === id) ? "media"
    : E.S.edit.texts.some((x) => x.id === id) ? "text" : E.S.edit.cuts.some((x) => x.id === id) ? "cut"
    : E.S.edit.markers.some((x) => x.id === id) ? "marker" : E.S.edit.drops.some((x) => x.id === id) ? "drop"
    : E.S.edit.sfx?.some((x) => x.id === id) ? "sfx"
    : String(id).startsWith("join:") ? "join" : String(id).startsWith("take:") ? "take" : String(id).startsWith("hold:") ? "hold" : "bg");
  const onTop = (id) => !!id && (E.S.edit.media.some((x) => x.id === id) || E.S.edit.texts.some((x) => x.id === id));
  function select(id) {
    if (E.S) { E.S.sel = id; if (!id) E.S.wordsView = null; }
    const m = id && (E.S?.edit.media.find((x) => x.id === id) || E.S?.edit.texts.find((x) => x.id === id));
    if (m && !E.S.playing && (E.S.tv < shownAt(m) || E.S.tv > m.t + m.dur - 260)) seek(Math.min(shownAt(m), m.t + m.dur), true);
    if (id && E.S && !E.S.playing) { // a marker / a subtitle page / a cut: the playhead goes there
      const k = kindOf(id), it = find(id);
      if (k === "marker" || k === "sfx") seek(it.t, true);
      else if (k === "page" && it && (E.S.tv < it.from || E.S.tv >= it.show)) seek(it.from + 1, true);
      else if (k === "cut") seek(it.to, true);
      else if (k === "drop") seek(it.on === false ? it.from : it.to, true);
      else if (k === "join") seek(it.t, true);
      else if (k === "take" && it && (E.S.o < it.o0 || E.S.o >= it.o1)) seekOut(it.o0, true);
      else if (k === "hold" && it) { const p = Q().pieces.find((x) => x.hold === it); if (p && (E.S.o < p.o0 || E.S.o >= p.o1)) seekOut(p.o0, true); }
    }
    if (E.S && id !== "cuts") E.S.cutA = null;
    ui.sheet.hidden = !id;
    if (id) E.tray?.(null); // session 5: the group tray gives way to the panel
    if (id) sheet();
    draw();
  }
  ui.shOk.onclick = () => select(null);
  ui.shDel.onclick = () => {
    const id = E.S.sel; if (!id || id === "eliran0" || id === "bg0") return;
    const before = snap();
    if (kindOf(id) === "take") { // the take out of the video: a cut over it ("✂" on the ruler puts it back)
      const sec = find(id);
      if (!sec || outDur() - (sec.o1 - sec.o0) < 500) { flash("אי אפשר להוציא את הטייק האחרון.", true); return; }
      cutRange(sec.from, Math.min(sec.to, E.S.dur)); E.S.sel = null; changed(before); select(null); return;
    }
    if (kindOf(id) === "hold") { E.S.edit.holds = E.S.edit.holds.filter((x) => "hold:" + x.id !== id); E.S.sel = null; changed(before); select(null); return; }
    if (kindOf(id) === "page") { // the page's words go
      const refs = new Set(find(id)?.words.map((w) => w.ref));
      E.S.edit.subs.words = E.S.edit.subs.words.filter((w) => !refs.has(w));
      if (!E.S.edit.subs.words.length) E.S.edit.subs = null;
    }
    for (const list of [E.S.edit.eliran, E.S.edit.effects, E.S.edit.bg, E.S.edit.media, E.S.edit.texts, E.S.edit.markers, E.S.edit.sfx || []]) { const i = list.findIndex((x) => x.id === id); if (i >= 0) list.splice(i, 1); }
    E.S.sel = null; changed(before); select(null);
  };
  ui.shHere.onclick = () => {
    const it = find(E.S.sel); if (!it || E.S.sel === "eliran0" || E.S.sel === "bg0") return;
    const before = snap();
    if (kindOf(E.S.sel) === "page") shiftPage(it, Math.round(E.S.tv) - it.from); else it.t = Math.round(E.S.tv);
    changed(before); sheet();
  };

  // session 5: the panel header's group (colour) and icon per kind of item
  const KIND_GROUP = { take: "takes", hold: "eliran", cuts: "takes", cut: "takes", drop: "takes", join: "takes", eliran: "eliran",
    text: "text", titles: "text", subs: "text", words: "text", page: "text", bg: "media", media: "media", library: "media", effects: "fx",
    sfx: "sound", music: "sound", marker: "sound" };
  const KIND_ICON = { take: "film", hold: "hold", cuts: "cut", cut: "cut", drop: "retake", join: "hold", titles: "star", subs: "subs", words: "subs",
    page: "subs", library: "folder", sfx: "speaker", marker: "pin" };
  // session 6: "⭐ שמור למאגר" on a picture or a video of the edit (the media window, editor/p_mediawin.js)
  function starRow(mid) {
    const wrap = el("div", "ed-field"), row = el("div", "chips"), b = el("button", "", String(mid).startsWith("a_") ? "⭐ מהמאגר" : "⭐ שמור למאגר");
    b.className = "ed-star";
    b.disabled = String(mid).startsWith("a_");
    b.onclick = () => E.starMedia(mid);
    row.append(b);
    wrap.append(el("span", "ed-lbl2", "המאגר"), row);
    return wrap;
  }
  function sheet() {
    bump(E.S.edit);
    E.S.wordsView = null; // the transcript editor's lane (p_words.js) sets it again when it is the panel
    const id = E.S.sel, it = find(id);
    if (!it) { select(null); return; }
    const kind = kindOf(id), body = ui.shBody, fixed = id === "eliran0" || id === "bg0";
    body.replaceChildren();
    const g = KIND_GROUP[kind] || "takes";
    ui.shIcon.dataset.g = g;
    ui.shIcon.innerHTML = iconHtml(KIND_ICON[kind] || GROUPS.find((x) => x.g === g)?.icon || "film");
    ui.shDel.hidden = ui.shHere.hidden = fixed || ["cut", "drop", "join", "take", "hold"].includes(kind) || PANELS.includes(kind);
    if (kind === "take" || kind === "hold") ui.shDel.hidden = false;
    const at = fixed ? "בפתיחה" : kind === "take" ? fmtT(it.o0) : kind === "hold" ? fmtT(Q().pieces.find((x) => x.hold === it)?.o0 ?? 0) : fmtT(O(it.t ?? it.from ?? 0)); // output time
    if (kind === "take") { ui.shTitle.textContent = `טייק ${it.n} · ${at}`; takePanel(it, body); return; }
    if (kind === "hold") { ui.shTitle.textContent = `אלירן מחכה · ${at}`; holdPanel(it, body); return; }
    if (kind === "cuts") { ui.shTitle.textContent = "חיתוך ההקלטה"; cutsPanel(body); return; }
    if (kind === "cut") { ui.shTitle.textContent = `קטע שנמחק · ${at}`; cutPanel(it, body); return; }
    if (kind === "drop") { ui.shTitle.textContent = `${it.on === false ? "טייק שהוחזר" : "טייק שהוסר"} · ${at}`; dropPanel(it, body); return; }
    if (kind === "join") { ui.shTitle.textContent = `השהיה · ${at}`; joinPanel(joinOf(it), body); return; }
    // session 8: "⧉ שכפל" / "⎘ העתק" / "📋 הדבק כאן" at the end of an item's panel (cmd.js: copy, paste, duplicate)
    const copyRow = () => (E.copyable(id) ? [buttons("", [["⧉ שכפל", () => E.dupItem()], ["⎘ העתק", () => E.copyItem()],
      E.clip && ["📋 הדבק כאן", () => E.pasteItem()]])] : []);
    if (kind === "marker") { ui.shTitle.textContent = `סמן · ${at}`; markerPanel(it, body); body.append(...copyRow()); return; }
    if (kind === "subs") { ui.shTitle.textContent = "כתוביות"; subsPanel(body); return; }
    if (kind === "words") { ui.shTitle.textContent = "עורך תמלול"; E.wordsPanel(body); return; } // session 8
    if (kind === "music") { ui.shTitle.textContent = "מוזיקה"; musicPanel(body); return; }
    if (kind === "library") { ui.shTitle.textContent = "מדיה"; E.mediaWindow(body); return; } // session 6: the media window
    if (kind === "titles") { ui.shTitle.textContent = "כותרות מוכנות"; titlesPanel(body); return; }
    if (kind === "sfx") { ui.shTitle.textContent = `אפקט סאונד · ${at}`; sfxPanel(it, body); body.append(...copyRow()); return; }
    if (kind === "page") { ui.shTitle.textContent = `כתוביות · ${at}`; pagePanel(it, body); return; }
    if (kind === "media" && it.approved === false) body.append(...pendingField(it.vid || it.img));
    if (kind === "bg" && it.approved === false) body.append(...pendingField(it.vid || it.img));
    if (kind === "eliran") { // version 33: Eliran's place, size, tilt, light and motion (docs/phone_recording.md)
      ui.shTitle.textContent = `${id === "eliran0" ? "אלירן בפתיחה" : "אלירן · מפתח"} · ${at}`;
      const pct = (v) => `${Math.round(v * 100)}%`;
      body.append(
        chips("מסגרת", [["body", "גוף"], ["close", "קרוב"], ["free", "חופשי"]], isCustom(it) ? "free" : it.shot, (v) => {
          if (v === "free") return;
          Object.assign(it, { shot: v, x: 0, y: 0, size: 1, rot: 0 });
        }),
        el("p", "ed-tip", "גוררים את אלירן על המסך כדי להזיז. הפינות = גודל, העיגול = סיבוב. בשתי אצבעות: גודל וסיבוב."),
        slider("גודל", 0.5, 3, 0.05, it.size ?? 1, (v) => { it.size = v; }, ["קטן", "גדול"], pct),
        slider("סיבוב", -45, 45, 1, it.rot || 0, (v) => { it.rot = v; }, ["ימינה", "שמאלה"], (v) => `${v}°`),
        slider("הזזה לצדדים", -0.5, 0.5, 0.01, it.x || 0, (v) => { it.x = v; }, ["שמאלה", "ימינה"]),
        slider("גובה", -0.5, 0.5, 0.01, it.y || 0, (v) => { it.y = v; }, ["למטה", "למעלה"]),
        chips("תאורה", Object.entries(LIGHTS), it.light || "normal", (v) => { it.light = v; }),
        chips("תנועה", Object.entries(ELI_IDLES), it.idle || "none", (v) => { it.idle = v; }),
      );
      if (it.idle && it.idle !== "none") body.append(chips("חוזק התנועה", AMTS, it.idleAmt || 1, (v) => { it.idleAmt = v; }));
      if (!fixed) {
        body.append(chips("מעבר מהמפתח הקודם", [["smooth", "רך"], ["linear", "חד"], ["jump", "קפיצה"]], it.move ? it.ease || "smooth" : "jump", (v) => {
          if (v === "jump") { it.move = 0; return; }
          it.ease = v; if (!it.move) it.move = 600;
        }));
        if (it.move) body.append(chips("משך המעבר", [[300, "0.3 ש׳"], [600, "0.6 ש׳"], [1000, "1 ש׳"], [2000, "2 ש׳"], [4000, "4 ש׳"]], it.move, (v) => { it.move = v; }));
      }
    } else if (kind === "effects") {
      ui.shTitle.textContent = `${it.type === "react" ? "ריאקשן" : "אפקט"} · ${at}`;
      body.append(chips("סוג", Object.entries(EFFECTS).map(([k, v]) => [k, v.name]), it.type, (v) => {
        if (v === it.type) return;
        if (v === "react") E.toReact(it); else if (it.type === "react") E.fromReact(it); // version 33 (editor/p_react.js)
        it.type = v; it.dur = EFFECTS[v].dur;
        if ((v === "enter" || v === "exit") && !it.dir) it.dir = "right";
      }));
      if (it.type === "react") E.reactPanel(it, body);
      else {
        if (it.type === "enter" || it.type === "exit") body.append(chips("כיוון", Object.entries(DIRS), it.dir, (v) => { it.dir = v; }));
        body.append(
          chips("משך", [[300, "0.3 ש׳"], [600, "0.6 ש׳"], [900, "0.9 ש׳"], [1500, "1.5 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"]], it.dur, (v) => { it.dur = v; }),
          chips("עוצמה", [[0.5, "עדין"], [1, "רגיל"], [1.5, "חזק"]], it.strength, (v) => { it.strength = v; }),
        );
      }
    } else if (kind === "media") {
      ui.shTitle.textContent = `${it.vid ? "וידאו קופץ" : "תמונה"} · ${at}`;
      const spot = Object.keys(SPOTS).find((k) => Math.abs(SPOTS[k].x - it.x) < 0.01 && Math.abs(SPOTS[k].y - it.y) < 0.01) ?? null;
      if (it.vid) body.append(...popFields(it), starRow(it.vid));
      else body.append(
        imageField(it, false),
        starRow(it.img),
        chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"]], it.dur, (v) => { it.dur = v; }),
      );
      body.append(
        chips("כניסה", Object.entries(ANIMS), it.anim, (v) => { it.anim = v; if (v === "slide" && !it.dir) it.dir = "right"; }),
      );
      if (it.anim === "slide" || it.out === "slide") body.append(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
      body.append(
        chips("מיקום", Object.entries(SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = SPOTS[v].x; it.y = SPOTS[v].y; }),
        slider("גודל", 0.1, 1.2, 0.01, it.w, (v) => { it.w = v; }, ["קטן", "גדול"]),
        slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
        chips("סגנון", [["plain", "רגיל"], ["sticker", "סטיקר"]], it.style, (v) => { it.style = v; }),
        chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
        motionFields(it, false),
        el("p", "ed-tip", `אפשר גם לגרור את ${it.vid ? "הווידאו" : "התמונה"} על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל.`),
        waitFor(it),
      );
    } else if (kind === "text") {
      ui.shTitle.textContent = `טקסט · ${at}`;
      body.append(...textFields(it), waitFor(it));
    } else {
      ui.shTitle.textContent = `רקע · ${at}`;
      body.append(videoField(it));
      if (it.vid) body.append(...videoOptions(it));
      else body.append(imageField(it, true));
      if (it.img || it.vid) body.append(starRow(it.img || it.vid));
      if (it.img && !it.vid) body.append(
        chips("התאמה", [["cover", "ממלאת את המסך"], ["contain", "כולה, צבע מסביב"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }),
        chips("תנועה", [[false, "סטטית"], [true, "זום איטי"]], !!it.kb, (v) => { it.kb = v; }),
      );
      // the category gradients (version 20, the post look), light and night, then the plain colors
      for (const [label, night] of [[it.img || it.vid ? "מסביב: צבעי קטגוריה" : "צבעי קטגוריה", false], ["לילה", true]]) {
        const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
        wrap.append(el("span", "ed-lbl2", label), row);
        for (const [k, c] of Object.entries(CATS)) {
          const grad = k + (night ? "/night" : ""), b = el("button", "sw sw-grad");
          b.style.background = gradCss(grad);
          b.title = b.ariaLabel = c.name + (night ? " · לילה" : "");
          b.setAttribute("aria-pressed", String(it.grad === grad));
          b.onclick = () => { const before = snap(); it.grad = grad; it.color = gradColor(grad); changed(before); sheet(); };
          row.append(b);
        }
        body.append(wrap);
      }
      const wrap = el("div", "ed-field"), row = el("div", "ed-swatches");
      wrap.append(el("span", "ed-lbl2", "צבע אחד"), row);
      for (const c of COLORS) {
        const b = el("button", "sw");
        b.style.background = c.color;
        b.title = b.ariaLabel = c.name;
        b.setAttribute("aria-pressed", String(!it.grad && c.color.toLowerCase() === it.color.toLowerCase()));
        b.onclick = () => { const before = snap(); it.grad = undefined; it.color = c.color; changed(before); sheet(); };
        row.append(b);
      }
      body.append(wrap);
      // version 22: the live background (fx.js), for this segment until the next change
      body.append(chips("רקע חי", Object.entries(AMBS), it.amb || "none", (v) => { if (v === "none") { it.amb = undefined; it.ambAmt = undefined; } else it.amb = v; }));
      if (it.amb) body.append(chips("עוצמה", AMTS, it.ambAmt || 1, (v) => { it.ambAmt = v === 1 ? undefined : v; }));
      if (!fixed) body.append(chips("מעבר", [[0, "חיתוך"], [300, "0.3 ש׳"], [1000, "1 ש׳"]], it.fade, (v) => { it.fade = v; }));
    }
    body.append(...copyRow());
  }

  Object.assign(E, { find, FIXED_KINDS, movable, kindOf, onTop, select, sheet });
}
