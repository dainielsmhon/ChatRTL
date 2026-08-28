/**
 * ChatRTL — service worker.
 *
 * אחראי על מה שה-content script לא יכול לעשות בעצמו: ערכי ברירת מחדל
 * בהתקנה, קיצור המקלדת, סימון על האייקון, והזרקה ידנית לאתר שהמשתמש אישר.
 *
 * נטען כסקריפט קלאסי (לא module) כדי שיוכל לעשות importScripts לאותם קבצי
 * ספרייה שמשמשים את ה-content script — כך אין שני עותקים של אותה לוגיקה.
 */
importScripts('../lib/sites.js', '../lib/settings.js');

const Sites = globalThis.ChatRTLSites;
const Settings = globalThis.ChatRTLSettings;

const CONTENT_FILES = {
  js: ['src/lib/direction.js', 'src/lib/sites.js', 'src/lib/settings.js', 'src/content/content.js'],
  css: ['src/content/content.css'],
};

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.sync.get(null);
  await chrome.storage.sync.set(Settings.merge(stored));
});

function hostOf(url) {
  try { return Sites.normalizeHost(new URL(url).hostname); } catch { return ''; }
}

/** מצב הלשונית -> טקסט וצבע על האייקון. */
async function refreshBadge(tabId, url) {
  const host = hostOf(url);
  const settings = Settings.merge(await chrome.storage.sync.get(null));
  const opts = Settings.effective(settings, host);
  const known = Boolean(host) && (Sites.configFor(host).known
    || Object.prototype.hasOwnProperty.call(settings.sites, host));
  const on = known && opts.mode !== 'off';
  await chrome.action.setBadgeText({ tabId, text: on ? (opts.mode === 'force-rtl' ? 'RTL' : 'א') : '' });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#4f46e5' });
}

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete' || info.url) refreshBadge(tabId, tab.url || '').catch(() => {});
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) refreshBadge(tabId, tab.url || '').catch(() => {});
});

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== 'sync') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) refreshBadge(tab.id, tab.url || '').catch(() => {});
});

/** הזרקה לאתר שאינו ברשימת ברירת המחדל, אחרי שהמשתמש נתן הרשאה. */
async function injectInto(tabId) {
  await chrome.scripting.insertCSS({ target: { tabId }, files: CONTENT_FILES.css });
  await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES.js });
}

/** רישום קבוע של האתר, כדי שההפעלה תשרוד רענון וסגירת דפדפן. */
async function registerHost(host) {
  const id = 'chatrtl-' + host;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] }).catch(() => []);
  if (existing.length) return;
  await chrome.scripting.registerContentScripts([{
    id,
    matches: ['*://' + host + '/*', '*://*.' + host + '/*'],
    js: CONTENT_FILES.js,
    css: CONTENT_FILES.css,
    runAt: 'document_start',
    persistAcrossSessions: true,
  }]);
}

async function unregisterHost(host) {
  await chrome.scripting.unregisterContentScripts({ ids: ['chatrtl-' + host] }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'chatrtl:inject' && msg.tabId) {
    injectInto(msg.tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg && msg.type === 'chatrtl:enableHost' && msg.host) {
    (async () => {
      await registerHost(msg.host);
      if (msg.tabId) await injectInto(msg.tabId).catch(() => {});
    })().then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg && msg.type === 'chatrtl:disableHost' && msg.host) {
    unregisterHost(msg.host).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'chatrtl:badge' && sender.tab) {
    refreshBadge(sender.tab.id, sender.tab.url || '').catch(() => {});
  }
  return undefined;
});

/** Alt+Shift+R — מעבר מהיר בין auto ל-off לאתר הנוכחי. */
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-site') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) return;
  const host = hostOf(tab.url);
  if (!host) return;
  const settings = Settings.merge(await chrome.storage.sync.get(null));
  const current = Settings.effective(settings, host).mode;
  const sites = Object.assign({}, settings.sites);
  sites[host] = Object.assign({}, sites[host], { mode: current === 'off' ? 'auto' : 'off' });
  await chrome.storage.sync.set({ sites });
  await refreshBadge(tab.id, tab.url);
});
