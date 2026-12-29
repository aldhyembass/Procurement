export const UNIFORM_TABLE_LINE_WIDTH = 0.25;
export const UNIFORM_TABLE_LINE_COLOR = [25, 25, 25];

export function drawJustifiedLine(doc, line, x, y, maxW, { isLastLine = false } = {}) {
  const normalized = String(line || '').trim().replace(/\s+/g, ' ');
  if (!normalized) return;
  const spaceCount = (normalized.match(/ /g) || []).length;
  if (isLastLine || spaceCount === 0) {
    doc.text(normalized, x, y);
    return;
  }

  const extraMm = (maxW - doc.getTextWidth(normalized)) / spaceCount;
  const spaceW = Math.max(doc.getTextWidth(' '), 0.6);
  const maxExtraMm = Math.max(3.0, spaceW * 4.2);

  // Guard against extreme word-spacing rivers on lines with a very long unbroken token.
  if (extraMm <= 0.02 || extraMm > maxExtraMm) {
    doc.text(normalized, x, y);
    return;
  }

  const extraPt = extraMm * doc.internal.scaleFactor;
  doc.internal.write(`${extraPt.toFixed(4)} Tw`);
  doc.text(normalized, x, y);
  doc.internal.write('0 Tw');
}

export function writeJustifiedParagraph(doc, text, x, y, maxW, lineH, bottomLimit, onPageBreak) {
  const lines = doc.splitTextToSize(String(text || ''), maxW);
  let curY = y;
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > bottomLimit) {
      curY = onPageBreak();
    }
    drawJustifiedLine(doc, lines[i], x, curY, maxW, { isLastLine: i === lines.length - 1 });
    curY += lineH;
  }
  return curY;
}

export function writeJustifiedNumberedItem(
  doc,
  prefix,
  text,
  x,
  hangX,
  y,
  maxW,
  lineH,
  bottomLimit,
  onPageBreak
) {
  const bodyW = maxW - (hangX - x);
  const lines = doc.splitTextToSize(String(text || ''), bodyW);
  let curY = y;
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > bottomLimit) {
      curY = onPageBreak();
    }
    if (i === 0 && prefix) {
      doc.text(prefix, x, curY);
    }
    drawJustifiedLine(doc, lines[i], hangX, curY, bodyW, { isLastLine: i === lines.length - 1 });
    curY += lineH;
  }
  return curY;
}

export function layoutJustifiedBlocks(doc, blocks, availW, lineH, fontSize = 8.3) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(fontSize);

  const items = [];
  let totalHeight = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
    const block = blocks[bIdx] || {};
    const prefix = String(block.prefix || '');
    const hangIndent = prefix ? (block.hangIndent ?? 4.5) : 0;
    const width = Math.max(10, availW - hangIndent);
    const wrapped = doc.splitTextToSize(String(block.text || ''), width);
    const gapBefore = bIdx > 0 ? Number(block.gapBefore || 0) : 0;
    const gapAfter = bIdx < blocks.length - 1 ? Number(block.gapAfter ?? 0.9) : 0;

    for (let i = 0; i < wrapped.length; i += 1) {
      const heightBefore = i === 0 ? gapBefore : 0;
      const itemGapAfter = i === wrapped.length - 1 ? gapAfter : 0;
      items.push({
        prefix: i === 0 ? prefix : '',
        text: wrapped[i],
        indentX: hangIndent,
        width,
        isLastLine: i === wrapped.length - 1,
        heightBefore,
        lineH,
        gapAfter: itemGapAfter
      });
      totalHeight += heightBefore + lineH + itemGapAfter;
    }
  }

  return { items, totalHeight };
}

function getSectionHeaderHeight(headerFontSize = 8.6, headerPadY = 2.2) {
  return headerFontSize * 0.352778 * 1.15 + headerPadY * 2;
}

export function measureJustifiedSectionBox({
  doc,
  width,
  headerTitle = '',
  rows = [],
  fontSize = 8.3,
  lineH = 3.65,
  padX = 3.0,
  padY = 2.4,
  headerFontSize = 8.6,
  headerPadY = 2.2
}) {
  const innerW = Math.max(20, width - padX * 2);
  let totalHeight = 0;

  if (headerTitle) {
    totalHeight += getSectionHeaderHeight(headerFontSize, headerPadY);
  }

  for (const row of rows) {
    if (row.type === 'subhead') {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(row.fontSize ?? fontSize);
      const lines = doc.splitTextToSize(String(row.text || ''), innerW);
      const subPadY = row.padY ?? 1.9;
      totalHeight += lines.length * (row.lineH ?? 3.6) + subPadY * 2;
    } else {
      const blocks = Array.isArray(row.blocks) ? row.blocks : [{ text: String(row.text || '') }];
      const layout = layoutJustifiedBlocks(doc, blocks, innerW, row.lineH ?? lineH, row.fontSize ?? fontSize);
      const rowPadY = row.padY ?? padY;
      totalHeight += layout.totalHeight + rowPadY * 2;
    }
  }

  return { totalHeight };
}

function drawBoxRect(doc, x, y, w, h, fillRgb = null) {
  doc.setDrawColor(...UNIFORM_TABLE_LINE_COLOR);
  doc.setLineWidth(UNIFORM_TABLE_LINE_WIDTH);
  if (Array.isArray(fillRgb)) {
    doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
    doc.rect(x, y, w, h, 'FD');
  } else {
    doc.rect(x, y, w, h, 'S');
  }
}

