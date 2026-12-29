import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import {
  createMitraRecord,
  deleteMitraDocument,
  deleteMitraRecords,
  detectAreaFromAddress,
  downloadMitraDocument,
  extractContractYear,
  formatFileSize,
  getDocumentObjectUrl,
  listMitraDocuments,
  mitraDocKeys,
  normalizeAmendments,
  saveMitraDocument,
  saveMitraOverride,
  validatePdfFile
} from '../utils/mitraStore.js';
import {
  formatValidityRange,
  getReimburseState,
  isReimburseEligible,
  removeKhsPeriodOverride,
  saveKhsPeriodDataset,
  saveKhsPeriodDates,
  saveReimburseState
} from '../utils/khsStore.js';
import {
  clearUploadedPidDataset,
  saveUploadedPidDataset
} from '../utils/pidStore.js';
import {
  buildPenetapanPdfFilename,
  downloadPenetapanPdf,
  generatePenetapanPdf
} from '../utils/penetapanPdf.js';
import {
  downloadKesanggupanPdf,
  generateKesanggupanPdf
} from '../utils/kesanggupanPdf.js';
import {
  downloadPesananPdf,
  generatePesananPdf
} from '../utils/pesananPdf.js';
import {
  downloadBaAbdPdf,
  downloadBautPdf,
  generateBaAbdPdf,
  generateBautPdf
} from '../utils/utAbdPdf.js';
import {
  downloadAktualPdfByType,
  generateAktualPdfByType
} from '../utils/aktualPdf.js';
import {
  computeUtAbdGrouping,
  resolveDeliveryDateIso
} from '../utils/utAbdStore.js';
import { formatOspFoId, normalizeUtAbdId } from '../utils/ospFoIds.js';
import {
  NAKER_CATEGORIES,
  createNakerRecord,
  deleteNakerRecords,
  formatPeriodRange,
  formatTanggalIndonesia,
  getPrimaryJabatan,
  normalizeJabatanList,
  resolvePenetapanSignatory,
  saveNakerOverride
} from '../utils/nakerStore.js';
import { parseKhsXlsxFile, parsePidXlsxFile } from '../utils/xlsxParser.js';
import { iconSpan } from './icons.js';

let modalEl = null;
let pdfModalEl = null;
let khsManagerModalEl = null;
let confirmModalEl = null;
let activeGeneratedPdfUrl = null;
let activePdfModalOnClose = null;
let activeModalSession = 0;

function revokeGeneratedPdfUrl() {
  if (activeGeneratedPdfUrl) {
    URL.revokeObjectURL(activeGeneratedPdfUrl);
    activeGeneratedPdfUrl = null;
  }
}

function installClosedByFallback(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (event) => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = isOutside(event);
  });
  dialog.addEventListener('pointerup', (event) => {
    if (dialog.getAttribute('closedby') !== 'any') return;
    if (pressedOutside && isOutside(event)) {
      dialog.close();
    }
  });
}

function getModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement('dialog');
  modalEl.id = 'app-detail-modal';
  modalEl.className = 'modal-dialog';
  modalEl.setAttribute('closedby', 'any');
  modalEl.setAttribute('aria-labelledby', 'modal-heading');
  modalEl.addEventListener('close', () => {
    modalEl.returnValue = '';
    modalEl.classList.remove('modal-dialog-wide');
    modalEl.setAttribute('closedby', 'any');
  });
  installClosedByFallback(modalEl);
  document.body.appendChild(modalEl);
  return modalEl;
}

function getPdfModal() {
  if (pdfModalEl) return pdfModalEl;
  pdfModalEl = document.createElement('dialog');
  pdfModalEl.id = 'pdf-preview-modal';
  pdfModalEl.className = 'modal-dialog modal-dialog-pdf';
  pdfModalEl.setAttribute('closedby', 'any');
  pdfModalEl.setAttribute('aria-labelledby', 'pdf-preview-heading');
  pdfModalEl.addEventListener('close', () => {
    pdfModalEl.returnValue = '';
    const frame = pdfModalEl.querySelector('.pdf-viewer-frame');
    if (frame) frame.src = 'about:blank';
    revokeGeneratedPdfUrl();
    if (typeof activePdfModalOnClose === 'function') {
      const fn = activePdfModalOnClose;
      activePdfModalOnClose = null;
      fn();
    }
  });
  installClosedByFallback(pdfModalEl);
  document.body.appendChild(pdfModalEl);
  return pdfModalEl;
}

function getConfirmModal() {
  if (confirmModalEl) return confirmModalEl;
  confirmModalEl = document.createElement('dialog');
  confirmModalEl.id = 'confirm-delete-modal';
  confirmModalEl.className = 'modal-dialog modal-dialog-confirm';
  confirmModalEl.setAttribute('role', 'alertdialog');
  confirmModalEl.setAttribute('closedby', 'closerequest');
  confirmModalEl.setAttribute('aria-labelledby', 'confirm-delete-heading');
  confirmModalEl.setAttribute('aria-describedby', 'confirm-delete-desc');
  confirmModalEl.addEventListener('close', () => {
    confirmModalEl.returnValue = '';
  });
  installClosedByFallback(confirmModalEl);
  document.body.appendChild(confirmModalEl);
  return confirmModalEl;
}

export function openConfirmDeleteModal({
  title = 'Hapus Data Mitra?',
  message = 'Apakah Anda yakin ingin menghapus data mitra ini?',
  items = [],
  confirmLabel = 'Ya, Hapus',
  warningNote = 'Tindakan ini akan menghapus data mitra beserta dokumen PDF terkait dan tidak dapat dibatalkan.',
  listAriaLabel = 'Daftar mitra yang akan dihapus',
  onConfirm
}) {
  const dialog = getConfirmModal();
  const visibleItems = items.slice(0, 5);
  const overflowCount = Math.max(0, items.length - visibleItems.length);
  const listHtml = items.length
    ? `
      <div class="confirm-item-list" aria-label="${escapeHtml(listAriaLabel)}">
        ${visibleItems
          .map(
            (entry) => `
              <div class="confirm-item-entry">
                <span class="confirm-item-name">${escapeHtml(entry.nama || '-')}</span>
                <span class="confirm-item-meta">${escapeHtml(entry.kontrak || 'Tanpa nomor kontrak')}</span>
              </div>
            `
          )
          .join('')}
        ${
          overflowCount > 0
            ? `<span class="confirm-item-more">dan ${overflowCount} mitra lainnya</span>`
            : ''
        }
      </div>
    `
    : '';

  dialog.innerHTML = `
    <div class="modal-header">
      <div class="confirm-header-title">
        <span class="confirm-icon-badge">${iconSpan('alertTriangle')}</span>
        <h1 id="confirm-delete-heading" class="modal-title">${escapeHtml(title)}</h1>
      </div>
      <form method="dialog">
        <button type="submit" value="cancel" class="icon-btn" aria-label="Tutup konfirmasi">
          ${iconSpan('close')}
        </button>
      </form>
    </div>
    <div class="modal-body">
      <p id="confirm-delete-desc" class="confirm-message">${escapeHtml(message)}</p>
      ${listHtml}
      <p class="confirm-warning-note">
        ${escapeHtml(warningNote)}
      </p>
    </div>
    <div class="modal-footer">
      <div class="modal-footer-split">
        <button type="button" class="btn btn-secondary" id="confirm-delete-cancel-btn" autofocus>Batal</button>
        <button type="button" class="btn btn-danger" id="confirm-delete-ok-btn">
          ${iconSpan('trash')}${escapeHtml(confirmLabel)}
        </button>
      </div>
    </div>
  `;

  const cancelBtn = dialog.querySelector('#confirm-delete-cancel-btn');
  const confirmBtn = dialog.querySelector('#confirm-delete-ok-btn');

  cancelBtn?.addEventListener('click', () => {
    dialog.close('cancel');
  });

  confirmBtn?.addEventListener('click', async () => {
    if (confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    try {
      await onConfirm?.();
    } finally {
      if (dialog.open) dialog.close('confirm');
    }
  });

  if (!dialog.open) {
    dialog.showModal();
  }
  cancelBtn?.focus();
}

let pinDeleteModalEl = null;

function getPinDeleteModal() {
  if (pinDeleteModalEl) return pinDeleteModalEl;
  pinDeleteModalEl = document.createElement('dialog');
  pinDeleteModalEl.id = 'pin-delete-modal';
  pinDeleteModalEl.className = 'modal-dialog modal-dialog-confirm';
  pinDeleteModalEl.setAttribute('closedby', 'closerequest');
  pinDeleteModalEl.setAttribute('aria-labelledby', 'pin-delete-heading');
  pinDeleteModalEl.setAttribute('aria-describedby', 'pin-delete-desc');
  pinDeleteModalEl.addEventListener('close', () => {
    pinDeleteModalEl.returnValue = '';
  });
  installClosedByFallback(pinDeleteModalEl);
  document.body.appendChild(pinDeleteModalEl);
  return pinDeleteModalEl;
}

export function openPinDeleteModal({
  title = 'Hapus Pekerjaan?',
  message = 'Pekerjaan ini beserta seluruh data terkait di setiap halaman list akan dihapus permanen.',
  jobTitle = '-',
  mitra = '-',
  affectedEntries = [],
  expectedPin = '1608',
  onConfirm
} = {}) {
  const dialog = getPinDeleteModal();
  const affectedHtml = affectedEntries.length
    ? `
      <div class="confirm-item-list pin-affected-list" aria-label="Daftar data lintas halaman yang akan dihapus">
        ${affectedEntries
          .map(
            (entry) => `
              <div class="confirm-item-entry">
                <span class="confirm-item-name">${escapeHtml(entry.stage)} ${escapeHtml(entry.id)}</span>
                <span class="confirm-item-meta">${escapeHtml(entry.status || '-')}</span>
              </div>
            `
          )
          .join('')}
      </div>
    `
    : '';

  dialog.innerHTML = `
    <div class="modal-header">
      <div class="confirm-header-title">
        <span class="confirm-icon-badge">${iconSpan('alertTriangle')}</span>
        <h1 id="pin-delete-heading" class="modal-title">${escapeHtml(title)}</h1>
      </div>
      <form method="dialog">
        <button type="submit" value="cancel" class="icon-btn" aria-label="Tutup dialog hapus">
          ${iconSpan('close')}
        </button>
      </form>
    </div>
    <form id="pin-delete-form" novalidate>
      <div class="modal-body">
        <p id="pin-delete-desc" class="confirm-message">${escapeHtml(message)}</p>
        <div class="pin-job-summary">
          <div class="pin-job-name">${escapeHtml(jobTitle || '-')}</div>
          ${mitra && mitra !== '-' ? `<div class="pin-job-meta">Mitra: ${escapeHtml(mitra)}</div>` : ''}
        </div>
        ${affectedHtml}
        <div class="pin-delete-field">
          <label class="form-label" for="pin-delete-input">Masukkan Sandi 4 Digit <span class="form-required" aria-hidden="true">*</span></label>
          <div class="pin-delete-input-wrap">
            <input
              id="pin-delete-input"
              name="deletePin"
              type="password"
              inputmode="numeric"
              pattern="\\d{4}"
              maxlength="4"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              enterkeyhint="done"
              placeholder="4 digit sandi"
              class="form-input pin-delete-input tabular-nums"
              required
              aria-invalid="false"
              aria-describedby="pin-delete-hint pin-delete-err"
              autofocus
            />
            <button
              type="button"
              id="pin-delete-toggle-vis"
              class="pin-delete-toggle"
              aria-pressed="false"
              aria-label="Tampilkan sandi"
            >
              ${iconSpan('eye')}
            </button>
          </div>
          <span id="pin-delete-hint" class="form-hint">Penghapusan memerlukan verifikasi 4 digit sandi. Tindakan ini tidak dapat dibatalkan.</span>
          <span id="pin-delete-err" class="field-error-msg" role="alert"></span>
        </div>
      </div>
      <div class="modal-footer">
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="pin-delete-cancel-btn">Batal</button>
          <button type="submit" class="btn btn-danger" id="pin-delete-submit-btn">
            ${iconSpan('trash')}Hapus Permanen
          </button>
        </div>
      </div>
    </form>
  `;

  const form = dialog.querySelector('#pin-delete-form');
  const pinInput = dialog.querySelector('#pin-delete-input');
  const errEl = dialog.querySelector('#pin-delete-err');
  const toggleBtn = dialog.querySelector('#pin-delete-toggle-vis');
  const cancelBtn = dialog.querySelector('#pin-delete-cancel-btn');
  const submitBtn = dialog.querySelector('#pin-delete-submit-btn');

  const clearErr = () => {
    if (pinInput) {
      pinInput.classList.remove('is-invalid');
      pinInput.setAttribute('aria-invalid', 'false');
    }
    if (errEl) errEl.textContent = '';
  };

  const setErr = (msg) => {
    if (pinInput) {
      pinInput.classList.add('is-invalid');
      pinInput.setAttribute('aria-invalid', 'true');
    }
    if (errEl) errEl.textContent = msg;
  };

  toggleBtn?.addEventListener('click', () => {
    if (!pinInput) return;
    const isHidden = pinInput.type === 'password';
    pinInput.type = isHidden ? 'text' : 'password';
    toggleBtn.setAttribute('aria-pressed', String(isHidden));
    toggleBtn.setAttribute('aria-label', isHidden ? 'Sembunyikan sandi' : 'Tampilkan sandi');
    pinInput.focus();
  });

  pinInput?.addEventListener('input', () => {
    clearErr();
  });

  cancelBtn?.addEventListener('click', () => {
    dialog.close('cancel');
  });

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const raw = String(pinInput?.value || '').trim();
    if (!/^\d{4}$/.test(raw)) {
      setErr('Masukkan 4 digit sandi untuk menghapus pekerjaan.');
      pinInput?.focus();
      return;
    }
    if (raw !== String(expectedPin)) {
      setErr('Sandi salah. Penghapusan tidak dapat dilanjutkan.');
      pinInput?.focus();
      pinInput?.select();
      return;
    }
    if (submitBtn) submitBtn.disabled = true;
    if (cancelBtn) cancelBtn.disabled = true;
    if (pinInput) pinInput.disabled = true;
    try {
      await onConfirm?.();
      if (dialog.open) dialog.close('confirm');
    } catch (err) {
      if (submitBtn) submitBtn.disabled = false;
      if (cancelBtn) cancelBtn.disabled = false;
      if (pinInput) pinInput.disabled = false;
      setErr(err?.message || 'Gagal menghapus pekerjaan. Silakan coba lagi.');
      pinInput?.focus();
    }
  });

  if (!dialog.open) {
    dialog.showModal();
  }
  pinInput?.focus();
}

function renderAndOpen({ title, subtitle, badgeHtml = '', bodyHtml, footerHtml = '', wide = false, closedBy = 'any', onMount }) {
  activeModalSession += 1;
  const session = activeModalSession;
  const dialog = getModal();
  dialog.classList.toggle('modal-dialog-wide', wide);
  dialog.setAttribute('closedby', closedBy);
  dialog.innerHTML = `
    <div class="modal-header">
      <div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h1 id="modal-heading" class="modal-title">${escapeHtml(title)}</h1>
          ${badgeHtml}
        </div>
        ${subtitle ? `<p class="modal-subtitle">${escapeHtml(subtitle)}</p>` : ''}
      </div>
      <form method="dialog">
        <button type="submit" value="close" class="icon-btn" aria-label="Tutup dialog" autofocus>
          ${iconSpan('close')}
        </button>
      </form>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    <div class="modal-footer">${footerHtml}</div>
  `;
  if (typeof onMount === 'function') {
    onMount(dialog);
  }
  if (!dialog.open) {
    dialog.showModal();
  }
  return session;
}

export function openPdfPreviewModal(doc, onError) {
  activePdfModalOnClose = null;
  revokeGeneratedPdfUrl();
  const blobUrl = getDocumentObjectUrl(doc);
  if (!blobUrl) {
    onError?.('File PDF tidak dapat dibuka untuk preview.');
    return;
  }

  const dialog = getPdfModal();
  dialog.innerHTML = `
    <div class="modal-header">
      <div style="min-width:0;">
        <h1 id="pdf-preview-heading" class="modal-title">Preview PDF: ${escapeHtml(doc.label)}</h1>
        <p class="modal-subtitle">${escapeHtml(doc.fileName)} (${escapeHtml(formatFileSize(doc.fileSize))})</p>
      </div>
      <div class="pdf-header-actions">
        <button type="button" class="btn-compact" id="pdf-modal-download-btn">
          ${iconSpan('download')}Download PDF
        </button>
        <a class="btn-compact btn-compact-accent" href="${blobUrl}" target="_blank" rel="noopener">
          ${iconSpan('externalLink')}Tab Baru
        </a>
        <form method="dialog">
          <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
            ${iconSpan('close')}
          </button>
        </form>
      </div>
    </div>
    <div class="pdf-viewer-body">
      <iframe
        class="pdf-viewer-frame"
        src="${blobUrl}"
        title="Preview dokumen ${escapeHtml(doc.fileName)}"
        width="100%"
        height="640"
      ></iframe>
      <p class="pdf-viewer-fallback">
        Jika browser tidak menampilkan pratinjau PDF di dalam jendela ini, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
      </p>
    </div>
  `;

  dialog.querySelector('#pdf-modal-download-btn')?.addEventListener('click', () => {
    downloadMitraDocument(doc);
  });

  if (!dialog.open) {
    dialog.showModal();
  }
}

function renderDocActionButtons(doc, key, label, compactMode = false) {
  if (!doc) {
    return `
      <button type="button" class="btn-compact btn-compact-accent" data-doc-upload="${escapeHtml(key)}" data-doc-label="${escapeHtml(label)}">
        ${iconSpan('upload')}Upload PDF
      </button>
    `;
  }
  const metaHtml = compactMode
    ? `<span class="amd-doc-name" title="${escapeHtml(doc.fileName)}">${escapeHtml(doc.fileName)} (${escapeHtml(formatFileSize(doc.fileSize))})</span>`
    : '';
  const actions = `
    <div class="amd-doc-actions">
      <button type="button" class="btn-compact btn-compact-accent" data-doc-preview="${escapeHtml(key)}">
        ${iconSpan('eye')}Preview
      </button>
      <button type="button" class="btn-compact" data-doc-download="${escapeHtml(key)}">
        ${iconSpan('download')}Download
      </button>
      <button type="button" class="btn-compact" data-doc-upload="${escapeHtml(key)}" data-doc-label="${escapeHtml(label)}">
        ${iconSpan('upload')}Ganti
      </button>
      <button type="button" class="btn-compact btn-danger-ghost" data-doc-delete="${escapeHtml(key)}" aria-label="Hapus PDF ${escapeHtml(label)}">
        ${iconSpan('trash')}Hapus
      </button>
    </div>
  `;
  return compactMode ? `<div class="amd-doc-stack">${metaHtml}${actions}</div>` : actions;
}

function linkFieldError(field, shown) {
  const errId = field.dataset.error;
  if (!errId) return;
  const ids = (field.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errId);
  if (shown) ids.push(errId);
  if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
  else field.removeAttribute('aria-describedby');
}

function setFieldInvalid(field, msg) {
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  const errEl = field.dataset.error ? document.getElementById(field.dataset.error) : null;
  if (errEl && msg) errEl.textContent = msg;
  linkFieldError(field, true);
}

function clearFieldInvalid(field) {
  field.classList.remove('is-invalid');
  field.setAttribute('aria-invalid', 'false');
  linkFieldError(field, false);
}

function validateFormField(field) {
  const isEmpty = !field.value.trim();
  if (field.required && isEmpty) {
    setFieldInvalid(field, field.dataset.requiredMsg || 'Kolom ini wajib diisi.');
    return false;
  }
  clearFieldInvalid(field);
  return true;
}

