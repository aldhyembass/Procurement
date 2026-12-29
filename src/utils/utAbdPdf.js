import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatTanggalIndonesia,
  resolvePenetapanSignatory,
  resolveTerritoryByDate,
  terbilangTitleCase
} from './nakerStore.js';
import { filterApplicableAmendments } from './penetapanPdf.js';
import { formatOspFoId } from './ospFoIds.js';
import { formatLopDisplayName } from './ospFoValidation.js';
import {
  UNIFORM_TABLE_LINE_COLOR,
  UNIFORM_TABLE_LINE_WIDTH,
  writeJustifiedNumberedItem,
  writeJustifiedParagraph
} from './pdfJustify.js';
import { stampManualPageNumbers } from './pdfKeepTogether.js';
import { resolveDefaultUtSignatories } from './utAbdStore.js';

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

function slugify(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

export function formatHariTanggalTerbilang(isoDate) {
  const match = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return {
      hari: '-',
      tglTerbilang: '-',
      bulan: '-',
      tahunTerbilang: '-',
      shortSlash2: '-',
      shortSlash4: '-',
      fullId: '-'
    };
  }
  const yyyy = Number(match[1]);
  const mm = Number(match[2]);
  const dd = Number(match[3]);
  const dt = new Date(yyyy, mm - 1, dd);
  const hari = HARI_ID[dt.getDay()] || '-';
  const bulan = BULAN_ID[mm - 1] || '-';
  const dStr = String(dd).padStart(2, '0');
  const mStr = String(mm).padStart(2, '0');
  const yy = String(yyyy).slice(-2);

  return {
    hari,
    tglTerbilang: terbilangTitleCase(dd),
    bulan,
    tahunTerbilang: terbilangTitleCase(yyyy),
    shortSlash2: `${dStr}/${mStr}/${yy}`,
    shortSlash4: `${dStr}/${mStr}/${yyyy}`,
    fullId: formatTanggalIndonesia(isoDate)
  };
}

export function buildBautPdfFilename(utAbd, group, penetapan) {
  const rawUt = utAbd?.id || formatOspFoId('ujiTerima', penetapan?.id || '0000');
  const utId = slugify(String(rawUt).toUpperCase()) || 'UT0000';
  const grp = group?.groupIndex || 1;
  const datePart = String(group?.utDateIso || '').replace(/[^0-9]/g, '') || 'DATE';
  const branch = slugify(penetapan?.branch || 'Sulbagsel') || 'Sulbagsel';
  return `BAUT_${utId}_Klp${grp}_${datePart}_${branch}.pdf`;
}

export function buildBaAbdPdfFilename(utAbd, penetapan) {
  const rawUt = utAbd?.id || formatOspFoId('ujiTerima', penetapan?.id || '0000');
  const utId = slugify(String(rawUt).toUpperCase()) || 'UT0000';
  const datePart = String(utAbd?.baAbdDateIso || '').replace(/[^0-9]/g, '') || 'DATE';
  const branch = slugify(penetapan?.branch || 'Sulbagsel') || 'Sulbagsel';
  return `BA_ABD_${utId}_${datePart}_${branch}.pdf`;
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
  doc.line(startX, y + 0.9, startX + w, y + 0.9);
}

function drawStrikethroughWord(doc, text, x, y, fontSize = 9.5) {
  const w = doc.getTextWidth(text);
  doc.text(text, x, y);
  const strikeY = y - fontSize * 0.11;
  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.35);
  doc.line(x - 0.3, strikeY, x + w + 0.3, strikeY);
  return w;
}

