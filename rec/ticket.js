// A video ticket of the Newsroom (version 17, studio plan session 5). The Newsroom opens this page with the request in the
// URL fragment, so nothing passes through a server:
//   #op=<id>&t=<title>&s=<text>[&l=<links, one per line>][&m=<JSON>]  the text shows as a prompter over the stage (a DOM
//        layer, never in the video), and each take recorded meanwhile carries the ticket (take.opId, take.op {id,title,text},
//        take.opLinks, take.opMats), until ✕. m (session 10) = the ticket's news stories, the editor's "📰 חומרים" (media
//        window): [{id, t: title, s: summary, l: article, src: source, cat, img: [picture URLs], vid: [{site, id?, url}]}]
//   #send=<id>     the send card ("✨ ערוך לי") of the ticket's newest take
//   #project=<id>  the studio project of the ticket (or a project id) in the editor; without one, its newest take
//   #get=<url>     "שלח לסטודיו" on a material link: the studio panel offers the phone app or the PC
const KEY = "eliran-ticket"; // the open ticket, kept over a reload
const SIZES = [17, 21, 26], SPEEDS = [14, 24, 38]; // px; px a second
const MAX_MATS = 40, MAX_BYTES = 60000; // the stories of one ticket; their JSON (summaries are cut first when it is longer)
const http = (u) => typeof u === "string" && /^https?:\/\/\S+$/.test(u) && u.length < 2000;
const str = (v, n) => (typeof v === "string" ? v : "").slice(0, n);
// The stories of a ticket, checked field by field: anything else in them is dropped (they come from a link anyone can make)
export function cleanMats(list) {
  if (!Array.isArray(list)) return [];
  const out = list.slice(0, MAX_MATS).filter((m) => m && typeof m === "object").map((m) => ({
    id: str(m.id, 120), t: str(m.t, 200), s: str(m.s, 300), l: http(m.l) ? m.l : "", src: str(m.src, 80), cat: str(m.cat, 30),
    img: (Array.isArray(m.img) ? m.img : []).filter(http).slice(0, 4),
    vid: (Array.isArray(m.vid) ? m.vid : []).filter((v) => v && http(v.url)).slice(0, 3).map((v) => ({ site: str(v.site, 20), ...(v.id ? { id: str(String(v.id), 40) } : {}), url: v.url })),
  })).filter((m) => m.t || m.l);
  const size = () => JSON.stringify(out).length;
  if (size() > MAX_BYTES) out.forEach((m) => { m.s = ""; });
  while (out.length && size() > MAX_BYTES) out.pop();
  return out;
}
export function parseMats(raw) {
  if (!raw || raw.length > MAX_BYTES * 3) return [];
  try { return cleanMats(JSON.parse(raw)); } catch { return []; }
}

