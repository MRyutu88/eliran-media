// Sound effects (version 23, docs/phone_recording.md, "Title presets and sound effects"): short sounds placed on the
// timeline (edit.sfx = [{id, t, snd, vol}], take clock like every item). snd = a built-in sound (SOUNDS, made here in
// code: no files, no rights to clear; "slop" (version 35) is a short recorded word, sfx_voice.js, with the echo made here) or "media:<id>" = a file of the user's (IndexedDB, kind "audio", the same store
// as the music). The user's sounds are also kept in a list in localStorage (loadSounds), so they show in the picker of
// every video on this device and the media cleanup keeps them (app.js gcMedia).
// The editor's playback and the render use the same addSfx(), so they sound the same.
import { seqOf } from "./seq.js";
import { softLimit } from "./music.js";
import { SLOP_PCM, SLOP_RATE } from "./sfx_voice.js";

export const SFX_VOL = 0.8;

// ---- the built-in sounds: each a pure function of the sample rate (a fixed seed), mono, normalised -------------
const TAU = Math.PI * 2;
const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1; };
// a band-pass on x in place, its center frequency per sample f(i) (RBJ biquad)
function bandpass(x, sr, f, q) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const w = TAU * Math.min(sr * 0.45, Math.max(20, f(i))) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    const y = (al * x[i] - al * x2 + 2 * Math.cos(w) * y1 - (1 - al) * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
const env = (t, a, T, r) => Math.min(1, t / a, Math.max(0, T - t) / r); // attack / release ramps
// a tone with its own phase: f(t) Hz, shape(phase) -> sample
function tone(d, sr, from, len, f, shape, gain) {
  let ph = 0;
  for (let i = 0; i < len && from + i < d.length; i++) {
    const t = i / sr;
    ph += TAU * f(t) / sr;
    d[from + i] += shape(ph, t) * gain(t);
  }
}
const sq = (ph) => Math.tanh(3 * Math.sin(ph)); // a soft square
const saw = (ph) => { let s = 0; for (let k = 1; k <= 8; k++) s += Math.sin(k * ph) / k; return s * 0.6; };

// the dry "SLOP" (sfx_voice.js) as samples -1..1 at its own rate (decoded once)
let slopDry = null;
function slopVoice() {
  if (slopDry) return slopDry;
  const bin = atob(SLOP_PCM), n = bin.length >> 1;
  slopDry = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); slopDry[i] = (v >= 32768 ? v - 65536 : v) / 32768; }
  return slopDry;
}