export function openMitraDetailModal(initialMitra, options = {}) {
  const opts = typeof options === 'function' ? { onToast: options } : options;
  const { onToast, onMitraUpdated, onMitraDeleted } = opts;

  let currentMitra = {
    ...initialMitra,
    amandemen: normalizeAmendments(initialMitra.amandemen)
  };
  let docsMap = new Map();
  let feedback = null;
  let mode = 'view';
  let draftAmendments = [];
  let pendingUpload = null;
  let focusNewAmendment = false;
  let fileInputEl = null;

  const ensureFileInput = (dialog) => {
    fileInputEl = document.createElement('input');
    fileInputEl.type = 'file';
    fileInputEl.accept = 'application/pdf,.pdf';
    fileInputEl.className = 'sr-only';
    fileInputEl.tabIndex = -1;
    fileInputEl.setAttribute('aria-label', 'Pilih file PDF untuk diunggah');
    fileInputEl.addEventListener('change', async () => {
      const file = fileInputEl.files?.[0];
      const target = pendingUpload;
      fileInputEl.value = '';
      pendingUpload = null;
      if (!file || !target) return;

      const check = validatePdfFile(file);
      if (!check.ok) {
        feedback = { type: 'error', text: check.error };
        renderView(dialog);
        return;
      }

      const { record, persisted } = await saveMitraDocument({
        mitraId: currentMitra.id,
        key: target.key,
        label: target.label,
        file
      });
      docsMap.set(target.key, record);
      feedback = {
        type: 'ok',
        text: persisted
          ? `PDF "${record.fileName}" berhasil diunggah untuk ${target.label}.`
          : `PDF "${record.fileName}" siap digunakan di sesi ini (penyimpanan lokal browser terbatas).`
      };
      renderView(dialog);
    });
    dialog.appendChild(fileInputEl);
  };

  const renderFeedbackHtml = () => {
    if (!feedback) return '';
    const cls = feedback.type === 'error' ? 'is-error' : 'is-ok';
    const icon = feedback.type === 'error' ? '' : iconSpan('check');
    return `<div class="modal-feedback-bar ${cls}" role="status" aria-live="polite">${icon}<span>${escapeHtml(feedback.text)}</span></div>`;
  };

  const renderView = (dialog) => {
    mode = 'view';
    const keys = mitraDocKeys(currentMitra.id);
    const kontrakDoc = docsMap.get(keys.kontrak) || null;
    const sbujkDoc = docsMap.get(keys.sbujk) || null;
    const badgeClass = currentMitra.status === 'Active' ? 'badge-ok' : 'badge-warn';

    const amandemenRows = currentMitra.amandemen.length
      ? currentMitra.amandemen
          .map((amd) => {
            const amdKey = keys.amd(amd.docId);
            const amdDoc = docsMap.get(amdKey) || null;
            return `
              <tr>
                <td class="tabular-nums">AMD ${amd.ke}</td>
                <td class="tabular-nums">${escapeHtml(amd.nomor || '-')}</td>
                <td>${escapeHtml(amd.tanggal || '-')}</td>
                <td class="amd-doc-cell">
                  ${renderDocActionButtons(amdDoc, amdKey, `Amandemen ${amd.ke}`, true)}
                </td>
              </tr>
            `;
          })
          .join('')
      : `
        <tr>
          <td colspan="4" style="color:var(--ink-secondary);">Tidak ada data amandemen KHS. Klik "Tambah Amandemen" untuk menambahkan.</td>
        </tr>
      `;

    const mainDocsHtml = [
      { key: keys.kontrak, title: 'Kontrak Induk (PDF)', doc: kontrakDoc, fallback: 'Belum ada file PDF kontrak induk.' },
      { key: keys.sbujk, title: 'Dokumen SBUJK (PDF)', doc: sbujkDoc, fallback: 'Belum ada file PDF SBUJK.' }
    ]
      .map(
        (entry) => `
          <div class="doc-row">
            <div class="doc-info">
              ${iconSpan('filePdf')}
              <div class="doc-text">
                <span class="doc-title">${escapeHtml(entry.title)}</span>
                <span class="doc-meta">${
                  entry.doc
                    ? `${escapeHtml(entry.doc.fileName)} (${escapeHtml(formatFileSize(entry.doc.fileSize))})`
                    : escapeHtml(entry.fallback)
                }</span>
              </div>
            </div>
            <div class="doc-actions">
              ${renderDocActionButtons(entry.doc, entry.key, entry.title, false)}
            </div>
          </div>
        `
      )
      .join('');

    renderAndOpen({
      title: currentMitra.nama,
      subtitle: `${currentMitra.jenisKontrak} - ${currentMitra.area}${currentMitra.kota ? ` (${currentMitra.kota})` : ''}`,
      badgeHtml: `<span class="badge ${badgeClass}">${escapeHtml(currentMitra.status)}</span>`,
      wide: true,
      closedBy: 'any',
      bodyHtml: `
        ${renderFeedbackHtml()}
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-label">Nomor Kontrak Induk</span>
            <span class="detail-value tabular-nums">${escapeHtml(currentMitra.kontrak || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Tanggal Kontrak</span>
            <span class="detail-value">${escapeHtml(currentMitra.tanggalKontrak || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Nama Pimpinan</span>
            <span class="detail-value">${escapeHtml(currentMitra.pimpinan || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Jabatan Pimpinan</span>
            <span class="detail-value">${escapeHtml(currentMitra.jabatan || '-')}</span>
          </div>
          <div class="detail-field span-2">
            <span class="detail-label">Alamat Lengkap</span>
            <span class="detail-value">${escapeHtml(currentMitra.alamat || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Klasifikasi SBUJK</span>
            <span class="detail-value">${escapeHtml(currentMitra.klasifikasiSbujk || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Masa Akhir SBUJK</span>
            <span class="detail-value">${escapeHtml(currentMitra.masaAkhirSbujk || '-')}</span>
          </div>
        </div>

        <section aria-labelledby="mitra-docs-heading">
          <div class="section-header-inline">
            <h2 class="detail-section-title" id="mitra-docs-heading">Dokumen Kontrak &amp; SBUJK</h2>
            <span class="form-hint">Format PDF, maks. 25 MB (disimpan lokal di browser)</span>
          </div>
          <div class="doc-list">${mainDocsHtml}</div>
        </section>

        <section aria-labelledby="mitra-amd-heading">
          <div class="section-header-inline">
            <h2 class="detail-section-title" id="mitra-amd-heading">Riwayat Amandemen KHS (${currentMitra.amandemen.length})</h2>
            <button type="button" class="btn-compact btn-compact-accent" id="quick-add-amd-btn">
              ${iconSpan('plus')}Tambah Amandemen
            </button>
          </div>
          <div class="table-region" role="region" aria-labelledby="mitra-amd-heading" tabindex="0">
            <table class="mini-table">
              <thead>
                <tr>
                  <th scope="col">Tahap</th>
                  <th scope="col">Nomor Amandemen</th>
                  <th scope="col">Tanggal</th>
                  <th scope="col">Dokumen PDF</th>
                </tr>
              </thead>
              <tbody>${amandemenRows}</tbody>
            </table>
          </div>
        </section>
      `,
      footerHtml: `
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="edit-mitra-btn">${iconSpan('edit')}Edit</button>
          ${
            currentMitra.kontrak
              ? `<button type="button" class="btn btn-primary" id="copy-kontrak-btn">${iconSpan('copy')}Salin No. Kontrak</button>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
          </form>
        </div>
      `,
      onMount: (dlg) => {
        ensureFileInput(dlg);

        dlg.querySelector('#edit-mitra-btn')?.addEventListener('click', () => {
          feedback = null;
          draftAmendments = currentMitra.amandemen.map((a) => ({ ...a }));
          focusNewAmendment = false;
          renderEdit(dlg);
        });

        dlg.querySelector('#quick-add-amd-btn')?.addEventListener('click', () => {
          feedback = null;
          draftAmendments = [
            ...currentMitra.amandemen.map((a) => ({ ...a })),
            {
              ke: currentMitra.amandemen.length + 1,
              docId: `amd-${Date.now()}`,
              nomor: '',
              tanggal: ''
            }
          ];
          focusNewAmendment = true;
          renderEdit(dlg);
        });

        const copyBtn = dlg.querySelector('#copy-kontrak-btn');
        copyBtn?.addEventListener('click', async () => {
          const original = copyBtn.innerHTML;
          try {
            await navigator.clipboard.writeText(currentMitra.kontrak);
            copyBtn.innerHTML = `${iconSpan('check')}No. Kontrak Tersalin`;
          } catch {
            copyBtn.textContent = 'Gagal Menyalin';
          }
          window.setTimeout(() => {
            if (document.body.contains(copyBtn)) copyBtn.innerHTML = original;
          }, 2200);
        });

        dlg.querySelectorAll('[data-doc-upload]').forEach((btn) => {
          btn.addEventListener('click', () => {
            pendingUpload = {
              key: btn.dataset.docUpload,
              label: btn.dataset.docLabel
            };
            fileInputEl?.click();
          });
        });

        dlg.querySelectorAll('[data-doc-preview]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const doc = docsMap.get(btn.dataset.docPreview);
            if (!doc) return;
            openPdfPreviewModal(doc, (msg) => {
              feedback = { type: 'error', text: msg };
              renderView(dlg);
            });
          });
        });

        dlg.querySelectorAll('[data-doc-download]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const doc = docsMap.get(btn.dataset.docDownload);
            if (!doc) return;
            downloadMitraDocument(doc);
            feedback = { type: 'ok', text: `Mengunduh "${doc.fileName}".` };
            renderView(dlg);
          });
        });

        dlg.querySelectorAll('[data-doc-delete]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const key = btn.dataset.docDelete;
            const doc = docsMap.get(key);
            if (!doc) return;
            await deleteMitraDocument(key);
            docsMap.delete(key);
            feedback = { type: 'ok', text: `PDF "${doc.fileName}" dihapus dari ${doc.label}.` };
            renderView(dlg);
          });
        });
      }
    });
  };

  const renderEdit = (dialog, formValues = null) => {
    mode = 'edit';
    const values = formValues || {
      nama: currentMitra.nama,
      status: currentMitra.status,
      pimpinan: currentMitra.pimpinan || '',
      jabatan: currentMitra.jabatan || '',
      alamat: currentMitra.alamat || '',
      klasifikasiSbujk: currentMitra.klasifikasiSbujk || '',
      masaAkhirSbujk: currentMitra.masaAkhirSbujk || '',
      kontrak: currentMitra.kontrak || '',
      tanggalKontrak: currentMitra.tanggalKontrak || ''
    };

    const amdRowsHtml = draftAmendments.length
      ? draftAmendments
          .map(
            (amd, idx) => `
              <div class="amd-edit-row" data-amd-index="${idx}">
                <span class="amd-edit-stage tabular-nums">AMD ${idx + 1}</span>
                <div class="form-field">
                  <label class="form-label" for="amd-nomor-${idx}">Nomor Amandemen <span class="form-required" aria-hidden="true">*</span></label>
                  <input
                    id="amd-nomor-${idx}"
                    class="form-input tabular-nums"
                    type="text"
                    name="amd_nomor"
                    value="${escapeHtml(amd.nomor)}"
                    required
                    aria-invalid="false"
                    data-error="amd-nomor-err-${idx}"
                    data-required-msg="Nomor amandemen wajib diisi (atau hapus baris ini)."
                    autocorrect="off"
                    spellcheck="false"
                  />
                  <span id="amd-nomor-err-${idx}" class="field-error-msg"></span>
                </div>
                <div class="form-field">
                  <label class="form-label" for="amd-tanggal-${idx}">Tanggal Amandemen</label>
                  <input
                    id="amd-tanggal-${idx}"
                    class="form-input"
                    type="text"
                    name="amd_tanggal"
                    value="${escapeHtml(amd.tanggal === '-' ? '' : amd.tanggal)}"
                    placeholder="Contoh: 1 September 2026"
                  />
                </div>
                <button type="button" class="btn-compact btn-danger-ghost" data-remove-amd="${idx}" aria-label="Hapus Amandemen ${idx + 1}">
                  ${iconSpan('trash')}Hapus
                </button>
              </div>
            `
          )
          .join('')
      : `<p class="form-hint">Belum ada amandemen. Klik tombol di bawah jika amandemen baru telah terbit.</p>`;

    renderAndOpen({
      title: `Edit: ${currentMitra.nama}`,
      subtitle: 'Perubahan tersimpan lokal di browser untuk prototype ini.',
      wide: true,
      closedBy: 'none',
      bodyHtml: `
        ${renderFeedbackHtml()}
        <form id="mitra-edit-form" novalidate aria-labelledby="modal-heading">
          <div class="edit-form-grid">
            <div class="form-field">
              <label class="form-label" for="edit-nama">Nama Mitra <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="edit-nama"
                name="nama"
                class="form-input"
                type="text"
                value="${escapeHtml(values.nama)}"
                required
                aria-invalid="false"
                data-error="edit-nama-err"
                data-required-msg="Nama mitra wajib diisi."
              />
              <span id="edit-nama-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-status">Status Mitra</label>
              <select id="edit-status" name="status" class="form-select">
                <option value="Active" ${values.status === 'Active' ? 'selected' : ''}>Active</option>
                <option value="Non Active" ${values.status === 'Non Active' ? 'selected' : ''}>Non Active</option>
              </select>
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-pimpinan">Nama Pimpinan</label>
              <input
                id="edit-pimpinan"
                name="pimpinan"
                class="form-input"
                type="text"
                value="${escapeHtml(values.pimpinan)}"
                placeholder="Nama lengkap pimpinan"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-jabatan">Jabatan Pimpinan</label>
              <input
                id="edit-jabatan"
                name="jabatan"
                class="form-input"
                type="text"
                value="${escapeHtml(values.jabatan)}"
                placeholder="Contoh: DIREKTUR UTAMA"
              />
            </div>

            <div class="form-field span-2">
              <label class="form-label" for="edit-alamat">Alamat Lengkap <span class="form-required" aria-hidden="true">*</span></label>
              <textarea
                id="edit-alamat"
                name="alamat"
                class="form-textarea"
                required
                autocomplete="street-address"
                aria-invalid="false"
                data-error="edit-alamat-err"
                data-required-msg="Alamat lengkap wajib diisi."
              >${escapeHtml(values.alamat)}</textarea>
              <span id="edit-alamat-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-sbujk-klas">Klasifikasi SBUJK</label>
              <input
                id="edit-sbujk-klas"
                name="klasifikasiSbujk"
                class="form-input"
                type="text"
                value="${escapeHtml(values.klasifikasiSbujk)}"
                placeholder="Contoh: SP014 - Jasa Pelaksana Telekomunikasi"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-sbujk-masa">Masa Akhir SBUJK</label>
              <input
                id="edit-sbujk-masa"
                name="masaAkhirSbujk"
                class="form-input"
                type="text"
                value="${escapeHtml(values.masaAkhirSbujk)}"
                placeholder="Contoh: 31 Desember 2028"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-kontrak">Nomor Kontrak Induk <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="edit-kontrak"
                name="kontrak"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(values.kontrak)}"
                required
                aria-invalid="false"
                data-error="edit-kontrak-err"
                data-required-msg="Nomor kontrak induk wajib diisi."
                autocorrect="off"
                spellcheck="false"
              />
              <span id="edit-kontrak-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="edit-tgl-kontrak">Tanggal Kontrak</label>
              <input
                id="edit-tgl-kontrak"
                name="tanggalKontrak"
                class="form-input"
                type="text"
                value="${escapeHtml(values.tanggalKontrak)}"
                placeholder="Contoh: 10 Januari 2022"
              />
            </div>
          </div>

          <fieldset class="edit-fieldset" style="margin-top:20px;">
            <legend class="edit-legend">Amandemen Kontrak KHS (${draftAmendments.length})</legend>
            <div class="amd-edit-list">${amdRowsHtml}</div>
            <div>
              <button type="button" class="btn-compact btn-compact-accent" id="add-amd-row-btn">
                ${iconSpan('plus')}Tambah Amandemen Baru
              </button>
            </div>
          </fieldset>
        </form>
      `,
      footerHtml: `
        <div class="modal-footer-between">
          <button type="button" class="btn btn-danger" id="delete-mitra-in-edit-btn">
            ${iconSpan('trash')}Hapus Mitra
          </button>
          <div class="modal-footer-group">
            <button type="button" class="btn btn-secondary" id="cancel-edit-btn">Batal</button>
            <button type="submit" form="mitra-edit-form" class="btn btn-primary" id="save-mitra-btn">
              ${iconSpan('check')}Simpan Perubahan
            </button>
          </div>
        </div>
      `,
      onMount: (dlg) => {
        const form = dlg.querySelector('#mitra-edit-form');
        const readDraft = () => ({
          nama: form.querySelector('#edit-nama').value,
          status: form.querySelector('#edit-status').value,
          pimpinan: form.querySelector('#edit-pimpinan').value,
          jabatan: form.querySelector('#edit-jabatan').value,
          alamat: form.querySelector('#edit-alamat').value,
          klasifikasiSbujk: form.querySelector('#edit-sbujk-klas').value,
          masaAkhirSbujk: form.querySelector('#edit-sbujk-masa').value,
          kontrak: form.querySelector('#edit-kontrak').value,
          tanggalKontrak: form.querySelector('#edit-tgl-kontrak').value
        });

        const syncDraftAmendments = () => {
          form.querySelectorAll('.amd-edit-row').forEach((row) => {
            const idx = Number(row.dataset.amdIndex);
            if (!draftAmendments[idx]) return;
            draftAmendments[idx].nomor = row.querySelector('[name="amd_nomor"]').value;
            draftAmendments[idx].tanggal = row.querySelector('[name="amd_tanggal"]').value;
          });
        };

        form.querySelectorAll('input[required], textarea[required]').forEach((field) => {
          field.addEventListener('blur', () => validateFormField(field));
          field.addEventListener('input', () => {
            if (field.classList.contains('is-invalid')) validateFormField(field);
          });
        });

        dlg.querySelector('#cancel-edit-btn')?.addEventListener('click', () => {
          feedback = null;
          renderView(dlg);
        });

        dlg.querySelector('#delete-mitra-in-edit-btn')?.addEventListener('click', () => {
          openConfirmDeleteModal({
            title: 'Hapus Data Mitra?',
            message: 'Apakah Anda yakin ingin menghapus mitra ini dari daftar?',
            items: [{ nama: currentMitra.nama, kontrak: currentMitra.kontrak }],
            confirmLabel: 'Ya, Hapus Mitra',
            onConfirm: async () => {
              await deleteMitraRecords([currentMitra.id]);
              if (dlg.open) dlg.close();
              onMitraDeleted?.([currentMitra.id], [currentMitra.nama]);
            }
          });
        });

        dlg.querySelector('#add-amd-row-btn')?.addEventListener('click', () => {
          syncDraftAmendments();
          const savedForm = readDraft();
          draftAmendments.push({
            ke: draftAmendments.length + 1,
            docId: `amd-${Date.now()}-${draftAmendments.length + 1}`,
            nomor: '',
            tanggal: ''
          });
          focusNewAmendment = true;
          renderEdit(dlg, savedForm);
        });

        dlg.querySelectorAll('[data-remove-amd]').forEach((btn) => {
          btn.addEventListener('click', () => {
            syncDraftAmendments();
            const savedForm = readDraft();
            const idx = Number(btn.dataset.removeAmd);
            draftAmendments.splice(idx, 1);
            focusNewAmendment = false;
            renderEdit(dlg, savedForm);
          });
        });

        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const requiredFields = [...form.querySelectorAll('input[required], textarea[required]')];
          let firstInvalid = null;
          for (const field of requiredFields) {
            const ok = validateFormField(field);
            if (!ok && !firstInvalid) firstInvalid = field;
          }
          if (firstInvalid) {
            firstInvalid.focus();
            return;
          }

          syncDraftAmendments();
          const formVals = readDraft();
          const nextKontrak = formVals.kontrak.trim();
          const nextTanggal = formVals.tanggalKontrak.trim();
          const nextAlamat = formVals.alamat.trim();
          const nextYear = extractContractYear(nextTanggal, nextKontrak, currentMitra.tahunKontrak);

          const previousNama = currentMitra.nama;
          currentMitra = {
            ...currentMitra,
            nama: formVals.nama.trim(),
            status: formVals.status === 'Non Active' ? 'Non Active' : 'Active',
            pimpinan: formVals.pimpinan.trim() || null,
            jabatan: formVals.jabatan.trim() || null,
            alamat: nextAlamat,
            area: detectAreaFromAddress(nextAlamat, currentMitra.area),
            klasifikasiSbujk: formVals.klasifikasiSbujk.trim() || null,
            masaAkhirSbujk: formVals.masaAkhirSbujk.trim() || null,
            kontrak: nextKontrak,
            tanggalKontrak: nextTanggal,
            tahunKontrak: nextYear,
            batchKontrak: `${currentMitra.jenisKontrak} - ${nextYear}`,
            amandemen: normalizeAmendments(draftAmendments)
          };

          const { persisted } = saveMitraOverride(currentMitra);
          onMitraUpdated?.(currentMitra, previousNama);
          feedback = {
            type: 'ok',
            text: persisted
              ? 'Perubahan data mitra berhasil disimpan.'
              : 'Perubahan diterapkan untuk sesi ini (penyimpanan lokal browser terbatas).'
          };
          renderView(dlg);
        });

        if (focusNewAmendment && draftAmendments.length > 0) {
          focusNewAmendment = false;
          const lastInput = dlg.querySelector(`#amd-nomor-${draftAmendments.length - 1}`);
          if (lastInput) lastInput.focus();
        }
      }
    });
  };

  const dialog = getModal();
  renderView(dialog);
  const sessionAtOpen = activeModalSession;

  listMitraDocuments(currentMitra.id).then((loadedDocs) => {
    docsMap = loadedDocs;
    if (sessionAtOpen === activeModalSession && dialog.open && mode === 'view') {
      renderView(dialog);
    }
  });
}

