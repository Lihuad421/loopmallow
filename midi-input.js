// Bounded Standard MIDI File reader. We consume note starts only. No messages
// are sent to hardware, and no text, system data or file metadata is reused.
import { insist, int, clamp, flat, range, pitches, seedScore, validate, tracks } from './score.js';
export const INPUT_LIMIT = 2 * 1024 * 1024;
export function readMidi(bytes) {
  insist(bytes instanceof Uint8Array && bytes.length <= INPUT_LIMIT, 'MIDI 大小上限为 2 MiB');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = 0,
    end = bytes.length;
  function take(n) {
    const at = cursor;
    insist(cursor + n <= end, 'MIDI 数据被截断');
    cursor += n;
    return at;
  }
  const get = () => bytes[take(1)],
    short = () => view.getUint16(take(2)),
    long = () => view.getUint32(take(4));
  const text = () => String.fromCharCode(get(), get(), get(), get());
  function variable() {
    let val = 0;
    for (let i = 0; i < 4; i++) {
      const v = get();
      val = val * 128 + (v & 127);
      if (!(v & 128)) return val;
    }
    throw Error('MIDI 变长整数过长');
  }
  insist(text() === 'MThd' && long() === 6, '需要标准 MIDI 文件头');
  const kind = short(),
    n = short(),
    ppq = short();
  insist((kind === 0 && n === 1) || (kind === 1 && int(n, 1, 64)), '仅支持格式 0 / 1，最多 64 轨');
  insist(ppq > 0 && ppq < 32768, '需要以每拍脉冲计时的文件，暂不接受 SMPTE');
  const onsets = [],
    tempos = [],
    groups = new Map();
  let messages = 0,
    controllers = 0;
  for (let track = 0; track < n; track++) {
    end = bytes.length;
    insist(text() === 'MTrk', '缺少 MIDI 轨道头');
    const size = long();
    end = cursor + size;
    insist(end <= bytes.length, 'MIDI 轨道长度无效');
    let tick = 0,
      status = 0,
      closed = false;
    const programs = new Uint8Array(16);
    while (cursor < end) {
      insist(++messages <= 150000, 'MIDI 事件超过 15 万个');
      tick += variable();
      insist(tick <= ppq * 4 * 65536, 'MIDI 时间跨度过长');
      let byte = get();
      if (byte === 255) {
        status = 0;
        const tag = get(),
          len = variable();
        if (tag === 47) {
          insist(!len && cursor === end, '轨尾长度不正确');
          closed = true;
          break;
        }
        if (tag === 81) {
          insist(len === 3, '无效的速度事件');
          const micros = get() * 65536 + short();
          insist(micros, '速度不能为零');
          tempos.push({ tick, tempo: Math.round(60000000 / micros) });
        } else if (tag === 88) {
          insist(len === 4 && get() === 4 && get() === 2, '仅支持 4/4 拍的乐段');
          take(2);
        } else take(len);
        continue;
      }
      if (byte === 240 || byte === 247) {
        status = 0;
        take(variable());
        continue;
      }
      if (byte >= 128) {
        status = byte;
        byte = get();
      }
      insist(status >= 128 && status < 240 && byte < 128, 'MIDI 运行状态无效');
      const channel = status & 15,
        op = status >> 4;
      if (op === 12) {
        programs[channel] = byte;
        continue;
      }
      if (op === 13) {
        controllers++;
        continue;
      }
      const second = get();
      insist(second < 128, 'MIDI 数据字节无效');
      if (op !== 9 || !second) {
        if (op !== 8 && op !== 9) controllers++;
        continue;
      }
      const id = track * 16 + channel;
      if (!groups.has(id)) {
        insist(groups.size < 32, '发声通道超过 32 个，请先导出较小的乐段');
        groups.set(id, {
          track,
          channel,
          id,
          program: programs[channel],
          count: 0,
          sum: 0,
          chords: 0,
          prev: -1,
        });
      }
      const g = groups.get(id);
      if (tick === g.prev) g.chords++;
      g.sum += byte;
      g.count++;
      g.prev = tick;
      onsets.push({ tick, id, key: byte, velocity: second });
    }
    insist(closed, 'MIDI 缺少轨尾');
  }
  insist(cursor === bytes.length, 'MIDI 存在多余数据');
  insist(onsets.length > 0, '文件中没有发声的 MIDI 音符');
  onsets.sort((a, b) => a.tick - b.tick || a.key - b.key);
  tempos.sort((a, b) => a.tick - b.tick);
  const sources = [...groups.values()].map((g) => {
    const bass = g.program >= 32 && g.program <= 39;
    const voice =
      g.channel === 9
        ? 'drums'
        : bass
          ? 'bass'
          : g.chords / g.count > 0.2
            ? 'keys'
            : g.sum / g.count < 53
              ? 'bass'
              : 'lead';
    return { ...g, voice };
  });
  return {
    ppq,
    tempos,
    sources,
    onsets,
    controllers,
    bars: Math.floor(onsets.at(-1).tick / (ppq * 4)) + 1,
  };
}
const part = { bass: 3, keys: 4, lead: 5 };
const drum = (k) =>
  k === 35 || k === 36 ? 0 : k === 37 || k === 38 || k === 40 ? 1 : [42, 44, 46].includes(k) ? 2 : -1;
