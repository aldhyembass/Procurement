import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatDotDecimal,
  formatDotNumber,
  formatQtyDot,
  formatTanggalIndonesia,
  resolvePenetapanSignatory,
  resolveTerritoryByDate,
  terbilangTitleCase
} from './nakerStore.js';
import { filterApplicableAmendments } from './penetapanPdf.js';
import { formatOspFoId } from './ospFoIds.js';
import { writeJustifiedParagraph } from './pdfJustify.js';
import { renderTableWithSignature, stampManualPageNumbers } from './pdfKeepTogether.js';
import { formatHariTanggalTerbilang } from './utAbdPdf.js';
import { resolveDefaultUtSignatories } from './utAbdStore.js';
import { computeAktualReconciliation } from './aktualStore.js';

const YELLOW = [255, 255, 0];
const BLUE = [155, 194, 230];
const SOFT_BLUE = [180, 198, 231];
const HEADER_GREY = [217, 217, 217];

const REKON_LINE_COLOR = [0, 0, 0];
const REKON_INNER_LINE = 0.32;
const REKON_OUTER_LINE = 0.50;
const REKON_H_LINE = {
  lineColor: REKON_LINE_COLOR,
  lineWidth: REKON_INNER_LINE
};
const AKTUAL_INNER_LINE = 0.30;
const H_LINE = {
  lineColor: REKON_LINE_COLOR,
  lineWidth: AKTUAL_INNER_LINE
};

function slugify(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
}

function drawUnderlineBoldText(doc, text, x, y, align = 'center') {
  const clean = String(text || '-').trim() || '-';
  const w = doc.getTextWidth(clean);
  let startX = x;
  if (align === 'center') startX = x - w / 2;
  else if (align === 'right') startX = x - w;
  doc.text(clean, x, y, { align });
  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.32);
  doc.line(startX, y + 0.85, startX + w, y + 0.85);
}

function buildAktualPdfContext({
  aktual,
  utAbd,
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData
}) {
  const branch = penetapan?.branch || 'Makassar';
  const tanggalRekonIso =
    aktual?.tanggalRekon ||
    utAbd?.baAbdDateIso ||
    pesanan?.deliveryDate ||
    penetapan?.tanggalAkhir ||
    penetapan?.tanggalMulai ||
    '';
  const territory = resolveTerritoryByDate(tanggalRekonIso, branch);
  const amandemen = filterApplicableAmendments(mitra?.amandemen, tanggalRekonIso);
  const defaults = resolveDefaultUtSignatories({ nakerData, docDateIso: tanggalRekonIso, branch });
  const gmSignatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: tanggalRekonIso,
    nilaiTotal: 0,
    branch
  });

  const savedSo = aktual?.signatories?.so || utAbd?.signatories?.so || null;
  const so = savedSo?.nama
    ? {
        nama: String(savedSo.nama).trim(),
        jabatan: String(savedSo.jabatan || defaults.so.jabatan).trim()
      }
    : { nama: defaults.so.nama, jabatan: defaults.so.jabatan };

  const recon = computeAktualReconciliation({
    penetapan,
    pesanan,
    utAbd,
    aktualLops: aktual?.lops || [],
    khsData
  });

  const nomorKontrak = String(mitra?.kontrak || '-').trim() || '-';
  const rawTglKontrak = String(mitra?.tanggalKontrak || '-').trim() || '-';
  const tanggalKontrak = /^\d{4}-\d{2}-\d{2}$/.test(rawTglKontrak)
    ? formatTanggalIndonesia(rawTglKontrak)
    : rawTglKontrak;
  const nomorPesanan = String(pesanan?.nomorPesanan || pesanan?.poId || '-').trim() || '-';
  const tanggalPesananIso = pesanan?.tanggalPesanan || kesanggupan?.tanggalKesanggupan || penetapan?.tanggalMulai || '';
  const tanggalPesananId = formatTanggalIndonesia(tanggalPesananIso);
  const mitraNamaUpper = String(mitra?.nama || penetapan?.mitra || '-').trim().toUpperCase();
  const mitraPimpinanUpper = String(mitra?.pimpinan || '-').trim().toUpperCase();
  const mitraJabatanUpper = String(mitra?.jabatan || 'DIREKTUR').trim().toUpperCase();
  const namaPekerjaan = String(penetapan?.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO')
    .replace(/\s+/g, ' ')
    .trim();
  const akId = formatOspFoId('aktual', aktual?.id || utAbd?.id || penetapan?.id || '0000');
  const jenisTagihan = String(aktual?.jenisTagihan || utAbd?.jenisTagihan || 'PENUH').trim().toUpperCase();

  return {
    akId,
    jenisTagihan,
    branch,
    tanggalRekonIso,
    tanggalRekonId: formatTanggalIndonesia(tanggalRekonIso),
    dateInfo: formatHariTanggalTerbilang(tanggalRekonIso),
    territory,
    amandemen,
    nomorKontrak,
    tanggalKontrak,
    nomorPesanan,
    tanggalPesananId,
    mitraNamaUpper,
    mitraPimpinanUpper,
    mitraJabatanUpper,
    namaPekerjaan,
    so,
    gmSignatory,
    recon
  };
}

function drawLampiranTopMeta(doc, title, ctx, marginX, startY, maxW) {
  let y = startY;
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  const hasTitleRight = Boolean(String(title.right || '').trim());
  const labelW = Math.max(
    28,
    Math.ceil(doc.getTextWidth(hasTitleRight ? title.left : 'NO. S PESANAN') + 5)
  );
  if (hasTitleRight) {
    doc.text(title.left, marginX, y);
    doc.text(':', marginX + labelW, y);
    doc.text(title.right, marginX + labelW + 3, y);
  } else {
    doc.text(title.left, marginX, y);
  }
  y += 3.9;

  const projLines = doc.splitTextToSize(ctx.namaPekerjaan.toUpperCase(), maxW - labelW - 5);
  doc.text('PROJECT', marginX, y);
  doc.text(':', marginX + labelW, y);
  projLines.forEach((pl) => {
    doc.text(pl, marginX + labelW + 3, y);
    y += 3.5;
  });

  doc.text('MITRA', marginX, y);
  doc.text(':', marginX + labelW, y);
  doc.text(ctx.mitraNamaUpper, marginX + labelW + 3, y);
  y += 3.5;

  doc.text('NO. S PESANAN', marginX, y);
  doc.text(':', marginX + labelW, y);
  doc.text(`${ctx.nomorPesanan}, ${ctx.tanggalPesananId}`, marginX + labelW + 3, y);
  return y + 3.6;
}

