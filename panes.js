import { tracks, range, tones, titles, genres, laneIDs, timing, label } from './score.js';
import { letters } from './editor.js';
import { icon as I } from './icons.js';
import { esc, act, ico, flag, chosen, control, opt, stamp } from './display.js';

export const flavors = ['贴近原稿', '换个律动', '大胆变奏'];
const colors = ['#ffd2e2', '#fce39c', '#b7ecde', '#d3caff'];
const toneNames = ['棉花糖', '气泡糖', '薄荷糖', '紫苏糖'];
const join = (n, fn) => range(n, fn).join('');
const actChip = (name, txt, ic, v, i = '') => act(name, txt, ic, 'chip-btn ' + i, v);
export function mini(s, b) {
  return `<svg aria-hidden="true" viewBox="0 0 160 66" width="160" height="66" class="pianoroll">${tracks.map((track, l) => join(16, (j) => (s.notes[l][16 * b + j] ? `<rect x="${j * 10 + 1}" y="${l * 11 + 1}" width="8" height="8" rx="2" fill="${track.ink}"/>` : ''))).join('')}</svg>`;
}
export function arrange(s, ui) {
  const scale = range(7, (i) => label(s, 4, i + 1));
  return `<section class="rack arrange"><div class="rack-top"><div class="rack-title">${I('arrange', 23)} <h2>乐段编排</h2></div>${act('mode', '返回音序器', 'left', 'chip-btn', 'edit')}</div>
  <p>从下方添加乐段。相同字母共享乐谱，可重复使用。播放和导出会按编排顺序进行。</p>
  <div class="shelf">${join(
    4,
    (
      b
    ) => `<div class="source" style="--tint:${colors[b]}"><div class="row2"><b>${letters[b]}</b>${opt('root' + b, letters[b] + ' 和声提示', scale, s.roots[b])}</div>
  ${mini(s, b)}<div class="row2">${ico('editBar', 'pen', '编辑 ' + letters[b], '', b)}${act('append', '添加', 'add', '', b, s.chain.length === 16 ? 'disabled' : '')}</div></div>`
  )}</div>
  <div class="row2"><h3>播放队列　${s.chain.length} / 16</h3><div>${stamp(timing(s, 16 * s.chain.length))}</div></div>
  <div class="chain">${s.chain.map((b, i) => `<button class="${chosen(i === ui.cursor)}" data-act="jump" data-v="${i}" style="--tint:${colors[b]}" data-chain="${i}" aria-label="第 ${i + 1} 段 ${letters[b]}"><b>${letters[b]}</b><small>${String(i + 1).padStart(2, '0')}</small></button>`).join('')}</div>
  <div class="row2 chain-tools"><span>第 ${ui.cursor + 1} 段</span><div>
  ${[
    ['left', 'left', '左移'],
    ['right', 'right', '右移'],
    ['copy', 'double', '复制'],
    ['delete', 'trash', '移除'],
  ]
    .map(([v, ic, t]) => actChip('move', t, ic, v))
    .join('')}</div></div>
  <p class="explain">上方和声提示供模型补写时使用。改变提示不会重写已创作的音符。</p></section>`;
}
export function listen(s, ui) {
  const pack = ui.pack;
  if (!pack)
    return `<section class="rack welcome"><span class="charm ch1"></span><h2>把第一反应留给耳朵</h2><p>先选声部和改写范围，生成三个版本。原稿会混在四段音频里。这里会近似匹配响度并隐藏改动数，听完再选喜欢的。</p>${act('generate', '现在生成', 'wand', 'dark', '', ui.busy ? 'disabled' : '')}</section>`;
  const picked = ui.order[ui.choice];
  const revealed = ui.reveal;
  const detail = pack.takes[picked];
  const indexName = (v) => (v === -1 ? '原稿' : flavors[v]);
  const selected = detail ? ui.keep[picked] : null;
  const sameAs = (v) => {
    const notes = v === -1 ? pack.source.notes : pack.takes[v].take.notes;
    return ui.order.findIndex(
      (k) =>
        k !== v &&
        JSON.stringify(k === -1 ? pack.source.notes : pack.takes[k].take.notes) === JSON.stringify(notes)
    );
  };
  const audition = ui.order
    .map((v, i) => {
      const active = ui.choice === i;
      return `<button class="sample ${chosen(active)}" style="--tint:${colors[i]}" data-act="candidate" data-v="${i}" ${flag(active)}>
    <div class="row2"><b>0${i + 1}</b>${I(ui.fav === i ? 'heart' : 'play', 17)}</div><span class="charm ch${i}"></span>
    <strong>${revealed ? indexName(v) : toneNames[i]}</strong>${revealed ? `<small>${sameAs(v) >= 0 ? '初稿与 0' + (sameAs(v) + 1) + ' 相同' : v < 0 ? '本轮起点' : pack.takes[v].delta.length + ' 格变化'}</small>` : ''}
   </button>`;
    })
    .join('');
  const diff = !detail
    ? `<div class="empty">这是你的原稿。可以继续选其他版本核对细节，或直接返回编辑。</div>`
    : detail.delta.length
      ? `<div class="row2 change-bar"><span>保留 <b>${selected.size}</b> / ${detail.delta.length} 处改动</span>
 <div>${actChip('allEdits', selected.size === detail.delta.length ? '全部撤去' : '全部保留', 'check')}${act('apply', '采纳所选', 'arrow', 'dark', '', !selected.size ? 'disabled' : '')}</div></div>
 <div class="edits">${detail.delta
   .map((d) => {
     const key = d.l + ':' + d.i,
       tr = tracks[d.l],
       t = detail.trace.find((r) => r.lane === d.l && r.step === d.i);
     return (
       `<div class="decision"><button data-act="keep" data-v="${key}" class="row2 edit-item ${chosen(selected.has(key))}" ${flag(selected.has(key))}>
 <span style="--tone:${tr.ink}">${I(tr.icon, 17)} ${tr.name}</span><span>${letters[d.i >> 4]} · ${(d.i % 16) + 1}</span><b>${label(s, d.l, d.from)} → ${label(s, d.l, d.to)}</b><small>第 ${t.pass} 轮</small>${I(selected.has(key) ? 'check' : 'close', 17)}</button>` +
       ico('inspect', 'lens', tr.name + ' 第 ' + (d.i + 1) + ' 格 · 检查模型概率', 'probe', key) +
       '</div>'
     );
   })
   .join(
     ''
   )}</div><p class="explain">取消改动可试听筛选结果。用右侧放大镜复算当时的模型概率。只写回勾选的格子，可撤销。</p>`
      : `<p>这次采样与原稿完全相同。可以切换版本，或换一个种子。</p>`;
  return `<section class="rack listen"><div class="rack-top"><div class="rack-title">${I('phones', 23)}<h2>盲听室</h2></div>
 ${actChip('session', '复盘包', 'download')}</div>
 <p>${revealed ? '已揭晓，可切换版本逐格试听。卡片比较采纳前的音符。试听覆盖涉及的完整小节。' : '点卡片试听一段原稿和三份候选。已隐藏波形，响度按均方根近似匹配。'}</p>
 ${pack.request.lanes.some((l) => s.mute[l] || !s.levels[l]) ? '<p class="explain">有可改声部已静音或音量为零，部分改动可能听不到。</p>' : ''}
 <div class="samples">${audition}</div>
 ${revealed ? diff : `<div class="row2 listen-tools">${actChip('favorite', ui.fav === ui.choice ? '已选为偏好' : '更喜欢这段', 'heart', 0, chosen(ui.fav === ui.choice))}${act('reveal', '揭晓版本', 'eye', 'dark')}</div><p class="explain">每次生成都会重新打乱顺序。偏好是一条个人试听记录，不能证明哪个模型更好。</p>`}
 </section>`;
}
export function mixing(s) {
  return `<div class="mix-list">${tracks.map((t, l) => `<label style="--tone:${t.ink}">${I(t.icon)} ${t.name}${control('lane' + l, 0, 100, s.levels[l], t.name + '音量')}<output>${s.levels[l]}</output></label>`).join('')}
 <label>${I('wave')} 延迟${control('wet', 0, 100, s.wet, '延迟混合')}<output>${s.wet}</output></label>
 <label>${I('beat')} 摇摆${control('swing', 0, 65, s.swing, '摇摆比例')}<output>${s.swing}</output></label>
 </div><p>影响试听、最终合成及后续盲听。MIDI 仅保留时值、力度与乐器信息。修改混音后需重新生成候选。</p>`;
}
export function projectDialog() {
  return `<div class="choice-list">
 ${act('save', '下载工程 JSON', 'save', 'row-button') + act('open', '打开工程、复盘包或 MIDI', 'upload', 'row-button') + act('help', '使用指南', 'book', 'row-button')}
 </div><h3>从原创乐句开始</h3><div class="library">${titles.map((name, i) => `<button data-act="preset" data-v="${i}" style="--tint:${colors[i]}"><span class="charm ch${i}"></span><span>${name}<small>${genres[i]}</small></span></button>`).join('')}</div><p>更换工程后可撤销回到当前乐谱。刷新会清空工作区，重要版本请先保存。</p>`;
}
export const modelText = `<p>本地运行的双向掩码 Transformer，每轮同时考虑两个小节。训练材料来自本项目写的 4 类节奏和旋律规则，未使用歌曲或录音。</p>
 <div class="metrics"><span>训练乐句<b>24,576</b></span><span>参数量<b>53,768</b></span><span>留出乐句<b>384</b></span></div>
 <h3>模型是否比查表更好？</h3><p>只统计原本有音符的被遮位置。按曲风和拍位查频率表，首选命中率为 27.19%。量化模型为 50.05%。这衡量同一合成分布上的恢复能力，不能代表听众喜好。</p>
 <h3>什么是改写上限？</h3><p>先剔除锁定格，再按比例向上取整。候选只允许在这个预算之内改动。模型可选择不改，有些候选可能相同。</p>
 <a href="https://github.com/Lihuad421/loopmallow/blob/main/MODEL.md" rel="noopener noreferrer" target="_blank">模型卡与复现实验 ↗</a>`;
