import crypto from 'node:crypto';
import { appendPushLog } from './store.mjs';

export function isFeishuConfigured() {
  return Boolean(String(process.env.FEISHU_WEBHOOK_URL || '').trim());
}

export function shouldPushManualStage() {
  return String(process.env.FEISHU_PUSH_ON_MANUAL_STAGE || 'true').toLowerCase() !== 'false';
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

// STRICTLY ZERO PRICE / COST / AMOUNT FIELDS IN ALL FEISHU MESSAGES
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
        title: { tag: 'plain_text', content: `📦 采购到货通知（实收入库 +${totalDelta} 件 / ${items.length} 笔）` },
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
    title: `实收入库 +${totalDelta}件 (${items.length}笔)`,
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
          content: `飞书群机器人已连通！\n• 触发人：**${actor}**\n• 后续当领星检测采购单新增入库到货，或采购将订单推进至「待发货 / 已发国内仓 / 已到货」时，将自动推送通知到本群。\n• 全程**严格隐藏采购单价与金额**。`,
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
