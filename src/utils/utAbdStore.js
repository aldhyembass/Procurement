import {
  compareOspFoIds,
  compareOspFoWorkflowRows,
  extractOspFoSeq,
  formatOspFoId,
  isStageRowSuppressed,
  nextOspFoId,
  normalizePenetapanId,
  normalizeUtAbdId
} from './ospFoIds.js';
import { addDaysIso } from './penetapanStore.js';
import {
  flattenNakerRoles,
  resolvePenetapanSignatory
} from './nakerStore.js';
import { formatLopDisplayName } from './ospFoValidation.js';

const STORAGE_KEY = 'procurement-ospfo-ut-abd-v1';
const IDB_NAME = 'procurement-ut-abd-files-db';
const IDB_STORE = 'dropAttachments';
const MAX_DROP_FILE_BYTES = 25 * 1024 * 1024;

export const UT_ABD_STATUSES = [
  'Create UT & ABD',
  'Draft UT & ABD',
  'Done',
  'Cancel'
];

export const LOP_UT_STATUS = Object.freeze({
  UT: 'ut',
  DROP: 'drop',
  PARSIAL: 'parsial'
});

const IMAGE_MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

let memoryUtAbd = null;
const memoryDropFiles = new Map();

function makeDropKey(penetapanId, lopUid) {
  return `${normalizePenetapanId(penetapanId)}::${String(lopUid || '').trim()}`;
}

function makeRekonKey(penetapanId, lopUid) {
  return `${normalizePenetapanId(penetapanId)}::rekon::${String(lopUid || '').trim()}`;
}

function openDropDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'fileKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export function addDaysIsoAllowZero(baseIso, days) {
  const match = String(baseIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const num = Number(days);
  if (!Number.isFinite(num) || num < 0) return '';
  const offset = Math.round(num);
  if (offset === 0) return `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + offset);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function validateUtDropFile(file) {
  if (!file) {
    return { ok: false, kind: '', mimeType: '', error: 'Pilih file bukti BA DROP terlebih dahulu.' };
  }
  const name = String(file.name || '').trim().toLowerCase();
  const rawMime = String(file.type || '').trim().toLowerCase();
  const size = Number(file.size) || 0;

  if (size <= 0) {
    return { ok: false, kind: '', mimeType: '', error: 'File BA DROP kosong atau tidak terbaca.' };
  }
  if (size > MAX_DROP_FILE_BYTES) {
    return { ok: false, kind: '', mimeType: '', error: 'Ukuran file BA DROP melebihi batas maksimal 25 MB.' };
  }

  if (rawMime === 'application/pdf' || name.endsWith('.pdf')) {
    return { ok: true, kind: 'pdf', mimeType: 'application/pdf', error: '' };
  }

  if (Object.values(IMAGE_MIME_MAP).includes(rawMime)) {
    return { ok: true, kind: 'image', mimeType: rawMime, error: '' };
  }

  for (const [ext, mime] of Object.entries(IMAGE_MIME_MAP)) {
    if (name.endsWith(ext)) {
      return { ok: true, kind: 'image', mimeType: mime, error: '' };
    }
  }

  return {
    ok: false,
    kind: '',
    mimeType: '',
    error: 'Format bukti BA DROP harus berupa PDF atau gambar (PNG, JPG, WEBP, GIF).'
  };
}

export async function saveUtDropFile(penetapanId, lopUid, arrayBuffer, meta = {}) {
  const penKey = normalizePenetapanId(penetapanId);
  const fileKey = makeDropKey(penKey, lopUid);
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.slice().buffer
    : arrayBuffer.slice(0);
  const fileName = String(meta.fileName || 'BA_DROP.pdf');
  const mimeType = String(meta.mimeType || 'application/pdf');
  const kind = meta.kind === 'image' || mimeType.startsWith('image/') ? 'image' : 'pdf';
  const entry = {
    fileKey,
    penetapanId: penKey,
    lopUid: String(lopUid || '').trim(),
    fileName,
    size: bytes.byteLength,
    mimeType,
    kind,
    savedAt: new Date().toISOString(),
    buffer: bytes
  };
  memoryDropFiles.set(fileKey, entry);

  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return { persisted: true, fileName, kind, mimeType, size: entry.size };
  } catch {
    return { persisted: false, fileName, kind, mimeType, size: entry.size };
  }
}

export async function getUtDropFileEntry(penetapanId, lopUid) {
  const fileKey = makeDropKey(penetapanId, lopUid);
  if (memoryDropFiles.has(fileKey)) {
    return memoryDropFiles.get(fileKey);
  }
  try {
    const db = await openDropDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fileKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) memoryDropFiles.set(fileKey, record);
    return record;
  } catch {
    return null;
  }
}

export async function getUtDropFileObjectUrl(penetapanId, lopUid) {
  const entry = await getUtDropFileEntry(penetapanId, lopUid);
  if (!entry?.buffer) return null;
  const mimeType = entry.mimeType || (entry.kind === 'image' ? 'image/png' : 'application/pdf');
  const blob = new Blob([entry.buffer], { type: mimeType });
  return {
    url: URL.createObjectURL(blob),
    fileName: entry.fileName || 'BA_DROP',
    size: entry.size || entry.buffer.byteLength,
    mimeType,
    kind: entry.kind === 'image' || mimeType.startsWith('image/') ? 'image' : 'pdf'
  };
}

export async function deleteUtDropFile(penetapanId, lopUid) {
  const fileKey = makeDropKey(penetapanId, lopUid);
  memoryDropFiles.delete(fileKey);
  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(fileKey);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function deleteAllUtDropFilesForPenetapan(penetapanId) {
  const prefix = `${normalizePenetapanId(penetapanId)}::`;
  for (const key of [...memoryDropFiles.keys()]) {
    if (key.startsWith(prefix)) memoryDropFiles.delete(key);
  }
  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        for (const key of req.result || []) {
          if (String(key).startsWith(prefix)) {
            store.delete(key);
          }
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function deleteUtFilesForLops(penetapanId, lopUids = []) {
  const penKey = normalizePenetapanId(penetapanId);
  const targets = new Set();
  for (const rawUid of Array.isArray(lopUids) ? lopUids : []) {
    const uid = String(rawUid || '').trim();
    if (!uid) continue;
    targets.add(makeDropKey(penKey, uid));
    targets.add(makeRekonKey(penKey, uid));
  }
  if (!targets.size) return true;
  for (const key of targets) {
    memoryDropFiles.delete(key);
  }
  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (const key of targets) {
        store.delete(key);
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

export function validateUtRekonImageFile(file) {
  if (!file) {
    return { ok: false, mimeType: '', error: 'Pilih file gambar capture BA REKON terlebih dahulu.' };
  }
  const name = String(file.name || '').trim().toLowerCase();
  const rawMime = String(file.type || '').trim().toLowerCase();
  const size = Number(file.size) || 0;

  if (size <= 0) {
    return { ok: false, mimeType: '', error: 'File gambar BA REKON kosong atau tidak terbaca.' };
  }
  if (size > MAX_DROP_FILE_BYTES) {
    return { ok: false, mimeType: '', error: 'Ukuran file gambar BA REKON melebihi batas maksimal 25 MB.' };
  }

  if (Object.values(IMAGE_MIME_MAP).includes(rawMime)) {
    return { ok: true, mimeType: rawMime, error: '' };
  }

  for (const [ext, mime] of Object.entries(IMAGE_MIME_MAP)) {
    if (name.endsWith(ext)) {
      return { ok: true, mimeType: mime, error: '' };
    }
  }

  return {
    ok: false,
    mimeType: '',
    error: 'Capture BA REKON harus berupa file gambar (PNG, JPG, WEBP, atau GIF).'
  };
}

export async function saveUtRekonFile(penetapanId, lopUid, arrayBuffer, meta = {}) {
  const penKey = normalizePenetapanId(penetapanId);
  const fileKey = makeRekonKey(penKey, lopUid);
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.slice().buffer
    : arrayBuffer.slice(0);
  const fileName = String(meta.fileName || 'BA_REKON.png');
  const mimeType = String(meta.mimeType || 'image/png');
  const entry = {
    fileKey,
    penetapanId: penKey,
    lopUid: String(lopUid || '').trim(),
    fileName,
    size: bytes.byteLength,
    mimeType,
    kind: 'image',
    category: 'rekon',
    savedAt: new Date().toISOString(),
    buffer: bytes
  };
  memoryDropFiles.set(fileKey, entry);

  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return { persisted: true, fileName, mimeType, size: entry.size };
  } catch {
    return { persisted: false, fileName, mimeType, size: entry.size };
  }
}

export async function getUtRekonFileEntry(penetapanId, lopUid) {
  const fileKey = makeRekonKey(penetapanId, lopUid);
  if (memoryDropFiles.has(fileKey)) {
    return memoryDropFiles.get(fileKey);
  }
  try {
    const db = await openDropDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fileKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) memoryDropFiles.set(fileKey, record);
    return record;
  } catch {
    return null;
  }
}

export async function deleteUtRekonFile(penetapanId, lopUid) {
  const fileKey = makeRekonKey(penetapanId, lopUid);
  memoryDropFiles.delete(fileKey);
  try {
    const db = await openDropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(fileKey);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export function resolveDeliveryDateIso(pesanan, penetapan) {
  if (pesanan?.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(String(pesanan.deliveryDate).trim())) {
    return String(pesanan.deliveryDate).trim();
  }
  const fromPo = addDaysIso(pesanan?.tanggalPesanan, penetapan?.jangkaWaktu);
  if (fromPo) return fromPo;
  return String(penetapan?.tanggalAkhir || '').trim();
}

export function normalizeLopUtStatus(rawStatus) {
  const val = String(rawStatus || '').trim().toLowerCase();
  if (val === LOP_UT_STATUS.DROP) return LOP_UT_STATUS.DROP;
  if (val === LOP_UT_STATUS.PARSIAL) return LOP_UT_STATUS.PARSIAL;
  return LOP_UT_STATUS.UT;
}

export function buildInitialLopItems(penetapan, existingLopItems = []) {
  const prevByUid = new Map();
  const prevByWbs = new Map();
  for (const prev of Array.isArray(existingLopItems) ? existingLopItems : []) {
    if (prev?.lopUid) prevByUid.set(String(prev.lopUid), prev);
    if (prev?.wbs) {
      const wbsKey = `${String(prev.wbs).trim().toUpperCase()}::${String(prev.siteId || '').trim().toUpperCase()}`;
      prevByWbs.set(wbsKey, prev);
    }
  }

  const lokasiList = Array.isArray(penetapan?.lokasi) ? penetapan.lokasi : [];
  const items = [];
  lokasiList.forEach((lok, idx) => {
    const wbs = String(lok?.wbs || '').trim();
    if (!wbs) return;
    const lopUid = String(lok.uid || `lok-${idx + 1}`);
    const siteId = String(lok.siteId || '').trim();
    const namaLop = String(lok.namaLop || '-').replace(/\s+/g, ' ').trim() || '-';
    const displayName = formatLopDisplayName(namaLop, siteId).replace(/\s+/g, ' ').trim() || namaLop;
    const wbsKey = `${wbs.toUpperCase()}::${siteId.toUpperCase()}`;
    const prev = prevByUid.get(lopUid) || prevByWbs.get(wbsKey) || null;
    const delayRaw = prev?.delayDays;
    const delayNum = delayRaw === '' || delayRaw === null || delayRaw === undefined ? 0 : Number(delayRaw);
    const delayDays = Number.isFinite(delayNum) && delayNum >= 0 ? Math.round(delayNum) : 0;

    items.push({
      lopUid,
      wbs,
      pid: String(lok.pid || '-').trim() || '-',
      namaLop,
      siteId,
      displayName,
      status: normalizeLopUtStatus(prev?.status),
      delayDays,
      dropFileName: String(prev?.dropFileName || ''),
      dropFileKind: String(prev?.dropFileKind || ''),
      dropFileMime: String(prev?.dropFileMime || ''),
      dropFileSize: Number(prev?.dropFileSize) || 0,
      rekonFileName: String(prev?.rekonFileName || ''),
      rekonFileMime: String(prev?.rekonFileMime || ''),
      rekonFileSize: Number(prev?.rekonFileSize) || 0
    });
  });
  return items;
}

export function computeUtAbdGrouping(lopItems, deliveryDateIso, bautNumbersByDate = {}) {
  const safeBase = String(deliveryDateIso || '').trim();
  const bautMap = bautNumbersByDate && typeof bautNumbersByDate === 'object' ? bautNumbersByDate : {};
  const utLops = [];
  const parsialLops = [];
  const dropLops = [];
  const allLops = [];
  const groupMap = new Map();

  for (const raw of Array.isArray(lopItems) ? lopItems : []) {
    const status = normalizeLopUtStatus(raw?.status);
    const delayNum = Number(raw?.delayDays);
    const delayDays = Number.isFinite(delayNum) && delayNum >= 0 ? Math.round(delayNum) : 0;
    const displayName =
      String(raw?.displayName || formatLopDisplayName(raw?.namaLop, raw?.siteId) || '-')
        .replace(/\s+/g, ' ')
        .trim() || '-';
    const utDateIso = status === LOP_UT_STATUS.UT ? addDaysIsoAllowZero(safeBase, delayDays) : '';
    const enriched = {
      ...raw,
      displayName,
      status,
      delayDays,
      utDateIso
    };
    allLops.push(enriched);

    if (status === LOP_UT_STATUS.DROP) {
      dropLops.push(enriched);
      continue;
    }
    if (status === LOP_UT_STATUS.PARSIAL) {
      parsialLops.push(enriched);
      continue;
    }

    utLops.push(enriched);
    const key = utDateIso || `INVALID_DELAY_${delayDays}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        key,
        utDateIso,
        delayDays,
        lops: []
      });
    }
    groupMap.get(key).lops.push(enriched);
  }

  const sortedEntries = [...groupMap.values()].sort((a, b) => {
    if (a.utDateIso && b.utDateIso) return a.utDateIso.localeCompare(b.utDateIso);
    if (a.utDateIso) return -1;
    if (b.utDateIso) return 1;
    return a.delayDays - b.delayDays;
  });

  const groups = sortedEntries.map((entry, idx) => ({
    groupIndex: idx + 1,
    key: entry.key,
    utDateIso: entry.utDateIso,
    delayDays: entry.delayDays,
    lops: entry.lops,
    nomorBaut: String(bautMap[entry.utDateIso] || bautMap[entry.key] || '').trim()
  }));

  const validDates = groups.map((g) => g.utDateIso).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const baAbdDateIso = validDates.length ? validDates[validDates.length - 1] : '';

  return {
    groups,
    parsialLops,
    dropLops,
    utLops,
    allLops,
    baAbdDateIso
  };
}

