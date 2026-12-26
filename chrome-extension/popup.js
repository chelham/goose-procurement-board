const $ = (id) => document.getElementById(id);

let currentRows = [];

function showFeedback(text, isErr) {
  const el = $('feedback');
  el.textContent = text;
  el.className = 'msg show ' + (isErr ? 'err' : 'ok');
}

function fmtClock(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 8);
  } catch {
    return '';
  }
}

function renderLastResult(r) {
  const box = $('lastBox');
  if (!r || !r.time) { box.style.display = 'none'; return; }
  box.style.display = 'flex';
  if (!r.ok) {
    box.textContent='同步失败 '+(r.error||'');
    return;
  }
  box.textContent = '匹配 '+r.matched+' · 更新 '+r.updated+' · 待核对 '+r.unmatched;
  for (const i of [...(r.unmatchedSamples||[]),...(r.updatedItems||[])].slice(0,8)) {
    const row = document.createElement('div');
    row.textContent = [i.sn,i.sku,i.reason||i.diff].join(' ');
    box.append(row);
  }
}

function saveSettings() {
  const boardUrl = $('boardUrl').value.trim().replace(/\/+$/, '') || 'http://localhost:3500';
  const passcode = $('passcode').value.trim();
  const autoPush = $('autoPush').checked;
  chrome.storage.local.set({ boardUrl, passcode, autoPush });
  return { boardUrl, passcode, autoPush };
}

function looksLikeDateCell(s) {
  return /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(String(s || '').trim());
}

function parseTsvText(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((l) => l.replace(/\r$/, '')).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const firstCols = lines[0].split('\t').map((h) => h.trim());
  const colIdx = (re) => firstCols.findIndex((h) => re.test(h.replace(/\s+/g, '')));

  const iSn = colIdx(/^(po号|po单号|采购单号|po)$/i);
  const iSku = colIdx(/^(spu|sku|商品编码|款号)$/i);
  const iSup = colIdx(/^(供应商|工厂|厂家|供应商简称|供应商名称|supplier)$/i);
  const iStage = colIdx(/^(生产进度|进度|回货进度|物流状态|状态)$/i);
  const iPlanShip = colIdx(/^(预计发货时间|预计发货日期|计划发货)$/i);
  const iActShip = colIdx(/^(实际发货日期|实际发货时间|发货日期)$/i);
  const iQty = colIdx(/^(发货数量|实发数量)$/i);
  const iEta = colIdx(/^(计划到货日期|计划到货时间|预计到货日期|预计到货时间|eta)$/i);
  const iRemark = colIdx(/^(备注|物流单号|跟进备注)$/i);

  // Feishu Ctrl+A -> Ctrl+C copies rows WITHOUT header in fixed column layout:
  // [0:订单编号, 1:供应商, 2:PO号, 3:SPU, 4:图片, 5:采购数量, 6:下单时间, 7:生产进度, 8:预计发货时间, 9:实际发货日期, 10:发货数量, 11:计划到货日期, ...]
  const hasHeader = iSn >= 0;
  const startRow = hasHeader ? 1 : 0;
  const rows = [];

  for (let r = startRow; r < lines.length; r++) {
    const cols = lines[r].split('\t').map((c) => c.trim());
    if (hasHeader) {
      const sn = cols[iSn] || '';
      const sku = iSku >= 0 ? (cols[iSku] || '') : '';
      if (!sn || !/^PO/i.test(sn)) continue;
      const shipQtyNum = iQty >= 0 ? Number(String(cols[iQty] || '').replace(/[^\d.-]/g, '')) : 0;
      rows.push({
        sn,
        sku,
        supplier: iSup >= 0 ? (cols[iSup] || '') : '',
        stageText: iStage >= 0 ? (cols[iStage] || '') : '',
        planShipDate: iPlanShip >= 0 ? (cols[iPlanShip] || '') : '',
        actualShipDate: iActShip >= 0 ? (cols[iActShip] || '') : '',
        shipQty: Number.isFinite(shipQtyNum) && shipQtyNum > 0 ? Math.round(shipQtyNum) : 0,
        eta: iEta >= 0 ? (cols[iEta] || '') : '',
        hasEtaCol: iEta >= 0,
        remark: iRemark >= 0 ? (cols[iRemark] || '') : '',
      });
    } else {
      const poIdx = cols.findIndex((c) => /^PO\d{6,}/i.test(c));
      if (poIdx < 0) continue;
      const sn = cols[poIdx];
      const skuCandidate = cols[poIdx + 1] || '';
      const sku = /^(HM|IG)\d{4,}/i.test(skuCandidate)
        ? skuCandidate
        : (cols.find((c) => /^(HM|IG)\d{4,}/i.test(c)) || '');

      // Standard Feishu 采购订单表 offsets relative to PO号 (poIdx):
      // -1: 供应商, +1: SPU, +2: 图片, +3: 采购数量, +4: 下单时间, +5: 生产进度, +6: 预计发货时间, +7: 实际发货日期, +8: 发货数量, +9: 计划到货日期
      const prevCell = poIdx >= 1 ? (cols[poIdx - 1] || '') : '';
      const supFromPrev = (prevCell && !/^\d+$/.test(prevCell) && !looksLikeDateCell(prevCell)) ? prevCell : '';
      const supplierCell = supFromPrev
        || (cols.find((c) => /^(YM|FK|SW|XHS|YF|YBH)\s*[（(].+[）)]$/i.test(c)) || '');
      const isStandardLayout = cols.length >= poIdx + 10;
      const stageCell = isStandardLayout
        ? (cols[poIdx + 5] || '')
        : (cols.find((c) => /(生产中|已经发货|已经签收|订单完结|排单|待发货|已到货)/.test(c)) || '');
      const planShipCell = isStandardLayout && looksLikeDateCell(cols[poIdx + 6]) ? cols[poIdx + 6] : '';
      const actShipCell = isStandardLayout && looksLikeDateCell(cols[poIdx + 7]) ? cols[poIdx + 7] : '';
      const rawShipQty = isStandardLayout ? Number(String(cols[poIdx + 8] || '').replace(/[^\d.-]/g, '')) : 0;
      const etaCell = isStandardLayout && looksLikeDateCell(cols[poIdx + 9]) ? cols[poIdx + 9] : '';

      rows.push({
        sn,
        sku,
        supplier: supplierCell,
        stageText: stageCell,
        planShipDate: planShipCell,
        actualShipDate: actShipCell,
        shipQty: Number.isFinite(rawShipQty) && rawShipQty > 0 ? Math.round(rawShipQty) : 0,
        eta: etaCell,
        hasEtaCol: isStandardLayout,
        remark: '',
      });
    }
  }
  return rows;
}

