import crypto from 'node:crypto';
import { appendPushLog } from './store.mjs';

export function isFeishuConfigured() {
  return Boolean(String(process.env.FEISHU_WEBHOOK_URL || '').trim());
}

// Default false: buyers batch-edit on the board and click "一键汇总推飞书" instead of spamming per edit
export function shouldPushManualStage() {
  return String(process.env.FEISHU_PUSH_ON_MANUAL_STAGE || 'false').toLowerCase() === 'true';
}

function buildSignPayload() {
  const secret = String(process.env.FEISHU_WEBHOOK_SECRET || '').trim();
  if (!secret) return {};
  const timestamp = String(Math.floor(Date.now() / 1000));
  const stringToSign = `${timestamp}\n${secret}`;
  const sign = crypto.createHmac('sha256', stringToSign).update('').digest('base64');
  return { timestamp, sign };
}

async function postToFeishu(body, meta) {
  const url = String(process.env.FEISHU_WEBHOOK_URL || '').trim();
  if (!url) {
    return { ok: false, skipped: true, detail: '未配置 FEISHU_WEBHOOK_URL' };
  }
  const payload = { ...buildSignPayload(), ...body };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // plain text
    }
    const ok = res.ok && (!json || json.code === 0 || json.StatusCode === 0);
    const detail = ok ? '推送成功' : `HTTP ${res.status}: ${text.slice(0, 160)}`;
    appendPushLog({ type: meta.type, title: meta.title, ok, detail });
    return { ok, detail };
  } catch (err) {
    const detail = err.message || String(err);
    appendPushLog({ type: meta.type, title: meta.title, ok: false, detail });
    return { ok: false, detail };
  }
}

function nowCnTime() {
  return new Date().toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' });
}

// ONLY push orders that are Recent Lingxing Arrived (2d), Arrived, or Shipped-to-CN (zero noise from earlier factory stages!)
const SUMMARY_GROUPS = [
  { id: 'lx_arrived_recent', title: '📦 近2天领星已到货', maxLines: 40 },
  { id: 'arrived',           title: '✅ 已到货（采购/飞书）', maxLines: 30 },
  { id: 'shipped_cn',        title: '🛣️ 已发国内仓', maxLines: 30 },
];

function classifyPushGroup(o) {
  if (o.recentLxArrived) return 'lx_arrived_recent';
  if (o.stage === 'arrived') return 'arrived';
  if (o.stage === 'shipped_cn') return 'shipped_cn';
  return '';
}

function pushOrderQty(o) {
  if (o.recentLxArrived) return Number(o.arrived || 0);
  if (o.stage === 'arrived' && Number(o.wait || 0) === 0) return Number(o.arrived || o.qty || 0);
  return Number(o.wait || 0);
}

