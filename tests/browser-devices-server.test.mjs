import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {request} from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('only local admin manages grants; selective revocation ends live SSE and denies further requests',{timeout:15_000},async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'relay-browser-devices-'));
  const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const origin='https://relay.test-tail.ts.net';
  fs.writeFileSync(path.join(directory,'network.json'),JSON.stringify({externalOrigin:origin,privateOrigin:origin+':8443',accessMode:'hybrid'}));
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),windowsHide:true,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),CODEX_RELAY_TOKEN:'test-token',CODEX_RELAY_NO_EMBEDDED:'1',CODEX_RELAY_DATA_DIR:directory}});
  t.after(async()=>{const stopped=new Promise(resolve=>child.once('exit',resolve));child.kill();await stopped;assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));fs.rmSync(directory,{recursive:true,force:true});});
  await new Promise((resolve,reject)=>{child.once('error',reject);child.stdout.on('data',chunk=>{if(String(chunk).includes('listening'))resolve();});});
  const base=`http://127.0.0.1:${port}`;
  const proxy=privateRoute=>({host:new URL(origin+(privateRoute ? ':8443' : '')).host,origin:origin+(privateRoute ? ':8443' : ''),'x-forwarded-proto':'https'});
  const send=(endpoint,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
    const req=request(base+endpoint,{method,headers:{'content-type':'application/json',...headers}},res=>{
      let text='';res.setEncoding('utf8');res.on('data',chunk=>text+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,json:JSON.parse(text)}));
    });req.on('error',reject);req.end(body===undefined ? undefined : JSON.stringify(body));
  });
  const grant=async(name,privateRoute)=>{
    const info=(await send('/api/phone')).json;
    const result=await send('/api/access/pair',{method:'POST',headers:proxy(privateRoute),body:{code:info.code,deviceName:name}});
    assert.equal(result.status,200);return {...proxy(privateRoute),cookie:result.headers['set-cookie'][0].split(';')[0]};
  };
  const phone=await grant('鸿蒙手机',false),laptop=await grant('笔记本',true);
  for(const headers of [phone,laptop]) {
    const initial=await send('/api/bootstrap',{headers});
    assert.deepEqual(initial.json.access,{required:false,local:false});
    assert.ok(Array.isArray(initial.json.sessions));assert.equal(initial.headers['cache-control'],'no-store');
  }
  const devices=(await send('/api/access/devices')).json.devices;
  const phoneId=devices.find(device=>device.name==='鸿蒙手机').id;
  for(const headers of [proxy(false),phone,laptop]){
    assert.equal((await send('/api/access/devices',{headers})).status,403);
    assert.equal((await send('/api/access/devices/'+phoneId,{method:'DELETE',headers})).status,403);
    assert.equal((await send('/api/access/code',{method:'POST',headers,body:{}})).status,403);
  }
  assert.equal((await send('/api/access/devices/'+phoneId,{method:'PATCH',body:{name:'常用手机'}})).status,200);
  let streamText='';
  const stream=await new Promise((resolve,reject)=>{
    const req=request(base+'/api/events',{headers:phone},res=>{res.setEncoding('utf8');res.on('data',chunk=>streamText+=chunk);resolve(res);});
    req.on('error',reject);req.end();t.after(()=>req.destroy());
  });
  assert.equal(stream.statusCode,200);
  const ended=new Promise(resolve=>stream.once('end',resolve));
  assert.equal((await send('/api/access/devices/'+phoneId,{method:'DELETE'})).status,200);
  await ended;assert.match(streamText,/event: access_revoked/);const finalText=streamText;
  for(const endpoint of ['/api/sessions','/api/events','/api/uploads/missing'])assert.equal((await send(endpoint,{headers:phone})).status,401);
  assert.equal((await send('/api/access',{headers:phone})).json.required,true);
  assert.deepEqual((await send('/api/bootstrap',{headers:phone})).json,{access:{required:true,local:false}});
  assert.equal((await send('/api/sessions',{headers:laptop})).status,200);
  await send('/api/runner/local/events',{method:'POST',headers:{'x-codex-relay-token':'test-token'},body:{type:'thread_list',threads:[{id:'fixture',cwd:directory,status:{type:'idle'}}]}});
  assert.equal(streamText,finalText);
  assert.equal((await send('/api/access/devices',{method:'DELETE'})).status,200);
  assert.equal((await send('/api/sessions',{headers:laptop})).status,401);
  assert.equal((await send('/api/sessions')).status,200);
});