export function createTicket(ctx) {
  const $ = (id) => document.getElementById(id);
  const ui = { box: $("prompter"), title: $("pr-title"), text: $("pr-text"), auto: $("pr-auto"), size: $("pr-size"), hide: $("pr-hide"), close: $("pr-close") };
  let ticket = null, size = 1, speed = 0, folded = false, at = 0, last = 0;
  try { ticket = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* none */ }

  function paint() {
    ui.box.hidden = !ticket?.text;
    document.body.classList.toggle("has-ticket", !!ticket);
    if (!ticket) return;
    ui.title.textContent = ticket.title || "טקסט";
    ui.text.textContent = ticket.text || "";
    ui.text.style.fontSize = SIZES[size] + "px";
    ui.text.hidden = folded;
    ui.hide.textContent = folded ? "▼" : "▲";
    ui.hide.setAttribute("aria-label", folded ? "להציג את הטקסט" : "להסתיר את הטקסט");
    ui.auto.textContent = speed ? `⏬ ${speed}` : "⏬ ידני";
  }
  function set(next) {
    ticket = next;
    try { next ? localStorage.setItem(KEY, JSON.stringify(next)) : localStorage.removeItem(KEY); } catch { /* only in memory */ }
    folded = false;
    paint();
    if (next) ui.text.scrollTop = 0;
  }
  ui.close.onclick = () => set(null);
  ui.hide.onclick = () => { folded = !folded; paint(); };
  ui.size.onclick = () => { size = (size + 1) % SIZES.length; paint(); };
  ui.auto.onclick = () => { speed = (speed + 1) % (SPEEDS.length + 1); paint(); };

  // Auto scroll runs only while recording; a finger on the text moves it as usual and the scroll goes on from there
  function scroll(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (speed && ctx.recording() && !ui.box.hidden && !folded) {
      if (Math.abs(ui.text.scrollTop - at) > 2) at = ui.text.scrollTop;
      at += SPEEDS[speed - 1] * dt;
      ui.text.scrollTop = at;
    }
    requestAnimationFrame(scroll);
  }
  requestAnimationFrame(scroll);

  // what a new take carries
  const stamp = () => ticket ? {
    opId: ticket.id, op: { id: ticket.id, title: ticket.title, text: ticket.text }, ...(ticket.links.length ? { opLinks: ticket.links } : {}),
    ...(ticket.mats?.length ? { opMats: ticket.mats } : {}),
  } : {};
  const takesOf = async (id) => (await ctx.allTakes()).filter((t) => t.opId === id && t.kind !== "render"); // newest first
  const note = (text) => { ctx.say(text); setTimeout(() => ctx.say(""), 6000); };

  async function openSend(id) {
    const [t] = await takesOf(id);
    if (!t) return note("אין עדיין הקלטה לטיקט הזה בטלפון. מתחילים ב-\"🎙 הקלט\" בחדר החדשות.");
    ctx.studio.open(t);
  }
  async function openProject(id) {
    if (ctx.busy()) return;
    const takes = await takesOf(id);
    if (await ctx.studio.openFor(id, takes.map((t) => t.id))) return;
    if (!takes.length) return note("לא מצאתי בטלפון הזה פרויקט או הקלטה של הטיקט.");
    ctx.openEditor(takes[0]);
    note("עוד אין עריכה מהסטודיו: נפתחה ההקלטה עצמה.");
  }

  // The request in the address, read once and removed (a reload does not repeat it). Called when the model is up.
  async function run() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!["op", "send", "project", "get"].some((k) => q.get(k))) return;
    history.replaceState(null, "", location.pathname + location.search);
    const id = (k) => (/^[\w.-]{1,80}$/.test(q.get(k) || "") ? q.get(k) : "");
    if (id("op")) {
      set({ id: id("op"), title: (q.get("t") || "").slice(0, 120), text: (q.get("s") || "").slice(0, 8000),
        links: (q.get("l") || "").split("\n").filter((u) => /^https?:\/\/\S+$/.test(u)).slice(0, 20), mats: parseMats(q.get("m")) });
      if (!ticket.text) note(`🎙 ההקלטה תסומן לטיקט "${ticket.title}".`);
    } else if (id("send")) await openSend(id("send"));
    else if (id("project")) await openProject(id("project"));
    else if (/^https?:\/\/\S+$/.test(q.get("get") || "")) ctx.studio.get(q.get("get"));
  }
  const go = () => run().catch((e) => console.warn("ticket", e));

  // The stories of a ticket for the editor's "📰 חומרים": the take's own (recorded with the link), the open ticket's (the
  // link came after the take), the ticket's newest take with stories, else the copy in the studio repo (tickets/<id>.json)
  async function mats(id, take) {
    if (!id) return [];
    if (take?.opMats?.length) return take.opMats;
    if (ticket?.id === id && ticket.mats?.length) return ticket.mats;
    const t = (await takesOf(id)).find((x) => x.opMats?.length);
    if (t) return t.opMats;
    try { return cleanMats((await ctx.studio.ticket?.(id))?.materials); } catch { return []; }
  }

  paint();
  return { stamp, run: go, mats, get current() { return ticket; } };
}
