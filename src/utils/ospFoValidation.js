import { formatOspFoId, normalizePelimpahanId, normalizePenetapanId } from './ospFoIds.js';

export function normalizeDesignatorKey(rawDes, khsIndex = null) {
  const upper = String(rawDes ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (khsIndex) {
    if (khsIndex.has(upper)) {
      return String(khsIndex.get(upper)?.designator || upper).trim().toUpperCase();
    }
    const stripped = upper.replace(/-+$/, '').trim();
    if (stripped && stripped !== upper && khsIndex.has(stripped)) {
      return String(khsIndex.get(stripped)?.designator || stripped).trim().toUpperCase();
    }
  }
  return upper;
}

export function findDuplicateDesignatorsInLop(boqRows, khsIndex = null) {
  const groups = new Map();
  const rows = Array.isArray(boqRows) ? boqRows : [];

  rows.forEach((row, idx) => {
    const raw = String(row?.designator || '').trim();
    if (!raw) return;
    const key = normalizeDesignatorKey(raw, khsIndex);
    if (!key) return;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        designator: raw,
        rowIndices: [],
        rowNumbers: []
      });
    }
    const g = groups.get(key);
    g.rowIndices.push(idx);
    g.rowNumbers.push(idx + 1);
  });

  const duplicates = [];
  const duplicateKeys = new Set();
  const duplicateRowIndices = new Set();

  for (const group of groups.values()) {
    if (group.rowIndices.length > 1) {
      duplicates.push(group);
      duplicateKeys.add(group.key);
      group.rowIndices.forEach((rIdx) => duplicateRowIndices.add(rIdx));
    }
  }

  return {
    hasDuplicates: duplicates.length > 0,
    duplicateKeys,
    duplicateRowIndices,
    duplicates
  };
}

export function findExistingDesignatorRowInLop(boqRows, rawDes, excludeRowIdx = -1, khsIndex = null) {
  const targetKey = normalizeDesignatorKey(rawDes, khsIndex);
  if (!targetKey) return null;
  const rows = Array.isArray(boqRows) ? boqRows : [];
  for (let idx = 0; idx < rows.length; idx += 1) {
    if (idx === excludeRowIdx) continue;
    const rowDes = String(rows[idx]?.designator || '').trim();
    if (!rowDes) continue;
    if (normalizeDesignatorKey(rowDes, khsIndex) === targetKey) {
      return {
        designator: rowDes,
        rowIndex: idx,
        rowNumber: idx + 1
      };
    }
  }
  return null;
}

export function findDuplicateDesignatorsInAllLops(lokasiList, khsIndex = null) {
  const results = [];
  const list = Array.isArray(lokasiList) ? lokasiList : [];
  for (const lok of list) {
    const wbs = String(lok?.wbs || '').trim();
    if (!wbs) continue;
    const res = findDuplicateDesignatorsInLop(lok.boq, khsIndex);
    if (res.hasDuplicates) {
      results.push({
        lokUid: lok.uid,
        wbs,
        ...res
      });
    }
  }
  return results;
}

export function normalizeWbsKey(rawWbs) {
  return String(rawWbs ?? '').trim().toUpperCase();
}

