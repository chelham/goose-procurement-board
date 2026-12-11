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

// Ordered by operational urgency (closest to warehouse arrival first)
const SUMMARY_STAGE_ORDER = [
  { id: 'arrived',    title: '✅ 已到货（采购标记）', maxLines: 20 },
  { id: 'shipped_cn', title: '🛣️ 已发国内仓',        maxLines: 20 },
  { id: 'ready_ship', title: '🚚 待发货',            maxLines: 20 },
  { id: 'packing',    title: '📦 质检/包装',         maxLines: 15 },
  { id: 'producing',  title: '🏭 生产中',            maxLines: 15 },
  { id: 'scheduling', title: '📅 排单中',            maxLines: 15 },
  { id: 'ordered',    title: '📝 已下单（待排单）',   maxLines: 10 },
];

// STRICTLY ZERO PRICE / COST / AMOUNT FIELDS IN ALL FEISHU MESSAGES
export async function sendStatusSummaryCard({ orders = [], actor = '采购员', onlyTodayUpdated = false, baseDate = '' }) {
  const today = baseDate || new Date().toISOString().slice(0, 10);
  const totalCount = orders.length;
  const totalWait = orders.reduce((s, o) => s + Number(o.wait || 0), 0);

  if (totalCount === 0) {
    return { ok: false, detail: '当前筛选条件下没有可汇总推送的订单' };
  }

  // 1. Top overview summary line by status
  const byStage = new Map();
  for (const st of SUMMARY_STAGE_ORDER) byStage.set(st.id, []);
  const overdueEta = [];

  for (const o of orders) {
    const bucket = byStage.get(o.stage) || byStage.get('ordered');
    bucket.push(o);
    if (o.eta && o.eta < today && o.stage !== 'arrived') {
      overdueEta.push(o);
    }
  }

  const overviewBadges = SUMMARY_STAGE_ORDER
    .map((st) => {
      const list = byStage.get(st.id) || [];
      if (!list.length) return null;
      const qty = list.reduce((s, o) => s + Number(o.wait || 0), 0);
      return `${st.title}：**${list.length}单** (${qty}件)`;
    })
    .filter(Boolean);

  const elements = [
    {
      tag: 'markdown',
      content: `**总计：${totalCount} 单 · 待到货 ${totalWait.toLocaleString('en-US')} 件**（由 **${actor}** 汇总推送${onlyTodayUpdated ? ' · 仅含今日更新' : ''}）\n${overviewBadges.join(' ｜ ')}`,
    },
  ];

  // 2. Highlight overdue-ETA alert section if any
  if (overdueEta.length > 0) {
    const ovLines = overdueEta.slice(0, 10).map((o) => {
      const owner = o.principal && o.principal !== '未分配' ? `｜${o.principal}` : '';
      return `• **${o.code}** \`${o.sku}\`｜待到 **${o.wait}** 件｜原预计 **${o.eta}**（已超期）${owner}${o.note ? `｜${o.note}` : ''}`;
    });
    if (overdueEta.length > 10) ovLines.push(`… 另有 ${overdueEta.length - 10} 单已超预计到货日`);
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `⚠️ **已超预计到货提醒（${overdueEta.length} 单）**\n${ovLines.join('\n')}`,
    });
  }

  // 3. Grouped detail sections by status
  for (const st of SUMMARY_STAGE_ORDER) {
    const list = byStage.get(st.id) || [];
    if (!list.length) continue;
    const stQty = list.reduce((s, o) => s + Number(o.wait || 0), 0);
    const lines = list.slice(0, st.maxLines).map((o) => {
      const od = o.orderDate ? o.orderDate.slice(5) : '-';
      const eta = o.eta ? `｜预计 **${o.eta.slice(5)}**` : '';
      const owner = o.principal && o.principal !== '未分配' ? `｜${o.principal}` : '';
      const note = o.note ? `｜${o.note}` : '';
      return `• **${o.code}** \`${o.sku}\`（${od}下单）｜待到 **${o.wait}**/${o.qty}件${eta}${owner}${note}`;
    });
    if (list.length > st.maxLines) {
      lines.push(`… 其余 **${list.length - st.maxLines}** 单请打开内网采购看板查看`);
    }
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `**${st.title}（${list.length} 单 · ${stQty.toLocaleString('en-US')} 件）**\n${lines.join('\n')}`,
    });
  }

  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'note',
    elements: [
      { tag: 'plain_text', content: `公司采购物流跟进看板 · ${nowCnTime()} · 已隐藏全部价格` },
    ],
  });

  const card = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: overdueEta.length > 0 ? 'orange' : 'blue',
        title: {
          tag: 'plain_text',
          content: `📋 采购物流进度汇总（${totalCount} 单 · 待到 ${totalWait.toLocaleString('en-US')} 件）`,
        },
      },
      elements,
    },
  };

  return postToFeishu(card, {
    type: 'status_summary',
    title: `${actor} 汇总推送 ${totalCount}单 (${totalWait}件)`,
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
