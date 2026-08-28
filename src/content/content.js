/**
 * ChatRTL — content script.
 *
 * שלושה דברים קורים כאן:
 *   1. סריקה של אלמנטי טקסט וקביעת `dir` לכל בלוק בנפרד (לא לכל ההודעה),
 *      כי הודעה אחת יכולה להכיל פסקה עברית, בלוק קוד, ופסקה אנגלית.
 *   2. מעקב אחרי שינויים ב-DOM, כולל טקסט שמוזרם מהמודל תוך כדי כתיבה.
 *   3. כיוון אוטומטי בתיבת ההקלדה בזמן שהמשתמש מקליד.
 *
 * הסקריפט לא נוגע בפריסת האתר עצמו (תפריטים, סרגלים) — רק בטקסט.
 */
(function () {
  'use strict';

  const Direction = globalThis.ChatRTLDirection;
  const Sites = globalThis.ChatRTLSites;
  const Settings = globalThis.ChatRTLSettings;
  if (!Direction || !Sites || !Settings) return;
  if (globalThis.__chatrtlLoaded) return;
  globalThis.__chatrtlLoaded = true;

  const MARK = 'data-chatrtl';
  const BLOCK_TAGS = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dt,dd,figcaption,summary,ul,ol,table,div';
  const CODEISH = 'pre,code,kbd,samp,var,math,.katex';
  const BLOCK_CHILD = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'TABLE', 'PRE', 'BLOCKQUOTE',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'FORM']);
  const MAX_TEXT = 20000;   // מעבר לזה זה כבר לא פסקה — כנראה מכל
  const MAX_BATCH = 1500;   // תקרת אלמנטים לסבב עיבוד אחד

  let meta = new WeakMap();     // element -> { dir, len }
  const roots = new Set();      // document + shadow roots שנצפים
  const observers = new Set();
  const pending = new Set();
  let config = Sites.configFor(location.hostname);
  let opts = null;
  let flushScheduled = false;
  let listenersBound = false;
  // הכיוון השולט בשיחה — משמש כניחוש זמני לטקסט קצר מדי מכדי להכריע עליו,
  // כדי שהודעה חדשה לא תתחיל שמאלה ותקפוץ ימינה אחרי המילה השנייה.
  const tally = { rtl: 0, ltr: 0 };

  const dominantDir = () => (tally.rtl > tally.ltr ? 'rtl' : 'ltr');
  const active = () => opts && opts.mode !== 'off';

  /* ---------- קריאת טקסט ---------- */

  /** טקסט האלמנט בלי צאצאי קוד/נוסחאות — הם לא מעידים על שפת הפסקה. */
  function textOf(el) {
    if (!el.querySelector(CODEISH)) return el.textContent || '';
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue;
      else if (node.nodeType === Node.ELEMENT_NODE && !node.matches(CODEISH)) out += textOf(node);
      if (out.length > MAX_TEXT) break;
    }
    return out;
  }

  /** אלמנט שהוא "בלוק טקסט": אין בו ילדים בלוקיים משלו. */
  function isLeafBlock(el) {
    for (const child of el.children) if (BLOCK_CHILD.has(child.tagName)) return false;
    return true;
  }

  function shouldProcess(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.isConnected) return false;
    if (el.closest(config.skipSelector)) return false;
    const tag = el.tagName;
    if (tag === 'UL' || tag === 'OL' || tag === 'TABLE') return true;   // מכל: לתבליטים/עמודות
    if (tag === 'DIV') {
      // div נלקח רק אם הוא עלה טקסטואלי; אחרת היינו קובעים כיוון למכל שלם
      // לפי ערבוב התוכן של כל הצאצאים שלו.
      if (!isLeafBlock(el)) return false;
      const len = (el.textContent || '').trim().length;
      return len > 0 && len < MAX_TEXT;
    }
    return true;
  }

  /* ---------- החלת כיוון ---------- */

  function applyTo(el) {
    if (!shouldProcess(el)) return;
    const text = textOf(el);
    const trimmed = text.trim();
    if (!trimmed) return;

    const prev = meta.get(el);
    if (prev && prev.len === trimmed.length) return;   // לא השתנה — לא נוגעים
    const orig = prev ? prev.orig : el.getAttribute('dir');

    let dir;
    let confident = true;
    if (opts.mode === 'force-rtl') {
      dir = 'rtl';
    } else {
      const res = Direction.detect(trimmed, {
        sensitivity: opts.sensitivity,
        previous: prev ? prev.dir : null,
        fallback: dominantDir(),
      });
      dir = res.dir;
      confident = res.confident;
    }

    if (!prev || prev.dir !== dir) {
      el.setAttribute(MARK, dir);
      el.setAttribute('dir', dir);
      if (confident) tally[dir]++;
    }
    meta.set(el, { dir, len: trimmed.length, orig });
  }

  /** בלוקי קוד נשארים משמאל-לימין גם בתוך הודעה עברית. */
  function protectCode(root) {
    if (!opts.keepCodeLtr) return;
    const nodes = root.querySelectorAll ? root.querySelectorAll('pre, .katex-display') : [];
    for (const el of nodes) {
      if (el.getAttribute(MARK) === 'code') continue;
      meta.set(el, { dir: 'ltr', len: -1, orig: el.getAttribute('dir') });
      el.setAttribute(MARK, 'code');
      el.setAttribute('dir', 'ltr');
    }
  }

  function processSubtree(node) {
    if (!node || !active()) return;
    if (node.nodeType === Node.ELEMENT_NODE) applyTo(node);
    const scope = node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE
      ? node : null;
    if (!scope || !scope.querySelectorAll) return;
    const list = scope.querySelectorAll(BLOCK_TAGS);
    const limit = Math.min(list.length, MAX_BATCH);
    for (let i = 0; i < limit; i++) applyTo(list[i]);
    protectCode(scope);
    for (const shadow of shadowRootsIn(scope)) observeRoot(shadow, true);
  }

  /** shadow roots פתוחים — Gemini ואחרים עוטפים חלקים מהשיחה ב-web components. */
  function* shadowRootsIn(scope) {
    if (!scope.querySelectorAll) return;
    const all = scope.querySelectorAll('*');
    const limit = Math.min(all.length, 4000);
    for (let i = 0; i < limit; i++) if (all[i].shadowRoot) yield all[i].shadowRoot;
  }

  function scanRoot(root) {
    processSubtree(root === document ? document.body : root);
  }

  function fullScan() {
    if (!active()) return;
    const scoped = config.rootSelector && document.querySelector(config.rootSelector);
    processSubtree(scoped || document.body);
    if (opts.fixInputs) document.querySelectorAll(config.inputSelector).forEach(applyToInput);
    for (const root of roots) if (root !== document) scanRoot(root);
  }

  /* ---------- תיבת ההקלדה ---------- */

  function applyToInput(el) {
    if (!el || !opts || !opts.fixInputs) return;
    const value = el.value != null ? el.value : (el.textContent || '');
    const prev = meta.get(el);
    const dir = opts.mode === 'force-rtl'
      ? 'rtl'
      : Direction.detect(value, {
        sensitivity: opts.sensitivity,
        previous: prev ? prev.dir : null,
        fallback: dominantDir(),
        minConfidentChars: 1,   // בהקלדה רוצים תגובה כבר מהאות הראשונה
      }).dir;
    el.classList.toggle('chatrtl-input-plaintext', Boolean(opts.perLineInput));
    if (prev && prev.dir === dir) return;
    const orig = prev ? prev.orig : el.getAttribute('dir');
    el.setAttribute(MARK, 'input-' + dir);
    el.setAttribute('dir', dir);
    meta.set(el, { dir, len: value.length, orig });
  }

  function onInputEvent(event) {
    const el = event.target;
    if (!el || !el.matches || !active() || !opts.fixInputs) return;
    if (el.matches(config.inputSelector)) applyToInput(el);
  }

  /* ---------- מעקב אחרי שינויים ---------- */

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    requestAnimationFrame(() => {
      flushScheduled = false;
      const batch = Array.from(pending);
      pending.clear();
      for (const node of batch) processSubtree(node);
    });
  }

  function onMutations(records) {
    if (!active()) return;
    for (const rec of records) {
      if (rec.type === 'characterData') {
        const el = rec.target.parentElement;
        if (el) pending.add(el.closest(BLOCK_TAGS) || el);
      } else {
        for (const node of rec.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) pending.add(node);
          else if (node.nodeType === Node.TEXT_NODE && node.parentElement) pending.add(node.parentElement);
        }
        if (rec.target && rec.target.nodeType === Node.ELEMENT_NODE) pending.add(rec.target);
      }
      if (pending.size > MAX_BATCH) break;
    }
    if (pending.size) scheduleFlush();
  }

  function observeRoot(root, scanNow) {
    if (!root || roots.has(root)) return;
    roots.add(root);
    const observer = new MutationObserver(onMutations);
    observer.observe(root === document ? document.documentElement : root,
      { subtree: true, childList: true, characterData: true });
    observers.add(observer);
    if (scanNow) scanRoot(root);
  }

  function bindListeners() {
    if (listenersBound) return;
    listenersBound = true;
    for (const type of ['input', 'focusin', 'compositionend', 'paste']) {
      document.addEventListener(type, onInputEvent, true);
    }
  }

  /* ---------- ניקוי והפעלה מחדש ---------- */

  function teardown() {
    for (const observer of observers) observer.disconnect();
    observers.clear();
    roots.clear();
    pending.clear();
    for (const el of document.querySelectorAll('[' + MARK + ']')) {
      const previous = meta.get(el);
      el.removeAttribute(MARK);
      el.classList.remove('chatrtl-input-plaintext');
      // מחזירים את ה-dir שהאתר עצמו הגדיר, אם היה כזה.
      if (previous && previous.orig != null) el.setAttribute('dir', previous.orig);
      else el.removeAttribute('dir');
    }
    // חובה לאפס גם את המטמון, ורק אחרי הלולאה שקוראת ממנו: בלעדיו כל אלמנט
    // ייראה בהפעלה הבאה "לא השתנה", והכיוון שנמחק מה-DOM לא יוחזר.
    meta = new WeakMap();
    tally.rtl = 0;
    tally.ltr = 0;
    document.documentElement.removeAttribute('data-chatrtl-active');
  }

  function markDocument() {
    const html = document.documentElement;
    html.setAttribute('data-chatrtl-active', opts.mode);
    html.classList.toggle('chatrtl-isolate', Boolean(opts.isolateInline));
    html.classList.toggle('chatrtl-lists', Boolean(opts.fixLists));
    html.classList.toggle('chatrtl-code-ltr', Boolean(opts.keepCodeLtr));
  }

  async function start() {
    const settings = await Settings.load();
    opts = Settings.effective(settings, Sites.normalizeHost(location.hostname));
    config = Sites.configFor(location.hostname);
    if (!active()) { teardown(); return; }
    markDocument();
    bindListeners();
    observeRoot(document, false);
    fullScan();
  }

  async function restart() {
    teardown();
    await start();
  }

  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area === 'sync') restart();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'chatrtl:rescan') { restart().then(() => sendResponse({ ok: true })); return true; }
    if (msg.type === 'chatrtl:state') {
      sendResponse({
        ok: true,
        host: Sites.normalizeHost(location.hostname),
        known: config.known,
        mode: opts ? opts.mode : 'off',
        marked: document.querySelectorAll('[' + MARK + ']').length,
        dominant: dominantDir(),
      });
      return true;
    }
    return undefined;
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
  // אתרי SPA מרנדרים את השיחה אחרי הטעינה; סריקה נוספת סוגרת את הפער.
  window.addEventListener('load', () => { if (active()) fullScan(); }, { once: true });
})();
