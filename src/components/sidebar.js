import { escapeHtml } from '../utils/format.js';
import { iconSpan } from './icons.js';

const ACTIVE_NAV_ITEMS = [
  { route: 'overview', label: 'Overview', icon: 'overview' },
  { route: 'mitra', label: 'Mitra', icon: 'mitra', showCount: true },
  { route: 'khs', label: 'Kontrak Harga Satuan', icon: 'khs' }
];

// TODO: Implement dedicated modules for To Do List, List Tagihan, Inbox, and Pengaturan.
const UPCOMING_NAV_ITEMS = [
  { label: 'To Do List', icon: 'calendar' },
  { label: 'List Tagihan', icon: 'invoice' },
  { label: 'Inbox', icon: 'inbox' },
  { label: 'Pengaturan', icon: 'settings' }
];

function renderNavBody({ route, mitraCount, theme, isDrawer = false }) {
  const activeLinks = ACTIVE_NAV_ITEMS.map((item) => {
    const isActive = route === item.route;
    return `
      <a
        href="#${item.route}"
        class="nav-item ${isActive ? 'is-active' : ''}"
        ${isActive ? 'aria-current="page"' : ''}
        title="${escapeHtml(item.label)}"
        data-nav-route="${item.route}"
      >
        ${iconSpan(item.icon)}
        <span class="nav-label">${escapeHtml(item.label)}</span>
        ${item.showCount && mitraCount > 0 ? `<span class="nav-count">${mitraCount}</span>` : ''}
      </a>
    `;
  }).join('');

  const upcomingButtons = UPCOMING_NAV_ITEMS.map(
    (item) => `
      <button
        type="button"
        class="nav-item is-disabled"
        disabled
        title="${escapeHtml(item.label)} (Segera hadir)"
        aria-label="${escapeHtml(item.label)}, segera hadir"
      >
        ${iconSpan(item.icon)}
        <span class="nav-label">${escapeHtml(item.label)}</span>
        <span class="nav-soon">Segera</span>
      </button>
    `
  ).join('');

  const themeLabel = theme === 'dark' ? 'Mode Terang' : 'Mode Gelap';
  const themeIcon = theme === 'dark' ? 'sun' : 'moon';

  return `
    <div class="sidebar-top">
      ${
        isDrawer
          ? `
            <div class="drawer-header">
              <a href="#overview" class="brand-link" data-nav-route="overview">
                <span class="brand-mark">${iconSpan('logo')}</span>
                <span class="brand-text">Procurement</span>
              </a>
              <button type="button" class="icon-btn" id="drawer-close-btn" aria-label="Tutup menu navigasi" autofocus>
                ${iconSpan('close')}
              </button>
            </div>
          `
          : `
            <div class="sidebar-brand-row">
              <a href="#overview" class="brand-link" data-nav-route="overview" title="Procurement">
                <span class="brand-mark">${iconSpan('logo')}</span>
                <span class="brand-text">Procurement</span>
              </a>
              <button
                type="button"
                class="collapse-btn"
                id="sidebar-collapse-btn"
                aria-expanded="true"
                aria-label="Ciutkan sidebar"
                title="Ciutkan / lebarkan sidebar"
              >
                ${iconSpan('sidebarToggle')}
              </button>
            </div>
          `
      }
      <nav aria-label="Navigasi utama">
        <div class="nav-section">${activeLinks}</div>
        <div class="nav-divider" aria-hidden="true"></div>
        <p class="nav-group-label">Segera Hadir</p>
        <div class="nav-section">${upcomingButtons}</div>
      </nav>
    </div>

    <div class="sidebar-bottom">
      <button type="button" class="theme-toggle" data-action="toggle-theme" aria-label="Ubah tema tampilan">
        ${iconSpan(themeIcon)}
        <span class="theme-label">${themeLabel}</span>
      </button>
      <div class="popover-anchor">
        <button type="button" class="account-card" data-action="toggle-account" aria-expanded="false" aria-controls="${isDrawer ? 'drawer-account-popover' : 'desktop-account-popover'}" title="Ahmad Adriansyah I. - Proc. Makassar">
          <span class="avatar-tile" aria-hidden="true">AI</span>
          <span class="account-meta">
            <span class="account-name">Ahmad Adriansyah I.</span>
            <span class="account-role">Proc. Makassar</span>
          </span>
        </button>
        <div class="popover-panel align-left" id="${isDrawer ? 'drawer-account-popover' : 'desktop-account-popover'}" hidden>
          <div class="popover-header">
            <p class="popover-title">Informasi Ruang Kerja</p>
            <button type="button" class="search-clear" data-action="close-popovers" aria-label="Tutup panel akun">${iconSpan('close')}</button>
          </div>
          <p class="notif-item-desc">Unit: <strong>Proc. Makassar (Sulbagsel)</strong></p>
          <p class="notif-item-desc">Sumber Mitra: <strong>DATA_MITRA.xlsx</strong> (${mitraCount || '-'} baris)</p>
          <p class="notif-item-desc">Sumber KHS: <strong>KONTRAK_HARGA_SATUAN_-_KHS.xlsx</strong> (5 periode)</p>
        </div>
      </div>
    </div>
  `;
}

export function renderSidebar(container, state) {
  container.innerHTML = renderNavBody({
    route: state.route,
    mitraCount: state.mitraData?.meta?.total || 0,
    theme: state.theme,
    isDrawer: false
  });
  const collapseBtn = container.querySelector('#sidebar-collapse-btn');
  if (collapseBtn) {
    collapseBtn.setAttribute('aria-expanded', String(!state.sidebarCollapsed));
    collapseBtn.setAttribute(
      'aria-label',
      state.sidebarCollapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar'
    );
  }
}

export function renderDrawer(drawerSheet, state) {
  drawerSheet.innerHTML = renderNavBody({
    route: state.route,
    mitraCount: state.mitraData?.meta?.total || 0,
    theme: state.theme,
    isDrawer: true
  });
}
