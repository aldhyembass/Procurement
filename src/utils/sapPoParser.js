const SKEMA_BY_PO_PREFIX = {
  '41': 'ZP01 - MATERIAL ONLY',
  '42': 'ZP02 - JASA ONLY',
  '43': 'ZP03 - TURNKEY',
  '44': 'ZP04 - MATERIAL SEBAGIAN'
};

export function inferSkemaFromPoId(poId) {
  const digits = String(poId || '').replace(/\D/g, '');
  const prefix = digits.slice(0, 2);
  return {
    prefix,
    skema: SKEMA_BY_PO_PREFIX[prefix] || ''
  };
}

function bytesToLatin1(bytes) {
  const chunks = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return chunks.join('');
}

function latin1ToBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

async function inflateStreamBytes(rawBytes) {
  if (typeof DecompressionStream !== 'undefined') {
    for (const fmt of ['deflate', 'deflate-raw']) {
      try {
        const ds = new DecompressionStream(fmt);
        const stream = new Blob([rawBytes]).stream().pipeThrough(ds);
        const ab = await new Response(stream).arrayBuffer();
        return new Uint8Array(ab);
      } catch {
        // Retry with raw deflate when PDF zlib headers are omitted.
      }
    }
  }
  throw new Error('Tidak dapat mendekompresi stream PDF (FlateDecode tidak didukung).');
}

function parseIndirectObjects(pdfLatin1, pdfBytes) {
  const objects = new Map();
  const objRe = /(?:^|[\r\n])(\d+)\s+(\d+)\s+obj\b/g;
  let match;

  while ((match = objRe.exec(pdfLatin1)) !== null) {
    const num = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const endIdx = pdfLatin1.indexOf('endobj', bodyStart);
    if (endIdx === -1) continue;

    const rawBody = pdfLatin1.slice(bodyStart, endIdx);
    const streamKwIdx = findStreamKeyword(rawBody);
    if (streamKwIdx !== -1) {
      const dict = rawBody.slice(0, streamKwIdx).trim();
      let dataStart = bodyStart + streamKwIdx + 6;
      if (pdfLatin1[dataStart] === '\r' && pdfLatin1[dataStart + 1] === '\n') {
        dataStart += 2;
      } else if (pdfLatin1[dataStart] === '\n' || pdfLatin1[dataStart] === '\r') {
        dataStart += 1;
      }
      const endStreamIdx = pdfLatin1.indexOf('endstream', dataStart);
      if (endStreamIdx !== -1 && endStreamIdx <= endIdx) {
        let dataEnd = endStreamIdx;
        if (pdfLatin1[dataEnd - 2] === '\r' && pdfLatin1[dataEnd - 1] === '\n') {
          dataEnd -= 2;
        } else if (pdfLatin1[dataEnd - 1] === '\n' || pdfLatin1[dataEnd - 1] === '\r') {
          dataEnd -= 1;
        }
        objects.set(num, {
          num,
          dict,
          streamBytes: pdfBytes.subarray(dataStart, dataEnd)
        });
        objRe.lastIndex = endIdx + 6;
        continue;
      }
    }

    objects.set(num, { num, dict: rawBody.trim(), streamBytes: null });
    objRe.lastIndex = endIdx + 6;
  }

  return objects;
}

function findStreamKeyword(rawBody) {
  let idx = rawBody.indexOf('stream');
  while (idx !== -1) {
    const prev = idx > 0 ? rawBody[idx - 1] : '\n';
    const next = rawBody[idx + 6] || '';
    if (/[\s>\]]/.test(prev) && (next === '\r' || next === '\n')) {
      return idx;
    }
    idx = rawBody.indexOf('stream', idx + 6);
  }
  return -1;
}

async function getObjectStreamBytes(obj) {
  if (!obj?.streamBytes) return null;
  if (/\/FlateDecode\b/.test(obj.dict)) {
    return inflateStreamBytes(obj.streamBytes);
  }
  return obj.streamBytes;
}

