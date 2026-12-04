// The editor's pictures and videos (docs/rec/media.md): picked from the phone, kept in IndexedDB ("media:<id>", never
// uploaded, store.js), decoded once per editor session into S.bmp (ImageBitmap) / S.videos (VideoSource, video.js),
// with a small thumbnail for the strip blocks (S.thumbs) and a video's sound for the mix (S.sounds).
import { el } from "./ui.js";
import { newId } from "./edit.js";
import { decode } from "./layers.js";
import { VideoSource, audioOf, drawVideo, supported as videoSupported } from "./video.js";

const thumbOf = (bmp) => {
  const c = document.createElement("canvas"), s = 64 / Math.max(bmp.width, bmp.height);
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
};
const videoError = (e) => {
  const m = String(e?.message || "");
  if (m === "no-decoder") return "הדפדפן הזה לא יודע לפענח וידאו (WebCodecs). לפתוח את הדף ב-Chrome מעודכן.";
  if (m === "not-mp4" || m === "no-video") return "לא הצלחתי לקרוא את הווידאו. לבחור קובץ MP4 או MOV (כמו שהטלפון מצלם).";
  if (m.startsWith("codec:")) return `הטלפון לא יודע לפענח את הווידאו הזה (${m.slice(6)}). לבחור וידאו קטן יותר, עד 1080p, ב-H.264.`;
  return "לא הצלחתי לפתוח את הווידאו.";
};

// E = the editor's services (editor.js): S, ctx, ui, snap, changed, sheet, pause, remix.
export function createMediaKit(E) {
  const { ctx, ui } = E;
  async function load(ids) {
    const S = E.S;
    for (const id of ids) {
      if (S.bmp.has(id) || S.videos.has(id)) continue;
      let m = null;
      try { m = await ctx.media.get(id); } catch (e) { console.warn("media", id, e); }
      if (m?.kind === "video") { await loadVideo(id, m.blob).catch(() => {}); continue; }
      let bmp = null;
      try { if (m?.blob) bmp = await decode(m.blob); } catch (e) { console.warn("media", id, e); }
      S.bmp.set(id, bmp);
      if (bmp) S.thumbs.set(id, thumbOf(bmp));
    }
  }
  // A background video: the source (exact frames), a thumbnail of its first frame, its sound (in the background; the
  // mix follows). -> the source, or throws (the reason in e.message, see videoError).
  async function loadVideo(id, blob) {
    const s0 = E.S;
    let src = null;
    try {
      if (!blob) throw new Error("missing");
      src = await VideoSource.open(blob);
      const f = await src.frameAt(0), c = document.createElement("canvas"), k = 64 / Math.max(src.w, src.h);
      c.width = Math.max(1, Math.round(src.w * k)); c.height = Math.max(1, Math.round(src.h * k));
      drawVideo(c.getContext("2d"), f, src.rot, 0, 0, c.width, c.height);
      if (E.S !== s0) { src.close(); return null; }
      s0.thumbs.set(id, c.toDataURL("image/png"));
      s0.videos.set(id, src);
    } catch (e) {
      console.warn("video", id, e);
      src?.close();
      if (E.S === s0) s0.videos.set(id, null);
      throw e;
    }
    if (src.audio) {
      const sr = s0.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000;
      audioOf(blob, sr).then((buf) => { if (E.S === s0 && s0.videos.get(id) === src) { s0.sounds.set(id, buf); s0.mixKey = null; E.remix(); } });
    }
    return src;
  }
  function pick(inp, add) {
    return new Promise((resolve) => {
      inp.value = "";
      inp.onchange = async () => { inp.onchange = inp.oncancel = null; const f = inp.files?.[0]; resolve(f ? await add(f) : null); };
      inp.oncancel = () => { inp.onchange = inp.oncancel = null; resolve(null); };
      inp.click();
    });
  }
  // The phone's picker -> {id, type} of the new picture, or null (cancelled / unreadable / no room).
  const pickImage = () => pick(ui.pick, addImage);
  async function addImage(file) {
    const S = E.S;
    if (!S) return null;
    ctx.say("טוען תמונה…");
    let bmp;
    try { bmp = await decode(file); } catch (e) {
      console.warn(e); ctx.say("לא הצלחתי לפתוח את התמונה. לבחור JPG או PNG.", true); return null;
    }
    const id = newId();
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, w: bmp.width, h: bmp.height, at: Date.now() }); }
    catch (e) { console.error(e); bmp.close(); ctx.say("לא הצלחתי לשמור את התמונה בטלפון (אין מקום?).", true); return null; }
    if (E.S !== S) { bmp.close(); return null; }
    S.bmp.set(id, bmp); S.thumbs.set(id, thumbOf(bmp));
    const gif = /gif/i.test(file.type);
    ctx.say(gif ? "GIF נכנס כתמונה (הפריים הראשון)." : "");
    if (gif) setTimeout(() => ctx.say(""), 3000);
    return { id, type: file.type || "" };
  }
  // The phone's picker -> {id, src} of the new video, or null.
  const pickVideo = () => pick(ui.pickVid, addVideo);
  async function addVideo(file) {
    const S = E.S;
    if (!S) return null;
    if (!videoSupported()) { ctx.say(videoError(new Error("no-decoder")), true); return null; }
    ctx.say("טוען וידאו…");
    const id = newId();
    let src;
    try { src = await loadVideo(id, file); } catch (e) { ctx.say(videoError(e), true); E.S?.videos.delete(id); return null; }
    if (!src || E.S !== S) return null;
    try { await ctx.media.put({ id, blob: file, name: file.name, type: file.type, kind: "video", w: src.w, h: src.h, ms: Math.round(src.ms), at: Date.now() }); }
    catch (e) { console.error(e); src.close(); S.videos.delete(id); ctx.say("לא הצלחתי לשמור את הווידאו בטלפון (אין מקום?). לנסות וידאו קצר יותר.", true); return null; }
    const notes = [];
    if (src.big) notes.push(`וידאו גדול (${src.w}×${src.h}): הרנדר יהיה איטי יותר. עדיף עד 1080p.`);
    if (src.hdr) notes.push("הווידאו ב-HDR: הצבעים עלולים לצאת שטוחים או דהויים. עדיף לצלם בלי HDR.");
    S.notes.set(id, notes);
    ctx.say(notes.join(" "));
    if (notes.length) setTimeout(() => ctx.say(""), 6000);
    return { id, src };
  }
  // The "תמונה" row of a panel: pick / replace (and for a background, remove).
  function imageField(it, removable) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", "תמונה"), row);
    const b = el("button", "", it.img ? "🖼 החלף תמונה" : "🖼 בחר תמונה");
    b.onclick = async () => {
      E.pause();
      const got = await pickImage();
      if (!got || !E.S) return;
      const before = E.snap(); it.img = got.id; E.changed(before); E.sheet();
    };
    row.append(b);
    if (removable && it.img) {
      const x = el("button", "", "✕ בלי תמונה");
      x.onclick = () => { const before = E.snap(); it.img = undefined; it.fit = undefined; it.kb = undefined; E.changed(before); E.sheet(); };
      row.append(x);
    }
    if (it.img && !E.S.bmp.get(it.img)) row.append(el("span", "ed-warn", "⚠ התמונה לא נמצאה בטלפון"));
    return wrap;
  }
  return { load, pickImage, pickVideo, imageField };
}
