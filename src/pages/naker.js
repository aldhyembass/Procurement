import {
  openAddNakerModal,
  openConfirmDeleteModal,
  openNakerDetailModal
} from '../components/modal.js';
import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml } from '../utils/format.js';
import {
  NAKER_CATEGORIES,
  deleteNakerRecords,
  formatPeriodRange,
  getPrimaryJabatan
} from '../utils/nakerStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

function roleMatchesPeriod(role, periodeAwal, periodeAkhir) {
  if (!periodeAwal && !periodeAkhir) return true;
  if (!role.startDate && !role.endDate) return false;
  if (periodeAwal && role.endDate && role.endDate < periodeAwal) return false;
  if (periodeAkhir && role.startDate && role.startDate > periodeAkhir) return false;
  return true;
}

export function getFilteredNaker(state) {
  const items = Array.isArray(state.nakerData?.items) ? state.nakerData.items : [];
  const q = (state.search?.naker || '').trim().toLowerCase();
  const { kategori, instansi, periodeAwal, periodeAkhir } = state.nakerFilters || {};

  return items.filter((person) => {
    const roles = Array.isArray(person.jabatanList) ? person.jabatanList : [];
    if (kategori && !roles.some((r) => r.kategori === kategori)) return false;
    if (instansi && person.instansi !== instansi) return false;
    if (periodeAwal || periodeAkhir) {
      if (!roles.some((r) => roleMatchesPeriod(r, periodeAwal, periodeAkhir))) return false;
    }
    if (!q) return true;
    if (
      String(person.nama || '').toLowerCase().includes(q) ||
      String(person.nik || '').toLowerCase().includes(q) ||
      String(person.instansi || '').toLowerCase().includes(q)
    ) {
      return true;
    }
    return roles.some(
      (r) =>
        String(r.jabatan || '').toLowerCase().includes(q) ||
        String(r.kategori || '').toLowerCase().includes(q)
    );
  });
}

export function getNakerExportPayload(state) {
  const rows = [];
  for (const person of getFilteredNaker(state)) {
    const roles = Array.isArray(person.jabatanList) && person.jabatanList.length
      ? person.jabatanList
      : [{ jabatan: '-', kategori: '-', startDate: '', endDate: '' }];
    roles.forEach((role, idx) => {
      rows.push([
        person.nik || '-',
        person.nama || '-',
        person.instansi || '-',
        idx === 0 ? 'Utama' : `Additional ${idx + 1}`,
        role.jabatan || '-',
        role.kategori || '-',
        role.startDate || '-',
        role.endDate || '-'
      ]);
    });
  }
  return {
    filename: 'data-naker-procurement.csv',
    headers: [
      'NIK',
      'Nama',
      'Instansi',
      'Tipe Jabatan',
      'Jabatan',
      'Kategori',
      'Periode Awal',
      'Periode Akhir'
    ],
    rows
  };
}

