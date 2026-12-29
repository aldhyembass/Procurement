import { iconSpan } from '../components/icons.js';
import { escapeHtml } from './format.js';
import { lookupPidByWbs } from './penetapanStore.js';
import { normalizeWbsKey } from './ospFoValidation.js';

const HEADER_WBS_RE = /^(?:no\.?|#|nomor|wbs|id\s*wbs|wbs\s*id|wbs\s*level\s*\d*|pid|project\s*id|nama\s*lop|lokasi|lop)$/i;
const SEQ_NUM_RE = /^\d{1,4}$/;

function splitWbsLine(line) {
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
  return [line.trim()];
}

function isHeaderRow(cols) {
  if (!cols.length) return false;
  if (cols.length >= 2 && HEADER_WBS_RE.test(cols[0]) && HEADER_WBS_RE.test(cols[1])) {
    return true;
  }
  if (cols.length === 1 && /^(?:wbs|id\s*wbs|wbs\s*id|wbs\s*level\s*\d*)$/i.test(cols[0])) {
    return true;
  }
  return false;
}

export function parseWbsPasteText(
  rawText,
  pidIndex,
  { usedWbsIndex = null, existingWbsSet = null } = {}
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
        matchedCount: 0,
        unmatchedCount: 0,
        duplicateCount: 0,
        usedConflictCount: 0,
        existingInFormCount: 0,
        allowedCount: 0
      }
    };
  }

  let startIdx = 0;
  let skippedHeader = false;
  let headerWbsIdx = -1;
  let headerPidIdx = -1;
  let headerNamaIdx = -1;

  const firstCols = splitWbsLine(lines[0]);
  if (isHeaderRow(firstCols)) {
    skippedHeader = true;
    startIdx = 1;
    firstCols.forEach((cell, idx) => {
      const upper = cell.toUpperCase();
      if (headerWbsIdx === -1 && upper.includes('WBS')) headerWbsIdx = idx;
      else if (headerPidIdx === -1 && (upper.includes('PID') || upper.includes('PROJECT'))) headerPidIdx = idx;
      else if (headerNamaIdx === -1 && (upper.includes('LOP') || upper.includes('LOKASI') || upper.includes('NAMA'))) {
        headerNamaIdx = idx;
      }
    });
  }

  const seenKeys = new Set();
  const rows = [];
  let matchedCount = 0;
  let unmatchedCount = 0;
  let duplicateCount = 0;
  let usedConflictCount = 0;
  let existingInFormCount = 0;
  let allowedCount = 0;

  for (let i = startIdx; i < lines.length; i += 1) {
    const rawCols = splitWbsLine(lines[i]);
    if (!rawCols.length) continue;

    let rawWbs = '';
    let rawPid = '';
    let rawNama = '';

    if (headerWbsIdx !== -1 && rawCols[headerWbsIdx]) {
      rawWbs = rawCols[headerWbsIdx] || '';
      rawPid = headerPidIdx !== -1 ? rawCols[headerPidIdx] || '' : '';
      rawNama = headerNamaIdx !== -1 ? rawCols[headerNamaIdx] || '' : '';
    } else if (rawCols.length === 1) {
      rawWbs = rawCols[0] || '';
    } else if (rawCols.length === 2) {
      if (SEQ_NUM_RE.test(rawCols[0]) && rawCols[1]) {
        rawWbs = rawCols[1];
      } else {
        rawWbs = rawCols[0];
        const col1Hit = lookupPidByWbs(pidIndex, rawCols[1]);
        if (col1Hit && !lookupPidByWbs(pidIndex, rawCols[0])) {
          rawWbs = rawCols[1];
        } else {
          rawNama = rawCols[1];
        }
      }
    } else {
      // 3+ columns: support [No, WBS, PID?, Nama LOP?] or [WBS, PID, Nama LOP]
      const col0Lookup = lookupPidByWbs(pidIndex, rawCols[0]);
      const col1Lookup = lookupPidByWbs(pidIndex, rawCols[1]);
      if (col1Lookup && !col0Lookup) {
        rawWbs = rawCols[1];
        rawPid = rawCols[2] || '';
        rawNama = rawCols[3] || '';
      } else if (SEQ_NUM_RE.test(rawCols[0]) && !col0Lookup) {
        rawWbs = rawCols[1] || '';
        rawPid = rawCols[2] || '';
        rawNama = rawCols[3] || '';
      } else {
        rawWbs = rawCols[0] || '';
        rawPid = rawCols[1] || '';
        rawNama = rawCols[2] || '';
      }
    }

    const cleanWbs = String(rawWbs || '').trim();
    if (!cleanWbs) continue;

    const found = lookupPidByWbs(pidIndex, cleanWbs);
    const resolvedWbs = found ? found.wbs : cleanWbs;
    const dedupKey = normalizeWbsKey(resolvedWbs);
    if (seenKeys.has(dedupKey)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(dedupKey);

    const usedConflict = usedWbsIndex?.get(dedupKey) || null;
    const existingInForm = Boolean(existingWbsSet && existingWbsSet.has(dedupKey));
    const blocked = Boolean(usedConflict || existingInForm);
    if (usedConflict) {
      usedConflictCount += 1;
    } else if (existingInForm) {
      existingInFormCount += 1;
    } else {
      allowedCount += 1;
    }

    if (found) {
      matchedCount += 1;
      rows.push({
        lineNo: i + 1,
        wbs: found.wbs,
        pid: found.pid,
        namaLop: found.nama,
        matchedPid: true,
        usedConflict,
        existingInForm,
        blocked
      });
    } else {
      unmatchedCount += 1;
      rows.push({
        lineNo: i + 1,
        wbs: cleanWbs,
        pid: String(rawPid || '').trim(),
        namaLop: String(rawNama || '').trim(),
        matchedPid: false,
        usedConflict,
        existingInForm,
        blocked
      });
    }
  }

  return {
    rows,
    skippedHeader,
    stats: {
      total: rows.length,
      matchedCount,
      unmatchedCount,
      duplicateCount,
      usedConflictCount,
      existingInFormCount,
      allowedCount
    }
  };
}