test('Round 51: privacy mode pairing, remote PATCH toggle via SSE, no-store enforcement, ETag/304, and logout wipe',{timeout:15_000},async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'relay-privacy-mode-'));
  const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const origin='https://relay.privacy-tail.ts.net';
  fs.writeFileSync(path.join(directory,'network.json'),JSON.stringify({externalOrigin:origin,privateOrigin:origin+':8443',accessMode:'hybrid'}));
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),windowsHide:true,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),CODEX_RELAY_TOKEN:'privacy-token',CODEX_RELAY_NO_EMBEDDED:'1',CODEX_RELAY_DATA_DIR:directory}});
  t.after(async()=>{const stopped=new Promise(resolve=>child.once('exit',resolve));child.kill();await stopped;assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));fs.rmSync(directory,{recursive:true,force:true});});
  await new Promise((resolve,reject)=>{child.once('error',reject);child.stdout.on('data',chunk=>{if(String(chunk).includes('listening'))resolve();});});
  const base=`http://127.0.0.1:${port}`;
  const proxy={host:new URL(origin).host,origin,'x-forwarded-proto':'https'};
  const send=(endpoint,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
    const req=request(base+endpoint,{method,headers:{'content-type':'application/json',...headers}},res=>{
      let text='';res.setEncoding('utf8');res.on('data',chunk=>text+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text,json:text?JSON.parse(text):null}));
    });req.on('error',reject);req.end(body===undefined ? undefined : JSON.stringify(body));
  });

  // Seed a session + history so we can verify history caching & privacy no-store.
  await send('/api/runner/local/events',{method:'POST',headers:{'x-codex-relay-token':'privacy-token'},body:{type:'thread_list',threads:[{id:'p1',cwd:directory,status:{type:'idle'}}]}});
  const session=(await send('/api/sessions')).json.sessions[0];
  await send('/api/runner/local/events',{method:'POST',headers:{'x-codex-relay-token':'privacy-token'},body:{type:'thread_history',sessionId:session.id,threadId:'p1',turnCount:1,messageCount:1,turns:[{id:'t1',status:'completed',itemCount:1}],items:[{id:'u1',turnId:'t1',role:'user',text:'hello'}]}});

  // Toggle code-level privacy default without rotating the 8-digit code.
  const firstCode=(await send('/api/phone')).json;
  const flipped=(await send('/api/access/code',{method:'POST',body:{rotate:false,privacyMode:true}})).json;
  assert.equal(flipped.code,firstCode.code);
  assert.equal(flipped.privacyMode,true);

  const pairRes=await send('/api/access/pair',{method:'POST',headers:proxy,body:{code:flipped.code,deviceName:'公司浏览器'}});
  assert.equal(pairRes.status,200);
  assert.equal(pairRes.json.privacyMode,true);
  const company={...proxy,cookie:pairRes.headers['set-cookie'][0].split(';')[0]};

  // Privacy browser sees privacyMode:true and receives no ETag on bootstrap/history.
  const privBoot=await send('/api/bootstrap',{headers:company});
  assert.deepEqual(privBoot.json.access,{required:false,local:false,privacyMode:true});
  assert.equal(privBoot.headers['cache-control'],'no-store');
  assert.equal(privBoot.headers.etag,undefined);

  const histUrl=`/api/sessions/${session.id}/history?maxTurns=5&sync=1&detail=summary`;
  const privHist=await send(histUrl,{headers:company});
  assert.equal(privHist.status,200);
  assert.equal(privHist.headers['cache-control'],'no-store');
  assert.equal(privHist.headers.etag,undefined);

  // Local (non-privacy) browser gets ETag + 304 Not Modified on history & bootstrap.
  const localBoot=await send('/api/bootstrap');
  assert.equal(localBoot.status,200);
  assert.ok(localBoot.headers.etag);
  const localBoot304=await send('/api/bootstrap',{headers:{'if-none-match':localBoot.headers.etag}});
  assert.equal(localBoot304.status,304);
  assert.equal(localBoot304.text,'');

  const localHist=await send(histUrl);
  assert.equal(localHist.status,200);
  assert.equal(localHist.headers['cache-control'],'private, max-age=0, must-revalidate');
  assert.ok(localHist.headers.etag);
  const localHist304=await send(histUrl,{headers:{'if-none-match':localHist.headers.etag}});
  assert.equal(localHist304.status,304);
  assert.equal(localHist304.text,'');

  // Open SSE stream for company browser and verify remote PATCH toggles privacy_mode live.
  const deviceId=(await send('/api/access/devices')).json.devices.find(d=>d.name==='公司浏览器').id;
  let sseText='';
  const sseRes=await new Promise((resolve,reject)=>{
    const req=request(base+'/api/events',{headers:company},res=>{res.setEncoding('utf8');res.on('data',chunk=>sseText+=chunk);resolve(res);});
    req.on('error',reject);req.end();t.after(()=>req.destroy());
  });
  assert.equal(sseRes.statusCode,200);
  const toggledOff=await send('/api/access/devices/'+deviceId,{method:'PATCH',body:{privacyMode:false}});
  assert.equal(toggledOff.status,200);
  assert.equal(toggledOff.json.devices.find(d=>d.id===deviceId).privacyMode,false);
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.match(sseText,/event: privacy_mode/);
  assert.match(sseText,/"privacyMode":false/);

  // Re-enable privacy mode, then self-logout wipes cookie & sends Clear-Site-Data over HTTPS.
  await send('/api/access/devices/'+deviceId,{method:'PATCH',body:{privacyMode:true}});
  const ended=new Promise(resolve=>sseRes.once('end',resolve));
  const logoutRes=await send('/api/access/logout',{method:'POST',headers:company,body:{}});
  assert.equal(logoutRes.status,200);
  assert.match(logoutRes.headers['set-cookie'][0],/Max-Age=0/);
  assert.match(logoutRes.headers['clear-site-data'] || '',/"cache"/);
  assert.match(logoutRes.headers['clear-site-data'] || '',/"storage"/);
  await ended;
  assert.match(sseText,/event: access_revoked/);
  assert.match(sseText,/"clearData":true/);
  assert.equal((await send('/api/sessions',{headers:company})).status,401);
});
