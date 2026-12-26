export const OSP_FO_ID_PREFIXES = Object.freeze({
  penetapan: 'PT',
  kesanggupan: 'KSG',
  pesanan: 'SP',
  // Reserved prefixes for upcoming OSP-FO stages.
  ujiTerima: 'UT',
  aktual: 'AK',
  material: 'MAT',
  qcMaterial: 'QC',
  npk: 'NPK',
  bast: 'BAST'
});

const KNOWN_PREFIXES = Object.values(OSP_FO_ID_PREFIXES).sort((a, b) => b.length - a.length);

export function extractOspFoSeq(rawId) {
  const str = String(rawId ?? '').trim().toUpperCase();
  if (!str) return null;

  let body = str;
  for (const prefix of KNOWN_PREFIXES) {
    if (body.startsWith(prefix)) {
      const rest = body.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        const num = Number.parseInt(rest, 10);
        return num > 0 ? num : null;
      }
    }
  }

  if (/^\d+$/.test(body)) {
    const num = Number.parseInt(body, 10);
    return num > 0 ? num : null;
  }

  const tail = body.match(/(\d+)$/);
  if (tail) {
    const num = Number.parseInt(tail[1], 10);
    return num > 0 ? num : null;
  }
  return null;
}

export function formatOspFoId(stage, rawIdOrSeq) {
  const prefix = OSP_FO_ID_PREFIXES[stage] || OSP_FO_ID_PREFIXES.penetapan;
  if (typeof rawIdOrSeq === 'number' && Number.isFinite(rawIdOrSeq) && rawIdOrSeq > 0) {
    return `${prefix}${String(Math.floor(rawIdOrSeq)).padStart(4, '0')}`;
  }
  const str = String(rawIdOrSeq ?? '').trim();
  if (!str) return `${prefix}0000`;
  const seq = extractOspFoSeq(str);
  if (seq !== null) {
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }
  return str.toUpperCase();
}

export function normalizePenetapanId(rawId) {
  const str = String(rawId ?? '').trim();
  if (!str) return '';
  const seq = extractOspFoSeq(str);
  if (seq !== null) {
    return `${OSP_FO_ID_PREFIXES.penetapan}${String(seq).padStart(4, '0')}`;
  }
  return str;
}

export function nextOspFoId(stage, list, idField = 'id') {
  let maxNum = 0;
  for (const item of list || []) {
    const seq = extractOspFoSeq(item?.[idField]);
    if (seq !== null && seq > maxNum) maxNum = seq;
  }
  return formatOspFoId(stage, maxNum + 1);
}

export function compareOspFoIds(a, b) {
  const seqA = extractOspFoSeq(a);
  const seqB = extractOspFoSeq(b);
  if (seqA !== null && seqB !== null && seqA !== seqB) {
    return seqA - seqB;
  }
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true });
}
