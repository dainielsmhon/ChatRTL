import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Settings = require('../src/lib/settings.js');
const Sites = require('../src/lib/sites.js');

test('merge משלים ערכי ברירת מחדל חסרים', () => {
  const merged = Settings.merge({ sensitivity: 'aggressive' });
  assert.equal(merged.sensitivity, 'aggressive');
  assert.equal(merged.mode, 'auto');
  assert.deepEqual(merged.sites, {});
});

test('עקיפה לפי אתר גוברת על הגלובלי, והשאר נורש', () => {
  const settings = Settings.merge({
    mode: 'auto',
    sensitivity: 'balanced',
    sites: { 'claude.ai': { mode: 'force-rtl' } },
  });
  const claude = Settings.effective(settings, 'claude.ai');
  const chatgpt = Settings.effective(settings, 'chatgpt.com');
  assert.equal(claude.mode, 'force-rtl');
  assert.equal(claude.sensitivity, 'balanced', 'הגדרה שלא נעקפה נורשת מהגלובלי');
  assert.equal(chatgpt.mode, 'auto');
});

test('כיבוי ראשי גובר על עקיפה לאתר', () => {
  const settings = Settings.merge({ enabled: false, sites: { 'claude.ai': { mode: 'force-rtl' } } });
  assert.equal(Settings.effective(settings, 'claude.ai').mode, 'off');
});

test('configFor מזהה אתרים מוכרים, כולל תת-דומיין ו-www', () => {
  assert.equal(Sites.configFor('chatgpt.com').known, true);
  assert.equal(Sites.configFor('www.perplexity.ai').known, true);
  assert.equal(Sites.configFor('example.com').known, false);
  assert.equal(Sites.normalizeHost('WWW.Claude.AI'), 'claude.ai');
});

test('לאתר לא מוכר עדיין יש הגדרה גנרית שמישה', () => {
  const cfg = Sites.configFor('example.com');
  assert.match(cfg.inputSelector, /textarea/);
  assert.match(cfg.skipSelector, /pre/);
});
