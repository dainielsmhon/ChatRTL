/**
 * אריזת התוסף לקובץ ZIP להעלאה ל-Chrome Web Store.
 *
 * כתוב ב-Node בלבד (בלי הפקודה `zip`) כדי שירוץ גם ב-Windows בלי התקנות.
 *
 * הרצה: npm run zip  ->  dist/chatrtl-<version>.zip
 */
import { deflateRawSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve, relative, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from './crc32.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INCLUDE = ['manifest.json', 'icons', 'src'];   // רק מה שנדרש בזמן ריצה

function walk(entry) {
  const abs = resolve(ROOT, entry);
  if (statSync(abs).isFile()) return [abs];
  return readdirSync(abs).flatMap((name) => walk(join(entry, name)));
}

/** חותמת זמן בפורמט DOS — בלעדיה כלי חילוץ מציגים תאריך לא חוקי. */
function dosStamp(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

const STAMP = dosStamp(new Date());

function localHeader(name, crc, comp, raw) {
  const nameBuf = Buffer.from(name, 'utf8');
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(20, 4);          // גרסה נדרשת
  head.writeUInt16LE(0x0800, 6);      // שמות קבצים ב-UTF-8
  head.writeUInt16LE(8, 8);           // deflate
  head.writeUInt16LE(STAMP.time, 10);
  head.writeUInt16LE(STAMP.day, 12);
  head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(comp, 18);
  head.writeUInt32LE(raw, 22);
  head.writeUInt16LE(nameBuf.length, 26);
  return Buffer.concat([head, nameBuf]);
}

function centralHeader(name, crc, comp, raw, offset) {
  const nameBuf = Buffer.from(name, 'utf8');
  const head = Buffer.alloc(46);
  head.writeUInt32LE(0x02014b50, 0);
  head.writeUInt16LE(20, 4);
  head.writeUInt16LE(20, 6);
  head.writeUInt16LE(0x0800, 8);
  head.writeUInt16LE(8, 10);
  head.writeUInt16LE(STAMP.time, 12);
  head.writeUInt16LE(STAMP.day, 14);
  head.writeUInt32LE(crc, 16);
  head.writeUInt32LE(comp, 20);
  head.writeUInt32LE(raw, 24);
  head.writeUInt16LE(nameBuf.length, 28);
  head.writeUInt32LE(offset, 42);
  return Buffer.concat([head, nameBuf]);
}

const version = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8')).version;
const files = INCLUDE.flatMap(walk).sort();
const parts = [];
const central = [];
let offset = 0;

for (const abs of files) {
  const name = relative(ROOT, abs).split(sep).join('/');
  const raw = readFileSync(abs);
  const comp = deflateRawSync(raw, { level: 9 });
  const crc = crc32(raw);
  const local = localHeader(name, crc, comp.length, raw.length);
  parts.push(local, comp);
  central.push(centralHeader(name, crc, comp.length, raw.length, offset));
  offset += local.length + comp.length;
}

const dir = Buffer.concat(central);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(central.length, 8);
eocd.writeUInt16LE(central.length, 10);
eocd.writeUInt32LE(dir.length, 12);
eocd.writeUInt32LE(offset, 16);

mkdirSync(resolve(ROOT, 'dist'), { recursive: true });
const out = resolve(ROOT, `dist/chatrtl-${version}.zip`);
writeFileSync(out, Buffer.concat([...parts, dir, eocd]));
console.log(`נוצר ${out} (${files.length} קבצים, ${(statSync(out).size / 1024).toFixed(1)}KB)`);
