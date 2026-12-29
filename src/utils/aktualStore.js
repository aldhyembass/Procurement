import {
  compareOspFoIds,
  compareOspFoWorkflowRows,
  formatOspFoId,
  isStageRowSuppressed,
  normalizeAktualId,
  normalizePenetapanId,
  normalizeUtAbdId
} from './ospFoIds.js';
import {
  buildKhsDesignatorIndex,
  findKhsSheet,
  PPN_RATE,
  resolveRecordPaket
} from './penetapanStore.js';
import { formatLopDisplayName } from './ospFoValidation.js';
import { computeUtAbdGrouping, LOP_UT_STATUS, normalizeLopUtStatus, resolveDeliveryDateIso } from './utAbdStore.js';

const STORAGE_KEY = 'procurement-ospfo-aktual-v1';
const IDB_NAME = 'procurement-aktual-files-db';
const IDB_STORE = 'boqUtDocs';
const MAX_BOQ_DOC_BYTES = 25 * 1024 * 1024;

export const AKTUAL_STATUSES = [
  'Create Aktual',
  'Draft Aktual',
  'Done',
  'Cancel'
];

export const AKTUAL_LOP_MODES = Object.freeze({
  ACTIVE: 'active',
  DROP: 'drop',
  PARSIAL: 'parsial',
  PRIOR_BATCH: 'prior-batch'
});

const IMAGE_MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

let memoryAktual = null;
const memoryBoqDocs = new Map();

function makeDocKey(utId, lopUid) {
  return `${normalizeUtAbdId(utId)}::${String(lopUid || '').trim()}`;
}

