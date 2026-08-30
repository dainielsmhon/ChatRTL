/**
 * בדיקת קצה-לקצה בדפדפן אמיתי: טוענת את התוסף כפי שהוא נטען בכרום, פותחת
 * עמוד שמחקה אתר צ'אט תחת אחד ה-hosts שב-manifest (התוכן מוחזר מקומית ע"י
 * חסימת הרשת), ומוודאת שהכיוונים אכן הוחלו — כולל טקסט מוזרם והקלדה חיה.
 *
 * הרצה: npm run test:browser
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const EXT = resolve(here, '..');
const FIXTURE = readFileSync(resolve(here, 'fixtures/chat.html'), 'utf8');
const URL_UNDER_TEST = 'https://chatgpt.com/';

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${ok || detail == null ? '' : ` — ${detail}`}`);
};

const dirOf = (page, sel) => page.getAttribute(sel, 'dir');
const styleOf = (page, sel, prop) =>
  page.$eval(sel, (el, p) => getComputedStyle(el).getPropertyValue(p), prop);

/**
 * לאיזה צד הטקסט באמת נצמד. `text-align: start` מדווח כ-"start" בגטר של
 * getComputedStyle, ולכן היישור נמדד מהרינדור עצמו ולא מהצהרת ה-CSS.
 */
const alignmentOf = (page, sel) => page.$eval(sel, (el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  const text = range.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  const gapLeft = text.left - box.left;
  const gapRight = box.right - text.right;
  return Math.abs(gapLeft - gapRight) < 2 ? 'full' : (gapRight < gapLeft ? 'right' : 'left');
});

