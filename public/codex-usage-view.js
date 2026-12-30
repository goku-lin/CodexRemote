const CHART_WIDTH = 960;
const CHART_HEIGHT = 260;
const CHART_TOP_PAD = 8;
const CHART_PLOT_HEIGHT = 252;
const CHART_TICK_TARGET = 4;

const MODEL_COLORS = [
  '#eceef2',
  '#7ab8f5',
  '#34d399',
  '#a78bfa',
  '#fbbf24',
  '#22d3ee',
  '#94a3b8',
];

const SEGMENT_COLORS = {
  uncached: 'rgba(236, 238, 242, 0.58)',
  cached: 'rgba(236, 238, 242, 0.24)',
  reasoning: 'rgba(167, 139, 250, 0.88)',
  output: 'rgba(236, 238, 242, 0.94)',
};

function escapeUsageHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function formatCompactTokenCount(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1e12) return `${(num / 1e12).toFixed(num >= 1e13 ? 0 : 1)}T`;
  if (num >= 1e9) return `${(num / 1e9).toFixed(num >= 1e11 ? 0 : 1)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(num >= 1e8 ? 0 : 1)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(num >= 1e5 ? 0 : 1)}K`;
  return String(Math.round(num));
}

export function formatExactTokenCount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('zh-CN').format(Math.round(num));
}

export function formatUsageModelLabel(model) {
  const raw = String(model || '').trim();
  if (!raw || raw === 'unknown') return '未知模型';
  if (/^gpt-/i.test(raw)) {
    return raw
      .replace(/^gpt-/i, 'GPT-')
      .replace(/-(sol|astra|luna|terra|codex|mini|nano|pro|max|plus|preview)$/gi, (_, name) => ` ${name[0].toUpperCase()}${name.slice(1)}`);
  }
  if (/^codex-/i.test(raw)) {
    return raw
      .split('-')
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
      .join(' ');
  }
  return raw;
}

function niceScale(maxValue, targetTicks = CHART_TICK_TARGET) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 0, ticks: [0] };
  }
  const rawStep = maxValue / targetTicks;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const step = Math.max((residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1) * magnitude, 1);
  const max = Math.ceil(maxValue / step) * step;
  const ticks = [];
  for (let tick = 0; tick <= max + step * 1e-6; tick += step) {
    ticks.push(tick);
  }
  return { max, ticks };
}

function valueToY(value, max) {
  if (!max || max <= 0) return CHART_HEIGHT;
  return CHART_HEIGHT - (value / max) * CHART_PLOT_HEIGHT;
}

function monotoneSlopes(coords) {
  const count = coords.length;
  if (count < 2) return [0];
  const secants = [];
  for (let i = 0; i < count - 1; i += 1) {
    const dx = coords[i + 1].x - coords[i].x;
    const dy = coords[i + 1].y - coords[i].y;
    secants.push(dx === 0 ? 0 : dy / dx);
  }
  const slopes = Array.from({ length: count }, () => 0);
  slopes[0] = secants[0];
  slopes[count - 1] = secants[count - 2];
  for (let i = 1; i < count - 1; i += 1) {
    const prev = secants[i - 1];
    const next = secants[i];
    slopes[i] = prev * next <= 0 ? 0 : (prev + next) / 2;
  }
  for (let i = 0; i < count - 1; i += 1) {
    const secant = secants[i];
    if (secant === 0) {
      slopes[i] = 0;
      slopes[i + 1] = 0;
      continue;
    }
    const alpha = slopes[i] / secant;
    const beta = slopes[i + 1] / secant;
    const sq = alpha * alpha + beta * beta;
    if (sq > 9) {
      const factor = 3 / Math.sqrt(sq);
      slopes[i] = factor * alpha * secant;
      slopes[i + 1] = factor * beta * secant;
    }
  }
  return slopes;
}