export function openAddMitraModal({ existingItems = [], areas = [], onMitraCreated } = {}) {
  let draftAmendments = [];
  let focusNewAmendment = false;
  const uniqueAreas = [...new Set(areas.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  const areaDatalistHtml = uniqueAreas
    .map((area) => `<option value="${escapeHtml(area)}"></option>`)
    .join('');

  const renderForm = (formValues = null) => {
    const values = formValues || {
      nama: '',
      status: 'Active',
      jenisKontrak: 'OSP_FO',
      area: '',
      pimpinan: '',
      jabatan: '',
      alamat: '',
      klasifikasiSbujk: '',
      masaAkhirSbujk: '',
      kontrak: '',
      tanggalKontrak: ''
    };

    const amdRowsHtml = draftAmendments.length
      ? draftAmendments
          .map(
            (amd, idx) => `
              <div class="amd-edit-row" data-amd-index="${idx}">
                <span class="amd-edit-stage tabular-nums">AMD ${idx + 1}</span>
                <div class="form-field">
                  <label class="form-label" for="add-amd-nomor-${idx}">Nomor Amandemen <span class="form-required" aria-hidden="true">*</span></label>
                  <input
                    id="add-amd-nomor-${idx}"
                    class="form-input tabular-nums"
                    type="text"
                    name="amd_nomor"
                    value="${escapeHtml(amd.nomor)}"
                    required
                    aria-invalid="false"
                    data-error="add-amd-nomor-err-${idx}"
                    data-required-msg="Nomor amandemen wajib diisi (atau hapus baris ini)."
                    autocorrect="off"
                    spellcheck="false"
                  />
                  <span id="add-amd-nomor-err-${idx}" class="field-error-msg"></span>
                </div>
                <div class="form-field">
                  <label class="form-label" for="add-amd-tanggal-${idx}">Tanggal Amandemen</label>
                  <input
                    id="add-amd-tanggal-${idx}"
                    class="form-input"
                    type="text"
                    name="amd_tanggal"
                    value="${escapeHtml(amd.tanggal)}"
                    placeholder="Contoh: 1 September 2026"
                  />
                </div>
                <button type="button" class="btn-compact btn-danger-ghost" data-remove-add-amd="${idx}" aria-label="Hapus Amandemen ${idx + 1}">
                  ${iconSpan('trash')}Hapus
                </button>
              </div>
            `
          )
          .join('')
      : `<p class="form-hint">Opsional. Tambahkan bila mitra sudah memiliki amandemen kontrak.</p>`;

    renderAndOpen({
      title: 'Tambah Mitra Baru',
      subtitle: 'Lengkapi informasi mitra kerja baru. Data tersimpan lokal di browser untuk prototype ini.',
      wide: true,
      closedBy: 'none',
      bodyHtml: `
        <form id="mitra-add-form" novalidate aria-labelledby="modal-heading">
          <div class="edit-form-grid">
            <div class="form-field">
              <label class="form-label" for="add-nama">Nama Mitra <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="add-nama"
                name="nama"
                class="form-input"
                type="text"
                value="${escapeHtml(values.nama)}"
                placeholder="Contoh: PT. NUSANTARA FIBER MANDIRI"
                required
                aria-invalid="false"
                data-error="add-nama-err"
                data-required-msg="Nama mitra wajib diisi."
              />
              <span id="add-nama-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-status">Status Mitra</label>
              <select id="add-status" name="status" class="form-select">
                <option value="Active" ${values.status === 'Active' ? 'selected' : ''}>Active</option>
                <option value="Non Active" ${values.status === 'Non Active' ? 'selected' : ''}>Non Active</option>
              </select>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-jenis-kontrak">Jenis Kontrak</label>
              <input
                id="add-jenis-kontrak"
                name="jenisKontrak"
                class="form-input"
                type="text"
                list="add-jenis-list"
                value="${escapeHtml(values.jenisKontrak)}"
                placeholder="OSP_FO"
              />
              <datalist id="add-jenis-list">
                <option value="OSP_FO"></option>
              </datalist>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-area">Area / Provinsi</label>
              <input
                id="add-area"
                name="area"
                class="form-input"
                type="text"
                list="add-area-list"
                value="${escapeHtml(values.area)}"
                placeholder="Otomatis dari alamat jika kosong"
              />
              <datalist id="add-area-list">${areaDatalistHtml}</datalist>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-pimpinan">Nama Pimpinan</label>
              <input
                id="add-pimpinan"
                name="pimpinan"
                class="form-input"
                type="text"
                value="${escapeHtml(values.pimpinan)}"
                placeholder="Nama lengkap pimpinan"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="add-jabatan">Jabatan Pimpinan</label>
              <input
                id="add-jabatan"
                name="jabatan"
                class="form-input"
                type="text"
                value="${escapeHtml(values.jabatan)}"
                placeholder="Contoh: DIREKTUR UTAMA"
              />
            </div>

            <div class="form-field span-2">
              <label class="form-label" for="add-alamat">Alamat Lengkap <span class="form-required" aria-hidden="true">*</span></label>
              <textarea
                id="add-alamat"
                name="alamat"
                class="form-textarea"
                required
                autocomplete="street-address"
                placeholder="Contoh: JL. PETTARANI NO. 10, MAKASSAR, SULAWESI SELATAN"
                aria-invalid="false"
                data-error="add-alamat-err"
                data-required-msg="Alamat lengkap wajib diisi."
              >${escapeHtml(values.alamat)}</textarea>
              <span id="add-alamat-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-sbujk-klas">Klasifikasi SBUJK</label>
              <input
                id="add-sbujk-klas"
                name="klasifikasiSbujk"
                class="form-input"
                type="text"
                value="${escapeHtml(values.klasifikasiSbujk)}"
                placeholder="Contoh: SP014 - Jasa Pelaksana Telekomunikasi"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="add-sbujk-masa">Masa Akhir SBUJK</label>
              <input
                id="add-sbujk-masa"
                name="masaAkhirSbujk"
                class="form-input"
                type="text"
                value="${escapeHtml(values.masaAkhirSbujk)}"
                placeholder="Contoh: 31 Desember 2028"
              />
            </div>

            <div class="form-field">
              <label class="form-label" for="add-kontrak">Nomor Kontrak Induk <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="add-kontrak"
                name="kontrak"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(values.kontrak)}"
                placeholder="Contoh: 00999/HK.810/TA-370000/12-2026"
                required
                aria-invalid="false"
                data-error="add-kontrak-err"
                data-required-msg="Nomor kontrak induk wajib diisi."
                autocorrect="off"
                spellcheck="false"
              />
              <span id="add-kontrak-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="add-tgl-kontrak">Tanggal Kontrak</label>
              <input
                id="add-tgl-kontrak"
                name="tanggalKontrak"
                class="form-input"
                type="text"
                value="${escapeHtml(values.tanggalKontrak)}"
                placeholder="Contoh: 25 Desember 2026"
              />
            </div>
          </div>

          <fieldset class="edit-fieldset" style="margin-top:20px;">
            <legend class="edit-legend">Amandemen Kontrak KHS (${draftAmendments.length})</legend>
            <div class="amd-edit-list">${amdRowsHtml}</div>
            <div>
              <button type="button" class="btn-compact btn-compact-accent" id="add-new-amd-row-btn">
                ${iconSpan('plus')}Tambah Amandemen Baru
              </button>
            </div>
          </fieldset>
        </form>
      `,
      footerHtml: `
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="cancel-add-mitra-btn">Batal</button>
          <button type="submit" form="mitra-add-form" class="btn btn-primary" id="submit-add-mitra-btn">
            ${iconSpan('plus')}Simpan Mitra
          </button>
        </div>
      `,
      onMount: (dlg) => {
        const form = dlg.querySelector('#mitra-add-form');
        const readDraft = () => ({
          nama: form.querySelector('#add-nama').value,
          status: form.querySelector('#add-status').value,
          jenisKontrak: form.querySelector('#add-jenis-kontrak').value,
          area: form.querySelector('#add-area').value,
          pimpinan: form.querySelector('#add-pimpinan').value,
          jabatan: form.querySelector('#add-jabatan').value,
          alamat: form.querySelector('#add-alamat').value,
          klasifikasiSbujk: form.querySelector('#add-sbujk-klas').value,
          masaAkhirSbujk: form.querySelector('#add-sbujk-masa').value,
          kontrak: form.querySelector('#add-kontrak').value,
          tanggalKontrak: form.querySelector('#add-tgl-kontrak').value
        });

        const syncDraftAmendments = () => {
          form.querySelectorAll('.amd-edit-row').forEach((row) => {
            const idx = Number(row.dataset.amdIndex);
            if (!draftAmendments[idx]) return;
            draftAmendments[idx].nomor = row.querySelector('[name="amd_nomor"]').value;
            draftAmendments[idx].tanggal = row.querySelector('[name="amd_tanggal"]').value;
          });
        };

        form.querySelectorAll('input[required], textarea[required]').forEach((field) => {
          field.addEventListener('blur', () => validateFormField(field));
          field.addEventListener('input', () => {
            if (field.classList.contains('is-invalid')) validateFormField(field);
          });
        });

        dlg.querySelector('#cancel-add-mitra-btn')?.addEventListener('click', () => {
          if (dlg.open) dlg.close();
        });

        dlg.querySelector('#add-new-amd-row-btn')?.addEventListener('click', () => {
          syncDraftAmendments();
          const savedForm = readDraft();
          draftAmendments.push({
            ke: draftAmendments.length + 1,
            docId: `amd-${Date.now()}-${draftAmendments.length + 1}`,
            nomor: '',
            tanggal: ''
          });
          focusNewAmendment = true;
          renderForm(savedForm);
        });

        dlg.querySelectorAll('[data-remove-add-amd]').forEach((btn) => {
          btn.addEventListener('click', () => {
            syncDraftAmendments();
            const savedForm = readDraft();
            const idx = Number(btn.dataset.removeAddAmd);
            draftAmendments.splice(idx, 1);
            focusNewAmendment = false;
            renderForm(savedForm);
          });
        });

        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const requiredFields = [...form.querySelectorAll('input[required], textarea[required]')];
          let firstInvalid = null;
          for (const field of requiredFields) {
            const ok = validateFormField(field);
            if (!ok && !firstInvalid) firstInvalid = field;
          }
          if (firstInvalid) {
            firstInvalid.focus();
            return;
          }

          syncDraftAmendments();
          const valuesNow = readDraft();
          const { record, persisted } = createMitraRecord(
            {
              ...valuesNow,
              amandemen: draftAmendments
            },
            existingItems
          );
          if (dlg.open) dlg.close();
          onMitraCreated?.(record, persisted);
        });

        if (focusNewAmendment && draftAmendments.length > 0) {
          focusNewAmendment = false;
          dlg.querySelector(`#add-amd-nomor-${draftAmendments.length - 1}`)?.focus();
        } else {
          dlg.querySelector('#add-nama')?.focus();
        }
      }
    });
  };

  renderForm();
}

