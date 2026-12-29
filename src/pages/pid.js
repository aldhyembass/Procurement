import { iconSpan } from '../components/icons.js';
import { openAddPidModal, openPidDetailModal, openPidUploadModal } from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { clearUploadedPidDataset, PID_COLUMNS } from '../utils/pidStore.js';

function statusBadgeClass(status) {
  const upper = String(status || '').trim().toUpperCase();
  if (upper === 'ACTIVE') return 'badge-ok';
  if (upper === 'BAST' || upper === 'BAST NEW') return 'badge-done';
  if (upper === 'INIT') return 'badge-warn';
  if (upper === 'CANCEL') return 'badge-alert';
  return 'badge-neutral';
}

export function formatPidDate(isoOrRaw) {
  const text = String(isoOrRaw || '').trim();
  if (!text || text === '-') return '-';
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return text;
}

export function getFilteredPidRecords(state) {
  const records = state.pidData?.records || [];
  const f = state.pidFilters || {};
  const q = (state.search?.pid || '').trim().toLowerCase();
  const sortKey = f.sortKey || 'no';
  const sortDir = f.sortDir === 'desc' ? -1 : 1;

  const filtered = records.filter((rec) => {
    if (f.portofolio && rec.portofolio !== f.portofolio) return false;
    if (f.program && rec.program !== f.program) return false;
    if (f.fase && rec.fase !== f.fase) return false;
    if (f.status && rec.status !== f.status) return false;
    if (!q) return true;
    return rec.searchBlob.includes(q);
  });

  if (sortKey !== 'no' || sortDir !== 1) {
    filtered.sort((a, b) => {
      if (sortKey === 'no') {
        return sortDir * ((a.no || 0) - (b.no || 0));
      }
      const va = String(a[sortKey] || '');
      const vb = String(b[sortKey] || '');
      return sortDir * va.localeCompare(vb, 'id', { numeric: true, sensitivity: 'base' });
    });
  }

  return filtered;
}

export function getPidExportPayload(state) {
  const rows = getFilteredPidRecords(state).map((r) => [
    r.no,
    r.projectId || '-',
    r.wbs || '-',
    r.nama || '-',
    r.portofolio || '-',
    r.nomorKontrak || '-',
    r.program || '-',
    r.jenisEksekusi || '-',
    r.pm || '-',
    formatPidDate(r.tanggalMulai),
    formatPidDate(r.tanggalSelesai),
    r.tipeProject || '-',
    r.fase || '-',
    r.customer || '-',
    r.status || '-'
  ]);
  return {
    filename: 'project-id-pid.csv',
    headers: PID_COLUMNS.map((c) => c.label),
    rows
  };
}

function sortThHtml(col, activeKey, activeDir) {
  const isSorted = activeKey === col.key;
  const ariaSort = isSorted ? (activeDir === 'desc' ? 'descending' : 'ascending') : '';
  const alignCls = col.key === 'no' ? 'align-right' : '';
  return `
    <th scope="col" class="${alignCls}" ${ariaSort ? `aria-sort="${ariaSort}"` : ''}>
      <button type="button" class="sort-btn ${alignCls}" data-pid-sort="${escapeHtml(col.key)}">
        <span>${escapeHtml(col.label)}</span>
        <span class="sort-icon" aria-hidden="true">
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5V2.5"/><path d="M3.2 5.3L6 2.5L8.8 5.3"/></svg>
        </span>
      </button>
    </th>
  `;
}

