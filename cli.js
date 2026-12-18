import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { seedScore, validate, parseScore, insist, int } from './score.js';
import { anyRequest, session, commit, inspectCell, verify } from './remix.js';
import { render, wav, midi } from './sound.js';
import { readMidi, convertMidi, INPUT_LIMIT } from './midi-input.js';
import { evaluate } from './evaluate.js';
const usage = `Loopmallow — local, zero runtime packages

  node cli.js sample --style 0 --out song.json
  node cli.js import --in tune.mid --start 1 --pin yes --out song.json
  node cli.js suggest --in song.json --lanes 3,4,5 --first 0 --end 16 --budget 45 --seed 7482 --out session.json
  node cli.js verify --in session.json
  node cli.js inspect --in session.json --take 0 --index 0
  node cli.js commit --in session.json --take 0 --out new.json
  node cli.js render --in new.json --out mix.wav
  node cli.js render --in new.json --out loop.mid
  node cli.js evaluate

Lane, step, style, take and edit indices start at zero. End step is exclusive.
MIDI start bar uses one-based indexing. With a saved ballot, commit honors its
keep list. A plain generated session accepts all changes in the specified take.
All output names must be new.`;
const [cmd, ...args] = process.argv.slice(2);
const fields = {
  sample: 'style out',
  import: 'in out pin start key style',
  suggest: 'in out lanes first end budget seed',
  verify: 'in',
  inspect: 'in take index',
  commit: 'in out take',
  render: 'in out',
  evaluate: '',
};
const opt = Object.create(null);
function number(key, initial) {
  if (opt[key] === undefined && initial !== undefined) return initial;
  insist(/^\d+$/.test(opt[key]), '请填写整数 --' + key);
  return Number(opt[key]);
}
function bytes(max) {
  insist(opt.in, '需要 --in 文件路径');
  const f = statSync(opt.in);
  insist(f.isFile() && f.size <= max, '输入文件类型或大小超界');
  return readFileSync(opt.in);
}
function score() {
  return parseScore(bytes(42000).toString('utf8'));
}
function write(data) {
  insist(opt.out, '需要 --out 文件路径');
  writeFileSync(opt.out, data instanceof Uint8Array ? data : JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
  });
  console.log('Saved', opt.out);
}
function print(data) {
  console.log(JSON.stringify(data, null, 2));
}
function run() {
  if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log(usage);
    return;
  }
  insist(Object.hasOwn(fields, cmd), '未知命令，请查看 --help');
  const allowed = fields[cmd].split(' ');
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].slice(2);
    insist(
      args[i].startsWith('--') && allowed.includes(k) && k && args[i + 1] && !Object.hasOwn(opt, k),
      '无效选项 ' + args[i]
    );
    opt[k] = args[i + 1];
  }
  if (cmd === 'evaluate') return print(evaluate());
  if (cmd === 'sample') return write(seedScore(number('style', 0)));
  if (cmd === 'import') {
    const input = readMidi(bytes(INPUT_LIMIT));
    insist(['yes', 'no'].includes(opt.pin ?? 'yes'), '--pin yes 或 no');
    const value = convertMidi(input, {
      start: number('start', 1) - 1,
      pin: opt.pin !== 'no',
      style: number('style', 0),
      key: number('key', -1),
    });
    insist(value.info.cells, '当前片段没有可以导入的音符');
    print(value.info);
    return write(value.score);
  }
  if (cmd === 'render') {
    const s = score();
    insist(/\.(mid|midi|wav)$/i.test(opt.out), '请指定 .mid 或 .wav 输出名');
    return write(/\.wav$/i.test(opt.out) ? wav(render(s, { rate: 44100 })) : midi(s));
  }
  if (cmd === 'suggest') {
    const s = score(),
      q = anyRequest();
    for (const k of ['first', 'end', 'budget', 'seed']) q[k] = number(k, q[k]);
    if (opt.lanes) {
      insist(/^[0-5](,[0-5]){0,5}$/.test(opt.lanes), '声部编号限 0 到 5');
      q.lanes = opt.lanes.split(',').map(Number);
    }
    return write(session(s, q));
  }
  const pack = JSON.parse(
    bytes(1000000)
      .toString('utf8')
      .replace(/^\uFEFF/, '')
  );
  const assessment = verify(pack);
  if (cmd === 'verify') return print(assessment);
  const take = number('take');
  insist(int(take, 0, 2), '--take 只接受 0、1 或 2');
  if (cmd === 'inspect') {
    const d = pack.takes[take].delta[number('index', 0)];
    insist(d, '该改动编号不存在');
    return print(inspectCell(pack.source, pack.request, take, d.l, d.i));
  }
  const keep = pack.ballot ? new Set(pack.ballot.keep[take]) : null;
  return write(validate(commit(pack, take, pack.source, keep)));
}
try {
  run();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
