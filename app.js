/* Market Pulse PWA — renders data.json into the bento dashboard.
   State changes re-render the cards; the industry search filters in place so
   the keyboard doesn't close on every keystroke. */

'use strict';

const GREEN = '#3fb950';
const RED = '#f85149';
const BLUE = '#58a6ff';
const AMBER = '#d29922';
const SURFACE = '#161b22';

const QUADS = [
  { key: 'Leading', label: 'Leading', cls: 'q-leading' },
  { key: 'Improving', label: 'Improving', cls: 'q-improving' },
  { key: 'Weakening', label: 'Weakening', cls: 'q-weakening' },
  { key: 'Lagging', label: 'Lagging', cls: 'q-lagging' },
];

const METRICS = [
  ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'],
  ['d90', '90-Day'], ['ytd', 'YTD'],
];

const TABS = ['pulse', 'news', 'dashboard', 'report', 'positions'];
const TAB_TITLES = {
  pulse: 'Market Pulse', news: 'News & ER', dashboard: 'Dashboard',
  report: 'Report', positions: 'Open Positions',
};
const TRADE_TABS = new Set(['dashboard', 'report', 'positions']);

const state = {
  tab: TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'pulse',
  rrg: 0,
  strength: 'daily',
  etf: 'daily',
  themeAll: false,
  indAll: { hk: false, us: false },
  indQ: { hk: '', us: '' },
  sectorBreadth: ['XLK'],
  sectorBench: [],
  stocksBreadth: ['S&P 500'],
  stockBench: [],
  newsWeek: 'this',
  newsKey: true,
  newsHide5: true,
  dashMonth: null,
  reportAcct: 'Futu',
  reportPeriod: 'ytd',
};

let DATA = null;
let UNLOCK_ERR = '';

/* ── helpers ─────────────────────────────────────────────── */

const $ = (sel, root = document) => root.querySelector(sel);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const cls = (v) => (v == null ? 'flat' : v > 0 ? 'pos' : v < 0 ? 'neg' : 'flat');
const signed = (v, nd = 2) => (v == null ? '—' : (v > 0 ? '+' : '') +
  Number(v).toLocaleString('en-US', {
    minimumFractionDigits: nd, maximumFractionDigits: nd,
  }));
const pct = (v, nd = 2) => (v == null ? '—' : signed(v, nd) + '%');
const num = (v, nd = 0) => (v == null ? '—'
  : Number(v).toLocaleString('en-US', { minimumFractionDigits: nd, maximumFractionDigits: nd }));

const CARD_ICON = `<span class="card-icon" aria-hidden="true">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round">
    <path d="M3 16.5 8 11l3.5 3.5L21 5"/>
    <path d="M15.5 5H21v5.5"/>
  </svg></span>`;

const head = (k, meta = '') =>
  `<div class="card-head">${CARD_ICON}<span class="k">${esc(k)}</span>${meta ? `<span class="asof">${esc(meta)}</span>` : ''}</div>`;
const card = (extra, body) => `<section class="card ${extra}">${body}</section>`;

function spark(points, color, opts = {}) {
  const w = 90, h = opts.h || 24, pad = 2;
  const vals = (points || []).map((d) => d.v).filter((v) => v != null);
  if (vals.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const x = (i) => pad + i * (w - 2 * pad) / (vals.length - 1);
  const y = (v) => h - pad - (v - lo) * (h - 2 * pad) / (hi - lo);
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(vals.length - 1).toFixed(1)} ${h - pad} L${x(0).toFixed(1)} ${h - pad} Z`;
  const lx = x(vals.length - 1), ly = y(vals[vals.length - 1]);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img"
    aria-label="${esc(opts.label || 'trend')}">
    <path d="${area}" fill="${color}" opacity=".10"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.4" fill="${opts.dot || AMBER}"
      stroke="${SURFACE}" stroke-width="1.5"/>
  </svg>`;
}

function barRow(label, sub, value, max, title = '') {
  const w = Math.min(100, Math.abs(value) / max * 100);
  const color = value >= 0 ? GREEN : RED;
  return `<div class="bar-row" title="${esc(title)}">
    <i class="bar-fill" style="width:${w.toFixed(1)}%;background:${color}"></i>
    <span class="bar-label">${esc(label)}${sub ? `<em>${esc(sub)}</em>` : ''}</span>
    <span class="bar-val ${cls(value)}">${pct(value)}</span>
  </div>`;
}

function moneyBarRow(label, sub, value, max, title = '') {
  const w = Math.min(100, Math.abs(value) / max * 100);
  const color = value >= 0 ? GREEN : RED;
  return `<div class="bar-row" title="${esc(title)}">
    <i class="bar-fill" style="width:${w.toFixed(1)}%;background:${color}"></i>
    <span class="bar-label">${esc(label)}${sub ? `<em>${esc(sub)}</em>` : ''}</span>
    <span class="bar-val ${cls(value)}">${usd(value, 0, true)}</span>
  </div>`;
}

function seg(act, items, active, extra = '') {
  return `<div class="seg ${extra}">${items.map(([v, label]) =>
    `<button class="seg-btn${v === active ? ' on' : ''}" data-act="${act}" data-v="${v}">${esc(label)}</button>`)
    .join('')}</div>`;
}

/* ── trade-tab helpers ───────────────────────────────────── */

const usd = (v, nd = 0, signed = false) => {
  if (v == null || Number.isNaN(v)) return '—';
  const sign = signed ? (v >= 0 ? '+' : '-') : (v < 0 ? '-' : '');
  return `${sign}$${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: nd, maximumFractionDigits: nd })}`;
};
const curMoney = (v, ccy, signed = false) => {
  if (v == null || Number.isNaN(v)) return '—';
  const sign = signed ? (v >= 0 ? '+' : '-') : (v < 0 ? '-' : '');
  return `${sign}${ccy}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};
const pct1 = (v, signed = true) => (v == null || Number.isNaN(v) ? '—'
  : `${signed && v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`);
const num1 = (v) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(1));
const num2 = (v) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(2));
const compact = (v) => {
  if (v == null || Number.isNaN(v)) return '';
  const a = Math.abs(v), s = v < 0 ? '-' : '+';
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(1)}m`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `${s}${Math.round(a)}`;
};

function tableHtml(cols, rows, extraCls = '') {
  const head = `<tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr>`;
  const body = rows.length ? rows.map((r) => `<tr>${cols.map((c) => {
    const v = r[c.k];
    let cl = '';
    if (c.cls) cl = c.cls(v, r);
    else if (c.sign) cl = v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';
    return `<td class="${cl}">${c.fmt ? c.fmt(v, r) : esc(v ?? '—')}</td>`;
  }).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="empty">No data.</td></tr>`;
  return `<div class="tv-scroll"><table class="${extraCls}">${head}${body}</table></div>`;
}

/* Shared multi-series line chart (labels[] aligned with each series' values). */
function lineChart(labels, series, opts = {}) {
  const H = opts.height || 158, W = 340, L = 42, R = 10, T = 10, B = 18;
  const pct = !!opts.pct;
  const norm = series.map((s) => {
    if (!pct) return { ...s, vals: s.values };
    const base = s.values.find((v) => v != null);
    return { ...s, vals: base ? s.values.map((v) => (v == null ? null : (v / base - 1) * 100)) : s.values };
  });
  const all = norm.flatMap((s) => s.vals.filter((v) => v != null));
  if (!all.length || labels.length < 2) return '<div class="empty">No data.</div>';
  let lo = Math.min(...all), hi = Math.max(...all);
  if (opts.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const n = labels.length;
  const x = (i) => L + i * (W - L - R) / Math.max(1, n - 1);
  const y = (v) => T + (hi - v) * (H - T - B) / (hi - lo);
  const yFmt = opts.yFmt || ((v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}${pct ? '%' : ''}`);
  const grid = [0, 0.5, 1].map((f) => {
    const v = lo + f * (hi - lo);
    return `<line class="grid" x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}"/>
      <text x="${L - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${esc(yFmt(v))}</text>`;
  }).join('');
  const zero = (lo < 0 && hi > 0)
    ? `<line class="zero" x1="${L}" y1="${y(0).toFixed(1)}" x2="${W - R}" y2="${y(0).toFixed(1)}"/>` : '';
  const paths = norm.map((s) => {
    let d = '', pen = false;
    s.vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    });
    const li = [...s.vals.keys()].reverse().find((i) => s.vals[i] != null);
    const dot = li == null ? '' : `<circle cx="${x(li).toFixed(1)}" cy="${y(s.vals[li]).toFixed(1)}"
      r="2.8" fill="${s.color}" stroke="${SURFACE}" stroke-width="1.5"/>`;
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>${dot}`;
  }).join('');
  const xa = `<text x="${L}" y="${H - 5}" text-anchor="start">${esc(opts.xa || labels[0])}</text>
    <text x="${W - R}" y="${H - 5}" text-anchor="end">${esc(opts.xb || labels[last_(labels)])}</text>`;
  const legend = `<div class="chart-legend">${series.map((s) => {
    const lv = [...s.values].reverse().find((v) => v != null);
    const shown = pct && lv != null
      ? (() => { const base = s.values.find((v) => v != null);
        return base ? `${pct1((lv / base - 1) * 100)}` : '—'; })()
      : (opts.legendFmt ? opts.legendFmt(lv) : '—');
    return `<span><i style="background:${s.color}"></i>${esc(s.name)} <b>${esc(shown)}</b></span>`;
  }).join('')}</div>`;
  return `${legend}<div class="chart-wrap"><svg class="lchart" viewBox="0 0 ${W} ${H}" role="img"
    aria-label="${esc(opts.aria || 'line chart')}">
    ${grid}${zero}${paths}${xa}</svg></div>`;
}
const last_ = (a) => a.length - 1;

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}
function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
}
const currentMonth = () => monthKey(new Date());

/* ── regime / trail ──────────────────────────────────────── */

function regimeParts(q) {
  const m = String(q || '').match(/^(Quadrant \d+|Transition Zone)\s*[:\-]?\s*(.*)$/);
  const title = m ? m[1] : 'Regime';
  const rest = m ? m[2] : String(q || '');
  const pm = rest.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  return {
    title,
    cn: (pm ? pm[1] : rest).trim(),
    en: pm ? pm[2].trim() : '',
  };
}

function trailChart(trail) {
  const pts = (trail || []).filter((p) => p.g != null && p.i != null);
  if (!pts.length) return '';
  const m = Math.max(...pts.flatMap((p) => [Math.abs(p.g), Math.abs(p.i)]), 0.001) * 1.35;
  const W = 340, H = 176, PAD = 26;
  const sx = (v) => PAD + (v + m) / (2 * m) * (W - 2 * PAD);
  const sy = (v) => H - PAD - (v + m) / (2 * m) * (H - 2 * PAD);
  const zx = sx(0), zy = sy(0);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.g).toFixed(1)} ${sy(p.i).toFixed(1)}`).join(' ');
  const dots = pts.map((p, i) => {
    const last = i === pts.length - 1;
    return `<circle cx="${sx(p.g).toFixed(1)}" cy="${sy(p.i).toFixed(1)}" r="${last ? 4.5 : 2.4}"
      fill="${last ? AMBER : BLUE}"${last ? ` stroke="${SURFACE}" stroke-width="2"` : ''}>
      <title>${esc(p.t)} · growth ${signed(p.g, 4)} · inflation ${signed(p.i, 4)}</title></circle>`;
  }).join('');

  const table = pts.map((p) =>
    `<tr><td>${esc(p.t)}</td><td class="${cls(p.g)}">${signed(p.g, 4)}</td>
     <td class="${cls(p.i)}">${signed(p.i, 4)}</td></tr>`).join('');

  return `<div class="chart-wrap"><svg class="trail" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Growth and inflation momentum trail, last ${pts.length} months">
    <rect x="${PAD}" y="${PAD}" width="${zx - PAD}" height="${zy - PAD}" fill="${AMBER}" opacity=".035"/>
    <rect x="${zx}" y="${PAD}" width="${W - PAD - zx}" height="${zy - PAD}" fill="${GREEN}" opacity=".035"/>
    <rect x="${PAD}" y="${zy}" width="${zx - PAD}" height="${H - PAD - zy}" fill="${RED}" opacity=".035"/>
    <rect x="${zx}" y="${zy}" width="${W - PAD - zx}" height="${H - PAD - zy}" fill="${BLUE}" opacity=".035"/>
    <line class="zero" x1="${zx}" y1="${PAD}" x2="${zx}" y2="${H - PAD}"/>
    <line class="zero" x1="${PAD}" y1="${zy}" x2="${W - PAD}" y2="${zy}"/>
    <text x="${PAD + 5}" y="${PAD + 11}">Stagflation</text>
    <text x="${W - PAD - 5}" y="${PAD + 11}" text-anchor="end">Overheating</text>
    <text x="${PAD + 5}" y="${H - PAD - 5}">Recession</text>
    <text x="${W - PAD - 5}" y="${H - PAD - 5}" text-anchor="end">Goldilocks</text>
    <path class="trail-line" d="${line}"/>
    ${dots}
    <text x="${W / 2}" y="${H - 6}" text-anchor="middle">growth momentum →</text>
    <text x="${W / 2}" y="${PAD - 8}" text-anchor="middle">↑ inflation momentum</text>
  </svg></div>
  <details class="tv"><summary>Trail values</summary><div class="tv-scroll"><table>
    <tr><th>Month</th><th>Growth</th><th>Inflation</th></tr>${table}</table></div></details>`;
}

