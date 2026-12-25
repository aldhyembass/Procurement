import { openKhsDetailModal } from '../components/modal.js';
import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

const INITIAL_RENDER_LIMIT = 250;
let sentinelObserver = null;

function matchPriceRange(value, rule) {
  if (!rule) return true;
  if (rule === 'has') return value !== null && value > 0;
  if (rule === 'empty') return value === null;
  if (rule === 'lt50') return value !== null && value < 50000;
  if (rule === '50to500') return value !== null && value >= 50000 && value <= 500000;
  if (rule === 'gt500') return value !== null && value > 500000;
  return true;
}

export function getActiveKhsSheet(state) {
  const sheets = state.khsData?.sheets || [];
  return sheets.find((s) => s.id === state.khsFilters.sheetId) || sheets[0];
}

export function getFilteredKhsItems(state) {
  const sheet = getActiveKhsSheet(state);
  if (!sheet) return [];
  const q = state.search.khs.trim().toLowerCase();
  const { paket, jenis, satuan, matRange, jasaRange } = state.khsFilters;

  return sheet.items.filter((item) => {
    if (jenis && item.jenis !== jenis) return false;
    if (satuan && item.satuan !== satuan) return false;
    const price = item.prices[paket] || { material: null, jasa: null };
    if (!matchPriceRange(price.material, matRange)) return false;
    if (!matchPriceRange(price.jasa, jasaRange)) return false;
    if (!q) return true;
    return (
      item.designator.toLowerCase().includes(q) ||
      item.uraian.toLowerCase().includes(q) ||
      (item.designatorMaterial && item.designatorMaterial.toLowerCase().includes(q)) ||
      (item.designatorJasa && item.designatorJasa.toLowerCase().includes(q))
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
      'Jenis',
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
  return `
    <tr>
      <td class="khs-des-cell">
        <button type="button" class="row-link-btn" data-khs-id="${escapeHtml(item.id)}">
          ${escapeHtml(item.designator)}
        </button>
        <span class="khs-des-sub">${escapeHtml(item.jenis)}</span>
      </td>
      <td class="khs-uraian-cell">${escapeHtml(item.uraian)}</td>
      <td>${escapeHtml(item.satuan)}</td>
      <td class="align-right tabular-nums" data-value="${price.material ?? -1}">${matDisplay}</td>
      <td class="align-right tabular-nums" data-value="${price.jasa ?? -1}">${jasaDisplay}</td>
    </tr>
  `;
}

function priceRangeOptions(placeholder) {
  return `
    <option value="">${placeholder}</option>
    <option value="has">Ada Harga</option>
    <option value="empty">Tanpa Harga (-)</option>
    <option value="lt50">&lt; Rp 50.000</option>
    <option value="50to500">Rp 50.000 - Rp 500.000</option>
    <option value="gt500">&gt; Rp 500.000</option>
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

  const { paket, jenis, satuan, matRange, jasaRange } = state.khsFilters;
  const q = state.search.khs;
  const hasFilter = Boolean(q.trim() || jenis || satuan || matRange || jasaRange);
  const paketDesc = khsMeta.paketMeta[paket] || '';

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
          <label class="sr-only" for="khs-filter-jenis">Jenis Kontrak</label>
          <select id="khs-filter-jenis" class="filter-select">
            <option value="">Jenis Kontrak</option>
            ${jenisOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${satuan ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-satuan">Satuan</label>
          <select id="khs-filter-satuan" class="filter-select">
            <option value="">Satuan</option>
            ${satuanOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${matRange ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-mat">Harga Material</label>
          <select id="khs-filter-mat" class="filter-select">
            ${priceRangeOptions('H. Material')}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${jasaRange ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="khs-filter-jasa">Harga Jasa</label>
          <select id="khs-filter-jasa" class="filter-select">
            ${priceRangeOptions('H. Jasa')}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="khs-reset-btn" ${hasFilter ? '' : 'hidden'}>${iconSpan('reset')}Reset</button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="khs-result-count" role="status" aria-live="polite" class="tabular-nums"></p>
      <span>Sumber: ${escapeHtml(khsMeta.sourceFile)} (${escapeHtml(activeSheet.id)})</span>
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

  container.querySelector('#khs-filter-mat').value = matRange;
  container.querySelector('#khs-filter-jasa').value = jasaRange;

  const tableHost = container.querySelector('#khs-table-container');
  const countEl = container.querySelector('#khs-result-count');

  const openDetail = (id) => {
    const found = activeSheet.items.find((item) => item.id === id);
    if (!found) return;
    openKhsDetailModal({
      item: found,
      activeSheet,
      activePaket: state.khsFilters.paket,
      allSheets,
      paketMeta: khsMeta.paketMeta
    });
  };

  const resetFilters = () => {
    state.search.khs = '';
    state.khsFilters.jenis = '';
    state.khsFilters.satuan = '';
    state.khsFilters.matRange = '';
    state.khsFilters.jasaRange = '';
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
        reason: 'Ubah kata kunci designator atau reset filter jenis, satuan, maupun rentang harga.',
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

  const searchInput = container.querySelector('#khs-filter-search');
  const resetBtn = container.querySelector('#khs-reset-btn');
  searchInput.addEventListener('input', () => {
    state.search.khs = searchInput.value;
    callbacks.syncTopbarSearch(searchInput.value);
    searchInput.closest('.filter-control').classList.toggle('is-active', Boolean(searchInput.value.trim()));
    if (resetBtn) {
      resetBtn.hidden = !Boolean(
        state.search.khs.trim() ||
          state.khsFilters.jenis ||
          state.khsFilters.satuan ||
          state.khsFilters.matRange ||
          state.khsFilters.jasaRange
      );
    }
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

  container.querySelector('#khs-filter-mat').addEventListener('change', (e) => {
    state.khsFilters.matRange = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#khs-filter-jasa').addEventListener('change', (e) => {
    state.khsFilters.jasaRange = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#khs-reset-btn')?.addEventListener('click', resetFilters);

  renderTableOnly();
}
