import { extractPdfPages } from './sapPoParser.js';

/*
 * Format NDE / Nota Dinas Elektronik Telkom (hasil Print-to-PDF portal Notadinas):
 * Header: "Notadinas" lalu baris "Number : C.Tel.<no>/<kode>/<unit>/<tahun>",
 * contoh: "Number : C.Tel.51/PW 000/JTAK-611A010/2026".
 * Nomor di bagian header wajib selalu diprioritaskan di atas nomor referensi
 * yang dikutip di isi surat (misalnya "1. Menunjuk : Menunjuk Justifikasi 9330/LG/TA.0207/12-2026").
 */

function cleanCandidateNumber(raw) {
  let s = String(raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();

  // Strip leading punctuation/labels that sometimes leak after regex splits.
  s = s.replace(/^[:;=.,\-\s]+/, '');

  // Cut off trailing sibling metadata headers printed on the same line (ID & EN Notadinas).
  s = s.split(
    /\s+(?:tanggal|tgl\.?|lampiran|lamp\.?|perihal|hal|kepada|yth\.?|sifat|prioritas|dari|klasifikasi|to|from|cc|bcc|attachment|subject|date|priority|classification)\b/i
  )[0];
  s = s.split(/,\s*(?:tanggal|tgl\.?|date)\b/i)[0];

  // Collapse excessive spaces around slashes and fix accidental Skia glyph splits in Telkom codes.
  s = s
    .replace(/\s*\/\s*/g, '/')
    .replace(/\bC\.\s*Tel\.\s*(\d)/gi, 'C.Tel.$1')
    .replace(/\b([A-Z]{2,6})\s*-\s*([A-Z0-9]{2,})/g, '$1-$2')
    .replace(/\s{2,}/g, ' ')
    .replace(/[,.;:]+$/, '')
    .trim();

  return s;
}

function isValidLetterNumber(candidate) {
  const s = String(candidate || '').trim();
  if (s.length < 5 || s.length > 80) return false;
  if (!/\d/.test(s)) return false;
  if (/^https?:\/\//i.test(s) || /^www\./i.test(s)) return false;
  // Reject bare numeric dates such as 19/05/2026 or 2026-05-19.
  if (/^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(s)) return false;
  // Require at least one separator typical of Indonesian official letter numbers.
  if (!/[/.-]/.test(s)) return false;
  return true;
}

function buildLineList(rawText, pages = []) {
  const lines = [];
  if (Array.isArray(pages) && pages.length) {
    for (const page of pages.slice(0, 3)) {
      if (Array.isArray(page?.lines) && page.lines.length) {
        for (const l of page.lines) {
          const text = String(typeof l === 'string' ? l : l?.text || '').trim();
          if (text) lines.push(text);
        }
      } else if (typeof page?.text === 'string') {
        for (const part of page.text.split(/\r?\n/)) {
          const text = part.trim();
          if (text) lines.push(text);
        }
      }
    }
  }
  if (!lines.length && rawText) {
    for (const part of String(rawText).split(/\r?\n/)) {
      const text = part.trim();
      if (text) lines.push(text);
    }
  }
  return lines;
}

const LABEL_TOKENS =
  '(?:(?:letter|doc(?:ument)?|ref(?:erence)?|nde|nota\\s+dinas)\\s+)?number|no\\.?\\s*(?:surat|nde|justifikasi|nota\\s+dinas|dokumen|ref(?:erensi)?)|nomor(?:\\s+(?:surat|nde|justifikasi|nota\\s+dinas|dokumen))?|no\\.?';

const LABELED_NUMBER_RE = new RegExp(
  `^(?:${LABEL_TOKENS})\\s*(?:[:;=]|(?=\\s+[A-Z0-9]))\\s*(.*)$`,
  'i'
);

const LABEL_ONLY_RE = new RegExp(`^(?:${LABEL_TOKENS})\\s*[:;=]?\\s*$`, 'i');

const BODY_MARKER_RE = /^(?:\d+\.\s*menunjuk\b|menunjuk\b|dengan\s+hormat\b|sehubungan\b)/i;

// High-priority NDE / Notadinas Telkom formats (e.g. C.Tel.51/PW 000/JTAK-611A010/2026).
const NDE_PRIORITY_PATTERNS = [
  /\b(C\.\s*Tel\.?\s*\d{1,6}\s*\/\s*[A-Z]{2,5}(?:[\s.-]?[A-Z0-9]{1,6})?\s*\/\s*[A-Z0-9._\s-]{2,28}\s*\/\s*(?:\d{2}[./-])?\d{4})\b/i,
  /\b(Tel\.?\s*\d{1,6}\s*\/\s*[A-Z]{2,5}(?:[\s.-]?[A-Z0-9]{1,6})?\s*\/\s*[A-Z0-9._-]{2,24}\s*\/\s*(?:\d{2}[./-])?\d{4})\b/i,
  /\b((?:NDE|ND)[-\s.]?\d{1,6}\s*\/\s*[A-Z0-9.\s-]{2,18}\s*\/\s*[A-Z0-9._-]{2,24}(?:\s*\/\s*[A-Z0-9._-]{2,12})?)\b/i
];

const TELKOM_PATTERNS = [
  // C.Tel.51/PW 000/JTAK-611A010/2026 or Tel. 045/YN 000/TA-370000/2026
  /\b((?:C\.\s*)?Tel\.?\s*\d{1,6}\s*\/\s*[A-Z]{2,5}(?:[\s.-]?[A-Z0-9]{1,6})?\s*\/\s*[A-Z0-9._-]{2,24}\s*\/\s*(?:\d{2}[./-])?\d{4})\b/i,
  // ND-128/LG.000/TA-720000/05-2026 or NDE-01/..., JST-..., JUST-..., PLM-..., SP-...
  /\b((?:NDE|ND|JST|JUST|PLM|SP)[-\s.]?\d{1,6}\s*\/\s*[A-Z0-9.\s-]{2,18}\s*\/\s*[A-Z0-9._-]{2,24}(?:\s*\/\s*[A-Z0-9._-]{2,12})?)\b/i,
  // 8812/LG/TA.0207/05-2026 or 4429/LG.01/TA-370000/2026
  /\b(\d{1,6}\s*\/\s*[A-Z]{2,5}(?:[.\s-]?[A-Z0-9]{1,5})?\s*\/\s*[A-Z0-9._-]{2,24}\s*\/\s*(?:\d{2}[./-])?\d{4})\b/i
];

const GENERIC_SLASH_RE =
  /\b([A-Z0-9][A-Z0-9.-]{0,14}\/[A-Z0-9.-]{2,18}\/[A-Z0-9._-]{2,24}(?:\/[A-Z0-9._-]{2,12})?)\b/gi;

function findLabeledNumber(lineList, startIdx, endIdx) {
  for (let i = startIdx; i < Math.min(lineList.length, endIdx); i += 1) {
    const line = lineList[i];
    if (LABEL_ONLY_RE.test(line)) {
      const nextLine = lineList[i + 1] || '';
      // Handle 3-line HTML flex/table splits: "Number" / ":" / "C.Tel.51/..."
      const valueLine = /^[:;=]+$/.test(nextLine.trim()) ? lineList[i + 2] || '' : nextLine;
      const cand = cleanCandidateNumber(valueLine);
      if (isValidLetterNumber(cand)) {
        return cand;
      }
      continue;
    }
    const m = line.match(LABELED_NUMBER_RE);
    if (m && m[1]) {
      const cand = cleanCandidateNumber(m[1]);
      if (isValidLetterNumber(cand)) {
        return cand;
      }
    }
  }
  return '';
}

function findPatternMatch(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const cand = cleanCandidateNumber(m[1]);
      if (isValidLetterNumber(cand)) {
        return cand;
      }
    }
  }
  return '';
}