const MAKERS = {
  whoosh: { name: "ווש", ms: 650, make(d, sr) {
    const R = rng(11), n = d.length;
    for (let i = 0; i < n; i++) d[i] = R();
    bandpass(d, sr, (i) => 350 + 3200 * Math.sin(Math.PI * i / n) ** 2, 1.2);
    for (let i = 0; i < n; i++) d[i] *= Math.sin(Math.PI * i / n) ** 1.6;
  } },
  boom: { name: "בום", ms: 1300, make(d, sr) {
    const R = rng(7);
    tone(d, sr, 0, d.length, (t) => 38 + 90 * Math.exp(-t * 11), Math.sin, (t) => Math.exp(-t * 3.2) * env(t, 0.002, 9, 1));
    let lp = 0;
    for (let i = 0; i < d.length; i++) { lp += (R() - lp) * 0.25; const t = i / sr; d[i] = Math.tanh(1.6 * (d[i] + lp * Math.exp(-t * 45) * 0.9)); }
  } },
  pop: { name: "פופ", ms: 160, make(d, sr) {
    tone(d, sr, 0, d.length, (t) => 280 + 5200 * t, Math.sin, (t) => env(t, 0.002, 1, 1) * Math.exp(-t * 30));
  } },
  ding: { name: "דינג", ms: 1600, make(d, sr) {
    for (const [m, a, k] of [[1, 1, 3], [2.76, 0.4, 5], [5.4, 0.22, 8], [8.93, 0.1, 12]])
      tone(d, sr, 0, d.length, () => 1250 * m, Math.sin, (t) => a * env(t, 0.003, 9, 1) * Math.exp(-t * k));
  } },
  sparkle: { name: "נצנוץ", ms: 1100, make(d, sr) {
    [1047, 1319, 1568, 2093, 2637, 3136].forEach((f, j) => {
      const at = Math.round(j * 0.065 * sr);
      tone(d, sr, at, d.length - at, () => f, (ph) => Math.sin(ph) + 0.3 * Math.sin(2 * ph), (t) => 0.5 * env(t, 0.003, 9, 1) * Math.exp(-t * 5));
    });
  } },
  riser: { name: "מתח", ms: 1600, make(d, sr) {
    const R = rng(3), n = d.length, T = n / sr, nz = new Float32Array(n);
    for (let i = 0; i < n; i++) nz[i] = R();
    bandpass(nz, sr, (i) => 400 * 15 ** (i / n), 2);
    tone(d, sr, 0, n, (t) => 180 * 4 ** (t / T), saw, () => 0.25);
    for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (d[i] + nz[i] * 1.4) * (t / T) ** 2 * env(t, 0.01, T, 0.03); }
  } },
  alarm: { name: "אזעקה", ms: 1000, make(d, sr) {
    for (let j = 0; j < 8; j++) {
      const at = Math.round(j * 0.125 * sr), len = Math.round(0.12 * sr), f = j % 2 ? 720 : 960;
      tone(d, sr, at, len, () => f, sq, (t) => 0.5 * env(t, 0.004, 0.12, 0.01));
    }
  } },
  scratch: { name: "תקליט", ms: 480, make(d, sr) {
    const R = rng(5), n = d.length, T = n / sr;
    for (let i = 0; i < n; i++) d[i] = R();
    const sweep = (i) => { const t = i / sr; return 700 + 2600 * Math.abs(Math.sin(Math.PI * t / T * 2.2)); };
    bandpass(d, sr, sweep, 3);
    tone(d, sr, 0, n, (t) => 90 + 260 * Math.abs(Math.sin(Math.PI * t / T * 2.2)), saw, () => 0.15);
    for (let i = 0; i < n; i++) { const t = i / sr; d[i] *= env(t, 0.005, T, 0.06); }
  } },
  glitch: { name: "גליץ'", ms: 520, make(d, sr) {
    const R = rng(19), n = d.length;
    let i = 0;
    while (i < n) {
      const len = Math.round((0.025 + 0.04 * (R() + 1) / 2) * sr), kind = Math.floor((R() + 1) * 1.5), f = 200 + 1800 * (R() + 1) / 2;
      for (let k = 0; k < len && i + k < n; k++) {
        const t = k / sr;
        d[i + k] = kind === 0 ? sq(TAU * f * t) * 0.6 : kind === 1 ? R() * 0.7 : 0;
      }
      i += len;
    }
    let hold = 0; // sample-and-hold + 4-bit steps
    for (let k = 0; k < n; k++) { if (k % 6 === 0) hold = Math.round(d[k] * 8) / 8; d[k] = hold; }
  } },
  drumroll: { name: "תופים", ms: 2000, make(d, sr) {
    const R = rng(23);
    const hit = (at, a) => {
      const len = Math.round(0.08 * sr);
      for (let k = 0; k < len && at + k < d.length; k++) { const t = k / sr; d[at + k] += a * (R() * 0.8 * Math.exp(-t * 45) + Math.sin(TAU * 190 * t) * 0.5 * Math.exp(-t * 35)); }
    };
    let t = 0, gap = 0.09;
    while (t < 1.2) { hit(Math.round(t * sr), 0.35 + 0.5 * t / 1.2); t += gap; gap = Math.max(0.032, gap * 0.94); }
    const at = Math.round(1.25 * sr), nz = new Float32Array(d.length - at);
    for (let k = 0; k < nz.length; k++) nz[k] = R();
    bandpass(nz, sr, () => 6000, 0.7);
    for (let k = 0; k < nz.length; k++) { const s = k / sr; d[at + k] += nz[k] * 1.4 * Math.exp(-s * 3.5) + Math.sin(TAU * 90 * s) * Math.exp(-s * 9); }
  } },
  bleeps: { name: "ביפ בופ", ms: 760, make(d, sr) {
    const notes = [1568, 2093, 1319, 2349, 1760, 2637, 3136];
    notes.forEach((f, j) => {
      const at = Math.round(j * 0.1 * sr), len = Math.round(0.085 * sr);
      tone(d, sr, at, len, () => f, sq, (t) => 0.35 * env(t, 0.003, 0.085, 0.008));
    });
  } },
  slide: { name: "משרוקית", ms: 900, make(d, sr) {
    const T = d.length / sr;
    tone(d, sr, 0, d.length, (t) => 1500 * 0.22 ** (t / T) * (1 + 0.025 * Math.sin(TAU * 7 * t)), (ph) => Math.sin(ph) + 0.15 * Math.sin(2 * ph),
      (t) => 0.7 * env(t, 0.02, T, 0.09));
  } },
  sad: { name: "וואה וואה", ms: 2100, make(d, sr) {
    [[233.1, 0, 0.36], [220, 0.38, 0.36], [207.7, 0.76, 0.36], [196, 1.14, 0.95]].forEach(([f, at, len], j) => {
      const vib = j === 3 ? 0.03 : 0;
      tone(d, sr, Math.round(at * sr), Math.round(len * sr), (t) => f * (1 + vib * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 3)), saw,
        (t) => 0.55 * env(t, 0.04, len, 0.08));
    });
  } },
  typing: { name: "מקלדת", ms: 900, make(d, sr) {
    const R = rng(31), nz = new Float32Array(d.length);
    let t = 0.01;
    while (t < 0.82) {
      const at = Math.round(t * sr), a = 0.5 + 0.4 * (R() + 1) / 2;
      for (let k = 0; k < Math.round(0.02 * sr) && at + k < d.length; k++) nz[at + k] += R() * a * Math.exp(-k / sr * 260);
      t += 0.06 + 0.06 * (R() + 1) / 2;
    }
    bandpass(nz, sr, () => 3200, 1.4);
    d.set(nz);
  } },
  // version 35
  slop: { name: "סלופ", ms: 2600, make(d, sr) { // the word, deep, then a dark echo: 300 ms apart, each repeat darker
    const v = slopVoice(), step = SLOP_RATE / sr, n = Math.min(d.length, Math.floor((v.length - 1) / step));
    for (let i = 0; i < n; i++) { const p = i * step, j = Math.floor(p), f = p - j; d[i] = v[j] * (1 - f) + v[j + 1] * f; }
    const D = Math.round(0.3 * sr), a = 1 - Math.exp(-TAU * 1800 / sr);
    let lp = 0;
    for (let i = D; i < d.length; i++) { lp += (d[i - D] - lp) * a; d[i] += 0.52 * lp; }
  } },
  fart: { name: "פלוץ", ms: 1150, make(d, sr) { // a buzzing low pulse that wobbles in pitch and loudness, ending in sputters
    const R = rng(41), n = d.length, T = n / sr;
    let wob = 0, ph = 0, gate = 1, gateLeft = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (i % 64 === 0) wob += (R() - wob) * 0.18;
      const f = (118 - 34 * t / T) * (1 + 0.16 * wob + 0.05 * Math.sin(TAU * 6 * t));
      ph += f / sr; ph -= Math.floor(ph);
      if (t > T * 0.62 && --gateLeft <= 0) { gate = R() > -0.1 ? 1 : 0.08; gateLeft = Math.round((0.025 + 0.05 * (R() + 1) / 2) * sr); }
      const pulse = ph < 0.22 ? Math.sin(Math.PI * ph / 0.22) : -0.12; // a narrow pulse: the "lip" buzz
      d[i] = (pulse + 0.25 * R()) * gate * env(t, 0.015, T, 0.06) * (0.75 + 0.25 * Math.sin(TAU * 9 * t + 2 * wob));
    }
    bandpass(d, sr, (i) => 520 - 220 * i / n, 0.6);
    for (let i = 0; i < n; i++) d[i] = Math.tanh(2.2 * d[i]);
  } },
  censor: { name: "צנזורה", ms: 1000, make(d, sr) { // the TV "bleep": a steady 1 kHz tone
    tone(d, sr, 0, d.length, () => 1000, Math.sin, (t) => env(t, 0.004, d.length / sr, 0.01));
  } },
};
export const SOUNDS = Object.fromEntries(Object.entries(MAKERS).map(([k, v]) => [k, { name: v.name, ms: v.ms }]));

