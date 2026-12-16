import { LingxingMcpClient } from './mcpClient.mjs';
import { loadDb, saveDb, poTrackKey } from './store.mjs';
import { sendArrivalCard, isFeishuConfigured } from './feishu.mjs';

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
    this.lastError = '';
  }

  getPrefixes() {
    const raw = String(process.env.SKU_PREFIXES || 'HM,IG100');
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }

  async refreshMetaIfNeeded(force = false) {
    const db = loadDb();
    const ageMs = Date.now() - Number(db.cache.metaFetchedAtMs || 0);
    if (!force && ageMs < 12 * 3600 * 1000 && Object.keys(db.cache.picByModel || {}).length > 0) {
      return;
    }

    const picBySku = { ...(db.cache.picBySku || {}) };
    const picByModel = { ...(db.cache.picByModel || {}) };
    const nameBySku = { ...(db.cache.nameBySku || {}) };
    const nameByModel = { ...(db.cache.nameByModel || {}) };
    const ownerByModel = { ...(db.cache.ownerByModel || {}) };

    // 1. Pull ERP local products purely for gallery pic_url & Chinese product name (NO prices stored!)
    for (const prefix of this.getPrefixes()) {
      for (let offset = 0; offset < 1200; offset += 200) {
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
        for (let offset = 0; offset < 1200; offset += 200) {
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
      await this.refreshMetaIfNeeded(force);

      const bySn = new Map();
      for (const prefix of this.getPrefixes()) {
        for (let offset = 0; offset < 1200; offset += 200) {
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
              list = Array.isArray(res) ? res : (Array.isArray(res?.list) ? res.list : (Array.isArray(res?.data) ? res.data : []));
              break;
            } catch (err) {
              console.warn(`[syncPO] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
              if (attempt === 1) list = [];
            }
          }
          if (!list || !list.length) break;
          for (const po of list) {
            if (!po || !po.order_sn || Number(po.status) === -1) continue;
            if (!bySn.has(po.order_sn)) bySn.set(po.order_sn, po);
          }
          if (list.length < 200) break;
        }
      }

      // Flatten strictly WITHOUT any price / cost / amount fields!
      const flat = [];
      for (const po of bySn.values()) {
        const sn = String(po.order_sn || '').trim();
        const orderDate = String(po.order_time || po.create_time || '').slice(0, 10);
        const status = Number(po.status ?? 0);
        const statusText = String(po.status_text || (status === 2 ? '待到货' : status === 9 ? '已完成' : '采购中'));
        const buyer = String(po.opt_realname || po.create_realname || '').trim();
        const wh = String(po.ware_house_name || '国内仓').trim();
        const overdueDays = Math.max(0, Math.round(Number(po.overdue_days || 0)));
        const poRemark = String(po.remark || '').trim();
        const items = Array.isArray(po.item_list) ? po.item_list : [];

        for (const item of items) {
          const sku = String(item.sku || '').trim();
          const skuUp = sku.toUpperCase();
          if (!skuUp) continue;
          const { code, sortNum, shortNum } = extractModelInfo(skuUp);
          const qty = Math.round(Number(item.quantity_real || item.quantity_plan || 0));
          const arrived = Math.round(Number(item.quantity_entry || 0));
          const waitQty = Math.max(0, Math.round(Number(item.quantity_receive != null ? item.quantity_receive : qty - arrived)));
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
            status,
            statusText,
            qty,
            arrived,
            wait: waitQty,
            erpEta,
            buyer,
            wh: String(item.ware_house_name || wh || '国内仓'),
            overdueDays,
            remark,
          });
        }
      }

      // Detect real ERP arrival deltas -> auto-push to Feishu AND auto-update stage to 'arrived'!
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
      const snap = db.arrivalSnapshot;
      const newlyArrived = [];
      const deltaByKey = new Map();
      const nextByKey = { ...(snap.byKey || {}) };

      for (const o of flat) {
        const prev = snap.byKey[o.key];
        if (snap.initialized && typeof prev === 'number' && o.arrived > prev) {
          const delta = o.arrived - prev;
          newlyArrived.push({ ...o, delta });
          deltaByKey.set(o.key, delta);
        }
        nextByKey[o.key] = o.arrived;
      }

      // Auto-update panel stage to 'arrived' whenever Lingxing records inbound arrival and current stage is not 'arrived'/'closed'
      const nowIso = new Date().toISOString();
      let autoStageUpdated = 0;
      for (const o of flat) {
        if (Number(o.arrived || 0) <= 0) continue;
        const tr = db.poTrack[o.key] || null;
        const curStage = (tr && tr.stage) ? tr.stage : '';
        if (curStage === 'arrived' || curStage === 'closed') continue;

        const isAutoClosedLowWait = Number(o.wait || 0) > 0 && Number(o.wait || 0) < 5 && Number(o.arrived || 0) > 0;
        if (!curStage && isAutoClosedLowWait) continue;

        const delta = deltaByKey.get(o.key) || 0;
        const hasNewInbound = delta > 0;
        const hasUnackedArrival = Number(o.arrived || 0) > Number(tr?.lastArrivedAck ?? 0);

        if (hasNewInbound || (curStage && hasUnackedArrival)) {
          db.poTrack[o.key] = {
            ...(tr || {}),
            stage: 'arrived',
            lastArrivedAck: Number(o.arrived || 0),
            updatedBy: '领星入库自动更新',
            updatedAt: nowIso,
          };
          const prevLabel = STAGE_ZH[curStage] || '已下单';
          const detail = delta > 0
            ? `领星新入库 +${delta} 件，累计已到 ${o.arrived}/${o.qty} 件`
            : `领星已入库 ${o.arrived}/${o.qty} 件`;
          db.auditLog.unshift({
            time: nowIso,
            actor: '领星入库自动更新',
            key: o.key,
            sn: o.sn,
            sku: o.sku,
            changes: `状态: ${prevLabel} -> 已到货（${detail}）`,
          });
          autoStageUpdated++;
        }
      }
      if (db.auditLog.length > 300) db.auditLog.length = 300;

      db.arrivalSnapshot = { initialized: true, byKey: nextByKey };
      db.cache.orders = flat;
      db.cache.poFetchedAtMs = Date.now();
      saveDb();
      this.lastError = '';

      if (triggerPush && newlyArrived.length > 0 && isFeishuConfigured()) {
        await sendArrivalCard(newlyArrived);
      }

      return { ok: true, fromCache: false, count: flat.length, newlyArrived: newlyArrived.length, autoStageUpdated };
    } catch (err) {
      this.lastError = err.message || String(err);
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

  getBoardPayload(session) {
    const db = loadDb();
    const orders = (db.cache.orders || [])
      .filter((o) => {
        const wait = Number(o.wait || 0);
        const arrived = Number(o.arrived || 0);
        const isFinished = Number(o.status) === 9 || /完结|已完成/.test(String(o.statusText || ''));
        const tr = db.poTrack[o.key] || null;
        if (wait > 0) return true;
        if (isFinished && arrived < 5) return true;
        if (tr && tr.stage === 'closed') return true;
        return false;
      })
      .map((o) => {
        const tr = db.poTrack[o.key] || null;
        const wait = Number(o.wait || 0);
        const arrived = Number(o.arrived || 0);
        const isFinished = Number(o.status) === 9 || /完结|已完成/.test(String(o.statusText || ''));
        const isAutoClosedFinished = isFinished && arrived < 5;
        const isAutoClosedLowWait = wait > 0 && wait < 5 && arrived > 0;
        const autoClose = isAutoClosedFinished || isAutoClosedLowWait;

        const stage = (tr && tr.stage)
          ? tr.stage
          : (autoClose ? 'closed' : (arrived > 0 ? 'arrived' : 'ordered'));
        let closeReason = '';
        if (stage === 'closed') {
          if (tr && tr.stage === 'closed') closeReason = '手动结单';
          else if (isAutoClosedFinished) closeReason = '已完结·实到<5件';
          else if (isAutoClosedLowWait) closeReason = '待到<5件·自动结单';
        }
        const sea = detectSeason(o.cnName || '');
        return {
          ...o,
          seasonId: sea.id,
          seasonName: sea.name,
          stage,
          closeReason,
          isFinished,
          eta: (tr && tr.eta != null) ? tr.eta : (o.erpEta || ''),
          note: (tr && tr.note) || '',
          updatedBy: (tr && tr.updatedBy) || '',
          updatedAt: (tr && tr.updatedAt) || '',
          isManual: Boolean(tr && (tr.stage || tr.eta || tr.note)),
        };
      })
      .sort((a, b) => (a.orderDate || '9999-99-99').localeCompare(b.orderDate || '9999-99-99') || a.sn.localeCompare(b.sn));

    return {
      appVersion: '1.2',
      baseDate: new Date().toISOString().slice(0, 10),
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
  }
}
