import { iconSpan } from '../components/icons.js';
import { openConfirmDeleteModal, openUploadedPdfBlobModal } from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import { computeLopSummaries } from '../utils/kesanggupanStore.js';
import { formatFileSize, validatePdfFile } from '../utils/mitraStore.js';
import { formatTanggalIndonesia } from '../utils/nakerStore.js';
import { formatDateSlash } from '../utils/penetapanStore.js';
import { getPesananPoEntry, savePesananPoFile } from '../utils/pesananStore.js';
import { parseSapPoPdf } from '../utils/sapPoParser.js';
import { validatePoAgainstPenetapan } from '../utils/sapPrEngine.js';
import { formatOspFoId, normalizePenetapanId } from '../utils/ospFoIds.js';

let activePoPreviewUrl = null;
let renderGeneration = 0;

export function destroyPesananFormResources() {
  renderGeneration += 1;
  if (activePoPreviewUrl) {
    URL.revokeObjectURL(activePoPreviewUrl);
    activePoPreviewUrl = null;
  }
}

function formatDiff(num) {
  const n = Number(num) || 0;
  if (n === 0) return '0';
  return n > 0 ? `+${formatNumber(n)}` : `-${formatNumber(Math.abs(n))}`;
}

export function renderPesananFormPage(container, state, callbacks) {
  destroyPesananFormResources();
  const thisGen = renderGeneration;

  const editor = state.pesananEditor || { mode: 'create', penetapanId: null };
  const targetId =
    editor.penetapanId !== null && editor.penetapanId !== undefined
      ? normalizePenetapanId(editor.penetapanId)
      : null;

  const existing = targetId
    ? (state.pesananList || []).find((p) => normalizePenetapanId(p.penetapanId) === targetId) || null
    : null;
  const liveKsg = targetId
    ? (state.kesanggupanList || []).find((k) => normalizePenetapanId(k.penetapanId) === targetId) || null
    : null;
  const livePen = targetId
    ? (state.penetapanList || []).find((p) => normalizePenetapanId(p.id) === targetId) || null
    : null;

  const kesanggupan = liveKsg || existing?.kesanggupanSnapshot || null;
  const penetapan = livePen || kesanggupan?.penetapanSnapshot || existing?.penetapanSnapshot || null;

  if (!penetapan) {
    container.innerHTML = `
      <section class="card">
        ${renderEmptyState({
          title: 'Data penetapan atau kesanggupan tidak ditemukan',
          reason: 'Pilih salah satu Surat Kesanggupan berstatus Done dari daftar Pesanan untuk membuat atau membuka surat pesanan.',
          actionLabel: 'Kembali ke List Pesanan',
          actionId: 'psn-missing-back-btn'
        })}
      </section>
    `;
    container.querySelector('#psn-missing-back-btn')?.addEventListener('click', () => {
      callbacks.onBackToPesananList?.();
    });
    return;
  }

  const penId = normalizePenetapanId(penetapan.id);
  const ksgId = formatOspFoId('kesanggupan', penId);
  const spId = formatOspFoId('pesanan', penId);
  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;

  const summary = computeLopSummaries(penetapan, state.khsData);
  const poState = {
    fileName: existing?.poFileName || '',
    fileSize: 0,
    buffer: null,
    parsed: existing?.parsedPo || null,
    validation: null,
    parseError: '',
    loading: false,
    dirtyFile: false
  };

  const computeValidation = () => {
    if (!poState.parsed) {
      poState.validation = null;
      return;
    }
    poState.validation = validatePoAgainstPenetapan({
      poData: poState.parsed,
      penetapan,
      kesanggupan,
      khsData: state.khsData,
      sapData: state.sapData
    });
  };

  if (poState.parsed) {
    computeValidation();
  }

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>Pesanan berstatus Cancel (riwayat).</strong>
                <div>Surat pesanan ${escapeHtml(spId)} untuk Penetapan ${escapeHtml(penId)} telah dibatalkan${
                  existing?.cancelledAt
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
                  <strong>Mode View (Hanya Lihat)</strong>
                  <div>Anda sedang melihat detail Surat Pesanan ${escapeHtml(spId)}. Unggahan file dan perubahan dikunci.</div>
                </div>
              </div>
            `
            : ''
      }

      <section class="card pen-section-card" aria-labelledby="psn-upload-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="psn-upload-heading">Upload &amp; Ekstrak PO SAP (PDF)</h2>
            <p class="form-hint">Unggah file PO SAP untuk membaca ID PO, tanggal, nilai, delivery date, dan tabel item secara otomatis.</p>
          </div>
          ${
            !isReadOnly
              ? `<span class="badge badge-neutral">Format PDF PO SAP</span>`
              : existing?.poFileName
                ? `<span class="badge badge-done">File Tersimpan</span>`
                : ''
          }
        </div>

        <input
          id="psn-po-file-input"
          class="sr-only"
          type="file"
          accept="application/pdf,.pdf"
          ${isReadOnly ? 'disabled' : ''}
        />

        <div id="psn-dropzone-host"></div>
        <div id="psn-po-meta-host"></div>
      </section>

      <section class="card pen-section-card" id="psn-validation-card" aria-labelledby="psn-val-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="psn-val-heading">Validasi Keselarasan PO SAP vs Penetapan</h2>
            <p class="form-hint">Memeriksa skema ID PO, urutan tanggal, delivery date, nilai sebelum PPn, serta designator SAP berdasarkan aturan pr_sap_spec.md.</p>
          </div>
          <div id="psn-val-badge-host"></div>
        </div>
        <div id="psn-validation-host"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="psn-cmp-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="psn-cmp-heading">Perbandingan Nilai Per LOP (PO SAP vs BOQ Penetapan)</h2>
            <p class="form-hint">Menampilkan perbandingan Material, Jasa, dan Total untuk setiap WBS/LOP yang ada pada penetapan.</p>
          </div>
        </div>
        <div id="psn-comparison-host"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="psn-ref-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="psn-ref-heading">Referensi Penetapan &amp; Kesanggupan (Read-Only)</h2>
            <p class="form-hint">Data dasar dari Penetapan ${escapeHtml(penId)} dan Kesanggupan ${escapeHtml(ksgId)} berstatus Done.</p>
          </div>
          <span class="badge ${penetapan.status === 'Cancel' ? 'badge-alert' : 'badge-done'}">${escapeHtml(penetapan.status || 'Done')}</span>
        </div>
        ${
          penetapan.status === 'Cancel' || kesanggupan?.status === 'Cancel'
            ? `
              <div class="pen-cancel-banner" role="status" style="margin-bottom:14px;">
                ${iconSpan('alertTriangle')}
                <div>
                  <strong>Perhatian: dokumen sumber berstatus Cancel.</strong>
                  <div>${
                    penetapan.status === 'Cancel'
                      ? `Surat Penetapan ${escapeHtml(penId)} telah dibatalkan.`
                      : ''
                  }${
                    penetapan.status === 'Cancel' && kesanggupan?.status === 'Cancel' ? ' ' : ''
                  }${
                    kesanggupan?.status === 'Cancel'
                      ? `Surat Kesanggupan ${escapeHtml(ksgId)} telah dibatalkan.`
                      : ''
                  }</div>
                </div>
              </div>
            `
            : ''
        }

        <div class="ksg-info-grid">
          <div class="ksg-info-item ksg-info-wide">
            <span class="ksg-info-label">Nama Pekerjaan</span>
            <span class="ksg-info-value">${escapeHtml(penetapan.namaPekerjaan || '-')}</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Mitra Pelaksana</span>
            <span class="ksg-info-value">${escapeHtml(penetapan.mitra || '-')}</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Branch / Paket KHS</span>
            <span class="ksg-info-value">${escapeHtml(penetapan.branch || '-')} (${escapeHtml(summary.paket)})</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Skema Penetapan</span>
            <span class="ksg-info-value">${escapeHtml(penetapan.skema || '-')}</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Jangka Waktu / Akhir Pekerjaan</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(String(penetapan.jangkaWaktu || 0))} hari${
              penetapan.tanggalAkhir ? ` (s.d. ${escapeHtml(formatDateSlash(penetapan.tanggalAkhir))})` : ''
            }</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Nomor &amp; Tanggal Penetapan</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(penetapan.nomorSurat || '-')}</span>
            <span class="ksg-info-sub">${escapeHtml(formatTanggalIndonesia(penetapan.tanggalMulai))}</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">Nomor &amp; Tanggal Kesanggupan</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(kesanggupan?.nomorKesanggupan || '-')}</span>
            <span class="ksg-info-sub">${escapeHtml(formatTanggalIndonesia(kesanggupan?.tanggalKesanggupan))}</span>
          </div>
        </div>

        <div class="pen-summary-totals">
          <div class="pen-summary-line">
            <span class="pen-summary-label">Total Harga BOQ (Sebelum PPn)</span>
            <span class="pen-summary-value">${escapeHtml(formatRupiah(summary.total))}</span>
          </div>
          <div class="pen-summary-line">
            <span class="pen-summary-label">PPn (11%)</span>
            <span class="pen-summary-value">${escapeHtml(formatRupiah(summary.ppn))}</span>
          </div>
          <div class="pen-summary-line is-grand">
            <span class="pen-summary-label">Grand Total (Sudah Termasuk PPn)</span>
            <span class="pen-summary-value">${escapeHtml(formatRupiah(summary.grandTotal))}</span>
          </div>
          ${
            summary.requiresJaminan
              ? `
                <div class="pen-summary-line">
                  <span class="pen-summary-label">Nilai Jaminan Pelaksanaan (5% Grand Total)</span>
                  <span class="pen-summary-value">${escapeHtml(formatRupiah(summary.nilaiJaminan))}</span>
                </div>
              `
              : ''
          }
        </div>
      </section>

      <p id="psn-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="psn-cancel-doc-btn">${iconSpan('trash')}Cancel Pesanan</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="psn-back-btn">Back</button>
          ${
            isViewMode && existing?.status === 'Done'
              ? `<button type="button" class="btn btn-primary" id="psn-view-generate-btn">${iconSpan('filePdf')}Generate / Preview PDF</button>`
              : isReadOnly
                ? ''
                : `
                  <button type="button" class="btn btn-primary" id="psn-submit-btn">Submit</button>
                  <button type="button" class="btn btn-draft" id="psn-draft-btn">Draft</button>
                `
          }
        </div>
      </div>
    </div>
  `;

  const fileInputEl = container.querySelector('#psn-po-file-input');
  const dropzoneHost = container.querySelector('#psn-dropzone-host');
  const metaHost = container.querySelector('#psn-po-meta-host');
  const valBadgeHost = container.querySelector('#psn-val-badge-host');
  const valHost = container.querySelector('#psn-validation-host');
  const cmpHost = container.querySelector('#psn-comparison-host');
  const formErrorEl = container.querySelector('#psn-form-error');
  const submitBtn = container.querySelector('#psn-submit-btn');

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

  const openPoPreview = async () => {
    let buffer = poState.buffer;
    let fileName = poState.fileName || 'PO_SAP.pdf';
    if (!buffer && existing) {
      const entry = await getPesananPoEntry(penetapan.id);
      if (entry?.buffer) {
        buffer = entry.buffer;
        fileName = entry.fileName || fileName;
      }
    }
    if (!buffer) {
      callbacks.showToast?.('File PDF PO SAP belum tersedia untuk pratinjau.');
      return;
    }
    if (activePoPreviewUrl) {
      URL.revokeObjectURL(activePoPreviewUrl);
      activePoPreviewUrl = null;
    }
    const blob = new Blob([buffer], { type: 'application/pdf' });
    activePoPreviewUrl = URL.createObjectURL(blob);
    openUploadedPdfBlobModal({
      title: `Preview PO SAP ${poState.parsed?.poId || ''}`.trim(),
      subtitle: fileName,
      url: activePoPreviewUrl,
      fileName,
      onClose: () => {
        if (activePoPreviewUrl) {
          URL.revokeObjectURL(activePoPreviewUrl);
          activePoPreviewUrl = null;
        }
      }
    });
  };

  const renderDropzoneAndMeta = () => {
    if (poState.loading) {
      dropzoneHost.innerHTML = `
        <div class="psn-dropzone is-loading" role="status" aria-live="polite">
          <div class="spinner-ring" aria-hidden="true"></div>
          <div>
            <strong>Membaca dan mengekstrak file PO SAP...</strong>
            <p class="form-hint">Menganalisis header PO, tanggal, skema, nilai, dan item designator.</p>
          </div>
        </div>
      `;
      metaHost.innerHTML = '';
      return;
    }

    const hasFile = Boolean(poState.fileName || poState.parsed);
    const errorHtml = poState.parseError
      ? `<div class="psn-parse-error" role="alert">${iconSpan('alertTriangle')}<span>${escapeHtml(poState.parseError)}</span></div>`
      : '';

    if (!hasFile) {
      if (isReadOnly) {
        dropzoneHost.innerHTML = `
          <div class="psn-dropzone is-readonly">
            ${iconSpan('filePdf')}
            <div>
              <strong>Belum ada file PO SAP yang diunggah</strong>
              <p class="form-hint">Dokumen ini belum memiliki lampiran PO SAP.</p>
            </div>
          </div>
        `;
      } else {
        dropzoneHost.innerHTML = `
          ${errorHtml}
          <button type="button" class="psn-dropzone" id="psn-dropzone-btn">
            <span class="psn-dropzone-icon">${iconSpan('upload')}</span>
            <span class="psn-dropzone-copy">
              <strong>Pilih atau seret file PO SAP (.pdf) ke sini</strong>
              <span class="form-hint">Contoh: 4400043265_-_AWAL.pdf. Maks. 25 MB.</span>
            </span>
          </button>
        `;
      }
      metaHost.innerHTML = '';
    } else {
      const sizeText = poState.fileSize ? ` (${formatFileSize(poState.fileSize)})` : '';
      const hasPreviewable = Boolean(poState.buffer || existing?.poFileName);
      dropzoneHost.innerHTML = `
        ${errorHtml}
        <div class="psn-file-chip">
          <div class="psn-file-chip-main">
            <span class="psn-file-chip-icon">${iconSpan('filePdf')}</span>
            <div style="min-width:0;">
              <strong class="psn-file-chip-name">${escapeHtml(poState.fileName || 'PO_SAP.pdf')}</strong>
              <div class="form-hint">${escapeHtml(`${poState.parsed?.itemCount ?? 0} item PO terbaca${sizeText}`)}</div>
            </div>
          </div>
          <div class="psn-file-chip-actions">
            ${
              hasPreviewable
                ? `<button type="button" class="btn-compact" id="psn-preview-po-btn">${iconSpan('eye')}Preview PO PDF</button>`
                : ''
            }
            ${
              !isReadOnly
                ? `<button type="button" class="btn-compact" id="psn-replace-po-btn">${iconSpan('upload')}Ganti File</button>`
                : ''
            }
          </div>
        </div>
      `;

      const p = poState.parsed;
      const v = poState.validation;
      if (p) {
        const dlvrText = Array.isArray(p.deliveryDates) && p.deliveryDates.length
          ? p.deliveryDates.map((d) => formatDateSlash(d)).join(', ')
          : '-';
        const skemaMatch = v?.checks?.find((c) => c.key === 'skema')?.status === 'pass';
        const valMatch = v?.checks?.find((c) => c.key === 'nilai')?.status === 'pass';
        metaHost.innerHTML = `
          <div class="psn-meta-grid">
            <div class="ksg-info-item">
              <span class="ksg-info-label">ID PO (10 Digit Pertama)</span>
              <span class="ksg-info-value tabular-nums">${escapeHtml(p.poId || '-')}</span>
            </div>
            <div class="ksg-info-item">
              <span class="ksg-info-label">Skema PO vs Penetapan</span>
              <span class="ksg-info-value">
                <span class="badge ${skemaMatch ? 'badge-done' : 'badge-alert'}">${escapeHtml(p.skema || (p.skemaPrefix ? `Prefix ${p.skemaPrefix}` : '-'))}</span>
              </span>
              <span class="ksg-info-sub">Penetapan: ${escapeHtml(penetapan.skema || '-')}</span>
            </div>
            <div class="ksg-info-item ksg-info-wide">
              <span class="ksg-info-label">Nomor Surat Pesanan (Full PO)</span>
              <span class="ksg-info-value tabular-nums">${escapeHtml(p.nomorPesanan || '-')}</span>
            </div>
            <div class="ksg-info-item">
              <span class="ksg-info-label">Tanggal PO (Tanggal Surat Pesanan)</span>
              <span class="ksg-info-value tabular-nums">${escapeHtml(formatTanggalIndonesia(p.poDateIso) || '-')}</span>
            </div>
            <div class="ksg-info-item">
              <span class="ksg-info-label">Delivery Date PO</span>
              <span class="ksg-info-value tabular-nums">${escapeHtml(dlvrText)}</span>
            </div>
            <div class="ksg-info-item">
              <span class="ksg-info-label">Nilai PO (Sebelum PPn)</span>
              <span class="ksg-info-value tabular-nums ${valMatch ? 'psn-text-ok' : 'psn-text-err'}">${escapeHtml(formatRupiah(p.poAmount || 0))}</span>
            </div>
            <div class="ksg-info-item">
              <span class="ksg-info-label">Grand Total PO (Termasuk PPn)</span>
              <span class="ksg-info-value tabular-nums">${escapeHtml(formatRupiah(p.grandTotal || 0))}</span>
            </div>
            <div class="ksg-info-item ksg-info-wide">
              <span class="ksg-info-label">Vendor PO SAP</span>
              <span class="ksg-info-value">${escapeHtml(p.vendorName || '-')}</span>
              ${p.vendorCode ? `<span class="ksg-info-sub tabular-nums">Kode Vendor: ${escapeHtml(p.vendorCode)}</span>` : ''}
            </div>
          </div>
        `;
      } else {
        metaHost.innerHTML = '';
      }
    }

    const dropBtn = dropzoneHost.querySelector('#psn-dropzone-btn');
    if (dropBtn && !isReadOnly) {
      dropBtn.addEventListener('click', () => fileInputEl?.click());
      dropBtn.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropBtn.classList.add('is-dragover');
      });
      dropBtn.addEventListener('dragleave', () => dropBtn.classList.remove('is-dragover'));
      dropBtn.addEventListener('drop', (e) => {
        e.preventDefault();
        dropBtn.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) handlePoFileSelected(file);
      });
    }

    dropzoneHost.querySelector('#psn-replace-po-btn')?.addEventListener('click', () => {
      fileInputEl?.click();
    });
    dropzoneHost.querySelector('#psn-preview-po-btn')?.addEventListener('click', () => {
      openPoPreview();
    });
  };

  const renderValidationAndComparison = () => {
    const v = poState.validation;
    if (!v) {
      valBadgeHost.innerHTML = `<span class="badge badge-neutral">Menunggu PO</span>`;
      valHost.innerHTML = `
        <p class="psn-placeholder-note">
          Unggah file PO SAP (PDF) terlebih dahulu untuk menjalankan pemeriksaan skema, tanggal, delivery date, nilai, dan designator per LOP.
        </p>
      `;
      cmpHost.innerHTML = `
        <p class="psn-placeholder-note">
          Tabel perbandingan PO SAP vs BOQ Penetapan akan muncul otomatis setelah file PO selesai diekstrak.
        </p>
      `;
      if (submitBtn) {
        submitBtn.setAttribute('aria-disabled', 'true');
        submitBtn.classList.add('is-blocked');
      }
      return;
    }

    if (submitBtn) {
      submitBtn.setAttribute('aria-disabled', v.isValid ? 'false' : 'true');
      submitBtn.classList.toggle('is-blocked', !v.isValid);
    }

    if (v.isValid) {
      valBadgeHost.innerHTML = `<span class="badge badge-done">Semua Sesuai</span>`;
    } else {
      valBadgeHost.innerHTML = `<span class="badge badge-alert">${v.errors.length} Error</span>`;
    }

    const bannerHtml = v.isValid
      ? `
        <div class="psn-val-banner is-pass" role="status">
          ${iconSpan('check')}
          <div>
            <strong>PO SAP selaras dengan Penetapan &amp; Kesanggupan.</strong>
            <div>Seluruh 5 pemeriksaan utama lolos. Surat Pesanan siap di-Submit menjadi Done.</div>
          </div>
        </div>
      `
      : `
        <div class="psn-val-banner is-error" role="alert">
          ${iconSpan('alertTriangle')}
          <div>
            <strong>Ditemukan ${v.errors.length} ketidaksesuaian yang harus diperbaiki sebelum Submit.</strong>
            <div>Periksa daftar error di bawah. Tombol Submit ditahan hingga seluruh data PO SAP lurus dengan Penetapan.</div>
          </div>
        </div>
      `;

    const checklistHtml = v.checks
      .map(
        (chk) => `
          <div class="psn-check-item ${chk.status === 'pass' ? 'is-pass' : 'is-error'}">
            <span class="psn-check-icon">${iconSpan(chk.status === 'pass' ? 'check' : 'alertTriangle')}</span>
            <div class="psn-check-copy">
              <strong>${escapeHtml(chk.label)}</strong>
              <span>${escapeHtml(chk.detail)}</span>
            </div>
          </div>
        `
      )
      .join('');

    const errorsListHtml = v.errors.length
      ? `
        <div class="psn-issue-box is-error">
          <h3 class="psn-issue-title">Daftar Error (${v.errors.length})</h3>
          <ul class="psn-issue-list">
            ${v.errors.map((err) => `<li>${escapeHtml(err)}</li>`).join('')}
          </ul>
        </div>
      `
      : '';

    const warningsListHtml = v.warnings.length
      ? `
        <div class="psn-issue-box is-warn">
          <h3 class="psn-issue-title">Catatan / Peringatan (${v.warnings.length})</h3>
          <ul class="psn-issue-list">
            ${v.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
          </ul>
        </div>
      `
      : '';

    valHost.innerHTML = `
      ${bannerHtml}
      <div class="psn-checklist-grid">${checklistHtml}</div>
      ${errorsListHtml}
      ${warningsListHtml}
    `;

    let totalBoqMat = 0;
    let totalBoqJasa = 0;
    let totalBoqAll = 0;
    let totalPoMat = 0;
    let totalPoJasa = 0;
    let totalPoAll = 0;

    const lopRowsHtml = v.lopComparisons
      .map((lop, idx) => {
        totalBoqMat += Number(lop.boqMaterial) || 0;
        totalBoqJasa += Number(lop.boqJasa) || 0;
        totalBoqAll += Number(lop.boqTotal) || 0;
        totalPoMat += Number(lop.poMaterial) || 0;
        totalPoJasa += Number(lop.poJasa) || 0;
        totalPoAll += Number(lop.poTotal) || 0;
        const ok = lop.status === 'Sesuai';
        return `
          <tr class="${ok ? '' : 'psn-row-mismatch'}">
            <td class="tabular-nums">${String(idx + 1).padStart(2, '0')}</td>
            <td class="tabular-nums">${escapeHtml(lop.wbs || '-')}</td>
            <td><span class="badge ${lop.icppStatus === 'ICPP' ? 'badge-neutral' : 'badge-warn'}">${escapeHtml(lop.icppStatus || '-')}</span></td>
            <td class="ksg-lop-name-cell">${escapeHtml(lop.namaLop || '-')}</td>
            <td class="align-right tabular-nums">${formatNumber(lop.boqMaterial || 0)}</td>
            <td class="align-right tabular-nums">${formatNumber(lop.boqJasa || 0)}</td>
            <td class="align-right tabular-nums"><strong>${formatNumber(lop.boqTotal || 0)}</strong></td>
            <td class="align-right tabular-nums">${formatNumber(lop.poMaterial || 0)}</td>
            <td class="align-right tabular-nums">${formatNumber(lop.poJasa || 0)}</td>
            <td class="align-right tabular-nums"><strong>${formatNumber(lop.poTotal || 0)}</strong></td>
            <td class="align-right tabular-nums ${lop.selisih === 0 ? 'psn-text-ok' : 'psn-text-err'}">${escapeHtml(formatDiff(lop.selisih))}</td>
            <td><span class="badge ${ok ? 'badge-done' : 'badge-alert'}">${escapeHtml(lop.status)}</span></td>
          </tr>
        `;
      })
      .join('');

    const totalSelisih = totalPoAll - totalBoqAll;
    const designatorMismatch = v.checks.find((c) => c.key === 'designator')?.status === 'error';

    const lineAuditRows = v.lineComparisons
      .map((lc) => {
        const pr = lc.prRow;
        const po = lc.poItem;
        const ok = lc.status === 'Sesuai';
        return `
          <tr class="${ok ? '' : 'psn-row-mismatch'}">
            <td class="tabular-nums">${escapeHtml(String(pr.item_line || '-'))}</td>
            <td class="tabular-nums">${escapeHtml(pr.wbs || '-')}</td>
            <td>${escapeHtml(pr.designator_khs || pr.pr_type || '-')}</td>
            <td class="tabular-nums">${escapeHtml(pr.material_sap_id || pr.material_group || '-')}</td>
            <td class="align-right tabular-nums">${formatNumber(pr.qty || 0)} ${escapeHtml(pr.unit || '')}</td>
            <td class="align-right tabular-nums">${formatNumber(pr.total || 0)}</td>
            <td class="tabular-nums">${po ? escapeHtml(po.item || '-') : '-'}</td>
            <td>${po ? escapeHtml(po.description || '-') : '<em>Tidak ditemukan</em>'}</td>
            <td class="align-right tabular-nums">${po ? `${formatNumber(po.volume || 0)} ${escapeHtml(po.satuan || '')}` : '-'}</td>
            <td class="align-right tabular-nums">${po ? formatNumber(po.jumlahHarga || 0) : '-'}</td>
            <td><span class="badge ${ok ? 'badge-done' : 'badge-alert'}">${escapeHtml(lc.status)}</span></td>
          </tr>
        `;
      })
      .join('');

    const unmatchedRowsHtml = v.unmatchedPoItems.length
      ? `
        <div class="psn-unmatched-block">
          <h4 class="ksg-sub-heading">Item PO SAP Tanpa Pasangan BOQ (${v.unmatchedPoItems.length})</h4>
          <div class="table-region" role="region" aria-label="Item PO tanpa pasangan BOQ" tabindex="0">
            <table class="data-table psn-audit-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Deskripsi PO</th>
                  <th scope="col" class="align-right">Volume</th>
                  <th scope="col" class="align-right">Harga Satuan</th>
                  <th scope="col" class="align-right">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                ${v.unmatchedPoItems
                  .map(
                    (it) => `
                      <tr class="psn-row-mismatch">
                        <td class="tabular-nums">${escapeHtml(it.item || '-')}</td>
                        <td>${escapeHtml(it.description || '-')}</td>
                        <td class="align-right tabular-nums">${formatNumber(it.volume || 0)} ${escapeHtml(it.satuan || '')}</td>
                        <td class="align-right tabular-nums">${formatNumber(it.hargaSatuan || 0)}</td>
                        <td class="align-right tabular-nums">${formatNumber(it.jumlahHarga || 0)}</td>
                      </tr>
                    `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `
      : '';

    cmpHost.innerHTML = `
      <div class="table-region" role="region" aria-label="Perbandingan per LOP PO SAP dan BOQ Penetapan" tabindex="0">
        <table class="data-table psn-cmp-table">
          <thead>
            <tr>
              <th scope="col">No</th>
              <th scope="col">WBS</th>
              <th scope="col">Klasifikasi</th>
              <th scope="col">Nama LOP</th>
              <th scope="col" class="align-right">BOQ Material</th>
              <th scope="col" class="align-right">BOQ Jasa</th>
              <th scope="col" class="align-right">Total BOQ</th>
              <th scope="col" class="align-right">PO Material</th>
              <th scope="col" class="align-right">PO Jasa</th>
              <th scope="col" class="align-right">Total PO</th>
              <th scope="col" class="align-right">Selisih</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            ${lopRowsHtml}
          </tbody>
          <tfoot>
            <tr class="psn-total-row">
              <th scope="row" colspan="4">Total Keseluruhan (Sebelum PPn)</th>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalBoqMat)}</strong></td>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalBoqJasa)}</strong></td>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalBoqAll)}</strong></td>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalPoMat)}</strong></td>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalPoJasa)}</strong></td>
              <td class="align-right tabular-nums"><strong>${formatNumber(totalPoAll)}</strong></td>
              <td class="align-right tabular-nums ${totalSelisih === 0 ? 'psn-text-ok' : 'psn-text-err'}"><strong>${escapeHtml(formatDiff(totalSelisih))}</strong></td>
              <td><span class="badge ${totalSelisih === 0 && !designatorMismatch ? 'badge-done' : 'badge-alert'}">${totalSelisih === 0 && !designatorMismatch ? 'Sesuai' : 'Cek'}</span></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <details class="psn-audit-details" ${designatorMismatch ? 'open' : ''}>
        <summary class="psn-audit-summary">
          Rincian Pencocokan Designator PR SAP vs Item PO (${v.lineComparisons.length} baris PR${v.unmatchedPoItems.length ? `, ${v.unmatchedPoItems.length} item PO ekstra` : ''})
        </summary>
        <div class="psn-audit-body">
          <div class="table-region" role="region" aria-label="Rincian designator PR SAP dan item PO" tabindex="0">
            <table class="data-table psn-audit-table">
              <thead>
                <tr>
                  <th scope="col">PR Line</th>
                  <th scope="col">WBS</th>
                  <th scope="col">Designator KHS</th>
                  <th scope="col">ID SAP</th>
                  <th scope="col" class="align-right">Qty PR</th>
                  <th scope="col" class="align-right">Nilai PR</th>
                  <th scope="col">Item PO</th>
                  <th scope="col">Deskripsi PO</th>
                  <th scope="col" class="align-right">Vol PO</th>
                  <th scope="col" class="align-right">Nilai PO</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                ${lineAuditRows}
              </tbody>
            </table>
          </div>
          ${unmatchedRowsHtml}
        </div>
      </details>
    `;
  };

  const renderAllDynamic = () => {
    renderDropzoneAndMeta();
    renderValidationAndComparison();
  };

  const handlePoFileSelected = async (file) => {
    if (isReadOnly) return;
    showFormError('');
    const check = validatePdfFile(file);
    if (!check.ok) {
      poState.parseError = check.error || 'File PDF tidak valid.';
      renderDropzoneAndMeta();
      return;
    }

    poState.loading = true;
    poState.parseError = '';
    renderDropzoneAndMeta();

    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseSapPoPdf(buffer);
      if (thisGen !== renderGeneration) return;
      if (!parsed?.poId && (!parsed?.items || !parsed.items.length)) {
        throw new Error('Isi dokumen tidak terbaca sebagai format PO SAP Telkom Akses.');
      }
      poState.buffer = buffer;
      poState.fileName = file.name;
      poState.fileSize = file.size;
      poState.parsed = parsed;
      poState.dirtyFile = true;
      poState.loading = false;
      computeValidation();
      renderAllDynamic();
      if (poState.validation?.isValid) {
        callbacks.showToast?.(`PO ${parsed.poId} terbaca dan seluruh validasi lolos.`);
      } else {
        callbacks.showToast?.(`PO ${parsed.poId} terbaca dengan ${poState.validation?.errors?.length || 0} ketidaksesuaian.`);
      }
    } catch (err) {
      if (thisGen !== renderGeneration) return;
      poState.loading = false;
      poState.parseError =
        err instanceof Error
          ? `Gagal membaca PDF PO SAP: ${err.message}`
          : 'Gagal membaca PDF PO SAP. Pastikan file merupakan export PDF PO SAP berbasis teks.';
      renderAllDynamic();
    }
  };

  fileInputEl?.addEventListener('change', () => {
    const file = fileInputEl.files?.[0];
    fileInputEl.value = '';
    if (file) handlePoFileSelected(file);
  });

  renderAllDynamic();

  // Rehydrate saved PO PDF from IndexedDB on Edit/View so checks and comparisons match the latest file.
  if (existing) {
    getPesananPoEntry(penetapan.id).then(async (entry) => {
      if (thisGen !== renderGeneration || poState.dirtyFile || !entry?.buffer) return;
      poState.buffer = entry.buffer;
      poState.fileName = entry.fileName || poState.fileName;
      poState.fileSize = entry.size || entry.buffer.byteLength;
      if (!poState.parsed) {
        try {
          poState.parsed = await parseSapPoPdf(entry.buffer);
        } catch {
          // Keep existing snapshot if re-parse fails.
        }
      }
      if (thisGen !== renderGeneration) return;
      if (poState.parsed) computeValidation();
      renderAllDynamic();
    });
  }

  const buildPayload = (status) => {
    const now = new Date().toISOString();
    const p = poState.parsed;
    const dlvrFirst = Array.isArray(p?.deliveryDates) && p.deliveryDates.length ? p.deliveryDates[0] : '';
    return {
      id: spId,
      penetapanId: penId,
      kesanggupanId: ksgId,
      poId: p?.poId || existing?.poId || '',
      nomorPesanan: p?.nomorPesanan || existing?.nomorPesanan || '',
      tanggalPesanan: p?.poDateIso || existing?.tanggalPesanan || '',
      deliveryDate: dlvrFirst || existing?.deliveryDate || '',
      poAmount: Number(p?.poAmount ?? existing?.poAmount) || 0,
      poFileName: poState.fileName || existing?.poFileName || '',
      validationPassed: Boolean(poState.validation?.isValid),
      parsedPo: p || existing?.parsedPo || null,
      status,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      cancelledAt: status === 'Cancel' ? now : existing?.cancelledAt || null,
      kesanggupanSnapshot: kesanggupan
        ? {
            id: ksgId,
            penetapanId: penId,
            nomorKesanggupan: kesanggupan.nomorKesanggupan || '-',
            tanggalKesanggupan: kesanggupan.tanggalKesanggupan || '',
            status: kesanggupan.status || 'Done'
          }
        : null,
      penetapanSnapshot: {
        id: penId,
        mitra: penetapan.mitra || '-',
        namaPekerjaan: penetapan.namaPekerjaan || '-',
        nomorSurat: penetapan.nomorSurat || '-',
        tanggalMulai: penetapan.tanggalMulai || '',
        tanggalAkhir: penetapan.tanggalAkhir || '',
        jangkaWaktu: penetapan.jangkaWaktu || 0,
        branch: penetapan.branch || '-',
        paket: summary.paket,
        khsId: penetapan.khsId || '',
        skema: penetapan.skema || '',
        nilaiTotal: summary.total,
        ppn: summary.ppn,
        grandTotal: summary.grandTotal,
        nilaiJaminan: summary.nilaiJaminan,
        lokasi: Array.isArray(penetapan.lokasi) ? penetapan.lokasi : [],
        status: penetapan.status || 'Done'
      }
    };
  };

  const persistPendingPo = async () => {
    if (poState.buffer && poState.dirtyFile) {
      await savePesananPoFile(penId, poState.buffer, { fileName: poState.fileName });
    }
  };

  container.querySelector('#psn-back-btn')?.addEventListener('click', () => {
    destroyPesananFormResources();
    callbacks.onBackToPesananList?.();
  });

  container.querySelector('#psn-view-generate-btn')?.addEventListener('click', () => {
    callbacks.openGeneratePesananPdf?.(penId);
  });

  container.querySelector('#psn-draft-btn')?.addEventListener('click', async () => {
    showFormError('');
    await persistPendingPo();
    destroyPesananFormResources();
    callbacks.onSavePesanan?.(buildPayload('Draft Pesanan'));
  });

  container.querySelector('#psn-submit-btn')?.addEventListener('click', async () => {
    showFormError('');
    if (!poState.parsed) {
      showFormError('Unggah file PO SAP (PDF) terlebih dahulu sebelum melakukan Submit.');
      container.querySelector('#psn-dropzone-btn')?.focus();
      return;
    }
    computeValidation();
    renderValidationAndComparison();
    if (!poState.validation?.isValid) {
      const count = poState.validation?.errors?.length || 0;
      showFormError(`Submit diblokir karena masih terdapat ${count} ketidaksesuaian antara PO SAP dan Penetapan.`);
      container.querySelector('#psn-validation-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    await persistPendingPo();
    destroyPesananFormResources();
    callbacks.onSavePesanan?.(buildPayload('Done'));
  });

  container.querySelector('#psn-cancel-doc-btn')?.addEventListener('click', () => {
    openConfirmDeleteModal({
      title: `Cancel Pesanan ${spId}?`,
      message:
        'Pesanan ini tidak akan dihapus dari daftar. Statusnya akan berubah menjadi Cancel dan tersimpan sebagai history.',
      confirmLabel: 'Ya, Cancel Pesanan',
      onConfirm: () => {
        destroyPesananFormResources();
        callbacks.onCancelPesanan?.(penId);
      }
    });
  });
}
