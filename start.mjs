import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {supervise} from './src/supervisor.mjs';
import {readHubLink} from './src/hub-link.mjs';
import {startHubUplink} from './src/connector-node.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const isRunner=process.argv.includes('--runner');
const target=isRunner ? 'runner.mjs' : 'server.mjs';
const dataDir=process.env.CODEX_RELAY_DATA_DIR || path.join(root,'.relay-data');
const hubLink=!isRunner ? await readHubLink(dataDir) : null;
const childEnv={
  ...process.env,
  CODEX_RELAY_PARENT_PIPE:'1',
  ...(hubLink ? {
    PORT:String(hubLink.port || 4317),
    CODEX_RELAY_EXECUTION_NODE:'1',
    CODEX_RELAY_CONNECTION_MODE:'hybrid',
    CODEX_RELAY_LOCAL_DEVICE_ID:hubLink.id,
    CODEX_RELAY_LOCAL_DEVICE_NAME:hubLink.name
  } : {})
};
const service=supervise(process.execPath,[path.join(root,target)],{
  cwd:root,env:childEnv,stdio:['pipe','inherit','inherit'],windowsHide:true
},{onState:state=>{if(state.state==='restarting')console.error(`Relay 已退出，${Math.round(state.delay/100)/10} 秒后恢复${state.error ? ': '+state.error : ''}`);}});
const uplink=hubLink ? startHubUplink({
  base:'http://127.0.0.1:'+String(hubLink.port || 4317),
  config:hubLink,
  version:process.env.CODEX_RELAY_RELEASE_ID || '0'.repeat(20),
  onStatus:status=>{
    if(status.connected)console.log(`已连回主电脑：${status.server}（双模运行中）`);
  }
}) : null;
let closing=false;
function shutdown(){if(closing)return;closing=true;uplink?.stop();service.stop();setTimeout(()=>process.exit(0),500);}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
