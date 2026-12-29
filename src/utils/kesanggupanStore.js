import {
  addDaysIso,
  buildKhsDesignatorIndex,
  calculatePenetapanTotals,
  findKhsSheet,
  formatDateSlash,
  resolveRecordPaket,
  JAMINAN_RATE,
  JAMINAN_THRESHOLD,
  PPN_RATE
} from './penetapanStore.js';
import {
  compareOspFoIds,
  compareOspFoWorkflowRows,
  formatOspFoId,
  isStageRowSuppressed,
  normalizePenetapanId
} from './ospFoIds.js';
import { formatLopDisplayName } from './ospFoValidation.js';

const STORAGE_KEY = 'procurement-ospfo-kesanggupan-v1';

export const KESANGGUPAN_STATUSES = [
  'Create Kesanggupan',
  'Draft Kesanggupan',
  'Done',
  'Cancel'
];

export const KESANGGUPAN_WINDOW_DAYS = 3;
export const KESANGGUPAN_MAX_OFFSET_DAYS = KESANGGUPAN_WINDOW_DAYS - 1;

let memoryKesanggupan = null;

export function getKesanggupanDateBounds(tanggalPenetapanIso) {
  const raw = String(tanggalPenetapanIso || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return { minDate: '', maxDate: '' };
  }
  const minDate = raw;
  const maxDate = addDaysIso(raw, KESANGGUPAN_MAX_OFFSET_DAYS);
  return { minDate, maxDate };
}

export function validateKesanggupanDate(tanggalKesanggupanIso, tanggalPenetapanIso) {
  const val = String(tanggalKesanggupanIso || '').trim();
  const { minDate, maxDate } = getKesanggupanDateBounds(tanggalPenetapanIso);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return {
      valid: false,
      minDate,
      maxDate,
      message: 'Tanggal kesanggupan wajib diisi dengan format yang valid.'
    };
  }

  if (minDate && val < minDate) {
    return {
      valid: false,
      minDate,
      maxDate,
      message: `Tanggal kesanggupan tidak boleh sebelum tanggal penetapan (${formatDateSlash(minDate)}).`
    };
  }

  if (maxDate && val > maxDate) {
    return {
      valid: false,
      minDate,
      maxDate,
      message: `Tanggal kesanggupan maksimal ${KESANGGUPAN_WINDOW_DAYS} hari sejak tanggal penetapan (${formatDateSlash(maxDate)}).`
    };
  }

  return { valid: true, minDate, maxDate, message: '' };
}

function normalizeKesanggupanRecord(item) {
  const penetapanId = normalizePenetapanId(item.penetapanId ?? item.id);
  const id = formatOspFoId('kesanggupan', penetapanId);
  const snapshot = item.penetapanSnapshot
    ? { ...item.penetapanSnapshot, id: normalizePenetapanId(item.penetapanSnapshot.id || penetapanId) }
    : undefined;
  const changed =
    String(item.penetapanId) !== penetapanId ||
    String(item.id) !== id ||
    Boolean(snapshot && String(item.penetapanSnapshot.id) !== snapshot.id);
  const normalized = {
    ...item,
    id,
    penetapanId,
    ...(snapshot ? { penetapanSnapshot: snapshot } : {})
  };
  return { normalized, changed };
}

export function loadKesanggupanList() {
  if (memoryKesanggupan !== null) {
    return memoryKesanggupan.map((item) => ({ ...item }));
  }

  let parsed = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const candidate = JSON.parse(raw);
      if (Array.isArray(candidate)) {
        parsed = candidate;
      }
    }
  } catch {
    // Fall back to empty list when localStorage is unavailable.
  }

  let migrated = false;
  const list = Array.isArray(parsed)
    ? parsed
        .filter((item) => item && item.penetapanId !== undefined && item.penetapanId !== null)
        .map((item) => {
          const { normalized, changed } = normalizeKesanggupanRecord(item);
          if (changed) migrated = true;
          return normalized;
        })
    : [];
  memoryKesanggupan = list.map((item) => ({ ...item }));
  if (migrated) {
    saveKesanggupanList(memoryKesanggupan);
  }
  return memoryKesanggupan.map((item) => ({ ...item }));
}

export function saveKesanggupanList(list) {
  memoryKesanggupan = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryKesanggupan));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function upsertKesanggupan(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const key = normalizePenetapanId(record.penetapanId ?? record.id);
  const ksgId = formatOspFoId('kesanggupan', key);
  const nextRecord = { ...record, id: ksgId, penetapanId: key };
  const idx = current.findIndex((item) => normalizePenetapanId(item.penetapanId) === key);
  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }
  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = saveKesanggupanList(current);
  return { list: current, persisted };
}

export function cancelKesanggupanById(list, penetapanId) {
  const current = Array.isArray(list) ? [...list] : [];
  const key = normalizePenetapanId(penetapanId);
  const idx = current.findIndex((item) => normalizePenetapanId(item.penetapanId) === key);
  if (idx === -1) {
    return { list: current, record: null, persisted: true };
  }
  const now = new Date().toISOString();
  const updated = {
    ...current[idx],
    id: formatOspFoId('kesanggupan', key),
    penetapanId: key,
    status: 'Cancel',
    cancelledAt: now,
    updatedAt: now
  };
  current[idx] = updated;
  const { persisted } = saveKesanggupanList(current);
  return { list: current, record: updated, persisted };
}

