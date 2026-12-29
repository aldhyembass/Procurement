import { jsPDF } from 'jspdf';
import {
  formatDotNumber,
  formatTanggalIndonesia,
  resolvePenetapanSignatory,
  terbilangTitleCase
} from './nakerStore.js';
import { computeLopSummaries } from './kesanggupanStore.js';
import { formatOspFoId } from './ospFoIds.js';
import { measureParagraphsHeight, stampManualPageNumbers } from './pdfKeepTogether.js';
import { writeJustifiedNumberedItem, writeJustifiedParagraph } from './pdfJustify.js';

function slugify(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function buildKesanggupanPdfFilename(record, version = 'myta') {
  const ver = String(version || 'myta').toLowerCase() === 'manual' ? 'MANUAL' : 'MYTA';
  const id = slugify(formatOspFoId('kesanggupan', record?.id || record?.penetapanId || '0000')) || 'KSG0000';
  const branch = slugify(record?.branch || 'Sulbagsel') || 'Sulbagsel';
  const mitra = slugify(record?.mitra || 'Mitra') || 'Mitra';
  return `Surat_Kesanggupan_${id}_${ver}_${branch}_${mitra}.pdf`;
}

function formatPersonTitleCase(str) {
  const raw = String(str || '').trim();
  if (!raw || raw === '-') return '-';
  return raw
    .split(/\s+/)
    .map((word) => {
      if (!word) return '';
      if (/^[A-Za-z](?:\.[A-Za-z])+\.?$/.test(word)) {
        return word.toUpperCase();
      }
      if (/^(?:PT|CV|UD|H|HJ|IR|DR|DRA|DRS)\.?$/i.test(word)) {
        return word.length <= 3 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word;
      }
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
  const lineY = pageH - 13.5;
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.28);
  doc.line(16, lineY, pageW - 16, lineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 30, 30);
  doc.text(`${pageNum} / ${totalPages}`, pageW - 16, pageH - 9.2, { align: 'right' });
}

function pdfEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function writeRichParagraph(doc, segments, x, y, maxW, lineH, bottomLimit, onPageBreak, fontSize = 9.5) {
  const tokens = [];
  for (const seg of segments) {
    const text = String(seg?.text || '');
    if (!text) continue;
    const bold = Boolean(seg?.bold);
    const parts = text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      const isSpace = /^\s+$/.test(part);
      tokens.push({
        text: isSpace ? ' ' : part,
        bold,
        isSpace
      });
    }
  }

  doc.setFontSize(fontSize);
  const measure = (tok) => {
    doc.setFont('helvetica', tok.bold ? 'bold' : 'normal');
    return doc.getTextWidth(tok.text);
  };

  // Reserve a slight margin buffer so wider substituted Helvetica glyphs stay inside maxW.
  const wrapW = maxW * 0.975;
  const lines = [];
  let line = [];
  let lineW = 0;

  for (const tok of tokens) {
    if (tok.isSpace && line.length === 0) continue;
    const w = measure(tok);
    if (line.length > 0 && !tok.isSpace && lineW + w > wrapW) {
      while (line.length > 0 && line[line.length - 1].isSpace) {
        line.pop();
      }
      lines.push(line);
      line = [tok];
      lineW = w;
    } else {
      line.push(tok);
      lineW += w;
    }
  }
  while (line.length > 0 && line[line.length - 1].isSpace) {
    line.pop();
  }
  if (line.length > 0) lines.push(line);

  const normFontId = doc.internal.getFont('helvetica', 'normal').id;
  const boldFontId = doc.internal.getFont('helvetica', 'bold').id;
  const k = doc.internal.scaleFactor;
  const pageH = doc.internal.pageSize.getHeight();

  let curY = y;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const l = lines[lineIdx];
    if (curY > bottomLimit) {
      curY = onPageBreak();
    }
    const runs = [];
    for (const tok of l) {
      const prev = runs[runs.length - 1];
      if (prev && prev.bold === tok.bold) {
        prev.text += tok.text;
      } else {
        runs.push({ text: tok.text, bold: tok.bold });
      }
    }

    let exactLineW = 0;
    let spaceCount = 0;
    for (const run of runs) {
      doc.setFont('helvetica', run.bold ? 'bold' : 'normal');
      exactLineW += doc.getTextWidth(run.text);
      spaceCount += (run.text.match(/ /g) || []).length;
    }
    doc.setFont('helvetica', 'normal');
    const spaceW = Math.max(doc.getTextWidth(' '), 0.6);
    const maxExtraMm = Math.max(3.0, spaceW * 4.2);
    const isLastLine = lineIdx === lines.length - 1;
    const extraMm = !isLastLine && spaceCount > 0 ? (maxW - exactLineW) / spaceCount : 0;
    const applyTw = extraMm > 0.02 && extraMm <= maxExtraMm;

    const xPt = (x * k).toFixed(3);
    const yPt = ((pageH - curY) * k).toFixed(3);
    const ops = ['BT', '0.059 g', `${xPt} ${yPt} Td`];
    if (applyTw) {
      ops.push(`${(extraMm * k).toFixed(4)} Tw`);
    }
    for (const run of runs) {
      ops.push(`/${run.bold ? boldFontId : normFontId} ${fontSize} Tf`);
      ops.push(`(${pdfEscape(run.text)}) Tj`);
    }
    if (applyTw) {
      ops.push('0 Tw');
    }
    ops.push('ET');
    doc.internal.out(ops.join('\n'));
    curY += lineH;
  }
  doc.setFont('helvetica', 'normal');
  return curY;
}

