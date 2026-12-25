import { escapeHtml, formatNumber, formatRupiah } from '../utils/format.js';
import { iconSpan } from './icons.js';

let modalEl = null;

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
  });
  installClosedByFallback(modalEl);
  document.body.appendChild(modalEl);
  return modalEl;
}

function renderAndOpen({ title, subtitle, badgeHtml = '', bodyHtml, footerHtml = '', onMount }) {
  const dialog = getModal();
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
    <div class="modal-footer">
      ${footerHtml}
      <form method="dialog">
        <button type="submit" value="close" class="btn btn-secondary">Tutup</button>
      </form>
    </div>
  `;
  if (typeof onMount === 'function') {
    onMount(dialog);
  }
  if (!dialog.open) {
    dialog.showModal();
  }
}

export function openMitraDetailModal(mitra, onToast) {
  const badgeClass = mitra.status === 'Active' ? 'badge-ok' : 'badge-warn';
  const amandemenRows = mitra.amandemen.length
    ? mitra.amandemen
        .map(
          (amd) => `
            <tr>
              <td class="tabular-nums">AMD ${amd.ke}</td>
              <td class="tabular-nums">${escapeHtml(amd.nomor)}</td>
              <td>${escapeHtml(amd.tanggal)}</td>
            </tr>
          `
        )
        .join('')
    : `
      <tr>
        <td colspan="3" style="color:var(--ink-secondary);">Tidak ada data amandemen KHS pada file sumber.</td>
      </tr>
    `;

  renderAndOpen({
    title: mitra.nama,
    subtitle: `${mitra.jenisKontrak} - ${mitra.area}${mitra.kota ? ` (${mitra.kota})` : ''}`,
    badgeHtml: `<span class="badge ${badgeClass}">${escapeHtml(mitra.status)}</span>`,
    bodyHtml: `
      <div class="detail-grid">
        <div class="detail-field">
          <span class="detail-label">Nomor Kontrak Induk</span>
          <span class="detail-value tabular-nums">${escapeHtml(mitra.kontrak || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Tanggal Kontrak</span>
          <span class="detail-value">${escapeHtml(mitra.tanggalKontrak || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Nama Pimpinan</span>
          <span class="detail-value">${escapeHtml(mitra.pimpinan || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Jabatan Pimpinan</span>
          <span class="detail-value">${escapeHtml(mitra.jabatan || '-')}</span>
        </div>
        <div class="detail-field span-2">
          <span class="detail-label">Alamat Lengkap</span>
          <span class="detail-value">${escapeHtml(mitra.alamat || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Klasifikasi SBUJK</span>
          <span class="detail-value">${escapeHtml(mitra.klasifikasiSbujk || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Masa Akhir SBUJK</span>
          <span class="detail-value">${escapeHtml(mitra.masaAkhirSbujk || '-')}</span>
        </div>
      </div>

      <div>
        <h2 class="detail-section-title">Riwayat Amandemen KHS (${mitra.amandemen.length})</h2>
        <div class="table-region" role="region" aria-label="Riwayat Amandemen KHS" tabindex="0">
          <table class="mini-table">
            <thead>
              <tr>
                <th scope="col">Tahap</th>
                <th scope="col">Nomor Amandemen</th>
                <th scope="col">Tanggal</th>
              </tr>
            </thead>
            <tbody>${amandemenRows}</tbody>
          </table>
        </div>
      </div>
    `,
    footerHtml: mitra.kontrak
      ? `<button type="button" class="btn btn-primary" id="copy-kontrak-btn">${iconSpan('copy')}Salin No. Kontrak</button>`
      : '',
    onMount: (dialog) => {
      const copyBtn = dialog.querySelector('#copy-kontrak-btn');
      if (!copyBtn) return;
      copyBtn.addEventListener('click', async () => {
        const original = copyBtn.innerHTML;
        try {
          await navigator.clipboard.writeText(mitra.kontrak);
          copyBtn.textContent = 'No. Kontrak Tersalin';
          onToast?.(`Nomor kontrak disalin: ${mitra.kontrak}`);
        } catch {
          copyBtn.textContent = 'Gagal Menyalin';
          onToast?.(`Gagal menyalin otomatis. Nomor: ${mitra.kontrak}`);
        }
        window.setTimeout(() => {
          if (document.body.contains(copyBtn)) copyBtn.innerHTML = original;
        }, 2200);
      });
    }
  });
}

export function openKhsDetailModal({ item, activeSheet, activePaket, allSheets, paketMeta }) {
  const activePrice = item.prices[activePaket] || { material: null, jasa: null };
  const matUnit = activePrice.material ?? 0;
  const jasaUnit = activePrice.jasa ?? 0;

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

  renderAndOpen({
    title: item.designator,
    subtitle: `${activeSheet.label} - ${activePaket} (${item.jenis})`,
    badgeHtml: `<span class="badge badge-ok">${escapeHtml(item.satuan)}</span>`,
    bodyHtml: `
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
          <span class="detail-label">Jenis / Kategori</span>
          <span class="detail-value">${escapeHtml(item.jenis || '-')}</span>
        </div>
        <div class="detail-field">
          <span class="detail-label">Keterangan QA</span>
          <span class="detail-value">${escapeHtml(item.qa || '-')}</span>
        </div>
      </div>

      <section class="boq-calc-box" aria-label="Simulasi Estimasi BOQ">
        <h2 class="detail-section-title" style="margin-bottom:0;">Simulasi Estimasi BOQ (${escapeHtml(activePaket)})</h2>
        <div class="boq-calc-row">
          <label class="boq-input-label" for="boq-qty-input">
            Volume (${escapeHtml(item.satuan)})
            <input id="boq-qty-input" class="boq-qty-input" type="number" min="0" step="1" value="1" />
          </label>
          <span class="panel-meta">Harga satuan: Material ${formatRupiah(activePrice.material)} | Jasa ${formatRupiah(activePrice.jasa)}</span>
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
    onMount: (dialog) => {
      const qtyInput = dialog.querySelector('#boq-qty-input');
      const matTotalEl = dialog.querySelector('#boq-mat-total');
      const jasaTotalEl = dialog.querySelector('#boq-jasa-total');
      const grandTotalEl = dialog.querySelector('#boq-grand-total');
      if (!qtyInput) return;

      const updateTotals = () => {
        const raw = Number(qtyInput.value);
        const qty = Number.isFinite(raw) && raw >= 0 ? raw : 0;
        const mSum = matUnit * qty;
        const jSum = jasaUnit * qty;
        matTotalEl.textContent = formatRupiah(mSum);
        jasaTotalEl.textContent = formatRupiah(jSum);
        grandTotalEl.textContent = formatRupiah(mSum + jSum);
      };
      qtyInput.addEventListener('input', updateTotals);
    }
  });
}
