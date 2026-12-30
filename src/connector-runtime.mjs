import fs from 'node:fs/promises';
import path from 'node:path';
import {runIndependentNode} from './independent-node.mjs';
(async()=>{
  if(process.argv.includes('--self-check')){await import('./connector-node.mjs');console.log('RTC runtime ready');return;}
  const app=path.dirname(path.resolve(process.argv[1])),state=process.env.CODEX_RELAY_DATA_DIR;
  const config=JSON.parse(await fs.readFile(path.join(state,'connector.json'),'utf8'));
  const hubFile=path.join(state,'hub-link.json');
  const initialHubRaw=await fs.readFile(hubFile,'utf8').catch(()=>'');
  let effectiveConfig=config;
  try{
    const hubLink=JSON.parse(initialHubRaw.replace(/^\ufeff/,''));
    if(hubLink && /^pc-[a-f0-9-]{36}$/.test(hubLink.id || '') && hubLink.token && (hubLink.server || hubLink.servers?.length)){
      effectiveConfig={...config,...hubLink,mode:'hybrid',port:hubLink.port || config.port || 4317,cwd:config.cwd || hubLink.cwd};
    }
  }catch{}
  let reloading=false;
  const hubWatch=setInterval(()=>{
    if(reloading)return;
    void fs.readFile(hubFile,'utf8').catch(()=>'').then(currentRaw=>{
      if(reloading || currentRaw===initialHubRaw)return;
      reloading=true;
      clearInterval(hubWatch);
      process.emit('SIGTERM');
    });
  },1000);
  hubWatch.unref();
  const clearHubWatch=()=>clearInterval(hubWatch);
  process.once('SIGINT',clearHubWatch);
  process.once('SIGTERM',clearHubWatch);
  process.once('exit',clearHubWatch);
  const options={app,node:process.execPath,config:effectiveConfig,state,version:process.env.CODEX_RELAY_RELEASE_ID};
  if(effectiveConfig.mode==='independent')await runIndependentNode(options);
  else {const {runConnectorNode}=await import('./connector-node.mjs');await runConnectorNode(options);}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