export function drawJustifiedSectionBox({
  doc,
  x,
  y,
  width,
  bottomLimit,
  onPageBreak,
  headerTitle = '',
  rows = [],
  fontSize = 8.3,
  lineH = 3.65,
  padX = 3.0,
  padY = 2.4,
  headerFontSize = 8.6,
  headerPadY = 2.2
}) {
  const innerW = Math.max(20, width - padX * 2);
  let curY = y;

  const drawHeaderBar = (atY) => {
    const h = getSectionHeaderHeight(headerFontSize, headerPadY);
    drawBoxRect(doc, x, atY, width, h, [255, 255, 255]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(headerFontSize);
    doc.setTextColor(15, 15, 15);
    const baselineY = atY + h / 2 + headerFontSize * 0.125;
    doc.text(headerTitle, x + width / 2, baselineY, { align: 'center' });
    return atY + h;
  };

  if (headerTitle) {
    const headerH = getSectionHeaderHeight(headerFontSize, headerPadY);
    if (curY + headerH + 8 > bottomLimit && typeof onPageBreak === 'function') {
      curY = onPageBreak();
    }
    curY = drawHeaderBar(curY);
  }

  for (const row of rows) {
    if (row.type === 'subhead') {
      const subFont = row.fontSize ?? fontSize;
      const subLineH = row.lineH ?? 3.6;
      const subPadY = row.padY ?? 1.9;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(subFont);
      const lines = doc.splitTextToSize(String(row.text || ''), innerW);
      const boxH = lines.length * subLineH + subPadY * 2;
      let keepWithNext = 12;
      const nextRow = rows[rows.indexOf(row) + 1];
      if (nextRow && nextRow.type !== 'subhead') {
        const nrBlocks = Array.isArray(nextRow.blocks)
          ? nextRow.blocks
          : [{ text: String(nextRow.text || '') }];
        const nrLayout = layoutJustifiedBlocks(
          doc,
          nrBlocks,
          innerW,
          nextRow.lineH ?? lineH,
          nextRow.fontSize ?? fontSize
        );
        keepWithNext = Math.min(28, nrLayout.totalHeight + (nextRow.padY ?? padY) * 2);
      }
      if (curY + boxH + keepWithNext > bottomLimit && typeof onPageBreak === 'function') {
        curY = onPageBreak();
      }
      drawBoxRect(doc, x, curY, width, boxH, row.fillColor ?? [245, 247, 246]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(subFont);
      doc.setTextColor(15, 15, 15);
      let ty = curY + subPadY + subFont * 0.31;
      for (const line of lines) {
        doc.text(line, x + padX, ty);
        ty += subLineH;
      }
      curY += boxH;
      continue;
    }

    const rowFont = row.fontSize ?? fontSize;
    const rowLineH = row.lineH ?? lineH;
    const rowPadY = row.padY ?? padY;
    const blocks = Array.isArray(row.blocks) ? row.blocks : [{ text: String(row.text || '') }];
    const { items } = layoutJustifiedBlocks(doc, blocks, innerW, rowLineH, rowFont);

    let idx = 0;
    while (idx < items.length) {
      let chunkStart = idx;
      let usedH = rowPadY * 2;
      const avail = bottomLimit - curY;

      while (idx < items.length) {
        const it = items[idx];
        const stepH = (idx === chunkStart ? 0 : it.heightBefore) + it.lineH + (idx < items.length - 1 ? it.gapAfter : 0);
        if (idx > chunkStart && usedH + stepH > avail && typeof onPageBreak === 'function') {
          break;
        }
        usedH += stepH;
        idx += 1;
      }

      if (idx === chunkStart) {
        if (typeof onPageBreak === 'function') {
          curY = onPageBreak();
        }
        continue;
      }

      if (idx > chunkStart && curY + usedH > bottomLimit && chunkStart === 0 && typeof onPageBreak === 'function' && curY > 30) {
        // Keep a single body row intact on the next page when starting near page bottom.
        const fullCheck = rowPadY * 2 + items.reduce((s, it, k) => s + (k === 0 ? 0 : it.heightBefore) + it.lineH + (k < items.length - 1 ? it.gapAfter : 0), 0);
        if (fullCheck <= bottomLimit - 18) {
          curY = onPageBreak();
          idx = 0;
          continue;
        }
      }

      const slice = items.slice(chunkStart, idx);
      let sliceH = rowPadY * 2;
      for (let s = 0; s < slice.length; s += 1) {
        sliceH += (s === 0 ? 0 : slice[s].heightBefore) + slice[s].lineH + (s < slice.length - 1 ? slice[s].gapAfter : 0);
      }

      drawBoxRect(doc, x, curY, width, sliceH, [255, 255, 255]);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(rowFont);
      doc.setTextColor(15, 15, 15);

      let cursorY = curY + rowPadY + rowFont * 0.31;
      for (let s = 0; s < slice.length; s += 1) {
        const it = slice[s];
        if (s > 0) cursorY += it.heightBefore;
        if (it.prefix) {
          doc.text(it.prefix, x + padX, cursorY);
        }
        drawJustifiedLine(doc, it.text, x + padX + it.indentX, cursorY, it.width, {
          isLastLine: it.isLastLine
        });
        cursorY += it.lineH + (s < slice.length - 1 ? it.gapAfter : 0);
      }

      curY += sliceH;
      if (idx < items.length && typeof onPageBreak === 'function') {
        curY = onPageBreak();
      }
    }
  }

  return curY;
}
