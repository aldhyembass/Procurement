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
  cancelPenetapanById,
  loadPenetapanList,
  recomputeRecordSummary,
  upsertPenetapan
} from './utils/penetapanStore.js';
import { applyPidOverride, buildPidDataset } from './utils/pidStore.js';
import { applyNakerOverrides, recomputeNakerMeta } from './utils/nakerStore.js';
import {
  getDashboardExportPayload,
  renderDashboardPage
} from './pages/dashboard.js';
import { getKhsExportPayload, renderKhsPage } from './pages/khs.js';
import { getMitraExportPayload, renderMitraPage } from './pages/mitra.js';
import { getNakerExportPayload, renderNakerPage } from './pages/naker.js';
import {
  destroyPenetapanSuggestPopover,
  renderPenetapanFormPage
} from './pages/penetapanForm.js';
import {
  destroyPenetapanActionMenu,
  getPenetapanExportPayload,
  renderPenetapanListPage
} from './pages/penetapanList.js';
import { getPidExportPayload, renderPidPage } from './pages/pid.js';
import {
  openPenetapanDownloadModal,
  openPenetapanPdfModal
} from './components/modal.js';

const VALID_ROUTES = new Set([
  'overview',
  'osp-fo-penetapan',
  'osp-fo-create-penetapan',
  'mitra',
  'khs',
  'pid',
  'naker'
]);

const state = {
  route: readRouteFromHash(),
  theme: loadSavedTheme(),
  sidebarCollapsed: false,
  ospFoMenuOpen: true,
  loading: true,
  error: null,
  mitraData: null,
  khsData: null,
  pidData: null,
  nakerData: null,
  lastPdfVersion: 'myta',
  penetapanList: [],
  search: {
    overview: '',
    penetapan: '',
    mitra: '',
    khs: '',
    pid: '',
    naker: ''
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
  nakerFilters: {
    kategori: '',
    instansi: '',
    periodeAwal: '',
    periodeAkhir: ''
  },
  nakerSelectedIds: new Set(),
  khsFilters: {
    sheetId: 'KHS MEI26',
    paket: 'Paket-9',
    jenis: '',
    satuan: '',
    matQuery: '',
    jasaQuery: ''
  },
  pidFilters: {
    portofolio: '',
    program: '',
    fase: '',
    status: '',
    sortKey: 'no',
    sortDir: 'asc',
    page: 1,
    pageSize: 100
  },
  penetapanFilters: {
    id: '',
    mitra: '',
    uraian: '',
    surat: '',
    branch: '',
    status: ''
  },
  penetapanEditor: {
    mode: 'create',
    editingId: null
  }
};

let builtinKhsSheets = [];
let builtinPidJson = null;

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
  const draftPenetapan = state.penetapanList.filter((p) => p.status === 'Draft Penetapan').length;
  if (draftPenetapan > 0) {
    items.push({
      title: `${draftPenetapan} Penetapan berstatus Draft`,
      desc: 'Klik untuk membuka daftar surat penetapan OSP-FO.',
      action: 'open-penetapan'
    });
  }
  const nonActive = state.mitraData?.meta?.nonActiveCount || 0;
  if (nonActive > 0) {
    items.push({
      title: `${nonActive} Mitra berstatus Non Active`,
      desc: 'Klik untuk melihat daftar mitra Non Active di DATA_MITRA.xlsx.',
      action: 'filter-non-active'
    });
  }
  const pidActive = state.pidData?.meta?.statusCounts?.Active || 0;
  if (pidActive > 0) {
    items.push({
      title: `${pidActive.toLocaleString('id-ID')} Project ID berstatus Active`,
      desc: 'Klik untuk membuka daftar lengkap Project ID (PID).',
      action: 'open-pid'
    });
  }
  return items;
}

function statusPillHtml(status) {
  if (status === 'Done') return `<span class="badge badge-done">Done</span>`;
  if (status === 'Cancel') return `<span class="badge badge-alert">Cancel</span>`;
  return `<span class="badge badge-warn">Draft Penetapan</span>`;
}

