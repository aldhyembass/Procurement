const DB_NAME = 'procurement-pid-store-v1';
const STORE_NAME = 'datasets';
const ACTIVE_KEY = 'active';
const MANUAL_STORAGE_KEY = 'procurement-pid-manual-v1';

let memoryUploadedPid = null;
let memoryManualPids = null;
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

export function loadManualPidRecords() {
  if (Array.isArray(memoryManualPids)) {
    return memoryManualPids.map((rec) => ({ ...rec }));
  }
  let parsed = [];
  try {
    const raw = localStorage.getItem(MANUAL_STORAGE_KEY);
    if (raw) {
      const candidate = JSON.parse(raw);
      if (Array.isArray(candidate)) {
        parsed = candidate.filter((r) => r && r.manualId && r.wbs);
      }
    }
  } catch {
    // Keep empty list when localStorage is unavailable.
  }
  memoryManualPids = parsed.map((rec) => ({ ...rec }));
  return memoryManualPids.map((rec) => ({ ...rec }));
}

export function saveManualPidRecords(list) {
  memoryManualPids = Array.isArray(list) ? list.map((rec) => ({ ...rec })) : [];
  try {
    localStorage.setItem(MANUAL_STORAGE_KEY, JSON.stringify(memoryManualPids));
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

function cleanText(val) {
  return String(val ?? '').replace(/\s+/g, ' ').trim();
}

export function addManualPidRecord(input = {}, existingPidData = null) {
  const wbs = cleanText(input.wbs).toUpperCase();
  const projectId = cleanText(input.projectId);
  const nama = cleanText(input.nama);
  const tanggalMulai = cleanText(input.tanggalMulai);
  const tanggalSelesai = cleanText(input.tanggalSelesai);

  if (!wbs) {
    return { ok: false, field: 'wbs', error: 'Project ID SAP (WBS) wajib diisi.' };
  }
  if (!projectId) {
    return { ok: false, field: 'projectId', error: 'Project ID wajib diisi.' };
  }
  if (!nama) {
    return { ok: false, field: 'nama', error: 'Nama Project wajib diisi.' };
  }

  const currentManuals = loadManualPidRecords();
  const existsInBase = existingPidData?.byWbs?.has?.(wbs);
  const existsInManual = currentManuals.some((r) => cleanText(r.wbs).toUpperCase() === wbs);
  if (existsInBase || existsInManual) {
    return { ok: false, field: 'wbs', error: `WBS "${wbs}" sudah terdaftar di data PID.` };
  }

  const isIsoDate = (val) => /^\d{4}-\d{2}-\d{2}$/.test(val);
  if (tanggalMulai && tanggalSelesai && isIsoDate(tanggalMulai) && isIsoDate(tanggalSelesai)) {
    if (tanggalSelesai < tanggalMulai) {
      return {
        ok: false,
        field: 'tanggalSelesai',
        error: 'Tanggal Selesai tidak boleh sebelum Tanggal Mulai.'
      };
    }
  }

  const record = {
    manualId: `pid-manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    projectId,
    wbs,
    nama,
    portofolio: cleanText(input.portofolio),
    nomorKontrak: cleanText(input.nomorKontrak),
    program: cleanText(input.program),
    jenisEksekusi: cleanText(input.jenisEksekusi),
    pm: cleanText(input.pm),
    tanggalMulai,
    tanggalSelesai,
    tipeProject: cleanText(input.tipeProject),
    fase: cleanText(input.fase),
    customer: cleanText(input.customer),
    status: cleanText(input.status) || 'Active',
    createdAt: new Date().toISOString()
  };

  const next = [...currentManuals, record];
  const { persisted } = saveManualPidRecords(next);
  return { ok: true, record, persisted };
}

export function deleteManualPidRecord(manualId) {
  const targetId = String(manualId || '').trim();
  if (!targetId) return { ok: false, deleted: null, persisted: true };
  const current = loadManualPidRecords();
  const idx = current.findIndex((r) => r.manualId === targetId);
  if (idx === -1) return { ok: false, deleted: null, persisted: true };
  const [deleted] = current.splice(idx, 1);
  const { persisted } = saveManualPidRecords(current);
  return { ok: true, deleted, persisted };
}

function buildSearchBlob(rec) {
  return [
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
}

export function buildPidDataset(pidJson, manualRecords = undefined) {
  const rawRows = Array.isArray(pidJson?.rows) ? pidJson.rows : [];
  const manuals = Array.isArray(manualRecords) ? manualRecords : loadManualPidRecords();
  const records = [];
  const rows = [];
  const byWbs = new Map();

  const portofolioSet = new Set();
  const programSet = new Set();
  const faseSet = new Set();
  const statusSet = new Set();
  const customerSet = new Set();
  const statusCounts = {};

  const indexRecord = (rec) => {
    rec.searchBlob = buildSearchBlob(rec);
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
  };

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
    indexRecord(rec);
  }

  let maxNo = records.reduce((acc, r) => (r.no > acc ? r.no : acc), records.length);
  for (const m of manuals) {
    const wbsUpper = cleanText(m?.wbs).toUpperCase();
    if (!wbsUpper || byWbs.has(wbsUpper)) continue;
    maxNo += 1;
    indexRecord({
      no: maxNo,
      manualId: m.manualId,
      isManual: true,
      projectId: cleanText(m.projectId),
      wbs: wbsUpper,
      nama: cleanText(m.nama),
      portofolio: cleanText(m.portofolio),
      nomorKontrak: cleanText(m.nomorKontrak),
      program: cleanText(m.program),
      jenisEksekusi: cleanText(m.jenisEksekusi),
      pm: cleanText(m.pm),
      tanggalMulai: cleanText(m.tanggalMulai),
      tanggalSelesai: cleanText(m.tanggalSelesai),
      tipeProject: cleanText(m.tipeProject),
      fase: cleanText(m.fase),
      customer: cleanText(m.customer),
      status: cleanText(m.status) || 'Active',
      createdAt: m.createdAt || ''
    });
  }

  const sortAlpha = (set) => [...set].sort((a, b) => a.localeCompare(b, 'id'));
  const baseMeta = pidJson?.meta || {};
  const manualCount = records.filter((r) => r.isManual).length;

  return {
    meta: {
      sourceFile: baseMeta.sourceFile || 'PID_SULBAGSEL.xlsx',
      sheetName: baseMeta.sheetName || 'pid kendari 2026',
      extractedAt: baseMeta.extractedAt || '',
      headers: Array.isArray(baseMeta.headers) ? baseMeta.headers : PID_COLUMNS.map((c) => c.label),
      total: records.length,
      wbsCount: rows.length,
      manualCount,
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
  const manuals = loadManualPidRecords();
  if (uploaded && Array.isArray(uploaded.rows) && uploaded.rows.length > 0) {
    return buildPidDataset(uploaded, manuals);
  }
  return buildPidDataset(builtinPidJson, manuals);
}

export async function rebuildActivePidDataset(builtinPidJson) {
  return applyPidOverride(builtinPidJson);
}