// STRICTLY ZERO PRICE / COST / AMOUNT FIELDS IN ALL FEISHU MESSAGES
export async function sendStatusSummaryCard({ orders = [], actor = '采购员', onlyTodayUpdated = false, baseDate = '' }) {
  const today = baseDate || new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const eligible = (orders || []).filter((o) => Boolean(classifyPushGroup(o)));
  const totalCount = eligible.length;
  const totalPieces = eligible.reduce((s, o) => s + pushOrderQty(o), 0);

  if (totalCount === 0) {
    return { ok: false, detail: '当前没有勾选可推送的订单（已发国内仓 / 已到货 / 近2天领星已到货）' };
  }

  const byGroup = new Map();
  for (const g of SUMMARY_GROUPS) byGroup.set(g.id, []);
  const overdueEta = [];

  for (const o of eligible) {
    const gid = classifyPushGroup(o);
    if (gid && byGroup.has(gid)) byGroup.get(gid).push(o);
    if (o.eta && o.eta < today && gid === 'shipped_cn') {
      overdueEta.push(o);
    }
  }

  const overviewBadges = SUMMARY_GROUPS
    .map((g) => {
      const list = byGroup.get(g.id) || [];
      if (!list.length) return null;
      const qty = list.reduce((s, o) => s + pushOrderQty(o), 0);
      return `${g.title}：**${list.length}单** (${qty.toLocaleString('en-US')}件)`;
    })
    .filter(Boolean);

  const elements = [
    {
      tag: 'markdown',
      content: `**本次汇总：${totalCount} 单 · 涉及 ${totalPieces.toLocaleString('en-US')} 件**（由 **${actor}** 推送${onlyTodayUpdated ? ' · 仅含今日更新' : ''}）\n${overviewBadges.join(' ｜ ')}`,
    },
  ];

  if (overdueEta.length > 0) {
    const ovLines = overdueEta.slice(0, 10).map((o) => {
      const owner = o.principal && o.principal !== '未分配' ? `｜${o.principal}` : '';
      return `• **${o.code}** \`${o.sku}\`｜待入 **${o.wait}** 件｜原预计 **${o.eta}**（已超期）${owner}${o.note ? `｜${o.note}` : ''}`;
    });
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `⚠️ **在途超预计到货提醒（${overdueEta.length} 单）**\n${ovLines.join('\n')}`,
    });
  }

  for (const g of SUMMARY_GROUPS) {
    const list = byGroup.get(g.id) || [];
    if (!list.length) continue;
    const stQty = list.reduce((s, o) => s + pushOrderQty(o), 0);
    const lines = list.slice(0, g.maxLines).map((o) => {
      const od = o.orderDate ? o.orderDate.slice(5) : '-';
      const owner = o.principal && o.principal !== '未分配' ? `｜运营:${o.principal}` : '';
      if (g.id === 'lx_arrived_recent') {
        const arrT = (o.lxArrivedTimeFull || o.lxArrivedAt || o.arrivedAt || '').slice(5);
        const remTxt = Number(o.wait || 0) === 0 ? '**已全到 ✅**' : `余待到 **${o.wait}** 件`;
        return `• **${o.code}** \`${o.sku}\`（\`${o.sn}\` · ${od}下单）｜实到 **${o.arrived}**/${o.qty}件（${remTxt}）${arrT ? `｜入库 **${arrT}**` : ''}${owner}`;
      }
      const eta = o.eta ? `｜预计 **${o.eta.slice(5)}**` : '';
      const note = o.note ? `｜${o.note}` : '';
      return `• **${o.code}** \`${o.sku}\`（\`${o.sn}\` · ${od}下单）｜**${o.wait}**/${o.qty}件${eta}${owner}${note}`;
    });
    if (list.length > g.maxLines) {
      lines.push(`… 其余 **${list.length - g.maxLines}** 单请打开内网采购看板查看`);
    }
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `**${g.title}（${list.length} 单 · ${stQty.toLocaleString('en-US')} 件）**\n${lines.join('\n')}`,
    });
  }

  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'note',
    elements: [
      { tag: 'plain_text', content: `公司采购物流跟进看板 · ${nowCnTime()} · 仅推已发国内仓/已到货（已隐藏价格）` },
    ],
  });

  const arrivedCnt = (byGroup.get('lx_arrived_recent') || []).length + (byGroup.get('arrived') || []).length;
  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: arrivedCnt > 0 ? 'green' : 'blue',
        title: {
          tag: 'plain_text',
          content: `📦 采购发货/到货汇总（共 ${totalCount} 单 · ${totalPieces.toLocaleString('en-US')} 件）`,
        },
      },
      elements,
    },
  };

  return postToFeishu(card, {
    type: 'status_summary',
    title: `${actor} 推已发/已到 ${totalCount}单 (${totalPieces}件)`,
  });
}

// Batched automatic arrival card when Lingxing background sync detects new warehouse receiving
export async function sendArrivalCard(items = []) {
  if (!items.length) return { ok: false, skipped: true };
  const totalDelta = items.reduce((s, x) => s + Number(x.delta || 0), 0);
  const lines = items.slice(0, 15).map((x) => {
    const remTxt = x.wait > 0 ? `余待到 **${x.wait}** 件` : '**已全部到齐 ✅**';
    const ownerTxt = x.principal && x.principal !== '未分配' ? `｜运营：${x.principal}` : '';
    return `• **${x.code}** \`${x.sku}\`（${x.seasonName}）\n  单号：\`${x.sn}\`（${x.orderDate}下单）｜本次新到 **+${x.delta} 件**（累计 ${x.arrived}/${x.qty}，${remTxt}）｜仓库：${x.wh}${ownerTxt}`;
  });
  if (items.length > 15) {
    lines.push(`… 另有 ${items.length - 15} 笔到货明细，请打开采购物流看板查看`);
  }

  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: 'green',
        title: { tag: 'plain_text', content: `📦 采购到货汇总通知（领星实收入库 +${totalDelta} 件 / ${items.length} 笔）` },
      },
      elements: [
        { tag: 'markdown', content: lines.join('\n\n') },
        { tag: 'hr' },
        {
          tag: 'note',
          elements: [
            { tag: 'plain_text', content: `领星入库自动检测 · ${nowCnTime()} · 仅含数量与交期（已隐藏价格）` },
          ],
        },
      ],
    },
  };
  return postToFeishu(card, {
    type: 'erp_arrival',
    title: `实收入库汇总 +${totalDelta}件 (${items.length}笔)`,
  });
}

