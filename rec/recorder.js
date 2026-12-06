// Recording: the canvas (captureStream) + an audio track -> MediaRecorder (docs/phone_recording.md, "Recording").
// MP4 when the browser can make it (newer Android Chrome; Instagram takes it as is), otherwise WebM.
// A live take also records the mic alone (a second MediaRecorder) for the performance file (take.js).

const TYPES = [
  "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

// The canvas track of the running recording. The loop calls frameDrawn() right after each render, so the video
// gets exactly the frames that were drawn, each once, at its real time (a fixed captureStream(30) against a
// ~40 fps render gave uneven 33/66 ms frames: the judder seen on the phone, 25.11).
let liveTrack = null;
export function frameDrawn() { liveTrack?.requestFrame?.(); }

export function pickType() {
  if (typeof MediaRecorder === "undefined") return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}
const pickAudioType = () => AUDIO_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";

function collect(rec, fallbackType) {
  const chunks = [];
  let startAt = null;
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstart = () => { startAt = performance.now(); };
  return new Promise((resolve, reject) => {
    rec.onerror = (e) => reject(e.error || new Error("recorder-error"));
    rec.onstop = () => {
      const type = rec.mimeType || fallbackType;
      resolve({ blob: new Blob(chunks, { type }), type, startAt });
    };
  });
}

// Starts recording at once. Returns {t0, stop(), done}: t0 = performance.now() when both recorders were started (the
// time base of the performance file), stop() ends the take, done resolves
// {video: {blob, type, startMs}, audio: {blob, type, startMs} | null, ms}. startMs = the recorder's own start event
// relative to t0. Stops by itself after maxMs. onTick(elapsedMs) ~4 times a second.
// Version 19, recording in segments: pause() / resume() pause both recorders (Chrome leaves the paused time out of
// the files, checked 06.12: 2 s + 2.5 s paused + 2 s = 3.96 s of audio, no gap), so the take is one clock that does
// not run while paused: toTake(now) = page time -> take time, elapsed() = recorded ms (maxMs counts that), and
// drop() (while paused) marks the last segment as a thrown-away take ("↺ שוב"). done also gives {segments, drops}.
// separateAudio: also record an audio track alone (live takes; a replay re-record already has its audio in the file):
// rawTrack when given (the mic before the voice changer, so the voice can be changed later), else audioTrack.
export function startRecording(canvas, audioTrack, { maxMs, onTick, separateAudio = false, rawTrack = null } = {}) {
  const type = pickType();
  if (type === null) throw new Error("no-recorder");
  // captureStream(0) = only on requestFrame(); where requestFrame is missing, captureStream() takes a frame
  // whenever the canvas changes, which is also one per render.
  let stream = canvas.captureStream(0);
  let track = stream.getVideoTracks()[0];
  if (typeof track?.requestFrame !== "function") { track?.stop(); stream = canvas.captureStream(); track = null; }
  if (audioTrack) stream.addTrack(audioTrack.clone());
  const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 128_000 });
  const videoDone = collect(rec, type || "video/webm");

  let arec = null, aStream = null, audioDone = Promise.resolve(null);
  const sepTrack = rawTrack || audioTrack;
  if (separateAudio && sepTrack) {
    const at = pickAudioType();
    aStream = new MediaStream([sepTrack.clone()]);
    arec = new MediaRecorder(aStream, { ...(at ? { mimeType: at } : {}), audioBitsPerSecond: 128_000 });
    audioDone = collect(arec, at || "audio/webm");
  }

  const t0 = performance.now();
  liveTrack = track;
  rec.start(1000);
  arec?.start(1000);
  let ended = false, stopAt = null, pausedMs = 0, pausedAt = null, resumedAt = t0, segStart = 0;
  const segments = [], drops = [];
  const elapsed = () => ((pausedAt ?? stopAt ?? performance.now()) - t0 - pausedMs);
  // A loop frame's rAF time can be a little before the click that resumed: never before the resume point.
  const toTake = (now) => Math.max(now, resumedAt) - t0 - pausedMs;
  const max = maxMs ?? 90_000;
  const tick = setInterval(() => onTick?.(elapsed()), 250);
  let cap = setTimeout(() => stop(), max);
  function pause() {
    if (ended || pausedAt != null) return false;
    pausedAt = performance.now();
    clearTimeout(cap);
    liveTrack = null;
    try { rec.pause(); arec?.pause(); } catch (e) { console.warn("pause", e); }
    segments.push({ from: segStart, to: elapsed() });
    return true;
  }
  function resume() {
    if (ended || pausedAt == null) return false;
    const now = performance.now();
    pausedMs += now - pausedAt; pausedAt = null; resumedAt = now;
    segStart = elapsed();
    cap = setTimeout(() => stop(), Math.max(0, max - segStart));
    try { rec.resume(); arec?.resume(); } catch (e) { console.warn("resume", e); }
    liveTrack = track;
    return true;
  }
  // While paused: the last segment becomes a thrown-away take (its data stays in the file; the editor leaves it out).
  function drop() {
    if (pausedAt == null) return null;
    const last = [...segments].reverse().find((s) => !drops.some((d) => d.from === s.from));
    if (!last || last.to - last.from < 1) return null;
    drops.push({ ...last });
    return last;
  }
  function stop() {
    if (ended) return;
    if (pausedAt == null) segments.push({ from: segStart, to: elapsed() });
    else { pausedMs += performance.now() - pausedAt; pausedAt = null; }
    ended = true;
    stopAt = performance.now();
    clearInterval(tick); clearTimeout(cap);
    liveTrack = null;
    if (rec.state !== "inactive") rec.stop();
    if (arec && arec.state !== "inactive") arec.stop();
  }
  const done = Promise.all([videoDone, audioDone]).then(([v, a]) => {
    stream.getTracks().forEach((t) => t.stop()); // the clones and the canvas track; the live mic stays on
    aStream?.getTracks().forEach((t) => t.stop());
    const rel = (x) => (x.startAt == null ? null : x.startAt - t0);
    return {
      video: { blob: v.blob, type: v.type, startMs: rel(v) },
      audio: a && a.blob.size ? { blob: a.blob, type: a.type, startMs: rel(a) } : null,
      ms: (stopAt ?? performance.now()) - t0 - pausedMs,
      segments: segments.filter((s) => s.to - s.from >= 1), drops,
    };
  }).catch((e) => { stop(); throw e; });
  return { t0, stop, done, pause, resume, drop, toTake, elapsed, get paused() { return pausedAt != null; },
           get segments() { return segments; }, get drops() { return drops; } };
}
