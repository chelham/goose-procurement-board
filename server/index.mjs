import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { CLOUD, ROOT_DIR, getLanAddresses } from './env.mjs';
import { validateConfig, getSession, loginBuyer, loginViewer, logoutBuyerCookie } from './auth.mjs';
import { batch, loadDb, updatePoTrack } from './store.mjs';
import { ProcurementSyncService } from './syncService.mjs';
import { shouldPushManualStage, sendManualMilestoneCard, isFeishuConfigured, sendStatusSummaryCard, sendTestCard } from './feishu.mjs';
import { buildTemplateXlsx, parseSpreadsheetBuffer, normalizeStageInput, normalizeDateInput } from './excel.mjs';
import { applyBitableRecords, normalizeSupplier } from './bitableSync.mjs';

import { validDay,cnDay } from './dates.mjs';
import { backup,closeDatabase } from './database.mjs';
import { flushOutbox } from './outbox.mjs';
import { overview } from './overview.mjs';

validateConfig();
const HOST = process.env.HOST || (CLOUD ? '127.0.0.1':'0.0.0.0');
const PORT = Number(process.env.PORT || 3500);
const SYNC_MINUTES = Math.max(5, Number(process.env.SYNC_INTERVAL_MINUTES || 20));
if (!Number.isFinite(SYNC_MINUTES) || SYNC_MINUTES>1440) throw Error('检查同步间隔');
const attempts = new Map();
setInterval(()=>{for (const [k,v] of attempts) if (v.until<Date.now()) attempts.delete(k);},60000).unref();
const HTML_PATH = path.join(ROOT_DIR, 'public', 'index.html');

const STAGE_LABELS = {
  ordered: '已下单',
  scheduling: '排单中',
  producing: '生产中',
  packing: '质检/包装',
  ready_ship: '待发货',
  shipped_cn: '已发国内仓',
  arrived: '已到货',
  closed: '已结单',
};


const syncService = new ProcurementSyncService();

