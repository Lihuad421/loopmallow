import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function pngChunk(name, payload) {
  const data = Buffer.concat([Buffer.from(name), payload]);
  return Buffer.concat([u32(payload.length), data, u32(crc32(data))]);
}
export function png(w, h, rgba) {
  const stride = w * 4 + 1;
  const image = Buffer.alloc(stride * h);
  // Sub filter reduces the size of the shaded surfaces.
  for (let j = 0; j < h; j++) {
    const base = j * stride;
    image[base] = 1;
    for (let k = 0; k < w * 4; k++) {
      const p = j * w * 4 + k;
      image[base + 1 + k] = rgba[p] - (k >= 4 ? rgba[p - 4] : 0);
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0])])),
    pngChunk('IDAT', deflateSync(image, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
if (process.argv[2]) {
  const exe = process.argv[2];
  function cast(n, i) {
    const x = spawnSync(exe, [String(n), String(i), '2'], {
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, OMP_NUM_THREADS: '3' },
    });
    if (x.status !== 0 || x.stdout.length !== n * n * 4) throw new Error('Compile the renderer first');
    return x.stdout;
  }
  const w = Number(process.argv[3] || 560);
  const pixels = cast(w, 0);
  writeFileSync('mallow.png', png(w, w, pixels), { flag: 'wx' });
  const m = 168,
    a = Buffer.alloc(4 * m * m * 4);
  for (let i = 0; i < 4; i++) {
    const sprite = cast(m, i + 1);
    for (let j = 0; j < m; j++) sprite.copy(a, 4 * m * (j * 4 + i), 4 * m * j, 4 * m * (j + 1));
  }
  writeFileSync('charms.png', png(m * 4, m, a), { flag: 'wx' });
}