function writeLabeledRow(doc, label, value, x, colonX, valX, y, maxValW, lineH, bottomLimit, onPageBreak, options = {}) {
  const { valueBold = false, labelBold = false } = options;
  doc.setFont('helvetica', labelBold ? 'bold' : 'normal');
  let curY = y;
  if (curY > bottomLimit) {
    curY = onPageBreak();
  }
  doc.setFont('helvetica', labelBold ? 'bold' : 'normal');
  doc.text(label, x, curY);
  doc.setFont('helvetica', valueBold ? 'bold' : 'normal');
  doc.text(':', colonX, curY);
  const lines = doc.splitTextToSize(String(value || '-'), maxValW);
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0 && curY > bottomLimit) {
      curY = onPageBreak();
    }
    doc.setFont('helvetica', valueBold ? 'bold' : 'normal');
    doc.text(lines[i], valX, curY);
    curY += lineH;
  }
  doc.setFont('helvetica', 'normal');
  return curY;
}

function buildKesanggupanContext({ kesanggupan, penetapan, mitra, khsData, nakerData }) {
  const summary = computeLopSummaries(penetapan, khsData);
  const total = summary.total;
  const grandTotal = summary.grandTotal;
  const branch = penetapan?.branch || 'Makassar';
  const signatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: penetapan?.tanggalMulai || '',
    nilaiTotal: total,
    branch
  });

  const mitraNama = String(mitra?.nama || penetapan?.mitra || '-').trim() || '-';
  const mitraPimpinan = String(mitra?.pimpinan || '-').trim() || '-';
  const mitraJabatan = String(mitra?.jabatan || 'DIREKTUR').trim() || 'DIREKTUR';
  const mitraAlamat = String(mitra?.alamat || '-').trim() || '-';
  const mitraTelp = String(mitra?.telepon || '0').trim() || '0';
  const mitraFax = String(mitra?.fax || '0').trim() || '0';

  const tanggalKesanggupanIso = kesanggupan?.tanggalKesanggupan || penetapan?.tanggalMulai || '';
  const tanggalPenetapanIso = penetapan?.tanggalMulai || '';

  return {
    kesanggupan: kesanggupan || {},
    penetapan: penetapan || {},
    summary,
    total,
    grandTotal,
    branch,
    branchUpper: branch.toUpperCase(),
    signatory,
    recipientJabatanUpper: String(signatory.jabatan || 'GM REGIONAL SULBAGSEL').toUpperCase(),
    nomorKesanggupan: String(kesanggupan?.nomorKesanggupan || '-').trim() || '-',
    tanggalKesanggupanId: formatTanggalIndonesia(tanggalKesanggupanIso),
    nomorPenetapan: String(penetapan?.nomorSurat || '-').trim() || '-',
    tanggalPenetapanId: formatTanggalIndonesia(tanggalPenetapanIso),
    namaPekerjaan: String(penetapan?.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO').trim(),
    mitraInfo: {
      nama: mitraNama,
      pimpinan: mitraPimpinan,
      jabatan: mitraJabatan,
      alamat: mitraAlamat,
      telepon: mitraTelp,
      fax: mitraFax
    },
    mitraNamaUpper: mitraNama.toUpperCase(),
    mitraPimpinanUpper: mitraPimpinan.toUpperCase(),
    mitraPimpinanTitle: formatPersonTitleCase(mitraPimpinan),
    mitraJabatanUpper: mitraJabatan.toUpperCase(),
    mitraJabatanTitle: formatPersonTitleCase(mitraJabatan),
    mitraAlamat,
    mitraTeleponFax: `${mitraTelp} / ${mitraFax}`
  };
}

