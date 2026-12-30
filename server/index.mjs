import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, getLanAddresses } from './env.mjs';
import { getSession, loginStaff, loginBuyer, loginViewer, logoutBuyerCookie } from './auth.mjs';
import { loadDb, updatePoTrack } from './store.mjs';
import { ProcurementSyncService } from './syncService.mjs';
import { isFeishuConfigured, shouldPushManualStage, sendManualMilestoneCard, sendStatusSummaryCard, sendTestCard, sendWarehouseDailyCard } from './feishu.mjs';
import { buildTemplateXlsx, buildFbaPlanXlsx, parseSpreadsheetBuffer, normalizeStageInput, normalizeDateInput } from './excel.mjs';
import { applyBitableRecords, normalizeSupplier } from './bitableSync.mjs';
import {
  getWarehousePayload,
  getFbaPlansPayload,
  adjustWarehouseStock,
  updateFbmReserve,
  updateCatalogItem,
  syncWarehouseAndShipmentsFromLingxing,
  resolveShipmentAnomaly,
  recordDailyResidualSnapshot,
  createFbaPlan,
  populateFbaPlanFromInStock,
  upsertFbaPlanItem,
  deleteFbaPlanItem,
  updateFbaPlanStatus,
  applyPlanPackingRounding,
} from './inventoryService.mjs';

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3500);
const SYNC_MINUTES = Math.max(5, Number(process.env.SYNC_INTERVAL_MINUTES || 20));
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
const MILESTONE_STAGES = new Set(['ready_ship', 'shipped_cn', 'arrived']);

const syncService = new ProcurementSyncService();

