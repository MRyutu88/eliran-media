// Editor strip "רקע" (docs/rec/editor.md, "Background color"; docs/rec/media.md): segments from one change to the next,
// each a color, a picture or a video (layout, trim, sound). The first segment ("bg0") is the start: its fields live on
// the edit as bg0 (the color) and bg0<field> (layers.js SEG_KEYS); find() gives a Proxy so the panel treats it alike.
import { BRAND, BG, light } from "./tokens.js";
import { newId, sceneAt, COLORS } from "./edit.js";
import { segAt, layoutOf, videoTime, clipEnd, SEG_KEYS, LAYOUTS, CORNER, VOL } from "./layers.js";

// A new background change at t that goes on with segment seg's video from where it is (same trim end, sound, window).
function goOn(seg, t) {
  const b = { id: newId(), t, color: seg.color, fade: 0, vid: seg.vid, vfrom: Math.round(videoTime(seg, t)), vto: seg.vto,
              vend: seg.vend, layout: layoutOf(seg), fit: seg.fit, vol: seg.vol ?? VOL, vx: seg.vx, vy: seg.vy, vw: seg.vw };
  for (const k of Object.keys(b)) if (b[k] === undefined) delete b[k];
  return b;
}

// The "וידאו" row of a background panel: pick / replace / remove.
function videoField(E, it) {
  const wrap = E.el("div", "ed-field"), row = E.el("div", "chips");
  wrap.append(E.el("span", "ed-lbl2", "וידאו"), row);
  const b = E.el("button", "", it.vid ? "🎬 החלף וידאו" : "🎬 בחר וידאו");
  b.onclick = async () => {
    E.pause();
    const got = await E.media.pickVideo();
    if (!got || !E.S) return;
    const before = E.snap();
    it.vid = got.id; it.vfrom = 0; it.vto = undefined; it.vend = undefined; it.img = undefined; it.kb = undefined;
    if (!it.layout) it.layout = "full";
    if (it.vol === undefined) it.vol = VOL;
    E.changed(before); E.sheet();
  };
  row.append(b);
  if (it.vid) {
    const x = E.el("button", "", "✕ בלי וידאו");
    x.onclick = () => { const before = E.snap(); for (const k of ["vid", "vfrom", "vto", "vend", "layout", "vol", "vx", "vy", "vw", "fit"]) it[k] = undefined; E.changed(before); E.sheet(); };
    row.append(x);
  }
  return wrap;
}
function videoOptions(E, it) {
  const { S, el, chips, slider, fmtT, ctx } = E, src = S.videos.get(it.vid), out = [];
  if (!src) { out.push(el("p", "ed-warn", "⚠ הווידאו לא נמצא בטלפון (או שלא נפתח). לבחור אותו שוב.")); return out; }
  const info = `${fmtT(src.ms).replace(/\.\d$/, "")} · ${src.w}×${src.h}${src.audio ? "" : " · בלי קול"}`;
  out.push(el("p", "ed-tip", info));
  for (const n of S.notes.get(it.vid) || []) out.push(el("p", "ed-warn", n));
  out.push(chips("פריסה", [["full", "מלא"], ["split", "מפוצל (וידאו למעלה)"], ["corner", "בפינה"]], layoutOf(it), (v) => {
    it.layout = v;
    if (v === "corner") for (const k of ["vx", "vy", "vw"]) it[k] ??= CORNER[k];
  }));
  if (layoutOf(it) !== "corner") out.push(chips("התאמה", [["cover", "ממלא"], ["contain", "כולו"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }));
  else out.push(el("p", "ed-tip", "גוררים את חלון הווידאו על המסך, וצובטים בשתי אצבעות כדי לשנות את הגודל."));
  // the trim (version 9): where in the video the clip starts and ends; the slider moves the playhead to that frame
  const max = Math.max(100, Math.floor(src.ms / 100) * 100), seg = segAt(S.edit, it.t), segEnd = seg.end === Infinity ? S.dur : seg.end;
  const show = (v) => { if (!S.playing) E.seek(Math.min(segEnd, Math.max(it.t, it.t + v - (it.vfrom || 0))), true); };
  const from = slider("מאיפה בווידאו", 0, max, 100, it.vfrom || 0, (v) => {
    it.vfrom = Math.min(v, (it.vto ?? max) - 100); show(it.vfrom);
  }, null, (v) => fmtT(Math.min(v, (it.vto ?? max) - 100)));
  const to = slider("עד איפה בווידאו", 0, max, 100, Math.min(it.vto ?? max, max), (v) => {
    v = Math.max(v, (it.vfrom || 0) + 100);
    it.vto = v >= max ? undefined : v; show(v - 1);
  }, null, (v) => (v >= max ? "עד הסוף" : fmtT(Math.max(v, (it.vfrom || 0) + 100))));
  for (const w of [from, to]) w.querySelector("input").addEventListener("change", () => E.S && E.sheet());
  out.push(from, to);
  const clip = clipEnd(it, src.ms) - (it.vfrom || 0), room = segEnd - it.t;
  const secs = (ms) => (ms / 1000).toFixed(1);
  out.push(el("p", "ed-tip", `אורך הקטע מהווידאו: ${secs(clip)} ש׳` + (clip < room - 50 ? `, והקטע ברצועה ארוך יותר (${secs(room)} ש׳).` : ".")));
  if (clip < room - 50) out.push(chips("כשהקטע נגמר", [["freeze", "התמונה האחרונה נשארת"], ["hide", "הווידאו נעלם"]],
    it.vend === "hide" ? "hide" : "freeze", (v) => { it.vend = v === "hide" ? "hide" : undefined; }));
  // cut at the playhead: a new segment from there that goes on with the same video; its start can then skip ahead
  const cutRow = el("div", "ed-field"), cutChips = el("div", "chips"), cut = el("button", "", "✂ חתוך כאן");
  cut.onclick = () => { // the playhead can move after the panel opened, so it is checked on the tap
    E.pause();
    const t = Math.round(S.tv), now = segAt(S.edit, t).cur;
    if (now.id !== it.id || t <= it.t + 100 || t >= segEnd - 100) { ctx.say("קודם להזיז את הסמן לנקודה בתוך הקטע הזה, ואז ✂.", true); return; }
    const before = E.snap(), b = goOn(it, t);
    S.edit.bg.push(b); E.changed(before); E.select(b.id);
    ctx.say("נחתך. בחלק החדש: \"מאיפה בווידאו\" קדימה = דילוג על קטע, ואפשר גם פריסה אחרת.");
    setTimeout(() => ctx.say(""), 6000);
  };
  cutChips.append(cut);
  cutRow.append(el("span", "ed-lbl2", "חיתוך"), cutChips);
  out.push(cutRow);
  out.push(el("p", "ed-tip", "✂ חותך את הקטע בנקודת הסמן. כדי לחתוך החוצה קטע מהאמצע: לחתוך, ובחלק השני להזיז את \"מאיפה בווידאו\" קדימה."));
  if (src.audio) out.push(slider("עוצמת הקול", 0, 100, 5, Math.round((it.vol ?? VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`));
  return out;
}

export default {
  key: "bg", name: "רקע", add: { id: "ed-add-bg", text: "+ רקע" },
  list: (edit) => edit.bg,
  canvas: true, // the corner video window is dragged / pinched on the preview, and the selected segment is outlined
  start: "bg0",
  find: (e) => new Proxy({}, {
    get: (_, k) => (k === "id" ? "bg0" : k === "t" || k === "fade" ? 0 : k === "color" ? e.bg0 : SEG_KEYS.includes(k) ? e["bg0" + k] : undefined),
    set: (_, k, v) => {
      if (k === "color") e.bg0 = v;
      else if (SEG_KEYS.includes(k)) { if (v === undefined) delete e["bg0" + k]; else e["bg0" + k] = v; }
      return true;
    },
  }),
  blocks(E) {
    const { edit, dur, videos } = E.S;
    const segs = [{ id: "bg0", t: 0, color: edit.bg0, img: edit.bg0img, vid: edit.bg0vid, layout: edit.bg0layout, vto: edit.bg0vto },
                  ...[...edit.bg].sort((a, b) => a.t - b.t)];
    return segs.map((b, i) => ({
      id: b.id, t: b.t, w: (segs[i + 1]?.t ?? dur) - b.t, bg: b.color, fg: light(b.color) ? BRAND.ink : BRAND.cream, thumb: b.vid || b.img,
      label: b.vid ? (videos.get(b.vid) ? "🎬 " + LAYOUTS[layoutOf(b)] + (b.vto != null ? " ✂" : "") : "⚠ וידאו חסר") : b.img ? "🖼 תמונה"
        : COLORS.find((x) => x.color.toLowerCase() === b.color.toLowerCase())?.name || b.color,
    }));
  },
  onAdd(E) {
    const S = E.S, before = E.snap(), t = Math.round(S.tv), { cur: seg } = segAt(S.edit, t);
    let b;
    if (seg.vid) { // a change while a video plays: the same video goes on (to change the layout mid-video)
      b = { ...goOn(seg, t), layout: layoutOf(seg) === "full" ? "split" : "full" };
    } else {
      const cur = sceneAt(S.edit, S.tv, E.stage).bg.toLowerCase();
      const color = (COLORS.find((c) => c.color.toLowerCase() !== cur && c.color !== BG) || COLORS[1]).color;
      b = { id: newId(), t, color, fade: 0 };
    }
    S.edit.bg.push(b); E.changed(before); E.select(b.id);
  },
  panel(E, it, fixed) {
    const { chips } = E, fields = [videoField(E, it)];
    if (it.vid) fields.push(...videoOptions(E, it));
    else fields.push(E.media.imageField(it, true));
    if (it.img && !it.vid) fields.push(
      chips("התאמה", [["cover", "ממלאת את המסך"], ["contain", "כולה, צבע מסביב"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }),
      chips("תנועה", [[false, "סטטית"], [true, "זום איטי"]], !!it.kb, (v) => { it.kb = v; }),
    );
    fields.push(E.swatches(it.img || it.vid ? "צבע מסביב" : "צבע", COLORS, it.color, (c) => { it.color = c; }));
    if (!fixed) fields.push(chips("מעבר", [[0, "חיתוך"], [300, "0.3 ש׳"], [1000, "1 ש׳"]], it.fade, (v) => { it.fade = v; }));
    return { title: "רקע", fields };
  },
};
