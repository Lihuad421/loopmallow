import { predict, MASK, parameterCount, LIMITS } from './transformer.js';
import { copy, range, validate, rng, int, insist, sum, laneIDs } from './score.js';

export const flavors = ['贴近原稿', '换个律动', '大胆变奏'];
export const anyRequest = () => ({ first: 0, end: 16, lanes: [3, 4, 5], budget: 45, seed: 7482 });
export function eligible(s, q) {
  validate(s);
  insist(q && int(q.first, 0, 63) && int(q.end, q.first + 1, 64), '选择至少一格');
  insist(
    Object.keys(q).every((k) => ['first', 'end', 'lanes', 'budget', 'seed'].includes(k)),
    '存在未知补写设置'
  );
  insist(
    Array.isArray(q.lanes) &&
      q.lanes.length &&
      q.lanes.every((l) => int(l, 0, 5)) &&
      new Set(q.lanes).size === q.lanes.length,
    '至少选择一条有效声部'
  );
  insist(int(q.budget, 1, 100) && int(q.seed, 0, 4294967295), '检查改写上限和种子');
  const free = [];
  for (const l of laneIDs)
    if (q.lanes.includes(l)) {
      for (let j = q.first; j < q.end; j++) if (!s.pins[l][j]) free.push([l, j]);
    }
  return free;
}
export const cap = (free, q) => Math.ceil((free.length * q.budget) / 100);
export function changes(a, b) {
  const res = [];
  for (let i = 0; i < 64; i++)
    for (let l = 0; l < 6; l++) {
      if (a.notes[l][i] !== b.notes[l][i]) res.push({ l, i, from: a.notes[l][i], to: b.notes[l][i] });
    }
  return res;
}
// Do not trust a generated or imported take. Constraints are checked on the
// resolved grid and again against the current editor state at commit time.
export function checkTake(source, take, q) {
  const open = eligible(source, q);
  validate(take);
  const proj = { ...take, notes: source.notes };
  insist(
    Object.keys(source).every((k) => JSON.stringify(source[k]) === JSON.stringify(proj[k])),
    '候选改变了非音符设置'
  );
  const diff = changes(source, take);
  insist(
    diff.every((x) => open.some(([l, j]) => l === x.l && j === x.i)),
    '候选越过范围或锁定内容'
  );
  insist(diff.length <= cap(open, q), '候选超出改写格数');
  return diff;
}
function draw(p, offset, count, rand, temp, boost) {
  const w = [];
  let z = 0;
  for (let k = 0; k < count; k++) {
    const a = Math.max(1e-12, p[offset + k]);
    const v = Math.pow(a, 1 / temp) * (k === 0 ? 1 : boost);
    z += v;
    w.push(v);
  }
  let u = rand() * z;
  for (let k = 0; k < count; k++) if ((u -= w[k]) <= 0) return k;
  return count - 1;
}
function fillPair(s, bank, offset, proposals, flavor, rand, observe) {
  const cells = bank.filter(([, i]) => i >= offset && i < offset + 32);
  if (!cells.length) return;
  const x = range(32, (i) => laneIDs.map((l) => s.notes[l][i + offset]));
  let pending = cells.map(([l, i]) => ({ l, i, t: i - offset }));
  for (const a of pending) x[a.t][a.l] = MASK;
  for (let pass = 1; pending.length && pass <= 6; pass++) {
    const probabilities = predict(x, s.style, s.energy / 100, s.roots.slice(offset / 16, offset / 16 + 2));
    for (const a of pending) {
      const k = a.t * 72 + a.l * 12;
      const v = draw(
        probabilities,
        k,
        LIMITS[a.l],
        rand,
        [0.82, 1, 1.19][flavor],
        [0.97, 1.16, 1.4][flavor]
      );
      a.value = v;
      a.prob = probabilities[k + v];
      const certainty = Math.log(a.prob + 1e-9);
      a.rank = certainty + (rand() - 0.5) * (0.25 + 0.7 * flavor) * (1 - pass / 7);
      a.benefit =
        certainty - Math.log(probabilities[k + s.notes[a.l][a.i]] + 1e-9) + rand() * (0.3 + 0.4 * flavor);
      a.pass = pass;
    }
    // Reconsider low-confidence proposals on the next pass (cosine schedule).
    pending.sort((a, b) => b.rank - a.rank);
    const remain =
      pass === 6
        ? 0
        : Math.min(pending.length - 1, Math.floor(cells.length * Math.cos((Math.PI * pass) / 12)));
    const accepted = pending.splice(0, pending.length - remain);
    if (observe) observe(x, accepted, offset, probabilities);
    for (const a of accepted) {
      x[a.t][a.l] = a.value;
      if (s.notes[a.l][a.i] !== a.value) proposals.push(a);
    }
  }
}
export function generate(s, q, flavor = 1, observe = null) {
  const open = eligible(s, q);
  insist(open.length, '可改范围全部锁定，请解锁一格或扩大范围');
  insist(int(flavor, 0, 2), '候选类型无效');
  const random = rng((q.seed + Math.imul(flavor + 1, 0x9e3779b9)) >>> 0);
  const proposals = [];
  for (const start of [0, 32]) fillPair(s, open, start, proposals, flavor, random, observe);
  const take = copy(s);
  const max = cap(open, q);
  const count = Math.min(max, Math.ceil(proposals.length * [0.54, 0.85, 1][flavor]));
  const trace = [];
  for (const a of proposals.sort((a, b) => b.benefit - a.benefit).slice(0, count)) {
    take.notes[a.l][a.i] = a.value;
    trace.push({ lane: a.l, step: a.i, token: a.value, pass: a.pass, probability: +a.prob.toFixed(6) });
  }
  const delta = checkTake(s, take, q);
  return {
    flavor,
    max,
    editable: open.length,
    take,
    trace,
    delta,
    shift: sum(delta.map((x) => Number(x.to !== 0) - Number(x.from !== 0))),
  };
}
export function session(s, q) {
  const out = {
    format: 'loopmallow/session-1',
    model: 'LM32.1-q8',
    parameters: parameterCount,
    source: copy(s),
    request: copy(q),
    takes: [0, 1, 2].map((i) => generate(s, q, i)),
  };
  return out;
}
export function verify(pack) {
  insist(
    pack?.format === 'loopmallow/session-1' &&
      pack.model === 'LM32.1-q8' &&
      pack.parameters === parameterCount,
    '不支持的复盘包'
  );
  insist(
    Object.keys(pack).every((k) =>
      ['format', 'model', 'parameters', 'takes', 'source', 'request', 'ballot'].includes(k)
    ),
    '存在未知复盘字段'
  );
  insist(Array.isArray(pack.takes) && pack.takes.length === 3, '需要三份候选');
  const rerun = session(pack.source, pack.request);
  for (let i = 0; i < 3; i++) {
    const t = pack.takes[i];
    checkTake(pack.source, t.take, pack.request);
    insist(equal(rerun.takes[i], t), '复算不一致 · ' + flavors[i]);
  }
  if (Object.hasOwn(pack, 'ballot')) checkBallot(pack);
  return { ok: true, edits: rerun.takes.map((x) => x.delta.length), budget: rerun.takes[0].max };
}
export function commit(pack, index, current, keep = null) {
  insist(int(index, 0, 2), '候选号无效');
  insist(equal(pack.source, current), '原稿已变化，请先重新生成');
  const { take } = pack.takes[index];
  const diff = checkTake(current, take, pack.request);
  if (keep !== null)
    insist(
      keep instanceof Set && [...keep].every((k) => diff.some((x) => k === x.l + ':' + x.i)),
      '保留列表与候选不符'
    );
  const next = copy(current);
  for (const { l, i, to } of diff) if (!keep || keep.has(l + ':' + i)) next.notes[l][i] = to;
  checkTake(current, next, pack.request);
  return next;
}

