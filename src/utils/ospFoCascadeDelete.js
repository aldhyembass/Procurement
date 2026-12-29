import {
  clearStageSuppression,
  formatOspFoId,
  isStageRowSuppressed,
  loadDeleteSuppressions,
  normalizeAktualId,
  normalizeOspFoStageKey,
  normalizePelimpahanId,
  normalizePenetapanId,
  normalizeSuppressionId,
  normalizeUtAbdId,
  resetDeleteSuppressions,
  saveDeleteSuppressions
} from './ospFoIds.js';
import {
  deletePelimpahanDocFile,
  savePelimpahanList
} from './pelimpahanStore.js';
import { savePenetapanList } from './penetapanStore.js';
import { saveKesanggupanList } from './kesanggupanStore.js';
import {
  deletePesananPoFile,
  savePesananList
} from './pesananStore.js';
import {
  deleteAllUtDropFilesForPenetapan,
  deleteUtFilesForLops,
  saveUtAbdList
} from './utAbdStore.js';
import {
  deleteAktualBoqDocsForUt,
  deleteAllAktualBoqDocsForPenetapan,
  saveAktualList
} from './aktualStore.js';

export {
  clearStageSuppression,
  isStageRowSuppressed,
  loadDeleteSuppressions,
  resetDeleteSuppressions
};

export const OSP_FO_DELETE_PIN = '1608';
export const OSP_FO_STAGE_ORDER = Object.freeze([
  'pelimpahan',
  'penetapan',
  'kesanggupan',
  'pesanan',
  'ut-abd',
  'aktual'
]);

const STAGE_LABELS = {
  pelimpahan: 'Pelimpahan',
  penetapan: 'Penetapan',
  kesanggupan: 'Kesanggupan',
  pesanan: 'Pesanan',
  'ut-abd': 'UT & ABD',
  aktual: 'Aktual'
};

const CREATE_STATUS_LABELS = {
  penetapan: 'Create Penetapan',
  kesanggupan: 'Create Kesanggupan',
  pesanan: 'Create Pesanan',
  'ut-abd': 'Create UT & ABD',
  aktual: 'Create Aktual'
};

function getLinkedPelimpahanId(rec) {
  const raw =
    rec?.pelimpahanId ||
    rec?.penetapanSnapshot?.pelimpahanId ||
    rec?.pelimpahanSnapshot?.id ||
    '';
  return raw ? normalizePelimpahanId(raw) : '';
}

function buildScopeMessage(startLevel, deleteLevels, { isPartialUtBatch = false, batchIndex = 1 } = {}) {
  const deletedLabels = [];
  const keptLabels = [];
  const levelMap = [
    ['pelimpahan', 'Pelimpahan'],
    ['penetapan', 'Penetapan'],
    ['kesanggupan', 'Kesanggupan'],
    ['pesanan', 'Pesanan'],
    ['utAbd', 'UT & ABD'],
    ['aktual', 'Aktual']
  ];
  for (const [prop, label] of levelMap) {
    if (deleteLevels[prop]) deletedLabels.push(label);
    else keptLabels.push(label);
  }
  if (startLevel === 0) {
    return 'Pekerjaan ini akan dihapus dari Pelimpahan dan seluruh menu setelahnya.';
  }
  if (isPartialUtBatch && startLevel === 4) {
    return `Batch UT & ABD PARSIAL ${batchIndex} beserta batch lanjutannya dan data Aktual terkait akan dihapus. Batch sebelumnya dan tahap hulu (${keptLabels.join(', ')}) tetap tersimpan.`;
  }
  return `Pekerjaan ini akan dihapus dari ${deletedLabels.join(', ')}. Data pada tahap sebelumnya (${keptLabels.join(', ')}) tetap tersimpan.`;
}

