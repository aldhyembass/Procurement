import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatCommaNumber,
  formatDotDecimal,
  formatDotNumber,
  formatQtyDot,
  formatTanggalIndonesia,
  ordinalIndonesia,
  resolvePenetapanSignatory,
  resolveTembusanContext,
  resolveTerritoryByDate,
  terbilang,
  terbilangTitleCase
} from './nakerStore.js';
import {
  addDaysIso,
  buildKhsDesignatorIndex,
  calculateBoqRow,
  findKhsSheet,
  resolveRecordPaket,
  JAMINAN_THRESHOLD,
  PPN_RATE
} from './penetapanStore.js';
import { filterApplicableAmendments } from './penetapanPdf.js';
import { computeLopSummaries } from './kesanggupanStore.js';
import { formatOspFoId } from './ospFoIds.js';
import { formatLopDisplayName } from './ospFoValidation.js';
import {
  UNIFORM_TABLE_LINE_COLOR,
  UNIFORM_TABLE_LINE_WIDTH,
  drawJustifiedSectionBox,
  measureJustifiedSectionBox
} from './pdfJustify.js';
import {
  measureParagraphsHeight,
  renderTableWithSignature,
  stampManualPageNumbers
} from './pdfKeepTogether.js';

const MATERAI_SIG_GAP = 36;

function slugify(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function buildPesananPdfFilename(record, version = 'myta') {
  const ver = String(version || 'myta').toLowerCase() === 'manual' ? 'MANUAL' : 'MYTA';
  const id = slugify(formatOspFoId('pesanan', record?.id || record?.penetapanId || '0000')) || 'SP0000';
  const branch = slugify(record?.branch || 'Sulbagsel') || 'Sulbagsel';
  const mitra = slugify(record?.mitra || 'Mitra') || 'Mitra';
  return `Surat_Pesanan_${id}_${ver}_${branch}_${mitra}.pdf`;
}

function formatPersonTitleCase(str) {
  const raw = String(str || '').trim();
  if (!raw || raw === '-') return '-';
  return raw
    .split(/\s+/)
    .map((word) => {
      if (!word) return '';
      if (/^[A-Za-z](?:\.[A-Za-z])+\.?$/.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function drawUnderlineText(doc, text, x, y, align = 'left') {
  const w = doc.getTextWidth(text);
  let startX = x;
  if (align === 'center') startX = x - w / 2;
  else if (align === 'right') startX = x - w;
  doc.text(text, x, y, { align });
  const prevLW = doc.getLineWidth();
  doc.setLineWidth(0.32);
  doc.setDrawColor(20, 20, 20);
  doc.line(startX, y + 0.9, startX + w, y + 0.9);
  doc.setLineWidth(prevLW);
}

function drawMytaFooter(doc, pageNum, totalPages) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const lineY = pageH - 12.5;
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.28);
  doc.line(15, lineY, pageW - 15, lineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 30, 30);
  doc.text(`${pageNum} / ${totalPages}`, pageW - 15, pageH - 8.2, { align: 'right' });
}

function writeWrappedText(doc, text, x, y, maxW, lineH, bottomLimit, onPageBreak) {
  const lines = doc.splitTextToSize(text, maxW);
  let curY = y;
  for (const line of lines) {
    if (curY > bottomLimit) curY = onPageBreak();
    doc.text(line, x, curY);
    curY += lineH;
  }
  return curY;
}

function writeLabeledListItem(doc, label, text, x, hangX, y, maxW, lineH, bottomLimit, onPageBreak) {
  const lines = doc.splitTextToSize(text, maxW - (hangX - x));
  let curY = y;
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > bottomLimit) curY = onPageBreak();
    if (i === 0) doc.text(label, x, curY);
    doc.text(lines[i], hangX, curY);
    curY += lineH;
  }
  return curY;
}

function buildContext({ pesanan, kesanggupan, penetapan, mitra, khsData, nakerData }) {
  const sheet = findKhsSheet(khsData, penetapan?.khsId);
  const paket = resolveRecordPaket(penetapan, sheet);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const summary = computeLopSummaries(penetapan, khsData);
  const total = summary.total;
  const ppn = summary.ppn;
  const grandTotal = summary.grandTotal;
  const dpp = Math.round((total * 11) / 12);
  const nilaiJaminan = summary.nilaiJaminan;
  const materialSum = summary.lokasis.reduce((acc, l) => acc + l.material, 0);
  const jasaSum = summary.lokasis.reduce((acc, l) => acc + l.jasa, 0);
  const branch = penetapan?.branch || 'Makassar';
  const pesananDateIso = pesanan?.tanggalPesanan || kesanggupan?.tanggalKesanggupan || penetapan?.tanggalMulai || '';
  const territory = resolveTerritoryByDate(pesananDateIso || penetapan?.tanggalMulai || '', branch);
  const regionalLabel = territory.topValueUpper;
  const deliveryDateIso =
    pesanan?.deliveryDate ||
    addDaysIso(pesananDateIso, penetapan?.jangkaWaktu) ||
    penetapan?.tanggalAkhir ||
    '';

  const signatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: pesananDateIso || penetapan?.tanggalMulai || '',
    nilaiTotal: total,
    branch
  });
  const tembusanCtx = resolveTembusanContext({
    nakerData,
    tanggalMulai: pesananDateIso || penetapan?.tanggalMulai || '',
    isHighAuthority: signatory.isHighAuthority,
    branch
  });
  const amandemen = filterApplicableAmendments(mitra?.amandemen, pesananDateIso);

  const consolidatedMap = new Map();
  const activeLokasis = [];
  for (const lok of penetapan?.lokasi || []) {
    if (!String(lok?.wbs || '').trim()) continue;
    const lopIdx = activeLokasis.length;
    const rowDetails = [];
    let matLoc = 0;
    let jasaLoc = 0;
    for (const rawRow of lok.boq || []) {
      const des = String(rawRow.designator || '').trim();
      if (!des) continue;
      const key = des.toUpperCase();
      const khsItem = khsIndex.get(key) || null;
      const c = calculateBoqRow(rawRow, khsIndex, paket);
      const matTotal = c.effectiveMaterial !== null ? Math.round(c.effectiveMaterial * c.qty) : 0;
      const jasaTotal = c.effectiveJasa !== null ? Math.round(c.effectiveJasa * c.qty) : 0;
      matLoc += matTotal;
      jasaLoc += jasaTotal;
      rowDetails.push({
        designator: c.designator || des,
        uraian: c.uraian || '-',
        satuan: c.satuan || '-',
        hargaMat: c.effectiveMaterial || 0,
        hargaJasa: c.effectiveJasa || 0,
        qty: c.qty,
        totalMat: matTotal,
        totalJasa: jasaTotal,
        total: matTotal + jasaTotal
      });
      const modeFlag = c.effectiveMaterial !== null && c.effectiveMaterial > 0 ? 'M' : 'J';
      const consKey = `${(c.designator || des).toUpperCase()}::${modeFlag}`;
      if (!consolidatedMap.has(consKey)) {
        const khsRef = khsItem || khsIndex.get((c.designator || des).toUpperCase()) || null;
        consolidatedMap.set(consKey, {
          designator: c.designator || des,
          uraian: c.uraian || '-',
          satuan: c.satuan || '-',
          kategori: (khsRef?.kategori || 'KABEL & PENYAMBUNGAN').toUpperCase(),
          hargaMat: c.effectiveMaterial || 0,
          hargaJasa: c.effectiveJasa || 0,
          qtyByLop: {},
          totalQty: 0
        });
      }
      const entry = consolidatedMap.get(consKey);
      if (c.effectiveMaterial && !entry.hargaMat) entry.hargaMat = c.effectiveMaterial;
      if (c.effectiveJasa && !entry.hargaJasa) entry.hargaJasa = c.effectiveJasa;
      entry.qtyByLop[lopIdx] = (entry.qtyByLop[lopIdx] || 0) + c.qty;
      entry.totalQty += c.qty;
    }
    activeLokasis.push({
      lopIdx,
      wbs: lok.wbs,
      pid: lok.pid || '-',
      namaLop: formatLopDisplayName(lok.namaLop, lok.siteId),
      siteId: String(lok.siteId || '').trim(),
      material: matLoc,
      jasa: jasaLoc,
      total: matLoc + jasaLoc,
      rows: rowDetails
    });
  }

  return {
    pesanan: pesanan || {},
    kesanggupan: kesanggupan || {},
    penetapan: penetapan || {},
    mitra: mitra || {
      nama: penetapan?.mitra || '-',
      pimpinan: '-',
      jabatan: 'DIREKTUR',
      kontrak: '-',
      tanggalKontrak: '-',
      amandemen: []
    },
    paket,
    sheet,
    summary,
    activeLokasis,
    consolidatedItems: [...consolidatedMap.values()],
    materialSum,
    jasaSum,
    total,
    dpp,
    ppn,
    grandTotal,
    nilaiJaminan,
    requiresJaminan: total > JAMINAN_THRESHOLD,
    branch,
    territory,
    regionalLabel,
    nomorPesanan: pesanan?.nomorPesanan || pesanan?.poId || '-',
    tanggalPesananId: formatTanggalIndonesia(pesananDateIso),
    deliveryDateId: formatTanggalIndonesia(deliveryDateIso),
    nomorPenetapan: penetapan?.nomorSurat || '-',
    tanggalPenetapanId: formatTanggalIndonesia(penetapan?.tanggalMulai),
    nomorKesanggupan: kesanggupan?.nomorKesanggupan || '-',
    tanggalKesanggupanId: formatTanggalIndonesia(kesanggupan?.tanggalKesanggupan),
    jangkaWaktu: Number(penetapan?.jangkaWaktu) || 0,
    namaPekerjaan: String(penetapan?.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO').trim(),
    signatory,
    sharedServiceUnit: tembusanCtx.sharedServiceUnit,
    amandemen,
    mitraNamaUpper: String(mitra?.nama || penetapan?.mitra || '-').toUpperCase(),
    mitraPimpinanUpper: String(mitra?.pimpinan || '-').toUpperCase(),
    mitraPimpinanTitle: formatPersonTitleCase(mitra?.pimpinan || '-'),
    mitraJabatanUpper: String(mitra?.jabatan || 'DIREKTUR').toUpperCase(),
    mitraJabatanTitle: formatPersonTitleCase(mitra?.jabatan || 'DIREKTUR'),
    polaPekerjaan:
      materialSum > 0 && jasaSum > 0
        ? 'Pengadaan barang dan jasa'
        : materialSum > 0
          ? 'Pengadaan barang'
          : 'Pengadaan jasa'
  };
}

