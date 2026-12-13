// The editor (editor.js), commands from the computer: keys, wheel, dropped files (desk.js, version 18).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { VOL } from "../layers.js";
import { newId } from "../edit.js";
import { $, PANELS } from "./util.js";

export function install(E) {
  const { FIXED_KINDS, ui } = E;
  const Q = (...a) => E.Q(...a);
  const addCut = (...a) => E.addCut(...a);
  const addImagePop = (...a) => E.addImagePop(...a);
  const addMedia = (...a) => E.addMedia(...a);
  const addPop = (...a) => E.addPop(...a);
  const addSegment = (...a) => E.addSegment(...a);
  const addVideo = (...a) => E.addVideo(...a);
  const draw = (...a) => E.draw(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const kindOf = (...a) => E.kindOf(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const place = (...a) => E.place(...a);
  const play = (...a) => E.play(...a);
  const seekOut = (...a) => E.seekOut(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const useAudio = (...a) => E.useAudio(...a);

  // ---- from the computer: keys, wheel, dropped files (desk.js, version 18) ------------------------------------------
  function jump(o) {
    const was = E.S.playing;
    pause();
    seekOut(o, true);
    if (was && o < outDur()) play();
    place();
  }
  const isVideo = (f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  async function drop(files, zone, at) {
    const s0 = E.S;
    if (!E.S) return;
    pause();
    let backgrounds = 0, skipped = 0;
    for (const f of files) {
      if (E.S !== s0) return;
      const image = f.type.startsWith("image/"), video = !image && isVideo(f), audio = !image && !video && f.type.startsWith("audio/");
      if (audio) { await useAudio(f); continue; }
      if (!image && !video) { skipped++; continue; }
      if (zone === "bg" && backgrounds++) { skipped++; continue; } // one background at a time
      const got = image ? await addMedia(f) : await addVideo(f);
      if (!got || E.S !== s0) continue;
      const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500)));
      if (zone === "bg") addSegment(image ? { img: got.id, fit: "cover" } : { vid: got.id, vfrom: 0, layout: "full", vol: VOL });
      else if (image) addImagePop(got, t, at || {});
      else addPop(got.id, got.src, at || {});
    }
    if (skipped) flash(zone === "bg" ? "נכנס רק קובץ אחד כרקע. את השאר אפשר לגרור על Eliran (קופץ)." : "חלק מהקבצים לא נתמכים (תמונה, וידאו או קול).", true);
  }
  // ---- copy / paste / duplicate (session 8): Ctrl+C, Ctrl+V, Ctrl+D on a computer; "⧉ שכפל" / "📋 הדבק כאן" in the item's panel
  // An item = a block of a strip (an Eliran key, an effect, a background change, a picture / pop-up video, a text, a marker, a
  // sound effect). The copy is kept in E.clip (inside the page: it also works between two takes of the editor, and no
  // permission prompt on the phone); a paste is a new item (new id) at the playhead, selected, one undo step.
  const LISTS = { eliran: "eliran", effects: "effects", bg: "bg", media: "media", text: "texts", marker: "markers", sfx: "sfx" };
  const copyable = (id) => !!E.S && !!id && id !== "eliran0" && id !== "bg0" && !PANELS.includes(id) && !!LISTS[kindOf(id)] && !!find(id);
  const NAMES = { eliran: "מפתח אלירן", effects: "אפקט", bg: "שינוי רקע", media: "תמונה", text: "טקסט", marker: "סמן", sfx: "אפקט סאונד" };
  function copyItem(id = E.S?.sel) {
    if (!copyable(id)) return false;
    const kind = kindOf(id);
    E.clip = { kind, item: structuredClone(find(id)) };
    try { navigator.clipboard?.writeText?.("")?.catch?.(() => {}); } catch { /* the page's own copy is what Ctrl+V uses */ }
    flash(`⧉ ${NAMES[kind]} הועתק. לשים את הסמן במקום אחר ולהדביק (Ctrl+V או 📋 הדבק כאן).`);
    return true;
  }
  // the pasted item at take time `at` (default: the playhead); a new id, never a pending suggestion
  function pasteItem(at = Math.round(E.S?.tv ?? 0)) {
    if (!E.S || E.S.rendering || !E.clip) return null;
    pause();
    const { kind, item } = E.clip, key = LISTS[kind], it = structuredClone(item), before = E.snap();
    it.id = newId();
    delete it.approved;
    it.t = Math.round(Math.min(Math.max(0, at), Math.max(0, E.S.dur - (it.dur ? 500 : 0))));
    (E.S.edit[key] ||= []).push(it);
    E.changed(before);
    select(it.id);
    return it.id;
  }
  // a copy of the selected item: at the playhead; when the playhead is on the item itself, right after it
  function dupItem(id = E.S?.sel) {
    if (!copyable(id)) return null;
    const it = find(id), keep = E.clip;
    E.clip = { kind: kindOf(id), item: structuredClone(it) };
    const now = Math.round(E.S.tv), at = Math.abs(now - it.t) > 50 ? now : it.t + (it.dur || 400);
    const got = pasteItem(at);
    E.clip = keep;
    if (got) flash(`⧉ ${NAMES[kindOf(got)]} שוכפל.`);
    return got;
  }
  const cmd = {
    copy: () => copyItem(),
    pasteItem: () => pasteItem(),
    dup: () => dupItem(),
    hasClip: () => !!E.clip && !!E.S,
    transcriptArrived() { if (E.S && (E.S.sel === "subs" || E.S.sel === "words")) { E.S.txAsked = false; sheet(); } },
    txPaint: () => E.txPaint?.(), // rec 39: the studio's upload / sync moved the transcript meter (p_subs.js)
    toggle: () => ui.play.onclick(),
    jump: (o) => E.S && jump(o),
    nudge: (ms) => E.S && jump(Math.max(0, E.S.o + ms)),
    scroll(px) { if (E.S) { pause(); seekOut(E.S.o + px / E.S.k); place(); } },
    zoom(f) { if (E.S) { E.S.k = Math.min(0.3, Math.max(0.006, E.S.k * f)); draw(); } },
    undo: () => ui.undo.onclick(),
    redo: () => ui.redo.onclick(), // session 5
    // E.S marks where a cut starts, E.S again removes from there to the playhead
    cut() {
      if (!E.S) return;
      if (E.S.cutA != null) { pause(); addCut(E.S.cutA, E.S.tv); return; }
      select("cuts");
      E.S.cutA = Math.round(E.S.tv);
      draw(); sheet();
      flash("⟦ ההתחלה סומנה. לעבור לסוף הקטע וללחוץ שוב על ✂ חתוך כאן (או S). Esc = ביטול.");
    },
    del() {
      if (!E.S) return;
      if (E.S.cutA != null) { pause(); addCut(E.S.cutA, E.S.tv); return; }
      if (E.S.sel && E.S.sel !== "eliran0" && E.S.sel !== "bg0" && !PANELS.includes(E.S.sel) && (!FIXED_KINDS.includes(kindOf(E.S.sel)) || ["take", "hold"].includes(kindOf(E.S.sel)))) ui.shDel.onclick();
    },
    escape() {
      if (!E.S) return;
      if (E.S.cutA != null) { E.S.cutA = null; draw(); sheet(); } else if (E.S.sel) select(null);
    },
    drop,
    paste: (files, text) => E.paste(files, text), // session 6 (desk.js Ctrl+V): the media window
  };

  // version 21: after "🎙 הקלט מחדש" the page reopens the take on its new version
  // the take that starts at take time t (within 1 ms: the edit keeps whole ms)
  const selectTake = (t) => { const sec = E.S && Q().byTake.find((x) => Math.abs(x.from - t) <= 1); if (sec) select("take:" + sec.from); };
  const jumpTo = (o) => { if (E.S) { pause(); seekOut(o, true); place(); } }; // the playhead to output time o (tests)
  // the title presets changed on another device (studio sync): the open panel shows them
  const titlesSynced = () => { if (E.S?.sel === "titles") sheet(); };
  // the shared gradients changed (studio sync): the open sheet and the frame draw them
  const gradsSynced = () => { if (E.S) { sheet(); draw(); } };
  Object.assign(E, { jump, isVideo, drop, cmd, selectTake, jumpTo, titlesSynced, gradsSynced, copyable, copyItem, pasteItem, dupItem });
}
