// Generates server/assets/icon.png (the WebWatch price-tag logo) without any image libraries.
// Run: node server/scripts/make-icon.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const S = 256; // output size
const SS = 4; // supersampling for anti-aliasing
const YELLOW = [0xff, 0xd2, 0x3f];
const INK = [0x1a, 0x22, 0x33];

// Logo geometry in a 32x32 viewBox (same as web/public/favicon.svg), padded.
const poly = [[4, 6], [18, 6], [28, 16], [16, 28], [4, 16]];
const hole = { x: 11, y: 12, r: 2.5 };
const stroke = 2.5;

function inPoly(x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToEdge(x, y) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[j], [x2, y2] = poly[i];
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    d = Math.min(d, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
  }
  return d;
}

const raw = Buffer.alloc(S * (S * 4 + 1));
for (let py = 0; py < S; py++) {
  raw[py * (S * 4 + 1)] = 0; // filter: none
  for (let px = 0; px < S; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        // map to viewBox with a little padding (viewBox 1..31)
        const x = 1 + ((px + (sx + 0.5) / SS) / S) * 30;
        const y = 1 + ((py + (sy + 0.5) / SS) / S) * 30;
        let c = null;
        if (distToEdge(x, y) <= stroke / 2) c = INK;
        else if (inPoly(x, y)) c = Math.hypot(x - hole.x, y - hole.y) <= hole.r ? INK : YELLOW;
        if (c) {
          r += c[0]; g += c[1]; b += c[2]; a += 255;
        }
      }
    }
    const n = SS * SS;
    const o = py * (S * 4 + 1) + 1 + px * 4;
    const cov = a / n;
    raw[o] = cov ? Math.round((r / n) * (255 / cov)) : 0;
    raw[o + 1] = cov ? Math.round((g / n) * (255 / cov)) : 0;
    raw[o + 2] = cov ? Math.round((b / n) * (255 / cov)) : 0;
    raw[o + 3] = Math.round(cov);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "assets", "icon.png");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
// Also used by the web app manifest / push notifications.
const webOut = path.join(here, "..", "..", "web", "public", "icon-256.png");
fs.writeFileSync(webOut, png);
console.log(`wrote ${out} and ${webOut} (${png.length} bytes)`);
