/** ChatRTL — לוגיקת עמוד ההגדרות, כולל תצוגה מקדימה חיה. */
(function () {
  'use strict';

  const Direction = globalThis.ChatRTLDirection;
  const Settings = globalThis.ChatRTLSettings;
  const BOOLS = ['enabled', 'fixInputs', 'perLineInput', 'isolateInline', 'fixLists', 'keepCodeLtr'];
  const SELECTS = ['mode', 'sensitivity'];
  const MODE_LABEL = { auto: 'אוטומטי', 'force-rtl': 'תמיד RTL', off: 'כבוי' };
  const $ = (id) => document.getElementById(id);

  let settings = null;
  let savedTimer = 0;

  function renderForm() {
    for (const key of BOOLS) $(key).checked = Boolean(settings[key]);
    for (const key of SELECTS) $(key).value = settings[key];
  }

  function renderPreview() {
    const html = document.documentElement;
    html.classList.toggle('chatrtl-isolate', settings.isolateInline);
    html.classList.toggle('chatrtl-lists', settings.fixLists);
    html.classList.toggle('chatrtl-code-ltr', settings.keepCodeLtr);

    const off = !settings.enabled || settings.mode === 'off';
    for (const el of $('preview').querySelectorAll('p, li, ul, blockquote, pre')) {
      if (off) {
        el.removeAttribute('data-chatrtl');
        if (el.tagName !== 'PRE') el.removeAttribute('dir');
        continue;
      }
      if (el.tagName === 'PRE') {
        el.setAttribute('data-chatrtl', 'code');
        el.setAttribute('dir', 'ltr');
        continue;
      }
      const dir = settings.mode === 'force-rtl'
        ? 'rtl'
        : Direction.detect(el.textContent, { sensitivity: settings.sensitivity }).dir;
      el.setAttribute('data-chatrtl', dir);
      el.setAttribute('dir', dir);
    }
  }

  function renderSites() {
    const box = $('sites');
    const hosts = Object.keys(settings.sites || {}).sort();
    box.innerHTML = '';
    box.hidden = hosts.length === 0;
    $('sites-empty').hidden = hosts.length > 0;
    for (const host of hosts) {
      const override = settings.sites[host];
      const row = document.createElement('div');
      row.className = 'site-row';
      const detail = Object.entries(override)
        .map(([k, v]) => (k === 'mode' ? MODE_LABEL[v] || v : k + ': ' + v))
        .join(' · ');
      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'host';
      name.textContent = host;
      const sub = document.createElement('div');
      sub.className = 'detail';
      sub.textContent = detail;
      info.append(name, sub);
      const btn = document.createElement('button');
      btn.className = 'btn ghost';
      btn.textContent = 'הסר';
      btn.addEventListener('click', async () => {
        delete settings.sites[host];
        await chrome.storage.sync.set({ sites: settings.sites });
        renderSites();
        flash('נשמר');
      });
      row.append(info, btn);
      box.append(row);
    }
  }

  function flash(text) {
    $('saved').textContent = text;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1600);
  }

  async function update(patch) {
    settings = await Settings.save(patch);
    renderPreview();
    flash('נשמר');
  }

  async function init() {
    settings = await Settings.load();
    renderForm();
    renderPreview();
    renderSites();
  }

  for (const key of BOOLS) $(key).addEventListener('change', (e) => update({ [key]: e.target.checked }));
  for (const key of SELECTS) $(key).addEventListener('change', (e) => update({ [key]: e.target.value }));

  $('reset').addEventListener('click', async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.sync.set(Settings.DEFAULTS);
    await init();
    flash('אופס לברירות המחדל');
  });

  init();
})();
