import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { BRANCH_OPTIONS, formatDateSlash } from '../utils/penetapanStore.js';
import { buildPesananRows, PESANAN_STATUSES } from '../utils/pesananStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

function statusBadgeClass(status) {
  if (status === 'Create Pesanan') return 'badge-ok';
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

export function getAllPesananRows(state) {
  return buildPesananRows(
    state.penetapanList || [],
    state.kesanggupanList || [],
    state.pesananList || []
  );
}

export function getFilteredPesanan(state) {
  const list = getAllPesananRows(state);
  const f = state.pesananFilters || {};
  const globalQ = (state.search?.pesanan || '').trim().toLowerCase();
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
        String(item.poId || '').toLowerCase().includes(idQ) ||
        String(item.kesanggupanId || '').toLowerCase().includes(idQ) ||
        String(item.penetapanId || '').toLowerCase().includes(idQ);
      if (!idMatch) return false;
    }
    if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) return false;
    if (suratQ) {
      const combined = `${item.poId || ''} ${item.nomorPesanan || ''} ${item.nomorKesanggupan || ''} ${item.nomorPenetapan || ''}`.toLowerCase();
      if (!combined.includes(suratQ)) return false;
    }
    if (!globalQ) return true;
    return (
      String(item.id || '').toLowerCase().includes(globalQ) ||
      String(item.poId || '').toLowerCase().includes(globalQ) ||
      String(item.kesanggupanId || '').toLowerCase().includes(globalQ) ||
      String(item.penetapanId || '').toLowerCase().includes(globalQ) ||
      String(item.mitra || '').toLowerCase().includes(globalQ) ||
      String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorPesanan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorKesanggupan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorPenetapan || '').toLowerCase().includes(globalQ) ||
      String(item.branch || '').toLowerCase().includes(globalQ) ||
      String(item.status || '').toLowerCase().includes(globalQ)
    );
  });
}

export function getPesananExportPayload(state) {
  const rows = getFilteredPesanan(state).map((item) => [
    item.id,
    item.poId || '-',
    item.mitra || '-',
    item.namaPekerjaan || '-',
    item.nomorKesanggupan || '-',
    formatDateSlash(item.tanggalKesanggupan) || '-',
    item.nomorPesanan || '-',
    formatDateSlash(item.tanggalPesanan) || '-',
    formatDateSlash(item.deliveryDate) || '-',
    item.branch || '-',
    item.skema || '-',
    item.nilaiTotal || 0,
    item.poAmount || 0,
    item.status
  ]);
  return {
    filename: 'osp-fo-list-pesanan.csv',
    headers: [
      'ID Pesanan',
      'ID PO',
      'Mitra',
      'Uraian Pekerjaan',
      'Nomor Kesanggupan',
      'Tanggal Kesanggupan',
      'Nomor Surat Pesanan',
      'Tanggal PO',
      'Delivery Date PO',
      'Branch',
      'Skema',
      'Nilai BOQ (Rp)',
      'Nilai PO (Rp)',
      'Status'
    ],
    rows
  };
}

let actionMenuEl = null;
let actionMenuCleanup = null;
let activeMenuTrigger = null;

