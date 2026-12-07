// The editor (editor.js), sound effects (version 23, sfx.js).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId } from "../edit.js";
import { audioOf } from "../video.js";
import { SOUNDS, SFX_VOL, synth, addSfx, loadSounds, saveSounds, soundName } from "../sfx.js";
import { $, el } from "./util.js";

export function install(E) {
  const { ctx, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const flash = (...a) => E.flash(...a);
  const pause = (...a) => E.pause(...a);
  const pickAudio = (...a) => E.pickAudio(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);

  // ---- title presets and sound effects (version 23, titles.js, sfx.js) -------------------------------------------
  // "🔊 סאונד": a sound at the playhead; its panel picks the sound (each tap plays it), the volume, or a file of the user's.
  let preview = null;
  function hear(snd, vol = SFX_VOL) {
    const ac = ctx.getAudio();
    if (!ac) return;
    ac.resume?.();
    const buf = SOUNDS[snd] ? synth(snd, ac.sampleRate) : E.S?.sfxFiles.get(String(snd).slice(6))?.buf;
    if (!buf) return;
    try { preview?.stop(); } catch { /* done */ }
    const src = ac.createBufferSource(), g = ac.createGain();
    g.gain.value = vol;
    src.buffer = buf; src.connect(g); g.connect(ac.destination); src.start();
    preview = src;
  }
  ui.addSfx.onclick = () => {
    if (!E.S || E.S.rendering) return;
    pause();
    const before = snap(), x = { id: newId(), t: Math.round(Math.min(E.S.tv, Math.max(0, E.S.dur - 100))), snd: "whoosh", vol: SFX_VOL };
    (E.S.edit.sfx ??= []).push(x); changed(before); select(x.id);
    hear(x.snd, x.vol);
  };
  function setSnd(it, snd) { const before = snap(); it.snd = snd; changed(before); sheet(); hear(snd, it.vol ?? SFX_VOL); }
  function sfxPanel(it, body) {
    const mine = loadSounds();
    body.append(
      buttons("סאונד", Object.entries(SOUNDS).map(([k, v]) => [v.name, () => setSnd(it, k), "", it.snd === k])),
      buttons("שלי", [...mine.map((x) => ["🎵 " + x.name, () => setSnd(it, x.id), "", it.snd === x.id]), ["📂 סאונד מהטלפון", () => { pause(); pickSound(it); }]]),
    );
    const f = String(it.snd).startsWith("media:") ? E.S.sfxFiles.get(it.snd.slice(6)) : null;
    if (f && !f.loading && !f.buf) body.append(el("p", "ed-warn", "⚠ קובץ הסאונד לא נמצא בטלפון הזה, והסרטון ייצא בלעדיו."));
    body.append(
      buttons("", [["▶ השמע", () => hear(it.snd, it.vol ?? SFX_VOL)]]),
      slider("עוצמה", 0, 150, 5, Math.round((it.vol ?? SFX_VOL) * 100), (v) => { it.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`),
    );
    if (mine.some((x) => x.id === it.snd)) body.append(buttons("", [["✕ להוציא מהרשימה שלי", () => {
      if (!confirm(`להוציא את "${soundName(it.snd, mine)}" מהרשימה? בסרטונים שכבר יש בהם הוא נשאר.`)) return;
      saveSounds(mine.filter((x) => x.id !== it.snd)); sheet();
    }]]));
    body.append(el("p", "ed-tip", "גוררים את הבלוק בפס \"סאונד\" כדי להזיז אותו. ⇥ לסמן = לשים אותו בנקודת הסמן."));
  }
  // A sound file of the user's: kept in the media store and in the list "שלי" of this device.
  function pickSound(it) {
    const inp = ui.pickAudio;
    inp.value = "";
    inp.onchange = async () => {
      inp.onchange = null;
      const f = inp.files?.[0], s0 = E.S;
      if (!f || !E.S) return;
      const buf = await audioOf(f, E.S.buffer?.sampleRate || ctx.getAudio()?.sampleRate || 48000);
      if (E.S !== s0) return;
      if (!buf) { flash("לא הצלחתי לפתוח את הקובץ. לבחור MP3, M4A או WAV.", true); return; }
      if (buf.duration > 20) { flash("הקובץ ארוך מ-20 שניות. לסאונד קצר; למוזיקה יש 🎵 מוזיקה.", true); return; }
      const id = newId(), name = f.name.replace(/\.[^.]+$/, "").slice(0, 30) || "סאונד";
      try { await ctx.media.put({ id, blob: f, name, type: f.type, kind: "audio", at: Date.now() }); }
      catch (e) { console.error(e); flash("לא הצלחתי לשמור את הקובץ (אין מקום בטלפון?).", true); return; }
      if (E.S !== s0) return;
      saveSounds([...loadSounds(), { id: "media:" + id, name, ms: Math.round(buf.duration * 1000) }]);
      E.S.sfxFiles.set(id, { blob: f, buf, ms: Math.round(buf.duration * 1000) });
      setSnd(it, "media:" + id);
    };
    inp.click();
  }

  Object.assign(E, { hear, setSnd, sfxPanel, pickSound });
}
