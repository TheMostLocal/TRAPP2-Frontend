/* ==========================================================================
   optionshub.js — EVERY OPTIONS CHAIN IN ONE PLACE (z125). Load after app.js.

   Lists each ticker TRAPP2-OPTIONS keeps a chain for (manifest.json + summary.json)
   with its read: spot, ATM IV (30-day when known), expected move, IV rank, 25Δ
   skew, term slope, put/call open interest, max pain, quote quality, unusual
   prints and when the chain was last fetched. Tap a ticker for its full chain in
   Valuation → Options (Greeks, surfaces, Find a contract). A ticker that isn't
   covered can be requested (options.yml dispatch; token with Actions: write on
   TRAPP2-OPTIONS). Shown as Stock Book & Valuation → Options, and as the Stock
   Book's Options section (which listed OCC contract rows — the books hold none).
   Columns sort like the Stock Book: text A→Z first, numbers high→low first.
   z208: a chain TRAPP2-OPTIONS fetched with no live quotes (summary noQuotes - Yahoo's overnight answers: bid = ask = 0
   and placeholder IVs) shows no IV, move, rank, skew or slope (amber quotes cell, hover says why); it sorts last.
   z361 (SR-229): an expected move runs to the listed expiry closest to 30 days out - 16 days for most names, 30 for some,
   79 for a few - so its days stand beside it, and the column sorts on each move put on 30 days, not on unlike numbers.
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const API = () => (typeof GH_API_REPOS !== 'undefined' ? GH_API_REPOS : 'https://api.github.com/repos/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v == null || v === '' || !isFinite(+v)) ? null : +v;
  const S = { data: null, at: 0, sort: 'ticker', dir: 'asc', q: '', limit: 300, ux: { side: '', style: '', all: false }, chains: {}, open: new Set() };   // z196: ~2,300 chains - render 300 at a time; z341: the unusual board, opened rows
  const COLS = [
    ['ticker', 'Ticker', 'text'], ['spot', 'Spot', 'num'], ['iv', 'ATM IV', 'num'], ['move', 'Exp. move', 'num'],
    ['rank', 'IV rank', 'num'], ['skew', '25Δ skew', 'num'], ['slope', 'Term slope', 'num'], ['pcoi', 'Put/Call OI', 'num'],
    ['pain', 'Max pain', 'num'], ['quality', 'Quotes', 'num'], ['unusual', 'Unusual', 'num'], ['asOf', 'Updated', 'num'],
  ];

  async function load(force) {
    if (!force && S.data && Date.now() - S.at < 10 * 60 * 1000) return S.data;
    const base = RAW() + '/TRAPP2-OPTIONS/main/data/options/';
    const get = async f => { try { const r = await fetch(`${base}${f}?_v=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    const [summ, man] = await Promise.all([get('summary.json'), get('manifest.json')]);
    const st = (summ && summ.tickers) || {};
    const all = new Set([...((man && man.tickers) || []), ...Object.keys(st)].map(t => String(t).toUpperCase()).filter(t => t !== 'RUN_REPORT' && !t.startsWith('_')));
    const at = (summ && Date.parse(summ.asOf)) || Date.now();       // the summary counts its days from here
    const rows = [...all].map(t => {
      const s = st[t] || {}, m30 = s.expectedMove30Pct != null, near = m30 ? null : dteOf(s.nearestExpiry, at);
      return { ticker: t, spot: num(s.spot), iv: num(s.atmIv30 != null ? s.atmIv30 : s.atmIv), ivBasis: s.atmIv30 != null ? `${s.dte30 || 30}-day` : (s.nearestExpiry ? `nearest (${s.nearestExpiry})` : ''),
               move: num(m30 ? s.expectedMove30Pct : s.expectedMovePct), moveDays: m30 ? num(s.dte30) || 30 : near == null ? null : Math.max(1, near), rank: num(s.ivRank && s.ivRank.rank), rankN: s.ivRank ? s.ivRank.n : null,
               skew: num(s.skew25), slope: num(s.termSlope), pcoi: num(s.putCallOI), pain: num(s.maxPain), quality: num(s.quoteQualityPct),
               unusual: Array.isArray(s.unusual) ? s.unusual.length : null, expiries: num(s.expiries), asOf: s.asOf ? Date.parse(s.asOf) : null, hasRead: !!st[t],
               noQ: !!s.noQuotes };
    });
    // z208: no live quotes behind the chain - its volatility figures are not readings
    rows.forEach(r => { if (r.noQ) { r.iv = r.move = r.rank = r.skew = r.slope = null; } });
    rows.forEach(r => { r.move30 = moveOn30(r.move, r.moveDays); });
    // z341: every unusual print across the chains, with the ticker's spot (the summary's own list per ticker)
    // z350 (SR-179): a chain left over from an earlier session says so, and its prints aren't today's
    const sessOf = s => (s && s.session) || (s && s.asOf ? etDay(Date.parse(s.asOf)) : null);
    const newest = (summ && summ.session) || Object.values(st).map(sessOf).filter(Boolean).sort().pop() || null;
    rows.forEach(r => { r.session = sessOf(st[r.ticker]); r.old = !!(r.session && newest && r.session < newest); });
    const prints = [];
    for (const [t, s] of Object.entries(st)) {
      if (newest && sessOf(s) < newest) continue;
      for (const u of (Array.isArray(s.unusual) ? s.unusual : [])) if (isLive(u.expiry)) prints.push(Object.assign({ ticker: String(t).toUpperCase(), spot: num(s.spot) }, u));
    }
    S.data = { rows, prints, session: newest, old: rows.filter(r => r.old).length, asOf: (summ && summ.asOf) || (man && man.asOf) || null, ok: !!(summ || man) };
    S.at = Date.now();
    return S.data;
  }

  // ---------------- z341: the actual contracts (Collin 12-29: 'show the actual contracts, highlight the unusual ones,
  // most popular per style') ----------------
  const STYLES = [['short', 'Short-dated', 0, 7], ['swing', 'Swing', 8, 45], ['position', 'Position', 46, 180], ['leaps', 'LEAPS', 181, 1e9]];
  // z350: days counted on New York's calendar, and an expiry is over at its day's close (the chain page's rule, app.js)
  const etDay = ms => { try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } };
  const dteOf = (iso, at = Date.now()) => { const d = Date.parse(String(iso || '').slice(0, 10) + 'T00:00:00Z'); return isFinite(d) ? Math.round((d - Date.parse(etDay(at) + 'T00:00:00Z')) / 864e5) : null; };
  // z361: a move grows with the square root of its days, so this is the same volatility over 30 of them
  const moveOn30 = (move, days) => (move == null || !(days > 0) ? null : move * Math.sqrt(30 / days));
  const isLive = iso => { const n = dteOf(iso); return n != null && (n > 0 || (n === 0 && (typeof _optDayOver !== 'function' || !_optDayOver()))); };
  const styleOf = dte => (dte == null ? null : (STYLES.find(([, , lo, hi]) => dte >= lo && dte <= hi) || [])[0] || null);
  const styleName = k => ((STYLES.find(x => x[0] === k) || [])[1] || '—');
  const moneyness = (strike, spot, type) => { if (!spot || !strike) return null; const m = (strike - spot) / spot; return type === 'put' ? -m : m; };   // + = out of the money
  // z350: the pipeline's own rule (fetch_options.py unusual_activity), so a row's ⚡ and the board above it agree
  const isUnusual = c => c.volume >= 500 && c.volume >= 2 * Math.max(c.openInterest || 0, 1);
  function contractsOf(chain) {
    const out = [];
    for (const e of (chain && chain.expiries) || []) {
      if (!isLive(e.expiry)) continue;                       // z350: SPY's table opened on that morning's dead contracts
      const dte = dteOf(e.expiry);
      for (const [type, list] of [['call', e.calls], ['put', e.puts]]) for (const c of list || []) {
        const vol = num(c.volume) || 0, oi = num(c.openInterest) || 0;
        out.push({ expiry: e.expiry, dte, style: styleOf(dte), type, strike: num(c.strike), bid: num(c.bid), ask: num(c.ask), mid: num(c.mid), last: num(c.last),
                   volume: vol, openInterest: oi, volOi: oi ? vol / oi : null, iv: num(c.iv), delta: num(c.delta) });
      }
    }
    return out;
  }
  function popularByStyle(list, n = 3) {
    const by = {};
    for (const [k] of STYLES) by[k] = list.filter(c => c.style === k && c.volume > 0).sort((a, b) => b.volume - a.volume || b.openInterest - a.openInterest).slice(0, n);
    return by;
  }
  async function chainOf(t) {
    const c = S.chains[t];
    if (c && Date.now() - c.at < 10 * 60000) return c.doc;
    let doc = null;
    try { const r = await fetch(`${RAW()}/TRAPP2-OPTIONS/main/data/options/${encodeURIComponent(t)}.json?_v=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' }); doc = r.ok ? await r.json() : null; } catch (e) { doc = null; }
    S.chains[t] = { at: Date.now(), doc };
    return doc;
  }
  const $2 = v => (v == null ? '—' : '$' + v.toFixed(2));
  const kfmt = v => (v == null ? '—' : v >= 1e4 ? (v / 1e3).toFixed(0) + 'k' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(Math.round(v)));
  function contractRow(c, spot) {
    const m = moneyness(c.strike, spot, c.type), u = isUnusual(c);
    const col = c.type === 'call' ? 'var(--pos)' : 'var(--neg)';
    return `<tr${u ? ' style="background:rgba(212,162,76,0.10)"' : ''}>
      <td style="white-space:nowrap">${esc(c.expiry)} <span style="color:var(--ink-faint)">${c.dte != null ? c.dte + 'd' : ''}</span></td>
      <td style="color:${col};font-weight:700">${c.type === 'call' ? 'CALL' : 'PUT'}</td>
      <td>${c.strike != null ? c.strike : '—'}${m != null ? ` <span style="color:var(--ink-faint)" title="${m >= 0 ? 'out of' : 'in'} the money by ${(Math.abs(m) * 100).toFixed(1)} %">${m >= 0 ? '+' : '−'}${(Math.abs(m) * 100).toFixed(1)}% ${m >= 0 ? 'OTM' : 'ITM'}</span>` : ''}</td>
      <td>${$2(c.bid)} / ${$2(c.ask)}</td><td>${$2(c.mid != null ? c.mid : c.last)}</td>
      <td style="text-align:right">${kfmt(c.volume)}</td><td style="text-align:right">${kfmt(c.openInterest)}</td>
      <td style="text-align:right;${u ? 'color:var(--amber);font-weight:700' : ''}" title="volume ÷ open interest">${c.openInterest > 0 && c.openInterest < 10 ? 'new' : c.volOi != null ? c.volOi.toFixed(1) + '×' : '—'}${u ? ' ⚡' : ''}</td>
      <td style="text-align:right">${c.iv != null ? (c.iv * 100).toFixed(0) + '%' : '—'}</td><td style="text-align:right">${c.delta != null ? c.delta.toFixed(2) : '—'}</td></tr>`;
  }
  const CH = `<thead><tr><th>Expiry</th><th>Type</th><th>Strike</th><th>Bid / ask</th><th>Mid</th><th style="text-align:right">Volume</th><th style="text-align:right">Open int.</th><th style="text-align:right">Vol / OI</th><th style="text-align:right">IV</th><th style="text-align:right">Delta</th></tr></thead>`;
  async function detailHtml(t) {
    const chain = await chainOf(t);
    if (!chain) return `<div style="font-size:10px;color:var(--ink-faint)">The chain for ${esc(t)} couldn't be read.</div>`;
    const spot = num(chain.spot), list = contractsOf(chain), pop = popularByStyle(list), unusual = list.filter(isUnusual).sort((a, b) => b.volume - a.volume).slice(0, 8);
    const block = (title, rows, note) => `<div style="margin:6px 0 10px"><div style="font-size:9px;letter-spacing:.08em;color:var(--ink-dim);text-transform:uppercase;margin-bottom:3px">${title}</div>${rows.length
      ? `<div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:640px;font-size:10.5px">${CH}<tbody>${rows.map(c => contractRow(c, spot)).join('')}</tbody></table></div>` : `<div style="font-size:10px;color:var(--ink-faint)">${note}</div>`}</div>`;
    return `<div style="padding:8px 4px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:10px;color:var(--ink-dim)"><b style="color:var(--ink)">${esc(t)}</b> spot ${$2(spot)} · ${list.length.toLocaleString()} contracts on ${((chain.expiries || []).length)} expiries · as of ${esc(when(chain.asOf ? Date.parse(chain.asOf) : null))}
        <a href="#" data-oh-open="${esc(t)}" style="margin-left:auto;color:var(--amber)">Full chain, Greeks, surface →</a></div>
      ${block('Unusual - 500 contracts or more, at least twice the open interest (⚡)', unusual, 'Nothing unusual on this chain today.')}
      ${STYLES.map(([k, name, lo, hi]) => block(`Most traded · ${name} (${hi > 1e8 ? `${lo}+` : `${lo}-${hi}`} days)`, pop[k], `No ${name.toLowerCase()} contracts traded today.`)).join('')}
    </div>`;
  }
  function boardHtml(d) {
    const all = (d.prints || []).map(u => { const dte = dteOf(u.expiry); return Object.assign({}, u, { dte, style: styleOf(dte) }); });
    const f = all.filter(u => (!S.ux.side || u.type === S.ux.side) && (!S.ux.style || u.style === S.ux.style))
      .sort((a, b) => (num(b.volume) || 0) - (num(a.volume) || 0) || (num(b.volOi) || 0) - (num(a.volOi) || 0));   // biggest first: the ratio is the flag, the volume the size
    const shown = S.ux.all ? f : f.slice(0, 25);
    const cnt = k => all.filter(u => u.style === k).length;
    const btn = (key, val, label) => `<button class="seg-btn${S.ux[key] === val ? ' active' : ''}" data-oh-ux="${key}:${val}" style="font-size:9.5px">${label}</button>`;
    return `<div class="company-card" style="margin:0 0 12px;font-family:var(--mono)">
      <div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center">
        <span style="font-size:10px;letter-spacing:.12em;color:var(--ink-dim)">UNUSUAL ACTIVITY · ${all.length.toLocaleString()} CONTRACTS ON ${new Set(all.map(u => u.ticker)).size.toLocaleString()} TICKERS</span>
        <span class="seg-control">${btn('side', '', 'All')}${btn('side', 'call', 'Calls')}${btn('side', 'put', 'Puts')}</span>
        <span class="seg-control">${btn('style', '', 'Any style')}${STYLES.map(([k, n]) => btn('style', k, `${n} ${cnt(k)}`)).join('')}</span>
      </div>
      <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:6px"><table class="sb-table" style="width:100%;min-width:640px;font-size:10.5px"><thead><tr><th>Ticker</th><th>Type</th><th>Strike</th><th>Expiry</th><th>Style</th><th style="text-align:right">Volume</th><th style="text-align:right">Open int.</th><th style="text-align:right">Vol / OI</th><th style="text-align:right">IV</th></tr></thead><tbody>
        ${shown.map(u => { const m = moneyness(num(u.strike), u.spot, u.type), col = u.type === 'call' ? 'var(--pos)' : 'var(--neg)', vo = num(u.volOi);
          return `<tr><td><a href="#" data-oh-x="${esc(u.ticker)}" style="color:var(--amber);font-weight:700;text-decoration:none">${esc(u.ticker)}</a></td><td style="color:${col};font-weight:700">${u.type === 'call' ? 'CALL' : 'PUT'}</td>
            <td>${esc(u.strike)}${m != null ? ` <span style="color:var(--ink-faint)">${m >= 0 ? '+' : '−'}${(Math.abs(m) * 100).toFixed(1)}% ${m >= 0 ? 'OTM' : 'ITM'}</span>` : ''}</td>
            <td style="white-space:nowrap">${esc(u.expiry)} <span style="color:var(--ink-faint)">${u.dte != null ? u.dte + 'd' : ''}</span></td><td>${esc(styleName(u.style))}</td>
            <td style="text-align:right">${kfmt(num(u.volume))}</td><td style="text-align:right">${kfmt(num(u.openInterest))}</td>
            <td style="text-align:right;${vo >= 5 ? 'color:var(--amber);font-weight:700' : ''}" title="volume ÷ open interest">${num(u.openInterest) != null && num(u.openInterest) < 10 ? `new <span style="color:var(--ink-faint);font-weight:400">(OI ${num(u.openInterest)})</span>` : vo != null ? vo.toFixed(1) + '×' : '—'}</td><td style="text-align:right">${num(u.iv) != null ? (num(u.iv) * 100).toFixed(0) + '%' : '—'}</td></tr>`; }).join('')
          || `<tr><td colspan="9" style="color:var(--ink-faint)">No unusual prints${S.ux.side || S.ux.style ? ' for this filter' : ''} in today's chains.</td></tr>`}
      </tbody></table></div>
      ${f.length > 25 ? `<button class="btn btn-ghost" data-oh-uxall style="font-size:10px;margin-top:6px">${S.ux.all ? 'Show fewer' : `Show all ${f.length.toLocaleString()}`}</button>` : ''}
      <div style="font-size:9px;color:var(--ink-faint);margin-top:6px;line-height:1.5">${d.session ? `The ${esc(d.session)} session${d.old ? ` · ${d.old.toLocaleString()} chain${d.old === 1 ? '' : 's'} left over from an earlier one ${d.old === 1 ? 'is' : 'are'} not on this board` : ''}. ` : ''}Unusual = TRAPP2-OPTIONS' flag: 500 contracts or more and at least twice the open interest - new positions, not churn; biggest first ('new' = open interest under 10, a fresh strike). Style by days to expiry: Short-dated ≤ 7, Swing 8-45, Position 46-180, LEAPS 181+. OTM / ITM against the ticker's spot. Tap a ticker for its contracts.</div>
    </div>`;
  }

  const pct1 = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
  const pts = v => v == null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)} pts`;
  const when = t => { if (!t) return '—'; const d = new Date(t); if (!isFinite(d)) return '—';   // z343 (SR-201): in ET, and saying so
    try { return d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; } catch (e) { return d.toLocaleString(); } };
  function cell(r, k) {
    switch (k) {
      case 'ticker': return `<button type="button" data-oh-x="${esc(r.ticker)}" title="Its contracts: unusual and most traded by style" style="background:none;border:none;color:var(--ink-dim);cursor:pointer;padding:0 4px 0 0;font-size:10px">${S.open.has(r.ticker) ? '▾' : '▸'}</button><a href="#" data-oh-open="${esc(r.ticker)}" style="color:var(--amber);font-weight:700;text-decoration:none;border-bottom:1px dotted var(--amber)">${esc(r.ticker)}</a>`;
      case 'spot': return r.spot == null ? '—' : '$' + r.spot.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case 'iv': return r.iv == null ? '—' : `<span title="${esc(r.ivBasis)}">${pct1(r.iv)}</span>`;
      case 'move': return r.move == null ? '—' : `<span title="${r.moveDays ? `By the expiry closest to 30 days out, ${r.moveDays} day${r.moveDays === 1 ? '' : 's'} away.${r.moveDays === 30 ? '' : ` Over 30 days it would be ±${r.move30.toFixed(2)}%, and the column sorts on that.`}` : 'The file does not say how many days it covers, so it sorts last.'}">±${r.move.toFixed(2)}%${r.moveDays ? ` <span style="color:var(--ink-faint)">in ${r.moveDays}d</span>` : ''}</span>`;
      case 'rank': return r.rank != null ? r.rank.toFixed(0) : `<span style="color:var(--ink-faint)" title="IV rank needs 20 days of surface history">${r.rankN != null ? r.rankN + '/20 d' : '—'}</span>`;
      case 'skew': return `<span style="color:${r.skew == null ? 'inherit' : r.skew > 0.03 ? 'var(--neg)' : r.skew < 0 ? 'var(--pos)' : 'inherit'}">${pts(r.skew)}</span>`;
      case 'slope': return `<span style="color:${r.slope != null && r.slope < -0.01 ? 'var(--neg)' : 'inherit'}">${pts(r.slope)}</span>`;
      case 'pcoi': return r.pcoi == null ? '—' : r.pcoi.toFixed(2);
      case 'pain': return r.pain == null ? '—' : '$' + r.pain.toLocaleString();
      case 'quality': return r.noQ ? `<span style="color:var(--amber)" title="Fetched with no live quotes (Yahoo's overnight answer: bid = ask = 0) - no volatility read until the next chain with quotes">${r.quality == null ? '—' : r.quality.toFixed(0) + '%'} · none live</span>` : (r.quality == null ? '—' : r.quality.toFixed(0) + '%');
      case 'unusual': return r.unusual == null ? '—' : r.unusual ? `<span style="color:var(--amber)">${r.unusual}</span>` : '0';
      case 'asOf': return r.old ? `<span style="color:var(--amber)" title="From the ${esc(r.session)} session - newer chains have been fetched since">${when(r.asOf)} · earlier session</span>` : when(r.asOf);
    }
    return '—';
  }
  function sorted(rows) {
    const col = COLS.find(c => c[0] === S.sort) || COLS[0], isNum = col[2] === 'num';
    const tk = (a, b) => a.ticker.localeCompare(b.ticker, undefined, { numeric: true }), key = S.sort === 'move' ? 'move30' : S.sort;   // z361: like for like
    return rows.slice().sort((a, b) => {
      const av = a[key], bv = b[key];
      if (av == null && bv == null) return tk(a, b);
      if (av == null) return 1;
      if (bv == null) return -1;
      const c = isNum ? av - bv : String(av).localeCompare(String(bv), undefined, { sensitivity: 'base', numeric: true });
      return (S.dir === 'desc' ? -c : c) || tk(a, b);
    });
  }

  // z361: the printed moves are not in order when the rows run to different days, so the page says what the order is
  function sortNote(rows) {
    if (S.sort !== 'move') return '';
    const d = rows.filter(r => r.move != null && r.moveDays).map(r => r.moveDays), lo = Math.min(...d), hi = Math.max(...d);
    return d.length && lo !== hi ? `<div id="oh-sortnote" style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin:0 0 8px;line-height:1.5">Sorted as if every expected move ran 30 days. The moves shown cover ${lo} to ${hi} days, so they won't read in order.</div>` : '';
  }

  async function render(host, opts) {
    if (!host) return;
    opts = opts || {};
    if (!S.data) host.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);padding:20px 0">Loading the options summary…</div>';
    const d = await load(opts.force);
    if (!host.isConnected) return;
    const q = S.q.trim().toUpperCase();
    const all = sorted(d.rows.filter(r => !q || r.ticker.includes(q)));
    const rows = all.slice(0, S.limit);
    const icon = k => S.sort !== k ? '<span class="sort-icon">↕</span>' : `<span class="sort-icon active">${S.dir === 'asc' ? '↑' : '↓'}</span>`;
    host.innerHTML = boardHtml(d) + `<div class="company-card" style="margin:0 0 12px;font-family:var(--mono)">
        <div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center">
          <span style="font-size:10px;letter-spacing:.12em;color:var(--ink-dim)">OPTIONS · ${d.rows.length} TICKER${d.rows.length === 1 ? '' : 'S'} WITH A CHAIN</span>
          <span style="font-size:10px;color:var(--ink-faint)">TRAPP2-OPTIONS · summary ${esc(when(d.asOf ? Date.parse(d.asOf) : null))}</span>
          <input id="oh-q" class="sb-search" placeholder="filter ticker" value="${esc(S.q)}" style="max-width:140px;font-size:11px;padding:4px 8px">
          <span style="margin-left:auto;display:${localStorage.getItem('valuatio.github.token') ? 'flex' : 'none'};gap:6px;align-items:center">
            <input id="oh-req" placeholder="add a ticker" style="width:100px;font-size:11px;padding:4px 8px;font-family:var(--mono)">
            <button id="oh-req-btn" class="btn btn-ghost" style="padding:3px 9px;font-size:10px">Request chain</button>
          </span>
        </div>
        <div id="oh-msg" style="font-size:10px;color:var(--ink-dim);margin-top:6px">${d.ok ? 'Tap a ticker for its full chain (Valuation → Options): Greeks, IV surface, Find a contract.' : '<span style="color:var(--red)">Couldn\'t reach TRAPP2-OPTIONS — check the connection and refresh.</span>'}</div>
      </div>
      ${sortNote(all)}<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:760px">
        <thead><tr>${COLS.map(([k, l]) => `<th class="sortable" data-oh-sort="${k}" style="cursor:pointer;white-space:nowrap">${l}${icon(k)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr data-oh-row="${esc(r.ticker)}">${COLS.map(([k]) => `<td style="white-space:nowrap">${cell(r, k)}</td>`).join('')}</tr>${S.open.has(r.ticker) ? `<tr data-oh-xrow="${esc(r.ticker)}"><td colspan="${COLS.length}" style="background:var(--bg-elev)"><div style="font-size:10px;color:var(--ink-faint)">Loading ${esc(r.ticker)}'s contracts…</div></td></tr>` : ''}`).join('') || `<tr><td colspan="${COLS.length}" style="color:var(--ink-faint)">No ticker matches "${esc(S.q)}".</td></tr>`}</tbody>
      </table></div>
      ${all.length > rows.length ? `<div style="margin-top:8px;display:flex;gap:8px;align-items:center;font-family:var(--mono);font-size:10px;color:var(--ink-dim)">Showing ${rows.length} of ${all.length} - filter or sort to narrow, or <button class="btn btn-ghost" id="oh-more" style="padding:3px 9px;font-size:10px">show ${Math.min(300, all.length - rows.length)} more</button></div>` : ''}
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px;line-height:1.5">ATM IV: at-the-money implied volatility from mid prices on the parity forward (the listed expiry closest to 30 days out) · expected move: ±1 standard deviation by that expiry, with its days beside it; the column sorts on every move put on 30 days (move × √(30 ÷ days)) · IV rank: today's ATM IV within its own history (needs 20 days) · 25Δ skew: put wing − call wing (positive = downside demand) · term slope: 90-day − 30-day ATM IV (negative = inverted, near-term stress) · quotes: share of clean two-sided quotes · unusual: strikes trading ≥ 500 contracts and ≥ 2× open interest.</div>`;
    host.querySelectorAll('[data-oh-sort]').forEach(th => th.onclick = () => {
      const k = th.dataset.ohSort, isNum = (COLS.find(c => c[0] === k) || [])[2] === 'num';
      if (S.sort === k) S.dir = S.dir === 'asc' ? 'desc' : 'asc'; else { S.sort = k; S.dir = isNum ? 'desc' : 'asc'; }
      render(host, opts);
    });
    host.querySelectorAll('[data-oh-open]').forEach(a => a.onclick = e => { e.preventDefault(); openChain(a.dataset.ohOpen); });
    // z341: a ticker's contracts open under its row (from the board too); filters on the unusual board
    host.querySelectorAll('[data-oh-x]').forEach(b => b.onclick = e => {
      e.preventDefault();
      const t = b.dataset.ohX;
      if (S.open.has(t)) S.open.delete(t); else S.open.add(t);
      if (S.open.has(t) && !d.rows.slice(0, S.limit).some(r => r.ticker === t)) { S.q = t; }   // from the board: bring its row into view
      render(host, opts);
    });
    host.querySelectorAll('[data-oh-xrow]').forEach(async tr => {
      const t = tr.dataset.ohXrow, html = await detailHtml(t);
      if (!tr.isConnected) return;
      tr.firstElementChild.innerHTML = html;
      tr.querySelectorAll('[data-oh-open]').forEach(a => a.onclick = e => { e.preventDefault(); openChain(a.dataset.ohOpen); });
    });
    host.querySelectorAll('[data-oh-ux]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.ohUx.split(':'); S.ux[k] = v; render(host, opts); });
    const uxa = host.querySelector('[data-oh-uxall]');
    if (uxa) uxa.onclick = () => { S.ux.all = !S.ux.all; render(host, opts); };
    const more = host.querySelector('#oh-more');
    if (more) more.onclick = () => { S.limit += 300; render(host, opts); };
    const qi = host.querySelector('#oh-q');
    if (qi) qi.oninput = () => { S.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { render(host, opts).then(() => { const n = host.querySelector('#oh-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 250); };
    const rb = host.querySelector('#oh-req-btn'), ri = host.querySelector('#oh-req');
    if (rb && ri) rb.onclick = () => request(ri.value, rb, host.querySelector('#oh-msg'));
  }

  async function openChain(t) {
    const tk = String(t || '').toUpperCase();
    if (!tk) return;
    const inp = document.getElementById('ticker');
    if (inp) inp.value = tk;
    if (typeof switchTab === 'function') switchTab('valuation');
    try { if (typeof loadValuation === 'function') await loadValuation(); } catch (e) {}
    const b = document.querySelector('.val-subtab[data-subtab="options"]');
    if (b) b.click();
  }

  async function request(raw, btn, msg) {
    const tk = String(raw || '').trim().toUpperCase();
    const say = m => { if (msg) msg.textContent = m; };
    if (!/^[A-Z0-9.\-^=]{1,15}$/.test(tk)) return say('Type a ticker to request (e.g. MSFT).');
    if (S.data && S.data.rows.some(r => r.ticker === tk)) return say(`${tk} already has a chain — tap it in the list.`);
    const token = localStorage.getItem('valuatio.github.token');
    if (!token) return say('Needs the GitHub token (Home → Connections) with Actions: write on TRAPP2-OPTIONS.');
    btn.disabled = true;
    try {
      const r = await fetch(`${API()}/TRAPP2-OPTIONS/actions/workflows/options.yml/dispatches`, { method: 'POST',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ ref: 'main', inputs: { tickers: tk } }) });
      if (r.status === 204) say(`Requested ${tk} — its chain appears here in about 3–6 minutes and stays covered.`);
      else { say(r.status === 403 ? 'The token lacks Actions: write on TRAPP2-OPTIONS.' : `Request failed (HTTP ${r.status}).`); btn.disabled = false; }
    } catch (e) { say('Request failed: ' + e.message); btn.disabled = false; }
  }

  window.OptionsHub = { render, load, openChain, _state: S };
  if (typeof window !== 'undefined') window._optionsHub = Object.assign(window._optionsHub || {}, { contractsOf, popularByStyle, isUnusual, styleOf, moneyness, boardHtml, detailHtml, moveOn30, cell, sorted, sortNote, _S: S });   // z341: for the tests
})();
