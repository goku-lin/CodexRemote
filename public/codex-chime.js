// Subtle dual-tone Web Audio chimes inspired by native T3 Code.
// Zero external audio assets; safe with minimal AudioContext mocks.

export function classifyNoticeChimeKind(notices) {
  if (!Array.isArray(notices) || !notices.length) return null;
  if (notices.some(item => ['approval', 'question', 'failed'].includes(item?.kind))) return 'attention';
  if (notices.some(item => item?.kind === 'interrupted')) return 'interrupted';
  return 'completion';
}

const CHIME_PATTERNS = {
  completion: [
    { freq: 659.25, delay: 0, duration: 0.16, gain: 0.045, type: 'sine' },
    { freq: 880, delay: 0.09, duration: 0.24, gain: 0.04, type: 'triangle' }
  ],
  attention: [
    { freq: 783.99, delay: 0, duration: 0.14, gain: 0.055, type: 'sine' },
    { freq: 1046.5, delay: 0.1, duration: 0.2, gain: 0.05, type: 'sine' }
  ],
  interrupted: [
    { freq: 659.25, delay: 0, duration: 0.12, gain: 0.04, type: 'sine' },
    { freq: 523.25, delay: 0.09, duration: 0.18, gain: 0.035, type: 'sine' }
  ]
};

export function createChimePlayer({ getAudioContext, cooldownMs = 1200, now = () => Date.now() } = {}) {
  const lastPlayedByKind = new Map();

  const play = (kind, { force = false } = {}) => {
    if (!kind) return false;
    const notes = CHIME_PATTERNS[kind];
    if (!notes) return false;
    const ctx = getAudioContext?.();
    if (!ctx || ctx.state !== 'running') return false;
    const ts = now();
    if (!force) {
      const prev = lastPlayedByKind.get(kind);
      if (Number.isFinite(prev) && ts - prev < cooldownMs) return false;
    }
    const baseTime = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    try {
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        if (note.type && 'type' in osc) osc.type = note.type;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = note.freq;
        const startAt = baseTime + note.delay;
        gain.gain.setValueAtTime(note.gain, startAt);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + note.duration);
        osc.start(startAt);
        osc.stop(startAt + note.duration);
      }
      lastPlayedByKind.set(kind, ts);
      return true;
    } catch {
      return false;
    }
  };

  return { play };
}