async function run() {
  const context = await chromium.launchPersistentContext(mkdtempSync(resolve(tmpdir(), 'chatrtl-')), {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });

  try {
    const page = await context.newPage();
    // הרשת חסומה: הכתובת נשארת chatgpt.com כדי שה-content script יותאם, אבל
    // התוכן הוא ה-fixture המקומי.
    await page.route('**/*', (route) =>
      route.request().url().startsWith(URL_UNDER_TEST)
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE })
        : route.abort());
    await page.goto(URL_UNDER_TEST, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-chatrtl-active'), null,
      { timeout: 10000 });

    check('התוסף נטען והופעל בעמוד', true);

    /* --- כיוון לפי תוכן הפסקה --- */
    check('פסקה עברית -> rtl', await dirOf(page, '#p-he') === 'rtl', await dirOf(page, '#p-he'));
    check('פסקה אנגלית -> ltr', await dirOf(page, '#p-en') === 'ltr', await dirOf(page, '#p-en'));
    check('פסקה עברית עם מונחים לועזיים -> rtl', await dirOf(page, '#p-mixed') === 'rtl',
      await dirOf(page, '#p-mixed'));
    check('פסקה אנגלית עם מילה עברית נשארת ltr', await dirOf(page, '#p-en-he') === 'ltr',
      await dirOf(page, '#p-en-he'));
    check('פסקה עברית עם קוד בשורה -> rtl', await dirOf(page, '#p-code') === 'rtl',
      await dirOf(page, '#p-code'));

    check('dir קיים של האתר נדרס כשהתוכן עברי', await dirOf(page, '#p-site-dir') === 'rtl',
      await dirOf(page, '#p-site-dir'));

    /* --- תצוגה בפועל --- */
    check('טקסט עברי נצמד לימין ברינדור', await alignmentOf(page, '#p-he') === 'right',
      await alignmentOf(page, '#p-he'));
    check('טקסט אנגלי נצמד לשמאל ברינדור', await alignmentOf(page, '#p-en') === 'left',
      await alignmentOf(page, '#p-en'));

    /* --- רשימות, ציטוט, קוד --- */
    check('רשימה עברית -> rtl', await dirOf(page, '#list') === 'rtl', await dirOf(page, '#list'));
    const padRight = parseFloat(await styleOf(page, '#list', 'padding-right'));
    const padLeft = parseFloat(await styleOf(page, '#list', 'padding-left'));
    check('הזחת הרשימה עברה לימין', padRight > padLeft, `right=${padRight} left=${padLeft}`);
    const quoteRight = parseFloat(await styleOf(page, '#quote', 'border-right-width'));
    const quoteLeft = parseFloat(await styleOf(page, '#quote', 'border-left-width'));
    check('פס הציטוט עבר לימין', quoteRight > 0 && quoteLeft === 0, `right=${quoteRight} left=${quoteLeft}`);
    check('בלוק קוד נשאר ltr', await dirOf(page, '#codeblock') === 'ltr', await dirOf(page, '#codeblock'));
    check('בלוק קוד מיושר שמאלה', await alignmentOf(page, '#codeblock') === 'left',
      await alignmentOf(page, '#codeblock'));
    check('קוד בשורה מבודד bidi', await styleOf(page, '#inline-code', 'unicode-bidi') === 'isolate',
      await styleOf(page, '#inline-code', 'unicode-bidi'));

    /* --- טקסט מוזרם --- */
    await page.evaluate(async () => {
      const host = document.getElementById('stream');
      const p = document.createElement('p');
      p.id = 'p-stream';
      host.append(p);
      const chunks = ['The ', 'answer ', 'הוא ', 'שהתוסף ', 'מזהה ', 'את ', 'הכיוון ', 'גם ', 'תוך ', 'כדי ', 'כתיבה.'];
      for (const chunk of chunks) {
        p.textContent += chunk;
        await new Promise((r) => setTimeout(r, 30));
      }
    });
    await page.waitForFunction(() => document.getElementById('p-stream')?.getAttribute('dir') === 'rtl',
      null, { timeout: 5000 }).catch(() => {});
    check('טקסט מוזרם מתעדכן ל-rtl', await dirOf(page, '#p-stream') === 'rtl', await dirOf(page, '#p-stream'));

    /* --- הקלדה --- */
    await page.click('#ta');
    await page.type('#ta', 'שלום, אני כותב הודעה');
    check('textarea בעברית -> rtl', await dirOf(page, '#ta') === 'rtl', await dirOf(page, '#ta'));
    check('textarea בכיוון לפי שורה', await styleOf(page, '#ta', 'unicode-bidi') === 'plaintext',
      await styleOf(page, '#ta', 'unicode-bidi'));
    await page.fill('#ta', '');
    await page.type('#ta', 'Writing an English message now');
    check('textarea באנגלית -> ltr', await dirOf(page, '#ta') === 'ltr', await dirOf(page, '#ta'));

    await page.click('#ce');
    await page.type('#ce', 'הודעה בתיבה עשירה');
    check('contenteditable בעברית -> rtl', await dirOf(page, '#ce') === 'rtl', await dirOf(page, '#ce'));

    /* --- כיבוי מהגדרות מנקה את העמוד --- */
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.sync.set({ enabled: false }));
    await page.waitForFunction(() => !document.getElementById('p-he').hasAttribute('dir'), null,
      { timeout: 5000 }).catch(() => {});
    check('כיבוי מסיר את כל השינויים מהעמוד',
      await dirOf(page, '#p-he') === null && await dirOf(page, '#list') === null);
    check('כיבוי מחזיר dir מקורי של האתר במקום למחוק אותו',
      await dirOf(page, '#p-site-dir') === 'ltr', await dirOf(page, '#p-site-dir'));
    await worker.evaluate(() => chrome.storage.sync.set({ enabled: true }));

    /* --- ממשקי התוסף: חלונית ועמוד הגדרות --- */
    const extId = new URL(worker.url()).host;
    const uiErrors = [];

    const options = await context.newPage();
    options.on('pageerror', (err) => uiErrors.push('options: ' + err.message));
    await options.goto(`chrome-extension://${extId}/src/options/options.html`);
    await options.waitForSelector('#preview p[dir]', { timeout: 5000 });
    check('תצוגה מקדימה בהגדרות מזהה כיוון',
      await options.getAttribute('#preview p:nth-of-type(1)', 'dir') === 'rtl'
      && await options.getAttribute('#preview p:nth-of-type(3)', 'dir') === 'ltr');

    await options.selectOption('#mode', 'force-rtl');
    await options.waitForFunction(
      () => document.querySelector('#preview p:nth-of-type(3)').getAttribute('dir') === 'rtl',
      null, { timeout: 3000 }).catch(() => {});
    check('שינוי מצב ל"תמיד RTL" משפיע על התצוגה המקדימה',
      await options.getAttribute('#preview p:nth-of-type(3)', 'dir') === 'rtl');
    check('ההגדרה נשמרה לאחסון',
      (await worker.evaluate(() => chrome.storage.sync.get('mode'))).mode === 'force-rtl');

    await options.click('#reset');
    await options.waitForFunction(
      () => document.querySelector('#preview p:nth-of-type(3)').getAttribute('dir') === 'ltr',
      null, { timeout: 3000 }).catch(() => {});
    check('איפוס מחזיר את ברירות המחדל',
      (await worker.evaluate(() => chrome.storage.sync.get('mode'))).mode === 'auto');

    const popup = await context.newPage();
    popup.on('pageerror', (err) => uiErrors.push('popup: ' + err.message));
    await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
    await popup.waitForFunction(() => document.getElementById('status-text').textContent !== 'בודק…',
      null, { timeout: 5000 }).catch(() => {});
    check('החלונית נטענת ומדווחת מצב',
      Boolean((await popup.textContent('#status-text') || '').trim()));
    check('אין שגיאות JS בממשקי התוסף', uiErrors.length === 0, uiErrors.join('; '));

    /* --- הבאדג' על האייקון --- */
    const badge = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://chatgpt.com/*' });
      return tab ? chrome.action.getBadgeText({ tabId: tab.id }) : null;
    });
    check('הבאדג' + "'" + ' מסמן שהתוסף פעיל בלשונית', badge === 'א', `badge=${JSON.stringify(badge)}`);

    /* --- הוספה והסרה של אתר: החיווט חלונית -> service worker -> scripting --- */
    const listIds = () => worker.evaluate(async () =>
      (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
    await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'chatrtl:enableHost', host: 'claude.ai' }));
    check('הפעלת אתר רושמת content script דינמי', (await listIds()).includes('chatrtl-claude.ai'),
      (await listIds()).join(', '));
    await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'chatrtl:disableHost', host: 'claude.ai' }));
    check('הסרת אתר מבטלת את הרישום', !(await listIds()).includes('chatrtl-claude.ai'),
      (await listIds()).join(', '));
  } finally {
    await context.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} בדיקות דפדפן עברו`);
  if (failed.length) process.exitCode = 1;
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
