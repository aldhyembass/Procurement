import { readXlsxWorkbook } from './xlsxParser.js';
import {
  buildKhsDesignatorIndex,
  calculatePenetapanTotals,
  lookupPidByWbs
} from './penetapanStore.js';
import { normalizeDesignatorKey, normalizeSiteIdKey, normalizeWbsKey } from './ospFoValidation.js';

const MAX_XLSX_BYTES = 25 * 1024 * 1024;
const WBS_STRICT_RE = /^\d{2}[A-Z]{2}\d{2}[A-Z]\d{3}-\d{4}$/i;
const WBS_FLEX_RE = /^(?:\d{2}[A-Z]{2}\d{2}[A-Z]\d{2,4}-\d{3,5}|\d{2}[A-Z]{2,5}[-_/][A-Z0-9._/-]{4,}|[A-Z]{2,4}[-_/]\d{2}[-_/][A-Z0-9._/-]+|R\d[-_./][A-Z0-9._/-]+)$/i;
const TICKET_RE = /^INC\d{5,}$/i;
const WO_RE = /^WO\s*#?\s*\d+/i;
const CONTRACT_OR_SP_RE = /^(?:K\.?TEL|DMT\.?\d|\d+\/HK[-.\s]?\d+|C\.?TEL)/i;
const SPAN_RE = /^[A-Z0-9]{4,}\s*(?:><|<->|<|>|[-/–])\s*[A-Z0-9]{4,}$/i;
const PID_VALID_RE = /^(?:[A-Z]\d{2,3}-\d{1,5}\/\d{4}|[A-Z]{2,4}-\d{2,6}\/\d{4}|\d{2}[A-Z]{2}\d{2}[A-Z]\d{3,5})$/i;
const DROP_TOKEN_RE = /^(?:DROP|BATAL|CANCEL)$/i;

const SUMMARY_HEADER_RE = /^(?:jumlah|total|total\s*(?:qty|vol(?:ume)?|harga|nilai)|harga\s*total|subtotal|jumlah\s*harga|nilai|material|jasa|ppn|grand\s*total|keterangan|ket\.?|satuan\s*harga)$/i;
const SUMMARY_ROW_RE = /^(?:material|jasa|total|grand\s*total|sub\s*total|subtotal|ppn|dpp|jumlah|terbilang)\b/i;
const QTY_SUBHEADER_RE = /^(?:sp|vol(?:ume)?|qty|kuantitas|boq|rencana|plan|aktual)$/i;
const PRICE_SUBHEADER_RE = /^(?:harga|total|nilai|mat(?:erial)?|jasa|rp\.?|jumlah)$/i;
const RESIDUAL_AMEND_RE = /\bAMD\b|AMANDEMEN/i;

