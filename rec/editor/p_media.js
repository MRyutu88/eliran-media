// The editor (editor.js), suggested clips, images, the background video, pop-up videos (layers.js, video.js).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId, pendingClips, setClipApproval } from "../edit.js";
import { decode, segAt, layoutOf, CORNER, VOL, clipEnd } from "../layers.js";
import { VideoSource, audioOf, drawVideo, supported as videoSupported } from "../video.js";
import { $, fmtT, el, secs } from "./util.js";

export function install(E) {
  const { ctx, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const close = (...a) => E.close(...a);
  const curSeg = (...a) => E.curSeg(...a);
  const find = (...a) => E.find(...a);
  const flash = (...a) => E.flash(...a);
  const goOn = (...a) => E.goOn(...a);
  const open = (...a) => E.open(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const remix = (...a) => E.remix(...a);
  const seek = (...a) => E.seek(...a);
  const seekOut = (...a) => E.seekOut(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);
  const whole = (...a) => E.whole(...a);

  // Clips Claude suggested (approved: false): shown with ⏳, left out of the render until the user decides.
  const slotMid = (c) => (c.start ? E.S.edit.bg0vid || E.S.edit.bg0img : c.item.vid || c.item.img);
  function pendingField(mid) {
    const c = pendingClips(E.S.edit).find((x) => slotMid(x) === mid), src = c?.lib && E.S.edit.sources.find((x) => x.lib === c.lib);
    const name = src ? [src.title, src.credit || src.channel].filter(Boolean).join(" · ") : c?.lib || "קליפ";
    const decide = (ok) => () => {
      const before = snap();
      if (!setClipApproval(E.S.edit, mid, ok)) return;
      changed(before);
      if (E.S.sel && !find(E.S.sel)) select(null); else sheet();
      flash(ok ? "✓ הקליפ אושר ונכנס לסרטון." : "✕ הקליפ הוצא מהעריכה.");
    };
    return [el("p", "ed-pend", `⏳ קליפ ש-Claude הציע: ${name}. הוא לא ייכנס לסרטון בלי אישור.`),
            buttons("", [["✓ אשר", decide(true), "main"], ["✕ דחה", decide(false), "danger"]])];
  }
  ui.pending.onclick = () => {
    if (!E.S || E.S.rendering) return;
    const c = pendingClips(E.S.edit)[0];
    if (!c) return;
    pause();
    if (c.start) seek(0, true);
    else if (E.S.edit.bg.includes(c.item)) seek(c.item.t + 1, true); // a pop-up image: select() shows it
    select(c.start ? "bg0" : c.item.id);
  };
  // the pending clip on screen now (the preview shows a badge on it)
  function pendingShown() {
    const cur = curSeg();
    if (cur.approved === false && (cur.vid || cur.img)) return true;
    return E.S.edit.media.some((m) => m.approved === false && E.S.tv >= m.t && E.S.tv <= m.t + m.dur);
  }

  // ---- images (layers.js) ------------------------------------------------------------------------------------------
  // Picked from the phone, kept in IndexedDB ("media:<id>", never uploaded), decoded once into E.S.bmp.
  const thumbOf = (bmp) => {
    const c = document.createElement("canvas"), s = 64 / Math.max(bmp.width, bmp.height);
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext("2d").drawImage(bmp.frames ? bmp.frames[0] : bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  };
  async function loadMedia(ids) {
    for (const id of ids) {
      if (E.S.bmp.has(id) || E.S.videos.has(id)) continue;
      let m = null;
      try { m = await ctx.media.get(id); } catch (e) { console.warn("media", id, e); }
      if (m?.kind === "video") { await loadVideo(id, m.blob); continue; }
      if (m?.kind === "audio") continue; // a music file of the user's: loadTrack
      let bmp = null;
      try { if (m?.blob) bmp = await decode(m.blob); } catch (e) { console.warn("media", id, e); }
      E.S.bmp.set(id, bmp);
      if (bmp) E.S.thumbs.set(id, thumbOf(bmp));
    }
  }
  // A background video (video.js): the source (exact frames), a thumbnail of its first frame, its sound (in the
  // background; the mix follows). -> the source, or throws (the reason in e.message, see videoError).
  async function loadVideo(id, blob) {
    const s0 = E.S;
    let src = null;
    try {
      if (!blob) throw new Error("missing");
      src = await VideoSource.open(blob);
      const f = await src.frameAt(0), c = document.createElement("canvas"), k = 64 / Math.max(src.w, src.h);
      c.width = Math.max(1, Math.round(src.w * k)); c.height = Math.max(1, Math.round(src.h * k));
      const g = c.getContext("2d");
      drawVideo(g, f, src.rot, 0, 0, c.width, c.height);
      if (E.S !== s0) { src.close(); return null; }
      E.S.thumbs.set(id, c.toDataURL("image/png"));
      E.S.videos.set(id, src);
    } catch (e) {
      console.warn("video", id, e);
      src?.close();
      if (E.S === s0) E.S.videos.set(id, null);
      throw e;
    }
    if (src.audio) {
      const sr = E.S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
      audioOf(blob, sr).then((buf) => { if (E.S === s0 && E.S.videos.get(id) === src) { E.S.sounds.set(id, buf); E.S.mixKey = null; remix(); } });
    }
    return src;
  }
  const videoError = (e) => {
    const m = String(e?.message || "");
    if (m === "no-decoder") return "הדפדפן הזה לא יודע לפענח וידאו (WebCodecs). לפתוח את הדף ב-Chrome מעודכן.";
    if (m === "not-mp4" || m === "no-video") return "לא הצלחתי לקרוא את הווידאו. לבחור קובץ MP4 או MOV (כמו שהטלפון מצלם).";
    if (m.startsWith("codec:")) return `הטלפון לא יודע לפענח את הווידאו הזה (${m.slice(6)}). לבחור וידאו קטן יותר, עד 1080p, ב-H.264.`;
    return "לא הצלחתי לפתוח את הווידאו.";
  };
  // Opens the phone's picker -> {id, type} of the new media, or null (cancelled / unreadable / no room).
  function pickImage() {
    return new Promise((resolve) => {
      const inp = ui.pick;
      inp.value = "";
      inp.onchange = async () => { inp.onchange = inp.oncancel = null; const f = inp.files?.[0]; resolve(f ? await addMedia(f) : null); };
      inp.oncancel = () => { inp.onchange = inp.oncancel = null; resolve(null); };
      inp.click();
    });
  }
  async function addMedia(file) {
    if (!E.S) return null;
    ctx.say("טוען תמונה…");
    let bmp;
    try { bmp = await decode(file); } catch (e) {
      console.warn(e); ctx.say("לא הצלחתי לפתוח את התמונה. לבחור JPG או PNG.", true); return null;
    }
    const id = newId();
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, w: bmp.width, h: bmp.height, at: Date.now() }); }
    catch (e) { console.error(e); bmp.close(); ctx.say("לא הצלחתי לשמור את התמונה בטלפון (אין מקום?).", true); return null; }
    if (!E.S) { bmp.close(); return null; }
    E.S.bmp.set(id, bmp); E.S.thumbs.set(id, thumbOf(bmp));
    // v38: an animated GIF / WebP plays (layers.js Anim); a GIF that is still one picture here = no animation support
    const gif = /gif/i.test(file.type) && !bmp.frames;
    ctx.say(gif ? "GIF נכנס כתמונה (הפריים הראשון)." : "");
    if (gif) setTimeout(() => ctx.say(""), 3000);
    return { id, type: file.type || "" };
  }
  // The "תמונה" row of a panel: pick / replace (and for a background, remove).
  function imageField(it, removable) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", "תמונה"), row);
    const b = el("button", "", it.img ? "🖼 החלף תמונה" : "🖼 בחר תמונה");
    b.onclick = async () => {
      pause();
      const got = await pickImage();
      if (!got || !E.S) return;
      const before = snap(); it.img = got.id; changed(before); sheet();
    };
    row.append(b);
    if (removable && it.img) {
      const x = el("button", "", "✕ בלי תמונה");
      x.onclick = () => { const before = snap(); it.img = undefined; it.fit = undefined; it.kb = undefined; changed(before); sheet(); };
      row.append(x);
    }
    if (it.img && !E.S.bmp.get(it.img)) row.append(el("span", "ed-warn", "⚠ התמונה לא נמצאה בטלפון"));
    return wrap;
  }
  // ---- background video (version 8, video.js) -----------------------------------------------------------------
  function pickVideo() {
    return new Promise((resolve) => {
      const inp = ui.pickVid;
      inp.value = "";
      inp.onchange = async () => { inp.onchange = inp.oncancel = null; const f = inp.files?.[0]; resolve(f ? await addVideo(f) : null); };
      inp.oncancel = () => { inp.onchange = inp.oncancel = null; resolve(null); };
      inp.click();
    });
  }
  async function addVideo(file) {
    if (!E.S) return null;
    if (!videoSupported()) { ctx.say(videoError(new Error("no-decoder")), true); return null; }
    ctx.say("טוען וידאו…");
    const id = newId();
    let src;
    try { src = await loadVideo(id, file); } catch (e) { ctx.say(videoError(e), true); E.S?.videos.delete(id); return null; }
    if (!src || !E.S) return null;
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, kind: "video", w: src.w, h: src.h, ms: Math.round(src.ms), at: Date.now() }); }
    catch (e) { console.error(e); src.close(); E.S.videos.delete(id); ctx.say("לא הצלחתי לשמור את הווידאו בטלפון (אין מקום?). לנסות וידאו קצר יותר.", true); return null; }
    const notes = [];
    if (src.big) notes.push(`וידאו גדול (${src.w}×${src.h}): הרנדר יהיה איטי יותר. עדיף עד 1080p.`);
    if (src.hdr) notes.push("הווידאו ב-HDR: הצבעים עלולים לצאת שטוחים או דהויים. עדיף לצלם בלי HDR.");
    E.S.notes.set(id, notes);
    ctx.say(notes.join(" "));
    if (notes.length) setTimeout(() => ctx.say(""), 6000);
    return { id, src };
  }
  // The "וידאו" row of a background panel: pick / replace / remove.
  function videoField(it) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", "וידאו"), row);
    const b = el("button", "", it.vid ? "🎬 החלף וידאו" : "🎬 בחר וידאו");
    b.onclick = async () => {
      pause();
      const got = await pickVideo();
      if (!got || !E.S) return;
      const before = snap();
      it.vid = got.id; it.vfrom = 0; it.vto = undefined; it.vend = undefined; it.img = undefined; it.kb = undefined;
      if (!it.layout) it.layout = "full";
      if (it.vol === undefined) it.vol = VOL;
      changed(before); sheet();
    };
    row.append(b);
    if (it.vid) {
      const x = el("button", "", "✕ בלי וידאו");
      x.onclick = () => { const before = snap(); for (const k of ["vid", "vfrom", "vto", "vend", "layout", "vol", "vx", "vy", "vw", "fit", "lib", "approved"]) it[k] = undefined; changed(before); sheet(); };
      row.append(x);
    }
    return wrap;
  }
  function videoOptions(it) {
    const src = E.S.videos.get(it.vid), out = [];
    if (!src) { out.push(el("p", "ed-warn", "⚠ הווידאו לא נמצא בטלפון (או שלא נפתח). לבחור אותו שוב.")); return out; }
    const info = `${fmtT(src.ms).replace(/\.\d$/, "")} · ${src.w}×${src.h}${src.audio ? "" : " · בלי קול"}`;
    out.push(el("p", "ed-tip", info));
    for (const n of E.S.notes.get(it.vid) || []) out.push(el("p", "ed-warn", n));
    out.push(chips("פריסה", [["full", "מלא"], ["split", "מפוצל (וידאו למעלה)"], ["corner", "בפינה"]], layoutOf(it), (v) => {
      it.layout = v;
      if (v === "corner") for (const k of ["vx", "vy", "vw"]) it[k] ??= CORNER[k];
    }));
    if (layoutOf(it) !== "corner") out.push(chips("התאמה", [["cover", "ממלא"], ["contain", "כולו"]], it.fit === "contain" ? "contain" : "cover", (v) => { it.fit = v; }));
    else out.push(el("p", "ed-tip", "גוררים את חלון הווידאו על המסך, וצובטים בשתי אצבעות כדי לשנות את הגודל."));
    // the trim (version 9): where in the video the clip starts and ends; the slider moves the playhead to that frame
    const max = Math.max(100, Math.floor(src.ms / 100) * 100), seg = segAt(E.S.edit, it.t), segEnd = seg.end === Infinity ? E.S.dur : seg.end;
    // the video plays on the output clock (version 21): the segment's start and end where they play
    const oa = span(it.t, it.t)[0], ob = segEnd >= E.S.dur ? outDur() : span(segEnd, segEnd)[0];
    const show = (v) => { if (!E.S.playing) seekOut(Math.min(ob, Math.max(oa, oa + v - (it.vfrom || 0))), true); };
    const from = slider("מאיפה בווידאו", 0, max, 100, it.vfrom || 0, (v) => {
      it.vfrom = Math.min(v, (it.vto ?? max) - 100); show(it.vfrom);
    }, null, (v) => fmtT(Math.min(v, (it.vto ?? max) - 100)));
    const to = slider("עד איפה בווידאו", 0, max, 100, Math.min(it.vto ?? max, max), (v) => {
      v = Math.max(v, (it.vfrom || 0) + 100);
      it.vto = v >= max ? undefined : v; show(v - 1);
    }, null, (v) => (v >= max ? "עד הסוף" : fmtT(Math.max(v, (it.vfrom || 0) + 100))));
    for (const w of [from, to]) w.querySelector("input").addEventListener("change", () => E.S && sheet());
    out.push(from, to);
    const clip = clipEnd(it, src.ms) - (it.vfrom || 0), room = ob - oa;
    out.push(el("p", "ed-tip", `אורך הקטע מהווידאו: ${secs(clip)} ש׳` + (clip < room - 50 ? `, והקטע ברצועה ארוך יותר (${secs(room)} ש׳).` : ".")));
    if (clip < room - 50) out.push(chips("כשהקטע נגמר", [["freeze", "התמונה האחרונה נשארת"], ["hide", "הווידאו נעלם"]],
      it.vend === "hide" ? "hide" : "freeze", (v) => { it.vend = v === "hide" ? "hide" : undefined; }));
    // cut at the playhead: a new segment from there that goes on with the same video; its start can then skip ahead
    const cutRow = el("div", "ed-field"), cutChips = el("div", "chips"), cut = el("button", "", "✂ חתוך כאן");
    cut.onclick = () => { // the playhead can move after the panel opened, so it is checked on the tap
      pause();
      const t = Math.round(E.S.tv), now = curSeg();
      if (now.id !== it.id || t <= it.t + 100 || t >= segEnd - 100) { ctx.say("קודם להזיז את הסמן לנקודה בתוך הקטע הזה, ואז ✂.", true); return; }
      const before = snap(), b = goOn(it, t);
      E.S.edit.bg.push(b); changed(before); select(b.id);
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

  ui.addImg.onclick = async () => {
    if (!E.S || E.S.rendering) return;
    pause();
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500)));
    const got = await pickImage();
    if (!got || !E.S) return;
    addImagePop(got, t);
  };
  function addImagePop(got, t, at = {}) {
    const bmp = E.S.bmp.get(got.id), before = snap();
    // as wide as 60% of the frame, but no taller than half of it
    const w = Math.min(0.6, 0.5 * (16 / 9) * bmp.width / bmp.height);
    // PNG/WebP/GIF are often cut-outs with a transparent background: no sticker frame around them by default
    const style = /png|gif|webp/i.test(got.type) ? "plain" : "sticker";
    const m = { id: newId(), t, dur: Math.max(500, Math.min(2000, E.S.dur - t)), img: got.id, x: 0.5, y: 0.45,
                w: Math.round(w * 100) / 100, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, style, layer: "front", ...at };
    E.S.edit.media.push(m); changed(before); select(m.id);
  }

  // ---- pop-up video (version 16): a media item with vid; its picture settings are the image's (sheet) -----------
  // item: {id, t, dur, vid, vfrom, vto?, vol, x, y, w, rot, anim, style, layer, lib?, approved?}
  function popFields(it) {
    const src = E.S.videos.get(it.vid);
    if (!src) return [el("p", "ed-warn", "⚠ הווידאו לא נמצא בטלפון (או שלא נפתח). אפשר למחוק ולהוסיף שוב מ-📚 מדיה.")];
    const max = Math.max(100, Math.floor(src.ms / 100) * 100), out = [];
    out.push(el("p", "ed-tip", `${fmtT(src.ms)} · ${src.w}×${src.h}${src.audio ? "" : " · בלי קול"}`));
    const whole = Math.round(Math.max(500, Math.min(clipEnd(it, src.ms) - (it.vfrom || 0), E.S.dur - it.t)));
    out.push(chips("משך", [[2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"], [whole, "כל הקטע"]], it.dur, (v) => { it.dur = v; }));
    const show = (v) => { if (!E.S.playing) seek(Math.min(it.t + it.dur, Math.max(it.t + 320, it.t + v - (it.vfrom || 0))), true); };
    const from = slider("מאיפה בווידאו", 0, max, 100, it.vfrom || 0, (v) => {
      it.vfrom = Math.min(v, (it.vto ?? max) - 100); show(it.vfrom);
    }, null, (v) => fmtT(Math.min(v, (it.vto ?? max) - 100)));
    const to = slider("עד איפה בווידאו", 0, max, 100, Math.min(it.vto ?? max, max), (v) => {
      v = Math.max(v, (it.vfrom || 0) + 100);
      if (v >= max) delete it.vto; else it.vto = v;
      show(v - 1);
    }, null, (v) => (v >= max ? "עד הסוף" : fmtT(Math.max(v, (it.vfrom || 0) + 100))));
    for (const w of [from, to]) w.querySelector("input").addEventListener("change", () => E.S && sheet());
    out.push(from, to);
    const clip = clipEnd(it, src.ms) - (it.vfrom || 0);
    if (clip < it.dur - 50) out.push(el("p", "ed-tip", `הקטע מהווידאו ${secs(clip)} ש׳: אחריו התמונה האחרונה נשארת.`));
    if (src.audio) out.push(slider("עוצמת הקול", 0, 100, 5, Math.round((it.vol ?? VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`));
    return out;
  }
  // a credit for the caption (edit.sources), once per library item
  function credit(entry) {
    if (!entry.url || E.S.edit.sources.some((x) => x.lib === entry.lib)) return;
    E.S.edit.sources.push(Object.fromEntries(Object.entries(entry).filter(([, v]) => v)));
  }
  // A new pop-up at the playhead (the video already loaded as media id mid). extra = {lib?, approved?}; src_ = credit.
  function addPop(mid, src, extra = {}, entry = null) {
    const t = Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 500))), before = snap();
    const w = Math.min(0.7, 0.45 * (16 / 9) * src.w / src.h); // at most 70% of the width, about 45% of the height
    const m = { id: newId(), t, dur: Math.round(Math.max(500, Math.min(5000, src.ms, E.S.dur - t))), vid: mid, vfrom: 0, vol: VOL,
                x: 0.5, y: 0.3, w: Math.round(w * 100) / 100, rot: 0, anim: "pop", idle: "float", idleAmt: 0.5, style: "sticker", layer: "front", ...extra };
    E.S.edit.media.push(m);
    if (entry) credit(entry);
    changed(before); select(m.id);
  }

  Object.assign(E, { slotMid, pendingField, pendingShown, thumbOf, loadMedia, loadVideo, videoError, pickImage, addMedia, imageField, pickVideo, addVideo, videoField, videoOptions, addImagePop, popFields, credit, addPop });
}
