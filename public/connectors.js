import {syncHtml} from './dom-sync.js';
import {buildHybridEnrollCommand} from './codex-multi-device.js';
const escape=value=>String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function setupConnectors(api){
  const get=id=>document.getElementById(id);
  let local=false,lastUrls=[],lastCode='';
  const renderCmd=()=>{
    const el=get('connectorHybridCmd');
    if(el)el.textContent=buildHybridEnrollCommand({urls:lastUrls,code:lastCode});
  };
  const refreshHubLink=async info=>{
    const box=get('hubLinkClientBox');
    if(!box)return;
    const show=Boolean(info?.local && info.mode!=='local');
    box.classList.toggle('hidden',!show);
    if(!show)return;
    try{
      const status=await api('/api/hub-link');
      const statusEl=get('hubLinkClientStatus');
      const serverInput=get('hubLinkServerInput');
      const disconnectBtn=get('hubLinkDisconnectBtn');
      if(status.linked){
        if(statusEl)statusEl.textContent='已连接主电脑：'+(status.name || '')+' → '+(Array.isArray(status.servers)?status.servers.join('、'):'');
        disconnectBtn?.classList.remove('hidden');
      }else{
        if(statusEl)statusEl.textContent='当前为独立模式。输入主电脑生成的 8 位连接码即可双模汇总（只重载后台约 1 秒，不重启 Codex）。';
        disconnectBtn?.classList.add('hidden');
        if(serverInput && !serverInput.value && Array.isArray(status.suggestedUrls) && status.suggestedUrls[0]){
          serverInput.value=status.suggestedUrls[0];
        }
      }
    }catch(error){
      const fb=get('hubLinkClientFeedback');
      if(fb)fb.textContent=error.message;
    }
  };
  const refresh=async()=>{
    try{
      const info=await api('/api/connectors');local=info.local;
      lastUrls=Array.isArray(info.urls)&&info.urls.length?info.urls:(info.url?[info.url]:[]);
      get('legacyConnectorControls').classList.toggle('hidden',info.mode==='independent');
      get('connectorUrl').textContent=lastUrls.join(' · ') || info.url;get('connectorCodeBtn').disabled=!local;
      get('connectorDownload').classList.toggle('hidden',!info.release);
      renderCmd();
      get('connectorAccessNote').textContent=local ? '连接码有效 10 分钟，只用于一台电脑；Tailscale / 局域网地址会自动回退切换。' : '请在主电脑本机打开 Relay 生成连接码。此页面可下载安装包。';
      syncHtml(get('connectorComputers'),info.devices.map(item=>`<div class="connector-computer" data-node-key="connector-${escape(item.id)}"><div><strong>${escape(item.name)}</strong><p class="muted">${item.revokedAt ? '已撤销授权' : item.online ? '已连接' : '离线'}${item.version ? ' · '+escape(item.version.slice(0,8)) : ''}</p></div>${local && !item.revokedAt ? `<div class="connector-computer-actions"><button class="link-btn" data-rename-connector="${escape(item.id)}" data-rename-current="${escape(item.name)}">改名</button><button class="link-btn" data-revoke-connector="${escape(item.id)}">撤销连接</button></div>` : ''}</div>`).join('') || '<p class="muted">尚未添加其他电脑。</p>');
      get('connectorComputers').querySelectorAll('[data-rename-connector]').forEach(button=>button.onclick=async()=>{
        const next=prompt('修改这台电脑的显示名称：',button.dataset.renameCurrent || '');
        if(next==null)return;
        const trimmed=next.trim();
        if(!trimmed)return;
        try{await api('/api/devices/'+encodeURIComponent(button.dataset.renameConnector)+'/name',{method:'PATCH',body:JSON.stringify({name:trimmed})});await refresh();}catch(error){get('connectorError').textContent=error.message;}
      });
      get('connectorComputers').querySelectorAll('[data-revoke-connector]').forEach(button=>button.onclick=async()=>{
        if(!confirm('撤销后，这台电脑需要重新安装配对才能连接。已有对话会保留。'))return;
        try{await api('/api/connectors/'+button.dataset.revokeConnector,{method:'DELETE'});await refresh();}catch(error){get('connectorError').textContent=error.message;}
      });
      await refreshHubLink(info);
      get('connectorError').textContent=info.release ? '' : '当前电脑暂无安装器，如需 EXE 安装包请从发布电脑下载。双模源码节点可直接用下方命令配对。';
    }catch(error){get('connectorError').textContent=error.message;}
  };
  const open=()=>{get('deviceSettingsModal')?.classList.add('hidden');get('codexSettingsPopover')?.classList.add('hidden');get('codexSettingsBtn')?.setAttribute('aria-expanded','false');get('connectorModal').classList.remove('hidden');refresh();};
  if(get('addComputerBtn'))get('addComputerBtn').onclick=open;
  if(get('openConnectorsMenuBtn'))get('openConnectorsMenuBtn').onclick=open;
  if(get('connectorOpenEntriesBtn'))get('connectorOpenEntriesBtn').onclick=()=>{get('connectorModal')?.classList.add('hidden');get('computerEntriesBtn')?.click();};
  if(get('connectorCloseBtn'))get('connectorCloseBtn').onclick=()=>get('connectorModal').classList.add('hidden');
  if(get('connectorRefreshBtn'))get('connectorRefreshBtn').onclick=refresh;
  if(get('copyConnectorCmdBtn'))get('copyConnectorCmdBtn').onclick=async()=>{
    const text=get('connectorHybridCmd')?.textContent || '';
    if(!text)return;
    try{await navigator.clipboard.writeText(text);const btn=get('copyConnectorCmdBtn');btn.textContent='已复制 ✓';setTimeout(()=>{btn.textContent='复制命令';},1500);}
    catch{get('connectorError').textContent='复制失败，请手动选中命令复制。';}
  };
  if(get('connectorCodeBtn'))get('connectorCodeBtn').onclick=async()=>{
    if(!local)return;
    try{const info=await api('/api/connectors/code',{method:'POST',body:'{}'});lastCode=info.code;get('connectorCode').textContent=info.code;renderCmd();get('connectorAccessNote').textContent='有效至 '+new Date(info.expiresAt).toLocaleTimeString()+'；用于一台电脑，请勿公开。';get('connectorError').textContent='';}
    catch(error){get('connectorError').textContent=error.message;}
  };
  if(get('hubLinkConnectBtn'))get('hubLinkConnectBtn').onclick=async()=>{
    const btn=get('hubLinkConnectBtn');
    const codeInput=get('hubLinkCodeInput');
    const serverInput=get('hubLinkServerInput');
    const fb=get('hubLinkClientFeedback');
    const code=String(codeInput?.value || '').replace(/\s+/g,'');
    if(!/^\d{8}$/.test(code)){if(fb)fb.textContent='请输入主电脑生成的 8 位数字连接码。';return;}
    const server=String(serverInput?.value || '').trim();
    btn.disabled=true;
    if(fb)fb.textContent='正在连接主电脑…';
    try{
      const result=await api('/api/hub-link',{method:'POST',body:JSON.stringify({code,server})});
      if(codeInput)codeInput.value='';
      if(fb)fb.textContent='已连回主电脑（'+(result.name || '')+'），后台约 1–2 秒后自动切换为双模，Codex 不会重启。';
      setTimeout(()=>{void refresh();},2500);
    }catch(error){
      if(fb)fb.textContent=error.message;
    }finally{
      btn.disabled=false;
    }
  };
  if(get('hubLinkDisconnectBtn'))get('hubLinkDisconnectBtn').onclick=async()=>{
    if(!confirm('确定断开与主电脑的互联并恢复纯独立模式吗？（只重载后台约 1 秒，不重启 Codex）'))return;
    const btn=get('hubLinkDisconnectBtn');
    const fb=get('hubLinkClientFeedback');
    btn.disabled=true;
    try{
      await api('/api/hub-link',{method:'DELETE'});
      if(fb)fb.textContent='已断开主电脑互联，后台约 1–2 秒后恢复纯独立模式，Codex 不会重启。';
      setTimeout(()=>{void refresh();},2500);
    }catch(error){
      if(fb)fb.textContent=error.message;
    }finally{
      btn.disabled=false;
    }
  };
}