function createCrispRekonBorderHook({
  totalCols = 17,
  headRowCount = 2,
  groupEndCols = [4, 7, 10, 13, 16],
  sectionBannerRowIndex = 0,
  totalRowIndex = -1,
  lastBodyRowIndex = -1,
  innerWidth = REKON_INNER_LINE,
  outerWidth = REKON_OUTER_LINE,
  color = REKON_LINE_COLOR
} = {}) {
  const groupSet = new Set(groupEndCols);
  return (data) => {
    const { doc, cell, section, row, column } = data;
    if (section !== 'head' && section !== 'body') return;
    if (!cell || cell.width <= 0 || cell.height <= 0) return;

    const x0 = cell.x;
    const y0 = cell.y;
    const x1 = cell.x + cell.width;
    const y1 = cell.y + cell.height;
    const startCol = column.index;
    const endCol = startCol + (cell.colSpan || 1) - 1;
    const startRow = row.index;
    const endRow = startRow + (cell.rowSpan || 1) - 1;

    doc.setDrawColor(color[0], color[1], color[2]);

    // Re-stroke filled cells cleanly so fills never clip shared edges.
    if (cell.styles?.fillColor) {
      doc.setLineWidth(innerWidth);
      doc.rect(x0, y0, cell.width, cell.height, 'S');
    }

    doc.setLineWidth(outerWidth);
    if (startCol === 0) {
      doc.line(x0, y0, x0, y1);
    }
    if (endCol === totalCols - 1) {
      doc.line(x1, y0, x1, y1);
    }

    if (section === 'head') {
      if (startRow === 0) {
        doc.line(x0, y0, x1, y0);
      }
      if (endRow === headRowCount - 1) {
        doc.line(x0, y1, x1, y1);
      }
      if (groupSet.has(endCol)) {
        doc.line(x1, y0, x1, y1);
      }
    } else if (section === 'body') {
      if (startRow === sectionBannerRowIndex) {
        doc.line(x0, y0, x1, y0);
        doc.line(x0, y1, x1, y1);
      }
      if (totalRowIndex >= 0 && startRow === totalRowIndex) {
        doc.line(x0, y0, x1, y0);
        doc.line(x0, y1, x1, y1);
      }
      if (lastBodyRowIndex >= 0 && endRow === lastBodyRowIndex) {
        doc.line(x0, y1, x1, y1);
      }
      if (
        totalRowIndex >= 0 &&
        startRow > sectionBannerRowIndex &&
        startRow <= totalRowIndex &&
        groupSet.has(endCol)
      ) {
        doc.line(x1, y0, x1, y1);
      }
    }
  };
}

function drawDualSigBlock(doc, y, leftLabel, leftName, leftRole, rightLabel, rightName, rightRole, leftX, rightX, gap = 22) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.setTextColor(15, 15, 15);
  doc.text(leftLabel, leftX, y, { align: 'center' });
  doc.text(rightLabel, rightX, y, { align: 'center', maxWidth: 80 });
  const nameY = y + gap;
  drawUnderlineBoldText(doc, leftName, leftX, nameY, 'center');
  drawUnderlineBoldText(doc, rightName, rightX, nameY, 'center');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(leftRole, leftX, nameY + 4.0, { align: 'center', maxWidth: 82 });
  doc.text(rightRole, rightX, nameY + 4.0, { align: 'center', maxWidth: 82 });
  return nameY + 9;
}

function drawTriangleSigBlock(doc, y, ctx, leftX, rightX, centerX, { topGap = 21, bottomGap = 21, dateLine = false } = {}) {
  let sy = y;
  if (dateLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(15, 15, 15);
    doc.text(`${ctx.branch}, ${ctx.tanggalRekonId}`, rightX, sy, { align: 'center' });
    sy += 4.8;
  }
  drawDualSigBlock(
    doc,
    sy,
    'PT. TELKOM AKSES',
    String(ctx.so.nama || '').toUpperCase(),
    String(ctx.so.jabatan || '').toUpperCase(),
    ctx.mitraNamaUpper,
    ctx.mitraPimpinanUpper,
    ctx.mitraJabatanUpper,
    leftX,
    rightX,
    topGap
  );
  const midY = sy + topGap + 12.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.text('Mengetahui/Menyetujui,', centerX, midY, { align: 'center' });
  const gmNameY = midY + bottomGap;
  drawUnderlineBoldText(doc, String(ctx.gmSignatory.nama || '').toUpperCase(), centerX, gmNameY, 'center');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.text(String(ctx.gmSignatory.jabatan || '').toUpperCase(), centerX, gmNameY + 4.0, { align: 'center', maxWidth: 96 });
  return gmNameY + 8;
}

function buildResult(doc, filename, orientation, extra = {}) {
  stampManualPageNumbers(doc, { marginRight: 12, bottomOffset: 6.5, fontSize: 7.8 });
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  return {
    blob,
    arrayBuffer,
    filename,
    orientation,
    pageCount: doc.getNumberOfPages(),
    ...extra
  };
}

export function buildAktualPdfFilename(docType, aktual, penetapan, orientation = '') {
  const akId = slugify(String(aktual?.id || formatOspFoId('aktual', penetapan?.id || '0000')).toUpperCase()) || 'AK0000';
  const branch = slugify(penetapan?.branch || 'Sulbagsel') || 'Sulbagsel';
  const orientTag = orientation ? `_${orientation}` : '';
  const map = {
    'boq-aktual': `BOQ_AKTUAL_${akId}${orientTag}_${branch}.pdf`,
    'boq-tk': `BOQ_TAMBAH_KURANG_${akId}${orientTag}_${branch}.pdf`,
    'rekon-1': `LAMPIRAN_REKON_1_${akId}_${branch}.pdf`,
    'rekon-2': `LAMPIRAN_REKON_2_${akId}_${branch}.pdf`,
    'ba-rekon': `BA_REKON_${akId}_${branch}.pdf`
  };
  return map[docType] || `AKTUAL_${akId}.pdf`;
}

