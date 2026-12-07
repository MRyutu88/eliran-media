// The editor (editor.js), music (version 16, music.js).
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId } from "../edit.js";
import { track } from "../seq.js";
import { addMusic, MUSIC_VOL, MUSIC_DUCK, DUCKS } from "../music.js";
import { audioOf } from "../video.js";
import { $, fmtT, el } from "./util.js";

export function install(E) {
  const { ctx, ui } = E;
  const buttons = (...a) => E.buttons(...a);
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const credit = (...a) => E.credit(...a);
  const loadTrack = (...a) => E.loadTrack(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const select = (...a) => E.select(...a);
  const sheet = (...a) => E.sheet(...a);
  const slider = (...a) => E.slider(...a);
  const snap = (...a) => E.snap(...a);

  // ---- music (version 16, music.js) --------------------------------------------------------------------------------
  function setMusic(track, from = null) {
    const before = snap(), cur = E.S.edit.music;
    E.S.edit.sources = E.S.edit.sources.filter((x) => !String(x.lib || "").startsWith("music:"));
    E.S.edit.music = { track, vol: cur?.vol ?? MUSIC_VOL, duck: cur?.duck ?? MUSIC_DUCK };
    if (from?.source) credit({ title: from.title, url: from.source, credit: from.credit, license: from.license, lib: "music:" + track });
    changed(before); sheet();
  }
  function pickAudio() {
    const inp = ui.pickAudio;
    inp.value = "";
    inp.onchange = () => { inp.onchange = null; if (inp.files?.[0]) useAudio(inp.files[0]); };
    inp.click();
  }
  async function useAudio(f) {
      const s0 = E.S;
      if (!E.S) return;
      ctx.say("טוען מוזיקה…");
      const ok = await audioOf(f, 48000);
      if (E.S !== s0) return;
      if (!ok) { ctx.say("לא הצלחתי לפתוח את הקובץ. לבחור MP3, M4A או WAV.", true); return; }
      const id = newId();
      try { await ctx.media.put({ id, blob: f, name: f.name.replace(/\.[^.]+$/, ""), type: f.type, kind: "audio", at: Date.now() }); }
      catch (e) { console.error(e); ctx.say("לא הצלחתי לשמור את הקובץ (אין מקום בטלפון?).", true); return; }
      if (E.S !== s0) return;
      ctx.say("");
      setMusic("media:" + id);
  }
  function musicPanel(body) {
    const m = E.S.edit.music, tr = m && E.S.track?.id === m.track ? E.S.track : null;
    body.append(el("p", "ed-tip", "רצועה אחת מתחת לכל הסרטון. היא יורדת כשאלירן מדבר. רק מוזיקה שמותר להשתמש בה ברשתות."));
    if (!E.S.tracks) {
      body.append(el("p", "ed-tip", "טוען את ספריית המוזיקה…"));
      if (!E.S.tracksJob) {
        const s0 = E.S;
        E.S.tracksJob = ctx.tracks.list().catch((e) => { console.warn("tracks", e); return []; }).then((r) => {
          if (E.S !== s0) return;
          E.S.tracks = r; E.S.tracksJob = null;
          if (E.S.sel === "music") sheet();
        });
      }
    } else if (E.S.tracks.length) {
      body.append(buttons("מהספרייה", E.S.tracks.map((t) => [`🎵 ${t.title || t.id}`, () => { pause(); setMusic(t.id, t); }, "", m?.track === t.id])));
    } else body.append(el("p", "ed-tip", "אין עדיין רצועות בספריית המוזיקה של הסטודיו. אפשר לבחור קובץ מהטלפון."));
    body.append(buttons("מהטלפון", [["📂 קובץ מוזיקה", () => { pause(); pickAudio(); }]]));
    if (!m) return;
    if (!tr) body.append(el("p", "ed-tip", "טוען את הרצועה…"));
    else if (!tr.buf) body.append(el("p", "ed-warn", "⚠ המוזיקה לא נמצאה, והסרטון ייצא בלעדיה."),
      buttons("", [["↻ נסה שוב", () => { E.S.trackId = null; loadTrack(); sheet(); }]]));
    else body.append(el("p", "ed-tip", [`🎵 ${tr.title}`, fmtT(tr.ms).replace(/\.\d$/, ""), tr.credit,
      tr.ms < outDur() ? "קצרה מהסרטון, ולכן חוזרת" : ""].filter(Boolean).join(" · ")));
    body.append(
      slider("עוצמה", 0, 100, 1, Math.round((m.vol ?? MUSIC_VOL) * 100), (v) => { m.vol = v / 100; }, ["🔇", "🔊"], (v) => `${v}%`),
      chips("הנמכה כשמדברים", DUCKS, m.duck ?? MUSIC_DUCK, (v) => { m.duck = v; }),
    );
    if (tr?.buf && tr.ms > 2000) body.append(slider("מתחילה מ-", 0, Math.floor((tr.ms - 1000) / 1000) * 1000, 1000, m.from || 0,
      (v) => { if (v) m.from = v; else delete m.from; }, null, (v) => fmtT(v).replace(/\.\d$/, "")));
    body.append(buttons("", [["✕ בלי מוזיקה", () => {
      const before = snap();
      E.S.edit.music = null;
      E.S.edit.sources = E.S.edit.sources.filter((x) => !String(x.lib || "").startsWith("music:"));
      changed(before); sheet();
    }, "danger"]]));
  }
  ui.addMusic.onclick = () => { if (!E.S || E.S.rendering) return; pause(); E.S.tracks = null; select("music"); };
  ui.addLib.onclick = () => { if (!E.S || E.S.rendering) return; pause(); E.S.library = null; E.S.libQ = ""; if (E.S.mw) E.S.mw.forReact = null; select("library"); };

  Object.assign(E, { setMusic, pickAudio, useAudio, musicPanel });
}
