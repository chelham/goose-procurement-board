import crypto from 'node:crypto';
import { loadDb, saveDb } from './store.mjs';
import { GOOSE_CATALOG_SEED, GOOSE_CHANNELS, GOOSE_SHOPS, SEASON_DEADLINES } from './gooseCatalogSeed.mjs';
import { todayCnYmd, detectSeason } from './syncService.mjs';

const GOOSE_SKU_RE = /^(HM|IG)\d/i;

export const WAREHOUSE_SEASONS = [
  { id: 'valentine', name: '情人节' },
  { id: 'st_patrick', name: '圣帕特里克节' },
  { id: 'easter', name: '复活节' },
  { id: 'spring', name: '春季' },
  { id: 'patriotic', name: '独立日/爱国' },
  { id: 'summer', name: '夏季' },
  { id: 'school', name: '开学季' },
  { id: 'fall', name: '秋季' },
  { id: 'halloween', name: '万圣节' },
  { id: 'thanksgiving', name: '感恩节' },
  { id: 'christmas', name: '圣诞节' },
  { id: 'winter', name: '冬季' },
  { id: 'new_year', name: '新年' },
  { id: 'evergreen', name: '四季/常规' },
  { id: 'clearance', name: '清仓' },
];

export function isGooseSku(sku = '') {
  return GOOSE_SKU_RE.test(String(sku || '').trim());
}

function extractModelCode(sku = '') {
  const m = String(sku || '').toUpperCase().match(/(HM\d{4,6}|IG\d{4,6})/);
  return m ? m[1] : String(sku || '').toUpperCase().slice(0, 12);
}

function resolveUnifiedSeason(rawSeason = '', name = '') {
  const rs = String(rawSeason || '').trim();
  if (/清仓/.test(rs)) return { id: 'clearance', name: '清仓' };
  if (/圣帕|st\.?p/i.test(rs)) return { id: 'st_patrick', name: '圣帕特里克节' };
  if (/情人/.test(rs)) return { id: 'valentine', name: '情人节' };
  if (/复活/.test(rs)) return { id: 'easter', name: '复活节' };
  if (/狂欢|雨季|春/.test(rs)) return { id: 'spring', name: '春季' };
  if (/独立|爱国/.test(rs)) return { id: 'patriotic', name: '独立日/爱国' };
  if (/夏/.test(rs)) return { id: 'summer', name: '夏季' };
  if (/开学|返校/.test(rs)) return { id: 'school', name: '开学季' };
  if (/秋/.test(rs)) return { id: 'fall', name: '秋季' };
  if (/万圣/.test(rs)) return { id: 'halloween', name: '万圣节' };
  if (/感恩/.test(rs)) return { id: 'thanksgiving', name: '感恩节' };
  if (/圣诞/.test(rs)) return { id: 'christmas', name: '圣诞节' };
  if (/冬/.test(rs)) return { id: 'winter', name: '冬季' };
  if (/新年|元旦/.test(rs)) return { id: 'new_year', name: '新年' };
  if (/四季|浴袍|常规/.test(rs)) return { id: 'evergreen', name: '四季/常规' };
  return detectSeason(`${rs} ${name}`);
}

function makeId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeSeasonForDeadline(seasonText = '') {
  const s = String(seasonText || '').trim().toLowerCase();
  if (!s || /四季|常规|浴袍|清仓/.test(s)) return null;
  const rules = [
    [/情人/, '情人节'],
    [/狂欢/, 'Mardi Gras (狂欢节)'],
    [/圣帕|st\.?p/, '圣帕特里克节'],
    [/复活/, '复活节'],
    [/雨季/, '雨季 (Rainy)'],
    [/春/, '春季 (Spring)'],
    [/独立|爱国/, '独立日'],
    [/夏/, '夏季 (Summer)'],
    [/开学|返校/, '返校季 (Back to School)'],
    [/秋/, '秋季 (Autumn)'],
    [/万圣/, '万圣节'],
    [/感恩/, '感恩节'],
    [/圣诞/, '圣诞节'],
    [/冬/, '冬季 (Winter)'],
  ];
  for (const [re, label] of rules) {
    if (re.test(s)) {
      const hit = SEASON_DEADLINES.find((d) => d.season === label || d.season.includes(label));
      if (hit) return hit;
    }
  }
  return null;
}

export function getSeasonDeadlineInfo(seasonText = '', baseYmd = todayCnYmd()) {
  const hit = normalizeSeasonForDeadline(seasonText);
  if (!hit) return null;
  const year = Number(baseYmd.slice(0, 4)) || new Date().getUTCFullYear();
  const baseMs = new Date(`${baseYmd}T00:00:00Z`).getTime();
  // Choose nearest upcoming or recently-passed deadline within [-45d, +320d]
  let best = null;
  for (const y of [year - 1, year, year + 1]) {
    const ymd = `${y}-${hit.mmdd}`;
    const diff = Math.round((new Date(`${ymd}T00:00:00Z`).getTime() - baseMs) / 86400000);
    if (diff >= -45 && diff <= 320) {
      if (!best || Math.abs(diff) < Math.abs(best.daysLeft)) {
        best = { season: hit.season, deadline: ymd, daysLeft: diff };
      }
    }
  }
  if (!best) return null;
  let urgency = 'normal';
  let hint = '';
  if (best.daysLeft < 0) {
    urgency = 'expired';
    hint = `已过美森美西截单日 ${Math.abs(best.daysLeft)} 天，建议转 FBM 消化或发空派`;
  } else if (best.daysLeft <= 14) {
    urgency = 'urgent';
    hint = `距美森美西截单仅剩 ${best.daysLeft} 天！临近过季建议单独走美森美西/空派或留 FBM`;
  } else if (best.daysLeft <= 35) {
    urgency = 'soon';
    hint = `距美森美西截单 ${best.daysLeft} 天，注意安排船期`;
  }
  return { ...best, urgency, hint };
}

/**
 * Build merged goose-only catalog (seed + Lingxing cache + PO order thumbnails + user overrides). ZERO prices!
 */
export function getMergedCatalog() {
  const db = loadDb();
  const out = {};

  for (const [sku, item] of Object.entries(GOOSE_CATALOG_SEED)) {
    out[sku] = { ...item };
  }

  // Merge thumbnails & names from both products_list cache AND cached PO orders (guarantees 100% thumbnail sync!)
  const nameBySku = db.cache?.nameBySku || {};
  const picBySku = { ...(db.cache?.picBySku || {}) };
  const picByModel = { ...(db.cache?.picByModel || {}) };
  const ownerByModel = db.cache?.ownerByModel || {};

  for (const o of db.cache?.orders || []) {
    const oSku = String(o.sku || '').trim().toUpperCase();
    const oCode = extractModelCode(oSku);
    const oPic = String(o.picUrl || o.pic || '').trim();
    if (oPic) {
      if (oSku && !picBySku[oSku]) picBySku[oSku] = oPic;
      if (oCode && !picByModel[oCode]) picByModel[oCode] = oPic;
    }
  }

  const discoveredSkus = new Set([
    ...Object.keys(nameBySku),
    ...Object.keys(db.warehouse?.stockBySku || {}),
    ...(db.cache?.orders || []).map((o) => String(o.sku || '').toUpperCase()),
  ]);

  for (const rawSku of discoveredSkus) {
    const sku = String(rawSku || '').trim().toUpperCase();
    if (!isGooseSku(sku)) continue;
    const code = extractModelCode(sku);
    if (!out[sku]) {
      out[sku] = {
        sku,
        gigaMsku: '',
        ingozenMsku: '',
        name: nameBySku[sku] || db.cache?.nameByModel?.[code] || '',
        season: '',
        weightG: 150,
        multiShop: false,
        dualSku: false,
      };
    } else if (!out[sku].name && nameBySku[sku]) {
      out[sku].name = nameBySku[sku];
    }
  }

  // Apply user overrides
  for (const [rawSku, ov] of Object.entries(db.catalogOverrides || {})) {
    const sku = String(rawSku || '').trim().toUpperCase();
    if (!isGooseSku(sku)) continue;
    out[sku] = Object.assign(
      out[sku] || { sku, gigaMsku: '', ingozenMsku: '', name: '', season: '', weightG: 150, multiShop: false, dualSku: false },
      ov
    );
  }

  // Attach image, model code, principal, and unified festival/season classification
  for (const sku of Object.keys(out)) {
    const code = extractModelCode(sku);
    out[sku].code = code;
    out[sku].pic = picBySku[sku] || picByModel[code] || '';
    out[sku].principal = ownerByModel[code] || '';
    const unifiedSeason = resolveUnifiedSeason(out[sku].season, out[sku].name);
    out[sku].seasonId = unifiedSeason.id;
    out[sku].seasonName = unifiedSeason.name;
    out[sku].rawSeason = out[sku].season || unifiedSeason.name;
    if (!out[sku].weightG || Number(out[sku].weightG) <= 0) out[sku].weightG = 150;
  }

  return out;
}

