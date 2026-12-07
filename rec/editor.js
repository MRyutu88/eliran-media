// The editor on a take (docs/phone_recording.md, "Editor"): Eliran on top, seven strips below (מצלמה / אפקטים / רקע / תמונות /
// טקסט since version 10, כתוביות / סמנים since version 13)
// like CapCut (the layout the user picked, 25.11). Time runs right to left (Hebrew), the playhead stays in the middle
// and the strips move under it: drag to scrub, tap a block to edit it below the strips, drag a selected block to move
// it. The edit (edit.js) is saved with the take on every change; "רנדר" makes the video offline (render.js).
// Since version 13 the timeline is the output: cut parts of the take (edit.cuts, "✂ חיתוך") are left out and the strips
// close over them (a ✂ mark on the ruler, tap = put it back); every time shown is output time, the edit keeps take time
// (O() / T() convert). Playback plays the output (the cut sound, cuts.js). Clips Claude suggested (approved: false)
// show "⏳" until the user approves or rejects them; the render leaves them out.
// Since version 16: "🎵 מוזיקה" (a track under the whole video, ducked while he talks, music.js; its own strip), pop-up
// videos (a media item with vid, in the "תמונות" strip) and "📚 מדיה" (search the studio's clips, add one as the
// background or as a pop-up).
// Text in Hebrew; values from the take are set with textContent.
// Since version 29 (session 5 of docs/upgrade_plan.md) the layout is option A of docs/rec_design.md: a top bar (✕, ↶ ↷,
// ⋯, רנדר), the transport row (play, time, "חתוך כאן"), the strips in five groups with an icon gutter, and the group
// bar (editor/groups.js) whose tray holds the add buttons.
// Since version 28 the code is in editor/*.js, one module per part of the editor, each install(E) on one shared
// context E; this file builds E, installs them in order and returns the api app.js uses.
import { $ } from "./editor/util.js";
import { install as corePart } from "./editor/core.js";
import { install as timelinePart } from "./editor/timeline.js";
import { install as p_takesPart } from "./editor/p_takes.js";
import { install as sheetPart } from "./editor/sheet.js";
import { install as p_scenePart } from "./editor/p_scene.js";
import { install as helpersPart } from "./editor/helpers.js";
import { install as p_cutsPart } from "./editor/p_cuts.js";
import { install as p_markersPart } from "./editor/p_markers.js";
import { install as p_subsPart } from "./editor/p_subs.js";
import { install as p_wordsPart } from "./editor/p_words.js";
import { install as p_mediaPart } from "./editor/p_media.js";
import { install as p_libraryPart } from "./editor/p_library.js";
import { install as p_mediawinPart } from "./editor/p_mediawin.js";
import { install as p_musicPart } from "./editor/p_music.js";
import { install as p_textPart } from "./editor/p_text.js";
import { install as p_sfxPart } from "./editor/p_sfx.js";
import { install as p_titlesPart } from "./editor/p_titles.js";
import { install as previewPart } from "./editor/preview.js";
import { install as renderpanelPart } from "./editor/renderpanel.js";
import { install as cmdPart } from "./editor/cmd.js";
import { install as groupsPart } from "./editor/groups.js";
import { install as p_reactPart } from "./editor/p_react.js";

