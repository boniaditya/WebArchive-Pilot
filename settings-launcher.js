import { initializeLocalization, t } from './localization.js';

await initializeLocalization(null);
const style = document.createElement('style');
style.textContent = '.webarchive-settings-launcher{position:fixed;z-index:2147483647;right:16px;top:16px;width:42px;height:42px;display:grid;place-items:center;border:1px solid #b8c9e5;border-radius:12px;background:#fff;color:#24527f;font:20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(16,24,40,.12)}.webarchive-settings-launcher:hover{background:#edf6ff;border-color:#6aaaf2;color:#075cbb}';
document.head.append(style);
const button = document.createElement('button');
button.type = 'button';
button.className = 'webarchive-settings-launcher';
button.textContent = '⚙';
button.title = t('settings');
button.setAttribute('aria-label', t('settings'));
button.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') }));
document.body.append(button);
