import {
  buildBusiestDaysChart,
  buildOutstandingLineChart,
  buildStatusDonutChart
} from '../components/charts.js';
import { openMitraDetailModal } from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

// Sample figures mirrored from Design/Dashboard.png until invoice dataset is connected.
const DASHBOARD_KPIS = [
  { id: 'done-gr', label: 'Done GR', value: 125000000, delta: '+12.4%', tone: 'ok', filter: 'Finish' },
  { id: 'verifikasi', label: 'Verifikasi Regional', value: 876000500, delta: '+8.1%', tone: 'ok', filter: 'all' },
  { id: 'rekon', label: 'Proses Rekon', value: 2143890821, delta: '-0.4%', tone: 'ok', filter: 'all' },
  { id: 'revisi', label: 'Revisi Mitra', value: 543340000, delta: '+0.6%', tone: 'alert', filter: 'Revisi' }
];

const OUTSTANDING_SERIES = {
  weekNames: ['1 Mar', '8 Mar', '15 Mar', '22 Mar', '29 Mar', '5 Apr', '12 Apr', '19 Apr', '26 Apr', '3 May', '10 May', '17 May', '24 May'],
  current: [180, 210, 198, 255, 290, 268, 340, 322, 385, 365, 425, 458, 495],
  previous: [145, 165, 180, 195, 218, 240, 262, 286, 304, 322, 345, 368, 384]
};

const OUTSTANDING_AXIS_LABELS = ['1 Mar', '15 Mar', '29 Mar', '12 Apr', '26 Apr', '10 May', '24 May'];

const DONUT_SEGMENTS = [
  { label: 'Verifikasi Regional', shortLabel: 'Verifikasi', percent: 54, color: 'var(--chart-blue)', filterKey: 'Finish' },
  { label: 'Proses BAST', shortLabel: 'BAST', percent: 31, color: 'var(--chart-blue-soft)', filterKey: 'all' },
  { label: 'Revisi Mitra', shortLabel: 'Revisi', percent: 15, color: 'var(--chart-amber)', filterKey: 'Revisi' }
];

const BUSIEST_DAYS = [
  { label: 'Mon', value: 38, peak: false },
  { label: 'Tue', value: 33, peak: false },
  { label: 'Wed', value: 44, peak: false },
  { label: 'Thu', value: 51, peak: false },
  { label: 'Fri', value: 68, peak: false },
  { label: 'Sat', value: 89, peak: true },
  { label: 'Sun', value: 76, peak: false }
];

const TODO_VERIFIKASI_ROWS = [
  {
    po: '3457/HK-810/TA.0207/11-2024',
    mitra: 'Fajar Mitra Persada',
    matchKeyword: 'FAJAR MITRA PERSADA',
    deadline: '14 June 2026',
    deadlineIso: '2026-06-14',
    status: 'Finish',
    nilai: 23765000
  },
  {
    po: '4400030004/HK.810/TA-370002/03.2024',
    mitra: 'Tripola Panata',
    matchKeyword: 'TRIPOLA PANATA',
    deadline: '15 June 2026',
    deadlineIso: '2026-06-15',
    status: 'Finish',
    nilai: 109000987
  },
  {
    po: '3186/HK-810/TA.0207/10-2024',
    mitra: 'Semeru Agung Mandiri',
    matchKeyword: 'SEMERU AGUNG MANDIRI',
    deadline: '15 June 2026',
    deadlineIso: '2026-06-15',
    status: 'Revisi',
    nilai: 57654000
  },
  {
    po: '2232/HK-810/TA.0207/07-2025',
    mitra: 'Sarana Utama Madani',
    matchKeyword: 'SARANA UTAMA MADANI',
    deadline: '21 June 2026',
    deadlineIso: '2026-06-21',
    status: 'Finish',
    nilai: 1687345
  }
];

export function getDashboardFilteredRows(state) {
  const q = state.search.overview.trim().toLowerCase();
  const statusFilter = state.dashboard.statusFilter;
  return TODO_VERIFIKASI_ROWS.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) return false;
    if (!q) return true;
    return (
      row.po.toLowerCase().includes(q) ||
      row.mitra.toLowerCase().includes(q) ||
      row.deadline.toLowerCase().includes(q) ||
      row.status.toLowerCase().includes(q)
    );
  });
}

export function getDashboardExportPayload(state) {
  const rows = getDashboardFilteredRows(state).map((r) => [
    r.po,
    r.mitra,
    r.deadline,
    r.status,
    r.nilai
  ]);
  return {
    filename: 'procurement-todo-verifikasi-sampel.csv',
    headers: ['PO / Surat Pesanan (SP)', 'Mitra', 'Deadline Finish', 'Status', 'Nilai (Rp)'],
    rows
  };
}

