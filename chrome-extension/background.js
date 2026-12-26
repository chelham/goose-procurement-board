const DEFAULT_CFG = {
  boardUrl: 'http://localhost:3500',
  passcode: '',
  autoPush: true,
};

let latestCapture = {
  rows: [],
  fieldNames: [],
  tableUrl: '',
  capturedAt: '',
};

async function getConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULT_CFG, (res) => {
      resolve({
        boardUrl: String(res.boardUrl || DEFAULT_CFG.boardUrl).trim().replace(/\/+$/, ''),
        passcode: String(res.passcode || '').trim(),
        autoPush: res.autoPush !== false,
      });
    });
  });
}

function checkAddress(raw) {
  try {
    const u=new URL(raw);
    if (u.origin!==raw || u.username || u.password) return false;
    return u.protocol==='https:' || (u.protocol==='http:' && /^(localhost$|127\.0\.0\.1$|(?:192\.168|10\.\d+|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$)/.test(u.hostname));
  } catch { return false; }
}

async function pingBoard(customCfg) {
  const cfg = customCfg || (await getConfig());
  if (!checkAddress(cfg.boardUrl)) return {ok:false,error:'仅支持 HTTPS 域名、局域网或本机地址'};
  const url = `${cfg.boardUrl}/api/po/bitable-sync/ping`;
  try {
    const res = await fetch(url, {
      redirect:'error',signal:AbortSignal.timeout(30000),
      method: 'GET',
      headers: { 'X-Buyer-Passcode': cfg.passcode },
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    return json;
  } catch (err) {
    return {
      ok: false,
      error: `无法连接看板 (${cfg.boardUrl})：请确认看板黑窗口已启动且地址正确`,
    };
  }
}

async function pushRecordsToBoard(rows, sourceLabel = '飞书多维表格') {
  const cfg = await getConfig();
  if (!Array.isArray(rows) || !rows.length) {
    return { ok: false, error: '没有可同步的采购单记录' };
  }
  if (!checkAddress(cfg.boardUrl)) return {ok:false,error:'仅支持 HTTPS 域名、局域网或本机地址'};
  const url = `${cfg.boardUrl}/api/po/bitable-sync`;
  try {
    const res = await fetch(url, {
      redirect:'error',signal:AbortSignal.timeout(30000),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Buyer-Passcode': cfg.passcode,
      },
      body: JSON.stringify({
        records: rows,
        source: sourceLabel,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      const errMsg = json.error || `HTTP ${res.status}`;
      chrome.storage.local.set({
        lastSyncResult: { ok: false, error: errMsg, time: new Date().toISOString() },
      });
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#B42318' });
      return { ok: false, error: errMsg };
    }

    const summary = {
      ok: true,
      totalReceived: json.totalReceived || rows.length,
      matched: json.matched || 0,
      updated: json.updated || 0,
      unchanged: json.unchanged || 0,
      unmatched: json.unmatched || 0,
      unmatchedSamples: json.unmatchedSamples || [],
      updatedItems: json.updatedItems || [],
      time: new Date().toISOString(),
    };
    chrome.storage.local.set({ lastSyncResult: summary });
    chrome.action.setBadgeText({ text: summary.updated > 0 ? `+${summary.updated}` : '✓' });
    chrome.action.setBadgeBackgroundColor({ color: '#0D7A6F' });
    return summary;
  } catch (err) {
    const errMsg = `连接看板失败 (${cfg.boardUrl})，请确认采购看板服务正在运行`;
    chrome.storage.local.set({
      lastSyncResult: { ok: false, error: errMsg, time: new Date().toISOString() },
    });
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#B42318' });
    return { ok: false, error: errMsg };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === 'CACHE_TAB_RECORDS') {
    latestCapture = {
      rows: Array.isArray(msg.rows) ? msg.rows : [],
      fieldNames: Array.isArray(msg.fieldNames) ? msg.fieldNames : [],
      tableUrl: msg.tableUrl || '',
      capturedAt: msg.capturedAt || new Date().toISOString(),
    };
    if (latestCapture.rows.length > 0) {
      chrome.action.setBadgeText({ text: String(latestCapture.rows.length) });
      chrome.action.setBadgeBackgroundColor({ color: '#0D7A6F' });
    }
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'GET_LATEST_CAPTURE') {
    sendResponse({ ok: true, capture: latestCapture });
    return true;
  }

  if (msg.type === 'PING_BOARD') {
    pingBoard(msg.cfg).then(sendResponse);
    return true;
  }

  if (msg.type === 'PUSH_RECORDS') {
    pushRecordsToBoard(msg.rows || latestCapture.rows, msg.reason || '飞书插件').then(sendResponse);
    return true;
  }
});
