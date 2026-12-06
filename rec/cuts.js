// Cutting the take itself (version 13, docs/phone_recording.md, "Cuts, markers and subtitles"): the edit's `cuts`
// (edit.js) leave take ranges out of the output. This file finds the silences in Eliran's voice ("🔇 הסר שתיקות",
// all in the browser, no PC) and makes the output's sound: the take-clock mix with the cut parts taken out and a short
// fade at every join. Plain functions on Float32Arrays, so Node tests can run them (tests/studio/edit_format.mjs).
import { keptRanges, allCuts } from "./edit.js?v=23";

// How eager "הסר שתיקות" is: the shortest pause that is cut, and how much quiet is left on each side of it.
export const SILENCE = {
  long: { name: "רק הפסקות ארוכות", minMs: 1200, padMs: 200 },
  normal: { name: "רגיל", minMs: 700, padMs: 150 },
  tight: { name: "הדוק", minMs: 400, padMs: 100 },
};
const WIN_MS = 20;

// The silences in a mono voice (samples at sr): [{from, to}] in ms from the first sample, each at least
// minMs long before padding (at the very start and end: anything that leaves 200 ms after the padding), with padMs of the quiet kept next to the speech on both sides (only on the speech side
// at the very start and end). Quiet = 30 dB under the loud speech (the 90th percentile of the 20 ms windows that are
// above -60 dBFS), and never above -55 dBFS when the take is very quiet; nothing when there is no speech at all.
export function findSilences(samples, sr, { minMs = 700, padMs = 150 } = {}) {
  const lv = levels(samples, sr);
  if (!lv) return []; // no speech: nothing to cut
  const { db, thr } = lv, n = db.length;
  const out = [];
  let i = 0;
  while (i < n) {
    if (db[i] >= thr) { i++; continue; }
    let j = i;
    while (j < n && db[j] < thr) j++;
    const a = i * WIN_MS, b = j >= n ? samples.length / sr * 1000 : j * WIN_MS;
    const edge = i === 0 || j >= n; // quiet before the first word / after the last one: cut even when short
    if (b - a >= (edge ? padMs + 200 : minMs)) {
      const from = i === 0 ? 0 : a + padMs, to = j >= n ? b : b - padMs;
      if (to - from >= 200) out.push({ from: Math.round(from), to: Math.round(to) });
    }
    i = j;
  }
  return out;
}

// The loudness of each 20 ms window and the level under which it counts as quiet; null when there is no speech.
function levels(samples, sr) {
  const win = Math.max(1, Math.round(sr * WIN_MS / 1000)), n = Math.floor(samples.length / win);
  if (!n) return null;
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * win, e = k + win; k < e; k++) s += samples[k] * samples[k];
    db[i] = 10 * Math.log10(s / win + 1e-12);
  }
  const loud = [...db].filter((x) => x > -60).sort((a, b) => a - b);
  if (loud.length < 5) return null;
  const p90 = loud[Math.floor(loud.length * 0.9)];
  return { db, thr: Math.min(-30, Math.max(p90 - 30, -55)) };
}

// Where someone speaks (version 16, the music ducks there): [{from, to}] ms from the first sample, pauses shorter than
// gapMs joined. Nothing when there is no speech.
export function voiceRanges(samples, sr, gapMs = 700) {
  const lv = levels(samples, sr);
  if (!lv) return [];
  const out = [];
  lv.db.forEach((x, i) => {
    if (x < lv.thr) return;
    const from = i * WIN_MS, last = out[out.length - 1];
    if (last && from - last.to < gapMs) last.to = from + WIN_MS;
    else out.push({ from, to: from + WIN_MS });
  });
  return out.filter((r) => r.to - r.from >= 60); // a single click is not speech
}

// The speech ranges (the complement of the silences inside [0, totalMs]) -> [{from, to}].
export function speechRanges(silences, totalMs) {
  const out = [];
  let at = 0;
  for (const s of silences) { if (s.from > at) out.push({ from: at, to: s.from }); at = Math.max(at, s.to); }
  if (at < totalMs) out.push({ from: at, to: totalMs });
  return out;
}

// The channels (Float32Arrays at sr, on the take clock) with only the kept ranges (ms), joined, with a fadeMs fade
// out and in at every join so a cut does not click. -> new Float32Arrays.
export function cutSamples(channels, sr, kept, fadeMs = 6) {
  const len = channels[0]?.length || 0;
  const spans = kept.map((r) => [Math.max(0, Math.round(r.from / 1000 * sr)), Math.min(len, Math.round(r.to / 1000 * sr))]).filter(([a, b]) => b > a);
  const total = spans.reduce((s, [a, b]) => s + b - a, 0), F = Math.max(1, Math.round(fadeMs / 1000 * sr));
  return channels.map((src) => {
    const out = new Float32Array(total);
    let o = 0;
    spans.forEach(([a, b], k) => {
      out.set(src.subarray(a, b), o);
      const n = b - a;
      if (k > 0) for (let i = 0; i < Math.min(F, n); i++) out[o + i] *= i / F;                       // in after a join
      if (k < spans.length - 1) for (let i = 0; i < Math.min(F, n); i++) out[o + n - 1 - i] *= i / F; // out before one
      o += n;
    });
    return out;
  });
}

// An AudioBuffer on the take clock -> the output's sound (the cuts taken out); the same buffer when there are none.
export function cutBuffer(buf, edit, takeMs) {
  if (!buf || !allCuts(edit).length) return buf;
  const kept = keptRanges(edit, takeMs ?? buf.duration * 1000);
  const chans = cutSamples([...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c)), buf.sampleRate, kept);
  const out = new AudioBuffer({ length: Math.max(1, chans[0].length), numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  chans.forEach((d, c) => out.copyToChannel(d, c));
  return out;
}

// "🔇 הסר שתיקות": the silences of the voice (an AudioBuffer of the processed voice, which starts voiceStart ms into
// the take) as cuts on the take clock, tagged auto: true so "↺ החזר שתיקות" can take them back.
export function silenceCuts(voice, voiceStart, level = "normal") {
  const opt = SILENCE[level] || SILENCE.normal;
  return findSilences(voice.getChannelData(0), voice.sampleRate, opt)
    .map((s) => ({ from: s.from === 0 ? 0 : Math.round(s.from + voiceStart), to: Math.round(s.to + voiceStart), auto: true }));
}
