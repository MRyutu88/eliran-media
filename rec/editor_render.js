// The editor's "רנדר" sheet (docs/rec/editor.md, "Render"): size / fps / quality, then the take is made offline frame by
// frame (render.js) and stored as a new take; the draft is marked exported.
import { $, el, fmtT } from "./ui.js";
import { renderTake, support, SIZES } from "./render.js";

// E = the editor's services (editor.js): S, ctx, stage, pause, flushSave.
export function createRenderSheet(E) {
  const { ctx, stage } = E;
  const ui = { render: $("ed-render"), sheet: $("render"), opts: $("r-opts"), note: $("r-note"), go: $("r-go"), cancel: $("r-cancel"),
               bar: $("r-bar"), fill: $("r-fill"), text: $("r-text") };
  const opts = { size: "1080", fps: 30, ss: 1 };
  let can = null, job = null;

  ui.render.onclick = async () => {
    if (!E.S) return;
    E.pause();
    await E.flushSave();
    const S = E.S;
    if (!S) return;
    ui.sheet.hidden = false;
    ui.bar.hidden = true;
    ui.go.hidden = false; ui.go.disabled = true;
    ui.note.textContent = "בודק מה הטלפון יודע לקודד…";
    drawOpts();
    can ??= await support().catch(() => ({ video: false }));
    window.__rec.renderSupport = can;
    if (!can.video) {
      ui.note.textContent = "הדפדפן הזה לא יודע לקודד H.264 (WebCodecs), אז אין כאן רנדר. אפשר במקום זה \"↻ נגן מחדש\" ואז \"● הקלט לוידאו חדש\" (בלי העריכה), או לפתוח את הדף ב-Chrome מעודכן.";
      return;
    }
    ui.go.disabled = false;
    ui.note.textContent = (S.buffer ? "" : "אין קול בהקלטה הזאת. ") +
      (S.buffer && can.audio !== "aac" ? (can.audio ? "הקול יישמר ב-Opus (אין כאן קידוד AAC). " : "אין כאן קידוד קול: הווידאו ייצא בלי קול. ") : "") +
      "הרנדר עובר פריים אחרי פריים, ולכן יוצא חלק גם בטלפון איטי. צריך להשאיר את הדף פתוח עד הסוף.";
  };
  function drawOpts() {
    ui.opts.replaceChildren(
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
  ui.cancel.onclick = () => { if (job) job.cancel = true; else ui.sheet.hidden = true; };
  ui.go.onclick = async () => {
    const S = E.S;
    if (!S || S.rendering) return;
    S.rendering = true;
    job = { cancel: false };
    ui.go.hidden = true;
    ui.bar.hidden = false;
    ui.fill.style.width = "0%";
    ui.text.textContent = "מתחיל…";
    ui.cancel.textContent = "בטל רנדר";
    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not critical */ }
    const t0 = performance.now(), src = S.rec;
    try {
      const res = await renderTake({
        stage, pose: S.pose, edit: S.edit, take: S.data, voice: ctx.voiceSettings, bitmaps: S.bmp, videos: S.videos,
        opts: { ...opts, signal: job, onProgress: ({ frame, frames, fps }) => {
          ui.fill.style.width = `${(100 * frame / frames).toFixed(1)}%`;
          const left = (frames - frame) / Math.max(0.1, fps) * 1000;
          ui.text.textContent = `פריים ${frame} / ${frames} · ${fps.toFixed(0)} בשנייה · נשאר בערך ${fmtT(left).replace(/\.\d$/, "")}`;
        } },
      });
      const at = Date.now();
      const rec = {
        id: String(at), name: `${src.name} (ערוך)`.slice(0, 60), base: `${src.base}-edit-${SIZES[opts.size][1]}p${res.fps}`, at,
        ms: res.ms, kind: "render", from: src.id, video: res.blob, videoType: "video/mp4", perf: src.perf, dets: src.dets,
        audio: !!res.audio, edit: structuredClone(S.edit),
        render: { w: res.w, h: res.h, fps: res.fps, ss: opts.ss, codec: res.codec, audio: res.audio, secs: (performance.now() - t0) / 1000 },
      };
      window.__rec.lastRender = { ...rec.render, bytes: res.blob.size, frames: res.frames, ms: res.ms };
      await ctx.storeTake(rec);
      // the draft is now exported (until it changes again): the takes list moves it out of "טיוטות"
      src.exported = S.edit.updated || at;
      src.edit = structuredClone(S.edit);
      await ctx.putTake(src).catch((e) => console.warn("mark exported", e));
      ui.sheet.hidden = true;
      ctx.openResult(rec);
    } catch (e) {
      console.error(e);
      if (e?.message === "cancel") ui.sheet.hidden = true;
      else { ui.text.textContent = `הרנדר נכשל (${e?.name || "Error"}: ${e?.message || ""}).`; ui.go.hidden = false; }
      window.__rec.lastRenderError = String(e?.message || e);
    } finally {
      try { await wake?.release(); } catch { /* released */ }
      job = null;
      S.rendering = false;
      ui.cancel.textContent = "סגור";
      stage.vrm?.springBoneManager?.reset();
    }
  };
}
