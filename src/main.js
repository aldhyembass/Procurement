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
  buildPenetapanRows,
  loadPenetapanList,
  recomputeRecordSummary,
  savePenetapanList,
  syncPenetapanFromPelimpahan,
  upsertPenetapan
} from './utils/penetapanStore.js';
import {
  cancelPelimpahanById,
  loadPelimpahanList,
  recomputePelimpahanSummary,
  savePelimpahanList,
  upsertPelimpahan
} from './utils/pelimpahanStore.js';
import {
  buildKesanggupanRows,
  cancelKesanggupanById,
  loadKesanggupanList,
  saveKesanggupanList,
  upsertKesanggupan
} from './utils/kesanggupanStore.js';
import {
  buildPesananRows,
  cancelPesananById,
  loadPesananList,
  savePesananList,
  upsertPesanan
} from './utils/pesananStore.js';
import {
  buildUtAbdRows,
  cancelUtAbdById,
  loadUtAbdList,
  saveUtAbdList,
  upsertUtAbd
} from './utils/utAbdStore.js';
import {
  buildAktualRows,
  cancelAktualById,
  loadAktualList,
  saveAktualList,
  upsertAktual
} from './utils/aktualStore.js';
import {
  addManualPidRecord,
  applyPidOverride,
  buildPidDataset,
  deleteManualPidRecord,
  loadManualPidRecords,
  rebuildActivePidDataset
} from './utils/pidStore.js';
import { applyNakerOverrides, recomputeNakerMeta } from './utils/nakerStore.js';
import {
  formatOspFoId,
  normalizePelimpahanId,
  normalizePenetapanId,
  normalizeUtAbdId
} from './utils/ospFoIds.js';
import {
  getDashboardExportPayload,
  renderDashboardPage
} from './pages/dashboard.js';
import {
  destroyKhsPageResources,
  getKhsExportPayload,
  renderKhsPage
} from './pages/khs.js';
import { getMitraExportPayload, renderMitraPage } from './pages/mitra.js';
import { getNakerExportPayload, renderNakerPage } from './pages/naker.js';
import {
  destroyPelimpahanFormResources,
  renderPelimpahanFormPage
} from './pages/pelimpahanForm.js';
import {
  destroyPelimpahanActionMenu,
  getPelimpahanExportPayload,
  renderPelimpahanListPage
} from './pages/pelimpahanList.js';
import {
  destroyKesanggupanFormResources,
  renderKesanggupanFormPage
} from './pages/kesanggupanForm.js';
import {
  destroyKesanggupanActionMenu,
  getKesanggupanExportPayload,
  renderKesanggupanListPage
} from './pages/kesanggupanList.js';
import {
  destroyPesananFormResources,
  renderPesananFormPage
} from './pages/pesananForm.js';
import {
  destroyPesananActionMenu,
  getPesananExportPayload,
  renderPesananListPage
} from './pages/pesananList.js';
import {
  destroyUtAbdFormResources,
  renderUtAbdFormPage
} from './pages/utAbdForm.js';
import {
  destroyUtAbdActionMenu,
  getUtAbdExportPayload,
  renderUtAbdListPage
} from './pages/utAbdList.js';
import {
  destroyAktualFormResources,
  renderAktualFormPage
} from './pages/aktualForm.js';
import {
  destroyAktualActionMenu,
  getAktualExportPayload,
  renderAktualListPage
} from './pages/aktualList.js';
import {
  destroyPenetapanFormResources,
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
  openAktualGenerateModal,
  openKesanggupanPdfModal,
  openPenetapanDownloadModal,
  openPenetapanPdfModal,
  openPesananPdfModal,
  openPinDeleteModal,
  openUtAbdGenerateModal
} from './components/modal.js';
import {
  clearStageSuppression,
  executeCascadeDelete,
  OSP_FO_DELETE_PIN,
  resolveCascadeDeleteTargets
} from './utils/ospFoCascadeDelete.js';

