import {
  seedScore,
  copy,
  validate,
  parseScore,
  clamp,
  int,
  insist,
  range,
  laneIDs,
  tracks,
  label,
  flat,
  timing,
} from './score.js';
import {
  journal,
  barCopy,
  emptyBar,
  pad,
  pinLane,
  request,
  mutateChain,
  letters,
  orderOf,
  blindSequence,
  capacity,
} from './editor.js';
import { commit } from './remix.js';
import { shell, el, esc, act, ico, deck, grid, engine, status, stamp } from './display.js';
import {
  arrange,
  listen,
  mixing,
  projectDialog,
  exportDialog,
  modelText,
  guideText,
  microscope,
  importBoard,
} from './panes.js';
import { readMidi, convertMidi, INPUT_LIMIT } from './midi-input.js';
import { icon } from './icons.js';
import { midi } from './sound.js';
import { createPlayer, ask } from './player.js';

const doc = document,
  stage = el('app'),
  dlg = el('dialog'),
  file = el('file');
const book = journal(seedScore());
const score = () => book.score;
const ui = {
  mode: 'edit',
  tool: 'ink',
  scope: 'bar',
  lanes: [3, 4, 5],
  zone: [0, 7],
  anchor: null,
  bar: 0,
  cursor: 0,
  vol: 71,
  lastVol: 71,
  click: false,
  budget: 45,
  seed: 7482,
  single: false,
  solo: -1,
  pack: null,
  keep: [],
  choice: 0,
  order: [],
  fav: -1,
  reveal: false,
  busy: false,
};
let toastTimer,
  loadSerial = 0,
  previewContext;