function buildNakerRowsHtml(filtered, selectedIds) {
  return filtered
    .map((person) => {
      const roles = Array.isArray(person.jabatanList) ? person.jabatanList : [];
      const primary = getPrimaryJabatan(person);
      const extraRoles = roles.slice(1);
      const isSelected = selectedIds.has(String(person.id));
      const uniqueCats = [...new Set(roles.map((r) => r.kategori).filter(Boolean))];
      const periodSortVal = primary.startDate || primary.endDate || '9999-12-31';

      const extraHtml = extraRoles.length
        ? `
          <div class="naker-additional-list">
            ${extraRoles
              .slice(0, 3)
              .map(
                (r) => `
                  <span class="naker-role-additional">
                    <span class="naker-role-additional-title">${escapeHtml(r.jabatan)}</span>
                    <span class="naker-role-additional-meta">${escapeHtml(r.kategori)} | ${escapeHtml(formatPeriodRange(r.startDate, r.endDate))}</span>
                  </span>
                `
              )
              .join('')}
            ${
              extraRoles.length > 3
                ? `<span class="naker-role-more">+${extraRoles.length - 3} jabatan additional lainnya</span>`
                : ''
            }
          </div>
        `
        : '';

      const catBadgesHtml = uniqueCats
        .map((cat) => `<span class="badge badge-neutral naker-cat-badge">${escapeHtml(cat)}</span>`)
        .join('');

      return `
        <tr class="${isSelected ? 'is-selected' : ''}" data-row-naker-id="${escapeHtml(person.id)}">
          <td class="col-select">
            <label class="table-check-label">
              <input
                type="checkbox"
                class="checkbox-native naker-row-check"
                data-select-naker-id="${escapeHtml(person.id)}"
                aria-label="Pilih ${escapeHtml(person.nama)}"
                ${isSelected ? 'checked' : ''}
              />
            </label>
          </td>
          <td>
            <div class="mitra-name-cell">
              <button type="button" class="row-link-btn mitra-primary-name" data-naker-detail-id="${escapeHtml(person.id)}">
                ${escapeHtml(person.nama)}
              </button>
              <span class="mitra-sub-contract tabular-nums">NIK: ${escapeHtml(person.nik || '-')}</span>
            </div>
          </td>
          <td class="naker-jabatan-cell">
            <div class="naker-roles-stack">
              <div class="naker-role-primary">
                <span>${escapeHtml(primary.jabatan)}</span>
                ${
                  extraRoles.length
                    ? `<span class="badge badge-done tabular-nums">${roles.length} jabatan</span>`
                    : ''
                }
              </div>
              ${extraHtml}
            </div>
          </td>
          <td class="naker-cat-cell">
            <div class="naker-cat-stack">${catBadgesHtml || '-'}</div>
          </td>
          <td class="naker-instansi-cell">${escapeHtml(person.instansi || 'PT. Telkom Akses')}</td>
          <td class="naker-period-cell tabular-nums" data-value="${escapeHtml(periodSortVal)}">
            ${escapeHtml(formatPeriodRange(primary.startDate, primary.endDate))}
          </td>
          <td class="align-right">
            <div class="table-row-actions">
              <button type="button" class="table-action-link" data-naker-detail-id="${escapeHtml(person.id)}">
                Detail
              </button>
              <button
                type="button"
                class="btn-compact btn-compact-accent naker-add-role-inline"
                data-naker-addrole-id="${escapeHtml(person.id)}"
                aria-label="Tambah jabatan additional untuk ${escapeHtml(person.nama)}"
              >
                ${iconSpan('plus')}Jabatan
              </button>
              <button
                type="button"
                class="table-action-danger"
                data-delete-naker-id="${escapeHtml(person.id)}"
                aria-label="Hapus ${escapeHtml(person.nama)}"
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

export function renderNakerPage(container, state, callbacks) {
  if (!(state.nakerSelectedIds instanceof Set)) {
    state.nakerSelectedIds = new Set();
  }
  const nakerData = state.nakerData || { meta: {}, items: [] };
  const meta = nakerData.meta || {};
  const items = Array.isArray(nakerData.items) ? nakerData.items : [];
  const f = state.nakerFilters || { kategori: '', instansi: '', periodeAwal: '', periodeAkhir: '' };
  const q = state.search?.naker || '';
  const hasActiveFilter = Boolean(q.trim() || f.kategori || f.instansi || f.periodeAwal || f.periodeAkhir);
  const filtered = getFilteredNaker(state);

  const catCounts = meta.categoryCounts || {};
  const instansiList = Array.isArray(meta.instansiList) ? meta.instansiList : ['PT. Telkom Akses'];
  const mitraNames = (state.mitraData?.items || []).map((m) => m.nama).filter(Boolean);

  const categoryChipsHtml = `
    <button
      type="button"
      class="naker-cat-chip ${!f.kategori ? 'is-active' : ''}"
      data-naker-cat-chip=""
      aria-pressed="${!f.kategori}"
    >
      <span>Semua</span>
      <span class="naker-cat-count tabular-nums">${items.length}</span>
    </button>
    ${NAKER_CATEGORIES.map((cat) => {
      const count = catCounts[cat] || 0;
      const isActive = f.kategori === cat;
      return `
        <button
          type="button"
          class="naker-cat-chip ${isActive ? 'is-active' : ''}"
          data-naker-cat-chip="${escapeHtml(cat)}"
          aria-pressed="${isActive}"
        >
          <span>${escapeHtml(cat)}</span>
          <span class="naker-cat-count tabular-nums">${count}</span>
        </button>
      `;
    }).join('')}
  `;

  const kategoriOptions = NAKER_CATEGORIES.map(
    (cat) => `<option value="${escapeHtml(cat)}" ${f.kategori === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
  ).join('');

  const instansiOptions = instansiList
    .map(
      (ins) =>
        `<option value="${escapeHtml(ins)}" ${f.instansi === ins ? 'selected' : ''}>${escapeHtml(ins)}</option>`
    )
    .join('');

  container.innerHTML = `
    <section class="naker-cat-strip" aria-label="Kategori tenaga kerja">${categoryChipsHtml}</section>

    <section class="filter-row naker-filter-row" aria-label="Filter data Naker">
      <div class="filter-control filter-grow ${q.trim() ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="naker-filter-search">Cari nama, NIK, jabatan, kategori, atau instansi</label>
        <input
          id="naker-filter-search"
          class="filter-input"
          type="search"
          value="${escapeHtml(q)}"
          placeholder="Nama, NIK, Jabatan, atau Instansi"
          autocomplete="off"
        />
      </div>

      <div class="filter-control filter-select-wrap ${f.kategori ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="naker-filter-kategori">Kategori</label>
        <select id="naker-filter-kategori" class="filter-select" aria-label="Kategori Naker">
          <option value="">Semua Kategori</option>
          ${kategoriOptions}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-select-wrap ${f.instansi ? 'is-active' : ''}">
        ${iconSpan('filter')}
        <label class="sr-only" for="naker-filter-instansi">Instansi</label>
        <select id="naker-filter-instansi" class="filter-select" aria-label="Instansi Naker">
          <option value="">Semua Instansi</option>
          ${instansiOptions}
        </select>
        ${iconSpan('chevronDown', 'filter-select-chevron')}
      </div>

      <div class="filter-control filter-date-wrap ${f.periodeAwal ? 'is-active' : ''}">
        <label class="filter-date-label" for="naker-filter-start">Awal</label>
        <input
          id="naker-filter-start"
          class="filter-date-input tabular-nums"
          type="date"
          value="${escapeHtml(f.periodeAwal || '')}"
        />
      </div>

      <div class="filter-control filter-date-wrap ${f.periodeAkhir ? 'is-active' : ''}">
        <label class="filter-date-label" for="naker-filter-end">Akhir</label>
        <input
          id="naker-filter-end"
          class="filter-date-input tabular-nums"
          type="date"
          value="${escapeHtml(f.periodeAkhir || '')}"
        />
      </div>

      <button type="button" class="btn btn-secondary" id="naker-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
        ${iconSpan('reset')}Reset
      </button>
    </section>

    <div class="result-summary-bar">
      <p id="naker-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${meta.total || items.length} naker (${meta.totalRoles || 0} total jabatan)
      </p>
      <span>Sumber: ${escapeHtml(meta.sourceFile || 'DATA_NAKER.xlsx')}</span>
    </div>

    <section class="card table-card" id="naker-table-card">
      <div class="table-card-header">
        <div class="mitra-card-heading-group">
          <h2 class="table-card-title" id="naker-table-heading">List Naker</h2>
          <span class="badge badge-ok tabular-nums" id="naker-selected-badge" hidden>0 dipilih</span>
          <button type="button" class="btn-compact" id="naker-clear-selection-btn" hidden>Batal pilih</button>
        </div>
        <div class="mitra-toolbar-actions">
          <button
            type="button"
            class="btn btn-danger"
            id="naker-bulk-delete-btn"
            disabled
            title="Pilih minimal satu naker terlebih dahulu"
          >
            ${iconSpan('trash')}Hapus Naker
          </button>
          <button type="button" class="btn btn-primary" id="naker-add-btn">
            ${iconSpan('plus')}Tambah Naker
          </button>
        </div>
      </div>
      <p class="sr-only" role="status" id="naker-sort-status"></p>
      <div id="naker-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#naker-table-container');
  const countEl = container.querySelector('#naker-result-count');
  const resetBtn = container.querySelector('#naker-reset-btn');
  const selectedBadgeEl = container.querySelector('#naker-selected-badge');
  const clearSelectionBtn = container.querySelector('#naker-clear-selection-btn');
  const bulkDeleteBtn = container.querySelector('#naker-bulk-delete-btn');

  const openAddDialog = (defaultKategori = '') => {
    openAddNakerModal({
      existingItems: items,
      mitraNames,
      defaultKategori: defaultKategori || f.kategori || '',
      onNakerCreated: callbacks.onNakerCreated
    });
  };

  const resetAll = () => {
    state.search.naker = '';
    state.nakerFilters = { kategori: '', instansi: '', periodeAwal: '', periodeAkhir: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const syncSelectionUi = (visibleRows) => {
    const validIds = new Set(items.map((p) => String(p.id)));
    for (const id of [...state.nakerSelectedIds]) {
      if (!validIds.has(String(id))) state.nakerSelectedIds.delete(id);
    }

    const totalSel = state.nakerSelectedIds.size;
    if (selectedBadgeEl) {
      selectedBadgeEl.hidden = totalSel === 0;
      selectedBadgeEl.textContent = `${totalSel} dipilih`;
    }
    if (clearSelectionBtn) {
      clearSelectionBtn.hidden = totalSel === 0;
    }
    if (bulkDeleteBtn) {
      bulkDeleteBtn.disabled = totalSel === 0;
      bulkDeleteBtn.innerHTML =
        totalSel > 0
          ? `${iconSpan('trash')}Hapus Naker (${totalSel})`
          : `${iconSpan('trash')}Hapus Naker`;
    }

    const selectAllEl = tableHost.querySelector('#naker-select-all');
    if (selectAllEl) {
      const visibleIds = visibleRows.map((p) => String(p.id));
      const checkedCount = visibleIds.filter((id) => state.nakerSelectedIds.has(id)).length;
      selectAllEl.disabled = visibleIds.length === 0;
      selectAllEl.checked = visibleIds.length > 0 && checkedCount === visibleIds.length;
      selectAllEl.indeterminate = checkedCount > 0 && checkedCount < visibleIds.length;
    }
  };

  const confirmDeletePeople = (targets) => {
    if (!targets.length) return;
    const label =
      targets.length === 1
        ? `Hapus "${targets[0].nama}"?`
        : `Hapus ${targets.length} Data Naker?`;
    const msg =
      targets.length === 1
        ? 'Apakah Anda yakin ingin menghapus data personel ini beserta seluruh riwayat jabatannya?'
        : `Apakah Anda yakin ingin menghapus ${targets.length} personel terpilih beserta riwayat jabatannya?`;
    openConfirmDeleteModal({
      title: label,
      message: msg,
      items: targets.map((p) => ({
        nama: p.nama,
        kontrak: `NIK: ${p.nik || '-'} | ${getPrimaryJabatan(p).jabatan}`
      })),
      confirmLabel: targets.length === 1 ? 'Ya, Hapus' : `Ya, Hapus (${targets.length})`,
      warningNote:
        'Penghapusan disimpan lokal di browser dan langsung memengaruhi pemilihan pejabat tanda tangan pada PDF Penetapan.',
      listAriaLabel: 'Daftar naker yang akan dihapus',
      onConfirm: async () => {
        const ids = targets.map((p) => String(p.id));
        deleteNakerRecords(ids);
        callbacks.onNakerDeleted?.(ids, targets.map((p) => p.nama));
      }
    });
  };

  const renderTableOnly = () => {
    const rows = getFilteredNaker(state);
    const totalRolesVisible = rows.reduce(
      (sum, p) => sum + (Array.isArray(p.jabatanList) ? p.jabatanList.length : 0),
      0
    );
    countEl.textContent = `Menampilkan ${rows.length} dari ${meta.total || items.length} naker (${totalRolesVisible} jabatan)`;

    if (!rows.length) {
      const currentQ = (state.search?.naker || '').trim();
      const onlyCategorySelected =
        Boolean(f.kategori) && !currentQ && !f.instansi && !f.periodeAwal && !f.periodeAkhir;
      if (onlyCategorySelected) {
        tableHost.innerHTML = renderEmptyState({
          title: `Belum ada naker pada kategori ${f.kategori}`,
          reason: 'Tambahkan personel baru atau tambahkan jabatan additional pada personel yang sudah terdaftar.',
          actionLabel: 'Tambah Naker',
          actionId: 'naker-empty-add'
        });
        tableHost.querySelector('#naker-empty-add')?.addEventListener('click', () => {
          openAddDialog(f.kategori);
        });
      } else {
        tableHost.innerHTML = renderEmptyState({
          title: 'Tidak ada naker yang cocok',
          reason: 'Kombinasi pencarian, kategori, instansi, atau rentang periode saat ini tidak menemukan data.',
          actionLabel: 'Reset Filter',
          actionId: 'naker-empty-reset'
        });
        tableHost.querySelector('#naker-empty-reset')?.addEventListener('click', resetAll);
      }
      syncSelectionUi([]);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="naker-table-heading" tabindex="0">
        <table class="data-table naker-table" id="naker-table">
          <caption class="sr-only">Daftar tenaga kerja dan pejabat berwenang Procurement</caption>
          <thead>
            <tr>
              <th scope="col" class="col-select">
                <label class="table-check-label">
                  <input
                    type="checkbox"
                    id="naker-select-all"
                    class="checkbox-native"
                    aria-label="Pilih semua naker yang tampil"
                  />
                </label>
              </th>
              ${sortHeaderCell({ id: 'naker-table', label: 'Nama & NIK', key: 'nama' })}
              ${sortHeaderCell({ id: 'naker-table', label: 'Jabatan & Additional', key: 'jabatan' })}
              ${sortHeaderCell({ id: 'naker-table', label: 'Kategori', key: 'kategori' })}
              ${sortHeaderCell({ id: 'naker-table', label: 'Instansi', key: 'instansi' })}
              ${sortHeaderCell({ id: 'naker-table', label: 'Periode Utama', key: 'periode' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${buildNakerRowsHtml(rows, state.nakerSelectedIds)}</tbody>
        </table>
      </div>
    `;

    bindSortableTable(
      tableHost.querySelector('#naker-table'),
      container.querySelector('#naker-sort-status')
    );

    const rowMap = new Map(rows.map((p) => [String(p.id), p]));

    tableHost.querySelector('#naker-select-all')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      rows.forEach((p) => {
        const id = String(p.id);
        if (checked) state.nakerSelectedIds.add(id);
        else state.nakerSelectedIds.delete(id);
      });
      tableHost.querySelectorAll('.naker-row-check').forEach((cb) => {
        cb.checked = checked;
        cb.closest('tr')?.classList.toggle('is-selected', checked);
      });
      syncSelectionUi(rows);
    });

    tableHost.querySelectorAll('.naker-row-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = String(cb.dataset.selectNakerId);
        if (cb.checked) state.nakerSelectedIds.add(id);
        else state.nakerSelectedIds.delete(id);
        cb.closest('tr')?.classList.toggle('is-selected', cb.checked);
        syncSelectionUi(rows);
      });
    });

    tableHost.querySelectorAll('[data-naker-detail-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const person = rowMap.get(String(btn.dataset.nakerDetailId));
        if (!person) return;
        openNakerDetailModal(person, {
          mitraNames,
          onNakerUpdated: callbacks.onNakerUpdated,
          onNakerDeleted: callbacks.onNakerDeleted
        });
      });
    });

    tableHost.querySelectorAll('[data-naker-addrole-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const person = rowMap.get(String(btn.dataset.nakerAddroleId));
        if (!person) return;
        openNakerDetailModal(person, {
          mitraNames,
          onNakerUpdated: callbacks.onNakerUpdated,
          onNakerDeleted: callbacks.onNakerDeleted,
          startInEdit: true,
          focusNewRole: true
        });
      });
    });

    tableHost.querySelectorAll('[data-delete-naker-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const person = rowMap.get(String(btn.dataset.deleteNakerId));
        if (person) confirmDeletePeople([person]);
      });
    });

    syncSelectionUi(rows);
  };

  container.querySelector('#naker-add-btn')?.addEventListener('click', () => openAddDialog());

  clearSelectionBtn?.addEventListener('click', () => {
    state.nakerSelectedIds.clear();
    renderTableOnly();
  });

  bulkDeleteBtn?.addEventListener('click', () => {
    const selected = items.filter((p) => state.nakerSelectedIds.has(String(p.id)));
    confirmDeletePeople(selected);
  });

  container.querySelectorAll('[data-naker-cat-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.nakerFilters.kategori = btn.dataset.nakerCatChip || '';
      callbacks.rerenderPage();
    });
  });

  const searchInput = container.querySelector('#naker-filter-search');
  searchInput?.addEventListener('input', () => {
    state.search.naker = searchInput.value;
    callbacks.syncTopbarSearch(searchInput.value);
    searchInput.closest('.filter-control')?.classList.toggle('is-active', Boolean(searchInput.value.trim()));
    const anyActive = Boolean(
      searchInput.value.trim() ||
        state.nakerFilters.kategori ||
        state.nakerFilters.instansi ||
        state.nakerFilters.periodeAwal ||
        state.nakerFilters.periodeAkhir
    );
    if (resetBtn) resetBtn.hidden = !anyActive;
    renderTableOnly();
  });

  container.querySelector('#naker-filter-kategori')?.addEventListener('change', (e) => {
    state.nakerFilters.kategori = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#naker-filter-instansi')?.addEventListener('change', (e) => {
    state.nakerFilters.instansi = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#naker-filter-start')?.addEventListener('change', (e) => {
    state.nakerFilters.periodeAwal = e.target.value;
    callbacks.rerenderPage();
  });

  container.querySelector('#naker-filter-end')?.addEventListener('change', (e) => {
    state.nakerFilters.periodeAkhir = e.target.value;
    callbacks.rerenderPage();
  });

  resetBtn?.addEventListener('click', resetAll);

  renderTableOnly();
}
