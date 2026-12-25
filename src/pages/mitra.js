import { openMitraDetailModal } from '../components/modal.js';
import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml } from '../utils/format.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

export function getFilteredMitra(state) {
  const items = state.mitraData?.items || [];
  const q = state.search.mitra.trim().toLowerCase();
  const { batchKontrak, area, status } = state.mitraFilters;

  return items.filter((item) => {
    if (batchKontrak && item.batchKontrak !== batchKontrak) return false;
    if (area && item.area !== area) return false;
    if (status && item.status !== status) return false;
    if (!q) return true;
    return (
      item.nama.toLowerCase().includes(q) ||
      item.kontrak.toLowerCase().includes(q) ||
      item.area.toLowerCase().includes(q) ||
      item.alamat.toLowerCase().includes(q) ||
      (item.pimpinan && item.pimpinan.toLowerCase().includes(q))
    );
  });
}

export function getMitraExportPayload(state) {
  const rows = getFilteredMitra(state).map((m) => [
    m.nama,
    m.jenisKontrak,
    m.tahunKontrak,
    m.area,
    m.status,
    m.kontrak,
    m.tanggalKontrak,
    m.pimpinan || '',
    m.jabatan || '',
    m.amandemen.length,
    m.alamat
  ]);
  return {
    filename: 'data-mitra-procurement.csv',
    headers: [
      'Nama Mitra',
      'Jenis Kontrak',
      'Tahun Kontrak',
      'Area',
      'Status',
      'Nomor Kontrak',
      'Tanggal Kontrak',
      'Nama Pimpinan',
      'Jabatan Pimpinan',
      'Jumlah Amandemen',
      'Alamat'
    ],
    rows
  };
}

