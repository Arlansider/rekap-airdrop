// Pembuat ikon PNG aplikasi PWA tanpa dependensi eksternal: node tools/gen-icons.js
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, c]);
}

function inRoundedRect(x, y, w, h, r, px, py) {
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return px >= x && px <= x + w && py >= y && py <= y + h && (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function makeIcon(size, { maskable }) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = size / 512;
  const inset = maskable ? 0.16 : 0;
  const k = (1 - inset * 2) * scale;
  const off = (size - 512 * k) / 2;

  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * size);
      // Gradasi Emerald (#10b981) ke Indigo (#4f46e5)
      let r = Math.round(16 + (79 - 16) * t);
      let g = Math.round(185 + (70 - 185) * t);
      let b = Math.round(129 + (229 - 129) * t);
      let a = 255;

      if (!maskable && !inRoundedRect(0, 0, size, size, 112 * scale, x, y)) {
        a = 0;
      }

      const px = (x - off) / k;
      const py = (y - off) / k;

      // Kubah parasut airdrop (setengah lingkaran atas)
      const domeDist = Math.hypot(px - 256, py - 215);
      const inDome = py <= 215 && domeDist <= 132;
      // Tali parasut
      const onLeftRope = distToSeg(px, py, 140, 215, 224, 320) <= 9;
      const onRightRope = distToSeg(px, py, 372, 215, 288, 320) <= 9;
      const onMidRope = distToSeg(px, py, 256, 215, 256, 320) <= 9;
      // Kotak kargo / checklist di bawah parasut
      const inBox = inRoundedRect(202, 316, 108, 92, 22, px, py);
      // Tanda centang hijau di dalam kotak putih
      const inCheck =
        distToSeg(px, py, 232, 362, 250, 380) <= 9 ||
        distToSeg(px, py, 250, 380, 282, 344) <= 9;

      if (inDome || onLeftRope || onRightRope || onMidRope || (inBox && !inCheck)) {
        r = 255;
        g = 255;
        b = 255;
      }

      const idx = row + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(outDir, 'icon-192.png'), makeIcon(192, { maskable: false }));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), makeIcon(512, { maskable: false }));
fs.writeFileSync(path.join(outDir, 'icon-maskable-512.png'), makeIcon(512, { maskable: true }));
console.log('Ikon PWA berhasil dibuat di:', outDir);
