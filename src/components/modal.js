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
import { parseKhsXlsxFile } from '../utils/xlsxParser.js';
import { iconSpan } from './icons.js';

let modalEl = null;
let pdfModalEl = null;
let khsManagerModalEl = null;
let confirmModalEl = null;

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
  onConfirm
}) {
  const dialog = getConfirmModal();
  const visibleItems = items.slice(0, 5);
  const overflowCount = Math.max(0, items.length - visibleItems.length);
  const listHtml = items.length
    ? `
      <div class="confirm-item-list" aria-label="Daftar mitra yang akan dihapus">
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
        Tindakan ini akan menghapus data mitra beserta dokumen PDF terkait dan tidak dapat dibatalkan.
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

function renderAndOpen({ title, subtitle, badgeHtml = '', bodyHtml, footerHtml = '', wide = false, closedBy = 'any', onMount }) {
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
}

export function openPdfPreviewModal(doc, onError) {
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
          onMitraUpdated?.(currentMitra);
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

  listMitraDocuments(currentMitra.id).then((loadedDocs) => {
    docsMap = loadedDocs;
    if (dialog.open && mode === 'view') {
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
        onResetBuiltin?.(periodId);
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
