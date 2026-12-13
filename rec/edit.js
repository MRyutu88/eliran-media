// The edit on a take (docs/phone_recording.md, "Editor"): Eliran's keys, effects and background changes on a timeline.
// Plain data, saved with the take in IndexedDB (take.edit); the editor (editor.js) changes it and the offline render
// (render.js) reads it. Every time is in ms on the take's clock (0 = the take start, the same t as the performance file).
//
// Format "eliran-edit", version 1 (version 3 replaced the camera with Eliran's own keys, see below):
//   { format, version: 3, updated,
//     eliran0: {shot, x, y, size, rot, light, idle, idleAmt}   Eliran before the first key (default: the take's framing)
//     eliran:  [{id, t, shot: "body"|"close", x, y, size, rot, light, idle, idleAmt, move, ease}]
//              from t Eliran moves to this place over `move` ms (0 = a jump), ease "smooth" (in-out) or "linear".
//              shot = the framing preset; size 1 = the shot as is (2 = twice as big); x / y = Eliran's offset as a
//              fraction of the frame (+ = right / up); rot = tilt in degrees on the screen (+ = counter-clockwise),
//              around the middle of the shot. light "normal" | "dramatic" | "warm" | "neon" (avatar.js LIGHTS; blends
//              over the move, at least 300 ms); idle = his motion from this key, "none" | "float" | "swing" | "pulse"
//              (fx.js IDLES), idleAmt 0.5 | 1 | 1.5. Missing fields = the defaults (0, 1, "normal", "none").
//              Version 1/2 had a camera instead: cam0 {shot, zoom, panX, panY} and camera [{id, t, shot, zoom, panX,
//              panY, move, ease}], panX/panY = the camera's shift (+ = right/up). checkEdit() converts them on load
//              (size = zoom, x = -panX, y = -panY): the same picture, since the background and the layers are 2D.
//     effects: [{id, t, dur, type, dir?, strength}]
//              type "punch" (quick zoom in and back), "bounce" (hops, with squash), "spin" (turn around),
//              "enter" / "exit" (dir "right" | "left" | "down" | "pop"); after an exit Eliran stays out of frame until
//              the next enter, and before a first enter he is out. strength 0.5 | 1 | 1.5.
//     bg0:     "#rrggbb"                       the background before the first change
//     bg:      [{id, t, color, fade, img?, fit?, kb?}]  from t the background turns to this over `fade` ms (0 = cut)
//     Since page version 7 (optional fields, layers.js):
//     bg0img, bg0fit, bg0kb / img, fit, kb on a change: a background image (a media id, IndexedDB "media:<id>"),
//              fit "cover" (fills the frame, default) | "contain" (whole, the color around it), kb = slow zoom in.
//     media:   [{id, t, dur, img, x, y, w, rot, anim, dir?, style, layer}]  images that pop up from t for dur ms:
//              x/y = center as a fraction of the frame (from the left / top), w = width as a fraction of the frame,
//              rot degrees, anim "pop"|"slide"|"fade"|"cut" (dir "right"|"left"|"up"|"down" for slide),
//              style "plain"|"sticker" (cream border + shadow), layer "front"|"back" (behind Eliran).
//     Since page version 8 (optional fields, video.js, layers.js): a background segment can be a video instead of an
//     image: vid (media id, IndexedDB "media:<id>" with kind "video"), vfrom (ms into the video at the segment start),
//     layout "full"|"split"|"corner", fit (as for images, full/split), vol (0..1, default 0.5), vx/vy/vw (the corner
//     window: center as frame fractions, width as a frame-width fraction); for the start segment bg0vid, bg0vfrom, …
//     After the video's end its last frame stays (silent) until the next change.
//     Since page version 9 (the trim, optional fields): vto = ms into the video where the clip ends (absent = the
//     video's end); vend "hide" = after the clip's end the video is not drawn (the segment color shows, Eliran stays
//     in his layout box), absent = "freeze" (the last frame stays, silent). bg0vto / bg0vend for the start segment.
//     "✂ חתוך כאן" in the editor = a new change at the playhead that goes on with the same video (vfrom = where it is).
//     Since page version 10 (optional field, text.js, layers.js):
//     texts:   [{id, t, dur, text, style, font, color, size, x, y, rot, anim, dir?, layer}]  text shown from t for dur ms:
//              text (lines split by "\n", long lines wrap), style "title"|"box"|"mark"|"plain", font "karantina"|"rubik"|
//              "suez"|"fredoka", color "#rrggbb" (the letters, or the box / highlight for box and mark), size = font size
//              as a fraction of the frame width, x/y/rot as for images, anim as for images or "type" (letter by letter),
//              layer "front"|"back". Texts are drawn above the images of the same layer. }
//     Since page version 20 (the post look, look.js; optional fields):
//     bg0grad / grad on a change: a category gradient ("gaming", or "gaming/night" for the dark one); color stays the
//              gradient's main color. A new edit opens on DEFAULT_CAT's gradient. The video's category = bg0grad's.
//     Since version 32 (session 7; optional): grads = {id: {name, g: [dark, mid, light]}}, the gradients the edit uses that
//              are not the built-in ones (an own one "u…", or a category's with the user's colors); look.js ensureGrads adds
//              the ones this browser lacks. Written on save (withGrads); a "grad" / "cat" of an unknown id draws the plain color.
//     Since version 31 (session 8; optional): texts[].align "right" | "center" | "left" = the lines at that edge of the
//              text block (a gate: of its column); absent = centered (a gate's lines from the start edge of its column).
//     texts:   style "gate" too (the "שער" panel: the category gradient with a hand-cut top edge across the frame, the
//              lines filling its width), cat = the gradient of a "gate" or "box" (absent: a box in its plain color, a
//              gate in the video's category), font "secular" too. subs.style.hot absent = the category's light color.
//
// Version 2 (the Studio, docs/studio.md; 05.12). Everything of version 1 stays as is, and every time is still on the
// take's clock. A version 1 edit is read as version 2 with the new fields empty (checkEdit). New fields:
//     cuts:    [{id, from, to}]   take ranges [from, to) left out of the output. The output (the video people see) is
//              the take minus the cuts: output time -> take time with outToTake(), back with takeToOut(), the output's
//              length with outLength(). Keys, effects etc. inside a cut are simply not seen. This is the meaning that
//              changed: a version 1 reader would play the cut parts, so it must refuse version 2.
//              auto: true = made by "🔇 הסר שתיקות" (cuts.js; "↺ החזר שתיקות" removes only those). Since page version
//              13 the editor plays and the render makes the output (cut parts left out; the timeline closes over them).
//     markers: [{id, t, note, link?}]  the user's points (a note, maybe a link to a clip or a page) at take time t.
//     subs:    {words: [{w, t, d}], style} | null   word-timed subtitles: word w from take time t for d ms (from
//              scripts/studio.py transcribe, transcript.json has the same words on the clip's own clock).
//              style {font, color, hot, size, y, words}: font as for texts, color = the letters, hot = the word being
//              spoken, size = font size as a fraction of the frame width, y = the line's center (0 top .. 1 bottom),
//              words = max words per line. Missing keys = SUB_STYLE.
//     music:   {track, vol, duck, from?} | null   a music track under the whole video: track = a brand/music/library.json
//              id (or "media:<id>" for a file of the user's), vol 0..1 (default 0.2), duck 0..1 = how far it drops while
//              someone talks (default 0.65), from = ms into the track where it starts. Looped when short, faded in and
//              out, and on the output clock (it does not jump at cuts). Used since page version 16 (music.js).
//     sources: [{title, channel?, url, credit?, license?, lib?}]  credits for the caption, one per clip or page used.
//     On a media item, a background change and the start segment (bg0lib, bg0approved):
//     lib:      the Studio library id the clip came from (studio/library/<lib>/, docs/studio.md).
//     approved: false = a clip Claude suggested that waits for the user's approval; the editor shows it as pending
//              and the render leaves it out until it is approved. Absent or true = approved (the user's own clips).
//              setClipApproval() approves or rejects by media id; withoutPending() is the edit the render uses.
//     Since page version 16 a media item can be a pop-up video instead of an image: vid (media id, kind "video") in
//     place of img, vfrom / vto (ms into the video: where it starts and ends), vol (0..1, default 0.5), the rest as for
//     an image. After the video's end (or vto) its last frame stays, silent, until t + dur.
//     Since page version 19 (optional fields; recording in segments, docs/phone_recording.md, "Pause, segments and
//     retakes"; joins.js):
//     drops:   [{id, from, to, on, join?}]  takes the user threw away with "↺ שוב" while recording (take ranges, from the
//              performance file's header.drops). on !== false = left out of the output like a cut; on: false = restored
//              ("↺ החזר את הטייק"). "↺ החזר את כל מה שנמחק" and the silences never touch them.
//     joins:   [{id, t, join?}]  the points where the recording was paused and went on (take time; header.segments).
//              The take clock does not run while paused, so a pause is a point, not a range.
//     join:    on a cut, a drop or a pause point: how the output goes over that join, {style, dir?, slow?}: style
//              "smooth" (Eliran glides from the pose before to the pose after, joins.js / take.js PoseTrack.atOut),
//              "angle" (the shot flips full <-> close from here to the next angle join), "swap" (he exits to one side
//              before the join and enters from the other after it; dir "lr" = exits left, enters from the right, "rl"
//              the other way; slow = 600 ms instead of 350), "cut" (a plain cut, as before version 19).
//     joinStyle: the style of every join without its own `join` (absent = "smooth").
//     Since page version 21 (optional fields; takes on the timeline, holds, re-recording; seq.js):
//     takeMs:  the take's length (ms), kept by the editor (needed to play the takes in another order).
//     holds:   [{id, t, dur, end?}]  the output holds still on take time t for dur ms (0 < dur <= 10000): Eliran stays in
//              that pose (breathing, blinking, mouth closed), the voice is silent, everything on the output clock goes
//              on. Placed before the moment t, or with end: true right after the part that ends at t (a take
//              stretched past its end). Something placed at t starts with the hold; something that covers t lasts
//              through it.
//     order:   [take time, ...]  the takes (sections: the take cut at its pause points and drops) in output order, by
//              their starts; absent = take order. A take missing from the list plays after the one before it.
//     On a drop, redo: the start of the take that was recorded again in its place ("🎙 הקלט מחדש"; the new take is
//              appended to the performance file, after the old end).
//     Since version 21 the scene (camera, effects, background, images, texts) runs on the OUTPUT clock: an item
//     placed at take time t starts where t plays (seq.js outView), so a clip over a cut part goes on instead of
//     jumping, and a reordered take takes its things along.
//     Since page version 22 (optional fields; effects, fx.js):
//     effects: type "shake" | "flash" | "speed" (manga speed lines) | "glitch" | "impact" (a hard black-and-white
//              inverted frame) too: on the whole frame, drawn in 2D by layers.js composite (not on Eliran's 3D stage).
//     media / texts: anim "stamp" | "drop" | "spin" too, texts also "words" (word by word) | "scramble" (letters
//              settle out of random ones); out = the exit's own animation (absent = like the entry; a fade after
//              type / words / scramble); idle = the motion while on screen, "float" | "swing" | "pulse", texts also
//              "wave" | "jitter" (letter by letter) | "drift" (version 35: the whole text left to right), idleAmt 0.5 | 1 | 1.5; pin / pout = a particle burst when it enters /
//              leaves, "sparkle" | "confetti" | "puff" | "stars".
//     bg changes and the start (bg0amb, bg0ambAmt): amb = the live background "bokeh" | "sparkle" | "grain" | "paper" |
//              "dots" | "checks", ambAmt 0.5 | 1 | 1.5.
//     Since page version 23 (optional field; title presets and sound effects, sfx.js, titles.js):
//     sfx:     [{id, t, snd, vol}]  a sound from take time t (on the output clock like the scene; not heard inside a cut
//              part): snd = a built-in sound (sfx.js SOUNDS: "whoosh", "boom", "pop", "ding", "sparkle", "riser",
//              "alarm", "scratch", "glitch", "drumroll", "bleeps", "slide", "sad", "typing"; version 35: "slop",
//              "fart", "censor") or "media:<id>" = a sound
//              file of the user's; vol 0..1.5 (default 0.8). Mixed over the voice, the clips and the music.
// A new optional field = same version; a changed meaning = a new version (readers refuse newer versions).
import { BG } from "./avatar.js";
import { joinsOf } from "./joins.js";
import { eliranAt } from "./layers.js";
import { DEFAULT_CAT, gradColor, ensureGrads, usedGrads } from "./look.js";
import { idleAt } from "./fx.js";
import { seqOf, outView, normCuts, allCuts, sortedT } from "./seq.js";