export async function sendManualMilestoneCard({ order, stageLabel, actor, eta, note }) {
  const isArrived = stageLabel.includes('已到货');
  const ownerTxt = order.principal && order.principal !== '未分配' ? `｜运营：${order.principal}` : '';
  const etaTxt = eta ? `\n预计到货日：**${eta}**` : '';
  const noteTxt = note ? `\n跟单备注：${note}` : '';
  const content = [
    `**${order.code}** \`${order.sku}\`（${order.seasonName}）`,
    `中文品名：${order.cnName || '-'}`,
    `采购单号：\`${order.sn}\`（下单 ${order.orderDate}）｜仓库：${order.wh}${ownerTxt}`,
    `数量进度：待到 **${order.wait}** 件（已到 ${order.arrived} / 原采购 ${order.qty}）`,
    `最新状态：**${stageLabel}**（由 ${actor || '采购员'} 更新）${etaTxt}${noteTxt}`,
  ].join('\n');

  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: isArrived ? 'green' : 'blue',
        title: {
          tag: 'plain_text',
          content: isArrived ? `✅ 采购标记已到货：${order.code}` : `🚚 采购物流进展：${order.code} → ${stageLabel}`,
        },
      },
      elements: [
        { tag: 'markdown', content },
        { tag: 'hr' },
        {
          tag: 'note',
          elements: [
            { tag: 'plain_text', content: `公司采购物流跟进看板 · ${nowCnTime()} · 已隐藏价格` },
          ],
        },
      ],
    },
  };
  return postToFeishu(card, {
    type: 'manual_stage',
    title: `${order.code} ${order.sn} -> ${stageLabel}`,
  });
}

export async function sendTestCard(actor = '管理员') {
  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: 'turquoise',
        title: { tag: 'plain_text', content: '🔔 采购物流跟进看板 · 飞书推送测试成功' },
      },
      elements: [
        {
          tag: 'markdown',
          content: `飞书群机器人已连通！\n• 触发人：**${actor}**\n• 采购每天在网页改完所有订单后，点击右上角 **「📨 一键汇总推飞书」**，即可按状况分组发出 1 条汇总卡片（不刷屏）。\n• 领星后台检测到实收入库新增时，也会自动合并推送到货汇总卡片。\n• 全程**严格隐藏采购单价与金额**。`,
        },
        {
          tag: 'note',
          elements: [{ tag: 'plain_text', content: `测试时间：${nowCnTime()}` }],
        },
      ],
    },
  };
  return postToFeishu(card, { type: 'test', title: '飞书测试推送' });
}

export async function sendWarehouseDailyCard({ summary = {}, latestSnapshot = null, anomalies = [], actor = '系统' }) {
  const elements = [
    {
      tag: 'markdown',
      content: [
        `**国内仓鹅服实时库存总览**（由 **${actor}** 推送）`,
        `• 实物总库存：**${Number(summary.totalPhysicalQty || 0).toLocaleString('en-US')}** 件（有库存 ${summary.inStockSkus || 0} 款）`,
        `• FBM 安全预留池：**${Number(summary.totalFbmReserveQty || 0).toLocaleString('en-US')}** 件 ｜ FBA 计划预占：**${Number(summary.totalFbaPlannedQty || 0).toLocaleString('en-US')}** 件 ｜ 可自由分配：**${Number(summary.totalFreeQty || 0).toLocaleString('en-US')}** 件`,
      ].join('\n'),
    },
  ];

  if (anomalies.length > 0) {
    const lines = anomalies.slice(0, 8).map((a) => `• 货件 \`${a.shipmentId}\`（${a.date} · ${a.shop}）：${(a.diffReasons || []).slice(0, 2).join('；')}`);
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `🚨 **待仓管复核的领星出库异常（${anomalies.length} 笔，已自动拦截未扣账）**\n${lines.join('\n')}`,
    });
  }

  if (latestSnapshot && Array.isArray(latestSnapshot.items) && latestSnapshot.items.length > 0) {
    const lines = latestSnapshot.items.slice(0, 12).map((x) => {
      const erpTxt = x.diffFromErp != null && x.diffFromErp !== 0 ? `｜ERP差 ${x.diffFromErp > 0 ? '+' : ''}${x.diffFromErp}` : '';
      return `• \`${x.sku}\`｜实发 **${x.fbaShippedQty}** 件 → 当地余留 **${x.remainingQty}** 件（FBM留 ${x.fbmReserveQty}）${erpTxt}`;
    });
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `📋 **最新余留库存快照（${latestSnapshot.date} · ${latestSnapshot.trigger}）**\n${lines.join('\n')}`,
    });
  }

  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'note',
    elements: [{ tag: 'plain_text', content: `鹅服国内仓 FBA/FBM 库存看板 · ${nowCnTime()} · 严格隐藏价格` }],
  });

  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: anomalies.length > 0 ? 'orange' : 'green',
        title: {
          tag: 'plain_text',
          content: anomalies.length > 0
            ? `⚠️ 国内仓余留库存 & 领星出库异常提醒（${anomalies.length} 笔待复核）`
            : `🏭 鹅服国内仓实时余留库存汇总（实物 ${Number(summary.totalPhysicalQty || 0).toLocaleString('en-US')} 件）`,
        },
      },
      elements,
    },
  };

  return postToFeishu(card, {
    type: 'warehouse_daily',
    title: `${actor} 推国内仓库存与异常 (${anomalies.length}异常)`,
  });
}
