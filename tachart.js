/* ==========================================================================
   tachart.js — the Technical Analysis chart (z222)

   Owner 12-18: the chart was "very interface ugly" with P/E on and every tool selected; Inflation Adjusted didn't work
   ("please use real hard data to get that value not just guessing"); volume didn't work; Fibonacci anchors landed "way
   above the price line"; Patterns drew a second chart ("can we just keep the same chart"); and the point of it all:
   "better ways to see data ... most are very financial illiterate".

   What this file is (it replaces app.js taRenderChart, its hover, Fibonacci / trendline handlers, indicators and the
   CPI loader - app.js keeps the toolbar wiring, histories, range filter and the cards below):
     • one chart, drawn at the container's real pixel width (readable at 390 px), with stacked panes that each keep
       their own axis: price · volume · P/E · RSI. Bars are evenly spaced (bar index, no weekend gaps).
     • value tags on the right edge for every line (pushed apart, never on top of each other); a legend above the chart
       whose values follow the cursor; one crosshair through every pane; a tooltip with every number for that day.
     • I/A from real CPI: CPI-U, not seasonally adjusted (BLS CUUR0000SA0) from TRAPP2-ANALYTICS data/macro/cpi.json
       (FRED + the BLS API, cross-checked; October 2025 - never published - estimated and labelled), else the books'
       FRED CPIAUCSL mirror (seasonally adjusted, labelled). No hand-typed table, no API key. Price x CPI(latest month)
       / CPI(month of the price) - the BLS CPI Inflation Calculator method. "$1.00 in Dec 2020 = $1.29 in Nov 2026".
     • volume from the ticker's book file (data/history/<T>.json keeps it; the shared price cache drops it).
     • P/E from the SEC: trailing-twelve-month diluted EPS as it was known each day, split-adjusted to today's shares
       (TRAPP2-ANALYTICS data/fin/<T>.json "eps", pipeline/eps_history.py) - its own pane with the median and the middle
       half of its history shaded, and a sentence saying cheap or dear vs its own past.
     • Fibonacci / trendline: the click is mapped back through the exact scale of the pane it landed in and snaps to the
       price line (within 20 px); anchors are kept as date + price, so a range, zoom or display change keeps them right.
     • Patterns (patterns.js): the trend-template colouring, SMA 50/150/200, the system's calls and the template guide are
       drawn ON this chart; the Patterns card below keeps the checklist, the record and the signals.
     • a plain-English read of what is on screen, under the chart.
   ========================================================================== */