function pageMetaForRoute(route) {
  if (route === 'pid') {
    const total = state.pidData?.meta?.total;
    return {
      docTitle: 'Procurement | Project ID (PID)',
      title: 'Project ID (PID)',
      subtitleHtml:
        typeof total === 'number'
          ? `Data Project ID & WBS SAP - ${total.toLocaleString('id-ID')} project tersedia`
          : 'Data Project ID & WBS SAP',
      searchKey: 'pid',
      searchPlaceholder: 'Cari Project ID, WBS, nama',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-penetapan') {
    return {
      docTitle: 'Procurement | List Penetapan OSP-FO',
      title: 'List Penetapan',
      subtitleHtml: 'All Penetapan Pekerjaan OSP-FO Mitra',
      searchKey: 'penetapan',
      searchPlaceholder: 'Cari',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-penetapan') {
    const editingId = state.penetapanEditor?.editingId;
    const existing =
      editingId !== null && editingId !== undefined
        ? state.penetapanList.find((p) => String(p.id) === String(editingId)) || null
        : null;
    if (existing && state.penetapanEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Penetapan #${existing.id}`,
        title: `Detail Penetapan #${existing.id}`,
        subtitleHtml:
          existing.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat Surat Penetapan (Status Cancel)'
            : 'Mode View (Hanya Lihat) - Surat Penetapan Pekerjaan',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existing.status)
      };
    }
    if (existing && existing.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat Penetapan #${existing.id}`,
        title: `Detail Penetapan #${existing.id}`,
        subtitleHtml: 'Riwayat Surat Penetapan Pekerjaan (Status Cancel)',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existing.status)
      };
    }
    if (existing) {
      return {
        docTitle: `Procurement | Edit Penetapan #${existing.id}`,
        title: `Edit Penetapan #${existing.id}`,
        subtitleHtml: 'Form Surat Penetapan Pekerjaan',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existing.status)
      };
    }
    return {
      docTitle: 'Procurement | Create Penetapan OSP-FO',
      title: 'Create Penetapan',
      subtitleHtml: 'Form Surat Penetapan Pekerjaan',
      searchKey: 'penetapan',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: ''
    };
  }
  if (route === 'naker') {
    const total = state.nakerData?.meta?.total;
    return {
      docTitle: 'Procurement | Naker',
      title: 'Naker',
      subtitleHtml:
        typeof total === 'number'
          ? `Data Tenaga Kerja & Jabatan Wewenang - ${total} personel terdaftar`
          : 'Data Tenaga Kerja & Jabatan Wewenang',
      searchKey: 'naker',
      searchPlaceholder: 'Cari nama, NIK, jabatan',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'mitra') {
    const total = state.mitraData?.meta?.total;
    return {
      docTitle: 'Procurement | Mitra',
      title: 'Mitra',
      subtitleHtml:
        typeof total === 'number'
          ? `Data Mitra Kerja PT. Telkom Akses - ${total} mitra terdaftar`
          : 'Data Mitra Kerja PT. Telkom Akses',
      searchKey: 'mitra',
      searchPlaceholder: 'Cari mitra, kontrak, area',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'khs') {
    return {
      docTitle: 'Procurement | Kontrak Harga Satuan',
      title: 'Kontrak Harga Satuan',
      subtitleHtml: 'Harga Satuan Pengadaan Jasa dan Material Pekerjaan OSP_FO',
      searchKey: 'khs',
      searchPlaceholder: 'Cari designator atau uraian',
      hideTools: false,
      badgeHtml: ''
    };
  }
  return {
    docTitle: 'Procurement | Overview',
    title: 'Overview',
    subtitleHtml:
      '<span>Outstanding Pekerjaan Sulbagsel, 1 March to 31 May</span> <span class="badge badge-neutral">Sampel desain</span>',
    searchKey: 'overview',
    searchPlaceholder: 'Cari PO atau mitra',
    hideTools: false,
    badgeHtml: ''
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
  if (state.route === 'naker' && state.nakerData) {
    payload = getNakerExportPayload(state);
  } else if (state.route === 'pid' && state.pidData) {
    payload = getPidExportPayload(state);
  } else if (state.route === 'osp-fo-penetapan') {
    payload = getPenetapanExportPayload(state);
  } else if (state.route === 'mitra' && state.mitraData) {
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

  root.querySelector('[data-action="toggle-ospfo"]')?.addEventListener('click', () => {
    if (state.sidebarCollapsed) {
      state.sidebarCollapsed = false;
      state.ospFoMenuOpen = true;
      navigate('osp-fo-penetapan');
      return;
    }
    state.ospFoMenuOpen = !state.ospFoMenuOpen;
    renderShell();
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
  const searchKey = meta.searchKey || state.route;
  document.title = meta.docTitle;
  renderTopbar(topbarEl, {
    title: meta.title,
    subtitleHtml: meta.subtitleHtml,
    searchValue: state.search[searchKey] || '',
    searchPlaceholder: meta.searchPlaceholder,
    notifications: buildNotifications(),
    exportLabel: 'Export',
    hideTools: Boolean(meta.hideTools),
    badgeHtml: meta.badgeHtml || ''
  });

  topbarEl.querySelector('#mobile-menu-open-btn')?.addEventListener('click', (event) => {
    drawerEl.showModal();
    event.currentTarget.setAttribute('aria-expanded', 'true');
  });

  const searchInput = topbarEl.querySelector('#topbar-search-input');
  searchInput?.addEventListener('input', () => {
    const val = searchInput.value;
    state.search[searchKey] = val;
    if (state.route === 'osp-fo-penetapan') {
      renderPage();
      return;
    }
    const localInput =
      mainEl.querySelector('#mitra-filter-search') ||
      mainEl.querySelector('#khs-filter-search') ||
      mainEl.querySelector('#pid-filter-search') ||
      mainEl.querySelector('#naker-filter-search');
    if (localInput && localInput.value !== val) {
      localInput.value = val;
      localInput.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    renderPage();
  });

  topbarEl.querySelector('#topbar-search-clear')?.addEventListener('click', () => {
    state.search[searchKey] = '';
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
      if (action === 'open-pid') {
        state.pidFilters = {
          portofolio: '',
          program: '',
          fase: '',
          status: 'Active',
          sortKey: 'no',
          sortDir: 'asc',
          page: 1,
          pageSize: 100
        };
        navigate('pid');
      } else if (action === 'open-penetapan') {
        state.penetapanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Draft Penetapan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-penetapan');
      } else if (action === 'filter-non-active') {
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
  onPidUpdated: (parsed, persisted) => {
    state.pidData = buildPidDataset(parsed);
    state.pidFilters = {
      portofolio: '',
      program: '',
      fase: '',
      status: '',
      sortKey: 'no',
      sortDir: 'asc',
      page: 1,
      pageSize: state.pidFilters.pageSize || 100
    };
    state.search.pid = '';
    renderAll();
    showToast(
      persisted
        ? `File PID "${parsed.meta.sourceFile}" diterapkan (${parsed.meta.total.toLocaleString('id-ID')} project).`
        : `File PID "${parsed.meta.sourceFile}" diterapkan di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onPidReset: () => {
    if (builtinPidJson) {
      state.pidData = buildPidDataset(builtinPidJson);
    }
    state.pidFilters = {
      portofolio: '',
      program: '',
      fase: '',
      status: '',
      sortKey: 'no',
      sortDir: 'asc',
      page: 1,
      pageSize: state.pidFilters.pageSize || 100
    };
    state.search.pid = '';
    renderAll();
    showToast('Data PID dikembalikan ke file bawaan (PID_SULBAGSEL.xlsx).');
  },
  openCreatePenetapan: () => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openEditPenetapan: (id) => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'edit', editingId: String(id) };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openViewPenetapan: (id) => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'view', editingId: String(id) };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openGeneratePenetapanPdf: (id, versionOverride) => {
    const record = state.penetapanList.find((p) => String(p.id) === String(id));
    if (!record) return;
    const mitraKey = String(record.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openPenetapanPdfModal({
      record,
      mitra,
      khsData: state.khsData,
      nakerData: state.nakerData,
      initialVersion: versionOverride || state.lastPdfVersion || 'myta',
      onVersionUsed: (ver) => {
        state.lastPdfVersion = ver;
      },
      onToast: showToast
    });
  },
  openDownloadPenetapanPdf: (id) => {
    const record = state.penetapanList.find((p) => String(p.id) === String(id));
    if (!record) return;
    const mitraKey = String(record.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openPenetapanDownloadModal({
      record,
      mitra,
      khsData: state.khsData,
      nakerData: state.nakerData,
      lastVersion: state.lastPdfVersion || 'myta',
      onDownloaded: (ver, filename) => {
        state.lastPdfVersion = ver;
        showToast(`Mengunduh ${filename}`);
      },
      onOpenPreview: (ver) => {
        pageCallbacks.openGeneratePenetapanPdf(id, ver);
      }
    });
  },
  onSavePenetapan: (record) => {
    const { list, persisted } = upsertPenetapan(state.penetapanList, record);
    state.penetapanList = list;
    state.penetapanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-penetapan');
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Penetapan';
    showToast(
      persisted
        ? `Penetapan #${record.id} berhasil ${statusLabel}.`
        : `Penetapan #${record.id} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelPenetapan: (id) => {
    const { list, record, persisted } = cancelPenetapanById(state.penetapanList, id);
    state.penetapanList = list;
    state.penetapanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-penetapan');
    if (record) {
      showToast(
        persisted
          ? `Penetapan #${record.id} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Penetapan #${record.id} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToPenetapanList: () => {
    state.penetapanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-penetapan');
  },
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
  onNakerUpdated: (updatedPerson, persisted) => {
    if (!state.nakerData || !updatedPerson) return;
    const idx = state.nakerData.items.findIndex((item) => String(item.id) === String(updatedPerson.id));
    if (idx !== -1) {
      state.nakerData.items[idx] = { ...updatedPerson };
      recomputeNakerMeta(state.nakerData);
      renderAll();
      showToast(
        persisted
          ? `Data naker "${updatedPerson.nama}" berhasil diperbarui.`
          : `Perubahan "${updatedPerson.nama}" berlaku pada sesi ini (penyimpanan lokal terbatas).`
      );
    }
  },
  onNakerCreated: (newPerson, persisted) => {
    if (!state.nakerData || !newPerson) return;
    state.nakerData.items.unshift({ ...newPerson });
    recomputeNakerMeta(state.nakerData);
    renderAll();
    showToast(
      persisted
        ? `Naker "${newPerson.nama}" berhasil ditambahkan.`
        : `Naker "${newPerson.nama}" ditambahkan pada sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onNakerDeleted: (deletedIds, deletedNames = []) => {
    if (!state.nakerData) return;
    const idSet = new Set((Array.isArray(deletedIds) ? deletedIds : [deletedIds]).map(String));
    state.nakerData.items = state.nakerData.items.filter((item) => !idSet.has(String(item.id)));
    for (const id of idSet) {
      state.nakerSelectedIds.delete(id);
    }
    recomputeNakerMeta(state.nakerData);
    if (
      state.nakerFilters.instansi &&
      !(state.nakerData.meta?.instansiList || []).includes(state.nakerFilters.instansi)
    ) {
      state.nakerFilters.instansi = '';
    }
    renderAll();
    const msg =
      idSet.size === 1 && deletedNames[0]
        ? `Naker "${deletedNames[0]}" berhasil dihapus.`
        : `${idSet.size} data naker berhasil dihapus.`;
    showToast(msg);
  },
  onKhsChanged: () => {
    if (state.khsData) {
      state.penetapanList = state.penetapanList.map((item) =>
        recomputeRecordSummary(item, state.khsData)
      );
    }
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
      applyKhsOverrides(state.khsData).then(() => {
        state.penetapanList = state.penetapanList.map((item) =>
          recomputeRecordSummary(item, state.khsData)
        );
        renderAll();
      });
    }
  }
};

function renderPage() {
  if (state.route !== 'osp-fo-penetapan') {
    destroyPenetapanActionMenu();
  }
  if (state.route !== 'osp-fo-create-penetapan') {
    destroyPenetapanSuggestPopover();
  }

  if (state.loading) {
    mainEl.innerHTML = renderLoadingState(
      'Memuat data Mitra, KHS, PID_SULBAGSEL, dan DATA_NAKER...'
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

  if (state.route === 'naker') {
    renderNakerPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'pid') {
    renderPidPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-penetapan') {
    renderPenetapanListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-penetapan') {
    renderPenetapanFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'mitra') {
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

function navigate(route, options = {}) {
  const target = VALID_ROUTES.has(route) ? route : 'overview';
  if (target !== 'osp-fo-penetapan') {
    destroyPenetapanActionMenu();
  }
  if (target !== 'osp-fo-create-penetapan') {
    destroyPenetapanSuggestPopover();
  }
  if (target === 'osp-fo-create-penetapan' && !options.preserveEditor) {
    state.penetapanEditor = { mode: 'create', editingId: null };
  }
  if (target === 'osp-fo-penetapan' || target === 'osp-fo-create-penetapan') {
    state.ospFoMenuOpen = true;
  }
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
    const [mitraRes, khsRes, pidRes, nakerRes] = await Promise.all([
      fetch('./data/mitra.json'),
      fetch('./data/khs.json'),
      fetch('./data/pid.json'),
      fetch('./data/naker.json')
    ]);
    if (!mitraRes.ok || !khsRes.ok || !pidRes.ok || !nakerRes.ok) {
      throw new Error(
        `Status respons tidak valid (Mitra: ${mitraRes.status}, KHS: ${khsRes.status}, PID: ${pidRes.status}, Naker: ${nakerRes.status}).`
      );
    }
    state.mitraData = await mitraRes.json();
    applyMitraOverrides(state.mitraData);
    state.khsData = await khsRes.json();
    builtinKhsSheets = JSON.parse(JSON.stringify(state.khsData.sheets));
    await applyKhsOverrides(state.khsData);
    builtinPidJson = await pidRes.json();
    state.pidData = await applyPidOverride(builtinPidJson);
    state.nakerData = await nakerRes.json();
    applyNakerOverrides(state.nakerData);
    state.penetapanList = loadPenetapanList(state.khsData);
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
    destroyPenetapanSuggestPopover();
    destroyPenetapanActionMenu();
  }
});

window.addEventListener('hashchange', () => {
  const next = readRouteFromHash();
  if (next !== state.route) {
    if (next === 'osp-fo-create-penetapan') {
      state.penetapanEditor = { mode: 'create', editingId: null };
    }
    if (next === 'osp-fo-penetapan' || next === 'osp-fo-create-penetapan') {
      state.ospFoMenuOpen = true;
    }
    state.route = next;
    renderAll();
  }
});

applyTheme(state.theme);
renderAll();
loadData();
