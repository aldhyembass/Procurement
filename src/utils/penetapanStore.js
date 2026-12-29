import {
  compareOspFoIds,
  compareOspFoWorkflowRows,
  isStageRowSuppressed,
  nextOspFoId,
  normalizePelimpahanId,
  normalizePenetapanId
} from './ospFoIds.js';

const STORAGE_KEY = 'procurement-ospfo-penetapan-v1';

export const PPN_RATE = 0.11;
export const JAMINAN_THRESHOLD = 200_000_000;
export const JAMINAN_RATE = 0.05;

export const BRANCH_OPTIONS = [
  { name: 'Makassar', paket: 'Paket-9', region: 'Sulawesi Selatan' },
  { name: 'Bone', paket: 'Paket-9', region: 'Sulawesi Selatan' },
  { name: 'Parepare', paket: 'Paket-9', region: 'Sulawesi Selatan' },
  { name: 'Kendari', paket: 'Paket-9', region: 'Sulawesi Tenggara' },
  { name: 'Palu', paket: 'Paket-9', region: 'Sulawesi Tengah' },
  { name: 'Manado', paket: 'Paket-8', region: 'Sulawesi Utara' },
  { name: 'Gorontalo', paket: 'Paket-8', region: 'Gorontalo' },
  { name: 'Denpasar', paket: 'Paket-10', region: 'Bali' },
  { name: 'Mataram', paket: 'Paket-10', region: 'NTB' },
  { name: 'Kupang', paket: 'Paket-10', region: 'NTT' },
  { name: 'Ambon', paket: 'Paket-11', region: 'Maluku' },
  { name: 'Ternate', paket: 'Paket-11', region: 'Maluku Utara' },
  { name: 'Jayapura', paket: 'Paket-12', region: 'Papua' },
  { name: 'Sorong', paket: 'Paket-12', region: 'Papua Barat' }
];

export const SKEMA_OPTIONS = [
  'ZP01 - MATERIAL ONLY',
  'ZP02 - JASA ONLY',
  'ZP03 - TURNKEY',
  'ZP04 - MATERIAL SEBAGIAN'
];

const LEGACY_SKEMA_MAP = {
  'ZP04 - MAT SEBAGIAN': 'ZP04 - MATERIAL SEBAGIAN',
  'ZP01 - TURNKEY': 'ZP03 - TURNKEY',
  'ZP03 - MATERIAL ONLY': 'ZP01 - MATERIAL ONLY'
};

export function normalizeSkema(value) {
  const raw = String(value || '').trim();
  if (!raw) return SKEMA_OPTIONS[0];
  if (SKEMA_OPTIONS.includes(raw)) return raw;
  const upper = raw.toUpperCase();
  if (LEGACY_SKEMA_MAP[upper]) return LEGACY_SKEMA_MAP[upper];
  const match = SKEMA_OPTIONS.find((opt) => opt.toUpperCase() === upper);
  return match || SKEMA_OPTIONS[0];
}

export const PENETAPAN_STATUSES = [
  'Create Penetapan',
  'Done',
  'Draft Penetapan',
  'Cancel'
];

const BRANCH_PAKET_MAP = new Map(
  BRANCH_OPTIONS.map((item) => [item.name.toLowerCase(), item.paket])
);

let memoryPenetapan = null;

export function getPaketForBranch(branch, availablePakets = []) {
  const key = String(branch || '').trim().toLowerCase();
  const mapped = BRANCH_PAKET_MAP.get(key) || 'Paket-9';
  if (!Array.isArray(availablePakets) || !availablePakets.length) {
    return mapped;
  }
  if (availablePakets.includes(mapped)) return mapped;
  if (availablePakets.includes('Paket-9')) return 'Paket-9';
  return availablePakets[0];
}

export function resolveRecordPaket(record, sheet = null) {
  const availablePakets = Array.isArray(sheet?.pakets) ? sheet.pakets : [];
  const explicit = String(record?.paket || '').trim();
  if (explicit && (!availablePakets.length || availablePakets.includes(explicit))) {
    return explicit;
  }
  return getPaketForBranch(record?.branch, availablePakets);
}