function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
export function checkBallot(pack) {
  const b = pack.ballot;
  insist(
    b &&
      Object.keys(b).length === 4 &&
      Array.isArray(b.positions) &&
      b.positions.length === 4 &&
      [-1, 0, 1, 2].every((k) => b.positions.includes(k)) &&
      int(b.favorite, -1, 3) &&
      typeof b.opened === 'boolean',
    '偏好顺序或选项无效'
  );
  insist(Array.isArray(b.keep) && b.keep.length === 3, '复盘缺少保留列表');
  for (let j = 0; j < 3; j++) {
    const k = b.keep[j],
      set = new Set(pack.takes[j].delta.map((x) => x.l + ':' + x.i));
    insist(
      Array.isArray(k) &&
        new Set(k).size === k.length &&
        k.every((x) => set.has(x)) &&
        (b.opened || k.length === set.size),
      '保留列表超出候选，或在揭晓前编辑'
    );
  }
  return b;
}

// Reconstruct exactly the context at the pass when one proposal froze.
// Masking one lane does not rerun the sampler or move other decisions.
export function inspectCell(source, request, flavor, lane, step) {
  insist(int(lane, 0, 5) && int(step, 0, 63), '未指定有效音格');
  let context, offset, prob, row;
  const result = generate(source, request, flavor, (x, accepted, base, p) => {
    const a = accepted.find((d) => d.l === lane && d.i === step);
    if (a) {
      context = copy(x);
      offset = base;
      prob = p;
      row = { ...a };
    }
  });
  insist(
    result.delta.some((d) => d.i === step && d.l === lane),
    '请选择本次被改写的音格'
  );
  const start = row.t * 72 + lane * 12;
  const distribution = Array.from(prob.slice(start, start + LIMITS[lane]));
  const interventions = laneIDs.map((l) => {
    let visible = 0;
    const input = context.map((f) => {
      const next = f.slice();
      if (next[l] !== MASK) visible++;
      next[l] = MASK;
      return next;
    });
    const p = visible
      ? predict(input, source.style, source.energy / 100, source.roots.slice(offset / 16, offset / 16 + 2))
      : prob;
    const without = p[start + row.value];
    return { lane: l, visible, without, delta: without - row.prob };
  });
  return {
    lane,
    step,
    pass: row.pass,
    from: source.notes[lane][step],
    to: row.value,
    probability: row.prob,
    distribution,
    interventions,
  };
}
