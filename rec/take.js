// Performance files ("take", docs/phone_recording.md, "Performance file"): everything needed to drive Eliran again
// exactly as in the live take, without the camera: per face detection the raw MediaPipe blendshapes + head matrix
// (before mapping, so mapping/smoothing can be retuned later), the render frame times, the mapping state at the start,
// the settings and their changes during the take, and the mic audio.
//
// Binary layout, version 1 (all numbers little-endian):
//   0   8 bytes  ASCII "ELIRANPF"
//   8   u32      format version (1)
//   12  u32      N = header length in bytes
//   16  N bytes  header, UTF-8 JSON (see writeTake); header.sections = [{name, offset, bytes}], offsets from file start
//   ... sections, each starting on an 8-byte boundary:
//       "detTime"  Float64[det.count]               detection time, ms since t0 (the take start)
//       "det"      Float32[det.count * det.stride]  per detection: flags (1 = face, 2 = matrix), shapes[header.shapes
//                                                   order], matrix[16] (MediaPipe facialTransformationMatrix, column-major)
//       "render"   Float64[render.count]            render frame times, ms since t0 (one video frame each)
//       "audio"    raw bytes of the mic recording (header.audio.type), when there was a mic
import { MAPPING } from "./mapping.js?v=26";
import { STEP_MS, OUT_LEN } from "./body.js?v=26";
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

const MAGIC = "ELIRANPF", VERSION = 1;
export const EXT = "eliperf";

// Collects a live take. now = the loop's rAF time (the same value given to rig.update).
// clock (version 19, recording in segments): page time -> take time (recorder.js ctl.toTake: the paused time left
// out, so the take is one unbroken clock). The page does not call det/frame while the recording is paused.
export class TakeWriter {
  constructor(t0, rig, info, clock = null) {
    this.t0 = t0;
    this.clock = clock || ((now) => now - t0);
    this.start = rig.snapshot(t0);
    this.info = info;
    this.frames = [];   // {t, shapes|null, matrix|null}
    this.render = [];
    this.events = [];
    this.shapeNames = null;
  }
  det(now, face) {
    const t = this.clock(now);
    if (face && !this.shapeNames) this.shapeNames = Object.keys(face.shapes);
    this.frames.push({ t, shapes: face?.shapes ?? null, matrix: face?.matrix ? Float32Array.from(face.matrix) : null });
  }
  frame(now) { this.render.push(this.clock(now)); }
  // A setting changed during the take. It is placed right after the last detection so a replay applies it in the
  // same order as live (a click handler runs between two loop frames; its clock time can be earlier than the next
  // frame's rAF time). `at` keeps the real clock time.
  event(type, data) {
    const last = this.frames.length ? this.frames[this.frames.length - 1].t : this.start.lastSeen;
    this.events.push({ t: last + 0.001, at: this.clock(performance.now()), type, ...data });
  }