// ctx: {stage, getAudio() -> AudioContext, putTake(rec), storeTake(rec), openResult(rec), say(text, bad),
//       media: {put(rec), get(id)} (the picked images, videos and music files, app.js "media:<id>"),
//       library: {list(), get(lib)} (the studio's clips), tracks: {list(), get(id)} (its music) — studio.js,
//       pc (pc.js, this computer's studio server), assets (assets.js, the library), studio: {connected, requestImage,
//       requestDownload} (the media window's links, links.js),
//       bodySettings (body.js, the current "⚙ הגדרות"), voiceSettings (voice.js), openSettings(), onClose(saved)}
// Draft: the edit is the take's draft. It is saved on every change (400 ms later) and the bar says so ("✓ נשמר");
// "שמור וסגור" saves at once and leaves; the takes list shows it under "טיוטות" until it is rendered.
export function createEditor(ctx) {
  const { stage } = ctx;
  const ui = {
    root: $("editor"), title: $("ed-title"), play: $("ed-play"), time: $("ed-time"), undo: $("ed-undo"), redo: $("ed-redo"),
    more: $("ed-more"), menu: $("ed-menu"), editMe: $("ed-edit-me"),
    zin: $("ed-zin"), zout: $("ed-zout"), set: $("ed-set"), tl: $("ed-tl"), content: $("ed-content"), gutter: $("ed-gutter"),
    groups: $("ed-groups"), tray: $("ed-tray"), trayH: $("ed-tray-h"),
    addEliran: $("ed-add-eliran"), addFx: $("ed-add-fx"), addReact: $("ed-add-react"), addBg: $("ed-add-bg"), addImg: $("ed-add-img"), addText: $("ed-add-text"), pick: $("ed-pick"),
    addCut: $("ed-add-cut"), addHold: $("ed-add-hold"), addMark: $("ed-add-mark"), addSubs: $("ed-add-subs"), pending: $("ed-pending"),
    pickVid: $("ed-pick-vid"), pickAudio: $("ed-pick-audio"), addMusic: $("ed-add-music"), addLib: $("ed-add-lib"),
    addTitle: $("ed-add-title"), addSfx: $("ed-add-sfx"),
    comp: $("ed-comp"),
    sheet: $("ed-sheet"), shIcon: $("ed-sh-icon"), shTitle: $("ed-sh-title"), shBody: $("ed-sh-body"), shHere: $("ed-sh-here"),
    shDel: $("ed-sh-del"), shOk: $("ed-sh-ok"), close: $("ed-close"), render: $("ed-render"), saved: $("ed-saved"),
    rSheet: $("render"), rOpts: $("r-opts"), rNote: $("r-note"), rGo: $("r-go"), rGoAll: $("r-go-all"), rCancel: $("r-cancel"),
    rBar: $("r-bar"), rFill: $("r-fill"), rText: $("r-text"),
  };

  // E.S = the open editor (core.js open / close): {rec, data, pose, edit, dur, tv, k, playing, sel, ...}
  const opts = { size: "1080", fps: 30, ss: 1 };

  const E = { ctx, stage, ui, opts, S: null };
  for (const install of [corePart, timelinePart, p_takesPart, sheetPart, p_scenePart, helpersPart, p_cutsPart, p_markersPart, p_subsPart, p_wordsPart, p_mediaPart, p_libraryPart, p_mediawinPart, p_musicPart, p_textPart, p_sfxPart, p_titlesPart, previewPart, renderpanelPart, cmdPart, groupsPart, p_reactPart]) install(E);
  const { cmd } = E;
  const bodyChanged = (...a) => E.bodyChanged(...a);
  const close = (...a) => E.close(...a);
  const drawn = (...a) => E.drawn(...a);
  const flushSave = (...a) => E.flushSave(...a);
  const jumpTo = (...a) => E.jumpTo(...a);
  const open = (...a) => E.open(...a);
  const selectTake = (...a) => E.selectTake(...a);
  const tick = (...a) => E.tick(...a);
  const titlesSynced = (...a) => E.titlesSynced(...a);
  const assetsSynced = (...a) => E.assetsSynced(...a);
  const reactsSynced = (...a) => E.reactsSynced?.(...a);
  const gradsSynced = (...a) => E.gradsSynced?.(...a);
  const voiceChanged = (...a) => E.voiceChanged(...a);
  const api = { cmd, open, close, tick, drawn, selectTake, jumpTo, bodyChanged, voiceChanged, flushSave, titlesSynced, assetsSynced, gradsSynced, reactsSynced, get active() { return !!E.S; }, get rendering() { return !!E.S?.rendering; }, get state() { return E.S; } };
  E.api = api;
  return api;
}