async function expandObjectStreams(objects) {
  for (const obj of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(obj.dict) || !obj.streamBytes) continue;
    const nMatch = obj.dict.match(/\/N\s+(\d+)/);
    const firstMatch = obj.dict.match(/\/First\s+(\d+)/);
    if (!nMatch || !firstMatch) continue;
    const count = Number(nMatch[1]);
    const first = Number(firstMatch[1]);
    let decoded;
    try {
      decoded = bytesToLatin1(await getObjectStreamBytes(obj));
    } catch {
      continue;
    }
    const headerNums = decoded.slice(0, first).trim().split(/\s+/).map(Number);
    const entries = [];
    for (let i = 0; i + 1 < headerNums.length && entries.length < count; i += 2) {
      entries.push({ num: headerNums[i], offset: headerNums[i + 1] });
    }
    for (let i = 0; i < entries.length; i += 1) {
      const start = first + entries[i].offset;
      const end = i + 1 < entries.length ? first + entries[i + 1].offset : decoded.length;
      if (!objects.has(entries[i].num)) {
        objects.set(entries[i].num, {
          num: entries[i].num,
          dict: decoded.slice(start, end).trim(),
          streamBytes: null
        });
      }
    }
  }
}

function readBalancedDict(src, startIdx) {
  if (src[startIdx] !== '<' || src[startIdx + 1] !== '<') return null;
  let depth = 0;
  let inStr = false;
  for (let i = startIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === ')') inStr = false;
      continue;
    }
    if (ch === '(') {
      inStr = true;
      continue;
    }
    if (ch === '<' && src[i + 1] === '<') {
      depth += 1;
      i += 1;
    } else if (ch === '>' && src[i + 1] === '>') {
      depth -= 1;
      i += 1;
      if (depth === 0) return src.slice(startIdx, i + 1);
    }
  }
  return null;
}

function extractSubDict(dict, key, objects) {
  const re = new RegExp(`\\/${key}(?=[\\s<\\[])\\s*(?:(\\d+)\\s+\\d+\\s+R|(<<))`);
  const m = dict.match(re);
  if (!m) return null;
  if (m[1]) {
    const target = objects.get(Number(m[1]));
    return target ? target.dict : null;
  }
  const start = dict.indexOf('<<', m.index);
  return start !== -1 ? readBalancedDict(dict, start) : null;
}

function parseMediaBox(dict) {
  const m = dict.match(/\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

function parseRotate(dict) {
  const m = dict.match(/\/Rotate\s+(-?\d+)/);
  return m ? ((Number(m[1]) % 360) + 360) % 360 : null;
}

function collectPages(objects) {
  const pages = [];
  const rootPagesObj = [...objects.values()].find(
    (o) => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent\s+\d+/.test(o.dict)
  );

  const walk = (node, inherited) => {
    if (!node) return;
    const mediaBox = parseMediaBox(node.dict) || inherited.mediaBox;
    const rotate = parseRotate(node.dict);
    const effectiveRotate = rotate !== null ? rotate : inherited.rotate;
    const resources = extractSubDict(node.dict, 'Resources', objects) || inherited.resources;

    const kidsMatch = node.dict.match(/\/Kids\s*\[([^\]]*)\]/);
    if (kidsMatch && /\/Type\s*\/Pages\b/.test(node.dict)) {
      const refs = [...kidsMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));
      for (const ref of refs) {
        walk(objects.get(ref), { mediaBox, rotate: effectiveRotate, resources });
      }
      return;
    }

    if (/\/Type\s*\/Page\b/.test(node.dict) && !/\/Type\s*\/Pages\b/.test(node.dict)) {
      const contentRefs = [];
      const arrMatch = node.dict.match(/\/Contents\s*\[([^\]]*)\]/);
      const singleMatch = node.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      if (arrMatch) {
        for (const rm of arrMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
          contentRefs.push(Number(rm[1]));
        }
      } else if (singleMatch) {
        contentRefs.push(Number(singleMatch[1]));
      }
      pages.push({
        mediaBox: mediaBox || [0, 0, 595.28, 841.89],
        rotate: effectiveRotate ?? 0,
        resources: resources || '',
        contentRefs
      });
    }
  };

  if (rootPagesObj) {
    walk(rootPagesObj, { mediaBox: null, rotate: 0, resources: '' });
  } else {
    for (const o of objects.values()) {
      if (/\/Type\s*\/Page\b/.test(o.dict) && !/\/Type\s*\/Pages\b/.test(o.dict)) {
        walk(o, { mediaBox: [0, 0, 595.28, 841.89], rotate: 0, resources: '' });
      }
    }
  }
  return pages;
}

