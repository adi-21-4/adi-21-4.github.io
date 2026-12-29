// Packs every part into one gzip file: 16-bit positions, 8-bit normals, and triangles written relative to the newest point.
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const head = {}, out = []; let size = 0;
const put = (bytes) => { out.push(Buffer.from(bytes)); size += bytes.length; };
const planes = (values, n) => { // n numbers per item, each column as differences, low bytes then high bytes
  const count = values.length / n, lo = Buffer.alloc(values.length), hi = Buffer.alloc(values.length);
  for (let k = 0; k < n; k += 1) { let last = 0; for (let i = 0; i < count; i += 1) { const v = values[i * n + k], d = v - last & 0xffff; last = v; const z = (d << 1 ^ (d & 0x8000 ? 0x1ffff : 0)) & 0xffff; lo[k * count + i] = z & 255; hi[k * count + i] = z >> 8; } }
  put(lo); put(hi);
};
for (const name of ['skin', 'lips', 'brows', 'beard', 'hair', 'hand', 'tee', 'overshirt', 'car']) {
  const f = readFileSync(new URL(`${name}.bin`, import.meta.url)), b = f.buffer.slice(f.byteOffset, f.byteOffset + f.length), [np, nt] = new Uint32Array(b, 0, 2);
  const pos = new Float32Array(b, 8, np), nor = new Float32Array(b, 8 + np * 4, np), tri = new Uint32Array(b, 8 + np * 8, nt);
  const map = new Map(), order = [], ids = Array.from(tri, (v) => { if (!map.has(v)) { map.set(v, order.length); order.push(v); } return map.get(v); });
  const min = [0, 1, 2].map((k) => order.reduce((m, v) => Math.min(m, pos[v * 3 + k]), 9)), max = [0, 1, 2].map((k) => order.reduce((m, v) => Math.max(m, pos[v * 3 + k]), -9)), step = Math.max(...max.map((v, k) => v - min[k])) / 16383;
  head[name] = { at: size, points: order.length, corners: nt, min, step };
  planes(order.flatMap((v) => [0, 1, 2].map((k) => Math.round((pos[v * 3 + k] - min[k]) / step))), 3);
  planes(order.flatMap((v) => [0, 1, 2].map((k) => Math.round(nor[v * 3 + k] * 127) & 0xffff)), 3);
  const bytes = []; let next = 0;
  ids.forEach((v) => { let d = next - v; if (!d) next += 1; while (d > 127) { bytes.push(d & 127 | 128); d >>= 7; } bytes.push(d); });
  head[name].bytes = bytes.length; put(bytes);
}
{ const f = readFileSync(new URL('bristles.bin', import.meta.url)), b = new Float32Array(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)), n = b.length / 7;
  head.hairs = { at: size, points: n }; const v = []; for (let i = 0; i < n; i += 1) { for (let k = 0; k < 3; k += 1) v.push(Math.round((b[i * 7 + k] + 2) * 8000)); for (let k = 3; k < 6; k += 1) v.push(Math.round(b[i * 7 + k] * 127) & 0xffff); v.push(Math.round(b[i * 7 + 6] * 2000)); } planes(v, 7); }
const h = Buffer.from(JSON.stringify(head).replace(/(\.\d{7})\d+/g, '$1')), len = Buffer.alloc(4); len.writeUInt32LE(h.length);
const file = gzipSync(Buffer.concat([len, h, ...out]), { level: 9 });
writeFileSync(process.argv[2], file); console.log('packed', (file.length / 1024).toFixed(0), 'KB');