function parseDigitsOnly(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

export function openKhsDetailModal({ item, activeSheet, activePaket, allSheets, paketMeta, onKhsUpdated }) {
  const eligible = isReimburseEligible(item, activePaket);
  let reimburseState = eligible
    ? getReimburseState(activeSheet.id, item.id, activePaket)
    : { reimburse: false, jasa: null };
  let detailFeedback = null;

  const renderDetail = () => {
    const activePrice = item.prices[activePaket] || { material: null, jasa: null };
    const matUnit = activePrice.material ?? 0;
    const jasaUnit = eligible
      ? (reimburseState.reimburse && reimburseState.jasa ? reimburseState.jasa : 0)
      : (activePrice.jasa ?? 0);

    const paketRows = activeSheet.pakets
      .map((paket) => {
        const p = item.prices[paket] || { material: null, jasa: null };
        const highlight = paket === activePaket ? 'is-highlighted' : '';
        return `
          <tr class="${highlight}">
            <td>${escapeHtml(paket)}${paket === activePaket ? ' (Aktif)' : ''}</td>
            <td>${escapeHtml(paketMeta[paket] || '-')}</td>
            <td class="align-right tabular-nums">${p.material !== null ? formatNumber(p.material) : '-'}</td>
            <td class="align-right tabular-nums">${p.jasa !== null ? formatNumber(p.jasa) : '-'}</td>
          </tr>
        `;
      })
      .join('');

    const desKey = item.designator.trim().toLowerCase();
    const historyRows = allSheets
      .map((sheet) => {
        const match = sheet.items.find(
          (candidate) => candidate.designator.trim().toLowerCase() === desKey
        );
        if (!match) return null;
        const p = match.prices[activePaket] || match.prices['Paket-9'] || { material: null, jasa: null };
        const isCurrent = sheet.id === activeSheet.id;
        return `
          <tr class="${isCurrent ? 'is-highlighted' : ''}">
            <td>${escapeHtml(sheet.label)}${isCurrent ? ' (Aktif)' : ''}</td>
            <td>${escapeHtml(match.satuan)}</td>
            <td class="align-right tabular-nums">${p.material !== null ? formatNumber(p.material) : '-'}</td>
            <td class="align-right tabular-nums">${p.jasa !== null ? formatNumber(p.jasa) : '-'}</td>
          </tr>
        `;
      })
      .filter(Boolean)
      .join('');

    const reimburseBadge = reimburseState.reimburse
      ? `<span class="badge badge-ok">Reimburse: Harga Jasa dapat diedit</span>`
      : `<span class="badge badge-neutral">Non Reimburse: Harga Jasa terkunci</span>`;

    const reimburseSectionHtml = eligible
      ? `
        <section class="reimburse-box" aria-labelledby="reimburse-heading">
          <div class="reimburse-header">
            <label class="reimburse-check-label" for="khs-reimburse-check">
              <input
                type="checkbox"
                id="khs-reimburse-check"
                class="checkbox-native"
                ${reimburseState.reimburse ? 'checked' : ''}
              />
              <span id="reimburse-heading">Reimburse</span>
            </label>
            <span id="reimburse-status-badge">${reimburseBadge}</span>
          </div>
          <div class="reimburse-controls">
            <div class="form-field">
              <label class="form-label" for="khs-reimburse-jasa-input">Harga Jasa (Rp)</label>
              <input
                id="khs-reimburse-jasa-input"
                class="form-input tabular-nums"
                type="text"
                inputmode="numeric"
                value="${reimburseState.jasa !== null ? formatNumber(reimburseState.jasa) : ''}"
                placeholder="Contoh: 15000000"
                ${reimburseState.reimburse ? '' : 'disabled'}
                aria-invalid="false"
                data-error="khs-reimburse-err"
                autocorrect="off"
                spellcheck="false"
              />
              <span id="khs-reimburse-err" class="field-error-msg"></span>
            </div>
            <button
              type="button"
              class="btn btn-primary"
              id="khs-reimburse-save-btn"
              ${reimburseState.reimburse ? '' : 'disabled'}
            >
              ${iconSpan('check')}Simpan Harga Jasa
            </button>
          </div>
          <p class="form-hint">
            Opsi ini muncul karena item SITAC / Perizinan / Preliminary tidak memiliki harga satuan default. Centang <strong>Reimburse</strong> untuk membuka pengeditan Harga Jasa pada ${escapeHtml(activePaket)}.
          </p>
        </section>
      `
      : '';

    const feedbackHtml = detailFeedback
      ? `<div class="modal-feedback-bar ${detailFeedback.type === 'error' ? 'is-error' : 'is-ok'}" role="status" aria-live="polite">${detailFeedback.type === 'ok' ? iconSpan('check') : ''}<span>${escapeHtml(detailFeedback.text)}</span></div>`
      : '';

    renderAndOpen({
      title: item.designator,
      subtitle: `${activeSheet.label} - ${activePaket} (${item.jenis})`,
      badgeHtml: `<span class="badge badge-ok">${escapeHtml(item.satuan)}</span>`,
      bodyHtml: `
        ${feedbackHtml}
        <div class="detail-grid">
          <div class="detail-field span-2">
            <span class="detail-label">Uraian Pekerjaan</span>
            <span class="detail-value">${escapeHtml(item.uraian)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Designator Material</span>
            <span class="detail-value tabular-nums">${escapeHtml(item.designatorMaterial || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Designator Jasa</span>
            <span class="detail-value tabular-nums">${escapeHtml(item.designatorJasa || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Pekerjaan</span>
            <span class="detail-value">${escapeHtml(item.jenis || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Keterangan QA</span>
            <span class="detail-value">${escapeHtml(item.qa || '-')}</span>
          </div>
        </div>

        ${reimburseSectionHtml}

        <section class="boq-calc-box" aria-label="Simulasi Estimasi BOQ">
          <h2 class="detail-section-title" style="margin-bottom:0;">Simulasi Estimasi BOQ (${escapeHtml(activePaket)})</h2>
          <div class="boq-calc-row">
            <label class="boq-input-label" for="boq-qty-input">
              Volume (${escapeHtml(item.satuan)})
              <input id="boq-qty-input" class="boq-qty-input" type="number" min="0" step="1" value="1" />
            </label>
            <span class="panel-meta" id="boq-unit-meta">Harga satuan: Material ${formatRupiah(activePrice.material)} | Jasa ${formatRupiah(eligible ? (reimburseState.reimburse ? reimburseState.jasa : null) : activePrice.jasa)}</span>
          </div>
          <div class="boq-summary-grid">
            <div class="boq-stat">
              <span class="boq-stat-label">Subtotal Material</span>
              <span class="boq-stat-value tabular-nums" id="boq-mat-total">${formatRupiah(matUnit)}</span>
            </div>
            <div class="boq-stat">
              <span class="boq-stat-label">Subtotal Jasa</span>
              <span class="boq-stat-value tabular-nums" id="boq-jasa-total">${formatRupiah(jasaUnit)}</span>
            </div>
            <div class="boq-stat is-total">
              <span class="boq-stat-label">Total Estimasi</span>
              <span class="boq-stat-value tabular-nums" id="boq-grand-total">${formatRupiah(matUnit + jasaUnit)}</span>
            </div>
          </div>
        </section>

        <div>
          <h2 class="detail-section-title">Perbandingan Harga Antar Paket (${escapeHtml(activeSheet.shortLabel)})</h2>
          <div class="table-region" role="region" aria-label="Perbandingan harga antar paket" tabindex="0">
            <table class="mini-table">
              <thead>
                <tr>
                  <th scope="col">Paket</th>
                  <th scope="col">Wilayah</th>
                  <th scope="col" class="align-right">Harga Material</th>
                  <th scope="col" class="align-right">Harga Jasa</th>
                </tr>
              </thead>
              <tbody>${paketRows}</tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 class="detail-section-title">Riwayat Harga Antar Periode KHS (${escapeHtml(activePaket)})</h2>
          <div class="table-region" role="region" aria-label="Riwayat harga antar periode KHS" tabindex="0">
            <table class="mini-table">
              <thead>
                <tr>
                  <th scope="col">Periode KHS</th>
                  <th scope="col">Satuan</th>
                  <th scope="col" class="align-right">Harga Material</th>
                  <th scope="col" class="align-right">Harga Jasa</th>
                </tr>
              </thead>
              <tbody>${historyRows || '<tr><td colspan="4">Tidak ditemukan di periode lain.</td></tr>'}</tbody>
            </table>
          </div>
        </div>
      `,
      footerHtml: `
        <form method="dialog">
          <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
        </form>
      `,
      onMount: (dialog) => {
        const qtyInput = dialog.querySelector('#boq-qty-input');
        const matTotalEl = dialog.querySelector('#boq-mat-total');
        const jasaTotalEl = dialog.querySelector('#boq-jasa-total');
        const grandTotalEl = dialog.querySelector('#boq-grand-total');
        const boqUnitMeta = dialog.querySelector('#boq-unit-meta');
        let liveJasaUnit = jasaUnit;

        const updateTotals = () => {
          const raw = Number(qtyInput?.value ?? 1);
          const qty = Number.isFinite(raw) && raw >= 0 ? raw : 0;
          const mSum = matUnit * qty;
          const jSum = liveJasaUnit * qty;
          matTotalEl.textContent = formatRupiah(mSum);
          jasaTotalEl.textContent = formatRupiah(jSum);
          grandTotalEl.textContent = formatRupiah(mSum + jSum);
          if (boqUnitMeta) {
            boqUnitMeta.textContent = `Harga satuan: Material ${formatRupiah(activePrice.material)} | Jasa ${formatRupiah(liveJasaUnit > 0 ? liveJasaUnit : null)}`;
          }
        };

        qtyInput?.addEventListener('input', updateTotals);

        if (!eligible) return;
        const checkbox = dialog.querySelector('#khs-reimburse-check');
        const jasaInput = dialog.querySelector('#khs-reimburse-jasa-input');
        const saveBtn = dialog.querySelector('#khs-reimburse-save-btn');
        const badgeWrap = dialog.querySelector('#reimburse-status-badge');

        checkbox?.addEventListener('change', () => {
          if (checkbox.checked) {
            reimburseState = { ...reimburseState, reimburse: true };
            jasaInput.disabled = false;
            saveBtn.disabled = false;
            if (badgeWrap) {
              badgeWrap.innerHTML = `<span class="badge badge-ok">Reimburse: Harga Jasa dapat diedit</span>`;
            }
            liveJasaUnit = parseDigitsOnly(jasaInput.value) ?? 0;
            updateTotals();
            jasaInput.focus();
          } else {
            reimburseState = { reimburse: false, jasa: null };
            saveReimburseState(activeSheet.id, item, activePaket, reimburseState);
            onKhsUpdated?.();
            detailFeedback = {
              type: 'ok',
              text: 'Status diubah ke Non Reimburse. Harga Jasa dikunci kembali.'
            };
            renderDetail();
          }
        });

        jasaInput?.addEventListener('input', () => {
          clearFieldInvalid(jasaInput);
          liveJasaUnit = parseDigitsOnly(jasaInput.value) ?? 0;
          updateTotals();
        });

        saveBtn?.addEventListener('click', () => {
          const parsed = parseDigitsOnly(jasaInput.value);
          if (!parsed) {
            setFieldInvalid(jasaInput, 'Masukkan angka Harga Jasa lebih dari 0.');
            jasaInput.focus();
            return;
          }
          clearFieldInvalid(jasaInput);
          reimburseState = { reimburse: true, jasa: parsed };
          const { persisted } = saveReimburseState(activeSheet.id, item, activePaket, reimburseState);
          onKhsUpdated?.();
          detailFeedback = {
            type: 'ok',
            text: persisted
              ? `Status Reimburse dan Harga Jasa ${formatRupiah(parsed)} berhasil disimpan.`
              : `Harga Jasa ${formatRupiah(parsed)} diterapkan untuk sesi ini.`
          };
          renderDetail();
        });
      }
    });
  };

  renderDetail();
}

function getKhsManagerModal() {
  if (khsManagerModalEl) return khsManagerModalEl;
  khsManagerModalEl = document.createElement('dialog');
  khsManagerModalEl.id = 'khs-manager-modal';
  khsManagerModalEl.className = 'modal-dialog modal-dialog-wide';
  khsManagerModalEl.setAttribute('closedby', 'any');
  khsManagerModalEl.setAttribute('aria-labelledby', 'khs-manager-heading');
  khsManagerModalEl.addEventListener('close', () => {
    khsManagerModalEl.returnValue = '';
  });
  installClosedByFallback(khsManagerModalEl);
  document.body.appendChild(khsManagerModalEl);
  return khsManagerModalEl;
}

export function openKhsManagerModal(khsData, activeSheetId, callbacks = {}) {
  const { onKhsChanged, onResetBuiltin, onSelectPeriod } = callbacks;
  let activeTab = 'list';
  let feedback = null;
  let pendingUploadPeriodId = null;
  let newPeriodExtracted = null;
  let newPeriodDraft = { label: '', startDate: '', endDate: '' };

  const dialog = getKhsManagerModal();
  const replaceInput = document.createElement('input');
  replaceInput.type = 'file';
  replaceInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  replaceInput.className = 'sr-only';
  replaceInput.tabIndex = -1;

  const newFileInput = document.createElement('input');
  newFileInput.type = 'file';
  newFileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  newFileInput.className = 'sr-only';
  newFileInput.tabIndex = -1;

  const render = () => {
    const sheets = khsData.sheets;
    const feedbackHtml = feedback
      ? `<div class="modal-feedback-bar ${feedback.type === 'error' ? 'is-error' : 'is-ok'}" role="status" aria-live="polite">${feedback.type === 'ok' ? iconSpan('check') : ''}<span>${escapeHtml(feedback.text)}</span></div>`
      : '';

    const periodCardsHtml = sheets
      .map((sheet) => {
        const isCurrent = sheet.id === activeSheetId;
        const sourceLabel = sheet.sourceFile || khsData.meta.sourceFile;
        const extraBadge = sheet.isCustom
          ? `<span class="badge badge-warn">Periode Baru</span>`
          : sheet.isUploadedOverride
            ? `<span class="badge badge-warn">Excel Diunggah</span>`
            : '';
        return `
          <article class="khs-period-card" data-period-id="${escapeHtml(sheet.id)}">
            <div class="khs-period-top">
              <div>
                <div class="khs-period-title-row">
                  <h2 class="khs-period-title">${escapeHtml(sheet.label)}</h2>
                  ${isCurrent ? `<span class="badge badge-ok">Aktif</span>` : ''}
                  <span class="badge badge-neutral tabular-nums">${formatNumber(sheet.total)} item</span>
                  ${extraBadge}
                </div>
                <p class="khs-period-source">
                  Sumber Excel: <strong>${escapeHtml(sourceLabel)}</strong>${sheet.extractedSheetName ? ` (Sheet: ${escapeHtml(sheet.extractedSheetName)})` : ''}
                </p>
                <p class="khs-period-source">Masa berlaku: ${escapeHtml(formatValidityRange(sheet))}</p>
              </div>
            </div>

            <div class="khs-period-dates">
              <div class="form-field">
                <label class="form-label" for="start-${escapeHtml(sheet.id)}">Tanggal Berlaku</label>
                <input id="start-${escapeHtml(sheet.id)}" class="form-input" type="date" data-date-start="${escapeHtml(sheet.id)}" value="${escapeHtml(sheet.startDate || '')}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="end-${escapeHtml(sheet.id)}">Tanggal Berakhir</label>
                <input id="end-${escapeHtml(sheet.id)}" class="form-input" type="date" data-date-end="${escapeHtml(sheet.id)}" value="${escapeHtml(sheet.endDate || '')}" />
              </div>
              <button type="button" class="btn btn-secondary" data-save-dates="${escapeHtml(sheet.id)}">Simpan Tanggal</button>
            </div>

            <div class="khs-period-actions">
              <button type="button" class="btn-compact btn-compact-accent" data-upload-period="${escapeHtml(sheet.id)}">
                ${iconSpan('upload')}Upload Sumber Excel (.xlsx)
              </button>
              ${
                !isCurrent
                  ? `<button type="button" class="btn-compact" data-activate-period="${escapeHtml(sheet.id)}">Pilih Periode</button>`
                  : ''
              }
              ${
                sheet.isCustom && sheets.length > 1
                  ? `<button type="button" class="btn-compact btn-danger-ghost" data-delete-period="${escapeHtml(sheet.id)}">${iconSpan('trash')}Hapus Periode</button>`
                  : sheet.isUploadedOverride
                    ? `<button type="button" class="btn-compact btn-danger-ghost" data-reset-period="${escapeHtml(sheet.id)}">${iconSpan('reset')}Reset Default</button>`
                    : ''
              }
            </div>
          </article>
        `;
      })
      .join('');

    const extractSummaryHtml = newPeriodExtracted
      ? newPeriodExtracted.ok
        ? `<div class="khs-extract-summary" role="status">File <strong>${escapeHtml(newPeriodExtracted.sourceFileName)}</strong> siap disimpan: <strong>${formatNumber(newPeriodExtracted.total)} item</strong>, sheet <strong>${escapeHtml(newPeriodExtracted.sheetName)}</strong> (${escapeHtml(newPeriodExtracted.pakets.join(', '))}).</div>`
        : `<div class="khs-extract-summary is-error" role="alert">${escapeHtml(newPeriodExtracted.error)}</div>`
      : `<p class="form-hint">Satu periode menggunakan satu file Excel (.xlsx) yang diekstrak otomatis di browser.</p>`;

    const tabContentHtml = activeTab === 'list'
      ? `<div class="khs-period-list">${periodCardsHtml}</div>`
      : `
        <form id="khs-new-period-form" novalidate style="display:flex;flex-direction:column;gap:14px;">
          <div class="edit-form-grid">
            <div class="form-field span-2">
              <label class="form-label" for="new-khs-label">Nama Periode KHS <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="new-khs-label"
                class="form-input"
                type="text"
                value="${escapeHtml(newPeriodDraft.label)}"
                placeholder="Contoh: KHS Desember 2026"
                required
                aria-invalid="false"
                data-error="new-khs-label-err"
                data-required-msg="Nama periode KHS wajib diisi."
              />
              <span id="new-khs-label-err" class="field-error-msg"></span>
            </div>

            <div class="form-field">
              <label class="form-label" for="new-khs-start">Tanggal Berlaku</label>
              <input id="new-khs-start" class="form-input" type="date" value="${escapeHtml(newPeriodDraft.startDate)}" />
            </div>

            <div class="form-field">
              <label class="form-label" for="new-khs-end">Tanggal Berakhir</label>
              <input id="new-khs-end" class="form-input" type="date" value="${escapeHtml(newPeriodDraft.endDate)}" />
            </div>

            <div class="form-field span-2">
              <span class="form-label">Sumber KHS (Excel .xlsx) <span class="form-required" aria-hidden="true">*</span></span>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary" id="new-khs-upload-btn">
                  ${iconSpan('upload')}Pilih &amp; Ekstrak File Excel (.xlsx)
                </button>
              </div>
              ${extractSummaryHtml}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border-subtle);">
            <button type="button" class="btn btn-secondary" id="new-khs-cancel-btn">Batal</button>
            <button type="submit" class="btn btn-primary" id="new-khs-submit-btn">
              ${iconSpan('check')}Simpan &amp; Aktifkan Periode Baru
            </button>
          </div>
        </form>
      `;

    dialog.innerHTML = `
      <div class="modal-header">
        <div>
          <h1 id="khs-manager-heading" class="modal-title">Edit KHS &amp; Sumber Excel</h1>
          <p class="modal-subtitle">Satu periode satu file Excel (.xlsx). Ekstraksi dan penyimpanan berjalan lokal di browser.</p>
        </div>
        <form method="dialog">
          <button type="submit" value="close" class="icon-btn" aria-label="Tutup popup Edit KHS" autofocus>
            ${iconSpan('close')}
          </button>
        </form>
      </div>
      <div class="modal-body">
        <div class="todo-filter-tabs" role="tablist" aria-label="Menu Edit KHS">
          <button type="button" role="tab" aria-selected="${activeTab === 'list'}" class="tab-chip ${activeTab === 'list' ? 'is-active' : ''}" data-mgr-tab="list">
            Periode &amp; Sumber Excel (${sheets.length})
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === 'add'}" class="tab-chip ${activeTab === 'add' ? 'is-active' : ''}" data-mgr-tab="add">
            + Tambah Periode Baru
          </button>
        </div>
        ${feedbackHtml}
        ${tabContentHtml}
      </div>
      <div class="modal-footer">
        <form method="dialog">
          <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
        </form>
      </div>
    `;

    dialog.appendChild(replaceInput);
    dialog.appendChild(newFileInput);

    dialog.querySelectorAll('[data-mgr-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.mgrTab;
        feedback = null;
        render();
      });
    });

    dialog.querySelectorAll('[data-save-dates]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const periodId = btn.dataset.saveDates;
        const targetSheet = khsData.sheets.find((s) => s.id === periodId);
        if (!targetSheet) return;
        const startDate = dialog.querySelector(`[data-date-start="${CSS.escape(periodId)}"]`)?.value || '';
        const endDate = dialog.querySelector(`[data-date-end="${CSS.escape(periodId)}"]`)?.value || '';
        if (startDate && endDate && endDate < startDate) {
          feedback = { type: 'error', text: 'Tanggal berakhir tidak boleh lebih awal dari tanggal berlaku.' };
          render();
          return;
        }
        const { persisted } = saveKhsPeriodDates(targetSheet, {
          label: targetSheet.label,
          startDate,
          endDate
        });
        onKhsChanged?.();
        feedback = {
          type: 'ok',
          text: persisted
            ? `Masa berlaku ${targetSheet.label} disimpan (${formatValidityRange(targetSheet)}).`
            : `Masa berlaku ${targetSheet.label} diterapkan untuk sesi ini.`
        };
        render();
      });
    });

    dialog.querySelectorAll('[data-upload-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingUploadPeriodId = btn.dataset.uploadPeriod;
        replaceInput.value = '';
        replaceInput.click();
      });
    });

    dialog.querySelectorAll('[data-activate-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSheetId = btn.dataset.activatePeriod;
        onSelectPeriod?.(activeSheetId);
        render();
      });
    });

    dialog.querySelectorAll('[data-delete-period]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const periodId = btn.dataset.deletePeriod;
        const target = khsData.sheets.find((s) => s.id === periodId);
        if (!target) return;
        await removeKhsPeriodOverride(periodId, true);
        khsData.sheets = khsData.sheets.filter((s) => s.id !== periodId);
        khsData.meta.sheetCount = khsData.sheets.length;
        if (activeSheetId === periodId) {
          activeSheetId = khsData.sheets[0]?.id || '';
          onSelectPeriod?.(activeSheetId);
        }
        onKhsChanged?.();
        feedback = { type: 'ok', text: `Periode "${target.label}" dihapus.` };
        render();
      });
    });

    dialog.querySelectorAll('[data-reset-period]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const periodId = btn.dataset.resetPeriod;
        await removeKhsPeriodOverride(periodId, false);
        await onResetBuiltin?.(periodId);
        feedback = { type: 'ok', text: `Periode "${periodId}" dikembalikan ke data Excel bawaan.` };
        render();
      });
    });

    const newForm = dialog.querySelector('#khs-new-period-form');
    if (newForm) {
      const labelInput = newForm.querySelector('#new-khs-label');
      const startInput = newForm.querySelector('#new-khs-start');
      const endInput = newForm.querySelector('#new-khs-end');

      const syncDraft = () => {
        newPeriodDraft = {
          label: labelInput.value,
          startDate: startInput.value,
          endDate: endInput.value
        };
      };

      labelInput.addEventListener('blur', () => validateFormField(labelInput));
      labelInput.addEventListener('input', () => {
        syncDraft();
        if (labelInput.classList.contains('is-invalid')) validateFormField(labelInput);
      });
      startInput.addEventListener('input', syncDraft);
      endInput.addEventListener('input', syncDraft);

      newForm.querySelector('#new-khs-upload-btn')?.addEventListener('click', () => {
        syncDraft();
        newFileInput.value = '';
        newFileInput.click();
      });

      newForm.querySelector('#new-khs-cancel-btn')?.addEventListener('click', () => {
        activeTab = 'list';
        feedback = null;
        render();
      });

      newForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        syncDraft();
        if (!validateFormField(labelInput)) {
          labelInput.focus();
          return;
        }
        if (newPeriodDraft.startDate && newPeriodDraft.endDate && newPeriodDraft.endDate < newPeriodDraft.startDate) {
          feedback = { type: 'error', text: 'Tanggal berakhir tidak boleh lebih awal dari tanggal berlaku.' };
          render();
          return;
        }
        if (!newPeriodExtracted || !newPeriodExtracted.ok) {
          feedback = { type: 'error', text: 'Pilih dan ekstrak file Excel (.xlsx) untuk periode baru terlebih dahulu.' };
          render();
          return;
        }

        const slug = newPeriodDraft.label
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, ' ')
          .trim()
          .slice(0, 18) || 'KHS BARU';
        const periodId = `${slug}-${Date.now().toString().slice(-4)}`;
        const { sheet, persisted } = await saveKhsPeriodDataset({
          id: periodId,
          label: newPeriodDraft.label.trim(),
          startDate: newPeriodDraft.startDate,
          endDate: newPeriodDraft.endDate,
          isCustom: true,
          extracted: newPeriodExtracted
        });

        khsData.sheets.unshift(sheet);
        khsData.meta.sheetCount = khsData.sheets.length;
        activeSheetId = sheet.id;
        onSelectPeriod?.(sheet.id);
        onKhsChanged?.();

        newPeriodExtracted = null;
        newPeriodDraft = { label: '', startDate: '', endDate: '' };
        activeTab = 'list';
        feedback = {
          type: 'ok',
          text: persisted
            ? `Periode baru "${sheet.label}" (${formatNumber(sheet.total)} item) berhasil ditambahkan dan diaktifkan.`
            : `Periode baru "${sheet.label}" (${formatNumber(sheet.total)} item) aktif untuk sesi ini.`
        };
        render();
      });
    }
  };

  replaceInput.onchange = async () => {
    const file = replaceInput.files?.[0];
    const targetId = pendingUploadPeriodId;
    pendingUploadPeriodId = null;
    if (!file || !targetId) return;
    const targetSheet = khsData.sheets.find((s) => s.id === targetId);
    if (!targetSheet) return;

    const extracted = await parseKhsXlsxFile(file, {
      preferredSheetName: targetSheet.id,
      periodId: targetSheet.id
    });
    if (!extracted.ok) {
      feedback = { type: 'error', text: extracted.error };
      render();
      return;
    }

    const { sheet: updatedSheet, persisted } = await saveKhsPeriodDataset({
      id: targetSheet.id,
      label: targetSheet.label,
      startDate: targetSheet.startDate || '',
      endDate: targetSheet.endDate || '',
      isCustom: Boolean(targetSheet.isCustom),
      extracted
    });

    const idx = khsData.sheets.findIndex((s) => s.id === targetId);
    if (idx !== -1) khsData.sheets[idx] = updatedSheet;
    activeSheetId = updatedSheet.id;
    onSelectPeriod?.(updatedSheet.id);
    onKhsChanged?.();
    feedback = {
      type: 'ok',
      text: persisted
        ? `Berhasil mengekstrak ${formatNumber(updatedSheet.total)} item dari "${extracted.sourceFileName}" ke ${updatedSheet.label}.`
        : `Berhasil mengekstrak ${formatNumber(updatedSheet.total)} item untuk sesi ini.`
    };
    render();
  };

  newFileInput.onchange = async () => {
    const file = newFileInput.files?.[0];
    if (!file) return;
    feedback = null;
    newPeriodExtracted = await parseKhsXlsxFile(file, { periodId: 'CUSTOM' });
    if (newPeriodExtracted.ok && !newPeriodDraft.label.trim()) {
      newPeriodDraft.label = newPeriodExtracted.sheetName.startsWith('KHS')
        ? newPeriodExtracted.sheetName
        : `KHS ${newPeriodExtracted.sheetName}`;
    }
    render();
  };

  render();
  if (!dialog.open) {
    dialog.showModal();
  }
}

function formatPidModalDate(raw) {
  const text = String(raw || '').trim();
  if (!text || text === '-') return '-';
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return text;
}