export function generateBoqAktualPdf(params = {}) {
  const ctx = buildAktualPdfContext(params);
  const usePortrait = String(params.orientation || 'portrait').toLowerCase() !== 'landscape';
  const orientation = usePortrait ? 'portrait' : 'landscape';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const maxLopsPerSheet = usePortrait ? 3 : 5;
  const activeLops = ctx.recon.billedLops;
  const chunks = [];
  for (let i = 0; i < activeLops.length; i += maxLopsPerSheet) {
    chunks.push(activeLops.slice(i, i + maxLopsPerSheet));
  }
  if (!chunks.length) chunks.push([]);

  chunks.forEach((chunk, chunkIdx) => {
    if (chunkIdx > 0) doc.addPage('a4', orientation);
    const pageW = doc.internal.pageSize.getWidth();
    const marginX = 11;
    const maxW = pageW - marginX * 2;
    const bottomLimit = usePortrait ? 282 : 196;
    const isLast = chunkIdx === chunks.length - 1;

    const startY = drawLampiranTopMeta(
      doc,
      { left: 'LAMPIRAN-1 *', right: 'REKAPITULASI REKONSILIASI' },
      ctx,
      marginX,
      13,
      maxW
    );

    const headRows = [
      [
        { content: '', colSpan: 6, styles: { fillColor: false, lineWidth: 0, cellPadding: 0 } },
        ...chunk.map((_, i) => ({
          content: String(chunkIdx * maxLopsPerSheet + i + 1),
          styles: {
            fillColor: false,
            textColor: [15, 15, 15],
            fontStyle: 'bold',
            fontSize: 6.2,
            halign: 'center',
            valign: 'bottom',
            lineWidth: 0,
            cellPadding: { top: 0, bottom: 0.6, left: 0.4, right: 0.4 }
          }
        })),
        ...(isLast ? [{ content: '', styles: { fillColor: false, lineWidth: 0, cellPadding: 0 } }] : [])
      ],
      [
        { content: 'NO', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'DESIGNATOR', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'URAIAN PEKERJAAN', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'SATUAN', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'Harga Satuan', colSpan: 2, styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.map((l) => ({
          content: l.displayName,
          styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.2, halign: 'center', valign: 'middle', ...H_LINE }
        })),
        ...(isLast ? [{ content: 'JUMLAH', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } }] : [])
      ],
      [
        { content: ctx.recon.paket.replace('-', ' '), colSpan: 2, rowSpan: 3, styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.map((l) => ({
          content: l.sto,
          styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.2, halign: 'center', valign: 'middle', ...H_LINE }
        }))
      ],
      chunk.map((l) => ({
        content: l.pid,
        styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.1, halign: 'center', valign: 'middle', ...H_LINE }
      })),
      chunk.map((l) => ({
        content: l.wbs,
        styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.1, halign: 'center', valign: 'middle', ...H_LINE }
      })),
      [
        { content: 'Material', styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'Jasa', styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.map(() => ({ content: 'AKTUAL', styles: { fillColor: YELLOW, ...H_LINE } }))
      ]
    ];

    const colSpanAll = 6 + chunk.length + (isLast ? 1 : 0);
    const contentRows = [
      [
        { content: 'A', styles: { fillColor: YELLOW, fontStyle: 'bold', halign: 'center' } },
        { content: 'KABEL & PENYAMBUNGAN', colSpan: colSpanAll - 1, styles: { fillColor: YELLOW, fontStyle: 'bold', halign: 'left' } }
      ]
    ];
    ctx.recon.consolidatedItems.forEach((it, idx) => {
      const row = [
        { content: String(idx + 1), styles: { halign: 'center' } },
        it.designator,
        it.uraian,
        { content: it.satuan, styles: { halign: 'center' } },
        { content: it.hargaMat > 0 ? formatDotNumber(it.hargaMat) : '-', styles: { halign: 'right' } },
        { content: it.hargaJasa > 0 ? formatDotNumber(it.hargaJasa) : '-', styles: { halign: 'right' } }
      ];
      chunk.forEach((l) => {
        const q = it.qtyByLop[l.lopUid]?.aktual || 0;
        row.push({ content: q > 0 ? formatQtyDot(q) : '-', styles: { halign: 'right' } });
      });
      if (isLast) {
        row.push({ content: it.totalAktual > 0 ? formatDotDecimal(it.totalAktual, 2) : '-', styles: { halign: 'right' } });
      }
      contentRows.push(row);
    });

    const mkSummary = (label, vals, isGrand = false) => [
      '',
      '',
      '',
      '',
      { content: label, colSpan: 2, styles: { fontStyle: 'bold', halign: 'left', fillColor: isGrand ? YELLOW : false } },
      ...vals.map((v) => ({ content: v, styles: { fontStyle: 'bold', halign: 'right', fillColor: isGrand ? YELLOW : false } }))
    ];
    const summaryRows = [
      mkSummary('Material', [
        ...chunk.map((l) => formatDotNumber(l.rekon.mat)),
        ...(isLast ? [formatDotNumber(ctx.recon.totalRekon.mat)] : [])
      ]),
      mkSummary('Jasa', [
        ...chunk.map((l) => formatDotNumber(l.rekon.jasa)),
        ...(isLast ? [formatDotNumber(ctx.recon.totalRekon.jasa)] : [])
      ]),
      mkSummary('Total', [
        ...chunk.map((l) => formatDotNumber(l.rekon.total)),
        ...(isLast ? [formatDotNumber(ctx.recon.totalRekon.total)] : [])
      ]),
      mkSummary('PPn', [
        ...chunk.map(() => ''),
        ...(isLast ? [formatDotNumber(ctx.recon.ppn)] : [])
      ]),
      mkSummary(
        'Grand Total (Rp.)',
        [...chunk.map(() => ''), ...(isLast ? [formatDotNumber(ctx.recon.grandTotal)] : [])],
        true
      )
    ];

    const noW = usePortrait ? 7 : 8;
    const desW = usePortrait ? 23 : 28;
    const satW = usePortrait ? 11 : 13;
    const matW = usePortrait ? 15 : 17;
    const jasaW = usePortrait ? 15 : 17;
    const jmlW = isLast ? (usePortrait ? 18 : 21) : 0;
    const fixedW = noW + desW + satW + matW + jasaW + jmlW;
    const minUraian = usePortrait ? 38 : 54;
    let perLopW = usePortrait
      ? (chunk.length <= 1 ? 26 : chunk.length === 2 ? 20 : 16.5)
      : (chunk.length <= 2 ? 26 : chunk.length === 3 ? 22 : 19);
    if (chunk.length > 0 && fixedW + minUraian + perLopW * chunk.length > maxW) {
      perLopW = Math.floor(((maxW - fixedW - minUraian) / chunk.length) * 100) / 100;
    }
    const uraianW = Number((maxW - fixedW - perLopW * chunk.length).toFixed(4));

    const columnStyles = {
      0: { cellWidth: noW, halign: 'center' },
      1: { cellWidth: desW },
      2: { cellWidth: uraianW },
      3: { cellWidth: satW, halign: 'center' },
      4: { cellWidth: matW, halign: 'right' },
      5: { cellWidth: jasaW, halign: 'right' }
    };
    chunk.forEach((_, i) => {
      columnStyles[6 + i] = { cellWidth: perLopW, halign: 'right' };
    });
    if (isLast) columnStyles[6 + chunk.length] = { cellWidth: jmlW, halign: 'right' };

    const tableOptions = {
      margin: { top: 12, bottom: 13, left: marginX, right: marginX },
      theme: 'grid',
      tableLineWidth: 0,
      styles: {
        font: 'helvetica',
        fontSize: usePortrait ? 5.6 : 5.8,
        cellPadding: usePortrait ? 0.9 : 0.72,
        fillColor: false,
        textColor: [15, 15, 15],
        lineColor: REKON_LINE_COLOR,
        lineWidth: AKTUAL_INNER_LINE,
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: YELLOW,
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        lineColor: REKON_LINE_COLOR,
        lineWidth: AKTUAL_INNER_LINE
      },
      columnStyles,
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    };

    if (isLast) {
      const sigLeftX = marginX + (usePortrait ? 38 : 62);
      const sigRightX = pageW - marginX - (usePortrait ? 40 : 62);
      renderTableWithSignature(doc, {
        orientation,
        startY,
        continuationStartY: 14,
        pageBottomLimit: bottomLimit,
        head: headRows,
        contentRows,
        summaryRows,
        isCategoryRow: (r) => Array.isArray(r) && r.length === 2 && Number(r[1]?.colSpan) > 1,
        tableOptions,
        normalSigGap: usePortrait ? 6.5 : 4.5,
        normalSigHeight: usePortrait ? 36 : 32,
        compactSigGap: usePortrait ? 4.5 : 3.5,
        compactSigHeight: usePortrait ? 30 : 27,
        drawSignature: (targetDoc, sy, { compact }) => {
          targetDoc.setFont('helvetica', 'normal');
          targetDoc.setFontSize(8.0);
          targetDoc.text(`${ctx.branch}, ${ctx.tanggalRekonId}`, sigRightX, sy, { align: 'center' });
          drawDualSigBlock(
            targetDoc,
            sy + 4.4,
            'PT. TELKOM AKSES',
            String(ctx.gmSignatory.nama || '').toUpperCase(),
            String(ctx.gmSignatory.jabatan || '').toUpperCase(),
            ctx.mitraNamaUpper,
            ctx.mitraPimpinanUpper,
            ctx.mitraJabatanUpper,
            sigLeftX,
            sigRightX,
            compact ? 17 : (usePortrait ? 23 : 19)
          );
        }
      });
    } else {
      autoTable(doc, {
        ...tableOptions,
        startY,
        head: headRows,
        body: [...contentRows, ...summaryRows]
      });
    }
  });

  const filename = buildAktualPdfFilename('boq-aktual', params.aktual, params.penetapan, orientation);
  return buildResult(doc, filename, orientation, { docType: 'boq-aktual' });
}

