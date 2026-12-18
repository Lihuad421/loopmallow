import { tracks, tones, titles, genres, laneIDs, range, label, measure, timing } from './score.js';
import { letters, span, capacity, orderOf } from './editor.js';
import { icon as I } from './icons.js';

export const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]
  );
export const el = (id) => document.getElementById(id);
export const act = (name, text, img, cls = '', value = '', props = '') =>
  `<button class="${cls}" data-act="${name}" data-v="${value}" ${props}>${img ? I(img) : ''}${text}</button>`;
export const ico = (cmd, img, name, cls = '', v = '', more = '') =>
  act(cmd, '', img, cls, v, `title="${esc(name)}" aria-label="${esc(name)}" ${more}`);
export const chosen = (active) => (active ? 'is-on' : '');
export const flag = (active) => `aria-pressed="${Boolean(active)}"`;
export const control = (name, min, max, value, txt, prop = '') =>
  `<input type="range" data-slider="${name}" aria-label="${txt}" min="${min}" max="${max}" value="${value}" style="--fill:${(100 * (value - min)) / (max - min)}%" ${prop}/>`;
export const opt = (key, name, values, index) =>
  `<select data-change="${key}" aria-label="${name}">${values.map((x, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
const each = (n, fn) => range(n, fn).join('');
const block = (l) => `style="--tone:${tracks[l].ink}"`;
export const stamp = (t) =>
  Math.floor(t / 60)
    .toString()
    .padStart(2, '0') +
  ':' +
  Math.floor(t % 60)
    .toString()
    .padStart(2, '0') +
  '.' +
  (Math.floor(t * 10) % 10);
export function shell() {
  return `<header class="top"><div class="top-inner">
  <div class="logo"><img src="./mark.svg" width="43" height="43" alt=""/><strong>Loopmallow</strong><span>糖拍</span></div>
  <nav aria-label="工作区">${[
    ['edit', '音序器', 'grid'],
    ['arrange', '编排', 'arrange'],
    ['listen', '盲听室', 'phones'],
  ]
    .map(([v, t, i]) => act('mode', t, i, 'tab', v))
    .join('')}${act('toMagic', '补写', 'wand', 'magic-short')}</nav>
  <div class="actions">
   ${ico('undo', 'undo', '撤销 · Ctrl Z', 'headact') + ico('redo', 'redo', '重做 · Ctrl Shift Z', 'headact')}
   <i class="divider"></i>${ico('help', 'book', '使用指南', 'headact guide') + act('library', '<span>工程</span>', 'folder', 'library-btn', '', 'aria-label="工程" title="工程与 MIDI 导入"') + act('export', '导出', 'download', 'dark export-btn')}
  </div>
 </div></header>
 <main><div class="left-stack"><section id="deck" aria-label="播放与混音"></section><div id="sheet"></div></div>
 <aside id="engine" aria-label="变奏设置"></aside></main>
 <footer><div>${I('chip', 15)} <b>LM-32</b> <span>本地模型</span> <i></i> 53,768 个参数 <i></i> 无需上传</div><div id="counter"></div>
 <a href="https://github.com/Lihuad421/loopmallow" target="_blank" rel="noopener noreferrer">源代码 ${I('external', 14)}</a></footer>`;
}
export function deck(s, ui) {
  const order = orderOf(ui, s);
  return `<div class="deck-main">
 <div class="cover" aria-hidden="true"><span class="orbits"></span><span class="star-burst">✦</span><span class="charm ch0"></span><span class="charm ch1"></span><span class="charm ch3"></span>
 <img draggable="false" src="./mallow.svg" class="buddy" alt=""/></div>
 <div class="track-data">
 <div class="kicker"><span class="status-dot"></span><span>${ui.mode === 'listen' ? 'BLIND TEST' : ui.mode === 'arrange' ? 'ARRANGEMENT' : 'LOOP STUDIO'}</span></div>
 <div class="track-name"><h1 title="${esc(s.name)}">${esc(ui.mode === 'listen' ? '试听 ' + (ui.choice + 1) : s.name)}</h1>${ui.mode === 'listen' ? '' : ico('rename', 'pen', '修改工程名')}</div>
 <div class="metadata"><span>${I('music', 14)} ${genres[s.style]}</span><span>${order.length} 小节</span></div>
 </div>
 <div class="monitor">
  <div class="monitor-line"><span><b id="elapsed">00:00.0</b> <em>/</em> ${stamp(timing(s, 16 * order.length))}</span><span id="frameNumber">01.01</span><span class="mini-eq">${each(9, (i) => `<i style="--n:${[3, 5, 9, 7, 10, 5, 8, 3, 6][i]}px"></i>`)}</span></div>
  <div class="scope"><canvas id="peaks" width="920" height="120" aria-label="立体声合成波形"></canvas><div id="marker"></div><input type="range" id="seek" aria-label="播放位置" min="0" max="999" value="0"/></div>
  <div class="locations">${order.map((n, i) => act('seek', letters[n], '', 'seek', i, `aria-label="跳到第 ${i + 1} 段 ${letters[n]}"`)).join('')}</div>
 </div>
 </div>
 <div class="transport">
 <div class="controls">${ico('home', 'previous', '回到开头') + ico('play', 'play', '播放或暂停 · 空格', 'bigplay') + ico('stop', 'stop', '停止') + ico('loop', 'repeat', ui.mode === 'edit' ? '循环当前小节' : '循环播放编排', 'touch ' + chosen(ui.mode !== 'edit' || ui.single), '', flag(ui.mode !== 'edit' || ui.single) + (ui.mode === 'edit' ? '' : ' disabled'))}</div>
 <i class="divider"></i>
 <div class="bpm">${ico('tempo', 'minus', '减速', 'tiny', -1)}<label><input id="tempo" aria-label="每分钟拍数" type="number" value="${s.tempo}" min="64" max="180" data-change="tempo"/><small>BPM</small></label>${ico('tempo', 'add', '加速', 'tiny', 1)}</div>
 <i class="divider"></i>
 <div class="keysel">${I('music', 17)} ${opt('key', '调性', [...tones.map((t) => t + ' 大调'), ...tones.map((t) => t + ' 小调')], s.tonic + s.mode * 12)}${I('down', 14)}</div>
 <div class="utilities">${ico('click', 'beat', '节拍器', 'touch ' + chosen(ui.click), '', flag(ui.click)) + ico('mixer', 'mixer', '混音台', 'touch')}
 <div class="vol">${ico('silence', ui.vol ? 'vol' : 'mute', '切换主音量')}${control('vol', 0, 100, ui.vol, '主音量')}</div></div>
 </div>`;
}
function note(s, ui, l, j, lo, hi) {
  const i = ui.bar * 16 + j;
  const v = s.notes[l][i],
    pin = s.pins[l][i],
    zone = ui.scope === 'zone' && i >= lo && i < hi && ui.lanes.includes(l);
  const txt = tracks[l].name + ' 第 ' + (j + 1) + ' 格 ' + label(s, l, v) + (pin ? ' · 已锁定' : '');
  const face =
    (!v ? '' : l < 3 ? `<i class="hits">${each(v, () => '<b></b>')}</i>` : `<b>${label(s, l, v)}</b>`) +
    (pin ? I('lock', 12) : '');
  return `<button data-cell="${l}-${i}" aria-label="${txt}" aria-pressed="${!!v}" title="${txt}" class="pad ${v ? 'lit' : ''} ${zone ? 'selecting' : ''} ${pin ? 'pinned' : ''}" data-step="${i}">${face}</button>`;
}
const groups = (fn) => each(4, (b) => `<div class="beat">${each(4, (i) => fn(b * 4 + i))}</div>`);
const groupTabs = (ui, s) =>
  `<div class="bar-control" aria-label="选择小节">${each(4, (b) => act('bar', letters[b], '', 'bar ' + chosen(b === ui.bar), b, flag(b === ui.bar) + ` title="第 ${b + 1} 小节"`))}</div>`;
export function grid(s, ui) {
  const [lo, hi] = span(ui);
  return `<section class="rack" aria-label="六轨音序器">
  <div class="rack-top"><div class="rack-title">${I('seq', 23)}<h2>节拍矩阵</h2><span>16 步</span></div>
  <div class="tools">${[
    ['ink', 'pen', '写入'],
    ['tune', 'music', '音高'],
    ['pin', 'lock', '锁定'],
    ['zone', 'select', '划选'],
  ]
    .map(([v, i, t]) => act('tool', t, i, 'tool ' + chosen(ui.tool === v), v, flag(ui.tool === v)))
    .join('')}</div>
  ${groupTabs(ui, s)}</div>
  <div class="sequence">
   <div class="row ruler"><div class="ruler-left">声部 <span>静音 / 独奏</span></div><div class="steps">${groups((j) => `<span data-step="${ui.bar * 16 + j}">${j + 1}</span>`)}</div><span>${I('lock', 14)}</span></div>
   ${tracks
     .map((tr, l) => {
       const full = s.pins[l].slice(ui.bar * 16, ui.bar * 16 + 16).every(Boolean);
       const audible = ui.solo === -1 ? !s.mute[l] : ui.solo === l;
       return `<div class="row line ${audible ? '' : 'quiet'}" ${block(l)}>
     <div class="lane"><button class="instrument" data-act="audition" data-v="${l}" aria-label="试听${tr.name}" title="试听${tr.name}">${I(tr.icon, 23)}</button>
     <div class="lane-label"><b>${tr.name}</b><small>${tr.id}</small></div>
     <div class="ms">${ico('mute', s.mute[l] ? 'mute' : 'vol', '静音' + tr.name, 'mute ' + chosen(s.mute[l]), l, flag(s.mute[l]))}
     ${act('solo', 'S', '', 'solo ' + chosen(ui.solo === l), l, flag(ui.solo === l) + ` title="独奏${tr.name}" aria-label="独奏${tr.name}"`)}</div>
     </div>
     <div class="steps">${groups((j) => note(s, ui, l, j, lo, hi))}</div>
     ${ico('pinLane', full ? 'lock' : 'unlock', (full ? '取消锁定' : '整行锁定') + tr.name, 'lane-lock ' + chosen(full), l, flag(full))}
    </div>`;
     })
     .join('')}
  </div>
  <div class="rack-foot"><span class="tip">${I('info', 15)} ${{ ink: '点按切换音符，右键或长按可调音高与力度', pin: '点按锁住音符或休止，右侧锁头可保护整行', tune: '选择任意一格调整音高或力度', zone: ui.anchor == null ? '点起点和终点，或拖出一段范围' : '再点任意格确定终点' }[ui.tool]}</span>
   <div>${act('copyBar', '复制小节', 'double') + act('empty', '清空', 'trash')}</div></div>
 </section>`;
}
export function engine(s, ui) {
  const { enabled, pins, limit } = capacity(s, ui);
  const [lo, hi] = span(ui);
  return `<div class="magic-title"><div class="magic-tile">${I('stars', 26)}</div><h2>灵感补写</h2><span class="mini-badge">ON DEVICE</span>${ico('model', 'info', '模型与评测')}</div>
  <div class="engine-body">
   <div class="field"><h3>曲风 <small>Groove</small></h3>
    <div class="styles">${genres.map((g, i) => `<button data-act="style" data-v="${i}" class="style n${i} ${chosen(s.style === i)}" ${flag(i === s.style)}><span class="charm ch${[1, 2, 0, 3][i]}"></span>${g}${i === s.style ? I('check', 13) : ''}</button>`).join('')}</div>
   </div>
   <div class="field"><h3>生成范围 <small>Range</small></h3>
    <div class="segments">${[
      ['bar', '本小节'],
      ['all', '全部'],
      ['zone', '划选'],
    ]
      .map(([v, t]) => act('scope', t, '', chosen(v === ui.scope), v, flag(v === ui.scope)))
      .join('')}</div>
    ${ui.scope === 'zone' ? `<small class="annotation">从 ${letters[lo >> 4]} 第 ${(lo % 16) + 1} 格到 ${letters[(hi - 1) >> 4]} 第 ${((hi - 1) % 16) + 1} 格</small>` : ''}
   </div>
   <div class="field"><h3>可改声部 <small>Tracks</small>${act('lanes', ui.lanes.length === 6 ? '仅旋律' : '全选', '', 'text-link')}</h3>
   <div class="pick-lanes">${tracks.map((tr, l) => ico('lane', tr.icon, tr.name, 'which ' + chosen(ui.lanes.includes(l)), l, block(l) + flag(ui.lanes.includes(l)))).join('')}</div></div>
   <div class="field dynamics"><label><span>${I('bolt', 16)} 律动强度</span><output id="energyN">${s.energy}%</output></label>${control('energy', 0, 100, s.energy, '律动强度')}</div>
   <div class="field dynamics limit"><label><span>${I('pen', 16)} 改写上限</span><output id="budgetN">${ui.budget}%</output></label>${control('budget', 1, 100, ui.budget, '改写上限')}</div>
   <div class="field seed"><span>${I('dice', 18)} 种子</span><input type="number" data-change="seed" aria-label="生成种子" value="${ui.seed}" min="0" max="4294967295"/>${ico('dice', 'reverse', '换一个种子')}</div>
  </div>
  <div class="engine-footer"><div class="budget"><span>${I('lock', 14)} 范围内已锁 ${pins} 格</span><b id="limit">最多改 ${limit} 格</b></div>
   <button class="generate" data-act="generate" ${!enabled || ui.busy ? 'disabled' : ''}>${I('wand', 24)} ${ui.busy ? '补写中…' : enabled ? '生成 3 个版本' : '请先选择可改的格子'}${I('stars', 17)}</button>
   ${ui.pack ? act('mode', '回到盲听室', 'phones', 'review-link', 'listen') : ''}
  </div>`;
}
export function status(s) {
  const m = measure(s);
  return `${I('wave', 15)} ${m.notes} 个音符 <i></i> ${I('lock', 13)} ${m.protected} 格已锁定`;
}