export function openPidDetailModal(record, options = {}) {
  if (!record) return;
  const upperStatus = String(record.status || '').trim().toUpperCase();
  let badgeClass = 'badge-neutral';
  if (upperStatus === 'ACTIVE') badgeClass = 'badge-ok';
  else if (upperStatus === 'BAST' || upperStatus === 'BAST NEW') badgeClass = 'badge-done';
  else if (upperStatus === 'INIT') badgeClass = 'badge-warn';
  else if (upperStatus === 'CANCEL') badgeClass = 'badge-alert';

  const hasWbs = Boolean(record.wbs && record.wbs !== '-');
  const titleText = record.projectId && record.projectId !== '-' ? record.projectId : (record.wbs || `Project #${record.no}`);
  const manualBadge = record.isManual ? `<span class="badge badge-neutral">Manual</span>` : '';
  const statusBadge = record.status ? `<span class="badge ${badgeClass}">${escapeHtml(record.status)}</span>` : '';

  renderAndOpen({
    title: titleText,
    subtitle: record.nama || 'Detail Project ID',
    badgeHtml: `${statusBadge}${manualBadge}`,
    wide: true,
    closedBy: 'any',
    bodyHtml: `
      <div class="detail-grid">
        <div class="detail-field">
          <span class="detail-label">No</span>
          <span class="detail-value tabular-nums">${formatNumber(record.no)}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Project ID</span>
          <span class="detail-value tabular-nums">${escapeHtml(record.projectId || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Project ID SAP (WBS)</span>
          <span class="detail-value tabular-nums">${escapeHtml(record.wbs || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Nomor Kontrak</span>
          <span class="detail-value tabular-nums">${escapeHtml(record.nomorKontrak || '-')}</span>
        </div>
        <div class="detail-field span-2">
          <span class="detail-label">Nama Project</span>
          <span class="detail-value">${escapeHtml(record.nama || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Portofolio</span>
          <span class="detail-value">${escapeHtml(record.portofolio || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Program</span>
          <span class="detail-value">${escapeHtml(record.program || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Jenis Eksekusi</span>
          <span class="detail-value">${escapeHtml(record.jenisEksekusi || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Tipe Project</span>
          <span class="detail-value">${escapeHtml(record.tipeProject || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">PM</span>
          <span class="detail-value">${escapeHtml(record.pm || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Customer</span>
          <span class="detail-value">${escapeHtml(record.customer || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Tanggal Mulai</span>
          <span class="detail-value tabular-nums">${escapeHtml(formatPidModalDate(record.tanggalMulai))}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Tanggal Selesai</span>
          <span class="detail-value tabular-nums">${escapeHtml(formatPidModalDate(record.tanggalSelesai))}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Fase</span>
          <span class="detail-value">${escapeHtml(record.fase || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Status Project</span>
          <span class="detail-value">${escapeHtml(record.status || '-')}</span>
        </div>
      </div>
    `,
    footerHtml: `
      <div class="${record.isManual ? 'modal-footer-between' : 'modal-footer-split'}">
        ${
          record.isManual
            ? `<button type="button" class="btn btn-danger" id="delete-manual-pid-btn">${iconSpan('trash')}Hapus PID Manual</button>`
            : ''
        }
        <div class="modal-footer-group">
          ${
            hasWbs
              ? `<button type="button" class="btn btn-primary" id="copy-pid-wbs-btn">${iconSpan('copy')}Salin WBS</button>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
          </form>
        </div>
      </div>
    `,
    onMount: (dlg) => {
      const copyBtn = dlg.querySelector('#copy-pid-wbs-btn');
      copyBtn?.addEventListener('click', async () => {
        const original = copyBtn.innerHTML;
        try {
          await navigator.clipboard.writeText(record.wbs);
          copyBtn.innerHTML = `${iconSpan('check')}WBS Tersalin`;
        } catch {
          copyBtn.textContent = 'Gagal Menyalin';
        }
        window.setTimeout(() => {
          if (document.body.contains(copyBtn)) copyBtn.innerHTML = original;
        }, 2200);
      });

      dlg.querySelector('#delete-manual-pid-btn')?.addEventListener('click', () => {
        dlg.close('delete');
        openConfirmDeleteModal({
          title: `Hapus PID Manual ${record.wbs}?`,
          message: `Baris PID "${record.nama || record.wbs}" yang ditambahkan secara manual akan dihapus dari data lokal browser.`,
          confirmLabel: 'Ya, Hapus PID',
          warningNote: 'Data PID bawaan Excel tidak terpengaruh.',
          onConfirm: () => {
            options.onDeleteManualPid?.(record);
          }
        });
      });
    }
  });
}

export function openAddPidModal({ pidData, onPidAdd } = {}) {
  const meta = pidData?.meta || {};
  const listHtml = (items) =>
    [...new Set((items || []).filter(Boolean))]
      .map((val) => `<option value="${escapeHtml(val)}"></option>`)
      .join('');

  const statusDefaults = ['Active', 'INIT', 'BAST', 'BAST New', 'Close', 'Cancel'];
  const statusOptions = [...new Set([...statusDefaults, ...(meta.statusList || [])])];

  renderAndOpen({
    title: 'Tambah PID Baru',
    subtitle: 'Tambahkan Project ID & WBS SAP secara manual. Data tersimpan lokal dan langsung tersedia di lookup Pelimpahan & Penetapan.',
    wide: true,
    closedBy: 'none',
    bodyHtml: `
      <form id="pid-add-form" novalidate aria-labelledby="modal-heading">
        <div class="edit-form-grid">
          <div class="form-field">
            <label class="form-label" for="add-pid-wbs">Project ID SAP (WBS) <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="add-pid-wbs"
              name="wbs"
              class="form-input tabular-nums"
              type="text"
              placeholder="Contoh: 26KT07R755-0099"
              required
              autofocus
              autocorrect="off"
              autocapitalize="characters"
              spellcheck="false"
              aria-invalid="false"
              data-error="add-pid-wbs-err"
              data-required-msg="Project ID SAP (WBS) wajib diisi."
            />
            <span id="add-pid-wbs-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-project-id">Project ID <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="add-pid-project-id"
              name="projectId"
              class="form-input tabular-nums"
              type="text"
              placeholder="Contoh: TIF-20001/2026"
              required
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              aria-invalid="false"
              data-error="add-pid-project-id-err"
              data-required-msg="Project ID wajib diisi."
            />
            <span id="add-pid-project-id-err" class="field-error-msg"></span>
          </div>

          <div class="form-field span-2">
            <label class="form-label" for="add-pid-nama">Nama Project <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="add-pid-nama"
              name="nama"
              class="form-input"
              type="text"
              placeholder="Contoh: R5MKS PT3 MD TAMALANREA 2026"
              required
              aria-invalid="false"
              data-error="add-pid-nama-err"
              data-required-msg="Nama Project wajib diisi."
            />
            <span id="add-pid-nama-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-status">Status Project</label>
            <select id="add-pid-status" name="status" class="form-select">
              ${statusOptions
                .map(
                  (st) => `<option value="${escapeHtml(st)}" ${st === 'Active' ? 'selected' : ''}>${escapeHtml(st)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-portofolio">Portofolio</label>
            <input id="add-pid-portofolio" name="portofolio" class="form-input" type="text" list="pid-portofolio-list" placeholder="Opsional" />
            <datalist id="pid-portofolio-list">${listHtml(meta.portofolioList)}</datalist>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-program">Program</label>
            <input id="add-pid-program" name="program" class="form-input" type="text" list="pid-program-list" placeholder="Opsional" />
            <datalist id="pid-program-list">${listHtml(meta.programList)}</datalist>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-kontrak">Nomor Kontrak</label>
            <input id="add-pid-kontrak" name="nomorKontrak" class="form-input tabular-nums" type="text" placeholder="Opsional" autocorrect="off" spellcheck="false" />
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-eksekusi">Jenis Eksekusi</label>
            <input id="add-pid-eksekusi" name="jenisEksekusi" class="form-input" type="text" placeholder="Contoh: Kemitraan" />
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-tipe">Tipe Project</label>
            <input id="add-pid-tipe" name="tipeProject" class="form-input" type="text" placeholder="Contoh: Unit Price" />
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-pm">PM</label>
            <input id="add-pid-pm" name="pm" class="form-input" type="text" placeholder="Opsional" />
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-customer">Customer</label>
            <input id="add-pid-customer" name="customer" class="form-input" type="text" list="pid-customer-list" placeholder="Opsional" />
            <datalist id="pid-customer-list">${listHtml(meta.customerList)}</datalist>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-fase">Fase</label>
            <input id="add-pid-fase" name="fase" class="form-input" type="text" list="pid-fase-list" placeholder="Contoh: Executing" />
            <datalist id="pid-fase-list">${listHtml(meta.faseList)}</datalist>
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-mulai">Tanggal Mulai</label>
            <input id="add-pid-mulai" name="tanggalMulai" class="form-input tabular-nums" type="date" />
          </div>

          <div class="form-field">
            <label class="form-label" for="add-pid-selesai">Tanggal Selesai</label>
            <input
              id="add-pid-selesai"
              name="tanggalSelesai"
              class="form-input tabular-nums"
              type="date"
              aria-invalid="false"
              data-error="add-pid-selesai-err"
            />
            <span id="add-pid-selesai-err" class="field-error-msg"></span>
          </div>
        </div>
        <p id="pid-add-form-error" class="confirm-warning-note" role="alert" hidden></p>
      </form>
    `,
    footerHtml: `
      <div class="modal-footer-split">
        <button type="button" class="btn btn-secondary" id="pid-add-cancel-btn">Batal</button>
        <button type="submit" form="pid-add-form" class="btn btn-primary" id="pid-add-submit-btn">
          ${iconSpan('check')}Simpan PID
        </button>
      </div>
    `,
    onMount: (dlg) => {
      const form = dlg.querySelector('#pid-add-form');
      const cancelBtn = dlg.querySelector('#pid-add-cancel-btn');
      const submitBtn = dlg.querySelector('#pid-add-submit-btn');
      const formErrEl = dlg.querySelector('#pid-add-form-error');
      const wbsEl = dlg.querySelector('#add-pid-wbs');
      const pidEl = dlg.querySelector('#add-pid-project-id');
      const namaEl = dlg.querySelector('#add-pid-nama');
      const mulaiEl = dlg.querySelector('#add-pid-mulai');
      const selesaiEl = dlg.querySelector('#add-pid-selesai');

      const showErr = (msg) => {
        if (!formErrEl) return;
        formErrEl.hidden = !msg;
        formErrEl.textContent = msg || '';
      };

      const editedFields = new Set();
      [wbsEl, pidEl, namaEl].forEach((field) => {
        field?.addEventListener('input', () => {
          editedFields.add(field);
          if (field.classList.contains('is-invalid')) clearFieldInvalid(field);
          showErr('');
        });
        field?.addEventListener('blur', () => {
          if (editedFields.has(field)) validateFormField(field);
        });
      });

      const clearDateErr = () => {
        if (selesaiEl?.classList.contains('is-invalid')) clearFieldInvalid(selesaiEl);
        showErr('');
      };
      mulaiEl?.addEventListener('input', clearDateErr);
      selesaiEl?.addEventListener('input', clearDateErr);

      cancelBtn?.addEventListener('click', () => dlg.close('cancel'));

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showErr('');

        let firstInvalid = null;
        for (const field of [wbsEl, pidEl, namaEl]) {
          if (field && !validateFormField(field) && !firstInvalid) {
            firstInvalid = field;
          }
        }
        if (firstInvalid) {
          firstInvalid.focus();
          return;
        }

        const fd = new FormData(form);
        const payload = {
          wbs: String(fd.get('wbs') || '').trim().toUpperCase(),
          projectId: String(fd.get('projectId') || '').trim(),
          nama: String(fd.get('nama') || '').trim(),
          status: String(fd.get('status') || 'Active').trim(),
          portofolio: String(fd.get('portofolio') || '').trim(),
          program: String(fd.get('program') || '').trim(),
          nomorKontrak: String(fd.get('nomorKontrak') || '').trim(),
          jenisEksekusi: String(fd.get('jenisEksekusi') || '').trim(),
          tipeProject: String(fd.get('tipeProject') || '').trim(),
          pm: String(fd.get('pm') || '').trim(),
          customer: String(fd.get('customer') || '').trim(),
          fase: String(fd.get('fase') || '').trim(),
          tanggalMulai: String(fd.get('tanggalMulai') || '').trim(),
          tanggalSelesai: String(fd.get('tanggalSelesai') || '').trim()
        };

        submitBtn.disabled = true;
        const result = await onPidAdd?.(payload);
        submitBtn.disabled = false;

        if (!result?.ok) {
          const targetMap = {
            wbs: wbsEl,
            projectId: pidEl,
            nama: namaEl,
            tanggalSelesai: selesaiEl
          };
          const errTarget = targetMap[result?.field] || wbsEl;
          if (errTarget) {
            setFieldInvalid(errTarget, result?.error || 'Data PID tidak valid.');
            errTarget.focus();
          }
          showErr(result?.error || 'Gagal menyimpan PID manual.');
          return;
        }
        dlg.close('save');
      });
    }
  });
}

export function openPidUploadModal({ currentMeta, onPidUpdated, onPidReset } = {}) {
  let extracted = null;
  let parsing = false;
  let parseError = '';
  const hiddenFileInput = document.createElement('input');
  hiddenFileInput.type = 'file';
  hiddenFileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  hiddenFileInput.className = 'sr-only';
  hiddenFileInput.tabIndex = -1;

  const renderModal = () => {
    const isOverride = Boolean(currentMeta?.isUploadedOverride);
    let extractHtml = '';
    if (parsing) {
      extractHtml = `
        <div class="khs-extract-summary" role="status">
          Membaca dan mengekstrak worksheet dari file Excel (.xlsx)...
        </div>
      `;
    } else if (parseError) {
      extractHtml = `
        <div class="khs-extract-summary is-error" role="alert">
          ${escapeHtml(parseError)}
        </div>
      `;
    } else if (extracted?.ok) {
      const previewRows = extracted.rows
        .slice(0, 3)
        .map(
          (r) => `
            <tr>
              <td class="tabular-nums">${escapeHtml(r[1] || '-')}</td>
              <td class="tabular-nums">${escapeHtml(r[2] || '-')}</td>
              <td>${escapeHtml(r[3] || '-')}</td>
              <td>${escapeHtml(r[14] || '-')}</td>
            </tr>
          `
        )
        .join('');
      extractHtml = `
        <div class="khs-extract-summary" role="status">
          Siap diterapkan: <strong>${escapeHtml(extracted.meta.sourceFile)}</strong>
          (sheet <strong>${escapeHtml(extracted.meta.sheetName)}</strong>) |
          <strong>${formatNumber(extracted.meta.total)}</strong> project,
          <strong>${formatNumber(extracted.meta.wbsCount)}</strong> WBS aktif.
        </div>
        <div class="table-region" tabindex="0">
          <table class="mini-table">
            <thead>
              <tr>
                <th scope="col">Project ID</th>
                <th scope="col">Project ID SAP</th>
                <th scope="col">Nama Project</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>${previewRows}</tbody>
          </table>
        </div>
      `;
    }

    const footerHtml = isOverride
      ? `
        <div class="modal-footer-between">
          <button type="button" class="btn btn-secondary" id="pid-upload-reset-btn">
            ${iconSpan('reset')}Kembalikan ke Bawaan
          </button>
          <div class="modal-footer-group">
            <button type="button" class="btn btn-secondary" id="pid-upload-cancel-btn">Batal</button>
            <button type="button" class="btn btn-primary" id="pid-upload-apply-btn" ${extracted?.ok ? '' : 'disabled'}>
              ${iconSpan('check')}Terapkan Data PID
            </button>
          </div>
        </div>
      `
      : `
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="pid-upload-cancel-btn">Batal</button>
          <button type="button" class="btn btn-primary" id="pid-upload-apply-btn" ${extracted?.ok ? '' : 'disabled'}>
            ${iconSpan('check')}Terapkan Data PID
          </button>
        </div>
      `;

    renderAndOpen({
      title: 'Upload / Update File PID (.xlsx)',
      subtitle: 'Unggah file Excel PID terbaru untuk memperbarui daftar Project ID dan lookup WBS pada OSP-FO Penetapan.',
      wide: true,
      closedBy: 'any',
      bodyHtml: `
        <div class="pid-source-meta">
          <span>Sumber aktif: <strong>${escapeHtml(currentMeta?.sourceFile || 'PID_SULBAGSEL.xlsx')}</strong> (sheet <strong>${escapeHtml(currentMeta?.sheetName || '-')}</strong>)</span>
          <span class="tabular-nums" style="color:var(--ink-secondary);">
            Total ${formatNumber(currentMeta?.total || 0)} project (${formatNumber(currentMeta?.wbsCount || 0)} baris memiliki WBS SAP)${isOverride ? ' | Update lokal browser' : ' | Data bawaan'}
          </span>
        </div>

        <div class="pid-dropzone" id="pid-dropzone">
          ${iconSpan('upload')}
          <p class="pid-dropzone-title">Pilih atau seret file Excel PID (.xlsx) terbaru</p>
          <p class="pid-dropzone-sub">Struktur kolom mengikuti PID_SULBAGSEL.xlsx (No, Project ID, Project ID SAP, Nama Project, Portofolio, Nomor Kontrak, Program, Jenis Eksekusi, PM, Tanggal Mulai, Tanggal Selesai, Tipe Project, Fase, Customer, Status Project).</p>
          <button type="button" class="btn btn-secondary" id="pid-choose-file-btn">
            ${iconSpan('upload')}Pilih File Excel (.xlsx)
          </button>
        </div>

        ${extractHtml}
      `,
      footerHtml,
      onMount: (dlg) => {
        dlg.appendChild(hiddenFileInput);

        const processFile = async (file) => {
          if (!file) return;
          extracted = null;
          parseError = '';
          parsing = true;
          renderModal();
          const result = await parsePidXlsxFile(file);
          parsing = false;
          if (!result.ok) {
            parseError = result.error || 'Gagal memproses file PID.';
          } else {
            extracted = result;
          }
          renderModal();
        };

        hiddenFileInput.onchange = () => {
          const file = hiddenFileInput.files?.[0];
          hiddenFileInput.value = '';
          processFile(file);
        };

        dlg.querySelector('#pid-choose-file-btn')?.addEventListener('click', () => {
          hiddenFileInput.click();
        });

        const dropzone = dlg.querySelector('#pid-dropzone');
        dropzone?.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('is-dragover');
        });
        dropzone?.addEventListener('dragleave', () => {
          dropzone.classList.remove('is-dragover');
        });
        dropzone?.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('is-dragover');
          const file = e.dataTransfer?.files?.[0];
          if (file) processFile(file);
        });

        dlg.querySelector('#pid-upload-cancel-btn')?.addEventListener('click', () => {
          if (dlg.open) dlg.close();
        });

        dlg.querySelector('#pid-upload-reset-btn')?.addEventListener('click', async () => {
          await clearUploadedPidDataset();
          if (dlg.open) dlg.close();
          onPidReset?.();
        });

        dlg.querySelector('#pid-upload-apply-btn')?.addEventListener('click', async () => {
          if (!extracted?.ok) return;
          const btn = dlg.querySelector('#pid-upload-apply-btn');
          if (btn) btn.disabled = true;
          const { persisted } = await saveUploadedPidDataset(extracted);
          if (dlg.open) dlg.close();
          onPidUpdated?.(extracted, persisted);
        });
      }
    });
  };

  renderModal();
}

function formatSignatoryPeriod(sig) {
  if (!sig?.startDate) return 'Periode tidak tercatat';
  const startTxt = formatTanggalIndonesia(sig.startDate);
  const endTxt = sig.endDate ? formatTanggalIndonesia(sig.endDate) : 'Sekarang';
  return `${startTxt} s.d. ${endTxt}`;
}