function openBoqDocDb() {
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

export function validateAktualBoqFile(file) {
  if (!file) {
    return { ok: false, kind: '', mimeType: '', error: 'Pilih file PDF atau gambar BOQ UT terlebih dahulu.' };
  }
  const name = String(file.name || '').trim().toLowerCase();
  const rawMime = String(file.type || '').trim().toLowerCase();
  const size = Number(file.size) || 0;

  if (size <= 0) {
    return { ok: false, kind: '', mimeType: '', error: 'File BOQ UT kosong atau tidak terbaca.' };
  }
  if (size > MAX_BOQ_DOC_BYTES) {
    return { ok: false, kind: '', mimeType: '', error: 'Ukuran file BOQ UT melebihi batas maksimal 25 MB.' };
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
    error: 'Format BOQ UT harus berupa PDF atau gambar (PNG, JPG, WEBP, GIF).'
  };
}

export async function saveAktualBoqDoc(utId, penetapanId, lopUid, arrayBuffer, meta = {}) {
  const normUt = normalizeUtAbdId(utId);
  const normPen = normalizePenetapanId(penetapanId);
  const fileKey = makeDocKey(normUt, lopUid);
  const bytes = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.slice().buffer
    : arrayBuffer.slice(0);
  const fileName = String(meta.fileName || 'BOQ_UT.pdf');
  const mimeType = String(meta.mimeType || 'application/pdf');
  const kind = meta.kind === 'image' || mimeType.startsWith('image/') ? 'image' : 'pdf';
  const entry = {
    fileKey,
    utId: normUt,
    penetapanId: normPen,
    lopUid: String(lopUid || '').trim(),
    fileName,
    size: bytes.byteLength,
    mimeType,
    kind,
    savedAt: new Date().toISOString(),
    buffer: bytes
  };
  memoryBoqDocs.set(fileKey, entry);

  try {
    const db = await openBoqDocDb();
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

export async function getAktualBoqDocEntry(utId, lopUid) {
  const fileKey = makeDocKey(utId, lopUid);
  if (memoryBoqDocs.has(fileKey)) {
    return memoryBoqDocs.get(fileKey);
  }
  try {
    const db = await openBoqDocDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fileKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) memoryBoqDocs.set(fileKey, record);
    return record;
  } catch {
    return null;
  }
}

export async function deleteAktualBoqDocsForUt(utId) {
  const normUt = normalizeUtAbdId(utId);
  const prefix = `${normUt}::`;
  for (const key of [...memoryBoqDocs.keys()]) {
    if (key.startsWith(prefix)) memoryBoqDocs.delete(key);
  }
  try {
    const db = await openBoqDocDb();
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

export async function deleteAllAktualBoqDocsForPenetapan(penetapanId) {
  const normPen = normalizePenetapanId(penetapanId);
  for (const [key, entry] of [...memoryBoqDocs.entries()]) {
    if (normalizePenetapanId(entry?.penetapanId) === normPen) {
      memoryBoqDocs.delete(key);
    }
  }
  try {
    const db = await openBoqDocDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        for (const item of req.result || []) {
          if (normalizePenetapanId(item?.penetapanId) === normPen) {
            store.delete(item.fileKey);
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

export function resolveLopSto(lok, branch) {
  const rawSto = String(lok?.sto || '').trim();
  if (rawSto && rawSto !== '-') return rawSto.toUpperCase();
  const rawBranch = String(branch || '').trim();
  return rawBranch ? rawBranch.toUpperCase() : '-';
}

function parseQtyValue(raw) {
  if (raw === '' || raw === null || raw === undefined) return '';
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return '';
  return Math.round(num * 100) / 100;
}

function findSpItemsForLok(lok) {
  if (Array.isArray(lok?.boq) && lok.boq.length) return lok.boq;
  if (Array.isArray(lok?.items) && lok.items.length) return lok.items;
  return [];
}

export function buildInitialAktualLops({ penetapan, utAbd, utAbdList = [], existingLops = [], khsData = null } = {}) {
  const penLokasi = Array.isArray(penetapan?.lokasi) ? penetapan.lokasi : [];
  const penId = normalizePenetapanId(penetapan?.id || utAbd?.penetapanId);
  const currentUtBatch = Math.max(1, Math.floor(Number(utAbd?.batchIndex) || 1));
  const branch = penetapan?.branch || '';

  const sheet = findKhsSheet(khsData, penetapan?.khsId);
  const khsIndex = buildKhsDesignatorIndex(sheet);

  const curUtMap = new Map();
  for (const l of Array.isArray(utAbd?.lopItems) ? utAbd.lopItems : []) {
    if (l?.lopUid) curUtMap.set(String(l.lopUid), l);
  }

  const priorBatchMap = new Map();
  for (const other of Array.isArray(utAbdList) ? utAbdList : []) {
    if (!other || other.status === 'Cancel') continue;
    if (normalizePenetapanId(other.penetapanId) !== penId) continue;
    const bIdx = Math.max(1, Math.floor(Number(other.batchIndex) || 1));
    if (bIdx >= currentUtBatch) continue;
    for (const l of Array.isArray(other.lopItems) ? other.lopItems : []) {
      const st = normalizeLopUtStatus(l?.status);
      if (st === LOP_UT_STATUS.UT || st === LOP_UT_STATUS.DROP) {
        priorBatchMap.set(String(l.lopUid), {
          batchIndex: bIdx,
          utId: normalizeUtAbdId(other.id),
          label: other.jenisTagihan || `PARSIAL ${bIdx}`,
          status: st
        });
      }
    }
  }

  const prevByUid = new Map();
  for (const prev of Array.isArray(existingLops) ? existingLops : []) {
    if (prev?.lopUid) prevByUid.set(String(prev.lopUid), prev);
  }

  const deliveryDateIso = utAbd?.deliveryDateIso || penetapan?.tanggalAkhir || '';
  const grouping = computeUtAbdGrouping(utAbd?.lopItems || [], deliveryDateIso, utAbd?.bautNumbersByDate || {});
  const utDateByUid = new Map();
  for (const grp of grouping.groups) {
    for (const lop of grp.lops) {
      utDateByUid.set(lop.lopUid, { utDateIso: grp.utDateIso, delayDays: grp.delayDays });
    }
  }

  const result = [];
  penLokasi.forEach((lok, idx) => {
    const wbs = String(lok?.wbs || '').trim();
    if (!wbs) return;
    const lopUid = String(lok.uid || `lok-${idx + 1}`);
    const siteId = String(lok.siteId || '').trim();
    const namaLop = String(lok.namaLop || '-').replace(/\s+/g, ' ').trim() || '-';
    const displayName = formatLopDisplayName(namaLop, siteId).replace(/\s+/g, ' ').trim() || namaLop;
    const sto = resolveLopSto(lok, branch);
    const prev = prevByUid.get(lopUid) || null;
    const curUt = curUtMap.get(lopUid) || null;
    const prior = priorBatchMap.get(lopUid) || null;

    let lopMode = AKTUAL_LOP_MODES.ACTIVE;
    let priorBatchLabel = '';
    if (curUt) {
      const st = normalizeLopUtStatus(curUt.status);
      if (st === LOP_UT_STATUS.DROP) lopMode = AKTUAL_LOP_MODES.DROP;
      else if (st === LOP_UT_STATUS.PARSIAL) lopMode = AKTUAL_LOP_MODES.PARSIAL;
      else lopMode = AKTUAL_LOP_MODES.ACTIVE;
    } else if (prior) {
      lopMode = AKTUAL_LOP_MODES.PRIOR_BATCH;
      priorBatchLabel = `${prior.label} (${prior.utId})`;
    } else {
      lopMode = AKTUAL_LOP_MODES.PRIOR_BATCH;
      priorBatchLabel = 'Batch sebelumnya';
    }

    const spRows = findSpItemsForLok(lok);
    const prevItems = Array.isArray(prev?.items) ? prev.items : [];
    const prevItemByKey = new Map();
    for (const pi of prevItems) {
      const key = String(pi?.designator || '').trim().toUpperCase();
      if (key) prevItemByKey.set(key, pi);
    }

    const seenKeys = new Set();
    const items = [];
    for (const sp of spRows) {
      const rawDes = String(sp?.designator || '').trim();
      if (!rawDes) continue;
      const key = rawDes.toUpperCase();
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const spQtyNum = Number(sp.qty);
      const spQty = Number.isFinite(spQtyNum) && spQtyNum > 0 ? spQtyNum : 0;
      const prevMatch = prevItemByKey.get(key) || null;
      const khsItem = khsIndex.get(key) || null;

      let aktualQty = '';
      if (lopMode === AKTUAL_LOP_MODES.DROP || lopMode === AKTUAL_LOP_MODES.PARSIAL || lopMode === AKTUAL_LOP_MODES.PRIOR_BATCH) {
        aktualQty = 0;
      } else if (prevMatch && prevMatch.aktualQty !== '' && prevMatch.aktualQty !== null && prevMatch.aktualQty !== undefined) {
        aktualQty = parseQtyValue(prevMatch.aktualQty);
      }

      items.push({
        designator: khsItem?.designator || rawDes,
        spQty,
        aktualQty,
        useMaterial: Boolean(sp.useMaterial ?? prevMatch?.useMaterial),
        isAdded: false
      });
    }

    for (const pi of prevItems) {
      if (!pi?.isAdded) continue;
      const rawDes = String(pi.designator || '').trim();
      if (!rawDes) continue;
      const key = rawDes.toUpperCase();
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const khsItem = khsIndex.get(key) || null;
      items.push({
        designator: khsItem?.designator || rawDes,
        spQty: 0,
        aktualQty: lopMode === AKTUAL_LOP_MODES.ACTIVE ? parseQtyValue(pi.aktualQty) : 0,
        useMaterial: Boolean(pi.useMaterial),
        isAdded: true
      });
    }

    const utTiming = utDateByUid.get(lopUid) || null;
    result.push({
      lopUid,
      wbs,
      pid: String(lok.pid || '-').trim() || '-',
      namaLop,
      siteId,
      displayName,
      sto,
      lopMode,
      priorBatchLabel,
      delayDays: utTiming ? utTiming.delayDays : Number(curUt?.delayDays) || 0,
      utDateIso: utTiming ? utTiming.utDateIso : '',
      items,
      boqDocFileName: String(prev?.boqDocFileName || ''),
      boqDocKind: String(prev?.boqDocKind || ''),
      boqDocMime: String(prev?.boqDocMime || ''),
      boqDocSize: Number(prev?.boqDocSize) || 0,
      boqDocSource: String(prev?.boqDocSource || ''),
      ocrSummary: prev?.ocrSummary || null
    });
  });

  return result;
}

export function computeAktualReconciliation({ penetapan, pesanan, utAbd, aktualLops = [], khsData = null } = {}) {
  const sheet = findKhsSheet(khsData, penetapan?.khsId);
  const paket = resolveRecordPaket(penetapan || {}, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const deliveryDateIso = utAbd?.deliveryDateIso || resolveDeliveryDateIso(pesanan, penetapan);
  const branch = penetapan?.branch || '';

  const lopResults = [];
  const billedLops = [];
  const priorBilledLops = [];
  const unbilledParsialLops = [];
  const consolidatedMap = new Map();

  const totalSp = { mat: 0, jasa: 0, total: 0 };
  const totalRekon = { mat: 0, jasa: 0, total: 0 };
  const totalTambah = { mat: 0, jasa: 0, total: 0 };
  const totalKurang = { mat: 0, jasa: 0, total: 0 };

  (Array.isArray(aktualLops) ? aktualLops : []).forEach((lop, lopIdx) => {
    const lopMode = lop?.lopMode || AKTUAL_LOP_MODES.ACTIVE;
    const isInScope = lopMode === AKTUAL_LOP_MODES.ACTIVE || lopMode === AKTUAL_LOP_MODES.DROP;
    const sp = { mat: 0, jasa: 0, total: 0 };
    const rekon = { mat: 0, jasa: 0, total: 0 };
    const tambah = { mat: 0, jasa: 0, total: 0 };
    const kurang = { mat: 0, jasa: 0, total: 0 };
    let missingCount = 0;

    const computedItems = (Array.isArray(lop?.items) ? lop.items : []).map((raw) => {
      const desRaw = String(raw?.designator || '').trim();
      const desKey = desRaw.toUpperCase();
      const khsItem = desKey ? khsIndex.get(desKey) || null : null;
      const prices = khsItem?.prices?.[paket] || { material: null, jasa: null };
      const rawMaterial = prices.material ?? null;
      const rawJasa = prices.jasa ?? null;
      const useMaterial = Boolean(raw?.useMaterial);
      const unitMat = useMaterial && rawMaterial !== null ? rawMaterial : 0;
      const unitJasa = rawJasa !== null ? rawJasa : 0;
      const spQty = Math.max(0, Number(raw?.spQty) || 0);
      const hasInput =
        lopMode !== AKTUAL_LOP_MODES.ACTIVE ||
        (raw?.aktualQty !== '' && raw?.aktualQty !== null && raw?.aktualQty !== undefined && Number.isFinite(Number(raw.aktualQty)));
      if (lopMode === AKTUAL_LOP_MODES.ACTIVE && !hasInput) {
        missingCount += 1;
      }
      const aktualQty =
        lopMode === AKTUAL_LOP_MODES.ACTIVE
          ? (hasInput ? Math.max(0, Number(raw.aktualQty) || 0) : 0)
          : 0;
      const tambahQty = isInScope && hasInput ? Math.max(0, Math.round((aktualQty - spQty) * 100) / 100) : 0;
      const kurangQty = isInScope && hasInput ? Math.max(0, Math.round((spQty - aktualQty) * 100) / 100) : 0;

      const spMat = Math.round(unitMat * spQty);
      const spJasa = Math.round(unitJasa * spQty);
      const aktMat = Math.round(unitMat * aktualQty);
      const aktJasa = Math.round(unitJasa * aktualQty);
      const tbMat = Math.round(unitMat * tambahQty);
      const tbJasa = Math.round(unitJasa * tambahQty);
      const krMat = Math.round(unitMat * kurangQty);
      const krJasa = Math.round(unitJasa * kurangQty);

      if (isInScope) {
        sp.mat += spMat;
        sp.jasa += spJasa;
        rekon.mat += aktMat;
        rekon.jasa += aktJasa;
        tambah.mat += tbMat;
        tambah.jasa += tbJasa;
        kurang.mat += krMat;
        kurang.jasa += krJasa;

        if (spQty > 0 || aktualQty > 0 || raw?.isAdded) {
          if (!consolidatedMap.has(desKey)) {
            consolidatedMap.set(desKey, {
              designator: khsItem?.designator || desRaw,
              uraian: khsItem?.uraian || '-',
              satuan: khsItem?.satuan || '-',
              kategori: khsItem?.jenis || khsItem?.kategori || 'KABEL & PENYAMBUNGAN',
              hargaMat: unitMat,
              hargaJasa: unitJasa,
              qtyByLop: {},
              totalSp: 0,
              totalAktual: 0,
              totalTambah: 0,
              totalKurang: 0
            });
          }
          const entry = consolidatedMap.get(desKey);
          entry.qtyByLop[lop.lopUid] = { sp: spQty, aktual: aktualQty, tambah: tambahQty, kurang: kurangQty };
          entry.totalSp += spQty;
          entry.totalAktual += aktualQty;
          entry.totalTambah += tambahQty;
          entry.totalKurang += kurangQty;
        }
      }

      return {
        ...raw,
        matched: Boolean(khsItem),
        designator: khsItem?.designator || desRaw,
        uraian: khsItem?.uraian || '-',
        satuan: khsItem?.satuan || '-',
        rawMaterial,
        unitMat,
        unitJasa,
        spQty,
        aktualQty: hasInput ? aktualQty : '',
        hasInput,
        tambahQty,
        kurangQty,
        spMat,
        spJasa,
        spTotal: spMat + spJasa,
        aktMat,
        aktJasa,
        aktTotal: aktMat + aktJasa,
        tbMat,
        tbJasa,
        tbTotal: tbMat + tbJasa,
        krMat,
        krJasa,
        krTotal: krMat + krJasa
      };
    });

    sp.total = sp.mat + sp.jasa;
    rekon.total = rekon.mat + rekon.jasa;
    tambah.total = tambah.mat + tambah.jasa;
    kurang.total = kurang.mat + kurang.jasa;

    const lopSummary = {
      lopIdx,
      lopUid: lop.lopUid,
      wbs: lop.wbs,
      pid: lop.pid || '-',
      namaLop: lop.namaLop || '-',
      siteId: lop.siteId || '',
      displayName: lop.displayName || formatLopDisplayName(lop.namaLop, lop.siteId),
      sto: lop.sto || resolveLopSto(lop, branch),
      lopMode,
      priorBatchLabel: lop.priorBatchLabel || '',
      delayDays: Number(lop.delayDays) || 0,
      utDateIso: lop.utDateIso || '',
      tocIso: deliveryDateIso,
      isInScope,
      missingCount,
      sp,
      rekon,
      tambah,
      kurang,
      items: computedItems
    };

    lopResults.push(lopSummary);
    if (isInScope) {
      totalSp.mat += sp.mat;
      totalSp.jasa += sp.jasa;
      totalRekon.mat += rekon.mat;
      totalRekon.jasa += rekon.jasa;
      totalTambah.mat += tambah.mat;
      totalTambah.jasa += tambah.jasa;
      totalKurang.mat += kurang.mat;
      totalKurang.jasa += kurang.jasa;
      billedLops.push(lopSummary);
    } else if (lopMode === AKTUAL_LOP_MODES.PRIOR_BATCH) {
      priorBilledLops.push(lopSummary);
    } else if (lopMode === AKTUAL_LOP_MODES.PARSIAL) {
      unbilledParsialLops.push(lopSummary);
    }
  });

  totalSp.total = totalSp.mat + totalSp.jasa;
  totalRekon.total = totalRekon.mat + totalRekon.jasa;
  totalTambah.total = totalTambah.mat + totalTambah.jasa;
  totalKurang.total = totalKurang.mat + totalKurang.jasa;

  const ppn = Math.round(totalRekon.total * PPN_RATE);
  const grandTotal = totalRekon.total + ppn;
  const consolidatedItems = [...consolidatedMap.values()].sort((a, b) =>
    a.designator.localeCompare(b.designator)
  );

  return {
    paket,
    khsSheetId: sheet?.id || penetapan?.khsId || '',
    deliveryDateIso,
    lopResults,
    billedLops,
    priorBilledLops,
    unbilledParsialLops,
    consolidatedItems,
    totalSp,
    totalRekon,
    totalTambah,
    totalKurang,
    ppn,
    grandTotal,
    pembulatanChecks: {
      sp: totalSp.mat + totalSp.jasa === totalSp.total,
      rekon: totalRekon.mat + totalRekon.jasa === totalRekon.total,
      tambah: totalTambah.mat + totalTambah.jasa === totalTambah.total,
      kurang: totalKurang.mat + totalKurang.jasa === totalKurang.total,
      balance: totalSp.total + totalTambah.total - totalKurang.total === totalRekon.total
    }
  };
}

function normalizeAktualRecord(item) {
  const utId = normalizeUtAbdId(item.utId || item.id);
  const penetapanId = normalizePenetapanId(item.penetapanId || utId);
  const id = normalizeAktualId(item.id || formatOspFoId('aktual', utId));
  const pesananId = formatOspFoId('pesanan', penetapanId);
  const kesanggupanId = formatOspFoId('kesanggupan', penetapanId);
  const jenisTagihan = String(item.jenisTagihan || 'PENUH').trim().toUpperCase();
  const changed =
    String(item.id) !== id ||
    String(item.utId || '') !== utId ||
    String(item.penetapanId || '') !== penetapanId ||
    String(item.pesananId || '') !== pesananId ||
    String(item.kesanggupanId || '') !== kesanggupanId;
  return {
    normalized: {
      ...item,
      id,
      utId,
      penetapanId,
      pesananId,
      kesanggupanId,
      jenisTagihan
    },
    changed
  };
}

export function loadAktualList() {
  if (memoryAktual !== null) {
    return memoryAktual.map((item) => ({ ...item }));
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
        .filter((item) => item && (item.utId || item.id))
        .map((item) => {
          const { normalized, changed } = normalizeAktualRecord(item);
          if (changed) migrated = true;
          return normalized;
        })
    : [];
  memoryAktual = list.map((item) => ({ ...item }));
  if (migrated) {
    saveAktualList(memoryAktual);
  }
  return memoryAktual.map((item) => ({ ...item }));
}

export function saveAktualList(list) {
  memoryAktual = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryAktual));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function upsertAktual(list, record) {
  const current = Array.isArray(list) ? [...list] : [];
  const utId = normalizeUtAbdId(record.utId || record.id);
  const penId = normalizePenetapanId(record.penetapanId || utId);
  const akId = formatOspFoId('aktual', utId);
  const nextRecord = {
    ...record,
    id: akId,
    utId,
    penetapanId: penId,
    pesananId: formatOspFoId('pesanan', penId),
    kesanggupanId: formatOspFoId('kesanggupan', penId),
    jenisTagihan: String(record.jenisTagihan || 'PENUH').trim().toUpperCase()
  };

  const idx = current.findIndex((item) => normalizeUtAbdId(item.utId) === utId);
  if (idx !== -1) {
    current[idx] = nextRecord;
  } else {
    current.push(nextRecord);
  }
  current.sort((a, b) => compareOspFoIds(a.id, b.id));
  const { persisted } = saveAktualList(current);
  return { list: current, record: nextRecord, persisted };
}

export function cancelAktualById(list, aktualIdOrUtId) {
  const current = Array.isArray(list) ? [...list] : [];
  const targetUt = normalizeUtAbdId(aktualIdOrUtId);
  const idx = current.findIndex(
    (item) => normalizeUtAbdId(item.utId) === targetUt || normalizeAktualId(item.id) === normalizeAktualId(aktualIdOrUtId)
  );
  if (idx === -1) {
    return { list: current, record: null, persisted: true };
  }
  const existing = current[idx];
  const now = new Date().toISOString();
  const updated = {
    ...existing,
    status: 'Cancel',
    cancelledAt: now,
    updatedAt: now
  };
  current[idx] = updated;
  const { persisted } = saveAktualList(current);
  return { list: current, record: updated, persisted };
}

function mergeAktualRow(penetapan, kesanggupan, pesanan, utAbd, saved = null) {
  const utId = normalizeUtAbdId(utAbd?.id || saved?.utId);
  const penId = normalizePenetapanId(penetapan?.id || utAbd?.penetapanId || saved?.penetapanId);
  const id = formatOspFoId('aktual', utId);
  const pesananId = formatOspFoId('pesanan', penId);
  const kesanggupanId = formatOspFoId('kesanggupan', penId);
  const jenisTagihan = String(utAbd?.jenisTagihan || saved?.jenisTagihan || 'PENUH').trim().toUpperCase();
  const batchIndex = Math.max(1, Math.floor(Number(utAbd?.batchIndex || saved?.batchIndex) || 1));
  const deliveryDate = utAbd?.deliveryDateIso || saved?.deliveryDateIso || resolveDeliveryDateIso(pesanan, penetapan);

  const base = {
    id,
    utId,
    penetapanId: penId,
    pesananId,
    kesanggupanId,
    batchIndex,
    jenisTagihan,
    poId: pesanan?.poId || saved?.pesananSnapshot?.poId || '',
    nomorPesanan: pesanan?.nomorPesanan || saved?.pesananSnapshot?.nomorPesanan || '-',
    tanggalPesanan: pesanan?.tanggalPesanan || saved?.pesananSnapshot?.tanggalPesanan || '',
    mitra: penetapan?.mitra || '-',
    namaPekerjaan: penetapan?.namaPekerjaan || '-',
    branch: penetapan?.branch || '-',
    deliveryDate,
    baAbdDateIso: utAbd?.baAbdDateIso || saved?.baAbdDateIso || '',
    nomorBaAbd: utAbd?.nomorBaAbd || ''
  };

  if (!saved) {
    return {
      ...base,
      tanggalRekon: '',
      nilaiSp: Number(pesanan?.nilaiPo) || Number(penetapan?.nilaiTotal) || 0,
      nilaiRekon: 0,
      nilaiTambah: 0,
      nilaiKurang: 0,
      status: 'Create Aktual',
      createdAt: null,
      updatedAt: null,
      cancelledAt: null,
      hasSavedRecord: false
    };
  }

  return {
    ...base,
    tanggalRekon: saved.tanggalRekon || '',
    nilaiSp: Number(saved.nilaiSp) || 0,
    nilaiRekon: Number(saved.nilaiRekon) || 0,
    nilaiTambah: Number(saved.nilaiTambah) || 0,
    nilaiKurang: Number(saved.nilaiKurang) || 0,
    status: AKTUAL_STATUSES.includes(saved.status) ? saved.status : 'Draft Aktual',
    createdAt: saved.createdAt || null,
    updatedAt: saved.updatedAt || null,
    cancelledAt: saved.cancelledAt || null,
    hasSavedRecord: true
  };
}

export function buildAktualRows(penetapanList, kesanggupanList, pesananList, utAbdList, aktualList) {
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const ksgList = Array.isArray(kesanggupanList) ? kesanggupanList : [];
  const psnList = Array.isArray(pesananList) ? pesananList : [];
  const utList = Array.isArray(utAbdList) ? utAbdList : [];
  const aktList = Array.isArray(aktualList) ? aktualList : [];

  const penMap = new Map(penList.map((p) => [normalizePenetapanId(p.id), p]));
  const ksgMap = new Map(ksgList.map((k) => [normalizePenetapanId(k.penetapanId), k]));
  const psnMap = new Map(psnList.map((p) => [normalizePenetapanId(p.penetapanId), p]));
  const utMap = new Map(utList.map((u) => [normalizeUtAbdId(u.id), u]));
  const aktByUt = new Map(aktList.map((a) => [normalizeUtAbdId(a.utId), a]));

  const seenUtIds = new Set();
  const rows = [];

  for (const ut of utList) {
    if (ut.status !== 'Done') continue;
    const utId = normalizeUtAbdId(ut.id);
    const saved = aktByUt.get(utId) || null;
    if (!saved && isStageRowSuppressed('aktual', utId)) continue;
    const penId = normalizePenetapanId(ut.penetapanId);
    const psn = psnMap.get(penId) || ut.pesananSnapshot || null;
    const ksg = ksgMap.get(penId) || ut.kesanggupanSnapshot || psn?.kesanggupanSnapshot || null;
    const pen = penMap.get(penId) || ut.penetapanSnapshot || psn?.penetapanSnapshot || ksg?.penetapanSnapshot || null;
    if (!pen) continue;
    seenUtIds.add(utId);
    rows.push(mergeAktualRow(pen, ksg, psn, ut, saved));
  }

  for (const saved of aktList) {
    const utId = normalizeUtAbdId(saved.utId);
    if (seenUtIds.has(utId)) continue;
    seenUtIds.add(utId);
    const penId = normalizePenetapanId(saved.penetapanId);
    const ut = utMap.get(utId) || saved.utAbdSnapshot || null;
    const psn = psnMap.get(penId) || saved.pesananSnapshot || ut?.pesananSnapshot || null;
    const ksg = ksgMap.get(penId) || saved.kesanggupanSnapshot || psn?.kesanggupanSnapshot || null;
    const pen = penMap.get(penId) || saved.penetapanSnapshot || ut?.penetapanSnapshot || psn?.penetapanSnapshot || null;
    if (pen) rows.push(mergeAktualRow(pen, ksg, psn, ut, saved));
  }

  rows.sort(compareOspFoWorkflowRows);
  return rows;
}
