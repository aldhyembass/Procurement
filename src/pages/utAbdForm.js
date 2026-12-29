import { iconSpan } from '../components/icons.js';
import {
  openConfirmDeleteModal,
  openUploadedImagePreviewModal,
  openUploadedPdfBlobModal,
  openUtAbdGenerateModal
} from '../components/modal.js';
import { renderEmptyState } from '../components/states.js';
import { escapeHtml } from '../utils/format.js';
import { formatFileSize } from '../utils/mitraStore.js';
import { formatTanggalIndonesia } from '../utils/nakerStore.js';
import { formatOspFoId, normalizePenetapanId, normalizeUtAbdId } from '../utils/ospFoIds.js';
import { formatDateSlash } from '../utils/penetapanStore.js';
import {
  addDaysIsoAllowZero,
  buildBatchLopContext,
  computeUtAbdGrouping,
  formatJenisTagihan,
  getUtDropFileEntry,
  getUtRekonFileEntry,
  LOP_UT_STATUS,
  resolveDefaultUtSignatories,
  resolveDeliveryDateIso,
  saveUtDropFile,
  saveUtRekonFile,
  validateUtDropFile,
  validateUtRekonImageFile
} from '../utils/utAbdStore.js';

let opsiMenuEl = null;
let opsiMenuCleanup = null;
let activeOpsiTrigger = null;
let activePreviewUrl = null;
let formListenerCleanup = null;
let renderGen = 0;

function revokePreviewUrl() {
  if (activePreviewUrl) {
    URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = null;
  }
}

export function destroyUtAbdOpsiMenu() {
  if (typeof opsiMenuCleanup === 'function') {
    opsiMenuCleanup();
    opsiMenuCleanup = null;
  }
  if (activeOpsiTrigger) {
    activeOpsiTrigger.setAttribute('aria-expanded', 'false');
    activeOpsiTrigger = null;
  }
  if (opsiMenuEl) {
    opsiMenuEl.hidden = true;
    opsiMenuEl.innerHTML = '';
  }
}

export function destroyUtAbdFormResources() {
  renderGen += 1;
  if (typeof formListenerCleanup === 'function') {
    formListenerCleanup();
    formListenerCleanup = null;
  }
  destroyUtAbdOpsiMenu();
  revokePreviewUrl();
}

function getOpsiMenuEl() {
  if (opsiMenuEl && document.body.contains(opsiMenuEl)) return opsiMenuEl;
  opsiMenuEl = document.createElement('div');
  opsiMenuEl.id = 'ut-lop-opsi-menu';
  opsiMenuEl.className = 'ut-opsi-menu';
  opsiMenuEl.setAttribute('role', 'menu');
  opsiMenuEl.hidden = true;
  document.body.appendChild(opsiMenuEl);
  return opsiMenuEl;
}

function openLopOpsiMenu(trigger, currentStatus, onSelectStatus) {
  if (activeOpsiTrigger === trigger && opsiMenuEl && !opsiMenuEl.hidden) {
    destroyUtAbdOpsiMenu();
    return;
  }
  destroyUtAbdOpsiMenu();
  const menu = getOpsiMenuEl();
  const options = [
    {
      value: LOP_UT_STATUS.DROP,
      label: 'DROP',
      desc: 'Wajib lampirkan BA DROP (PDF / Gambar)'
    },
    {
      value: LOP_UT_STATUS.PARSIAL,
      label: 'PARSIAL',
      desc: 'Skip sementara, dicatat hingga tahap selanjutnya'
    }
  ];

  menu.setAttribute('aria-label', 'Opsi status LOP');
  menu.innerHTML = options
    .map((opt) => {
      const checked = currentStatus === opt.value;
      return `
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked="${String(checked)}"
          class="ut-opsi-item ${checked ? 'is-checked' : ''}"
          data-ut-opsi-val="${escapeHtml(opt.value)}"
        >
          <span class="ut-opsi-check" aria-hidden="true">${checked ? iconSpan('check') : ''}</span>
          <span class="ut-opsi-copy">
            <strong>${escapeHtml(opt.label)}</strong>
            <span>${escapeHtml(opt.desc)}</span>
          </span>
        </button>
      `;
    })
    .join('');

  menu.hidden = false;
  menu.style.top = '0px';
  menu.style.left = '0px';

  const triggerRect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let left = triggerRect.right - menuRect.width;
  if (left < 10) left = 10;
  if (left + menuRect.width > window.innerWidth - 10) {
    left = Math.max(10, window.innerWidth - menuRect.width - 10);
  }
  const spaceBelow = window.innerHeight - triggerRect.bottom - 10;
  let top = triggerRect.bottom + 6;
  if (spaceBelow < menuRect.height && triggerRect.top > menuRect.height + 12) {
    top = triggerRect.top - menuRect.height - 6;
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  activeOpsiTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');

  const menuItems = [...menu.querySelectorAll('[role="menuitemcheckbox"]')];
  menuItems.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.utOpsiVal;
      const nextStatus = currentStatus === val ? LOP_UT_STATUS.UT : val;
      const prev = activeOpsiTrigger;
      destroyUtAbdOpsiMenu();
      onSelectStatus(nextStatus);
      prev?.focus({ preventScroll: true });
    });
  });

  const onOutsidePointer = (e) => {
    if (!menu.contains(e.target) && e.target !== trigger && !trigger.contains(e.target)) {
      destroyUtAbdOpsiMenu();
    }
  };
  const onDismiss = () => destroyUtAbdOpsiMenu();
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const prev = activeOpsiTrigger;
      destroyUtAbdOpsiMenu();
      prev?.focus();
      return;
    }
    const idx = menuItems.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      menuItems[(idx + 1) % menuItems.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      menuItems[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      menuItems[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      menuItems[menuItems.length - 1]?.focus();
    }
  };

  document.addEventListener('pointerdown', onOutsidePointer);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onDismiss);
  const scrollArmTimer = window.setTimeout(() => {
    window.addEventListener('scroll', onDismiss, true);
  }, 150);
  opsiMenuCleanup = () => {
    window.clearTimeout(scrollArmTimer);
    document.removeEventListener('pointerdown', onOutsidePointer);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('scroll', onDismiss, true);
    window.removeEventListener('resize', onDismiss);
  };

  menuItems[0]?.focus({ preventScroll: true });
}

function lopStatusBadgeHtml(status) {
  if (status === LOP_UT_STATUS.DROP) return `<span class="badge badge-alert">DROP</span>`;
  if (status === LOP_UT_STATUS.PARSIAL) return `<span class="badge badge-warn">PARSIAL</span>`;
  return `<span class="badge badge-ok">Uji Terima</span>`;
}

function delayReadoutHtml(lop, deliveryDateIso) {
  if (lop.status === LOP_UT_STATUS.DROP) {
    return `<span class="ut-date-val is-muted">Di-drop (tidak UT)</span>`;
  }
  if (lop.status === LOP_UT_STATUS.PARSIAL) {
    return `<span class="ut-date-val is-warn">Parsial (menyusul)</span>`;
  }
  const utDateIso = addDaysIsoAllowZero(deliveryDateIso, lop.delayDays);
  if (!utDateIso) {
    return `<span class="ut-date-val is-muted">Tanggal belum tersedia</span>`;
  }
  const tag = lop.delayDays === 0 ? 'Tepat waktu' : `+${lop.delayDays} hari`;
  return `
    <span class="ut-date-val tabular-nums">${escapeHtml(formatDateSlash(utDateIso))}</span>
    <span class="ut-date-tag">${escapeHtml(tag)}</span>
  `;
}