function hexToUtf16(hex) {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = parseInt(clean.slice(i, i + 4), 16);
    if (Number.isFinite(code) && code > 0) {
      out += String.fromCharCode(code);
    }
  }
  if (!out && clean.length === 2) {
    out = String.fromCharCode(parseInt(clean, 16));
  }
  return out;
}

function parseToUnicodeCMap(cmapText) {
  const map = new Map();
  let codeBytes = 1;

  const csRange = cmapText.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
  if (csRange) {
    const firstHex = csRange[1].match(/<([0-9a-fA-F]+)>/);
    if (firstHex && firstHex[1].length >= 4) {
      codeBytes = Math.max(1, Math.floor(firstHex[1].length / 2));
    }
  }

  for (const block of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const entry of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(parseInt(entry[1], 16), hexToUtf16(entry[2]));
    }
  }

  for (const block of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1];
    const lineRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g;
    let rm;
    while ((rm = lineRe.exec(body)) !== null) {
      const start = parseInt(rm[1], 16);
      const end = parseInt(rm[2], 16);
      if (rm[3]) {
        let dst = parseInt(rm[3], 16);
        const isWide = rm[3].length >= 4;
        for (let code = start; code <= end; code += 1) {
          if (isWide) {
            map.set(code, String.fromCharCode(dst));
          } else {
            map.set(code, String.fromCharCode(dst));
          }
          dst += 1;
        }
      } else if (rm[4]) {
        const arr = [...rm[4].matchAll(/<([0-9a-fA-F]+)>/g)].map((m) => m[1]);
        for (let i = 0; i < arr.length && start + i <= end; i += 1) {
          map.set(start + i, hexToUtf16(arr[i]));
        }
      }
    }
  }

  return { map, codeBytes };
}

async function resolvePageFonts(resourcesDict, objects, fontCache) {
  const fonts = new Map();
  const fontSubDict = extractSubDict(resourcesDict, 'Font', objects);
  if (!fontSubDict) return fonts;

  for (const fm of fontSubDict.matchAll(/\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
    const alias = fm[1];
    const objNum = Number(fm[2]);
    if (fontCache.has(objNum)) {
      fonts.set(alias, fontCache.get(objNum));
      continue;
    }
    const fontObj = objects.get(objNum);
    let info = { cmap: null, codeBytes: 1, widths: null, firstChar: 0 };
    if (fontObj) {
      const tuMatch = fontObj.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
      if (tuMatch) {
        const tuObj = objects.get(Number(tuMatch[1]));
        if (tuObj?.streamBytes) {
          try {
            const cmapText = bytesToLatin1(await getObjectStreamBytes(tuObj));
            const parsed = parseToUnicodeCMap(cmapText);
            info.cmap = parsed.map;
            info.codeBytes = parsed.codeBytes;
          } catch {
            info.cmap = null;
          }
        }
      }
      const fcMatch = fontObj.dict.match(/\/FirstChar\s+(\d+)/);
      const wMatch = fontObj.dict.match(/\/Widths\s*\[([^\]]*)\]/);
      if (wMatch) {
        info.firstChar = fcMatch ? Number(fcMatch[1]) : 0;
        info.widths = wMatch[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
      }
    }
    fontCache.set(objNum, info);
    fonts.set(alias, info);
  }
  return fonts;
}

function decodePdfLiteral(rawBytes, fontInfo) {
  if (!fontInfo?.cmap || fontInfo.cmap.size === 0) {
    return bytesToLatin1(rawBytes);
  }
  const { cmap: map, codeBytes } = fontInfo;
  let out = '';
  for (let i = 0; i < rawBytes.length; i += codeBytes) {
    let code = 0;
    for (let b = 0; b < codeBytes && i + b < rawBytes.length; b += 1) {
      code = (code << 8) | rawBytes[i + b];
    }
    out += map.has(code) ? map.get(code) : '';
  }
  return out;
}

function estimateRawWidth(rawBytes, fontInfo, fontSize) {
  if (!fontSize) return 0;
  if (fontInfo?.widths?.length) {
    let total = 0;
    for (let i = 0; i < rawBytes.length; i += 1) {
      const idx = rawBytes[i] - (fontInfo.firstChar || 0);
      const w = idx >= 0 && idx < fontInfo.widths.length ? fontInfo.widths[idx] : 500;
      total += w;
    }
    return (total / 1000) * fontSize;
  }
  return rawBytes.length * fontSize * 0.48;
}

function mulMat(m1, m2) {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5]
  ];
}

