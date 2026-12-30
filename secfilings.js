/* ==========================================================================
   >>> FILE PATH: secfilings.js   (index.html loads it after marketextras.js)
   z219 - WHAT THE FILINGS SAY, beyond the 10-K (owner 12-17: "read form 144s, form 4s, 10-Qs … who sold shares …
   8-Ks should be the main source for changes … Good management should be followed, bad management shown").
   Data: TRAPP2-ANALYTICS data/sec/<T>.json (pipeline/fetch_sec.py + sec_more.py, twice a day):
     leadership  - the company's leadership timeline: 8-K Item 5.02 (who left / was appointed / elected / reinstated,
                   effective when; primary), Form 4 titles, Form 144 relationships, the 10-Q's 10b5-1 table
     form144     - notices of planned insider sales (seller, shares, $, date, broker, the 10b5-1 plan's date)
     periodic    - the newest 10-Q / 10-K read from its XBRL: the quarter, revenue by segment / product / region,
                   customer concentration, buybacks and what's left, 10b5-1 plans, subsequent events
     k502Review  - 5.02 filings where no change was recognised (read them on EDGAR; nothing is guessed)
   data/sec/people/<letter>.json - each person's roles across companies (the profile).
   · Valuation → 'Filings · insiders · short' card: SecFilings.cardHtml(tk, doc) (marketextras.js calls it)
   · CEO / Leadership tool: SecFilings.mountLeaders(tk) puts 'From SEC filings' at the top (app.js fnCEO calls it)
   z228 - THE MANAGEMENT SCORE (owner 12-17: "Good management should be followed, bad management shown"): 0-100 from
   the filings (TRAPP2-ANALYTICS pipeline/management_score.py -> data/sec/management/<letter>.json): turnover (8-K
   5.02), conduct (5.02 sentences, 4.02 / 4.01 / 5.05 / 3.01 / 1.03), insiders (Form 4 selling clusters, open-market
   buys, sales soon after a 10b5-1 adoption), pay after a CEO / CFO exit, officer tenure. Shown on top of both views
   with every reason, its points and its filing; 'not scored' when too few filings are read yet.
   z285 - + the board, from the newest proxy (DEF 14A): its reasons arrive with the rest (kind 'board'); the 'read:' line
   names the proxy and its date, or that none is read yet / it couldn't be read.
   z286 - the score's row comes from Supabase first (management_scores, the analytics project the app already reads live
   quotes from; anon read-only), the GitHub shard when there is no row, the request fails or takes 4 s, or the row is
   more than 4 days old and the shard is newer. The 'read:' line ends with the day it was scored and where it came from.
   z370 - ENTERED BY COLLIN: a role given with a Review answer (a 5 %+ holder's role at the company, datareview.js) shows in the
   Leadership tool under the filings' people, in a part of its own with its date and source - never mixed into what a filing
   says, never in place of it (ceoNow() and the score read the filings' people only). From TRAPP2-ANALYTICS
   data/sec/holders/decisions.json; on the owner's device an answer that file doesn't have yet shows too, marked as waiting.
   z402 - FIRST NAME FIRST: a filing writes a name either way ('Stedke Trevor J.' on a Form 144), and TRAPP2-ANALYTICS z394 settles
   which word is the last name. doc.names.shown holds every spelling that reads differently, so a seller, a plan or a holder shows
   as 'Trevor J. Stedke'. On the owner's device a person also says when a last name alone was counted as theirs, and when the
   order of the name isn't settled; a visitor sees neither.
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.SecFilings) return;
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = v => v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + '$' + (Math.abs(v) >= 1e12 ? (Math.abs(v) / 1e12).toFixed(2) + 'T' : Math.abs(v) >= 1e9 ? (Math.abs(v) / 1e9).toFixed(2) + 'B' : Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(2) + 'M' : Math.abs(v) >= 1e3 ? (Math.abs(v) / 1e3).toFixed(1) + 'K' : Math.abs(v).toFixed(0));
  const num = (v, d = 0) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const pc = v => v == null || !isFinite(v) ? '—' : `<span style="color:${v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'inherit'}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%</span>`;
  const H = t => `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);letter-spacing:.08em;margin:12px 0 4px">${t}</div>`;
  const ROW = 'font-family:var(--mono);font-size:10.5px;padding:3px 0;border-bottom:1px solid var(--rule);line-height:1.5;overflow-wrap:anywhere';
  const DIM = 'color:var(--ink-faint)';
  const edgar = (cik, acc) => cik && acc ? `https://www.sec.gov/Archives/edgar/data/${cik}/${String(acc).replace(/-/g, '')}/` : null;
  const link = (u, t) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener" style="color:var(--ink-dim)">${t}</a>` : t;
  const ACT = { appointed: ['appointed', 'var(--pos)'], elected: ['elected', 'var(--pos)'], reinstated: ['reinstated', 'var(--amber)'],
                resigned: ['left', 'var(--neg)'], terminated: ['removed', 'var(--neg)'], 'not standing': ['not standing again', 'var(--amber)'] };
  const C = {};
  async function J(path, ttlMin = 10) {
    if (C[path] && Date.now() - C[path].t < ttlMin * 60000) return C[path].v;
    let v = null;
    try { const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/${path}?_=${Math.floor(Date.now() / 600000)}`, { cache: 'no-cache' }); if (r.ok) v = await r.json(); } catch (e) {}
    C[path] = { t: Date.now(), v };
    return v;
  }
  const named = (d, s) => { const m = ((d || {}).names || {}).shown || {}; return (Object.prototype.hasOwnProperty.call(m, s) && m[s]) || s; };       // z402
  const mine = () => { try { return typeof isOwnerDevice === 'function' && isOwnerDevice() === true; } catch (e) { return false; } };
  const doc = tk => J(`data/sec/${encodeURIComponent(tk)}.json`);

  // z350 (SR-134): who runs the company, by its own filings. The page's name comes from the data feed's list of officers, and
  // on 12-30 that was someone else at about 105 of 850 companies: Tim Cook at Apple, Jeff Bezos at Amazon, the CFO at Disney, the
  // chairman at Vertiv. The SEC's record has the title itself: Form 4, 8-K Item 5.02, 10-Q.
  // -> { name, title, source, asOf } when exactly one person holds it now and it isn't the one the page already names
  const nameWords = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g, '').toLowerCase().replace(/\b(mr|mrs|ms|dr|prof|sir|jr|sr|ii|iii|iv|ph\.?\s?d|cpa|cfa|esq|j\.?d|m\.?b\.?a|m\.?d|m\.?sc)\b\.?/g, ' ').replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 1);
  function prettyName(s) {
    const w = String(s || '').replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean), suf = w.filter(x => /^(jr|sr|ii|iii|iv)$/i.test(x)), rest = w.filter(x => !/^(jr|sr|ii|iii|iv)$/i.test(x));
    const cap = x => (x.length === 1 ? x.toUpperCase() + '.' : x === x.toLowerCase() ? x[0].toUpperCase() + x.slice(1) : x.replace(/^([DO])([A-Z][a-z]+)$/, "$1'$2"));   // DAmaro, OKelly
    return rest.map(cap).concat(suf.map(x => (/^i/i.test(x) ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1).toLowerCase() + '.'))).join(' ');
  }
  function ceoNow(d, feedName, today) {
    const day = today || new Date().toISOString().slice(0, 10), old = new Date(Date.parse(day) - 400 * 864e5).toISOString().slice(0, 10), now = [];
    for (const p of Object.values(((d || {}).leadership || {}).people || {})) for (const r of p.roles || []) {
      const at = r.asOf || r.start || '';
      if (/^(Interim |Acting )?CEO$/.test(r.title || '') && !r.end && at >= old && !(r.start && r.start > day)) now.push({ name: p.name, title: r.title, source: r.source, asOf: at, w: nameWords(p.name) });
    }
    if (!now.length) return null;
    // the same person: the feed's surname (degrees and licences after it dropped), or two names in common
    const feed = nameWords(feedName), last = nameWords(String(feedName || '').replace(/,.*$/, '').replace(/(\s+(\(?[A-Z]{2,6}\)?|[A-Za-z]+\.[A-Za-z.]*|[BM]Sc|Eng|Dip))+$/, '')).pop();
    if (now.some(x => (last && x.w.includes(last)) || feed.filter(k => x.w.includes(k)).length > 1)) return null;
    now.sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
    if (now.some(x => !x.w.some(k => k.length > 2 && now[0].w.includes(k)))) return null;          // two people hold it: not ours to pick
    const best = now.find(x => x.w.length > 1) || now[0];
    return { name: prettyName(best.name), title: best.title, source: best.source, asOf: best.asOf };
  }

  // ------------------------------------------------------------------------------------- z228: the management score
  const shardOf = tk => { const c = String(tk || '_').charAt(0).toLowerCase(); return /[a-z0-9]/.test(c) ? c : '_'; };
  // z286: the row from Supabase first (management_scores, written by the same SEC run as the shards: one ticker, ~0.5 KB
  // instead of a 50-100 KB shard), the GitHub shard when the app has no Supabase project, the request fails or takes over
  // 4 s, the row is missing, or it is older than 4 days (a sync that stopped - Data Health's 'Supabase management scores'
  // row says so). A shard's asOf is when its scores last changed, so an old row still wins when the shard is older.
  const SB_MAX_AGE_H = 96, MC = {};
  async function sbRow(tk, fetchFn) {
    let u = '', a = '';
    try {
      u = typeof getAnalyticsSupabaseUrl === 'function' ? getAnalyticsSupabaseUrl() : '';
      a = typeof getAnalyticsSupabaseAnon === 'function' ? getAnalyticsSupabaseAnon() : '';
    } catch (e) {}
    u = String(u || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, ''); a = String(a || '').trim();
    if (!u || !a) return null;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), 4000) : null;
    try {
      const r = await (fetchFn || fetch)(`${u}/rest/v1/management_scores?ticker=eq.${encodeURIComponent(tk)}&select=ticker,score,label,points,evidence,reasons,window,why_not,version,as_of`,
        { headers: Object.assign((k => (/^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(String(k || '')) ? { apikey: k, Authorization: 'Bearer ' + k } : { apikey: k }))(a), { Accept: 'application/json' }), cache: 'no-store',   // z345: Bearer only for a legacy JWT key
         signal: ctl ? ctl.signal : undefined });
      if (!r.ok) return null;
      const rows = await r.json();
      return Array.isArray(rows) && rows[0] && rows[0].ticker ? rows[0] : null;
    } catch (e) { return null; } finally { if (tm) clearTimeout(tm); }
  }
  const fromRow = r => ({ score: r.score, label: r.label, points: r.points, evidence: r.evidence, reasons: Array.isArray(r.reasons) ? r.reasons : [],
                          window: r.window && typeof r.window === 'object' ? r.window : {}, why: r.why_not, version: r.version, asOf: r.as_of, src: 'Supabase' });
  async function mgmtOf(tk) {
    tk = String(tk || '').toUpperCase();
    if (MC[tk] && Date.now() - MC[tk].t < 30 * 60000) return MC[tk].v;
    const row = await sbRow(tk);
    const rowT = row && row.as_of ? Date.parse(row.as_of) : NaN;
    let v = null;
    if (row && rowT > 0 && Date.now() - rowT <= SB_MAX_AGE_H * 3600000) v = fromRow(row);
    else {
      const sh = await J(`data/sec/management/${encodeURIComponent(shardOf(tk))}.json`, 30);
      const g = ((sh && sh.scores) || {})[tk] || null;
      const shT = sh && sh.asOf ? Date.parse(sh.asOf) : NaN;
      if (g && !(row && rowT > shT)) v = Object.assign({}, g, { asOf: sh.asOf, src: 'GitHub' });   // the shard unless the old row is newer
      else if (row) v = fromRow(row);
    }
    MC[tk] = { t: Date.now(), v };
    return v;
  }
  const MCOL = s => (s == null ? 'var(--ink-faint)' : s >= 75 ? 'var(--pos)' : s >= 60 ? 'var(--ink)' : s >= 45 ? 'var(--amber)' : 'var(--neg)');
  function mgmtHtml(tk, m) {
    if (!m) return '';
    const head = `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);letter-spacing:.08em;margin:2px 0 4px">MANAGEMENT SCORE · FROM THE FILINGS</div>`;
    const W = m.window || {};
    const P = W.proxy;                                                    // z285: the proxy (DEF 14A) the board was read from
    const prox = P ? (P.err ? `proxy (DEF 14A) ${esc(P.filed || '')} unreadable` : `proxy (DEF 14A) ${esc(P.filed || '')} ${P.read ? '✓' : '- wording not recognised'}`) : 'no proxy (DEF 14A) read yet';
    const asof = m.asOf ? ` · scored ${esc(String(m.asOf).slice(0, 10))}${m.src ? ` (${esc(m.src)})` : ''}` : '';      // z286: when, and from where
    const read = `read: 8-K 5.02 ${W.k502 ? 'line by line ✓' : 'not read line by line yet'} · ${num(W.events)} 8-K${W.events === 1 ? '' : 's'} · ${num(W.form4)} Form 4 trade${W.form4 === 1 ? '' : 's'} · ${num(W.form144)} Form 144 · ${num(W.plans)} 10b5-1 plan row${W.plans === 1 ? '' : 's'} · ${prox}${W.from ? ` · ${esc(W.from)} → ${esc(W.to || '')}` : ''}${asof}`;
    if (m.score == null) {
      return `<div class="secf-mgmt" style="margin:0 0 8px">${head}<div style="${ROW}"><b style="${DIM}">not scored</b> <span style="${DIM}">- ${esc(m.why || 'too few filings read yet')}</span></div><div style="font-family:var(--mono);font-size:9px;${DIM};margin-top:3px">${read}</div></div>`;
    }
    const col = MCOL(m.score), pct = Math.max(0, Math.min(100, m.score));
    const bar = `<div style="position:relative;height:6px;background:var(--rule);border-radius:3px;margin:5px 0 2px;max-width:320px" title="0-100 · the mark is 60 (nothing adverse on file)">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${pct}%;background:${col};border-radius:3px;opacity:.85"></div>
        <div style="position:absolute;left:60%;top:-2px;bottom:-2px;width:1px;background:var(--ink-faint)"></div></div>`;
    const rs = (m.reasons || []).map(r => `<div style="${ROW}"><b style="color:${r.pts > 0 ? 'var(--pos)' : r.pts < 0 ? 'var(--neg)' : 'inherit'};display:inline-block;min-width:2.4em">${r.pts > 0 ? '+' : r.pts < 0 ? '−' : ''}${Math.abs(r.pts)}</b> ${r.date ? `<span style="${DIM}">${esc(r.date)}</span> ` : ''}${esc(r.text)} ${r.url ? link(r.url, 'filing ↗') : ''}</div>`).join('');
    return `<div class="secf-mgmt" style="margin:0 0 8px">${head}
      <div style="display:flex;align-items:baseline;gap:8px;font-family:var(--mono)"><span style="font-size:22px;font-weight:800;color:${col};line-height:1">${m.score}</span><span style="font-size:11px;font-weight:700;color:${col};text-transform:uppercase;letter-spacing:.06em">${esc(m.label)}</span><span style="font-size:9.5px;${DIM}">60 ${m.points >= 0 ? '+' : '−'} ${Math.abs(m.points || 0)}</span></div>${bar}
      ${rs || `<div style="${ROW};${DIM}">nothing adverse or positive on file in the window - 60</div>`}
      <div style="font-family:var(--mono);font-size:9px;${DIM};margin-top:4px;line-height:1.5">${read}<br>60 = nothing adverse on file. Turnover (8-K 5.02), conduct (5.02 wording, 4.02 restatement, 4.01 auditor, 5.05 ethics waiver, 3.01 delisting, 1.03 bankruptcy), insiders (3+ sellers in 30 days, open-market buys, a sale within 90 days of a 10b5-1 adoption), pay after a CEO / CFO exit, officer tenure, holdings kept, the board (the proxy: a controlled company −3, under half / two thirds independent −4 / −2, the CEO also Chair with no lead independent director −2; capped −6). 75+ strong · 60-74 steady · 45-59 watch · 30-44 weak · under 30 poor. A summary of what was filed - not a judgement of people.</div></div>`;
  }
  async function fillMgmt(tk) {
    const el = document.getElementById(`secf-mgmt-${tk}`);
    if (!el || el.dataset.done) return;
    el.dataset.done = '1';
    const m = await mgmtOf(tk);
    if (el.isConnected) el.innerHTML = m ? mgmtHtml(tk, m) : '';
  }

  function roleLine(r) {
    const when = r.start || r.end ? `${r.start || '…'} → ${r.end || (r.status === 'former' ? '?' : 'now')}` : (r.asOf ? `as of ${r.asOf}` : '');
    const st = r.status === 'former' ? `<span style="${DIM}">former</span>` : r.status === 'interim' ? '<span style="color:var(--amber)">interim</span>' : r.status === 'reported' ? `<span style="${DIM}">reported</span>` : '<span style="color:var(--pos)">current</span>';
    return `${esc(r.title)} · ${st}${when ? ` <span style="${DIM}">${esc(when)}</span>` : ''} <span style="${DIM}">(${esc(r.source)}${r.endInferred ? ', end inferred: successor appointed' : ''})</span>`;
  }

  // ------------------------------------------------------------------------------- the Valuation card's sections
  function changesHtml(d, n = 8) {
    const ch = ((d.leadership || {}).changes) || [];
    const rv = d.k502Review || [];
    if (!ch.length && !rv.length) return H('LEADERSHIP CHANGES · 8-K ITEM 5.02') + `<div style="${ROW};${DIM}">none read yet (8-Ks with Item 5.02 from the last 3 years are read as the SEC run reaches this company)</div>`;
    return H('LEADERSHIP CHANGES · 8-K ITEM 5.02') + ch.slice(0, n).map(c => {
      const a = ACT[c.action] || [c.action, 'inherit'];
      return `<div style="${ROW}"><span style="${DIM}">${esc(c.date || '')}</span> <b>${esc(named(d, c.name))}</b> <span style="color:${a[1]}">${esc(a[0])}</span> ${esc((c.titles || []).join(', ') || '(role not stated)')} ${link(edgar(d.cik, c.acc), '8-K ↗')}</div>`;
    }).join('') + (rv.length ? `<div style="${ROW};color:var(--amber)">${rv.length} Item 5.02 filing${rv.length === 1 ? '' : 's'} with no change recognised: ${rv.slice(-3).map(x => link(edgar(d.cik, x.acc), esc(x.filed))).join(' · ')} - read on EDGAR</div>` : '');
  }

  function f144Html(d, n = 8) {
    const f = d.form144 || [];
    const head = H('FORM 144 · PLANNED INSIDER SALES · 12 MONTHS');
    if (!f.length) return head + `<div style="${ROW};${DIM}">none on file</div>`;
    const tot = f.filter(x => (x.filed || '') >= new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10));
    return head + `<div style="font-family:var(--mono);font-size:10px;${DIM};margin-bottom:3px">90 days: ${tot.length} notice${tot.length === 1 ? '' : 's'} · ${money(tot.reduce((s, x) => s + (x.value || 0), 0))} · ${new Set(tot.map(x => named(d, x.seller))).size} seller(s)</div>`
      + f.slice(0, n).map(x => `<div style="${ROW}"><span style="${DIM}">${esc(x.saleDate || x.filed)}</span> <b>${esc(named(d, x.seller))}</b> <span style="${DIM}">(${esc((x.relationship || []).join(', ') || '—')})</span> · ${num(x.shares)} sh · ${money(x.value)}${x.price ? ` <span style="${DIM}">≈ $${num(x.price, 2)}</span>` : ''}${x.planDate ? ` · <span title="Rule 10b5-1 plan adopted">10b5-1 plan ${esc(x.planDate)}</span>` : ''}${(x.acquired || [])[0] ? ` <span style="${DIM}">· from ${esc(x.acquired[0].nature)}</span>` : ''} ${link(edgar(d.cik, x.acc), '↗')}</div>`).join('');
  }

  function periodicHtml(d) {
    const p = d.periodic;
    if (!p || !p.period) return H('LATEST 10-Q / 10-K · READ') + `<div style="${ROW};${DIM}">not read yet</div>`;
    const q = p.quarter || {}, b = p.balance || {};
    const len = /10-K/i.test(p.formFiled || p.form || '') ? 'year' : 'quarter';
    // z289: the filing's own labels; parts sit under their parent (Products: iPhone · Mac · …), 'Total …' rows dimmed
    const one = r => `${esc(r.label)} ${money(r.value)}${r.yoy != null ? ' ' + pc(r.yoy) : ''}${r.share != null ? ` <span style="${DIM}">${r.share.toFixed(0)}%</span>` : ''}`;
    const split = Object.entries(p.split || {}).map(([k, rows]) => {
      const top = rows.filter(r => !r.in);
      const parts = r => rows.filter(x => x.in === r.label);
      return `<div style="${ROW}" data-split="${esc(k)}"><span style="${DIM}">by ${esc(k)}:</span> ${top.slice(0, 6).map(r => r.total
        ? `<span style="${DIM}">${one(r)}</span>${r.parts ? ` <span style="${DIM}">(${parts(r).map(one).join(' · ')})</span>` : ''}`
        : one(r) + (r.parts ? ` <span style="${DIM}">(${parts(r).map(one).join(' · ')})</span>` : '')).join(' · ')}</div>`;
    }).join('');
    const conc = (p.concentration || []).length ? `<div style="${ROW}"><span style="${DIM}">customer concentration:</span> ${(p.concentration || []).slice(0, 6).map(c => `${esc(c.customer || 'customer')} ${c.pct}% <span style="${DIM}">of ${esc(/receiv/i.test(c.of) ? 'receivables' : /revenue/i.test(c.of) ? 'revenue' : c.of)}</span>`).join(' · ')}</div>` : '';
    const plans = (p.plans || []).length ? `<div style="${ROW}"><span style="${DIM}">trading plans (Item 5):</span> ${p.plans.map(x => `${esc(named(d, x.name))} <span style="${DIM}">${esc(x.title || '')}</span> ${esc(x.action)} ${esc(x.adopted || x.terminated || '')}${x.shares ? ` · ${num(x.shares)} sh` : ''}${x.expires ? ` <span style="${DIM}">to ${esc(x.expires)}</span>` : ''}`).join(' · ')}</div>` : '';
    const txt = Object.entries(p.text || {}).map(([k, v]) => `<details style="${ROW}"><summary style="cursor:pointer">${esc(k.replace(/([A-Z])/g, ' $1').toLowerCase())}</summary><div style="${DIM};margin-top:3px">${esc(v)}</div></details>`).join('');
    return H(`LATEST ${esc(p.formFiled || p.form)} · ${esc(p.fp || '')} FY${esc(p.fy || '')} · PERIOD ${esc(p.period)} · FILED ${esc(p.filed || '')} ${link(p.url, '↗')}`)
      + `<div style="${ROW}">revenue ${money(q.revenue)} ${q.revenueYoY != null ? pc(q.revenueYoY) + ` <span style="${DIM}">y/y</span>` : ''} · gross margin ${q.grossMargin != null ? q.grossMargin.toFixed(1) + '%' : '—'} · operating margin ${q.operatingMargin != null ? q.operatingMargin.toFixed(1) + '%' : '—'} · net income ${money(q.netIncome)} · EPS ${q.epsDiluted != null ? '$' + num(q.epsDiluted, 2) : '—'} <span style="${DIM}">(the ${len})</span></div>`
      + `<div style="${ROW}">cash ${money(b.cash)} · long-term debt ${money(b.longTermDebt)}${q.buybackValue != null ? ` · bought back ${money(q.buybackValue)}${q.buybackShares ? ` (${num(q.buybackShares / 1e6, 1)}M sh)` : ''}` : ''}${b.buybackLeft != null ? ` · authorisation left ${money(b.buybackLeft)}` : ''}${q.dps != null ? ` · dividend $${num(q.dps, 2)}/sh` : ''}${q.operatingCashFlowYtd != null ? ` · operating cash flow YTD ${money(q.operatingCashFlowYtd)}` : ''}</div>`
      + split + conc + plans + txt;
  }

  function cardHtml(tk, d) {
    if (!d) return '';
    setTimeout(() => fillMgmt(String(tk).toUpperCase()), 0);     // z228: the score on top, filled from its shard
    return `<div id="secf-card-${esc(tk)}"><div id="secf-mgmt-${esc(String(tk).toUpperCase())}"></div>${changesHtml(d)}${f144Html(d)}${periodicHtml(d)}<div style="font-family:var(--mono);font-size:9px;${DIM};margin-top:6px;line-height:1.5">Read from SEC EDGAR by TRAPP2-ANALYTICS (8-K Item 5.02, Form 144, Form 4, the 10-Q / 10-K's XBRL) twice a day. Leadership history and profiles: the CEO / Leadership tool.</div></div>`;
  }

  // ------------------------------------------------------------------------------------- the Leadership tool
  async function profile(key) {
    const sh = await J(`data/sec/people/${encodeURIComponent((key || '_')[0].match(/[a-z]/) ? key[0] : '_')}.json`, 30);
    return ((sh && sh.people) || {})[key] || null;
  }

  // z370: the roles entered by hand for one company: the public file's, then this device's own answers it doesn't have yet
  function enteredRoles(tk, dec, log) {
    const pub = ((dec || {}).decisions || {})[tk] || {}, out = [], have = {};
    for (const [key, r] of Object.entries(pub)) if (r && r.role && r.role.title) { have[key] = String(r.role.at || r.answeredAt || '~'); out.push({ key, name: r.name, role: r.role, answer: r.answer, at: r.role.at || r.answeredAt }); }
    const last = {};
    for (const r of Array.isArray(log) ? log : []) if (r && r.k === 'holder' && r.t === tk && r.id && !(last[r.id] && last[r.id].at > r.at)) last[r.id] = r;
    for (const r of Object.values(last)) {
      const key = String(r.id).split(':').slice(2).join(':'), i = have[key] && r.at > have[key] ? out.findIndex(x => x.key === key) : -1;
      if (i >= 0 && !(r.a === out[i].answer && r.more && r.more.role === out[i].role.title)) { out.splice(i, 1); delete have[key]; }   // z384: put back or answered again since the last SEC run
      if (r.more && r.more.role && !have[key] && (r.a === 'yes' || r.a === 'no')) out.push({ key, name: ((r.ref || {}).names || [])[0], answer: r.a, at: r.at, waiting: true,
        role: { title: r.more.role, status: r.more.status, from: r.more.from, to: r.more.to, source: r.more.source } });
    }
    return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  function enteredHtml(rows, people) {
    if (!rows || !rows.length) return '';
    const words = key => String(key || '').split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    return H('ENTERED BY COLLIN · NOT FROM A FILING') + rows.map(x => {
      const r = x.role, src = /^https:\/\/[^\s"'<>]+$/.test(r.source || '') ? r.source : '';
      const when = r.from || r.to ? ` <span style="${DIM}">${esc(r.from || '…')} → ${esc(r.to || (r.status === 'former' ? '?' : 'now'))}</span>` : '';
      const st = r.status === 'former' ? ` · <span style="${DIM}">former</span>` : r.status === 'current' ? ' · <span style="color:var(--pos)">current</span>' : '';
      return `<div class="secf-entered" style="${ROW}"><b>${esc(x.name || words(x.key))}</b> — ${esc(r.title)}${st}${when} <span style="${DIM}">(entered by Collin ${esc(String(x.at || '').slice(0, 10))}${src ? `, <a href="${esc(src)}" target="_blank" rel="noopener noreferrer" style="color:var(--ink-dim)">${esc(src.slice(8).split(/[/?#]/)[0].replace(/^www\./, ''))} ↗</a>` : ', no source given'}) · ${x.answer === 'yes' ? 'counted' : 'not counted'} in the management score${x.waiting ? ' · <span style="color:var(--amber)">only on your device until the next SEC run</span>' : ''}${(people || {})[x.key] ? " · the filings' own record of this person is above" : ''}</span></div>`;
    }).join('');
  }

  function nameNote(p) {                        // z402: for the owner, who can settle it in Review
    const a = (p.assumed || []).map(x => `${[].concat(x.in || []).join(' and ') || 'A filing'} says only '${x.said}'`);
    return (a.length ? `<div class="secf-name" style="color:var(--amber)">${esc(a.join(' · '))}, counted as ${esc(p.name)} because no one else here has that last name.</div>` : '')
      + (p.order === 'unsure' ? '<div class="secf-name" style="color:var(--amber)">No filing settles which word is the last name, so it shows as filed. Review asks you.</div>' : '');
  }
  function leadersHtml(tk, d, m, entered) {
    const L = (d && d.leadership) || {};
    const P = Object.entries(L.people || {}).filter(([, p]) => (p.roles || []).length || p.sold144);
    const rank = p => { const r = p.roles || []; return r.some(x => /^(CEO|Interim CEO)$/.test(x.title) && x.status !== 'former') ? 0 : r.some(x => /CFO|Chair|President/.test(x.title) && x.status !== 'former') ? 1 : r.some(x => x.status !== 'former' && x.kind === 'officer') ? 2 : r.some(x => x.status !== 'former') ? 3 : 4; };
    P.sort((a, b) => rank(a[1]) - rank(b[1]) || String(a[1].name).localeCompare(String(b[1].name)));
    const ppl = P.map(([k, p]) => {
      const cur = (p.roles || []).filter(r => r.status !== 'former'), past = (p.roles || []).filter(r => r.status === 'former');
      const ev = (p.events || []).slice(-6).reverse().map(e => `<div style="${DIM}">${esc(e.effective || e.filed || '')} ${esc((ACT[e.action] || [e.action])[0])} ${esc((e.titles || []).join(', '))} ${link(edgar(d.cik, e.acc), '8-K ↗')}</div>`).join('');
      const s = p.sold144 ? `<div>Form 144: ${p.sold144.n} notice${p.sold144.n === 1 ? '' : 's'} · ${num(p.sold144.shares)} sh · ${money(p.sold144.value)} <span style="${DIM}">last ${esc(p.sold144.last || '')}</span></div>` : '';
      const f4 = p.form4 ? `<div style="${DIM}">Form 4 filer ${esc(p.form4.first || '')} → ${esc(p.form4.last || '')}${p.form4.tenPct ? ' · 10 % owner' : ''}</div>` : '';
      const pl = (p.plans || []).map(x => `<div style="${DIM}">10b5-1 plan ${esc(x.action)} ${esc(x.adopted || x.terminated || '')}${x.shares ? ` · ${num(x.shares)} sh` : ''}</div>`).join('');
      return `<details class="secf-person" data-key="${esc(k)}" style="${ROW}"><summary style="cursor:pointer"><b>${esc(p.name)}</b>${p.cik ? ` <span style="${DIM}">CIK ${esc(p.cik)}</span>` : ''} — ${cur.length ? cur.map(roleLine).join(' · ') : '<span style="' + DIM + '">no current role on file</span>'}</summary>
        <div style="padding:4px 0 2px 10px">${mine() ? nameNote(p) : ''}${past.map(r => `<div>${roleLine(r)}</div>`).join('')}${ev}${s}${f4}${pl}<div class="secf-elsewhere" style="${DIM}">other companies: …</div></div></details>`;
    }).join('');
    const ch = (L.changes || []).slice(0, 12).map(c => { const a = ACT[c.action] || [c.action, 'inherit']; return `<div style="${ROW}"><span style="${DIM}">${esc(c.date || '')}</span> <b>${esc(named(d, c.name))}</b> <span style="color:${a[1]}">${esc(a[0])}</span> ${esc((c.titles || []).join(', ') || '(role not stated)')} ${link(edgar(d.cik, c.acc), '8-K ↗')}</div>`; }).join('');
    return `<div id="secf-leaders" class="company-card" style="margin:0 0 14px">
      <div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim);text-transform:uppercase">From SEC filings · ${esc(tk)}</div>
      <div style="font-family:var(--mono);font-size:9.5px;${DIM};margin-top:3px;line-height:1.5">8-K Item 5.02 is the source for changes (who left, who was appointed, effective when); Form 4 / Form 144 titles fill in where no 8-K said ('reported'). An interim role ends when a successor is appointed ('end inferred'). Tap a person for their history here and at other companies.</div>
      ${m ? `<div style="margin-top:8px">${mgmtHtml(tk, m)}</div>` : ''}${ch ? H('CHANGES') + ch : ''}${H('PEOPLE')}${ppl || `<div style="${ROW};${DIM}">no filings read yet for ${esc(tk)}</div>`}
      ${enteredHtml(entered, L.people)}
      ${(d.k502Review || []).length ? `<div style="${ROW};color:var(--amber)">${d.k502Review.length} Item 5.02 filing(s) with no change recognised - ${d.k502Review.slice(-3).map(x => link(edgar(d.cik, x.acc), esc(x.filed))).join(' · ')}</div>` : ''}
    </div>`;
  }

  async function mountLeaders(tk) {
    tk = String(tk || '').toUpperCase();
    const body = document.getElementById('fn-overlay-body');
    if (!body || !tk) return;
    const [d, m, dec] = await Promise.all([doc(tk), mgmtOf(tk), J('data/sec/holders/decisions.json', 30)]);   // z228: the management score beside the people; z370: the entered roles
    if (!d || !document.getElementById('fn-overlay-body')) return;
    const old = document.getElementById('secf-leaders');
    if (old) old.remove();
    let log = [];
    try { if (typeof isOwnerDevice === 'function' && isOwnerDevice() === true && window.ReviewLog) log = window.ReviewLog.load(); } catch (e) {}
    body.insertAdjacentHTML('afterbegin', leadersHtml(tk, d, m, enteredRoles(tk, dec, log)));
    body.querySelectorAll('#secf-leaders details.secf-person').forEach(el => el.addEventListener('toggle', async () => {
      if (!el.open || el.dataset.loaded) return;
      el.dataset.loaded = '1';
      const pr = await profile(el.dataset.key), box = el.querySelector('.secf-elsewhere');
      const other = ((pr && pr.r) || []).filter(r => r[0] !== tk);
      const s144 = ((pr && pr.s144) || []).filter(r => r[0] !== tk);
      if (box) box.innerHTML = other.length || s144.length ? 'other companies: ' + other.map(r => `<a href="#" onclick="if(window.fnCEO){fnCEO('${esc(r[0])}')};return false" style="color:var(--ink-dim)">${esc(r[0])}</a> ${esc(r[1])} <span>(${esc(r[2])}${r[3] || r[4] ? ' ' + esc(r[3] || '…') + ' → ' + esc(r[4] || 'now') : ''})</span>`).join(' · ') + s144.map(r => ` · ${esc(r[0])} Form 144 ×${r[1]} ${money(r[2])}`).join('') : 'other companies: none on file';
    }));
  }

  window.SecFilings = { cardHtml, mountLeaders, doc, ceoNow, mgmtOf, mgmtHtml, VER: 'z289', _leadersHtml: leadersHtml, _enteredRoles: enteredRoles, _sbRow: sbRow, _periodicHtml: periodicHtml };
})();
