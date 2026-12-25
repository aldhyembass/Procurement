import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';

import { renderDrawer, renderSidebar } from './components/sidebar.js';
import { renderErrorState, renderLoadingState } from './components/states.js';
import { renderTopbar } from './components/topbar.js';
import { downloadCsv } from './utils/exportCsv.js';
import { applyKhsOverrides } from './utils/khsStore.js';
import { applyMitraOverrides, recomputeMitraMeta } from './utils/mitraStore.js';
import {
  getDashboardExportPayload,
  renderDashboardPage
} from './pages/dashboard.js';
import { getKhsExportPayload, renderKhsPage } from './pages/khs.js';
import { getMitraExportPayload, renderMitraPage } from './pages/mitra.js';

const VALID_ROUTES = new Set(['overview', 'mitra', 'khs']);

const state = {
  route: readRouteFromHash(),
  theme: loadSavedTheme(),
  sidebarCollapsed: false,
  loading: true,
  error: null,
  mitraData: null,
  khsData: null,
  search: {
    overview: '',
    mitra: '',
    khs: ''
  },
  dashboard: {
    statusFilter: 'all',
    activeDay: '',
    activeKpi: ''
  },
  mitraFilters: {
    batchKontrak: '',
    area: '',
    status: ''
  },
  mitraSelectedIds: new Set(),
  khsFilters: {
    sheetId: 'KHS MEI26',
    paket: 'Paket-9',
    jenis: '',
    satuan: '',
    matQuery: '',
    jasaQuery: ''
  }
};

let builtinKhsSheets = [];

const appEl = document.getElementById('app');
const sidebarEl = document.getElementById('sidebar');
const topbarEl = document.getElementById('topbar');
const mainEl = document.getElementById('main-content');
const drawerEl = document.getElementById('mobile-nav-drawer');
const drawerSheetEl = document.getElementById('mobile-drawer-sheet');
const toastRegionEl = document.getElementById('toast-region');

function readRouteFromHash() {
  const raw = window.location.hash.replace(/^#/, '').trim().toLowerCase();
  return VALID_ROUTES.has(raw) ? raw : 'overview';
}

function loadSavedTheme() {
  try {
    const saved = localStorage.getItem('procurement-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    return 'light';
  }
  return 'light';
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('procurement-theme', theme);
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function showToast(message) {
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.textContent = message;
  toastRegionEl.appendChild(item);
  window.setTimeout(() => item.remove(), 3200);
}

function closeAllPopovers() {
  document.querySelectorAll('.popover-panel').forEach((panel) => {
    panel.hidden = true;
  });
  document
    .querySelectorAll('[aria-controls="notif-popover"], [data-action="toggle-account"]')
    .forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
}

function buildNotifications() {
  const items = [];
  const nonActive = state.mitraData?.meta?.nonActiveCount || 0;
  if (nonActive > 0) {
    items.push({
      title: `${nonActive} Mitra berstatus Non Active`,
      desc: 'Klik untuk melihat daftar mitra Non Active di DATA_MITRA.xlsx.',
      action: 'filter-non-active'
    });
  }
  const latestSheet = state.khsData?.sheets?.[0];
  if (latestSheet) {
    items.push({
      title: `${latestSheet.label} aktif (${latestSheet.total} item)`,
      desc: 'Klik untuk membuka katalog harga satuan Paket-9.',
      action: 'open-khs'
    });
  }
  items.push({
    title: 'Data dashboard Overview berupa sampel desain',
    desc: 'Nominal tagihan dan grafik mingguan mengikuti Design/Dashboard.png.',
    action: 'open-overview'
  });
  return items;
}

function pageMetaForRoute(route) {
  if (route === 'mitra') {
    const total = state.mitraData?.meta?.total;
    return {
      docTitle: 'Procurement | Mitra',
      title: 'Mitra',
      subtitleHtml:
        typeof total === 'number'
          ? `Data Mitra Kerja PT. Telkom Akses - ${total} mitra terdaftar`
          : 'Data Mitra Kerja PT. Telkom Akses',
      searchPlaceholder: 'Cari mitra, kontrak, area'
    };
  }
  if (route === 'khs') {
    return {
      docTitle: 'Procurement | Kontrak Harga Satuan',
      title: 'Kontrak Harga Satuan',
      subtitleHtml: 'Harga Satuan Pengadaan Jasa dan Material Pekerjaan OSP_FO',
      searchPlaceholder: 'Cari designator atau uraian'
    };
  }
  return {
    docTitle: 'Procurement | Overview',
    title: 'Overview',
    subtitleHtml:
      '<span>Outstanding Pekerjaan Sulbagsel, 1 March to 31 May</span> <span class="badge badge-neutral">Sampel desain</span>',
    searchPlaceholder: 'Cari PO atau mitra'
  };
}

function updateSubtitle(text) {
  const sub = topbarEl.querySelector('.page-subtitle');
  if (sub) sub.textContent = text;
}

function syncTopbarSearch(value) {
  const input = topbarEl.querySelector('#topbar-search-input');
  if (input && input.value !== value) {
    input.value = value;
  }
  const clearBtn = topbarEl.querySelector('#topbar-search-clear');
  if (!value && clearBtn) {
    clearBtn.remove();
  }
}

function handleExport() {
  let payload;
  if (state.route === 'mitra' && state.mitraData) {
    payload = getMitraExportPayload(state);
  } else if (state.route === 'khs' && state.khsData) {
    payload = getKhsExportPayload(state);
  } else {
    payload = getDashboardExportPayload(state);
  }
  if (!payload.rows.length) {
    showToast('Tidak ada baris untuk diekspor dengan filter saat ini.');
    return;
  }
  const count = downloadCsv(payload.filename, payload.headers, payload.rows);
  showToast(`Berhasil mengekspor ${count} baris ke ${payload.filename}.`);
}

function bindShellListeners(root) {
  root.querySelectorAll('[data-nav-route]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      navigate(link.dataset.navRoute);
      if (drawerEl.open) drawerEl.close();
    });
  });

  root.querySelector('[data-action="toggle-theme"]')?.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    renderShell();
  });

  root.querySelector('#sidebar-collapse-btn')?.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    appEl.classList.toggle('is-collapsed', state.sidebarCollapsed);
    renderShell();
  });

  root.querySelector('#drawer-close-btn')?.addEventListener('click', () => {
    drawerEl.close();
  });

  root.querySelector('[data-action="toggle-account"]')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const btn = event.currentTarget;
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    if (!panel) return;
    const wasHidden = panel.hidden;
    closeAllPopovers();
    panel.hidden = !wasHidden;
    btn.setAttribute('aria-expanded', String(wasHidden));
  });

  root.querySelectorAll('[data-action="close-popovers"]').forEach((btn) => {
    btn.addEventListener('click', () => closeAllPopovers());
  });
}

