// =====================================================================================================================
//  trendsask.js - z357 (Claude Duet, 12-30): COUNTING ON TODAY'S TRENDS - STATUS §1r entry 103, stage 1 (build item 26).
//  Owner (12-26 1138 ET): "being able to message that ... and ask how many since 1920?"; 12-26 1442 ET "Move it up".
//  Collin picked it 12-30 0729 ET ("Counting on Trends").
//
//  Tap Ask on a run (the headline or a Notable run), then a ready question or a typed one that simple rules can read
//  (a year, a number of days, up or down, a % move, "longest", "what next"). It counts in the browser from the saved
//  daily closes - no AI model, no key, nothing sent anywhere, no cost. The model never counts: there is no model.
//
//  The count follows the page (TRAPP2-ANALYTICS pipeline/trends.py runs / run_context / forward_stats): close to close,
//  a flat close ends a run and starts none, a run counts once however long it got, the run in progress is left out.
//  Records: every market counts from the page's own first day (its `since`), so "since the record starts" gives the
//  page's number. The S&P 500 alone has a longer file: ANALYTICS data/history_long/GSPC.json (z235, daily from Jan 1928,
//  the S&P 90 until Mar 1, 1957), joined to TRAPP2-1's newer closes so an old file can't drop recent runs.
//  An answer always says the first day it really counted from; asked further back, that comes first.
//  Not in this step (STATUS 1r-103): the Dow's older closes (Collin's pick (a) is open, so the S&P says "since 1928"),
//  stage 2's model and key, breadth or positioning counts (their records start Nov 5, 2026).
// =====================================================================================================================
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' && GH_RAW ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mono = 'font-family:var(--mono)';
  const small = `${mono};font-size:9px;color:var(--ink-faint);line-height:1.5`;
  const LONG = { '^GSPC': 'TRAPP2-ANALYTICS/main/data/history_long/GSPC.json' };
  const S90_END = '1957-03-01';
  const A = { open: null, q: '', out: '', busy: false, cache: {} };

  const when = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); } catch (e) { return d; } };
  const span = (a, b) => {                     // the same short ranges as trends.js
    if (a === b) return when(a);
    const x = new Date(a + 'T12:00:00Z'), y = new Date(b + 'T12:00:00Z'), m = z => z.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    if (x.getUTCFullYear() !== y.getUTCFullYear()) return `${when(a)} – ${when(b)}`;
    if (x.getUTCMonth() !== y.getUTCMonth()) return `${m(x)} ${x.getUTCDate()} – ${m(y)} ${y.getUTCDate()}, ${y.getUTCFullYear()}`;
    return `${m(x)} ${x.getUTCDate()}–${y.getUTCDate()}, ${y.getUTCFullYear()}`;
  };
  const n0 = v => Number(v).toLocaleString('en-US');
  const pct = v => `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%`;
  const share = v => `${Math.round(v * 100)}%`;
  const word = d => (d === 'down' ? 'lower' : 'higher');

  // ---- the counting (the same rules as pipeline/trends.py) -------------------------------------------------------
  function runs(closes) {                       // -> [[dir, first index, last index]]; dir +1 up / -1 down
    const out = [];
    let cur = null;
    for (let i = 1; i < closes.length; i++) {
      const d = closes[i] > closes[i - 1] ? 1 : closes[i] < closes[i - 1] ? -1 : 0;
      if (cur && d === cur[0]) cur[2] = i;
      else { if (cur) out.push(cur); cur = d ? [d, i, i] : null; }
    }
    if (cur) out.push(cur);
    return out;
  }
  function runContext(s, dir, n) {             // runs of n+ in dir; the run in progress (ending on the last close) left out
    const want = dir === 'down' ? -1 : 1, L = s.closes.length;
    let rs = runs(s.closes).filter(r => r[0] === want);
    if (rs.length && rs[rs.length - 1][2] === L - 1) rs = rs.slice(0, -1);
    const ge = rs.filter(r => r[2] - r[1] + 1 >= n);
    let rec = null;
    for (const r of rs) if (!rec || r[2] - r[1] > rec[2] - rec[1] || (r[2] - r[1] === rec[2] - rec[1] && r[2] > rec[2])) rec = r;
    const f = r => (r ? { from: s.dates[r[1]], to: s.dates[r[2]], n: r[2] - r[1] + 1 } : null);
    return { n, atLeast: ge.length, last: f(ge[ge.length - 1]), record: f(rec), since: s.dates[0] };
  }
  function forward(s, dir, n, horizons = [1, 5, 20]) {   // after each earlier run that reached n, h sessions on
    const want = dir === 'down' ? -1 : 1, c = s.closes;
    let ev = runs(c).filter(r => r[0] === want && r[2] - r[1] + 1 >= n).map(r => r[1] + n - 1);
    if (ev.length && ev[ev.length - 1] >= c.length - 1) ev = ev.slice(0, -1);
    const out = { n, events: ev.length, h: {} };
    for (const h of horizons) {
      const f = ev.filter(e => e + h < c.length).map(e => c[e + h] / c[e] - 1);
      let bu = 0, bn = 0;
      for (let i = 0; i + h < c.length; i++) { bn++; if (c[i + h] > c[i]) bu++; }
      if (!bn) continue;
      out.h[h] = { count: f.length, up: f.length ? f.filter(x => x > 0).length / f.length : null, baseUp: bu / bn };
    }
    return out;
  }
  function moves(s, p, dir) {                  // sessions that moved p % or more (dir 'down', 'up' or 'either')
    const hits = [];
    for (let i = 1; i < s.closes.length; i++) {
      const r = s.closes[i] / s.closes[i - 1] - 1;
      if ((dir !== 'up' && r <= -p / 100) || (dir !== 'down' && r >= p / 100)) hits.push({ d: s.dates[i], r });
    }
    let worst = null;
    for (const h of hits) if (!worst || Math.abs(h.r) > Math.abs(worst.r)) worst = h;
    return { count: hits.length, last: hits[hits.length - 1] || null, worst, since: s.dates[0] };
  }

  function extremes(s, dir, k = 3) {          // z358: the biggest one-day moves, close to close
    const all = [];
    for (let i = 1; i < s.closes.length; i++) { const r = s.closes[i] / s.closes[i - 1] - 1; if (dir === 'up' ? r > 0 : dir === 'down' ? r < 0 : r) all.push({ d: s.dates[i], r }); }
    return all.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, k);
  }

  // ---- the closes -------------------------------------------------------------------------------------------------
  function series(rows) {                      // TRAPP2-1 rows [{date, close}] or the long file's [date, o, h, l, close, ...]
    const by = {};
    for (const r of rows || []) {
      const d = String(Array.isArray(r) ? r[0] : (r || {}).date || '').slice(0, 10), c = +(Array.isArray(r) ? r[4] : (r || {}).close);
      if (d.length === 10 && isFinite(c) && c > 0) by[d] = c;
    }
    const dates = Object.keys(by).sort();
    return { dates, closes: dates.map(d => by[d]) };
  }
  function join(long, recent) {                // the long file, then every newer close from TRAPP2-1 (the long file is refreshed on Saturdays only)
    if (!long || !long.dates.length) return recent;
    const last = long.dates[long.dates.length - 1], i = recent ? recent.dates.findIndex(d => d > last) : -1;
    if (i < 0) return long;
    return { dates: long.dates.concat(recent.dates.slice(i)), closes: long.closes.concat(recent.closes.slice(i)) };
  }
  function from(s, d) {                        // keep closes on or after d
    const i = s.dates.findIndex(x => x >= d);
    return i < 0 ? { dates: [], closes: [] } : i === 0 ? s : { dates: s.dates.slice(i), closes: s.closes.slice(i) };
  }

  // ---- the question -----------------------------------------------------------------------------------------------
  // z358 (Opus, the look-over of z357): "7 lower days in a row" - the box's own example - was read without its 7 and counted
  // the fact's own run instead; "3 down days", "fallen", "ten days", "the 1980s", "the last 20 years", "the biggest drop"
  // likewise. In "will Monday be green?" green is the question, not the run. Weeks, months and years are not counted: said.
  const NUMBER = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
  const UP = 'up|higher|green|positive|gain|gains|gained|rise|rises|risen|rose|rising|climb|climbs|climbed|rally|rallies|winning|win|advance|advances|advanced';
  const DOWN = 'down|lower|red|negative|drop|drops|dropped|fall|falls|fell|fallen|falling|loss|losses|losing|lose|lost|decline|declines|declined|sell-?off';
  const dirOf = s => { const u = new RegExp(`\\b(${UP})\\b`).test(s), d = new RegExp(`\\b(${DOWN})\\b`).test(s); return u !== d ? (u ? 'up' : 'down') : null; };
  const runOf = s => {                         // the length of a run: "7 lower days", "9-day", "a run of 10", "9+"
    const m = new RegExp(`\\b(\\d{1,2})\\s*(?:\\+|or more|or longer)?[\\s-]*(?:(?:${UP}|${DOWN}|straight|consecutive|trading)\\s+){0,3}(?:straight|consecutive|days?|sessions?|closes?|in a row)\\b`).exec(s)
           || /\b(?:runs?|streaks?) of (\d{1,2})\b/.exec(s) || /\b(\d{1,2})\s*(?:\+|or more\b|or longer\b)/.exec(s);
    return m && +m[1] >= 1 && +m[1] <= 40 ? +m[1] : null;
  };
  function parse(text, now) {
    let t = ' ' + String(text || '').toLowerCase().replace(/[,?!]/g, ' ') + ' ';
    t = t.replace(new RegExp(`\\b(${Object.keys(NUMBER).join('|')})\\b`, 'g'), w => NUMBER[w]);
    const q = { kind: 'count', year: null, all: false, n: null, dir: null, pct: null, read: false };
    const cut = m => { t = t.replace(m, ' '); };
    const back = /\b(?:last|past)\s+(\d{1,3})\s+years?\b/.exec(t), decade = /\b(1[89]\d0|20\d0)s\b/.exec(t), yr = /\b(1[89]\d\d|20\d\d)\b/.exec(t);
    if (back) { q.year = (now ? +String(now).slice(0, 4) : new Date().getUTCFullYear()) - +back[1]; q.read = true; cut(back[0]); }
    else if (decade || yr) { q.year = +(decade || yr)[1]; q.read = true; cut((decade || yr)[0]); }
    if (/\b(ever|all of history|all history|all time|all-time|record start|record starts|whole record|beginning)\b/.test(t)) { q.all = true; q.read = true; }
    const p = /(\d+(?:\.\d+)?)\s*(%|percent|per cent)/.exec(t);
    if (p) { q.pct = +p[1]; q.kind = 'moves'; q.read = true; cut(p[0]); }
    q.dir = dirOf(t);
    if (q.dir) q.read = true;
    if (q.kind !== 'moves') { q.n = runOf(t); if (q.n) q.read = true; }
    const most = /\b(biggest|largest|worst|best|steepest)\b/.test(t), aRun = /\b(runs?|streaks?|in a row)\b/.test(t);
    if (q.kind !== 'moves' && most && !aRun) {
      q.kind = 'biggest'; q.read = true; q.dir = q.dir || (/\bworst\b/.test(t) ? 'down' : /\bbest\b/.test(t) ? 'up' : null);
    } else if (q.kind !== 'moves' && (most || /\b(longest|record|most in a row)\b/.test(t))) { q.kind = 'longest'; q.read = true; }
    else if (q.kind !== 'moves' && /\b(next|after|then|follow|followed|tomorrow|monday|tuesday|wednesday|thursday|friday|will)\b/.test(t)) {
      q.kind = 'next'; q.read = true;
      const run = (/\bafter\b(.*)$/.exec(t) || [])[1];      // "after 9 green days" names the run; "will it be green" does not
      q.dir = run ? dirOf(run) : null; q.n = run ? runOf(run) : null;
    }
    if (/\blast time\b/.test(t)) q.read = true;             // a count's answer names the last one
    if (/\b(weeks?|months?|years?|weekly|monthly|yearly|quarters?)\b/.test(t)) q.other = true;
    return q;
  }

  // ---- the answer: words built only from the counted numbers ---------------------------------------------------
  function answer(fact, q, full) {
    const nm = fact.name || fact.sym, long = !!LONG[fact.sym];
    const page = from(full, fact.since || full.dates[0]);             // the page's own record
    const rec = long ? full : page;                                   // the longest saved record for this market
    const first = rec.dates[0];
    let start = q.all ? first : q.year ? `${q.year}-01-01` : (fact.since || first);   // no year named: the page's own record
    const pre = [];
    if (start < first) {
      pre.push(long ? `Daily S&amp;P closes start ${when(first)}, so this counts from there.`
                    : `The saved daily record for ${esc(nm)} starts ${when(first)}, so this counts from there.`);
      start = first;
    }
    const s = from(rec, start), real = s.dates[0];
    if (s.dates.length < 2) return { text: `No saved closes since ${when(start)} to count from yet.`, nums: [], from: null, q };
    const dir = q.dir || fact.dir, n = q.n || fact.n || 1;
    const out = [], nums = [];
    if (q.kind === 'moves') {
      const dw = q.dir === 'up' ? 'rose' : q.dir === 'down' ? 'fell' : 'moved';
      const m = moves(s, q.pct, q.dir || 'either');
      nums.push(m.count);
      out.push(`${esc(nm)}: <strong>${n0(m.count)}</strong> session${m.count === 1 ? '' : 's'} that ${dw} ${q.pct}% or more, close to close, since ${when(real)}.`);
      if (m.last) out.push(`The last: ${when(m.last.d)} (${pct(m.last.r)}). The biggest: ${when(m.worst.d)} (${pct(m.worst.r)}).`);
    } else if (q.kind === 'biggest') {
      const x = extremes(s, q.dir), what = q.dir === 'up' ? 'rise' : q.dir === 'down' ? 'fall' : 'move';
      if (!x.length) out.push(`No one-day ${what} since ${when(real)}.`);
      else out.push(`${esc(nm)}: the biggest one-day ${what} since ${when(real)}, close to close, is <strong>${pct(x[0].r)}</strong> (${when(x[0].d)})${x.length > 1 ? `; then ${x.slice(1).map(y => `${pct(y.r)} (${when(y.d)})`).join(' and ')}` : ''}.`);
    } else if (q.kind === 'longest') {
      const c = runContext(s, dir, 1);
      if (c.record) out.push(`${esc(nm)}: the longest run of ${word(dir)} closes since ${when(real)} is <strong>${c.record.n}</strong> (${span(c.record.from, c.record.to)}).`);
      else out.push(`No ${word(dir)} close since ${when(real)}.`);
    } else if (q.kind === 'next') {
      const f = forward(s, dir, n);
      const h = k => f.h[k] && f.h[k].count ? f.h[k] : null;
      nums.push(f.events);
      if (!f.events) out.push(`No earlier run reached ${n} ${word(dir)} closes since ${when(real)}, so there is nothing to look at.`);
      else {
        out.push(`No forecast - this is what followed before. After the <strong>${n0(f.events)}</strong> earlier ${esc(nm)} runs that reached ${n} ${word(dir)} close${n === 1 ? '' : 's'} (since ${when(real)}):`);
        const parts = [];
        if (h(1)) parts.push(`the next session was higher ${share(h(1).up)} of the time, against ${share(h(1).baseUp)} for any day`);
        if (h(5)) parts.push(`5 sessions on ${share(h(5).up)} (any day ${share(h(5).baseUp)})`);
        if (h(20)) parts.push(`20 sessions on ${share(h(20).up)} (any day ${share(h(20).baseUp)})`);
        if (parts.length) out.push(parts.join('; ') + '.');
      }
    } else {
      const c = runContext(s, dir, n);
      nums.push(c.atLeast);
      out.push(`${esc(nm)}: <strong>${n0(c.atLeast)}</strong> run${c.atLeast === 1 ? '' : 's'} of ${n} or more ${word(dir)} closes since ${when(real)}.`);
      const bits = [];
      if (c.last) bits.push(`the last: ${c.last.n}, ${span(c.last.from, c.last.to)}`);
      if (c.record) bits.push(`the longest: ${c.record.n}, ${span(c.record.from, c.record.to)}`);
      if (bits.length) out.push(bits.join(' · ').replace(/^t/, 'T') + '.');
      if (real < page.dates[0]) {                                      // the page's own number, so the two can be held together
        const pc = runContext(page, dir, n);
        nums.push(pc.atLeast);
        out.push(`The page counts from ${when(page.dates[0])}: ${n0(pc.atLeast)} since then.`);
      }
    }
    if (long && real <= S90_END) out.push(`Before Mar 4, 1957 the index is the S&amp;P 90.`);
    if (!long && pre.length) out.push(`The S&amp;P 500's daily closes go back to 1928 - ask on an S&amp;P 500 run for those.`);
    return { text: pre.concat(out).join(' '), nums, from: real, q: { kind: q.kind, dir, n } };
  }

  // ---- the facts you can ask about -------------------------------------------------------------------------------
  function market(doc, sym) {
    for (const g of ['indices', 'sectors', 'cross', 'vol']) if (((doc || {})[g] || {})[sym]) return doc[g][sym];
    return null;
  }
  function fact(doc, id) {                     // 'XLE:streak' (a Notable run) or '^GSPC:headline' (the headline line)
    const [sym, kind] = String(id || '').split(':');
    const m = market(doc, sym);
    const s = m && m.streak;
    if (!s || !(kind === 'streak' || kind === 'headline')) return null;
    let n = (s.context || {}).n || s.n;
    if (kind === 'headline') {                 // the headline's "a green close makes it N": ask about N
      const nx = m.provisional || m.next || {}, sc = nx[s.dir === 'down' ? 'red' : 'green'];
      if (sc && sc.n && sc.dir === s.dir && (!nx.after || nx.after === s.through)) n = sc.n;
    }
    return { id, sym, name: m.name || sym, dir: s.dir, n, since: (s.context || {}).since || null };
  }
  const askable = n => !!(n && n.kind === 'streak' && n.sym);

  async function getJson(url) {
    try { const r = await fetch(url, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }
  async function closes(sym) {
    if (A.cache[sym]) return A.cache[sym];
    const [recent, long] = await Promise.all([getJson(`${RAW()}/TRAPP2-1/main/data/history/${encodeURIComponent(sym)}.json`),
                                              LONG[sym] ? getJson(`${RAW()}/${LONG[sym]}`) : null]);
    const r = recent ? series(recent) : null, l = long && long.rows ? series(long.rows) : null;
    const s = l ? join(l, r) : r;
    if (s && s.dates.length > 1) A.cache[sym] = s;
    return A.cache[sym] || null;
  }

  // ---- on the page --------------------------------------------------------------------------------------------------
  const btn = (attrs, label) => `<button type="button" class="btn btn-ghost" ${attrs} style="font-size:10px;padding:2px 8px;margin:4px 6px 0 0">${label}</button>`;
  function button(id) { return btn(`data-tt-ask="${esc(id)}" aria-expanded="${A.open === id}"`, A.open === id ? 'Close' : 'Ask'); }
  function panel(doc, id) {
    if (A.open !== id) return '';
    const f = fact(doc, id);
    if (!f) return `<div style="${small}">This fact can't be counted any more (the run changed with the newest close) - tap Ask on today's runs.</div>`;
    return `<div data-tt-askpanel="${esc(id)}" style="margin:6px 0 8px clamp(0px, 5vw - 18px, 44px);padding:8px 10px;border:1px solid var(--rule);border-radius:6px">
      <div style="${small}">Counted in your browser from the saved daily closes - no AI, no key, nothing sent. About: the ${esc(f.name)}, runs of ${f.n} or more ${word(f.dir)} closes. Close to close; a flat close ends a run; the run in progress is left out.</div>
      <div>${btn('data-tt-askq="all"', 'Since the record starts')}${btn('data-tt-askq="2000"', 'Since 2000')}${btn('data-tt-askq="longest"', 'The longest')}${btn('data-tt-askq="next"', 'What came next')}</div>
      <form data-tt-askform="${esc(id)}" style="display:flex;gap:6px;margin-top:6px">
        <input name="q" type="text" value="${esc(A.q)}" maxlength="120" autocomplete="off" placeholder="e.g. how many since 1920? · 7 lower days in a row · days down 5% or more" style="flex:1;min-width:0;${mono};font-size:11px;padding:6px 8px;background:var(--bg-elev);color:var(--ink);border:1px solid var(--rule);border-radius:2px">
        <button type="submit" class="btn" style="font-size:10px">Count</button>
      </form>
      <div data-tt-askout style="${mono};font-size:11px;line-height:1.6;margin-top:6px">${A.busy ? 'Counting…' : A.out}</div>
    </div>`;
  }
  function repaint() { if (window.TodaysTrends && typeof TodaysTrends.paint === 'function') TodaysTrends.paint(); }
  async function run(doc, id, text) {
    const f = fact(doc, id);
    if (!f) return;
    const q = text === 'all' ? Object.assign(parse(''), { all: true }) : text === '2000' ? Object.assign(parse(''), { year: 2000 })
            : text === 'longest' ? Object.assign(parse(''), { kind: 'longest', all: true }) : text === 'next' ? Object.assign(parse(''), { kind: 'next' }) : parse(text);
    if (text && !['all', '2000', 'longest', 'next'].includes(text) && (!q.read || q.other)) {
      A.out = q.other ? `I count daily closes only, not weeks, months or years on their own. Try "7 lower days in a row since 1990", "days down 5% or more in the last 20 years" or "the biggest drop since 1987".`
        : `I count from saved closes only, so I read a year (since 1990, the last 20 years), a number of days in a row, up or down, a % move (days down 5% or more), "longest", "the biggest drop" or "what came next". Nothing in that question was one of those.`;
      repaint(); return;
    }
    A.busy = true; A.out = ''; repaint();
    const s = await closes(f.sym);
    A.busy = false;
    A.out = s ? answer(f, q, s).text : `The saved closes for the ${esc(f.name)} can't be read right now (TRAPP2-1 data/history), so nothing was counted.`;
    repaint();
  }
  function onClick(e, doc) {                    // -> true when handled
    const a = e.target.closest('[data-tt-ask],[data-tt-askq]');
    if (!a) return false;
    e.preventDefault();
    if (a.dataset.ttAsk) { A.open = A.open === a.dataset.ttAsk ? null : a.dataset.ttAsk; A.out = ''; A.q = ''; repaint(); return true; }
    const p = a.closest('[data-tt-askpanel]');
    if (p) run(doc, p.dataset.ttAskpanel, a.dataset.ttAskq);
    return true;
  }
  function onSubmit(e, doc) {
    const f = e.target.closest && e.target.closest('[data-tt-askform]');
    if (!f) return false;
    e.preventDefault();
    A.q = (f.querySelector('input[name="q"]') || {}).value || '';
    run(doc, f.dataset.ttAskform, A.q.trim());
    return true;
  }
  function onInput(e) { if (e.target && e.target.name === 'q' && e.target.closest('[data-tt-askform]')) A.q = e.target.value; }

  window.TrendsAsk = { askable, button, panel, onClick, onSubmit, onInput, fact,
                       _runs: runs, _runContext: runContext, _forward: forward, _moves: moves, _extremes: extremes, _series: series, _join: join, _from: from,
                       _parse: parse, _answer: answer, _A: A, build: 'z358' };
})();
