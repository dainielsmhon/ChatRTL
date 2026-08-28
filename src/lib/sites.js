/**
 * ChatRTL — הגדרות לפי אתר.
 *
 * המנוע גנרי בכוונה: הוא סורק אלמנטים של טקסט לפי שם תג, ולא לפי מחלקות CSS
 * של האתר. מחלקות באתרי הצ'אט משתנות כמעט בכל דיפלוי, וסלקטורים כאלה נשברים
 * בשקט. ההגדרה כאן מוסיפה רק את מה שבאמת ייחודי לאתר: איפה תיבת הקלט, ומה
 * אסור לגעת בו.
 */
(function (root, factory) {
  const api = factory();
  root.ChatRTLSites = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GENERIC = {
    // מקום שבו המשתמש מקליד. `role=textbox` תופס contenteditable מודרני.
    inputSelector: 'textarea, [contenteditable="true"], [role="textbox"]',
    // אזורים שלא נוגעים בהם: ניווט, קוד, נוסחאות, ווידג'טים.
    skipSelector: 'pre, code, kbd, samp, var, math, .katex, .katex-display, ' +
      '[data-chatrtl-skip], [translate="no"], nav, header, script, style, svg',
    // אם קיים — הסריקה מוגבלת לאזור השיחה במקום לכל העמוד.
    rootSelector: null,
  };

  /** hostname (או סיומת שלו) -> חריגות מ-GENERIC. */
  const SITES = {
    'chatgpt.com': { rootSelector: 'main' },
    'chat.openai.com': { rootSelector: 'main' },
    'claude.ai': { rootSelector: 'main' },
    'gemini.google.com': { rootSelector: 'chat-window, main' },
    'aistudio.google.com': { rootSelector: 'ms-chat-session, main' },
    'notebooklm.google.com': {},
    'copilot.microsoft.com': { rootSelector: 'main' },
    'www.perplexity.ai': { rootSelector: 'main' },
    'perplexity.ai': { rootSelector: 'main' },
    'chat.deepseek.com': {},
    'grok.com': { rootSelector: 'main' },
    'chat.mistral.ai': { rootSelector: 'main' },
    'chat.qwen.ai': {},
    'poe.com': {},
    'huggingface.co': { rootSelector: 'main' },
    'openrouter.ai': { rootSelector: 'main' },
    'lmarena.ai': {},
    'you.com': { rootSelector: 'main' },
  };

  /** רשימת ה-hosts שהתוסף פעיל בהם כברירת מחדל (תואם ל-manifest). */
  const DEFAULT_HOSTS = Object.keys(SITES);

  function normalizeHost(host) {
    return String(host || '').toLowerCase().replace(/^www\./, '');
  }

  /** ההגדרה האפקטיבית לאתר, כולל נפילה חזרה לגנרי. */
  function configFor(hostname) {
    const host = String(hostname || '').toLowerCase();
    const bare = normalizeHost(host);
    const match = SITES[host] || SITES[bare]
      || Object.keys(SITES).find((k) => bare === k || bare.endsWith('.' + k));
    const extra = typeof match === 'string' ? SITES[match] : (match || {});
    return Object.assign({ host: bare, known: Boolean(match) }, GENERIC, extra);
  }

  function isKnownHost(hostname) {
    return configFor(hostname).known;
  }

  return { GENERIC, SITES, DEFAULT_HOSTS, configFor, isKnownHost, normalizeHost };
});
