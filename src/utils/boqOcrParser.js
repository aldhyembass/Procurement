import { extractPdfPages } from './sapPoParser.js';

const WBS_STRICT_RE = /\b(\d{2}[A-Z]{2}\d{2}[A-Z]\d{3}-\d{4})\b/i;
const WBS_LOOSE_RE = /\b(\d{2}[A-Z]{2}\d{2}[A-Z0-9]\d{3}-\d{4})\b/i;
const TICKET_RE = /^INC\d{5,}$/i;
const WO_RE = /^WO\s*#?\s*\d+/i;
const CONTRACT_RE = /^(?:K\.?TEL|DMT\.?\d|\d+\/HK[-.\s]?\d+|C\.?TEL)/i;
const SPAN_RE = /^[A-Z0-9]{4,}\s*(?:><|<->|<|>|[-/])\s*[A-Z0-9]{4,}$/i;
const PID_RE = /\b([A-Z]\d{2,3}-\d{1,5}\/\d{4}|[A-Z]{2,4}-\d{2,6}\/\d{4})\b/i;
const SUMMARY_ROW_RE = /^(?:material|jasa|total|grand\s*total|sub\s*total|subtotal|ppn|dpp|jumlah|terbilang|tim\s+uji|mengetahui|pt\.?\s*telkom)/i;
const UNIT_TOKENS = new Set(['PCS', 'UNIT', 'METER', 'M', 'CORE', 'SET', 'PAKET', 'PKT', 'BUAH', 'BH', 'NODE', 'TITIK', 'LOT', 'BATANG', 'BTG', 'ROLL', 'BOX', 'KG', 'LS', 'LINE', 'SPAN']);

const OCR_LOCAL_SCRIPT = './ocr/tesseract.min.js';
const OCR_LOCAL_WORKER = './ocr/worker.min.js';
const OCR_LOCAL_CORE = './ocr/';
const OCR_LOCAL_LANG = './ocr';
const OCR_CDN_SCRIPT = 'https://cdn.jsdelivr.net/npm/tesseract.js@7/dist/tesseract.min.js';

let tesseractRuntimePromise = null;