/**
 * Resolve MSKU (or SKU) from Lingxing FBA/FBM payload back to our canonical Goose local SKU.
 */
export function resolveGooseSkuFromMsku(msku = '', fallbackSku = '') {
  const catalog = getMergedCatalog();
  const upSku = String(fallbackSku || '').trim().toUpperCase();
  if (upSku && isGooseSku(upSku)) {
    if (catalog[upSku]) return { sku: upSku, shop: '', matchedBy: 'sku' };
    return { sku: upSku, shop: '', matchedBy: 'sku_prefix' };
  }
  const upMsku = String(msku || '').trim().toUpperCase();
  if (!upMsku) return null;

  for (const item of Object.values(catalog)) {
    if (item.gigaMsku && item.gigaMsku.toUpperCase() === upMsku) {
      return { sku: item.sku, shop: 'giga', matchedBy: 'gigaMsku' };
    }
    if (item.ingozenMsku && item.ingozenMsku.toUpperCase() === upMsku) {
      return { sku: item.sku, shop: 'ingozen', matchedBy: 'ingozenMsku' };
    }
    // Handle -1 / -2 / -IG suffixes common in double-SKU listings
    const stripped = upMsku.replace(/^(GKY-|CCT_)/, '').replace(/-(1|2|IG|NEW)$/i, '');
    if (item.sku === stripped) {
      const shop = upMsku.endsWith('-IG') ? 'ingozen' : 'giga';
      return { sku: item.sku, shop, matchedBy: 'msku_stripped' };
    }
  }

  // Fallback: extract HM/IG model pattern if MSKU itself embeds a goose SKU
  const m = upMsku.match(/((?:HM|IG)\d{4,6}_[A-Z0-9]+)/i);
  if (m) {
    const candidate = m[1].toUpperCase().replace(/^HM200/, 'HM100');
    const shop = upMsku.endsWith('-IG') ? 'ingozen' : 'giga';
    return { sku: candidate, shop, matchedBy: 'msku_regex' };
  }
  return null;
}

function ensureStockEntry(db, sku) {
  const up = String(sku || '').trim().toUpperCase();
  if (!db.warehouse.stockBySku[up]) {
    db.warehouse.stockBySku[up] = {
      physicalQty: 0,
      fbmReserveQty: 0,
      erpStockQty: null,
      erpSyncedAt: '',
      lastCountedAt: '',
      lastCountedBy: '',
      note: '',
    };
  }
  return db.warehouse.stockBySku[up];
}

function pushLedger(db, entry) {
  db.warehouse.ledger.unshift({
    id: makeId('lg'),
    time: nowIso(),
    date: todayCnYmd(),
    ...entry,
  });
  if (db.warehouse.ledger.length > 2000) {
    db.warehouse.ledger.length = 2000;
  }
}

/**
 * Compute active FBA planned reservation per SKU across all active (draft / locked) plans.
 * Also returns breakdown by shop so UI can flag multi-shop over-allocation!
 */
// Plans cover the same units as ERP reservations for the same SKU/shop.
function openPlanQty(db,plan,row) {
  const used = Object.values(db.warehouse.shipmentEvents).filter(e=>e.deducted && e.planBatchId===plan.id)
    .flatMap(e=>e.items).filter(i=>i.sku===row.sku && i.shop===row.shop)
    .reduce((n,i)=>n+i.qty,0);
  return Math.max(0,sumRowChannelQty(row)-used);
}

export function computeActiveFbaPlannedBySku(db) {
  const bySku = {};
  for (const plan of db.fbaPlans || []) {
    if (plan.status === 'shipped' || plan.status === 'cancelled') continue;
    for (const row of plan.items || []) {
      const sku = String(row.sku || '').trim().toUpperCase();
      if (!sku) continue;
      const qty = openPlanQty(db,plan,row);
      if (qty <= 0) continue;
      if (!bySku[sku]) bySku[sku] = { total: 0, byShop: {}, planIds: [] };
      bySku[sku].total += qty;
      const shop = row.shop || 'giga';
      bySku[sku].byShop[shop] = (bySku[sku].byShop[shop] || 0) + qty;
      if (!bySku[sku].planIds.includes(plan.id)) bySku[sku].planIds.push(plan.id);
    }
  }
  for (const ev of Object.values(db.warehouse.shipmentEvents)) {
    if (ev.deducted || !['reserved','pending_review'].includes(ev.reconcileStatus)) continue;
    for (const {sku,shop,qty} of ev.items) {
      const entry = bySku[sku] ||= {total:0,byShop:{},planIds:[]};
      const groups = entry.erpByShop ||= {};
      groups[shop] = (groups[shop]||0)+qty;
      const extra = Math.max(0,groups[shop]-(entry.byShop[shop]||0));
      entry.byShop[shop] = (entry.byShop[shop]||0)+extra;
      entry.total += extra;
      entry.erpQty = (entry.erpQty||0)+qty;
    }
  }
  return bySku;
}

export function sumRowChannelQty(row = {}) {
  const ch = row.channels || {};
  let s = 0;
  for (const c of GOOSE_CHANNELS) {
    s += Math.max(0, Number(ch[c.id] || 0));
  }
  return s;
}

/**
 * Smart Carton Packing Calculator (ported directly from 发货计划.xlsm 「分仓」 sheet!):
 * - Box target weight: 11-21kg, estimated boxes = max(1, ROUND(totalKg / targetDivisorKg))
 * - Per-box units = floor(plannedQty / boxes)
 * - Actual shipped units = perBox * boxes
 * - Remainder = plannedQty - actualShipped (returns automatically to domestic residual / FBM pool!)
 */
export function calculateChannelPacking(items = [], catalog = {}, { targetBoxKg = 23 } = {}) {
  const valid = items
    .map((it) => {
      const sku = String(it.sku || '').trim().toUpperCase();
      const qty = Math.max(0, Math.round(Number(it.qty || 0)));
      const weightG = Math.max(10, Number(it.weightG || catalog[sku]?.weightG || 150));
      return { sku, msku: it.msku || '', qty, weightG, weightKg: Number(((qty * weightG) / 1000).toFixed(2)) };
    })
    .filter((x) => x.sku && x.qty > 0);

  const totalQty = valid.reduce((s, x) => s + x.qty, 0);
  const totalKg = Number(valid.reduce((s, x) => s + x.weightKg, 0).toFixed(2));
  const estBoxes = totalKg > 0 ? Math.max(1, Math.round(totalKg / Number(targetBoxKg || 23))) : 0;

  let actualTotalQty = 0;
  let totalRemainder = 0;
  let actualTotalKg = 0;

  const lines = valid.map((x) => {
    const perBox = estBoxes > 0 ? Math.floor(x.qty / estBoxes) : 0;
    const actualQty = perBox * estBoxes;
    const remainder = x.qty - actualQty;
    const boxWeightKg = Number(((perBox * x.weightG) / 1000).toFixed(2));
    actualTotalQty += actualQty;
    totalRemainder += remainder;
    actualTotalKg += (actualQty * x.weightG) / 1000;
    return {
      ...x,
      perBox,
      actualQty,
      remainder,
      boxWeightKg,
    };
  });

  const avgBoxKg = estBoxes > 0 ? Number((actualTotalKg / estBoxes).toFixed(2)) : 0;
  const weightWarning = estBoxes > 0 && (avgBoxKg < 11 || avgBoxKg > 21.5)
    ? (avgBoxKg > 21.5 ? `单箱均值 ${avgBoxKg}kg > 21.5kg（偏重，建议加箱）` : `单箱均值 ${avgBoxKg}kg < 11kg（偏轻，可合箱）`)
    : '';

  return {
    totalQty,
    totalKg,
    estBoxes,
    avgBoxKg,
    actualTotalQty,
    totalRemainder,
    weightWarning,
    lines,
  };
}