export function generateBoqTambahKurangPdf(params = {}) {
  const ctx = buildAktualPdfContext(params);
  const useLandscape = String(params.orientation || 'landscape').toLowerCase() !== 'portrait';
  const orientation = useLandscape ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const maxLopsPerSheet = useLandscape ? 2 : 1;
  const activeLops = ctx.recon.billedLops;
  const chunks = [];
  for (let i = 0; i < activeLops.length; i += maxLopsPerSheet) {
    chunks.push(activeLops.slice(i, i + maxLopsPerSheet));
  }
  if (!chunks.length) chunks.push([]);

  chunks.forEach((chunk, chunkIdx) => {
    if (chunkIdx > 0) doc.addPage('a4', orientation);
    const pageW = doc.internal.pageSize.getWidth();
    const marginX = 11;
    const maxW = pageW - marginX * 2;
    const isLast = chunkIdx === chunks.length - 1;

    const startY = drawLampiranTopMeta(
      doc,
      { left: 'LAMPIRAN-1 *', right: 'REKAPITULASI REKONSILIASI' },
      ctx,
      marginX,
      13,
      maxW
    );

    const headRows = [
      [
        { content: '', colSpan: 6, styles: { fillColor: false, lineWidth: 0, cellPadding: 0 } },
        ...chunk.map((_, i) => ({
          content: String(chunkIdx * maxLopsPerSheet + i + 1),
          colSpan: 4,
          styles: {
            fillColor: false,
            textColor: [15, 15, 15],
            fontStyle: 'bold',
            fontSize: 6.2,
            halign: 'center',
            valign: 'bottom',
            lineWidth: 0,
            cellPadding: { top: 0, bottom: 0.6, left: 0.4, right: 0.4 }
          }
        })),
        ...(isLast ? [{ content: '', colSpan: 4, styles: { fillColor: false, lineWidth: 0, cellPadding: 0 } }] : [])
      ],
      [
        { content: 'NO', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'DESIGNATOR', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'URAIAN PEKERJAAN', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'SATUAN', rowSpan: 5, styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'Harga Satuan', colSpan: 2, styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.map((l) => ({
          content: l.displayName,
          colSpan: 4,
          styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.3, halign: 'center', valign: 'middle', ...H_LINE }
        })),
        ...(isLast
          ? [{ content: 'TOTAL', colSpan: 4, rowSpan: 4, styles: { fillColor: YELLOW, fontStyle: 'bold', halign: 'center', valign: 'middle', ...H_LINE } }]
          : [])
      ],
      [
        { content: ctx.recon.paket.replace('-', ' '), colSpan: 2, rowSpan: 3, styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.map((l) => ({
          content: l.sto,
          colSpan: 4,
          styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.2, halign: 'center', valign: 'middle', ...H_LINE }
        }))
      ],
      chunk.map((l) => ({
        content: l.pid,
        colSpan: 4,
        styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.1, halign: 'center', valign: 'middle', ...H_LINE }
      })),
      chunk.map((l) => ({
        content: l.wbs,
        colSpan: 4,
        styles: { fillColor: BLUE, textColor: [15, 15, 15], fontStyle: 'bold', fontSize: 5.1, halign: 'center', valign: 'middle', ...H_LINE }
      })),
      [
        { content: 'Material', styles: { fillColor: YELLOW, ...H_LINE } },
        { content: 'Jasa', styles: { fillColor: YELLOW, ...H_LINE } },
        ...chunk.flatMap(() => [
          { content: 'SP', styles: { fillColor: YELLOW, ...H_LINE } },
          { content: 'AKTUAL', styles: { fillColor: YELLOW, ...H_LINE } },
          { content: 'TAMBAH', styles: { fillColor: YELLOW, ...H_LINE } },
          { content: 'KURANG', styles: { fillColor: YELLOW, ...H_LINE } }
        ]),
        ...(isLast
          ? [
              { content: 'SP', styles: { fillColor: YELLOW, ...H_LINE } },
              { content: 'AKTUAL', styles: { fillColor: YELLOW, ...H_LINE } },
              { content: 'TAMBAH', styles: { fillColor: YELLOW, ...H_LINE } },
              { content: 'KURANG', styles: { fillColor: YELLOW, ...H_LINE } }
            ]
          : [])
      ]
    ];

    const colSpanAll = 6 + chunk.length * 4 + (isLast ? 4 : 0);
    const body = [
      [
        { content: 'A', styles: { fillColor: YELLOW, fontStyle: 'bold', halign: 'center' } },
        { content: 'KABEL & PENYAMBUNGAN', colSpan: colSpanAll - 1, styles: { fillColor: YELLOW, fontStyle: 'bold', halign: 'left' } }
      ]
    ];

    ctx.recon.consolidatedItems.forEach((it, idx) => {
      const row = [
        { content: String(idx + 1), styles: { halign: 'center' } },
        it.designator,
        it.uraian,
        { content: it.satuan, styles: { halign: 'center' } },
        { content: it.hargaMat > 0 ? formatDotNumber(it.hargaMat) : '-', styles: { halign: 'right' } },
        { content: it.hargaJasa > 0 ? formatDotNumber(it.hargaJasa) : '-', styles: { halign: 'right' } }
      ];
      chunk.forEach((l) => {
        const q = it.qtyByLop[l.lopUid] || { sp: 0, aktual: 0, tambah: 0, kurang: 0 };
        row.push(
          { content: q.sp > 0 ? formatQtyDot(q.sp) : '-', styles: { halign: 'right' } },
          { content: q.aktual > 0 ? formatQtyDot(q.aktual) : '-', styles: { halign: 'right' } },
          { content: q.tambah > 0 ? formatQtyDot(q.tambah) : '-', styles: { halign: 'right' } },
          { content: q.kurang > 0 ? formatQtyDot(q.kurang) : '-', styles: { halign: 'right' } }
        );
      });
      if (isLast) {
        row.push(
          { content: it.totalSp > 0 ? formatQtyDot(it.totalSp) : '-', styles: { halign: 'right' } },
          { content: it.totalAktual > 0 ? formatQtyDot(it.totalAktual) : '-', styles: { halign: 'right' } },
          { content: it.totalTambah > 0 ? formatQtyDot(it.totalTambah) : '-', styles: { halign: 'right' } },
          { content: it.totalKurang > 0 ? formatQtyDot(it.totalKurang) : '-', styles: { halign: 'right' } }
        );
      }
      body.push(row);
    });

    const mkFoot = (label, vals, fill) => [
      '',
      '',
      '',
      '',
      { content: label, colSpan: 2, styles: { fontStyle: 'bold', halign: 'left', fillColor: fill } },
      ...vals.map((v) => ({ content: formatDotNumber(v), styles: { fontStyle: 'bold', halign: 'right', fillColor: fill } }))
    ];
    body.push(
      mkFoot('Material', [
        ...chunk.flatMap((l) => [l.sp.mat, l.rekon.mat, l.tambah.mat, l.kurang.mat]),
        ...(isLast ? [ctx.recon.totalSp.mat, ctx.recon.totalRekon.mat, ctx.recon.totalTambah.mat, ctx.recon.totalKurang.mat] : [])
      ], YELLOW),
      mkFoot('Jasa', [
        ...chunk.flatMap((l) => [l.sp.jasa, l.rekon.jasa, l.tambah.jasa, l.kurang.jasa]),
        ...(isLast ? [ctx.recon.totalSp.jasa, ctx.recon.totalRekon.jasa, ctx.recon.totalTambah.jasa, ctx.recon.totalKurang.jasa] : [])
      ], false),
      mkFoot('Jumlah', [
        ...chunk.flatMap((l) => [l.sp.total, l.rekon.total, l.tambah.total, l.kurang.total]),
        ...(isLast ? [ctx.recon.totalSp.total, ctx.recon.totalRekon.total, ctx.recon.totalTambah.total, ctx.recon.totalKurang.total] : [])
      ], YELLOW)
    );

    const qtyGroups = chunk.length + (isLast ? 1 : 0);
    const noW = useLandscape ? 7 : 6;
    const desW = useLandscape ? 24 : 20;
    const satW = useLandscape ? 11 : 10;
    const matW = useLandscape ? 15 : 13;
    const jasaW = useLandscape ? 15 : 13;
    const subColW = useLandscape ? (qtyGroups >= 3 ? 13 : 15) : 11.4;
    const uraianW = Math.max(32, Number((maxW - (noW + desW + satW + matW + jasaW + qtyGroups * 4 * subColW)).toFixed(4)));

    const columnStyles = {
      0: { cellWidth: noW, halign: 'center' },
      1: { cellWidth: desW },
      2: { cellWidth: uraianW },
      3: { cellWidth: satW, halign: 'center' },
      4: { cellWidth: matW, halign: 'right' },
      5: { cellWidth: jasaW, halign: 'right' }
    };
    for (let c = 0; c < qtyGroups * 4; c += 1) {
      columnStyles[6 + c] = { cellWidth: subColW, halign: 'right' };
    }

    autoTable(doc, {
      startY,
      margin: { top: 12, bottom: 13, left: marginX, right: marginX },
      head: headRows,
      body,
      theme: 'grid',
      tableLineWidth: 0,
      styles: {
        font: 'helvetica',
        fontSize: useLandscape ? 5.6 : 4.9,
        cellPadding: useLandscape ? 0.85 : 0.65,
        fillColor: false,
        textColor: [15, 15, 15],
        lineColor: REKON_LINE_COLOR,
        lineWidth: AKTUAL_INNER_LINE,
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: YELLOW,
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        lineColor: REKON_LINE_COLOR,
        lineWidth: AKTUAL_INNER_LINE
      },
      columnStyles,
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    });
  });

  const filename = buildAktualPdfFilename('boq-tk', params.aktual, params.penetapan, orientation);
  return buildResult(doc, filename, orientation, { docType: 'boq-tk' });
}

