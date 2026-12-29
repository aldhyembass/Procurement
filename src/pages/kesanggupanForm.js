import { iconSpan } from '../components/icons.js';
import { openConfirmDeleteModal } from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import {
  computeLopSummaries,
  getKesanggupanDateBounds,
  KESANGGUPAN_WINDOW_DAYS,
  validateKesanggupanDate
} from '../utils/kesanggupanStore.js';
import {
  formatTanggalIndonesia,
  resolvePenetapanSignatory
} from '../utils/nakerStore.js';
import {
  downloadPenetapanPdf,
  generatePenetapanPdf
} from '../utils/penetapanPdf.js';
import { formatDateSlash } from '../utils/penetapanStore.js';
import { formatOspFoId, normalizePenetapanId } from '../utils/ospFoIds.js';

let activeEmbeddedPdfUrl = null;

export function destroyKesanggupanFormResources() {
  if (activeEmbeddedPdfUrl) {
    URL.revokeObjectURL(activeEmbeddedPdfUrl);
    activeEmbeddedPdfUrl = null;
  }
}

function setFieldInvalid(field, errEl, msg) {
  if (field) {
    field.classList.add('is-invalid');
    field.setAttribute('aria-invalid', 'true');
  }
  if (errEl) {
    errEl.textContent = msg || '';
  }
}

function clearFieldInvalid(field, errEl) {
  if (field) {
    field.classList.remove('is-invalid');
    field.setAttribute('aria-invalid', 'false');
  }
  if (errEl) {
    errEl.textContent = '';
  }
}

function findMitraRecord(mitraData, namaMitra) {
  const key = String(namaMitra || '').trim().toUpperCase();
  return (
    (mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === key
    ) || null
  );
}

