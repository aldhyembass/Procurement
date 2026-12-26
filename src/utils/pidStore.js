const DB_NAME = 'procurement-pid-store-v1';
const STORE_NAME = 'datasets';
const ACTIVE_KEY = 'active';

let memoryUploadedPid = null;
let dbPromise = null;

export const PID_COLUMNS = [
  { key: 'no', label: 'No', type: 'number' },
  { key: 'projectId', label: 'Project ID', type: 'text' },
  { key: 'wbs', label: 'Project ID SAP', type: 'text' },
  { key: 'nama', label: 'Nama Project', type: 'text' },
  { key: 'portofolio', label: 'Portofolio', type: 'text' },
  { key: 'nomorKontrak', label: 'Nomor Kontrak', type: 'text' },
  { key: 'program', label: 'Program', type: 'text' },
  { key: 'jenisEksekusi', label: 'Jenis Eksekusi', type: 'text' },
  { key: 'pm', label: 'PM', type: 'text' },
  { key: 'tanggalMulai', label: 'Tanggal Mulai', type: 'text' },
  { key: 'tanggalSelesai', label: 'Tanggal Selesai', type: 'text' },
  { key: 'tipeProject', label: 'Tipe Project', type: 'text' },
  { key: 'fase', label: 'Fase', type: 'text' },
  { key: 'customer', label: 'Customer', type: 'text' },
  { key: 'status', label: 'Status Project', type: 'text' }
];

function openPidDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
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
      reject(req.error || new Error('Gagal membuka IndexedDB PID.'));
    };
  });
  return dbPromise;
}

export async function loadUploadedPidDataset() {
  if (memoryUploadedPid) return memoryUploadedPid;
  try {
    const db = await openPidDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (record && Array.isArray(record.rows)) {
      memoryUploadedPid = { meta: record.meta, rows: record.rows };
      return memoryUploadedPid;
    }
  } catch {
    // Fall back to memoryUploadedPid when IndexedDB is unavailable.
  }
  return null;
}

export async function saveUploadedPidDataset(parsed) {
  const payload = {
    meta: {
      ...parsed.meta,
      isUploadedOverride: true
    },
    rows: parsed.rows
  };
  memoryUploadedPid = payload;
  try {
    const db = await openPidDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id: ACTIVE_KEY, meta: payload.meta, rows: payload.rows });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export async function clearUploadedPidDataset() {
  memoryUploadedPid = null;
  try {
    const db = await openPidDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export function buildPidDataset(pidJson) {
  const rawRows = Array.isArray(pidJson?.rows) ? pidJson.rows : [];
  const records = [];
  const rows = [];
  const byWbs = new Map();

  const portofolioSet = new Set();
  const programSet = new Set();
  const faseSet = new Set();
  const statusSet = new Set();
  const customerSet = new Set();
  const statusCounts = {};

  for (let i = 0; i < rawRows.length; i += 1) {
    const entry = rawRows[i];
    if (!Array.isArray(entry)) continue;

    let rec;
    if (entry.length >= 4) {
      rec = {
        no: Number(entry[0]) || i + 1,
        projectId: String(entry[1] || '').trim(),
        wbs: String(entry[2] || '').trim(),
        nama: String(entry[3] || '').trim(),
        portofolio: String(entry[4] || '').trim(),
        nomorKontrak: String(entry[5] || '').trim(),
        program: String(entry[6] || '').trim(),
        jenisEksekusi: String(entry[7] || '').trim(),
        pm: String(entry[8] || '').trim(),
        tanggalMulai: String(entry[9] || '').trim(),
        tanggalSelesai: String(entry[10] || '').trim(),
        tipeProject: String(entry[11] || '').trim(),
        fase: String(entry[12] || '').trim(),
        customer: String(entry[13] || '').trim(),
        status: String(entry[14] || '').trim()
      };
    } else {
      rec = {
        no: i + 1,
        projectId: String(entry[1] || '').trim(),
        wbs: String(entry[0] || '').trim(),
        nama: String(entry[2] || '').trim(),
        portofolio: '',
        nomorKontrak: '',
        program: '',
        jenisEksekusi: '',
        pm: '',
        tanggalMulai: '',
        tanggalSelesai: '',
        tipeProject: '',
        fase: '',
        customer: '',
        status: ''
      };
    }

    rec.searchBlob = [
      rec.projectId,
      rec.wbs,
      rec.nama,
      rec.portofolio,
      rec.nomorKontrak,
      rec.program,
      rec.pm,
      rec.customer,
      rec.status
    ]
      .join(' ')
      .toLowerCase();

    records.push(rec);

    if (rec.portofolio) portofolioSet.add(rec.portofolio);
    if (rec.program) programSet.add(rec.program);
    if (rec.fase) faseSet.add(rec.fase);
    if (rec.status) {
      statusSet.add(rec.status);
      statusCounts[rec.status] = (statusCounts[rec.status] || 0) + 1;
    }
    if (rec.customer) customerSet.add(rec.customer);

    if (rec.wbs && rec.wbs !== '-') {
      const idxEntry = {
        wbs: rec.wbs,
        pid: rec.projectId || '-',
        nama: rec.nama || '-',
        wbsUpper: rec.wbs.toUpperCase(),
        pidUpper: (rec.projectId || '-').toUpperCase(),
        namaUpper: (rec.nama || '-').toUpperCase()
      };
      rows.push(idxEntry);
      if (!byWbs.has(idxEntry.wbsUpper)) {
        byWbs.set(idxEntry.wbsUpper, idxEntry);
      }
    }
  }

  const sortAlpha = (set) => [...set].sort((a, b) => a.localeCompare(b, 'id'));
  const baseMeta = pidJson?.meta || {};

  return {
    meta: {
      sourceFile: baseMeta.sourceFile || 'PID_SULBAGSEL.xlsx',
      sheetName: baseMeta.sheetName || 'pid kendari 2026',
      extractedAt: baseMeta.extractedAt || '',
      headers: Array.isArray(baseMeta.headers) ? baseMeta.headers : PID_COLUMNS.map((c) => c.label),
      total: records.length,
      wbsCount: rows.length,
      statusCounts,
      portofolioList: sortAlpha(portofolioSet),
      programList: sortAlpha(programSet),
      faseList: sortAlpha(faseSet),
      statusList: sortAlpha(statusSet),
      customerList: sortAlpha(customerSet),
      isUploadedOverride: Boolean(baseMeta.isUploadedOverride)
    },
    records,
    rows,
    byWbs
  };
}

export async function applyPidOverride(builtinPidJson) {
  const uploaded = await loadUploadedPidDataset();
  if (uploaded && Array.isArray(uploaded.rows) && uploaded.rows.length > 0) {
    return buildPidDataset(uploaded);
  }
  return buildPidDataset(builtinPidJson);
}
