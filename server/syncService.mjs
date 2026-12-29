import { cnDay,cnTime } from './dates.mjs';
import { queueArrival,flushOutbox } from './outbox.mjs';
import { LingxingMcpClient } from './mcpClient.mjs';
import { batch, loadDb, saveDb, poTrackKey } from './store.mjs';
import { isFeishuConfigured } from './feishu.mjs';

function readPage(res) {
  const items = [res,res?.list,res?.data].find(Array.isArray);
  if (!items) throw Error('领星返回结构异常');
  return items;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const SEASON_META = [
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
];

function detectSeason(text = '') {
  const raw = String(text || '').toLowerCase();
  // Strip accessory-level false positives like "雪花金底绿钻胸针" on non-winter costumes (e.g. HM100031 老奶奶)
  const s = raw.replace(/雪花[^（）()+,，、\s]*胸针/g, '');
  if (/组合装|8件套|四季鹅服/.test(s) && !/情人|爱心|桃心|复活|兔子|圣帕|三叶草|春季|雨季|青蛙|草莓|夏季|沙滩|秋季|枫叶|冬季|雪人|圣诞|万圣|南瓜|感恩|火鸡/.test(s)) {
    return { id: 'evergreen', name: '四季/常规' };
  }
  if (/圣诞|christmas|xmas|santa|grinch|reindeer/.test(s)) return { id: 'christmas', name: '圣诞节' };
  if (/万圣|女巫|南瓜|幽灵|木乃伊|海盗|蜘蛛|血衣|骷髅|halloween|witch|pumpkin|ghost/.test(s)) return { id: 'halloween', name: '万圣节' };
  if (/感恩|火鸡|thanksgiving|turkey/.test(s)) return { id: 'thanksgiving', name: '感恩节' };
  if (/情人|爱心|桃心|玫瑰|valentine|heart/.test(s)) return { id: 'valentine', name: '情人节' };
  if (/圣帕|三叶草|爱尔兰|绿帽|patrick|shamrock|irish/.test(s)) return { id: 'st_patrick', name: '圣帕特里克节' };
  if (/复活|兔子|彩蛋|easter|bunny/.test(s)) return { id: 'easter', name: '复活节' };
  if (/独立日|美国|国庆|爱国|patriotic|4th of july|july 4|usa/.test(s)) return { id: 'patriotic', name: '独立日/爱国' };
  if (/开学|school|graduation|老师|书包/.test(s)) return { id: 'school', name: '开学季' };
  if (/春季|春天|雨季|雨衣|青蛙|田园|瓢虫|碎花|蜜蜂|狂欢节|草莓|向日葵|太阳花|波点|黄色格子|蕾丝礼服|公主裙|spring|frog|rain|daisy|bee|mardi gras/.test(s)) return { id: 'spring', name: '春季' };
  if (/夏季|夏天|夏日|沙滩|泳衣|海滩|夏威夷|柠檬|冰淇淋|海军|钓鱼|西瓜|summer|beach|hawaii|lemon|sailor|fishing/.test(s)) return { id: 'summer', name: '夏季' };
  if (/秋季|秋天|枫叶|fall|autumn|maple/.test(s)) return { id: 'fall', name: '秋季' };
  if (/冬季|冬款|毛绒|棉袄|围巾|雪人|羽绒|winter|snowman|scarf/.test(s)) return { id: 'winter', name: '冬季' };
  if (/新年|元旦|new year/.test(s)) return { id: 'new_year', name: '新年' };
  return { id: 'evergreen', name: '四季/常规' };
}

function extractModelInfo(sku = '') {
  const up = String(sku || '').toUpperCase();
  const m = up.match(/(HM\d{4,6}|IG\d{4,6})/);
  if (!m) return { code: up.slice(0, 12) || 'UNKNOWN', sortNum: 999999, shortNum: up.slice(0, 6) };
  const code = m[1];
  const prefix = code.startsWith('IG') ? 'IG' : 'HM';
  const numVal = Number(code.slice(2));
  const sortNum = prefix === 'IG' ? 400000 + numVal : numVal;
  const shortNum = String(numVal).replace(/^100/, '') || String(numVal);
  return { code, sortNum, shortNum };
}

function resolvePrincipal(rawName = '', msku = '') {
  const n = String(rawName || '').trim();
  if (n && n !== '-' && n !== '无') return n;
  const u = String(msku || '').toUpperCase();
  if (u.startsWith('CCT')) return '车翠婷';
  if (u.startsWith('GKY')) return '郭可盈';
  return '未分配';
}

export class ProcurementSyncService {
  constructor() {
    this.client = new LingxingMcpClient();
    this.syncing = false;
    this.inflight = null;
    this.lastError = loadDb().sync.error || '';
  }

  getPrefixes() {
    const raw = String(process.env.SKU_PREFIXES || 'HM,IG100');
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }

  async refreshMetaIfNeeded(force = false) {
    const db = loadDb();
    const ageMs = Date.now() - Number(db.cache.metaFetchedAtMs || 0);
    if (!force && db.cache.metaFetchedAtMs && ageMs < 12 * 3600 * 1000) {
      return;
    }

    const picBySku = { ...(db.cache.picBySku || {}) };
    const picByModel = { ...(db.cache.picByModel || {}) };
    const nameBySku = { ...(db.cache.nameBySku || {}) };
    const nameByModel = { ...(db.cache.nameByModel || {}) };
    const ownerByModel = { ...(db.cache.ownerByModel || {}) };

    // 1. Pull ERP local products purely for gallery pic_url & Chinese product name (NO prices stored!)
    for (const prefix of this.getPrefixes()) {
      for (let offset = 0; offset < 20000; offset += 200) {
        let list = [];
        try {
          if (offset > 0) await wait(250);
          const res = await this.client.action('products_list', {
            offset,
            length: 200,
            search_field: 'sku',
            search_value: prefix,
          });
          list = Array.isArray(res) ? res : (Array.isArray(res?.list) ? res.list : (Array.isArray(res?.data) ? res.data : []));
        } catch (err) {
          console.warn(`[syncMeta:products_list] ${prefix} offset=${offset} failed:`, err.message);
          break;
        }
        if (!list.length) break;
        for (const x of list) {
          const sku = String(x.sku || '').trim().toUpperCase();
          if (!sku) continue;
          const pic = String(x.pic_url || '').trim();
          const name = String(x.product_name || '').trim();
          const { code } = extractModelInfo(sku);
          if (pic) {
            picBySku[sku] = pic;
            if (!picByModel[code] || /ZUHE|ZHUHE/i.test(sku)) picByModel[code] = pic;
          }
          if (name) {
            nameBySku[sku] = name;
            if (!nameByModel[code] || /ZUHE|ZHUHE/i.test(sku)) nameByModel[code] = name;
          }
        }
        if (list.length < 200) break;
      }
    }

    // 2. Pull ERP listings purely to map each model code -> operations owner (principal_realname)
    try {
      const shopsRes = await this.client.action('amazon_sc_seller_list', { offset: 0, length: 50 });
      const shops = Array.isArray(shopsRes) ? shopsRes : (Array.isArray(shopsRes?.list) ? shopsRes.list : []);
      const sids = shops.map((s) => String(s.sid || '')).filter(Boolean);
      if (sids.length > 0) {
        for (let offset = 0; offset < 20000; offset += 200) {
          await wait(250);
          const res = await this.client.action('erp_listing', {
            offset,
            length: 200,
            sid: sids.join(','),
          });
          const list = Array.isArray(res) ? res : (Array.isArray(res?.list) ? res.list : (Array.isArray(res?.data) ? res.data : []));
          if (!list.length) break;
          for (const r of list) {
            const msku = String(r.msku || '').trim();
            const { code } = extractModelInfo(msku);
            if (!code || code === 'UNKNOWN') continue;
            const owner = resolvePrincipal(r.principal_realname, msku);
            if (owner !== '未分配' && (!ownerByModel[code] || ownerByModel[code] === '未分配')) {
              ownerByModel[code] = owner;
            }
          }
          if (list.length < 200) break;
        }
      }
    } catch (err) {
      console.warn('[syncMeta:erp_listing] owner lookup skipped:', err.message);
    }

    db.cache.picBySku = picBySku;
    db.cache.picByModel = picByModel;
    db.cache.nameBySku = nameBySku;
    db.cache.nameByModel = nameByModel;
    db.cache.ownerByModel = ownerByModel;
    db.cache.metaFetchedAtMs = Date.now();
    saveDb();
  }

  async syncPurchaseOrders({ force = false, triggerPush = true } = {}) {
    if (this.inflight) return this.inflight;
    if (!this.client.isConfigured()) {
      this.lastError = '未配置 LINGXING_MCP_KEY，请在 .env 中填入领星 Key';
      return { ok: false, error: this.lastError };
    }

    const db = loadDb();
    const minAge = Number(process.env.SYNC_INTERVAL_MINUTES || 20) * 60 * 1000;
    if (!force && db.cache.poFetchedAtMs && Date.now() - db.cache.poFetchedAtMs < minAge && db.cache.orders.length > 0) {
      return { ok: true, fromCache: true, count: db.cache.orders.length };
    }

    this.syncing = true;
    const run = (async () => {
      try {
      db.sync.attempt = new Date().toISOString();
      await this.refreshMetaIfNeeded(false);
      if (loadDb()!==db) throw Error('同步期间数据库已重载');

      const bySn = new Map();
      for (const prefix of this.getPrefixes()) {
        const pages = new Set();
        for (let offset = 0; ; offset += 200) {
          if (offset >= 100000) throw Error('分页超出保护上限，请核对数据范围');
          let list = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              if (offset > 0 || attempt > 0) await wait(300);
              const res = await this.client.action('purchase_order_page_list', {
                offset,
                length: 200,
                status: '',
                search_field: 'sku',
                search_value: prefix,
                sort_field: 'create_time',
                sort_type: 'desc',
              });
              list = readPage(res);
              if (list.length<200 && Number(res?.total)>offset+list.length)
                throw Error('领星分页不完整');
              const signature = list.map(o=>o?.order_sn).join('|');
              if (list.length && pages.has(signature)) throw Error('领星重复返回相同分页');
              pages.add(signature);
              break;
            } catch (err) {
              console.warn(`[syncPO] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
              if (attempt === 1) throw Error('领星采购单同步失败，已保留上次数据（'+prefix+'，第 '+(offset/200+1)+' 页）');
            }
          }
          if (!list || !list.length) break;
          for (const po of list) {
            if (!po?.order_sn) throw Error('采购单缺少单号');
            if (Number(po.status) === -1) continue;
            if (!Array.isArray(po.item_list) || !po.item_list.length) throw Error('采购单明细为空');
            const items = Array.isArray(po.item_list) ? po.item_list : [];
            if (!bySn.has(po.order_sn)) {
              bySn.set(po.order_sn, { ...po, item_list: [...items] });
            } else {
              const existingPo = bySn.get(po.order_sn);
              const seenSkus = new Set(existingPo.item_list.map((it) => String(it?.sku || '').trim().toUpperCase()));
              for (const it of items) {
                const su = String(it?.sku || '').trim().toUpperCase();
                if (su && !seenSkus.has(su)) {
                  seenSkus.add(su);
                  existingPo.item_list.push(it);
                }
              }
            }
          }
          if (list.length < 200) break;
        }
      }

      // Lingxing purchase_order_page_list hard-truncates item_list to 5 items per PO,
      // and purchase_order_detail silently drops payloads under concurrency — expand sequentially with retry.
      const truncatedPos = [...bySn.values()].filter((po) => {
        const len = Array.isArray(po.item_list) ? po.item_list.length : 0;
        const itemNum = Number(po.item_num || 0);
        return (itemNum > len) || (itemNum === 0 && len >= 5);
      });
      if (truncatedPos.length > 0) {
        if (!db.cache.poReceiveBySn || typeof db.cache.poReceiveBySn !== 'object') db.cache.poReceiveBySn = {};
        for (const po of truncatedPos) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await wait(attempt === 0 ? 120 : 500);
              const detail = await this.client.action('purchase_order_detail', { order_sn: po.order_sn });
              const detItems = Array.isArray(detail?.item_list)
                ? detail.item_list
                : (Array.isArray(detail?.list) ? detail.list : (Array.isArray(detail?.items) ? detail.items : []));
              if (Array.isArray(detail?.receive)) {
                db.cache.poReceiveBySn[po.order_sn] = detail.receive.map((t) => String(t || '').trim()).filter(Boolean).sort();
              }
              if (detItems.length > (po.item_list?.length || 0)) {
                po.item_list = detItems;
                break;
              }
              if (detItems.length > 0 && detItems.length >= Number(po.item_num || 0)) break;
            } catch (err) {
              if (attempt === 1) console.warn(`[syncPO:expand] ${po.order_sn} failed:`, err.message);
            }
          }
        }
      }

      // Flatten strictly WITHOUT any price / cost / amount fields!
      const flat = [];
      for (const po of bySn.values()) {
        const sn = String(po.order_sn || '').trim();
        const orderDate = String(po.order_time || po.create_time || '').slice(0, 10);
        const purchaseSignTime = String(po.purchase_sign_time || '').trim();
        const finishTime = String(po.finish_time || '').trim();
        const status = Number(po.status ?? 0);
        const statusText = String(po.status_text || (status === 2 ? '待到货' : status === 9 ? '已完成' : '采购中'));
        const buyer = String(po.opt_realname || po.create_realname || '').trim();
        const rawSup = String(po.supplier_name || '').trim();
        const erpSupplier = (rawSup && rawSup !== '***' && rawSup !== '-' && rawSup !== '--') ? rawSup : '';
        const wh = String(po.ware_house_name || '国内仓').trim();
        const overdueDays = Math.max(0, Math.round(Number(po.overdue_days || 0)));
        const poRemark = String(po.remark || '').trim();
        const items = Array.isArray(po.item_list) ? po.item_list : [];

        for (const item of items) {
          const sku = String(item.sku || '').trim();
          const skuUp = sku.toUpperCase();
          if (!skuUp) throw Error('采购单明细缺少 SKU');
          const { code, sortNum, shortNum } = extractModelInfo(skuUp);
          const qty = Math.round(Number(item.quantity_real || item.quantity_plan || 0));
          const arrived = Math.round(Number(item.quantity_entry || 0));
          const waitQty = Math.max(0, Math.round(Number(item.quantity_receive != null ? item.quantity_receive : qty - arrived)));
          if (![qty,arrived,waitQty].every(v=>Number.isFinite(v) && v>=0)) throw Error('领星订单数量无效');
          const cnName = String(item.product_name || db.cache.nameBySku[skuUp] || db.cache.nameByModel[code] || '').trim();
          const picUrl = String(item.pic_url || db.cache.picBySku[skuUp] || db.cache.picByModel[code] || '').trim();
          const season = detectSeason(cnName);
          const principal = db.cache.ownerByModel[code] || '未分配';
          const erpEta = String(item.expect_arrive_time || '').slice(0, 10);
          const remark = String(item.remark || item.item_purchase_remark || poRemark || '').slice(0, 100);

          flat.push({
            key: poTrackKey(sn, sku),
            sn,
            sku,
            code,
            sortNum,
            shortNum,
            cnName,
            picUrl,
            seasonId: season.id,
            seasonName: season.name,
            principal,
            orderDate,
            purchaseSignTime,
            finishTime,
            status,
            statusText,
            qty,
            arrived,
            wait: waitQty,
            erpEta,
            erpSupplier,
            buyer,
            wh: String(item.ware_house_name || wh || '国内仓'),
            overdueDays,
            remark,
          });
        }
      }

      const keys = new Set(flat.map(o=>o.key));
      if (keys.size!==flat.length) throw Error('采购单明细重复，请核对单号及 SKU');
      const old = db.cache.orders;
      const absent = old.filter(o=>!keys.has(o.key));
      const missing = absent.filter(o=>!o.missingSince);
      if (old.length && (!flat.length || missing.length>old.length*0.25))
        throw Error('领星订单数量异常下降，已保留原数据，请检查前缀和接口完整性');
      const oldKeys = new Set(old.map(o=>o.key));
      // 1. Detect real ERP arrival deltas -> record batch history (for true bulk-cargo arrival date) + Feishu push!
      const STAGE_ZH = {
        ordered: '已下单',
        scheduling: '排单中',
        producing: '生产中',
        packing: '质检/包装',
        ready_ship: '待发货',
        shipped_cn: '已发国内仓',
        arrived: '已到货',
        closed: '已结单',
      };
      const nowIso = new Date().toISOString();
      const nowYmd = cnDay(Date.parse(nowIso));
      const snap = db.arrivalSnapshot;
      const newlyArrived = [];
      const deltaByKey = new Map();
      const nextByKey = { ...(snap.byKey || {}) };

      if (!db.arrivalHistory || typeof db.arrivalHistory !== 'object') db.arrivalHistory = {};
      if (!db.cache.poReceiveBySn || typeof db.cache.poReceiveBySn !== 'object') db.cache.poReceiveBySn = {};

      const pendingHistory = {};
      const receipts = {...db.cache.poReceiveBySn};
      for (const o of flat) {
        const prev = snap.byKey[o.key];
        if (snap.initialized && (typeof prev==='number' || !oldKeys.has(o.key)) && o.arrived > (prev||0)) {
          const delta = o.arrived - (prev||0);
          newlyArrived.push({ ...o, delta });
          deltaByKey.set(o.key, delta);
          const hist = [...(db.arrivalHistory[o.key] || [])];
          hist.push({ time: nowIso, date: nowYmd, delta, totalArrived: o.arrived });
          pendingHistory[o.key] = hist;
        }
        nextByKey[o.key] = o.arrived;
      }

      // 2. Lazily fetch Lingxing purchase_order_detail.receive[] for arrived POs missing sign/finish timestamps
      //    (cached permanently in db.cache.poReceiveBySn so historical POs are only fetched once!)
      const needDetailSns = [];
      const seenNeed = new Set();
      for (const o of flat) {
        if (Number(o.arrived || 0) <= 0) continue;
        if (seenNeed.has(o.sn)) continue;
        const cachedRec = db.cache.poReceiveBySn[o.sn];
        const hasNewInbound = deltaByKey.has(o.key);
        const missingErpTs = !o.purchaseSignTime && !o.finishTime;
        if (hasNewInbound || (missingErpTs && !Array.isArray(cachedRec))) {
          seenNeed.add(o.sn);
          needDetailSns.push(o.sn);
        }
      }
      for (const sn of needDetailSns.slice(0, 25)) {
        try {
          await wait(160);
          const detail = await this.client.action('purchase_order_detail', { order_sn: sn });
          const rec = Array.isArray(detail?.receive)
            ? detail.receive.map((t) => String(t || '').trim()).filter(Boolean).sort()
            : [];
          receipts[sn] = rec;
        } catch (err) {
          console.warn(`[syncPO:detail] ${sn} skipped:`, err.message);
        }
      }

      if (loadDb()!==db) throw Error('同步期间数据库已重载');
      let autoStageUpdated = 0;
      batch(()=>{
        db.cache.poReceiveBySn = receipts;
        Object.assign(db.arrivalHistory,pendingHistory);
        // 3. Resolve & permanently save bulk-cargo inbound arrival time + auto-promote stages!

        for (const o of flat) {
          const arrived = Number(o.arrived || 0);
          const waitQty = Number(o.wait || 0);
          const previous = snap.byKey[o.key];
          const audit = changes=>db.auditLog.unshift({key:o.key,sn:o.sn,sku:o.sku,time:nowIso,actor:'领星',changes});
          if (!oldKeys.has(o.key)) audit('首次同步采购单 · 下单 '+o.qty+' 件，已到 '+arrived+' 件');
          if (previous!=null && previous!==arrived) audit('入库数量 '+previous+' → '+arrived+' 件');
          const rec = db.poTrack[o.key] ||= {};
          if (!rec.firstEta && (rec.eta || o.erpEta)) rec.firstEta = rec.eta || o.erpEta;
          if (previous>arrived || (rec.closedByErp && waitQty>0)) {
            rec.review = '实收回退或重新待到，请核对';
            rec.lastArrivedAck = arrived;
            rec.updatedAt = nowIso;
            rec.updatedBy = '领星数量复核';
            if (rec.closedByErp || rec.stage==='arrived') {
              rec.stage = arrived ? 'arrived' : 'ordered';
              rec.closedByErp = false;
            }
            if (!rec.arrivedAtManual) {
              rec.arrivedAt = rec.arrivedTimeFull = rec.arrivedAtSource = '';
            }
            if (db.arrivalHistory[o.key]) db.arrivalHistory[o.key]=[];
            delete db.cache.poReceiveBySn[o.sn];
            rec.ninetyAt = rec.fullAt = '';
          }
          if (arrived <= 0) continue;
          if (!rec.firstAt) rec.firstAt = db.arrivalHistory[o.key]?.[0]?.date || o.purchaseSignTime?.slice(0,10) || '';
          if (arrived>=o.qty*0.9 && !rec.ninetyAt && deltaByKey.has(o.key)) rec.ninetyAt=nowYmd;
          if (waitQty===0 && !rec.fullAt) rec.fullAt = o.finishTime?.slice(0,10) || (deltaByKey.has(o.key)?nowYmd:'');

          const tr = db.poTrack[o.key] || null;
          const curStage = (tr && tr.stage) ? tr.stage : '';
          const batches = Array.isArray(db.arrivalHistory[o.key]) ? db.arrivalHistory[o.key] : [];
          const receiveTimes = Array.isArray(db.cache.poReceiveBySn[o.sn]) ? db.cache.poReceiveBySn[o.sn] : [];
          const bulkInfo = this.resolveBulkArrivalInfo(o, tr, batches, receiveTimes);

          // Permanently persist bulk-cargo arrival timestamp into db.poTrack (never overwrites manual edit!)
          let trackDirty = false;
          const nextTr = { ...(tr || {}) };
          if (!nextTr.arrivedAtManual && bulkInfo.arrivedAt) {
            const bulkChanged = bulkInfo.arrivedAt !== (nextTr.arrivedAt || '')
              || (bulkInfo.arrivedTimeFull && bulkInfo.arrivedTimeFull !== (nextTr.arrivedTimeFull || ''));
            if (bulkChanged) {
              nextTr.arrivedAt = bulkInfo.arrivedAt;
              nextTr.arrivedTimeFull = bulkInfo.arrivedTimeFull;
              nextTr.arrivedAtSource = bulkInfo.arrivedAtSource;
              trackDirty = true;
            }
          }

          // Auto-promote stage:
          // - wait === 0 (fully arrived): move into 'closed' (已结单 · 全部已到货) so ALL arrived orders live in 已结单!
          // - wait >= 5 (partial arrival): auto-update non-arrived/non-closed stage to 'arrived' (✅ 已到货)!
          const delta = deltaByKey.get(o.key) || 0;
          const hasNewInbound = delta > 0;
          const hasUnackedArrival = arrived > Number(tr?.lastArrivedAck ?? 0);

          if (waitQty === 0) {
            if (curStage !== 'closed') {
              nextTr.stage = 'closed';
              nextTr.closedByErp = true;
              nextTr.lastArrivedAck = arrived;
              nextTr.updatedBy = '领星入库自动归档';
              nextTr.updatedAt = nowIso;
              trackDirty = true;
              if (curStage || hasNewInbound) {
                const prevLabel = STAGE_ZH[curStage] || '已下单';
                const detail = delta > 0
                  ? `领星新入库 +${delta} 件，全部到货 ${arrived}/${o.qty} 件`
                  : `领星全部入库 ${arrived}/${o.qty} 件`;
                db.auditLog.unshift({
                  time: nowIso,
                  actor: '领星入库自动归档',
                  key: o.key,
                  sn: o.sn,
                  sku: o.sku,
                  changes: `状态: ${prevLabel} -> 已结单·全部已到货（${detail}${nextTr.arrivedAt ? ` · 入库 ${nextTr.arrivedAt}` : ''}）`,
                });
                autoStageUpdated++;
              }
            }
          } else if (curStage !== 'arrived' && curStage !== 'closed') {
            const isAutoClosedLowWait = waitQty > 0 && waitQty < 5 && arrived > 0;
            if (!(!curStage && isAutoClosedLowWait) && (hasNewInbound || (curStage && hasUnackedArrival))) {
              nextTr.stage = 'arrived';
              nextTr.lastArrivedAck = arrived;
              nextTr.updatedBy = '领星入库自动更新';
              nextTr.updatedAt = nowIso;
              trackDirty = true;
              const prevLabel = STAGE_ZH[curStage] || '已下单';
              const detail = delta > 0
                ? `领星新入库 +${delta} 件，累计已到 ${arrived}/${o.qty} 件`
                : `领星已入库 ${arrived}/${o.qty} 件`;
              db.auditLog.unshift({
                time: nowIso,
                actor: '领星入库自动更新',
                key: o.key,
                sn: o.sn,
                sku: o.sku,
                changes: `状态: ${prevLabel} -> 已到货（${detail}${nextTr.arrivedAt ? ` · 入库 ${nextTr.arrivedAt}` : ''}）`,
              });
              autoStageUpdated++;
            }
          }

          if (trackDirty) {
            db.poTrack[o.key] = nextTr;
          }
        }


        db.arrivalSnapshot = { initialized: true, byKey: nextByKey };
        db.cache.orders = flat.concat(absent.map(o=>({...o,missingSince:o.missingSince||nowYmd})));
        db.sync.error = '';
        db.sync.absent = absent.length;
        if (triggerPush) queueArrival(newlyArrived);
        db.cache.poFetchedAtMs = Date.now();
      });
      this.lastError = '';

      if (triggerPush) await flushOutbox();
      return { ok: true, fromCache: false, count: flat.length, newlyArrived: newlyArrived.length, autoStageUpdated };
    } catch (err) {
      this.lastError = err.message || '同步失败';
      loadDb().sync.error = this.lastError;
      try { saveDb(); } catch { this.lastError = '数据库写入失败，请检查磁盘'; }
      console.error('[syncPurchaseOrders] failed:', this.lastError);
      return { ok: false, error: this.lastError };
      } finally {
        this.syncing = false;
        this.inflight = null;
      }
    })();
    this.inflight = run;
    return run;
  }

  resolveBulkArrivalInfo(o, tr, batches = [], receiveTimes = []) {
    if (tr && tr.arrivedAtManual && tr.arrivedAt) {
      return {
        arrivedAt: tr.arrivedAt,
        arrivedTimeFull: tr.arrivedTimeFull || tr.arrivedAt,
        arrivedAtSource: '手动标注',
      };
    }

    const lx = resolveLingxingArrivalInfo(o, batches, receiveTimes);

    // A later, larger receipt supersedes an earlier small batch. A manual override stays authoritative.
    if (lx.arrivedAt) return lx;
    if (batches.length && !tr?.arrivedAtManual && tr?.arrivedAtSource?.includes('大批货')) return lx;

    if (tr && tr.arrivedAt) {
      return {
        arrivedAt: tr.arrivedAt,
        arrivedTimeFull: tr.arrivedTimeFull || tr.arrivedAt,
        arrivedAtSource: tr.arrivedAtSource || '已保存入库时间',
      };
    }

    return { arrivedAt: '', arrivedTimeFull: '', arrivedAtSource: '' };
  }

  getBoardPayload(session) {
    const db = loadDb();
    const todayCn = todayCnYmd();
    const cacheKey = [todayCn,db.revision,this.syncing,this.lastError,this.backupDay,this.backupFailed,session.canEdit,session.name,session.role].join('|');
    if (this.payloadCache?.key===cacheKey && this.payloadCache.state===db)
      return this.payloadCache.value;

    // Build chronological supplier inheritance resolver:
    // Priority: 1) explicit on this PO+SKU (Feishu/manual/Excel) -> 2) ERP -> 3) sibling -> 4) earlier SKU -> 5) earlier model
    const allCachedOrders = Array.isArray(db.cache.orders) ? db.cache.orders : [];
    const orderByKey = new Map();
    for (const o of allCachedOrders) {
      if (o && o.key) orderByKey.set(o.key, o);
    }
    const supplierBySn = new Map();
    const supplierBySkuHist = new Map();
    const supplierByCodeHist = new Map();
    for (const [k, tr] of Object.entries(db.poTrack || {})) {
      const sup = String(tr?.supplier || '').trim();
      if (!sup) continue;
      const o = orderByKey.get(k) || null;
      const snUp = String(o?.sn || k.split('_')[0] || '').trim().toUpperCase();
      const skuUp = String(o?.sku || k.split('_').slice(1).join('_') || '').trim().toUpperCase();
      const codeUp = String(o?.code || extractModelInfo(skuUp).code || '').trim().toUpperCase();
      const orderDate = String(o?.orderDate || '').slice(0, 10);
      const updatedAt = String(tr?.updatedAt || '');
      if (snUp) {
        const prev = supplierBySn.get(snUp);
        if (!prev || updatedAt > prev.updatedAt) supplierBySn.set(snUp, { supplier: sup, updatedAt });
      }
      if (skuUp) {
        if (!supplierBySkuHist.has(skuUp)) supplierBySkuHist.set(skuUp, []);
        supplierBySkuHist.get(skuUp).push({ supplier: sup, orderDate, updatedAt });
      }
      if (codeUp && codeUp !== 'UNKNOWN') {
        if (!supplierByCodeHist.has(codeUp)) supplierByCodeHist.set(codeUp, []);
        supplierByCodeHist.get(codeUp).push({ supplier: sup, orderDate, updatedAt });
      }
    }
    const pickHistSupplier = (list, targetDate) => {
      if (!list || !list.length) return '';
      const cmpDesc = (a, b) => (b.orderDate || '').localeCompare(a.orderDate || '')
        || (b.updatedAt || '').localeCompare(a.updatedAt || '');
      if (targetDate) {
        const prior = list.filter((x) => x.orderDate && x.orderDate <= targetDate).sort(cmpDesc);
        if (prior.length) return prior[0].supplier;
      }
      if (targetDate) return '';
      const sorted = [...list].sort(cmpDesc);
      return sorted[0].supplier;
    };
    const resolveOrderSupplier = (o, tr) => {
      const explicit = String(tr?.supplier || '').trim();
      if (explicit) return { supplier: explicit, supplierInherited: false, supplierSource: 'explicit' };
      const erp = String(o?.erpSupplier || '').trim();
      if (erp && !/^\*+$/.test(erp)) return { supplier: erp, supplierInherited: false, supplierSource: 'erp' };
      const snUp = String(o?.sn || '').trim().toUpperCase();
      const sib = snUp ? supplierBySn.get(snUp) : null;
      if (sib && sib.supplier) return { supplier: sib.supplier, supplierInherited: true, supplierSource: 'po_sibling' };
      const targetDate = String(o?.orderDate || '').slice(0, 10);
      const skuUp = String(o?.sku || '').trim().toUpperCase();
      const fromSku = skuUp ? pickHistSupplier(supplierBySkuHist.get(skuUp), targetDate) : '';
      if (fromSku) return { supplier: fromSku, supplierInherited: true, supplierSource: 'sku_default' };
      const codeUp = String(o?.code || extractModelInfo(skuUp).code || '').trim().toUpperCase();
      const fromCode = (codeUp && codeUp !== 'UNKNOWN') ? pickHistSupplier(supplierByCodeHist.get(codeUp), targetDate) : '';
      if (fromCode) return { supplier: fromCode, supplierInherited: true, supplierSource: 'model_default' };
      return { supplier: '', supplierInherited: false, supplierSource: '' };
    };

    const orders = allCachedOrders
      .filter((o) => {
        // Keep ALL active pending orders AND ALL arrived / finished / closed orders!
        // Cancelled orders (status === -1) were already excluded during sync.
        const wait = Number(o.wait || 0);
        const arrived = Number(o.arrived || 0);
        const isFinished = Number(o.status) === 9 || /完结|已完成/.test(String(o.statusText || ''));
        const tr = db.poTrack[o.key] || null;
        if (wait > 0) return true;
        if (arrived > 0) return true;
        if (isFinished) return true;
        if (tr && tr.stage === 'closed') return true;
        return false;
      })
      .map((o) => {
        const tr = db.poTrack[o.key] || null;
        const wait = Number(o.wait || 0);
        const arrived = Number(o.arrived || 0);
        const isFinished = Number(o.status) === 9 || /完结|已完成/.test(String(o.statusText || ''));
        const isFullArrived = wait === 0 && arrived >= 5;
        const isAutoClosedFinished = wait === 0 && arrived < 5;
        const isAutoClosedLowWait = wait > 0 && wait < 5 && arrived > 0;


        // Every fully-arrived (wait === 0) or finished order ALWAYS belongs in 🏁 已结单!
        let stage;
        if (isFullArrived || isAutoClosedFinished) {
          stage = 'closed';
        } else if (tr && tr.stage) {
          stage = tr.stage;

        } else {
          stage = arrived > 0 ? 'arrived' : 'ordered';
        }

        let closeReason = '';
        let closeType = '';
        if (stage === 'closed') {
          if (isFullArrived) { closeReason = '全部已到货'; closeType = 'full_arrived'; }
          else if (isAutoClosedFinished) { closeReason = '已完结·实到<5件'; closeType = 'low_arrived'; }
          else if (isAutoClosedLowWait) { closeReason = '待到<5件·自动结单'; closeType = 'low_wait'; }
          else { closeReason = '手动结单'; closeType = 'manual'; }
        }

        const batches = Array.isArray(db.arrivalHistory?.[o.key]) ? db.arrivalHistory[o.key] : [];
        const receiveTimes = Array.isArray(db.cache.poReceiveBySn?.[o.sn]) ? db.cache.poReceiveBySn[o.sn] : [];
        const lxInfo = resolveLingxingArrivalInfo(o, batches, receiveTimes);
        const bulkInfo = this.resolveBulkArrivalInfo(o, tr, batches, receiveTimes);
        const recentLxArrived = isRecentLingxingArrived({ arrived, lxArrivedAt: lxInfo.arrivedAt }, todayCn, 2);

        const sea = detectSeason(o.cnName || '');
        const supInfo = resolveOrderSupplier(o, tr);
        const { remark, ...publicOrder } = o;
        return {
          ...publicOrder,
          firstAt:tr?.firstAt || '', ninetyAt:tr?.ninetyAt || '', fullAt:tr?.fullAt || '',
          firstEta:tr?.firstEta || '', delays:tr?.delays || 0, review:tr?.review || '',
          supplier: supInfo.supplier,
          supplierInherited: supInfo.supplierInherited,
          supplierSource: supInfo.supplierSource,
          seasonId: sea.id,
          seasonName: sea.name,
          stage,
          closeReason,
          closeType,
          isFinished,
          arrivedAt: bulkInfo.arrivedAt,
          arrivedTimeFull: bulkInfo.arrivedTimeFull,
          arrivedAtSource: bulkInfo.arrivedAtSource,
          lxArrivedAt: lxInfo.arrivedAt,
          lxArrivedTimeFull: lxInfo.arrivedTimeFull,
          lxArrivedSource: lxInfo.arrivedAtSource,
          recentLxArrived,
          receiveTimes,
          arrivalBatches: batches,
          eta: (tr && tr.eta != null) ? tr.eta : (o.erpEta || ''),
          note: session.canEdit ? tr?.note || '' : '',
          remark: session.canEdit ? remark || '' : '',
          updatedBy: (tr && tr.updatedBy) || '',
          updatedAt: (tr && tr.updatedAt) || '',
          isManual: Boolean(tr && (tr.stage || tr.eta || tr.note || tr.arrivedAtManual)),
        };
      })
      .sort((a, b) => (a.orderDate || '9999-99-99').localeCompare(b.orderDate || '9999-99-99') || a.sn.localeCompare(b.sn));

    const value = {
      appVersion: '2.0.0',
      revision:db.revision, lastAttempt:db.sync.attempt || '', missing:db.sync.absent || 0,
      pendingPush:Object.keys(db.outbox).length, failedPush:Object.values(db.outbox).filter(j=>j.attempts>=6).length,
      backupDay: this.backupDay || '', backupFailed:Boolean(this.backupFailed),
      configured:this.client.isConfigured(),
      baseDate: todayCn,
      lastSyncAt: db.cache.poFetchedAtMs ? new Date(db.cache.poFetchedAtMs).toISOString() : '',
      syncing: this.syncing,
      lastError: this.lastError,
      feishuConfigured: isFeishuConfigured(),
      priceHidden: true,
      session: {
        role: session.role,
        name: session.name,
        canEdit: Boolean(session.canEdit),
        canView: Boolean(session.canView),
      },
      seasons: SEASON_META,
      orders,
      totalAllOrders: (db.cache.orders || []).length,
    };
    this.payloadCache = {key:cacheKey,state:db,value};
    return value;
  }
}

export function todayCnYmd() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function resolveLingxingArrivalInfo(o, batches = [], receiveTimes = []) {
  const arrived = Number(o?.arrived || 0);
  if (arrived <= 0) {
    return { arrivedAt: '', arrivedTimeFull: '', arrivedAtSource: '' };
  }
  const qty = Number(o?.qty || 0);

  // Priority 1: Live-captured batch history -> pick the LARGEST bulk cargo batch (ignore tiny 1~4 pc sample/tail!)
  if (Array.isArray(batches) && batches.length > 0) {
    const bulkThreshold = Math.max(5, Math.round(qty * 0.3));
    const bulkBatches = batches.filter((b) => Number(b.delta || 0) >= bulkThreshold);
    const pool = bulkBatches.length ? bulkBatches : (arrived>=bulkThreshold && batches.reduce((n,b)=>n+b.delta,0)>=arrived ? batches : []);
    let best = pool[0];
    for (const b of pool) {
      if (Number(b.delta || 0) > Number(best.delta || 0)) best = b;
    }
    if (best && (best.date || best.time)) {
      const ymd = best.time ? cnDay(Date.parse(best.time)) : best.date;
      const full = best.time ? cnTime(Date.parse(best.time)) : ymd;
      return {
        arrivedAt: ymd,
        arrivedTimeFull: full,
        arrivedAtSource: `领星大批货入库 (+${best.delta}件)`,
      };
    }
  }

  // Priority 2: Lingxing purchase_order_detail.receive[] timestamps
  if (!batches.length && Array.isArray(receiveTimes) && receiveTimes.length > 0) {
    const latest = String(receiveTimes[receiveTimes.length - 1] || '').trim();
    if (latest) {
      return {
        arrivedAt: latest.slice(0, 10),
        arrivedTimeFull: latest.slice(0, 16),
        arrivedAtSource: receiveTimes.length > 1 ? `领星入库记录(共${receiveTimes.length}批)` : '领星入库记录',
      };
    }
  }

  // Priority 3: Lingxing purchase_order_page_list purchase_sign_time / finish_time
  if (arrived > 0 && !batches.length) {
    const sign = String(o?.purchaseSignTime || '').trim();
    if (sign) {
      return {
        arrivedAt: sign.slice(0, 10),
        arrivedTimeFull: sign.slice(0, 16),
        arrivedAtSource: '领星签收入库',
      };
    }
    const fin = String(o?.finishTime || '').trim();
    if (fin) {
      return {
        arrivedAt: fin.slice(0, 10),
        arrivedTimeFull: fin.slice(0, 16),
        arrivedAtSource: '领星完结入库',
      };
    }
  }

  return { arrivedAt: '', arrivedTimeFull: '', arrivedAtSource: '' };
}

export function isRecentLingxingArrived(o, baseDateYmd = todayCnYmd(), days = 2) {
  if (!o || Number(o.arrived || 0) <= 0) return false;
  const lxDate = String(o.lxArrivedAt || '').slice(0, 10);
  if (!lxDate) return false;
  const todayMs = new Date(`${baseDateYmd}T00:00:00Z`).getTime();
  const arrMs = new Date(`${lxDate}T00:00:00Z`).getTime();
  if (Number.isNaN(todayMs) || Number.isNaN(arrMs)) return false;
  const diff = Math.round((todayMs - arrMs) / 86400000);
  return diff >= 0 && diff <= days;
}
