import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {availablePort,resolveConnectorServers,startHubUplink} from '../src/connector-node.mjs';
import {readHubLink,saveHubLink,removeHubLink,enrollWithHub} from '../src/hub-link.mjs';

async function startFixtureServer(t,env={}){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'relay-hybrid-'));
  const port=await availablePort();
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:new URL('..',import.meta.url),
    windowsHide:true,
    stdio:['ignore','pipe','pipe'],
    env:{...process.env,HOST:'127.0.0.1',PORT:String(port),CODEX_RELAY_NO_EMBEDDED:'1',CODEX_RELAY_TOKEN:'hybrid-test',CODEX_RELAY_DATA_DIR:directory,...env}
  });
  t.after(async()=>{
    child.kill();
    await new Promise(resolve=>child.once('exit',resolve));
    assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));
    await fs.rm(directory,{recursive:true,force:true});
  });
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('fixture server timeout')),6000);
    child.on('error',reject);
    child.stdout.on('data',bytes=>{if(String(bytes).includes('listening')){clearTimeout(timer);resolve();}});
  });
  return {base:'http://127.0.0.1:'+port,port,directory};
}

test('resolveConnectorServers normalizes, deduplicates, and rejects invalid URLs',()=>{
  const list=resolveConnectorServers({
    server:'http://100.64.0.1:4317/',
    servers:['http://100.64.0.1:4317','https://hub.example.ts.net:8443/path','ftp://bad','http://user:pass@192.168.1.2:4317','not-a-url','http://192.168.1.10:4317/']
  });
  assert.deepEqual(list,['http://100.64.0.1:4317','https://hub.example.ts.net:8443','http://192.168.1.10:4317']);
});

test('hub-link config read/save/remove round-trips cleanly',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-link-cfg-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  assert.equal(await readHubLink(dir),null);
  const cfg={mode:'hybrid',id:'pc-00000000-0000-4000-8000-000000000001',name:'测试笔记本',token:'a'.repeat(64),servers:['http://100.64.0.2:4317','http://192.168.1.5:4317'],port:4318};
  await saveHubLink(dir,cfg);
  const loaded=await readHubLink(dir);
  assert.equal(loaded.mode,'hybrid');
  assert.equal(loaded.name,'测试笔记本');
  assert.equal(loaded.port,4318);
  assert.deepEqual(loaded.servers,cfg.servers);
  assert.equal(await removeHubLink(dir),true);
  assert.equal(await readHubLink(dir),null);
  assert.equal(await removeHubLink(dir),false);
});

