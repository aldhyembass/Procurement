import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatRupiah } from '../utils/format.js';
import { BRANCH_OPTIONS, formatDateSlash } from '../utils/penetapanStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';
import { AKTUAL_STATUSES, buildAktualRows } from '../utils/aktualStore.js';

function statusBadgeClass(status) {
  if (status === 'Create Aktual') return 'badge-ok';
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

function jenisBadgeHtml(jenisTagihan) {
  const label = String(jenisTagihan || 'PENUH').toUpperCase();
  const isParsial = label.startsWith('PARSIAL');
  return `<span class="badge ${isParsial ? 'badge-warn' : 'badge-neutral'} akt-jenis-badge">${escapeHtml(label)}</span>`;
}

export function getAllAktualRows(state) {
  return buildAktualRows(
    state.penetapanList || [],
    state.kesanggupanList || [],
    state.pesananList || [],
    state.utAbdList || [],
    state.aktualList || []
  );
}

export function getFilteredAktual(state) {
  const list = getAllAktualRows(state);
  const f = state.aktualFilters || {};
  const globalQ = (state.search?.aktual || '').trim().toLowerCase();
  const idQ = (f.id || '').trim().toLowerCase();
  const uraianQ = (f.uraian || '').trim().toLowerCase();

  return list.filter((item) => {
    if (f.mitra && item.mitra !== f.mitra) return false;
    if (f.branch && item.branch !== f.branch) return false;
    if (f.status && item.status !== f.status) return false;
    if (f.jenis && String(item.jenisTagihan || 'PENUH').toUpperCase() !== f.jenis.toUpperCase()) return false;
    if (idQ) {
      const idMatch =
        String(item.id || '').toLowerCase().includes(idQ) ||
        String(item.utId || '').toLowerCase().includes(idQ) ||
        String(item.poId || '').toLowerCase().includes(idQ) ||
        String(item.pesananId || '').toLowerCase().includes(idQ) ||
        String(item.nomorPesanan || '').toLowerCase().includes(idQ);
      if (!idMatch) return false;
    }
    if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) return false;
    if (!globalQ) return true;
    return (
      String(item.id || '').toLowerCase().includes(globalQ) ||
      String(item.utId || '').toLowerCase().includes(globalQ) ||
      String(item.poId || '').toLowerCase().includes(globalQ) ||
      String(item.pesananId || '').toLowerCase().includes(globalQ) ||
      String(item.mitra || '').toLowerCase().includes(globalQ) ||
      String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorPesanan || '').toLowerCase().includes(globalQ) ||
      String(item.jenisTagihan || '').toLowerCase().includes(globalQ) ||
      String(item.branch || '').toLowerCase().includes(globalQ) ||
      String(item.status || '').toLowerCase().includes(globalQ)
    );
  });
}

export function getAktualExportPayload(state) {
  const rows = getFilteredAktual(state).map((item) => [
    item.id,
    item.utId,
    item.poId || '-',
    item.nomorPesanan || '-',
    item.jenisTagihan || 'PENUH',
    item.mitra || '-',
    item.namaPekerjaan || '-',
    item.nilaiSp || 0,
    item.nilaiRekon || 0,
    item.nilaiTambah || 0,
    item.nilaiKurang || 0,
    formatDateSlash(item.tanggalRekon) || '-',
    item.branch || '-',
    item.status
  ]);
  return {
    filename: 'osp-fo-list-aktual.csv',
    headers: [
      'ID Aktual',
      'ID UT & ABD',
      'ID PO',
      'Nomor Surat Pesanan',
      'Jenis Tagihan',
      'Mitra',
      'Uraian Pekerjaan',
      'Nilai SP (Rp)',
      'Nilai Rekon (Rp)',
      'Nilai Tambah (Rp)',
      'Nilai Kurang (Rp)',
      'Tanggal Rekon',
      'Branch',
      'Status'
    ],
    rows
  };
}

let actionMenuEl = null;
let actionMenuCleanup = null;
let activeMenuTrigger = null;

