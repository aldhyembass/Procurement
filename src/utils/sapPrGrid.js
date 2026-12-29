import { escapeHtml, formatNumber } from './format.js';

export const SAP_PR_COLUMNS = [
  { key: 'item_line', label: 'Item / Line', align: 'center', width: '82px' },
  { key: 'account_assignment', label: 'A', align: 'center', width: '38px' },
  { key: 'item_category', label: 'I', align: 'center', width: '36px' },
  { key: 'material_sap_id', label: 'Material', align: 'left', width: '148px' },
  { key: 'short_text', label: 'Short Text', align: 'left', width: '270px' },
  { key: 'qty', label: 'QTY', align: 'center', width: '62px' },
  { key: 'unit', label: 'Unit', align: 'center', width: '56px' },
  { key: 'delivery_date', label: 'Delivery Date', align: 'center', width: '108px' },
  { key: 'material_group', label: 'Material Group', align: 'center', width: '108px' },
  { key: 'plant', label: 'Plant', align: 'center', width: '66px' },
  { key: 'pgr', label: 'PGR', align: 'center', width: '58px' },
  { key: 'requisitioner', label: 'Requistioner', align: 'center', width: '98px' },
  { key: 'porg', label: 'PORG', align: 'center', width: '64px' },
  { key: 'unit_price', label: 'Harga Satuan', align: 'right', width: '112px' },
  { key: 'wbs', label: 'WBS', align: 'left', width: '205px' },
  { key: 'total', label: 'Total', align: 'right', width: '118px' }
];

export function getSapPrCellText(row, colIndex) {
  if (!row) return '';
  const col = SAP_PR_COLUMNS[colIndex];
  if (!col) return '';
  switch (col.key) {
    case 'item_line':
      return row.item_line !== undefined && row.item_line !== null ? String(row.item_line) : '';
    case 'account_assignment':
      return String(row.account_assignment || 'P');
    case 'item_category':
      return String(row.item_category || '');
    case 'material_sap_id':
      return String(row.material_sap_id || '');
    case 'short_text':
      return String(row.short_text || '');
    case 'qty':
      return row.qty !== undefined && row.qty !== null ? String(row.qty) : '';
    case 'unit':
      return String(row.unit || '');
    case 'delivery_date':
      return String(row.delivery_date || '');
    case 'material_group':
      return String(row.material_group || '');
    case 'plant':
      return String(row.plant || '');
    case 'pgr':
      return String(row.pgr || '');
    case 'requisitioner':
      return String(row.requisitioner || '');
    case 'porg':
      return String(row.porg || 'TA01');
    case 'unit_price':
      // SAP expects raw integer amounts without thousand separators in Harga Satuan.
      return String(Math.round(Number(row.unit_price) || 0));
    case 'wbs':
      return String(row.wbs || '');
    case 'total':
      return formatNumber(Math.round(Number(row.total) || 0));
    default:
      return '';
  }
}

export function serializeSapPrRangeTsv(rows, bounds) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return '';
  const maxRow = list.length - 1;
  const maxCol = SAP_PR_COLUMNS.length - 1;
  const rMin = Math.max(0, Math.min(maxRow, Number(bounds?.rMin ?? 0)));
  const rMax = Math.max(rMin, Math.min(maxRow, Number(bounds?.rMax ?? maxRow)));
  const cMin = Math.max(0, Math.min(maxCol, Number(bounds?.cMin ?? 0)));
  const cMax = Math.max(cMin, Math.min(maxCol, Number(bounds?.cMax ?? maxCol)));

  const lines = [];
  for (let r = rMin; r <= rMax; r += 1) {
    const cells = [];
    for (let c = cMin; c <= cMax; c += 1) {
      cells.push(getSapPrCellText(list[r], c));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

export async function copyTextWithFallback(text) {
  if (typeof text !== 'string') return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand when clipboard API is blocked on file:// previews.
    }
  }
  if (typeof document === 'undefined' || !document.body) return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = Boolean(document.execCommand?.('copy'));
  } catch {
    ok = false;
  } finally {
    ta.remove();
  }
  return ok;
}

export function renderSapPrTableHtml(rows, { tableId = 'pen-sap-pr-table' } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const headHtml = SAP_PR_COLUMNS.map(
    (col) =>
      `<th scope="col" role="columnheader" class="align-${col.align}" style="min-width:${col.width};">${escapeHtml(col.label)}</th>`
  ).join('');

  const bodyHtml = list
    .map((row, rIdx) => {
      const cellsHtml = SAP_PR_COLUMNS.map((col, cIdx) => {
        const text = getSapPrCellText(row, cIdx);
        const tabIdx = rIdx === 0 && cIdx === 0 ? '0' : '-1';
        const isNum = col.align === 'right' || col.key === 'item_line' || col.key === 'qty' || col.key === 'delivery_date' || col.key === 'plant' || col.key === 'wbs';
        const numCls = isNum ? ' tabular-nums' : '';
        return `<td role="gridcell" class="align-${col.align}${numCls}" data-row="${rIdx}" data-col="${cIdx}" tabindex="${tabIdx}" aria-selected="false">${escapeHtml(text)}</td>`;
      }).join('');
      return `<tr role="row">${cellsHtml}</tr>`;
    })
    .join('');

  return `
    <table id="${escapeHtml(tableId)}" class="sap-pr-grid" role="grid" aria-multiselectable="true" aria-label="Tabel Line PR SAP siap salin">
      <thead>
        <tr role="row">${headHtml}</tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>
  `;
}

