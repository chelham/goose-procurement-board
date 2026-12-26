import { days, validDay } from './dates.mjs';
import { timeline } from './database.mjs';

const labels = {
  ordered:'已下单',scheduling:'排单中',producing:'生产中',packing:'质检包装',
  ready_ship:'待发货',shipped_cn:'已发国内仓',arrived:'已到货',closed:'已结单'
};
const deadlines = JSON.parse(process.env.SEASON_DEADLINES || '{}');
for (const [key,val] of Object.entries(deadlines)) {
  if (!validDay(val)) throw Error('请检查节日国内仓截止日 '+key);
}

function summarize(orders) {
  const groups = new Map();
  for (const o of orders) {
    if (o.missingSince || o.supplierInherited || !o.supplier) continue;
    const key = JSON.stringify([o.supplier,o.sn]);
    const po = groups.get(key) || {name:o.supplier,open:0,complete:true,onTime:true,hasEta:true,lead:0};
    const lead = days(o.orderDate,o.fullAt);
    if (o.wait>0 || lead==null || lead<0 || o.review) po.complete=false;
    if (o.wait>0) po.open+=o.wait;
    if (!o.firstEta) po.hasEta=false;
    if (o.fullAt>o.firstEta) po.onTime=false;
    po.lead=Math.max(po.lead,lead||0);
    groups.set(key,po);
  }
  const stats = new Map();
  for (const po of groups.values()) {
    const g = stats.get(po.name) || {name:po.name,open:0,leads:[],onTime:0,eligible:0};
    g.open+=po.open;
    if (po.complete) {
      g.leads.push(po.lead);
      if (po.hasEta) { g.eligible++; if (po.onTime) g.onTime++; }
    }
    stats.set(g.name,g);
  }
  for (const g of stats.values()) {
    g.leads.sort((a,b)=>a-b);
    g.count=g.leads.length;
    g.p80=g.count>=5 ? g.leads[Math.ceil(g.count*0.8)-1] : null;
    delete g.leads;
  }
  return stats;
}

function describe(o,today,stats) {
  const active=o.stage!=='closed';
  const alerts=[];
  const p80=!o.supplierInherited ? stats.get(o.supplier)?.p80 : null;
  const forecast=active && p80!=null && validDay(o.orderDate)
    ? new Date(Date.parse(o.orderDate)+p80*86400000).toISOString().slice(0,10) : '';
  const deadline=deadlines[o.seasonId] || '';
  if (o.review) alerts.push(o.review);
  if (o.missingSince) alerts.push('本轮领星未返回');
  if (!active && o.wait>0) alerts.push('结单仍有待到');
  if (active) {
    if (o.eta && o.eta<today) alerts.push('逾期 '+days(o.eta,today)+' 天');
    if (deadline && [today,o.eta,forecast].some(day=>day>deadline)) alerts.push('节日交期风险');
    if (days(o.orderDate,today)>90) alerts.push('超过 90 天');
    if (o.delays>=2) alerts.push('多次延期');
    if (o.arrived>0 && o.arrived<o.qty*.1 && o.wait>0) alerts.push('仅到少量');
    if (!o.eta) alerts.push('缺交期');
    if (o.supplierInherited) alerts.push('工厂待确认');
    if (!o.supplier) alerts.push('缺工厂');
  }
  const stage=o.arrived>0 && o.wait>0 && o.stage==='arrived'?'部分到货':labels[o.stage];
  return {key:o.key,sn:o.sn,sku:o.sku,name:o.cnName,pic:/^https?:\/\//i.test(o.picUrl)?o.picUrl:'',
    stage,status:o.stage,active,alerts,qty:o.qty,wait:o.wait,arrived:o.arrived,supplier:o.supplier,
    inherited:o.supplierInherited,season:o.seasonName,owner:o.principal,orderDate:o.orderDate,
    eta:o.eta,firstEta:o.firstEta,firstAt:o.firstAt,bulk:o.arrivedAt,ninety:o.ninetyAt,full:o.fullAt,
    forecast,deadline,warehouse:o.wh,updatedAt:o.updatedAt,missing:!!o.missingSince};
}

export function overview(payload,params) {
  const {orders,seasons,session,...health}=payload;
  const stats=summarize(orders);
  const rows=orders.map(o=>describe(o,payload.baseDate,stats));
  const key=params.get('key');
  if (key) {
    const row=rows.find(o=>o.key===key);
    if (!row) return {error:'未找到此明细'};
    const history=timeline(key,Number(params.get('before'))||Number.MAX_SAFE_INTEGER);
    return {row,history:history.map(e=>({id:e.id,time:e.time,actor:e.actor,changes:e.changes}))};
  }
  const q=(params.get('q')||'').trim().toLowerCase();
  const filter=rows.filter(o=>(!params.get('factory') || params.get('factory')===o.supplier) &&
    (!params.get('season') || params.get('season')===o.season) &&
    (!params.get('status') || params.get('status')===o.status) &&
    (!q || [o.sn,o.sku,o.name,o.owner,o.supplier,o.season,...o.alerts].join(' ').toLowerCase().includes(q)));
  const pending=filter.filter(o=>o.active&&!o.missing);
  const risk=filter.filter(o=>o.alerts.length);
  const done=filter.filter(o=>!o.active);
  const pool=({risk,done,all:filter,open:pending})[params.get('tab')] || pending;
  const selected=Array.isArray(pool)?pool:pending;
  selected.sort((a,b)=> Number(b.active)-Number(a.active) ||
    (a.active ? (a.eta||'9999').localeCompare(b.eta||'9999') : (b.full||'').localeCompare(a.full||'')) ||
    a.key.localeCompare(b.key));
  const limit=Math.min(300,Math.max(30,Number(params.get('limit'))||30));
  const offset=Math.max(0,Number(params.get('offset'))||0);
  return {health,canEdit:session.canEdit,open:pending.length,risk:risk.length,done:done.length,
    orderCount:new Set(pending.map(o=>o.sn)).size,wait:pending.reduce((a,o)=>a+o.wait,0),
    count:selected.length,rows:selected.slice(offset,offset+limit),labels,
    factories:[...new Set(rows.map(o=>o.supplier).filter(Boolean))].sort(),
    seasons:[...new Set(rows.map(o=>o.season).filter(Boolean))].sort(),
    performance:[...stats.values()].sort((a,b)=>b.open-a.open)};
}
