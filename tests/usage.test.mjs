import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { zstdCompressSync } from 'node:zlib';
import {accountLimits,contextUsage,projectCounts,quotaWindowName,compactTokens,TokenRateTracker} from '../public/usage.js';
import {LiveConnection} from '../public/reliability.js';

test('quota windows use durations rather than primary/secondary position and preserve unavailable values',()=>{
  const result=accountLimits({rateLimits:{primary:{usedPercent:99}},rateLimitsByLimitId:{codex:{
    primary:{usedPercent:79,windowDurationMins:10080,resetsAt:1792295913},secondary:null,
    credits:{balance:'58497.7',unlimited:false}}}});
  assert.equal(result.length,1);assert.deepEqual(result[0].windows,[{minutes:10080,remainingPercent:21,resetsAt:1792295913}]);
  assert.equal(result[0].credits.balance,'58497.7');
  assert.equal(accountLimits({rateLimits:{secondary:{usedPercent:0,windowDurationMins:300}}})[0].windows[0].remainingPercent,100);
  assert.equal(accountLimits({rateLimits:{primary:{usedPercent:null}}})[0].windows[0].remainingPercent,null);
  assert.equal(accountLimits({rateLimits:{primary:{usedPercent:110}}})[0].windows[0].remainingPercent,0);
  assert.equal(quotaWindowName(300),'5 小时额度');assert.equal(quotaWindowName(10080),'周额度');
});
test('context uses the latest call including cached tokens once, never cumulative conversation usage',()=>{
  const value=contextUsage({last_token_usage:{total_tokens:150304,cached_input_tokens:147584},total_token_usage:{total_tokens:274527731},model_context_window:258400},1000);
  assert.equal(value.usedTokens,150304);assert.equal(value.totalTokens,274527731);
  assert.ok(value.usedPercent>58 && value.usedPercent<59);assert.equal(value.updatedAt,1000);
  assert.equal(contextUsage({last:{totalTokens:10},modelContextWindow:null}).usedPercent,null);
  assert.equal(contextUsage({total:{totalTokens:999}}),null);
  assert.equal(contextUsage({last:{totalTokens:0},modelContextWindow:100}).usedPercent,0);
});
test('project completion excludes failures and running states and reports unread separately',()=>{
  assert.deepEqual(projectCounts([{status:'done',unread:true},{status:'done'},{status:'waiting_input',unread:true},{status:'failed',unread:true}]),{completed:2,running:1,unread:2});
});
test('account events stream independently from conversation history',()=>{
  const callbacks=new Map();const events=[];const stream={close(){},addEventListener:(name,cb)=>callbacks.set(name,cb)};
  const connection=new LiveConnection({createStream:()=>stream,onStatus:()=>{},onEvent:(type,data)=>events.push({type,data})});connection.connect();
  callbacks.get('account_usage')({data:JSON.stringify({deviceId:'local',buckets:[]})});
  assert.deepEqual(events,[{type:'account_usage',data:{deviceId:'local',buckets:[]}}]);
});

test('token rate uses reported output counters, stays scoped to the call turn/model and rejects missing or reset counters',()=>{
  const rates=new TokenRateTracker(),session={id:'one',tokenUsage:{turnId:'turn',model:'gpt-6.1-sol',updatedAt:1000,totalOutputTokens:100}};
  assert.equal(rates.observe(session),null);
  Object.assign(session.tokenUsage,{updatedAt:3000,totalOutputTokens:140});assert.equal(rates.observe(session),20);
  assert.equal(rates.observe(session),20,'rendering again cannot count tokens twice');
  Object.assign(session.tokenUsage,{model:'gpt-6-astra',updatedAt:4000,totalOutputTokens:180});assert.equal(rates.observe(session),null);
  Object.assign(session.tokenUsage,{updatedAt:6000,totalOutputTokens:10});assert.equal(rates.observe(session),null);
  assert.equal(rates.observe({id:'missing',tokenUsage:{usedTokens:500}}),null);
  const normalized=contextUsage({last:{totalTokens:30,outputTokens:10},total:{totalTokens:100,outputTokens:40}},5000,{turnId:'turn',model:'gpt-6-astra'});
  assert.equal(normalized.totalOutputTokens,40);assert.equal(normalized.model,'gpt-6-astra');
  assert.equal(compactTokens(100000000),'1亿');assert.equal(compactTokens(null),'—');
});

test('historical usage worker indexes token counts from compressed .jsonl.zst rollouts', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relay-usage-zst-'));
  let worker;
  t.after(async () => {
    if (worker) await worker.terminate();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const cacheFile = path.join(dir, 'usage.sqlite');
  const records = [
    { type: 'turn_context', timestamp: '2026-12-01T01:00:00.000Z', payload: { model: 'gpt-6.3-astra', turn_id: 'turn-1' } },
    { type: 'event_msg', timestamp: '2026-12-01T01:00:01.000Z', payload: { type: 'task_started', turn_id: 'turn-1' } },
    { type: 'event_msg', timestamp: '2026-12-01T01:00:05.000Z', payload: { type: 'token_count', info: {
      total_token_usage: { total_tokens: 1500, input_tokens: 1200, cached_input_tokens: 200, output_tokens: 300, reasoning_output_tokens: 50 },
      last_token_usage: { total_tokens: 1500, input_tokens: 1200, cached_input_tokens: 200, output_tokens: 300, reasoning_output_tokens: 50 }
    } } }
  ];
  const content = records.map(item => JSON.stringify(item)).join('\n');
  await writeFile(path.join(dir, 'rollout-zst.jsonl.zst'), zstdCompressSync(Buffer.from(content, 'utf8')));
  worker = new Worker(new URL('../src/historical-usage-worker.mjs', import.meta.url), { workerData: { cacheFile, roots: [dir] } });
  const result = await new Promise((resolve, reject) => {
    worker.on('message', msg => {
      if (msg.requestId !== 1) return;
      if (msg.type === 'result') resolve(msg.value);
      else if (msg.type === 'error') reject(new Error(msg.error));
    });
    worker.once('error', reject);
    worker.postMessage({ requestId: 1, type: 'scan' });
  });
  await worker.terminate();
  worker = null;
  assert.equal(result.files, 1);
  assert.equal(result.unreadableFiles, 0);
  assert.equal(result.totalTokens, 1500);
  assert.equal(result.models[0].model, 'gpt-6.3-astra');
  assert.equal(result.models[0].outputTokens, 300);
});
