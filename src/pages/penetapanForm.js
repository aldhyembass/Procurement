import { iconSpan } from '../components/icons.js';
import { openConfirmDeleteModal, openUploadedPdfBlobModal } from '../components/modal.js';
import {
  bindBoqPastePanel,
  handleBoqCellExcelPaste,
  renderBoqPastePanelHtml
} from '../utils/boqPaste.js';
import {
  bindWbsPastePanel,
  handleWbsCellExcelPaste,
  renderWbsPastePanelHtml
} from '../utils/wbsPaste.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { normalizePelimpahanId } from '../utils/ospFoIds.js';
import {
  formatArinaDisplay,
  getPelimpahanDocObjectUrl
} from '../utils/pelimpahanStore.js';
import {
  BRANCH_OPTIONS,
  SKEMA_OPTIONS,
  addDaysIso,
  buildKhsDesignatorIndex,
  calculateBoqRow,
  calculatePenetapanTotals,
  findKhsSheet,
  formatDateSlash,
  getPaketForBranch,
  lookupPidByWbs,
  nextPenetapanId,
  normalizeSkema,
  resolveRecordPaket,
  searchKhsDesignators,
  searchPidEntries
} from '../utils/penetapanStore.js';
import {
  buildUsedWbsIndex,
  findDuplicateDesignatorsInAllLops,
  findDuplicateDesignatorsInLop,
  findExistingDesignatorRowInLop,
  findWbsConflictsInLokasi,
  formatLopDisplayName,
  normalizeDesignatorKey,
  normalizeWbsKey
} from '../utils/ospFoValidation.js';
import { buildPenetapanDraftPrSap } from '../utils/sapPrEngine.js';
import { bindSapPrGrid, renderSapPrTableHtml } from '../utils/sapPrGrid.js';

let suggestEl = null;
let suggestCleanup = null;
let activePlmPreviewUrl = null;
let plmRenderGen = 0;
let activeSapPrGrid = null;

function revokePlmPreviewUrl() {
  if (activePlmPreviewUrl) {
    URL.revokeObjectURL(activePlmPreviewUrl);
    activePlmPreviewUrl = null;
  }
}

export function destroyPenetapanSuggestPopover() {
  if (typeof suggestCleanup === 'function') {
    suggestCleanup();
    suggestCleanup = null;
  }
  if (suggestEl) {
    suggestEl.hidden = true;
    suggestEl.innerHTML = '';
  }
}

export function destroyPenetapanFormResources() {
  plmRenderGen += 1;
  activeSapPrGrid?.destroy();
  activeSapPrGrid = null;
  destroyPenetapanSuggestPopover();
  revokePlmPreviewUrl();
}

function getSuggestPopover() {
  if (suggestEl && document.body.contains(suggestEl)) return suggestEl;
  suggestEl = document.createElement('div');
  suggestEl.id = 'pen-suggest-popover';
  suggestEl.className = 'suggest-popover';
  suggestEl.setAttribute('role', 'listbox');
  suggestEl.hidden = true;
  document.body.appendChild(suggestEl);
  return suggestEl;
}

function showSuggestPopover(anchorInput, items, renderItem, onPick) {
  const pop = getSuggestPopover();
  if (!anchorInput || !document.body.contains(anchorInput)) {
    pop.hidden = true;
    return;
  }

  const position = () => {
    const rect = anchorInput.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 320), window.innerWidth - 20);
    let left = rect.left;
    if (left + width > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - width - 10);
    }
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const placeAbove = spaceBelow < 210 && rect.top > spaceBelow;
    pop.style.width = `${width}px`;
    pop.style.left = `${left}px`;
    if (placeAbove) {
      pop.style.top = 'auto';
      pop.style.bottom = `${window.innerHeight - rect.top + 6}px`;
      pop.style.maxHeight = `${Math.max(140, Math.min(280, rect.top - 16))}px`;
    } else {
      pop.style.bottom = 'auto';
      pop.style.top = `${rect.bottom + 6}px`;
      pop.style.maxHeight = `${Math.max(140, Math.min(280, spaceBelow))}px`;
    }
  };

  if (!items.length) {
    pop.innerHTML = `<div class="suggest-empty">Tidak ditemukan data yang cocok.</div>`;
  } else {
    pop.innerHTML = items
      .map(
        (entry, idx) => `
          <button type="button" role="option" class="suggest-item" data-suggest-idx="${idx}">
            ${renderItem(entry)}
          </button>
        `
      )
      .join('');
    pop.querySelectorAll('[data-suggest-idx]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const picked = items[Number(btn.dataset.suggestIdx)];
        if (picked) {
          onPick(picked);
          destroyPenetapanSuggestPopover();
        }
      });
    });
  }

  position();
  pop.hidden = false;

  if (typeof suggestCleanup === 'function') suggestCleanup();
  const onDocDown = (e) => {
    if (!pop.contains(e.target) && e.target !== anchorInput) {
      destroyPenetapanSuggestPopover();
    }
  };
  const onReposition = () => position();
  const onKey = (e) => {
    if (e.key === 'Escape') {
      destroyPenetapanSuggestPopover();
    }
  };
  document.addEventListener('pointerdown', onDocDown);
  window.addEventListener('scroll', onReposition, true);
  window.addEventListener('resize', onReposition);
  anchorInput.addEventListener('keydown', onKey);
  suggestCleanup = () => {
    document.removeEventListener('pointerdown', onDocDown);
    window.removeEventListener('scroll', onReposition, true);
    window.removeEventListener('resize', onReposition);
    anchorInput.removeEventListener('keydown', onKey);
  };
}

function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyLokasi() {
  return {
    uid: uid('lok'),
    wbs: '',
    pid: '',
    namaLop: '',
    siteId: '',
    boq: [createEmptyBoqRow()]
  };
}

function createEmptyBoqRow() {
  return {
    uid: uid('boq'),
    designator: '',
    qty: 0,
    useMaterial: false
  };
}

function cloneRecordToDraft(record, defaultKhsId) {
  if (!record) {
    return {
      id: null,
      pelimpahanId: '',
      idArina: '',
      isNonArina: false,
      mitra: '',
      khsId: defaultKhsId || 'KHS MEI26',
      branch: 'Kendari',
      paket: '',
      skema: SKEMA_OPTIONS[0],
      namaPekerjaan: '',
      nomorSurat: '',
      idPr: '',
      nomorJustifikasi: '',
      nomorNdePelimpahan: '',
      tanggalMulai: '',
      jangkaWaktu: '',
      status: 'Draft Penetapan',
      pelimpahanSnapshot: null,
      createdAt: null,
      cancelledAt: null,
      lokasi: [createEmptyLokasi()]
    };
  }
  const clonedLokasi = Array.isArray(record.lokasi) && record.lokasi.length
    ? record.lokasi.map((lok) => ({
        uid: lok.uid || uid('lok'),
        wbs: lok.wbs || '',
        pid: lok.pid || '',
        namaLop: lok.namaLop || '',
        siteId: lok.siteId || '',
        boq: Array.isArray(lok.boq) && lok.boq.length
          ? lok.boq.map((row) => ({
              uid: row.uid || uid('boq'),
              designator: row.designator || '',
              qty: row.qty ?? 0,
              useMaterial: Boolean(row.useMaterial)
            }))
          : [createEmptyBoqRow()]
      }))
    : [createEmptyLokasi()];

  const idArina = String(record.idArina || '').trim();
  return {
    id: record.id,
    pelimpahanId: record.pelimpahanId ? normalizePelimpahanId(record.pelimpahanId) : '',
    idArina,
    isNonArina: Boolean(record.pelimpahanId && !idArina),
    mitra: record.mitra || '',
    khsId: record.khsId || defaultKhsId || 'KHS MEI26',
    branch: record.branch || 'Kendari',
    paket: record.paket || '',
    skema: normalizeSkema(record.skema),
    namaPekerjaan: record.namaPekerjaan || '',
    nomorSurat: record.nomorSurat || '',
    idPr: String(record.idPr || '').trim(),
    nomorJustifikasi: record.nomorJustifikasi || '',
    nomorNdePelimpahan: record.nomorNdePelimpahan || '',
    tanggalMulai: record.tanggalMulai || '',
    jangkaWaktu: record.jangkaWaktu || '',
    status: record.status || 'Draft Penetapan',
    pelimpahanSnapshot: record.pelimpahanSnapshot || null,
    createdAt: record.createdAt || null,
    cancelledAt: record.cancelledAt || null,
    lokasi: clonedLokasi
  };
}

