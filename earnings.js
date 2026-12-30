/* ==========================================================================
   earnings.js — EARNINGS (z136). Data & Research → Earnings, and each asset's own earnings
   on its Valuation page. Load after app.js.

   Data: TRAPP2-ANALYTICS/data/earnings (pipeline: fetch_index_members.py → fetch_earnings.py →
   build_earnings_season.py, run 0900 / 1730 / 2100 ET).
   • The season, bottom-up: for the S&P 500, Nasdaq-100 or Dow 30 — per sector, per group
     (Cyclicals / Near-Cyclicals / Defensives) and in total: # reported, % reported, % beating
     (reported EPS > estimate), % missing (<; equal = in line), aggregate surprise
     (Σ (actual − estimate) × shares ÷ Σ |estimate| × shares) and the return since the quarter
     end (sector SPDR minus the index; the index row absolute).
   • Blended quarterly EPS for the index (reported where out, else the estimate), tracked daily
     from the day the pipeline started.
   • This week's reports (before the open / after the close) and the latest results.
   • Per asset: the next report and its estimate, and the last reports with surprises.
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const BASE = () => `${RAW()}/TRAPP2-ANALYTICS/main/data/earnings/`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GROUPS = [['Cyclicals', ['Technology', 'Consumer Discretionary', 'Industrials', 'Basic Materials', 'Communication Services']],
                  ['Near-Cyclicals', ['Financials', 'Real Estate', 'Energy']], ['Defensives', ['Healthcare', 'Consumer Staples', 'Utilities']]];
  const S = { season: null, hist: null, at: 0, ix: 'SPY', sector: '', tick: {}, cal: null, uni: null, calAt: 0, more: {} };
  // z340 (Collin 12-29: 'all companies; keep the index filters; get all reports and numbers; more indexes'): every
  // company with earnings on file (calendar.json - the books' equities and every index member), not only an index
  async function loadAll() {
    if (S.cal && Date.now() - S.calAt < 5 * 60000) return;
    try { S.cal = await getJSON('calendar.json'); } catch (e) { S.cal = null; }
    try { S.uni = await getJSON('universe.json'); } catch (e) { S.uni = null; }
    S.calAt = Date.now();
  }
  // z358: a figure says its currency - PDD's 21.04 are yuan, Banco Macro's 1,281 pesos (z354 marks them; no mark = dollars)
  const cur = c => (!c || c === 'USD' ? '$' : /^[A-Z]{3}$/.test(c) ? c + ' ' : '');
  const big = (v, c) => { if (v == null || !isFinite(v)) return '—'; const a = Math.abs(v), sg = (v < 0 ? '−' : '') + cur(c);
    return a >= 1e12 ? `${sg}${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${sg}${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${sg}${(a / 1e6).toFixed(1)}M` : `${sg}${a.toFixed(0)}`; };
  // z358: no estimate, no beat - a report without one read BEAT whenever the EPS was above zero
  const verdict = (act, est) => (act == null || est == null ? '' : act > est ? 'BEAT' : act < est ? 'MISS' : 'IN LINE');
  // z363 (SR-233): the surprise is measured on the estimate the row shows, as the verdict is. A row can hold one source's
  // estimate and another source's surprise (WFC 10-13: Finnhub's 1.8724 against 1.87 is a miss, Yahoo's +0.8 % was on its
  // own estimate), which put +0.8 % beside MISS.
  // z400 (SR-253): and no estimate, no surprise. BB's Jun 24, 2025 read '—, $0.02, 669.2%': 75 reports of 67 companies carry
  // the vendor's % with no estimate to check it on. Nearly all are estimates within half a cent of zero, where a % means nothing
  const surp = (act, est) => (act != null && est != null && est !== 0 ? (act - est) / Math.abs(est) : null);
  const gpct = v => (v == null || !isFinite(v) ? '—' : `<span style="color:${v < 0 ? 'var(--neg)' : 'var(--pos)'}">${v >= 0 ? '+' : ''}${Number(v).toFixed(1)}%</span>`);
  const moreBtn = (key, shown, total) => (total > shown || S.more[key]) ? `<button class="btn btn-ghost" data-ern-more="${key}" style="font-size:10px;margin-top:6px">${S.more[key] ? 'Show fewer' : `Show all ${total.toLocaleString()}`}</button>` : '';
  async function getJSON(f) { const r = await fetch(BASE() + f + '?_=' + Math.floor(Date.now() / 300000), { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }
  async function load() {
    if (S.season && Date.now() - S.at < 5 * 60000) return;
    try { S.season = await getJSON('season.json'); } catch (e) { S.season = null; }
    try { S.hist = await getJSON('history.json'); } catch (e) { S.hist = null; }
    S.at = Date.now();
  }
  const pct = (v, d = 0) => (v == null ? '—' : (v * 100).toFixed(d) + '%');
  const spct = (v, d = 1) => (v == null ? '—' : `<span style="color:${v < 0 ? 'var(--neg)' : 'inherit'}">${(v * 100).toFixed(d)}%</span>`);
  const money = (v, c) => (v == null ? '—' : (v < 0 ? '−' : '') + cur(c) + Math.abs(v).toFixed(2));
  // z363: an estimate that rounds to the actual but is not it shows its own digits ($1.8724 against $1.87, a miss)
  const estMoney = (est, act, c) => (est != null && act != null && est !== act && Math.abs(est).toFixed(2) === Math.abs(act).toFixed(2) && (est < 0) === (act < 0)
    ? (est < 0 ? '−' : '') + cur(c) + String(+Math.abs(est).toFixed(4)) : money(est, c));
  const when = (d, t) => { if (!d) return '—'; const s = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); return s + (t === 'BMO' ? ' · before the open' : t === 'AMC' ? ' · after the close' : ''); };
  // z316: "confirmed" = the company set the date; else an estimate that can move. A file without the mark says nothing.
  const setBy = st => (st === 'c' || st === 'confirmed' ? 'confirmed by the company' : st === 'e' || st === 'estimated' ? 'estimated date' : '');
  const asOf = iso => { const d = new Date(iso); return isFinite(d) ? d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '—'; };
  const link = t => `<a href="#" data-ern-open="${esc(t)}" style="color:var(--amber);font-weight:700;text-decoration:none;border-bottom:1px dotted var(--amber)">${esc(t)}</a>`;
  function openTicker(t) { const inp = document.getElementById('ticker'); if (inp) inp.value = t; if (typeof switchTab === 'function') switchTab('valuation'); if (typeof loadValuation === 'function') loadValuation(); }

  function row(label, st, opts = {}) {
    if (!st) return '';
    const rep = st.unread ? `<span title="of the ${st.members - st.unread} read so far; ${st.unread} more have not been read yet" style="cursor:help">${st.reported} / ${st.members - st.unread}</span>` : `${st.reported} / ${st.members}`;   // z358
    const cell = (v, extra = '') => `<td style="text-align:right;white-space:nowrap;${extra}">${v}</td>`;
    return `<tr style="${opts.bold ? 'font-weight:700;' : ''}${opts.top ? 'border-top:1px solid var(--ink-faint);' : ''}">
      <td style="text-align:left;white-space:nowrap;${opts.indent ? 'padding-left:12px' : ''}">${esc(label)}</td>${cell(rep)}${cell(pct(st.pctReported))}
      ${cell(st.reported ? pct(st.pctBeat) : '—', 'background:rgba(74,144,226,0.10)')}${cell(st.reported ? pct(st.pctMiss) : '—')}${cell(st.reported ? spct(st.surprise) : '—')}
      ${cell(spct(opts.abs ? st.returnSinceQEnd : st.relReturn))}</tr>`;
  }

  function sectorMap() {
    const m = {};
    for (const ix of Object.values((S.uni && S.uni.indices) || {})) for (const x of ix.members || []) if (x.sector && !m[x.ticker]) m[x.ticker] = x.sector;
    return t => m[t] || (typeof getStockbookRow === 'function' ? ((getStockbookRow(t) || {}).sector || null) : null);
  }
  function allView(se, today) {
    const rows = Object.entries((S.cal && S.cal.tickers) || {});
    const q = se.quarter || {}, from = q.from || '';
    today = today || new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });   // z350: New York's day (UTC's is tomorrow after 7 PM)
    const sec = sectorMap();
    const rep = [], up = [];
    for (const [t, c] of rows) {
      const r = c.q || {};
      if (r.d && r.d >= from && r.d <= today && r.a != null) rep.push({ ticker: t, sector: sec(t), date: r.d, est: r.e, act: r.a, revEst: r.re, revAct: r.r, eg: r.eg, rg: r.rg, ccy: c.c });
      const n = c.next || {};
      if (n.date && n.date >= today) up.push({ ticker: t, sector: sec(t), date: n.date, time: n.time, st: n.st, est: n.est, rev: n.rev, eg: n.eg, ccy: c.c });
    }
    rep.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.ticker.localeCompare(b.ticker));
    up.sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker));
    const dec = rep.filter(r => r.est != null), beat = dec.filter(r => r.act > r.est).length, miss = dec.filter(r => r.act < r.est).length;
    const sur = dec.filter(r => r.est).map(r => (r.act - r.est) / Math.abs(r.est)).sort((a, b) => a - b);
    const med = sur.length ? (sur[Math.floor((sur.length - 1) / 2)] + sur[Math.floor(sur.length / 2)]) / 2 : null;   // z350: an even count's median is the mean of the middle two
    const rv = rep.filter(r => r.revEst != null && r.revAct != null), rbeat = rv.filter(r => r.revAct > r.revEst).length;
    return { rows: rows.length, rep, up, beat, miss, dec: dec.length, med, rv: rv.length, rbeat };
  }
  function renderAll(se) {
    const A = allView(se), q = se.quarter || {};
    const sectors = [...new Set(A.rep.map(r => r.sector).filter(Boolean))].sort();
    const res = A.rep.filter(r => !S.sector || r.sector === S.sector);
    const resShown = S.more.res ? res : res.slice(0, 60), upShown = S.more.up ? A.up : A.up.slice(0, 50);
    const tabs = Object.entries(se.indices).map(([k, v]) => `<button class="seg-btn" data-ern-ix="${k}" style="font-size:10px">${esc(v.name || k)}</button>`).join('')
      + `<button class="seg-btn active" data-ern-ix="ALL" style="font-size:10px">Every company</button>`;
    const sp = r => (r.est ? (r.act - r.est) / Math.abs(r.est) : null);
    return `
      <section class="company-card" style="margin:0 0 12px">
        <div style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center">
          <div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim)">EARNINGS · ${esc(q.label || '')} SEASON</div>
          <span class="seg-control" style="font-size:10px">${tabs}</span>
          <div style="margin-left:auto;font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">as of ${esc(asOf(S.cal && S.cal.asOf))}</div></div>
        <div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin-top:8px;line-height:1.6">Every company with earnings on file: <b>${A.rows.toLocaleString()}</b> (the books' equities and every index member) · <b>${A.rep.length.toLocaleString()}</b> reported since ${esc(q.from || '')} · EPS: ${A.dec ? pct(A.beat / A.dec) : '—'} beating, ${A.dec ? pct(A.miss / A.dec) : '—'} missing, median surprise ${spct(A.med)} · revenue: ${A.rv ? pct(A.rbeat / A.rv) : '—'} beating of ${A.rv.toLocaleString()} · <b>${A.up.length.toLocaleString()}</b> still to report</div>
        <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">A count of companies, not cap-weighted - the index tabs carry the weighted surprise. Sectors from the index lists, else the Stock Book.</div>
      </section>
      <section class="company-card" style="margin:0 0 12px"><h4>Latest results · ${res.length.toLocaleString()}${S.sector ? ' in ' + esc(S.sector) : ''}</h4>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px"><button class="seg-btn ${!S.sector ? 'active' : ''}" data-ern-sec="" style="font-size:10px">All</button>${sectors.map(x => `<button class="seg-btn ${S.sector === x ? 'active' : ''}" data-ern-sec="${esc(x)}" style="font-size:10px">${esc(x)}</button>`).join('')}</div>
        ${res.length ? `<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:760px;font-family:var(--mono);font-size:11px"><thead><tr><th style="text-align:left">Reported</th><th style="text-align:left">Ticker</th><th style="text-align:left">Sector</th><th style="text-align:right">EPS est.</th><th style="text-align:right">EPS actual</th><th style="text-align:right">Surprise</th><th style="text-align:right">Revenue est.</th><th style="text-align:right">Revenue</th><th style="text-align:right">EPS y/y</th><th style="text-align:right">Rev. y/y</th><th></th></tr></thead><tbody>
          ${resShown.map(r => { const b = verdict(r.act, r.est);
            return `<tr><td style="white-space:nowrap">${esc(when(r.date))}</td><td>${link(r.ticker)}</td><td>${esc(r.sector || '—')}</td><td style="text-align:right">${estMoney(r.est, r.act, r.ccy)}</td><td style="text-align:right">${money(r.act, r.ccy)}</td><td style="text-align:right">${spct(sp(r))}</td><td style="text-align:right">${big(r.revEst, r.ccy)}</td><td style="text-align:right;color:${r.revAct != null && r.revEst != null ? (r.revAct >= r.revEst ? 'var(--pos)' : 'var(--neg)') : 'inherit'}">${big(r.revAct, r.ccy)}</td><td style="text-align:right">${gpct(r.eg)}</td><td style="text-align:right">${gpct(r.rg)}</td><td style="color:${b === 'BEAT' ? 'var(--pos)' : b === 'MISS' ? 'var(--neg)' : 'var(--ink-dim)'};font-size:9.5px">${b}</td></tr>`; }).join('')}</tbody></table></div>${moreBtn('res', resShown.length, res.length)}` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No reports on file yet this season.</div>'}</section>
      <section class="company-card" style="margin:0 0 12px"><h4>Reporting next · ${A.up.length.toLocaleString()}</h4>
        ${A.up.length ? `<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:560px;font-family:var(--mono);font-size:11px"><thead><tr><th style="text-align:left">When</th><th style="text-align:left">Ticker</th><th style="text-align:left">Sector</th><th style="text-align:right">EPS est.</th><th style="text-align:right">Revenue est.</th><th style="text-align:right">EPS y/y est.</th></tr></thead><tbody>
          ${upShown.map(u => `<tr><td style="white-space:nowrap">${esc(when(u.date, u.time))}${u.st ? `<span style="color:var(--ink-faint)" title="${setBy(u.st)}"> · ${u.st === 'c' ? 'confirmed' : 'estimated'}</span>` : ''}</td><td>${link(u.ticker)}</td><td>${esc(u.sector || '—')}</td><td style="text-align:right">${money(u.est, u.ccy)}</td><td style="text-align:right">${big(u.rev, u.ccy)}</td><td style="text-align:right">${gpct(u.eg)}</td></tr>`).join('')}</tbody></table></div>${moreBtn('up', upShown.length, A.up.length)}` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No reports on file ahead.</div>'}</section>`;
  }
  function wire(host) {
    host.querySelectorAll('[data-ern-ix]').forEach(b => b.onclick = () => { S.ix = b.dataset.ernIx; S.sector = ''; render(host); });
    host.querySelectorAll('[data-ern-sec]').forEach(b => b.onclick = () => { S.sector = b.dataset.ernSec; render(host); });
    host.querySelectorAll('[data-ern-more]').forEach(b => b.onclick = () => { S.more[b.dataset.ernMore] = !S.more[b.dataset.ernMore]; render(host); });
    host.querySelectorAll('[data-ern-open]').forEach(a => a.onclick = e => { e.preventDefault(); openTicker(a.dataset.ernOpen); });
  }

  async function render(host) {
    if (!host) return;
    if (!S.season) host.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);padding:20px 0">Loading earnings…</div>';
    await load();
    if (!host.isConnected) return;
    const se = S.season;
    if (!se || !se.indices || !Object.keys(se.indices).length) {
      host.innerHTML = `<div class="company-card"><div style="font-family:var(--mono);font-size:10.5px;color:var(--ink-dim);line-height:1.6">Earnings data arrives with the first run of TRAPP2-ANALYTICS → <strong>Earnings (members, reports, season)</strong> (0900 / 1730 / 2100 ET on weekdays, or run it from the Actions tab). It builds the S&amp;P 500, Nasdaq-100 and Dow 30 member lists, every member's reports, and this season's table.</div></div>`;
      return;
    }
    if (S.ix === 'ALL') {
      await loadAll();
      if (!host.isConnected) return;
      host.innerHTML = renderAll(se);
      wire(host);
      return;
    }
    if (!se.indices[S.ix]) S.ix = Object.keys(se.indices)[0];
    const ix = se.indices[S.ix], q = se.quarter || {};
    const qEnd = q.end ? new Date(q.end + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', timeZone: 'UTC' }) : '';
    const tabs = Object.entries(se.indices).map(([k, v]) => `<button class="seg-btn ${k === S.ix ? 'active' : ''}" data-ern-ix="${k}" style="font-size:10px">${esc(v.name || k)}</button>`).join('')
      + `<button class="seg-btn" data-ern-ix="ALL" style="font-size:10px" title="Every company with earnings on file - the books' equities and every index member">Every company</button>`;
    // blended EPS tracking
    const ser = ((S.hist && S.hist.series) || {})[`${S.ix}:${q.label}`] || [];
    const first = ser[0], last = ser[ser.length - 1];
    const epsCard = ix.blendedEps != null ? `<div class="company-card" style="margin:0 0 12px;display:inline-block;min-width:240px;border:1px solid var(--rule)">
        <div style="font-family:var(--mono);font-size:10px;letter-spacing:.1em;color:var(--ink-dim)">${esc(q.label)} BLENDED EPS · ${esc(ix.name)}</div>
        <div style="display:grid;grid-template-columns:auto auto;gap:3px 16px;font-family:var(--mono);font-size:11px;margin-top:6px">
          ${first ? `<span>As of ${esc(new Date(first.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', timeZone: 'UTC' }))}</span><span style="text-align:right">${money(first.eps)}</span>` : ''}
          <span>Current</span><span style="text-align:right">${money(ix.blendedEps)}</span>
          ${first && last && first.date !== last.date ? `<span><em>% change</em></span><span style="text-align:right">${spct(last.eps / first.eps - 1)}</span>` : ''}
        </div>${(ix.epsTop || []).length ? `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-dim);margin-top:4px" title="The companies that carry most of the index's earnings per share this quarter (weight x EPS / price)">carried by ${ix.epsTop.map(([t, v]) => `${esc(t)} ${Math.round(v * 100)}%`).join(', ')}</div>` : ''}
        <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">reported EPS where out, else the estimate · index level × Σ weight × EPS ÷ price${first ? ` · tracked since ${esc(first.date)}` : ''}</div></div>` : '';
    let table = row(`${ix.name} (absolute)`, ix.total, { bold: true, abs: true });
    table += GROUPS.map(([g]) => row(g, ix.groups && ix.groups[g], { top: g === 'Cyclicals' })).join('');
    GROUPS.forEach(([g, names]) => { table += names.map((s, k) => row(s, ix.sectors && ix.sectors[s], { top: k === 0, indent: true })).join(''); });
    const upAll = ix.upcoming || [], resAll = (ix.results || []).filter(r => !S.sector || r.sector === S.sector);   // z340: all on request
    const up = S.more.up ? upAll : upAll.slice(0, 40);
    const res = S.more.res ? resAll : resAll.slice(0, 60);
    const sectors = [...new Set((ix.results || []).map(r => r.sector).filter(Boolean))].sort();
    host.innerHTML = `
      <section class="company-card" style="margin:0 0 12px">
        <div style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center">
          <div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim)">EARNINGS · ${esc(q.label)} SEASON</div>
          <span class="seg-control" style="font-size:10px">${tabs}</span>
          <div style="margin-left:auto;font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">as of ${esc(asOf(se.asOf))}</div></div>
        <div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin-top:8px;line-height:1.6">${ix.total.reported} of ${ix.total.unread ? `the ${ix.total.members - ix.total.unread} members read so far` : ix.total.members} reported (${pct(ix.total.pctReported)})${ix.total.unread ? `; ${ix.total.unread} of ${ix.total.members} not read yet` : ''} · ${pct(ix.total.pctBeat)} beating · ${pct(ix.total.pctMiss)} missing · aggregate surprise ${spct(ix.total.surprise)} · ${esc(ix.name)} since ${esc(qEnd)} ${spct(ix.total.returnSinceQEnd)}</div>
      </section>
      ${epsCard}
      <section class="company-card" style="margin:0 0 12px"><h4>${esc(ix.name)} ${esc(q.label)} reported earnings <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· bottom-up from each member's own report</span></h4>
        <div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:600px;font-family:var(--mono);font-size:11px">
          <thead><tr><th style="text-align:left">Sector</th><th style="text-align:right"># cos reported</th><th style="text-align:right">% cos reported</th><th style="text-align:right;background:rgba(74,144,226,0.10)">% cos beating</th><th style="text-align:right">% cos missing</th><th style="text-align:right">Surprise (%)</th><th style="text-align:right">Relative return since ${esc(qEnd)}</th></tr></thead>
          <tbody>${table}</tbody></table></div>
        <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px;line-height:1.5">Beating / missing: reported EPS above / below the estimate on the report date (equal = in line). Surprise: Σ (reported − estimate) × shares ÷ Σ |estimate| × shares over the members that reported. Relative return: the sector SPDR since ${esc(q.end || '')} minus the index's own; groups weighted by their sectors' index weight. Members: ${esc(ix.source || '—')}${ix.weightCoverage != null ? ` (weights cover ${pct(ix.weightCoverage)})` : ''}. Reports: Yahoo.</div></section>
      <section class="company-card" style="margin:0 0 12px"><h4>Reporting next</h4>
        ${up.length ? `<div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:420px;font-family:var(--mono);font-size:11px"><thead><tr><th style="text-align:left">When</th><th style="text-align:left">Ticker</th><th style="text-align:left">Sector</th><th style="text-align:right">EPS est.</th></tr></thead><tbody>
          ${up.map(u => `<tr><td style="white-space:nowrap">${esc(when(u.date, u.time))}${u.st ? `<span style="color:var(--ink-faint)" title="${setBy(u.st)}"> · ${u.st === 'c' ? 'confirmed' : 'estimated'}</span>` : ''}</td><td>${link(u.ticker)}</td><td>${esc(u.sector || '—')}</td><td style="text-align:right">${money(u.est, u.ccy)}</td></tr>`).join('')}</tbody></table></div>${moreBtn('up', up.length, upAll.length)}` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No member reports scheduled in the season window.</div>'}</section>
      <section class="company-card" style="margin:0 0 12px"><h4>Latest results</h4>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px"><button class="seg-btn ${!S.sector ? 'active' : ''}" data-ern-sec="" style="font-size:10px">All</button>${sectors.map(s => `<button class="seg-btn ${S.sector === s ? 'active' : ''}" data-ern-sec="${esc(s)}" style="font-size:10px">${esc(s)}</button>`).join('')}</div>
        ${res.length ? `<div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:720px;font-family:var(--mono);font-size:11px"><thead><tr><th style="text-align:left">Reported</th><th style="text-align:left">Ticker</th><th style="text-align:right">EPS est.</th><th style="text-align:right">EPS actual</th><th style="text-align:right">Surprise</th><th style="text-align:right">Revenue est.</th><th style="text-align:right">Revenue</th><th style="text-align:right">Rev. surprise</th><th></th></tr></thead><tbody>
          ${res.map(r => { const s = surp(r.act, r.est), b = verdict(r.act, r.est);
            return `<tr><td style="white-space:nowrap">${esc(when(r.date, r.time))}</td><td>${link(r.ticker)}</td><td style="text-align:right">${estMoney(r.est, r.act, r.ccy)}</td><td style="text-align:right">${money(r.act, r.ccy)}</td><td style="text-align:right">${spct(s)}</td><td style="text-align:right">${big(r.revEst, r.ccy)}</td><td style="text-align:right">${big(r.revAct, r.ccy)}</td><td style="text-align:right">${r.revSurprisePct != null ? spct(r.revSurprisePct / 100) : '—'}</td><td style="color:${b === 'BEAT' ? 'var(--pos)' : b === 'MISS' ? 'var(--neg)' : 'var(--ink-dim)'};font-size:9.5px">${b}</td></tr>`; }).join('')}</tbody></table></div>${moreBtn('res', res.length, resAll.length)}` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No reports yet this season.</div>'}</section>`;
    wire(host);
  }

  // ---- one asset's earnings, on its Valuation page (under the price chart) ----
  async function tickerDoc(t) {
    if (S.tick[t] && Date.now() - S.tick[t].at < 10 * 60000) return S.tick[t].doc;
    let doc = null;
    try { doc = await getJSON(`tickers/${encodeURIComponent(t)}.json`); } catch (e) {}
    S.tick[t] = { at: Date.now(), doc };
    return doc;
  }
  function surpriseBars(hist) {
    const h = hist.slice(-8).filter(x => x.epsActual != null && x.epsEstimate);   // z400: an estimate of 0 has no % either
    if (h.length < 2) return '';
    const vals = h.map(x => (surp(x.epsActual, x.epsEstimate) || 0) * 100);   // z363: on the row's own estimate
    const W = 320, H = 70, mx = Math.max(1, ...vals.map(Math.abs)), mid = H / 2, bw = W / h.length;
    return `<svg viewBox="0 0 ${W} ${H + 14}" style="width:100%;max-width:420px;height:auto;display:block" role="img" aria-label="Earnings surprise by quarter">
      <line x1="0" x2="${W}" y1="${mid}" y2="${mid}" stroke="var(--rule)" stroke-width="1"/>
      ${vals.map((v, i) => { const hgt = Math.abs(v) / mx * (mid - 4), y = v >= 0 ? mid - hgt : mid;
        return `<rect x="${(i * bw + bw * 0.2).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${Math.max(0.5, hgt).toFixed(1)}" fill="${v >= 0 ? 'var(--pos)' : 'var(--neg)'}"><title>${esc(h[i].date)}: ${v.toFixed(1)}%</title></rect>
          <text x="${(i * bw + bw / 2).toFixed(1)}" y="${H + 11}" font-size="8" text-anchor="middle" fill="var(--ink-faint)" font-family="var(--mono)">${esc(h[i].date.slice(2, 7))}</text>`; }).join('')}
    </svg><div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint)">surprise % by report, same scale up and down (± ${mx.toFixed(1)}%)</div>`;
  }
  async function renderTicker(t) {
    const anchor = document.getElementById('price-chart-section');
    if (!anchor || !t) return;
    let sec = document.getElementById('ern-ticker-section');
    if (!sec) { sec = document.createElement('div'); sec.id = 'ern-ticker-section'; sec.className = 'section'; anchor.insertAdjacentElement('afterend', sec); }
    sec.dataset.ticker = t;
    sec.innerHTML = '<div class="company-card"><div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Loading earnings…</div></div>';
    const doc = await tickerDoc(t);
    if (sec.dataset.ticker !== t) return;
    if (!doc) { sec.innerHTML = `<div class="company-card"><h4>Earnings</h4><div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No earnings on file for ${esc(t)} — tracked for S&amp;P 500, Nasdaq-100 and Dow members and the books' US stocks (after the pipeline's next run).</div></div>`; return; }
    const h = (doc.history || []).slice().reverse();
    const nx = doc.next;
    sec.innerHTML = `<div class="company-card"><h4>Earnings <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· ${esc(t)} · Yahoo</span></h4>
      <div style="font-family:var(--mono);font-size:11px;margin-bottom:8px">${nx ? `Next report <strong>${esc(when(nx.date, nx.time))}</strong> ${setBy(nx.status) ? ` · ${setBy(nx.status)}` : ''} · EPS estimate <strong>${money(nx.epsEstimate, doc.ccy)}</strong>` : 'No upcoming report date on file.'}</div>
      ${surpriseBars(doc.history || [])}
      ${h.length ? `<div style="overflow-x:auto;margin-top:6px"><table class="sb-table" style="width:100%;min-width:420px;font-family:var(--mono);font-size:11px"><thead><tr><th style="text-align:left">Reported</th><th style="text-align:right">EPS est.</th><th style="text-align:right">EPS actual</th><th style="text-align:right">Surprise</th><th></th></tr></thead><tbody>
        ${h.map(r => { const b = verdict(r.epsActual, r.epsEstimate), s = surp(r.epsActual, r.epsEstimate);
          return `<tr><td style="white-space:nowrap">${esc(when(r.date, r.time))}</td><td style="text-align:right">${estMoney(r.epsEstimate, r.epsActual, doc.ccy)}</td><td style="text-align:right">${money(r.epsActual, doc.ccy)}</td><td style="text-align:right"${r.epsActual != null && r.epsEstimate == null ? ' title="No estimate on file for this report, so there is no surprise to show"' : ''}>${spct(s)}</td><td style="color:${b === 'BEAT' ? 'var(--pos)' : b === 'MISS' ? 'var(--neg)' : 'var(--ink-dim)'};font-size:9.5px">${b}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">${doc.ccy ? `EPS in ${esc(doc.ccy)}, the currency the company reports in · ` : ''}updated ${esc(asOf(doc.updatedAt))}</div></div>`;
  }
  // hook: after the Valuation overview renders, show that asset's earnings
  (function () {
    const orig = window.renderSummary;
    if (typeof orig !== 'function' || orig._z136) return;
    const w = function () { const r = orig.apply(this, arguments); try { const st = arguments[0] || (typeof state !== 'undefined' ? state.stock : null); if (st && st.ticker) renderTicker(String(st.ticker).toUpperCase()); } catch (e) {} return r; };
    w._z136 = true; Object.keys(orig).forEach(k => { w[k] = orig[k]; });
    window.renderSummary = w;
  })();
  window.EarningsTab = { render, renderTicker, load, _S: S, _allView: allView };
})();