export function renderWbsPastePanelHtml(scopeId) {
  const safeId = escapeHtml(scopeId);
  return `
    <div class="boq-paste-panel wbs-paste-panel" data-wbs-paste-panel="${safeId}" hidden>
      <div class="boq-paste-head">
        <div>
          <label class="form-label" for="wbs-paste-ta-${safeId}">Tempel Salinan Excel (Daftar ID WBS)</label>
          <p class="form-hint">Salin 1 kolom WBS atau multi-kolom (No, WBS, PID, Nama LOP) dari Excel lalu tempel ke bawah. PID dan Nama LOP otomatis ditarik dari PID_SULBAGSEL.</p>
        </div>
        <button type="button" class="btn-compact" data-wbs-paste-close="${safeId}" aria-label="Tutup panel paste WBS dari Excel">
          ${iconSpan('close')}Tutup
        </button>
      </div>

      <textarea
        id="wbs-paste-ta-${safeId}"
        name="wbsPaste-${safeId}"
        class="form-input boq-paste-textarea tabular-nums"
        rows="4"
        spellcheck="false"
        placeholder="25KDI-FO-0001&#10;25KDI-FO-0002&#10;1&#9;25KDI-FO-0003"
        data-wbs-paste-textarea="${safeId}"
      ></textarea>

      <div class="boq-paste-options">
        <fieldset class="boq-paste-mode-fieldset">
          <legend class="sr-only">Mode penerapan daftar WBS dari Excel</legend>
          <label class="boq-paste-radio">
            <input type="radio" name="wbs-paste-mode-${safeId}" value="append" checked />
            <span>Tambahkan ke Lokasi</span>
          </label>
          <label class="boq-paste-radio">
            <input type="radio" name="wbs-paste-mode-${safeId}" value="replace" />
            <span>Ganti daftar Lokasi</span>
          </label>
        </fieldset>
      </div>

      <div class="boq-paste-preview" data-wbs-paste-preview="${safeId}" role="status" aria-live="polite"></div>

      <div class="boq-paste-actions">
        <button type="button" class="btn btn-secondary" data-wbs-paste-clear="${safeId}">Bersihkan</button>
        <button type="button" class="btn btn-primary" data-wbs-paste-apply="${safeId}" disabled>Terapkan ke Lokasi</button>
      </div>
    </div>
  `;
}