function cleanText(raw) {
  return String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanOcrNumToken(txt) {
  return String(txt || '').replace(/[!°\]\[|(){}'"`~]+/g, '').trim();
}

export function parseIndonesianNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  let s = cleanText(raw);
  if (!s || s === '-' || s === '.' || s === ',') return null;
  s = s.replace(/^Rp\.?\s*/i, '').replace(/^[|lI]+(?=\d)/, '').replace(/[✓✔☑✗×]+/g, '').replace(/\s+/g, '');
  if (!s || s === '-') return null;
  if (!/^-?[\d.,]+$/.test(s)) return null;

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
    if (/^-?\d{1,3}(?:\.\d{3})+$/.test(s)) {
      normalized = s.replace(/\./g, '');
    }
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

function levenshtein(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const m = s1.length;
  const n = s2.length;
  if (!m) return n;
  if (!n) return m;
  const prev = new Array(n + 1);
  const curr = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function stripAffixPunctuation(raw) {
  let s = cleanText(raw)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/^[\|\[\]{}'"`\u2018\u2019.,;:=~()]+/, '');
  while (s.length > 0) {
    const ch = s[s.length - 1];
    if ('|[]{\}\'`\u2018\u2019.,;:=~()'.includes(ch)) {
      s = s.slice(0, -1);
      continue;
    }
    if (ch === '"') {
      const prev = s.length >= 2 ? s[s.length - 2] : '';
      if (/\d/.test(prev)) break;
      s = s.slice(0, -1);
      continue;
    }
    break;
  }
  return s.trim();
}

function stripDesignatorAffixes(raw) {
  let key = stripAffixPunctuation(raw).toUpperCase();
  key = key.replace(/^(?:M|J)-/, '');
  key = key.replace(/-MTEL$/i, '');
  key = key.replace(/[^A-Z0-9./\-$" ]+/g, '').replace(/\s+/g, ' ').trim();
  return key;
}

function buildConfusableVariants(key) {
  const variants = new Set([key]);
  const swaps = [
    [/\$/g, 'S'],
    [/5/g, 'S'],
    [/0/g, 'O'],
    [/1/g, 'I'],
    [/8/g, 'B'],
    [/\./g, '-']
  ];
  for (const [re, rep] of swaps) {
    variants.add(key.replace(re, rep));
  }
  const allSwapped = key
    .replace(/\$/g, 'S')
    .replace(/5/g, 'S')
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .replace(/8/g, 'B')
    .replace(/\./g, '-');
  variants.add(allSwapped);
  // Handle OCR confusing trailing D as 0 (e.g. ADSS-120 -> ADSS-12D)
  if (/0$/.test(key)) {
    variants.add(key.replace(/0$/, 'D'));
    variants.add(allSwapped.replace(/0$/, 'D'));
  }
  if (/O$/.test(allSwapped)) {
    variants.add(allSwapped.replace(/O$/, 'D'));
  }
  return [...variants];
}

function expandSlashVariants(key) {
  const m = String(key || '').match(/^(.*?)([A-Z0-9]+)\/([A-Z0-9]+)(.*)$/);
  if (!m) return [];
  const [, pre, left, right, post] = m;
  // Skip numeric fractions like 3/8" or 1/2
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) return [];
  return [`${pre}${left}${post}`, `${pre}${right}${post}`];
}

function trailingSegment(key) {
  const idx = String(key || '').lastIndexOf('-');
  return idx >= 0 ? key.slice(idx + 1) : key;
}

export function matchDesignatorToKhs(rawDesignator, khsIndex, { spSet = null } = {}) {
  const cleaned = stripAffixPunctuation(rawDesignator);
  if (!cleaned) {
    return { matched: false, canonical: '', suggested: '', similarity: 0, khsItem: null, prefixType: '' };
  }

  const upperRaw = cleaned.toUpperCase();
  let prefixType = '';
  if (upperRaw.startsWith('M-')) prefixType = 'M';
  else if (upperRaw.startsWith('J-')) prefixType = 'J';

  const stripped = stripDesignatorAffixes(cleaned);
  if (!khsIndex || !khsIndex.size) {
    return { matched: false, canonical: cleaned, suggested: '', similarity: 0, khsItem: null, prefixType };
  }

  const direct = khsIndex.get(upperRaw) || khsIndex.get(stripped);
  if (direct) {
    return {
      matched: true,
      canonical: direct.designator,
      suggested: direct.designator,
      similarity: 1,
      khsItem: direct,
      prefixType
    };
  }

  const compact = stripped.replace(/[\s\-/.]+/g, '');
  for (const [k, item] of khsIndex.entries()) {
    if (k.replace(/[\s\-/.]+/g, '') === compact) {
      return {
        matched: true,
        canonical: item.designator,
        suggested: item.designator,
        similarity: 0.99,
        khsItem: item,
        prefixType
      };
    }
  }

  // Slash-variant expansion (e.g. PC-APC/UPC-652-A1 matches PC-UPC-652-A1 and PC-APC-652-A1)
  for (const [k, item] of khsIndex.entries()) {
    if (!k.includes('/')) continue;
    const expanded = expandSlashVariants(k);
    if (!expanded.length) continue;
    if (expanded.some((ev) => ev === stripped || ev.replace(/[\s\-/.]+/g, '') === compact)) {
      return {
        matched: true,
        canonical: item.designator,
        suggested: item.designator,
        similarity: 0.99,
        khsItem: item,
        prefixType
      };
    }
  }

  for (const variant of buildConfusableVariants(stripped)) {
    const hit = khsIndex.get(variant);
    if (hit) {
      return {
        matched: false,
        canonical: cleaned,
        suggested: hit.designator,
        similarity: 0.94,
        khsItem: hit,
        prefixType
      };
    }
  }

  for (const [k, item] of khsIndex.entries()) {
    if (!k.includes('/')) continue;
    const expanded = expandSlashVariants(k);
    if (!expanded.length) continue;
    for (const variant of buildConfusableVariants(stripped)) {
      if (expanded.some((ev) => ev === variant)) {
        return {
          matched: false,
          canonical: cleaned,
          suggested: item.designator,
          similarity: 0.93,
          khsItem: item,
          prefixType
        };
      }
    }
  }

  if (stripped.length >= 6 && /^[1ILT]/.test(stripped)) {
    const trimmed = stripped.slice(1);
    for (const variant of buildConfusableVariants(trimmed)) {
      const hit = khsIndex.get(variant);
      if (hit) {
        return {
          matched: false,
          canonical: cleaned,
          suggested: hit.designator,
          similarity: 0.92,
          khsItem: hit,
          prefixType
        };
      }
    }
  }

  const normTail = (seg) =>
    String(seg || '')
      .replace(/0/g, 'D')
      .replace(/O/g, 'D')
      .replace(/5/g, 'S')
      .replace(/1/g, 'I')
      .replace(/8/g, 'B');
  const rawTail = trailingSegment(stripped);
  const rawTailNorm = normTail(rawTail);
  let bestItem = null;
  let bestSim = 0;
  let bestScore = 0;
  for (const [k, item] of khsIndex.entries()) {
    if (Math.abs(k.length - stripped.length) > 4) continue;
    const dist = levenshtein(stripped, k);
    const maxLen = Math.max(stripped.length, k.length, 1);
    const sim = 1 - dist / maxLen;
    if (sim < 0.65) continue;
    let score = sim;
    const kTail = trailingSegment(k);
    if (
      rawTail &&
      kTail !== rawTail &&
      normTail(kTail) !== rawTailNorm &&
      /\d/.test(rawTail) &&
      /\d/.test(kTail)
    ) {
      score -= 0.12;
    }
    if (spSet && spSet.size) {
      const inSp = spSet.has(k) || spSet.has(stripDesignatorAffixes(item.designator));
      if (inSp && sim >= 0.72) score += 0.05;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSim = sim;
      bestItem = item;
    }
  }

  if (bestItem && bestSim >= 0.72 && bestScore >= 0.70) {
    return {
      matched: false,
      canonical: cleaned,
      suggested: bestItem.designator,
      similarity: Math.round(bestSim * 100) / 100,
      khsItem: bestItem,
      prefixType
    };
  }

  return {
    matched: false,
    canonical: cleaned,
    suggested: '',
    similarity: Math.round(bestSim * 100) / 100,
    khsItem: null,
    prefixType
  };
}

function fixOcrWbs(raw) {
  const s = cleanText(raw).toUpperCase().replace(/\s+/g, '');
  if (s.length < 14) return s;
  const parts = s.split('-');
  if (parts.length !== 2) return s;
  const left = parts[0].split('');
  if (left.length === 10) {
    if (/[A-Z]/.test(left[6]) === false && left[6] === '8') left[6] = 'R';
    if (left[0] === 'O') left[0] = '0';
    if (left[1] === 'O') left[1] = '0';
    if (left[4] === 'O') left[4] = '0';
    if (left[5] === 'O') left[5] = '0';
  }
  const right = parts[1].replace(/O/g, '0').replace(/I/g, '1').replace(/S/g, '5');
  return `${left.join('')}-${right}`;
}

export function extractMetadataFromLines(lines) {
  const texts = (Array.isArray(lines) ? lines : [])
    .map((l) => cleanText(typeof l === 'string' ? l : l?.text || ''))
    .filter(Boolean);

  let lopName = null;
  let wbs = null;
  let wbsSuggested = null;
  let pid = null;
  let sto = null;
  let siteId = null;

  for (const t of texts) {
    const isTableHeader = /\b(?:URAIAN|SATUAN|DESIGNATOR)\b/i.test(t);
    if (!lopName && !isTableHeader) {
      const m = t.match(/^(?:LOKASI|SITE\s*NAME|NAMA\s*LOP)(?:\s*[:=]\s*|\s+)(.+)$/i);
      if (m) {
        const val = cleanText(m[1]);
        if (val && !TICKET_RE.test(val) && !CONTRACT_RE.test(val)) lopName = val;
      }
    }
    if (!sto && !isTableHeader) {
      const m = t.match(/^STO(?:\s*[:=]\s*|\s+)([A-Z0-9\s/-]{2,24})$/i);
      if (m) {
        const val = cleanText(m[1]);
        if (val && !CONTRACT_RE.test(val)) sto = val;
      }
    }
    if (!siteId) {
      const m = t.match(/^(?:SITE\s*ID|ID\s*SITE)\s*[:=]\s*([A-Z0-9._\-/]{3,32})$/i);
      if (m) {
        const val = cleanText(m[1]);
        if (!TICKET_RE.test(val) && !WO_RE.test(val)) siteId = val;
      }
    }
    if (!wbs) {
      const strict = t.match(WBS_STRICT_RE);
      if (strict) {
        wbs = strict[1].toUpperCase();
      } else {
        const loose = t.match(WBS_LOOSE_RE);
        if (loose) {
          const fixed = fixOcrWbs(loose[1]);
          wbs = loose[1].toUpperCase();
          if (WBS_STRICT_RE.test(fixed) && fixed !== wbs) wbsSuggested = fixed;
        }
      }
    }
    if (!pid) {
      const m = t.match(PID_RE);
      if (m) {
        const cand = m[1].toUpperCase();
        if (!TICKET_RE.test(cand) && !WO_RE.test(cand) && !CONTRACT_RE.test(cand) && !SPAN_RE.test(cand) && !WBS_STRICT_RE.test(cand)) {
          pid = cand;
        }
      }
    }
  }

  return {
    lopName: lopName || null,
    wbs: wbs || null,
    wbsSuggested: wbsSuggested || null,
    pid: pid || null,
    sto: sto || null,
    siteId: siteId || null
  };
}

function buildExistingSpSet(existingSpItems) {
  const set = new Set();
  for (const item of Array.isArray(existingSpItems) ? existingSpItems : []) {
    const k = cleanText(item?.designator || '').toUpperCase();
    if (k) set.add(k);
    const s = stripDesignatorAffixes(k);
    if (s) set.add(s);
  }
  return set;
}

function isInSpSet(des, spSet) {
  const up = cleanText(des).toUpperCase();
  if (!up) return false;
  if (spSet.has(up)) return true;
  return spSet.has(stripDesignatorAffixes(up));
}

function finalizeBoqRow({
  rowIndex,
  rawDesignator,
  khsIndex,
  spSet,
  drm,
  aktual,
  tambah,
  kurang,
  confidence,
  bbox,
  cropDataUrl = ''
}) {
  const match = matchDesignatorToKhs(rawDesignator, khsIndex, { spSet });
  const reasons = [];
  let status = 'valid';

  if (confidence !== null && confidence < 85) {
    status = 'warning';
    reasons.push(`Keyakinan OCR rendah (${Math.round(confidence)}%).`);
  }

  if (!match.matched) {
    if (match.suggested) {
      status = 'warning';
      reasons.push(
        `Tidak cocok persis di Master KHS. Saran terdekat: ${match.suggested} (${Math.round(match.similarity * 100)}%).`
      );
    } else if (khsIndex && khsIndex.size) {
      status = 'error';
      reasons.push('Designator tidak ditemukan di Master KHS.');
    }
  }

  let mathStatus = 'skipped';
  if (drm !== null && aktual !== null && (tambah !== null || kurang !== null)) {
    const tb = tambah ?? 0;
    const kr = kurang ?? 0;
    if (Math.abs(drm + tb - kr - aktual) <= 0.05) {
      mathStatus = 'passed';
    } else {
      mathStatus = 'failed';
      status = 'error';
      reasons.push(`Cek rumus gagal: DRM (${drm}) + Tambah (${tb}) - Kurang (${kr}) tidak sama dengan Aktual (${aktual}).`);
    }
  }

  const effectiveDes = match.matched ? match.canonical : (match.suggested || match.canonical);
  const isNewDesignator = !isInSpSet(effectiveDes, spSet) && !isInSpSet(match.canonical, spSet);

  return {
    rowIndex,
    rawDesignator: cleanText(rawDesignator),
    designator: effectiveDes,
    originalDesignator: match.canonical,
    suggestedDesignator: match.suggested,
    matchedKhs: match.matched,
    similarity: match.similarity,
    uraian: match.khsItem?.uraian || '-',
    satuan: match.khsItem?.satuan || '-',
    useMaterial: match.prefixType === 'M',
    drm,
    aktual: aktual !== null ? aktual : 0,
    tambah: tambah !== null ? tambah : null,
    kurang: kurang !== null ? kurang : null,
    confidence: confidence !== null ? Math.round(confidence) : 100,
    mathStatus,
    status,
    reasons,
    isNewDesignator,
    bbox: bbox || null,
    cropDataUrl
  };
}

function summarizeExtraction({ sourceType, archetype, metadata, items, warnings = [] }) {
  const counts = {
    total: items.length,
    valid: items.filter((i) => i.status === 'valid').length,
    warning: items.filter((i) => i.status === 'warning').length,
    error: items.filter((i) => i.status === 'error').length,
    newDesignators: items.filter((i) => i.isNewDesignator).length
  };
  return {
    sourceType,
    archetype,
    metadata,
    items,
    counts,
    warnings
  };
}

export function parseBoqFromTextPages(pages, { khsIndex = new Map(), existingSpItems = [] } = {}) {
  const spSet = buildExistingSpSet(existingSpItems);
  const allLines = [];
  for (const page of Array.isArray(pages) ? pages : []) {
    for (const line of page?.lines || []) {
      allLines.push({ ...line, pageNumber: page.pageNumber || 1 });
    }
  }
  const metadata = extractMetadataFromLines(allLines);
  const items = [];
  const warnings = [];
  const seenDes = new Set();

  let headerIdx = -1;
  let cols = {
    des: null,
    priceRight: null,
    drm: null,
    aktual: null,
    tambah: null,
    kurang: null,
    jumlah: null
  };

  for (let i = 0; i < allLines.length; i += 1) {
    const line = allLines[i];
    const up = line.text.toUpperCase();
    if (!/(DESIGNATOR|LIST\s+SHOPPING)/.test(up)) continue;
    headerIdx = i;
    const cells = Array.isArray(line.cells) ? line.cells : [];
    for (const c of cells) {
      const t = cleanText(c.text).toUpperCase();
      if (/DESIGNATOR|LIST\s+SHOPPING/.test(t)) cols.des = c.x;
    }
    // Scan nearby header rows (same table head) for DRM / SP / AKTUAL / TAMBAH / KURANG / JUMLAH.
    for (let j = i; j < Math.min(allLines.length, i + 6); j += 1) {
      for (const c of allLines[j].cells || []) {
        const t = cleanText(c.text).toUpperCase();
        const cx = c.x + (c.width || 0) / 2;
        if (t === 'JASA' || t === 'MATERIAL') {
          const rightEdge = c.x + (c.width || 0);
          if (cols.priceRight === null || rightEdge > cols.priceRight) cols.priceRight = rightEdge;
        } else if (t === 'DRM' || t === 'SP') {
          if (cols.drm === null) cols.drm = cx;
        } else if (t === 'AKTUAL') {
          if (cols.aktual === null) cols.aktual = cx;
        } else if (t === 'TAMBAH') {
          if (cols.tambah === null) cols.tambah = cx;
        } else if (t === 'KURANG') {
          if (cols.kurang === null) cols.kurang = cx;
        } else if (t === 'JUMLAH' || t === 'TOTAL') {
          if (cols.jumlah === null && cx > (cols.des || 0) + 120) cols.jumlah = cx;
        }
      }
    }
    break;
  }

  const pickNearestCol = (cx) => {
    const candidates = [
      ['drm', cols.drm],
      ['aktual', cols.aktual],
      ['tambah', cols.tambah],
      ['kurang', cols.kurang]
    ].filter(([, x]) => x !== null);
    if (!candidates.length) return { key: '', dist: Infinity };
    let bestKey = '';
    let bestDist = Infinity;
    for (const [k, x] of candidates) {
      const d = Math.abs(cx - x);
      if (d < bestDist) {
        bestDist = d;
        bestKey = k;
      }
    }
    return bestDist <= 30 ? { key: bestKey, dist: bestDist } : { key: '', dist: Infinity };
  };

  let archetype = 'pdf_digital_boq';
  if (cols.drm !== null && cols.aktual !== null && cols.tambah !== null) archetype = 'pdf_boq_tambah_kurang';
  else if (cols.aktual !== null) archetype = 'pdf_boq_aktual';

  const startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;
  const anchors = [];
  const summaryBoundsByPage = new Map();

  for (let i = startIdx; i < allLines.length; i += 1) {
    const line = allLines[i];
    const text = cleanText(line.text);
    if (!text) continue;
    const up = text.toUpperCase();
    if (SUMMARY_ROW_RE.test(up)) {
      if (anchors.length > 0 && /^(?:MATERIAL|JASA|TOTAL|GRAND\s*TOTAL)\b/i.test(up)) {
        const curBound = summaryBoundsByPage.get(line.pageNumber);
        if (curBound === undefined || line.y < curBound) {
          summaryBoundsByPage.set(line.pageNumber, line.y);
        }
        break;
      }
      continue;
    }

    const cells = Array.isArray(line.cells) ? line.cells : [];
    let rawDes = '';

    for (const c of cells) {
      const ct = cleanText(c.text);
      if (!ct || /^\d+$/.test(ct)) continue;
      if (cols.des !== null && Math.abs(c.x - cols.des) > 65) continue;
      const m = matchDesignatorToKhs(ct, khsIndex, { spSet });
      if (m.matched || m.suggested) {
        rawDes = ct;
        break;
      }
    }
    if (!rawDes) {
      // Fall back to token scan for hyphenated designator codes when cell boundaries shift.
      const tokens = text.split(/\s+/);
      for (const tok of tokens) {
        if (tok.length < 4 || !/[A-Z]/i.test(tok) || !/[-/]/.test(tok)) continue;
        if (WBS_STRICT_RE.test(tok) || PID_RE.test(tok) || CONTRACT_RE.test(tok) || TICKET_RE.test(tok)) continue;
        const m = matchDesignatorToKhs(tok, khsIndex, { spSet });
        if (m.matched || m.suggested) {
          rawDes = tok;
          break;
        }
      }
    }
    if (!rawDes) continue;

    const desKey = stripDesignatorAffixes(rawDes);
    if (seenDes.has(desKey)) continue;
    seenDes.add(desKey);
    anchors.push({
      lineIdx: i,
      pageNumber: line.pageNumber,
      y: line.y,
      text,
      rawDes,
      desKey
    });
  }

  for (let k = 0; k < anchors.length; k += 1) {
    const anchor = anchors[k];
    const prev = k > 0 && anchors[k - 1].pageNumber === anchor.pageNumber ? anchors[k - 1] : null;
    const next = k + 1 < anchors.length && anchors[k + 1].pageNumber === anchor.pageNumber ? anchors[k + 1] : null;
    const summaryY = summaryBoundsByPage.get(anchor.pageNumber);

    const yMin = Math.max(prev ? (prev.y + anchor.y) / 2 : -Infinity, anchor.y - 10);
    let yMax = Math.min(next ? (anchor.y + next.y) / 2 : Infinity, anchor.y + 18);
    if (summaryY !== undefined && summaryY > anchor.y) {
      yMax = Math.min(yMax, summaryY - 1);
    }

    const picked = {
      drm: { val: null, dist: Infinity },
      aktual: { val: null, dist: Infinity },
      tambah: { val: null, dist: Infinity },
      kurang: { val: null, dist: Infinity }
    };

    if (cols.aktual !== null) {
      for (const line of allLines) {
        if (line.pageNumber !== anchor.pageNumber) continue;
        if (line.y < yMin || line.y > yMax) continue;
        if (SUMMARY_ROW_RE.test(cleanText(line.text).toUpperCase())) continue;
        for (const c of line.cells || []) {
          const num = parseIndonesianNumber(c.text);
          if (num === null) continue;
          const cx = c.x + (c.width || 0) / 2;
          if (cols.priceRight !== null && cx <= cols.priceRight + 6) continue;
          if (cols.jumlah !== null && cx > cols.jumlah - 18) continue;
          const { key, dist } = pickNearestCol(cx);
          if (key && dist < picked[key].dist) {
            picked[key] = { val: num, dist };
          }
        }
      }
    }

    let drm = picked.drm.val;
    let aktual = picked.aktual.val;
    const tambah = picked.tambah.val;
    const kurang = picked.kurang.val;

    if (aktual === null && cols.aktual === null) {
      const tailNums = [...anchor.text.matchAll(/\b\d+(?:[.,]\d+)?\b/g)]
        .map((m) => parseIndonesianNumber(m[0]))
        .filter((n) => n !== null);
      if (tailNums.length) aktual = tailNums[tailNums.length - 1];
    }

    const effectiveAktual = aktual !== null ? aktual : 0;
    if (effectiveAktual === 0 && (drm === null || drm === 0) && (tambah === null || tambah === 0) && (kurang === null || kurang === 0)) {
      continue;
    }

    items.push(
      finalizeBoqRow({
        rowIndex: items.length + 1,
        rawDesignator: anchor.rawDes,
        khsIndex,
        spSet,
        drm,
        aktual: effectiveAktual,
        tambah,
        kurang,
        confidence: 100,
        bbox: { page: anchor.pageNumber, y: Math.round(anchor.y || 0) }
      })
    );
  }

  if (!items.length) {
    warnings.push('Tidak ditemukan baris designator aktif dari teks PDF digital.');
  }

  return summarizeExtraction({
    sourceType: 'pdf_digital',
    archetype,
    metadata,
    items,
    warnings
  });
}

function bytesToLatin1(bytes) {
  const chunks = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return chunks.join('');
}

async function inflateBytes(rawBytes) {
  if (typeof DecompressionStream !== 'undefined') {
    for (const fmt of ['deflate', 'deflate-raw']) {
      try {
        const ds = new DecompressionStream(fmt);
        const ab = await new Response(new Blob([rawBytes]).stream().pipeThrough(ds)).arrayBuffer();
        return new Uint8Array(ab);
      } catch {
        // Retry with raw deflate when zlib header is absent.
      }
    }
  }
  return null;
}

function resolvePdfInt(dict, keyName, objectsByNum) {
  const re = new RegExp(`/${keyName}\\s+(\\d+)(?:\\s+(\\d+)\\s+R)?\\b`);
  const m = String(dict || '').match(re);
  if (!m) return 0;
  if (m[2] !== undefined) {
    const refObj = objectsByNum.get(Number(m[1]));
    if (!refObj) return 0;
    const raw = String(refObj.rawBody || '').trim();
    const numMatch = raw.match(/^-?\d+/);
    return numMatch ? Number(numMatch[0]) : 0;
  }
  return Number(m[1]) || 0;
}

function extractPdfRefObjNum(dict, keyName) {
  const re = new RegExp(`/${keyName}\\s+(\\d+)\\s+\\d+\\s+R\\b`);
  const m = String(dict || '').match(re);
  return m ? Number(m[1]) : null;
}

function extractInlineDictBlock(source, keyName) {
  const re = new RegExp(`/${keyName}\\s*<<`);
  const m = re.exec(String(source || ''));
  if (!m) return '';
  const start = m.index + m[0].length - 2;
  let depth = 0;
  for (let i = start; i < source.length - 1; i += 1) {
    if (source[i] === '<' && source[i + 1] === '<') {
      depth += 1;
      i += 1;
    } else if (source[i] === '>' && source[i + 1] === '>') {
      depth -= 1;
      i += 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return '';
}

function resolveSubDict(parentDict, keyName, objectsByNum) {
  const refNum = extractPdfRefObjNum(parentDict, keyName);
  if (refNum !== null) {
    const refObj = objectsByNum.get(refNum);
    return refObj ? refObj.dict || refObj.rawBody || '' : '';
  }
  return extractInlineDictBlock(parentDict, keyName);
}

function extractKidsArrayText(pagesDict, objectsByNum) {
  const refNum = extractPdfRefObjNum(pagesDict, 'Kids');
  if (refNum !== null) {
    const refObj = objectsByNum.get(refNum);
    return refObj ? String(refObj.rawBody || '') : '';
  }
  const m = String(pagesDict || '').match(/\/Kids\s*\[([\s\S]*?)\]/);
  return m ? m[1] : '';
}

function collectXObjectImageNums(resDict, objectsByNum, out, seenImages, seenForms) {
  if (!resDict) return;
  const xObjDict = resolveSubDict(resDict, 'XObject', objectsByNum);
  if (!xObjDict) return;
  const refRe = /\/[^\s/<>\[\]()#]+\s+(\d+)\s+\d+\s+R\b/g;
  let m;
  while ((m = refRe.exec(xObjDict)) !== null) {
    const objNum = Number(m[1]);
    const xObj = objectsByNum.get(objNum);
    if (!xObj) continue;
    if (/\/Subtype\s*\/Image\b/.test(xObj.dict)) {
      if (!seenImages.has(objNum)) {
        seenImages.add(objNum);
        out.push(objNum);
      }
    } else if (/\/Subtype\s*\/Form\b/.test(xObj.dict) && !seenForms.has(objNum)) {
      seenForms.add(objNum);
      const formRes = resolveSubDict(xObj.dict, 'Resources', objectsByNum);
      if (formRes) collectXObjectImageNums(formRes, objectsByNum, out, seenImages, seenForms);
    }
  }
}

function walkPagesTree(nodeObjNum, inheritedResDict, objectsByNum, out, seenNodes, seenImages, seenForms) {
  if (!nodeObjNum || seenNodes.has(nodeObjNum)) return;
  seenNodes.add(nodeObjNum);
  const node = objectsByNum.get(nodeObjNum);
  if (!node) return;
  const nodeDict = node.dict || node.rawBody || '';
  const ownRes = resolveSubDict(nodeDict, 'Resources', objectsByNum);
  const activeRes = ownRes || inheritedResDict;
  const kidsText = extractKidsArrayText(nodeDict, objectsByNum);
  if (kidsText || /\/Type\s*\/Pages\b/.test(nodeDict)) {
    const kidRe = /(\d+)\s+\d+\s+R\b/g;
    let km;
    while ((km = kidRe.exec(kidsText)) !== null) {
      walkPagesTree(Number(km[1]), activeRes, objectsByNum, out, seenNodes, seenImages, seenForms);
    }
  } else {
    collectXObjectImageNums(activeRes, objectsByNum, out, seenImages, seenForms);
  }
}

export async function extractPdfPageImages(arrayBuffer) {
  const pdfBytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const latin1 = bytesToLatin1(pdfBytes);
  const objectsByNum = new Map();
  const objRe = /(?:^|[\r\n])(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  let latestCatalogNum = null;

  // Build latest-revision object map so incremental saves (e.g. Nitro Pro) override older revisions.
  while ((match = objRe.exec(latin1)) !== null) {
    const objNum = Number(match[1]);
    const gen = Number(match[2]);
    const bodyStart = match.index + match[0].length;
    const nextEndObj = latin1.indexOf('endobj', bodyStart);
    const searchLimit = nextEndObj === -1 ? latin1.length : nextEndObj;
    const headerSlice = latin1.slice(bodyStart, searchLimit);
    const streamMatch = headerSlice.match(/\bstream(?:\r\n|\n|\r)/);

    if (streamMatch && streamMatch.index !== undefined) {
      const dict = headerSlice.slice(0, streamMatch.index);
      const dataStart = bodyStart + streamMatch.index + streamMatch[0].length;
      const directLenMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)\b/);
      let dataEnd = -1;
      let endIdx = nextEndObj;
      if (directLenMatch) {
        const lenVal = Number(directLenMatch[1]);
        if (lenVal >= 0 && dataStart + lenVal <= latin1.length) {
          const probeEnd = latin1.indexOf('endstream', dataStart + lenVal);
          if (probeEnd !== -1 && probeEnd - (dataStart + lenVal) <= 16) {
            dataEnd = dataStart + lenVal;
            endIdx = latin1.indexOf('endobj', probeEnd);
          }
        }
      }
      if (dataEnd === -1) {
        const endStreamIdx = latin1.indexOf('endstream', dataStart);
        if (endStreamIdx === -1) continue;
        dataEnd = endStreamIdx;
        if (latin1[dataEnd - 2] === '\r' && latin1[dataEnd - 1] === '\n') dataEnd -= 2;
        else if (latin1[dataEnd - 1] === '\n' || latin1[dataEnd - 1] === '\r') dataEnd -= 1;
        endIdx = latin1.indexOf('endobj', endStreamIdx);
      }
      if (endIdx === -1) endIdx = dataEnd;
      objectsByNum.set(objNum, {
        objNum,
        gen,
        dict,
        rawBody: dict,
        dataStart,
        dataEnd,
        endIdx,
        hasStream: true
      });
      objRe.lastIndex = Math.max(match.index + match[0].length, endIdx + 6);
    } else {
      if (nextEndObj === -1) continue;
      const rawBody = headerSlice;
      objectsByNum.set(objNum, {
        objNum,
        gen,
        dict: rawBody,
        rawBody,
        dataStart: -1,
        dataEnd: -1,
        endIdx: nextEndObj,
        hasStream: false
      });
      if (/\/Type\s*\/Catalog\b/.test(rawBody)) {
        latestCatalogNum = objNum;
      }
      objRe.lastIndex = nextEndObj + 6;
    }
  }

  let candidateObjNums = [];
  if (latestCatalogNum !== null) {
    const catalogObj = objectsByNum.get(latestCatalogNum);
    const pagesRootNum = catalogObj ? extractPdfRefObjNum(catalogObj.dict, 'Pages') : null;
    if (pagesRootNum !== null) {
      walkPagesTree(pagesRootNum, '', objectsByNum, candidateObjNums, new Set(), new Set(), new Set());
    }
  }
  if (!candidateObjNums.length) {
    for (const [objNum, obj] of objectsByNum.entries()) {
      if (obj.hasStream && /\/Subtype\s*\/Image\b/.test(obj.dict)) {
        candidateObjNums.push(objNum);
      }
    }
  }

  const images = [];
  const unsupportedFilters = new Set();

  for (const objNum of candidateObjNums) {
    const obj = objectsByNum.get(objNum);
    if (!obj || !obj.hasStream) continue;
    if (!/\/Subtype\s*\/Image\b/.test(obj.dict)) continue;

    const width = resolvePdfInt(obj.dict, 'Width', objectsByNum);
    const height = resolvePdfInt(obj.dict, 'Height', objectsByNum);
    if (width < 400 || height < 400) continue;

    const resolvedLen = resolvePdfInt(obj.dict, 'Length', objectsByNum);
    let dataEnd = obj.dataEnd;
    if (resolvedLen > 0 && obj.dataStart + resolvedLen <= pdfBytes.length) {
      const candidateEnd = obj.dataStart + resolvedLen;
      if (candidateEnd <= obj.endIdx) {
        dataEnd = candidateEnd;
      }
    }
    if (dataEnd <= obj.dataStart) continue;

    const slice = pdfBytes.slice(obj.dataStart, dataEnd);
    if (/\/DCTDecode\b/.test(obj.dict)) {
      images.push({
        objNum,
        kind: 'jpeg',
        mimeType: 'image/jpeg',
        width,
        height,
        bytes: slice
      });
    } else if (/\/FlateDecode\b/.test(obj.dict) && /\/DeviceRGB\b|\/DeviceGray\b/.test(obj.dict)) {
      const dec = await inflateBytes(slice);
      if (dec) {
        images.push({
          objNum,
          kind: /\/DeviceGray\b/.test(obj.dict) ? 'raw-gray' : 'raw-rgb',
          mimeType: 'image/raw',
          width,
          height,
          bytes: dec
        });
      }
    } else if (/\/CCITTFaxDecode\b/.test(obj.dict)) {
      unsupportedFilters.add('CCITTFaxDecode');
    } else if (/\/JPXDecode\b/.test(obj.dict)) {
      unsupportedFilters.add('JPXDecode');
    }
  }

  if (!images.length && unsupportedFilters.size) {
    throw new Error(
      `Format kompresi gambar scan PDF (${[...unsupportedFilters].join(', ')}) belum didukung langsung di browser. Konversi ke PDF JPEG atau PNG terlebih dahulu.`
    );
  }

  return images;
}

export function preprocessRgbaForOcr(rgba, width, height) {
  const total = width * height;
  const binGrid = new Uint8Array(total);
  const gray = new Uint8Array(total);

  for (let p = 0, i = 0; i < total; i += 1, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    // Suppress blue ballpoint checkmarks and warm header fills before binarizing table strokes.
    if (
      (b - r > 18 && b > 65) ||
      (b - g > 14 && b > r + 10 && b > 70) ||
      (r > 165 && r - b > 55 && g > 105)
    ) {
      gray[i] = 255;
      continue;
    }
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < 175) {
      gray[i] = Math.max(0, Math.round((lum - 25) * 1.15));
      if (lum < 160) binGrid[i] = 1;
    } else {
      gray[i] = 255;
    }
  }

  const hMask = new Uint8Array(total);
  const minHRun = Math.max(90, Math.round(width * 0.045));
  for (let y = 0; y < height; y += 1) {
    const off = y * width;
    let run = 0;
    for (let x = 0; x < width; x += 1) {
      if (binGrid[off + x]) {
        run += 1;
      } else {
        if (run >= minHRun) {
          for (let k = x - run; k < x; k += 1) {
            hMask[off + k] = 1;
            if (y > 0) hMask[off - width + k] = 1;
            if (y + 1 < height) hMask[off + width + k] = 1;
          }
        }
        run = 0;
      }
    }
    if (run >= minHRun) {
      for (let k = width - run; k < width; k += 1) {
        hMask[off + k] = 1;
        if (y > 0) hMask[off - width + k] = 1;
        if (y + 1 < height) hMask[off + width + k] = 1;
      }
    }
  }

  const vMask = new Uint8Array(total);
  const minVRun = Math.max(70, Math.round(height * 0.025));
  for (let x = 0; x < width; x += 1) {
    let run = 0;
    for (let y = 0; y < height; y += 1) {
      if (binGrid[y * width + x]) {
        run += 1;
      } else {
        if (run >= minVRun) {
          for (let k = y - run; k < y; k += 1) {
            const idx = k * width + x;
            vMask[idx] = 1;
            if (x > 0) vMask[idx - 1] = 1;
            if (x + 1 < width) vMask[idx + 1] = 1;
          }
        }
        run = 0;
      }
    }
    if (run >= minVRun) {
      for (let k = height - run; k < height; k += 1) {
        const idx = k * width + x;
        vMask[idx] = 1;
        if (x > 0) vMask[idx - 1] = 1;
        if (x + 1 < width) vMask[idx + 1] = 1;
      }
    }
  }

  for (let y = 0; y < height; y += 1) {
    const off = y * width;
    const upY = y >= 3 ? y - 3 : 0;
    const dnY = y + 3 < height ? y + 3 : height - 1;
    for (let x = 0; x < width; x += 1) {
      const idx = off + x;
      let outVal = gray[idx];
      if (hMask[idx]) {
        const upIdx = upY * width + x;
        const dnIdx = dnY * width + x;
        const crossText = (binGrid[upIdx] && !hMask[upIdx]) && (binGrid[dnIdx] && !hMask[dnIdx]);
        if (!crossText) outVal = 255;
      }
      if (vMask[idx]) {
        const lIdx = off + (x >= 3 ? x - 3 : 0);
        const rIdx = off + (x + 3 < width ? x + 3 : width - 1);
        const crossText = (binGrid[lIdx] && !vMask[lIdx]) && (binGrid[rIdx] && !vMask[rIdx]);
        if (!crossText) outVal = 255;
      }
      const p = idx * 4;
      rgba[p] = outVal;
      rgba[p + 1] = outVal;
      rgba[p + 2] = outVal;
      rgba[p + 3] = 255;
    }
  }

  return rgba;
}

export function preprocessImageCanvasForOcr(sourceCanvas) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = w;
  ocrCanvas.height = h;
  const ctx = ocrCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0);
  const imgData = ctx.getImageData(0, 0, w, h);
  preprocessRgbaForOcr(imgData.data, w, h);
  ctx.putImageData(imgData, 0, 0);
  return ocrCanvas;
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error(`Gagal memuat ${src}`));
    document.head.appendChild(script);
  });
}

export async function loadTesseractRuntime() {
  if (typeof window !== 'undefined' && window.Tesseract) {
    return {
      Tesseract: window.Tesseract,
      isLocal: window.location.protocol !== 'file:'
    };
  }
  if (tesseractRuntimePromise) return tesseractRuntimePromise;

  tesseractRuntimePromise = (async () => {
    const preferLocal = typeof window !== 'undefined' && window.location.protocol !== 'file:';
    if (preferLocal) {
      try {
        await loadScriptOnce(OCR_LOCAL_SCRIPT);
        if (window.Tesseract) return { Tesseract: window.Tesseract, isLocal: true };
      } catch {
        // Fall through to CDN if local OCR runtime assets are missing.
      }
    }
    await loadScriptOnce(OCR_CDN_SCRIPT);
    if (!window.Tesseract) {
      throw new Error('Mesin OCR Tesseract gagal diinisialisasi.');
    }
    return { Tesseract: window.Tesseract, isLocal: false };
  })();

  try {
    return await tesseractRuntimePromise;
  } catch (err) {
    tesseractRuntimePromise = null;
    throw err;
  }
}

export function flattenTesseractWords(data) {
  const words = [];
  if (Array.isArray(data?.words) && data.words.length) {
    return data.words;
  }
  for (const block of data?.blocks || []) {
    for (const para of block?.paragraphs || []) {
      for (const line of para?.lines || []) {
        for (const w of line?.words || []) {
          if (w && cleanText(w.text)) words.push(w);
        }
      }
    }
  }
  return words;
}

function groupWordsIntoRows(words, imgHeight) {
  const valid = (Array.isArray(words) ? words : [])
    .filter((w) => w?.bbox && cleanText(w.text))
    .map((w) => ({
      text: cleanText(w.text),
      confidence: Number.isFinite(Number(w.confidence)) ? Number(w.confidence) : 70,
      x0: w.bbox.x0,
      y0: w.bbox.y0,
      x1: w.bbox.x1,
      y1: w.bbox.y1,
      cy: (w.bbox.y0 + w.bbox.y1) / 2,
      cx: (w.bbox.x0 + w.bbox.x1) / 2,
      h: Math.max(8, w.bbox.y1 - w.bbox.y0)
    }))
    .sort((a, b) => a.cy - b.cy || a.x0 - b.x0);

  const tol = Math.max(10, Math.round(imgHeight * 0.0065));
  const rows = [];
  for (const w of valid) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.cy - w.cy) <= Math.max(tol, last.avgH * 0.58)) {
      last.words.push(w);
      last.cy = (last.cy * (last.words.length - 1) + w.cy) / last.words.length;
      last.avgH = (last.avgH * (last.words.length - 1) + w.h) / last.words.length;
      last.y0 = Math.min(last.y0, w.y0);
      last.y1 = Math.max(last.y1, w.y1);
    } else {
      rows.push({ cy: w.cy, avgH: w.h, y0: w.y0, y1: w.y1, words: [w] });
    }
  }
  for (const row of rows) {
    row.words.sort((a, b) => a.x0 - b.x0);
    row.text = row.words.map((w) => w.text).join(' ');
  }
  return rows;
}

