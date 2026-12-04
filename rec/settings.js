// "⚙ הגדרות" (docs/rec/body.md, voice.md): a bottom sheet with two tabs, so Eliran stays visible above it while tuning.
// "🕺 תנועה" = motion presets + the body extras (body.js); "🎤 קול" = the voice changer, a voice test, sound clean-up
// (voice.js). Every change applies at once (live, replay, editor) and is kept in localStorage. Settings are the look,
// not the performance: they are not take events, and replay / editor / render always use the current ones.
import { $, el as mk, btn, download, stamp } from "./ui.js";
import { GROUPS, DEFAULTS, saveSettings, loadPresets, savePresets, checkPresets, checkSettings, sameSettings, PRESET_FILE } from "./body.js";
import { VOICE_PRESETS, VOICE_DEFAULTS, checkVoice, saveVoice, applyPreset, presetOf, processVoice, workletSupported } from "./voice.js";

// ctx: {bodySettings, voiceSettings (both changed in place), say(text, bad), isRecording(), getLiveVoice(), micTrack(),
//       reopenMic(), getAudio() -> AudioContext, onBodyChanged(), onVoiceChanged()}
export function createSettings(ctx) {
  const { bodySettings, voiceSettings, say } = ctx;
  const ui = {
    btn: $("set-btn"), set: $("settings"), list: $("set-list"), close: $("set-close"), reset: $("set-reset"),
    tabBody: $("tab-body"), tabVoice: $("tab-voice"), presetInput: $("preset-input"),
  };
  let presets = loadPresets();         // motion presets (body.js)
  let monitorOn = false;               // "🎧 בזמן אמת"
  let setTimer = null, tab = "body";

  function section(title, hint) {
    const box = mk("section"), top = mk("div", "set-top");
    top.append(mk("b", "", title));
    box.append(top);
    if (hint) box.append(mk("p", "", hint));
    return box;
  }
  function slider(box, label, min, max, step, value, onInput, show) {
    const row = mk("label", "set-row"), input = mk("input"), val = mk("output");
    Object.assign(input, { type: "range", min, max, step, value });
    const paint = () => { val.textContent = show(Number(input.value)); };
    input.oninput = () => { onInput(Number(input.value)); paint(); };
    paint();
    row.append(mk("span", "", label), input, val);
    box.append(row);
    return input;
  }
  function bodyChanged() {
    saveSettings(bodySettings);
    clearTimeout(setTimer);
    setTimer = setTimeout(() => ctx.onBodyChanged(), 150); // the editor recomputes its body track
    paintPresets();
  }

  // ---- motion presets (body.js loadPresets/savePresets): tap = apply; the active one shows "•" once changed --------
  let presetBox = null;
  function paintPresets() { if (presetBox?.isConnected) fillPresets(presetBox); }
  function storePresets() {
    if (!savePresets(presets)) say("לא הצלחתי לשמור את הפריסטים בדפדפן.", true);
    paintPresets();
  }
  function fillPresets(box) {
    box.replaceChildren();
    const top = mk("div", "set-top");
    top.append(mk("b", "", "💾 פריסטים"));
    box.append(top);
    const cur = presets.list.find((p) => p.name === presets.active);
    const dirty = !!cur && !sameSettings(cur.body, bodySettings);
    box.append(mk("p", "", !presets.list.length ? "שומרים את ההגדרות של עכשיו בשם, וחוזרים אליהן בלחיצה."
      : cur ? (dirty ? `שינית מאז "${cur.name}". "עדכן" שומר את השינויים בתוכו, או לחיצה על פריסט מחזירה אותו.` : `פעיל: "${cur.name}" ✓`)
      : "לחיצה על פריסט מחזירה את ההגדרות שלו."));
    if (presets.list.length) {
      const row = mk("div", "chips");
      for (const p of presets.list) {
        const b = btn(p.name, () => applyBodyPreset(p.name), p.name === presets.active && dirty ? "dirty" : "");
        b.setAttribute("aria-pressed", String(p.name === presets.active));
        row.append(b);
      }
      box.append(row);
    }
    const act = mk("div", "chips");
    act.append(btn("+ שמור כפריסט חדש", savePresetNew));
    if (cur) {
      const up = btn(`⟳ עדכן את "${cur.name}"`, () => { cur.body = checkSettings(bodySettings); cur.at = Date.now(); storePresets(); say("הפריסט עודכן ✓"); setTimeout(() => say(""), 1500); });
      up.disabled = !dirty;
      act.append(up,
        btn("✎ שם", () => {
          const n = prompt("שם חדש לפריסט:", cur.name)?.trim().slice(0, 40);
          if (!n || n === cur.name) return;
          if (presets.list.some((p) => p.name === n)) { alert(`כבר יש פריסט בשם "${n}".`); return; }
          cur.name = n; presets.active = n; storePresets();
        }),
        btn("🗑 מחק", () => {
          if (!confirm(`למחוק את הפריסט "${cur.name}"? ההגדרות של עכשיו לא משתנות.`)) return;
          presets.list = presets.list.filter((p) => p !== cur); presets.active = null; storePresets();
        }, "danger"));
    }
    act.append(btn("⇩ גיבוי לקובץ", exportPresets), btn("⇧ טען מקובץ", () => ui.presetInput.click()));
    box.append(act);
  }
  function applyBodyPreset(name) {
    const p = presets.list.find((x) => x.name === name);
    if (!p) return;
    const d = checkSettings(p.body);
    for (const k of Object.keys(d)) bodySettings[k] = d[k];
    presets.active = name;
    savePresets(presets);
    bodyChanged();
    build();
  }
  function savePresetNew() {
    const name = prompt("שם לפריסט:", `פריסט ${presets.list.length + 1}`)?.trim().slice(0, 40);
    if (!name) return;
    const i = presets.list.findIndex((x) => x.name === name);
    if (i >= 0 && !confirm(`כבר יש פריסט בשם "${name}". להחליף אותו בהגדרות של עכשיו?`)) return;
    const entry = { name, at: Date.now(), body: checkSettings(bodySettings) };
    if (i >= 0) presets.list[i] = entry; else presets.list.push(entry);
    presets.active = name;
    storePresets();
    say(`נשמר: "${name}" ✓`); setTimeout(() => say(""), 1500);
  }
  // The backup file: every motion preset + the current voice settings.
  function exportPresets() {
    const file = { format: PRESET_FILE, version: 1, saved: new Date().toISOString(), active: presets.active, list: presets.list, voice: { ...voiceSettings } };
    download(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }), `${PRESET_FILE}-${stamp()}.json`);
  }
  ui.presetInput.onchange = async () => {
    const f = ui.presetInput.files?.[0];
    ui.presetInput.value = "";
    if (!f) return;
    let j;
    try { j = JSON.parse(await f.text()); } catch { j = null; }
    if (!j || j.format !== PRESET_FILE) { say("זה לא קובץ פריסטים של הדף הזה.", true); setTimeout(() => say(""), 3000); return; }
    if (j.version > 1) { say("הקובץ נשמר בגרסה חדשה יותר של הדף. לרענן את הדף.", true); return; }
    const inc = checkPresets(j);
    for (const p of inc.list) {
      const i = presets.list.findIndex((x) => x.name === p.name);
      if (i >= 0) presets.list[i] = p; else presets.list.push(p);
    }
    if (j.voice && confirm("בקובץ יש גם הגדרות קול. לטעון גם אותן?")) {
      const v = checkVoice(j.voice), clean = voiceSettings.clean;
      Object.assign(voiceSettings, v);
      voiceChanged();
      if (v.clean !== clean) ctx.reopenMic();
    }
    storePresets();
    build();
    say(`נטענו ${inc.list.length} פריסטים ✓`); setTimeout(() => say(""), 2000);
  };

  function buildBody(list) {
    presetBox = mk("section", "presets");
    fillPresets(presetBox);
    list.append(presetBox);
    for (const g of GROUPS) {
      const st = bodySettings[g.key], box = section(g.name, g.hint);
      const on = mk("button", "set-on");
      const paint = () => {
        on.setAttribute("aria-pressed", String(st.on)); on.textContent = st.on ? "פועל" : "כבוי";
        box.classList.toggle("off", !st.on);
      };
      on.onclick = () => { st.on = !st.on; paint(); bodyChanged(); };
      box.firstChild.append(on);
      for (const [key, label, min, max, stepV] of g.sliders) {
        const input = slider(box, label, min, max, stepV, st[key], (v) => { st[key] = v; bodyChanged(); }, (v) => `${Math.round(v * 100)}%`);
        input.dataset.key = `${g.key}.${key}`;
      }
      for (const [key, label] of g.switches || []) {
        const b = mk("button", "set-sw");
        const p2 = () => { b.setAttribute("aria-pressed", String(st[key])); b.textContent = (st[key] ? "✓ " : "") + label; };
        b.onclick = () => { st[key] = !st[key]; p2(); bodyChanged(); };
        p2();
        box.append(b);
      }
      paint();
      list.append(box);
    }
  }

  // ---- voice ("🎤 קול", voice.js) -----------------------------------------------------------------------------------
  function voiceChanged() {
    voiceSettings.preset = presetOf(voiceSettings);
    saveVoice(voiceSettings);
    ctx.getLiveVoice()?.update(voiceSettings);
    ctx.onVoiceChanged(); // the editor processes the take's sound again
  }
  const semis = (v) => (v > 0 ? `+${v}` : `${v}`);
  const vtest = { rec: null, raw: null, src: null, busy: false }; // "🎙 ניסיון": 5 s of raw mic, played with the voice
  async function voiceTestPlay() {
    if (!vtest.raw || vtest.busy) return;
    vtest.busy = true;
    try {
      try { vtest.src?.stop(); } catch { /* ended */ }
      const buf = await processVoice(vtest.raw, voiceSettings), actx = ctx.getAudio();
      const s = actx.createBufferSource();
      s.buffer = buf; s.connect(actx.destination); s.start();
      vtest.src = s;
    } catch (e) { console.warn("voice test", e); say("לא הצלחתי להשמיע את הניסיון.", true); }
    vtest.busy = false;
  }
  function voiceTestRecord() {
    if (vtest.rec) { vtest.rec.stop(); return; }
    const mic = ctx.micTrack();
    if (!mic) { say("צריך קודם \"הפעל מצלמה ומיקרופון\" (ושהמיקרופון יעבוד).", true); setTimeout(() => say(""), 3000); return; }
    const stream = new MediaStream([mic.clone()]), chunks = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      vtest.rec = null;
      try {
        const actx = ctx.getAudio(); await actx.resume();
        vtest.raw = await actx.decodeAudioData(await new Blob(chunks, { type: r.mimeType }).arrayBuffer());
        window.__rec.voiceTest = { secs: vtest.raw.duration };
      } catch (e) { console.warn("voice test decode", e); }
      if (tab === "voice" && !ui.set.hidden) build();
      voiceTestPlay();
    };
    r.start();
    vtest.rec = r;
    setTimeout(() => { if (r.state !== "inactive") r.stop(); }, 5000);
    build();
  }
  function buildVoice(list) {
    const fx = workletSupported();
    const box = section("🎤 הקול בווידאו", fx
      ? "הקול משתנה בכל וידאו: בהקלטה, ב\"נגן מחדש\" וברנדר. קובץ הביצוע שומר את הקול המקורי, אז אפשר להחליף קול גם אחרי שהקלטת ולרנדר שוב."
      : "הדפדפן הזה לא יודע לשנות קול (אין AudioWorklet), אז הקול יוצא מקורי. לנסות ב-Chrome מעודכן.");
    const row = mk("div", "chips"), cur = presetOf(voiceSettings);
    for (const p of VOICE_PRESETS) {
      const b = btn(p.name, () => { applyPreset(voiceSettings, p.id); voiceChanged(); build(); });
      b.setAttribute("aria-pressed", String(cur === p.id));
      row.append(b);
    }
    if (cur === "custom") { const b = mk("button", "", "מותאם"); b.setAttribute("aria-pressed", "true"); b.disabled = true; row.append(b); }
    box.append(row);
    const knobs = mk("div");
    knobs.style.cssText = "display:flex;flex-direction:column;gap:4px";
    if (!voiceSettings.on) knobs.style.opacity = ".4";
    const turnOn = () => { if (!voiceSettings.on) { voiceSettings.on = true; knobs.style.opacity = ""; } };
    const mark = () => { const p = presetOf(voiceSettings); row.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(VOICE_PRESETS[i]?.id === p))); };
    slider(knobs, "גובה", -12, 12, 1, voiceSettings.pitch, (v) => { turnOn(); voiceSettings.pitch = v; voiceChanged(); mark(); }, semis).dataset.key = "voice.pitch";
    slider(knobs, "גוון", -6, 6, 1, voiceSettings.formant, (v) => { turnOn(); voiceSettings.formant = v; voiceChanged(); mark(); }, semis).dataset.key = "voice.formant";
    knobs.append(mk("p", "", "גובה = כמה גבוה הקול (חצאי טונים). גוון = \"גודל\" הגרון: למעלה קטן ומצויר, למטה גדול. שניהם יחד מרחיקים מהקול האמיתי."));
    const rb = mk("button", "set-sw");
    const paintRb = () => { rb.setAttribute("aria-pressed", String(voiceSettings.robot)); rb.textContent = (voiceSettings.robot ? "✓ " : "") + "🤖 רובוטי (טון אחד קבוע)"; };
    rb.onclick = () => { turnOn(); voiceSettings.robot = !voiceSettings.robot; voiceChanged(); build(); };
    paintRb();
    knobs.append(rb);
    if (voiceSettings.robot) slider(knobs, "טון", 60, 300, 5, voiceSettings.robotHz, (v) => { voiceSettings.robotHz = v; voiceChanged(); }, (v) => `${v}Hz`);
    box.append(knobs);
    list.append(box);

    const test = section("🎧 לשמוע איך זה נשמע", "מקליטים 5 שניות ושומעים אותן עם הקול שנבחר. אחרי שינוי בהגדרות, \"השמע שוב\".");
    const tr = mk("div", "chips");
    const recB = btn(vtest.rec ? "■ עצור" : "🎙 הקלט ניסיון (5 ש׳)", voiceTestRecord);
    recB.disabled = ctx.isRecording();
    const playB = btn("▶ השמע שוב", voiceTestPlay);
    playB.disabled = !vtest.raw;
    const liveVoice = ctx.getLiveVoice();
    const monB = btn((monitorOn ? "✓ " : "") + "🎧 בזמן אמת", () => { monitorOn = !monitorOn; ctx.getLiveVoice()?.monitor(monitorOn); build(); });
    monB.setAttribute("aria-pressed", String(monitorOn));
    monB.disabled = !liveVoice;
    tr.append(recB, playB, monB);
    test.append(tr, mk("p", "set-note", "\"בזמן אמת\" רק עם אוזניות: בלי אוזניות הרמקול נכנס חזרה למיקרופון."));
    list.append(test);

    const q = section("✨ איכות הסאונד", "בכל ייצוא הקול מנוקה ומאוזן: מסנן רעש נמוך (רעידות, מזגן), דחיסה עדינה, עוצמה אחידה וחזקה (כמו בפודקאסט) ובלי עיוותים בשיא.");
    const cl = mk("button", "set-sw");
    cl.setAttribute("aria-pressed", String(voiceSettings.clean));
    cl.textContent = (voiceSettings.clean ? "✓ " : "") + "ניקוי רעשי רקע במיקרופון";
    cl.onclick = async () => { voiceSettings.clean = !voiceSettings.clean; saveVoice(voiceSettings); build(); await ctx.reopenMic(); };
    cl.disabled = ctx.isRecording();
    q.append(cl, mk("p", "set-note", "כבוי = הקול הכי טבעי בחדר שקט. דולק = פחות רעש רקע ברחוב או ליד מאוורר."));
    list.append(q);
  }

  function build() {
    ui.list.replaceChildren();
    ui.tabBody.setAttribute("aria-pressed", String(tab === "body"));
    ui.tabVoice.setAttribute("aria-pressed", String(tab === "voice"));
    if (tab === "voice") buildVoice(ui.list); else buildBody(ui.list);
  }
  function open(which) { if (which === "body" || which === "voice") tab = which; build(); ui.set.hidden = false; }
  ui.btn.onclick = () => open();
  ui.tabBody.onclick = () => { tab = "body"; build(); };
  ui.tabVoice.onclick = () => { tab = "voice"; build(); };
  ui.close.onclick = () => { ui.set.hidden = true; };
  ui.reset.onclick = () => {
    if (tab === "voice") {
      const clean = voiceSettings.clean;
      Object.assign(voiceSettings, JSON.parse(JSON.stringify(VOICE_DEFAULTS)), { clean });
      voiceChanged();
    } else {
      const d = JSON.parse(JSON.stringify(DEFAULTS));
      for (const k of Object.keys(d)) bodySettings[k] = d[k];
      bodyChanged();
    }
    build();
  };

  return { open, get presets() { return presets; }, get monitorOn() { return monitorOn; } };
}
