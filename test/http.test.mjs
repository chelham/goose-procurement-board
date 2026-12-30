import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {mkdtempSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('云端启动、登录隔离、乐观锁、预览冲突、恢复',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'goose-http-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const listener=net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  listener.close();
  const origin='https://board.invalid';
  const env={...process.env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:dir,BOARD_MODE:'cloud',PUBLIC_ORIGIN:origin,
    VIEW_PASSCODE:'',BUYER_TOKENS:'buyer:123456',LINGXING_MCP_KEY:'',FEISHU_WEBHOOK_URL:'',SEASON_DEADLINES:'{}'};
  const run=(args)=>spawnSync(process.execPath,args,{env,encoding:'utf8',timeout:5000});
  const bad=run(['server/index.mjs']);
  assert.notEqual(bad.status,0);
  assert.match(bad.stderr,/查阅口令/);
  env.VIEW_PASSCODE='viewer-test-only';
  const key='PO1_HM100000';
  writeFileSync(join(dir,'board-db.json'),JSON.stringify({cache:{orders:[{sn:'PO1',sku:'HM100000',key,qty:10,wait:10,arrived:0,orderDate:'2026-01-01',remark:'private'}]},poTrack:{[key]:{note:'private'}}}));
  const child=spawn(process.execPath,['server/index.mjs'],{env,stdio:['ignore','pipe','inherit','ipc']});
  t.after(()=>{if(child.exitCode===null&&!child.killed)child.kill()});
  await once(child.stdout,'data');
  const base='http://127.0.0.1:'+port;
  const request=(path,body,cookie='',extra={})=>fetch(base+path,{headers:{cookie,origin,'content-type':'application/json','x-forwarded-proto':'https',...extra},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  const login=async(type,passcode)=>{
    const res=await request('/api/auth/login',{type,passcode});
    assert.equal(res.status,200);
    const cookie=res.headers.get('set-cookie');
    assert.match(cookie,/Secure/);
    return cookie.split(';')[0];
  };
  assert.equal((await fetch(base+'/api/overview')).status,403);
  assert.equal((await request('/api/overview')).status,401);
  assert.equal((await request('/api/auth/login',{type:'viewer',passcode:env.VIEW_PASSCODE},'',{origin:'https://other.invalid'})).status,403);
  const view=await login('viewer',env.VIEW_PASSCODE);
  const buyer=await login('buyer','123456');
  assert.equal((await request('/api/overview',null,view)).status,200);
  assert.doesNotMatch(await (await request('/api/board',null,view)).text(),/private/);
  assert.equal((await request('/api/po/update',{},view)).status,403);
  const update={sn:'PO1',sku:'HM100000',stage:'producing',expected:''};
  assert.equal((await request('/api/po/update',update,buyer)).status,200);
  assert.equal((await request('/api/po/update',update,buyer)).status,409);
  const file={contentBase64:Buffer.from('采购单号,SKU,供应商\nPO1,HM100000,工厂A').toString('base64')};
  const preview=await (await request('/api/po/import',{...file,dryRun:true},buyer)).json();
  assert.equal(preview.willUpdateCount,1);
  assert.equal((await request('/api/po/import',{...file,revision:preview.revision},buyer)).status,200);
  assert.equal((await request('/api/po/import',{...file,revision:preview.revision},buyer)).status,409);
  assert.equal((await request('/api/auth/logout',{},view)).headers.getSetCookie().length,2);
  const exited = once(child,'exit');
  child.disconnect(); // Windows kill() skips SQLite cleanup.
  await exited;
  const copy=join(dir,'backups',readdirSync(join(dir,'backups')).find(f=>f.startsWith('daily-')));
  const restored=run(['scripts/restore.mjs',copy,'--apply']);
  assert.equal(restored.status,0,restored.stderr);
  const check=run(['--input-type=module','-e',"import {loadDb} from './server/store.mjs'; console.log(loadDb().poTrack.PO1_HM100000.stage||'original')"]);
  assert.equal(check.stdout.trim(),'original');
});

test('两种布局的内嵌脚本均可编译',async()=>{
  const {readFileSync}=await import('node:fs');
  for (const name of ['index','mobile']) {
    const html=readFileSync('public/'+name+'.html','utf8');
    for (const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(code);
  }
});
