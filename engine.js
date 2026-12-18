import { render, waveform, wav } from './sound.js';
import { session, verify, inspectCell } from './remix.js';
self.onmessage = ({ data: m }) => {
  const { id, task, s, options } = m;
  try {
    if (task === 'verify') {
      self.postMessage({ id, result: verify(s) });
      return;
    }
    if (task === 'inspect') {
      self.postMessage({ id, result: inspectCell(s, ...options) });
      return;
    }
    if (task === 'suggest') {
      self.postMessage({ id, result: session(s, options) });
      return;
    }
    const a = render(s, options);
    if (task === 'wav') {
      const file = wav(a);
      self.postMessage({ id, result: file }, [file.buffer]);
    } else {
      const result = { ...a, wave: waveform(a, 220) };
      self.postMessage({ id, result }, [a.L.buffer, a.R.buffer]);
    }
  } catch (e) {
    self.postMessage({ id, error: e.message || '合成失败' });
  }
};