function corsHeadersFor(req) {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return {};
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Buyer-Passcode',
      'Access-Control-Allow-Private-Network': 'true',
      Vary: 'Origin',
    };
  }
  return {};
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    req.setEncoding('utf8');
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 6 * 1024 * 1024) {
        req.destroy();
        reject(new Error('上传文件过大（上限 4MB）'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: http:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if (!URL.canParse(req.url,'http://localhost')) return sendJson(res,400,{error:'请求地址无效'});
  const url = new URL(req.url,'http://localhost');
  const pathname = url.pathname;
  const session = getSession(req);
  const cors = corsHeadersFor(req);

  try {
    const plugin = pathname.startsWith('/api/po/bitable-sync');
    const origin = req.headers.origin;
    if (CLOUD && req.headers['x-forwarded-proto']!=='https' && pathname!=='/api/health')
      return sendJson(res,403,{error:'需要 HTTPS 反向代理'});
    if (req.method==='POST' && origin && origin!==(CLOUD?process.env.PUBLIC_ORIGIN:'http://'+req.headers.host)
        && !(plugin && cors['Access-Control-Allow-Origin'])) return sendJson(res,403,{error:'来源不匹配'});
    if ((plugin && req.method!=='OPTIONS') || pathname==='/api/auth/login') {
      const ip = CLOUD ? req.headers['x-real-ip'] || req.socket.remoteAddress : req.socket.remoteAddress;
      let bucket = attempts.get(ip);
      if (!bucket || bucket.until<Date.now()) attempts.set(ip,bucket={count:0,until:Date.now()+60000});
      if (++bucket.count>30) return sendJson(res,429,{error:'操作频繁，请稍后重试'},cors);
    }
    if (req.method==='GET' && pathname==='/mobile') {
      res.setHeader('Content-Type','text/html; charset=utf-8');
      return res.end(fs.readFileSync(path.join(ROOT_DIR,'public','mobile.html')));
    }
    if (req.method==='GET' && pathname==='/api/overview') {
      if (!session.canView) return sendJson(res,401,{locked:true});
      const payload = syncService.getBoardPayload({...session,canEdit:false});
      return sendJson(res,200,{...overview(payload,url.searchParams),canEdit:session.canEdit});
    }
    if (req.method==='POST' && pathname==='/api/retry') {
      if (!session.canEdit) return sendJson(res,403,{error:'仅采购可补发'});
      await flushOutbox(true);
      return sendJson(res,200,{ok:true,pending:Object.keys(loadDb().outbox).length});
    }
    // 0. CORS Preflight for Chrome Extension
    if (req.method === 'OPTIONS' && pathname.startsWith('/api/po/bitable-sync')) {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    // 0B. Chrome Extension: Ping & auth check
    if (req.method === 'GET' && pathname === '/api/po/bitable-sync/ping') {
      const pass = String(req.headers['x-buyer-passcode'] || '').trim();
      const authOk = session.canEdit || Boolean(pass && loginBuyer(pass));
      const db = loadDb();
      return sendJson(
        res,
        200,
        {
          ok: true,
          authOk,
          cachedOrders: authOk ? db.cache.orders.length : undefined,
          serverTime: new Date().toISOString(),
        },
        cors
      );
    }

    // 0C. Chrome Extension: Receive Feishu Bitable records and sync into board (ZERO prices!)
    if (req.method === 'POST' && pathname === '/api/po/bitable-sync') {
      const pass = String(req.headers['x-buyer-passcode'] || '').trim();
      const buyerAuth = session.canEdit ? { name: session.name } : (pass ? loginBuyer(pass) : null);
      if (!buyerAuth) {
        return sendJson(res, 401, { ok: false, error: '采购口令不正确，请在插件设置中填入与看板一致的采购编辑口令' }, cors);
      }
      const body = await readJsonBody(req);
      const records = Array.isArray(body.records) ? body.records : [];
      if (!records.length) {
        return sendJson(res, 400, { ok: false, error: '未收到有效多维表格记录（records 为空）' }, cors);
      }
      const actor = buyerAuth.name+'(飞书插件)';
      const result = applyBitableRecords({
        records,
        actor,
        dryRun: Boolean(body.dryRun),
      });
      return sendJson(res, 200, result, cors);
    }

    // 1. Static Frontend HTML
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    // 2. Auth: Login (buyer or viewer)
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const mode = body.type === 'viewer' ? 'viewer' : 'buyer';
      if (mode === 'viewer') {
        const ok = loginViewer(body.passcode);
        if (!ok) return sendJson(res, 401, { ok: false, error: '公司查阅口令不正确' });
        const headers = ok.cookie ? { 'Set-Cookie': ok.cookie } : {};
        return sendJson(res, 200, { ok: true, role: 'viewer', name: '公司成员', canEdit: false, canView: true }, headers);
      }
      const ok = loginBuyer(body.passcode);
      if (!ok) return sendJson(res, 401, { ok: false, error: '采购编辑口令不正确' });
      return sendJson(
        res,
        200,
        { ok: true, role: 'buyer', name: ok.name, canEdit: true, canView: true },
        { 'Set-Cookie': ok.cookie }
      );
    }

    // 3. Auth: Logout buyer -> drop back to readonly viewer
    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': logoutBuyerCookie() });
    }

    // 4. Board data (Readonly for everyone; zero prices!)
    if (req.method === 'GET' && pathname === '/api/board') {
      if (!session.canView) {
        return sendJson(res, 200, { locked: true, session });
      }
      return sendJson(res, 200, syncService.getBoardPayload(session));
    }

    // 5. Buyer-only: Update single PO stage / ETA / note
    if (req.method === 'POST' && pathname === '/api/po/update') {
      if (!session.canEdit) {
        return sendJson(res, 403, { ok: false, error: '当前为只读模式，仅采购登录后可修改' });
      }
      const body = await readJsonBody(req);
      const sn = String(body.sn || '').trim();
      const sku = String(body.sku || '').trim();
      if (!sn || !sku) {
        return sendJson(res, 400, { ok: false, error: '缺少采购单号或 SKU' });
      }
      if (body.stage !== undefined && !Object.hasOwn(STAGE_LABELS,body.stage)) {
        return sendJson(res, 400, { ok: false, error: '无效的物流状态值' });
      }

      const order = loadDb().cache.orders.find(o=>o.sn===sn && o.sku.toUpperCase()===sku.toUpperCase());
      if (!order || order.missingSince) return sendJson(res,409,{error:'请先核对订单来源'});
      if ((loadDb().poTrack[order.key]?.updatedAt||'')!==body.expected)
        return sendJson(res,409,{error:'该明细已变动，请刷新核对后重试'});
      if ((body.eta && !validDay(body.eta)) || body.arrivedAt && (!validDay(body.arrivedAt)||body.arrivedAt>cnDay()))
        return sendJson(res,400,{error:'请检查预计日期和实际入库日'});
      const resUpd = updatePoTrack({
        sn,
        sku,
        acknowledge: body.acknowledge===true,
        stage: body.stage,
        eta: body.eta,
        arrivedAt: body.arrivedAt,
        supplier: body.supplier !== undefined ? normalizeSupplier(body.supplier) : undefined,
        note: body.note,
        actor: session.name,
      });

      let feishuPushed = false;
      if (isFeishuConfigured() && shouldPushManualStage() && body.stage !== undefined &&
          resUpd.changed && resUpd.prev.stage !== resUpd.record.stage) {
        try {
          const sent = await sendManualMilestoneCard({
            order, stageLabel: STAGE_LABELS[resUpd.record.stage],
            actor: session.name, eta: resUpd.record.eta,
          });
          feishuPushed = !!sent.ok;
        } catch {
          console.error('Manual Feishu delivery failed');
        }
      }
      return sendJson(res, 200, {
        ok: true,
        record: resUpd.record,
        feishuPushed,
      });
    }

    // 5B. Download pre-filled Excel (.xlsx) import template (ZERO prices!)
    if (req.method === 'GET' && pathname === '/api/po/template.xlsx') {
      if (!session.canView) {
        return sendJson(res, 401, { ok: false, error: '需要登录' });
      }
      const includeOver90 = url.searchParams.get('includeOver90') === '1';
      const includeTail = url.searchParams.get('includeTail') === '1';
      const payload = syncService.getBoardPayload(session);
      const today = payload.baseDate;
      const todayMs = new Date(today + 'T00:00:00Z').getTime();

      const orders = (payload.orders || []).filter((o) => {
        if (o.missingSince || o.stage === 'closed') return false;
        if (!includeOver90 && o.orderDate) {
          const age = Math.round((todayMs - new Date(o.orderDate + 'T00:00:00Z').getTime()) / 86400000);
          if (age > 90) return false;
        }
        if (!includeTail && o.qty > 0 && o.wait <= 10 && (o.arrived / o.qty) >= 0.9) return false;
        return true;
      });

      const xlsxBuf = buildTemplateXlsx({ orders, stageLabelMap: STAGE_LABELS });
      const fileName = `采购物流导入模板-${today}.xlsx`;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="procurement-template-${today}.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'no-store',
      });
      res.end(xlsxBuf);
      return;
    }

    // 5C. Buyer-only: Import edited Excel (.xlsx / .csv) matched by PO number (+ optional SKU)
    if (req.method === 'POST' && pathname === '/api/po/import') {
      if (!session.canEdit) {
        return sendJson(res, 403, { ok: false, error: '当前为只读模式，仅采购登录后可批量导入' });
      }
      const body = await readJsonBody(req);
      const dryRun = Boolean(body.dryRun);
      const rawB64 = String(body.contentBase64 || '');
      if (!rawB64) {
        return sendJson(res, 400, { ok: false, error: '未收到上传的文件内容' });
      }
      const buf = Buffer.from(rawB64, 'base64');
      const { headers, rows } = parseSpreadsheetBuffer(buf);

      // Smart column detection by header name
      const findCol = (re) => headers.findIndex((h) => re.test(String(h || '').trim()));
      const snCol = findCol(/采购单号|单号|order_sn|^po$/i);
      const skuCol = findCol(/^sku$|商品sku|货号/i);
      const supCol = findCol(/供应商|^工厂$|厂家|supplier/i);
      const stageCol = findCol(/物流.*状态|跟进状态|状况|状态|stage/i);
      const etaCol = findCol(/预计到货|到货时间|到货日|交期|eta/i);
      const noteCol = findCol(/备注|说明|物流单号|note|remark/i);

      if (snCol < 0) {
        return sendJson(res, 400, { ok: false, error: '表格缺少「采购单号」列，请先下载导入模板或保留表头「采购单号」' });
      }
      if (supCol < 0 && stageCol < 0 && etaCol < 0 && noteCol < 0) {
        return sendJson(res, 400, { ok: false, error: '未识别到「供应商」「物流跟进状态」「预计到货日」或「备注」列' });
      }

      const payload = syncService.getBoardPayload(session);
      const today = payload.baseDate;
      const byExact = new Map();
      const bySn = new Map();
      for (const o of payload.orders || []) {
        const snUp = o.sn.toUpperCase();
        const skuUp = o.sku.toUpperCase();
        byExact.set(`${snUp}_${skuUp}`, o);
        if (!bySn.has(snUp)) bySn.set(snUp, []);
        bySn.get(snUp).push(o);
      }

      const planned = [];
      const errors = [];
      let unchangedCount = 0;

      rows.forEach((row, idx) => {
        const rowNo = idx + 2;
        const sn = String(row[snCol] || '').trim();
        const sku = skuCol >= 0 ? String(row[skuCol] || '').trim() : '';
        if (!sn) return;

        const snUp = sn.toUpperCase();
        const targets = sku
          ? (byExact.has(`${snUp}_${sku.toUpperCase()}`) ? [byExact.get(`${snUp}_${sku.toUpperCase()}`)] : [])
          : (bySn.get(snUp) || []);

        if (targets.length>1 || targets.some(o=>o.missingSince)) {
          errors.push({rowNo,sn,sku,reason:'订单已失联或存在多条明细，请填写完整 SKU 并核对'});
          return;
        }
        if (!targets.length) {
          errors.push({ rowNo, sn, sku, reason: sku ? '未找到该采购单号+SKU（可能已全部到货或单号有误）' : '未找到该未到货采购单号' });
          return;
        }

        const stParsed = stageCol >= 0 ? normalizeStageInput(row[stageCol]) : { empty: true };
        if (stParsed.invalid) {
          errors.push({ rowNo, sn, sku, reason: `无法识别状态「${stParsed.raw}」（可选：已下单/排单中/生产中/质检/包装/待发货/已发国内仓/已到货/已结单）` });
          return;
        }

        const etaParsed = etaCol >= 0 ? normalizeDateInput(row[etaCol], today) : { empty: true };
        if (etaParsed.invalid) {
          errors.push({ rowNo, sn, sku, reason: `无法识别预计到货日「${etaParsed.raw}」（请用 2026-12-25 格式）` });
          return;
        }

        const rawSup = supCol >= 0 ? normalizeSupplier(row[supCol]) : '';
        const rawNote = noteCol >= 0 ? String(row[noteCol] == null ? '' : row[noteCol]).trim() : '';
        const hasNoteCol = noteCol >= 0 && rawNote !== '';

        for (const t of targets) {
          const patch = {};
          const diffs = [];
          if (rawSup && rawSup !== (t.supplier || '')) {
            patch.supplier = rawSup;
            diffs.push(`供应商：${t.supplier || '未设'} → ${rawSup}`);
          }
          if (!stParsed.empty && stParsed.value !== t.stage) {
            patch.stage = stParsed.value;
            diffs.push(`状态：${STAGE_LABELS[t.stage] || t.stage} → ${STAGE_LABELS[stParsed.value] || stParsed.value}`);
          }
          if (!etaParsed.empty && etaParsed.value !== (t.eta || '')) {
            patch.eta = etaParsed.value;
            diffs.push(`预计到货：${t.eta || '未设'} → ${etaParsed.value || '清空'}`);
          }
          if (hasNoteCol && rawNote !== (t.note || '')) {
            patch.note = rawNote;
            diffs.push(`备注更新`);
          }
          if (!diffs.length) {
            unchangedCount++;
            continue;
          }
          planned.push({
            rowNo,
            sn: t.sn,
            sku: t.sku,
            code: t.code,
            patch,
            diffText: diffs.join(' ｜ '),
          });
        }
      });

      if (new Set(planned.map(i=>JSON.stringify([i.sn,i.sku]))).size!==planned.length)
        return sendJson(res,400,{error:'文件中有重复订单明细，请合并后再导入'});
      if (!dryRun && body.revision!==loadDb().revision) return sendJson(res,409,{error:'数据已变动，请重新预览'});
      if (!dryRun && planned.length) {
        backup('import');
        batch(()=>{for (const item of planned) {
          updatePoTrack({
            sn: item.sn,
            sku: item.sku,
            supplier: item.patch.supplier,
            stage: item.patch.stage,
            eta: item.patch.eta,
            note: item.patch.note,
            actor: `${session.name}(Excel导入)`,
          });
        }});
      }

      return sendJson(res, 200, {
        ok: true,
        dryRun,
        revision:loadDb().revision,
        totalRows: rows.length,
        willUpdateCount: planned.length,
        unchangedCount,
        errorCount: errors.length,
        previewItems: planned.slice(0, 60).map(({ patch: _p, ...rest }) => rest),
        errors: errors.slice(0, 40),
        board: dryRun ? undefined : syncService.getBoardPayload(session),
      });
    }

    // 6. Buyer-only: Trigger manual immediate Lingxing sync
    if (req.method === 'POST' && pathname === '/api/sync') {
      if (!session.canEdit) {
        return sendJson(res, 403, { ok: false, error: '仅采购登录后可手动触发全量同步' });
      }
      const r = await syncService.syncPurchaseOrders({ force: true, triggerPush: true });
      return sendJson(res, r.ok ? 200 : 500, { ...r, board: syncService.getBoardPayload(session) });
    }

    // 7. Buyer-only: One-click grouped summary push to Feishu (supports per-order selectedKeys + recent 2d Lingxing arrived!)
    if (req.method === 'POST' && pathname === '/api/feishu/summary') {
      if (!session.canEdit) {
        return sendJson(res, 403, { ok: false, error: '仅采购登录后可一键汇总推送飞书' });
      }
      const body = await readJsonBody(req);
      const onlyTodayUpdated = Boolean(body.onlyTodayUpdated);
      const includeOver90 = Boolean(body.includeOver90);
      const hideTail = Boolean(body.hideTail);
      const includeRecentLxArrived = body.includeRecentLxArrived !== false;
      const hasSelectedKeys = Array.isArray(body.selectedKeys);
      const selectedSet = hasSelectedKeys
        ? new Set(body.selectedKeys.map((k) => String(k || '').trim()).filter(Boolean))
        : null;

      const payload = syncService.getBoardPayload(session);
      const today = payload.baseDate;
      const todayMs = new Date(today + 'T00:00:00Z').getTime();

      const filtered = (payload.orders || []).filter((o) => {
        if (o.missingSince) return false;
        const isRecentLx = includeRecentLxArrived && Boolean(o.recentLxArrived);
        const isStageEligible = o.stage === 'shipped_cn' || o.stage === 'arrived';
        if (!isStageEligible && !isRecentLx) return false;

        // When user explicitly checked specific orders in the modal, honor their exact checklist!
        if (selectedSet) {
          return selectedSet.has(o.key);
        }

        if (!isRecentLx) {
          if (!includeOver90 && o.orderDate) {
            const age = Math.round((todayMs - new Date(o.orderDate + 'T00:00:00Z').getTime()) / 86400000);
            if (age > 90) return false;
          }
          if (hideTail && o.qty > 0 && o.wait <= 10 && (o.arrived / o.qty) >= 0.9) return false;
          if (onlyTodayUpdated && !(o.updatedAt && cnDay(Date.parse(o.updatedAt)) === today)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        return sendJson(res, 400, {
          ok: false,
          detail: hasSelectedKeys
            ? '请先至少勾选 1 笔要推送的采购单'
            : (onlyTodayUpdated
              ? '今天还没有标记为「已发国内仓」或「已到货」的订单'
              : '当前没有状态为「已发国内仓」「已到货」或「近2天领星已到货」的订单可推送'),
        });
      }

      const r = await sendStatusSummaryCard({
        orders: filtered,
        actor: session.name,
        onlyTodayUpdated: !hasSelectedKeys && onlyTodayUpdated,
        baseDate: today,
      });
      return sendJson(res, r.ok ? 200 : 400, { ...r, pushedCount: filtered.length });
    }

    // 8. Buyer-only: Send Feishu test card
    if (req.method === 'POST' && pathname === '/api/feishu/test') {
      if (!session.canEdit) {
        return sendJson(res, 403, { ok: false, error: '仅采购登录后可测试飞书推送' });
      }
      const r = await sendTestCard(session.name);
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    // 8. Audit & Feishu Push Logs (Zero prices!)
    if (req.method === 'GET' && pathname === '/api/logs') {
      if (!session.canView) {
        return sendJson(res, 401, { ok: false, error: '需要登录' });
      }
      const db = loadDb();
      return sendJson(res, 200, {
        ok: true,
        auditLog: (db.auditLog || []).slice(0, 120),
        pushHistory: session.canEdit ? (db.pushHistory || []).slice(0,80) : [],
      });
    }

    // 9. Healthcheck
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, version: '2.0.0' });
    }

    sendJson(res, 404, { ok: false, error: 'Not Found' });
  } catch (err) {
    console.error('[HTTP Error]', pathname, err.message);
    sendJson(res, 500, { ok: false, error: CLOUD?'操作未完成，请核对文件或联系管理员':err.message });
  }
});

