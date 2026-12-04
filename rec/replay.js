// "נגן מחדש" (docs/rec/takes.md): drive Eliran from a performance file instead of the camera. Same mapping path as live
// (a fresh FaceRig restored to the take's start state, fed the recorded detections at their times); the mic audio plays
// in sync, with the current voice (voice.js). The framing can be changed; "הקלט לוידאו חדש" records the replay to a
// new take. app.js calls tick() from the page loop while a replay is open.
import { $, fmt, stamp } from "./ui.js";
import { FaceRig } from "./mapping.js";
import { BodyRig } from "./body.js";
import { readTake, createReplay } from "./take.js";
import { startRecording, pickType } from "./recorder.js";
import { processVoice } from "./voice.js";

const LEAD_MS = 150; // start a little ahead so the audio can be scheduled exactly

// ctx: {stage, view (the WebGL canvas), getBody(), getAudio() -> AudioContext, voiceSettings, say(text, bad),
//       hideMain(), restoreMain(), storeTake(rec), openResult(rec), trace(src, rig, t)}
export function createReplayer(ctx) {
  const { stage, say } = ctx;
  const ui = { bar: $("replay-bar"), title: $("rp-title"), again: $("rp-again"), rec: $("rp-rec"), stop: $("rp-stop"), dot: $("rec-dot") };
  let rp = null;

  async function start(t) {
    if (!stage.vrm) return;
    stop();
    say("טוען את הביצוע…");
    let data;
    try { data = await readTake(t.perf); } catch (e) { console.error(e); say("קובץ הביצוע לא נקרא.", true); return; }
    rp = { t, data, rig: new FaceRig(stage.vrm), replay: null, p0: null, tv: 0, buffer: null, src: null, dest: null, recCtl: null };
    if (data.audio) {
      try {
        const actx = ctx.getAudio();
        await actx.resume();
        rp.buffer = await processVoice(await actx.decodeAudioData(await data.audio.arrayBuffer()), ctx.voiceSettings);
        rp.dest = actx.createMediaStreamDestination();
      } catch (e) { console.warn("replay audio", e); rp.buffer = null; }
    }
    window.__rec.replayHeader = data.header;
    ctx.getBody()?.reset();
    say("");
    ctx.hideMain();
    ui.bar.hidden = false;
    play(false);
  }
  function play(recording) {
    if (!rp) return;
    rp.src?.stop(); rp.src = null;
    rp.replay = createReplay(rp.data, rp.rig, { onUpdate: (t) => ctx.trace("replay", rp.rig, t) });
    rp.ended = false;
    const now = performance.now();
    rp.p0 = now + LEAD_MS;
    const actx = rp.buffer ? ctx.getAudio() : null;
    if (actx) {
      // Map the page clock to the audio clock. Recording: the stream gets samples as they are processed (currentTime);
      // listening: what is heard is the output (getOutputTimestamp).
      const ts = !recording && actx.getOutputTimestamp ? actx.getOutputTimestamp() : null;
      const ctxNow = ts?.contextTime ?? actx.currentTime, perfNow = ts?.performanceTime || now;
      const c0 = ctxNow + (rp.p0 - perfNow) / 1000;
      const when = c0 + (rp.data.header.audio?.startMs ?? 0) / 1000;
      const src = actx.createBufferSource();
      src.buffer = rp.buffer;
      src.connect(actx.destination);
      if (rp.dest) src.connect(rp.dest);
      if (when >= actx.currentTime) src.start(when); else src.start(actx.currentTime, actx.currentTime - when);
      rp.src = src;
    }
    paint();
  }
  function paint() {
    if (!rp?.replay) return; // still loading the file
    ui.title.textContent = `${rp.recCtl ? "● מקליט" : "▶ מנגן מחדש"}: ${rp.t.name} · ${fmt(Math.min(rp.tv, rp.replay.durationMs))} / ${fmt(rp.replay.durationMs)}`;
    ui.again.disabled = ui.rec.disabled = !!rp.recCtl;
    ui.rec.textContent = rp.recCtl ? "מקליט…" : "● הקלט לוידאו חדש";
  }
  setInterval(() => rp && paint(), 250);
  ui.again.onclick = () => play(false);
  ui.rec.onclick = () => {
    if (!rp || rp.recCtl || pickType() === null) return;
    const track = rp.dest?.stream.getAudioTracks()[0] ?? null;
    try {
      rp.recCtl = startRecording(ctx.view, track, { maxMs: rp.data.header.durationMs + 5000 });
    } catch (e) { console.error(e); say("ההקלטה נכשלה בדפדפן הזה.", true); return; }
    ui.dot.hidden = false; ui.dot.textContent = "● הפעלה מחדש";
    play(true);
  };
  ui.stop.onclick = () => { if (rp?.recCtl) endRecording(); else stop(); };
  function endRecording() {
    if (!rp?.recCtl || rp.finishing) return;
    rp.finishing = true;
    rp.recCtl.stop();
    finishRecording();
  }
  // Called from tick() once the replay passed its end.
  function ended() {
    if (rp.ended) return;
    rp.ended = true;
    endRecording();
    paint();
  }
  async function finishRecording() {
    const ctl = rp.recCtl, src = rp.t;
    try {
      const out = await ctl.done;
      const at = Date.now();
      const rec = {
        id: String(at), name: `${src.name} (מחדש)`.slice(0, 60), base: `eliran-${stamp(new Date(at))}-replay`, at, ms: out.ms,
        kind: "replay", from: src.id, video: out.video.blob, videoType: out.video.type, perf: src.perf, dets: src.dets, audio: src.audio,
      };
      await ctx.storeTake(rec);
      stop();
      ctx.openResult(rec);
    } catch (e) {
      console.error(e);
      say("ההקלטה נכשלה בדפדפן הזה.", true);
      if (rp) { rp.recCtl = null; paint(); }
    } finally {
      ui.dot.hidden = true;
    }
  }
  function stop() {
    if (!rp) return;
    if (rp.recCtl) { const c = rp.recCtl; rp.recCtl = null; c.stop(); }
    rp.src?.stop();
    rp = null;
    ui.bar.hidden = true;
    ctx.restoreMain();
  }
  // One page-loop frame: the file drives the rig (the camera is not read), then the body.
  function tick(now, dt) {
    rp.tv = rp.p0 == null ? -1e9 : now - rp.p0;
    rp.replay?.feed(rp.tv);
    if (rp.replay && rp.tv > rp.replay.durationMs) ended();
    rp.rig.apply(dt, rp.tv);
    const body = ctx.getBody();
    if (body) { body.update(BodyRig.input(rp.rig), rp.tv); body.write(); }
  }

  return { start, stop, tick, get active() { return !!rp; }, get state() { return rp; } };
}
