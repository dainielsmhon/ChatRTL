/**
 * ChatRTL — הגדרות משתמש (chrome.storage.sync).
 *
 * המבנה: ברירות מחדל גלובליות + מפת עקיפות לפי host. אתר שלא הוגדר במפורש
 * יורש את הגלובלי, כדי ששינוי הגדרה אחת לא יחייב לעבור אתר-אתר.
 */
(function (root, factory) {
  const api = factory();
  root.ChatRTLSettings = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULTS = {
    enabled: true,               // מתג ראשי
    mode: 'auto',                // auto | force-rtl | off
    sensitivity: 'balanced',     // conservative | balanced | aggressive
    fixInputs: true,             // כיוון אוטומטי בתיבת ההקלדה
    perLineInput: true,          // כל שורה בתיבת ההקלדה בכיוון שלה
    isolateInline: true,         // בידוד bidi לקוד/קישורים בתוך טקסט עברי
    fixLists: true,              // תבליטים והזחה בצד ימין ברשימות עבריות
    keepCodeLtr: true,           // בלוקי קוד תמיד משמאל לימין
    sites: {},                   // host -> { mode?, sensitivity?, ... }
  };

  const SITE_KEYS = ['mode', 'sensitivity', 'fixInputs', 'perLineInput',
    'isolateInline', 'fixLists', 'keepCodeLtr'];

  function merge(stored) {
    return Object.assign({}, DEFAULTS, stored || {},
      { sites: Object.assign({}, (stored && stored.sites) || {}) });
  }

  /** ההגדרות האפקטיביות לאתר מסוים (גלובלי + עקיפה מקומית). */
  function effective(settings, host) {
    const s = merge(settings);
    const override = s.sites[String(host || '').toLowerCase()] || {};
    const out = Object.assign({}, s, override);
    if (!s.enabled) out.mode = 'off';
    delete out.sites;
    out.host = host;
    return out;
  }

  async function load() {
    if (typeof chrome === 'undefined' || !chrome.storage) return merge(null);
    const stored = await chrome.storage.sync.get(null);
    return merge(stored);
  }

  async function save(patch) {
    const next = Object.assign({}, await load(), patch);
    await chrome.storage.sync.set(next);
    return next;
  }

  /** כתיבת עקיפה לאתר; ערך null מוחק את המפתח וחוזר לירושה מהגלובלי. */
  async function saveSite(host, patch) {
    const s = await load();
    const key = String(host || '').toLowerCase();
    const site = Object.assign({}, s.sites[key]);
    for (const [k, v] of Object.entries(patch)) {
      if (!SITE_KEYS.includes(k)) continue;
      if (v === null) delete site[k]; else site[k] = v;
    }
    if (Object.keys(site).length) s.sites[key] = site; else delete s.sites[key];
    await chrome.storage.sync.set({ sites: s.sites });
    return s;
  }

  return { DEFAULTS, SITE_KEYS, merge, effective, load, save, saveSite };
});