export const EDIT_VERSION = 3;
export const SUB_STYLE = { font: "secular", color: "#FFFDF6", hot: "#FFD23F", size: 0.075, y: 0.52, words: 4 };

// Background colors: the brand palette (templates/brand.css) first, then green for keying.
export const COLORS = [
  { name: "לילה", color: "#1B1030" }, { name: "סגול כהה", color: BG }, { name: "דיו", color: "#16101C" },
  { name: "פטל", color: "#E8456B" }, { name: "אפרסק", color: "#F6B48A" }, { name: "קרם", color: "#FFF6EE" },
  { name: "צהוב", color: "#FFD23F" }, { name: "טורקיז", color: "#3DD9C9" }, { name: "סגול", color: "#C77DFF" },
  { name: "ירוק ליים", color: "#A6E35A" }, { name: "ורוד", color: "#FF8FCF" }, { name: "ירוק מפתח", color: "#00B140" },
];
export const EFFECTS = {
  punch: { name: "זום פאנץ'", dur: 600 }, bounce: { name: "קפיצה", dur: 900 }, spin: { name: "סיבוב", dur: 800 },
  enter: { name: "כניסה", dur: 600 }, exit: { name: "יציאה", dur: 600 },
  // version 22: on the whole screen, drawn in 2D (fx.js; effectsAt leaves them out)
  shake: { name: "רעידה", dur: 600, screen: true }, flash: { name: "הבזק", dur: 300, screen: true },
  speed: { name: "קווי מהירות", dur: 1500, screen: true }, glitch: { name: "גליץ'", dur: 600, screen: true },
  impact: { name: "פריים אימפקט", dur: 300, screen: true },
  // version 33: emoji or library pictures flying over the frame (fx.js drawReaction)
  react: { name: "ריאקשן", dur: 2000, screen: true },
};
// Reactions (version 33): what flies, from where, how many. A reaction = {type: "react", emoji | img, dir, n, size}.
export const REACT_EMOJI = ["😂", "😮", "🔥", "❤️", "👏", "💀", "🎉"];
export const REACT_DIRS = { up: "מלמטה למעלה", burst: "פיצוץ", rain: "גשם" };
export const REACT_N = [1, 60];
export const DIRS = { right: "מימין", left: "משמאל", down: "מלמטה", pop: "צץ" };
export const SHOTS = { body: "מלא", close: "קרוב" };

