/* ==========================================================================
   calendar.js — THE CALENDAR (z316). Data & Research → Calendar. Load after planning.js.

   Off-day inspection 12-26 (STATUS §1r entry 110): "what happens in January?" took four pages and two outside sites.
   One month at a time, Monday to Friday:
     • The Fed's meetings (planning.js: data/macro/calendar.json), the inflation, jobs and growth releases with their
       New York times, and the days the market is closed or closes early. Each with its country tag (§1r entry 14).
     • Earnings of the S&P 500 (or the Dow 30, or its 50 largest companies): data/earnings/calendar.json. A date is
       CONFIRMED only when the company has set it (st "c": Yahoo's company-set flag and an earnings call that fits);
       everything else is an ESTIMATE and is marked so. Without the mark in the file, a date counts as an estimate.
       Days gone by show who reported (the last report on file), not who was expected to.
   From a week before the month ends it opens on the next month. A source that can't be read is named; the rest shows.
   z332 (Opus; Collin 12-29 0841 ET 'a real calendar style too… the Fed rate decision… what the outcome was… hover to see
   the estimated / reported numbers for EPS and rev… percentage growth… different on mobile… ALL companies too'):
     • a phone shows the month as a grid too (day numbers, a coloured dot per release, the count of reports); a tap opens
       the day's table under it, as on a computer
     • a past Fed decision says what it did (cut / held / raised, the new range - FRED's target range, via the pipeline)
     • every report: EPS and revenue, estimated and reported, the surprise and the growth on the same quarter a year
       before - in the ticker's hover (a computer) and in the day's table (both)
     • 'Every company': all 2,100 companies with a date, not only an index's members
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { ym: null, ix: 'SPY', show: 'all', open: null, earn: null, uni: null, at: 0, err: {}, loading: null };
  const SCOPES = [['SPY', 'S&P 500'], ['TOP', '50 largest'], ['DIA', 'Dow 30'], ['ALL', 'Every company']];   // z332: + every company
  const SHOW = [['all', 'Everything'], ['fed', 'Fed'], ['inflation', 'Inflation'], ['jobs', 'Jobs'], ['growth', 'Growth'], ['earnings', 'Earnings']];
  const GROUP = { cpi: 'inflation', ppi: 'inflation', pce: 'inflation', jobs: 'jobs', jolts: 'jobs', eci: 'jobs', gdp: 'growth', fed: 'fed' };
  const COLOR = { fed: 'var(--amber)', inflation: '#d9775f', jobs: '#5b9bd5', growth: '#6fae7a' };
  const small = 'font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);line-height:1.55';

  const today = () => (typeof etTradingDate === 'function' ? etTradingDate() : new Date().toISOString().slice(0, 10));
  const D = iso => new Date(iso + 'T12:00:00Z');
  const iso = d => d.toISOString().slice(0, 10);
  const fmt = (x, o) => D(x).toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o));
  const monthName = ym => fmt(ym + '-01', { month: 'long', year: 'numeric' });
  const addMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1, 12)); return iso(d).slice(0, 7); };
  const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0, 12)).getUTCDate(); };
  // The month it opens on: this one, or the next when a week or less of it is left.
  const startMonth = t => (lastDay(t.slice(0, 7)) - +t.slice(8, 10) <= 7 ? addMonth(t.slice(0, 7), 1) : t.slice(0, 7));
  const clock = hm => { const [h, m] = String(hm).split(':').map(Number); return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

  async function getJSON(f) { const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/earnings/${f}?_=${Math.floor(Date.now() / 900000)}`, { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  async function load() {
    const macro = window.Planning ? window.Planning.load() : Promise.resolve(null);
    if (S.earn && S.uni && Date.now() - S.at < 15 * 60000) { await macro; return; }
    if (S.loading) { await S.loading; return; }
    S.loading = (async () => {
      const one = async (k, f, ok) => { try { const j = await getJSON(f); if (!ok(j)) throw new Error('not the expected file'); S[k] = j; delete S.err[k]; } catch (e) { S.err[k] = String((e && e.message) || e); } };
      await Promise.all([macro, one('earn', 'calendar.json', j => j && j.tickers), one('uni', 'universe.json', j => j && j.indices)]);
      S.at = Date.now(); S.loading = null;
    })();
    await S.loading;
  }

  // ---- what happens on which day ------------------------------------------------------------------------------
  // z332: what a past decision did - "Cut 25 bp → 3.75-4.00 %", "Held at 3.75-4.00 %", "Raised 25 bp → …"
  const pct2 = v => (+v).toFixed(2);
  function fedResult(o) {
    if (!o || o.upper == null || o.lower == null) return null;
    const range = `${pct2(o.lower)}-${pct2(o.upper)} %`;
    return o.move === 'hold' ? `Held at ${range}` : `${o.move === 'cut' ? 'Cut' : 'Raised'} ${Math.abs(o.bp)} bp → ${range}`;
  }
  // z350: the NYSE's names for a year whose list isn't on file (Dec 25, 2026 read 'Holiday')
  const holidayName = d => { const m = +d.slice(5, 7), day = +d.slice(8); return m === 1 ? (day >= 15 ? 'Martin Luther King Jr. Day' : "New Year's Day") : { 2: "Washington's Birthday", 3: 'Good Friday', 4: 'Good Friday', 5: 'Memorial Day', 6: 'Juneteenth', 7: 'Independence Day', 9: 'Labor Day', 11: 'Thanksgiving Day', 12: 'Christmas Day' }[m] || 'Holiday'; };
  function macroOf(ym) {
    const P = window.Planning, doc = P ? P._S.doc : null, out = [];
    // without the file: the Fed's list app.js carries
    const meetings = doc && doc.fed && doc.fed.meetings ? doc.fed.meetings : typeof FOMC_SCHEDULE !== 'undefined' ? FOMC_SCHEDULE : [];
    meetings.filter(m => m.date.slice(0, 7) === ym).forEach(m => out.push(m.decision === false
      ? { date: m.date, kind: 'fed', name: 'Fed strategy meeting', period: 'no rate decision', country: 'US', agency: 'Fed' }
      : { date: m.date, time: '14:00', kind: 'fed', name: 'Fed rate decision', period: (m.start ? `meeting of ${fmt(m.start, { month: 'short', day: 'numeric' })}-${+m.date.slice(8)}` : '') + (m.sep ? ' · with new forecasts' : ''), country: 'US', agency: 'Fed', result: fedResult(m.outcome) }));
    // z350 (SR-187): the minutes come out three weeks after each decision (the Fed's own rule), a day or two sooner around a
    // holiday - so the date is given as expected
    meetings.filter(m => m.decision !== false).forEach(m => {
      const d = iso(new Date(D(m.date).getTime() + 21 * 864e5));
      if (d.slice(0, 7) === ym) out.push({ date: d, time: '14:00', kind: 'fed', minutes: true, name: 'Fed minutes', period: `expected: three weeks after the ${m.start ? fmt(m.start, { month: 'short', day: 'numeric' }) + '-' + (m.start.slice(0, 7) === m.date.slice(0, 7) ? '' : fmt(m.date, { month: 'short' }) + ' ') + +m.date.slice(8) : fmt(m.date, { month: 'short', day: 'numeric' })} meeting`, country: 'US', agency: 'Fed' });
    });
    ((doc || {}).releases || []).filter(r => r.date.slice(0, 7) === ym).forEach(r => out.push(r));
    const h = P ? P.holidays(doc, ym.slice(0, 4)) : { days: [], early: [] };
    return { rows: out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))), releases: !!(doc && doc.releases),
             throughYear: doc && doc.releases && doc.releases.length ? doc.releases[doc.releases.length - 1].date.slice(0, 4) : null, fromYear: doc && doc.releases && doc.releases.length ? doc.releases[0].date.slice(0, 4) : null,
             closed: Object.fromEntries(h.days.map(x => [x.date, x.name || holidayName(x.date)])), early: Object.fromEntries(h.early.map(x => [x.date, x.name || ''])) };
  }
  function members() {
    const I = (S.uni || {}).indices || {};
    if (S.ix === 'ALL') {                              // z332: every company with a date; the index's names and weights where it has them
      const known = {};
      for (const ix of Object.values(I)) for (const m of ix.members || []) if (m && m.ticker && !known[m.ticker]) known[m.ticker] = m;
      const book = t => { try { return typeof getStockbookRow === 'function' ? getStockbookRow(t) : null; } catch (e) { return null; } };
      return Object.keys((S.earn || {}).tickers || {}).map(t => known[t] || { ticker: t, name: (book(t) || {}).name || null, sector: (book(t) || {}).sector || null, weight: 0 })
        .sort((a, b) => (b.weight || 0) - (a.weight || 0) || String(a.ticker).localeCompare(String(b.ticker)));
    }
    const list = ((I[S.ix === 'TOP' ? 'SPY' : S.ix] || {}).members || []).slice().sort((a, b) => (b.weight || 0) - (a.weight || 0));
    return S.ix === 'TOP' ? list.slice(0, 50) : list;
  }
  function earningsOf(ym, t) {
    const T = (S.earn || {}).tickers || {}, out = [], c = { confirmed: 0, estimated: 0, reported: 0, late: 0 };
    for (const m of members()) {
      const r = T[m.ticker];
      if (!r) continue;
      const base = { ticker: m.ticker, name: m.name, sector: m.sector, weight: m.weight || 0, ccy: r.c }, n = r.next;                                  // z358: + the currency of its figures
      if (r.last && r.last.slice(0, 7) === ym && r.last <= t) { out.push(Object.assign({ date: r.last, st: 'r', q: r.q && r.q.d === r.last ? r.q : null }, base)); c.reported++; }   // z332: + the report's numbers
      if (n && n.date && n.date.slice(0, 7) === ym && n.date !== r.last) {
        if (n.date < t) { c.late++; continue; }                    // the day has passed and no report is on file: not shown as one
        const st = n.st === 'c' ? 'c' : 'e';
        out.push(Object.assign({ date: n.date, st, time: n.time, call: n.call, est: n.est, rev: n.rev, eg: n.eg, rg: n.rg }, base));   // z332: + revenue est., implied growth
        c[st === 'c' ? 'confirmed' : 'estimated']++;
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date) || b.weight - a.weight);
    return Object.assign(c, { rows: out, marked: Object.values(T).some(r => r.next && r.next.st) });
  }
  function month(ym, t) {
    const m = macroOf(ym), e = earningsOf(ym, t), on = g => S.show === 'all' || S.show === g, days = {}, day = d => days[d] || (days[d] = { macro: [], earn: [] });
    m.rows.filter(r => on(GROUP[r.kind] || 'growth')).forEach(r => day(r.date).macro.push(r));
    if (on('earnings')) e.rows.forEach(r => day(r.date).earn.push(r));
    return { ym, m, e, days };
  }

  // ---- the page -----------------------------------------------------------------------------------------------
  const tick = r => `<span data-cal-tick="${esc(r.ticker)}" role="link" tabindex="0" title="${esc([`${r.name || r.ticker}: ${stWords(r)}`].concat(numbers(r)).join('\n'))}" style="cursor:pointer;white-space:nowrap;${r.st === 'c' ? 'font-weight:700;color:var(--ink)' : r.st === 'r' ? 'color:var(--ink-dim)' : 'color:var(--ink-dim);font-style:italic'}">${r.st === 'e' ? '~' : r.st === 'r' ? '✓' : ''}${esc(r.ticker)}</span>`;
  // z332: a report's numbers in words - EPS and revenue, estimate vs reported, the surprise and the growth on a year before
  const cur = c => (!c || c === 'USD' ? '$' : /^[A-Z]{3}$/.test(c) ? c + ' ' : '');                                            // z358: PDD's EPS is in yuan
  const money = (v, c) => { const a = Math.abs(v); return (v < 0 ? '−' : '') + cur(c) + (a >= 1e12 ? (a / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (a / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(0) + 'M' : a.toFixed(2)); };
  const eps$ = (v, c) => (v < 0 ? '−' : '') + cur(c) + Math.abs(v).toFixed(2);
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  const surprise = (a, e) => (a != null && e != null && e !== 0 ? ((a - e) / Math.abs(e)) * 100 : null);
  function numbers(r) {
    const out = [];
    if (r.st === 'r' && r.q) {
      const q = r.q, es = surprise(q.a, q.e), rs = surprise(q.r, q.re);
      if (q.a != null) out.push(`EPS ${eps$(q.a, r.ccy)}${q.e != null ? ` vs ${eps$(q.e, r.ccy)} est.${es != null ? ` (${sgn(es)})` : ''}` : ''}${q.eg != null ? ` · ${sgn(q.eg)} y/y` : ''}`);
      if (q.r != null) out.push(`revenue ${money(q.r, r.ccy)}${q.re != null ? ` vs ${money(q.re, r.ccy)} est.${rs != null ? ` (${sgn(rs)})` : ''}` : ''}${q.rg != null ? ` · ${sgn(q.rg)} y/y` : ''}`);
    } else if (r.st !== 'r') {
      if (r.est != null) out.push(`EPS est. ${eps$(r.est, r.ccy)}${r.eg != null ? ` (${sgn(r.eg)} y/y)` : ''}`);
      if (r.rev != null) out.push(`revenue est. ${money(r.rev, r.ccy)}${r.rg != null ? ` (${sgn(r.rg)} y/y)` : ''}`);
    }
    return out;
  }
  const whenWords = r => (r.time === 'BMO' ? 'before the open' : r.time === 'AMC' ? 'after the close' : r.time === 'DMH' ? 'during the day' : '');
  const stWords = r => (r.st === 'r' ? 'reported' : [r.st === 'c' ? 'confirmed by the company' : 'estimated date', whenWords(r)].filter(Boolean).join(', '));
  const chip = r => `<div style="border-left:3px solid ${COLOR[GROUP[r.kind]] || 'var(--ink-faint)'};padding:1px 0 1px 6px;margin-bottom:4px"><div style="font-size:11.5px;line-height:1.3;color:var(--ink);font-weight:600">${esc(r.name)}</div><div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint)">${esc([r.time ? clock(r.time) + ' ET' : '', r.period].filter(Boolean).join(' · '))}</div>${r.result ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--amber);font-weight:700">${esc(r.result)}</div>` : ''}</div>`;
  const MAXT = 10;
  function cell(d, M, t) {
    const x = M.days[d] || { macro: [], earn: [] }, closed = M.m.closed[d], early = M.m.early[d], has = x.macro.length || x.earn.length || closed || early != null;
    const inMonth = d.slice(0, 7) === M.ym;
    if (!inMonth) return '<div class="cal-day cal-out"></div>';
    return `<div class="cal-day${has ? '' : ' cal-empty'}${S.open === d ? ' cal-open' : ''}" ${x.macro.length || x.earn.length ? `data-cal-day="${d}"` : ''} style="${closed ? 'background:var(--surface-1,rgba(255,255,255,0.03));' : ''}${d < t ? 'opacity:.6;' : ''}">
      <div style="display:flex;justify-content:space-between;gap:6px;font-family:var(--mono);font-size:10px;margin-bottom:4px"><span style="font-weight:700;color:${d === t ? 'var(--amber)' : 'var(--ink)'}"><span class="cal-dow">${fmt(d, { weekday: 'short' })} </span>${+d.slice(8)}${d === t ? ' · today' : ''}</span>${x.earn.length ? `<span class="cal-rep" style="color:var(--ink-faint)">${x.earn.length} report${x.earn.length === 1 ? '' : 's'}</span>` : ''}</div>
      <div class="cal-full">${closed ? `<div style="font-size:11px;color:var(--ink-dim)">Market closed<br><span style="font-size:10px;color:var(--ink-faint)">${esc(closed)}</span></div>` : ''}${early != null && !closed ? '<div style="font-size:11px;color:var(--ink-dim);margin-bottom:4px">Closes 1 PM ET</div>' : ''}
      ${x.macro.map(chip).join('')}${x.earn.length ? `<div style="font-family:var(--mono);font-size:10px;line-height:1.7;display:flex;flex-wrap:wrap;gap:0 7px">${x.earn.slice(0, MAXT).map(tick).join('')}${x.earn.length > MAXT ? `<span style="color:var(--amber)">+${x.earn.length - MAXT}</span>` : ''}</div>` : ''}</div>
      <div class="cal-mini">${x.macro.map(m => `<span class="cal-dot" style="background:${COLOR[GROUP[m.kind]] || 'var(--ink-faint)'}" title="${esc(m.name)}"></span>`).join('')}${x.earn.length ? `<span class="cal-n">${x.earn.length}</span>` : ''}${closed ? '<span class="cal-x">closed</span>' : early != null ? '<span class="cal-x">1 PM</span>' : ''}</div></div>`;
  }
  function grid(M, t) {
    const first = D(M.ym + '-01'), cells = [], start = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 864e5);
    for (let w = new Date(start); iso(w).slice(0, 7) <= M.ym; w = new Date(w.getTime() + 7 * 864e5)) {
      const wk = [0, 1, 2, 3, 4].map(i => iso(new Date(w.getTime() + i * 864e5)));
      if (wk.some(d => d.slice(0, 7) === M.ym)) cells.push(...wk.map(d => cell(d, M, t)));
    }
    const we = Object.keys(M.days).filter(d => [0, 6].includes(D(d).getUTCDay())).sort();   // Berkshire reports on Saturdays
    return `<div class="cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(x => `<div class="cal-head">${x}</div>`).join('')}${cells.join('')}</div>`
      + (we.length ? `<div style="font-family:var(--mono);font-size:10.5px;color:var(--ink-dim);margin-top:8px">On a weekend: ${we.map(d => `<span data-cal-day="${d}" style="cursor:pointer">${esc(fmt(d, { weekday: 'short', month: 'short', day: 'numeric' }))}</span> ${M.days[d].earn.map(tick).join(' ')}${M.days[d].macro.map(r => esc(r.name)).join(', ')}`).join(' · ')}</div>` : '');
  }
  function dayTable(M, d) {
    const x = M.days[d];
    if (!x) return '';
    const T = (window.Planning && window.Planning.tag) || (c => esc(c));
    const td = 'font-family:var(--mono);font-size:11px;vertical-align:top';
    const rows = x.macro.map(r => `<tr><td style="${td};white-space:nowrap">${r.time ? clock(r.time) : '—'}</td><td style="font-size:12px"><strong>${esc(r.name)}</strong> ${T(r.country)}<div style="${small}">${esc(r.period || '')}</div>${r.result ? `<div style="font-family:var(--mono);font-size:10.5px;color:var(--amber);font-weight:700">${esc(r.result)}</div>` : ''}</td><td style="${td}">scheduled by the ${esc(r.agency)}</td><td></td></tr>`)
      .concat(x.earn.map(r => `<tr><td style="${td};white-space:nowrap">${esc(whenWords(r) || '—')}</td><td style="font-size:12px">${tick(r)} <span style="color:var(--ink-dim)">${esc(r.name || '')}</span><div style="${small}">${esc(r.sector || '')}</div></td>
        <td style="${td}">${r.st === 'c' ? `<strong>confirmed by the company</strong>${r.call ? `<div style="${small}">call ${r.call.slice(0, 10) !== r.date ? esc(fmt(r.call.slice(0, 10), { month: 'short', day: 'numeric' })) + ', ' : ''}${clock(r.call.slice(11, 16))} ET</div>` : ''}` : r.st === 'r' ? 'reported' : '<em>estimated</em>'}</td>
        <td style="${td};text-align:right">${numbers(r).map(x => `<div style="white-space:nowrap">${esc(x)}</div>`).join('') || '<span style="color:var(--ink-faint)">—</span>'}</td></tr>`));
    return `<section class="company-card" data-cal-table style="margin:12px 0 0"><h4>${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</h4>
      <div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:560px"><thead><tr><th style="text-align:left">New York time</th><th style="text-align:left">What</th><th style="text-align:left">Date is</th><th style="text-align:right">EPS · revenue (est. vs reported, y/y)</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
  }
  function summary(M) {
    const c = k => M.m.rows.filter(r => GROUP[r.kind] === k), dd = r => fmt(r.date, { month: 'short', day: 'numeric' }), out = [];
    const fed = M.m.rows.filter(r => r.kind === 'fed' && r.time && !r.minutes), cpi = c('inflation').filter(r => r.kind === 'cpi'), pce = c('inflation').filter(r => r.kind === 'pce'), jobs = c('jobs').filter(r => r.kind === 'jobs');
    if (fed.length) out.push(`Fed decision ${fed.map(dd).join(', ')}`);
    else if (M.m.rows.length) out.push('no Fed decision');
    if (cpi.length) out.push(`CPI ${cpi.map(dd).join(', ')}`);
    if (pce.length) out.push(`PCE ${pce.map(dd).join(', ')}`);
    if (jobs.length) out.push(`jobs report ${jobs.map(dd).join(', ')}`);
    const e = M.e, name = (SCOPES.find(s => s[0] === S.ix) || SCOPES[0])[1], up = e.confirmed + e.estimated;
    if (up) out.push(`${up} ${name === 'S&P 500' ? 'S&P 500 companies' : 'of the ' + name} due to report: ${e.confirmed} confirmed, ${e.estimated} estimated`);
    if (e.reported) out.push(`${e.reported} reported`);
    return out.length ? out.join(' · ') + '.' : '';
  }
  function notes(M) {
    const P = window.Planning, doc = P ? P._S.doc : null, out = [], y = M.ym.slice(0, 4);
    if (!M.m.releases) out.push(`The inflation, jobs and growth dates couldn't be read${P && P._S.err ? ` (${P._S.err})` : ''}. The Fed's meetings and the market holidays are the site's own copy.`);
    else if (y < M.m.fromYear || y > M.m.throughYear) out.push(`The inflation, jobs and growth dates on file are ${M.m.fromYear === M.m.throughYear ? M.m.fromYear + "'s" : M.m.fromYear + ' to ' + M.m.throughYear}: none for ${monthName(M.ym)}.`);
    if (S.err.earn && !S.earn) out.push(`The earnings dates couldn't be read (${S.err.earn}).`);
    else if (S.err.uni && !S.uni) out.push(`The list of index members couldn't be read (${S.err.uni}), so earnings are left out.`);
    else if (!M.e.marked) out.push("The earnings file doesn't say yet which dates the companies have confirmed: every one is shown as an estimate.");
    if (M.e.late) out.push(`${M.e.late} expected date${M.e.late === 1 ? '' : 's'} passed with no report on file: left out.`);
    return { doc, out };
  }
  const CSS = `.cal-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
    .cal-head{font-family:var(--mono);font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-faint);padding:0 4px}
    .cal-day{border:1px solid var(--rule);border-radius:4px;padding:7px 8px;min-height:92px;min-width:0;overflow:hidden}
    .cal-day[data-cal-day]{cursor:pointer}.cal-day.cal-open{border-color:var(--amber)}.cal-out{border:0;min-height:0}.cal-dow{display:none}
    .cal-mini{display:none}.cal-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin:0 2px 0 0}.cal-n{font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)}.cal-x{display:block;font-family:var(--mono);font-size:8.5px;color:var(--ink-faint)}
    @media (max-width:760px){.cal-grid{gap:3px}.cal-day{min-height:58px;padding:4px 4px}.cal-full{display:none}.cal-mini{display:block;line-height:1.2}.cal-head{padding:0;text-align:center}.cal-day>div:first-child{margin-bottom:2px!important}.cal-rep{display:none}}`;
  function view() {
    const t = today(), P = window.Planning, M = month(S.ym, t), n = notes(M), e = S.earn;
    const btn = (on, attr, label) => `<button type="button" class="seg-btn ${on ? 'active' : ''}" ${attr} style="font-size:10px">${esc(label)}</button>`;
    const src = P && n.doc ? ['fomc', 'bls', 'bea', 'nyse'].map(k => P.sourceLine(n.doc, k)).filter(Boolean).join('<br>') : '';
    return `<style>${CSS}</style><section class="company-card" style="margin:0 0 12px">
        <div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center">
          ${btn(false, `data-cal-move="-1" aria-label="${esc(monthName(addMonth(S.ym, -1)))}"`, '‹')}<strong style="font-size:18px;color:var(--ink);min-width:150px;text-align:center">${esc(monthName(S.ym))}</strong>${btn(false, `data-cal-move="1" aria-label="${esc(monthName(addMonth(S.ym, 1)))}"`, '›')}
          <span class="seg-control" style="flex-wrap:wrap">${SHOW.map(([k, l]) => btn(S.show === k, `data-cal-show="${k}"`, l)).join('')}</span>
          <span class="seg-control" style="flex-wrap:wrap">${SCOPES.map(([k, l]) => btn(S.ix === k, `data-cal-ix="${k}"`, l)).join('')}</span></div>
        <div style="font-size:12.5px;color:var(--ink);line-height:1.6;margin-top:10px">${P ? P.tag('US') : ''} ${esc(summary(M))}</div>
        ${n.out.map(x => `<div style="font-family:var(--mono);font-size:10px;color:var(--amber);margin-top:6px;line-height:1.5">${esc(x)}</div>`).join('')}
        <div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin-top:8px;line-height:1.6"><strong style="color:var(--ink)">AAA</strong> the company confirmed the date · <em>~AAA</em> estimated, can move · ✓AAA reported · largest companies first · tap a day for all of it</div>
      </section>${grid(M, t)}${S.open && S.open.slice(0, 7) === S.ym ? dayTable(M, S.open) : ''}
      <div style="${small};margin-top:12px">Times are New York's. Agencies can move a release; the page re-reads their schedules every day.${e ? ` Earnings dates: Yahoo and Finnhub, read ${esc(fmt(String(e.asOf || '').slice(0, 10) || t, { month: 'short', day: 'numeric', year: 'numeric' }))}; "confirmed" = the company set the date and its earnings call fits it.` : ''}${src ? '<br>' + src : ''}</div>`;
  }
  function wire(host) {
    const on = (sel, f) => host.querySelectorAll(sel).forEach(el => { el.onclick = ev => { f(el, ev); }; });
    const paint = () => { host.innerHTML = view(); wire(host); };
    on('[data-cal-move]', el => { S.ym = addMonth(S.ym, +el.dataset.calMove); S.open = null; paint(); });
    on('[data-cal-show]', el => { S.show = el.dataset.calShow; paint(); });
    on('[data-cal-ix]', el => { S.ix = el.dataset.calIx; paint(); });
    on('[data-cal-day]', el => {
      S.open = S.open === el.dataset.calDay ? null : el.dataset.calDay;
      paint();
      const tb = S.open && host.querySelector('[data-cal-table]');
      if (tb && tb.scrollIntoView) tb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });   // on a phone the table is below the whole month
    });
    on('[data-cal-tick]', (el, ev) => { ev.stopPropagation(); openTicker(el.dataset.calTick); });
  }
  function openTicker(t) { const inp = document.getElementById('ticker'); if (inp) inp.value = t; if (typeof switchTab === 'function') switchTab('valuation'); if (typeof loadValuation === 'function') loadValuation(); }

  async function render(host) {
    if (!host) return;
    if (!S.ym) S.ym = startMonth(today());
    if (!S.earn) host.innerHTML = `<div style="${small};padding:20px 0">Loading the calendar…</div>`;
    await load();
    if (host.isConnected === false) return;
    host.innerHTML = view();
    wire(host);
  }

  window.CalendarTab = { render, view, load, month, startMonth, addMonth, _S: S };
})();