export function resolveCascadeDeleteTargets(
  { sourceStage = '', pelimpahanId = '', penetapanId = '', utId = '', batchIndex = 0, aktualId = '' } = {},
  {
    pelimpahanList = [],
    penetapanList = [],
    kesanggupanList = [],
    pesananList = [],
    utAbdList = [],
    aktualList = []
  } = {}
) {
  const normalizedStage = normalizeOspFoStageKey(sourceStage);
  const startLevel = Math.max(0, OSP_FO_STAGE_ORDER.indexOf(normalizedStage));
  const deleteLevels = {
    pelimpahan: startLevel <= 0,
    penetapan: startLevel <= 1,
    kesanggupan: startLevel <= 2,
    pesanan: startLevel <= 3,
    utAbd: startLevel <= 4,
    aktual: startLevel <= 5
  };

  const plmList = Array.isArray(pelimpahanList) ? pelimpahanList : [];
  const penList = Array.isArray(penetapanList) ? penetapanList : [];
  const ksgList = Array.isArray(kesanggupanList) ? kesanggupanList : [];
  const psnList = Array.isArray(pesananList) ? pesananList : [];
  const utList = Array.isArray(utAbdList) ? utAbdList : [];
  const aktList = Array.isArray(aktualList) ? aktualList : [];

  const linkedPelimpahanIds = new Set();
  const linkedPenetapanIds = new Set();
  const targetUtIdNorm = utId ? normalizeUtAbdId(utId) : '';
  const targetAktIdNorm = aktualId ? normalizeAktualId(aktualId) : '';

  if (pelimpahanId) {
    linkedPelimpahanIds.add(normalizePelimpahanId(pelimpahanId));
  }
  if (penetapanId) {
    linkedPenetapanIds.add(normalizePenetapanId(penetapanId));
  }
  if (targetUtIdNorm) {
    const matchedUt = utList.find((u) => normalizeUtAbdId(u?.id) === targetUtIdNorm);
    if (matchedUt?.penetapanId) {
      linkedPenetapanIds.add(normalizePenetapanId(matchedUt.penetapanId));
    }
  }
  if (targetAktIdNorm) {
    const matchedAkt = aktList.find((a) => normalizeAktualId(a?.id) === targetAktIdNorm);
    if (matchedAkt?.penetapanId) {
      linkedPenetapanIds.add(normalizePenetapanId(matchedAkt.penetapanId));
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    const scanPenLink = (rec) => {
      if (!rec) return;
      const pid = normalizePenetapanId(rec.penetapanId || rec.id);
      const plmId = getLinkedPelimpahanId(rec);
      if ((pid && linkedPenetapanIds.has(pid)) || (plmId && linkedPelimpahanIds.has(plmId))) {
        if (pid && !linkedPenetapanIds.has(pid)) {
          linkedPenetapanIds.add(pid);
          changed = true;
        }
        if (plmId && !linkedPelimpahanIds.has(plmId)) {
          linkedPelimpahanIds.add(plmId);
          changed = true;
        }
      }
    };
    for (const pen of penList) scanPenLink(pen);
    for (const ksg of ksgList) scanPenLink(ksg);
    for (const psn of psnList) scanPenLink(psn);
    for (const ut of utList) scanPenLink(ut);
    for (const akt of aktList) scanPenLink(akt);
  }

  const targetUtIds = new Set();
  const targetAktualUtIds = new Set();
  const targetUtLopUidsByPen = new Map();
  let effectiveBatchIndex = Math.max(0, Math.floor(Number(batchIndex) || 0));
  let isPartialUtBatch = false;

  if (startLevel <= 3) {
    for (const ut of utList) {
      const pid = normalizePenetapanId(ut?.penetapanId);
      if (pid && linkedPenetapanIds.has(pid)) {
        targetUtIds.add(normalizeUtAbdId(ut.id));
        targetAktualUtIds.add(normalizeUtAbdId(ut.id));
      }
    }
    for (const akt of aktList) {
      const pid = normalizePenetapanId(akt?.penetapanId);
      if (pid && linkedPenetapanIds.has(pid)) {
        targetAktualUtIds.add(normalizeUtAbdId(akt.utId));
      }
    }
  } else if (startLevel === 4) {
    const matchedUt = targetUtIdNorm
      ? utList.find((u) => normalizeUtAbdId(u?.id) === targetUtIdNorm) || null
      : null;
    if (matchedUt && !effectiveBatchIndex) {
      effectiveBatchIndex = Math.max(1, Math.floor(Number(matchedUt.batchIndex) || 1));
    }
    if (!effectiveBatchIndex) effectiveBatchIndex = 1;
    isPartialUtBatch = effectiveBatchIndex > 1;

    if (targetUtIdNorm) {
      targetUtIds.add(targetUtIdNorm);
      targetAktualUtIds.add(targetUtIdNorm);
    }

    for (const ut of utList) {
      const pid = normalizePenetapanId(ut?.penetapanId);
      if (!pid || !linkedPenetapanIds.has(pid)) continue;
      const bIdx = Math.max(1, Math.floor(Number(ut.batchIndex) || 1));
      const uid = normalizeUtAbdId(ut.id);
      if (uid === targetUtIdNorm || bIdx >= effectiveBatchIndex) {
        targetUtIds.add(uid);
        targetAktualUtIds.add(uid);
        if (!targetUtLopUidsByPen.has(pid)) targetUtLopUidsByPen.set(pid, []);
        for (const l of Array.isArray(ut.lopItems) ? ut.lopItems : []) {
          if (l?.lopUid) targetUtLopUidsByPen.get(pid).push(String(l.lopUid));
        }
      }
    }
    for (const akt of aktList) {
      const akUt = normalizeUtAbdId(akt?.utId);
      if (targetUtIds.has(akUt)) {
        targetAktualUtIds.add(akUt);
      }
    }
  } else {
    const matchedAkt = targetAktIdNorm
      ? aktList.find((a) => normalizeAktualId(a?.id) === targetAktIdNorm) || null
      : null;
    const resolvedUt = targetUtIdNorm || (matchedAkt?.utId ? normalizeUtAbdId(matchedAkt.utId) : '');
    if (resolvedUt) {
      targetAktualUtIds.add(resolvedUt);
    }
  }

  const pelimpahanIds = deleteLevels.pelimpahan ? new Set(linkedPelimpahanIds) : new Set();
  const penetapanIds = deleteLevels.penetapan ? new Set(linkedPenetapanIds) : new Set();
  const kesanggupanIds = new Set();
  const pesananIds = new Set();
  const utAbdIds = deleteLevels.utAbd ? new Set(targetUtIds) : new Set();
  const aktualIds = new Set([...targetAktualUtIds].map((u) => formatOspFoId('aktual', u)));

  if (deleteLevels.kesanggupan) {
    for (const pid of linkedPenetapanIds) kesanggupanIds.add(formatOspFoId('kesanggupan', pid));
  }
  if (deleteLevels.pesanan) {
    for (const pid of linkedPenetapanIds) pesananIds.add(formatOspFoId('pesanan', pid));
  }

  const affectedEntries = [];
  let namaPekerjaan = '';
  let mitra = '';

  for (const plm of plmList) {
    const id = normalizePelimpahanId(plm?.id);
    if (!id || !linkedPelimpahanIds.has(id)) continue;
    if (!namaPekerjaan && plm.namaPekerjaan) namaPekerjaan = plm.namaPekerjaan;
    if (deleteLevels.pelimpahan) {
      affectedEntries.push({ stage: STAGE_LABELS.pelimpahan, id, status: plm.status || '-' });
    }
  }

  for (const pen of penList) {
    const id = normalizePenetapanId(pen?.id);
    if (!id || !linkedPenetapanIds.has(id)) continue;
    if (!namaPekerjaan && pen.namaPekerjaan) namaPekerjaan = pen.namaPekerjaan;
    if (!mitra && pen.mitra && pen.mitra !== '-') mitra = pen.mitra;
    if (deleteLevels.penetapan) {
      affectedEntries.push({ stage: STAGE_LABELS.penetapan, id, status: pen.status || '-' });
    }
  }

  for (const ksg of ksgList) {
    const pid = normalizePenetapanId(ksg?.penetapanId || ksg?.id);
    if (!pid || !linkedPenetapanIds.has(pid)) continue;
    if (!namaPekerjaan && ksg.penetapanSnapshot?.namaPekerjaan) namaPekerjaan = ksg.penetapanSnapshot.namaPekerjaan;
    if (!mitra && ksg.penetapanSnapshot?.mitra && ksg.penetapanSnapshot.mitra !== '-') mitra = ksg.penetapanSnapshot.mitra;
    if (deleteLevels.kesanggupan) {
      affectedEntries.push({
        stage: STAGE_LABELS.kesanggupan,
        id: formatOspFoId('kesanggupan', pid),
        status: ksg.status || '-'
      });
    }
  }

  for (const psn of psnList) {
    const pid = normalizePenetapanId(psn?.penetapanId || psn?.id);
    if (!pid || !linkedPenetapanIds.has(pid)) continue;
    if (!namaPekerjaan && psn.penetapanSnapshot?.namaPekerjaan) namaPekerjaan = psn.penetapanSnapshot.namaPekerjaan;
    if (!mitra && psn.penetapanSnapshot?.mitra && psn.penetapanSnapshot.mitra !== '-') mitra = psn.penetapanSnapshot.mitra;
    if (deleteLevels.pesanan) {
      affectedEntries.push({
        stage: STAGE_LABELS.pesanan,
        id: formatOspFoId('pesanan', pid),
        status: psn.status || '-'
      });
    }
  }

  for (const ut of utList) {
    const uid = normalizeUtAbdId(ut?.id);
    if (!uid || !targetUtIds.has(uid)) continue;
    if (!namaPekerjaan && ut.penetapanSnapshot?.namaPekerjaan) namaPekerjaan = ut.penetapanSnapshot.namaPekerjaan;
    if (!mitra && ut.penetapanSnapshot?.mitra && ut.penetapanSnapshot.mitra !== '-') mitra = ut.penetapanSnapshot.mitra;
    if (deleteLevels.utAbd) {
      affectedEntries.push({
        stage: STAGE_LABELS['ut-abd'],
        id: uid,
        status: ut.jenisTagihan ? `${ut.status || '-'} (${ut.jenisTagihan})` : (ut.status || '-')
      });
    }
  }

  for (const akt of aktList) {
    const akUt = normalizeUtAbdId(akt?.utId);
    if (!akUt || !targetAktualUtIds.has(akUt)) continue;
    if (!namaPekerjaan && akt.penetapanSnapshot?.namaPekerjaan) namaPekerjaan = akt.penetapanSnapshot.namaPekerjaan;
    if (!mitra && akt.penetapanSnapshot?.mitra && akt.penetapanSnapshot.mitra !== '-') mitra = akt.penetapanSnapshot.mitra;
    if (deleteLevels.aktual) {
      affectedEntries.push({
        stage: STAGE_LABELS.aktual,
        id: formatOspFoId('aktual', akUt),
        status: akt.jenisTagihan ? `${akt.status || '-'} (${akt.jenisTagihan})` : (akt.status || '-')
      });
    }
  }

  if (!affectedEntries.length) {
    const fallbackStatus = CREATE_STATUS_LABELS[normalizedStage] || '-';
    if (normalizedStage === 'pelimpahan') {
      for (const id of linkedPelimpahanIds) {
        affectedEntries.push({ stage: STAGE_LABELS.pelimpahan, id, status: '-' });
      }
    } else if (normalizedStage === 'penetapan') {
      const ids = linkedPenetapanIds.size ? [...linkedPenetapanIds] : [...linkedPelimpahanIds];
      for (const id of ids) {
        affectedEntries.push({ stage: STAGE_LABELS.penetapan, id, status: fallbackStatus });
      }
    } else if (normalizedStage === 'aktual') {
      for (const uid of targetAktualUtIds) {
        affectedEntries.push({
          stage: STAGE_LABELS.aktual,
          id: formatOspFoId('aktual', uid),
          status: fallbackStatus
        });
      }
    } else if (normalizedStage === 'ut-abd') {
      const ids = targetUtIds.size ? [...targetUtIds] : [...linkedPenetapanIds].map((p) => formatOspFoId('ujiTerima', p));
      for (const id of ids) {
        affectedEntries.push({
          stage: STAGE_LABELS['ut-abd'],
          id,
          status: fallbackStatus
        });
      }
    } else {
      const idType = normalizedStage === 'kesanggupan' ? 'kesanggupan' : 'pesanan';
      for (const pid of linkedPenetapanIds) {
        affectedEntries.push({
          stage: STAGE_LABELS[normalizedStage],
          id: formatOspFoId(idType, pid),
          status: fallbackStatus
        });
      }
    }
  }

  let suppressAtStage = null;
  if (startLevel >= 1) {
    if (normalizedStage === 'penetapan') {
      if (linkedPelimpahanIds.size) suppressAtStage = { stage: 'penetapan', ids: [...linkedPelimpahanIds] };
    } else if (normalizedStage === 'ut-abd') {
      const ids = [...linkedPenetapanIds].map((pid) => (effectiveBatchIndex > 1 ? `${pid}::B${effectiveBatchIndex}` : pid));
      if (ids.length) suppressAtStage = { stage: 'ut-abd', ids };
    } else if (normalizedStage === 'aktual') {
      if (targetAktualUtIds.size) suppressAtStage = { stage: 'aktual', ids: [...targetAktualUtIds] };
    } else if (linkedPenetapanIds.size) {
      suppressAtStage = { stage: normalizedStage, ids: [...linkedPenetapanIds] };
    }
  }

  return {
    sourceStage: normalizedStage,
    startLevel,
    deleteLevels,
    isPartialUtBatch,
    effectiveBatchIndex,
    pelimpahanIds,
    penetapanIds,
    kesanggupanIds,
    pesananIds,
    utAbdIds,
    aktualIds,
    targetUtIds,
    targetAktualUtIds,
    targetUtLopUidsByPen,
    linkedPelimpahanIds,
    linkedPenetapanIds,
    suppressAtStage,
    affectedEntries,
    scopeMessage: buildScopeMessage(startLevel, deleteLevels, {
      isPartialUtBatch,
      batchIndex: effectiveBatchIndex
    }),
    namaPekerjaan: namaPekerjaan || '-',
    mitra: mitra || '-'
  };
}

export async function executeCascadeDelete(
  targets,
  {
    pelimpahanList = [],
    penetapanList = [],
    kesanggupanList = [],
    pesananList = [],
    utAbdList = [],
    aktualList = []
  } = {}
) {
  const levels = targets?.deleteLevels || {
    pelimpahan: true,
    penetapan: true,
    kesanggupan: true,
    pesanan: true,
    utAbd: true,
    aktual: true
  };
  const linkedPlmIds =
    targets?.linkedPelimpahanIds instanceof Set
      ? targets.linkedPelimpahanIds
      : targets?.pelimpahanIds instanceof Set
        ? targets.pelimpahanIds
        : new Set();
  const linkedPenIds =
    targets?.linkedPenetapanIds instanceof Set
      ? targets.linkedPenetapanIds
      : targets?.penetapanIds instanceof Set
        ? targets.penetapanIds
        : new Set();
  const targetUtIds = targets?.targetUtIds instanceof Set ? targets.targetUtIds : new Set();
  const targetAktUtIds = targets?.targetAktualUtIds instanceof Set ? targets.targetAktualUtIds : new Set();
  const isPartialUtDelete = Boolean(targets?.isPartialUtBatch) && targets?.startLevel === 4;

  const matchesLinked = (item, isPelimpahan = false) => {
    if (isPelimpahan) {
      return linkedPlmIds.has(normalizePelimpahanId(item?.id));
    }
    const pid = normalizePenetapanId(item?.penetapanId || item?.id);
    const plmId = getLinkedPelimpahanId(item);
    return (pid && linkedPenIds.has(pid)) || (plmId && linkedPlmIds.has(plmId));
  };

  let nextPelimpahan = Array.isArray(pelimpahanList) ? [...pelimpahanList] : [];
  let nextPenetapan = Array.isArray(penetapanList) ? [...penetapanList] : [];
  let nextKesanggupan = Array.isArray(kesanggupanList) ? [...kesanggupanList] : [];
  let nextPesanan = Array.isArray(pesananList) ? [...pesananList] : [];
  let nextUtAbd = Array.isArray(utAbdList) ? [...utAbdList] : [];
  let nextAktual = Array.isArray(aktualList) ? [...aktualList] : [];

  let persisted = true;
  const cleanupTasks = [];

  if (levels.pelimpahan) {
    nextPelimpahan = nextPelimpahan.filter((item) => !matchesLinked(item, true));
    persisted = savePelimpahanList(nextPelimpahan).persisted && persisted;
    for (const plmId of linkedPlmIds) {
      cleanupTasks.push(deletePelimpahanDocFile(plmId, 'justifikasi'));
      cleanupTasks.push(deletePelimpahanDocFile(plmId, 'nde'));
    }
  }
  if (levels.penetapan) {
    nextPenetapan = nextPenetapan.filter((item) => !matchesLinked(item));
    persisted = savePenetapanList(nextPenetapan).persisted && persisted;
  }
  if (levels.kesanggupan) {
    nextKesanggupan = nextKesanggupan.filter((item) => !matchesLinked(item));
    persisted = saveKesanggupanList(nextKesanggupan).persisted && persisted;
  }
  if (levels.pesanan) {
    nextPesanan = nextPesanan.filter((item) => !matchesLinked(item));
    persisted = savePesananList(nextPesanan).persisted && persisted;
    for (const penId of linkedPenIds) {
      cleanupTasks.push(deletePesananPoFile(penId));
    }
  }
  if (levels.utAbd) {
    if (targets?.startLevel === 4 && targetUtIds.size) {
      nextUtAbd = nextUtAbd.filter((item) => !targetUtIds.has(normalizeUtAbdId(item?.id)));
      persisted = saveUtAbdList(nextUtAbd).persisted && persisted;
      if (isPartialUtDelete && targets.targetUtLopUidsByPen instanceof Map) {
        for (const [penId, uids] of targets.targetUtLopUidsByPen.entries()) {
          cleanupTasks.push(deleteUtFilesForLops(penId, uids));
        }
      } else {
        for (const penId of linkedPenIds) {
          cleanupTasks.push(deleteAllUtDropFilesForPenetapan(penId));
        }
      }
    } else {
      nextUtAbd = nextUtAbd.filter((item) => !matchesLinked(item));
      persisted = saveUtAbdList(nextUtAbd).persisted && persisted;
      for (const penId of linkedPenIds) {
        cleanupTasks.push(deleteAllUtDropFilesForPenetapan(penId));
      }
    }
  }
  if (levels.aktual) {
    if (targets?.startLevel >= 4 && targetAktUtIds.size) {
      nextAktual = nextAktual.filter((item) => !targetAktUtIds.has(normalizeUtAbdId(item?.utId)));
      persisted = saveAktualList(nextAktual).persisted && persisted;
      for (const utId of targetAktUtIds) {
        cleanupTasks.push(deleteAktualBoqDocsForUt(utId));
      }
    } else {
      nextAktual = nextAktual.filter((item) => !matchesLinked(item));
      persisted = saveAktualList(nextAktual).persisted && persisted;
      for (const penId of linkedPenIds) {
        cleanupTasks.push(deleteAllAktualBoqDocsForPenetapan(penId));
      }
    }
  }

  // Persist suppression at the deleted level so upstream Done rows do not recreate it on reload.
  const suppressions = loadDeleteSuppressions();
  let suppChanged = false;

  if (levels.penetapan && linkedPlmIds.size) {
    const before = suppressions.penetapan.length;
    suppressions.penetapan = suppressions.penetapan.filter((id) => !linkedPlmIds.has(id));
    if (suppressions.penetapan.length !== before) suppChanged = true;
  }
  if (levels.kesanggupan && linkedPenIds.size) {
    const before = suppressions.kesanggupan.length;
    suppressions.kesanggupan = suppressions.kesanggupan.filter((id) => !linkedPenIds.has(id));
    if (suppressions.kesanggupan.length !== before) suppChanged = true;
  }
  if (levels.pesanan && linkedPenIds.size) {
    const before = suppressions.pesanan.length;
    suppressions.pesanan = suppressions.pesanan.filter((id) => !linkedPenIds.has(id));
    if (suppressions.pesanan.length !== before) suppChanged = true;
  }
  if (levels.utAbd && linkedPenIds.size) {
    const before = suppressions['ut-abd'].length;
    if (isPartialUtDelete) {
      const targetBatch = Number(targets?.effectiveBatchIndex) || 2;
      suppressions['ut-abd'] = suppressions['ut-abd'].filter((raw) => {
        const m = String(raw).match(/^(.+)::B(\d+)$/i);
        if (!m) return true;
        return !(linkedPenIds.has(normalizePenetapanId(m[1])) && Number(m[2]) >= targetBatch);
      });
    } else {
      suppressions['ut-abd'] = suppressions['ut-abd'].filter((raw) => {
        const m = String(raw).match(/^(.+)::B\d+$/i);
        const penPart = m ? normalizePenetapanId(m[1]) : normalizePenetapanId(raw);
        return !linkedPenIds.has(penPart);
      });
    }
    if (suppressions['ut-abd'].length !== before) suppChanged = true;
  }
  if (levels.aktual) {
    const before = suppressions.aktual.length;
    const clearSet = new Set([...targetAktUtIds]);
    if (targets?.startLevel < 4) {
      for (const pid of linkedPenIds) {
        clearSet.add(formatOspFoId('ujiTerima', pid));
      }
    }
    if (clearSet.size) {
      suppressions.aktual = suppressions.aktual.filter((id) => !clearSet.has(id));
    }
    if (suppressions.aktual.length !== before) suppChanged = true;
  }

  if (targets?.suppressAtStage?.stage && Array.isArray(targets.suppressAtStage.ids)) {
    const st = normalizeOspFoStageKey(targets.suppressAtStage.stage);
    if (st !== 'pelimpahan') {
      for (const rawId of targets.suppressAtStage.ids) {
        const normId = normalizeSuppressionId(st, rawId);
        if (normId && !suppressions[st].includes(normId)) {
          suppressions[st].push(normId);
          suppChanged = true;
        }
      }
    }
  }

  if (suppChanged) {
    persisted = saveDeleteSuppressions(suppressions).persisted && persisted;
  }

  if (cleanupTasks.length) {
    await Promise.allSettled(cleanupTasks);
  }

  return {
    pelimpahanList: nextPelimpahan,
    penetapanList: nextPenetapan,
    kesanggupanList: nextKesanggupan,
    pesananList: nextPesanan,
    utAbdList: nextUtAbd,
    aktualList: nextAktual,
    persisted
  };
}