function transformPt(x, y, m) {
  return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
}

function toVisualCoords(ux, uy, mediaBox, rotate) {
  const [, , x1, y1] = mediaBox;
  if (rotate === 90) return [uy, ux];
  if (rotate === 180) return [x1 - ux, uy];
  if (rotate === 270) return [y1 - uy, x1 - ux];
  return [ux, y1 - uy];
}

function tokenizeContentStream(src) {
  const tokens = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    if (ch <= ' ') {
      i += 1;
      continue;
    }
    if (ch === '%') {
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '(') {
      i += 1;
      let depth = 1;
      let str = '';
      while (i < len && depth > 0) {
        const c = src[i];
        if (c === '\\') {
          i += 1;
          const esc = src[i] || '';
          if (esc === 'n') str += '\n';
          else if (esc === 'r') str += '\r';
          else if (esc === 't') str += '\t';
          else if (esc === 'b') str += '\b';
          else if (esc === 'f') str += '\f';
          else if (esc === '\r') {
            if (src[i + 1] === '\n') i += 1;
          } else if (esc === '\n') {
            // Line continuation backslash.
          } else if (esc >= '0' && esc <= '7') {
            let oct = esc;
            if (src[i + 1] >= '0' && src[i + 1] <= '7') {
              oct += src[i + 1];
              i += 1;
              if (src[i + 1] >= '0' && src[i + 1] <= '7') {
                oct += src[i + 1];
                i += 1;
              }
            }
            str += String.fromCharCode(parseInt(oct, 8) & 0xff);
          } else {
            str += esc;
          }
          i += 1;
        } else if (c === '(') {
          depth += 1;
          str += c;
          i += 1;
        } else if (c === ')') {
          depth -= 1;
          if (depth > 0) str += c;
          i += 1;
        } else {
          str += c;
          i += 1;
        }
      }
      tokens.push({ type: 'str', value: str });
      continue;
    }
    if (ch === '<' && src[i + 1] !== '<') {
      const end = src.indexOf('>', i + 1);
      if (end === -1) break;
      const hex = src.slice(i + 1, end).replace(/\s+/g, '');
      const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
      let str = '';
      for (let h = 0; h < padded.length; h += 2) {
        str += String.fromCharCode(parseInt(padded.slice(h, h + 2), 16));
      }
      tokens.push({ type: 'str', value: str });
      i = end + 1;
      continue;
    }
    if (ch === '[' || ch === ']') {
      tokens.push({ type: ch, value: ch });
      i += 1;
      continue;
    }
    if (ch === '<' && src[i + 1] === '<') {
      i += 2;
      continue;
    }
    if (ch === '>' && src[i + 1] === '>') {
      i += 2;
      continue;
    }
    if (ch === '/') {
      i += 1;
      let name = '';
      while (i < len && src[i] > ' ' && !'()<>[]{}/%'.includes(src[i])) {
        name += src[i];
        i += 1;
      }
      tokens.push({ type: 'name', value: name });
      continue;
    }

    let word = '';
    while (i < len && src[i] > ' ' && !'()<>[]{}/%'.includes(src[i])) {
      word += src[i];
      i += 1;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'num', value: Number(word) });
    } else if (word) {
      tokens.push({ type: 'op', value: word });
    }
  }
  return tokens;
}