export function openPenetapanPdfModal({
  record,
  mitra,
  khsData,
  nakerData,
  initialVersion = 'myta',
  initialBoqOrientation = 'portrait',
  onVersionUsed,
  onBoqOrientationUsed,
  onToast
} = {}) {
  if (!record) return;
  const dialog = getPdfModal();
  activePdfModalOnClose = null;
  let currentVersion = initialVersion === 'manual' ? 'manual' : 'myta';
  let currentBoqOrientation = initialBoqOrientation === 'landscape' ? 'landscape' : 'portrait';
  let currentResult = null;
  let currentUrl = null;

  const renderVersion = (version, orientOverride) => {
    currentVersion = version === 'manual' ? 'manual' : 'myta';
    if (orientOverride === 'portrait' || orientOverride === 'landscape') {
      currentBoqOrientation = orientOverride;
    }
    revokeGeneratedPdfUrl();
    currentResult = null;
    currentUrl = null;

    let errorMsg = '';
    try {
      const result = generatePenetapanPdf({
        version: currentVersion,
        boqOrientation: currentBoqOrientation,
        record,
        mitra,
        khsData,
        nakerData
      });
      currentResult = result;
      currentUrl = URL.createObjectURL(result.blob);
      activeGeneratedPdfUrl = currentUrl;
      onVersionUsed?.(currentVersion);
      if (currentVersion === 'manual') {
        onBoqOrientationUsed?.(currentBoqOrientation);
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Gagal membuat dokumen PDF Penetapan.';
    }

    const sig =
      currentResult?.signatory ||
      resolvePenetapanSignatory({
        nakerData,
        tanggalMulai: record.tanggalMulai,
        nilaiTotal: record.nilaiTotal,
        branch: record.branch
      });
    const periodTxt = formatSignatoryPeriod(sig);
    const subtitleTxt = currentResult
      ? `${currentResult.filename} | ${currentResult.pageCount} halaman A4`
      : 'Terjadi kesalahan saat menyusun file PDF';

    const orientToggleHtml =
      currentVersion === 'manual'
        ? `
          <div class="pen-pdf-orient-group" role="group" aria-label="Orientasi BOQ versi manual">
            <span class="pen-pdf-orient-label">BOQ:</span>
            <div class="pen-pdf-version-tabs">
              <button
                type="button"
                id="pdf-orient-portrait"
                class="pen-pdf-ver-btn ${currentBoqOrientation === 'portrait' ? 'is-active' : ''}"
                aria-pressed="${currentBoqOrientation === 'portrait'}"
              >
                Portrait
              </button>
              <button
                type="button"
                id="pdf-orient-landscape"
                class="pen-pdf-ver-btn ${currentBoqOrientation === 'landscape' ? 'is-active' : ''}"
                aria-pressed="${currentBoqOrientation === 'landscape'}"
              >
                Landscape
              </button>
            </div>
          </div>
        `
        : '';

    dialog.innerHTML = `
      <div class="modal-header">
        <div style="min-width:0;">
          <h1 id="pdf-preview-heading" class="modal-title">Generate PDF Penetapan ${escapeHtml(record.id)}</h1>
          <p class="modal-subtitle">${escapeHtml(subtitleTxt)}</p>
        </div>
        <div class="pdf-header-actions">
          <button type="button" class="btn-compact btn-compact-accent" id="pen-pdf-download-btn" ${currentResult ? '' : 'disabled'}>
            ${iconSpan('download')}Download PDF
          </button>
          ${
            currentUrl
              ? `<a class="btn-compact" id="pen-pdf-newtab-link" href="${currentUrl}" target="_blank" rel="noopener">${iconSpan('externalLink')}Tab Baru</a>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
              ${iconSpan('close')}
            </button>
          </form>
        </div>
      </div>

      <div class="pen-pdf-toolbar">
        <div class="pen-pdf-toolbar-top">
          <div class="pen-pdf-controls-row">
            <div class="pen-pdf-version-tabs" role="group" aria-label="Pilih format versi PDF">
              <button
                type="button"
                id="pdf-ver-myta"
                class="pen-pdf-ver-btn ${currentVersion === 'myta' ? 'is-active' : ''}"
                aria-pressed="${currentVersion === 'myta'}"
              >
                Versi MYTA
              </button>
              <button
                type="button"
                id="pdf-ver-manual"
                class="pen-pdf-ver-btn ${currentVersion === 'manual' ? 'is-active' : ''}"
                aria-pressed="${currentVersion === 'manual'}"
              >
                Versi Manual
              </button>
            </div>
            ${orientToggleHtml}
          </div>
          <span class="pen-pdf-page-chip">
            ${
              currentVersion === 'myta'
                ? 'Format Sistem Telkom Akses (A4)'
                : `Format Draft Excel (BOQ A4 ${currentBoqOrientation === 'landscape' ? 'Landscape' : 'Portrait'})`
            }
          </span>
        </div>

        <div class="pen-signatory-bar">
          <div class="pen-signatory-main">
            <span>Penandatangan: <strong>${escapeHtml(sig.nama)}</strong> (${escapeHtml(sig.jabatanTitle)})${sig.nik ? ` | NIK ${escapeHtml(sig.nik)}` : ''}</span>
            <span class="pen-signatory-meta">
              Tgl Penetapan: ${escapeHtml(formatTanggalIndonesia(record.tanggalMulai))} | Branch: ${escapeHtml(record.branch || '-')} | Masa Jabatan: ${escapeHtml(periodTxt)}
            </span>
          </div>
          <span class="pen-signatory-rule">${escapeHtml(sig.reason)}</span>
        </div>
      </div>

      <div class="pdf-viewer-body">
        ${
          errorMsg
            ? `<div class="pen-pdf-error" role="alert">${escapeHtml(errorMsg)}</div>`
            : `
              <iframe
                class="pdf-viewer-frame"
                src="${currentUrl}"
                title="Preview PDF ${escapeHtml(currentResult.filename)}"
                width="100%"
                height="600"
              ></iframe>
              <p class="pdf-viewer-fallback">
                Jika pratinjau PDF tidak tampil di dalam modal, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
              </p>
            `
        }
      </div>
    `;

    dialog.querySelector('#pdf-ver-myta')?.addEventListener('click', () => {
      if (currentVersion !== 'myta') renderVersion('myta');
    });
    dialog.querySelector('#pdf-ver-manual')?.addEventListener('click', () => {
      if (currentVersion !== 'manual') renderVersion('manual');
    });
    dialog.querySelector('#pdf-orient-portrait')?.addEventListener('click', () => {
      if (currentBoqOrientation !== 'portrait') renderVersion('manual', 'portrait');
    });
    dialog.querySelector('#pdf-orient-landscape')?.addEventListener('click', () => {
      if (currentBoqOrientation !== 'landscape') renderVersion('manual', 'landscape');
    });
    dialog.querySelector('#pen-pdf-download-btn')?.addEventListener('click', () => {
      if (!currentResult) return;
      downloadPenetapanPdf(currentResult);
      onToast?.(`Mengunduh ${currentResult.filename}`);
    });
  };

  renderVersion(currentVersion, currentBoqOrientation);
  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openPenetapanDownloadModal({
  record,
  mitra,
  khsData,
  nakerData,
  lastVersion = 'myta',
  initialBoqOrientation = 'portrait',
  onDownloaded,
  onBoqOrientationUsed,
  onOpenPreview,
  onToast
} = {}) {
  if (!record) return;
  const sig = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: record.tanggalMulai,
    nilaiTotal: record.nilaiTotal,
    branch: record.branch
  });
  const mytaName = buildPenetapanPdfFilename(record, 'myta');
  const manualName = buildPenetapanPdfFilename(record, 'manual');
  const recent = lastVersion === 'manual' ? 'manual' : 'myta';
  let manualOrient = initialBoqOrientation === 'landscape' ? 'landscape' : 'portrait';

  renderAndOpen({
    title: `Download PDF Penetapan ${record.id}`,
    subtitle: record.nomorSurat || record.namaPekerjaan || 'Pilih versi format dokumen A4 yang ingin diunduh.',
    wide: false,
    closedBy: 'any',
    bodyHtml: `
      <div class="pen-dl-summary">
        <div class="pen-dl-summary-item">
          <span class="pen-dl-summary-label">Mitra &amp; Branch</span>
          <span class="pen-dl-summary-val">${escapeHtml(record.mitra || '-')} (${escapeHtml(record.branch || '-')})</span>
        </div>
        <div class="pen-dl-summary-item">
          <span class="pen-dl-summary-label">Nilai Total (Sebelum PPn)</span>
          <span class="pen-dl-summary-val tabular-nums">${escapeHtml(formatRupiah(record.nilaiTotal || 0))}</span>
        </div>
        <div class="pen-dl-summary-item">
          <span class="pen-dl-summary-label">Pejabat TTD (${escapeHtml(formatTanggalIndonesia(record.tanggalMulai))})</span>
          <span class="pen-dl-summary-val">${escapeHtml(sig.nama)} (${escapeHtml(sig.jabatanTitle)})</span>
        </div>
        <div class="pen-dl-summary-item">
          <span class="pen-dl-summary-label">Aturan Kewenangan</span>
          <span class="pen-dl-summary-val">${escapeHtml(sig.reason)}</span>
        </div>
      </div>

      <div class="pen-dl-cards">
        <div class="pen-dl-card ${recent === 'myta' ? 'is-recent' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="pen-dl-card-head">
              <span class="pen-dl-card-title">Versi MYTA</span>
              ${recent === 'myta' ? '<span class="badge badge-done">Terakhir dipilih</span>' : '<span class="badge badge-neutral">A4</span>'}
            </div>
            <p class="pen-dl-card-desc">Format IT Tools Telkom Akses: surat pengantar portrait, Rekap BOQ landscape, dan lampiran per WBS terpisah Material (M-) / Jasa (J-).</p>
            <p class="pen-dl-card-meta">${escapeHtml(mytaName)}</p>
          </div>
          <button type="button" class="btn btn-primary" id="pen-dl-myta-btn">
            ${iconSpan('download')}Download MYTA
          </button>
        </div>

        <div class="pen-dl-card ${recent === 'manual' ? 'is-recent' : ''}">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="pen-dl-card-head">
              <span class="pen-dl-card-title">Versi Manual</span>
              ${recent === 'manual' ? '<span class="badge badge-done">Terakhir dipilih</span>' : '<span class="badge badge-neutral">A4</span>'}
            </div>
            <p class="pen-dl-card-desc">Format draft Excel: surat berbingkai dengan Tembusan dan lampiran matriks BOQ konsolidasi (header kuning &amp; nomor halaman).</p>
            <div class="pen-pdf-orient-group" role="group" aria-label="Orientasi BOQ manual">
              <span class="pen-pdf-orient-label">BOQ:</span>
              <div class="pen-pdf-version-tabs">
                <button
                  type="button"
                  id="pen-dl-orient-portrait"
                  class="pen-pdf-ver-btn ${manualOrient === 'portrait' ? 'is-active' : ''}"
                  aria-pressed="${manualOrient === 'portrait'}"
                >
                  Portrait
                </button>
                <button
                  type="button"
                  id="pen-dl-orient-landscape"
                  class="pen-pdf-ver-btn ${manualOrient === 'landscape' ? 'is-active' : ''}"
                  aria-pressed="${manualOrient === 'landscape'}"
                >
                  Landscape
                </button>
              </div>
            </div>
            <p class="pen-dl-card-meta">${escapeHtml(manualName)}</p>
          </div>
          <button type="button" class="btn btn-secondary" id="pen-dl-manual-btn">
            ${iconSpan('download')}Download Manual
          </button>
        </div>
      </div>
    `,
    footerHtml: `
      <div class="modal-footer-split">
        <button type="button" class="btn btn-secondary" id="pen-dl-open-preview-btn">
          ${iconSpan('eye')}Preview di Modal
        </button>
        <form method="dialog">
          <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
        </form>
      </div>
    `,
    onMount: (dlg) => {
      const portraitBtn = dlg.querySelector('#pen-dl-orient-portrait');
      const landscapeBtn = dlg.querySelector('#pen-dl-orient-landscape');
      const syncOrientBtns = () => {
        portraitBtn?.classList.toggle('is-active', manualOrient === 'portrait');
        portraitBtn?.setAttribute('aria-pressed', String(manualOrient === 'portrait'));
        landscapeBtn?.classList.toggle('is-active', manualOrient === 'landscape');
        landscapeBtn?.setAttribute('aria-pressed', String(manualOrient === 'landscape'));
        onBoqOrientationUsed?.(manualOrient);
      };
      portraitBtn?.addEventListener('click', () => {
        manualOrient = 'portrait';
        syncOrientBtns();
      });
      landscapeBtn?.addEventListener('click', () => {
        manualOrient = 'landscape';
        syncOrientBtns();
      });

      const triggerDownload = (version) => {
        try {
          const result = generatePenetapanPdf({
            version,
            boqOrientation: manualOrient,
            record,
            mitra,
            khsData,
            nakerData
          });
          downloadPenetapanPdf(result);
          if (dlg.open) dlg.close();
          onDownloaded?.(version, result.filename);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal membuat file PDF.';
          onToast?.(`Gagal membuat PDF Penetapan (${version.toUpperCase()}): ${msg}`);
        }
      };

      dlg.querySelector('#pen-dl-myta-btn')?.addEventListener('click', () => triggerDownload('myta'));
      dlg.querySelector('#pen-dl-manual-btn')?.addEventListener('click', () => triggerDownload('manual'));
      dlg.querySelector('#pen-dl-open-preview-btn')?.addEventListener('click', () => {
        if (dlg.open) dlg.close();
        onOpenPreview?.(recent, manualOrient);
      });
    }
  });
}

export function openKesanggupanPdfModal({
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData,
  initialVersion = 'myta',
  onVersionUsed,
  onToast
} = {}) {
  if (!penetapan) return;
  const dialog = getPdfModal();
  activePdfModalOnClose = null;
  let currentVersion = initialVersion === 'manual' ? 'manual' : 'myta';
  let currentResult = null;
  let currentUrl = null;

  const renderVersion = (version) => {
    currentVersion = version === 'manual' ? 'manual' : 'myta';
    revokeGeneratedPdfUrl();
    currentResult = null;
    currentUrl = null;

    let errorMsg = '';
    try {
      const result = generateKesanggupanPdf({
        version: currentVersion,
        kesanggupan,
        penetapan,
        mitra,
        khsData,
        nakerData
      });
      currentResult = result;
      currentUrl = URL.createObjectURL(result.blob);
      activeGeneratedPdfUrl = currentUrl;
      onVersionUsed?.(currentVersion);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Gagal membuat dokumen PDF Kesanggupan.';
    }

    const sig =
      currentResult?.signatory ||
      resolvePenetapanSignatory({
        nakerData,
        tanggalMulai: penetapan.tanggalMulai,
        nilaiTotal: penetapan.nilaiTotal,
        branch: penetapan.branch
      });
    const mitraNama = currentResult?.mitraInfo?.nama || penetapan.mitra || '-';
    const mitraPimpinan = currentResult?.mitraInfo?.pimpinan || mitra?.pimpinan || '-';
    const mitraJabatan = currentResult?.mitraInfo?.jabatan || mitra?.jabatan || '-';
    const subtitleTxt = currentResult
      ? `${currentResult.filename} | ${currentResult.pageCount} halaman A4`
      : 'Terjadi kesalahan saat menyusun file PDF';

    dialog.innerHTML = `
      <div class="modal-header">
        <div style="min-width:0;">
          <h1 id="pdf-preview-heading" class="modal-title">Generate PDF Kesanggupan ${escapeHtml(formatOspFoId('kesanggupan', penetapan.id))}</h1>
          <p class="modal-subtitle">${escapeHtml(subtitleTxt)}</p>
        </div>
        <div class="pdf-header-actions">
          <button type="button" class="btn-compact btn-compact-accent" id="ksg-pdf-download-btn" ${currentResult ? '' : 'disabled'}>
            ${iconSpan('download')}Download PDF
          </button>
          ${
            currentUrl
              ? `<a class="btn-compact" id="ksg-pdf-newtab-link" href="${currentUrl}" target="_blank" rel="noopener">${iconSpan('externalLink')}Tab Baru</a>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
              ${iconSpan('close')}
            </button>
          </form>
        </div>
      </div>

      <div class="pen-pdf-toolbar">
        <div class="pen-pdf-toolbar-top">
          <div class="pen-pdf-version-tabs" role="group" aria-label="Pilih format versi PDF Kesanggupan">
            <button
              type="button"
              id="pdf-ver-myta"
              class="pen-pdf-ver-btn ${currentVersion === 'myta' ? 'is-active' : ''}"
              aria-pressed="${currentVersion === 'myta'}"
            >
              Versi MYTA
            </button>
            <button
              type="button"
              id="pdf-ver-manual"
              class="pen-pdf-ver-btn ${currentVersion === 'manual' ? 'is-active' : ''}"
              aria-pressed="${currentVersion === 'manual'}"
            >
              Versi Manual
            </button>
          </div>
          <span class="pen-pdf-page-chip">
            ${currentVersion === 'myta' ? 'Format Surat Persetujuan MYTA (A4 Portrait)' : 'Format Surat Pernyataan Manual (A4 Portrait)'}
          </span>
        </div>

        <div class="pen-signatory-bar">
          <div class="pen-signatory-main">
            <span>Penandatangan Mitra: <strong>${escapeHtml(mitraPimpinan)}</strong> (${escapeHtml(mitraJabatan)}) | ${escapeHtml(mitraNama)}</span>
            <span class="pen-signatory-meta">
              No. Kesanggupan: ${escapeHtml(kesanggupan?.nomorKesanggupan || '-')} | Tgl: ${escapeHtml(formatTanggalIndonesia(kesanggupan?.tanggalKesanggupan))} | Ref. Penetapan: ${escapeHtml(penetapan.nomorSurat || '-')}
            </span>
          </div>
          <span class="pen-signatory-rule">Kepada Yth: ${escapeHtml(sig.jabatan)}</span>
        </div>
      </div>

      <div class="pdf-viewer-body">
        ${
          errorMsg
            ? `<div class="pen-pdf-error" role="alert">${escapeHtml(errorMsg)}</div>`
            : `
              <iframe
                class="pdf-viewer-frame"
                src="${currentUrl}"
                title="Preview PDF ${escapeHtml(currentResult.filename)}"
                width="100%"
                height="600"
              ></iframe>
              <p class="pdf-viewer-fallback">
                Jika pratinjau PDF tidak tampil di dalam modal, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
              </p>
            `
        }
      </div>
    `;

    dialog.querySelector('#pdf-ver-myta')?.addEventListener('click', () => {
      if (currentVersion !== 'myta') renderVersion('myta');
    });
    dialog.querySelector('#pdf-ver-manual')?.addEventListener('click', () => {
      if (currentVersion !== 'manual') renderVersion('manual');
    });
    dialog.querySelector('#ksg-pdf-download-btn')?.addEventListener('click', () => {
      if (!currentResult) return;
      downloadKesanggupanPdf(currentResult);
      onToast?.(`Mengunduh ${currentResult.filename}`);
    });
  };

  renderVersion(currentVersion);
  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openUploadedPdfBlobModal({
  title = 'Preview PDF',
  subtitle = '',
  url,
  fileName = 'dokumen.pdf',
  onClose = null
} = {}) {
  if (!url) return;
  revokeGeneratedPdfUrl();
  const dialog = getPdfModal();
  activePdfModalOnClose = typeof onClose === 'function' ? onClose : null;

  dialog.innerHTML = `
    <div class="modal-header">
      <div style="min-width:0;">
        <h1 id="pdf-preview-heading" class="modal-title">${escapeHtml(title)}</h1>
        <p class="modal-subtitle">${escapeHtml(subtitle || fileName)}</p>
      </div>
      <div class="pdf-header-actions">
        <a class="btn-compact btn-compact-accent" href="${url}" download="${escapeHtml(fileName)}">
          ${iconSpan('download')}Download PDF
        </a>
        <a class="btn-compact" href="${url}" target="_blank" rel="noopener">
          ${iconSpan('externalLink')}Tab Baru
        </a>
        <form method="dialog">
          <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
            ${iconSpan('close')}
          </button>
        </form>
      </div>
    </div>
    <div class="pdf-viewer-body">
      <iframe
        class="pdf-viewer-frame"
        src="${url}"
        title="Preview PDF ${escapeHtml(fileName)}"
        width="100%"
        height="640"
      ></iframe>
      <p class="pdf-viewer-fallback">
        Jika pratinjau PDF tidak tampil di dalam modal, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
      </p>
    </div>
  `;

  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openPesananPdfModal({
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData,
  initialVersion = 'myta',
  initialBoqOrientation = 'portrait',
  onVersionUsed,
  onBoqOrientationUsed,
  onToast
} = {}) {
  if (!penetapan) return;
  const dialog = getPdfModal();
  activePdfModalOnClose = null;
  let currentVersion = initialVersion === 'manual' ? 'manual' : 'myta';
  let currentBoqOrientation = initialBoqOrientation === 'landscape' ? 'landscape' : 'portrait';
  let currentResult = null;
  let currentUrl = null;

  const renderVersion = (version, orientOverride) => {
    currentVersion = version === 'manual' ? 'manual' : 'myta';
    if (orientOverride === 'portrait' || orientOverride === 'landscape') {
      currentBoqOrientation = orientOverride;
    }
    revokeGeneratedPdfUrl();
    currentResult = null;
    currentUrl = null;

    let errorMsg = '';
    try {
      const result = generatePesananPdf({
        version: currentVersion,
        boqOrientation: currentBoqOrientation,
        pesanan,
        kesanggupan,
        penetapan,
        mitra,
        khsData,
        nakerData
      });
      currentResult = result;
      currentUrl = URL.createObjectURL(result.blob);
      activeGeneratedPdfUrl = currentUrl;
      onVersionUsed?.(currentVersion);
      if (currentVersion === 'manual') {
        onBoqOrientationUsed?.(currentBoqOrientation);
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Gagal membuat dokumen PDF Surat Pesanan.';
    }

    const sig =
      currentResult?.signatory ||
      resolvePenetapanSignatory({
        nakerData,
        tanggalMulai: pesanan?.tanggalPesanan || penetapan.tanggalMulai,
        nilaiTotal: penetapan.nilaiTotal,
        branch: penetapan.branch
      });
    const subtitleTxt = currentResult
      ? `${currentResult.filename} | ${currentResult.pageCount} halaman A4`
      : 'Terjadi kesalahan saat menyusun file PDF';

    const orientToggleHtml =
      currentVersion === 'manual'
        ? `
          <div class="pen-pdf-orient-group" role="group" aria-label="Orientasi BOQ versi manual">
            <span class="pen-pdf-orient-label">BOQ:</span>
            <div class="pen-pdf-version-tabs">
              <button
                type="button"
                id="psn-orient-portrait"
                class="pen-pdf-ver-btn ${currentBoqOrientation === 'portrait' ? 'is-active' : ''}"
                aria-pressed="${currentBoqOrientation === 'portrait'}"
              >
                Portrait
              </button>
              <button
                type="button"
                id="psn-orient-landscape"
                class="pen-pdf-ver-btn ${currentBoqOrientation === 'landscape' ? 'is-active' : ''}"
                aria-pressed="${currentBoqOrientation === 'landscape'}"
              >
                Landscape
              </button>
            </div>
          </div>
        `
        : '';

    dialog.innerHTML = `
      <div class="modal-header">
        <div style="min-width:0;">
          <h1 id="pdf-preview-heading" class="modal-title">Generate PDF Surat Pesanan ${escapeHtml(formatOspFoId('pesanan', penetapan.id))}</h1>
          <p class="modal-subtitle">${escapeHtml(subtitleTxt)}</p>
        </div>
        <div class="pdf-header-actions">
          <button type="button" class="btn-compact btn-compact-accent" id="psn-pdf-download-btn" ${currentResult ? '' : 'disabled'}>
            ${iconSpan('download')}Download PDF
          </button>
          ${
            currentUrl
              ? `<a class="btn-compact" id="psn-pdf-newtab-link" href="${currentUrl}" target="_blank" rel="noopener">${iconSpan('externalLink')}Tab Baru</a>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
              ${iconSpan('close')}
            </button>
          </form>
        </div>
      </div>

      <div class="pen-pdf-toolbar">
        <div class="pen-pdf-toolbar-top">
          <div class="pen-pdf-controls-row">
            <div class="pen-pdf-version-tabs" role="group" aria-label="Pilih format versi PDF Surat Pesanan">
              <button
                type="button"
                id="pdf-ver-myta"
                class="pen-pdf-ver-btn ${currentVersion === 'myta' ? 'is-active' : ''}"
                aria-pressed="${currentVersion === 'myta'}"
              >
                Versi MYTA
              </button>
              <button
                type="button"
                id="pdf-ver-manual"
                class="pen-pdf-ver-btn ${currentVersion === 'manual' ? 'is-active' : ''}"
                aria-pressed="${currentVersion === 'manual'}"
              >
                Versi Manual
              </button>
            </div>
            ${orientToggleHtml}
          </div>
          <span class="pen-pdf-page-chip">
            ${
              currentVersion === 'myta'
                ? 'Format Surat Pesanan MYTA (A4 Portrait + BOQ Landscape)'
                : `Format Surat Pesanan Manual (BOQ A4 ${currentBoqOrientation === 'landscape' ? 'Landscape' : 'Portrait'})`
            }
          </span>
        </div>

        <div class="pen-signatory-bar">
          <div class="pen-signatory-main">
            <span>Penandatangan TA: <strong>${escapeHtml(sig.nama || '-')}</strong> (${escapeHtml(sig.jabatan || '-')})</span>
            <span class="pen-signatory-meta">
              No. Pesanan: ${escapeHtml(pesanan?.nomorPesanan || pesanan?.poId || '-')} | Tgl PO: ${escapeHtml(formatTanggalIndonesia(pesanan?.tanggalPesanan))} | Delivery: ${escapeHtml(formatTanggalIndonesia(pesanan?.deliveryDate))}
            </span>
          </div>
          <span class="pen-signatory-rule">Mitra: ${escapeHtml(penetapan.mitra || '-')}</span>
        </div>
      </div>

      <div class="pdf-viewer-body">
        ${
          errorMsg
            ? `<div class="pen-pdf-error" role="alert">${escapeHtml(errorMsg)}</div>`
            : `
              <iframe
                class="pdf-viewer-frame"
                src="${currentUrl}"
                title="Preview PDF ${escapeHtml(currentResult.filename)}"
                width="100%"
                height="600"
              ></iframe>
              <p class="pdf-viewer-fallback">
                Jika pratinjau PDF tidak tampil di dalam modal, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
              </p>
            `
        }
      </div>
    `;

    dialog.querySelector('#pdf-ver-myta')?.addEventListener('click', () => {
      if (currentVersion !== 'myta') renderVersion('myta');
    });
    dialog.querySelector('#pdf-ver-manual')?.addEventListener('click', () => {
      if (currentVersion !== 'manual') renderVersion('manual');
    });
    dialog.querySelector('#psn-orient-portrait')?.addEventListener('click', () => {
      if (currentBoqOrientation !== 'portrait') renderVersion('manual', 'portrait');
    });
    dialog.querySelector('#psn-orient-landscape')?.addEventListener('click', () => {
      if (currentBoqOrientation !== 'landscape') renderVersion('manual', 'landscape');
    });
    dialog.querySelector('#psn-pdf-download-btn')?.addEventListener('click', () => {
      if (!currentResult) return;
      downloadPesananPdf(currentResult);
      onToast?.(`Mengunduh ${currentResult.filename}`);
    });
  };

  renderVersion(currentVersion, currentBoqOrientation);
  if (!dialog.open) {
    dialog.showModal();
  }
}

function buildInstansiDatalistHtml(mitraNames = []) {
  const options = [...new Set(['PT. Telkom Akses', ...mitraNames.filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b, 'id'));
  return `<datalist id="naker-instansi-list">${options
    .map((name) => `<option value="${escapeHtml(name)}"></option>`)
    .join('')}</datalist>`;
}

function renderNakerRoleCardsHtml(roles) {
  return roles
    .map((role, idx) => {
      const catOptions = NAKER_CATEGORIES.map(
        (cat) => `<option value="${escapeHtml(cat)}" ${role.kategori === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
      ).join('');
      const badgeText = idx === 0 ? 'Jabatan Utama' : `Additional #${idx + 1}`;
      return `
        <div class="naker-role-card" data-naker-role-idx="${idx}" data-role-id="${escapeHtml(role.id || '')}">
          <div class="naker-role-card-head">
            <span class="naker-role-card-label">${badgeText}</span>
            ${
              roles.length > 1
                ? `<button type="button" class="btn-compact btn-danger-ghost" data-remove-naker-role="${idx}" aria-label="Hapus ${badgeText}">${iconSpan('trash')}Hapus</button>`
                : ''
            }
          </div>
          <div class="naker-role-grid">
            <div class="form-field">
              <label class="form-label" for="naker-role-title-${idx}">Nama Jabatan <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-role-title-${idx}"
                name="role_jabatan"
                class="form-input"
                type="text"
                value="${escapeHtml(role.jabatan || '')}"
                placeholder="Contoh: GM REGIONAL SULBAGSEL"
                required
                aria-invalid="false"
                data-error="naker-role-title-err-${idx}"
                data-required-msg="Nama jabatan wajib diisi."
              />
              <span id="naker-role-title-err-${idx}" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-role-cat-${idx}">Kategori <span class="form-required" aria-hidden="true">*</span></label>
              <select
                id="naker-role-cat-${idx}"
                name="role_kategori"
                class="form-select"
                required
                aria-invalid="false"
                data-error="naker-role-cat-err-${idx}"
              >
                ${catOptions}
              </select>
              <span id="naker-role-cat-err-${idx}" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-role-start-${idx}">Periode Awal</label>
              <input
                id="naker-role-start-${idx}"
                name="role_start"
                class="form-input tabular-nums"
                type="date"
                value="${escapeHtml(role.startDate || '')}"
                aria-invalid="false"
              />
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-role-end-${idx}">Periode Akhir</label>
              <input
                id="naker-role-end-${idx}"
                name="role_end"
                class="form-input tabular-nums"
                type="date"
                value="${escapeHtml(role.endDate || '')}"
                aria-invalid="false"
                data-error="naker-role-end-err-${idx}"
              />
              <span id="naker-role-end-err-${idx}" class="field-error-msg"></span>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function captureNakerFormState(dialog) {
  const form = dialog.querySelector('#naker-edit-form');
  if (!form) return null;
  const nama = form.querySelector('#naker-input-nama')?.value ?? '';
  const nik = form.querySelector('#naker-input-nik')?.value ?? '';
  const instansi = form.querySelector('#naker-input-instansi')?.value ?? '';
  const roleCards = [...form.querySelectorAll('[data-naker-role-idx]')];
  const roles = roleCards.map((card, idx) => ({
    id: card.dataset.roleId || `role-${Date.now()}-${idx}`,
    jabatan: card.querySelector('[name="role_jabatan"]')?.value ?? '',
    kategori: card.querySelector('[name="role_kategori"]')?.value ?? NAKER_CATEGORIES[2],
    startDate: card.querySelector('[name="role_start"]')?.value ?? '',
    endDate: card.querySelector('[name="role_end"]')?.value ?? ''
  }));
  return { nama, nik, instansi, roles };
}

function validateNakerForm(form) {
  let firstInvalid = null;
  const baseFields = [
    form.querySelector('#naker-input-nama'),
    form.querySelector('#naker-input-nik'),
    form.querySelector('#naker-input-instansi')
  ];
  for (const field of baseFields) {
    if (!field) continue;
    if (!validateFormField(field) && !firstInvalid) {
      firstInvalid = field;
    }
  }
  const roleCards = [...form.querySelectorAll('[data-naker-role-idx]')];
  for (const card of roleCards) {
    const titleEl = card.querySelector('[name="role_jabatan"]');
    const startEl = card.querySelector('[name="role_start"]');
    const endEl = card.querySelector('[name="role_end"]');
    if (titleEl && !validateFormField(titleEl) && !firstInvalid) {
      firstInvalid = titleEl;
    }
    if (startEl && endEl) {
      const s = startEl.value.trim();
      const e = endEl.value.trim();
      if (s && e && e < s) {
        setFieldInvalid(endEl, 'Periode akhir tidak boleh lebih awal dari periode awal.');
        if (!firstInvalid) firstInvalid = endEl;
      } else {
        clearFieldInvalid(endEl);
      }
    }
  }
  return firstInvalid;
}

function bindNakerFormValidation(form) {
  form.querySelectorAll('input[required], select[required]').forEach((field) => {
    field.addEventListener('blur', () => validateFormField(field));
    field.addEventListener('input', () => {
      if (field.classList.contains('is-invalid')) validateFormField(field);
    });
  });
  form.querySelectorAll('[data-naker-role-idx]').forEach((card) => {
    const startEl = card.querySelector('[name="role_start"]');
    const endEl = card.querySelector('[name="role_end"]');
    const checkDates = () => {
      const s = startEl?.value.trim() || '';
      const e = endEl?.value.trim() || '';
      if (endEl && s && e && e < s) {
        setFieldInvalid(endEl, 'Periode akhir tidak boleh lebih awal dari periode awal.');
      } else if (endEl) {
        clearFieldInvalid(endEl);
      }
    };
    startEl?.addEventListener('change', checkDates);
    endEl?.addEventListener('change', checkDates);
  });
}

export function openNakerDetailModal(
  initialPerson,
  { mitraNames = [], onNakerUpdated, onNakerDeleted, startInEdit = false, focusNewRole = false } = {}
) {
  if (!initialPerson) return;
  let currentPerson = {
    ...initialPerson,
    jabatanList: normalizeJabatanList(initialPerson.jabatanList, initialPerson.id)
  };
  let draftRoles = currentPerson.jabatanList.map((r) => ({ ...r }));
  let pendingFocusIdx = -1;

  const renderView = () => {
    const primary = getPrimaryJabatan(currentPerson);
    const rolesHtml = currentPerson.jabatanList.length
      ? currentPerson.jabatanList
          .map(
            (r, idx) => `
              <div class="naker-role-view-item">
                <div class="naker-role-view-main">
                  <span class="naker-role-view-title">${escapeHtml(r.jabatan)}</span>
                  <span class="naker-role-view-meta">
                    ${idx === 0 ? 'Jabatan Utama' : `Additional #${idx + 1}`} | ${escapeHtml(formatPeriodRange(r.startDate, r.endDate))}
                  </span>
                </div>
                <span class="badge badge-neutral">${escapeHtml(r.kategori)}</span>
              </div>
            `
          )
          .join('')
      : `<p class="form-hint">Belum ada jabatan tercatat.</p>`;

    renderAndOpen({
      title: currentPerson.nama,
      subtitle: `NIK: ${currentPerson.nik || '-'} | ${currentPerson.instansi || 'PT. Telkom Akses'}`,
      badgeHtml: `<span class="badge badge-done tabular-nums">${currentPerson.jabatanList.length} jabatan</span>`,
      wide: true,
      closedBy: 'any',
      bodyHtml: `
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-label">Nama Lengkap</span>
            <span class="detail-value">${escapeHtml(currentPerson.nama)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">NIK</span>
            <span class="detail-value tabular-nums">${escapeHtml(currentPerson.nik || '-')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Instansi</span>
            <span class="detail-value">${escapeHtml(currentPerson.instansi || 'PT. Telkom Akses')}</span>
          </div>
          <div class="detail-field">
            <span class="detail-label">Kategori Utama</span>
            <span class="detail-value">${escapeHtml(primary.kategori || '-')}</span>
          </div>
        </div>

        <section aria-labelledby="naker-roles-view-heading">
          <div class="section-header-inline">
            <h2 class="detail-section-title" id="naker-roles-view-heading">Riwayat Jabatan &amp; Additional (${currentPerson.jabatanList.length})</h2>
            <button type="button" class="btn-compact btn-compact-accent" id="naker-quick-add-role-btn">
              ${iconSpan('plus')}Tambah Jabatan Additional
            </button>
          </div>
          <div class="naker-role-view-list">${rolesHtml}</div>
        </section>
      `,
      footerHtml: `
        <div class="modal-footer-between">
          <button type="button" class="btn btn-danger" id="naker-detail-delete-btn">
            ${iconSpan('trash')}Hapus Naker
          </button>
          <div class="modal-footer-group">
            <button type="button" class="btn btn-secondary" id="naker-detail-edit-btn">
              ${iconSpan('edit')}Edit
            </button>
            <form method="dialog">
              <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
            </form>
          </div>
        </div>
      `,
      onMount: (dlg) => {
        dlg.querySelector('#naker-detail-edit-btn')?.addEventListener('click', () => {
          draftRoles = currentPerson.jabatanList.map((r) => ({ ...r }));
          if (!draftRoles.length) {
            draftRoles.push({ id: '', jabatan: '', kategori: NAKER_CATEGORIES[2], startDate: '', endDate: '' });
          }
          pendingFocusIdx = -1;
          renderEdit();
        });
        dlg.querySelector('#naker-quick-add-role-btn')?.addEventListener('click', () => {
          draftRoles = currentPerson.jabatanList.map((r) => ({ ...r }));
          const lastCat = draftRoles[draftRoles.length - 1]?.kategori || NAKER_CATEGORIES[2];
          draftRoles.push({
            id: `${currentPerson.id}-r-${Date.now()}`,
            jabatan: '',
            kategori: lastCat,
            startDate: '',
            endDate: ''
          });
          pendingFocusIdx = draftRoles.length - 1;
          renderEdit();
        });
        dlg.querySelector('#naker-detail-delete-btn')?.addEventListener('click', () => {
          openConfirmDeleteModal({
            title: `Hapus "${currentPerson.nama}"?`,
            message: 'Apakah Anda yakin ingin menghapus data personel ini beserta seluruh riwayat jabatannya?',
            items: [
              {
                nama: currentPerson.nama,
                kontrak: `NIK: ${currentPerson.nik || '-'} | ${primary.jabatan}`
              }
            ],
            confirmLabel: 'Ya, Hapus',
            warningNote:
              'Penghapusan disimpan lokal di browser dan langsung memengaruhi pemilihan pejabat tanda tangan pada PDF Penetapan.',
            listAriaLabel: 'Detail naker yang akan dihapus',
            onConfirm: async () => {
              deleteNakerRecords([currentPerson.id]);
              if (dlg.open) dlg.close();
              onNakerDeleted?.([String(currentPerson.id)], [currentPerson.nama]);
            }
          });
        });
      }
    });
  };

  const renderEdit = (formValues = null) => {
    const vals = formValues || {
      nama: currentPerson.nama || '',
      nik: currentPerson.nik || '',
      instansi: currentPerson.instansi || 'PT. Telkom Akses'
    };

    renderAndOpen({
      title: `Edit Naker: ${currentPerson.nama}`,
      subtitle: 'Tambahkan jabatan additional agar satu personel dapat memegang beberapa jabatan sesuai periode berlaku.',
      wide: true,
      closedBy: 'none',
      bodyHtml: `
        ${buildInstansiDatalistHtml(mitraNames)}
        <form id="naker-edit-form" novalidate aria-labelledby="modal-heading">
          <div class="edit-form-grid">
            <div class="form-field span-2">
              <label class="form-label" for="naker-input-nama">Nama Lengkap <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-nama"
                name="nama"
                class="form-input"
                type="text"
                value="${escapeHtml(vals.nama)}"
                required
                aria-invalid="false"
                data-error="naker-nama-err"
                data-required-msg="Nama lengkap wajib diisi."
              />
              <span id="naker-nama-err" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-input-nik">NIK <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-nik"
                name="nik"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(vals.nik)}"
                required
                aria-invalid="false"
                data-error="naker-nik-err"
                data-required-msg="NIK wajib diisi."
                autocorrect="off"
                spellcheck="false"
              />
              <span id="naker-nik-err" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-input-instansi">Instansi <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-instansi"
                name="instansi"
                class="form-input"
                type="text"
                list="naker-instansi-list"
                value="${escapeHtml(vals.instansi)}"
                required
                aria-invalid="false"
                data-error="naker-instansi-err"
                data-required-msg="Instansi wajib diisi."
              />
              <span id="naker-instansi-err" class="field-error-msg"></span>
            </div>
          </div>

          <fieldset class="edit-fieldset" style="margin-top:16px;">
            <div class="section-header-inline">
              <legend class="edit-legend" style="padding:0;">Jabatan &amp; Periode Berlaku (${draftRoles.length})</legend>
              <button type="button" class="btn-compact btn-compact-accent" id="naker-add-role-btn">
                ${iconSpan('plus')}Tambah Jabatan Additional
              </button>
            </div>
            <div class="naker-role-edit-list">${renderNakerRoleCardsHtml(draftRoles)}</div>
          </fieldset>
        </form>
      `,
      footerHtml: `
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="naker-edit-cancel-btn">Batal</button>
          <button type="button" class="btn btn-primary" id="naker-edit-save-btn">
            ${iconSpan('check')}Simpan Perubahan
          </button>
        </div>
      `,
      onMount: (dlg) => {
        const form = dlg.querySelector('#naker-edit-form');
        bindNakerFormValidation(form);

        if (pendingFocusIdx >= 0) {
          dlg.querySelector(`#naker-role-title-${pendingFocusIdx}`)?.focus();
          pendingFocusIdx = -1;
        }

        dlg.querySelector('#naker-add-role-btn')?.addEventListener('click', () => {
          const snap = captureNakerFormState(dlg);
          const lastCat = snap?.roles[snap.roles.length - 1]?.kategori || NAKER_CATEGORIES[2];
          draftRoles = [
            ...(snap?.roles || draftRoles),
            { id: `${currentPerson.id}-r-${Date.now()}`, jabatan: '', kategori: lastCat, startDate: '', endDate: '' }
          ];
          pendingFocusIdx = draftRoles.length - 1;
          renderEdit(snap);
        });

        dlg.querySelectorAll('[data-remove-naker-role]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.removeNakerRole);
            const snap = captureNakerFormState(dlg);
            if (!snap || snap.roles.length <= 1) return;
            draftRoles = snap.roles.filter((_, i) => i !== idx);
            renderEdit(snap);
          });
        });

        dlg.querySelector('#naker-edit-cancel-btn')?.addEventListener('click', () => {
          renderView();
        });

        dlg.querySelector('#naker-edit-save-btn')?.addEventListener('click', () => {
          const firstBad = validateNakerForm(form);
          if (firstBad) {
            firstBad.focus();
            return;
          }
          const snap = captureNakerFormState(dlg);
          const updated = {
            ...currentPerson,
            nama: snap.nama.trim(),
            nik: snap.nik.trim(),
            instansi: snap.instansi.trim(),
            jabatanList: normalizeJabatanList(snap.roles, currentPerson.id)
          };
          const { record, persisted } = saveNakerOverride(updated);
          if (record) {
            currentPerson = record;
            onNakerUpdated?.(record, persisted);
          }
          renderView();
        });
      }
    });
  };

  if (startInEdit) {
    if (focusNewRole) {
      const lastCat = draftRoles[draftRoles.length - 1]?.kategori || NAKER_CATEGORIES[2];
      draftRoles.push({
        id: `${currentPerson.id}-r-${Date.now()}`,
        jabatan: '',
        kategori: lastCat,
        startDate: '',
        endDate: ''
      });
      pendingFocusIdx = draftRoles.length - 1;
    }
    renderEdit();
  } else {
    renderView();
  }
}

