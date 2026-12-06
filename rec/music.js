// The music strip (version 16, docs/phone_recording.md, "Music, pop-up video and the studio's media"): edit.music
// {track, vol, duck, from} = one track under the whole video, lowered while Eliran speaks. It is added on the OUTPUT
// clock, after the cuts, so it plays on without a jump where the take is cut. The editor's playback and the render use
// the same addMusic(), so they sound the same. (On the PC the same idea was only `render_video.py music`.)
import { seqOf } from "./seq.js?v=25";
import { voiceRanges } from "./cuts.js?v=25";

export const MUSIC_VOL = 0.2, MUSIC_DUCK = 0.65; // a new music strip: the track at 20%, 65% lower while he talks
export const DUCKS = [[0, "בלי"], [0.4, "עדינה"], [0.65, "רגילה"], [0.85, "חזקה"]];
const ATTACK = 150, RELEASE = 500; // ms: down before the first word, back up after the last one
const GAP = 700;                   // a pause shorter than this keeps the music down
const FADE_IN = 1000, FADE_OUT = 1500;

// When someone speaks, on the output clock: the voice's speech (the processed voice, which starts voiceStart ms into
// the take) taken through the cuts. -> [{from, to}] ms, sorted, close ones joined.
export function duckRanges(voice, voiceStart, edit) {
  if (!voice) return [];
  const S = seqOf(edit), all = [];
  // version 21: where each voice range plays (a take moved or recorded again plays elsewhere; the holds are quiet)
  for (const r of voiceRanges(voice.getChannelData(0), voice.sampleRate, GAP))
    for (const [from, to] of S.outRanges(r.from + voiceStart, r.to + voiceStart)) if (to - from >= 20) all.push({ from, to });
  all.sort((a, b) => a.from - b.from);
  const out = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r.from - last.to < GAP) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

// How far down the music is at output time t: 0 = not at all, 1 = fully (the ranges sorted, as duckRanges gives them).
export function duckAt(ranges, t) {
  let d = 0;
  for (const r of ranges) {
    if (t < r.from - ATTACK) break;
    if (t > r.to + RELEASE) continue;
    d = Math.max(d, t < r.from ? 1 - (r.from - t) / ATTACK : t <= r.to ? 1 : 1 - (t - r.to) / RELEASE);
  }
  return d;
}

// A soft limit above 0.9 so voice + video + music never clip hard.
export function softLimit(d) {
  for (let i = 0; i < d.length; i++) {
    const x = d[i], ax = Math.abs(x);
    if (ax > 0.9) d[i] = Math.sign(x) * (0.9 + 0.1 * Math.tanh((ax - 0.9) / 0.1));
  }
}

// buf = the output's sound so far (AudioBuffer, or null), track = the decoded music at the same sample rate.
// -> a new AudioBuffer outMs long: buf + the track from `from` ms (looped when it is short) at vol, ducked in `ranges`,
// faded in and out. buf is not changed.
export function addMusic(buf, track, music, ranges, outMs) {
  const sr = buf?.sampleRate || track.sampleRate, n = Math.max(1, buf?.length || Math.round(outMs / 1000 * sr));
  const ch = Math.min(2, Math.max(buf?.numberOfChannels || 1, track.numberOfChannels));
  const out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr });
  const vol = music.vol ?? MUSIC_VOL, duck = music.duck ?? MUSIC_DUCK, len = track.length;
  const start = Math.round((music.from || 0) / 1000 * sr) % len;
  const ms = n / sr * 1000, fin = Math.min(FADE_IN, ms / 4), fout = Math.min(FADE_OUT, ms / 3);
  const gainAt = (t) => vol * (1 - duck * duckAt(ranges, t)) * Math.min(1, t / fin, Math.max(0, ms - t) / fout);
  const STEP = Math.max(1, Math.round(sr / 200)); // the gain every 5 ms, linear between
  const data = [...Array(ch)].map((_, c) => out.getChannelData(c));
  const src = [...Array(ch)].map((_, c) => track.getChannelData(Math.min(c, track.numberOfChannels - 1)));
  if (buf) for (let c = 0; c < ch; c++) data[c].set(buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)).subarray(0, n));
  let g1 = gainAt(0);
  for (let i = 0; i < n; i += STEP) {
    const g0 = g1, end = Math.min(n, i + STEP);
    g1 = gainAt(end / sr * 1000);
    for (let c = 0; c < ch; c++) {
      const d = data[c], s = src[c];
      for (let k = i; k < end; k++) d[k] += s[(start + k) % len] * (g0 + (g1 - g0) * (k - i) / (end - i));
    }
  }
  for (const d of data) softLimit(d);
  return out;
}
