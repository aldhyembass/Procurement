import { iconSpan } from '../components/icons.js';
import { openConfirmDeleteModal } from '../components/modal.js';
import { escapeHtml, formatNumber } from '../utils/format.js';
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
  searchKhsDesignators,
  searchPidEntries
} from '../utils/penetapanStore.js';

let suggestEl = null;
let suggestCleanup = null;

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
      mitra: '',
      khsId: defaultKhsId || 'KHS MEI26',
      branch: 'Kendari',
      skema: SKEMA_OPTIONS[0],
      namaPekerjaan: '',
      nomorSurat: '',
      tanggalMulai: '',
      jangkaWaktu: '',
      status: 'Draft Penetapan',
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

  return {
    id: record.id,
    mitra: record.mitra || '',
    khsId: record.khsId || defaultKhsId || 'KHS MEI26',
    branch: record.branch || 'Kendari',
    skema: normalizeSkema(record.skema),
    namaPekerjaan: record.namaPekerjaan || '',
    nomorSurat: record.nomorSurat || '',
    tanggalMulai: record.tanggalMulai || '',
    jangkaWaktu: record.jangkaWaktu || '',
    status: record.status || 'Draft Penetapan',
    createdAt: record.createdAt || null,
    cancelledAt: record.cancelledAt || null,
    lokasi: clonedLokasi
  };
}

function setFieldInvalid(field, msg) {
  if (!field) return;
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  const errEl = field.dataset.error ? document.getElementById(field.dataset.error) : null;
  if (errEl && msg) errEl.textContent = msg;
}

function clearFieldInvalid(field) {
  if (!field) return;
  field.classList.remove('is-invalid');
  field.setAttribute('aria-invalid', 'false');
}

function padTwo(idx) {
  return String(idx + 1).padStart(2, '0');
}

