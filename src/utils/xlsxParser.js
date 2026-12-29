const UNIT_CANONICAL = {
  meter: 'meter',
  mtr: 'mtr',
  m: 'meter',
  pcs: 'pcs',
  pc: 'pcs',
  piece: 'pcs',
  unit: 'unit',
  set: 'set',
  bh: 'bh',
  buah: 'bh',
  btg: 'btg',
  batang: 'btg',
  core: 'core',
  node: 'node',
  port: 'port',
  titik: 'titik',
  track: 'track',
  lumpsum: 'lumpsum',
  lumpsump: 'lumpsum',
  ls: 'lumpsum',
  m2: 'm2',
  m3: 'm3',
  lot: 'lot',
  roll: 'roll',
  box: 'box',
  pak: 'pak',
  pack: 'pack',
  pair: 'pair',
  pasang: 'pasang',
  km: 'km',
  kg: 'kg',
  tube: 'tube',
  rack: 'rack',
  slot: 'slot',
  link: 'link',
  site: 'site',
  span: 'span',
  pole: 'pole',
  tiang: 'tiang'
};

function decodeXmlEntities(text) {
  return String(text || '').replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, entity) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return m;
  });
}

function getAttr(attrText, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`);
  const match = attrText.match(re);
  return match ? decodeXmlEntities(match[2] ?? match[3] ?? '') : '';
}

function colRefToIndex(ref) {
  const match = String(ref || '').match(/^([A-Z]+)/i);
  if (!match) return 0;
  const letters = match[1].toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function cleanText(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r\n|\r/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

function cleanNullable(val) {
  const text = cleanText(val);
  return text && text !== '-' ? text : null;
}

function parsePrice(val) {
  if (val === null || val === undefined) return null;
  const raw = String(val).trim();
  if (!raw || raw === '-' || raw === '–' || /^n\/a$/i.test(raw) || raw === 'None') return null;
  let cleaned = raw.replace(/rp\.?\s*/i, '').replace(/\s+/g, '');
  if (!cleaned) return null;
  if (cleaned.includes('.') && cleaned.includes(',')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes('.')) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  } else if (cleaned.includes(',')) {
    if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

function normalizeUnit(val) {
  const raw = cleanText(val);
  if (!raw) return '';
  const key = raw.toLowerCase().replace(/\.+$/, '');
  return UNIT_CANONICAL[key] || raw.toLowerCase();
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung DecompressionStream untuk membaca file .xlsx.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).arrayBuffer();
}

async function unzipEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('File bukan arsip Excel .xlsx yang valid (pastikan format .xlsx, bukan .xls lama).');
  }
  const view = new DataView(buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');

  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Struktur ZIP file .xlsx rusak atau tidak lengkap.');
  }

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const entries = new Map();
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i += 1) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    // Read compressed size from Central Directory because bit-3 data descriptors leave LFH size at 0.
    const compSize = view.getUint32(ptr + 20, true);
    const uncompSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.set(name, { method, compSize, uncompSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  const readEntryText = async (targetName) => {
    const entry = entries.get(targetName);
    if (!entry) return null;
    const lfh = entry.localHeaderOffset;
    if (view.getUint32(lfh, true) !== 0x04034b50) {
      throw new Error(`Header entri ZIP tidak valid untuk ${targetName}.`);
    }
    const lfhNameLen = view.getUint16(lfh + 26, true);
    const lfhExtraLen = view.getUint16(lfh + 28, true);
    const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) {
      return decoder.decode(compBytes);
    }
    if (entry.method === 8) {
      const inflated = await inflateRaw(compBytes);
      return decoder.decode(new Uint8Array(inflated));
    }
    throw new Error(`Metode kompresi ZIP tidak didukung (${entry.method}).`);
  };

  return { entries, readEntryText };
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const strings = [];
  const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let siMatch;
  while ((siMatch = siRe.exec(xml)) !== null) {
    const inner = siMatch[1];
    let combined = '';
    let tMatch;
    tRe.lastIndex = 0;
    while ((tMatch = tRe.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorkbookSheets(workbookXml, relsXml) {
  const relMap = new Map();
  const relRe = /<Relationship\b([^>]*?)\/?\s*>/g;
  let relMatch;
  while ((relMatch = relRe.exec(relsXml || '')) !== null) {
    const attrs = relMatch[1];
    const id = getAttr(attrs, 'Id');
    const target = getAttr(attrs, 'Target');
    if (id && target) {
      relMap.set(id, target.startsWith('xl/') ? target : `xl/${target.replace(/^\/+/, '')}`);
    }
  }

  const sheets = [];
  const sheetRe = /<sheet\b([^>]*?)\/?\s*>/g;
  let sMatch;
  while ((sMatch = sheetRe.exec(workbookXml || '')) !== null) {
    const attrs = sMatch[1];
    const name = getAttr(attrs, 'name');
    const rid = getAttr(attrs, 'r:id');
    const state = (getAttr(attrs, 'state') || 'visible').toLowerCase();
    const hidden = state === 'hidden' || state === 'veryhidden';
    const path = relMap.get(rid);
    if (name && path) {
      sheets.push({ name, path, state, hidden });
    }
  }
  return sheets;
}

function parseCellRefCoord(ref) {
  const match = String(ref || '').trim().match(/^([A-Z]+)(\d+)$/i);
  if (!match) return null;
  return { col: colRefToIndex(match[1]), rowNum: Number(match[2]) };
}

function parseMergeCells(sheetXml) {
  if (!sheetXml) return [];
  const merges = [];
  const mcRe = /<mergeCell\b[^>]*ref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*\/?>/gi;
  let m;
  while ((m = mcRe.exec(sheetXml)) !== null) {
    const ref = String(m[1] || m[2] || '').trim();
    const parts = ref.split(':');
    if (parts.length !== 2) continue;
    const start = parseCellRefCoord(parts[0]);
    const end = parseCellRefCoord(parts[1]);
    if (!start || !end) continue;
    merges.push({
      r1: Math.min(start.rowNum, end.rowNum),
      c1: Math.min(start.col, end.col),
      r2: Math.max(start.rowNum, end.rowNum),
      c2: Math.max(start.col, end.col)
    });
  }
  return merges;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const rows = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  const vRe = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/;
  const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;

  let rMatch;
  while ((rMatch = rowRe.exec(sheetXml || '')) !== null) {
    const rowAttrs = rMatch[1];
    const rowNum = Number(getAttr(rowAttrs, 'r')) || rows.length + 1;
    const rowBody = rMatch[2];
    const cells = [];
    let hasValue = false;

    cellRe.lastIndex = 0;
    let cMatch;
    while ((cMatch = cellRe.exec(rowBody)) !== null) {
      const cAttrs = cMatch[1];
      const cBody = cMatch[2] || '';
      const ref = getAttr(cAttrs, 'r');
      const type = getAttr(cAttrs, 't');
      const col = ref ? colRefToIndex(ref) : cells.length;
      let val = null;

      if (type === 's') {
        const vm = cBody.match(vRe);
        if (vm) {
          const idx = Number(vm[1]);
          if (Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length) {
            val = sharedStrings[idx];
          }
        }
      } else if (type === 'inlineStr') {
        let combined = '';
        let tm;
        tRe.lastIndex = 0;
        while ((tm = tRe.exec(cBody)) !== null) {
          combined += decodeXmlEntities(tm[1]);
        }
        val = combined;
      } else if (type === 'str') {
        const vm = cBody.match(vRe);
        val = vm ? decodeXmlEntities(vm[1]) : null;
      } else if (type === 'e') {
        val = null;
      } else {
        const vm = cBody.match(vRe);
        val = vm ? decodeXmlEntities(vm[1]) : null;
      }

      if (val !== null && val !== '') {
        cells[col] = val;
        hasValue = true;
      }
    }

    if (hasValue) {
      // Densify sparse leading/middle holes so array methods never read undefined.
      for (let k = 0; k < cells.length; k += 1) {
        if (cells[k] === undefined) cells[k] = '';
      }
      rows.push({ rowNum, cells });
    }
  }
  return rows;
}

function detectHeaderLayout(rows) {
  const maxScan = Math.min(rows.length, 30);
  let headerIdx = -1;

  for (let i = 0; i < maxScan; i += 1) {
    const rowUpper = rows[i].cells.map((c) => cleanText(c).toUpperCase());
    const hasDes = rowUpper.some((c) => c.includes('DESIGNATOR'));
    const hasUraian = rowUpper.some((c) => c.includes('URAIAN'));
    if (hasDes && hasUraian) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return null;

  const headerRow = rows[headerIdx].cells.map((c) => cleanText(c).toUpperCase());
  const nextRow1 = (rows[headerIdx + 1]?.cells || []).map((c) => cleanText(c).toUpperCase());
  const nextRow2 = (rows[headerIdx + 2]?.cells || []).map((c) => cleanText(c).toUpperCase());

  let matDesCol = null;
  let jasaDesCol = null;
  let desCol = null;
  let uraianCol = null;
  let satCol = null;
  let jenisCol = null;
  let qaCol = null;

  const scanCols = Math.max(headerRow.length, nextRow1.length, nextRow2.length);
  for (let c = 0; c < scanCols; c += 1) {
    const h = headerRow[c] || '';
    const h1 = nextRow1[c] || '';
    const hAll = `${h} ${h1}`;

    if (matDesCol === null && hAll.includes('MATERIAL') && hAll.includes('DESIGNATOR')) {
      matDesCol = c;
    } else if (jasaDesCol === null && hAll.includes('JASA') && hAll.includes('DESIGNATOR')) {
      jasaDesCol = c;
    } else if (desCol === null && (h.includes('ITEM DESIGNATOR') || h === 'DESIGNATOR' || h1.includes('ITEM DESIGNATOR'))) {
      desCol = c;
    }

    if (uraianCol === null && h.includes('URAIAN')) uraianCol = c;
    if (satCol === null && h.includes('SATUAN')) satCol = c;
    if (jenisCol === null && (h === 'JENIS' || h.includes('PEKERJAAN') && !h.includes('URAIAN'))) jenisCol = c;
    if (qaCol === null && (h.includes('LIST OF LOM QA') || h1.includes('LIST OF LOM QA') || h === 'QA')) qaCol = c;
  }

  if (desCol === null) {
    desCol = headerRow.findIndex((h) => h.includes('DESIGNATOR'));
  }
  if (uraianCol === null || satCol === null || desCol === -1) return null;

  // Detect Paket columns on the header row or the next sub-header row.
  const pakets = [];
  const paketRows = [headerRow, nextRow1];
  for (const rowUpper of paketRows) {
    for (let c = 0; c < rowUpper.length; c += 1) {
      const match = (rowUpper[c] || '').match(/PAKET[\s_-]*(\d+)/i);
      if (!match) continue;
      const paketName = `Paket-${Number(match[1])}`;
      if (!pakets.some((p) => p.name === paketName)) {
        pakets.push({ name: paketName, matCol: c, jasaCol: c + 1 });
      }
    }
    if (pakets.length > 0) break;
  }

  let dataStartIdx = headerIdx + 1;
  const isSubHeader = (arr) => arr.some((c) => c === 'MATERIAL' || c === 'JASA' || c.startsWith('PAKET'));
  while (dataStartIdx < rows.length && dataStartIdx <= headerIdx + 2 && isSubHeader((rows[dataStartIdx].cells || []).map((c) => cleanText(c).toUpperCase()))) {
    dataStartIdx += 1;
  }

  // Fallback for single-paket simplified Excel sheets with one Material / Jasa pair.
  if (pakets.length === 0) {
    let matCol = null;
    let jasaCol = null;
    for (let c = satCol + 1; c < scanCols; c += 1) {
      const txt = `${headerRow[c] || ''} ${nextRow1[c] || ''}`;
      if (matCol === null && txt.includes('MATERIAL')) matCol = c;
      else if (jasaCol === null && txt.includes('JASA')) jasaCol = c;
    }
    if (matCol !== null || jasaCol !== null) {
      pakets.push({ name: 'Paket-9', matCol: matCol ?? -1, jasaCol: jasaCol ?? -1 });
    } else {
      return null;
    }
  }

  return {
    dataStartIdx,
    matDesCol,
    jasaDesCol,
    desCol,
    uraianCol,
    satCol,
    jenisCol,
    qaCol,
    pakets
  };
}

export async function parseKhsXlsxFile(fileOrBuffer, options = {}) {
  try {
    const isFile = typeof fileOrBuffer?.arrayBuffer === 'function';
    const fileName = options.fileName || (isFile ? fileOrBuffer.name : 'upload.xlsx');
    if (fileName && !fileName.toLowerCase().endsWith('.xlsx')) {
      return {
        ok: false,
        error: 'Format file harus Excel modern (.xlsx). Simpan ulang file .xls lama sebagai .xlsx terlebih dahulu.'
      };
    }

    const buffer = isFile ? await fileOrBuffer.arrayBuffer() : fileOrBuffer;
    const { readEntryText } = await unzipEntries(buffer);
    const [workbookXml, relsXml, sharedXml] = await Promise.all([
      readEntryText('xl/workbook.xml'),
      readEntryText('xl/_rels/workbook.xml.rels'),
      readEntryText('xl/sharedStrings.xml')
    ]);

    if (!workbookXml) {
      return { ok: false, error: 'File .xlsx tidak memiliki metadata workbook (xl/workbook.xml).' };
    }

    const sheets = parseWorkbookSheets(workbookXml, relsXml);
    if (!sheets.length) {
      return { ok: false, error: 'Tidak ditemukan worksheet di dalam file Excel.' };
    }

    const preferred = String(options.preferredSheetName || '').trim().toLowerCase();
    const chosenSheet =
      (preferred && sheets.find((s) => s.name.trim().toLowerCase() === preferred)) || sheets[0];

    const sheetXml = await readEntryText(chosenSheet.path);
    if (!sheetXml) {
      return { ok: false, error: `Worksheet "${chosenSheet.name}" tidak dapat dibaca.` };
    }

    const sharedStrings = parseSharedStrings(sharedXml);
    const rows = parseWorksheetRows(sheetXml, sharedStrings);
    const layout = detectHeaderLayout(rows);
    if (!layout) {
      return {
        ok: false,
        error: `Header tabel KHS (Designator, Uraian Pekerjaan, Satuan, dan kolom Paket Material/Jasa) tidak terdeteksi di sheet "${chosenSheet.name}".`
      };
    }

    const periodId = options.periodId || chosenSheet.name;
    const items = [];
    let currentCategory = 'OSP-FO';

    for (let i = layout.dataStartIdx; i < rows.length; i += 1) {
      const { rowNum, cells } = rows[i];
      const get = (col) => (col !== null && col >= 0 && col < cells.length ? cleanText(cells[col]) : '');

      const designator = get(layout.desCol);
      const uraian = get(layout.uraianCol);
      const satuan = normalizeUnit(get(layout.satCol));
      const matDes = cleanNullable(get(layout.matDesCol));
      const jasaDes = cleanNullable(get(layout.jasaDesCol));
      const qa = cleanNullable(get(layout.qaCol));

      const prices = {};
      let hasAnyPrice = false;
      for (const pk of layout.pakets) {
        const matVal = pk.matCol >= 0 ? parsePrice(cells[pk.matCol]) : null;
        const jasaVal = pk.jasaCol >= 0 ? parsePrice(cells[pk.jasaCol]) : null;
        if (matVal !== null || jasaVal !== null) hasAnyPrice = true;
        prices[pk.name] = { material: matVal, jasa: jasaVal };
      }

      if (!designator && !uraian) continue;

      if (!satuan && !hasAnyPrice) {
        const heading = uraian || designator;
        if (heading && heading.length <= 160) {
          let cleanedHeading = heading.replace(/\s+/g, ' ').trim().replace(/-+$/, '').trim();
          cleanedHeading = cleanedHeading.replace('toi Fiber', 'to Fiber');
          if (cleanedHeading.toLowerCase() === 'kosong') cleanedHeading = 'Lainnya';
          currentCategory = cleanedHeading;
        }
        continue;
      }

      const jenis = get(layout.jenisCol) || currentCategory || 'OSP-FO';
      items.push({
        id: `${periodId}:${items.length + 1}`,
        designator: designator || matDes || jasaDes || `ITEM-${rowNum}`,
        designatorMaterial: matDes,
        designatorJasa: jasaDes,
        uraian: uraian.replace(/\n+/g, ' ').trim() || designator,
        satuan: satuan || '-',
        jenis,
        kategori: currentCategory,
        qa,
        prices
      });
    }

    if (!items.length) {
      return { ok: false, error: 'Tidak ada baris item harga satuan valid yang berhasil diekstrak.' };
    }

    const paketNames = layout.pakets.map((p) => p.name);
    const jenisList = [...new Set(items.map((it) => it.jenis).filter(Boolean))].sort();
    const satuanList = [...new Set(items.map((it) => it.satuan).filter((s) => s && s !== '-'))].sort();

    return {
      ok: true,
      sourceFileName: fileName,
      sheetName: chosenSheet.name,
      availableSheets: sheets.map((s) => s.name),
      pakets: paketNames,
      total: items.length,
      jenisList,
      satuanList,
      items
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membaca dan mengekstrak file Excel .xlsx.'
    };
  }
}

export const PID_DEFAULT_HEADERS = [
  'No',
  'Project ID',
  'Project ID SAP',
  'Nama Project',
  'Portofolio',
  'Nomor Kontrak',
  'Program',
  'Jenis Eksekusi',
  'PM',
  'Tanggal Mulai',
  'Tanggal Selesai',
  'Tipe Project',
  'Fase',
  'Customer',
  'Status Project'
];

export function parseExcelDateCell(val) {
  const text = cleanText(val);
  if (!text || text === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const slashMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    let p1 = Number(slashMatch[1]);
    let p2 = Number(slashMatch[2]);
    if (p2 > 12 && p1 <= 12) {
      const tmp = p1;
      p1 = p2;
      p2 = tmp;
    }
    if (p2 >= 1 && p2 <= 12 && p1 >= 1 && p1 <= 31) {
      const dd = String(p1).padStart(2, '0');
      const mm = String(p2).padStart(2, '0');
      return `${slashMatch[3]}-${mm}-${dd}`;
    }
    return text;
  }
  const num = Number(text);
  if (Number.isFinite(num) && num >= 20000 && num <= 80000) {
    const epochMs = Date.UTC(1899, 11, 30) + Math.round(num) * 86400000;
    const d = new Date(epochMs);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return text;
}

const PID_HEADER_ALIASES = [
  ['no', ['NO', 'NO.']],
  ['projectId', ['PROJECT ID', 'PID']],
  ['wbs', ['PROJECT ID SAP', 'WBS', 'ID WBS']],
  ['nama', ['NAMA PROJECT', 'NAMA LOP', 'PROJECT NAME']],
  ['portofolio', ['PORTOFOLIO', 'PORTFOLIO']],
  ['nomorKontrak', ['NOMOR KONTRAK', 'NO KONTRAK', 'NO. KONTRAK']],
  ['program', ['PROGRAM']],
  ['jenisEksekusi', ['JENIS EKSEKUSI']],
  ['pm', ['PM', 'PROJECT MANAGER']],
  ['tanggalMulai', ['TANGGAL MULAI', 'TGL MULAI', 'START DATE']],
  ['tanggalSelesai', ['TANGGAL SELESAI', 'TGL SELESAI', 'END DATE']],
  ['tipeProject', ['TIPE PROJECT', 'TIPE']],
  ['fase', ['FASE', 'PHASE']],
  ['customer', ['CUSTOMER', 'PELANGGAN']],
  ['status', ['STATUS PROJECT', 'STATUS']]
];

function detectPidHeaderLayout(rows) {
  const maxScan = Math.min(rows.length, 15);
  for (let i = 0; i < maxScan; i += 1) {
    const upperCells = (rows[i].cells || []).map((c) => cleanText(c).toUpperCase());
    const hasPid = upperCells.some((c) => c === 'PROJECT ID' || c === 'PROJECT ID SAP' || c === 'WBS');
    const hasNama = upperCells.some((c) => c.includes('NAMA PROJECT') || c.includes('NAMA LOP'));
    if (!hasPid && !hasNama) continue;

    const colMap = PID_HEADER_ALIASES.map(([key, aliases], fallbackIdx) => {
      let found = -1;
      for (const alias of aliases) {
        found = upperCells.findIndex((c) => c === alias);
        if (found !== -1) break;
      }
      if (found === -1) {
        for (const alias of aliases) {
          if (alias.length < 4) continue;
          found = upperCells.findIndex((c) => c.includes(alias));
          if (found !== -1) break;
        }
      }
      return { key, col: found !== -1 ? found : fallbackIdx };
    });

    return {
      dataStartIdx: i + 1,
      colMap
    };
  }
  return null;
}

export async function parsePidXlsxFile(fileOrBuffer, options = {}) {
  try {
    const isFile = typeof fileOrBuffer?.arrayBuffer === 'function';
    const fileName = options.fileName || (isFile ? fileOrBuffer.name : 'PID_UPLOAD.xlsx');
    if (fileName && !fileName.toLowerCase().endsWith('.xlsx')) {
      return {
        ok: false,
        error: 'Format file harus Excel modern (.xlsx). Simpan ulang file .xls lama sebagai .xlsx terlebih dahulu.'
      };
    }

    const buffer = isFile ? await fileOrBuffer.arrayBuffer() : fileOrBuffer;
    const { readEntryText } = await unzipEntries(buffer);
    const [workbookXml, relsXml, sharedXml] = await Promise.all([
      readEntryText('xl/workbook.xml'),
      readEntryText('xl/_rels/workbook.xml.rels'),
      readEntryText('xl/sharedStrings.xml')
    ]);

    if (!workbookXml) {
      return { ok: false, error: 'File .xlsx tidak memiliki metadata workbook (xl/workbook.xml).' };
    }

    const sheets = parseWorkbookSheets(workbookXml, relsXml);
    if (!sheets.length) {
      return { ok: false, error: 'Tidak ditemukan worksheet di dalam file Excel.' };
    }

    const preferred = String(options.preferredSheetName || '').trim().toLowerCase();
    const chosenSheet =
      (preferred && sheets.find((s) => s.name.trim().toLowerCase() === preferred)) ||
      sheets.find((s) => s.name.toLowerCase().includes('pid')) ||
      sheets[0];

    const sheetXml = await readEntryText(chosenSheet.path);
    if (!sheetXml) {
      return { ok: false, error: `Worksheet "${chosenSheet.name}" tidak dapat dibaca.` };
    }

    const sharedStrings = parseSharedStrings(sharedXml);
    const rows = parseWorksheetRows(sheetXml, sharedStrings);
    const layout = detectPidHeaderLayout(rows);
    if (!layout) {
      return {
        ok: false,
        error: `Header tabel PID (Project ID, Project ID SAP, Nama Project) tidak terdeteksi di sheet "${chosenSheet.name}".`
      };
    }

    const outRows = [];
    let wbsCount = 0;

    for (let i = layout.dataStartIdx; i < rows.length; i += 1) {
      const { cells } = rows[i];
      const tuple = layout.colMap.map(({ key, col }) => {
        const raw = col >= 0 && col < cells.length ? cells[col] : '';
        if (key === 'tanggalMulai' || key === 'tanggalSelesai') {
          return parseExcelDateCell(raw);
        }
        return cleanText(raw);
      });

      const hasContent = tuple.slice(1).some((val) => val !== '');
      if (!hasContent) continue;

      if (!tuple[0]) {
        tuple[0] = String(outRows.length + 1);
      }
      if (tuple[2] && tuple[2] !== '-') {
        wbsCount += 1;
      }
      outRows.push(tuple);
    }

    if (!outRows.length) {
      return { ok: false, error: 'Tidak ada baris data PID valid yang berhasil diekstrak.' };
    }

    return {
      ok: true,
      meta: {
        sourceFile: fileName,
        sheetName: chosenSheet.name,
        extractedAt: new Date().toISOString(),
        total: outRows.length,
        wbsCount,
        headers: [...PID_DEFAULT_HEADERS],
        isUploadedOverride: true
      },
      rows: outRows
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membaca dan mengekstrak file Excel PID (.xlsx).'
    };
  }
}

export async function readXlsxWorkbook(arrayBuffer) {
  const { readEntryText } = await unzipEntries(arrayBuffer);
  const workbookXml = await readEntryText('xl/workbook.xml');
  const relsXml = await readEntryText('xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relsXml) {
    throw new Error('File Excel (.xlsx) tidak memiliki metadata sheet yang valid.');
  }

  const sharedStringsXml = await readEntryText('xl/sharedStrings.xml');
  const sharedStrings = parseSharedStrings(sharedStringsXml);
  const sheetDefs = parseWorkbookSheets(workbookXml, relsXml);
  if (!sheetDefs.length) {
    throw new Error('Tidak ditemukan sheet di dalam file Excel (.xlsx).');
  }

  const sheets = [];
  for (const sdef of sheetDefs) {
    const xml = await readEntryText(sdef.path);
    const rows = xml ? parseWorksheetRows(xml, sharedStrings) : [];
    const merges = xml ? parseMergeCells(xml) : [];
    sheets.push({
      name: sdef.name,
      path: sdef.path,
      state: sdef.state || 'visible',
      hidden: Boolean(sdef.hidden),
      rows,
      merges
    });
  }
  return { sheets };
}
