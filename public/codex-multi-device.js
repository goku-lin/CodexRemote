const LAPTOP_SVG = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function activeSidebarDevices(devices = []) {
  return (Array.isArray(devices) ? devices : []).filter((d) => d && d.id && d.runtime !== 'revoked');
}

export function resolveDeviceFilter(devices = [], requested = 'all') {
  const list = activeSidebarDevices(devices);
  if (list.length <= 1) return list[0]?.id || '';
  if (!requested || requested === 'all') return 'all';
  return list.some((d) => d.id === requested) ? requested : 'all';
}

export function buildDeviceTabsHtml(devices = [], sessions = [], activeFilter = 'all', { directReadyIds = new Set(), attentionFn } = {}) {
  const list = activeSidebarDevices(devices);
  if (list.length <= 1) return '';
  const resolved = resolveDeviceFilter(list, activeFilter);
  const allSessions = Array.isArray(sessions) ? sessions.filter((s) => !s.hidden && !s.archived && !s.parentSessionId) : [];
  const countBadge = (items) => {
    let pending = 0;
    let working = 0;
    for (const s of items) {
      if (['starting', 'running', 'interrupting'].includes(s.status)) working += 1;
      else if (attentionFn ? attentionFn(s) : (s.unread || s.status === 'waiting_approval' || s.status === 'waiting_input')) pending += 1;
    }
    if (pending > 0) return `<b class="dev-tab-badge is-pending">${pending > 99 ? '99+' : pending}</b>`;
    if (working > 0) return `<b class="dev-tab-badge is-working">${working > 99 ? '99+' : working}</b>`;
    return '';
  };
  const allActive = resolved === 'all';
  const tabs = [
    `<button type="button" role="tab" aria-selected="${allActive}" class="codex-dev-tab${allActive ? ' is-active' : ''}" data-device-filter="all" title="汇总显示全部电脑的对话"><span>全部</span>${countBadge(allSessions)}</button>`,
    ...list.map((dev) => {
      const sel = resolved === dev.id;
      const devSessions = allSessions.filter((s) => s.deviceId === dev.id);
      const stateLabel = !dev.online
        ? '离线'
        : dev.kind === 'local'
          ? '本机'
          : directReadyIds?.has?.(dev.id)
            ? '直连'
            : dev.executionRelay
              ? '中转'
              : '已连接';
      const dotCls = dev.online ? (directReadyIds?.has?.(dev.id) ? 'is-direct' : 'is-online') : 'is-offline';
      const label = dev.name || dev.id;
      return `<button type="button" role="tab" aria-selected="${sel}" class="codex-dev-tab${sel ? ' is-active' : ''}${dev.online ? '' : ' is-offline'}" data-device-filter="${escapeHtml(dev.id)}" title="${escapeHtml(label)} · ${stateLabel}"><i class="dev-tab-dot ${dotCls}" aria-hidden="true"></i><span class="dev-tab-name">${escapeHtml(label)}</span>${countBadge(devSessions)}</button>`;
    }),
  ];
  return tabs.join('');
}

export function formatRemoteDeviceBadgeHtml(session, devices = []) {
  const list = activeSidebarDevices(devices);
  if (!session?.deviceId || list.length <= 1) return '';
  const dev = list.find((item) => item.id === session.deviceId);
  if (!dev || dev.kind !== 'remote') return '';
  const name = dev.name || '远程电脑';
  const title = `${name}${dev.online ? '' : '（离线）'}`;
  return `<span class="t3-device-pill${dev.online ? '' : ' is-offline'}" title="${escapeHtml(title)}">${LAPTOP_SVG}<span>${escapeHtml(name)}</span></span>`;
}