export function renderPenetapanFormPage(container, state, callbacks) {
  destroyPenetapanSuggestPopover();

  const editor = state.penetapanEditor || { mode: 'create', editingId: null };
  const existing =
    editor.editingId !== null && editor.editingId !== undefined
      ? (state.penetapanList || []).find((p) => String(p.id) === String(editor.editingId)) || null
      : null;

  const isViewMode = editor.mode === 'view';
  const isCancelHistory = existing?.status === 'Cancel';
  const isReadOnly = isViewMode || isCancelHistory;
  const isEditMode = Boolean(existing) && !isReadOnly;
  const defaultKhsId = state.khsData?.sheets?.[0]?.id || 'KHS MEI26';
  const draft = cloneRecordToDraft(existing, defaultKhsId);

  const mitraItems = state.mitraData?.items || [];
  const khsSheets = state.khsData?.sheets || [];
  const pidIndex = state.pidData;

  const getActivePricingContext = () => {
    const sheet = findKhsSheet(state.khsData, draft.khsId);
    const paket = getPaketForBranch(draft.branch, sheet?.pakets || []);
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
      `<option value="${escapeHtml(b.name)}" ${draft.branch === b.name ? 'selected' : ''}>${escapeHtml(b.name)} (${escapeHtml(b.paket)})</option>`
  ).join('');

  const skemaOptionsHtml = SKEMA_OPTIONS.map(
    (sk) => `<option value="${escapeHtml(sk)}" ${draft.skema === sk ? 'selected' : ''}>${escapeHtml(sk)}</option>`
  ).join('');

  const initialCtx = getActivePricingContext();
  const initialEndIso = addDaysIso(draft.tanggalMulai, draft.jangkaWaktu);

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
              ${isReadOnly ? 'disabled' : ''}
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
              ${isReadOnly ? 'disabled' : ''}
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
              ${isReadOnly ? 'disabled' : ''}
            />
            <span id="pen-nama-pekerjaan-err" class="field-error-msg"></span>
          </div>

          <div class="form-field">
            <label class="form-label" for="pen-skema">Skema</label>
            <select id="pen-skema" name="skema" class="form-select" ${isReadOnly ? 'disabled' : ''}>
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
              ${isReadOnly ? 'disabled' : ''}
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

      <section class="card pen-section-card" aria-labelledby="pen-lokasi-heading">
        <div class="pen-section-header">
          <div>
            <h2 class="pen-section-title" id="pen-lokasi-heading">Lokasi</h2>
            <p class="form-hint">Ketik WBS untuk menarik PID (kolom B) dan Nama LOP (kolom D) otomatis dari PID_SULBAGSEL.xlsx.</p>
          </div>
          ${
            isReadOnly
              ? ''
              : `<button type="button" class="btn btn-soft-accent" id="pen-add-lokasi-btn">Tambah Lokasi</button>`
          }
        </div>
        <div id="pen-lokasi-host"></div>
      </section>

      <div id="pen-boq-host" class="pen-form-stack"></div>

      <section class="card pen-section-card" id="pen-summary-host" aria-labelledby="pen-total-heading"></section>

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
  const formErrorEl = container.querySelector('#pen-form-error');
  const paketBadgeEl = container.querySelector('#pen-paket-badge');
  const tglAkhirEl = container.querySelector('#pen-tgl-akhir');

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

  const updateDates = () => {
    const endIso = addDaysIso(draft.tanggalMulai, draft.jangkaWaktu);
    if (tglAkhirEl) tglAkhirEl.value = formatDateSlash(endIso) || '-';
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
                <td>${escapeHtml(lop.namaLop)}</td>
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
              <tr data-lok-uid="${escapeHtml(lok.uid)}" data-boq-uid="${escapeHtml(row.uid)}">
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
                  : `<button type="button" class="btn btn-soft-accent" data-add-boq="${escapeHtml(lok.uid)}">Tambah Designator</button>`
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
                <span class="pen-boq-meta-value">${escapeHtml(lok.namaLop || '-')}</span>
              </div>
            </div>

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
      renderSummaryOnly();
    };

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
      if (!lok || !row) return;

      const desInput = tr.querySelector('[data-des-input]');
      const qtyInput = tr.querySelector('[data-qty-input]');
      const matCheck = tr.querySelector('[data-mat-check]');
      const removeBtn = tr.querySelector('[data-remove-boq]');

      const openDesSuggest = () => {
        const ctx = getActivePricingContext();
        const matches = searchKhsDesignators(ctx.sheet, desInput.value, 16);
        showSuggestPopover(
          desInput,
          matches,
          (entry) => {
            const p = entry.prices?.[ctx.paket] || { material: null, jasa: null };
            const matTxt = p.material !== null ? formatNumber(p.material) : '-';
            const jasaTxt = p.jasa !== null ? formatNumber(p.jasa) : '-';
            return `
              <span class="suggest-item-primary">${escapeHtml(entry.designator)} (${escapeHtml(entry.satuan)})</span>
              <span class="suggest-item-sub">${escapeHtml(entry.uraian)} | Mat: ${matTxt} | Jasa: ${jasaTxt}</span>
            `;
          },
          (picked) => {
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

    renderSummaryOnly();
  };

  const renderLokasiTable = () => {
    const rowsHtml = draft.lokasi
      .map(
        (lok, idx) => `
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
            <td class="align-right">
              ${
                isReadOnly
                  ? '-'
                  : `<button type="button" class="btn btn-soft-danger pen-row-delete-btn" data-remove-lokasi="${escapeHtml(lok.uid)}">Hapus</button>`
              }
            </td>
          </tr>
        `
      )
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
              <th scope="col" class="align-right">Aksi</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    lokasiHost.querySelectorAll('tr[data-lokasi-row]').forEach((tr) => {
      const lok = draft.lokasi.find((l) => l.uid === tr.dataset.lokasiRow);
      if (!lok) return;
      const wbsInput = tr.querySelector('[data-wbs-input]');
      const pidCell = tr.querySelector('[data-lok-pid]');
      const namaCell = tr.querySelector('[data-lok-nama]');

      const syncLookup = (val) => {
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
        renderBoqCards();
      };

      const openWbsSuggest = () => {
        const matches = searchPidEntries(pidIndex, wbsInput.value, 16);
        showSuggestPopover(
          wbsInput,
          matches,
          (entry) => `
            <span class="suggest-item-primary">${escapeHtml(entry.wbs)} (${escapeHtml(entry.pid)})</span>
            <span class="suggest-item-sub">${escapeHtml(entry.nama)}</span>
          `,
          (picked) => {
            wbsInput.value = picked.wbs;
            lok.wbs = picked.wbs;
            lok.pid = picked.pid;
            lok.namaLop = picked.nama;
            pidCell.textContent = picked.pid;
            namaCell.textContent = picked.nama;
            showFormError('');
            renderBoqCards();
          }
        );
      };

      wbsInput?.addEventListener('focus', openWbsSuggest);
      wbsInput?.addEventListener('input', () => {
        syncLookup(wbsInput.value);
        openWbsSuggest();
      });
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
  };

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
    const ctx = getActivePricingContext();
    if (paketBadgeEl) paketBadgeEl.textContent = ctx.paket;
    renderBoqCards();
  });

  bindField('#pen-branch', 'branch', () => {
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

  const buildPayload = (status) => {
    const ctx = getActivePricingContext();
    const cleanedLokasi = draft.lokasi
      .filter((l) => String(l.wbs || '').trim() !== '')
      .map((l) => ({
        uid: l.uid,
        wbs: String(l.wbs).trim(),
        pid: String(l.pid || '-').trim() || '-',
        namaLop: String(l.namaLop || '-').trim() || '-',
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
    return {
      id: draft.id || nextPenetapanId(state.penetapanList),
      mitra: draft.mitra,
      khsId: draft.khsId,
      branch: draft.branch,
      paket: ctx.paket,
      skema: draft.skema,
      namaPekerjaan: String(draft.namaPekerjaan || '').trim(),
      nomorSurat: String(draft.nomorSurat || '').trim(),
      tanggalMulai: draft.tanggalMulai,
      jangkaWaktu: Number.isFinite(durasi) && durasi > 0 ? Math.round(durasi) : 0,
      tanggalAkhir: addDaysIso(draft.tanggalMulai, draft.jangkaWaktu),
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

  container.querySelector('#pen-submit-btn')?.addEventListener('click', () => {
    const requiredRules = [
      { id: '#pen-mitra', msg: 'Mitra wajib dipilih.' },
      { id: '#pen-khs', msg: 'Periode KHS wajib dipilih.' },
      { id: '#pen-branch', msg: 'Branch wajib dipilih.' },
      { id: '#pen-nama-pekerjaan', msg: 'Nama pekerjaan wajib diisi.' },
      { id: '#pen-nomor-surat', msg: 'Nomor surat penetapan wajib diisi.' },
      { id: '#pen-tgl-mulai', msg: 'Tanggal surat penetapan wajib diisi.' },
      { id: '#pen-jangka-waktu', msg: 'Jangka waktu pekerjaan minimal 1 hari.' }
    ];
    let firstInvalid = null;
    for (const rule of requiredRules) {
      const field = formEl.querySelector(rule.id);
      if (!field) continue;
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
      const firstEmptyTarget =
        lokasiHost.querySelector('[data-des-input]') || lokasiHost.querySelector('[data-qty-input]');
      firstEmptyTarget?.focus();
      return;
    }

    showFormError('');
    destroyPenetapanSuggestPopover();
    callbacks.onSavePenetapan(buildPayload('Done'));
  });

  container.querySelector('#pen-draft-btn')?.addEventListener('click', () => {
    showFormError('');
    destroyPenetapanSuggestPopover();
    callbacks.onSavePenetapan(buildPayload('Draft Penetapan'));
  });

  container.querySelector('#pen-back-btn')?.addEventListener('click', () => {
    destroyPenetapanSuggestPopover();
    callbacks.onBackToPenetapanList();
  });

  container.querySelector('#pen-view-generate-btn')?.addEventListener('click', () => {
    if (!existing) return;
    destroyPenetapanSuggestPopover();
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
        destroyPenetapanSuggestPopover();
        callbacks.onCancelPenetapan(existing.id);
      }
    });
  });

  renderLokasiTable();
  renderBoqCards();
}
