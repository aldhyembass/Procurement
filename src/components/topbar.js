import { escapeHtml } from '../utils/format.js';
import { iconSpan } from './icons.js';

export function renderTopbar(
  container,
  {
    title,
    subtitleHtml,
    searchValue = '',
    searchPlaceholder = '',
    notifications = [],
    exportLabel = 'Export',
    hideTools = false,
    badgeHtml = ''
  }
) {
  const notifCount = notifications.length;
  const notifItems = notifications
    .map(
      (n) => `
        <button type="button" class="notif-item" data-notif-action="${escapeHtml(n.action)}" data-notif-value="${escapeHtml(n.value || '')}">
          <span class="notif-item-title">${escapeHtml(n.title)}</span>
          <span class="notif-item-desc">${escapeHtml(n.desc)}</span>
        </button>
      `
    )
    .join('');

  container.innerHTML = `
    <div class="topbar-title-group">
      <button type="button" class="mobile-menu-btn" id="mobile-menu-open-btn" aria-controls="mobile-nav-drawer" aria-expanded="false">
        ${iconSpan('menu')}
        <span>Menu</span>
      </button>
      <div class="topbar-heading-wrap">
        <div class="topbar-title-line">
          <h1 class="page-title">${escapeHtml(title)}</h1>
          ${badgeHtml}
        </div>
        <p class="page-subtitle">${subtitleHtml}</p>
      </div>
    </div>

    ${
      hideTools
        ? ''
        : `
          <div class="topbar-tools">
            <div class="search-box topbar-search">
              ${iconSpan('search', 'search-icon')}
              <label class="sr-only" for="topbar-search-input">Cari data di halaman ini</label>
              <input
                id="topbar-search-input"
                class="search-input"
                type="search"
                value="${escapeHtml(searchValue)}"
                placeholder="${escapeHtml(searchPlaceholder)}"
                autocomplete="off"
              />
              ${
                searchValue
                  ? `<button type="button" class="search-clear" id="topbar-search-clear" aria-label="Hapus pencarian">${iconSpan('close')}</button>`
                  : ''
              }
            </div>

            <div class="popover-anchor">
              <button type="button" class="icon-btn" id="notif-toggle-btn" aria-expanded="false" aria-controls="notif-popover" aria-label="Notifikasi (${notifCount} info)">
                ${iconSpan('bell')}
                ${notifCount > 0 ? `<span class="notif-count">${notifCount}</span>` : ''}
              </button>
              <div class="popover-panel" id="notif-popover" hidden>
                <div class="popover-header">
                  <p class="popover-title">Ringkasan Notifikasi</p>
                  <button type="button" class="search-clear" data-action="close-popovers" aria-label="Tutup notifikasi">${iconSpan('close')}</button>
                </div>
                <div class="notif-list">
                  ${notifItems || '<p class="notif-item-desc">Tidak ada notifikasi baru.</p>'}
                </div>
              </div>
            </div>

            <button type="button" class="btn btn-primary" id="topbar-export-btn">
              ${iconSpan('download')}
              <span>${escapeHtml(exportLabel)}</span>
            </button>
          </div>
        `
    }
  `;
}