export function generateLampiranRekon1Pdf(params = {}) {
  const ctx = buildAktualPdfContext(params);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const marginX = 11;
  const maxW = pageW - marginX * 2;
  const startY = drawLampiranTopMeta(
    doc,
    { left: 'LAMPIRAN REKONSILIASI *', right: ctx.jenisTagihan === 'PENUH' ? '' : ctx.jenisTagihan },
    ctx,
    marginX,
    13,
    maxW
  );

  const r = ctx.recon;
  const head = [
    [
      { content: 'NO', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'WBS ID PROJECT', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'STO', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'ID SITE', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'SITE NAME', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'Nilai SP', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'NILAI REKON', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'PEKERJAAN TAMBAHAN', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'PEKERJAAN KURANGAN', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } }
    ],
    Array.from({ length: 4 }).flatMap(() => [
      { content: 'MATERIAL', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'JASA', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'TOTAL', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } }
    ])
  ];

  const body = [
    [{ content: 'NILAI TOTAL YANG DAPAT DITERBITKAN BAST', colSpan: 17, styles: { fontStyle: 'bold', halign: 'left', fillColor: false } }]
  ];

  r.billedLops.forEach((l, idx) => {
    body.push([
      { content: String(idx + 1), styles: { halign: 'center' } },
      { content: l.wbs, styles: { halign: 'center' } },
      { content: l.sto, styles: { halign: 'center' } },
      { content: l.pid, styles: { halign: 'center' } },
      { content: l.displayName, styles: { fillColor: SOFT_BLUE, halign: 'left' } },
      formatDotNumber(l.sp.mat),
      formatDotNumber(l.sp.jasa),
      formatDotNumber(l.sp.total),
      formatDotNumber(l.rekon.mat),
      formatDotNumber(l.rekon.jasa),
      formatDotNumber(l.rekon.total),
      formatDotNumber(l.tambah.mat),
      formatDotNumber(l.tambah.jasa),
      formatDotNumber(l.tambah.total),
      formatDotNumber(l.kurang.mat),
      formatDotNumber(l.kurang.jasa),
      formatDotNumber(l.kurang.total)
    ]);
  });

  const totalRowIndex = 1 + r.billedLops.length;
  body.push([
    { content: 'TOTAL YANG DAPAT DITERBITKAN BAST', colSpan: 5, styles: { fontStyle: 'bold', halign: 'left' } },
    ...[
      r.totalSp.mat, r.totalSp.jasa, r.totalSp.total,
      r.totalRekon.mat, r.totalRekon.jasa, r.totalRekon.total,
      r.totalTambah.mat, r.totalTambah.jasa, r.totalTambah.total,
      r.totalKurang.mat, r.totalKurang.jasa, r.totalKurang.total
    ].map((v) => ({ content: formatDotNumber(v), styles: { fontStyle: 'bold', halign: 'right' } }))
  ]);

  const chkRow = (label, comp, value, check = null) => [
    '',
    '',
    '',
    '',
    { content: label, styles: { fontStyle: label ? 'bold' : 'normal', halign: 'left' } },
    { content: comp, styles: { fontStyle: comp === 'TOTAL' ? 'bold' : 'normal', halign: 'left' } },
    {
      content: formatDotNumber(value),
      styles: {
        fontStyle: comp === 'TOTAL' ? 'bold' : 'normal',
        halign: 'right',
        fillColor: comp === 'TOTAL' ? SOFT_BLUE : false
      }
    },
    { content: check === null ? '' : (check ? 'TRUE' : 'FALSE'), styles: { fontStyle: 'bold', halign: 'center' } },
    ...Array.from({ length: 9 }, () => '')
  ];

  body.push([{ content: 'PEMBULATAN :', colSpan: 17, styles: { fontStyle: 'bold', halign: 'left', fillColor: false } }]);
  body.push(
    chkRow('TOTAL NILAI SP', 'MATERIAL', r.totalSp.mat),
    chkRow('', 'JASA', r.totalSp.jasa),
    chkRow('', 'TOTAL', r.totalSp.total, r.pembulatanChecks.sp),
    chkRow('TOTAL NILAI REKON', 'MATERIAL', r.totalRekon.mat),
    chkRow('', 'JASA', r.totalRekon.jasa),
    chkRow('', 'TOTAL', r.totalRekon.total, r.pembulatanChecks.rekon),
    chkRow('TAMBAHAN', 'MATERIAL', r.totalTambah.mat),
    chkRow('', 'JASA', r.totalTambah.jasa),
    chkRow('', 'TOTAL', r.totalTambah.total, r.pembulatanChecks.tambah),
    chkRow('KURANG', 'MATERIAL', r.totalKurang.mat),
    chkRow('', 'JASA', r.totalKurang.jasa),
    chkRow('', 'TOTAL', r.totalKurang.total, r.pembulatanChecks.kurang)
  );

  const columnStyles = {
    0: { cellWidth: 7.5, halign: 'center' },
    1: { cellWidth: 26, halign: 'center' },
    2: { cellWidth: 12, halign: 'center' },
    3: { cellWidth: 23, halign: 'center' },
    4: { cellWidth: 44.5, halign: 'left' }
  };
  for (let c = 5; c < 17; c += 1) {
    columnStyles[c] = { cellWidth: 13.5, halign: 'right' };
  }

  autoTable(doc, {
    startY,
    margin: { top: 12, bottom: 13, left: marginX, right: marginX },
    head,
    body,
    theme: 'grid',
    tableLineWidth: 0,
    styles: {
      font: 'helvetica',
      fontSize: 5.8,
      cellPadding: 1.05,
      fillColor: false,
      textColor: [15, 15, 15],
      lineColor: REKON_LINE_COLOR,
      lineWidth: REKON_INNER_LINE,
      valign: 'middle',
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: HEADER_GREY,
      textColor: [15, 15, 15],
      fontStyle: 'bold',
      fontSize: 5.6,
      halign: 'center',
      valign: 'middle',
      lineColor: REKON_LINE_COLOR,
      lineWidth: REKON_INNER_LINE
    },
    columnStyles,
    didDrawCell: createCrispRekonBorderHook({
      totalCols: 17,
      headRowCount: 2,
      groupEndCols: [4, 7, 10, 13, 16],
      sectionBannerRowIndex: 0,
      totalRowIndex,
      lastBodyRowIndex: body.length - 1
    })
  });

  const filename = buildAktualPdfFilename('rekon-1', params.aktual, params.penetapan);
  return buildResult(doc, filename, 'landscape', { docType: 'rekon-1' });
}