/**
 * Called automatically by ProcurementSyncService when Lingxing detects new PO receiving delta!
 */
export function recordPoArrivalToWarehouse({ sn, sku, delta, wh, actor = '领星入库自动同步' }) {
  const upSku = String(sku || '').trim().toUpperCase();
  const inc = Math.round(Number(delta || 0));
  if (!isGooseSku(upSku) || inc <= 0) return null;

  const db = loadDb();
  const st = ensureStockEntry(db, upSku);
  const beforeQty = Number(st.physicalQty || 0);
  const afterQty = beforeQty + inc;
  st.physicalQty = afterQty;

  pushLedger(db, {
    sku: upSku,
    type: 'po_arrival',
    delta: inc,
    beforeQty,
    afterQty,
    remainingAfter: Math.max(0, afterQty - Number(st.fbmReserveQty || 0)),
    refId: String(sn || ''),
    shop: '',
    actor,
    note: `采购单 ${sn} 到货入库 +${inc} 件${wh ? ` (${wh})` : ''}`,
  });
  saveDb();
  return { sku: upSku, beforeQty, afterQty, delta: inc };
}

/**
 * Record a daily / per-shipment local residual inventory snapshot!
 */
export function recordDailyResidualSnapshot({ trigger, shipmentIds = [], touchedSkus = [], shippedBySku = {}, actor = '系统' }) {
  const db = loadDb();
  const catalog = getMergedCatalog();
  const today = todayCnYmd();
  const skuSet = new Set(
    (touchedSkus && touchedSkus.length)
      ? touchedSkus.map((s) => String(s || '').toUpperCase())
      : Object.keys(db.warehouse.stockBySku || {}).filter((s) => {
          const e = db.warehouse.stockBySku[s];
          return Number(e.physicalQty || 0) > 0 || Number(e.fbmReserveQty || 0) > 0 || Number(shippedBySku[s] || 0) > 0;
        })
  );

  const items = [];
  for (const sku of [...skuSet].sort()) {
    if (!isGooseSku(sku)) continue;
    const st = db.warehouse.stockBySku[sku] || {};
    const fbaShippedQty = Number(shippedBySku[sku] || 0);
    const remainingQty = Number(st.physicalQty || 0);
    const beforeQty = remainingQty + fbaShippedQty;
    const fbmReserveQty = Number(st.fbmReserveQty || 0);
    const erpQty = st.erpStockQty != null ? Number(st.erpStockQty) : null;
    items.push({
      sku,
      code: extractModelCode(sku),
      name: catalog[sku]?.name || '',
      season: catalog[sku]?.season || '',
      beforeQty,
      fbaShippedQty,
      remainingQty,
      fbmReserveQty,
      freeQty: Math.max(0, remainingQty - fbmReserveQty),
      erpQty,
      diffFromErp: erpQty != null ? remainingQty - erpQty : null,
    });
  }

  const snap = {
    id: makeId('snap'),
    date: today,
    time: nowIso(),
    trigger: String(trigger || '当日货件同步自动记录'),
    actor: String(actor || '系统'),
    shipmentIds: [...new Set(shipmentIds.filter(Boolean))],
    skuCount: items.length,
    totalShipped: items.reduce((s, x) => s + x.fbaShippedQty, 0),
    totalRemaining: items.reduce((s, x) => s + x.remainingQty, 0),
    items,
  };

  db.warehouse.dailySnapshots.unshift(snap);
  if (db.warehouse.dailySnapshots.length > 180) {
    db.warehouse.dailySnapshots.length = 180;
  }
  saveDb();
  return snap;
}

/**
 * Warehouse role: Physical stocktake / calibration or manual adjustment.
 */
export function adjustWarehouseStock({ sku, mode = 'set', qty, note = '', actor = '仓管' }) {
  const upSku = String(sku || '').trim().toUpperCase();
  if (!isGooseSku(upSku)) {
    throw new Error(`仅支持鹅服 SKU（HM/IG 开头），收到：${sku}`);
  }
  const num = Math.round(Number(qty));
  if (!Number.isFinite(num)) throw new Error('数量无效');

  const db = loadDb();
  const st = ensureStockEntry(db, upSku);
  const beforeQty = Number(st.physicalQty || 0);
  let afterQty = beforeQty;
  let type = 'stocktake';
  let delta = 0;

  if (mode === 'set') {
    if (num < 0) throw new Error('盘点库存不能为负数');
    afterQty = num;
    delta = afterQty - beforeQty;
    type = 'stocktake';
    st.lastCountedAt = nowIso();
    st.lastCountedBy = actor;
  } else if (mode === 'in') {
    if (num <= 0) throw new Error('手工入库数量必须大于 0');
    afterQty = beforeQty + num;
    delta = num;
    type = 'manual_in';
  } else if (mode === 'out') {
    if (num <= 0) throw new Error('手工出库数量必须大于 0');
    afterQty = Math.max(0, beforeQty - num);
    delta = afterQty - beforeQty;
    type = 'manual_out';
  } else {
    throw new Error(`未知调整模式: ${mode}`);
  }

  st.physicalQty = afterQty;
  if (note) st.note = String(note).slice(0, 160);

  pushLedger(db, {
    sku: upSku,
    type,
    delta,
    beforeQty,
    afterQty,
    remainingAfter: Math.max(0, afterQty - Number(st.fbmReserveQty || 0)),
    refId: '',
    shop: '',
    actor,
    note: note || (mode === 'set' ? `仓管盘点校准：${beforeQty} → ${afterQty}` : `${mode === 'in' ? '手工入库' : '手工出库/损耗'} ${Math.abs(delta)}`),
  });
  saveDb();
  return { sku: upSku, beforeQty, afterQty, delta };
}

/**
 * Ops or Warehouse role: Set FBM safety reserve pool for a domestic SKU.
 */
export function updateFbmReserve({ sku, fbmReserveQty, note, actor = '运营' }) {
  const upSku = String(sku || '').trim().toUpperCase();
  if (!isGooseSku(upSku)) {
    throw new Error(`仅支持鹅服 SKU（HM/IG 开头），收到：${sku}`);
  }
  const num = Math.max(0, Math.round(Number(fbmReserveQty || 0)));
  const db = loadDb();
  const st = ensureStockEntry(db, upSku);
  const prev = Number(st.fbmReserveQty || 0);
  st.fbmReserveQty = num;
  if (note !== undefined) st.note = String(note || '').slice(0, 160);

  if (prev !== num) {
    pushLedger(db, {
      sku: upSku,
      type: 'fbm_reserve',
      delta: 0,
      beforeQty: Number(st.physicalQty || 0),
      afterQty: Number(st.physicalQty || 0),
      remainingAfter: Math.max(0, Number(st.physicalQty || 0) - num),
      refId: '',
      shop: '',
      actor,
      note: `FBM 预留池调整：${prev} → ${num}${note ? `（${note}）` : ''}`,
    });
  }
  saveDb();
  return { sku: upSku, prev, fbmReserveQty: num };
}