function buildUtPdfContext({ utAbd, pesanan, kesanggupan, penetapan, mitra, nakerData, docDateIso }) {
  const branch = penetapan?.branch || 'Makassar';
  const effectiveDateIso = docDateIso || pesanan?.deliveryDate || penetapan?.tanggalAkhir || penetapan?.tanggalMulai || '';
  const territory = resolveTerritoryByDate(effectiveDateIso, branch);
  const amandemen = filterApplicableAmendments(mitra?.amandemen, effectiveDateIso);
  const defaults = resolveDefaultUtSignatories({ nakerData, docDateIso: effectiveDateIso, branch });
  const gmSignatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: effectiveDateIso,
    nilaiTotal: 0,
    branch
  });

  const savedSig = utAbd?.signatories || {};
  const waspang = savedSig.waspang?.nama
    ? {
        nama: String(savedSig.waspang.nama).trim(),
        jabatan: String(savedSig.waspang.jabatan || 'WASPANG TA').trim(),
        nik: String(savedSig.waspang.nik || '').trim()
      }
    : defaults.waspang;
  const so = savedSig.so?.nama
    ? {
        nama: String(savedSig.so.nama).trim(),
        jabatan: String(savedSig.so.jabatan || defaults.so.jabatan).trim(),
        nik: String(savedSig.so.nik || '').trim()
      }
    : defaults.so;

  const nomorKontrak = String(mitra?.kontrak || '-').trim() || '-';
  const tanggalKontrak = String(mitra?.tanggalKontrak || '-').trim() || '-';
  const nomorPesanan = String(pesanan?.nomorPesanan || pesanan?.poId || '-').trim() || '-';
  const tanggalPesananIso = pesanan?.tanggalPesanan || kesanggupan?.tanggalKesanggupan || penetapan?.tanggalMulai || '';
  const tanggalPesananId = formatTanggalIndonesia(tanggalPesananIso);
  const mitraNamaUpper = String(mitra?.nama || penetapan?.mitra || '-').trim().toUpperCase();
  const mitraPimpinanUpper = String(mitra?.pimpinan || '-').trim().toUpperCase();
  const mitraJabatanUpper = String(mitra?.jabatan || 'DIREKTUR').trim().toUpperCase();
  const namaPekerjaan = String(penetapan?.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO')
    .replace(/\s+/g, ' ')
    .trim();

  const rawAllLops = Array.isArray(penetapan?.lokasi) ? penetapan.lokasi : [];
  const allLocations = rawAllLops
    .filter((lok) => String(lok?.wbs || '').trim())
    .map((lok) => ({
      wbs: String(lok.wbs).trim(),
      pid: String(lok.pid || '-').trim() || '-',
      displayName: formatLopDisplayName(lok.namaLop, lok.siteId).replace(/\s+/g, ' ').trim() || '-'
    }));

  return {
    effectiveDateIso,
    dateInfo: formatHariTanggalTerbilang(effectiveDateIso),
    branch,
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
    allLocations,
    waspang,
    so,
    gmSignatory
  };
}

function drawDocumentHeader(doc, { mainTitle, nomorLabel, pageW, marginX, startY }) {
  let y = startY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 15, 15);
  const titleLines = doc.splitTextToSize(mainTitle, pageW - marginX * 2);
  for (const line of titleLines) {
    doc.text(line, pageW / 2, y, { align: 'center' });
    y += 4.5;
  }

  doc.setFontSize(9.2);
  doc.text('BERDASARKAN', pageW / 2, y, { align: 'center' });
  y += 4.2;

  const subTitle =
    'PERJANJIAN KERJA SAMA KONTRAK HARGA SATUAN (KHS) PEKERJAAN PENGADAAN DAN/ATAU PEMASANGAN OUTSIDE PLANT FIBER OPTIK (OSP-FO)';
  const subLines = doc.splitTextToSize(subTitle, pageW - marginX * 2 - 4);
  for (const line of subLines) {
    doc.text(line, pageW / 2, y, { align: 'center' });
    y += 4.0;
  }

  doc.setFontSize(9.4);
  doc.text(`Nomor : ${nomorLabel || '-'}`, pageW / 2, y + 0.6, { align: 'center' });
  y += 3.8;

  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageW - marginX, y);
  return y + 4.8;
}

function drawMetadataRows(doc, rows, { marginX, pageW, startY, bottomLimit, onPageBreak }) {
  const labelW = 54;
  const colonX = marginX + labelW;
  const valX = colonX + 3.2;
  const valW = pageW - marginX - valX;
  const fontSize = 8.4;
  const lineH = 3.7;
  let y = startY;

  doc.setFontSize(fontSize);
  doc.setTextColor(15, 15, 15);

  for (const row of rows) {
    doc.setFont('helvetica', 'normal');
    const valLines = doc.splitTextToSize(String(row.value || '-'), valW);
    const needed = valLines.length * lineH + 0.9;
    if (y + needed > bottomLimit && typeof onPageBreak === 'function') {
      y = onPageBreak();
      doc.setFontSize(fontSize);
    }

    doc.setFont('helvetica', row.boldLabel ? 'bold' : 'normal');
    doc.text(row.label, marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.text(':', colonX, y);
    for (let i = 0; i < valLines.length; i += 1) {
      doc.text(valLines[i], valX, y);
      y += lineH;
    }
    y += 0.55;
  }

  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.28);
  doc.line(marginX, y + 0.8, pageW - marginX, y + 0.8);
  return y + 6.0;
}