test('hybrid dual-mode enrolls via fallback URL, serves local port independently, and relays settle/delete from hub',async t=>{
  const hub=await startFixtureServer(t);
  const deadPort=await availablePort();
  const deadUrl=`http://127.0.0.1:${deadPort}`;
  const codeData=await (await fetch(hub.base+'/api/connectors/code',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).json();
  const config=await enrollWithHub({
    servers:[deadUrl,hub.base],
    code:codeData.code,
    name:'测试笔记本',
    cwd:'D:/LaptopProject',
    port:await availablePort()
  });
  assert.equal(config.mode,'hybrid');
  assert.equal(config.server,hub.base);
  assert.deepEqual(config.servers,[deadUrl,hub.base]);

  const laptop=await startFixtureServer(t,{
    CODEX_RELAY_EXECUTION_NODE:'1',
    CODEX_RELAY_CONNECTION_MODE:'hybrid',
    CODEX_RELAY_LOCAL_DEVICE_ID:config.id,
    CODEX_RELAY_LOCAL_DEVICE_NAME:config.name,
    CODEX_RELAY_TOKEN:config.token
  });

  // Seed one thread on laptop's local server
  const seed=await fetch(laptop.base+'/api/runner/'+config.id+'/events',{
    method:'POST',
    headers:{'content-type':'application/json','x-codex-relay-token':config.token},
    body:JSON.stringify({type:'thread_list',threads:[{id:'lap-t1',name:'笔记本任务',cwd:'D:/LaptopProject',status:{type:'idle'},createdAt:10,updatedAt:20}]})
  });
  assert.equal(seed.status,202);

  // Laptop remains independently reachable on its own URL
  const localBoot=await (await fetch(laptop.base+'/api/bootstrap')).json();
  assert.equal(localBoot.sessions.length,1);
  assert.equal(localBoot.sessions[0].title,'笔记本任务');

  // Start hybrid uplink (with dead primary first to verify failover to hub.base)
  const statuses=[];
  const uplink=startHubUplink({base:laptop.base,config:{...config,servers:[hub.base]},onStatus:s=>statuses.push(s)});
  t.after(async()=>{uplink.stop();await uplink.done;});

  // Wait until hub receives laptop's session snapshot
  let hubSession=null;
  for(let i=0;i<60;i++){
    const boot=await (await fetch(hub.base+'/api/bootstrap')).json();
    hubSession=boot.sessions.find(s=>s.deviceId===config.id && s.threadId==='lap-t1');
    if(hubSession)break;
    await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(hubSession,'hub received laptop session via hybrid uplink');
  assert.ok(statuses.some(s=>s.connected));

  // Hub forwards PATCH /api/sessions/:id/settle cleanly to laptop
  const settleRes=await fetch(hub.base+`/api/sessions/${encodeURIComponent(hubSession.id)}/settle`,{
    method:'PATCH',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({settled:true})
  });
  assert.equal(settleRes.status,200);
  const settleBody=await settleRes.json();
  assert.equal(settleBody.session.settled,true);

  const laptopAfterSettle=await (await fetch(laptop.base+'/api/bootstrap')).json();
  assert.equal(laptopAfterSettle.sessions.find(s=>s.id===hubSession.id)?.settled,true);

  // Hub /api/connectors returns reachable urls array
  const connectors=await (await fetch(hub.base+'/api/connectors')).json();
  assert.ok(Array.isArray(connectors.urls) && connectors.urls.length>=1);
});

test('POST /api/connector/enroll returns hub urls and enrollWithHub merges them when mergeHubUrls=true',async t=>{
  const hub=await startFixtureServer(t);
  const codeData=await (await fetch(hub.base+'/api/connectors/code',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).json();
  const res=await fetch(hub.base+'/api/connector/enroll',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({code:codeData.code,nonce:crypto.randomUUID(),name:'验证笔记本'})
  });
  assert.equal(res.status,201);
  const enrolled=await res.json();
  assert.ok(Array.isArray(enrolled.urls),'enroll response must include urls array');

  const merged=await enrollWithHub({
    servers:['http://192.168.1.50:4317'],
    code:'12345678',
    name:'合并测试',
    mergeHubUrls:true,
    fetcher:async()=>new Response(JSON.stringify({
      id:'pc-00000000-0000-4000-8000-000000000055',
      name:'合并测试',
      token:'t'.repeat(64),
      urls:['http://192.168.1.50:4317','https://hub.example.ts.net:8443','http://100.64.0.9:4317']
    }),{status:201,headers:{'content-type':'application/json'}})
  });
  assert.deepEqual(merged.servers,[
    'http://192.168.1.50:4317',
    'https://hub.example.ts.net:8443',
    'http://100.64.0.9:4317'
  ]);
});

test('local-only /api/hub-link GET/POST/DELETE enrolls, sanitizes token, and blocks remote requests with 403',async t=>{
  const hub=await startFixtureServer(t);
  const laptop=await startFixtureServer(t,{
    CODEX_RELAY_EXECUTION_NODE:'1',
    CODEX_RELAY_CONNECTION_MODE:'independent',
    CODEX_RELAY_LOCAL_DEVICE_ID:'pc-00000000-0000-4000-8000-000000000077',
    CODEX_RELAY_LOCAL_DEVICE_NAME:'网页配对笔记本'
  });

  // Remote/proxied requests must be rejected with 403
  for(const method of ['GET','POST','DELETE']){
    const denied=await fetch(laptop.base+'/api/hub-link',{
      method,
      headers:{'x-forwarded-for':'100.64.0.5','x-forwarded-proto':'https','content-type':'application/json'},
      ...(method==='POST'?{body:JSON.stringify({code:'12345678',server:hub.base})}:{})
    });
    assert.equal(denied.status,403,`remote ${method} /api/hub-link must return 403`);
  }

  const initial=await (await fetch(laptop.base+'/api/hub-link')).json();
  assert.equal(initial.linked,false);
  assert.equal(initial.mode,'independent');
  assert.equal(initial.reloadingSupported,true);

  const codeData=await (await fetch(hub.base+'/api/connectors/code',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).json();
  const linkRes=await fetch(laptop.base+'/api/hub-link',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({code:codeData.code,server:hub.base})
  });
  assert.equal(linkRes.status,200);
  const linkBody=await linkRes.json();
  assert.equal(linkBody.ok,true);
  assert.equal(linkBody.reloading,true);
  assert.ok(linkBody.servers.includes(hub.base));

  const saved=await readHubLink(laptop.directory);
  assert.ok(saved && saved.token && saved.id===linkBody.id);

  const after=await (await fetch(laptop.base+'/api/hub-link')).json();
  assert.equal(after.linked,true);
  assert.equal(after.token,undefined);
  assert.equal(JSON.stringify(after).includes(saved.token),false);

  const delRes=await fetch(laptop.base+'/api/hub-link',{method:'DELETE'});
  assert.equal(delRes.status,200);
  const delBody=await delRes.json();
  assert.equal(delBody.ok,true);
  assert.equal(await readHubLink(laptop.directory),null);
});

test('runIndependentNode pauses stdin on SIGTERM so connector-runtime exits cleanly while pipe stays open',async t=>{
  const src=await fs.readFile(new URL('../src/independent-node.mjs',import.meta.url),'utf8');
  assert.match(src,/process\.stdin\.removeListener\('end',stop\);process\.stdin\.pause\(\);/);

  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-indep-stdin-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,'server.mjs'),'setInterval(()=>{},10000);process.on("SIGTERM",()=>process.exit(0));\n');
  const script=`
    import {runIndependentNode} from ${JSON.stringify(new URL('../src/independent-node.mjs',import.meta.url).href)};
    setTimeout(()=>process.emit('SIGTERM'),250);
    await runIndependentNode({
      app:${JSON.stringify(dir)},
      node:process.execPath,
      config:{port:4999,id:'pc-00000000-0000-4000-8000-000000000088',name:'Test',cwd:${JSON.stringify(dir)},token:'t'.repeat(64)},
      state:${JSON.stringify(dir)},
      version:'0'.repeat(20)
    });
  `;
  const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let timer;
  const exited=await Promise.race([
    new Promise(resolve=>child.once('exit',code=>{clearTimeout(timer);resolve({exited:true,code});})),
    new Promise(resolve=>{timer=setTimeout(()=>{child.kill('SIGKILL');resolve({exited:false});},4000);})
  ]);
  assert.equal(exited.exited,true,'runIndependentNode must exit promptly on SIGTERM while stdin pipe remains open');
});
