import { iconSpan } from '../components/icons.js';
import {
  openAktualGenerateModal,
  openBoqOcrReviewModal,
  openConfirmDeleteModal,
  openUploadedImagePreviewModal,
  openUploadedPdfBlobModal
} from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import { formatFileSize } from '../utils/mitraStore.js';
import { formatQtyDot, formatTanggalIndonesia } from '../utils/nakerStore.js';
import { formatOspFoId, normalizePenetapanId, normalizeUtAbdId } from '../utils/ospFoIds.js';
import {
  buildKhsDesignatorIndex,
  findKhsSheet,
  formatDateSlash,
  searchKhsDesignators
} from '../utils/penetapanStore.js';
import { resolveDefaultUtSignatories } from '../utils/utAbdStore.js';
import {
  AKTUAL_LOP_MODES,
  buildInitialAktualLops,
  computeAktualReconciliation,
  getAktualBoqDocEntry,
  saveAktualBoqDoc,
  validateAktualBoqFile
} from '../utils/aktualStore.js';
import { extractBoqFromUploadedFile } from '../utils/boqOcrParser.js';

let activePreviewUrl = null;
let formCleanup = null;
let renderGen = 0;

function revokePreviewUrl() {
  if (activePreviewUrl) {
    URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = null;
  }
}

export function destroyAktualFormResources() {
  renderGen += 1;
  if (typeof formCleanup === 'function') {
    formCleanup();
    formCleanup = null;
  }
  revokePreviewUrl();
}

function buildSignatoryOptionKey(sig) {
  return `${String(sig?.nama || '').trim().toUpperCase()}::${String(sig?.jabatan || '').trim().toUpperCase()}`;
}

function formatQtyDisplay(val) {
  if (val === '' || val === null || val === undefined) return '';
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  return String(Math.round(num * 100) / 100);
}

function modeBadgeHtml(lop) {
  if (lop.lopMode === AKTUAL_LOP_MODES.DROP) {
    return `<span class="badge badge-alert">DROP (Terkunci)</span>`;
  }
  if (lop.lopMode === AKTUAL_LOP_MODES.PARSIAL) {
    return `<span class="badge badge-warn">PARSIAL (Terkunci)</span>`;
  }
  if (lop.lopMode === AKTUAL_LOP_MODES.PRIOR_BATCH) {
    return `<span class="badge badge-neutral">Sudah UT: ${escapeHtml(lop.priorBatchLabel || 'Batch sebelumnya')}</span>`;
  }
  return `<span class="badge badge-ok">Aktif</span>`;
}