export function destroyAktualActionMenu() {
  if (typeof actionMenuCleanup === 'function') {
    actionMenuCleanup();
    actionMenuCleanup = null;
  }
  if (activeMenuTrigger) {
    activeMenuTrigger.setAttribute('aria-expanded', 'false');
    activeMenuTrigger = null;
  }
  if (actionMenuEl) {
    actionMenuEl.hidden = true;
    actionMenuEl.innerHTML = '';
  }
}

function getActionMenuEl() {
  if (actionMenuEl && document.body.contains(actionMenuEl)) return actionMenuEl;
  actionMenuEl = document.createElement('div');
  actionMenuEl.id = 'akt-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  let base;
  if (status === 'Create Aktual') {
    base = [{ key: 'create', label: 'Create', icon: 'plus' }];
  } else if (status === 'Done') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' },
      { key: 'generate', label: 'Generate', icon: 'filePdf' }
    ];
  } else if (status === 'Draft Aktual') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openAktualActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyAktualActionMenu();
    return;
  }
  destroyAktualActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi Aktual ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-akt-act="${escapeHtml(act.key)}">
          ${iconSpan(act.icon)}
          <span>${escapeHtml(act.label)}</span>
        </button>
      `
    )
    .join('');

  menu.hidden = false;
  menu.style.top = '0px';
  menu.style.left = '0px';

  const triggerRect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let left = triggerRect.right - menuRect.width;
  if (left < 10) left = 10;
  if (left + menuRect.width > window.innerWidth - 10) {
    left = Math.max(10, window.innerWidth - menuRect.width - 10);
  }
  const spaceBelow = window.innerHeight - triggerRect.bottom - 10;
  let top = triggerRect.bottom + 6;
  if (spaceBelow < menuRect.height && triggerRect.top > menuRect.height + 12) {
    top = triggerRect.top - menuRect.height - 6;
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  activeMenuTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');

  const menuItems = [...menu.querySelectorAll('[role="menuitem"]')];
  menuItems.forEach((btn) => {
    btn.addEventListener('click', () => {
      const actKey = btn.dataset.aktAct;
      destroyAktualActionMenu();
      if (actKey === 'create') {
        callbacks.openCreateAktual?.({ utId: item.utId, penetapanId: item.penetapanId });
      } else if (actKey === 'edit') {
        callbacks.openEditAktual?.({ utId: item.utId, penetapanId: item.penetapanId });
      } else if (actKey === 'view') {
        callbacks.openViewAktual?.({ utId: item.utId, penetapanId: item.penetapanId });
      } else if (actKey === 'generate') {
        callbacks.openGenerateAktualModal?.({ utId: item.utId, penetapanId: item.penetapanId });
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'aktual',
          penetapanId: item.penetapanId,
          utId: item.utId,
          aktualId: item.id,
          displayId: `${item.id} (${item.jenisTagihan})`,
          namaPekerjaan: item.namaPekerjaan,
          mitra: item.mitra
        });
      }
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyAktualActionMenu();
    }
  };
  const onDismiss = () => destroyAktualActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prev = activeMenuTrigger;
      destroyAktualActionMenu();
      prev?.focus();
      return;
    }
    const idx = menuItems.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      menuItems[(idx + 1) % menuItems.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      menuItems[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      menuItems[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      menuItems[menuItems.length - 1]?.focus();
    }
  };

  document.addEventListener('pointerdown', onOutsidePointer);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onDismiss);
  const scrollArmTimer = window.setTimeout(() => {
    window.addEventListener('scroll', onDismiss, true);
  }, 150);
  actionMenuCleanup = () => {
    window.clearTimeout(scrollArmTimer);
    document.removeEventListener('pointerdown', onOutsidePointer);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('scroll', onDismiss, true);
    window.removeEventListener('resize', onDismiss);
  };

  menuItems[0]?.focus({ preventScroll: true });
}

function buildRowsHtml(rows) {
  return rows
    .map((item) => {
      const badgeCls = statusBadgeClass(item.status);
      const displayPo = item.nomorPesanan || item.poId || '-';
      const rekonDate = formatDateSlash(item.tanggalRekon);
      const nilaiHtml = item.hasSavedRecord
        ? `
          <div class="tabular-nums">${escapeHtml(formatRupiah(item.nilaiRekon))}</div>
          ${rekonDate ? `<div class="ksg-sub-cell">${escapeHtml(rekonDate)}</div>` : ''}
        `
        : `<span class="ksg-sub-cell">Belum dihitung</span>`;

      return `
        <tr>
          <td class="tabular-nums">
            <div class="ut-id-stack">
              <span>${escapeHtml(item.id)}</span>
              <span class="ksg-sub-cell">${escapeHtml(item.utId)}</span>
            </div>
          </td>
          <td class="pen-mitra-cell">${escapeHtml(item.mitra || '-')}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(displayPo)}</div>
            ${item.poId ? `<div class="ksg-sub-cell">PO ${escapeHtml(item.poId)}</div>` : ''}
          </td>
          <td>${jenisBadgeHtml(item.jenisTagihan)}</td>
          <td class="align-right tabular-nums">${nilaiHtml}</td>
          <td>${escapeHtml(item.branch || '-')}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-akt-menu-key="${escapeHtml(item.utId)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="akt-action-menu"
            >
              <span>Detail</span>
              ${iconSpan('chevronDown', 'pen-detail-chevron')}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

