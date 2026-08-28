/**
 * יצירת אייקוני PNG לתוסף בלי תלות חיצונית.
 *
 * העיצוב: ריבוע מעוגל בסגול עם שלוש שורות טקסט מיושרות לימין — הדימוי
 * המיידי של פסקה בעברית. נקרא גם ב-16px, שם כל פרט קטן יותר נמרח.
 *
 * הרצה: node tools/make-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from './crc32.mjs';

const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const SIZES = [16, 32, 48, 128];
const SS = 4;   // supersampling — נותן קצוות חלקים בלי ספריית גרפיקה

const BG_FROM = [99, 102, 241];    // indigo-500
const BG_TO = [79, 70, 229];       // indigo-600
const FG = [255, 255, 255];

/** שורות הטקסט ביחידות יחסיות: [x התחלה, x סוף, y מרכז, עובי]. */
const LINES = [
  [0.18, 0.82, 0.325, 0.085],
  [0.34, 0.82, 0.50, 0.085],
  [0.50, 0.82, 0.675, 0.085],
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function insideRoundedRect(x, y, size, radius) {
  const r = radius;
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** מרחק לקטע אופקי עם קצוות מעוגלים (capsule). */
function insideCapsule(x, y, x0, x1, cy, half) {
  const px = Math.min(Math.max(x, x0), x1);
  const dx = x - px;
  const dy = y - cy;
  return dx * dx + dy * dy <= half * half;
}

function renderIcon(size) {
  const big = size * SS;
  const radius = big * 0.22;
  const pixels = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgHits = 0;
      let fgHits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x * SS + sx + 0.5;
          const py = y * SS + sy + 0.5;
          if (!insideRoundedRect(px, py, big, radius)) continue;
          bgHits++;
          for (const [x0, x1, cy, thickness] of LINES) {
            const half = (thickness * big) / 2;
            if (insideCapsule(px, py, x0 * big, x1 * big, cy * big, half)) { fgHits++; break; }
          }
        }
      }
      const samples = SS * SS;
      const alpha = bgHits / samples;
      const fg = fgHits / samples;
      const t = clamp01((x + y) / (2 * size));   // מעבר צבע אלכסוני
      const bg = BG_FROM.map((c, i) => c + (BG_TO[i] - c) * t);
      // fg הוא שטח הכיסוי של השורות הלבנות בפיקסל; מערבבים אותן מעל הרקע.
      const cover = alpha > 0 ? fg / alpha : 0;
      const mix = bg.map((c, i) => c * (1 - cover) + FG[i] * cover);
      const idx = (y * size + x) * 4;
      pixels[idx] = Math.round(clamp01(mix[0] / 255) * 255);
      pixels[idx + 1] = Math.round(clamp01(mix[1] / 255) * 255);
      pixels[idx + 2] = Math.round(clamp01(mix[2] / 255) * 255);
      pixels[idx + 3] = Math.round(alpha * 255);
    }
  }
  return pixels;
}

/* ---------- קידוד PNG ---------- */

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;   // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = resolve(OUT_DIR, `icon-${size}.png`);
  writeFileSync(file, encodePng(size, renderIcon(size)));
  console.log('נוצר', file);
}
