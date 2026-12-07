// The computer's ways into the page (version 18, studio plan session 7): keyboard shortcuts and the mouse wheel in the
// editor, files dragged in from the computer, and Ctrl+V of a picture or a link (session 6 of docs/upgrade_plan.md).
// The wide layout itself is CSS (index.html, min-width 1024px).
// Keys are matched by their place (e.code), so they work with a Hebrew keyboard layout too.
export const desk = () => matchMedia("(min-width: 1024px)").matches;

const $ = (id) => document.getElementById(id);
const typing = (t) => !!t && (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT"
  || (t.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "file"].includes(t.type)));
// sheets over the page, the topmost first, with the button that closes each
const OVERLAYS = [["render", "r-cancel"], ["settings", "set-close"], ["result", "again"], ["studio", "st-close"], ["takes", "takes-close"]];
const overlay = () => OVERLAYS.find(([id]) => !$(id).hidden);

// ctx: {editor, importTakes(files), addClips(files), say(text, bad), live: {active(), toggle(), retake(), stop()}}
export function initDesk(ctx) {
  const { editor } = ctx;
  const editing = () => editor.active && !editor.rendering;
  let space = false;

  addEventListener("keydown", (e) => {
    if (e.code === "Escape") {
      const o = overlay();
      if (typing(e.target)) { e.target.blur(); return; }
      if (o) { if (!(o[0] === "render" && editor.rendering)) $(o[1]).click(); } // a running render is stopped only by its button
      else if (editing()) editor.cmd.escape();
      return;
    }
    // while recording (version 19): Space = pause / go on, R = "↺ שוב", Enter = finish
    const live = ctx.live;
    if (live?.active() && !editing() && !overlay() && !typing(e.target) && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const act = e.code === "Space" ? live.toggle : e.code === "KeyR" ? live.retake : e.code === "Enter" || e.code === "NumpadEnter" ? live.stop : null;
      if (act) { e.preventDefault(); if (!e.repeat) { if (e.target?.tagName === "BUTTON") e.target.blur(); act(); } }
      return;
    }
    if (!editing() || overlay() || typing(e.target) || e.altKey) return;
    const range = e.target?.type === "range", c = editor.cmd;
    let act = null;
    if (e.ctrlKey || e.metaKey) {
      if (e.code === "KeyZ" && !e.shiftKey) act = c.undo;
      else if ((e.code === "KeyZ" && e.shiftKey) || e.code === "KeyY") act = c.redo; // session 5
      else if (e.code === "KeyS") act = () => editor.flushSave(); // it saves by itself; no "save page as"
      // session 8: copy, duplicate (Ctrl+V is the paste event below: a picture or a link first, else the copied item)
      else if (e.code === "KeyC" && !e.shiftKey && editor.state?.sel) act = () => c.copy();
      else if (e.code === "KeyD" && !e.shiftKey && editor.state?.sel) act = () => c.dup(); // not "bookmark this page"
    } else if (e.code === "Space" || e.code === "KeyK") act = () => !e.repeat && c.toggle();
    else if (e.code === "KeyJ") act = () => c.nudge(-2000);
    else if (e.code === "KeyL") act = () => c.nudge(2000);
    // the timeline runs right to left: the left arrow goes on in time
    else if (e.code === "ArrowLeft" && !range) act = () => c.nudge(e.shiftKey ? 1000 : 1000 / 30);
    else if (e.code === "ArrowRight" && !range) act = () => c.nudge(e.shiftKey ? -1000 : -1000 / 30);
    else if (e.code === "Home" && !range) act = () => c.jump(0);
    else if (e.code === "End" && !range) act = () => c.jump(Infinity);
    else if (e.code === "KeyS") act = () => !e.repeat && c.cut();
    else if (e.code === "Delete" || e.code === "Backspace") act = () => !e.repeat && c.del();
    else if (e.code === "Equal" || e.code === "NumpadAdd") act = () => c.zoom(1.5);
    else if (e.code === "Minus" || e.code === "NumpadSubtract") act = () => c.zoom(1 / 1.5);
    if (!act) return;
    e.preventDefault();
    if (e.code === "Space") { space = true; if (e.target?.tagName === "BUTTON") e.target.blur(); } // not also a click
    act();
  });
  addEventListener("keyup", (e) => { if (e.code === "Space" && space) { space = false; e.preventDefault(); } });

  // the wheel on the strips: zoom around the playhead; Shift (or a sideways swipe) moves in time
  $("ed-tl").addEventListener("wheel", (e) => {
    if (!editing() || e.ctrlKey) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? 33 : 1, dx = e.deltaX * px, dy = e.deltaY * px;
    if (e.shiftKey) editor.cmd.scroll(dy || dx);
    else if (Math.abs(dx) > Math.abs(dy)) editor.cmd.scroll(-dx);
    else editor.cmd.zoom(Math.exp(-dy * 0.0015));
  }, { passive: false });

  // ---- files dragged in ---------------------------------------------------------------------------------------
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const zoneOf = (e) => (e.target.closest?.(".stage") ? "pop" : "bg"); // on Eliran = pop-up; anywhere else = background
  const clear = () => { delete document.body.dataset.drop; };
  addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // else the browser opens the file instead of the page
    e.dataTransfer.dropEffect = "copy";
    document.body.dataset.drop = zoneOf(e);
  });
  addEventListener("dragleave", (e) => { if (!e.relatedTarget) clear(); });
  addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const zone = zoneOf(e), files = [...e.dataTransfer.files];
    clear();
    const perf = files.filter((f) => /\.eliperf$/i.test(f.name)), rest = files.filter((f) => !perf.includes(f));
    if (editor.rendering) { ctx.say("רגע, הרנדר עוד רץ.", true); setTimeout(() => ctx.say(""), 3000); return; }
    if (perf.length) { ctx.importTakes(perf); return; }
    if (editor.active) {
      const r = $("ed-comp").getBoundingClientRect();
      const at = zone === "pop" ? { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) } : null;
      editor.cmd.drop(rest, zone, at);
      return;
    }
    const videos = rest.filter((f) => f.type.startsWith("video/"));
    if (videos.length) ctx.addClips(videos);
    else { ctx.say("תמונות ומוזיקה גוררים לתוך העורך (✂ ערוך על הקלטה).", true); setTimeout(() => ctx.say(""), 4000); }
  });
  const clamp = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

  // ---- Ctrl+V in the editor (session 6, the media window): a picture or a file goes into the project (as a pop-up when
  // the window is closed), a link is brought by the media window (links.js). Not while typing in a field.
  addEventListener("paste", (e) => {
    if (!editing() || overlay() || typing(e.target)) return;
    const files = [...(e.clipboardData?.files || [])], text = e.clipboardData?.getData("text/plain") || "";
    if (!files.length && !/https?:\/\//i.test(text)) { // nothing from outside: the item copied with Ctrl+C (session 8)
      if (editor.cmd.hasClip()) { e.preventDefault(); editor.cmd.pasteItem(); }
      return;
    }
    e.preventDefault();
    editor.cmd.paste(files, text);
  });
}