function extractPageFragments(streamText, fonts, mediaBox, rotate) {
  const tokens = tokenizeContentStream(streamText);
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  let activeFont = null;
  let fontSize = 10;
  const operands = [];
  const fragments = [];

  const pushDecodedFragment = (decoded, xOffset = 0) => {
    const trimmed = decoded.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    const localMat = mulMat([1, 0, 0, 1, xOffset, 0], mulMat(tm, ctm));
    const [ux, uy] = transformPt(0, 0, localMat);
    const [vx, vy] = toVisualCoords(ux, uy, mediaBox, rotate);
    fragments.push({
      text: trimmed,
      x: vx,
      y: vy,
      fontSize: Math.max(fontSize * Math.hypot(localMat[0], localMat[1]), 1)
    });
  };

  const pushFragment = (rawStr, xOffset = 0) => {
    const rawBytes = latin1ToBytes(rawStr);
    const decoded = decodePdfLiteral(rawBytes, activeFont);
    const advLocal = estimateRawWidth(rawBytes, activeFont, fontSize);
    pushDecodedFragment(decoded, xOffset);
    return advLocal;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.type === '[') {
      const arr = [];
      i += 1;
      while (i < tokens.length && tokens[i].type !== ']') {
        arr.push(tokens[i]);
        i += 1;
      }
      operands.push({ type: 'arr', value: arr });
      continue;
    }
    if (tok.type !== 'op') {
      operands.push(tok);
      continue;
    }

    const op = tok.value;
    if (op === 'q') {
      stack.push([...ctm]);
    } else if (op === 'Q') {
      if (stack.length) ctm = stack.pop();
    } else if (op === 'cm' && operands.length >= 6) {
      const vals = operands.slice(-6).map((o) => Number(o.value) || 0);
      ctm = mulMat(vals, ctm);
    } else if (op === 'BT') {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
    } else if (op === 'Tf' && operands.length >= 2) {
      const fontName = String(operands[operands.length - 2].value || '');
      fontSize = Number(operands[operands.length - 1].value) || 10;
      activeFont = fonts.get(fontName) || null;
    } else if (op === 'Tm' && operands.length >= 6) {
      const vals = operands.slice(-6).map((o) => Number(o.value) || 0);
      tm = vals;
      tlm = [...vals];
    } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
      const tx = Number(operands[operands.length - 2].value) || 0;
      const ty = Number(operands[operands.length - 1].value) || 0;
      if (op === 'TD') leading = -ty;
      tlm = mulMat([1, 0, 0, 1, tx, ty], tlm);
      tm = [...tlm];
    } else if (op === 'TL' && operands.length >= 1) {
      leading = Number(operands[operands.length - 1].value) || 0;
    } else if (op === 'T*') {
      tlm = mulMat([1, 0, 0, 1, 0, -leading], tlm);
      tm = [...tlm];
    } else if (op === 'Tj' && operands.length >= 1 && operands[operands.length - 1].type === 'str') {
      const adv = pushFragment(operands[operands.length - 1].value, 0);
      tm = mulMat([1, 0, 0, 1, adv, 0], tm);
    } else if (op === "'" && operands.length >= 1 && operands[operands.length - 1].type === 'str') {
      tlm = mulMat([1, 0, 0, 1, 0, -leading], tlm);
      tm = [...tlm];
      const adv = pushFragment(operands[operands.length - 1].value, 0);
      tm = mulMat([1, 0, 0, 1, adv, 0], tm);
    } else if (op === '"' && operands.length >= 3 && operands[operands.length - 1].type === 'str') {
      tlm = mulMat([1, 0, 0, 1, 0, -leading], tlm);
      tm = [...tlm];
      const adv = pushFragment(operands[operands.length - 1].value, 0);
      tm = mulMat([1, 0, 0, 1, adv, 0], tm);
    } else if (op === 'TJ' && operands.length >= 1 && operands[operands.length - 1].type === 'arr') {
      const items = operands[operands.length - 1].value;
      let curDecoded = '';
      let segX = 0;
      let segStartX = 0;

      const flushSeg = () => {
        if (curDecoded) {
          pushDecodedFragment(curDecoded, segStartX);
          curDecoded = '';
        }
      };

      for (const el of items) {
        if (el.type === 'str') {
          if (!curDecoded) segStartX = segX;
          const b = latin1ToBytes(el.value);
          curDecoded += decodePdfLiteral(b, activeFont);
          segX += estimateRawWidth(b, activeFont, fontSize);
        } else if (el.type === 'num') {
          const shift = (-el.value / 1000) * fontSize;
          // Large negative kerning jumps represent separate table columns in SAP PDFs.
          if (Math.abs(el.value) > 250 && curDecoded) {
            flushSeg();
          } else if (el.value < -120 && curDecoded && !curDecoded.endsWith(' ')) {
            curDecoded += ' ';
          }
          segX += shift;
        }
      }
      flushSeg();
      tm = mulMat([1, 0, 0, 1, segX, 0], tm);
    }
    operands.length = 0;
  }

  return fragments;
}