export function normalizeSiteIdKey(rawSiteId) {
  return String(rawSiteId ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function buildUsedWbsIndex(state, { excludePelimpahanId = '', excludePenetapanId = '' } = {}) {
  const index = new Map();
  if (!state || typeof state !== 'object') return index;

  const penetapanList = Array.isArray(state.penetapanList) ? state.penetapanList : [];
  const kesanggupanList = Array.isArray(state.kesanggupanList) ? state.kesanggupanList : [];
  const pesananList = Array.isArray(state.pesananList) ? state.pesananList : [];
  const pelimpahanList = Array.isArray(state.pelimpahanList) ? state.pelimpahanList : [];

  const penetapanById = new Map();
  penetapanList.forEach((p) => {
    const id = normalizePenetapanId(p?.id);
    if (id) penetapanById.set(id, p);
  });

  const excludedPlmIds = new Set();
  const excludedPenIds = new Set();

  if (excludePelimpahanId) {
    const exPlm = normalizePelimpahanId(excludePelimpahanId);
    if (exPlm) {
      excludedPlmIds.add(exPlm);
      penetapanList.forEach((p) => {
        if (p?.pelimpahanId && normalizePelimpahanId(p.pelimpahanId) === exPlm) {
          const pId = normalizePenetapanId(p.id);
          if (pId) excludedPenIds.add(pId);
        }
      });
    }
  }

  if (excludePenetapanId) {
    const exPen = normalizePenetapanId(excludePenetapanId);
    if (exPen) {
      excludedPenIds.add(exPen);
      const linkedPen = penetapanById.get(exPen);
      if (linkedPen?.pelimpahanId) {
        const linkedPlm = normalizePelimpahanId(linkedPen.pelimpahanId);
        if (linkedPlm) excludedPlmIds.add(linkedPlm);
      }
    }
  }

  const recordWbs = (rawWbs, stage, docId, status) => {
    const cleanWbs = String(rawWbs || '').trim();
    const key = normalizeWbsKey(cleanWbs);
    if (!key) return;
    if (!index.has(key)) {
      index.set(key, {
        wbs: cleanWbs,
        refs: [],
        seenRefs: new Set(),
        primaryId: '',
        summaryText: ''
      });
    }
    const entry = index.get(key);
    const refKey = `${stage}|${docId}`;
    if (!entry.seenRefs.has(refKey)) {
      entry.seenRefs.add(refKey);
      entry.refs.push({ stage, id: docId, status: String(status || 'Aktif') });
    }
  };

  const recordLokasiList = (lokasiList, stage, docId, status) => {
    if (!Array.isArray(lokasiList)) return;
    lokasiList.forEach((lok) => {
      recordWbs(lok?.wbs, stage, docId, status);
    });
  };

  pesananList.forEach((rec) => {
    if (!rec || rec.status === 'Cancel') return;
    const penId = normalizePenetapanId(rec.penetapanId || rec.id);
    if (penId && excludedPenIds.has(penId)) return;
    const lokList = rec.penetapanSnapshot?.lokasi || penetapanById.get(penId)?.lokasi || [];
    const docId = formatOspFoId('pesanan', rec.id || penId);
    recordLokasiList(lokList, 'Pesanan', docId, rec.status);
  });

  kesanggupanList.forEach((rec) => {
    if (!rec || rec.status === 'Cancel') return;
    const penId = normalizePenetapanId(rec.penetapanId || rec.id);
    if (penId && excludedPenIds.has(penId)) return;
    const lokList = rec.penetapanSnapshot?.lokasi || penetapanById.get(penId)?.lokasi || [];
    const docId = formatOspFoId('kesanggupan', rec.id || penId);
    recordLokasiList(lokList, 'Kesanggupan', docId, rec.status);
  });

  penetapanList.forEach((rec) => {
    if (!rec || rec.status === 'Cancel') return;
    const penId = normalizePenetapanId(rec.id);
    if (penId && excludedPenIds.has(penId)) return;
    const docId = formatOspFoId('penetapan', rec.id);
    recordLokasiList(rec.lokasi, 'Penetapan', docId, rec.status);
  });

  pelimpahanList.forEach((rec) => {
    if (!rec || rec.status === 'Cancel') return;
    const plmId = normalizePelimpahanId(rec.id);
    if (plmId && excludedPlmIds.has(plmId)) return;
    recordLokasiList(rec.lokasi, 'Pelimpahan', plmId, rec.status);
  });

  for (const entry of index.values()) {
    delete entry.seenRefs;
    entry.primaryId = entry.refs[0]?.id || '';
    const head = entry.refs
      .slice(0, 2)
      .map((r) => `${r.stage} ${r.id} (${r.status})`)
      .join(', ');
    entry.summaryText = entry.refs.length > 2 ? `${head}, +${entry.refs.length - 2} lainnya` : head;
  }

  return index;
}

export function formatLopDisplayName(namaLop, siteId) {
  const name = String(namaLop ?? '').trim();
  const site = String(siteId ?? '').trim();
  if (!site) return name || '-';
  if (!name || name === '-') return site;
  const suffix = ` - ${site}`;
  if (name.toUpperCase().endsWith(suffix.toUpperCase())) return name;
  return `${name}${suffix}`;
}

export function findWbsConflictsInLokasi(lokasiList, usedWbsIndex = null) {
  const list = Array.isArray(lokasiList) ? lokasiList : [];
  const externalConflicts = [];
  const externalRowIndices = new Set();
  const internalGroups = new Map();
  const conflictRowIndices = new Set();
  const duplicateWbsRowIndices = new Set();

  list.forEach((lok, idx) => {
    const cleanWbs = String(lok?.wbs || '').trim();
    const key = normalizeWbsKey(cleanWbs);
    if (!key) return;

    const info = usedWbsIndex ? usedWbsIndex.get(key) : null;
    if (info) {
      externalConflicts.push({
        rowIndex: idx,
        rowNumber: idx + 1,
        lokUid: lok.uid,
        wbs: cleanWbs,
        info
      });
      externalRowIndices.add(idx);
      conflictRowIndices.add(idx);
    }

    if (!internalGroups.has(key)) {
      internalGroups.set(key, {
        key,
        wbs: cleanWbs,
        rowIndices: [],
        rowNumbers: [],
        siteIds: []
      });
    }
    const group = internalGroups.get(key);
    group.rowIndices.push(idx);
    group.rowNumbers.push(idx + 1);
    group.siteIds.push(String(lok?.siteId || '').trim());
  });

  const internalDuplicates = [];
  const internalDuplicateIndices = new Set();

  for (const group of internalGroups.values()) {
    if (group.rowIndices.length > 1) {
      group.rowIndices.forEach((idx) => duplicateWbsRowIndices.add(idx));

      // Duplicate WBS within the same document is allowed if every row has a distinct SITE-ID.
      const missingIndices = [];
      const siteGroups = new Map();
      group.rowIndices.forEach((rowIdx, pos) => {
        const sid = group.siteIds[pos];
        const sidKey = sid.toUpperCase();
        if (!sidKey) {
          missingIndices.push(rowIdx);
        } else {
          if (!siteGroups.has(sidKey)) siteGroups.set(sidKey, []);
          siteGroups.get(sidKey).push(rowIdx);
        }
      });

      if (missingIndices.length > 0) {
        internalDuplicates.push({
          ...group,
          reason: 'missing_site_id'
        });
        missingIndices.forEach((idx) => {
          internalDuplicateIndices.add(idx);
          conflictRowIndices.add(idx);
        });
      }

      for (const [sidKey, rowIdxs] of siteGroups.entries()) {
        if (rowIdxs.length > 1) {
          internalDuplicates.push({
            ...group,
            rowIndices: rowIdxs,
            rowNumbers: rowIdxs.map((i) => i + 1),
            siteId: sidKey,
            reason: 'duplicate_site_id'
          });
          rowIdxs.forEach((idx) => {
            internalDuplicateIndices.add(idx);
            conflictRowIndices.add(idx);
          });
        }
      }
    }
  }

  return {
    hasConflicts: externalConflicts.length > 0 || internalDuplicates.length > 0,
    externalConflicts,
    externalRowIndices,
    internalDuplicates,
    internalDuplicateIndices,
    duplicateWbsRowIndices,
    conflictRowIndices
  };
}