function notify(message) {
  if (dlg.open) {
    let box = dlg.querySelector('.dialog-fault');
    if (!box) {
      box = doc.createElement('div');
      box.className = 'dialog-fault';
      box.setAttribute('role', 'status');
      dlg.querySelector('.dialog-body').prepend(box);
    }
    box.textContent = message;
    dlg.scrollTop = 0;
    return;
  }
  el('toast').textContent = message;
  el('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el('toast').classList.remove('show'), 3100);
}
function paint(wave) {
  const c = el('peaks');
  if (!c) return;
  const ctx = c.getContext('2d'),
    w = c.width,
    h = c.height;
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  ['#f69ad8', '#ffbd75', '#e9ee88', '#5bf1cc', '#80befd', '#bd95ff'].forEach((v, i) =>
    grad.addColorStop(i / 5, v)
  );
  ctx.fillStyle = grad;
  for (let i = 0; i < 110; i++) {
    const m = wave ? Math.max(wave[2 * i], wave[i * 2 + 1]) : 0.02;
    const dy = Math.max(1.8, m * (0.78 + 0.16 * Math.cos(i * 2.2)) * h * 0.59);
    ctx.beginPath();
    ctx.roundRect((w * i) / 110 + 1, h / 2 - dy, 5.7, 2 * dy, 2.85);
    ctx.fill();
  }
}
let prevStep = -1,
  prevPhase = -1,
  lastPlaying,
  lastWave;
function tick({ playing, wants, phase, clip }) {
  const btn = stage.querySelector('[data-act=play]');
  if (!btn) return;
  if (lastPlaying !== (playing || wants)) {
    lastPlaying = playing || wants;
    btn.innerHTML = icon(lastPlaying ? 'pause' : 'play', 24);
    btn.setAttribute('aria-pressed', lastPlaying);
    stage.classList.toggle('running', lastPlaying);
  }
  const wave = ui.mode === 'listen' && ui.pack && !ui.reveal ? null : clip;
  if (lastWave !== wave) {
    lastWave = wave;
    paint(wave?.wave);
  }
  if (prevPhase !== phase || prevStep === -1) {
    prevPhase = phase;
    const s = score(),
      order = orderOf(ui, s);
    const steps = phase * order.length * 16;
    const n = Math.min(Math.floor(steps), order.length * 16 - 1);
    const pos = n & 1 && steps - n < s.swing * 0.005 ? n - 1 : n;
    const b = pos >> 4,
      j = pos % 16;
    el('marker').style.left = phase * 100 + '%';
    if (document.activeElement !== el('seek')) el('seek').value = Math.floor(phase * 999);
    el('elapsed').textContent = stamp(phase * timing(s, order.length * 16));
    if (pos !== prevStep) {
      el('frameNumber').textContent = letters[order[b]] + ' · ' + String(j + 1).padStart(2, '0');
      stage.querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
      for (const e of stage.querySelectorAll(
        `[data-step="${16 * order[b] + j}"],[data-chain="${b}"],.seek[data-v="${b}"]`
      )) {
        if (playing || !e.hasAttribute('data-step')) e.classList.add('now');
      }
      prevStep = pos;
    }
  }
  if (!playing) stage.querySelectorAll('[data-step].now').forEach((e) => e.classList.remove('now'));
}
const player = createPlayer(tick, notify);
function candidate() {
  if (ui.mode !== 'listen' || !ui.pack) return score();
  const choice = ui.order[ui.choice];
  return choice < 0 ? score() : commit(ui.pack, choice, score(), ui.reveal ? ui.keep[choice] : null);
}
function listenAgain(restart = false) {
  const s = candidate(),
    blind = ui.mode === 'listen';
  player.refresh(
    s,
    { order: orderOf(ui, s), click: ui.click && !blind, solo: blind ? -1 : ui.solo },
    blind,
    restart
  );
}
function refresh({ restart = false, regenerate = true } = {}) {
  const s = score();
  stage
    .querySelectorAll('.tab')
    .forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.v === ui.mode)));
  stage.querySelector('[data-act=undo]').disabled = !book.canUndo;
  stage.querySelector('[data-act=redo]').disabled = !book.canRedo;
  const shift = stage.querySelector('.sequence')?.scrollLeft || 0;
  const editScroll = stage.querySelector('.edits')?.scrollTop || 0;
  document.title = s.name + ' · Loopmallow 糖拍';
  stage.dataset.mode = ui.mode;
  el('deck').innerHTML = deck(s, ui);
  el('engine').innerHTML = engine(s, ui);
  el('sheet').innerHTML = (ui.mode === 'edit' ? grid : ui.mode === 'arrange' ? arrange : listen)(s, ui);
  if (shift && stage.querySelector('.sequence')) stage.querySelector('.sequence').scrollLeft = shift;
  if (editScroll && !restart && stage.querySelector('.edits'))
    stage.querySelector('.edits').scrollTop = editScroll;
  el('counter').innerHTML = status(s);
  stage.style.setProperty('--beat', 60 / s.tempo + 's');
  prevStep = -1;
  lastPlaying = undefined;
  lastWave = undefined;
  paint(null);
  if (regenerate) listenAgain(restart);
  player.update();
}
function resetCandidate() {
  const had = !!ui.pack;
  ui.pack = null;
  ui.busy = false;
  ui.reveal = false;
  ui.fav = -1;
  ui.keep = [];
  ui.choice = 0;
  ++loadSerial;
  if (ui.mode === 'listen') ui.mode = 'edit';
  return had;
}
function edited(next, message, restart = false) {
  if (!book.replace(next)) return false;
  ui.cursor = clamp(ui.cursor, 0, next.chain.length - 1);
  const had = resetCandidate();
  refresh({ restart });
  if (message || had) notify(message || (had ? '乐谱已改，旧候选已清除' : ''));
  return true;
}
function change(key, value, msg) {
  const s = copy(score());
  s[key] = value;
  return edited(s, msg);
}
function mode(next) {
  player.stop();
  ui.anchor = null;
  ui.mode = next;
  ui.solo = -1;
  if (next === 'listen') ui.click = false;
  refresh({ restart: true });
}
function popup(title, body) {
  dlg.innerHTML = `<div class="dialog-head"><h2 id="dialogTitle">${esc(title)}</h2>${ico('close', 'close', '关闭对话框')}</div><div class="dialog-body">${body}</div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function close() {
  if (dlg.open) dlg.close();
}
function save(name, payload, mime = 'application/json') {
  const a = doc.createElement('a');
  a.href = URL.createObjectURL(new Blob([payload], { type: mime }));
  a.download = 'loopmallow-' + name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 45000);
}
function load(next) {
  validate(next);
  player.stop();
  close();
  resetCandidate();
  Object.assign(ui, {
    bar: 0,
    mode: 'edit',
    scope: 'bar',
    tool: 'ink',
    single: false,
    solo: -1,
    cursor: 0,
    anchor: null,
  });
  book.replace(next);
  refresh({ restart: true });
  notify('工程已载入 · 可撤销');
}
async function resume(pack) {
  const initial = score();
  const check = await ask('verify', pack);
  insist(initial === score() && dlg.open, '界面已改变，请重新导入');
  load(pack.source);
  const q = pack.request,
    b = pack.ballot;
  ui.scope =
    q.first === 0 && q.end === 64 ? 'all' : q.first % 16 === 0 && q.end - q.first === 16 ? 'bar' : 'zone';
  ui.zone = [q.first, q.end - 1];
  ui.bar = q.first >> 4;
  ui.lanes = q.lanes.slice();
  ui.budget = q.budget;
  ui.seed = q.seed;
  ui.pack = pack;
  ui.order =
    b?.positions.slice() ?? blindSequence(() => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296);
  ui.keep = pack.takes.map((t, i) => new Set(b?.keep[i] ?? t.delta.map((d) => d.l + ':' + d.i)));
  ui.fav = b?.favorite ?? -1;
  ui.choice = Math.max(ui.fav, 0);
  ui.reveal = b?.opened ?? false;
  mode('listen');
  notify('复算一致 · 改动 ' + check.edits.join(' / ') + ' 格');
}
async function inspect(_, key) {
  const pack = ui.pack;
  const candidate = ui.order[ui.choice];
  const [l, i] = key.split(':').map(Number);
  insist(pack && ui.reveal && candidate >= 0, '请先揭晓并选中一段变奏');
  const probe = await ask('inspect', pack.source, [pack.request, candidate, l, i]);
  if (ui.pack !== pack || ui.mode !== 'listen' || ui.order[ui.choice] !== candidate) return;
  popup('生成细节 · ' + letters[i >> 4] + ' 第 ' + ((i % 16) + 1) + ' 格', microscope(pack.source, probe));
}
async function preview(l, n) {
  previewContext ??= new AudioContext();
  await previewContext.resume();
  const s = copy(score());
  s.notes = flat();
  s.notes[l][0] = n;
  s.wet = 8;
  s.levels[l] = 66;
  const sound = await ask('play', s, { order: [0], solo: l, rate: 24000 });
  if (!ui.vol) return;
  const len = Math.min(sound.frames, Math.round(sound.rate * 0.9));
  const buffer = previewContext.createBuffer(2, len, sound.rate);
  buffer.copyToChannel(sound.L.subarray(0, len), 0);
  buffer.copyToChannel(sound.R.subarray(0, len), 1);
  const src = previewContext.createBufferSource(),
    g = previewContext.createGain();
  g.gain.value = ui.vol / 120;
  src.buffer = buffer;
  src.connect(g);
  g.connect(previewContext.destination);
  src.start();
}
function pitchDialog(l, i) {
  const s = score();
  insist(!s.pins[l][i], '请先解锁这格');
  popup(
    tracks[l].name + ' · ' + letters[i >> 4] + ' 第 ' + ((i % 16) + 1) + ' 格',
    `<div class="pitch-grid">${range(tracks[l].cap + 1, (j) => act('setNote', label(s, l, j), '', s.notes[l][i] === j ? 'is-on' : '', [l, i, j].join('-'))).join('')}</div><p>${l < 3 ? '设置打击力度。' : '音高使用当前调式的音阶级数。'}选择后可试听，休止会清除此格。</p>`
  );
}
async function suggest() {
  if (ui.busy) return;
  const s = copy(score()),
    q = request(ui);
  insist(
    s.levels.some((level, l) => level && !s.mute[l]),
    '所有声部均已静音，请先打开至少一个声部'
  );
  insist(capacity(s, ui).enabled, '请先选中有未锁定音格的声部');
  const id = ++loadSerial;
  ui.busy = true;
  player.stop();
  refresh({ regenerate: false });
  try {
    const pack = await ask('suggest', s, q);
    if (id !== loadSerial) return;
    ui.pack = pack;
    ui.choice = 0;
    ui.fav = -1;
    ui.reveal = false;
    ui.keep = pack.takes.map((t) => new Set(t.delta.map((d) => d.l + ':' + d.i)));
    ui.order = blindSequence(() => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296);
    ui.busy = false;
    ui.anchor = null;
    mode('listen');
    notify('原稿和三段变奏已随机排列');
    el('sheet').scrollIntoView({ block: 'nearest' });
  } finally {
    if (id === loadSerial && ui.busy) {
      ui.busy = false;
      refresh();
    }
  }
}
function zoneStart(i) {
  if (ui.anchor == null) {
    ui.anchor = i;
    ui.zone = [i, i];
  } else {
    ui.zone = [ui.anchor, i];
    ui.anchor = null;
  }
  ui.scope = 'zone';
  ui.tool = 'zone';
  refresh({ regenerate: false });
}
function point(l, i, tune = false) {
  if (tune || ui.tool === 'tune') return pitchDialog(l, i);
  if (ui.tool === 'zone') return zoneStart(i);
  return edited(pad(score(), l, i, ui.tool));
}
let conversion = null,
  auditionNode = null,
  revision = 0;
function stopMidi() {
  revision++;
  if (auditionNode) {
    try {
      auditionNode.stop();
    } catch {}
    auditionNode = null;
  }
  const b = dlg.querySelector('[data-act=listenMidi]');
  if (b) b.innerHTML = icon('play') + '试听转换结果';
}
dlg.addEventListener('close', () => {
  stopMidi();
  conversion = null;
});
async function openSequence(f) {
  insist(f.size <= INPUT_LIMIT, 'MIDI 文件过大，请选择 2 MiB 以内的乐段');
  const input = readMidi(new Uint8Array(await f.arrayBuffer()));
  if (!dlg.open) return;
  player.stop();
  const start = Math.floor(input.onsets[0].tick / (input.ppq * 4));
  const options = { start, key: -1, voices: {}, pin: true, style: score().style };
  const result = convertMidi(input, options);
  conversion = { input, options, result };
  popup('导入 MIDI · 转换预览', importBoard(input, options, result));
}
function regrid(t) {
  stopMidi();
  const { input, options } = conversion;
  const next = copy(options);
  const k = t.dataset.change || t.id;
  if (k === 'first-bar') next.start = Number(t.value) - 1;
  if (k === 'midiTone') next.key = Number(t.value) - 1;
  if (k.startsWith('target-'))
    next.voices[k.slice(7)] = ['drums', 'bass', 'keys', 'lead', 'ignore'][Number(t.value)];
  if (k === 'protect-midi') next.pin = t.checked;
  const y = dlg.scrollTop,
    channels = dlg.querySelector('.channel-map').scrollTop;
  try {
    const result = convertMidi(input, next);
    conversion = { input, options: next, result };
  } finally {
    dlg.querySelector('.dialog-body').innerHTML = importBoard(input, conversion.options, conversion.result);
    dlg.querySelector('.channel-map').scrollTop = channels;
    dlg.scrollTop = y;
  }
}
async function listenMidi() {
  if (auditionNode) {
    stopMidi();
    return;
  }
  const id = ++revision;
  const score = conversion.result.score;
  previewContext ??= new AudioContext();
  await previewContext.resume();
  const sound = await ask('play', score, { rate: 32000 });
  if (id !== revision || !dlg.open) return;
  const b = previewContext.createBuffer(2, sound.frames, sound.rate);
  b.copyToChannel(sound.L, 0);
  b.copyToChannel(sound.R, 1);
  const node = previewContext.createBufferSource(),
    g = previewContext.createGain();
  node.buffer = b;
  g.gain.value = ui.vol / 100;
  node.connect(g);
  g.connect(previewContext.destination);
  node.onended = () => {
    if (auditionNode === node) stopMidi();
  };
  auditionNode = node;
  node.start();
  dlg.querySelector('[data-act=listenMidi]').innerHTML = icon('stop') + '停止试听';
}
const routes = {
  listenMidi,
  useMidi: () => {
    stopMidi();
    load(conversion.result.score);
  },
  inspect,
  close,
  help: () => popup('糖拍使用指南', guideText),
  model: () => popup('LM-32 模型卡', modelText),
  library: () => popup('本地工程', projectDialog()),
  export: () => popup('导出编排', exportDialog(score(), ui)),
  mixer: () => popup('六轨混音', mixing(score())),
  mode: (_, v) => mode(v),
  toMagic: () => el('engine').scrollIntoView({ block: 'start' }),
  undo: () => historyMove('undo'),
  redo: () => historyMove('redo'),
  home: () => player.seek(0),
  play: () => player.toggle(),
  stop: () => player.stop(),
  loop: () => {
    ui.single = !ui.single;
    refresh({ restart: true });
  },
  click: () => {
    insist(ui.mode !== 'listen', '盲听时会关闭节拍器');
    ui.click = !ui.click;
    refresh();
  },
  seek: (n) => player.seek(n / orderOf(ui, score()).length),
  silence: () => {
    ui.vol = ui.vol ? 0 : ui.lastVol;
    player.level(ui.vol / 100);
    refresh({ regenerate: false });
  },
  tempo: (n) => change('tempo', clamp(score().tempo + n, 64, 180)),
  rename: () => {
    popup(
      '给乐句起名字',
      `<form id="renamer"><input id="newName" value="${esc(score().name)}" maxlength="40" required/><button class="dark">保存</button></form>`
    );
    el('newName').select();
  },
  save: () => {
    save('project.json', JSON.stringify(score(), null, 2));
    close();
  },
  open: () => file.click(),
  preset: (i) => load(seedScore(i)),
  wav: async () => {
    const s = score();
    close();
    notify('正在本机合成立体声…');
    const a = await ask('wav', s, { rate: 44100 });
    save('mix.wav', a, 'audio/wav');
    notify('WAV 已生成');
  },
  mid: () => {
    save('notes.mid', midi(score()), 'audio/midi');
    close();
  },
  session: () => {
    insist(ui.pack, '请先补写');
    save(
      'session.json',
      JSON.stringify(
        {
          ...ui.pack,
          ballot: {
            positions: ui.order,
            favorite: ui.fav,
            opened: ui.reveal,
            keep: ui.keep.map((x) => [...x]),
          },
        },
        null,
        2
      )
    );
    close();
  },
  bar: (n) => {
    ui.bar = n;
    refresh({ restart: ui.single });
    if (!ui.single) player.seek(n / 4);
  },
  editBar: (n) => {
    ui.bar = n;
    mode('edit');
    if (!ui.single) player.seek(n / 4);
  },
  mute: (l) => {
    const s = copy(score());
    s.mute[l] = !s.mute[l];
    edited(s);
  },
  audition: (l) => preview(l, l < 3 ? 3 : score().roots[ui.bar] + 1),
  solo: (l) => {
    ui.solo = ui.solo === l ? -1 : l;
    refresh();
  },
  pinLane: (l) => edited(pinLane(score(), l, ui.bar)),
  setNote: (_, v) => {
    const [l, i, n] = v.split('-').map(Number);
    close();
    edited(pad(score(), l, i, 'set', n));
    if (n) return preview(l, n);
  },
  tool: (_, v) => {
    ui.tool = v;
    ui.anchor = null;
    if (v === 'zone') {
      ui.scope = 'zone';
      ui.zone = [ui.bar * 16, ui.bar * 16 + 7];
    }
    refresh({ regenerate: false });
  },
  scope: (_, v) => {
    ui.scope = v;
    ui.anchor = null;
    if (v === 'zone') {
      ui.mode = 'edit';
      ui.tool = 'zone';
      ui.zone = [ui.bar * 16, ui.bar * 16 + 7];
    } else if (ui.tool === 'zone') ui.tool = 'ink';
    refresh();
  },
  style: (i) => change('style', i, '已设置下一次补写的曲风，现有音符保留'),
  lane: (l) => {
    ui.lanes = ui.lanes.includes(l) ? ui.lanes.filter((x) => x !== l) : [...ui.lanes, l];
    refresh({ regenerate: false });
  },
  lanes: () => {
    ui.lanes = ui.lanes.length === 6 ? [3, 4, 5] : laneIDs.slice();
    refresh({ regenerate: false });
  },
  dice: () => {
    ui.seed = crypto.getRandomValues(new Uint32Array(1))[0] % 100000;
    refresh({ regenerate: false });
  },
  copyBar: () =>
    popup(
      '复制 ' + letters[ui.bar] + ' 到其他小节',
      `<p>仅复制音符。目标小节已锁定的声音和空拍保持原样。</p><div class="pitch-grid">${range(4, (i) => act('copyTo', letters[i], '', '', i, i === ui.bar ? 'disabled' : '')).join('')}</div>`
    ),
  copyTo: (n) => {
    const s = barCopy(score(), ui.bar, n);
    close();
    ui.bar = n;
    edited(s, '已复制未锁定的音格') || refresh();
  },
  empty: () => {
    if (!edited(emptyBar(score(), ui.bar), '已清空本小节的未锁定音格 · 可撤销')) notify('没有可清空的音格');
  },
  append: (n) => {
    const s = mutateChain(score(), 0, 'add', n);
    ui.cursor = s.chain.length - 1;
    edited(s);
  },
  move: (_, v) => {
    const s = mutateChain(score(), ui.cursor, v);
    if (v !== 'delete') ui.cursor = clamp(ui.cursor + (v === 'left' ? -1 : 1), 0, s.chain.length - 1);
    edited(s) || refresh();
  },
  jump: (n) => {
    ui.cursor = n;
    refresh({ regenerate: false });
    player.seek(n / score().chain.length);
  },
  generate: suggest,
  candidate: (n) => {
    ui.choice = n;
    refresh({ restart: true });
    if (!player.active) return player.toggle();
  },
  favorite: () => {
    ui.fav = ui.choice === ui.fav ? -1 : ui.choice;
    refresh({ regenerate: false });
  },
  reveal: () => {
    ui.reveal = true;
    if (ui.fav !== -1) ui.choice = ui.fav;
    refresh({ restart: true });
  },
  keep: (_, v) => {
    const set = ui.keep[ui.order[ui.choice]];
    set.has(v) ? set.delete(v) : set.add(v);
    refresh();
  },
  allEdits: () => {
    const i = ui.order[ui.choice],
      d = ui.pack.takes[i].delta;
    ui.keep[i] = new Set(d.length === ui.keep[i].size ? [] : d.map((x) => x.l + ':' + x.i));
    refresh();
  },
  apply: () => {
    const i = ui.order[ui.choice];
    const song = commit(ui.pack, i, score(), ui.keep[i]);
    ui.bar = ui.pack.request.first >> 4;
    player.stop();
    edited(song, '已采纳 ' + ui.keep[i].size + ' 处改动 · 可撤销', true);
  },
};
function historyMove(k) {
  if (!book[k]()) return;
  resetCandidate();
  ui.cursor = clamp(ui.cursor, 0, score().chain.length - 1);
  refresh({ restart: true });
  notify(k === 'undo' ? '已撤销' : '已重做');
}
function guard(fn) {
  return (e) => {
    try {
      Promise.resolve(fn(e)).catch((error) => notify(error.message));
    } catch (error) {
      notify(error.message);
    }
  };
}
doc.addEventListener(
  'click',
  guard((e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.cell) return point(...b.dataset.cell.split('-').map(Number), e.shiftKey);
    const { act, v } = b.dataset;
    if (act && Object.hasOwn(routes, act)) return routes[act](Number(v), v);
  })
);
dlg.addEventListener('click', (e) => {
  if (e.target === dlg && e.clientX < dlg.getBoundingClientRect().left) close();
});
dlg.addEventListener(
  'submit',
  guard((e) => {
    e.preventDefault();
    change('name', el('newName').value.trim());
    close();
  })
);
doc.addEventListener(
  'contextmenu',
  guard((e) => {
    const b = e.target.closest('[data-cell]');
    if (!b) return;
    e.preventDefault();
    pitchDialog(...b.dataset.cell.split('-').map(Number));
  })
);
let drag;
stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const b = e.target.closest('[data-cell]');
  if (!b) return;
  const [l, i] = b.dataset.cell.split('-').map(Number);
  drag = { i, l, x: e.clientX, y: e.clientY, el: b, id: e.pointerId };
  if (ui.tool === 'zone' && e.pointerType !== 'touch') e.preventDefault();
  if (ui.tool === 'ink' && e.pointerType === 'touch') {
    drag.timer = setTimeout(
      guard(() => {
        if (drag && drag.el === b) {
          drag = null;
          pitchDialog(l, i);
        }
      }),
      530
    );
  }
});
stage.addEventListener('pointermove', (e) => {
  if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) clearTimeout(drag.timer);
});
doc.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const old = drag;
  drag = null;
  clearTimeout(old.timer);
  const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cell]');
  if (ui.tool === 'zone' && b && old.el !== b) {
    ui.anchor = old.i;
    zoneStart(Number(b.dataset.cell.split('-')[1]));
  }
});
doc.addEventListener('pointercancel', () => {
  clearTimeout(drag?.timer);
  drag = null;
});
doc.addEventListener(
  'input',
  guard(({ target: t }) => {
    if (t.id === 'seek') {
      player.seek(+t.value / 1000);
      return;
    }
    const k = t.dataset.slider;
    if (!k) return;
    const val = +t.value;
    t.style.setProperty('--fill', (100 * (val - Number(t.min))) / (Number(t.max) - Number(t.min)) + '%');
    if (k === 'vol') {
      ui.vol = val;
      if (val) ui.lastVol = val;
      player.level(val / 100);
      stage.querySelector('[data-act=silence]').innerHTML = icon(val ? 'vol' : 'mute');
    }
    if (k === 'energy' || k === 'budget') el(k + 'N').textContent = val + '%';
    if (k === 'budget')
      el('limit').textContent = '最多改 ' + capacity(score(), { ...ui, budget: val }).limit + ' 格';
    if (t.nextElementSibling?.tagName === 'OUTPUT') t.nextElementSibling.textContent = val;
  })
);
doc.addEventListener(
  'change',
  guard(({ target: t }) => {
    if (t.closest('.midi-board')) return regrid(t);
    const k = t.dataset.change || t.dataset.slider;
    if (!k || k === 'vol') return;
    const s = copy(score());
    let v = Number(t.value);
    if (k === 'tempo') s.tempo = clamp(Math.round(v), 64, 180);
    if (k === 'key') {
      s.tonic = v % 12;
      s.mode = Math.floor(v / 12);
    }
    if (k === 'seed') ui.seed = clamp(Math.round(v), 0, 4294967295);
    if (k === 'budget') ui.budget = v;
    if (['energy', 'swing', 'wet'].includes(k)) s[k] = v;
    if (k.startsWith('lane')) s.levels[+k.at(-1)] = v;
    if (k.startsWith('root')) s.roots[+k.at(-1)] = v;
    if (!edited(s)) refresh({ regenerate: false });
  })
);
file.addEventListener(
  'change',
  guard(async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (/\.midi?$/i.test(f.name)) return openSequence(f);
    insist(f.size <= 1000000, '工程或复盘数据过大');
    const raw = (await f.text()).replace(/^\uFEFF/, '');
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw Error('文件不是有效的 JSON，请检查格式');
    }
    if (payload?.format === 'loopmallow/session-1') return resume(payload);
    insist(f.size <= 42000, '请选择小于 42 KB 的工程 JSON');
    load(parseScore(raw));
  })
);
doc.addEventListener(
  'keydown',
  guard((e) => {
    if (dlg.open || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.repeat) return;
    if (
      e.code === 'Space' &&
      (e.target.tagName !== 'BUTTON' || e.target.matches('[data-cell],[data-act=play]'))
    ) {
      e.preventDefault();
      return player.toggle();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      historyMove(e.shiftKey ? 'redo' : 'undo');
    }
  })
);
stage.innerHTML = shell();
refresh();