function dedupeSignatoryOptions(roles) {
  const seen = new Set();
  const options = [];
  for (const r of roles) {
    const nama = String(r?.nama || '').trim();
    const jabatan = String(r?.jabatan || '').trim();
    if (!nama || !jabatan) continue;
    const key = `${nama.toUpperCase()}::${jabatan.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      optionKey: key,
      nama,
      jabatan,
      nik: String(r?.nik || '').trim(),
      startDate: String(r?.startDate || '').trim(),
      endDate: String(r?.endDate || '').trim()
    });
  }
  return options;
}

export function resolveDefaultUtSignatories({ nakerData, docDateIso, branch } = {}) {
  const allRoles = flattenNakerRoles(nakerData);

  const waspangRoles = allRoles.filter(
    (r) => r.kategori === 'Tim Waspang TA' || /WASPANG\s+TA/i.test(String(r.jabatan || ''))
  );
  const waspangOptions = dedupeSignatoryOptions(waspangRoles);
  const defaultWaspang =
    waspangOptions.find((o) => o.nama.toUpperCase().includes('JUNAIDI')) ||
    waspangOptions[0] || {
      optionKey: 'WASPANG_DEFAULT',
      nama: 'WASPANG TA',
      jabatan: 'WASPANG TA',
      nik: ''
    };

  const mgrRoles = allRoles.filter((r) => r.kategori === 'Level MGR');
  const soOptions = dedupeSignatoryOptions(mgrRoles).sort((a, b) => {
    const aSo = /SO PROJECT DEPLOYMENT/i.test(a.jabatan) ? 0 : 1;
    const bSo = /SO PROJECT DEPLOYMENT/i.test(b.jabatan) ? 0 : 1;
    if (aSo !== bSo) return aSo - bSo;
    return a.nama.localeCompare(b.nama, 'id');
  });

  const targetDate = String(docDateIso || '').trim();
  const preferredSoJabatan =
    targetDate && targetDate <= '2025-02-28'
      ? 'MGR KONSTRUKSI SULAWESI BAGIAN SELATAN'
      : targetDate && targetDate <= '2026-01-31'
        ? 'SO PROJECT DEPLOYMENT REGIONAL V'
        : 'SO PROJECT DEPLOYMENT AREA PAMASUKA';

  const defaultSo =
    soOptions.find(
      (o) =>
        o.nama.toUpperCase().includes('TOM DORUS') &&
        o.jabatan.toUpperCase() === preferredSoJabatan
    ) ||
    soOptions.find((o) => o.jabatan.toUpperCase() === preferredSoJabatan) ||
    soOptions.find((o) => /SO PROJECT DEPLOYMENT/i.test(o.jabatan)) ||
    soOptions[0] || {
      optionKey: 'SO_DEFAULT',
      nama: 'PEJABAT BERWENANG',
      jabatan: preferredSoJabatan,
      nik: ''
    };

  const gmSignatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: targetDate,
    nilaiTotal: 0,
    branch: branch || 'Makassar'
  });

  return {
    waspangOptions,
    soOptions,
    waspang: {
      nama: defaultWaspang.nama,
      jabatan: defaultWaspang.jabatan,
      nik: defaultWaspang.nik || ''
    },
    so: {
      nama: defaultSo.nama,
      jabatan: defaultSo.jabatan,
      nik: defaultSo.nik || ''
    },
    gm: gmSignatory
  };
}

export function formatJenisTagihan(batchIndex, hasParsialOrSibling = false) {
  const b = Math.max(1, Math.floor(Number(batchIndex) || 1));
  if (b > 1) return `PARSIAL ${b}`;
  return hasParsialOrSibling ? 'PARSIAL 1' : 'PENUH';
}

export function buildBatchLopContext(penetapan, allUtForPen = [], { batchIndex = 1, existing = null } = {}) {
  const targetBatch = Math.max(1, Math.floor(Number(batchIndex) || 1));
  const lokasiList = Array.isArray(penetapan?.lokasi) ? penetapan.lokasi : [];
  const fullLops = buildInitialLopItems(penetapan, []);
  const sortedBatches = [...(Array.isArray(allUtForPen) ? allUtForPen : [])]
    .filter((u) => u && u.status !== 'Cancel')
    .sort((a, b) => (Number(a.batchIndex) || 1) - (Number(b.batchIndex) || 1));

  if (targetBatch === 1) {
    return {
      editableLops: buildInitialLopItems(penetapan, existing?.lopItems || []),
      priorProcessedLops: [],
      eligibleLopUids: fullLops.map((l) => l.lopUid)
    };
  }

  const resolvedMap = new Map();
  let lastPriorParsialUids = null;
  for (const batch of sortedBatches) {
    const bIdx = Math.max(1, Math.floor(Number(batch.batchIndex) || 1));
    if (bIdx >= targetBatch) continue;
    const grp = computeUtAbdGrouping(batch.lopItems || [], batch.deliveryDateIso || '', batch.bautNumbersByDate || {});
    for (const lop of grp.utLops) {
      resolvedMap.set(lop.lopUid, {
        ...lop,
        resolvedInBatch: bIdx,
        resolvedUtId: batch.id,
        resolvedStatus: LOP_UT_STATUS.UT,
        resolvedUtDateIso: lop.utDateIso || ''
      });
    }
    for (const lop of grp.dropLops) {
      resolvedMap.set(lop.lopUid, {
        ...lop,
        resolvedInBatch: bIdx,
        resolvedUtId: batch.id,
        resolvedStatus: LOP_UT_STATUS.DROP,
        resolvedUtDateIso: ''
      });
    }
    lastPriorParsialUids = new Set(grp.parsialLops.map((l) => l.lopUid));
  }

  const priorProcessedLops = [];
  const eligibleUids = [];
  const savedEligibleSet = Array.isArray(existing?.eligibleLopUids) && existing.eligibleLopUids.length
    ? new Set(existing.eligibleLopUids.map(String))
    : null;

  for (const lop of fullLops) {
    if (resolvedMap.has(lop.lopUid)) {
      priorProcessedLops.push(resolvedMap.get(lop.lopUid));
      continue;
    }
    if (savedEligibleSet) {
      if (savedEligibleSet.has(lop.lopUid)) eligibleUids.push(lop.lopUid);
      continue;
    }
    if (!lastPriorParsialUids || lastPriorParsialUids.has(lop.lopUid)) {
      eligibleUids.push(lop.lopUid);
    }
  }

  const eligibleSet = new Set(eligibleUids);
  const filteredLokasi = lokasiList.filter((lok, idx) => {
    const uid = String(lok?.uid || `lok-${idx + 1}`);
    return eligibleSet.has(uid);
  });
  const editableLops = buildInitialLopItems(
    { ...penetapan, lokasi: filteredLokasi },
    existing?.lopItems || []
  );

  // Saved draft/done records keep explicit status; brand-new partial follow-ups start as active UT.
  if (!existing) {
    editableLops.forEach((lop) => {
      lop.status = LOP_UT_STATUS.UT;
    });
  }

  return {
    editableLops,
    priorProcessedLops,
    eligibleLopUids: editableLops.map((l) => l.lopUid)
  };
}

function normalizeUtAbdRecord(item) {
  const penetapanId = normalizePenetapanId(item.penetapanId ?? item.id);
  const id = normalizeUtAbdId(item.id || formatOspFoId('ujiTerima', penetapanId));
  const pesananId = formatOspFoId('pesanan', penetapanId);
  const kesanggupanId = formatOspFoId('kesanggupan', penetapanId);
  const batchIndex = Math.max(1, Math.floor(Number(item.batchIndex) || 1));
  const parentUtId = item.parentUtId ? normalizeUtAbdId(item.parentUtId) : '';
  const hasParsial = Array.isArray(item.lopItems)
    ? item.lopItems.some((l) => normalizeLopUtStatus(l?.status) === LOP_UT_STATUS.PARSIAL)
    : Number(item.parsialCount) > 0;
  const rawJenis = String(item.jenisTagihan || '').trim().toUpperCase();
  const jenisTagihan = rawJenis || formatJenisTagihan(batchIndex, hasParsial);
  const eligibleLopUids = Array.isArray(item.eligibleLopUids)
    ? item.eligibleLopUids.map(String).filter(Boolean)
    : [];
  const penSnap = item.penetapanSnapshot
    ? { ...item.penetapanSnapshot, id: normalizePenetapanId(item.penetapanSnapshot.id || penetapanId) }
    : undefined;
  const ksgSnap = item.kesanggupanSnapshot
    ? { ...item.kesanggupanSnapshot, id: kesanggupanId, penetapanId }
    : undefined;
  const psnSnap = item.pesananSnapshot
    ? { ...item.pesananSnapshot, id: pesananId, penetapanId, kesanggupanId }
    : undefined;

  const changed =
    String(item.penetapanId) !== penetapanId ||
    String(item.id) !== id ||
    String(item.pesananId || '') !== pesananId ||
    String(item.kesanggupanId || '') !== kesanggupanId ||
    Number(item.batchIndex) !== batchIndex ||
    String(item.jenisTagihan || '') !== jenisTagihan;

  const normalized = {
    ...item,
    id,
    penetapanId,
    pesananId,
    kesanggupanId,
    batchIndex,
    parentUtId,
    jenisTagihan,
    eligibleLopUids,
    ...(penSnap ? { penetapanSnapshot: penSnap } : {}),
    ...(ksgSnap ? { kesanggupanSnapshot: ksgSnap } : {}),
    ...(psnSnap ? { pesananSnapshot: psnSnap } : {})
  };
  return { normalized, changed };
}

export function loadUtAbdList() {
  if (memoryUtAbd !== null) {
    return memoryUtAbd.map((item) => ({ ...item }));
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
        .filter((item) => item && (item.penetapanId !== undefined || item.id !== undefined))
        .map((item) => {
          const { normalized, changed } = normalizeUtAbdRecord(item);
          if (changed) migrated = true;
          return normalized;
        })
    : [];
  memoryUtAbd = list.map((item) => ({ ...item }));
  if (migrated) {
    saveUtAbdList(memoryUtAbd);
  }
  return memoryUtAbd.map((item) => ({ ...item }));
}

export function saveUtAbdList(list) {
  memoryUtAbd = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryUtAbd));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function upsertUtAbd(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const penKey = normalizePenetapanId(record.penetapanId ?? record.id);
  const batchIndex = Math.max(1, Math.floor(Number(record.batchIndex) || 1));
  const requestedId = record.id ? normalizeUtAbdId(record.id) : '';

  let idx = requestedId
    ? current.findIndex((item) => normalizeUtAbdId(item.id) === requestedId)
    : -1;
  if (idx === -1) {
    idx = current.findIndex(
      (item) =>
        normalizePenetapanId(item.penetapanId) === penKey &&
        Math.max(1, Math.floor(Number(item.batchIndex) || 1)) === batchIndex
    );
  }

  let assignedId = requestedId;
  if (idx !== -1) {
    assignedId = normalizeUtAbdId(current[idx].id);
  } else if (!assignedId || current.some((item) => normalizeUtAbdId(item.id) === assignedId)) {
    const preferredPenId = formatOspFoId('ujiTerima', penKey);
    if (batchIndex === 1 && !current.some((item) => normalizeUtAbdId(item.id) === preferredPenId)) {
      assignedId = preferredPenId;
    } else {
      assignedId = nextOspFoId('ujiTerima', current);
    }
  }

  const hasSibling = current.some(
    (item, i) =>
      i !== idx &&
      normalizePenetapanId(item.penetapanId) === penKey &&
      item.status !== 'Cancel'
  );
  const grouping = computeUtAbdGrouping(
    record.lopItems || [],
    record.deliveryDateIso || '',
    record.bautNumbersByDate || {}
  );
  const jenisTagihan = formatJenisTagihan(batchIndex, grouping.parsialLops.length > 0 || hasSibling);

  const nextRecord = {
    ...record,
    id: assignedId,
    penetapanId: penKey,
    pesananId: formatOspFoId('pesanan', penKey),
    kesanggupanId: formatOspFoId('kesanggupan', penKey),
    batchIndex,
    parentUtId: record.parentUtId ? normalizeUtAbdId(record.parentUtId) : '',
    jenisTagihan,
    eligibleLopUids: Array.isArray(record.eligibleLopUids)
      ? record.eligibleLopUids.map(String).filter(Boolean)
      : (record.lopItems || []).map((l) => String(l?.lopUid || '')).filter(Boolean)
  };

  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }

  // Re-label Batch 1 as PARSIAL 1 once a sibling partial batch exists for the same job.
  const activeSiblings = current.filter(
    (item) => normalizePenetapanId(item.penetapanId) === penKey && item.status !== 'Cancel'
  );
  if (activeSiblings.length > 1) {
    for (let i = 0; i < current.length; i += 1) {
      const item = current[i];
      if (normalizePenetapanId(item.penetapanId) !== penKey || item.status === 'Cancel') continue;
      const bIdx = Math.max(1, Math.floor(Number(item.batchIndex) || 1));
      const label = formatJenisTagihan(bIdx, true);
      if (item.jenisTagihan !== label) {
        current[i] = { ...item, jenisTagihan: label };
      }
    }
  }

  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = saveUtAbdList(current);
  return { list: current, record: nextRecord, persisted };
}

export function cancelUtAbdById(list, utIdOrPenId) {
  const current = Array.isArray(list) ? [...list] : [];
  const raw = String(utIdOrPenId || '').trim().toUpperCase();
  let idx = -1;
  if (raw.startsWith('UT')) {
    const normUt = normalizeUtAbdId(raw);
    idx = current.findIndex((item) => normalizeUtAbdId(item.id) === normUt);
  }
  if (idx === -1) {
    const key = normalizePenetapanId(utIdOrPenId);
    idx = current.findIndex((item) => normalizePenetapanId(item.penetapanId) === key);
  }
  if (idx === -1) {
    return { list: current, record: null, persisted: true };
  }
  const existing = current[idx];
  const penKey = normalizePenetapanId(existing.penetapanId);
  const now = new Date().toISOString();
  const updated = {
    ...existing,
    id: normalizeUtAbdId(existing.id),
    penetapanId: penKey,
    pesananId: formatOspFoId('pesanan', penKey),
    kesanggupanId: formatOspFoId('kesanggupan', penKey),
    status: 'Cancel',
    cancelledAt: now,
    updatedAt: now
  };
  current[idx] = updated;
  const { persisted } = saveUtAbdList(current);
  return { list: current, record: updated, persisted };
}

export function getUtAbdLopStatusMap(utAbdList, penetapanId, utId = '') {
  const map = new Map();
  const all = Array.isArray(utAbdList) ? utAbdList : [];
  let matches = [];
  if (utId) {
    const normUt = normalizeUtAbdId(utId);
    const exact = all.find((item) => normalizeUtAbdId(item?.id) === normUt);
    if (exact) matches = [exact];
  } else {
    const penKey = normalizePenetapanId(penetapanId);
    matches = all
      .filter((item) => normalizePenetapanId(item?.penetapanId) === penKey && item?.status !== 'Cancel')
      .sort((a, b) => (Number(a.batchIndex) || 1) - (Number(b.batchIndex) || 1));
    if (!matches.length) {
      const any = all.find((item) => normalizePenetapanId(item?.penetapanId) === penKey);
      if (any) matches = [any];
    }
  }
  if (!matches.length) return map;

  for (const record of matches) {
    const deliveryDateIso = record.deliveryDateIso || '';
    const grouping = computeUtAbdGrouping(record.lopItems || [], deliveryDateIso, record.bautNumbersByDate || {});
    for (const lop of grouping.allLops) {
      const info = {
        status: lop.status,
        delayDays: lop.delayDays,
        utDateIso: lop.utDateIso,
        utId: normalizeUtAbdId(record.id),
        batchIndex: Math.max(1, Math.floor(Number(record.batchIndex) || 1)),
        jenisTagihan: record.jenisTagihan || 'PENUH',
        hasDropEvidence: Boolean(lop.dropFileName),
        dropFileName: lop.dropFileName || '',
        hasRekonEvidence: Boolean(lop.rekonFileName),
        rekonFileName: lop.rekonFileName || ''
      };
      if (lop.lopUid) map.set(String(lop.lopUid), info);
      if (lop.wbs) map.set(String(lop.wbs).trim().toUpperCase(), info);
    }
  }
  return map;
}

function mergeUtAbdRow(penetapan, kesanggupan, pesanan, saved = null, opts = {}) {
  const penId = normalizePenetapanId(penetapan.id);
  const pesananId = formatOspFoId('pesanan', penId);
  const kesanggupanId = formatOspFoId('kesanggupan', penId);
  const batchIndex = saved
    ? Math.max(1, Math.floor(Number(saved.batchIndex) || 1))
    : Math.max(1, Math.floor(Number(opts.batchIndex) || 1));
  const id = saved ? normalizeUtAbdId(saved.id) : normalizeUtAbdId(opts.virtualId || formatOspFoId('ujiTerima', penId));
  const parentUtId = saved?.parentUtId
    ? normalizeUtAbdId(saved.parentUtId)
    : opts.parentUtId
      ? normalizeUtAbdId(opts.parentUtId)
      : '';
  const deliveryDateIso = saved?.deliveryDateIso || resolveDeliveryDateIso(pesanan, penetapan);
  const lopItems = saved
    ? (Array.isArray(saved.lopItems) && saved.lopItems.length
        ? saved.lopItems
        : buildInitialLopItems(penetapan, []))
    : Array.isArray(opts.virtualLops)
      ? opts.virtualLops
      : buildInitialLopItems(penetapan, []);
  const grouping = computeUtAbdGrouping(lopItems, deliveryDateIso, saved?.bautNumbersByDate || {});
  const hasParsialOrSibling = Boolean(opts.hasSibling) || grouping.parsialLops.length > 0;
  const jenisTagihan = opts.jenisTagihanOverride || formatJenisTagihan(batchIndex, hasParsialOrSibling);

  const base = {
    id,
    rowKey: id,
    penetapanId: penId,
    pesananId,
    kesanggupanId,
    batchIndex,
    parentUtId,
    jenisTagihan,
    poId: pesanan?.poId || saved?.pesananSnapshot?.poId || '',
    nomorPesanan: pesanan?.nomorPesanan || saved?.pesananSnapshot?.nomorPesanan || '-',
    tanggalPesanan: pesanan?.tanggalPesanan || saved?.pesananSnapshot?.tanggalPesanan || '',
    mitra: penetapan.mitra || '-',
    namaPekerjaan: penetapan.namaPekerjaan || '-',
    branch: penetapan.branch || '-',
    deliveryDate: deliveryDateIso,
    totalLopCount: grouping.allLops.length
  };

  if (!saved) {
    return {
      ...base,
      groupCount: 0,
      utLopCount: grouping.allLops.length,
      parsialCount: 0,
      dropCount: 0,
      bautNumbers: [],
      nomorBaAbd: '',
      baAbdDateIso: '',
      parsialLops: [],
      dropLops: [],
      eligibleLopUids: grouping.allLops.map((l) => l.lopUid),
      status: 'Create UT & ABD',
      createdAt: null,
      updatedAt: null,
      cancelledAt: null,
      hasSavedRecord: false
    };
  }

  return {
    ...base,
    groupCount: grouping.groups.length,
    utLopCount: grouping.utLops.length,
    parsialCount: grouping.parsialLops.length,
    dropCount: grouping.dropLops.length,
    bautNumbers: grouping.groups.map((g) => g.nomorBaut).filter(Boolean),
    nomorBaAbd: String(saved.nomorBaAbd || '').trim(),
    baAbdDateIso: saved.baAbdDateIso || grouping.baAbdDateIso,
    parsialLops: grouping.parsialLops.map((l) => ({ wbs: l.wbs, displayName: l.displayName, lopUid: l.lopUid })),
    dropLops: grouping.dropLops.map((l) => ({ wbs: l.wbs, displayName: l.displayName, lopUid: l.lopUid })),
    eligibleLopUids: Array.isArray(saved.eligibleLopUids) && saved.eligibleLopUids.length
      ? saved.eligibleLopUids
      : grouping.allLops.map((l) => l.lopUid),
    status: UT_ABD_STATUSES.includes(saved.status) ? saved.status : 'Draft UT & ABD',
    createdAt: saved.createdAt || null,
    updatedAt: saved.updatedAt || null,
    cancelledAt: saved.cancelledAt || null,
    hasSavedRecord: true
  };
}

export function buildUtAbdRows(penetapanList, kesanggupanList, pesananList, utAbdList) {
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const ksgList = Array.isArray(kesanggupanList) ? kesanggupanList : [];
  const psnList = Array.isArray(pesananList) ? pesananList : [];
  const utList = Array.isArray(utAbdList) ? utAbdList : [];

  const penMap = new Map(penList.map((p) => [normalizePenetapanId(p.id), p]));
  const ksgMap = new Map(ksgList.map((k) => [normalizePenetapanId(k.penetapanId), k]));
  const psnMap = new Map(psnList.map((p) => [normalizePenetapanId(p.penetapanId), p]));

  const usedSeqs = new Set();
  const batchesByPen = new Map();
  for (const saved of utList) {
    const normId = normalizeUtAbdId(saved.id);
    const seq = extractOspFoSeq(normId);
    if (seq !== null) usedSeqs.add(seq);
    const penId = normalizePenetapanId(saved.penetapanId);
    if (!batchesByPen.has(penId)) batchesByPen.set(penId, []);
    batchesByPen.get(penId).push(saved);
  }

  let maxUsedSeq = usedSeqs.size ? Math.max(...usedSeqs) : 0;
  const allocateVirtualUtId = (preferredPenId = null) => {
    if (preferredPenId) {
      const prefSeq = extractOspFoSeq(preferredPenId);
      if (prefSeq !== null && !usedSeqs.has(prefSeq)) {
        usedSeqs.add(prefSeq);
        if (prefSeq > maxUsedSeq) maxUsedSeq = prefSeq;
        return formatOspFoId('ujiTerima', prefSeq);
      }
    }
    maxUsedSeq += 1;
    while (usedSeqs.has(maxUsedSeq)) maxUsedSeq += 1;
    usedSeqs.add(maxUsedSeq);
    return formatOspFoId('ujiTerima', maxUsedSeq);
  };

  const rows = [];
  const handledPenIds = new Set();

  for (const [penId, savedBatches] of batchesByPen.entries()) {
    handledPenIds.add(penId);
    const activeBatches = savedBatches
      .filter((u) => u.status !== 'Cancel')
      .sort((a, b) => (Number(a.batchIndex) || 1) - (Number(b.batchIndex) || 1));
    const hasMultiple = activeBatches.length > 1;
    const psn = psnMap.get(penId) || null;
    const ksg = ksgMap.get(penId) || psn?.kesanggupanSnapshot || null;

    for (const saved of savedBatches) {
      const rowPsn = psn || saved.pesananSnapshot || null;
      const rowKsg = ksg || saved.kesanggupanSnapshot || rowPsn?.kesanggupanSnapshot || null;
      const pen = penMap.get(penId) || saved.penetapanSnapshot || rowPsn?.penetapanSnapshot || rowKsg?.penetapanSnapshot || null;
      if (!pen) continue;
      rows.push(mergeUtAbdRow(pen, rowKsg, rowPsn, saved, { hasSibling: hasMultiple }));
    }

    if (activeBatches.length > 0 && psn?.status === 'Done') {
      const lastBatch = activeBatches[activeBatches.length - 1];
      const lastBatchIdx = Math.max(1, Math.floor(Number(lastBatch.batchIndex) || 1));
      const pen = penMap.get(penId) || lastBatch.penetapanSnapshot || psn.penetapanSnapshot || ksg?.penetapanSnapshot || null;
      if (pen && lastBatch.status === 'Done') {
        const lastGrp = computeUtAbdGrouping(
          lastBatch.lopItems || [],
          lastBatch.deliveryDateIso || resolveDeliveryDateIso(psn, pen),
          lastBatch.bautNumbersByDate || {}
        );
        if (lastGrp.parsialLops.length > 0) {
          const nextBatchIdx = lastBatchIdx + 1;
          const batchSuppKey = `${penId}::B${nextBatchIdx}`;
          if (!isStageRowSuppressed('ut-abd', penId) && !isStageRowSuppressed('ut-abd', batchSuppKey)) {
            const ctx = buildBatchLopContext(pen, activeBatches, { batchIndex: nextBatchIdx });
            if (ctx.editableLops.length > 0) {
              rows.push(
                mergeUtAbdRow(pen, ksg, psn, null, {
                  virtualId: allocateVirtualUtId(),
                  batchIndex: nextBatchIdx,
                  parentUtId: lastBatch.id,
                  virtualLops: ctx.editableLops,
                  hasSibling: true,
                  jenisTagihanOverride: `PARSIAL ${nextBatchIdx}`
                })
              );
            }
          }
        }
      }
    }
  }

  for (const psn of psnList) {
    if (psn.status !== 'Done') continue;
    const penId = normalizePenetapanId(psn.penetapanId);
    if (handledPenIds.has(penId)) continue;
    if (isStageRowSuppressed('ut-abd', penId)) continue;
    const ksg = ksgMap.get(penId) || psn.kesanggupanSnapshot || null;
    const pen = penMap.get(penId) || psn.penetapanSnapshot || ksg?.penetapanSnapshot || null;
    if (!pen) continue;
    handledPenIds.add(penId);
    rows.push(
      mergeUtAbdRow(pen, ksg, psn, null, {
        virtualId: allocateVirtualUtId(penId),
        batchIndex: 1,
        hasSibling: false
      })
    );
  }

  rows.sort(compareOspFoWorkflowRows);
  return rows;
}
