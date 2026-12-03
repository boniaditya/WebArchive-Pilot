import { basename, exportPersistentLibraryBackup, importPersistentLibraryBackup, isFileSchemeAccessAllowed, loadLibraryBackupHistory } from './archive-utils.js';
import { initializeLocalization, t } from './localization.js';
import { getSettings, resetSettings, saveSettings, SUPPORTED_LANGUAGES } from './settings-store.js';

await initializeLocalization();

const form = document.getElementById('settingsForm');
const uiLanguage = document.getElementById('uiLanguage');
const automaticFullTextSearch = document.getElementById('automaticFullTextSearch');
const automaticBackups = document.getElementById('automaticBackups');
const showRatingPrompt = document.getElementById('showRatingPrompt');
const askWhereToSave = document.getElementById('askWhereToSave');
const defaultBulkFormat = document.getElementById('defaultBulkFormat');
const saveStatus = document.getElementById('saveStatus');
const restoreInput = document.getElementById('restoreInput');

for (const language of SUPPORTED_LANGUAGES) uiLanguage.add(new Option(language.label, language.value));
applySettings(await getSettings());
document.getElementById('version').textContent = chrome.runtime.getManifest().version;
await refreshSystemStatus();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const previousLanguage = (await getSettings()).uiLanguage;
  const next = await saveSettings(readForm());
  await notifySettingsChanged();
  if (previousLanguage !== next.uiLanguage) {
    location.reload();
    return;
  }
  saveStatus.textContent = t('settingsSaved');
});

document.getElementById('resetSettings').addEventListener('click', async () => {
  if (!confirm(t('restoreDefaultsConfirm'))) return;
  applySettings(await resetSettings());
  await notifySettingsChanged();
  location.reload();
});
document.getElementById('resetLayout').addEventListener('click', () => {
  for (const key of ['webarchive-pilot.archive-history.folder-sidebar-collapsed','webarchive-pilot.archive-history.preview-width','webarchive-pilot.viewer.sidebar-collapsed']) localStorage.removeItem(key);
  saveStatus.textContent = t('layoutReset');
});
document.getElementById('openExtensionDetails').addEventListener('click', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
document.getElementById('openPrivacy').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('privacy-policy.html') }));
document.getElementById('viewArchives').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('downloads.html') }));
document.getElementById('backupLibrary').addEventListener('click', async () => {
  saveStatus.textContent = t('backingUp');
  try { await exportPersistentLibraryBackup({ saveAs: true, source: 'manual' }); saveStatus.textContent = t('backupSaved'); await refreshBackupHistory(); }
  catch (error) { saveStatus.textContent = `${t('backupFailed')} ${error.message}`; }
});
document.getElementById('restoreLibrary').addEventListener('click', () => restoreInput.click());
restoreInput.addEventListener('change', async () => {
  const file = restoreInput.files?.[0];
  if (!file) return;
  saveStatus.textContent = t('restoring');
  try { await importPersistentLibraryBackup(file); saveStatus.textContent = t('backupRestored'); }
  catch (error) { saveStatus.textContent = `${t('restoreFailed')} ${error.message}`; }
  finally { restoreInput.value = ''; await refreshSystemStatus(); }
});

function readForm() {
  return {
    uiLanguage: uiLanguage.value,
    automaticFullTextSearch: automaticFullTextSearch.checked,
    automaticBackups: automaticBackups.checked,
    showRatingPrompt: showRatingPrompt.checked,
    askWhereToSave: askWhereToSave.checked,
    defaultBulkFormat: defaultBulkFormat.value,
  };
}

function applySettings(settings) {
  uiLanguage.value = settings.uiLanguage;
  automaticFullTextSearch.checked = settings.automaticFullTextSearch;
  automaticBackups.checked = settings.automaticBackups;
  showRatingPrompt.checked = settings.showRatingPrompt;
  askWhereToSave.checked = settings.askWhereToSave;
  defaultBulkFormat.value = settings.defaultBulkFormat;
}

async function refreshSystemStatus() {
  const allowed = await isFileSchemeAccessAllowed();
  const badge = document.getElementById('fileAccessStatus');
  badge.textContent = allowed ? t('enabled') : t('notEnabled');
  badge.classList.toggle('warn', !allowed);
  const bytes = await chrome.storage.local.getBytesInUse(null);
  document.getElementById('storageUsage').textContent = formatBytes(bytes);
  await refreshBackupHistory();
}

async function refreshBackupHistory() {
  const history = await loadLibraryBackupHistory();
  const list = document.getElementById('backupHistory');
  const empty = document.getElementById('backupHistoryEmpty');
  list.replaceChildren(...history.map((entry) => {
    const row = document.createElement('li');
    const details = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = basename(entry.filename || '') || t('libraryBackup');
    const meta = document.createElement('span');
    meta.textContent = `${formatBackupDate(entry.createdAt)} · ${entry.source === 'automatic' ? t('automaticBackup') : t('manualBackup')} · ${Number(entry.archiveCount || 0)} ${t('archives')}`;
    details.append(name, meta);
    const badge = document.createElement('span');
    badge.className = 'backup-status';
    badge.textContent = t('backupCompleted');
    row.append(details, badge);
    return row;
  }));
  empty.hidden = history.length > 0;
  list.hidden = history.length === 0;
}

function formatBackupDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return t('dateUnavailable');
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

async function notifySettingsChanged() {
  try { await chrome.runtime.sendMessage({ type: 'settings-updated' }); } catch (_) { /* service worker may be restarting */ }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
