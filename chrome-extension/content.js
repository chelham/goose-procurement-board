(function () {
  if (window.__GOOSE_BITABLE_CONTENT_READY__) return;
  window.__GOOSE_BITABLE_CONTENT_READY__ = true;

  let latestRows = [];
  let latestFields = [];
  let latestSig = '';
  let autoPushTimer = null;
  let lastAutoPushedSig = '';
  let badgeEl = null;
  let statusTextEl = null;
  let pushBtnEl = null;

  function computeSig(rows) {
    return rows.length + ':' + rows.map(function (r) {
      return [r.sn, r.sku, r.supplier || '', r.stageText, r.eta, r.actualShipDate, r.planShipDate, r.shipQty, r.remark].join('|');
    }).join('\n');
  }

  function ensureFloatingWidget() {
    if (badgeEl || !document.body) return;
    const box = document.createElement('div');
    box.id = 'goose-po-sync-pill';
    box.style.cssText = [
      'position:fixed', 'right:18px', 'bottom:18px', 'z-index:2147483640',
      'background:#FFFFFF', 'border:1px solid #C6DDD8', 'border-radius:999px',
      'box-shadow:0 6px 20px rgba(13,122,111,0.16)', 'padding:6px 10px 6px 13px',
      'display:flex', 'align-items:center', 'gap:8px',
      'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      'font-size:12px', 'color:#111317', 'line-height:1.2', 'user-select:none',
    ].join(';');

    const dot = document.createElement('span');
    dot.textContent = '🚚';
    dot.style.fontSize = '14px';

    const txt = document.createElement('span');
    txt.textContent = '等待飞书表格加载...';
    txt.style.cssText = 'font-weight:600;color:#1F2937;max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';

    const btn = document.createElement('button');
    btn.textContent = '推送看板';
    btn.style.cssText = [
      'background:#0D7A6F', 'color:#FFFFFF', 'border:none', 'border-radius:999px',
      'padding:4px 10px', 'font-size:11.5px', 'font-weight:700', 'cursor:pointer',
    ].join(';');
    btn.addEventListener('click', function () {
      if (!latestRows.length) {
        window.postMessage({ __GOOSE_BITABLE_CMD__: true, type: 'REQUEST_STATE' }, '*');
        setPillStatus('请刷新本页或用右上角插件「剪贴板同步」', '#B54708');
        return;
      }
      doPush('手动点击');
    });

    const hideBtn = document.createElement('button');
    hideBtn.textContent = '×';
    hideBtn.title = '隐藏浮标（仍可在浏览器右上角插件中操作）';
    hideBtn.style.cssText = 'background:transparent;border:none;color:#666F7F;font-size:15px;cursor:pointer;padding:0 3px;line-height:1';
    hideBtn.addEventListener('click', function () { box.style.display = 'none'; });

    box.appendChild(dot);
    box.appendChild(txt);
    box.appendChild(btn);
    box.appendChild(hideBtn);
    document.body.appendChild(box);
    badgeEl = box;
    statusTextEl = txt;
    pushBtnEl = btn;
  }

  function setPillStatus(text, color) {
    ensureFloatingWidget();
    if (statusTextEl) {
      statusTextEl.textContent = text;
      statusTextEl.style.color = color || '#1F2937';
    }
  }

  function doPush(reason) {
    if (!latestRows.length) return;
    ensureFloatingWidget();
    if (pushBtnEl) { pushBtnEl.disabled = true; pushBtnEl.textContent = '同步中...'; }
    setPillStatus('正在推送 ' + latestRows.length + ' 条到采购看板...', '#1D4ED8');

    const sentSig=latestSig;
    chrome.runtime.sendMessage(
      { type: 'PUSH_RECORDS', rows: latestRows, fieldNames: latestFields, reason: reason, tableUrl: location.href },
      function (resp) {
        if (pushBtnEl) { pushBtnEl.disabled = false; pushBtnEl.textContent = '推送看板'; }
        if (chrome.runtime.lastError || !resp) {
          setPillStatus('插件通信失败，请刷新页面重试', '#B42318');
          return;
        }
        if (!resp.ok) {
          setPillStatus('同步失败：' + (resp.error || '请检查看板地址与口令'), '#B42318');
          return;
        }
        lastAutoPushedSig = sentSig;
        if (resp.unmatched) {
          setPillStatus('已更新 '+resp.updated+' 笔 · '+resp.unmatched+' 条待核对，请打开插件', '#B54708');
          return;
        }
        const clk = new Date().toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 5);
        if (resp.updated > 0) {
          setPillStatus('✅ ' + clk + ' 已更新 ' + resp.updated + ' 笔（匹配 ' + resp.matched + '）', '#067647');
        } else {
          setPillStatus('✓ ' + clk + ' 已核对 ' + resp.matched + ' 笔（无新变化）', '#0D7A6F');
        }
      }
    );
  }

  window.addEventListener('message', function (ev) {
    if (ev.source !== window || !ev.data || !ev.data.__GOOSE_BITABLE_SYNC__) return;
    if (ev.data.type !== 'RECORDS') return;

    const rows = Array.isArray(ev.data.rows) ? ev.data.rows : [];
    const fields = Array.isArray(ev.data.fieldNames) ? ev.data.fieldNames : [];
    latestRows = rows;
    latestFields = fields;
    latestSig = computeSig(rows);

    chrome.runtime.sendMessage({
      type: 'CACHE_TAB_RECORDS',
      rows: rows,
      fieldNames: fields,
      tableUrl: location.href,
      capturedAt: ev.data.capturedAt || new Date().toISOString(),
    });

    if (rows.length > 0) {
      setPillStatus('已抓 ' + rows.length + ' 条采购进度', '#0D7A6F');
      chrome.storage.local.get({ autoPush: true }, function (cfg) {
        if (!cfg.autoPush) return;
        if (latestSig === lastAutoPushedSig) return;
        clearTimeout(autoPushTimer);
        autoPushTimer = setTimeout(function () {
          doPush('自动同步');
        }, 3200);
      });
    }
  });

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg) return;
    if (msg.type === 'GET_PAGE_RECORDS') {
      sendResponse({ ok: true, rows: latestRows, fieldNames: latestFields, tableUrl: location.href });
      return true;
    }
    if (msg.type === 'TRIGGER_PUSH_NOW') {
      if (latestRows.length) {
        doPush('弹窗触发');
        sendResponse({ ok: true, count: latestRows.length });
      } else {
        window.postMessage({ __GOOSE_BITABLE_CMD__: true, type: 'REQUEST_STATE' }, '*');
        sendResponse({ ok: false, error: '当前页暂未抓到表格记录，请刷新一下飞书页面或使用「剪贴板一键同步」' });
      }
      return true;
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureFloatingWidget);
  } else {
    ensureFloatingWidget();
  }
})();