export function buildHybridEnrollCommand({ urls = [], code = '', name = '笔记本' } = {}) {
  const cleanUrls = [...new Set((Array.isArray(urls) ? urls : []).map((u) => String(u || '').trim().replace(/\/+$/, '')).filter(Boolean))];
  const serverFlags = (cleanUrls.length ? cleanUrls : ['http://你的台式机IP:4317'])
    .map((u) => `--server "${u.replace(/"/g, '')}"`)
    .join(' ');
  const codePart = /^\d{8}$/.test(String(code || '')) ? String(code) : '<8位连接码>';
  const safeName = String(name || '笔记本').trim().replace(/"/g, '') || '笔记本';
  return `node src/hub-link.mjs enroll ${serverFlags} --code ${codePart} --name "${safeName}"`;
}

export function formatSidebarStatus({ devices = [], selectedDeviceId = '', directReadyIds = new Set() } = {}) {
  const active = activeSidebarDevices(devices);
  if (active.length > 1) {
    const onlineCount = active.filter((d) => d.online).length;
    const localDev = active.find((d) => d.kind === 'local') || active[0];
    const text = onlineCount === active.length
      ? `${onlineCount} 台电脑在线`
      : onlineCount > 0
        ? `${onlineCount}/${active.length} 台在线`
        : '等待连接';
    const offline = !localDev?.online && onlineCount === 0;
    const title = active.map((d) => {
      const stateLabel = !d.online
        ? '离线'
        : d.kind === 'local'
          ? '本机'
          : directReadyIds?.has?.(d.id)
            ? '直连'
            : d.executionRelay
              ? '中转'
              : '已连接';
      return `${d.name || d.id}（${stateLabel}）`;
    }).join(' · ');
    return { text, offline, title };
  }
  const selected = active.find((d) => d.id === selectedDeviceId) || active[0] || null;
  const text = selected
    ? `${selected.name} · ${directReadyIds?.has?.(selected.id) ? '直连' : selected.online ? selected.executionRelay ? '主电脑中转' : '已连接' : '等待恢复'}`
    : '等待 Runner 连接';
  return { text, offline: !selected?.online, title: '' };
}

export function buildDirectPeerEvent(state, id, type, data) {
  const existingList = Array.isArray(state?.devices) ? state.devices : [];
  const existing = existingList.find((item) => item.id === id);
  if (!id || existing?.runtime === 'revoked') return null;
  const normalizePeerDevice = (item) => ({
    ...item,
    ...(existing && id !== 'local' && existing.name ? { name: existing.name } : {}),
    ...(existing && id !== 'local' && existing.iconTheme ? { iconTheme: existing.iconTheme } : {}),
    id,
    kind: id === 'local' ? (item.kind || 'local') : 'remote',
    executionRelay: true,
  });
  if (type === 'snapshot') {
    const incomingPeer = Array.isArray(data?.devices) ? data.devices.find((item) => item && item.id === id) : null;
    const peerDevice = incomingPeer ? normalizePeerDevice(incomingPeer) : (existing ? normalizePeerDevice(existing) : null);
    let devices;
    if (existing) {
      devices = existingList.map((item) => (item.id === id && peerDevice ? peerDevice : item));
    } else if (peerDevice) {
      devices = [...existingList, peerDevice];
    } else {
      devices = [...existingList];
    }
    const sessions = [
      ...(Array.isArray(state?.sessions) ? state.sessions.filter((item) => item.deviceId !== id) : []),
      ...(Array.isArray(data?.sessions) ? data.sessions.filter((item) => item && item.deviceId === id) : []),
    ];
    const projects = [
      ...(Array.isArray(state?.projects) ? state.projects.filter((item) => item.deviceId !== id) : []),
      ...(Array.isArray(data?.projects) ? data.projects.filter((item) => item && item.deviceId === id) : []),
    ];
    const currentUsages = state?.usages?.values ? [...state.usages.values()] : [];
    const usages = [
      ...currentUsages.filter((item) => item.deviceId !== id),
      ...(Array.isArray(data?.usages) ? data.usages.filter((item) => item && item.deviceId === id) : []),
    ];
    const hasHistorical = Array.isArray(data?.historicalUsages);
    const currentHistorical = hasHistorical && state?.historicalUsages?.values ? [...state.historicalUsages.values()] : [];
    const historicalUsages = hasHistorical
      ? [
          ...currentHistorical.filter((item) => item.deviceId !== id),
          ...data.historicalUsages.filter((item) => item && item.deviceId === id),
        ]
      : null;
    return {
      type: 'snapshot',
      devices,
      sessions,
      projects,
      usages,
      ...(historicalUsages ? { historicalUsages } : {}),
    };
  }
  if (type === 'projects') {
    return {
      type: 'projects',
      projects: [
        ...(Array.isArray(state?.projects) ? state.projects.filter((item) => item.deviceId !== id) : []),
        ...(Array.isArray(data?.projects) ? data.projects.filter((item) => item && item.deviceId === id) : []),
      ],
    };
  }
  if (type === 'device') {
    if (!data || data.id !== id) return null;
    return { type: 'device', ...normalizePeerDevice(data) };
  }
  if (type === 'session') {
    if (!data || (data.deviceId && data.deviceId !== id)) return null;
    return { type: 'session', ...data, deviceId: id };
  }
  if (type === 'session_removed') {
    if (!data || (data.deviceId && data.deviceId !== id)) return null;
    if (!data.deviceId) {
      const target = (Array.isArray(state?.sessions) ? state.sessions : []).find((s) => s.id === data.id);
      if (target && target.deviceId !== id) return null;
    }
    return { type: 'session_removed', ...data };
  }
  if (type === 'relay') {
    if (!data || (data.deviceId && data.deviceId !== id)) return null;
    return data;
  }
  if (['delivery', 'catalog', 'account_usage', 'historical_usage'].includes(type)) {
    if (!data || (data.deviceId && data.deviceId !== id)) return null;
    return { type, ...data };
  }
  return null;
}