let seq = 0;
export const newId = () => Date.now().toString(36) + (seq++).toString(36);

export function newEdit(take) {
  const shot = take?.header?.settings?.framing === "close" ? "close" : "body";
  return { format: "eliran-edit", version: EDIT_VERSION, updated: Date.now(),
           eliran0: { shot, x: 0, y: 0, size: 1, rot: 0, light: "normal", idle: "none" }, eliran: [], effects: [], bg0: gradColor(DEFAULT_CAT), bg0grad: DEFAULT_CAT, bg: [], media: [], texts: [],
           cuts: [], markers: [], subs: null, music: null, sources: [], drops: [], joins: [], holds: [],
           ...(take?.header?.durationMs ? { takeMs: Math.round(take.header.durationMs) } : {}) };
}
// A take recorded in segments (version 19): its pause points and thrown-away takes from the performance file's header
// into the edit, once (an edit that already has them is left alone). -> true if something was added.
export function seedEdit(e, header) {
  const segs = header?.segments || [], drops = header?.drops || [];
  if (e.joins?.length || e.drops?.length || (segs.length < 2 && !drops.length)) return false;
  e.joins = segs.slice(1).map((s, i) => ({ id: "p" + (i + 1), t: Math.round(s.from) }));
  e.drops = drops.map((d, i) => ({ id: "d" + (i + 1), from: Math.round(d.from), to: Math.round(d.to), on: true }));
  return true;
}
// Version 21: items placed in take range [a, b) move to start at c (clamped before cEnd): a take recorded again.
export function moveItems(e, a, b, c, cEnd) {
  const mv = (x) => { if (x.t >= a - 0.5 && x.t < b) x.t = Math.round(Math.max(c, Math.min(cEnd - 100, c + (x.t - a)))); };
  for (const k of ["eliran", "effects", "bg", "media", "texts", "markers", "holds"]) (e[k] || []).forEach(mv);
}
// Version 21, "🎙 הקלט מחדש": take info {from, to} was recorded again and appended at take time `at` (take.js
// appendTake; bHeader = the new recording's header). The old take is set aside as a drop (redo = where the new one
// starts; one tap brings it back), the new one plays in its place, and what was placed on the old one moves to it.
export function redoEdit(e, info, at, bHeader) {
  const D = at + bHeader.durationMs;
  e.takeMs = Math.round(D);
  const order = seqOf(e).sections.map((x) => x.from);
  e.joins ??= []; e.drops ??= [];
  const segs = bHeader.segments || [{ from: 0, to: bHeader.durationMs }];
  for (const g of segs) e.joins.push({ id: newId(), t: Math.round(at + g.from) }); // the new take's start and its own pause points
  for (const d of bHeader.drops || []) e.drops.push({ id: newId(), from: Math.round(at + d.from), to: Math.round(at + d.to), on: true });
  const old = e.drops.find((d) => Math.abs(d.from - info.from) <= 1 && Math.abs(d.to - info.to) <= 1);
  if (old) { old.on = true; old.redo = Math.round(at); delete old.redoOf; }
  else e.drops.push({ id: newId(), from: Math.round(info.from), to: Math.round(info.to), on: true, redo: Math.round(at) });
  const news = segs.map((g) => Math.round(at + g.from));
  e.order = order.flatMap((x) => (Math.abs(x - info.from) <= 1 ? news : [x]));
  moveItems(e, info.from, info.to, at, D);
  return e;
}
// Version 36, "➕ הקלט המשך": a new recording appended at take time `at` (take.js appendTake, as "🎙 הקלט מחדש"), but
// nothing is replaced: its takes play right after the take that starts at `after` (the last take = the recording
// goes on; after = null: after the last take in the output, from the result sheet, version 37). Nothing placed on the
// old takes moves.
export function moreEdit(e, after, at, bHeader) {
  const D = at + bHeader.durationMs;
  const order = seqOf(e).sections.map((x) => x.from);
  e.takeMs = Math.round(D);
  e.joins ??= []; e.drops ??= [];
  const segs = bHeader.segments || [{ from: 0, to: bHeader.durationMs }];
  for (const g of segs) e.joins.push({ id: newId(), t: Math.round(at + g.from) });
  for (const d of bHeader.drops || []) e.drops.push({ id: newId(), from: Math.round(at + d.from), to: Math.round(at + d.to), on: true });
  const news = segs.map((g) => Math.round(at + g.from));
  const i = after == null ? -1 : order.findIndex((x) => Math.abs(x - after) <= 1);
  if (i < 0) order.push(...news); else order.splice(i + 1, 0, ...news);
  if (order.every((x, j) => j === 0 || x > order[j - 1])) delete e.order; else e.order = order;
  return e;
}
// Version 3: the camera of version 1/2 -> Eliran's keys (the same picture: the camera only ever moved him, the background
// and the layers are 2D). Leaves an edit that already has eliran0 alone. scripts/studio_edit.py from_camera() = the same.
function fromCamera(e) {
  if (e.eliran0 && !e.cam0 && !e.camera) return;
  const conv = (c) => ({ shot: c?.shot === "close" ? "close" : "body", x: -(c?.panX || 0), y: -(c?.panY || 0), size: c?.zoom || 1,
                         rot: 0, light: "normal", idle: "none" });
  if (!e.eliran0) e.eliran0 = conv(e.cam0);
  if (!e.eliran) e.eliran = (e.camera || []).map((k) => ({ id: k.id, t: k.t, ...conv(k), move: k.move || 0, ease: k.ease || "smooth" }));
  delete e.cam0; delete e.camera;
}
// A stored or received edit -> the current version (missing lists filled in), null if it is not an edit.
export function checkEdit(e) {
  if (!e || e.format !== "eliran-edit") return null;
  if (e.version > EDIT_VERSION) throw new Error("edit-too-new");
  fromCamera(e);
  e.eliran ??= [];
  e.effects ??= [];
  e.bg ??= [];
  e.media ??= [];
  e.texts ??= [];
  e.cuts ??= [];
  e.markers ??= [];
  e.subs ??= null;
  e.music ??= null;
  e.sources ??= [];
  e.drops ??= [];
  e.joins ??= [];
  e.holds ??= [];
  e.sfx ??= [];
  e.version = EDIT_VERSION; // a version 1 edit has no cuts (the same as 2); the camera of 1/2 is converted above
  ensureGrads(e); // session 7: the gradients this edit brought along, when this browser lacks them
  return e;
}
// Session 7 (shared gradients): `grads` = {id: {name, g: [dark, mid, light]}}, the gradients the edit uses that are not the
// built-in ones (an own one, or a category's with changed colors), so a render on the PC, Claude's edit and a phone that has
// not synced yet draw the same colors. Written when the edit is saved; absent when it uses only the built-in ones.
export function withGrads(e) {
  const g = usedGrads(e);
  if (Object.keys(g).length) e.grads = g; else delete e.grads;
  return e;
}
export const isEmpty = (e) => !e.eliran.length && !e.effects.length && !e.bg.length && !e.media?.length && !e.texts?.length && !e.bg0img && !e.bg0vid
  && !e.cuts?.length && !e.markers?.length && !e.subs?.words?.length && !e.music && !e.sfx?.length;

