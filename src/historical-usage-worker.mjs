import {parentPort,workerData} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readdir,stat,open,mkdir} from 'node:fs/promises';
import {createZstdDecompress} from 'node:zlib';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {normalizeUsageRange} from '../public/usage-range.js';

const BUCKET_MS = 1_800_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function normalizeTzOffset(value) {
  const num = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isInteger(num) || Math.abs(num) > 840) {
    return new Date().getTimezoneOffset();
  }
  return num;
}

function buildSeries(range, conn, useBuckets, tzOffsetMinutes, bounds) {
  const tzOffsetMs = tzOffsetMinutes * 60_000;
  if (!range && (!bounds?.calls || bounds.firstAt == null || bounds.lastAt == null)) {
    return { resolution: 'day', tzOffsetMinutes, points: [] };
  }
  const spanMs = range ? (range.to - range.from) : Math.max(0, bounds.lastAt - bounds.firstAt);
  let resolution = range && spanMs <= 48 * HOUR_MS ? 'hour' : 'day';
  let startSlotMs;
  let endSlotMs;
  let slotMs;
  let slotOf;
  if (resolution === 'hour') {
    slotMs = HOUR_MS;
    startSlotMs = Math.floor(range.from / HOUR_MS) * HOUR_MS;
    endSlotMs = Math.ceil(range.to / HOUR_MS) * HOUR_MS;
    slotOf = (ts) => Math.floor(ts / HOUR_MS) * HOUR_MS;
  } else {
    const minTs = range ? range.from : bounds.firstAt;
    const maxTs = range ? (range.to - 1) : bounds.lastAt;
    const startDayIdx = Math.floor((minTs - tzOffsetMs) / DAY_MS);
    const endDayIdx = Math.floor((maxTs - tzOffsetMs) / DAY_MS) + 1;
    if (!range && (endDayIdx - startDayIdx) > 400) {
      resolution = 'week';
      slotMs = WEEK_MS;
      startSlotMs = startDayIdx * DAY_MS + tzOffsetMs;
      const weekCount = Math.max(1, Math.ceil((endDayIdx - startDayIdx) / 7));
      endSlotMs = startSlotMs + weekCount * WEEK_MS;
      slotOf = (ts) => {
        const dayIdx = Math.floor((ts - tzOffsetMs) / DAY_MS);
        const weekIdx = Math.floor((dayIdx - startDayIdx) / 7);
        return startSlotMs + weekIdx * WEEK_MS;
      };
    } else {
      slotMs = DAY_MS;
      startSlotMs = startDayIdx * DAY_MS + tzOffsetMs;
      endSlotMs = endDayIdx * DAY_MS + tzOffsetMs;
      slotOf = (ts) => Math.floor((ts - tzOffsetMs) / DAY_MS) * DAY_MS + tzOffsetMs;
    }
  }
  const bySlot = new Map();
  const points = [];
  for (let at = startSlotMs; at < endSlotMs; at += slotMs) {
    const point = { at, totalTokens: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, calls: 0 };
    bySlot.set(at, point);
    points.push(point);
  }
  if (!bounds?.calls) return { resolution, tzOffsetMinutes, points };
  if (useBuckets) {
    const where = range ? 'WHERE bucket>=? AND bucket<?' : '';
    const args = range ? [Math.floor(range.from / BUCKET_MS), Math.floor(range.to / BUCKET_MS)] : [];
    const rows = conn.prepare(`SELECT bucket,SUM(total) totalTokens,SUM(input) inputTokens,SUM(cached) cachedInputTokens,SUM(output) outputTokens,SUM(reasoning) reasoningTokens,SUM(calls) calls FROM usage_buckets ${where} GROUP BY bucket ORDER BY bucket ASC`).all(...args);
    for (const row of rows) {
      const target = bySlot.get(slotOf(row.bucket * BUCKET_MS));
      if (!target) continue;
      target.totalTokens += row.totalTokens;
      target.inputTokens += row.inputTokens;
      target.cachedInputTokens += row.cachedInputTokens;
      target.outputTokens += row.outputTokens;
      target.reasoningTokens += row.reasoningTokens;
      target.calls += row.calls;
    }
  } else {
    const rows = conn.prepare('SELECT at,total,input,cached,output,reasoning FROM usage_calls WHERE at>=? AND at<?').all(range.from, range.to);
    for (const row of rows) {
      const target = bySlot.get(slotOf(row.at));
      if (!target) continue;
      target.totalTokens += row.total;
      target.inputTokens += row.input;
      target.cachedInputTokens += row.cached;
      target.outputTokens += row.output;
      target.reasoningTokens += row.reasoning;
      target.calls += 1;
    }
  }
  return { resolution, tzOffsetMinutes, points };
}