/**
 * Ops role: Update goose catalog metadata (MSKU, weightG, season, multiShop, dualSku).
 */
export function updateCatalogItem({ sku, gigaMsku, ingozenMsku, weightG, season, multiShop, dualSku }) {
  const upSku = String(sku || '').trim().toUpperCase();
  if (!isGooseSku(upSku)) throw new Error('仅支持鹅服 SKU（HM/IG 开头）');
  const db = loadDb();
  const prev = db.catalogOverrides[upSku] || {};
  const next = { ...prev };
  if (gigaMsku !== undefined) next.gigaMsku = String(gigaMsku || '').trim();
  if (ingozenMsku !== undefined) next.ingozenMsku = String(ingozenMsku || '').trim();
  if (weightG !== undefined && Number(weightG) > 0) next.weightG = Math.round(Number(weightG));
  if (season !== undefined) next.season = String(season || '').trim();
  if (multiShop !== undefined) next.multiShop = Boolean(multiShop);
  if (dualSku !== undefined) next.dualSku = Boolean(dualSku);
  db.catalogOverrides[upSku] = next;
  saveDb();
  return { sku: upSku, override: next };
}

/**
 * Reconcile an ingested Lingxing FBA shipment against active FBA plans & physical stock!
 * - Clean match -> auto-deduct physical stock & immediately record residual inventory snapshot!
 * - Discrepancy (qty mismatch, unexpected SKU, insufficient stock) -> intercept into pending_review!
 */
export function ingestFbaShipmentEvent(rawShipment, { actor = '领星货件同步' } = {}) {
  const db = loadDb();
  const catalog = getMergedCatalog();
  const shipmentId = String(rawShipment.shipmentId || '').trim();
  if (!shipmentId) return null;

  // Never double-deduct an already processed shipment!
  const existing = db.warehouse.shipmentEvents[shipmentId];
  if (existing && (existing.deducted || existing.reconcileStatus === 'ignored_erp_error')) {
    return { shipment: existing, newlyDeducted: false, newlyFlagged: false };
  }

  const status = String(rawShipment.statusText||'').trim().toUpperCase();
  if (['CANCELLED','CANCELED','DELETED','已取消','已删除'].includes(status)) {
    if (!existing) return null;
    existing.reconcileStatus='cancelled';
    existing.statusText=status;
    existing.fetchedAt=nowIso();
    saveDb();
    return {shipment:existing};
  }
  const dispatched=['SHIPPED','IN_TRANSIT','DELIVERED','CHECKED_IN','RECEIVING','已发货','已出库','运输中'].includes(status);
  const working=['WORKING','READY_TO_SHIP','CREATED','DRAFT','已创建','待发货','待出库'].includes(status);
  if (!working && !dispatched && !existing && status==='CLOSED') return null;
  if (existing?.reconcileStatus==='cancelled') return null;

  // Filter & map to Goose-only SKUs
  const mappedItems = [];
  const unmappedMskus = [];
  for (const it of rawShipment.items || []) {
    const qty = Number(it.qty);
    if (!Number.isSafeInteger(qty) || qty<=0) {
      if (/HM|IG/i.test(String(it.msku||'')+String(it.sku||''))) throw Error(shipmentId+' 缺少有效数量');
      continue;
    }
    const byMsku = resolveGooseSkuFromMsku(it.msku);
    const resolved = byMsku?.matchedBy?.endsWith('Msku') ? byMsku : resolveGooseSkuFromMsku(it.msku,it.sku);
    if (resolved && !catalog[resolved.sku]) {
      unmappedMskus.push(it.msku||it.sku);
      continue;
    }
    if (!resolved) {
      if (/HM|IG/i.test(String(it.msku || '') + String(it.sku || ''))) {
        unmappedMskus.push(String(it.msku || it.sku));
      }
      continue; // Non-goose SKU (e.g. CL swimsuit) ignored
    }
    mappedItems.push({
      sku: resolved.sku,
      msku: String(it.msku || ''),
      shop: rawShipment.shop || resolved.shop || 'giga',
      qty,
      dualSku: Boolean(catalog[resolved.sku]?.dualSku),
    });
  }

  if (!mappedItems.length && !unmappedMskus.length) {
    return null; // Purely non-goose shipment
  }

  if (unmappedMskus.length && existing?.reconcileStatus==='reserved')
    throw Error(shipmentId+' 存在未映射 SKU，保留原预占');
  const diffReasons = [];
  if (unmappedMskus.length) diffReasons.push('未映射 MSKU：'+unmappedMskus.join(', '));
  if (!working && !dispatched) diffReasons.push('出库状态需核对：'+(status||'未知'));
  const activePlans = db.fbaPlans.filter(p=>!['cancelled','shipped'].includes(p.status));
  const totals = new Map();
  for (const item of mappedItems) totals.set(item.sku,(totals.get(item.sku)||0)+item.qty);
  const matches = activePlans.filter(p=>mappedItems.length && mappedItems.every(item=>
    p.items.some(r=>r.sku===item.sku && r.shop===item.shop && openPlanQty(db,p,r)>=totals.get(item.sku))));
  const matchedPlanId = matches.length===1 ? matches[0].id : '';
  if (dispatched) {
    if (rawShipment.unverifiedDispatch) diffReasons.push('缺少实际发货数量，请核对');
    if (!matchedPlanId) diffReasons.push('无唯一足量的同店铺出库计划，请仓管复核');
    for (const [sku,qty] of totals) {
      if (qty>Number(db.warehouse.stockBySku[sku]?.physicalQty||0)) diffReasons.push(sku+' 实发超过库存');
    }
  }

  const event = {
    shipmentId,
    date: String(rawShipment.date || todayCnYmd()).slice(0, 10),
    shop: rawShipment.shop || mappedItems[0]?.shop || 'giga',
    destination: String(rawShipment.destination || ''),
    channel: String(rawShipment.channel || ''),
    statusText: String(rawShipment.statusText || ''),
    items: mappedItems,
    unmappedMskus,
    planBatchId: matchedPlanId,
    diffReasons,
    reconcileStatus: diffReasons.length ? 'pending_review' : working ? 'reserved' : 'auto_matched',
    dispatched:dispatched && !rawShipment.unverifiedDispatch,
    deducted: false,
    fetchedAt: nowIso(),
    resolvedBy: '',
    resolvedAt: '',
    resolveNote: '',
  };

  let newlyDeducted = false;
  db.warehouse.shipmentEvents[shipmentId] = event;
  if (dispatched && !diffReasons.length && mappedItems.length) {
    applyShipmentDeduction(db, event, actor);
    newlyDeducted = true;
  }

  // Backfill shipmentId into matched FBA plan
  if (matchedPlanId && dispatched) {
    const plan = db.fbaPlans.find((p) => p.id === matchedPlanId);
    if (plan) {
      plan.linkedShipments = plan.linkedShipments || [];
      if (!plan.linkedShipments.some((s) => s.shipmentId === shipmentId)) {
        plan.linkedShipments.push({
          shipmentId,
          destination: event.destination,
          channel: event.channel,
          date: event.date,
          totalQty: mappedItems.reduce((s, x) => s + x.qty, 0),
          reconcileStatus: event.reconcileStatus,
        });
      }
    }
  }

  saveDb();
  return { shipment: event, newlyDeducted, newlyFlagged: diffReasons.length > 0 };
}

