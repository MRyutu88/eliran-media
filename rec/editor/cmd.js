// The editor (editor.js), commands from the computer: keys, wheel, dropped files (desk.js, version 18).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { VOL } from "../layers.js";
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
  const cmd = {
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
      if (E.S.sel && E.S.sel !== "cam0" && E.S.sel !== "bg0" && !PANELS.includes(E.S.sel) && (!FIXED_KINDS.includes(kindOf(E.S.sel)) || ["take", "hold"].includes(kindOf(E.S.sel)))) ui.shDel.onclick();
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
  Object.assign(E, { jump, isVideo, drop, cmd, selectTake, jumpTo, titlesSynced });
}
