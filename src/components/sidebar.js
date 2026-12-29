import { escapeHtml } from '../utils/format.js';
import { iconSpan } from './icons.js';

const OSP_FO_SUBMENUS = [
  { route: 'osp-fo-pelimpahan', label: 'Pelimpahan Mitra', active: true },
  { route: 'osp-fo-penetapan', label: 'Penetapan', active: true },
  { route: 'osp-fo-kesanggupan', label: 'Kesanggupan', active: true },
  { route: 'osp-fo-pesanan', label: 'Pesanan', active: true },
  { route: 'osp-fo-ut-abd', label: 'UT & ABD', active: true },
  { route: 'osp-fo-aktual', label: 'Aktual', active: true },
  { label: 'Material', active: false },
  { label: 'QC Material', title: 'Quality Check Material (Segera hadir)', active: false },
  { label: 'NPK', title: 'NPK (Segera hadir)', active: false },
  { label: 'BAST', active: false }
];

// TODO: Implement dedicated modules for To Do List, Inbox, and Pengaturan.
const UPCOMING_NAV_ITEMS = [
  { label: 'To Do List', icon: 'calendar' },
  { label: 'Inbox', icon: 'inbox' },
  { label: 'Pengaturan', icon: 'settings' }
];

function renderNavLink(item, route) {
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
      ${item.badgeCount > 0 ? `<span class="nav-count">${item.badgeCount}</span>` : ''}
    </a>
  `;
}

function renderNavBody({ route, mitraCount, nakerCount, khsCount, pidMeta, sapMeta, theme, ospFoMenuOpen, isDrawer = false }) {
  const isPelimpahanActive = route === 'osp-fo-pelimpahan' || route === 'osp-fo-create-pelimpahan';
  const isPenetapanActive = route === 'osp-fo-penetapan' || route === 'osp-fo-create-penetapan';
  const isKesanggupanActive = route === 'osp-fo-kesanggupan' || route === 'osp-fo-create-kesanggupan';
  const isPesananActive = route === 'osp-fo-pesanan' || route === 'osp-fo-create-pesanan';
  const isUtAbdActive = route === 'osp-fo-ut-abd' || route === 'osp-fo-create-ut-abd';
  const isAktualActive = route === 'osp-fo-aktual' || route === 'osp-fo-create-aktual';
  const isOspFoActive =
    isPelimpahanActive || isPenetapanActive || isKesanggupanActive || isPesananActive || isUtAbdActive || isAktualActive;
  const submenuId = isDrawer ? 'drawer-ospfo-submenu' : 'desktop-ospfo-submenu';
  const pidSource = pidMeta?.sourceFile || 'PID_SULBAGSEL.xlsx';
  const pidTotal = pidMeta?.total || 0;
  const sapCount = sapMeta?.sapMappingCount || 0;
  const periodCount = Number(khsCount) || 5;

  const ospFoSubLinks = OSP_FO_SUBMENUS.map((sub) => {
    if (sub.active) {
      const isSubActive =
        (sub.route === 'osp-fo-pelimpahan' && isPelimpahanActive) ||
        (sub.route === 'osp-fo-penetapan' && isPenetapanActive) ||
        (sub.route === 'osp-fo-kesanggupan' && isKesanggupanActive) ||
        (sub.route === 'osp-fo-pesanan' && isPesananActive) ||
        (sub.route === 'osp-fo-ut-abd' && isUtAbdActive) ||
        (sub.route === 'osp-fo-aktual' && isAktualActive) ||
        route === sub.route;
      return `
        <a
          href="#${sub.route}"
          class="nav-subitem ${isSubActive ? 'is-sub-active' : ''}"
          ${isSubActive ? 'aria-current="page"' : ''}
          title="${escapeHtml(sub.label)}"
          data-nav-route="${sub.route}"
        >
          <span class="nav-subitem-dot" aria-hidden="true"></span>
          <span class="nav-label">${escapeHtml(sub.label)}</span>
        </a>
      `;
    }
    const titleText = sub.title || `${sub.label} (Segera hadir)`;
    return `
      <button
        type="button"
        class="nav-subitem is-disabled"
        disabled
        title="${escapeHtml(titleText)}"
        aria-label="${escapeHtml(sub.label)}, segera hadir"
      >
        <span class="nav-subitem-dot" aria-hidden="true"></span>
        <span class="nav-label">${escapeHtml(sub.label)}</span>
        <span class="nav-soon">Segera</span>
      </button>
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
        <div class="nav-section">
          ${renderNavLink({ route: 'overview', label: 'Overview', icon: 'overview' }, route)}

          <div class="nav-group">
            <button
              type="button"
              class="nav-item nav-group-toggle ${isOspFoActive ? 'is-active' : ''}"
              data-action="toggle-ospfo"
              aria-expanded="${String(Boolean(ospFoMenuOpen))}"
              aria-controls="${submenuId}"
              title="OSP-FO"
            >
              ${iconSpan('ospFo')}
              <span class="nav-label">OSP-FO</span>
              ${iconSpan('chevronDown', 'nav-chevron')}
            </button>
            <div class="nav-submenu" id="${submenuId}" ${ospFoMenuOpen ? '' : 'hidden'}>
              ${ospFoSubLinks}
            </div>
          </div>

          ${renderNavLink({ route: 'mitra', label: 'Mitra', icon: 'mitra', badgeCount: mitraCount }, route)}
          ${renderNavLink({ route: 'khs', label: 'Kontrak Harga Satuan', icon: 'khs' }, route)}
          ${renderNavLink({ route: 'pid', label: 'Project ID (PID)', icon: 'projectId' }, route)}
          ${renderNavLink({ route: 'naker', label: 'Naker', icon: 'naker', badgeCount: nakerCount }, route)}
        </div>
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
          <p class="notif-item-desc">Sumber KHS: <strong>KONTRAK_HARGA_SATUAN_-_KHS.xlsx</strong> (${periodCount} periode)</p>
          <p class="notif-item-desc">Sumber PID: <strong>${escapeHtml(pidSource)}</strong> (${pidTotal ? pidTotal.toLocaleString('id-ID') : '-'} project)</p>
          <p class="notif-item-desc">Sumber Naker: <strong>DATA_NAKER.xlsx</strong> (${nakerCount || '-'} personel)</p>
          <p class="notif-item-desc">Sumber SAP: <strong>DATA_SAP_&amp;_WH.xlsx</strong> (${sapCount || '-'} mapping)</p>
        </div>
      </div>
    </div>
  `;
}

export function renderSidebar(container, state) {
  container.innerHTML = renderNavBody({
    route: state.route,
    mitraCount: state.mitraData?.meta?.total || 0,
    nakerCount: state.nakerData?.meta?.total || 0,
    khsCount: state.khsData?.meta?.sheetCount || 5,
    pidMeta: state.pidData?.meta || null,
    sapMeta: state.sapData?.meta || null,
    theme: state.theme,
    ospFoMenuOpen: state.ospFoMenuOpen,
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
    nakerCount: state.nakerData?.meta?.total || 0,
    khsCount: state.khsData?.meta?.sheetCount || 5,
    pidMeta: state.pidData?.meta || null,
    sapMeta: state.sapData?.meta || null,
    theme: state.theme,
    ospFoMenuOpen: state.ospFoMenuOpen,
    isDrawer: true
  });
}