/* ── cards ───────────────────────────────────────────────── */

function rrgCard(r) {
  const tabs = r.sources.map((s, i) =>
    `<button class="seg-btn${state.rrg === i ? ' on' : ''}" data-act="rrg" data-i="${i}">${esc(s.name)}</button>`)
    .join('');
  const src = r.sources[state.rrg] || r.sources[0];
  const grid = QUADS.map((q) => {
    const names = src.quadrants[q.key] || [];
    return `<div class="quad ${q.cls}"><div class="qhead">${q.label}</div>
      <div class="pills">${names.length
        ? names.map((n) => `<span class="pill">${esc(n)}</span>`).join('')
        : '<span class="empty">—</span>'}</div></div>`;
  }).join('');
  return card('span2', head('RRG Quadrant Summary') +
    `<div class="seg">${tabs}</div><div class="rrg-grid">${grid}</div>`);
}

function breadthCard(mk, b) {
  const rows = (b[mk] || []).map((r) => `<div class="b-row">
    <span class="b-label">${esc(r.label)}</span>
    <span class="b-spark">${spark(r.points, r.latest >= 0 ? GREEN : RED, { h: 22, label: `${r.label} cumulative` })}</span>
    <span class="b-val ${cls(r.latest)}">${signed(r.latest, 0)}</span>
  </div>`).join('');
  const stamp = String(b.timestamp || '').replace(/\/\d{4}/, '');  // drop the year
  const sub = ['Cumulative up − down'];
  if (stamp) sub.push(stamp);
  sub.push('last 6 months');
  return card('', head(`Breadth · ${mk.toUpperCase()}`) +
    `<div class="b-sub">${esc(sub.join(' · '))}</div>${rows}`);
}

function maCard(b) {
  const short = (s) => s.replace('Nasdaq 100', 'NDX')
    .replace('S&P 500', 'SPX').replace('Watchlist', 'Watch');
  const tiles = b.ma.map((m) => `<div class="ma-tile">
    <span>${esc(short(m.label))}</span>
    <b class="${m.latest >= 50 ? 'pos' : 'neg'}">${m.latest == null ? '—' : m.latest.toFixed(1) + '%'}</b>
    ${spark(m.points, m.latest >= 50 ? GREEN : RED, { h: 20, label: `${m.label} history` })}
  </div>`).join('');
  return card('span2', head('EMA21 / EMA50 mini charts', '% above EMA') +
    `<div class="b-sub">% of constituents above EMA21 / EMA50 · last 6 months</div>` +
    `<div class="ma-grid">${tiles}</div>`);
}

const STOCK_BENCH_FALLBACK = { SPY: '#FFFFFF', QQQ: '#A78BFA', DJI: '#F472B6' };