function drawDualSignatures(doc, y, leftLabel, leftName, leftRole, rightLabel, rightName, rightRole, leftX, rightX, sigGap = 25, maxColW = 78) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 15, 15);
  const leftLabelLines = doc.splitTextToSize(String(leftLabel || ''), maxColW);
  const rightLabelLines = doc.splitTextToSize(String(rightLabel || ''), maxColW);
  leftLabelLines.forEach((line, i) => doc.text(line, leftX, y + i * 3.8, { align: 'center' }));
  rightLabelLines.forEach((line, i) => doc.text(line, rightX, y + i * 3.8, { align: 'center' }));
  const labelHeight = Math.max(leftLabelLines.length, rightLabelLines.length) * 3.8;
  const sigY = y + Math.max(0, labelHeight - 3.8) + sigGap;
  drawUnderlineText(doc, leftName, leftX, sigY, 'center');
  drawUnderlineText(doc, rightName, rightX, sigY, 'center');
  const leftRoleLines = doc.splitTextToSize(String(leftRole || ''), maxColW);
  const rightRoleLines = doc.splitTextToSize(String(rightRole || ''), maxColW);
  leftRoleLines.forEach((line, i) => doc.text(line, leftX, sigY + 4.3 + i * 3.8, { align: 'center' }));
  rightRoleLines.forEach((line, i) => doc.text(line, rightX, sigY + 4.3 + i * 3.8, { align: 'center' }));
}

