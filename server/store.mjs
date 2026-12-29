import { openBoard, reloadBoard, persist } from './database.mjs';


function defaultDb() {
  return {
    version: 2, revision: 0, outbox: {}, sync: {},
    poTrack: {},
    auditLog: [],
    arrivalSnapshot: { initialized: false, byKey: {} },
    arrivalHistory: {},
    pushHistory: [],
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

let nesting = false;
export function loadDb() {
  return state ||= openBoard(defaultDb());
}

export function saveDb() {
  if (!state || nesting) return;
  state.revision++;
  try { persist(state); } catch(e) { state = reloadBoard(); throw e; }
}

// Keep network operations outside this synchronous transaction.
export function batch(fn) {
  if (nesting) return fn();
  loadDb();
  nesting = true;
  try {
    const result = fn();
    if (result?.then) throw Error('异步任务不可进入批处理');
    nesting = false;
    saveDb();
    return result;
  } catch (e) {
    state = reloadBoard();
    throw e;
  } finally { nesting = false; }
}

export function poTrackKey(sn, sku) {
  return `${String(sn || '').trim()}_${String(sku || '').trim().toUpperCase()}`;
}

export function updatePoTrack({ sn, sku, acknowledge, stage, eta, arrivedAt, arrivedTimeFull, arrivedAtSource, arrivedAtManual, supplier, note, actor }) {
  const db = loadDb();
  const key = poTrackKey(sn, sku);
  const prev = db.poTrack[key] || {};
  const next = { ...prev };
  const changes = [];

  if (acknowledge && prev.review) {
    next.review='';
    changes.push('采购已核对数量调整');
  }
  if (stage !== undefined && stage !== prev.stage) {
    changes.push(`状态: ${prev.stage || '默认'} -> ${stage}`);
    next.stage = String(stage);
    next.closedByErp = false;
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
      if (!next.firstEta) next.firstEta = prev.eta || cleanEta;
      if (prev.eta && cleanEta > prev.eta) next.delays = (next.delays || 0) + 1;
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

  if (!changes.length) return {key, record:prev, prev, changed:false};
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

  saveDb();
}
