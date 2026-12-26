const OVERRIDES_KEY = 'procurement-mitra-overrides-v1';
const CUSTOM_KEY = 'procurement-mitra-custom-v1';
const DELETED_KEY = 'procurement-mitra-deleted-v1';
const DB_NAME = 'procurement-mitra-docs-v1';
const STORE_NAME = 'documents';
const MAX_PDF_BYTES = 25 * 1024 * 1024;

const PROVINCE_ALIASES = [
  [/sulawesi\s*selatan/i, 'Sulawesi Selatan'],
  [/sulawesi\s*utara/i, 'Sulawesi Utara'],
  [/sulawesi\s*tengah/i, 'Sulawesi Tengah'],
  [/sulawesi\s*tenggara/i, 'Sulawesi Tenggara'],
  [/sulawesi\s*barat/i, 'Sulawesi Barat'],
  [/gorontalo/i, 'Gorontalo'],
  [/maluku\s*utara/i, 'Maluku Utara'],
  [/\bmaluku\b/i, 'Maluku'],
  [/papua\s*barat/i, 'Papua Barat'],
  [/\bpapua\b/i, 'Papua'],
  [/dki\s*jakarta|jakarta\s*(selatan|pusat|barat|utara|timur)/i, 'DKI Jakarta'],
  [/jawa\s*barat|bekasi|bandung|cirebon/i, 'Jawa Barat'],
  [/jawa\s*timur|surabaya|sidoarjo|lumajang/i, 'Jawa Timur'],
  [/jawa\s*tengah|semarang/i, 'Jawa Tengah'],
  [/\bbanten\b|tangerang/i, 'Banten'],
  [/\bbali\b|denpasar/i, 'Bali'],
  [/\bmakassar\b|parepare/i, 'Sulawesi Selatan'],
  [/\bmanado\b|minahasa/i, 'Sulawesi Utara'],
  [/\bpalu\b/i, 'Sulawesi Tengah'],
  [/\bkendari\b/i, 'Sulawesi Tenggara'],
  [/\bambon\b/i, 'Maluku'],
  [/\bternate\b/i, 'Maluku Utara'],
  [/\bjayapura\b/i, 'Papua']
];

const memoryOverrides = new Map();
let memoryCustom = null;
const memoryDeleted = new Set();
const memoryDocs = new Map();
const objectUrlCache = new Map();
let dbPromise = null;

export function mitraDocKeys(mitraId) {
  return {
    kontrak: `mitra:${mitraId}:kontrak`,
    sbujk: `mitra:${mitraId}:sbujk`,
    amd: (docId) => `mitra:${mitraId}:amd:${docId}`
  };
}

export function normalizeAmendments(list) {
  if (!Array.isArray(list)) return [];
  const used = new Set();
  return list.map((amd, idx) => {
    let docId = String(amd?.docId || `amd-${amd?.ke || idx + 1}`).trim() || `amd-${idx + 1}`;
    if (used.has(docId)) {
      let suffix = 2;
      while (used.has(`${docId}-${suffix}`)) {
        suffix += 1;
      }
      docId = `${docId}-${suffix}`;
    }
    used.add(docId);
    return {
      ke: idx + 1,
      docId,
      nomor: String(amd?.nomor ?? '').trim(),
      tanggal: String(amd?.tanggal ?? '').trim() || '-'
    };
  });
}

export function detectAreaFromAddress(address, fallbackArea = 'Lainnya') {
  const cleaned = String(address || '').replace(/[.,\s]+$/, '').trim();
  for (const [pattern, province] of PROVINCE_ALIASES) {
    if (pattern.test(cleaned)) return province;
  }
  return fallbackArea || 'Lainnya';
}

export function extractContractYear(tanggalKontrak, kontrak, fallbackYear = 'Lainnya') {
  const fromDate = String(tanggalKontrak || '').match(/\b(20\d{2})\b/);
  if (fromDate) return fromDate[1];
  const fromKontrak = String(kontrak || '').match(/\/\d{2}-(20\d{2})/);
  if (fromKontrak) return fromKontrak[1];
  return fallbackYear || 'Lainnya';
}

