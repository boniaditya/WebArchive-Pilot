import { basename, formatBytes, isWebArchiveName, readDownloadedArchive } from './archive-utils.js';
import { exportWebArchive } from './archive-export.js';
import { initializeLocalization, plural, t } from './localization.js';
import { getSettings, saveSettings } from './settings-store.js';

await initializeLocalization();

const pageRoot = document.getElementById('pageRoot');
const downloadedList = document.getElementById('downloadedList');
const downloadedCount = document.getElementById('downloadedCount');
const localList = document.getElementById('localList');
const localCount = document.getElementById('localCount');
const localInput = document.getElementById('localInput');
const localDrop = document.getElementById('localDrop');
const formatSelect = document.getElementById('formatSelect');
const formatNote = document.getElementById('formatNote');
const selectionSummary = document.getElementById('selectionSummary');
const progress = document.getElementById('progress');
const status = document.getElementById('status');
const results = document.getElementById('results');
const startBtn = document.getElementById('startBtn');
const nextPdfBtn = document.getElementById('nextPdfBtn');
const stopBtn = document.getElementById('stopBtn');
const selectAllBtn = document.getElementById('selectAllBtn');
const clearBtn = document.getElementById('clearBtn');
const chooseLocalBtn = document.getElementById('chooseLocalBtn');
const refreshBtn = document.getElementById('refreshBtn');
const errorState = document.getElementById('errorState');

let downloadedArchives = [];
const selectedDownloadIds = new Set();
const localFiles = new Map();
let isRunning = false;
let stopRequested = false;
let pdfQueue = [];
let pdfIndex = 0;

for (const id of new URLSearchParams(location.search).get('downloadIds')?.split(',').filter(Boolean) || []) selectedDownloadIds.add(String(id));
formatSelect.value = (await getSettings()).defaultBulkFormat;

document.getElementById('backBtn').addEventListener('click', () => { location.href = chrome.runtime.getURL('downloads.html'); });
document.getElementById('settingsBtn').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') }));
refreshBtn.addEventListener('click', loadDownloadedArchives);
chooseLocalBtn.addEventListener('click', () => localInput.click());
localInput.addEventListener('change', () => {
  addLocalFiles(localInput.files);
  localInput.value = '';
});
for (const eventName of ['dragenter', 'dragover']) localDrop.addEventListener(eventName, (event) => {
  event.preventDefault();
  localDrop.classList.add('dragging');
});
for (const eventName of ['dragleave', 'drop']) localDrop.addEventListener(eventName, (event) => {
  event.preventDefault();
  localDrop.classList.remove('dragging');
});
localDrop.addEventListener('drop', (event) => addLocalFiles(event.dataTransfer?.files));
selectAllBtn.addEventListener('click', () => {
  for (const item of downloadedArchives) selectedDownloadIds.add(String(item.id));
  for (const entry of localFiles.values()) entry.selected = true;
  renderFiles();
});
clearBtn.addEventListener('click', () => {
  selectedDownloadIds.clear();
  for (const entry of localFiles.values()) entry.selected = false;
  renderFiles();
});
formatSelect.addEventListener('change', async () => {
  await saveSettings({ defaultBulkFormat: formatSelect.value });
  updateUi();
});
startBtn.addEventListener('click', startConversion);
nextPdfBtn.addEventListener('click', prepareNextPdf);
stopBtn.addEventListener('click', () => {
  stopRequested = true;
  stopBtn.disabled = true;
  if (pdfQueue.length && !isRunning) {
    pdfQueue = [];
    status.textContent = 'PDF queue stopped.';
    updateUi();
  } else {
    status.textContent = 'Stopping after the current file…';
  }
});

await loadDownloadedArchives();

async function loadDownloadedArchives() {
  refreshBtn.disabled = true;
  errorState.hidden = true;
  try {
    const items = await chrome.downloads.search({ state: 'complete', orderBy: ['-startTime'], limit: 500 });
    downloadedArchives = items.filter((item) => isWebArchiveName(item.filename || '') && item.exists !== false);
    const available = new Set(downloadedArchives.map((item) => String(item.id)));
    for (const id of selectedDownloadIds) if (!available.has(id)) selectedDownloadIds.delete(id);
    renderFiles();
  } catch (error) {
    errorState.hidden = false;
    errorState.textContent = `Could not load downloaded archives: ${error.message}`;
  } finally {
    refreshBtn.disabled = false;
  }
}