export function extractLetterNumberFromText(rawText, pages = [], { docKind = '' } = {}) {
  const lines = buildLineList(rawText, pages);
  const bodyStartIdx = lines.findIndex((line, idx) => idx >= 2 && BODY_MARKER_RE.test(line));
  const headerEndIdx = bodyStartIdx !== -1 ? bodyStartIdx : Math.min(lines.length, 25);
  const headerLines = lines.slice(0, headerEndIdx);
  const headerText = headerLines.join('\n');
  const scanText = lines.slice(0, 80).join('\n') || String(rawText || '');

  // Tier 1a: Explicit label ("Number :", "Nomor :", "No. NDE :") in header above body.
  const headerLabeled = findLabeledNumber(lines, 0, headerEndIdx);
  if (headerLabeled) return headerLabeled;

  // Tier 1b: Explicit label elsewhere in the first 60 lines.
  const bodyLabeled = findLabeledNumber(lines, headerEndIdx, 60);
  if (bodyLabeled) return bodyLabeled;

  // Tier 2a: For NDE documents, prioritize C.Tel./Tel./NDE/ND formats before Justifikasi numeric codes.
  if (docKind === 'nde') {
    const ndeHeaderMatch = findPatternMatch(headerText, NDE_PRIORITY_PATTERNS);
    if (ndeHeaderMatch) return ndeHeaderMatch;
    const ndeAnyMatch = findPatternMatch(scanText, NDE_PRIORITY_PATTERNS);
    if (ndeAnyMatch) return ndeAnyMatch;
  }

  // Tier 2b: Known Telkom / Telkom Akses numbering formats (header before full body).
  const telkomHeader = findPatternMatch(headerText, TELKOM_PATTERNS);
  if (telkomHeader) return telkomHeader;
  const telkomAny = findPatternMatch(scanText, TELKOM_PATTERNS);
  if (telkomAny) return telkomAny;

  // Tier 3: Generic 3+ slash-segmented document code containing both letters and digits.
  for (const target of [headerText, scanText]) {
    GENERIC_SLASH_RE.lastIndex = 0;
    let match;
    while ((match = GENERIC_SLASH_RE.exec(target)) !== null) {
      const cand = cleanCandidateNumber(match[1]);
      if (/[A-Za-z]/.test(cand) && /\d/.test(cand) && isValidLetterNumber(cand)) {
        return cand;
      }
    }
  }

  return '';
}

export async function parsePelimpahanLetterPdf(
  arrayBuffer,
  { docKind = 'justifikasi', fileName = '' } = {}
) {
  const pages = await extractPdfPages(arrayBuffer);
  const allText = pages.map((p) => String(p.text || '')).join('\n');
  const trimmedText = allText.replace(/\s+/g, ' ').trim();
  const isScanned = trimmedText.length < 20;
  const nomorSurat = isScanned
    ? ''
    : extractLetterNumberFromText(allText, pages, { docKind });
  const previewSnippet = trimmedText.slice(0, 220);

  return {
    nomorSurat,
    detected: Boolean(nomorSurat),
    isScanned,
    pageCount: pages.length,
    previewSnippet,
    fileName: String(fileName || ''),
    docKind
  };
}
