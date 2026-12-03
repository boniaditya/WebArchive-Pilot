export const SETTINGS_KEY = 'webarchive-pilot.settings';

export const SUPPORTED_LANGUAGES = [
  { value: 'system', label: 'System default' },
  { value: 'en', label: 'English' },
  { value: 'ro', label: 'Română' },
  { value: 'ru', label: 'Русский' },
  { value: 'ja', label: '日本語' },
  { value: 'de', label: 'Deutsch' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'te', label: 'తెలుగు' },
];

export const DEFAULT_SETTINGS = Object.freeze({
  uiLanguage: 'system',
  automaticFullTextSearch: true,
  automaticBackups: true,
  showRatingPrompt: true,
  askWhereToSave: false,
  defaultBulkFormat: 'mhtml',
});

export async function getSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(changes) {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...changes });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function resetSettings() {
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...DEFAULT_SETTINGS } });
  return { ...DEFAULT_SETTINGS };
}

function normalizeSettings(value) {
  const input = value && typeof value === 'object' ? value : {};
  const languages = new Set(SUPPORTED_LANGUAGES.map((language) => language.value));
  const formats = new Set(['mhtml', 'html', 'txt', 'warc', 'wacz', 'pdf']);
  return {
    uiLanguage: languages.has(input.uiLanguage) ? input.uiLanguage : DEFAULT_SETTINGS.uiLanguage,
    automaticFullTextSearch: input.automaticFullTextSearch !== false,
    automaticBackups: input.automaticBackups !== false,
    showRatingPrompt: input.showRatingPrompt !== false,
    askWhereToSave: input.askWhereToSave === true,
    defaultBulkFormat: formats.has(input.defaultBulkFormat) ? input.defaultBulkFormat : DEFAULT_SETTINGS.defaultBulkFormat,
  };
}