export function renderAktualListPage(container, state, callbacks) {
  const allList = getAllAktualRows(state);
  const f = state.aktualFilters || { id: '', mitra: '', uraian: '', jenis: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.aktual || '').trim() ||
      f.id.trim() ||
      f.mitra ||
      f.uraian.trim() ||
      f.jenis ||
      f.branch ||
      f.status
  );

  const mitraOptions = [...new Set(allList.map((item) => item.mitra).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'id'))
    .map((name) => `<option value="${escapeHtml(name)}" ${f.mitra === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const jenisSet = new Set(['PENUH', 'PARSIAL 1', 'PARSIAL 2', 'PARSIAL 3']);
  for (const item of allList) {
    if (item.jenisTagihan) jenisSet.add(String(item.jenisTagihan).toUpperCase());
  }
  const jenisOptions = [...jenisSet]
    .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
    .map((label) => `<option value="${escapeHtml(label)}" ${f.jenis === label ? 'selected' : ''}>${escapeHtml(label)}</option>`)
    .join('');

  const branchNames = [
    ...new Set([
      ...BRANCH_OPTIONS.map((b) => b.name),
      ...allList.map((item) => item.branch).filter(Boolean)
    ])
  ];
  const branchOptions = branchNames
    .map((name) => `<option value="${escapeHtml(name)}" ${f.branch === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const statusOptions = AKTUAL_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const createCount = allList.filter((x) => x.status === 'Create Aktual').length;
  const draftCount = allList.filter((x) => x.status === 'Draft Aktual').length;
  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredAktual(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List Aktual">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-short ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="akt-filter-id">Filter ID</label>
          <input
            id="akt-filter-id"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID AK / UT / PO"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.mitra ? 'is-active' : ''}">
          <label class="sr-only" for="akt-filter-mitra">Filter Mitra</label>
          <select id="akt-filter-mitra" class="filter-select" aria-label="Mitra">
            <option value="">Mitra</option>
            ${mitraOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control ut-list-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="akt-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="akt-filter-uraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.jenis ? 'is-active' : ''}">
          <label class="sr-only" for="akt-filter-jenis">Filter Jenis Tagihan</label>
          <select id="akt-filter-jenis" class="filter-select" aria-label="Jenis Tagihan">
            <option value="">Jenis Tagihan</option>
            ${jenisOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="akt-filter-branch">Filter Branch</label>
          <select id="akt-filter-branch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="akt-filter-status">Filter Status</label>
          <select id="akt-filter-status" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="akt-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="akt-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} pekerjaan Aktual (${createCount} Perlu Dibuat, ${draftCount} Draft, ${doneCount} Done, ${cancelCount} Cancel)
      </p>
      <span>Otomatis terhubung dari UT &amp; ABD berstatus Done (termasuk tagihan Parsial)</span>
    </div>

    <section class="card table-card" id="akt-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="akt-table-heading">Daftar Aktual &amp; Rekonsiliasi Pekerjaan</h2>
      </div>
      <p class="sr-only" role="status" id="akt-sort-status"></p>
      <div id="akt-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#akt-table-container');
  const countEl = container.querySelector('#akt-result-count');
  const resetBtn = container.querySelector('#akt-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.aktual || '').trim() ||
        state.aktualFilters.id.trim() ||
        state.aktualFilters.mitra ||
        state.aktualFilters.uraian.trim() ||
        state.aktualFilters.jenis ||
        state.aktualFilters.branch ||
        state.aktualFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.aktual = '';
    state.aktualFilters = { id: '', mitra: '', uraian: '', jenis: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyAktualActionMenu();
    const rows = getFilteredAktual(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} pekerjaan Aktual (${createCount} Perlu Dibuat, ${draftCount} Draft, ${doneCount} Done, ${cancelCount} Cancel)`;

    if (!allList.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Belum ada UT & ABD berstatus Done',
        reason: 'Pekerjaan akan muncul otomatis di List Aktual setelah ada ID UT & ABD yang di-Submit (Done). Satu SP dapat muncul lebih dari sekali bila memiliki tagihan Parsial.',
        actionLabel: 'Buka List UT & ABD',
        actionId: 'akt-open-ut-btn'
      });
      tableHost.querySelector('#akt-open-ut-btn')?.addEventListener('click', () => {
        callbacks.navigate?.('osp-fo-ut-abd');
      });
      return;
    }

    if (!rows.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada data Aktual yang cocok',
        reason: 'Ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar Aktual.',
        actionLabel: 'Reset Filter',
        actionId: 'akt-empty-reset-btn'
      });
      tableHost.querySelector('#akt-empty-reset-btn')?.addEventListener('click', resetAll);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="akt-table-heading" tabindex="0">
        <table class="data-table akt-list-table" id="akt-table">
          <caption class="sr-only">Daftar aktual dan rekonsiliasi OSP-FO berdasarkan UT dan ABD</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'akt-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Mitra', key: 'mitra' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'No. SP / PO', key: 'nomorPesanan' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Jenis Tagihan', key: 'jenisTagihan' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Nilai Rekon', key: 'nilaiRekon', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'akt-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${buildRowsHtml(rows)}
          </tbody>
        </table>
      </div>
    `;

    const rowMap = new Map(rows.map((item) => [String(item.utId), item]));
    tableHost.querySelectorAll('[data-akt-menu-key]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowMap.get(String(btn.dataset.aktMenuKey));
        if (item) {
          openAktualActionMenu(btn, item, callbacks);
        }
      });
    });

    bindSortableTable(
      tableHost.querySelector('table'),
      container.querySelector('#akt-sort-status')
    );
  };

  renderTableOnly();

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    if (!input) return;
    input.addEventListener('input', () => {
      state.aktualFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  const bindSelectFilter = (selector, key) => {
    const select = container.querySelector(selector);
    if (!select) return;
    select.addEventListener('change', () => {
      state.aktualFilters[key] = select.value;
      select.closest('.filter-control')?.classList.toggle('is-active', Boolean(select.value));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#akt-filter-id', 'id');
  bindSelectFilter('#akt-filter-mitra', 'mitra');
  bindTextFilter('#akt-filter-uraian', 'uraian');
  bindSelectFilter('#akt-filter-jenis', 'jenis');
  bindSelectFilter('#akt-filter-branch', 'branch');
  bindSelectFilter('#akt-filter-status', 'status');
  resetBtn?.addEventListener('click', resetAll);
}