function buildKesanggupanManualPdf(ctx) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const left = 17;
  const maxW = pageW - left * 2;
  const bottomLimit = 276;

  const drawTopRule = () => {
    doc.setDrawColor(115, 115, 115);
    doc.setLineWidth(1.0);
    doc.line(left, 19, pageW - left, 19);
  };

  const newManualPage = () => {
    doc.addPage('a4', 'portrait');
    drawTopRule();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(15, 15, 15);
    return 30;
  };

  drawTopRule();
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);

  let y = 38;
  doc.text(`${ctx.branch}, ${ctx.tanggalKesanggupanId}`, left, y);
  y += 5.4;
  y = writeLabeledRow(doc, 'Nomor', ctx.nomorKesanggupan, left, 41, 45, y, maxW - (45 - left), 5.0, bottomLimit, newManualPage, {
    labelBold: true,
    valueBold: true
  });

  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.text('Kepada Yth, -', left, y);
  y += 5.1;
  doc.setFont('helvetica', 'bold');
  doc.text('PT. TELKOM AKSES', left, y);
  y += 5.1;
  doc.text(ctx.recipientJabatanUpper, left, y);

  y += 9;
  doc.setFont('helvetica', 'normal');
  doc.text('Perihal : Surat Pernyataan Kesanggupan', left, y);

  y += 9;
  doc.text('Dengan Hormat,', left, y);

  y += 8.5;
  const openingText = `Menunjuk Surat Penetapan PT. TELKOM AKSES Nomor ${ctx.nomorPenetapan}, Tanggal, ${ctx.tanggalPenetapanId}, saya yang bertanda tangan di bawah ini :`;
  y = writeJustifiedParagraph(doc, openingText, left, y, maxW, 5.2, bottomLimit, newManualPage);

  y += 4.5;
  y = writeLabeledRow(doc, 'Nama', ctx.mitraPimpinanUpper, left, 41, 45, y, maxW - (45 - left), 5.1, bottomLimit, newManualPage);
  y = writeLabeledRow(doc, 'Jabatan', ctx.mitraJabatanUpper, left, 41, 45, y, maxW - (45 - left), 5.1, bottomLimit, newManualPage);
  y = writeLabeledRow(doc, 'Alamat', ctx.mitraAlamat, left, 41, 45, y, maxW - (45 - left), 5.1, bottomLimit, newManualPage);

  y += 6.5;
  const statementText = `Dalam hal ini Bertindak untuk dan atas nama Perusahaan menyatakan kesanggupan untuk melaksanakan ${ctx.namaPekerjaan}, dengan nilai sebesar Rp. ${formatDotNumber(ctx.total)}.- (${terbilangTitleCase(ctx.total)} Rupiah) belum termasuk PPn , atau sebesar Rp. ${formatDotNumber(ctx.grandTotal)},- (${terbilangTitleCase(ctx.grandTotal)} Rupiah) sudah termasuk PPn dengan sebaik-baiknya dan penuh tanggung jawab. Bahwa Kami juga Menyatakan sanggup untuk melaksanakan pekerjaan sesuai dengan spesifikasi dan detail yang telah ditentukan oleh PT. TELKOM AKSES.`;
  y = writeJustifiedParagraph(doc, statementText, left, y, maxW, 5.25, bottomLimit, newManualPage);

  const closingText = 'Demikian Surat Pernyataan Kesanggupan ini kami buat dengan sebenar-benarnya dan tanpa tekanan maupun paksaan dari pihak manapun, atas perhatian dan kerja sama yang baik, kami ucapkan terima kasih.';
  const closingNeeded = measureParagraphsHeight(doc, [closingText], maxW, 5.25, 0) + 6.5 + 46;
  if (y + closingNeeded > bottomLimit) {
    y = newManualPage();
  } else {
    y += 5;
  }
  y = writeJustifiedParagraph(doc, closingText, left, y, maxW, 5.25, bottomLimit, newManualPage);

  y += 6.5;
  doc.setFont('helvetica', 'normal');
  doc.text('Hormat kami,', left, y);
  y += 5.3;
  doc.setFont('helvetica', 'bold');
  doc.text(ctx.mitraNamaUpper, left, y);
  // Clean blank area reserved for physical signature and materai.
  y += 32;
  drawUnderlineText(doc, ctx.mitraPimpinanUpper, left, y, 'left');
  y += 5.1;
  doc.text(ctx.mitraJabatanUpper, left, y);

  stampManualPageNumbers(doc, { marginRight: 17, bottomOffset: 7, fontSize: 8 });
  return doc;
}

