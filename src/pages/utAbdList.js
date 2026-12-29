import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml } from '../utils/format.js';
import { BRANCH_OPTIONS, formatDateSlash } from '../utils/penetapanStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';
import { buildUtAbdRows, UT_ABD_STATUSES } from '../utils/utAbdStore.js';

function statusBadgeClass(status) {
  if (status === 'Create UT & ABD') return 'badge-ok';
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

export function getAllUtAbdRows(state) {
  return buildUtAbdRows(
    state.penetapanList || [],
    state.kesanggupanList || [],
    state.pesananList || [],
    state.utAbdList || []
  );
}

export function getFilteredUtAbd(state) {
  const list = getAllUtAbdRows(state);
  const f = state.utAbdFilters || {};
  const globalQ = (state.search?.utAbd || '').trim().toLowerCase();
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
        String(item.pesananId || '').toLowerCase().includes(idQ) ||
        String(item.penetapanId || '').toLowerCase().includes(idQ) ||
        String(item.jenisTagihan || '').toLowerCase().includes(idQ);
      if (!idMatch) return false;
    }
    if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) return false;
    if (suratQ) {
      const combined = `${item.nomorBaAbd || ''} ${(item.bautNumbers || []).join(' ')} ${item.nomorPesanan || ''} ${item.poId || ''}`.toLowerCase();
      if (!combined.includes(suratQ)) return false;
    }
    if (!globalQ) return true;
    return (
      String(item.id || '').toLowerCase().includes(globalQ) ||
      String(item.poId || '').toLowerCase().includes(globalQ) ||
      String(item.pesananId || '').toLowerCase().includes(globalQ) ||
      String(item.penetapanId || '').toLowerCase().includes(globalQ) ||
      String(item.jenisTagihan || '').toLowerCase().includes(globalQ) ||
      String(item.mitra || '').toLowerCase().includes(globalQ) ||
      String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorPesanan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorBaAbd || '').toLowerCase().includes(globalQ) ||
      (item.bautNumbers || []).join(' ').toLowerCase().includes(globalQ) ||
      String(item.branch || '').toLowerCase().includes(globalQ) ||
      String(item.status || '').toLowerCase().includes(globalQ)
    );
  });
}

export function getUtAbdExportPayload(state) {
  const rows = getFilteredUtAbd(state).map((item) => [
    item.id,
    item.jenisTagihan || 'PENUH',
    item.poId || '-',
    item.mitra || '-',
    item.namaPekerjaan || '-',
    item.nomorPesanan || '-',
    formatDateSlash(item.deliveryDate) || '-',
    item.groupCount || 0,
    item.utLopCount || 0,
    item.parsialCount || 0,
    item.dropCount || 0,
    (item.bautNumbers || []).join('; ') || '-',
    item.nomorBaAbd || '-',
    formatDateSlash(item.baAbdDateIso) || '-',
    item.branch || '-',
    item.status
  ]);
  return {
    filename: 'osp-fo-list-ut-abd.csv',
    headers: [
      'ID UT & ABD',
      'Jenis Tagihan',
      'ID PO',
      'Mitra',
      'Uraian Pekerjaan',
      'Nomor Surat Pesanan',
      'Delivery Date PO',
      'Jumlah Kelompok BAUT',
      'LOP Uji Terima',
      'LOP Parsial',
      'LOP Drop',
      'Nomor BAUT',
      'Nomor BA ABD',
      'Tanggal BA ABD',
      'Branch',
      'Status'
    ],
    rows
  };
}

let actionMenuEl = null;
let actionMenuCleanup = null;
let activeMenuTrigger = null;