function buildSignatoryOptionKey(sig) {
  return `${String(sig?.nama || '').trim().toUpperCase()}::${String(sig?.jabatan || '').trim().toUpperCase()}`;
}

export function renderUtAbdFormPage(container, state, callbacks) {
  destroyUtAbdFormResources();
  const thisGen = renderGen;

  const editor = state.utAbdEditor || { mode: 'create', utId: null, penetapanId: null, batchIndex: 1, parentUtId: '' };
  const requestedUtId = editor.utId ? normalizeUtAbdId(editor.utId) : '';
  const allUtList = Array.isArray(state.utAbdList) ? state.utAbdList : [];
  const existingByUtId = requestedUtId
    ? allUtList.find((u) => normalizeUtAbdId(u.id) === requestedUtId) || null
    : null;
  const targetId =
    existingByUtId?.penetapanId
      ? normalizePenetapanId(existingByUtId.penetapanId)
      : editor.penetapanId !== null && editor.penetapanId !== undefined
        ? normalizePenetapanId(editor.penetapanId)
        : null;

  const targetBatchIndex = existingByUtId
    ? Math.max(1, Math.floor(Number(existingByUtId.batchIndex) || 1))
    : Math.max(1, Math.floor(Number(editor.batchIndex) || 1));

  const existing =
    existingByUtId ||
    (targetId && editor.mode !== 'create'
      ? allUtList.find(
          (u) =>
            normalizePenetapanId(u.penetapanId) === targetId &&
            Math.max(1, Math.floor(Number(u.batchIndex) || 1)) === targetBatchIndex
        ) || null
      : null);
  const livePsn = targetId
    ? (state.pesananList || []).find((p) => normalizePenetapanId(p.penetapanId) === targetId) || null
    : null;
  const liveKsg = targetId
    ? (state.kesanggupanList || []).find((k) => normalizePenetapanId(k.penetapanId) === targetId) || null
    : null;
  const livePen = targetId
    ? (state.penetapanList || []).find((p) => normalizePenetapanId(p.id) === targetId) || null
    : null;

  const pesanan = livePsn || existing?.pesananSnapshot || null;
  const kesanggupan = liveKsg || existing?.kesanggupanSnapshot || pesanan?.kesanggupanSnapshot || null;
  const penetapan =
    livePen || existing?.penetapanSnapshot || pesanan?.penetapanSnapshot || kesanggupan?.penetapanSnapshot || null;

  if (!penetapan) {
    container.innerHTML = `
      <section class="card">
        ${renderEmptyState({
          title: 'Data pesanan tidak ditemukan',
          reason: 'Pilih salah satu Surat Pesanan berstatus Done dari daftar UT & ABD untuk membuat atau membuka BAUT & BA ABD.',
          actionLabel: 'Kembali ke List UT & ABD',
          actionId: 'ut-missing-back-btn'
        })}
      </section>
    `;
    container.querySelector('#ut-missing-back-btn')?.addEventListener('click', () => {
      callbacks.onBackToUtAbdList?.();
    });
    return;
  }

  const penId = normalizePenetapanId(penetapan.id);
  const allUtForPen = allUtList.filter((u) => normalizePenetapanId(u.penetapanId) === penId);
  const hasActiveSibling = allUtForPen.some(
    (u) =>
      u.status !== 'Cancel' &&
      (!existing || normalizeUtAbdId(u.id) !== normalizeUtAbdId(existing.id))
  );
  const batchCtx = buildBatchLopContext(penetapan, allUtForPen, {
    batchIndex: targetBatchIndex,
    existing
  });

  const utId = existing?.id
    ? normalizeUtAbdId(existing.id)
    : requestedUtId || formatOspFoId('ujiTerima', penId);
  const parentUtId = existing?.parentUtId
    ? normalizeUtAbdId(existing.parentUtId)
    : editor.parentUtId
      ? normalizeUtAbdId(editor.parentUtId)
      : '';
  const spId = formatOspFoId('pesanan', penId);
  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;

  const deliveryDateIso = existing?.deliveryDateIso || resolveDeliveryDateIso(pesanan, penetapan);
  const mitraObj =
    (state.mitraData?.items || []).find(
      (m) => String(m.nama || '').trim().toUpperCase() === String(penetapan.mitra || '').trim().toUpperCase()
    ) || null;

  const defaultSig = resolveDefaultUtSignatories({
    nakerData: state.nakerData,
    docDateIso: existing?.baAbdDateIso || deliveryDateIso || penetapan.tanggalMulai,
    branch: penetapan.branch
  });

  const draft = {
    lopItems: batchCtx.editableLops,
    bautNumbersByDate: { ...(existing?.bautNumbersByDate || {}) },
    nomorBaAbd: String(existing?.nomorBaAbd || ''),
    signatories: {
      waspang: existing?.signatories?.waspang?.nama
        ? { ...existing.signatories.waspang }
        : { ...defaultSig.waspang },
      so: existing?.signatories?.so?.nama
        ? { ...existing.signatories.so }
        : { ...defaultSig.so }
    }
  };

  const getCurrentJenisTagihan = () => {
    const hasParsialNow = draft.lopItems.some((l) => l.status === LOP_UT_STATUS.PARSIAL);
    return formatJenisTagihan(targetBatchIndex, hasParsialNow || hasActiveSibling);
  };

  // Pending uploaded BA DROP and BA REKON buffers live here until Draft/Submit writes them to IndexedDB.
  const pendingDropFiles = new Map();
  const dropFileErrors = new Map();
  const pendingRekonFiles = new Map();
  const rekonFileErrors = new Map();
  const groupErrors = new Map();
  let baAbdError = '';
  let activeDropzone = null;

  const getEffectiveDropMeta = (lop) => {
    const pending = pendingDropFiles.get(lop.lopUid);
    if (pending) {
      return {
        hasFile: true,
        fileName: pending.fileName,
        kind: pending.kind,
        mimeType: pending.mimeType,
        size: pending.size,
        pending: true
      };
    }
    if (lop.dropFileName) {
      return {
        hasFile: true,
        fileName: lop.dropFileName,
        kind: lop.dropFileKind || (String(lop.dropFileName).toLowerCase().endsWith('.pdf') ? 'pdf' : 'image'),
        mimeType: lop.dropFileMime || '',
        size: Number(lop.dropFileSize) || 0,
        pending: false
      };
    }
    return { hasFile: false, fileName: '', kind: '', mimeType: '', size: 0, pending: false };
  };

  const getEffectiveRekonMeta = (lop) => {
    const pending = pendingRekonFiles.get(lop.lopUid);
    if (pending) {
      return {
        hasFile: true,
        fileName: pending.fileName,
        mimeType: pending.mimeType,
        size: pending.size,
        pending: true
      };
    }
    if (lop.rekonFileName) {
      return {
        hasFile: true,
        fileName: lop.rekonFileName,
        mimeType: lop.rekonFileMime || 'image/png',
        size: Number(lop.rekonFileSize) || 0,
        pending: false
      };
    }
    return { hasFile: false, fileName: '', mimeType: '', size: 0, pending: false };
  };

  const buildSnapshotForPdf = () => {
    const grouping = computeUtAbdGrouping(draft.lopItems, deliveryDateIso, draft.bautNumbersByDate);
    return {
      id: utId,
      penetapanId: penId,
      pesananId: spId,
      kesanggupanId: formatOspFoId('kesanggupan', penId),
      batchIndex: targetBatchIndex,
      parentUtId,
      jenisTagihan: getCurrentJenisTagihan(),
      deliveryDateIso,
      baAbdDateIso: grouping.baAbdDateIso,
      nomorBaAbd: draft.nomorBaAbd.trim(),
      bautNumbersByDate: { ...draft.bautNumbersByDate },
      signatories: {
        waspang: { ...draft.signatories.waspang },
        so: { ...draft.signatories.so }
      },
      lopItems: draft.lopItems.map((l) => ({ ...l }))
    };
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

  const priorProcessedHtml = batchCtx.priorProcessedLops.length
    ? `
      <details class="ut-prior-batch-details">
        <summary class="ut-abd-loc-summary">
          LOP yang sudah diproses pada batch sebelumnya (${batchCtx.priorProcessedLops.length} lokasi)
        </summary>
        <div class="ut-abd-loc-list">
          ${batchCtx.priorProcessedLops
            .map(
              (lop, idx) => `
                <div class="ut-abd-loc-row">
                  <span class="tabular-nums ut-abd-loc-no">${String(idx + 1).padStart(2, '0')}</span>
                  <div class="ut-abd-loc-copy">
                    <strong>${escapeHtml(lop.displayName)}</strong>
                    <span class="tabular-nums">${escapeHtml(lop.wbs)} | ${escapeHtml(lop.resolvedUtId || '')} (PARSIAL ${lop.resolvedInBatch})</span>
                  </div>
                  ${lopStatusBadgeHtml(lop.resolvedStatus)}
                </div>
              `
            )
            .join('')}
        </div>
      </details>
    `
    : '';

  const initJenis = getCurrentJenisTagihan();
  const initJenisCls = initJenis.startsWith('PARSIAL') ? 'badge-warn' : 'badge-neutral';

  container.innerHTML = `
    <div class="pen-form-stack">
      ${
        isCancelHistory
          ? `
            <div class="pen-cancel-banner" role="status">
              ${iconSpan('alertTriangle')}
              <div>
                <strong>UT &amp; ABD berstatus Cancel (riwayat).</strong>
                <div>Dokumen ${escapeHtml(utId)} untuk Pesanan ${escapeHtml(spId)} telah dibatalkan${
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
                  <div>Anda sedang melihat detail UT &amp; ABD ${escapeHtml(utId)}. Perubahan data dikunci, namun tombol Generate BAUT dan BA ABD tetap aktif.</div>
                </div>
              </div>
            `
            : ''
      }

      <section class="card pen-section-card" aria-labelledby="ut-ref-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="ut-ref-heading">Referensi Pesanan &amp; Penandatangan</h2>
            <p class="form-hint">Data dasar dari Surat Pesanan ${escapeHtml(spId)} (Done)${parentUtId ? ` | lanjutan dari ${escapeHtml(parentUtId)}` : ''}. Tanggal Uji Terima dihitung dari Delivery Date PO.</p>
          </div>
          <div class="ut-ref-badges">
            <span id="ut-jenis-tagihan-badge" class="badge ${initJenisCls}">${escapeHtml(initJenis)}</span>
            <span class="badge badge-done">${escapeHtml(pesanan?.status || 'Done')}</span>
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
            <span class="ksg-info-label">Branch / Lokasi</span>
            <span class="ksg-info-value">${escapeHtml(penetapan.branch || '-')} (${draft.lopItems.length} LOP batch ini)</span>
          </div>
          <div class="ksg-info-item">
            <span class="ksg-info-label">No. Surat Pesanan (PO)</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(pesanan?.nomorPesanan || pesanan?.poId || '-')}</span>
            <span class="ksg-info-sub">${escapeHtml(formatTanggalIndonesia(pesanan?.tanggalPesanan))}</span>
          </div>
          <div class="ksg-info-item ut-delivery-highlight">
            <span class="ksg-info-label">Delivery Date PO (Acuan UT)</span>
            <span class="ksg-info-value tabular-nums">${escapeHtml(formatDateSlash(deliveryDateIso) || '-')}</span>
            <span class="ksg-info-sub">${escapeHtml(formatTanggalIndonesia(deliveryDateIso))}</span>
          </div>
        </div>

        <div class="ut-sig-select-grid">
          <div class="form-field">
            <label class="form-label" for="ut-waspang-select">Waspang TA (Tim Uji Terima)</label>
            <select id="ut-waspang-select" class="form-select" ${isReadOnly ? 'disabled' : ''}>
              ${buildSelectOptionsHtml(defaultSig.waspangOptions, draft.signatories.waspang)}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="ut-so-select">Mengetahui TA (SO / Mgr)</label>
            <select id="ut-so-select" class="form-select" ${isReadOnly ? 'disabled' : ''}>
              ${buildSelectOptionsHtml(defaultSig.soOptions, draft.signatories.so)}
            </select>
          </div>
        </div>
      </section>

      <section class="card pen-section-card" aria-labelledby="ut-lop-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="ut-lop-heading">Daftar LOP, Keterlambatan &amp; Status Opsi</h2>
            <p class="form-hint">Isi jumlah hari keterlambatan per LOP, unggah Capture BA REKON (klik, drag &amp; drop, atau Ctrl+V), atau pilih Opsi DROP / PARSIAL.</p>
          </div>
          <span class="badge badge-neutral tabular-nums">Delivery: ${escapeHtml(formatDateSlash(deliveryDateIso) || '-')}</span>
        </div>
        ${priorProcessedHtml}
        <div id="ut-lop-list-host"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="ut-groups-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="ut-groups-heading">Pengelompokan Uji Terima &amp; Nomor BAUT</h2>
            <p class="form-hint">LOP dengan tanggal akhir Uji Terima yang sama digabung dalam satu kelompok BAUT. LOP DROP dan PARSIAL tidak memiliki kelompok.</p>
          </div>
          <div id="ut-groups-badge-host"></div>
        </div>
        <div id="ut-groups-host"></div>
      </section>

      <section class="card pen-section-card" aria-labelledby="ut-abd-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="ut-abd-heading">Berita Acara As-Built Drawing (BA ABD)</h2>
            <p class="form-hint">Hanya satu BA ABD untuk keseluruhan kelompok. Tanggal otomatis mengambil tanggal akhir Uji Terima terjauh dari Delivery Date.</p>
          </div>
        </div>
        <div id="ut-abd-host"></div>
      </section>

      <p id="ut-form-error" class="confirm-warning-note" role="alert" hidden></p>

      <div class="pen-footer-actions">
        ${
          isEditMode
            ? `<button type="button" class="btn btn-danger" id="ut-cancel-doc-btn">${iconSpan('trash')}Cancel UT &amp; ABD</button>`
            : '<span></span>'
        }
        <div class="pen-footer-right">
          <button type="button" class="btn btn-soft-danger" id="ut-back-btn">Back</button>
          ${
            isViewMode && existing?.status === 'Done'
              ? `<button type="button" class="btn btn-primary" id="ut-view-generate-btn">${iconSpan('filePdf')}Generate Semua BAUT &amp; BA ABD</button>`
              : isReadOnly
                ? ''
                : `
                  <button type="button" class="btn btn-primary" id="ut-submit-btn">Submit</button>
                  <button type="button" class="btn btn-draft" id="ut-draft-btn">Draft</button>
                `
          }
        </div>
      </div>
    </div>
  `;

  const lopHost = container.querySelector('#ut-lop-list-host');
  const groupsBadgeHost = container.querySelector('#ut-groups-badge-host');
  const groupsHost = container.querySelector('#ut-groups-host');
  const abdHost = container.querySelector('#ut-abd-host');
  const formErrorEl = container.querySelector('#ut-form-error');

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

  const maybeClearFormError = () => {
    if (
      dropFileErrors.size === 0 &&
      rekonFileErrors.size === 0 &&
      groupErrors.size === 0 &&
      !baAbdError
    ) {
      showFormError('');
    }
  };

  const openDropFilePreview = async (lop) => {
    const pending = pendingDropFiles.get(lop.lopUid);
    let buffer = pending?.buffer || null;
    let fileName = pending?.fileName || lop.dropFileName || 'BA_DROP';
    let mimeType = pending?.mimeType || lop.dropFileMime || '';
    let kind = pending?.kind || lop.dropFileKind || '';

    if (!buffer) {
      const stored = await getUtDropFileEntry(penId, lop.lopUid);
      if (thisGen !== renderGen) return;
      if (stored?.buffer) {
        buffer = stored.buffer;
        fileName = stored.fileName || fileName;
        mimeType = stored.mimeType || mimeType;
        kind = stored.kind || kind;
      }
    }

    if (!buffer) {
      callbacks.showToast?.('File bukti BA DROP belum tersedia untuk pratinjau.');
      return;
    }

    revokePreviewUrl();
    const resolvedMime = mimeType || (kind === 'image' || !fileName.toLowerCase().endsWith('.pdf') ? 'image/png' : 'application/pdf');
    const resolvedKind = kind === 'image' || resolvedMime.startsWith('image/') ? 'image' : 'pdf';
    const blob = new Blob([buffer], { type: resolvedMime });
    activePreviewUrl = URL.createObjectURL(blob);

    if (resolvedKind === 'image') {
      openUploadedImagePreviewModal({
        title: `Bukti BA DROP: ${lop.displayName}`,
        subtitle: fileName,
        url: activePreviewUrl,
        fileName,
        onClose: revokePreviewUrl
      });
    } else {
      openUploadedPdfBlobModal({
        title: `Bukti BA DROP: ${lop.displayName}`,
        subtitle: fileName,
        url: activePreviewUrl,
        fileName,
        onClose: revokePreviewUrl
      });
    }
  };

  const openRekonFilePreview = async (lop) => {
    const pending = pendingRekonFiles.get(lop.lopUid);
    let buffer = pending?.buffer || null;
    let fileName = pending?.fileName || lop.rekonFileName || 'BA_REKON.png';
    let mimeType = pending?.mimeType || lop.rekonFileMime || 'image/png';

    if (!buffer) {
      const stored = await getUtRekonFileEntry(penId, lop.lopUid);
      if (thisGen !== renderGen) return;
      if (stored?.buffer) {
        buffer = stored.buffer;
        fileName = stored.fileName || fileName;
        mimeType = stored.mimeType || mimeType;
      }
    }

    if (!buffer) {
      callbacks.showToast?.('File capture BA REKON belum tersedia untuk pratinjau.');
      return;
    }

    revokePreviewUrl();
    const blob = new Blob([buffer], { type: mimeType || 'image/png' });
    activePreviewUrl = URL.createObjectURL(blob);
    openUploadedImagePreviewModal({
      title: `Capture BA REKON: ${lop.displayName}`,
      subtitle: fileName,
      url: activePreviewUrl,
      fileName,
      onClose: revokePreviewUrl
    });
  };

  const openInlineGenerateModal = (docKey) => {
    openUtAbdGenerateModal({
      utAbd: buildSnapshotForPdf(),
      pesanan,
      kesanggupan,
      penetapan,
      mitra: mitraObj,
      nakerData: state.nakerData,
      initialDocKey: docKey,
      onToast: callbacks.showToast
    });
  };

  const renderGroupsAndAbd = () => {
    const grouping = computeUtAbdGrouping(draft.lopItems, deliveryDateIso, draft.bautNumbersByDate);

    if (groupsBadgeHost) {
      groupsBadgeHost.innerHTML = `<span class="badge badge-neutral tabular-nums">${grouping.groups.length} Kelompok BAUT</span>`;
    }

    if (!grouping.groups.length) {
      groupsHost.innerHTML = `
        <div class="ut-empty-group-box">
          <p><strong>Belum ada kelompok Uji Terima.</strong></p>
          <p class="form-hint">Seluruh LOP saat ini berstatus DROP atau PARSIAL. Ubah minimal satu LOP menjadi Uji Terima untuk membentuk kelompok BAUT.</p>
        </div>
      `;
    } else {
      const excludedParts = [];
      if (grouping.parsialLops.length) excludedParts.push(`${grouping.parsialLops.length} Parsial`);
      if (grouping.dropLops.length) excludedParts.push(`${grouping.dropLops.length} Drop`);

      groupsHost.innerHTML = `
        <div class="ut-group-list">
          ${grouping.groups
            .map((grp, idx) => {
              const errMsg = groupErrors.get(grp.key) || '';
              const inputId = `ut-baut-no-${idx}`;
              const errId = `ut-baut-err-${idx}`;
              const delayLabel = grp.delayDays === 0 ? 'Tepat waktu' : `+${grp.delayDays} hari`;
              return `
                <article class="ut-group-item" data-ut-group-key="${escapeHtml(grp.key)}">
                  <div class="ut-group-header">
                    <div class="ut-group-title-wrap">
                      <h3 class="ut-group-title">Kelompok UT #${grp.groupIndex}</h3>
                      <span class="badge badge-done tabular-nums">${escapeHtml(formatDateSlash(grp.utDateIso) || '-')}</span>
                      <span class="ut-date-tag">${escapeHtml(delayLabel)}</span>
                    </div>
                    <span class="badge badge-neutral tabular-nums">${grp.lops.length} LOP</span>
                  </div>
                  <div class="ut-group-lops">
                    ${grp.lops
                      .map(
                        (lop) => `
                          <span class="ut-group-lop-chip">
                            <span class="tabular-nums">${escapeHtml(lop.wbs)}</span>
                            <span>${escapeHtml(lop.displayName)}</span>
                          </span>
                        `
                      )
                      .join('')}
                  </div>
                  <div class="ut-group-input-row">
                    <div class="form-field ut-baut-field">
                      <label class="form-label" for="${inputId}">Nomor BAUT Kelompok #${grp.groupIndex} <span class="form-required" aria-hidden="true">*</span></label>
                      <input
                        id="${inputId}"
                        type="text"
                        class="form-input tabular-nums ${errMsg ? 'is-invalid' : ''}"
                        value="${escapeHtml(grp.nomorBaut)}"
                        placeholder="Contoh: 8453/LG/TA.0207/10-2026"
                        data-ut-baut-key="${escapeHtml(grp.utDateIso || grp.key)}"
                        data-ut-baut-err-key="${escapeHtml(grp.key)}"
                        aria-invalid="${errMsg ? 'true' : 'false'}"
                        ${errMsg ? `aria-describedby="${errId}"` : ''}
                        ${isReadOnly ? 'disabled' : ''}
                      />
                      <span id="${errId}" class="field-error-msg">${escapeHtml(errMsg)}</span>
                    </div>
                    <button
                      type="button"
                      class="btn btn-secondary ut-inline-gen-btn"
                      data-ut-inline-gen="baut-${idx}"
                    >
                      ${iconSpan('filePdf')}Generate BAUT
                    </button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
        ${
          excludedParts.length
            ? `<p class="form-hint ut-excluded-note">Tidak masuk kelompok BAUT: ${escapeHtml(excludedParts.join(', '))}.</p>`
            : ''
        }
      `;
    }

    groupsHost.querySelectorAll('[data-ut-baut-key]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.utBautKey;
        const errKey = input.dataset.utBautErrKey;
        draft.bautNumbersByDate[key] = input.value;
        if (groupErrors.has(errKey)) {
          groupErrors.delete(errKey);
          input.classList.remove('is-invalid');
          input.setAttribute('aria-invalid', 'false');
          input.removeAttribute('aria-describedby');
          const errSpan = input.closest('.form-field')?.querySelector('.field-error-msg');
          if (errSpan) errSpan.textContent = '';
          maybeClearFormError();
        }
      });
    });

    groupsHost.querySelectorAll('[data-ut-inline-gen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openInlineGenerateModal(btn.dataset.utInlineGen);
      });
    });

    const baAbdDateText = grouping.baAbdDateIso
      ? `${formatDateSlash(grouping.baAbdDateIso)} (${formatTanggalIndonesia(grouping.baAbdDateIso)})`
      : 'Belum ada kelompok UT aktif';

    abdHost.innerHTML = `
      <div class="ut-abd-box">
        <div class="ut-abd-date-row">
          <span class="ksg-info-label">Tanggal BA ABD (Otomatis Terjauh dari Delivery Date)</span>
          <strong class="ut-abd-date-value tabular-nums">${escapeHtml(baAbdDateText)}</strong>
        </div>

        <div class="ut-abd-input-row">
          <div class="form-field ut-baut-field">
            <label class="form-label" for="ut-ba-abd-nomor">Nomor BA ABD <span class="form-required" aria-hidden="true">*</span></label>
            <input
              id="ut-ba-abd-nomor"
              type="text"
              class="form-input tabular-nums ${baAbdError ? 'is-invalid' : ''}"
              value="${escapeHtml(draft.nomorBaAbd)}"
              placeholder="Contoh: 8520/LG/TA.0207/01-2026"
              aria-invalid="${baAbdError ? 'true' : 'false'}"
              ${baAbdError ? 'aria-describedby="ut-ba-abd-err"' : ''}
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="ut-ba-abd-err" class="field-error-msg">${escapeHtml(baAbdError)}</span>
          </div>
          <button
            type="button"
            class="btn btn-secondary ut-inline-gen-btn"
            id="ut-inline-gen-abd-btn"
          >
            ${iconSpan('filePdf')}Generate BA ABD
          </button>
        </div>

        <details class="ut-abd-loc-details">
          <summary class="ut-abd-loc-summary">
            Daftar Lengkap Lokasi di PDF BA ABD (${grouping.allLops.length} lokasi, termasuk DROP &amp; PARSIAL)
          </summary>
          <div class="ut-abd-loc-list">
            ${grouping.allLops
              .map(
                (lop, idx) => `
                  <div class="ut-abd-loc-row">
                    <span class="tabular-nums ut-abd-loc-no">${String(idx + 1).padStart(2, '0')}</span>
                    <div class="ut-abd-loc-copy">
                      <strong>${escapeHtml(lop.displayName)}</strong>
                      <span class="tabular-nums">${escapeHtml(lop.wbs)}</span>
                    </div>
                    ${lopStatusBadgeHtml(lop.status)}
                  </div>
                `
              )
              .join('')}
          </div>
        </details>
      </div>
    `;

    const abdInput = abdHost.querySelector('#ut-ba-abd-nomor');
    abdInput?.addEventListener('input', () => {
      draft.nomorBaAbd = abdInput.value;
      if (baAbdError) {
        baAbdError = '';
        abdInput.classList.remove('is-invalid');
        abdInput.setAttribute('aria-invalid', 'false');
        abdInput.removeAttribute('aria-describedby');
        const errSpan = abdHost.querySelector('#ut-ba-abd-err');
        if (errSpan) errSpan.textContent = '';
        maybeClearFormError();
      }
    });

    abdHost.querySelector('#ut-inline-gen-abd-btn')?.addEventListener('click', () => {
      openInlineGenerateModal('ba-abd');
    });
  };

  const syncJenisTagihanBadge = () => {
    const badgeEl = container.querySelector('#ut-jenis-tagihan-badge');
    if (!badgeEl) return;
    const label = getCurrentJenisTagihan();
    badgeEl.textContent = label;
    badgeEl.className = `badge ${label.startsWith('PARSIAL') ? 'badge-warn' : 'badge-neutral'}`;
  };

  const handleDropFile = async (lop, file) => {
    if (!lop || !file || isReadOnly) return;
    const uid = lop.lopUid;
    const check = validateUtDropFile(file);
    if (!check.ok) {
      dropFileErrors.set(uid, check.error);
      renderLopRows();
      return;
    }
    const buffer = await file.arrayBuffer();
    if (thisGen !== renderGen) return;
    const fileName = file.name && file.name.trim()
      ? file.name.trim()
      : `ba_drop_${uid}.${check.mimeType === 'application/pdf' ? 'pdf' : (check.mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    pendingDropFiles.set(uid, {
      buffer,
      fileName,
      kind: check.kind,
      mimeType: check.mimeType,
      size: file.size
    });
    lop.dropFileName = fileName;
    lop.dropFileKind = check.kind;
    lop.dropFileMime = check.mimeType;
    lop.dropFileSize = file.size;
    dropFileErrors.delete(uid);
    maybeClearFormError();
    renderLopRows();
    callbacks.showToast?.(`Bukti BA DROP "${fileName}" siap disimpan.`);
  };

  const handleRekonFile = async (lop, file) => {
    if (!lop || !file || isReadOnly) return;
    const uid = lop.lopUid;
    const check = validateUtRekonImageFile(file);
    if (!check.ok) {
      rekonFileErrors.set(uid, check.error);
      renderLopRows();
      return;
    }
    const buffer = await file.arrayBuffer();
    if (thisGen !== renderGen) return;
    const ext = (check.mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const fileName = file.name && file.name.trim()
      ? file.name.trim()
      : `ba_rekon_${uid}_${Date.now()}.${ext}`;
    pendingRekonFiles.set(uid, {
      buffer,
      fileName,
      mimeType: check.mimeType,
      size: file.size
    });
    lop.rekonFileName = fileName;
    lop.rekonFileMime = check.mimeType;
    lop.rekonFileSize = file.size;
    rekonFileErrors.delete(uid);
    maybeClearFormError();
    renderLopRows();
    callbacks.showToast?.(`Capture BA REKON "${fileName}" siap disimpan.`);
  };

  const readImageFromClipboardEvent = (event) => {
    const items = [...(event.clipboardData?.items || [])];
    for (const item of items) {
      if (item.kind === 'file' && (item.type.startsWith('image/') || item.type === 'application/pdf')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
    const files = [...(event.clipboardData?.files || [])];
    return files[0] || null;
  };

  const pasteFromClipboardApi = async (kind, lop) => {
    if (!lop || isReadOnly) return;
    if (!navigator.clipboard?.read) {
      callbacks.showToast?.('Gunakan Ctrl+V langsung pada area upload untuk menempel gambar dari clipboard.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const item of clipItems) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = (imgType.split('/')[1] || 'png').replace('jpeg', 'jpg');
          const file = new File([blob], `${kind === 'drop' ? 'ba_drop' : 'ba_rekon'}_paste_${Date.now()}.${ext}`, { type: imgType });
          if (kind === 'drop') await handleDropFile(lop, file);
          else await handleRekonFile(lop, file);
          return;
        }
      }
      callbacks.showToast?.('Tidak ada gambar di clipboard. Salin gambar terlebih dahulu lalu tekan Tempel atau Ctrl+V.');
    } catch {
      callbacks.showToast?.('Akses clipboard diblokir browser. Klik area upload lalu tekan Ctrl+V.');
    }
  };

  const renderLopRows = () => {
    destroyUtAbdOpsiMenu();
    lopHost.innerHTML = `
      <div class="ut-lop-list">
        ${draft.lopItems
          .map((lop, idx) => {
            const isDrop = lop.status === LOP_UT_STATUS.DROP;
            const isParsial = lop.status === LOP_UT_STATUS.PARSIAL;
            const delayDisabled = isReadOnly || isDrop || isParsial;
            const dropMeta = getEffectiveDropMeta(lop);
            const dropErr = dropFileErrors.get(lop.lopUid) || '';
            const rekonMeta = getEffectiveRekonMeta(lop);
            const rekonErr = rekonFileErrors.get(lop.lopUid) || '';
            const delayInputId = `ut-delay-${idx}`;
            const fileInputId = `ut-drop-file-${idx}`;
            const rekonInputId = `ut-rekon-file-${idx}`;

            const extensionHtml = isDrop
              ? `
                <div class="ut-drop-upload-bar">
                  <input
                    id="${fileInputId}"
                    class="sr-only"
                    type="file"
                    accept="application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,image/*"
                    data-ut-drop-input="${escapeHtml(lop.lopUid)}"
                    ${isReadOnly ? 'disabled' : ''}
                  />
                  ${
                    dropMeta.hasFile
                      ? `
                        <div class="ut-drop-chip" ${!isReadOnly ? `tabindex="0" data-ut-dropzone-kind="drop" data-ut-dropzone-uid="${escapeHtml(lop.lopUid)}"` : ''}>
                          ${iconSpan(dropMeta.kind === 'image' ? 'eye' : 'filePdf')}
                          <div class="ut-drop-chip-copy">
                            <strong>${escapeHtml(dropMeta.fileName)}</strong>
                            <span>${dropMeta.kind === 'image' ? 'Gambar' : 'PDF'}${dropMeta.size ? ` | ${escapeHtml(formatFileSize(dropMeta.size))}` : ''}${dropMeta.pending ? ' | Belum disimpan' : ''}</span>
                          </div>
                          <div class="ut-drop-chip-actions">
                            <button type="button" class="btn-compact" data-ut-drop-preview="${escapeHtml(lop.lopUid)}">Preview</button>
                            ${
                              !isReadOnly
                                ? `<button type="button" class="btn-compact" data-ut-drop-pick="${fileInputId}">Ganti</button>`
                                : ''
                            }
                          </div>
                        </div>
                      `
                      : isReadOnly
                        ? `<p class="form-hint">Belum ada bukti BA DROP yang diunggah.</p>`
                        : `
                          <div
                            class="ut-upload-dropzone ${dropErr ? 'is-invalid' : ''}"
                            tabindex="0"
                            role="region"
                            aria-label="Area unggah bukti BA DROP untuk ${escapeHtml(lop.displayName)}"
                            data-ut-dropzone-kind="drop"
                            data-ut-dropzone-uid="${escapeHtml(lop.lopUid)}"
                          >
                            <div class="ut-dropzone-actions">
                              <button
                                type="button"
                                class="btn btn-secondary ut-drop-pick-btn ${dropErr ? 'is-invalid' : ''}"
                                data-ut-drop-pick="${fileInputId}"
                              >
                                ${iconSpan('upload')}Upload BA DROP (PDF / Gambar) *
                              </button>
                              <button
                                type="button"
                                class="btn-compact ut-paste-btn"
                                data-ut-paste-kind="drop"
                                data-ut-paste-uid="${escapeHtml(lop.lopUid)}"
                              >
                                Tempel Gambar
                              </button>
                            </div>
                            <span class="ut-dropzone-hint">Tarik PDF atau gambar ke area ini, atau tekan Ctrl+V untuk menempel gambar.</span>
                          </div>
                        `
                  }
                  <span id="ut-drop-err-${escapeHtml(lop.lopUid)}" class="field-error-msg">${escapeHtml(dropErr)}</span>
                </div>
              `
              : isParsial
                ? `
                  <div class="ut-parsial-note" role="note">
                    ${iconSpan('alertTriangle')}
                    <span>LOP ditandai <strong>PARSIAL</strong>: akan dibuatkan ID UT &amp; ABD lanjutan (PARSIAL ${targetBatchIndex + 1}) setelah batch ini selesai (Done).</span>
                  </div>
                `
                : `
                  <div class="ut-rekon-upload-bar">
                    <input
                      id="${rekonInputId}"
                      class="sr-only"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/*"
                      data-ut-rekon-input="${escapeHtml(lop.lopUid)}"
                      ${isReadOnly ? 'disabled' : ''}
                    />
                    ${
                      rekonMeta.hasFile
                        ? `
                          <div class="ut-drop-chip is-rekon" ${!isReadOnly ? `tabindex="0" data-ut-dropzone-kind="rekon" data-ut-dropzone-uid="${escapeHtml(lop.lopUid)}"` : ''}>
                            ${iconSpan('eye')}
                            <div class="ut-drop-chip-copy">
                              <strong>${escapeHtml(rekonMeta.fileName)}</strong>
                              <span>Capture BA REKON${rekonMeta.size ? ` | ${escapeHtml(formatFileSize(rekonMeta.size))}` : ''}${rekonMeta.pending ? ' | Belum disimpan' : ''}</span>
                            </div>
                            <div class="ut-drop-chip-actions">
                              <button type="button" class="btn-compact" data-ut-rekon-preview="${escapeHtml(lop.lopUid)}">Preview</button>
                              ${
                                !isReadOnly
                                  ? `<button type="button" class="btn-compact" data-ut-rekon-pick="${rekonInputId}">Ganti</button>`
                                  : ''
                              }
                            </div>
                          </div>
                        `
                        : isReadOnly
                          ? `<p class="form-hint">Belum ada capture BA REKON yang diunggah.</p>`
                          : `
                            <div
                              class="ut-upload-dropzone is-rekon ${rekonErr ? 'is-invalid' : ''}"
                              tabindex="0"
                              role="region"
                              aria-label="Area unggah Capture BA REKON untuk ${escapeHtml(lop.displayName)}"
                              data-ut-dropzone-kind="rekon"
                              data-ut-dropzone-uid="${escapeHtml(lop.lopUid)}"
                            >
                              <div class="ut-dropzone-actions">
                                <button
                                  type="button"
                                  class="btn btn-secondary ut-rekon-pick-btn ${rekonErr ? 'is-invalid' : ''}"
                                  data-ut-rekon-pick="${rekonInputId}"
                                >
                                  ${iconSpan('upload')}Upload Capture BA REKON (Gambar) *
                                </button>
                                <button
                                  type="button"
                                  class="btn-compact ut-paste-btn"
                                  data-ut-paste-kind="rekon"
                                  data-ut-paste-uid="${escapeHtml(lop.lopUid)}"
                                >
                                  Tempel Gambar
                                </button>
                              </div>
                              <span class="ut-dropzone-hint">Tarik file gambar ke area ini, atau salin lalu tekan Ctrl+V untuk menempel.</span>
                            </div>
                          `
                    }
                    <span id="ut-rekon-err-${escapeHtml(lop.lopUid)}" class="field-error-msg">${escapeHtml(rekonErr)}</span>
                  </div>
                `;

            return `
              <div class="ut-lop-row ${isDrop ? 'is-drop' : isParsial ? 'is-parsial' : ''}" data-ut-lop-uid="${escapeHtml(lop.lopUid)}">
                <div class="ut-lop-main">
                  <div class="ut-lop-info">
                    <span class="ut-lop-no tabular-nums">${String(idx + 1).padStart(2, '0')}</span>
                    <div class="ut-lop-copy">
                      <div class="ut-lop-title-line">
                        <strong>${escapeHtml(lop.displayName)}</strong>
                        ${lopStatusBadgeHtml(lop.status)}
                      </div>
                      <div class="ut-lop-sub tabular-nums">${escapeHtml(lop.wbs)} | ${escapeHtml(lop.pid)}</div>
                    </div>
                  </div>

                  <div class="ut-lop-controls">
                    <div class="ut-lop-delay-wrap">
                      <label class="ut-inline-label" for="${delayInputId}">Keterlambatan</label>
                      <div class="ut-delay-input-group">
                        <input
                          id="${delayInputId}"
                          type="number"
                          min="0"
                          step="1"
                          inputmode="numeric"
                          class="form-input ut-delay-input tabular-nums"
                          value="${escapeHtml(String(lop.delayDays ?? 0))}"
                          data-ut-delay-uid="${escapeHtml(lop.lopUid)}"
                          ${delayDisabled ? 'disabled' : ''}
                        />
                        <span class="ut-delay-unit">hari</span>
                      </div>
                    </div>

                    <div class="ut-lop-date-chip" data-ut-date-host="${escapeHtml(lop.lopUid)}">
                      ${delayReadoutHtml(lop, deliveryDateIso)}
                    </div>

                    <button
                      type="button"
                      class="btn btn-secondary ut-lop-opsi-btn"
                      data-ut-opsi-uid="${escapeHtml(lop.lopUid)}"
                      aria-haspopup="menu"
                      aria-expanded="false"
                      aria-controls="ut-lop-opsi-menu"
                      ${isReadOnly ? 'disabled' : ''}
                    >
                      <span>Opsi</span>
                      ${iconSpan('chevronDown', 'pen-detail-chevron')}
                    </button>
                  </div>
                </div>
                ${extensionHtml}
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    lopHost.querySelectorAll('[data-ut-delay-uid]').forEach((input) => {
      input.addEventListener('input', () => {
        const uid = input.dataset.utDelayUid;
        const lop = draft.lopItems.find((l) => l.lopUid === uid);
        if (!lop) return;
        const raw = String(input.value || '').trim();
        const num = raw === '' ? 0 : Number(raw);
        lop.delayDays = Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
        const dateHost = lopHost.querySelector(`[data-ut-date-host="${CSS.escape(uid)}"]`);
        if (dateHost) {
          dateHost.innerHTML = delayReadoutHtml(lop, deliveryDateIso);
        }
        renderGroupsAndAbd();
      });
    });

    lopHost.querySelectorAll('[data-ut-opsi-uid]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (isReadOnly) return;
        const uid = btn.dataset.utOpsiUid;
        const lop = draft.lopItems.find((l) => l.lopUid === uid);
        if (!lop) return;
        openLopOpsiMenu(btn, lop.status, (nextStatus) => {
          lop.status = nextStatus;
          if (nextStatus !== LOP_UT_STATUS.DROP) {
            dropFileErrors.delete(uid);
          }
          if (nextStatus !== LOP_UT_STATUS.UT) {
            rekonFileErrors.delete(uid);
          }
          maybeClearFormError();
          syncJenisTagihanBadge();
          renderLopRows();
          renderGroupsAndAbd();
        });
      });
    });

    lopHost.querySelectorAll('[data-ut-drop-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetInput = lopHost.querySelector(`#${CSS.escape(btn.dataset.utDropPick)}`);
        targetInput?.click();
      });
    });

    lopHost.querySelectorAll('[data-ut-drop-input]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        const lop = draft.lopItems.find((l) => l.lopUid === input.dataset.utDropInput);
        await handleDropFile(lop, file);
        input.value = '';
      });
    });

    lopHost.querySelectorAll('[data-ut-drop-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lopItems.find((l) => l.lopUid === btn.dataset.utDropPreview);
        if (lop) openDropFilePreview(lop);
      });
    });

    lopHost.querySelectorAll('[data-ut-rekon-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetInput = lopHost.querySelector(`#${CSS.escape(btn.dataset.utRekonPick)}`);
        targetInput?.click();
      });
    });

    lopHost.querySelectorAll('[data-ut-rekon-input]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        const lop = draft.lopItems.find((l) => l.lopUid === input.dataset.utRekonInput);
        await handleRekonFile(lop, file);
        input.value = '';
      });
    });

    lopHost.querySelectorAll('[data-ut-rekon-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lop = draft.lopItems.find((l) => l.lopUid === btn.dataset.utRekonPreview);
        if (lop) openRekonFilePreview(lop);
      });
    });

    lopHost.querySelectorAll('[data-ut-paste-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.utPasteKind;
        const uid = btn.dataset.utPasteUid;
        const lop = draft.lopItems.find((l) => l.lopUid === uid);
        activeDropzone = { kind, uid };
        pasteFromClipboardApi(kind, lop);
      });
    });

    lopHost.querySelectorAll('[data-ut-dropzone-kind]').forEach((zone) => {
      const kind = zone.dataset.utDropzoneKind;
      const uid = zone.dataset.utDropzoneUid;
      let dragDepth = 0;

      const setActive = () => {
        activeDropzone = { kind, uid };
      };
      zone.addEventListener('focusin', setActive);
      zone.addEventListener('pointerenter', setActive);
      zone.addEventListener('click', setActive);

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
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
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
        const lop = draft.lopItems.find((l) => l.lopUid === uid);
        if (kind === 'drop') await handleDropFile(lop, file);
        else await handleRekonFile(lop, file);
      });
    });
  };

  renderLopRows();
  renderGroupsAndAbd();
  syncJenisTagihanBadge();

  if (!isReadOnly) {
    const onContainerDragOver = (e) => {
      if (e.dataTransfer?.types?.includes?.('Files')) {
        e.preventDefault();
      }
    };
    const onContainerDrop = (e) => {
      if (e.dataTransfer?.types?.includes?.('Files')) {
        e.preventDefault();
      }
    };
    const onDocumentPaste = async (e) => {
      const target = e.target;
      const isTextField =
        target instanceof HTMLElement &&
        (target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && !['file', 'checkbox', 'radio', 'button'].includes(target.type)));
      const file = readImageFromClipboardEvent(e);
      if (!file) return;
      // Preserve normal text paste inside text inputs when clipboard has no image file.
      if (isTextField && !file.type.startsWith('image/')) return;

      let dest = activeDropzone;
      if (dest) {
        const destLop = draft.lopItems.find((l) => l.lopUid === dest.uid);
        if (!destLop || (dest.kind === 'drop' && destLop.status !== LOP_UT_STATUS.DROP) || (dest.kind === 'rekon' && destLop.status !== LOP_UT_STATUS.UT)) {
          dest = null;
        }
      }
      if (!dest) {
        const missingRekon = draft.lopItems.find(
          (l) => l.status === LOP_UT_STATUS.UT && !getEffectiveRekonMeta(l).hasFile
        );
        const firstActive = missingRekon || draft.lopItems.find((l) => l.status === LOP_UT_STATUS.UT);
        if (firstActive) dest = { kind: 'rekon', uid: firstActive.lopUid };
      }
      if (!dest) return;
      e.preventDefault();
      const lop = draft.lopItems.find((l) => l.lopUid === dest.uid);
      if (dest.kind === 'drop') await handleDropFile(lop, file);
      else await handleRekonFile(lop, file);
    };

    container.addEventListener('dragover', onContainerDragOver);
    container.addEventListener('drop', onContainerDrop);
    document.addEventListener('paste', onDocumentPaste);
    formListenerCleanup = () => {
      container.removeEventListener('dragover', onContainerDragOver);
      container.removeEventListener('drop', onContainerDrop);
      document.removeEventListener('paste', onDocumentPaste);
    };
  }

  container.querySelector('#ut-waspang-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    const found = defaultSig.waspangOptions.find((o) => buildSignatoryOptionKey(o) === val);
    if (found) {
      draft.signatories.waspang = { nama: found.nama, jabatan: found.jabatan, nik: found.nik || '' };
    }
  });

  container.querySelector('#ut-so-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    const found = defaultSig.soOptions.find((o) => buildSignatoryOptionKey(o) === val);
    if (found) {
      draft.signatories.so = { nama: found.nama, jabatan: found.jabatan, nik: found.nik || '' };
    }
  });

  const persistPendingFiles = async () => {
    for (const [uid, meta] of pendingDropFiles.entries()) {
      await saveUtDropFile(penId, uid, meta.buffer, {
        fileName: meta.fileName,
        kind: meta.kind,
        mimeType: meta.mimeType
      });
    }
    pendingDropFiles.clear();
    for (const [uid, meta] of pendingRekonFiles.entries()) {
      await saveUtRekonFile(penId, uid, meta.buffer, {
        fileName: meta.fileName,
        mimeType: meta.mimeType
      });
    }
    pendingRekonFiles.clear();
  };

  const buildPayload = (status) => {
    const grouping = computeUtAbdGrouping(draft.lopItems, deliveryDateIso, draft.bautNumbersByDate);
    const now = new Date().toISOString();
    return {
      id: utId,
      penetapanId: penId,
      pesananId: spId,
      kesanggupanId: formatOspFoId('kesanggupan', penId),
      batchIndex: targetBatchIndex,
      parentUtId,
      jenisTagihan: getCurrentJenisTagihan(),
      eligibleLopUids: batchCtx.eligibleLopUids,
      deliveryDateIso,
      baAbdDateIso: grouping.baAbdDateIso,
      nomorBaAbd: draft.nomorBaAbd.trim(),
      bautNumbersByDate: { ...draft.bautNumbersByDate },
      signatories: {
        waspang: { ...draft.signatories.waspang },
        so: { ...draft.signatories.so }
      },
      lopItems: draft.lopItems.map((l) => ({ ...l })),
      groupCount: grouping.groups.length,
      utLopCount: grouping.utLops.length,
      parsialCount: grouping.parsialLops.length,
      dropCount: grouping.dropLops.length,
      status,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      cancelledAt: status === 'Cancel' ? now : existing?.cancelledAt || null,
      penetapanSnapshot: { ...penetapan },
      kesanggupanSnapshot: kesanggupan ? { ...kesanggupan } : null,
      pesananSnapshot: pesanan ? { ...pesanan } : null
    };
  };

  container.querySelector('#ut-back-btn')?.addEventListener('click', () => {
    callbacks.onBackToUtAbdList?.();
  });

  container.querySelector('#ut-view-generate-btn')?.addEventListener('click', () => {
    openInlineGenerateModal('baut-0');
  });

  container.querySelector('#ut-cancel-doc-btn')?.addEventListener('click', () => {
    if (!existing) return;
    openConfirmDeleteModal({
      title: `Cancel UT & ABD ${utId}?`,
      message: `Dokumen UT & ABD ${utId} (${getCurrentJenisTagihan()}) untuk Pesanan ${spId} (${penetapan.mitra || '-'}) akan dibatalkan dan disimpan sebagai history Cancel.`,
      confirmLabel: 'Ya, Cancel UT & ABD',
      warningNote: 'Data yang dibatalkan tetap tersimpan sebagai arsip riwayat (read-only).',
      onConfirm: () => {
        callbacks.onCancelUtAbd?.(utId);
      }
    });
  });

  container.querySelector('#ut-draft-btn')?.addEventListener('click', async () => {
    if (isReadOnly) return;
    showFormError('');
    await persistPendingFiles();
    callbacks.onSaveUtAbd?.(buildPayload('Draft UT & ABD'));
  });

  container.querySelector('#ut-submit-btn')?.addEventListener('click', async () => {
    if (isReadOnly) return;
    showFormError('');
    dropFileErrors.clear();
    rekonFileErrors.clear();
    groupErrors.clear();
    baAbdError = '';

    const grouping = computeUtAbdGrouping(draft.lopItems, deliveryDateIso, draft.bautNumbersByDate);
    let firstFocusTarget = null;

    for (const activeLop of grouping.utLops) {
      const meta = getEffectiveRekonMeta(activeLop);
      if (!meta.hasFile) {
        rekonFileErrors.set(activeLop.lopUid, 'Wajib unggah capture BA REKON (gambar) untuk LOP aktif.');
        if (!firstFocusTarget) {
          firstFocusTarget = { type: 'rekon', uid: activeLop.lopUid };
        }
      }
    }

    for (const dropLop of grouping.dropLops) {
      const meta = getEffectiveDropMeta(dropLop);
      if (!meta.hasFile) {
        dropFileErrors.set(dropLop.lopUid, 'Wajib unggah bukti BA DROP (PDF atau Gambar).');
        if (!firstFocusTarget) {
          firstFocusTarget = { type: 'drop', uid: dropLop.lopUid };
        }
      }
    }

    grouping.groups.forEach((grp, idx) => {
      if (!grp.nomorBaut) {
        groupErrors.set(grp.key, `Nomor BAUT Kelompok #${grp.groupIndex} wajib diisi.`);
        if (!firstFocusTarget) {
          firstFocusTarget = { type: 'baut', selector: `#ut-baut-no-${idx}` };
        }
      }
    });

    if (!draft.nomorBaAbd.trim()) {
      baAbdError = 'Nomor BA ABD wajib diisi.';
      if (!firstFocusTarget) {
        firstFocusTarget = { type: 'abd', selector: '#ut-ba-abd-nomor' };
      }
    }

    if (firstFocusTarget) {
      renderLopRows();
      renderGroupsAndAbd();
      showFormError('Lengkapi capture BA REKON untuk setiap LOP aktif, bukti BA DROP, seluruh Nomor BAUT kelompok, dan Nomor BA ABD sebelum Submit.');
      if (firstFocusTarget.type === 'rekon') {
        lopHost.querySelector(`[data-ut-lop-uid="${CSS.escape(firstFocusTarget.uid)}"] .ut-rekon-pick-btn`)?.focus();
      } else if (firstFocusTarget.type === 'drop') {
        lopHost.querySelector(`[data-ut-lop-uid="${CSS.escape(firstFocusTarget.uid)}"] .ut-drop-pick-btn`)?.focus();
      } else {
        container.querySelector(firstFocusTarget.selector)?.focus();
      }
      return;
    }

    await persistPendingFiles();
    callbacks.onSaveUtAbd?.(buildPayload('Done'));
  });
}