function buildMitraRowsHtml(filtered) {
  return filtered
    .map((m) => {
      const badgeClass = m.status === 'Active' ? 'badge-ok' : 'badge-warn';
      return `
        <tr>
          <td>
            <div class="mitra-name-cell">
              <button type="button" class="row-link-btn mitra-primary-name" data-mitra-id="${m.id}">
                ${escapeHtml(m.nama)}
              </button>
              <span class="mitra-sub-contract">${escapeHtml(m.kontrak || '-')}</span>
            </div>
          </td>
          <td>
            <span>${escapeHtml(m.jenisKontrak)}</span>
            <span class="khs-des-sub">${escapeHtml(m.tahunKontrak)}</span>
          </td>
          <td>${escapeHtml(m.area)}</td>
          <td><span class="badge ${badgeClass}">${escapeHtml(m.status)}</span></td>
          <td class="align-right">
            <button type="button" class="table-action-link" data-mitra-id="${m.id}">
              Detail
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

export function renderMitraPage(container, state, callbacks) {
  const meta = state.mitraData.meta;
  const { batchKontrak, area, status } = state.mitraFilters;
  const q = state.search.mitra;
  const hasActiveFilter = Boolean(q.trim() || batchKontrak || area || status);
  const filtered = getFilteredMitra(state);

  const batchOptions = meta.contractBatches
    .map(
      (batch) =>
        `<option value="${escapeHtml(batch)}" ${batchKontrak === batch ? 'selected' : ''}>${escapeHtml(batch)}</option>`
    )
    .join('');

  const areaOptions = meta.areas
    .map(
      (prov) =>
        `<option value="${escapeHtml(prov)}" ${area === prov ? 'selected' : ''}>${escapeHtml(prov)}</option>`
    )
    .join('');

  container.innerHTML = `
    <section class="filter-row" aria-label="Filter data mitra">
      <div class="filter-control filter-grow ${q.trim() ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="mitra-filter-search">Filter nama mitra, kontrak, pimpinan, atau alamat</label>
        <input
          id="mitra-filter-search"
          class="filter-input"
          type="search"
          value="${escapeHtml(q)}"
          placeholder="Nama Mitra, No. Kontrak, atau Pimpinan"
          autocomplete="off"
        />
      </div>

      <div class="filter-control filter-select-wrap ${batchKontrak ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="mitra-filter-batch">Jenis Kontrak</label>
        <select id="mitra-filter-batch" class="filter-select">
          <option value="">Jenis Kontrak</option>
          ${batchOptions}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${area ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="mitra-filter-area">Area</label>
        <select id="mitra-filter-area" class="filter-select">
          <option value="">Area</option>
          ${areaOptions}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${status ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="mitra-filter-status">Status</label>
        <select id="mitra-filter-status" class="filter-select">
          <option value="">Status</option>
          <option value="Active" ${status === 'Active' ? 'selected' : ''}>Active</option>
          <option value="Non Active" ${status === 'Non Active' ? 'selected' : ''}>Non Active</option>
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <button type="button" class="btn btn-secondary" id="mitra-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>${iconSpan('reset')}Reset</button>
    </section>

    <div class="result-summary-bar">
      <p id="mitra-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${meta.total} mitra (${meta.activeCount} Active, ${meta.nonActiveCount} Non Active)
      </p>
      <span>Sumber: ${escapeHtml(meta.sourceFile)}</span>
    </div>

    <section class="card table-card" id="mitra-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="mitra-table-heading">List Mitra</h2>
      </div>
      <p class="sr-only" role="status" id="mitra-sort-status"></p>
      <div id="mitra-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#mitra-table-container');
  const countEl = container.querySelector('#mitra-result-count');

  const bindRowButtons = () => {
    tableHost.querySelectorAll('[data-mitra-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.mitraId);
        const found = state.mitraData.items.find((item) => item.id === id);
        if (found) {
          openMitraDetailModal(found, callbacks.showToast);
        }
      });
    });
  };

  const renderTableOnly = () => {
    const rows = getFilteredMitra(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${meta.total} mitra (${meta.activeCount} Active, ${meta.nonActiveCount} Non Active)`;
    callbacks.updateSubtitle(`Data Mitra Kerja PT. Telkom Akses - ${rows.length} dari ${meta.total} mitra`);

    if (!rows.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada mitra yang cocok',
        reason: 'Kombinasi pencarian dan filter tidak menemukan data mitra di DATA_MITRA.xlsx.',
        actionLabel: 'Reset Filter & Pencarian',
        actionId: 'mitra-empty-reset'
      });
      tableHost.querySelector('#mitra-empty-reset')?.addEventListener('click', () => {
        resetAll();
      });
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="mitra-table-heading" tabindex="0">
        <table class="data-table" id="mitra-table">
          <caption class="sr-only">Daftar mitra kerja PT. Telkom Akses dari DATA_MITRA.xlsx</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'mitra-table', label: 'Nama Mitra', key: 'nama' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Jenis Kontrak', key: 'batchKontrak' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Area', key: 'area' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${buildMitraRowsHtml(rows)}</tbody>
        </table>
      </div>
    `;

    bindSortableTable(
      tableHost.querySelector('#mitra-table'),
      container.querySelector('#mitra-sort-status')
    );
    bindRowButtons();
  };

  const resetAll = () => {
    state.search.mitra = '';
    state.mitraFilters = { batchKontrak: '', area: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const searchInput = container.querySelector('#mitra-filter-search');
  const resetBtn = container.querySelector('#mitra-reset-btn');
  searchInput.addEventListener('input', () => {
    state.search.mitra = searchInput.value;
    callbacks.syncTopbarSearch(searchInput.value);
    searchInput.closest('.filter-control').classList.toggle('is-active', Boolean(searchInput.value.trim()));
    if (resetBtn) {
      resetBtn.hidden = !Boolean(
        state.search.mitra.trim() ||
          state.mitraFilters.batchKontrak ||
          state.mitraFilters.area ||
          state.mitraFilters.status
      );
    }
    renderTableOnly();
  });

  container.querySelector('#mitra-filter-batch').addEventListener('change', (e) => {
    state.mitraFilters.batchKontrak = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#mitra-filter-area').addEventListener('change', (e) => {
    state.mitraFilters.area = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#mitra-filter-status').addEventListener('change', (e) => {
    state.mitraFilters.status = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#mitra-reset-btn')?.addEventListener('click', resetAll);

  renderTableOnly();
}
