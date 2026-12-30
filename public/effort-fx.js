// Exact deterministic star hash and motion DOM builders ported from Codex Desktop's effort slider.
function starRand(index, seed) {
  const raw = 43758.5453 * Math.sin((index + 1) * 12.9898 + 78.233 * seed);
  return raw - Math.floor(raw);
}

const ORBIT_STARS_HTML = Array.from({ length: 42 }, (_, i) => {
  const base = 5 + 4 * starRand(i, 3);
  const phase = (i % 8) + starRand(i, 14);
  const orbitRadius = 34 + 12 * starRand(i, 12);
  const dotRadius = 0.6 + 0.4 * starRand(i, 4);
  return `<span style="--dot-radius:${dotRadius.toFixed(3)}px;--orbit-radius:${orbitRadius.toFixed(2)}cqw;animation-delay:calc(${(-phase * base).toFixed(3)}s * var(--orbit-time-scale));animation-duration:calc(${(8 * base).toFixed(3)}s * var(--orbit-time-scale))"></span>`;
}).join('');

export function buildEffortFxHtml({ rotating = false, highlighted = false, speed = '' } = {}) {
  const showHighlight = Boolean(highlighted || rotating);
  const showStars = Boolean(rotating || highlighted || speed);
  const speedAttr = speed ? ` data-speed="${speed === 'ultrafast' ? 'ultrafast' : 'priority'}"` : '';
  const highlight = `<div class="codex-fx-highlight${showHighlight ? ' is-visible' : ''}"><div class="codex-fx-gradient${rotating ? ' is-persistent' : ''}"></div></div>`;
  if (!showStars) return highlight;
  if (rotating) return `${highlight}<div class="codex-fx-orbit"${speedAttr}>${ORBIT_STARS_HTML}</div>`;
  return `${highlight}<div class="codex-fx-dots"${speedAttr}><div class="codex-fx-far"></div><div class="codex-fx-mid"></div><div class="codex-fx-near"></div></div>`;
}

export function codexPermIconSvg(permissionId = '') {
  if (permissionId === 'read-only') {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  }
  if (permissionId === 'workspace-write') {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  }
  if (permissionId === 'danger-full-access') {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 19.5 5.5V11c0 4.8-3.2 8.7-7.5 10.5C7.7 19.7 4.5 15.8 4.5 11V5.5L12 2.5Z"/><path d="m4.5 4.5 15 15"/></svg>';
  }
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 19.5 5.5V11c0 4.8-3.2 8.7-7.5 10.5C7.7 19.7 4.5 15.8 4.5 11V5.5L12 2.5Z"/></svg>';
}
