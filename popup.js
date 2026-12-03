import { initializeLocalization, plural, t } from './localization.js';

await initializeLocalization();

/**
 * popup.js — Extension popup UI
 *
 * Opens a persistent port connection to the background service worker,
 * sends the active tab ID, then streams progress updates into the UI.
 */

const saveBtn          = document.getElementById('saveBtn');
const openBtn          = document.getElementById('openBtn');
const downloadsBtn     = document.getElementById('downloadsBtn');
const featureRequestBtn= document.getElementById('featureRequestBtn');
const settingsBtn      = document.getElementById('settingsBtn');
const progressWrap     = document.getElementById('progressWrap');
const progressFill     = document.getElementById('progressFill');
const statusText       = document.getElementById('statusText');
const resultCard       = document.getElementById('resultCard');
const resultFname      = document.getElementById('resultFilename');
const resultMeta       = document.getElementById('resultMeta');
const errorCard        = document.getElementById('errorCard');
const saveAllBtn       = document.getElementById('saveAllBtn');
const saveLeftBtn      = document.getElementById('saveLeftBtn');
const saveRightBtn     = document.getElementById('saveRightBtn');
const saveLeftIndividualBtn = document.getElementById('saveLeftIndividualBtn');
const saveRightIndividualBtn = document.getElementById('saveRightIndividualBtn');
const allTabsProgress  = document.getElementById('allTabsProgress');
const allTabsFill      = document.getElementById('allTabsFill');
const allTabsStatus    = document.getElementById('allTabsStatus');
const allTabsSummary   = document.getElementById('allTabsSummary');
const allTabsSummaryLbl= document.getElementById('allTabsSummaryLabel');

settingsBtn.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') }));

saveBtn.addEventListener('click', startArchive);
saveAllBtn.addEventListener('click', () => startArchiveAllTabs('all'));
saveLeftBtn.addEventListener('click',  () => startArchiveAllTabs('left'));
saveRightBtn.addEventListener('click', () => startArchiveAllTabs('right'));
saveLeftIndividualBtn.addEventListener('click', () => startArchiveAllTabs('left', 'individual'));
saveRightIndividualBtn.addEventListener('click', () => startArchiveAllTabs('right', 'individual'));

// Open the viewer in a new tab and close the popup
openBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html') });
  window.close();
});

downloadsBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('downloads.html') });
  window.close();
});

featureRequestBtn.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const params = new URLSearchParams();
  if (/^https?:/i.test(tab?.url || '')) params.set('sourceUrl', tab.url);
  chrome.tabs.create({ url: chrome.runtime.getURL(`feature-request.html?${params}`) });
  window.close();
});

async function startArchive() {
  // Reset UI
  saveBtn.disabled = true;
  resultCard.style.display  = 'none';
  errorCard.style.display   = 'none';
  progressWrap.style.display = 'block';
  setProgress(0, t('connecting'));

  let tabId;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error(t('noActiveTab'));

    const url = tab.url || '';
    if (url.startsWith('chrome://') || url.startsWith('chrome-extension://') ||
        url.startsWith('about:') || url.startsWith('edge://')) {
      throw new Error(t('cannotArchiveInternal'));
    }

    tabId = tab.id;
  } catch (err) {
    showError(err.message);
    return;
  }

  // Connect to background service worker
  const port = chrome.runtime.connect({ name: 'archiver' });

  port.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'status':
        setProgress(msg.progress, msg.text);
        break;

      case 'done':
        setProgress(100, t('done'));
        resultFname.textContent = msg.filename;
        resultMeta.textContent  = `${plural('resourceCountOne', 'resourceCountMany', msg.resourceCount)} · ${msg.kb} KB`;
        resultCard.style.display = 'block';
        saveBtn.disabled = false;
        break;

      case 'error':
        showError(msg.message);
        break;
    }
  });

  port.onDisconnect.addListener(() => {
    // If port disconnects before 'done' (e.g. service worker restart), show an error
    if (saveBtn.disabled && resultCard.style.display === 'none' && errorCard.style.display === 'none') {
      showError(t('workerDisconnected'));
    }
  });

  // Kick off the archive
  port.postMessage({ action: 'start', tabId });
}

async function startArchiveAllTabs(direction = 'all', mode = 'bundle') {
  saveBtn.disabled       = true;
  saveAllBtn.disabled    = true;
  saveLeftBtn.disabled   = true;
  saveRightBtn.disabled  = true;
  saveLeftIndividualBtn.disabled = true;
  saveRightIndividualBtn.disabled = true;
  allTabsSummary.style.display  = 'none';
  allTabsProgress.style.display = 'block';
  allTabsFill.style.width = '0%';
  allTabsStatus.textContent = t('queryingTabs');

  const port = chrome.runtime.connect({ name: 'archiver-all' });

  port.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'all-status':
        allTabsFill.style.width = msg.progress + '%';
        allTabsStatus.textContent = msg.text;
        break;
      case 'all-done':
        allTabsFill.style.width = '100%';
        allTabsStatus.textContent = t('done');
        if (msg.isBundle) {
          allTabsSummaryLbl.textContent =
            t('bundleSummary', [msg.bundleFilename, String(msg.saved), String(msg.skipped), String(msg.totalKb)]);
        } else {
          allTabsSummaryLbl.textContent =
            t('saveSummary', [String(msg.saved), String(msg.skipped), String(msg.totalKb)]);
        }
        allTabsSummary.style.display = 'block';
        saveBtn.disabled       = false;
        saveAllBtn.disabled    = false;
        saveLeftBtn.disabled   = false;
        saveRightBtn.disabled  = false;
        saveLeftIndividualBtn.disabled = false;
        saveRightIndividualBtn.disabled = false;
        break;
      case 'all-error':
        allTabsStatus.textContent = '⚠ ' + msg.message;
        saveBtn.disabled       = false;
        saveAllBtn.disabled    = false;
        saveLeftBtn.disabled   = false;
        saveRightBtn.disabled  = false;
        saveLeftIndividualBtn.disabled = false;
        saveRightIndividualBtn.disabled = false;
        break;
    }
  });

  port.onDisconnect.addListener(() => {
    if (saveAllBtn.disabled) {
      allTabsStatus.textContent = '⚠ ' + t('workerDisconnectedShort');
      saveBtn.disabled       = false;
      saveAllBtn.disabled    = false;
      saveLeftBtn.disabled   = false;
      saveRightBtn.disabled  = false;
      saveLeftIndividualBtn.disabled = false;
      saveRightIndividualBtn.disabled = false;
    }
  });

  port.postMessage({ action: 'start-all', direction, mode });
}

function setProgress(pct, text) {
  progressFill.style.width = pct + '%';
  statusText.textContent   = text;
}

function showError(message) {
  progressWrap.style.display = 'none';
  errorCard.style.display    = 'block';
  errorCard.textContent      = '⚠ ' + message;
  saveBtn.disabled = false;
}