function cropRowImage(sourceCanvas, y0, y1, imgWidth, imgHeight) {
  if (!sourceCanvas || typeof document === 'undefined') return '';
  try {
    const padY = Math.round(imgHeight * 0.005);
    const sy = Math.max(0, Math.floor(y0 - padY));
    const sh = Math.min(imgHeight - sy, Math.max(24, Math.ceil(y1 - y0 + padY * 2)));
    const crop = document.createElement('canvas');
    const maxW = 900;
    const scale = imgWidth > maxW ? maxW / imgWidth : 1;
    crop.width = Math.max(100, Math.round(imgWidth * scale));
    crop.height = Math.max(24, Math.round(sh * scale));
    const ctx = crop.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, sy, imgWidth, sh, 0, 0, crop.width, crop.height);
    return crop.toDataURL('image/png');
  } catch {
    return '';
  }
}

export function parseBoqFromOcrWords(
  words,
  {
    imgWidth,
    imgHeight,
    pageWidth,
    pageHeight,
    sourceCanvas = null,
    khsIndex = new Map(),
    existingSpItems = []
  } = {}
) {
  const width = imgWidth || pageWidth || 2400;
  const height = imgHeight || pageHeight || 3400;
  const spSet = buildExistingSpSet(existingSpItems);
  const rows = groupWordsIntoRows(words, height);
  const metadata = extractMetadataFromLines(rows);
  const warnings = [];

  let headerRowIdx = -1;
  let cols = {
    des: null,
    drm: null,
    aktual: null,
    tambah: null,
    kurang: null
  };

  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    const up = rows[i].text.toUpperCase();
    if (/DESIGNATOR|LIST\s+SHOPPING/.test(up)) {
      headerRowIdx = i;
      for (const w of rows[i].words) {
        if (/DESIGNATOR|SHOPPING/.test(w.text.toUpperCase())) cols.des = w.cx;
      }
      for (let j = i; j < Math.min(rows.length, i + 6); j += 1) {
        for (const w of rows[j].words) {
          const t = w.text.toUpperCase().replace(/[^A-Z]/g, '');
          if (t === 'DRM' || t === 'ORM' || t === 'SP') cols.drm = w.cx;
          else if (t === 'AKTUAL' || t === 'ACTUAL') cols.aktual = w.cx;
          else if (t === 'TAMBAH') cols.tambah = w.cx;
          else if (t === 'KURANG') cols.kurang = w.cx;
        }
      }
      break;
    }
  }

  // Infer missing DRM column when its header is crossed out or overwritten (e.g. handwritten "SP").
  if (cols.drm === null && cols.aktual !== null) {
    let step = 0;
    if (cols.tambah !== null && cols.tambah > cols.aktual) {
      step = cols.tambah - cols.aktual;
    } else if (cols.kurang !== null && cols.kurang > cols.aktual) {
      step = (cols.kurang - cols.aktual) / 2;
    }
    if (step > width * 0.04 && cols.aktual - step > width * 0.55) {
      cols.drm = cols.aktual - step;
    }
  }

  // Fallback: cluster right-hand numeric x positions when table headers are smudged or handwritten over.
  const rightMinX = width * 0.63;
  const qtyWordXs = [];
  for (let i = Math.max(0, headerRowIdx + 1); i < rows.length; i += 1) {
    for (const w of rows[i].words) {
      if (w.cx >= rightMinX && parseIndonesianNumber(cleanOcrNumToken(w.text)) !== null) {
        qtyWordXs.push(w.cx);
      }
    }
  }
  if (cols.aktual === null && qtyWordXs.length >= 4) {
    qtyWordXs.sort((a, b) => a - b);
    const clusters = [];
    const gap = width * 0.045;
    for (const x of qtyWordXs) {
      const last = clusters[clusters.length - 1];
      if (!last || x - last.center > gap) {
        clusters.push({ center: x, count: 1 });
      } else {
        last.center = (last.center * last.count + x) / (last.count + 1);
        last.count += 1;
      }
    }
    const sig = clusters.filter((c) => c.count >= 2).sort((a, b) => a.center - b.center);
    if (sig.length >= 4) {
      cols.drm = sig[0].center;
      cols.aktual = sig[1].center;
      cols.tambah = sig[2].center;
      cols.kurang = sig[3].center;
    } else if (sig.length === 1) {
      cols.aktual = sig[0].center;
    } else if (sig.length >= 2) {
      cols.drm = sig[0].center;
      cols.aktual = sig[1].center;
    }
  }

  const colXs = [cols.drm, cols.aktual, cols.tambah, cols.kurang]
    .filter((v) => v !== null)
    .sort((a, b) => a - b);
  let colSpacing = 0;
  for (let i = 1; i < colXs.length; i += 1) {
    const d = colXs[i] - colXs[i - 1];
    if (d > 20 && (colSpacing === 0 || d < colSpacing)) colSpacing = d;
  }
  const colTolerance = Math.min(width * 0.055, colSpacing ? colSpacing * 0.46 : width * 0.055);
  const numZoneMinX = Math.min(rightMinX, (colXs[0] ?? rightMinX) - Math.max(40, colSpacing * 0.5));

  const pickCol = (cx) => {
    const entries = [
      ['drm', cols.drm],
      ['aktual', cols.aktual],
      ['tambah', cols.tambah],
      ['kurang', cols.kurang]
    ].filter(([, x]) => x !== null);
    let bestKey = '';
    let bestDist = Infinity;
    for (const [k, x] of entries) {
      const dist = Math.abs(cx - x);
      if (dist < bestDist) {
        bestDist = dist;
        bestKey = k;
      }
    }
    return bestDist <= colTolerance ? bestKey : '';
  };

  let archetype = 'pdf_scanned_boq_ut';
  if (cols.drm === null && cols.aktual !== null) archetype = 'pdf_scanned_mitratel_aktual';

  const items = [];
  const anchorGeoms = [];
  const seenDes = new Set();
  const desMaxX = width * 0.34;
  const desMinX = width * 0.03;
  const FOOTER_RE =
    /\b(?:TIM\s+UJI|PT\.?\s*TELKOM\s+AKSES|MENGETAHUI|MENYETUJUI|DIREKTUR)\b|\b[A-Z][a-zA-Z]{2,18}\s*,\s*(?:\d{0,2}\s*(?:JANUARI|FEBRUARI|MARET|APRIL|MEI|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|DESEMBER|20[2-3]\d)|\|)|\b[A-Z][a-zA-Z]{2,18}\s*,.*\b20[2-3]\d\b/i;
  const STRUCTURED_DES_RE = /^[A-Z][A-Z0-9]{1,}(?:-[A-Z0-9"./]+)+$/;
  let footerY = height;
  const anchors = [];

  for (let i = Math.max(0, headerRowIdx + 1); i < rows.length; i += 1) {
    const row = rows[i];
    if (FOOTER_RE.test(row.text)) {
      if (anchors.length > 0 && row.y0 < footerY) {
        footerY = row.y0;
        break;
      }
      continue;
    }
    if (SUMMARY_ROW_RE.test(row.text.toUpperCase())) continue;

    // Combine adjacent designator tokens (e.g. "ODP Solid-PB-8 AS").
    const desWords = row.words.filter((w) => w.cx >= desMinX && w.cx <= desMaxX && !/^\d{1,3}$/.test(w.text));
    if (!desWords.length) continue;

    let bestDesRaw = '';
    let bestMatch = null;
    let bestDesConf = 70;
    for (let start = 0; start < desWords.length; start += 1) {
      for (let len = Math.min(4, desWords.length - start); len >= 1; len -= 1) {
        const slice = desWords.slice(start, start + len);
        const cand = slice.map((w) => w.text).join(' ').replace(/[|]+/g, '').trim();
        if (cand.length < 4 || !/[A-Z]/i.test(cand)) continue;
        if (UNIT_TOKENS.has(cand.toUpperCase())) continue;
        const m = matchDesignatorToKhs(cand, khsIndex, { spSet });
        if (m.matched) {
          bestDesRaw = cand;
          bestMatch = m;
          bestDesConf = Math.min(...slice.map((w) => w.confidence));
          break;
        }
        if (m.suggested && (!bestMatch || m.similarity > bestMatch.similarity)) {
          bestDesRaw = cand;
          bestMatch = m;
          bestDesConf = Math.min(...slice.map((w) => w.confidence));
        }
      }
      if (bestMatch?.matched) break;
    }

    // Retain structured uncataloged designators (e.g. COOKER-PVC-1, COOKER-CLAMP) for HITL error review.
    if (!bestDesRaw || !bestMatch) {
      const hasRightSignal = row.words.some(
        (w) => w.cx >= numZoneMinX && (parseIndonesianNumber(cleanOcrNumToken(w.text)) !== null || /^[-\u2013\u2014.]+$/.test(w.text))
      );
      if (hasRightSignal) {
        for (let start = 0; start < desWords.length; start += 1) {
          const t1 = stripAffixPunctuation(desWords[start].text);
          const t2 = start + 1 < desWords.length ? stripAffixPunctuation(desWords[start + 1].text) : '';
          const candidates = [];
          if (t2 && /^[A-Z][A-Z0-9]{2,}$/.test(t1) && /^[A-Z0-9]{2,}-[A-Z0-9]+$/.test(t2)) {
            candidates.push({ cand: `${t1}-${t2}`, slice: [desWords[start], desWords[start + 1]] });
          }
          if (t1) candidates.push({ cand: t1, slice: [desWords[start]] });
          let found = false;
          for (const { cand, slice } of candidates) {
            if (cand.length < 5 || cand.length > 28) continue;
            if (!STRUCTURED_DES_RE.test(cand)) continue;
            if (UNIT_TOKENS.has(cand) || WBS_STRICT_RE.test(cand) || PID_RE.test(cand) || CONTRACT_RE.test(cand) || TICKET_RE.test(cand) || SUMMARY_ROW_RE.test(cand)) {
              continue;
            }
            bestDesRaw = cand;
            bestMatch = matchDesignatorToKhs(cand, khsIndex, { spSet });
            bestDesConf = Math.min(...slice.map((w) => w.confidence));
            found = true;
            break;
          }
          if (found) break;
        }
      }
    }

    if (!bestDesRaw || !bestMatch) continue;
    const desKey = stripDesignatorAffixes(bestMatch.matched ? bestMatch.canonical : bestDesRaw);
    if (seenDes.has(desKey)) continue;
    seenDes.add(desKey);
    anchors.push({ row, bestDesRaw, bestMatch, bestDesConf });
  }

  for (let k = 0; k < anchors.length; k += 1) {
    const anchor = anchors[k];
    const row = anchor.row;
    const prev = k > 0 ? anchors[k - 1].row : null;
    const next = k + 1 < anchors.length ? anchors[k + 1].row : null;

    const bandTop = Math.max(
      prev ? (prev.cy + row.cy) / 2 : 0,
      row.y0 - Math.round(height * 0.015)
    );
    const bandBottom = Math.min(
      next ? (row.cy + next.cy) / 2 : footerY,
      row.y1 + Math.round(height * 0.032),
      footerY
    );

    let drm = null;
    let aktual = null;
    let tambah = null;
    let kurang = null;
    let minQtyConf = anchor.bestDesConf;
    const inferredNotes = [];
    const qtyCys = [];

    for (const r of rows) {
      if (r.cy < bandTop || r.cy > bandBottom) continue;
      for (const w of r.words) {
        if (w.cx < numZoneMinX) continue;
        const cleanedNum = cleanOcrNumToken(w.text);
        const num = parseIndonesianNumber(cleanedNum);
        if (num === null) continue;
        const bucket = pickCol(w.cx);
        if (!bucket) continue;
        qtyCys.push(w.cy);
        if (bucket === 'drm' && drm === null) drm = num;
        else if (bucket === 'aktual' && aktual === null) aktual = num;
        else if (bucket === 'tambah' && tambah === null) tambah = num;
        else if (bucket === 'kurang' && kurang === null) kurang = num;
        minQtyConf = Math.min(minQtyConf, w.confidence);
      }
    }

    if (aktual === null && drm === null && tambah === null && kurang === null) {
      continue;
    }

    let effectiveAktual = aktual;
    if (effectiveAktual === null) {
      if (drm !== null) {
        effectiveAktual = Math.max(0, drm + (tambah || 0) - (kurang || 0));
        minQtyConf = Math.min(minQtyConf, 72);
        inferredNotes.push('Nilai Aktual tidak terbaca langsung; dihitung dari DRM/Tambah/Kurang dan perlu dicek ulang.');
      } else {
        effectiveAktual = 0;
      }
    }
    if (effectiveAktual === 0 && (drm === null || drm === 0) && (tambah === null || tambah === 0)) {
      continue;
    }

    const cropTop = Math.max(bandTop, row.y0 - 20);
    const cropBottom = Math.min(bandBottom, row.y1 + 60);
    const cropDataUrl = sourceCanvas ? cropRowImage(sourceCanvas, cropTop, cropBottom, width, height) : '';
    const bbox = {
      x: Math.round(row.words[0]?.x0 || 0),
      y: Math.round(cropTop),
      w: Math.round((row.words[row.words.length - 1]?.x1 || width) - (row.words[0]?.x0 || 0)),
      h: Math.round(Math.max(12, cropBottom - cropTop))
    };
    const finalized = finalizeBoqRow({
      rowIndex: items.length + 1,
      rawDesignator: anchor.bestDesRaw,
      khsIndex,
      spSet,
      drm,
      aktual: effectiveAktual,
      tambah,
      kurang,
      confidence: minQtyConf,
      bbox,
      cropDataUrl
    });
    if (inferredNotes.length) {
      finalized.reasons.push(...inferredNotes);
      if (finalized.status === 'valid') finalized.status = 'warning';
    }
    const sortedCys = [...qtyCys].sort((a, b) => a - b);
    const numCy = sortedCys.length ? sortedCys[Math.floor(sortedCys.length / 2)] : row.cy;
    anchorGeoms.push({
      itemIndex: items.length,
      rowCy: row.cy,
      numCy,
      bandTop,
      bandBottom,
      rawDesignator: anchor.bestDesRaw,
      bestDesConf: anchor.bestDesConf,
      bbox,
      cropDataUrl
    });
    items.push(finalized);
  }

  if (!items.length) {
    warnings.push('OCR selesai, namun tidak ada baris designator BOQ yang dikenali. Periksa kualitas scan atau isi manual.');
  }

  const summary = summarizeExtraction({
    sourceType: 'pdf_scanned_ocr',
    archetype,
    metadata,
    items,
    warnings
  });
  Object.defineProperty(summary, '_layout', {
    value: { width, height, cols, colSpacing, anchorGeoms },
    enumerable: false
  });
  return summary;
}

export function cropNumericCellFromRgba(srcRgba, srcW, srcH, cx, cy, halfW, halfH) {
  const x0 = Math.max(0, Math.round(cx - halfW));
  const y0 = Math.max(0, Math.round(cy - halfH));
  const x1 = Math.min(srcW, Math.round(cx + halfW));
  const y1 = Math.min(srcH, Math.round(cy + halfH));
  const cw = x1 - x0;
  const ch = y1 - y0;
  if (cw < 8 || ch < 8) return { kind: 'empty' };

  const gray = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const p = ((y0 + y) * srcW + (x0 + x)) * 4;
      gray[y * cw + x] = Math.round(0.299 * srcRgba[p] + 0.587 * srcRgba[p + 1] + 0.114 * srcRgba[p + 2]);
    }
  }

  // Strip lingering thin vertical borders (<= 4px wide spanning >= 68% height).
  const vCols = new Uint8Array(cw);
  for (let x = 0; x < cw; x += 1) {
    let dark = 0;
    for (let y = 0; y < ch; y += 1) {
      if (gray[y * cw + x] < 180) dark += 1;
    }
    if (dark >= ch * 0.68) vCols[x] = 1;
  }
  for (let x = 0; x < cw; ) {
    if (!vCols[x]) {
      x += 1;
      continue;
    }
    let end = x;
    while (end < cw && vCols[end]) end += 1;
    if (end - x <= 4) {
      for (let kx = x; kx < end; kx += 1) {
        for (let y = 0; y < ch; y += 1) gray[y * cw + kx] = 255;
      }
    }
    x = end;
  }

  // Strip thin horizontal borders (<= 4px tall spanning >= 65% width).
  const hRows = new Uint8Array(ch);
  for (let y = 0; y < ch; y += 1) {
    let dark = 0;
    for (let x = 0; x < cw; x += 1) {
      if (gray[y * cw + x] < 180) dark += 1;
    }
    if (dark >= cw * 0.65) hRows[y] = 1;
  }
  for (let y = 0; y < ch; ) {
    if (!hRows[y]) {
      y += 1;
      continue;
    }
    let end = y;
    while (end < ch && hRows[end]) end += 1;
    if (end - y <= 4) {
      for (let ky = y; ky < end; ky += 1) {
        for (let x = 0; x < cw; x += 1) gray[ky * cw + x] = 255;
      }
    }
    y = end;
  }

  let inkCount = 0;
  let minX = cw;
  let minY = ch;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      if (gray[y * cw + x] >= 180) continue;
      // Ignore isolated 1px speckles when computing bbox.
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= ch) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= cw) continue;
          if (gray[ny * cw + nx] < 180) neighbors += 1;
        }
      }
      if (!neighbors) continue;
      inkCount += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (inkCount < 10 || maxX < minX || maxY < minY) return { kind: 'empty' };
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bh <= 6 && bw >= 6 && bw >= bh * 1.4) return { kind: 'dash' };
  if (bw <= 5 && bh <= 5) return { kind: 'empty' };

  const padSrc = 4;
  const tx0 = Math.max(0, minX - padSrc);
  const ty0 = Math.max(0, minY - padSrc);
  const tx1 = Math.min(cw, maxX + padSrc + 1);
  const ty1 = Math.min(ch, maxY + padSrc + 1);
  const tw = tx1 - tx0;
  const th = ty1 - ty0;

  const whitePad = 12;
  const pw = tw + whitePad * 2;
  const ph = th + whitePad * 2;
  const scale = 3;
  const outW = pw * scale;
  const outH = ph * scale;
  const outRgba = new Uint8ClampedArray(outW * outH * 4);
  outRgba.fill(255);

  // Bilinear upscale onto padded white background for sharp Tesseract single-line reading.
  for (let oy = 0; oy < outH; oy += 1) {
    const py = oy / scale - whitePad;
    const yFloor = Math.floor(py);
    const fy = py - yFloor;
    for (let ox = 0; ox < outW; ox += 1) {
      const px = ox / scale - whitePad;
      const xFloor = Math.floor(px);
      const fx = px - xFloor;
      const sample = (sx, sy) => {
        if (sx < 0 || sy < 0 || sx >= tw || sy >= th) return 255;
        return gray[(ty0 + sy) * cw + (tx0 + sx)];
      };
      const v00 = sample(xFloor, yFloor);
      const v10 = sample(xFloor + 1, yFloor);
      const v01 = sample(xFloor, yFloor + 1);
      const v11 = sample(xFloor + 1, yFloor + 1);
      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      const val = Math.max(0, Math.min(255, Math.round(top + (bot - top) * fy)));
      const op = (oy * outW + ox) * 4;
      outRgba[op] = val;
      outRgba[op + 1] = val;
      outRgba[op + 2] = val;
      outRgba[op + 3] = 255;
    }
  }

  return { kind: 'image', width: outW, height: outH, data: outRgba };
}