function noteGap(a, b) {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d) + 0.043 * Math.abs(a - b);
}
function candidate(midi, index, opts) {
  const s = seedScore(opts.style ?? 0);
  s.tonic = index % 12;
  s.mode = Math.floor(index / 12);
  const lookup = [3, 4, 5].map((l) => range(tracks[l].cap, (v) => pitches(s, l, v + 1)));
  let cost = 0;
  const result = [];
  for (const source of midi) {
    const { lane, notes } = source;
    if (lane < 3) {
      const max = notes.reduce((m, n) => Math.max(m, n.velocity), 0);
      const velocity = max / ((126 * s.levels[lane]) / 100);
      const intensity = velocity < 0.52 ? 1 : velocity < 0.84 ? 2 : 3;
      result.push({ ...source, token: intensity, shift: 0, fold: 0 });
      continue;
    }
    const keys = notes.map((x) => x.key);
    const base = lane === 4 ? keys[0] : lane === 5 ? keys.at(-1) : keys[0];
    let best = Infinity,
      winner,
      selected;
    lookup[lane - 3].forEach((list, v) => {
      const dist =
        lane === 4
          ? keys.reduce((sum, k) => sum + Math.min(...list.map((p) => noteGap(k, p))), 0) +
            noteGap(base, list[0]) * 0.12
          : noteGap(base, list[0]);
      if (dist < best) {
        best = dist;
        winner = v;
        selected = list;
      }
    });
    cost += best;
    const sameOctave = keys.filter((k) => selected.includes(k)).length;
    const sameClass = keys.filter((k) => selected.some((p) => (k - p) % 12 === 0)).length;
    result.push({
      ...source,
      token: winner + 1,
      shift: keys.length - sameClass,
      fold: sameClass - sameOctave,
    });
  }
  return { s, result, cost };
}

export function convertMidi(input, options = {}) {
  const { start = 0, key = -1, voices = {}, pin = false } = options;
  insist(int(start, 0, input.bars - 1) && int(key, -1, 23), 'MIDI 小节或调性无效');
  const role = new Map(input.sources.map((g) => [g.id, voices[g.id] ?? g.voice]));
  const offset = start * input.ppq * 4;
  const table = new Map();
  const info = {
    notes: 0,
    outside: 0,
    dropped: 0,
    merged: 0,
    quantized: 0,
    shifted: 0,
    octaves: 0,
    chords: 0,
    tempoChanges: 0,
    controls: input.controllers,
  };
  const delay = [];
  for (const e of input.onsets) {
    const at = ((e.tick - offset) * 4) / input.ppq;
    if (at < 0 || at >= 64) {
      info.outside++;
      continue;
    }
    info.notes++;
    insist(info.notes <= 4096, '四小节内音符超过 4096 个，请先分轨简化');
    const target = role.get(e.id);
    if (target === 'ignore') {
      info.dropped++;
      continue;
    }
    const lane = target === 'drums' ? drum(e.key) : Object.hasOwn(part, target) ? part[target] : -1;
    if (lane < 0) {
      info.dropped++;
      continue;
    }
    const i = Math.min(63, Math.round(at));
    if (i % 2) delay.push(at - i);
    const k = i * 6 + lane;
    if (!table.has(k)) table.set(k, { lane, i, notes: [] });
    table.get(k).notes.push({ ...e, at });
  }
  const bins = [...table.values()];
  const swing = delay.length
    ? clamp(Math.round(delay.sort((a, b) => a - b)[delay.length >> 1] * 200), 0, 65)
    : 0;
  for (const slot of bins) {
    slot.notes.sort((a, b) => a.key - b.key);
    info.merged += slot.notes.length - 1;
    if (slot.lane === 4) info.chords++;
    info.quantized += slot.notes.filter(
      (n) => Math.abs(n.at - slot.i - (slot.i % 2) * swing * 0.005) > 2 / input.ppq + 1e-6
    ).length;
  }
  const keys = key < 0 ? range(24) : [key];
  let chosen = null;
  for (const index of keys) {
    const projected = candidate(bins, index, options);
    if (!chosen || chosen.cost > projected.cost) chosen = projected;
  }
  const { s, result } = chosen;
  const tempo = input.tempos.filter((e) => e.tick <= offset).at(-1)?.tempo ?? 120;
  s.tempo = clamp(tempo, 64, 180);
  s.swing = swing;
  s.notes = flat();
  s.pins = flat().map((r) => r.map(() => false));
  s.name = '导入乐句';
  info.tempoSource = tempo;
  info.tempoChanges = input.tempos.filter(
    (e) => e.tick > offset && e.tick < offset + 16 * input.ppq
  ).length;
  for (const { lane, i, token, shift, fold } of result) {
    s.notes[lane][i] = token;
    s.pins[lane][i] = !!pin;
    info.shifted += shift;
    info.octaves += fold;
  }
  s.roots = range(4, (b) => {
    const first = (lane) => s.notes[lane].slice(16 * b, 16 * b + 16).find(Boolean);
    return ((first(4) || first(3) || 1) - 1) % 7;
  });
  info.cells = result.length;
  return { score: validate(s), info };
}