export function computeLopSummaries(penetapan, khsData) {
  if (!penetapan) {
    return {
      paket: 'Paket-9',
      sheetLabel: '-',
      lokasis: [],
      total: 0,
      ppn: 0,
      grandTotal: 0,
      nilaiJaminan: 0,
      requiresJaminan: false
    };
  }

  const sheet = findKhsSheet(khsData, penetapan.khsId);
  const paket = resolveRecordPaket(penetapan, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const calc = calculatePenetapanTotals(penetapan.lokasi || [], khsIndex, paket);

  const lokasis = calc.lops.map((lop, idx) => {
    let material = 0;
    let jasa = 0;
    for (const row of lop.rows) {
      if (row.effectiveMaterial !== null && row.qty > 0) {
        material += Math.round(row.effectiveMaterial * row.qty);
      }
      if (row.effectiveJasa !== null && row.qty > 0) {
        jasa += Math.round(row.effectiveJasa * row.qty);
      }
    }
    return {
      no: idx + 1,
      wbs: lop.wbs,
      pid: lop.pid,
      siteId: lop.siteId || '',
      namaLop: formatLopDisplayName(lop.namaLop, lop.siteId),
      material,
      jasa,
      total: lop.subtotal,
      rowCount: lop.rows.length
    };
  });

  const hasLiveCalc = lokasis.length > 0 && calc.total > 0;
  const total = hasLiveCalc ? calc.total : Number(penetapan.nilaiTotal) || calc.total;
  const ppn = hasLiveCalc ? calc.ppn : Number(penetapan.ppn) || Math.round(total * PPN_RATE);
  const grandTotal = hasLiveCalc ? calc.grandTotal : Number(penetapan.grandTotal) || total + ppn;
  const requiresJaminan = total > JAMINAN_THRESHOLD;
  const nilaiJaminan = requiresJaminan
    ? hasLiveCalc
      ? calc.nilaiJaminan
      : Number(penetapan.nilaiJaminan) || Math.round(grandTotal * JAMINAN_RATE)
    : 0;

  return {
    paket,
    sheetLabel: sheet?.label || penetapan.khsId || '-',
    lokasis,
    total,
    ppn,
    grandTotal,
    nilaiJaminan,
    requiresJaminan
  };
}

function mergePenetapanIntoRow(penetapan, saved = null) {
  const penetapanId = normalizePenetapanId(penetapan.id);
  const id = formatOspFoId('kesanggupan', penetapanId);
  const base = {
    id,
    penetapanId,
    mitra: penetapan.mitra || '-',
    namaPekerjaan: penetapan.namaPekerjaan || '-',
    nomorSurat: penetapan.nomorSurat || '-',
    tanggalMulai: penetapan.tanggalMulai || '',
    tanggalAkhir: penetapan.tanggalAkhir || '',
    jangkaWaktu: penetapan.jangkaWaktu || 0,
    branch: penetapan.branch || '-',
    paket: penetapan.paket || 'Paket-9',
    khsId: penetapan.khsId || '',
    skema: penetapan.skema || '',
    nilaiTotal: Number(penetapan.nilaiTotal) || 0,
    ppn: Number(penetapan.ppn) || 0,
    grandTotal: Number(penetapan.grandTotal) || 0,
    nilaiJaminan: Number(penetapan.nilaiJaminan) || 0,
    lokasi: Array.isArray(penetapan.lokasi) ? penetapan.lokasi : [],
    penetapanStatus: penetapan.status || 'Done'
  };

  if (!saved) {
    return {
      ...base,
      nomorKesanggupan: '',
      tanggalKesanggupan: '',
      status: 'Create Kesanggupan',
      createdAt: null,
      updatedAt: null,
      cancelledAt: null,
      hasSavedRecord: false
    };
  }

  return {
    ...base,
    nomorKesanggupan: saved.nomorKesanggupan || '',
    tanggalKesanggupan: saved.tanggalKesanggupan || '',
    status: KESANGGUPAN_STATUSES.includes(saved.status) ? saved.status : 'Draft Kesanggupan',
    createdAt: saved.createdAt || null,
    updatedAt: saved.updatedAt || null,
    cancelledAt: saved.cancelledAt || null,
    hasSavedRecord: true
  };
}

export function buildKesanggupanRows(penetapanList, kesanggupanList) {
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const ksgList = Array.isArray(kesanggupanList) ? kesanggupanList : [];
  const penMap = new Map(penList.map((p) => [normalizePenetapanId(p.id), p]));
  const ksgMap = new Map(ksgList.map((k) => [normalizePenetapanId(k.penetapanId), k]));
  const seenIds = new Set();
  const rows = [];

  for (const pen of penList) {
    if (pen.status !== 'Done') continue;
    const id = normalizePenetapanId(pen.id);
    if (!ksgMap.has(id) && isStageRowSuppressed('kesanggupan', id)) continue;
    seenIds.add(id);
    rows.push(mergePenetapanIntoRow(pen, ksgMap.get(id) || null));
  }

  for (const saved of ksgList) {
    const id = normalizePenetapanId(saved.penetapanId);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const livePen = penMap.get(id) || null;
    if (livePen) {
      rows.push(mergePenetapanIntoRow(livePen, saved));
    } else if (saved.penetapanSnapshot) {
      rows.push(mergePenetapanIntoRow(saved.penetapanSnapshot, saved));
    }
  }

  rows.sort(compareOspFoWorkflowRows);
  return rows;
}