function cropToCanvas(crop) {
  const c = document.createElement('canvas');
  c.width = crop.width;
  c.height = crop.height;
  const ctx = c.getContext('2d');
  const img = new ImageData(crop.data, crop.width, crop.height);
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function refineOcrQuantitiesWithCellPass(
  worker,
  ocrCanvas,
  parsed,
  { khsIndex = new Map(), existingSpItems = [], srcImageData = null, recognizeCrop = null } = {}
) {
  const layout = parsed?._layout;
  if (!worker || !layout?.cols?.aktual || !Array.isArray(layout.anchorGeoms) || !layout.anchorGeoms.length) {
    return parsed;
  }
  const canUseDom = typeof document !== 'undefined' && typeof ImageData !== 'undefined';
  if (!srcImageData && (!ocrCanvas || !canUseDom)) return parsed;

  const imgData =
    srcImageData ||
    ocrCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, ocrCanvas.width, ocrCanvas.height);
  const srcRgba = imgData.data;
  const srcW = imgData.width;
  const srcH = imgData.height;
  const { cols, colSpacing, anchorGeoms } = layout;
  const colEntries = ['drm', 'aktual', 'tambah', 'kurang']
    .map((key) => [key, cols[key]])
    .filter(([, x]) => x !== null);
  if (!colEntries.length) return parsed;

  const halfW = Math.max(26, Math.min(48, Math.round((colSpacing || srcW * 0.07) * 0.36)));
  const spSet = buildExistingSpSet(existingSpItems);

  await worker.setParameters({
    tessedit_pageseg_mode: '7',
    tessedit_char_whitelist: '0123456789.,-'
  });

  let updated = false;
  for (const geom of anchorGeoms) {
    const item = parsed.items[geom.itemIndex];
    if (!item) continue;
    const needsCheck =
      item.confidence < 85 ||
      item.mathStatus === 'failed' ||
      (cols.drm !== null && item.drm === null) ||
      (item.aktual === 0 && item.drm !== null && item.kurang === null);
    if (!needsCheck) continue;

    const bandH = Math.max(36, geom.bandBottom - geom.bandTop);
    const halfH = Math.max(22, Math.min(34, Math.round(bandH * 0.44)));
    const read = { drm: null, aktual: null, tambah: null, kurang: null };
    const confs = [];

    for (const [key, cx] of colEntries) {
      const crop = cropNumericCellFromRgba(srcRgba, srcW, srcH, cx, geom.numCy, halfW, halfH);
      if (crop.kind !== 'image') {
        read[key] = null;
        continue;
      }
      const res = recognizeCrop
        ? await recognizeCrop(worker, crop)
        : await worker.recognize(cropToCanvas(crop));
      const rawTxt = cleanOcrNumToken(res?.data?.text || '');
      const val = parseIndonesianNumber(rawTxt);
      if (val !== null) {
        read[key] = val;
        const wc = Number(res?.data?.confidence);
        if (Number.isFinite(wc) && wc > 0) confs.push(wc);
      }
    }

    const rDrm = read.drm;
    const rAkt = read.aktual;
    const rTb = read.tambah;
    const rKr = read.kurang;
    const hasAny = rDrm !== null || rAkt !== null || rTb !== null || rKr !== null;
    if (!hasAny) continue;

    const effAkt =
      rAkt !== null
        ? rAkt
        : rDrm !== null
          ? Math.max(0, rDrm + (rTb || 0) - (rKr || 0))
          : 0;
    const mathOk =
      rDrm !== null && Math.abs(rDrm + (rTb || 0) - (rKr || 0) - effAkt) <= 0.05;
    const cellConf = confs.length ? Math.round(Math.min(...confs)) : item.confidence;
    const fillsMissing =
      (item.drm === null && rDrm !== null) ||
      (item.mathStatus === 'failed' && mathOk) ||
      (item.confidence < 75 && effAkt >= 0);

    if (!mathOk && !fillsMissing) continue;

    const nextDrm = rDrm !== null ? rDrm : item.drm;
    const nextTb = rTb !== null ? rTb : (mathOk ? null : item.tambah);
    const nextKr = rKr !== null ? rKr : (mathOk ? null : item.kurang);
    const nextAkt = mathOk
      ? effAkt
      : rAkt !== null
        ? rAkt
        : item.aktual;
    const nextConf = mathOk ? Math.max(item.confidence, Math.min(92, cellConf)) : Math.max(item.confidence, Math.min(82, cellConf));

    const refined = finalizeBoqRow({
      rowIndex: item.rowIndex,
      rawDesignator: geom.rawDesignator,
      khsIndex,
      spSet,
      drm: nextDrm,
      aktual: nextAkt,
      tambah: nextTb,
      kurang: nextKr,
      confidence: nextConf,
      bbox: geom.bbox,
      cropDataUrl: geom.cropDataUrl
    });
    parsed.items[geom.itemIndex] = refined;
    updated = true;
  }

  if (updated) {
    const refreshed = summarizeExtraction({
      sourceType: parsed.sourceType,
      archetype: parsed.archetype,
      metadata: parsed.metadata,
      items: parsed.items,
      warnings: parsed.warnings
    });
    Object.defineProperty(refreshed, '_layout', { value: layout, enumerable: false });
    return refreshed;
  }
  return parsed;
}

