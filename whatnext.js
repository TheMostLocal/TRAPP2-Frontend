// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   whatnext.js      (index.html loads it after the tab modules)
//
//  z245 - WHAT COMES NEXT: the transition matrices and the prediction table (TRAPP2-FIRM STATUS §1r entry 6, build
//  order #5) on the Macro tab, under the quad. Reads two files the Today's Trends job writes (TRAPP2-ANALYTICS
//  pipeline/transitions.py):
//    data/derived/transitions.json   per family (the regime read, the official quad): today's state and how long it has
//                                    held, "from here" for each horizon with its 95 % interval, the matrix (row shares
//                                    with counts), the walk-forward test against persistence and the base rates, the
//                                    usual run lengths and the long-run mix
//    data/predictions/scorecard.json the prediction table's record - every prediction is kept (append-only), resolved
//                                    when its outcome is known, scored by Brier against the two naive forecasts
//  Read-only, probabilities only (unit-free - Units never touches it). Nothing here feeds the bot (§1b: only a read that
//  has proven itself does).
//  z299 (Claude Duet, main channel, 12-25 - STATUS §1r entry 81): the richer tables - the extra horizons (a week, a
//  month, a quarter) and families (Baa spread, the yield curve, the 10-year's move) show by themselves; each walk-forward
//  line says how many of its outcomes are independent and warns when that is thin; the record splits each subject by
//  horizon with a 95 % interval on the hit rate, and a month-by-month hit-rate line.
//  z306 (Claude Duet, main channel, 12-25 - Collin's 1236 ET pick "Sector predictions"): the eleven sector families
//  (sector.XLK ... - each sector against SPY over 21 sessions) show as one table, not eleven cards: how each did against
//  the S&P 500, the odds it leads or lags a month on, and whether that month-on test beats the base rates.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.WhatNext) return;
  const VER = 'z306';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v, d = 0) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%');
  const num = (v, d = 3) => (v == null || !isFinite(v) ? '—' : (+v).toFixed(d));
  const NAMES = {
    risk_on_melt_up: 'Risk-on melt-up', expansion: 'Expansion', neutral: 'Neutral', risk_off: 'Risk-off',
    1: 'Quad 1 · growth↑ inflation↓', 2: 'Quad 2 · growth↑ inflation↑', 3: 'Quad 3 · growth↓ inflation↑', 4: 'Quad 4 · growth↓ inflation↓',
    inverted: 'Inverted (10y below 3m)', flat: 'Flat (0-1 pt)', steep: 'Steep (2.5 pt+)', falling: 'Falling (-0.25 pt+ in 21 sessions)',
    steady: 'Steady', rising: 'Rising (+0.25 pt+ in 21 sessions)',
    lagging: 'Lagging', inline: 'In line', leading: 'Leading',
  };
  const nm = s => NAMES[s] || String(s);
  const short = s => (/^[1-4]$/.test(String(s)) ? 'Q' + s : nm(s));
  const stepWord = (step, k) => (step === 'month' ? (k === 1 ? 'next month' : `${k} months on`) : (k === 1 ? 'next session' : `${k} sessions on`));

  function bars(dist, states, ci, cur) {
    return states.map(s => {
      const p = dist[s] || 0, iv = (ci || {})[s] || [];
      return `<div style="display:grid;grid-template-columns:minmax(90px,150px) 1fr 54px;gap:8px;align-items:center;margin:3px 0">
        <span style="font-size:10px;color:${s === cur ? 'var(--amber)' : 'var(--ink-dim)'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(nm(s))}">${esc(nm(s))}</span>
        <span style="position:relative;height:9px;background:var(--bg-elev,rgba(255,255,255,.04));border:1px solid var(--rule)">
          <span style="position:absolute;left:0;top:0;bottom:0;width:${(p * 100).toFixed(1)}%;background:${s === cur ? 'var(--amber)' : 'var(--ink-faint)'};opacity:.75"></span>
          ${iv[0] != null ? `<span title="95% interval ${pct(iv[0])}–${pct(iv[1])}" style="position:absolute;top:-2px;bottom:-2px;left:${(iv[0] * 100).toFixed(1)}%;width:${Math.max(0.5, (iv[1] - iv[0]) * 100).toFixed(1)}%;border-left:1px solid var(--ink);border-right:1px solid var(--ink)"></span>` : ''}
        </span>
        <span style="font-size:10px;text-align:right;font-variant-numeric:tabular-nums">${pct(p)}</span></div>`;
    }).join('');
  }

  function matrix(h, states) {
    const head = states.map(s => `<th style="text-align:right;font-weight:400;padding:3px 6px">${esc(short(s))}</th>`).join('');
    const rows = states.map((s, i) => {
      const c = (h.counts || [])[i] || [], sh = (h.shares || [])[i] || [], n = c.reduce((a, b) => a + b, 0);
      return `<tr><td style="padding:3px 6px;white-space:nowrap">${esc(short(s))} <span style="color:var(--ink-faint)">(${n})</span></td>${states.map((t, j) =>
        `<td style="text-align:right;padding:3px 6px;font-variant-numeric:tabular-nums;${i === j ? 'color:var(--ink)' : 'color:var(--ink-dim)'}" title="${c[j] || 0} of ${n}">${sh[j] == null ? '—' : pct(sh[j])}</td>`).join('')}</tr>`;
    }).join('');
    return `<div style="overflow-x:auto"><table style="border-collapse:collapse;font-family:var(--mono);font-size:10px;min-width:280px">
      <thead><tr><th style="text-align:left;font-weight:400;padding:3px 6px;color:var(--ink-faint)">from ↓ to →</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function verdict(wf) {
    if (!wf || !wf.tested) return 'not enough history to test yet';
    const m = wf.model || {}, p = wf.persistence || {}, b = wf.baseRates || {};
    const line = `tested on ${wf.tested} steps, each from the history before it: the matrix hit ${pct(m.hitRate)} (Brier ${num(m.brier)}) · `
      + `"it stays" hit ${pct(p.hitRate)} (Brier ${num(p.brier)}) · the base rates hit ${pct(b.hitRate)} (Brier ${num(b.brier)})`;
    const call = wf.beatsPersistence ? 'its probabilities beat "it stays"' : 'it does not beat "it stays" yet';
    // z299: overlapping windows are not separate tests
    const ind = wf.independent != null && wf.independent !== wf.tested
      ? ` · ${wf.independent} of them independent${wf.thin ? ' - <span style="color:var(--amber)">too few to lean on</span>' : ''}`
      : (wf.thin ? ' · <span style="color:var(--amber)">too few to lean on</span>' : '');
    return `${line}${ind} - <strong style="color:${wf.beatsPersistence ? 'var(--pos)' : 'var(--amber)'}">${esc(call)}</strong> (lower Brier is better; 0 is perfect)`;
  }

  function family(name, f) {
    const states = f.states || [], cur = f.current || {}, hs = f.horizons || {};
    const runs = f.runLengths || {}, r = runs[cur.state] || {};
    const head = `<div style="display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:6px">
        <strong style="font-size:12px">${esc(f.label || name)}</strong>
        <span style="font-size:10px;color:var(--ink-dim)">now <b style="color:var(--amber)">${esc(nm(cur.state))}</b> · ${esc(cur.steps)} ${esc(f.step === 'month' ? 'month(s)' : 'snapshot(s)')} since ${esc(cur.since)}${r.mean ? ` · a ${esc(nm(cur.state))} run usually lasts ${esc(r.mean)} (median ${esc(r.median)}, ${esc(r.runs)} runs)` : ''}</span>
        <span style="font-size:9.5px;color:var(--ink-faint)">${esc(f.observations)} obs ${esc(f.first)} → ${esc(f.last)}${f.segments > 1 ? ` · ${esc(f.segments)} unbroken stretches` : ''}</span></div>`;
    const blocks = Object.keys(hs).sort((a, b) => a - b).map(k => {
      const h = hs[k], fh = h.fromHere || {};
      return `<div style="margin:8px 0 10px">
        <div style="font-size:10px;color:var(--ink-faint);letter-spacing:.08em;text-transform:uppercase;margin-bottom:3px">From here · ${esc(stepWord(f.step, +k))} · ${esc(fh.n)} past cases</div>
        ${fh.dist ? bars(fh.dist, states, fh.interval95, cur.state) : '<div style="font-size:10px;color:var(--ink-faint)">no case yet</div>'}
        <div style="font-size:9.5px;color:var(--ink-dim);line-height:1.5;margin-top:4px">${verdict(h.walkForward)}</div>
        <details style="margin-top:4px"><summary style="font-size:9.5px;color:var(--ink-faint);cursor:pointer">the matrix (${esc(h.pairs)} pairs, row shares - hover a cell for its count)</summary>${matrix(h, states)}</details>
      </div>`;
    }).join('');
    const mix = f.stationary ? `<div style="font-size:9.5px;color:var(--ink-faint)">long-run mix implied by the matrix: ${states.map((s, i) => `${esc(short(s))} ${pct(f.stationary[i])}`).join(' · ')} · base rates: ${states.map(s => `${esc(short(s))} ${pct((f.baseRates || {})[s])}`).join(' · ')}</div>` : '';
    return `<div style="padding:10px 0;border-top:1px solid var(--rule)">${head}${blocks}${mix}</div>`;
  }

  // z299: each subject by horizon - made / resolved, the hit rate with its 95 % interval against "it stays", skill
  function byHorizon(s) {
    const bh = s.byHorizon || {};
    const ks = Object.keys(bh).sort((a, b) => a - b);
    if (!ks.length) return '';
    const rows = ks.map(k => {
      const h = bh[k], iv = h.hitRate95;
      const skill = h.skillVsPersistence == null ? '' : ` · skill vs "it stays" ${(h.skillVsPersistence > 0 ? '+' : '') + (h.skillVsPersistence * 100).toFixed(0)}%`;
      return `<span style="white-space:nowrap">${esc(k)}-step: ${esc(h.made)} made · ${esc(h.resolved)} resolved${h.resolved ? ` · hit ${pct(h.hitRate)}${iv ? ` (95 %: ${pct(iv[0])}-${pct(iv[1])})` : ''} vs "it stays" ${pct(h.persistenceHitRate)}${skill}` : ''}</span>`;
    }).join(' · ');
    const hist = (s.history || []).slice(-6).map(m => `${esc(m.month)} ${pct(m.hitRate)} (${esc(m.resolved)})`).join(' · ');
    return `<div style="color:var(--ink-dim);font-size:9.5px">${rows}</div>${hist ? `<div style="color:var(--ink-faint);font-size:9.5px">hit rate by month resolved: ${hist}</div>` : ''}`;
  }

  function scoreBlock(sc) {
    const subs = (sc && sc.subjects) || {};
    const names = Object.keys(subs);
    if (!names.length) return '<div style="font-size:10px;color:var(--ink-faint)">The prediction table is empty - its first rows come with the next Today\'s Trends run.</div>';
    return names.sort().map(n => {
      const s = subs[n];
      const skill = v => (v == null ? '—' : (v > 0 ? '+' : '') + (v * 100).toFixed(0) + '%');
      const latest = (s.latest || []).slice(-5).reverse().map(x => `<span style="white-space:nowrap">${esc(String(x.id).split(':').slice(1).join(':'))} → ${esc(short(x.top))} ${pct(x.p)}${x.actual != null ? ` · was ${esc(short(x.actual))} ${x.hit ? '✓' : '✗'}` : ' · open'}</span>`).join(' · ');
      return `<div style="font-size:10px;margin:5px 0;line-height:1.55"><strong>${esc(n)}</strong> · ${esc(s.made)} made · ${esc(s.resolved)} resolved · ${esc(s.open)} open${s.void ? ` · ${esc(s.void)} void (a gap)` : ''}
        ${s.resolved ? ` · hit ${pct(s.hitRate)} ("it stays" ${pct(s.persistenceHitRate)}) · Brier ${num(s.brier)} vs ${num(s.brierPersistence)} / ${num(s.brierBaseRates)} · skill vs "it stays" ${skill(s.skillVsPersistence)}, vs base rates ${skill(s.skillVsBaseRates)}` : ''}
        ${byHorizon(s)}<div style="color:var(--ink-faint);font-size:9.5px">${latest}</div></div>`;
    }).join('');
  }

  // z306: the sectors against the S&P 500, one row each, best relative month first
  function sectorTable(fams) {
    const keys = Object.keys(fams).filter(n => /^sector\./.test(n));
    if (!keys.length) return '';
    const rows = keys.map(n => fams[n]).sort((a, b) => (+b.relative21 || 0) - (+a.relative21 || 0));
    const col = st => (st === 'leading' ? 'var(--pos)' : st === 'lagging' ? 'var(--neg)' : 'var(--ink-dim)');
    const sgn = v => (v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
    const body = rows.map(f => {
      const cur = f.current || {}, h = (f.horizons || {})['21'] || {}, fh = h.fromHere || {}, d = fh.dist || {}, wf = h.walkForward || {};
      const test = wf.beatsBaseRates == null ? '—'
        : (wf.beatsBaseRates ? '<span style="color:var(--pos)">beats</span>' : 'no better than') + ` the base rates · ${esc(wf.independent)} independent`
          + (wf.thin ? ' <span style="color:var(--amber)">(thin)</span>' : '');
      return `<tr>
          <td style="padding:3px 6px">${esc(f.sector || f.ticker || '')} <span style="color:var(--ink-faint)">${esc(f.ticker || '')}</span></td>
          <td style="padding:3px 6px;font-variant-numeric:tabular-nums"><b style="color:${col(cur.state)}">${esc(nm(cur.state))}</b> ${esc(sgn(f.relative21))}</td>
          <td style="padding:3px 6px;font-variant-numeric:tabular-nums">${pct(d.leading)} · ${pct(d.lagging)}</td>
          <td style="padding:3px 6px;color:var(--ink-faint)">${test}</td></tr>`;
    }).join('');
    const asOf = rows[0] && rows[0].relativeAsOf;
    return `<div style="padding:10px 0;border-top:1px solid var(--rule)">
        <strong style="font-size:12px">Sectors against the S&amp;P 500</strong>
        <div style="font-size:9.5px;color:var(--ink-dim);line-height:1.5;margin:3px 0 6px">Each sector ETF's last 21 sessions against SPY${asOf ? ` (to ${esc(asOf)})` : ''}: leading at +2 % or more, lagging at -2 % or less. The odds are for 21 sessions on - the next month's own move, no overlap with today's - from how often each state was followed by each other one. A week on mostly repeats today's window, so it is in the matrices, not here.</div>
        <div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:10.5px;width:100%">
          <thead><tr style="color:var(--ink-faint);font-size:9px;text-transform:uppercase;letter-spacing:.06em;text-align:left">
            <th style="padding:3px 6px">Sector</th><th style="padding:3px 6px">Last 21 sessions vs SPY</th><th style="padding:3px 6px">A month on: leading · lagging</th><th style="padding:3px 6px">Tested</th></tr></thead>
          <tbody>${body}</tbody></table></div>
      </div>`;
  }

  // The whole card from the two documents (pure - tests call it directly).
  function html(tr, sc) {
    if (!tr || !tr.families) {
      return `<div class="home-section-title">What comes next</div><div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Waiting for TRAPP2-ANALYTICS → Today's Trends (pipeline/transitions.py, z245) to write data/derived/transitions.json.</div>`;
    }
    const fams = tr.families || {};
    const order = ['regime', 'quad.official'].filter(n => fams[n]).concat(Object.keys(fams).filter(n => n !== 'regime' && n !== 'quad.official' && !/^sector\./.test(n)));
    return `<div class="home-section-title">What comes next · transition matrices + the prediction table</div>
      <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-dim);line-height:1.5;margin-bottom:4px">How often each state was followed by each other one, from the history so far, and what that says from today's state. A read, not a signal - it is scored against "it stays" before anything uses it.${(tr.missing || []).length ? ` <span style="color:var(--amber)">No history this run: ${esc(tr.missing.join(', '))}.</span>` : ''}</div>
      <div style="font-family:var(--mono)">${order.map(n => family(n, fams[n])).join('')}${sectorTable(fams)}</div>
      <div style="padding-top:10px;border-top:1px solid var(--rule);font-family:var(--mono)">
        <div style="font-size:10px;color:var(--ink-faint);letter-spacing:.08em;text-transform:uppercase;margin-bottom:3px">The prediction table · every prediction kept (append-only), scored when its outcome is known</div>
        ${scoreBlock(sc)}
        <div style="font-size:9px;color:var(--ink-faint);margin-top:4px">TRAPP2-ANALYTICS data/predictions/log.jsonl + outcomes.jsonl · matrices ${esc(tr.generatedAt || '')} · ${esc(tr.build || '')}</div>
      </div>`;
  }

  let busy = false, last = 0;
  async function getJSON(url) {
    try { const r = await fetch(url, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }
  async function render(force) {
    const host = document.getElementById('macro-content');
    if (!host || busy) return;
    let card = document.getElementById('whatnext-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'whatnext-card';
      card.className = 'company-card';
      card.style.margin = '18px 0';
      host.appendChild(card);
      force = true;
    }
    if (!force && Date.now() - last < 10 * 60 * 1000) return;
    busy = true;
    try {
      const b = Math.floor(Date.now() / 600000);
      const [tr, sc] = await Promise.all([
        getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/derived/transitions.json?_=${b}`),
        getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/predictions/scorecard.json?_=${b}`),
      ]);
      card.innerHTML = html(tr, sc);
      last = Date.now();
    } finally { busy = false; }
  }

  window.WhatNext = { version: VER, html, render, sectorTable };

  // The Macro tab fills #macro-content when it loads; the card follows whenever the tab is shown.
  function watch() {
    const host = document.getElementById('macro-content');
    if (!host || typeof MutationObserver === 'undefined') return false;
    const kick = () => { if (host.style.display !== 'none' && !document.getElementById('whatnext-card')) render(true); };
    new MutationObserver(kick).observe(host, { attributes: true, attributeFilter: ['style'], childList: true });
    kick();
    return true;
  }
  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  }
})();