const VALID_ROUTES = new Set([
  'overview',
  'osp-fo-pelimpahan',
  'osp-fo-create-pelimpahan',
  'osp-fo-penetapan',
  'osp-fo-create-penetapan',
  'osp-fo-kesanggupan',
  'osp-fo-create-kesanggupan',
  'osp-fo-pesanan',
  'osp-fo-create-pesanan',
  'osp-fo-ut-abd',
  'osp-fo-create-ut-abd',
  'osp-fo-aktual',
  'osp-fo-create-aktual',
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
  sapData: null,
  lastPdfVersion: 'myta',
  lastManualBoqOrientation: 'portrait',
  lastAktualBoqOrientation: 'portrait',
  lastAktualTkOrientation: 'landscape',
  pelimpahanList: [],
  penetapanList: [],
  kesanggupanList: [],
  pesananList: [],
  utAbdList: [],
  aktualList: [],
  search: {
    overview: '',
    pelimpahan: '',
    penetapan: '',
    kesanggupan: '',
    pesanan: '',
    utAbd: '',
    aktual: '',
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
  pelimpahanFilters: {
    id: '',
    uraian: '',
    surat: '',
    branch: '',
    status: ''
  },
  pelimpahanEditor: {
    mode: 'create',
    editingId: null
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
    editingId: null,
    pelimpahanId: null
  },
  kesanggupanFilters: {
    id: '',
    mitra: '',
    uraian: '',
    surat: '',
    branch: '',
    status: ''
  },
  kesanggupanEditor: {
    mode: 'create',
    penetapanId: null
  },
  pesananFilters: {
    id: '',
    mitra: '',
    uraian: '',
    surat: '',
    branch: '',
    status: ''
  },
  pesananEditor: {
    mode: 'create',
    penetapanId: null
  },
  utAbdFilters: {
    id: '',
    mitra: '',
    uraian: '',
    surat: '',
    branch: '',
    status: ''
  },
  utAbdEditor: {
    mode: 'create',
    utId: null,
    penetapanId: null,
    batchIndex: 1,
    parentUtId: ''
  },
  aktualFilters: {
    id: '',
    mitra: '',
    uraian: '',
    jenis: '',
    branch: '',
    status: ''
  },
  aktualEditor: {
    mode: 'create',
    utId: null,
    penetapanId: null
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
  const draftPelimpahan = state.pelimpahanList.filter((p) => p.status === 'Draft Pelimpahan').length;
  if (draftPelimpahan > 0) {
    items.push({
      title: `${draftPelimpahan} Pelimpahan berstatus Draft`,
      desc: 'Klik untuk melengkapi pengajuan Pelimpahan Mitra OSP-FO.',
      action: 'open-pelimpahan'
    });
  }
  const createPenCount = buildPenetapanRows(
    state.penetapanList,
    state.pelimpahanList,
    state.khsData
  ).filter((p) => p.status === 'Create Penetapan').length;
  if (createPenCount > 0) {
    items.push({
      title: `${createPenCount} Penetapan perlu dibuat`,
      desc: 'Klik untuk melihat Pelimpahan Mitra Done yang menunggu penetapan mitra.',
      action: 'open-penetapan-create'
    });
  }
  const draftPenetapan = state.penetapanList.filter((p) => p.status === 'Draft Penetapan').length;
  if (draftPenetapan > 0) {
    items.push({
      title: `${draftPenetapan} Penetapan berstatus Draft`,
      desc: 'Klik untuk membuka daftar surat penetapan OSP-FO.',
      action: 'open-penetapan'
    });
  }
  const createKsgCount = buildKesanggupanRows(state.penetapanList, state.kesanggupanList).filter(
    (k) => k.status === 'Create Kesanggupan'
  ).length;
  if (createKsgCount > 0) {
    items.push({
      title: `${createKsgCount} Kesanggupan perlu dibuat`,
      desc: 'Klik untuk membuka Penetapan Done yang menunggu Surat Kesanggupan.',
      action: 'open-kesanggupan'
    });
  }
  const createPsnCount = buildPesananRows(
    state.penetapanList,
    state.kesanggupanList,
    state.pesananList
  ).filter((p) => p.status === 'Create Pesanan').length;
  if (createPsnCount > 0) {
    items.push({
      title: `${createPsnCount} Pesanan perlu dibuat`,
      desc: 'Klik untuk membuka Kesanggupan Done yang menunggu PO SAP.',
      action: 'open-pesanan'
    });
  }
  const createUtCount = buildUtAbdRows(
    state.penetapanList,
    state.kesanggupanList,
    state.pesananList,
    state.utAbdList
  ).filter((u) => u.status === 'Create UT & ABD').length;
  if (createUtCount > 0) {
    items.push({
      title: `${createUtCount} UT & ABD perlu dibuat`,
      desc: 'Klik untuk membuka Pesanan Done yang menunggu BAUT & BA ABD.',
      action: 'open-ut-abd'
    });
  }
  const createAktualCount = buildAktualRows(
    state.penetapanList,
    state.kesanggupanList,
    state.pesananList,
    state.utAbdList,
    state.aktualList
  ).filter((a) => a.status === 'Create Aktual').length;
  if (createAktualCount > 0) {
    items.push({
      title: `${createAktualCount} Aktual perlu diisi`,
      desc: 'Klik untuk membuka UT & ABD Done yang menunggu rekonsiliasi BOQ Aktual.',
      action: 'open-aktual'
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
  if (status === 'Create Penetapan') return `<span class="badge badge-ok">Create Penetapan</span>`;
  if (status === 'Create Kesanggupan') return `<span class="badge badge-ok">Create Kesanggupan</span>`;
  if (status === 'Create Pesanan') return `<span class="badge badge-ok">Create Pesanan</span>`;
  if (status === 'Create UT & ABD') return `<span class="badge badge-ok">Create UT &amp; ABD</span>`;
  if (status === 'Create Aktual') return `<span class="badge badge-ok">Create Aktual</span>`;
  if (status === 'Done') return `<span class="badge badge-done">Done</span>`;
  if (status === 'Cancel') return `<span class="badge badge-alert">Cancel</span>`;
  if (status === 'Draft Pelimpahan') return `<span class="badge badge-warn">Draft Pelimpahan</span>`;
  if (status === 'Draft Kesanggupan') return `<span class="badge badge-warn">Draft Kesanggupan</span>`;
  if (status === 'Draft Pesanan') return `<span class="badge badge-warn">Draft Pesanan</span>`;
  if (status === 'Draft UT & ABD') return `<span class="badge badge-warn">Draft UT &amp; ABD</span>`;
  if (status === 'Draft Aktual') return `<span class="badge badge-warn">Draft Aktual</span>`;
  return `<span class="badge badge-warn">Draft Penetapan</span>`;
}

function pageMetaForRoute(route) {
  if (route === 'osp-fo-aktual') {
    return {
      docTitle: 'Procurement | List Aktual OSP-FO',
      title: 'List Aktual',
      subtitleHtml: 'Rekonsiliasi BOQ Aktual, Tambah/Kurang, Lampiran Rekon &amp; BA Rekon Pekerjaan',
      searchKey: 'aktual',
      searchPlaceholder: 'Cari AK, UT, PO, mitra, jenis tagihan',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-aktual') {
    const requestedUtId = state.aktualEditor?.utId ? normalizeUtAbdId(state.aktualEditor.utId) : '';
    const existingAkt = requestedUtId
      ? state.aktualList.find((a) => normalizeUtAbdId(a.utId) === requestedUtId) || null
      : null;
    const labelId = existingAkt?.id || (requestedUtId ? formatOspFoId('aktual', requestedUtId) : '-');
    if (existingAkt && state.aktualEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Aktual ${labelId}`,
        title: `Detail Aktual ${labelId}`,
        subtitleHtml:
          existingAkt.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat Rekonsiliasi Aktual (Status Cancel)'
            : 'Mode View (Hanya Lihat) - BOQ Aktual &amp; Rekonsiliasi Pekerjaan',
        searchKey: 'aktual',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingAkt.status)
      };
    }
    if (existingAkt && existingAkt.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat Aktual ${labelId}`,
        title: `Detail Aktual ${labelId}`,
        subtitleHtml: 'Riwayat Rekonsiliasi Aktual (Status Cancel)',
        searchKey: 'aktual',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingAkt.status)
      };
    }
    if (existingAkt) {
      return {
        docTitle: `Procurement | Edit Aktual ${labelId}`,
        title: `Edit Aktual ${labelId}`,
        subtitleHtml: 'Pengisian Kuantitas Aktual, Tambah/Kurang &amp; Generate 5 Dokumen PDF',
        searchKey: 'aktual',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingAkt.status)
      };
    }
    return {
      docTitle: `Procurement | Create Aktual ${labelId}`,
      title: `Create Aktual ${labelId}`,
      subtitleHtml: 'Input Kuantitas Aktual per LOP, Ekstraksi BOQ UT &amp; Generate 5 Dokumen',
      searchKey: 'aktual',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: statusPillHtml('Create Aktual')
    };
  }
  if (route === 'osp-fo-ut-abd') {
    return {
      docTitle: 'Procurement | List UT & ABD OSP-FO',
      title: 'UT & ABD',
      subtitleHtml: 'Daftar Berita Acara Uji Terima (BAUT) &amp; As-Built Drawing (BA ABD)',
      searchKey: 'utAbd',
      searchPlaceholder: 'Cari UT, PO, BAUT, BA ABD, mitra',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-ut-abd') {
    const requestedUtId = state.utAbdEditor?.utId ? normalizeUtAbdId(state.utAbdEditor.utId) : '';
    const targetId = state.utAbdEditor?.penetapanId;
    const targetBatchIndex = Math.max(1, Math.floor(Number(state.utAbdEditor?.batchIndex) || 1));
    const existingUt = requestedUtId
      ? state.utAbdList.find((u) => normalizeUtAbdId(u.id) === requestedUtId) || null
      : targetId !== null && targetId !== undefined
        ? state.utAbdList.find(
            (u) =>
              normalizePenetapanId(u.penetapanId) === normalizePenetapanId(targetId) &&
              Math.max(1, Math.floor(Number(u.batchIndex) || 1)) === targetBatchIndex
          ) || null
        : null;
    const labelId =
      existingUt?.id ||
      requestedUtId ||
      (targetId ? formatOspFoId('ujiTerima', targetId) : '-');
    if (existingUt && state.utAbdEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View UT & ABD ${labelId}`,
        title: `Detail UT & ABD ${labelId}`,
        subtitleHtml:
          existingUt.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat UT &amp; ABD (Status Cancel)'
            : 'Mode View (Hanya Lihat) - Uji Terima (BAUT) &amp; BA ABD',
        searchKey: 'utAbd',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingUt.status)
      };
    }
    if (existingUt && existingUt.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat UT & ABD ${labelId}`,
        title: `Detail UT & ABD ${labelId}`,
        subtitleHtml: 'Riwayat UT &amp; ABD (Status Cancel)',
        searchKey: 'utAbd',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingUt.status)
      };
    }
    if (existingUt) {
      return {
        docTitle: `Procurement | Edit UT & ABD ${labelId}`,
        title: `Edit UT & ABD ${labelId}`,
        subtitleHtml: 'Pengelompokan Tanggal Uji Terima, Nomor BAUT &amp; BA ABD',
        searchKey: 'utAbd',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingUt.status)
      };
    }
    return {
      docTitle: `Procurement | Create UT & ABD ${labelId}`,
      title: `Create UT & ABD ${labelId}`,
      subtitleHtml: 'Atur Keterlambatan per LOP, Opsi DROP/PARSIAL, BAUT &amp; BA ABD',
      searchKey: 'utAbd',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: statusPillHtml('Create UT & ABD')
    };
  }
  if (route === 'osp-fo-pelimpahan') {
    return {
      docTitle: 'Procurement | Pelimpahan Mitra OSP-FO',
      title: 'Pelimpahan Mitra',
      subtitleHtml: 'Pengajuan Justifikasi Kebutuhan &amp; NDE Pelimpahan sebelum Penetapan Mitra',
      searchKey: 'pelimpahan',
      searchPlaceholder: 'Cari ID, ARINA, NDE, atau pekerjaan',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-pelimpahan') {
    const editingId = state.pelimpahanEditor?.editingId;
    const existingPlm =
      editingId !== null && editingId !== undefined
        ? state.pelimpahanList.find(
            (p) => normalizePelimpahanId(p.id) === normalizePelimpahanId(editingId)
          ) || null
        : null;
    if (existingPlm && state.pelimpahanEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Pelimpahan ${existingPlm.id}`,
        title: `Detail Pelimpahan ${existingPlm.id}`,
        subtitleHtml:
          existingPlm.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat Pelimpahan Mitra (Status Cancel)'
            : 'Mode View (Hanya Lihat) - Pengajuan Pelimpahan Mitra',
        searchKey: 'pelimpahan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPlm.status)
      };
    }
    if (existingPlm && existingPlm.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat Pelimpahan ${existingPlm.id}`,
        title: `Detail Pelimpahan ${existingPlm.id}`,
        subtitleHtml: 'Riwayat Pelimpahan Mitra (Status Cancel)',
        searchKey: 'pelimpahan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPlm.status)
      };
    }
    if (existingPlm) {
      return {
        docTitle: `Procurement | Edit Pelimpahan ${existingPlm.id}`,
        title: `Edit Pelimpahan ${existingPlm.id}`,
        subtitleHtml: 'Form Pengajuan Pelimpahan Mitra (Justifikasi &amp; NDE)',
        searchKey: 'pelimpahan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPlm.status)
      };
    }
    return {
      docTitle: 'Procurement | Create Pelimpahan Mitra OSP-FO',
      title: 'Create Pelimpahan',
      subtitleHtml: 'Input Pengajuan, Justifikasi Kebutuhan, NDE Pelimpahan &amp; BOQ',
      searchKey: 'pelimpahan',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-pesanan') {
    return {
      docTitle: 'Procurement | List Pesanan OSP-FO',
      title: 'List Pesanan',
      subtitleHtml: 'Daftar Surat Pesanan Mitra &amp; Validasi PO SAP',
      searchKey: 'pesanan',
      searchPlaceholder: 'Cari PO, mitra, atau pekerjaan',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-pesanan') {
    const targetId = state.pesananEditor?.penetapanId;
    const existingPsn =
      targetId !== null && targetId !== undefined
        ? state.pesananList.find((p) => normalizePenetapanId(p.penetapanId) === normalizePenetapanId(targetId)) || null
        : null;
    const labelId = targetId ? formatOspFoId('pesanan', targetId) : '-';
    if (existingPsn && state.pesananEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Pesanan ${labelId}`,
        title: `Detail Pesanan ${labelId}`,
        subtitleHtml:
          existingPsn.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat Surat Pesanan (Status Cancel)'
            : 'Mode View (Hanya Lihat) - Surat Pesanan Mitra &amp; PO SAP',
        searchKey: 'pesanan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPsn.status)
      };
    }
    if (existingPsn && existingPsn.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat Pesanan ${labelId}`,
        title: `Detail Pesanan ${labelId}`,
        subtitleHtml: 'Riwayat Surat Pesanan Mitra (Status Cancel)',
        searchKey: 'pesanan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPsn.status)
      };
    }
    if (existingPsn) {
      return {
        docTitle: `Procurement | Edit Pesanan ${labelId}`,
        title: `Edit Pesanan ${labelId}`,
        subtitleHtml: 'Upload &amp; Validasi PO SAP terhadap Penetapan',
        searchKey: 'pesanan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingPsn.status)
      };
    }
    return {
      docTitle: `Procurement | Create Pesanan ${labelId}`,
      title: `Create Pesanan ${labelId}`,
      subtitleHtml: 'Upload PO SAP (PDF) dan Cek Keselarasan BOQ Penetapan',
      searchKey: 'pesanan',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: statusPillHtml('Create Pesanan')
    };
  }
  if (route === 'osp-fo-kesanggupan') {
    return {
      docTitle: 'Procurement | List Kesanggupan OSP-FO',
      title: 'List Kesanggupan',
      subtitleHtml: 'Daftar Surat Kesanggupan Mitra untuk Penetapan berstatus Done',
      searchKey: 'kesanggupan',
      searchPlaceholder: 'Cari mitra, nomor surat, atau pekerjaan',
      hideTools: false,
      badgeHtml: ''
    };
  }
  if (route === 'osp-fo-create-kesanggupan') {
    const targetId = state.kesanggupanEditor?.penetapanId;
    const existingKsg =
      targetId !== null && targetId !== undefined
        ? state.kesanggupanList.find((k) => normalizePenetapanId(k.penetapanId) === normalizePenetapanId(targetId)) || null
        : null;
    const labelId = targetId ? formatOspFoId('kesanggupan', targetId) : '-';
    if (existingKsg && state.kesanggupanEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Kesanggupan ${labelId}`,
        title: `Detail Kesanggupan ${labelId}`,
        subtitleHtml:
          existingKsg.status === 'Cancel'
            ? 'Mode View (Hanya Lihat) - Riwayat Surat Kesanggupan (Status Cancel)'
            : 'Mode View (Hanya Lihat) - Surat Kesanggupan Mitra',
        searchKey: 'kesanggupan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingKsg.status)
      };
    }
    if (existingKsg && existingKsg.status === 'Cancel') {
      return {
        docTitle: `Procurement | Riwayat Kesanggupan ${labelId}`,
        title: `Detail Kesanggupan ${labelId}`,
        subtitleHtml: 'Riwayat Surat Kesanggupan Mitra (Status Cancel)',
        searchKey: 'kesanggupan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingKsg.status)
      };
    }
    if (existingKsg) {
      return {
        docTitle: `Procurement | Edit Kesanggupan ${labelId}`,
        title: `Edit Kesanggupan ${labelId}`,
        subtitleHtml: 'Form Surat Kesanggupan Pekerjaan OSP-FO',
        searchKey: 'kesanggupan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existingKsg.status)
      };
    }
    return {
      docTitle: `Procurement | Create Kesanggupan ${labelId}`,
      title: `Create Kesanggupan ${labelId}`,
      subtitleHtml: 'Input Nomor & Tanggal Surat Kesanggupan dari Mitra',
      searchKey: 'kesanggupan',
      searchPlaceholder: '',
      hideTools: true,
      badgeHtml: statusPillHtml('Create Kesanggupan')
    };
  }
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
        ? state.penetapanList.find((p) => normalizePenetapanId(p.id) === normalizePenetapanId(editingId)) || null
        : null;
    if (existing && state.penetapanEditor?.mode === 'view') {
      return {
        docTitle: `Procurement | View Penetapan ${existing.id}`,
        title: `Detail Penetapan ${existing.id}`,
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
        docTitle: `Procurement | Riwayat Penetapan ${existing.id}`,
        title: `Detail Penetapan ${existing.id}`,
        subtitleHtml: 'Riwayat Surat Penetapan Pekerjaan (Status Cancel)',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existing.status)
      };
    }
    if (existing) {
      return {
        docTitle: `Procurement | Edit Penetapan ${existing.id}`,
        title: `Edit Penetapan ${existing.id}`,
        subtitleHtml: 'Form Surat Penetapan Pekerjaan',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml(existing.status)
      };
    }
    if (state.penetapanEditor?.pelimpahanId) {
      const plmId = normalizePelimpahanId(state.penetapanEditor.pelimpahanId);
      return {
        docTitle: `Procurement | Create Penetapan dari ${plmId}`,
        title: `Create Penetapan dari ${plmId}`,
        subtitleHtml: 'Lengkapi Mitra, Nomor Surat &amp; Tanggal Penetapan dari Pelimpahan Mitra',
        searchKey: 'penetapan',
        searchPlaceholder: '',
        hideTools: true,
        badgeHtml: statusPillHtml('Create Penetapan')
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
  } else if (state.route === 'osp-fo-pelimpahan') {
    payload = getPelimpahanExportPayload(state);
  } else if (state.route === 'osp-fo-penetapan') {
    payload = getPenetapanExportPayload(state);
  } else if (state.route === 'osp-fo-kesanggupan') {
    payload = getKesanggupanExportPayload(state);
  } else if (state.route === 'osp-fo-pesanan') {
    payload = getPesananExportPayload(state);
  } else if (state.route === 'osp-fo-ut-abd') {
    payload = getUtAbdExportPayload(state);
  } else if (state.route === 'osp-fo-aktual') {
    payload = getAktualExportPayload(state);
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
    if (
      state.route === 'osp-fo-pelimpahan' ||
      state.route === 'osp-fo-penetapan' ||
      state.route === 'osp-fo-kesanggupan' ||
      state.route === 'osp-fo-pesanan' ||
      state.route === 'osp-fo-ut-abd' ||
      state.route === 'osp-fo-aktual'
    ) {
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
      } else if (action === 'open-pelimpahan') {
        state.pelimpahanFilters = { id: '', uraian: '', surat: '', branch: '', status: 'Draft Pelimpahan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-pelimpahan');
      } else if (action === 'open-penetapan-create') {
        state.penetapanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Create Penetapan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-penetapan');
      } else if (action === 'open-penetapan') {
        state.penetapanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Draft Penetapan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-penetapan');
      } else if (action === 'open-kesanggupan') {
        state.kesanggupanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Create Kesanggupan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-kesanggupan');
      } else if (action === 'open-pesanan') {
        state.pesananFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Create Pesanan' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-pesanan');
      } else if (action === 'open-ut-abd') {
        state.utAbdFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: 'Create UT & ABD' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-ut-abd');
      } else if (action === 'open-aktual') {
        state.aktualFilters = { id: '', mitra: '', uraian: '', jenis: '', branch: '', status: 'Create Aktual' };
        state.ospFoMenuOpen = true;
        navigate('osp-fo-aktual');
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
    state.pidData = buildPidDataset(parsed, loadManualPidRecords());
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
      state.pidData = buildPidDataset(builtinPidJson, loadManualPidRecords());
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
  onPidManualAdded: async (input) => {
    const res = addManualPidRecord(input, state.pidData);
    if (!res.ok) return res;
    state.pidData = await rebuildActivePidDataset(builtinPidJson);
    state.pidFilters = {
      portofolio: '',
      program: '',
      fase: '',
      status: '',
      sortKey: 'no',
      sortDir: 'desc',
      page: 1,
      pageSize: state.pidFilters.pageSize || 100
    };
    state.search.pid = '';
    renderAll();
    showToast(
      res.persisted
        ? `PID manual ${res.record.wbs} berhasil ditambahkan.`
        : `PID manual ${res.record.wbs} ditambahkan di sesi ini (penyimpanan lokal terbatas).`
    );
    return res;
  },
  onPidManualDeleted: async (record) => {
    if (!record?.manualId) return;
    const res = deleteManualPidRecord(record.manualId);
    if (!res.ok) return;
    state.pidData = await rebuildActivePidDataset(builtinPidJson);
    renderAll();
    showToast(
      res.persisted
        ? `PID manual ${record.wbs} berhasil dihapus.`
        : `PID manual ${record.wbs} dihapus dari sesi ini.`
    );
  },
  openCreatePelimpahan: () => {
    state.ospFoMenuOpen = true;
    state.pelimpahanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-create-pelimpahan', { preserveEditor: true });
  },
  openEditPelimpahan: (id) => {
    state.ospFoMenuOpen = true;
    state.pelimpahanEditor = { mode: 'edit', editingId: normalizePelimpahanId(id) };
    navigate('osp-fo-create-pelimpahan', { preserveEditor: true });
  },
  openViewPelimpahan: (id) => {
    state.ospFoMenuOpen = true;
    state.pelimpahanEditor = { mode: 'view', editingId: normalizePelimpahanId(id) };
    navigate('osp-fo-create-pelimpahan', { preserveEditor: true });
  },
  onSavePelimpahan: (record) => {
    const { list, persisted } = upsertPelimpahan(state.pelimpahanList, record);
    state.pelimpahanList = list;
    const plmId = normalizePelimpahanId(record.id);
    if (record.status === 'Done') {
      clearStageSuppression('penetapan', plmId);
    }
    const savedPlm = list.find((p) => normalizePelimpahanId(p.id) === plmId) || record;
    const syncRes = syncPenetapanFromPelimpahan(state.penetapanList, savedPlm, state.khsData);
    if (syncRes.changed) {
      state.penetapanList = syncRes.list;
    }
    state.pelimpahanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-pelimpahan');
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Pelimpahan';
    const syncSuffix = syncRes.changed ? ' Penetapan terkait ikut disinkronkan.' : '';
    showToast(
      persisted
        ? `Pelimpahan ${plmId} berhasil ${statusLabel}.${syncSuffix}`
        : `Pelimpahan ${plmId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).${syncSuffix}`
    );
  },
  onCancelPelimpahan: (id) => {
    const { list, record, persisted } = cancelPelimpahanById(state.pelimpahanList, id);
    state.pelimpahanList = list;
    if (record) {
      const syncRes = syncPenetapanFromPelimpahan(state.penetapanList, record, state.khsData);
      if (syncRes.changed) {
        state.penetapanList = syncRes.list;
      }
    }
    state.pelimpahanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-pelimpahan');
    if (record) {
      showToast(
        persisted
          ? `Pelimpahan ${record.id} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Pelimpahan ${record.id} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToPelimpahanList: () => {
    state.pelimpahanEditor = { mode: 'create', editingId: null };
    navigate('osp-fo-pelimpahan');
  },
  openCreatePenetapanFromPelimpahan: (pelimpahanId) => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = {
      mode: 'create',
      editingId: null,
      pelimpahanId: normalizePelimpahanId(pelimpahanId)
    };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openCreatePenetapan: () => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openEditPenetapan: (id) => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'edit', editingId: normalizePenetapanId(id), pelimpahanId: null };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openViewPenetapan: (id) => {
    state.ospFoMenuOpen = true;
    state.penetapanEditor = { mode: 'view', editingId: normalizePenetapanId(id), pelimpahanId: null };
    navigate('osp-fo-create-penetapan', { preserveEditor: true });
  },
  openGeneratePenetapanPdf: (id, versionOverride, orientOverride) => {
    const targetId = normalizePenetapanId(id);
    const record = state.penetapanList.find((p) => normalizePenetapanId(p.id) === targetId);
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
      initialBoqOrientation: orientOverride || state.lastManualBoqOrientation || 'portrait',
      onVersionUsed: (ver) => {
        state.lastPdfVersion = ver;
      },
      onBoqOrientationUsed: (orient) => {
        state.lastManualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
      },
      onToast: showToast
    });
  },
  openDownloadPenetapanPdf: (id) => {
    const targetId = normalizePenetapanId(id);
    const record = state.penetapanList.find((p) => normalizePenetapanId(p.id) === targetId);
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
      initialBoqOrientation: state.lastManualBoqOrientation || 'portrait',
      onDownloaded: (ver, filename) => {
        state.lastPdfVersion = ver;
        showToast(`Mengunduh ${filename}`);
      },
      onBoqOrientationUsed: (orient) => {
        state.lastManualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
      },
      onOpenPreview: (ver, orient) => {
        pageCallbacks.openGeneratePenetapanPdf(id, ver, orient);
      },
      onToast: showToast
    });
  },
  onSavePenetapan: (record) => {
    const { list, persisted } = upsertPenetapan(state.penetapanList, record);
    state.penetapanList = list;
    state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
    const penId = normalizePenetapanId(record.id);
    if (record.pelimpahanId) {
      clearStageSuppression('penetapan', record.pelimpahanId);
    }
    if (record.status === 'Done') {
      clearStageSuppression('kesanggupan', penId);
    }
    navigate('osp-fo-penetapan');
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Penetapan';
    showToast(
      persisted
        ? `Penetapan ${penId} berhasil ${statusLabel}.`
        : `Penetapan ${penId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelPenetapan: (id) => {
    const { list, record, persisted } = cancelPenetapanById(state.penetapanList, id);
    state.penetapanList = list;
    state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
    navigate('osp-fo-penetapan');
    if (record) {
      showToast(
        persisted
          ? `Penetapan ${record.id} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Penetapan ${record.id} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToPenetapanList: () => {
    state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
    navigate('osp-fo-penetapan');
  },
  onPdfVersionChanged: (ver) => {
    state.lastPdfVersion = ver === 'manual' ? 'manual' : 'myta';
  },
  onBoqOrientationChanged: (orient) => {
    state.lastManualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
  },
  onRequestDeleteOspFoJob: ({
    sourceStage = '',
    pelimpahanId = '',
    penetapanId = '',
    utId = '',
    batchIndex = 0,
    aktualId = '',
    displayId = '',
    namaPekerjaan = '',
    mitra = '-'
  } = {}) => {
    const targets = resolveCascadeDeleteTargets(
      { sourceStage, pelimpahanId, penetapanId, utId, batchIndex, aktualId },
      {
        pelimpahanList: state.pelimpahanList,
        penetapanList: state.penetapanList,
        kesanggupanList: state.kesanggupanList,
        pesananList: state.pesananList,
        utAbdList: state.utAbdList,
        aktualList: state.aktualList
      }
    );
    const labelId = displayId || aktualId || utId || penetapanId || pelimpahanId || '-';
    openPinDeleteModal({
      title: `Hapus Pekerjaan ${labelId}?`,
      message: targets.scopeMessage,
      jobTitle: targets.namaPekerjaan !== '-' ? targets.namaPekerjaan : namaPekerjaan || '-',
      mitra: targets.mitra !== '-' ? targets.mitra : mitra || '-',
      affectedEntries: targets.affectedEntries,
      expectedPin: OSP_FO_DELETE_PIN,
      onConfirm: async () => {
        const res = await executeCascadeDelete(targets, {
          pelimpahanList: state.pelimpahanList,
          penetapanList: state.penetapanList,
          kesanggupanList: state.kesanggupanList,
          pesananList: state.pesananList,
          utAbdList: state.utAbdList,
          aktualList: state.aktualList
        });
        state.pelimpahanList = res.pelimpahanList;
        state.penetapanList = res.penetapanList;
        state.kesanggupanList = res.kesanggupanList;
        state.pesananList = res.pesananList;
        state.utAbdList = res.utAbdList;
        state.aktualList = res.aktualList;

        if (
          targets.deleteLevels.pelimpahan &&
          state.pelimpahanEditor?.editingId &&
          targets.linkedPelimpahanIds.has(normalizePelimpahanId(state.pelimpahanEditor.editingId))
        ) {
          state.pelimpahanEditor = { mode: 'create', editingId: null };
        }
        if (
          targets.deleteLevels.penetapan &&
          ((state.penetapanEditor?.editingId &&
            targets.linkedPenetapanIds.has(normalizePenetapanId(state.penetapanEditor.editingId))) ||
            (state.penetapanEditor?.pelimpahanId &&
              targets.linkedPelimpahanIds.has(normalizePelimpahanId(state.penetapanEditor.pelimpahanId))))
        ) {
          state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
        }
        if (
          targets.deleteLevels.kesanggupan &&
          state.kesanggupanEditor?.penetapanId &&
          targets.linkedPenetapanIds.has(normalizePenetapanId(state.kesanggupanEditor.penetapanId))
        ) {
          state.kesanggupanEditor = { mode: 'create', penetapanId: null };
        }
        if (
          targets.deleteLevels.pesanan &&
          state.pesananEditor?.penetapanId &&
          targets.linkedPenetapanIds.has(normalizePenetapanId(state.pesananEditor.penetapanId))
        ) {
          state.pesananEditor = { mode: 'create', penetapanId: null };
        }
        if (targets.deleteLevels.utAbd && state.utAbdEditor) {
          const edUtNorm = state.utAbdEditor.utId ? normalizeUtAbdId(state.utAbdEditor.utId) : '';
          const edPenNorm = state.utAbdEditor.penetapanId ? normalizePenetapanId(state.utAbdEditor.penetapanId) : '';
          const fullUtReset = !targets.isPartialUtBatch && edPenNorm && targets.linkedPenetapanIds.has(edPenNorm);
          const targetedUtReset = edUtNorm && targets.targetUtIds.has(edUtNorm);
          if (fullUtReset || targetedUtReset) {
            state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
          }
        }
        if (targets.deleteLevels.aktual && state.aktualEditor?.utId) {
          const edAktUtNorm = normalizeUtAbdId(state.aktualEditor.utId);
          if (targets.targetAktualUtIds.has(edAktUtNorm)) {
            state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
          }
        }

        renderAll();
        const deletedSummary = targets.affectedEntries.map((e) => e.id).join(', ') || labelId;
        showToast(
          res.persisted
            ? `Pekerjaan berhasil dihapus dari ${deletedSummary}.`
            : `Pekerjaan dihapus dari ${deletedSummary} pada sesi ini (penyimpanan lokal terbatas).`
        );
      }
    });
  },
  openCreateKesanggupan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.kesanggupanEditor = { mode: 'create', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-kesanggupan', { preserveEditor: true });
  },
  openEditKesanggupan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.kesanggupanEditor = { mode: 'edit', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-kesanggupan', { preserveEditor: true });
  },
  openViewKesanggupan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.kesanggupanEditor = { mode: 'view', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-kesanggupan', { preserveEditor: true });
  },
  openGenerateKesanggupanPdf: (penetapanId, versionOverride) => {
    const idStr = normalizePenetapanId(penetapanId);
    const existingKsg = state.kesanggupanList.find((k) => normalizePenetapanId(k.penetapanId) === idStr) || null;
    const penetapan =
      state.penetapanList.find((p) => normalizePenetapanId(p.id) === idStr) ||
      existingKsg?.penetapanSnapshot ||
      null;
    if (!penetapan) return;
    const mitraKey = String(penetapan.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openKesanggupanPdfModal({
      kesanggupan: existingKsg || {
        id: formatOspFoId('kesanggupan', idStr),
        penetapanId: idStr,
        nomorKesanggupan: '-',
        tanggalKesanggupan: penetapan.tanggalMulai
      },
      penetapan,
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
  onSaveKesanggupan: (record) => {
    const { list, persisted } = upsertKesanggupan(state.kesanggupanList, record);
    state.kesanggupanList = list;
    if (record.status === 'Done') {
      clearStageSuppression('pesanan', record.penetapanId);
    }
    state.kesanggupanEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-kesanggupan');
    const ksgId = formatOspFoId('kesanggupan', record.penetapanId);
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Kesanggupan';
    showToast(
      persisted
        ? `Kesanggupan ${ksgId} berhasil ${statusLabel}.`
        : `Kesanggupan ${ksgId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelKesanggupan: (penetapanId) => {
    const { list, record, persisted } = cancelKesanggupanById(state.kesanggupanList, penetapanId);
    state.kesanggupanList = list;
    state.kesanggupanEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-kesanggupan');
    if (record) {
      const ksgId = formatOspFoId('kesanggupan', record.penetapanId);
      showToast(
        persisted
          ? `Kesanggupan ${ksgId} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Kesanggupan ${ksgId} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToKesanggupanList: () => {
    state.kesanggupanEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-kesanggupan');
  },
  openCreatePesanan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.pesananEditor = { mode: 'create', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-pesanan', { preserveEditor: true });
  },
  openEditPesanan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.pesananEditor = { mode: 'edit', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-pesanan', { preserveEditor: true });
  },
  openViewPesanan: (penetapanId) => {
    state.ospFoMenuOpen = true;
    state.pesananEditor = { mode: 'view', penetapanId: normalizePenetapanId(penetapanId) };
    navigate('osp-fo-create-pesanan', { preserveEditor: true });
  },
  openGeneratePesananPdf: (penetapanId, versionOverride, orientOverride) => {
    const idStr = normalizePenetapanId(penetapanId);
    const existingPsn = state.pesananList.find((p) => normalizePenetapanId(p.penetapanId) === idStr) || null;
    const kesanggupan =
      state.kesanggupanList.find((k) => normalizePenetapanId(k.penetapanId) === idStr) ||
      existingPsn?.kesanggupanSnapshot ||
      null;
    const penetapan =
      state.penetapanList.find((p) => normalizePenetapanId(p.id) === idStr) ||
      kesanggupan?.penetapanSnapshot ||
      existingPsn?.penetapanSnapshot ||
      null;
    if (!penetapan) return;
    const mitraKey = String(penetapan.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openPesananPdfModal({
      pesanan: existingPsn,
      kesanggupan,
      penetapan,
      mitra,
      khsData: state.khsData,
      nakerData: state.nakerData,
      initialVersion: versionOverride || state.lastPdfVersion || 'myta',
      initialBoqOrientation: orientOverride || state.lastManualBoqOrientation || 'portrait',
      onVersionUsed: (ver) => {
        state.lastPdfVersion = ver;
      },
      onBoqOrientationUsed: (orient) => {
        state.lastManualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
      },
      onToast: showToast
    });
  },
  onSavePesanan: (record) => {
    const { list, persisted } = upsertPesanan(state.pesananList, record);
    state.pesananList = list;
    if (record.status === 'Done') {
      clearStageSuppression('ut-abd', record.penetapanId);
    }
    state.pesananEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-pesanan');
    const spId = formatOspFoId('pesanan', record.penetapanId);
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Pesanan';
    showToast(
      persisted
        ? `Pesanan ${spId} berhasil ${statusLabel}.`
        : `Pesanan ${spId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelPesanan: (penetapanId) => {
    const { list, record, persisted } = cancelPesananById(state.pesananList, penetapanId);
    state.pesananList = list;
    state.pesananEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-pesanan');
    if (record) {
      const spId = formatOspFoId('pesanan', record.penetapanId);
      showToast(
        persisted
          ? `Pesanan ${spId} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Pesanan ${spId} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToPesananList: () => {
    state.pesananEditor = { mode: 'create', penetapanId: null };
    navigate('osp-fo-pesanan');
  },
  openCreateUtAbd: (arg) => {
    const info = typeof arg === 'object' && arg !== null ? arg : { penetapanId: arg };
    state.ospFoMenuOpen = true;
    state.utAbdEditor = {
      mode: 'create',
      utId: info.utId ? normalizeUtAbdId(info.utId) : null,
      penetapanId: info.penetapanId ? normalizePenetapanId(info.penetapanId) : null,
      batchIndex: Math.max(1, Math.floor(Number(info.batchIndex) || 1)),
      parentUtId: info.parentUtId ? normalizeUtAbdId(info.parentUtId) : ''
    };
    navigate('osp-fo-create-ut-abd', { preserveEditor: true });
  },
  openEditUtAbd: (arg) => {
    const info = typeof arg === 'object' && arg !== null ? arg : { penetapanId: arg };
    state.ospFoMenuOpen = true;
    state.utAbdEditor = {
      mode: 'edit',
      utId: info.utId ? normalizeUtAbdId(info.utId) : null,
      penetapanId: info.penetapanId ? normalizePenetapanId(info.penetapanId) : null,
      batchIndex: Math.max(1, Math.floor(Number(info.batchIndex) || 1)),
      parentUtId: info.parentUtId ? normalizeUtAbdId(info.parentUtId) : ''
    };
    navigate('osp-fo-create-ut-abd', { preserveEditor: true });
  },
  openViewUtAbd: (arg) => {
    const info = typeof arg === 'object' && arg !== null ? arg : { penetapanId: arg };
    state.ospFoMenuOpen = true;
    state.utAbdEditor = {
      mode: 'view',
      utId: info.utId ? normalizeUtAbdId(info.utId) : null,
      penetapanId: info.penetapanId ? normalizePenetapanId(info.penetapanId) : null,
      batchIndex: Math.max(1, Math.floor(Number(info.batchIndex) || 1)),
      parentUtId: info.parentUtId ? normalizeUtAbdId(info.parentUtId) : ''
    };
    navigate('osp-fo-create-ut-abd', { preserveEditor: true });
  },
  openGenerateUtAbdModal: (arg, initialDocKey = 'baut-0') => {
    const info = typeof arg === 'object' && arg !== null ? arg : { penetapanId: arg };
    const reqUtId = info.utId ? normalizeUtAbdId(info.utId) : '';
    const reqBatch = Math.max(1, Math.floor(Number(info.batchIndex) || 1));
    const existingUt = reqUtId
      ? state.utAbdList.find((u) => normalizeUtAbdId(u.id) === reqUtId) || null
      : info.penetapanId
        ? state.utAbdList.find(
            (u) =>
              normalizePenetapanId(u.penetapanId) === normalizePenetapanId(info.penetapanId) &&
              Math.max(1, Math.floor(Number(u.batchIndex) || 1)) === reqBatch
          ) || null
        : null;
    const idStr = normalizePenetapanId(info.penetapanId || existingUt?.penetapanId || '');
    const pesanan =
      state.pesananList.find((p) => normalizePenetapanId(p.penetapanId) === idStr) ||
      existingUt?.pesananSnapshot ||
      null;
    const kesanggupan =
      state.kesanggupanList.find((k) => normalizePenetapanId(k.penetapanId) === idStr) ||
      existingUt?.kesanggupanSnapshot ||
      pesanan?.kesanggupanSnapshot ||
      null;
    const penetapan =
      state.penetapanList.find((p) => normalizePenetapanId(p.id) === idStr) ||
      existingUt?.penetapanSnapshot ||
      pesanan?.penetapanSnapshot ||
      kesanggupan?.penetapanSnapshot ||
      null;
    if (!penetapan) return;
    const mitraKey = String(penetapan.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openUtAbdGenerateModal({
      utAbd: existingUt,
      pesanan,
      kesanggupan,
      penetapan,
      mitra,
      nakerData: state.nakerData,
      initialDocKey,
      onToast: showToast
    });
  },
  onSaveUtAbd: (record) => {
    const { list, record: savedUt, persisted } = upsertUtAbd(state.utAbdList, record);
    state.utAbdList = list;
    if (savedUt.status === 'Done') {
      clearStageSuppression('aktual', savedUt.id);
      const hasParsial =
        (savedUt.parsialCount || 0) > 0 ||
        (Array.isArray(savedUt.lopItems) && savedUt.lopItems.some((l) => l.status === 'parsial'));
      if (hasParsial) {
        const nextIdx = Math.max(1, Math.floor(Number(savedUt.batchIndex) || 1)) + 1;
        clearStageSuppression('ut-abd', `${normalizePenetapanId(savedUt.penetapanId)}::B${nextIdx}`);
      }
    }
    state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
    navigate('osp-fo-ut-abd');
    const utId = savedUt?.id || formatOspFoId('ujiTerima', record.penetapanId);
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft UT & ABD';
    showToast(
      persisted
        ? `UT & ABD ${utId} berhasil ${statusLabel}.`
        : `UT & ABD ${utId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelUtAbd: (utIdOrPenId) => {
    const { list, record, persisted } = cancelUtAbdById(state.utAbdList, utIdOrPenId);
    state.utAbdList = list;
    state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
    navigate('osp-fo-ut-abd');
    if (record) {
      const utId = record.id || formatOspFoId('ujiTerima', record.penetapanId);
      showToast(
        persisted
          ? `UT & ABD ${utId} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `UT & ABD ${utId} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToUtAbdList: () => {
    state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
    navigate('osp-fo-ut-abd');
  },
  openCreateAktual: ({ utId, penetapanId } = {}) => {
    state.ospFoMenuOpen = true;
    state.aktualEditor = {
      mode: 'create',
      utId: utId ? normalizeUtAbdId(utId) : null,
      penetapanId: penetapanId ? normalizePenetapanId(penetapanId) : null
    };
    navigate('osp-fo-create-aktual', { preserveEditor: true });
  },
  openEditAktual: ({ utId, penetapanId } = {}) => {
    state.ospFoMenuOpen = true;
    state.aktualEditor = {
      mode: 'edit',
      utId: utId ? normalizeUtAbdId(utId) : null,
      penetapanId: penetapanId ? normalizePenetapanId(penetapanId) : null
    };
    navigate('osp-fo-create-aktual', { preserveEditor: true });
  },
  openViewAktual: ({ utId, penetapanId } = {}) => {
    state.ospFoMenuOpen = true;
    state.aktualEditor = {
      mode: 'view',
      utId: utId ? normalizeUtAbdId(utId) : null,
      penetapanId: penetapanId ? normalizePenetapanId(penetapanId) : null
    };
    navigate('osp-fo-create-aktual', { preserveEditor: true });
  },
  openGenerateAktualModal: ({ utId, penetapanId } = {}, initialDocKey = 'ba-rekon') => {
    const reqUtId = utId ? normalizeUtAbdId(utId) : '';
    const existingAkt = reqUtId
      ? state.aktualList.find((a) => normalizeUtAbdId(a.utId) === reqUtId) || null
      : null;
    const utAbd = reqUtId
      ? state.utAbdList.find((u) => normalizeUtAbdId(u.id) === reqUtId) || existingAkt?.utAbdSnapshot || null
      : null;
    const idStr = normalizePenetapanId(
      penetapanId || utAbd?.penetapanId || existingAkt?.penetapanId || ''
    );
    const pesanan =
      state.pesananList.find((p) => normalizePenetapanId(p.penetapanId) === idStr) ||
      existingAkt?.pesananSnapshot ||
      utAbd?.pesananSnapshot ||
      null;
    const kesanggupan =
      state.kesanggupanList.find((k) => normalizePenetapanId(k.penetapanId) === idStr) ||
      existingAkt?.kesanggupanSnapshot ||
      utAbd?.kesanggupanSnapshot ||
      pesanan?.kesanggupanSnapshot ||
      null;
    const penetapan =
      state.penetapanList.find((p) => normalizePenetapanId(p.id) === idStr) ||
      existingAkt?.penetapanSnapshot ||
      utAbd?.penetapanSnapshot ||
      pesanan?.penetapanSnapshot ||
      kesanggupan?.penetapanSnapshot ||
      null;
    if (!penetapan || !utAbd) return;
    const mitraKey = String(penetapan.mitra || '').trim().toUpperCase();
    const mitra = (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === mitraKey
    ) || null;
    openAktualGenerateModal({
      aktual: existingAkt,
      utAbd,
      utAbdList: state.utAbdList,
      pesanan,
      kesanggupan,
      penetapan,
      mitra,
      khsData: state.khsData,
      nakerData: state.nakerData,
      initialDocKey,
      initialBoqAktualOrientation: state.lastAktualBoqOrientation || 'portrait',
      initialBoqTkOrientation: state.lastAktualTkOrientation || 'landscape',
      onOrientationChanged: (docType, orient) => {
        if (docType === 'boq-aktual') {
          state.lastAktualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
        } else if (docType === 'boq-tk') {
          state.lastAktualTkOrientation = orient === 'portrait' ? 'portrait' : 'landscape';
        }
      },
      onToast: showToast
    });
  },
  onSaveAktual: (record) => {
    const { list, record: savedAkt, persisted } = upsertAktual(state.aktualList, record);
    state.aktualList = list;
    state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
    navigate('osp-fo-aktual');
    const akId = savedAkt?.id || formatOspFoId('aktual', record.utId || record.penetapanId);
    const statusLabel = record.status === 'Done' ? 'disimpan (Done)' : 'disimpan sebagai Draft Aktual';
    showToast(
      persisted
        ? `Aktual ${akId} berhasil ${statusLabel}.`
        : `Aktual ${akId} ${statusLabel} di sesi ini (penyimpanan lokal terbatas).`
    );
  },
  onCancelAktual: (utIdOrAktId) => {
    const { list, record, persisted } = cancelAktualById(state.aktualList, utIdOrAktId);
    state.aktualList = list;
    state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
    navigate('osp-fo-aktual');
    if (record) {
      showToast(
        persisted
          ? `Aktual ${record.id} telah di-Cancel dan tetap tersimpan sebagai history.`
          : `Aktual ${record.id} berstatus Cancel pada sesi ini.`
      );
    }
  },
  onBackToAktualList: () => {
    state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
    navigate('osp-fo-aktual');
  },
  onAktualOrientationChanged: (docType, orient) => {
    if (docType === 'boq-aktual') {
      state.lastAktualBoqOrientation = orient === 'landscape' ? 'landscape' : 'portrait';
    } else if (docType === 'boq-tk') {
      state.lastAktualTkOrientation = orient === 'portrait' ? 'portrait' : 'landscape';
    }
  },
  onMitraUpdated: (updatedMitra, previousNama = '') => {
    if (!state.mitraData) return;
    const idx = state.mitraData.items.findIndex((item) => item.id === updatedMitra.id);
    if (idx !== -1) {
      state.mitraData.items[idx] = { ...updatedMitra };
      recomputeMitraMeta(state.mitraData);
      const prevKey = String(previousNama || '').trim().toUpperCase();
      const nextNama = String(updatedMitra.nama || '').trim();
      if (prevKey && nextNama && prevKey !== nextNama.toUpperCase()) {
        let penChanged = false;
        state.penetapanList = state.penetapanList.map((rec) => {
          if (String(rec.mitra || '').trim().toUpperCase() === prevKey) {
            penChanged = true;
            return { ...rec, mitra: nextNama };
          }
          return rec;
        });
        if (penChanged) savePenetapanList(state.penetapanList);

        let ksgChanged = false;
        state.kesanggupanList = state.kesanggupanList.map((rec) => {
          if (
            rec.penetapanSnapshot &&
            String(rec.penetapanSnapshot.mitra || '').trim().toUpperCase() === prevKey
          ) {
            ksgChanged = true;
            return {
              ...rec,
              penetapanSnapshot: { ...rec.penetapanSnapshot, mitra: nextNama }
            };
          }
          return rec;
        });
        if (ksgChanged) saveKesanggupanList(state.kesanggupanList);

        let psnChanged = false;
        state.pesananList = state.pesananList.map((rec) => {
          if (
            rec.penetapanSnapshot &&
            String(rec.penetapanSnapshot.mitra || '').trim().toUpperCase() === prevKey
          ) {
            psnChanged = true;
            return {
              ...rec,
              penetapanSnapshot: { ...rec.penetapanSnapshot, mitra: nextNama }
            };
          }
          return rec;
        });
        if (psnChanged) savePesananList(state.pesananList);

        let utChanged = false;
        state.utAbdList = state.utAbdList.map((rec) => {
          if (
            rec.penetapanSnapshot &&
            String(rec.penetapanSnapshot.mitra || '').trim().toUpperCase() === prevKey
          ) {
            utChanged = true;
            return {
              ...rec,
              penetapanSnapshot: { ...rec.penetapanSnapshot, mitra: nextNama }
            };
          }
          return rec;
        });
        if (utChanged) saveUtAbdList(state.utAbdList);

        let aktChanged = false;
        state.aktualList = state.aktualList.map((rec) => {
          if (
            rec.penetapanSnapshot &&
            String(rec.penetapanSnapshot.mitra || '').trim().toUpperCase() === prevKey
          ) {
            aktChanged = true;
            return {
              ...rec,
              penetapanSnapshot: { ...rec.penetapanSnapshot, mitra: nextNama }
            };
          }
          return rec;
        });
        if (aktChanged) saveAktualList(state.aktualList);
      }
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
      state.pelimpahanList = state.pelimpahanList.map((item) =>
        recomputePelimpahanSummary(item, state.khsData)
      );
      savePelimpahanList(state.pelimpahanList);
      state.penetapanList = state.penetapanList.map((item) =>
        recomputeRecordSummary(item, state.khsData)
      );
      savePenetapanList(state.penetapanList);
    }
    renderAll();
  },
  onKhsPricesUpdated: () => {
    if (!state.khsData) return;
    state.pelimpahanList = state.pelimpahanList.map((item) =>
      recomputePelimpahanSummary(item, state.khsData)
    );
    savePelimpahanList(state.pelimpahanList);
    state.penetapanList = state.penetapanList.map((item) =>
      recomputeRecordSummary(item, state.khsData)
    );
    savePenetapanList(state.penetapanList);
  },
  onResetBuiltinKhs: async (periodId) => {
    if (!state.khsData) return;
    const base = builtinKhsSheets.find((s) => s.id === periodId);
    if (!base) return;
    state.khsData.sheets = JSON.parse(JSON.stringify(builtinKhsSheets));
    await applyKhsOverrides(state.khsData);
    state.pelimpahanList = state.pelimpahanList.map((item) =>
      recomputePelimpahanSummary(item, state.khsData)
    );
    savePelimpahanList(state.pelimpahanList);
    state.penetapanList = state.penetapanList.map((item) =>
      recomputeRecordSummary(item, state.khsData)
    );
    savePenetapanList(state.penetapanList);
    renderAll();
  }
};

function renderPage() {
  if (state.route !== 'khs') {
    destroyKhsPageResources();
  }
  if (state.route !== 'osp-fo-pelimpahan') {
    destroyPelimpahanActionMenu();
  }
  if (state.route !== 'osp-fo-create-pelimpahan') {
    destroyPelimpahanFormResources();
  }
  if (state.route !== 'osp-fo-penetapan') {
    destroyPenetapanActionMenu();
  }
  if (state.route !== 'osp-fo-create-penetapan') {
    destroyPenetapanFormResources();
  }
  if (state.route !== 'osp-fo-kesanggupan') {
    destroyKesanggupanActionMenu();
  }
  if (state.route !== 'osp-fo-create-kesanggupan') {
    destroyKesanggupanFormResources();
  }
  if (state.route !== 'osp-fo-pesanan') {
    destroyPesananActionMenu();
  }
  if (state.route !== 'osp-fo-create-pesanan') {
    destroyPesananFormResources();
  }
  if (state.route !== 'osp-fo-ut-abd') {
    destroyUtAbdActionMenu();
  }
  if (state.route !== 'osp-fo-create-ut-abd') {
    destroyUtAbdFormResources();
  }
  if (state.route !== 'osp-fo-aktual') {
    destroyAktualActionMenu();
  }
  if (state.route !== 'osp-fo-create-aktual') {
    destroyAktualFormResources();
  }

  if (state.loading) {
    mainEl.innerHTML = renderLoadingState(
      'Memuat data Mitra, KHS, PID_SULBAGSEL, DATA_NAKER, dan DATA_SAP...'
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
  } else if (state.route === 'osp-fo-pelimpahan') {
    renderPelimpahanListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-pelimpahan') {
    renderPelimpahanFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-penetapan') {
    renderPenetapanListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-penetapan') {
    renderPenetapanFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-kesanggupan') {
    renderKesanggupanListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-kesanggupan') {
    renderKesanggupanFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-pesanan') {
    renderPesananListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-pesanan') {
    renderPesananFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-ut-abd') {
    renderUtAbdListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-ut-abd') {
    renderUtAbdFormPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-aktual') {
    renderAktualListPage(mainEl, state, pageCallbacks);
  } else if (state.route === 'osp-fo-create-aktual') {
    renderAktualFormPage(mainEl, state, pageCallbacks);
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
  if (target !== 'khs') {
    destroyKhsPageResources();
  }
  if (target !== 'osp-fo-pelimpahan') {
    destroyPelimpahanActionMenu();
  }
  if (target !== 'osp-fo-create-pelimpahan') {
    destroyPelimpahanFormResources();
  }
  if (target !== 'osp-fo-penetapan') {
    destroyPenetapanActionMenu();
  }
  if (target !== 'osp-fo-create-penetapan') {
    destroyPenetapanFormResources();
  }
  if (target !== 'osp-fo-kesanggupan') {
    destroyKesanggupanActionMenu();
  }
  if (target !== 'osp-fo-create-kesanggupan') {
    destroyKesanggupanFormResources();
  }
  if (target !== 'osp-fo-pesanan') {
    destroyPesananActionMenu();
  }
  if (target !== 'osp-fo-create-pesanan') {
    destroyPesananFormResources();
  }
  if (target !== 'osp-fo-ut-abd') {
    destroyUtAbdActionMenu();
  }
  if (target !== 'osp-fo-create-ut-abd') {
    destroyUtAbdFormResources();
  }
  if (target !== 'osp-fo-aktual') {
    destroyAktualActionMenu();
  }
  if (target !== 'osp-fo-create-aktual') {
    destroyAktualFormResources();
  }
  if (target === 'osp-fo-create-pelimpahan' && !options.preserveEditor) {
    state.pelimpahanEditor = { mode: 'create', editingId: null };
  }
  if (target === 'osp-fo-create-penetapan' && !options.preserveEditor) {
    state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
  }
  if (target === 'osp-fo-create-kesanggupan' && !options.preserveEditor) {
    state.kesanggupanEditor = { mode: 'create', penetapanId: null };
  }
  if (target === 'osp-fo-create-pesanan' && !options.preserveEditor) {
    state.pesananEditor = { mode: 'create', penetapanId: null };
  }
  if (target === 'osp-fo-create-ut-abd' && !options.preserveEditor) {
    state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
  }
  if (target === 'osp-fo-create-aktual' && !options.preserveEditor) {
    state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
  }
  if (
    target === 'osp-fo-pelimpahan' ||
    target === 'osp-fo-create-pelimpahan' ||
    target === 'osp-fo-penetapan' ||
    target === 'osp-fo-create-penetapan' ||
    target === 'osp-fo-kesanggupan' ||
    target === 'osp-fo-create-kesanggupan' ||
    target === 'osp-fo-pesanan' ||
    target === 'osp-fo-create-pesanan' ||
    target === 'osp-fo-ut-abd' ||
    target === 'osp-fo-create-ut-abd' ||
    target === 'osp-fo-aktual' ||
    target === 'osp-fo-create-aktual'
  ) {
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
    const [mitraRes, khsRes, pidRes, nakerRes, sapRes] = await Promise.all([
      fetch('./data/mitra.json'),
      fetch('./data/khs.json'),
      fetch('./data/pid.json'),
      fetch('./data/naker.json'),
      fetch('./data/sap.json')
    ]);
    if (!mitraRes.ok || !khsRes.ok || !pidRes.ok || !nakerRes.ok || !sapRes.ok) {
      throw new Error(
        `Status respons tidak valid (Mitra: ${mitraRes.status}, KHS: ${khsRes.status}, PID: ${pidRes.status}, Naker: ${nakerRes.status}, SAP: ${sapRes.status}).`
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
    state.sapData = await sapRes.json();
    state.pelimpahanList = loadPelimpahanList(state.khsData);
    state.penetapanList = loadPenetapanList(state.khsData);
    state.kesanggupanList = loadKesanggupanList();
    state.pesananList = loadPesananList();
    state.utAbdList = loadUtAbdList();
    state.aktualList = loadAktualList();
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
    destroyPelimpahanActionMenu();
    destroyPenetapanSuggestPopover();
    destroyPenetapanActionMenu();
    destroyKesanggupanActionMenu();
    destroyPesananActionMenu();
    destroyUtAbdActionMenu();
    destroyAktualActionMenu();
  }
});

window.addEventListener('hashchange', () => {
  const next = readRouteFromHash();
  if (next !== state.route) {
    if (next === 'osp-fo-create-pelimpahan') {
      state.pelimpahanEditor = { mode: 'create', editingId: null };
    }
    if (next === 'osp-fo-create-penetapan') {
      state.penetapanEditor = { mode: 'create', editingId: null, pelimpahanId: null };
    }
    if (next === 'osp-fo-create-kesanggupan') {
      state.kesanggupanEditor = { mode: 'create', penetapanId: null };
    }
    if (next === 'osp-fo-create-pesanan') {
      state.pesananEditor = { mode: 'create', penetapanId: null };
    }
    if (next === 'osp-fo-create-ut-abd') {
      state.utAbdEditor = { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
    }
    if (next === 'osp-fo-create-aktual') {
      state.aktualEditor = { mode: 'create', utId: null, penetapanId: null };
    }
    if (
      next === 'osp-fo-pelimpahan' ||
      next === 'osp-fo-create-pelimpahan' ||
      next === 'osp-fo-penetapan' ||
      next === 'osp-fo-create-penetapan' ||
      next === 'osp-fo-kesanggupan' ||
      next === 'osp-fo-create-kesanggupan' ||
      next === 'osp-fo-pesanan' ||
      next === 'osp-fo-create-pesanan' ||
      next === 'osp-fo-ut-abd' ||
      next === 'osp-fo-create-ut-abd' ||
      next === 'osp-fo-aktual' ||
      next === 'osp-fo-create-aktual'
    ) {
      state.ospFoMenuOpen = true;
    }
    state.route = next;
    renderAll();
  }
});

window.__PROCUREMENT_ERROR_LOG__ = Array.isArray(window.__PROCUREMENT_ERROR_LOG__)
  ? window.__PROCUREMENT_ERROR_LOG__
  : [];

function recordRuntimeError(entry) {
  window.__PROCUREMENT_ERROR_LOG__.push({
    timestamp: new Date().toISOString(),
    route: state.route,
    ...entry
  });
  if (window.__PROCUREMENT_ERROR_LOG__.length > 50) {
    window.__PROCUREMENT_ERROR_LOG__.splice(0, window.__PROCUREMENT_ERROR_LOG__.length - 50);
  }
}

window.addEventListener('error', (event) => {
  recordRuntimeError({
    type: 'error',
    message: event.message || 'Unknown runtime error',
    source: event.filename || '',
    line: event.lineno || 0,
    column: event.colno || 0
  });
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  recordRuntimeError({
    type: 'unhandledrejection',
    message: reason instanceof Error ? reason.message : String(reason || 'Unhandled promise rejection')
  });
});

applyTheme(state.theme);
renderAll();
loadData();