export function generateLampiranRekon2Pdf(params = {}) {
  const ctx = buildAktualPdfContext(params);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const marginX = 11;
  const maxW = pageW - marginX * 2;
  const bottomLimit = 195;
  const startY = drawLampiranTopMeta(
    doc,
    { left: 'LAMPIRAN REKONSILIASI *', right: ctx.jenisTagihan === 'PENUH' ? '' : ctx.jenisTagihan },
    ctx,
    marginX,
    13,
    maxW
  );

  const r = ctx.recon;
  const head = [
    [
      { content: 'NO', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'WBS ID PROJECT', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'STO', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'ID SITE', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'SITE NAME', rowSpan: 2, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'Nilai DRM', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'NILAI REKON', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'PEKERJAAN TAMBAHAN', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'PEKERJAAN KURANGAN', colSpan: 3, styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } }
    ],
    Array.from({ length: 4 }).flatMap(() => [
      { content: 'MATERIAL', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'JASA', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } },
      { content: 'TOTAL', styles: { fillColor: HEADER_GREY, ...REKON_H_LINE } }
    ])
  ];

  const contentRows = [
    [{ content: 'NILAI TOTAL YANG DAPAT DITERBITKAN BAST', colSpan: 17, styles: { fontStyle: 'bold', halign: 'left', fillColor: false } }],
    ...r.billedLops.map((l, idx) => [
      { content: String(idx + 1), styles: { halign: 'center' } },
      { content: l.wbs, styles: { halign: 'center' } },
      { content: l.sto, styles: { halign: 'center' } },
      { content: l.pid, styles: { halign: 'center' } },
      { content: l.displayName, styles: { halign: 'left' } },
      formatDotNumber(l.sp.mat),
      formatDotNumber(l.sp.jasa),
      formatDotNumber(l.sp.total),
      formatDotNumber(l.rekon.mat),
      formatDotNumber(l.rekon.jasa),
      formatDotNumber(l.rekon.total),
      formatDotNumber(l.tambah.mat),
      formatDotNumber(l.tambah.jasa),
      formatDotNumber(l.tambah.total),
      formatDotNumber(l.kurang.mat),
      formatDotNumber(l.kurang.jasa),
      formatDotNumber(l.kurang.total)
    ])
  ];

  const summaryRows = [
    [
      { content: 'TOTAL YANG DAPAT DITERBITKAN BAST', colSpan: 5, styles: { fontStyle: 'bold', halign: 'left' } },
      ...[
        r.totalSp.mat, r.totalSp.jasa, r.totalSp.total,
        r.totalRekon.mat, r.totalRekon.jasa, r.totalRekon.total,
        r.totalTambah.mat, r.totalTambah.jasa, r.totalTambah.total,
        r.totalKurang.mat, r.totalKurang.jasa, r.totalKurang.total
      ].map((v) => ({ content: formatDotNumber(v), styles: { fontStyle: 'bold', halign: 'right' } }))
    ]
  ];

  const columnStyles = {
    0: { cellWidth: 7.5, halign: 'center' },
    1: { cellWidth: 26, halign: 'center' },
    2: { cellWidth: 12, halign: 'center' },
    3: { cellWidth: 23, halign: 'center' },
    4: { cellWidth: 44.5, halign: 'left' }
  };
  for (let c = 5; c < 17; c += 1) {
    columnStyles[c] = { cellWidth: 13.5, halign: 'right' };
  }

  renderTableWithSignature(doc, {
    orientation: 'landscape',
    startY,
    continuationStartY: 14,
    pageBottomLimit: bottomLimit,
    head,
    contentRows,
    summaryRows,
    tableOptions: {
      margin: { top: 12, bottom: 13, left: marginX, right: marginX },
      theme: 'grid',
      tableLineWidth: 0,
      styles: {
        font: 'helvetica',
        fontSize: 5.8,
        cellPadding: 1.2,
        fillColor: false,
        textColor: [15, 15, 15],
        lineColor: REKON_LINE_COLOR,
        lineWidth: REKON_INNER_LINE,
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: HEADER_GREY,
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        fontSize: 5.6,
        halign: 'center',
        valign: 'middle',
        lineColor: REKON_LINE_COLOR,
        lineWidth: REKON_INNER_LINE
      },
      columnStyles,
      didDrawCell: createCrispRekonBorderHook({
        totalCols: 17,
        headRowCount: 2,
        groupEndCols: [4, 7, 10, 13, 16],
        sectionBannerRowIndex: 0,
        totalRowIndex: contentRows.length,
        lastBodyRowIndex: contentRows.length
      }),
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    },
    normalSigGap: 7,
    normalSigHeight: 72,
    compactSigGap: 5,
    compactSigHeight: 62,
    drawSignature: (targetDoc, sy, { compact }) => {
      drawTriangleSigBlock(
        targetDoc,
        sy,
        ctx,
        marginX + 60,
        pageW - marginX - 60,
        pageW / 2,
        { topGap: compact ? 16 : 21, bottomGap: compact ? 16 : 21, dateLine: true }
      );
    }
  });

  const filename = buildAktualPdfFilename('rekon-2', params.aktual, params.penetapan);
  return buildResult(doc, filename, 'landscape', { docType: 'rekon-2' });
}