function groupFragmentsIntoLines(fragments, yTolerance = 4.2) {
  const sorted = [...fragments].sort((a, b) => (Math.abs(a.y - b.y) > yTolerance ? a.y - b.y : a.x - b.x));
  const lines = [];
  for (const frag of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - frag.y) <= yTolerance) {
      last.cells.push(frag);
      last.y = (last.y * (last.cells.length - 1) + frag.y) / last.cells.length;
    } else {
      lines.push({ y: frag.y, cells: [frag] });
    }
  }
  for (const line of lines) {
    line.cells.sort((a, b) => a.x - b.x);
    line.text = line.cells.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim();
  }
  return lines;
}

export async function extractPdfPages(arrayBuffer) {
  const pdfBytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const pdfLatin1 = bytesToLatin1(pdfBytes);
  if (!pdfLatin1.includes('%PDF-')) {
    throw new Error('File bukan dokumen PDF yang valid.');
  }

  const objects = parseIndirectObjects(pdfLatin1, pdfBytes);
  await expandObjectStreams(objects);
  const pageDefs = collectPages(objects);
  if (!pageDefs.length) {
    throw new Error('Tidak ditemukan halaman pada file PDF.');
  }

  const fontCache = new Map();
  const pages = [];

  for (let i = 0; i < pageDefs.length; i += 1) {
    const pdef = pageDefs[i];
    const fonts = await resolvePageFonts(pdef.resources, objects, fontCache);
    const streamParts = [];
    for (const ref of pdef.contentRefs) {
      const cObj = objects.get(ref);
      if (!cObj?.streamBytes) continue;
      const dec = await getObjectStreamBytes(cObj);
      streamParts.push(bytesToLatin1(dec));
    }
    const contentText = streamParts.join('\n');
    const fragments = extractPageFragments(contentText, fonts, pdef.mediaBox, pdef.rotate);
    const lines = groupFragmentsIntoLines(fragments);
    pages.push({
      pageNumber: i + 1,
      mediaBox: pdef.mediaBox,
      rotate: pdef.rotate,
      lines,
      text: lines.map((l) => l.text).join('\n')
    });
  }

  return pages;
}

function parseSapDate(raw) {
  const s = String(raw || '').trim();
  const dmy = s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const iso = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return '';
}

function parseSapNumber(raw) {
  const clean = String(raw || '').replace(/[^\d.,-]/g, '').trim();
  if (!clean) return 0;
  // SAP Indonesian POs format thousands with dots and optional decimals with commas.
  if (clean.includes(',') && clean.includes('.')) {
    const normalized = clean.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? Math.round(val) : 0;
  }
  if (/^\d{1,3}(?:\.\d{3})+$/.test(clean)) {
    return Number(clean.replace(/\./g, '')) || 0;
  }
  if (clean.includes(',')) {
    return Math.round(Number(clean.replace(',', '.')) || 0);
  }
  return Math.round(Number(clean) || 0);
}

function parseSapDecimal(raw) {
  const clean = String(raw || '').replace(/[^\d.,-]/g, '').trim();
  if (!clean) return 0;
  if (clean.includes(',') && clean.includes('.')) {
    const normalized = clean.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? val : 0;
  }
  if (/^\d{1,3}(?:\.\d{3})+$/.test(clean)) {
    return Number(clean.replace(/\./g, '')) || 0;
  }
  if (clean.includes(',')) {
    const val = Number(clean.replace(',', '.'));
    return Number.isFinite(val) ? val : 0;
  }
  const val = Number(clean);
  return Number.isFinite(val) ? val : 0;
}

function isSpoolCoverPage(text) {
  return /Spool\s+request/i.test(text) && /Device\s+type|SAPWIN/i.test(text);
}

function isIgnorableTableLine(lineText) {
  const t = String(lineText || '').trim();
  if (!t) return true;
  if (/^Printed from SAP/i.test(t)) return true;
  if (/^Page\s+\d+\s+of\s+\d+$/i.test(t)) return true;
  if (/^ITEM\s+DESCRIPTION\s+PLANT/i.test(t)) return true;
  if (/^JUMLAH\b/i.test(t)) return true;
  if (/^PO\.?\s*AMOUNT\b/i.test(t)) return true;
  if (/^V\.?A\.?T\b/i.test(t)) return true;
  if (/^TOTAL\b/i.test(t)) return true;
  return false;
}

