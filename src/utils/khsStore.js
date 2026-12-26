const META_KEY = 'procurement-khs-meta-v1';
const DB_NAME = 'procurement-khs-store-v1';
const STORE_NAME = 'periods';
const REIMBURSE_PATTERN = /\b(sitac|perizinan|perijinan|preliminary)\b/i;

const memoryPeriods = new Map();
let memoryMeta = null;
let dbPromise = null;

function createEmptyMeta() {
  return {
    periodMeta: {},
    reimburse: {},
    customOrder: []
  };
}

export function loadKhsMeta() {
  if (memoryMeta) return memoryMeta;
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryMeta = {
          periodMeta: parsed.periodMeta || {},
          reimburse: parsed.reimburse || {},
          customOrder: Array.isArray(parsed.customOrder) ? parsed.customOrder : []
        };
        return memoryMeta;
      }
    }
  } catch {
    // Fall back to in-memory metadata when localStorage is unavailable.
  }
  memoryMeta = createEmptyMeta();
  return memoryMeta;
}

function persistKhsMeta(meta) {
  memoryMeta = meta;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

export function formatDateId(isoDate) {
  if (!isoDate) return '';
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(isoDate);
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return String(isoDate);
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

export function formatValidityRange(sheet) {
  const start = sheet?.startDate ? formatDateId(sheet.startDate) : '';
  const end = sheet?.endDate ? formatDateId(sheet.endDate) : '';
  if (start && end) return `${start} s.d. ${end}`;
  if (start) return `Mulai ${start}`;
  if (end) return `Berakhir ${end}`;
  return 'Belum diatur';
}

function openKhsDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB tidak tersedia.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Gagal membuka IndexedDB KHS.'));
    };
  });
  return dbPromise;
}

async function getAllStoredPeriods() {
  const result = new Map();
  try {
    const db = await openKhsDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    for (const row of rows) {
      result.set(row.id, row);
      memoryPeriods.set(row.id, row);
    }
  } catch {
    // Use memoryPeriods when IndexedDB is unavailable.
  }
  for (const [id, row] of memoryPeriods.entries()) {
    result.set(id, row);
  }
  return result;
}

