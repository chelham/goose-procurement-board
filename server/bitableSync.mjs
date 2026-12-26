import {validDay} from './dates.mjs';
import {backup} from './database.mjs';
import { batch, loadDb, poTrackKey, updatePoTrack } from './store.mjs';
import { resolveLingxingArrivalInfo } from './syncService.mjs';

function nowCnParts() {
  const iso = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  return {
    ymd: iso.slice(0, 10),
    full: `${iso.slice(0, 10)} ${iso.slice(11, 16)}`,
  };
}

const STAGE_RANK = {
  ordered: 1,
  scheduling: 2,
  producing: 3,
  packing: 4,
  ready_ship: 5,
  shipped_cn: 6,
  arrived: 7,
  closed: 8,
};

export const STAGE_ZH_LABELS = {
  ordered: '已下单',
  scheduling: '排单中',
  producing: '生产中',
  packing: '质检/包装',
  ready_ship: '待发货',
  shipped_cn: '已发国内仓',
  arrived: '已到货',
  closed: '已结单',
};

export function normalizeDateYmd(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number' && Number.isFinite(v) && v > 1000000000) {
    const ms = v < 1e11 ? v * 1000 : v;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      // Shift +8h for China timezone so midnight CST timestamps stay on the right calendar day
      const cn = new Date(d.getTime() + 8 * 3600 * 1000);
      return cn.toISOString().slice(0, 10);
    }
  }
  const s = String(v).trim();
  if (!s) return '';
  if (/^\d{10,13}$/.test(s)) return Number(s)>1e9 ? normalizeDateYmd(Number(s)) : '';
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  return '';
}

export function mapBitableStage(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return '';
  if (/^(未排单|待排单|未生产)$/.test(s)) return 'ordered';
  if (/^待生产$/.test(s)) return 'scheduling';
  if (/^(未|待签收|待到货|待下单|尚未)/.test(s)) return '';
  if (/(订单完结|已完结|已结单|完结|结单|closed)/i.test(s)) return 'closed';
  if (/(已经签收|已签收|已到货|已入库|全部到货|部分到货|arrived)/i.test(s)) return 'arrived';
  if (/(已经发货|已发货|已发国内仓|发货中|在途|发国内仓|shipped)/i.test(s)) return 'shipped_cn';
  if (/(待发货|已备货|待提货|ready)/i.test(s)) return 'ready_ship';
  if (/(质检|包装|查验|packing)/i.test(s)) return 'packing';
  if (/(生产中|制作中|加工中|缝制|生产|producing)/i.test(s)) return 'producing';
  if (/(排单|待生产|scheduling)/i.test(s)) return 'scheduling';
  if (/(已下单|待下单|未排单|ordered)/i.test(s)) return 'ordered';
  return '';
}

function extractModelCode(sku = '') {
  const m = String(sku || '').toUpperCase().match(/(HM\d{4,6}|IG\d{4,6})/);
  return m ? m[1] : '';
}

function buildFeishuSummary(rec) {
  const parts = [];
  const shipQty = Number(rec.shipQty || 0);
  const actualShip = normalizeDateYmd(rec.actualShipDate);
  const planShip = normalizeDateYmd(rec.planShipDate);
  const remark = String(rec.remark || '').trim();

  if (shipQty > 0) parts.push(`实发${Math.round(shipQty)}件`);
  if (actualShip) parts.push(`${actualShip.slice(5)}已发`);
  else if (planShip) parts.push(`预计${planShip.slice(5)}发`);
  if (remark) parts.push(remark.slice(0, 60));

  return parts.length ? `[飞书] ${parts.join(' · ')}` : '';
}

function mergeFeishuNote(prevNote = '', feishuTag = '') {
  const cleanPrev = String(prevNote || '').trim();
  if (!feishuTag) return cleanPrev;
  // Strip any previous [飞书] segment so repeated syncs stay cleanly idempotent
  const manualOnly = cleanPrev
    .replace(/\s*\|\s*\[飞书\][^|]*$/g, '')
    .replace(/^\[飞书\][^|]*(\s*\|\s*)?/g, '')
    .trim();
  return manualOnly ? `${manualOnly} | ${feishuTag}` : feishuTag;
}