// Problems in an edit that someone other than the editor wrote (Claude, scripts/studio.py): a list of short English
// messages, empty = fine. Checks the shape of the version 2 fields and the clips' approval flags, not every v1 detail.
export function validateEdit(e) {
  const bad = [];
  if (!e || e.format !== "eliran-edit") return ["not an eliran-edit"];
  if (!(e.version >= 1 && e.version <= EDIT_VERSION)) bad.push(`version ${e.version} not supported`);
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  const list = (k) => { if (e[k] !== undefined && !Array.isArray(e[k])) { bad.push(`${k} is not a list`); return []; } return e[k] || []; };
  for (const k of ["eliran", "camera", "effects", "bg", "media", "texts"])
    list(k).forEach((x, i) => { if (!num(x?.t)) bad.push(`${k}[${i}].t missing`); });
  // version 3: Eliran's keys (the camera of 1/2 is still read and converted)
  const eli = (k, where) => {
    if (!k || typeof k !== "object") { bad.push(`${where} is not an object`); return; }
    const L = ELI_LIMITS, inR = (v, [a, b]) => v === undefined || (num(v) && v >= a && v <= b);
    if (k.shot !== undefined && !SHOTS[k.shot]) bad.push(`${where}.shot must be body | close`);
    if (!inR(k.size, L.size)) bad.push(`${where}.size must be ${L.size[0]}..${L.size[1]}`);
    if (!inR(k.rot, L.rot)) bad.push(`${where}.rot must be ${L.rot[0]}..${L.rot[1]} degrees`);
    for (const c of ["x", "y"]) if (!inR(k[c], L.xy)) bad.push(`${where}.${c} must be ${L.xy[0]}..${L.xy[1]}`);
    if (k.light !== undefined && !LIGHTS[k.light]) bad.push(`${where}.light must be one of ${Object.keys(LIGHTS).join(" | ")}`);
    if (k.idle !== undefined && !ELI_IDLES[k.idle]) bad.push(`${where}.idle must be one of ${Object.keys(ELI_IDLES).join(" | ")}`);
    if (k.idleAmt !== undefined && ![0.5, 1, 1.5].includes(k.idleAmt)) bad.push(`${where}.idleAmt must be 0.5 | 1 | 1.5`);
    if (k.move !== undefined && !(num(k.move) && k.move >= 0)) bad.push(`${where}.move must be ms >= 0`);
    if (k.ease !== undefined && !["smooth", "linear"].includes(k.ease)) bad.push(`${where}.ease must be smooth | linear`);
  };
  if (e.version >= 3 || e.eliran0) eli(e.eliran0, "eliran0");
  list("eliran").forEach((k, i) => eli(k, `eliran[${i}]`));
  list("effects").forEach((x, i) => {
    if (!EFFECTS[x?.type]) { bad.push(`effects[${i}].type must be one of ${Object.keys(EFFECTS).join(" | ")}`); return; }
    if (x.dur !== undefined && !(num(x.dur) && x.dur > 0)) bad.push(`effects[${i}].dur must be ms > 0`);
    if (x.type !== "react") return;
    if (!(typeof x.emoji === "string" && x.emoji) === !(typeof x.img === "string" && x.img)) bad.push(`effects[${i}] (react) needs emoji or img (one of them)`);
    if (x.dir !== undefined && !REACT_DIRS[x.dir]) bad.push(`effects[${i}].dir must be ${Object.keys(REACT_DIRS).join(" | ")}`);
    if (x.n !== undefined && !(Number.isInteger(x.n) && x.n >= REACT_N[0] && x.n <= REACT_N[1])) bad.push(`effects[${i}].n must be ${REACT_N[0]}..${REACT_N[1]}`);
    if (x.size !== undefined && !(num(x.size) && x.size >= 0.3 && x.size <= 3)) bad.push(`effects[${i}].size must be 0.3..3`);
  });
  list("texts").forEach((x, i) => {
    if (x?.align !== undefined && !["right", "center", "left"].includes(x.align)) bad.push(`texts[${i}].align must be right | center | left`);
  });
  list("cuts").forEach((c, i) => {
    if (!num(c?.from) || !num(c?.to) || c.from < 0 || c.to <= c.from) bad.push(`cuts[${i}] needs 0 <= from < to`);
  });
  list("markers").forEach((m, i) => {
    if (!num(m?.t)) bad.push(`markers[${i}].t missing`);
    if (typeof m?.note !== "string") bad.push(`markers[${i}].note missing`);
  });
  if (e.subs) {
    if (!Array.isArray(e.subs.words)) bad.push("subs.words is not a list");
    else e.subs.words.forEach((w, i) => {
      if (typeof w?.w !== "string" || !num(w?.t) || !num(w?.d) || w.d < 0) bad.push(`subs.words[${i}] needs {w, t, d}`);
    });
  }
  if (e.music) {
    if (typeof e.music.track !== "string" || !e.music.track) bad.push("music.track missing");
    for (const k of ["vol", "duck"]) if (e.music[k] !== undefined && !(num(e.music[k]) && e.music[k] >= 0 && e.music[k] <= 1)) bad.push(`music.${k} must be 0..1`);
    if (e.music.from !== undefined && !(num(e.music.from) && e.music.from >= 0)) bad.push("music.from must be ms >= 0");
  }
  (Array.isArray(e.media) ? e.media : []).forEach((m, i) => {
    if (m?.vid === undefined) return;
    if (typeof m.vid !== "string" || !m.vid) bad.push(`media[${i}].vid must be a media id`);
    if (m.img !== undefined) bad.push(`media[${i}] has both img and vid`);
    if (!num(m.dur) || m.dur <= 0) bad.push(`media[${i}].dur missing`);
    if (m.vto !== undefined && !(num(m.vto) && m.vto > (m.vfrom || 0))) bad.push(`media[${i}].vto must be after vfrom`);
  });
  list("sfx").forEach((x, i) => {
    if (!num(x?.t) || x.t < 0) bad.push(`sfx[${i}].t missing`);
    if (typeof x?.snd !== "string" || !x.snd) bad.push(`sfx[${i}].snd missing`);
    if (x?.vol !== undefined && !(num(x.vol) && x.vol >= 0 && x.vol <= 1.5)) bad.push(`sfx[${i}].vol must be 0..1.5`);
  });
  list("holds").forEach((h, i) => {
    if (!num(h?.t) || h.t < 0 || !num(h?.dur) || h.dur <= 0 || h.dur > 10000) bad.push(`holds[${i}] needs t >= 0 and 0 < dur <= 10000`);
  });
  if (e.order !== undefined && !(Array.isArray(e.order) && e.order.every(num))) bad.push("order must be a list of take times");
  list("sources").forEach((s, i) => { if (typeof s?.url !== "string" || !s.url) bad.push(`sources[${i}].url missing`); });
  for (const c of libClips(e)) {
    if (c.approved !== undefined && typeof c.approved !== "boolean") bad.push(`${c.where}.approved must be true/false`);
    if (c.lib !== undefined && (typeof c.lib !== "string" || !/^[\w.-]+$/.test(c.lib))) bad.push(`${c.where}.lib is not a library id`);
  }
  return bad;
}

