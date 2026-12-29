import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

function cloneCellValue(cell) {
  if (cell && typeof cell === 'object' && !Array.isArray(cell)) {
    const copy = { ...cell };
    if (cell.styles && typeof cell.styles === 'object') {
      copy.styles = { ...cell.styles };
      if (Array.isArray(cell.styles.fillColor)) copy.styles.fillColor = [...cell.styles.fillColor];
      if (Array.isArray(cell.styles.textColor)) copy.styles.textColor = [...cell.styles.textColor];
      if (Array.isArray(cell.styles.lineColor)) copy.styles.lineColor = [...cell.styles.lineColor];
      if (cell.styles.cellPadding && typeof cell.styles.cellPadding === 'object') {
        copy.styles.cellPadding = { ...cell.styles.cellPadding };
      }
    }
    return copy;
  }
  return cell;
}

export function cloneTableRows(rows) {
  return (rows || []).map((row) => (Array.isArray(row) ? row.map(cloneCellValue) : cloneCellValue(row)));
}

function scalePadding(pad, padScale) {
  const minPad = 0.65;
  if (pad && typeof pad === 'object') {
    const scaled = {};
    for (const key of ['top', 'right', 'bottom', 'left']) {
      if (typeof pad[key] === 'number') {
        scaled[key] = Math.max(minPad, Number((pad[key] * padScale).toFixed(2)));
      }
    }
    return scaled;
  }
  if (typeof pad === 'number') {
    return Math.max(minPad, Number((pad * padScale).toFixed(2)));
  }
  return pad;
}

export function scaleTableOptions(tableOptions, fontScale, padScale) {
  const next = { ...tableOptions };
  if (tableOptions.styles) {
    next.styles = { ...tableOptions.styles };
    if (typeof tableOptions.styles.fontSize === 'number') {
      next.styles.fontSize = Math.max(5.2, Number((tableOptions.styles.fontSize * fontScale).toFixed(2)));
    }
    if (tableOptions.styles.cellPadding !== undefined) {
      next.styles.cellPadding = scalePadding(tableOptions.styles.cellPadding, padScale);
    }
  }
  if (tableOptions.headStyles) {
    next.headStyles = { ...tableOptions.headStyles };
    if (typeof tableOptions.headStyles.fontSize === 'number') {
      next.headStyles.fontSize = Math.max(5.2, Number((tableOptions.headStyles.fontSize * fontScale).toFixed(2)));
    }
    if (tableOptions.headStyles.cellPadding !== undefined) {
      next.headStyles.cellPadding = scalePadding(tableOptions.headStyles.cellPadding, padScale);
    }
  }
  return next;
}

function scaleHeadCells(headRows, fontScale) {
  return cloneTableRows(headRows).map((row) =>
    Array.isArray(row)
      ? row.map((cell) => {
          if (cell && typeof cell === 'object' && cell.styles && typeof cell.styles.fontSize === 'number') {
            return {
              ...cell,
              styles: {
                ...cell.styles,
                fontSize: Math.max(4.9, Number((cell.styles.fontSize * fontScale).toFixed(2)))
              }
            };
          }
          return cell;
        })
      : row
  );
}

export function measureAutoTable(orientation, startY, tableOptions, head, body) {
  const scratch = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const opts = {
    ...tableOptions,
    startY,
    head: head ? cloneTableRows(head) : undefined,
    body: cloneTableRows(body),
    didDrawPage: undefined
  };
  autoTable(scratch, opts);
  return {
    pages: scratch.getNumberOfPages(),
    finalY: scratch.lastAutoTable?.finalY ?? startY
  };
}

export function measureParagraphsHeight(doc, paragraphs, maxW, lineH, gapBetween = 0) {
  let total = 0;
  const list = Array.isArray(paragraphs) ? paragraphs : [];
  for (let i = 0; i < list.length; i += 1) {
    const lines = doc.splitTextToSize(String(list[i] || ''), maxW);
    total += lines.length * lineH;
    if (i < list.length - 1) total += gapBetween;
  }
  return total;
}

