import { clamp } from './score.js';
import { render, waveform, wav } from './sound.js';

let worker = null,
  seq = 0,
  fallBack = false;
const jobs = new Map();
function useWorker() {
  if (worker || fallBack) return worker;
  try {
    worker = new Worker(new URL('./engine.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: r }) => {
      const job = jobs.get(r.id);
      jobs.delete(r.id);
      if (job) {
        if (r.error) job.no(new Error(r.error));
        else job.yes(r.result);
      }
    };
    worker.onerror = (e) => {
      e.preventDefault();
      fallBack = true;
      worker.terminate();
      worker = null;
      for (const { retry } of jobs.values()) retry();
      jobs.clear();
    };
  } catch {
    fallBack = true;
  }
  return worker;
}
export async function ask(task, s, options) {
  async function local() {
    if (task === 'suggest') return (await import('./remix.js')).session(s, options);
    if (task === 'verify') return (await import('./remix.js')).verify(s);
    if (task === 'inspect') return (await import('./remix.js')).inspectCell(s, ...options);
    const a = render(s, options);
    return task === 'wav' ? wav(a) : { ...a, wave: waveform(a, 220) };
  }
  const w = useWorker();
  if (!w) return local();
  return new Promise((yes, no) => {
    const id = ++seq;
    jobs.set(id, { yes, no, retry: () => local().then(yes, no) });
    w.postMessage({ id, task, s, options });
  });
}
// One clock drives sound and UI. Replacing a loop preserves its musical phase.
// A stale render may finish late, but it can never become the audible score.
export function createPlayer(tick, notify) {
  let ctx,
    output,
    live,
    clip,
    seen,
    started = 0,
    origin = 0,
    offset = 0,
    playing = false,
    wants = false;
  let serial = 0,
    timer,
    frame,
    volume = 0.71,
    loudness = false,
    cached = null;
  const position = () =>
    playing && clip ? (origin + (ctx.currentTime - started) / clip.duration) % 1 : offset;
  function update() {
    tick({ playing, wants, phase: position(), clip, volume });
    if (playing) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
  }
  function retire() {
    cancelAnimationFrame(frame);
    if (live) {
      const { src, g } = live;
      const now = ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0, now, 0.005);
      try {
        src.stop(now + 0.038);
      } catch {}
      live = null;
    }
    playing = false;
  }
  function start() {
    if (!ctx || !clip || ctx.state !== 'running') return;
    retire();
    const src = ctx.createBufferSource(),
      g = ctx.createGain();
    const b = ctx.createBuffer(2, clip.frames, clip.rate);
    b.copyToChannel(clip.L, 0);
    b.copyToChannel(clip.R, 1);
    src.buffer = b;
    src.loop = true;
    src.connect(g);
    g.connect(output);
    const gain = loudness
      ? Math.min(0.92 / Math.max(0.01, clip.peak), 0.148 / Math.max(0.001, clip.rms))
      : 1;
    started = ctx.currentTime;
    origin = offset;
    g.gain.value = 0;
    g.gain.setTargetAtTime(gain, started, 0.004);
    src.start(started, offset * clip.duration);
    live = { src, g };
    playing = true;
    wants = false;
    update();
  }
  function stop() {
    offset = 0;
    wants = false;
    retire();
    update();
  }
  async function toggle() {
    if (wants || playing) {
      offset = position();
      wants = false;
      retire();
      update();
      return;
    }
    try {
      if (!ctx) {
        ctx = new AudioContext();
        output = ctx.createGain();
        output.gain.value = volume;
        output.connect(ctx.destination);
      }
      wants = true;
      update();
      await ctx.resume();
      if (wants && cached && !playing) start();
    } catch {
      wants = false;
      update();
      notify('此浏览器暂时无法播放，可导出 WAV 试听');
    }
  }
  function refresh(s, options, blind = false, restart = false) {
    const signature = JSON.stringify([s, options, blind]);
    if (signature === seen) {
      if (restart) seek(0);
      return;
    }
    const id = ++serial;
    seen = signature;
    clearTimeout(timer);
    cached = null;
    if (restart) {
      wants = wants || playing;
      retire();
      offset = 0;
      clip = null;
      update();
    }
    timer = setTimeout(async () => {
      try {
        const next = await ask('play', s, options);
        if (id !== serial) return;
        offset = position();
        loudness = blind;
        cached = clip = next;
        if (playing || wants) start();
        else update();
      } catch (e) {
        if (id === serial) {
          seen = null;
          stop();
          notify(e.message);
        }
      }
    }, 36);
  }
  function seek(x) {
    offset = clamp(x, 0, 0.9999);
    if (playing) start();
    else update();
  }
  return {
    refresh,
    toggle,
    seek,
    stop,
    update,
    level(v) {
      volume = v;
      if (output) output.gain.setTargetAtTime(v, ctx.currentTime, 0.012);
      update();
    },
    get active() {
      return playing || wants;
    },
  };
}