async function putStoredPeriod(record) {
  memoryPeriods.set(record.id, record);
  try {
    const db = await openKhsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

async function deleteStoredPeriod(id) {
  memoryPeriods.delete(id);
  try {
    const db = await openKhsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

function snapshotDefaultPrices(items) {
  for (const item of items) {
    if (!item.defaultPrices) {
      const snap = {};
      for (const [paket, pair] of Object.entries(item.prices || {})) {
        snap[paket] = {
          material: pair?.material ?? null,
          jasa: pair?.jasa ?? null
        };
      }
      item.defaultPrices = snap;
    }
  }
}

export function reimburseKey(sheetId, itemId, paket) {
  return `${sheetId}::${itemId}::${paket}`;
}

export function isReimburseEligible(item, paket) {
  if (!item) return false;
  const text = `${item.designator || ''} ${item.uraian || ''}`;
  if (!REIMBURSE_PATTERN.test(text)) return false;
  const base = (item.defaultPrices || item.prices || {})[paket] || { material: null, jasa: null };
  return base.material === null && base.jasa === null;
}

export function getReimburseState(sheetId, itemId, paket) {
  const meta = loadKhsMeta();
  const entry = meta.reimburse[reimburseKey(sheetId, itemId, paket)];
  if (!entry) return { reimburse: false, jasa: null };
  return {
    reimburse: Boolean(entry.reimburse),
    jasa: Number.isFinite(entry.jasa) ? entry.jasa : null
  };
}

export function saveReimburseState(sheetId, item, paket, { reimburse, jasa }) {
  const meta = loadKhsMeta();
  const key = reimburseKey(sheetId, item.id, paket);
  const cleanJasa = reimburse && Number.isFinite(jasa) && jasa > 0 ? Math.round(jasa) : null;

  if (!reimburse) {
    delete meta.reimburse[key];
  } else {
    meta.reimburse[key] = { reimburse: true, jasa: cleanJasa };
  }
  const persisted = persistKhsMeta(meta);

  if (!item.prices[paket]) {
    item.prices[paket] = { material: null, jasa: null };
  }
  item.prices[paket].jasa = reimburse ? cleanJasa : (item.defaultPrices?.[paket]?.jasa ?? null);
  item.reimburseByPaket = item.reimburseByPaket || {};
  item.reimburseByPaket[paket] = { reimburse: Boolean(reimburse), jasa: cleanJasa };

  return { persisted, reimburse: Boolean(reimburse), jasa: cleanJasa };
}

function applyReimburseToSheet(sheet, reimburseMap) {
  snapshotDefaultPrices(sheet.items);
  for (const item of sheet.items) {
    item.reimburseByPaket = {};
    for (const paket of sheet.pakets) {
      const entry = reimburseMap[reimburseKey(sheet.id, item.id, paket)];
      if (entry && entry.reimburse && isReimburseEligible(item, paket)) {
        item.reimburseByPaket[paket] = {
          reimburse: true,
          jasa: Number.isFinite(entry.jasa) ? entry.jasa : null
        };
        if (!item.prices[paket]) item.prices[paket] = { material: null, jasa: null };
        item.prices[paket].jasa = Number.isFinite(entry.jasa) ? entry.jasa : null;
      }
    }
  }
}

export function buildShortLabel(label) {
  return String(label || '').replace(/^KHS\s+/i, '').trim() || label;
}

export async function applyKhsOverrides(khsData) {
  if (!khsData || !Array.isArray(khsData.sheets)) return;
  const meta = loadKhsMeta();
  const stored = await getAllStoredPeriods();

  const mergedSheets = khsData.sheets.map((baseSheet) => {
    const pMeta = meta.periodMeta[baseSheet.id] || {};
    const uploaded = stored.get(baseSheet.id);
    const sheet = uploaded
      ? {
          ...baseSheet,
          pakets: uploaded.pakets,
          total: uploaded.items.length,
          jenisList: uploaded.jenisList,
          satuanList: uploaded.satuanList,
          items: uploaded.items.map((it) => ({ ...it, prices: { ...it.prices } })),
          sourceFile: uploaded.sourceFileName,
          extractedSheetName: uploaded.sheetName,
          uploadedAt: uploaded.uploadedAt,
          isUploadedOverride: true,
          isCustom: false
        }
      : {
          ...baseSheet,
          items: baseSheet.items.map((it) => ({ ...it, prices: { ...it.prices } })),
          sourceFile: pMeta.sourceFile || khsData.meta.sourceFile,
          isUploadedOverride: false,
          isCustom: false
        };

    if (pMeta.label) {
      sheet.label = pMeta.label;
      sheet.shortLabel = buildShortLabel(pMeta.label);
    }
    sheet.startDate = pMeta.startDate || '';
    sheet.endDate = pMeta.endDate || '';
    applyReimburseToSheet(sheet, meta.reimburse);
    return sheet;
  });

  const customIds = new Set(meta.customOrder);
  for (const id of stored.keys()) {
    if (!mergedSheets.some((s) => s.id === id)) {
      customIds.add(id);
    }
  }

  const customSheets = [];
  for (const id of customIds) {
    if (mergedSheets.some((s) => s.id === id)) continue;
    const rec = stored.get(id);
    if (!rec) continue;
    const pMeta = meta.periodMeta[id] || {};
    const label = pMeta.label || rec.label || id;
    const customSheet = {
      id,
      label,
      shortLabel: buildShortLabel(label),
      pakets: rec.pakets,
      total: rec.items.length,
      jenisList: rec.jenisList,
      satuanList: rec.satuanList,
      items: rec.items.map((it) => ({ ...it, prices: { ...it.prices } })),
      sourceFile: rec.sourceFileName,
      extractedSheetName: rec.sheetName,
      uploadedAt: rec.uploadedAt,
      startDate: pMeta.startDate || '',
      endDate: pMeta.endDate || '',
      isUploadedOverride: false,
      isCustom: true
    };
    applyReimburseToSheet(customSheet, meta.reimburse);
    customSheets.push(customSheet);
  }

  khsData.sheets = [...customSheets, ...mergedSheets];
  khsData.meta.sheetCount = khsData.sheets.length;
}

export function saveKhsPeriodDates(sheet, { label, startDate, endDate }) {
  const meta = loadKhsMeta();
  const nextLabel = label ? label.trim() : sheet.label;
  meta.periodMeta[sheet.id] = {
    ...(meta.periodMeta[sheet.id] || {}),
    label: nextLabel,
    startDate: startDate || '',
    endDate: endDate || ''
  };
  const persisted = persistKhsMeta(meta);
  sheet.label = nextLabel;
  sheet.shortLabel = buildShortLabel(nextLabel);
  sheet.startDate = startDate || '';
  sheet.endDate = endDate || '';
  return { persisted };
}

export async function saveKhsPeriodDataset({
  id,
  label,
  startDate = '',
  endDate = '',
  isCustom = false,
  extracted
}) {
  const uploadedAt = new Date().toISOString();
  const normalizedItems = (extracted.items || []).map((it, idx) => ({
    ...it,
    id: `${id}:${idx + 1}`
  }));
  const record = {
    id,
    label,
    sourceFileName: extracted.sourceFileName,
    sheetName: extracted.sheetName,
    pakets: extracted.pakets,
    jenisList: extracted.jenisList,
    satuanList: extracted.satuanList,
    items: normalizedItems,
    uploadedAt
  };
  const dbOk = await putStoredPeriod(record);

  const meta = loadKhsMeta();
  meta.periodMeta[id] = {
    ...(meta.periodMeta[id] || {}),
    label,
    startDate,
    endDate,
    sourceFile: extracted.sourceFileName
  };
  // Clear stale reimburse prices tied to the old item list of this period.
  const prefix = `${id}::`;
  for (const key of Object.keys(meta.reimburse)) {
    if (key.startsWith(prefix)) delete meta.reimburse[key];
  }
  if (isCustom && !meta.customOrder.includes(id)) {
    meta.customOrder.unshift(id);
  }
  const metaOk = persistKhsMeta(meta);

  const sheetObj = {
    id,
    label,
    shortLabel: buildShortLabel(label),
    pakets: extracted.pakets,
    total: normalizedItems.length,
    jenisList: extracted.jenisList,
    satuanList: extracted.satuanList,
    items: normalizedItems.map((it) => ({ ...it, prices: { ...it.prices } })),
    sourceFile: extracted.sourceFileName,
    extractedSheetName: extracted.sheetName,
    uploadedAt,
    startDate,
    endDate,
    isUploadedOverride: !isCustom,
    isCustom
  };
  snapshotDefaultPrices(sheetObj.items);
  return { sheet: sheetObj, persisted: dbOk && metaOk };
}

export async function removeKhsPeriodOverride(sheetId, isCustom) {
  const dbOk = await deleteStoredPeriod(sheetId);
  const meta = loadKhsMeta();
  const prefix = `${sheetId}::`;
  for (const key of Object.keys(meta.reimburse)) {
    if (key.startsWith(prefix)) delete meta.reimburse[key];
  }
  if (isCustom) {
    meta.customOrder = meta.customOrder.filter((id) => id !== sheetId);
    delete meta.periodMeta[sheetId];
  } else if (meta.periodMeta[sheetId]) {
    delete meta.periodMeta[sheetId].sourceFile;
  }
  const metaOk = persistKhsMeta(meta);
  return { persisted: dbOk && metaOk };
}