const made = new Map(); // "id|sr" -> AudioBuffer
// A built-in sound as an AudioBuffer at sampleRate (cached). Unknown id -> null.
export function synth(id, sampleRate = 48000) {
  const m = MAKERS[id];
  if (!m) return null;
  const key = id + "|" + sampleRate;
  if (made.has(key)) return made.get(key);
  const d = new Float32Array(Math.round(m.ms / 1000 * sampleRate));
  m.make(d, sampleRate);
  let peak = 0;
  for (const x of d) peak = Math.max(peak, Math.abs(x));
  const g = peak > 0 ? 0.85 / peak : 0;
  for (let i = 0; i < d.length; i++) d[i] *= g;
  const F = Math.min(d.length >> 1, Math.round(0.004 * sampleRate)); // no click at the very end
  for (let i = 0; i < F; i++) d[d.length - 1 - i] *= i / F;
  const buf = new AudioBuffer({ length: Math.max(1, d.length), numberOfChannels: 1, sampleRate });
  buf.getChannelData(0).set(d);
  made.set(key, buf);
  return buf;
}

// ---- the user's own sounds on this device (localStorage, the files in IndexedDB "media:<id>") ------------------
const LKEY = "eliran-rec-sounds";
export function loadSounds() {
  try {
    const l = JSON.parse(localStorage.getItem(LKEY));
    return Array.isArray(l) ? l.filter((x) => typeof x?.id === "string" && x.id.startsWith("media:")).map((x) => ({ id: x.id, name: String(x.name || "סאונד").slice(0, 30), ms: Number(x.ms) || 0 })) : [];
  } catch { return []; }
}
export function saveSounds(list) { try { localStorage.setItem(LKEY, JSON.stringify(list)); return true; } catch { return false; } }

