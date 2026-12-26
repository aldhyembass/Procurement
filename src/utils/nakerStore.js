export const HIGH_AUTHORITY_THRESHOLD = 1_000_000_000;

export const NAKER_CATEGORIES = [
  'Level OSM, HOREG, EVP',
  'Level GM, PMO',
  'Level MGR',
  'Tim WareHouse',
  'Tim Waspang TA',
  'Tim Waspang Mitra',
  'Staff Admin TA',
  'Staff Admin Mitra',
  'Tim Verifikator Area',
  'Tim Teknisi Lapangan'
];

const NAKER_OVERRIDES_KEY = 'procurement-naker-overrides-v1';
const NAKER_CUSTOM_KEY = 'procurement-naker-custom-v1';
const NAKER_DELETED_KEY = 'procurement-naker-deleted-v1';

let memoryOverrides = {};
let memoryCustom = [];
let memoryDeleted = new Set();

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

const BULAN_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des'
];

const ANGKA = [
  '',
  'satu',
  'dua',
  'tiga',
  'empat',
  'lima',
  'enam',
  'tujuh',
  'delapan',
  'sembilan',
  'sepuluh',
  'sebelas'
];

const ORDINAL_MAP = {
  1: 'Pertama',
  2: 'Kedua',
  3: 'Ketiga',
  4: 'Keempat',
  5: 'Kelima',
  6: 'Keenam',
  7: 'Ketujuh',
  8: 'Kedelapan',
  9: 'Kesembilan',
  10: 'Kesepuluh'
};

export const TEMBUSAN_GROUPS = {
  'GM TA SULBAGSEL': {
    gmLabel: 'GM TA SULBAGSEL',
    topExec: 'OSM Regional KTI',
    mgrComm: 'Mgr. Procurement KTI',
    mgrShared: 'Mgr. Shared Service SULBAGSEL',
    sharedServiceUnit: 'Shared Service SULBAGSEL'
  },
  'GM AREA SULAWESI BAGIAN SELATAN': {
    gmLabel: 'GM Area Sulawesi Bagian Selatan',
    topExec: 'Head Of Regional KTI',
    mgrComm: 'Mgr. Commercial & Supply Chain KTI',
    mgrShared: 'Mgr. Shared Service Sulawesi Bagian Selatan',
    sharedServiceUnit: 'Shared Service Sulawesi Bagian Selatan'
  },
  'GM AREA MAKASSAR': {
    gmLabel: 'GM Area Makassar',
    topExec: 'Head Of Regional V',
    mgrComm: 'Mgr. Business Support Regional V',
    mgrShared: 'Mgr. Shared Service Makassar',
    sharedServiceUnit: 'Shared Service Makassar'
  },
  'GM REGIONAL SULBAGSEL': {
    gmLabel: 'GM Regional SULBAGSEL',
    topExec: 'EVP Area PAMASUKA',
    mgrComm: 'Mgr. Business Support Area PAMASUKA',
    mgrShared: 'Mgr. Shared Service Regional SULBAGSEL',
    sharedServiceUnit: 'Shared Service Regional SULBAGSEL'
  }
};