export function destroyUtAbdActionMenu() {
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
  actionMenuEl.id = 'ut-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  let base;
  if (status === 'Create UT & ABD') {
    base = [{ key: 'create', label: 'Create', icon: 'plus' }];
  } else if (status === 'Done') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' },
      { key: 'generate', label: 'Generate', icon: 'filePdf' }
    ];
  } else if (status === 'Draft UT & ABD') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openUtAbdActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyUtAbdActionMenu();
    return;
  }
  destroyUtAbdActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi UT & ABD ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-ut-act="${escapeHtml(act.key)}">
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
      const actKey = btn.dataset.utAct;
      destroyUtAbdActionMenu();
      if (actKey === 'create') {
        callbacks.openCreateUtAbd?.({
          utId: item.id,
          penetapanId: item.penetapanId,
          batchIndex: item.batchIndex,
          parentUtId: item.parentUtId
        });
      } else if (actKey === 'edit') {
        callbacks.openEditUtAbd?.({
          utId: item.id,
          penetapanId: item.penetapanId,
          batchIndex: item.batchIndex,
          parentUtId: item.parentUtId
        });
      } else if (actKey === 'view') {
        callbacks.openViewUtAbd?.({
          utId: item.id,
          penetapanId: item.penetapanId,
          batchIndex: item.batchIndex,
          parentUtId: item.parentUtId
        });
      } else if (actKey === 'generate') {
        callbacks.openGenerateUtAbdModal?.({
          utId: item.id,
          penetapanId: item.penetapanId,
          batchIndex: item.batchIndex
        });
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'ut-abd',
          penetapanId: item.penetapanId,
          utId: item.id,
          batchIndex: item.batchIndex,
          displayId: item.id,
          namaPekerjaan: item.namaPekerjaan,
          mitra: item.mitra
        });
      }
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyUtAbdActionMenu();
    }
  };
  const onDismiss = () => destroyUtAbdActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prevTrigger = activeMenuTrigger;
      destroyUtAbdActionMenu();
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

function jenisBadgeHtml(jenisTagihan) {
  const label = String(jenisTagihan || 'PENUH').toUpperCase();
  const isParsial = label.startsWith('PARSIAL');
  return `<span class="badge ${isParsial ? 'badge-warn' : 'badge-neutral'} ut-jenis-badge">${escapeHtml(label)}</span>`;
}

