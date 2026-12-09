// The clip page (docs/news/device_video.md): the post's design (the "kit" the Newsroom captured, capture.js captureKit)
// + a clip from this device -> an MP4 (4:5 or 9:16), here in the browser.
// The link: #g=<geometry JSON>&n=<file name>&c=<caption>&d=<WebP, base64url>. The picture holds the frame
// (transparent where the clip shows), under it what stands in front of Eliran, and under that Eliran alone. Each frame = the
// clip, the frame, Eliran, and what is in front of him.
import { VideoSource, drawVideo, audioOf } from "../rec/video.js";  // the recording page's exact-frame reader
import { clipCore, W, MAX_LEN, DEF_LEN, MAX_MIN, MAX_MB, MOVES, time } from "../rec/clipcore.js?v=2";  // the drawing and the encoding

const $ = id => document.getElementById(id), q = new URLSearchParams(location.hash.slice(1));
const name = (q.get("n") || "eliran").replace(/[^\w.-]+/g, "_").slice(0, 60) + ".mp4", caption = q.get("c") || "";
const say = (t, bad) => { $("msg").textContent = t; $("msg").className = bad ? "bad" : ""; };
const show = part => { for (const id of ["pick", "edit", "work", "done"]) $(id).hidden = id !== part; $("result").hidden = part !== "done"; $("view").hidden = part === "done"; };
const st = { file: null, sound: true, start: 0, len: DEF_LEN, zoom: 1, x: .5, y: .35, crop: [0, 0, 0, 0], dur: 0, busy: false, out: null, bob: 1, sway: 1, speed: 1 };
let kit = null, geo = null, core = null, H = 1920;  // core: clipcore.js, made once the link was read
const clip = Object.assign(document.createElement("video"), { playsInline: true, preload: "auto" });

/* ---------- The live preview ---------- */
const vg = $("view").getContext("2d", { alpha: false });
function preview() {
  if (st.file && !st.busy && !st.out && !st.scan) {
    if (!clip.seeking && (clip.currentTime >= st.start + st.len || clip.currentTime < st.start - .2 || clip.ended)) { clip.currentTime = st.start; clip.play().catch(() => {}); }
  }
  if (!st.busy && !st.out && !st.scan) {
    vg.setTransform(.5, 0, 0, .5, 0, 0);
    core.draw(vg, kit, Math.max(0, clip.currentTime - st.start), clip.readyState > 1 ? clip.videoWidth : 0, clip.videoHeight, (g, ...b) => g.drawImage(clip, ...b));
  }
  requestAnimationFrame(preview);
}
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
$("sound").onchange = e => { st.sound = e.target.checked; clip.muted = !st.sound; };
// Dragging the picture moves the clip in its place
let drag = null;
$("view").onpointerdown = e => { if (st.file && !st.busy) { drag = [e.clientX, e.clientY, st.x, st.y]; $("view").setPointerCapture(e.pointerId); } };
$("view").onpointermove = e => {
  if (!drag) return;
  const [, , w, h] = geo.clip, f = core.fit(clip.videoWidth, clip.videoHeight), px = W / $("view").clientWidth;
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
  $("zoom").value = 1; st.sound = $("sound").checked; clip.muted = !st.sound;
  sync(); await scan(); show("edit"); say("גררו את התמונה כדי לבחור מה רואים");
};

// A new start or length looks for black bars again
let scanning = Promise.resolve(), later = 0;
const scan = () => scanning = scanning.then(async () => {
  st.scan = true; clip.pause();
  try { window.__crop = st.crop = await core.blackBars(); } catch (e) { console.warn("bars", e); }  // window.__crop: tests/clip/e2e.py
  clip.currentTime = st.start; st.scan = false; clip.play().catch(() => {});
});
const scanSoon = () => { clearTimeout(later); later = setTimeout(() => { later = 0; scan(); }, 500); };
let signal = {};
$("stop").onclick = () => { signal.cancel = true; };
$("make").onclick = async () => {
  signal = {}; $("bar").value = 0; show("work"); say("יוצר את הסרטון. השאירו את הדף פתוח");
  if (later) { clearTimeout(later); later = 0; scan(); }  // the last change was not looked at yet
  await scanning;
  st.busy = true; clip.pause();
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    const r = await core.make({ kit, bitrate: 12e6, signal, progress: v => { $("bar").value = v; } });
    st.out = new File([r.buffer], name, { type: "video/mp4" });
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
  core = clipCore({ H, geo, st, clip, reader: { VideoSource, drawVideo, audioOf } });
  kit = await core.parts(new Blob([u], { type: "image/webp" }));
  if (typeof VideoEncoder === "undefined") say("הדפדפן הזה לא יכול ליצור סרטונים. פתחו ב-Chrome מעודכן.", true);
  else { show("pick"); say("בחרו סרטון מהמכשיר"); }
  preview();
} catch (e) { console.error(e); $("view").hidden = true; say('הדף הזה נפתח מחדר החדשות: ב"לאישור", בפוסט וידאו, "לבחור סרטון וליצור".', true); }
