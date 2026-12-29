import {
  compareOspFoIds,
  compareOspFoWorkflowRows,
  extractOspFoSeq,
  formatOspFoId,
  isStageRowSuppressed,
  normalizePenetapanId
} from './ospFoIds.js';

const STORAGE_KEY = 'procurement-ospfo-pesanan-v1';
const IDB_NAME = 'procurement-pesanan-po-db';
const IDB_STORE = 'poPdfs';

export const PESANAN_STATUSES = [
  'Create Pesanan',
  'Draft Pesanan',
  'Done',
  'Cancel'
];

let memoryPesanan = null;
const memoryPoFiles = new Map();

function openPoDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'penetapanId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function getLegacyNumericKey(normKey) {
  const seq = extractOspFoSeq(normKey);
  if (seq === null) return '';
  return String(seq).padStart(4, '0');
}

export async function savePesananPoFile(penetapanId, arrayBuffer, meta = {}) {
  const key = normalizePenetapanId(penetapanId);
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.slice().buffer
    : arrayBuffer.slice(0);
  const entry = {
    penetapanId: key,
    fileName: String(meta.fileName || 'PO_SAP.pdf'),
    size: bytes.byteLength,
    mimeType: 'application/pdf',
    savedAt: new Date().toISOString(),
    buffer: bytes
  };
  memoryPoFiles.set(key, entry);

  try {
    const db = await openPoDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return { persisted: true, fileName: entry.fileName };
  } catch {
    return { persisted: false, fileName: entry.fileName };
  }
}

export async function getPesananPoEntry(penetapanId) {
  const key = normalizePenetapanId(penetapanId);
  const legacyKey = getLegacyNumericKey(key);
  if (memoryPoFiles.has(key)) {
    return memoryPoFiles.get(key);
  }
  if (legacyKey && legacyKey !== key && memoryPoFiles.has(legacyKey)) {
    return memoryPoFiles.get(legacyKey);
  }
  try {
    const db = await openPoDb();
    const readKey = (k) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(k);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    let record = await readKey(key);
    if (!record && legacyKey && legacyKey !== key) {
      record = await readKey(legacyKey);
    }
    db.close();
    if (record) memoryPoFiles.set(key, record);
    return record;
  } catch {
    return null;
  }
}

export async function getPesananPoArrayBuffer(penetapanId) {
  const entry = await getPesananPoEntry(penetapanId);
  return entry?.buffer || null;
}

export async function getPesananPoObjectUrl(penetapanId) {
  const entry = await getPesananPoEntry(penetapanId);
  if (!entry?.buffer) return null;
  const blob = new Blob([entry.buffer], { type: 'application/pdf' });
  return {
    url: URL.createObjectURL(blob),
    fileName: entry.fileName || 'PO_SAP.pdf',
    size: entry.size || entry.buffer.byteLength
  };
}

export async function deletePesananPoFile(penetapanId) {
  const key = normalizePenetapanId(penetapanId);
  const legacyKey = getLegacyNumericKey(key);
  memoryPoFiles.delete(key);
  if (legacyKey && legacyKey !== key) {
    memoryPoFiles.delete(legacyKey);
  }
  try {
    const db = await openPoDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      if (legacyKey && legacyKey !== key) {
        store.delete(legacyKey);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

function normalizePesananRecord(item) {
  const penetapanId = normalizePenetapanId(item.penetapanId ?? item.id);
  const id = formatOspFoId('pesanan', penetapanId);
  const kesanggupanId = formatOspFoId('kesanggupan', penetapanId);
  const penSnap = item.penetapanSnapshot
    ? { ...item.penetapanSnapshot, id: normalizePenetapanId(item.penetapanSnapshot.id || penetapanId) }
    : undefined;
  const ksgSnap = item.kesanggupanSnapshot
    ? {
        ...item.kesanggupanSnapshot,
        id: kesanggupanId,
        penetapanId
      }
    : undefined;
  const changed =
    String(item.penetapanId) !== penetapanId ||
    String(item.id) !== id ||
    String(item.kesanggupanId || '') !== kesanggupanId ||
    Boolean(penSnap && String(item.penetapanSnapshot.id) !== penSnap.id) ||
    Boolean(ksgSnap && String(item.kesanggupanSnapshot.id) !== ksgSnap.id);
  const normalized = {
    ...item,
    id,
    penetapanId,
    kesanggupanId,
    ...(penSnap ? { penetapanSnapshot: penSnap } : {}),
    ...(ksgSnap ? { kesanggupanSnapshot: ksgSnap } : {})
  };
  return { normalized, changed };
}

export function loadPesananList() {
  if (memoryPesanan !== null) {
    return memoryPesanan.map((item) => ({ ...item }));
  }

  let parsed = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const candidate = JSON.parse(raw);
      if (Array.isArray(candidate)) parsed = candidate;
    }
  } catch {
    // Fall back to empty list when localStorage is unavailable.
  }

  let migrated = false;
  const list = Array.isArray(parsed)
    ? parsed
        .filter((item) => item && item.penetapanId !== undefined && item.penetapanId !== null)
        .map((item) => {
          const { normalized, changed } = normalizePesananRecord(item);
          if (changed) migrated = true;
          return normalized;
        })
    : [];
  memoryPesanan = list.map((item) => ({ ...item }));
  if (migrated) {
    savePesananList(memoryPesanan);
  }
  return memoryPesanan.map((item) => ({ ...item }));
}

export function savePesananList(list) {
  memoryPesanan = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryPesanan));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function upsertPesanan(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const key = normalizePenetapanId(record.penetapanId ?? record.id);
  const spId = formatOspFoId('pesanan', key);
  const kesanggupanId = formatOspFoId('kesanggupan', key);
  const nextRecord = { ...record, id: spId, penetapanId: key, kesanggupanId };
  const idx = current.findIndex((item) => normalizePenetapanId(item.penetapanId) === key);
  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }
  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = savePesananList(current);
  return { list: current, persisted };
}

