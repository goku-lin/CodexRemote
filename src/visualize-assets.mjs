// Minimal MIT-licensed fallback stylesheet used when no local Codex visualize plugin assets are present.
export const VISUALIZE_CSS = `:root {
  color-scheme: light dark;
  --background: light-dark(#ffffff, #141416);
  --foreground: light-dark(#1a1c1f, #eceef2);
  --card: color-mix(in srgb, var(--foreground) 5%, var(--background));
  --card-foreground: var(--foreground);
  --popover: light-dark(#f7f8fa, #242428);
  --popover-foreground: var(--foreground);
  --primary: light-dark(#2563eb, #83c3ff);
  --primary-foreground: light-dark(#ffffff, #0d0d0d);
  --secondary: light-dark(#f1f3f5, #2a2a2e);
  --secondary-foreground: var(--foreground);
  --muted: color-mix(in srgb, var(--foreground) 10%, transparent);
  --muted-foreground: light-dark(rgba(0, 0, 0, 0.6), rgba(255, 255, 255, 0.56));
  --accent: light-dark(#e5f2ff, #0d273f);
  --accent-foreground: var(--primary);
  --destructive: light-dark(#c2410c, #ff8549);
  --border: light-dark(rgba(26, 28, 31, 0.1), rgba(255, 255, 255, 0.1));
  --input: light-dark(rgba(26, 28, 31, 0.16), rgba(255, 255, 255, 0.16));
  --ring: light-dark(rgba(37, 99, 235, 0.55), rgba(131, 195, 255, 0.72));
  --blue: light-dark(#2563eb, #339cff);
  --orange: light-dark(#d9480f, #fb6a22);
  --green: light-dark(#099268, #40c977);
  --red: light-dark(#e03131, #ff6764);
  --purple: light-dark(#7048e8, #ad7bf9);
  --yellow: light-dark(#f59f00, #ffd240);
  --viz-series-1: light-dark(#2563eb, #83c3ff);
  --viz-series-2: light-dark(#e8590c, #f59a56);
  --viz-series-3: light-dark(#2b8a3e, #74d58b);
  --viz-series-4: light-dark(#d6336c, #f08fc0);
  --viz-series-5: light-dark(#7048e8, #aa91ef);
  --viz-series-6: light-dark(#0c8599, #5acbc2);
  --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --radius: 8px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --radius-2xl: 16px;
  --radius-full: 9999px;
}
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }
*, *::before, *::after { box-sizing: border-box; }
html > body {
  margin: 0;
  color: var(--foreground);
  background: transparent;
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
h1, h2, h3, h4, h5, h6, p { margin-block: 0; }
h1 { font-size: 1.45em; font-weight: 600; }
h2 { font-size: 1.25em; font-weight: 600; }
h3 { font-size: 1.1em; font-weight: 600; }
h4, h5, h6 { font-size: 1em; font-weight: 600; }
a { color: var(--primary); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
code, pre { font-family: var(--font-mono); }
code:not(pre code) {
  padding: 1px 5px;
  border-radius: var(--radius-sm);
  background: var(--muted);
  font-size: 0.92em;
}
pre {
  margin: 0;
  padding: 10px 12px;
  overflow-x: auto;
  border-radius: var(--radius-md);
  background: var(--card);
  font-size: 12px;
  line-height: 1.5;
}
.table-responsive { width: 100%; overflow-x: auto; }
.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.92em;
  color: var(--foreground);
}
.table :is(th, td) {
  padding: 8px 14px 8px 0;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
}
.table thead :is(th, td) { font-weight: 600; border-bottom-color: var(--input); }
.table tbody tr:last-child :is(th, td) { border-bottom: 0; }
.card, .widget {
  min-width: 0;
  padding: 12px;
  border-radius: var(--radius-lg);
  color: var(--card-foreground);
  background: var(--card);
  border: 1px solid var(--border);
}
.viz-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px;
}
.viz-row, .viz-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.viz-stat { display: flex; flex-direction: column; gap: 2px; }
.viz-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: var(--muted);
  color: var(--muted-foreground);
  font-size: 12px;
  line-height: 1.2;
}
.btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  color: var(--secondary-foreground);
  background: var(--secondary);
  font: inherit;
  cursor: pointer;
}
.btn:hover:not(:disabled) { filter: brightness(1.08); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary {
  border-color: transparent;
  color: var(--primary-foreground);
  background: var(--foreground);
}
.btn-sm { min-height: 24px; padding: 2px 9px; font-size: 12px; }
.form-control, .form-select {
  display: block;
  width: 100%;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--input);
  border-radius: var(--radius-md);
  color: var(--foreground);
  background: var(--popover);
  font: inherit;
}
.form-control:focus-visible, .form-select:focus-visible, .btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}
.form-range { width: 100%; accent-color: var(--primary); cursor: pointer; }
.progress {
  display: flex;
  height: 8px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: var(--muted);
}
.progress-bar { height: 100%; background: var(--viz-series-1); }
.text-muted { color: var(--muted-foreground); }
svg { display: block; max-width: 100%; height: auto; }
`;
export const VISUALIZE_KIT_HTML = '<!--__INLINE_VISUALIZATION_FRAGMENT__-->';
export const VISUALIZE_CALENDAR_JS = '';
export const VISUALIZE_DASHBOARD_SOURCES_JS = '';
