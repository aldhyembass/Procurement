import {
  compareOspFoIds,
  nextOspFoId,
  normalizePelimpahanId
} from './ospFoIds.js';
import {
  buildKhsDesignatorIndex,
  calculatePenetapanTotals,
  findKhsSheet,
  normalizeSkema,
  resolveRecordPaket
} from './penetapanStore.js';

const STORAGE_KEY = 'procurement-ospfo-pelimpahan-v1';
const IDB_NAME = 'procurement-pelimpahan-docs-db';
const IDB_STORE = 'pelimpahanPdfs';

export const PELIMPAHAN_STATUSES = [
  'Done',
  'Draft Pelimpahan',
  'Cancel'
];

let memoryPelimpahan = null;
const memoryDocs = new Map();
let dbPromise = null;

function docStorageKey(pelimpahanId, docKind) {
  const id = normalizePelimpahanId(pelimpahanId);
  const kind = docKind === 'nde' ? 'nde' : 'justifikasi';
  return `${id}:${kind}`;
}

function openPelimpahanDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'docKey' });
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
      reject(req.error || new Error('IndexedDB open failed'));
    };
  });
  return dbPromise;
}

export async function savePelimpahanDocFile(pelimpahanId, docKind, arrayBuffer, meta = {}) {
  const id = normalizePelimpahanId(pelimpahanId);
  const kind = docKind === 'nde' ? 'nde' : 'justifikasi';
  const docKey = docStorageKey(id, kind);
  const bytes =
    arrayBuffer instanceof Uint8Array
      ? arrayBuffer.slice().buffer
      : arrayBuffer.slice(0);
  const entry = {
    docKey,
    pelimpahanId: id,
    docKind: kind,
    fileName: String(meta.fileName || (kind === 'nde' ? 'NDE_Pelimpahan.pdf' : 'Justifikasi_Kebutuhan.pdf')),
    size: bytes.byteLength,
    mimeType: 'application/pdf',
    savedAt: new Date().toISOString(),
    buffer: bytes
  };
  memoryDocs.set(docKey, entry);

  try {
    const db = await openPelimpahanDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    return { persisted: true, fileName: entry.fileName, size: entry.size };
  } catch {
    return { persisted: false, fileName: entry.fileName, size: entry.size };
  }
}

export async function getPelimpahanDocEntry(pelimpahanId, docKind) {
  const docKey = docStorageKey(pelimpahanId, docKind);
  if (memoryDocs.has(docKey)) {
    return memoryDocs.get(docKey);
  }
  try {
    const db = await openPelimpahanDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(docKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (record) memoryDocs.set(docKey, record);
    return record;
  } catch {
    return null;
  }
}

export async function getPelimpahanDocObjectUrl(pelimpahanId, docKind) {
  const entry = await getPelimpahanDocEntry(pelimpahanId, docKind);
  if (!entry?.buffer) return null;
  const blob = new Blob([entry.buffer], { type: 'application/pdf' });
  return {
    url: URL.createObjectURL(blob),
    fileName: entry.fileName || 'dokumen.pdf',
    size: entry.size || entry.buffer.byteLength
  };
}

export async function deletePelimpahanDocFile(pelimpahanId, docKind) {
  const docKey = docStorageKey(pelimpahanId, docKind);
  memoryDocs.delete(docKey);
  try {
    const db = await openPelimpahanDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(docKey);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export function isArinaEmpty(idArina) {
  return !String(idArina || '').trim();
}

export function formatArinaDisplay(idArina) {
  const clean = String(idArina || '').trim();
  return clean || 'NON ARINA';
}

export function recomputePelimpahanSummary(record, khsData) {
  const sheet = findKhsSheet(khsData, record.khsId);
  const paket = resolveRecordPaket(record, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const calc = calculatePenetapanTotals(record.lokasi, khsIndex, paket);
  const idArina = String(record.idArina || '').trim();
  return {
    ...record,
    id: normalizePelimpahanId(record.id),
    idArina,
    isNonArina: !idArina,
    skema: normalizeSkema(record.skema),
    paket,
    nilaiTotal: calc.total,
    ppn: calc.ppn,
    grandTotal: calc.grandTotal,
    nilaiJaminan: calc.nilaiJaminan
  };
}

export function loadPelimpahanList(khsData = null) {
  if (memoryPelimpahan !== null) {
    return memoryPelimpahan.map((item) => {
      const norm = { ...item, id: normalizePelimpahanId(item.id) };
      return khsData ? recomputePelimpahanSummary(norm, khsData) : norm;
    });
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
        .filter((item) => item && item.id !== undefined && item.id !== null)
        .map((item) => {
          const nextId = normalizePelimpahanId(item.id);
          const idArina = String(item.idArina || '').trim();
          if (String(item.id) !== nextId || Boolean(item.isNonArina) !== !idArina) {
            migrated = true;
          }
          const normalized = {
            ...item,
            id: nextId,
            idArina,
            isNonArina: !idArina,
            skema: normalizeSkema(item.skema)
          };
          return khsData ? recomputePelimpahanSummary(normalized, khsData) : normalized;
        })
    : [];

  memoryPelimpahan = list.map((item) => ({ ...item }));
  if (migrated) {
    savePelimpahanList(memoryPelimpahan);
  }
  return memoryPelimpahan.map((item) => ({ ...item }));
}

export function savePelimpahanList(list) {
  memoryPelimpahan = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryPelimpahan));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function nextPelimpahanId(list) {
  return nextOspFoId('pelimpahan', list);
}

export function upsertPelimpahan(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const targetId = normalizePelimpahanId(record.id || nextPelimpahanId(current));
  const idArina = String(record.idArina || '').trim();
  const nextRecord = {
    ...record,
    id: targetId,
    idArina,
    isNonArina: !idArina
  };
  const idx = current.findIndex((item) => normalizePelimpahanId(item.id) === targetId);
  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }
  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = savePelimpahanList(current);
  return { list: current, record: nextRecord, persisted };
}

export function cancelPelimpahanById(list, id) {
  const current = Array.isArray(list) ? [...list] : [];
  const targetId = normalizePelimpahanId(id);
  const idx = current.findIndex((item) => normalizePelimpahanId(item.id) === targetId);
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
  const { persisted } = savePelimpahanList(current);
  return { list: current, record: updated, persisted };
}