export const guideText = `<h3>01　听一轮</h3><p>点击播放或按空格试听，A 至 D 对应 4 个小节。循环键只听选中的小节。选「工程」可切换四段原创演示。</p>
 <h3>02　画上想保留的部分</h3><p>点音格添加或移除，右键、长按或选择「音高」编辑。锁头可同时保护声音与休止。划选时点起点、终点，也可以拖动。</p>
 <h3>03　让模型接手余下部分</h3><p>选择曲风、声部和改写上限。生成后在盲听室对比，揭晓后可取消单格改动再采纳。改变乐谱或混音会清空本轮候选。</p>
 <h3>04　带走你的循环</h3><p>在编排页排序或重复乐段。导出总是使用编排队列与已采纳的版本。工程和复盘仅在当前页面中，刷新前请下载。Ctrl 或 ⌘ + Z 撤销，配合 Shift 重做。</p>`;
export function exportDialog(s, ui) {
  return `<p>使用已采纳的乐谱，顺序为 <b>${s.chain.map((i) => letters[i]).join(' · ')}</b>，总长 ${stamp(timing(s, s.chain.length * 16))}。包括静音和混音设置，不含独奏、节拍器、主音量及未采纳的候选。</p>
 <div class="choice-list">${[
   ['wav', 'wave', 'WAV · 44.1 kHz 立体声'],
   ['mid', 'keys', 'MIDI · 6 轨音符'],
   ['save', 'save', '可编辑工程 · JSON'],
 ]
   .map(([v, ic, t]) => act(v, t, ic, 'row-button'))
   .join('')}
 ${ui.pack ? act('session', '生成与偏好复盘包', 'box', 'row-button') : ''}</div><p>所有合成在本机完成。MIDI 音色取决于接收端。</p>`;
}

