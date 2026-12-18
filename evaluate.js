import { readFileSync } from 'node:fs';
import { seedScore, range, laneIDs, insist } from './score.js';
import { anyRequest, checkTake, session, commit } from './remix.js';
import { predict, parameterCount } from './transformer.js';
import { midi } from './sound.js';
import { readMidi, convertMidi } from './midi-input.js';
const record = JSON.parse(readFileSync(new URL('./training.json', import.meta.url), 'utf8'));
export function parity() {
  const x = record.parity;
  const p = predict(x.input, x.style, x.energy, x.roots);
  const err = Math.max(
    ...[
      [0, 0],
      [11, 3],
      [31, 5],
    ].flatMap(([i, l], j) => x.prob[j].map((v, k) => Math.abs(v - p[72 * i + 12 * l + k])))
  );
  insist(err < 0.00001 && parameterCount === record.parameters, 'NumPy 推理对照样本未通过');
  return { parameters: parameterCount, probeValues: 36, maxError: err };
}
export function evaluate() {
  const tests = {
    scenarios: 0,
    takes: 0,
    edits: 0,
    protectedNotes: 0,
    protectedRests: 0,
    pinChanges: 0,
    outsideChanges: 0,
    budgetViolations: 0,
    duplicatePairs: 0,
    unchanged: 0,
    midiMatrices: 0,
  };
  const probes = parity();
  for (let style = 0; style < 4; style++) {
    const s = seedScore(style);
    const converted = convertMidi(readMidi(midi(s)));
    if (JSON.stringify(converted.score.notes) === JSON.stringify(s.notes)) tests.midiMatrices++;
    for (let j = 0; j < 8; j++) {
      const q = anyRequest();
      q.seed = (Math.imul(j, 179528833) ^ style ^ 0xcdb4a728) >>> 0;
      q.lanes = [laneIDs, [0, 1, 2], [3, 5], [2, 3, 4, 5]][j % 4];
      q.budget = [1, 15, 35, 80, 100, 30, 60, 95][j];
      [q.first, q.end] = [
        [0, 64],
        [11, 23],
        [22, 43],
        [48, 64],
        [26, 35],
        [30, 34],
        [6, 51],
        [0, 16],
      ][j];
      for (const l of laneIDs)
        for (let i = 0; i < 64; i++) s.pins[l][i] = (i + l * 3 + j) % 9 === 0 || i % 16 === 0;
      const pack = session(s, q),
        seen = [];
      tests.scenarios++;
      for (const t of pack.takes) {
        const diff = checkTake(s, t.take, q);
        tests.edits += diff.length;
        if (!diff.length) tests.unchanged++;
        tests.takes++;
        const allowed = range(64)
          .flatMap((i) => q.lanes.map((l) => +(i >= q.first && i < q.end && !s.pins[l][i])))
          .reduce((x, y) => x + y, 0);
        if (diff.length > Math.ceil((q.budget * allowed) / 100)) tests.budgetViolations++;
        const adopted = commit(pack, t.flavor, s);
        const hash = JSON.stringify(adopted.notes);
        tests.duplicatePairs += seen.filter((old) => old === hash).length;
        seen.push(hash);
        for (const l of laneIDs)
          for (let i = 0; i < 64; i++) {
            if (s.pins[l][i]) tests[s.notes[l][i] ? 'protectedNotes' : 'protectedRests']++;
            if (adopted.notes[l][i] === s.notes[l][i]) continue;
            if (s.pins[l][i]) tests.pinChanges++;
            if (i < q.first || i >= q.end || !q.lanes.includes(l)) tests.outsideChanges++;
          }
      }
    }
  }
  insist(!(tests.pinChanges || tests.outsideChanges || tests.budgetViolations), '编辑约束未通过');
  return {
    probes,
    tests,
    trainingRun: {
      note: 'Stored training metrics. Use python reproduce.py for an independent evaluation.',
      masked: record.int8.masked,
      frequency: record.frequency,
      int8: record.int8,
    },
  };
}
