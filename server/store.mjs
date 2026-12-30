import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './env.mjs';

const DB_PATH = path.join(DATA_DIR, 'board-db.json');
const BAK_PATH = path.join(DATA_DIR, 'board-db.bak.json');

function defaultDb() {
  return {
    version: 2,
    poTrack: {},
    auditLog: [],
    arrivalSnapshot: { initialized: false, byKey: {} },
    arrivalHistory: {},
    pushHistory: [],
    catalogOverrides: {},
    warehouse: {
      stockBySku: {},
      ledger: [],
      dailySnapshots: [],
      shipmentEvents: {},
      fbmDeductedByKey: {},
      lastWarehouseSyncAt: '',
      lastShipmentSyncAt: '',
      lastFbmSyncAt: '',
      lastSyncError: '',
    },
    fbaPlans: [],
    cache: {
      poFetchedAtMs: 0,
      orders: [],
      metaFetchedAtMs: 0,
      picBySku: {},
      picByModel: {},
      nameBySku: {},
      nameByModel: {},
      ownerByModel: {},
      poReceiveBySn: {},
    },
  };
}

let state = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDb() {
  if (state) return state;
  ensureDir();
  for (const p of [DB_PATH, BAK_PATH]) {
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      state = Object.assign(defaultDb(), parsed);
      state.poTrack = state.poTrack || {};
      state.auditLog = Array.isArray(state.auditLog) ? state.auditLog : [];
      state.arrivalSnapshot = state.arrivalSnapshot || { initialized: false, byKey: {} };
      state.arrivalSnapshot.byKey = state.arrivalSnapshot.byKey || {};
      state.arrivalHistory = state.arrivalHistory && typeof state.arrivalHistory === 'object' ? state.arrivalHistory : {};
      state.pushHistory = Array.isArray(state.pushHistory) ? state.pushHistory : [];
      state.catalogOverrides = state.catalogOverrides && typeof state.catalogOverrides === 'object' ? state.catalogOverrides : {};
      state.warehouse = Object.assign(defaultDb().warehouse, state.warehouse || {});
      state.warehouse.stockBySku = state.warehouse.stockBySku && typeof state.warehouse.stockBySku === 'object' ? state.warehouse.stockBySku : {};
      state.warehouse.ledger = Array.isArray(state.warehouse.ledger) ? state.warehouse.ledger : [];
      state.warehouse.dailySnapshots = Array.isArray(state.warehouse.dailySnapshots) ? state.warehouse.dailySnapshots : [];
      state.warehouse.shipmentEvents = state.warehouse.shipmentEvents && typeof state.warehouse.shipmentEvents === 'object' ? state.warehouse.shipmentEvents : {};
      state.warehouse.fbmDeductedByKey = state.warehouse.fbmDeductedByKey && typeof state.warehouse.fbmDeductedByKey === 'object' ? state.warehouse.fbmDeductedByKey : {};
      state.fbaPlans = Array.isArray(state.fbaPlans) ? state.fbaPlans : [];
      state.cache = Object.assign(defaultDb().cache, state.cache || {});
      state.cache.poReceiveBySn = state.cache.poReceiveBySn && typeof state.cache.poReceiveBySn === 'object' ? state.cache.poReceiveBySn : {};
      return state;
    } catch {
      // try backup
    }
  }
  state = defaultDb();
  return state;
}

export function saveDb() {
  if (!state) return;
  ensureDir();
  const json = JSON.stringify(state, null, 2);
  const tmpPath = DB_PATH + '.tmp.' + process.pid;
  fs.writeFileSync(tmpPath, json, 'utf8');
  if (fs.existsSync(DB_PATH)) {
    try {
      fs.copyFileSync(DB_PATH, BAK_PATH);
    } catch {
      // ignore backup copy errors
    }
  }
  fs.renameSync(tmpPath, DB_PATH);
}

export function poTrackKey(sn, sku) {
  return `${String(sn || '').trim()}_${String(sku || '').trim().toUpperCase()}`;
}

export function updatePoTrack({ sn, sku, stage, eta, arrivedAt, arrivedTimeFull, arrivedAtSource, arrivedAtManual, supplier, note, actor }) {
  const db = loadDb();
  const key = poTrackKey(sn, sku);
  const prev = db.poTrack[key] || {};
  const next = { ...prev };
  const changes = [];

  if (stage !== undefined && stage !== prev.stage) {
    changes.push(`状态: ${prev.stage || '默认'} -> ${stage}`);
    next.stage = String(stage);
    const cachedOrder = (db.cache?.orders || []).find((o) => o.key === key);
    next.lastArrivedAck = Number(cachedOrder?.arrived || 0);
  }
  if (eta !== undefined) {
    const cleanEta = String(eta || '').slice(0, 10);
    if (cleanEta !== (prev.eta || '') || (cleanEta === '' && prev.eta === undefined)) {
      if (cleanEta !== (prev.eta || '')) {
        changes.push(`预计到货: ${prev.eta || '未设'} -> ${cleanEta || '清空'}`);
      } else {
        changes.push(`预计到货: 清空`);
      }
      next.eta = cleanEta;
    }
  }
  if (arrivedAt !== undefined && (arrivedAt !== (prev.arrivedAt || '') || (arrivedTimeFull && arrivedTimeFull !== (prev.arrivedTimeFull || '')))) {
    const cleanArr = String(arrivedAt || '').slice(0, 10);
    changes.push(`实际入库时间: ${prev.arrivedAt || '未记'} -> ${cleanArr || '清空'}`);
    next.arrivedAt = cleanArr;
    next.arrivedTimeFull = cleanArr ? String(arrivedTimeFull || cleanArr).slice(0, 16) : '';
    next.arrivedAtSource = cleanArr ? (arrivedAtSource || '手动标注') : '';
    next.arrivedAtManual = cleanArr ? (arrivedAtManual !== undefined ? Boolean(arrivedAtManual) : true) : false;
  }
  if (supplier !== undefined) {
    const cleanSup = String(supplier || '').trim().slice(0, 40);
    if (cleanSup !== (prev.supplier || '')) {
      changes.push(`供应商: ${prev.supplier || '未设'} -> ${cleanSup || '清空'}`);
      next.supplier = cleanSup;
    }
  }
  if (note !== undefined && note !== (prev.note || '')) {
    changes.push(`备注更新`);
    next.note = String(note || '').slice(0, 200);
  }

  const nowIso = new Date().toISOString();
  next.updatedBy = actor || '采购员';
  next.updatedAt = nowIso;
  db.poTrack[key] = next;

  if (changes.length > 0) {
    db.auditLog.unshift({
      time: nowIso,
      actor: next.updatedBy,
      key,
      sn: String(sn || ''),
      sku: String(sku || ''),
      changes: changes.join('；'),
    });
    if (db.auditLog.length > 300) db.auditLog.length = 300;
  }

  saveDb();
  return { key, record: next, prev, changed: changes.length > 0 };
}

export function appendPushLog({ type, title, ok, detail }) {
  const db = loadDb();
  db.pushHistory.unshift({
    time: new Date().toISOString(),
    type: String(type || 'info'),
    title: String(title || ''),
    ok: Boolean(ok),
    detail: String(detail || '').slice(0, 200),
  });
  if (db.pushHistory.length > 150) db.pushHistory.length = 150;
  saveDb();
}
