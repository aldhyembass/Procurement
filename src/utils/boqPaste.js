import { iconSpan } from '../components/icons.js';
import { escapeHtml, formatNumber } from './format.js';
import { calculateBoqRow } from './penetapanStore.js';
import { normalizeDesignatorKey } from './ospFoValidation.js';

const TRUE_FLAG_RE = /^(?:ya|yes|y|true|1|m|mat|material|v|x|✓|check|checked)$/i;
const FALSE_FLAG_RE = /^(?:tidak|tdk|no|n|false|0|j|jasa|non|non-material|-)$/i;
const HEADER_COL0_RE = /^(?:no\.?|#|nomor|designator|kode|material|item)$/i;
const HEADER_COL1_RE = /^(?:designator|kode|material|item|qty|kuantitas|vol(?:ume)?|jumlah|uraian)$/i;
const TRAILING_UNIT_RE = /\s+(?:m|mtr|meter|pcs|pkt|paket|bh|buah|unit|btg|batang|set|ls|lot|titik|ttk|core|span|roll|lsg)$/i;

export function parsePasteQtyDetailed(raw) {
  let s = String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (!s) return { state: 'empty', value: NaN };
  if (/^[-\u2013\u2014]$/.test(s)) return { state: 'zero', value: 0 };
  s = s.replace(TRAILING_UNIT_RE, '').trim();
  s = s.replace(/\s+/g, '');
  if (!/^-?[\d.,]+$/.test(s)) return { state: 'invalid', value: NaN };

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');

  let normalized = s;
  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // Indonesian style: 1.250,5 -> 1250.5
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US style: 1,250.5 -> 1250.5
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
  if (!Number.isFinite(num)) return { state: 'invalid', value: NaN };
  if (num === 0) return { state: 'zero', value: 0 };
  if (num > 0) return { state: 'valid', value: num };
  return { state: 'invalid', value: NaN };
}

export function parsePasteQty(raw) {
  const detail = parsePasteQtyDetailed(raw);
  return detail.state === 'valid' ? detail.value : NaN;
}

function splitExcelLine(line) {
  if (line.includes('\t')) {
    return line.split('\t').map((c) => c.trim());
  }
  if (line.includes(';')) {
    return line.split(';').map((c) => c.trim());
  }
  if (line.includes('|')) {
    return line.split('|').map((c) => c.trim());
  }
  if (/\s{2,}/.test(line)) {
    return line.split(/\s{2,}/).map((c) => c.trim());
  }
  const csvMatch = line.match(/^([^,]+),\s*(\d+(?:\.\d+)?)(?:,\s*(.+))?$/);
  if (csvMatch) {
    return [csvMatch[1].trim(), csvMatch[2].trim(), (csvMatch[3] || '').trim()].filter(
      (v, idx) => idx < 2 || v !== ''
    );
  }
  const wsMatch = line.match(
    /^(\S+)\s+([\d.,]+|-)(?:\s+(ya|yes|y|true|1|m|mat|material|tidak|tdk|no|n|false|0|j|jasa|non|-))?$/i
  );
  if (wsMatch) {
    return [wsMatch[1].trim(), wsMatch[2].trim(), (wsMatch[3] || '').trim()].filter(
      (v, idx) => idx < 2 || v !== ''
    );
  }
  return [line.trim()];
}

function resolveDesignatorMatch(rawDes, khsIndex) {
  const clean = String(rawDes || '').trim();
  if (!clean) return { designator: '', matched: false };
  const upper = clean.toUpperCase();
  if (khsIndex && khsIndex.has(upper)) {
    return { designator: khsIndex.get(upper).designator, matched: true };
  }
  const stripped = upper.replace(/-+$/, '').trim();
  if (stripped && stripped !== upper && khsIndex && khsIndex.has(stripped)) {
    return { designator: khsIndex.get(stripped).designator, matched: true };
  }
  return { designator: clean, matched: false };
}

function parseMaterialFlag(rawFlag, fallback) {
  const flag = String(rawFlag ?? '').trim();
  if (!flag) return Boolean(fallback);
  if (TRUE_FLAG_RE.test(flag)) return true;
  if (FALSE_FLAG_RE.test(flag)) return false;
  return Boolean(fallback);
}

function trimTrailingBlankLines(lines) {
  const copy = [...lines];
  while (copy.length && !copy[copy.length - 1].trim()) {
    copy.pop();
  }
  return copy;
}

export function parseBoqPasteText(
  rawText,
  khsIndex,
  paket,
  { defaultUseMaterial = false, existingDesignators = null } = {}
) {
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    return {
      rows: [],
      skippedHeader: false,
      stats: {
        total: 0,
        applicableCount: 0,
        validCount: 0,
        matchedCount: 0,
        unmatchedCount: 0,
        invalidQtyCount: 0,
        zeroQtyCount: 0,
        duplicateCount: 0,
        estimatedTotal: 0
      }
    };
  }

  const existingKeySet = new Set();
  if (existingDesignators) {
    for (const d of existingDesignators) {
      const k = normalizeDesignatorKey(d, khsIndex);
      if (k) existingKeySet.add(k);
    }
  }
  const seenPasteKeys = new Set();

  let startIdx = 0;
  let skippedHeader = false;
  let hasLeadingNoCol = false;
  const firstCols = splitExcelLine(lines[0]);
  if (
    firstCols.length >= 2 &&
    HEADER_COL0_RE.test(firstCols[0]) &&
    HEADER_COL1_RE.test(firstCols[1])
  ) {
    skippedHeader = true;
    startIdx = 1;
    if (/^(?:no\.?|#|nomor)$/i.test(firstCols[0]) && firstCols.length >= 3) {
      hasLeadingNoCol = true;
    }
  }

  const rawEntries = [];
  let hasAnyExplicitQty = false;

  for (let i = startIdx; i < lines.length; i += 1) {
    const rawCols = splitExcelLine(lines[i]);
    if (!rawCols.length) continue;

    let colDes = rawCols[0] || '';
    let colQty = rawCols[1] ?? '';
    let colMat = rawCols[2] ?? '';

    // Support accidental leading "No" column copied from Excel (e.g. "1\tAC-OF-SM-12D\t500").
    const looksLikeLeadingSeq =
      (hasLeadingNoCol && rawCols.length >= 3) ||
      (rawCols.length >= 3 &&
        /^\d+$/.test(rawCols[0]) &&
        resolveDesignatorMatch(rawCols[1], khsIndex).matched &&
        parsePasteQtyDetailed(rawCols[2]).state !== 'invalid' &&
        parsePasteQtyDetailed(rawCols[2]).state !== 'empty');

    if (looksLikeLeadingSeq) {
      colDes = rawCols[1] || '';
      colQty = rawCols[2] ?? '';
      colMat = rawCols[3] ?? '';
    }

    const { designator, matched } = resolveDesignatorMatch(colDes, khsIndex);
    if (!designator) continue;

    const qtyDetail = parsePasteQtyDetailed(colQty);
    if (qtyDetail.state !== 'empty') {
      hasAnyExplicitQty = true;
    }

    rawEntries.push({
      lineNo: i + 1,
      designator,
      matched,
      colQty,
      colMat,
      qtyDetail
    });
  }

  const rows = [];
  let applicableCount = 0;
  let validCount = 0;
  let matchedCount = 0;
  let unmatchedCount = 0;
  let invalidQtyCount = 0;
  let zeroQtyCount = 0;
  let duplicateCount = 0;
  let estimatedTotal = 0;

  for (const entry of rawEntries) {
    const { lineNo, designator, matched, colQty, colMat, qtyDetail } = entry;
    const normKey = normalizeDesignatorKey(designator, khsIndex);
    const isZeroQty =
      qtyDetail.state === 'zero' ||
      (qtyDetail.state === 'empty' && hasAnyExplicitQty);
    const qtyValid = qtyDetail.state === 'valid';
    const parsedQty = qtyValid ? qtyDetail.value : 0;
    const useMaterial = parseMaterialFlag(colMat, defaultUseMaterial);

    let isDuplicate = false;
    let duplicateSource = '';

    // Check zero quantity before duplicate tracking so ignored qty 0 rows never cause false duplicates.
    if (!isZeroQty) {
      const dupExisting = Boolean(normKey && existingKeySet.has(normKey));
      const dupInPaste = Boolean(normKey && seenPasteKeys.has(normKey));
      isDuplicate = dupExisting || dupInPaste;
      duplicateSource = dupExisting ? 'existing' : dupInPaste ? 'paste' : '';
      if (!isDuplicate && normKey) {
        seenPasteKeys.add(normKey);
      }
    }

    const calc = calculateBoqRow(
      { designator, qty: qtyValid ? parsedQty : 0, useMaterial },
      khsIndex,
      paket
    );

    if (isZeroQty) {
      zeroQtyCount += 1;
    } else if (isDuplicate) {
      duplicateCount += 1;
    } else {
      applicableCount += 1;
      if (qtyValid) {
        validCount += 1;
      } else {
        invalidQtyCount += 1;
      }
      if (matched) {
        matchedCount += 1;
      } else {
        unmatchedCount += 1;
      }
      estimatedTotal += calc.total;
    }

    rows.push({
      lineNo,
      designator,
      normKey,
      qty: qtyValid ? parsedQty : 0,
      rawQty: String(colQty ?? '').trim(),
      qtyValid,
      isZeroQty,
      useMaterial,
      matched,
      isDuplicate,
      duplicateSource,
      uraian: calc.uraian,
      effectiveMaterial: calc.effectiveMaterial,
      effectiveJasa: calc.effectiveJasa,
      total: calc.total
    });
  }

  return {
    rows,
    skippedHeader,
    stats: {
      total: rows.length,
      applicableCount,
      validCount,
      matchedCount,
      unmatchedCount,
      invalidQtyCount,
      zeroQtyCount,
      duplicateCount,
      estimatedTotal
    }
  };
}

export function renderBoqPastePanelHtml(lokUid) {
  const safeId = escapeHtml(lokUid);
  return `
    <div class="boq-paste-panel" data-boq-paste-panel="${safeId}" hidden>
      <div class="boq-paste-head">
        <div>
          <span class="form-label">Tempel Salinan Excel (Designator &amp; Kuantitas Terpisah)</span>
          <p class="form-hint">Tempel daftar kolom Designator di kiri dan kolom Kuantitas di kanan sesuai urutan baris Excel. Designator dengan kuantitas 0 otomatis diabaikan.</p>
        </div>
        <button type="button" class="btn-compact" data-paste-close="${safeId}" aria-label="Tutup panel paste Excel">
          ${iconSpan('close')}Tutup
        </button>
      </div>

      <div class="boq-paste-split-grid">
        <div class="boq-paste-split-col">
          <label class="form-label" for="boq-paste-des-${safeId}">Designator (1 kolom ke bawah)</label>
          <textarea
            id="boq-paste-des-${safeId}"
            name="boqPasteDes-${safeId}"
            class="form-input boq-paste-textarea tabular-nums"
            rows="4"
            spellcheck="false"
            placeholder="AC-OF-SM-12D&#10;BC-TR-0.4&#10;ODC-C-144"
            data-paste-des-textarea="${safeId}"
          ></textarea>
        </div>

        <div class="boq-paste-split-col">
          <label class="form-label" for="boq-paste-qty-${safeId}">Kuantitas (1 kolom ke bawah)</label>
          <textarea
            id="boq-paste-qty-${safeId}"
            name="boqPasteQty-${safeId}"
            class="form-input boq-paste-textarea tabular-nums"
            rows="4"
            spellcheck="false"
            placeholder="500&#10;15,5&#10;0"
            data-paste-qty-textarea="${safeId}"
          ></textarea>
        </div>
      </div>

      <div class="boq-paste-options">
        <fieldset class="boq-paste-mode-fieldset">
          <legend class="sr-only">Mode penerapan data BOQ dari Excel</legend>
          <label class="boq-paste-radio">
            <input type="radio" name="boq-paste-mode-${safeId}" value="append" checked />
            <span>Tambahkan ke BoQ</span>
          </label>
          <label class="boq-paste-radio">
            <input type="radio" name="boq-paste-mode-${safeId}" value="replace" />
            <span>Ganti BoQ LOP ini</span>
          </label>
        </fieldset>

        <label class="boq-mat-check boq-paste-defmat" for="boq-paste-defmat-${safeId}">
          <input type="checkbox" class="checkbox-native" id="boq-paste-defmat-${safeId}" data-paste-defmat="${safeId}" />
          <span>Centang Material otomatis</span>
        </label>
      </div>

      <div class="boq-paste-preview" data-paste-preview="${safeId}" role="status" aria-live="polite"></div>

      <div class="boq-paste-actions">
        <button type="button" class="btn btn-secondary" data-paste-clear="${safeId}">Bersihkan</button>
        <button type="button" class="btn btn-primary" data-paste-apply="${safeId}" disabled>Terapkan ke BoQ</button>
      </div>
    </div>
  `;
}

function renderPreviewHtml(parsed) {
  if (!parsed.rows.length) {
    return `<p class="form-hint">Belum ada baris terdeteksi. Tempel daftar Designator dan Kuantitas untuk melihat pratinjau.</p>`;
  }
  const { stats, skippedHeader } = parsed;
  const chips = [
    `<span class="badge badge-neutral tabular-nums">${stats.total} baris</span>`,
    `<span class="badge badge-ok tabular-nums">${stats.matchedCount} cocok KHS</span>`
  ];
  if (stats.zeroQtyCount > 0) {
    chips.push(`<span class="badge badge-neutral tabular-nums">${stats.zeroQtyCount} qty 0 diabaikan</span>`);
  }
  if (stats.duplicateCount > 0) {
    chips.push(`<span class="badge badge-alert tabular-nums">${stats.duplicateCount} duplikat dibatasi</span>`);
  }
  if (stats.unmatchedCount > 0) {
    chips.push(`<span class="badge badge-warn tabular-nums">${stats.unmatchedCount} tidak ada di KHS</span>`);
  }
  if (stats.invalidQtyCount > 0) {
    chips.push(`<span class="badge badge-alert tabular-nums">${stats.invalidQtyCount} qty tidak valid</span>`);
  }
  chips.push(`<span class="badge badge-done tabular-nums">Estimasi Rp ${formatNumber(stats.estimatedTotal)}</span>`);
  if (skippedHeader) {
    chips.push(`<span class="badge badge-neutral">Header dilewati</span>`);
  }

  const previewRows = parsed.rows
    .map((r, idx) => {
      const statusBadge = r.isZeroQty
        ? '<span class="badge badge-neutral">Qty 0 (Diabaikan)</span>'
        : r.isDuplicate
          ? `<span class="badge badge-alert">${r.duplicateSource === 'existing' ? 'Sudah ada di LOP' : 'Duplikat'}</span>`
          : !r.qtyValid
            ? '<span class="badge badge-alert">Qty invalid</span>'
            : r.matched
              ? '<span class="badge badge-ok">Cocok</span>'
              : '<span class="badge badge-warn">Cek KHS</span>';
      const rowCls = r.isZeroQty
        ? 'boq-paste-row-muted'
        : r.isDuplicate || !r.qtyValid
          ? 'boq-paste-row-err'
          : !r.matched
            ? 'boq-paste-row-warn'
            : '';
      return `
        <tr class="${rowCls}">
          <td class="tabular-nums">${idx + 1}</td>
          <td class="tabular-nums">${escapeHtml(r.designator)}</td>
          <td class="align-right tabular-nums">${r.isZeroQty ? escapeHtml(r.rawQty || '0') : r.qtyValid ? escapeHtml(String(r.qty).replace('.', ',')) : escapeHtml(r.rawQty || '-')}</td>
          <td>${r.useMaterial ? 'Ya' : 'Tidak'}</td>
          <td class="align-right tabular-nums">${!r.isZeroQty && !r.isDuplicate && r.total > 0 ? formatNumber(r.total) : '-'}</td>
          <td>${statusBadge}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="boq-paste-chips">${chips.join('')}</div>
    <div class="boq-paste-table-wrap">
      <table class="pen-table boq-paste-table">
        <thead>
          <tr>
            <th scope="col" style="width:40px;">No</th>
            <th scope="col">Designator</th>
            <th scope="col" class="align-right">Qty</th>
            <th scope="col">Material</th>
            <th scope="col" class="align-right">Subtotal</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>${previewRows}</tbody>
      </table>
    </div>
  `;
}

export function bindBoqPastePanel({ cardEl, lok, getPricingContext, onApplyRows, onToast }) {
  if (!cardEl || !lok) return;
  const toggleBtn = cardEl.querySelector(`[data-toggle-paste="${CSS.escape(lok.uid)}"]`);
  const panelEl = cardEl.querySelector(`[data-boq-paste-panel="${CSS.escape(lok.uid)}"]`);
  if (!toggleBtn || !panelEl) return;

  const desTextarea = panelEl.querySelector('[data-paste-des-textarea]');
  const qtyTextarea = panelEl.querySelector('[data-paste-qty-textarea]');
  const defMatCheck = panelEl.querySelector('[data-paste-defmat]');
  const previewEl = panelEl.querySelector('[data-paste-preview]');
  const applyBtn = panelEl.querySelector('[data-paste-apply]');
  const clearBtn = panelEl.querySelector('[data-paste-clear]');
  const closeBtn = panelEl.querySelector('[data-paste-close]');
  const modeRadios = panelEl.querySelectorAll(`input[name="boq-paste-mode-${CSS.escape(lok.uid)}"]`);

  const getMode = () => {
    const checked = panelEl.querySelector(`input[name="boq-paste-mode-${CSS.escape(lok.uid)}"]:checked`);
    return checked?.value === 'replace' ? 'replace' : 'append';
  };

  let latestParsed = {
    rows: [],
    stats: { total: 0, applicableCount: 0, zeroQtyCount: 0, duplicateCount: 0 }
  };

  const buildCombinedText = () => {
    const rawDes = String(desTextarea?.value || '');
    const rawQty = String(qtyTextarea?.value || '');
    // If user pasted multi-column rows directly into the Designator box while Qty is empty, parse it directly.
    if (rawDes.includes('\t') && !rawQty.trim()) {
      return rawDes;
    }
    // Trim only trailing blank lines so middle blank cells preserve row alignment between columns.
    const desLines = trimTrailingBlankLines(rawDes.split(/\r?\n/).map((l) => l.trim()));
    const qtyLines = trimTrailingBlankLines(rawQty.split(/\r?\n/).map((l) => l.trim()));

    if (desLines.length && HEADER_COL0_RE.test(desLines[0])) {
      desLines.shift();
      if (qtyLines.length && HEADER_COL1_RE.test(qtyLines[0])) {
        qtyLines.shift();
      }
    } else if (qtyLines.length && HEADER_COL1_RE.test(qtyLines[0])) {
      qtyLines.shift();
    }

    const pairs = [];
    for (let idx = 0; idx < desLines.length; idx += 1) {
      const des = desLines[idx];
      if (!des) continue;
      pairs.push(`${des}\t${qtyLines[idx] ?? ''}`);
    }
    return pairs.join('\n');
  };

  const updatePreview = () => {
    const ctx = getPricingContext();
    const existingDesignators =
      getMode() === 'append'
        ? (lok.boq || []).map((r) => r.designator).filter(Boolean)
        : null;
    latestParsed = parseBoqPasteText(buildCombinedText(), ctx.khsIndex, ctx.paket, {
      defaultUseMaterial: Boolean(defMatCheck?.checked),
      existingDesignators
    });
    if (previewEl) {
      previewEl.innerHTML = renderPreviewHtml(latestParsed);
    }
    if (applyBtn) {
      const allowedCount = latestParsed.rows.filter((r) => !r.isDuplicate && !r.isZeroQty).length;
      applyBtn.disabled = allowedCount === 0;
    }
  };

  const openPanel = () => {
    panelEl.hidden = false;
    toggleBtn.setAttribute('aria-expanded', 'true');
    updatePreview();
    desTextarea?.focus();
  };

  const closePanel = (returnFocus = true) => {
    panelEl.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggleBtn.focus();
  };

  toggleBtn.addEventListener('click', () => {
    if (panelEl.hidden) {
      openPanel();
    } else {
      closePanel(true);
    }
  });

  closeBtn?.addEventListener('click', () => closePanel(true));

  panelEl.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
    }
  });

  desTextarea?.addEventListener('input', updatePreview);
  qtyTextarea?.addEventListener('input', updatePreview);
  defMatCheck?.addEventListener('change', updatePreview);
  modeRadios.forEach((radio) => radio.addEventListener('change', updatePreview));

  clearBtn?.addEventListener('click', () => {
    if (desTextarea) desTextarea.value = '';
    if (qtyTextarea) qtyTextarea.value = '';
    updatePreview();
    desTextarea?.focus();
  });

  applyBtn?.addEventListener('click', () => {
    const allowedRows = latestParsed.rows.filter((r) => !r.isDuplicate && !r.isZeroQty);
    if (!allowedRows.length) {
      if (latestParsed.stats.zeroQtyCount > 0 && latestParsed.stats.duplicateCount === 0) {
        onToast?.(`Seluruh designator pada ${lok.wbs} berkuantitas 0 dan diabaikan.`);
      } else {
        onToast?.(`Seluruh designator yang ditempel merupakan duplikat atau berkuantitas 0 di LOP ${lok.wbs}.`);
      }
      return;
    }
    const mode = getMode();
    const incoming = allowedRows.map((r) => ({
      designator: r.designator,
      qty: r.qty,
      useMaterial: r.useMaterial
    }));
    onApplyRows?.(incoming, mode, latestParsed.stats);
    const notes = [];
    if (latestParsed.stats.zeroQtyCount > 0) {
      notes.push(`${latestParsed.stats.zeroQtyCount} item qty 0 diabaikan`);
    }
    if (latestParsed.stats.duplicateCount > 0) {
      notes.push(`${latestParsed.stats.duplicateCount} designator duplikat dilewati`);
    }
    const suffix = notes.length ? ` (${notes.join(', ')})` : '';
    onToast?.(
      mode === 'replace'
        ? `BoQ ${lok.wbs} diganti dengan ${incoming.length} baris dari Excel.${suffix}`
        : `${incoming.length} baris dari Excel ditambahkan ke BoQ ${lok.wbs}.${suffix}`
    );
  });
}