export function destroyPesananActionMenu() {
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
  actionMenuEl.id = 'psn-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  let base;
  if (status === 'Create Pesanan') {
    base = [{ key: 'create', label: 'Create', icon: 'plus' }];
  } else if (status === 'Done') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' },
      { key: 'generate', label: 'Generate', icon: 'filePdf' }
    ];
  } else if (status === 'Draft Pesanan') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openPesananActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyPesananActionMenu();
    return;
  }
  destroyPesananActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi pesanan ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-psn-act="${escapeHtml(act.key)}">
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
      const actKey = btn.dataset.psnAct;
      destroyPesananActionMenu();
      if (actKey === 'create') {
        callbacks.openCreatePesanan?.(item.penetapanId);
      } else if (actKey === 'edit') {
        callbacks.openEditPesanan?.(item.penetapanId);
      } else if (actKey === 'view') {
        callbacks.openViewPesanan?.(item.penetapanId);
      } else if (actKey === 'generate') {
        callbacks.openGeneratePesananPdf?.(item.penetapanId);
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'pesanan',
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
      destroyPesananActionMenu();
    }
  };
  const onDismiss = () => destroyPesananActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prevTrigger = activeMenuTrigger;
      destroyPesananActionMenu();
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
      const tglKsg = formatDateSlash(item.tanggalKesanggupan);
      const tglPo = formatDateSlash(item.tanggalPesanan);
      const dlvrPo = formatDateSlash(item.deliveryDate);
      const displayPo = item.nomorPesanan || item.poId || '-';
      return `
        <tr>
          <td class="tabular-nums">${escapeHtml(item.id)}</td>
          <td class="pen-mitra-cell">${escapeHtml(item.mitra || '-')}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(item.nomorKesanggupan || '-')}</div>
            ${tglKsg ? `<div class="ksg-sub-cell">${escapeHtml(tglKsg)}</div>` : ''}
          </td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(displayPo)}</div>
            ${
              tglPo || dlvrPo
                ? `<div class="ksg-sub-cell">${tglPo ? `PO ${escapeHtml(tglPo)}` : ''}${tglPo && dlvrPo ? ' | ' : ''}${dlvrPo ? `Dlvr ${escapeHtml(dlvrPo)}` : ''}</div>`
                : ''
            }
          </td>
          <td>${escapeHtml(item.branch || '-')}</td>
          <td class="align-right tabular-nums" data-value="${Number(item.nilaiTotal) || 0}">${formatNumber(item.nilaiTotal || 0)}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-psn-menu-id="${escapeHtml(item.penetapanId)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="psn-action-menu"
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

export function renderPesananListPage(container, state, callbacks) {
  const allList = getAllPesananRows(state);
  const f = state.pesananFilters || { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.pesanan || '').trim() ||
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

  const statusOptions = PESANAN_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const createCount = allList.filter((x) => x.status === 'Create Pesanan').length;
  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const draftCount = allList.filter((x) => x.status === 'Draft Pesanan').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredPesanan(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List Pesanan">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-short ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="psn-filter-id">Filter ID</label>
          <input
            id="psn-filter-id"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID / ID PO"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.mitra ? 'is-active' : ''}">
          <label class="sr-only" for="psn-filter-mitra">Filter Mitra</label>
          <select id="psn-filter-mitra" class="filter-select" aria-label="Mitra">
            <option value="">Mitra</option>
            ${mitraOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control pen-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="psn-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="psn-filter-uraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian Pekerjaan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control pen-filter-mid ${f.surat.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="psn-filter-surat">Filter Nomor PO, Pesanan, atau Kesanggupan</label>
          <input
            id="psn-filter-surat"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.surat)}"
            placeholder="No. PO / S. Pesanan / Ksg"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="psn-filter-branch">Filter Branch</label>
          <select id="psn-filter-branch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="psn-filter-status">Filter Status</label>
          <select id="psn-filter-status" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="psn-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="psn-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} pesanan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)
      </p>
      <span>Otomatis terhubung dari Kesanggupan berstatus Done</span>
    </div>

    <section class="card table-card" id="pesanan-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="pesanan-table-heading">Daftar Surat Pesanan Mitra</h2>
      </div>
      <p class="sr-only" role="status" id="pesanan-sort-status"></p>
      <div id="pesanan-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#pesanan-table-container');
  const countEl = container.querySelector('#psn-result-count');
  const resetBtn = container.querySelector('#psn-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.pesanan || '').trim() ||
        state.pesananFilters.id.trim() ||
        state.pesananFilters.mitra ||
        state.pesananFilters.uraian.trim() ||
        state.pesananFilters.surat.trim() ||
        state.pesananFilters.branch ||
        state.pesananFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.pesanan = '';
    state.pesananFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyPesananActionMenu();
    const rows = getFilteredPesanan(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} pesanan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)`;

    if (!allList.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Belum ada kesanggupan berstatus Done',
        reason: 'Surat Pesanan akan muncul otomatis setelah ada Surat Kesanggupan yang di-Submit (Done).',
        actionLabel: 'Buka List Kesanggupan',
        actionId: 'psn-open-kesanggupan-btn'
      });
      tableHost.querySelector('#psn-open-kesanggupan-btn')?.addEventListener('click', () => {
        callbacks.navigate?.('osp-fo-kesanggupan');
      });
      return;
    }

    if (!rows.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada data pesanan yang cocok',
        reason: 'Ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar pesanan.',
        actionLabel: 'Reset Filter',
        actionId: 'psn-empty-reset-btn'
      });
      tableHost.querySelector('#psn-empty-reset-btn')?.addEventListener('click', resetAll);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="pesanan-table-heading" tabindex="0">
        <table class="data-table psn-list-table" id="pesanan-table">
          <caption class="sr-only">Daftar surat pesanan mitra OSP-FO</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'pesanan-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'Mitra', key: 'mitra' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'S. Kesanggupan', key: 'nomorKesanggupan' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'No. PO / Pesanan', key: 'nomorPesanan' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'Nilai', key: 'nilaiTotal', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'pesanan-table', label: 'Status', key: 'status' })}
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
    tableHost.querySelectorAll('[data-psn-menu-id]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowMap.get(String(btn.dataset.psnMenuId));
        if (item) {
          openPesananActionMenu(btn, item, callbacks);
        }
      });
    });

    bindSortableTable(
      tableHost.querySelector('table'),
      container.querySelector('#pesanan-sort-status')
    );
  };

  renderTableOnly();

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    if (!input) return;
    input.addEventListener('input', () => {
      state.pesananFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  const bindSelectFilter = (selector, key) => {
    const select = container.querySelector(selector);
    if (!select) return;
    select.addEventListener('change', () => {
      state.pesananFilters[key] = select.value;
      select.closest('.filter-control')?.classList.toggle('is-active', Boolean(select.value));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#psn-filter-id', 'id');
  bindSelectFilter('#psn-filter-mitra', 'mitra');
  bindTextFilter('#psn-filter-uraian', 'uraian');
  bindTextFilter('#psn-filter-surat', 'surat');
  bindSelectFilter('#psn-filter-branch', 'branch');
  bindSelectFilter('#psn-filter-status', 'status');
  resetBtn?.addEventListener('click', resetAll);
}