function drawRichRunsLine(doc, tokens, startX, y, fontSize) {
  let cursorX = startX;
  for (const tok of tokens) {
    doc.setFont('helvetica', tok.bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    if (tok.strike) {
      cursorX += drawStrikethroughWord(doc, tok.text, cursorX, y, fontSize);
    } else {
      doc.text(tok.text, cursorX, y);
      cursorX += doc.getTextWidth(tok.text);
    }
  }
}

function writeRichNumberedItem(doc, prefix, segments, x, hangX, y, maxW, lineH, fontSize, bottomLimit, onPageBreak) {
  const bodyW = maxW - (hangX - x);
  const words = [];
  for (const seg of segments) {
    const pieces = String(seg.text || '').split(/(\s+)/);
    for (const p of pieces) {
      if (!p) continue;
      words.push({
        text: p,
        bold: Boolean(seg.bold),
        strike: Boolean(seg.strike),
        isSpace: /^\s+$/.test(p)
      });
    }
  }

  const lines = [];
  let curLine = [];
  let curW = 0;

  for (const w of words) {
    doc.setFont('helvetica', w.bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const wWidth = doc.getTextWidth(w.text);
    if (w.isSpace && curLine.length === 0) continue;
    if (!w.isSpace && curLine.length > 0 && curW + wWidth > bodyW) {
      while (curLine.length && curLine[curLine.length - 1].isSpace) {
        curLine.pop();
      }
      lines.push(curLine);
      curLine = [w];
      curW = wWidth;
    } else {
      curLine.push(w);
      curW += wWidth;
    }
  }
  while (curLine.length && curLine[curLine.length - 1].isSpace) {
    curLine.pop();
  }
  if (curLine.length) lines.push(curLine);

  let curY = y;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(fontSize);
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > bottomLimit && typeof onPageBreak === 'function') {
      curY = onPageBreak();
    }
    if (i === 0 && prefix) {
      doc.setFont('helvetica', 'normal');
      doc.text(prefix, x, curY);
    }
    drawRichRunsLine(doc, lines[i], hangX, curY, fontSize);
    curY += lineH;
  }
  return curY;
}

