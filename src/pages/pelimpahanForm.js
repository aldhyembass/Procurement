import { iconSpan } from '../components/icons.js';
import { openConfirmDeleteModal, openUploadedPdfBlobModal } from '../components/modal.js';
import {
  bindBoqPastePanel,
  handleBoqCellExcelPaste,
  renderBoqPastePanelHtml
} from '../utils/boqPaste.js';
import {
  parsePelimpahanBoqExcel,
  validateXlsxFile
} from '../utils/boqExcelParser.js';
import {
  bindWbsPastePanel,
  handleWbsCellExcelPaste,
  renderWbsPastePanelHtml
} from '../utils/wbsPaste.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
import { formatFileSize, validatePdfFile } from '../utils/mitraStore.js';
import { normalizePelimpahanId } from '../utils/ospFoIds.js';
import { parsePelimpahanLetterPdf } from '../utils/pelimpahanPdfParser.js';
import {
  formatArinaDisplay,
  getPelimpahanDocEntry,
  nextPelimpahanId,
  savePelimpahanDocFile
} from '../utils/pelimpahanStore.js';
import {
  BRANCH_OPTIONS,
  SKEMA_OPTIONS,
  buildKhsDesignatorIndex,
  calculateBoqRow,
  calculatePenetapanTotals,
  findKhsSheet,
  getPaketForBranch,
  lookupPidByWbs,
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
  normalizeSiteIdKey,
  normalizeWbsKey
} from '../utils/ospFoValidation.js';

let suggestEl = null;
let suggestCleanup = null;
let activePreviewUrl = null;
let renderGeneration = 0;

function revokeActivePreviewUrl() {
  if (activePreviewUrl) {
    URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = null;
  }
}

export function destroyPelimpahanFormResources() {
  renderGeneration += 1;
  if (typeof suggestCleanup === 'function') {
    suggestCleanup();
    suggestCleanup = null;
  }
  if (suggestEl) {
    suggestEl.hidden = true;
    suggestEl.innerHTML = '';
  }
  revokeActivePreviewUrl();
}

function getSuggestPopover() {
  if (suggestEl && document.body.contains(suggestEl)) return suggestEl;
  suggestEl = document.createElement('div');
  suggestEl.id = 'plm-suggest-popover';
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
          if (typeof suggestCleanup === 'function') {
            suggestCleanup();
            suggestCleanup = null;
          }
          pop.hidden = true;
          pop.innerHTML = '';
        }
      });
    });
  }

  position();
  pop.hidden = false;

  if (typeof suggestCleanup === 'function') suggestCleanup();
  const hidePop = () => {
    if (typeof suggestCleanup === 'function') {
      suggestCleanup();
      suggestCleanup = null;
    }
    pop.hidden = true;
    pop.innerHTML = '';
  };
  const onDocDown = (e) => {
    if (!pop.contains(e.target) && e.target !== anchorInput) hidePop();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') hidePop();
  };
  document.addEventListener('pointerdown', onDocDown);
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  anchorInput.addEventListener('keydown', onKey);
  suggestCleanup = () => {
    document.removeEventListener('pointerdown', onDocDown);
    window.removeEventListener('scroll', position, true);
    window.removeEventListener('resize', position);
    anchorInput.removeEventListener('keydown', onKey);
  };
}

