import {
  openAddMitraModal,
  openConfirmDeleteModal,
  openMitraDetailModal
} from '../components/modal.js';
import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml } from '../utils/format.js';
import { deleteMitraRecords } from '../utils/mitraStore.js';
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
      String(item.nama || '').toLowerCase().includes(q) ||
      String(item.kontrak || '').toLowerCase().includes(q) ||
      String(item.area || '').toLowerCase().includes(q) ||
      String(item.alamat || '').toLowerCase().includes(q) ||
      String(item.pimpinan || '').toLowerCase().includes(q)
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
    m.klasifikasiSbujk || '',
    m.masaAkhirSbujk || '',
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
      'Klasifikasi SBUJK',
      'Masa Akhir SBUJK',
      'Jumlah Amandemen',
      'Alamat'
    ],
    rows
  };
}

function buildMitraRowsHtml(filtered, selectedIds) {
  return filtered
    .map((m) => {
      const badgeClass = m.status === 'Active' ? 'badge-ok' : 'badge-warn';
      const isSelected = selectedIds.has(Number(m.id));
      return `
        <tr class="${isSelected ? 'is-selected' : ''}" data-row-mitra-id="${m.id}">
          <td class="col-select">
            <label class="table-check-label">
              <input
                type="checkbox"
                class="checkbox-native mitra-row-check"
                data-select-mitra-id="${m.id}"
                aria-label="Pilih ${escapeHtml(m.nama)}"
                ${isSelected ? 'checked' : ''}
              />
            </label>
          </td>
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
            <div class="table-row-actions">
              <button type="button" class="table-action-link" data-mitra-id="${m.id}">
                Detail
              </button>
              <button
                type="button"
                class="table-action-danger"
                data-delete-mitra-id="${m.id}"
                aria-label="Hapus ${escapeHtml(m.nama)}"
              >
                ${iconSpan('trash')}Hapus
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

export function renderMitraPage(container, state, callbacks) {
  if (!(state.mitraSelectedIds instanceof Set)) {
    state.mitraSelectedIds = new Set();
  }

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
        <div class="mitra-card-heading-group">
          <h2 class="table-card-title" id="mitra-table-heading">List Mitra</h2>
          <span class="badge badge-ok tabular-nums" id="mitra-selected-badge" hidden>0 dipilih</span>
          <button type="button" class="btn-compact" id="mitra-clear-selection-btn" hidden>Batal pilih</button>
        </div>
        <div class="mitra-toolbar-actions">
          <button
            type="button"
            class="btn btn-danger"
            id="mitra-bulk-delete-btn"
            disabled
            title="Pilih minimal satu mitra terlebih dahulu"
          >
            ${iconSpan('trash')}Hapus Mitra
          </button>
          <button type="button" class="btn btn-primary" id="mitra-add-btn">
            ${iconSpan('plus')}Tambah Mitra
          </button>
        </div>
      </div>
      <p class="sr-only" role="status" id="mitra-sort-status"></p>
      <div id="mitra-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#mitra-table-container');
  const countEl = container.querySelector('#mitra-result-count');
  const selectedBadgeEl = container.querySelector('#mitra-selected-badge');
  const clearSelectionBtn = container.querySelector('#mitra-clear-selection-btn');
  const bulkDeleteBtn = container.querySelector('#mitra-bulk-delete-btn');

  const openAddDialog = () => {
    openAddMitraModal({
      existingItems: state.mitraData.items,
      areas: meta.areas,
      onMitraCreated: callbacks.onMitraCreated
    });
  };

  const syncSelectionUi = (visibleRows) => {
    const validIds = new Set(state.mitraData.items.map((item) => Number(item.id)));
    for (const id of [...state.mitraSelectedIds]) {
      if (!validIds.has(Number(id))) {
        state.mitraSelectedIds.delete(id);
      }
    }

    const totalSelected = state.mitraSelectedIds.size;
    const visibleSelected = visibleRows.filter((row) =>
      state.mitraSelectedIds.has(Number(row.id))
    ).length;

    const selectAllEl = tableHost.querySelector('#mitra-select-all');
    if (selectAllEl) {
      selectAllEl.disabled = visibleRows.length === 0;
      selectAllEl.checked = visibleRows.length > 0 && visibleSelected === visibleRows.length;
      selectAllEl.indeterminate =
        visibleSelected > 0 && visibleSelected < visibleRows.length;
    }

    if (selectedBadgeEl) {
      selectedBadgeEl.hidden = totalSelected === 0;
      selectedBadgeEl.textContent = `${totalSelected} dipilih`;
    }
    if (clearSelectionBtn) {
      clearSelectionBtn.hidden = totalSelected === 0;
    }
    if (bulkDeleteBtn) {
      bulkDeleteBtn.disabled = totalSelected === 0;
      bulkDeleteBtn.title =
        totalSelected === 0
          ? 'Pilih minimal satu mitra terlebih dahulu'
          : `Hapus ${totalSelected} mitra terpilih`;
      bulkDeleteBtn.innerHTML =
        totalSelected > 0
          ? `${iconSpan('trash')}Hapus Terpilih (${totalSelected})`
          : `${iconSpan('trash')}Hapus Mitra`;
    }
  };

  const confirmAndDeleteItems = (targets) => {
    if (!targets.length) return;
    const isSingle = targets.length === 1;
    openConfirmDeleteModal({
      title: isSingle ? 'Hapus Data Mitra?' : `Hapus ${targets.length} Data Mitra?`,
      message: isSingle
        ? 'Apakah Anda yakin ingin menghapus mitra ini dari daftar?'
        : `Apakah Anda yakin ingin menghapus ${targets.length} mitra terpilih dari daftar?`,
      items: targets.map((item) => ({ nama: item.nama, kontrak: item.kontrak })),
      confirmLabel: isSingle ? 'Ya, Hapus Mitra' : `Ya, Hapus ${targets.length} Mitra`,
      onConfirm: async () => {
        const ids = targets.map((item) => item.id);
        const names = targets.map((item) => item.nama);
        await deleteMitraRecords(ids);
        callbacks.onMitraDeleted?.(ids, names);
      }
    });
  };

  const bindRowButtons = (visibleRows) => {
    tableHost.querySelectorAll('[data-mitra-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.mitraId);
        const found = state.mitraData.items.find((item) => Number(item.id) === id);
        if (found) {
          openMitraDetailModal(found, {
            onToast: callbacks.showToast,
            onMitraUpdated: callbacks.onMitraUpdated,
            onMitraDeleted: callbacks.onMitraDeleted
          });
        }
      });
    });

    tableHost.querySelectorAll('[data-delete-mitra-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.deleteMitraId);
        const found = state.mitraData.items.find((item) => Number(item.id) === id);
        if (found) {
          confirmAndDeleteItems([found]);
        }
      });
    });

    const selectAllEl = tableHost.querySelector('#mitra-select-all');
    selectAllEl?.addEventListener('change', () => {
      const checkAll = selectAllEl.checked;
      for (const row of visibleRows) {
        const id = Number(row.id);
        if (checkAll) {
          state.mitraSelectedIds.add(id);
        } else {
          state.mitraSelectedIds.delete(id);
        }
      }
      tableHost.querySelectorAll('.mitra-row-check').forEach((cb) => {
        const id = Number(cb.dataset.selectMitraId);
        const isChecked = state.mitraSelectedIds.has(id);
        cb.checked = isChecked;
        cb.closest('tr')?.classList.toggle('is-selected', isChecked);
      });
      syncSelectionUi(visibleRows);
    });

    tableHost.querySelectorAll('.mitra-row-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.selectMitraId);
        if (cb.checked) {
          state.mitraSelectedIds.add(id);
        } else {
          state.mitraSelectedIds.delete(id);
        }
        cb.closest('tr')?.classList.toggle('is-selected', cb.checked);
        syncSelectionUi(visibleRows);
      });
    });
  };

  const renderTableOnly = () => {
    const rows = getFilteredMitra(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${meta.total} mitra (${meta.activeCount} Active, ${meta.nonActiveCount} Non Active)`;
    callbacks.updateSubtitle(`Data Mitra Kerja PT. Telkom Akses - ${rows.length} dari ${meta.total} mitra`);

    if (!rows.length) {
      const hasAnyMitra = state.mitraData.items.length > 0;
      const isFiltering = Boolean(
        state.search.mitra.trim() ||
          state.mitraFilters.batchKontrak ||
          state.mitraFilters.area ||
          state.mitraFilters.status
      );
      if (!hasAnyMitra && !isFiltering) {
        tableHost.innerHTML = renderEmptyState({
          title: 'Belum ada data mitra',
          reason: 'Seluruh data mitra telah dihapus. Tambahkan mitra baru untuk mulai mengisi daftar.',
          actionLabel: 'Tambah Mitra Baru',
          actionId: 'mitra-empty-add'
        });
        tableHost.querySelector('#mitra-empty-add')?.addEventListener('click', openAddDialog);
      } else {
        tableHost.innerHTML = renderEmptyState({
          title: 'Tidak ada mitra yang cocok',
          reason: 'Kombinasi pencarian dan filter tidak menemukan data mitra yang sesuai.',
          actionLabel: 'Reset Filter & Pencarian',
          actionId: 'mitra-empty-reset'
        });
        tableHost.querySelector('#mitra-empty-reset')?.addEventListener('click', resetAll);
      }
      syncSelectionUi([]);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="mitra-table-heading" tabindex="0">
        <table class="data-table" id="mitra-table">
          <caption class="sr-only">Daftar mitra kerja PT. Telkom Akses dari DATA_MITRA.xlsx</caption>
          <thead>
            <tr>
              <th scope="col" class="col-select">
                <label class="table-check-label" title="Pilih semua mitra yang ditampilkan">
                  <input
                    type="checkbox"
                    id="mitra-select-all"
                    class="checkbox-native"
                    aria-label="Pilih semua mitra yang ditampilkan"
                  />
                </label>
              </th>
              ${sortHeaderCell({ id: 'mitra-table', label: 'Nama Mitra', key: 'nama' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Jenis Kontrak', key: 'batchKontrak' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Area', key: 'area' })}
              ${sortHeaderCell({ id: 'mitra-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${buildMitraRowsHtml(rows, state.mitraSelectedIds)}</tbody>
        </table>
      </div>
    `;

    bindSortableTable(
      tableHost.querySelector('#mitra-table'),
      container.querySelector('#mitra-sort-status')
    );
    bindRowButtons(rows);
    syncSelectionUi(rows);
  };

  const resetAll = () => {
    state.search.mitra = '';
    state.mitraFilters = { batchKontrak: '', area: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  container.querySelector('#mitra-add-btn')?.addEventListener('click', openAddDialog);

  bulkDeleteBtn?.addEventListener('click', () => {
    const selectedItems = state.mitraData.items.filter((item) =>
      state.mitraSelectedIds.has(Number(item.id))
    );
    confirmAndDeleteItems(selectedItems);
  });

  clearSelectionBtn?.addEventListener('click', () => {
    state.mitraSelectedIds.clear();
    tableHost.querySelectorAll('.mitra-row-check').forEach((cb) => {
      cb.checked = false;
      cb.closest('tr')?.classList.remove('is-selected');
    });
    syncSelectionUi(getFilteredMitra(state));
  });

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
