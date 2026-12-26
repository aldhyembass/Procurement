import { openKhsDetailModal, openKhsManagerModal } from '../components/modal.js';
import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { formatValidityRange } from '../utils/khsStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

const INITIAL_RENDER_LIMIT = 250;
let sentinelObserver = null;

export function destroyKhsPageResources() {
  if (sentinelObserver) {
    sentinelObserver.disconnect();
    sentinelObserver = null;
  }
}

function parseCleanNumber(raw) {
  const digits = String(raw || '').replace(/rp\.?\s*/i, '').replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  return Number(digits);
}

export function matchNumericPrice(value, rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return true;
  if (q === '-' || q === '0') return value === null;

  const rangeMatch = q.match(/^([\d.,\s]+)\s*-\s*([\d.,\s]+)$/);
  if (rangeMatch) {
    const min = parseCleanNumber(rangeMatch[1]);
    const max = parseCleanNumber(rangeMatch[2]);
    if (min !== null && max !== null) {
      return value !== null && value >= min && value <= max;
    }
  }

  const cmpMatch = q.match(/^(>=|<=|>|<|=)\s*(.+)$/);
  if (cmpMatch) {
    const op = cmpMatch[1];
    const target = parseCleanNumber(cmpMatch[2]);
    if (target === null || value === null) return false;
    if (op === '>=') return value >= target;
    if (op === '<=') return value <= target;
    if (op === '>') return value > target;
    if (op === '<') return value < target;
    return value === target;
  }

  const digits = q.replace(/[^\d]/g, '');
  if (!digits) return true;
  return value !== null && String(value).includes(digits);
}

export function getActiveKhsSheet(state) {
  const sheets = state.khsData?.sheets || [];
  return sheets.find((s) => s.id === state.khsFilters.sheetId) || sheets[0];
}

export function getFilteredKhsItems(state) {
  const sheet = getActiveKhsSheet(state);
  if (!sheet) return [];
  const q = (state.search.khs || '').trim().toLowerCase();
  const { paket, jenis, satuan, matQuery, jasaQuery } = state.khsFilters;

  return sheet.items.filter((item) => {
    if (jenis && item.jenis !== jenis) return false;
    if (satuan && item.satuan !== satuan) return false;
    const price = item.prices[paket] || { material: null, jasa: null };
    if (!matchNumericPrice(price.material, matQuery)) return false;
    if (!matchNumericPrice(price.jasa, jasaQuery)) return false;
    if (!q) return true;
    return (
      String(item.designator || '').toLowerCase().includes(q) ||
      String(item.uraian || '').toLowerCase().includes(q) ||
      (item.designatorMaterial && String(item.designatorMaterial).toLowerCase().includes(q)) ||
      (item.designatorJasa && String(item.designatorJasa).toLowerCase().includes(q))
    );
  });
}