function buildPesananManualPdf(ctx, options = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const left = 14;
  const maxW = pageW - left * 2;
  const bottomLimit = 278;

  const newPortrait = () => {
    doc.addPage('a4', 'portrait');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(15, 15, 15);
    return 18;
  };

  const sectionBand = (label, yPos) => {
    if (yPos + 10 > bottomLimit) yPos = newPortrait();
    doc.setFillColor(220, 227, 236);
    doc.rect(left, yPos, maxW, 5.6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 15, 15);
    doc.text(label, pageW / 2, yPos + 4.0, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    return yPos + 9.2;
  };

  let y = 18;
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.text('SURAT PESANAN', pageW / 2, y, { align: 'center' });
  y += 4.8;
  doc.text('PERJANJIAN KERJA SAMA KONTRAK HARGA SATUAN (KHS)', pageW / 2, y, { align: 'center' });
  y += 4.8;
  doc.text('PEKERJAAN PENGADAAN DAN/ATAU PEMASANGAN OUTSIDE PLANT FIBER OPTIK (OSP-FO)', pageW / 2, y, { align: 'center' });
  y += 9;

  doc.setFontSize(8.7);
  const metaRows = [
    ['PEKERJAAN', ctx.namaPekerjaan],
    [ctx.territory.topLabelUpper, ctx.territory.topValueUpper],
    [ctx.territory.subLabelUpper, ctx.branch]
  ];
  for (const [label, val] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(label, left, y);
    doc.text(':', left + 47, y);
    const lines = doc.splitTextToSize(String(val || '-'), maxW - 51);
    lines.forEach((line, idx) => {
      if (y > bottomLimit) y = newPortrait();
      doc.text(line, left + 51, y);
      if (idx < lines.length - 1) y += 4.1;
    });
    y += 4.4;
  }

  y += 4;
  y = sectionBand('I. ADMINISTRASI', y);
  const adminRows = [
    ['1. Nomor Surat Pesanan', ctx.nomorPesanan],
    ['2. Tanggal Surat Pesanan', ctx.tanggalPesananId],
    ['3. Pelaksana Pekerjaan', `${ctx.mitraNamaUpper} selanjutnya disebut MITRA`]
  ];
  for (const [lbl, val] of adminRows) {
    doc.text(lbl, left, y);
    doc.text(':', left + 52, y);
    doc.text(String(val || '-'), left + 56, y);
    y += 4.5;
  }

  y += 2;
  y = sectionBand('II. SYARAT-SYARAT DAN KETENTUAN UMUM', y);
  y = writeLabeledListItem(
    doc,
    'a.',
    `Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor: ${ctx.mitra.kontrak || '-'} Tanggal ${ctx.mitra.tanggalKontrak || '-'}, antara PT. TELKOM AKSES dengan MITRA.`,
    left,
    left + 10,
    y,
    maxW,
    4.2,
    bottomLimit,
    newPortrait
  );
  y += 0.6;
  ctx.amandemen.forEach((amd, idx) => {
    const num = Number(amd.ke) > 0 ? Number(amd.ke) : idx + 1;
    y = writeLabeledListItem(
      doc,
      `a.${num}`,
      `Amandemen Kontrak Harga Satuan (KHS) ${num}, Nomor : ${amd.nomor || '-'}, Tanggal ${amd.tanggal || '-'} Pelaksana Pekerjaan Pengadaan dan Pemasangan Outside Plant Fiber Optik (OSP-FO) antara PT. TELKOM AKSES dan ${ctx.mitraNamaUpper}`,
      left,
      left + 10,
      y,
      maxW,
      4.2,
      bottomLimit,
      newPortrait
    );
    y += 0.5;
  });
  y = writeLabeledListItem(
    doc,
    'b.',
    `Surat Penetapan dari PT. TELKOM AKSES, Nomor: ${ctx.nomorPenetapan}, tanggal ${ctx.tanggalPenetapanId}`,
    left,
    left + 10,
    y,
    maxW,
    4.2,
    bottomLimit,
    newPortrait
  );
  y += 0.5;
  y = writeLabeledListItem(
    doc,
    'c.',
    `Surat Pernyataan Kesanggupan dari MITRA, Nomor: ${ctx.nomorKesanggupan}, tanggal ${ctx.tanggalKesanggupanId}`,
    left,
    left + 10,
    y,
    maxW,
    4.2,
    bottomLimit,
    newPortrait
  );
  y += 0.5;
  y = writeLabeledListItem(
    doc,
    'd.',
    'Setiap perubahan terhadap ketentuan dalam Surat Pesanan ini akan dibuat dalam Berita Acara Perubahan dan pada akhir Jangka Waktu Penyelesaian Pekerjaan akan dilakukan perhitungan nilai akhir pelaksanaan Pekerjaan yang dituangkan dalam Berita Acara Rekonsiliasi.',
    left,
    left + 10,
    y,
    maxW,
    4.2,
    bottomLimit,
    newPortrait
  );
  y += 0.5;
  y = writeLabeledListItem(
    doc,
    'e.',
    'Lampiran-lampiran dalam Surat Pesanan ini merupakan bagian yang tidak terpisahkan dari Surat Pesanan ini.',
    left,
    left + 10,
    y,
    maxW,
    4.2,
    bottomLimit,
    newPortrait
  );

  y += 3;
  y = sectionBand('III. KOMERSIAL DAN TEKNIK', y);
  doc.setFont('helvetica', 'bold');
  doc.text('1.   Lingkup Pekerjaan', left, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  y = writeLabeledListItem(
    doc,
    'a.',
    `Lingkup Pekerjaan dalam Surat Pesanan ini adalah Pekerjaan ${ctx.namaPekerjaan}`,
    left + 4,
    left + 10,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );
  y = writeLabeledListItem(
    doc,
    'b.',
    'Lingkup Pekerjaan, Spesifikasi Teknis dan volume Pekerjaan/Bill of Quantity (BoQ) sebagaimana dimaksud dalam Lampiran-I Surat Pesanan ini.',
    left + 4,
    left + 10,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );
  y = writeLabeledListItem(
    doc,
    'c.',
    'Detail spesifikasi teknis, List of Material, protokol uji terima sebagaimana dimaksud dalam Perjanjian Kerja Sama.',
    left + 4,
    left + 10,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );

  y += 2;
  doc.setFont('helvetica', 'bold');
  doc.text('2.   Nilai Surat Pesanan', left, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  y = writeLabeledListItem(
    doc,
    'a.',
    `Harga borongan berdasarkan Surat Pesanan ini adalah sebesar Rp. ${formatDotNumber(ctx.total)} (${terbilangTitleCase(ctx.total)} Rupiah) belum termasuk PPn, atau sebesar Rp. ${formatDotNumber(ctx.grandTotal)} (${terbilangTitleCase(ctx.grandTotal)} Rupiah) sudah termasuk PPn dan pajak-pajak serta bea-bea lainnya sesuai ketentuan yang berlaku.`,
    left + 4,
    left + 10,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );
  y = writeLabeledListItem(
    doc,
    'b.',
    `Adapun rincian Harga Borongan tersebut dengan pola pekerjaan (${ctx.polaPekerjaan}) adalah sebagai berikut:`,
    left + 4,
    left + 10,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );

  if (y + 36 > bottomLimit) {
    y = newPortrait();
  }
  autoTable(doc, {
    startY: y + 1,
    margin: { left, right: left },
    theme: 'grid',
    head: [['Deskripsi', 'Jumlah (Rp)']],
    body: [
      ['Material', `${formatDotNumber(ctx.materialSum)},00`],
      ['Jasa', `${formatDotNumber(ctx.jasaSum)},00`],
      ['Total', `${formatDotNumber(ctx.total)},00`],
      ['PPn', `${formatDotNumber(ctx.ppn)},00`],
      ['Grand Total', `${formatDotNumber(ctx.grandTotal)},00`]
    ],
    tableLineColor: UNIFORM_TABLE_LINE_COLOR,
    tableLineWidth: UNIFORM_TABLE_LINE_WIDTH,
    styles: {
      font: 'helvetica',
      fontSize: 8.4,
      cellPadding: { top: 1.5, right: 3, bottom: 1.5, left: 3 },
      textColor: [15, 15, 15],
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    headStyles: {
      fillColor: [232, 232, 232],
      textColor: [15, 15, 15],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: maxW * 0.52 },
      1: { halign: 'right', cellWidth: maxW * 0.48 }
    },
    didParseCell: (data) => {
      if (data.section === 'body' && (data.row.index === 2 || data.row.index === 4)) {
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  y = doc.lastAutoTable.finalY + 5;
  if (y + 20 > bottomLimit) y = newPortrait();
  doc.setFont('helvetica', 'bold');
  doc.text('3.   Jangka Waktu Penyelesaian Pekerjaan', left, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  y = writeWrappedText(
    doc,
    `Jangka Waktu Penyelesaian Pekerjaan untuk melaksanakan Pekerjaan berdasarkan Surat Pesanan ini adalah selama ${ctx.jangkaWaktu} hari kalender terhitung sejak tanggal ${ctx.tanggalPesananId} sampai dengan tanggal ${ctx.deliveryDateId}.`,
    left + 4,
    y,
    maxW - 4,
    4.2,
    bottomLimit,
    newPortrait
  );

  if (ctx.requiresJaminan) {
    y += 3;
    if (y + 22 > bottomLimit) y = newPortrait();
    doc.setFont('helvetica', 'bold');
    doc.text('4.   Jaminan Pelaksanaan', left, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    y = writeWrappedText(
      doc,
      `Menyerahkan Jaminan Pelaksanaan (Performance Bond) dalam waktu paling lambat 14 (empat belas) hari kalender setelah Surat Pesanan ditandatangani, berupa Jaminan Bank dari Bank Pemerintah atau Bank Swasta Nasional atau Bank Swasta Asing atau Surety Bond yang diterbitkan oleh Perusahaan Asuransi yang dapat diterima PT. TELKOM AKSES sebesar 5% dari total harga borongan sudah termasuk PPn atau sebesar Rp. ${formatDotNumber(ctx.nilaiJaminan)} (${terbilangTitleCase(ctx.nilaiJaminan)} Rupiah) kepada unit ${ctx.sharedServiceUnit}.`,
      left + 4,
      y,
      maxW - 4,
      4.2,
      bottomLimit,
      newPortrait
    );
  }

  y += 4;
  if (y + 88 > bottomLimit) y = newPortrait();
  y = sectionBand('IV. KETENTUAN LAIN', y);
  y = writeWrappedText(
    doc,
    'Dalam menyelesaikan Pekerjaan sebagaimana dimaksud Surat Pesanan ini, Pengawasan Pelaksanaan Pekerjaan sampai dengan penerimaan pekerjaan dengan ketentuan sebagai berikut:',
    left,
    y,
    maxW,
    4.3,
    bottomLimit,
    newPortrait
  );
  y += 1.5;
  const prov = [
    'Pengawasan Pelaksanaan Pekerjaan dilakukan oleh PT. TELKOM AKSES cq. Pengawas Pelaksana (Waslak).',
    `Pengawas Pelaksana (Waslak) PT. TELKOM AKSES menunjuk dan menetapkan Tim Uji Terima yang diberi tugas untuk melakukan uji terima atas Pekerjaan ${ctx.mitraNamaUpper}.`,
    `Berita Acara Uji Terima (BAUT) ditandatangani oleh PT. TELKOM AKSES cq. Tim Uji Terima, Pengawas Pelaksana (Waslak) dan ${ctx.mitraNamaUpper}.`,
    `Berita Acara Serah Terima Pertama (BAST-I) ditandatangani oleh PT. TELKOM AKSES cq. Pejabat Sesuai Kewenangannya dan ${ctx.mitraNamaUpper}.`,
    `Berita Acara Serah Terima Kedua (BAST-II) ditandatangani oleh PT. TELKOM AKSES cq. Pejabat Sesuai Kewenangannya dan ${ctx.mitraNamaUpper}.`
  ];
  prov.forEach((p, idx) => {
    y = writeLabeledListItem(doc, `${String.fromCharCode(97 + idx)}.`, p, left, left + 10, y, maxW, 4.2, bottomLimit, newPortrait);
    y += 0.6;
  });
  const manualClosingParas = [
    'Ketentuan ini merupakan tambahan dari ketentuan dalam Surat Penetapan, dan hanya berlaku khusus untuk Surat Pesanan ini.',
    'Surat Pesanan ini dibuat dalam rangkap 2 (dua) ASLI masing-masing sama bunyinya di atas kertas bermaterai cukup serta mempunyai kekuatan hukum yang sama setelah ditandatanganinya oleh kedua belah pihak dan merupakan bagian yang tidak terpisahkan dari Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO).',
    'Demikian Surat Pesanan ini dibuat dengan itikad baik dan telah disepakati oleh Para Pihak.'
  ];
  const manualClosingH = measureParagraphsHeight(doc, manualClosingParas, maxW, 4.2, 1.2) + 8 + 48;
  if (y + manualClosingH > bottomLimit) {
    y = newPortrait();
  } else {
    y += 2;
  }
  manualClosingParas.forEach((p, idx) => {
    y = writeWrappedText(doc, p, left, y, maxW, 4.2, bottomLimit, newPortrait);
    if (idx < manualClosingParas.length - 1) y += 1.2;
  });

  y += 8;
  drawDualSignatures(
    doc,
    y,
    'PT. TELKOM AKSES',
    String(ctx.signatory.nama || '').toUpperCase(),
    String(ctx.signatory.jabatan || '').toUpperCase(),
    ctx.mitraNamaUpper,
    ctx.mitraPimpinanUpper,
    ctx.mitraJabatanUpper,
    left + 38,
    pageW - left - 42,
    MATERAI_SIG_GAP
  );

  // Group consolidated items by KHS category so red category bands match PESANAN_-_MANUAL.pdf.
  const groupedCats = new Map();
  for (const it of [...ctx.consolidatedItems].sort((a, b) => a.designator.localeCompare(b.designator))) {
    const cat = it.kategori || 'KABEL & PENYAMBUNGAN';
    if (!groupedCats.has(cat)) groupedCats.set(cat, []);
    groupedCats.get(cat).push(it);
  }

  // Matrix BOQ attachments: portrait (3 LOPs/page) or landscape (5 LOPs/page).
  const usePortraitMatrix = String(options.boqOrientation || 'portrait').toLowerCase() !== 'landscape';
  const matrixOrientation = usePortraitMatrix ? 'portrait' : 'landscape';
  const maxLopsPerSheet = usePortraitMatrix ? 3 : 5;
  const chunks = [];
  for (let i = 0; i < ctx.activeLokasis.length; i += maxLopsPerSheet) {
    chunks.push(ctx.activeLokasis.slice(i, i + maxLopsPerSheet));
  }
  if (!chunks.length) chunks.push([]);

  const yellow = [255, 255, 0];
  const blue = [155, 194, 230];
  const white = [255, 255, 255];

  chunks.forEach((chunk, chunkIdx) => {
    doc.addPage('a4', matrixOrientation);
    const mPageW = doc.internal.pageSize.getWidth();
    const mLeft = 12;
    const mMaxW = mPageW - mLeft * 2;
    const mBottomLimit = usePortraitMatrix ? 283 : 196;
    const isLast = chunkIdx === chunks.length - 1;
    let ly = 14;
    doc.setTextColor(15, 15, 15);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.0);
    doc.text('LAMPIRAN SURAT PESANAN', mLeft, ly);
    ly += 3.9;
    const projLines = doc.splitTextToSize(String(ctx.namaPekerjaan || '-'), mMaxW - 30);
    doc.text('PROJECT', mLeft, ly);
    doc.text(':', mLeft + 26, ly);
    projLines.forEach((pl) => {
      doc.text(pl, mLeft + 29, ly);
      ly += 3.5;
    });
    doc.text('MITRA', mLeft, ly);
    doc.text(':', mLeft + 26, ly);
    doc.text(ctx.mitraNamaUpper, mLeft + 29, ly);
    ly += 3.5;
    doc.text('NO. S PESANAN', mLeft, ly);
    doc.text(':', mLeft + 26, ly);
    doc.text(`${ctx.nomorPesanan}  ${ctx.tanggalPesananId}`, mLeft + 29, ly);
    ly += 3.4;

    const hLine = {
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    };
    const headRows = [
      // Floating LOP index row sitting transparently above the bordered header table.
      [
        {
          content: '',
          colSpan: 6,
          styles: { fillColor: false, lineWidth: 0, cellPadding: { top: 0, bottom: 0.6, left: 0, right: 0 } }
        },
        ...chunk.map((_, i) => ({
          content: String(chunkIdx * maxLopsPerSheet + i + 1),
          styles: {
            fillColor: false,
            textColor: [15, 15, 15],
            fontStyle: 'bold',
            fontSize: usePortraitMatrix ? 6.2 : 6.6,
            halign: 'center',
            valign: 'bottom',
            lineWidth: 0,
            cellPadding: { top: 0, bottom: 0.6, left: 0.5, right: 0.5 }
          }
        })),
        ...(isLast ? [{ content: '', styles: { fillColor: false, lineWidth: 0, cellPadding: 0 } }] : [])
      ],
      // Bordered row 1: left headers spanning 5 rows + blue row 1 (Nama LOP).
      [
        { content: 'NO', rowSpan: 5, styles: { fillColor: yellow, ...hLine } },
        { content: 'DESIGNATOR', rowSpan: 5, styles: { fillColor: yellow, ...hLine } },
        { content: 'URAIAN PEKERJAAN', rowSpan: 5, styles: { fillColor: yellow, ...hLine } },
        { content: 'SATUAN', rowSpan: 5, styles: { fillColor: yellow, ...hLine } },
        { content: 'Harga Satuan', colSpan: 2, styles: { fillColor: yellow, ...hLine } },
        ...chunk.map((l) => ({
          content: String(l.namaLop || '-'),
          styles: { fillColor: blue, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.3, halign: 'center', valign: 'middle', ...hLine }
        })),
        ...(isLast ? [{ content: 'JUMLAH', rowSpan: 5, styles: { fillColor: yellow, ...hLine } }] : [])
      ],
      // Bordered row 2: Paket label spanning 3 rows + blue row 2 (Branch/STO unit).
      [
        { content: ctx.paket.replace('-', ' '), colSpan: 2, rowSpan: 3, styles: { fillColor: yellow, ...hLine } },
        ...chunk.map(() => ({
          content: ctx.branch.toUpperCase(),
          styles: { fillColor: blue, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.3, halign: 'center', valign: 'middle', ...hLine }
        }))
      ],
      // Bordered row 3: blue row 3 (PID).
      chunk.map((l) => ({
        content: String(l.pid && l.pid !== '-' ? l.pid : l.namaLop || '-'),
        styles: { fillColor: blue, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.2, halign: 'center', valign: 'middle', ...hLine }
      })),
      // Bordered row 4: blue row 4 (WBS).
      chunk.map((l) => ({
        content: String(l.wbs || '-'),
        styles: { fillColor: blue, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.2, halign: 'center', valign: 'middle', ...hLine }
      })),
      // Bordered row 5: Material | Jasa + yellow SP aligned under each LOP.
      [
        { content: 'Material', styles: { fillColor: yellow, ...hLine } },
        { content: 'Jasa', styles: { fillColor: yellow, ...hLine } },
        ...chunk.map(() => ({ content: 'SP', styles: { fillColor: yellow, ...hLine } }))
      ]
    ];

    const colSpanAll = 6 + chunk.length + (isLast ? 1 : 0);
    const contentRows = [];
    let catIdx = 0;
    let seq = 1;
    for (const [, items] of groupedCats.entries()) {
      for (const it of items) {
        const row = [
          { content: String(seq), styles: { halign: 'center' } },
          it.designator,
          it.uraian,
          { content: it.satuan, styles: { halign: 'center' } },
          { content: it.hargaMat ? formatDotNumber(it.hargaMat) : '-', styles: { halign: 'right' } },
          { content: it.hargaJasa ? formatDotNumber(it.hargaJasa) : '-', styles: { halign: 'right' } }
        ];
        chunk.forEach((lok) => {
          const q = it.qtyByLop[lok.lopIdx] || 0;
          row.push({ content: q > 0 ? formatQtyDot(q) : '-', styles: { halign: 'right' } });
        });
        if (isLast) row.push({ content: formatDotDecimal(it.totalQty, 2), styles: { halign: 'right' } });
        contentRows.push(row);
        seq += 1;
      }
    }

    const makeTotalRow = (label, vals, isGrand = false) => [
      '',
      '',
      '',
      '',
      {
        content: label,
        colSpan: 2,
        styles: { fontStyle: 'bold', halign: 'left', fillColor: isGrand ? yellow : white }
      },
      ...vals.map((v) => ({
        content: v,
        styles: { fontStyle: 'bold', halign: 'right', fillColor: isGrand ? yellow : white }
      }))
    ];

    const summaryRows = [
      makeTotalRow('Material', [
        ...chunk.map((l) => `${formatDotNumber(l.material)},00`),
        ...(isLast ? [formatDotNumber(ctx.materialSum)] : [])
      ]),
      makeTotalRow('Jasa', [
        ...chunk.map((l) => `${formatDotNumber(l.jasa)},00`),
        ...(isLast ? [formatDotNumber(ctx.jasaSum)] : [])
      ]),
      makeTotalRow('Total', [
        ...chunk.map((l) => `${formatDotNumber(l.total)},00`),
        ...(isLast ? [formatDotNumber(ctx.total)] : [])
      ]),
      makeTotalRow('PPn', [
        ...chunk.map(() => ''),
        ...(isLast ? [formatDotNumber(ctx.ppn)] : [])
      ]),
      makeTotalRow(
        'Grand Total (Rp.)',
        [
          ...chunk.map(() => ''),
          ...(isLast ? [formatDotNumber(ctx.grandTotal)] : [])
        ],
        true
      )
    ];

    const noW = usePortraitMatrix ? 7 : 8;
    const desW = usePortraitMatrix ? 22 : 28;
    const satW = usePortraitMatrix ? 12 : 13;
    const matW = usePortraitMatrix ? 15 : 17;
    const jasaW = usePortraitMatrix ? 15 : 17;
    const jmlW = isLast ? (usePortraitMatrix ? 17 : 20) : 0;
    const fixedNoUraian = noW + desW + satW + matW + jasaW + jmlW;
    const minUraian = usePortraitMatrix ? 36 : 50;
    let perLopW = usePortraitMatrix
      ? (chunk.length <= 1 ? 26 : chunk.length === 2 ? 20 : 16.5)
      : (chunk.length <= 2 ? 26 : chunk.length === 3 ? 23 : chunk.length === 4 ? 21 : 19);
    if (chunk.length > 0 && fixedNoUraian + minUraian + perLopW * chunk.length > mMaxW) {
      perLopW = Number(((mMaxW - fixedNoUraian - minUraian) / chunk.length).toFixed(2));
    }
    const uraianW = Number((mMaxW - fixedNoUraian - perLopW * chunk.length).toFixed(2));
    const colStyles = {
      0: { cellWidth: noW, halign: 'center' },
      1: { cellWidth: desW },
      2: { cellWidth: uraianW },
      3: { cellWidth: satW, halign: 'center' },
      4: { cellWidth: matW, halign: 'right' },
      5: { cellWidth: jasaW, halign: 'right' }
    };
    chunk.forEach((_, i) => {
      colStyles[6 + i] = { cellWidth: perLopW, halign: 'right' };
    });
    if (isLast) colStyles[6 + chunk.length] = { cellWidth: jmlW, halign: 'right' };

    const matrixTableOpts = {
      margin: { top: 12, bottom: 14, left: mLeft, right: mLeft },
      theme: 'grid',
      tableLineWidth: 0,
      styles: {
        font: 'helvetica',
        fontSize: usePortraitMatrix ? 5.7 : 6.3,
        cellPadding: usePortraitMatrix ? 0.95 : 1.15,
        textColor: [15, 15, 15],
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH,
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: yellow,
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH
      },
      columnStyles: colStyles,
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    };

    if (isLast) {
      const sigLeftX = mLeft + (usePortraitMatrix ? 38 : 62);
      const sigRightX = mPageW - mLeft - (usePortraitMatrix ? 42 : 66);
      renderTableWithSignature(doc, {
        orientation: matrixOrientation,
        startY: ly,
        continuationStartY: 16,
        pageBottomLimit: mBottomLimit,
        head: headRows,
        contentRows,
        summaryRows,
        isCategoryRow: (r) => Array.isArray(r) && r.length === 2 && Number(r[1]?.colSpan) > 1,
        tableOptions: matrixTableOpts,
        normalSigGap: 7,
        normalSigHeight: 38,
        compactSigGap: 4.5,
        compactSigHeight: 31,
        drawSignature: (targetDoc, sigStartY, { compact }) => {
          let sy = sigStartY;
          targetDoc.setFont('helvetica', 'normal');
          targetDoc.setFontSize(8.2);
          targetDoc.text(`${ctx.branch}, ${ctx.tanggalPesananId}`, sigRightX, sy, { align: 'center' });
          sy += 4.5;
          drawDualSignatures(
            targetDoc,
            sy,
            'PT. TELKOM AKSES',
            String(ctx.signatory.nama || '').toUpperCase(),
            String(ctx.signatory.jabatan || '').toUpperCase(),
            ctx.mitraNamaUpper,
            ctx.mitraPimpinanUpper,
            ctx.mitraJabatanUpper,
            sigLeftX,
            sigRightX,
            compact ? 19 : 25
          );
        }
      });
    } else {
      autoTable(doc, {
        ...matrixTableOpts,
        startY: ly,
        head: headRows,
        body: [...contentRows, ...summaryRows]
      });
    }
  });

  stampManualPageNumbers(doc, { marginRight: 14, bottomOffset: 6.5, fontSize: 8 });
  return { doc, boqOrientation: matrixOrientation };
}

function buildPesananMytaPdf(ctx) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const left = 14;
  const maxW = pageW - left * 2;
  const bottomLimit = 272;

  const newPortrait = () => {
    doc.addPage('a4', 'portrait');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.7);
    doc.setTextColor(15, 15, 15);
    return 18;
  };

  let y = 18;
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('SURAT PESANAN', pageW / 2, y, { align: 'center' });
  y += 4.6;
  doc.text('PERJANJIAN KERJA SAMA KONTRAK HARGA SATUAN (KHS)', pageW / 2, y, { align: 'center' });
  y += 4.6;
  doc.text('PEKERJAAN PENGADAAN DAN/ATAU PEMASANGAN', pageW / 2, y, { align: 'center' });
  y += 4.6;
  doc.text('OUTSIDE PLANT FIBER OPTIK (OSP-FO)', pageW / 2, y, { align: 'center' });
  y += 8.5;

  doc.setFontSize(8.7);
  for (const [label, val] of [
    ['Pekerjaan', ctx.namaPekerjaan],
    [ctx.territory.topLabel, ctx.territory.topValueUpper],
    [ctx.territory.subLabel, ctx.branch]
  ]) {
    doc.setFont('helvetica', 'bold');
    doc.text(label, left, y);
    doc.text(':', left + 32, y);
    const lines = doc.splitTextToSize(String(val || '-'), maxW - 36);
    lines.forEach((line, idx) => {
      doc.text(line, left + 36, y);
      if (idx < lines.length - 1) y += 4.1;
    });
    y += 4.4;
  }

  y += 3;
  autoTable(doc, {
    startY: y,
    margin: { left, right: left },
    theme: 'grid',
    tableLineColor: UNIFORM_TABLE_LINE_COLOR,
    tableLineWidth: UNIFORM_TABLE_LINE_WIDTH,
    head: [['I. ADMINISTRASI']],
    body: [
      [
        `1. Nomor Surat Pesanan    :  ${ctx.nomorPesanan}\n` +
        `2. Tanggal Penerbitan      :  ${ctx.tanggalPesananId}\n` +
        `3. Pelaksana Pekerjaan     :  ${ctx.mitraNamaUpper} selanjutnya disebut "MITRA"`
      ]
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.6,
      textColor: [15, 15, 15],
      cellPadding: 3,
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 15, 15],
      halign: 'center',
      fontStyle: 'bold',
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    }
  });

  const iiBlocks = [
    {
      prefix: 'a.',
      text: `Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor : ${ctx.mitra.kontrak || '-'} tanggal ${ctx.mitra.tanggalKontrak || '-'} antara PT. Telkom Akses dan ${ctx.mitraNamaUpper}.`
    }
  ];
  ctx.amandemen.forEach((amd, idx) => {
    const num = Number(amd.ke) > 0 ? Number(amd.ke) : idx + 1;
    iiBlocks.push({
      prefix: `${String.fromCharCode(98 + idx)}.`,
      text: `Amandemen ${ordinalIndonesia(num)} Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor : ${amd.nomor || '-'} tanggal ${amd.tanggal || '-'} antara PT. Telkom Akses dan ${ctx.mitraNamaUpper}.`
    });
  });
  let charCode = 98 + ctx.amandemen.length;
  iiBlocks.push({
    prefix: `${String.fromCharCode(charCode++)}.`,
    text: `Surat Penetapan Nomor : ${ctx.nomorPenetapan}, tanggal ${ctx.tanggalPenetapanId} perihal Penetapan Pekerjaan ${ctx.namaPekerjaan}`
  });
  iiBlocks.push({
    prefix: `${String.fromCharCode(charCode++)}.`,
    text: `Surat Pernyataan Kesanggupan MITRA No : ${ctx.nomorKesanggupan}, tanggal ${ctx.tanggalKesanggupanId}`
  });
  iiBlocks.push({
    prefix: `${String.fromCharCode(charCode++)}.`,
    text: 'Setiap perubahan terhadap ketentuan dalam Surat Pesanan ini akan dibuat Berita Acara, dan pada akhir jangka waktu penyelesaian pekerjaan akan dirangkum ke dalam Berita Acara Rekonsiliasi Akhir yang ditandatangani Para Pihak dan berlaku mengikat serta merupakan bagian tak terpisahkan dengan Surat Pesanan ini.'
  });
  iiBlocks.push({
    prefix: `${String.fromCharCode(charCode++)}.`,
    text: 'Lampiran-lampiran dalam Surat Pesanan ini merupakan bagian yang tidak terpisahkan dari Surat Pesanan ini.'
  });

  y = drawJustifiedSectionBox({
    doc,
    x: left,
    y: doc.lastAutoTable.finalY + 3,
    width: maxW,
    bottomLimit,
    onPageBreak: newPortrait,
    headerTitle: 'II. SYARAT SYARAT DAN KETENTUAN UMUM',
    rows: [{ type: 'body', blocks: iiBlocks, padY: 2.6 }],
    fontSize: 8.3,
    lineH: 3.65,
    padX: 3.0
  });

  const iiiRows = [
    { type: 'subhead', text: '1. Lingkup Pekerjaan' },
    {
      type: 'body',
      padY: 2.3,
      blocks: [
        {
          prefix: 'a.',
          text: `Lingkup Pekerjaan berdasarkan Surat Pesanan ini adalah ${ctx.namaPekerjaan}`
        },
        {
          prefix: 'b.',
          text: 'Lingkup Pekerjaan, Spesifikasi Teknis dan volume Pekerjaan/Bill of Quantity (BoQ) sebagaimana dimaksud dalam Lampiran-I Surat Pesanan ini.'
        },
        {
          prefix: 'c.',
          text: 'Detail spesifikasi teknis, List of Material, protokol uji terima sebagaimana tercantum pada Lampiran Perjanjian.'
        }
      ]
    },
    { type: 'subhead', text: '2. Nilai Surat Pesanan' },
    {
      type: 'body',
      padY: 2.3,
      blocks: [
        {
          prefix: 'a.',
          text: `Harga borongan berdasarkan Surat Pesanan ini adalah sebesar Rp ${formatDotNumber(ctx.grandTotal)},00 (${terbilang(ctx.grandTotal)} rupiah) sudah termasuk PPN dan pajak-pajak serta bea-bea lainnya sesuai ketentuan yang berlaku.`
        },
        {
          prefix: 'b.',
          text: `Adapun rincian Harga Borongan dengan pola pekerjaan (${ctx.polaPekerjaan}) tersebut adalah sebagai berikut:`
        }
      ]
    }
  ];

  y = drawJustifiedSectionBox({
    doc,
    x: left,
    y: y + 3,
    width: maxW,
    bottomLimit,
    onPageBreak: newPortrait,
    headerTitle: 'III. KOMERSIAL DAN TEKNIK',
    rows: iiiRows,
    fontSize: 8.3,
    lineH: 3.65,
    padX: 3.0
  });

  autoTable(doc, {
    startY: y,
    margin: { left, right: left },
    theme: 'grid',
    tableLineColor: UNIFORM_TABLE_LINE_COLOR,
    tableLineWidth: UNIFORM_TABLE_LINE_WIDTH,
    head: [['Deskripsi', 'Jumlah (Rp)']],
    body: [
      ['Material', formatDotNumber(ctx.materialSum)],
      ['Jasa', formatDotNumber(ctx.jasaSum)],
      ['Total', formatDotNumber(ctx.total)],
      ['DPP', formatDotNumber(ctx.dpp)],
      ['PPN', formatDotNumber(ctx.ppn)],
      ['Grand Total', formatDotNumber(ctx.grandTotal)]
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.3,
      textColor: [15, 15, 15],
      cellPadding: 1.8,
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 15, 15],
      halign: 'center',
      fontStyle: 'bold',
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    columnStyles: { 0: { halign: 'left', cellWidth: maxW * 0.5 }, 1: { halign: 'right', cellWidth: maxW * 0.5 } },
    didParseCell: (data) => {
      if (data.section === 'body' && (data.row.index === 2 || data.row.index === 5)) {
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  y = doc.lastAutoTable.finalY + 3;

  const clauseRows = [
    { type: 'subhead', text: '3. Jangka Waktu Pelaksanaan Pekerjaan' },
    {
      type: 'body',
      padY: 2.3,
      blocks: [
        {
          text: `Jangka Waktu Penyelesaian Pekerjaan untuk melaksanakan Pekerjaan berdasarkan Surat Pesanan ini adalah sejak tanggal ${ctx.tanggalPesananId} sampai dengan tanggal ${ctx.deliveryDateId}.`
        }
      ]
    }
  ];
  if (ctx.requiresJaminan) {
    clauseRows.push({ type: 'subhead', text: '4. Jaminan Pelaksanaan' });
    clauseRows.push({
      type: 'body',
      padY: 2.3,
      blocks: [
        {
          text: `Menyerahkan Jaminan Pelaksanaan (Performance Bond) dalam waktu paling lambat 14 (empat belas) hari kalender setelah Surat Pesanan ditandatangani, berupa Jaminan Bank dari Bank Pemerintah atau Bank Swasta Nasional atau Bank Swasta Asing atau Surety Bond yang diterbitkan oleh Perusahaan Asuransi yang dapat diterima PT. TELKOM AKSES sebesar 5% dari total harga borongan sudah termasuk PPN atau sebesar Rp ${formatDotNumber(ctx.nilaiJaminan)} (${terbilang(ctx.nilaiJaminan)} rupiah) kepada Unit ${ctx.sharedServiceUnit}.`
        }
      ]
    });
  }
  const clauseMeasure = measureJustifiedSectionBox({
    doc,
    width: maxW,
    rows: clauseRows,
    fontSize: 8.3,
    lineH: 3.65,
    padX: 3.0
  });
  if (y + clauseMeasure.totalHeight > bottomLimit) {
    y = newPortrait();
  }
  y = drawJustifiedSectionBox({
    doc,
    x: left,
    y,
    width: maxW,
    bottomLimit,
    onPageBreak: newPortrait,
    rows: clauseRows,
    fontSize: 8.3,
    lineH: 3.65,
    padX: 3.0
  });

  const ivBlocks = [
    {
      text: 'Dalam implementasi Surat Pesanan ini, Pengawasan Pelaksanaan Pekerjaan, Uji Terima, Rekonsiliasi dan Berita Acara Serah Terima Pertama (BAST-I) dan Berita Acara Serah Terima Kedua (BAST-II) menurut Surat Pesanan ini, dilakukan oleh Telkom Akses dengan ketentuan berikut:',
      gapAfter: 2.0
    },
    {
      prefix: 'a.',
      text: 'Pengawasan Pelaksanaan Pekerjaan dilakukan oleh PT. TELKOM AKSES cq. Pengawas Pelaksana (Waslak).'
    },
    {
      prefix: 'b.',
      text: 'Pengawas Pelaksana (Waslak) PT. TELKOM AKSES menunjuk dan menetapkan Tim Uji Terima yang diberi tugas untuk melakukan uji terima atas Pekerjaan MITRA.'
    },
    {
      prefix: 'c.',
      text: 'Berita Acara Uji Terima (BAUT) ditandatangani oleh PT. TELKOM AKSES cq. Tim Uji Terima, Pengawas Pelaksana (Waslak) dan MITRA.'
    },
    {
      prefix: 'd.',
      text: `Berita Acara Serah Terima Pertama (BAST-I) ditandatangani oleh PT. TELKOM AKSES c.q ${ctx.signatory.jabatanTitle} dan MITRA.`
    },
    {
      prefix: 'e.',
      text: `Berita Acara Serah Terima Kedua (BAST-II) ditandatangani oleh PT. TELKOM AKSES c.q ${ctx.signatory.jabatanTitle} dan MITRA.`,
      gapAfter: 2.2
    },
    {
      text: 'Ketentuan ini merupakan tambahan dari ketentuan dalam Surat Penetapan, dan hanya berlaku untuk Surat Pesanan ini.',
      gapAfter: 1.0
    },
    {
      text: 'Surat pesanan ini dibuat dalam rangkap 2 (dua) ASLI masing-masing sama bunyinya di atas kertas bermaterai cukup serta mempunyai kekuatan hukum yang sama setelah ditandatangani oleh kedua belah pihak dan merupakan bagian yang tidak terpisahkan dari Perjanjian Kerjasama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO).',
      gapAfter: 2.0
    },
    {
      text: 'Demikian Surat Pesanan ini dibuat dengan itikad baik dan telah disepakati oleh Para Pihak.',
      gapAfter: 0
    }
  ];

  const ivSpec = {
    doc,
    width: maxW,
    headerTitle: 'IV. KETENTUAN LAIN',
    rows: [{ type: 'body', blocks: ivBlocks, padY: 2.8 }],
    fontSize: 8.3,
    lineH: 3.65,
    padX: 3.0
  };
  let ivStartY = y + 3;
  const ivMeasure = measureJustifiedSectionBox(ivSpec);
  if (ivStartY + ivMeasure.totalHeight + 9 + 48 > bottomLimit) {
    ivStartY = newPortrait();
  }
  y = drawJustifiedSectionBox({
    ...ivSpec,
    x: left,
    y: ivStartY,
    bottomLimit,
    onPageBreak: newPortrait
  });

  y += 9;
  drawDualSignatures(
    doc,
    y,
    'PT. TELKOM AKSES',
    String(ctx.signatory.nama || '').toUpperCase(),
    ctx.signatory.jabatanTitle,
    ctx.mitraNamaUpper,
    ctx.mitraPimpinanTitle,
    ctx.mitraJabatanTitle,
    left + 40,
    pageW - left - 44,
    MATERAI_SIG_GAP
  );

  // Landscape Rekap BOQ Surat Pesanan.
  doc.addPage('a4', 'landscape');
  const landW = doc.internal.pageSize.getWidth();
  const landLeft = 14;
  let ly = 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('Lampiran Rekap BOQ Surat Pesanan', landLeft, ly);
  ly += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  for (const [lbl, val] of [
    ['Mitra', ctx.mitraNamaUpper],
    ['Surat Pesanan', `${ctx.nomorPesanan}, Tanggal ${ctx.tanggalPesananId}`],
    [ctx.territory.subLabel, ctx.branch.toUpperCase()],
    [ctx.territory.topLabel, ctx.territory.topValueUpper]
  ]) {
    doc.text(lbl, landLeft, ly);
    doc.text(':', landLeft + 28, ly);
    doc.text(String(val || '-'), landLeft + 32, ly);
    ly += 3.9;
  }

  const rekapContentRows = ctx.activeLokasis.map((lok, idx) => [
    String(idx + 1),
    ctx.branch.toUpperCase(),
    lok.namaLop,
    lok.pid,
    lok.wbs,
    `Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO) Lokasi ${lok.namaLop}`,
    ctx.deliveryDateId,
    formatDotNumber(lok.material),
    formatDotNumber(lok.jasa),
    formatDotNumber(lok.total)
  ]);
  const rekapSummaryRows = [
    [
      { content: 'TOTAL', colSpan: 7, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.materialSum), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.jasaSum), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.total), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'DPP (Dasar Pengenaan Pajak)', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.dpp), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'PPN', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.ppn), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'TOTAL + PPN', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatDotNumber(ctx.grandTotal), styles: { halign: 'right', fontStyle: 'bold' } }
    ]
  ];

  const drawMytaDualSig = (targetDoc, sigStartY, { compact }) => {
    drawDualSignatures(
      targetDoc,
      sigStartY,
      ctx.mitraNamaUpper,
      ctx.mitraPimpinanTitle,
      ctx.mitraJabatanTitle,
      'PT. TELKOM AKSES',
      String(ctx.signatory.nama || '').toUpperCase(),
      ctx.signatory.jabatanTitle,
      landLeft + 62,
      landW - landLeft - 62,
      compact ? 18 : 24,
      110
    );
  };

  renderTableWithSignature(doc, {
    orientation: 'landscape',
    startY: ly + 1.5,
    continuationStartY: 18,
    pageBottomLimit: 194,
    head: [['No', ctx.territory.subLabel, 'Lokasi', 'ID Project', 'WBS ID Level 2', 'Uraian', 'Jangka Waktu Pelaksanaan', 'Material', 'Jasa', 'Total']],
    contentRows: rekapContentRows,
    summaryRows: rekapSummaryRows,
    tableOptions: {
      margin: { top: 14, bottom: 16, left: landLeft, right: landLeft },
      theme: 'grid',
      tableLineColor: UNIFORM_TABLE_LINE_COLOR,
      tableLineWidth: UNIFORM_TABLE_LINE_WIDTH,
      styles: {
        font: 'helvetica',
        fontSize: 6.4,
        cellPadding: { top: 1.05, right: 1.4, bottom: 1.05, left: 1.4 },
        textColor: [15, 15, 15],
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [15, 15, 15],
        halign: 'center',
        fontStyle: 'bold',
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH
      },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 16 },
        2: { cellWidth: 37 },
        3: { cellWidth: 21 },
        4: { cellWidth: 27 },
        5: { cellWidth: 78 },
        6: { cellWidth: 24, halign: 'center' },
        7: { cellWidth: 19, halign: 'right' },
        8: { cellWidth: 20, halign: 'right' },
        9: { cellWidth: 20, halign: 'right' }
      },
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    },
    normalSigGap: 6,
    normalSigHeight: 33,
    compactSigGap: 4,
    compactSigHeight: 26,
    drawSignature: drawMytaDualSig
  });

  // Landscape Lampiran Surat Pesanan per LOP.
  ctx.activeLokasis.forEach((lok, lokIdx) => {
    doc.addPage('a4', 'landscape');
    let py = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    doc.text('Lampiran Surat Pesanan', landLeft, py);
    py += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    for (const [lbl, val] of [
      ['Nomor', `${ctx.nomorPesanan}, Tanggal ${ctx.tanggalPesananId}`],
      ['Lokasi', lok.namaLop],
      ['Project ID SAP', lok.wbs],
      [ctx.territory.subLabel, ctx.branch.toUpperCase()],
      [ctx.territory.topLabel, ctx.territory.topValueUpper]
    ]) {
      doc.text(lbl, landLeft, py);
      doc.text(':', landLeft + 28, py);
      doc.text(String(val || '-'), landLeft + 32, py);
      py += 4.1;
    }

    const lopContentRows = lok.rows.map((r, idx) => [
      String(idx + 1),
      r.designator,
      r.uraian,
      r.satuan,
      formatDotNumber(r.hargaMat),
      formatDotNumber(r.hargaJasa),
      formatQtyDot(r.qty),
      formatDotNumber(r.totalMat),
      formatDotNumber(r.totalJasa),
      formatDotNumber(r.total)
    ]);
    const lokDpp = Math.round((lok.total * 11) / 12);
    const lokPpn = Math.round(lok.total * PPN_RATE);
    const lopSummaryRows = [
      [
        { content: 'TOTAL', colSpan: 7, styles: { halign: 'center', fontStyle: 'bold' } },
        { content: formatDotNumber(lok.material), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: formatDotNumber(lok.jasa), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: formatDotNumber(lok.total), styles: { halign: 'right', fontStyle: 'bold' } }
      ],
      [
        { content: 'DPP (Dasar Pengenaan Pajak)', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
        { content: formatDotNumber(lokDpp), styles: { halign: 'right', fontStyle: 'bold' } }
      ],
      [
        { content: 'PPN', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
        { content: formatDotNumber(lokPpn), styles: { halign: 'right', fontStyle: 'bold' } }
      ],
      [
        { content: 'TOTAL + PPN', colSpan: 9, styles: { halign: 'center', fontStyle: 'bold' } },
        { content: formatDotNumber(lok.total + lokPpn), styles: { halign: 'right', fontStyle: 'bold' } }
      ]
    ];

    const lopHead = [['No', 'Designator', 'Uraian Pekerjaan', 'Satuan', 'Harga Satuan Material', 'Harga Satuan Jasa', 'Volume', 'Total Harga Material', 'Total Harga Jasa', 'Total Harga']];
    const lopTableOpts = {
      margin: { top: 14, bottom: 16, left: landLeft, right: landLeft },
      theme: 'grid',
      tableLineColor: UNIFORM_TABLE_LINE_COLOR,
      tableLineWidth: UNIFORM_TABLE_LINE_WIDTH,
      styles: {
        font: 'helvetica',
        fontSize: 7.4,
        cellPadding: 2,
        textColor: [15, 15, 15],
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [15, 15, 15],
        halign: 'center',
        fontStyle: 'bold',
        lineColor: UNIFORM_TABLE_LINE_COLOR,
        lineWidth: UNIFORM_TABLE_LINE_WIDTH
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 29 },
        2: { cellWidth: 74 },
        3: { cellWidth: 16, halign: 'center' },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 24, halign: 'right' },
        6: { cellWidth: 16, halign: 'right' },
        7: { cellWidth: 26, halign: 'right' },
        8: { cellWidth: 26, halign: 'right' },
        9: { cellWidth: 26, halign: 'right' }
      },
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    };

    if (lokIdx === ctx.activeLokasis.length - 1) {
      renderTableWithSignature(doc, {
        orientation: 'landscape',
        startY: py + 2,
        continuationStartY: 18,
        pageBottomLimit: 194,
        head: lopHead,
        contentRows: lopContentRows,
        summaryRows: lopSummaryRows,
        tableOptions: lopTableOpts,
        normalSigGap: 6,
        normalSigHeight: 33,
        compactSigGap: 4,
        compactSigHeight: 26,
        drawSignature: drawMytaDualSig
      });
    } else {
      autoTable(doc, {
        ...lopTableOpts,
        startY: py + 2,
        head: lopHead,
        body: [...lopContentRows, ...lopSummaryRows]
      });
    }
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawMytaFooter(doc, p, totalPages);
  }

  return doc;
}

export function generatePesananPdf({
  version = 'myta',
  boqOrientation = 'portrait',
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData
}) {
  const normalizedVersion = String(version || 'myta').toLowerCase() === 'manual' ? 'manual' : 'myta';
  const ctx = buildContext({ pesanan, kesanggupan, penetapan, mitra, khsData, nakerData });
  let doc;
  let resolvedBoqOrientation = 'landscape';
  if (normalizedVersion === 'manual') {
    const built = buildPesananManualPdf(ctx, { boqOrientation });
    doc = built.doc;
    resolvedBoqOrientation = built.boqOrientation;
  } else {
    doc = buildPesananMytaPdf(ctx);
  }
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const filename = buildPesananPdfFilename(
    { penetapanId: penetapan?.id || pesanan?.penetapanId, branch: ctx.branch, mitra: ctx.mitraNamaUpper },
    normalizedVersion
  );

  return {
    version: normalizedVersion,
    boqOrientation: resolvedBoqOrientation,
    filename,
    pageCount: doc.getNumberOfPages(),
    blob,
    arrayBuffer,
    signatory: ctx.signatory
  };
}

export function downloadPesananPdf(result) {
  if (!result?.blob) return false;
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename || 'Surat_Pesanan.pdf';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  return true;
}
