import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  TELKOM_AKSES_LOGO_DATA_URL,
  TELKOM_AKSES_LOGO_RATIO
} from '../assets/telkomAksesLogo.js';
import {
  formatCommaNumber,
  formatDotDecimal,
  formatDotNumber,
  formatTanggalIndonesia,
  getAreaNameForBranch,
  ordinalIndonesia,
  resolvePenetapanSignatory,
  resolveTembusanContext,
  terbilang,
  terbilangTitleCase
} from './nakerStore.js';
import {
  addDaysIso,
  buildKhsDesignatorIndex,
  calculateBoqRow,
  calculatePenetapanTotals,
  findKhsSheet,
  getPaketForBranch,
  JAMINAN_THRESHOLD,
  PPN_RATE
} from './penetapanStore.js';

function slugify(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function buildPenetapanPdfFilename(record, version = 'myta') {
  const ver = String(version || 'myta').toLowerCase() === 'manual' ? 'MANUAL' : 'MYTA';
  const id = slugify(record?.id || '0000') || '0000';
  const branch = slugify(record?.branch || 'Sulbagsel') || 'Sulbagsel';
  const mitra = slugify(record?.mitra || 'Mitra') || 'Mitra';
  return `Surat_Penetapan_${id}_${ver}_${branch}_${mitra}.pdf`;
}

const MONTH_NAME_MAP = {
  januari: 1,
  january: 1,
  jan: 1,
  februari: 2,
  february: 2,
  pebruari: 2,
  feb: 2,
  peb: 2,
  maret: 3,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  agustus: 8,
  august: 8,
  agu: 8,
  agt: 8,
  agust: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nopember: 11,
  nov: 11,
  nop: 11,
  desember: 12,
  december: 12,
  des: 12,
  dec: 12
};

function toClampedIso(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || y < 1900 || y > 2999) return '';
  if (!Number.isInteger(m) || m < 1 || m > 12) return '';
  if (!Number.isInteger(d)) return '';
  // Clamp impossible calendar days (e.g. 31 Juni -> 30 Juni) to prevent Date rollover.
  const maxDay = new Date(y, m, 0).getDate();
  const clampedDay = Math.min(Math.max(1, d), maxDay);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function parseContractDateToIso(tanggalStr, nomorStr = '') {
  const raw = String(tanggalStr || '').trim();
  if (raw) {
    const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (isoMatch) {
      return toClampedIso(isoMatch[1], isoMatch[2], isoMatch[3]);
    }

    const textMatch = raw.match(/^(\d{1,2})\s+([a-zA-Z.]+)\s+(\d{4})$/);
    if (textMatch) {
      const monthKey = textMatch[2].replace(/\.+$/g, '').toLowerCase();
      const monthNum = MONTH_NAME_MAP[monthKey];
      if (monthNum) {
        return toClampedIso(textMatch[3], monthNum, textMatch[1]);
      }
    }

    const numMatch = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (numMatch) {
      return toClampedIso(numMatch[3], numMatch[2], numMatch[1]);
    }
  }

  const nomor = String(nomorStr || '').trim();
  if (nomor) {
    const nomorMatch = nomor.match(/\/(0?[1-9]|1[0-2])[-/](\d{4})\b/);
    if (nomorMatch) {
      return toClampedIso(nomorMatch[2], nomorMatch[1], 1);
    }
  }

  return '';
}

export function filterApplicableAmendments(amandemenList, docDateIso) {
  if (!Array.isArray(amandemenList)) return [];
  const valid = amandemenList.filter((a) => a && (a.nomor || a.tanggal));
  const cutoffIso = parseContractDateToIso(docDateIso);
  if (!cutoffIso) return valid;
  return valid.filter((a) => {
    const amdIso = parseContractDateToIso(a.tanggal, a.nomor);
    return !amdIso || amdIso <= cutoffIso;
  });
}

function drawUnderlineText(doc, text, x, y, align = 'left', extraWidth = 0) {
  const w = doc.getTextWidth(text) + extraWidth;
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

function drawMytaHeader(doc) {
  const pageW = doc.internal.pageSize.getWidth();
  const logoH = 11.2;
  const logoW = logoH * TELKOM_AKSES_LOGO_RATIO;
  doc.addImage(TELKOM_AKSES_LOGO_DATA_URL, 'PNG', 15, 7.5, logoW, logoH);
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.28);
  doc.line(15, 20.5, pageW - 15, 20.5);
}

function drawMytaFooter(doc, pageNum, totalPages) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const lineY = pageH - 12.5;
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.28);
  doc.line(15, lineY, pageW - 15, lineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 30, 30);
  doc.text(`${pageNum} / ${totalPages}`, pageW - 15, pageH - 8.2, { align: 'right' });
}

function drawManualFrame(doc) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  doc.setDrawColor(125, 125, 125);
  doc.setLineWidth(0.7);
  doc.rect(11, 13, pageW - 22, pageH - 26);
}

function writeWrappedParagraph(doc, text, x, y, maxW, lineH, bottomLimit, onPageBreak) {
  const lines = doc.splitTextToSize(text, maxW);
  let curY = y;
  for (const line of lines) {
    if (curY > bottomLimit) {
      curY = onPageBreak();
    }
    doc.text(line, x, curY);
    curY += lineH;
  }
  return curY;
}

function writeNumberedItem(doc, prefix, text, x, hangX, y, maxW, lineH, bottomLimit, onPageBreak) {
  const lines = doc.splitTextToSize(text, maxW - (hangX - x));
  let curY = y;
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > bottomLimit) {
      curY = onPageBreak();
    }
    if (i === 0) {
      doc.text(prefix, x, curY);
    }
    doc.text(lines[i], hangX, curY);
    curY += lineH;
  }
  return curY;
}