function applyShipmentDeduction(db, event, actor) {
  if (event.deducted) return;
  const shippedBySku = {};
  const touchedSkus = [];

  for (const item of event.items || []) {
    const st = ensureStockEntry(db, item.sku);
    const beforeQty = Number(st.physicalQty || 0);
    const afterQty = Math.max(0, beforeQty - item.qty);
    st.physicalQty = afterQty;
    shippedBySku[item.sku] = (shippedBySku[item.sku] || 0) + item.qty;
    touchedSkus.push(item.sku);

    pushLedger(db, {
      sku: item.sku,
      type: 'fba_ship',
      delta: -item.qty,
      beforeQty,
      afterQty,
      remainingAfter: Math.max(0, afterQty - Number(st.fbmReserveQty || 0)),
      refId: event.shipmentId,
      shop: event.shop || item.shop || '',
      actor,
      note: `FBA 货件 ${event.shipmentId}${event.destination ? ` (${event.destination})` : ''} 实发出库 -${item.qty} 件，当地余留 ${afterQty} 件`,
    });
  }

  event.deducted = true;
  event.resolvedBy = actor;
  event.resolvedAt = nowIso();

  // Immediately record residual inventory snapshot!
  recordDailyResidualSnapshot({
    trigger: `领星抓取当天 FBA 货件 (${event.shipmentId})`,
    shipmentIds: [event.shipmentId],
    touchedSkus,
    shippedBySku,
    actor,
  });
}

/**
 * Warehouse role: Resolve a pending_review Lingxing shipment anomaly!
 * action: 'confirm' (deduct actual qty & snapshot residual stock) | 'ignore_error' (mark as Lingxing ERP error, do NOT deduct!)
 */
export function resolveShipmentAnomaly({ shipmentId, action, note = '', actor = '仓管' }) {
  const db = loadDb();
  const event = db.warehouse.shipmentEvents[String(shipmentId || '').trim()];
  if (!event) throw new Error(`未找到货件记录：${shipmentId}`);
  if (event.reconcileStatus!=='pending_review') throw Error('仅允许复核待处理货件');
  if (event.deducted && action === 'confirm') {
    throw new Error('该货件已扣减过库存，无需重复确认');
  }

  if (action === 'confirm') {
    if (!event.dispatched || event.unmappedMskus?.length) throw Error('请先同步已出库状态和完整明细');
    for (const item of event.items) {
      const qty=event.items.filter(i=>i.sku===item.sku).reduce((n,i)=>n+i.qty,0);
      if (qty>Number(db.warehouse.stockBySku[item.sku]?.physicalQty||0)) throw Error('实物库存不足，请先盘点');
    }
    event.reconcileStatus = 'confirmed';
    event.resolveNote = String(note || '仓管核对实发无误，确认扣账').slice(0, 160);
    applyShipmentDeduction(db, event, actor);
  } else if (action === 'ignore_error') {
    event.reconcileStatus = 'ignored_erp_error';
    event.resolvedBy = actor;
    event.resolvedAt = nowIso();
    event.resolveNote = String(note || '标记为领星出库错误/串码，已拦截不扣减国内仓库存').slice(0, 160);
  } else {
    throw new Error('action 必须为 confirm 或 ignore_error');
  }

  // Update linked status inside any FBA plan
  for (const plan of db.fbaPlans || []) {
    for (const ls of plan.linkedShipments || []) {
      if (ls.shipmentId === event.shipmentId) {
        ls.reconcileStatus = event.reconcileStatus;
      }
    }
  }

  saveDb();
  return event;
}

/**
 * Live Lingxing Read-Only Sync for:
 * 1. Local Warehouse Inventory (book stock for comparison ONLY)
 * 2. Today/Recent FBA Shipments (auto-reconcile & snapshot local residual stock)
 * 3. Today/Recent FBM Domestic Orders (auto-deduct incremental FBM shipments)
 */
