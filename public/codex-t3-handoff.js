function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizePath(raw) {
  return String(raw || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function matchT3Project(session, projects = []) {
  if (!Array.isArray(projects) || !projects.length) return null;
  const cwd = normalizePath(session?.cwd || session?.projectCwd || '');
  if (cwd) {
    const exact = projects.find(p => normalizePath(p?.workspaceRoot) === cwd);
    if (exact) return exact;
    const nested = projects.find(p => {
      const root = normalizePath(p?.workspaceRoot);
      if (!root) return false;
      return cwd.startsWith(root + '/') || root.startsWith(cwd + '/');
    });
    if (nested) return nested;
  }
  const pName = String(session?.projectName || '').trim().toLowerCase();
  if (pName) {
    const byName = projects.find(p => String(p?.title || '').trim().toLowerCase() === pName);
    if (byName) return byName;
  }
  return projects[0] || null;
}

export function flattenT3Models(catalog) {
  const providers = Array.isArray(catalog?.providers) ? catalog.providers : [];
  const groups = [];
  const all = [];
  for (const provider of providers) {
    if (!provider || provider.enabled === false) continue;
    const instanceId = provider.instanceId || provider.providerInstanceId || provider.id || '';
    const models = Array.isArray(provider.models) ? provider.models : [];
    if (!instanceId || !models.length) continue;
    const items = [];
    for (const m of models) {
      const modelId = typeof m === 'string' ? m : (m?.id || m?.slug || m?.model || '');
      if (!modelId) continue;
      const modelLabel = typeof m === 'string' ? m : (m?.label || m?.name || m?.displayName || modelId);
      const key = `${instanceId}::${modelId}`;
      const entry = { key, instanceId, model: modelId, label: String(modelLabel) };
      items.push(entry);
      all.push(entry);
    }
    if (items.length) {
      groups.push({
        instanceId,
        label: String(provider.label || provider.displayName || provider.name || instanceId),
        models: items
      });
    }
  }
  const pick = pred => all.find(pred)?.key || '';
  const defaultKey =
    pick(m => m.instanceId === 'antigravity' && m.model === 'gemini-pro-orchestrator-neon')
    || pick(m => m.instanceId === 'antigravity' && m.model === 'gemini-4-neon')
    || pick(m => m.instanceId === 'antigravity')
    || pick(m => m.instanceId === 'acpRegistry_deepseek_harness')
    || pick(m => m.instanceId === 'claudeAgent')
    || (all[0]?.key || '');
  return { groups, defaultKey };
}

export function createCodexT3Handoff({
  modalEl,
  titleInput,
  projectSelect,
  modelSelect,
  scopeSelect,
  noteInput,
  autoSwitchInput,
  sendNowInput,
  metaEl,
  errorEl,
  submitBtn,
  cancelBtn,
  closeBtn,
  api,
  onSuccess
} = {}) {
  let activeSession = null;
  let loading = false;
  let submitting = false;
  let loadSeq = 0;

  const isOpen = () => Boolean(modalEl && modalEl.classList && !modalEl.classList.contains('hidden'));

  const setError = message => {
    if (errorEl) errorEl.textContent = message ? String(message) : '';
  };

  const syncButtons = () => {
    const busy = loading || submitting;
    if (submitBtn) {
      submitBtn.disabled = busy || !projectSelect?.value || !modelSelect?.value;
      submitBtn.textContent = submitting
        ? '正在交接…'
        : loading
          ? '正在读取 T3…'
          : (sendNowInput?.checked ? '创建并立即交给 T3' : '转到 T3（待发送）');
    }
    if (cancelBtn) cancelBtn.disabled = submitting;
    if (closeBtn) closeBtn.disabled = submitting;
    if (titleInput) titleInput.disabled = submitting;
    if (projectSelect) projectSelect.disabled = busy;
    if (modelSelect) modelSelect.disabled = busy;
    if (scopeSelect) scopeSelect.disabled = submitting;
    if (noteInput) noteInput.disabled = submitting;
    if (sendNowInput) sendNowInput.disabled = submitting;
  };

  const close = ({ force = false } = {}) => {
    if (submitting && !force) return false;
    loadSeq++;
    activeSession = null;
    loading = false;
    setError('');
    modalEl?.classList?.add('hidden');
    return true;
  };

  const populate = (session, bootstrap) => {
    const projects = Array.isArray(bootstrap?.projects) ? bootstrap.projects : [];
    const matched = matchT3Project(session, projects);
    if (projectSelect) {
      projectSelect.innerHTML = projects.length
        ? projects.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title || p.id)}</option>`).join('')
        : '<option value="">无可用项目</option>';
      projectSelect.value = matched?.id || projects[0]?.id || '';
    }
    const { groups, defaultKey } = flattenT3Models(bootstrap?.catalog);
    if (modelSelect) {
      modelSelect.innerHTML = groups.length
        ? groups.map(g => `<optgroup label="${escapeHtml(g.label)}">${g.models.map(m => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`).join('')}</optgroup>`).join('')
        : '<option value="">无可用模型</option>';
      if (defaultKey) modelSelect.value = defaultKey;
    }
    if (!projects.length || !groups.length) {
      setError(!projects.length ? 'T3 中暂无可用项目，请先在 T3 添加项目。' : 'T3 中暂无可用模型，请先在 T3 启用模型提供商。');
    }
  };

  const open = async (session) => {
    if (!modalEl || !session) return;
    const seq = ++loadSeq;
    activeSession = session;
    loading = true;
    submitting = false;
    setError('');
    if (titleInput) titleInput.value = session.title || '';
    if (noteInput) noteInput.value = '';
    if (scopeSelect) scopeSelect.value = '12';
    if (autoSwitchInput) autoSwitchInput.checked = true;
    if (sendNowInput) sendNowInput.checked = false;
    if (metaEl) metaEl.textContent = `原对话：${session.projectName || 'Codex'} · ${session.title || '未命名对话'}`;
    if (projectSelect) projectSelect.innerHTML = '<option value="">正在读取 T3 项目…</option>';
    if (modelSelect) modelSelect.innerHTML = '<option value="">正在读取 T3 模型…</option>';
    modalEl.classList?.remove('hidden');
    syncButtons();
    try {
      const data = await api('/api/t3/bootstrap');
      if (seq !== loadSeq || !isOpen()) return;
      if (!data?.available) {
        loading = false;
        setError(data?.reason || '本机 T3 Code 暂未连接，请确认 T3 已启动。');
        syncButtons();
        return;
      }
      populate(session, data);
      loading = false;
      syncButtons();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => noteInput?.focus?.());
      else noteInput?.focus?.();
    } catch (error) {
      if (seq !== loadSeq || !isOpen()) return;
      loading = false;
      setError(error?.message || '读取 T3 项目和模型失败。');
      syncButtons();
    }
  };

  const submit = async () => {
    if (!activeSession || loading || submitting) return;
    const projectId = String(projectSelect?.value || '').trim();
    const rawModel = String(modelSelect?.value || '');
    const sep = rawModel.indexOf('::');
    const instanceId = sep > 0 ? rawModel.slice(0, sep) : '';
    const model = sep > 0 ? rawModel.slice(sep + 2) : '';
    if (!projectId) { setError('请选择目标 T3 项目。'); return; }
    if (!instanceId || !model) { setError('请选择目标 T3 模型。'); return; }

    submitting = true;
    setError('');
    syncButtons();
    try {
      const maxTurnsRaw = scopeSelect?.value || '12';
      const sendImmediately = Boolean(sendNowInput?.checked);
      const result = await api(`/api/sessions/${encodeURIComponent(activeSession.id)}/handoff-t3`, {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          modelSelection: { instanceId, model },
          title: String(titleInput?.value || '').trim() || activeSession.title || '来自 Codex 的交接',
          maxTurns: maxTurnsRaw === 'all' ? 'all' : Number(maxTurnsRaw) || 12,
          extraInstruction: String(noteInput?.value || '').trim(),
          sendImmediately,
          runtimeMode: 'full-access',
          interactionMode: 'default'
        })
      });
      const autoSwitch = Boolean(autoSwitchInput?.checked ?? true);
      submitting = false;
      close({ force: true });
      onSuccess?.(result, { autoSwitch, sendImmediately });
    } catch (error) {
      submitting = false;
      setError(error?.message || '交给 T3 失败，请稍后重试。');
      syncButtons();
    }
  };

  projectSelect?.addEventListener?.('change', syncButtons);
  modelSelect?.addEventListener?.('change', syncButtons);
  sendNowInput?.addEventListener?.('change', syncButtons);
  submitBtn?.addEventListener?.('click', () => { void submit(); });
  cancelBtn?.addEventListener?.('click', () => { close(); });
  closeBtn?.addEventListener?.('click', () => { close(); });
  modalEl?.addEventListener?.('click', event => {
    if (event.target === modalEl) close();
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !isOpen()) return;
      event.preventDefault();
      close();
    });
  }

  return { open, close, isOpen };
}