function terbilangRaw(n) {
  const val = Math.floor(Math.abs(Number(n) || 0));
  if (val < 12) return ANGKA[val];
  if (val < 20) return `${terbilangRaw(val - 10)} belas`;
  if (val < 100) {
    const tens = Math.floor(val / 10);
    const rem = val % 10;
    return `${terbilangRaw(tens)} puluh${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 200) {
    const rem = val - 100;
    return `seratus${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 1000) {
    const hundreds = Math.floor(val / 100);
    const rem = val % 100;
    return `${terbilangRaw(hundreds)} ratus${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 2000) {
    const rem = val - 1000;
    return `seribu${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 1_000_000) {
    const thousands = Math.floor(val / 1000);
    const rem = val % 1000;
    return `${terbilangRaw(thousands)} ribu${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 1_000_000_000) {
    const millions = Math.floor(val / 1_000_000);
    const rem = val % 1_000_000;
    return `${terbilangRaw(millions)} juta${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  if (val < 1_000_000_000_000) {
    const billions = Math.floor(val / 1_000_000_000);
    const rem = val % 1_000_000_000;
    return `${terbilangRaw(billions)} miliar${rem ? ` ${terbilangRaw(rem)}` : ''}`;
  }
  const trillions = Math.floor(val / 1_000_000_000_000);
  const rem = val % 1_000_000_000_000;
  return `${terbilangRaw(trillions)} triliun${rem ? ` ${terbilangRaw(rem)}` : ''}`;
}

export function terbilang(n) {
  const rounded = Math.round(Math.abs(Number(n) || 0));
  if (rounded === 0) return 'nol';
  return terbilangRaw(rounded).replace(/\s+/g, ' ').trim();
}

export function terbilangTitleCase(n) {
  return terbilang(n)
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

export function ordinalIndonesia(n) {
  const num = Number(n) || 1;
  return ORDINAL_MAP[num] || `Ke-${num}`;
}

export function formatTanggalIndonesia(isoOrText) {
  const raw = String(isoOrText || '').trim();
  if (!raw || raw === '-') return '-';
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return raw;
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || !day) return raw;
  return `${day} ${BULAN_ID[monthIdx]} ${m[1]}`;
}

function formatTanggalPendek(isoOrText) {
  const raw = String(isoOrText || '').trim();
  if (!raw || raw === '-') return '';
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return raw;
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || !day) return raw;
  return `${day} ${BULAN_SHORT_ID[monthIdx]} ${m[1]}`;
}

export function formatPeriodRange(startDate, endDate) {
  const s = formatTanggalPendek(startDate);
  const e = formatTanggalPendek(endDate);
  if (s && e) return `${s} - ${e}`;
  if (s) return `${s} - Sekarang`;
  if (e) return `s.d. ${e}`;
  return 'Belum diisi';
}

export function formatCommaNumber(value) {
  const num = Math.round(Number(value) || 0);
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatDotNumber(value) {
  const num = Math.round(Number(value) || 0);
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatDotDecimal(value, decimals = 2) {
  const num = Number(value) || 0;
  if (decimals <= 0) return formatDotNumber(num);
  const fixed = num.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const intFmt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intFmt},${decPart}`;
}

export function formatQtyDot(value) {
  const num = Number(value) || 0;
  if (Math.abs(num - Math.round(num)) < 1e-6) {
    return formatDotNumber(Math.round(num));
  }
  const fixed = num.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  const [intPart, decPart] = fixed.split('.');
  const intFmt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart ? `${intFmt},${decPart}` : intFmt;
}

export function formatJabatanTitle(raw) {
  const text = String(raw || '').trim();
  if (!text) return '-';
  const keepUpper = new Set(['GM', 'TA', 'OSM', 'KTI', 'EVP', 'PAMASUKA', 'PMO', 'V', 'SULBAGSEL', 'SULBAGUT']);
  return text
    .split(/\s+/)
    .map((word) => {
      const upper = word.toUpperCase();
      if (upper === 'SULBAGSEL') return 'Sulbagsel';
      if (upper === 'SULBAGUT') return 'Sulbagut';
      if (upper === 'OF') return 'of';
      if (keepUpper.has(upper)) return upper;
      return upper[0] + upper.slice(1).toLowerCase();
    })
    .join(' ');
}

export function getAreaNameForBranch(branch) {
  const key = String(branch || '').trim().toLowerCase();
  if (['denpasar', 'mataram', 'kupang'].includes(key)) {
    return 'BALI NUSRA';
  }
  return 'PAMASUKA';
}

export function resolveTerritoryByDate(docDateIso, branch) {
  const branchLabel = String(branch || 'Makassar').trim() || 'Makassar';
  const branchUpper = branchLabel.toUpperCase();
  const match = String(docDateIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (match) {
    const ymd = Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
    if (ymd <= 20231231) {
      return {
        topLabel: 'Regional',
        topLabelUpper: 'REGIONAL',
        topValue: 'Regional VII',
        topValueUpper: 'REGIONAL VII',
        subLabel: 'Witel',
        subLabelUpper: 'WITEL',
        periodCode: 'REG7_WITEL',
        branchLabel,
        branchUpper
      };
    }
    if (ymd <= 20250228) {
      return {
        topLabel: 'Regional',
        topLabelUpper: 'REGIONAL',
        topValue: 'Regional VII',
        topValueUpper: 'REGIONAL VII',
        subLabel: 'Area',
        subLabelUpper: 'AREA',
        periodCode: 'REG7_AREA',
        branchLabel,
        branchUpper
      };
    }
    if (ymd <= 20260131) {
      return {
        topLabel: 'Regional',
        topLabelUpper: 'REGIONAL',
        topValue: 'Regional V',
        topValueUpper: 'REGIONAL V',
        subLabel: 'Area',
        subLabelUpper: 'AREA',
        periodCode: 'REG5_AREA',
        branchLabel,
        branchUpper
      };
    }
  }

  const areaVal = getAreaNameForBranch(branchLabel);
  return {
    topLabel: 'Area',
    topLabelUpper: 'AREA',
    topValue: areaVal,
    topValueUpper: areaVal,
    subLabel: 'Branch',
    subLabelUpper: 'BRANCH',
    periodCode: 'AREA_BRANCH',
    branchLabel,
    branchUpper
  };
}

export function normalizeJabatanList(list, personId = 'naker') {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && String(r.jabatan || '').trim())
    .map((r, idx) => ({
      id: String(r.id || `${personId}-r${idx + 1}-${Date.now()}`),
      jabatan: String(r.jabatan || '').trim(),
      kategori: NAKER_CATEGORIES.includes(r.kategori) ? r.kategori : NAKER_CATEGORIES[2],
      startDate: String(r.startDate || '').trim(),
      endDate: String(r.endDate || '').trim()
    }));
}

export function getPrimaryJabatan(person) {
  const list = Array.isArray(person?.jabatanList) ? person.jabatanList : [];
  if (list.length) return list[0];
  return {
    id: '',
    jabatan: '-',
    kategori: NAKER_CATEGORIES[2],
    startDate: '',
    endDate: ''
  };
}

function readNakerOverrides() {
  try {
    const raw = localStorage.getItem(NAKER_OVERRIDES_KEY);
    if (!raw) return memoryOverrides;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      memoryOverrides = parsed;
    }
  } catch {
    return memoryOverrides;
  }
  return memoryOverrides;
}

function writeNakerOverrides(map) {
  memoryOverrides = map;
  try {
    localStorage.setItem(NAKER_OVERRIDES_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

function readNakerCustom() {
  try {
    const raw = localStorage.getItem(NAKER_CUSTOM_KEY);
    if (!raw) return memoryCustom;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryCustom = parsed;
    }
  } catch {
    return memoryCustom;
  }
  return memoryCustom;
}

function writeNakerCustom(list) {
  memoryCustom = list;
  try {
    localStorage.setItem(NAKER_CUSTOM_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function readNakerDeleted() {
  try {
    const raw = localStorage.getItem(NAKER_DELETED_KEY);
    if (!raw) return memoryDeleted;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryDeleted = new Set(parsed.map(String));
    }
  } catch {
    return memoryDeleted;
  }
  return memoryDeleted;
}

function writeNakerDeleted(idSet) {
  memoryDeleted = new Set([...idSet].map(String));
  try {
    localStorage.setItem(NAKER_DELETED_KEY, JSON.stringify([...memoryDeleted]));
    return true;
  } catch {
    return false;
  }
}

export function recomputeNakerMeta(nakerData) {
  if (!nakerData) return;
  const items = Array.isArray(nakerData.items) ? nakerData.items : [];
  const categoryCounts = {};
  for (const cat of NAKER_CATEGORIES) {
    categoryCounts[cat] = 0;
  }
  const instansiSet = new Set(['PT. Telkom Akses']);
  let totalRoles = 0;

  for (const person of items) {
    if (person.instansi && String(person.instansi).trim()) {
      instansiSet.add(String(person.instansi).trim());
    }
    const roles = normalizeJabatanList(person.jabatanList, person.id);
    person.jabatanList = roles;
    totalRoles += roles.length;
    const seenCats = new Set(roles.map((r) => r.kategori));
    for (const cat of seenCats) {
      if (cat in categoryCounts) {
        categoryCounts[cat] += 1;
      }
    }
  }

  nakerData.meta = {
    ...(nakerData.meta || {}),
    total: items.length,
    totalRoles,
    categories: NAKER_CATEGORIES,
    categoryCounts,
    instansiList: [...instansiSet].sort((a, b) => a.localeCompare(b, 'id'))
  };
}

export function applyNakerOverrides(nakerData) {
  if (!nakerData) return;
  const baseItems = Array.isArray(nakerData.items) ? nakerData.items : [];
  const custom = readNakerCustom();
  const overrides = readNakerOverrides();
  const deleted = readNakerDeleted();

  const merged = [...custom, ...baseItems]
    .filter((item) => item && !deleted.has(String(item.id)))
    .map((item) => {
      const ov = overrides[String(item.id)];
      const combined = ov ? { ...item, ...ov, id: item.id } : { ...item };
      combined.instansi = String(combined.instansi || 'PT. Telkom Akses').trim() || 'PT. Telkom Akses';
      combined.jabatanList = normalizeJabatanList(combined.jabatanList, combined.id);
      return combined;
    });

  nakerData.items = merged;
  recomputeNakerMeta(nakerData);
}

export function saveNakerOverride(person) {
  if (!person?.id) return { record: null, persisted: false };
  const idStr = String(person.id);
  const cleanRecord = {
    id: idStr,
    nik: String(person.nik || '').trim(),
    nama: String(person.nama || '').trim(),
    instansi: String(person.instansi || 'PT. Telkom Akses').trim() || 'PT. Telkom Akses',
    jabatanList: normalizeJabatanList(person.jabatanList, idStr)
  };

  const custom = readNakerCustom();
  const customIdx = custom.findIndex((c) => String(c.id) === idStr);
  if (customIdx !== -1) {
    const nextCustom = [...custom];
    nextCustom[customIdx] = cleanRecord;
    const persisted = writeNakerCustom(nextCustom);
    return { record: cleanRecord, persisted };
  }

  const overrides = { ...readNakerOverrides() };
  overrides[idStr] = cleanRecord;
  const persisted = writeNakerOverrides(overrides);
  return { record: cleanRecord, persisted };
}

export function createNakerRecord(payload, existingItems = []) {
  const existingIds = new Set(existingItems.map((i) => String(i.id)));
  let id = `naker-custom-${Date.now()}`;
  let suffix = 1;
  while (existingIds.has(id)) {
    id = `naker-custom-${Date.now()}-${suffix++}`;
  }
  const cleanRecord = {
    id,
    nik: String(payload.nik || '').trim(),
    nama: String(payload.nama || '').trim(),
    instansi: String(payload.instansi || 'PT. Telkom Akses').trim() || 'PT. Telkom Akses',
    jabatanList: normalizeJabatanList(payload.jabatanList, id)
  };
  const custom = readNakerCustom();
  const persisted = writeNakerCustom([cleanRecord, ...custom]);
  return { record: cleanRecord, persisted };
}

export function deleteNakerRecords(ids) {
  const idList = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
  if (!idList.length) return { persisted: true };
  const idSet = new Set(idList);

  const custom = readNakerCustom();
  const nextCustom = custom.filter((c) => !idSet.has(String(c.id)));
  const customRemovedIds = new Set(
    custom.filter((c) => idSet.has(String(c.id))).map((c) => String(c.id))
  );
  let persisted = true;
  if (nextCustom.length !== custom.length) {
    persisted = writeNakerCustom(nextCustom) && persisted;
  }

  const overrides = { ...readNakerOverrides() };
  let ovChanged = false;
  for (const id of idList) {
    if (id in overrides) {
      delete overrides[id];
      ovChanged = true;
    }
  }
  if (ovChanged) {
    persisted = writeNakerOverrides(overrides) && persisted;
  }

  const deleted = readNakerDeleted();
  let delChanged = false;
  for (const id of idList) {
    if (!customRemovedIds.has(id) && !deleted.has(id)) {
      deleted.add(id);
      delChanged = true;
    }
  }
  if (delChanged) {
    persisted = writeNakerDeleted(deleted) && persisted;
  }

  return { persisted };
}

export function flattenNakerRoles(nakerData) {
  if (Array.isArray(nakerData?.items)) {
    const rows = [];
    for (const person of nakerData.items) {
      const roles = Array.isArray(person.jabatanList) ? person.jabatanList : [];
      for (const role of roles) {
        rows.push({
          personId: person.id,
          roleId: role.id,
          nik: person.nik || '',
          nama: person.nama || '',
          instansi: person.instansi || 'PT. Telkom Akses',
          jabatan: role.jabatan || '',
          kategori: role.kategori || '',
          startDate: role.startDate || '',
          endDate: role.endDate || ''
        });
      }
    }
    return rows;
  }
  return Array.isArray(nakerData?.pimpinan) ? nakerData.pimpinan : [];
}

function matchByPeriodDate(candidates, docDate) {
  const withDates = candidates.filter((p) => Boolean(p.startDate));
  if (!withDates.length) {
    return candidates[candidates.length - 1] || null;
  }

  const target = String(docDate || '').trim();
  if (target) {
    const exact = withDates.find((p) => {
      const afterStart = target >= p.startDate;
      const beforeEnd = !p.endDate || target <= p.endDate;
      return afterStart && beforeEnd;
    });
    if (exact) return exact;

    const sortedAsc = [...withDates].sort((a, b) => a.startDate.localeCompare(b.startDate));
    if (target < sortedAsc[0].startDate) {
      return sortedAsc[0];
    }
    const prior = sortedAsc.filter((p) => p.startDate <= target);
    if (prior.length) {
      return prior[prior.length - 1];
    }
    return sortedAsc[sortedAsc.length - 1];
  }

  const sortedDesc = [...withDates].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return sortedDesc[0];
}

function gmJabatanMatchesBranch(jabatanUpper, branchLower) {
  const branchKey = String(branchLower || '').replace(/[\s-]+/g, '');
  if (['makassar', 'kendari', 'bone', 'parepare'].includes(branchKey)) {
    return (
      jabatanUpper === 'GM TA SULBAGSEL' ||
      jabatanUpper === 'GM AREA SULAWESI BAGIAN SELATAN' ||
      jabatanUpper === 'GM AREA MAKASSAR' ||
      jabatanUpper === 'GM REGIONAL SULBAGSEL'
    );
  }
  if (branchKey === 'palu') {
    return (
      jabatanUpper === 'GM AREA PALU' ||
      jabatanUpper === 'GM AREA SULAWESI BAGIAN UTARA' ||
      jabatanUpper === 'GM REGIONAL SULBAGUT'
    );
  }
  if (['manado', 'gorontalo'].includes(branchKey)) {
    return (
      jabatanUpper === 'GM AREA MANADO' ||
      jabatanUpper === 'GM AREA SULAWESI BAGIAN UTARA' ||
      jabatanUpper === 'GM REGIONAL SULBAGUT'
    );
  }
  if (['ambon', 'ternate', 'jayapura', 'sorong'].includes(branchKey)) {
    return (
      jabatanUpper === 'GM AREA PAPUA & AMBON' ||
      jabatanUpper === 'GM AREA JAYAPURA' ||
      jabatanUpper === 'GM REGIONAL MALUKU PAPUA'
    );
  }
  return (
    jabatanUpper === 'GM TA SULBAGSEL' ||
    jabatanUpper === 'GM AREA SULAWESI BAGIAN SELATAN' ||
    jabatanUpper === 'GM AREA MAKASSAR' ||
    jabatanUpper === 'GM REGIONAL SULBAGSEL'
  );
}

export function resolvePenetapanSignatory({ nakerData, tanggalMulai, nilaiTotal, branch }) {
  const allRoles = flattenNakerRoles(nakerData);
  const totalNum = Number(nilaiTotal) || 0;
  const isHighAuthority = totalNum > HIGH_AUTHORITY_THRESHOLD;
  const branchLower = String(branch || '').trim().toLowerCase();

  let candidates = [];
  if (isHighAuthority) {
    candidates = allRoles.filter((p) => {
      const up = String(p.jabatan || '').toUpperCase();
      return (
        up.startsWith('OSM') ||
        up.startsWith('HEAD OF REGIONAL') ||
        up.startsWith('EVP AREA')
      );
    });
  } else {
    candidates = allRoles.filter((p) =>
      gmJabatanMatchesBranch(String(p.jabatan || '').toUpperCase(), branchLower)
    );
    if (!candidates.length) {
      candidates = allRoles.filter((p) =>
        gmJabatanMatchesBranch(String(p.jabatan || '').toUpperCase(), 'makassar')
      );
    }
  }

  const chosen = matchByPeriodDate(candidates, tanggalMulai);
  if (!chosen) {
    return {
      nama: 'PEJABAT BERWENANG',
      jabatan: isHighAuthority ? 'EVP AREA PAMASUKA' : 'GM REGIONAL SULBAGSEL',
      jabatanTitle: isHighAuthority ? 'EVP Area PAMASUKA' : 'GM Regional Sulbagsel',
      nik: '',
      startDate: '',
      endDate: '',
      tier: isHighAuthority ? 'high' : 'gm',
      isHighAuthority,
      reason: isHighAuthority
        ? 'Nilai Total > Rp 1 Milyar (OSM / Head of Regional / EVP Area)'
        : 'Nilai Total <= Rp 1 Milyar (GM sesuai Branch & Periode)'
    };
  }

  return {
    nama: chosen.nama,
    jabatan: chosen.jabatan,
    jabatanTitle: formatJabatanTitle(chosen.jabatan),
    nik: chosen.nik || '',
    startDate: chosen.startDate || '',
    endDate: chosen.endDate || '',
    tier: isHighAuthority ? 'high' : 'gm',
    isHighAuthority,
    reason: isHighAuthority
      ? 'Nilai Total > Rp 1 Milyar (OSM / Head of Regional / EVP Area)'
      : 'Nilai Total <= Rp 1 Milyar (GM sesuai Branch & Periode)'
  };
}

function inferGroupKeyByDate(tanggalMulai) {
  const target = String(tanggalMulai || '').trim();
  if (!target) return 'GM REGIONAL SULBAGSEL';
  if (target <= '2024-07-31') return 'GM TA SULBAGSEL';
  if (target <= '2025-02-28') return 'GM AREA SULAWESI BAGIAN SELATAN';
  if (target <= '2026-01-31') return 'GM AREA MAKASSAR';
  return 'GM REGIONAL SULBAGSEL';
}

export function resolveTembusanContext({ nakerData, tanggalMulai, isHighAuthority, branch }) {
  const gmSignatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai,
    nilaiTotal: 0,
    branch
  });
  const gmUpper = String(gmSignatory.jabatan || '').trim().toUpperCase();
  const groupKey = gmUpper in TEMBUSAN_GROUPS ? gmUpper : inferGroupKeyByDate(tanggalMulai);
  const group = TEMBUSAN_GROUPS[groupKey];

  const tembusan = isHighAuthority
    ? [
        `1.  ${group.gmLabel}`,
        `2.  ${group.mgrComm}`,
        `3.  ${group.mgrShared}`
      ]
    : [
        `1.  ${group.topExec}`,
        `2.  ${group.mgrComm}`,
        `3.  ${group.mgrShared}`
      ];

  return {
    groupKey,
    sharedServiceUnit: group.sharedServiceUnit,
    tembusan
  };
}

export function resolveTembusan({ nakerData, tanggalMulai, isHighAuthority, branch }) {
  return resolveTembusanContext({ nakerData, tanggalMulai, isHighAuthority, branch }).tembusan;
}
