// The video post made on a device (docs/news/device_video.md): drawing one frame (the post's design + the clip +
// Eliran's idle) and encoding the MP4. One source for the Newsroom's trimming layer (newsroom/v2/js/clip.js, published
// there as js/rec-clipcore.js) and the clip page (share_site/clip/). The recording room itself does not load it.
// No local imports: the exact-frame reader (video.js) is passed in, so each side loads its own copy.
// After a change: publish rec and clip (bump ?v= in clip/clip.js and clip/index.html), and the Newsroom.
import { Muxer, ArrayBufferTarget } from "mp4-muxer";

export const W = 1080, FPS = 30, MAX_LEN = 30, DEF_LEN = 15, MAX_MIN = 10, MAX_MB = 400;
export const MOVES = ["bob", "sway", "speed"];
export const time = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

// Doodles that float or breathe (user, 09.12): geo.dd (capture.js captureKit) = {dd: [{l, s, b, back, cx, cy, w, r, fl, br,
// i}], paper, shade}, places in vw (1vw = W / 100 px); the still ones are in the kit's pictures. The same motion as templates/doodles.js
// doodleMotion: change both. back: drawn behind Eliran, else over everything
export function doodleMotion(d, t) {
  if (t == null || !(d.fl || d.br)) return { dy: 0, rot: 0, sc: 1, sw: 0 };
  const ph = d.i * .37, s = x => Math.sin(2 * Math.PI * x), k = d.br ? (1 - Math.cos(2 * Math.PI * (t / 2.4 + ph))) / 2 : 0;
  return { dy: d.fl ? s(t / 3.2 + ph) * .8 : 0, rot: d.fl ? s(t / 4.6 + ph) * 3 : 0, sc: 1 + k * .04, sw: k * 16 };
}
const doodPaths = new WeakMap();
// Each one drawn alone first, then onto the frame with its shadow (the template's drop-shadow on the whole layer)
export function drawDoodles(g, kit, t, back) {
  for (const d of kit?.dd || []) {
    if (d.back !== back) continue;
    let o = doodPaths.get(d);
    if (!o) {
      const S = Math.ceil(d.w * W / 100 * 1.3), c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(S, S) : Object.assign(document.createElement("canvas"), { width: S, height: S });
      o = { S, c, x: c.getContext("2d"), l: new Path2D(d.l), s: d.s ? new Path2D(d.s) : null };
      doodPaths.set(d, o);
    }
    const m = doodleMotion(d, t), { S, x } = o, [bx, by, bw, bh] = d.b, u = W / 100;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, S, S);
    x.translate(S / 2, S / 2); x.scale(m.sc * d.w * u / 800, m.sc * d.w * u / 800); x.translate(-(2 * bx + bw), -(2 * by + bh));
    x.lineJoin = "round"; x.lineWidth = m.sw;
    if (o.s) { x.fillStyle = x.strokeStyle = kit.paper; x.fill(o.s); if (m.sw) x.stroke(o.s); }
    x.fillStyle = x.strokeStyle = "#FFFDF6"; x.fill(o.l, "evenodd"); if (m.sw) x.stroke(o.l);
    g.save();
    g.shadowColor = kit.shade + "99"; g.shadowBlur = .7 * u; g.shadowOffsetY = .2 * u;
    g.translate(d.cx * u, (d.cy + m.dy) * u); g.rotate((d.r + m.rot) * Math.PI / 180);
    g.drawImage(o.c, -S / 2, -S / 2);
    g.restore();
  }
}