function refreshCaptureView() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    const isFeishu = tab && /feishu\.cn\/base\/|larksuite\.com\/base\//.test(tab.url || '');
    if (isFeishu) {
      chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_RECORDS' }, (resp) => {
        if (!chrome.runtime.lastError && resp && Array.isArray(resp.rows) && resp.rows.length > 0) {
          currentRows = resp.rows;
          $('capBadge').className = 'tag tag-ok';
          $('capBadge').textContent = `已捕获 ${resp.rows.length} 条`;
          const fn = (resp.fieldNames || []).slice(0, 8).join('、');
          $('capDetail').textContent = fn ? `已识别列：${fn}` : '已识别飞书采购订单记录，可直接推送';
          return;
        }
        fallbackLoadCachedCapture(isFeishu);
      });
    } else {
      fallbackLoadCachedCapture(false);
    }
  });
}

function fallbackLoadCachedCapture(isFeishuTab) {
  chrome.runtime.sendMessage({ type: 'GET_LATEST_CAPTURE' }, (resp) => {
    const cap = resp && resp.capture;
    if (cap && Array.isArray(cap.rows) && cap.rows.length > 0) {
      currentRows = cap.rows;
      $('capBadge').className = 'tag tag-ok';
      $('capBadge').textContent = `缓存 ${cap.rows.length} 条`;
      $('capDetail').textContent = `来自上次飞书页捕获 (${fmtClock(cap.capturedAt)})，可直接推送`;
    } else {
      currentRows = [];
      $('capBadge').className = 'tag tag-wn';
      $('capBadge').textContent = isFeishuTab ? '请刷新当前页' : '未打开飞书表';
      $('capDetail').textContent = isFeishuTab
        ? '插件刚安装时请按 F5 刷新一次当前飞书多维表格，即可自动捕获全部记录（也可用下方剪贴板同步）'
        : '请先切到飞书「采购订单表」标签页并刷新，插件会自动捕获全部 PO 进度';
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  chrome.storage.local.get(
    { boardUrl: 'http://localhost:3500', passcode: '', autoPush: true, lastSyncResult: null },
    (cfg) => {
      $('boardUrl').value = cfg.boardUrl || 'http://localhost:3500';
      $('passcode').value = cfg.passcode || '';
      $('autoPush').checked = cfg.autoPush !== false;
      if (cfg.lastSyncResult) renderLastResult(cfg.lastSyncResult);
    }
  );

  ['boardUrl', 'passcode', 'autoPush'].forEach((id) => {
    $(id).addEventListener('change', saveSettings);
  });

  $('btnPing').addEventListener('click', async () => {
    const cfg = saveSettings();
    try {
      const url=new URL(cfg.boardUrl);
      if (!(await chrome.permissions.request({origins:[url.protocol+'//'+url.hostname+'/*']})))
        return showFeedback('未授权此站点',true);
    } catch { return showFeedback('请检查地址并允许访问目标站点',true); }
    $('btnPing').disabled = true;
    $('btnPing').textContent = '测试中...';
    chrome.runtime.sendMessage({ type: 'PING_BOARD', cfg }, (res) => {
      $('btnPing').disabled = false;
      $('btnPing').textContent = '🔔 测试连通';
      if (!res || !res.ok) {
        showFeedback(res?.error || '连接失败', true);
      } else if (!res.authOk) {
        showFeedback('已连通看板，但采购编辑口令不正确，请核对 .env 中的 BUYER_TOKENS', true);
      } else {
        showFeedback(`✅ 连通成功！口令验证通过，看板当前共有 ${res.cachedOrders} 笔采购单`, false);
      }
    });
  });

  $('btnPush').addEventListener('click', () => {
    saveSettings();
    if (!currentRows.length) {
      showFeedback('暂未捕获到记录：请先在飞书多维表格按 F5 刷新一次，或使用下方「粘贴同步」', true);
      return;
    }
    $('btnPush').disabled = true;
    $('btnPush').textContent = '⏳ 正在推送...';
    chrome.runtime.sendMessage({ type: 'PUSH_RECORDS', rows: currentRows, reason: '手动推送' }, (res) => {
      $('btnPush').disabled = false;
      $('btnPush').textContent = '🚀 立即推送到采购看板';
      if (!res || !res.ok) {
        showFeedback('同步失败：' + (res?.error || '未知错误'), true);
      } else {
        showFeedback(`✅ 同步完成：匹配 ${res.matched} 笔，更新 ${res.updated} 笔，无变化 ${res.unchanged} 笔`, false);
        renderLastResult(res);
      }
    });
  });

  $('btnPasteSync').addEventListener('click', () => {
    saveSettings();
    const raw = $('pasteBox').value;
    const rows = parseTsvText(raw);
    if (!rows.length) {
      showFeedback('未解析到有效的 PO 号记录，请确认已在飞书表格中按 Ctrl+A、Ctrl+C 复制', true);
      return;
    }
    $('btnPasteSync').disabled = true;
    $('btnPasteSync').textContent = `⏳ 正在推送 ${rows.length} 条...`;
    chrome.runtime.sendMessage({ type: 'PUSH_RECORDS', rows, reason: '剪贴板同步' }, (res) => {
      $('btnPasteSync').disabled = false;
      $('btnPasteSync').textContent = '📋 解析粘贴内容并推送看板';
      if (!res || !res.ok) {
        showFeedback('同步失败：' + (res?.error || '未知错误'), true);
      } else {
        showFeedback(`✅ 剪贴板同步完成：解析 ${rows.length} 条，匹配 ${res.matched} 笔，更新 ${res.updated} 笔`, false);
        renderLastResult(res);
      }
    });
  });

  refreshCaptureView();
});