export const KNOWN_SUPPLIERS = [
  'YM（米）',
  'FK（康）',
  'SW（吾）',
  'XHS（鑫）',
  'YM（云美）',
  'YF（梵）',
  'YBH（伊）',
];

export function normalizeSupplier(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '-' || s === '--' || s === '***') return '';
  const compact = s.replace(/\s+/g, '').replace(/\(/g, '（').replace(/\)/g, '）');
  const hit = KNOWN_SUPPLIERS.find((k) => k.toUpperCase() === compact.toUpperCase());
  return hit || s.slice(0, 40);
}

export function applyBitableRecords(input={}) {
  if (input.dryRun) return applyRows(input);
  const preview = applyRows({...input,dryRun:true});
  if (!preview.updated) return {...preview,dryRun:false};
  if (preview.updated > 1) backup('import');
  return batch(()=>applyRows(input));
}

function applyRows({ records = [], actor = '飞书多维表格同步', dryRun = false } = {}) {
  const db = loadDb();
  const orders = Array.isArray(db.cache?.orders) ? db.cache.orders : [];
  const nowCn = nowCnParts();

  // Index cached orders for fast exact + fallback matching
  const byExactKey = new Map();
  const bySnModel = new Map();
  const bySn = new Map();
  for (const o of orders) {
    if (o.missingSince) continue;
    byExactKey.set(o.key.toUpperCase(), o);
    const snUp = String(o.sn || '').trim().toUpperCase();
    if (!snUp) continue;
    if (!bySn.has(snUp)) bySn.set(snUp, []);
    bySn.get(snUp).push(o);
    const model = extractModelCode(o.sku);
    if (model) {
      const smk = `${snUp}_${model}`;
      if (!bySnModel.has(smk)) bySnModel.set(smk, []);
      bySnModel.get(smk).push(o);
    }
  }

  let matched = 0;
  let updated = 0;
  let unchanged = 0;
  let keptLingxingEarlier = 0;
  let unmatched = 0;
  const unmatchedSamples = [];
  function rejectRow(sn,sku,reason) {
    unmatched++;
    if (unmatchedSamples.length<20) unmatchedSamples.push({sn,sku,reason});
  }
  const updatedItems = [];

  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const sn = String(raw.sn || raw.po || raw['PO号'] || raw['采购单号'] || '').trim();
    const sku = String(raw.sku || raw.spu || raw['SPU'] || raw['SKU'] || '').trim();
    if (!sn) continue;

    const snUp = sn.toUpperCase();
    const skuUp = sku.toUpperCase();
    let targets = [];
    if (skuUp && byExactKey.has(poTrackKey(snUp, skuUp))) {
      targets = [byExactKey.get(poTrackKey(snUp, skuUp))];
    } else if (skuUp) {
      const model = extractModelCode(skuUp);
      if (model && skuUp===model && bySnModel.has(`${snUp}_${model}`)) {
        targets = bySnModel.get(`${snUp}_${model}`);
      }
    } else if (bySn.has(snUp)) {
      targets = bySn.get(snUp);
    }

    if (targets.length!==1) {
      rejectRow(sn,sku,targets.length?'匹配多条，请填写完整 SKU':'未匹配到明细');
      continue;
    }

    const mappedStage = mapBitableStage(raw.stageText || raw.stage || raw['生产进度'] || '');
    if (!mappedStage && (raw.stageText || raw.stage || raw['生产进度'])) {
      rejectRow(sn,sku,'请确认生产进度'); continue;
    }
    const supplier = normalizeSupplier(raw.supplier || raw['供应商'] || raw['工厂'] || raw['厂家'] || raw['供应商简称'] || raw['供应商名称'] || '');
    const eta = normalizeDateYmd(raw.eta || raw.planArriveDate || raw['计划到货日期'] || raw['预计到货日期'] || '');
    const explicitFeishuArrDate = normalizeDateYmd(raw.arrivedAt || raw.signDate || raw['签收时间'] || raw['到货日期'] || '');
    if (((raw.eta || raw.planArriveDate || raw['计划到货日期'] || raw['预计到货日期']) && !validDay(eta))
        || (explicitFeishuArrDate && (!validDay(explicitFeishuArrDate) || explicitFeishuArrDate>nowCn.ymd))) {
      rejectRow(sn,sku,'日期无效'); continue;
    }
    const feishuSummary = buildFeishuSummary({
      planShipDate: raw.planShipDate || raw['预计发货时间'] || '',
      actualShipDate: raw.actualShipDate || raw['实际发货日期'] || '',
      shipQty: raw.shipQty || raw['发货数量'] || 0,
      remark: raw.remark || raw['备注'] || raw['物流单号'] || '',
    });

    for (const o of targets) {
      matched++;
      const tr = db.poTrack[o.key] || {};
      const wait = Number(o.wait || 0);
      const arrived = Number(o.arrived || 0);
      const isLingxingFullArrived = wait === 0 && arrived >= 5;
      const curStage = tr.stage || (isLingxingFullArrived ? 'closed' : (arrived > 0 ? 'arrived' : 'ordered'));

      const batches = Array.isArray(db.arrivalHistory?.[o.key]) ? db.arrivalHistory[o.key] : [];
      const receiveTimes = Array.isArray(db.cache?.poReceiveBySn?.[o.sn]) ? db.cache.poReceiveBySn[o.sn] : [];
      const lxInfo = resolveLingxingArrivalInfo(o, batches, receiveTimes);
      const lxAlreadyArrived = arrived > 0 && Boolean(lxInfo.arrivedAt);
      const isFeishuArrived = mappedStage === 'arrived' || mappedStage === 'closed';

      // Rule: If Lingxing ALREADY marked this PO arrived earlier than Feishu's arrived/update time,
      // ALWAYS keep Lingxing's arrival time & status authoritative (never overwrite with later Feishu arrival),
      // while STILL syncing the supplier label from Feishu!
      const feishuArrDate = explicitFeishuArrDate;
      const feishuCmpTime = feishuArrDate
        ? (feishuArrDate === nowCn.ymd ? nowCn.full : `${feishuArrDate} 23:59`)
        : nowCn.full;
      const lxCmpTime = lxInfo.arrivedTimeFull || (lxInfo.arrivedAt ? `${lxInfo.arrivedAt} 00:00` : '');
      const feishuArrivedLaterThanLx = lxAlreadyArrived && (
        (feishuArrDate && feishuArrDate > lxInfo.arrivedAt)
        || (feishuCmpTime > lxCmpTime)
      );

      if (lxAlreadyArrived && (isLingxingFullArrived || isFeishuArrived || curStage === 'arrived' || curStage === 'closed') && feishuArrivedLaterThanLx) {
        const earlyPatch = {};
        const earlyDiffs = [];
        if (!tr.arrivedAtManual && tr.arrivedAt && tr.arrivedAt > lxInfo.arrivedAt) {
          earlyPatch.arrivedAt = lxInfo.arrivedAt;
          earlyPatch.arrivedTimeFull = lxInfo.arrivedTimeFull;
          earlyPatch.arrivedAtSource = lxInfo.arrivedAtSource;
          earlyPatch.arrivedAtManual = false;
          earlyDiffs.push(`入库时间以领星为准:${tr.arrivedAt}->${lxInfo.arrivedAt}`);
        }
        if (supplier && supplier !== (tr.supplier || '')) {
          earlyPatch.supplier = supplier;
          earlyDiffs.push(`供应商:${tr.supplier || '未设'}->${supplier}`);
        }
        if (earlyDiffs.length > 0) {
          if (!dryRun) {
            updatePoTrack({
              sn: o.sn,
              sku: o.sku,
              ...earlyPatch,
              actor: earlyPatch.arrivedAt ? '领星入库时间校准' : actor,
            });
          }
          updated++;
          if (updatedItems.length < 40) {
            updatedItems.push({ sn: o.sn, sku: o.sku, diff: earlyDiffs.join('；') });
          }
        } else {
          keptLingxingEarlier++;
          unchanged++;
        }
        continue;
      }

      const patch = {};
      const diffs = [];

      if (supplier && supplier !== (tr.supplier || '')) {
        patch.supplier = supplier;
        diffs.push(`供应商:${tr.supplier || '未设'}->${supplier}`);
      }

      // Stage protection: never downgrade Lingxing fully-arrived or Lingxing-arrived orders backwards!
      if (mappedStage && mappedStage !== curStage) {
        const allowStageChange = (() => {
          if (isLingxingFullArrived || curStage==='closed' || mappedStage==='closed' && wait>0) return false;
          if (STAGE_RANK[mappedStage]<STAGE_RANK[curStage]) return false;
          if (arrived > 0 && curStage === 'arrived' && (STAGE_RANK[mappedStage] || 0) < STAGE_RANK.arrived) {
            return false;
          }
          return true;
        })();
        if (allowStageChange) {
          patch.stage = mappedStage;
          diffs.push(`状态:${STAGE_ZH_LABELS[curStage] || curStage}->${STAGE_ZH_LABELS[mappedStage] || mappedStage}`);
        }
      }

      // If Feishu marks arrived/closed BEFORE Lingxing has arrived (or earlier than Lingxing), store non-manual arrivedAt
      if (isFeishuArrived && !lxAlreadyArrived && !tr.arrivedAtManual && feishuArrDate) {
        const earlierThanExisting = !tr.arrivedAt || feishuArrDate < tr.arrivedAt;
        const earlierThanLx = !lxInfo.arrivedAt || feishuArrDate < lxInfo.arrivedAt;
        if (earlierThanExisting && earlierThanLx) {
          patch.arrivedAt = feishuArrDate;
          patch.arrivedTimeFull = feishuArrDate;
          patch.arrivedAtSource = '飞书签收';
          patch.arrivedAtManual = false;
          diffs.push(`签收日:${feishuArrDate}`);
        }
      }

      const hasEtaCol = ('hasEtaCol' in raw)
        ? Boolean(raw.hasEtaCol)
        : Boolean('eta' in raw || 'planArriveDate' in raw || '计划到货日期' in raw);
      const curEta = (tr.eta !== undefined && tr.eta !== null) ? tr.eta : (o.erpEta || '');
      if (eta) {
        if (eta !== curEta) {
          patch.eta = eta;
          diffs.push(`ETA:${curEta || '未设'}->${eta}`);
        }
      } else if (hasEtaCol && curEta) {
        // Feishu explicitly has blank 计划到货日期 -> clear stale manual or ERP ETA so board matches Feishu!
        patch.eta = '';
        diffs.push(`ETA:${curEta}->清空`);
      }

      if (feishuSummary) {
        const mergedNote = mergeFeishuNote(tr.note || '', feishuSummary);
        if (mergedNote !== (tr.note || '')) {
          patch.note = mergedNote;
          diffs.push('发货信息同步');
        }
      } else if (hasEtaCol && tr.note && /\[飞书\]/.test(tr.note)) {
        const cleanedNote = mergeFeishuNote(tr.note, '').replace(/\s*\|\s*\[飞书\][^|]*$/g, '').replace(/^\[飞书\][^|]*(\s*\|\s*)?/g, '').trim();
        if (cleanedNote !== tr.note) {
          patch.note = cleanedNote;
          diffs.push('清空旧飞书发货信息');
        }
      }

      if (diffs.length === 0) {
        unchanged++;
        continue;
      }

      if (!dryRun) {
        updatePoTrack({
          sn: o.sn,
          sku: o.sku,
          stage: patch.stage,
          eta: patch.eta,
          arrivedAt: patch.arrivedAt,
          arrivedTimeFull: patch.arrivedTimeFull,
          arrivedAtSource: patch.arrivedAtSource,
          arrivedAtManual: patch.arrivedAtManual,
          supplier: patch.supplier,
          note: patch.note,
          actor,
        });
      }
      updated++;
      if (updatedItems.length < 40) {
        updatedItems.push({ sn: o.sn, sku: o.sku, diff: diffs.join('；') });
      }
    }
  }

  return {
    ok: true,
    dryRun,
    totalReceived: records.length,
    matched,
    updated,
    unchanged,
    keptLingxingEarlier,
    unmatched,
    unmatchedSamples,
    updatedItems,
    syncedAt: new Date().toISOString(),
  };
}
