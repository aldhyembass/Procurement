import { iconSpan } from '../components/icons.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { BRANCH_OPTIONS } from '../utils/penetapanStore.js';
import {
  formatArinaDisplay,
  PELIMPAHAN_STATUSES
} from '../utils/pelimpahanStore.js';
import { bindSortableTable, sortHeaderCell } from '../utils/sort.js';
import { compareOspFoWorkflowRows } from '../utils/ospFoIds.js';

function statusBadgeClass(status) {
  if (status === 'Done') return 'badge-done';
  if (status === 'Cancel') return 'badge-alert';
  return 'badge-warn';
}

export function getFilteredPelimpahan(state) {
  const list = Array.isArray(state.pelimpahanList) ? state.pelimpahanList : [];
  const f = state.pelimpahanFilters || {};
  const globalQ = (state.search?.pelimpahan || '').trim().toLowerCase();
  const idQ = (f.id || '').trim().toLowerCase();
  const uraianQ = (f.uraian || '').trim().toLowerCase();
  const suratQ = (f.surat || '').trim().toLowerCase();

  return list
    .filter((item) => {
      if (f.branch && item.branch !== f.branch) return false;
      if (f.status && item.status !== f.status) return false;
      if (idQ) {
        const arinaLabel = formatArinaDisplay(item.idArina).toLowerCase();
        if (
          !String(item.id || '').toLowerCase().includes(idQ) &&
          !arinaLabel.includes(idQ)
        ) {
          return false;
        }
      }
      if (uraianQ && !String(item.namaPekerjaan || '').toLowerCase().includes(uraianQ)) {
        return false;
      }
      if (suratQ) {
        const combined = `${item.nomorJustifikasi || ''} ${item.nomorNdePelimpahan || ''}`.toLowerCase();
        if (!combined.includes(suratQ)) return false;
      }
      if (!globalQ) return true;
      return (
        String(item.id || '').toLowerCase().includes(globalQ) ||
        formatArinaDisplay(item.idArina).toLowerCase().includes(globalQ) ||
        String(item.namaPekerjaan || '').toLowerCase().includes(globalQ) ||
        String(item.nomorJustifikasi || '').toLowerCase().includes(globalQ) ||
        String(item.nomorNdePelimpahan || '').toLowerCase().includes(globalQ) ||
        String(item.branch || '').toLowerCase().includes(globalQ) ||
        String(item.paket || '').toLowerCase().includes(globalQ) ||
        String(item.status || '').toLowerCase().includes(globalQ)
      );
    })
    .sort(compareOspFoWorkflowRows);
}

