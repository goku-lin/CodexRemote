function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function defaultBadgeHtml(name) {
  const ch = String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
  return `<span class="proj-badge tone-blue">${escapeHtml(ch)}</span>`;
}

export function createNewThreadPalette({
  modalEl,
  inputEl,
  listEl,
  errorEl,
  metaEl,
  advancedBtn,
  getProjects,
  getCurrentProjectId,
  getSummaryText,
  renderBadgeHtml,
  onSelectProject,
  onOpenAdvanced
} = {}) {
  let query = '';
  let activeIndex = 0;
  let visibleProjects = [];
  let submitting = false;
  let busyProjectId = null;

  const isOpen = () => Boolean(modalEl && modalEl.classList && !modalEl.classList.contains('hidden'));

  const setError = (message) => {
    if (errorEl) errorEl.textContent = message ? String(message) : '';
  };

  const setControlsDisabled = (disabled) => {
    if (inputEl) inputEl.disabled = Boolean(disabled);
    if (advancedBtn) advancedBtn.disabled = Boolean(disabled);
  };

  const sortedProjects = () => {
    const raw = typeof getProjects === 'function' ? (getProjects() || []) : [];
    const currentId = typeof getCurrentProjectId === 'function' ? getCurrentProjectId() : '';
    const seen = new Set();
    const list = [];
    for (const item of raw) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      list.push(item);
    }
    if (!currentId) return list;
    return [
      ...list.filter(item => item.id === currentId),
      ...list.filter(item => item.id !== currentId)
    ];
  };

  const filteredProjects = () => {
    const all = sortedProjects();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return all;
    return all.filter(item =>
      String(item.name || '').toLowerCase().includes(q)
      || String(item.cwd || '').toLowerCase().includes(q)
    );
  };

  const syncActiveHighlight = ({ scroll = false } = {}) => {
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
    const rows = listEl.querySelectorAll('[data-ntp-idx]');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const active = i === activeIndex;
      row.classList?.toggle('is-active', active);
      row.setAttribute?.('aria-selected', String(active));
      if (active && scroll) {
        row.scrollIntoView?.({ block: 'nearest' });
      }
    }
  };

  const render = () => {
    if (metaEl) {
      metaEl.textContent = typeof getSummaryText === 'function' ? String(getSummaryText() || '') : '';
    }
    if (!listEl) return;
    const currentId = typeof getCurrentProjectId === 'function' ? getCurrentProjectId() : '';
    visibleProjects = filteredProjects();
    if (!visibleProjects.length) {
      activeIndex = 0;
      listEl.innerHTML = `<div class="ntp-empty">${query.trim() ? '没有匹配的项目' : '暂无可用项目'}</div>`;
      return;
    }
    activeIndex = Math.max(0, Math.min(activeIndex, visibleProjects.length - 1));
    const badgeFn = typeof renderBadgeHtml === 'function' ? renderBadgeHtml : defaultBadgeHtml;
    listEl.innerHTML = visibleProjects.map((project, idx) => {
      const isCurrent = Boolean(currentId && project.id === currentId);
      const isActive = idx === activeIndex;
      const isBusy = Boolean(submitting && busyProjectId === project.id);
      const classes = [
        'ntp-row',
        isActive ? 'is-active' : '',
        isCurrent ? 'is-current' : '',
        isBusy ? 'is-busy' : ''
      ].filter(Boolean).join(' ');
      const disabledAttr = submitting ? ' disabled' : '';
      return `<button type="button" role="option" class="${classes}" aria-selected="${isActive}" data-ntp-idx="${idx}" data-ntp-project="${escapeHtml(project.id)}"${disabledAttr}>
        ${badgeFn(project.name)}
        <span class="ntp-row-body">
          <span class="ntp-row-title"><span class="ntp-row-name">${escapeHtml(project.name || '未命名项目')}</span>${isCurrent ? '<span class="ntp-current-tag">当前</span>' : ''}</span>
          ${project.cwd ? `<span class="ntp-row-path" title="${escapeHtml(project.cwd)}">${escapeHtml(project.cwd)}</span>` : ''}
        </span>
        <span class="ntp-row-tail">${isBusy ? '<i class="t3-spinner" aria-hidden="true"></i>' : '↵'}</span>
      </button>`;
    }).join('');
  };

  const close = ({ force = false } = {}) => {
    if (submitting && !force) return false;
    query = '';
    activeIndex = 0;
    busyProjectId = null;
    setError('');
    setControlsDisabled(false);
    modalEl?.classList?.add('hidden');
    return true;
  };

  const open = () => {
    if (!modalEl) return;
    query = '';
    activeIndex = 0;
    busyProjectId = null;
    submitting = false;
    setError('');
    setControlsDisabled(false);
    if (inputEl) inputEl.value = '';
    render();
    modalEl.classList?.remove('hidden');
    const focusInput = () => {
      inputEl?.focus?.();
      inputEl?.select?.();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusInput);
    else focusInput();
  };

  const selectProject = async (project) => {
    if (!project || submitting) return;
    if (typeof onSelectProject !== 'function') {
      close({ force: true });
      return;
    }
    submitting = true;
    busyProjectId = project.id;
    setError('');
    setControlsDisabled(true);
    render();
    try {
      await onSelectProject(project);
      submitting = false;
      busyProjectId = null;
      setControlsDisabled(false);
      close({ force: true });
    } catch (error) {
      submitting = false;
      busyProjectId = null;
      setControlsDisabled(false);
      setError(error?.message || '新建对话失败');
      render();
      inputEl?.focus?.();
    }
  };

  const moveSelection = (delta) => {
    if (!visibleProjects.length || submitting) return;
    const len = visibleProjects.length;
    activeIndex = (activeIndex + delta + len) % len;
    syncActiveHighlight({ scroll: true });
  };

  inputEl?.addEventListener?.('input', () => {
    query = inputEl.value || '';
    activeIndex = 0;
    setError('');
    render();
  });

  inputEl?.addEventListener?.('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = visibleProjects[activeIndex];
      if (target) void selectProject(target);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation?.();
      close();
    }
  });

  listEl?.addEventListener?.('click', (event) => {
    const row = event.target?.closest?.('[data-ntp-idx]');
    if (!row || submitting) return;
    const idx = Number(row.dataset.ntpIdx);
    const target = Number.isInteger(idx) ? visibleProjects[idx] : null;
    if (target) void selectProject(target);
  });

  listEl?.addEventListener?.('mousemove', (event) => {
    if (submitting) return;
    const row = event.target?.closest?.('[data-ntp-idx]');
    if (!row) return;
    const idx = Number(row.dataset.ntpIdx);
    if (!Number.isInteger(idx) || idx === activeIndex || idx < 0 || idx >= visibleProjects.length) return;
    activeIndex = idx;
    syncActiveHighlight({ scroll: false });
  });

  modalEl?.addEventListener?.('click', (event) => {
    if (event.target === modalEl) close();
  });

  advancedBtn?.addEventListener?.('click', () => {
    if (submitting) return;
    close({ force: true });
    onOpenAdvanced?.();
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !isOpen()) return;
      event.preventDefault();
      close();
    });
  }

  return { open, close, isOpen, render };
}
