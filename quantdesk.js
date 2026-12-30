/* ==========================================================================
   quantdesk.js — the QUANT BOOK tab (z171, universe line z174, strategy lab z175, curve + stocks / funds z176, macro quad z177, lab v2 z180, signal vs cost z186, market tape z202; card z163, dashboard z170).
   Its own top-level tab, laid out like Bot Bets: ◆ Portfolio (today, record, equity, engine & pipeline, open
   positions, statistics, the backtest gate, by day, strategies & risk) and ▤ Ledger (every closed quant trade,
   filterable and sortable). Separate from the swing bot in every way: data from TRAPP2-QUANT (data/quant/*) and
   the quant_* Supabase tables only - the bot's journal (TRAPP2-BOT) is never read here, and this book never
   appears on Bets.
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = v => (v == null ? '—' : (v * 100).toFixed(1) + '%');
  const pct2 = v => (v == null ? '—' : (v * 100).toFixed(2) + '%');
  const col = v => (v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'inherit');
  const bps = v => (v == null ? '—' : `<span style="color:${col(v)}">${v > 0 ? '+' : ''}${(+v).toFixed(2)} bps</span>`);
  const usd = v => (v == null ? '—' : `<span style="color:${col(v)}">${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>`);
  const etTime = iso => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return '—'; } };
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return !isFinite(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const CAPITAL = 100000;
  const STRATS = {
    sector_reversion: ['Stat-arb (Medallion family)', 'fades a stock\'s 10-minute move against its sector ETF (beta-adjusted, z ≥ 2.5)', '≤ 30 min'],
    etf_arb: ['ETF arbitrage (Jane Street family)', 'trades a sector ETF toward its own holdings when it lags them by > 2.5× the round-trip cost', '≤ 10 min'],
    opening_range: ['Intraday momentum', 'a clean break of the first 15 minutes\' range before 1130 ET', 'to the close'],
    event_reversal: ['Day-after events (z217)', 'the quant signal library\'s events of the last close (a 4–5σ day, a climax, an RSI(2) washout …) - entered 0945–1030 ET their way, stop 1.5σ, target 1σ (daily σ)', 'to the close'],
  };

  async function gh(path) { try { const r = await fetch(`${RAW()}/TRAPP2-QUANT/main/${path}?_=${Math.floor(Date.now() / 60000)}`, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } }
  async function sb(path) {
    try {      // the quant tables live in the PORT + ANALYTICS project; the Bot project is only a fallback
      const an = typeof getAnalyticsSupabaseUrl === 'function' && getAnalyticsSupabaseUrl();
      const u = (an || (typeof getSupabaseUrl === 'function' ? getSupabaseUrl() : '') || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
      const a = an ? (typeof getAnalyticsSupabaseAnon === 'function' ? getAnalyticsSupabaseAnon() : '') : (typeof getSupabaseAnon === 'function' ? getSupabaseAnon() : '');
      if (!u || !a) return null;
      // z345 (⏰ 168 (a)): the key on apikey; Bearer only when it is a legacy JWT (a new sb_publishable_ key is not)
      const r = await fetch(u + path, { headers: (k => (/^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(String(k || '')) ? { apikey: k, Authorization: 'Bearer ' + k } : { apikey: k }))(a), cache: 'no-store' });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  let _runs = { at: 0, v: null };
  async function actionsRuns() {
    if (_runs.v && Date.now() - _runs.at < 600000) return _runs.v;       // GitHub: 60 calls / h without a token
    const tok = typeof getGitHubToken === 'function' ? getGitHubToken() : '';
    const one = async wf => {
      try {
        const r = await fetch(`https://api.github.com/repos/TheMostLocal/TRAPP2-QUANT/actions/workflows/${wf}/runs?per_page=1`, { headers: Object.assign({ Accept: 'application/vnd.github+json' }, tok ? { Authorization: 'Bearer ' + tok } : {}) });
        if (!r.ok) return { err: r.status === 403 ? 'rate-limited' : 'HTTP ' + r.status };
        const j = await r.json(); return (j.workflow_runs || [])[0] || { none: true };
      } catch (e) { return { err: 'offline' }; }
    };
    const [engine, backtest, tests] = await Promise.all([one('engine.yml'), one('backtest.yml'), one('tests.yml')]);
    _runs = { at: Date.now(), v: { engine, backtest, tests } };
    return _runs.v;
  }
  async function dayFiles(days) {
    const out = [];
    for (let k = 0; k < days; k++) {
      const d = new Date(Date.now() - k * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      try {
        const r = await fetch(`${RAW()}/TRAPP2-QUANT/main/data/quant/trades/${d}.jsonl?_=${Math.floor(Date.now() / 60000)}`, { cache: 'no-cache' });
        if (r.ok) (await r.text()).split('\n').forEach(l => { try { if (l.trim()) out.push(JSON.parse(l)); } catch (e) {} });
      } catch (e) {}
    }
    return out;
  }
  // z331 (Opus; Collin 12-29 0841 ET 'more than just 500 trades… show all and filter by ticker'): the ledger reads the
  // table a thousand at a time (19,033 trades on 12-29: 14 live, 19,019 shadow over 660 symbols), filters by symbol in
  // the database, and says how many there are in all
  async function sbCount(path) {
    try {
      const an = typeof getAnalyticsSupabaseUrl === 'function' && getAnalyticsSupabaseUrl();
      const u = (an || (typeof getSupabaseUrl === 'function' ? getSupabaseUrl() : '') || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
      const a = an ? (typeof getAnalyticsSupabaseAnon === 'function' ? getAnalyticsSupabaseAnon() : '') : (typeof getSupabaseAnon === 'function' ? getSupabaseAnon() : '');
      if (!u || !a) return null;
      const res = await fetch(u + path, { method: 'HEAD', headers: Object.assign((k => (/^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(String(k || '')) ? { apikey: k, Authorization: 'Bearer ' + k } : { apikey: k }))(a), { Prefer: 'count=exact', Range: '0-0' }), cache: 'no-store' });   // z345
      const m = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
      return m ? +m[1] : null;
    } catch (e) { return null; }
  }
  const tradesPath = () => {
    const sym = String(_ui.ticker || '').trim().toUpperCase();
    return `/rest/v1/quant_trades?select=trade&order=closed_at.desc${sym ? `&trade->>symbol=eq.${encodeURIComponent(sym)}` : ''}`;
  };
  async function loadTrades() {
    const want = Math.max(1000, _ui.limit || 1000), out = [];
    for (let off = 0; off < want; off += 1000) {
      const page = await sb(`${tradesPath()}&limit=${Math.min(1000, want - off)}&offset=${off}`);
      if (!Array.isArray(page)) return off ? out : null;
      out.push(...page);
      if (page.length < Math.min(1000, want - off)) break;
    }
    return out;
  }
  // z350 (SR-189): the book value and 'Live realized' were summed over what the ledger had loaded - the newest 1,000 trades,
  // or one symbol's - and the 14 live trades sit 19,000 shadow trades back. The live trades now come on their own.
  async function loadLive() {
    const a = await sb('/rest/v1/quant_trades?select=trade&trade->>mode=eq.live&order=closed_at.desc&limit=1000');
    return Array.isArray(a) ? a.map(r => r.trade).filter(Boolean) : null;
  }
  // what each book has made: the live trades themselves, else the summary's running total, else what is loaded (said so)
  function bookTotals(d) {
    const cv = d.summ && Array.isArray(d.summ.curve) && d.summ.curve.length ? d.summ.curve[d.summ.curve.length - 1] : null;
    const sum = a => a.reduce((s, t) => s + (+t.pnl || 0), 0);
    const part = (mode, i) => {
      if (mode === 'live' && d.liveTrades) return { n: d.liveTrades.length, pnl: sum(d.liveTrades) };
      const S = d.summ && d.summ[mode];
      if (cv && S && S.n != null) return { n: S.n, pnl: +cv[i], asOf: d.summ.asOf };
      const a = d.trades.filter(t => t.mode === mode);
      return { n: a.length, pnl: sum(a), loaded: true };
    };
    return { live: part('live', 1), shadow: part('shadow', 2) };
  }
  async function loadAll() {
    const [quadDoc, lab, summ, gate, bt, uni, st, sbTrades, runs, liveTrades] = await Promise.all([fetch(`${RAW()}/TRAPP2-1/main/data/macro/quad.json?_=${Math.floor(Date.now() / 600000)}`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null), gh('data/quant/lab/latest.json'), gh('data/quant/summary.json'), gh('data/quant/gate.json'), gh('data/quant/backtest/latest.json'),
      gh('data/quant/universe.json'), sb('/rest/v1/quant_state?id=eq.live&select=doc,updated_at'), loadTrades(), actionsRuns(), loadLive()]);
    let trades = (sbTrades || []).map(r => r.trade).filter(Boolean), src = trades.length ? 'Supabase (live)' : '';
    if (!trades.length) { trades = (await dayFiles(14)).sort((a, b) => String(b.exit_ts).localeCompare(String(a.exit_ts))); src = trades.length ? 'GitHub (committed every 15 min)' : ''; }
    const [total, totalLive] = trades.length && src.startsWith('Supabase') ? await Promise.all([sbCount(tradesPath()), sbCount(tradesPath() + '&trade->>mode=eq.live')]) : [null, null];
    return { quadDoc, lab, summ, gate, bt, uni, live: st && st[0] && st[0].doc, liveAt: st && st[0] && st[0].updated_at, trades, src, runs, total, totalLive, liveTrades: src.startsWith('Supabase') ? liveTrades : null };
  }

  // ---- shared pieces, styled like Bot Bets ----
  const card = (title, inner, sub) => `<div class="company-card" style="margin:0 0 14px"><div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim);text-transform:uppercase">${title}</div>${sub ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:3px">${sub}</div>` : ''}<div style="margin-top:8px">${inner}</div></div>`;
  const empty = t => `<div style="font-family:var(--mono);font-size:10.5px;color:var(--ink-faint);line-height:1.6">${t}</div>`;
  const tile = (k, v, s) => `<div style="min-width:130px;flex:1 1 130px"><div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);letter-spacing:.1em">${k}</div><div style="font-family:var(--mono);font-size:16px;font-weight:700;margin-top:2px">${v}</div><div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:2px">${s || ''}</div></div>`;
  const tbl = (head, rows, minw) => `<div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:${minw || 520}px;font-family:var(--mono);font-size:10.5px"><thead><tr>${head.map(h => `<th style="text-align:${h[1] || 'left'}${h[2] ? ';cursor:pointer' : ''}"${h[2] ? ` class="quant-sort" data-col="${h[2]}" title="tap to sort"` : ''}>${h[0]}${h[2] && _ui.sort === h[2] ? (_ui.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const statRow = (label, s, gate) => !s || !s.n ? `<tr><td>${esc(label)}</td><td colspan="6" style="color:var(--ink-faint)">no trades yet</td>${gate !== undefined ? `<td>${gate}</td>` : ''}</tr>` :
    `<tr><td>${esc(label)}</td><td style="text-align:right">${s.n.toLocaleString('en-US')}</td><td style="text-align:right">${pct(s.winRate)}</td><td style="text-align:right;color:var(--ink-faint)">${s.winRateCI95 ? pct(s.winRateCI95[0]) + '–' + pct(s.winRateCI95[1]) : '—'}</td><td style="text-align:right">${bps(s.expectancyBps)}</td><td style="text-align:right">${s.profitFactor == null ? '—' : s.profitFactor.toFixed(2)}</td><td style="text-align:right">${s.tStat == null ? '—' : s.tStat.toFixed(2)}</td>${gate !== undefined ? `<td>${gate}</td>` : ''}</tr>`;
  const runTxt = r => !r ? '—' : r.err ? `<span style="color:var(--ink-faint)">${esc(r.err)}</span>` : r.none ? '<span style="color:var(--ink-faint)">never run</span>'
    : `${r.status !== 'completed' ? `<span style="color:var(--amber)">${esc(r.status)}</span>` : r.conclusion === 'success' ? '<span style="color:var(--pos)">success</span>' : `<span style="color:var(--neg)">${esc(r.conclusion || '?')}</span>`} · ${esc(etTime(r.created_at))} ET <a href="${esc(r.html_url)}" target="_blank" rel="noopener" style="color:var(--amber)">log ↗</a>`;
  // z176: the book's curve - cumulative dollars, live (Alpaca paper) and shadow (simulated) apart, every session
  function curvePoints(d) {
    if (d.summ && Array.isArray(d.summ.curve) && d.summ.curve.length) return d.summ.curve;
    let l = 0, sh = 0;
    return d.trades.slice().sort((a, b) => String(a.exit_ts).localeCompare(String(b.exit_ts)))
      .map(t => { if (t.mode === 'live') l += +t.pnl || 0; else if (t.mode === 'shadow') sh += +t.pnl || 0; return [String(t.exit_ts).slice(0, 16), +l.toFixed(2), +sh.toFixed(2)]; });
  }
  function curveSvg(pts) {
    if (!pts || pts.length < 2) return '';
    const W = 640, H = 150, n = pts.length;
    const vals = pts.flatMap(p => [p[1], p[2]]), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = (hi - lo) || 1;
    const x = i => (i / (n - 1)) * W, y = v => H - ((v - lo) / span) * (H - 6) - 3;
    const line = k => pts.map((p, i) => `${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
    const days = []; pts.forEach((p, i) => { const dd = p[0].slice(0, 10); if (!days.length || days[days.length - 1][0] !== dd) days.push([dd, i]); });
    const L = pts[n - 1][1], S = pts[n - 1][2], hasLive = pts.some(p => p[1] !== 0);
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:150px;display:block">
      ${days.slice(1).map(([, i]) => `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="0" y2="${H}" stroke="var(--rule)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')}
      <line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="var(--ink-faint)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>
      <polyline fill="none" stroke="var(--amber)" stroke-width="1.6" stroke-dasharray="5 3" vector-effect="non-scaling-stroke" points="${line(2)}"/>
      ${hasLive ? `<polyline fill="none" stroke="${L >= 0 ? 'var(--pos)' : 'var(--neg)'}" stroke-width="2.2" vector-effect="non-scaling-stroke" points="${line(1)}"/>` : ''}
    </svg>
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:3px">
      <span>${esc(days[0][0])}${days.length > 1 ? ` … ${esc(days[days.length - 1][0])} (${days.length} sessions)` : ''}</span>
      <span>— live ${hasLive ? usd(L) : '(no live trades yet)'} &nbsp; <span style="color:var(--amber)">- - shadow ${usd(S)} (simulated, not in the book)</span></span>
    </div>`;
  }
  function byStrategyLine(d) {
    // z350: every trade on record, from the summary; it counted the 1,000 the ledger had loaded
    const by = {}, BS = d.summ && d.summ.byStrategy, BK = (d.summ && d.summ.byKind) || {};
    if (BS && Object.keys(BS).length) for (const [st, v] of Object.entries(BS)) {
      const n = ((v.live || {}).n || 0) + ((v.shadow || {}).n || 0);
      if (n) by[st] = { n, stock: (BK[st] || {}).stock || 0, fund: (BK[st] || {}).fund || 0 };
    } else d.trades.forEach(t => { const k = kindOf(t, d), b = by[t.strategy] = by[t.strategy] || { n: 0, stock: 0, fund: 0 }; b.n++; b[k] = (b[k] || 0) + 1; });
    const parts = Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([st, b]) => `${esc(st)} ${b.n.toLocaleString('en-US')} (${[b.stock ? `${b.stock.toLocaleString('en-US')} stocks` : '', b.fund ? `${b.fund.toLocaleString('en-US')} funds` : ''].filter(Boolean).join(', ')})`);
    return parts.length ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-dim);margin-top:8px">trades on record: ${parts.join(' · ')}</div>` : '';
  }
  // z177: stock or fund - the trade's own tag (z176+), the universe's (z176+), else the Stock Book (only funds carry an
  // expense ratio), else the funds the engine knows (sector / index ETFs and the ETFs it arbitrages). Older trades
  // (FXI, YINN traded by opening range before z176) no longer fall through to "stock".
  let _erMap = null;
  function expenseRatioFund(sym) {
    if (_erMap === null && typeof state !== 'undefined' && state.stockbook && Array.isArray(state.stockbook.rows) && state.stockbook.rows.length) {
      _erMap = new Map();
      state.stockbook.rows.forEach(r => { const er = r && (r.expenseRatio ?? r['expense ratio']); if (r && r.ticker) _erMap.set(String(r.ticker).toUpperCase(), er != null && er !== '' && isFinite(+er)); });
    }
    return _erMap ? _erMap.get(String(sym).toUpperCase()) : undefined;
  }
  const KNOWN_FUNDS = new Set(['SPY', 'QQQ', 'IWM', 'DIA', 'XLK', 'XLF', 'XLE', 'XLV', 'XLY', 'XLP', 'XLI', 'XLU', 'XLB', 'XLRE', 'XLC']);
  const kindOf = (t, d) => {
    if (t.tags && t.tags.kind) return t.tags.kind;
    if (t.strategy === 'etf_arb') return 'fund';
    const uk = d.uni && d.uni.kinds && d.uni.kinds[t.symbol];
    if (uk) return uk;
    const er = expenseRatioFund(t.symbol);
    if (er !== undefined) return er ? 'fund' : 'stock';
    return KNOWN_FUNDS.has(t.symbol) || (d.uni && d.uni.etf_weights && d.uni.etf_weights[t.symbol]) ? 'fund' : 'stock';
  };
  const _ui = { view: 'portfolio', mode: 'all', strat: 'all', kind: 'all', sort: 'exit_ts', dir: -1, ticker: '', limit: 1000, rows: 300 };   // z331: + ticker, limit, rows
  // z175: the strategy lab in words - which segments, which parameters
  const SEG_WORDS = { liq: { mega: 'mega names (≥ $1B/day)', large: 'large names ($200M–1B)', mid: 'mid-size names ($50–200M)', small: 'small names (< $50M)', unknown: 'names without volume data' },
                      tod: { open: 'the open (to 1030)', mid: 'midday (1030–1430)', late: 'late (after 1430)' }, side: { long: 'longs', short: 'shorts' },
                      // z202: the market tape (quant/tape.py)
                      mkt: { calm: 'calm market (read at the open)', pressure: 'market under pressure (read at the open)', selloff: 'market in a sell-off (read at the open)' },
                      spx: { dn: 'S&P down 0.75 %+ on the day', flat: 'S&P within ±0.75 % on the day', up: 'S&P up 0.75 %+ on the day' },
                      // z217: event_reversal's signal (TRAPP2-ANALYTICS data/signals)
                      sig: { sigma_puke: 'the day after a 4σ down day', sigma_spike: 'the day after a 4σ up day', capitulation_volume: 'the day after a selling climax',
                             climax_top: 'the day after a buying climax', rsi2_washout: 'the day after an RSI(2) washout', rsi2_exhaustion: 'the day after an RSI(2) exhaustion',
                             five_down: 'the day after five down closes', stretch_below: 'the day after a stretch below the 50-day', stretch_above: 'the day after a stretch above the 50-day',
                             vix_spike: 'the day after a VIX spike', vix_term_inversion: 'the day after a VIX term inversion', panic_breadth: 'the day after a 90 % down day' } };
  function segWords(key) {
    if (key === 'all') return 'every name, all day';
    return key.split('|').map(part => { const [d, v] = part.split(':'); return d === 'sector' ? (v === 'none' ? 'no sector' : `${v} names`) : d === 'quad' ? `official ${v.replace('Q', 'Quad ')}` : ((SEG_WORDS[d] || {})[v] || part); }).join(' · ');
  }
  function variantWords(strategy, p) {
    if (!p) return '—';
    const hm = m => `${Math.floor(m / 60)}${String(m % 60).padStart(2, '0')}`;
    if (strategy === 'sector_reversion') return `z ≥ ${p.z_in} · hold ≤ ${p.max_hold} min${p.vol_spike_max ? ` · skip volume spikes > ${p.vol_spike_max}×` : ''}`;
    if (strategy === 'etf_arb') return `gap ≥ ${p.thr_mult}× cost · hold ≤ ${p.max_hold} min${p.persist ? ' · 2 minutes running' : ''}`;
    if (strategy === 'opening_range') return `${p.range_min}-min range · target ${p.target_mult}× risk · entries to ${hm(p.last_entry)} ET`;
    if (strategy === 'event_reversal') return `stop ${p.stop_sigma}σ · target ${p.target_sigma}σ (daily σ) · in 0945–1030 ET, flat by 1555`;   // z217
    return Object.entries(p).map(([k, v]) => `${k} ${v}`).join(' · ');
  }
  // z180: lab v2 - judged by SESSION (trades on one day share one market), so each half shows trades, sessions, net and
  // the clustered t; ≈ = how many independent trades they behave like. Shadow rows say why. Older verdicts are flagged.
  const tcl = h => (h.tCl != null ? h.tCl : h.t);
  const half = (h, test) => !h ? '—' : `${(+h.n).toLocaleString('en-US')}${h.sessions != null ? ` · ${h.sessions} ses` : ''} · ${bps(h.meanBps)} · t ${tcl(h)}${test && h.nEff ? ` · ≈${(+h.nEff).toLocaleString('en-US')}` : ''}`;
  function labCard(lab) {
    if (!lab || !lab.strategies) return card('Where it works · strategy lab', empty('The lab hasn\'t run yet. Each night (Actions → Quant backtest) it replays the last 60 sessions of real 1-minute bars across every universe name, scores each strategy\'s parameter variants in every segment (liquidity, time of day, side, sector, quad), trains on two thirds and tests on the last third it never saw - judged by session, with false-discovery control. A strategy trades live only in segments that pass; everywhere else it keeps running in shadow.'));
    const ses = lab.sessions || {}, r = lab.rules || {}, v2 = (+lab.labVersion || 1) >= 2;
    const ms = lab.mktSessions || null, msTxt = h => Object.entries((ms && ms[h]) || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)} ${v}`).join(' · ');
    const sub = `${ms ? `market read by session (z202): train ${msTxt('train') || '—'} · test ${msTxt('test') || '—'} · ` : ''}retrained ${esc(etTime(lab.asOf))} ET · trained on ${ses.train ? `${esc(ses.train[0])} … ${esc(ses.train[1])} (${ses.train[2]} sessions)` : '—'} · tested on ${ses.test ? `${esc(ses.test[0])} … ${esc(ses.test[1])} (${ses.test[2]})` : '—'} · live needs ${v2 ? `≥ ${r.minTrainSessions} / ${r.minTestSessions} sessions and ` : ''}≥ ${r.minTrainTrades} / ${r.minTestTrades} trades, ≥ ${r.minTestExpectancyBps} bps a trade out of sample, false-discovery q ≤ ${r.fdr}${v2 ? ', still positive without its best day' : ''}`;
    const warn = v2 ? '' : `<div style="font-family:var(--mono);font-size:10.5px;color:var(--amber);line-height:1.6;margin:8px 0 4px">⚠ This verdict is from lab v1: it counted every trade as independent evidence, but trades on one day move together - so it overstated the evidence. The engine trades none of it live; the next lab run (v2, judged by session) re-judges every segment.</div>`;
    const bodies = Object.entries(lab.strategies).map(([st, m]) => {
      const variants = Object.assign({}, m.variants || {});
      const best = Object.entries(m.overall || {}).filter(([, v]) => v.test && v.test.n).sort((a, b) => b[1].test.meanBps - a[1].test.meanBps)[0];
      const status = c => !c.approved ? '<span style="color:var(--ink-faint)">shadow</span>'
        : !v2 ? '<span style="color:var(--amber)">untrusted (v1)</span>'
        : c.regimeDependent ? '<span style="color:var(--amber);font-weight:700">LIVE · only while the regime is dialed in</span>'
        : c.marketDependent ? `<span style="color:var(--pos);font-weight:700">LIVE · only on ${esc(c.marketDependent)} sessions</span>`
        : '<span style="color:var(--pos);font-weight:700">LIVE</span>';
      const rows = (m.report || []).slice(0, 10).map(c => `<tr><td style="white-space:normal;min-width:180px">${esc(segWords(c.segment))}${(c.reasons && c.reasons.length) ? `<div style="font-size:9px;color:var(--ink-faint);margin-top:2px">${esc(c.reasons.join(' · '))}</div>` : ''}</td><td style="white-space:normal;min-width:170px">${esc(variantWords(st, (m.live || []).find(a => a.variant === c.variant) ? variants[c.variant] : (c.params || null)) || c.variant)}</td>
        <td style="text-align:right">${half(c.train)}</td><td style="text-align:right">${half(c.test, true)}</td><td style="text-align:right">${c.q}</td><td>${status(c)}</td></tr>`);
      const nLive = v2 ? (m.live || []).length : 0;
      return `<div style="font-family:var(--mono);font-size:11px;margin:12px 0 6px"><strong>${esc(st)}</strong> · ${m.tested} segments tested · <span style="color:${nLive ? 'var(--pos)' : 'var(--ink-faint)'}">${nLive} live</span>${!v2 && (m.live || []).length ? ` <span style="color:var(--amber)">(${(m.live || []).length} approved by v1, not trusted)</span>` : ''}${best ? ` · on every name the best variant made ${bps(best[1].test.meanBps)} a trade out of sample` : ''}</div>`
        + (rows.length ? tbl([['Segment'], ['Variant'], [v2 ? 'Train (n · sessions · net · t)' : 'Train (n · net · t)', 'right'], [v2 ? 'Test (n · sessions · net · t · ≈ indep.)' : 'Test (n · net · t)', 'right'], ['q', 'right'], ['Status']], rows, 820)
                       : empty('No segment had enough sessions and training evidence of its own to test.'));
    }).join('');
    return card('Where it works · strategy lab', warn + bodies + `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:8px">net = after the spread (scaled by each name's liquidity), slippage and fees · ${v2 ? 't = session-clustered (trades on one day count together) · ≈ = how many independent trades they behave like · ' : ''}q = the chance the result is a false discovery among everything tested · a segment split by the macro quad trades live only while the regime is dialed in and the nowcast agrees with the official quad · a market segment (the sell-off read at the open, or the S&P's day) needs the read to vary inside both windows, then trades only on those sessions · shadow trades keep collecting evidence on every name</div>`, sub);
  }

  // z177: the macro quad the quant book records on every trade (official GDP/CPI and the market nowcast)
  const QN = { 1: 'Goldilocks', 2: 'Reflation', 3: 'Stagflation', 4: 'Deflation' };
  function quadLine(doc, live) {
    if (!doc) return '';
    const cur = doc.current || {}, off = doc.official || doc.officialLatest || (cur.method !== 'market-nowcast' ? cur : null) || {};
    const nc = doc.nowcast || (cur.method === 'market-nowcast' ? cur : null) || {};
    const ag = doc.agree || (off.quad && nc.quad ? { sameQuad: off.quad === nc.quad } : null);
    const part = (q, label, asOf) => q ? `<strong>Q${q} ${QN[q] || ''}</strong> <span style="color:var(--ink-faint)">${label}${asOf ? ' · ' + esc(String(asOf).slice(0, 10)) : ''}</span>` : '';
    return `<div style="font-family:var(--mono);font-size:10px;line-height:1.7;margin-top:8px;padding:8px 10px;border-left:2px solid ${ag && !ag.sameQuad ? 'var(--amber)' : 'var(--rule)'}">macro quad: ${part(off.quad, 'official GDP/CPI', off.asOf)}${nc.quad ? ` · ${part(nc.quad, 'market nowcast', nc.asOf)}` : ''}`
      + (ag ? `<br><span style="color:${ag.sameQuad ? 'var(--pos)' : 'var(--amber)'}">${ag.sameQuad ? '✓ they agree' : '⚠ ' + esc(ag.note || 'they disagree')}</span>` : '')
      + (live && live.regime && live.regime.why ? `<br><span style="color:${live.regime.ok ? 'var(--pos)' : 'var(--amber)'}">regime gate ${live.regime.ok ? 'OPEN' : 'SHUT'} - ${esc(live.regime.why)}${live.regime.ok ? '' : ' · quad-split segments stay in shadow'}</span>` : '')
      + `<br><span style="color:var(--ink-faint)">every quant trade records both; the lab tests each strategy by the official quad as it was known that day - a quad segment can go live only if the quad varied inside its test window, and only while the regime is dialed in (certainty ≥ 65 % and the two quads agree)</span></div>`;
  }

  // z202: the market tape the quant book records on every trade - the sell-off read as known at the open (six of Today's
  // Trends' seven criteria, from daily closes) and the S&P 500 at the minute (SPY vs its prior close)
  const MKT_COL = { calm: 'var(--pos)', pressure: 'var(--amber)', selloff: 'var(--neg)' };
  function marketLine(live) {
    const m = live && live.mkt;
    if (!m || !m.state) return live ? `<div style="font-family:var(--mono);font-size:10px;line-height:1.7;margin-top:8px;padding:8px 10px;border-left:2px solid var(--rule);color:var(--ink-faint)">market tape: no read this session (the history didn't reach it) - trades carry no market tags</div>` : '';
    const now = m.now || {};
    const sgn = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${(+v).toFixed(1)}`);
    return `<div style="font-family:var(--mono);font-size:10px;line-height:1.7;margin-top:8px;padding:8px 10px;border-left:2px solid ${MKT_COL[m.state] || 'var(--rule)'}">market tape: <strong style="color:${MKT_COL[m.state] || 'inherit'}">${esc(String(m.state).toUpperCase())}</strong> <span style="color:var(--ink-faint)">(${m.on} of ${m.of} criteria at the ${esc(m.asOf || '')} close)</span>`
      + ` · S&P run ${m.run != null ? (m.run < 0 ? `▼${-m.run}` : `▲${m.run}`) : '—'} · ${sgn(m.dd)}% from the 52-week high · ${sgn(m.vs50)}% vs the 50-day · VIX ${m.vix != null ? (+m.vix).toFixed(1) : '—'}`
      + (live.spxBps != null ? ` · S&P now <span style="color:${col(live.spxBps)}">${sgn(live.spxBps / 100)}%</span>` : '')
      + (now.label ? `<br><span style="color:var(--ink-dim)">today's trends (TRAPP2-ANALYTICS): ${esc(now.label)}${now.on != null ? ` · ${now.on} of ${now.of}` : ''}${now.etTime ? ` · ${esc(now.date || '')} ${esc(now.etTime)} ET` : ''}</span>` : '')
      + `<br><span style="color:var(--ink-faint)">every quant trade records it; the lab tests each strategy by the read as known at the open (calm / pressure / selloff) and by the S&P's day (down / flat / up) - nothing is tilted until a market segment earns it out of sample</span></div>`;
  }
  function byMarketCard(d) {
    const bm = (d.summ && d.summ.byMarket) || {};
    const rows = [];
    [['mkt', ['calm', 'pressure', 'selloff'], 'Market read at the open'], ['spx', ['dn', 'flat', 'up'], 'S&P on the day']].forEach(([dim, order, label]) => {
      const by = bm[dim] || {};
      order.filter(k => by[k]).forEach(k => ['live', 'shadow'].forEach(mode => { if (by[k][mode] && by[k][mode].n) rows.push(statRow(`${label}: ${(SEG_WORDS[dim] || {})[k] || k} · ${mode}`, by[k][mode])); }));
    });
    if (!rows.length) return card('By market · the tape at entry', empty('Appears once trades carry the market tape (z202+): each mode\'s record in calm / under-pressure / sell-off markets and on S&P down / flat / up days - the evidence behind the lab\'s market segments.'));
    return card('By market · the tape at entry', tbl([['Market'], ['Trades', 'right'], ['Win', 'right'], ['95 % CI', 'right'], ['Expectancy', 'right'], ['Profit factor', 'right'], ['t', 'right']], rows, 640)
      + `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">the same trades as above, split by the market they were opened in · per-trade statistics here (shown, never decisive) - the lab judges by session</div>`);
  }

  // z174: what the universe holds - every US stock / ETF in the books - and what Alpaca's stock API can't trade
  function universeLine(u) {
    const c = u.counts || {}, n = c.symbols || (u.symbols || []).length;
    const skip = Object.entries(c.notOnAlpacaStocks || {}).sort((a, b) => b[1] - a[1]);
    const skipped = skip.reduce((x, [, v]) => x + v, 0);
    return `${n} symbols${c.bookTickers ? ` - every US stock / ETF in the books (${c.usTradable} of ${c.bookTickers} book tickers)` : ''}`
      + (skipped ? `; ${skipped} not on Alpaca's stock API (${skip.map(([k, v]) => `${v} ${esc(k)}`).join(', ')})` : '')
      + (c.withSector != null ? ` · ${c.withSector} with a sector ETF · ${c.momentum} liquid enough for breakouts` : '')
      + `, built ${esc(etTime(u.asOf))} ET`;
  }

  function whyNothing(d) {
    const r = d.runs || {};
    if (d.summ || d.live) return '';
    if (r.tests && r.tests.conclusion === 'failure') return 'The <strong>Tests</strong> run is failing - the repo has a broken commit. Open its log.';
    if (r.engine && r.engine.conclusion === 'failure') return 'The last <strong>engine</strong> job failed - open its log (often: the Alpaca secrets aren\'t set).';
    if (!d.uni) return 'Nothing has run yet: TRAPP2-QUANT needs its Actions secrets (ALPACA_KEY_ID / ALPACA_SECRET_KEY, SUPABASE_URL / SUPABASE_SERVICE_ROLE) and variables, then Actions → Quant backtest → Run workflow once, and Actions → Quant engine → Run workflow (Mon–Thu any time: it waits for 0920 ET).';
    if (!d.gate) return 'The universe is built but no backtest has finished - Actions → Quant backtest → Run workflow (it needs the Alpaca secrets).';
    return 'Ready - waiting for the engine\'s next session (0920 ET, Monday–Friday).';
  }

  function portfolioView(d) {
    const L = (d.summ && d.summ.live) || {}, S = (d.summ && d.summ.shadow) || {}, g = (d.gate && d.gate.strategies) || {};
    const bench = (d.summ && d.summ.benchmarkWinRate) || 0.5075, opn = (d.live && d.live.open) || [];
    const book = bookTotals(d).live, realized = book.pnl;
    const why = whyNothing(d);
    const tiles = `<div class="company-card" style="margin:0 0 14px"><div style="display:flex;flex-wrap:wrap;gap:14px 22px">
      ${tile('BOOK VALUE', `$${(CAPITAL + realized).toLocaleString('en-US', { maximumFractionDigits: 0 })}`, `$100,000 paper · realized ${usd(realized)} over ${book.n} live trades${book.loaded ? ' among the ones loaded' : ' on record'}${book.asOf ? `, as of ${esc(etTime(book.asOf))} ET` : ''}`)}
      ${tile('TODAY', d.live ? usd(d.live.dayPnl) : '—', d.live ? `${d.live.closedToday} closed · ${opn.length} open` : 'no session data')}
      ${tile('LIVE RECORD', L.n ? `${L.n.toLocaleString('en-US')} trades` : '—', L.n ? `win ${pct(L.winRate)} · ${bps(L.expectancyBps)} · every other trade is shadow (simulated) until a strategy passes the gate` : 'live trades start when the gate passes')}
      ${tile('SHADOW RECORD', S.n ? `${S.n.toLocaleString('en-US')} trades` : '—', S.n ? `win ${pct(S.winRate)} · ${bps(S.expectancyBps)}` : 'simulated fills while unproven')}
      ${tile('VS 50.75 %', L.pBeatsBenchmark == null ? '—' : L.pBeatsBenchmark < 0.05 ? '<span style="color:var(--pos)">beats it</span>' : 'not yet shown', L.pBeatsBenchmark == null ? 'needs live trades' : `p = ${L.pBeatsBenchmark}`)}
      ${tile('DATA', d.live && d.live.feed ? (d.live.feed.stream ? '<span style="color:var(--pos)">streaming</span>' : d.live.feed.pollerOk ? 'polling' : '<span style="color:var(--neg)">stale</span>') : '—', d.live && d.live.feed ? esc(d.live.feed.feed || '') : 'engine not running')}
    </div>${curveSvg(curvePoints(d)) ? `<div style="margin-top:14px">${curveSvg(curvePoints(d))}</div>` : ''}${byStrategyLine(d)}</div>`;
    const r = d.runs || {};
    const status = card('Engine & pipeline', `${why ? `<div style="font-family:var(--mono);font-size:10.5px;color:var(--amber);line-height:1.6;margin-bottom:8px">⚠ ${why}</div>` : ''}
      ${tbl([['Workflow'], ['Latest run']], [['Quant engine (0920 ET → close)', r.engine], ['Quant backtest (the gate, 1840 ET)', r.backtest], ['Tests (every push)', r.tests]].map(([n, x]) => `<tr><td>${n}</td><td>${runTxt(x)}</td></tr>`), 420)}
      ${quadLine(d.quadDoc, d.live)}
      ${marketLine(d.live)}
      <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:6px">universe: ${d.uni ? universeLine(d.uni) : 'not built yet'} · gate: ${d.gate ? `from ${esc(etTime(d.gate.asOf))} ET` : 'no backtest yet'} · summary: ${d.summ ? `${esc(etTime(d.summ.asOf))} ET (${ago(d.summ.asOf)})` : 'none yet'} · live state: ${d.live ? `${ago(d.liveAt)} (Supabase)` : 'none'}</div>`);
    const pos = card('Open positions', opn.length ? tbl([['Symbol'], ['Side'], ['Qty', 'right'], ['Strategy'], ['Mode'], ['Entry', 'right'], ['Move', 'right']],
      opn.map(p => `<tr><td>${esc(p.symbol)}</td><td>${esc(p.side)}</td><td style="text-align:right">${p.qty}</td><td>${esc(p.strategy)}</td><td>${p.mode === 'shadow' ? '<span style="color:var(--ink-faint)">shadow</span>' : 'live'}</td><td style="text-align:right">$${(+p.entry).toFixed(2)}</td><td style="text-align:right">${bps(p.moveBps)}</td></tr>`))
      : empty(d.live ? 'Flat - the book is always flat by 1555 ET.' : 'None - the engine isn\'t running right now.'));
    const latest = d.trades.slice(0, 8);
    const act = card(_ui.ticker ? `Latest trades · ${esc(String(_ui.ticker).toUpperCase())} only (the ledger's filter)` : 'Latest trades', latest.length ? tbl([['Closed (ET)'], ['Strategy'], ['Trade'], ['Net', 'right'], ['$', 'right']],
      latest.map(t => `<tr><td>${esc(etTime(t.exit_ts))}</td><td>${esc(t.strategy)}${t.mode === 'shadow' ? ' <span style="color:var(--ink-faint)">(shadow)</span>' : ''}</td><td>${esc(t.side)} ${t.qty} ${esc(t.symbol)}</td><td style="text-align:right">${bps(t.net_bps)}</td><td style="text-align:right">${usd(t.pnl)}</td></tr>`), 460) + '<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:6px">every trade → ▤ Ledger</div>'
      : empty('No quant trades yet - they appear here and in ▤ Ledger.'));
    const stats = card('Statistics · live and shadow, per strategy', d.summ ? `<div style="font-family:var(--mono);font-size:11px;margin:0 0 6px">${L.n ? `Live: ${L.n.toLocaleString('en-US')} trades · win ${pct(L.winRate)} · ${L.pBeatsBenchmark != null && L.pBeatsBenchmark < 0.05 ? `<span style="color:var(--pos)">beats ${pct2(bench)}</span>` : `not yet shown to beat ${pct2(bench)}`}${L.pBeatsBenchmark != null ? ` (p = ${L.pBeatsBenchmark})` : ''}` : 'No live trades yet.'}</div>
      ${tbl([['Book'], ['Trades', 'right'], ['Win', 'right'], ['95 % CI', 'right'], ['Expectancy', 'right'], ['Profit factor', 'right'], ['t', 'right'], ['Gate']],
        [statRow('All live', L, ''), statRow('All shadow', S, '')].concat(Object.entries(d.summ.byStrategy || {}).map(([k, v]) => statRow(k + ' · live', v.live, g[k] ? (g[k].pass ? '<span style="color:var(--pos)">live</span>' : 'shadow') : '—') + statRow(k + ' · shadow', v.shadow, ''))), 600)}
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">expectancy = average net result per trade after the spread, slippage and fees · a win rate alone can mislead · ~4,300 trades show 52 % beats 50.75 %; ~375 show 55 %</div>`
      : empty('Appears after the first session: win rate with its 95 % interval, a test against Medallion\'s 50.75 %, expectancy after costs, profit factor and t - live and shadow, per strategy.'));
    const gs = (d.bt && d.bt.strategies) || g, rules = (d.gate && d.gate.rules) || {};
    const gateC = card('Quality gate · nightly backtest', Object.keys(gs).length
      ? `${tbl([['Strategy'], ['Status'], ['Trades', 'right'], ['Win', 'right'], ['Expectancy', 'right'], ['t', 'right']], Object.entries(gs).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.pass ? '<span style="color:var(--pos)">LIVE</span>' : 'shadow'}</td><td style="text-align:right">${v.n == null ? '—' : v.n}</td><td style="text-align:right">${pct(v.winRate)}</td><td style="text-align:right">${bps(v.expectancyBps)}</td><td style="text-align:right">${v.tStat == null ? '—' : (+v.tStat).toFixed(2)}</td></tr>`), 480)}
         <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:6px">${d.bt && d.bt.days ? `replayed ${d.bt.days.length} sessions (${esc(d.bt.days[0])} … ${esc(d.bt.days[d.bt.days.length - 1])}) of real 1-minute bars · ` : ''}live needs ≥ ${rules.minTrades || 200} trades, expectancy ≥ ${rules.minExpectancyBps || 0.5} bps after costs, t ≥ ${rules.minTStat || 2}</div>`
      : empty('No backtest yet. Each night the last 10 sessions of real 1-minute bars run through the same engine; a strategy trades live (Alpaca paper) only with ≥ 200 trades, expectancy ≥ 0.5 bps after costs and t ≥ 2 - until then it trades in shadow.'));
    const days = Object.entries((d.summ && d.summ.byDay) || {}).sort((a, b) => b[0].localeCompare(a[0]));
    const byDay = days.length ? card('By day · live', tbl([['Day'], ['Trades', 'right'], ['P&L', 'right'], ['Win', 'right'], ['Expectancy', 'right']], days.map(([k, v]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${v.n}</td><td style="text-align:right">${usd(v.pnl)}</td><td style="text-align:right">${pct(v.winRate)}</td><td style="text-align:right">${bps(v.expectancyBps)}</td></tr>`), 420)) : '';
    const rulesC = card('Strategies & risk', `${tbl([['Strategy'], ['Family'], ['Looks for'], ['Holds']], Object.entries(STRATS).map(([k, v]) => `<tr><td>${k}</td><td>${v[0]}</td><td style="white-space:normal;min-width:240px">${v[1]}</td><td>${v[2]}</td></tr>`), 640)}
      <div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.7;margin-top:8px">$100,000 paper book, separate from the swing bot · 0.15 % of capital lost at a stop · ≤ 5 % per position, ≤ 25 positions, ≤ 150 % gross · entries 0940–1540 ET, flat at 1555 ET · no new entries after −1.5 % on the day · spread ≤ 8 bps, price ≥ $5, data ≤ 30 s old · market orders on the Alpaca paper account</div>`);
    // z186: SIGNAL vs COST - the move from the entry mid to the exit mid (the strategy's signal) against what the fills
    // cost on top. A losing strategy has either no signal (fix the idea) or a signal smaller than its cost (fix the
    // execution or the horizon) - this says which.
    const svRows = [];
    Object.entries((d.summ && d.summ.byStrategy) || {}).forEach(([k, v]) => ['live', 'shadow'].forEach(m => {
      const x = v && v[m];
      if (!x || !x.n || x.signalBps == null) return;
      const dx = x.diagnosis || '—', col = dx === 'edge' ? 'var(--pos)' : dx === 'signal smaller than cost' ? 'var(--amber)' : 'var(--neg)';
      svRows.push(`<tr><td>${esc(k)}${m === 'shadow' ? ' <span style="color:var(--ink-faint)">(shadow)</span>' : ''}</td><td style="text-align:right">${x.n.toLocaleString('en-US')}</td>`
        + `<td style="text-align:right">${bps(x.signalBps)}</td><td style="text-align:right">${x.signalT == null ? '—' : (+x.signalT).toFixed(2)}</td>`
        + `<td style="text-align:right">${bps(-x.costBps)}</td><td style="text-align:right">${bps(x.expectancyBps)}</td><td style="color:${col};white-space:normal">${esc(dx)}</td></tr>`);
    }));
    const sigCost = svRows.length ? card('Signal vs cost · why a strategy does or doesn\'t make money',
      tbl([['Strategy'], ['Trades', 'right'], ['Signal', 'right'], ['t', 'right'], ['Cost', 'right'], ['Net', 'right'], ['Reading']], svRows, 560)
      + `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px;line-height:1.5">signal = the price move from the entry mid to the exit mid in the trade's direction, before any spread, slippage or fee · cost = what the fills took on top · net = signal − cost · no signal: the idea doesn't predict at this horizon (cheaper execution won't save it) · signal smaller than cost: the idea works but the trading eats it (cheaper fills or a longer horizon could)</div>`) : '';
    return tiles + status + labCard(d.lab) + pos + act + stats + byMarketCard(d) + sigCost + gateC + byDay + rulesC;
  }

  function ledgerView(d) {
    const strategies = [...new Set(d.trades.map(t => t.strategy))].sort();
    let shown = d.trades.filter(t => (_ui.mode === 'all' || t.mode === _ui.mode) && (_ui.strat === 'all' || t.strategy === _ui.strat) && (_ui.kind === 'all' || kindOf(t, d) === _ui.kind));
    const nStock = d.trades.filter(t => kindOf(t, d) === 'stock').length, nFund = d.trades.length - nStock;
    const key = _ui.sort, num = ['net_bps', 'pnl', 'hold_sec', 'qty'].includes(key);
    shown = shown.slice().sort((a, b) => (num ? ((+a[key] || 0) - (+b[key] || 0)) : String(a[key] || '').localeCompare(String(b[key] || ''))) * _ui.dir);
    const book = bookTotals(d), scope = b => `${b.n.toLocaleString('en-US')} trades${b.loaded ? ' loaded' : b.asOf ? `, as of ${esc(etTime(b.asOf))} ET` : ''}`;
    const chip = (grp, val, label) => `<button class="quant-chip" data-grp="${grp}" data-val="${val}" style="font-family:var(--mono);font-size:10px;padding:4px 10px;margin:0 6px 6px 0;border:1px solid var(--rule);border-radius:12px;cursor:pointer;background:${_ui[grp] === val ? 'var(--amber)' : 'transparent'};color:${_ui[grp] === val ? '#000' : 'var(--ink-dim)'}">${label}</button>`;
    const acct = `<div class="company-card" style="margin:0 0 14px"><div style="display:flex;flex-wrap:wrap;gap:8px 22px;font-family:var(--mono);font-size:11px">
        <span style="color:var(--ink-faint)">Capital: <strong style="color:var(--ink)">$100,000</strong></span>
        <span style="color:var(--ink-faint)">Live realized: <strong>${usd(book.live.pnl)}</strong> (${scope(book.live)})</span>
        <span style="color:var(--ink-faint)">Shadow (simulated, not in the book): <strong>${usd(book.shadow.pnl)}</strong> (${scope(book.shadow)})</span>
      </div></div>`;
    const syms = [...new Set(d.trades.map(t => t.symbol).filter(Boolean))].sort();
    const totalTxt = d.total != null ? `${d.total.toLocaleString('en-US')} in all${d.totalLive != null ? ` (${d.totalLive.toLocaleString('en-US')} live · ${(d.total - d.totalLive).toLocaleString('en-US')} shadow)` : ''} · ${d.trades.length.toLocaleString('en-US')} loaded` : `${d.trades.length.toLocaleString('en-US')} loaded`;
    const more = d.total != null && d.trades.length < d.total;
    const tools = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 10px;font-family:var(--mono);font-size:10.5px">
        <input id="quant-tk" list="quant-tk-list" value="${esc(_ui.ticker || '')}" placeholder="Filter by symbol (e.g. NVDA)" style="width:190px;text-transform:uppercase;font-family:var(--mono);font-size:11px;padding:5px 8px">
        <datalist id="quant-tk-list">${syms.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <button class="btn btn-ghost" id="quant-tk-go" style="font-size:10px">Filter</button>${_ui.ticker ? '<button class="btn btn-ghost" id="quant-tk-clear" style="font-size:10px">✕ every symbol</button>' : ''}
        ${more ? `<button class="btn btn-ghost" id="quant-more" style="font-size:10px">Load ${Math.min(1000, d.total - d.trades.length).toLocaleString('en-US')} more</button><button class="btn btn-ghost" id="quant-all" style="font-size:10px">Load all ${d.total.toLocaleString('en-US')}</button>` : ''}
        ${shown.length > _ui.rows ? `<button class="btn btn-ghost" id="quant-rows" style="font-size:10px">Show all ${shown.length.toLocaleString('en-US')} rows</button>` : ''}
        <span style="color:var(--ink-faint)">${syms.length.toLocaleString('en-US')} symbols in what is loaded</span></div>`;
    const ledger = card(`Quant ledger · ${totalTxt}`, d.trades.length
      ? `${tools}<div>${chip('kind', 'all', `All ${d.trades.length.toLocaleString('en-US')}`)}${chip('kind', 'stock', `Stocks ${nStock.toLocaleString('en-US')}`)}${chip('kind', 'fund', `ETFs & funds ${nFund.toLocaleString('en-US')}`)}</div>
         <div>${chip('mode', 'all', 'All')}${chip('mode', 'live', 'Live')}${chip('mode', 'shadow', 'Shadow')}<span style="display:inline-block;width:10px"></span>${chip('strat', 'all', 'Every strategy')}${strategies.map(x => chip('strat', x, esc(x))).join('')}</div>
         ${tbl([['Closed (ET)', 'left', 'exit_ts'], ['Strategy', 'left', 'strategy'], ['Mode'], ['Symbol', 'left', 'symbol'], ['Side'], ['Qty', 'right', 'qty'], ['Entry', 'right'], ['Exit', 'right'], ['Held', 'right', 'hold_sec'], ['Net', 'right', 'net_bps'], ['$', 'right', 'pnl'], ['Why out']],
           shown.slice(0, _ui.rows).map(t => `<tr><td>${esc(etTime(t.exit_ts))}</td><td>${esc(t.strategy)}</td><td>${t.mode === 'shadow' ? '<span style="color:var(--ink-faint)">shadow</span>' : esc(t.mode)}</td><td>${esc(t.symbol)} <span style="color:var(--ink-faint);font-size:9px">${kindOf(t, d) === 'fund' ? 'fund' : 'stock'}</span></td><td>${esc(t.side)}</td><td style="text-align:right">${t.qty}</td><td style="text-align:right">$${(+t.entry_px).toFixed(2)}</td><td style="text-align:right">$${(+t.exit_px).toFixed(2)}</td><td style="text-align:right">${Math.round((t.hold_sec || 0) / 60)} min</td><td style="text-align:right">${bps(t.net_bps)}</td><td style="text-align:right">${usd(t.pnl)}</td><td style="color:var(--ink-faint)">${esc(t.reason_out)}</td></tr>`), 900)}`
      : empty('No quant trades yet. Every closed trade lands here - live (Alpaca paper fills) and shadow (simulated, for strategies the gate hasn\'t passed) - with entry and exit, hold time, net bps after costs, dollars and why it closed.'),
      d.src ? `source: ${d.src}${shown.length > _ui.rows ? ` · showing ${_ui.rows.toLocaleString('en-US')} of ${shown.length.toLocaleString('en-US')}` : ''} · tap a column to sort` : '');
    const note = `<div class="company-card" style="border-left:3px solid var(--ink-faint)"><div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.7"><strong style="color:var(--ink)">Separate books:</strong> this ledger is the quant book's alone (TRAPP2-QUANT, Supabase quant_trades). The swing bot's trades live on Bets and never mix with these; shadow trades are simulated and never count toward the book.</div></div>`;
    return acct + ledger + note;
  }

  async function renderPage() {
    const body = document.getElementById('quant-body');
    if (!body) return;
    if (!body.innerHTML.trim()) body.innerHTML = empty('Loading the quant book…');
    const d = await loadAll();
    const v = _ui.view === 'ledger' ? 'ledger' : 'portfolio';
    const btn = (id, label) => `<button class="quant-view-btn" data-view="${id}" style="font-family:var(--mono);font-size:11px;padding:8px 18px;border:none;cursor:pointer;background:${v === id ? 'var(--amber)' : 'transparent'};color:${v === id ? '#000' : 'var(--ink-dim)'};font-weight:${v === id ? '700' : '400'}">${label}</button>`;
    const toggle = `<div style="display:flex;gap:0;margin:0 0 18px;border:1px solid var(--rule);border-radius:8px;overflow:hidden;width:fit-content">${btn('portfolio', '◆ Portfolio')}${btn('ledger', `▤ Ledger (${d.trades.length})`)}</div>`;
    body.innerHTML = toggle + (v === 'ledger' ? ledgerView(d) : portfolioView(d));
    body.querySelectorAll('.quant-view-btn').forEach(b => b.addEventListener('click', () => { _ui.view = b.dataset.view; renderPage(); }));
    body.querySelectorAll('.quant-chip').forEach(b => b.addEventListener('click', () => { _ui[b.dataset.grp] = b.dataset.val; renderPage(); }));
    // z331: the ledger's symbol filter, load more / all, every row
    const tk = body.querySelector('#quant-tk');
    const goTk = () => { _ui.ticker = String(tk.value || '').trim().toUpperCase(); _ui.limit = 1000; _ui.rows = 300; renderPage(); };
    body.querySelector('#quant-tk-go')?.addEventListener('click', goTk);
    tk?.addEventListener('keydown', e => { if (e.key === 'Enter') goTk(); });
    body.querySelector('#quant-tk-clear')?.addEventListener('click', () => { _ui.ticker = ''; _ui.limit = 1000; renderPage(); });
    body.querySelector('#quant-more')?.addEventListener('click', () => { _ui.limit = (_ui.limit || 1000) + 1000; renderPage(); });
    body.querySelector('#quant-all')?.addEventListener('click', () => { _ui.limit = 50000; renderPage(); });
    body.querySelector('#quant-rows')?.addEventListener('click', () => { _ui.rows = Infinity; renderPage(); });
    body.querySelectorAll('.quant-sort').forEach(th => th.addEventListener('click', () => { const c = th.dataset.col; if (_ui.sort === c) _ui.dir = -_ui.dir; else { _ui.sort = c; _ui.dir = -1; } renderPage(); }));
  }

  setInterval(() => {
    const panel = document.querySelector('.tab-panel[data-panel="quant"]');
    if (panel && panel.classList.contains('active')) renderPage();
  }, 60000);
  window.QuantDesk = { renderPage, render: renderPage };
})();