server.listen(PORT, HOST, async () => {
  const lans = CLOUD ? [] : getLanAddresses();
  console.log('============================================================');
  console.log('  Goose Procurement Logistics Board v2.0.0');
  console.log('============================================================');
  console.log(`  Local URL : http://localhost:${PORT}`);
  if (lans.length) {
    for (const ip of lans) {
      console.log(`  Office LAN: http://${ip}:${PORT}   <-- 发给公司同事浏览`);
    }
  }
  console.log(`  Feishu Bot: ${isFeishuConfigured() ? 'Configured (auto-push enabled)' : 'Not configured yet (set FEISHU_WEBHOOK_URL in .env)'}`);
  console.log(`  Auto Sync : Every ${SYNC_MINUTES} minutes (Lingxing Read-Only)`);
  console.log('  Price Mask: STRICTLY HIDDEN (zero price/cost fields exposed)');
  console.log('============================================================');

  let retryAt=0;
  async function maintain() {
    try {
      if (syncService.backupDay!==cnDay()) {
        try {
          backup();
          syncService.backupDay=cnDay();
          syncService.backupFailed=false;
        } catch(e) { syncService.backupFailed=true; console.error('备份失败',e.message); }
      }
      await flushOutbox();
      if (!syncService.client.isConfigured() || syncService.syncing || Date.now()<retryAt) return;
      if (Date.now()-loadDb().cache.poFetchedAtMs<SYNC_MINUTES*60000) return;
      retryAt=Date.now()+120000;
      const result=await syncService.syncPurchaseOrders({force:true});
      console.log('[Sync]',JSON.stringify(result));
    } catch(e) { console.error('[maintenance]',e.message); }
  }
  maintain();
  setInterval(maintain,60000);
});

function shutdown() {
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
}
for (const sig of ['SIGTERM','SIGINT']) process.once(sig, shutdown);
if (process.send) process.once('disconnect', shutdown);
