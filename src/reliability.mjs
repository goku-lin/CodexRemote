import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function save(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const temporary=file+'.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value), {mode:0o600});
  fs.renameSync(temporary,file);
}

export function persistentToken(directory) {
  const file=path.join(directory,'runner-token');
  fs.mkdirSync(directory,{recursive:true});
  try { return fs.readFileSync(file,'utf8').trim(); }
  catch(error) {
    if(error.code !== 'ENOENT') throw error;
    const token=crypto.randomBytes(24).toString('hex');
    try { fs.writeFileSync(file,token,{flag:'wx',mode:0o600}); return token; }
    catch(writeError) { if(writeError.code !== 'EEXIST') throw writeError; return fs.readFileSync(file,'utf8').trim(); }
  }
}

const SETTLED_STATES = new Set(['accepted', 'failed', 'cancelled', 'consumed']);
const MAX_SETTLED_REQUESTS = 200;
const PRUNE_SETTLED_THRESHOLD = 250;

// Persist before dispatch. After an interrupted dispatch, never replay a model request.
export class DeliveryStore {
  constructor(directory) {
    this.file=path.join(directory,'deliveries.json'); this.data={requests:{},sessions:{}};
    this._sessionSerialized = new Map();
    this._flushTimer = null;
    try { this.data=JSON.parse(fs.readFileSync(this.file,'utf8')); }
    catch(error) { if(error.code !== 'ENOENT') throw error; }
    if (!this.data || typeof this.data !== 'object') this.data = { requests: {}, sessions: {} };
    if (!this.data.requests || typeof this.data.requests !== 'object') this.data.requests = {};
    if (!this.data.sessions || typeof this.data.sessions !== 'object') this.data.sessions = {};
    for (const [id, meta] of Object.entries(this.data.sessions)) {
      this._sessionSerialized.set(id, JSON.stringify(meta));
    }
    let dirty = false;
    for(const receipt of Object.values(this.data.requests)) if(receipt.state==='dispatched') { receipt.state='uncertain'; dirty = true; }
    if (this.pruneRequests(MAX_SETTLED_REQUESTS)) dirty = true;
    if (dirty || Object.keys(this.data.requests).length) this.flush();
  }
  pruneRequests(limit = MAX_SETTLED_REQUESTS, threshold = limit) {
    const settled = [];
    for (const [id, receipt] of Object.entries(this.data.requests)) {
      if (SETTLED_STATES.has(receipt?.state)) settled.push([id, Number(receipt.at) || 0]);
    }
    if (settled.length <= threshold) return false;
    settled.sort((a, b) => b[1] - a[1]);
    for (let i = limit; i < settled.length; i++) delete this.data.requests[settled[i][0]];
    return true;
  }
  flush() {
    if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = null; }
    save(this.file,this.data);
  }
  scheduleFlush(delayMs = 500) {
    if (this._flushTimer) return;
    this._flushTimer = setTimeout(() => { this._flushTimer = null; this.flush(); }, delayMs);
    this._flushTimer.unref?.();
  }
  close() {
    if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = null; this.flush(); }
  }
  get(id) { return this.data.requests[id]; }
  check(id,scope,body) {
    if(!id) return null;
    if(!/^[a-zA-Z0-9_-]{16,80}$/.test(id)) throw new Error('无效的发送编号。');
    const fingerprint=crypto.createHash('sha256').update(scope+JSON.stringify(body)).digest('hex');
    const old=this.get(id);
    if(old && (old.scope!==scope || old.fingerprint!==fingerprint)) throw new Error('这次发送的内容已改变，请重新发送。');
    return {id,scope,fingerprint,old};
  }
  add(check,session,response,command) {
    if(!check) return;
    this.data.requests[check.id]={id:check.id,scope:check.scope,fingerprint:check.fingerprint,sessionId:session.id,deviceId:session.deviceId,state:'queued',at:Date.now(),response,command};
    this.pruneRequests(MAX_SETTLED_REQUESTS, PRUNE_SETTLED_THRESHOLD);
    this.remember(session); this.flush();
  }
  remember(session) {
    if(!this.data.sessions[session.id] && !Object.values(this.data.requests).some(item=>item.sessionId===session.id)) return false;
    const {events,turns,questionItems,questionResponses,liveItems,liveNotices,liveTurn,liveResyncIds,...metadata}=session;
    const next = {...metadata,historyRequested:false,historyLoaded:false};
    const serialized = JSON.stringify(next);
    if (this._sessionSerialized.get(session.id) === serialized) return false;
    this.data.sessions[session.id] = next;
    this._sessionSerialized.set(session.id, serialized);
    return true;
  }
  sessionChanged(session) { if (this.remember(session)) this.scheduleFlush(500); }
  update(id,state,error=null) {
    const item=this.get(id); if(!item || item.state===state && item.error===error) return;
    item.state=state; item.error=error; if(state!=='queued') delete item.command;
    this.pruneRequests(MAX_SETTLED_REQUESTS, PRUNE_SETTLED_THRESHOLD);
    this.flush();
  }
  forSession(id,state,error) {
    for(const item of Object.values(this.data.requests)) if(item.sessionId===id && (state==='uncertain' ? item.state==='dispatched' : ['queued','dispatched','uncertain'].includes(item.state))) this.update(item.id,state,error);
  }
  queued() { return Object.values(this.data.requests).filter(item=>item.state==='queued' && item.command); }
  dispatch(id,command) {
    const item=this.get(id);
    if(!item || item.state!=='waiting')throw new Error('待发送消息的状态已改变。');
    item.command=command;item.state='queued';item.error=null;this.flush();
  }
}