function parsePoLineRow(line) {
  const cells = line.cells;
  if (!cells.length) return null;
  const fullText = line.text;
  const firstTokenMatch = fullText.match(/^(\d{5})\s+(.*)$/);
  if (!firstTokenMatch) return null;

  const itemNo = firstTokenMatch[1];
  const rest = firstTokenMatch[2].trim();
  // Match trailing SAP columns: plant, volume, unit, unitPrice, lineTotal, shipping, deliveryDate.
  const tailRe = /^(.+?)\s+(Pare\s+Pare|[A-Za-z][A-Za-z0-9-]{1,20})\s+(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:[.,]\d+)?)\s+([A-Za-z0-9]{1,8})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s+(\d{2}\.\d{2}\.\d{4})$/i;
  const m = rest.match(tailRe);
  if (!m) return null;

  return {
    item: itemNo,
    description: m[1].replace(/\s+/g, ' ').trim(),
    plant: m[2].trim(),
    volume: parseSapDecimal(m[3]),
    satuan: m[4].trim().toUpperCase(),
    hargaSatuan: parseSapNumber(m[5]),
    jumlahHarga: parseSapNumber(m[6]),
    biayaKirim: parseSapNumber(m[7]),
    dlvrDate: m[8],
    dlvrDateIso: parseSapDate(m[8]),
    descX: cells[1]?.x ?? cells[0].x + 25
  };
}

