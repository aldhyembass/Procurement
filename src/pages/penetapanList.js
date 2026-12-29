import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { formatArinaDisplay } from '../utils/pelimpahanStore.js';
import {
  BRANCH_OPTIONS,
  buildPenetapanRows,
  PENETAPAN_STATUSES
} from '../utils/penetapanStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';

function statusBadgeClass(status) {
  if (status === 'Create Penetapan') return 'badge-ok';
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

export function getAllPenetapanRows(state) {
  return buildPenetapanRows(
    state.penetapanList || [],
    state.pelimpahanList || [],
    state.khsData || null
  );
}

export function getFilteredPenetapan(state) {
  const list = getAllPenetapanRows(state);
  const f = state.penetapanFilters || {};
  const globalQ = (state.search?.penetapan || '').trim().toLowerCase();
  const idQ = (f.id || '').trim().toLowerCase();
  const uraianQ = (f.uraian || '').trim().toLowerCase();
  const suratQ = (f.surat || '').trim().toLowerCase();

  return list.filter((item) => {
    if (f.mitra && item.mitra !== f.mitra) return false;
    if (f.branch && item.branch !== f.branch) return false;
    if (f.status && item.status !== f.status) return false;
    if (idQ) {
      const arinaLabel = item.isFromPelimpahan ? formatArinaDisplay(item.idArina).toLowerCase() : '';
      const idMatch =
        String(item.id || '').toLowerCase().includes(idQ) ||
        String(item.pelimpahanId || '').toLowerCase().includes(idQ) ||
        arinaLabel.includes(idQ);
      if (!idMatch) return false;
    }
    if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) return false;
    if (suratQ) {
      const combined = `${item.nomorSurat || ''} ${item.idPr || ''} ${item.nomorJustifikasi || ''} ${item.nomorNdePelimpahan || ''}`.toLowerCase();
      if (!combined.includes(suratQ)) return false;
    }
    if (!globalQ) return true;
    return (
      String(item.id || '').toLowerCase().includes(globalQ) ||
      String(item.pelimpahanId || '').toLowerCase().includes(globalQ) ||
      (item.isFromPelimpahan && formatArinaDisplay(item.idArina).toLowerCase().includes(globalQ)) ||
      String(item.mitra || '').toLowerCase().includes(globalQ) ||
      String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
      String(item.nomorSurat || '').toLowerCase().includes(globalQ) ||
      String(item.idPr || '').toLowerCase().includes(globalQ) ||
      String(item.nomorJustifikasi || '').toLowerCase().includes(globalQ) ||
      String(item.nomorNdePelimpahan || '').toLowerCase().includes(globalQ) ||
      String(item.branch || '').toLowerCase().includes(globalQ) ||
      String(item.status || '').toLowerCase().includes(globalQ)
    );
  });
}

export function getPenetapanExportPayload(state) {
  const rows = getFilteredPenetapan(state).map((p) => [
    p.id,
    p.pelimpahanId || '-',
    p.isFromPelimpahan ? formatArinaDisplay(p.idArina) : '-',
    p.mitra || '-',
    p.namaPekerjaan || '-',
    p.nomorSurat || '-',
    p.idPr || '-',
    p.branch || '-',
    p.paket || '-',
    p.khsId || '-',
    p.nilaiTotal || 0,
    p.ppn || 0,
    p.grandTotal || 0,
    p.nilaiJaminan || 0,
    p.status
  ]);
  return {
    filename: 'osp-fo-list-penetapan.csv',
    headers: [
      'ID',
      'ID Pelimpahan',
      'ID ARINA',
      'Mitra',
      'Uraian Pekerjaan',
      'Surat Penetapan',
      'ID PR',
      'Branch',
      'Paket KHS',
      'Periode KHS',
      'Nilai Total (Rp)',
      'PPn 11% (Rp)',
      'Grand Total (Rp)',
      'Nilai Jaminan (Rp)',
      'Status'
    ],
    rows
  };
}

let actionMenuEl = null;
let actionMenuCleanup = null;
let activeMenuTrigger = null;

