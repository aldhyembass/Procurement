export const OSP_FO_ID_PREFIXES = Object.freeze({
  pelimpahan: 'PLM',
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

export function normalizePelimpahanId(rawId) {
  const str = String(rawId ?? '').trim();
  if (!str) return '';
  const seq = extractOspFoSeq(str);
  if (seq !== null) {
    return `${OSP_FO_ID_PREFIXES.pelimpahan}${String(seq).padStart(4, '0')}`;
  }
  return str;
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

export function normalizeUtAbdId(rawId) {
  const str = String(rawId ?? '').trim();
  if (!str) return '';
  const seq = extractOspFoSeq(str);
  if (seq !== null) {
    return `${OSP_FO_ID_PREFIXES.ujiTerima}${String(seq).padStart(4, '0')}`;
  }
  return str.toUpperCase();
}

export function normalizeAktualId(rawId) {
  const str = String(rawId ?? '').trim();
  if (!str) return '';
  const seq = extractOspFoSeq(str);
  if (seq !== null) {
    return `${OSP_FO_ID_PREFIXES.aktual}${String(seq).padStart(4, '0')}`;
  }
  return str.toUpperCase();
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

export function isCreateActionStatus(status) {
  return /^create\b/i.test(String(status ?? '').trim());
}

export function isDraftActionStatus(status) {
  return /^draft\b/i.test(String(status ?? '').trim());
}

export function getWorkflowStatusPriority(status) {
  if (isCreateActionStatus(status)) return 0;
  if (isDraftActionStatus(status)) return 1;
  return 2;
}

export function compareOspFoWorkflowRows(a, b) {
  const aPriority = getWorkflowStatusPriority(a?.status);
  const bPriority = getWorkflowStatusPriority(b?.status);
  if (aPriority !== bPriority) {
    return aPriority - bPriority;
  }
  return compareOspFoIds(a?.id, b?.id);
}

const SUPPRESSION_STORAGE_KEY = 'procurement-ospfo-delete-suppression-v1';
let memorySuppressions = null;

function emptySuppressions() {
  return {
    penetapan: [],
    kesanggupan: [],
    pesanan: [],
    'ut-abd': [],
    aktual: []
  };
}

export function normalizeOspFoStageKey(rawStage) {
  const key = String(rawStage || '')
    .trim()
    .toLowerCase()
    .replace(/\s*&\s*/g, '-')
    .replace(/[\s_]+/g, '-');
  if (key === 'pelimpahan' || key === 'pelimpahan-mitra') return 'pelimpahan';
  if (key === 'penetapan') return 'penetapan';
  if (key === 'kesanggupan') return 'kesanggupan';
  if (key === 'pesanan') return 'pesanan';
  if (key === 'ut-abd' || key === 'ujiterima' || key === 'uji-terima') return 'ut-abd';
  if (key === 'aktual' || key === 'rekon' || key === 'rekonsiliasi') return 'aktual';
  return 'pelimpahan';
}

export function normalizeSuppressionId(stageKey, rawId) {
  if (!rawId) return '';
  if (stageKey === 'penetapan') return normalizePelimpahanId(rawId);
  if (stageKey === 'aktual') return normalizeUtAbdId(rawId);
  if (stageKey === 'ut-abd') {
    const batchMatch = String(rawId).trim().match(/^(.+)::B(\d+)$/i);
    if (batchMatch) {
      const normPen = normalizePenetapanId(batchMatch[1]);
      return normPen ? `${normPen}::B${Number.parseInt(batchMatch[2], 10)}` : '';
    }
    return normalizePenetapanId(rawId);
  }
  return normalizePenetapanId(rawId);
}

export function loadDeleteSuppressions() {
  if (memorySuppressions) {
    return {
      penetapan: [...memorySuppressions.penetapan],
      kesanggupan: [...memorySuppressions.kesanggupan],
      pesanan: [...memorySuppressions.pesanan],
      'ut-abd': [...memorySuppressions['ut-abd']],
      aktual: [...memorySuppressions.aktual]
    };
  }
  const base = emptySuppressions();
  try {
    const raw = localStorage.getItem(SUPPRESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const key of Object.keys(base)) {
          if (Array.isArray(parsed[key])) {
            base[key] = [
              ...new Set(
                parsed[key]
                  .map((id) => normalizeSuppressionId(key, id))
                  .filter(Boolean)
              )
            ];
          }
        }
      }
    }
  } catch {
    // Keep empty map when localStorage is unavailable.
  }
  memorySuppressions = base;
  return {
    penetapan: [...base.penetapan],
    kesanggupan: [...base.kesanggupan],
    pesanan: [...base.pesanan],
    'ut-abd': [...base['ut-abd']],
    aktual: [...base.aktual]
  };
}

export function saveDeleteSuppressions(next) {
  memorySuppressions = {
    penetapan: [...new Set((next?.penetapan || []).map((id) => normalizeSuppressionId('penetapan', id)).filter(Boolean))],
    kesanggupan: [...new Set((next?.kesanggupan || []).map((id) => normalizeSuppressionId('kesanggupan', id)).filter(Boolean))],
    pesanan: [...new Set((next?.pesanan || []).map((id) => normalizeSuppressionId('pesanan', id)).filter(Boolean))],
    'ut-abd': [...new Set((next?.['ut-abd'] || []).map((id) => normalizeSuppressionId('ut-abd', id)).filter(Boolean))],
    aktual: [...new Set((next?.aktual || []).map((id) => normalizeSuppressionId('aktual', id)).filter(Boolean))]
  };
  try {
    localStorage.setItem(SUPPRESSION_STORAGE_KEY, JSON.stringify(memorySuppressions));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function isStageRowSuppressed(stage, id) {
  const stageKey = normalizeOspFoStageKey(stage);
  if (stageKey === 'pelimpahan') return false;
  const normId = normalizeSuppressionId(stageKey, id);
  if (!normId) return false;
  return loadDeleteSuppressions()[stageKey].includes(normId);
}

export function clearStageSuppression(stage, id) {
  const stageKey = normalizeOspFoStageKey(stage);
  if (stageKey === 'pelimpahan') return { persisted: true };
  const normId = normalizeSuppressionId(stageKey, id);
  if (!normId) return { persisted: true };
  const map = loadDeleteSuppressions();
  if (!map[stageKey].includes(normId)) return { persisted: true };
  map[stageKey] = map[stageKey].filter((item) => item !== normId);
  return saveDeleteSuppressions(map);
}

export function resetDeleteSuppressions() {
  return saveDeleteSuppressions(emptySuppressions());
}

