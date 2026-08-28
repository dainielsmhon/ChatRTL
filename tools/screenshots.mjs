/**
 * צילומי מסך לתיעוד: אותו עמוד צ'אט לדוגמה לפני ואחרי התוסף, ועמוד ההגדרות.
 *
 * הרצה: node tools/screenshots.mjs  (הפלט: docs/screenshots/)
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const OUT = resolve(ROOT, 'docs/screenshots');
const FIXTURE = readFileSync(resolve(ROOT, 'test/fixtures/chat.html'), 'utf8');
const TARGET = 'https://chatgpt.com/';

mkdirSync(OUT, { recursive: true });

async function shoot(withExtension, file) {
  const args = withExtension
    ? [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`]
    : [];
  const context = await chromium.launchPersistentContext(mkdtempSync(resolve(tmpdir(), 'chatrtl-shot-')), {
    channel: 'chromium',
    headless: true,
    args,
    viewport: { width: 820, height: 620 },
    deviceScaleFactor: 2,
  });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => route.request().url().startsWith(TARGET)
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE })
      : route.abort());
    await page.goto(TARGET, { waitUntil: 'domcontentloaded' });
    if (withExtension) {
      await page.waitForFunction(() => document.querySelector('#p-he')?.getAttribute('dir') === 'rtl',
        null, { timeout: 10000 });
    }
    await page.locator('#m1').screenshot({ path: resolve(OUT, file) });
    console.log('נוצר', resolve(OUT, file));

    if (withExtension) {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const extId = new URL(worker.url()).host;
      const options = await context.newPage();
      await options.setViewportSize({ width: 820, height: 760 });
      await options.goto(`chrome-extension://${extId}/src/options/options.html`);
      await options.waitForSelector('#preview p[dir]');
      await options.screenshot({ path: resolve(OUT, 'options.png'), fullPage: true });
      console.log('נוצר', resolve(OUT, 'options.png'));

      const popup = await context.newPage();
      await popup.setViewportSize({ width: 320, height: 560 });
      // החלונית נפתחת כאן כלשונית רגילה, ולכן "הלשונית הפעילה" היא היא עצמה.
      // לצורך התיעוד בלבד מדמים לשונית של chatgpt.com, כדי שהצילום יראה את
      // מה שמשתמש רואה בפועל באתר צ'אט.
      await popup.addInitScript(() => {
        const tab = { id: 1, url: 'https://chatgpt.com/' };
        chrome.tabs.query = async () => [tab];
        chrome.tabs.sendMessage = async () => ({ ok: true, marked: 24 });
      });
      await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await popup.waitForTimeout(300);
      await popup.screenshot({ path: resolve(OUT, 'popup.png') });
      console.log('נוצר', resolve(OUT, 'popup.png'));
    }
  } finally {
    await context.close();
  }
}

await shoot(false, 'before.png');
await shoot(true, 'after.png');
