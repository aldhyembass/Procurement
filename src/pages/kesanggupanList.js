import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import {
  buildKesanggupanRows,
  KESANGGUPAN_STATUSES
} from '../utils/kesanggupanStore.js';
import { BRANCH_OPTIONS, formatDateSlash } from '../utils/penetapanStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

function statusBadgeClass(status) {
  if (status === 'Create Kesanggupan') return 'badge-ok';
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

export function getAllKesanggupanRows(state) {
  return buildKesanggupanRows(state.penetapanList || [], state.kesanggupanList || []);
}

export function getFilteredKesanggupan(state) {
  const list = getAllKesanggupanRows(state);
  const f = state.kesanggupanFilters || {};
  const globalQ = (state.search?.kesanggupan || '').trim().toLowerCase();
  const idQ = (f.id || '').trim().toLowerCase();
  const uraianQ = (f.uraian || '').trim().toLowerCase();
  const suratQ = (f.surat || '').trim().toLowerCase();

  return list.filter((item) => {
    if (f.mitra && item.mitra !== f.mitra) return false;
    if (f.branch && item.branch !== f.branch) return false;
    if (f.status && item.status !== f.status) return false;
    if (idQ) {
      const idMatch =
        String(item.id || '').toLowerCase().includes(idQ) ||
        String(item.penetapanId || '').toLowerCase().includes(idQ);
      if (!idMatch) return false;
    }
    if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) return false;
    if (suratQ) {
      const combinedSurat = `${item.nomorSurat || ''} ${item.nomorKesanggupan || ''}`.toLowerCase();
      if (!combinedSurat.includes(suratQ)) return false;
    }
    if (!globalQ) return true;
    return (
      String(item.id || '').toLowerCase().includes(globalQ) ||
      String(item.penetapanId || '').toLowerCase().includes(globalQ) ||
      String(item.mitra || '').toLowerCase().includes(globalQ) ||
      String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorSurat || '').toLowerCase().includes(globalQ) ||
      String(item.nomorKesanggupan || '').toLowerCase().includes(globalQ) ||
      String(item.branch || '').toLowerCase().includes(globalQ) ||
      String(item.status || '').toLowerCase().includes(globalQ)
    );
  });
}

export function getKesanggupanExportPayload(state) {
  const rows = getFilteredKesanggupan(state).map((item) => [
    item.id,
    item.mitra || '-',
    item.namaPekerjaan || '-',
    item.nomorSurat || '-',
    formatDateSlash(item.tanggalMulai) || '-',
    item.nomorKesanggupan || '-',
    formatDateSlash(item.tanggalKesanggupan) || '-',
    item.branch || '-',
    item.paket || '-',
    item.nilaiTotal || 0,
    item.ppn || 0,
    item.grandTotal || 0,
    item.status
  ]);
  return {
    filename: 'osp-fo-list-kesanggupan.csv',
    headers: [
      'ID Kesanggupan',
      'Mitra',
      'Uraian Pekerjaan',
      'Nomor Penetapan',
      'Tanggal Penetapan',
      'Nomor Kesanggupan',
      'Tanggal Kesanggupan',
      'Branch',
      'Paket KHS',
      'Nilai Total (Rp)',
      'PPn 11% (Rp)',
      'Grand Total (Rp)',
      'Status'
    ],
    rows
  };
}

let actionMenuEl = null;
let actionMenuCleanup = null;
let activeMenuTrigger = null;