export async function syncWarehouseAndShipmentsFromLingxing(mcpClient, { daysBack = 3, actor = '领星只读同步' } = {}) {
  const db = loadDb();
  if (!mcpClient || !mcpClient.isConfigured()) {
    return { ok: false, skipped: true, error: '未配置 LINGXING_MCP_KEY' };
  }

  const today = todayCnYmd();
  const startDate = new Date(new Date(`${today}T00:00:00Z`).getTime() - daysBack * 86400000).toISOString().slice(0, 10);
  const summary = {
    ok: true,
    erpStockUpdated: 0,
    shipmentsFetched: 0,
    shipmentsReserved: 0,
    shipmentsAutoDeducted: 0,
    shipmentsFlagged: 0,
    fbmDeductedQty: 0,
    warnings: [],
  };

  const extractList = (res) => {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.list)) return res.list;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.records)) return res.records;
    return [];
  };

  // Validate and finish paging before applying any returned rows.
  async function pages(id, params, strings=false) {
    const all=[], seen=new Set();
    for (let offset=0;offset<50000;offset+=200) {
      const res=await mcpClient.action(id,{...params,offset:strings?String(offset):offset,length:strings?'200':200});
      const rows=[res,res?.list,res?.data,res?.records].find(Array.isArray);
      if (!rows || res?.error || rows.some(r=>!r || typeof r!=='object')) throw Error(id+' 返回格式异常');
      const signature=JSON.stringify(rows);
      if (rows.length && seen.has(signature)) throw Error(id+' 分页重复');
      seen.add(signature);
      all.push(...rows);
      if (rows.length<200) {
        if (Number(res.total)>all.length) throw Error(id+' 返回不完整');
        return all;
      }
    }
    throw Error(id+' 超出分页限制');
  }

  // Book stock is a comparison only. Never seed or overwrite a physical count from ERP availability.
  try {
    const list=[];
    for (const prefix of ['HM','IG']) {
      const rows=await pages(process.env.LX_TOOL_WAREHOUSE_INV||'inventory_detail_list',{search_field:'sku',search_value:prefix});
      list.push(...rows.filter(r=>String(r.sku||r.local_sku||'').trim().toUpperCase().startsWith(prefix)));
    }
    if (!list.length) throw Error('未读取到鹅服库存，保留上次账面数');
    const erpSumBySku = {};
    for (const r of list) {
      const sku = String(r.sku || r.local_sku || '').trim().toUpperCase();
      if (!isGooseSku(sku)) continue;
      const qty = Number(r.good_num ?? r.product_valid_num ?? r.available_qty ?? r.quantity ?? r.stock_num ?? NaN);
      if (!Number.isFinite(qty)) throw Error(sku+" 库存字段无效");
      erpSumBySku[sku] = (erpSumBySku[sku] || 0) + (Number.isFinite(qty) ? Math.round(qty) : 0);
    }
    const ts = nowIso();
    for (const [sku, erpQty] of Object.entries(erpSumBySku)) {
      const st = ensureStockEntry(db, sku);
      st.erpStockQty = erpQty;
      st.erpSyncedAt = ts;
      summary.erpStockUpdated++;
    }
    db.warehouse.lastWarehouseSyncAt = ts;
  } catch (err) {
    summary.warnings.push(`本地仓库存同步提示：${err.message}`);
  }

  // 2. Today / Recent FBA Shipments -> Plan-vs-Actual Reconcile -> Residual Stock Snapshot
  try {
    // Only use explicit Lingxing SIDs. Advertising profile IDs are not shop IDs.
    const shops=[];
    const sources=[];
    for (const [tool,params] of [['amazon_sc_seller_list',{offset:0,length:50}],['ad_auth_shops',{}]]) {
      let raw;
      try { raw=await mcpClient.action(tool,params); }
      catch { sources.push(tool+' 请求失败'); continue; }
      const rows=[raw,raw?.list,raw?.data,raw?.data?.list,raw?.records,raw?.shops,raw?.seller_list].find(Array.isArray);
      for (const row of rows||[]) {
        const sid=String(row?.sid??'').trim();
        if (!/^[1-9]\d*$/.test(sid) || shops.some(s=>s.sid===sid)) continue;
        shops.push({sid,name:row.name||row.alias||row.seller_name||''});
      }
      if (shops.length) break;
      sources.push(tool+(rows?.length?' 缺少有效 SID':' 未返回店铺'));
    }
    const sids=shops.map(r=>r.sid);
    if (!sids.length) throw Error('未读取到店铺 SID，请检查领星店铺授权（'+sources.join('，')+'）');
    const pending=Object.values(db.warehouse.shipmentEvents).filter(e=>e.reconcileStatus==='reserved');
    const since=[startDate,...pending.map(e=>e.date).filter(Boolean)].sort()[0];
    const list=await pages(process.env.LX_TOOL_FBA_SHIPMENTS||'get_fba_shipment_list',{
      search_field_time:'create_date',start_date:since,end_date:today,sids:sids.join(','),
      sort_field:'create_date', sort_type:'desc', 'shipment_status[]':'', is_closed:'', is_sta:'',
      mids:'', application_diff:'', received_diff:'', application_received_diff:'',
      is_relate_packing_task_sn:'', has_shipto_address:'', is_shipto_diff:'',
      is_add_tracking:'', is_update_shipment_tracking_no:'', search_field:'',
      is_relate_shipment:'', is_uploaded_box:'', 'seniorSearchList[]':''
    },true);
    const seenIds=new Set();
    const fbaWarningsBefore = summary.warnings.length;

    for (const sh of list) {
      const sid = String(sh.shipment_id || sh.shipment_sn || sh.order_sn || sh.id || '').trim();
      if (!sid) throw Error('货件缺少编号');
      if (seenIds.has(sid)) continue;
      seenIds.add(sid);
      const rawItems = Array.isArray(sh.item_list)
        ? sh.item_list
        : (Array.isArray(sh.items) ? sh.items : (Array.isArray(sh.product_list) ? sh.product_list : []));
      const state=String(sh.shipment_status || sh.status_text || sh.status || '').trim().toUpperCase();
      if (!rawItems.length && !['CANCELLED','CANCELED','DELETED','CLOSED','已取消','已删除'].includes(state)) {
        summary.warnings.push(sid+' 缺少货件明细，请检查领星返回字段');
        continue;
      }
      const preShip = ['WORKING','READY_TO_SHIP','CREATED','DRAFT','已创建','待发货','待出库'].includes(state);
      const items = rawItems.map((it) => ({
        msku: String(it.msku || it.seller_sku || '').trim(),
        sku: String(it.sku || it.local_sku || '').trim(),
        qty: preShip ? Number(it.quantity_shipped)||Number(it.quantity_planned||it.quantity||it.num||it.shipped_num)
          : Number(it.quantity_shipped ?? it.shipped_num ?? it.num ?? it.quantity ?? 0),
      }));
      const storeName = String(sh.seller_name || sh.store_name || sh.shop_name || shops.find(r=>String(r.sid)===String(sh.sid))?.name || '').toLowerCase();
      const shop = /ingozen|积家/.test(storeName) ? 'ingozen' : /giga|和睦/.test(storeName) ? 'giga' : '';
      if (items.some(i=>/HM|IG/i.test(i.msku+i.sku) && (!Number.isSafeInteger(i.qty)||i.qty<=0)) && !/CANCEL|DELETED|已取消|已删除/.test(state)) {
        summary.warnings.push(sid+' 数量不明确，未变动库存');
        continue;
      }
      let res;
      try {
        res = ingestFbaShipmentEvent(
        {
          shipmentId: sid,
          unverifiedDispatch:rawItems.some(it=>it.quantity_shipped==null && it.shipped_num==null),
          date: String(sh.create_date || sh.shipped_time || sh.create_time || sh.gmt_create || today).slice(0, 10),
          shop,
          destination: String(sh.destination_fulfillment_center_id || sh.destination || sh.warehouse_code || ''),
          channel: String(sh.logistics_channel_name || sh.channel_name || ''),
          statusText: String(sh.shipment_status || sh.status_text || sh.status || ''),
          items,
        },
        { actor }
      );
      } catch (err) {
        if (!err.message.includes('保留原预占')) throw err;
        summary.warnings.push(err.message);
        continue;
      }
      if (res) {
        summary.shipmentsFetched++;
        if (res.shipment.reconcileStatus==='reserved') summary.shipmentsReserved++;
        if (res.shipment.unmappedMskus?.length) summary.warnings.push(sid+' 有未匹配 MSKU');
        if (res.newlyDeducted) {
          summary.shipmentsAutoDeducted++;

        }
        if (res.newlyFlagged) summary.shipmentsFlagged++;
      }
    }
    if (pending.some(e=>!seenIds.has(e.shipmentId))) summary.warnings.push('部分未发货件本轮未返回，保留原预占');
    if (summary.warnings.length===fbaWarningsBefore) db.warehouse.lastShipmentSyncAt = nowIso();
  } catch (err) {
    summary.warnings.push(`FBA 货件同步提示：${err.message}`);
  }

  // 3. Domestic FBM Self-Shipped Orders -> Incremental Deduction
  try {
    const customTool = process.env.LX_TOOL_FBM_ORDERS || '';
    const { data } = await mcpClient.actionFirstWorking(
      'fbm_orders',
      [customTool, 'mfn_order_list', 'fbm_order_list', 'outbound_order_list', 'warehouse_outbound_list', 'order_list'],
      () => ({
        offset: 0,
        length: 200,
        start_date: startDate,
        end_date: today,
        fulfillment_channel: 'MFN',
      })
    );
    const list = extractList(data);
    const fbmByDateSku = {};
    for (const ord of list) {
      const ch = String(ord.fulfillment_channel || '').toUpperCase();
      if (ch && ch !== 'MFN' && ch !== 'FBM') continue;
      const dt = String(ord.purchase_date_local || ord.shipment_date || ord.create_time || today).slice(0, 10);
      const rawItems = Array.isArray(ord.item_list) ? ord.item_list : (Array.isArray(ord.items) ? ord.items : [ord]);
      for (const it of rawItems) {
        const resolved = resolveGooseSkuFromMsku(it.msku || it.seller_sku, it.sku || it.local_sku);
        if (!resolved) continue;
        const qty = Math.round(Number(it.quantity_ordered ?? it.quantity ?? it.num ?? 0));
        if (qty <= 0) continue;
        const key = `${dt}_${resolved.sku}`;
        fbmByDateSku[key] = (fbmByDateSku[key] || 0) + qty;
      }
    }
    for (const [key, totalQty] of Object.entries(fbmByDateSku)) {
      const prevDeducted = Number(db.warehouse.fbmDeductedByKey[key] || 0);
      const delta = totalQty - prevDeducted;
      if (delta <= 0) continue;
      const [dt, ...skuParts] = key.split('_');
      const sku = skuParts.join('_');
      const st = ensureStockEntry(db, sku);
      const beforeQty = Number(st.physicalQty || 0);
      const afterQty = Math.max(0, beforeQty - delta);
      st.physicalQty = afterQty;
      db.warehouse.fbmDeductedByKey[key] = totalQty;
      summary.fbmDeductedQty += delta;
      pushLedger(db, {
        sku,
        type: 'fbm_ship',
        delta: -delta,
        beforeQty,
        afterQty,
        remainingAfter: Math.max(0, afterQty - Number(st.fbmReserveQty || 0)),
        refId: `FBM-${dt}`,
        shop: '',
        actor,
        note: `${dt} 国内仓 FBM 自发货出库 -${delta} 件（当日累计 ${totalQty} 件）`,
      });
    }
    db.warehouse.lastFbmSyncAt = nowIso();
  } catch (err) {
    summary.warnings.push(`FBM 出库同步提示：${err.message}`);
  }

  db.warehouse.lastSyncError = summary.warnings.join('；');
  saveDb();
  return summary;
}

// ==================== FBA OUTBOUND PLAN CRUD (SECTION 3) ====================

