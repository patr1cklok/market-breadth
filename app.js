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

const state = {
  tab: location.hash === '#news' ? 'news' : 'pulse',
  rrg: 0,
  strength: 'daily',
  etf: 'daily',
  themeAll: false,
  indAll: { hk: false, us: false },
  indQ: { hk: '', us: '' },
  sectorBreadth: 'XLK',
  newsWeek: 'this',
  newsKey: true,
  newsHide5: true,
};

let DATA = null;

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

function seg(act, items, active) {
  return `<div class="seg">${items.map(([v, label]) =>
    `<button class="seg-btn${v === active ? ' on' : ''}" data-act="${act}" data-v="${v}">${esc(label)}</button>`)
    .join('')}</div>`;
}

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
  sub.push('last 52 snapshots');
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
  return card('span2', head('Breadth · moving averages', '% above EMA') +
    `<div class="ma-grid">${tiles}</div>`);
}

function sectorBreadthCard(sb) {
  const etf = sb.etfs.find((e) => e.ticker === state.sectorBreadth) || sb.etfs[0];
  if (!etf) return '';
  const n = sb.dates.length;
  const W = 340, H = 172, L = 26, R = 8, T = 10, B = 22;
  const x = (i) => L + i * (W - L - R) / Math.max(1, n - 1);
  const y = (v) => T + (100 - v) * (H - T - B) / 100;

  const path = (arr) => {
    let d = '', pen = false;
    arr.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };
  const endDot = (arr, color) => {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (arr[i] == null) continue;
      return `<circle cx="${x(i).toFixed(1)}" cy="${y(arr[i]).toFixed(1)}" r="3"
        fill="${color}" stroke="${SURFACE}" stroke-width="1.5"/>`;
    }
    return '';
  };

  const grid = [0, 50, 100].map((v) => `
    <line class="grid" x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}"/>
    <text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('');

  const tickIx = [...new Set([0, Math.round((n - 1) / 3),
    Math.round(2 * (n - 1) / 3), n - 1])];
  const tick = (iso) => {
    const d = parseISO(iso);
    return `${d.toLocaleDateString('en-GB', { month: 'short' })} '${String(d.getFullYear()).slice(2)}`;
  };
  const xlabels = tickIx.map((i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}"
    text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${tick(sb.dates[i])}</text>`).join('');

  const chart = `<div class="chart-wrap"><svg class="sb-chart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="${esc(etf.name)} percent of holdings above EMA21 and EMA50, last ${n} sessions">
    ${grid}${xlabels}
    <path d="${path(etf.a21)}" fill="none" stroke="${BLUE}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path(etf.a50)}" fill="none" stroke="${AMBER}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round"/>
    ${endDot(etf.a21, BLUE)}${endDot(etf.a50, AMBER)}
  </svg></div>`;

  const step = Math.max(1, Math.floor(n / 12));
  const idx = [];
  for (let i = 0; i < n; i += step) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const table = idx.map((i) => `<tr><td>${sb.dates[i]}</td>
    <td>${etf.a21[i] == null ? '—' : etf.a21[i].toFixed(1) + '%'}</td>
    <td>${etf.a50[i] == null ? '—' : etf.a50[i].toFixed(1) + '%'}</td></tr>`).join('');

  const pct1 = (v) => (v == null ? '—' : v.toFixed(1) + '%');
  const srcCls = etf.source === 'SSGA' ? '' : ' warn';
  const meta = `${etf.covered} of ${etf.count} holdings · ${etf.source}`
    + (sb.holdings_as_of ? ` · as of ${sb.holdings_as_of}` : '');

  const allRows = [...sb.etfs]
    .sort((a, b) => (b.latest.a21 ?? -1) - (a.latest.a21 ?? -1))
    .map((e) => `<tr class="${e.ticker === etf.ticker ? 'sel' : ''}">
      <td>${esc(e.ticker)}</td>
      <td class="${e.latest.a21 == null ? '' : e.latest.a21 >= 50 ? 'pos' : 'neg'}">${pct1(e.latest.a21)}</td>
      <td class="${e.latest.a50 == null ? '' : e.latest.a50 >= 50 ? 'pos' : 'neg'}">${pct1(e.latest.a50)}</td>
      <td>${e.covered}/${e.count}</td></tr>`).join('');
  const allTable = `<div class="sbt"><div class="sbt-head">All sectors</div>
    <table><tr><th>ETF</th><th>EMA21</th><th>EMA50</th><th>Holdings</th></tr>
    ${allRows}</table></div>`;

  const seg = sb.etfs.map((e) =>
    `<button class="seg-btn${e.ticker === etf.ticker ? ' on' : ''}"
      data-act="sector-breadth" data-v="${e.ticker}">${e.ticker}</button>`).join('');

  return card('span2', head('Sector ETF breadth', sb.as_of) + `
    <div class="seg sb-seg">${seg}</div>
    <div class="sb-title"><b>${esc(etf.ticker)}</b> · ${esc((etf.name.split(' | ')[1] || ''))}</div>
    <div class="sb-stats">
      <div><i style="background:${BLUE}"></i><span>EMA21</span><b>${pct1(etf.latest.a21)}</b></div>
      <div><i style="background:${AMBER}"></i><span>EMA50</span><b>${pct1(etf.latest.a50)}</b></div>
    </div>
    ${chart}
    <div class="sb-meta${srcCls}">Equal-weight % of holdings above each EMA · ${esc(meta)}</div>
    ${allTable}
    <details class="tv"><summary>Weekly values</summary><div class="tv-scroll"><table>
      <tr><th>Date</th><th>EMA21</th><th>EMA50</th></tr>${table}</table></div></details>`);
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

/* ── render / filters ────────────────────────────────────── */

function setActiveTab() {
  document.querySelectorAll('.nav-btn').forEach((b) =>
    b.classList.toggle('on', b.dataset.tab === state.tab));
  $('#title').textContent = state.tab === 'news' ? 'News & ER' : 'Market Pulse';
  document.title = state.tab === 'news' ? 'News & ER · Market Pulse' : 'Market Pulse';
}

function renderPulse(s) {
  const parts = [];
  if (s.rrg) parts.push(rrgCard(s.rrg));
  if (s.breadth) {
    parts.push(breadthCard('hk', s.breadth));
    parts.push(breadthCard('us', s.breadth));
    parts.push(maCard(s.breadth));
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
  const html = state.tab === 'news' ? renderNews(s) : renderPulse(s);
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

document.addEventListener('click', (ev) => {
  const nav = ev.target.closest('[data-tab]');
  if (nav) {
    state.tab = nav.dataset.tab;
    history.replaceState(null, '', state.tab === 'news' ? '#news' : '#pulse');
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
  else if (act === 'sector-breadth') { state.sectorBreadth = b.dataset.v; render(); }
  else if (act === 'week') { state.newsWeek = b.dataset.v; render(); }
  else if (act === 'news-key') { state.newsKey = !state.newsKey; render(); }
  else if (act === 'news-hide5') { state.newsHide5 = !state.newsHide5; render(); }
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