  // -> Blob of the whole file. rec = the recorder result ({video, audio, ms}).
  async finish(rec) {
    const names = this.shapeNames || [];
    const stride = 1 + names.length + 16, n = this.frames.length;
    const detTime = new Float64Array(n), det = new Float32Array(n * stride);
    this.frames.forEach((f, i) => {
      detTime[i] = f.t;
      const o = i * stride;
      det[o] = (f.shapes ? 1 : 0) | (f.matrix ? 2 : 0);
      if (f.shapes) names.forEach((k, j) => { det[o + 1 + j] = f.shapes[k] ?? 0; });
      if (f.matrix) det.set(f.matrix.subarray(0, 16), o + 1 + names.length);
    });
    const render = Float64Array.from(this.render);
    const audioBuf = rec.audio ? new Uint8Array(await rec.audio.blob.arrayBuffer()) : null;
    const header = {
      format: "eliran-performance", version: VERSION, created: new Date().toISOString(),
      timeBase: "ms since t0 = performance.now() when the take's recorders were started",
      durationMs: rec.ms,
      // version 19: the recorded segments ("⏸ השהה" / "● המשך"; contiguous on the take clock, which stops while
      // paused) and the takes thrown away with "↺ שוב" (also segments, left out by the editor: edit.js seedEdit)
      segments: rec.segments || [{ from: 0, to: rec.ms }],
      drops: rec.drops || [],
      shapes: names,
      det: { count: n, stride, layout: "flags, shapes[shapes.length], matrix[16] column-major" },
      render: { count: render.length },
      start: this.start,                 // FaceRig.snapshot(t0): One Euro state, held values, head, calibration, mirror
      settings: this.info.settings,      // at the start: mirror, framing, calibration
      body: this.info.body,              // body.js settings while recording (for reference: replay/render use the current ones)
      voice: this.info.voice,            // voice.js settings while recording (the audio section is the raw mic)
      events: this.events,               // [{t, at, type: "mirror"|"calib"|"frame", ...}]
      mapping: MAPPING,
      model: this.info.model,
      tracker: this.info.tracker,
      stage: this.info.stage,
      video: { type: rec.video.type, startMs: rec.video.startMs },
      audio: rec.audio ? { type: rec.audio.type, startMs: rec.audio.startMs, bytes: audioBuf.length } : null,
      page: "share_site/rec take v1",
    };
    return encodeTake(header, detTime, det, render, audioBuf);
  }
}
// The binary file from its parts (the header gets its section offsets here).
function encodeTake(header, detTime, det, render, audioBuf) {
  const parts = [["detTime", detTime], ["det", det], ["render", render]];
  if (audioBuf) parts.push(["audio", audioBuf]);
  // The header carries the section offsets, which depend on the header length: compute until stable.
  let sections = [], hdr;
  for (let pass = 0; pass < 4; pass++) {
    hdr = new TextEncoder().encode(JSON.stringify({ ...header, sections }));
    let off = align8(16 + hdr.length);
    const next = parts.map(([name, arr]) => { const s = { name, offset: off, bytes: arr.byteLength }; off = align8(off + arr.byteLength); return s; });
    if (JSON.stringify(next) === JSON.stringify(sections)) break;
    sections = next;
  }
  const total = sections.length ? align8(sections.at(-1).offset + sections.at(-1).bytes) : align8(16 + hdr.length);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) out[i] = MAGIC.charCodeAt(i);
  dv.setUint32(8, VERSION, true);
  dv.setUint32(12, hdr.length, true);
  out.set(hdr, 16);
  parts.forEach(([, arr], i) => out.set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), sections[i].offset));
  return new Blob([out], { type: "application/octet-stream" });
}
const align8 = (x) => (x + 7) & ~7;

// Blob/ArrayBuffer -> {header, frames: [{t, face: {shapes, matrix} | null}], render: Float64Array, audio: Blob | null}
export async function readTake(src) {
  const buf = src instanceof ArrayBuffer ? src : await src.arrayBuffer();
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  if (String.fromCharCode(...u8.subarray(0, 8)) !== MAGIC) throw new Error("not-a-take");
  const version = dv.getUint32(8, true);
  if (version > VERSION) throw new Error("take-too-new");
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(16, 16 + dv.getUint32(12, true))));
  const sec = Object.fromEntries(header.sections.map((s) => [s.name, s]));
  const slice = (name) => buf.slice(sec[name].offset, sec[name].offset + sec[name].bytes); // copies, so aligned
  const detTime = new Float64Array(slice("detTime")), det = new Float32Array(slice("det"));
  const { stride } = header.det, names = header.shapes, frames = [];
  for (let i = 0; i < header.det.count; i++) {
    const o = i * stride, flags = det[o];
    let face = null;
    if (flags & 1) {
      const shapes = {};
      names.forEach((k, j) => { shapes[k] = det[o + 1 + j]; });
      face = { shapes, matrix: flags & 2 ? Array.from(det.subarray(o + 1 + names.length, o + 1 + names.length + 16)) : null };
    }
    frames.push({ t: detTime[i], face });
  }
  const render = new Float64Array(slice("render"));
  const audio = sec.audio ? new Blob([slice("audio")], { type: header.audio?.type || "audio/webm" }) : null;
  return { header, frames, render, audio };
}