export function cancelPesananById(list, penetapanId) {
  const current = Array.isArray(list) ? [...list] : [];
  const key = normalizePenetapanId(penetapanId);
  const idx = current.findIndex((item) => normalizePenetapanId(item.penetapanId) === key);
  if (idx === -1) {
    return { list: current, record: null, persisted: true };
  }
  const now = new Date().toISOString();
  const updated = {
    ...current[idx],
    id: formatOspFoId('pesanan', key),
    penetapanId: key,
    kesanggupanId: formatOspFoId('kesanggupan', key),
    status: 'Cancel',
    cancelledAt: now,
    updatedAt: now
  };
  current[idx] = updated;
  const { persisted } = savePesananList(current);
  return { list: current, record: updated, persisted };
}

function mergeRow(penetapan, kesanggupan, saved = null) {
  const penId = normalizePenetapanId(penetapan.id);
  const id = formatOspFoId('pesanan', penId);
  const kesanggupanId = formatOspFoId('kesanggupan', penId);
  const base = {
    id,
    penetapanId: penId,
    kesanggupanId,
    mitra: penetapan.mitra || '-',
    namaPekerjaan: penetapan.namaPekerjaan || '-',
    nomorPenetapan: penetapan.nomorSurat || '-',
    tanggalPenetapan: penetapan.tanggalMulai || '',
    nomorKesanggupan: kesanggupan?.nomorKesanggupan || '-',
    tanggalKesanggupan: kesanggupan?.tanggalKesanggupan || '',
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
    lokasi: Array.isArray(penetapan.lokasi) ? penetapan.lokasi : []
  };

  if (!saved) {
    return {
      ...base,
      poId: '',
      nomorPesanan: '',
      tanggalPesanan: '',
      deliveryDate: '',
      poAmount: 0,
      poFileName: '',
      validationPassed: false,
      status: 'Create Pesanan',
      createdAt: null,
      updatedAt: null,
      cancelledAt: null,
      hasSavedRecord: false
    };
  }

  return {
    ...base,
    poId: saved.poId || '',
    nomorPesanan: saved.nomorPesanan || '',
    tanggalPesanan: saved.tanggalPesanan || '',
    deliveryDate: saved.deliveryDate || '',
    poAmount: Number(saved.poAmount) || 0,
    poFileName: saved.poFileName || '',
    validationPassed: Boolean(saved.validationPassed),
    status: PESANAN_STATUSES.includes(saved.status) ? saved.status : 'Draft Pesanan',
    createdAt: saved.createdAt || null,
    updatedAt: saved.updatedAt || null,
    cancelledAt: saved.cancelledAt || null,
    hasSavedRecord: true
  };
}

export function buildPesananRows(penetapanList, kesanggupanList, pesananList) {
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const ksgList = Array.isArray(kesanggupanList) ? kesanggupanList : [];
  const psnList = Array.isArray(pesananList) ? pesananList : [];

  const penMap = new Map(penList.map((p) => [normalizePenetapanId(p.id), p]));
  const ksgMap = new Map(ksgList.map((k) => [normalizePenetapanId(k.penetapanId), k]));
  const psnMap = new Map(psnList.map((p) => [normalizePenetapanId(p.penetapanId), p]));
  const seenIds = new Set();
  const rows = [];

  for (const ksg of ksgList) {
    if (ksg.status !== 'Done') continue;
    const id = normalizePenetapanId(ksg.penetapanId);
    if (!psnMap.has(id) && isStageRowSuppressed('pesanan', id)) continue;
    const pen = penMap.get(id) || ksg.penetapanSnapshot || null;
    if (!pen) continue;
    seenIds.add(id);
    rows.push(mergeRow(pen, ksg, psnMap.get(id) || null));
  }

  for (const saved of psnList) {
    const id = normalizePenetapanId(saved.penetapanId);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const pen = penMap.get(id) || saved.penetapanSnapshot || null;
    const ksg = ksgMap.get(id) || saved.kesanggupanSnapshot || null;
    if (pen) rows.push(mergeRow(pen, ksg, saved));
  }

  rows.sort(compareOspFoWorkflowRows);
  return rows;
}