export function microscope(s, data) {
  const { lane, pass, from, to, distribution, probability, interventions } = data;
  const pct = (x) => (100 * x).toFixed(2) + '%';
  const order = distribution.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const max = Math.max(0.001, ...interventions.map((f) => Math.abs(f.delta)));
  return `<div class="focus-note" style="--tone:${tracks[lane].ink}">${I(tracks[lane].icon, 28)}
 <div><b>${label(s, lane, from)} → ${label(s, lane, to)}</b><small>第 ${pass} 轮 · 候选分布</small></div><strong>${pct(probability)}</strong></div>
 <div class="probabilities">${order
   .slice(0, 4)
   .map(
     ({ p, i }) =>
       `<div class="${i === to ? 'selected' : ''}"><span>${label(s, lane, i)}</span><div><i style="width:${pct(p)}"></i></div><b>${pct(p)}</b></div>`
   )
   .join('')}</div>
 <p>上方列出决定该格时模型概率最高的四项。采样含随机性、温度和发声偏好，最终保留的音未必排第一。</p>
 <h3>${I('lens', 19)} 遮住一条声部再试</h3>
 <p>保持当时其他格不变。每行单独遮住该声部的已知位置，观察「${label(s, lane, to)}」的概率变化。</p>
 <div class="changes">${interventions
   .map(
     ({
       lane: l,
       delta,
       visible,
       without,
     }) => `<div class="ablation" title="隐去 ${visible} 格"><span>${I(tracks[l].icon, 16)}${tracks[l].name}</span>
 <div><i class="${delta < 0 ? 'minus' : 'plus'}" style="width:${(Math.abs(delta) / max) * 50}%"></i></div><b>${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(2)}</b><small>${pct(without)}</small></div>`
   )
   .join('')}</div>
 <p class="explain">数字依次为变化的百分点和遮挡后的概率。此处复演采样那一轮，可能含后来因预算被舍弃的提案。遮挡敏感度不能解释创作者的意图或听众喜好。</p>`;
}