export function renderAktualFormPage(container, state, callbacks) {
  destroyAktualFormResources();
  const thisGen = renderGen;

  const editor = state.aktualEditor || { mode: 'create', utId: null, penetapanId: null };
  const requestedUtId = editor.utId ? normalizeUtAbdId(editor.utId) : '';
  const existing = requestedUtId
    ? (state.aktualList || []).find((a) => normalizeUtAbdId(a.utId) === requestedUtId) || null
    : null;
  const utAbd = requestedUtId
    ? (state.utAbdList || []).find((u) => normalizeUtAbdId(u.id) === requestedUtId) || existing?.utAbdSnapshot || null
    : null;
  const penId = normalizePenetapanId(
    utAbd?.penetapanId || existing?.penetapanId || editor.penetapanId || ''
  );
  const pesanan = penId
    ? (state.pesananList || []).find((p) => normalizePenetapanId(p.penetapanId) === penId) ||
      existing?.pesananSnapshot ||
      utAbd?.pesananSnapshot ||
      null
    : null;
  const kesanggupan = penId
    ? (state.kesanggupanList || []).find((k) => normalizePenetapanId(k.penetapanId) === penId) ||
      existing?.kesanggupanSnapshot ||
      utAbd?.kesanggupanSnapshot ||
      pesanan?.kesanggupanSnapshot ||
      null
    : null;
  const penetapan = penId
    ? (state.penetapanList || []).find((p) => normalizePenetapanId(p.id) === penId) ||
      existing?.penetapanSnapshot ||
      utAbd?.penetapanSnapshot ||
      pesanan?.penetapanSnapshot ||
      null
    : null;

  if (!penetapan || !utAbd) {
    container.innerHTML = `
      <section class="card">
        ${renderEmptyState({
          title: 'Data UT & ABD tidak ditemukan',
          reason: 'Pilih salah satu pekerjaan UT & ABD berstatus Done dari List Aktual untuk mengisi kuantitas aktual dan rekonsiliasi.',
          actionLabel: 'Kembali ke List Aktual',
          actionId: 'akt-missing-back-btn'
        })}
      </section>
    `;
    container.querySelector('#akt-missing-back-btn')?.addEventListener('click', () => {
      callbacks.onBackToAktualList?.();
    });
    return;
  }

  const utId = normalizeUtAbdId(utAbd.id);
  const akId = formatOspFoId('aktual', utId);
  const spId = formatOspFoId('pesanan', penId);
  const jenisTagihan = String(utAbd.jenisTagihan || existing?.jenisTagihan || 'PENUH').toUpperCase();
  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;

  const sheet = findKhsSheet(state.khsData, penetapan.khsId);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const mitraObj =
    (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === String(penetapan.mitra || '').trim().toUpperCase()
    ) || null;

  const defaultRekonDate =
    existing?.tanggalRekon ||
    utAbd.baAbdDateIso ||
    utAbd.deliveryDateIso ||
    pesanan?.deliveryDate ||
    penetapan.tanggalAkhir ||
    new Date().toISOString().slice(0, 10);

  const defaultSig = resolveDefaultUtSignatories({
    nakerData: state.nakerData,
    docDateIso: defaultRekonDate,
    branch: penetapan.branch
  });

  const draft = {
    tanggalRekon: defaultRekonDate,
    signatories: {
      so: existing?.signatories?.so?.nama
        ? { ...existing.signatories.so }
        : utAbd?.signatories?.so?.nama
          ? { ...utAbd.signatories.so }
          : { ...defaultSig.so }
    },
    lops: buildInitialAktualLops({
      penetapan,
      utAbd,
      utAbdList: state.utAbdList || [],
      existingLops: existing?.lops || [],
      khsData: state.khsData
    })
  };

  let boqAktualOrient = state.lastAktualBoqOrientation || 'portrait';
  let boqTkOrient = state.lastAktualTkOrientation || 'landscape';
  const pendingDocs = new Map();
  const ocrResults = new Map();
  const docProgress = new Map();
  const docErrors = new Map();
  let dateError = '';
  let activeDropzoneUid = '';

  const buildSnapshotForPdf = () => {
    const recon = computeAktualReconciliation({
      penetapan,
      pesanan,
      utAbd,
      aktualLops: draft.lops,
      khsData: state.khsData
    });
    return {
      id: akId,
      utId,
      penetapanId: penId,
      pesananId: spId,
      kesanggupanId: formatOspFoId('kesanggupan', penId),
      batchIndex: Math.max(1, Math.floor(Number(utAbd.batchIndex) || 1)),
      jenisTagihan,
      tanggalRekon: draft.tanggalRekon,
      signatories: { so: { ...draft.signatories.so } },
      lops: draft.lops.map((l) => ({ ...l, items: l.items.map((it) => ({ ...it })) })),
      nilaiSp: recon.totalSp.total,
      nilaiRekon: recon.totalRekon.total,
      nilaiTambah: recon.totalTambah.total,
      nilaiKurang: recon.totalKurang.total
    };
  };

  const openGenerateModal = (docKey = 'ba-rekon') => {
    openAktualGenerateModal({
      aktual: buildSnapshotForPdf(),
      utAbd,
      utAbdList: state.utAbdList || [],
      pesanan,
      kesanggupan,
      penetapan,
      mitra: mitraObj,
      khsData: state.khsData,
      nakerData: state.nakerData,
      initialDocKey: docKey,
      initialBoqAktualOrientation: boqAktualOrient,
      initialBoqTkOrientation: boqTkOrient,
      onOrientationChanged: (docType, orient) => {
        if (docType === 'boq-aktual') {
          boqAktualOrient = orient;
          callbacks.onAktualOrientationChanged?.('boq-aktual', orient);
        } else if (docType === 'boq-tk') {
          boqTkOrient = orient;
          callbacks.onAktualOrientationChanged?.('boq-tk', orient);
        }
      },
      onToast: callbacks.showToast
    });
  };

  const buildSelectOptionsHtml = (options, selectedSig) => {
    const selectedKey = buildSignatoryOptionKey(selectedSig);
    const list = [...options];
    if (selectedSig?.nama && !list.some((o) => buildSignatoryOptionKey(o) === selectedKey)) {
      list.unshift({
        optionKey: selectedKey,
        nama: selectedSig.nama,
        jabatan: selectedSig.jabatan || '',
        nik: selectedSig.nik || ''
      });
    }
    return list
      .map((opt) => {
        const key = buildSignatoryOptionKey(opt);
        const sel = key === selectedKey ? 'selected' : '';
        return `<option value="${escapeHtml(key)}" ${sel}>${escapeHtml(opt.nama)} (${escapeHtml(opt.jabatan)})</option>`;
      })
      .join('');
  };

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>Aktual berstatus Cancel (riwayat).</strong>
                <div>Dokumen ${escapeHtml(akId)} (${escapeHtml(jenisTagihan)}) telah dibatalkan dan disimpan sebagai arsip history.</div>
              </div>
            </div>
          `
          : isViewMode && existing
            ? `
              <div class="pen-view-banner" role="status">
                ${iconSpan('eye')}
                <div>
                  <strong>Mode View (Hanya Lihat)</strong>
                  <div>Anda sedang melihat data Aktual ${escapeHtml(akId)} (${escapeHtml(jenisTagihan)}). Perubahan dikunci, namun tombol Generate 5 dokumen PDF tetap aktif.</div>
                </div>
              </div>
            `
            : ''
      }

      <section class="card pen-section-card" aria-labelledby="akt-ref-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="akt-ref-heading">Referensi UT &amp; ABD &amp; Tanggal Rekonsiliasi</h2>
            <p class="form-hint">Terhubung dari ${escapeHtml(utId)} (${escapeHtml(spId)}). Data SP/PO berasal dari Penetapan &amp; Pesanan.</p>
          </div>
          <div class="ut-ref-badges">
            <span class="badge ${jenisTagihan.startsWith('PARSIAL') ? 'badge-warn' : 'badge-neutral'}">${escapeHtml(jenisTagihan)}</span>
            <span class="badge badge-done">UT Done</span>
          </div>
        </div>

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
            <span class="ksg-info-value">${escapeHtml(penetapan.branch || '-')} (${escapeHtml(penetapan.paket || 'Paket-9')})</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">No. Surat Pesanan</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(pesanan?.nomorPesanan || pesanan?.poId || '-')}</span>
            <span class="ksg-info-sub">${escapeHtml(formatTanggalIndonesia(pesanan?.tanggalPesanan))}</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">No. BA ABD / TOC</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(utAbd.nomorBaAbd || '-')}</span>
            <span class="ksg-info-sub">TOC ${escapeHtml(formatDateSlash(utAbd.deliveryDateIso || pesanan?.deliveryDate) || '-')}</span>
          </div>
        </div>

        <div class="ut-sig-select-grid">
          <div class="form-field">
            <label class="form-label" for="akt-tanggal-rekon">Tanggal Rekonsiliasi <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="akt-tanggal-rekon"
              type="date"
              class="form-input tabular-nums"
              value="${escapeHtml(draft.tanggalRekon)}"
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="akt-tanggal-err" class="field-error-msg"></span>
          </div>
          <div class="form-field">
            <label class="form-label" for="akt-so-select">Penandatangan TA (SO / Mgr)</label>
            <select id="akt-so-select" class="form-select" ${isReadOnly ? 'disabled' : ''}>
              ${buildSelectOptionsHtml(defaultSig.soOptions, draft.signatories.so)}
            </select>
          </div>
        </div>
      </section>

      <section class="card pen-section-card" aria-labelledby="akt-summary-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="akt-summary-heading">Ringkasan Nilai Rekonsiliasi</h2>
            <p class="form-hint">Perhitungan otomatis Tambah/Kurang antara nilai PO/SP dan kuantitas Aktual seluruh LOP aktif.</p>
          </div>
          <span id="akt-balance-badge" class="badge badge-neutral">Menunggu input</span>
        </div>
        <div id="akt-kpi-host" class="akt-summary-grid"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="akt-lops-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="akt-lops-heading">BOQ Aktual per LOP &amp; Ekstraksi PDF/OCR</h2>
            <p class="form-hint">Isi kuantitas Aktual di samping kuantitas PO/SP, atau unggah PDF/gambar BOQ UT agar terisi otomatis lewat review Human-in-the-Loop.</p>
          </div>
        </div>
        <div id="akt-lops-host" class="akt-lops-stack"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="akt-gen-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="akt-gen-heading">Generate 5 Dokumen Rekonsiliasi (PDF)</h2>
            <p class="form-hint">Pratinjau dan unduh kelima dokumen PDF untuk tagihan ${escapeHtml(jenisTagihan)}.</p>
          </div>
        </div>
        <div class="akt-gen-grid">
          <div class="akt-gen-item">
            <div class="akt-gen-meta">
              <strong>1. BOQ Aktual</strong>
              <span>Lampiran rekapitulasi kuantitas aktual</span>
            </div>
            <div class="akt-orient-toggle" role="group" aria-label="Orientasi BOQ Aktual">
              <button type="button" class="btn-compact ${boqAktualOrient === 'portrait' ? 'is-active' : ''}" data-akt-orient="boq-aktual:portrait">Portrait</button>
              <button type="button" class="btn-compact ${boqAktualOrient === 'landscape' ? 'is-active' : ''}" data-akt-orient="boq-aktual:landscape">Landscape</button>
            </div>
            <button type="button" class="btn btn-secondary" data-akt-open-gen="boq-aktual">${iconSpan('filePdf')}Preview PDF</button>
          </div>

          <div class="akt-gen-item">
            <div class="akt-gen-meta">
              <strong>2. BOQ Tambah Kurang</strong>
              <span>Perbandingan SP, Aktual, Tambah, Kurang</span>
            </div>
            <div class="akt-orient-toggle" role="group" aria-label="Orientasi BOQ Tambah Kurang">
              <button type="button" class="btn-compact ${boqTkOrient === 'portrait' ? 'is-active' : ''}" data-akt-orient="boq-tk:portrait">Portrait</button>
              <button type="button" class="btn-compact ${boqTkOrient === 'landscape' ? 'is-active' : ''}" data-akt-orient="boq-tk:landscape">Landscape</button>
            </div>
            <button type="button" class="btn btn-secondary" data-akt-open-gen="boq-tk">${iconSpan('filePdf')}Preview PDF</button>
          </div>

          <div class="akt-gen-item">
            <div class="akt-gen-meta">
              <strong>3. Lampiran Rekon 1</strong>
              <span>Landscape A4 dengan kontrol pembulatan</span>
            </div>
            <button type="button" class="btn btn-secondary" data-akt-open-gen="rekon-1">${iconSpan('filePdf')}Preview PDF</button>
          </div>

          <div class="akt-gen-item">
            <div class="akt-gen-meta">
              <strong>4. Lampiran Rekon 2</strong>
              <span>Landscape A4 dengan blok tanda tangan</span>
            </div>
            <button type="button" class="btn btn-secondary" data-akt-open-gen="rekon-2">${iconSpan('filePdf')}Preview PDF</button>
          </div>

          <div class="akt-gen-item">
            <div class="akt-gen-meta">
              <strong>5. BA Rekon Pekerjaan</strong>
              <span>Berita Acara Rekonsiliasi (Poin 1-8)</span>
            </div>
            <button type="button" class="btn btn-secondary" data-akt-open-gen="ba-rekon">${iconSpan('filePdf')}Preview PDF</button>
          </div>
        </div>
      </section>

      <p id="akt-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="akt-cancel-doc-btn">${iconSpan('trash')}Cancel Aktual</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="akt-back-btn">Back</button>
          ${
            isViewMode && existing?.status === 'Done'
              ? `<button type="button" class="btn btn-primary" id="akt-view-gen-btn">${iconSpan('filePdf')}Generate 5 Dokumen PDF</button>`
              : isReadOnly
                ? ''
                : `
                  <button type="button" class="btn btn-primary" id="akt-submit-btn">Submit</button>
                  <button type="button" class="btn btn-draft" id="akt-draft-btn">Draft</button>
                `
          }
        </div>
      </div>
    </div>
  `;

  const kpiHost = container.querySelector('#akt-kpi-host');
  const balanceBadge = container.querySelector('#akt-balance-badge');
  const lopsHost = container.querySelector('#akt-lops-host');
  const formErrorEl = container.querySelector('#akt-form-error');

  const showFormError = (msg) => {
    if (!formErrorEl) return;
    formErrorEl.hidden = !msg;
    formErrorEl.textContent = msg || '';
  };

  const renderSummaryOnly = () => {
    const recon = computeAktualReconciliation({
      penetapan,
      pesanan,
      utAbd,
      aktualLops: draft.lops,
      khsData: state.khsData
    });
    const missingTotal = recon.billedLops
      .filter((l) => l.lopMode === AKTUAL_LOP_MODES.ACTIVE)
      .reduce((acc, l) => acc + l.missingCount, 0);

    if (balanceBadge) {
      if (missingTotal > 0) {
        balanceBadge.className = 'badge badge-warn';
        balanceBadge.textContent = `${missingTotal} item belum diisi`;
      } else if (recon.pembulatanChecks.balance) {
        balanceBadge.className = 'badge badge-done';
        balanceBadge.textContent = 'Seimbang (SP + Tambah - Kurang = Rekon)';
      } else {
        balanceBadge.className = 'badge badge-alert';
        balanceBadge.textContent = 'Perlu cek pembulatan';
      }
    }

    kpiHost.innerHTML = `
      <div class="akt-kpi-card">
        <span class="ksg-info-label">Nilai SP / PO (Sebelum PPN)</span>
        <strong class="akt-kpi-val tabular-nums">${escapeHtml(formatRupiah(recon.totalSp.total))}</strong>
        <span class="ksg-info-sub tabular-nums">Mat ${escapeHtml(formatRupiah(recon.totalSp.mat))} | Jasa ${escapeHtml(formatRupiah(recon.totalSp.jasa))}</span>
      </div>
      <div class="akt-kpi-card is-accent">
        <span class="ksg-info-label">Nilai Aktual / Rekon</span>
        <strong class="akt-kpi-val tabular-nums">${escapeHtml(formatRupiah(recon.totalRekon.total))}</strong>
        <span class="ksg-info-sub tabular-nums">Grand Total + PPN: ${escapeHtml(formatRupiah(recon.grandTotal))}</span>
      </div>
      <div class="akt-kpi-card is-ok">
        <span class="ksg-info-label">Pekerjaan Tambah (+)</span>
        <strong class="akt-kpi-val tabular-nums">${escapeHtml(formatRupiah(recon.totalTambah.total))}</strong>
        <span class="ksg-info-sub tabular-nums">Mat ${escapeHtml(formatRupiah(recon.totalTambah.mat))} | Jasa ${escapeHtml(formatRupiah(recon.totalTambah.jasa))}</span>
      </div>
      <div class="akt-kpi-card is-danger">
        <span class="ksg-info-label">Pekerjaan Kurang (-)</span>
        <strong class="akt-kpi-val tabular-nums">${escapeHtml(formatRupiah(recon.totalKurang.total))}</strong>
        <span class="ksg-info-sub tabular-nums">Mat ${escapeHtml(formatRupiah(recon.totalKurang.mat))} | Jasa ${escapeHtml(formatRupiah(recon.totalKurang.jasa))}</span>
      </div>
    `;
    return recon;
  };

  const openDocPreview = async (lop) => {
    const pending = pendingDocs.get(lop.lopUid);
    let buffer = pending?.buffer || null;
    let fileName = pending?.fileName || lop.boqDocFileName || 'BOQ_UT';
    let mimeType = pending?.mimeType || lop.boqDocMime || 'application/pdf';
    let kind = pending?.kind || lop.boqDocKind || 'pdf';
    if (!buffer) {
      const stored = await getAktualBoqDocEntry(utId, lop.lopUid);
      if (thisGen !== renderGen) return;
      if (stored?.buffer) {
        buffer = stored.buffer;
        fileName = stored.fileName || fileName;
        mimeType = stored.mimeType || mimeType;
        kind = stored.kind || kind;
      }
    }
    if (!buffer) {
      callbacks.showToast?.('File BOQ UT belum tersedia untuk pratinjau.');
      return;
    }
    revokePreviewUrl();
    const blob = new Blob([buffer], { type: mimeType });
    activePreviewUrl = URL.createObjectURL(blob);
    if (kind === 'image' || mimeType.startsWith('image/')) {
      openUploadedImagePreviewModal({
        title: `BOQ UT: ${lop.displayName}`,
        subtitle: fileName,
        url: activePreviewUrl,
        fileName,
        onClose: revokePreviewUrl
      });
    } else {
      openUploadedPdfBlobModal({
        title: `BOQ UT: ${lop.displayName}`,
        subtitle: fileName,
        url: activePreviewUrl,
        fileName,
        onClose: revokePreviewUrl
      });
    }
  };

  const applyExtractedItems = (lop, rowsToApply) => {
    if (!lop || !Array.isArray(rowsToApply) || !rowsToApply.length) return;
    let updatedCount = 0;
    let addedCount = 0;
    for (const r of rowsToApply) {
      const des = String(r.designator || '').trim();
      if (!des) continue;
      const qtyNum = Number(r.aktual);
      if (!Number.isFinite(qtyNum) || qtyNum < 0) continue;
      const key = des.toUpperCase();
      const existingItem = lop.items.find((it) => String(it.designator || '').trim().toUpperCase() === key);
      if (existingItem) {
        existingItem.aktualQty = Math.round(qtyNum * 100) / 100;
        updatedCount += 1;
      } else {
        const khsMatch = khsIndex.get(key) || null;
        lop.items.push({
          designator: khsMatch?.designator || des,
          spQty: 0,
          aktualQty: Math.round(qtyNum * 100) / 100,
          useMaterial: Boolean(r.useMaterial),
          isAdded: true
        });
        addedCount += 1;
      }
    }
    renderLops();
    renderSummaryOnly();
    showFormError('');
    callbacks.showToast?.(`BOQ ${lop.displayName}: ${updatedCount} item diperbarui, ${addedCount} designator baru ditambahkan.`);
  };

  const openOcrReview = (lop) => {
    const res = ocrResults.get(lop.lopUid);
    if (!res) {
      callbacks.showToast?.('Unggah file PDF atau gambar BOQ UT terlebih dahulu untuk membuka review.');
      return;
    }
    openBoqOcrReviewModal({
      lop,
      result: res,
      khsSheet: sheet,
      onApply: (acceptedRows) => applyExtractedItems(lop, acceptedRows)
    });
  };

  const handleBoqFileUpload = async (lop, file) => {
    if (!lop || !file || isReadOnly || lop.lopMode !== AKTUAL_LOP_MODES.ACTIVE) return;
    const uid = lop.lopUid;
    const check = validateAktualBoqFile(file);
    if (!check.ok) {
      docErrors.set(uid, check.error);
      renderLops();
      callbacks.showToast?.(check.error);
      return;
    }
    docErrors.delete(uid);
    const buffer = await file.arrayBuffer();
    if (thisGen !== renderGen) return;

    pendingDocs.set(uid, {
      buffer,
      fileName: file.name,
      kind: check.kind,
      mimeType: check.mimeType,
      size: file.size
    });
    lop.boqDocFileName = file.name;
    lop.boqDocKind = check.kind;
    lop.boqDocMime = check.mimeType;
    lop.boqDocSize = file.size;
    docProgress.set(uid, { pct: 8, message: 'Memulai pembacaan dokumen BOQ UT...' });
    renderLops();

    try {
      const result = await extractBoqFromUploadedFile(file, {
        arrayBuffer: buffer,
        khsIndex,
        existingSpItems: lop.items.filter((i) => !i.isAdded),
        onProgress: (p) => {
          if (thisGen !== renderGen) return;
          docProgress.set(uid, p);
          const bar = lopsHost.querySelector(`[data-akt-progress="${CSS.escape(uid)}"]`);
          const msg = lopsHost.querySelector(`[data-akt-progress-msg="${CSS.escape(uid)}"]`);
          if (bar) bar.value = Math.max(0, Math.min(100, p.pct || 0));
          if (msg) msg.textContent = p.message || 'Memproses dokumen...';
        }
      });
      if (thisGen !== renderGen) return;
      docProgress.delete(uid);
      ocrResults.set(uid, result);
      lop.boqDocSource = result.sourceType;
      lop.ocrSummary = {
        total: result.counts.total,
        valid: result.counts.valid,
        warning: result.counts.warning,
        error: result.counts.error,
        newDesignators: result.counts.newDesignators
      };
      renderLops();
      if (result.items.length > 0) {
        openOcrReview(lop);
      } else {
        callbacks.showToast?.('Dokumen tersimpan, namun tidak ada baris designator yang terdeteksi otomatis.');
      }
    } catch (err) {
      if (thisGen !== renderGen) return;
      docProgress.delete(uid);
      const msg = err instanceof Error ? err.message : 'Gagal mengekstrak BOQ dari file.';
      docErrors.set(uid, msg);
      renderLops();
      callbacks.showToast?.(msg);
    }
  };

  const renderLops = () => {
    const recon = renderSummaryOnly();
    lopsHost.innerHTML = draft.lops
      .map((lop, lIdx) => {
        const computedLop = recon.lopResults[lIdx];
        const isEditable = lop.lopMode === AKTUAL_LOP_MODES.ACTIVE && !isReadOnly;
        const progress = docProgress.get(lop.lopUid) || null;
        const errMsg = docErrors.get(lop.lopUid) || '';
        const hasOcrRes = ocrResults.has(lop.lopUid);
        const fileInputId = `akt-boq-file-${lIdx}`;
        const desInputId = `akt-add-des-${lIdx}`;
        const qtyInputId = `akt-add-qty-${lIdx}`;
        const matCheckId = `akt-add-mat-${lIdx}`;
        const datalistId = `akt-khs-list-${lIdx}`;

        const docUploadHtml =
          lop.lopMode !== AKTUAL_LOP_MODES.ACTIVE
            ? ''
            : `
              <div class="akt-doc-bar">
                <input
                  id="${fileInputId}"
                  class="sr-only"
                  type="file"
                  accept="application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,image/*"
                  data-akt-doc-input="${escapeHtml(lop.lopUid)}"
                  ${isReadOnly ? 'disabled' : ''}
                />
                ${
                  isEditable
                    ? `
                      <div
                        class="ut-upload-dropzone is-rekon akt-boq-dropzone"
                        tabindex="0"
                        role="region"
                        aria-label="Unggah PDF atau gambar BOQ UT untuk ${escapeHtml(lop.displayName)}"
                        data-akt-dropzone="${escapeHtml(lop.lopUid)}"
                      >
                        <div class="ut-dropzone-actions">
                          <button type="button" class="btn btn-secondary akt-pick-doc-btn" data-akt-pick-doc="${fileInputId}">
                            ${iconSpan('upload')}Upload PDF Scanned / Gambar BOQ UT
                          </button>
                          ${
                            lop.boqDocFileName
                              ? `<button type="button" class="btn-compact" data-akt-preview-doc="${escapeHtml(lop.lopUid)}">Preview</button>`
                              : ''
                          }
                          ${
                            hasOcrRes
                              ? `<button type="button" class="btn-compact btn-compact-accent" data-akt-review-ocr="${escapeHtml(lop.lopUid)}">Review OCR</button>`
                              : ''
                          }
                          <button type="button" class="btn-compact" data-akt-fill-sp="${escapeHtml(lop.lopUid)}">Sama dengan SP</button>
                        </div>
                        <span class="ut-dropzone-hint">
                          ${
                            lop.boqDocFileName
                              ? `File: ${escapeHtml(lop.boqDocFileName)}${lop.boqDocSize ? ` (${escapeHtml(formatFileSize(lop.boqDocSize))})` : ''}`
                              : 'Tarik file PDF scan atau gambar BOQ UT ke sini, atau tekan Ctrl+V gambar untuk ekstraksi otomatis.'
                          }
                        </span>
                      </div>
                    `
                    : lop.boqDocFileName
                      ? `
                        <div class="ut-drop-chip is-rekon">
                          ${iconSpan('filePdf')}
                          <div class="ut-drop-chip-copy">
                            <strong>${escapeHtml(lop.boqDocFileName)}</strong>
                            <span>BOQ UT tersimpan</span>
                          </div>
                          <div class="ut-drop-chip-actions">
                            <button type="button" class="btn-compact" data-akt-preview-doc="${escapeHtml(lop.lopUid)}">Preview</button>
                          </div>
                        </div>
                      `
                      : ''
                }
                ${
                  progress
                    ? `
                      <div class="akt-progress-wrap" role="status" aria-live="polite">
                        <label class="akt-progress-label" for="akt-prog-${lIdx}" data-akt-progress-msg="${escapeHtml(lop.lopUid)}">${escapeHtml(progress.message || 'Memproses...')}</label>
                        <progress id="akt-prog-${lIdx}" class="akt-ocr-progress" max="100" value="${Math.max(0, Math.min(100, progress.pct || 0))}" data-akt-progress="${escapeHtml(lop.lopUid)}"></progress>
                      </div>
                    `
                    : ''
                }
                ${
                  lop.ocrSummary
                    ? `<p class="form-hint">Ringkasan ekstraksi terakhir: ${lop.ocrSummary.valid} valid, ${lop.ocrSummary.warning} peringatan, ${lop.ocrSummary.error} error, ${lop.ocrSummary.newDesignators} designator baru.</p>`
                    : ''
                }
                ${errMsg ? `<div class="psn-parse-error" role="alert">${iconSpan('alertTriangle')}<span>${escapeHtml(errMsg)}</span></div>` : ''}
              </div>
            `;

        const rowsHtml = (computedLop?.items || [])
          .map((it, rIdx) => {
            const inputDisabled = !isEditable;
            const qtyStr = lop.lopMode === AKTUAL_LOP_MODES.ACTIVE ? formatQtyDisplay(it.aktualQty) : '0';
            const missingCls = isEditable && !it.hasInput ? 'is-missing' : '';
            return `
              <tr class="${it.isAdded ? 'is-added-row' : ''}">
                <th scope="row" class="tabular-nums">${rIdx + 1}</th>
                <td class="tabular-nums">
                  <div class="akt-des-cell">
                    <strong>${escapeHtml(it.designator)}</strong>
                    ${it.isAdded ? `<span class="badge badge-ok akt-mini-badge">Tambah Baru</span>` : ''}
                  </div>
                </td>
                <td>
                  <div class="akt-uraian-text">${escapeHtml(it.uraian)}</div>
                  <div class="ksg-sub-cell">${escapeHtml(it.satuan)} | ${it.useMaterial ? 'Mat + Jasa' : 'Jasa'}</div>
                </td>
                <td class="align-right tabular-nums" data-label="Harga">${escapeHtml(formatNumber(it.unitMat + it.unitJasa))}</td>
                <td class="align-right tabular-nums" data-label="Qty SP">${escapeHtml(formatQtyDot(it.spQty))}</td>
                <td class="align-right" data-label="Qty Aktual">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputmode="decimal"
                    class="form-input akt-qty-input tabular-nums ${missingCls}"
                    value="${escapeHtml(qtyStr)}"
                    placeholder="${isEditable ? 'Isi' : '0'}"
                    aria-label="Kuantitas aktual ${escapeHtml(it.designator)}"
                    data-akt-lop="${escapeHtml(lop.lopUid)}"
                    data-akt-item-idx="${rIdx}"
                    ${inputDisabled ? 'disabled' : ''}
                  />
                </td>
                <td class="align-right tabular-nums ${it.tambahQty > 0 ? 'akt-delta-plus' : ''}" data-label="Tambah">${it.tambahQty > 0 ? `+${escapeHtml(formatQtyDot(it.tambahQty))}` : '-'}</td>
                <td class="align-right tabular-nums ${it.kurangQty > 0 ? 'akt-delta-minus' : ''}" data-label="Kurang">${it.kurangQty > 0 ? `-${escapeHtml(formatQtyDot(it.kurangQty))}` : '-'}</td>
                <td class="align-right tabular-nums" data-label="Nilai Aktual">${escapeHtml(formatNumber(it.aktTotal))}</td>
                <td class="align-right" data-label="Aksi">
                  ${
                    isEditable && it.isAdded
                      ? `<button type="button" class="btn-compact btn-danger-ghost" data-akt-remove-item="${escapeHtml(lop.lopUid)}:${rIdx}" aria-label="Hapus designator ${escapeHtml(it.designator)}">${iconSpan('trash')}</button>`
                      : '<span class="ksg-sub-cell">-</span>'
                  }
                </td>
              </tr>
            `;
          })
          .join('');

        const addRowHtml = isEditable
          ? `
            <div class="akt-add-des-bar">
              <div class="form-field akt-add-des-field">
                <label class="form-label" for="${desInputId}">Tambah Designator Baru (di luar PO/SP)</label>
                <input
                  id="${desInputId}"
                  type="text"
                  class="form-input"
                  list="${datalistId}"
                  placeholder="Ketik kode designator KHS"
                  autocomplete="off"
                />
                <datalist id="${datalistId}">
                  ${searchKhsDesignators(sheet, '', (sheet?.items?.length || 1000))
                    .map((item) => `<option value="${escapeHtml(item.designator)}">${escapeHtml(item.uraian)}</option>`)
                    .join('')}
                </datalist>
              </div>
              <div class="form-field akt-add-qty-field">
                <label class="form-label" for="${qtyInputId}">Qty Aktual</label>
                <input id="${qtyInputId}" type="number" min="0.01" step="0.01" inputmode="decimal" class="form-input tabular-nums" placeholder="0" />
              </div>
              <label class="akt-add-mat-label" for="${matCheckId}">
                <input id="${matCheckId}" type="checkbox" class="checkbox-native" />
                <span>Pakai Material</span>
              </label>
              <button type="button" class="btn btn-secondary akt-add-des-btn" data-akt-add-btn="${escapeHtml(lop.lopUid)}" data-des-id="${desInputId}" data-qty-id="${qtyInputId}" data-mat-id="${matCheckId}">
                ${iconSpan('plus')}Tambah Item
              </button>
            </div>
          `
          : '';

        const tableWrapHtml =
          lop.lopMode === AKTUAL_LOP_MODES.DROP ||
          lop.lopMode === AKTUAL_LOP_MODES.PARSIAL ||
          lop.lopMode === AKTUAL_LOP_MODES.PRIOR_BATCH
            ? `
              <div class="akt-locked-note" role="note">
                ${iconSpan('alertTriangle')}
                <span>
                  ${
                    lop.lopMode === AKTUAL_LOP_MODES.DROP
                      ? 'LOP berstatus DROP tidak dapat diisi nilai aktualnya (dihitung Rp 0 dan masuk ke Pekerjaan Kurangan).'
                      : lop.lopMode === AKTUAL_LOP_MODES.PARSIAL
                        ? 'LOP berstatus PARSIAL dikunci pada batch ini dan akan dihitung pada ID UT & ABD lanjutan.'
                        : `LOP ini sudah diproses pada ${escapeHtml(lop.priorBatchLabel || 'batch sebelumnya')} sehingga dikunci di sini.`
                  }
                </span>
              </div>
            `
            : `
              <div class="table-region akt-boq-wrap" role="region" aria-label="Tabel BOQ Aktual ${escapeHtml(lop.displayName)}" tabindex="0">
                <table class="data-table akt-boq-table">
                  <thead>
                    <tr>
                      <th scope="col">No</th>
                      <th scope="col">Designator</th>
                      <th scope="col">Uraian &amp; Satuan</th>
                      <th scope="col" class="align-right">Harga Sat.</th>
                      <th scope="col" class="align-right">Qty SP</th>
                      <th scope="col" class="align-right">Qty Aktual</th>
                      <th scope="col" class="align-right">Tambah (+)</th>
                      <th scope="col" class="align-right">Kurang (-)</th>
                      <th scope="col" class="align-right">Nilai Aktual</th>
                      <th scope="col" class="align-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>
              ${addRowHtml}
            `;

        return `
          <article class="akt-lop-card ${lop.lopMode !== AKTUAL_LOP_MODES.ACTIVE ? 'is-locked' : ''}" data-akt-lop-card="${escapeHtml(lop.lopUid)}">
            <div class="akt-lop-head">
              <div>
                <div class="ut-lop-title-line">
                  <span class="ut-lop-no tabular-nums">${String(lIdx + 1).padStart(2, '0')}</span>
                  <h3 class="akt-lop-title">${escapeHtml(lop.displayName)}</h3>
                  ${modeBadgeHtml(lop)}
                </div>
                <p class="ut-lop-sub tabular-nums">${escapeHtml(lop.wbs)} | ${escapeHtml(lop.pid)} | STO ${escapeHtml(lop.sto)}</p>
              </div>
              <div class="akt-lop-totals tabular-nums">
                <span>SP: <strong>${escapeHtml(formatRupiah(computedLop?.sp.total || 0))}</strong></span>
                <span>Rekon: <strong>${escapeHtml(formatRupiah(computedLop?.rekon.total || 0))}</strong></span>
              </div>
            </div>
            ${docUploadHtml}
            ${tableWrapHtml}
          </article>
        `;
      })
      .join('');

    lopsHost.querySelectorAll('.akt-qty-input').forEach((input) => {
      input.addEventListener('input', () => {
        const uid = input.dataset.aktLop;
        const idx = Number(input.dataset.aktItemIdx);
        const lop = draft.lops.find((l) => l.lopUid === uid);
        if (!lop || !lop.items[idx]) return;
        const raw = String(input.value || '').trim();
        if (raw === '') {
          lop.items[idx].aktualQty = '';
          input.classList.add('is-missing');
        } else {
          const num = Number(raw);
          lop.items[idx].aktualQty = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : '';
          input.classList.toggle('is-missing', lop.items[idx].aktualQty === '');
        }
        const reconNow = renderSummaryOnly();
        const lopRes = reconNow.lopResults.find((lr) => lr.lopUid === uid);
        const rowRes = lopRes?.items[idx];
        const tr = input.closest('tr');
        if (tr && rowRes) {
          const tdAdd = tr.querySelector('[data-label="Tambah"]');
          const tdSub = tr.querySelector('[data-label="Kurang"]');
          const tdVal = tr.querySelector('[data-label="Nilai Aktual"]');
          if (tdAdd) {
            tdAdd.textContent = rowRes.tambahQty > 0 ? `+${formatQtyDot(rowRes.tambahQty)}` : '-';
            tdAdd.classList.toggle('akt-delta-plus', rowRes.tambahQty > 0);
          }
          if (tdSub) {
            tdSub.textContent = rowRes.kurangQty > 0 ? `-${formatQtyDot(rowRes.kurangQty)}` : '-';
            tdSub.classList.toggle('akt-delta-minus', rowRes.kurangQty > 0);
          }
          if (tdVal) tdVal.textContent = formatNumber(rowRes.aktTotal);
        }
        const card = input.closest('.akt-lop-card');
        const totEl = card?.querySelector('.akt-lop-totals');
        if (totEl && lopRes) {
          totEl.innerHTML = `
            <span>SP: <strong>${escapeHtml(formatRupiah(lopRes.sp.total))}</strong></span>
            <span>Rekon: <strong>${escapeHtml(formatRupiah(lopRes.rekon.total))}</strong></span>
          `;
        }
        showFormError('');
      });
    });

    lopsHost.querySelectorAll('[data-akt-fill-sp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lops.find((l) => l.lopUid === btn.dataset.aktFillSp);
        if (!lop) return;
        lop.items.forEach((it) => {
          if (!it.isAdded) it.aktualQty = it.spQty;
        });
        renderLops();
        showFormError('');
        callbacks.showToast?.(`Kuantitas aktual ${lop.displayName} disamakan dengan PO/SP.`);
      });
    });

    lopsHost.querySelectorAll('[data-akt-add-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lops.find((l) => l.lopUid === btn.dataset.aktAddBtn);
        if (!lop) return;
        const desInput = container.querySelector(`#${CSS.escape(btn.dataset.desId)}`);
        const qtyInput = container.querySelector(`#${CSS.escape(btn.dataset.qtyId)}`);
        const matCheck = container.querySelector(`#${CSS.escape(btn.dataset.matId)}`);
        const rawDes = String(desInput?.value || '').trim();
        const qtyVal = Number(qtyInput?.value);
        if (!rawDes) {
          callbacks.showToast?.('Isi kode designator terlebih dahulu.');
          desInput?.focus();
          return;
        }
        const khsMatch = khsIndex.get(rawDes.toUpperCase()) || null;
        if (!khsMatch) {
          callbacks.showToast?.(`Designator "${rawDes}" tidak ditemukan pada Master KHS ${sheet?.id || ''}.`);
          desInput?.focus();
          return;
        }
        if (lop.items.some((it) => String(it.designator || '').toUpperCase() === khsMatch.designator.toUpperCase())) {
          callbacks.showToast?.(`Designator "${khsMatch.designator}" sudah ada pada LOP ${lop.displayName}.`);
          desInput?.focus();
          return;
        }
        if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
          callbacks.showToast?.('Isi kuantitas aktual lebih dari 0 untuk designator baru.');
          qtyInput?.focus();
          return;
        }
        lop.items.push({
          designator: khsMatch.designator,
          spQty: 0,
          aktualQty: Math.round(qtyVal * 100) / 100,
          useMaterial: Boolean(matCheck?.checked),
          isAdded: true
        });
        renderLops();
        callbacks.showToast?.(`Designator baru "${khsMatch.designator}" ditambahkan sebagai Tambah.`);
      });
    });

    lopsHost.querySelectorAll('[data-akt-remove-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [uid, idxStr] = String(btn.dataset.aktRemoveItem).split(':');
        const lop = draft.lops.find((l) => l.lopUid === uid);
        if (!lop) return;
        const idx = Number(idxStr);
        if (lop.items[idx]?.isAdded) {
          lop.items.splice(idx, 1);
          renderLops();
        }
      });
    });

    lopsHost.querySelectorAll('[data-akt-pick-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = lopsHost.querySelector(`#${CSS.escape(btn.dataset.aktPickDoc)}`);
        inp?.click();
      });
    });

    lopsHost.querySelectorAll('[data-akt-doc-input]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        const lop = draft.lops.find((l) => l.lopUid === input.dataset.aktDocInput);
        await handleBoqFileUpload(lop, file);
        input.value = '';
      });
    });

    lopsHost.querySelectorAll('[data-akt-preview-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lops.find((l) => l.lopUid === btn.dataset.aktPreviewDoc);
        if (lop) openDocPreview(lop);
      });
    });

    lopsHost.querySelectorAll('[data-akt-review-ocr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lops.find((l) => l.lopUid === btn.dataset.aktReviewOcr);
        if (lop) openOcrReview(lop);
      });
    });

    lopsHost.querySelectorAll('[data-akt-dropzone]').forEach((zone) => {
      const uid = zone.dataset.aktDropzone;
      let dragDepth = 0;
      const setActive = () => {
        activeDropzoneUid = uid;
      };
      zone.addEventListener('focusin', setActive);
      zone.addEventListener('pointerenter', setActive);
      zone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth += 1;
        zone.classList.add('is-dragover');
        setActive();
      });
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add('is-dragover');
      });
      zone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) zone.classList.remove('is-dragover');
      });
      zone.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepth = 0;
        zone.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        const lop = draft.lops.find((l) => l.lopUid === uid);
        await handleBoqFileUpload(lop, file);
      });
    });
  };

  renderLops();

  if (!isReadOnly) {
    const onPaste = async (e) => {
      const items = [...(e.clipboardData?.items || [])];
      const imgItem = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      const targetLop =
        draft.lops.find((l) => l.lopUid === activeDropzoneUid && l.lopMode === AKTUAL_LOP_MODES.ACTIVE) ||
        draft.lops.find((l) => l.lopMode === AKTUAL_LOP_MODES.ACTIVE);
      if (!targetLop) return;
      e.preventDefault();
      await handleBoqFileUpload(targetLop, file);
    };
    document.addEventListener('paste', onPaste);
    formCleanup = () => document.removeEventListener('paste', onPaste);
  }

  container.querySelector('#akt-tanggal-rekon')?.addEventListener('input', (e) => {
    draft.tanggalRekon = e.target.value;
    if (dateError && /^\d{4}-\d{2}-\d{2}$/.test(draft.tanggalRekon)) {
      dateError = '';
      e.target.classList.remove('is-invalid');
      const errSpan = container.querySelector('#akt-tanggal-err');
      if (errSpan) errSpan.textContent = '';
      showFormError('');
    }
  });

  container.querySelector('#akt-so-select')?.addEventListener('change', (e) => {
    const found = defaultSig.soOptions.find((o) => buildSignatoryOptionKey(o) === e.target.value);
    if (found) {
      draft.signatories.so = { nama: found.nama, jabatan: found.jabatan, nik: found.nik || '' };
    }
  });

  container.querySelectorAll('[data-akt-orient]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [docType, orient] = String(btn.dataset.aktOrient).split(':');
      if (docType === 'boq-aktual') boqAktualOrient = orient;
      else if (docType === 'boq-tk') boqTkOrient = orient;
      callbacks.onAktualOrientationChanged?.(docType, orient);
      container.querySelectorAll(`[data-akt-orient^="${docType}:"]`).forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
    });
  });

  container.querySelectorAll('[data-akt-open-gen]').forEach((btn) => {
    btn.addEventListener('click', () => openGenerateModal(btn.dataset.aktOpenGen));
  });

  container.querySelector('#akt-view-gen-btn')?.addEventListener('click', () => {
    openGenerateModal('ba-rekon');
  });

  const persistPendingDocs = async () => {
    for (const [uid, meta] of pendingDocs.entries()) {
      await saveAktualBoqDoc(utId, penId, uid, meta.buffer, {
        fileName: meta.fileName,
        kind: meta.kind,
        mimeType: meta.mimeType
      });
    }
    pendingDocs.clear();
  };

  const buildPayload = (status) => {
    const recon = computeAktualReconciliation({
      penetapan,
      pesanan,
      utAbd,
      aktualLops: draft.lops,
      khsData: state.khsData
    });
    const now = new Date().toISOString();
    return {
      id: akId,
      utId,
      penetapanId: penId,
      pesananId: spId,
      kesanggupanId: formatOspFoId('kesanggupan', penId),
      batchIndex: Math.max(1, Math.floor(Number(utAbd.batchIndex) || 1)),
      jenisTagihan,
      tanggalRekon: draft.tanggalRekon,
      deliveryDateIso: utAbd.deliveryDateIso || pesanan?.deliveryDate || '',
      baAbdDateIso: utAbd.baAbdDateIso || '',
      signatories: { so: { ...draft.signatories.so } },
      lops: draft.lops.map((l) => ({ ...l, items: l.items.map((it) => ({ ...it })) })),
      nilaiSp: recon.totalSp.total,
      nilaiRekon: recon.totalRekon.total,
      nilaiTambah: recon.totalTambah.total,
      nilaiKurang: recon.totalKurang.total,
      ppn: recon.ppn,
      grandTotal: recon.grandTotal,
      status,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      cancelledAt: status === 'Cancel' ? now : existing?.cancelledAt || null,
      penetapanSnapshot: { ...penetapan },
      kesanggupanSnapshot: kesanggupan ? { ...kesanggupan } : null,
      pesananSnapshot: pesanan ? { ...pesanan } : null,
      utAbdSnapshot: { ...utAbd }
    };
  };

  container.querySelector('#akt-back-btn')?.addEventListener('click', () => {
    callbacks.onBackToAktualList?.();
  });

  container.querySelector('#akt-cancel-doc-btn')?.addEventListener('click', () => {
    if (!existing) return;
    openConfirmDeleteModal({
      title: `Cancel Aktual ${akId}?`,
      message: `Dokumen Aktual ${akId} (${jenisTagihan}) untuk UT ${utId} akan dibatalkan dan disimpan sebagai history Cancel.`,
      confirmLabel: 'Ya, Cancel Aktual',
      warningNote: 'Data yang dibatalkan tetap tersimpan sebagai arsip riwayat (read-only).',
      onConfirm: () => callbacks.onCancelAktual?.(utId)
    });
  });

  container.querySelector('#akt-draft-btn')?.addEventListener('click', async () => {
    if (isReadOnly) return;
    showFormError('');
    await persistPendingDocs();
    callbacks.onSaveAktual?.(buildPayload('Draft Aktual'));
  });

  container.querySelector('#akt-submit-btn')?.addEventListener('click', async () => {
    if (isReadOnly) return;
    showFormError('');
    dateError = '';
    const dateInput = container.querySelector('#akt-tanggal-rekon');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(draft.tanggalRekon || '').trim())) {
      dateError = 'Tanggal rekonsiliasi wajib diisi.';
      dateInput?.classList.add('is-invalid');
      const errSpan = container.querySelector('#akt-tanggal-err');
      if (errSpan) errSpan.textContent = dateError;
      showFormError('Lengkapi Tanggal Rekonsiliasi dan seluruh kuantitas Aktual LOP aktif sebelum Submit.');
      dateInput?.focus();
      return;
    }

    const recon = computeAktualReconciliation({
      penetapan,
      pesanan,
      utAbd,
      aktualLops: draft.lops,
      khsData: state.khsData
    });
    const firstMissingLop = recon.billedLops.find(
      (l) => l.lopMode === AKTUAL_LOP_MODES.ACTIVE && l.missingCount > 0
    );
    if (firstMissingLop) {
      showFormError(`Masih ada kuantitas Aktual yang belum diisi pada LOP "${firstMissingLop.displayName}". Isi manual, klik "Sama dengan SP", atau unggah BOQ UT.`);
      const firstEmpty = lopsHost.querySelector(
        `[data-akt-lop="${CSS.escape(firstMissingLop.lopUid)}"].is-missing`
      );
      firstEmpty?.focus();
      return;
    }

    await persistPendingDocs();
    callbacks.onSaveAktual?.(buildPayload('Done'));
  });
}
