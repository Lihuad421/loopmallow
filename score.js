export const tracks = [
  { name: '底鼓', id: 'Kick', ink: '#fc735f', icon: 'kick', cap: 3, program: 0, voice: 36 },
  { name: '军鼓', id: 'Snare', ink: '#ffb242', icon: 'snare', cap: 3, program: 0, voice: 38 },
  { name: '踩镲', id: 'Hi-hat', ink: '#ccdf59', icon: 'hat', cap: 3, program: 0, voice: 42 },
  { name: '贝斯', id: 'Bass', ink: '#50d4bb', icon: 'bass', cap: 8, program: 38, low: 36 },
  { name: '和弦', id: 'Keys', ink: '#9d9aff', icon: 'keys', cap: 7, program: 4, low: 48 },
  { name: '主音', id: 'Lead', ink: '#f791c8', icon: 'lead', cap: 11, program: 81, low: 60 },
];
export const genres = ['汽水流行', '车库律动', '丝绒低保真', '棱镜碎拍'];
export const tones = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const titles = ['蜜桃汽水', '午夜飞车', '落日奶油', '电光薄荷'];
export const laneIDs = tracks.map((_, i) => i);
const scales = [
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 5, 7, 8, 10],
];
export const range = (n, fn = (i) => i) => Array.from({ length: n }, (_, i) => fn(i));
export const flat = () => range(6, () => range(64, () => 0));
export const copy = (s) => structuredClone(s);
export const sum = (x) => x.reduce((a, b) => a + b, 0);
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export function insist(test, m) {
  if (!test) throw new Error(m);
}
export const int = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const array = (v, n, ok) => Array.isArray(v) && v.length === n && range(n).every((i) => ok(v[i], i));
export function validate(s) {
  insist(s && s.format === 'loopmallow/v1', '需要 Loopmallow V1 工程');
  insist(
    typeof s.name === 'string' && s.name.trim() && s.name.length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(s.name),
    '工程名请使用 1–40 个可见字符'
  );
  for (const [field, min, max] of [
    ['tempo', 64, 180],
    ['tonic', 0, 11],
    ['mode', 0, 1],
    ['style', 0, 3],
    ['energy', 0, 100],
    ['swing', 0, 65],
    ['wet', 0, 100],
  ]) {
    insist(int(s[field], min, max), '参数超出范围 · ' + field);
  }
  insist(
    array(s.roots, 4, (x) => int(x, 0, 6)),
    '检查四小节根音'
  );
  insist(
    array(s.levels, 6, (x) => int(x, 0, 100)) && array(s.mute, 6, (x) => typeof x === 'boolean'),
    '检查混音通道'
  );
  insist(
    array(s.notes, 6, (r, l) => array(r, 64, (x) => int(x, 0, tracks[l].cap))),
    '音符矩阵无效'
  );
  insist(
    array(s.pins, 6, (r) => array(r, 64, (x) => typeof x === 'boolean')),
    '锁定矩阵无效'
  );
  insist(
    int(s.chain?.length, 1, 16) && array(s.chain, s.chain.length, (x) => int(x, 0, 3)),
    '编排必须包含 1–16 个小节'
  );
  const allowed = [
    'format',
    'name',
    'tempo',
    'tonic',
    'mode',
    'style',
    'energy',
    'swing',
    'wet',
    'roots',
    'levels',
    'mute',
    'notes',
    'pins',
    'chain',
  ];
  insist(
    Object.keys(s).every((k) => allowed.includes(k)),
    '此文件包含未知字段'
  );
  return s;
}
export function parseScore(raw) {
  insist(
    typeof raw === 'string' && new TextEncoder().encode(raw).length <= 42000,
    '只接受 42 KB 以内的工程'
  );
  return validate(JSON.parse(raw.replace(/^\uFEFF/, '')));
}
export function rng(seed) {
  insist(int(seed, 0, 4294967295), '种子应为 32 位无符号整数');
  let z = seed;
  return () => {
    z = (z + 0x6d2b79f5) | 0;
    let n = Math.imul(z ^ (z >>> 15), z | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
export function pitches(s, l, v) {
  if (!v) return [];
  if (l < 3) return [tracks[l].voice];
  const seq = l === 4 ? [0, 2, 4, 6] : [0];
  return seq.map((k) => {
    const d = v + k - 1;
    return tracks[l].low + s.tonic + 12 * Math.floor(d / 7) + scales[s.mode][d % 7];
  });
}
export const label = (s, l, v) =>
  !v
    ? '休止'
    : l < 3
      ? ['', '轻', '中', '重'][v]
      : tones[pitches(s, l, v)[0] % 12] + (l === 4 ? '⁷' : Math.floor(pitches(s, l, v)[0] / 12) - 1);
export function timing(s, step) {
  return ((step + (step & 1 ? s.swing * 0.005 : 0)) * 15) / s.tempo;
}
export const barClock = (s, bar) => (60000 / s.tempo) * 4 * bar;
export function measure(s) {
  return {
    notes: sum(s.notes.map((r) => r.filter(Boolean).length)),
    protected: sum(s.pins.map((r) => r.filter(Boolean).length)),
    bars: s.chain.length,
  };
}
export function seedScore(style = 0) {
  insist(int(style, 0, 3), '选一个可用曲风');
  const roots = [
    [0, 4, 5, 3],
    [5, 5, 3, 4],
    [3, 2, 5, 0],
    [0, 5, 1, 4],
  ][style];
  const s = {
    format: 'loopmallow/v1',
    name: titles[style],
    tempo: [116, 132, 88, 146][style],
    tonic: [2, 0, 5, 4][style],
    mode: [0, 1, 0, 1][style],
    style,
    energy: [68, 77, 39, 82][style],
    swing: [18, 51, 38, 7][style],
    wet: [36, 22, 57, 41][style],
    roots: [...roots],
    levels: [85, 71, 50, 72, 55, 62],
    mute: laneIDs.map(() => false),
    notes: flat(),
    pins: flat().map((r) => r.map(() => false)),
    chain: [0, 1, 2, 3],
  };
  for (let b = 0; b < 4; b++) {
    const r = roots[b];
    const set = (l, pos, val) => {
      pos.forEach((t, i) => {
        s.notes[l][b * 16 + t] = Array.isArray(val) ? val[i % val.length] : val;
      });
    };
    set(
      0,
      [
        [0, 4, 8, 12],
        [0, 7, 10],
        [0, 6, 9],
        [0, 3, 6, 8, 14],
      ][style],
      [3, 2, 3, 2]
    );
    if (b === 3) set(0, [11, 14], [1, 3]);
    set(1, style === 3 ? [8] : [4, 12], 3);
    if (b % 2) set(1, [11, 15], 1);
    set(
      2,
      [
        [0, 2, 5, 6, 8, 10, 13, 14],
        [0, 2, 5, 6, 9, 10, 14, 15],
        [0, 2, 6, 8, 11, 14],
        [0, 2, 4, 5, 6, 8, 10, 12, 13, 14],
      ][style],
      [1, 3, 1, 2]
    );
    set(
      3,
      [
        [0, 3, 6, 10, 12],
        [0, 3, 7, 10],
        [0, 6, 9],
        [0, 3, 8, 12],
      ][style],
      [r + 1, r + 1, ((r + 4) % 7) + 1, r + 1, ((r + 2) % 7) + 1]
    );
    set(
      4,
      [
        [0, 6, 10],
        [2, 7, 10],
        [0, 10],
        [0, 8],
      ][style],
      r + 1
    );
    const lead = [
      [
        [0, 3, 6, 9, 10, 14],
        [0, 3, 6, 9, 12],
        [0, 3, 6, 9, 11, 14],
        [0, 2, 5, 8, 10, 13],
      ],
      [
        [2, 3, 6, 10, 15],
        [0, 5, 7, 10, 12],
        [2, 3, 7, 10, 13],
        [1, 2, 6, 8, 10, 13],
      ],
      [
        [1, 4, 7, 10],
        [0, 2, 5, 11],
        [1, 4, 7, 14],
        [0, 5, 6, 10, 13],
      ],
      [
        [0, 2, 4, 6, 10, 12, 14],
        [0, 3, 4, 7, 9, 12],
        [0, 2, 4, 6, 10, 12],
        [0, 2, 5, 6, 8, 11, 14],
      ],
    ][style][b];
    const outline = [
      [
        [5, 3, 2, 3, 5, 8],
        [7, 5, 2, 4, 2],
        [5, 3, 2, 3, 5, 6],
        [4, 6, 8, 5, 3, 1],
      ],
      [
        [6, 8, 10, 9, 5],
        [6, 8, 10, 8, 3],
        [4, 6, 8, 6, 4],
        [5, 7, 9, 7, 5, 4],
      ],
      [
        [6, 8, 10, 8],
        [7, 5, 3, 5],
        [3, 1, 3, 6],
        [5, 3, 2, 1, 3],
      ],
      [
        [1, 3, 5, 8, 5, 3, 2],
        [6, 8, 10, 8, 6, 5],
        [2, 4, 6, 9, 4, 2],
        [5, 7, 9, 7, 5, 4, 2],
      ],
    ][style][b];
    set(5, lead, outline);
    for (const l of [0, 5]) s.pins[l][16 * b + lead[0] * (l === 5)] = true;
  }
  return validate(s);
}
