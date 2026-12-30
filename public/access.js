const element = id => document.getElementById(id);
async function request(url, options={}) {
  const {timeout=15_000,...fetchOptions}=options;
  const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),timeout);
  try {
    const response=await fetch(url,{...fetchOptions,signal:abort.signal,headers:{'content-type':'application/json',...fetchOptions.headers}});
    const body=await response.json();
    if (!response.ok) throw new Error(body.error || '连接失败，请重试。');
    return body;
  } finally {clearTimeout(timer);}
}

export function showAccessRequired(message) {
  element('pairingGate').classList.remove('hidden');element('pairingError').textContent=message;
  element('pairingCodeInput').focus();
}

export async function checkAccess(access = null) {
  access ||= await request('/api/access');
  element('phoneConnectBtn').classList.toggle('hidden',!access.local);
  element('pairingGate').classList.toggle('hidden',!access.required);
  if (access.required) element('pairingCodeInput').focus();
  return !access.required;
}

const date=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
export function setupAccess(onPaired) {
  let lanAutoStart=false;
  const showInfo=info=>{
    const lanEnabled=info.lanEnabled===true;
    lanAutoStart=info.lanAutoStart ?? lanEnabled;
    element('toggleLanBtn').textContent=lanEnabled?'关闭局域网':lanAutoStart?'关闭自动开启':'开启局域网';
    const retryLan=element('retryLanBtn');if(retryLan)retryLan.hidden=!lanAutoStart || lanEnabled;
    element('lanStatus').textContent=info.lanError || (lanEnabled ? '局域网已开启，服务重启后会在专用网络上自动恢复。' : lanAutoStart ? '正在检查专用网络和防火墙设置…' : '局域网已关闭。开启后会记住设置。首次开启需 Windows 管理员授权，仅限专用网络。');
    element('lanAddressField').classList.toggle('hidden',!lanEnabled);
    element('lanAddress').value=info.urls[0]||'';
    element('phoneAddress').value=info.publicUrl || info.externalUrl || info.urls[0] || '';
    element('phoneAddressLabel').textContent=info.publicUrl ? '浏览器直接访问（无需安装）' : info.externalUrl ? 'Tailscale 私有访问地址' : '同一 Wi-Fi 访问地址';
    element('privateAddressField').classList.toggle('hidden',!info.privateUrl);
    element('privateAddress').value=info.privateUrl || '';
    element('phoneInstructions').textContent=info.accessMode==='hybrid'
      ? '已安装 Tailscale 的设备使用私有地址；未安装的设备用浏览器直接打开公开地址。两种方式都需要首次配对，授权统一在下方管理。'
      : info.externalUrl ? '手机和笔记本连接 Tailscale 后打开下面的地址，再输入配对码。'
      : '连接同一 Wi-Fi，在手机浏览器打开下面的地址，再输入配对码。外网入口尚未配置。';
    element('phoneCode').textContent=info.code.slice(0,4)+' '+info.code.slice(4);
    element('phoneExpiry').textContent=`配对码有效至 ${new Date(info.expiresAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}，使用一次后失效。`;
    const privacyCodeToggle=element('phoneCodePrivacyMode');
    if(privacyCodeToggle)privacyCodeToggle.checked=Boolean(info.privacyMode);
    if (!info.enabled) element('phoneError').textContent='请开启局域网或配置外网入口，再连接其他设备。';
    else if (!info.externalUrl && !info.urls.length) element('phoneError').textContent='没有找到局域网地址，请连接 Wi-Fi 后重试。';
  };
  const renderDevices=devices=>{
    const list=element('browserDeviceList');list.replaceChildren();
    const active=devices.filter(device=>device.status==='authorized');
    const inactiveCount=devices.length-active.length;
    element('revokeAllDevicesBtn').disabled=!active.length;
    const pruneBtn=element('pruneDevicesBtn');
    if(pruneBtn){pruneBtn.hidden=!inactiveCount;pruneBtn.textContent=`清理已撤销/过期记录（${inactiveCount}）`;}
    if(!active.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=inactiveCount?'当前没有已授权设备，点击下方按钮可清理历史记录。':'还没有设备配对。已有设备下次连接时会自动加入列表。';list.append(empty);return;}
    for(const device of active){
      const row=document.createElement('div');row.className='browser-device';
      const field=document.createElement('label');field.className='field-label';
      const name=document.createElement('input');name.type='text';name.maxLength=80;name.value=device.name;name.setAttribute('aria-label','设备名称：'+device.name);field.append(name);
      const details=document.createElement('p');details.className='muted browser-device-meta';
      details.textContent=`${device.privacyMode ? '隐私模式 · ' : ''}已授权 · 最近访问 ${date(device.lastSeen)} · 有效至 ${date(device.expiresAt)}（使用中自动续期）`;
      const actions=document.createElement('div');actions.className='browser-device-actions';
      const privacyLabel=document.createElement('label');privacyLabel.className='browser-device-privacy';
      const privacyInput=document.createElement('input');privacyInput.type='checkbox';privacyInput.checked=Boolean(device.privacyMode);privacyInput.setAttribute('aria-label','隐私模式：'+device.name);
      privacyInput.onchange=()=>{
        const next=privacyInput.checked;
        privacyInput.disabled=true;element('phoneError').textContent='';
        request('/api/access/devices/'+device.id,{method:'PATCH',body:JSON.stringify({privacyMode:next})})
          .then(res=>renderDevices(res.devices))
          .catch(error=>{privacyInput.checked=!next;element('phoneError').textContent=error.name==='AbortError' ? '连接超时，请重试。' : error.message;})
          .finally(()=>{if(privacyInput.isConnected)privacyInput.disabled=false;});
      };
      privacyLabel.append(privacyInput,' 隐私模式');
      const save=document.createElement('button');save.type='button';save.className='btn';save.textContent='保存名称';
      save.onclick=()=>perform(save,async()=>renderDevices((await request('/api/access/devices/'+device.id,{method:'PATCH',body:JSON.stringify({name:name.value})})).devices));
      const revoke=document.createElement('button');revoke.type='button';revoke.className='btn danger';revoke.textContent='撤销访问';
      revoke.onclick=()=>perform(revoke,async()=>renderDevices((await request('/api/access/devices/'+device.id,{method:'DELETE'})).devices));
      actions.append(privacyLabel,save,revoke);row.append(field,details,actions);list.append(row);
    }
  };
  const perform=async(button,action)=>{
    button.disabled=true;element('phoneError').textContent='';
    let succeeded=false;
    try {await action();succeeded=true;} catch(error){element('phoneError').textContent=error.name==='AbortError' ? '连接超时，请重试。' : error.message;}
    finally {if(button.isConnected && (!succeeded || button.id!=='revokeAllDevicesBtn'))button.disabled=false;}
  };
  const loadDevices=async()=>renderDevices((await request('/api/access/devices')).devices);
  const openPhone=async()=>{
    element('phoneModal').classList.remove('hidden');element('phoneError').textContent='';
    try {const [info,devices]=await Promise.all([request('/api/phone'),request('/api/access/devices')]);showInfo(info);renderDevices(devices.devices);}
    catch(error){element('phoneError').textContent=error.message;}
  };
  element('phoneConnectBtn').onclick=openPhone;
  const changeLan=(button,enabled)=>perform(button,async()=>{
    await request('/api/access/lan',{method:'POST',body:JSON.stringify({enabled}),timeout:125000});
    showInfo(await request('/api/phone'));
  });
  element('toggleLanBtn').onclick=()=>changeLan(element('toggleLanBtn'),!lanAutoStart);
  const retryLan=element('retryLanBtn');if(retryLan)retryLan.onclick=()=>changeLan(retryLan,true);
  const privacyCodeToggle=element('phoneCodePrivacyMode');
  if(privacyCodeToggle)privacyCodeToggle.onchange=()=>perform(privacyCodeToggle,async()=>showInfo(await request('/api/access/code',{method:'POST',body:JSON.stringify({rotate:false,privacyMode:privacyCodeToggle.checked})})));
  element('refreshPhoneBtn').onclick=()=>perform(element('refreshPhoneBtn'),async()=>showInfo(await request('/api/access/code',{method:'POST',body:JSON.stringify({rotate:true,privacyMode:Boolean(element('phoneCodePrivacyMode')?.checked)})})));
  element('refreshBrowserDevicesBtn').onclick=()=>perform(element('refreshBrowserDevicesBtn'),loadDevices);
  const pruneBtn=element('pruneDevicesBtn');
  if(pruneBtn)pruneBtn.onclick=()=>perform(pruneBtn,async()=>{
    renderDevices((await request('/api/access/devices/prune',{method:'POST',body:'{}'})).devices);
  });
  element('revokeAllDevicesBtn').onclick=()=>perform(element('revokeAllDevicesBtn'),async()=>{
    renderDevices((await request('/api/access/devices',{method:'DELETE'})).devices);showInfo(await request('/api/phone'));
  });
  element('closePhoneBtn').onclick=()=>element('phoneModal').classList.add('hidden');
  for(const [button,input] of [['copyPhoneAddressBtn','phoneAddress'],['copyPrivateAddressBtn','privateAddress'],['copyLanAddressBtn','lanAddress']])element(button).onclick=async()=>{
    try {await navigator.clipboard.writeText(element(input).value);element(button).textContent='已复制';}
    catch {element(input).focus();element(input).select();}
  };
  element('pairingForm').onsubmit=async event=>{
    event.preventDefault(); element('pairingSubmitBtn').disabled=true; element('pairingError').textContent='';
    try { await request('/api/access/pair',{method:'POST',body:JSON.stringify({code:element('pairingCodeInput').value,deviceName:element('pairingDeviceName').value.trim(),privacyMode:Boolean(element('pairingPrivacyMode')?.checked)})}); element('pairingCodeInput').value=''; await onPaired(); }
    catch(error) { element('pairingError').textContent=error.message; }
    finally { element('pairingSubmitBtn').disabled=false; }
  };
  window.addEventListener('keydown',event=>{if(event.key==='Escape')element('phoneModal').classList.add('hidden');});
}
