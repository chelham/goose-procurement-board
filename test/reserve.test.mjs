import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('已建先预占，出库只扣一次，手工计划同店去重',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'reserve-'));
  process.env.DATA_DIR=dir;
  process.env.LX_TOOL_FBA_SHIPMENTS='';
  process.env.LX_TOOL_WAREHOUSE_INV='';
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {loadDb}=await import('../server/store.mjs');
  const {syncWarehouseAndShipmentsFromLingxing:sync,getWarehousePayload,resolveShipmentAnomaly}=await import('../server/inventoryService.mjs');
  const {LingxingMcpClient}=await import('../server/mcpClient.mjs');
  const client=new LingxingMcpClient({apiKey:'fake'});
  const db=loadDb(),sku='HM100102_PKZH';
  db.warehouse.stockBySku[sku]={physicalQty:166,fbmReserveQty:0};
  let state='WORKING',qty=40,fail=false,id='FBA1';
  let fallback=false;
  client.callTool=async(name,{toolId,params})=>{
    if(toolId==='amazon_sc_seller_list') return fallback ? {list:[]} : [{sid:1}];
    if(toolId==='ad_auth_shops')return {list:[{profile_id:99},{sid:'1',alias:'Giga'},{sid:1}]};
    if(toolId==='inventory_detail_list') return [{sku,good_num:166}];
    if(toolId==='get_fba_shipment_list'){
      if(fail) throw Error('offline');
      assert.equal(params.sids,'1');
      assert.equal(params.search_field_time,'create_date');
      return {list:[{shipment_id:id,shipment_status:state,item_list:state==='CANCELLED'?[]:[{msku:'CCT_HM100102_PK',quantity_shipped:qty}]}]};
    }
    return [];
  };
  async function check(physical,reserved){
    const r=await sync(client);
    if(!fail)assert.deepEqual(r.warnings,[]);
    else assert.match(r.warnings.join(),/offline/);
    const row=getWarehousePayload().items.find(i=>i.sku===sku);
    assert.deepEqual([row.physicalQty,row.fbaPlannedQty,row.availableForFba,row.erpStockQty],[physical,reserved,physical-reserved,166]);
  }
  await check(166,40);
  fallback=true;
  await check(166,40);
  assert.throws(()=>resolveShipmentAnomaly({shipmentId:id,action:'confirm'}));
  qty=30;await check(166,30);
  fail=true;await check(166,30);fail=false;
  state='CANCELLED';await check(166,0);
  id='FBA2';state='WORKING';
  db.fbaPlans=[{id:'1',status:'locked',items:[{shop:'giga',sku,channels:{us_air:50}}]}];
  await check(166,50);
  state='SHIPPED';await check(136,20);await check(136,20);
  assert.equal(db.warehouse.ledger.length,1);
  id='FBA3';state='SHIPPED';qty=60;await check(136,60);
  assert.equal(db.warehouse.shipmentEvents[id].reconcileStatus,'pending_review');
});
