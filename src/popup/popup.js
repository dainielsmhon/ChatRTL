/** ChatRTL — לוגיקת החלונית. */
(function () {
  'use strict';

  const Sites = globalThis.ChatRTLSites;
  const Settings = globalThis.ChatRTLSettings;
  const TOGGLES = ['fixInputs', 'perLineInput', 'isolateInline', 'fixLists', 'keepCodeLtr'];
  const $ = (id) => document.getElementById(id);

  let tab = null;
  let host = '';
  let settings = null;

  const opts = () => Settings.effective(settings, host);

  async function activeTab() {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    return t || null;
  }

  /** האם התוסף רשאי לרוץ כאן: אתר מוכר, או אתר שהמשתמש הפעיל ידנית. */
  async function hasAccess() {
    if (Sites.configFor(host).known) return true;
    return chrome.permissions.contains({ origins: ['*://' + host + '/*'] }).catch(() => false);
  }

  function statusText(state, allowed) {
    const o = opts();
    if (!host) return 'אין אתר פעיל';
    if (!allowed) return 'לא מופעל באתר הזה';
    if (o.mode === 'off') return 'כבוי באתר זה';
    // האתר מוגדר, אבל ה-content script לא ענה: העמוד נטען לפני ההפעלה.
    if (!state) return 'מופעל — יש לרענן את העמוד';
    return o.mode === 'force-rtl' ? 'פעיל — תמיד RTL' : 'פעיל — זיהוי אוטומטי';
  }

  function render(state) {
    const o = opts();
    const on = o.mode !== 'off';
    $('dot').classList.toggle('on', on && Boolean(state));
    $('status-text').textContent = statusText(state, !$('controls').hidden);
    $('host').textContent = host;
    for (const btn of document.querySelectorAll('#mode button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === o.mode));
    }
    for (const key of TOGGLES) $(key).checked = Boolean(o[key]);
    $('sensitivity').value = o.sensitivity;
    $('toggles').style.opacity = on ? '1' : '0.5';
    $('counter').textContent = state && state.marked
      ? state.marked + ' בלוקים כווננו בעמוד'
      : 'קיצור: Alt+Shift+R';
  }

  async function setSite(patch) {
    settings = await Settings.saveSite(host, patch);
    render(await pageState());
  }

  /** שואל את ה-content script מה מצבו; מחזיר null אם אינו טעון בעמוד. */
  async function pageState() {
    if (!tab) return null;
    try {
      return await chrome.tabs.sendMessage(tab.id, { type: 'chatrtl:state' });
    } catch {
      return null;
    }
  }

  async function init() {
    tab = await activeTab();
    host = tab && tab.url ? Sites.normalizeHost(new URL(tab.url).hostname) : '';
    settings = await Settings.load();

    const allowed = host ? await hasAccess() : false;
    $('unknown-site').hidden = allowed || !host;
    $('controls').hidden = !allowed;
    $('unknown-host').textContent = host;
    // אתר שנוסף ידנית אפשר גם להסיר; אתרי ברירת המחדל אינם ניתנים להסרה.
    $('remove-site').hidden = !allowed || Sites.configFor(host).known;

    render(await pageState());
  }

  document.getElementById('mode').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (btn) setSite({ mode: btn.dataset.mode });
  });

  for (const key of TOGGLES) {
    document.getElementById(key).addEventListener('change', (e) => setSite({ [key]: e.target.checked }));
  }

  document.getElementById('sensitivity').addEventListener('change', (e) => setSite({ sensitivity: e.target.value }));

  document.getElementById('enable-site').addEventListener('click', async () => {
    const granted = await chrome.permissions.request({ origins: ['*://' + host + '/*'] });
    if (!granted) return;
    await chrome.runtime.sendMessage({ type: 'chatrtl:enableHost', host, tabId: tab.id });
    await init();
  });

  document.getElementById('remove-site').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'chatrtl:disableHost', host });
    await chrome.permissions.remove({ origins: ['*://' + host + '/*'] });
    await Settings.saveSite(host, { mode: null });
    await init();
  });

  document.getElementById('open-options').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  init();
})();