function linkFieldError(field, shown) {
  const errorId = field?.dataset?.error;
  if (!errorId) return;
  const ids = (field.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
  else field.removeAttribute('aria-describedby');
}

function setFieldInvalid(field, msg) {
  if (!field) return;
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  const errEl = field.dataset.error ? document.getElementById(field.dataset.error) : null;
  if (errEl && msg) errEl.textContent = msg;
  linkFieldError(field, true);
}

function clearFieldInvalid(field) {
  if (!field) return;
  field.classList.remove('is-invalid');
  field.setAttribute('aria-invalid', 'false');
  const errEl = field.dataset.error ? document.getElementById(field.dataset.error) : null;
  if (errEl) errEl.textContent = '';
  linkFieldError(field, false);
}

function padTwo(idx) {
  return String(idx + 1).padStart(2, '0');
}

function cloneLokasiDeep(lokasi) {
  return Array.isArray(lokasi) && lokasi.length
    ? lokasi.map((lok) => ({
        uid: lok.uid || uid('lok'),
        wbs: lok.wbs || '',
        pid: lok.pid || '',
        namaLop: lok.namaLop || '',
        siteId: lok.siteId || '',
        boq: Array.isArray(lok.boq) && lok.boq.length
          ? lok.boq.map((row) => ({
              uid: row.uid || uid('boq'),
              designator: row.designator || '',
              qty: row.qty ?? 0,
              useMaterial: Boolean(row.useMaterial)
            }))
          : [createEmptyBoqRow()]
      }))
    : [createEmptyLokasi()];
}

export function renderPenetapanFormPage(container, state, callbacks) {
  destroyPenetapanFormResources();
  const thisGen = plmRenderGen;

  const editor = state.penetapanEditor || { mode: 'create', editingId: null, pelimpahanId: null };
  const existing =
    editor.editingId !== null && editor.editingId !== undefined
      ? (state.penetapanList || []).find((p) => String(p.id) === String(editor.editingId)) || null
      : null;

  const linkedPlmId =
    editor.pelimpahanId || existing?.pelimpahanId
      ? normalizePelimpahanId(editor.pelimpahanId || existing?.pelimpahanId)
      : '';
  const livePlm = linkedPlmId
    ? (state.pelimpahanList || []).find((p) => normalizePelimpahanId(p.id) === linkedPlmId) || null
    : null;
  const sourcePelimpahan = livePlm || existing?.pelimpahanSnapshot || null;
  const isFromPelimpahan = Boolean(linkedPlmId && sourcePelimpahan);

  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isLockedByPelimpahan = isFromPelimpahan || isReadOnly;
  const isEditMode = Boolean(existing) && !isReadOnly;
  const defaultKhsId = state.khsData?.sheets?.[0]?.id || 'KHS MEI26';
  const draft = cloneRecordToDraft(existing, defaultKhsId);

  if (isFromPelimpahan) {
    const arinaClean = String(sourcePelimpahan.idArina || '').trim();
    draft.pelimpahanId = linkedPlmId;
    draft.idArina = arinaClean;
    draft.isNonArina = !arinaClean;
    draft.khsId = sourcePelimpahan.khsId || draft.khsId;
    draft.branch = sourcePelimpahan.branch || draft.branch;
    draft.paket = sourcePelimpahan.paket || draft.paket;
    draft.namaPekerjaan = sourcePelimpahan.namaPekerjaan || '';
    draft.skema = normalizeSkema(sourcePelimpahan.skema);
    draft.jangkaWaktu = sourcePelimpahan.jangkaWaktu || '';
    draft.nomorJustifikasi = sourcePelimpahan.nomorJustifikasi || '';
    draft.nomorNdePelimpahan = sourcePelimpahan.nomorNdePelimpahan || '';
    draft.lokasi = cloneLokasiDeep(sourcePelimpahan.lokasi);
  }

  const mitraItems = state.mitraData?.items || [];
  const khsSheets = state.khsData?.sheets || [];
  const pidIndex = state.pidData;

  const getActivePricingContext = () => {
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    const paket = isFromPelimpahan
      ? resolveRecordPaket(draft, sheet)
      : draft.paket
        ? resolveRecordPaket(draft, sheet)
        : getPaketForBranch(draft.branch, sheet?.pakets || []);
    const khsIndex = buildKhsDesignatorIndex(sheet);
    return { sheet, paket, khsIndex };
  };

  const mitraNames = [...new Set([
    ...mitraItems.map((m) => m.nama).filter(Boolean),
    ...(draft.mitra ? [draft.mitra] : [])
  ])].sort((a, b) => a.localeCompare(b, 'id'));

  const mitraOptionsHtml = mitraNames
    .map((name) => `<option value="${escapeHtml(name)}" ${draft.mitra === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)
    .join('');

  const khsOptionsHtml = khsSheets
    .map((s) => `<option value="${escapeHtml(s.id)}" ${draft.khsId === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>`)
    .join('');

  const branchOptionsHtml = BRANCH_OPTIONS.map(
    (b) =>
      `<option value="${escapeHtml(b.name)}" ${draft.branch === b.name ? 'selected' : ''}>${escapeHtml(
        isFromPelimpahan ? b.name : `${b.name} (${b.paket})`
      )}</option>`
  ).join('');

  const skemaOptionsHtml = SKEMA_OPTIONS.map(
    (sk) => `<option value="${escapeHtml(sk)}" ${draft.skema === sk ? 'selected' : ''}>${escapeHtml(sk)}</option>`
  ).join('');

  const initialCtx = getActivePricingContext();
  const initialEndIso = addDaysIso(draft.tanggalMulai, draft.jangkaWaktu);

  const sourcePlmBannerHtml = isFromPelimpahan
    ? `
      <section class="card pen-section-card plm-source-card" aria-labelledby="plm-source-heading">
        <div class="pen-section-header">
          <div>
            <div class="plm-source-title-row">
              <h2 class="pen-section-title" id="plm-source-heading">Sumber Pelimpahan Mitra</h2>
              <span class="badge ${
                (livePlm?.status || sourcePelimpahan.status) === 'Cancel'
                  ? 'badge-alert'
                  : (livePlm?.status || sourcePelimpahan.status) === 'Done'
                    ? 'badge-done'
                    : 'badge-warn'
              }">${escapeHtml(livePlm?.status || sourcePelimpahan.status || 'Done')}</span>
            </div>
            <p class="form-hint">Data Nama Pekerjaan, Skema, KHS, Paket KHS, Branch, Jangka Waktu, Lokasi, dan BoQ diambil dari <strong>${escapeHtml(linkedPlmId)}</strong> dan dikunci di halaman ini. Lengkapi Mitra, Nomor Surat Penetapan, dan Tanggal Surat Penetapan.</p>
          </div>
          ${
            !isReadOnly && livePlm && livePlm.status !== 'Cancel'
              ? `<button type="button" class="btn btn-secondary" id="pen-edit-source-plm-btn">${iconSpan('edit')}Edit di Pelimpahan Mitra</button>`
              : ''
          }
        </div>
        ${
          livePlm?.status === 'Cancel'
            ? `
              <div class="pen-cancel-banner" role="status">
                ${iconSpan('alertTriangle')}
                <div>
                  <strong>Pelimpahan Mitra sumber berstatus Cancel.</strong>
                  <div>Pengajuan ${escapeHtml(linkedPlmId)} telah dibatalkan. Data ini tetap ditampilkan sebagai arsip dan dikunci.</div>
                </div>
              </div>
            `
            : ''
        }
        <div class="plm-source-grid">
          <div class="plm-source-item">
            <span class="plm-source-label">ID Pelimpahan</span>
            <span class="plm-source-value tabular-nums">${escapeHtml(linkedPlmId)}</span>
          </div>
          <div class="plm-source-item">
            <span class="plm-source-label">ID ARINA</span>
            <span class="plm-source-value">
              ${
                draft.idArina
                  ? `<span class="tabular-nums">${escapeHtml(draft.idArina)}</span>`
                  : `<span class="badge badge-neutral">NON ARINA</span>`
              }
            </span>
          </div>
          <div class="plm-source-item">
            <span class="plm-source-label">Paket KHS</span>
            <span class="plm-source-value tabular-nums">${escapeHtml(initialCtx.paket)}</span>
          </div>
          <div class="plm-source-item">
            <span class="plm-source-label">No. Justifikasi</span>
            <div class="plm-source-doc-row">
              <span class="plm-source-value tabular-nums">${escapeHtml(draft.nomorJustifikasi || '-')}</span>
              <button type="button" class="btn-compact" data-preview-plm-doc="justifikasi">${iconSpan('eye')}Preview PDF</button>
            </div>
          </div>
          <div class="plm-source-item">
            <span class="plm-source-label">No. NDE Pelimpahan</span>
            <div class="plm-source-doc-row">
              <span class="plm-source-value tabular-nums">${escapeHtml(draft.nomorNdePelimpahan || '-')}</span>
              <button type="button" class="btn-compact" data-preview-plm-doc="nde">${iconSpan('eye')}Preview PDF</button>
            </div>
          </div>
        </div>
      </section>
    `
    : '';

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>Penetapan berstatus Cancel (riwayat).</strong>
                <div>Surat penetapan ${escapeHtml(existing.id)} telah dibatalkan${
                  existing.cancelledAt
                    ? ` pada ${escapeHtml(new Date(existing.cancelledAt).toLocaleString('id-ID'))}`
                    : ''
                } dan disimpan sebagai arsip history.</div>
              </div>
            </div>
          `
          : isViewMode && existing
            ? `
              <div class="pen-view-banner" role="status">
                ${iconSpan('eye')}
                <div>
                  <strong>Mode View (Hanya Lihat).</strong>
                  <div>Seluruh data penetapan ${escapeHtml(existing.id)} (${escapeHtml(existing.status)}) dikunci dan tidak dapat diedit pada tampilan ini.</div>
                </div>
              </div>
            `
            : ''
      }

      ${sourcePlmBannerHtml}

      <form id="pen-header-form" class="card pen-section-card" novalidate aria-label="Informasi Surat Penetapan">
        <div class="pen-form-row1">
          <div class="form-field">
            <label class="form-label" for="pen-mitra">Mitra <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="pen-mitra"
              name="mitra"
              class="form-select"
              required
              aria-invalid="false"
              data-error="pen-mitra-err"
              ${isReadOnly ? 'disabled' : ''}
            >
              <option value="">Pilih Mitra</option>
              ${mitraOptionsHtml}
            </select>
            <span id="pen-mitra-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-khs">Kontrak Harga Satuan <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="pen-khs"
              name="khsId"
              class="form-select"
              required
              aria-invalid="false"
              data-error="pen-khs-err"
              ${isLockedByPelimpahan ? 'disabled' : ''}
            >
              ${khsOptionsHtml}
            </select>
            <span id="pen-khs-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <div class="pen-label-row">
              <label class="form-label" for="pen-branch">Branch <span class="form-required" aria-hidden="true">*</span></label>
              <span class="pen-paket-chip" id="pen-paket-badge">${escapeHtml(initialCtx.paket)}</span>
            </div>
            <select
              id="pen-branch"
              name="branch"
              class="form-select"
              required
              aria-invalid="false"
              data-error="pen-branch-err"
              ${isLockedByPelimpahan ? 'disabled' : ''}
            >
              ${branchOptionsHtml}
            </select>
            <span id="pen-branch-err" class="field-error-msg"></span>
          </div>
        </div>

        <div class="pen-form-row2">
          <div class="form-field">
            <label class="form-label" for="pen-nama-pekerjaan">Nama Pekerjaan <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="pen-nama-pekerjaan"
              name="namaPekerjaan"
              class="form-input"
              type="text"
              value="${escapeHtml(draft.namaPekerjaan)}"
              placeholder="Contoh: PENGADAAN DAN PEMASANGAN PEKERJAAN OSP FO..."
              required
              aria-invalid="false"
              data-error="pen-nama-pekerjaan-err"
              ${isLockedByPelimpahan ? 'disabled' : ''}
            />
            <span id="pen-nama-pekerjaan-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-skema">Skema</label>
            <select id="pen-skema" name="skema" class="form-select" ${isLockedByPelimpahan ? 'disabled' : ''}>
              ${skemaOptionsHtml}
            </select>
          </div>
        </div>

        <div class="pen-form-row3">
          <div class="form-field">
            <label class="form-label" for="pen-nomor-surat">Nomor Surat Penetapan <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="pen-nomor-surat"
              name="nomorSurat"
              class="form-input tabular-nums"
              type="text"
              value="${escapeHtml(draft.nomorSurat)}"
              placeholder="Contoh: 9322/LG/TA.0207/11-2025"
              required
              aria-invalid="false"
              data-error="pen-nomor-surat-err"
              autocorrect="off"
              spellcheck="false"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="pen-nomor-surat-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-tgl-mulai">Tanggal Surat Penetapan <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="pen-tgl-mulai"
              name="tanggalMulai"
              class="form-input tabular-nums"
              type="date"
              value="${escapeHtml(draft.tanggalMulai)}"
              required
              aria-invalid="false"
              data-error="pen-tgl-mulai-err"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="pen-tgl-mulai-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-jangka-waktu">Jangka Waktu Pekerjaan (Hari) <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="pen-jangka-waktu"
              name="jangkaWaktu"
              class="form-input tabular-nums"
              type="number"
              min="1"
              step="1"
              value="${escapeHtml(draft.jangkaWaktu)}"
              placeholder="60"
              required
              aria-invalid="false"
              data-error="pen-jangka-waktu-err"
              ${isLockedByPelimpahan ? 'disabled' : ''}
            />
            <span id="pen-jangka-waktu-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-tgl-akhir">Tanggal Akhir Waktu Pekerjaan</label>
            <input
              id="pen-tgl-akhir"
              class="form-input pen-readonly-field tabular-nums"
              type="text"
              value="${escapeHtml(formatDateSlash(initialEndIso) || '-')}"
              readonly
              tabindex="-1"
            />
          </div>
        </div>
      </form>

      <section class="card pen-section-card" id="pen-lokasi-section" aria-labelledby="pen-lokasi-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="pen-lokasi-heading">Lokasi</h2>
            <p class="form-hint">${
              isFromPelimpahan
                ? 'Daftar lokasi (WBS, PID, Nama LOP) dikunci sesuai pengajuan Pelimpahan Mitra.'
                : 'Ketik WBS untuk menarik PID (kolom B) dan Nama LOP (kolom D) otomatis dari PID_SULBAGSEL.xlsx.'
            }</p>
          </div>
          ${
            isLockedByPelimpahan
              ? ''
              : `
                <div class="boq-card-actions">
                  <button
                    type="button"
                    class="btn btn-secondary boq-paste-toggle-btn"
                    data-toggle-wbs-paste="pen"
                    aria-expanded="false"
                  >
                    ${iconSpan('copy')}Paste WBS dari Excel
                  </button>
                  <button type="button" class="btn btn-soft-accent" id="pen-add-lokasi-btn">Tambah Lokasi</button>
                </div>
              `
          }
        </div>
        ${isLockedByPelimpahan ? '' : renderWbsPastePanelHtml('pen')}
        <div id="pen-wbs-conflict-warning" class="osp-inline-warning" role="alert" hidden></div>
        <div id="pen-lokasi-host"></div>
      </section>

      <div id="pen-boq-host" class="pen-form-stack"></div>

      <section class="card pen-section-card" id="pen-summary-section" aria-labelledby="pen-total-heading">
        <div id="pen-summary-host"></div>

        <div class="pen-sap-bar">
          <div class="form-field pen-id-pr-field">
            <label class="form-label" for="pen-id-pr">ID PR <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="pen-id-pr"
              name="idPr"
              class="form-input tabular-nums"
              type="text"
              value="${escapeHtml(draft.idPr)}"
              placeholder="Masukkan ID PR SAP"
              required
              aria-invalid="false"
              data-error="pen-id-pr-err"
              autocorrect="off"
              autocapitalize="characters"
              spellcheck="false"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="pen-id-pr-err" class="field-error-msg"></span>
          </div>

          <div class="pen-sap-trigger-group">
            <button
              type="button"
              class="btn btn-soft-accent pen-line-sap-btn"
              id="pen-line-sap-toggle-btn"
              aria-expanded="false"
              aria-controls="pen-line-sap-panel"
            >
              ${iconSpan('fileSpreadsheet')}
              <span>Line SAP</span>
              ${iconSpan('chevronDown', 'pen-line-sap-chevron')}
            </button>
            <span class="form-hint pen-sap-trigger-hint" id="pen-line-sap-meta"></span>
          </div>
        </div>

        <div
          id="pen-line-sap-panel"
          class="sap-pr-reveal"
          role="region"
          aria-labelledby="pen-line-sap-heading"
          hidden
        >
          <div class="sap-pr-reveal-inner">
            <div id="pen-line-sap-content" class="sap-pr-panel-body"></div>
          </div>
        </div>
      </section>

      <p id="pen-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="pen-cancel-doc-btn">${iconSpan('trash')}Cancel Penetapan</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="pen-back-btn">Back</button>
          ${
            isViewMode && existing?.status === 'Done'
              ? `<button type="button" class="btn btn-primary" id="pen-view-generate-btn">${iconSpan('filePdf')}Generate / Preview PDF</button>`
              : isReadOnly
                ? ''
                : `
                  <button type="button" class="btn btn-primary" id="pen-submit-btn">Submit</button>
                  <button type="button" class="btn btn-draft" id="pen-draft-btn">Draft</button>
                `
          }
        </div>
      </div>
    </div>
  `;

  const lokasiHost = container.querySelector('#pen-lokasi-host');
  const boqHost = container.querySelector('#pen-boq-host');
  const summaryHost = container.querySelector('#pen-summary-host');
  const idPrEl = container.querySelector('#pen-id-pr');
  const lineSapToggleBtn = container.querySelector('#pen-line-sap-toggle-btn');
  const lineSapMetaEl = container.querySelector('#pen-line-sap-meta');
  const lineSapPanelEl = container.querySelector('#pen-line-sap-panel');
  const lineSapContentEl = container.querySelector('#pen-line-sap-content');
  const formErrorEl = container.querySelector('#pen-form-error');
  const wbsWarningEl = container.querySelector('#pen-wbs-conflict-warning');
  const paketBadgeEl = container.querySelector('#pen-paket-badge');
  const tglAkhirEl = container.querySelector('#pen-tgl-akhir');

  let isLineSapOpen = false;
  let sapIcppMode = 'AUTO';

  const getUsedWbsIndex = () =>
    buildUsedWbsIndex(state, {
      excludePenetapanId: draft.id || existing?.id || '',
      excludePelimpahanId: linkedPlmId || ''
    });

  const syncLokasiWbsWarnings = () => {
    if (!lokasiHost) return;
    const conflicts = findWbsConflictsInLokasi(draft.lokasi, getUsedWbsIndex());
    lokasiHost.querySelectorAll('tr[data-lokasi-row]').forEach((tr, idx) => {
      const hasErr = conflicts.conflictRowIndices.has(idx);
      const needsSiteId = conflicts.duplicateWbsRowIndices.has(idx);
      tr.classList.toggle('boq-row-dup', hasErr);
      const wbsInput = tr.querySelector('[data-wbs-input]');
      if (wbsInput) {
        wbsInput.classList.toggle('is-invalid', hasErr);
        wbsInput.setAttribute('aria-invalid', hasErr ? 'true' : 'false');
      }
      const siteIdInput = tr.querySelector('[data-site-id-input]');
      if (siteIdInput) {
        siteIdInput.classList.toggle('is-invalid', needsSiteId && hasErr);
        siteIdInput.setAttribute('aria-invalid', needsSiteId && hasErr ? 'true' : 'false');
      }
    });
    if (!wbsWarningEl) return;
    if (!conflicts.hasConflicts) {
      wbsWarningEl.hidden = true;
      wbsWarningEl.innerHTML = '';
      return;
    }
    const items = [];
    conflicts.externalConflicts.forEach((c) => {
      items.push(
        `<li>WBS <strong>${escapeHtml(c.wbs)}</strong> sudah digunakan di ${escapeHtml(c.info.summaryText)}.</li>`
      );
    });
    conflicts.internalDuplicates.forEach((d) => {
      if (d.reason === 'missing_site_id') {
        items.push(
          `<li>WBS <strong>${escapeHtml(d.wbs)}</strong> duplikat pada baris ${escapeHtml(d.rowNumbers.join(', '))}. Isi <strong>SITE-ID</strong> yang berbeda untuk setiap baris.</li>`
        );
      } else {
        items.push(
          `<li>WBS <strong>${escapeHtml(d.wbs)}</strong> memiliki SITE-ID duplikat (<strong>${escapeHtml(d.siteId || '-')}</strong>) pada baris ${escapeHtml(d.rowNumbers.join(', '))}.</li>`
        );
      }
    });
    wbsWarningEl.innerHTML = `${iconSpan('alertTriangle')}<div><strong>WBS berulang dibatasi:</strong><ul>${items.join('')}</ul></div>`;
    wbsWarningEl.hidden = false;
  };

  const syncBoqDuplicateWarnings = (cardEl, lok) => {
    if (!cardEl || !lok) return;
    const ctx = getActivePricingContext();
    const res = findDuplicateDesignatorsInLop(lok.boq, ctx.khsIndex);
    cardEl.querySelectorAll('tr[data-boq-uid]').forEach((tr, idx) => {
      const hasErr = res.duplicateRowIndices.has(idx);
      tr.classList.toggle('boq-row-dup', hasErr);
      const desInput = tr.querySelector('[data-des-input]');
      if (desInput) {
        desInput.classList.toggle('is-invalid', hasErr);
        desInput.setAttribute('aria-invalid', hasErr ? 'true' : 'false');
      }
    });
    const warnEl = cardEl.querySelector('[data-boq-dup-warning]');
    if (!warnEl) return;
    if (!res.hasDuplicates) {
      warnEl.hidden = true;
      warnEl.innerHTML = '';
      return;
    }
    const summary = res.duplicates
      .map((d) => `${escapeHtml(d.designator)} (baris ${escapeHtml(d.rowNumbers.join(', '))})`)
      .join('; ');
    warnEl.innerHTML = `${iconSpan('alertTriangle')}<div><strong>Designator duplikat dalam 1 LOP tidak diperbolehkan:</strong> ${summary}. Hapus atau ubah baris yang duplikat.</div>`;
    warnEl.hidden = false;
  };

  const showFormError = (msg) => {
    if (!formErrorEl) return;
    if (!msg) {
      formErrorEl.hidden = true;
      formErrorEl.textContent = '';
    } else {
      formErrorEl.hidden = false;
      formErrorEl.textContent = msg;
    }
  };

  const computeDraftPrSap = () => {
    const ctx = getActivePricingContext();
    return buildPenetapanDraftPrSap({
      penetapan: {
        branch: draft.branch,
        khsId: draft.khsId,
        paket: ctx.paket,
        tanggalMulai: draft.tanggalMulai,
        jangkaWaktu: draft.jangkaWaktu,
        tanggalAkhir: addDaysIso(draft.tanggalMulai, draft.jangkaWaktu),
        lokasi: draft.lokasi
      },
      khsData: state.khsData,
      sapData: state.sapData,
      icppStatus: sapIcppMode
    });
  };

  const syncLineSapMeta = () => {
    if (!lineSapMetaEl) return;
    if (!state.sapData) {
      lineSapMetaEl.textContent = 'Data master SAP belum termuat.';
      return;
    }
    try {
      const res = computeDraftPrSap();
      if (!res.rows.length) {
        lineSapMetaEl.textContent = 'Isi WBS & BoQ untuk konversi Line PR SAP.';
      } else {
        lineSapMetaEl.textContent = `${res.rows.length} baris siap salin (Plant ${res.summary.plant} / PGR ${res.summary.pgr})`;
      }
    } catch {
      lineSapMetaEl.textContent = 'Belum dapat menghitung Line PR SAP.';
    }
  };

  const renderLineSapContent = () => {
    if (!lineSapContentEl) return;
    activeSapPrGrid?.destroy();
    activeSapPrGrid = null;

    if (!state.sapData) {
      lineSapContentEl.innerHTML = `
        <div class="sap-pr-toolbar">
          <div class="sap-pr-title-group">
            <h3 id="pen-line-sap-heading" class="sap-pr-panel-title">Draft Line PR SAP</h3>
          </div>
        </div>
        <div class="sap-pr-state-box is-error" role="alert">
          Data referensi SAP (DATA_SAP_&amp;_WH.xlsx) belum termuat. Muat ulang halaman untuk mencoba lagi.
        </div>
      `;
      return;
    }

    let res;
    try {
      res = computeDraftPrSap();
    } catch (err) {
      lineSapContentEl.innerHTML = `
        <div class="sap-pr-toolbar">
          <div class="sap-pr-title-group">
            <h3 id="pen-line-sap-heading" class="sap-pr-panel-title">Draft Line PR SAP</h3>
          </div>
        </div>
        <div class="sap-pr-state-box is-error" role="alert">
          ${escapeHtml(err instanceof Error ? err.message : 'Gagal menyusun Draft Line PR SAP.')}
        </div>
      `;
      return;
    }

    const modeButtonsHtml = [
      { id: 'AUTO', label: 'Auto WBS' },
      { id: 'ICPP', label: 'ICPP' },
      { id: 'NOK ICPP', label: 'NON ICPP' }
    ]
      .map(
        (m) => `
          <button
            type="button"
            class="sap-pr-mode-btn"
            data-sap-mode="${escapeHtml(m.id)}"
            aria-pressed="${sapIcppMode === m.id ? 'true' : 'false'}"
          >${escapeHtml(m.label)}</button>
        `
      )
      .join('');

    const hasRows = res.rows.length > 0;
    const warningsHtml = res.warnings.length
      ? `
        <div class="sap-pr-warn-box" role="status">
          ${iconSpan('alertTriangle')}
          <ul>
            ${res.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
          </ul>
        </div>
      `
      : '';

    const reconBadge = res.reconciled
      ? `<span class="badge badge-ok">Cocok BOQ</span>`
      : `<span class="badge badge-alert">Selisih ${escapeHtml(formatNumber(Math.abs(res.summary.grandTotal - res.boqTotal)))}</span>`;

    const bodyHtml = hasRows
      ? `
        <div class="sap-pr-meta-strip">
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Baris:</span><strong class="tabular-nums">${res.summary.totalRows}</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Plant / PGR:</span><strong class="tabular-nums">${escapeHtml(res.summary.plant)} / ${escapeHtml(res.summary.pgr)}</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">PORG:</span><strong class="tabular-nums">TA01</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Delivery:</span><strong class="tabular-nums">${escapeHtml(res.deliveryDate || '-')}</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Jasa (P002):</span><strong class="tabular-nums">${formatNumber(res.summary.serviceTotal)}</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Material (P001):</span><strong class="tabular-nums">${formatNumber(res.summary.materialTotal)}</strong></span>
          <span class="sap-pr-meta-item"><span class="sap-pr-meta-label">Total PR:</span><strong class="tabular-nums">${formatNumber(res.summary.grandTotal)}</strong></span>
          ${reconBadge}
        </div>
        ${warningsHtml}
        <div class="sap-pr-grid-wrap" role="region" aria-labelledby="pen-line-sap-heading" tabindex="-1">
          ${renderSapPrTableHtml(res.rows)}
        </div>
        <div class="sap-pr-grid-footer">
          <span id="pen-sap-selection-status" class="sap-pr-selection-status" aria-live="polite"></span>
          <span>Arrow: navigasi sel | Shift+Arrow / Drag: blok sel | Ctrl+C: salin ke SAP</span>
        </div>
      `
      : `
        ${warningsHtml}
        <div class="sap-pr-state-box">
          Belum ada baris Line PR SAP. Isi minimal 1 Lokasi WBS dan item BoQ dengan kuantitas lebih dari 0 untuk menghasilkan tabel siap salin ke SAP.
        </div>
      `;

    lineSapContentEl.innerHTML = `
      <div class="sap-pr-toolbar">
        <div class="sap-pr-title-group">
          <h3 id="pen-line-sap-heading" class="sap-pr-panel-title">Draft Line PR SAP</h3>
          <span class="form-hint">Format kolom D sampai S sesuai pr_sap_spec.md. Siap blok dan paste ke SAP.</span>
        </div>
        <div class="sap-pr-toolbar-actions">
          <div class="sap-pr-mode-group" role="group" aria-label="Mode klasifikasi ICPP">
            ${modeButtonsHtml}
          </div>
          <button type="button" class="btn btn-secondary sap-pr-copy-btn" id="pen-sap-copy-sel-btn" ${hasRows ? '' : 'disabled'}>
            ${iconSpan('copy')}Salin Pilihan
          </button>
          <button type="button" class="btn btn-primary sap-pr-copy-btn" id="pen-sap-copy-all-btn" ${hasRows ? '' : 'disabled'}>
            ${iconSpan('copy')}Salin Semua
          </button>
        </div>
      </div>
      ${bodyHtml}
    `;

    lineSapContentEl.querySelectorAll('[data-sap-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.sapMode;
        if (!nextMode || nextMode === sapIcppMode) return;
        sapIcppMode = nextMode;
        renderLineSapContent();
      });
    });

    if (hasRows) {
      const tableEl = lineSapContentEl.querySelector('#pen-sap-pr-table');
      const statusEl = lineSapContentEl.querySelector('#pen-sap-selection-status');
      activeSapPrGrid = bindSapPrGrid({
        tableEl,
        rows: res.rows,
        statusEl,
        onCopyFeedback: (_ok, msg) => {
          callbacks.showToast?.(msg);
        }
      });

      lineSapContentEl.querySelector('#pen-sap-copy-sel-btn')?.addEventListener('click', () => {
        activeSapPrGrid?.copySelection();
      });
      lineSapContentEl.querySelector('#pen-sap-copy-all-btn')?.addEventListener('click', () => {
        activeSapPrGrid?.copyAll();
      });
    }
  };

  idPrEl?.addEventListener('input', () => {
    draft.idPr = idPrEl.value;
    clearFieldInvalid(idPrEl);
    showFormError('');
  });

  idPrEl?.addEventListener('blur', () => {
    if (!isReadOnly && idPrEl.matches(':user-invalid')) {
      setFieldInvalid(idPrEl, 'ID PR wajib diisi.');
    }
  });

  lineSapToggleBtn?.addEventListener('click', () => {
    if (!lineSapPanelEl) return;
    if (!isLineSapOpen) {
      isLineSapOpen = true;
      renderLineSapContent();
      lineSapPanelEl.hidden = false;
      lineSapPanelEl.inert = false;
      lineSapToggleBtn.setAttribute('aria-expanded', 'true');
      void lineSapPanelEl.offsetWidth;
      lineSapPanelEl.classList.add('is-open');
    } else {
      isLineSapOpen = false;
      lineSapToggleBtn.setAttribute('aria-expanded', 'false');
      lineSapPanelEl.classList.remove('is-open');
      lineSapPanelEl.inert = true;
      const transitions = lineSapPanelEl
        .getAnimations()
        .filter((anim) => anim instanceof CSSTransition);
      Promise.allSettled(transitions.map((anim) => anim.finished)).then(() => {
        if (!isLineSapOpen) {
          lineSapPanelEl.hidden = true;
          activeSapPrGrid?.destroy();
          activeSapPrGrid = null;
        }
      });
    }
  });

  const updateDates = () => {
    const endIso = addDaysIso(draft.tanggalMulai, draft.jangkaWaktu);
    if (tglAkhirEl) tglAkhirEl.value = formatDateSlash(endIso) || '-';
    syncLineSapMeta();
    if (isLineSapOpen) renderLineSapContent();
  };

  const renderSummaryOnly = () => {
    const { paket, khsIndex } = getActivePricingContext();
    const calc = calculatePenetapanTotals(draft.lokasi, khsIndex, paket);

    const rowsHtml = calc.lops.length
      ? calc.lops
          .map(
            (lop, idx) => `
              <tr>
                <td class="tabular-nums">${padTwo(idx)}</td>
                <td class="tabular-nums">${escapeHtml(lop.wbs)}</td>
                <td class="tabular-nums">${escapeHtml(lop.pid)}</td>
                <td>${escapeHtml(formatLopDisplayName(lop.namaLop, lop.siteId))}</td>
                <td class="align-right tabular-nums">${lop.subtotal > 0 ? formatNumber(lop.subtotal) : '-'}</td>
              </tr>
            `
          )
          .join('')
      : `
        <tr>
          <td colspan="5" style="color:var(--ink-secondary);text-align:center;padding:18px;">
            Belum ada WBS (LOP) yang diisi pada bagian Lokasi.
          </td>
        </tr>
      `;

    summaryHost.innerHTML = `
      <div class="pen-section-header">
        <h2 class="pen-section-title" id="pen-total-heading">Total Pekerjaan</h2>
        <span class="panel-meta">Menggunakan ${escapeHtml(draft.khsId)} (${escapeHtml(paket)})</span>
      </div>
      <div class="table-region" role="region" aria-labelledby="pen-total-heading" tabindex="0">
        <table class="pen-table pen-summary-table">
          <thead>
            <tr>
              <th scope="col" style="width:48px;">No</th>
              <th scope="col">WBS</th>
              <th scope="col">PID</th>
              <th scope="col">Nama LOP</th>
              <th scope="col" class="align-right">Nilai</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="pen-summary-totals">
        <div class="pen-summary-line">
          <span class="pen-summary-label">Total</span>
          <span class="pen-summary-value">${calc.total > 0 ? formatNumber(calc.total) : '-'}</span>
        </div>
        <div class="pen-summary-line">
          <span class="pen-summary-label">PPn (11%)</span>
          <span class="pen-summary-value">${calc.ppn > 0 ? formatNumber(calc.ppn) : '-'}</span>
        </div>
        <div class="pen-summary-line is-grand">
          <span class="pen-summary-label">Grand Total</span>
          <span class="pen-summary-value">${calc.grandTotal > 0 ? formatNumber(calc.grandTotal) : '-'}</span>
        </div>
        <div class="pen-summary-line">
          <span class="pen-summary-label">Nilai Jaminan (Bila Total &gt;200jt)</span>
          <span class="pen-summary-value">${calc.requiresJaminan ? formatNumber(calc.nilaiJaminan) : '-'}</span>
        </div>
      </div>
    `;
    syncLineSapMeta();
    if (isLineSapOpen) renderLineSapContent();
  };

  const renderBoqCards = () => {
    const { sheet, paket, khsIndex } = getActivePricingContext();
    const activeLops = draft.lokasi.filter((lok) => String(lok.wbs || '').trim() !== '');

    if (!activeLops.length) {
      boqHost.innerHTML = `
        <section class="card pen-section-card">
          <h2 class="pen-section-title">Bill of Quantity (BoQ)</h2>
          <div class="pen-empty-boq">
            Masukkan minimal satu <strong>ID WBS</strong> pada bagian Lokasi di atas untuk mulai mengisi rincian Bill of Quantity (BoQ).
          </div>
        </section>
      `;
      renderSummaryOnly();
      return;
    }

    boqHost.innerHTML = activeLops
      .map((lok) => {
        if (!Array.isArray(lok.boq) || !lok.boq.length) {
          lok.boq = [createEmptyBoqRow()];
        }
        const computedRows = lok.boq.map((row) => calculateBoqRow(row, khsIndex, paket));
        const lopSubtotal = computedRows.reduce((sum, r) => sum + r.total, 0);

        const bodyRows = lok.boq
          .map((row, rIdx) => {
            const c = computedRows[rIdx];
            return `
              <tr data-lok-uid="${escapeHtml(lok.uid)}" data-boq-uid="${escapeHtml(row.uid)}" data-boq-idx="${rIdx}">
                <td class="tabular-nums">${padTwo(rIdx)}</td>
                <td>
                  <input
                    type="text"
                    class="pen-input-compact pen-des-input"
                    value="${escapeHtml(row.designator)}"
                    placeholder="isi.."
                    data-des-input
                    aria-label="Designator baris ${rIdx + 1} untuk WBS ${escapeHtml(lok.wbs)}"
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                    ${isLockedByPelimpahan ? 'disabled' : ''}
                  />
                </td>
                <td class="pen-boq-uraian" data-boq-uraian>${escapeHtml(c.uraian)}</td>
                <td class="align-right tabular-nums" data-boq-mat>${c.effectiveMaterial !== null ? formatNumber(c.effectiveMaterial) : '-'}</td>
                <td class="align-right tabular-nums" data-boq-jasa>${c.effectiveJasa !== null ? formatNumber(c.effectiveJasa) : '-'}</td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    class="pen-input-compact pen-qty-input"
                    value="${escapeHtml(row.qty === '' ? '' : row.qty)}"
                    data-qty-input
                    aria-label="Kuantitas baris ${rIdx + 1} untuk WBS ${escapeHtml(lok.wbs)}"
                    ${isLockedByPelimpahan ? 'disabled' : ''}
                  />
                </td>
                <td class="align-right tabular-nums" data-boq-total>${c.total > 0 ? formatNumber(c.total) : '-'}</td>
                <td>
                  <label class="boq-mat-check">
                    <input
                      type="checkbox"
                      class="checkbox-native"
                      data-mat-check
                      ${row.useMaterial ? 'checked' : ''}
                      ${isLockedByPelimpahan ? 'disabled' : ''}
                    />
                    <span>Material</span>
                  </label>
                </td>
                <td class="align-right">
                  ${
                    isLockedByPelimpahan
                      ? '-'
                      : `<button type="button" class="btn btn-soft-danger pen-row-delete-btn" data-remove-boq>Hapus</button>`
                  }
                </td>
              </tr>
            `;
          })
          .join('');

        return `
          <section class="card pen-section-card" data-boq-card="${escapeHtml(lok.uid)}" aria-label="Bill of Quantity untuk ${escapeHtml(lok.wbs)}">
            <div class="pen-section-header">
              <h2 class="pen-section-title">Bill of Quantity (BoQ)</h2>
              ${
                isLockedByPelimpahan
                  ? ''
                  : `
                    <div class="boq-card-actions">
                      <button
                        type="button"
                        class="btn btn-secondary boq-paste-toggle-btn"
                        data-toggle-paste="${escapeHtml(lok.uid)}"
                        aria-expanded="false"
                      >
                        ${iconSpan('copy')}Paste dari Excel
                      </button>
                      <button type="button" class="btn btn-soft-accent" data-add-boq="${escapeHtml(lok.uid)}">Tambah Designator</button>
                    </div>
                  `
              }
            </div>

            <div class="pen-boq-meta">
              <div class="pen-boq-meta-item">
                <span class="pen-boq-meta-label">WBS</span>
                <span class="pen-boq-meta-value tabular-nums">${escapeHtml(lok.wbs)}</span>
              </div>
              <div class="pen-boq-meta-item">
                <span class="pen-boq-meta-label">PID</span>
                <span class="pen-boq-meta-value tabular-nums">${escapeHtml(lok.pid || '-')}</span>
              </div>
              <div class="pen-boq-meta-item">
                <span class="pen-boq-meta-label">Nama LOP</span>
                <span class="pen-boq-meta-value" data-boq-meta-nama="${escapeHtml(lok.uid)}">${escapeHtml(formatLopDisplayName(lok.namaLop, lok.siteId))}</span>
              </div>
            </div>

            ${isLockedByPelimpahan ? '' : renderBoqPastePanelHtml(lok.uid)}

            <div class="osp-inline-warning" data-boq-dup-warning="${escapeHtml(lok.uid)}" role="alert" hidden></div>

            <div class="table-region" tabindex="0">
              <table class="pen-table pen-boq-table">
                <thead>
                  <tr>
                    <th scope="col" style="width:44px;">No</th>
                    <th scope="col">Designator</th>
                    <th scope="col">Uraian Pekerjaan</th>
                    <th scope="col" class="align-right">Harga Material</th>
                    <th scope="col" class="align-right">Harga Jasa</th>
                    <th scope="col" class="align-right">Kuantitas</th>
                    <th scope="col" class="align-right">Total</th>
                    <th scope="col">Material</th>
                    <th scope="col" class="align-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${bodyRows}
                  <tr class="pen-subtotal-row">
                    <td colspan="6" style="text-align:center;">Total</td>
                    <td class="align-right tabular-nums" data-lop-subtotal="${escapeHtml(lok.uid)}">${lopSubtotal > 0 ? formatNumber(lopSubtotal) : '-'}</td>
                    <td colspan="2"></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        `;
      })
      .join('');

    const updateSingleBoqRowDom = (lok, row, trEl) => {
      const ctx = getActivePricingContext();
      const c = calculateBoqRow(row, ctx.khsIndex, ctx.paket);
      trEl.querySelector('[data-boq-uraian]').textContent = c.uraian;
      trEl.querySelector('[data-boq-mat]').textContent =
        c.effectiveMaterial !== null ? formatNumber(c.effectiveMaterial) : '-';
      trEl.querySelector('[data-boq-jasa]').textContent =
        c.effectiveJasa !== null ? formatNumber(c.effectiveJasa) : '-';
      trEl.querySelector('[data-boq-total]').textContent = c.total > 0 ? formatNumber(c.total) : '-';

      const lopSubtotal = lok.boq.reduce(
        (sum, r) => sum + calculateBoqRow(r, ctx.khsIndex, ctx.paket).total,
        0
      );
      const subEl = boqHost.querySelector(`[data-lop-subtotal="${CSS.escape(lok.uid)}"]`);
      if (subEl) subEl.textContent = lopSubtotal > 0 ? formatNumber(lopSubtotal) : '-';
      const cardEl = trEl.closest('[data-boq-card]');
      if (cardEl) syncBoqDuplicateWarnings(cardEl, lok);
      renderSummaryOnly();
    };

    if (!isLockedByPelimpahan) {
      activeLops.forEach((lok) => {
        const cardEl = boqHost.querySelector(`[data-boq-card="${CSS.escape(lok.uid)}"]`);
        bindBoqPastePanel({
          cardEl,
          lok,
          getPricingContext: getActivePricingContext,
          onApplyRows: (incoming, mode) => {
            const newRows = incoming.map((entry) => ({
              uid: uid('boq'),
              designator: entry.designator,
              qty: entry.qty,
              useMaterial: Boolean(entry.useMaterial)
            }));
            const hasOnlyBlankStarter =
              lok.boq.length === 1 &&
              !String(lok.boq[0].designator || '').trim() &&
              !(Number(lok.boq[0].qty) > 0);
            if (mode === 'replace' || hasOnlyBlankStarter) {
              lok.boq = newRows;
            } else {
              lok.boq.push(...newRows);
            }
            showFormError('');
            renderBoqCards();
          },
          onToast: callbacks.showToast
        });
      });
    }

    boqHost.querySelectorAll('[data-add-boq]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lok = draft.lokasi.find((l) => l.uid === btn.dataset.addBoq);
        if (!lok) return;
        const newRow = createEmptyBoqRow();
        lok.boq.push(newRow);
        renderBoqCards();
        boqHost
          .querySelector(`tr[data-boq-uid="${CSS.escape(newRow.uid)}"] [data-des-input]`)
          ?.focus();
      });
    });

    boqHost.querySelectorAll('tr[data-boq-uid]').forEach((tr) => {
      const lok = draft.lokasi.find((l) => l.uid === tr.dataset.lokUid);
      const row = lok?.boq.find((r) => r.uid === tr.dataset.boqUid);
      const rowIdx = Number(tr.dataset.boqIdx) || 0;
      if (!lok || !row) return;

      const desInput = tr.querySelector('[data-des-input]');
      const qtyInput = tr.querySelector('[data-qty-input]');
      const matCheck = tr.querySelector('[data-mat-check]');
      const removeBtn = tr.querySelector('[data-remove-boq]');

      const openDesSuggest = () => {
        const ctx = getActivePricingContext();
        const matches = searchKhsDesignators(ctx.sheet, desInput.value, 16);
        const otherUsedKeys = new Set();
        (lok.boq || []).forEach((other, idx) => {
          if (idx === rowIdx) return;
          const k = normalizeDesignatorKey(other.designator, ctx.khsIndex);
          if (k) otherUsedKeys.add(k);
        });
        showSuggestPopover(
          desInput,
          matches,
          (entry) => {
            const p = entry.prices?.[ctx.paket] || { material: null, jasa: null };
            const matTxt = p.material !== null ? formatNumber(p.material) : '-';
            const jasaTxt = p.jasa !== null ? formatNumber(p.jasa) : '-';
            const isDup = otherUsedKeys.has(normalizeDesignatorKey(entry.designator, ctx.khsIndex));
            const dupBadge = isDup
              ? '<span class="badge badge-alert suggest-badge-inline">Sudah ada di LOP</span>'
              : '';
            return `
              <span class="suggest-item-primary"><span>${escapeHtml(entry.designator)} (${escapeHtml(entry.satuan)})</span>${dupBadge}</span>
              <span class="suggest-item-sub">${escapeHtml(entry.uraian)} | Mat: ${matTxt} | Jasa: ${jasaTxt}</span>
            `;
          },
          (picked) => {
            const dup = findExistingDesignatorRowInLop(lok.boq, picked.designator, rowIdx, ctx.khsIndex);
            if (dup) {
              desInput.value = row.designator;
              const cardEl = tr.closest('[data-boq-card]');
              if (cardEl) syncBoqDuplicateWarnings(cardEl, lok);
              callbacks.showToast?.(
                `Designator ${picked.designator} sudah ada di baris ${dup.rowNumber} pada LOP ${lok.wbs}. Duplikat designator dalam 1 LOP tidak diperbolehkan.`
              );
              return;
            }
            row.designator = picked.designator;
            desInput.value = picked.designator;
            updateSingleBoqRowDom(lok, row, tr);
          }
        );
      };

      desInput?.addEventListener('focus', openDesSuggest);
      desInput?.addEventListener('input', () => {
        row.designator = desInput.value;
        updateSingleBoqRowDom(lok, row, tr);
        openDesSuggest();
      });
      if (!isLockedByPelimpahan) {
        desInput?.addEventListener('paste', (event) => {
          handleBoqCellExcelPaste(event, {
            lok,
            rowIndex: rowIdx,
            getPricingContext: getActivePricingContext,
            createRow: createEmptyBoqRow,
            onSpillApplied: () => {
              showFormError('');
              renderBoqCards();
            },
            onToast: callbacks.showToast
          });
        });
      }

      qtyInput?.addEventListener('input', () => {
        row.qty = qtyInput.value === '' ? 0 : Number(qtyInput.value);
        updateSingleBoqRowDom(lok, row, tr);
      });

      matCheck?.addEventListener('change', () => {
        row.useMaterial = Boolean(matCheck.checked);
        updateSingleBoqRowDom(lok, row, tr);
      });

      removeBtn?.addEventListener('click', () => {
        lok.boq = lok.boq.filter((r) => r.uid !== row.uid);
        if (!lok.boq.length) lok.boq.push(createEmptyBoqRow());
        renderBoqCards();
      });
    });

    activeLops.forEach((lok) => {
      const cardEl = boqHost.querySelector(`[data-boq-card="${CSS.escape(lok.uid)}"]`);
      if (cardEl) syncBoqDuplicateWarnings(cardEl, lok);
    });

    renderSummaryOnly();
  };

  const renderLokasiTable = () => {
    const preCheck = findWbsConflictsInLokasi(draft.lokasi, getUsedWbsIndex());
    const dupWbsRows = preCheck.duplicateWbsRowIndices;

    const rowsHtml = draft.lokasi
      .map((lok, idx) => {
        const showSiteIdInput = dupWbsRows.has(idx) || Boolean(String(lok.siteId || '').trim());
        const siteIdCellHtml = showSiteIdInput
          ? `
            <input
              type="text"
              class="pen-input-compact boq-site-id-input"
              value="${escapeHtml(lok.siteId || '')}"
              placeholder="Wajib SITE-ID"
              data-site-id-input
              aria-label="SITE-ID baris ${idx + 1} untuk WBS ${escapeHtml(lok.wbs)}"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
              ${isLockedByPelimpahan ? 'disabled' : ''}
            />
          `
          : `<span class="form-hint">-</span>`;
        return `
          <tr data-lokasi-row="${escapeHtml(lok.uid)}">
            <td class="tabular-nums">${padTwo(idx)}</td>
            <td>
              <input
                type="text"
                class="pen-input-compact pen-wbs-input"
                value="${escapeHtml(lok.wbs)}"
                placeholder="isi.."
                data-wbs-input
                aria-label="ID WBS baris ${idx + 1}"
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
                ${isLockedByPelimpahan ? 'disabled' : ''}
              />
            </td>
            <td class="tabular-nums" data-lok-pid>${escapeHtml(lok.pid || '-')}</td>
            <td data-lok-nama>${escapeHtml(lok.namaLop || '-')}</td>
            <td data-lok-site-id>${siteIdCellHtml}</td>
            <td class="align-right">
              ${
                isLockedByPelimpahan
                  ? '-'
                  : `<button type="button" class="btn btn-soft-danger pen-row-delete-btn" data-remove-lokasi="${escapeHtml(lok.uid)}">Hapus</button>`
              }
            </td>
          </tr>
        `;
      })
      .join('');

    lokasiHost.innerHTML = `
      <div class="table-region" tabindex="0">
        <table class="pen-table pen-lokasi-table">
          <thead>
            <tr>
              <th scope="col" style="width:44px;">No</th>
              <th scope="col">WBS</th>
              <th scope="col">PID</th>
              <th scope="col">Nama LOP</th>
              <th scope="col">SITE-ID</th>
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    lokasiHost.querySelectorAll('tr[data-lokasi-row]').forEach((tr, rowIdx) => {
      const lok = draft.lokasi.find((l) => l.uid === tr.dataset.lokasiRow);
      if (!lok) return;
      const wbsInput = tr.querySelector('[data-wbs-input]');
      const siteIdInput = tr.querySelector('[data-site-id-input]');
      const pidCell = tr.querySelector('[data-lok-pid]');
      const namaCell = tr.querySelector('[data-lok-nama]');

      const syncLookup = (val) => {
        const prevDupCount = dupWbsRows.size;
        lok.wbs = val;
        const found = lookupPidByWbs(pidIndex, val);
        if (found) {
          lok.wbs = found.wbs;
          lok.pid = found.pid;
          lok.namaLop = found.nama;
        } else {
          lok.pid = '';
          lok.namaLop = '';
        }
        pidCell.textContent = lok.pid || '-';
        namaCell.textContent = lok.namaLop || '-';
        const nextCheck = findWbsConflictsInLokasi(draft.lokasi, getUsedWbsIndex());
        if (nextCheck.duplicateWbsRowIndices.size !== prevDupCount) {
          renderLokasiTable();
          const refocused = lokasiHost.querySelector(
            `tr[data-lokasi-row="${CSS.escape(lok.uid)}"] [data-wbs-input]`
          );
          if (refocused) {
            refocused.focus();
            const len = refocused.value.length;
            try { refocused.setSelectionRange(len, len); } catch { /* ignore */ }
          }
          renderBoqCards();
          return;
        }
        syncLokasiWbsWarnings();
        renderBoqCards();
      };

      const openWbsSuggest = () => {
        const matches = searchPidEntries(pidIndex, wbsInput.value, 16);
        const usedIndex = getUsedWbsIndex();
        const otherFormWbs = new Set();
        draft.lokasi.forEach((other, idx) => {
          if (idx === rowIdx) return;
          const k = normalizeWbsKey(other.wbs);
          if (k) otherFormWbs.add(k);
        });
        showSuggestPopover(
          wbsInput,
          matches,
          (entry) => {
            const key = normalizeWbsKey(entry.wbs);
            const used = usedIndex.get(key);
            const badgeHtml = used
              ? `<span class="badge badge-alert suggest-badge-inline" title="${escapeHtml(used.summaryText)}">Terpakai (${escapeHtml(used.primaryId)})</span>`
              : otherFormWbs.has(key)
                ? '<span class="badge badge-warn suggest-badge-inline">WBS sama (isi SITE-ID)</span>'
                : '';
            return `
              <span class="suggest-item-primary"><span>${escapeHtml(entry.wbs)} (${escapeHtml(entry.pid)})</span>${badgeHtml}</span>
              <span class="suggest-item-sub">${escapeHtml(entry.nama)}</span>
            `;
          },
          (picked) => {
            const key = normalizeWbsKey(picked.wbs);
            const used = usedIndex.get(key);
            if (used) {
              wbsInput.value = lok.wbs;
              syncLokasiWbsWarnings();
              callbacks.showToast?.(
                `WBS ${picked.wbs} tidak dapat digunakan karena sudah tercatat di ${used.summaryText}.`
              );
              return;
            }
            wbsInput.value = picked.wbs;
            lok.wbs = picked.wbs;
            lok.pid = picked.pid;
            lok.namaLop = picked.nama;
            showFormError('');
            renderLokasiTable();
            renderBoqCards();
            if (otherFormWbs.has(key)) {
              callbacks.showToast?.(
                `WBS ${picked.wbs} duplikat dalam form ini. Silakan isi SITE-ID yang berbeda untuk setiap baris.`
              );
              lokasiHost
                .querySelector(`tr[data-lokasi-row="${CSS.escape(lok.uid)}"] [data-site-id-input]`)
                ?.focus();
            }
          }
        );
      };

      wbsInput?.addEventListener('focus', openWbsSuggest);
      wbsInput?.addEventListener('input', () => {
        syncLookup(wbsInput.value);
        openWbsSuggest();
      });
      siteIdInput?.addEventListener('input', () => {
        lok.siteId = siteIdInput.value;
        showFormError('');
        syncLokasiWbsWarnings();
        const metaNama = boqHost.querySelector(`[data-boq-meta-nama="${CSS.escape(lok.uid)}"]`);
        if (metaNama) {
          metaNama.textContent = formatLopDisplayName(lok.namaLop, lok.siteId);
        }
        renderSummaryOnly();
      });
      if (!isLockedByPelimpahan) {
        wbsInput?.addEventListener('paste', (event) => {
          handleWbsCellExcelPaste(event, {
            lokasiList: draft.lokasi,
            rowIndex: rowIdx,
            pidIndex,
            usedWbsIndex: getUsedWbsIndex(),
            createLokasi: createEmptyLokasi,
            onSpillApplied: () => {
              showFormError('');
              renderLokasiTable();
              renderBoqCards();
            },
            onToast: callbacks.showToast
          });
        });
      }
    });

    lokasiHost.querySelectorAll('[data-remove-lokasi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetUid = btn.dataset.removeLokasi;
        draft.lokasi = draft.lokasi.filter((l) => l.uid !== targetUid);
        if (!draft.lokasi.length) {
          draft.lokasi.push(createEmptyLokasi());
        }
        renderLokasiTable();
        renderBoqCards();
      });
    });

    syncLokasiWbsWarnings();
  };

  container.querySelector('#pen-edit-source-plm-btn')?.addEventListener('click', () => {
    if (!livePlm) return;
    destroyPenetapanFormResources();
    callbacks.openEditPelimpahan?.(livePlm.id);
  });

  container.querySelectorAll('[data-preview-plm-doc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const docKind = btn.dataset.previewPlmDoc;
      if (!linkedPlmId || !docKind) return;
      try {
        const result = await getPelimpahanDocObjectUrl(linkedPlmId, docKind);
        if (thisGen !== plmRenderGen) {
          if (result?.url) URL.revokeObjectURL(result.url);
          return;
        }
        if (!result?.url) {
          callbacks.showToast?.('File PDF belum tersimpan di browser ini. Periksa kembali di menu Pelimpahan Mitra.');
          return;
        }
        revokePlmPreviewUrl();
        activePlmPreviewUrl = result.url;
        const docLabel =
          docKind === 'nde' ? 'Preview NDE Pelimpahan' : 'Preview Justifikasi Kebutuhan';
        const fallbackName =
          docKind === 'nde'
            ? sourcePelimpahan?.ndeFileName || 'nde-pelimpahan.pdf'
            : sourcePelimpahan?.justifikasiFileName || 'justifikasi-kebutuhan.pdf';
        openUploadedPdfBlobModal({
          title: docLabel,
          subtitle: `${linkedPlmId} - ${result.fileName || fallbackName}`,
          url: activePlmPreviewUrl,
          fileName: result.fileName || fallbackName,
          onClose: () => revokePlmPreviewUrl()
        });
      } catch {
        callbacks.showToast?.('Gagal membuka preview file PDF.');
      }
    });
  });

  const formEl = container.querySelector('#pen-header-form');
  const bindField = (selector, fieldKey, onAfter) => {
    const el = formEl.querySelector(selector);
    if (!el) return;
    const handler = () => {
      draft[fieldKey] = el.value;
      clearFieldInvalid(el);
      showFormError('');
      onAfter?.();
    };
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', handler);
  };

  bindField('#pen-mitra', 'mitra');
  bindField('#pen-skema', 'skema');
  bindField('#pen-nama-pekerjaan', 'namaPekerjaan');
  bindField('#pen-nomor-surat', 'nomorSurat');
  bindField('#pen-tgl-mulai', 'tanggalMulai', updateDates);
  bindField('#pen-jangka-waktu', 'jangkaWaktu', updateDates);

  bindField('#pen-khs', 'khsId', () => {
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    if (!isFromPelimpahan) {
      draft.paket = getPaketForBranch(draft.branch, sheet?.pakets || []);
    }
    const ctx = getActivePricingContext();
    if (paketBadgeEl) paketBadgeEl.textContent = ctx.paket;
    renderBoqCards();
  });

  bindField('#pen-branch', 'branch', () => {
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    if (!isFromPelimpahan) {
      draft.paket = getPaketForBranch(draft.branch, sheet?.pakets || []);
    }
    const ctx = getActivePricingContext();
    if (paketBadgeEl) paketBadgeEl.textContent = ctx.paket;
    renderBoqCards();
  });

  container.querySelector('#pen-add-lokasi-btn')?.addEventListener('click', () => {
    const nextLok = createEmptyLokasi();
    draft.lokasi.push(nextLok);
    renderLokasiTable();
    lokasiHost
      .querySelector(`tr[data-lokasi-row="${CSS.escape(nextLok.uid)}"] [data-wbs-input]`)
      ?.focus();
  });

  if (!isLockedByPelimpahan) {
    bindWbsPastePanel({
      sectionEl: container.querySelector('#pen-lokasi-section'),
      scopeId: 'pen',
      getPidIndex: () => pidIndex,
      getUsedWbsIndex,
      getExistingWbsSet: () =>
        new Set(draft.lokasi.map((l) => normalizeWbsKey(l.wbs)).filter(Boolean)),
      onApplyLokasi: (rows, mode) => {
        const existingByWbs = new Map();
        draft.lokasi.forEach((l) => {
          const key = String(l.wbs || '').trim().toUpperCase();
          if (key) existingByWbs.set(key, l);
        });

        let applied = 0;
        if (mode === 'replace') {
          draft.lokasi = rows.map((entry) => {
            const key = entry.wbs.toUpperCase();
            const prev = existingByWbs.get(key);
            applied += 1;
            return {
              uid: prev?.uid || uid('lok'),
              wbs: entry.wbs,
              pid: entry.pid,
              namaLop: entry.namaLop,
              boq:
                Array.isArray(prev?.boq) && prev.boq.length
                  ? prev.boq
                  : [createEmptyBoqRow()]
            };
          });
        } else {
          const hasOnlyBlank =
            draft.lokasi.length === 1 && !String(draft.lokasi[0].wbs || '').trim();
          if (hasOnlyBlank) {
            draft.lokasi = [];
          }
          for (const entry of rows) {
            const key = entry.wbs.toUpperCase();
            if (existingByWbs.has(key)) continue;
            existingByWbs.set(key, true);
            draft.lokasi.push({
              uid: uid('lok'),
              wbs: entry.wbs,
              pid: entry.pid,
              namaLop: entry.namaLop,
              boq: [createEmptyBoqRow()]
            });
            applied += 1;
          }
          if (!draft.lokasi.length) {
            draft.lokasi.push(createEmptyLokasi());
          }
        }
        showFormError('');
        renderLokasiTable();
        renderBoqCards();
        return applied;
      },
      onToast: callbacks.showToast
    });
  }

  const buildPayload = (status) => {
    const ctx = getActivePricingContext();
    const cleanedLokasi = draft.lokasi
      .filter((l) => String(l.wbs || '').trim() !== '')
      .map((l) => ({
        uid: l.uid,
        wbs: String(l.wbs).trim(),
        pid: String(l.pid || '-').trim() || '-',
        namaLop: String(l.namaLop || '-').trim() || '-',
        siteId: String(l.siteId || '').trim(),
        boq: (Array.isArray(l.boq) ? l.boq : [])
          .filter((r) => String(r.designator || '').trim() !== '')
          .map((r) => ({
            uid: r.uid,
            designator: String(r.designator).trim(),
            qty: Number.isFinite(Number(r.qty)) && Number(r.qty) > 0 ? Number(r.qty) : 0,
            useMaterial: Boolean(r.useMaterial)
          }))
      }));

    const calc = calculatePenetapanTotals(cleanedLokasi, ctx.khsIndex, ctx.paket);
    const now = new Date().toISOString();
    const durasi = Number(draft.jangkaWaktu);
    const arinaClean = String(draft.idArina || '').trim();
    const snapshot = isFromPelimpahan
      ? {
          id: linkedPlmId,
          idArina: arinaClean,
          isNonArina: !arinaClean,
          namaPekerjaan: String(draft.namaPekerjaan || '').trim(),
          skema: draft.skema,
          khsId: draft.khsId,
          branch: draft.branch,
          paket: ctx.paket,
          jangkaWaktu: Number.isFinite(durasi) && durasi > 0 ? Math.round(durasi) : 0,
          nomorJustifikasi: draft.nomorJustifikasi || '',
          nomorNdePelimpahan: draft.nomorNdePelimpahan || '',
          justifikasiFileName: sourcePelimpahan?.justifikasiFileName || '',
          ndeFileName: sourcePelimpahan?.ndeFileName || '',
          nilaiTotal: calc.total,
          ppn: calc.ppn,
          grandTotal: calc.grandTotal,
          nilaiJaminan: calc.nilaiJaminan,
          status: livePlm?.status || sourcePelimpahan?.status || 'Done',
          lokasi: cloneLokasiDeep(cleanedLokasi)
        }
      : null;

    return {
      id: draft.id || nextPenetapanId(state.penetapanList),
      pelimpahanId: isFromPelimpahan ? linkedPlmId : '',
      idArina: isFromPelimpahan ? arinaClean : '',
      isNonArina: isFromPelimpahan ? !arinaClean : false,
      mitra: draft.mitra,
      khsId: draft.khsId,
      branch: draft.branch,
      paket: ctx.paket,
      skema: draft.skema,
      namaPekerjaan: String(draft.namaPekerjaan || '').trim(),
      nomorSurat: String(draft.nomorSurat || '').trim(),
      idPr: String(draft.idPr || '').trim(),
      nomorJustifikasi: isFromPelimpahan ? draft.nomorJustifikasi || '' : '',
      nomorNdePelimpahan: isFromPelimpahan ? draft.nomorNdePelimpahan || '' : '',
      tanggalMulai: draft.tanggalMulai,
      jangkaWaktu: Number.isFinite(durasi) && durasi > 0 ? Math.round(durasi) : 0,
      tanggalAkhir: addDaysIso(draft.tanggalMulai, draft.jangkaWaktu),
      nilaiTotal: calc.total,
      ppn: calc.ppn,
      grandTotal: calc.grandTotal,
      nilaiJaminan: calc.nilaiJaminan,
      status,
      lokasi: cleanedLokasi,
      pelimpahanSnapshot: snapshot,
      createdAt: draft.createdAt || now,
      updatedAt: now,
      cancelledAt: draft.cancelledAt || null
    };
  };

  const validateWbsAndBoqRules = () => {
    const wbsConflicts = findWbsConflictsInLokasi(draft.lokasi, getUsedWbsIndex());
    if (wbsConflicts.hasConflicts) {
      syncLokasiWbsWarnings();
      let msg = '';
      if (wbsConflicts.externalConflicts.length > 0) {
        const c = wbsConflicts.externalConflicts[0];
        msg = `WBS ${c.wbs} sudah pernah dibuat di ${c.info.summaryText}. Gunakan WBS lain yang belum terpakai.`;
      } else {
        const d = wbsConflicts.internalDuplicates[0];
        msg = `WBS ${d.wbs} terinput duplikat pada baris ${d.rowNumbers.join(', ')}. Hapus salah satu baris.`;
      }
      showFormError(msg);
      callbacks.showToast?.(msg);
      const firstBadIdx = wbsConflicts.externalConflicts[0]?.rowIndex ?? wbsConflicts.internalDuplicates[0]?.rowIndices?.[0];
      const badLok = typeof firstBadIdx === 'number' ? draft.lokasi[firstBadIdx] : null;
      if (badLok && !isLockedByPelimpahan) {
        lokasiHost.querySelector(`tr[data-lokasi-row="${CSS.escape(badLok.uid)}"] [data-wbs-input]`)?.focus();
      }
      return false;
    }

    const boqDups = findDuplicateDesignatorsInAllLops(draft.lokasi, getActivePricingContext().khsIndex);
    if (boqDups.length > 0) {
      const first = boqDups[0];
      const cardEl = boqHost.querySelector(`[data-boq-card="${CSS.escape(first.lokUid)}"]`);
      const lokObj = draft.lokasi.find((l) => l.uid === first.lokUid);
      if (cardEl && lokObj) syncBoqDuplicateWarnings(cardEl, lokObj);
      const firstDup = first.duplicates[0];
      const msg = `Designator duplikat pada LOP ${first.wbs}: ${firstDup.designator} (baris ${firstDup.rowNumbers.join(', ')}). Hapus atau ubah designator duplikat dalam 1 LOP sebelum menyimpan.`;
      showFormError(msg);
      callbacks.showToast?.(msg);
      if (cardEl && !isLockedByPelimpahan) {
        const targetIdx = firstDup.rowIndices[1] ?? firstDup.rowIndices[0];
        cardEl.querySelector(`tr[data-boq-idx="${targetIdx}"] [data-des-input]`)?.focus();
      }
      return false;
    }
    return true;
  };

  container.querySelector('#pen-submit-btn')?.addEventListener('click', () => {
    const requiredRules = [
      { id: '#pen-mitra', msg: 'Mitra wajib dipilih.' },
      { id: '#pen-khs', msg: 'Periode KHS wajib dipilih.' },
      { id: '#pen-branch', msg: 'Branch wajib dipilih.' },
      { id: '#pen-nama-pekerjaan', msg: 'Nama pekerjaan wajib diisi.' },
      { id: '#pen-nomor-surat', msg: 'Nomor surat penetapan wajib diisi.' },
      { id: '#pen-tgl-mulai', msg: 'Tanggal surat penetapan wajib diisi.' },
      { id: '#pen-jangka-waktu', msg: 'Jangka waktu pekerjaan minimal 1 hari.' },
      { id: '#pen-id-pr', msg: 'ID PR wajib diisi.' }
    ];
    let firstInvalid = null;
    for (const rule of requiredRules) {
      const field = container.querySelector(rule.id);
      if (!field) continue;
      if (isFromPelimpahan && field.disabled) continue;
      const val = String(field.value || '').trim();
      const bad =
        !val || (rule.id === '#pen-jangka-waktu' && (!Number.isFinite(Number(val)) || Number(val) < 1));
      if (bad) {
        setFieldInvalid(field, rule.msg);
        if (!firstInvalid) firstInvalid = field;
      } else {
        clearFieldInvalid(field);
      }
    }
    if (firstInvalid) {
      showFormError('Lengkapi seluruh kolom bertanda bintang (*) sebelum melakukan Submit.');
      firstInvalid.focus();
      return;
    }

    if (isFromPelimpahan) {
      if (!String(draft.namaPekerjaan || '').trim() || !(Number(draft.jangkaWaktu) >= 1)) {
        showFormError('Data sumber Pelimpahan Mitra belum lengkap. Klik Edit di Pelimpahan Mitra untuk melengkapi.');
        return;
      }
    }

    const filledLops = draft.lokasi.filter((l) => String(l.wbs || '').trim() !== '');
    if (!filledLops.length) {
      showFormError(
        isFromPelimpahan
          ? 'Lokasi WBS pada Pelimpahan Mitra masih kosong. Edit di Pelimpahan Mitra terlebih dahulu.'
          : 'Tambahkan minimal 1 ID WBS pada bagian Lokasi sebelum melakukan Submit.'
      );
      if (!isLockedByPelimpahan) lokasiHost.querySelector('[data-wbs-input]')?.focus();
      return;
    }

    const hasValidBoq = filledLops.some((l) =>
      (l.boq || []).some((r) => String(r.designator || '').trim() !== '' && Number(r.qty) > 0)
    );
    if (!hasValidBoq) {
      showFormError(
        isFromPelimpahan
          ? 'BOQ pada Pelimpahan Mitra belum memiliki item dengan kuantitas lebih dari 0. Edit di Pelimpahan Mitra terlebih dahulu.'
          : 'Tambahkan minimal 1 item BOQ dengan designator dan kuantitas lebih dari 0 sebelum melakukan Submit.'
      );
      if (!isLockedByPelimpahan) {
        const firstEmptyTarget =
          boqHost.querySelector('[data-des-input]') || boqHost.querySelector('[data-qty-input]');
        firstEmptyTarget?.focus();
      }
      return;
    }

    if (!validateWbsAndBoqRules()) return;

    showFormError('');
    destroyPenetapanFormResources();
    callbacks.onSavePenetapan(buildPayload('Done'));
  });

  container.querySelector('#pen-draft-btn')?.addEventListener('click', () => {
    if (!validateWbsAndBoqRules()) return;
    showFormError('');
    destroyPenetapanFormResources();
    callbacks.onSavePenetapan(buildPayload('Draft Penetapan'));
  });

  container.querySelector('#pen-back-btn')?.addEventListener('click', () => {
    destroyPenetapanFormResources();
    callbacks.onBackToPenetapanList();
  });

  container.querySelector('#pen-view-generate-btn')?.addEventListener('click', () => {
    if (!existing) return;
    destroyPenetapanFormResources();
    callbacks.openGeneratePenetapanPdf?.(existing.id);
  });

  container.querySelector('#pen-cancel-doc-btn')?.addEventListener('click', () => {
    if (!existing) return;
    openConfirmDeleteModal({
      title: 'Cancel Penetapan?',
      message: 'Apakah Anda yakin ingin membatalkan surat penetapan ini?',
      items: [
        {
          nama: `${existing.id} - ${existing.mitra || 'Tanpa Mitra'}`,
          kontrak: existing.nomorSurat || existing.namaPekerjaan || 'Tanpa nomor surat'
        }
      ],
      confirmLabel: 'Ya, Cancel Penetapan',
      listAriaLabel: 'Detail penetapan yang akan dibatalkan',
      warningNote:
        'Surat penetapan ini tidak akan dihapus. Statusnya akan berubah menjadi Cancel dan tetap tersimpan di List Penetapan sebagai riwayat.',
      onConfirm: async () => {
        destroyPenetapanFormResources();
        callbacks.onCancelPenetapan(existing.id);
      }
    });
  });

  renderLokasiTable();
  renderBoqCards();
}