export function generateBautPdf({
  group,
  utAbd,
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  nakerData
} = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 15;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 18;
  const groupDateIso = group?.utDateIso || utAbd?.baAbdDateIso || pesanan?.deliveryDate || '';

  const ctx = buildUtPdfContext({
    utAbd,
    pesanan,
    kesanggupan,
    penetapan,
    mitra,
    nakerData,
    docDateIso: groupDateIso
  });

  const onPageBreak = () => {
    doc.addPage('a4', 'portrait');
    return 18;
  };

  let y = drawDocumentHeader(doc, {
    mainTitle: 'BERITA ACARA UJI TERIMA (BAUT)',
    nomorLabel: group?.nomorBaut || '-',
    pageW,
    marginX,
    startY: 16
  });

  const groupLops = Array.isArray(group?.lops) ? group.lops : [];
  const groupWbsText = groupLops.map((l) => l.wbs).filter(Boolean).join(', ') || '-';
  const groupSiteText =
    groupLops
      .map((l) => String(l.displayName || l.namaLop || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(', ') || '-';

  const metaRows = [
    { label: 'NOMOR PERJANJIAN', value: `${ctx.nomorKontrak}, ${ctx.tanggalKontrak}`, boldLabel: true },
    ...ctx.amandemen.map((amd, idx) => ({
      label: `AMANDEMEN KHS -${idx + 1}`,
      value: `${amd.nomor || '-'}, tanggal ${amd.tanggal || '-'}`,
      boldLabel: true
    })),
    { label: 'NOMOR SURAT PESANAN', value: `${ctx.nomorPesanan}, ${ctx.tanggalPesananId}`, boldLabel: true },
    { label: 'PEKERJAAN', value: ctx.namaPekerjaan, boldLabel: true },
    { label: 'PELAKSANA PEKERJAAN', value: `${ctx.mitraNamaUpper} (selanjutnya disebut MITRA)`, boldLabel: true },
    { label: ctx.territory.topLabelUpper, value: ctx.territory.topValueUpper, boldLabel: true },
    { label: ctx.territory.subLabelUpper, value: ctx.territory.branchUpper, boldLabel: true },
    { label: 'ID PROJECT', value: groupWbsText, boldLabel: true },
    { label: 'SITE NAME', value: groupSiteText, boldLabel: true },
    { label: 'STO *', value: ctx.territory.branchUpper, boldLabel: true }
  ];

  y = drawMetadataRows(doc, metaRows, {
    marginX,
    pageW,
    startY: y,
    bottomLimit,
    onPageBreak
  });

  const bodyFont = 8.9;
  const bodyLineH = 4.15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFont);
  doc.setTextColor(15, 15, 15);

  const openText = `Pada hari ini, ${ctx.dateInfo.hari} tanggal ${ctx.dateInfo.tglTerbilang} bulan ${ctx.dateInfo.bulan} tahun ${ctx.dateInfo.tahunTerbilang} (${ctx.dateInfo.shortSlash2}), bertempat di Ruang Rapat PT. TELKOM AKSES, telah dilakukan perhitungan nilai akhir (rekonsiliasi) pelaksanaan pekerjaan dengan rincian adalah sebagai berikut:`;
  y = writeJustifiedParagraph(doc, openText, marginX, y, contentW, bodyLineH, bottomLimit, onPageBreak);
  y += 2.6;

  const p1Text = `Berdasarkan hasil pemeriksaan yang dilaksanakan pada tanggal ${ctx.dateInfo.fullId}, oleh Tim Uji Terima terhadap Pekerjaan ${ctx.namaPekerjaan} yang dilaksanakan oleh ${ctx.mitraNamaUpper} berdasarkan Perjanjian Kerjasama Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor : ${ctx.nomorKontrak}, ${ctx.tanggalKontrak} dan Surat Pesanan, Nomor : ${ctx.nomorPesanan}, ${ctx.tanggalPesananId}.`;
  y = writeJustifiedNumberedItem(doc, '1.', p1Text, marginX + 2, marginX + 10, y, contentW - 2, bodyLineH, bottomLimit, onPageBreak);
  y += 2.4;

  const p2Segments = [
    { text: 'Bahwa Pekerjaan tersebut diatas dinyatakan ' },
    { text: 'TELAH/', bold: true },
    { text: 'BELUM', bold: true, strike: true },
    {
      text: ' sesuai dengan spesifikasi teknis yang ditentukan di dalam Perjanjian Kerjasama Pekerjaan Pengadaan Barang dan/atau Jasa Pemasangan Outside Plant Fiber Optik (OSP-FO) serta Surat Pesanan, dan dinyatakan:'
    }
  ];
  y = writeRichNumberedItem(doc, '2.', p2Segments, marginX + 2, marginX + 10, y, contentW - 2, bodyLineH, bodyFont, bottomLimit, onPageBreak);
  y += 5.0;

  if (y + 8 > bottomLimit) y = onPageBreak();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  const d1 = 'DITERIMA / ';
  const d2 = 'DITOLAK';
  const totalDecisionW = doc.getTextWidth(d1) + doc.getTextWidth(d2);
  const decisionX = pageW / 2 - totalDecisionW / 2;
  doc.text(d1, decisionX, y);
  drawStrikethroughWord(doc, d2, decisionX + doc.getTextWidth(d1), y, 9.8);
  y += 8.2;

  // Allow BAUT signatures to split 2+2 across pages so page 1 avoids large empty trailing gaps.
  const p3Text =
    'Apabila berdasarkan Uji Terima terdapat penggantian dan/atau perbaikan, maka penggantian dan/atau perbaikan tersebut dituangkan pada Lembar Catatan Hasil Uji Terima dalam Lampiran Berita Acara Uji Terima ini dan wajib diperbaiki secepatnya.';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFont);
  const p3Lines = doc.splitTextToSize(p3Text, contentW - 10);
  const p3Height = p3Lines.length * bodyLineH;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const mitraNameLines = doc.splitTextToSize(ctx.mitraNamaUpper, 74);
  doc.setFontSize(8.4);
  const waspangJabLines = doc.splitTextToSize(ctx.waspang.jabatan.toUpperCase(), 74);
  const mitraJabLines = doc.splitTextToSize(ctx.mitraJabatanUpper, 74);
  const topExtraMitraH = Math.max(0, mitraNameLines.length - 1) * 4.0;
  const topJabH = Math.max(waspangJabLines.length, mitraJabLines.length, 1) * 3.8;
  const topSigGap = 23;
  const topSigHeight = 4.3 + 4.3 + topExtraMitraH + topSigGap + 4.3 + topJabH;

  if (y + p3Height + 7.5 + topSigHeight > bottomLimit) {
    y = onPageBreak();
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFont);
  y = writeJustifiedNumberedItem(doc, '3.', p3Text, marginX + 2, marginX + 10, y, contentW - 2, bodyLineH, bottomLimit, onPageBreak);
  y += 7.5;

  const leftColX = marginX + 36;
  const rightColX = pageW - marginX - 36;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('TIM UJI TERIMA', leftColX, y, { align: 'center' });
  doc.text('MITRA', rightColX, y, { align: 'center' });
  y += 4.3;
  doc.text('PT. TELKOM AKSES', leftColX, y, { align: 'center' });
  doc.text(mitraNameLines, rightColX, y, { align: 'center' });
  y += topExtraMitraH + topSigGap;

  drawUnderlineBoldText(doc, ctx.waspang.nama.toUpperCase(), leftColX, y, 'center');
  drawUnderlineBoldText(doc, ctx.mitraPimpinanUpper, rightColX, y, 'center');
  y += 4.3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.text(waspangJabLines, leftColX, y, { align: 'center' });
  doc.text(mitraJabLines, rightColX, y, { align: 'center' });
  y += topJabH + 9.5;

  doc.setFontSize(8.1);
  const soJabLines = doc.splitTextToSize(ctx.so.jabatan.toUpperCase(), 76);
  const gmJabLines = doc.splitTextToSize(String(ctx.gmSignatory.jabatan || '').toUpperCase(), 76);
  const bottomJabH = Math.max(soJabLines.length, gmJabLines.length, 1) * 3.8;
  const bottomSigGap = 24;
  const bottomSigHeight = 7 + bottomSigGap + 4.3 + bottomJabH + 2;

  if (y + bottomSigHeight > bottomLimit) {
    y = onPageBreak();
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.9);
  doc.text('Mengetahui/Menyetujui', pageW / 2, y, { align: 'center' });
  y += 7;

  doc.setFontSize(8.8);
  doc.text('PT. TELKOM AKSES', leftColX, y, { align: 'center' });
  doc.text('PT. TELKOM AKSES', rightColX, y, { align: 'center' });
  y += bottomSigGap;

  drawUnderlineBoldText(doc, ctx.so.nama.toUpperCase(), leftColX, y, 'center');
  drawUnderlineBoldText(doc, ctx.gmSignatory.nama.toUpperCase(), rightColX, y, 'center');
  y += 4.3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.text(soJabLines, leftColX, y, { align: 'center' });
  doc.text(gmJabLines, rightColX, y, { align: 'center' });

  stampManualPageNumbers(doc, { marginRight: marginX, bottomOffset: 8, fontSize: 8 });
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const filename = buildBautPdfFilename(utAbd, group, penetapan);

  return {
    blob,
    arrayBuffer,
    filename,
    pageCount: doc.getNumberOfPages(),
    groupIndex: group?.groupIndex || 1,
    utDateIso: groupDateIso,
    signatory: ctx.gmSignatory
  };
}