(function () {
  'use strict';
  const VER = 'z227';
  const $ = (s, r) => (r || document).querySelector(s);
  const RAW = () => { try { if (typeof GH_RAW !== 'undefined') return GH_RAW; } catch (e) {} return 'https://raw.githubusercontent.com/TheMostLocal'; };
  const BOOKS = ['TRAPP2', 'TRAPP2-2', 'TRAPP2-3', 'TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6', 'TRAPP2-1'];
  const C = {
    price: 'var(--amber,#e0b04c)', ma50: '#5aa9e6', ma100: '#4fb3a9', ma200: '#8a6fd1',
    s50: '#e0b04c', s150: '#5aa9e6', s200: '#8a6fd1', vwap: '#6cc28a', bb: '#b48ead', trend: '#7faaca',
    pe: '#e0b04c', rsi: '#c4965a', ia: '#b48ead', up: 'var(--pos,#5b8a72)', down: 'var(--neg,#a5645a)',
    grid: 'var(--rule,#2d2d33)', ink: 'var(--ink,#f0e7d0)', dim: 'var(--ink-dim,#b8b1a4)', faint: 'var(--ink-faint,#6e6a5f)',
    card: 'var(--bg-card,#1a1d22)', bg: 'var(--bg,#08090b)',
  };
  const CMP = ['#6cc28a', '#7faaca', '#c4965a', '#d97a6c', '#9a7aa0', '#7a8a6a'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const FIB_RET = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const FIB_EXT = [1.272, 1.618];
  const SNAP_PX = 20;

  const TA = {
    prep: null, vol: new Map(), volP: new Map(), eps: new Map(), epsP: new Map(), book: new Map(),
    cpiMap: null, cpiEst: null, cpiFirst: null, cpiLast: null, cpiInflight: null,
    ctx: null, lastW: 0, ro: null, roT: null, renderT: null, hoverK: null, drawTool: null,
  };

  // ------------------------------------------------------------------ formatting
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fin = v => v != null && isFinite(v);
  function num(v, d) { return Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  // z227: while a render runs with the UNITS switch on, UNIT holds the unit and usd() prints amounts in it (the values it
  // is handed are already in the unit - see unitCtx); usdRaw() is always dollars (a ratio's '$1', the CPI text)
  let UNIT = null;
  function usdRaw(v, d) {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    if (d == null) d = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
    return (v < 0 ? '−$' : '$') + num(a, d);
  }
  function uNum(a, axis) {
    const N = window.Numeraire;
    return N && N.fmtUnits ? N.fmtUnits(a, axis) : num(a, a >= 1 ? 2 : 4);
  }
  // z298 (Claude Duet, 12-25; SR-86): with UNITS off, a foreign listing's history is in ITS OWN currency (7203.T in yen) -
  // the chart printed it with a '$' ("$3,551" beside a $21.94 quote). LOCAL holds that currency while a render runs.
  let LOCAL = null;
  function localCcy(T) {
    try {
      const c = typeof _tickerLocalCurrency === 'function' ? _tickerLocalCurrency(T) : null;
      if (!c || c === 'USD') return null;
      const sym = (typeof CCY_SYMBOL !== 'undefined' && CCY_SYMBOL[c]) || (c + ' ');
      return { code: c, sym };
    } catch (e) { return null; }
  }
  // z365 (SR-240): a future the exchange quotes in US cents (corn, wheat, soybeans, coffee, sugar, cotton) has its history in
  // cents, and the chart printed it with a '$' ('$443.25' for 443.25 cents a bushel). CENTS = 0.01 while such a chart
  // renders: every price it prints is in dollars, to the quarter cent ($4.4325), as the quote above it. The lines and the
  // indicators stay as they are (a ratio of two prices doesn't change).
  let CENTS = 1;
  function usd(v, d) {
    if (!fin(v)) return '—';
    if (UNIT) return (v < 0 ? '−' : '') + UNIT.sym + uNum(Math.abs(v)) + UNIT.suf;
    if (LOCAL) { const a = Math.abs(v); if (d == null) d = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4; return (v < 0 ? '−' : '') + LOCAL.sym + num(a, d); }
    if (CENTS !== 1) return usdRaw(v * CENTS, d == null ? 4 : Math.max(d, 4));
    return usdRaw(v, d);
  }
  const pct = (v, d = 1) => !fin(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d) + '%';
  function vol(v) {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    return a >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : String(Math.round(v));
  }
  const fDate = d => { if (!d) return '—'; const [y, m, dd] = String(d).split('-'); return `${MON[+m - 1]} ${+dd}, ${y}`; };
  const fShort = d => { if (!d) return '—'; const [y, m, dd] = String(d).split('-'); return `${MON[+m - 1]} ${+dd} '${y.slice(2)}`; };
  const fMonth = m => { if (!m) return '—'; const [y, mm] = String(m).split('-'); return `${MON[+mm - 1]} ${y}`; };
  const mult = v => fin(v) ? (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + '×' : '—';

  // ------------------------------------------------------------------ CPI (real data)
  const CPI_KEY = 'valuatio.cpi.v2', CPI_TTL = 6 * 3600 * 1000;
  function setCpi(series, meta) {
    TA.cpiMap = new Map(); TA.cpiEst = new Set();
    for (const o of series) { const m = String(o.date).slice(0, 7); TA.cpiMap.set(m, +o.value); if (o.est) TA.cpiEst.add(m); }
    TA.cpiFirst = series[0].date.slice(0, 7); TA.cpiLast = series[series.length - 1].date.slice(0, 7);
    state.ta.cpiSeries = series;
    state.ta.cpiMeta = Object.assign({}, meta, { loadedAt: Date.now(), latest: TA.cpiLast, latestValue: TA.cpiMap.get(TA.cpiLast) });
  }
  function nextMonth(m) { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; }
  function fillMonthly(pairs) {          // [[YYYY-MM, v]] sorted, actual only -> every month, holes geometric
    const out = [], est = [];
    for (let i = 0; i < pairs.length; i++) {
      const [m, v] = pairs[i];
      if (i) {
        const [pm, pv] = pairs[i - 1];
        const gap = []; let x = nextMonth(pm);
        while (x < m && gap.length < 24) { gap.push(x); x = nextMonth(x); }
        gap.forEach((g, j) => { const gv = Math.exp(Math.log(pv) + (Math.log(v) - Math.log(pv)) * (j + 1) / (gap.length + 1)); out.push({ date: g + '-01', value: +gv.toFixed(3), est: true }); est.push(g); });
      }
      out.push({ date: m + '-01', value: v });
    }
    return { out, est };
  }
  function fromAnalytics(d) {
    if (!d || !Array.isArray(d.obs) || d.obs.length < 24) return null;
    const estM = new Map((d.estimated || []).map(e => [e.month, e.why || 'estimated']));
    const series = d.obs.filter(r => Array.isArray(r) && fin(+r[1]) && +r[1] > 0).map(([m, v]) => estM.has(m) ? { date: m + '-01', value: +v, est: true } : { date: m + '-01', value: +v });
    return { series, meta: { source: 'analytics', label: 'CPI-U (all items, U.S. city average, not seasonally adjusted)', short: 'CPI-U, BLS',
      id: d.id || 'CUUR0000SA0', sa: false, estimated: [...estM.entries()].map(([m, why]) => ({ month: m, why })), fetchedAt: d.fetchedAt || null } };
  }
  function fromBookFred(d) {
    const obs = (d && (d.observations || d.obs)) || [];
    const pairs = [];
    for (const o of obs) {
      const date = Array.isArray(o) ? o[0] : o.date, v = +(Array.isArray(o) ? o[1] : o.value);
      if (date && fin(v) && v > 0) pairs.push([String(date).slice(0, 7), v]);
    }
    pairs.sort((a, b) => a[0] < b[0] ? -1 : 1);
    if (pairs.length < 24) return null;
    const { out, est } = fillMonthly(pairs);
    return { series: out, meta: { source: 'book-fred', label: 'CPI-U, seasonally adjusted (FRED CPIAUCSL, the books\' macro file)', short: 'CPI-U SA, FRED',
      id: 'CPIAUCSL', sa: true, estimated: est.map(m => ({ month: m, why: 'Not published (e.g. October 2025, federal funding lapse) - geometric mean of the neighbouring months' })), fetchedAt: d.fetched_at || null } };
  }
  async function taLoadCpi(force) {
    if (!force && state.ta.cpiSeries && state.ta.cpiMeta && !state.ta.cpiMeta.error && TA.cpiMap &&
        Date.now() - (state.ta.cpiMeta.loadedAt || 0) < CPI_TTL) return state.ta.cpiSeries;
    if (TA.cpiInflight) return TA.cpiInflight;
    TA.cpiInflight = (async () => {
      if (!force) {
        try {
          const c = JSON.parse(localStorage.getItem(CPI_KEY) || 'null');
          if (c && Date.now() - c.at < CPI_TTL && Array.isArray(c.series) && c.series.length > 24) { setCpi(c.series, c.meta); return c.series; }
        } catch (e) {}
      }
      let got = null;
      try { const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/macro/cpi.json`, { cache: 'no-cache' }); if (r.ok) got = fromAnalytics(await r.json()); } catch (e) {}
      if (!got) { try { const r = await fetch(`${RAW()}/TRAPP2/main/data/macro/CPIAUCSL.json`, { cache: 'no-cache' }); if (r.ok) got = fromBookFred(await r.json()); } catch (e) {} }
      if (!got) {
        state.ta.cpiMeta = { error: 'CPI unavailable - TRAPP2-ANALYTICS data/macro/cpi.json and TRAPP2 data/macro/CPIAUCSL.json could not be read', loadedAt: Date.now() };
        return null;
      }
      setCpi(got.series, got.meta);
      try { localStorage.setItem(CPI_KEY, JSON.stringify({ at: Date.now(), series: got.series, meta: got.meta })); localStorage.removeItem('valuatio.cpi.v1'); } catch (e) {}
      return got.series;
    })().finally(() => { TA.cpiInflight = null; });
    return TA.cpiInflight;
  }
  // The month's index (BLS calculator method). A date after the latest published month uses the latest (factor 1).
  function taCpiAt(date) {
    if (!TA.cpiMap || !date) return null;
    const m = String(date).slice(0, 7);
    if (m > TA.cpiLast) return TA.cpiMap.get(TA.cpiLast);
    if (m < TA.cpiFirst) return null;
    return TA.cpiMap.get(m) ?? null;
  }
  function cpiFactor(date) {
    const at = taCpiAt(date), last = TA.cpiMap && TA.cpiMap.get(TA.cpiLast);
    return at && last ? last / at : null;
  }
  function taRealValueAt(date, nominal) { const f = cpiFactor(date); return f != null && fin(nominal) ? nominal * f : null; }

  // ------------------------------------------------------------------ volume + EPS + book
  function bookHint(t) {
    try { const c = window.patternsState && window.patternsState.current; const b = c && c.tickers && c.tickers[t] && c.tickers[t].b; if (b) return String(b).replace(/-main$/, ''); } catch (e) {}
    return TA.book.get(t) || null;
  }
  function loadVolume(t) {
    if (TA.volP.has(t)) return TA.volP.get(t);
    const p = (async () => {
      const hint = bookHint(t);
      const order = hint ? [hint, ...BOOKS.filter(b => b !== hint)] : BOOKS;
      for (const [b, dir] of [...order.map(b => [b, 'history']), ...BOOKS.filter(b => b !== 'TRAPP2-1').map(b => [b, 'archive/history'])]) {   // z374: + the books' archives (z373)
        try {
          const r = await fetch(`${RAW()}/${b}/main/data/${dir}/${encodeURIComponent(t)}.json`, { cache: 'no-cache' });
          if (!r.ok) continue;
          let j = await r.json();
          if (!Array.isArray(j)) j = j && (j[t] || j.history || j.prices);
          if (!Array.isArray(j)) continue;
          const m = new Map();
          for (const x of j) {
            const d = String((x && (x.date || x.d)) || '').slice(0, 10), v = +(x && (x.volume != null ? x.volume : x.v));
            if (d.length === 10 && fin(v) && v > 0) m.set(d, v);
          }
          if (dir === 'history') TA.book.set(t, b);
          TA.vol.set(t, m);
          return m;
        } catch (e) {}
      }
      TA.vol.set(t, new Map());
      return TA.vol.get(t);
    })();
    TA.volP.set(t, p);
    return p;
  }
  function loadEps(t) {
    if (TA.epsP.has(t)) return TA.epsP.get(t);
    const p = (async () => {
      try {
        const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/fin/${encodeURIComponent(t)}.json`, { cache: 'no-cache' });
        if (!r.ok) { TA.eps.set(t, { absent: r.status === 404 }); return TA.eps.get(t); }
        const d = await r.json();
        TA.eps.set(t, { eps: d && d.eps && Array.isArray(d.eps.ttm) ? d.eps : null, currency: d && d.currency, updated: d && d.updated });
      } catch (e) { TA.eps.set(t, { error: true }); }
      return TA.eps.get(t);
    })();
    TA.epsP.set(t, p);
    return p;
  }

  // ------------------------------------------------------------------ series + indicators
  function prep(T) {
    const src = (state.ta.histCache && state.ta.histCache[T]) || [];
    if (TA.prep && TA.prep.T === T && TA.prep.src === src && TA.prep.n0 === src.length) return mergeVol(TA.prep);
    const rows = [];
    for (const p of src) {
      const d = String(p.date || '').slice(0, 10), c = +(p.price != null ? p.price : p.close);
      if (d.length === 10 && fin(c) && c > 0) rows.push([d, c, fin(+p.volume) && +p.volume > 0 ? +p.volume : 0]);
    }
    rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    const dates = [], closes = [], vols = [];
    for (const r of rows) {
      if (dates.length && dates[dates.length - 1] === r[0]) { closes[closes.length - 1] = r[1]; vols[vols.length - 1] = r[2] || vols[vols.length - 1]; continue; }
      dates.push(r[0]); closes.push(r[1]); vols.push(r[2]);
    }
    const idx = new Map(dates.map((d, k) => [d, k]));
    TA.prep = { T, src, n0: src.length, n: dates.length, dates, closes, vols, idx, cache: {}, volMerged: null };
    return mergeVol(TA.prep);
  }
  function mergeVol(P) {
    const m = TA.vol.get(P.T);
    if (m && P.volMerged !== m) {
      for (let k = 0; k < P.n; k++) if (!P.vols[k]) P.vols[k] = m.get(P.dates[k]) || 0;
      P.volMerged = m; delete P.cache.vavg50;
    }
    return P;
  }
  function sma(a, n) {
    const o = new Array(a.length).fill(null); let s = 0;
    for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; }
    return o;
  }
  function boll(a, n, k) {
    const mid = sma(a, n), up = new Array(a.length).fill(null), lo = new Array(a.length).fill(null);
    for (let i = n - 1; i < a.length; i++) {
      let ss = 0; for (let j = i - n + 1; j <= i; j++) ss += (a[j] - mid[i]) ** 2;
      const sd = Math.sqrt(ss / n); up[i] = mid[i] + k * sd; lo[i] = mid[i] - k * sd;
    }
    return { mid, up, lo };
  }
  function rsi(a, n) {
    const o = new Array(a.length).fill(null);
    if (a.length <= n) return o;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const ch = a[i] - a[i - 1]; if (ch >= 0) g += ch; else l -= ch; }
    g /= n; l /= n;
    const val = () => l === 0 ? 100 : 100 - 100 / (1 + g / l);
    o[n] = val();
    for (let i = n + 1; i < a.length; i++) {
      const ch = a[i] - a[i - 1];
      g = (g * (n - 1) + (ch > 0 ? ch : 0)) / n; l = (l * (n - 1) + (ch < 0 ? -ch : 0)) / n; o[i] = val();
    }
    return o;
  }
  function ind(P, key) {
    if (P.cache[key]) return P.cache[key];
    let v;
    if (key === 'sma50') v = sma(P.closes, 50);
    else if (key === 'sma100') v = sma(P.closes, 100);
    else if (key === 'sma150') v = sma(P.closes, 150);
    else if (key === 'sma200') v = sma(P.closes, 200);
    else if (key === 'bb') v = boll(P.closes, 20, 2);
    else if (key === 'rsi') v = rsi(P.closes, 14);
    else if (key === 'vavg50') v = sma(P.vols.map(x => x || 0), 50);
    P.cache[key] = v;
    return v;
  }
  function peSeries(P, eps) {
    const key = 'pe:' + (eps && eps.ttm ? eps.ttm.length + ':' + (eps.ttm[eps.ttm.length - 1] || [])[0] : 'none');
    if (P.cache.peKey === key) return P.cache.pe;
    const rows = (eps.ttm || []).filter(r => Array.isArray(r) && r[0] && r[1] && fin(+r[2]))
      .slice().sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : 1);
    const tl = []; let bestEnd = '';
    for (const r of rows) if (r[0] >= bestEnd) { bestEnd = r[0]; tl.push({ from: r[1], end: r[0], eps: +r[2], how: r[3] }); }
    const pe = new Array(P.n).fill(null), at = new Array(P.n).fill(null);
    let j = -1;
    for (let k = 0; k < P.n; k++) {
      const d = P.dates[k];
      while (j + 1 < tl.length && tl[j + 1].from <= d) j++;
      if (j >= 0) { at[k] = tl[j]; if (tl[j].eps > 0) pe[k] = P.closes[k] / tl[j].eps; }
    }
    const vals = pe.filter(v => v != null && v > 0).sort((a, b) => a - b);
    const q = f => vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.round(f * (vals.length - 1))))] : null;
    const first = pe.findIndex(v => v != null);
    const out = { pe, at, tl, n: vals.length, p10: q(0.1), p25: q(0.25), p50: q(0.5), p75: q(0.75), p95: q(0.95), vals, since: first >= 0 ? P.dates[first] : null };
    P.cache.peKey = key; P.cache.pe = out;
    return out;
  }
  const rankIn = (sorted, v) => { if (!sorted.length || !fin(v)) return null; let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; } return Math.round(lo / sorted.length * 100); };

  // ------------------------------------------------------------------ z227: UNITS (the master switch, numeraire.js)
  // With the UNITS pill on, every price on this chart is in the unit ON ITS OWN DAY: a close (its listing currency -> USD at
  // that day's FX rate) x the unit's units-per-dollar that day (the unit's last close on / before it). The indicators -
  // moving averages, Bollinger, RSI, VWAP, the trend-template score - run on that unit series (a 50-day average of
  // gold-priced closes, not a dollar average converted afterwards). P/E and volume don't change (a ratio, a share count).
  // I/A steps aside (a dollar measure). Anchors (Fibonacci, trendline) stay stored in the listing's price, so switching
  // back and forth never moves them.
  function unitCtx(P) {
    const N = window.Numeraire;
    if (!N || typeof N.active !== 'function' || !N.active() || typeof N.u !== 'function' || typeof N.listingUsd !== 'function') return null;
    const d = N.unit && N.unit(); if (!d) return null;
    const lu = N.listingUsd(P.T), loaded = N.loaded() && lu.ready;
    const pend = [];
    if (!N.loaded()) pend.push(N.ready());
    if (!lu.ready && lu.pending) pend.push(lu.pending);
    const key = N.code() + '|' + N.serLen() + '|' + N.uNow() + '|' + (lu.ready ? 1 : 0);
    let c = P.cache.unit;
    if (!c || c.key !== key) {
      const uk = new Array(P.n).fill(null), nat = new Array(P.n).fill(null), fill = new Array(P.n).fill(null);
      let f0 = -1;
      if (loaded) {
        for (let k = 0; k < P.n; k++) {
          const u = N.u(P.dates[k]), x = lu.at(P.dates[k]);
          if (u != null && x != null && isFinite(u * x) && u * x > 0) { uk[k] = u * x; nat[k] = P.closes[k] * uk[k]; if (f0 < 0) f0 = k; }
        }
        // the run the indicators use: from the first priced day; a hole (no unit close for 10+ days) carries the last value
        if (f0 >= 0) { let last = nat[f0]; for (let k = f0; k < P.n; k++) { if (nat[k] != null) last = nat[k]; fill[k] = last; } }
      }
      c = P.cache.unit = { key, uk, nat, fill, f0, ind: {} };
    }
    const sym = d.symbol || '', suf = d.suffix || '';
    return Object.assign({ N, d, loaded, pend, sym, suf, label: N.label(), short: N.short(), lu }, c);
  }
  // an indicator on the unit series (padded with nulls before its first priced day)
  function indU(P, U, key) {
    if (U.ind[key]) return U.ind[key];
    const f0 = U.f0, seg = f0 >= 0 ? U.fill.slice(f0) : [];
    const pad = a => (f0 > 0 ? new Array(f0).fill(null).concat(a) : f0 < 0 ? new Array(P.n).fill(null) : a);
    let v;
    if (/^sma\d+$/.test(key)) v = pad(sma(seg, +key.slice(3)));
    else if (key === 'bb') { const b = boll(seg, 20, 2); v = { mid: pad(b.mid), up: pad(b.up), lo: pad(b.lo) }; }
    else if (key === 'rsi') v = pad(rsi(seg, 14));
    U.ind[key] = v;
    return v;
  }

  // ------------------------------------------------------------------ scales + ticks
  function nice(x, round) {
    const e = Math.floor(Math.log10(x)), f = x / 10 ** e;
    const nf = round ? (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) : (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10);
    return nf * 10 ** e;
  }
  function linTicks(lo, hi, n) {
    if (!(hi > lo)) return { ticks: [lo], step: null };
    const step = nice((hi - lo) / Math.max(1, n), true), out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
    return { ticks: out, step };
  }
  function logTicks(lo, hi, n) {
    const out = [];
    for (const ms of [[1], [1, 5], [1, 2, 5], [1, 1.5, 2, 3, 5, 7]]) {
      out.length = 0;
      for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of ms) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
      if (out.length >= Math.min(3, n)) break;
    }
    if (out.length < 2) return linTicks(lo, hi, n);
    while (out.length > n + 2) { for (let i = out.length - 2; i > 0; i -= 2) out.splice(i, 1); }
    return { ticks: out.slice(), step: null };
  }
  function axisLabel(v, mode, step) {
    if (mode === 'pct') { const d = step != null && step < 1 ? 1 : 0; return (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d) + '%'; }
    const a = Math.abs(v);
    if (UNIT) {                       // z227: the axis / tags carry the number (and a one-character symbol); the caption names the unit
      if (a >= 1e5) return (v < 0 ? '−' : '') + UNIT.sym + uNum(a, true);
      const d = step != null ? Math.max(0, Math.min(8, -Math.floor(Math.log10(step) + 1e-9))) : (a >= 100 ? 0 : a >= 1 ? 2 : 4);
      return (v < 0 ? '−' : '') + UNIT.sym + num(a, Math.min(d, a >= 1000 ? 0 : 8));
    }
    if (CENTS !== 1) {                // z365: cents on the axis, dollars on the label - two to four decimals as the step needs
      const w = v * CENTS, st = step != null ? step * CENTS : null;
      let dd = 4; if (st != null) for (dd = 2; dd < 4 && Math.abs(Math.round(st * 10 ** dd) - st * 10 ** dd) > 1e-6; dd++);   // $0.0025 steps: 4
      return (w < 0 ? '−$' : '$') + num(Math.abs(w), dd);
    }
    if (a >= 1e5) return '$' + num(v / 1e3, 0) + 'K';
    const d = step != null ? Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9))) : (a >= 100 ? 0 : a >= 1 ? 2 : 3);
    return '$' + num(v, Math.min(d, a >= 1000 ? 0 : 4));
  }
  // the resolution a value tag shows: cents above $1; in a UNIT below 1, four significant digits (0.04050 oz, ₿0.001790)
  function tagStep(v) {
    const a = Math.abs(v);
    if (a >= 1000) return 1;
    if (a >= 1) return 0.01;
    return UNIT && a > 0 ? 10 ** (Math.floor(Math.log10(a)) - 3) : 0.001;
  }
  function xTicks(P, i0, i1, X, minGap) {
    const days = (Date.parse(P.dates[i1]) - Date.parse(P.dates[i0])) / 864e5;
    const unit = days > 365 * 7 ? 'y2' : days > 365 * 2.2 ? 'y' : days > 300 ? 'q' : days > 75 ? 'm' : 'w';
    const out = []; let prev = null, lastX = -1e9;
    for (let k = i0; k <= i1; k++) {
      const d = P.dates[k], y = +d.slice(0, 4), m = +d.slice(5, 7);
      const key = unit === 'y2' ? Math.floor(y / 2) : unit === 'y' ? y : unit === 'q' ? y * 4 + Math.floor((m - 1) / 3) : unit === 'm' ? y * 12 + m : Math.floor((Date.parse(d) / 864e5 + 3) / 7);
      if (key === prev) continue;
      const first = prev === null; prev = key;
      if (first && k === i0 && unit !== 'w') continue;               // the window's first partial period
      const x = X(k);
      if (x - lastX < minGap) continue;
      const lab = unit === 'y2' || unit === 'y' ? String(y) : unit === 'q' || unit === 'm' ? (m === 1 ? String(y) : MON[m - 1]) : `${MON[m - 1]} ${+d.slice(8, 10)}`;
      out.push({ k, x, lab, major: unit !== 'w' && m === 1 });
      lastX = x;
    }
    return out;
  }
  // value tags on the right edge: [{y, text, color, prio}] -> pushed apart inside [top, bottom]
  function placeTags(tags, top, bottom, h) {
    const t = tags.filter(x => fin(x.y)).sort((a, b) => (a.prio || 9) - (b.prio || 9));
    const maxN = Math.max(1, Math.floor((bottom - top) / (h + 1)));
    const keep = t.slice(0, maxN).sort((a, b) => a.y - b.y);
    for (const g of keep) g.ty = Math.max(top + h / 2, Math.min(bottom - h / 2, g.y));
    for (let i = 1; i < keep.length; i++) if (keep[i].ty - keep[i - 1].ty < h + 1) keep[i].ty = keep[i - 1].ty + h + 1;
    for (let i = keep.length - 1; i >= 0; i--) {
      const lim = i === keep.length - 1 ? bottom - h / 2 : keep[i + 1].ty - h - 1;
      if (keep[i].ty > lim) keep[i].ty = lim;
    }
    return keep;
  }
  function tagSvg(g, x, w, h, fs) {
    const lead = Math.abs(g.ty - g.y) > 2 ? `<line x1="${x - 5}" y1="${g.y.toFixed(1)}" x2="${x}" y2="${g.ty.toFixed(1)}" stroke="${g.color}" stroke-width="1" opacity="0.7"/>` : '';
    return lead + `<rect x="${x}" y="${(g.ty - h / 2).toFixed(1)}" width="${w}" height="${h}" rx="2.5" fill="${g.color}"${g.dim ? ' opacity="0.85"' : ''}/>` +
      `<text x="${x + 4}" y="${(g.ty + fs * 0.36).toFixed(1)}" font-size="${fs}" font-family="var(--mono)" font-weight="700" fill="${C.bg}">${esc(g.text)}</text>`;
  }
  const pathOf = (pts) => { let d = '', pen = false; for (const p of pts) { if (!p || !fin(p[1])) { pen = false; continue; } d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); pen = true; } return d; };

  // ------------------------------------------------------------------ DOM
  function injectCss() {
    if ($('#ta2-css')) return;
    const s = document.createElement('style'); s.id = 'ta2-css';
    s.textContent = `
.ta-chart-section{position:relative}
#ta2-wrap{position:relative;width:100%;touch-action:pan-y}
#ta-chart-svg{width:100%;height:auto;display:block;user-select:none;-webkit-user-select:none}
#ta2-hint{font-family:var(--mono);font-size:11px;color:var(--ink-dim);margin:0 2px 8px;display:flex;flex-wrap:wrap;gap:6px 14px;min-height:0}
#ta2-hint:empty{display:none}
#ta2-hint .h{display:inline-flex;gap:6px;align-items:baseline;padding:4px 8px;border:1px solid var(--rule);border-radius:4px;background:var(--bg-elev)}
#ta2-hint .h b{color:var(--amber);font-weight:700}
#ta2-hint .h.warn{border-color:var(--neg);color:var(--ink)}
#ta-chart-legend.ta2-legend{display:flex;flex-wrap:wrap;gap:4px 14px;padding:0 2px 8px;font-family:var(--mono);font-size:11px;color:var(--ink-dim)}
.ta2-chip{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.ta2-chip i{width:10px;height:3px;border-radius:2px;display:inline-block}
.ta2-chip i.dash{background-image:linear-gradient(90deg,currentColor 50%,transparent 50%)!important;background-size:5px 3px}
.ta2-chip b{color:var(--ink);font-weight:600}
.ta2-chip .lbl{color:var(--ink-faint)}
#ta2-tip{position:absolute;pointer-events:none;display:none;z-index:5;min-width:190px;max-width:260px;background:var(--bg-card);border:1px solid var(--amber);border-radius:5px;padding:7px 9px;font-family:var(--mono);font-size:11px;color:var(--ink);box-shadow:0 6px 18px rgba(0,0,0,.35)}
#ta2-tip .d{color:var(--ink-dim);font-size:10.5px;margin-bottom:2px}
#ta2-tip .p{font-size:14px;font-weight:700;margin-bottom:4px}
#ta2-tip .r{display:flex;justify-content:space-between;gap:10px;line-height:1.55}
#ta2-tip .r span:first-child{color:var(--ink-faint)}
#ta2-tip .r span:last-child{font-weight:600;text-align:right}
#ta2-tip .n{color:var(--ink-faint);font-size:10px;line-height:1.4;margin-top:4px;white-space:normal}
#ta2-read{margin:10px 2px 0;padding:10px 12px;border:1px solid var(--rule);border-radius:4px;background:var(--bg-elev);font-size:12.5px;line-height:1.55;color:var(--ink)}
#ta2-read:empty{display:none}
#ta2-read h4{margin:0 0 6px;font-family:var(--mono);font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-dim);font-weight:600}
#ta2-read ul{margin:0;padding:0;list-style:none;display:grid;gap:5px}
#ta2-read li{display:grid;grid-template-columns:86px 1fr;gap:10px;align-items:baseline}
#ta2-read li .k{font-family:var(--mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-faint)}
#ta2-read li .k i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:0}
#ta2-read .fine{margin-top:8px;font-family:var(--mono);font-size:10px;color:var(--ink-faint);line-height:1.5}
#ta2-read .up{color:var(--pos)} #ta2-read .dn{color:var(--neg)} #ta2-read b{font-weight:700}
@media (max-width:560px){#ta2-read li{grid-template-columns:1fr;gap:1px}#ta-chart-legend.ta2-legend{font-size:10.5px;gap:3px 10px}}
`;
    document.head.appendChild(s);
  }
  function ensureDom() {
    injectCss();
    const svg = $('#ta-chart-svg');
    if (!svg) return null;
    const section = svg.closest('.ta-chart-section') || svg.parentNode;
    let wrap = $('#ta2-wrap');
    if (!wrap) {
      wrap = document.createElement('div'); wrap.id = 'ta2-wrap';
      svg.parentNode.insertBefore(wrap, svg); wrap.appendChild(svg);
      svg.removeAttribute('preserveAspectRatio');
      svg.style.cssText = 'width:100%;height:auto;display:block';
      const tip = document.createElement('div'); tip.id = 'ta2-tip'; wrap.appendChild(tip);
    }
    let hint = $('#ta2-hint');
    if (!hint) { hint = document.createElement('div'); hint.id = 'ta2-hint'; section.insertBefore(hint, section.firstChild); }
    const legend = $('#ta-chart-legend');
    if (legend && !legend.classList.contains('ta2-legend')) { legend.classList.add('ta2-legend'); section.insertBefore(legend, wrap); }
    let read = $('#ta2-read');
    if (!read) { read = document.createElement('div'); read.id = 'ta2-read'; section.appendChild(read); }
    if (!TA.ro && typeof ResizeObserver !== 'undefined') {
      TA.ro = new ResizeObserver(() => {
        const w = chartWidth();
        if (w > 0 && Math.abs(w - TA.lastW) >= 8) { clearTimeout(TA.roT); TA.roT = setTimeout(() => { if (state.ta.primary) taRenderChart(); }, 120); }
      });
      TA.ro.observe(section);
    }
    return { svg, section, wrap, hint, legend, read, tip: $('#ta2-tip') };
  }
  function chartWidth() { const w = $('#ta2-wrap'); return w ? Math.round(w.getBoundingClientRect().width) : 0; }
  function scheduleRender() { clearTimeout(TA.renderT); TA.renderT = setTimeout(() => { try { taRenderChart(); } catch (e) { console.warn('[tachart]', e); } }, 40); }

  // ------------------------------------------------------------------ the chart
  function taRenderChart() {
    const dom = ensureDom();
    if (!dom) return;
    const st = state.ta, T = st.primary, tools = st.activeTools || new Set(), mode = st.displayMode || 'price';
    const { svg, hint, legend, read, tip } = dom;
    tip.style.display = 'none';
    const P = prep(T);
    const vis = taFilterRange(st.histCache[T] || [], st.range);
    const hints = [];
    if (!P.n || vis.length < 2) {
      svg.setAttribute('viewBox', '0 0 800 120');
      svg.innerHTML = `<text x="400" y="64" text-anchor="middle" fill="${C.faint}" font-family="var(--mono)" font-size="13">No price history for ${esc(T)}</text>`;
      legend.innerHTML = ''; read.innerHTML = ''; hint.innerHTML = '';
      return;
    }
    let i0 = P.idx.get(String(vis[0].date).slice(0, 10)), i1 = P.idx.get(String(vis[vis.length - 1].date).slice(0, 10));
    if (i0 == null || i1 == null || i1 - i0 < 1) { i0 = Math.max(0, P.n - vis.length); i1 = P.n - 1; }

    // async inputs this view needs (each re-renders when it lands)
    const needVol = tools.has('volume') || tools.has('vwap');
    if (needVol && !TA.vol.has(T)) loadVolume(T).then(scheduleRender);
    if (tools.has('pe') && !TA.eps.has(T)) loadEps(T).then(scheduleRender);
    const needCpi = mode === 'real' || tools.has('infl');
    if (needCpi && !TA.cpiMap && !(st.cpiMeta && st.cpiMeta.error)) taLoadCpi().then(scheduleRender);
    const PO = window.PatternsOverlay, patOn = tools.has('patterns') && !!PO;
    if (patOn) PO.ensure(T).then(ok => { if (ok) scheduleRender(); });

    // ---- z227: the UNITS switch - the series in the unit, day by day (null = USD)
    const U = unitCtx(P);
    UNIT = U ? { sym: U.sym, suf: U.suf } : null;
    LOCAL = U ? null : localCcy(T);            // z298: no UNITS - a foreign listing's prices in its own currency, said so
    if (LOCAL) hints.push(`<span class="h">Prices in ${esc(LOCAL.code)}, the listing's own currency (the quote above is in US dollars)</span>`);
    CENTS = !U && !LOCAL && typeof usCentsQuote === 'function' && usCentsQuote(T, typeof state !== 'undefined' ? state.stock : null) ? 0.01 : 1;   // z365
    if (CENTS !== 1) hints.push(`<span class="h">Prices in US dollars: the exchange quotes ${esc(T)} in US cents, shown here in dollars as the quote above</span>`);
    try { const sn = window.Symbols && window.Symbols.chartNote ? window.Symbols.chartNote(T, P.dates[i0]) : ''; if (sn) hints.unshift(`<span class="h">${sn}</span>`); } catch (e) {}   // z374: an old ticker's chart says so
    if (U && U.pend.length) Promise.all(U.pend).then(scheduleRender).catch(() => {});
    const nat = U ? U.nat : P.closes;          // what the line and the indicators are in: the unit per bar, or the listing price
    const indN = key => (U ? indU(P, U, key) : ind(P, key));
    if (U) {
      if (!U.loaded) hints.push(`<span class="h">UNITS: loading ${esc(U.label)}'s price history…</span>`);
      else if (U.f0 < 0 || U.f0 > i1) hints.push(`<span class="h warn">UNITS: no ${esc(U.short)} price in this window - nothing to draw in ${esc(U.label)}</span>`);
      else hints.push(`<span class="h">UNITS ${esc(U.short)}: each price in ${esc(U.label)} on its own day (the unit's close that day) · the averages, bands and RSI run on that series · P/E and volume don't change${U.f0 > i0 ? ` · ${esc(U.short)} history starts ${esc(fShort(P.dates[U.f0]))}` : ''}</span>`);
      if (mode === 'real' || tools.has('infl')) hints.push(`<span class="h warn">I/A is a dollar measure - with UNITS on, ${esc(U.label)} is the yardstick, so inflation is off (switch UNITS to USD to use it)</span>`);
    }

    // ---- display transform (raw nominal -> what the axis shows)
    let realOk = U ? false : (mode !== 'real' || !!TA.cpiMap);
    const eff = U ? (mode === 'real' ? 'price' : mode) : realOk ? mode : 'price';
    if (!U && mode === 'real' && realOk && TA.cpiFirst && P.dates[i0].slice(0, 7) < TA.cpiFirst) hints.push(`<span class="h warn">I/A: the CPI record here starts ${esc(fMonth(TA.cpiFirst))} - earlier prices can't be converted and are left out</span>`);
    if (!U && mode === 'real' && !realOk) hints.push(st.cpiMeta && st.cpiMeta.error ? `<span class="h warn">I/A: ${esc(st.cpiMeta.error)}</span>` : '<span class="h">I/A: loading CPI…</span>');
    const kb0 = (() => { for (let k = i0; k <= i1; k++) if (nat[k] != null) return k; return i0; })();
    const base = nat[kb0];
    const facK = new Array(P.n);
    const fac = k => { if (eff !== 'real') return 1; if (facK[k] === undefined) facK[k] = cpiFactor(P.dates[k]); return facK[k]; };
    // tvN: a value in the series' own terms (unit or listing price) -> display; tv: a LISTING price (a close, an anchor) -> display
    const tvN = (k, p) => { if (!fin(p)) return null; if (eff === 'pct') return base ? (p / base - 1) * 100 : null; if (eff === 'real') { const f = fac(k); return f != null ? p * f : null; } return p; };
    const toN = (k, p) => { if (!fin(p)) return null; if (!U) return p; const u = U.uk[k]; return u != null ? p * u : null; };
    const tv = (k, p) => tvN(k, toN(k, p));
    const fromDisp = (k, v) => { const n = eff === 'pct' ? base * (1 + v / 100) : eff === 'real' ? (fac(k) ? v / fac(k) : v) : v; if (!U) return n; const u = U.uk[k]; return u ? n / u : null; };

    // ---- layout (real pixels)
    let W = chartWidth();
    if (!W || W < 200) W = 1100;
    TA.lastW = W;
    const narrow = W < 560;
    const fs = narrow ? 10 : 10.5, tagH = narrow ? 15 : 16, tagW = narrow ? 52 : 62;
    const L = narrow ? 6 : 10, R = narrow ? 58 : 70;
    const plotW = W - L - R;
    const priceH = narrow ? 250 : Math.round(Math.max(280, Math.min(430, W * 0.34)));
    const panes = [{ id: 'price', h: priceH }];
    if (tools.has('volume')) panes.push({ id: 'volume', h: narrow ? 64 : 78 });
    if (tools.has('pe')) panes.push({ id: 'pe', h: narrow ? 92 : 118 });
    if (tools.has('rsi')) panes.push({ id: 'rsi', h: narrow ? 70 : 84 });
    const GAP = 12, TOP = 8, BOT = 24;
    let y = TOP;
    for (const p of panes) { p.top = y; p.bottom = y + p.h; y = p.bottom + GAP; }
    const H = Math.round(panes[panes.length - 1].bottom + BOT);
    const span = Math.max(1, i1 - i0);
    const X = k => L + (k - i0) / span * plotW;
    const pxPerBar = plotW / span;
    const kAt = px => Math.max(i0, Math.min(i1, Math.round(i0 + (px - L) / plotW * span)));
    const parts = [], tagsBy = {};
    const pp = panes[0];
    parts.push(`<defs><clipPath id="ta2-clip-price"><rect x="${L}" y="${pp.top}" width="${plotW}" height="${pp.h}"/></clipPath>` +
      panes.slice(1).map(p => `<clipPath id="ta2-clip-${p.id}"><rect x="${L}" y="${p.top}" width="${plotW}" height="${p.h}"/></clipPath>`).join('') + '</defs>');

    // ---- the price pane's series (display units)
    const cmpT = [...(st.compare || [])];
    if (st._autoCompare && !cmpT.includes(st._autoCompare)) cmpT.push(st._autoCompare);
    const visRange = (arr) => { const o = []; for (let k = i0; k <= i1; k++) o.push(arr[k]); return o; };
    const prim = new Array(P.n).fill(null);
    for (let k = i0; k <= i1; k++) prim[k] = tvN(k, nat[k]);
    const overlays = [];          // {key, name, color, vals (per k, display), dash, width, tagPrio}
    const sm = {};
    const maOn = { 50: tools.has('ma50') && !patOn, 100: tools.has('ma100'), 200: tools.has('ma200') && !patOn };
    for (const n of [50, 100, 200]) if (maOn[n]) { sm[n] = indN('sma' + n); overlays.push({ key: 'ma' + n, name: `MA ${n}`, color: C['ma' + n], src: sm[n], width: 1.4, dash: '5 3', prio: 3 }); }
    let scores = null;
    if (patOn) {
      // z227: in UNITS the template is scored on the unit series (the chart patterns themselves are found on the dollar chart)
      let sc;
      if (U) {
        const f0 = Math.max(0, U.f0), pad = a => (f0 > 0 ? new Array(f0).fill(null).concat(a) : a);
        const r = U.f0 >= 0 ? PO.scores({ T: T + '@' + U.key, n: P.n - f0, dates: P.dates.slice(f0), closes: U.fill.slice(f0) }) : { s50: [], s150: [], s200: [], score: [] };
        sc = { s50: pad(r.s50), s150: pad(r.s150), s200: pad(r.s200), score: pad(r.score) };
      } else sc = PO.scores(P);
      scores = sc.score;
      overlays.push({ key: 's200', name: 'SMA 200', color: C.s200, src: sc.s200, width: 1.3, prio: 3 });
      overlays.push({ key: 's150', name: 'SMA 150', color: C.s150, src: sc.s150, width: 1.1, prio: 4 });
      overlays.push({ key: 's50', name: 'SMA 50', color: C.s50, src: sc.s50, width: 1.1, prio: 3 });
    }
    let bb = null;
    if (tools.has('bb')) { bb = indN('bb'); overlays.push({ key: 'bbu', name: 'BB upper', color: C.bb, src: bb.up, width: 1, dash: '3 3', prio: 6 }, { key: 'bbl', name: 'BB lower', color: C.bb, src: bb.lo, width: 1, dash: '3 3', prio: 6 }); }
    let vwap = null;
    if (tools.has('vwap')) {
      const vs = visRange(P.vols), have = vs.filter(v => v > 0).length;
      if (have >= Math.max(5, vs.length * 0.6)) {
        vwap = new Array(P.n).fill(null); let pv = 0, vv = 0;
        for (let k = i0; k <= i1; k++) { const v = P.vols[k] || 0, c = nat[k]; if (c == null) continue; pv += c * v; vv += v; vwap[k] = vv > 0 ? pv / vv : null; }
        overlays.push({ key: 'vwap', name: 'VWAP', color: C.vwap, src: vwap, width: 1.5, prio: 2 });
      } else if (!TA.vol.has(T)) hints.push('<span class="h">VWAP: loading volume…</span>');
      else hints.push(`<span class="h warn">VWAP needs volume - none for ${esc(T)}</span>`);
    }
    for (const o of overlays) { o.vals = new Array(P.n).fill(null); for (let k = i0; k <= i1; k++) o.vals[k] = o.src[k] != null ? tvN(k, o.src[k]) : null; }
    // compares: aligned to this ticker's bars by date
    const cmps = [];
    cmpT.forEach((ct, i) => {
      const h = (st.histCache && st.histCache[ct]) || [];
      if (!h.length) return;
      const m = new Map();
      for (const p of h) { const d = String(p.date || '').slice(0, 10), c = +(p.price != null ? p.price : p.close); if (d && fin(c) && c > 0) m.set(d, c); }
      // z222: one scale for everything - in $ / log / I/A the compare is REBASED to this ticker's first price in the
      // window ("the same money put into SPY instead"); in % mode both start at 0%. Its own price is in the tooltip.
      // z227: in UNITS the compare is in the unit on each day too (its own listing -> USD -> the unit)
      const clu = U ? U.N.listingUsd(ct) : null;
      if (clu && !clu.ready) { if (clu.pending) clu.pending.then(scheduleRender).catch(() => {}); return; }
      let cb = null, cbd = null, cbN = null;
      const vals = new Array(P.n).fill(null), cN = new Array(P.n).fill(null);
      for (let k = i0; k <= i1; k++) {
        let c = m.get(P.dates[k]); if (c == null) continue;
        if (U) { const u = U.N.u(P.dates[k]), x = clu.at(P.dates[k]); if (u == null || x == null) continue; c = c * x * u; }
        cN[k] = c;
        const cd = eff === 'real' ? (fac(k) ? c * fac(k) : null) : c;
        if (cd == null) continue;
        if (cb == null) { cb = c; cbd = cd; }
        vals[k] = eff === 'pct' ? (cd / cbd - 1) * 100 : prim[kb0] != null ? prim[kb0] * cd / cbd : null;
      }
      if (cb == null) return;
      cmps.push({ t: ct, color: CMP[i % CMP.length], auto: ct === st._autoCompare, vals, cN, base: cb });
    });

    // ---- y range (price pane)
    let lo = Infinity, hi = -Infinity;
    const take = v => { if (fin(v) && (eff !== 'log' || v > 0)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
    for (let k = i0; k <= i1; k++) take(prim[k]);
    for (const o of overlays) for (let k = i0; k <= i1; k++) take(o.vals[k]);
    for (const c of cmps) for (let k = i0; k <= i1; k++) take(c.vals[k]);
    const fibA = st.fibAnchors, trA = st.trendAnchors;
    const anchorDisp = a => { if (!a) return null; const k = P.idx.get(a.date); if (k == null) return null; const pr = a.price != null ? a.price : a.value; return { k, v: tv(k, pr), price: pr }; };
    let fA = null, fB = null;
    if (tools.has('fib') && fibA && fibA.start) { fA = anchorDisp(fibA.start); fB = fibA.end ? anchorDisp(fibA.end) : null; if (fA) take(fA.v); if (fB) take(fB.v); }
    if (!(hi > lo)) { hi = lo * 1.05 + 1; lo = lo * 0.95 - 1; }
    let yLo, yHi, Y, invY, yTicks;
    const pTop = pp.top + 6, pBot = pp.bottom - 4;
    if (eff === 'log') {
      const a = Math.log10(lo), b = Math.log10(hi), pad = (b - a) * 0.05 || 0.02;
      yLo = 10 ** (a - pad); yHi = 10 ** (b + pad);
      const la = Math.log10(yLo), lb = Math.log10(yHi);
      Y = v => fin(v) && v > 0 ? pBot - (Math.log10(v) - la) / (lb - la) * (pBot - pTop) : null;
      invY = py => 10 ** (la + (pBot - py) / (pBot - pTop) * (lb - la));
      yTicks = logTicks(yLo, yHi, narrow ? 4 : 6);
    } else {
      const pad = (hi - lo) * 0.06;
      yLo = lo - pad; yHi = hi + pad;
      if (eff !== 'pct' && yLo < 0 && lo >= 0) yLo = 0;
      Y = v => fin(v) ? pBot - (v - yLo) / (yHi - yLo) * (pBot - pTop) : null;
      invY = py => yLo + (pBot - py) / (pBot - pTop) * (yHi - yLo);
      yTicks = linTicks(yLo, yHi, narrow ? 4 : 6);
    }
    const yPrim = new Array(P.n).fill(null);
    for (let k = i0; k <= i1; k++) yPrim[k] = Y(prim[k]);

    // ---- grid + axes
    const xt = xTicks(P, i0, i1, X, narrow ? 46 : 70);
    const gridTop = pp.top, gridBot = panes[panes.length - 1].bottom;
    for (const t of xt) {
      const hw = t.lab.length * fs * 0.31, tx = Math.max(hw + 1, Math.min(W - hw - 1, t.x));
      parts.push(`<line x1="${t.x.toFixed(1)}" x2="${t.x.toFixed(1)}" y1="${gridTop}" y2="${gridBot}" stroke="${C.grid}" stroke-width="${t.major ? 0.9 : 0.5}" opacity="${t.major ? 0.9 : 0.55}"/>`,
        `<text x="${tx.toFixed(1)}" y="${gridBot + 15}" text-anchor="middle" font-size="${fs}" font-family="var(--mono)" fill="${t.major ? C.dim : C.faint}">${t.lab}</text>`);
    }
    for (const p of panes) parts.push(`<rect x="${L}" y="${p.top}" width="${plotW}" height="${p.h}" fill="none" stroke="${C.grid}" stroke-width="0.8"/>`);
    for (const v of yTicks.ticks) {
      const yy = Y(v); if (yy == null || yy < pp.top || yy > pp.bottom) continue;
      parts.push(`<line x1="${L}" x2="${L + plotW}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${C.grid}" stroke-width="0.6"/>`,
        `<text x="${L + plotW + 6}" y="${(yy + fs * 0.35).toFixed(1)}" font-size="${fs}" font-family="var(--mono)" fill="${C.faint}">${axisLabel(v, eff, yTicks.step)}</text>`);
    }
    if (eff === 'pct' && Y(0) != null) parts.push(`<line x1="${L}" x2="${L + plotW}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="${C.dim}" stroke-width="0.8" stroke-dasharray="2 3"/>`);
    // corner caption: what the axis is in
    const cap = U ? (eff === 'pct' ? `% change in ${U.short} from ${fDate(P.dates[kb0])}` : eff === 'log' ? `log scale (${U.label})` : `price in ${U.label}`)
      : eff === 'real' ? `${fMonth(TA.cpiLast)} dollars (${(st.cpiMeta && st.cpiMeta.short) || 'CPI'})` : eff === 'pct' ? `% change from ${fDate(P.dates[i0])}` : eff === 'log' ? 'log scale ($)' : 'price ($)';
    parts.push(`<text x="${L + 6}" y="${pp.top + 14}" font-size="${fs}" font-family="var(--mono)" fill="${C.faint}">${esc(cap)}</text>`);

    // ---- price pane body (clipped)
    const body = [];
    // Fibonacci bands sit behind the lines
    let fibInfo = null;
    if (fA && fB) {
      const vA = fA.v, vB = fB.v, dv = vB - vA;
      const lv = FIB_RET.map(r => ({ r, v: vB - r * dv, ext: false })).concat(FIB_EXT.map(e => ({ r: e, v: vA + e * dv, ext: true })));
      const xs = Math.min(X(fA.k), X(fB.k));
      fibInfo = { vA, vB, dv, lv, xs, kA: fA.k, kB: fB.k, pA: toN(fA.k, fA.price), pB: toN(fB.k, fB.price) };
      const ret = lv.filter(l => !l.ext);
      for (let i = 0; i < ret.length - 1; i++) {
        const y1 = Y(ret[i].v), y2 = Y(ret[i + 1].v); if (y1 == null || y2 == null) continue;
        const gold = ret[i].r === 0.5;
        body.push(`<rect x="${xs.toFixed(1)}" y="${Math.min(y1, y2).toFixed(1)}" width="${(L + plotW - xs).toFixed(1)}" height="${Math.abs(y2 - y1).toFixed(1)}" fill="${gold ? '#e0b04c' : i % 2 ? '#7faaca' : '#b48ead'}" opacity="${gold ? 0.13 : 0.05}"/>`);
      }
    }
    if (bb) {
      const up = [], dn = [];
      for (let k = i0; k <= i1; k++) { const a = bb.up[k], b = bb.lo[k]; if (a == null || b == null) continue; const ya = Y(tvN(k, a)), yb = Y(tvN(k, b)); if (ya == null || yb == null) continue; up.push(X(k).toFixed(1) + ',' + ya.toFixed(1)); dn.push(X(k).toFixed(1) + ',' + yb.toFixed(1)); }
      if (up.length > 1) body.push(`<path d="M${up.join('L')}L${dn.reverse().join('L')}Z" fill="${C.bb}" opacity="0.08"/>`);
    }
    for (const c of cmps) {
      const pts = []; for (let k = i0; k <= i1; k++) pts.push(c.vals[k] == null ? null : [X(k), Y(c.vals[k])]);
      body.push(`<path d="${pathOf(pts)}" fill="none" stroke="${c.color}" stroke-width="1.4" opacity="0.75"${c.auto ? ' stroke-dasharray="5 4"' : ''}/>`);
    }
    for (const o of overlays) {
      const pts = []; for (let k = i0; k <= i1; k++) pts.push(o.vals[k] == null ? null : [X(k), Y(o.vals[k])]);
      body.push(`<path d="${pathOf(pts)}" fill="none" stroke="${o.color}" stroke-width="${o.width}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''} opacity="0.9"/>`);
    }
    // trendline: through the two anchors, projected to the right edge
    let trInfo = null;
    if (tools.has('trendline') && trA && trA.start) {
      const a = anchorDisp(trA.start), b = trA.end ? anchorDisp(trA.end) : null;
      if (a && b && b.k !== a.k) {
        const slope = (b.v - a.v) / (b.k - a.k), kE = i1, vE = a.v + slope * (kE - a.k);
        body.push(`<line x1="${X(a.k).toFixed(1)}" y1="${Y(a.v).toFixed(1)}" x2="${X(kE).toFixed(1)}" y2="${(Y(vE) ?? 0).toFixed(1)}" stroke="${C.trend}" stroke-width="1.2" stroke-dasharray="6 4" opacity="0.8"/>`,
          `<line x1="${X(a.k).toFixed(1)}" y1="${Y(a.v).toFixed(1)}" x2="${X(b.k).toFixed(1)}" y2="${Y(b.v).toFixed(1)}" stroke="${C.trend}" stroke-width="2.2"/>`);
        trInfo = { a, b, slope, vE };
      }
    }
    // the primary line - trend-template colours when Patterns is on
    if (patOn && scores) {
      let cur = null, d = '';
      const flush = () => { if (d) body.push(`<path d="${d}" fill="none" stroke="${cur}" stroke-width="1.9" stroke-linejoin="round"/>`); d = ''; };
      for (let k = i0 + 1; k <= i1; k++) {
        if (yPrim[k - 1] == null || yPrim[k] == null) { flush(); cur = null; continue; }
        const c = PO.scoreColor(scores[k]);
        if (c !== cur || !d) { flush(); cur = c; d = `M${X(k - 1).toFixed(1)},${yPrim[k - 1].toFixed(1)}`; }
        d += `L${X(k).toFixed(1)},${yPrim[k].toFixed(1)}`;
      }
      flush();
      body.push(`<path class="ta-line-primary" d="" style="display:none"/>`);
    } else {
      const pts = []; for (let k = i0; k <= i1; k++) pts.push([X(k), yPrim[k]]);
      body.push(`<path class="ta-line-primary" d="${pathOf(pts)}" fill="none" stroke="${C.price}" stroke-width="2" stroke-linejoin="round"/>`);
    }
    if (patOn) {
      try { body.push(PO.overlay({ T, P, i0, i1, X, Y: (k, p) => Y(tv(k, p)), L, R: L + plotW, top: pp.top, bottom: pp.bottom, fs })); } catch (e) { console.warn('[tachart] patterns overlay', e); }
    }
    // Fibonacci lines + labels (on top)
    if (fibInfo) {
      const labs = [];
      for (const l of fibInfo.lv) {
        const yy = Y(l.v); if (yy == null) continue;
        const col = l.ext ? '#9a7aa0' : l.r === 0 || l.r === 1 ? C.dim : l.r === 0.5 || l.r === 0.618 ? '#e0b04c' : '#7faaca';
        body.push(`<line x1="${fibInfo.xs.toFixed(1)}" x2="${L + plotW}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${col}" stroke-width="${l.r === 0.5 || l.r === 0.618 ? 1.3 : 1}" stroke-dasharray="${l.ext ? '2 3' : l.r === 0 || l.r === 1 ? '' : '4 3'}" opacity="0.9"/>`);
        const name = l.ext ? `${(l.r * 100).toFixed(1)}% target` : l.r === 0 ? 'end (0%)' : l.r === 1 ? 'start (100%)' : `${(l.r * 100).toFixed(1)}% pullback`;
        labs.push({ y: yy, text: `${name} · ${eff === 'pct' ? pct(l.v, 1) : usd(l.v)}`, color: col });
      }
      labs.sort((a, b) => a.y - b.y);
      const lh = fs + 3; let last = -1e9;
      for (const lb of labs) {
        const ly = Math.max(lb.y - 3, last + lh); last = ly;
        if (ly > pp.bottom - 2) break;
        const tx = Math.max(L + 4, Math.min(fibInfo.xs + 4, L + plotW - 170));
        body.push(`<text x="${tx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="${fs - 0.5}" font-family="var(--mono)" fill="${lb.color}" stroke="${C.card}" stroke-width="3" paint-order="stroke">${esc(lb.text)}</text>`);
      }
      body.push(`<line x1="${X(fibInfo.kA).toFixed(1)}" y1="${Y(fibInfo.vA).toFixed(1)}" x2="${X(fibInfo.kB).toFixed(1)}" y2="${Y(fibInfo.vB).toFixed(1)}" stroke="${C.dim}" stroke-width="1" stroke-dasharray="2 3"/>`);
    }
    // anchor markers (fib / trend), including a lone first anchor
    const marker = (a, col) => a ? `<circle cx="${X(a.k).toFixed(1)}" cy="${(Y(a.v) ?? 0).toFixed(1)}" r="5.5" fill="${col}" stroke="${C.card}" stroke-width="2"/>` : '';
    if (tools.has('fib') && fA) body.push(marker(fA, '#e0b04c'), marker(fB, '#e0b04c'));
    if (tools.has('trendline') && trA && trA.start) { const a = anchorDisp(trA.start), b = trA.end ? anchorDisp(trA.end) : null; body.push(marker(a, C.trend), marker(b, C.trend)); }
    parts.push(`<g clip-path="url(#ta2-clip-price)">${body.join('')}</g>`);

    // ---- value tags (price pane)
    const ptags = [];
    const lastIn = arr => { for (let k = i1; k >= i0; k--) if (arr[k] != null) return k; return null; };
    const fmtV = v => eff === 'pct' ? pct(v, Math.abs(v) >= 100 ? 0 : 1) : axisLabel(v, eff === 'log' ? 'price' : eff, tagStep(v));
    ptags.push({ y: yPrim[i1], text: fmtV(prim[i1]), color: patOn && scores ? PO.scoreColor(scores[i1]) : '#e0b04c', prio: 1 });
    for (const c of cmps) { const k = lastIn(c.vals); if (k != null) { const yy = Y(c.vals[k]); if (yy != null && yy >= pp.top && yy <= pp.bottom) ptags.push({ y: yy, text: fmtV(c.vals[k]), color: c.color, prio: 2 }); } }
    for (const o of overlays) { const k = lastIn(o.vals); if (k != null) { const yy = Y(o.vals[k]); if (yy != null && yy >= pp.top && yy <= pp.bottom) ptags.push({ y: yy, text: fmtV(o.vals[k]), color: o.color, prio: o.prio }); } }
    if (trInfo) { const yy = Y(trInfo.vE); if (yy != null && yy >= pp.top && yy <= pp.bottom) ptags.push({ y: yy, text: fmtV(trInfo.vE), color: C.trend, prio: 5 }); }
    tagsBy.price = placeTags(ptags, pp.top, pp.bottom, tagH);
    for (const g of tagsBy.price) parts.push(tagSvg(g, L + plotW + 2, tagW, tagH, fs - 0.5));

    // ---- sub-panes
    const sub = {};
    for (const p of panes.slice(1)) {
      if (p.id === 'volume') sub.volume = paneVolume(p);
      else if (p.id === 'rsi') sub.rsi = paneRsi(p);
      else if (p.id === 'pe') sub.pe = panePe(p);
    }
    function paneTitle(p, html) { parts.push(`<text x="${L + 6}" y="${p.top + 13}" font-size="${fs}" font-family="var(--mono)" fill="${C.dim}" stroke="${C.card}" stroke-width="3" paint-order="stroke">${html}</text>`); }
    function paneVolume(p) {
      const vs = visRange(P.vols), have = vs.filter(v => v > 0);
      if (have.length < Math.max(3, vs.length * 0.3)) {
        paneTitle(p, TA.vol.has(T) ? `Volume · <tspan fill="${C.faint}">no volume data for ${esc(T)}</tspan>` : `Volume · <tspan fill="${C.faint}">loading…</tspan>`);
        return null;
      }
      const sorted = have.slice().sort((a, b) => a - b);
      const vmax = Math.max(sorted[Math.floor(sorted.length * 0.99)] * 1.15, 1);
      const yb = p.bottom - 1, yt = p.top + 16;
      const VY = v => yb - Math.min(1, v / vmax) * (yb - yt);
      const avg = ind(P, 'vavg50');
      const per = Math.max(1, Math.ceil(span / Math.max(40, plotW / 2)));
      let dUp = '', dDn = '';
      const bw = Math.max(1, Math.min(9, pxPerBar * per * 0.72));
      for (let k = i0; k <= i1; k += per) {
        const e = Math.min(i1, k + per - 1); let s = 0, n = 0;
        for (let j = k; j <= e; j++) if (P.vols[j] > 0) { s += P.vols[j]; n++; }
        if (!n) continue;
        const cs = U && nat[e] != null && nat[k > 0 ? k - 1 : k] != null ? nat : P.closes;
        const up = cs[e] >= (k > 0 ? cs[k - 1] : cs[k]);
        const xm = (X(k) + X(e)) / 2, seg = `M${xm.toFixed(1)},${yb}V${VY(s / n).toFixed(1)}`;
        if (up) dUp += seg; else dDn += seg;
      }
      parts.push(`<g clip-path="url(#ta2-clip-volume)"><path d="${dUp}" stroke="${C.up}" stroke-width="${bw.toFixed(1)}" opacity="0.75"/><path d="${dDn}" stroke="${C.down}" stroke-width="${bw.toFixed(1)}" opacity="0.75"/>` +
        `<path d="${pathOf(visRange(avg).map((v, j) => v ? [X(i0 + j), VY(v)] : null))}" fill="none" stroke="${C.dim}" stroke-width="1.1" opacity="0.85"/></g>`);
      const lv = P.vols[i1], la = avg[i1];
      paneTitle(p, `Volume <tspan fill="${C.ink}" font-weight="700">${vol(lv)}</tspan>${la ? ` <tspan fill="${C.faint}">· ${(lv / la).toFixed(1)}× ${narrow ? '50-day avg' : 'its 50-day avg (line)'}</tspan>` : ''}`);
      parts.push(`<text x="${L + plotW + 6}" y="${(yt + fs * 0.35).toFixed(1)}" font-size="${fs}" font-family="var(--mono)" fill="${C.faint}">${vol(vmax)}</text>`);
      return { VY, avg };
    }
    function paneRsi(p) {
      const r = ind(P, 'rsi');
      const yt = p.top + 4, yb = p.bottom - 4, RY = v => yb - v / 100 * (yb - yt);
      parts.push(`<rect x="${L}" y="${RY(100).toFixed(1)}" width="${plotW}" height="${(RY(70) - RY(100)).toFixed(1)}" fill="${C.down}" opacity="0.08"/>`,
        `<rect x="${L}" y="${RY(30).toFixed(1)}" width="${plotW}" height="${(RY(0) - RY(30)).toFixed(1)}" fill="${C.up}" opacity="0.08"/>`);
      for (const lv of [30, 50, 70]) parts.push(`<line x1="${L}" x2="${L + plotW}" y1="${RY(lv).toFixed(1)}" y2="${RY(lv).toFixed(1)}" stroke="${C.faint}" stroke-width="0.6" stroke-dasharray="${lv === 50 ? '1 3' : '3 3'}"/>`,
        `<text x="${L + plotW + 6}" y="${(RY(lv) + fs * 0.35).toFixed(1)}" font-size="${fs}" font-family="var(--mono)" fill="${C.faint}">${lv}</text>`);
      parts.push(`<g clip-path="url(#ta2-clip-rsi)"><path d="${pathOf(visRange(r).map((v, j) => v != null ? [X(i0 + j), RY(v)] : null))}" fill="none" stroke="${C.rsi}" stroke-width="1.3"/></g>`);
      const lr = r[i1];
      if (fin(lr)) {
        const col = lr >= 70 ? '#d97a6c' : lr <= 30 ? '#6cc28a' : C.rsi;
        paneTitle(p, `RSI 14 <tspan fill="${col}" font-weight="700">${lr.toFixed(0)}</tspan> <tspan fill="${C.faint}">${lr >= 70 ? '· overbought' + (narrow ? '' : ' (above 70)') : lr <= 30 ? '· oversold' + (narrow ? '' : ' (below 30)') : '· neutral' + (narrow ? '' : ' (30-70)')}</tspan>`);
        const g = placeTags([{ y: RY(lr), text: lr.toFixed(0), color: col, prio: 1 }], p.top, p.bottom, tagH)[0];
        if (g) parts.push(tagSvg(g, L + plotW + 2, tagW, tagH, fs - 0.5));
      } else paneTitle(p, `RSI 14 <tspan fill="${C.faint}">needs 15+ days</tspan>`);
      return { RY, r };
    }
    function panePe(p) {
      const e = TA.eps.get(T);
      const row = (typeof getStockbookRow === 'function') ? getStockbookRow(T) : null;
      const bookPe = row && fin(+row.pe) && +row.pe > 0 ? +row.pe : null;
      const flat = (msg) => {
        paneTitle(p, msg);
        if (bookPe) {
          const yy = (p.top + p.bottom) / 2 + 6;
          parts.push(`<line x1="${L}" x2="${L + plotW}" y1="${yy}" y2="${yy}" stroke="${C.pe}" stroke-width="1" stroke-dasharray="6 4" opacity="0.8"/>`);
          const g = placeTags([{ y: yy, text: mult(bookPe), color: C.pe, prio: 1 }], p.top, p.bottom, tagH)[0];
          if (g) parts.push(tagSvg(g, L + plotW + 2, tagW, tagH, fs - 0.5));
        }
        return null;
      };
      if (!e) return flat(`P/E <tspan fill="${C.faint}">loading the SEC's EPS history…</tspan>`);
      if (!e.eps) return flat(`P/E${bookPe ? ` <tspan fill="${C.pe}" font-weight="700">${mult(bookPe)}</tspan> <tspan fill="${C.faint}">today (Yahoo) · no SEC EPS history for ${esc(T)} yet${e.absent ? ' (no SEC statements: ETF, fund or foreign filer)' : ' (TRAPP2-ANALYTICS → SEC statements (bulk))'}</tspan>` : ` <tspan fill="${C.faint}">· no earnings history for ${esc(T)} (ETF, fund or no SEC filings)</tspan>`}`);
      const S = peSeries(P, e.eps);
      const lastK = (() => { for (let k = i1; k >= i0; k--) if (S.at[k]) return k; return null; })();
      const curPe = lastK != null ? S.pe[lastK] : null;
      if (bookPe && curPe && (curPe / bookPe > 2 || curPe / bookPe < 0.5)) {
        return flat(`P/E <tspan fill="${C.pe}" font-weight="700">${mult(bookPe)}</tspan> <tspan fill="${C.faint}">today (Yahoo) · the SEC EPS is on another share basis (${mult(curPe)}) - history hidden</tspan>`);
      }
      const vv = []; for (let k = i0; k <= i1; k++) if (S.pe[k] != null) vv.push(S.pe[k]);
      if (!vv.length) return flat(`P/E <tspan fill="${C.faint}">no profit in this window (losses: no P/E) - EPS history from ${esc(fShort(S.since))}</tspan>`);
      const cap = Math.max(S.p95 * 1.15, S.p75 * 1.5);
      let plo = Math.min(...vv, S.p25), phi = Math.min(Math.max(...vv, S.p75), cap);
      const pad = (phi - plo) * 0.08 || 1; plo = Math.max(0, plo - pad); phi += pad;
      const yt = p.top + 18, yb = p.bottom - 4, PY = v => yb - (Math.min(v, phi) - plo) / (phi - plo) * (yb - yt);
      parts.push(`<rect x="${L}" y="${PY(S.p75).toFixed(1)}" width="${plotW}" height="${Math.max(0, PY(S.p25) - PY(S.p75)).toFixed(1)}" fill="${C.pe}" opacity="0.10"/>`,
        `<line x1="${L}" x2="${L + plotW}" y1="${PY(S.p50).toFixed(1)}" y2="${PY(S.p50).toFixed(1)}" stroke="${C.pe}" stroke-width="1" stroke-dasharray="5 4" opacity="0.8"/>`);
      const pt = linTicks(plo, phi, narrow ? 2 : 3);
      for (const v of pt.ticks) { const yy = PY(v); if (yy < yt - 2 || yy > yb + 2) continue; parts.push(`<text x="${L + plotW + 6}" y="${(yy + fs * 0.35).toFixed(1)}" font-size="${fs}" font-family="var(--mono)" fill="${C.faint}">${v.toFixed(0)}×</text>`); }
      // losses: shade the stretches where the trailing EPS was negative
      let ls = null; const lossR = [];
      for (let k = i0; k <= i1 + 1; k++) { const loss = k <= i1 && S.at[k] && S.at[k].eps <= 0; if (loss && ls == null) ls = k; if (!loss && ls != null) { lossR.push([ls, k - 1]); ls = null; } }
      for (const [a, b] of lossR) parts.push(`<rect x="${X(a).toFixed(1)}" y="${yt}" width="${Math.max(1, X(b) - X(a)).toFixed(1)}" height="${yb - yt}" fill="${C.down}" opacity="0.10"/>`);
      parts.push(`<g clip-path="url(#ta2-clip-pe)"><path d="${pathOf(visRange(S.pe).map((v, j) => v != null ? [X(i0 + j), PY(v)] : null))}" fill="none" stroke="${C.pe}" stroke-width="1.6"/></g>`);
      const rk = rankIn(S.vals, curPe);
      const word = rk == null ? '' : rk <= 25 ? 'cheap vs its own history' : rk >= 75 ? 'expensive vs its own history' : 'about normal for it';
      paneTitle(p, narrow ? `P/E <tspan fill="${C.pe}" font-weight="700">${mult(curPe)}</tspan> <tspan fill="${C.faint}">· median ${mult(S.p50)}${rk != null ? (rk <= 25 ? ' · cheap' : rk >= 75 ? ' · expensive' : ' · normal') : ''}</tspan>`
        : `P/E <tspan fill="${C.pe}" font-weight="700">${mult(curPe)}</tspan> <tspan fill="${C.faint}">· median ${mult(S.p50)} since ${esc(String(S.since).slice(0, 4))} (dashed) · middle half shaded${word ? ' · ' + word : ''}</tspan>`);
      if (curPe != null) { const g = placeTags([{ y: PY(curPe), text: mult(curPe), color: C.pe, prio: 1 }], p.top, p.bottom, tagH)[0]; if (g) parts.push(tagSvg(g, L + plotW + 2, tagW, tagH, fs - 0.5)); }
      return { S, PY, curPe, rk, word, bookPe };
    }

    // ---- hover layer + click target
    parts.push(`<g id="ta2-hover" style="display:none;pointer-events:none">` +
      `<line id="ta2-vl" x1="0" x2="0" y1="${gridTop}" y2="${gridBot}" stroke="${C.dim}" stroke-width="0.8" stroke-dasharray="3 3"/>` +
      `<line id="ta2-hl" x1="${L}" x2="${L + plotW}" y1="0" y2="0" stroke="${C.dim}" stroke-width="0.6" stroke-dasharray="3 3"/>` +
      `<circle id="ta2-dot" r="4" fill="#e0b04c" stroke="${C.card}" stroke-width="2"/>` +
      `<circle id="ta2-snap" r="8" fill="none" stroke="#e0b04c" stroke-width="1.6" style="display:none"/>` +
      `<g id="ta2-yl"><rect x="${L + plotW + 1}" y="0" width="${tagW + 2}" height="${tagH}" rx="2.5" fill="${C.dim}"/><text x="${L + plotW + 5}" y="0" font-size="${fs - 0.5}" font-family="var(--mono)" font-weight="700" fill="${C.bg}"></text></g>` +
      `<g id="ta2-xl"><rect x="0" y="${gridBot + 3}" width="96" height="${tagH}" rx="2.5" fill="${C.dim}"/><text x="0" y="${gridBot + 3 + tagH * 0.72}" text-anchor="middle" font-size="${fs - 0.5}" font-family="var(--mono)" font-weight="700" fill="${C.bg}"></text></g>` +
      `</g><rect id="ta2-hit" x="${L}" y="${gridTop}" width="${plotW}" height="${gridBot - gridTop}" fill="transparent" style="cursor:crosshair"/>`);

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = parts.join('');

    const ctx = TA.ctx = { T, P, i0, i1, X, Y, invY, kAt, tv, tvN, toN, fromDisp, eff, mode, W, H, L, plotW, panes, pp, prim, yPrim, overlays, cmps, sub, scores, patOn,
      fibInfo, trInfo, fA, fB, tools, fs, tagH, narrow, pxPerBar, base, realOk, U, nat, kb0, unit: UNIT };
    wire(svg, ctx);
    renderLegend(ctx, null);
    hint.innerHTML = hintHtml(ctx, hints);
    read.innerHTML = readHtml(ctx);
  }

  // ------------------------------------------------------------------ legend (values follow the cursor)
  function legendItems(ctx, k) {
    const { P, T, eff, tools } = ctx;
    UNIT = ctx.unit || null;
    const out = [];
    const same = ctx.U ? ` same ${ctx.U.short} start` : ' same $ start';
    const f = v => eff === 'pct' ? pct(v, 2) : usd(v);
    out.push({ c: ctx.patOn && ctx.scores ? 'linear-gradient(90deg,#d97a6c,#e0b04c,#40d6d6)' : '#e0b04c', n: T, v: f(ctx.prim[k]) + (eff === 'real' ? ` <span class="lbl">(${usd(P.closes[k])} then)</span>` : '') });
    for (const c of ctx.cmps) out.push({ c: c.color, dash: c.auto, n: c.t + (c.auto ? ' (auto)' : '') + (eff === 'pct' ? '' : same), v: f(c.vals[k]) });
    for (const o of ctx.overlays) if (o.key !== 'bbl') out.push({ c: o.color, dash: !!o.dash, n: o.key === 'bbu' ? 'Bollinger 20,2σ' : o.name, v: o.key === 'bbu' ? `${f(o.vals[k])} / ${f((ctx.overlays.find(x => x.key === 'bbl') || {}).vals?.[k])}` : f(o.vals[k]) });
    if (ctx.patOn && ctx.scores) out.push({ c: '#40d6d6', n: 'Trend score', v: ctx.scores[k] == null ? '—' : `${ctx.scores[k]}/9` });
    if (tools.has('volume') && ctx.sub.volume) out.push({ c: '#5b8a72', n: 'Volume', v: vol(P.vols[k]) });
    if (tools.has('pe') && ctx.sub.pe) out.push({ c: C.pe, n: 'P/E', v: mult(ctx.sub.pe.S.pe[k]) });
    if (tools.has('rsi') && ctx.sub.rsi) out.push({ c: C.rsi, n: 'RSI', v: fin(ctx.sub.rsi.r[k]) ? ctx.sub.rsi.r[k].toFixed(0) : '—' });
    if (tools.has('infl') && TA.cpiMap && !ctx.U) { const f2 = cpiFactor(P.dates[k]); out.push({ c: C.ia, n: `$1 that day → today`, v: f2 ? usdRaw(f2, 2) : '—' }); }
    return out;
  }
  function renderLegend(ctx, k) {
    const el = $('#ta-chart-legend'); if (!el) return;
    const kk = k == null ? ctx.i1 : k;
    el.innerHTML = `<span class="ta2-chip"><span class="lbl">${esc(fDate(ctx.P.dates[kk]))}${k == null ? ' (latest)' : ''}</span></span>` +
      legendItems(ctx, kk).map(it => `<span class="ta2-chip"><i${it.dash ? ' class="dash"' : ''} style="background:${it.c};color:${it.c}"></i>${esc(it.n)} <b>${it.v}</b></span>`).join('');
  }

  // ------------------------------------------------------------------ hover tooltip rows
  function tipHtml(ctx, k) {
    const { P, T, eff, tools } = ctx;
    UNIT = ctx.unit || null;
    const d = P.dates[k], px = ctx.nat[k], p0 = ctx.nat[ctx.kb0];
    const rows = [];
    const r = (a, b, col) => rows.push(`<div class="r"><span>${a}</span><span${col ? ` style="color:${col}"` : ''}>${b}</span></div>`);
    let head = usd(px), note = '';
    if (eff === 'real') { head = `${usd(ctx.prim[k])} <span style="font-size:10.5px;color:var(--ink-faint)">in ${esc(fMonth(TA.cpiLast))} $</span>`; r('Price that day', usd(px)); }
    if (eff === 'pct') r('Change from start', pct(ctx.prim[k], 2), ctx.prim[k] >= 0 ? 'var(--pos)' : 'var(--neg)');
    else if (fin(px) && fin(p0)) { const ch = (px / p0 - 1) * 100; r(`vs ${fShort(P.dates[ctx.kb0])}`, pct(ch, 1), ch >= 0 ? 'var(--pos)' : 'var(--neg)'); }
    for (const c of ctx.cmps) { const v = c.vals[k], raw = c.cN[k]; if (v != null) r(esc(c.t) + (eff === 'pct' ? '' : ctx.U ? ` (same ${esc(ctx.U.short)} start)` : ' (same $ start)'), eff === 'pct' ? pct(v, 2) : `${usd(v)} <span style="color:var(--ink-faint);font-weight:400">(price ${usd(raw)})</span>`, c.color); }
    for (const o of ctx.overlays) { if (o.key === 'bbl') continue; const v = o.vals[k]; if (v == null) continue;
      if (o.key === 'bbu') { const lo = ctx.overlays.find(x => x.key === 'bbl').vals[k]; const pb = lo != null ? (ctx.prim[k] - lo) / (v - lo) * 100 : null; r('Bollinger band', `${eff === 'pct' ? pct(lo, 1) : usd(lo)} – ${eff === 'pct' ? pct(v, 1) : usd(v)}`, C.bb); if (fin(pb)) r('&nbsp; position in band', pb.toFixed(0) + '%', pb > 100 ? '#d97a6c' : pb < 0 ? '#6cc28a' : null); continue; }
      const dist = (ctx.prim[k] / v - 1) * 100;
      r(esc(o.name), `${eff === 'pct' ? pct(v, 1) : usd(v)} <span style="color:var(--ink-faint);font-weight:400">(${eff === 'pct' ? '' : pct(dist, 1) + ' away'})</span>`, o.color);
    }
    if (ctx.patOn && ctx.scores && ctx.scores[k] != null) r('Trend-template score', `${ctx.scores[k]} / 9`, window.PatternsOverlay.scoreColor(ctx.scores[k]));
    if (tools.has('volume') && P.vols[k]) { const a = ind(P, 'vavg50')[k]; r('Volume', `${vol(P.vols[k])}${a ? ` · ${(P.vols[k] / a).toFixed(1)}× avg` : ''}`); }
    if (tools.has('pe') && ctx.sub.pe) {
      const S = ctx.sub.pe.S, at = S.at[k];
      if (at) {
        r('P/E', at.eps > 0 ? mult(S.pe[k]) : 'n/a (loss)', C.pe);
        const eu = ctx.U ? ctx.U.N.u(d) : 1;            // z227: at the same day's unit price as the close, so P/E is unchanged
        r('&nbsp; 12-month EPS', eu != null ? usd(at.eps * eu, ctx.U ? null : 2) : '—');
        note += `EPS = the last 12 months' profit per share known that day (SEC filing of ${fShort(at.from)}, period to ${fShort(at.end)}), on today's share count${ctx.U ? `, in ${ctx.U.label} at that day's price like the close - P/E is the same in any unit` : ''}.`;
      }
    }
    if (tools.has('rsi') && ctx.sub.rsi && fin(ctx.sub.rsi.r[k])) { const v = ctx.sub.rsi.r[k]; r('RSI 14', v.toFixed(0) + (v >= 70 ? ' overbought' : v <= 30 ? ' oversold' : ''), v >= 70 ? '#d97a6c' : v <= 30 ? '#6cc28a' : C.rsi); }
    if ((tools.has('infl') || eff === 'real') && TA.cpiMap && !ctx.U) {
      const f = cpiFactor(d), at = taCpiAt(d), m = d.slice(0, 7);
      if (f) {
        r(`$1.00 in ${fMonth(m)}`, `= ${usdRaw(f, 2)} today`, C.ia);
        r(`Today's $1.00`, `= ${usdRaw(1 / f, 2)} then`, C.ia);
        if (eff !== 'real') r('This price in today\'s $', usdRaw(px * f), C.ia);
        note += (note ? ' ' : '') + `${(state.ta.cpiMeta && state.ta.cpiMeta.short) || 'CPI'}: ${fMonth(m > TA.cpiLast ? TA.cpiLast : m)} ${num(at, 3)} → ${fMonth(TA.cpiLast)} ${num(TA.cpiMap.get(TA.cpiLast), 3)}${TA.cpiEst && TA.cpiEst.has(m) ? ' (that month estimated - BLS never published it)' : ''}${m > TA.cpiLast ? ' (no CPI for this month yet - BLS publishes mid next month)' : ''}.`;
      }
    }
    return `<div class="d">${esc(fDate(d))}</div><div class="p">${head}</div>${rows.join('')}${note ? `<div class="n">${note}</div>` : ''}`;
  }

  // ------------------------------------------------------------------ interaction
  function toVb(svg, ctx, e) {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left) * ctx.W / r.width, y: (e.clientY - r.top) * ctx.H / r.height, sx: ctx.W / r.width, rect: r };
  }
  function paneAt(ctx, y) { return ctx.panes.find(p => y >= p.top - 6 && y <= p.bottom + 6) || null; }
  function activeDraw(ctx) {
    const t = ctx.tools;
    if (TA.drawTool && t.has(TA.drawTool)) return TA.drawTool;
    return t.has('fib') ? 'fib' : t.has('trendline') ? 'trendline' : null;
  }
  // The bar under the pointer wins when the line there is within SNAP_PX (a click "on the line" lands exactly there);
  // otherwise the nearest point of the line within SNAP_PX; otherwise a free price level at that bar.
  function snapAt(ctx, px, py) {
    const k0 = ctx.kAt(px), w = Math.max(1, Math.ceil(SNAP_PX / Math.max(0.01, ctx.pxPerBar)));
    const y0 = ctx.yPrim[k0];
    if (y0 != null && Math.abs(y0 - py) <= SNAP_PX) return { k: k0, date: ctx.P.dates[k0], price: ctx.P.closes[k0], snapped: true };
    let best = null;
    for (let k = Math.max(ctx.i0, k0 - w); k <= Math.min(ctx.i1, k0 + w); k++) {
      const yy = ctx.yPrim[k]; if (yy == null) continue;
      const dx = ctx.X(k) - px, dy = yy - py, d2 = dx * dx + dy * dy;
      if (!best || d2 < best.d2) best = { k, d2 };
    }
    if (best && best.d2 <= SNAP_PX * SNAP_PX) return { k: best.k, date: ctx.P.dates[best.k], price: ctx.P.closes[best.k], snapped: true };
    const v = ctx.invY(py), pr = ctx.fromDisp(k0, v);
    if (!fin(pr)) return { k: k0, date: ctx.P.dates[k0], price: ctx.P.closes[k0], snapped: true };   // z227: no unit price that day
    return { k: k0, date: ctx.P.dates[k0], price: pr, snapped: false };
  }
  function wire(svg, ctx) {
    const hit = $('#ta2-hit', svg), g = $('#ta2-hover', svg), tip = $('#ta2-tip');
    if (!hit) return;
    const vl = $('#ta2-vl', svg), hl = $('#ta2-hl', svg), dot = $('#ta2-dot', svg), snap = $('#ta2-snap', svg), yl = $('#ta2-yl', svg), xl = $('#ta2-xl', svg);
    const move = e => {
      const c = TA.ctx; if (!c) return;
      const { x, y, sx } = toVb(svg, c, e);
      const k = c.kAt(x), xx = c.X(k);
      TA.hoverK = k;
      g.style.display = '';
      vl.setAttribute('x1', xx); vl.setAttribute('x2', xx);
      const yy = c.yPrim[k];
      dot.setAttribute('cx', xx); dot.setAttribute('cy', yy == null ? -20 : yy);
      const pane = paneAt(c, y);
      if (pane) {
        hl.style.display = ''; hl.setAttribute('y1', y); hl.setAttribute('y2', y);
        let lab = '';
        if (pane.id === 'price') { const v = c.invY(y); UNIT = c.unit || null; lab = c.eff === 'pct' ? pct(v, 1) : UNIT ? axisLabel(v, 'price', tagStep(v)) : usd(v); }
        else if (pane.id === 'rsi' && c.sub.rsi) lab = Math.max(0, Math.min(100, (pane.bottom - 4 - y) / (pane.h - 8) * 100)).toFixed(0);
        yl.style.display = lab ? '' : 'none';
        const rct = yl.firstChild, txt = yl.lastChild;
        rct.setAttribute('y', y - c.tagH / 2); txt.setAttribute('y', y + c.fs * 0.35); txt.textContent = lab;
      } else { hl.style.display = 'none'; yl.style.display = 'none'; }
      const lab = fDate(c.P.dates[k]), xr = xl.firstChild, xtx = xl.lastChild, w = lab.length * (c.fs * 0.62) + 12;
      xr.setAttribute('width', w); xr.setAttribute('x', Math.max(c.L, Math.min(c.L + c.plotW - w, xx - w / 2))); xtx.setAttribute('x', Math.max(c.L + w / 2, Math.min(c.L + c.plotW - w / 2, xx))); xtx.textContent = lab;
      // snap preview for the drawing tools
      const dt = activeDraw(c);
      if (dt && pane && pane.id === 'price') {
        const s = snapAt(c, x, y);
        if (s.snapped) { snap.style.display = ''; snap.setAttribute('cx', c.X(s.k)); snap.setAttribute('cy', c.yPrim[s.k]); } else snap.style.display = 'none';
      } else snap.style.display = 'none';
      // tooltip (CSS px)
      tip.innerHTML = tipHtml(c, k);
      tip.style.display = 'block';
      const tw = tip.offsetWidth, th = tip.offsetHeight, cssX = xx / sx, cssY = y / sx, wrapW = c.W / sx;
      let left, top;
      if (c.narrow) { left = cssX > wrapW / 2 ? 6 : wrapW - tw - 6; top = 6; }
      else { left = cssX + 16 + tw < wrapW ? cssX + 16 : cssX - tw - 16; top = Math.max(4, Math.min(cssY - th / 2, c.H / sx - th - 4)); }
      tip.style.left = Math.max(0, left) + 'px'; tip.style.top = top + 'px';
      renderLegend(c, k);
    };
    const leave = () => { g.style.display = 'none'; tip.style.display = 'none'; TA.hoverK = null; if (TA.ctx) renderLegend(TA.ctx, null); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') move(e); });
    hit.addEventListener('pointerleave', leave);
    hit.addEventListener('click', e => {
      const c = TA.ctx; if (!c) return;
      const dt = activeDraw(c); if (!dt) return;
      const { x, y } = toVb(svg, c, e);
      const pane = paneAt(c, y); if (!pane || pane.id !== 'price') return;
      const s = snapAt(c, x, y), pt = { date: s.date, price: s.price, snapped: s.snapped };
      const key = dt === 'fib' ? 'fibAnchors' : 'trendAnchors', cur = state.ta[key];
      if (!cur || !cur.start || cur.end) state.ta[key] = { start: pt, end: null };
      else if (cur.start.date === pt.date && Math.abs(cur.start.price - pt.price) < 1e-9) return;
      else state.ta[key] = { start: cur.start, end: pt };
      taRenderChart();
    });
    hit.addEventListener('wheel', e => {
      const c = TA.ctx; if (!c) return;
      const { y } = toVb(svg, c, e); const pane = paneAt(c, y); if (!pane || pane.id !== 'price') return;
      e.preventDefault();
      const z = state.ta._zoom || 1, nz = Math.max(1, Math.min(40, z * (e.deltaY < 0 ? 1.25 : 0.8)));
      if (nz === z) return;
      const zSave = state.ta._zoom; state.ta._zoom = 1;
      const full = taFilterRange(state.ta.histCache[c.T] || [], state.ta.range);
      state.ta._zoom = zSave;
      const k = TA.hoverK != null ? TA.hoverK : Math.round((c.i0 + c.i1) / 2);
      const r0 = c.P.idx.get(String(full[0].date).slice(0, 10)) ?? 0, r1 = c.P.idx.get(String(full[full.length - 1].date).slice(0, 10)) ?? c.P.n - 1;
      state.ta._zoom = nz; state.ta._zoomCenter = Math.max(0, Math.min(1, (k - r0) / Math.max(1, r1 - r0)));
      clearTimeout(TA.zT); TA.zT = setTimeout(() => { if (typeof taRender === 'function') taRender(); else taRenderChart(); }, 60);
    }, { passive: false });
    hit.addEventListener('dblclick', () => { const c = TA.ctx; if (!c || activeDraw(c)) return; if ((state.ta._zoom || 1) !== 1) { state.ta._zoom = 1; state.ta._zoomCenter = 0.5; if (typeof taRender === 'function') taRender(); } });
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !TA.ctx) return;
    let ch = false;
    for (const key of ['fibAnchors', 'trendAnchors']) { const a = state.ta[key]; if (a && a.start && !a.end) { state.ta[key] = null; ch = true; } }
    if (ch) taRenderChart();
  });
  // the drawing tool clicked last gets the clicks (Fibonacci and Trendline can both be on)
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('#ta-tools .ta-tool');
    if (!b) return;
    const t = b.dataset.tool;
    setTimeout(() => {
      const on = state.ta.activeTools && state.ta.activeTools.has(t);
      if ((t === 'fib' || t === 'trendline') && on) TA.drawTool = t;
      else if (t === TA.drawTool && !on) TA.drawTool = null;
    }, 0);
  }, true);

  // ------------------------------------------------------------------ hint bar + plain-English read
  function hintHtml(ctx, extra) {
    UNIT = ctx.unit || null;
    const an = a => { const k = ctx.P.idx.get(a.date); return k != null ? ctx.toN(k, a.price) : null; };   // z227
    const h = extra.slice();
    const dt = activeDraw(ctx);
    if (dt === 'fib') {
      const a = state.ta.fibAnchors;
      if (!a || !a.start) h.push('<span class="h"><b>Fibonacci 1/2</b> click where the move STARTED (a low or a high) - the point snaps to the price line</span>');
      else if (!a.end) h.push(`<span class="h"><b>Fibonacci 2/2</b> start ${usd(an(a.start))} on ${esc(fShort(a.start.date))} · now click where the move ENDED · Esc cancels</span>`);
      else h.push(`<span class="h"><b>Fibonacci</b> ${usd(an(a.start))} (${esc(fShort(a.start.date))}) → ${usd(an(a.end))} (${esc(fShort(a.end.date))}) · click again to start a new one</span>`);
    } else if (dt === 'trendline') {
      const a = state.ta.trendAnchors;
      if (!a || !a.start) h.push('<span class="h"><b>Trendline 1/2</b> click the first low (or high) the line should touch</span>');
      else if (!a.end) h.push(`<span class="h"><b>Trendline 2/2</b> first point ${usd(an(a.start))} on ${esc(fShort(a.start.date))} · click the second · Esc cancels</span>`);
    }
    if ((state.ta._zoom || 1) > 1) h.push(`<span class="h">Zoom ${(state.ta._zoom).toFixed(1)}× · double-click the chart to reset</span>`);
    if (ctx.tools.has('infl') && !TA.cpiMap && !ctx.U) h.push(state.ta.cpiMeta && state.ta.cpiMeta.error ? `<span class="h warn">I/A: ${esc(state.ta.cpiMeta.error)}</span>` : '<span class="h">I/A: loading CPI…</span>');
    if (ctx.tools.has('patterns') && !ctx.patOn) h.push('<span class="h">Patterns: loading…</span>');
    return h.join('');
  }
  function readHtml(ctx) {
    const { P, T, i0, i1, eff, tools } = ctx;
    UNIT = ctx.unit || null;
    const out = [];
    const li = (k, col, html) => out.push(`<li><span class="k"><i style="background:${col}"></i>${k}</span><span>${html}</span></li>`);
    const d0 = P.dates[ctx.kb0], d1 = P.dates[i1], p0 = ctx.nat[ctx.kb0], p1 = ctx.nat[i1];
    if (!fin(p0) || !fin(p1)) return '';
    const ch = (p1 / p0 - 1) * 100;
    const cls = v => v >= 0 ? 'up' : 'dn';
    li('Price', '#e0b04c', `${esc(T)} closed at <b>${usd(p1)}</b> on ${esc(fDate(d1))} - <span class="${cls(ch)}"><b>${pct(ch, 1)}</b></span> since ${esc(fDate(d0))} (${usd(p0)})${ctx.U ? ` - measured in ${esc(ctx.U.label)}, each day at that day's price of ${esc(ctx.U.short)}` : ''}.`);
    if (TA.cpiMap && (eff === 'real' || tools.has('infl')) && !ctx.U) {
      const f0 = cpiFactor(d0);
      if (f0) {
        const real = (p1 / (p0 * f0) - 1) * 100, infl = (f0 - 1) * 100, m0 = d0.slice(0, 7);
        li('Inflation', C.ia, `Prices rose <b>${pct(infl, 1)}</b> from ${esc(fMonth(m0))} to ${esc(fMonth(TA.cpiLast))}: <b>$1.00</b> then buys what <b>${usdRaw(f0, 2)}</b> buys today, and today's $1.00 is worth <b>${usdRaw(1 / f0, 2)}</b> in ${esc(fMonth(m0))} money. ` +
          `After inflation ${esc(T)} is <span class="${cls(real)}"><b>${pct(real, 1)}</b></span> (vs ${pct(ch, 1)} before). ${eff === 'real' ? `The line shows every price in ${esc(fMonth(TA.cpiLast))} dollars - the last point is today's price.` : ''}`);
      }
    }
    for (const c of ctx.cmps) {
      const v1 = (() => { for (let k = i1; k >= i0; k--) if (c.cN[k] != null) return c.cN[k]; return null; })();
      if (v1 == null) continue;
      const cr = (v1 / c.base - 1) * 100, diff = ch - cr;
      li('Compare', c.color, `${esc(c.t)}${c.auto ? ' (its sector / benchmark)' : ''}: <span class="${cls(cr)}">${pct(cr, 1)}</span> - ${esc(T)} ${diff >= 0 ? '<span class="up">beat it</span>' : '<span class="dn">lagged it</span>'} by <b>${num(Math.abs(diff), 1)} points</b>.`);
    }
    const maL = ctx.overlays.filter(o => /^(ma|s)(50|100|150|200)$/.test(o.key));
    if (maL.length) {
      const bits = maL.map(o => { const v = o.src[i1]; return v ? `${p1 >= v ? '<span class="up">above</span>' : '<span class="dn">below</span>'} its ${o.name.replace(/^(MA|SMA) /, '')}-day average (${usd(v)})` : null; }).filter(Boolean);
      const ab = maL.filter(o => o.src[i1] && p1 >= o.src[i1]).length;
      if (bits.length) li('Trend', '#5aa9e6', `Price is ${bits.join(', ')}. ${ab === maL.length ? 'All above: <b>an uptrend</b> - buyers in control.' : ab === 0 ? 'All below: <b>a downtrend</b> - sellers in control.' : '<b>Mixed</b> - the trend is changing or sideways.'} An average smooths out daily noise; the longer it is, the slower it turns.`);
    }
    if (ctx.patOn && ctx.scores) {
      const s = ctx.scores[i1];
      if (s != null) li('Template', window.PatternsOverlay.scoreColor(s), `Trend-template score <b>${s}/9</b> (${s >= 8 ? 'a strong, orderly uptrend' : s >= 6 ? 'mostly healthy trend' : s >= 4 ? 'no clear trend' : 'a weak or falling trend'}). The line is coloured day by day: <span style="color:${window.PatternsOverlay.scoreColor(0)}">red</span> = fails most checks, <span style="color:${window.PatternsOverlay.scoreColor(4.5)}">amber</span> = half, <span style="color:${window.PatternsOverlay.scoreColor(9)}">teal</span> = passes all. ${esc(window.PatternsOverlay.readLine ? window.PatternsOverlay.readLine(T) : '')}`);
    }
    if (tools.has('bb')) {
      const bu = ctx.overlays.find(o => o.key === 'bbu'), bl = ctx.overlays.find(o => o.key === 'bbl');
      const u = bu && bu.src[i1], l = bl && bl.src[i1];
      if (u && l) { const pb = (p1 - l) / (u - l) * 100; li('Bollinger', C.bb, `The band is the normal range of the last 20 days (±2 standard deviations, ${usd(l)}–${usd(u)}). Price sits at <b>${pb.toFixed(0)}%</b> of it: ${pb > 100 ? 'above the band - an unusually sharp move up' : pb > 80 ? 'near the top - stretched' : pb < 0 ? 'below the band - an unusually sharp drop' : pb < 20 ? 'near the bottom - washed out' : 'comfortably inside'}.`); }
    }
    if (tools.has('vwap')) {
      const o = ctx.overlays.find(x => x.key === 'vwap'), v = o && o.src[i1];
      if (v) li('VWAP', C.vwap, `The average price paid since ${esc(fDate(d0))}, weighted by shares traded, is <b>${usd(v)}</b>. Price is ${p1 >= v ? '<span class="up">above</span> it: the typical buyer in this window is in profit' : '<span class="dn">below</span> it: the typical buyer in this window is at a loss'}.`);
    }
    if (tools.has('volume') && ctx.sub.volume) {
      const a = ctx.sub.volume.avg[i1], v = P.vols[i1];
      if (a && v) { const r = v / a; li('Volume', '#5b8a72', `<b>${vol(v)}</b> shares traded on ${esc(fShort(d1))} - <b>${r.toFixed(1)}×</b> the 50-day average (${vol(a)}). ${r >= 1.5 ? 'Heavy: big players were active - moves on heavy volume tend to matter more.' : r <= 0.6 ? 'Light: little conviction behind the day\'s move.' : 'Normal activity.'}`); }
    }
    if (tools.has('pe') && ctx.sub.pe) {
      const s = ctx.sub.pe, S = s.S, at = S.at[i1];
      const eu = ctx.U ? ctx.U.N.u(d1) : 1, epsT = x => (eu != null ? usd(x * eu, ctx.U ? null : 2) : '—');   // z227: EPS at the close's day price - P/E unchanged
      const payTxt = ctx.U ? `<b>${num(s.curPe, 2)} ${esc(ctx.U.short)}</b> for each <b>1 ${esc(ctx.U.short)}</b>` : `<b>${usdRaw(s.curPe, 2)}</b> for each <b>$1</b>`;
      if (s.curPe && at) li('P/E', C.pe, `Investors pay ${payTxt} of the last 12 months' profit (P/E <b>${mult(s.curPe)}</b>${ctx.U ? ', the same in any unit' : ''}; EPS ${epsT(at.eps)} from the SEC filing of ${esc(fShort(at.from))}). Since ${esc(String(S.since).slice(0, 4))} its P/E has usually been ${mult(S.p25)}–${mult(S.p75)} (median ${mult(S.p50)}): today's is ${s.rk == null ? 'n/a' : s.rk <= 0 ? '<b>the lowest on record</b>' : s.rk >= 100 ? '<b>the highest on record</b>' : `higher than on <b>${s.rk}%</b> of those days`}${s.word ? ` - <b>${s.word}</b>` : ''}. A high P/E means the market expects growth; it is not by itself "overvalued".`);
      else if (at && at.eps <= 0) li('P/E', C.pe, `No P/E: the last 12 months were a loss (EPS ${epsT(at.eps)}).`);
    }
    if (tools.has('rsi') && ctx.sub.rsi) {
      const v = ctx.sub.rsi.r[i1];
      if (fin(v)) li('RSI', C.rsi, `Momentum <b>${v.toFixed(0)}</b>/100 (14 days of gains vs losses). ${v >= 70 ? 'Above 70: <b>overbought</b> - the run-up is stretched and often pauses.' : v <= 30 ? 'Below 30: <b>oversold</b> - the drop is stretched and often bounces.' : 'Between 30 and 70: <b>neutral</b>.'}`);
    }
    if (ctx.fibInfo) {
      const fi = ctx.fibInfo, v = r => fi.vB - r * fi.dv, show = x => eff === 'pct' ? pct(x, 1) : usd(x);
      const lvls = [0.382, 0.5, 0.618].map(r => `${(r * 100).toFixed(1)}% = <b>${show(v(r))}</b>`).join(', ');
      const cur = ctx.prim[i1], frac = fi.dv ? (fi.vB - cur) / fi.dv : null;
      li('Fibonacci', '#e0b04c', `Move from ${usd(fi.pA)} (${esc(fShort(P.dates[fi.kA]))}) to ${usd(fi.pB)} (${esc(fShort(P.dates[fi.kB]))}). Pullbacks often pause at ${lvls}${frac != null ? `; price has given back <b>${(frac * 100).toFixed(0)}%</b> of the move` : ''}. Above the end: ${(FIB_EXT[0] * 100).toFixed(1)}% target ${show(fi.vA + FIB_EXT[0] * fi.dv)}, ${(FIB_EXT[1] * 100).toFixed(1)}% target ${show(fi.vA + FIB_EXT[1] * fi.dv)}.`);
    }
    if (ctx.trInfo) {
      const t = ctx.trInfo, days = (Date.parse(P.dates[t.b.k]) - Date.parse(P.dates[t.a.k])) / 864e5;
      const na = ctx.toN(t.a.k, t.a.price), nb = ctx.toN(t.b.k, t.b.price);     // z227: the anchors in the series' terms
      const yr = days > 0 && na > 0 && nb > 0 ? ((nb / na) ** (365 / days) - 1) * 100 : null;
      li('Trendline', C.trend, `Through ${usd(na)} (${esc(fShort(P.dates[t.a.k]))}) and ${usd(nb)} (${esc(fShort(P.dates[t.b.k]))})${fin(yr) ? ` - a pace of <b>${pct(yr, 0)} a year</b>` : ''}; extended to today it is at <b>${eff === 'pct' ? pct(t.vE, 1) : usd(t.vE)}</b>. Price ${ctx.prim[i1] >= t.vE ? 'is above it (holding)' : 'has broken below it'}.`);
    }
    if (!out.length) return '';
    const cpiNote = TA.cpiMap && (eff === 'real' || tools.has('infl')) ? ` Inflation: ${esc((state.ta.cpiMeta && state.ta.cpiMeta.label) || 'CPI')}, latest ${esc(fMonth(TA.cpiLast))}${TA.cpiEst && TA.cpiEst.size ? `; estimated months: ${[...TA.cpiEst].slice(-3).map(fMonth).join(', ')} (never published)` : ''}.` : '';
    return `<h4>What this chart says</h4><ul>${out.join('')}</ul><div class="fine">Plain-English reading of the numbers on screen - not advice.${cpiNote}</div>`;
  }

  // ------------------------------------------------------------------ exports
  window.taRenderChart = taRenderChart;
  window.taLoadCpi = taLoadCpi;
  window.taCpiAt = (date) => taCpiAt(date);
  window.taRealValueAt = taRealValueAt;
  window.TAChart = { VER, state: TA, cpiFactor, loadVolume, loadEps, snapAt: (px, py) => TA.ctx ? snapAt(TA.ctx, px, py) : null };
  console.log(`[tachart] ${VER} loaded`);
})();
