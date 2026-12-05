// The clip page (docs/news/device_video.md): the post's design (the "kit" the Newsroom captured, capture.js captureKit)
// + a clip from this device -> an MP4 (4:5 or 9:16), here in the browser.
// The link: #g=<geometry JSON>&n=<file name>&c=<caption>&d=<WebP, base64url>. The picture holds the frame
// (transparent where the clip shows), under it what stands in front of Eliran, and under that Eliran alone. Each frame = the
// clip, the frame, Eliran, and what is in front of him.
import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { VideoSource, drawVideo, audioOf } from "../rec/video.js";  // the recording page's exact-frame reader

const $ = id => document.getElementById(id), q = new URLSearchParams(location.hash.slice(1));
const W = 1080, FPS = 30, MAX_LEN = 30, DEF_LEN = 15, MAX_MIN = 10, MAX_MB = 400;
const name = (q.get("n") || "eliran").replace(/[^\w.-]+/g, "_").slice(0, 60) + ".mp4", caption = q.get("c") || "";
const say = (t, bad) => { $("msg").textContent = t; $("msg").className = bad ? "bad" : ""; };
const show = part => { for (const id of ["pick", "edit", "work", "done"]) $(id).hidden = id !== part; $("result").hidden = part !== "done"; $("view").hidden = part === "done"; };
const st = { file: null, start: 0, len: DEF_LEN, zoom: 1, x: .5, y: .35, crop: [0, 0, 0, 0], dur: 0, busy: false, out: null, bob: 1, sway: 1, speed: 1 };  // bob, sway, speed: Eliran's motion (1 = the usual); x, y: which part of the clip shows; crop: black bars (left, top, right, bottom, as parts of the clip)
let kit = null, geo = null, H = 1920;
const clip = Object.assign(document.createElement("video"), { playsInline: true, preload: "auto" });

/* ---------- Drawing one frame ---------- */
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
// paint(g, x, y, w, h) draws the whole clip there; cw, ch = its size; t = seconds from the video's start
function draw(g, t, cw, ch, paint) {
  const [x, y, w, h] = geo.clip;
  g.fillStyle = "#16101C"; g.fillRect(0, 0, W, H);
  if (cw) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const f = fit(cw, ch);
    paint(g, x + (w - f.w) * st.x - st.crop[0] * cw * f.s, y + (h - f.h) * st.y - st.crop[1] * ch * f.s, cw * f.s, ch * f.s); g.restore(); }
  g.drawImage(kit.frame, 0, 0);
  // Eliran's idle: the same motion as the templates' (brand.js idle; 1vw = 10.8px), as strong and as fast as the sliders say
  const k = p => Math.sin(2 * Math.PI * t * st.speed / p), [ex, ey] = geo.el, [ox, oy] = geo.o;
  g.save();
  const grow = 1 + k(4) * .0088 * st.bob;
  g.translate(ox, oy + k(5) * 4.752 * st.bob); g.rotate(k(7) * .66 * st.sway * Math.PI / 180); g.scale(grow, grow); g.translate(-ox, -oy);
  g.drawImage(kit.eliran, ex, ey);
  g.restore();
  if (kit.front) g.drawImage(kit.front, 0, 0);
}