function renderWbsPreviewHtml(parsed) {
  if (!parsed.rows.length) {
    return `<p class="form-hint">Belum ada WBS terdeteksi. Tempel daftar ID WBS dari Excel untuk melihat pratinjau.</p>`;
  }

  const { stats, skippedHeader } = parsed;
  const chips = [
    `<span class="badge badge-neutral tabular-nums">${stats.total} WBS</span>`,
    `<span class="badge badge-ok tabular-nums">${stats.matchedCount} cocok PID</span>`
  ];
  if (stats.usedConflictCount > 0) {
    chips.push(`<span class="badge badge-alert tabular-nums">${stats.usedConflictCount} sudah terpakai (dibatasi)</span>`);
  }
  if (stats.existingInFormCount > 0) {
    chips.push(`<span class="badge badge-warn tabular-nums">${stats.existingInFormCount} sudah ada di form</span>`);
  }
  if (stats.unmatchedCount > 0) {
    chips.push(`<span class="badge badge-warn tabular-nums">${stats.unmatchedCount} belum terdaftar di PID</span>`);
  }
  if (stats.duplicateCount > 0) {
    chips.push(`<span class="badge badge-neutral tabular-nums">${stats.duplicateCount} duplikat dilewati</span>`);
  }
  if (skippedHeader) {
    chips.push(`<span class="badge badge-neutral">Header dilewati</span>`);
  }

  const previewRows = parsed.rows
    .map((r, idx) => {
      const rowCls = r.usedConflict
        ? 'boq-paste-row-err'
        : r.existingInForm || !r.matchedPid
          ? 'boq-paste-row-warn'
          : '';
      const statusBadge = r.usedConflict
        ? `<span class="badge badge-alert" title="${escapeHtml(r.usedConflict.summaryText)}">Terpakai (${escapeHtml(r.usedConflict.primaryId)})</span>`
        : r.existingInForm
          ? '<span class="badge badge-warn">Sudah di form</span>'
          : r.matchedPid
            ? '<span class="badge badge-ok">Cocok</span>'
            : '<span class="badge badge-warn">Cek PID</span>';
      return `
        <tr class="${rowCls}">
          <td class="tabular-nums">${idx + 1}</td>
          <td class="tabular-nums">${escapeHtml(r.wbs)}</td>
          <td class="tabular-nums">${escapeHtml(r.pid || '-')}</td>
          <td>${escapeHtml(r.namaLop || '-')}</td>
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
            <th scope="col">WBS</th>
            <th scope="col">PID</th>
            <th scope="col">Nama LOP</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>${previewRows}</tbody>
      </table>
    </div>
  `;
}

export function bindWbsPastePanel({
  sectionEl,
  scopeId,
  getPidIndex,
  getUsedWbsIndex,
  getExistingWbsSet,
  onApplyLokasi,
  onToast
}) {
  if (!sectionEl) return;
  const escaped = CSS.escape(scopeId);
  const toggleBtn = sectionEl.querySelector(`[data-toggle-wbs-paste="${escaped}"]`);
  const panelEl = sectionEl.querySelector(`[data-wbs-paste-panel="${escaped}"]`);
  if (!toggleBtn || !panelEl) return;

  const textarea = panelEl.querySelector('[data-wbs-paste-textarea]');
  const previewEl = panelEl.querySelector('[data-wbs-paste-preview]');
  const applyBtn = panelEl.querySelector('[data-wbs-paste-apply]');
  const clearBtn = panelEl.querySelector('[data-wbs-paste-clear]');
  const closeBtn = panelEl.querySelector('[data-wbs-paste-close]');
  const modeRadios = panelEl.querySelectorAll(`input[name="wbs-paste-mode-${escaped}"]`);

  const getMode = () => {
    const checked = panelEl.querySelector(`input[name="wbs-paste-mode-${escaped}"]:checked`);
    return checked?.value === 'replace' ? 'replace' : 'append';
  };

  let latestParsed = {
    rows: [],
    stats: { total: 0, allowedCount: 0, usedConflictCount: 0, existingInFormCount: 0 }
  };

  const updatePreview = () => {
    latestParsed = parseWbsPasteText(textarea?.value || '', getPidIndex?.(), {
      usedWbsIndex: getUsedWbsIndex?.() || null,
      existingWbsSet: getMode() === 'append' ? getExistingWbsSet?.() || null : null
    });
    if (previewEl) {
      previewEl.innerHTML = renderWbsPreviewHtml(latestParsed);
    }
    if (applyBtn) {
      applyBtn.disabled = latestParsed.stats.allowedCount === 0;
    }
  };

  const openPanel = () => {
    panelEl.hidden = false;
    toggleBtn.setAttribute('aria-expanded', 'true');
    updatePreview();
    textarea?.focus();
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

  textarea?.addEventListener('input', updatePreview);
  modeRadios.forEach((radio) => radio.addEventListener('change', updatePreview));

  clearBtn?.addEventListener('click', () => {
    if (textarea) textarea.value = '';
    updatePreview();
    textarea?.focus();
  });

  applyBtn?.addEventListener('click', () => {
    const allowedRows = latestParsed.rows.filter((r) => !r.blocked);
    if (!allowedRows.length) {
      onToast?.(
        latestParsed.stats.usedConflictCount > 0
          ? 'Seluruh WBS yang ditempel sudah pernah dibuat di dokumen OSP-FO lain.'
          : 'Tidak ada WBS baru yang dapat ditambahkan ke daftar Lokasi.'
      );
      return;
    }
    const mode = getMode();
    const appliedCount = onApplyLokasi?.(allowedRows, mode, latestParsed.stats);
    const conflictNote =
      latestParsed.stats.usedConflictCount > 0
        ? ` (${latestParsed.stats.usedConflictCount} WBS dibatasi karena sudah terpakai di dokumen lain)`
        : '';
    onToast?.(
      mode === 'replace'
        ? `Daftar Lokasi diganti dengan ${appliedCount ?? allowedRows.length} WBS dari Excel.${conflictNote}`
        : `${appliedCount ?? allowedRows.length} WBS dari Excel ditambahkan ke Lokasi.${conflictNote}`
    );
  });
}

export function handleWbsCellExcelPaste(
  event,
  { lokasiList, rowIndex, pidIndex, usedWbsIndex, createLokasi, onSpillApplied, onToast }
) {
  const clip = event.clipboardData?.getData('text/plain') || '';
  if (!clip.includes('\n') && !clip.includes('\t')) {
    return false;
  }
  const parsed = parseWbsPasteText(clip, pidIndex, { usedWbsIndex });
  if (!parsed.rows.length) {
    return false;
  }

  event.preventDefault();
  const startIdx = Math.max(0, Number(rowIndex) || 0);
  const existingKeys = new Set();
  lokasiList.forEach((lok, idx) => {
    const key = normalizeWbsKey(lok.wbs);
    if (key && idx !== startIdx) {
      existingKeys.add(key);
    }
  });

  let applied = 0;
  let blockedUsed = 0;
  let writeIdx = startIdx;
  for (const entry of parsed.rows) {
    if (entry.usedConflict) {
      blockedUsed += 1;
      continue;
    }
    const key = normalizeWbsKey(entry.wbs);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);

    if (lokasiList[writeIdx]) {
      const target = lokasiList[writeIdx];
      const changed = normalizeWbsKey(target.wbs) !== key;
      target.wbs = entry.wbs;
      target.pid = entry.pid;
      target.namaLop = entry.namaLop;
      if (changed && !Array.isArray(target.boq)) {
        target.boq = [];
      }
    } else {
      const fresh = createLokasi();
      fresh.wbs = entry.wbs;
      fresh.pid = entry.pid;
      fresh.namaLop = entry.namaLop;
      lokasiList.push(fresh);
    }
    writeIdx += 1;
    applied += 1;
  }

  if (applied === 0 && blockedUsed > 0) {
    onToast?.('WBS dibatasi karena sudah pernah dibuat di dokumen OSP-FO lain.');
    return true;
  }
  onSpillApplied?.(applied, parsed.stats);
  const conflictNote =
    blockedUsed > 0 ? ` (${blockedUsed} WBS dibatasi karena sudah terpakai di dokumen lain)` : '';
  onToast?.(`Menempel ${applied} WBS dari Excel ke daftar Lokasi.${conflictNote}`);
  return true;
}