// The name of a sound for the timeline and the panel.
export const soundName = (snd, mine = loadSounds()) => SOUNDS[snd]?.name || mine.find((x) => x.id === snd)?.name || "סאונד";

// ---- placing and mixing -----------------------------------------------------------------------------------------
// The sounds on the output clock: [{id, snd, vol, o}] (o = output ms). A sound inside a cut part is not heard; one at
// the start of a hold plays when the hold starts (as every item placed there).
export function sfxOut(edit, dur) {
  if (!edit.sfx?.length) return [];
  const S = seqOf(edit, dur), out = [];
  for (const x of edit.sfx) {
    if (!S.kept.some((r) => x.t >= r.from - 1 && x.t <= r.to + 1)) continue;
    out.push({ id: x.id, snd: x.snd, vol: x.vol ?? SFX_VOL, o: S.spanOut(x.t, x.t)[0] });
  }
  return out.sort((a, b) => a.o - b.o);
}

// buf = the output's sound so far (or null); list = sfxOut(); bufs = Map snd -> AudioBuffer at buf's rate (built-ins
// may be left out: synth() makes them). -> a new AudioBuffer outMs long (buf is not changed), or buf when there is
// nothing to add.
export function addSfx(buf, list, bufs, outMs, sampleRate = 48000) {
  const sr = buf?.sampleRate || sampleRate;
  const got = list.map((x) => ({ ...x, b: bufs?.get(x.snd) || synth(x.snd, sr) })).filter((x) => x.b && x.b.sampleRate === sr && x.vol > 0);
  if (!got.length) return buf;
  const n = Math.max(1, buf?.length || Math.round(outMs / 1000 * sr));
  const ch = Math.min(2, Math.max(buf?.numberOfChannels || 1, ...got.map((x) => x.b.numberOfChannels)));
  const out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr });
  const data = [...Array(ch)].map((_, c) => out.getChannelData(c));
  if (buf) for (let c = 0; c < ch; c++) data[c].set(buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)).subarray(0, n));
  for (const x of got) {
    const a = Math.round(x.o / 1000 * sr);
    for (let c = 0; c < ch; c++) {
      const s = x.b.getChannelData(Math.min(c, x.b.numberOfChannels - 1)), d = data[c];
      for (let i = 0; i < s.length && a + i < n; i++) if (a + i >= 0) d[a + i] += s[i] * x.vol;
    }
  }
  for (const d of data) softLimit(d);
  return out;
}
// The user's sound files an edit needs (media ids, without "media:").
export const sfxMediaIds = (edit) => [...new Set((edit?.sfx || []).map((x) => x.snd).filter((s) => String(s).startsWith("media:")).map((s) => s.slice(6)))];