export function handleBoqCellExcelPaste(
  event,
  { lok, rowIndex, getPricingContext, createRow, onSpillApplied, onToast }
) {
  const clip = event.clipboardData?.getData('text/plain') || '';
  if (!clip.includes('\n') && !clip.includes('\t')) {
    return false;
  }
  const ctx = getPricingContext();
  const parsed = parseBoqPasteText(clip, ctx.khsIndex, ctx.paket, {
    defaultUseMaterial: Boolean(lok.boq?.[rowIndex]?.useMaterial)
  });
  if (!parsed.rows.length) {
    return false;
  }

  event.preventDefault();
  if (!Array.isArray(lok.boq)) lok.boq = [];
  const startIdx = Math.max(0, Number(rowIndex) || 0);
  const nonZeroPaste = parsed.rows.filter((r) => !r.isZeroQty);
  const uniquePaste = nonZeroPaste.filter((r) => !r.isDuplicate);
  const overwriteEnd = startIdx + uniquePaste.length - 1;
  const existingOutsideKeys = new Set();
  lok.boq.forEach((row, idx) => {
    if (idx < startIdx || idx > overwriteEnd) {
      const k = normalizeDesignatorKey(row?.designator, ctx.khsIndex);
      if (k) existingOutsideKeys.add(k);
    }
  });

  const allowed = uniquePaste.filter((r) => !existingOutsideKeys.has(r.normKey));
  const skippedDupCount = nonZeroPaste.length - allowed.length;
  const skippedZeroCount = parsed.stats.zeroQtyCount || 0;

  if (!allowed.length) {
    if (skippedZeroCount > 0 && skippedDupCount === 0) {
      onToast?.('Semua designator yang ditempel berkuantitas 0 dan diabaikan.');
    } else {
      onToast?.('Semua designator yang ditempel sudah ada di LOP ini atau berkuantitas 0.');
    }
    return true;
  }

  allowed.forEach((entry, offset) => {
    const targetIdx = startIdx + offset;
    const existing = lok.boq[targetIdx];
    if (existing) {
      existing.designator = entry.designator;
      existing.qty = entry.qty;
      existing.useMaterial = entry.useMaterial;
    } else {
      const fresh = createRow();
      fresh.designator = entry.designator;
      fresh.qty = entry.qty;
      fresh.useMaterial = entry.useMaterial;
      lok.boq.push(fresh);
    }
  });

  onSpillApplied?.(allowed.length, parsed.stats);
  const notes = [];
  if (skippedZeroCount > 0) notes.push(`${skippedZeroCount} qty 0 diabaikan`);
  if (skippedDupCount > 0) notes.push(`${skippedDupCount} designator duplikat dibatasi`);
  const suffix = notes.length ? ` (${notes.join(', ')})` : '';
  onToast?.(`Menempel ${allowed.length} baris BOQ dari Excel ke ${lok.wbs}.${suffix}`);
  return true;
}