export function bindSapPrGrid({ tableEl, rows, statusEl, onCopyFeedback } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const rowCount = list.length;
  const colCount = SAP_PR_COLUMNS.length;
  if (!tableEl || !rowCount) {
    return {
      copySelection: async () => false,
      copyAll: async () => false,
      selectAll: () => {},
      focusActiveCell: () => {},
      getSelectionBounds: () => null,
      destroy: () => {}
    };
  }

  let anchor = { r: 0, c: 0 };
  let focus = { r: 0, c: 0 };
  let dragging = false;
  let flashTimer = null;

  const cellMatrix = Array.from({ length: rowCount }, () => new Array(colCount));
  tableEl.querySelectorAll('tbody td[data-row][data-col]').forEach((td) => {
    const r = Number(td.dataset.row);
    const c = Number(td.dataset.col);
    if (r >= 0 && r < rowCount && c >= 0 && c < colCount) {
      cellMatrix[r][c] = td;
    }
  });

  const clamp = (val, max) => Math.max(0, Math.min(max, val));

  const getSelectionBounds = () => ({
    rMin: Math.min(anchor.r, focus.r),
    rMax: Math.max(anchor.r, focus.r),
    cMin: Math.min(anchor.c, focus.c),
    cMax: Math.max(anchor.c, focus.c)
  });

  const updateStatus = () => {
    if (!statusEl) return;
    const { rMin, rMax, cMin, cMax } = getSelectionBounds();
    const rSpan = rMax - rMin + 1;
    const cSpan = cMax - cMin + 1;
    if (rSpan === 1 && cSpan === 1) {
      const lineNum = list[focus.r]?.item_line ?? (focus.r + 1) * 10;
      const colLabel = SAP_PR_COLUMNS[focus.c]?.label || '';
      statusEl.textContent = `Sel aktif: Baris ${lineNum}, ${colLabel}`;
    } else {
      const totalCells = rSpan * cSpan;
      statusEl.textContent = `Blok dipilih: ${rSpan} baris x ${cSpan} kolom (${totalCells} sel) | Tekan Ctrl+C untuk salin`;
    }
  };

  const syncGridVisuals = () => {
    const { rMin, rMax, cMin, cMax } = getSelectionBounds();
    for (let r = 0; r < rowCount; r += 1) {
      for (let c = 0; c < colCount; c += 1) {
        const td = cellMatrix[r][c];
        if (!td) continue;
        const isActive = r === focus.r && c === focus.c;
        const inSel = r >= rMin && r <= rMax && c >= cMin && c <= cMax;
        td.tabIndex = isActive ? 0 : -1;
        td.classList.toggle('is-active-cell', isActive);
        td.classList.toggle('is-selected', inSel);
        td.setAttribute('aria-selected', inSel ? 'true' : 'false');
        td.classList.toggle('is-sel-top', inSel && r === rMin);
        td.classList.toggle('is-sel-bottom', inSel && r === rMax);
        td.classList.toggle('is-sel-left', inSel && c === cMin);
        td.classList.toggle('is-sel-right', inSel && c === cMax);
      }
    }
    updateStatus();
  };

  const flashCells = (bounds) => {
    if (flashTimer) clearTimeout(flashTimer);
    tableEl.querySelectorAll('td.is-copied').forEach((td) => td.classList.remove('is-copied'));
    for (let r = bounds.rMin; r <= bounds.rMax; r += 1) {
      for (let c = bounds.cMin; c <= bounds.cMax; c += 1) {
        cellMatrix[r][c]?.classList.add('is-copied');
      }
    }
    flashTimer = setTimeout(() => {
      tableEl.querySelectorAll('td.is-copied').forEach((td) => td.classList.remove('is-copied'));
      flashTimer = null;
    }, 240);
  };

  const focusActiveCell = ({ scroll = true } = {}) => {
    const td = cellMatrix[focus.r]?.[focus.c];
    if (!td) return;
    td.focus({ preventScroll: true });
    if (scroll) {
      td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const copyBounds = async (bounds, label) => {
    const tsv = serializeSapPrRangeTsv(list, bounds);
    if (!tsv) return false;
    const ok = await copyTextWithFallback(tsv);
    const rSpan = bounds.rMax - bounds.rMin + 1;
    const cSpan = bounds.cMax - bounds.cMin + 1;
    if (ok) {
      flashCells(bounds);
      onCopyFeedback?.(
        true,
        `${label}: ${rSpan} baris x ${cSpan} kolom berhasil disalin ke clipboard (siap paste ke SAP).`
      );
    } else {
      onCopyFeedback?.(
        false,
        'Gagal menyalin otomatis. Gunakan Ctrl+C pada tabel yang sudah diblok.'
      );
    }
    return ok;
  };

  const copySelection = () => copyBounds(getSelectionBounds(), 'Blok disalin');

  const selectAll = ({ focusCell = true } = {}) => {
    anchor = { r: 0, c: 0 };
    focus = { r: rowCount - 1, c: colCount - 1 };
    syncGridVisuals();
    if (focusCell) focusActiveCell({ scroll: false });
  };

  const copyAll = () => {
    selectAll({ focusCell: false });
    return copyBounds({ rMin: 0, rMax: rowCount - 1, cMin: 0, cMax: colCount - 1 }, 'Semua baris disalin');
  };

  const onKeyDown = (e) => {
    const target = e.target;
    if (!target || !target.matches?.('td[data-row][data-col]')) return;
    const key = e.key;
    const mod = e.ctrlKey || e.metaKey;

    if (mod && key.toLowerCase() === 'a') {
      e.preventDefault();
      selectAll({ focusCell: false });
      return;
    }

    if (mod && key.toLowerCase() === 'c') {
      e.preventDefault();
      copySelection();
      return;
    }

    if (key === 'Escape') {
      const b = getSelectionBounds();
      if (b.rMin !== b.rMax || b.cMin !== b.cMax) {
        e.preventDefault();
        anchor = { ...focus };
        syncGridVisuals();
      }
      return;
    }

    let nr = focus.r;
    let nc = focus.c;
    if (key === 'ArrowUp') nr = clamp(focus.r - 1, rowCount - 1);
    else if (key === 'ArrowDown') nr = clamp(focus.r + 1, rowCount - 1);
    else if (key === 'ArrowLeft') nc = clamp(focus.c - 1, colCount - 1);
    else if (key === 'ArrowRight') nc = clamp(focus.c + 1, colCount - 1);
    else if (key === 'Home') {
      nc = 0;
      if (mod) nr = 0;
    } else if (key === 'End') {
      nc = colCount - 1;
      if (mod) nr = rowCount - 1;
    } else {
      return;
    }

    // Leave unmodified boundary arrow presses unprevented so native scrolling works.
    if (!e.shiftKey && nr === focus.r && nc === focus.c) {
      return;
    }

    e.preventDefault();
    focus = { r: nr, c: nc };
    if (!e.shiftKey) {
      anchor = { r: nr, c: nc };
    }
    syncGridVisuals();
    focusActiveCell({ scroll: true });
  };

  const onNativeCopy = (e) => {
    const active = document.activeElement;
    if (!active || !tableEl.contains(active)) return;
    const bounds = getSelectionBounds();
    const tsv = serializeSapPrRangeTsv(list, bounds);
    if (!tsv || !e.clipboardData) return;
    e.clipboardData.setData('text/plain', tsv);
    e.preventDefault();
    flashCells(bounds);
    const rSpan = bounds.rMax - bounds.rMin + 1;
    const cSpan = bounds.cMax - bounds.cMin + 1;
    onCopyFeedback?.(
      true,
      `Blok disalin: ${rSpan} baris x ${cSpan} kolom berhasil disalin ke clipboard (siap paste ke SAP).`
    );
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    const td = e.target?.closest?.('td[data-row][data-col]');
    if (!td || !tableEl.contains(td)) return;
    e.preventDefault();
    const r = Number(td.dataset.row);
    const c = Number(td.dataset.col);
    focus = { r, c };
    if (!e.shiftKey) {
      anchor = { r, c };
    }
    dragging = true;
    syncGridVisuals();
    td.focus({ preventScroll: true });
  };

  const onPointerOver = (e) => {
    if (!dragging) return;
    const td = e.target?.closest?.('td[data-row][data-col]');
    if (!td || !tableEl.contains(td)) return;
    const r = Number(td.dataset.row);
    const c = Number(td.dataset.col);
    if (r === focus.r && c === focus.c) return;
    focus = { r, c };
    syncGridVisuals();
  };

  const onPointerEnd = () => {
    dragging = false;
  };

  tableEl.addEventListener('keydown', onKeyDown);
  tableEl.addEventListener('copy', onNativeCopy);
  tableEl.addEventListener('pointerdown', onPointerDown);
  tableEl.addEventListener('pointerover', onPointerOver);
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);

  syncGridVisuals();

  return {
    copySelection,
    copyAll,
    selectAll,
    focusActiveCell,
    getSelectionBounds,
    destroy: () => {
      if (flashTimer) clearTimeout(flashTimer);
      tableEl.removeEventListener('keydown', onKeyDown);
      tableEl.removeEventListener('copy', onNativeCopy);
      tableEl.removeEventListener('pointerdown', onPointerDown);
      tableEl.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    }
  };
}