export function populateFbaPlanFromInStock({ planId, shop = 'both', actor = '运营' }) {
  const db = loadDb();
  const plan = (db.fbaPlans || []).find((p) => p.id === planId);
  if (!plan) throw new Error('未找到该 FBA 发货计划批次');
  if (plan.status === 'shipped' || plan.status === 'cancelled') {
    throw new Error('已出库或已取消的批次不可修改');
  }
  const catalog = getMergedCatalog();
  const existingKeys = new Set((plan.items || []).map((r) => `${r.shop}_${String(r.sku || '').toUpperCase()}`));
  const targetShops = shop === 'both' ? ['giga', 'ingozen'] : [shop === 'ingozen' ? 'ingozen' : 'giga'];

  let addedCount = 0;
  const inStockSkus = Object.values(catalog)
    .filter((cat) => Number(db.warehouse.stockBySku[cat.sku]?.physicalQty || 0) > 0)
    .sort((a, b) => (a.seasonId || '').localeCompare(b.seasonId || '') || a.sku.localeCompare(b.sku));

  for (const cat of inStockSkus) {
    for (const sh of targetShops) {
      const msku = sh === 'ingozen' ? String(cat.ingozenMsku || '').trim() : String(cat.gigaMsku || '').trim();
      // For InGozen, only auto-add SKUs that actually belong to InGozen (have ingozenMsku or IG prefix)
      if (sh === 'ingozen' && !msku && !cat.sku.startsWith('IG')) continue;
      // For Giga, skip IG-only SKUs that have no gigaMsku
      if (sh === 'giga' && !msku && cat.sku.startsWith('IG') && cat.ingozenMsku) continue;
      const key = `${sh}_${cat.sku}`;
      if (existingKeys.has(key)) continue;
      plan.items.push({
        id: makeId('row'),
        shop: sh,
        sku: cat.sku,
        msku: msku || cat.sku,
        channels: {},
        note: '',
      });
      existingKeys.add(key);
      addedCount++;
    }
  }

  if (addedCount > 0) {
    plan.updatedBy = actor;
    plan.updatedAt = nowIso();
    saveDb();
  }
  return { plan, addedCount };
}

export function createFbaPlan({ batchDate, title, copyFromPlanId = '', autoLoadInStock = true, shop = 'both', actor = '运营' }) {
  const db = loadDb();
  const dateStr = String(batchDate || todayCnYmd()).slice(0, 10);
  let items = [];
  if (copyFromPlanId) {
    const src = (db.fbaPlans || []).find((p) => p.id === copyFromPlanId);
    if (src) {
      items = (src.items || []).map((r) => ({
        id: makeId('row'),
        shop: r.shop || 'giga',
        sku: r.sku,
        msku: r.msku || '',
        channels: { ...(r.channels || {}) },
        note: r.note || '',
      }));
    }
  }
  const plan = {
    id: makeId('plan'),
    batchDate: dateStr,
    title: String(title || `${dateStr} 鹅服 FBA 发货计划`).trim().slice(0, 60),
    status: 'draft', // draft | locked | shipped | cancelled
    items,
    linkedShipments: [],
    createdBy: actor,
    createdAt: nowIso(),
    updatedBy: actor,
    updatedAt: nowIso(),
  };
  db.fbaPlans.unshift(plan);
  if (db.fbaPlans.length > 100) db.fbaPlans.length = 100;
  saveDb();
  if (!copyFromPlanId && autoLoadInStock) {
    populateFbaPlanFromInStock({ planId: plan.id, shop, actor });
  }
  return plan;
}

export function upsertFbaPlanItem({ planId, itemId, shop = 'giga', sku, msku, channels = {}, note = '', actor = '运营' }) {
  const db = loadDb();
  const plan = (db.fbaPlans || []).find((p) => p.id === planId);
  if (!plan) throw new Error('未找到该 FBA 发货计划批次');
  if (plan.status === 'shipped' || plan.status === 'cancelled') {
    throw new Error('已出库或已取消的批次不可修改');
  }
  const upSku = String(sku || '').trim().toUpperCase();
  if (!isGooseSku(upSku)) {
    throw new Error(`仅支持鹅服 SKU（HM/IG 开头），收到：${sku}`);
  }
  const catalog = getMergedCatalog();
  const cat = catalog[upSku] || {};
  const cleanShop = shop === 'ingozen' ? 'ingozen' : 'giga';
  const cleanChannels = {};
  for (const c of GOOSE_CHANNELS) {
    cleanChannels[c.id] = Math.max(0, Math.round(Number(channels[c.id] || 0)));
  }
  const resolvedMsku = String(msku || '').trim() || (cleanShop === 'ingozen' ? cat.ingozenMsku : cat.gigaMsku) || '';

  let target = itemId ? plan.items.find((r) => r.id === itemId) : plan.items.find((r) => r.shop === cleanShop && r.sku === upSku);
  if (target) {
    target.shop = cleanShop;
    target.sku = upSku;
    target.msku = resolvedMsku;
    target.channels = cleanChannels;
    target.note = String(note || '').slice(0, 160);
  } else {
    target = {
      id: makeId('row'),
      shop: cleanShop,
      sku: upSku,
      msku: resolvedMsku,
      channels: cleanChannels,
      note: String(note || '').slice(0, 160),
    };
    plan.items.push(target);
  }
  plan.updatedBy = actor;
  plan.updatedAt = nowIso();
  saveDb();
  return { plan, item: target };
}

export function deleteFbaPlanItem({ planId, itemId, actor = '运营' }) {
  const db = loadDb();
  const plan = (db.fbaPlans || []).find((p) => p.id === planId);
  if (!plan) throw new Error('未找到该 FBA 发货计划批次');
  plan.items = (plan.items || []).filter((r) => r.id !== itemId);
  plan.updatedBy = actor;
  plan.updatedAt = nowIso();
  saveDb();
  return plan;
}

export function updateFbaPlanStatus({ planId, status, title, actor = '运营' }) {
  const db = loadDb();
  const plan = (db.fbaPlans || []).find((p) => p.id === planId);
  if (!plan) throw new Error('未找到该 FBA 发货计划批次');
  if (status && ['draft', 'locked', 'shipped', 'cancelled'].includes(status)) {
    plan.status = status;
  }
  if (title !== undefined && String(title).trim()) {
    plan.title = String(title).trim().slice(0, 60);
  }
  plan.updatedBy = actor;
  plan.updatedAt = nowIso();
  saveDb();
  return plan;
}

/**
 * Apply packing remainder return: round a plan's channel quantities down to exact whole cartons
 * so leftover pieces stay in domestic residual stock / FBM pool!
 */
export function applyPlanPackingRounding({ planId, shop = 'giga', channelId, targetBoxKg = 23, actor = '运营' }) {
  const db = loadDb();
  const plan = (db.fbaPlans || []).find((p) => p.id === planId);
  if (!plan) throw new Error('未找到该 FBA 发货计划批次');
  const catalog = getMergedCatalog();
  const shopRows = (plan.items || []).filter((r) => r.shop === shop && Number(r.channels?.[channelId] || 0) > 0);
  const calc = calculateChannelPacking(
    shopRows.map((r) => ({ sku: r.sku, msku: r.msku, qty: r.channels[channelId] })),
    catalog,
    { targetBoxKg }
  );
  let returnedTotal = 0;
  for (const line of calc.lines) {
    const row = shopRows.find((r) => r.sku === line.sku);
    if (row && line.remainder > 0) {
      row.channels[channelId] = line.actualQty;
      returnedTotal += line.remainder;
    }
  }
  plan.updatedBy = actor;
  plan.updatedAt = nowIso();
  saveDb();
  return { plan, calc, returnedTotal };
}

// ==================== API PAYLOAD BUILDERS (ZERO PRICES!) ====================

