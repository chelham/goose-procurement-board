import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'board-test-'));
Object.assign(process.env,{DATA_DIR:dir,SKU_PREFIXES:'HM',FEISHU_WEBHOOK_URL:'https://test.invalid',
  LINGXING_MCP_KEY:'',VIEW_PASSCODE:'',BUYER_TOKENS:'',BOARD_MODE:'lan',SEASON_DEADLINES:'{}'});
const {loadDb,saveDb,batch,updatePoTrack}=await import('../server/store.mjs');
const {ProcurementSyncService}=await import('../server/syncService.mjs');
const {timeline,backup,verifyFile}=await import('../server/database.mjs');
const {cnDay}=await import('../server/dates.mjs');
const {normalizeDateInput}=await import('../server/excel.mjs');
const {mapBitableStage,applyBitableRecords}=await import('../server/bitableSync.mjs');
const {flushOutbox}=await import('../server/outbox.mjs');
const {overview}=await import('../server/overview.mjs');
const {parseBuyerTokens}=await import('../server/auth.mjs');
const realFetch=global.fetch;
const svc=new ProcurementSyncService();
let qty=0,timeout=false,fail=true,calls=0,products=0,mode='normal';
global.fetch=async()=>{calls++;if(fail) throw Error('offline');return new Response('{"code":0}')};
const sku='HM100001-A',sn='PO260001',key=sn+'_'+sku;
const item=(sku,n)=>({sku,quantity_real:100,quantity_entry:n,quantity_receive:100-n,remark:'不可公开'});
svc.client={isConfigured:()=>true,action:async(name,p)=>{
  if(name==='products_list'){products++;return [{sku,pic_url:'img'}]}
  if(name!=='purchase_order_page_list')return [];
  if(timeout) throw Error('offline');
  if(mode==='invalid') return {oops:true};
  if(mode==='empty') return [];
  const one={order_sn:sn,order_time:'2026-01-01',status:2,item_list:[item(sku,qty),item('HM100001-B',0)]};
  if(mode==='many')return Array.from({length:Math.min(200,1201-p.offset)},(_,i)=>({...one,order_sn:'X'+(p.offset+i),item_list:[item(sku,0)]}));
  return [one];
}};
const sync=()=>svc.syncPurchaseOrders({force:true});
const payload=()=>svc.getBoardPayload({canView:true,canEdit:false});
const current=()=>payload().orders.find(o=>o.key===key);
after(()=>{global.fetch=realFetch;try{rmSync(dir,{recursive:true,force:true})}catch{}});
test('无预设编辑凭据，跨年和非法日期',()=>{
  assert.equal(parseBuyerTokens().size,0);
  assert.equal(normalizeDateInput('1-5','2026-12-26').value,'2027-01-05');
  assert.ok(normalizeDateInput('2026-02-30').invalid);
  assert.equal(cnDay(Date.parse('2026-12-25T17:00Z')),'2026-12-26');
});
test('失败、空页、格式变化都不会替换有效订单',async()=>{
  assert.ok((await sync()).ok);
  const stamp=payload().lastSyncAt;
  timeout=true;
  assert.equal((await sync()).ok,false);
  timeout=false;
  for (mode of ['empty','invalid']) assert.equal((await sync()).ok,false);
  mode='normal';
  assert.equal(payload().orders.length,2);
  assert.equal(payload().lastSyncAt,stamp);
  assert.equal(products,1);
  assert.equal(current().remark,'');
});
test('小批先到，次日到齐，通知持久化并补发',async()=>{
  qty=2;
  assert.ok((await sync()).ok);
  assert.equal(current().arrivedAt,'');
  assert.equal(payload().pendingPush,1);
  assert.equal(calls,1);
  const first=loadDb().arrivalHistory[key][0];
  first.time='2026-12-21T02:00:00Z';first.date='2026-12-21';
  fail=false;
  await flushOutbox(true);
  assert.equal(payload().pendingPush,0);
  qty=100;
  assert.ok((await sync()).ok);
  assert.equal(current().arrivedAt,cnDay());
  assert.equal(current().stage,'closed');
  assert.equal(calls,3);
  await sync();
  assert.equal(calls,3);
});
test('实收冲回后重开，仍有 20 件且进入复核',async()=>{
  qty=80;
  await sync();
  assert.equal(current().wait,20);
  assert.notEqual(current().stage,'closed');
  assert.ok(current().review);
  assert.equal(overview(payload(),new URLSearchParams()).orderCount,1);
});
test('飞书精确匹配，禁止一对多及错误写入签收日',()=>{
  assert.equal(mapBitableStage('待生产'),'scheduling');
  assert.equal(mapBitableStage('未排单'),'ordered');
  const result=applyBitableRecords({records:Array.from({length:50},()=>({sn,sku:'HM100001-错',supplier:'A'}))});
  assert.equal(result.unmatched,50);
  assert.equal(result.unmatchedSamples.length,20);
  assert.equal(applyBitableRecords({records:[{sn,sku:'HM100001',supplier:'A'}]}).updated,0);
  const rec={sn,sku:'HM100001-B',stageText:'已到货',eta:'2099-01-05'};
  assert.equal(applyBitableRecords({records:[rec]}).updated,1);
  assert.ok(!loadDb().poTrack[sn+'_HM100001-B'].arrivedAt);
});
test('操作历史超过300条可追溯，失败的批次不会部分生效',()=>{
  const rev=loadDb().revision;
  batch(()=>{for(let i=0;i<310;i++)updatePoTrack({sn,sku,note:'模拟'+i})});
  assert.equal(loadDb().revision,rev+1);
  let rows=[],before;
  for(let i=0;i<4;i++){const r=timeline(key,before);rows.push(...r);before=r.at(-1)?.id}
  assert.ok(rows.length>310);
  assert.throws(()=>batch(()=>{updatePoTrack({sn,sku,note:'回滚'});throw Error('stop')}));
  assert.equal(loadDb().poTrack[key].note,'模拟309');
  assert.equal(current().note,'');
  verifyFile(backup());
});
test('分页覆盖超过1200张订单，不使用未来的工厂归属',async()=>{
  loadDb().cache.orders=[];
  mode='many';qty=0;
  assert.equal((await sync()).count,1201);
  const o=loadDb().cache.orders.at(-1);o.orderDate='2026-02-01';
  updatePoTrack({sn:o.sn,sku,supplier:'工厂 B'});
  assert.equal(payload().orders[0].supplier,'');
});
test('隔离子进程验证旧版迁移、重启及数据损坏',()=>{
  const env={...process.env,DATA_DIR:mkdtempSync(join(dir,'import-'))};
  const p=join(env.DATA_DIR,'board-db.json');
  const run=()=>spawnSync(process.execPath,['--input-type=module','-e',
    "import {loadDb} from './server/store.mjs'; console.log(loadDb().poTrack.test.note)"],{env,encoding:'utf8'});
  writeFileSync(p,'invalid');
  assert.notEqual(run().status,0);
  writeFileSync(p,JSON.stringify({poTrack:{test:{note:'legacy'}},cache:{orders:[]}}));
  const r=run();assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout.trim(),'legacy');
  assert.equal(run().stdout.trim(),'legacy');
  assert.match(readFileSync(p,'utf8'),/legacy/);
  writeFileSync(join(env.DATA_DIR,'board.sqlite'),'invalid');
  assert.notEqual(run().status,0);
});