export function getKhsExportPayload(state) {
  const sheet = getActiveKhsSheet(state);
  const paket = state.khsFilters.paket;
  const items = getFilteredKhsItems(state);
  const rows = items.map((item) => {
    const p = item.prices[paket] || { material: null, jasa: null };
    return [
      item.designator,
      item.designatorMaterial || '',
      item.designatorJasa || '',
      item.uraian,
      item.jenis,
      item.satuan,
      p.material ?? '',
      p.jasa ?? ''
    ];
  });
  const slug = `${sheet?.id || 'khs'}-${paket}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return {
    filename: `${slug}.csv`,
    headers: [
      'Designator',
      'Designator Material',
      'Designator Jasa',
      'Uraian Pekerjaan',
      'Pekerjaan',
      'Satuan',
      `Harga Material (${paket})`,
      `Harga Jasa (${paket})`
    ],
    rows
  };
}

function buildKhsRowHtml(item, paket) {
  const price = item.prices[paket] || { material: null, jasa: null };
  const matDisplay = price.material !== null ? formatNumber(price.material) : '-';
  const jasaDisplay = price.jasa !== null ? formatNumber(price.jasa) : '-';
  const isReimbursed = Boolean(item.reimburseByPaket?.[paket]?.reimburse);
  const reimburseBadge = isReimbursed ? `<span class="khs-inline-badge">Reimburse</span>` : '';
  return `
    <tr>
      <td class="khs-des-cell">
        <button type="button" class="row-link-btn" data-khs-id="${escapeHtml(item.id)}">
          ${escapeHtml(item.designator)}
        </button>${reimburseBadge}
        <span class="khs-des-sub">${escapeHtml(item.jenis)}</span>
      </td>
      <td class="khs-uraian-cell">${escapeHtml(item.uraian)}</td>
      <td>${escapeHtml(item.satuan)}</td>
      <td class="align-right tabular-nums" data-value="${price.material ?? -1}">${matDisplay}</td>
      <td class="align-right tabular-nums" data-value="${price.jasa ?? -1}">${jasaDisplay}</td>
    </tr>
  `;
}

export function renderKhsPage(container, state, callbacks) {
  if (sentinelObserver) {
    sentinelObserver.disconnect();
    sentinelObserver = null;
  }

  const khsMeta = state.khsData.meta;
  const allSheets = state.khsData.sheets;
  const activeSheet = getActiveKhsSheet(state);

  if (!activeSheet.pakets.includes(state.khsFilters.paket)) {
    state.khsFilters.paket = activeSheet.pakets.includes('Paket-9')
      ? 'Paket-9'
      : activeSheet.pakets[0];
  }

  const { paket, jenis, satuan, matQuery, jasaQuery } = state.khsFilters;
  const q = state.search.khs;
  const hasFilter = Boolean(q.trim() || jenis || satuan || matQuery.trim() || jasaQuery.trim());
  const paketDesc = khsMeta.paketMeta[paket] || '';
  const sourceFile = activeSheet.sourceFile || khsMeta.sourceFile;
  const validityText = formatValidityRange(activeSheet);

  const paketOptions = activeSheet.pakets
    .map((p) => `<option value="${escapeHtml(p)}" ${p === paket ? 'selected' : ''}>${escapeHtml(p)}</option>`)
    .join('');

  const sheetOptions = allSheets
    .map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === activeSheet.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>`)
    .join('');

  const jenisOptions = activeSheet.jenisList
    .map((j) => `<option value="${escapeHtml(j)}" ${j === jenis ? 'selected' : ''}>${escapeHtml(j)}</option>`)
    .join('');

  const satuanOptions = activeSheet.satuanList
    .map((u) => `<option value="${escapeHtml(u)}" ${u === satuan ? 'selected' : ''}>${escapeHtml(u)}</option>`)
    .join('');

  container.innerHTML = `
    <section class="khs-controls-stack" aria-label="Pengaturan periode dan filter Kontrak Harga Satuan">
      <div class="filter-row">
        <div class="filter-control filter-select-wrap">
          <label class="sr-only" for="khs-select-paket">Pilih Paket Harga</label>
          <select id="khs-select-paket" class="filter-select" aria-label="Pilih Paket Harga">
            ${paketOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap">
          <label class="sr-only" for="khs-select-sheet">Pilih Periode KHS</label>
          <select id="khs-select-sheet" class="filter-select" aria-label="Pilih Periode KHS">
            ${sheetOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="khs-edit-btn">
          ${iconSpan('edit')}Edit KHS
        </button>

        <span class="panel-meta">${escapeHtml(paketDesc)}</span>
      </div>

      <div class="filter-row">
        <div class="filter-control filter-grow ${q.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-search">Cari Designator atau Uraian Pekerjaan</label>
          <input
            id="khs-filter-search"
            class="filter-input"
            type="search"
            value="${escapeHtml(q)}"
            placeholder="Designator atau Uraian Pekerjaan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${jenis ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-jenis">Pekerjaan</label>
          <select id="khs-filter-jenis" class="filter-select" aria-label="Pekerjaan">
            <option value="">Pekerjaan</option>
            ${jenisOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${satuan ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-satuan">Satuan</label>
          <select id="khs-filter-satuan" class="filter-select" aria-label="Satuan">
            <option value="">Satuan</option>
            ${satuanOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-price ${matQuery.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-mat">Filter Harga Material (angka)</label>
          <input
            id="khs-filter-mat"
            class="filter-input filter-input-price tabular-nums"
            type="text"
            inputmode="numeric"
            value="${escapeHtml(matQuery)}"
            placeholder="H. Material"
            title="Ketik angka (contoh: 7140), rentang (10000-50000), >500000, atau -"
            autocomplete="off"
          />
          <button type="button" class="search-clear" id="khs-clear-mat" aria-label="Hapus filter Harga Material" ${matQuery.trim() ? '' : 'hidden'}>
            ${iconSpan('close')}
          </button>
        </div>

        <div class="filter-control filter-price ${jasaQuery.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-jasa">Filter Harga Jasa (angka)</label>
          <input
            id="khs-filter-jasa"
            class="filter-input filter-input-price tabular-nums"
            type="text"
            inputmode="numeric"
            value="${escapeHtml(jasaQuery)}"
            placeholder="H. Jasa"
            title="Ketik angka (contoh: 3560), rentang (10000-50000), >500000, atau -"
            autocomplete="off"
          />
          <button type="button" class="search-clear" id="khs-clear-jasa" aria-label="Hapus filter Harga Jasa" ${jasaQuery.trim() ? '' : 'hidden'}>
            ${iconSpan('close')}
          </button>
        </div>

        <button type="button" class="btn btn-secondary" id="khs-reset-btn" ${hasFilter ? '' : 'hidden'}>${iconSpan('reset')}Reset</button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="khs-result-count" role="status" aria-live="polite" class="tabular-nums"></p>
      <span class="khs-validity-meta">
        Berlaku: <strong>${escapeHtml(validityText)}</strong> | Sumber: ${escapeHtml(sourceFile)} (${escapeHtml(activeSheet.id)})
      </span>
    </div>

    <section class="card table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="khs-table-heading">Harga Satuan</h2>
        <span class="paket-indicator">${escapeHtml(state.khsFilters.paket.toUpperCase())}</span>
      </div>
      <p class="sr-only" role="status" id="khs-sort-status"></p>
      <div id="khs-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#khs-table-container');
  const countEl = container.querySelector('#khs-result-count');
  const resetBtn = container.querySelector('#khs-reset-btn');

  const syncResetVisibility = () => {
    if (!resetBtn) return;
    resetBtn.hidden = !Boolean(
      state.search.khs.trim() ||
        state.khsFilters.jenis ||
        state.khsFilters.satuan ||
        state.khsFilters.matQuery.trim() ||
        state.khsFilters.jasaQuery.trim()
    );
  };

  const openDetail = (id) => {
    const found = activeSheet.items.find((item) => item.id === id);
    if (!found) return;
    openKhsDetailModal({
      item: found,
      activeSheet,
      activePaket: state.khsFilters.paket,
      allSheets,
      paketMeta: khsMeta.paketMeta,
      onKhsUpdated: () => {
        callbacks.onKhsPricesUpdated?.();
        renderTableOnly();
      }
    });
  };

  const resetFilters = () => {
    state.search.khs = '';
    state.khsFilters.jenis = '';
    state.khsFilters.satuan = '';
    state.khsFilters.matQuery = '';
    state.khsFilters.jasaQuery = '';
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    if (sentinelObserver) {
      sentinelObserver.disconnect();
      sentinelObserver = null;
    }

    const filtered = getFilteredKhsItems(state);
    const activeP = state.khsFilters.paket;
    countEl.textContent = `Menampilkan ${formatNumber(filtered.length)} dari ${formatNumber(activeSheet.total)} item pada ${activeSheet.label} (${activeP})`;
    callbacks.updateSubtitle(
      `Harga Satuan Pengadaan Jasa dan Material - ${formatNumber(filtered.length)} item (${activeSheet.shortLabel}, ${activeP})`
    );

    if (!filtered.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada item harga satuan yang cocok',
        reason: 'Ubah kata kunci designator atau reset filter pekerjaan, satuan, maupun angka harga.',
        actionLabel: 'Reset Filter KHS',
        actionId: 'khs-empty-reset'
      });
      tableHost.querySelector('#khs-empty-reset')?.addEventListener('click', resetFilters);
      return;
    }

    let renderedCount = Math.min(filtered.length, INITIAL_RENDER_LIMIT);
    const initialRows = filtered.slice(0, renderedCount).map((it) => buildKhsRowHtml(it, activeP)).join('');

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="khs-table-heading" tabindex="0">
        <table class="data-table" id="khs-table">
          <caption class="sr-only">Daftar Kontrak Harga Satuan ${escapeHtml(activeSheet.label)} ${escapeHtml(activeP)}</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'khs-table', label: 'Designator', key: 'designator' })}
              ${sortHeaderCell({ id: 'khs-table', label: 'Uraian Pekerjaan', key: 'uraian' })}
              ${sortHeaderCell({ id: 'khs-table', label: 'Satuan', key: 'satuan' })}
              ${sortHeaderCell({ id: 'khs-table', label: 'Harga Material', key: 'material', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'khs-table', label: 'Harga Jasa', key: 'jasa', type: 'number', alignRight: true })}
            </tr>
          </thead>
          <tbody id="khs-tbody">${initialRows}</tbody>
        </table>
      </div>
      <div id="khs-load-more-wrap"></div>
    `;

    const tbody = tableHost.querySelector('#khs-tbody');
    const loadWrap = tableHost.querySelector('#khs-load-more-wrap');
    const tableEl = tableHost.querySelector('#khs-table');

    tbody.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-khs-id]');
      if (btn) openDetail(btn.dataset.khsId);
    });

    bindSortableTable(tableEl, container.querySelector('#khs-sort-status'));

    const appendNext = (amount = INITIAL_RENDER_LIMIT) => {
      if (renderedCount >= filtered.length) return;
      const nextEnd = Math.min(filtered.length, renderedCount + amount);
      const chunk = filtered
        .slice(renderedCount, nextEnd)
        .map((it) => buildKhsRowHtml(it, activeP))
        .join('');
      tbody.insertAdjacentHTML('beforeend', chunk);
      renderedCount = nextEnd;
      renderLoadMoreControls();
    };

    const renderLoadMoreControls = () => {
      if (renderedCount >= filtered.length) {
        loadWrap.innerHTML = '';
        if (sentinelObserver) {
          sentinelObserver.disconnect();
          sentinelObserver = null;
        }
        return;
      }
      const remaining = filtered.length - renderedCount;
      loadWrap.innerHTML = `
        <div class="load-more-row" id="khs-scroll-sentinel">
          <span class="panel-meta tabular-nums">Ditampilkan ${formatNumber(renderedCount)} dari ${formatNumber(filtered.length)} item</span>
          <button type="button" class="btn btn-secondary" id="khs-load-all-btn">
            Muat Semua (${formatNumber(remaining)} tersisa)
          </button>
        </div>
      `;
      loadWrap.querySelector('#khs-load-all-btn').addEventListener('click', () => {
        appendNext(filtered.length);
      });
      if ('IntersectionObserver' in window) {
        if (sentinelObserver) sentinelObserver.disconnect();
        sentinelObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              appendNext(INITIAL_RENDER_LIMIT);
            }
          },
          { rootMargin: '260px 0px' }
        );
        const sentinel = loadWrap.querySelector('#khs-scroll-sentinel');
        if (sentinel) sentinelObserver.observe(sentinel);
      }
    };

    renderLoadMoreControls();
  };

  container.querySelector('#khs-select-paket').addEventListener('change', (e) => {
    state.khsFilters.paket = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#khs-select-sheet').addEventListener('change', (e) => {
    state.khsFilters.sheetId = e.target.value;
    state.khsFilters.jenis = '';
    state.khsFilters.satuan = '';
    callbacks.rerenderPage();
  });

  container.querySelector('#khs-edit-btn')?.addEventListener('click', () => {
    openKhsManagerModal(state.khsData, activeSheet.id, {
      onSelectPeriod: (periodId) => {
        state.khsFilters.sheetId = periodId;
        state.khsFilters.jenis = '';
        state.khsFilters.satuan = '';
      },
      onKhsChanged: () => {
        callbacks.onKhsChanged?.();
      },
      onResetBuiltin: (periodId) => {
        callbacks.onResetBuiltinKhs?.(periodId);
      }
    });
  });

  const searchInput = container.querySelector('#khs-filter-search');
  searchInput.addEventListener('input', () => {
    state.search.khs = searchInput.value;
    callbacks.syncTopbarSearch(searchInput.value);
    searchInput.closest('.filter-control').classList.toggle('is-active', Boolean(searchInput.value.trim()));
    syncResetVisibility();
    renderTableOnly();
  });

  container.querySelector('#khs-filter-jenis').addEventListener('change', (e) => {
    state.khsFilters.jenis = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#khs-filter-satuan').addEventListener('change', (e) => {
    state.khsFilters.satuan = e.target.value;
    callbacks.rerenderPage();
  });

  const matInput = container.querySelector('#khs-filter-mat');
  const clearMatBtn = container.querySelector('#khs-clear-mat');
  matInput.addEventListener('input', () => {
    state.khsFilters.matQuery = matInput.value;
    matInput.closest('.filter-control').classList.toggle('is-active', Boolean(matInput.value.trim()));
    clearMatBtn.hidden = !matInput.value.trim();
    syncResetVisibility();
    renderTableOnly();
  });
  clearMatBtn.addEventListener('click', () => {
    matInput.value = '';
    matInput.dispatchEvent(new Event('input'));
    matInput.focus();
  });

  const jasaInput = container.querySelector('#khs-filter-jasa');
  const clearJasaBtn = container.querySelector('#khs-clear-jasa');
  jasaInput.addEventListener('input', () => {
    state.khsFilters.jasaQuery = jasaInput.value;
    jasaInput.closest('.filter-control').classList.toggle('is-active', Boolean(jasaInput.value.trim()));
    clearJasaBtn.hidden = !jasaInput.value.trim();
    syncResetVisibility();
    renderTableOnly();
  });
  clearJasaBtn.addEventListener('click', () => {
    jasaInput.value = '';
    jasaInput.dispatchEvent(new Event('input'));
    jasaInput.focus();
  });

  container.querySelector('#khs-reset-btn')?.addEventListener('click', resetFilters);

  renderTableOnly();
}