// Version 21, "🎙 הקלט מחדש": take B (a new recording of one take) appended to take A, as one performance file. B's
// clock starts at A's end (at = A's length): its segments, drops, detections, frames and events are shifted by at, a
// "start" event there puts the mapping in B's own start state (B may have another calibration), and the mic sound is
// one file again: A's, then B's at its place, as 16-bit WAV (decode = Blob -> AudioBuffer at one rate, e.g. an
// OfflineAudioContext's). -> {blob, at, header}. The take's live video (the result sheet) stays A's.
export async function appendTake(A, B, decode) {
  const at = A.header.durationMs, D = at + B.header.durationMs;
  const names = [...new Set([...(A.header.shapes || []), ...(B.header.shapes || [])])];
  const stride = 1 + names.length + 16, frames = [...A.frames, ...B.frames.map((f) => ({ ...f, t: f.t + at }))], n = frames.length;
  const detTime = new Float64Array(n), det = new Float32Array(n * stride);
  frames.forEach((f, i) => {
    detTime[i] = f.t;
    const o = i * stride, face = f.face;
    det[o] = (face ? 1 : 0) | (face?.matrix ? 2 : 0);
    if (face) { names.forEach((k, j) => { det[o + 1 + j] = face.shapes[k] ?? 0; }); if (face.matrix) det.set(face.matrix.slice(0, 16), o + 1 + names.length); }
  });
  const render = Float64Array.from([...A.render, ...[...B.render].map((t) => t + at)]);
  const shift = (x) => ({ ...x, from: x.from + at, to: x.to + at });
  const state = structuredClone(B.header.start);
  state.lastSeen += at;
  for (const f of Object.values(state.filters || {})) f.t += at;
  const hA = A.header, hB = B.header;
  // the sound: [A's start .. the new end] on the take clock
  let audioBuf = null, audio = null;
  const a = A.audio ? await decode(A.audio).catch(() => null) : null, b = B.audio ? await decode(B.audio).catch(() => null) : null;
  if (a || b) {
    const sr = (a || b).sampleRate, sA = a ? hA.audio?.startMs ?? 0 : 0, sB = hB.audio?.startMs ?? 0;
    const len = Math.max(1, Math.round((D - sA) / 1000 * sr)), pcm = new Float32Array(len);
    if (a) pcm.set(a.getChannelData(0).subarray(0, Math.max(0, Math.min(a.length, Math.round((at - sA) / 1000 * sr)))), 0);
    if (b) { const off = Math.round((at + sB - sA) / 1000 * sr), src = b.getChannelData(0).subarray(0, Math.max(0, len - off)); pcm.set(src, off); }
    audioBuf = wav16(pcm, sr);
    audio = { type: "audio/wav", startMs: sA, bytes: audioBuf.length };
  }
  const header = {
    ...hA, durationMs: D,
    segments: [...(hA.segments || [{ from: 0, to: at }]), ...(hB.segments || [{ from: 0, to: hB.durationMs }]).map(shift)],
    drops: [...(hA.drops || []), ...(hB.drops || []).map(shift)],
    shapes: names, det: { count: n, stride, layout: hA.det.layout }, render: { count: render.length },
    events: [...hA.events, { t: at, at, type: "start", state }, ...hB.events.map((e) => ({ ...e, t: e.t + at, at: (e.at ?? e.t) + at }))],
    audio, appended: [...(hA.appended || []), { at, created: hB.created, settings: hB.settings, voice: hB.voice }],
  };
  delete header.sections;
  return { blob: encodeTake(header, detTime, det, render, audioBuf), at, header };
}
// Mono 16-bit PCM WAV.
function wav16(pcm, sr) {
  const out = new Uint8Array(44 + pcm.length * 2), dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return out;
}

// Drives a FaceRig from a take with the same calls as live: restore the start state, then rig.update(face, t) for each
// detection at its recorded time and the recorded setting changes in order. feed(tv) applies everything up to tv
// (ms since t0). Framing events are not applied: in replay the framing is the user's choice ("קרוב"/"מלא").
export function createReplay(take, rig, { onUpdate, onDet } = {}) {
  rig.restore(take.header.start);
  const items = [
    ...take.header.events.filter((e) => e.type !== "frame").map((e) => ({ ...e, kind: "event" })),
    ...take.frames.map((f) => ({ ...f, kind: "det" })),
  ].sort((a, b) => a.t - b.t || (a.kind === "event" ? -1 : 1));
  let i = 0, b = 0;
  const breaks = (take.header.segments || []).slice(1).map((s) => s.from); // version 19: segment starts
  function feed(tv) {
    while (i < items.length && items[i].t <= tv) {
      const it = items[i++];
      if (it.kind === "det" && b < breaks.length && it.t >= breaks[b]) { while (b < breaks.length && it.t >= breaks[b]) b++; rig.resetFilters?.(); }
      if (it.kind === "det") { rig.update(it.face, it.t); if (it.face) onUpdate?.(it.t); onDet?.(it.t, !!it.face); }
      else if (it.type === "mirror") rig.mirror = it.value;
      else if (it.type === "calib") rig.setCalibration(it.offset, it.base, it.offsetPos);
      else if (it.type === "start") rig.restore(it.state); // version 21: a take recorded again, appended (appendTake)
    }
  }
  return { feed, durationMs: take.header.durationMs, get done() { return i >= items.length; } };
}