export function loadCustomMitra() {
  if (memoryCustom !== null) {
    return memoryCustom.map((item) => ({
      ...item,
      amandemen: normalizeAmendments(item.amandemen)
    }));
  }
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          ...item,
          amandemen: normalizeAmendments(item.amandemen)
        }));
      }
    }
  } catch {
    // Fall back to empty list when localStorage is unavailable.
  }
  return [];
}

function saveCustomMitraList(list) {
  memoryCustom = list.map((item) => ({
    ...item,
    amandemen: normalizeAmendments(item.amandemen)
  }));
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(memoryCustom));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function loadDeletedMitraIds() {
  const result = new Set();
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          const num = Number(id);
          if (Number.isFinite(num)) result.add(num);
        }
      }
    }
  } catch {
    // Fall back to in-memory set when localStorage is unavailable.
  }
  for (const id of memoryDeleted) {
    result.add(id);
  }
  return result;
}

function saveDeletedMitraIds(idSet) {
  memoryDeleted.clear();
  for (const id of idSet) {
    const num = Number(id);
    if (Number.isFinite(num)) memoryDeleted.add(num);
  }
  try {
    localStorage.setItem(DELETED_KEY, JSON.stringify([...memoryDeleted]));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function loadMitraOverrides() {
  const result = {};
  try {
    const raw = localStorage.getItem(OVERRIDES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.assign(result, parsed);
      }
    }
  } catch {
    // Fall back to in-memory overrides when localStorage is unavailable.
  }
  for (const [id, data] of memoryOverrides.entries()) {
    result[id] = data;
  }
  return result;
}

export function saveMitraOverride(mitra) {
  const payload = {
    nama: mitra.nama,
    pimpinan: mitra.pimpinan,
    jabatan: mitra.jabatan,
    alamat: mitra.alamat,
    area: mitra.area,
    jenisKontrak: mitra.jenisKontrak || 'OSP_FO',
    kontrak: mitra.kontrak,
    tanggalKontrak: mitra.tanggalKontrak,
    tahunKontrak: mitra.tahunKontrak,
    batchKontrak: mitra.batchKontrak,
    klasifikasiSbujk: mitra.klasifikasiSbujk,
    masaAkhirSbujk: mitra.masaAkhirSbujk,
    status: mitra.status,
    amandemen: normalizeAmendments(mitra.amandemen)
  };
  const numericId = Number(mitra.id);
  const customList = loadCustomMitra();
  const customIdx = customList.findIndex((item) => Number(item.id) === numericId);
  let customPersisted = true;
  if (customIdx !== -1) {
    customList[customIdx] = {
      ...customList[customIdx],
      ...payload,
      id: customList[customIdx].id
    };
    customPersisted = saveCustomMitraList(customList).persisted;
  }

  memoryOverrides.set(String(mitra.id), payload);
  try {
    const current = loadMitraOverrides();
    current[String(mitra.id)] = payload;
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(current));
    return { persisted: customPersisted };
  } catch {
    return { persisted: false };
  }
}