async function decodeImageToCanvas(blobOrFile) {
  const url = URL.createObjectURL(blobOrFile);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar BOQ.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    canvas.getContext('2d').drawImage(img, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function rawImageToCanvas(imgObj) {
  const canvas = document.createElement('canvas');
  canvas.width = imgObj.width;
  canvas.height = imgObj.height;
  const ctx = canvas.getContext('2d');
  const data = ctx.createImageData(imgObj.width, imgObj.height);
  const dst = data.data;
  const src = imgObj.bytes;
  if (imgObj.kind === 'raw-gray') {
    for (let i = 0, p = 0; i < src.length && p < dst.length; i += 1, p += 4) {
      dst[p] = src[i];
      dst[p + 1] = src[i];
      dst[p + 2] = src[i];
      dst[p + 3] = 255;
    }
  } else {
    for (let i = 0, p = 0; i + 2 < src.length && p < dst.length; i += 3, p += 4) {
      dst[p] = src[i];
      dst[p + 1] = src[i + 1];
      dst[p + 2] = src[i + 2];
      dst[p + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export async function runCanvasOcr({ sourceCanvas, khsIndex, existingSpItems, onProgress } = {}) {
  onProgress?.({ stage: 'preprocess', pct: 12, message: 'Menyiapkan gambar dan menekan coretan tinta biru...' });
  const ocrCanvas = preprocessImageCanvasForOcr(sourceCanvas);

  onProgress?.({ stage: 'load', pct: 22, message: 'Memuat mesin OCR offline...' });
  const { Tesseract, isLocal } = await loadTesseractRuntime();
  const workerOpts = {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        const pct = Math.min(90, 30 + Math.round((m.progress || 0) * 60));
        onProgress?.({ stage: 'ocr', pct, message: `Membaca tabel BOQ dengan OCR (${Math.round((m.progress || 0) * 100)}%)...` });
      }
    }
  };
  if (isLocal) {
    workerOpts.workerPath = OCR_LOCAL_WORKER;
    workerOpts.corePath = OCR_LOCAL_CORE;
    workerOpts.langPath = OCR_LOCAL_LANG;
    workerOpts.workerBlobURL = false;
    workerOpts.gzip = true;
  }

  const worker = await Tesseract.createWorker('eng', 1, workerOpts);
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '1'
    });
    const res = await worker.recognize(ocrCanvas, {}, { text: true, blocks: true });
    onProgress?.({ stage: 'parse', pct: 92, message: 'Memvalidasi designator terhadap Master KHS...' });
    const words = flattenTesseractWords(res?.data);
    let parsed = parseBoqFromOcrWords(words, {
      imgWidth: sourceCanvas.width,
      imgHeight: sourceCanvas.height,
      sourceCanvas,
      khsIndex,
      existingSpItems
    });
    onProgress?.({ stage: 'verify', pct: 96, message: 'Memverifikasi angka kolom per sel...' });
    parsed = await refineOcrQuantitiesWithCellPass(worker, ocrCanvas, parsed, {
      khsIndex,
      existingSpItems
    });
    onProgress?.({ stage: 'done', pct: 100, message: `Selesai: ${parsed.counts.total} baris terdeteksi.` });
    return parsed;
  } finally {
    await worker.terminate();
  }
}

export async function extractBoqFromUploadedFile(
  file,
  { arrayBuffer = null, khsIndex = new Map(), existingSpItems = [], onProgress = null } = {}
) {
  const bytes = arrayBuffer || (await file.arrayBuffer());
  const name = String(file?.name || '').toLowerCase();
  const mime = String(file?.type || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || name.endsWith('.pdf');

  if (isPdf) {
    onProgress?.({ stage: 'pdf', pct: 10, message: 'Memeriksa teks digital pada PDF...' });
    try {
      const pages = await extractPdfPages(bytes);
      const digital = parseBoqFromTextPages(pages, { khsIndex, existingSpItems });
      if (digital.items.length >= 2) {
        onProgress?.({ stage: 'done', pct: 100, message: `PDF digital terbaca: ${digital.counts.total} baris.` });
        return digital;
      }
    } catch {
      // Fall through to scanned PDF image extraction below.
    }

    onProgress?.({ stage: 'extract', pct: 15, message: 'PDF hasil scan terdeteksi, mengekstrak halaman gambar...' });
    const imgs = await extractPdfPageImages(bytes);
    if (!imgs.length) {
      throw new Error('Tidak ditemukan teks maupun gambar scan di dalam file PDF ini.');
    }

    const combinedItems = [];
    const combinedWarnings = [];
    let metadata = { lopName: null, wbs: null, wbsSuggested: null, pid: null, sto: null, siteId: null };
    const seenDes = new Set();

    for (let i = 0; i < imgs.length; i += 1) {
      const img = imgs[i];
      const sourceCanvas =
        img.kind === 'jpeg'
          ? await decodeImageToCanvas(new Blob([img.bytes], { type: 'image/jpeg' }))
          : rawImageToCanvas(img);
      const pageRes = await runCanvasOcr({
        sourceCanvas,
        khsIndex,
        existingSpItems,
        onProgress: (p) => {
          const base = Math.round((i / imgs.length) * 100);
          const span = Math.round(100 / imgs.length);
          onProgress?.({
            stage: p.stage,
            pct: Math.min(99, base + Math.round((p.pct / 100) * span)),
            message: imgs.length > 1 ? `Halaman ${i + 1}/${imgs.length}: ${p.message}` : p.message
          });
        }
      });

      if (!metadata.lopName && pageRes.metadata.lopName) metadata.lopName = pageRes.metadata.lopName;
      if (!metadata.wbs && pageRes.metadata.wbs) metadata.wbs = pageRes.metadata.wbs;
      if (!metadata.pid && pageRes.metadata.pid) metadata.pid = pageRes.metadata.pid;
      if (!metadata.sto && pageRes.metadata.sto) metadata.sto = pageRes.metadata.sto;
      if (!metadata.siteId && pageRes.metadata.siteId) metadata.siteId = pageRes.metadata.siteId;

      for (const item of pageRes.items) {
        const key = stripDesignatorAffixes(item.designator);
        if (seenDes.has(key)) continue;
        seenDes.add(key);
        combinedItems.push({ ...item, rowIndex: combinedItems.length + 1 });
      }
      combinedWarnings.push(...pageRes.warnings);
    }

    onProgress?.({ stage: 'done', pct: 100, message: `Selesai OCR: ${combinedItems.length} baris terdeteksi.` });
    return summarizeExtraction({
      sourceType: 'pdf_scanned_ocr',
      archetype: 'pdf_scanned_boq_ut',
      metadata,
      items: combinedItems,
      warnings: [...new Set(combinedWarnings)]
    });
  }

  const sourceCanvas = await decodeImageToCanvas(new Blob([bytes], { type: mime || 'image/png' }));
  const res = await runCanvasOcr({ sourceCanvas, khsIndex, existingSpItems, onProgress });
  return { ...res, sourceType: 'image_ocr' };
}