export function destroyPenetapanActionMenu() {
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
  actionMenuEl.id = 'pen-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  let base;
  if (status === 'Create Penetapan') {
    base = [{ key: 'create', label: 'Create', icon: 'plus' }];
  } else if (status === 'Done') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'generate', label: 'Generate', icon: 'filePdf' },
      { key: 'view', label: 'View', icon: 'eye' },
      { key: 'download', label: 'Download', icon: 'download' }
    ];
  } else if (status === 'Draft Penetapan') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openPenetapanActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyPenetapanActionMenu();
    return;
  }
  destroyPenetapanActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi penetapan ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-pen-act="${escapeHtml(act.key)}">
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
      const actKey = btn.dataset.penAct;
      destroyPenetapanActionMenu();
      if (actKey === 'create') {
        callbacks.openCreatePenetapanFromPelimpahan?.(item.pelimpahanId);
      } else if (actKey === 'edit') {
        callbacks.openEditPenetapan?.(item.id);
      } else if (actKey === 'generate') {
        callbacks.openGeneratePenetapanPdf?.(item.id);
      } else if (actKey === 'view') {
        callbacks.openViewPenetapan?.(item.id);
      } else if (actKey === 'download') {
        callbacks.openDownloadPenetapanPdf?.(item.id);
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'penetapan',
          pelimpahanId: item.pelimpahanId || '',
          penetapanId: item.hasSavedPenetapan ? item.id : '',
          displayId: item.id,
          namaPekerjaan: item.namaPekerjaan,
          mitra: item.mitra
        });
      }
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyPenetapanActionMenu();
    }
  };
  const onDismiss = () => destroyPenetapanActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prevTrigger = activeMenuTrigger;
      destroyPenetapanActionMenu();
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
      const rowKey = item.rowKey || item.id;
      let idSubHtml = '';
      if (item.isFromPelimpahan && !item.hasSavedPenetapan) {
        const arinaClean = String(item.idArina || '').trim();
        idSubHtml = arinaClean
          ? `<div class="ksg-sub-cell tabular-nums">${escapeHtml(arinaClean)}</div>`
          : `<div class="ksg-sub-cell"><span class="badge badge-neutral">NON ARINA</span></div>`;
      } else if (item.isFromPelimpahan && item.hasSavedPenetapan && item.pelimpahanId) {
        idSubHtml = `<div class="ksg-sub-cell tabular-nums">Dari ${escapeHtml(item.pelimpahanId)}</div>`;
      }

      const idPrClean = String(item.idPr || '').trim();
      const suratCellHtml =
        item.isFromPelimpahan && !item.hasSavedPenetapan
          ? `
            <div class="tabular-nums">-</div>
            <div class="ksg-sub-cell tabular-nums">NDE: ${escapeHtml(item.nomorNdePelimpahan || '-')}</div>
          `
          : `
            <div>${escapeHtml(item.nomorSurat || '-')}</div>
            ${idPrClean ? `<div class="ksg-sub-cell tabular-nums">PR: ${escapeHtml(idPrClean)}</div>` : ''}
          `;

      return `
        <tr>
          <td class="tabular-nums">
            <div>${escapeHtml(item.id)}</div>
            ${idSubHtml}
          </td>
          <td class="pen-mitra-cell">${escapeHtml(item.mitra || '-')}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="pen-surat-cell tabular-nums">${suratCellHtml}</td>
          <td>
            <div>${escapeHtml(item.branch || '-')}</div>
            ${item.paket ? `<div class="ksg-sub-cell tabular-nums">${escapeHtml(item.paket)}</div>` : ''}
          </td>
          <td class="align-right tabular-nums" data-value="${Number(item.nilaiTotal) || 0}">${formatNumber(item.nilaiTotal || 0)}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-pen-menu-key="${escapeHtml(rowKey)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="pen-action-menu"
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

export function renderPenetapanListPage(container, state, callbacks) {
  const allList = getAllPenetapanRows(state);
  const f = state.penetapanFilters || { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.penetapan || '').trim() ||
      f.id.trim() ||
      f.mitra ||
      f.uraian.trim() ||
      f.surat.trim() ||
      f.branch ||
      f.status
  );

  const mitraOptionsSet = new Set(allList.map((item) => item.mitra).filter((m) => m && m !== '-'));
  const mitraOptions = [...mitraOptionsSet]
    .sort((a, b) => a.localeCompare(b, 'id'))
    .map((name) => `<option value="${escapeHtml(name)}" ${f.mitra === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const branchNames = [
    ...new Set([
      ...BRANCH_OPTIONS.map((b) => b.name),
      ...allList.map((item) => item.branch).filter((b) => b && b !== '-')
    ])
  ];
  const branchOptions = branchNames
    .map((name) => `<option value="${escapeHtml(name)}" ${f.branch === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const statusOptions = PENETAPAN_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const createCount = allList.filter((x) => x.status === 'Create Penetapan').length;
  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const draftCount = allList.filter((x) => x.status === 'Draft Penetapan').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredPenetapan(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List Penetapan">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-short ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="pen-filter-id">Filter ID atau ARINA</label>
          <input
            id="pen-filter-id"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID / ARINA"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.mitra ? 'is-active' : ''}">
          <label class="sr-only" for="pen-filter-mitra">Filter Mitra</label>
          <select id="pen-filter-mitra" class="filter-select" aria-label="Mitra">
            <option value="">Mitra</option>
            ${mitraOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control pen-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="pen-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="pen-filter-uraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian Pekerjaan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control pen-filter-mid ${f.surat.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="pen-filter-surat">Filter Nomor Surat Penetapan atau NDE</label>
          <input
            id="pen-filter-surat"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.surat)}"
            placeholder="S. Penetapan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="pen-filter-branch">Filter Branch</label>
          <select id="pen-filter-branch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="pen-filter-status">Filter Status</label>
          <select id="pen-filter-status" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="pen-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>

      <button type="button" class="btn btn-terracotta" id="pen-create-btn">
        Create Penetapan
      </button>
    </section>

    <div class="result-summary-bar">
      <p id="pen-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} penetapan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)
      </p>
      <span>Sumber WBS: PID_SULBAGSEL.xlsx &amp; KHS</span>
    </div>

    <section class="card table-card" id="penetapan-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="penetapan-table-heading">Pekerjaan</h2>
      </div>
      <p class="sr-only" role="status" id="penetapan-sort-status"></p>
      <div id="penetapan-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#penetapan-table-container');
  const countEl = container.querySelector('#pen-result-count');
  const resetBtn = container.querySelector('#pen-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.penetapan || '').trim() ||
        state.penetapanFilters.id.trim() ||
        state.penetapanFilters.mitra ||
        state.penetapanFilters.uraian.trim() ||
        state.penetapanFilters.surat.trim() ||
        state.penetapanFilters.branch ||
        state.penetapanFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.penetapan = '';
    state.penetapanFilters = { id: '', mitra: '', uraian: '', surat: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyPenetapanActionMenu();
    const rows = getFilteredPenetapan(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} penetapan (${createCount} Perlu Dibuat, ${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)`;

    if (!rows.length) {
      if (!allList.length) {
        tableHost.innerHTML = renderEmptyState({
          title: 'Belum ada surat penetapan',
          reason: 'Klik tombol Create Penetapan untuk membuat surat penetapan pekerjaan OSP-FO pertama Anda.',
          actionLabel: 'Create Penetapan',
          actionId: 'pen-empty-create'
        });
        tableHost.querySelector('#pen-empty-create')?.addEventListener('click', () => {
          callbacks.openCreatePenetapan();
        });
      } else {
        tableHost.innerHTML = renderEmptyState({
          title: 'Tidak ada penetapan yang cocok',
          reason: 'Kombinasi filter atau pencarian saat ini tidak menemukan data penetapan.',
          actionLabel: 'Reset Filter',
          actionId: 'pen-empty-reset'
        });
        tableHost.querySelector('#pen-empty-reset')?.addEventListener('click', resetAll);
      }
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="penetapan-table-heading" tabindex="0">
        <table class="data-table" id="penetapan-table">
          <caption class="sr-only">Daftar surat penetapan pekerjaan OSP-FO</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'penetapan-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Mitra', key: 'mitra' })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Surat Penetapan', key: 'nomorSurat' })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Nilai', key: 'nilaiTotal', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'penetapan-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${buildRowsHtml(rows)}</tbody>
        </table>
      </div>
    `;

    bindSortableTable(
      tableHost.querySelector('#penetapan-table'),
      container.querySelector('#penetapan-sort-status')
    );

    const rowByKey = new Map(rows.map((r) => [String(r.rowKey || r.id), r]));
    tableHost.querySelectorAll('[data-pen-menu-key]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowByKey.get(String(btn.dataset.penMenuKey));
        if (item) {
          openPenetapanActionMenu(btn, item, callbacks);
        }
      });
    });
  };

  container.querySelector('#pen-create-btn')?.addEventListener('click', () => {
    callbacks.openCreatePenetapan();
  });

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    input?.addEventListener('input', () => {
      state.penetapanFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#pen-filter-id', 'id');
  bindTextFilter('#pen-filter-uraian', 'uraian');
  bindTextFilter('#pen-filter-surat', 'surat');

  const bindSelectFilter = (selector, key) => {
    container.querySelector(selector)?.addEventListener('change', (e) => {
      state.penetapanFilters[key] = e.target.value;
      callbacks.rerenderPage();
    });
  };

  bindSelectFilter('#pen-filter-mitra', 'mitra');
  bindSelectFilter('#pen-filter-branch', 'branch');
  bindSelectFilter('#pen-filter-status', 'status');

  resetBtn?.addEventListener('click', resetAll);

  renderTableOnly();
}