function stocksBreadthCard(sb) {
  const dates = sb.dates || [];
  const universes = sb.universes || [];
  if (!dates.length || !universes.length) return '';
  const n = dates.length;
  const curSel = (state.stocksBreadth || []).filter((v) => universes.some((u) => u.label === v));
  const selected = universes.filter((u) => curSel.includes(u.label));
  const benchOrder = sb.benchmark_order || Object.keys(sb.benchmarks || {});
  const benchData = sb.benchmarks || {};
  const benchColors = sb.benchmark_colors || STOCK_BENCH_FALLBACK;
  const benchSel = (state.stockBench || []).filter((k) =>
    benchOrder.includes(k) && (benchData[k] || []).some((v) => v != null));

  const pct1 = (v) => (v == null ? '—' : `${v.toFixed(1)}%`);
  const sgn1 = (v) => (v == null ? '—' : `${signed(v, 1)}%`);
  const benchColor = (k) => benchColors[k] || STOCK_BENCH_FALLBACK[k] || '#FFFFFF';

  const hasBench = benchSel.length > 0;
  const W = 340, H = 172, L = 28, R = hasBench ? 36 : 8, T = 10, B = 22;
  const x = (i) => L + i * (W - L - R) / Math.max(1, n - 1);
  const y = (v) => T + (100 - v) * (H - T - B) / 100;

  const path = (arr, yf) => {
    let d = '', pen = false;
    arr.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${yf(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };
  const endDot = (arr, yf, color) => {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (arr[i] == null) continue;
      return `<circle cx="${x(i).toFixed(1)}" cy="${yf(arr[i]).toFixed(1)}" r="2.8"
        fill="${color}" stroke="${SURFACE}" stroke-width="1.5"/>`;
    }
    return '';
  };

  const grid = [0, 50, 100].map((v) => `
    <line class="grid" x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}"/>
    <text x="${L - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v}</text>`).join('');

  let benchAxis = '';
  let y2 = null;
  if (hasBench) {
    const vals2 = benchSel.flatMap((k) => (benchData[k] || []).filter((v) => v != null));
    let lo = Math.min(...vals2), hi = Math.max(...vals2);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    y2 = (v) => T + (hi - v) * (H - T - B) / (hi - lo);
    const mid = (lo + hi) / 2;
    benchAxis = [hi, mid, lo].map((v) =>
      `<text x="${W - R + 4}" y="${(y2(v) + 3).toFixed(1)}" text-anchor="start">${sgn1(v)}</text>`).join('');
  }

  const tickIx = [...new Set([0, Math.round((n - 1) / 3),
    Math.round(2 * (n - 1) / 3), n - 1])];
  const tick = (iso) => {
    const d = parseISO(iso);
    return `${d.toLocaleDateString('en-GB', { month: 'short' })} '${String(d.getFullYear()).slice(2)}`;
  };
  const xlabels = tickIx.map((i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}"
    text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${tick(dates[i])}</text>`).join('');

  const lines = selected.map((u) => `
    <path d="${path(u.a21, y)}" fill="none" stroke="${u.color21}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path(u.a50, y)}" fill="none" stroke="${u.color50}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    ${endDot(u.a21, y, u.color21)}${endDot(u.a50, y, u.color50)}`).join('');
  const benchLines = benchSel.map((k) => {
    const arr = benchData[k] || [];
    return `<path d="${path(arr, y2)}" fill="none" stroke="${benchColor(k)}" stroke-width="1.4"
      stroke-linecap="round" stroke-linejoin="round"/>${endDot(arr, y2, benchColor(k))}`;
  }).join('');

  const chart = `<div class="chart-wrap"><svg class="sb-chart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Stocks breadth percent above EMA21 and EMA50">
    ${grid}${benchAxis}${xlabels}${lines}${benchLines}
  </svg></div>`;

  const stats = selected.map((u) => `
    <div class="sb-title" style="margin-top:4px;">
      <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${u.color21};margin-right:3px;"></span>
      <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${u.color50};margin-right:4px;"></span>
      <b>${esc(u.label)}</b>${u.count != null ? ` · ${u.count} constituents` : ''}
    </div>
    <div class="sb-stats">
      <div><i style="background:${u.color21}"></i><span>EMA21</span><b>${pct1(u.latest.a21)}</b></div>
      <div><i style="background:${u.color50}"></i><span>EMA50</span><b>${pct1(u.latest.a50)}</b></div>
    </div>`).join('');

  const legendItems = [];
  selected.forEach((u) => {
    legendItems.push(`<span><i style="background:${u.color21}"></i>${esc(u.label)} EMA21</span>`);
    legendItems.push(`<span><i style="background:${u.color50}"></i>${esc(u.label)} EMA50</span>`);
  });
  benchSel.forEach((k) => {
    const arr = benchData[k] || [];
    const last = [...arr].reverse().find((v) => v != null);
    legendItems.push(`<span><i style="background:${benchColor(k)}"></i>${esc(k)} <b>${sgn1(last)}</b></span>`);
  });
  const legend = legendItems.length
    ? `<div class="chart-legend">${legendItems.join('')}</div>` : '';

  const pctCell = (v) => `<td class="${v == null ? '' : v >= 50 ? 'pos' : 'neg'}">${pct1(v)}</td>`;
  const allRows = [...universes]
    .sort((a, b) => (b.latest.a21 ?? -1) - (a.latest.a21 ?? -1))
    .map((u) => `<tr class="${curSel.includes(u.label) ? 'sel' : ''}">
      <td>${esc(u.label)}</td>${pctCell(u.latest.a21)}${pctCell(u.latest.a50)}
      <td>${u.count == null ? '—' : u.count}</td></tr>`).join('');
  const allTable = `<div class="sbt"><div class="sbt-head">All stock universes</div>
    <table><tr><th>Index</th><th>EMA21</th><th>EMA50</th><th>Constituents</th></tr>
    ${allRows}</table></div>`;

  const uniSeg = universes.map((u) =>
    `<button class="seg-btn${curSel.includes(u.label) ? ' on' : ''}"
      data-act="stocks-breadth" data-v="${esc(u.label)}">${esc(u.label)}</button>`).join('');
  const benchSeg = benchOrder.map((k) =>
    `<button class="seg-btn${benchSel.includes(k) ? ' on' : ''}"
      data-act="stocks-bench" data-v="${esc(k)}">${esc(k)}</button>`).join('');

  return card('span2', head('Stocks breadth', sb.as_of || '') + `
    <div class="b-sub">% of constituents above EMA21 / EMA50 · last 6 months</div>
    <div class="sbt-head" style="margin:0 0 3px;">Stock universes</div>
    <div class="seg sb-seg wrap">${uniSeg}</div>
    <div class="sbt-head" style="margin:0 0 3px;">Benchmarks</div>
    <div class="seg sb-seg wrap">${benchSeg}</div>
    ${selected.length
    ? `${stats}${legend}${chart}`
    : '<div class="empty">Select at least one stock universe.</div>'}
    ${allTable}`);
}

function sectorBreadthCard(sb) {
  const dates = sb.dates || [];
  const etfs = sb.etfs || [];
  if (!dates.length || !etfs.length) return '';
  const tickers = etfs.map((e) => e.ticker);
  const curSel = (state.sectorBreadth || []).filter((v) => tickers.includes(v));
  const selected = etfs.filter((e) => curSel.includes(e.ticker));
  const benchOrder = sb.benchmark_order || Object.keys(sb.benchmarks || {});
  const benchData = sb.benchmarks || {};
  const benchColors = sb.benchmark_colors || STOCK_BENCH_FALLBACK;
  const benchSel = (state.sectorBench || []).filter((k) =>
    benchOrder.includes(k) && (benchData[k] || []).some((v) => v != null));

  const pct1 = (v) => (v == null ? '—' : `${v.toFixed(1)}%`);
  const sgn1 = (v) => (v == null ? '—' : `${signed(v, 1)}%`);
  const benchColor = (k) => benchColors[k] || STOCK_BENCH_FALLBACK[k] || '#FFFFFF';
  const PALETTE = [
    ['#4C8BF5', '#F0B90B'], ['#00E676', '#FF5252'], ['#29B6F6', '#FF9F43'],
    ['#AB47BC', '#FFD54F'], ['#26A69A', '#EC407A'], ['#5C6BC0', '#9CCC65'],
    ['#00BCD4', '#FF7043'], ['#7E57C2', '#FFCA28'], ['#42A5F5', '#F06292'],
    ['#66BB6A', '#BA68C8'], ['#8D6E63', '#4DD0E1'], ['#9575CD', '#AED581'],
  ];
  const colorPair = (e) => {
    const i = Math.max(0, etfs.indexOf(e));
    return [e.color21 || PALETTE[i % PALETTE.length][0],
      e.color50 || PALETTE[i % PALETTE.length][1]];
  };

  const n = dates.length;
  const hasBench = benchSel.length > 0;
  const W = 340, H = 172, L = 28, R = hasBench ? 36 : 8, T = 10, B = 22;
  const x = (i) => L + i * (W - L - R) / Math.max(1, n - 1);
  const y = (v) => T + (100 - v) * (H - T - B) / 100;

  const path = (arr, yf) => {
    let d = '', pen = false;
    arr.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${yf(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };
  const endDot = (arr, yf, color) => {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (arr[i] == null) continue;
      return `<circle cx="${x(i).toFixed(1)}" cy="${yf(arr[i]).toFixed(1)}" r="2.8"
        fill="${color}" stroke="${SURFACE}" stroke-width="1.5"/>`;
    }
    return '';
  };

  const grid = [0, 50, 100].map((v) => `
    <line class="grid" x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}"/>
    <text x="${L - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v}</text>`).join('');

  let benchAxis = '';
  let y2 = null;
  if (hasBench) {
    const vals2 = benchSel.flatMap((k) => (benchData[k] || []).filter((v) => v != null));
    let lo = Math.min(...vals2), hi = Math.max(...vals2);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    y2 = (v) => T + (hi - v) * (H - T - B) / (hi - lo);
    const mid = (lo + hi) / 2;
    benchAxis = [hi, mid, lo].map((v) =>
      `<text x="${W - R + 4}" y="${(y2(v) + 3).toFixed(1)}" text-anchor="start">${sgn1(v)}</text>`).join('');
  }

  const tickIx = [...new Set([0, Math.round((n - 1) / 3),
    Math.round(2 * (n - 1) / 3), n - 1])];
  const tick = (iso) => {
    const d = parseISO(iso);
    return `${d.toLocaleDateString('en-GB', { month: 'short' })} '${String(d.getFullYear()).slice(2)}`;
  };
  const xlabels = tickIx.map((i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}"
    text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${tick(dates[i])}</text>`).join('');

  const lines = selected.map((e) => {
    const [c21, c50] = colorPair(e);
    return `<path d="${path(e.a21 || [], y)}" fill="none" stroke="${c21}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path(e.a50 || [], y)}" fill="none" stroke="${c50}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    ${endDot(e.a21 || [], y, c21)}${endDot(e.a50 || [], y, c50)}`;
  }).join('');
  const benchLines = benchSel.map((k) => {
    const arr = benchData[k] || [];
    return `<path d="${path(arr, y2)}" fill="none" stroke="${benchColor(k)}" stroke-width="1.4"
      stroke-linecap="round" stroke-linejoin="round"/>${endDot(arr, y2, benchColor(k))}`;
  }).join('');

  const chart = `<div class="chart-wrap"><svg class="sb-chart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Sector ETF breadth percent above EMA21 and EMA50">
    ${grid}${benchAxis}${xlabels}${lines}${benchLines}
  </svg></div>`;

  const stats = selected.map((e) => {
    const [c21, c50] = colorPair(e);
    const name = (e.name || '').split(' | ').pop() || '';
    return `<div class="sb-title" style="margin-top:4px;">
      <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${c21};margin-right:3px;"></span>
      <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${c50};margin-right:4px;"></span>
      <b>${esc(e.ticker)}</b> · ${esc(name)}
    </div>
    <div class="sb-stats">
      <div><i style="background:${c21}"></i><span>EMA21</span><b>${pct1(e.latest.a21)}</b></div>
      <div><i style="background:${c50}"></i><span>EMA50</span><b>${pct1(e.latest.a50)}</b></div>
      <div><span>Holdings</span><b>${e.covered}/${e.count}</b></div>
    </div>`;
  }).join('');

  const legendItems = [];
  selected.forEach((e) => {
    const [c21, c50] = colorPair(e);
    legendItems.push(`<span><i style="background:${c21}"></i>${esc(e.ticker)} EMA21</span>`);
    legendItems.push(`<span><i style="background:${c50}"></i>${esc(e.ticker)} EMA50</span>`);
  });
  benchSel.forEach((k) => {
    const arr = benchData[k] || [];
    const last = [...arr].reverse().find((v) => v != null);
    legendItems.push(`<span><i style="background:${benchColor(k)}"></i>${esc(k)} <b>${sgn1(last)}</b></span>`);
  });
  const legend = legendItems.length
    ? `<div class="chart-legend">${legendItems.join('')}</div>` : '';

  const pctCell = (v) => `<td class="${v == null ? '' : v >= 50 ? 'pos' : 'neg'}">${pct1(v)}</td>`;
  const allRows = [...etfs]
    .sort((a, b) => (b.latest.a21 ?? -1) - (a.latest.a21 ?? -1))
    .map((e) => `<tr class="${curSel.includes(e.ticker) ? 'sel' : ''}">
      <td>${esc(e.ticker)}</td>${pctCell(e.latest.a21)}${pctCell(e.latest.a50)}
      <td>${e.covered}/${e.count}</td></tr>`).join('');
  const allTable = `<div class="sbt"><div class="sbt-head">All sectors</div>
    <table><tr><th>ETF</th><th>EMA21</th><th>EMA50</th><th>Holdings</th></tr>
    ${allRows}</table></div>`;

  const uniSeg = etfs.map((e) =>
    `<button class="seg-btn${curSel.includes(e.ticker) ? ' on' : ''}"
      data-act="sector-breadth" data-v="${esc(e.ticker)}">${esc(e.ticker)}</button>`).join('');
  const benchSeg = benchOrder.map((k) =>
    `<button class="seg-btn${benchSel.includes(k) ? ' on' : ''}"
      data-act="sector-bench" data-v="${esc(k)}">${esc(k)}</button>`).join('');

  const sources = [...new Set(selected.map((e) => e.source))].join(', ') || '—';
  let note = `Equal-weight % of holdings above each EMA · ${sources}`;
  if (sb.holdings_as_of) note += ` · holdings as of ${sb.holdings_as_of}`;
  if (sb.as_of) note += ` · prices ${sb.as_of}`;
  const warn = selected.some((e) => e.source !== 'SSGA');

  return card('span2', head('Sector ETF breadth', sb.as_of || '') + `
    <div class="b-sub">Equal-weight % of holdings above EMA21 / EMA50 · last ${n} sessions</div>
    <div class="sbt-head" style="margin:0 0 3px;">Sector ETFs</div>
    <div class="seg sb-seg wrap">${uniSeg}</div>
    <div class="sbt-head" style="margin:0 0 3px;">Benchmarks</div>
    <div class="seg sb-seg wrap">${benchSeg}</div>
    ${selected.length
    ? `${stats}${legend}${chart}`
    : '<div class="empty">Select at least one sector ETF.</div>'}
    <div class="sb-meta${warn ? ' warn' : ''}">${esc(note)}</div>
    ${allTable}`);
}

function econCard(e) {
  const { title, cn, en } = regimeParts(e.quadrant);
  const summary = (e.summary || []).map(([k, v]) =>
    `<div class="sum-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  const stale = e.stale_ts
    ? `<div class="b-sub" style="color:var(--amber)">FRED offline · snapshot ${esc(e.stale_ts)}</div>`
    : '';
  return card('span2', head('Economic Quadrants', (e.as_of || '').slice(0, 7)) + `
    <div class="hero">
      <div>
        <div class="hero-num">${esc(title)}</div>
        <div class="hero-cn">${esc(cn)}</div>
        ${en ? `<div class="hero-en">${esc(en)}</div>` : ''}
      </div>
      <div class="mom">
        <span class="mom-chip ${cls(e.growth)}">Growth ${signed(e.growth, 3)}</span>
        <span class="mom-chip ${cls(e.inflation)}">Inflation ${signed(e.inflation, 3)}</span>
      </div>
    </div>
    ${stale}${trailChart(e.trail)}
    <details class="tv"><summary>Diagnosis summary</summary><div class="sum">${summary}</div></details>`);
}

function macroCard(e) {
  const rows = (e.latest || []).map(([k, v]) =>
    `<div class="macro-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  return card('span2', head('Latest macro data', (e.as_of || '').slice(0, 7)) +
    `<div class="macro-list">${rows}</div>`);
}

function sparkVal(item) {
  const v = item.latest;
  if (v == null) return '—';
  switch (item.kind) {
    case 'yoy': return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
    case 'pct': return `${v.toFixed(2)}%`;
    case 'chg': return `${v > 0 ? '+' : ''}${Math.round(v)}K`;
    case 'idx': return `${Math.round(v)}`;
    case 'pe': return `${v.toFixed(2)}x`;
    default: return num(v, 0);
  }
}

function sparkCard(e) {
  const tiles = (e.spark || []).map((s) => `<div class="sp-tile">
    <span class="sp-label">${esc(s.label)}</span>
    <b class="sp-val">${sparkVal(s)}</b>
    ${spark(s.points, BLUE, { h: 22, label: `${s.label} trend` })}
  </div>`).join('');
  return card('span2', head('Macro trends', 'last 12 points') +
    `<div class="sp-grid">${tiles}</div>`);
}

function maDots(r) {
  if (!r.above) return '';
  return `<span class="madots">${[5, 10, 21, 50].map((p) =>
    `<i class="${r.above[p] ? 'on' : ''}" title="Price ${r.above[p] ? 'above' : 'below'} EMA${p}">${p}</i>`)
    .join('')}</span>`;
}

function strengthTable(s) {
  const rows = s.rows.map((r) => {
    const rsCls = (r.rs != null && s.spy_rs != null)
      ? (r.rs > s.spy_rs ? 'pos' : r.rs < s.spy_rs ? 'neg' : '') : '';
    return `<tr>
      <td class="name">${esc(r.name)}</td>
      <td>${r.price == null ? '—' : r.price.toFixed(2)}</td>
      <td class="${cls(r.daily)}">${pct(r.daily)}</td>
      <td class="${cls(r.weekly)}">${pct(r.weekly)}</td>
      <td class="${cls(r.monthly)}">${pct(r.monthly)}</td>
      <td class="${cls(r.d90)}">${pct(r.d90)}</td>
      <td class="${cls(r.ytd)}">${pct(r.ytd)}</td>
      <td class="${rsCls}">${r.rs == null ? '—' : r.rs.toFixed(2)}</td>
      <td>${maDots(r)}</td></tr>`;
  }).join('');
  return `<div class="tv-scroll"><table>
    <tr><th>Index</th><th>Price</th><th>D%</th><th>W%</th><th>M%</th><th>90D</th><th>YTD</th><th>RS</th><th>MA</th></tr>
    ${rows}</table></div>`;
}

function strengthCard(s) {
  const m = state.strength;
  const rows = s.rows.filter((r) => r[m] != null).sort((a, b) => b[m] - a[m]);
  const max = Math.max(...rows.map((r) => Math.abs(r[m])), 0.01);
  const list = rows.map((r) => {
    const code = String(r.code || '');
    const dup = code.startsWith('^')
      || String(r.name).toUpperCase().includes(code.toUpperCase());
    return barRow(r.name, dup ? '' : code, r[m], max, `${r.name} · ${code}`);
  }).join('');
  return card('span2', head('Market Strength', (s.as_of || '').slice(0, 10)) +
    seg('strength', METRICS, m) + `<div class="bars">${list}</div>` +
    `<details class="tv"><summary>Full index table · swipe →</summary>${strengthTable(s)}</details>`);
}

function etfList(rows, metric, limit) {
  const sorted = rows.filter((r) => r[metric] != null).sort((a, b) => b[metric] - a[metric]);
  const shown = sorted.slice(0, limit);
  const max = Math.max(...shown.map((r) => Math.abs(r[metric])), 0.01);
  return shown.map((r) => barRow(
    r.ticker, (r.name.split(' | ')[1] || ''), r[metric], max,
    `${r.name} · ${r.holding}`,
  )).join('');
}

function etfTable(e) {
  const tbl = (rows, title) => `<div class="tv-scroll"><table>
    <tr><th>${esc(title)}</th><th>Price</th><th>D%</th><th>W%</th><th>M%</th><th>90D</th><th>YTD</th><th>52W</th><th>RS</th></tr>
    ${rows.map((r) => `<tr>
      <td class="name">${esc(r.ticker)}</td>
      <td>${r.price == null ? '—' : r.price.toFixed(2)}</td>
      <td class="${cls(r.daily)}">${pct(r.daily)}</td>
      <td class="${cls(r.weekly)}">${pct(r.weekly)}</td>
      <td class="${cls(r.monthly)}">${pct(r.monthly)}</td>
      <td class="${cls(r.d90)}">${pct(r.d90)}</td>
      <td class="${cls(r.ytd)}">${pct(r.ytd)}</td>
      <td class="${cls(r.off52)}">${pct(r.off52)}</td>
      <td>${r.rs == null ? '—' : r.rs.toFixed(2)}</td></tr>`).join('')}
  </table></div>`;
  return tbl(e.sector.rows, 'Sector') + tbl(e.theme.rows, 'Theme');
}

function etfCard(e) {
  const m = state.etf;
  const all = state.themeAll;
  const themeRows = e.theme.rows;
  const more = (!all && themeRows.length > 12)
    ? `<button class="more" data-act="etf-all">Show all ${themeRows.length} theme ETFs</button>` : '';
  return card('span2', head('ETF Screens', `as of ${e.sector.as_of || '—'}`) +
    seg('etf', METRICS, m) +
    `<div class="sub-head">Sector ETFs</div><div class="bars">${etfList(e.sector.rows, m, 99)}</div>
     <div class="sub-head">Theme ETFs</div><div class="bars">${etfList(themeRows, m, all ? 999 : 12)}</div>
     ${more}<details class="tv"><summary>Full screener table · swipe →</summary>${etfTable(e)}</details>`);
}

function srcDate(src) {
  const m = String(src || '').match(/(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function indRow(r, i) {
  const trend = (r.w1 != null && r.w2 != null)
    ? (r.rank <= r.w1 && r.w1 < r.w2 ? 'up'
      : r.rank >= r.w1 && r.w1 > r.w2 ? 'down' : '')
    : '';
  const body = `<div class="ind-grid">
    <span>1 wk rank <b>${r.w1 ?? '—'}</b></span><span>2 wk rank <b>${r.w2 ?? '—'}</b></span>
    <span>Weekly <b class="${cls(r.weekly)}">${pct(r.weekly)}</b></span>
    <span>Monthly <b class="${cls(r.monthly)}">${pct(r.monthly)}</b></span>
    <span>90D <b class="${cls(r.d90)}">${pct(r.d90)}</b></span>
    <span>RS <b>${r.rs == null ? '—' : r.rs.toFixed(2)}</b></span>
  </div>
  ${r.holdings ? `<div class="hold"><span>Holdings</span>${esc(r.holdings)}</div>` : ''}`;
  return `<details class="ind-row" data-m="__M__" data-i="${i}"
    data-text="${esc((r.industry + ' ' + r.code).toLowerCase())}">
    <summary>
      <span class="rank">${r.rank ?? ''}</span>
      <span class="iname">${esc(r.industry)}${trend ? `<i class="trend ${trend}">${trend === 'up' ? '▲' : '▼'}</i>` : ''}</span>
      <span class="irs">${r.rs == null ? '—' : r.rs.toFixed(1)}</span>
      <span class="iday ${cls(r.daily)}">${pct(r.daily)}</span>
    </summary>
    <div class="ind-body">${body}</div>
  </details>`;
}

function industryCard(mk, ind) {
  if (!ind) {
    return card('span2', head(`Industry RS · ${mk.toUpperCase()}`) +
      '<div class="empty">No export found for this market.</div>');
  }
  const showAll = state.indAll[mk];
  const rows = ind.rows.map((r, i) => indRow(r, i).replace('__M__', mk)).join('');
  const more = (!showAll && ind.rows.length > 20)
    ? `<button class="more" data-act="ind-all" data-m="${mk}">Show all ${ind.rows.length}</button>` : '';
  return card('span2', head(`Industry RS · ${mk.toUpperCase()}`,
    `${srcDate(ind.source)} · ${ind.rows.length}`) +
    `<input class="search" type="search" inputmode="search" placeholder="Filter industries…"
      data-search="${mk}" value="${esc(state.indQ[mk])}" autocomplete="off">
     <div class="ind-list">${rows}</div>${more}`);
}

/* ── render / filters ────────────────────────────────────── */

function applyFilter(m) {
  const q = (state.indQ[m] || '').trim().toLowerCase();
  const all = state.indAll[m];
  document.querySelectorAll(`.ind-row[data-m="${m}"]`).forEach((el) => {
    const i = Number(el.dataset.i);
    const match = !q || el.dataset.text.includes(q);
    el.hidden = !(match && (all || q || i < 20));
  });
  const more = document.querySelector(`.more[data-act="ind-all"][data-m="${m}"]`);
  if (more) more.hidden = !!q;
}

/* ── News & ER ───────────────────────────────────────────── */

const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (s) => new Date(`${s}T00:00:00`);
const todayISO = () => isoDate(new Date());

function weekdays(start, end) {
  const out = [];
  const d = parseISO(start), last = parseISO(end);
  while (d <= last) {
    const wd = d.getDay();
    if (wd >= 1 && wd <= 5) out.push(isoDate(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function fmtDay(iso) {
  return parseISO(iso).toLocaleDateString('en-GB',
    { weekday: 'short', day: 'numeric', month: 'short' });
}

function shortRange(w) {
  const a = parseISO(w.start), b = parseISO(w.end);
  return `${a.getDate()}–${b.getDate()} ${b.toLocaleDateString('en-GB', { month: 'short' })}`;
}

const newsWeek = (n) => n.weeks.find((w) => w.key === state.newsWeek) || n.weeks[0];
const inWeek = (d, w) => d >= w.start && d <= w.end;

function newsHero(n) {
  const w = newsWeek(n);
  const econAll = n.econ.filter((e) => inWeek(e.date, w));
  const erAll = n.er.filter((e) => inWeek(e.date, w));
  const econ = econAll.filter((e) => !state.newsKey || e.key);
  const er = erAll.filter((e) => !state.newsHide5 || !e.five);
  const errs = [n.errors && n.errors.econ, n.errors && n.errors.er].filter(Boolean);
  const count = (shown, total) => `${shown}${shown !== total ? `<em> / ${total}</em>` : ''}`;

  const seg = n.weeks.map((x) =>
    `<button class="seg-btn${x.key === state.newsWeek ? ' on' : ''}" data-act="week" data-v="${x.key}">
      ${esc(x.label)}<small>${esc(shortRange(x))}</small></button>`).join('');

  return card('span2', head('News & Earnings', (n.as_of || '').slice(0, 10)) + `
    <div class="seg">${seg}</div>
    <div class="news-stats">
      <div class="nstat"><span>Economic</span><b>${count(econ.length, econAll.length)}</b></div>
      <div class="nstat"><span>Earnings</span><b>${count(er.length, erAll.length)}</b></div>
    </div>
    <div class="toggles">
      <button class="toggle${state.newsKey ? ' on' : ''}" data-act="news-key">Key econ only</button>
      <button class="toggle${state.newsHide5 ? ' on' : ''}" data-act="news-hide5">Hide 5-letter</button>
    </div>
    ${errs.length ? `<div class="nnote">${esc(errs.join(' · '))}</div>` : ''}`);
}

function econRow(e) {
  const vals = [];
  if (e.previous) vals.push(`Prev ${esc(e.previous)}`);
  if (e.consensus) vals.push(`Est ${esc(e.consensus)}`);
  if (e.actual) vals.push(`<b>Act ${esc(e.actual)}</b>`);
  return `<div class="ev-row">
    <span class="ev-time">${esc(e.time || '')}</span>
    <div class="ev-main"><span class="ev-title">${esc(e.title)}</span>
      ${vals.length ? `<span class="ev-vals">${vals.join(' · ')}</span>` : ''}</div>
  </div>`;
}

function erRow(e) {
  const react = e.reaction != null
    ? `<span class="react ${cls(e.reaction)}">${pct(e.reaction)}${e.live ? '<i>live</i>' : ''}</span>`
    : (e.date <= todayISO() ? '<span class="react flat">pending</span>' : '');
  const eps = [];
  const money = (v) => `${v < 0 ? '-$' : '$'}${Math.abs(v).toFixed(2)}`;
  if (e.eps_est != null) eps.push(`Est ${money(e.eps_est)}`);
  if (e.eps_act != null) eps.push(`Act ${money(e.eps_act)}`);
  const beat = e.beat === 1 ? '<i class="beat pos">Beat</i>'
    : e.beat === -1 ? '<i class="beat neg">Miss</i>'
    : e.beat === 0 ? '<i class="beat">Met</i>' : '';
  return `<div class="er-row">
    <div class="er-top"><b>${esc(e.symbol)}</b><span class="er-name">${esc(e.name)}</span>${react}</div>
    <div class="er-meta"><span class="pub">${esc(e.pub)}</span>
      ${eps.length ? `<span class="eps">${eps.join(' · ')}</span>` : ''}${beat}</div>
  </div>`;
}

function dayCards(n) {
  const w = newsWeek(n);
  const today = todayISO();
  return weekdays(w.start, w.end).map((d) => {
    const econ = n.econ.filter((e) => e.date === d && (!state.newsKey || e.key));
    const er = n.er.filter((e) => e.date === d && (!state.newsHide5 || !e.five));
    const body = [];
    if (econ.length) body.push('<div class="day-label">Economic</div>', ...econ.map(econRow));
    if (er.length) body.push('<div class="day-label">Earnings</div>', ...er.map(erRow));
    const isToday = d === today;
    return card(`span2 day-card${isToday ? ' today' : ''}`, `
      <div class="day-head"><span class="day-name">${esc(fmtDay(d))}</span>
        ${isToday ? '<span class="today-badge">TODAY</span>' : ''}</div>
      ${body.length ? body.join('') : '<div class="empty">No events.</div>'}`);
  }).join('');
}

function renderNews(s) {
  const n = s.news;
  if (!n) return '<section class="card err span2">News & ER data is missing — republish after a successful export.</section>';
  return newsHero(n) + dayCards(n);
}

/* ── encrypted trade data ────────────────────────────────── */

const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function decryptSections(enc, pass) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) throw new Error('Web Crypto needs HTTPS');
  const material = await subtle.importKey('raw', new TextEncoder().encode(pass),
    'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({
    name: 'PBKDF2', salt: b64bytes(enc.salt), iterations: enc.iter, hash: 'SHA-256',
  }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: b64bytes(enc.iv) },
    key, b64bytes(enc.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function unlock(pass, fromStore = false) {
  if (!DATA || !DATA.enc) return false;
  try {
    const obj = await decryptSections(DATA.enc, pass);
    Object.entries(obj).forEach(([k, v]) => {
      if (v) DATA.sections[k] = Object.assign({ ok: true }, v);
    });
    DATA._unlocked = true;
    UNLOCK_ERR = '';
    try { localStorage.setItem('pulse.pass', pass); } catch (e) {}
    render();
    return true;
  } catch (err) {
    UNLOCK_ERR = fromStore
      ? 'The saved passcode no longer opens this data. Enter it again.'
      : (String(err.message).includes('HTTPS')
        ? 'Encrypted tabs need the HTTPS (published) URL — Web Crypto is unavailable here.'
        : 'Wrong passcode.');
    try { localStorage.removeItem('pulse.pass'); } catch (e) {}
    if (!fromStore) render();
    return false;
  }
}

function unlockCard() {
  return card('span2 unlock', head('Encrypted trade data') + `
    <p class="unlock-text">Dashboard, Report and Open Positions are AES-GCM encrypted in
      <code>data.json</code>. Enter the passcode once — this phone remembers it.</p>
    <input class="search" id="passInput" type="password" autocomplete="current-password"
      placeholder="Passcode" autocapitalize="off" autocorrect="off">
    <button class="more" data-act="unlock">Unlock</button>
    ${UNLOCK_ERR ? `<div class="nnote">${esc(UNLOCK_ERR)}</div>` : ''}`);
}

function renderTradeTab(s) {
  if (!DATA || !DATA.enc) {
    return card('span2 err', 'No encrypted trade data in data.json. Run '
      + '<code>python pwa/export_data.py</code> with <code>PWA_PASS</code>, then republish.');
  }
  if (!DATA._unlocked) return unlockCard();
  if (state.tab === 'dashboard') return renderDashboard(s);
  if (state.tab === 'report') return renderReport(s);
  return renderPositions(s);
}

/* ── Dashboard ───────────────────────────────────────────── */

function idxCard(d) {
  const rows = (d.indices || []).map((i) => `<div class="idx-row">
    <span class="idx-sym">${esc(i.sym)}<em>${esc(i.name)}</em></span>
    <b class="idx-px">${i.price == null ? '—' : i.price.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
    <span class="idx-chg ${cls(i.chg)}">${pct1(i.chg)}</span>
    <span class="idx-sp">${spark((i.closes || []).map((v) => ({ v })), i.chg >= 0 ? GREEN : RED,
      { h: 20, label: `${i.sym} YTD` })}</span>
  </div>`).join('');
  return card('span2', head('Market indices · YTD', d.as_of) + `<div class="idx-list">${rows}</div>`);
}

function equityCard(d) {
  const e = d.equity || {};
  if (!e.dates || e.dates.length < 2) return '';
  const series = [
    { name: 'Futu', color: GREEN, values: e.futu || [] },
    { name: 'IBKR', color: BLUE, values: e.ibkr || [] },
    { name: 'Apex', color: AMBER, values: e.apex || [] },
  ].filter((s) => s.values.some((v) => v != null));
  return card('span2', head('Equity curve', '% change · since 2025') +
    lineChart(e.dates, series, {
      pct: true, height: 178, aria: 'Account equity curves, percent change',
      legendFmt: (v) => usd(v),
    }));
}

function kpiCard(a) {
  const k = a.kpi;
  const tile = (label, value, cl = '', sub = '') => `<div class="kpi-tile">
    <span class="kpi-lbl">${esc(label)}</span>
    <b class="kpi-val ${cl}">${value}</b>
    ${sub ? `<span class="kpi-sub">${sub}</span>` : ''}</div>`;
  const pnlCls = cls(k.pnl);
  const cur = k.cur_type && k.cur_type !== '—' ? `${k.cur_streak}${k.cur_type[0]}` : '—';
  const tiles = [
    tile('Equity', usd(a.equity)),
    tile('Total PnL', `${usd(k.pnl, 0, true)}`, pnlCls, pct1(k.pnl_pct)),
    tile('Win Rate', `${num1(k.win_rate)}%`, '', `${k.wins}W / ${k.be}BE / ${k.losses}L`),
    tile('% Days Win', `${num1(k.pct_days_win)}%`),
    tile('Avg R:R', k.avg_rr ? num1(k.avg_rr) : 'N/A'),
    tile('Expectancy', usd(k.expectancy, 1, true), cls(k.expectancy)),
    tile('Sharpe', num2(k.sharpe), k.sharpe >= 1 ? 'pos' : k.sharpe < 0 ? 'neg' : ''),
    tile('Profit Factor', k.pf == null ? '∞' : num2(k.pf)),
    tile('Largest DD', usd(k.largest_dd), cls(k.largest_dd)),
  ].join('');
  const streaks = `<div class="kpi-streaks">
    <span class="neg">${k.max_loss_streak}L</span>
    <b class="${k.cur_type === 'Win' ? 'pos' : k.cur_type === 'Loss' ? 'neg' : ''}">${cur}</b>
    <span class="pos">${k.max_win_streak}W</span>
    <em>loss · current · win</em>
  </div>`;
  return card('span2', head(`Performance KPIs · ${a.label}`) +
    `<div class="kpi-grid">${tiles}</div>${streaks}`);
}

const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function calCard(a) {
  const ym = (state.dashMonth || currentMonth()).match(/^\d{4}-\d{2}$/)
    ? state.dashMonth || currentMonth() : currentMonth();
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;  // Monday first
  let cells = '';
  for (let i = 0; i < offset; i += 1) cells += '<div class="cal-cell blank"></div>';
  let pnl = 0, trades = 0, wins = 0, losses = 0;
  for (let d = 1; d <= lastDay; d += 1) {
    const key = `${ym}-${String(d).padStart(2, '0')}`;
    const info = (a.days || {})[key];
    if (info) {
      pnl += info.pnl || 0; trades += info.trades || 0;
      wins += info.w || 0; losses += info.l || 0;
    }
    const c = !info ? 'flat' : info.pnl > 0 ? 'pos' : info.pnl < 0 ? 'neg' : 'flat';
    cells += `<div class="cal-cell ${info ? c : 'none'}" title="${key}${info
      ? ` · ${info.trades} trades · ${info.w}W/${info.l}L` : ''}">
      <span class="cal-d">${d}</span>
      <span class="cal-p">${info ? compact(info.pnl) : ''}</span></div>`;
  }
  const min = '2025-01';
  const canPrev = ym > min;
  const canNext = ym < currentMonth();
  return card('span2', head(`${a.label} · Daily PnL`, monthLabel(ym)) + `
    <div class="cal-nav">
      <button class="cal-btn" data-act="dash-m" data-v="-1" ${canPrev ? '' : 'disabled'} aria-label="Previous month">‹</button>
      <span class="cal-sum">
        <b class="${cls(pnl)}">${usd(pnl, 0, true)}</b>
        <em>${trades} trades · ${wins}W/${losses}L${trades ? ` · ${Math.round(wins / trades * 100)}% WR` : ''}</em>
      </span>
      <button class="cal-btn" data-act="dash-m" data-v="1" ${canNext ? '' : 'disabled'} aria-label="Next month">›</button>
    </div>
    <div class="cal-grid-head">${DOW_LABELS.map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid2">${cells}</div>`);
}

function renderDashboard(s) {
  const d = s.dashboard;
  if (!d) return '<section class="card err span2">Dashboard data is missing — republish.</section>';
  const parts = [idxCard(d), equityCard(d)];
  (d.accounts || []).forEach((a) => {
    parts.push(kpiCard(a));
    parts.push(calCard(a));
  });
  return parts.join('');
}

/* ── Report ──────────────────────────────────────────────── */

const REP_COLS = [
  { k: 'label', label: 'Month' },
  { k: 'pnl', label: 'PnL', fmt: (v) => usd(v, 0, true), cls: (v) => cls(v) },
  { k: 'trades', label: 'Tr' },
  { k: 'w', label: 'W', cls: () => 'pos' },
  { k: 'l', label: 'L', cls: () => 'neg' },
  { k: 'be', label: 'BE' },
  { k: 'wr', label: 'WR', fmt: (v) => `${num1(v)}%` },
  { k: 'rr', label: 'R:R', fmt: num1 },
  { k: 'pf', label: 'PF', fmt: num2 },
  { k: 'ev', label: 'EV', fmt: (v) => usd(v, 0, true), cls: (v) => cls(v) },
  { k: 'long_pnl', label: 'L PnL', fmt: (v) => usd(v), cls: (v) => cls(v) },
  { k: 'short_pnl', label: 'S PnL', fmt: (v) => usd(v), cls: (v) => cls(v) },
  { k: 'max_dd', label: 'MaxDD', fmt: (v) => usd(v), cls: () => 'neg' },
  { k: 'spy', label: 'SPY', fmt: (v) => pct1(v), cls: (v) => cls(v) },
  { k: 'qqq', label: 'QQQ', fmt: (v) => pct1(v), cls: (v) => cls(v) },
  { k: 'hsi', label: 'HSI', fmt: (v) => pct1(v), cls: (v) => cls(v) },
  { k: 'mistakes', label: 'Mis' },
];

const WEEK_COLS = [
  { k: 'label', label: 'Week' },
  { k: 'pnl', label: 'PnL', fmt: (v) => usd(v, 0, true), cls: (v) => cls(v) },
  { k: 'trades', label: 'Tr' },
  { k: 'w', label: 'W', cls: () => 'pos' },
  { k: 'l', label: 'L', cls: () => 'neg' },
  { k: 'be', label: 'BE' },
  { k: 'wr', label: 'WR', fmt: (v) => `${num1(v)}%` },
  { k: 'rr', label: 'R:R', fmt: num1 },
  { k: 'pf', label: 'PF', fmt: num2 },
  { k: 'ev', label: 'EV', fmt: (v) => usd(v, 0, true), cls: (v) => cls(v) },
  { k: 'mistakes', label: 'Mis' },
];

function summaryCard(a, per) {
  const groups = (per.summary || []).map((g) => `<div class="rep-group">
    <div class="rep-gtitle">${esc(g.title)}</div>
    ${g.rows.map((r) => `<div class="rep-row">
      <span>${esc(r.l)}</span><b class="${esc(r.c || '')}">${esc(r.v)}</b></div>`).join('')}
  </div>`).join('');
  return card('span2', head('Statistics overview',
    `${a.label} · ${per.from} → ${per.to}`) +
    `<div class="rep-groups">${groups}</div>`);
}

function barsCard(title, rows, opts = {}) {
  const max = Math.max(...rows.map((r) => Math.abs(r.pnl || 0)), 0.01);
  const bars = rows.map((r) => moneyBarRow(
    r.name || r.dir || r.label, opts.sub ? opts.sub(r) : '', r.pnl || 0, max,
    `${r.name || r.dir} · ${r.trades} trades · ${num1(r.wr)}% WR`,
  )).join('');
  return card(opts.span ? 'span2' : '', head(title) + `<div class="bars">${bars || '<div class="empty">No data.</div>'}</div>`);
}

function reportTableCard(title, rows, cols, meta) {
  return card('span2', head(title, meta) + tableHtml(cols, rows, 'rep-table'));
}

function mistakesCard(per) {
  const m = per.mistakes || {};
  const types = m.types || [];
  if (!types.length) return card('span2', head('Mistake table') + '<div class="empty">No mistakes in the last 6 months.</div>');
  const cols = [{ k: 'label', label: 'Month' }]
    .concat(types.map((t, i) => ({
      k: `c${i}`, label: t,
      fmt: (v) => v ?? 0,
      cls: (v) => (v > 0 ? 'warn-cell' : ''),
    })))
    .concat([{ k: 'total', label: 'Tot' }]);
  const rows = (m.months || []).map((r) => {
    const label = /^\d{4}-\d{2}$/.test(r.label)
      ? new Date(`${r.label}-01T00:00:00`).toLocaleDateString('en-GB',
        { month: 'short', year: '2-digit' })
      : r.label;
    const out = { label, total: r.total };
    types.forEach((_, i) => { out[`c${i}`] = r.counts[i]; });
    return out;
  });
  return card('span2', head('Mistake table', 'last 6 months') +
    tableHtml(cols, rows, 'rep-table'));
}

function reportAcct() {
  const r = DATA.sections.report;
  return (r.accounts || {})[state.reportAcct] ? state.reportAcct : Object.keys(r.accounts || {})[0];
}

/* Equity-derived charts for the selected window, from the dashboard payload
   (no extra per-period arrays in data.json). */
function reportCurve(acct, from, to) {
  const e = (DATA.sections.dashboard || {}).equity || {};
  const col = acct === 'Futu' ? 'futu' : acct === 'IBKR' ? 'ibkr' : 'apex';
  const vals = e[col] || [];
  if (!e.dates || e.dates.length < 2 || !vals.length) return null;
  const sx = e.dates.findIndex((d) => d >= from);
  if (sx < 0) return null;
  let ex = -1;
  for (let i = 0; i < e.dates.length; i += 1) {
    if (e.dates[i] <= to && vals[i] != null) ex = i;
  }
  if (ex < sx) return null;
  let ax = -1;
  for (let i = sx - 1; i >= 0; i -= 1) {
    if (vals[i] != null) { ax = i; break; }
  }
  const ix = [];
  if (ax >= 0) ix.push(ax);
  for (let i = sx; i <= ex; i += 1) if (vals[i] != null) ix.push(i);
  if (ix.length < 2) return null;
  const labels = ix.map((i) => e.dates[i]);
  const values = ix.map((i) => vals[i]);
  const dd = [0];
  let peak = values[0];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] - values[i - 1] > 0 || values[i] > peak) peak = values[i];
    dd.push(values[i] - peak);
  }
  const daily = values.slice(1).map((v, i) => v - values[i]);
  return { labels, dd, dailyLabels: labels.slice(1), daily };
}

function renderReport(s) {
  const r = s.report;
  if (!r) return '<section class="card err span2">Report data is missing — republish.</section>';
  const acct = reportAcct();
  if (!acct) return '<section class="card err span2">No accounts in the report export.</section>';
  const a = r.accounts[acct];
  const accts = Object.entries(r.accounts).map(([id, v]) => [id, v.label || id]);
  const periodKey = a.periods[state.reportPeriod] ? state.reportPeriod
    : (a.periods[r.default_period] ? r.default_period : Object.keys(a.periods)[0]);
  const per = a.periods[periodKey];
  const periodItems = (r.period_order || []).map((p) => [p.key, p.label]);

  const yrCols = [{ k: 'label', label: 'Year' }].concat(REP_COLS.slice(1));
  const monthlyRows = (a.monthly || []).map((x) => ({
    ...x, label: new Date(`${x.label}-01T00:00:00`)
      .toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
  }));
  const monthly = reportTableCard('Monthly breakdown', monthlyRows, REP_COLS,
    'full year · ignores period');
  const yearly = reportTableCard('Yearly breakdown', a.yearly || [], yrCols, 'from 2025');
  const weekly = card('span2', head('Weekly breakdown') +
    (per.weekly && per.weekly.length
      ? `<details class="tv"><summary>${per.weekly.length} weeks with trades</summary>
         ${tableHtml(WEEK_COLS, per.weekly, 'rep-table')}</details>`
      : '<div class="empty">No weeks.</div>'));

  const ls = (per.long_short || []).map((x) => ({
    name: x.dir, trades: x.trades, wr: x.wr, pnl: x.pnl,
  }));

  const curve = reportCurve(acct, per.from, per.to);
  const dd = card('span2', head('Drawdown', acct) + (curve
    ? lineChart(curve.labels,
      [{ name: 'Drawdown', color: RED, values: curve.dd }],
      { height: 150, zero: true, yFmt: (v) => usd(v), legendFmt: (v) => usd(v),
        aria: 'Drawdown curve' })
    : '<div class="empty">No equity data for this period.</div>'));

  const daily = card('span2', head('Daily net P&L') + (curve
    ? lineChart(curve.dailyLabels,
      [{ name: 'Daily', color: GREEN, values: curve.daily }],
      { height: 150, zero: true, yFmt: (v) => usd(v), legendFmt: (v) => usd(v),
        aria: 'Daily net P&L' })
    : '<div class="empty">No equity data for this period.</div>'));

  const symbols = card('span2', head('Symbol summary', `${(per.symbols || []).length}`) +
    `<details class="tv"><summary>All symbols · ${(per.symbols || []).length}</summary>
      ${tableHtml([
        { k: 'sym', label: 'Symbol' }, { k: 'trades', label: 'Tr' },
        { k: 'wr', label: 'WR', fmt: (v) => `${num1(v)}%` },
        { k: 'pnl', label: 'PnL', fmt: (v) => usd(v, 0, true), cls: (v) => cls(v) },
      ], per.symbols || [], 'rep-table')}</details>`);

  return card('span2', head('Performance Report', r.as_of) +
    seg('rep-acct', accts, acct) +
    seg('rep-period', periodItems, periodKey, 'wrap')) +
    summaryCard(a, per) + monthly + yearly + weekly +
    barsCard('Long / Short · PnL', ls,
      { span: true, sub: (x) => `${x.trades} · ${num1(x.wr)}%` }) +
    barsCard('Strategy breakdown · PnL', (per.strategies || []).map((x) => ({
      ...x, name: x.name || '—',
    })), { span: true, sub: (x) => `${x.trades} · ${num1(x.wr)}%` }) +
    barsCard('PnL by day of week', per.dow || [],
      { span: true, sub: (x) => `${x.trades} · ${num1(x.wr)}%` }) +
    mistakesCard(per) + dd + daily + symbols;
}

/* ── Open Positions ──────────────────────────────────────── */

function posCard(p) {
  const c = p.ccy || '$';
  const erCls = p.er_days != null && p.er_days <= 7 ? 'neg' : '';
  const cell = (label, value, cl = '') =>
    `<div class="pos-cell"><span>${esc(label)}</span><b class="${cl}">${value}</b></div>`;
  return `<div class="pos-card">
    <div class="pos-top">
      <b class="pos-sym">${esc(p.symbol)}</b>
      <span class="tag ${p.direction === 'Short' ? 'neg' : 'pos'}">${esc(p.direction)}</span>
      <span class="tag">${esc(p.market)}</span>
      <span class="pos-pnl ${cls(p.floating)}">${curMoney(p.floating, c, true)}
        <em>${pct1(p.floating_pct)}</em></span>
    </div>
    <div class="pos-grid">
      ${cell('Entry', p.entry == null ? '—' : `${c}${p.entry.toFixed(2)}`)}
      ${cell('Current', p.price == null ? '—' : `${c}${p.price.toFixed(2)}`)}
      ${cell('Shares', p.shares ?? '—')}
      ${cell('Px size', curMoney(p.pos_size, c))}
      ${cell('Days held', p.days_held ?? '—')}
      ${cell('SL', p.sl == null ? '—' : `${c}${p.sl.toFixed(2)}${p.sl_pct ? ` (${p.sl_pct.toFixed(1)}%)` : ''}`)}
      ${cell('Trail SL', p.trail_sl == null ? '—' : `${c}${p.trail_sl.toFixed(2)}${p.price ? ` (${((p.price - p.trail_sl) / p.price * 100).toFixed(1)}%)` : ''}`)}
      ${cell('Heat', curMoney(p.heat == null ? null : Math.abs(p.heat), c), 'neg')}
      ${cell('Risk', curMoney(p.risk_amount, c))}
      ${cell('ER', p.er || 'N/A', erCls)}
    </div>
  </div>`;
}

function positionsGroup(g) {
  const c = g.ccy || '$';
  const met = g.metrics;
  const stat = (label, value, cl = '') => `<div class="ps-stat">
    <span>${esc(label)}</span><b class="${cl}">${value}</b></div>`;
  const exposure = g.exposure_pct == null ? '—'
    : `${num1(g.exposure_pct)}%`;
  const sr = g.suggested_risk == null ? '—'
    : `${num2(g.suggested_risk)}%`;
  const stats = [
    stat('Positions', g.count),
    stat('Market value', curMoney(g.mv, c)),
    stat('Floating', curMoney(g.floating, c, true), cls(g.floating)),
    stat('Heat', curMoney(g.heat == null ? null : Math.abs(g.heat), c), 'neg'),
    stat('Exposure', exposure),
    stat('Open risk', curMoney(g.open_risk, c)),
    stat('Suggested risk', sr),
  ].join('');
  const mo = met ? `<div class="ps-month">
    ${stat('Month eq', curMoney(met.month_equity, c))}
    ${stat('Mo PnL', curMoney(met.mo_pnl, c, true), cls(met.mo_pnl))}
    ${stat('Risk left', curMoney(met.risk_left, c), cls(met.risk_left))}
  </div>` : '';
  const st = g.streak || {};
  const streak = st.streak ? `<div class="ps-streak">
    Streak <b class="${st.streak_type === 'W' ? 'pos' : 'neg'}">${esc(st.streak)}</b>
    · Last <b class="${cls(st.last)}">${curMoney(st.last, c, true)}</b>
    · Last 5 <b class="${cls(st.last5)}">${curMoney(st.last5, c, true)}</b> (${num0(st.last5_wr)}% WR)
    · Last 10 <b class="${cls(st.last10)}">${curMoney(st.last10, c, true)}</b> (${num0(st.last10_wr)}% WR)
  </div>` : '';
  const positions = (g.positions || []).length
    ? g.positions.map(posCard).join('')
    : '<div class="empty">No open positions.</div>';
  const recent = (g.recent || []).map((r) => `<div class="rec-row">
    <span class="rec-date">${esc(r.o)}</span>
    <b class="rec-sym">${esc(r.sym)}</b>
    <span class="rec-res ${r.holding ? (r.pnl >= 0 ? 'pos' : 'neg') : cls(r.pnl)}">${r.holding
      ? `Holding ${curMoney(r.pnl, c, true)}`
      : curMoney(r.pnl, c, true)}</span>
    <span class="rec-closed">${esc(r.c || '—')}</span>
  </div>`).join('');
  return `<section class="card span2 pos-group" style="border-left-color:${g.accent}">
    ${head(g.title, `${g.count} position${g.count === 1 ? '' : 's'}`)}
    <div class="ps-stats">${stats}</div>${mo}${streak}
    <div class="pos-list">${positions}</div>
    ${recent ? `<details class="tv"><summary>Recent 10 closed + open</summary>
      <div class="rec-list">${recent}</div></details>` : ''}</section>`;
}
const num0 = (v) => (v == null || Number.isNaN(v) ? '—' : Math.round(v));

function renderPositions(s) {
  const p = s.positions;
  if (!p) return '<section class="card err span2">Positions data is missing — republish.</section>';
  const groups = (p.groups || []).map(positionsGroup).join('');
  return groups + card('span2', head('Notes', p.as_of) +
    `<div class="b-sub">Prices: Futu snapshot, Yahoo close fallback · USD/HKD ${num2(p.usdhkd)}
     · includes encrypted positions from the Notion trade cache.</div>`);
}

/* ── render / filters ────────────────────────────────────── */

function setActiveTab() {
  document.querySelectorAll('.nav-btn').forEach((b) =>
    b.classList.toggle('on', b.dataset.tab === state.tab));
  const title = TAB_TITLES[state.tab] || 'Market Pulse';
  $('#title').textContent = title;
  document.title = `${title} · Pulse`;
}

function renderPulse(s) {
  const parts = [];
  if (s.rrg) parts.push(rrgCard(s.rrg));
  if (s.breadth) {
    parts.push(breadthCard('hk', s.breadth));
    parts.push(breadthCard('us', s.breadth));
    if (s.breadth.ma) parts.push(maCard(s.breadth));
    if (s.breadth.stocks) parts.push(stocksBreadthCard(s.breadth.stocks));
  }
  if (s.sector_breadth) parts.push(sectorBreadthCard(s.sector_breadth));
  if (s.econ) {
    parts.push(econCard(s.econ));
    parts.push(macroCard(s.econ));
    parts.push(sparkCard(s.econ));
  }
  if (s.strength) parts.push(strengthCard(s.strength));
  if (s.etf) parts.push(etfCard(s.etf));
  if (s.industry) {
    parts.push(industryCard('hk', s.industry.hk));
    parts.push(industryCard('us', s.industry.us));
  }
  return parts.join('');
}

function render() {
  setActiveTab();
  const app = $('#app');
  if (!DATA) {
    app.innerHTML = `<section class="card err">No data yet. Run
      <code>python pwa/export_data.py</code>, republish, then tap ⟳.</section>`;
    return;
  }
  const s = DATA.sections || {};
  const failed = Object.entries(s).filter(([, v]) => v && v.ok === false).map(([k]) => k);
  const html = state.tab === 'news' ? renderNews(s)
    : state.tab === 'pulse' ? renderPulse(s)
      : renderTradeTab(s);
  app.innerHTML = html || '<section class="card err">data.json has no sections.</section>';
  if (state.tab === 'pulse') {
    applyFilter('hk');
    applyFilter('us');
  }
  if (failed.length) {
    app.insertAdjacentHTML('afterbegin',
      `<section class="card err span2">Stale section: ${esc(failed.join(', '))} — the export kept the previous copy.</section>`);
  }
  setAsof();
}

function relTime(d) {
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function setAsof() {
  const el = $('#asof');
  if (!DATA) { el.textContent = 'No data'; return; }
  const d = new Date(DATA.generated_at);
  const stale = Date.now() - d.getTime() > 18 * 3600e3;
  el.innerHTML = `${esc(d.toLocaleString('en-GB', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }))} · ${esc(relTime(d))}${stale ? ' <span class="stale">· stale</span>' : ''}`;
}

/* ── boot ────────────────────────────────────────────────── */

async function load() {
  const btn = $('#refresh');
  if (btn) btn.classList.add('spin');
  try {
    const res = await fetch(`data.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = await res.json();
    if (!next || !next.sections) throw new Error('bad payload');
    DATA = next;
    if (DATA.enc) {
      let saved = null;
      try { saved = localStorage.getItem('pulse.pass'); } catch (e) {}
      if (saved) await unlock(saved, true);
    }
    render();
  } catch (err) {
    if (!DATA) {
      $('#app').innerHTML = `<section class="card err">Could not load data.json
        (${esc(err.message)}).<br><br>Run <code>python pwa/export_data.py</code> and republish,
        then tap ⟳.</section>`;
      $('#asof').textContent = 'Offline';
    } else {
      $('#asof').innerHTML += ' · <span class="stale">reload failed</span>';
    }
  } finally {
    if (btn) btn.classList.remove('spin');
  }
}

async function doUnlock() {
  const el = $('#passInput');
  const pass = el ? el.value : '';
  if (!pass) { UNLOCK_ERR = 'Enter the passcode.'; render(); return; }
  await unlock(pass, false);
}

document.addEventListener('click', (ev) => {
  const nav = ev.target.closest('[data-tab]');
  if (nav) {
    state.tab = nav.dataset.tab;
    history.replaceState(null, '', `#${state.tab}`);
    render();
    window.scrollTo(0, 0);
    return;
  }

  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'refresh') { load(); return; }
  if (act === 'rrg') { state.rrg = Number(b.dataset.i); render(); }
  else if (act === 'strength') { state.strength = b.dataset.v; render(); }
  else if (act === 'etf') { state.etf = b.dataset.v; render(); }
  else if (act === 'etf-all') { state.themeAll = !state.themeAll; render(); }
  else if (act === 'ind-all') {
    const m = b.dataset.m;
    state.indAll[m] = !state.indAll[m];
    render();
  }
  else if (act === 'sector-breadth') {
    const v = b.dataset.v;
    const cur = state.sectorBreadth || [];
    state.sectorBreadth = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    render();
  }
  else if (act === 'sector-bench') {
    const v = b.dataset.v;
    const cur = state.sectorBench || [];
    state.sectorBench = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    render();
  }
  else if (act === 'stocks-breadth') {
    const v = b.dataset.v;
    const cur = state.stocksBreadth || [];
    state.stocksBreadth = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    render();
  }
  else if (act === 'stocks-bench') {
    const v = b.dataset.v;
    const cur = state.stockBench || [];
    state.stockBench = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    render();
  }
  else if (act === 'week') { state.newsWeek = b.dataset.v; render(); }
  else if (act === 'news-key') { state.newsKey = !state.newsKey; render(); }
  else if (act === 'news-hide5') { state.newsHide5 = !state.newsHide5; render(); }
  else if (act === 'dash-m') {
    state.dashMonth = shiftMonth(state.dashMonth || currentMonth(), Number(b.dataset.v));
    render();
  }
  else if (act === 'rep-acct') { state.reportAcct = b.dataset.v; render(); }
  else if (act === 'rep-period') { state.reportPeriod = b.dataset.v; render(); }
  else if (act === 'unlock') { doUnlock(); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target && ev.target.id === 'passInput') {
    ev.preventDefault();
    doUnlock();
  }
});

document.addEventListener('input', (ev) => {
  const inp = ev.target.closest('[data-search]');
  if (!inp) return;
  const m = inp.dataset.search;
  state.indQ[m] = inp.value;
  applyFilter(m);
});

(function initInstallTip() {
  const tip = document.getElementById('installTip');
  const close = document.getElementById('installTipClose');
  if (!tip) return;
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone;
  let dismissed = false;
  try { dismissed = localStorage.getItem('pulse.installDismissed') === '1'; } catch (e) {}
  if (!standalone && !dismissed) tip.hidden = false;
  if (close) {
    close.addEventListener('click', () => {
      tip.hidden = true;
      try { localStorage.setItem('pulse.installDismissed', '1'); } catch (e) {}
    });
  }
})();

if ('serviceWorker' in navigator &&
    (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

setInterval(() => { if (DATA) setAsof(); }, 60000);
load();