// The whole performance computed once, for the editor and the offline render (editor.js, render.js): the take is fed
// through createReplay (the same mapping as live and replay) and the rig's values are kept after every detection.
// at(t) then gives the pose at any time, in any order (scrubbing), with no per-frame state:
// - between two detections (both with a face, at most GAP_MS apart) the values are interpolated linearly, so a
//   60 fps render of ~40 detections/s moves smoothly instead of in steps;
// - a lost face eases to neutral like live (live multiplies by exp(-4 dt) every frame once LOST_MS passed since the
//   last face; here the same curve is computed from the time: exp(-4 (t - lastSeen - LOST_MS))).
// - the body (body.js) is a spring simulation, so it is run once over the whole take on its fixed 1/60 s grid (from a
//   settled start) and at(t) interpolates that grid: still stateless, and two renders give the same frames.
//   setBody() reruns it when the settings change (90 s = 5400 steps).
const GAP_MS = 120, SETTLE_STEPS = 120;
// Version 19, smooth joins (joins.js): how long the jump between the pose before a join and the pose after it takes
// to fade out, per channel: the mouth fast (the lips stay on the voice), eyes/brows/cheeks medium, head, position
// and body slow. A big jump (head > 5° or position > 2 cm) also gets a blink centred on the join.
// The pose "before" a join is read EDGE_MS before it: join times in the edit are rounded to whole ms (a segment
// break at 6091.3 is 6091 there), and sample() counts a time within 1 ms of a break as after it.
const EDGE_MS = 2.5;
const D_MOUTH = 60, D_FACE = 150, D_BODY = 300, BLINK_MS = 90, BIG_RAD = 5 * Math.PI / 180, BIG_CM = 2;
const smoothstep = (u) => u * u * (3 - 2 * u);
// Version 21, holds: the mouth closes in 120 ms, the breath eases in over 400 ms (3.2 s a breath: ~0.7° of head pitch
// and 0.25 cm up), a blink every 2.8 s from 0.7 s in.
const HOLD_MOUTH = 120, HOLD_EASE = 400, BREATH_MS = 3200, BREATH_RAD = 0.7 * Math.PI / 180, BREATH_CM = 0.25, BLINK_EVERY = 2800;
export class PoseTrack {
  // body = a BodyRig (body.js) or null.
  constructor(take, rig, body = null) {
    this.rig = rig;
    this.names = rig.driven;
    const n = this.names.length, rows = [];
    const keep = (t) => {
      const v = new Float32Array(n + 6);
      this.names.forEach((k, i) => { v[i] = rig.target[k] ?? 0; });
      v[n] = rig.head.x; v[n + 1] = rig.head.y; v[n + 2] = rig.head.z;
      v[n + 3] = rig.pos.x; v[n + 4] = rig.pos.y; v[n + 5] = rig.pos.z;
      rows.push({ t, seen: rig.lastSeen, v });
    };
    const replay = createReplay(take, rig, { onDet: (t) => keep(t) });
    keep(Math.min(0, take.frames[0]?.t ?? 0) - 1); // the start state (before the first detection)
    replay.feed(Infinity);
    rows.sort((a, b) => a.t - b.t);
    this.t = Float64Array.from(rows, (r) => r.t);
    this.seen = Float64Array.from(rows, (r) => r.seen);
    this.v = rows.map((r) => r.v);
    this.lostMs = take.header.mapping?.LOST_MS ?? 400;
    // version 19: the pause points (segment starts); the pose is never interpolated across one (two detections a few
    // ms apart on the take clock can be seconds apart in real life)
    this.breaks = (take.header.segments || []).slice(1).map((s) => s.from);
    // and from a segment start until its first detection with a face (up to 500 ms), that face's pose (not the
    // previous segment's last one, which a replay rig still holds)
    this.breakFace = this.breaks.map((b) => {
      let k = this.find(b);
      while (k < this.t.length && (this.t[k] < b || this.seen[k] !== this.t[k])) k++;
      return k < this.t.length && this.t[k] - b < 500 ? k : -1;
    });
    this.out = new Float32Array(n + 6);
    this.durationMs = take.header.durationMs;
    this.jaw = this.names.indexOf("jawOpen");
    this.body = body;
    this.buildBody();
    // the full pose vector: [expressions..., head xyz, pos xyz, body (OUT_LEN)]
    const L = n + 6 + OUT_LEN;
    this.full = new Float32Array(L);
    this.tmp = Array.from({ length: 12 }, () => new Float32Array(L));
    this.decay = new Float32Array(L).fill(D_BODY);
    this.names.forEach((k, i) => { this.decay[i] = /^(mouth|jaw|tongue)/.test(k) ? D_MOUTH : D_FACE; });
    this.blinks = this.names.map((k, i) => (/^eyeBlink/.test(k) ? i : -1)).filter((i) => i >= 0);
  }
  // The body over the whole take, one output vector per 1/60 s step (grid[i] = time i * STEP_MS).
  buildBody() {
    const b = this.body;
    this.grid = null;
    if (!b) return;
    b.reset();
    const n = this.names.length, o = this.out;
    const inp = () => ({ hx: o[n], hy: o[n + 1], hz: o[n + 2], px: o[n + 3], py: o[n + 4], pz: o[n + 5], jaw: this.jaw >= 0 ? o[this.jaw] : 0 });
    this.sample(0);
    for (let i = SETTLE_STEPS; i > 0; i--) b.step(inp(), -i * STEP_MS);
    const steps = Math.ceil(Math.max(0, this.durationMs) / STEP_MS) + 2;
    this.grid = new Float32Array(steps * OUT_LEN);
    for (let i = 0; i < steps; i++) {
      this.sample(i * STEP_MS);
      b.step(inp(), i * STEP_MS);
      this.grid.set(b.out, i * OUT_LEN);
    }
    this.bodyOut = new Float32Array(OUT_LEN);
  }
  setBody(settings) { if (this.body) { this.body.settings = settings; this.buildBody(); } }
  // Index of the last row with t <= time (0 if none).
  find(time) {
    let lo = 0, hi = this.t.length - 1;
    if (time <= this.t[0]) return 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.t[mid] <= time) lo = mid; else hi = mid - 1; }
    return lo;
  }
  // Sets the rig's target/head to the pose at time t (ms since t0) and writes it (and the body) to the model.
  at(time) { this.vec(time, this.full); this.write(this.full); }
  // The pose at take time t into dst (the full vector, no writing).
  vec(time, dst) {
    this.sample(time);
    const n6 = this.names.length + 6;
    dst.set(this.out, 0);
    if (this.grid) {
      const steps = this.grid.length / OUT_LEN, f = clampN(time / STEP_MS, 0, steps - 1), i = Math.min(steps - 2, Math.floor(f)), w = f - i;
      const g = this.grid, a = i * OUT_LEN, c = a + OUT_LEN;
      for (let k = 0; k < OUT_LEN; k++) dst[n6 + k] = g[a + k] + (g[c + k] - g[a + k]) * w;
    }
    return dst;
  }
  // Writes a full pose vector to the rig and the model.
  write(v) {
    const n = this.names.length, rig = this.rig, em = rig.vrm.expressionManager;
    this.names.forEach((name, c) => { rig.target[name] = v[c]; em.setValue(name, v[c]); });
    rig.head = { x: v[n], y: v[n + 1], z: v[n + 2] };
    rig.pos = { x: v[n + 3], y: v[n + 4], z: v[n + 5] };
    rig.writeBones();
    if (this.grid) { this.bodyOut.set(v.subarray(n + 6)); this.body.write(this.bodyOut); }
  }
  // Version 19: the pose at OUTPUT time o with the smooth joins blended (J = joins.js joinsOf(edit)), written.
  atOut(o, J) {
    const v = this.blended(o, J, 0, this.full), n = this.names.length;
    for (let c = 0; c < n; c++) v[c] = clampN(v[c], 0, 1);
    if (this.blinks.length) {
      let b = 0;
      for (const j of J.near(o, BLINK_MS)) if (j.style === "smooth" && this.big(j, J)) b = Math.max(b, smoothstep(1 - Math.abs(o - j.o) / BLINK_MS));
      if (b > 0) for (const c of this.blinks) v[c] = Math.max(v[c], b);
    }
    this.write(v);
  }
  // The pose at output time o into dst: the take's pose there, plus the jump of the last smooth join fading out. The
  // pose before that join is itself blended (a join shortly after another one), at most a few levels deep.
  blended(o, J, depth, dst) {
    this.base(o, J, dst);
    const j = J.lastBefore(o, D_BODY);
    if (!j || j.style !== "smooth" || depth > 4) return dst;
    const pre = this.blended(j.o - EDGE_MS, J, depth + 1, this.tmp[2 * depth]), aft = this.vec(j.after, this.tmp[2 * depth + 1]);
    const x = o - j.o, d = this.decay;
    for (let c = 0; c < dst.length; c++) {
      const u = x / d[c];
      if (u < 1) dst[c] += (pre[c] - aft[c]) * (1 - smoothstep(u));
    }
    return dst;
  }
  // The pose at output time o with no join blending: the take's pose there, or in a hold (version 21, seq.js) the held
  // pose made alive: the mouth closes (and opens again at the end), a slow breath moves the head and shoulders, a
  // blink every ~2.8 s. The breath and the mouth ease in and out, so the take goes on from the held pose exactly.
  base(o, J, dst) {
    const f = J.frame ? J.frame(o) : { t: J.T(o), hold: null };
    this.vec(f.t, dst);
    if (!f.hold) return dst;
    const n = this.names.length, hu = f.hu, dur = f.hold.dur, edge = Math.min(hu, dur - hu);
    const mouth = smoothstep(clampN(edge / HOLD_MOUTH, 0, 1)), env = smoothstep(clampN(edge / HOLD_EASE, 0, 1));
    for (let c = 0; c < n; c++) if (this.decay[c] === D_MOUTH) dst[c] *= 1 - mouth;
    const br = Math.sin(2 * Math.PI * hu / BREATH_MS) * env;
    dst[n] += BREATH_RAD * br; dst[n + 4] += BREATH_CM * br;
    const x = (hu - 700) % BLINK_EVERY;
    if (hu > 700 && x < 2 * BLINK_MS && dur - hu > 2 * BLINK_MS) {
      const b = smoothstep(1 - Math.abs(x - BLINK_MS) / BLINK_MS);
      for (const c of this.blinks) dst[c] = Math.max(dst[c], b);
    }
    return dst;
  }
  // Is the jump at join j big enough for a blink? (cached on the join; joinsOf builds new joins when the edit changes)
  big(j, J) {
    if (j.big == null) {
      const n = this.names.length, a = this.blended(j.o - EDGE_MS, J, 1, this.tmp[10]), b = this.vec(j.after, this.tmp[11]);
      const dh = Math.max(Math.abs(a[n] - b[n]), Math.abs(a[n + 1] - b[n + 1]), Math.abs(a[n + 2] - b[n + 2]));
      const dp = Math.hypot(a[n + 3] - b[n + 3], a[n + 4] - b[n + 4], a[n + 5] - b[n + 5]);
      j.big = dh > BIG_RAD || dp > BIG_CM;
    }
    return j.big;
  }
  // The pose at time t into this.out (no writing).
  sample(time) {
    let i = this.find(time);
    for (let q = this.breaks.length - 1; q >= 0; q--) {
      if (this.breaks[q] > time + 1) continue; // the edit keeps whole ms: a time just before a break is after it
      const f = this.breakFace[q];
      if (f >= 0 && time < this.t[f]) i = f;
      break;
    }
    const a = this.v[i], out = this.out;
    const lost = time - this.seen[i] - this.lostMs;
    const k = lost > 0 ? Math.exp(-4 * lost / 1000) : 1;
    const j = i + 1;
    const blend = j < this.t.length && this.seen[j] === this.t[j] && this.t[j] - this.t[i] <= GAP_MS && time > this.t[i]
      && !this.breaks.some((b) => b > this.t[i] && b <= this.t[j]);
    if (blend) {
      const f = (time - this.t[i]) / (this.t[j] - this.t[i]), b = this.v[j];
      for (let c = 0; c < out.length; c++) out[c] = a[c] * k + (b[c] - a[c] * k) * f;
    } else for (let c = 0; c < out.length; c++) out[c] = a[c] * k;
  }
}