function buildKesanggupanMytaPdf(ctx) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const left = 16;
  const maxW = pageW - left * 2;
  const bottomLimit = 272;

  const newMytaPage = () => {
    doc.addPage('a4', 'portrait');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 15, 15);
    return 26;
  };

  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);

  let y = 26;
  doc.text(`${ctx.branchUpper}, ${ctx.tanggalKesanggupanId}`, left, y);

  y += 8.5;
  y = writeLabeledRow(doc, 'Nomor', ctx.nomorKesanggupan, left, 64, 68, y, maxW - (68 - left), 4.6, bottomLimit, newMytaPage);
  y = writeLabeledRow(doc, 'Lampiran', '--', left, 64, 68, y, maxW - (68 - left), 4.6, bottomLimit, newMytaPage);
  y = writeLabeledRow(
    doc,
    'Perihal',
    'Surat Persetujuan dan Kesanggupan Melaksanakan Pekerjaan',
    left,
    64,
    68,
    y,
    maxW - (68 - left),
    4.6,
    bottomLimit,
    newMytaPage,
    { valueBold: true }
  );

  y += 8.5;
  doc.setFont('helvetica', 'normal');
  doc.text('Kepada Yth,', left, y);
  y += 4.7;
  doc.setFont('helvetica', 'bold');
  doc.text(ctx.recipientJabatanUpper, left, y);
  y += 4.7;
  doc.text('PT.TELKOM AKSES', left, y);

  y += 10.5;
  doc.setFont('helvetica', 'normal');
  doc.text('Dengan Hormat;', left, y);
  y += 7.2;
  doc.text('Yang bertanda tangan di bawah ini saya :', left, y);

  y += 7.0;
  y = writeLabeledRow(doc, 'Nama', ctx.mitraPimpinanTitle, left, 64, 68, y, maxW - (68 - left), 4.7, bottomLimit, newMytaPage);
  y = writeLabeledRow(doc, 'Jabatan', ctx.mitraJabatanTitle, left, 64, 68, y, maxW - (68 - left), 4.7, bottomLimit, newMytaPage);
  y = writeLabeledRow(doc, 'Nama Perusahaan', ctx.mitraNamaUpper, left, 64, 68, y, maxW - (68 - left), 4.7, bottomLimit, newMytaPage);
  y = writeLabeledRow(doc, 'Alamat', ctx.mitraAlamat, left, 64, 68, y, maxW - (68 - left), 4.7, bottomLimit, newMytaPage);
  y = writeLabeledRow(doc, 'Telepon / Fax', ctx.mitraTeleponFax, left, 64, 68, y, maxW - (68 - left), 4.7, bottomLimit, newMytaPage);

  y += 8.5;
  y = writeRichParagraph(
    doc,
    [
      { text: 'Dalam hal ini bertindak sebagai Penanggung Jawab untuk Pekerjaan ', bold: false },
      { text: ctx.namaPekerjaan, bold: true },
      {
        text: `, sesuai dengan Penetapan Surat Pesanan Pekerjaan Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO), Nomor : ${ctx.nomorPenetapan} Tanggal : ${ctx.tanggalPenetapanId}`,
        bold: false
      }
    ],
    left,
    y,
    maxW,
    4.65,
    bottomLimit,
    newMytaPage,
    9.5
  );

  y += 6.8;
  y = writeRichParagraph(
    doc,
    [
      { text: 'Sehubungan dengan hal tersebut di atas dengan ini kami menyatakan : ', bold: false },
      { text: 'Setuju dan Sanggup Untuk Melaksanakan Pekerjaan', bold: true },
      { text: ' tersebut dengan Jumlah Harga Borongan ', bold: false },
      { text: `${formatDotNumber(ctx.total)} (${terbilangTitleCase(ctx.total)} Rupiah)`, bold: true },
      { text: ' belum termasuk PPN , atau sebesar ', bold: false },
      { text: `Rp. ${formatDotNumber(ctx.grandTotal)} (${terbilangTitleCase(ctx.grandTotal)} Rupiah)`, bold: true },
      {
        text: ' sudah termasuk PPN, dan jangka waktu pelaksanaan pekerjaan sampai dengan Berita Acara Uji Terima (BAUT), dengan aturan:',
        bold: false
      }
    ],
    left,
    y,
    maxW,
    4.65,
    bottomLimit,
    newMytaPage,
    9.5
  );

  y += 3.8;
  const rules = [
    'Tidak menggunakan Project Manager yang sama dengan Surat Pesanan sebelumnya',
    'Tidak menggunakan Resource/Tenaga Kerja yang sama dengan Surat Pesanan sebelumnya dan sarana kerja yang sama dengan Surat Pesanan yang masih berjalan.'
  ];
  for (let i = 0; i < rules.length; i += 1) {
    y = writeJustifiedNumberedItem(
      doc,
      `${i + 1}.`,
      rules[i],
      24,
      29,
      y,
      maxW - (24 - left),
      4.6,
      bottomLimit,
      newMytaPage
    );
    y += 0.6;
  }

  const closingText = 'Demikian Surat Kesanggupan ini kami buat dengan sesungguhnya dan penuh rasa tanggung jawab, dan kami bersedia menerima sanksi apabila terjadi penyimpangan dalam surat pernyataan ini.';
  const closingNeeded = measureParagraphsHeight(doc, [closingText], maxW, 4.65, 0) + 6.2 + 43;
  if (y + closingNeeded > bottomLimit) {
    y = newMytaPage();
  } else {
    y += 4.6;
  }
  y = writeJustifiedParagraph(doc, closingText, left, y, maxW, 4.65, bottomLimit, newMytaPage);

  y += 6.2;
  doc.setFont('helvetica', 'normal');
  doc.text('Hormat kami,', left, y);
  y += 4.7;
  doc.text(ctx.mitraNamaUpper, left, y);
  // Clean blank area reserved for physical signature, stamp, and materai.
  y += 28;
  doc.setFont('helvetica', 'bold');
  drawUnderlineText(doc, ctx.mitraPimpinanTitle, left, y, 'left');
  y += 6.0;
  doc.text(ctx.mitraJabatanTitle, left, y);

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawMytaFooter(doc, p, totalPages);
  }

  return doc;
}

export function generateKesanggupanPdf({
  version = 'myta',
  kesanggupan,
  penetapan,
  mitra,
  khsData,
  nakerData
}) {
  const normalizedVersion = String(version || 'myta').toLowerCase() === 'manual' ? 'manual' : 'myta';
  const ctx = buildKesanggupanContext({ kesanggupan, penetapan, mitra, khsData, nakerData });
  const doc = normalizedVersion === 'manual' ? buildKesanggupanManualPdf(ctx) : buildKesanggupanMytaPdf(ctx);
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const filename = buildKesanggupanPdfFilename(
    { penetapanId: penetapan?.id || kesanggupan?.penetapanId, branch: ctx.branch, mitra: ctx.mitraInfo.nama },
    normalizedVersion
  );

  return {
    version: normalizedVersion,
    filename,
    pageCount: doc.getNumberOfPages(),
    blob,
    arrayBuffer,
    signatory: ctx.signatory,
    mitraInfo: ctx.mitraInfo
  };
}

export function downloadKesanggupanPdf(result) {
  if (!result?.blob) return false;
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename || 'Surat_Kesanggupan.pdf';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  return true;
}