export function getPelimpahanExportPayload(state) {
  const rows = getFilteredPelimpahan(state).map((p) => [
    p.id,
    formatArinaDisplay(p.idArina),
    p.namaPekerjaan || '-',
    p.nomorJustifikasi || '-',
    p.nomorNdePelimpahan || '-',
    p.branch || '-',
    p.paket || '-',
    p.khsId || '-',
    p.skema || '-',
    p.jangkaWaktu || 0,
    p.nilaiTotal || 0,
    p.ppn || 0,
    p.grandTotal || 0,
    p.status
  ]);
  return {
    filename: 'osp-fo-list-pelimpahan-mitra.csv',
    headers: [
      'ID',
      'ID ARINA',
      'Uraian Pekerjaan',
      'Nomor Justifikasi Kebutuhan',
      'Nomor NDE Pelimpahan',
      'Branch',
      'Paket KHS',
      'Periode KHS',
      'Skema',
      'Jangka Waktu (Hari)',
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

export function destroyPelimpahanActionMenu() {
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
  actionMenuEl.id = 'plm-action-menu';
  actionMenuEl.className = 'pen-action-menu';
  actionMenuEl.setAttribute('role', 'menu');
  actionMenuEl.hidden = true;
  document.body.appendChild(actionMenuEl);
  return actionMenuEl;
}

function getActionsForStatus(status) {
  // Pelimpahan Mitra does not expose Generate or Download actions.
  let base;
  if (status === 'Done' || status === 'Draft Pelimpahan') {
    base = [
      { key: 'edit', label: 'Edit', icon: 'edit' },
      { key: 'view', label: 'View', icon: 'eye' }
    ];
  } else {
    base = [{ key: 'view', label: 'View', icon: 'eye' }];
  }
  return [...base, { key: 'delete', label: 'Delete', icon: 'trash', danger: true }];
}

function openPelimpahanActionMenu(trigger, item, callbacks) {
  if (activeMenuTrigger === trigger && actionMenuEl && !actionMenuEl.hidden) {
    destroyPelimpahanActionMenu();
    return;
  }
  destroyPelimpahanActionMenu();
  const menu = getActionMenuEl();
  const actions = getActionsForStatus(item.status);
  menu.setAttribute('aria-label', `Aksi pelimpahan ${item.id}`);
  menu.innerHTML = actions
    .map(
      (act) => `
        <button type="button" role="menuitem" class="pen-action-menu-item${act.danger ? ' is-danger' : ''}" data-plm-act="${escapeHtml(act.key)}">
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
      const actKey = btn.dataset.plmAct;
      destroyPelimpahanActionMenu();
      if (actKey === 'edit') {
        callbacks.openEditPelimpahan?.(item.id);
      } else if (actKey === 'view') {
        callbacks.openViewPelimpahan?.(item.id);
      } else if (actKey === 'delete') {
        callbacks.onRequestDeleteOspFoJob?.({
          sourceStage: 'pelimpahan',
          pelimpahanId: item.id,
          displayId: item.id,
          namaPekerjaan: item.namaPekerjaan,
          mitra: '-'
        });
      }
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyPelimpahanActionMenu();
    }
  };
  const onDismiss = () => destroyPelimpahanActionMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prevTrigger = activeMenuTrigger;
      destroyPelimpahanActionMenu();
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
      const arinaClean = String(item.idArina || '').trim();
      const arinaHtml = arinaClean
        ? `<span class="tabular-nums">${escapeHtml(arinaClean)}</span>`
        : `<span class="badge badge-neutral">NON ARINA</span>`;

      return `
        <tr>
          <td class="tabular-nums">${escapeHtml(item.id)}</td>
          <td class="plm-arina-cell">${arinaHtml}</td>
          <td class="pen-uraian-cell">${escapeHtml(item.namaPekerjaan || '-')}</td>
          <td class="plm-surat-cell">
            <div class="tabular-nums"><strong>Just:</strong> ${escapeHtml(item.nomorJustifikasi || '-')}</div>
            <div class="ksg-sub-cell tabular-nums"><strong>NDE:</strong> ${escapeHtml(item.nomorNdePelimpahan || '-')}</div>
          </td>
          <td>
            <div>${escapeHtml(item.branch || '-')}</div>
            <div class="ksg-sub-cell tabular-nums">${escapeHtml(item.paket || '-')}</div>
          </td>
          <td class="align-right tabular-nums" data-value="${Number(item.nilaiTotal) || 0}">${formatNumber(item.nilaiTotal || 0)}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(item.status)}</span></td>
          <td class="align-right">
            <button
              type="button"
              class="table-action-link pen-detail-trigger"
              data-plm-menu-id="${escapeHtml(item.id)}"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="plm-action-menu"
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

export function renderPelimpahanListPage(container, state, callbacks) {
  const allList = Array.isArray(state.pelimpahanList) ? state.pelimpahanList : [];
  const f = state.pelimpahanFilters || { id: '', uraian: '', surat: '', branch: '', status: '' };
  const hasActiveFilter = Boolean(
    (state.search?.pelimpahan || '').trim() ||
      f.id.trim() ||
      f.uraian.trim() ||
      f.surat.trim() ||
      f.branch ||
      f.status
  );

  const branchNames = [
    ...new Set([
      ...BRANCH_OPTIONS.map((b) => b.name),
      ...allList.map((item) => item.branch).filter(Boolean)
    ])
  ];
  const branchOptions = branchNames
    .map((name) => `<option value="${escapeHtml(name)}" ${f.branch === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const statusOptions = PELIMPAHAN_STATUSES.map(
    (st) => `<option value="${escapeHtml(st)}" ${f.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
  ).join('');

  const doneCount = allList.filter((x) => x.status === 'Done').length;
  const draftCount = allList.filter((x) => x.status === 'Draft Pelimpahan').length;
  const cancelCount = allList.filter((x) => x.status === 'Cancel').length;
  const filtered = getFilteredPelimpahan(state);

  container.innerHTML = `
    <section class="pen-filter-bar" aria-label="Filter dan aksi List Pelimpahan Mitra">
      <div class="pen-filter-controls">
        <div class="filter-control pen-filter-mid ${f.id.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="plm-filter-id">Filter ID atau ID ARINA</label>
          <input
            id="plm-filter-id"
            name="plmFilterId"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.id)}"
            placeholder="ID / ARINA"
            autocomplete="off"
          />
        </div>

        <div class="filter-control pen-filter-mid ${f.uraian.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="plm-filter-uraian">Filter Uraian Pekerjaan</label>
          <input
            id="plm-filter-uraian"
            name="plmFilterUraian"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.uraian)}"
            placeholder="Uraian Pekerjaan"
            autocomplete="off"
          />
        </div>

        <div class="filter-control pen-filter-mid plm-filter-surat ${f.surat.trim() ? 'is-active' : ''}">
          ${iconSpan('filter')}
          <label class="sr-only" for="plm-filter-surat">Filter Nomor Justifikasi atau NDE</label>
          <input
            id="plm-filter-surat"
            name="plmFilterSurat"
            class="filter-input"
            type="search"
            value="${escapeHtml(f.surat)}"
            placeholder="No. Justifikasi / NDE"
            autocomplete="off"
          />
        </div>

        <div class="filter-control filter-select-wrap ${f.branch ? 'is-active' : ''}">
          <label class="sr-only" for="plm-filter-branch">Filter Branch</label>
          <select id="plm-filter-branch" name="plmFilterBranch" class="filter-select" aria-label="Branch">
            <option value="">Branch</option>
            ${branchOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <div class="filter-control filter-select-wrap ${f.status ? 'is-active' : ''}">
          <label class="sr-only" for="plm-filter-status">Filter Status</label>
          <select id="plm-filter-status" name="plmFilterStatus" class="filter-select" aria-label="Status">
            <option value="">Status</option>
            ${statusOptions}
          </select>
          ${iconSpan('chevronDown', 'filter-select-chevron')}
        </div>

        <button type="button" class="btn btn-secondary" id="plm-reset-btn" ${hasActiveFilter ? '' : 'hidden'}>
          ${iconSpan('reset')}Reset
        </button>
      </div>

      <button type="button" class="btn btn-terracotta" id="plm-create-btn">
        Create Pelimpahan
      </button>
    </section>

    <div class="result-summary-bar">
      <p id="plm-result-count" role="status" aria-live="polite" class="tabular-nums">
        Menampilkan ${filtered.length} dari ${allList.length} pelimpahan (${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)
      </p>
      <span>Pelimpahan berstatus Done otomatis masuk ke List Penetapan</span>
    </div>

    <section class="card table-card" id="pelimpahan-table-card">
      <div class="table-card-header">
        <h2 class="table-card-title" id="pelimpahan-table-heading">Pengajuan Pelimpahan Mitra</h2>
      </div>
      <p class="sr-only" role="status" id="pelimpahan-sort-status"></p>
      <div id="pelimpahan-table-container"></div>
    </section>
  `;

  const tableHost = container.querySelector('#pelimpahan-table-container');
  const countEl = container.querySelector('#plm-result-count');
  const resetBtn = container.querySelector('#plm-reset-btn');

  const syncResetVisibility = () => {
    const active = Boolean(
      (state.search?.pelimpahan || '').trim() ||
        state.pelimpahanFilters.id.trim() ||
        state.pelimpahanFilters.uraian.trim() ||
        state.pelimpahanFilters.surat.trim() ||
        state.pelimpahanFilters.branch ||
        state.pelimpahanFilters.status
    );
    if (resetBtn) resetBtn.hidden = !active;
  };

  const resetAll = () => {
    state.search.pelimpahan = '';
    state.pelimpahanFilters = { id: '', uraian: '', surat: '', branch: '', status: '' };
    callbacks.syncTopbarSearch('');
    callbacks.rerenderPage();
  };

  const renderTableOnly = () => {
    destroyPelimpahanActionMenu();
    const rows = getFilteredPelimpahan(state);
    countEl.textContent = `Menampilkan ${rows.length} dari ${allList.length} pelimpahan (${doneCount} Done, ${draftCount} Draft, ${cancelCount} Cancel)`;

    if (!rows.length) {
      if (!allList.length) {
        tableHost.innerHTML = renderEmptyState({
          title: 'Belum ada data pelimpahan mitra',
          reason: 'Klik Create Pelimpahan untuk mengajukan pekerjaan beserta PDF Justifikasi Kebutuhan dan NDE Pelimpahan sebelum penetapan mitra.',
          actionLabel: 'Create Pelimpahan',
          actionId: 'plm-empty-create'
        });
        tableHost.querySelector('#plm-empty-create')?.addEventListener('click', () => {
          callbacks.openCreatePelimpahan?.();
        });
      } else {
        tableHost.innerHTML = renderEmptyState({
          title: 'Tidak ada pelimpahan yang cocok',
          reason: 'Kombinasi filter atau pencarian saat ini tidak menemukan data pelimpahan mitra.',
          actionLabel: 'Reset Filter',
          actionId: 'plm-empty-reset'
        });
        tableHost.querySelector('#plm-empty-reset')?.addEventListener('click', resetAll);
      }
      return;
    }

    tableHost.innerHTML = `
      <div class="table-region" role="region" aria-labelledby="pelimpahan-table-heading" tabindex="0">
        <table class="data-table plm-list-table" id="pelimpahan-table">
          <caption class="sr-only">Daftar pengajuan pelimpahan mitra OSP-FO</caption>
          <thead>
            <tr>
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'ID', key: 'id' })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'ID ARINA', key: 'idArina' })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'Uraian Pekerjaan', key: 'namaPekerjaan' })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'Justifikasi & NDE', key: 'nomorJustifikasi' })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'Branch', key: 'branch' })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'Nilai', key: 'nilaiTotal', type: 'number', alignRight: true })}
              ${sortHeaderCell({ id: 'pelimpahan-table', label: 'Status', key: 'status' })}
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${buildRowsHtml(rows)}</tbody>
        </table>
      </div>
    `;

    bindSortableTable(
      tableHost.querySelector('#pelimpahan-table'),
      container.querySelector('#pelimpahan-sort-status')
    );

    const rowById = new Map(rows.map((r) => [String(r.id), r]));
    tableHost.querySelectorAll('[data-plm-menu-id]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const item = rowById.get(String(btn.dataset.plmMenuId));
        if (item) {
          openPelimpahanActionMenu(btn, item, callbacks);
        }
      });
    });
  };

  container.querySelector('#plm-create-btn')?.addEventListener('click', () => {
    callbacks.openCreatePelimpahan?.();
  });

  const bindTextFilter = (selector, key) => {
    const input = container.querySelector(selector);
    input?.addEventListener('input', () => {
      state.pelimpahanFilters[key] = input.value;
      input.closest('.filter-control')?.classList.toggle('is-active', Boolean(input.value.trim()));
      syncResetVisibility();
      renderTableOnly();
    });
  };

  bindTextFilter('#plm-filter-id', 'id');
  bindTextFilter('#plm-filter-uraian', 'uraian');
  bindTextFilter('#plm-filter-surat', 'surat');

  const bindSelectFilter = (selector, key) => {
    container.querySelector(selector)?.addEventListener('change', (e) => {
      state.pelimpahanFilters[key] = e.target.value;
      callbacks.rerenderPage();
    });
  };

  bindSelectFilter('#plm-filter-branch', 'branch');
  bindSelectFilter('#plm-filter-status', 'status');

  resetBtn?.addEventListener('click', resetAll);

  renderTableOnly();
}