function addLocalFiles(files) {
  if (isRunning || pdfQueue.length) return;
  for (const file of files || []) {
    if (!isWebArchiveName(file.name)) continue;
    const existing = [...localFiles.entries()].find(([, entry]) => entry.file.name === file.name && entry.file.size === file.size);
    if (existing) existing[1].selected = true;
    else localFiles.set(crypto.randomUUID(), { file, selected: true });
  }
  renderFiles();
}

function renderFiles() {
  downloadedList.replaceChildren();
  downloadedCount.textContent = plural('downloadedArchiveCountOne', 'downloadedArchiveCountMany', downloadedArchives.length);
  if (!downloadedArchives.length) downloadedList.append(makeEmpty(t('noReadableDownloadedArchives')));
  for (const item of downloadedArchives) {
    downloadedList.append(makeFileRow({
      name: basename(item.filename),
      size: item.fileSize || item.bytesReceived || 0,
      checked: selectedDownloadIds.has(String(item.id)),
      onChange: (checked) => {
        if (checked) selectedDownloadIds.add(String(item.id));
        else selectedDownloadIds.delete(String(item.id));
        updateUi();
      },
    }));
  }

  localList.replaceChildren();
  if (!localFiles.size) localList.append(makeEmpty(t('chooseOneOrMoreFiles')));
  for (const entry of localFiles.values()) {
    localList.append(makeFileRow({
      name: entry.file.name,
      size: entry.file.size,
      checked: entry.selected,
      onChange: (checked) => { entry.selected = checked; updateUi(); },
    }));
  }
  localCount.textContent = localFiles.size
    ? plural('localFileCountOne', 'localFileCountMany', localFiles.size)
    : t('noLocalFiles');
  updateUi();
}

function makeFileRow({ name, size, checked, onChange }) {
  const label = document.createElement('label');
  label.className = 'file-row';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.disabled = isRunning || pdfQueue.length > 0;
  checkbox.addEventListener('change', () => onChange(checkbox.checked));
  const copy = document.createElement('span');
  const title = document.createElement('span');
  title.className = 'file-name';
  title.textContent = name;
  const meta = document.createElement('span');
  meta.className = 'file-meta';
  meta.textContent = formatBytes(size);
  copy.append(title, meta);
  label.append(checkbox, copy);
  return label;
}

function makeEmpty(message) {
  const element = document.createElement('p');
  element.className = 'file-empty';
  element.textContent = message;
  return element;
}

function getSelection() {
  const downloads = downloadedArchives
    .filter((item) => selectedDownloadIds.has(String(item.id)))
    .map((item) => ({ filename: basename(item.filename), read: () => readDownloadedArchive(item) }));
  const local = [...localFiles.values()]
    .filter((entry) => entry.selected)
    .map((entry) => ({ filename: entry.file.name, read: () => entry.file.arrayBuffer() }));
  return [...downloads, ...local];
}

function updateUi() {
  const count = getSelection().length;
  const pdfActive = pdfQueue.length > 0;
  pageRoot.setAttribute('aria-busy', String(isRunning));
  selectionSummary.textContent = plural('bulkFilesSelectedOne', 'bulkFilesSelectedMany', count);
  startBtn.disabled = isRunning || pdfActive || count === 0;
  startBtn.textContent = formatSelect.value === 'pdf'
    ? t('preparePdfsCount', [String(count)])
    : t('convertSelectedCount', [String(count)]);
  formatSelect.disabled = isRunning || pdfActive;
  selectAllBtn.disabled = isRunning || pdfActive;
  clearBtn.disabled = isRunning || pdfActive;
  chooseLocalBtn.disabled = isRunning || pdfActive;
  refreshBtn.disabled = isRunning || pdfActive;
  stopBtn.hidden = !isRunning && !pdfActive;
  stopBtn.disabled = stopRequested;
  nextPdfBtn.hidden = !pdfActive || isRunning;
  nextPdfBtn.textContent = `Prepare next PDF (${Math.min(pdfIndex + 1, pdfQueue.length)} of ${pdfQueue.length})`;
  formatNote.textContent = formatSelect.value === 'pdf' ? t('pdfQueueNote') : t('convertedFilesNote');
}

