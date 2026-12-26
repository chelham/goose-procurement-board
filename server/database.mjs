import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './env.mjs';
import { cnDay } from './dates.mjs';

export const file = path.join(DATA_DIR, 'board.sqlite');
const mark = file + '.initialized';
const backups = path.join(DATA_DIR, 'backups');
let db;
const entities = ['orders','poTrack','arrivalHistory','snapshot','outbox','meta'];
const logTables = ['auditLog','pushHistory'];
const limits = { auditLog:300, pushHistory:150 };
let cache = new Map(), recorded = new WeakSet();

function check(conn) {
  if (conn.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('数据库校验失败');
  if (conn.prepare('PRAGMA user_version').get().user_version !== 2) throw Error('数据库版本不匹配');
  if (!conn.prepare("SELECT 1 FROM meta WHERE id='settings'").get()) throw Error('缺少数据库元信息');
  for (const table of [...entities,...logTables]) {
    if (conn.prepare('SELECT 1 FROM '+table+' WHERE NOT json_valid(body) LIMIT 1').get()) throw Error('数据校验失败');
  }
}

function importLegacy(defaults) {
  for (const name of ['board-db.json','board-db.bak.json']) {
    const p = path.join(DATA_DIR, name);
    if (!fs.existsSync(p)) continue;
    const source = JSON.parse(fs.readFileSync(p,'utf8'));
    if (!Array.isArray(source.cache?.orders) || !source.poTrack || typeof source.poTrack !== 'object' ||
        Array.isArray(source.poTrack) || source.cache.orders.some(o=>!o?.key || !o.sn || !o.sku)) {
      throw Error('旧版数据结构异常，请先核对原文件');
    }
    if (new Set(source.cache.orders.map(o=>o.key)).size !== source.cache.orders.length)
      throw Error('旧版单号+SKU 有重复，请核对后迁移');
    fs.copyFileSync(p, p+'.pre-v2-'+Date.now(), fs.constants.COPYFILE_EXCL);
    const merged = {...defaults,...source,cache:{...defaults.cache,...source.cache},version:2};
    for (const t of logTables) if (!Array.isArray(merged[t])) throw Error('旧版日志格式异常');
    for (const tr of Object.values(merged.poTrack)) {
      if (tr.updatedBy === '领星入库自动归档') tr.closedByErp = true;
    }
    return merged;
  }
  return defaults;
}

export function openBoard(defaults) {
  fs.mkdirSync(DATA_DIR, {recursive:true, mode:0o700});
  const fresh = !fs.existsSync(file);
  if (fresh && fs.existsSync(mark)) throw Error('找不到已初始化数据库，请从备份恢复');
  const initial = fresh ? importLegacy(defaults) : null;
  db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
  if (fresh) {
    try {
      db.exec('BEGIN IMMEDIATE; PRAGMA user_version=2;');
      for (const t of entities) db.exec('CREATE TABLE '+t+'(id TEXT PRIMARY KEY, body TEXT NOT NULL)');
      for (const t of logTables) db.exec('CREATE TABLE '+t+'(id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
      db.exec("CREATE INDEX order_events ON auditLog(json_extract(body,'$.key'),id)");
      persist(initial,true);
      check(db);
      db.exec('COMMIT');
    } catch (e) {
      db.close();
      fs.rmSync(file,{force:true});
      throw e;
    }
  } else check(db);
  fs.writeFileSync(mark,'v2');
  return reloadBoard();
}

export function reloadBoard() {
  cache = new Map();
  recorded = new WeakSet();
  function read(table) {
    const rows = db.prepare('SELECT * FROM '+table).all();
    cache.set(table, new Map(rows.map(r=>[r.id,r.body])));
    return Object.fromEntries(rows.map(r=>[r.id,JSON.parse(r.body)]));
  }
  const state = read('meta').settings;
  state.cache.orders = Object.values(read('orders'));
  state.poTrack = read('poTrack');
  state.arrivalHistory = read('arrivalHistory');
  state.arrivalSnapshot.byKey = read('snapshot');
  state.outbox = read('outbox');
  for (const t of logTables) {
    state[t] = db.prepare('SELECT body FROM '+t+' ORDER BY id DESC LIMIT ?').all(limits[t]).map(r=>JSON.parse(r.body));
    state[t].forEach(x=>recorded.add(x));
  }
  return state;
}

export function persist(state, initial=false) {
  const {cache: data,poTrack,arrivalHistory,arrivalSnapshot,outbox,auditLog,pushHistory,...meta} = state;
  const settings = {...meta,cache:{...data,orders:undefined},arrivalSnapshot:{initialized:arrivalSnapshot.initialized}};
  const rows = {orders:Object.fromEntries(data.orders.map(o=>[o.key,o])),poTrack,arrivalHistory,
    snapshot:arrivalSnapshot.byKey,outbox,meta:{settings}};
  const next = new Map();
  if (!initial) db.exec('BEGIN IMMEDIATE');
  try {
    for (const t of entities) {
      const old = cache.get(t) || new Map();
      const current = new Map();
      const put = db.prepare('INSERT OR REPLACE INTO '+t+'(id,body) VALUES(?,?)');
      const drop = db.prepare('DELETE FROM '+t+' WHERE id=?');
      for (const [key, obj] of Object.entries(rows[t])) {
        const body = JSON.stringify(obj);
        if (old.get(key)!==body) put.run(key,body);
        current.set(key,body);
      }
      for (const id of old.keys()) if (!current.has(id)) drop.run(id);
      next.set(t,current);
    }
    for (const t of logTables) {
      const insert = db.prepare('INSERT INTO '+t+'(body) VALUES(?)');
      for (const event of [...state[t]].reverse()) if (!recorded.has(event)) {
        insert.run(JSON.stringify(event));
        recorded.add(event);
      }
      if (state[t].length>limits[t]) state[t].length=limits[t];
    }
    if (!initial) db.exec('COMMIT');
    cache = next;
  } catch (e) {
    if (!initial) db.exec('ROLLBACK');
    throw e;
  }
}

export function timeline(key, before=Number.MAX_SAFE_INTEGER) {
  return db.prepare("SELECT id,body FROM auditLog WHERE json_extract(body,'$.key')=? AND id<? ORDER BY id DESC LIMIT 100")
    .all(key,before).map(r=>({...JSON.parse(r.body),id:r.id}));
}

export function verifyFile(p) {
  const copy = new DatabaseSync(p,{readOnly:true});
  try { check(copy); } finally { copy.close(); }
}

export function backup(kind='daily') {
  if (!['daily','import','manual'].includes(kind)) throw Error('备份类型错误');
  fs.mkdirSync(backups,{recursive:true,mode:0o700});
  const day = cnDay();
  const suffix = kind==='daily' ? day : day+'-'+Date.now();
  const target = path.join(backups,kind+'-'+suffix+'.sqlite');
  if (!fs.existsSync(target)) {
    const temp = target+'.tmp-'+process.pid;
    db.prepare('VACUUM INTO ?').run(temp);
    verifyFile(temp);
    fs.renameSync(temp,target);
    const files = fs.readdirSync(backups).filter(n=>n.startsWith(kind+'-') && n.endsWith('.sqlite')).sort().reverse();
    const weeks = new Set(), months = new Set();
    for (const [i,name] of files.entries()) {
      const date = name.slice(kind.length+1,kind.length+11);
      const week = Math.floor((Date.parse(date)+3*86400000)/604800000);
      const month = date.slice(0,7);
      const keep = kind==='daily' ? i<30 || (!weeks.has(week)&&weeks.size<12) ||
        (!months.has(month)&&months.size<24) : i<10;
      weeks.add(week); months.add(month);
      if (!keep) fs.unlinkSync(path.join(backups,name));
    }
  } else verifyFile(target);
  return target;
}

export function closeDatabase() {
  db?.close();
}
