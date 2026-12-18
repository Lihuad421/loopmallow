import test from 'node:test';
import assert from 'node:assert/strict';
import { seedScore, timing, range, flat } from './score.js';
import { render, events, wav, waveform, midi } from './sound.js';
import { readMidi, convertMidi } from './midi-input.js';
const source = seedScore();
const pilot = render(source, { rate: 44100 });
test('44.1 kHz stereo has bounded peaks, energy and audible stereo difference', () => {
  assert.equal(pilot.frames, Math.round(timing(source, 64) * 44100));
  assert.ok(pilot.peak > 0.4 && pilot.peak < 0.95);
  assert.ok(pilot.rms > 0.04 && pilot.rms < 0.4);
  assert.ok(pilot.L.every(Number.isFinite) && pilot.R.every(Number.isFinite));
  assert.ok(pilot.L.some((v, i) => Math.abs(v - pilot.R[i]) > 0.01));
  const bins = waveform(pilot, 220);
  assert.equal(bins.length, 220);
  assert.equal(Math.max(...bins), Math.fround(pilot.peak));
});
test('WAV declares its real stereo sample length and interleaves signed PCM', () => {
  const raw = wav(pilot);
  assert.equal(raw.length, 44 + pilot.frames * 4);
  const v = Buffer.from(raw);
  assert.equal(v.subarray(0, 4).toString(), 'RIFF');
  assert.equal(v.subarray(8, 16).toString(), 'WAVEfmt ');
  assert.equal(v.readUInt32LE(4), raw.length - 8);
  assert.equal(v.readUInt16LE(22), 2);
  assert.equal(v.readUInt16LE(34), 16);
  assert.equal(v.readUInt32LE(24), 44100);
  assert.equal(v.readUInt32LE(40), raw.length - 44);
  for (const i of [7, 71, 4119, pilot.frames - 1]) {
    assert.equal(v.readInt16LE(44 + 4 * i), Math.round(pilot.L[i] * 32767));
    assert.equal(v.readInt16LE(46 + 4 * i), Math.round(pilot.R[i] * 32767));
  }
});
test('mute all, solo override and optional metronome have independent behavior', () => {
  const s = seedScore();
  s.mute.fill(true);
  assert.equal(render(s, { order: [1], rate: 16000 }).rms, 0);
  assert.ok(render(s, { order: [1], rate: 16000, solo: 0 }).rms > 0);
  assert.ok(render(s, { order: [1], rate: 16000, click: true }).rms > 0);
  assert.throws(() => render(s, { rate: 96000 }));
});
test('release tails from the last beat wrap to the start of the loop', () => {
  const s = seedScore();
  s.notes = flat();
  s.wet = 0;
  s.notes[4][15] = 3;
  const a = render(s, { order: [0], rate: 22050 });
  assert.ok(a.L.subarray(0, 100).some((x) => Math.abs(x) > 0.01));
  assert.ok(Math.abs(a.L[0] - a.L.at(-1)) < 0.04);
  assert.equal(a.L[Math.floor(a.frames * 0.7)], 0);
});
test('event ordering, repeated bars, swing and silent events', () => {
  const s = seedScore();
  s.chain = [2, 0, 2, 1];
  s.levels[3] = 0;
  const { events: e, duration } = events(s);
  assert.equal(duration, timing(s, 64));
  assert.ok(
    e.every((v, i) => v.l !== 3 && v.start >= 0 && v.start < duration && (!i || e[i - 1].start <= v.start))
  );
  const notes = (b) => e.filter((x) => x.j >> 4 === b).map((x) => [x.l, x.col, x.keys]);
  assert.deepEqual(notes(0), notes(2));
  assert.throws(() => events(s, []));
  assert.throws(() => events(s, [0, 6]));
});
test('MIDI type 1 has six instrument tracks plus clock and matching note-off times', () => {
  const s = seedScore();
  s.chain = [3, 0, 1, 1, 3, 2];
  const b = Buffer.from(midi(s));
  assert.equal(b.toString('ascii', 0, 4), 'MThd');
  assert.deepEqual(
    [8, 10, 12].map((i) => b.readUInt16BE(i)),
    [1, 7, 480]
  );
  let p = 14;
  const next = () => b[p++];
  const variable = () => {
    let x = 0,
      v;
    do {
      v = next();
      x = x * 128 + (v & 127);
    } while (v & 128);
    return x;
  };
  for (let track = 0; track < 7; track++) {
    assert.equal(b.toString('ascii', p, p + 4), 'MTrk');
    const end = p + 8 + b.readUInt32BE(p + 4);
    p += 8;
    const active = new Map();
    let t = 0,
      closed = false;
    while (p < end) {
      t += variable();
      const status = next();
      if (status === 255) {
        const tag = next(),
          n = variable();
        if (tag === 47) closed = true;
        if (tag === 81) assert.equal(b.readUIntBE(p, n), Math.round(6e7 / s.tempo));
        p += n;
        continue;
      }
      if (status >> 4 === 12) {
        p++;
        continue;
      }
      const key = next(),
        value = next();
      assert.ok(key < 128 && value < 128);
      if (status >> 4 === 9) {
        assert.ok(!active.has(key) && value > 0);
        active.set(key, t);
      } else {
        assert.equal(status >> 4, 8);
        assert.ok(active.get(key) < t);
        active.delete(key);
      }
    }
    assert.equal(t, 6 * 1920);
    assert.ok(closed);
    assert.equal(p, end);
    assert.equal(active.size, 0);
  }
  assert.equal(p, b.length);
});
test('MIDI import recovers all four starter note matrices, detects keys and bounds timing loss', () => {
  for (const style of range(4)) {
    const s = seedScore(style),
      input = readMidi(midi(s));
    const { score, info } = convertMidi(input, { pin: true });
    assert.deepEqual(score.notes, s.notes);
    assert.equal(score.mode, s.mode);
    assert.equal(score.tonic, s.tonic);
    assert.equal(score.tempo, s.tempo);
    assert.ok(Math.abs(score.swing - s.swing) <= 1);
    assert.equal(info.cells + info.merged + info.dropped, info.notes);
    assert.equal(info.shifted + info.octaves + info.quantized, 0);
    assert.deepEqual(
      score.pins,
      score.notes.map((a) => a.map(Boolean))
    );
  }
});
test('voice override ignores unwanted channels and later windows exclude earlier material', () => {
  const s = seedScore();
  const input = readMidi(midi(s, [3, 2, 0, 1, 3, 2]));
  const voices = Object.fromEntries(
    input.sources.filter((g) => g.voice === 'lead').map((g) => [g.id, 'ignore'])
  );
  const { score, info } = convertMidi(input, { start: 4, voices, key: s.tonic });
  assert.ok(info.dropped > 0 && info.outside > 0);
  assert.ok(score.notes[5].every((x) => !x));
  assert.ok(score.notes.every((r) => !r.slice(32).some(Boolean)));
  assert.deepEqual(score.notes[3].slice(0, 16), s.notes[3].slice(48));
  assert.throws(() => convertMidi(input, { start: 6 }));
});
function zeroTrack(data) {
  const b = Buffer.alloc(22 + data.length);
  b.write('MThd');
  b.writeUInt32BE(6, 4);
  b.writeUInt16BE(1, 10);
  b.writeUInt16BE(480, 12);
  b.write('MTrk', 14);
  b.writeUInt32BE(data.length, 18);
  b.set(data, 22);
  return b;
}
test('running status, velocity zero, and unknown percussion are dealt with explicitly', () => {
  const raw = zeroTrack([0, 144, 60, 80, 120, 62, 105, 120, 60, 0, 0, 153, 51, 89, 0, 255, 47, 0]);
  const input = readMidi(raw);
  assert.equal(input.onsets.length, 3);
  assert.equal(input.onsets[1].tick, 120);
  const { info } = convertMidi(input);
  assert.equal(info.dropped, 1);
  assert.equal(info.cells, 2);
});
test('reject malformed SMF headers, truncated tracks, unbounded variable lengths and meter changes', () => {
  for (const data of [
    [0, 12, 34],
    [0, 144, 60, 44],
    [0, 255, 88, 4, 6, 3, 24, 8, 0, 255, 47, 0],
    [128, 128, 128, 128, 0, 144, 12, 23],
  ]) {
    assert.throws(() => readMidi(zeroTrack(data)));
  }
  const good = midi(seedScore());
  assert.throws(() => readMidi(good.slice(0, -3)));
  const copy = good.slice();
  copy[12] = 0x80;
  assert.throws(() => readMidi(copy), /SMPTE/);
  assert.throws(() => readMidi(new Uint8Array([1, 2, 3])));
});
test('bounded noisy inputs never enter unvalidated editor state', () => {
  const base = midi(seedScore());
  for (let i = 0; i < 64; i++) {
    const b = base.slice();
    b[(193 * i) % base.length] ^= 0xff;
    let input;
    try {
      input = readMidi(b);
    } catch (e) {
      assert.equal(e.name, 'Error');
      continue;
    }
    assert.ok(input.onsets.every((n) => n.key >= 0 && n.key < 128 && n.velocity > 0 && n.velocity < 128));
  }
});