function renderShell() {
  appEl.classList.toggle('is-collapsed', state.sidebarCollapsed);
  renderSidebar(sidebarEl, state);
  renderDrawer(drawerSheetEl, state);
  bindShellListeners(sidebarEl);
  bindShellListeners(drawerSheetEl);
}

function renderTopbarSection() {
  const meta = pageMetaForRoute(state.route);
  document.title = meta.docTitle;
  renderTopbar(topbarEl, {
    title: meta.title,
    subtitleHtml: meta.subtitleHtml,
    searchValue: state.search[state.route],
    searchPlaceholder: meta.searchPlaceholder,
    notifications: buildNotifications(),
    exportLabel: 'Export'
  });

  topbarEl.querySelector('#mobile-menu-open-btn')?.addEventListener('click', (event) => {
    drawerEl.showModal();
    event.currentTarget.setAttribute('aria-expanded', 'true');
  });

  const searchInput = topbarEl.querySelector('#topbar-search-input');
  searchInput?.addEventListener('input', () => {
    const val = searchInput.value;
    state.search[state.route] = val;
    const localInput =
      mainEl.querySelector('#mitra-filter-search') ||
      mainEl.querySelector('#khs-filter-search');
    if (localInput && localInput.value !== val) {
      localInput.value = val;
      localInput.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    renderPage();
  });

  topbarEl.querySelector('#topbar-search-clear')?.addEventListener('click', () => {
    state.search[state.route] = '';
    renderTopbarSection();
    renderPage();
    topbarEl.querySelector('#topbar-search-input')?.focus();
  });

  topbarEl.querySelector('#notif-toggle-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const btn = event.currentTarget;
    const panel = topbarEl.querySelector('#notif-popover');
    const wasHidden = panel.hidden;
    closeAllPopovers();
    panel.hidden = !wasHidden;
    btn.setAttribute('aria-expanded', String(wasHidden));
  });

  topbarEl.querySelectorAll('[data-action="close-popovers"]').forEach((btn) => {
    btn.addEventListener('click', () => closeAllPopovers());
  });

  topbarEl.querySelectorAll('[data-notif-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.notifAction;
      closeAllPopovers();
      if (action === 'filter-non-active') {
        state.mitraFilters = { batchKontrak: '', area: '', status: 'Non Active' };
        state.search.mitra = '';
        navigate('mitra');
      } else if (action === 'open-khs') {
        navigate('khs');
      } else {
        navigate('overview');
      }
    });
  });

  topbarEl.querySelector('#topbar-export-btn')?.addEventListener('click', handleExport);
}