// ---- cuts: output time <-> take time --------------------------------------------------------------------------
// Since page version 21 the output is a sequence (seq.js): the takes in their order, minus the cuts, with the holds.
// normCuts / allCuts live there (re-exported here).
export { normCuts, allCuts };
// Output time (ms into the video people see) -> take time. At a cut point the output shows what comes after the cut;
// in a hold, the held moment.
export const outToTake = (edit, o) => seqOf(edit).at(o).t;
// Take time -> output time; a take time inside a cut maps to the cut point (where the output jumps over it).
export const takeToOut = (edit, t) => seqOf(edit).takeToOut(t);
// The edit's cuts kept tidy (the editor stores them this way): sorted, overlapping or touching ones merged into one
// with the first one's id, `auto` only when every merged cut was a silence (so "↺ החזר שתיקות" never undoes a cut of
// the user's), empty ones dropped. -> a new list.
export function mergeCuts(cuts) {
  const out = [];
  for (const c of [...(cuts || [])].filter((c) => c.to > c.from).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && c.from <= last.to) {
      last.to = Math.max(last.to, c.to);
      if (!c.auto) delete last.auto;
      if (!last.join && c.join) last.join = c.join;
    } else {
      const x = { id: c.id || newId(), from: Math.max(0, Math.round(c.from)), to: Math.round(c.to) };
      if (c.auto) x.auto = true;
      if (c.join) x.join = c.join;
      out.push(x);
    }
  }
  return out;
}
export const isCut = (edit, t) => normCuts(allCuts(edit)).some((c) => t >= c.from && t < c.to);
// The output's length for a take of `takeDur` ms (the holds in it).
export const outLength = (edit, takeDur) => seqOf(edit, takeDur).outLen;
// The kept take ranges [{from, to}] in output order (what the voice plays; a hold splits nothing here).
export const keptRanges = (edit, takeDur) => seqOf(edit, takeDur).kept.map((r) => ({ from: r.from, to: r.to }));