function buildContext({ record, mitra, khsData, nakerData }) {
  const sheet = findKhsSheet(khsData, record.khsId);
  const paket = getPaketForBranch(record.branch, sheet?.pakets || []);
  const khsIndex = buildKhsDesignatorIndex(sheet);
  const calc = calculatePenetapanTotals(record.lokasi || [], khsIndex, paket);
  const total = calc.total;
  const ppn = calc.ppn;
  const grandTotal = calc.grandTotal;
  const dpp = Math.round((total * 11) / 12);
  const nilaiJaminan = calc.nilaiJaminan;
  const startIso = record.tanggalMulai || '';
  const endIso = record.tanggalAkhir || addDaysIso(startIso, record.jangkaWaktu);
  const branch = record.branch || 'Makassar';
  const areaName = getAreaNameForBranch(branch);
  const signatory = resolvePenetapanSignatory({
    nakerData,
    tanggalMulai: startIso,
    nilaiTotal: total,
    branch
  });
  const tembusanCtx = resolveTembusanContext({
    nakerData,
    tanggalMulai: startIso,
    isHighAuthority: signatory.isHighAuthority,
    branch
  });
  const amandemen = filterApplicableAmendments(mitra?.amandemen, startIso);

  return {
    record,
    mitra: mitra || {
      nama: record.mitra || '-',
      alamat: '-',
      kota: branch,
      kontrak: '-',
      tanggalKontrak: '-',
      amandemen: []
    },
    sheet,
    paket,
    khsIndex,
    calc,
    total,
    dpp,
    ppn,
    grandTotal,
    nilaiJaminan,
    startIso,
    endIso,
    tanggalSuratId: formatTanggalIndonesia(startIso),
    tanggalAkhirId: formatTanggalIndonesia(endIso),
    branch,
    areaName,
    signatory,
    tembusan: tembusanCtx.tembusan,
    sharedServiceUnit: tembusanCtx.sharedServiceUnit,
    amandemen
  };
}

function splitDesignatorLinesForMyta(lok, khsIndex, paket) {
  const lines = [];
  let sumMat = 0;
  let sumJasa = 0;

  for (const rawRow of lok.boq || []) {
    const desTrim = String(rawRow.designator || '').trim();
    if (!desTrim) continue;
    const khsItem = khsIndex.get(desTrim.toUpperCase()) || null;
    const c = calculateBoqRow(rawRow, khsIndex, paket);
    const hasMat = c.effectiveMaterial !== null && c.effectiveMaterial > 0 && c.qty > 0;
    const hasJasa = c.effectiveJasa !== null && c.effectiveJasa > 0 && c.qty > 0;

    if (hasMat) {
      const matTotal = Math.round(c.effectiveMaterial * c.qty);
      sumMat += matTotal;
      const matDes =
        khsItem?.designatorMaterial ||
        (desTrim.toUpperCase().startsWith('M-') ? desTrim : `M-${desTrim}`);
      lines.push({
        designator: matDes,
        uraian: c.uraian,
        satuan: c.satuan,
        matUnit: c.effectiveMaterial,
        jasaUnit: 0,
        qty: c.qty,
        matTotal,
        jasaTotal: 0,
        total: matTotal
      });
    }

    if (hasJasa) {
      const jasaTotal = Math.round(c.effectiveJasa * c.qty);
      sumJasa += jasaTotal;
      const jasaDes =
        khsItem?.designatorJasa ||
        (desTrim.toUpperCase().startsWith('J-') ? desTrim : `J-${desTrim}`);
      lines.push({
        designator: jasaDes,
        uraian: c.uraian,
        satuan: c.satuan,
        matUnit: 0,
        jasaUnit: c.effectiveJasa,
        qty: c.qty,
        matTotal: 0,
        jasaTotal,
        total: jasaTotal
      });
    }

    if (!hasMat && !hasJasa) {
      lines.push({
        designator: desTrim,
        uraian: c.uraian,
        satuan: c.satuan,
        matUnit: 0,
        jasaUnit: 0,
        qty: c.qty,
        matTotal: 0,
        jasaTotal: 0,
        total: 0
      });
    }
  }

  const grand = sumMat + sumJasa;
  return { lines, sumMat, sumJasa, grand };
}