export function renderKesanggupanFormPage(container, state, callbacks) {
  destroyKesanggupanFormResources();

  const editor = state.kesanggupanEditor || { mode: 'create', penetapanId: null };
  const targetId = editor.penetapanId !== null && editor.penetapanId !== undefined
    ? normalizePenetapanId(editor.penetapanId)
    : null;

  const existing = targetId
    ? (state.kesanggupanList || []).find((k) => normalizePenetapanId(k.penetapanId) === targetId) || null
    : null;
  const livePenetapan = targetId
    ? (state.penetapanList || []).find((p) => normalizePenetapanId(p.id) === targetId) || null
    : null;
  const penetapan = livePenetapan || existing?.penetapanSnapshot || null;

  if (!penetapan) {
    container.innerHTML = `
      <section class="card">
        ${renderEmptyState({
          title: 'Data penetapan tidak ditemukan',
          reason: 'Pilih salah satu Surat Penetapan berstatus Done dari daftar Kesanggupan untuk membuat atau membuka surat kesanggupan.',
          actionLabel: 'Kembali ke List Kesanggupan',
          actionId: 'ksg-missing-back-btn'
        })}
      </section>
    `;
    container.querySelector('#ksg-missing-back-btn')?.addEventListener('click', () => {
      callbacks.onBackToKesanggupanList?.();
    });
    return;
  }

  const penId = normalizePenetapanId(penetapan.id);
  const ksgId = formatOspFoId('kesanggupan', penId);
  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;

  const mitra = findMitraRecord(state.mitraData, penetapan.mitra);
  const summary = computeLopSummaries(penetapan, state.khsData);
  const bounds = getKesanggupanDateBounds(penetapan.tanggalMulai);
  const signatory = resolvePenetapanSignatory({
    nakerData: state.nakerData,
    tanggalMulai: penetapan.tanggalMulai,
    nilaiTotal: summary.total,
    branch: penetapan.branch
  });

  const draft = {
    nomorKesanggupan: existing?.nomorKesanggupan || '',
    tanggalKesanggupan: existing?.tanggalKesanggupan || ''
  };
  let previewVersion = state.lastPdfVersion === 'manual' ? 'manual' : 'myta';
  let previewBoqOrientation = state.lastManualBoqOrientation === 'landscape' ? 'landscape' : 'portrait';
  let currentPenPdfResult = null;

  const lopRowsHtml = summary.lokasis.length
    ? summary.lokasis
        .map(
          (lop) => `
            <tr>
              <td class="tabular-nums">${String(lop.no).padStart(2, '0')}</td>
              <td class="tabular-nums">${escapeHtml(lop.wbs)}</td>
              <td class="tabular-nums">${escapeHtml(lop.pid)}</td>
              <td class="ksg-lop-name-cell">${escapeHtml(lop.namaLop)}</td>
              <td class="align-right tabular-nums">${formatNumber(lop.material)}</td>
              <td class="align-right tabular-nums">${formatNumber(lop.jasa)}</td>
              <td class="align-right tabular-nums"><strong>${formatNumber(lop.total)}</strong></td>
            </tr>
          `
        )
        .join('')
    : `
        <tr>
          <td colspan="7" style="color:var(--ink-secondary);text-align:center;">
            Tidak ada rincian lokasi LOP pada penetapan ini.
          </td>
        </tr>
      `;

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>Kesanggupan berstatus Cancel (riwayat).</strong>
                <div>Surat kesanggupan ${escapeHtml(ksgId)} untuk Penetapan ${escapeHtml(penId)} telah dibatalkan${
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
                  <div>Anda sedang melihat detail Kesanggupan ${escapeHtml(ksgId)}. Seluruh kolom dikunci agar tidak berubah.</div>
                </div>
              </div>
            `
            : ''
      }

      <div class="ksg-workspace">
        <section class="card pen-section-card ksg-pdf-card" aria-labelledby="ksg-pdf-heading">
          <div class="ksg-pdf-head">
            <div>
              <h2 class="pen-section-title" id="ksg-pdf-heading">Preview PDF Penetapan ${escapeHtml(penId)}</h2>
              <p class="form-hint" id="ksg-pen-pdf-meta">Menyusun dokumen referensi penetapan...</p>
            </div>
            <div class="ksg-pdf-actions">
              <div class="pen-pdf-version-tabs" role="group" aria-label="Versi PDF Penetapan">
                <button
                  type="button"
                  id="ksg-pen-pdf-myta"
                  class="pen-pdf-ver-btn ${previewVersion === 'myta' ? 'is-active' : ''}"
                  aria-pressed="${previewVersion === 'myta'}"
                >
                  MYTA
                </button>
                <button
                  type="button"
                  id="ksg-pen-pdf-manual"
                  class="pen-pdf-ver-btn ${previewVersion === 'manual' ? 'is-active' : ''}"
                  aria-pressed="${previewVersion === 'manual'}"
                >
                  Manual
                </button>
              </div>
              <div
                id="ksg-pen-orient-wrap"
                class="pen-pdf-orient-group"
                role="group"
                aria-label="Orientasi BOQ versi manual"
                ${previewVersion === 'manual' ? '' : 'hidden'}
              >
                <span class="pen-pdf-orient-label">BOQ:</span>
                <div class="pen-pdf-version-tabs">
                  <button
                    type="button"
                    id="ksg-pen-orient-portrait"
                    class="pen-pdf-ver-btn ${previewBoqOrientation === 'portrait' ? 'is-active' : ''}"
                    aria-pressed="${previewBoqOrientation === 'portrait'}"
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    id="ksg-pen-orient-landscape"
                    class="pen-pdf-ver-btn ${previewBoqOrientation === 'landscape' ? 'is-active' : ''}"
                    aria-pressed="${previewBoqOrientation === 'landscape'}"
                  >
                    Landscape
                  </button>
                </div>
              </div>
              <a
                class="btn-compact"
                id="ksg-pen-pdf-newtab"
                href="#"
                target="_blank"
                rel="noopener"
              >
                ${iconSpan('externalLink')}Tab Baru
              </a>
              <button type="button" class="btn-compact" id="ksg-pen-pdf-download">
                ${iconSpan('download')}Unduh
              </button>
            </div>
          </div>

          <div id="ksg-pen-pdf-host" class="ksg-pdf-host"></div>
        </section>

        <div class="ksg-main-col">
          <form id="ksg-main-form" class="card pen-section-card" novalidate>
            <div class="pen-section-header">
              <div>
                <h2 class="pen-section-title" id="ksg-form-heading">Data Surat Kesanggupan</h2>
                <p class="form-hint">Isi nomor dan tanggal surat kesanggupan dari mitra sesuai batas waktu yang berlaku.</p>
              </div>
            </div>

            <div class="ksg-input-grid">
              <div class="form-field">
                <label class="form-label" for="ksg-nomor">Nomor Kesanggupan <span class="form-required" aria-hidden="true">*</span></label>
                <input
                  id="ksg-nomor"
                  name="nomorKesanggupan"
                  class="form-input tabular-nums"
                  type="text"
                  value="${escapeHtml(draft.nomorKesanggupan)}"
                  placeholder="085/SK/FMP/04/2026"
                  autocomplete="off"
                  required
                  aria-invalid="false"
                  aria-describedby="ksg-nomor-err"
                  ${isReadOnly ? 'disabled' : ''}
                />
                <span id="ksg-nomor-err" class="field-error-msg" role="alert"></span>
              </div>

              <div class="form-field">
                <label class="form-label" for="ksg-tanggal">Tanggal Kesanggupan <span class="form-required" aria-hidden="true">*</span></label>
                <input
                  id="ksg-tanggal"
                  name="tanggalKesanggupan"
                  class="form-input tabular-nums"
                  type="date"
                  value="${escapeHtml(draft.tanggalKesanggupan)}"
                  ${bounds.minDate ? `min="${escapeHtml(bounds.minDate)}"` : ''}
                  ${bounds.maxDate ? `max="${escapeHtml(bounds.maxDate)}"` : ''}
                  required
                  aria-invalid="false"
                  aria-describedby="ksg-tanggal-hint ksg-tanggal-err"
                  ${isReadOnly ? 'disabled' : ''}
                />
                <span id="ksg-tanggal-hint" class="form-hint">
                  ${
                    bounds.minDate && bounds.maxDate
                      ? `Rentang berlaku: ${escapeHtml(formatDateSlash(bounds.minDate))} s.d. ${escapeHtml(formatDateSlash(bounds.maxDate))} (maks. ${KESANGGUPAN_WINDOW_DAYS} hari sejak tanggal penetapan).`
                      : 'Tanggal penetapan belum tersedia.'
                  }
                </span>
                <span id="ksg-tanggal-err" class="field-error-msg" role="alert"></span>
              </div>
            </div>

            <div class="ksg-party-strip">
              <div class="ksg-party-item">
                <span class="ksg-info-label">Penandatangan Mitra</span>
                <span class="ksg-info-value">${escapeHtml(mitra?.pimpinan || '-')}</span>
                <span class="ksg-info-sub">${escapeHtml(mitra?.jabatan || '-')} (${escapeHtml(penetapan.mitra || '-')})</span>
              </div>
              <div class="ksg-party-item">
                <span class="ksg-info-label">Tujuan Surat (PT. Telkom Akses)</span>
                <span class="ksg-info-value">${escapeHtml(signatory.jabatan)}</span>
                <span class="ksg-info-sub">${escapeHtml(signatory.reason)}</span>
              </div>
            </div>
          </form>

          <section class="card pen-section-card" aria-labelledby="ksg-ref-heading">
            <div class="pen-section-header">
              <div>
                <h2 class="pen-section-title" id="ksg-ref-heading">Informasi Penetapan (Read-Only)</h2>
                <p class="form-hint">Ditarik otomatis dari Surat Penetapan ${escapeHtml(penId)} dan tidak dapat diubah di halaman ini.</p>
              </div>
              <span class="badge ${penetapan.status === 'Cancel' ? 'badge-alert' : 'badge-done'}">${escapeHtml(penetapan.status || 'Done')}</span>
            </div>
            ${
              penetapan.status === 'Cancel'
                ? `
                  <div class="pen-cancel-banner" role="status" style="margin-bottom:14px;">
                    ${iconSpan('alertTriangle')}
                    <div>
                      <strong>Perhatian: Surat Penetapan sumber berstatus Cancel.</strong>
                      <div>Dokumen Penetapan ${escapeHtml(penId)} telah dibatalkan.</div>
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
                <span class="ksg-info-label">Nomor Penetapan</span>
                <span class="ksg-info-value tabular-nums">${escapeHtml(penetapan.nomorSurat || '-')}</span>
              </div>
              <div class="ksg-info-item">
                <span class="ksg-info-label">Tanggal Penetapan</span>
                <span class="ksg-info-value tabular-nums">${escapeHtml(formatTanggalIndonesia(penetapan.tanggalMulai))}</span>
              </div>
              <div class="ksg-info-item">
                <span class="ksg-info-label">Branch / Paket KHS</span>
                <span class="ksg-info-value">${escapeHtml(penetapan.branch || '-')} (${escapeHtml(summary.paket)})</span>
              </div>
              <div class="ksg-info-item">
                <span class="ksg-info-label">Jangka Waktu</span>
                <span class="ksg-info-value tabular-nums">${escapeHtml(String(penetapan.jangkaWaktu || 0))} hari${penetapan.tanggalAkhir ? ` (s.d. ${escapeHtml(formatDateSlash(penetapan.tanggalAkhir))})` : ''}</span>
              </div>
              <div class="ksg-info-item">
                <span class="ksg-info-label">Skema</span>
                <span class="ksg-info-value">${escapeHtml(penetapan.skema || '-')}</span>
              </div>
              <div class="ksg-info-item">
                <span class="ksg-info-label">Periode KHS</span>
                <span class="ksg-info-value">${escapeHtml(summary.sheetLabel)}</span>
              </div>
            </div>

            <div class="ksg-lop-block">
              <h3 class="ksg-sub-heading">Daftar LOP &amp; Nilai Pekerjaan</h3>
              <div class="table-region" role="region" aria-label="Tabel daftar LOP dan nilai pekerjaan" tabindex="0">
                <table class="data-table ksg-lop-table" aria-label="Daftar LOP dan nilai pekerjaan">
                  <thead>
                    <tr>
                      <th scope="col">No</th>
                      <th scope="col">WBS</th>
                      <th scope="col">PID</th>
                      <th scope="col">Nama LOP</th>
                      <th scope="col" class="align-right">Material</th>
                      <th scope="col" class="align-right">Jasa</th>
                      <th scope="col" class="align-right">Nilai LOP</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${lopRowsHtml}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="pen-summary-totals">
              <div class="pen-summary-line">
                <span class="pen-summary-label">Total Harga (Sebelum PPn)</span>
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
        </div>
      </div>

      <p id="ksg-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="ksg-cancel-doc-btn">${iconSpan('trash')}Cancel Kesanggupan</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="ksg-back-btn">Back</button>
          ${
            isViewMode && existing?.status === 'Done'
              ? `<button type="button" class="btn btn-primary" id="ksg-view-generate-btn">${iconSpan('filePdf')}Generate / Preview PDF</button>`
              : isReadOnly
                ? ''
                : `
                  <button type="button" class="btn btn-primary" id="ksg-submit-btn">Submit</button>
                  <button type="button" class="btn btn-draft" id="ksg-draft-btn">Draft</button>
                `
          }
        </div>
      </div>
    </div>
  `;

  const pdfHostEl = container.querySelector('#ksg-pen-pdf-host');
  const pdfMetaEl = container.querySelector('#ksg-pen-pdf-meta');
  const pdfMytaBtn = container.querySelector('#ksg-pen-pdf-myta');
  const pdfManualBtn = container.querySelector('#ksg-pen-pdf-manual');
  const pdfNewTabEl = container.querySelector('#ksg-pen-pdf-newtab');
  const pdfDownloadBtn = container.querySelector('#ksg-pen-pdf-download');

  const pdfOrientWrap = container.querySelector('#ksg-pen-orient-wrap');
  const pdfOrientPortraitBtn = container.querySelector('#ksg-pen-orient-portrait');
  const pdfOrientLandscapeBtn = container.querySelector('#ksg-pen-orient-landscape');

  const renderEmbeddedPenetapanPdf = (version, orientOverride) => {
    previewVersion = version === 'manual' ? 'manual' : 'myta';
    if (orientOverride === 'portrait' || orientOverride === 'landscape') {
      previewBoqOrientation = orientOverride;
    }
    destroyKesanggupanFormResources();
    currentPenPdfResult = null;

    pdfMytaBtn?.classList.toggle('is-active', previewVersion === 'myta');
    pdfMytaBtn?.setAttribute('aria-pressed', String(previewVersion === 'myta'));
    pdfManualBtn?.classList.toggle('is-active', previewVersion === 'manual');
    pdfManualBtn?.setAttribute('aria-pressed', String(previewVersion === 'manual'));
    if (pdfOrientWrap) pdfOrientWrap.hidden = previewVersion !== 'manual';
    pdfOrientPortraitBtn?.classList.toggle('is-active', previewBoqOrientation === 'portrait');
    pdfOrientPortraitBtn?.setAttribute('aria-pressed', String(previewBoqOrientation === 'portrait'));
    pdfOrientLandscapeBtn?.classList.toggle('is-active', previewBoqOrientation === 'landscape');
    pdfOrientLandscapeBtn?.setAttribute('aria-pressed', String(previewBoqOrientation === 'landscape'));

    try {
      const result = generatePenetapanPdf({
        version: previewVersion,
        boqOrientation: previewBoqOrientation,
        record: penetapan,
        mitra,
        khsData: state.khsData,
        nakerData: state.nakerData
      });
      currentPenPdfResult = result;
      activeEmbeddedPdfUrl = URL.createObjectURL(result.blob);
      callbacks.onPdfVersionChanged?.(previewVersion);
      if (previewVersion === 'manual') {
        callbacks.onBoqOrientationChanged?.(previewBoqOrientation);
      }

      if (pdfMetaEl) {
        const orientSuffix =
          previewVersion === 'manual'
            ? ` | BOQ ${previewBoqOrientation === 'landscape' ? 'Landscape' : 'Portrait'}`
            : '';
        pdfMetaEl.textContent = `${result.filename} | ${result.pageCount} halaman A4${orientSuffix}`;
      }
      if (pdfNewTabEl) {
        pdfNewTabEl.href = activeEmbeddedPdfUrl;
        pdfNewTabEl.hidden = false;
      }
      if (pdfDownloadBtn) pdfDownloadBtn.disabled = false;

      if (pdfHostEl) {
        pdfHostEl.innerHTML = `
          <iframe
            class="ksg-pdf-frame"
            src="${activeEmbeddedPdfUrl}"
            title="Preview PDF ${escapeHtml(result.filename)}"
            width="100%"
            height="720"
          ></iframe>
          <p class="pdf-viewer-fallback">
            Jika pratinjau PDF tidak tampil, gunakan tombol <strong>Tab Baru</strong> atau <strong>Unduh</strong> di atas.
          </p>
        `;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menampilkan preview PDF Penetapan.';
      if (pdfMetaEl) pdfMetaEl.textContent = 'Gagal memuat pratinjau PDF';
      if (pdfNewTabEl) pdfNewTabEl.hidden = true;
      if (pdfDownloadBtn) pdfDownloadBtn.disabled = true;
      if (pdfHostEl) {
        pdfHostEl.innerHTML = `<div class="pen-pdf-error" role="alert">${escapeHtml(msg)}</div>`;
      }
    }
  };

  renderEmbeddedPenetapanPdf(previewVersion, previewBoqOrientation);

  pdfMytaBtn?.addEventListener('click', () => {
    if (previewVersion !== 'myta') renderEmbeddedPenetapanPdf('myta');
  });
  pdfManualBtn?.addEventListener('click', () => {
    if (previewVersion !== 'manual') renderEmbeddedPenetapanPdf('manual');
  });
  pdfOrientPortraitBtn?.addEventListener('click', () => {
    if (previewBoqOrientation !== 'portrait') renderEmbeddedPenetapanPdf('manual', 'portrait');
  });
  pdfOrientLandscapeBtn?.addEventListener('click', () => {
    if (previewBoqOrientation !== 'landscape') renderEmbeddedPenetapanPdf('manual', 'landscape');
  });
  pdfDownloadBtn?.addEventListener('click', () => {
    if (!currentPenPdfResult) return;
    downloadPenetapanPdf(currentPenPdfResult);
    callbacks.showToast?.(`Mengunduh ${currentPenPdfResult.filename}`);
  });

  const nomorInput = container.querySelector('#ksg-nomor');
  const nomorErr = container.querySelector('#ksg-nomor-err');
  const tanggalInput = container.querySelector('#ksg-tanggal');
  const tanggalErr = container.querySelector('#ksg-tanggal-err');
  const formErrorEl = container.querySelector('#ksg-form-error');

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

  const checkDateLive = () => {
    const val = (tanggalInput?.value || '').trim();
    if (!val) {
      clearFieldInvalid(tanggalInput, tanggalErr);
      return true;
    }
    const res = validateKesanggupanDate(val, penetapan.tanggalMulai);
    if (!res.valid) {
      setFieldInvalid(tanggalInput, tanggalErr, res.message);
      return false;
    }
    clearFieldInvalid(tanggalInput, tanggalErr);
    return true;
  };

  nomorInput?.addEventListener('input', () => {
    draft.nomorKesanggupan = nomorInput.value;
    if (nomorInput.value.trim()) {
      clearFieldInvalid(nomorInput, nomorErr);
      showFormError('');
    }
  });

  tanggalInput?.addEventListener('input', () => {
    draft.tanggalKesanggupan = tanggalInput.value;
    if (checkDateLive()) showFormError('');
  });
  tanggalInput?.addEventListener('change', () => {
    draft.tanggalKesanggupan = tanggalInput.value;
    if (checkDateLive()) showFormError('');
  });

  const buildPayload = (status) => {
    const now = new Date().toISOString();
    return {
      id: ksgId,
      penetapanId: penId,
      nomorKesanggupan: (nomorInput?.value || '').trim(),
      tanggalKesanggupan: (tanggalInput?.value || '').trim(),
      status,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      cancelledAt: status === 'Cancel' ? now : existing?.cancelledAt || null,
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

  container.querySelector('#ksg-back-btn')?.addEventListener('click', () => {
    destroyKesanggupanFormResources();
    callbacks.onBackToKesanggupanList?.();
  });

  container.querySelector('#ksg-view-generate-btn')?.addEventListener('click', () => {
    callbacks.openGenerateKesanggupanPdf?.(penId);
  });

  container.querySelector('#ksg-draft-btn')?.addEventListener('click', () => {
    showFormError('');
    const tglVal = (tanggalInput?.value || '').trim();
    if (tglVal) {
      const check = validateKesanggupanDate(tglVal, penetapan.tanggalMulai);
      if (!check.valid) {
        setFieldInvalid(tanggalInput, tanggalErr, check.message);
        showFormError(check.message);
        tanggalInput?.focus();
        return;
      }
    }
    destroyKesanggupanFormResources();
    callbacks.onSaveKesanggupan?.(buildPayload('Draft Kesanggupan'));
  });

  container.querySelector('#ksg-submit-btn')?.addEventListener('click', () => {
    showFormError('');
    let firstInvalid = null;
    const nomorVal = (nomorInput?.value || '').trim();
    if (!nomorVal) {
      setFieldInvalid(nomorInput, nomorErr, 'Nomor kesanggupan wajib diisi.');
      firstInvalid = firstInvalid || nomorInput;
    } else {
      clearFieldInvalid(nomorInput, nomorErr);
    }

    const tglVal = (tanggalInput?.value || '').trim();
    const dateCheck = validateKesanggupanDate(tglVal, penetapan.tanggalMulai);
    if (!dateCheck.valid) {
      setFieldInvalid(tanggalInput, tanggalErr, dateCheck.message);
      firstInvalid = firstInvalid || tanggalInput;
    } else {
      clearFieldInvalid(tanggalInput, tanggalErr);
    }

    if (firstInvalid) {
      showFormError(
        !dateCheck.valid && nomorVal
          ? dateCheck.message
          : 'Lengkapi Nomor Kesanggupan dan Tanggal Kesanggupan sesuai rentang yang berlaku.'
      );
      firstInvalid.focus();
      return;
    }

    destroyKesanggupanFormResources();
    callbacks.onSaveKesanggupan?.(buildPayload('Done'));
  });

  container.querySelector('#ksg-cancel-doc-btn')?.addEventListener('click', () => {
    openConfirmDeleteModal({
      title: `Cancel Kesanggupan ${ksgId}?`,
      message:
        'Kesanggupan ini tidak akan dihapus dari daftar. Statusnya akan berubah menjadi Cancel dan tersimpan sebagai history.',
      confirmLabel: 'Ya, Cancel Kesanggupan',
      onConfirm: () => {
        destroyKesanggupanFormResources();
        callbacks.onCancelKesanggupan?.(penId);
      }
    });
  });
}