function cleanCell(val) {
  return String(val ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function densifyUpper(cells) {
  const arr = Array.isArray(cells) ? cells : [];
  return Array.from({ length: arr.length }, (_, i) => cleanCell(arr[i]).toUpperCase());
}

function parseNumberLike(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  let s = cleanCell(raw);
  if (!s || s === '-') return NaN;
  s = s.replace(/^Rp\.?\s*/i, '').replace(/\s+/g, '');
  if (!/^-?[\d.,]+$/.test(s)) return NaN;

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  let normalized = s;
  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(?:,\d{3})+$/.test(s)) {
      normalized = s.replace(/,/g, '');
    } else {
      normalized = s.replace(',', '.');
    }
  } else if (hasDot) {
    if (/^-?\d{1,3}(?:\.\d{3}){2,}$/.test(s)) {
      normalized = s.replace(/\./g, '');
    }
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

export function validateXlsxFile(file) {
  if (!file) {
    return { ok: false, error: 'Tidak ada file yang dipilih.' };
  }
  const name = String(file.name || '').toLowerCase();
  if (!name.endsWith('.xlsx')) {
    return { ok: false, error: 'Format file harus berupa Excel (.xlsx).' };
  }
  if (file.size > MAX_XLSX_BYTES) {
    return { ok: false, error: 'Ukuran file melebihi batas maksimal 25 MB.' };
  }
  if (file.size === 0) {
    return { ok: false, error: 'File Excel kosong.' };
  }
  return { ok: true, error: '' };
}

export function isWbsCode(raw) {
  const s = cleanCell(raw);
  if (!s || s === '0' || DROP_TOKEN_RE.test(s)) return false;
  if (TICKET_RE.test(s) || WO_RE.test(s) || CONTRACT_OR_SP_RE.test(s)) return false;
  return WBS_STRICT_RE.test(s) || WBS_FLEX_RE.test(s);
}

export function isStrictWbsCode(raw) {
  return WBS_STRICT_RE.test(cleanCell(raw));
}

export function isTicketNumber(raw) {
  return TICKET_RE.test(cleanCell(raw));
}

export function isWorkOrderNumber(raw) {
  return WO_RE.test(cleanCell(raw));
}

export function isContractOrSpNumber(raw) {
  return CONTRACT_OR_SP_RE.test(cleanCell(raw));
}

export function isSiteIdOrSpan(raw) {
  const s = cleanCell(raw);
  if (!s || isWbsCode(s) || isTicketNumber(s) || isWorkOrderNumber(s) || isContractOrSpNumber(s)) {
    return false;
  }
  if (s.includes('><') || s.includes('<->')) return true;
  if (SPAN_RE.test(s) && /\d{4}/.test(s) && !/\/\d{4}$/.test(s)) return true;
  return false;
}

export function isValidPidCode(raw) {
  const s = cleanCell(raw);
  if (!s || s === '-' || s === '0' || DROP_TOKEN_RE.test(s)) return false;
  if (/^\d+$/.test(s)) return false;
  if (isWbsCode(s) || isTicketNumber(s) || isWorkOrderNumber(s) || isContractOrSpNumber(s)) {
    return false;
  }
  if (isSiteIdOrSpan(s)) return false;
  return PID_VALID_RE.test(s);
}

function isDesHeaderCell(upperTxt) {
  return (
    upperTxt.includes('DESIGNATOR') ||
    upperTxt.includes('LIST SHOPPING')
  );
}

function findAnchorRow(rows, maxScan = 40) {
  const limit = Math.min(rows.length, maxScan);
  let fallback = null;

  for (let i = 0; i < limit; i += 1) {
    const upper = densifyUpper(rows[i]?.cells);
    const desHits = [];
    let hasUraian = false;
    let hasSatuan = false;

    for (let c = 0; c < upper.length; c += 1) {
      const txt = upper[c];
      if (!txt) continue;
      if (isDesHeaderCell(txt)) {
        desHits.push({ col: c, txt });
      }
      if (txt.includes('URAIAN') || txt === 'PEKERJAAN') {
        hasUraian = true;
      }
      if (txt.includes('SATUAN') || txt === 'UNIT') {
        hasSatuan = true;
      }
    }

    if (desHits.length > 0) {
      const score = 1 + (hasUraian ? 1 : 0) + (hasSatuan ? 1 : 0);
      if (score >= 2) {
        return { headerIdx: i, desHits, hasUraian, hasSatuan };
      }
      if (!fallback) {
        fallback = { headerIdx: i, desHits, hasUraian, hasSatuan };
      }
    }
  }

  return fallback;
}

function sheetHasAnchor(sheet) {
  return Boolean(findAnchorRow(sheet?.rows || [], 40));
}

function detectWorkbookArchetype(allSheets, visibleSheets) {
  const names = allSheets.map((s) => String(s.name || '').toUpperCase());
  if (allSheets.length >= 15) return 'excel_multi_sheet_package';
  const hasMitra = names.some((n) => /TA[\s_-]*MITRA/i.test(n));
  const hasMtel = names.some((n) => /TA[\s_-]*MTEL/i.test(n));
  const hasRekapan = names.some((n) => /REKAPAN/i.test(n));
  const hasJustifOrPnl = names.some((n) => /JUSTIFIKASI|\bPNL\b/i.test(n));
  if (hasMitra && hasMtel) return 'excel_dual_version';
  if (hasRekapan && (hasJustifOrPnl || visibleSheets.length >= 3)) return 'excel_pelimpahan_multi_lop';
  if (visibleSheets.length === 1) return 'excel_single_sheet';
  return 'excel_pelimpahan_multi_lop';
}

function selectBoqMitraSheet(sheets, overrideName) {
  if (overrideName) {
    const exact = sheets.find((s) => s.name === overrideName);
    if (exact) return exact;
  }

  const nonResidual = sheets.filter((s) => !RESIDUAL_AMEND_RE.test(s.name));
  const pool = nonResidual.length ? nonResidual : sheets;

  const patterns = [
    (s) => /boq.*(?:ta.*)?mitra/i.test(s.name) && !/rekap|summary|harga|khs/i.test(s.name),
    (s) => /\bta[\s_-]*mitra\b/i.test(s.name) && !/rekap|summary|harga|khs/i.test(s.name),
    (s) => /\bmitra\b/i.test(s.name) && !/rekap|summary|data\s*mitra|khs/i.test(s.name),
    (s) => /lampiran\s*penetapan|lampiran\s*sp\b/i.test(s.name),
    (s) => /boq\s*tambah\s*kurang|lampiran\s*bast/i.test(s.name),
    (s) => /\bboq\b/i.test(s.name) && !/rekap|summary|telkom|khs/i.test(s.name)
  ];

  for (const pred of patterns) {
    const found = pool.find((s) => pred(s) && sheetHasAnchor(s));
    if (found) return found;
  }
  for (const pred of patterns) {
    const found = pool.find(pred);
    if (found) return found;
  }
  return pool.find(sheetHasAnchor) || sheets.find(sheetHasAnchor) || sheets[0] || null;
}

function selectRekapanSheet(sheets, overrideName, boqSheetName) {
  if (overrideName === '__NONE__') return null;
  if (overrideName) {
    const exact = sheets.find((s) => s.name === overrideName);
    if (exact) return exact;
  }
  const nonResidual = sheets.filter(
    (s) => s.name !== boqSheetName && !RESIDUAL_AMEND_RE.test(s.name)
  );
  const byRekapan = nonResidual.find((s) => /rekapan/i.test(s.name));
  if (byRekapan) return byRekapan;

  const byRekap = nonResidual.find((s) => /rekap/i.test(s.name));
  if (byRekap) return byRekap;

  return (
    nonResidual.find((s) => /(?:summary|list\s*lop|daftar\s*lop)/i.test(s.name)) || null
  );
}

function buildUnmergedHeaderLookup(rows, maxRowIdx, merges) {
  const rowNumToIdx = new Map();
  let minRowNum = Infinity;
  let maxRowNum = -1;
  for (let i = 0; i <= maxRowIdx && i < rows.length; i += 1) {
    const rn = rows[i].rowNum || i + 1;
    rowNumToIdx.set(rn, i);
    minRowNum = Math.min(minRowNum, rn);
    maxRowNum = Math.max(maxRowNum, rn);
  }

  const grid = new Map();
  for (let i = 0; i <= maxRowIdx && i < rows.length; i += 1) {
    const row = rows[i];
    const rn = row.rowNum || i + 1;
    const cells = row.cells || [];
    for (let c = 0; c < cells.length; c += 1) {
      const val = cleanCell(cells[c]);
      if (val) {
        grid.set(`${rn}:${c}`, val);
      }
    }
  }

  if (Array.isArray(merges)) {
    for (const mg of merges) {
      if (mg.r1 > maxRowNum || mg.r2 < minRowNum) continue;
      const topLeftVal = grid.get(`${mg.r1}:${mg.c1}`);
      if (!topLeftVal) continue;
      const rEnd = Math.min(mg.r2, maxRowNum);
      for (let r = Math.max(mg.r1, minRowNum); r <= rEnd; r += 1) {
        if (!rowNumToIdx.has(r)) continue;
        for (let c = mg.c1; c <= mg.c2; c += 1) {
          if (!grid.has(`${r}:${c}`)) {
            grid.set(`${r}:${c}`, topLeftVal);
          }
        }
      }
    }
  }

  return (rowIdx, colIdx) => {
    const rn = rows[rowIdx]?.rowNum || rowIdx + 1;
    return grid.get(`${rn}:${colIdx}`) || '';
  };
}

function extractRekapanLops(sheet, pidIndex) {
  if (!sheet?.rows?.length) return [];
  const rows = sheet.rows;
  const maxScan = Math.min(rows.length, 30);
  let headerIdx = -1;
  let wbsCol = -1;
  let pidCol = -1;
  let namaCol = -1;
  let noCol = -1;

  for (let i = 0; i < maxScan; i += 1) {
    const upper = densifyUpper(rows[i].cells);
    const foundWbs = upper.findIndex(
      (c) =>
        c === 'WBS' ||
        c.includes('ID WBS') ||
        c.includes('WBS ID') ||
        c.includes('WBS LEVEL') ||
        c.includes('PROJECT ID SAP')
    );
    const foundPid = upper.findIndex(
      (c) => (c === 'PID' || c.includes('PROJECT ID') || c.includes('ID PROJECT')) && !c.includes('SAP')
    );
    const foundNama = upper.findIndex(
      (c) =>
        c.includes('NAMA LOP') ||
        c.includes('LOKASI') ||
        c === 'LOP' ||
        c.includes('NAMA PROJECT') ||
        c.includes('SITE NAME')
    );
    if (foundWbs !== -1 || (foundPid !== -1 && foundNama !== -1)) {
      headerIdx = i;
      wbsCol = foundWbs;
      pidCol = foundPid;
      namaCol = foundNama;
      noCol = upper.findIndex((c) => /^(?:NO\.?|#|NOMOR)$/.test(c));
      break;
    }
  }

  if (headerIdx === -1) return [];

  const lops = [];
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const cells = rows[i].cells || [];
    const earlyText = cells
      .slice(0, Math.max(4, wbsCol + 1))
      .map(cleanCell)
      .filter(Boolean)
      .join(' ');
    if (SUMMARY_ROW_RE.test(earlyText)) {
      continue;
    }
    const rawWbsCell = wbsCol !== -1 ? cleanCell(cells[wbsCol]) : '';
    const rawPidCell = pidCol !== -1 ? cleanCell(cells[pidCol]) : '';
    const rawNama = namaCol !== -1 ? cleanCell(cells[namaCol]) : '';
    const rawNo = noCol !== -1 ? cleanCell(cells[noCol]) : '';

    if (!rawWbsCell && !rawPidCell && !rawNama) continue;
    if (/^(?:wbs|id\s*wbs|no\.?)$/i.test(rawWbsCell)) continue;
    if (rawNo && !/^\d+$/.test(rawNo) && !rawWbsCell) continue;

    // Spec rule: "ID PROJECT" in partner sheets often contains a WBS code; check WBS regex first.
    let wbsCandidate = '';
    let pidCandidate = '';
    if (isWbsCode(rawWbsCell)) {
      wbsCandidate = rawWbsCell;
    } else if (isWbsCode(rawPidCell)) {
      wbsCandidate = rawPidCell;
    } else if (rawWbsCell === '0' || DROP_TOKEN_RE.test(rawWbsCell) || DROP_TOKEN_RE.test(rawNama)) {
      lops.push({
        index: lops.length,
        wbs: '0',
        pid: '-',
        namaLop: rawNama || 'DROP',
        isDrop: true,
        matchedPid: false
      });
      continue;
    }

    if (isValidPidCode(rawPidCell)) {
      pidCandidate = rawPidCell;
    } else if (!wbsCandidate && isValidPidCode(rawWbsCell)) {
      pidCandidate = rawWbsCell;
    }

    const fallbackWbs = wbsCandidate || (rawWbsCell && !isTicketNumber(rawWbsCell) && !isWorkOrderNumber(rawWbsCell) ? rawWbsCell : '');
    const lookup = fallbackWbs ? lookupPidByWbs(pidIndex, fallbackWbs) : null;
    const isDrop = fallbackWbs === '0' || DROP_TOKEN_RE.test(rawNama);
    lops.push({
      index: lops.length,
      wbs: lookup?.wbs || fallbackWbs,
      pid: lookup?.pid || pidCandidate || '-',
      namaLop: lookup?.nama || rawNama || '-',
      isDrop,
      matchedPid: Boolean(lookup)
    });
  }

  return lops;
}

function normalizeOcrConfusions(s) {
  return String(s || '')
    .toUpperCase()
    .replace(/5/g, 'S')
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .replace(/8/g, 'B')
    .replace(/[^A-Z0-9]/g, '');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function findFuzzyKhsSuggestion(rawDes, khsIndex) {
  if (!khsIndex || !khsIndex.size) return null;
  const query = cleanCell(rawDes).toUpperCase().replace(/^[MJ]-/, '');
  if (query.length < 3) return null;
  const queryNorm = normalizeOcrConfusions(query);
  let best = null;

  for (const [key, item] of khsIndex.entries()) {
    const candidate = String(item?.designator || key).toUpperCase();
    const maxLen = Math.max(query.length, candidate.length);
    if (Math.abs(query.length - candidate.length) > Math.max(2, Math.floor(maxLen * 0.3))) {
      continue;
    }
    const rawDist = levenshtein(query, candidate);
    const rawSim = 1 - rawDist / maxLen;
    const candNorm = normalizeOcrConfusions(candidate);
    const normMax = Math.max(queryNorm.length, candNorm.length) || 1;
    const normSim = 1 - levenshtein(queryNorm, candNorm) / normMax;
    const sim = Math.max(rawSim, normSim * 0.96);

    if (sim >= 0.72 && (!best || sim > best.similarity)) {
      best = {
        designator: item.designator,
        similarity: Number(sim.toFixed(2)),
        khsItem: item
      };
    }
  }
  return best;
}

function resolveDesignator(rawDes, khsIndex, { preferMaterial = false } = {}) {
  const clean = cleanCell(rawDes);
  if (!clean) return { designator: '', khsItem: null, matched: false, prefixType: '', suggestion: null };
  const upper = clean.toUpperCase();

  let prefixType = '';
  if (/^M-/.test(upper)) prefixType = 'M';
  else if (/^J-/.test(upper)) prefixType = 'J';

  const candidates = [upper];
  const noTrailing = upper.replace(/-+$/, '').trim();
  if (noTrailing && noTrailing !== upper) candidates.push(noTrailing);
  if (prefixType) {
    candidates.push(upper.slice(2).trim());
    if (noTrailing.length > 2) candidates.push(noTrailing.slice(2).trim());
  }

  if (khsIndex) {
    for (const cand of candidates) {
      if (cand && khsIndex.has(cand)) {
        const item = khsIndex.get(cand);
        return {
          designator: item.designator,
          khsItem: item,
          matched: true,
          prefixType: prefixType || (preferMaterial ? 'M' : ''),
          suggestion: null
        };
      }
    }
  }

  const suggestion = findFuzzyKhsSuggestion(clean, khsIndex);
  return {
    designator: clean,
    khsItem: null,
    matched: false,
    prefixType: prefixType || (preferMaterial ? 'M' : ''),
    suggestion
  };
}

function extractBoqMatrix(sheet, khsIndex, rekapanLops, pidIndex, warnings) {
  const rows = sheet?.rows || [];
  if (!rows.length) {
    return {
      lokasi: [],
      detectedProjectName: '',
      detectedPaket: '',
      detectedWoNumber: '',
      lopColumnCount: 0,
      skippedDropCount: 0,
      unmatchedDesignators: 0,
      duplicateDesignatorsSkipped: 0,
      suggestions: [],
      hasFooterTotals: false
    };
  }

  const anchor = findAnchorRow(rows, 40);
  if (!anchor) {
    warnings.push(
      `Kolom "DESIGNATOR" / "LIST SHOPPING" tidak ditemukan di sheet "${sheet.name}". Pilih sheet BOQ lain bila diperlukan.`
    );
    return {
      lokasi: [],
      detectedProjectName: '',
      detectedPaket: '',
      detectedWoNumber: '',
      lopColumnCount: 0,
      skippedDropCount: 0,
      unmatchedDesignators: 0,
      duplicateDesignatorsSkipped: 0,
      suggestions: [],
      hasFooterTotals: false
    };
  }

  const { headerIdx, desHits } = anchor;
  let desCol = desHits[0].col;
  let matDesCol = -1;
  let jasaDesCol = -1;

  const anchorUpper = densifyUpper(rows[headerIdx].cells);
  const nextUpper = densifyUpper(rows[headerIdx + 1]?.cells);
  for (const hit of desHits) {
    const combo = `${anchorUpper[hit.col] || ''} ${nextUpper[hit.col] || ''}`;
    if (combo.includes('MATERIAL') && matDesCol === -1) {
      matDesCol = hit.col;
    } else if (combo.includes('JASA') && jasaDesCol === -1) {
      jasaDesCol = hit.col;
    }
  }
  if (matDesCol !== -1 || jasaDesCol !== -1) {
    desCol = matDesCol !== -1 ? matDesCol : jasaDesCol;
  }

  let detectedProjectName = '';
  let detectedPaket = '';
  let detectedWoNumber = '';
  for (let i = 0; i < headerIdx; i += 1) {
    const line = (rows[i].cells || []).map(cleanCell).filter(Boolean).join(' ');
    if (!detectedProjectName) {
      const pm = line.match(/(?:PROJECT|PROYEK)\s*[:=]\s*(.+)$/i);
      if (pm && cleanCell(pm[1])) {
        detectedProjectName = cleanCell(pm[1]);
      }
    }
    if (!detectedPaket) {
      const pk = line.match(/\bPAKET[\s_-]*(\d{1,2})\b/i);
      if (pk) {
        detectedPaket = `Paket-${pk[1]}`;
      }
    }
    if (!detectedWoNumber) {
      const wo = line.match(/\bWO\s*#?\s*\d+/i);
      if (wo) detectedWoNumber = wo[0].replace(/\s+/g, '');
    }
  }

  let uraianCol = -1;
  let satuanCol = -1;
  let matPriceCol = -1;
  let jasaPriceCol = -1;
  let headerEndIdx = headerIdx;

  // Scan the multi-row Excel header band (up to 6 rows below anchor row).
  const headerBandEnd = Math.min(rows.length - 1, headerIdx + 6);
  for (let r = headerIdx; r <= headerBandEnd; r += 1) {
    const cells = rows[r].cells || [];
    const upper = densifyUpper(cells);

    if (r === headerIdx) {
      uraianCol = upper.findIndex((c) => c.includes('URAIAN'));
      satuanCol = upper.findIndex((c) => c.includes('SATUAN') || c === 'UNIT');
    }

    const leftBound = Math.max(desCol, matDesCol, jasaDesCol, satuanCol);
    for (let c = 0; c < upper.length; c += 1) {
      const txt = upper[c];
      if (!txt) continue;
      if (!detectedPaket) {
        const pk = txt.match(/\bPAKET[\s_-]*(\d{1,2})\b/i);
        if (pk) detectedPaket = `Paket-${pk[1]}`;
      }
      if (matPriceCol === -1 && (txt === 'MATERIAL' || txt.includes('HARGA MATERIAL') || txt === 'MAT')) {
        if (c > leftBound) matPriceCol = c;
      } else if (jasaPriceCol === -1 && (txt === 'JASA' || txt.includes('HARGA JASA'))) {
        if (c > leftBound) jasaPriceCol = c;
      }
    }

    if (r > headerIdx) {
      const desCell = cleanCell(cells[desCol]) || (jasaDesCol !== -1 ? cleanCell(cells[jasaDesCol]) : '');
      const matCell = matPriceCol !== -1 ? parseNumberLike(cells[matPriceCol]) : NaN;
      const jasaCell = jasaPriceCol !== -1 ? parseNumberLike(cells[jasaPriceCol]) : NaN;
      const isDataDesignator =
        desCell &&
        !SUMMARY_HEADER_RE.test(desCell) &&
        !isDesHeaderCell(desCell.toUpperCase()) &&
        (Number.isFinite(matCell) || Number.isFinite(jasaCell));
      const isCategoryBand =
        /^[A-Z]$/.test(cleanCell(cells[0])) &&
        Boolean(cleanCell(cells[1] || cells[desCol])) &&
        !Number.isFinite(matCell);
      if (isDataDesignator || isCategoryBand) {
        break;
      }
      const hasSubHeader = upper.some(
        (t) =>
          t === 'MATERIAL' ||
          t === 'JASA' ||
          t === 'SP' ||
          QTY_SUBHEADER_RE.test(t) ||
          isWbsCode(t) ||
          t.includes('LOP')
      );
      if (hasSubHeader) {
        headerEndIdx = r;
      }
    }
  }

  // Unmerge ALL cells across rows 0..headerEndIdx so row 2-5 metadata above header propagates accurately.
  const getHeaderCell = buildUnmergedHeaderLookup(rows, headerEndIdx, sheet.merges || []);
  const lopStartCol =
    Math.max(jasaPriceCol, matPriceCol, satuanCol, uraianCol, desCol, matDesCol, jasaDesCol) + 1;

  let maxCol = lopStartCol;
  for (let r = 0; r <= headerEndIdx; r += 1) {
    maxCol = Math.max(maxCol, (rows[r].cells || []).length);
  }
  const sampleEnd = Math.min(rows.length, headerEndIdx + 60);
  for (let r = headerEndIdx + 1; r < sampleEnd; r += 1) {
    maxCol = Math.max(maxCol, (rows[r].cells || []).length);
  }
  if (Array.isArray(sheet.merges)) {
    for (const mg of sheet.merges) {
      if (mg.r1 <= (rows[headerEndIdx]?.rowNum || headerEndIdx + 1)) {
        maxCol = Math.max(maxCol, mg.c2 + 1);
      }
    }
  }

  const candidateCols = [];
  for (let c = lopStartCol; c < maxCol; c += 1) {
    const bandTokens = [];
    const seenTok = new Set();
    for (let r = 0; r <= headerEndIdx; r += 1) {
      const txt = getHeaderCell(r, c);
      if (!txt) continue;
      if (r >= Math.max(0, headerIdx - 4) || isWbsCode(txt) || isSiteIdOrSpan(txt) || isValidPidCode(txt) || DROP_TOKEN_RE.test(txt)) {
        const key = txt.toUpperCase();
        if (!seenTok.has(key)) {
          seenTok.add(key);
          bandTokens.push(txt);
        }
      }
    }
    const topTxt = getHeaderCell(headerIdx, c).toUpperCase();
    const botTxt = getHeaderCell(headerEndIdx, c).toUpperCase();

    const isExplicitSummary =
      SUMMARY_HEADER_RE.test(topTxt) ||
      (candidateCols.length > 0 &&
        /^(?:JUMLAH|TOTAL|SUBTOTAL|HARGA TOTAL|TOTAL HARGA|GRAND TOTAL|NILAI TOTAL)$/i.test(botTxt));
    if (isExplicitSummary && candidateCols.length > 0) {
      break;
    }
    if (SUMMARY_HEADER_RE.test(topTxt) && bandTokens.length === 1) {
      continue;
    }

    let hasNumericData = false;
    for (let r = headerEndIdx + 1; r < sampleEnd; r += 1) {
      const n = parseNumberLike(rows[r].cells?.[c]);
      if (Number.isFinite(n) && n > 0) {
        hasNumericData = true;
        break;
      }
    }
    if (bandTokens.length > 0 || hasNumericData) {
      candidateCols.push({ col: c, botTxt, bandTokens });
    }
  }

  // If sub-columns repeat per LOP (e.g. SP | Harga | SP | Harga), pick only quantity sub-columns.
  const qtyTagged = candidateCols.filter((item) => QTY_SUBHEADER_RE.test(item.botTxt));
  const hasInterleavedPrice = candidateCols.some((item) => PRICE_SUBHEADER_RE.test(item.botTxt));
  const rawLopCols =
    qtyTagged.length > 0 && (hasInterleavedPrice || qtyTagged.length < candidateCols.length)
      ? qtyTagged
      : candidateCols.filter((item) => !PRICE_SUBHEADER_RE.test(item.botTxt) || qtyTagged.length === 0);

  // Extract metadata per BOQ column from unmerged rows 0..headerEndIdx; skip DROP columns.
  const lopCols = [];
  const boqColMeta = [];
  let skippedDropCount = 0;

  for (const info of rawLopCols) {
    let wbs = '';
    let pid = '';
    let siteId = '';
    let ticketNumber = '';
    let woNumber = '';
    let namaLop = '';
    let isDrop = false;

    for (const tok of info.bandTokens) {
      if (DROP_TOKEN_RE.test(tok)) {
        isDrop = true;
        continue;
      }
      if (QTY_SUBHEADER_RE.test(tok) || /^\d{1,3}$/.test(tok)) continue;
      if (tok === '0') {
        isDrop = true;
        continue;
      }
      if (/^(?:PROJECT|PROYEK|MITRA|NO\.?\s*SP|LAMPIRAN|BILL OF|BOQ|VOLUME|QTY|HARGA|SATUAN)\b/i.test(tok)) {
        continue;
      }
      if (!ticketNumber && isTicketNumber(tok)) {
        ticketNumber = tok;
      } else if (!woNumber && isWorkOrderNumber(tok)) {
        woNumber = tok;
      } else if (isContractOrSpNumber(tok)) {
        continue;
      } else if (!wbs && isWbsCode(tok)) {
        wbs = tok;
      } else if (!siteId && isSiteIdOrSpan(tok)) {
        siteId = tok;
      } else if (!pid && isValidPidCode(tok)) {
        pid = tok;
      } else if (!namaLop && tok.length >= 3 && !/^PAKET[\s_-]*\d+/i.test(tok)) {
        namaLop = tok;
      }
    }

    if (isDrop && !wbs) {
      skippedDropCount += 1;
      continue;
    }

    const found = wbs ? lookupPidByWbs(pidIndex, wbs) : null;
    lopCols.push(info);
    boqColMeta.push({
      wbs: found?.wbs || wbs,
      pid: found?.pid || pid || '-',
      siteId,
      ticketNumber,
      woNumber: woNumber || detectedWoNumber,
      namaLop: found?.nama || namaLop || '-',
      matchedPid: Boolean(found),
      rawBoqWbs: wbs,
      rawBoqPid: pid
    });
  }

  if (skippedDropCount > 0) {
    warnings.push(`${skippedDropCount} kolom LOP berstatus DROP dilewati otomatis sesuai spesifikasi.`);
  }

  // Filter out DROP rows from REKAPAN before alignment.
  const activeRekapan = rekapanLops.filter((r) => !r.isDrop);
  const usedRekIndices = new Set();

  if (activeRekapan.length > 0 && lopCols.length > 0 && activeRekapan.length !== lopCols.length) {
    warnings.push(
      `Jumlah baris WBS aktif di REKAPAN (${activeRekapan.length}) berbeda dengan jumlah kolom LOP di "${sheet.name}" (${lopCols.length}). Sistem mencocokkan berdasarkan Nama LOP lalu urutan kolom.`
    );
  }

  const findMatchingRekapan = (colMeta, colIndex) => {
    if (!activeRekapan.length) return null;
    const normName = cleanCell(colMeta?.namaLop).toUpperCase();
    if (normName && normName !== '-') {
      const idx = activeRekapan.findIndex(
        (rk, ri) =>
          !usedRekIndices.has(ri) &&
          cleanCell(rk.namaLop).toUpperCase() === normName
      );
      if (idx !== -1) {
        usedRekIndices.add(idx);
        return activeRekapan[idx];
      }
    }
    if (colIndex < activeRekapan.length && !usedRekIndices.has(colIndex)) {
      usedRekIndices.add(colIndex);
      return activeRekapan[colIndex];
    }
    return null;
  };

  // Source of truth: BOQ main sheet first; REKAPAN enriches missing fields and flags mismatches.
  const alignedCount = lopCols.length > 0 ? lopCols.length : activeRekapan.length;
  const lokasi = [];
  for (let i = 0; i < alignedCount; i += 1) {
    const colMeta = boqColMeta[i] || null;
    const rek = findMatchingRekapan(colMeta, i);

    const wbs = colMeta?.wbs || rek?.wbs || `LOP-${i + 1}`;
    const pid =
      colMeta?.pid && colMeta.pid !== '-'
        ? colMeta.pid
        : rek?.pid && rek.pid !== '-'
          ? rek.pid
          : '-';
    const namaLop =
      colMeta?.namaLop && colMeta.namaLop !== '-'
        ? colMeta.namaLop
        : rek?.namaLop && rek.namaLop !== '-'
          ? rek.namaLop
          : '-';

    const rekapanMismatch = [];
    if (
      colMeta?.rawBoqWbs &&
      rek?.wbs &&
      normalizeWbsKey(colMeta.rawBoqWbs) !== normalizeWbsKey(rek.wbs)
    ) {
      rekapanMismatch.push(`WBS BOQ "${colMeta.rawBoqWbs}" berbeda dengan REKAPAN "${rek.wbs}"`);
    }
    if (
      colMeta?.rawBoqPid &&
      rek?.pid &&
      rek.pid !== '-' &&
      colMeta.rawBoqPid.toUpperCase() !== rek.pid.toUpperCase()
    ) {
      rekapanMismatch.push(`PID BOQ "${colMeta.rawBoqPid}" berbeda dengan REKAPAN "${rek.pid}"`);
    }
    if (rekapanMismatch.length) {
      warnings.push(`Perbedaan referensi di ${wbs}: ${rekapanMismatch.join('; ')}. Nilai sheet BOQ utama diprioritaskan.`);
    }

    const wbsValid = isStrictWbsCode(wbs) || isWbsCode(wbs);
    lokasi.push({
      wbs,
      pid,
      siteId: colMeta?.siteId || '',
      ticketNumber: colMeta?.ticketNumber || '',
      woNumber: colMeta?.woNumber || detectedWoNumber || '',
      namaLop,
      matchedPid: Boolean(colMeta?.matchedPid || rek?.matchedPid),
      wbsValid,
      rekapanMismatch,
      reportedMaterial: null,
      reportedJasa: null,
      reportedTotal: null,
      computedFromSheet: 0,
      isComputedTotal: true,
      mathCheckStatus: 'skipped',
      validationStatus: 'valid',
      issues: [],
      boq: []
    });
  }

  let unmatchedDesignators = 0;
  const seenDesignatorsPerLop = lokasi.map(() => new Set());
  const dupDesignatorCounts = lokasi.map(() => 0);
  const suggestionMap = new Map();
  let inFooter = false;
  let hasFooterTotals = false;

  const pushBoqEntry = (desRaw, preferMaterial, cells) => {
    const { designator, khsItem, matched, prefixType, suggestion } = resolveDesignator(
      desRaw,
      khsIndex,
      { preferMaterial }
    );
    if (!designator) return;

    const matUnit = matPriceCol !== -1 ? parseNumberLike(cells[matPriceCol]) : NaN;
    const jasaUnit = jasaPriceCol !== -1 ? parseNumberLike(cells[jasaPriceCol]) : NaN;
    let useMaterial = preferMaterial;
    if (prefixType === 'M') {
      useMaterial = true;
    } else if (prefixType === 'J') {
      useMaterial = false;
    } else if (!preferMaterial) {
      if (matPriceCol !== -1) {
        useMaterial = Number.isFinite(matUnit) && matUnit > 0;
      } else if (khsItem) {
        const samplePaket = Object.values(khsItem.prices || {})[0];
        useMaterial = Boolean(samplePaket?.material > 0 && !(samplePaket?.jasa > 0));
      }
    }

    const desKey = normalizeDesignatorKey(designator, khsIndex);
    let rowHasQty = false;
    for (let i = 0; i < lopCols.length; i += 1) {
      const qtyVal = parseNumberLike(cells[lopCols[i].col]);
      if (Number.isFinite(qtyVal) && qtyVal > 0 && lokasi[i]) {
        if (desKey && seenDesignatorsPerLop[i].has(desKey)) {
          dupDesignatorCounts[i] += 1;
          continue;
        }
        if (desKey) {
          seenDesignatorsPerLop[i].add(desKey);
        }
        const sheetRowSum =
          ((useMaterial && Number.isFinite(matUnit) && matUnit > 0 ? matUnit : 0) +
            (Number.isFinite(jasaUnit) && jasaUnit > 0 ? jasaUnit : 0)) *
          qtyVal;
        lokasi[i].computedFromSheet += Math.round(sheetRowSum);
        lokasi[i].boq.push({
          designator,
          qty: qtyVal,
          useMaterial,
          matched,
          suggestedDesignator: suggestion?.designator || '',
          similarity: suggestion?.similarity || 0
        });
        rowHasQty = true;
      }
    }

    if (rowHasQty && !matched) {
      unmatchedDesignators += 1;
      if (suggestion && !suggestionMap.has(designator.toUpperCase())) {
        suggestionMap.set(designator.toUpperCase(), {
          original: designator,
          suggested: suggestion.designator,
          similarity: suggestion.similarity
        });
      }
    }
  };

  for (let r = headerEndIdx + 1; r < rows.length; r += 1) {
    const cells = rows[r].cells || [];
    const desRaw = cleanCell(cells[desCol]);
    const matDesRaw = matDesCol !== -1 ? cleanCell(cells[matDesCol]) : '';
    const jasaDesRaw = jasaDesCol !== -1 && jasaDesCol !== matDesCol ? cleanCell(cells[jasaDesCol]) : '';
    const uraianRaw = uraianCol !== -1 ? cleanCell(cells[uraianCol]) : '';
    const matLabelRaw = matPriceCol !== -1 ? cleanCell(cells[matPriceCol]) : '';
    const firstRaw = cleanCell(cells[0]);
    const footerLabel = [firstRaw, uraianRaw, desRaw, matLabelRaw].find((t) =>
      SUMMARY_ROW_RE.test(t)
    );

    if (
      footerLabel &&
      (inFooter ||
        (!desRaw && SUMMARY_ROW_RE.test(matLabelRaw)) ||
        (!desRaw && SUMMARY_ROW_RE.test(uraianRaw)) ||
        SUMMARY_ROW_RE.test(desRaw) ||
        (!desRaw && !uraianRaw && SUMMARY_ROW_RE.test(firstRaw)))
    ) {
      inFooter = true;
      const upperLbl = footerLabel.toUpperCase();
      for (let i = 0; i < lopCols.length; i += 1) {
        const val = parseNumberLike(cells[lopCols[i].col]);
        if (!Number.isFinite(val) || val < 0 || !lokasi[i]) continue;
        hasFooterTotals = true;
        lokasi[i].isComputedTotal = false;
        if (/^MATERIAL\b/.test(upperLbl)) lokasi[i].reportedMaterial = Math.round(val);
        else if (/^JASA\b/.test(upperLbl)) lokasi[i].reportedJasa = Math.round(val);
        else if (/^(?:TOTAL|SUB\s*TOTAL|SUBTOTAL)\b/.test(upperLbl) && lokasi[i].reportedTotal === null) {
          lokasi[i].reportedTotal = Math.round(val);
        }
      }
      continue;
    }

    if (inFooter) continue;
    if (!desRaw && !matDesRaw && !jasaDesRaw) continue;

    // Skip section category rows (e.g. "A | KABEL & PENYAMBUNGAN").
    if (
      /^[A-Z]$/.test(firstRaw) &&
      !Number.isFinite(parseNumberLike(cells[matPriceCol])) &&
      !Number.isFinite(parseNumberLike(cells[jasaPriceCol]))
    ) {
      continue;
    }
    if (/^(?:designator|kode|list\s*shopping)$/i.test(desRaw)) continue;

    if (matDesCol !== -1 && jasaDesCol !== -1 && matDesCol !== jasaDesCol) {
      if (matDesRaw) pushBoqEntry(matDesRaw, true, cells);
      if (jasaDesRaw) pushBoqEntry(jasaDesRaw, false, cells);
    } else {
      pushBoqEntry(desRaw || matDesRaw || jasaDesRaw, false, cells);
    }
  }

  const totalDupSkipped = dupDesignatorCounts.reduce((sum, n) => sum + n, 0);
  if (totalDupSkipped > 0) {
    const affected = lokasi
      .map((l, idx) => (dupDesignatorCounts[idx] > 0 ? `${l.wbs} (${dupDesignatorCounts[idx]})` : ''))
      .filter(Boolean);
    warnings.push(
      `${totalDupSkipped} baris designator duplikat dalam 1 LOP dilewati otomatis: ${affected.slice(0, 3).join(', ')}${affected.length > 3 ? ', ...' : ''}.`
    );
  }

  const emptyLops = lokasi.filter((l) => l.boq.length === 0);
  if (emptyLops.length > 0 && lokasi.length > 0) {
    warnings.push(
      `${emptyLops.length} LOP tidak memiliki kuantitas > 0 pada sheet "${sheet.name}" (${emptyLops
        .slice(0, 3)
        .map((l) => l.wbs)
        .join(', ')}${emptyLops.length > 3 ? ', ...' : ''}).`
    );
  }

  // Layer 2 & 3 HITL status classification per LOP.
  lokasi.forEach((lok) => {
    const issues = [];
    if (!lok.wbsValid) {
      issues.push({ level: 'error', message: `Format WBS "${lok.wbs}" belum sesuai pola SAP.` });
    }
    if (lok.rekapanMismatch.length) {
      issues.push({ level: 'warning', message: lok.rekapanMismatch.join('; ') });
    }
    const unmatchedCount = lok.boq.filter((r) => !r.matched).length;
    if (unmatchedCount > 0) {
      issues.push({ level: 'warning', message: `${unmatchedCount} designator belum cocok dengan Master KHS.` });
    }
    if (lok.reportedTotal !== null && lok.computedFromSheet > 0) {
      const diff = Math.abs(lok.reportedTotal - lok.computedFromSheet);
      if (diff > 1) {
        lok.mathCheckStatus = 'mismatch';
        issues.push({
          level: 'warning',
          message: `Selisih total sheet (${lok.reportedTotal}) vs hitung baris (${lok.computedFromSheet}).`
        });
      } else {
        lok.mathCheckStatus = 'passed';
      }
    }
    if (!lok.boq.length) {
      issues.push({ level: 'warning', message: 'Tidak ada item BOQ dengan kuantitas > 0.' });
    }
    lok.issues = issues;
    if (issues.some((x) => x.level === 'error')) {
      lok.validationStatus = 'error';
    } else if (issues.some((x) => x.level === 'warning')) {
      lok.validationStatus = 'warning';
    } else {
      lok.validationStatus = 'valid';
    }
  });

  return {
    lokasi,
    detectedProjectName,
    detectedPaket,
    detectedWoNumber,
    lopColumnCount: lopCols.length,
    skippedDropCount,
    unmatchedDesignators,
    duplicateDesignatorsSkipped: totalDupSkipped,
    suggestions: [...suggestionMap.values()],
    hasFooterTotals
  };
}

export async function parsePelimpahanBoqExcel(
  arrayBuffer,
  {
    fileName = '',
    khsSheet = null,
    pidIndex = null,
    boqSheetName = '',
    rekapanSheetName = '',
    usedWbsIndex = null,
    includeHiddenSheets = false
  } = {}
) {
  const workbook = await readXlsxWorkbook(arrayBuffer);
  const allSheets = workbook.sheets || [];
  const hiddenSheetCount = allSheets.filter((s) => s.hidden).length;
  const visibleSheets = includeHiddenSheets
    ? allSheets
    : allSheets.filter((s) => !s.hidden);
  const candidateSheets = visibleSheets.length ? visibleSheets : allSheets;
  const sheetNames = candidateSheets.map((s) => s.name);
  const warnings = [];

  const archetype = detectWorkbookArchetype(allSheets, candidateSheets);
  if (!includeHiddenSheets && hiddenSheetCount > 0) {
    warnings.push(`${hiddenSheetCount} sheet tersembunyi (hidden) diabaikan untuk menghindari residu template proyek lama.`);
  }

  const boqSheet = selectBoqMitraSheet(candidateSheets, boqSheetName);
  if (!boqSheet) {
    throw new Error('Sheet BOQ TA MITRA tidak ditemukan di dalam file Excel.');
  }

  const rekapanSheet = selectRekapanSheet(candidateSheets, rekapanSheetName, boqSheet.name);
  const rekapanLops = rekapanSheet ? extractRekapanLops(rekapanSheet, pidIndex) : [];
  if (!rekapanSheet) {
    warnings.push('Sheet REKAPAN tidak ditemukan; sistem menggunakan metadata WBS & Span dari header kolom BOQ.');
  } else if (!rekapanLops.length) {
    warnings.push(`Kolom WBS tidak terdeteksi pada sheet "${rekapanSheet.name}". Periksa pilihan sheet REKAPAN.`);
  }

  const khsIndex = buildKhsDesignatorIndex(khsSheet);
  const extracted = extractBoqMatrix(boqSheet, khsIndex, rekapanLops, pidIndex, warnings);

  // Allow duplicate WBS within the same Excel when SITE-ID differs; only flag external conflicts.
  const internalGroups = new Map();
  extracted.lokasi.forEach((lok, idx) => {
    const key = normalizeWbsKey(lok.wbs);
    lok.usedConflict = usedWbsIndex && key ? usedWbsIndex.get(key) || null : null;
    if (!key) return;
    if (!internalGroups.has(key)) internalGroups.set(key, []);
    internalGroups.get(key).push({ lok, idx });
  });

  for (const [, group] of internalGroups.entries()) {
    if (group.length > 1) {
      const seenSites = new Set();
      for (const { lok } of group) {
        const sKey = normalizeSiteIdKey(lok.siteId);
        if (!sKey) {
          lok.issues.push({
            level: 'warning',
            message: 'WBS duplikat dalam file ini; isi SITE-ID agar tiap LOP dapat dibedakan.'
          });
          if (lok.validationStatus === 'valid') lok.validationStatus = 'warning';
        } else if (seenSites.has(sKey)) {
          lok.issues.push({
            level: 'warning',
            message: `SITE-ID "${lok.siteId}" terduplikasi pada WBS yang sama.`
          });
          if (lok.validationStatus === 'valid') lok.validationStatus = 'warning';
        } else {
          seenSites.add(sKey);
        }
      }
    }
  }

  const conflictingLops = extracted.lokasi.filter((l) => Boolean(l.usedConflict));
  if (conflictingLops.length > 0) {
    const previewList = conflictingLops
      .slice(0, 3)
      .map((l) => `${l.wbs} (${l.usedConflict.primaryId})`)
      .join(', ');
    warnings.push(
      `${conflictingLops.length} WBS sudah terdaftar di dokumen lain dan dibatasi: ${previewList}${conflictingLops.length > 3 ? ', ...' : ''}.`
    );
  }

  const paketForEstimate = extracted.detectedPaket || khsSheet?.pakets?.[0] || 'Paket-9';
  const totals = calculatePenetapanTotals(extracted.lokasi, khsIndex, paketForEstimate);
  const totalBoqRows = extracted.lokasi.reduce((sum, l) => sum + l.boq.length, 0);
  const matchedBoqRows = extracted.lokasi.reduce(
    (sum, l) => sum + l.boq.filter((r) => r.matched).length,
    0
  );

  return {
    fileName: String(fileName || ''),
    archetype,
    sheetNames,
    allSheetNames: allSheets.map((s) => s.name),
    hiddenSheetCount,
    includeHiddenSheets: Boolean(includeHiddenSheets),
    selectedBoqSheet: boqSheet.name,
    selectedRekapanSheet: rekapanSheet ? rekapanSheet.name : '__NONE__',
    detectedProjectName: extracted.detectedProjectName,
    detectedPaket: extracted.detectedPaket,
    detectedWoNumber: extracted.detectedWoNumber,
    hasFooterTotals: extracted.hasFooterTotals,
    suggestions: extracted.suggestions,
    lokasi: extracted.lokasi,
    warnings,
    stats: {
      lopCount: extracted.lokasi.length,
      conflictingLopCount: conflictingLops.length,
      allowedLopCount: extracted.lokasi.length - conflictingLops.length,
      rekapanCount: rekapanLops.length,
      lopColumnCount: extracted.lopColumnCount,
      skippedDropCount: extracted.skippedDropCount,
      totalBoqRows,
      matchedBoqRows,
      unmatchedBoqRows: totalBoqRows - matchedBoqRows,
      unmatchedDesignators: extracted.unmatchedDesignators,
      duplicateDesignatorsSkipped: extracted.duplicateDesignatorsSkipped,
      suggestionCount: extracted.suggestions.length,
      estimatedTotal: totals.total,
      estimatedGrandTotal: totals.grandTotal,
      lopSubtotals: totals.lops.map((l) => l.subtotal)
    }
  };
}