/* ---------- The live preview ---------- */
const vg = $("view").getContext("2d", { alpha: false });
function preview() {
  if (st.file && !st.busy && !st.out && !st.scan) {
    if (!clip.seeking && (clip.currentTime >= st.start + st.len || clip.currentTime < st.start - .2 || clip.ended)) { clip.currentTime = st.start; clip.play().catch(() => {}); }
  }
  if (!st.busy && !st.out && !st.scan) {
    vg.setTransform(.5, 0, 0, .5, 0, 0);
    draw(vg, Math.max(0, clip.currentTime - st.start), clip.readyState > 1 ? clip.videoWidth : 0, clip.videoHeight, (g, ...b) => g.drawImage(clip, ...b));
  }
  requestAnimationFrame(preview);
}
const MOVES = ["bob", "sway", "speed"];
const time = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
function sync() {
  st.len = Math.min(st.len, st.dur); st.start = Math.max(0, Math.min(st.start, st.dur - st.len));
  $("start").max = Math.max(0, st.dur - st.len); $("start").value = st.start; $("len").max = Math.min(MAX_LEN, st.dur); $("len").min = Math.min(3, st.dur); $("len").value = st.len;
  $("startO").textContent = time(st.start); $("lenO").textContent = `${+st.len.toFixed(1)} שנ'`; $("zoomO").textContent = Math.round(st.zoom * 100) + "%";
  for (const k of MOVES) { $(k).value = st[k]; $(k + "O").textContent = Math.round(st[k] * 100) + "%"; }
}
const seek = v => { st.start = v; sync(); clip.currentTime = st.start; scanSoon(); };
$("start").oninput = e => seek(+e.target.value);
$("less").onclick = () => seek(st.start - .5);
$("more").onclick = () => seek(st.start + .5);
$("len").oninput = e => { st.len = +e.target.value; sync(); scanSoon(); };
$("zoom").oninput = e => { st.zoom = +e.target.value; sync(); };
for (const k of MOVES) $(k).oninput = e => { st[k] = +e.target.value; sync(); };
$("sound").onchange = e => { clip.muted = !e.target.checked; };
// Dragging the picture moves the clip in its place
let drag = null;
$("view").onpointerdown = e => { if (st.file && !st.busy) { drag = [e.clientX, e.clientY, st.x, st.y]; $("view").setPointerCapture(e.pointerId); } };
$("view").onpointermove = e => {
  if (!drag) return;
  const [, , w, h] = geo.clip, f = fit(clip.videoWidth, clip.videoHeight), px = W / $("view").clientWidth;
  const move = (from, d, room) => room > -1 ? from : Math.max(0, Math.min(1, from + d * px / room));
  st.x = move(drag[2], e.clientX - drag[0], w - f.w); st.y = move(drag[3], e.clientY - drag[1], h - f.h);
};
$("view").onpointerup = $("view").onpointercancel = () => { drag = null; };

/* ---------- Picking the clip ---------- */
const choose = () => $("file").click();
$("pick").onclick = $("other").onclick = choose;
$("file").onchange = async () => {
  const f = $("file").files[0]; $("file").value = "";
  if (!f) return;
  if (f.size > MAX_MB * 1e6) return say(`הקובץ גדול מדי (עד ${MAX_MB}MB).`, true);
  say("פותח את הסרטון…");
  URL.revokeObjectURL(clip.src); clip.src = URL.createObjectURL(f); st.file = null;
  try { await new Promise((ok, bad) => { clip.onloadeddata = ok; clip.onerror = bad; }); }
  catch { show("pick"); return say("הדפדפן לא מצליח לפתוח את הסרטון הזה. נסו קובץ MP4.", true); }
  if (!(clip.duration <= MAX_MIN * 60)) { show("pick"); return say(`הסרטון ארוך מדי (עד ${MAX_MIN} דקות). חתכו אותו קודם.`, true); }
  Object.assign(st, { file: f, dur: clip.duration, start: 0, len: DEF_LEN, zoom: 1, x: .5, y: .35, crop: [0, 0, 0, 0], out: null });
  $("zoom").value = 1; clip.muted = !$("sound").checked;
  sync(); await scan(); show("edit"); say("גררו את התמונה כדי לבחור מה רואים");
};

