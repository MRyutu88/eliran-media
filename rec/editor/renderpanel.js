// The editor (editor.js), the render sheet and the offline render.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { setClipApproval, withGrads } from "../edit.js";
import { track } from "../seq.js";
import { renderTake, support, SIZES } from "../render.js";
import { $, fmtT, el, secs } from "./util.js";

export function install(E) {
  const { ctx, opts, stage, ui } = E;
  const changed = (...a) => E.changed(...a);
  const chips = (...a) => E.chips(...a);
  const flushSave = (...a) => E.flushSave(...a);
  const loadTrack = (...a) => E.loadTrack(...a);
  const outDur = (...a) => E.outDur(...a);
  const pause = (...a) => E.pause(...a);
  const pendingIds = (...a) => E.pendingIds(...a);
  const snap = (...a) => E.snap(...a);
  const span = (...a) => E.span(...a);

  // ---- render -----------------------------------------------------------------------------------------------------
  let can = null;
  ui.render.onclick = async () => {
    if (!E.S) return;
    pause();
    await flushSave();
    if (!E.S) return;
    ui.rSheet.hidden = false;
    ui.rBar.hidden = true;
    ui.rGo.hidden = false; ui.rGo.disabled = true;
    ui.rNote.textContent = "בודק מה הטלפון יודע לקודד…";
    drawOpts();
    can ??= await support().catch(() => ({ video: false }));
    window.__rec.renderSupport = can;
    if (!can.video) {
      ui.rNote.textContent = "הדפדפן הזה לא יודע לקודד H.264 (WebCodecs), אז אין כאן רנדר. אפשר במקום זה \"↻ נגן מחדש\" ואז \"● הקלט לוידאו חדש\" (בלי העריכה), או לפתוח את הדף ב-Chrome מעודכן.";
      return;
    }
    ui.rGo.disabled = false;
    const np = pendingIds().size;
    // clips Claude placed still wait for approval: say it on the main button, not only in the note (06.12: they
    // were silently missing from the video). The approval is the user's tap; "רנדר בלי הקליפים" leaves them out.
    ui.rGoAll.hidden = !np;
    if (np) ui.rGoAll.textContent = np === 1 ? "✓ אשר את הקליפ ורנדר" : `✓ אשר את ${np} הקליפים ורנדר`;
    ui.rGo.textContent = np ? "רנדר בלי הקליפים" : "התחל רנדר";
    ui.rGo.classList.toggle("main", !np);
    ui.rNote.textContent = (np ? `⏳ ${np === 1 ? "קליפ אחד עוד ממתין" : `${np} קליפים עוד ממתינים`} לאישור ולא ${np === 1 ? "ייכנס" : "ייכנסו"} לסרטון. ` : "") +
      (E.S.edit.cuts.length ? `הסרטון ${fmtT(outDur())} אחרי החיתוך. ` : "") +
      (E.S.buffer ? "" : "אין קול בהקלטה הזאת. ") +
      (E.S.edit.music && E.S.track && !E.S.track.buf ? "⚠ המוזיקה לא נמצאה: הסרטון ייצא בלעדיה. " : "") +
      (E.S.buffer && can.audio !== "aac" ? (can.audio ? "הקול יישמר ב-Opus (אין כאן קידוד AAC). " : "אין כאן קידוד קול: הווידאו ייצא בלי קול. ") : "") +
      "הרנדר עובר פריים אחרי פריים, ולכן יוצא חלק גם בטלפון איטי. צריך להשאיר את הדף פתוח עד הסוף.";
  };
  function drawOpts() {
    ui.rOpts.replaceChildren(
      optChips("גודל", [["720", "720×1280"], ["1080", "1080×1920"]], "size"),
      optChips("פריימים בשנייה", [[30, "30"], [60, "60"]], "fps"),
      optChips("איכות", [[1, "רגילה"], [2, "חדה (×2, איטי יותר)"]], "ss"),
    );
  }
  function optChips(label, values, key) {
    const wrap = el("div", "ed-field"), row = el("div", "chips");
    wrap.append(el("span", "ed-lbl2", label), row);
    for (const [v, text] of values) {
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", String(opts[key] === v));
      b.onclick = () => { if (E.S?.rendering) return; opts[key] = v; drawOpts(); };
      row.append(b);
    }
    return wrap;
  }
  let job = null;
  ui.rCancel.onclick = () => { if (job) job.cancel = true; else ui.rSheet.hidden = true; };
  ui.rGoAll.onclick = () => {
    if (!E.S || E.S.rendering) return;
    const mids = [...pendingIds()];
    if (mids.length) {
      const before = snap();
      for (const mid of mids) setClipApproval(E.S.edit, mid, true);
      changed(before);
    }
    ui.rGo.onclick();
  };
  ui.rGo.onclick = async () => {
    if (!E.S || E.S.rendering) return;
    E.S.rendering = true;
    job = { cancel: false };
    ui.rGo.hidden = true; ui.rGoAll.hidden = true;
    ui.rBar.hidden = false;
    ui.rFill.style.width = "0%";
    ui.rText.textContent = "מתחיל…";
    ui.rCancel.textContent = "בטל רנדר";
    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not critical */ }
    const t0 = performance.now(), src = E.S.rec;
    try {
      await loadTrack(); // a track still on its way from the studio
      const res = await renderTake({
        stage, pose: E.S.pose, edit: E.S.edit, take: E.S.data, voice: ctx.voiceSettings, bitmaps: E.S.bmp, videos: E.S.videos,
        music: E.S.edit.music && E.S.track?.id === E.S.edit.music.track ? E.S.track.blob : null,
        sfxFiles: new Map([...E.S.sfxFiles].filter(([, f]) => f.blob).map(([id, f]) => [id, f.blob])),
        opts: { ...opts, signal: job, onProgress: ({ frame, frames, fps }) => {
          ui.rFill.style.width = `${(100 * frame / frames).toFixed(1)}%`;
          const left = (frames - frame) / Math.max(0.1, fps) * 1000;
          ui.rText.textContent = `פריים ${frame} / ${frames} · ${fps.toFixed(0)} בשנייה · נשאר בערך ${fmtT(left).replace(/\.\d$/, "")}`;
        } },
      });
      const at = Date.now();
      const rec = {
        id: String(at), name: `${src.name} (ערוך)`.slice(0, 60), base: `${src.base}-edit-${SIZES[opts.size][1]}p${res.fps}`, at,
        ms: res.ms, kind: "render", from: src.id, video: res.blob, videoType: "video/mp4", perf: src.perf, dets: src.dets,
        audio: !!res.audio, edit: structuredClone(E.S.edit),
        render: { w: res.w, h: res.h, fps: res.fps, ss: opts.ss, codec: res.codec, audio: res.audio, secs: (performance.now() - t0) / 1000 },
      };
      window.__rec.lastRender = { ...rec.render, bytes: res.blob.size, frames: res.frames, ms: res.ms };
      await ctx.storeTake(rec);
      // the draft is now exported (until it changes again): the takes list moves it out of "טיוטות"
      src.exported = E.S.edit.updated || at;
      src.edit = withGrads(structuredClone(E.S.edit));
      await ctx.putTake(src).catch((e) => console.warn("mark exported", e));
      ui.rSheet.hidden = true;
      ctx.openResult(rec);
    } catch (e) {
      console.error(e);
      if (e?.message === "cancel") ui.rSheet.hidden = true;
      else { ui.rText.textContent = `הרנדר נכשל (${e?.name || "Error"}: ${e?.message || ""}).`; ui.rGo.hidden = false; }
      window.__rec.lastRenderError = String(e?.message || e);
    } finally {
      try { await wake?.release(); } catch { /* released */ }
      job = null;
      if (E.S) E.S.rendering = false;
      ui.rCancel.textContent = "סגור";
      stage.vrm?.springBoneManager?.reset();
    }
  };

  Object.assign(E, { drawOpts, optChips });
}
