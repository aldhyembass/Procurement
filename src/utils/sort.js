import { collator } from './format.js';

export function bindSortableTable(table, statusEl, onSortMeta) {
  if (!table || !table.tHead || !table.tBodies.length) return;
  const tbody = table.tBodies[0];

  const sortBy = (button) => {
    const th = button.closest('th');
    if (!th) return;
    const current = th.getAttribute('aria-sort');
    const direction = current === 'ascending' ? 'descending' : 'ascending';

    for (const header of table.tHead.rows[0].cells) {
      header.removeAttribute('aria-sort');
    }
    th.setAttribute('aria-sort', direction);

    const colIndex = th.cellIndex;
    const type = th.dataset.type || 'text';
    const factor = direction === 'ascending' ? 1 : -1;
    const rows = [...tbody.rows];

    const getVal = (row) => {
      const cell = row.cells[colIndex];
      if (!cell) return '';
      return cell.dataset.value ?? cell.textContent.trim();
    };

    const cached = rows.map((row) => ({ row, val: getVal(row) }));
    cached.sort((a, b) => {
      if (type === 'number') {
        const na = a.val === '' ? -Infinity : Number(a.val);
        const nb = b.val === '' ? -Infinity : Number(b.val);
        return factor * ((Number.isFinite(na) ? na : -Infinity) - (Number.isFinite(nb) ? nb : -Infinity));
      }
      return factor * collator.compare(a.val, b.val);
    });

    const move = typeof tbody.moveBefore === 'function'
      ? (el) => tbody.moveBefore(el, null)
      : (el) => tbody.appendChild(el);

    for (const entry of cached) {
      move(entry.row);
    }

    if (typeof onSortMeta === 'function') {
      onSortMeta({ key: th.dataset.sortKey || '', direction });
    }
    if (statusEl) {
      const dirText = direction === 'ascending' ? 'naik' : 'turun';
      statusEl.textContent = `Diurutkan berdasarkan ${button.textContent.trim()}, urutan ${dirText}, ${cached.length} baris.`;
    }
  };

  table.addEventListener('command', (event) => {
    if (event.command === '--sort' && event.source) {
      sortBy(event.source);
    }
  });

  // Fallback for browsers without Invoker Commands API.
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const button of table.tHead.querySelectorAll('button[command="--sort"]')) {
      button.addEventListener('click', () => sortBy(button));
    }
  }
}

export function sortHeaderCell({ id, label, key, type = 'text', alignRight = false }) {
  const alignClass = alignRight ? 'align-right' : '';
  return `
    <th scope="col" class="${alignClass}" data-type="${type}" data-sort-key="${key}">
      <button type="button" class="sort-btn ${alignClass}" commandfor="${id}" command="--sort" aria-description="Sortable">
        <span>${label}</span>
        <span class="sort-icon" aria-hidden="true"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5V2.5"/><path d="M3.2 5.3L6 2.5L8.8 5.3"/></svg></span>
      </button>
    </th>
  `;
}