// ---- library clips and approval ----------------------------------------------------------------------------------
// Every clip slot that can hold a library clip: {where, lib, approved, item} (item = the object holding the flags;
// for the start segment the edit itself, with bg0lib / bg0approved).
export function libClips(e) {
  const out = [];
  if (e.bg0lib !== undefined || e.bg0approved !== undefined)
    out.push({ where: "bg0", lib: e.bg0lib, approved: e.bg0approved, item: e, start: true });
  (e.bg || []).forEach((b, i) => (b.lib !== undefined || b.approved !== undefined) && out.push({ where: `bg[${i}]`, lib: b.lib, approved: b.approved, item: b }));
  (e.media || []).forEach((m, i) => (m.lib !== undefined || m.approved !== undefined) && out.push({ where: `media[${i}]`, lib: m.lib, approved: m.approved, item: m }));
  return out;
}
export const isApproved = (x) => x?.approved !== false;
// Clips that wait for the user's approval.
export const pendingClips = (e) => libClips(e).filter((c) => c.approved === false);
// Approve one (by item id, or "bg0" for the start segment); true if something changed.
export function approveClip(e, id) {
  for (const c of pendingClips(e)) {
    if (c.start ? id === "bg0" : c.item.id === id) {
      if (c.start) e.bg0approved = true; else c.item.approved = true;
      return true;
    }
  }
  return false;
}

// The clip fields of a background segment (bg0<key> on the start segment): what goes when a clip is rejected.
const CLIP_KEYS = ["img", "fit", "kb", "vid", "vfrom", "vto", "vend", "layout", "vol", "vx", "vy", "vw", "lib", "approved"];
function stripClip(seg, start, e) {
  for (const k of CLIP_KEYS) { if (start) delete e["bg0" + k]; else delete seg[k]; }
}
// The media id a clip slot shows (its video or image).
const slotMedia = (c) => (c.start ? c.item.bg0vid || c.item.bg0img : c.item.vid || c.item.img);
// Approve (ok = true) or reject (false) every pending slot that shows media id `mid` (a clip can go on over several
// background changes). Rejecting takes the clip out: a pop-up item is removed, a background segment keeps only its
// color. -> how many slots changed.
export function setClipApproval(e, mid, ok) {
  let n = 0;
  for (const c of pendingClips(e)) {
    if (slotMedia(c) !== mid) continue;
    n++;
    if (ok) { if (c.start) e.bg0approved = true; else c.item.approved = true; continue; }
    if (c.start) stripClip(null, true, e);
    else if (e.media?.includes(c.item)) e.media.splice(e.media.indexOf(c.item), 1);
    else stripClip(c.item, false, e);
  }
  return n;
}
// The edit as it goes into the video: clips that wait for approval are left out (a copy; the edit is not changed).
export function withoutPending(e) {
  if (!pendingClips(e).length) return e;
  const c = structuredClone(e);
  for (const p of pendingClips(c)) {
    if (p.start) stripClip(null, true, c);
    else if (c.media.includes(p.item)) c.media.splice(c.media.indexOf(p.item), 1);
    else stripClip(p.item, false, c);
  }
  return c;
}

