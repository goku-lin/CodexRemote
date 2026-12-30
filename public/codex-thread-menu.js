const WORKING_STATUSES = [
  'running',
  'starting',
  'waiting_approval',
  'waiting_input',
  'interrupting'
];

const VIEWPORT_PADDING = 8;
const MAX_TITLE_LENGTH = 160;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isWorkingSession(session) {
  return WORKING_STATUSES.includes(session?.status);
}

const DEFAULT_SNOOZE_OPTIONS = [
  { mode: '1h', label: '1 小时后', hint: '', windowMinutes: null },
  { mode: 'tomorrow', label: '明天上午 9 点', hint: '明天 09:00', windowMinutes: null },
  { mode: 'quota_reset', label: '等到额度重置', hint: '', windowMinutes: null }
];

function renderMenuHtml(session, { hasDraft = false, snoozeOptions = [] } = {}) {
  const isWorking = isWorkingSession(session);
  const disabledAttr = isWorking ? ' disabled' : '';
  const items = [
    `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="pin">${escapeHtml(session?.pinned ? '取消置顶' : '置顶对话')}</button>`
  ];

  if (!isWorking) {
    items.push(
      `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="settle">${escapeHtml(session?.settled ? '移回活跃' : '标记已搞定')}</button>`
    );
    if (session?.snooze) {
      items.push(
        `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="unsnooze">取消延后提醒</button>`
      );
    } else {
      const opts = Array.isArray(snoozeOptions) && snoozeOptions.length ? snoozeOptions : DEFAULT_SNOOZE_OPTIONS;
      const optHtml = opts.map(opt => {
        const winAttr = opt.windowMinutes != null ? ` data-snooze-window="${escapeHtml(opt.windowMinutes)}"` : '';
        return `<button type="button" class="ctm-item ctm-snooze-item" role="menuitem" data-ctm-action="snooze" data-snooze-mode="${escapeHtml(opt.mode)}"${winAttr}><span>${escapeHtml(opt.label)}</span>${opt.hint ? `<small>${escapeHtml(opt.hint)}</small>` : ''}</button>`;
      }).join('');
      items.push(
        `<button type="button" class="ctm-item ctm-snooze-toggle" data-ctm-snooze-toggle="true" aria-expanded="false"><span>延后提醒</span><span class="ctm-submenu-chevron" aria-hidden="true">›</span></button>`,
        `<div class="ctm-snooze-list hidden" role="group" aria-label="选择延后时间">${optHtml}</div>`
      );
    }
  }

  items.push(
    `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="unread"${disabledAttr}>${escapeHtml(session?.unread ? '标为已读' : '标为未读')}</button>`,
    `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="rename">重命名对话</button>`,
    ...(hasDraft ? [`<button type="button" class="ctm-item" role="menuitem" data-ctm-action="discard-draft">放弃草稿</button>`] : []),
    `<button type="button" class="ctm-item is-accent" role="menuitem" data-ctm-action="handoff-t3">交给 T3 继续…</button>`,
    `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="copy-link">复制对话链接</button>`,
    `<div class="ctm-divider" role="separator"></div>`,
    `<button type="button" class="ctm-item" role="menuitem" data-ctm-action="archive"${disabledAttr}>归档对话</button>`,
    `<button type="button" class="ctm-item is-danger" role="menuitem" data-ctm-action="delete"${disabledAttr}>删除对话</button>`
  );

  return items.join('');
}

