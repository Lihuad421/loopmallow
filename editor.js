import { copy, validate, laneIDs, insist, int, range, tracks, clamp } from './score.js';

export const letters = 'ABCD';
export function journal(start) {
  let s = copy(validate(start)),
    past = [],
    future = [];
  return {
    get score() {
      return s;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    replace(n) {
      validate(n);
      if (JSON.stringify(s) === JSON.stringify(n)) return false;
      past.push(s);
      if (past.length > 60) past.shift();
      s = copy(n);
      future = [];
      return true;
    },
    undo() {
      if (!past.length) return false;
      future.push(s);
      s = past.pop();
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(s);
      s = future.pop();
      return true;
    },
  };
}
export function barCopy(s, from, to) {
  insist(int(from, 0, 3) && int(to, 0, 3), '小节编号超界');
  const next = copy(s);
  for (const l of laneIDs)
    for (let j = 0; j < 16; j++) {
      const i = to * 16 + j;
      if (!s.pins[l][i]) next.notes[l][i] = s.notes[l][16 * from + j];
    }
  return next;
}
export function emptyBar(s, bar) {
  insist(int(bar, 0, 3), '小节编号超界');
  const out = copy(s);
  for (const l of laneIDs)
    for (let i = 16 * bar; i < 16 * (bar + 1); i++) if (!out.pins[l][i]) out.notes[l][i] = 0;
  return out;
}
export function pad(s, l, i, mode, value) {
  insist(int(l, 0, 5) && int(i, 0, 63), '请选择有效音格');
  const next = copy(s);
  if (mode === 'pin') next.pins[l][i] = !next.pins[l][i];
  else {
    insist(!s.pins[l][i], '这格已锁定，切到锁定工具可解锁');
    const n = mode === 'set' ? value : s.notes[l][i] ? 0 : l < 3 ? 3 : s.roots[i >> 4] + 1;
    insist(int(n, 0, tracks[l].cap), '该音高不在音域内');
    next.notes[l][i] = n;
  }
  return next;
}
export function pinLane(s, l, bar) {
  insist(int(l, 0, 5) && int(bar, 0, 3), '声部或小节无效');
  const out = copy(s);
  const cells = range(16, (i) => i + bar * 16);
  const lock = cells.some((i) => !s.pins[l][i]);
  cells.forEach((i) => (out.pins[l][i] = lock));
  return out;
}
export function span(ui) {
  if (ui.scope === 'all') return [0, 64];
  if (ui.scope === 'bar') return [ui.bar * 16, ui.bar * 16 + 16];
  return [Math.min(...ui.zone), Math.max(...ui.zone) + 1];
}
export function request(ui) {
  const [first, end] = span(ui);
  return { first, end, lanes: ui.lanes.slice().sort(), budget: ui.budget, seed: ui.seed };
}
export function capacity(s, ui) {
  const [start, end] = span(ui);
  let enabled = 0,
    pins = 0;
  for (let i = start; i < end; i++)
    for (const l of ui.lanes)
      if (s.pins[l][i]) pins++;
      else enabled++;
  return { enabled, pins, limit: Math.ceil((enabled * ui.budget) / 100) };
}
export function orderOf(ui, s) {
  return ui.mode === 'arrange'
    ? s.chain.slice()
    : ui.mode === 'listen' && ui.pack
      ? range(
          ((ui.pack.request.end - 1) >> 4) - (ui.pack.request.first >> 4) + 1,
          (k) => (ui.pack.request.first >> 4) + k
        )
      : ui.single
        ? [ui.bar]
        : [0, 1, 2, 3];
}
export function mutateChain(s, i, action, bar) {
  const result = copy(s);
  const a = result.chain;
  if (action === 'add') {
    insist(a.length < 16, '单次编排最多 16 小节');
    a.push(bar);
  } else {
    insist(int(i, 0, a.length - 1), '编排位置无效');
    if (action === 'delete') {
      insist(a.length > 1, '至少保留一小节');
      a.splice(i, 1);
    } else if (action === 'copy') {
      insist(a.length < 16, '编排已满');
      a.splice(i, 0, a[i]);
    } else if (action === 'change') a[i] = bar;
    else if (action === 'left' || action === 'right') {
      const j = clamp(i + (action === 'left' ? -1 : 1), 0, a.length - 1);
      [a[i], a[j]] = [a[j], a[i]];
    } else throw Error('未知编排动作');
  }
  return validate(result);
}
export function blindSequence(random) {
  const arr = [-1, 0, 1, 2];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