export function createMitraRecord(input, existingItems = []) {
  const customList = loadCustomMitra();
  const deletedSet = loadDeletedMitraIds();
  const maxId = Math.max(
    0,
    ...existingItems.map((item) => Number(item.id) || 0),
    ...customList.map((item) => Number(item.id) || 0),
    ...deletedSet
  );

  const nama = String(input.nama || '').trim();
  const alamat = String(input.alamat || '').trim();
  const jenisKontrak = String(input.jenisKontrak || '').trim() || 'OSP_FO';
  const kontrak = String(input.kontrak || '').trim();
  const tanggalKontrak = String(input.tanggalKontrak || '').trim();
  const tahunKontrak = extractContractYear(
    tanggalKontrak,
    kontrak,
    String(new Date().getFullYear())
  );

  const record = {
    id: maxId + 1,
    nama,
    status: input.status === 'Non Active' ? 'Non Active' : 'Active',
    pimpinan: String(input.pimpinan || '').trim() || null,
    jabatan: String(input.jabatan || '').trim() || null,
    alamat,
    area: String(input.area || '').trim() || detectAreaFromAddress(alamat, 'Lainnya'),
    kota: null,
    jenisKontrak,
    kontrak,
    tanggalKontrak,
    tahunKontrak,
    batchKontrak: `${jenisKontrak} - ${tahunKontrak}`,
    klasifikasiSbujk: String(input.klasifikasiSbujk || '').trim() || null,
    masaAkhirSbujk: String(input.masaAkhirSbujk || '').trim() || null,
    amandemen: normalizeAmendments(input.amandemen)
  };

  const nextCustom = [record, ...customList];
  const { persisted } = saveCustomMitraList(nextCustom);
  return { record, persisted };
}

export function recomputeMitraMeta(mitraData) {
  if (!mitraData || !Array.isArray(mitraData.items)) return;
  const items = mitraData.items;
  mitraData.meta.total = items.length;
  mitraData.meta.activeCount = items.filter((m) => m.status === 'Active').length;
  mitraData.meta.nonActiveCount = items.filter((m) => m.status === 'Non Active').length;
  mitraData.meta.areas = [...new Set(items.map((m) => m.area).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'id')
  );
  mitraData.meta.contractBatches = [
    ...new Set(items.map((m) => m.batchKontrak).filter(Boolean))
  ].sort((a, b) => a.localeCompare(b, 'id'));
}

export function applyMitraOverrides(mitraData) {
  if (!mitraData || !Array.isArray(mitraData.items)) return;
  const overrides = loadMitraOverrides();
  const customList = loadCustomMitra();
  const deletedSet = loadDeletedMitraIds();

  const normalizedBuiltin = mitraData.items
    .filter((item) => !deletedSet.has(Number(item.id)))
    .map((item) => {
      const patch = overrides[String(item.id)];
      const merged = patch ? { ...item, ...patch } : { ...item };
      merged.amandemen = normalizeAmendments(merged.amandemen);
      return merged;
    });

  const builtinIds = new Set(normalizedBuiltin.map((item) => Number(item.id)));
  const normalizedCustom = customList
    .filter((item) => !deletedSet.has(Number(item.id)) && !builtinIds.has(Number(item.id)))
    .map((item) => {
      const patch = overrides[String(item.id)];
      const merged = patch ? { ...item, ...patch } : { ...item };
      merged.amandemen = normalizeAmendments(merged.amandemen);
      return merged;
    });

  mitraData.items = [...normalizedCustom, ...normalizedBuiltin];
  recomputeMitraMeta(mitraData);
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function validatePdfFile(file) {
  if (!file) {
    return { ok: false, error: 'Tidak ada file yang dipilih.' };
  }
  const lowerName = String(file.name || '').toLowerCase();
  const isPdfType = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  if (!isPdfType) {
    return { ok: false, error: 'Hanya file berformat PDF (.pdf) yang diperbolehkan.' };
  }
  if (file.size > MAX_PDF_BYTES) {
    return { ok: false, error: 'Ukuran file maksimal 25 MB agar preview browser tetap responsif.' };
  }
  return { ok: true };
}

function openDocumentsDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('mitraId', 'mitraId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Gagal membuka penyimpanan IndexedDB.'));
    };
  });
  return dbPromise;
}

function revokeCachedUrl(key) {
  const existingUrl = objectUrlCache.get(key);
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
    objectUrlCache.delete(key);
  }
}

export async function saveMitraDocument({ mitraId, key, label, file }) {
  const blob = file.type === 'application/pdf'
    ? file
    : new Blob([await file.arrayBuffer()], { type: 'application/pdf' });

  const record = {
    key,
    mitraId: Number(mitraId),
    label,
    fileName: file.name,
    fileSize: file.size,
    mimeType: 'application/pdf',
    uploadedAt: new Date().toISOString(),
    blob
  };

  revokeCachedUrl(key);
  memoryDocs.set(key, record);

  try {
    const db = await openDocumentsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { record, persisted: true };
  } catch {
    return { record, persisted: false };
  }
}

