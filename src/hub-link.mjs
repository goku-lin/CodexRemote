import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {independentPort} from './independent-node.mjs';

export function resolveConnectorServers(config={}){
  const raw=[...(Array.isArray(config.servers)?config.servers:[]),config.server];
  const seen=new Set(),out=[];
  for(const item of raw){
    if(typeof item!=='string')continue;
    const trimmed=item.trim().replace(/\/+$/,'');
    if(!trimmed)continue;
    let parsed;
    try{parsed=new URL(trimmed);}catch{continue;}
    if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password)continue;
    const origin=parsed.origin;
    if(!seen.has(origin)){seen.add(origin);out.push(origin);}
  }
  return out;
}

export function hubLinkPath(dataDir){
  return path.join(path.resolve(dataDir),'hub-link.json');
}

export async function readHubLink(dataDir){
  try{
    const parsed=JSON.parse((await fs.readFile(hubLinkPath(dataDir),'utf8')).replace(/^\ufeff/,''));
    if(!parsed || !/^pc-[a-f0-9-]{36}$/.test(parsed.id || '') || !parsed.token || !resolveConnectorServers(parsed).length)return null;
    return {...parsed,mode:'hybrid',port:independentPort(parsed.port || 4317),servers:resolveConnectorServers(parsed)};
  }catch(error){
    if(error.code==='ENOENT')return null;
    throw error;
  }
}

export async function saveHubLink(dataDir,config){
  const file=hubLinkPath(dataDir);
  await fs.mkdir(path.dirname(file),{recursive:true});
  const tmp=file+'.tmp';
  await fs.writeFile(tmp,JSON.stringify(config,null,2),{mode:0o600});
  await fs.rename(tmp,file);
  return file;
}

export async function removeHubLink(dataDir){
  try{await fs.unlink(hubLinkPath(dataDir));return true;}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
}

export async function enrollWithHub({servers,code,name='笔记本',cwd=process.cwd(),port=4317,fetcher=fetch,mergeHubUrls=false}){
  const candidates=resolveConnectorServers({servers});
  if(!candidates.length)throw new Error('请至少提供一个有效的主电脑地址（--server）');
  if(!/^\d{8}$/.test(String(code || '')))throw new Error('请提供 8 位数字连接码（--code）');
  const trimmedName=String(name || '').trim();
  if(!trimmedName || trimmedName.length>80)throw new Error('电脑名称需要 1–80 个字符');
  const validPort=independentPort(port);
  const nonce=crypto.randomUUID();
  let lastError=null;
  for(const origin of candidates){
    try{
      const response=await fetcher(origin+'/api/connector/enroll',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({code:String(code),nonce,name:trimmedName}),
        signal:AbortSignal.timeout(8000)
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok){
        const err=new Error(data.error || `配对失败（${response.status}）`);
        if(response.status>=400 && response.status<500 && response.status!==408)throw err;
        lastError=err;
        continue;
      }
      const mergedServers=mergeHubUrls && Array.isArray(data.urls)
        ? resolveConnectorServers({servers:[origin,...data.urls,...candidates]})
        : candidates;
      return {
        mode:'hybrid',
        id:data.id,
        name:data.name || trimmedName,
        token:data.token,
        nonce,
        server:origin,
        servers:mergedServers,
        port:validPort,
        cwd
      };
    }catch(error){
      lastError=error;
      if(error.message && /连接码|无效|已过期|尝试过多|已经用于/.test(error.message))throw error;
    }
  }
  throw lastError || new Error('无法连接到任何主电脑地址');
}

function parseCliArgs(argv){
  const args={command:argv[0] || 'status',servers:[]};
  for(let i=1;i<argv.length;i++){
    const key=argv[i],next=argv[i+1];
    if(key==='--server' && next){args.servers.push(next);i++;}
    else if(key==='--code' && next){args.code=next;i++;}
    else if(key==='--name' && next){args.name=next;i++;}
    else if(key==='--port' && next){args.port=next;i++;}
    else if(key==='--cwd' && next){args.cwd=next;i++;}
    else if(key==='--data-dir' && next){args.dataDir=next;i++;}
  }
  return args;
}

async function runCli(){
  const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const args=parseCliArgs(process.argv.slice(2));
  const dataDir=args.dataDir || process.env.CODEX_RELAY_DATA_DIR || path.join(root,'.relay-data');
  if(args.command==='enroll'){
    const config=await enrollWithHub({
      servers:args.servers,
      code:args.code,
      name:args.name || '笔记本',
      cwd:args.cwd || process.cwd(),
      port:args.port || 4317
    });
    const saved=await saveHubLink(dataDir,config);
    console.log(`已保存双模配对配置：${saved}`);
    console.log(`设备名称：${config.name}（${config.id}）`);
    console.log(`上游地址：${config.servers.join(' , ')}`);
    console.log(`本地端口：http://127.0.0.1:${config.port}/`);
    console.log('重启 CodexRemote（node start.mjs）即可生效：既可独立使用，又会自动连回主电脑。');
  }else if(args.command==='unlink'){
    const removed=await removeHubLink(dataDir);
    console.log(removed ? '已解除主电脑互联配置（本地独立模式不受影响）。' : '当前未配置主电脑互联。');
  }else if(args.command==='status'){
    const current=await readHubLink(dataDir);
    if(!current)console.log('当前为独立模式，未配置主电脑互联。');
    else console.log(JSON.stringify({id:current.id,name:current.name,mode:current.mode,port:current.port,servers:current.servers},null,2));
  }else{
    console.error('用法：node src/hub-link.mjs <enroll|status|unlink> [--server <url> ...] [--code <8位码>] [--name 笔记本] [--port 4317]');
    process.exitCode=1;
  }
}

const isMain=Boolean(process.argv[1] && typeof import.meta?.url==='string' && import.meta.url.startsWith('file:') && path.resolve(process.argv[1])===fileURLToPath(import.meta.url));
if(isMain){
  runCli().catch(error=>{console.error(error.message);process.exitCode=1;});
}