export function renderDashboardPage(container, state, callbacks) {
  const { statusFilter, activeDay, activeKpi } = state.dashboard;
  const rows = getDashboardFilteredRows(state);
  const mitraMeta = state.mitraData?.meta;
  const defaultSheet = state.khsData?.sheets?.[0];

  const kpiHtml = DASHBOARD_KPIS.map((kpi) => {
    const isSelected = activeKpi === kpi.id;
    const badgeClass = kpi.tone === 'alert' ? 'badge-alert' : 'badge-ok';
    return `
      <button type="button" class="kpi-card ${isSelected ? 'is-selected' : ''}" data-kpi-id="${kpi.id}" data-kpi-filter="${kpi.filter}">
        <span class="kpi-label">${escapeHtml(kpi.label)}</span>
        <span class="kpi-value-row">
          <span class="kpi-value tabular-nums">${formatRupiah(kpi.value)}</span>
          <span class="badge ${badgeClass}">${escapeHtml(kpi.delta)}</span>
        </span>
      </button>
    `;
  }).join('');

  const tableRowsHtml = rows
    .map((row) => {
      const badgeClass = row.status === 'Revisi' ? 'badge-warn' : 'badge-ok';
      return `
        <tr>
          <td class="tabular-nums">${escapeHtml(row.po)}</td>
          <td>
            <button type="button" class="row-link-btn" data-open-mitra="${escapeHtml(row.matchKeyword)}">
              ${escapeHtml(row.mitra)}
            </button>
          </td>
          <td data-value="${row.deadlineIso}">${escapeHtml(row.deadline)}</td>
          <td><span class="badge ${badgeClass}">${escapeHtml(row.status)}</span></td>
          <td class="align-right tabular-nums" data-value="${row.nilai}">${formatNumber(row.nilai)}</td>
        </tr>
      `;
    })
    .join('');

  const filterChips = [
    { key: 'all', label: 'Semua' },
    { key: 'Finish', label: 'Finish' },
    { key: 'Revisi', label: 'Revisi' }
  ]
    .map(
      (chip) => `
        <button type="button" class="tab-chip ${statusFilter === chip.key ? 'is-active' : ''}" data-todo-filter="${chip.key}">
          ${chip.label}
        </button>
      `
    )
    .join('');

  container.innerHTML = `
    <section class="kpi-grid" aria-label="Ringkasan nominal verifikasi (data sampel desain)">
      ${kpiHtml}
    </section>

    <section class="dashboard-mid-grid" aria-label="Grafik outstanding dan status PO">
      <article class="card panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Outstanding</h2>
          <span class="panel-meta">Tahun ini dan tahun lalu, per minggu (sampel)</span>
        </div>
        ${buildOutstandingLineChart(OUTSTANDING_SERIES, OUTSTANDING_AXIS_LABELS)}
      </article>

      <article class="card panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Status PO / SP</h2>
        </div>
        ${buildStatusDonutChart(DONUT_SEGMENTS, statusFilter === 'all' ? '' : statusFilter)}
      </article>
    </section>

    <section class="dashboard-bot-grid" aria-label="Hari tersibuk dan daftar verifikasi">
      <article class="card panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Busiest days</h2>
          <span class="panel-meta">Per weekday</span>
        </div>
        ${buildBusiestDaysChart(BUSIEST_DAYS, activeDay)}
      </article>

      <article class="card table-card">
        <div class="table-card-header">
          <h2 class="table-card-title" id="todo-table-heading">To Do List Verifikasi</h2>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="todo-filter-tabs" role="group" aria-label="Filter status verifikasi">
              ${filterChips}
            </div>
            <button type="button" class="btn btn-ghost" id="todo-see-all-btn">See all</button>
          </div>
        </div>
        <p class="sr-only" role="status" id="todo-sort-status"></p>
        ${
          rows.length
            ? `
              <div class="table-region" role="region" aria-labelledby="todo-table-heading" tabindex="0">
                <table class="data-table" id="todo-table">
                  <caption class="sr-only">Daftar To Do List Verifikasi PO dan Surat Pesanan</caption>
                  <thead>
                    <tr>
                      ${sortHeaderCell({ id: 'todo-table', label: 'PO / Surat Pesanan (SP)', key: 'po' })}
                      ${sortHeaderCell({ id: 'todo-table', label: 'Mitra', key: 'mitra' })}
                      ${sortHeaderCell({ id: 'todo-table', label: 'Deadline Finish', key: 'deadline' })}
                      ${sortHeaderCell({ id: 'todo-table', label: 'Status', key: 'status' })}
                      ${sortHeaderCell({ id: 'todo-table', label: 'Nilai', key: 'nilai', type: 'number', alignRight: true })}
                    </tr>
                  </thead>
                  <tbody>${tableRowsHtml}</tbody>
                </table>
              </div>
            `
            : renderEmptyState({
                title: 'Tidak ada item verifikasi yang cocok',
                reason: 'Pencarian atau filter status saat ini menyembunyikan semua baris sampel.',
                actionLabel: 'Reset Filter',
                actionId: 'todo-empty-reset'
              })
        }
      </article>
    </section>

    <section class="source-bridge-grid" aria-label="Ringkasan data aktual dari Excel">
      <article class="card source-bridge-card">
        <div class="source-bridge-info">
          <span class="source-bridge-label">Data Mitra Aktual (DATA_MITRA.xlsx)</span>
          <span class="source-bridge-value tabular-nums">${mitraMeta ? `${mitraMeta.total} Mitra Terdaftar` : 'Memuat...'}</span>
          <span class="source-bridge-detail tabular-nums">${
            mitraMeta
              ? `${mitraMeta.activeCount} Active, ${mitraMeta.nonActiveCount} Non Active di ${mitraMeta.areas.length} area`
              : '-'
          }</span>
        </div>
        <button type="button" class="btn btn-secondary" data-nav-target="mitra">Buka Data Mitra</button>
      </article>

      <article class="card source-bridge-card">
        <div class="source-bridge-info">
          <span class="source-bridge-label">Katalog KHS Aktual (KONTRAK_HARGA_SATUAN_-_KHS.xlsx)</span>
          <span class="source-bridge-value tabular-nums">${
            defaultSheet ? `${formatNumber(defaultSheet.total)} Item (${defaultSheet.shortLabel})` : 'Memuat...'
          }</span>
          <span class="source-bridge-detail">${
            state.khsData ? `${state.khsData.meta.sheetCount} periode KHS tersedia (Paket-8 s.d. Paket-13)` : '-'
          }</span>
        </div>
        <button type="button" class="btn btn-secondary" data-nav-target="khs">Buka Harga Satuan</button>
      </article>
    </section>
  `;

  bindSortableTable(
    container.querySelector('#todo-table'),
    container.querySelector('#todo-sort-status')
  );

  container.querySelectorAll('[data-kpi-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kpiId = btn.dataset.kpiId;
      const filter = btn.dataset.kpiFilter;
      state.dashboard.activeKpi = state.dashboard.activeKpi === kpiId ? '' : kpiId;
      state.dashboard.statusFilter = state.dashboard.activeKpi ? filter : 'all';
      callbacks.rerenderPage();
    });
  });

  container.querySelectorAll('[data-todo-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dashboard.statusFilter = btn.dataset.todoFilter;
      state.dashboard.activeKpi = '';
      callbacks.rerenderPage();
    });
  });

  container.querySelectorAll('[data-status-filter]').forEach((el) => {
    const activate = () => {
      const next = el.dataset.statusFilter;
      state.dashboard.statusFilter = state.dashboard.statusFilter === next ? 'all' : next;
      state.dashboard.activeKpi = '';
      callbacks.rerenderPage();
    };
    el.addEventListener('click', activate);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });

  container.querySelector('#todo-see-all-btn')?.addEventListener('click', () => {
    state.dashboard.statusFilter = 'all';
    state.dashboard.activeKpi = '';
    state.search.overview = '';
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  });

  container.querySelector('#todo-empty-reset')?.addEventListener('click', () => {
    state.dashboard.statusFilter = 'all';
    state.dashboard.activeKpi = '';
    state.search.overview = '';
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  });

  const lineTooltip = container.querySelector('#outstanding-tooltip');
  container.querySelectorAll('.line-point-hit').forEach((pt) => {
    const dot = pt.querySelector('.line-dot');
    const show = () => {
      const idx = Number(pt.dataset.weekIndex);
      if (dot) dot.setAttribute('opacity', '1');
      if (lineTooltip) {
        lineTooltip.innerHTML = `<strong>${escapeHtml(OUTSTANDING_SERIES.weekNames[idx])}</strong>: Tahun ini <strong>${formatRupiah(OUTSTANDING_SERIES.current[idx] * 1000000)}</strong> | Tahun lalu ${formatRupiah(OUTSTANDING_SERIES.previous[idx] * 1000000)} (sampel)`;
      }
    };
    const hide = () => {
      if (dot) dot.setAttribute('opacity', '0');
    };
    pt.addEventListener('mouseenter', show);
    pt.addEventListener('focus', show);
    pt.addEventListener('mouseleave', hide);
    pt.addEventListener('blur', hide);
  });

  container.querySelectorAll('.bar-hit').forEach((bar) => {
    const select = () => {
      const day = bar.dataset.day;
      state.dashboard.activeDay = state.dashboard.activeDay === day ? '' : day;
      callbacks.rerenderPage();
    };
    bar.addEventListener('click', select);
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select();
      }
    });
    bar.addEventListener('mouseenter', () => {
      const tip = container.querySelector('#busiest-tooltip');
      const dayObj = BUSIEST_DAYS.find((d) => d.label === bar.dataset.day);
      if (tip && dayObj) {
        tip.innerHTML = `<strong>${escapeHtml(dayObj.label)}</strong>: ${dayObj.value} dokumen diproses (sampel).`;
      }
    });
  });

  container.querySelectorAll('[data-open-mitra]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kw = btn.dataset.openMitra.toUpperCase();
      const found = state.mitraData?.items.find((m) => String(m.nama || '').toUpperCase().includes(kw));
      if (found) {
        openMitraDetailModal(found, {
          onToast: callbacks.showToast,
          onMitraUpdated: callbacks.onMitraUpdated,
          onMitraDeleted: callbacks.onMitraDeleted
        });
      } else {
        callbacks.showToast('Detail mitra belum tersedia pada data Excel.');
      }
    });
  });

  container.querySelectorAll('[data-nav-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.navigate(btn.dataset.navTarget);
    });
  });
}