export function addDaysIso(startIso, days) {
  const match = String(startIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dur = Number(days);
  if (!match || !Number.isFinite(dur) || dur <= 0) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + Math.round(dur));
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDateSlash(iso) {
  const match = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function buildPidIndex(pidJson) {
  const rawRows = Array.isArray(pidJson?.rows) ? pidJson.rows : [];
  const byWbs = new Map();
  const rows = [];

  for (const entry of rawRows) {
    if (!Array.isArray(entry)) continue;
    let wbs = '';
    let pid = '-';
    let nama = '-';
    if (entry.length >= 4) {
      pid = String(entry[1] || '-').trim() || '-';
      wbs = String(entry[2] || '').trim();
      nama = String(entry[3] || '-').trim() || '-';
    } else {
      wbs = String(entry[0] || '').trim();
      pid = String(entry[1] || '-').trim() || '-';
      nama = String(entry[2] || '-').trim() || '-';
    }
    if (!wbs || wbs === '-') continue;
    const obj = { wbs, pid, nama, wbsUpper: wbs.toUpperCase(), pidUpper: pid.toUpperCase(), namaUpper: nama.toUpperCase() };
    rows.push(obj);
    if (!byWbs.has(obj.wbsUpper)) {
      byWbs.set(obj.wbsUpper, obj);
    }
  }

  return {
    meta: pidJson?.meta || { sourceFile: 'PID_SULBAGSEL.xlsx', total: rows.length },
    rows,
    byWbs
  };
}

export function lookupPidByWbs(pidIndex, wbs) {
  if (!pidIndex || !pidIndex.byWbs) return null;
  const key = String(wbs || '').trim().toUpperCase();
  if (!key) return null;
  return pidIndex.byWbs.get(key) || null;
}

export function searchPidEntries(pidIndex, query, limit = 15) {
  if (!pidIndex || !Array.isArray(pidIndex.rows)) return [];
  const q = String(query || '').trim().toUpperCase();
  if (!q) return pidIndex.rows.slice(0, limit);

  const prefixHits = [];
  const otherHits = [];
  for (const row of pidIndex.rows) {
    if (row.wbsUpper.startsWith(q)) {
      prefixHits.push(row);
      if (prefixHits.length >= limit) break;
    } else if (
      row.wbsUpper.includes(q) ||
      row.pidUpper.includes(q) ||
      row.namaUpper.includes(q)
    ) {
      if (otherHits.length < limit) {
        otherHits.push(row);
      }
    }
  }
  return prefixHits.concat(otherHits).slice(0, limit);
}

export function buildKhsDesignatorIndex(sheet) {
  const map = new Map();
  const items = Array.isArray(sheet?.items) ? sheet.items : [];
  for (const item of items) {
    const key = String(item.designator || '').trim().toUpperCase();
    if (key && !map.has(key)) {
      map.set(key, item);
    }
  }
  return map;
}

export function searchKhsDesignators(sheet, query, limit = 15) {
  const items = Array.isArray(sheet?.items) ? sheet.items : [];
  const q = String(query || '').trim().toUpperCase();
  if (!q) return items.slice(0, limit);

  const prefixHits = [];
  const otherHits = [];
  for (const item of items) {
    const des = String(item.designator || '').toUpperCase();
    const uraian = String(item.uraian || '').toUpperCase();
    if (des.startsWith(q)) {
      prefixHits.push(item);
      if (prefixHits.length >= limit) break;
    } else if (des.includes(q) || uraian.includes(q)) {
      if (otherHits.length < limit) {
        otherHits.push(item);
      }
    }
  }
  return prefixHits.concat(otherHits).slice(0, limit);
}

export function findKhsSheet(khsData, sheetId) {
  const sheets = Array.isArray(khsData?.sheets) ? khsData.sheets : [];
  if (!sheets.length) return null;
  return sheets.find((s) => s.id === sheetId) || sheets[0];
}

export function calculateBoqRow(row, khsIndex, paket) {
  const desKey = String(row?.designator || '').trim().toUpperCase();
  const khsItem = desKey && khsIndex ? khsIndex.get(desKey) || null : null;
  const pricePair = khsItem?.prices?.[paket] || { material: null, jasa: null };
  const rawMaterial = pricePair.material ?? null;
  const rawJasa = pricePair.jasa ?? null;
  const useMaterial = Boolean(row?.useMaterial);
  const effectiveMaterial = useMaterial && rawMaterial !== null ? rawMaterial : null;
  const effectiveJasa = rawJasa;
  const qtyNum = Number(row?.qty);
  const safeQty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
  const totalMaterial = effectiveMaterial !== null && safeQty > 0 ? Math.round(effectiveMaterial * safeQty) : 0;
  const totalJasa = effectiveJasa !== null && safeQty > 0 ? Math.round(effectiveJasa * safeQty) : 0;
  const total = totalMaterial + totalJasa;

  return {
    matched: Boolean(khsItem),
    designator: khsItem?.designator || String(row?.designator || '').trim(),
    uraian: khsItem?.uraian || '-',
    satuan: khsItem?.satuan || '-',
    rawMaterial,
    effectiveMaterial,
    effectiveJasa,
    qty: safeQty,
    totalMaterial,
    totalJasa,
    total
  };
}

export function calculatePenetapanTotals(lokasiList, khsIndex, paket) {
  const list = Array.isArray(lokasiList) ? lokasiList : [];
  const lops = [];
  let total = 0;

  for (const lok of list) {
    const wbs = String(lok?.wbs || '').trim();
    if (!wbs) continue;
    const rawItems = Array.isArray(lok.boq) ? lok.boq : [];
    const computedRows = rawItems.map((row) => calculateBoqRow(row, khsIndex, paket));
    const subtotal = computedRows.reduce((acc, r) => acc + r.total, 0);
    total += subtotal;
    lops.push({
      uid: lok.uid,
      wbs,
      pid: String(lok.pid || '-').trim() || '-',
      namaLop: String(lok.namaLop || '-').trim() || '-',
      siteId: String(lok.siteId || '').trim(),
      rows: computedRows,
      subtotal
    });
  }

  const ppn = Math.round(total * PPN_RATE);
  const grandTotal = total + ppn;
  const requiresJaminan = total > JAMINAN_THRESHOLD;
  const nilaiJaminan = requiresJaminan ? Math.round(grandTotal * JAMINAN_RATE) : 0;

  return {
    lops,
    total,
    ppn,
    grandTotal,
    nilaiJaminan,
    requiresJaminan
  };
}

export function recomputeRecordSummary(record, khsData) {
  const sheet = findKhsSheet(khsData, record.khsId);
  const paket = resolveRecordPaket(record, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const calc = calculatePenetapanTotals(record.lokasi, khsIndex, paket);
  const tanggalAkhir = addDaysIso(record.tanggalMulai, record.jangkaWaktu);
  return {
    ...record,
    skema: normalizeSkema(record.skema),
    paket,
    tanggalAkhir,
    nilaiTotal: calc.total,
    ppn: calc.ppn,
    grandTotal: calc.grandTotal,
    nilaiJaminan: calc.nilaiJaminan
  };
}

export function createDefaultPenetapanSeed() {
  return [
    {
      id: 'PT0001',
      mitra: 'PT. FAJAR MITRA PERSADA',
      khsId: 'KHS MEI26',
      branch: 'Kendari',
      paket: 'Paket-9',
      skema: 'ZP04 - MATERIAL SEBAGIAN',
      namaPekerjaan:
        'PENGADAAN DAN PEMASANGAN PEKERJAAN OSP FO JPP MD 2 LOP ATHIRA 2 & DIAMOND ALFA 2 WITEL SULTRA',
      nomorSurat: '9322/LG/TA.0207/11-2025',
      tanggalMulai: '2025-11-22',
      jangkaWaktu: 60,
      tanggalAkhir: '2026-01-21',
      status: 'Done',
      createdAt: '2025-11-22T08:00:00Z',
      updatedAt: '2025-11-22T08:00:00Z',
      cancelledAt: null,
      lokasi: [
        {
          uid: 'lok-seed-1',
          wbs: '26KT10R755-0038',
          pid: 'EKM-180/2026',
          namaLop: 'R5KDI MYREP FWA EMR-15499 TO EMR-33817',
          boq: [
            { uid: 'boq-seed-1a', designator: 'AC-OF-SM-12D', qty: 500, useMaterial: true },
            { uid: 'boq-seed-1b', designator: 'BC-TR-0.4', qty: 15, useMaterial: false }
          ]
        },
        {
          uid: 'lok-seed-2',
          wbs: '26KT07R755-0051',
          pid: 'TIF-19904/2026',
          namaLop: 'R5KDI NODE-B 2026 KKA017',
          boq: [
            { uid: 'boq-seed-2a', designator: 'AC-OF-SM-12D', qty: 250, useMaterial: true },
            { uid: 'boq-seed-2b', designator: 'ODC-C-144', qty: 2, useMaterial: false }
          ]
        }
      ]
    },
    {
      id: 'PT0002',
      mitra: 'PT. TRIPOLA PANATA',
      khsId: 'KHS MEI26',
      branch: 'Makassar',
      paket: 'Paket-9',
      skema: 'ZP04 - MATERIAL SEBAGIAN',
      namaPekerjaan:
        'PENGADAAN DAN PEMASANGAN PEKERJAAN OSP FO JPP MD 7 LOP NOVEMBER 2025 BRANCH MAKASSAR',
      nomorSurat: '9341/LG/TA.0207/11-2025',
      tanggalMulai: '2025-11-24',
      jangkaWaktu: 45,
      tanggalAkhir: '2026-01-08',
      status: 'Draft Penetapan',
      createdAt: '2025-11-24T09:30:00Z',
      updatedAt: '2025-11-24T09:30:00Z',
      cancelledAt: null,
      lokasi: [
        {
          uid: 'lok-seed-3',
          wbs: '26KT03R701-0067',
          pid: 'TIF-19013/2026',
          namaLop: 'MKS WTP 13324284 Perumahan Yushyka land',
          boq: [
            { uid: 'boq-seed-3a', designator: 'AC-OF-SM-12D', qty: 300, useMaterial: true }
          ]
        }
      ]
    }
  ];
}

export function loadPenetapanList(khsData = null) {
  if (memoryPenetapan !== null) {
    return memoryPenetapan.map((item) => {
      const normalizedItem = {
        ...item,
        id: normalizePenetapanId(item.id),
        skema: normalizeSkema(item.skema)
      };
      return khsData ? recomputeRecordSummary(normalizedItem, khsData) : normalizedItem;
    });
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
    // Fall back to seed records when localStorage is unavailable.
  }

  const list = parsed || createDefaultPenetapanSeed();
  let migrated = false;
  const normalized = list.map((item) => {
    const canonicalId = normalizePenetapanId(item.id);
    const canonicalSkema = normalizeSkema(item.skema);
    if (String(item.id) !== canonicalId || item.skema !== canonicalSkema) {
      migrated = true;
    }
    const normalizedItem = { ...item, id: canonicalId, skema: canonicalSkema };
    return khsData ? recomputeRecordSummary(normalizedItem, khsData) : normalizedItem;
  });
  memoryPenetapan = normalized;
  if (!parsed || migrated) {
    savePenetapanList(normalized);
  }
  return normalized.map((item) => ({ ...item }));
}

export function savePenetapanList(list) {
  memoryPenetapan = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryPenetapan));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function nextPenetapanId(list) {
  return nextOspFoId('penetapan', list, 'id');
}

export function upsertPenetapan(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const nextRecord = {
    ...record,
    id: normalizePenetapanId(record.id),
    skema: normalizeSkema(record.skema)
  };
  const idx = current.findIndex((item) => normalizePenetapanId(item.id) === nextRecord.id);
  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }
  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = savePenetapanList(current);
  return { list: current, persisted };
}

export function cancelPenetapanById(list, id) {
  const current = Array.isArray(list) ? [...list] : [];
  const targetId = normalizePenetapanId(id);
  const idx = current.findIndex((item) => normalizePenetapanId(item.id) === targetId);
  if (idx === -1) {
    return { list: current, record: null, persisted: true };
  }
  const now = new Date().toISOString();
  const updated = {
    ...current[idx],
    id: targetId,
    status: 'Cancel',
    cancelledAt: now,
    updatedAt: now
  };
  current[idx] = updated;
  const { persisted } = savePenetapanList(current);
  return { list: current, record: updated, persisted };
}

function deepCloneLokasiList(lokasi) {
  return (Array.isArray(lokasi) ? lokasi : []).map((lok) => ({
    ...lok,
    boq: (Array.isArray(lok?.boq) ? lok.boq : []).map((row) => ({ ...row }))
  }));
}

function buildPelimpahanSnapshot(plm) {
  if (!plm) return null;
  const idArina = String(plm.idArina || '').trim();
  return {
    id: normalizePelimpahanId(plm.id),
    idArina,
    isNonArina: !idArina,
    namaPekerjaan: plm.namaPekerjaan || '',
    skema: normalizeSkema(plm.skema),
    khsId: plm.khsId || '',
    branch: plm.branch || 'Kendari',
    paket: plm.paket || 'Paket-9',
    jangkaWaktu: Number(plm.jangkaWaktu) || 0,
    nomorJustifikasi: plm.nomorJustifikasi || '',
    nomorNdePelimpahan: plm.nomorNdePelimpahan || '',
    justifikasiFileName: plm.justifikasiFileName || '',
    ndeFileName: plm.ndeFileName || '',
    nilaiTotal: Number(plm.nilaiTotal) || 0,
    ppn: Number(plm.ppn) || 0,
    grandTotal: Number(plm.grandTotal) || 0,
    nilaiJaminan: Number(plm.nilaiJaminan) || 0,
    status: plm.status || 'Done',
    lokasi: deepCloneLokasiList(plm.lokasi)
  };
}

export function syncPenetapanFromPelimpahan(penetapanList, pelimpahanRecord, khsData = null) {
  const list = Array.isArray(penetapanList) ? [...penetapanList] : [];
  const targetPlmId = normalizePelimpahanId(pelimpahanRecord?.id);
  if (!targetPlmId) return { list, changed: false };

  const snapshot = buildPelimpahanSnapshot(pelimpahanRecord);
  let changed = false;

  const updated = list.map((item) => {
    if (!item?.pelimpahanId) return item;
    if (normalizePelimpahanId(item.pelimpahanId) !== targetPlmId) return item;
    changed = true;
    const merged = {
      ...item,
      pelimpahanId: targetPlmId,
      idArina: snapshot.idArina,
      isNonArina: snapshot.isNonArina,
      namaPekerjaan: snapshot.namaPekerjaan,
      skema: snapshot.skema,
      khsId: snapshot.khsId,
      branch: snapshot.branch,
      paket: snapshot.paket,
      jangkaWaktu: snapshot.jangkaWaktu,
      nomorJustifikasi: snapshot.nomorJustifikasi,
      nomorNdePelimpahan: snapshot.nomorNdePelimpahan,
      lokasi: deepCloneLokasiList(snapshot.lokasi),
      pelimpahanSnapshot: snapshot,
      pelimpahanStatus: snapshot.status,
      updatedAt: new Date().toISOString()
    };
    return khsData ? recomputeRecordSummary(merged, khsData) : merged;
  });

  if (changed) {
    savePenetapanList(updated);
  }
  return { list: updated, changed };
}

export function buildPenetapanRows(penetapanList, pelimpahanList = [], khsData = null) {
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const plmList = Array.isArray(pelimpahanList) ? pelimpahanList : [];
  const plmById = new Map(plmList.map((p) => [normalizePelimpahanId(p.id), p]));
  const linkedPlmIds = new Set();

  const savedRows = penList.map((pen) => {
    const rawPlmId = pen?.pelimpahanId ? normalizePelimpahanId(pen.pelimpahanId) : '';
    if (!rawPlmId) {
      return {
        ...pen,
        rowKey: pen.id,
        pelimpahanId: '',
        isFromPelimpahan: false,
        hasSavedPenetapan: true
      };
    }
    linkedPlmIds.add(rawPlmId);
    const livePlm = plmById.get(rawPlmId) || null;
    const source = livePlm || pen.pelimpahanSnapshot || null;
    if (!source) {
      return {
        ...pen,
        rowKey: pen.id,
        pelimpahanId: rawPlmId,
        isFromPelimpahan: true,
        hasSavedPenetapan: true
      };
    }
    const idArina = String(source.idArina || '').trim();
    const merged = {
      ...pen,
      rowKey: pen.id,
      pelimpahanId: rawPlmId,
      idArina,
      isNonArina: !idArina,
      namaPekerjaan: source.namaPekerjaan || pen.namaPekerjaan || '-',
      skema: normalizeSkema(source.skema || pen.skema),
      khsId: source.khsId || pen.khsId,
      branch: source.branch || pen.branch,
      paket: source.paket || pen.paket || 'Paket-9',
      jangkaWaktu: Number(source.jangkaWaktu) || Number(pen.jangkaWaktu) || 0,
      nomorJustifikasi: source.nomorJustifikasi || pen.nomorJustifikasi || '-',
      nomorNdePelimpahan: source.nomorNdePelimpahan || pen.nomorNdePelimpahan || '-',
      lokasi: deepCloneLokasiList(source.lokasi?.length ? source.lokasi : pen.lokasi),
      pelimpahanStatus: livePlm?.status || source.status || 'Done',
      isFromPelimpahan: true,
      hasSavedPenetapan: true
    };
    return khsData ? { ...recomputeRecordSummary(merged, khsData), rowKey: pen.id, isFromPelimpahan: true, hasSavedPenetapan: true, pelimpahanStatus: merged.pelimpahanStatus } : merged;
  });

  const pendingRows = [];
  for (const plm of plmList) {
    if (plm.status !== 'Done') continue;
    const plmId = normalizePelimpahanId(plm.id);
    if (linkedPlmIds.has(plmId) || isStageRowSuppressed('penetapan', plmId)) continue;
    const idArina = String(plm.idArina || '').trim();
    const virtual = {
      id: plmId,
      rowKey: plmId,
      pelimpahanId: plmId,
      idArina,
      isNonArina: !idArina,
      mitra: '-',
      namaPekerjaan: plm.namaPekerjaan || '-',
      nomorSurat: '-',
      idPr: '',
      nomorJustifikasi: plm.nomorJustifikasi || '-',
      nomorNdePelimpahan: plm.nomorNdePelimpahan || '-',
      branch: plm.branch || '-',
      paket: plm.paket || 'Paket-9',
      khsId: plm.khsId || '',
      skema: normalizeSkema(plm.skema),
      jangkaWaktu: Number(plm.jangkaWaktu) || 0,
      tanggalMulai: '',
      tanggalAkhir: '',
      nilaiTotal: Number(plm.nilaiTotal) || 0,
      ppn: Number(plm.ppn) || 0,
      grandTotal: Number(plm.grandTotal) || 0,
      nilaiJaminan: Number(plm.nilaiJaminan) || 0,
      lokasi: deepCloneLokasiList(plm.lokasi),
      status: 'Create Penetapan',
      pelimpahanStatus: 'Done',
      isFromPelimpahan: true,
      hasSavedPenetapan: false
    };
    pendingRows.push(
      khsData
        ? {
            ...recomputeRecordSummary(virtual, khsData),
            rowKey: plmId,
            status: 'Create Penetapan',
            isFromPelimpahan: true,
            hasSavedPenetapan: false,
            pelimpahanStatus: 'Done'
          }
        : virtual
    );
  }

  return [...pendingRows, ...savedRows].sort(compareOspFoWorkflowRows);
}

