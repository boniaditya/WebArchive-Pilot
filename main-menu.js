import { initializeLocalization, t } from './localization.js';

await initializeLocalization(null);

const detectedPage = (location.pathname.split('/').pop() || 'downloads.html').toLowerCase();
const currentPage = detectedPage === 'index.html' ? 'downloads.html' : detectedPage;
const items = [
  {
    href: 'downloads.html',
    key: 'archiveHistory',
    home: true,
    icon: '<path d="m3 9 7-6 7 6v8H5V9"/><path d="M8 17v-5h4v5"/>'
  },
  {
    href: 'viewer.html',
    key: 'archiveViewer',
    icon: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 6h8v8H6z"/>'
  },
  {
    href: 'bulk-convert.html',
    key: 'bulkConvert',
    icon: '<path d="M3 6h13M13 3l3 3-3 3M17 14H4M7 11l-3 3 3 3"/>'
  },
  {
    href: 'feature-request.html',
    key: 'requestFeature',
    icon: '<path d="M10 2.5 11.7 7 16 8.3l-3.5 2.8.8 4.4-3.3-2.4-3.3 2.4.8-4.4L4 8.3 8.3 7z"/>'
  },
  {
    href: 'privacy-policy.html',
    key: 'privacyPolicy',
    icon: '<path d="M10 2.5 16 5v4.5c0 3.8-2.4 6.4-6 8-3.6-1.6-6-4.2-6-8V5z"/><path d="m7.5 10 1.6 1.6 3.5-3.7"/>'
  },
  {
    href: 'settings.html',
    key: 'settings',
    icon: '<circle cx="10" cy="10" r="2.4"/><path d="M8.4 2.8h3.2l.6 2 1.4.8 2-.6 1.6 2.8-1.5 1.4v1.6l1.5 1.4-1.6 2.8-2-.6-1.4.8-.6 2H8.4l-.6-2-1.4-.8-2 .6-1.6-2.8 1.5-1.4V9.2L2.8 7.8 4.4 5l2 .6 1.4-.8z"/>'
  }
];

const wrap = document.createElement('div');
wrap.className = 'webarchive-main-menu-wrap';
const scroll = document.createElement('div');
scroll.className = 'webarchive-main-menu-scroll';
const nav = document.createElement('nav');
nav.className = 'webarchive-main-menu';
nav.setAttribute('aria-label', t('mainMenu'));

for (const item of items) {
  const label = t(item.key);
  const link = document.createElement('a');
  link.className = `webarchive-main-menu-item${item.home ? ' webarchive-main-menu-home' : ''}`;
  link.href = item.href;
  link.title = label;
  link.setAttribute('aria-label', label);
  link.innerHTML = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg>${item.home ? '' : `<span>${label}</span>`}`;
  if (currentPage === item.href) {
    link.classList.add('active');
    link.setAttribute('aria-current', 'page');
  }
  nav.append(link);
}

scroll.append(nav);
wrap.append(scroll);
document.body.prepend(wrap);
document.body.classList.add('webarchive-global-menu-ready');

const syncHeight = () => {
  document.documentElement.style.setProperty('--webarchive-main-menu-height', `${Math.ceil(wrap.getBoundingClientRect().height)}px`);
};
syncHeight();
new ResizeObserver(syncHeight).observe(wrap);

