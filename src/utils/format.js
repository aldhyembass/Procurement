export const collator = new Intl.Collator('id', {
  numeric: true,
  sensitivity: 'base'
});

const numberFormatter = new Intl.NumberFormat('id-ID');

export function formatNumber(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return '-';
  }
  return numberFormatter.format(Math.round(Number(val)));
}

export function formatRupiah(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return '-';
  }
  return `Rp. ${numberFormatter.format(Math.round(Number(val)))}`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTimestampId(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}