export function openAddNakerModal({
  existingItems = [],
  mitraNames = [],
  defaultKategori = '',
  onNakerCreated
} = {}) {
  const initCat = NAKER_CATEGORIES.includes(defaultKategori) ? defaultKategori : NAKER_CATEGORIES[2];
  let draftRoles = [
    { id: `new-r-0`, jabatan: '', kategori: initCat, startDate: '', endDate: '' }
  ];
  let pendingFocusIdx = -1;

  const renderForm = (formValues = null) => {
    const vals = formValues || {
      nama: '',
      nik: '',
      instansi: 'PT. Telkom Akses'
    };

    renderAndOpen({
      title: 'Tambah Naker Baru',
      subtitle: 'Satu personel dapat langsung memiliki lebih dari satu jabatan (Jabatan Additional) dengan periode masing-masing.',
      wide: true,
      closedBy: 'none',
      bodyHtml: `
        ${buildInstansiDatalistHtml(mitraNames)}
        <form id="naker-edit-form" novalidate aria-labelledby="modal-heading">
          <div class="edit-form-grid">
            <div class="form-field span-2">
              <label class="form-label" for="naker-input-nama">Nama Lengkap <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-nama"
                name="nama"
                class="form-input"
                type="text"
                value="${escapeHtml(vals.nama)}"
                placeholder="Nama lengkap personel"
                required
                aria-invalid="false"
                data-error="naker-nama-err"
                data-required-msg="Nama lengkap wajib diisi."
              />
              <span id="naker-nama-err" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-input-nik">NIK <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-nik"
                name="nik"
                class="form-input tabular-nums"
                type="text"
                value="${escapeHtml(vals.nik)}"
                placeholder="Nomor Induk Karyawan"
                required
                aria-invalid="false"
                data-error="naker-nik-err"
                data-required-msg="NIK wajib diisi."
                autocorrect="off"
                spellcheck="false"
              />
              <span id="naker-nik-err" class="field-error-msg"></span>
            </div>
            <div class="form-field">
              <label class="form-label" for="naker-input-instansi">Instansi <span class="form-required" aria-hidden="true">*</span></label>
              <input
                id="naker-input-instansi"
                name="instansi"
                class="form-input"
                type="text"
                list="naker-instansi-list"
                value="${escapeHtml(vals.instansi)}"
                placeholder="PT. Telkom Akses atau nama Mitra"
                required
                aria-invalid="false"
                data-error="naker-instansi-err"
                data-required-msg="Instansi wajib diisi."
              />
              <span id="naker-instansi-err" class="field-error-msg"></span>
            </div>
          </div>

          <fieldset class="edit-fieldset" style="margin-top:16px;">
            <div class="section-header-inline">
              <legend class="edit-legend" style="padding:0;">Jabatan &amp; Periode Berlaku (${draftRoles.length})</legend>
              <button type="button" class="btn-compact btn-compact-accent" id="naker-add-role-btn">
                ${iconSpan('plus')}Tambah Jabatan Additional
              </button>
            </div>
            <div class="naker-role-edit-list">${renderNakerRoleCardsHtml(draftRoles)}</div>
          </fieldset>
        </form>
      `,
      footerHtml: `
        <div class="modal-footer-split">
          <form method="dialog">
            <button type="submit" value="cancel" class="btn btn-secondary">Batal</button>
          </form>
          <button type="button" class="btn btn-primary" id="naker-add-save-btn">
            ${iconSpan('plus')}Simpan Naker
          </button>
        </div>
      `,
      onMount: (dlg) => {
        const form = dlg.querySelector('#naker-edit-form');
        bindNakerFormValidation(form);

        if (pendingFocusIdx >= 0) {
          dlg.querySelector(`#naker-role-title-${pendingFocusIdx}`)?.focus();
          pendingFocusIdx = -1;
        }

        dlg.querySelector('#naker-add-role-btn')?.addEventListener('click', () => {
          const snap = captureNakerFormState(dlg);
          const lastCat = snap?.roles[snap.roles.length - 1]?.kategori || initCat;
          draftRoles = [
            ...(snap?.roles || draftRoles),
            { id: `new-r-${Date.now()}`, jabatan: '', kategori: lastCat, startDate: '', endDate: '' }
          ];
          pendingFocusIdx = draftRoles.length - 1;
          renderForm(snap);
        });

        dlg.querySelectorAll('[data-remove-naker-role]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.removeNakerRole);
            const snap = captureNakerFormState(dlg);
            if (!snap || snap.roles.length <= 1) return;
            draftRoles = snap.roles.filter((_, i) => i !== idx);
            renderForm(snap);
          });
        });

        dlg.querySelector('#naker-add-save-btn')?.addEventListener('click', () => {
          const firstBad = validateNakerForm(form);
          if (firstBad) {
            firstBad.focus();
            return;
          }
          const snap = captureNakerFormState(dlg);
          const { record, persisted } = createNakerRecord(
            {
              nama: snap.nama,
              nik: snap.nik,
              instansi: snap.instansi,
              jabatanList: snap.roles
            },
            existingItems
          );
          if (dlg.open) dlg.close();
          onNakerCreated?.(record, persisted);
        });
      }
    });
  };

  renderForm();
}

function formatIsoSlashShort(iso) {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
}

