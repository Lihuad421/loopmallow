import test from 'node:test';
import assert from 'node:assert/strict';
import { seedScore, validate, parseScore, range, copy, timing, tracks, pitches, rng } from './score.js';
import {
  pinLane,
  pad,
  emptyBar,
  barCopy,
  journal,
  mutateChain,
  span,
  capacity,
  blindSequence,
  orderOf,
} from './editor.js';

test('each starter has its own material and clean references', () => {
  const scores = range(4, seedScore);
  assert.equal(new Set(scores.map((s) => JSON.stringify(s.notes))).size, 4);
  for (const s of scores) {
    assert.deepEqual(parseScore('\uFEFF' + JSON.stringify(s)), s);
    s.notes[0][0] = 0;
    assert.equal(seedScore(s.style).notes[0][0], 3);
  }
});
test('reject missing note cells, ragged arrays and invalid pitch', () => {
  const s = seedScore();
  delete s.notes[1][4];
  assert.throws(() => validate(s));
  s.notes[1][4] = 0;
  s.notes[2].push(0);
  assert.throws(() => validate(s));
  s.notes[2].pop();
  s.notes[2][1] = 4;
  assert.throws(() => validate(s));
  assert.throws(() => parseScore('糖'.repeat(15000)), /42 KB/);
});
test('reject unknown properties, invisible name controls and invalid controls', () => {
  const s = seedScore();
  for (const bad of [
    { extra: 0 },
    { name: 'a\u202e' },
    { tempo: 75.1 },
    { chain: [] },
    { swing: 66 },
    { mute: range(6, () => 0) },
    { mode: 2 },
    { roots: [0, 4, 0, 7] },
    { tonic: 12 },
  ]) {
    assert.throws(() => validate({ ...s, ...bad }));
  }
});
test('scale voicing covers every legal note in both modes', () => {
  for (let mode = 0; mode <= 1; mode++)
    for (let tonic = 0; tonic < 12; tonic++) {
      const s = { mode, tonic };
      tracks.forEach((tr, l) => {
        assert.deepEqual(pitches(s, l, 0), []);
        for (let v = 1; v <= tr.cap; v++) {
          const notes = pitches(s, l, v);
          assert.equal(notes.length, l === 4 ? 4 : 1);
          assert.ok(notes.every((n, i) => n >= 0 && n <= 127 && (!i || n > notes[i - 1])));
        }
      });
    }
});
test('swing offsets odd sixteenths without moving the next downbeat', () => {
  const s = seedScore();
  s.swing = 65;
  for (let j = 0; j < 255; j++) assert.ok(timing(s, j + 1) > timing(s, j));
  assert.equal(timing(s, 16), 240 / s.tempo);
  assert.ok(timing(s, 1) > 15 / s.tempo);
});
test('pad edits and bulk operations respect protected rests', () => {
  const s = seedScore(),
    p = pad(s, 5, 1, 'pin');
  assert.equal(p.notes[5][1], 0);
  assert.throws(() => pad(p, 5, 1, 'set', 8), /锁定/);
  const a = copy(p);
  a.notes[5][17] = 4;
  assert.equal(barCopy(a, 1, 0).notes[5][1], 0);
  assert.equal(emptyBar(a, 0).notes[0][0], 3);
  assert.equal(p.pins[5][1], true);
  assert.equal(s.pins[5][1], false);
});
test('lane locks are limited to one bar and can be lifted', () => {
  const s = seedScore(),
    p = pinLane(s, 4, 2);
  assert.ok(p.pins[4].slice(32, 48).every(Boolean));
  assert.deepEqual(pinLane(p, 4, 2), s);
  assert.throws(() => pinLane(s, 6, 1));
});
test('journal cuts the redo branch after a fresh edit and validates replacements', () => {
  const s = seedScore(),
    j = journal(s);
  s.name = 'detached';
  assert.notEqual(j.score.name, s.name);
  const a = pad(j.score, 2, 1, 'ink');
  j.replace(a);
  const first = copy(j.score);
  a.name = 'detached';
  assert.deepEqual(j.score, first);
  assert.ok(j.undo());
  assert.ok(j.redo());
  assert.deepEqual(j.score, first);
  j.undo();
  j.replace(pad(j.score, 1, 2, 'ink'));
  assert.equal(j.canRedo, false);
  assert.throws(() => j.replace({ ...first, chain: [5] }));
});
test('arrangement bounds, copy, reorder and duplicate reuse', () => {
  const s = seedScore();
  assert.deepEqual(mutateChain(s, 1, 'copy').chain, [0, 1, 1, 2, 3]);
  assert.deepEqual(mutateChain(s, 2, 'left').chain, [0, 2, 1, 3]);
  assert.deepEqual(mutateChain(s, 3, 'right').chain, s.chain);
  assert.deepEqual(mutateChain(s, 0, 'delete').chain, [1, 2, 3]);
  assert.throws(() => mutateChain({ ...s, chain: [1] }, 0, 'delete'));
  assert.throws(() => mutateChain({ ...s, chain: range(16, () => 0) }, 0, 'add', 3));
});
test('reverse selection is inclusive in the grid and exclusive in the model', () => {
  const s = seedScore();
  const ui = { scope: 'zone', zone: [33, 15], lanes: [5], budget: 50 };
  assert.deepEqual(span(ui), [15, 34]);
  assert.deepEqual(capacity(s, ui), { enabled: 17, pins: 2, limit: 9 });
  assert.deepEqual(orderOf({ mode: 'listen', pack: { request: { first: 15, end: 34 } } }, s), [0, 1, 2]);
});
test('shuffle can place the original at any of the four listening positions', () => {
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    const a = blindSequence(rng(i));
    seen.add(a.indexOf(-1));
    assert.deepEqual(a.sort(), [-1, 0, 1, 2]);
  }
  assert.equal(seen.size, 4);
});