// H: the video's height. geo {size, clip, el, o}: the design's places. st: the page's live cut {file, start, len, zoom, x,
// y, crop, sound, bob, sway, speed}; x, y: which part of the clip shows; crop: black bars (left, top, right, bottom, as
// parts of the clip); bob, sway, speed: Eliran's motion (1 = the usual). clip: the <video> element.
// reader {VideoSource, drawVideo, audioOf}: from video.js.
export function clipCore({ H, geo: g0, st, clip, reader: { VideoSource, drawVideo, audioOf } }) {
  // The Newsroom keeps the moving doodles as JSON text (the database did not save them as they are, 09.12)
  const geo = typeof g0.dd === "string" ? { ...g0, dd: JSON.parse(g0.dd) } : g0;
  // The design's parts, each a picture of its own (drawn out of one picture, a part's edge would show a line of the next one)
  async function parts(b) {
    const all = await createImageBitmap(b), [, , ew, eh] = geo.el, two = !!geo.size;  // a design from before 05.12 has nothing in front of Eliran
    const [frame, front, eliran] = await Promise.all([createImageBitmap(all, 0, 0, W, H), two && createImageBitmap(all, 0, H, W, H), createImageBitmap(all, 0, two ? 2 * H : H, ew, eh)]);
    all.close();
    return { frame, front, eliran };
  }
  // The clip's place: it fills geo.clip without its black bars. {w, h} = the shown part, s = its scale
  function fit(cw, ch) {
    const [, , w, h] = geo.clip, [l, t, r, b] = st.crop, pw = cw * (1 - l - r), ph = ch * (1 - t - b), s = Math.max(w / pw, h / ph) * st.zoom;
    return { s, w: pw * s, h: ph * s };
  }
  // kit: what parts() returned. paint(g, x, y, w, h) draws the whole clip there; cw, ch = its size; t = seconds from the video's start
  function draw(g, kit, t, cw, ch, paint) {
    const [x, y, w, h] = geo.clip;
    g.fillStyle = "#16101C"; g.fillRect(0, 0, W, H);
    if (cw) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      const f = fit(cw, ch);
      paint(g, x + (w - f.w) * st.x - st.crop[0] * cw * f.s, y + (h - f.h) * st.y - st.crop[1] * ch * f.s, cw * f.s, ch * f.s); g.restore(); }
    g.drawImage(kit.frame, 0, 0);
    drawDoodles(g, geo.dd, t, true);
    // Eliran's idle: the same motion as the templates' (templates/brand.js idle; 1vw = 10.8px), as strong and as fast as the
    // sliders say. brand.js is a plain script that cannot import this: change both.
    const k = p => Math.sin(2 * Math.PI * t * st.speed / p), [ex, ey] = geo.el, [ox, oy] = geo.o;
    g.save();
    const grow = 1 + k(4) * .0088 * st.bob;
    g.translate(ox, oy + k(5) * 5.227 * st.bob); g.rotate(k(7) * .66 * st.sway * Math.PI / 180); g.scale(grow, grow); g.translate(-ox, -oy);
    g.drawImage(kit.eliran, ex, ey);
    g.restore();
    if (kit.front) g.drawImage(kit.front, 0, 0);
    drawDoodles(g, geo.dd, t, false);
  }

  const seeked = s => new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error("seek")), 15000);
    clip.addEventListener("seeked", () => { clearTimeout(t); ok(); }, { once: true }); clip.currentTime = s;
  });
  // Most trailers have black bars inside the picture: the rows and columns that stay black at every moment looked at. Only
  // the chosen part counts (a trailer's logos often fill the whole frame), so a new start or length looks again
  async function blackBars() {
    const n = 180, c = document.createElement("canvas"); c.width = c.height = n;
    const g = c.getContext("2d", { willReadFrequently: true }), rows = new Float32Array(n), cols = new Float32Array(n);
    for (const k of [.04, .25, .5, .75, .96]) {
      await seeked(st.start + st.len * k);
      g.drawImage(clip, 0, 0, n, n);
      const d = g.getImageData(0, 0, n, n).data, r = new Float32Array(n), q = new Float32Array(n);
      for (let i = 0; i < n * n; i++) { const v = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3 / n; r[i / n | 0] += v; q[i % n] += v; }
      for (let i = 0; i < n; i++) { rows[i] = Math.max(rows[i], r[i]); cols[i] = Math.max(cols[i], q[i]); }
    }
    // One more line than measured, for the soft edge. A clip that is dark nearly everywhere has no bars to find
    const bar = a => { const i = a.findIndex(v => v > 8); return i <= 0 || i > n * .3 ? 0 : (i + 1) / n; };
    return [bar(cols), bar(rows), bar(cols.toReversed()), bar(rows.toReversed())];
  }

  /* ---------- Making the MP4 ---------- */
  async function videoConfig(bitrate) {
    for (const codec of ["avc1.64002A", "avc1.4D402A", "avc1.42002A", "avc1.640028", "avc1.42E028"]) for (const hardwareAcceleration of ["prefer-hardware", "no-preference"]) {
      const cfg = { codec, width: W, height: H, bitrate, framerate: FPS, avc: { format: "avc" }, latencyMode: "quality", bitrateMode: "variable", hardwareAcceleration };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* next */ }
    }
    throw new Error("no-h264");
  }
  // The clip's frames: exact from an MP4 / MOV; anything else the browser plays (WebM) is read by seeking, which is slower
  async function openFrames(file) {
    try {
      const v = await VideoSource.open(file);
      return { w: v.w, h: v.h, at: async s => { const f = await v.frameAt(s * 1000); return (g, ...b) => drawVideo(g, f, v.rot, ...b); }, close: () => v.close() };
    } catch (e) {
      console.warn("exact frames", e);
      return { w: clip.videoWidth, h: clip.videoHeight, close() {}, at: async s => {
        if (Math.abs(clip.currentTime - s) > 1e-3) await seeked(s);
        return (g, ...b) => g.drawImage(clip, ...b);
      } };
    }
  }
  // The clip's sound from start, as planar channels with short fades; null = none
  async function sound(frames) {
    if (!st.sound || typeof AudioEncoder === "undefined") return null;
    const buf = await audioOf(st.file, 48000);
    if (!buf) return null;
    const n = Math.round(frames / FPS * 48000), off = Math.round(st.start * 48000), fade = 48000 * .3, ch = Math.min(2, buf.numberOfChannels);
    const data = [...Array(ch)].map((_, c) => {
      const o = new Float32Array(n); o.set(buf.getChannelData(c).subarray(off, off + n));
      for (let i = 0; i < fade && i < n; i++) { o[i] *= i / fade; o[n - 1 - i] *= i / fade; }
      return o;
    });
    for (const [codec, mux] of [["mp4a.40.2", "aac"], ["opus", "opus"]]) {
      const cfg = { codec, sampleRate: 48000, numberOfChannels: ch, bitrate: 192000 };
      try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, mux, data, n }; } catch { /* next */ }
    }
    return null;
  }
  // {buffer, poster}: the MP4's bytes, and a JPEG of one of its frames. signal.cancel stops it (Error "cancel");
  // progress(0..1) is called now and then
  async function make({ kit, bitrate, signal, progress }) {
    const cfg = await videoConfig(bitrate), frames = Math.max(1, Math.floor(st.len * FPS)), au = await sound(frames);
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: W, height: H, frameRate: FPS },
      audio: au ? { codec: au.mux, numberOfChannels: au.data.length, sampleRate: 48000 } : undefined, fastStart: "in-memory" });
    let fail = null, poster = null;
    const error = e => { fail = e; }, enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error });
    enc.configure(cfg);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    // No file: a still slide after the video (the Newsroom, 09.12), where only Eliran and the doodles move
    const g = c.getContext("2d", { alpha: false }), src = st.file ? await openFrames(st.file) : { w: 0, h: 0, at: async () => null, close() {} };
    g.imageSmoothingQuality = "high";
    try {
      for (let f = 0; f < frames; f++) {
        while (document.hidden && !signal.cancel) await new Promise(r => setTimeout(r, 300));  // a phone stops the GPU in the background
        if (signal.cancel) throw new Error("cancel");
        if (fail) throw fail;
        draw(g, kit, f / FPS, src.w, src.h, await src.at(st.start + (f + .5) / FPS));
        if (f === Math.floor(frames / 3)) poster = await new Promise(r => c.toBlob(r, "image/jpeg", .9));
        const vf = new VideoFrame(c, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: f % (FPS * 2) === 0 }); vf.close();
        while (enc.encodeQueueSize > 3) await new Promise(r => setTimeout(r, 1));
        if (f % 4 === 3) { progress(f / frames); await new Promise(r => setTimeout(r, 0)); }
      }
      await enc.flush();
      if (au) {
        const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error });
        ae.configure(au.cfg);
        for (let i = 0; i < au.n; i += 4096) {
          const n = Math.min(4096, au.n - i), d = new Float32Array(n * au.data.length);
          au.data.forEach((s, k) => d.set(s.subarray(i, i + n), k * n));
          const a = new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: n, numberOfChannels: au.data.length, timestamp: Math.round(i / 48000 * 1e6), data: d });
          ae.encode(a); a.close();
        }
        await ae.flush(); ae.close();
      }
      if (fail) throw fail;
      muxer.finalize();
      return { buffer: muxer.target.buffer, poster };
    } finally { src.close(); try { enc.close(); } catch { /* closed */ } }
  }
  return { parts, fit, draw, seeked, blackBars, make };
}
