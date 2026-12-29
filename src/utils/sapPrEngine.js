import {
  addDaysIso,
  buildKhsDesignatorIndex,
  calculatePenetapanTotals,
  findKhsSheet,
  formatDateSlash,
  resolveRecordPaket
} from './penetapanStore.js';
import { formatRupiah } from './format.js';
import { formatLopDisplayName } from './ospFoValidation.js';

const SKEMA_CODE_BY_PREFIX = {
  '41': 'ZP01',
  '42': 'ZP02',
  '43': 'ZP03',
  '44': 'ZP04'
};

const SKEMA_LABEL_BY_CODE = {
  ZP01: 'ZP01 - MATERIAL ONLY',
  ZP02: 'ZP02 - JASA ONLY',
  ZP03: 'ZP03 - TURNKEY',
  ZP04: 'ZP04 - MATERIAL SEBAGIAN'
};

const PACKET_PO_UNITS = new Set(['PKT', 'AU', 'LS', 'LOT', 'PAKET', 'LE']);
const PURE_SERVICE_PO_UNITS = new Set(['AU', 'LS', 'LOT', 'LE']);

const STOP_TOKENS = new Set([
  'R5KDI', 'R5MKS', 'R5PLU', 'R5PAR', 'R5BON', 'R5MDO', 'R5GTO',
  'R7KDI', 'R7MKS', 'R7PLU', 'R7PAR', 'R7BON', 'R7MDO', 'R7GTO',
  'R5', 'R7', 'MKS', 'KDI', 'PLU', 'PAR', 'BON', 'MDO', 'GTO',
  'JPP', 'MD', 'KDR', 'MDG', 'PT3', 'PT2', 'NEW', 'DIST', 'DAN',
  'KE', 'DI', 'TO', 'FOR', 'THE', 'OF', 'LOKASI', 'WITEL', 'STO',
  'PENGADAAN', 'PEMASANGAN', 'DAN/ATAU', 'KABEL', 'UDARA', 'PIPA',
  'UNTUK', 'DENGAN', 'PADA', 'YANG', 'ATAS'
]);

export function normalizeDesignator(designator) {
  return String(designator || '').trim().replace(/-+$/g, '').trim().toUpperCase();
}

export function cleanText(text) {
  return String(text || '').replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
}

export function extractSkemaCode(skemaStr) {
  const m = String(skemaStr || '').toUpperCase().match(/\b(ZP0[1-4])\b/);
  return m ? m[1] : '';
}

export function classifyWbsIcpp(wbs, sapData) {
  const raw = cleanText(wbs).toUpperCase();
  const m = raw.match(/^\d{2}([A-Z]{2}\d{2})/) || raw.match(/([A-Z]{2}\d{2})/);
  const code = m ? m[1] : '';
  const icppMap = sapData?.wbsClassification?.icpp || {};
  const nonIcppMap = sapData?.wbsClassification?.nonIcpp || {};

  if (code && code in icppMap) {
    return { code, status: 'ICPP', label: icppMap[code] || 'ICPP', matched: true };
  }
  if (code && code in nonIcppMap) {
    return { code, status: 'NOK ICPP', label: nonIcppMap[code] || 'NON ICPP', matched: true };
  }
  return { code, status: 'NOK ICPP', label: 'Default NON ICPP', matched: false };
}

export function buildSapLookupMap(sapData) {
  const map = new Map();
  const rows = Array.isArray(sapData?.sapMapping) ? sapData.sapMapping : [];
  for (const row of rows) {
    const key = normalizeDesignator(row?.designatorKhs || row?.normalizedKey);
    const sapId = cleanText(row?.sapId);
    if (key && sapId) {
      map.set(key, {
        designatorKhs: cleanText(row.designatorKhs),
        sapId
      });
    }
  }
  return map;
}

const FALLBACK_AREA_MASTER = {
  Denpasar: { plant: '7401', pgr: 'T30', isFallback: true },
  Mataram: { plant: '7401', pgr: 'T30', isFallback: true },
  Kupang: { plant: '7401', pgr: 'T30', isFallback: true }
};

function resolveAreaMaster(area, areaMaster = {}, allowFallbackArea = false) {
  const target = cleanText(area);
  if (!target) return null;
  if (areaMaster[target]) return areaMaster[target];
  const compact = target.toLowerCase().replace(/[\s-]+/g, '');
  for (const [k, v] of Object.entries(areaMaster)) {
    if (k.toLowerCase().replace(/[\s-]+/g, '') === compact) {
      return v;
    }
  }
  for (const [k, v] of Object.entries(FALLBACK_AREA_MASTER)) {
    if (k.toLowerCase().replace(/[\s-]+/g, '') === compact) {
      return v;
    }
  }
  if (allowFallbackArea) {
    return { plant: '7101', pgr: 'T27', isFallback: true };
  }
  return null;
}