function buildPidRowHtml(rec, index) {
  const badgeCls = statusBadgeClass(rec.status);
  const pidLabel = rec.projectId && rec.projectId !== '-' ? rec.projectId : '-';
  return `
    <tr>
      <td class="align-right tabular-nums">${formatNumber(rec.no)}</td>
      <td class="tabular-nums pid-code-cell">
        <button type="button" class="row-link-btn" data-pid-row-idx="${index}">
          ${escapeHtml(pidLabel)}
        </button>
      </td>
      <td class="tabular-nums pid-code-cell">${escapeHtml(rec.wbs || '-')}${
        rec.isManual ? ` <span class="badge badge-neutral">Manual</span>` : ''
      }</td>
      <td class="pid-nama-cell">${escapeHtml(rec.nama || '-')}</td>
      <td>${escapeHtml(rec.portofolio || '-')}</td>
      <td class="tabular-nums pid-kontrak-cell">${escapeHtml(rec.nomorKontrak || '-')}</td>
      <td>${escapeHtml(rec.program || '-')}</td>
      <td>${escapeHtml(rec.jenisEksekusi || '-')}</td>
      <td class="pid-pm-cell">${escapeHtml(rec.pm || '-')}</td>
      <td class="tabular-nums pid-date-cell">${escapeHtml(formatPidDate(rec.tanggalMulai))}</td>
      <td class="tabular-nums pid-date-cell">${escapeHtml(formatPidDate(rec.tanggalSelesai))}</td>
      <td>${escapeHtml(rec.tipeProject || '-')}</td>
      <td>${escapeHtml(rec.fase || '-')}</td>
      <td class="pid-customer-cell">${escapeHtml(rec.customer || '-')}</td>
      <td>
        ${
          rec.status
            ? `<span class="badge ${badgeCls}">${escapeHtml(rec.status)}</span>`
            : '-'
        }
      </td>
    </tr>
  `;
}

