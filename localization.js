import { getSettings, SUPPORTED_LANGUAGES } from './settings-store.js';

const catalogCache = new Map();
let selectedCatalog = null;
let englishCatalog = null;
let activeLanguage = 'system';

export async function initializeLocalization(root = typeof document === 'undefined' ? null : document) {
  const settings = await getSettings();
  const supported = new Set(SUPPORTED_LANGUAGES.map((language) => language.value));
  activeLanguage = supported.has(settings.uiLanguage) ? settings.uiLanguage : 'system';
  selectedCatalog = null;
  englishCatalog = await loadCatalog('en');
  if (activeLanguage !== 'system') {
    selectedCatalog = await loadCatalog(activeLanguage);
  }
  if (root) localizeDocument(root);
  return activeLanguage;
}

export function t(key, substitutions = []) {
  if (activeLanguage !== 'system') {
    const custom = selectedCatalog?.[key] || englishCatalog?.[key];
    if (custom?.message) return formatMessage(custom, substitutions);
  }
  const nativeValue = chrome.i18n?.getMessage(key, substitutions);
  if (nativeValue) return nativeValue;
  const fallback = englishCatalog?.[key];
  return fallback?.message ? formatMessage(fallback, substitutions) : key;
}

export function localizeDocument(root = document) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = activeLanguage === 'system' ? (chrome.i18n?.getUILanguage?.() || 'en') : activeLanguage;
  }
  for (const element of root.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of root.querySelectorAll('[data-i18n-placeholder]')) {
    element.placeholder = t(element.dataset.i18nPlaceholder);
  }
  for (const element of root.querySelectorAll('[data-i18n-title]')) {
    element.title = t(element.dataset.i18nTitle);
  }
  for (const element of root.querySelectorAll('[data-i18n-aria-label]')) {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  }
}

export function plural(keyOne, keyMany, count) {
  return t(count === 1 ? keyOne : keyMany, [String(count)]);
}

export function getActiveLanguage() {
  return activeLanguage === 'system' ? (chrome.i18n?.getUILanguage?.() || 'en') : activeLanguage;
}

async function loadCatalog(language) {
  if (catalogCache.has(language)) return catalogCache.get(language);
  try {
    const response = await fetch(chrome.runtime.getURL(`_locales/${language}/messages.json`));
    if (!response.ok) throw new Error(`Locale ${language} could not be loaded.`);
    const catalog = await response.json();
    catalogCache.set(language, catalog);
    return catalog;
  } catch (_) {
    return null;
  }
}

function formatMessage(entry, substitutions) {
  const values = Array.isArray(substitutions) ? substitutions : [substitutions];
  let message = entry.message;
  for (const [name, placeholder] of Object.entries(entry.placeholders || {})) {
    const index = Number(String(placeholder.content || '').match(/\$(\d+)/)?.[1] || 0) - 1;
    const value = index >= 0 ? String(values[index] ?? '') : '';
    message = message.replace(new RegExp(`\\$${escapeRegExp(name)}\\$`, 'gi'), value);
  }
  return message.replace(/\$(\d+)/g, (_match, number) => String(values[Number(number) - 1] ?? ''));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