export function renderTableWithSignature(doc, config) {
  const {
    orientation = 'portrait',
    startY,
    continuationStartY = 20,
    pageBottomLimit,
    head,
    contentRows = [],
    summaryRows = [],
    isCategoryRow = null,
    tableOptions = {},
    normalSigGap = 8,
    normalSigHeight = 34,
    compactSigGap = 5,
    compactSigHeight = 28,
    onContinuationPage = null,
    drawSignature
  } = config;

  const allRows = [...contentRows, ...summaryRows];
  const baseMeasure = measureAutoTable(orientation, startY, tableOptions, head, allRows);

  if (baseMeasure.finalY + normalSigGap + normalSigHeight <= pageBottomLimit) {
    autoTable(doc, {
      ...tableOptions,
      startY,
      head: cloneTableRows(head),
      body: cloneTableRows(allRows)
    });
    const sigY = (doc.lastAutoTable?.finalY ?? startY) + normalSigGap;
    drawSignature(doc, sigY, { compact: false });
    return { mode: 'normal' };
  }

  // Try gentle compaction before slicing trailing rows onto a new page.
  const presets = [
    { fontScale: 0.92, padScale: 0.72 },
    { fontScale: 0.85, padScale: 0.56 }
  ];
  for (const preset of presets) {
    const scaledOpts = scaleTableOptions(tableOptions, preset.fontScale, preset.padScale);
    const scaledHead = scaleHeadCells(head, preset.fontScale);
    const compactMeasure = measureAutoTable(orientation, startY, scaledOpts, scaledHead, allRows);
    if (
      compactMeasure.pages <= baseMeasure.pages &&
      compactMeasure.finalY + compactSigGap + compactSigHeight <= pageBottomLimit
    ) {
      autoTable(doc, {
        ...scaledOpts,
        startY,
        head: scaledHead,
        body: cloneTableRows(allRows)
      });
      const sigY = (doc.lastAutoTable?.finalY ?? startY) + compactSigGap;
      drawSignature(doc, sigY, { compact: true });
      return { mode: 'compact', preset };
    }
  }

  // Slice trailing data rows + summary rows onto a fresh page so signatures never sit alone.
  const dataIndices = [];
  for (let i = 0; i < contentRows.length; i += 1) {
    if (!isCategoryRow?.(contentRows[i])) {
      dataIndices.push(i);
    }
  }

  const tailDataCount = Math.min(2, dataIndices.length);
  if (tailDataCount === 0) {
    doc.addPage('a4', orientation);
    onContinuationPage?.(doc);
    autoTable(doc, {
      ...tableOptions,
      startY: continuationStartY,
      head: cloneTableRows(head),
      body: cloneTableRows(allRows)
    });
    const sigY = (doc.lastAutoTable?.finalY ?? continuationStartY) + normalSigGap;
    drawSignature(doc, sigY, { compact: false });
    return { mode: 'moved-all' };
  }

  let splitIdx = dataIndices[dataIndices.length - tailDataCount];
  if (splitIdx > 0 && isCategoryRow?.(contentRows[splitIdx - 1])) {
    splitIdx -= 1;
  }

  const headPart = contentRows.slice(0, splitIdx);
  if (headPart.length === 0) {
    doc.addPage('a4', orientation);
    onContinuationPage?.(doc);
    const tailMeasure = measureAutoTable(orientation, continuationStartY, tableOptions, head, allRows);
    if (tailMeasure.finalY + normalSigGap + normalSigHeight <= pageBottomLimit) {
      autoTable(doc, {
        ...tableOptions,
        startY: continuationStartY,
        head: cloneTableRows(head),
        body: cloneTableRows(allRows)
      });
      drawSignature(doc, (doc.lastAutoTable?.finalY ?? continuationStartY) + normalSigGap, { compact: false });
    } else {
      const scaledOpts = scaleTableOptions(tableOptions, 0.88, 0.65);
      const scaledHead = scaleHeadCells(head, 0.88);
      autoTable(doc, {
        ...scaledOpts,
        startY: continuationStartY,
        head: scaledHead,
        body: cloneTableRows(allRows)
      });
      drawSignature(doc, (doc.lastAutoTable?.finalY ?? continuationStartY) + compactSigGap, { compact: true });
    }
    return { mode: 'moved-all' };
  }

  const repeatCatRows = [];
  if (isCategoryRow && contentRows[splitIdx] && !isCategoryRow(contentRows[splitIdx])) {
    for (let i = splitIdx - 1; i >= 0; i -= 1) {
      if (isCategoryRow(contentRows[i])) {
        repeatCatRows.push(contentRows[i]);
        break;
      }
    }
  }
  const tailPart = [...repeatCatRows, ...contentRows.slice(splitIdx), ...summaryRows];

  autoTable(doc, {
    ...tableOptions,
    startY,
    head: cloneTableRows(head),
    body: cloneTableRows(headPart)
  });

  doc.addPage('a4', orientation);
  onContinuationPage?.(doc);

  const tailNormal = measureAutoTable(orientation, continuationStartY, tableOptions, head, tailPart);
  if (tailNormal.pages === 1 && tailNormal.finalY + normalSigGap + normalSigHeight <= pageBottomLimit) {
    autoTable(doc, {
      ...tableOptions,
      startY: continuationStartY,
      head: cloneTableRows(head),
      body: cloneTableRows(tailPart)
    });
    drawSignature(doc, (doc.lastAutoTable?.finalY ?? continuationStartY) + normalSigGap, { compact: false });
    return { mode: 'split', splitIdx, compactTail: false };
  }

  const scaledOpts = scaleTableOptions(tableOptions, 0.88, 0.65);
  const scaledHead = scaleHeadCells(head, 0.88);
  autoTable(doc, {
    ...scaledOpts,
    startY: continuationStartY,
    head: scaledHead,
    body: cloneTableRows(tailPart)
  });
  drawSignature(doc, (doc.lastAutoTable?.finalY ?? continuationStartY) + compactSigGap, { compact: true });
  return { mode: 'split', splitIdx, compactTail: true };
}

export function stampManualPageNumbers(
  doc,
  { marginRight = 12, bottomOffset = 6.5, fontSize = 8 } = {}
) {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(60, 60, 60);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginRight, pageH - bottomOffset, {
      align: 'right'
    });
  }
}
