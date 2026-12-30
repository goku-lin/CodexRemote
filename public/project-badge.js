export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]
));

const TONES = ['emerald', 'amber', 'violet', 'cyan', 'rose', 'blue', 'indigo', 'teal'];

function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function projectBadge(name) {
  const raw = String(name || '?').trim();
  const key = raw.toLowerCase();
  const tone = TONES[hashString(key) % TONES.length];
  if (/^[\u4e00-\u9fff]/.test(raw)) {
    return { text: raw[0], tone };
  }
  const camelParts = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-./\\]+/)
    .filter(Boolean);
  let text;
  if (camelParts.length >= 2) {
    text = (camelParts[0][0] + camelParts[1][0]).toUpperCase();
  } else {
    const clean = raw.replace(/[^a-zA-Z0-9]/g, '');
    text = (clean.slice(0, 2) || raw.slice(0, 1) || '?').toUpperCase();
  }
  return { text, tone };
}

export function projectBadgeHtml(name, extraClass = '') {
  const { text, tone } = projectBadge(name);
  const cls = extraClass ? `proj-badge tone-${tone} ${extraClass}` : `proj-badge tone-${tone}`;
  return `<span class="${cls}" aria-hidden="true">${escapeHtml(text)}</span>`;
}

export function relativeTimeZh(value) {
  const ts = typeof value === 'number' ? value : Date.parse(value || '');
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时`;
  if (diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)} 天`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function workingElapsedZh(value, now = Date.now()) {
  const ts = typeof value === 'number' ? value : Date.parse(value || '');
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const mins = Math.floor(Math.max(0, now - ts) / 60_000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hours} 小时 ${rem} 分` : `${hours} 小时`;
}
