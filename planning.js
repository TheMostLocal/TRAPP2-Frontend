/* ==========================================================================
   planning.js — THE YEAR AHEAD (z315, z324). Loaded after app.js and fedmon.js.

   Off-day inspection 12-26 (STATUS §1r entry 110): nothing on the site said what the Fed plans for 2027 or when
   anything happens. On the Fed tab, above the odds table:
     • THE FED'S OWN FORECAST - the officials' projections (medians, the previous ones, and next year's dots). It is what
       the officials expect, never market odds. z324 (Collin 12-26, "Use the Fed's forecast"): while no odds are
       entered, forecastPath() gives app.js' fedRateExpectation() its middle, and Probability reads that.
     • MARKET HOLIDAYS - the NYSE's closed days and early closes of the year.
   Data: TRAPP2-ANALYTICS/data/macro/calendar.json (pipeline/macro_calendar.py: federalreserve.gov, BLS, BEA, NYSE - each
   source with the date it was published and read). Without the file: the holidays still show (app.js computes the
   exchange's calendar) and the forecast says it couldn't be read.
   Every block carries its country tag (§1r entry 14; US today).
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { doc: null, at: 0, err: '', loading: null };
  const today = () => (typeof etTradingDate === 'function' ? etTradingDate() : new Date().toISOString().slice(0, 10));
  const fmt = (iso, o) => { const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z'); return isFinite(d) ? d.toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o)) : String(iso || ''); };
  const day = iso => fmt(iso, { month: 'short', day: 'numeric', year: 'numeric' });
  const wday = iso => fmt(iso, { weekday: 'short', month: 'short', day: 'numeric' });
  const tag = c => `<span class="cty-tag" title="Country this reading is for" style="display:inline-block;border:1px solid var(--rule);border-radius:3px;padding:0 5px;font-family:var(--mono);font-size:9px;letter-spacing:.06em;color:var(--ink-dim)">${esc(c || 'US')}</span>`;
  const small = 'font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);line-height:1.55';

  async function load(force) {
    if (S.doc && !force && Date.now() - S.at < 30 * 60000) return S.doc;
    if (S.loading) return S.loading;
    S.loading = (async () => {
      try {
        const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/macro/calendar.json?_=${Math.floor(Date.now() / 1800000)}`, { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        if (!j || !/^valuatio-macro-calendar\/v1$/.test(j.schema || '')) throw new Error('not the calendar file');
        S.doc = j; S.at = Date.now(); S.err = '';
      } catch (e) { S.err = String((e && e.message) || e); }      // a failed read keeps the last good copy
      S.loading = null;
      return S.doc;
    })();
    return S.loading;
  }

  // "source, published <date>, read <date>" - and, when the last reading failed, since when these numbers stand
  function sourceLine(doc, key, extra) {
    const s = ((doc || {}).sources || {})[key];
    if (!s) return '';
    const bits = [];
    if (s.published) bits.push('published ' + day(s.published));
    if (s.updated) bits.push('page updated ' + day(s.updated));
    if (s.readAt) bits.push('read ' + day(s.readAt));
    return `<a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:var(--ink-faint)">${esc(s.name)} ↗</a> · ${esc(bits.join(' · '))}`
      + (s.ok === false ? ` · <span style="color:var(--amber)">couldn't be read again${s.checkedAt ? ' on ' + day(s.checkedAt) : ''}: these are the last good numbers</span>` : '') + (extra ? ' · ' + extra : '');
  }

  // ---- the Fed's own forecast ---------------------------------------------------------------------------------
  const median = dots => {
    const v = [];
    (dots || []).forEach(([l, n]) => { for (let i = 0; i < n; i++) v.push(l); });
    if (!v.length) return null;
    v.sort((a, b) => a - b);
    return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
  };
  // What the officials' dots say about `year` against the end of the year before - counted, not interpreted. From the
  // March meeting on the year before is no longer in the table: then against today's target (app.js: middle of the range).
  function dotsRead(p, year) {
    const prior = median((p.dots || {})[String(+year - 1)]);
    let now = null;
    if (prior == null) try { now = typeof fedRateExpectation === 'function' ? fedRateExpectation().currentMid : null; } catch (e) { }
    const a = prior != null ? prior : now, b = median((p.dots || {})[String(year)]), d = (p.dots || {})[String(year)] || [];
    if (a == null || b == null) return null;
    const n = f => d.filter(([l]) => f(l)).reduce((s, x) => s + x[1], 0);
    const total = n(() => true), moves = Math.round(Math.abs(b - a) / 0.25);
    return { from: a, to: b, now: prior == null, bp: Math.round((b - a) * 100), moves, total, higher: n(l => l > a + 1e-9), same: n(l => Math.abs(l - a) <= 1e-9), lower: n(l => l < a - 1e-9) };
  }
  // z324: the forecast as the engine's path to the end of `year`: { year, from, to, bp, meeting }, or { why } in words
  // when it can't be used. `range` = the target range app.js holds, with the decision it was read after (asOf).
  // It must not call fedRateExpectation(): that function calls this one.
  function forecastPath(year, range) {
    const p = ((S.doc || {}).fed || {}).projections, t = today();
    const to = p && median((p.dots || {})[String(year)]);
    if (to == null) return { why: S.doc ? `the projections have no rate for ${year}` : S.err ? `it couldn't be read (${S.err})` : 'it is still loading' };
    const sch = (typeof FOMC_SCHEDULE !== 'undefined' ? FOMC_SCHEDULE : []).filter(m => m.date < t);
    const ago = d => Math.round((Date.parse(t) - Date.parse(d)) / 864e5);
    const sep = sch.filter(m => m.sep).pop();
    if (sep && p.meeting < sep.date && ago(sep.date) > 7) return { why: `newer projections came out on ${day(sep.date)} and haven't been read` };
    // today's rate: the held range if it was read after the last decision (FRED needs a few days). A device that never
    // opened the Fed page may hold an old one; December's table ends with the rate just set, good until the next decision.
    const dec = sch.filter(m => m.decision !== false).map(m => m.date), last = dec[dec.length - 1] || '';
    const need = last && ago(last) <= 4 ? dec[dec.length - 2] || '' : last;
    const held = range && range.asOf >= need && isFinite(range.low) && isFinite(range.high) ? (range.low + range.high) / 2 : null;
    const set = p.meeting >= last ? median((p.dots || {})[String(+year - 1)]) : null;
    const from = set != null ? set : held;
    if (from == null) return { why: `today's rate hasn't been read since the decision of ${day(last)}` };
    const bp = Math.round((to - from) * 100);
    return { year: String(year), from, to, bp, meeting: day(p.meeting) };
  }
  // Both inputs in memory before a number is computed. A slow or failed read never holds the page: 4 seconds at most.
  let _ready = null, _readyAt = 0;
  function ready() {
    if (_ready && Date.now() - _readyAt < 60000) return _ready;
    _readyAt = Date.now();
    const both = Promise.all([load(), typeof syncFedDecisionsFromFred === 'function' ? syncFedDecisionsFromFred() : null].map(x => Promise.resolve(x).catch(() => null)));
    let timer = null;
    const limit = new Promise(r => { timer = setTimeout(r, 4000); });
    return (_ready = Promise.race([both, limit]).then(() => { clearTimeout(timer); return !!S.doc; }));
  }
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  function dotsSentence(p, year) {
    const r = dotsRead(p, year);
    if (!r) return '';
    const mv = r.moves === 0 ? 'no change' : `${WORDS[r.moves] || r.moves} quarter-point ${r.bp > 0 ? 'hike' : 'cut'}${r.moves === 1 ? '' : 's'}`;
    const parts = [];
    if (r.higher) parts.push(`${r.higher} of ${r.total} officials expect a higher rate at the end of ${year} than ${r.now ? 'today' : `at the end of ${year - 1}`}`);
    if (r.same) parts.push(parts.length ? `${r.same} the same` : `${r.same} of ${r.total} officials expect the same rate at the end of ${year}`);
    if (r.lower) parts.push(parts.length ? `${r.lower} a lower one` : `${r.lower} of ${r.total} officials expect a lower rate at the end of ${year}`);
    return `The middle official puts the rate at ${r.to.toFixed(3)}% at the end of ${year}, against ${r.from.toFixed(3)}% ${r.now ? 'today' : `at the end of ${year - 1}`}: ${mv}. ${parts.join(', ')}.`;
  }

  const ROWS = [['fedFunds', 'Fed funds rate, end of year'], ['gdp', 'Real GDP growth'], ['unemployment', 'Unemployment rate'], ['pce', 'PCE inflation'], ['corePce', 'Core PCE inflation']];
  function forecastCard(doc) {
    const p = ((doc || {}).fed || {}).projections;
    const head = `<h4>The Fed's own forecast ${tag((doc || {}).country)} <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· the officials' projections, not market odds</span></h4>`;
    if (!p || !p.rows || !p.rows.fedFunds) {
      return `<div class="company-card">${head}<div style="${small}">The Fed's projections couldn't be read${S.err ? ` (${esc(S.err)})` : ''}. They are on the Fed's own page: <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noopener" style="color:var(--ink-faint)">federalreserve.gov ↗</a></div></div>`;
    }
    const cur = +today().slice(0, 4), yrs = p.years.map(y => (y === 'longer' ? 'Longer run' : y));
    // the year that matters: the next one from the December meeting on, else this one
    const focus = p.years.includes(String(cur + 1)) && today() > p.meeting && today().slice(5) >= '12-01' ? cur + 1 : p.years.includes(String(cur)) ? cur : +p.years[0];
    const num = v => (v == null ? '—' : (+v).toFixed(1) + '%');
    const cell = (r, i) => {
      const f = r.median[i], was = (r.prevMedian || [])[i], rng = r.low && r.low[i] != null ? `range ${r.low[i].toFixed(1)}–${r.high[i].toFixed(1)}%` : '';
      const ch = f != null && was != null && Math.abs(f - was) > 0.049 ? `<div style="font-size:9px;color:var(--ink-faint)">was ${num(was)}</div>` : '';
      const hot = p.years[i] === String(focus);
      return `<td title="${esc(rng)}" style="text-align:right;vertical-align:top;font-family:var(--mono);font-size:12px;${hot ? 'background:rgba(74,144,226,0.10);font-weight:700' : ''}">${num(f)}${ch}</td>`;
    };
    const table = `<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="sb-table" style="width:100%;min-width:520px">
        <thead><tr><th style="text-align:left">Median of the officials</th>${yrs.map(y => `<th style="text-align:right">${esc(y)}</th>`).join('')}</tr></thead>
        <tbody>${ROWS.filter(([k]) => p.rows[k]).map(([k, l]) => `<tr><td style="font-size:12px;white-space:nowrap">${l}</td>${p.years.map((_, i) => cell(p.rows[k], i)).join('')}</tr>`).join('')}</tbody></table></div>`;
    const dots = (p.dots || {})[String(focus)] || [], max = Math.max(1, ...dots.map(x => x[1]));
    const bars = dots.length ? `<div style="margin-top:12px"><div style="font-family:var(--mono);font-size:9px;letter-spacing:.1em;color:var(--ink-dim)">WHERE EACH OFFICIAL PUTS THE RATE AT THE END OF ${focus}</div>
        <div style="display:grid;grid-template-columns:auto 1fr auto;gap:4px 10px;align-items:center;max-width:420px;margin-top:6px;font-family:var(--mono);font-size:11px">
        ${dots.slice().sort((a, b) => b[0] - a[0]).map(([l, n]) => `<span>${l.toFixed(3)}%</span><span style="display:block"><span style="display:block;height:10px;border-radius:2px;background:var(--amber);opacity:.75;width:${Math.round(n / max * 100)}%"></span></span><span style="color:var(--ink-dim)">${n}</span>`).join('')}</div></div>` : '';
    const prev = p.prevMeeting ? `"was" = the ${day(p.prevMeeting)} projections` : '';
    return `<div class="company-card">${head}
      <div style="font-size:13px;color:var(--ink);line-height:1.6;margin-bottom:10px">${esc(dotsSentence(p, focus))}</div>
      ${table}${bars}
      <div style="${small};margin-top:10px">Meeting of ${esc(day(p.meeting))}, ${p.participants || ''} officials. Each gives the rate they think right for the economy they expect, so this is a view that changes every quarter, not a promise. ${esc(prev)}. Growth and inflation are the fourth quarter against a year earlier.<br>${sourceLine(doc, 'sep')}</div>
    </div>`;
  }

  // ---- the market holidays ------------------------------------------------------------------------------------
  // The published list when we have it for that year; else the calendar app.js computes (the rules the site already runs on).
  function holidays(doc, year) {
    const y = String(year), pub = ((doc || {}).holidays || []).filter(h => h.date.slice(0, 4) === y);
    if (pub.length) return { days: pub, early: ((doc || {}).earlyCloses || []).filter(h => h.date.slice(0, 4) === y), published: true };
    const set = f => { try { return typeof f === 'function' ? [...f(+year)].sort() : []; } catch (e) { return []; } };
    return { days: set(typeof marketHolidays === 'function' ? marketHolidays : null).map(d => ({ date: d, name: '' })),
             early: set(typeof marketEarlyCloses === 'function' ? marketEarlyCloses : null).map(d => ({ date: d, time: '13:00', name: '' })), published: false };
  }
  function holidayYear(doc) {                    // December looks at the year ahead
    const t = today(), y = +t.slice(0, 4);
    return t.slice(5) >= '12-26' ? y + 1 : y;
  }
  function holidayCard(doc) {
    const y = holidayYear(doc), h = holidays(doc, y), t = today();
    if (!h.days.length) return '';
    const next = h.days.find(x => x.date >= t);
    const item = (x, sub) => `<div style="${x.date < t ? 'opacity:.45;' : ''}min-width:0"><div style="font-family:var(--mono);font-size:12px;font-weight:700;color:${x === next ? 'var(--amber)' : 'var(--ink)'}">${esc(wday(x.date))}</div><div style="font-size:11px;color:var(--ink-dim)">${esc(sub)}</div></div>`;
    return `<div class="company-card"><h4>${y} market holidays ${tag((doc || {}).country)} <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· NYSE closed all day</span></h4>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px 14px">
        ${h.days.map(x => [x, x.name || 'closed']).concat(h.early.map(x => [x, `${x.name ? x.name + ': ' : ''}closes 1 PM ET`])).sort((a, b) => (a[0].date < b[0].date ? -1 : 1)).map(x => item(...x)).join('')}</div>
      <div style="${small};margin-top:10px">${h.published ? sourceLine(doc, 'nyse') : `Computed from the exchange's holiday rules${S.err ? `: the published list couldn't be read (${esc(S.err)})` : ''}.`}</div></div>`;
  }

  async function renderFed(host) {
    if (!host) return;
    const paint = () => { host.innerHTML = forecastCard(S.doc) + holidayCard(S.doc); };
    if (S.doc) paint(); else host.innerHTML = `<div class="company-card"><div style="${small}">Loading the Fed's own forecast and the ${holidayYear()} market holidays…</div></div>`;
    await load();
    if (host.isConnected !== false) paint();
  }

  window.Planning = { load, renderFed, forecastCard, holidayCard, holidays, holidayYear, dotsRead, dotsSentence, forecastPath, ready, sourceLine, tag, _S: S };
})();
