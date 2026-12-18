import test from 'node:test';
import assert from 'node:assert/strict';
import { copy, seedScore, range, laneIDs } from './score.js';
import { predict, MASK, LIMITS } from './transformer.js';
import { anyRequest, session, generate, checkTake, commit, verify, inspectCell } from './remix.js';
import { parity, evaluate } from './evaluate.js';

const source = seedScore(),
  q = anyRequest(),
  pack = session(source, q);
test('NumPy fixture parity after int8 decompression', () => {
  const out = parity();
  assert.equal(out.parameters, 53768);
  assert.ok(out.maxError < 1e-5);
  assert.equal(out.probeValues, 36);
});
test('every lane normalizes within its vocabulary, including entirely masked inputs', () => {
  const x = range(32, () => laneIDs.map(() => MASK));
  const p = predict(x, 0, 0.66, [0, 3]);
  for (let t = 0; t < 32; t++)
    for (let l = 0; l < 6; l++) {
      const v = p.slice(t * 72 + l * 12, t * 72 + l * 12 + 12);
      assert.ok(Math.abs(v.reduce((a, b) => a + b, 0) - 1) < 1e-6);
      assert.ok(v.slice(0, LIMITS[l]).every((x) => x >= 0 && x <= 1));
      assert.ok(v.slice(LIMITS[l]).every((x) => x === 0));
    }
});
test('predict is bidirectional and conditions on style', () => {
  const x = range(32, () => laneIDs.map(() => MASK));
  const base = predict(x, 0, 0.66, [0, 3]).slice(0, 72);
  assert.notDeepEqual(predict(x, 2, 0.66, [0, 3]).slice(0, 72), base);
  x[31] = [3, 0, 1, 5, 2, 6];
  assert.notDeepEqual(predict(x, 0, 0.66, [0, 3]).slice(0, 72), base);
});
test('invalid tokens and missing or non-finite conditions fail before inference', () => {
  const x = range(32, () => laneIDs.map(() => 0));
  assert.throws(() => predict(x, 1, NaN, [0, 1]));
  assert.throws(() => predict(x, 1, 0.5, new Array(2)));
  x[0][0] = 4;
  assert.throws(() => predict(x, 1, 0.5, [0, 1]));
});
test('same seed, same three complete traces, with no mutation', () => {
  assert.deepEqual(session(source, q), pack);
  assert.deepEqual(source, seedScore());
  assert.notDeepEqual(generate(source, { ...q, seed: 1 }), pack.takes[1]);
  const expected = verify(JSON.parse(JSON.stringify(pack)));
  assert.equal(expected.budget, 22);
  assert.deepEqual(expected.edits, [6, 8, 11]);
});
test('all-pinned requests, duplicate lanes and unrecognized options are rejected', () => {
  const s = copy(source);
  s.pins[5].fill(true);
  for (const invalid of [
    { lanes: [5] },
    { lanes: [1, 1] },
    { budget: 0 },
    { seed: -1 },
    { first: 16 },
    { end: 65 },
    { unknown: 1 },
  ]) {
    assert.throws(() => generate(s, { ...q, ...invalid }));
  }
});
test('budget rounds upward, never escaping a tiny edit range', () => {
  const s = copy(source);
  s.pins[4][1] = true;
  const item = generate(s, { ...q, first: 0, end: 4, budget: 1, lanes: [4] });
  assert.equal(item.editable, 3);
  assert.equal(item.max, 1);
  assert.ok(item.delta.length <= 1);
  assert.equal(item.take.notes[4][1], s.notes[4][1]);
});
test('independent guards reject changes to locked notes, other tracks, metadata or too many grid cells', () => {
  const t = copy(source);
  t.notes[5][0] = 1;
  assert.throws(() => checkTake(source, t, q), /锁定/);
  const v = copy(source);
  v.notes[0][1] = 1;
  assert.throws(() => checkTake(source, v, q), /范围/);
  assert.throws(() => checkTake(source, { ...source, wet: 100 }, q), /非音符/);
  assert.throws(() => checkTake(source, pack.takes[0].take, { ...q, budget: 1 }), /格数/);
});
test('partial adoption, empty adoption and stale state rejection', () => {
  const item = pack.takes[0],
    change = item.delta[2];
  const keep = new Set([change.l + ':' + change.i]);
  const next = commit(pack, 0, source, keep);
  assert.deepEqual(checkTake(source, next, q), [change]);
  assert.deepEqual(commit(pack, 0, source, new Set()), source);
  assert.throws(() => commit(pack, 0, next), /原稿/);
  assert.throws(() => commit(pack, 0, source, new Set(['x'])));
});
test('replay detects forged trace probabilities, notes and ballot edits', () => {
  const data = copy(pack);
  data.ballot = {
    positions: [1, -1, 2, 0],
    favorite: 2,
    opened: true,
    keep: data.takes.map((t) => t.delta.map((d) => d.l + ':' + d.i)),
  };
  data.ballot.keep[2].pop();
  assert.ok(verify(data).ok);
  for (const mutate of [
    (a) => (a.ballot.positions[0] = 0),
    (a) => (a.ballot.favorite = 4),
    (a) => (a.ballot.opened = false),
    (a) => a.ballot.keep[0].push('1:124'),
    (a) => (a.takes[1].trace[0].probability = -1),
    (a) => (a.takes[2].take.notes[4][20] = 6),
    (a) => (a.unknown = 2),
  ]) {
    const x = copy(data);
    mutate(x);
    assert.throws(() => verify(x));
  }
});
test('intervention reproduces the exact pre-sampling log and does not change candidates', () => {
  const fixed = copy(pack);
  for (const t of pack.takes) {
    const { lane, step, probability, pass } = t.trace.at(-1);
    const result = inspectCell(source, q, t.flavor, lane, step);
    assert.ok(Math.abs(result.probability - probability) < 0.00000051);
    assert.equal(result.pass, pass);
    assert.equal(result.distribution[result.to], result.probability);
    assert.equal(result.interventions.length, 6);
    for (const f of result.interventions) {
      assert.ok(f.visible >= 0 && f.visible <= 32 && f.without >= 0 && f.without <= 1);
      assert.equal(f.delta, f.without - result.probability);
    }
  }
  assert.deepEqual(fixed, pack);
  assert.throws(() => inspectCell(source, q, 0, 0, 0));
});
test('32 mixed real generation exercises cover locked silence, cross-bar edits and all starters', () => {
  const { tests: r } = evaluate();
  assert.equal(r.takes, 96);
  assert.ok(r.protectedRests > 3000 && r.protectedNotes > 2000 && r.edits > 500);
  assert.equal(r.pinChanges + r.outsideChanges + r.budgetViolations, 0);
  assert.equal(r.midiMatrices, 4);
});