export function destroyKesanggupanActionMenu() {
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
  actionMenuEl.id = 'ksg-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  let base;
  if (status === 'Create Kesanggupan') {
    base = [{ key: 'create', label: 'Create', icon: 'plus' }];
  } else if (status === 'Done') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' },
      { key: 'generate', label: 'Generate', icon: 'filePdf' }
    ];
  } else if (status === 'Draft Kesanggupan') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openKesanggupanActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyKesanggupanActionMenu();
    return;
  }
  destroyKesanggupanActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi kesanggupan ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-ksg-act="${escapeHtml(act.key)}">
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
      const actKey = btn.dataset.ksgAct;
      destroyKesanggupanActionMenu();
      if (actKey === 'create') {
        callbacks.openCreateKesanggupan?.(item.penetapanId);
      } else if (actKey === 'edit') {
        callbacks.openEditKesanggupan?.(item.penetapanId);
      } else if (actKey === 'view') {
        callbacks.openViewKesanggupan?.(item.penetapanId);
      } else if (actKey === 'generate') {
        callbacks.openGenerateKesanggupanPdf?.(item.penetapanId);
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'kesanggupan',
          penetapanId: item.penetapanId,
          displayId: item.id,
          namaPekerjaan: item.namaPekerjaan,
          mitra: item.mitra
        });
      }
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyKesanggupanActionMenu();
    }
  };
  const onDismiss = () => destroyKesanggupanActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prevTrigger = activeMenuTrigger;
      destroyKesanggupanActionMenu();
      prevTrigger?.focus();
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
  window.addEventListener('scroll', onDismiss, true);
  window.addEventListener('resize', onDismiss);
  actionMenuCleanup = () => {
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
      const tglPen = formatDateSlash(item.tanggalMulai);
      const tglKsg = formatDateSlash(item.tanggalKesanggupan);
      return `
        <tr>
          <td class="tabular-nums">${escapeHtml(item.id)}</td>
          <td class="pen-mitra-cell">${escapeHtml(item.mitra || '-')}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(item.nomorSurat || '-')}</div>
            ${tglPen ? `<div class="ksg-sub-cell">${escapeHtml(tglPen)}</div>` : ''}
          </td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(item.nomorKesanggupan || '-')}</div>
            ${tglKsg ? `<div class="ksg-sub-cell">${escapeHtml(tglKsg)}</div>` : ''}
          </td>
          <td>${escapeHtml(item.branch || '-')}</td>
          <td class="align-right tabular-nums" data-value="${Number(item.nilaiTotal) || 0}">${formatNumber(item.nilaiTotal || 0)}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-ksg-menu-id="${escapeHtml(item.penetapanId)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="ksg-action-menu"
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

export function renderKesanggupanListPage(container, state, callbacks) {
  const allList = getAllKesanggupanRows(state);
  const f = state.kesanggupanFilters || { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.kesanggupan || '').trim() ||
      f.id.trim() ||
      f.mitra ||
      f.uraian.trim() ||
      f.surat.trim() ||
      f.branch ||
      f.status
  );

  const mitraOptions = [...new Set(allList.map((item) => item.mitra).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'id'))
    .map((name) => `<option value="${escapeHtml(name)}" ${f.mitra === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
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

  const statusOptions = KESANGGUPAN_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const createCount = allList.filter((x) => x.status === 'Create Kesanggupan').length;
  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const draftCount = allList.filter((x) => x.status === 'Draft Kesanggupan').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredKesanggupan(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List Kesanggupan">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-short ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ksg-filter-id">Filter ID</label>
          <input
            id="ksg-filter-id"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.mitra ? 'is-active' : ''}">
          <label class="sr-only" for="ksg-filter-mitra">Filter Mitra</label>
          <select id="ksg-filter-mitra" class="filter-select" aria-label="Mitra">
            <option value="">Mitra</option>
            ${mitraOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control pen-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ksg-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="ksg-filter-uraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian Pekerjaan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control pen-filter-mid ${f.surat.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ksg-filter-surat">Filter Nomor Surat Penetapan atau Kesanggupan</label>
          <input
            id="ksg-filter-surat"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.surat)}"
            placeholder="S. Penetapan / Kesanggupan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="ksg-filter-branch">Filter Branch</label>
          <select id="ksg-filter-branch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="ksg-filter-status">Filter Status</label>
          <select id="ksg-filter-status" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="ksg-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="ksg-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} kesanggupan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)
      </p>
      <span>Otomatis terhubung dari Penetapan berstatus Done</span>
    </div>

    <section class="card table-card" id="kesanggupan-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="kesanggupan-table-heading">Daftar Kesanggupan Mitra</h2>
      </div>
      <p class="sr-only" role="status" id="kesanggupan-sort-status"></p>
      <div id="kesanggupan-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#kesanggupan-table-container');
  const countEl = container.querySelector('#ksg-result-count');
  const resetBtn = container.querySelector('#ksg-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.kesanggupan || '').trim() ||
        state.kesanggupanFilters.id.trim() ||
        state.kesanggupanFilters.mitra ||
        state.kesanggupanFilters.uraian.trim() ||
        state.kesanggupanFilters.surat.trim() ||
        state.kesanggupanFilters.branch ||
        state.kesanggupanFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.kesanggupan = '';
    state.kesanggupanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyKesanggupanActionMenu();
    const rows = getFilteredKesanggupan(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} kesanggupan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)`;

    if (!allList.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Belum ada penetapan berstatus Done',
        reason: 'Surat Kesanggupan akan muncul otomatis setelah ada Surat Penetapan yang di-Submit (Done).',
        actionLabel: 'Buka List Penetapan',
        actionId: 'ksg-open-penetapan-btn'
      });
      tableHost.querySelector('#ksg-open-penetapan-btn')?.addEventListener('click', () => {
        callbacks.navigate?.('osp-fo-penetapan');
      });
      return;
    }

    if (!rows.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada data kesanggupan yang cocok',
        reason: 'Ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar kesanggupan.',
        actionLabel: 'Reset Filter',
        actionId: 'ksg-empty-reset-btn'
      });
      tableHost.querySelector('#ksg-empty-reset-btn')?.addEventListener('click', resetAll);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="kesanggupan-table-heading" tabindex="0">
        <table class="data-table ksg-list-table" id="kesanggupan-table">
          <caption class="sr-only">Daftar surat kesanggupan mitra OSP-FO</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'Mitra', key: 'mitra' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'S. Penetapan', key: 'nomorSurat' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'S. Kesanggupan', key: 'nomorKesanggupan' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'Nilai', key: 'nilaiTotal', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'kesanggupan-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${buildRowsHtml(rows)}
          </tbody>
        </table>
      </div>
    `;

    const rowMap = new Map(rows.map((item) => [String(item.penetapanId), item]));
    tableHost.querySelectorAll('[data-ksg-menu-id]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowMap.get(String(btn.dataset.ksgMenuId));
        if (item) {
          openKesanggupanActionMenu(btn, item, callbacks);
        }
      });
    });

    bindSortableTable(
      tableHost.querySelector('table'),
      container.querySelector('#kesanggupan-sort-status')
    );
  };

  renderTableOnly();

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    if (!input) return;
    input.addEventListener('input', () => {
      state.kesanggupanFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  const bindSelectFilter = (selector, key) => {
    const select = container.querySelector(selector);
    if (!select) return;
    select.addEventListener('change', () => {
      state.kesanggupanFilters[key] = select.value;
      select.closest('.filter-control')?.classList.toggle('is-active', Boolean(select.value));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#ksg-filter-id', 'id');
  bindSelectFilter('#ksg-filter-mitra', 'mitra');
  bindTextFilter('#ksg-filter-uraian', 'uraian');
  bindTextFilter('#ksg-filter-surat', 'surat');
  bindSelectFilter('#ksg-filter-branch', 'branch');
  bindSelectFilter('#ksg-filter-status', 'status');
  resetBtn?.addEventListener('click', resetAll);
}