const pageCallbacks = {
  navigate,
  rerenderPage: () => renderPage(),
  syncTopbarSearch,
  updateSubtitle,
  showToast,
  onMitraUpdated: (updatedMitra) => {
    if (!state.mitraData) return;
    const idx = state.mitraData.items.findIndex((item) => item.id === updatedMitra.id);
    if (idx !== -1) {
      state.mitraData.items[idx] = { ...updatedMitra };
      recomputeMitraMeta(state.mitraData);
      renderAll();
    }
  },
  onMitraCreated: (newMitra, persisted) => {
    if (!state.mitraData || !newMitra) return;
    state.mitraData.items.unshift({ ...newMitra });
    recomputeMitraMeta(state.mitraData);
    renderAll();
    showToast(
      persisted
        ? `Mitra "${newMitra.nama}" berhasil ditambahkan.`
        : `Mitra "${newMitra.nama}" ditambahkan untuk sesi ini (penyimpanan lokal browser terbatas).`
    );
  },
  onMitraDeleted: (deletedIds, deletedNames = []) => {
    if (!state.mitraData) return;
    const idSet = new Set((Array.isArray(deletedIds) ? deletedIds : [deletedIds]).map(Number));
    state.mitraData.items = state.mitraData.items.filter((item) => !idSet.has(Number(item.id)));
    for (const id of idSet) {
      state.mitraSelectedIds.delete(id);
    }
    recomputeMitraMeta(state.mitraData);
    if (
      state.mitraFilters.area &&
      !state.mitraData.meta.areas.includes(state.mitraFilters.area)
    ) {
      state.mitraFilters.area = '';
    }
    if (
      state.mitraFilters.batchKontrak &&
      !state.mitraData.meta.contractBatches.includes(state.mitraFilters.batchKontrak)
    ) {
      state.mitraFilters.batchKontrak = '';
    }
    renderAll();
    const msg =
      idSet.size === 1 && deletedNames[0]
        ? `Mitra "${deletedNames[0]}" berhasil dihapus.`
        : `${idSet.size} mitra berhasil dihapus.`;
    showToast(msg);
  },
  onKhsChanged: () => {
    renderAll();
  },
  onResetBuiltinKhs: (periodId) => {
    if (!state.khsData) return;
    const base = builtinKhsSheets.find((s) => s.id === periodId);
    if (!base) return;
    const clone = JSON.parse(JSON.stringify(base));
    const idx = state.khsData.sheets.findIndex((s) => s.id === periodId);
    if (idx !== -1) {
      state.khsData.sheets[idx] = clone;
      applyKhsOverrides(state.khsData).then(() => renderAll());
    }
  }
};

function renderPage() {
  if (state.loading) {
    mainEl.innerHTML = renderLoadingState(
      'Memuat data Mitra (DATA_MITRA.xlsx) dan Kontrak Harga Satuan (KONTRAK_HARGA_SATUAN_-_KHS.xlsx)...'
    );
    return;
  }

  if (state.error) {
    mainEl.innerHTML = renderErrorState({
      title: 'Gagal memuat sumber data',
      message: state.error
    });
    mainEl.querySelector('#error-retry-btn')?.addEventListener('click', () => {
      loadData();
    });
    return;
  }

  if (state.route === 'mitra') {
    renderMitraPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'khs') {
    renderKhsPage(mainEl, state, pageCallbacks);
  } else {
    renderDashboardPage(mainEl, state, pageCallbacks);
  }
}

function renderAll() {
  renderShell();
  renderTopbarSection();
  renderPage();
}

function navigate(route) {
  const target = VALID_ROUTES.has(route) ? route : 'overview';
  state.route = target;
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  }
  closeAllPopovers();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function loadData() {
  state.loading = true;
  state.error = null;
  renderPage();
  try {
    const [mitraRes, khsRes] = await Promise.all([
      fetch('./data/mitra.json'),
      fetch('./data/khs.json')
    ]);
    if (!mitraRes.ok || !khsRes.ok) {
      throw new Error(`Status respons tidak valid (Mitra: ${mitraRes.status}, KHS: ${khsRes.status}).`);
    }
    state.mitraData = await mitraRes.json();
    applyMitraOverrides(state.mitraData);
    state.khsData = await khsRes.json();
    builtinKhsSheets = JSON.parse(JSON.stringify(state.khsData.sheets));
    await applyKhsOverrides(state.khsData);
    state.loading = false;
    renderAll();
  } catch (err) {
    state.loading = false;
    state.error = err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca file JSON data.';
    renderAll();
  }
}

drawerEl.addEventListener('close', () => {
  const trigger = topbarEl.querySelector('#mobile-menu-open-btn');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
});

drawerEl.addEventListener('click', (event) => {
  if (!drawerSheetEl.contains(event.target)) {
    drawerEl.close();
  }
});

document.addEventListener('click', (event) => {
  if (!event.target.closest('.popover-anchor')) {
    closeAllPopovers();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeAllPopovers();
  }
});

window.addEventListener('hashchange', () => {
  const next = readRouteFromHash();
  if (next !== state.route) {
    state.route = next;
    renderAll();
  }
});

applyTheme(state.theme);
renderAll();
loadData();