await mkdir(path.dirname(workerData.cacheFile),{recursive:true});
const db=new DatabaseSync(workerData.cacheFile);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS usage_files(path TEXT PRIMARY KEY, size INTEGER, mtime REAL, offset INTEGER, tail TEXT, state TEXT);
 CREATE TABLE IF NOT EXISTS usage_calls(key TEXT PRIMARY KEY, model TEXT, total INTEGER, input INTEGER, cached INTEGER, output INTEGER, reasoning INTEGER, at INTEGER, duration INTEGER);
 CREATE TABLE IF NOT EXISTS usage_file_calls(file TEXT, key TEXT, PRIMARY KEY(file,key));
 CREATE INDEX IF NOT EXISTS usage_call_files ON usage_file_calls(key);
 CREATE INDEX IF NOT EXISTS usage_call_time ON usage_calls(at);
 CREATE TABLE IF NOT EXISTS usage_buckets(
   bucket INTEGER NOT NULL,
   model TEXT NOT NULL,
   total INTEGER NOT NULL,
   input INTEGER NOT NULL,
   cached INTEGER NOT NULL,
   output INTEGER NOT NULL,
   reasoning INTEGER NOT NULL,
   calls INTEGER NOT NULL,
   output_with_dur INTEGER NOT NULL,
   duration INTEGER NOT NULL,
   first_at INTEGER NOT NULL,
   last_at INTEGER NOT NULL,
   PRIMARY KEY(bucket, model)
 );
 CREATE INDEX IF NOT EXISTS usage_buckets_bucket ON usage_buckets(bucket);`);
if(db.prepare('PRAGMA user_version').get().user_version!==3){
  db.exec('BEGIN; DELETE FROM usage_file_calls; DELETE FROM usage_calls; DELETE FROM usage_files; DELETE FROM usage_buckets; PRAGMA user_version=3; COMMIT;');
}

function rebuildBuckets(){
  db.exec(`DELETE FROM usage_buckets;
    INSERT INTO usage_buckets(bucket, model, total, input, cached, output, reasoning, calls, output_with_dur, duration, first_at, last_at)
    SELECT CAST(at / ${BUCKET_MS} AS INTEGER), model,
      SUM(total), SUM(input), SUM(cached), SUM(output), SUM(reasoning), COUNT(*),
      SUM(CASE WHEN duration > 0 THEN output ELSE 0 END),
      SUM(CASE WHEN duration > 0 THEN duration ELSE 0 END),
      MIN(at), MAX(at)
    FROM usage_calls
    GROUP BY CAST(at / ${BUCKET_MS} AS INTEGER), model;`);
}

if(!db.prepare('SELECT 1 FROM usage_buckets LIMIT 1').get() && db.prepare('SELECT 1 FROM usage_calls LIMIT 1').get()){
  db.exec('BEGIN');
  try{rebuildBuckets();db.exec('COMMIT');}
  catch(error){db.exec('ROLLBACK');throw error;}
}

const readDb=new DatabaseSync(workerData.cacheFile,{open:true,readOnly:true});
readDb.exec('PRAGMA busy_timeout=3000;');

const saveFile=db.prepare('INSERT OR REPLACE INTO usage_files VALUES(?,?,?,?,?,?)');
const insertCall=db.prepare('INSERT OR IGNORE INTO usage_calls VALUES(?,?,?,?,?,?,?,?,?)');
const upgradeUnknownModel=db.prepare("UPDATE usage_calls SET model=? WHERE key=? AND model='unknown'");
const upsertBucket=db.prepare(`INSERT INTO usage_buckets VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(bucket, model) DO UPDATE SET
    total=total+excluded.total,
    input=input+excluded.input,
    cached=cached+excluded.cached,
    output=output+excluded.output,
    reasoning=reasoning+excluded.reasoning,
    calls=calls+excluded.calls,
    output_with_dur=output_with_dur+excluded.output_with_dur,
    duration=duration+excluded.duration,
    first_at=MIN(first_at, excluded.first_at),
    last_at=MAX(last_at, excluded.last_at)`);
const linkCall=db.prepare('INSERT OR IGNORE INTO usage_file_calls VALUES(?,?)');
const removeLinks=db.prepare('DELETE FROM usage_file_calls WHERE file=?');
const removeFile=db.prepare('DELETE FROM usage_files WHERE path=?');

const valid=value=>Number.isSafeInteger(value)&&value>=0 ? value : null;
function counts(value) {
  if(!value || typeof value!=='object')return null;
  const total=valid(value.total_tokens ?? value.totalTokens);if(total==null)return null;
  const output=valid(value.output_tokens ?? value.outputTokens);
  // Some providers report cache input separately; total minus output gives a
  // consistent inclusive input count without adding cached tokens twice.
  return {total,output:output ?? 0,input:output!=null && output<=total ? total-output : 0,
    cached:valid(value.cached_input_tokens ?? value.cachedInputTokens) ?? 0,
    reasoning:valid(value.reasoning_output_tokens ?? value.reasoningOutputTokens) ?? 0};
}
function consume(entry,state,file,scanFlags) {
  const p=entry.payload || {};
  if(entry.type==='turn_context') {state.model=typeof p.model==='string' ? p.model.trim().toLowerCase() : state.model;state.turn=p.turn_id || state.turn;return;}
  if(entry.type==='event_msg' && p.type==='task_started'){state.turn=p.turn_id || state.turn;return;}
  if(entry.type!=='event_msg' || p.type!=='token_count' || !p.info)return;
  const current=counts(p.info.total_token_usage || p.info.total),last=counts(p.info.last_token_usage || p.info.last);
  if(!last && !current)return;
  const at=Date.parse(entry.timestamp) || 0,model=state.model || 'unknown';
  // Model/context changes can replay or recalculate the last-call breakdown.
  // An unchanged cumulative total is not additional consumption.
  if(current && state.total && current.total===state.total.total)return;
  const delta=current && state.total ? current.total-state.total.total : null;
  // Only per-call usage is counted here. A cumulative counter can
  // include inherited fork history or records located in another rollout.
  const amount=last;
  if(amount?.total>0) {
    // Forks copy old token_count records. The original timestamp and counters
    // identify the same accounting event even when its log is copied or moved.
    const key=createHash('sha256').update(JSON.stringify([entry.timestamp,current,last])).digest('hex');
    const duration=last && state.at && state.turn && state.previousTurn===state.turn && state.previousModel===model
      && at-state.at>=500 && delta===last.total ? at-state.at : null;
    const add=(suffix,value,label,elapsed)=>{
      const fullKey=key+suffix;
      const inserted=insertCall.run(fullKey,label,value.total,value.input,value.cached,value.output,value.reasoning,at,elapsed);
      if(inserted.changes>0){
        const hasDur=elapsed>0;
        upsertBucket.run(Math.floor(at/BUCKET_MS),label,value.total,value.input,value.cached,value.output,value.reasoning,1,hasDur?value.output:0,hasDur?elapsed:0,at,at);
      }else if(label!=='unknown'){
        if(upgradeUnknownModel.run(label,fullKey).changes>0 && scanFlags)scanFlags.bucketsDirty=true;
      }
      linkCall.run(file,fullKey);
    };
    add('',amount,model,duration);
  }
  state.total=current;state.last=last;state.at=at;state.previousTurn=state.turn;state.previousModel=model;
}
async function filesIn(roots) {
  const files=[],directories=[...roots];
  while(directories.length){const directory=directories.pop();let entries;
    try{entries=await readdir(directory,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')continue;throw error;}
    for(const entry of entries){const file=path.join(directory,entry.name);if(entry.isDirectory())directories.push(file);else if(entry.isFile() && /\.jsonl(?:\.zst)?$/i.test(entry.name))files.push(file);}
  }
  return files.sort();
}
async function tailAt(file,offset) {
  if(!offset)return '';
  const handle=await open(file,'r');
  try{const bytes=Buffer.alloc(Math.min(64,offset));const {bytesRead}=await handle.read(bytes,0,bytes.length,offset-bytes.length);return bytes.subarray(0,bytesRead).toString('base64');}
  finally{await handle.close();}
}
let lastProgress=0,activeRequest=0,indexUpdatedAt=0;
let hasIndexedData=Boolean(db.prepare('SELECT 1 FROM usage_files LIMIT 1').get());
function progress(value,force=false){if(force || Date.now()-lastProgress>700){lastProgress=Date.now();parentPort.postMessage({requestId:activeRequest,type:'progress',value:{...value,status:'indexing'}});}}
function summarize(range=null,conn=db,options={}) {
  if(range)range=normalizeUsageRange(range);
  const tzOffsetMinutes=normalizeTzOffset(options?.tzOffsetMinutes);
  const useBuckets=!range || (range.from>=0 && range.to>=0 && range.from%BUCKET_MS===0 && range.to%BUCKET_MS===0);
  if(useBuckets){
    const where=range ? 'WHERE bucket>=? AND bucket<?' : '';
    const args=range ? [Math.floor(range.from/BUCKET_MS),Math.floor(range.to/BUCKET_MS)] : [];
    const models=conn.prepare(`SELECT model,SUM(total) totalTokens,SUM(input) inputTokens,SUM(cached) cachedInputTokens,SUM(output) outputTokens,SUM(reasoning) reasoningTokens,SUM(calls) calls,
      SUM(output_with_dur)*1000.0/NULLIF(SUM(duration),0) averageTokensPerSecond FROM usage_buckets ${where} GROUP BY model ORDER BY totalTokens DESC`).all(...args);
    const bounds=conn.prepare(`SELECT MIN(first_at) firstAt,MAX(last_at) lastAt,COALESCE(SUM(calls),0) calls FROM usage_buckets ${where}`).get(...args);
    const series=buildSeries(range,conn,true,tzOffsetMinutes,bounds);
    return {...bounds,models,series,totalTokens:models.reduce((sum,model)=>sum+model.totalTokens,0),updatedAt:indexUpdatedAt,
      status:'ready',scope:'local-history',...(range ? {range} : {})};
  }
  const where='WHERE at>=? AND at<?',args=[range.from,range.to];
  const models=conn.prepare(`SELECT model,SUM(total) totalTokens,SUM(input) inputTokens,SUM(cached) cachedInputTokens,SUM(output) outputTokens,SUM(reasoning) reasoningTokens,COUNT(*) calls,
   SUM(CASE WHEN duration>0 THEN output ELSE 0 END)*1000.0/NULLIF(SUM(duration),0) averageTokensPerSecond FROM usage_calls ${where} GROUP BY model ORDER BY totalTokens DESC`).all(...args);
  const bounds=conn.prepare(`SELECT MIN(at) firstAt,MAX(at) lastAt,COUNT(*) calls FROM usage_calls ${where}`).get(...args);
  const series=buildSeries(range,conn,false,tzOffsetMinutes,bounds);
  return {...bounds,models,series,totalTokens:models.reduce((sum,model)=>sum+model.totalTokens,0),updatedAt:indexUpdatedAt,
    status:'ready',scope:'local-history',range};
}
async function scan() {
  const files=await filesIn(workerData.roots),seen=new Set(files),status={files:files.length,scannedFiles:0,bytesRead:0,cachedFiles:0,unreadableFiles:0};
  const existingFiles=new Map(db.prepare('SELECT * FROM usage_files').all().map(row=>[row.path,row]));
  let linksRemoved=false;
  const scanFlags={bucketsDirty:false};
  progress(status,true);
  for(const file of files) {
    const compressed=/\.zst$/i.test(file);
    let info;try{info=await stat(file);}catch{status.unreadableFiles++;continue;}
    const previous=existingFiles.get(file);let state={},offset=0;
    if(previous?.size===info.size && previous.mtime===info.mtimeMs){status.scannedFiles++;status.cachedFiles++;progress(status);continue;}
    if(!compressed && previous && info.size>=previous.offset && previous.tail===await tailAt(file,previous.offset)){state=JSON.parse(previous.state);offset=previous.offset;}
    db.exec('BEGIN');
    const fileFlags={bucketsDirty:false};
    try {
      if(!offset && previous){removeLinks.run(file);linksRemoved=true;}
      let carry=Buffer.alloc(0),skipping=false,complete=offset;
      const source=compressed
        ? createReadStream(file,{highWaterMark:256*1024}).pipe(createZstdDecompress())
        : createReadStream(file,{start:offset,end:Math.max(offset,info.size-1),highWaterMark:256*1024});
      const processLine=part=>{
        const line=carry.length ? Buffer.concat([carry,part]) : part;
        // Skip prompts, image bytes and tool output without parsing them.
        const prefix=line.subarray(0,256).toString('utf8');
        if(prefix.includes('"turn_context"') || prefix.includes('"event_msg"') && (prefix.includes('"token_count"') || prefix.includes('"task_started"'))) {
          try{consume(JSON.parse(line.toString('utf8')),state,file,fileFlags);}catch(error){if(error.code)throw error;}
        }
      };
      for await(const chunk of source) {
        status.bytesRead+=chunk.length;let start=0,newline;
        while((newline=chunk.indexOf(10,start))>=0){
          const part=chunk.subarray(start,newline);complete+=part.length+1+carry.length;
          if(!skipping && carry.length+part.length<=2*1024*1024)processLine(part);
          carry=Buffer.alloc(0);skipping=false;start=newline+1;
        }
        if(start<chunk.length){const part=chunk.subarray(start);if(skipping || carry.length+part.length>2*1024*1024){complete+=carry.length+part.length;carry=Buffer.alloc(0);skipping=true;}else carry=carry.length ? Buffer.concat([carry,part]) : Buffer.from(part);}
        progress(status);
      }
      if(compressed && !skipping && carry.length && carry.length<=2*1024*1024)processLine(Buffer.alloc(0));
      // An unfinished final record is read again once Codex appends its newline.
      if(compressed)saveFile.run(file,info.size,info.mtimeMs,0,'',JSON.stringify(state));
      else{const tail=await tailAt(file,complete);saveFile.run(file,info.size,info.mtimeMs,complete,tail,JSON.stringify(state));}
      db.exec('COMMIT');
      if(fileFlags.bucketsDirty)scanFlags.bucketsDirty=true;
    }catch(error){db.exec('ROLLBACK');status.unreadableFiles++;}
    status.scannedFiles++;progress(status);
  }
  const removedFiles=[...existingFiles.keys()].filter(file=>!seen.has(file));
  if(removedFiles.length){linksRemoved=true;}
  if(removedFiles.length || linksRemoved || scanFlags.bucketsDirty){
    db.exec('BEGIN');
    try{
      for(const file of removedFiles){removeLinks.run(file);removeFile.run(file);}
      if(linksRemoved)db.exec('DELETE FROM usage_calls WHERE NOT EXISTS(SELECT 1 FROM usage_file_calls WHERE usage_file_calls.key=usage_calls.key)');
      if(linksRemoved || scanFlags.bucketsDirty)rebuildBuckets();
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  hasIndexedData=true;
  indexUpdatedAt=Date.now();
  return {...status,...summarize()};
}
// Serve queries immediately over a concurrent WAL read-only handle once indexed;
// only initial empty-DB queries queue behind the first scan.
let work=Promise.resolve();
parentPort.on('message',message=>{
  if(message.type==='query' && hasIndexedData){
    try{
      const value=summarize(message.range,readDb,message.options);
      parentPort.postMessage({requestId:message.requestId,type:'result',value});
    }catch(error){
      parentPort.postMessage({requestId:message.requestId,type:'error',error:error.message});
    }
    return;
  }
  work=work.then(async()=>{
    activeRequest=message.requestId;
    try{const value=message.type==='scan' ? await scan() : message.type==='query' ? summarize(message.range,db,message.options) : null;
      parentPort.postMessage({requestId:message.requestId,type:'result',value});}
    catch(error){parentPort.postMessage({requestId:message.requestId,type:'error',error:error.message});}
  });
});