function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyBoqRow() {
  return {
    uid: uid('boq'),
    designator: '',
    qty: 0,
    useMaterial: false
  };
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

function cloneRecordToDraft(record, defaultKhsId, khsData) {
  if (!record) {
    const sheet = findKhsSheet(khsData, defaultKhsId);
    const defaultPaket = getPaketForBranch('Kendari', sheet?.pakets || []);
    return {
      id: null,
      idArina: '',
      khsId: defaultKhsId || 'KHS MEI26',
      branch: 'Kendari',
      paket: defaultPaket,
      skema: SKEMA_OPTIONS[0],
      namaPekerjaan: '',
      jangkaWaktu: '',
      nomorJustifikasi: '',
      nomorNdePelimpahan: '',
      justifikasiFileName: '',
      ndeFileName: '',
      status: 'Draft Pelimpahan',
      createdAt: null,
      cancelledAt: null,
      lokasi: [createEmptyLokasi()]
    };
  }
  const sheet = findKhsSheet(khsData, record.khsId || defaultKhsId);
  const clonedLokasi =
    Array.isArray(record.lokasi) && record.lokasi.length
      ? record.lokasi.map((lok) => ({
          uid: lok.uid || uid('lok'),
          wbs: lok.wbs || '',
          pid: lok.pid || '',
          namaLop: lok.namaLop || '',
          siteId: lok.siteId || '',
          boq:
            Array.isArray(lok.boq) && lok.boq.length
              ? lok.boq.map((row) => ({
                  uid: row.uid || uid('boq'),
                  designator: row.designator || '',
                  qty: row.qty ?? 0,
                  useMaterial: Boolean(row.useMaterial)
                }))
              : [createEmptyBoqRow()]
        }))
      : [createEmptyLokasi()];

  return {
    id: normalizePelimpahanId(record.id),
    idArina: record.idArina || '',
    khsId: record.khsId || defaultKhsId || 'KHS MEI26',
    branch: record.branch || 'Kendari',
    paket: resolveRecordPaket(record, sheet),
    skema: normalizeSkema(record.skema),
    namaPekerjaan: record.namaPekerjaan || '',
    jangkaWaktu: record.jangkaWaktu || '',
    nomorJustifikasi: record.nomorJustifikasi || '',
    nomorNdePelimpahan: record.nomorNdePelimpahan || '',
    justifikasiFileName: record.justifikasiFileName || '',
    ndeFileName: record.ndeFileName || '',
    status: record.status || 'Draft Pelimpahan',
    createdAt: record.createdAt || null,
    cancelledAt: record.cancelledAt || null,
    lokasi: clonedLokasi
  };
}

function setFieldInvalid(field, msg) {
  if (!field) return;
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  const errId = field.dataset.error;
  if (errId) {
    const ids = (field.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errId);
    ids.push(errId);
    field.setAttribute('aria-describedby', ids.join(' '));
    const errEl = document.getElementById(errId);
    if (errEl && msg) errEl.textContent = msg;
  }
}

function clearFieldInvalid(field) {
  if (!field) return;
  field.classList.remove('is-invalid');
  field.setAttribute('aria-invalid', 'false');
  const errId = field.dataset.error;
  if (errId) {
    const ids = (field.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errId);
    if (ids.length) {
      field.setAttribute('aria-describedby', ids.join(' '));
    } else {
      field.removeAttribute('aria-describedby');
    }
    const errEl = document.getElementById(errId);
    if (errEl) errEl.textContent = '';
  }
}

function padTwo(idx) {
  return String(idx + 1).padStart(2, '0');
}

export function renderPelimpahanFormPage(container, state, callbacks) {
  destroyPelimpahanFormResources();
  const thisGen = renderGeneration;

  const editor = state.pelimpahanEditor || { mode: 'create', editingId: null };
  const existing =
    editor.editingId !== null && editor.editingId !== undefined
      ? (state.pelimpahanList || []).find(
          (p) => normalizePelimpahanId(p.id) === normalizePelimpahanId(editor.editingId)
        ) || null
      : null;

  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;
  const defaultKhsId = state.khsData?.sheets?.[0]?.id || 'KHS MEI26';
  const draft = cloneRecordToDraft(existing, defaultKhsId, state.khsData);

  const khsSheets = state.khsData?.sheets || [];
  const pidIndex = state.pidData;

  const getActivePricingContext = () => {
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    const availablePakets = Array.isArray(sheet?.pakets) && sheet.pakets.length
      ? sheet.pakets
      : ['Paket-8', 'Paket-9', 'Paket-10', 'Paket-11', 'Paket-12'];
    const paket = resolveRecordPaket(draft, sheet);
    const khsIndex = buildKhsDesignatorIndex(sheet);
    return { sheet, paket, availablePakets, khsIndex };
  };

  const docState = {
    justifikasi: {
      fileName: existing?.justifikasiFileName || '',
      size: 0,
      buffer: null,
      dirty: false,
      loading: false,
      error: '',
      statusNote: existing?.nomorJustifikasi ? 'Tersimpan' : ''
    },
    nde: {
      fileName: existing?.ndeFileName || '',
      size: 0,
      buffer: null,
      dirty: false,
      loading: false,
      error: '',
      statusNote: existing?.nomorNdePelimpahan ? 'Tersimpan' : ''
    }
  };

  const khsOptionsHtml = khsSheets
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}" ${draft.khsId === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>`
    )
    .join('');

  const branchOptionsHtml = BRANCH_OPTIONS.map(
    (b) =>
      `<option value="${escapeHtml(b.name)}" ${draft.branch === b.name ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
  ).join('');

  const skemaOptionsHtml = SKEMA_OPTIONS.map(
    (sk) =>
      `<option value="${escapeHtml(sk)}" ${draft.skema === sk ? 'selected' : ''}>${escapeHtml(sk)}</option>`
  ).join('');

  const initialCtx = getActivePricingContext();
  const buildPaketOptionsHtml = (pakets, selected) =>
    pakets
      .map(
        (pk) =>
          `<option value="${escapeHtml(pk)}" ${selected === pk ? 'selected' : ''}>${escapeHtml(pk)}</option>`
      )
      .join('');

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>Pelimpahan Mitra berstatus Cancel (riwayat).</strong>
                <div>Pengajuan ${escapeHtml(existing.id)} telah dibatalkan${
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
                  <div>Seluruh data pelimpahan ${escapeHtml(existing.id)} (${escapeHtml(existing.status)}) dikunci dan tidak dapat diedit pada tampilan ini.</div>
                </div>
              </div>
            `
            : ''
      }

      <form id="plm-header-form" class="card pen-section-card" novalidate aria-labelledby="plm-header-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="plm-header-heading">Informasi Pelimpahan Mitra</h2>
            <p class="form-hint">Nama Mitra tidak dipilih pada tahap ini. Pemilihan Mitra dilakukan di halaman Create Penetapan setelah pengajuan berstatus Done.</p>
          </div>
          <span class="badge ${draft.idArina.trim() ? 'badge-ok' : 'badge-neutral'}" id="plm-arina-badge">
            ${draft.idArina.trim() ? 'ARINA' : 'NON ARINA'}
          </span>
        </div>

        <div class="plm-form-row1">
          <div class="form-field">
            <label class="form-label" for="plm-id-arina">ID ARINA (Opsional)</label>
            <input
              id="plm-id-arina"
              name="idArina"
              class="form-input tabular-nums"
              type="text"
              value="${escapeHtml(draft.idArina)}"
              placeholder="Kosongkan bila NON ARINA"
              autocorrect="off"
              spellcheck="false"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span class="form-hint">Bila dikosongkan otomatis tercatat sebagai NON ARINA.</span>
          </div>

          <div class="form-field">
            <label class="form-label" for="plm-khs">Kontrak Harga Satuan <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="plm-khs"
              name="khsId"
              class="form-select"
              required
              aria-invalid="false"
              data-error="plm-khs-err"
              ${isReadOnly ? 'disabled' : ''}
            >
              ${khsOptionsHtml}
            </select>
            <span id="plm-khs-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="plm-branch">Branch <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="plm-branch"
              name="branch"
              class="form-select"
              required
              aria-invalid="false"
              data-error="plm-branch-err"
              ${isReadOnly ? 'disabled' : ''}
            >
              ${branchOptionsHtml}
            </select>
            <span id="plm-branch-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="plm-paket">Paket KHS <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="plm-paket"
              name="paket"
              class="form-select tabular-nums"
              required
              aria-invalid="false"
              data-error="plm-paket-err"
              ${isReadOnly ? 'disabled' : ''}
            >
              ${buildPaketOptionsHtml(initialCtx.availablePakets, initialCtx.paket)}
            </select>
            <span id="plm-paket-err" class="field-error-msg"></span>
          </div>
        </div>

        <div class="plm-form-row2">
          <div class="form-field">
            <label class="form-label" for="plm-nama-pekerjaan">Nama Pekerjaan <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="plm-nama-pekerjaan"
              name="namaPekerjaan"
              class="form-input"
              type="text"
              value="${escapeHtml(draft.namaPekerjaan)}"
              placeholder="Contoh: PENGADAAN DAN PEMASANGAN PEKERJAAN OSP FO..."
              required
              aria-invalid="false"
              data-error="plm-nama-pekerjaan-err"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="plm-nama-pekerjaan-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="plm-skema">Skema <span class="form-required" aria-hidden="true">*</span></label>
            <select
              id="plm-skema"
              name="skema"
              class="form-select"
              required
              aria-invalid="false"
              data-error="plm-skema-err"
              ${isReadOnly ? 'disabled' : ''}
            >
              ${skemaOptionsHtml}
            </select>
            <span id="plm-skema-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="plm-jangka-waktu">Jangka Waktu (Hari) <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="plm-jangka-waktu"
              name="jangkaWaktu"
              class="form-input tabular-nums"
              type="number"
              min="1"
              step="1"
              value="${escapeHtml(draft.jangkaWaktu)}"
              placeholder="60"
              required
              aria-invalid="false"
              data-error="plm-jangka-waktu-err"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="plm-jangka-waktu-err" class="field-error-msg"></span>
          </div>
        </div>
      </form>

      <section class="card pen-section-card" aria-labelledby="plm-docs-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="plm-docs-heading">Dokumen Pengajuan (PDF)</h2>
            <p class="form-hint">Unggah PDF Justifikasi Kebutuhan dan NDE Pelimpahan. Nomor surat akan ditarik otomatis dari isi file dan tetap dapat dikoreksi manual bila file berupa hasil scan.</p>
          </div>
        </div>

        <div class="plm-docs-grid">
          <div class="plm-doc-slot" data-doc-slot="justifikasi">
            <div class="plm-doc-head">
              <h3 class="plm-doc-title">Justifikasi Kebutuhan (PDF) <span class="form-required" aria-hidden="true">*</span></h3>
              <span class="badge badge-neutral" id="plm-just-badge" hidden></span>
            </div>
            <input
              id="plm-just-file-input"
              name="justifikasiFile"
              class="sr-only"
              type="file"
              accept="application/pdf,.pdf"
              ${isReadOnly ? 'disabled' : ''}
            />
            <div id="plm-just-upload-host"></div>
            <div class="form-field">
              <label class="form-label" for="plm-nomor-justifikasi">Nomor Surat Justifikasi <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="plm-nomor-justifikasi"
                name="nomorJustifikasi"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(draft.nomorJustifikasi)}"
                placeholder="Terisi otomatis setelah upload PDF"
                autocorrect="off"
                spellcheck="false"
                required
                aria-invalid="false"
                data-error="plm-nomor-justifikasi-err"
                ${isReadOnly ? 'disabled' : ''}
              />
              <span id="plm-nomor-justifikasi-err" class="field-error-msg"></span>
            </div>
          </div>

          <div class="plm-doc-slot" data-doc-slot="nde">
            <div class="plm-doc-head">
              <h3 class="plm-doc-title">NDE Pelimpahan (PDF) <span class="form-required" aria-hidden="true">*</span></h3>
              <span class="badge badge-neutral" id="plm-nde-badge" hidden></span>
            </div>
            <input
              id="plm-nde-file-input"
              name="ndeFile"
              class="sr-only"
              type="file"
              accept="application/pdf,.pdf"
              ${isReadOnly ? 'disabled' : ''}
            />
            <div id="plm-nde-upload-host"></div>
            <div class="form-field">
              <label class="form-label" for="plm-nomor-nde">Nomor Surat NDE Pelimpahan <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="plm-nomor-nde"
                name="nomorNdePelimpahan"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(draft.nomorNdePelimpahan)}"
                placeholder="Terisi otomatis setelah upload PDF"
                autocorrect="off"
                spellcheck="false"
                required
                aria-invalid="false"
                data-error="plm-nomor-nde-err"
                ${isReadOnly ? 'disabled' : ''}
              />
              <span id="plm-nomor-nde-err" class="field-error-msg"></span>
            </div>
          </div>
        </div>
      </section>

      ${
        isReadOnly
          ? ''
          : `
            <section class="card pen-section-card" id="plm-boq-import-card" aria-labelledby="plm-boq-import-heading">
              <div class="pen-section-header">
                <div>
                  <h2 class="pen-section-title" id="plm-boq-import-heading">Import BOQ Pelimpahan (Excel)</h2>
                  <p class="form-hint">Unggah file Excel BOQ Pelimpahan (.xlsx). Sistem otomatis membaca sheet <strong>BOQ TA MITRA</strong> (atau sejenis) dan menarik urutan WBS dari sheet <strong>REKAPAN</strong> secara satu-per-satu sesuai urutan kolom.</p>
                </div>
                <span class="badge badge-neutral" id="plm-boq-import-badge" hidden></span>
              </div>
              <input
                id="plm-boq-xlsx-input"
                name="boqExcelFile"
                class="sr-only"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              />
              <div id="plm-boq-import-host"></div>
            </section>
          `
      }

      <section class="card pen-section-card" id="plm-lokasi-section" aria-labelledby="plm-lokasi-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="plm-lokasi-heading">Lokasi</h2>
            <p class="form-hint">Ketik WBS untuk menarik PID (kolom B) dan Nama LOP (kolom D) otomatis dari PID_SULBAGSEL.xlsx.</p>
          </div>
          ${
            isReadOnly
              ? ''
              : `
                <div class="boq-card-actions">
                  <button
                    type="button"
                    class="btn btn-secondary boq-paste-toggle-btn"
                    data-toggle-wbs-paste="plm"
                    aria-expanded="false"
                  >
                    ${iconSpan('copy')}Paste WBS dari Excel
                  </button>
                  <button type="button" class="btn btn-soft-accent" id="plm-add-lokasi-btn">Tambah Lokasi</button>
                </div>
              `
          }
        </div>
        ${isReadOnly ? '' : renderWbsPastePanelHtml('plm')}
        <div id="plm-wbs-conflict-warning" class="osp-inline-warning" role="alert" hidden></div>
        <div id="plm-lokasi-host"></div>
      </section>

      <div id="plm-boq-host" class="pen-form-stack"></div>

      <section class="card pen-section-card" id="plm-summary-host" aria-labelledby="plm-total-heading"></section>

      <p id="plm-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="plm-cancel-doc-btn">${iconSpan('trash')}Cancel Pelimpahan</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="plm-back-btn">Back</button>
          ${
            isReadOnly
              ? ''
              : `
                <button type="button" class="btn btn-primary" id="plm-submit-btn">Submit</button>
                <button type="button" class="btn btn-draft" id="plm-draft-btn">Draft</button>
              `
          }
        </div>
      </div>
    </div>
  `;

  const formEl = container.querySelector('#plm-header-form');
  const arinaBadgeEl = container.querySelector('#plm-arina-badge');
  const paketSelectEl = container.querySelector('#plm-paket');
  const lokasiHost = container.querySelector('#plm-lokasi-host');
  const boqHost = container.querySelector('#plm-boq-host');
  const summaryHost = container.querySelector('#plm-summary-host');
  const formErrorEl = container.querySelector('#plm-form-error');
  const wbsWarningEl = container.querySelector('#plm-wbs-conflict-warning');

  const getUsedWbsIndex = () =>
    buildUsedWbsIndex(state, {
      excludePelimpahanId: draft.id || existing?.id || ''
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

  const renderDocSlot = (docKind) => {
    const isNde = docKind === 'nde';
    const host = container.querySelector(isNde ? '#plm-nde-upload-host' : '#plm-just-upload-host');
    const badgeEl = container.querySelector(isNde ? '#plm-nde-badge' : '#plm-just-badge');
    const fileInput = container.querySelector(isNde ? '#plm-nde-file-input' : '#plm-just-file-input');
    const ds = docState[docKind];
    if (!host) return;

    if (badgeEl) {
      if (ds.statusNote) {
        badgeEl.hidden = false;
        badgeEl.textContent = ds.statusNote;
        badgeEl.className = `badge ${
          ds.statusNote === 'Otomatis dari PDF'
            ? 'badge-ok'
            : ds.statusNote === 'Isi manual'
              ? 'badge-warn'
              : 'badge-done'
        }`;
      } else {
        badgeEl.hidden = true;
      }
    }

    const errorHtml = ds.error
      ? `<p class="psn-parse-error" role="alert">${iconSpan('alertTriangle')}<span>${escapeHtml(ds.error)}</span></p>`
      : '';

    if (ds.loading) {
      host.innerHTML = `
        ${errorHtml}
        <div class="psn-dropzone is-loading" aria-busy="true">
          <span class="psn-dropzone-icon">${iconSpan('filePdf')}</span>
          <span class="psn-dropzone-copy">
            <strong>Membaca nomor surat dari PDF...</strong>
            <span class="form-hint">${escapeHtml(ds.fileName || 'dokumen.pdf')}</span>
          </span>
        </div>
      `;
      return;
    }

    if (ds.fileName) {
      const sizeText = ds.size ? formatFileSize(ds.size) : 'File tersimpan';
      host.innerHTML = `
        ${errorHtml}
        <div class="psn-file-chip">
          <div class="psn-file-chip-main">
            <span class="psn-file-chip-icon">${iconSpan('filePdf')}</span>
            <div style="min-width:0;">
              <strong class="psn-file-chip-name">${escapeHtml(ds.fileName)}</strong>
              <span class="form-hint tabular-nums">${escapeHtml(sizeText)}</span>
            </div>
          </div>
          <div class="psn-file-chip-actions">
            <button type="button" class="btn-compact" data-preview-doc="${docKind}" ${ds.buffer ? '' : 'disabled'}>
              ${iconSpan('eye')}Preview PDF
            </button>
            ${
              isReadOnly
                ? ''
                : `<button type="button" class="btn-compact" data-replace-doc="${docKind}">${iconSpan('upload')}Ganti File</button>`
            }
          </div>
        </div>
      `;
    } else if (isReadOnly) {
      host.innerHTML = `
        ${errorHtml}
        <div class="psn-dropzone is-readonly">
          <span class="psn-dropzone-icon">${iconSpan('filePdf')}</span>
          <span class="psn-dropzone-copy">
            <strong>Belum ada file PDF diunggah</strong>
          </span>
        </div>
      `;
    } else {
      const titleText = isNde
        ? 'Pilih atau seret PDF NDE Pelimpahan'
        : 'Pilih atau seret PDF Justifikasi Kebutuhan';
      host.innerHTML = `
        ${errorHtml}
        <button type="button" class="psn-dropzone" data-trigger-upload="${docKind}">
          <span class="psn-dropzone-icon">${iconSpan('upload')}</span>
          <span class="psn-dropzone-copy">
            <strong>${titleText}</strong>
            <span class="form-hint">Format .pdf, maks. 25 MB. Nomor surat ditarik otomatis.</span>
          </span>
        </button>
      `;
    }

    const triggerBtn = host.querySelector(`[data-trigger-upload="${docKind}"]`);
    if (triggerBtn && fileInput) {
      triggerBtn.addEventListener('click', () => fileInput.click());
      triggerBtn.addEventListener('dragover', (e) => {
        e.preventDefault();
        triggerBtn.classList.add('is-dragover');
      });
      triggerBtn.addEventListener('dragleave', () => triggerBtn.classList.remove('is-dragover'));
      triggerBtn.addEventListener('drop', (e) => {
        e.preventDefault();
        triggerBtn.classList.remove('is-dragover');
        const dropped = e.dataTransfer?.files?.[0];
        if (dropped) handleDocFileSelected(docKind, dropped);
      });
    }

    host.querySelector(`[data-replace-doc="${docKind}"]`)?.addEventListener('click', () => {
      fileInput?.click();
    });

    host.querySelector(`[data-preview-doc="${docKind}"]`)?.addEventListener('click', () => {
      if (!ds.buffer) return;
      revokeActivePreviewUrl();
      const blob = new Blob([ds.buffer], { type: 'application/pdf' });
      activePreviewUrl = URL.createObjectURL(blob);
      const label = isNde ? 'Preview NDE Pelimpahan' : 'Preview Justifikasi Kebutuhan';
      openUploadedPdfBlobModal({
        title: label,
        subtitle: ds.fileName || 'dokumen.pdf',
        url: activePreviewUrl,
        fileName: ds.fileName || 'dokumen.pdf',
        onClose: () => revokeActivePreviewUrl()
      });
    });
  };

  const handleDocFileSelected = async (docKind, file) => {
    if (!file) return;
    const isNde = docKind === 'nde';
    const ds = docState[docKind];
    const numInput = container.querySelector(isNde ? '#plm-nomor-nde' : '#plm-nomor-justifikasi');
    const check = validatePdfFile(file);
    if (!check.ok) {
      ds.error = check.error || 'File PDF tidak valid.';
      renderDocSlot(docKind);
      return;
    }

    ds.error = '';
    ds.loading = true;
    ds.fileName = file.name;
    ds.size = file.size;
    renderDocSlot(docKind);

    try {
      const buf = await file.arrayBuffer();
      if (thisGen !== renderGeneration) return;
      const result = await parsePelimpahanLetterPdf(buf, { docKind, fileName: file.name });
      if (thisGen !== renderGeneration) return;

      ds.buffer = buf;
      ds.dirty = true;
      ds.loading = false;

      if (isNde) {
        draft.ndeFileName = file.name;
      } else {
        draft.justifikasiFileName = file.name;
      }

      if (result.detected && result.nomorSurat) {
        if (isNde) {
          draft.nomorNdePelimpahan = result.nomorSurat;
        } else {
          draft.nomorJustifikasi = result.nomorSurat;
        }
        if (numInput) {
          numInput.value = result.nomorSurat;
          clearFieldInvalid(numInput);
        }
        ds.statusNote = 'Otomatis dari PDF';
        callbacks.showToast?.(`Nomor surat berhasil ditarik: ${result.nomorSurat}`);
      } else {
        ds.statusNote = 'Isi manual';
        if (result.isScanned) {
          ds.error = 'PDF terdeteksi berupa hasil scan/gambar tanpa teks. Silakan isi nomor surat secara manual di kolom bawah.';
        } else {
          ds.error = 'Nomor surat belum terdeteksi otomatis dari file ini. Silakan periksa atau isi nomor surat secara manual.';
        }
      }
      showFormError('');
      renderDocSlot(docKind);
    } catch (err) {
      if (thisGen !== renderGeneration) return;
      ds.loading = false;
      ds.buffer = null;
      ds.fileName = '';
      ds.size = 0;
      ds.statusNote = '';
      ds.error = err instanceof Error ? err.message : 'Gagal membaca file PDF.';
      renderDocSlot(docKind);
    }
  };

  container.querySelector('#plm-just-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) handleDocFileSelected('justifikasi', file);
  });

  container.querySelector('#plm-nde-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) handleDocFileSelected('nde', file);
  });

  const hydrateStoredDocs = async () => {
    if (!existing?.id) return;
    for (const docKind of ['justifikasi', 'nde']) {
      try {
        const entry = await getPelimpahanDocEntry(existing.id, docKind);
        if (thisGen !== renderGeneration) return;
        if (entry?.buffer) {
          docState[docKind].buffer = entry.buffer;
          docState[docKind].size = entry.size || entry.buffer.byteLength;
          if (!docState[docKind].fileName) {
            docState[docKind].fileName = entry.fileName || '';
          }
          renderDocSlot(docKind);
        }
      } catch {
        // Ignore IndexedDB unavailability.
      }
    }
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
        <h2 class="pen-section-title" id="plm-total-heading">Total Pekerjaan</h2>
        <span class="panel-meta">Menggunakan ${escapeHtml(draft.khsId)} (${escapeHtml(paket)})</span>
      </div>
      <div class="table-region" role="region" aria-labelledby="plm-total-heading" tabindex="0">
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
                    ${isReadOnly ? 'disabled' : ''}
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
                    ${isReadOnly ? 'disabled' : ''}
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
                      ${isReadOnly ? 'disabled' : ''}
                    />
                    <span>Material</span>
                  </label>
                </td>
                <td class="align-right">
                  ${
                    isReadOnly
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
                isReadOnly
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

            ${isReadOnly ? '' : renderBoqPastePanelHtml(lok.uid)}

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

    if (!isReadOnly) {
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
              ${isReadOnly ? 'disabled' : ''}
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
                ${isReadOnly ? 'disabled' : ''}
              />
            </td>
            <td class="tabular-nums" data-lok-pid>${escapeHtml(lok.pid || '-')}</td>
            <td data-lok-nama>${escapeHtml(lok.namaLop || '-')}</td>
            <td data-lok-site-id>${siteIdCellHtml}</td>
            <td class="align-right">
              ${
                isReadOnly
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
      if (!isReadOnly) {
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

  const syncPaketOptionsForSheet = (keepCurrentIfValid = true) => {
    if (!paketSelectEl) return;
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    const availablePakets =
      Array.isArray(sheet?.pakets) && sheet.pakets.length
        ? sheet.pakets
        : ['Paket-8', 'Paket-9', 'Paket-10', 'Paket-11', 'Paket-12'];
    if (!keepCurrentIfValid || !availablePakets.includes(draft.paket)) {
      draft.paket = getPaketForBranch(draft.branch, availablePakets);
    }
    paketSelectEl.innerHTML = buildPaketOptionsHtml(availablePakets, draft.paket);
    paketSelectEl.value = draft.paket;
  };

  const bindField = (selector, fieldKey, onAfter) => {
    const el = container.querySelector(selector);
    if (!el) return;
    const handler = () => {
      draft[fieldKey] = el.value;
      clearFieldInvalid(el);
      showFormError('');
      onAfter?.(el);
    };
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', handler);
  };

  bindField('#plm-id-arina', 'idArina', () => {
    const hasVal = Boolean(String(draft.idArina || '').trim());
    if (arinaBadgeEl) {
      arinaBadgeEl.textContent = hasVal ? 'ARINA' : 'NON ARINA';
      arinaBadgeEl.className = `badge ${hasVal ? 'badge-ok' : 'badge-neutral'}`;
    }
  });
  bindField('#plm-nama-pekerjaan', 'namaPekerjaan');
  bindField('#plm-skema', 'skema');
  bindField('#plm-jangka-waktu', 'jangkaWaktu');
  bindField('#plm-nomor-justifikasi', 'nomorJustifikasi', () => {
    if (String(draft.nomorJustifikasi || '').trim() && !docState.justifikasi.statusNote) {
      docState.justifikasi.statusNote = 'Isi manual';
      renderDocSlot('justifikasi');
    }
  });
  bindField('#plm-nomor-nde', 'nomorNdePelimpahan', () => {
    if (String(draft.nomorNdePelimpahan || '').trim() && !docState.nde.statusNote) {
      docState.nde.statusNote = 'Isi manual';
      renderDocSlot('nde');
    }
  });

  bindField('#plm-khs', 'khsId', () => {
    syncPaketOptionsForSheet(true);
    renderBoqCards();
  });

  bindField('#plm-branch', 'branch', () => {
    syncPaketOptionsForSheet(false);
    renderBoqCards();
  });

  bindField('#plm-paket', 'paket', () => {
    renderBoqCards();
  });

  container.querySelector('#plm-add-lokasi-btn')?.addEventListener('click', () => {
    const nextLok = createEmptyLokasi();
    draft.lokasi.push(nextLok);
    renderLokasiTable();
    lokasiHost
      .querySelector(`tr[data-lokasi-row="${CSS.escape(nextLok.uid)}"] [data-wbs-input]`)
      ?.focus();
  });

  if (!isReadOnly) {
    bindWbsPastePanel({
      sectionEl: container.querySelector('#plm-lokasi-section'),
      scopeId: 'plm',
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

    const boqImportHost = container.querySelector('#plm-boq-import-host');
    const boqImportInput = container.querySelector('#plm-boq-xlsx-input');
    const boqImportBadge = container.querySelector('#plm-boq-import-badge');
    const boqImportState = {
      fileName: '',
      size: 0,
      buffer: null,
      loading: false,
      error: '',
      parsed: null,
      boqSheetName: '',
      rekapanSheetName: '',
      includeHiddenSheets: false,
      mode: 'replace'
    };

    const runBoqImportParse = async () => {
      if (!boqImportState.buffer) return;
      boqImportState.loading = true;
      boqImportState.error = '';
      renderBoqImportSlot();
      try {
        const ctx = getActivePricingContext();
        const parsed = await parsePelimpahanBoqExcel(boqImportState.buffer, {
          fileName: boqImportState.fileName,
          khsSheet: ctx.sheet,
          pidIndex,
          boqSheetName: boqImportState.boqSheetName,
          rekapanSheetName: boqImportState.rekapanSheetName,
          usedWbsIndex: getUsedWbsIndex(),
          includeHiddenSheets: boqImportState.includeHiddenSheets
        });
        if (thisGen !== renderGeneration) return;
        boqImportState.loading = false;
        boqImportState.parsed = parsed;
        boqImportState.boqSheetName = parsed.selectedBoqSheet;
        boqImportState.rekapanSheetName = parsed.selectedRekapanSheet;
        renderBoqImportSlot();
      } catch (err) {
        if (thisGen !== renderGeneration) return;
        boqImportState.loading = false;
        boqImportState.parsed = null;
        boqImportState.error =
          err instanceof Error ? err.message : 'Gagal membaca file Excel BOQ Pelimpahan.';
        renderBoqImportSlot();
      }
    };

    const handleBoqExcelSelected = async (file) => {
      if (!file) return;
      const check = validateXlsxFile(file);
      if (!check.ok) {
        boqImportState.error = check.error || 'File Excel tidak valid.';
        renderBoqImportSlot();
        return;
      }
      boqImportState.fileName = file.name;
      boqImportState.size = file.size;
      boqImportState.boqSheetName = '';
      boqImportState.rekapanSheetName = '';
      boqImportState.error = '';
      boqImportState.loading = true;
      renderBoqImportSlot();

      try {
        const buf = await file.arrayBuffer();
        if (thisGen !== renderGeneration) return;
        boqImportState.buffer = buf;
        await runBoqImportParse();
      } catch (err) {
        if (thisGen !== renderGeneration) return;
        boqImportState.loading = false;
        boqImportState.buffer = null;
        boqImportState.parsed = null;
        boqImportState.error = err instanceof Error ? err.message : 'Gagal memuat file Excel.';
        renderBoqImportSlot();
      }
    };

    const renderBoqImportSlot = () => {
      if (!boqImportHost) return;
      if (boqImportBadge) {
        if (boqImportState.parsed) {
          boqImportBadge.hidden = false;
          boqImportBadge.className = 'badge badge-ok tabular-nums';
          boqImportBadge.textContent = `${boqImportState.parsed.stats.lopCount} LOP terdeteksi`;
        } else {
          boqImportBadge.hidden = true;
        }
      }

      const errHtml = boqImportState.error
        ? `<p class="psn-parse-error" role="alert">${iconSpan('alertTriangle')}<span>${escapeHtml(boqImportState.error)}</span></p>`
        : '';

      if (boqImportState.loading) {
        boqImportHost.innerHTML = `
          ${errHtml}
          <div class="psn-dropzone is-loading" aria-busy="true">
            <span class="psn-dropzone-icon">${iconSpan('fileSpreadsheet')}</span>
            <span class="psn-dropzone-copy">
              <strong>Membaca sheet BOQ TA MITRA &amp; REKAPAN...</strong>
              <span class="form-hint">${escapeHtml(boqImportState.fileName || 'boq.xlsx')}</span>
            </span>
          </div>
        `;
        return;
      }

      if (!boqImportState.buffer) {
        boqImportHost.innerHTML = `
          ${errHtml}
          <button type="button" class="psn-dropzone" data-trigger-boq-xlsx>
            <span class="psn-dropzone-icon">${iconSpan('upload')}</span>
            <span class="psn-dropzone-copy">
              <strong>Pilih atau seret file BOQ Pelimpahan (.xlsx)</strong>
              <span class="form-hint">Format .xlsx, maks. 25 MB. Data WBS, Designator, Kuantitas, dan Material akan dipratinjau sebelum diterapkan.</span>
            </span>
          </button>
        `;
        const trigger = boqImportHost.querySelector('[data-trigger-boq-xlsx]');
        if (trigger && boqImportInput) {
          trigger.addEventListener('click', () => boqImportInput.click());
          trigger.addEventListener('dragover', (e) => {
            e.preventDefault();
            trigger.classList.add('is-dragover');
          });
          trigger.addEventListener('dragleave', () => trigger.classList.remove('is-dragover'));
          trigger.addEventListener('drop', (e) => {
            e.preventDefault();
            trigger.classList.remove('is-dragover');
            const dropped = e.dataTransfer?.files?.[0];
            if (dropped) handleBoqExcelSelected(dropped);
          });
        }
        return;
      }

      const p = boqImportState.parsed;
      const sheetOpts = (p?.sheetNames || [])
        .map(
          (name) =>
            `<option value="${escapeHtml(name)}" ${name === boqImportState.boqSheetName ? 'selected' : ''}>${escapeHtml(name)}</option>`
        )
        .join('');
      const rekapanOpts = [
        `<option value="__NONE__" ${boqImportState.rekapanSheetName === '__NONE__' ? 'selected' : ''}>Tidak pakai sheet REKAPAN (ambil dari header BOQ)</option>`,
        ...(p?.sheetNames || []).map(
          (name) =>
            `<option value="${escapeHtml(name)}" ${name === boqImportState.rekapanSheetName ? 'selected' : ''}>${escapeHtml(name)}</option>`
        )
      ].join('');

      const warningsHtml =
        p && p.warnings.length
          ? `
            <div class="plm-boq-import-warn" role="status">
              ${iconSpan('alertTriangle')}
              <ul>${p.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
            </div>
          `
          : '';

      const hiddenToggleHtml =
        p && p.hiddenSheetCount > 0
          ? `
            <label class="plm-boq-hidden-toggle" for="plm-boq-include-hidden">
              <input
                type="checkbox"
                class="checkbox-native"
                id="plm-boq-include-hidden"
                ${boqImportState.includeHiddenSheets ? 'checked' : ''}
              />
              <span>Tampilkan ${p.hiddenSheetCount} sheet tersembunyi (hidden)</span>
            </label>
          `
          : '';

      const suggestionsList = Array.isArray(p?.suggestions) ? p.suggestions : [];
      const hitlHtml = suggestionsList.length
        ? `
          <div class="plm-hitl-box" role="region" aria-label="Saran koreksi designator dari Master KHS">
            <div class="plm-hitl-head">
              <span class="plm-hitl-title">Saran Koreksi Designator (${suggestionsList.length} item belum cocok KHS)</span>
              <button type="button" class="btn-compact btn-compact-accent" data-hitl-accept-all>
                Terima Semua Saran
              </button>
            </div>
            <div class="plm-hitl-list">
              ${suggestionsList
                .map(
                  (sg, sgIdx) => `
                    <div class="plm-hitl-item">
                      <div class="plm-hitl-item-copy">
                        <span class="tabular-nums"><strong>${escapeHtml(sg.original)}</strong> -> <strong>${escapeHtml(sg.suggested)}</strong></span>
                        <span class="form-hint tabular-nums">Kemiripan KHS: ${Math.round((Number(sg.similarity) || 0) * 100)}%</span>
                      </div>
                      <button type="button" class="btn-compact" data-hitl-accept-idx="${sgIdx}">
                        Terima Saran
                      </button>
                    </div>
                  `
                )
                .join('')}
            </div>
          </div>
        `
        : '';

      const previewHtml = p
        ? `
          <div class="plm-boq-import-sheets">
            <div class="form-field">
              <label class="form-label" for="plm-boq-sheet-sel">Sheet BOQ Mitra</label>
              <select id="plm-boq-sheet-sel" name="boqSheetSelect" class="form-select">${sheetOpts}</select>
            </div>
            <div class="form-field">
              <label class="form-label" for="plm-rekap-sheet-sel">Sheet REKAPAN (WBS)</label>
              <select id="plm-rekap-sheet-sel" name="rekapanSheetSelect" class="form-select">${rekapanOpts}</select>
            </div>
          </div>

          ${hiddenToggleHtml}

          <div class="boq-paste-chips">
            <span class="badge badge-neutral tabular-nums">${p.stats.lopCount} LOP</span>
            ${
              p.stats.skippedDropCount > 0
                ? `<span class="badge badge-neutral tabular-nums">${p.stats.skippedDropCount} DROP dilewati</span>`
                : ''
            }
            ${
              p.stats.conflictingLopCount > 0
                ? `<span class="badge badge-alert tabular-nums">${p.stats.conflictingLopCount} WBS sudah terpakai (dibatasi)</span>`
                : ''
            }
            <span class="badge badge-neutral tabular-nums">${p.stats.totalBoqRows} item BOQ</span>
            <span class="badge badge-ok tabular-nums">${p.stats.matchedBoqRows} cocok KHS</span>
            ${
              p.stats.unmatchedBoqRows > 0
                ? `<span class="badge badge-warn tabular-nums">${p.stats.unmatchedBoqRows} belum ada di KHS</span>`
                : ''
            }
            ${
              p.detectedPaket
                ? `<span class="badge badge-done tabular-nums">${escapeHtml(p.detectedPaket)}</span>`
                : ''
            }
            <span class="badge badge-done tabular-nums">Estimasi Rp ${formatNumber(p.stats.estimatedTotal)}</span>
          </div>

          ${warningsHtml}
          ${hitlHtml}

          <div class="boq-paste-table-wrap" role="status" aria-live="polite">
            <table class="pen-table boq-paste-table">
              <thead>
                <tr>
                  <th scope="col" style="width:40px;">No</th>
                  <th scope="col">WBS</th>
                  <th scope="col">PID</th>
                  <th scope="col">Nama LOP</th>
                  <th scope="col" class="align-right">Item BoQ</th>
                  <th scope="col" class="align-right">Estimasi Nilai</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                ${
                  p.lokasi.length
                    ? p.lokasi
                        .map((lok, idx) => {
                          const rowCls =
                            lok.usedConflict || lok.validationStatus === 'error'
                              ? 'boq-paste-row-err'
                              : lok.validationStatus === 'warning' || !lok.boq.length
                                ? 'boq-paste-row-warn'
                                : '';
                          const statusBadge = lok.usedConflict
                            ? '<span class="badge badge-alert">Terpakai</span>'
                            : lok.validationStatus === 'error'
                              ? '<span class="badge badge-alert">Error</span>'
                              : lok.validationStatus === 'warning' || !lok.boq.length
                                ? '<span class="badge badge-warn">Perlu Cek</span>'
                                : '<span class="badge badge-ok">Valid</span>';
                          const issueTitle =
                            Array.isArray(lok.issues) && lok.issues.length
                              ? lok.issues.map((it) => it.message).join(' | ')
                              : '';
                          return `
                            <tr class="${rowCls}" ${issueTitle ? `title="${escapeHtml(issueTitle)}"` : ''}>
                              <td class="tabular-nums">${idx + 1}</td>
                              <td class="tabular-nums">
                                ${escapeHtml(lok.wbs)}
                                ${
                                  lok.usedConflict
                                    ? `<div><span class="badge badge-alert suggest-badge-inline" title="${escapeHtml(lok.usedConflict.summaryText)}">Terpakai (${escapeHtml(lok.usedConflict.primaryId)})</span></div>`
                                    : ''
                                }
                              </td>
                              <td class="tabular-nums">${escapeHtml(lok.pid || '-')}</td>
                              <td>${escapeHtml(formatLopDisplayName(lok.namaLop, lok.siteId))}</td>
                              <td class="align-right tabular-nums">${lok.boq.length}</td>
                              <td class="align-right tabular-nums">${
                                p.stats.lopSubtotals[idx] > 0
                                  ? formatNumber(p.stats.lopSubtotals[idx])
                                  : '-'
                              }</td>
                              <td>${statusBadge}</td>
                            </tr>
                          `;
                        })
                        .join('')
                    : `<tr><td colspan="7" style="text-align:center;color:var(--ink-secondary);padding:14px;">Belum ada data LOP yang terbaca dari sheet terpilih.</td></tr>`
                }
              </tbody>
            </table>
          </div>

          <div class="boq-paste-options">
            <fieldset class="boq-paste-mode-fieldset">
              <legend class="sr-only">Mode penerapan data BOQ dari file Excel</legend>
              <label class="boq-paste-radio">
                <input type="radio" name="plm-boq-xlsx-mode" value="replace" ${boqImportState.mode === 'replace' ? 'checked' : ''} />
                <span>Ganti Lokasi &amp; BoQ saat ini</span>
              </label>
              <label class="boq-paste-radio">
                <input type="radio" name="plm-boq-xlsx-mode" value="append" ${boqImportState.mode === 'append' ? 'checked' : ''} />
                <span>Tambahkan ke Lokasi yang ada</span>
              </label>
            </fieldset>
          </div>

          <div class="boq-paste-actions">
            <button type="button" class="btn btn-primary" data-apply-boq-xlsx ${p.stats.allowedLopCount > 0 ? '' : 'disabled'}>
              Terapkan ke Form
            </button>
          </div>
        `
        : '';

      boqImportHost.innerHTML = `
        <div class="plm-boq-import-stack">
          ${errHtml}
          <div class="psn-file-chip">
            <div class="psn-file-chip-main">
              <span class="psn-file-chip-icon">${iconSpan('fileSpreadsheet')}</span>
              <div style="min-width:0;">
                <strong class="psn-file-chip-name">${escapeHtml(boqImportState.fileName)}</strong>
                <span class="form-hint tabular-nums">${escapeHtml(formatFileSize(boqImportState.size))}</span>
              </div>
            </div>
            <div class="psn-file-chip-actions">
              <button type="button" class="btn-compact" data-replace-boq-xlsx>${iconSpan('upload')}Ganti File</button>
              <button type="button" class="btn-compact" data-clear-boq-xlsx>${iconSpan('trash')}Hapus</button>
            </div>
          </div>
          ${previewHtml}
        </div>
      `;

      const acceptDesignatorSuggestions = (entriesToAccept) => {
        const parsed = boqImportState.parsed;
        if (!parsed || !Array.isArray(entriesToAccept) || !entriesToAccept.length) return;
        const replaceMap = new Map(
          entriesToAccept.map((s) => [String(s.original || '').toUpperCase(), s.suggested])
        );
        const ctx = getActivePricingContext();
        const paket = parsed.detectedPaket || ctx.paket;
        let replacedCount = 0;

        parsed.lokasi.forEach((lok) => {
          if (!Array.isArray(lok.boq)) return;
          lok.boq.forEach((row) => {
            const key = String(row.designator || '').toUpperCase();
            if (replaceMap.has(key)) {
              row.designator = replaceMap.get(key);
              row.matched = true;
              row.suggestedDesignator = '';
              row.similarity = 1;
              replacedCount += 1;
            }
          });
          lok.issues = (Array.isArray(lok.issues) ? lok.issues : []).filter(
            (iss) => !String(iss.message || '').includes('belum cocok dengan Master KHS')
          );
          const stillUnmatched = lok.boq.filter((r) => !r.matched).length;
          if (stillUnmatched > 0) {
            lok.issues.push({
              level: 'warning',
              message: `${stillUnmatched} designator belum cocok dengan Master KHS.`
            });
          }
          lok.validationStatus = lok.issues.some((x) => x.level === 'error')
            ? 'error'
            : lok.issues.some((x) => x.level === 'warning')
              ? 'warning'
              : 'valid';
        });

        parsed.suggestions = (parsed.suggestions || []).filter(
          (s) => !replaceMap.has(String(s.original || '').toUpperCase())
        );

        const totals = calculatePenetapanTotals(parsed.lokasi, ctx.khsIndex, paket);
        const totalBoqRows = parsed.lokasi.reduce((sum, l) => sum + l.boq.length, 0);
        const matchedBoqRows = parsed.lokasi.reduce(
          (sum, l) => sum + l.boq.filter((r) => r.matched).length,
          0
        );
        parsed.stats = {
          ...parsed.stats,
          totalBoqRows,
          matchedBoqRows,
          unmatchedBoqRows: totalBoqRows - matchedBoqRows,
          suggestionCount: parsed.suggestions.length,
          estimatedTotal: totals.total,
          estimatedGrandTotal: totals.grandTotal,
          lopSubtotals: totals.lops.map((l) => l.subtotal)
        };
        renderBoqImportSlot();
        callbacks.showToast?.(`${replacedCount} baris designator diperbarui sesuai saran Master KHS.`);
      };

      boqImportHost.querySelector('[data-replace-boq-xlsx]')?.addEventListener('click', () => {
        boqImportInput?.click();
      });
      boqImportHost.querySelector('[data-clear-boq-xlsx]')?.addEventListener('click', () => {
        boqImportState.fileName = '';
        boqImportState.size = 0;
        boqImportState.buffer = null;
        boqImportState.parsed = null;
        boqImportState.error = '';
        boqImportState.boqSheetName = '';
        boqImportState.rekapanSheetName = '';
        boqImportState.includeHiddenSheets = false;
        renderBoqImportSlot();
      });
      boqImportHost.querySelector('#plm-boq-sheet-sel')?.addEventListener('change', (e) => {
        boqImportState.boqSheetName = e.target.value;
        runBoqImportParse();
      });
      boqImportHost.querySelector('#plm-rekap-sheet-sel')?.addEventListener('change', (e) => {
        boqImportState.rekapanSheetName = e.target.value;
        runBoqImportParse();
      });
      boqImportHost.querySelector('#plm-boq-include-hidden')?.addEventListener('change', (e) => {
        boqImportState.includeHiddenSheets = Boolean(e.target.checked);
        boqImportState.boqSheetName = '';
        boqImportState.rekapanSheetName = '';
        runBoqImportParse();
      });
      boqImportHost.querySelector('[data-hitl-accept-all]')?.addEventListener('click', () => {
        acceptDesignatorSuggestions(boqImportState.parsed?.suggestions || []);
      });
      boqImportHost.querySelectorAll('[data-hitl-accept-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.hitlAcceptIdx);
          const sg = boqImportState.parsed?.suggestions?.[idx];
          if (sg) acceptDesignatorSuggestions([sg]);
        });
      });
      boqImportHost.querySelectorAll('input[name="plm-boq-xlsx-mode"]').forEach((radio) => {
        radio.addEventListener('change', () => {
          if (radio.checked) boqImportState.mode = radio.value;
        });
      });
      boqImportHost.querySelector('[data-apply-boq-xlsx]')?.addEventListener('click', () => {
        if (!boqImportState.parsed?.lokasi?.length) return;
        const usedIndex = getUsedWbsIndex();
        const allowedRaw = boqImportState.parsed.lokasi.filter((lok) => {
          const key = normalizeWbsKey(lok.wbs);
          return !(lok.usedConflict || (key && usedIndex.has(key)));
        });
        const skippedConflictCount = boqImportState.parsed.lokasi.length - allowedRaw.length;
        if (!allowedRaw.length) {
          callbacks.showToast?.('Seluruh WBS pada file Excel sudah pernah dibuat di dokumen OSP-FO lain.');
          return;
        }
        const incoming = allowedRaw.map((lok) => ({
          uid: uid('lok'),
          wbs: lok.wbs,
          pid: lok.pid === '-' ? '' : lok.pid,
          namaLop: lok.namaLop === '-' ? '' : lok.namaLop,
          siteId: String(lok.siteId || '').trim(),
          boq:
            Array.isArray(lok.boq) && lok.boq.length
              ? lok.boq.map((r) => ({
                  uid: uid('boq'),
                  designator: r.designator,
                  qty: r.qty,
                  useMaterial: Boolean(r.useMaterial)
                }))
              : [createEmptyBoqRow()]
        }));

        if (boqImportState.mode === 'replace') {
          draft.lokasi = incoming;
        } else {
          const hasOnlyBlank =
            draft.lokasi.length === 1 && !String(draft.lokasi[0].wbs || '').trim();
          if (hasOnlyBlank) {
            draft.lokasi = [];
          }
          const makeCompositeKey = (l) =>
            `${normalizeWbsKey(l.wbs)}::${normalizeSiteIdKey(l.siteId)}`;
          const existingKeys = new Set(
            draft.lokasi
              .filter((l) => String(l.wbs || '').trim() !== '')
              .map(makeCompositeKey)
          );
          for (const lok of incoming) {
            const key = makeCompositeKey(lok);
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);
            draft.lokasi.push(lok);
          }
        }

        const ctx = getActivePricingContext();
        const availablePakets = Array.isArray(ctx?.availablePakets) ? ctx.availablePakets : [];
        if (
          boqImportState.parsed.detectedPaket &&
          availablePakets.includes(boqImportState.parsed.detectedPaket)
        ) {
          draft.paket = boqImportState.parsed.detectedPaket;
          if (paketSelectEl) paketSelectEl.value = draft.paket;
        }

        const namaInput = container.querySelector('#plm-nama-pekerjaan');
        if (
          boqImportState.parsed.detectedProjectName &&
          !String(draft.namaPekerjaan || '').trim()
        ) {
          draft.namaPekerjaan = boqImportState.parsed.detectedProjectName;
          if (namaInput) {
            namaInput.value = draft.namaPekerjaan;
            clearFieldInvalid(namaInput);
          }
        }

        showFormError('');
        renderLokasiTable();
        renderBoqCards();
        const appliedBoqCount = allowedRaw.reduce(
          (sum, l) => sum + (Array.isArray(l.boq) ? l.boq.length : 0),
          0
        );
        const skipNote =
          skippedConflictCount > 0
            ? ` (${skippedConflictCount} WBS dibatasi karena sudah terpakai di dokumen lain)`
            : '';
        callbacks.showToast?.(
          `Berhasil menerapkan ${incoming.length} LOP (${appliedBoqCount} item BOQ) dari file Excel.${skipNote}`
        );
      });
    };

    boqImportInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) handleBoqExcelSelected(file);
    });

    renderBoqImportSlot();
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
    const idArina = String(draft.idArina || '').trim();
    const resolvedId = draft.id || nextPelimpahanId(state.pelimpahanList);
    return {
      id: resolvedId,
      idArina,
      isNonArina: !idArina,
      khsId: draft.khsId,
      branch: draft.branch,
      paket: ctx.paket,
      skema: draft.skema,
      namaPekerjaan: String(draft.namaPekerjaan || '').trim(),
      jangkaWaktu: Number.isFinite(durasi) && durasi > 0 ? Math.round(durasi) : 0,
      nomorJustifikasi: String(draft.nomorJustifikasi || '').trim(),
      nomorNdePelimpahan: String(draft.nomorNdePelimpahan || '').trim(),
      justifikasiFileName: docState.justifikasi.fileName || draft.justifikasiFileName || '',
      ndeFileName: docState.nde.fileName || draft.ndeFileName || '',
      nilaiTotal: calc.total,
      ppn: calc.ppn,
      grandTotal: calc.grandTotal,
      nilaiJaminan: calc.nilaiJaminan,
      status,
      lokasi: cleanedLokasi,
      createdAt: draft.createdAt || now,
      updatedAt: now,
      cancelledAt: draft.cancelledAt || null
    };
  };

  const persistDocsAndSave = async (status) => {
    const payload = buildPayload(status);
    if (docState.justifikasi.dirty && docState.justifikasi.buffer) {
      await savePelimpahanDocFile(payload.id, 'justifikasi', docState.justifikasi.buffer, {
        fileName: docState.justifikasi.fileName
      });
    }
    if (docState.nde.dirty && docState.nde.buffer) {
      await savePelimpahanDocFile(payload.id, 'nde', docState.nde.buffer, {
        fileName: docState.nde.fileName
      });
    }
    destroyPelimpahanFormResources();
    callbacks.onSavePelimpahan?.(payload);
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
      if (badLok && !isReadOnly) {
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
      if (cardEl && !isReadOnly) {
        const targetIdx = firstDup.rowIndices[1] ?? firstDup.rowIndices[0];
        cardEl.querySelector(`tr[data-boq-idx="${targetIdx}"] [data-des-input]`)?.focus();
      }
      return false;
    }
    return true;
  };

  container.querySelector('#plm-submit-btn')?.addEventListener('click', async () => {
    const requiredRules = [
      { id: '#plm-khs', msg: 'Periode KHS wajib dipilih.' },
      { id: '#plm-branch', msg: 'Branch wajib dipilih.' },
      { id: '#plm-paket', msg: 'Paket KHS wajib dipilih.' },
      { id: '#plm-nama-pekerjaan', msg: 'Nama pekerjaan wajib diisi.' },
      { id: '#plm-skema', msg: 'Skema wajib dipilih.' },
      { id: '#plm-jangka-waktu', msg: 'Jangka waktu pekerjaan minimal 1 hari.' },
      { id: '#plm-nomor-justifikasi', msg: 'Nomor surat Justifikasi Kebutuhan wajib diisi.' },
      { id: '#plm-nomor-nde', msg: 'Nomor surat NDE Pelimpahan wajib diisi.' }
    ];
    let firstInvalid = null;
    for (const rule of requiredRules) {
      const field = container.querySelector(rule.id);
      if (!field) continue;
      const val = String(field.value || '').trim();
      const bad =
        !val || (rule.id === '#plm-jangka-waktu' && (!Number.isFinite(Number(val)) || Number(val) < 1));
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

    if (!docState.justifikasi.fileName) {
      showFormError('Unggah file PDF Justifikasi Kebutuhan terlebih dahulu sebelum melakukan Submit.');
      container.querySelector('[data-trigger-upload="justifikasi"]')?.focus();
      return;
    }

    if (!docState.nde.fileName) {
      showFormError('Unggah file PDF NDE Pelimpahan terlebih dahulu sebelum melakukan Submit.');
      container.querySelector('[data-trigger-upload="nde"]')?.focus();
      return;
    }

    const filledLops = draft.lokasi.filter((l) => String(l.wbs || '').trim() !== '');
    if (!filledLops.length) {
      showFormError('Tambahkan minimal 1 ID WBS pada bagian Lokasi sebelum melakukan Submit.');
      lokasiHost.querySelector('[data-wbs-input]')?.focus();
      return;
    }

    const hasValidBoq = filledLops.some((l) =>
      (l.boq || []).some((r) => String(r.designator || '').trim() !== '' && Number(r.qty) > 0)
    );
    if (!hasValidBoq) {
      showFormError(
        'Tambahkan minimal 1 item BOQ dengan designator dan kuantitas lebih dari 0 sebelum melakukan Submit.'
      );
      const firstBoqTarget =
        boqHost.querySelector('[data-des-input]') || boqHost.querySelector('[data-qty-input]');
      firstBoqTarget?.focus();
      return;
    }

    if (!validateWbsAndBoqRules()) return;

    showFormError('');
    await persistDocsAndSave('Done');
  });

  container.querySelector('#plm-draft-btn')?.addEventListener('click', async () => {
    if (!validateWbsAndBoqRules()) return;
    showFormError('');
    await persistDocsAndSave('Draft Pelimpahan');
  });

  container.querySelector('#plm-back-btn')?.addEventListener('click', () => {
    destroyPelimpahanFormResources();
    callbacks.onBackToPelimpahanList?.();
  });

  container.querySelector('#plm-cancel-doc-btn')?.addEventListener('click', () => {
    if (!existing) return;
    openConfirmDeleteModal({
      title: 'Cancel Pelimpahan Mitra?',
      message: 'Apakah Anda yakin ingin membatalkan pengajuan pelimpahan mitra ini?',
      items: [
        {
          nama: `${existing.id} - ${formatArinaDisplay(existing.idArina)}`,
          kontrak: existing.namaPekerjaan || 'Tanpa nama pekerjaan'
        }
      ],
      confirmLabel: 'Ya, Cancel Pelimpahan',
      listAriaLabel: 'Detail pelimpahan yang akan dibatalkan',
      warningNote:
        'Data pelimpahan tidak akan dihapus. Statusnya akan berubah menjadi Cancel dan tetap tersimpan sebagai riwayat.',
      onConfirm: async () => {
        destroyPelimpahanFormResources();
        callbacks.onCancelPelimpahan?.(existing.id);
      }
    });
  });

  renderDocSlot('justifikasi');
  renderDocSlot('nde');
  renderLokasiTable();
  renderBoqCards();
  hydrateStoredDocs();
}
