// Numpy-compatible row-major inference. No runtime other than JS is required.
import { weights } from './weights.js';
export const LIMITS = [4, 4, 4, 9, 8, 12],
  MASK = 12;
const T = 32,
  D = 48,
  heads = 4,
  stride = 12,
  hidden = 96,
  columns = 108;
const F = Float32Array;
const P = Object.fromEntries(
  Object.entries(weights).map(([name, [shape, scale, codes]]) => {
    const bytes = atob(codes);
    if (bytes.length !== shape.reduce((a, b) => a * b, 1) || !Number.isFinite(scale) || scale <= 0)
      throw new Error('模型权重损坏');
    const v = new F(bytes.length);
    for (let i = 0; i < v.length; i++) v[i] = ((bytes.charCodeAt(i) << 24) >> 24) * scale;
    return [name, v];
  })
);
export const parameterCount = Object.values(P).reduce((sum, v) => sum + v.length, 0);

function matrix(x, w, width, out) {
  const target = new F(T * out);
  for (let row = 0; row < T; row++) {
    const o = row * out;
    for (let k = 0; k < width; k++) {
      const a = x[row * width + k];
      if (!a) continue;
      const m = k * out;
      for (let j = 0; j < out; j++) target[o + j] += a * w[m + j];
    }
  }
  return target;
}
function rms(x) {
  const v = new F(x.length);
  for (let i = 0; i < x.length; i += D) {
    let avg = 0;
    for (let j = i; j < i + D; j++) avg += x[j] * x[j];
    const k = 1 / Math.sqrt(avg / D + 0.00001);
    for (let j = i; j < i + D; j++) v[j] = x[j] * k;
  }
  return v;
}
function plus(a, b) {
  for (let i = 0; i < a.length; i++) a[i] += b[i];
  return a;
}
function soft(v, o, n) {
  let hi = -Infinity;
  for (let i = o; i < o + n; i++) hi = Math.max(hi, v[i]);
  let z = 0;
  for (let i = o; i < o + n; i++) z += v[i] = Math.exp(v[i] - hi);
  for (let i = o; i < o + n; i++) v[i] /= z;
}
function attention(qkv, prior) {
  const a = new F(T),
    next = new F(T * D);
  for (let h = 0; h < heads; h++)
    for (let i = 0; i < T; i++) {
      const q = i * D * 3 + h * stride;
      for (let j = 0; j < T; j++) {
        let s = 0;
        const k = j * D * 3 + D + h * stride;
        for (let l = 0; l < stride; l++) s += qkv[q + l] * qkv[k + l];
        a[j] = s / Math.sqrt(stride) + prior[h * T * T + i * T + j];
      }
      soft(a, 0, T);
      for (let j = 0; j < T; j++) {
        const v = j * D * 3 + D * 2 + h * stride;
        for (let l = 0; l < stride; l++) next[i * D + h * stride + l] += a[j] * qkv[v + l];
      }
    }
  return next;
}
// x is time-major, 32 frames × 6 lanes; only the masked tokens are unknown.
export function predict(x, style, energy, roots) {
  if (
    !Array.isArray(x) ||
    x.length !== T ||
    !Number.isInteger(style) ||
    style < 0 ||
    style > 3 ||
    !Number.isFinite(energy) ||
    energy < 0 ||
    energy > 1 ||
    !Array.isArray(roots) ||
    roots.length !== 2 ||
    [roots[0], roots[1]].some((v) => !Number.isInteger(v) || v < 0 || v > 6)
  )
    throw new Error('模型条件超出范围');
  const X = new F(T * columns);
  for (let i = 0; i < T; i++) {
    const frame = x[i],
      s = i * columns;
    if (!Array.isArray(frame) || frame.length !== 6) throw new Error('需要六轨乐句');
    for (let l = 0; l < 6; l++) {
      const id = frame[l];
      if (id !== MASK && (!Number.isInteger(id) || id < 0 || id >= LIMITS[l]))
        throw new Error('音符编号无效');
      X[s + 13 * l + id] = 1;
    }
    X[s + 78 + (i % 16)] = X[s + 94 + style] = X[s + 98 + roots[i >> 4]] = X[s + 105 + (i >> 4)] = 1;
    X[s + 107] = energy * 2 - 1;
  }
  let h = matrix(X, P.lift, columns, D);
  for (let i = 0; i < 2; i++) {
    const att = attention(matrix(rms(h), P['qkv' + i], D, 3 * D), P['rel' + i]);
    plus(h, matrix(att, P['mix' + i], D, D));
    const act = matrix(rms(h), P['up' + i], D, hidden);
    for (let k = 0; k < act.length; k++) act[k] = Math.max(0, act[k]);
    plus(h, matrix(act, P['down' + i], hidden, D));
  }
  const logits = matrix(rms(h), P.read, D, 72);
  for (let t = 0; t < T; t++)
    for (let l = 0; l < 6; l++) {
      const o = t * 72 + l * 12;
      for (let k = 0; k < 12; k++) logits[o + k] += P.prior[l * 12 + k];
      soft(logits, o, LIMITS[l]);
      logits.fill(0, o + LIMITS[l], o + 12);
    }
  return logits;
}