export function formatDateDots(isoOrDots) {
  const raw = cleanText(isoOrDots);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return raw;
}

// Deterministic implementation of Data Source/pr_sap_spec.md sections 2-5.
export function generateDraftPrSap({
  locations,
  icppStatus = 'AUTO',
  area,
  deliveryDate,
  areaMaster,
  tableMapping,
  sapData,
  allowFallbackArea = false
}) {
  const resolvedMaster = areaMaster || sapData?.areaMaster || {};
  const areaEntry = resolveAreaMaster(area, resolvedMaster, allowFallbackArea);
  if (!areaEntry) {
    throw new Error(`Area '${area}' tidak ditemukan di master CORE.`);
  }

  const plant = String(areaEntry.plant);
  const pgr = String(areaEntry.pgr);
  const mode = cleanText(icppStatus || 'AUTO').toUpperCase();
  const delivText = formatDateDots(deliveryDate);

  const sapMap = new Map();
  if (tableMapping && typeof tableMapping === 'object') {
    for (const [k, v] of Object.entries(tableMapping)) {
      const norm = normalizeDesignator(k);
      const val = cleanText(v);
      if (norm && val) sapMap.set(norm, val);
    }
  } else {
    for (const [k, v] of buildSapLookupMap(sapData).entries()) {
      sapMap.set(k, v.sapId);
    }
  }

  const rawRows = [];
  const warnings = [];
  let icppLopCount = 0;
  let nonIcppLopCount = 0;

  for (let locIdx = 0; locIdx < (Array.isArray(locations) ? locations.length : 0); locIdx += 1) {
    const loc = locations[locIdx];
    const lop = cleanText(loc?.lop || loc?.namaLop || '');
    if (!lop) continue;

    const wbsBase = cleanText(loc?.wbs || '');
    const boqItems = Array.isArray(loc?.boq_items || loc?.boqItems)
      ? loc.boq_items || loc.boqItems
      : [];
    const serviceTotal = Number(loc?.service_total ?? loc?.serviceTotal ?? 0) || 0;
    const materialItems = boqItems.filter(
      (item) => (Number(item?.material_price ?? item?.materialPrice ?? 0) || 0) > 0 && (Number(item?.qty) || 0) > 0
    );
    const computedMatTotal = materialItems.reduce(
      (acc, item) => acc + Math.round((Number(item.qty) || 0) * (Number(item.material_price ?? item.materialPrice ?? 0) || 0)),
      0
    );
    const providedMatTotal = loc?.material_total ?? loc?.materialTotal;
    const materialTotal = providedMatTotal !== undefined && providedMatTotal !== null
      ? Number(providedMatTotal) || 0
      : computedMatTotal;

    const locClass =
      mode === 'ICPP'
        ? { status: 'ICPP', code: classifyWbsIcpp(wbsBase, sapData).code, label: 'Override ICPP' }
        : mode === 'NOK ICPP' || mode === 'NON ICPP'
          ? { status: 'NOK ICPP', code: classifyWbsIcpp(wbsBase, sapData).code, label: 'Override NOK ICPP' }
          : classifyWbsIcpp(wbsBase, sapData);

    const isIcpp = locClass.status === 'ICPP';
    if (isIcpp) icppLopCount += 1;
    else nonIcppLopCount += 1;

    if (serviceTotal > 0 || materialItems.length === 0) {
      rawRows.push({
        lopIndex: locIdx,
        lopName: lop,
        wbsBase,
        icppStatus: locClass.status,
        pr_type: 'SERVICE',
        designator_khs: '',
        material_sap_id: '',
        short_text: lop,
        qty: 1,
        unit: 'PKT',
        material_group: 'P002',
        unit_price: serviceTotal,
        wbs: `${wbsBase}-01-02-01`
      });
    }

    if (!materialItems.length) continue;

    if (!isIcpp) {
      if (materialTotal !== computedMatTotal) {
        warnings.push(
          `Selisih rekonsiliasi material LOP "${lop}": header ${formatRupiah(materialTotal)} vs jumlah item ${formatRupiah(computedMatTotal)}.`
        );
      }
      rawRows.push({
        lopIndex: locIdx,
        lopName: lop,
        wbsBase,
        icppStatus: locClass.status,
        pr_type: 'MATERIAL BUNDLE',
        designator_khs: '',
        material_sap_id: '',
        short_text: lop,
        qty: 1,
        unit: 'PKT',
        material_group: 'P001',
        unit_price: materialTotal,
        wbs: `${wbsBase}-01-01-02`
      });
    } else {
      const notFoundTotal = materialItems.reduce((acc, item) => {
        const key = normalizeDesignator(item.designator);
        if (sapMap.has(key)) return acc;
        return acc + Math.round((Number(item.qty) || 0) * (Number(item.material_price ?? item.materialPrice ?? 0) || 0));
      }, 0);

      let fallbackEmitted = false;
      for (const item of materialItems) {
        const rawDes = cleanText(item.designator);
        const normKey = normalizeDesignator(rawDes);
        const sapId = sapMap.get(normKey) || '';
        const unitPrice = Number(item.material_price ?? item.materialPrice ?? 0) || 0;
        const qty = Number(item.qty) || 0;

        if (sapId) {
          rawRows.push({
            lopIndex: locIdx,
            lopName: lop,
            wbsBase,
            icppStatus: locClass.status,
            pr_type: 'MATERIAL',
            designator_khs: rawDes,
            uraianKhs: cleanText(item.uraian || ''),
            material_sap_id: sapId,
            short_text: '',
            qty,
            unit: '',
            material_group: 'P001',
            unit_price: unitPrice,
            wbs: `${wbsBase}-01-01-02`
          });
        } else if (!fallbackEmitted) {
          rawRows.push({
            lopIndex: locIdx,
            lopName: lop,
            wbsBase,
            icppStatus: locClass.status,
            pr_type: 'MATERIAL FALLBACK',
            designator_khs: '',
            material_sap_id: '',
            short_text: lop,
            qty: 1,
            unit: 'PKT',
            material_group: 'P001',
            unit_price: notFoundTotal,
            wbs: `${wbsBase}-01-01-02`
          });
          fallbackEmitted = true;
        }
      }
    }
  }

  const rows = rawRows.map((row, idx) => ({
    ...row,
    item_line: (idx + 1) * 10,
    account_assignment: 'P',
    item_category: '',
    delivery_date: delivText,
    plant,
    pgr,
    requisitioner: '',
    porg: 'TA01',
    total: Math.round(row.qty * row.unit_price)
  }));

  const serviceTotal = rows
    .filter((r) => r.material_group === 'P002')
    .reduce((acc, r) => acc + r.total, 0);
  const materialTotal = rows
    .filter((r) => r.material_group === 'P001')
    .reduce((acc, r) => acc + r.total, 0);

  return {
    rows,
    summary: {
      totalRows: rows.length,
      serviceTotal,
      materialTotal,
      grandTotal: serviceTotal + materialTotal,
      icppLopCount,
      nonIcppLopCount,
      warnings,
      usedFallbackArea: Boolean(areaEntry.isFallback),
      plant,
      pgr
    }
  };
}