function cubicPath(coords) {
  if (coords.length < 2) return '';
  const slopes = monotoneSlopes(coords);
  let d = `M${coords[0].x.toFixed(2)},${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const from = coords[i];
    const to = coords[i + 1];
    const dx = to.x - from.x;
    const c1x = from.x + dx / 3;
    const c1y = from.y + (slopes[i] * dx) / 3;
    const c2x = to.x - dx / 3;
    const c2y = to.y - (slopes[i + 1] * dx) / 3;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${to.x.toFixed(2)},${to.y.toFixed(2)}`;
  }
  return d;
}

function areaFromLine(linePath) {
  if (!linePath) return '';
  return `${linePath} L${CHART_WIDTH},${CHART_HEIGHT} L0,${CHART_HEIGHT} Z`;
}

export function buildUsageChartGeometry(rawPoints = []) {
  const points = Array.isArray(rawPoints) ? rawPoints : [];
  if (points.length === 0) {
    return {
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      topPad: CHART_TOP_PAD,
      max: 0,
      ticks: [{ value: 0, topPct: 100, y: CHART_HEIGHT }],
      coords: [],
      stepX: 0,
      linePath: '',
      areaPath: '',
    };
  }
  const maxVal = points.reduce((best, p) => Math.max(best, Number(p?.totalTokens) || 0), 0);
  const scale = niceScale(maxVal, CHART_TICK_TARGET);
  const stepX = points.length < 2 ? 0 : CHART_WIDTH / (points.length - 1);
  const coords = points.map((p, index) => {
    const total = Math.max(0, Number(p?.totalTokens) || 0);
    const x = points.length === 1 ? CHART_WIDTH / 2 : index * stepX;
    const y = valueToY(total, scale.max);
    return {
      x,
      y,
      xPct: (x / CHART_WIDTH) * 100,
      yPct: (y / CHART_HEIGHT) * 100,
      total,
    };
  });
  let linePath = '';
  let areaPath = '';
  if (coords.length >= 2) {
    linePath = cubicPath(coords);
    areaPath = areaFromLine(linePath);
  } else if (coords.length === 1) {
    const y = coords[0].y.toFixed(2);
    linePath = `M0,${y} L${CHART_WIDTH},${y}`;
    areaPath = `M0,${y} L${CHART_WIDTH},${y} L${CHART_WIDTH},${CHART_HEIGHT} L0,${CHART_HEIGHT} Z`;
  }
  const ticks = scale.ticks.map((tick) => {
    const y = valueToY(tick, scale.max);
    return {
      value: tick,
      y,
      topPct: (y / CHART_HEIGHT) * 100,
    };
  });
  return {
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
    topPad: CHART_TOP_PAD,
    max: scale.max,
    ticks,
    coords,
    stepX,
    linePath,
    areaPath,
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatSlotAxisLabel(atMs, resolution, tzOffsetMinutes) {
  const shifted = new Date(atMs - tzOffsetMinutes * 60_000);
  if (resolution === 'hour') {
    return `${pad2(shifted.getUTCHours())}:00`;
  }
  return `${pad2(shifted.getUTCMonth() + 1)}/${pad2(shifted.getUTCDate())}`;
}

function formatSlotFullLabel(atMs, resolution, tzOffsetMinutes) {
  const shifted = new Date(atMs - tzOffsetMinutes * 60_000);
  const datePart = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
  if (resolution === 'hour') {
    return `${datePart} ${pad2(shifted.getUTCHours())}:00`;
  }
  if (resolution === 'week') {
    return `${datePart} 当周`;
  }
  return datePart;
}

function formatPercent(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return '0.0%';
  const pct = ratio * 100;
  if (pct >= 99.95) return '100%';
  if (pct < 0.1) return '<0.1%';
  return `${pct.toFixed(1)}%`;
}

function computeTotals(history) {
  const models = Array.isArray(history?.models) ? history.models : [];
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let calls = Number(history?.calls) || 0;
  let sumCalls = 0;
  let weightedRateNum = 0;
  let weightedRateDen = 0;
  for (const m of models) {
    inputTokens += Number(m.inputTokens) || 0;
    cachedInputTokens += Number(m.cachedInputTokens) || 0;
    outputTokens += Number(m.outputTokens) || 0;
    reasoningTokens += Number(m.reasoningTokens) || 0;
    const mc = Number(m.calls) || 0;
    sumCalls += mc;
    if (Number.isFinite(m.averageTokensPerSecond) && m.averageTokensPerSecond > 0) {
      const weight = (Number(m.outputTokens) || 0) || mc || 1;
      weightedRateNum += m.averageTokensPerSecond * weight;
      weightedRateDen += weight;
    }
  }
  if (!calls && sumCalls) calls = sumCalls;
  const totalTokens = Number(history?.totalTokens) || 0;
  const uncachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
  const nonReasoningOutputTokens = Math.max(0, outputTokens - reasoningTokens);
  const cacheHitRate = inputTokens > 0 ? cachedInputTokens / inputTokens : 0;
  const avgSpeed = weightedRateDen > 0 ? weightedRateNum / weightedRateDen : null;
  return {
    totalTokens,
    inputTokens,
    cachedInputTokens,
    uncachedInputTokens,
    outputTokens,
    reasoningTokens,
    nonReasoningOutputTokens,
    cacheHitRate,
    calls,
    avgSpeed,
  };
}

function renderChartSection(series, isLoadingRange) {
  const resolution = series?.resolution || 'day';
  const tzOffsetMinutes = Number.isInteger(series?.tzOffsetMinutes) ? series.tzOffsetMinutes : new Date().getTimezoneOffset();
  const points = Array.isArray(series?.points) ? series.points : [];
  const heading = resolution === 'hour' ? '每小时处理 Token' : resolution === 'week' ? '每周处理 Token' : '每日处理 Token';
  if (points.length === 0) {
    return `<div class="t3u-chart-col"><h3 class="t3u-section-title">${heading}</h3><div class="t3u-chart-empty">${isLoadingRange ? '正在加载趋势数据…' : '当前范围暂无时间趋势数据'}</div></div>`;
  }
  const geo = buildUsageChartGeometry(points);
  const payload = points.map((p, index) => {
    const total = Math.max(0, Number(p.totalTokens) || 0);
    const input = Math.max(0, Number(p.inputTokens) || 0);
    const cached = Math.max(0, Number(p.cachedInputTokens) || 0);
    const output = Math.max(0, Number(p.outputTokens) || 0);
    const reasoning = Math.max(0, Number(p.reasoningTokens) || 0);
    return {
      at: p.at,
      label: formatSlotFullLabel(p.at, resolution, tzOffsetMinutes),
      total,
      cached,
      uncached: Math.max(0, input - cached),
      output,
      reasoning,
      calls: Math.max(0, Number(p.calls) || 0),
      x: geo.coords[index].x,
      xPct: Number(geo.coords[index].xPct.toFixed(3)),
      yPct: Number(geo.coords[index].yPct.toFixed(3)),
    };
  });
  const gridLines = geo.ticks
    .map((t) => `<line x1="0" x2="${geo.width}" y1="${t.y.toFixed(2)}" y2="${t.y.toFixed(2)}" class="t3u-grid-line" vector-effect="non-scaling-stroke"/>`)
    .join('');
  const yLabels = geo.ticks
    .map((t) => `<span class="t3u-yaxis-label" style="top:${t.topPct.toFixed(2)}%">${t.value === 0 ? '0' : formatCompactTokenCount(t.value)}</span>`)
    .join('');
  const firstLabel = formatSlotAxisLabel(points[0].at, resolution, tzOffsetMinutes);
  const midLabel = formatSlotAxisLabel(points[Math.floor(points.length / 2)].at, resolution, tzOffsetMinutes);
  const lastLabel = formatSlotAxisLabel(points[points.length - 1].at, resolution, tzOffsetMinutes);
  const xLabels = points.length === 1
    ? `<span></span><span>${escapeUsageHtml(firstLabel)}</span><span></span>`
    : `<span>${escapeUsageHtml(firstLabel)}</span><span>${escapeUsageHtml(midLabel)}</span><span>${escapeUsageHtml(lastLabel)}</span>`;
  const chartJson = escapeUsageHtml(JSON.stringify(payload));
  const areaSvg = geo.areaPath ? `<path d="${geo.areaPath}" class="t3u-area-path"/>` : '';
  const lineSvg = geo.linePath ? `<path d="${geo.linePath}" class="t3u-line-path" vector-effect="non-scaling-stroke"/>` : '';
  return `<div class="t3u-chart-col${isLoadingRange ? ' is-loading' : ''}">
    <div class="t3u-chart-head"><h3 class="t3u-section-title">${heading}</h3><span class="t3u-chart-hint">悬停查看明细</span></div>
    <div class="t3u-chart-body">
      <div class="t3u-chart-yaxis" aria-hidden="true">${yLabels}</div>
      <div class="t3u-chart-plot" data-usage-chart="true" data-chart-points="${chartJson}">
        <svg viewBox="0 0 ${geo.width} ${geo.height}" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="t3uAreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#eceef2" stop-opacity="0.18"/><stop offset="100%" stop-color="#eceef2" stop-opacity="0.01"/></linearGradient></defs>
          ${gridLines}
          ${areaSvg}
          ${lineSvg}
          <line class="t3u-crosshair" x1="0" x2="0" y1="${geo.topPad}" y2="${geo.height}" vector-effect="non-scaling-stroke" hidden/>
        </svg>
        <span class="t3u-chart-dot" aria-hidden="true" hidden></span>
        <div class="t3u-chart-tooltip" role="tooltip" hidden></div>
      </div>
    </div>
    <div class="t3u-chart-xaxis" aria-hidden="true">${xLabels}</div>
  </div>`;
}

function renderCompositionBar(totals) {
  if (totals.totalTokens <= 0) return '';
  const segments = [
    { key: 'uncached', label: '未缓存输入', value: totals.uncachedInputTokens, color: SEGMENT_COLORS.uncached },
    { key: 'cached', label: '缓存读取', value: totals.cachedInputTokens, color: SEGMENT_COLORS.cached },
    { key: 'reasoning', label: '推理思考', value: totals.reasoningTokens, color: SEGMENT_COLORS.reasoning },
    { key: 'output', label: totals.reasoningTokens > 0 ? '其他输出' : '输出', value: totals.nonReasoningOutputTokens, color: SEGMENT_COLORS.output },
  ].filter((seg) => seg.value > 0);
  const sum = segments.reduce((acc, seg) => acc + seg.value, 0);
  if (sum <= 0) return '';
  const barHtml = segments
    .map((seg) => {
      const share = seg.value / sum;
      return `<div class="t3u-seg-piece" style="flex:${(share * 100).toFixed(4)} 1 0;background:${seg.color}" title="${escapeUsageHtml(seg.label)} · ${formatExactTokenCount(seg.value)} · ${formatPercent(share)}"></div>`;
    })
    .join('');
  const legendHtml = segments
    .map((seg) => {
      const share = seg.value / sum;
      return `<li><span class="t3u-legend-swatch" style="background:${seg.color}" aria-hidden="true"></span><span class="t3u-legend-name">${escapeUsageHtml(seg.label)}</span><span class="t3u-legend-val">${formatCompactTokenCount(seg.value)}</span><span class="t3u-legend-pct">${formatPercent(share)}</span></li>`;
    })
    .join('');
  return `<section class="t3u-type-section">
    <div class="t3u-section-head"><h3 class="t3u-section-title">按类型分布</h3><span class="t3u-section-aside">缓存命中 ${formatPercent(totals.cacheHitRate)}</span></div>
    <div class="t3u-seg-track" aria-hidden="true">${barHtml}</div>
    <ul class="t3u-legend-list" aria-label="Token 类型分布">${legendHtml}</ul>
  </section>`;
}

function renderBreakdownSection(history, totals, breakdownTab) {
  const activeTab = breakdownTab === 'time' ? 'time' : 'model';
  const models = Array.isArray(history?.models) ? history.models : [];
  const maxModelTokens = models.reduce((best, m) => Math.max(best, Number(m.totalTokens) || 0), 0);
  let tableHtml = '';
  if (activeTab === 'model') {
    const rows = models.map((model, index) => {
      const label = formatUsageModelLabel(model.model);
      const color = MODEL_COLORS[index % MODEL_COLORS.length];
      const total = Number(model.totalTokens) || 0;
      const input = Number(model.inputTokens) || 0;
      const cached = Number(model.cachedInputTokens) || 0;
      const output = Number(model.outputTokens) || 0;
      const reasoning = Number(model.reasoningTokens) || 0;
      const share = totals.totalTokens > 0 ? total / totals.totalTokens : 0;
      const barWidth = maxModelTokens > 0 ? Math.max(3, (total / maxModelTokens) * 100) : 0;
      const cacheHit = input > 0 ? formatPercent(cached / input) : '—';
      const speedText = Number.isFinite(model.averageTokensPerSecond) && model.averageTokensPerSecond > 0
        ? ` · ≈${model.averageTokensPerSecond.toFixed(1)} tok/s`
        : '';
      const callsText = Number(model.calls) > 0 ? ` · ${formatExactTokenCount(model.calls)} 次` : '';
      return `<tr>
        <td class="t3u-col-rank">${index + 1}</td>
        <td class="t3u-col-model">
          <div class="t3u-model-name-row"><span class="t3u-model-dot" style="background:${color}" aria-hidden="true"></span><strong>${escapeUsageHtml(label)}</strong></div>
          <div class="t3u-model-bar-track" aria-hidden="true"><div class="t3u-model-bar-fill" style="width:${barWidth.toFixed(2)}%;background:${color}"></div></div>
          <small class="t3u-model-meta">输入 ${formatExactTokenCount(input)}（其中缓存 ${formatExactTokenCount(cached)}） · 输出 ${formatExactTokenCount(output)}${reasoning ? `（推理 ${formatExactTokenCount(reasoning)}）` : ''}${callsText}${speedText}</small>
        </td>
        <td class="t3u-col-num t3u-col-hide-sm">${cacheHit}</td>
        <td class="t3u-col-num t3u-col-hide-sm">${formatPercent(share)}</td>
        <td class="t3u-col-num t3u-col-strong" title="${formatExactTokenCount(total)} token">${formatCompactTokenCount(total)}</td>
      </tr>`;
    }).join('');
    tableHtml = `<div class="t3u-table-wrap"><table class="t3u-table">
      <thead><tr><th class="t3u-col-rank">#</th><th class="t3u-col-left">模型</th><th class="t3u-col-num t3u-col-hide-sm">缓存命中</th><th class="t3u-col-num t3u-col-hide-sm">占比</th><th class="t3u-col-num">Token</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="t3u-empty-row">所选时间范围没有可统计的 token 记录。</td></tr>'}</tbody>
    </table></div>`;
  } else {
    const series = history?.series;
    const resolution = series?.resolution || 'day';
    const tzOffsetMinutes = Number.isInteger(series?.tzOffsetMinutes) ? series.tzOffsetMinutes : new Date().getTimezoneOffset();
    const rawPoints = Array.isArray(series?.points) ? [...series.points].reverse() : [];
    const displayPoints = rawPoints.length > 31 ? rawPoints.filter((p) => (Number(p.totalTokens) || 0) > 0) : rawPoints;
    const timeColLabel = resolution === 'hour' ? '时段' : resolution === 'week' ? '周次' : '日期';
    const rows = displayPoints.map((p) => {
      const total = Number(p.totalTokens) || 0;
      const input = Number(p.inputTokens) || 0;
      const cached = Number(p.cachedInputTokens) || 0;
      const uncached = Math.max(0, input - cached);
      const output = Number(p.outputTokens) || 0;
      const calls = Number(p.calls) || 0;
      return `<tr class="${total === 0 ? 'is-zero' : ''}">
        <td class="t3u-col-left t3u-col-date">${escapeUsageHtml(formatSlotFullLabel(p.at, resolution, tzOffsetMinutes))}</td>
        <td class="t3u-col-num t3u-col-hide-sm">${formatCompactTokenCount(cached)}</td>
        <td class="t3u-col-num t3u-col-hide-sm">${formatCompactTokenCount(uncached)}</td>
        <td class="t3u-col-num t3u-col-hide-sm">${formatCompactTokenCount(output)}</td>
        <td class="t3u-col-num">${calls ? formatExactTokenCount(calls) : '0'}</td>
        <td class="t3u-col-num t3u-col-strong" title="${formatExactTokenCount(total)} token">${formatCompactTokenCount(total)}</td>
      </tr>`;
    }).join('');
    tableHtml = `<div class="t3u-table-wrap"><table class="t3u-table">
      <thead><tr><th class="t3u-col-left">${timeColLabel}</th><th class="t3u-col-num t3u-col-hide-sm">缓存读取</th><th class="t3u-col-num t3u-col-hide-sm">未缓存输入</th><th class="t3u-col-num t3u-col-hide-sm">输出</th><th class="t3u-col-num">调用</th><th class="t3u-col-num">总 Token</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="t3u-empty-row">当前范围暂无时间明细数据。</td></tr>'}</tbody>
    </table></div>`;
  }
  return `<section class="t3u-breakdown-section">
    <div class="t3u-section-head">
      <h3 class="t3u-section-title">明细</h3>
      <div class="t3u-segmented" role="tablist" aria-label="明细分组方式">
        <button type="button" class="t3u-seg-btn${activeTab === 'model' ? ' is-active' : ''}" role="tab" aria-selected="${activeTab === 'model'}" data-usage-breakdown="model">按模型</button>
        <button type="button" class="t3u-seg-btn${activeTab === 'time' ? ' is-active' : ''}" role="tab" aria-selected="${activeTab === 'time'}" data-usage-breakdown="time">按时间</button>
      </div>
    </div>
    ${tableHtml}
  </section>`;
}

export function renderT3HistoryUsageHtml(history, options = {}) {
  const {
    deviceName = '当前电脑',
    periodLabel = '',
    timeZone = '',
    breakdownTab = 'model',
    isLoadingRange = false,
  } = options;
  const progress = history?.status === 'indexing'
    ? `<div class="t3u-status-banner" role="status"><span class="t3u-status-dot" aria-hidden="true"></span><span>正在后台统计历史用量${history.files ? ` · ${history.scannedFiles || 0} / ${history.files} 个文件` : '…'}</span></div>`
    : '';
  if (!history?.models) {
    return `<section class="usage-history t3u-root">${progress || `<p class="t3u-empty-state">${history?.error ? escapeUsageHtml(history.error) : '等待读取本机历史用量。'}</p>`}</section>`;
  }
  const totals = computeTotals(history);
  const models = Array.isArray(history.models) ? history.models : [];
  const exactTotalHtml = `<span class="usage-history-total">${formatExactTokenCount(totals.totalTokens)} <small>token</small></span>`;
  const heroTotalHtml = totals.totalTokens >= 1_000_000
    ? `<div class="t3u-hero-big">${formatCompactTokenCount(totals.totalTokens)}</div><div class="t3u-hero-exact">${exactTotalHtml}</div>`
    : `<div class="t3u-hero-big">${exactTotalHtml}</div>`;
  const subParts = [];
  if (totals.calls > 0) subParts.push(`${formatExactTokenCount(totals.calls)} 次调用`);
  if (totals.avgSpeed != null) subParts.push(`均速 ≈${totals.avgSpeed.toFixed(1)} tok/s`);
  const topModelsHtml = models.slice(0, 4).map((m, idx) => {
    const label = formatUsageModelLabel(m.model);
    const color = MODEL_COLORS[idx % MODEL_COLORS.length];
    const total = Number(m.totalTokens) || 0;
    const input = Number(m.inputTokens) || 0;
    const cached = Number(m.cachedInputTokens) || 0;
    const share = totals.totalTokens > 0 ? total / totals.totalTokens : 0;
    const hit = input > 0 ? formatPercent(cached / input) : '—';
    return `<div class="t3u-hero-model">
      <div class="t3u-hero-model-top">
        <span class="t3u-hero-model-name"><span class="t3u-model-dot" style="background:${color}" aria-hidden="true"></span><span>${escapeUsageHtml(label)}</span>${m.calls ? `<em>${formatCompactTokenCount(m.calls)} 次</em>` : ''}</span>
        <strong title="${formatExactTokenCount(total)} token">${formatCompactTokenCount(total)}</strong>
      </div>
      <div class="t3u-hero-model-sub">${formatPercent(share)} 占比 · 缓存命中 ${hit}</div>
    </div>`;
  }).join('');
  const footnoteParts = [
    [deviceName, periodLabel, timeZone].filter(Boolean).join(' · '),
    '统计本机已保存的全部项目和归档历史；按每次调用计数，复制的分支记录去重。缓存输入包含在输入内，推理包含在输出内。',
  ];
  if (history.unreadableFiles) footnoteParts.push(`有 ${history.unreadableFiles} 个文件暂不可读。`);
  return `<section class="usage-history t3u-root${isLoadingRange ? ' is-busy' : ''}">
    ${progress}
    <div class="t3u-hero-grid">
      <div class="t3u-hero-col">
        <div class="t3u-hero-head">
          ${heroTotalHtml}
          <p class="t3u-hero-sub">${subParts.length ? escapeUsageHtml(subParts.join(' · ')) : '本机累计 Token 用量'}</p>
        </div>
        ${topModelsHtml ? `<div class="t3u-hero-models">${topModelsHtml}</div>` : ''}
      </div>
      ${renderChartSection(history.series, isLoadingRange)}
    </div>
    <section class="t3u-totals-section">
      <h3 class="t3u-section-title">总计</h3>
      <dl class="t3u-totals-grid">
        <div class="t3u-kpi"><dt>处理总 Token</dt><dd title="${formatExactTokenCount(totals.totalTokens)}">${formatCompactTokenCount(totals.totalTokens)}</dd></div>
        <div class="t3u-kpi"><dt>缓存读取</dt><dd title="${formatExactTokenCount(totals.cachedInputTokens)}">${formatCompactTokenCount(totals.cachedInputTokens)}</dd></div>
        <div class="t3u-kpi"><dt>未缓存输入</dt><dd title="${formatExactTokenCount(totals.uncachedInputTokens)}">${formatCompactTokenCount(totals.uncachedInputTokens)}</dd></div>
        <div class="t3u-kpi"><dt>输出 Token</dt><dd title="${formatExactTokenCount(totals.outputTokens)}">${formatCompactTokenCount(totals.outputTokens)}${totals.reasoningTokens > 0 ? `<small>含推理 ${formatCompactTokenCount(totals.reasoningTokens)}</small>` : ''}</dd></div>
        <div class="t3u-kpi"><dt>缓存命中率</dt><dd>${formatPercent(totals.cacheHitRate)}</dd></div>
      </dl>
    </section>
    ${renderCompositionBar(totals)}
    ${renderBreakdownSection(history, totals, breakdownTab)}
    <p class="t3u-footnote">${escapeUsageHtml(footnoteParts.join(' '))}</p>
    ${history.error ? `<p class="media-error">${escapeUsageHtml(history.error)}</p>` : ''}
  </section>`;
}

export function bindHistoryUsageInteractions(container, { onBreakdownTabChange } = {}) {
  if (!container || container.dataset?.t3uBound === 'true') return;
  if (container.dataset) container.dataset.t3uBound = 'true';
  let activePlot = null;
  let cachedPoints = null;

  const hideTooltip = (plot) => {
    if (!plot) return;
    const line = plot.querySelector('.t3u-crosshair');
    const dot = plot.querySelector('.t3u-chart-dot');
    const tooltip = plot.querySelector('.t3u-chart-tooltip');
    if (line) line.setAttribute('hidden', '');
    if (dot) dot.hidden = true;
    if (tooltip) tooltip.hidden = true;
  };

  container.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('[data-usage-breakdown]');
    if (!btn) return;
    const tab = btn.dataset.usageBreakdown;
    if (tab === 'model' || tab === 'time') {
      onBreakdownTabChange?.(tab);
    }
  });

  container.addEventListener('pointermove', (event) => {
    const plot = event.target?.closest?.('[data-usage-chart="true"]');
    if (!plot) {
      if (activePlot) {
        hideTooltip(activePlot);
        activePlot = null;
        cachedPoints = null;
      }
      return;
    }
    if (plot !== activePlot) {
      if (activePlot) hideTooltip(activePlot);
      activePlot = plot;
      try {
        cachedPoints = JSON.parse(plot.dataset.chartPoints || '[]');
      } catch {
        cachedPoints = [];
      }
    }
    if (!Array.isArray(cachedPoints) || cachedPoints.length === 0) return;
    const rect = plot.getBoundingClientRect();
    if (!rect.width) return;
    const relX = Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const relY = Math.min(rect.height, Math.max(0, event.clientY - rect.top));
    const ratio = relX / rect.width;
    const index = cachedPoints.length === 1
      ? 0
      : Math.min(cachedPoints.length - 1, Math.round(ratio * (cachedPoints.length - 1)));
    const point = cachedPoints[index];
    if (!point) return;

    const line = plot.querySelector('.t3u-crosshair');
    const dot = plot.querySelector('.t3u-chart-dot');
    const tooltip = plot.querySelector('.t3u-chart-tooltip');
    if (line) {
      const svgX = Number(point.x ?? 0).toFixed(2);
      line.setAttribute('x1', svgX);
      line.setAttribute('x2', svgX);
      line.removeAttribute('hidden');
    }
    if (dot) {
      dot.style.left = `${point.xPct}%`;
      dot.style.top = `${point.yPct}%`;
      dot.hidden = false;
    }
    if (tooltip) {
      tooltip.innerHTML = `<div class="t3u-tt-title">${escapeUsageHtml(point.label)}</div>
        <div class="t3u-tt-row"><span>总计</span><strong>${formatExactTokenCount(point.total)}</strong></div>
        <div class="t3u-tt-row"><span>缓存读取</span><span>${formatCompactTokenCount(point.cached)}</span></div>
        <div class="t3u-tt-row"><span>未缓存输入</span><span>${formatCompactTokenCount(point.uncached)}</span></div>
        <div class="t3u-tt-row"><span>输出${point.reasoning ? '（含推理）' : ''}</span><span>${formatCompactTokenCount(point.output)}</span></div>
        <div class="t3u-tt-row t3u-tt-foot"><span>调用次数</span><span>${formatExactTokenCount(point.calls)}</span></div>`;
      tooltip.hidden = false;
      const tipW = tooltip.offsetWidth || 180;
      const tipH = tooltip.offsetHeight || 120;
      const hostW = plot.clientWidth || rect.width;
      const hostH = plot.clientHeight || rect.height;
      const snappedX = (Number(point.xPct ?? 0) / 100) * hostW;
      const preferLeft = snappedX + 16 + tipW <= hostW ? snappedX + 16 : snappedX - 16 - tipW;
      const preferTop = relY + 12 + tipH <= hostH ? relY + 12 : relY - 12 - tipH;
      const clampedLeft = Math.min(Math.max(4, preferLeft), Math.max(4, hostW - tipW - 4));
      const clampedTop = Math.min(Math.max(4, preferTop), Math.max(4, hostH - tipH - 4));
      tooltip.style.left = `${clampedLeft}px`;
      tooltip.style.top = `${clampedTop}px`;
    }
  });

  container.addEventListener('pointerleave', () => {
    if (activePlot) {
      hideTooltip(activePlot);
      activePlot = null;
      cachedPoints = null;
    }
  });
}