export function generateBaAbdPdf({
  utAbd,
  pesanan,
  kesanggupan,
  penetapan,
  mitra,
  nakerData
} = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 15;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 18;
  const baAbdDateIso = utAbd?.baAbdDateIso || pesanan?.deliveryDate || penetapan?.tanggalAkhir || '';

  const ctx = buildUtPdfContext({
    utAbd,
    pesanan,
    kesanggupan,
    penetapan,
    mitra,
    nakerData,
    docDateIso: baAbdDateIso
  });

  const onPageBreak = () => {
    doc.addPage('a4', 'portrait');
    return 18;
  };

  let y = drawDocumentHeader(doc, {
    mainTitle: 'BERITA ACARA SERAH TERIMA GAMBAR AKHIR PELAKSANAAN PEKERJAAN (AS-BUILT DRAWING)',
    nomorLabel: utAbd?.nomorBaAbd || '-',
    pageW,
    marginX,
    startY: 16
  });

  // Include every location from the job in BA ABD, including DROP and PARSIAL LOPs.
  const allWbsText = ctx.allLocations.map((l) => l.wbs).filter(Boolean).join(', ') || '-';
  const metaRows = [
    { label: 'NOMOR PERJANJIAN', value: `${ctx.nomorKontrak}, ${ctx.tanggalKontrak}`, boldLabel: true },
    ...ctx.amandemen.map((amd, idx) => ({
      label: `Amandemen KHS -${idx + 1}`,
      value: `${amd.nomor || '-'}, ${amd.tanggal || '-'}`,
      boldLabel: true
    })),
    { label: 'NOMOR SURAT PESANAN', value: `${ctx.nomorPesanan}, ${ctx.tanggalPesananId}`, boldLabel: true },
    { label: 'PEKERJAAN *', value: ctx.namaPekerjaan, boldLabel: true },
    { label: 'PELAKSANA PEKERJAAN', value: `${ctx.mitraNamaUpper} (selanjutnya disebut MITRA)`, boldLabel: true },
    { label: ctx.territory.topLabelUpper, value: ctx.territory.topValueUpper, boldLabel: true },
    { label: ctx.territory.subLabelUpper, value: ctx.territory.branchUpper, boldLabel: true },
    { label: 'ID PROJECT', value: allWbsText, boldLabel: true }
  ];

  y = drawMetadataRows(doc, metaRows, {
    marginX,
    pageW,
    startY: y,
    bottomLimit,
    onPageBreak
  });

  const bodyFont = 8.7;
  const bodyLineH = 4.0;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFont);
  doc.setTextColor(15, 15, 15);
  doc.text('Kami yang bertanda tangan dibawah ini:', marginX, y);
  y += 5.2;

  const drawParty = (num, name, jabatan, representLine) => {
    if (y + 14 > bottomLimit) y = onPageBreak();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodyFont);
    doc.text(`${num}.`, marginX + 10, y);
    doc.text('Nama', marginX + 20, y);
    doc.text(':', marginX + 41, y);
    doc.setFont('helvetica', 'bold');
    doc.text(name, marginX + 44, y);
    y += bodyLineH;

    doc.setFont('helvetica', 'normal');
    doc.text('Jabatan', marginX + 20, y);
    doc.text(':', marginX + 41, y);
    doc.setFont('helvetica', 'bold');
    doc.text(jabatan, marginX + 44, y);
    y += bodyLineH;

    doc.setFont('helvetica', 'normal');
    const repLines = doc.splitTextToSize(representLine, contentW - 20);
    for (const line of repLines) {
      doc.text(line, marginX + 20, y);
      y += bodyLineH;
    }
    y += 2.2;
  };

  drawParty(
    1,
    ctx.mitraPimpinanUpper,
    ctx.mitraJabatanUpper,
    `Dalam hal ini mewakili ${ctx.mitraNamaUpper} yang selanjutnya disebut MITRA.`
  );
  drawParty(
    2,
    ctx.waspang.nama.toUpperCase(),
    ctx.waspang.jabatan.toUpperCase(),
    'Dalam hal ini mewakili PT. TELKOM AKSES yang selanjutnya disebut TELKOM AKSES.'
  );

  y += 1.6;
  const openText = `Pada hari ini ${ctx.dateInfo.hari} tanggal ${ctx.dateInfo.tglTerbilang} bulan ${ctx.dateInfo.bulan} tahun ${ctx.dateInfo.tahunTerbilang} (${ctx.dateInfo.shortSlash4}) MITRA menyerahkan kepada TELKOM AKSES berupa gambar akhir pelaksanaan Pekerjaan (as built drawing) untuk Pekerjaan ${ctx.namaPekerjaan} sesuai dengan Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor: ${ctx.nomorKontrak}, ${ctx.tanggalKontrak}, Surat Pesanan, Nomor: ${ctx.nomorPesanan}, ${ctx.tanggalPesananId}, adalah sebagai berikut :`;
  y = writeJustifiedParagraph(doc, openText, marginX, y, contentW, bodyLineH, bottomLimit, onPageBreak);
  y += 3.0;

  const tableRows = ctx.allLocations.length
    ? ctx.allLocations.map((loc, idx) => [
        String(idx + 1),
        loc.displayName,
        ctx.territory.branchUpper
      ])
    : [['1', '-', ctx.territory.branchUpper]];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 18 },
    head: [['NO', 'LOKASI', 'STO']],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: [15, 15, 15],
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH,
      cellPadding: { top: 1.8, right: 2.5, bottom: 1.8, left: 2.5 },
      valign: 'middle'
    },
    headStyles: {
      fillColor: [242, 245, 244],
      textColor: [15, 15, 15],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: UNIFORM_TABLE_LINE_COLOR,
      lineWidth: UNIFORM_TABLE_LINE_WIDTH
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: contentW - 52, halign: 'center' },
      2: { cellWidth: 38, halign: 'center' }
    }
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 5.5;
  if (y + 20 > bottomLimit) y = onPageBreak();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFont);
  doc.text('Gambar akhir pelaksanaan Pekerjaan (as built drawing), antara lain:', marginX, y);
  y += 4.6;

  const checklist = [
    ['1)', 'Koordinat atau rute object hasil pekerjaan yang sesuai dengan kondisi di lapangan.'],
    ['2)', 'Penamaan (Label) yang sesuai dengan standar penamaan Integrated Optical Distribution Network (I-ODN) dan sama dengan yang terpasang secara fisik di lapangan.'],
    ['3)', 'Spesifikasi Barang/Material (Perangkat Telekomunikasi) sesuai yang terpasang di lapangan.'],
    ['4)', 'Management Core yang menjelaskan konektivitas core secara end-to-end sebagai syarat go live.']
  ];
  for (const [label, desc] of checklist) {
    y = writeJustifiedNumberedItem(doc, label, desc, marginX + 10, marginX + 20, y, contentW - 10, bodyLineH, bottomLimit, onPageBreak);
    y += 1.2;
  }

  y += 3.5;
  const closingText =
    'Demikian Berita Acara Serah Terima Gambar Akhir Pelaksanaan Pekerjaan (As-Built Drawing) ini dibuat dalam keadaan sebenarnya dan untuk dipergunakan sebagaimana mestinya.';
  const closingLines = doc.splitTextToSize(closingText, contentW);
  const sigHeight = 76;
  const neededTail = closingLines.length * bodyLineH + 6 + sigHeight;
  if (y + neededTail > bottomLimit) {
    y = onPageBreak();
  }

  y = writeJustifiedParagraph(doc, closingText, marginX, y, contentW, bodyLineH, bottomLimit, onPageBreak);
  y += 7.5;

  const leftColX = marginX + 36;
  const rightColX = pageW - marginX - 36;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('PT. TELKOM AKSES', leftColX, y, { align: 'center' });
  doc.text(ctx.mitraNamaUpper, rightColX, y, { align: 'center', maxWidth: 74 });
  y += 24;

  drawUnderlineBoldText(doc, ctx.waspang.nama.toUpperCase(), leftColX, y, 'center');
  drawUnderlineBoldText(doc, ctx.mitraPimpinanUpper, rightColX, y, 'center');
  y += 4.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.text(ctx.waspang.jabatan.toUpperCase(), leftColX, y, { align: 'center', maxWidth: 74 });
  doc.text(ctx.mitraJabatanUpper, rightColX, y, { align: 'center', maxWidth: 74 });
  y += 9.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('Mengetahui,', pageW / 2, y, { align: 'center' });
  y += 24;

  drawUnderlineBoldText(doc, ctx.gmSignatory.nama.toUpperCase(), pageW / 2, y, 'center');
  y += 4.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.text(String(ctx.gmSignatory.jabatan || '').toUpperCase(), pageW / 2, y, { align: 'center', maxWidth: 96 });

  stampManualPageNumbers(doc, { marginRight: marginX, bottomOffset: 8, fontSize: 8 });
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const filename = buildBaAbdPdfFilename(utAbd, penetapan);

  return {
    blob,
    arrayBuffer,
    filename,
    pageCount: doc.getNumberOfPages(),
    baAbdDateIso,
    signatory: ctx.gmSignatory
  };
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBautPdf(params) {
  const result = generateBautPdf(params);
  triggerBlobDownload(result.blob, result.filename);
  return result;
}

export function downloadBaAbdPdf(params) {
  const result = generateBaAbdPdf(params);
  triggerBlobDownload(result.blob, result.filename);
  return result;
}