function corsHeadersFor(req) {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return {};
  if (/^(chrome-extension:\/\/|https:\/\/[a-z0-9-]+\.(feishu\.cn|larksuite\.com)$|http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$)/i.test(origin)) {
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
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const session = getSession(req);
  const cors = corsHeadersFor(req);

  try {
    // 0. CORS Preflight for Chrome Extension
    if (req.method === 'OPTIONS' && pathname.startsWith('/api/po/bitable-sync')) {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    // 0B. Chrome Extension: Ping & auth check
    if (req.method === 'GET' && pathname === '/api/po/bitable-sync/ping') {
      const pass = String(req.headers['x-buyer-passcode'] || url.searchParams.get('passcode') || '').trim();
      const authOk = session.canEdit || Boolean(pass && loginBuyer(pass));
      const db = loadDb();
      return sendJson(
        res,
        200,
        {
          ok: true,
          authOk,
          cachedOrders: (db.cache?.orders || []).length,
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
      const actor = String(body.source || '').trim()
        ? `飞书插件(${String(body.source).slice(0, 20)})`
        : '飞书多维表格插件';
      const result = applyBitableRecords({
        records,
        actor,
        dryRun: Boolean(body.dryRun),
      });
      return sendJson(res, 200, result, cors);
    }

    // 1. Static Frontend HTML & JS
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }
    if (req.method === 'GET' && pathname === '/supply-chain.js') {
      const jsPath = path.join(ROOT_DIR, 'public', 'supply-chain.js');
      const js = fs.readFileSync(jsPath, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(js);
      return;
    }

    // 2. Auth: Login (admin / buyer / ops / warehouse / viewer)
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const mode = body.type === 'viewer' ? 'viewer' : 'staff';
      if (mode === 'viewer') {
        const ok = loginViewer(body.passcode);
        if (!ok) return sendJson(res, 401, { ok: false, error: '公司查阅口令不正确' });
        const headers = ok.cookie ? { 'Set-Cookie': ok.cookie } : {};
        return sendJson(res, 200, { ok: true, role: 'viewer', roleLabel: '公司成员', name: '公司成员', canEdit: false, canEditAny: false, canView: true, permissions: {} }, headers);
      }
      const ok = loginStaff(body.passcode);
      if (!ok) return sendJson(res, 401, { ok: false, error: '角色编辑口令不正确（请向管理员确认采购/运营/仓管口令）' });
      return sendJson(
        res,
        200,
        {
          ok: true,
          role: ok.role,
          roleLabel: ok.roleLabel,
          name: ok.name,
          canEdit: ok.canEdit,
          canEditAny: ok.canEditAny,
          canView: true,
          permissions: ok.permissions,
        },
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
      const db = loadDb();
      if (!db.cache.orders.length && syncService.client.isConfigured()) {
        if (syncService.inflight) await syncService.inflight;
        else await syncService.syncPurchaseOrders({ force: false, triggerPush: false });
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
      if (body.stage !== undefined && !(body.stage in STAGE_LABELS)) {
        return sendJson(res, 400, { ok: false, error: '无效的物流状态值' });
      }

      const resUpd = updatePoTrack({
        sn,
        sku,
        stage: body.stage,
        eta: body.eta,
        arrivedAt: body.arrivedAt,
        supplier: body.supplier !== undefined ? normalizeSupplier(body.supplier) : undefined,
        note: body.note,
        actor: session.name,
      });

      // Per-edit Feishu push is intentionally disabled to prevent chat spam.
      // Buyers batch-update orders and push one grouped summary card via POST /api/feishu/summary.
      return sendJson(res, 200, {
        ok: true,
        record: resUpd.record,
        feishuPushed: false,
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
        if (o.stage === 'closed') return false;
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
      const supCol = findCol(/供应商|工厂|厂家|supplier/i);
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

      if (!dryRun) {
        for (const item of planned) {
          updatePoTrack({
            sn: item.sn,
            sku: item.sku,
            supplier: item.patch.supplier,
            stage: item.patch.stage,
            eta: item.patch.eta,
            note: item.patch.note,
            actor: `${session.name}(Excel导入)`,
          });
        }
      }

      return sendJson(res, 200, {
        ok: true,
        dryRun,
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
          if (onlyTodayUpdated && !(o.updatedAt && o.updatedAt.slice(0, 10) === today)) return false;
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
        pushHistory: (db.pushHistory || []).slice(0, 80),
      });
    }

    // ==================== SECTION 2: DOMESTIC WAREHOUSE STOCK & FBA/FBM SPLIT ====================
    if (req.method === 'GET' && pathname === '/api/warehouse') {
      if (!session.canView) return sendJson(res, 401, { ok: false, error: '需要登录' });
      return sendJson(res, 200, { ok: true, session, ...getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/adjust') {
      if (!session.permissions?.warehouse) {
        return sendJson(res, 403, { ok: false, error: '仅【仓管】或【管理员】登录后可盘点校准/调账' });
      }
      const body = await readJsonBody(req);
      const resAdj = adjustWarehouseStock({
        sku: body.sku,
        mode: body.mode || 'set',
        qty: body.qty,
        note: body.note || '',
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, result: resAdj, warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/fbm-reserve') {
      if (!session.permissions?.fbmReserve) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】【仓管】或【管理员】可调整 FBM 安全预留池' });
      }
      const body = await readJsonBody(req);
      const resFbm = updateFbmReserve({
        sku: body.sku,
        fbmReserveQty: body.fbmReserveQty,
        note: body.note,
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, result: resFbm, warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/catalog') {
      if (!session.permissions?.fbaPlan && !session.permissions?.warehouse) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】【仓管】或【管理员】可维护鹅服 MSKU/克重/季节' });
      }
      const body = await readJsonBody(req);
      const resCat = updateCatalogItem(body);
      return sendJson(res, 200, { ok: true, result: resCat, warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/sync') {
      if (!session.permissions?.sync) {
        return sendJson(res, 403, { ok: false, error: '请先使用角色口令登录后再同步领星货件与库存' });
      }
      const body = await readJsonBody(req).catch(() => ({}));
      const r = await syncWarehouseAndShipmentsFromLingxing(syncService.client, {
        daysBack: Number(body.daysBack || 3),
        actor: `${session.name}(领星同步)`,
      });
      return sendJson(res, 200, { ...r, warehouse: getWarehousePayload(), fbaPlans: getFbaPlansPayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/shipment/resolve') {
      if (!session.permissions?.warehouse) {
        return sendJson(res, 403, { ok: false, error: '仅【仓管】或【管理员】可复核/处理领星出库异常' });
      }
      const body = await readJsonBody(req);
      const ev = resolveShipmentAnomaly({
        shipmentId: body.shipmentId,
        action: body.action,
        note: body.note || '',
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, shipment: ev, warehouse: getWarehousePayload(), fbaPlans: getFbaPlansPayload() });
    }

    if (req.method === 'POST' && pathname === '/api/warehouse/snapshot') {
      if (!session.permissions?.warehouse && !session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【仓管】【运营】或【管理员】可记录余留库存快照' });
      }
      const body = await readJsonBody(req).catch(() => ({}));
      const snap = recordDailyResidualSnapshot({
        trigger: body.trigger || '手动记录当日当地余留库存快照',
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, snapshot: snap, warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/feishu/warehouse') {
      if (!session.permissions?.feishu) {
        return sendJson(res, 403, { ok: false, error: '请先登录后再推送国内仓库存汇总到飞书' });
      }
      const wh = getWarehousePayload();
      const r = await sendWarehouseDailyCard({
        summary: wh.summary,
        latestSnapshot: wh.dailySnapshots?.[0] || null,
        anomalies: wh.pendingAnomalies || [],
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    if (req.method === 'GET' && pathname === '/api/warehouse/mcp-tools') {
      if (!session.permissions?.sync) {
        return sendJson(res, 403, { ok: false, error: '请先使用角色口令登录' });
      }
      const tools = await syncService.client.discoverReadOnlyTools();
      return sendJson(res, 200, { ok: true, tools });
    }

    // ==================== SECTION 3: FBA OUTBOUND PLAN & PACKING ====================
    if (req.method === 'GET' && pathname === '/api/fba-plans') {
      if (!session.canView) return sendJson(res, 401, { ok: false, error: '需要登录' });
      return sendJson(res, 200, { ok: true, session, ...getFbaPlansPayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可新建 FBA 出库计划批次' });
      }
      const body = await readJsonBody(req);
      const plan = createFbaPlan({
        batchDate: body.batchDate,
        title: body.title,
        copyFromPlanId: body.copyFromPlanId || '',
        autoLoadInStock: body.autoLoadInStock !== false,
        shop: body.shop || 'both',
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, plan, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans/populate-instock') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可自动带入国内仓有库存产品' });
      }
      const body = await readJsonBody(req);
      const r = populateFbaPlanFromInStock({
        planId: body.planId,
        shop: body.shop || 'both',
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, addedCount: r.addedCount, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans/item') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可编辑 FBA 出库计划' });
      }
      const body = await readJsonBody(req);
      const r = upsertFbaPlanItem({
        planId: body.planId,
        itemId: body.itemId,
        shop: body.shop,
        sku: body.sku,
        msku: body.msku,
        channels: body.channels,
        note: body.note,
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, item: r.item, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans/item/delete') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可删除计划行' });
      }
      const body = await readJsonBody(req);
      deleteFbaPlanItem({ planId: body.planId, itemId: body.itemId, actor: `${session.name}(${session.roleLabel})` });
      return sendJson(res, 200, { ok: true, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans/status') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可修改计划状态' });
      }
      const body = await readJsonBody(req);
      updateFbaPlanStatus({
        planId: body.planId,
        status: body.status,
        title: body.title,
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'POST' && pathname === '/api/fba-plans/round-packing') {
      if (!session.permissions?.fbaPlan) {
        return sendJson(res, 403, { ok: false, error: '仅【运营/物流】或【管理员】可执行整箱取整/余数回流' });
      }
      const body = await readJsonBody(req);
      const r = applyPlanPackingRounding({
        planId: body.planId,
        shop: body.shop,
        channelId: body.channelId,
        targetBoxKg: Number(body.targetBoxKg || 23),
        actor: `${session.name}(${session.roleLabel})`,
      });
      return sendJson(res, 200, { ok: true, returnedTotal: r.returnedTotal, fbaPlans: getFbaPlansPayload(), warehouse: getWarehousePayload() });
    }

    if (req.method === 'GET' && pathname === '/api/fba-plans/export.xlsx') {
      if (!session.canView) return sendJson(res, 401, { ok: false, error: '需要登录' });
      const planId = url.searchParams.get('planId') || '';
      const payload = getFbaPlansPayload();
      const plan = payload.plans.find((p) => p.id === planId) || payload.plans[0];
      if (!plan) return sendJson(res, 404, { ok: false, error: '暂无可导出的 FBA 发货计划' });
      const xlsxBuf = buildFbaPlanXlsx({ plan, channels: payload.channels, shops: payload.shops });
      const fileName = `${plan.title || 'FBA出库计划'}-${plan.batchDate}.xlsx`;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="fba-plan-${plan.batchDate}.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'no-store',
      });
      res.end(xlsxBuf);
      return;
    }

    // 9. Healthcheck
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, version: '2.0', feishu: isFeishuConfigured() });
    }

    sendJson(res, 404, { ok: false, error: 'Not Found' });
  } catch (err) {
    console.error('[HTTP Error]', pathname, err.message);
    sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, async () => {
  const lans = getLanAddresses();
  console.log('============================================================');
  console.log('  Goose Supply Chain Board v2.0 (采购 + 国内仓库存 + FBA计划)');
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

  const runFullSync = async (label, forcePo = false) => {
    if (!syncService.client.isConfigured()) return;
    const rPo = await syncService.syncPurchaseOrders({ force: forcePo, triggerPush: true });
    const rWh = await syncWarehouseAndShipmentsFromLingxing(syncService.client, { daysBack: 3, actor: '领星定时同步' });
    console.log(`[${label}]`, new Date().toLocaleTimeString('zh-CN', { hour12: false }), JSON.stringify({ po: rPo, wh: rWh }));
  };

  // Initial background sync on startup
  runFullSync('Startup Sync', false);

  // Periodic background sync + Feishu arrival auto-push + FBA/FBM warehouse reconciliation
  setInterval(() => {
    runFullSync('Scheduled Sync', true);
  }, SYNC_MINUTES * 60 * 1000);
});
