#!/usr/bin/env node
// Makes packaging/assets/cypher-risk.ico and cypher-risk.icns from PNG pictures of the CYPHER logo
// (below 48 pixels the simplified mark of public/favicon.svg, above it the app icon of the brand package):
//   node packaging/icons.mjs FOLDER   where 16.png … 1024.png are. Only needed when the logo changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const from = process.argv[2];
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets');
const png = (n) => fs.readFileSync(path.join(from, `${n}.png`));
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((n, i) => {
  const p = 6 + 16 * i;
  head[p] = head[p + 1] = n % 256;
  head.writeUInt16LE(1, p + 4);
  head.writeUInt16LE(32, p + 6);
  const data = image(n);
  head.writeUInt32LE(data.length, p + 8);
  head.writeUInt32LE(at, p + 12);
  at += data.length;
});
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'cypher-risk.ico'), Buffer.concat([head, ...sizes.map(image)]));
const parts = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]].map(([type, n]) => {
  const h = Buffer.alloc(8);
  h.write(type);
  h.writeUInt32BE(png(n).length + 8, 4);
  return Buffer.concat([h, png(n)]);
});
const icns = Buffer.alloc(8);
icns.write('icns');
icns.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
fs.writeFileSync(path.join(out, 'cypher-risk.icns'), Buffer.concat([icns, ...parts]));

/** Small sizes as bitmaps, which every part of Windows reads: N.rgba holds the pixels. The largest as PNG. */
function image(n) {
  if (n >= 128) return png(n);
  const rgba = fs.readFileSync(path.join(from, `${n}.rgba`));
  const mask = Math.ceil(n / 32) * 4 * n;
  const b = Buffer.alloc(40 + n * n * 4 + mask);
  b.writeUInt32LE(40, 0);
  b.writeInt32LE(n, 4);
  b.writeInt32LE(n * 2, 8);
  b.writeUInt16LE(1, 12);
  b.writeUInt16LE(32, 14);
  b.writeUInt32LE(n * n * 4 + mask, 20);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const s = 4 * (y * n + x);
    const d = 40 + 4 * ((n - 1 - y) * n + x);
    b[d] = rgba[s + 2]; b[d + 1] = rgba[s + 1]; b[d + 2] = rgba[s]; b[d + 3] = rgba[s + 3];
  }
  return b;
}