// ---- easing -------------------------------------------------------------------------------------------------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const outCubic = (x) => 1 - Math.pow(1 - x, 3);
const inCubic = (x) => x * x * x;
const outBack = (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const sorted = sortedT; // by .t; kept for the outView copy's lists (seq.js), a fresh sort for any other list

// ---- Eliran on the stage (version 3; versions 1/2 had camera keys, checkEdit converts them) ---------------------
// His place is still shown by moving the stage camera (avatar.js view()): the background and the layers are 2D, so
// moving the camera = moving him, and an old project converts to the very same picture. Tilt turns the model itself.
// A view {x, y, dist, z} for the stage, plus py = the height he tilts around (the middle of the shot) and rot (deg).
const TAN = Math.tan((28 / 2) * Math.PI / 180); // the stage camera's vertical half-angle (fov 28)
const numOr = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const LIGHTS = { normal: "רגילה", dramatic: "דרמטית", warm: "חמה", neon: "ניאון" }; // avatar.js LIGHT_SETUPS
export const ELI_IDLES = { none: "ללא", float: "ריחוף", swing: "נדנוד", pulse: "פעימה" }; // fx.js IDLES
export const ELI_LIMITS = { size: [0.2, 4], rot: [-45, 45], xy: [-1.5, 1.5] };
const LIGHT_MIN = 300, IDLE_FADE = 300;
function viewOf(k, shots) {
  const s = shots[k.shot] || shots.body, dist = s.dist / Math.max(0.2, numOr(k.size, 1));
  const h = 2 * dist * TAN, w = h * 9 / 16;
  return { x: -numOr(k.x, 0) * w, y: s.y - numOr(k.y, 0) * h, dist, z: s.z, py: s.y, rot: numOr(k.rot, 0) };
}
function mix(a, b, f) {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, py: a.py + (b.py - a.py) * f,
           rot: a.rot + (b.rot - a.rot) * f,
           dist: Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * f) }; // size feels even in log
}
// flip = after an odd number of "angle" joins (joins.js): every key's shot full <-> close.
const FLIP = { body: "close", close: "body" };
const lightOf = (k) => (LIGHTS[k?.light] ? k.light : "normal");
const idleOf = (k) => ({ idle: ELI_IDLES[k?.idle] && k.idle !== "none" ? k.idle : "none", idleAmt: numOr(k?.idleAmt, 1) });
// Eliran at time t: {view: {x, y, dist, z, py, rot}, light: {a, b, p} (blend preset a -> b), idle: [{idle, idleAmt, w}]}
// (the motions with their weights; two while one fades into the next).
export function eliranStateAt(edit, t, shots, flip = false) {
  const f = (k) => (flip ? { ...k, shot: FLIP[k.shot] || "close" } : k);
  const k0 = edit.eliran0 || {};
  let cur = viewOf(f(k0), shots), light = { a: lightOf(k0), b: lightOf(k0), p: 1 };
  let idle = [{ ...idleOf(k0), w: 1 }];
  for (const k of sorted(edit.eliran || [])) {
    if (k.t > t) break;
    const target = viewOf(f(k), shots), p = k.move > 0 ? clamp01((t - k.t) / k.move) : 1;
    cur = mix(cur, target, k.ease === "linear" ? p : inOut(p));
    const from = light.p >= 1 ? light.b : light.p < 0.5 ? light.a : light.b; // a key that comes mid-fade starts from the nearer one
    const to = lightOf(k);
    light = from === to ? { a: to, b: to, p: 1 } : { a: from, b: to, p: smooth(clamp01((t - k.t) / Math.max(LIGHT_MIN, k.move || 0))) };
    const prev = idle.reduce((x, y) => (y.w >= x.w ? y : x)), next = idleOf(k);
    if (next.idle === prev.idle && next.idleAmt === prev.idleAmt) continue;
    const q = smooth(clamp01((t - k.t) / IDLE_FADE));
    idle = q >= 1 ? [{ ...next, w: 1 }] : [{ ...prev, w: 1 - q }, { ...next, w: q }];
  }
  return { view: cur, light, idle };
}
// The motion on Eliran at output time t (fx.js idleAt, one continuous clock so a key with the same motion does not
// restart it): {dx, dy (frame fractions), rot (radians, around the middle), swing (radians, around his feet), scale}.
export function eliranIdleAt(idle, t) {
  const st = { dx: 0, dy: 0, rot: 0, swing: 0, scale: 1 };
  for (const m of idle) {
    if (m.idle === "none" || !m.w) continue;
    const s = idleAt({ id: "eliran", idle: m.idle, idleAmt: m.idleAmt }, t);
    st.dx += 2 * s.dx * m.w; st.dy += 3 * s.dy * m.w; st.scale *= 1 + (s.scale - 1) * m.w;
    if (m.idle === "swing") st.swing += 0.6 * s.rot * m.w; else st.rot += s.rot * m.w;
  }
  return st;
}