export function getWarehousePayload() {
  const db = loadDb();
  const catalog = getMergedCatalog();
  const today = todayCnYmd();
  const plannedBySku = computeActiveFbaPlannedBySku(db);

  // Incoming PO wait quantity per goose SKU from cached procurement orders
  const incomingBySku = {};
  for (const o of db.cache?.orders || []) {
    const sku = String(o.sku || '').toUpperCase();
    if (!isGooseSku(sku)) continue;
    const w = Number(o.wait || 0);
    if (w > 0) incomingBySku[sku] = (incomingBySku[sku] || 0) + w;
  }

  // Today's FBA & FBM shipped quantities from ledger
  const todayFbaBySku = {};
  const todayFbmBySku = {};
  for (const l of db.warehouse.ledger || []) {
    if (l.date !== today) continue;
    if (l.type === 'fba_ship') todayFbaBySku[l.sku] = (todayFbaBySku[l.sku] || 0) + Math.abs(Number(l.delta || 0));
    if (l.type === 'fbm_ship') todayFbmBySku[l.sku] = (todayFbmBySku[l.sku] || 0) + Math.abs(Number(l.delta || 0));
  }

  const items = Object.values(catalog)
    .map((cat) => {
      const st = db.warehouse.stockBySku[cat.sku] || {};
      const physicalQty = Number(st.physicalQty || 0);
      const fbmReserveQty = Number(st.fbmReserveQty || 0);
      const fbaPlanInfo = plannedBySku[cat.sku] || { total: 0, byShop: {}, planIds: [] };
      const fbaPlannedQty = fbaPlanInfo.total;
      const availableForFba = physicalQty - fbmReserveQty - fbaPlannedQty;
      const erpStockQty = st.erpStockQty != null ? Number(st.erpStockQty) : null;
      const erpDiff = erpStockQty != null ? physicalQty - erpStockQty : null;
      const deadlineInfo = getSeasonDeadlineInfo(cat.season || cat.name, today);

      return {
        sku: cat.sku,
        code: cat.code,
        name: cat.name,
        pic: cat.pic,
        season: cat.rawSeason || cat.seasonName || '四季/常规',
        seasonId: cat.seasonId || 'evergreen',
        seasonName: cat.seasonName || '四季/常规',
        principal: cat.principal || '',
        gigaMsku: cat.gigaMsku || '',
        ingozenMsku: cat.ingozenMsku || '',
        weightG: cat.weightG || 150,
        multiShop: Boolean(cat.multiShop),
        dualSku: Boolean(cat.dualSku),
        physicalQty,
        fbmReserveQty,
        fbaPlannedQty,
        erpReservedQty:fbaPlanInfo.erpQty||0,
        fbaPlannedByShop: fbaPlanInfo.byShop,
        availableForFba,
        overAllocated: availableForFba < 0,
        incomingPoQty: Number(incomingBySku[cat.sku] || 0),
        todayFbaShipped: Number(todayFbaBySku[cat.sku] || 0),
        todayFbmShipped: Number(todayFbmBySku[cat.sku] || 0),
        erpStockQty,
        erpDiff,
        erpSyncedAt: st.erpSyncedAt || '',
        lastCountedAt: st.lastCountedAt || '',
        lastCountedBy: st.lastCountedBy || '',
        note: st.note || '',
        deadlineInfo,
      };
    })
    .sort((a, b) => {
      // Surface over-allocated, then stocks with physical > 0, then by code
      if (a.overAllocated !== b.overAllocated) return a.overAllocated ? -1 : 1;
      if ((b.physicalQty > 0) !== (a.physicalQty > 0)) return b.physicalQty > 0 ? 1 : -1;
      return a.sku.localeCompare(b.sku);
    });

  const shipments = Object.values(db.warehouse.shipmentEvents || {})
    .sort((a, b) => (b.fetchedAt || '').localeCompare(a.fetchedAt || ''));

  const pendingAnomalies = shipments.filter((s) => s.reconcileStatus === 'pending_review');

  return {
    baseDate: today,
    seasons: WAREHOUSE_SEASONS,
    lastWarehouseSyncAt: db.warehouse.lastWarehouseSyncAt || '',
    lastShipmentSyncAt: db.warehouse.lastShipmentSyncAt || '',
    lastFbmSyncAt: db.warehouse.lastFbmSyncAt || '',
    lastSyncError: db.warehouse.lastSyncError || '',
    summary: {
      totalSkus: items.length,
      inStockSkus: items.filter((x) => x.physicalQty > 0).length,
      totalPhysicalQty: items.reduce((s, x) => s + x.physicalQty, 0),
      totalFbmReserveQty: items.reduce((s, x) => s + x.fbmReserveQty, 0),
      totalFbaPlannedQty: items.reduce((s, x) => s + x.fbaPlannedQty, 0),
      totalFreeQty: items.reduce((s, x) => s + Math.max(0, x.availableForFba), 0),
      overAllocatedCount: items.filter((x) => x.overAllocated).length,
      pendingAnomalyCount: pendingAnomalies.length,
      erpMismatchCount: items.filter((x) => x.erpDiff != null && x.erpDiff !== 0).length,
    },
    items,
    pendingAnomalies,
    recentShipments: shipments.slice(0, 60),
    dailySnapshots: (db.warehouse.dailySnapshots || []).slice(0, 40),
    ledger: (db.warehouse.ledger || []).slice(0, 120),
  };
}

export function getFbaPlansPayload() {
  const db = loadDb();
  const catalog = getMergedCatalog();
  const today = todayCnYmd();
  const plannedBySku = computeActiveFbaPlannedBySku(db);

  const plans = (db.fbaPlans || []).map((plan) => {
    const enrichedItems = (plan.items || []).map((row) => {
      const cat = catalog[row.sku] || {};
      const st = db.warehouse.stockBySku[row.sku] || {};
      const physicalQty = Number(st.physicalQty || 0);
      const fbmReserveQty = Number(st.fbmReserveQty || 0);
      const totalPlannedAcrossAll = Number(plannedBySku[row.sku]?.total || 0);
      const rowTotal = sumRowChannelQty(row);
      const weightG = Number(cat.weightG || 150);
      const remainingAfterPlan = physicalQty - fbmReserveQty - totalPlannedAcrossAll;
      return {
        ...row,
        code: extractModelCode(row.sku),
        name: cat.name || '',
        pic: cat.pic || '',
        season: cat.rawSeason || cat.seasonName || '四季/常规',
        seasonId: cat.seasonId || 'evergreen',
        seasonName: cat.seasonName || '四季/常规',
        weightG,
        multiShop: Boolean(cat.multiShop),
        dualSku: Boolean(cat.dualSku),
        rowTotal,
        rowWeightKg: Number(((rowTotal * weightG) / 1000).toFixed(2)),
        physicalQty,
        fbmReserveQty,
        totalPlannedAcrossAll,
        remainingAfterPlan,
        overAllocated: remainingAfterPlan < 0,
        deadlineInfo: getSeasonDeadlineInfo(cat.season || cat.name, today),
      };
    });

    // Compute per-shop, per-channel carton packing summary
    const packingByShopChannel = {};
    for (const shop of GOOSE_SHOPS) {
      packingByShopChannel[shop.id] = {};
      for (const ch of GOOSE_CHANNELS) {
        const chItems = enrichedItems
          .filter((r) => r.shop === shop.id && Number(r.channels?.[ch.id] || 0) > 0)
          .map((r) => ({ sku: r.sku, msku: r.msku, qty: r.channels[ch.id], weightG: r.weightG }));
        packingByShopChannel[shop.id][ch.id] = calculateChannelPacking(chItems, catalog);
      }
    }

    return {
      ...plan,
      items: enrichedItems,
      totalQty: enrichedItems.reduce((s, r) => s + r.rowTotal, 0),
      totalWeightKg: Number(enrichedItems.reduce((s, r) => s + r.rowWeightKg, 0).toFixed(2)),
      overAllocatedCount: enrichedItems.filter((r) => r.overAllocated).length,
      packingByShopChannel,
    };
  });

  return {
    baseDate: today,
    seasons: WAREHOUSE_SEASONS,
    shops: GOOSE_SHOPS,
    channels: GOOSE_CHANNELS,
    seasonDeadlines: SEASON_DEADLINES,
    plans,
  };
}