export function importBoard(input, o, result) {
  const { score: s, info: i } = result;
  const voices = ['drums', 'bass', 'keys', 'lead', 'ignore'];
  return `<div class="midi-board">
  <div class="convert-top"><label>起始小节 · 共 ${input.bars} 小节<input id="first-bar" type="number" min="1" max="${input.bars}" value="${o.start + 1}"></label>
  <label>目标调性${opt('midiTone', 'MIDI 目标调性', ['自动选择', ...tones.map((x) => x + ' 大调'), ...tones.map((x) => x + ' 小调')], o.key + 1)}</label></div>
  <div class="row2"><h3>分配声部</h3><small>音轨 / 通道 · 全曲发声数</small></div>
  <div class="channel-map">${input.sources
    .map(
      (
        g
      ) => `<div>${I(g.channel === 9 ? 'snare' : 'music', 16)} <span>轨 ${g.track + 1} / 通道 ${g.channel + 1}</span><small>${g.count}</small>
  ${opt('target-' + g.id, '音轨 ' + (g.track + 1) + ' 通道 ' + (g.channel + 1), ['打击乐', '贝斯', '和弦', '主音', '跳过'], voices.indexOf(o.voices[g.id] ?? g.voice))}</div>`
    )
    .join('')}</div>
  <div class="roll-preview">${join(4, (b) => mini(s, b))}</div>
  <div class="row2"><b>${tones[s.tonic]} ${s.mode ? '小' : '大'}调 · ${s.tempo} BPM</b><span>摇摆 ${s.swing}%</span></div>
  <div class="loss-list">${[
    ['选段音符', i.notes],
    ['写入格数', i.cells],
    ['同格合并', i.merged],
    ['跳过', i.dropped],
    ['音级近似', i.shifted],
    ['八度调整', i.octaves],
    ['节拍吸附', i.quantized],
    ['选段外', i.outside],
  ]
    .map(([name, v]) => `<div>${name}<strong>${v}</strong></div>`)
    .join('')}</div>
  <label class="protect-midi"><input type="checkbox" id="protect-midi" ${o.pin ? 'checked' : ''}/>锁住本次导入的发声格，留白交给模型</label>
  <p class="explain">截取连续四小节。只读取音符起点，重建时值和音色。和弦用七和弦近似，鼓组只映射常见底鼓、军鼓和踩镲。力度分档，合并计数含和弦内的音。忽略控制器、表情和变速。${i.tempoSource !== s.tempo ? '原始速度 ' + i.tempoSource + ' BPM 已限制到编辑范围。' : ''}${i.tempoChanges ? '选段中 ' + i.tempoChanges + ' 次变速会被忽略。' : ''}</p>
  <div class="row2">${act('listenMidi', '试听转换结果', 'play', 'chip-btn', '', !i.cells ? 'disabled' : '')}${act('useMidi', '采用乐谱', 'check', 'dark', '', !i.cells ? 'disabled' : '')}</div>
 </div>`;
}
