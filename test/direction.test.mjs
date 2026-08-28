import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Direction = require('../src/lib/direction.js');

const dirOf = (text, opts) => Direction.detect(text, opts).dir;

test('טקסט חד-לשוני', () => {
  assert.equal(dirOf('שלום עולם, מה שלומך היום?'), 'rtl');
  assert.equal(dirOf('Hello world, how are you today?'), 'ltr');
  assert.equal(dirOf('مرحبا بالعالم كيف حالك اليوم'), 'rtl');
});

test('פסקה עברית שנפתחת במונח לועזי — הכשל הקלאסי של dir="auto"', () => {
  assert.equal(dirOf('Chrome extension שעושה RTL ממש טוב'), 'rtl');
  assert.equal(dirOf('ChatGPT הוא כלי שימושי מאוד לעבודה יומיומית'), 'rtl');
  assert.equal(dirOf('React hooks הם דרך לנהל state בקומפוננטות פונקציונליות'), 'rtl');
});

test('משפט אנגלי עם מילה עברית נשאר LTR', () => {
  assert.equal(dirOf('The Hebrew word for peace is שלום'), 'ltr');
  assert.equal(dirOf('Type שלום in the box and press enter to continue'), 'ltr');
});

test('קוד, קישורים ונתיבים אינם נספרים כשפה לועזית', () => {
  assert.equal(dirOf('אפשר להריץ `npm install --save-dev @playwright/test` ואז לבדוק'), 'rtl');
  assert.equal(dirOf('ראה https://developer.chrome.com/docs/extensions/mv3/ לפרטים נוספים'), 'rtl');
  assert.equal(dirOf('הקובץ נמצא ב-C:\\Users\\danis\\Documents\\report.txt במחשב'), 'rtl');
  assert.equal(
    dirOf('הפונקציה מחזירה ערך:\n```js\nfunction verylongEnglishFunctionName(argument) { return argument; }\n```'),
    'rtl',
  );
});

test('בלוק קוד באנגלית בלבד נשאר LTR', () => {
  assert.equal(dirOf('function calculateTotalPrice(items) { return items.length; }'), 'ltr');
});

test('טקסט בלי תוכן לשוני נופל חזרה לברירת המחדל', () => {
  const res = Direction.detect('12 + 34 = 46 🙂', { fallback: 'rtl' });
  assert.equal(res.dir, 'rtl');
  assert.equal(res.confident, false);
  assert.equal(Direction.detect('!!! ???', { fallback: 'ltr' }).dir, 'ltr');
});

test('רגישות משנה את נקודת ההכרעה', () => {
  const mixed = 'This sentence is mostly English but has כמה מילים בעברית באמצע';
  assert.equal(dirOf(mixed, { sensitivity: 'conservative' }), 'ltr');
  assert.equal(dirOf(mixed, { sensitivity: 'aggressive' }), 'rtl');
});

test('היסטרזיס מונע ריצוד סביב הסף', () => {
  const borderline = 'עברית mixed with a fair amount of English words here';
  const asRtl = Direction.detect(borderline, { previous: 'rtl' }).dir;
  const asLtr = Direction.detect(borderline, { previous: 'ltr' }).dir;
  assert.equal(asRtl, 'rtl', 'החלטה קיימת לא מתהפכת בלי מרווח ברור');
  assert.equal(asLtr, 'ltr');
});

test('טקסט קצר בזמן streaming שומר על הכיוון הקודם', () => {
  const res = Direction.detect('The', { previous: 'rtl' });
  assert.equal(res.confident, false);
  assert.equal(res.dir, 'rtl', 'לא קופצים על סמך המילה הראשונה שמוזרמת');
  // כשמצטבר מספיק טקסט ההחלטה כן מתקבלת מחדש.
  assert.equal(Direction.detect('The quick brown fox jumps over', { previous: 'rtl' }).dir, 'ltr');
});

test('הודעה עברית קצרה מכריעה מיד, גם בלי הקשר', () => {
  const res = Direction.detect('תודה!', { previous: 'ltr' });
  assert.equal(res.confident, true);
  assert.equal(res.dir, 'rtl');
});

test('בהקלדה מגיבים כבר מהאות הראשונה', () => {
  assert.equal(dirOf('ש', { minConfidentChars: 1 }), 'rtl');
  assert.equal(dirOf('h', { minConfidentChars: 1 }), 'ltr');
});

test('stripNoise מנקה קוד ו-URL בלבד', () => {
  const clean = Direction.stripNoise('טקסט `code` ועוד https://example.com/x סוף');
  assert.match(clean, /טקסט/);
  assert.match(clean, /סוף/);
  assert.doesNotMatch(clean, /code/);
  assert.doesNotMatch(clean, /example/);
});

test('measure מדווח ספירה ויחס', () => {
  const m = Direction.measure('abcd אבג');
  assert.equal(m.ltr, 4);
  assert.equal(m.rtl, 3);
  assert.equal(m.strong, 7);
  assert.equal(m.first, 'ltr');
});

test('ספרות ערביות-הודיות אינן הופכות פסקה אנגלית', () => {
  assert.equal(dirOf('The result is ١٢٣٤٥ according to the report'), 'ltr');
});