export async function listMitraDocuments(mitraId) {
  const docs = new Map();
  const numericId = Number(mitraId);
  try {
    const db = await openDocumentsDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('mitraId');
      const req = index.getAll(numericId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    for (const row of rows) {
      docs.set(row.key, row);
      memoryDocs.set(row.key, row);
    }
  } catch {
    // Use memoryDocs fallback when IndexedDB is restricted.
  }
  for (const [key, doc] of memoryDocs.entries()) {
    if (doc.mitraId === numericId) {
      docs.set(key, doc);
    }
  }
  return docs;
}

export async function getMitraDocument(key) {
  if (memoryDocs.has(key)) return memoryDocs.get(key);
  try {
    const db = await openDocumentsDb();
    const found = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (found) memoryDocs.set(key, found);
    return found;
  } catch {
    return null;
  }
}

export async function deleteMitraDocument(key) {
  revokeCachedUrl(key);
  memoryDocs.delete(key);
  try {
    const db = await openDocumentsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export async function deleteAllMitraDocuments(mitraId) {
  const numericId = Number(mitraId);
  for (const [key, doc] of memoryDocs.entries()) {
    if (Number(doc.mitraId) === numericId) {
      revokeCachedUrl(key);
      memoryDocs.delete(key);
    }
  }
  try {
    const db = await openDocumentsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('mitraId');
      const req = index.getAllKeys(numericId);
      req.onsuccess = () => {
        const keys = req.result || [];
        for (const key of keys) {
          revokeCachedUrl(key);
          store.delete(key);
        }
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export async function deleteMitraRecords(ids) {
  const targetIds = [
    ...new Set(
      (Array.isArray(ids) ? ids : [ids])
        .map(Number)
        .filter((id) => Number.isFinite(id))
    )
  ];
  if (!targetIds.length) {
    return { deletedIds: [], persisted: true };
  }

  const targetSet = new Set(targetIds);
  const customList = loadCustomMitra();
  const customIdSet = new Set(customList.map((item) => Number(item.id)));
  const remainingCustom = customList.filter((item) => !targetSet.has(Number(item.id)));

  let persisted = true;
  if (remainingCustom.length !== customList.length) {
    persisted = saveCustomMitraList(remainingCustom).persisted && persisted;
  }

  const overrides = loadMitraOverrides();
  let overrideChanged = false;
  for (const id of targetIds) {
    const key = String(id);
    if (memoryOverrides.has(key)) {
      memoryOverrides.delete(key);
      overrideChanged = true;
    }
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      delete overrides[key];
      overrideChanged = true;
    }
  }
  if (overrideChanged) {
    try {
      localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides));
    } catch {
      persisted = false;
    }
  }

  const deletedSet = loadDeletedMitraIds();
  let deletedChanged = false;
  for (const id of targetIds) {
    if (!customIdSet.has(id) && !deletedSet.has(id)) {
      deletedSet.add(id);
      deletedChanged = true;
    }
  }
  if (deletedChanged) {
    persisted = saveDeletedMitraIds(deletedSet).persisted && persisted;
  }

  await Promise.all(targetIds.map((id) => deleteAllMitraDocuments(id)));
  return { deletedIds: targetIds, persisted };
}

export function getDocumentObjectUrl(doc) {
  if (!doc || !doc.blob) return '';
  if (objectUrlCache.has(doc.key)) {
    return objectUrlCache.get(doc.key);
  }
  const url = URL.createObjectURL(doc.blob);
  objectUrlCache.set(doc.key, url);
  return url;
}

export function downloadMitraDocument(doc) {
  if (!doc || !doc.blob) return false;
  const url = URL.createObjectURL(doc.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = doc.fileName || 'dokumen.pdf';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