export function createCodexThreadMenu({
  menuEl,
  renameModal,
  renameInput,
  renameError,
  renameSaveBtn,
  renameCancelBtn,
  deleteModal,
  deleteDescEl,
  deleteError,
  deleteConfirmBtn,
  deleteCancelBtn,
  onAction
} = {}) {
  let activeSession = null;
  let menuOpenedAt = 0;
  let renameSession = null;
  let renameSubmitting = false;
  let deleteSession = null;
  let deleteSubmitting = false;

  const isMenuOpen = () => Boolean(menuEl && menuEl.classList && !menuEl.classList.contains('hidden'));
  const isModalOpen = (modal) => Boolean(modal && modal.classList && !modal.classList.contains('hidden'));

  const closeMenu = () => {
    activeSession = null;
    menuEl?.classList?.add('hidden');
  };

  const openMenu = (session, { x, y, anchorEl, hasDraft = false, snoozeOptions = [] } = {}) => {
    if (!menuEl || !session) return;
    activeSession = session;
    menuOpenedAt = Date.now();
    menuEl.innerHTML = renderMenuHtml(session, { hasDraft, snoozeOptions });
    menuEl.classList?.remove('hidden');

    if (menuEl.style) {
      menuEl.style.position = 'fixed';
      menuEl.style.left = '0px';
      menuEl.style.top = '0px';
    }

    let posX = VIEWPORT_PADDING;
    let posY = VIEWPORT_PADDING;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      posX = x;
      posY = y;
    } else if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
      const anchorRect = anchorEl.getBoundingClientRect();
      posX = anchorRect.left;
      posY = anchorRect.bottom + 4;
    }

    const rect = typeof menuEl.getBoundingClientRect === 'function'
      ? menuEl.getBoundingClientRect()
      : { width: 0, height: 0 };
    const viewportWidth = typeof window !== 'undefined' && Number.isFinite(window.innerWidth)
      ? window.innerWidth
      : 1024;
    const viewportHeight = typeof window !== 'undefined' && Number.isFinite(window.innerHeight)
      ? window.innerHeight
      : 768;

    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(posX, viewportWidth - rect.width - VIEWPORT_PADDING)
    );
    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(posY, viewportHeight - rect.height - VIEWPORT_PADDING)
    );

    if (menuEl.style) {
      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(top)}px`;
    }
  };

  const closeRenameModal = () => {
    if (renameSubmitting) return;
    renameSession = null;
    if (renameError) renameError.textContent = '';
    renameModal?.classList?.add('hidden');
  };

  const openRenameModal = (session) => {
    if (!renameModal || !session) return;
    renameSession = session;
    renameSubmitting = false;
    if (renameInput) renameInput.value = session?.title || '';
    if (renameError) renameError.textContent = '';
    if (renameSaveBtn) {
      renameSaveBtn.disabled = false;
      renameSaveBtn.textContent = '保存';
    }
    if (renameCancelBtn) renameCancelBtn.disabled = false;
    renameModal.classList?.remove('hidden');
    renameInput?.focus?.();
    renameInput?.select?.();
  };

  const submitRename = async () => {
    if (renameSubmitting || !renameSession) return;
    const title = typeof renameInput?.value === 'string' ? renameInput.value.trim() : '';
    if (!title) {
      if (renameError) renameError.textContent = '请输入对话标题。';
      renameInput?.focus?.();
      return;
    }
    if (title.length > MAX_TITLE_LENGTH) {
      if (renameError) renameError.textContent = `对话标题不能超过 ${MAX_TITLE_LENGTH} 个字符。`;
      renameInput?.focus?.();
      return;
    }

    if (renameError) renameError.textContent = '';
    renameSubmitting = true;
    if (renameSaveBtn) {
      renameSaveBtn.disabled = true;
      renameSaveBtn.textContent = '保存中…';
    }
    if (renameCancelBtn) renameCancelBtn.disabled = true;

    try {
      await onAction?.('rename', renameSession, { title });
      renameSubmitting = false;
      if (renameCancelBtn) renameCancelBtn.disabled = false;
      if (renameSaveBtn) {
        renameSaveBtn.disabled = false;
        renameSaveBtn.textContent = '保存';
      }
      closeRenameModal();
    } catch (error) {
      renameSubmitting = false;
      if (renameCancelBtn) renameCancelBtn.disabled = false;
      if (renameSaveBtn) {
        renameSaveBtn.disabled = false;
        renameSaveBtn.textContent = '保存';
      }
      if (renameError) renameError.textContent = error?.message || '重命名失败。';
    }
  };

  const closeDeleteModal = () => {
    if (deleteSubmitting) return;
    deleteSession = null;
    if (deleteError) deleteError.textContent = '';
    deleteModal?.classList?.add('hidden');
  };

  const openDeleteModal = (session) => {
    if (!deleteModal || !session) return;
    deleteSession = session;
    deleteSubmitting = false;
    if (deleteDescEl) {
      deleteDescEl.textContent = `确定要永久删除「${session?.title || '此对话'}」吗？该对话的本地记录将被移除且无法恢复。`;
    }
    if (deleteError) deleteError.textContent = '';
    if (deleteConfirmBtn) {
      deleteConfirmBtn.disabled = false;
      deleteConfirmBtn.textContent = '删除对话';
    }
    if (deleteCancelBtn) deleteCancelBtn.disabled = false;
    deleteModal.classList?.remove('hidden');
    deleteCancelBtn?.focus?.();
  };

  const submitDelete = async () => {
    if (deleteSubmitting || !deleteSession) return;
    if (deleteError) deleteError.textContent = '';
    deleteSubmitting = true;
    if (deleteConfirmBtn) {
      deleteConfirmBtn.disabled = true;
      deleteConfirmBtn.textContent = '正在删除…';
    }
    if (deleteCancelBtn) deleteCancelBtn.disabled = true;

    try {
      await onAction?.('delete', deleteSession);
      deleteSubmitting = false;
      if (deleteCancelBtn) deleteCancelBtn.disabled = false;
      if (deleteConfirmBtn) {
        deleteConfirmBtn.disabled = false;
        deleteConfirmBtn.textContent = '删除对话';
      }
      closeDeleteModal();
    } catch (error) {
      deleteSubmitting = false;
      if (deleteCancelBtn) deleteCancelBtn.disabled = false;
      if (deleteConfirmBtn) {
        deleteConfirmBtn.disabled = false;
        deleteConfirmBtn.textContent = '删除对话';
      }
      if (deleteError) deleteError.textContent = error?.message || '删除失败。';
    }
  };

  menuEl?.addEventListener?.('click', async (event) => {
    const snoozeToggle = event?.target?.closest?.('[data-ctm-snooze-toggle]');
    if (snoozeToggle && (typeof menuEl.contains !== 'function' || menuEl.contains(snoozeToggle))) {
      event.stopPropagation?.();
      const list = menuEl.querySelector?.('.ctm-snooze-list');
      if (list) {
        const nextHidden = !list.classList.contains('hidden');
        list.classList.toggle('hidden', nextHidden);
        snoozeToggle.setAttribute?.('aria-expanded', String(!nextHidden));
        if (!nextHidden && menuEl.style && typeof menuEl.getBoundingClientRect === 'function') {
          const rect = menuEl.getBoundingClientRect();
          const vh = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 768;
          if (rect.bottom > vh - VIEWPORT_PADDING) {
            const clampedTop = Math.max(VIEWPORT_PADDING, vh - rect.height - VIEWPORT_PADDING);
            menuEl.style.top = `${Math.round(clampedTop)}px`;
          }
        }
      }
      return;
    }
    const btn = event?.target?.closest?.('[data-ctm-action]');
    if (!btn || (typeof menuEl.contains === 'function' && !menuEl.contains(btn)) || btn.disabled) {
      return;
    }
    const action = btn.dataset?.ctmAction || btn.getAttribute?.('data-ctm-action');
    const snoozeMode = btn.dataset?.snoozeMode || btn.getAttribute?.('data-snooze-mode') || '';
    const snoozeWindowRaw = btn.dataset?.snoozeWindow || btn.getAttribute?.('data-snooze-window') || '';
    const session = activeSession;
    closeMenu();
    if (!action || !session) return;
    if (action === 'rename') {
      openRenameModal(session);
      return;
    }
    if (action === 'delete') {
      openDeleteModal(session);
      return;
    }
    if (action === 'snooze') {
      await onAction?.('snooze', session, {
        mode: snoozeMode,
        windowMinutes: snoozeWindowRaw ? Number(snoozeWindowRaw) : null
      });
      return;
    }
    await onAction?.(action, session);
  });

  renameSaveBtn?.addEventListener?.('click', () => {
    submitRename();
  });
  renameCancelBtn?.addEventListener?.('click', () => {
    closeRenameModal();
  });
  renameInput?.addEventListener?.('keydown', (event) => {
    if (!event) return;
    if (event.key === 'Enter') {
      event.preventDefault?.();
      submitRename();
    } else if (event.key === 'Escape') {
      event.preventDefault?.();
      closeRenameModal();
    }
  });
  renameModal?.addEventListener?.('click', (event) => {
    if (event?.target === renameModal) closeRenameModal();
  });

  deleteConfirmBtn?.addEventListener?.('click', () => {
    submitDelete();
  });
  deleteCancelBtn?.addEventListener?.('click', () => {
    closeDeleteModal();
  });
  deleteModal?.addEventListener?.('click', (event) => {
    if (event?.target === deleteModal) closeDeleteModal();
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('pointerdown', (event) => {
      if (!isMenuOpen()) return;
      if (menuEl && typeof menuEl.contains === 'function' && event?.target && menuEl.contains(event.target)) {
        return;
      }
      closeMenu();
    });

    document.addEventListener('keydown', (event) => {
      if (event?.key !== 'Escape') return;
      if (isMenuOpen()) {
        event.preventDefault?.();
        closeMenu();
      } else if (isModalOpen(renameModal)) {
        event.preventDefault?.();
        closeRenameModal();
      } else if (isModalOpen(deleteModal)) {
        event.preventDefault?.();
        closeDeleteModal();
      }
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('blur', () => {
      if (isMenuOpen()) closeMenu();
    });
    window.addEventListener('resize', () => {
      if (isMenuOpen()) closeMenu();
    });
    window.addEventListener('scroll', (event) => {
      if (!isMenuOpen()) return;
      if (Date.now() - menuOpenedAt < 120) return;
      if (menuEl && typeof menuEl.contains === 'function' && event?.target && menuEl.contains(event.target)) {
        return;
      }
      closeMenu();
    }, true);
  }

  return {
    openMenu,
    closeMenu,
    openRenameModal,
    closeRenameModal,
    openDeleteModal,
    closeDeleteModal,
    isMenuOpen
  };
}
