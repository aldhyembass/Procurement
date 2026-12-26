import {
  addDaysIso,
  buildKhsDesignatorIndex,
  calculatePenetapanTotals,
  findKhsSheet,
  formatDateSlash,
  getPaketForBranch
} from './penetapanStore.js';
import { formatRupiah } from './format.js';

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

const STOP_TOKENS = new Set([
  'R5KDI', 'R5MKS', 'R5PLU', 'R5PAR', 'R5BON', 'R5MDO', 'R5GTO',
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

function formatDateDots(isoOrDots) {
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

function buildPenetapanLocationsForPr(penetapan, khsData) {
  const sheet = findKhsSheet(khsData, penetapan?.khsId);
  const paket = getPaketForBranch(penetapan?.branch, sheet?.pakets || []);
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
      lop: lop.namaLop,
      wbs: lop.wbs,
      pid: lop.pid,
      service_total: serviceTotal,
      material_total: materialTotal,
      boq_items: boqItems
    };
  });

  return { paket, sheet, locations, calc };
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

  // 1. PO Number & Skema check (41=ZP01, 42=ZP02, 43=ZP03, 44=ZP04).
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

  // 2. PO Date check (must not precede Penetapan or Kesanggupan).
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

  // 3. Delivery Date check (must match end of project period).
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

  // 4. PO Amount check (exact match before PPn).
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

  // 5. Generate expected PR SAP rows and reconcile against PO line items.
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

  const isPktItem = (poIt) => cleanText(poIt.satuan).toUpperCase() === 'PKT';
  const expectedPktRows = prResult.rows.filter((r) => r.unit === 'PKT');
  const expectedMatRows = prResult.rows.filter((r) => r.unit !== 'PKT');

  // Match PKT lines (Service P002 and Material Bundle/Fallback P001).
  for (const prRow of expectedPktRows) {
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < poItems.length; i += 1) {
      if (usedPoIndices.has(i)) continue;
      const poIt = poItems[i];
      if (!isPktItem(poIt)) continue;
      const sim = tokenOverlapScore(prRow.short_text, poIt.description);
      const exactPrice = Number(poIt.jumlahHarga) === Number(prRow.total);
      const closePrice = Math.abs(Number(poIt.jumlahHarga) - Number(prRow.total)) <= 1;
      const score = (exactPrice ? 100 : closePrice ? 90 : 0) + sim * 50;
      if (score > bestScore && (exactPrice || sim >= 0.4)) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const lopTarget = lopAcc[prRow.lopIndex];
    if (bestIdx !== -1) {
      usedPoIndices.add(bestIdx);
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

  // Match itemized ICPP material lines against non-PKT PO items.
  for (const prRow of expectedMatRows) {
    const hintText = normalizeMaterialHintText(prRow, sapData);
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < poItems.length; i += 1) {
      if (usedPoIndices.has(i)) continue;
      const poIt = poItems[i];
      if (isPktItem(poIt)) continue;

      const priceExact = Number(poIt.hargaSatuan) === Number(prRow.unit_price);
      const qtyExact = Number(poIt.volume) === Number(prRow.qty);
      const codeMatch =
        normalizeDesignator(poIt.description).includes(normalizeDesignator(prRow.material_sap_id)) ||
        normalizeDesignator(poIt.description).includes(normalizeDesignator(prRow.designator_khs));
      const sim = tokenOverlapScore(hintText, poIt.description);

      let score = 0;
      if (priceExact && qtyExact) score += 100;
      else if (priceExact) score += 60;
      if (codeMatch) score += 45;
      score += sim * 25;

      // Require strong price+qty alignment or code/description match to avoid false positives.
      const eligible = (priceExact && qtyExact) || codeMatch || (priceExact && sim >= 0.25);
      if (eligible && score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const lopTarget = lopAcc[prRow.lopIndex];
    if (bestIdx !== -1) {
      usedPoIndices.add(bestIdx);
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

  // Non-blocking vendor name alignment warning.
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