export async function parseSapPoPdf(arrayBuffer, fileName = '') {
  const pages = await extractPdfPages(arrayBuffer);
  const poPages = pages.filter((p) => !isSpoolCoverPage(p.text));
  if (!poPages.length) {
    throw new Error('Isi dokumen Purchase Order SAP tidak ditemukan dalam file PDF.');
  }

  let poId = '';
  let nomorPesanan = '';
  let poDateRaw = '';
  let poDateIso = '';
  let currency = 'IDR';
  let vendorCode = '';
  let vendorName = '';
  let poAmount = 0;
  let vat = 0;
  let grandTotal = 0;
  let signatoryName = '';
  let signatoryJabatan = '';
  let signatoryNik = '';

  const items = [];
  let inTable = false;
  let afterTableTotals = false;
  let activeSignLines = [];

  for (const page of poPages) {
    const lines = page.lines;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const text = line.text;

      if (!poId) {
        const mNomor = text.match(/\bNomor\s*:\s*(\d{10})\b/i);
        if (mNomor) poId = mNomor[1];
      }
      if (!nomorPesanan) {
        const mNo = text.match(/\bNo\.\s*:\s*(\d{10}[^\s]*)/i);
        if (mNo) nomorPesanan = mNo[1].trim();
      }
      if (!poDateIso) {
        const mDate = text.match(/\bTgl\.?(?:\s*Create)?\s*:\s*(\d{2}\.\d{2}\.\d{4})/i);
        if (mDate) {
          poDateRaw = mDate[1];
          poDateIso = parseSapDate(mDate[1]);
        }
      }
      const mCurr = text.match(/\bCurrency\s*:\s*([A-Z]{3})\b/i);
      if (mCurr) currency = mCurr[1].toUpperCase();

      if (/Vendor\s+Information/i.test(text)) {
        for (let k = i + 1; k < Math.min(i + 4, lines.length); k += 1) {
          const rightCells = lines[k].cells.filter((c) => c.x >= (line.cells[0]?.x || 0) - 80);
          const candidate = rightCells.map((c) => c.text).join(' ').trim();
          if (!candidate) continue;
          if (!vendorCode && /^TA\d{3,}$/i.test(candidate)) {
            vendorCode = candidate.toUpperCase();
          } else if (!vendorName && !/\b(Nomor|No\.|Tgl|Currency)\b/i.test(candidate)) {
            vendorName = candidate;
            break;
          }
        }
      }

      if (/^ITEM\s+DESCRIPTION\s+PLANT/i.test(text)) {
        inTable = true;
        afterTableTotals = false;
        continue;
      }

      if (/^JUMLAH\s+HARGA\s*\+\s*BIAYA\s*KIRIM/i.test(text)) {
        const nums = text.match(/[\d.,]+/g);
        if (nums?.length && !poAmount) {
          poAmount = parseSapNumber(nums[nums.length - 1]);
        }
        inTable = false;
        afterTableTotals = true;
        continue;
      }

      if (/^JUMLAH\b/i.test(text)) {
        const nums = text.match(/[\d.,]+/g);
        if (nums?.length && !poAmount) {
          poAmount = parseSapNumber(nums[0]);
        }
        inTable = false;
        afterTableTotals = true;
        continue;
      }

      const mPoAmt = text.match(/\bPO\.?\s*AMOUNT\s+([\d.,]+)/i);
      if (mPoAmt) {
        poAmount = parseSapNumber(mPoAmt[1]);
        afterTableTotals = true;
        continue;
      }
      const mVat = text.match(/\bV\.?A\.?T\s+([\d.,]+)/i);
      if (mVat) {
        vat = parseSapNumber(mVat[1]);
        afterTableTotals = true;
        continue;
      }
      const mTot = text.match(/^TOTAL\s+([\d.,]+)/i);
      if (mTot) {
        grandTotal = parseSapNumber(mTot[1]);
        afterTableTotals = true;
        continue;
      }

      if (inTable) {
        if (/^(?:PT\.?\s*TELKOM\s+AKSES|PURCHASE\s+ORDER|Vendor\s+Information)\b/i.test(text)) {
          inTable = false;
          continue;
        }
        if (isIgnorableTableLine(text)) continue;
        const parsedRow = parsePoLineRow(line);
        if (parsedRow) {
          items.push(parsedRow);
          continue;
        }
        // Append wrapped description lines onto the preceding PO item row.
        if (items.length > 0 && !/^\d{5}\b/.test(text) && !/\b\d{2}\.\d{2}\.\d{4}\b/.test(text)) {
          const prev = items[items.length - 1];
          const cleanPart = text.replace(/\s+/g, ' ').trim();
          if (cleanPart && !prev.description.includes(cleanPart)) {
            prev.description = `${prev.description} ${cleanPart}`.trim();
          }
        }
        continue;
      }

      if (afterTableTotals && !isIgnorableTableLine(text)) {
        const cleaned = text.trim();
        if (!/^[A-Z\s.,-]+,\s*\d{2}\.\d{2}\.\d{4}$/.test(cleaned) && !/\bIDR\b/.test(cleaned)) {
          activeSignLines.push(cleaned);
        }
      }
    }
  }

  if (activeSignLines.length >= 2) {
    signatoryName = activeSignLines[0] || '';
    signatoryJabatan = activeSignLines[1] || '';
    const nikCand = activeSignLines.find((l) => /^\d{5,10}$/.test(l));
    if (nikCand) signatoryNik = nikCand;
  }

  if (!poId && nomorPesanan) {
    poId = nomorPesanan.replace(/\D/g, '').slice(0, 10);
  }
  if (!nomorPesanan && poId) {
    nomorPesanan = poId;
  }
  if (!items.length) {
    throw new Error('Tidak ditemukan baris item PO SAP (00010, 00020, ...) pada file PDF.');
  }

  const cleanItems = items.map(({ descX, ...rest }) => rest);
  const sumItems = cleanItems.reduce((acc, it) => acc + (Number(it.jumlahHarga) || 0), 0);
  if (!poAmount) poAmount = sumItems;
  if (!grandTotal && poAmount) grandTotal = poAmount + vat;
  const deliveryDates = [...new Set(cleanItems.map((it) => it.dlvrDateIso).filter(Boolean))].sort();
  const { prefix: skemaPrefix, skema } = inferSkemaFromPoId(poId);

  return {
    fileName: fileName || '',
    pageCount: pages.length,
    poPageCount: poPages.length,
    poId,
    nomorPesanan,
    poDateRaw,
    poDateIso,
    currency,
    vendorCode,
    vendorName,
    skemaPrefix,
    skema,
    items: cleanItems,
    itemCount: cleanItems.length,
    sumItems,
    poAmount,
    vat,
    grandTotal,
    deliveryDates,
    deliveryDateIso: deliveryDates[0] || '',
    signatoryName,
    signatoryJabatan,
    signatoryNik
  };
}