function significantTokens(text) {
  return cleanText(text)
    .toUpperCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^A-Z0-9.]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_TOKENS.has(tok));
}

function tokenOverlapScore(textA, textB) {
  const a = new Set(significantTokens(textA));
  const b = new Set(significantTokens(textB));
  if (!a.size || !b.size) return 0;
  let hits = 0;
  for (const tok of a) {
    if (b.has(tok)) hits += 1;
  }
  return hits / Math.min(a.size, b.size);
}

function companyTokens(name) {
  return cleanText(name)
    .toUpperCase()
    .replace(/\b(PT|CV|UD|TBK|PERSERO)\b\.?/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function buildPenetapanLocationsForPr(penetapan, khsData) {
  const sheet = findKhsSheet(khsData, penetapan?.khsId);
  const paket = resolveRecordPaket(penetapan, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const calc = calculatePenetapanTotals(penetapan?.lokasi || [], khsIndex, paket);

  const locations = calc.lops.map((lop) => {
    let serviceTotal = 0;
    let materialTotal = 0;
    const boqItems = [];

    for (const row of lop.rows) {
      const qty = Number(row.qty) || 0;
      const matPrice = row.effectiveMaterial !== null ? Number(row.effectiveMaterial) || 0 : 0;
      const jasaPrice = row.effectiveJasa !== null ? Number(row.effectiveJasa) || 0 : 0;
      const rowJasa = Number.isFinite(row.totalJasa) ? row.totalJasa : (jasaPrice > 0 && qty > 0 ? Math.round(jasaPrice * qty) : 0);
      const rowMat = Number.isFinite(row.totalMaterial) ? row.totalMaterial : (matPrice > 0 && qty > 0 ? Math.round(matPrice * qty) : 0);
      if (jasaPrice > 0 && qty > 0) serviceTotal += rowJasa;
      if (matPrice > 0 && qty > 0) materialTotal += rowMat;
      boqItems.push({
        designator: row.designator,
        uraian: row.uraian,
        qty,
        material_price: matPrice,
        service_price: jasaPrice
      });
    }

    return {
      lop: formatLopDisplayName(lop.namaLop, lop.siteId),
      siteId: lop.siteId || '',
      wbs: lop.wbs,
      pid: lop.pid,
      service_total: serviceTotal,
      material_total: materialTotal,
      boq_items: boqItems
    };
  });

  return { paket, sheet, locations, calc };
}

export function buildPenetapanDraftPrSap({
  penetapan,
  khsData,
  sapData,
  icppStatus = 'AUTO'
}) {
  const { paket, sheet, locations, calc } = buildPenetapanLocationsForPr(penetapan, khsData);
  const deliveryDateIso =
    penetapan?.tanggalAkhir || addDaysIso(penetapan?.tanggalMulai, penetapan?.jangkaWaktu);
  const deliveryDate = formatDateDots(deliveryDateIso);

  const activeLocations = [];
  const skippedEmptyLops = [];
  for (const loc of locations) {
    const hasQtyItem = (loc.boq_items || []).some((it) => (Number(it?.qty) || 0) > 0);
    const hasValue = (Number(loc.service_total) || 0) > 0 || (Number(loc.material_total) || 0) > 0;
    if (hasQtyItem || hasValue) {
      activeLocations.push(loc);
    } else {
      skippedEmptyLops.push(loc);
    }
  }

  if (!activeLocations.length) {
    return {
      rows: [],
      summary: {
        totalRows: 0,
        serviceTotal: 0,
        materialTotal: 0,
        grandTotal: 0,
        icppLopCount: 0,
        nonIcppLopCount: 0,
        warnings: [],
        usedFallbackArea: false,
        plant: '-',
        pgr: '-'
      },
      paket,
      sheet,
      deliveryDate,
      boqTotal: calc.total,
      reconciled: calc.total === 0,
      skippedEmptyLops,
      warnings: []
    };
  }

  const prResult = generateDraftPrSap({
    locations: activeLocations,
    icppStatus,
    area: penetapan?.branch || 'Makassar',
    deliveryDate: deliveryDateIso,
    sapData,
    allowFallbackArea: true
  });

  const warnings = [...(prResult.summary.warnings || [])];
  if (prResult.summary.usedFallbackArea) {
    warnings.push(
      `Area "${penetapan?.branch || '-'}" belum tercatat di master CORE DATA_SAP_&_WH.xlsx; menggunakan Plant ${prResult.summary.plant} / PGR ${prResult.summary.pgr} sebagai fallback sementara.`
    );
  }
  if (!deliveryDateIso) {
    warnings.push(
      'Delivery Date masih kosong. Lengkapi Tanggal Surat Penetapan dan Jangka Waktu agar terisi otomatis.'
    );
  }
  if (activeLocations.some((loc) => cleanText(loc.lop) === '-')) {
    warnings.push(
      "Ada LOP belum terdaftar di master PID sehingga Short Text sementara bernilai '-'."
    );
  }
  if (skippedEmptyLops.length > 0) {
    warnings.push(
      `${skippedEmptyLops.length} WBS belum memiliki item BOQ berkuantitas > 0 sehingga belum dikonversi.`
    );
  }

  return {
    rows: prResult.rows,
    summary: prResult.summary,
    paket,
    sheet,
    deliveryDate,
    boqTotal: calc.total,
    reconciled: prResult.summary.grandTotal === calc.total,
    skippedEmptyLops,
    warnings
  };
}

function normalizeMaterialHintText(prRow, sapData) {
  const parts = [prRow.designator_khs, prRow.material_sap_id, prRow.uraianKhs];
  const khsNorm = normalizeDesignator(prRow.designator_khs);
  const sapNorm = normalizeDesignator(prRow.material_sap_id);
  const alistaRows = Array.isArray(sapData?.alistaMapping) ? sapData.alistaMapping : [];
  for (const al of alistaRows) {
    if (
      normalizeDesignator(al.khsMitra) === khsNorm ||
      normalizeDesignator(al.telkom) === khsNorm ||
      normalizeDesignator(al.alista) === sapNorm
    ) {
      parts.push(al.alista, al.telkom, al.khsMitra);
    }
  }
  return parts.filter(Boolean).join(' ');
}

export function validatePoAgainstPenetapan({
  poData,
  penetapan,
  kesanggupan,
  khsData,
  sapData
}) {
  const errors = [];
  const warnings = [];
  const checks = [];

  const { paket, locations, calc } = buildPenetapanLocationsForPr(penetapan, khsData);
  const expectedTotal = calc.total || Number(penetapan?.nilaiTotal) || 0;
  const expectedPpn = calc.ppn || Number(penetapan?.ppn) || 0;
  const expectedGrandTotal = calc.grandTotal || Number(penetapan?.grandTotal) || expectedTotal + expectedPpn;
  const expectedSkemaCode = extractSkemaCode(penetapan?.skema);
  const actualPoPrefix = String(poData?.poId || '').replace(/\D/g, '').slice(0, 2);
  const actualSkemaCode = SKEMA_CODE_BY_PREFIX[actualPoPrefix] || '';
  const actualSkemaLabel = SKEMA_LABEL_BY_CODE[actualSkemaCode] || 'Tidak Dikenal';
  const expectedEndFromPo = poData?.poDateIso
    ? addDaysIso(poData.poDateIso, penetapan?.jangkaWaktu)
    : '';
  const expectedEndFromPenetapan =
    penetapan?.tanggalAkhir || addDaysIso(penetapan?.tanggalMulai, penetapan?.jangkaWaktu);

  // PO prefix maps to scheme: 41=ZP01, 42=ZP02, 43=ZP03, 44=ZP04.
  if (!/^\d{10}$/.test(String(poData?.poId || ''))) {
    const msg = `ID PO SAP "${poData?.poId || '-'}" tidak terdiri dari 10 digit angka.`;
    errors.push(msg);
    checks.push({ key: 'skema', label: 'Skema & ID PO', status: 'error', detail: msg });
  } else if (!expectedSkemaCode) {
    const msg = `Skema pada Penetapan (${penetapan?.skema || '-'}) tidak dikenali.`;
    errors.push(msg);
    checks.push({ key: 'skema', label: 'Skema & ID PO', status: 'error', detail: msg });
  } else if (actualSkemaCode !== expectedSkemaCode) {
    const msg = `Skema tidak cocok: Penetapan menggunakan ${penetapan.skema}, sedangkan ID PO ${poData.poId} berawalan ${actualPoPrefix} (${actualSkemaLabel}).`;
    errors.push(msg);
    checks.push({ key: 'skema', label: 'Skema & ID PO', status: 'error', detail: msg });
  } else {
    checks.push({
      key: 'skema',
      label: 'Skema & ID PO',
      status: 'pass',
      detail: `Sesuai (${poData.poId} -> ${actualSkemaLabel}).`
    });
  }

  // PO date must not precede Penetapan or Kesanggupan.
  const poDate = poData?.poDateIso || '';
  const tglPen = penetapan?.tanggalMulai || '';
  const tglKsg = kesanggupan?.tanggalKesanggupan || '';
  const dateErrors = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(poDate)) {
    dateErrors.push('Tanggal PO tidak ditemukan atau formatnya tidak valid.');
  } else {
    if (tglPen && poDate < tglPen) {
      dateErrors.push(
        `Tanggal PO (${formatDateSlash(poDate)}) tidak boleh sebelum tanggal Penetapan (${formatDateSlash(tglPen)}).`
      );
    }
    if (tglKsg && poDate < tglKsg) {
      dateErrors.push(
        `Tanggal PO (${formatDateSlash(poDate)}) tidak boleh sebelum tanggal Kesanggupan (${formatDateSlash(tglKsg)}).`
      );
    }
  }
  if (dateErrors.length) {
    errors.push(...dateErrors);
    checks.push({ key: 'tanggal', label: 'Tanggal PO', status: 'error', detail: dateErrors.join(' ') });
  } else {
    checks.push({
      key: 'tanggal',
      label: 'Tanggal PO',
      status: 'pass',
      detail: `Sesuai (${formatDateSlash(poDate)} >= Penetapan & Kesanggupan).`
    });
  }

  // Delivery date must match the end of the project period.
  const uniqueDlvr = Array.isArray(poData?.deliveryDates) ? poData.deliveryDates : [];
  const allowedEnds = new Set([expectedEndFromPo, expectedEndFromPenetapan].filter(Boolean));
  if (!uniqueDlvr.length) {
    const msg = 'Delivery date tidak ditemukan pada baris item PO SAP.';
    errors.push(msg);
    checks.push({ key: 'delivery', label: 'Delivery Date PO', status: 'error', detail: msg });
  } else if (uniqueDlvr.length > 1) {
    const msg = `Delivery date pada item PO tidak seragam: ${uniqueDlvr.map(formatDateSlash).join(', ')}.`;
    errors.push(msg);
    checks.push({ key: 'delivery', label: 'Delivery Date PO', status: 'error', detail: msg });
  } else if (allowedEnds.size && !allowedEnds.has(uniqueDlvr[0])) {
    const targetDesc = expectedEndFromPo && expectedEndFromPenetapan && expectedEndFromPo !== expectedEndFromPenetapan
      ? `${formatDateSlash(expectedEndFromPo)} (Tgl PO + ${penetapan?.jangkaWaktu || 0} hari) atau ${formatDateSlash(expectedEndFromPenetapan)}`
      : formatDateSlash(expectedEndFromPo || expectedEndFromPenetapan);
    const msg = `Delivery date PO (${formatDateSlash(uniqueDlvr[0])}) tidak sesuai akhir periode pekerjaan (${targetDesc}).`;
    errors.push(msg);
    checks.push({ key: 'delivery', label: 'Delivery Date PO', status: 'error', detail: msg });
  } else {
    checks.push({
      key: 'delivery',
      label: 'Delivery Date PO',
      status: 'pass',
      detail: `Sesuai (${formatDateSlash(uniqueDlvr[0])}).`
    });
  }

  // PO amount is compared before PPn.
  const actualAmount = Number(poData?.poAmount) || 0;
  const amountDiff = actualAmount - expectedTotal;
  if (amountDiff !== 0) {
    const msg = `Nilai PO (${formatRupiah(actualAmount)}) tidak sama dengan nilai Penetapan/Kesanggupan (${formatRupiah(expectedTotal)}). Selisih: ${formatRupiah(Math.abs(amountDiff))} (${amountDiff > 0 ? 'lebih' : 'kurang'}).`;
    errors.push(msg);
    checks.push({ key: 'nilai', label: 'Nilai PO (Sebelum PPn)', status: 'error', detail: msg });
  } else {
    checks.push({
      key: 'nilai',
      label: 'Nilai PO (Sebelum PPn)',
      status: 'pass',
      detail: `Sesuai (${formatRupiah(actualAmount)}).`
    });
  }

  let prResult = { rows: [], summary: { serviceTotal: 0, materialTotal: 0, grandTotal: 0, warnings: [] } };
  try {
    prResult = generateDraftPrSap({
      locations,
      icppStatus: 'AUTO',
      area: penetapan?.branch || 'Makassar',
      deliveryDate: uniqueDlvr[0] || expectedEndFromPo || expectedEndFromPenetapan,
      sapData,
      allowFallbackArea: true
    });
    if (prResult.summary.usedFallbackArea) {
      warnings.push(
        `Area "${penetapan?.branch || '-'}" belum tercatat di master CORE DATA_SAP_&_WH.xlsx; menggunakan Plant ${prResult.summary.plant} / PGR ${prResult.summary.pgr} sebagai fallback sementara.`
      );
    }
    warnings.push(...prResult.summary.warnings);
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : 'Gagal menyusun Draft PR SAP pembanding.');
  }

  const poItems = Array.isArray(poData?.items) ? poData.items : [];
  const usedPoIndices = new Set();
  const lineComparisons = [];
  const lopAcc = locations.map((loc, idx) => ({
    no: idx + 1,
    wbs: loc.wbs,
    pid: loc.pid,
    namaLop: loc.lop,
    icppStatus: classifyWbsIcpp(loc.wbs, sapData).status,
    boqMaterial: loc.material_total,
    boqJasa: loc.service_total,
    boqTotal: loc.material_total + loc.service_total,
    poMaterial: 0,
    poJasa: 0,
    poTotal: 0,
    matchedPoItems: [],
    issues: []
  }));

  const getPoUnit = (poIt) => cleanText(poIt?.satuan).toUpperCase();
  const isPacketPoItem = (poIt) => PACKET_PO_UNITS.has(getPoUnit(poIt));
  const isPureServicePoItem = (poIt) => PURE_SERVICE_PO_UNITS.has(getPoUnit(poIt));
  const expectedPktRows = prResult.rows.filter((r) => r.unit === 'PKT');
  const expectedMatRows = prResult.rows.filter((r) => r.unit !== 'PKT');

  // Assign highest-scoring pairs globally so exact matches are not stolen by earlier rows.
  const pktCandidates = [];
  for (let prIdx = 0; prIdx < expectedPktRows.length; prIdx += 1) {
    const prRow = expectedPktRows[prIdx];
    for (let poIdx = 0; poIdx < poItems.length; poIdx += 1) {
      const poIt = poItems[poIdx];
      if (!isPacketPoItem(poIt)) continue;
      const sim = tokenOverlapScore(prRow.short_text, poIt.description);
      const priceDiff = Math.abs(Number(poIt.jumlahHarga) - Number(prRow.total));
      const exactPrice = priceDiff === 0;
      const closePrice = priceDiff <= 1;
      if (!exactPrice && !closePrice && sim < 0.4) continue;
      const relPenalty = exactPrice ? 0 : Math.min(priceDiff / Math.max(Number(prRow.total) || 1, 1), 1) * 20;
      const score = (exactPrice ? 1000 : closePrice ? 900 : 0) + sim * 100 - relPenalty;
      pktCandidates.push({ prIdx, poIdx, score });
    }
  }
  pktCandidates.sort((a, b) => b.score - a.score || a.prIdx - b.prIdx || a.poIdx - b.poIdx);
  const matchedPktByPr = new Map();
  for (const cand of pktCandidates) {
    if (matchedPktByPr.has(cand.prIdx) || usedPoIndices.has(cand.poIdx)) continue;
    matchedPktByPr.set(cand.prIdx, cand.poIdx);
    usedPoIndices.add(cand.poIdx);
  }

  for (let prIdx = 0; prIdx < expectedPktRows.length; prIdx += 1) {
    const prRow = expectedPktRows[prIdx];
    const bestIdx = matchedPktByPr.has(prIdx) ? matchedPktByPr.get(prIdx) : -1;
    const lopTarget = lopAcc[prRow.lopIndex];

    if (bestIdx !== -1) {
      const poIt = poItems[bestIdx];
      const priceOk = Number(poIt.jumlahHarga) === Number(prRow.total);
      const qtyOk = Number(poIt.volume) === Number(prRow.qty);
      const status = priceOk && qtyOk ? 'Sesuai' : 'Tidak Sesuai';
      const issue = !priceOk
        ? `Nominal baris ${prRow.pr_type} tidak sama (BOQ ${formatRupiah(prRow.total)} vs PO ${formatRupiah(poIt.jumlahHarga)}).`
        : !qtyOk
          ? `Volume baris ${prRow.pr_type} tidak sama (BOQ ${prRow.qty} vs PO ${poIt.volume}).`
          : '';

      if (prRow.material_group === 'P002') {
        lopTarget.poJasa += Number(poIt.jumlahHarga) || 0;
      } else {
        lopTarget.poMaterial += Number(poIt.jumlahHarga) || 0;
      }
      lopTarget.poTotal = lopTarget.poMaterial + lopTarget.poJasa;
      lopTarget.matchedPoItems.push(poIt.item);
      if (issue) lopTarget.issues.push(issue);

      lineComparisons.push({
        prRow,
        poItem: poIt,
        status,
        issue
      });
    } else {
      const issue = `Baris ${prRow.pr_type} LOP "${prRow.lopName}" (${formatRupiah(prRow.total)}) tidak ditemukan pada item PO SAP.`;
      lopTarget.issues.push(issue);
      lineComparisons.push({
        prRow,
        poItem: null,
        status: 'Tidak Ditemukan',
        issue
      });
    }
  }

  // Exclude pure service units (AU/LS/LOT/LE) from itemized ICPP material matching.
  const matCandidates = [];
  const hintTexts = expectedMatRows.map((prRow) => normalizeMaterialHintText(prRow, sapData));
  for (let prIdx = 0; prIdx < expectedMatRows.length; prIdx += 1) {
    const prRow = expectedMatRows[prIdx];
    const hintText = hintTexts[prIdx];
    const sapIdNorm = normalizeDesignator(prRow.material_sap_id);
    const khsNorm = normalizeDesignator(prRow.designator_khs);
    for (let poIdx = 0; poIdx < poItems.length; poIdx += 1) {
      if (usedPoIndices.has(poIdx)) continue;
      const poIt = poItems[poIdx];
      if (isPureServicePoItem(poIt)) continue;

      const priceExact = Number(poIt.hargaSatuan) === Number(prRow.unit_price);
      const qtyExact = Number(poIt.volume) === Number(prRow.qty);
      const poDescNorm = normalizeDesignator(poIt.description);
      const codeMatch = Boolean(
        (sapIdNorm && poDescNorm.includes(sapIdNorm)) ||
        (khsNorm && poDescNorm.includes(khsNorm))
      );
      const sim = tokenOverlapScore(hintText, poIt.description);

      // Unclaimed PKT/PAKET PO rows require code and price agreement to match a material line.
      const eligible = isPacketPoItem(poIt)
        ? codeMatch && priceExact
        : (priceExact && qtyExact) || codeMatch || (priceExact && sim >= 0.25);
      if (!eligible) continue;

      const score = (priceExact && qtyExact ? 100 : priceExact ? 60 : 0) + (codeMatch ? 45 : 0) + sim * 25;
      matCandidates.push({ prIdx, poIdx, score });
    }
  }
  matCandidates.sort((a, b) => b.score - a.score || a.prIdx - b.prIdx || a.poIdx - b.poIdx);
  const matchedMatByPr = new Map();
  for (const cand of matCandidates) {
    if (matchedMatByPr.has(cand.prIdx) || usedPoIndices.has(cand.poIdx)) continue;
    matchedMatByPr.set(cand.prIdx, cand.poIdx);
    usedPoIndices.add(cand.poIdx);
  }

  for (let prIdx = 0; prIdx < expectedMatRows.length; prIdx += 1) {
    const prRow = expectedMatRows[prIdx];
    const bestIdx = matchedMatByPr.has(prIdx) ? matchedMatByPr.get(prIdx) : -1;
    const lopTarget = lopAcc[prRow.lopIndex];

    if (bestIdx !== -1) {
      const poIt = poItems[bestIdx];
      const priceOk = Number(poIt.hargaSatuan) === Number(prRow.unit_price);
      const qtyOk = Number(poIt.volume) === Number(prRow.qty);
      const totalOk = Number(poIt.jumlahHarga) === Number(prRow.total);
      const status = priceOk && qtyOk && totalOk ? 'Sesuai' : 'Tidak Sesuai';
      const issueParts = [];
      if (!qtyOk) issueParts.push(`qty BOQ ${prRow.qty} vs PO ${poIt.volume}`);
      if (!priceOk) issueParts.push(`harga BOQ ${formatRupiah(prRow.unit_price)} vs PO ${formatRupiah(poIt.hargaSatuan)}`);
      if (!totalOk && qtyOk && priceOk) issueParts.push(`total BOQ ${formatRupiah(prRow.total)} vs PO ${formatRupiah(poIt.jumlahHarga)}`);
      const issue = issueParts.length
        ? `Designator ${prRow.designator_khs} (${prRow.material_sap_id}) berbeda: ${issueParts.join(', ')}.`
        : '';

      lopTarget.poMaterial += Number(poIt.jumlahHarga) || 0;
      lopTarget.poTotal = lopTarget.poMaterial + lopTarget.poJasa;
      lopTarget.matchedPoItems.push(poIt.item);
      if (issue) lopTarget.issues.push(issue);

      lineComparisons.push({
        prRow,
        poItem: poIt,
        status,
        issue
      });
    } else {
      const issue = `Material ${prRow.designator_khs} (ID SAP: ${prRow.material_sap_id}, Qty ${prRow.qty}, ${formatRupiah(prRow.total)}) tidak ditemukan pada PO SAP.`;
      lopTarget.issues.push(issue);
      lineComparisons.push({
        prRow,
        poItem: null,
        status: 'Tidak Ditemukan',
        issue
      });
    }
  }

  lineComparisons.sort((a, b) => (a.prRow?.item_line || 0) - (b.prRow?.item_line || 0));

  const unmatchedPoItems = poItems.filter((_, idx) => !usedPoIndices.has(idx));
  const designatorErrors = [];

  for (const lc of lineComparisons) {
    if (lc.issue) designatorErrors.push(lc.issue);
  }
  for (const extra of unmatchedPoItems) {
    designatorErrors.push(
      `Item PO ${extra.item} "${extra.description}" (${extra.volume} ${extra.satuan}, ${formatRupiah(extra.jumlahHarga)}) tidak terdapat pada BOQ Penetapan.`
    );
  }

  const lopComparisons = lopAcc.map((lop) => {
    const selisih = lop.poTotal - lop.boqTotal;
    const ok = selisih === 0 && lop.issues.length === 0;
    return {
      ...lop,
      selisih,
      status: ok ? 'Sesuai' : 'Tidak Sesuai'
    };
  });

  if (designatorErrors.length) {
    errors.push(...designatorErrors);
    checks.push({
      key: 'designator',
      label: 'Designator & Nilai Per LOP',
      status: 'error',
      detail: `${designatorErrors.length} ketidaksesuaian ditemukan antara item PO SAP dan BOQ/PR SAP.`
    });
  } else {
    checks.push({
      key: 'designator',
      label: 'Designator & Nilai Per LOP',
      status: 'pass',
      detail: `Seluruh ${prResult.rows.length} baris PR SAP cocok dengan ${poItems.length} item PO SAP.`
    });
  }

  if (poData?.vendorName && penetapan?.mitra) {
    const a = new Set(companyTokens(penetapan.mitra));
    const b = new Set(companyTokens(poData.vendorName));
    let shared = 0;
    for (const tok of a) {
      if (b.has(tok)) shared += 1;
    }
    if (a.size > 0 && b.size > 0 && shared / Math.min(a.size, b.size) < 0.6) {
      warnings.push(
        `Nama vendor pada PO ("${poData.vendorName}") berbeda dari Mitra Penetapan ("${penetapan.mitra}").`
      );
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    checks,
    expected: {
      skema: penetapan?.skema || '-',
      skemaCode: expectedSkemaCode,
      paket,
      tanggalPenetapan: tglPen,
      tanggalKesanggupan: tglKsg,
      expectedEndFromPo,
      expectedEndFromPenetapan,
      total: expectedTotal,
      ppn: expectedPpn,
      grandTotal: expectedGrandTotal,
      prRowCount: prResult.rows.length
    },
    actual: {
      poId: poData?.poId || '',
      nomorPesanan: poData?.nomorPesanan || '',
      poDateIso: poDate,
      skemaPrefix: actualPoPrefix,
      skemaLabel: actualSkemaLabel,
      deliveryDates: uniqueDlvr,
      poAmount: actualAmount,
      vat: Number(poData?.vat) || 0,
      grandTotal: Number(poData?.grandTotal) || 0,
      itemCount: poItems.length,
      vendorName: poData?.vendorName || ''
    },
    lopComparisons,
    lineComparisons,
    unmatchedPoItems,
    prRows: prResult.rows
  };
}