function recordResult(message, failed = false) {
  const row = document.createElement('li');
  if (failed) row.className = 'failure';
  row.textContent = message;
  results.append(row);
}

async function startConversion() {
  if (isRunning || pdfQueue.length) return;
  const queue = getSelection();
  if (!queue.length) return;
  results.replaceChildren();
  progress.hidden = false;
  progress.max = queue.length;
  progress.value = 0;
  stopRequested = false;
  if (formatSelect.value === 'pdf') {
    pdfQueue = queue;
    pdfIndex = 0;
    await prepareNextPdf();
    return;
  }

  const format = formatSelect.value;
  isRunning = true;
  renderFiles();
  let converted = 0;
  let failed = 0;
  try {
    for (let index = 0; index < queue.length && !stopRequested; index += 1) {
      const source = queue[index];
      status.textContent = `Converting ${index + 1} of ${queue.length}: ${source.filename}`;
      try {
        const result = await exportWebArchive({ buffer: await source.read(), filename: source.filename, format, saveAs: false, outputDirectory: 'WebArchive Pilot Converted' });
        await waitForDownload(result.downloadId);
        converted += 1;
        recordResult(`Saved ${result.filename}`);
      } catch (error) {
        failed += 1;
        recordResult(`${source.filename}: ${error.message}`, true);
      }
      progress.value = index + 1;
    }
  } finally {
    isRunning = false;
    status.textContent = `${converted} converted, ${failed} failed${stopRequested ? '; stopped early' : ''}.`;
    renderFiles();
  }
}

async function prepareNextPdf() {
  if (isRunning || !pdfQueue.length || pdfIndex >= pdfQueue.length) return;
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    status.textContent = 'Chrome blocked the PDF window. Allow popups for this extension and try again.';
    return;
  }
  const source = pdfQueue[pdfIndex];
  isRunning = true;
  updateUi();
  status.textContent = `Preparing PDF ${pdfIndex + 1} of ${pdfQueue.length}: ${source.filename}`;
  try {
    await exportWebArchive({ buffer: await source.read(), filename: source.filename, format: 'pdf', printWindow });
    recordResult(`Opened print dialog for ${source.filename}; save it as PDF in Chrome.`);
    status.textContent = `Save ${source.filename} as a PDF, then prepare the next file.`;
  } catch (error) {
    if (!printWindow.closed) printWindow.close();
    recordResult(`${source.filename}: ${error.message}`, true);
    status.textContent = `Could not prepare ${source.filename}; continue with the next file.`;
  } finally {
    pdfIndex += 1;
    progress.value = pdfIndex;
    isRunning = false;
    if (pdfIndex >= pdfQueue.length || stopRequested) {
      pdfQueue = [];
      status.textContent = stopRequested ? 'PDF queue stopped.' : 'All PDF print dialogs have been prepared. Confirm each save in Chrome.';
      renderFiles();
    } else updateUi();
  }
}

async function waitForDownload(downloadId) {
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      chrome.downloads.onChanged.removeListener(onChanged);
      callback();
    };
    const onChanged = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === 'complete') finish(resolve);
      if (delta.state.current === 'interrupted') finish(() => reject(new Error(delta.error?.current || 'Download interrupted.')));
    };
    chrome.downloads.onChanged.addListener(onChanged);
    chrome.downloads.search({ id: downloadId }).then(([item]) => {
      if (item?.state === 'complete') finish(resolve);
      if (item?.state === 'interrupted') finish(() => reject(new Error(item.error || 'Download interrupted.')));
    }).catch((error) => finish(() => reject(error)));
  });
}
