/**
 * ChatRTL — זיהוי כיווניות טקסט.
 *
 * הבעיה עם `dir="auto"` של הדפדפן: הוא מחליט לפי התו החזק הראשון בלבד, ולכן
 * פסקה עברית שמתחילה במילה לועזית ("Chrome extension שעושה RTL ממש טוב")
 * מיושרת שמאלה. כאן נספרים כל התווים החזקים, אחרי שמנקים מהטקסט רעש שאינו
 * מעיד על שפת הפסקה — קוד, כתובות URL, וסימני markdown.
 *
 * הקובץ נטען גם כ-content script (חושף globalThis.ChatRTLDirection) וגם
 * כמודול Node בבדיקות.
 */
(function (root, factory) {
  const api = factory();
  root.ChatRTLDirection = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // תווים חזקים מימין-לשמאל. ספרות ערביות-הודיות (0660-0669, 06F0-06F9)
  // מוחרגות במכוון: הן AN ולא R, ומספר בפסקה אנגלית אינו הופך אותה לעברית.
  const RTL_STRONG = /[֐-׿؀-ٟ٪-ۯۺ-޿߀-࢟ࢠ-ࣿיִ-ﭏﭐ-﷿ﹰ-﻿]/;

  // תווים חזקים משמאל-לימין: לטינית, יוונית, קירילית, ואסיה המזרחית.
  const LTR_STRONG = /[A-Za-zªµºÀ-ʸͰ-։Ḁ-῿Ⱡ-Ɀ぀-ヿ㐀-䶿一-鿿꜠-ꟿ가-힯]/;

  // מקטעים שאינם מעידים על שפת הפסקה ולכן מנוכים לפני הספירה.
  const NOISE = [
    /```[\s\S]*?```/g,        // בלוק קוד מגודר
    /~~~[\s\S]*?~~~/g,
    /`[^`\n]*`/g,             // קוד בשורה
    /\$\$[\s\S]*?\$\$/g,      // מתמטיקה
    /\\\([\s\S]*?\\\)/g,
    /<[^<>\n]{1,200}>/g,      // תגיות HTML
    /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi,           // URL
    /\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/gi,      // דוא"ל
    /\b(?:[A-Za-z]:)?[\\/][\w.\\/-]{3,}/g,     // נתיבי קבצים
    /^\s{0,3}(?:#{1,6}|[-*+]|\d{1,3}[.)])\s+/gm, // סימוני כותרת/רשימה
  ];

  const DEFAULT_THRESHOLDS = {
    conservative: 0.5,   // רק טקסט שרובו עברית/ערבית יהפוך ל-RTL
    balanced: 0.3,       // ברירת המחדל: פסקה עברית עם מונחים לועזיים = RTL
    aggressive: 0.15,    // גם עברית מועטה מספיקה
  };

  // מתחת לכמות הזו של תווים חזקים ההחלטה נחשבת לא-יציבה (טקסט שעדיין נכתב
  // או "מוזרם" מהמודל), ואז עדיף להישאר עם הכיוון הקודם ולא לקפוץ.
  const MIN_CONFIDENT_CHARS = 12;

  // מרווח ביטחון להיפוך החלטה קיימת — מונע ריצוד בזמן streaming.
  const FLIP_MARGIN = 0.08;

  function stripNoise(text) {
    let out = String(text == null ? '' : text);
    for (const re of NOISE) out = out.replace(re, ' ');
    return out;
  }

  /** ספירת תווים חזקים לכל כיוון, אחרי ניקוי הרעש. */
  function measure(text) {
    const clean = stripNoise(text);
    let rtl = 0;
    let ltr = 0;
    let first = null;
    for (const ch of clean) {
      if (RTL_STRONG.test(ch)) {
        rtl++;
        if (!first) first = 'rtl';
      } else if (LTR_STRONG.test(ch)) {
        ltr++;
        if (!first) first = 'ltr';
      }
    }
    const strong = rtl + ltr;
    return { rtl, ltr, strong, ratio: strong ? rtl / strong : 0, first };
  }

  /**
   * הכרעת כיוון.
   * @param {string} text
   * @param {{sensitivity?:string, threshold?:number, previous?:string|null,
   *          fallback?:string, minConfidentChars?:number}} [opts]
   * @returns {{dir:'rtl'|'ltr', confident:boolean, ratio:number, strong:number}}
   */
  function detect(text, opts) {
    const o = opts || {};
    const base = typeof o.threshold === 'number'
      ? o.threshold
      : (DEFAULT_THRESHOLDS[o.sensitivity] != null
        ? DEFAULT_THRESHOLDS[o.sensitivity]
        : DEFAULT_THRESHOLDS.balanced);
    const m = measure(text);
    const minChars = o.minConfidentChars == null ? MIN_CONFIDENT_CHARS : o.minConfidentChars;
    const fallback = o.fallback === 'rtl' ? 'rtl' : 'ltr';

    if (m.strong === 0) {
      // אין תוכן לשוני (מספרים, אימוג'י, סימני פיסוק) — לא מכריעים.
      return { dir: o.previous || fallback, confident: false, ratio: 0, strong: 0 };
    }

    // פסקה שנפתחת בעברית היא כמעט תמיד עברית, גם אם רוב התווים לועזיים
    // (למשל שורת קוד ארוכה שצוטטה בתוך משפט עברי).
    const threshold = m.first === 'rtl' ? base * 0.5 : base;

    let dir = m.ratio >= threshold ? 'rtl' : 'ltr';

    // היסטרזיס: כדי להפוך החלטה קודמת נדרש לחצות את הסף במרווח ברור.
    if (o.previous === 'rtl' && dir === 'ltr' && m.ratio >= threshold - FLIP_MARGIN) dir = 'rtl';
    else if (o.previous === 'ltr' && dir === 'rtl' && m.ratio < threshold + FLIP_MARGIN) dir = 'ltr';

    // א-סימטריה מכוונת: טקסט שכולו עברית/ערבית מכריע גם אם הוא קצר ("תודה!"),
    // אבל טקסט קצר שכולו לועזי אינו מכריע — זו בדיוק הצורה של תחילת הזרמה
    // ("The…") לפני שהמילה העברית הראשונה הגיעה.
    const confident = m.strong >= minChars || m.ratio === 1;
    if (!confident && o.previous) return { dir: o.previous, confident: false, ratio: m.ratio, strong: m.strong };

    return { dir, confident, ratio: m.ratio, strong: m.strong };
  }

  /** האם הטקסט מכיל בכלל תו RTL — בדיקה זולה למסלול המהיר. */
  function hasRtl(text) {
    return RTL_STRONG.test(String(text == null ? '' : text));
  }

  return {
    detect,
    measure,
    stripNoise,
    hasRtl,
    RTL_STRONG,
    LTR_STRONG,
    THRESHOLDS: DEFAULT_THRESHOLDS,
    MIN_CONFIDENT_CHARS,
    FLIP_MARGIN,
  };
});