export function generateBaRekonPdf(params = {}) {
  const ctx = buildAktualPdfContext(params);
  const r = ctx.recon;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 18;
  const onPageBreak = () => {
    doc.addPage('a4', 'portrait');
    return 16;
  };

  let y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 15, 15);
  doc.text('BERITA ACARA REKONSILIASI PEKERJAAN', pageW / 2, y, { align: 'center' });
  y += 4.2;
  doc.setFontSize(8.7);
  doc.text('BERDASARKAN', pageW / 2, y, { align: 'center' });
  y += 4.0;
  const subLines = doc.splitTextToSize(
    'PERJANJIAN KERJA SAMA KONTRAK HARGA SATUAN (KHS) PEKERJAAN PENGADAAN DAN/ATAU PEMASANGAN OUTSIDE PLANT FIBER OPTIK (OSP-FO)',
    contentW - 10
  );
  subLines.forEach((line) => {
    doc.text(line, pageW / 2, y, { align: 'center' });
    y += 3.8;
  });
  y += 1.5;

  const idProjectText = r.billedLops.map((l) => l.wbs).filter(Boolean).join(', ') || '-';
  const metaBody = [
    ['Pekerjaan *', ':', ctx.namaPekerjaan.toUpperCase()],
    ['Perjanjian Kerjasama', ':', `${ctx.nomorKontrak}, ${ctx.tanggalKontrak}`],
    ...ctx.amandemen.map((amd, idx) => [
      `Amandemen KHS ke-${idx + 1}`,
      ':',
      `${amd.nomor || '-'}, ${amd.tanggal || '-'}`
    ]),
    ['Surat Pesanan', ':', `${ctx.nomorPesanan}, ${ctx.tanggalPesananId}`],
    ['Pelaksana Pekerjaan', ':', ctx.mitraNamaUpper],
    [ctx.territory.topLabel, ':', ctx.territory.topValueUpper],
    [ctx.territory.subLabel, ':', ctx.territory.branchUpper],
    ['ID Project', ':', idProjectText]
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    body: metaBody,
    theme: 'plain',
    tableLineColor: REKON_LINE_COLOR,
    tableLineWidth: AKTUAL_INNER_LINE,
    styles: {
      font: 'helvetica',
      fontSize: 7.6,
      cellPadding: { top: 0.9, right: 1.5, bottom: 0.9, left: 1.5 },
      textColor: [15, 15, 15],
      valign: 'top'
    },
    columnStyles: {
      0: { cellWidth: 44, fontStyle: 'bold' },
      1: { cellWidth: 3.5, halign: 'center' },
      2: { cellWidth: contentW - 47.5, fontStyle: 'bold' }
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  const openPara = `Pada hari ini ${ctx.dateInfo.hari} tanggal ${ctx.dateInfo.tglTerbilang} bulan ${ctx.dateInfo.bulan} tahun ${ctx.dateInfo.tahunTerbilang} (${ctx.dateInfo.shortSlash4}), bertempat di Ruang Rapat PT. TELKOM AKSES, telah dilakukan rekonsiliasi terhadap Pekerjaan ${ctx.namaPekerjaan.toUpperCase()} antara PT. TELKOM AKSES selanjutnya disebut TELKOM AKSES dengan ${ctx.mitraNamaUpper} selanjutnya disebut MITRA, dengan kesepakatan sebagai berikut:`;
  y = writeJustifiedParagraph(doc, openPara, marginX, y, contentW, 3.7, bottomLimit, onPageBreak);
  y += 3.2;

  const ensureSpace = (needed) => {
    if (y + needed > bottomLimit) y = onPageBreak();
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.text('1.   OBJEK REKONSILIASI', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  doc.text('Lingkup Rekonsiliasi ini meliputi :', marginX + 7, y);
  y += 2.2;

  const objBody = r.billedLops.map((l, idx) => [
    String(idx + 1),
    l.sto,
    l.displayName,
    '1 LOKASI'
  ]);
  objBody.push([
    { content: 'TOTAL LOKASI', colSpan: 3, styles: { fontStyle: 'bold', halign: 'center' } },
    { content: `${r.billedLops.length} LOKASI`, styles: { fontStyle: 'bold', halign: 'center' } }
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX + 7, right: marginX + 7 },
    head: [['NO', 'STO', 'LOKASI', 'KETERANGAN']],
    body: objBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 1.3,
      fillColor: false,
      textColor: [15, 15, 15],
      lineColor: REKON_LINE_COLOR,
      lineWidth: AKTUAL_INNER_LINE,
      halign: 'center'
    },
    headStyles: { fillColor: false, fontStyle: 'bold', textColor: [15, 15, 15], lineColor: REKON_LINE_COLOR, lineWidth: AKTUAL_INNER_LINE },
    columnStyles: {
      0: { cellWidth: 12 },
      1: { cellWidth: 24 },
      2: { cellWidth: contentW - 14 - 72 },
      3: { cellWidth: 36 }
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4.5;

  ensureSpace(64);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.text('2.   HASIL REKONSILIASI', marginX, y);
  y += 4.0;
  doc.text('a.    Lingkup Pekerjaan (SoW)', marginX + 7, y);
  y += 3.7;
  doc.setFont('helvetica', 'normal');
  y = writeJustifiedParagraph(
    doc,
    'TELKOM AKSES dan Mitra sepakat bahwa lingkup pekerjaan (SoW) berdasarkan hasil Rekonsiliasi pekerjaan dimaksud adalah sebagaimana BoQ detail terlampir.',
    marginX + 14,
    y,
    contentW - 14,
    3.6,
    bottomLimit,
    onPageBreak
  );
  y += 2.2;

  doc.setFont('helvetica', 'bold');
  doc.text('b.    Harga Borongan', marginX + 7, y);
  y += 3.7;
  doc.setFont('helvetica', 'normal');
  y = writeJustifiedParagraph(
    doc,
    `TELKOM AKSES dan Mitra sepakat bahwa harga borongan berdasarkan hasil rekonsiliasi pekerjaan dimaksud (belum termasuk PPN) adalah sebesar Rp. ${formatDotNumber(r.totalRekon.total)} (${terbilangTitleCase(r.totalRekon.total)} Rupiah) dengan rincian sebagai berikut :`,
    marginX + 14,
    y,
    contentW - 14,
    3.6,
    bottomLimit,
    onPageBreak
  );
  y += 2.2;

  const priceRow = (no, title, comp) => [
    { content: no, styles: { halign: 'center' } },
    `${title}\na.  Material\nb.  Jasa\nc.  TOTAL NILAI`,
    `\nRp     ${formatDotNumber(comp.mat)},00\nRp     ${formatDotNumber(comp.jasa)},00\nRp     ${formatDotNumber(comp.total)},00`
  ];
  autoTable(doc, {
    startY: y,
    margin: { left: marginX + 20, right: marginX + 20 },
    head: [['No.', 'Deskripsi', 'Total Harga (Rp)']],
    body: [
      priceRow('1.', `Harga Borongan berdasarkan SP No : ${ctx.nomorPesanan}, ${ctx.tanggalPesananId}`, r.totalSp),
      priceRow('2.', 'Pekerjaan Tambahan', r.totalTambah),
      priceRow('3.', 'Pekerjaan Kurangan', r.totalKurang),
      priceRow('4.', 'Harga Borongan berdasarkan Nilai Rekon :', r.totalRekon)
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 1.4,
      fillColor: false,
      textColor: [15, 15, 15],
      lineColor: REKON_LINE_COLOR,
      lineWidth: AKTUAL_INNER_LINE,
      valign: 'middle'
    },
    headStyles: { fillColor: false, fontStyle: 'bold', halign: 'center', textColor: [15, 15, 15], lineColor: REKON_LINE_COLOR, lineWidth: AKTUAL_INNER_LINE },
    columnStyles: {
      0: { cellWidth: 12 },
      1: { cellWidth: contentW - 40 - 62 },
      2: { cellWidth: 50, halign: 'right' }
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4.5;

  ensureSpace(14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.text('3.   TOTAL HARGA BORONGAN YANG TELAH DITERBITKAN BAST-1', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  const priorText = r.priorBilledLops.length
    ? `TELKOM AKSES dan MITRA sepakat terdapat ${r.priorBilledLops.length} lokasi yang telah diproses pada batch sebelumnya (${r.priorBilledLops.map((l) => l.displayName).join(', ')}).`
    : 'TELKOM AKSES dan MITRA sepakat bahwa nilai hasil rekonsiliasi (diluar PPN) yang telah di terbitkan BAST-1 adalah sebesar Rp 0,00 (Nol rupiah)';
  y = writeJustifiedParagraph(doc, priorText, marginX + 7, y, contentW - 7, 3.6, bottomLimit, onPageBreak);
  y += 3.5;

  ensureSpace(26);
  doc.setFont('helvetica', 'bold');
  doc.text('4.   TOTAL HARGA BORONGAN YANG DAPAT DITERBITKAN BAST-1', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  y = writeJustifiedParagraph(
    doc,
    `TELKOM AKSES dan MITRA sepakat bahwa nilai hasil rekonsiliasi yang dapat diterbitkan BAST-1 adalah sebesar Rp. ${formatDotNumber(r.totalRekon.total)} (${terbilangTitleCase(r.totalRekon.total)} Rupiah) dengan rincian sebagai berikut :`,
    marginX + 7,
    y,
    contentW - 7,
    3.6,
    bottomLimit,
    onPageBreak
  );
  y += 2.2;

  const bastBody = r.billedLops.map((l, idx) => [
    { content: String(idx + 1), styles: { halign: 'center' } },
    { content: l.sto, styles: { halign: 'center' } },
    l.displayName,
    { content: `Rp   ${formatDotNumber(l.rekon.mat)}`, styles: { halign: 'right' } },
    { content: `Rp   ${formatDotNumber(l.rekon.jasa)}`, styles: { halign: 'right' } },
    { content: `Rp   ${formatDotNumber(l.rekon.total)}`, styles: { halign: 'right' } }
  ]);
  bastBody.push([
    { content: 'TOTAL', colSpan: 3, styles: { fontStyle: 'bold', halign: 'center' } },
    { content: `Rp   ${formatDotNumber(r.totalRekon.mat)}`, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: `Rp   ${formatDotNumber(r.totalRekon.jasa)}`, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: `Rp   ${formatDotNumber(r.totalRekon.total)}`, styles: { fontStyle: 'bold', halign: 'right' } }
  ]);
  autoTable(doc, {
    startY: y,
    margin: { left: marginX + 7, right: marginX + 7 },
    head: [['NO.', 'STO', 'WORK PACKAGE', 'MATERIAL', 'JASA', 'TOTAL']],
    body: bastBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.2,
      cellPadding: 1.25,
      fillColor: false,
      textColor: [15, 15, 15],
      lineColor: REKON_LINE_COLOR,
      lineWidth: AKTUAL_INNER_LINE
    },
    headStyles: { fillColor: false, fontStyle: 'bold', halign: 'center', textColor: [15, 15, 15], lineColor: REKON_LINE_COLOR, lineWidth: AKTUAL_INNER_LINE },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 18 },
      2: { cellWidth: contentW - 14 - 110 },
      3: { cellWidth: 26 },
      4: { cellWidth: 28 },
      5: { cellWidth: 28 }
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4.2;

  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.text('5.   TOTAL HARGA BORONGAN YANG BELUM DAPAT DITERBITKAN BAST-1', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  const pendingText = r.unbilledParsialLops.length
    ? `TELKOM AKSES dan MITRA sepakat terdapat ${r.unbilledParsialLops.length} lokasi berstatus PARSIAL yang belum dapat diterbitkan BAST-1: ${r.unbilledParsialLops.map((l) => l.displayName).join(', ')}.`
    : 'TELKOM AKSES dan MITRA sepakat bahwa nilai yang belum dapat diterbitkan BAST-1 adalah : NIHIL.';
  y = writeJustifiedParagraph(doc, pendingText, marginX + 7, y, contentW - 7, 3.6, bottomLimit, onPageBreak);
  y += 4.2;

  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.text('6.   WAKTU PELAKSANAAN PEKERJAAN YANG DI REKONSILIASI', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  doc.text('TELKOM AKSES dan MITRA sepakat bahwa waktu pelaksanaan pekerjaan yang direkonsiliasi adalah sebagai berikut :', marginX + 7, y);
  y += 2.4;

  const timeBody = r.billedLops.map((l, idx) => {
    const delayLabel = l.delayDays > 0 ? `-${l.delayDays} Hari` : '0 Hari';
    return [
      { content: String(idx + 1), styles: { halign: 'center' } },
      l.displayName,
      { content: formatTanggalIndonesia(l.tocIso || r.deliveryDateIso), styles: { halign: 'center' } },
      { content: l.utDateIso ? formatTanggalIndonesia(l.utDateIso) : 'DROP', styles: { halign: 'center' } },
      { content: l.lopMode === 'drop' ? 'DROP' : delayLabel, styles: { halign: 'center' } }
    ];
  });
  autoTable(doc, {
    startY: y,
    margin: { left: marginX + 7, right: marginX + 7 },
    head: [['NO', 'WORK PACKAGE (WP)', 'TOC', 'REALISASI BAUT', 'JUMLAH HARI KETERLAMBATAN']],
    body: timeBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.2,
      cellPadding: 1.3,
      fillColor: false,
      textColor: [15, 15, 15],
      lineColor: REKON_LINE_COLOR,
      lineWidth: AKTUAL_INNER_LINE
    },
    headStyles: { fillColor: false, fontStyle: 'bold', halign: 'center', textColor: [15, 15, 15], lineColor: REKON_LINE_COLOR, lineWidth: AKTUAL_INNER_LINE },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: contentW - 14 - 98 },
      2: { cellWidth: 30 },
      3: { cellWidth: 30 },
      4: { cellWidth: 28 }
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 4.4;

  ensureSpace(95);
  doc.setFont('helvetica', 'bold');
  doc.text('7.   KELENGKAPAN DOKUMEN', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  doc.text('Dokumen Test Commisioning, Uji Terima, Bill of Quantity lengkap terlampir.', marginX + 7, y);
  y += 5.0;

  doc.setFont('helvetica', 'bold');
  doc.text('8.   LAIN - LAIN', marginX, y);
  y += 3.8;
  doc.setFont('helvetica', 'normal');
  y = writeJustifiedParagraph(
    doc,
    'TELKOM AKSES dan MITRA sepakat bahwa apabila dikemudian hari ditemukan adanya perbedaan hasil rekonsiliasi dengan hasil pengecekan fisik di lapangan yang berakibat terjadinya kelebihan pembayaran Telkom Akses ke Mitra, maka Mitra bersedia mengembalikan kelebihan bayar tersebut ke Telkom Akses.',
    marginX + 7,
    y,
    contentW - 7,
    3.6,
    bottomLimit,
    onPageBreak
  );
  y += 4.2;
  doc.text('Demikian Berita Acara Rekonsiliasi ini dibuat sesuai keadaan yang sebenarnya untuk dipergunakan sebagaimana mestinya.', marginX, y);
  y += 7.5;

  drawTriangleSigBlock(doc, y, ctx, marginX + 34, pageW - marginX - 34, pageW / 2, {
    topGap: 20,
    bottomGap: 20,
    dateLine: false
  });

  const filename = buildAktualPdfFilename('ba-rekon', params.aktual, params.penetapan);
  return buildResult(doc, filename, 'portrait', { docType: 'ba-rekon' });
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generateAktualPdfByType(docType, params) {
  if (docType === 'boq-aktual') return generateBoqAktualPdf(params);
  if (docType === 'boq-tk') return generateBoqTambahKurangPdf(params);
  if (docType === 'rekon-1') return generateLampiranRekon1Pdf(params);
  if (docType === 'rekon-2') return generateLampiranRekon2Pdf(params);
  return generateBaRekonPdf(params);
}

export function downloadAktualPdfByType(docType, params) {
  const result = generateAktualPdfByType(docType, params);
  triggerDownload(result.blob, result.filename);
  return result;
}