export function renderPidPage(container, state, callbacks) {
  const meta = state.pidData?.meta || {
    sourceFile: 'PID_SULBAGSEL.xlsx',
    sheetName: '-',
    total: 0,
    wbsCount: 0,
    statusCounts: {},
    portofolioList: [],
    programList: [],
    faseList: [],
    statusList: [],
    isUploadedOverride: false
  };
  const f = state.pidFilters || {
    portofolio: '',
    program: '',
    fase: '',
    status: '',
    sortKey: 'no',
    sortDir: 'asc',
    page: 1,
    pageSize: 100
  };
  const q = state.search?.pid || '';
  const hasActiveFilter = Boolean(
    q.trim() || f.portofolio || f.program || f.fase || f.status
  );

  const buildOptions = (list, selected) =>
    (list || [])
      .map(
        (val) =>
          `<option value="${escapeHtml(val)}" ${selected === val ? 'selected' : ''}>${escapeHtml(val)}</option>`
      )
      .join('');

  container.innerHTML = `
    <section class="filter-row" aria-label="Filter data Project ID (PID)">
      <div class="filter-control filter-grow ${q.trim() ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="pid-filter-search">Cari Project ID, WBS SAP, Nama Project, PM, atau Customer</label>
        <input
          id="pid-filter-search"
          class="filter-input"
          type="search"
          value="${escapeHtml(q)}"
          placeholder="Project ID, WBS (SAP), Nama Project, PM, atau Customer"
          autocomplete="off"
        />
      </div>

      <div class="filter-control filter-select-wrap ${f.portofolio ? 'is-active' : ''}">
        <label class="sr-only" for="pid-filter-portofolio">Portofolio</label>
        <select id="pid-filter-portofolio" class="filter-select" aria-label="Portofolio">
          <option value="">Portofolio</option>
          ${buildOptions(meta.portofolioList, f.portofolio)}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${f.program ? 'is-active' : ''}">
        <label class="sr-only" for="pid-filter-program">Program</label>
        <select id="pid-filter-program" class="filter-select" aria-label="Program">
          <option value="">Program</option>
          ${buildOptions(meta.programList, f.program)}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${f.fase ? 'is-active' : ''}">
        <label class="sr-only" for="pid-filter-fase">Fase</label>
        <select id="pid-filter-fase" class="filter-select" aria-label="Fase">
          <option value="">Fase</option>
          ${buildOptions(meta.faseList, f.fase)}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
        <label class="sr-only" for="pid-filter-status">Status Project</label>
        <select id="pid-filter-status" class="filter-select" aria-label="Status Project">
          <option value="">Status Project</option>
          ${buildOptions(meta.statusList, f.status)}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <button type="button" class="btn btn-secondary" id="pid-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
        ${iconSpan('reset')}Reset
      </button>
    </section>

    <div class="result-summary-bar">
      <p id="pid-result-count" role="status" aria-live="polite" class="tabular-nums"></p>
      <span class="khs-validity-meta">
        Sumber: <strong>${escapeHtml(meta.sourceFile)}</strong> (${escapeHtml(meta.sheetName)})
        ${meta.isUploadedOverride ? `<span class="khs-inline-badge">Update Lokal</span>` : ''}
        ${meta.manualCount > 0 ? `<span class="khs-inline-badge tabular-nums">+${formatNumber(meta.manualCount)} Manual</span>` : ''}
      </span>
    </div>

    <section class="card table-card" id="pid-table-card">
      <div class="table-card-header">
        <div class="mitra-card-heading-group">
          <h2 class="table-card-title" id="pid-table-heading">Daftar Project ID (PID)</h2>
          <span class="badge badge-neutral tabular-nums">${formatNumber(meta.wbsCount)} WBS</span>
        </div>
        <div class="mitra-toolbar-actions">
          ${
            meta.isUploadedOverride
              ? `<button type="button" class="btn btn-secondary" id="pid-reset-source-btn">${iconSpan('reset')}Reset Bawaan</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary" id="pid-upload-btn">
            ${iconSpan('upload')}Upload / Update PID
          </button>
          <button type="button" class="btn btn-primary" id="pid-add-btn">
            ${iconSpan('plus')}Tambah PID
          </button>
        </div>
      </div>
      <p class="sr-only" role="status" id="pid-sort-status"></p>
      <div id="pid-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#pid-table-container');
  const countEl = container.querySelector('#pid-result-count');
  const resetBtn = container.querySelector('#pid-reset-btn');

  const syncResetVisibility = () => {
    if (!resetBtn) return;
    resetBtn.hidden = !Boolean(
      (state.search?.pid || '').trim() ||
        state.pidFilters.portofolio ||
        state.pidFilters.program ||
        state.pidFilters.fase ||
        state.pidFilters.status
    );
  };

  const resetAll = () => {
    state.search.pid = '';
    state.pidFilters.portofolio = '';
    state.pidFilters.program = '';
    state.pidFilters.fase = '';
    state.pidFilters.status = '';
    state.pidFilters.page = 1;
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    const filtered = getFilteredPidRecords(state);
    const activeCount = meta.statusCounts?.Active || 0;
    const bastCount = (meta.statusCounts?.BAST || 0) + (meta.statusCounts?.['BAST New'] || 0);
    const closeCount = meta.statusCounts?.Close || 0;

    countEl.textContent = `Menampilkan ${formatNumber(filtered.length)} dari ${formatNumber(meta.total)} project (${formatNumber(activeCount)} Active, ${formatNumber(bastCount)} BAST, ${formatNumber(closeCount)} Close)`;
    callbacks.updateSubtitle(
      `Data Project ID & WBS SAP - ${formatNumber(filtered.length)} dari ${formatNumber(meta.total)} project`
    );

    if (!filtered.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada project yang cocok',
        reason: 'Pencarian atau kombinasi filter saat ini tidak menemukan baris pada file PID.',
        actionLabel: 'Reset Filter PID',
        actionId: 'pid-empty-reset'
      });
      tableHost.querySelector('#pid-empty-reset')?.addEventListener('click', resetAll);
      return;
    }

    const pageSize = Number(state.pidFilters.pageSize) || 100;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const currentPage = Math.min(Math.max(1, Number(state.pidFilters.page) || 1), totalPages);
    state.pidFilters.page = currentPage;

    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = Math.min(filtered.length, startIdx + pageSize);
    const pageRows = filtered.slice(startIdx, endIdx);

    const headCells = PID_COLUMNS.map((col) =>
      sortThHtml(col, state.pidFilters.sortKey, state.pidFilters.sortDir)
    ).join('');

    const bodyRows = pageRows.map((rec, idx) => buildPidRowHtml(rec, idx)).join('');

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="pid-table-heading" tabindex="0">
        <table class="data-table pid-table" id="pid-table">
          <caption class="sr-only">Daftar Project ID dan WBS SAP sesuai struktur ${escapeHtml(meta.sourceFile)}</caption>
          <thead>
            <tr>${headCells}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      <div class="pid-pagination-bar">
        <div class="pid-pagination-info">
          <span class="panel-meta tabular-nums">
            Baris ${formatNumber(startIdx + 1)} - ${formatNumber(endIdx)} dari ${formatNumber(filtered.length)}
          </span>
          <label class="pid-pagesize-label" for="pid-page-size">
            <span>Per halaman</span>
            <select id="pid-page-size" class="pid-pagesize-select">
              <option value="50" ${pageSize === 50 ? 'selected' : ''}>50</option>
              <option value="100" ${pageSize === 100 ? 'selected' : ''}>100</option>
              <option value="250" ${pageSize === 250 ? 'selected' : ''}>250</option>
            </select>
          </label>
        </div>
        <div class="pid-pagination-controls">
          <button type="button" class="btn-compact" id="pid-prev-page" ${currentPage <= 1 ? 'disabled' : ''}>
            Sebelumnya
          </button>
          <span class="panel-meta tabular-nums">Halaman ${currentPage} / ${totalPages}</span>
          <button type="button" class="btn-compact" id="pid-next-page" ${currentPage >= totalPages ? 'disabled' : ''}>
            Berikutnya
          </button>
        </div>
      </div>
    `;

    tableHost.querySelectorAll('[data-pid-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.pidSort;
        if (state.pidFilters.sortKey === key) {
          state.pidFilters.sortDir = state.pidFilters.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.pidFilters.sortKey = key;
          state.pidFilters.sortDir = 'asc';
        }
        state.pidFilters.page = 1;
        renderTableOnly();
        const statusEl = container.querySelector('#pid-sort-status');
        if (statusEl) {
          const dirLabel = state.pidFilters.sortDir === 'asc' ? 'naik' : 'turun';
          statusEl.textContent = `Diurutkan berdasarkan ${btn.textContent.trim()}, urutan ${dirLabel}.`;
        }
      });
    });

    tableHost.querySelectorAll('[data-pid-row-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = pageRows[Number(btn.dataset.pidRowIdx)];
        if (rec) {
          openPidDetailModal(rec, {
            onToast: callbacks.showToast,
            onDeleteManualPid: (target) => {
              callbacks.onPidManualDeleted?.(target);
            }
          });
        }
      });
    });

    tableHost.querySelector('#pid-page-size')?.addEventListener('change', (e) => {
      state.pidFilters.pageSize = Number(e.target.value) || 100;
      state.pidFilters.page = 1;
      renderTableOnly();
    });

    tableHost.querySelector('#pid-prev-page')?.addEventListener('click', () => {
      if (state.pidFilters.page > 1) {
        state.pidFilters.page -= 1;
        renderTableOnly();
        container.querySelector('#pid-table-card')?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });

    tableHost.querySelector('#pid-next-page')?.addEventListener('click', () => {
      if (state.pidFilters.page < totalPages) {
        state.pidFilters.page += 1;
        renderTableOnly();
        container.querySelector('#pid-table-card')?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });
  };

  container.querySelector('#pid-add-btn')?.addEventListener('click', () => {
    openAddPidModal({
      pidData: state.pidData,
      onPidAdd: (input) => callbacks.onPidManualAdded?.(input)
    });
  });

  container.querySelector('#pid-upload-btn')?.addEventListener('click', () => {
    openPidUploadModal({
      currentMeta: meta,
      onPidUpdated: (parsed, persisted) => {
        callbacks.onPidUpdated?.(parsed, persisted);
      },
      onPidReset: () => {
        callbacks.onPidReset?.();
      }
    });
  });

  container.querySelector('#pid-reset-source-btn')?.addEventListener('click', async () => {
    await clearUploadedPidDataset();
    callbacks.onPidReset?.();
  });

  const searchInput = container.querySelector('#pid-filter-search');
  searchInput?.addEventListener('input', () => {
    state.search.pid = searchInput.value;
    state.pidFilters.page = 1;
    callbacks.syncTopbarSearch(searchInput.value);
    searchInput.closest('.filter-control')?.classList.toggle('is-active', Boolean(searchInput.value.trim()));
    syncResetVisibility();
    renderTableOnly();
  });

  const bindSelect = (selector, key) => {
    container.querySelector(selector)?.addEventListener('change', (e) => {
      state.pidFilters[key] = e.target.value;
      state.pidFilters.page = 1;
      callbacks.rerenderPage();
    });
  };

  bindSelect('#pid-filter-portofolio', 'portofolio');
  bindSelect('#pid-filter-program', 'program');
  bindSelect('#pid-filter-fase', 'fase');
  bindSelect('#pid-filter-status', 'status');

  resetBtn?.addEventListener('click', resetAll);

  renderTableOnly();
}