export function openUploadedImagePreviewModal({
  title = 'Preview Gambar',
  subtitle = '',
  url,
  fileName = 'bukti.png',
  onClose = null
} = {}) {
  if (!url) return;
  revokeGeneratedPdfUrl();
  const dialog = getPdfModal();
  activePdfModalOnClose = typeof onClose === 'function' ? onClose : null;

  dialog.innerHTML = `
    <div class="modal-header">
      <div style="min-width:0;">
        <h1 id="pdf-preview-heading" class="modal-title">${escapeHtml(title)}</h1>
        <p class="modal-subtitle">${escapeHtml(subtitle || fileName)}</p>
      </div>
      <div class="pdf-header-actions">
        <a class="btn-compact btn-compact-accent" href="${url}" download="${escapeHtml(fileName)}">
          ${iconSpan('download')}Download
        </a>
        <a class="btn-compact" href="${url}" target="_blank" rel="noopener">
          ${iconSpan('externalLink')}Tab Baru
        </a>
        <form method="dialog">
          <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview gambar" autofocus>
            ${iconSpan('close')}
          </button>
        </form>
      </div>
    </div>
    <div class="ut-img-preview-wrap">
      <img
        src="${url}"
        alt="Bukti ${escapeHtml(fileName)}"
        class="ut-img-preview-el"
      />
    </div>
  `;

  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openUtAbdGenerateModal({
  utAbd,
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  nakerData,
  initialDocKey = 'baut-0',
  onToast
} = {}) {
  if (!penetapan) return;
  const dialog = getPdfModal();
  activePdfModalOnClose = null;

  const deliveryDateIso = utAbd?.deliveryDateIso || resolveDeliveryDateIso(pesanan, penetapan);
  const grouping = computeUtAbdGrouping(
    utAbd?.lopItems || [],
    deliveryDateIso,
    utAbd?.bautNumbersByDate || {}
  );
  const utId = utAbd?.id ? normalizeUtAbdId(utAbd.id) : formatOspFoId('ujiTerima', penetapan.id);
  const jenisLabel = String(utAbd?.jenisTagihan || 'PENUH').toUpperCase();

  const effectiveUtAbd = {
    ...(utAbd || {}),
    id: utId,
    penetapanId: penetapan.id,
    jenisTagihan: jenisLabel,
    deliveryDateIso,
    baAbdDateIso: utAbd?.baAbdDateIso || grouping.baAbdDateIso,
    nomorBaAbd: utAbd?.nomorBaAbd || '-'
  };

  const docEntries = [
    ...grouping.groups.map((grp, idx) => ({
      key: `baut-${idx}`,
      kind: 'baut',
      group: grp,
      title: `BAUT Kelompok #${grp.groupIndex}`,
      nomor: grp.nomorBaut || '-',
      dateIso: grp.utDateIso,
      dateLabel: formatIsoSlashShort(grp.utDateIso),
      metaLabel: `${grp.lops.length} LOP`
    })),
    {
      key: 'ba-abd',
      kind: 'ba-abd',
      group: null,
      title: 'BA ABD (As-Built Drawing)',
      nomor: effectiveUtAbd.nomorBaAbd || '-',
      dateIso: effectiveUtAbd.baAbdDateIso,
      dateLabel: formatIsoSlashShort(effectiveUtAbd.baAbdDateIso),
      metaLabel: `${grouping.allLops.length} Lokasi`
    }
  ];

  let activeKey = docEntries.some((d) => d.key === initialDocKey)
    ? initialDocKey
    : docEntries[0]?.key || 'ba-abd';
  let currentResult = null;
  let currentUrl = null;

  const generateEntry = (entry) => {
    if (entry.kind === 'baut') {
      return generateBautPdf({
        group: entry.group,
        utAbd: effectiveUtAbd,
        pesanan,
        kesanggupan,
        penetapan,
        mitra,
        nakerData
      });
    }
    return generateBaAbdPdf({
      utAbd: effectiveUtAbd,
      pesanan,
      kesanggupan,
      penetapan,
      mitra,
      nakerData
    });
  };

  const downloadEntry = (entry) => {
    try {
      const res =
        entry.kind === 'baut'
          ? downloadBautPdf({
              group: entry.group,
              utAbd: effectiveUtAbd,
              pesanan,
              kesanggupan,
              penetapan,
              mitra,
              nakerData
            })
          : downloadBaAbdPdf({
              utAbd: effectiveUtAbd,
              pesanan,
              kesanggupan,
              penetapan,
              mitra,
              nakerData
            });
      onToast?.(`Mengunduh ${res.filename}`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Gagal mengunduh dokumen PDF.');
    }
  };

  const renderDoc = (docKey) => {
    const entry = docEntries.find((d) => d.key === docKey) || docEntries[0];
    if (!entry) return;
    activeKey = entry.key;

    revokeGeneratedPdfUrl();
    currentResult = null;
    currentUrl = null;

    let errorMsg = '';
    try {
      currentResult = generateEntry(entry);
      currentUrl = URL.createObjectURL(currentResult.blob);
      activeGeneratedPdfUrl = currentUrl;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Gagal menyusun dokumen PDF.';
    }

    const subtitleTxt = currentResult
      ? `${currentResult.filename} | ${currentResult.pageCount} halaman A4`
      : 'Terjadi kesalahan saat menyusun dokumen PDF';

    const selectorCardsHtml = docEntries
      .map((item) => {
        const isActive = item.key === activeKey;
        return `
          <div class="ut-gen-doc-card ${isActive ? 'is-active' : ''}">
            <button
              type="button"
              class="ut-gen-doc-select"
              data-ut-gen-key="${escapeHtml(item.key)}"
              aria-pressed="${String(isActive)}"
            >
              <span class="ut-gen-doc-title">${escapeHtml(item.title)}</span>
              <span class="ut-gen-doc-sub tabular-nums">${escapeHtml(item.dateLabel)} | ${escapeHtml(item.metaLabel)}</span>
              <span class="ut-gen-doc-nomor tabular-nums">${escapeHtml(item.nomor)}</span>
            </button>
            <button
              type="button"
              class="icon-btn ut-gen-doc-dl"
              data-ut-gen-dl="${escapeHtml(item.key)}"
              aria-label="Download ${escapeHtml(item.title)}"
              title="Download ${escapeHtml(item.title)}"
            >
              ${iconSpan('download')}
            </button>
          </div>
        `;
      })
      .join('');

    dialog.innerHTML = `
      <div class="modal-header">
        <div style="min-width:0;">
          <h1 id="pdf-preview-heading" class="modal-title">Generate BAUT &amp; BA ABD (${escapeHtml(utId)} - ${escapeHtml(jenisLabel)})</h1>
          <p class="modal-subtitle">${escapeHtml(subtitleTxt)}</p>
        </div>
        <div class="pdf-header-actions">
          <button type="button" class="btn-compact btn-compact-accent" id="ut-pdf-download-btn" ${currentResult ? '' : 'disabled'}>
            ${iconSpan('download')}Download PDF
          </button>
          ${
            currentUrl
              ? `<a class="btn-compact" href="${currentUrl}" target="_blank" rel="noopener">${iconSpan('externalLink')}Tab Baru</a>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
              ${iconSpan('close')}
            </button>
          </form>
        </div>
      </div>

      <div class="ut-gen-doc-strip" role="group" aria-label="Daftar dokumen BAUT dan BA ABD">
        ${selectorCardsHtml}
      </div>

      <div class="pdf-viewer-body">
        ${
          errorMsg
            ? `<div class="psn-parse-error" role="alert" style="margin:16px;">${iconSpan('alertTriangle')}<span>${escapeHtml(errorMsg)}</span></div>`
            : `
              <iframe
                class="pdf-viewer-frame"
                src="${currentUrl}"
                title="Preview ${escapeHtml(entry.title)}"
                width="100%"
                height="600"
              ></iframe>
              <p class="pdf-viewer-fallback">
                Jika pratinjau PDF tidak tampil di dalam jendela ini, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
              </p>
            `
        }
      </div>
    `;

    dialog.querySelector('#ut-pdf-download-btn')?.addEventListener('click', () => {
      downloadEntry(entry);
    });

    dialog.querySelectorAll('[data-ut-gen-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKey = btn.dataset.utGenKey;
        if (nextKey && nextKey !== activeKey) {
          renderDoc(nextKey);
        }
      });
    });

    dialog.querySelectorAll('[data-ut-gen-dl]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const target = docEntries.find((d) => d.key === btn.dataset.utGenDl);
        if (target) downloadEntry(target);
      });
    });
  };

  renderDoc(activeKey);
  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openBoqOcrReviewModal({ lop, result, khsSheet = null, onApply } = {}) {
  if (!result) return;
  const rows = (result.items || []).map((item) => ({
    ...item,
    include: Boolean(item.matchedKhs || item.suggestedDesignator || item.status !== 'error'),
    editDesignator: item.designator || item.suggestedDesignator || item.rawDesignator || '',
    editAktual: Number.isFinite(Number(item.aktual)) ? Number(item.aktual) : 0
  }));

  let filterStatus = 'all';
  const khsOptionsHtml = (khsSheet?.items || [])
    .map((k) => `<option value="${escapeHtml(k.designator)}"></option>`)
    .join('');

  const renderModal = () => {
    const visibleRows = rows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => filterStatus === 'all' || r.status === filterStatus);
    const meta = result.metadata || {};

    const bodyHtml = `
      <div class="akt-hitl-meta">
        <span>Sumber: <strong>${escapeHtml(result.sourceType || 'pdf')}</strong></span>
        <span>WBS: <strong class="tabular-nums">${escapeHtml(meta.wbs || 'TIDAK ADA')}</strong></span>
        <span>PID: <strong class="tabular-nums">${escapeHtml(meta.pid || 'TIDAK ADA')}</strong></span>
        <span>LOP: <strong>${escapeHtml(meta.lopName || 'TIDAK ADA')}</strong></span>
      </div>

      ${
        Array.isArray(result.warnings) && result.warnings.length
          ? `<div class="psn-parse-error" role="status">${iconSpan('alertTriangle')}<span>${escapeHtml(result.warnings.join(' '))}</span></div>`
          : ''
      }

      <div class="akt-hitl-filters" role="group" aria-label="Filter status verifikasi OCR">
        <button type="button" class="btn-compact ${filterStatus === 'all' ? 'is-active' : ''}" data-hitl-filter="all">Semua (${rows.length})</button>
        <button type="button" class="btn-compact ${filterStatus === 'valid' ? 'is-active' : ''}" data-hitl-filter="valid">Valid (${rows.filter((r) => r.status === 'valid').length})</button>
        <button type="button" class="btn-compact ${filterStatus === 'warning' ? 'is-active' : ''}" data-hitl-filter="warning">Peringatan (${rows.filter((r) => r.status === 'warning').length})</button>
        <button type="button" class="btn-compact ${filterStatus === 'error' ? 'is-active' : ''}" data-hitl-filter="error">Error (${rows.filter((r) => r.status === 'error').length})</button>
      </div>

      <datalist id="akt-hitl-khs-list">${khsOptionsHtml}</datalist>

      <div class="akt-hitl-list">
        ${
          visibleRows.length
            ? visibleRows
                .map(({ r, idx }) => {
                  const statusBadge =
                    r.status === 'valid'
                      ? `<span class="badge badge-done">Valid</span>`
                      : r.status === 'warning'
                        ? `<span class="badge badge-warn">Peringatan (${r.confidence}%)</span>`
                        : `<span class="badge badge-alert">Error (${r.confidence}%)</span>`;
                  return `
                    <div class="akt-hitl-row is-${escapeHtml(r.status)}" data-hitl-idx="${idx}">
                      <div class="akt-hitl-row-top">
                        <label class="akt-hitl-check">
                          <input type="checkbox" class="checkbox-native" data-hitl-include="${idx}" ${r.include ? 'checked' : ''} />
                          <span class="tabular-nums">#${r.rowIndex}</span>
                        </label>
                        ${statusBadge}
                        ${r.isNewDesignator ? `<span class="badge badge-ok">Baru (Tambah)</span>` : ''}
                        ${r.mathStatus === 'passed' ? `<span class="badge badge-neutral">Rumus OK</span>` : r.mathStatus === 'failed' ? `<span class="badge badge-alert">Rumus Selisih</span>` : ''}
                      </div>

                      ${
                        r.cropDataUrl
                          ? `<div class="akt-hitl-crop-wrap"><img src="${r.cropDataUrl}" alt="Potongan gambar scan baris ${r.rowIndex}" class="akt-hitl-crop-img" /></div>`
                          : ''
                      }

                      <div class="akt-hitl-fields">
                        <div class="form-field">
                          <label class="form-label" for="hitl-des-${idx}">Designator</label>
                          <input id="hitl-des-${idx}" list="akt-hitl-khs-list" class="form-input" type="text" value="${escapeHtml(r.editDesignator)}" data-hitl-des="${idx}" />
                          ${
                            r.suggestedDesignator && r.suggestedDesignator !== r.editDesignator
                              ? `<button type="button" class="btn-compact akt-hitl-suggest" data-hitl-apply-sug="${idx}">Pakai saran: ${escapeHtml(r.suggestedDesignator)}</button>`
                              : ''
                          }
                        </div>
                        <div class="form-field akt-hitl-qty-field">
                          <label class="form-label" for="hitl-qty-${idx}">Qty Aktual</label>
                          <input id="hitl-qty-${idx}" class="form-input tabular-nums" type="number" min="0" step="0.01" value="${escapeHtml(String(r.editAktual))}" data-hitl-qty="${idx}" />
                        </div>
                        <div class="akt-hitl-ref tabular-nums">
                          <span>DRM: ${r.drm !== null ? r.drm : '-'}</span>
                          <span>+ ${r.tambah !== null ? r.tambah : '-'}</span>
                          <span>- ${r.kurang !== null ? r.kurang : '-'}</span>
                        </div>
                      </div>
                      ${
                        Array.isArray(r.reasons) && r.reasons.length
                          ? `<p class="akt-hitl-reason">${escapeHtml(r.reasons.join(' '))}</p>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')
            : `<p class="form-hint">Tidak ada baris dengan filter status ini.</p>`
        }
      </div>
    `;

    renderAndOpen({
      title: `Review Hasil Ekstraksi BOQ (${lop?.displayName || 'LOP'})`,
      subtitle: 'Periksa item Kuning/Merah sebelum menerapkan kuantitas ke tabel BOQ Aktual.',
      wide: true,
      closedBy: 'none',
      bodyHtml,
      footerHtml: `
        <div class="modal-footer-split">
          <button type="button" class="btn btn-secondary" id="hitl-cancel-btn">Tutup</button>
          <button type="button" class="btn btn-primary" id="hitl-apply-btn">
            ${iconSpan('check')}Terapkan ke BOQ (${rows.filter((r) => r.include).length} Item)
          </button>
        </div>
      `,
      onMount: (dlg) => {
        const applyBtn = dlg.querySelector('#hitl-apply-btn');
        const refreshApplyLabel = () => {
          if (applyBtn) {
            applyBtn.innerHTML = `${iconSpan('check')}Terapkan ke BOQ (${rows.filter((r) => r.include).length} Item)`;
          }
        };

        dlg.querySelector('#hitl-cancel-btn')?.addEventListener('click', () => {
          if (dlg.open) dlg.close();
        });

        dlg.querySelectorAll('[data-hitl-filter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            filterStatus = btn.dataset.hitlFilter || 'all';
            renderModal();
          });
        });

        dlg.querySelectorAll('[data-hitl-include]').forEach((cb) => {
          cb.addEventListener('change', () => {
            const idx = Number(cb.dataset.hitlInclude);
            if (rows[idx]) rows[idx].include = cb.checked;
            refreshApplyLabel();
          });
        });

        dlg.querySelectorAll('[data-hitl-des]').forEach((inp) => {
          inp.addEventListener('input', () => {
            const idx = Number(inp.dataset.hitlDes);
            if (rows[idx]) rows[idx].editDesignator = inp.value;
          });
        });

        dlg.querySelectorAll('[data-hitl-qty]').forEach((inp) => {
          inp.addEventListener('input', () => {
            const idx = Number(inp.dataset.hitlQty);
            const num = Number(inp.value);
            if (rows[idx]) rows[idx].editAktual = Number.isFinite(num) && num >= 0 ? num : 0;
          });
        });

        dlg.querySelectorAll('[data-hitl-apply-sug]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.hitlApplySug);
            if (rows[idx]?.suggestedDesignator) {
              rows[idx].editDesignator = rows[idx].suggestedDesignator;
              rows[idx].matchedKhs = true;
              rows[idx].include = true;
              rows[idx].status = 'valid';
              rows[idx].reasons = [];
              renderModal();
            }
          });
        });

        applyBtn?.addEventListener('click', () => {
          const accepted = rows
            .filter((r) => r.include && String(r.editDesignator || '').trim())
            .map((r) => ({
              designator: String(r.editDesignator).trim(),
              aktual: Math.max(0, Number(r.editAktual) || 0),
              useMaterial: Boolean(r.useMaterial)
            }));
          if (dlg.open) dlg.close();
          onApply?.(accepted);
        });
      }
    });
  };

  renderModal();
}

export function openAktualGenerateModal({
  aktual,
  utAbd,
  utAbdList = [],
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData,
  initialDocKey = 'ba-rekon',
  initialBoqAktualOrientation = 'portrait',
  initialBoqTkOrientation = 'landscape',
  onOrientationChanged,
  onToast
} = {}) {
  if (!penetapan) return;
  const dialog = getPdfModal();
  activePdfModalOnClose = null;

  const akId = formatOspFoId('aktual', aktual?.id || utAbd?.id || penetapan.id);
  const jenisLabel = String(aktual?.jenisTagihan || utAbd?.jenisTagihan || 'PENUH').toUpperCase();
  const orientState = {
    'boq-aktual': initialBoqAktualOrientation === 'landscape' ? 'landscape' : 'portrait',
    'boq-tk': initialBoqTkOrientation === 'portrait' ? 'portrait' : 'landscape'
  };

  const docEntries = [
    { key: 'boq-aktual', title: '1. BOQ Aktual', sub: 'Rekap kuantitas aktual', supportsOrient: true },
    { key: 'boq-tk', title: '2. BOQ Tambah Kurang', sub: 'SP, Aktual, Tambah, Kurang', supportsOrient: true },
    { key: 'rekon-1', title: '3. Lampiran Rekon 1', sub: 'Landscape + pembulatan', supportsOrient: false },
    { key: 'rekon-2', title: '4. Lampiran Rekon 2', sub: 'Landscape + TTD 3 pihak', supportsOrient: false },
    { key: 'ba-rekon', title: '5. BA Rekon', sub: 'Berita Acara Poin 1-8', supportsOrient: false }
  ];

  let activeKey = docEntries.some((d) => d.key === initialDocKey) ? initialDocKey : 'ba-rekon';
  let currentResult = null;
  let currentUrl = null;

  const baseParams = {
    aktual,
    utAbd,
    utAbdList,
    pesanan,
    kesanggupan,
    penetapan,
    mitra,
    khsData,
    nakerData
  };

  const renderDoc = (docKey) => {
    const entry = docEntries.find((d) => d.key === docKey) || docEntries[0];
    activeKey = entry.key;
    const orient = entry.supportsOrient ? orientState[entry.key] : undefined;

    revokeGeneratedPdfUrl();
    currentResult = null;
    currentUrl = null;
    let errorMsg = '';
    try {
      currentResult = generateAktualPdfByType(entry.key, { ...baseParams, orientation: orient });
      currentUrl = URL.createObjectURL(currentResult.blob);
      activeGeneratedPdfUrl = currentUrl;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Gagal menyusun dokumen PDF Aktual.';
    }

    const subtitleTxt = currentResult
      ? `${currentResult.filename} | ${currentResult.pageCount} halaman A4 ${currentResult.orientation}`
      : 'Terjadi kesalahan saat menyusun dokumen PDF';

    const selectorHtml = docEntries
      .map((item) => {
        const isActive = item.key === activeKey;
        return `
          <div class="ut-gen-doc-card ${isActive ? 'is-active' : ''}">
            <button
              type="button"
              class="ut-gen-doc-select"
              data-akt-gen-key="${escapeHtml(item.key)}"
              aria-pressed="${String(isActive)}"
            >
              <span class="ut-gen-doc-title">${escapeHtml(item.title)}</span>
              <span class="ut-gen-doc-sub">${escapeHtml(item.sub)}</span>
            </button>
            <button
              type="button"
              class="icon-btn ut-gen-doc-dl"
              data-akt-gen-dl="${escapeHtml(item.key)}"
              aria-label="Download ${escapeHtml(item.title)}"
              title="Download ${escapeHtml(item.title)}"
            >
              ${iconSpan('download')}
            </button>
          </div>
        `;
      })
      .join('');

    const orientBarHtml = entry.supportsOrient
      ? `
        <div class="akt-modal-orient-bar" role="group" aria-label="Pilih orientasi halaman">
          <span>Orientasi ${escapeHtml(entry.title)}:</span>
          <button type="button" class="btn-compact ${orient === 'portrait' ? 'is-active' : ''}" data-akt-modal-orient="portrait">Portrait</button>
          <button type="button" class="btn-compact ${orient === 'landscape' ? 'is-active' : ''}" data-akt-modal-orient="landscape">Landscape</button>
        </div>
      `
      : '';

    dialog.innerHTML = `
      <div class="modal-header">
        <div style="min-width:0;">
          <h1 id="pdf-preview-heading" class="modal-title">Generate 5 Dokumen Aktual (${escapeHtml(akId)} - ${escapeHtml(jenisLabel)})</h1>
          <p class="modal-subtitle">${escapeHtml(subtitleTxt)}</p>
        </div>
        <div class="pdf-header-actions">
          <button type="button" class="btn-compact btn-compact-accent" id="akt-pdf-download-btn" ${currentResult ? '' : 'disabled'}>
            ${iconSpan('download')}Download PDF
          </button>
          ${
            currentUrl
              ? `<a class="btn-compact" href="${currentUrl}" target="_blank" rel="noopener">${iconSpan('externalLink')}Tab Baru</a>`
              : ''
          }
          <form method="dialog">
            <button type="submit" value="close" class="icon-btn" aria-label="Tutup preview PDF" autofocus>
              ${iconSpan('close')}
            </button>
          </form>
        </div>
      </div>

      <div class="ut-gen-doc-strip" role="group" aria-label="Daftar 5 dokumen Aktual">
        ${selectorHtml}
      </div>
      ${orientBarHtml}

      <div class="pdf-viewer-body">
        ${
          errorMsg
            ? `<div class="psn-parse-error" role="alert" style="margin:16px;">${iconSpan('alertTriangle')}<span>${escapeHtml(errorMsg)}</span></div>`
            : `
              <iframe
                class="pdf-viewer-frame"
                src="${currentUrl}"
                title="Preview ${escapeHtml(entry.title)}"
                width="100%"
                height="600"
              ></iframe>
              <p class="pdf-viewer-fallback">
                Jika pratinjau PDF tidak tampil di dalam jendela ini, gunakan tombol <strong>Tab Baru</strong> atau <strong>Download PDF</strong> di bagian atas.
              </p>
            `
        }
      </div>
    `;

    dialog.querySelector('#akt-pdf-download-btn')?.addEventListener('click', () => {
      try {
        const res = downloadAktualPdfByType(entry.key, { ...baseParams, orientation: orient });
        onToast?.(`Mengunduh ${res.filename}`);
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : 'Gagal mengunduh PDF.');
      }
    });

    dialog.querySelectorAll('[data-akt-gen-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKey = btn.dataset.aktGenKey;
        if (nextKey && nextKey !== activeKey) renderDoc(nextKey);
      });
    });

    dialog.querySelectorAll('[data-akt-gen-dl]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.aktGenDl;
        const item = docEntries.find((d) => d.key === key);
        if (!item) return;
        try {
          const res = downloadAktualPdfByType(key, {
            ...baseParams,
            orientation: item.supportsOrient ? orientState[key] : undefined
          });
          onToast?.(`Mengunduh ${res.filename}`);
        } catch (err) {
          onToast?.(err instanceof Error ? err.message : 'Gagal mengunduh PDF.');
        }
      });
    });

    dialog.querySelectorAll('[data-akt-modal-orient]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextOrient = btn.dataset.aktModalOrient;
        if (nextOrient && orientState[activeKey] !== nextOrient) {
          orientState[activeKey] = nextOrient;
          onOrientationChanged?.(activeKey, nextOrient);
          renderDoc(activeKey);
        }
      });
    });
  };

  renderDoc(activeKey);
  if (!dialog.open) {
    dialog.showModal();
  }
}