// ---- effects ------------------------------------------------------------------------------------------------
// -> {fx: {x, y, rotY, sx, sy, hidden} for stage.place(), zoom: camera distance factor (punch)}.
// size = stage.size (model width/height in m); side = how far "out of frame" is to the side (from the body shot).
function inOutState(effects, t) {
  // Out of frame at t? = after an exit that ended with no enter since, or before a first enter.
  const io = sorted(effects.filter((e) => e.type === "enter" || e.type === "exit"));
  let last = null;
  for (const e of io) { if (e.t <= t) last = e; else break; }
  if (!last) return io[0]?.type === "enter" ? io[0] : null;
  return last.type === "exit" && t >= last.t + last.dur ? last : null;
}
function away(dir, q, size, side) {
  // q = 1 fully away, 0 in place.
  if (dir === "left") return { x: -side * q };
  if (dir === "down") return { y: -size.h * 1.15 * q };
  if (dir === "pop") return { sx: Math.max(0.001, 1 - q), sy: Math.max(0.001, 1 - q) };
  return { x: side * q }; // right
}
// extra = more effects that are not in the edit (the exits and entries of "swap" joins, joins.js).
export function effectsAt(edit, t, size, shots, extra = null) {
  const fx = { x: 0, y: 0, rotY: 0, sx: 1, sy: 1, hidden: false };
  let zoom = 1;
  const side = shots ? 2 * shots.body.dist * TAN * 9 / 16 * 0.5 + size.w * 0.6 : size.w * 1.5;
  const effects = extra?.length ? [...edit.effects, ...extra] : edit.effects;
  const out = inOutState(effects, t);
  if (out) { fx.hidden = true; return { fx, zoom }; }
  const add = (o) => {
    if (o.x) fx.x += o.x; if (o.y) fx.y += o.y; if (o.rotY) fx.rotY += o.rotY;
    if (o.sx !== undefined) fx.sx *= o.sx; if (o.sy !== undefined) fx.sy *= o.sy;
  };
  for (const e of effects) {
    if (t < e.t || t > e.t + e.dur) continue;
    if (e.type === "exit" && t >= e.t + e.dur) continue; // at its end he is out (inOutState), or an entry starts right there
    const p = clamp01((t - e.t) / e.dur), s = e.strength || 1;
    if (e.type === "punch") {
      const env = p < 0.12 ? outCubic(p / 0.12) : 1 - inOut((p - 0.12) / 0.88);
      zoom *= 1 + 0.35 * s * env;
    } else if (e.type === "bounce") {
      const hops = Math.max(1, Math.round(e.dur / 450)), q = (p * hops) % 1;
      const y = size.h * 0.22 * s * 4 * q * (1 - q);
      const land = 1 - smooth(clamp01(Math.min(q, 1 - q) / 0.12)); // squash near each landing
      const squash = p >= 1 ? 0 : 0.1 * s * land;
      add({ y, sy: 1 - squash, sx: 1 + squash * 0.5 });
    } else if (e.type === "spin") {
      add({ rotY: 2 * Math.PI * (s > 1 ? 2 : 1) * inOut(p) });
    } else if (e.type === "enter") {
      add(away(e.dir, e.dir === "pop" ? 1 - outBack(p) : 1 - outCubic(p), size, side));
    } else if (e.type === "exit") {
      add(away(e.dir, inCubic(p), size, side));
    }
  }
  return { fx, zoom };
}

// ---- background ---------------------------------------------------------------------------------------------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
export function backgroundAt(edit, t) {
  let cur = edit.bg0 || BG;
  for (const b of sorted(edit.bg)) {
    if (b.t > t) break;
    const p = b.fade > 0 ? clamp01((t - b.t) / b.fade) : 1;
    if (p >= 1) cur = b.color;
    else { const a = rgb(cur), c = rgb(b.color); cur = hex(a.map((v, i) => v + (c[i] - v) * smooth(p))); }
  }
  return cur;
}

// Everything at OUTPUT time o, for the stage: the view (with the punch zoom), the model placement, the background.
// Since version 21 on the output clock (seq.js outView). The joins (version 19) add the flipped shot of "angle" and
// the exits/entries of "swap".
export function sceneOut(edit, o, stage) {
  const J = joinsOf(edit), v0 = outView(edit);
  const st = eliranStateAt(v0, o, stage.shots, J.flipAt(o)), { fx, zoom } = effectsAt(v0, o, stage.size, stage.shots, J.fx);
  const v = st.view, mo = eliranIdleAt(st.idle, o);
  const dist = v.dist / zoom / mo.scale, h = 2 * dist * TAN, w = h * 9 / 16;
  // tilt (and the float's sway) around the middle of the shot: the model turns around its feet, so move the feet by
  // d - R d (d = feet -> middle); the swing turns around the feet, so it moves nothing.
  const a = (v.rot * Math.PI) / 180 + mo.rot, d = v.py;
  fx.rotZ = a + mo.swing;
  fx.x += d * Math.sin(a); fx.y += d - d * Math.cos(a);
  return { view: { x: v.x - mo.dx * w, y: v.y - mo.dy * h, z: v.z, dist, box: eliranAt(v0, o) }, fx, light: st.light,
           bg: backgroundAt(v0, o) };
}
// The same at take time t (where t plays).
export const sceneAt = (edit, t, stage) => sceneOut(edit, takeToOut(edit, t), stage);
// The background is not set on the stage: the editor and the render clear it to transparent and draw the background
// (color or image) and the images as 2D layers around Eliran (layers.js composite).
export function applyScene(stage, sc) {
  stage.view(sc.view);
  stage.place(sc.fx);
  stage.light?.(sc.light);
}