const seeked = s => new Promise((ok, bad) => {
  const t = setTimeout(() => bad(new Error("seek")), 15000);
  clip.addEventListener("seeked", () => { clearTimeout(t); ok(); }, { once: true }); clip.currentTime = s;
});
// Most trailers have black bars inside the picture: the rows and columns that stay black at every moment looked at. Only
// the chosen part counts (a trailer's logos often fill the whole frame), so a new start or length looks again
let scanning = Promise.resolve(), later = 0;
const scan = () => scanning = scanning.then(async () => {
  st.scan = true; clip.pause();
  try { window.__crop = st.crop = await blackBars(); } catch (e) { console.warn("bars", e); }  // window.__crop: tests/clip/e2e.py
  clip.currentTime = st.start; st.scan = false; clip.play().catch(() => {});
});
const scanSoon = () => { clearTimeout(later); later = setTimeout(() => { later = 0; scan(); }, 500); };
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
async function videoConfig() {
  for (const codec of ["avc1.64002A", "avc1.4D402A", "avc1.42002A", "avc1.640028", "avc1.42E028"]) for (const hardwareAcceleration of ["prefer-hardware", "no-preference"]) {
    const cfg = { codec, width: W, height: H, bitrate: 12e6, framerate: FPS, avc: { format: "avc" }, latencyMode: "quality", bitrateMode: "variable", hardwareAcceleration };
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
  if (!$("sound").checked || typeof AudioEncoder === "undefined") return null;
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
async function make(signal) {
  const cfg = await videoConfig(), frames = Math.max(1, Math.floor(st.len * FPS)), au = await sound(frames);
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: W, height: H, frameRate: FPS },
    audio: au ? { codec: au.mux, numberOfChannels: au.data.length, sampleRate: 48000 } : undefined, fastStart: "in-memory" });
  let fail = null;
  const error = e => { fail = e; }, enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error });
  enc.configure(cfg);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { alpha: false }), src = await openFrames(st.file);
  g.imageSmoothingQuality = "high";
  try {
    for (let f = 0; f < frames; f++) {
      while (document.hidden) await new Promise(r => setTimeout(r, 300));  // a phone stops the GPU in the background
      if (signal.cancel) throw new Error("cancel");
      if (fail) throw fail;
      draw(g, f / FPS, src.w, src.h, await src.at(st.start + (f + .5) / FPS));
      const vf = new VideoFrame(c, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(vf, { keyFrame: f % (FPS * 2) === 0 }); vf.close();
      while (enc.encodeQueueSize > 3) await new Promise(r => setTimeout(r, 1));
      if (f % 4 === 3) { $("bar").value = f / frames; await new Promise(r => setTimeout(r, 0)); }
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
    return new File([muxer.target.buffer], name, { type: "video/mp4" });
  } finally { src.close(); try { enc.close(); } catch { /* closed */ } }
}
let signal = {};
$("stop").onclick = () => { signal.cancel = true; };
$("make").onclick = async () => {
  signal = {}; $("bar").value = 0; show("work"); say("יוצר את הסרטון. השאירו את הדף פתוח");
  if (later) { clearTimeout(later); later = 0; scan(); }  // the last change was not looked at yet
  await scanning;
  st.busy = true; clip.pause();
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    st.out = await make(signal);
    URL.revokeObjectURL($("result").src);
    $("save").href = $("result").src = URL.createObjectURL(st.out); $("save").download = name;
    let can = false; try { can = navigator.canShare?.({ files: [st.out] }); } catch { /* no */ }
    $("share").hidden = !can;
    show("done"); say(can ? "הסרטון מוכן" : "הסרטון מוכן. שמרו אותו ושתפו מהגלריה");
  } catch (e) {
    show("edit");
    if (e.message === "cancel") say("בוטל"); else { console.error(e); say(e.message === "no-h264" ? "הדפדפן הזה לא יכול ליצור סרטונים. נסו Chrome מעודכן." : `היצירה נכשלה (${e.message || e.name}). נסו שוב.`, true); }
  } finally { st.busy = false; lock?.release().catch(() => {}); }
};
$("again").onclick = () => { $("result").pause(); st.out = null; show("edit"); say(""); };
// Straight from the tap: nothing awaited before share()
$("share").onclick = () => {
  const copied = caption && navigator.clipboard ? navigator.clipboard.writeText(caption).then(() => true, () => false) : Promise.resolve(false);
  navigator.share({ files: [st.out] }).then(async () => say(`${await copied ? "הכיתוב הועתק, הדביקו אותו באינסטגרם. " : ""}אחרי הפרסום חזרו לחדר החדשות ולחצו "פרסמתי".`),
    e => { if (e?.name !== "AbortError") say("השיתוף נכשל. שמרו את הסרטון ושתפו מהגלריה.", true); });
};

/* ---------- Start: the design from the link ---------- */
try {
  geo = JSON.parse(q.get("g"));
  if (geo.size === "feed") H = 1350;
  Object.assign($("view"), { width: W / 2, height: H / 2 }); $("view").style.aspectRatio = $("result").style.aspectRatio = `${W} / ${H}`;
  const bin = atob(q.get("d").replace(/-/g, "+").replace(/_/g, "/")), u = Uint8Array.from(bin, c => c.charCodeAt(0));
  kit = await parts(new Blob([u], { type: "image/webp" }));
  if (typeof VideoEncoder === "undefined") say("הדפדפן הזה לא יכול ליצור סרטונים. פתחו ב-Chrome מעודכן.", true);
  else { show("pick"); say("בחרו סרטון מהמכשיר"); }
  preview();
} catch (e) { console.error(e); $("view").hidden = true; say('הדף הזה נפתח מחדר החדשות: ב"לאישור", בפוסט וידאו, "לבחור סרטון וליצור".', true); }
