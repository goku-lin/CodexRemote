import http from 'node:http';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {scriptsDir} from './layout.mjs';

const execute=promisify(execFile);
const helper=path.join(scriptsDir,'lan-access.ps1');
const privateIPv4=value=>typeof value==='string' && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(value) && value.split('.').length===4 && value.split('.').every(part=>/^\d{1,3}$/.test(part)&&Number(part)<=255);
async function windowsAccess(port,configure=false){
  if(process.platform!=='win32')throw new Error('局域网按需开关目前仅支持 Windows。');
  if(configure)try{return await windowsAccess(port);}catch{ /* Configure once when rules do not exist yet. */ }
  const {stdout}=await execute('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Port',String(port),'-Program',path.resolve(process.execPath),...(configure?['-Configure']:[])],{windowsHide:true,timeout:120000,maxBuffer:32768});
  const result=JSON.parse(stdout.replace(/^\ufeff/,'').trim());
  if(!Array.isArray(result.addresses) || !result.addresses.length || !result.addresses.every(privateIPv4))throw new Error('未找到已设为专用网络的局域网地址。');
  return [...new Set(result.addresses)];
}

// Separate listeners leave the loopback/Tailscale connection and Runner intact.
export class LanAccess {
  constructor({port,handler,onUpgrade=null,prepare=()=>windowsAccess(port,true),inspect=()=>windowsAccess(port),createServer=http.createServer,interval=30000,saveEnabled=()=>{}}){
    Object.assign(this,{port,handler,onUpgrade,prepare,inspect,createServer,interval,saveEnabled});
    this.listeners=new Map();this.error=null;this.busy=false;this.enabled=false;this.generation=0;
  }
  status(){return {lanEnabled:this.listeners.size>0,lanAutoStart:this.enabled,urls:[...this.listeners.keys()].map(address=>`http://${address}:${this.port}/`),lanError:this.error};}
  monitorNetwork(){
    this.enabled=true;
    this.monitor ||= setInterval(()=>void this.refresh(),this.interval);
    this.monitor.unref();
  }
  restore(){this.monitorNetwork();return this.refresh();}
  async set(enabled){
    if(enabled && this.busy)throw new Error('局域网设置正在处理中，请稍候。');
    this.saveEnabled(enabled);
    if(!enabled){this.close();return this.status();}
    this.monitorNetwork();
    if(!this.listeners.size)await this.updateListeners(this.prepare,true);
    return this.status();
  }
  async updateListeners(probe,interactive){
    this.busy=true;
    const generation=this.generation;
    const wasListening=this.listeners.size>0;
    try{
      const addresses=await probe();
      if(this.generation!==generation)return;
      if(!Array.isArray(addresses)||!addresses.length||!addresses.every(privateIPv4))throw new Error('局域网地址无效。');
      const uniqueAddresses=new Set(addresses);
      if(this.listeners.size!==uniqueAddresses.size || [...this.listeners.keys()].some(address=>!uniqueAddresses.has(address)))this.closeListeners();
      for(const address of uniqueAddresses){
        if(this.listeners.has(address))continue;
        const server=this.createServer(this.handler),sockets=new Set();
        if(this.onUpgrade)server.on('upgrade',this.onUpgrade);
        server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
        await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(this.port,address,()=>{server.removeListener('error',reject);resolve();});});
        if(this.generation!==generation){server.close();for(const socket of sockets)socket.destroy();return;}
        this.listeners.set(address,{server,sockets});
        server.on('error',()=>{if(!this.enabled)return;this.closeListeners();this.error='局域网监听失败，等待重新连接。';});
      }
      this.error=null;
    }catch{
      if(this.generation!==generation)return;
      this.closeListeners();
      this.error=interactive ? '局域网未开启：请确认专用网络及防火墙设置，首次开启需同意 Windows 管理员授权。'
        : wasListening ? '网络或防火墙状态已变化，局域网入口已关闭，条件恢复后会自动开启。'
        : '已保存自动开启设置，等待专用网络和有效的防火墙规则。';
    }
    finally{this.busy=false;}
  }
  async refresh(){if(this.enabled && !this.busy)await this.updateListeners(this.inspect,false);}
  closeListeners(){
    for(const {server,sockets} of this.listeners.values()){server.close();for(const socket of sockets)socket.destroy();}
    this.listeners.clear();
  }
  close(){
    this.enabled=false;
    this.generation++;
    clearInterval(this.monitor);
    this.monitor=null;
    this.closeListeners();this.error=null;
  }
}