function buildRowsHtml(rows) {
  return rows
    .map((item) => {
      const badgeCls = statusBadgeClass(item.status);
      const dlvr = formatDateSlash(item.deliveryDate);
      const baAbdDate = formatDateSlash(item.baAbdDateIso);
      const displayPo = item.nomorPesanan || item.poId || '-';

      const summaryParts = [];
      if (item.hasSavedRecord) {
        summaryParts.push(`<span class="ut-list-stat">${item.groupCount} Klp UT</span>`);
      } else {
        summaryParts.push(`<span class="ut-list-stat">${item.totalLopCount} LOP</span>`);
      }
      if (item.parsialCount > 0) {
        summaryParts.push(`<span class="badge badge-warn">${item.parsialCount} Parsial</span>`);
      }
      if (item.dropCount > 0) {
        summaryParts.push(`<span class="badge badge-alert">${item.dropCount} Drop</span>`);
      }

      return `
        <tr>
          <td class="tabular-nums">
            <div class="ut-id-stack">
              <span>${escapeHtml(item.id)}</span>
              ${jenisBadgeHtml(item.jenisTagihan)}
            </div>
          </td>
          <td class="pen-mitra-cell">${escapeHtml(item.mitra || '-')}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(displayPo)}</div>
            ${dlvr ? `<div class="ksg-sub-cell">Dlvr ${escapeHtml(dlvr)}</div>` : ''}
          </td>
          <td>
            <div class="ut-list-summary-cell">${summaryParts.join('')}</div>
          </td>
          <td class="pen-surat-cell tabular-nums">
            <div>${escapeHtml(item.nomorBaAbd || '-')}</div>
            ${baAbdDate ? `<div class="ksg-sub-cell">${escapeHtml(baAbdDate)}</div>` : ''}
          </td>
          <td>${escapeHtml(item.branch || '-')}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-ut-menu-key="${escapeHtml(item.id)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="ut-action-menu"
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

export function renderUtAbdListPage(container, state, callbacks) {
  const allList = getAllUtAbdRows(state);
  const f = state.utAbdFilters || { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.utAbd || '').trim() ||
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

  const statusOptions = UT_ABD_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const createCount = allList.filter((x) => x.status === 'Create UT & ABD').length;
  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const draftCount = allList.filter((x) => x.status === 'Draft UT & ABD').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredUtAbd(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List UT dan ABD">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-short ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ut-filter-id">Filter ID</label>
          <input
            id="ut-filter-id"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID UT / PO"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.mitra ? 'is-active' : ''}">
          <label class="sr-only" for="ut-filter-mitra">Filter Mitra</label>
          <select id="ut-filter-mitra" class="filter-select" aria-label="Mitra">
            <option value="">Mitra</option>
            ${mitraOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control ut-list-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ut-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="ut-filter-uraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian"
            autocomplete="off"
          />
        </div>

        <div class="filter-control ut-list-filter-mid ${f.surat.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="ut-filter-surat">Filter Nomor BAUT, BA ABD, atau PO</label>
          <input
            id="ut-filter-surat"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.surat)}"
            placeholder="No. BAUT/ABD"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="ut-filter-branch">Filter Branch</label>
          <select id="ut-filter-branch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="ut-filter-status">Filter Status</label>
          <select id="ut-filter-status" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="ut-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>
    </section>

    <div class="result-summary-bar">
      <p id="ut-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} pekerjaan UT &amp; ABD (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)
      </p>
      <span>Otomatis terhubung dari Pesanan berstatus Done</span>
    </div>

    <section class="card table-card" id="ut-abd-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="ut-abd-table-heading">Daftar Uji Terima (BAUT) &amp; BA ABD</h2>
      </div>
      <p class="sr-only" role="status" id="ut-abd-sort-status"></p>
      <div id="ut-abd-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#ut-abd-table-container');
  const countEl = container.querySelector('#ut-result-count');
  const resetBtn = container.querySelector('#ut-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.utAbd || '').trim() ||
        state.utAbdFilters.id.trim() ||
        state.utAbdFilters.mitra ||
        state.utAbdFilters.uraian.trim() ||
        state.utAbdFilters.surat.trim() ||
        state.utAbdFilters.branch ||
        state.utAbdFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.utAbd = '';
    state.utAbdFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyUtAbdActionMenu();
    const rows = getFilteredUtAbd(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} pekerjaan UT & ABD (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)`;

    if (!allList.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Belum ada pesanan berstatus Done',
        reason: 'Pekerjaan akan muncul otomatis di UT & ABD setelah ada Surat Pesanan yang di-Submit (Done).',
        actionLabel: 'Buka List Pesanan',
        actionId: 'ut-open-pesanan-btn'
      });
      tableHost.querySelector('#ut-open-pesanan-btn')?.addEventListener('click', () => {
        callbacks.navigate?.('osp-fo-pesanan');
      });
      return;
    }

    if (!rows.length) {
      tableHost.innerHTML = renderEmptyState({
        title: 'Tidak ada data UT & ABD yang cocok',
        reason: 'Ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar UT & ABD.',
        actionLabel: 'Reset Filter',
        actionId: 'ut-empty-reset-btn'
      });
      tableHost.querySelector('#ut-empty-reset-btn')?.addEventListener('click', resetAll);
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="ut-abd-table-heading" tabindex="0">
        <table class="data-table ut-list-table" id="ut-abd-table">
          <caption class="sr-only">Daftar uji terima BAUT dan berita acara as-built drawing OSP-FO</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'Mitra', key: 'mitra' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'No. PO / Pesanan', key: 'nomorPesanan' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'Ringkasan LOP / UT', key: 'groupCount', type: 'number' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'No. BA ABD', key: 'nomorBaAbd' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'ut-abd-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${buildRowsHtml(rows)}
          </tbody>
        </table>
      </div>
    `;

    const rowMap = new Map(rows.map((item) => [String(item.id), item]));
    tableHost.querySelectorAll('[data-ut-menu-key]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowMap.get(String(btn.dataset.utMenuKey));
        if (item) {
          openUtAbdActionMenu(btn, item, callbacks);
        }
      });
    });

    bindSortableTable(
      tableHost.querySelector('table'),
      container.querySelector('#ut-abd-sort-status')
    );
  };

  renderTableOnly();

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    if (!input) return;
    input.addEventListener('input', () => {
      state.utAbdFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  const bindSelectFilter = (selector, key) => {
    const select = container.querySelector(selector);
    if (!select) return;
    select.addEventListener('change', () => {
      state.utAbdFilters[key] = select.value;
      select.closest('.filter-control')?.classList.toggle('is-active', Boolean(select.value));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#ut-filter-id', 'id');
  bindSelectFilter('#ut-filter-mitra', 'mitra');
  bindTextFilter('#ut-filter-uraian', 'uraian');
  bindTextFilter('#ut-filter-surat', 'surat');
  bindSelectFilter('#ut-filter-branch', 'branch');
  bindSelectFilter('#ut-filter-status', 'status');
  resetBtn?.addEventListener('click', resetAll);
}
