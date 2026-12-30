const modeKey = 'codex-relay-product-mode';
const validModes = new Set(['codex', 't3']);

export function setupChatGptMode({ storage = globalThis.localStorage, onModeChange } = {}) {
  const get = id => document.getElementById(id);
  const state = { mode: 'codex' };
  try {
    const saved = storage?.getItem(modeKey);
    if (validModes.has(saved)) state.mode = saved;
    else if (saved) storage?.setItem(modeKey, 'codex');
  } catch { /* use Codex as the safe default */ }

  function saveMode() {
    try { storage?.setItem(modeKey, state.mode); } catch { /* optional preference */ }
  }

  function renderModeControls() {
    document.querySelectorAll('[data-quick-mode]').forEach(button => {
      button.setAttribute('aria-selected', String(button.dataset.quickMode === state.mode));
    });
  }

  function setMode(mode) {
    const next = validModes.has(mode) ? mode : 'codex';
    state.mode = next;
    saveMode();
    renderModeControls();
    const main = document.querySelector('.main'), app = document.querySelector('.app');
    main?.classList.remove('chatgpt-active');
    app?.classList.remove('chatgpt-mode');
    main?.classList.toggle('t3-active', next === 't3');
    app?.classList.toggle('t3-mode', next === 't3');
    const t3View = get('t3View');
    if (t3View) t3View.classList.toggle('hidden', next !== 't3');
    onModeChange?.(next);
  }

  setMode(state.mode);
  return { get mode() { return state.mode; }, setMode, getMode: () => state.mode };
}