function buildMytaPdf(ctx) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const left = 15;
  const right = 195;
  const maxW = right - left;
  const bottomPortrait = 276;

  drawMytaHeader(doc);

  let y = 26.5;
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.4);

  doc.text('Nomor', left, y);
  doc.text(':', left + 22, y);
  doc.text(String(ctx.record.nomorSurat || '-'), left + 26, y);
  y += 4.3;
  doc.text(`${ctx.branch.toUpperCase()}, ${ctx.tanggalSuratId}`, left, y);
  y += 6.8;

  doc.text('Kepada Yth :', left, y);
  y += 4.1;
  doc.text(`Sdr. Direktur/Pimpinan ${ctx.mitra.nama}`, left, y);
  y += 4.1;
  const addrLines = doc.splitTextToSize(String(ctx.mitra.alamat || '-'), maxW - 4);
  for (const line of addrLines) {
    doc.text(line, left, y);
    y += 3.9;
  }
  const kotaText = ctx.mitra.kota ? `KOTA ${ctx.mitra.kota.toUpperCase()}` : ctx.branch.toUpperCase();
  doc.text(kotaText, left, y);
  y += 6.6;

  // Perihal
  const perihalText = `Penetapan Surat Pesanan ${ctx.record.namaPekerjaan || 'Pengadaan dan/atau Pemasangan Outside Plant Fiber Optic (OSP-FO)'}`;
  doc.text('Perihal', left, y);
  doc.text(':', left + 22, y);
  const perihalLines = doc.splitTextToSize(perihalText, maxW - 26);
  for (const pl of perihalLines) {
    doc.text(pl, left + 26, y);
    y += 4.1;
  }
  y += 2.6;

  // Lampiran (placeholder stamped after all pages exist)
  const lampiranY = y;
  doc.text('Lampiran', left, y);
  doc.text(':', left + 22, y);
  y += 6.6;

  doc.text('Dengan Hormat,', left, y);
  y += 7.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text('Menunjuk :', left, y);
  y += 5.0;

  const newPortraitPage = () => {
    doc.addPage('a4', 'portrait');
    drawMytaHeader(doc);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 15, 15);
    return 29;
  };

  const refItems = [
    `Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pengadaan dan/atau Pemasangan Outside Plant Fiber Optic (OSP-FO) antara PT. Telkom Akses dengan ${ctx.mitra.nama}, Nomor : ${ctx.mitra.kontrak || '-'} Tanggal ${ctx.mitra.tanggalKontrak || '-'}, selanjutnya disebut Perjanjian Induk.`
  ];
  ctx.amandemen.forEach((amd, idx) => {
    const amdNumber = Number(amd.ke) > 0 ? Number(amd.ke) : idx + 1;
    refItems.push(
      `Amandemen ${ordinalIndonesia(amdNumber)} Perjanjian Kerja Sama Kontrak Harga Satuan (KHS) Pengadaan dan/atau Pemasangan Outside Plant Fiber Optic (OSP-FO) antara PT. Telkom Akses dengan ${ctx.mitra.nama}, Nomor : ${amd.nomor || '-'} Tanggal ${amd.tanggal || '-'}`
    );
  });

  for (let i = 0; i < refItems.length; i += 1) {
    y = writeNumberedItem(doc, `${i + 1}.`, refItems[i], left + 4, left + 9.5, y, maxW - 4, 3.85, bottomPortrait, newPortraitPage);
    y += 0.45;
  }

  y += 3.2;
  const introText = `Sehubungan dengan hal tersebut di atas, dengan ini kami tetapkan Perusahaan Saudara sebagai pelaksana pekerjaan ${ctx.record.namaPekerjaan || 'Pengadaan dan/atau Pemasangan Outside Plant Fiber Optic (OSP-FO)'} dengan ketentuan sebagai berikut :`;
  y = writeWrappedParagraph(doc, introText, left, y, maxW, 3.9, bottomPortrait, newPortraitPage);
  y += 2.8;

  const durasi = Number(ctx.record.jangkaWaktu) || 0;
  const clauses = [
    `Jangka waktu pelaksanaan pekerjaan selama ${durasi} (${terbilang(durasi)}) hari kalender atau sampai dengan ${ctx.tanggalAkhirId} sejak ditandatangani Surat Pesanan sampai dengan Berita Acara Uji Terima (BAUT).`,
    `Total Harga Borongan sebesar Rp. ${formatCommaNumber(ctx.total)} (${terbilang(ctx.total)} rupiah) belum termasuk PPN, atau sebesar Rp. ${formatCommaNumber(ctx.grandTotal)} (${terbilang(ctx.grandTotal)} rupiah) sudah termasuk PPN.`,
    'Menyerahkan Surat Kesanggupan melaksanakan pekerjaan di atas kertas surat berkop Perusahaan dan bermeterai Rp10.000,00 paling lambat 3 (tiga) hari kerja sejak Surat Penetapan ini.'
  ];
  if (ctx.total > JAMINAN_THRESHOLD) {
    clauses.push(
      `Menyerahkan Jaminan Pelaksanaan (Performance Bond) dalam waktu paling lambat 14 (empat belas) hari kalender setelah Surat Pesanan ditandatangani, berupa Jaminan Bank dari Bank Pemerintah atau Bank Swasta Nasional atau Bank Swasta Asing atau Surety Bond yang diterbitkan oleh Perusahaan Asuransi yang dapat diterima PT. TELKOM AKSES sebesar 5% dari total harga borongan sudah termasuk PPN atau sebesar Rp.${formatCommaNumber(ctx.nilaiJaminan)} ( ${terbilang(ctx.nilaiJaminan)} rupiah ) kepada Unit ${ctx.sharedServiceUnit}.`
    );
  }

  for (let i = 0; i < clauses.length; i += 1) {
    y = writeNumberedItem(doc, `${i + 1}.`, clauses[i], left + 4, left + 9.5, y, maxW - 4, 3.85, bottomPortrait, newPortraitPage);
    y += 0.45;
  }

  y += 3.0;
  y = writeWrappedParagraph(
    doc,
    `Untuk Penyelesaian Administrasi dalam rangka pembuatan Surat Pesanan, Saudara dapat menghubungi PT.TELKOM AKSES cq. ${ctx.sharedServiceUnit}.`,
    left,
    y,
    maxW,
    3.9,
    bottomPortrait,
    newPortraitPage
  );
  y += 2.8;
  y = writeWrappedParagraph(
    doc,
    'Demikian kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih.',
    left,
    y,
    maxW,
    3.9,
    bottomPortrait,
    newPortraitPage
  );

  // Signatory block (flows cleanly to Portrait page 2 only when room < 36 mm)
  if (y + 36 > bottomPortrait) {
    y = newPortraitPage();
  } else {
    y += 6.5;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.3);
  doc.text('Hormat kami.', left, y);
  y += 22;
  drawUnderlineText(doc, String(ctx.signatory.nama || '').toUpperCase(), left, y, 'left');
  y += 4.3;
  doc.text(ctx.signatory.jabatanTitle, left, y);

  // Precompute per-LOP splits for Rekap + Detail pages
  const activeLops = (ctx.record.lokasi || []).filter((l) => String(l.wbs || '').trim() !== '');
  const lopPayloads = activeLops.map((lok) => ({
    lok,
    ...splitDesignatorLinesForMyta(lok, ctx.khsIndex, ctx.paket)
  }));

  // --- Lampiran Rekap BOQ Penetapan (A4 Landscape) ---
  doc.addPage('a4', 'landscape');
  drawMytaHeader(doc);
  let ly = 28;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Lampiran Rekap BOQ Penetapan', 15, ly);
  ly += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const rekapMeta = [
    ['Mitra', ctx.mitra.nama],
    ['Surat Penetapan', `${ctx.record.nomorSurat || '-'}, Tanggal ${ctx.tanggalSuratId}`],
    ['Branch', ctx.branch.toUpperCase()],
    ['Area', ctx.areaName]
  ];
  for (const [lbl, val] of rekapMeta) {
    doc.text(lbl, 15, ly);
    doc.text(':', 52, ly);
    doc.text(String(val || '-'), 55, ly);
    ly += 4.2;
  }
  ly += 1.5;

  const totalMatAll = lopPayloads.reduce((s, p) => s + p.sumMat, 0);
  const totalJasaAll = lopPayloads.reduce((s, p) => s + p.sumJasa, 0);
  const rekapBody = lopPayloads.map((p, idx) => [
    String(idx + 1),
    ctx.branch.toUpperCase(),
    p.lok.namaLop || '-',
    p.lok.pid || '-',
    p.lok.wbs || '-',
    `Pengadaan dan/atau Pemasangan Outside Plant Fiber Optik (OSP-FO) Lokasi ${p.lok.namaLop || p.lok.wbs}`,
    ctx.tanggalAkhirId,
    formatDotNumber(p.sumMat),
    formatDotNumber(p.sumJasa),
    formatDotNumber(p.grand)
  ]);

  const boldRowStyle = { fontStyle: 'bold', textColor: [15, 15, 15] };
  rekapBody.push(
    [
      { content: 'TOTAL', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
      { content: formatDotNumber(totalMatAll), styles: { halign: 'right', ...boldRowStyle } },
      { content: formatDotNumber(totalJasaAll), styles: { halign: 'right', ...boldRowStyle } },
      { content: formatDotNumber(ctx.total), styles: { halign: 'right', ...boldRowStyle } }
    ],
    [
      { content: 'DPP (Dasar Pengenaan Pajak)', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
      { content: '', colSpan: 2, styles: { halign: 'right' } },
      { content: formatDotNumber(ctx.dpp), styles: { halign: 'right', ...boldRowStyle } }
    ],
    [
      { content: 'PPN', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
      { content: '', colSpan: 2, styles: { halign: 'right' } },
      { content: formatDotNumber(ctx.ppn), styles: { halign: 'right', ...boldRowStyle } }
    ],
    [
      { content: 'TOTAL + PPN', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
      { content: '', colSpan: 2, styles: { halign: 'right' } },
      { content: formatDotNumber(ctx.grandTotal), styles: { halign: 'right', ...boldRowStyle } }
    ]
  );

  autoTable(doc, {
    startY: ly,
    margin: { top: 24, bottom: 18, left: 15, right: 15 },
    head: [[
      'No',
      'Branch',
      'Lokasi',
      'ID Project',
      'WBS ID Level 2',
      'Uraian',
      'Jangka Waktu\nPelaksanaan',
      'Material',
      'Jasa',
      'Total'
    ]],
    body: rekapBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.6,
      lineColor: [20, 20, 20],
      lineWidth: 0.25,
      textColor: [20, 20, 20],
      cellPadding: 1.6,
      valign: 'top',
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 15, 15],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle'
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 36 },
      3: { cellWidth: 26 },
      4: { cellWidth: 28 },
      5: { cellWidth: 58 },
      6: { cellWidth: 24 },
      7: { cellWidth: 21, halign: 'right' },
      8: { cellWidth: 22, halign: 'right' },
      9: { cellWidth: 22, halign: 'right' }
    },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawMytaHeader(doc);
      }
    }
  });

  let afterRekapY = (doc.lastAutoTable?.finalY || ly) + 10;
  if (afterRekapY + 34 > 192) {
    doc.addPage('a4', 'landscape');
    drawMytaHeader(doc);
    afterRekapY = 30;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const sigCenterX = 215;
  doc.text('PT. TELKOM AKSES', sigCenterX, afterRekapY, { align: 'center' });
  afterRekapY += 26;
  drawUnderlineText(doc, String(ctx.signatory.nama || '').toUpperCase(), sigCenterX, afterRekapY, 'center');
  afterRekapY += 4.3;
  doc.text(ctx.signatory.jabatanTitle, sigCenterX, afterRekapY, { align: 'center' });

  // --- Lampiran Surat Penetapan per WBS/LOP (A4 Landscape) ---
  lopPayloads.forEach((payload, lopIdx) => {
    doc.addPage('a4', 'landscape');
    drawMytaHeader(doc);
    let dy = 28;
    doc.setTextColor(15, 15, 15);
    if (lopIdx === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.8);
      doc.text('Lampiran Surat Penetapan', 15, dy);
      dy += 6;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    const metaPairs = [];
    if (lopIdx === 0) {
      metaPairs.push(['Nomor', `${ctx.record.nomorSurat || '-'}, Tanggal ${ctx.tanggalSuratId}`]);
      metaPairs.push(['Pekerjaan', ctx.record.namaPekerjaan || '-']);
    }
    metaPairs.push(['Lokasi', payload.lok.namaLop || payload.lok.wbs]);
    metaPairs.push(['Project ID SAP', payload.lok.wbs || '-']);
    metaPairs.push(['Branch', ctx.branch.toUpperCase()]);
    metaPairs.push(['Area', ctx.areaName]);

    for (const [k, v] of metaPairs) {
      const wrapped = doc.splitTextToSize(String(v || '-'), 220);
      doc.text(k, 15, dy);
      doc.text(':', 52, dy);
      for (const wl of wrapped) {
        doc.text(wl, 55, dy);
        dy += 3.9;
      }
    }
    dy += 1;

    const lopDpp = Math.round((payload.grand * 11) / 12);
    const lopPpn = Math.round(payload.grand * PPN_RATE);
    const lopGrand = payload.grand + lopPpn;

    const bodyRows = payload.lines.map((line, i) => [
      String(i + 1),
      line.designator,
      line.uraian,
      line.satuan,
      formatDotNumber(line.matUnit),
      formatDotNumber(line.jasaUnit),
      formatDotNumber(line.qty),
      formatDotNumber(line.matTotal),
      formatDotNumber(line.jasaTotal),
      formatDotNumber(line.total)
    ]);

    bodyRows.push(
      [
        { content: 'TOTAL', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
        { content: formatDotNumber(payload.sumMat), styles: { halign: 'right', ...boldRowStyle } },
        { content: formatDotNumber(payload.sumJasa), styles: { halign: 'right', ...boldRowStyle } },
        { content: formatDotNumber(payload.grand), styles: { halign: 'right', ...boldRowStyle } }
      ],
      [
        { content: 'DPP (Dasar Pengenaan Pajak)', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
        { content: '', colSpan: 2, styles: { halign: 'right' } },
        { content: formatDotNumber(lopDpp), styles: { halign: 'right', ...boldRowStyle } }
      ],
      [
        { content: 'PPN', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
        { content: '', colSpan: 2, styles: { halign: 'right' } },
        { content: formatDotNumber(lopPpn), styles: { halign: 'right', ...boldRowStyle } }
      ],
      [
        { content: 'TOTAL + PPN', colSpan: 7, styles: { halign: 'center', ...boldRowStyle } },
        { content: '', colSpan: 2, styles: { halign: 'right' } },
        { content: formatDotNumber(lopGrand), styles: { halign: 'right', ...boldRowStyle } }
      ]
    );

    autoTable(doc, {
      startY: dy,
      margin: { top: 24, bottom: 18, left: 15, right: 15 },
      head: [[
        'No',
        'Designator',
        'Uraian Pekerjaan',
        'Satuan',
        'Harga Satuan\nMaterial',
        'Harga Satuan\nJasa',
        'Volume',
        'Total Harga\nMaterial',
        'Total Harga\nJasa',
        'Total Harga'
      ]],
      body: bodyRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.4,
        lineColor: [20, 20, 20],
        lineWidth: 0.25,
        textColor: [20, 20, 20],
        cellPadding: 1.5,
        valign: 'top',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle'
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 32 },
        2: { cellWidth: 82 },
        3: { cellWidth: 16, halign: 'center' },
        4: { cellWidth: 23, halign: 'right' },
        5: { cellWidth: 22, halign: 'right' },
        6: { cellWidth: 15, halign: 'right' },
        7: { cellWidth: 23, halign: 'right' },
        8: { cellWidth: 23, halign: 'right' },
        9: { cellWidth: 23, halign: 'right' }
      },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      didDrawPage: (data) => {
        if (data.pageNumber > 1) {
          drawMytaHeader(doc);
        }
      }
    });

    if (lopIdx === lopPayloads.length - 1) {
      let endY = (doc.lastAutoTable?.finalY || dy) + 10;
      if (endY + 34 > 192) {
        doc.addPage('a4', 'landscape');
        drawMytaHeader(doc);
        endY = 30;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.text('PT. TELKOM AKSES', 215, endY, { align: 'center' });
      endY += 26;
      drawUnderlineText(doc, String(ctx.signatory.nama || '').toUpperCase(), 215, endY, 'center');
      endY += 4.3;
      doc.text(ctx.signatory.jabatanTitle, 215, endY, { align: 'center' });
    }
  });

  // Final pass: stamp Lampiran page count on Page 1 & footer on every page
  const totalPages = doc.getNumberOfPages();
  doc.setPage(1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.6);
  doc.setTextColor(15, 15, 15);
  doc.text(`${totalPages} lembar`, left + 26, lampiranY);

  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawMytaFooter(doc, p, totalPages);
  }

  return doc;
}

function buildManualPdf(ctx) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const left = 21;
  const right = 189;
  const maxW = right - left;
  const bottomLimit = 270;

  drawManualFrame(doc);

  // Telkom Akses logo placed top-right inside frame matching PENETAPAN_-_MANUAL.pdf
  const logoH = 12.6;
  const logoW = logoH * TELKOM_AKSES_LOGO_RATIO;
  doc.addImage(TELKOM_AKSES_LOGO_DATA_URL, 'PNG', right - logoW, 18.5, logoW, logoH);

  let y = 34;
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.6);

  doc.text('Nomor', left, y);
  doc.text(':', left + 16, y);
  doc.text(String(ctx.record.nomorSurat || '-'), left + 20, y);
  y += 5;
  doc.text(`${ctx.branch}, ${ctx.tanggalSuratId}`, left, y);
  y += 10;

  doc.text('Kepada Yth :', left, y);
  y += 4.8;
  doc.text(`Direktur/ Pimpinan ${ctx.mitra.nama}`, left, y);
  y += 4.8;
  const addrLines = doc.splitTextToSize(String(ctx.mitra.alamat || '-'), maxW - 4);
  for (const line of addrLines) {
    doc.text(line, left, y);
    y += 4.5;
  }
  y += 5.5;

  doc.text('Perihal', left, y);
  doc.text(':', left + 16, y);
  const perihalLines = doc.splitTextToSize(
    `Penetapan Surat Pesanan ${ctx.record.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO'}`,
    maxW - 20
  );
  for (const line of perihalLines) {
    doc.text(line, left + 20, y);
    y += 4.6;
  }
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Dengan hormat,', left, y);
  y += 5;
  doc.text('Menunjuk :', left, y);
  y += 5.2;

  const newManualPortraitPage = () => {
    doc.addPage('a4', 'portrait');
    drawManualFrame(doc);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 15, 15);
    return 24;
  };

  const alpha = (i) => `${String.fromCharCode(97 + (i % 26))}.`;
  const manualRefs = [
    `Kontrak Harga Satuan (KHS) Nomor : ${ctx.mitra.kontrak || '-'}, Tanggal ${ctx.mitra.tanggalKontrak || '-'} Pelaksana Pekerjaan Pengadaan dan Pemasangan Outside Plan Fiber Optik (OSP-FO) antara PT. TELKOM AKSES dan ${ctx.mitra.nama} Selanjutnya disebut Perjanjian Induk.`
  ];
  ctx.amandemen.forEach((amd, idx) => {
    const amdNumber = Number(amd.ke) > 0 ? Number(amd.ke) : idx + 1;
    manualRefs.push(
      `Amandemen Kontrak Harga Satuan (KHS) ${amdNumber}, Nomor : ${amd.nomor || '-'}, Tanggal ${amd.tanggal || '-'} Pelaksana Pekerjaan Pengadaan dan Pemasangan Outside Plan Fiber Optik (OSP-FO) antara PT. TELKOM AKSES dan ${ctx.mitra.nama}`
    );
  });

  for (let i = 0; i < manualRefs.length; i += 1) {
    y = writeNumberedItem(doc, alpha(i), manualRefs[i], left + 1.5, left + 12, y, maxW - 1.5, 4.9, bottomLimit, newManualPortraitPage);
    y += 0.9;
  }

  y += 2;
  y = writeWrappedParagraph(
    doc,
    `Sehubungan dengan hal tersebut di atas, dengan ini kami tetapkan Perusahaan Saudara sebagai pelaksana Pekerjaan ${ctx.record.namaPekerjaan || 'PENGADAAN DAN PEMASANGAN OSP-FO'} dengan ketentuan sebagai berikut :`,
    left,
    y,
    maxW,
    4.9,
    bottomLimit,
    newManualPortraitPage
  );
  y += 1.5;

  const manualClauses = [
    `Lingkup Pelaksana Pekerjaan ${ctx.record.namaPekerjaan || '-'}`,
    `Jangka waktu pelaksanaan pekerjaan ${Number(ctx.record.jangkaWaktu) || 0} hari kalender sejak ditandatangani Surat Pesanan.`,
    `Total Harga sebesar Rp. ${formatDotNumber(ctx.total)} (${terbilangTitleCase(ctx.total)} Rupiah) belum termasuk PPN, atau sebesar Rp. ${formatDotNumber(ctx.grandTotal)} (${terbilangTitleCase(ctx.grandTotal)} Rupiah) sudah termasuk PPn.`,
    'Menyerahkan Surat Persetujuan dan Kesanggupan Melaksanakan Pekerjaan di atas kertas surat berkop Perusahaan dan bermaterai Rp. 10.000,- (Sepuluh Ribu Rupiah) paling lambat 3 (tiga) hari sejak ditetapkan surat penetapan ini.'
  ];
  if (ctx.total > JAMINAN_THRESHOLD) {
    manualClauses.push(
      `Menyerahkan jaminan Pelaksanaan (Performance Bond) dalam waktu paling lambat 14 (empat belas) hari kalender setelah Surat Pesanan ditandatangani, berupa Jaminan Bank dan Bank Pemerintah atau Bank Swasta Nasional atau Bank Swasta Asing atau Surety Bond yang diterbitkan oleh Perusahaan Asuransi yang dapat diterima PT. TELKOM AKSES sebesar 5% dari total harga borongan sudah termasuk PPn atau sebesar Rp. ${formatDotNumber(ctx.nilaiJaminan)} ( ${terbilangTitleCase(ctx.nilaiJaminan)} Rupiah ) kepada unit ${ctx.sharedServiceUnit}.`
    );
  }

  for (let i = 0; i < manualClauses.length; i += 1) {
    y = writeNumberedItem(doc, alpha(i), manualClauses[i], left + 1.5, left + 12, y, maxW - 1.5, 4.9, bottomLimit, newManualPortraitPage);
    y += 0.9;
  }

  // Closing + Signatory + Tembusan (keep together on page 2 if near bottom)
  if (y + 82 > bottomLimit) {
    y = newManualPortraitPage();
  } else {
    y += 3.5;
  }

  y = writeWrappedParagraph(
    doc,
    `Untuk Penyelesaian Administrasi dalam rangka pembuatan Perjanjian, Saudara dapat menghubungi Unit Procurement Area ${ctx.branch}`,
    left,
    y,
    maxW,
    4.9,
    bottomLimit,
    newManualPortraitPage
  );
  y += 1;
  y = writeWrappedParagraph(
    doc,
    'Demikian kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih.',
    left,
    y,
    maxW,
    4.9,
    bottomLimit,
    newManualPortraitPage
  );
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.text('Hormat kami,', left, y);
  y += 4.8;
  doc.setFont('helvetica', 'bold');
  doc.text('PT. TELKOM AKSES', left, y);
  y += 26;
  drawUnderlineText(doc, String(ctx.signatory.nama || '').toUpperCase(), left, y, 'left');
  y += 4.8;
  doc.text(String(ctx.signatory.jabatan || '').toUpperCase(), left, y);
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text('Tembusan :', left, y);
  y += 4.6;
  for (const tLine of ctx.tembusan) {
    doc.text(tLine, left + 10, y);
    y += 4.5;
  }

  // --- Lampiran Matrix (A4 Landscape, Yellow Headers, Red Category Header) ---
  const activeLops = (ctx.record.lokasi || []).filter((l) => String(l.wbs || '').trim() !== '');
  const lopSummaries = activeLops.map((lok) => {
    let matSum = 0;
    let jasaSum = 0;
    for (const r of lok.boq || []) {
      const c = calculateBoqRow(r, ctx.khsIndex, ctx.paket);
      matSum += Math.round((c.effectiveMaterial ?? 0) * c.qty);
      jasaSum += Math.round((c.effectiveJasa ?? 0) * c.qty);
    }
    return { lok, matSum, jasaSum, total: matSum + jasaSum };
  });

  // Consolidate unique designators across all LOPs grouped by category
  const desMap = new Map();
  lopSummaries.forEach((entry, lopIdx) => {
    for (const r of entry.lok.boq || []) {
      const rawDes = String(r.designator || '').trim();
      if (!rawDes) continue;
      const key = rawDes.toUpperCase();
      const khsItem = ctx.khsIndex.get(key) || null;
      const c = calculateBoqRow(r, ctx.khsIndex, ctx.paket);
      if (!desMap.has(key)) {
        desMap.set(key, {
          designator: c.designator || rawDes,
          uraian: c.uraian,
          satuan: c.satuan,
          kategori: (khsItem?.kategori || 'KABEL & PENYAMBUNGAN').toUpperCase(),
          matUnit: null,
          jasaUnit: c.effectiveJasa ?? null,
          qtyByLop: new Array(lopSummaries.length).fill(0)
        });
      }
      const agg = desMap.get(key);
      if (c.effectiveMaterial !== null && c.effectiveMaterial > 0) {
        agg.matUnit = c.effectiveMaterial;
      }
      if (c.effectiveJasa !== null && c.effectiveJasa > 0) {
        agg.jasaUnit = c.effectiveJasa;
      }
      agg.qtyByLop[lopIdx] += c.qty;
    }
  });

  const groupedCats = new Map();
  for (const item of [...desMap.values()].sort((a, b) => a.designator.localeCompare(b.designator))) {
    if (!groupedCats.has(item.kategori)) groupedCats.set(item.kategori, []);
    groupedCats.get(item.kategori).push(item);
  }

  // Split into chunks of max 5 LOP columns per A4 Landscape sheet so columns remain crisp
  const maxLopsPerSheet = 5;
  const chunks = [];
  if (lopSummaries.length === 0) {
    chunks.push([]);
  } else {
    for (let i = 0; i < lopSummaries.length; i += maxLopsPerSheet) {
      chunks.push(lopSummaries.slice(i, i + maxLopsPerSheet).map((s, k) => ({ ...s, globalIdx: i + k })));
    }
  }

  chunks.forEach((chunk, chunkIdx) => {
    doc.addPage('a4', 'landscape');
    const isLastChunk = chunkIdx === chunks.length - 1;
    let ly = 16;
    doc.setTextColor(15, 15, 15);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('LAMPIRAN SURAT PENETAPAN', 12, ly);
    ly += 4;
    const projLines = doc.splitTextToSize(String(ctx.record.namaPekerjaan || '-'), 210);
    doc.text('PROJECT', 12, ly);
    doc.text(':', 42, ly);
    for (const pl of projLines) {
      doc.text(pl, 45, ly);
      ly += 3.6;
    }
    doc.text('MITRA', 12, ly);
    doc.text(':', 42, ly);
    doc.text(String(ctx.mitra.nama || '-'), 45, ly);
    ly += 3.6;
    doc.text('NO. S PENETAPAN', 12, ly);
    doc.text(':', 42, ly);
    doc.text(`${ctx.record.nomorSurat || '-'}, ${ctx.tanggalSuratId}`, 45, ly);
    ly += 4.2;

    const yellow = [255, 255, 0];
    const red = [192, 0, 0];
    const headRows = [
      [
        { content: 'NO', rowSpan: 5, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        { content: 'DESIGNATOR', rowSpan: 5, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        { content: 'URAIAN PEKERJAAN', rowSpan: 5, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        { content: 'SATUAN', rowSpan: 5, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        { content: 'Harga Satuan', colSpan: 2, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        ...chunk.map((c) => ({
          content: String(c.globalIdx + 1),
          styles: { fillColor: yellow, halign: 'center', valign: 'middle' }
        })),
        ...(isLastChunk
          ? [{ content: 'JUMLAH', rowSpan: 5, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } }]
          : [])
      ],
      [
        { content: ctx.paket.replace('-', ' '), colSpan: 2, rowSpan: 3, styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        ...chunk.map((c) => ({
          content: String(c.lok.namaLop || '-'),
          styles: { fillColor: yellow, halign: 'center', valign: 'middle', fontSize: 5.8 }
        }))
      ],
      chunk.map((c) => ({
        content: String(c.lok.pid || '-'),
        styles: { fillColor: yellow, halign: 'center', valign: 'middle', fontSize: 5.8 }
      })),
      chunk.map((c) => ({
        content: String(c.lok.wbs || '-'),
        styles: { fillColor: yellow, halign: 'center', valign: 'middle', fontSize: 5.8 }
      })),
      [
        { content: 'Material', styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        { content: 'Jasa', styles: { fillColor: yellow, halign: 'center', valign: 'middle' } },
        ...chunk.map(() => ({
          content: 'SP',
          styles: { fillColor: yellow, halign: 'center', valign: 'middle' }
        }))
      ]
    ];

    const colCount = 6 + chunk.length + (isLastChunk ? 1 : 0);
    const bodyRows = [];
    let catIndex = 0;
    let rowSeq = 1;

    for (const [catName, items] of groupedCats.entries()) {
      const catLetter = String.fromCharCode(65 + (catIndex % 26));
      catIndex += 1;
      bodyRows.push([
        {
          content: catLetter,
          styles: { fillColor: red, textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' }
        },
        {
          content: catName,
          colSpan: colCount - 1,
          styles: { fillColor: red, textColor: [255, 255, 255], fontStyle: 'bold' }
        }
      ]);

      for (const item of items) {
        const totalQty = item.qtyByLop.reduce((s, q) => s + q, 0);
        const cells = [
          { content: String(rowSeq), styles: { halign: 'center' } },
          item.designator,
          item.uraian,
          { content: item.satuan, styles: { halign: 'center' } },
          { content: item.matUnit !== null ? formatDotNumber(item.matUnit) : '-', styles: { halign: 'right' } },
          { content: item.jasaUnit !== null ? formatDotNumber(item.jasaUnit) : '-', styles: { halign: 'right' } }
        ];
        for (const c of chunk) {
          const q = item.qtyByLop[c.globalIdx] || 0;
          cells.push({ content: q > 0 ? formatDotNumber(q) : '', styles: { halign: 'right' } });
        }
        if (isLastChunk) {
          cells.push({ content: formatDotDecimal(totalQty), styles: { halign: 'right' } });
        }
        bodyRows.push(cells);
        rowSeq += 1;
      }
    }

    // Summary rows
    const sumMatRow = [
      { content: '', colSpan: 4, styles: { lineWidth: 0 } },
      { content: 'Material', colSpan: 2, styles: { fontStyle: 'bold' } },
      ...chunk.map((c) => ({ content: formatDotDecimal(c.matSum), styles: { halign: 'right' } }))
    ];
    const sumJasaRow = [
      { content: '', colSpan: 4, styles: { lineWidth: 0 } },
      { content: 'Jasa', colSpan: 2, styles: { fontStyle: 'bold' } },
      ...chunk.map((c) => ({ content: formatDotDecimal(c.jasaSum), styles: { halign: 'right' } }))
    ];
    const sumTotRow = [
      { content: '', colSpan: 4, styles: { lineWidth: 0 } },
      { content: 'Total', colSpan: 2, styles: { fontStyle: 'bold' } },
      ...chunk.map((c) => ({ content: formatDotDecimal(c.total), styles: { halign: 'right', fontStyle: 'bold' } }))
    ];
    if (isLastChunk) {
      const matGrand = lopSummaries.reduce((s, x) => s + x.matSum, 0);
      const jasaGrand = lopSummaries.reduce((s, x) => s + x.jasaSum, 0);
      sumMatRow.push({ content: formatDotNumber(matGrand), styles: { halign: 'right' } });
      sumJasaRow.push({ content: formatDotNumber(jasaGrand), styles: { halign: 'right' } });
      sumTotRow.push({ content: formatDotNumber(ctx.total), styles: { halign: 'right', fontStyle: 'bold' } });
    }
    bodyRows.push(sumMatRow, sumJasaRow, sumTotRow);

    if (isLastChunk) {
      bodyRows.push(
        [
          { content: '', colSpan: 4, styles: { lineWidth: 0 } },
          { content: 'PPn', colSpan: 2 + chunk.length, styles: { fontStyle: 'bold' } },
          { content: formatDotNumber(ctx.ppn), styles: { halign: 'right' } }
        ],
        [
          { content: '', colSpan: 4, styles: { lineWidth: 0 } },
          {
            content: 'Grand Total (Rp.)',
            colSpan: 2 + chunk.length,
            styles: { fillColor: yellow, fontStyle: 'bold' }
          },
          {
            content: formatDotNumber(ctx.grandTotal),
            styles: { fillColor: yellow, halign: 'right', fontStyle: 'bold' }
          }
        ]
      );
    }

    const totalAvailW = 297 - 24;
    const fixedW = 8 + 34 + 84 + 15 + 18 + 18 + (isLastChunk ? 22 : 0);
    const lopColW = chunk.length ? Math.max(20, Math.floor((totalAvailW - fixedW) / chunk.length)) : 20;
    const columnStyles = {
      0: { cellWidth: 8 },
      1: { cellWidth: 34 },
      2: { cellWidth: 84 },
      3: { cellWidth: 15 },
      4: { cellWidth: 18 },
      5: { cellWidth: 18 }
    };
    chunk.forEach((_, idx) => {
      columnStyles[6 + idx] = { cellWidth: lopColW };
    });
    if (isLastChunk) {
      columnStyles[6 + chunk.length] = { cellWidth: 22 };
    }

    autoTable(doc, {
      startY: ly,
      margin: { top: 14, bottom: 16, left: 12, right: 12 },
      head: headRows,
      body: bodyRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 6.4,
        lineColor: [30, 30, 30],
        lineWidth: 0.2,
        textColor: [15, 15, 15],
        cellPadding: 1.2,
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: yellow,
        textColor: [15, 15, 15],
        fontStyle: 'bold',
        fontSize: 6.5
      },
      columnStyles,
      rowPageBreak: 'avoid',
      showHead: 'everyPage'
    });

    if (isLastChunk) {
      let sy = (doc.lastAutoTable?.finalY || ly) + 10;
      if (sy + 34 > 195) {
        doc.addPage('a4', 'landscape');
        sy = 24;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      const sx = 98;
      doc.text(`${ctx.branch}, ${ctx.tanggalSuratId}`, sx, sy, { align: 'center' });
      sy += 4.2;
      doc.text('PT. TELKOM AKSES', sx, sy, { align: 'center' });
      sy += 24;
      drawUnderlineText(doc, String(ctx.signatory.nama || '').toUpperCase(), sx, sy, 'center');
      sy += 4.2;
      doc.text(String(ctx.signatory.jabatan || '').toUpperCase(), sx, sy, { align: 'center' });
    }
  });

  return doc;
}

export function generatePenetapanPdf({ version = 'myta', record, mitra, khsData, nakerData }) {
  const normalizedVersion = String(version || 'myta').toLowerCase() === 'manual' ? 'manual' : 'myta';
  const ctx = buildContext({ record, mitra, khsData, nakerData });
  const doc = normalizedVersion === 'manual' ? buildManualPdf(ctx) : buildMytaPdf(ctx);
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const filename = buildPenetapanPdfFilename(record, normalizedVersion);

  return {
    version: normalizedVersion,
    filename,
    pageCount: doc.getNumberOfPages(),
    blob,
    arrayBuffer,
    signatory: ctx.signatory
  };
}

export function downloadPenetapanPdf(result) {
  if (!result?.blob) return false;
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename || 'Surat_Penetapan.pdf';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  return true;
}
