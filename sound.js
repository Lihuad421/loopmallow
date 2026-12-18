// Offline stereo DSP is also the source of the Web Audio audition buffer.
// No audio clips, microphone or soundfont. Tail samples wrap into the loop.
import { validate, range, tracks, clamp, timing, pitches, rng, int, insist } from './score.js';
const tau = 2 * Math.PI;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const sine = (x) => Math.sin(tau * x);
const pans = [0, 0.065, 0.38, -0.045, -0.23, 0.18];
const gains = [0.86, 0.38, 0.18, 0.42, 0.22, 0.245];
export function events(score, order = score.chain, solo = -1) {
  validate(score);
  insist(
    Array.isArray(order) &&
      int(order.length, 1, 16) &&
      order.every((b) => int(b, 0, 3)) &&
      int(solo, -1, 5),
    '乐段顺序无效'
  );
  const result = [];
  const duration = timing(score, order.length * 16);
  for (let l = 0; l < 6; l++) {
    if (solo === -1 ? score.mute[l] : solo !== l) continue;
    const seq = [];
    order.forEach((b, n) => {
      for (let t = 0; t < 16; t++) {
        const j = n * 16 + t,
          col = b * 16 + t,
          v = score.notes[l][col];
        if (!v || !score.levels[l]) continue;
        const start = timing(score, j);
        const velocity = l < 3 ? [0, 0.36, 0.68, 1][v] : t % 4 === 0 ? 1 : t % 2 ? 0.79 : 0.89;
        seq.push({ l, col, v, j, start, velocity, keys: pitches(score, l, v) });
      }
    });
    seq.forEach((e, k) => {
      const stop = seq[k + 1]?.start ?? seq[0].start + duration;
      const max = l < 3 ? [0.36, 0.19, 0.118][l] : timing(score, [0, 0, 0, 4, 7, 3][l]);
      e.span = Math.min(max, (stop - e.start) * (l === 4 ? 0.97 : 0.86));
      result.push(e);
    });
  }
  return { events: result.sort((a, b) => a.start - b.start || a.l - b.l), duration };
}
function voice(e, rate, style, seed) {
  const { l, span, keys, velocity } = e;
  const tail = [0.06, 0.12, 0.035, 0.068, 0.42, 0.2][l];
  const dur = span + tail;
  const out = new Float32Array(Math.ceil(dur * rate));
  const random = rng(seed);
  const f = keys.map(hz);
  let prev = 0,
    lp = 0,
    lp2 = 0;
  const alpha = 1 - Math.exp((-tau * 6400) / rate);
  const timbre = style === 2 ? 0.46 : style === 3 ? 1.0 : 0.78;
  const hit = l < 3 ? 1 : Math.min(1, 2.7 * span);
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const impulse = 1 - Math.exp(-t * (l < 3 ? 3900 : l === 4 ? 82 : 470));
    const release = t < span ? 1 : ((dur - t) / tail) ** 2 * Math.exp(-(t - span) * 4);
    let v;
    switch (l) {
      case 0: {
        const phase = (style === 1 ? 47 : 51) * t + 2.28 * (1 - Math.exp(-t * 76));
        const wave = sine(phase) + 0.1 * sine(phase * 2);
        v = Math.tanh(wave * 1.43) * Math.exp(-t * 9.8) + (random() - 0.5) * 0.29 * Math.exp(-t * 260);
        break;
      }
      case 1: {
        const n = random() * 2 - 1;
        lp += alpha * (n - lp);
        lp2 += 0.21 * (lp - lp2);
        const air = (lp - lp2) * Math.exp(-t * 18);
        const body =
          sine(178 * t + 0.56 * (1 - Math.exp(-t * 48))) * 0.69 * Math.exp(-t * 26) +
          sine(322 * t) * 0.31 * Math.exp(-t * 46);
        v = body + air * (1.15 + 0.31 * Math.sin(410 * t) ** 4);
        break;
      }
      case 2: {
        const n = random() * 2 - 1;
        const z = n - prev;
        prev = n;
        lp += alpha * (z - lp);
        const metal = sine(5370 * t + 0.24 * sine(3871 * t));
        v = (lp * 0.9 + 0.13 * metal) * Math.exp(-t * (velocity > 0.9 ? 30 : 58));
        break;
      }
      case 3: {
        const x = f[0] * t;
        const bright = Math.exp(-t * 12);
        v =
          (sine(x) +
            (0.12 + bright * 0.27) * sine(2 * x) +
            timbre * 0.17 * sine(3 * x) +
            0.06 * sine(4 * x)) *
          (0.6 + 0.32 * Math.exp(-t * 8));
        break;
      }
      case 4: {
        v = 0;
        for (let k = 0; k < f.length; k++) {
          const x = t * f[k];
          const detune = 1 + (k % 2 ? -0.002 : 0.002);
          v +=
            (0.65 * sine(x + 0.07 * Math.exp(-t * 7) * sine(x * 2)) +
              0.32 * sine(x * detune) +
              0.16 * timbre * sine(x * 2)) *
            [1, 0.8, 0.66, 0.49][k];
        }
        v *= 0.56 * (0.39 + 0.61 * Math.exp(-t * 3.8));
        break;
      }
      default: {
        const x = f[0] * t + 0.005 * sine(5.1 * t);
        const glass = (0.07 + 0.058 * timbre) * Math.exp(-t * 15) * sine(x * 2);
        v =
          (sine(x + glass) + 0.2 * sine(x * 2.006) + 0.12 * timbre * sine(x * 3)) *
          (0.33 * hit + 0.76 * Math.exp(-t * 9));
      }
    }
    out[i] = v * velocity * impulse * release * gains[l];
  }
  return out;
}
export function render(score, { order = score.chain, solo = -1, rate = 32000, click = false } = {}) {
  insist(int(rate, 16000, 48000), '采样率应在 16–48 kHz 之间');
  const track = events(score, order, solo);
  const frames = Math.round(rate * track.duration);
  const L = new Float32Array(frames),
    R = new Float32Array(frames);
  const memo = new Map();
  for (const e of track.events) {
    const { l } = e;
    const id = [l, e.v, e.velocity, Math.round(e.span * rate), l < 3 ? e.col % 16 : 0].join('-');
    if (!memo.has(id)) memo.set(id, voice(e, rate, score.style, (e.col + 1) * 619 + l));
    const src = memo.get(id);
    const offset = Math.round(e.start * rate);
    const pan = pans[l],
      gain = score.levels[l] / 90;
    const left = gain * Math.sqrt(1 - pan),
      right = gain * Math.sqrt(1 + pan);
    for (let i = 0; i < src.length; i++) {
      const j = (offset + i) % frames;
      L[j] += src[i] * left;
      R[j] += src[i] * right;
    }
  }
  if (score.wet > 0) {
    const wet = score.wet / 100;
    const d = Math.round((45 / score.tempo) * rate);
    // Two early reflections + three cross-channel taps, always circular.
    const a = L.slice(),
      b = R.slice();
    for (const [delay, gain] of [
      [0.021 * rate, 0.15],
      [0.037 * rate, 0.12],
      [d, 0.34],
      [d * 2, 0.18],
      [d * 3, 0.085],
    ]) {
      let k = (frames - (Math.round(delay) % frames)) % frames;
      const g = gain * wet;
      for (let i = 0; i < frames; i++) {
        L[i] += b[k] * g;
        R[i] += a[(k + 239) % frames] * g;
        if (++k === frames) k = 0;
      }
    }
  }
  if (click)
    for (let j = 0; j < order.length * 16; j += 4) {
      const k = Math.round(timing(score, j) * rate);
      for (let i = 0; i < Math.round(0.049 * rate); i++) {
        const t = i / rate,
          val = 0.19 * sine((j % 16 ? 955 : 1460) * t) * Math.exp(-t * 109);
        L[k + i] += val;
        R[k + i] += val;
      }
    }
  let power = 0,
    peak = 0;
  for (let i = 0; i < frames; i++) {
    const l = (L[i] = 0.948 * Math.tanh(L[i] * 1.04)),
      r = (R[i] = 0.948 * Math.tanh(R[i] * 1.04));
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    power += l * l + r * r;
  }
  return { L, R, rate, frames, duration: frames / rate, peak, rms: Math.sqrt(power / (2 * frames)) };
}
export function waveform(audio, bins) {
  insist(int(bins, 1, 4096), '波形分段无效');
  return range(bins, (i) => {
    let peak = 0;
    const end = Math.floor(((i + 1) * audio.frames) / bins);
    for (let j = Math.floor((i * audio.frames) / bins); j < end; j++)
      peak = Math.max(peak, Math.abs(audio.L[j]), Math.abs(audio.R[j]));
    return peak;
  });
}
export function wav({ L, R, rate, frames }) {
  const data = new Uint8Array(44 + frames * 4);
  const view = new DataView(data.buffer);
  const word = (offset, value) => view.setUint16(offset, value, true);
  const quad = (offset, value) => view.setUint32(offset, value, true);
  const str = (pos, s) => {
    for (let i = 0; i < s.length; i++) data[pos + i] = s.charCodeAt(i);
  };
  str(0, 'RIFF');
  quad(4, 36 + frames * 4);
  str(8, 'WAVEfmt ');
  quad(16, 16);
  word(20, 1);
  word(22, 2);
  quad(24, rate);
  quad(28, rate * 4);
  word(32, 4);
  word(34, 16);
  str(36, 'data');
  quad(40, frames * 4);
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + 4 * i, Math.round(clamp(L[i], -1, 1) * 32767), true);
    view.setInt16(46 + 4 * i, Math.round(clamp(R[i], -1, 1) * 32767), true);
  }
  return data;
}
const ascii = (s) => [...s].map((x) => x.charCodeAt(0));
function varint(n) {
  const parts = [n & 127];
  while ((n >>>= 7) > 0) parts.unshift(128 | (n & 127));
  return parts;
}
function midiChunk(name, bytes) {
  const n = bytes.length;
  return [...ascii(name), n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...bytes];
}
export function midi(score, order = score.chain) {
  const { events: list } = events(score, order);
  const ticks = 480,
    beat = Math.round(6e7 / score.tempo),
    last = order.length * ticks * 4;
  const header = midiChunk('MThd', [0, 1, 0, 7, 1, 224]);
  const clock = midiChunk('MTrk', [
    0,
    255,
    81,
    3,
    beat >> 16,
    (beat >> 8) & 255,
    beat & 255,
    0,
    255,
    88,
    4,
    4,
    2,
    24,
    8,
    ...varint(last),
    255,
    47,
    0,
  ]);
  const parts = tracks.flatMap(({ id, program }, l) => {
    const ch = l < 3 ? 9 : l - 3,
      rows = [];
    const bytes = [0, 255, 3, id.length, ...ascii(id)];
    if (l >= 3) bytes.push(0, 192 + ch, program);
    for (const e of list)
      if (e.l === l)
        for (const key of e.keys) {
          const t = Math.round(e.start * score.tempo * 8);
          const end = clamp(Math.round((e.start + e.span) * score.tempo * 8), t + 1, last);
          const v = clamp(Math.round((126 * e.velocity * score.levels[l]) / 100), 1, 127);
          rows.push([t, 144 + ch, key, v], [end, 128 + ch, key, 0]);
        }
    let prev = 0;
    for (const [t, ...msg] of rows.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      bytes.push(...varint(t - prev), ...msg);
      prev = t;
    }
    bytes.push(...varint(last - prev), 255, 47, 0);
    return midiChunk('MTrk', bytes);
  });
  return Uint8Array.from([...header, ...clock, ...parts]);
}
