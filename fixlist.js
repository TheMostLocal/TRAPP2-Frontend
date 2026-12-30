// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   fixlist.js      (index.html loads it after datareview.js, newtickers.js, reviewundo.js and wrap.js)
//
//  z398 (Claude Duet) - NEEDS FIXING (owner 12-30: "lets list all the companies that need fixed. This is the admin seeing this.
//  We need to be 100% transparent and for a regular user again we wont see these things ... be overly transparent with what needs
//  fixed including review"; "The admin is the fixer"; STATUS §1r entry 181).
//  A third view of Review, beside To decide and Answered, on the owner's device only. Everything the site knows to be wrong, open or
//  held back is one row: which company, what is wrong in plain words, the period, the numbers and where each came from, how it gets
//  fixed and who does it - and the Review card itself opens in the row, so it is answered where it is read.
//  It makes no list of its own. The rows are:
//    the wrap's checks and this browser's (wrap.js checks()), but for those that only count cards listed below them
//    every open Review card (loadReviewQueue: the feed's two files, your own items, the model's guesses)
//    what the feed holds back, with why (data/review/rest.json `held`), and the files this browser asked for and didn't get
//    the answers that lost their question or their answer (reviewlog.js faults())
//  A count is always the length of the list under it. Nothing is cut: a list that is closed says how many it holds, and Copy names all.
//  renderReviewHub and ReviewLog.go are wrapped here, as reviewundo.js does; app.js and reviewlog.js are not changed for it.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.FixList || !window.DataReview || !window.ReviewLog) return;
  const VER = 'z402', D = window.DataReview, L = window.ReviewLog;
  const st = { on: false, sev: 'all', who: 'all', q: '', open: null, card: '', last: {}, asked: 0 };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const js = s => esc(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  const int = k => k.toLocaleString('en-US');
  const n = (k, one, many) => `${int(k)} ${k === 1 ? one : many || one + 's'}`;
  const isNum = v => typeof v === 'number' && isFinite(v);
  const fig = v => {                            // 27.41B; a ratio or a per-share figure with two decimals
    if (!isNum(v)) return v == null || v === '' ? 'no figure' : String(v);
    const a = Math.abs(v), s = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : null;
    return s ? (v / s[0]).toFixed(2) + s[1] : a >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2);
  };
  const day = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : String(d || ''); };
  const span = f => `${String(f.stmt || '').endsWith('Quarterly') ? 'quarter' : 'year'} ending ${day(f.period)}`;
  const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());
  const owner = () => { try { return typeof isOwnerDevice === 'function' && isOwnerDevice() === true; } catch (e) { return false; } };

  const SEV = {                                 // what a row is; every row has exactly one
    error: ['✖', 'Error', 'var(--red, var(--neg))', 'Errors'], stale: ['◷', 'Out of date', 'var(--amber)', 'Out of date'], divergence: ['◆', 'Sources differ', 'var(--data-amber)', 'Sources differ'],
    watch: ['•', 'Worth a look', 'var(--ink-dim)', 'Worth a look'], ask: ['?', 'Question', 'var(--pos)', 'Questions'], wait: ['…', 'Waiting', 'var(--ink-faint)', 'Waiting'], note: ['–', 'Nothing to fix', 'var(--ink-faint)', 'Nothing to fix'],
  };
  const RANK = Object.fromEntries(Object.keys(SEV).map((k, i) => [k, i]));
  const WHO = { you: 'You', run: 'A run, by itself', laptop: 'Your laptop', build: 'A build', none: 'Nobody' };

  // ---------------------------------------------------------------- the site's checks: how each gets fixed, and by whom ----
  const LAPTOP = 'TRAPP2-1 on your laptop writes this file. Check that the runner is on (valuatio status); it clears once the file is new.';
  const RUN = 'The next run writes it again: Today\'s Trends every 30 minutes on trading days, the SEC runs at 7:05 AM and 6:10 PM ET. Still here a day later means it needs a build.';
  const NOCARDS = 'None of its cards is in Review\'s list on this page. You have answered them, or the next Market Wrap run adds them, and then each gets its own row here.';
  const CHECK = [                               // id -> [who, how]; the first that fits
    [/^app\.(quad|cert|trends)$/, 'you', 'Reload this page. If it is still here after that, your laptop is serving an old file.'],
    [/^app\.(fx|runner)$/, 'laptop', LAPTOP], [/^app\.mirror$/, 'build', 'The mirror is off or not loaded in this browser, so TRAPP2-1 is read from GitHub, where it is switched off.'],
    [/^app\.storage$/, 'build', 'This browser keeps too much. What a file can bring back has to leave its storage.'], [/^app\./, 'run', RUN],
    [/^macro\.(gate|quad)$/, 'none', 'A reading, not a fault. It changes when the data do.'], [/_math$/, 'build', 'The numbers and the label they give don\'t fit each other, so the calculation needs a fix.'],
    [/^(macro\.|markets\.history)/, 'laptop', LAPTOP], [/^quant\.(live|gate)$/, 'none', 'A result, not a fault: the strategies haven\'t proved themselves yet.'],
    [/^fin\.coverage$/, 'run', 'The runs fill these by themselves. The companies are listed under Waiting.'], [/^review\.xtrapp$/, 'you', 'The run couldn\'t open XTRAPP. Its key is the Actions secret PRIVATE_READ_TOKEN in TRAPP2-ANALYTICS.'],
    [/^privacy\./, 'you', 'Data that needs your key can be read without it. Make that repo private.'], [/^context\./, 'build', 'A sentence of the wrap doesn\'t agree with its source.'],
  ];
  function checkWay(c) {
    if (!(c.sev === 'error' && /^macro\.(gate|quad)$/.test(c.id))) for (const [re, who, how] of CHECK) if (re.test(c.id)) return [who, how];
    if (/^macro\./.test(c.id)) return ['laptop', LAPTOP];
    return c.sev === 'error' ? ['build', 'The run that writes this data has to be repaired.'] : c.sev === 'stale' ? ['run', RUN] : ['none', 'A reading, not a fault.'];
  }
  // These only count cards that are listed one by one below, so the check is that list's own line, not a row of its own.
  const COVERS = { 'fin.missing': 'missing', 'fin.missing.watch': 'line', 'fin.identity': 'identity', 'fin.disagree': 'disagree', 'fin.ratio': 'ratio', 'fin.stale': 'stale', 'lists.symbols': 'symbols', 'bot.ledger': 'ledger', 'app.mirror': 'files' };

  // ---------------------------------------------------------------- the lists ----
  const REVIEW = 'Open the card in its row and answer it there. The page takes your answer at once, and the next run reads it.';
  const GROUPS = [                              // key, title, who, how it gets fixed (one line for the whole list)
    ['checks', 'What the site\'s own checks found', '', ''],
    ['missing', 'Companies missing a core figure', 'you', 'No source has these. Open the filing, then enter the figure or mark it N/A in the row.'],
    ['identity', 'Balance sheets that don\'t add up', 'you', 'Assets should equal liabilities plus equity. Compare the figures with the filing and correct the wrong one in the row.'],
    ['stale', 'Statements behind the newest filing', 'run', 'The SEC runs at 7:05 AM and 6:10 PM ET read the filing. One that is still here a day later needs a build.'],
    ['manual', 'Your own figure and another source differ', 'you', 'Keep yours, or take the other one.'],
    ['disagree', 'The SEC and Yahoo differ', 'you', 'The page shows the SEC\'s figure. Keep it, or take Yahoo\'s in the row.'],
    ['symbols', 'Ticker lines to change', 'you', 'Edit the line in the book\'s data/tickers.txt on GitHub. Open a card to copy its whole list.'],
    ['line', 'Companies missing a smaller figure', 'you', 'Not every company reports these, so N/A is often right. Enter the figure if the filing has it.'],
    ['ratio', 'Current ratios that don\'t match', 'you', 'Two different periods are the usual cause. Mark it reviewed, or correct the statement.'],
    ['ledger', 'Bot trades to look at', 'you', 'Check the fill against that day\'s option prices, then mark it reviewed. Changing a trade needs a build.'],
    ['files', 'Files this browser asked for and didn\'t get', 'build', 'They are on neither your laptop\'s mirror nor GitHub. Either the laptop has to publish the file, or the page has to stop asking.'],
    ['holder', 'Does this person have a role at the company?', 'you', 'The filing shows a large holder and no role. Say which role, if there is one.'],
    ['person', 'One person or two?', 'you', 'The company\'s filings spell a name two ways. Same person merges them.'],
    ['name', 'Which word is the last name?', 'you', 'No filing settles it. Pick the reading that is right, or Can\'t tell.'],
    ['newticker', 'New companies in the news', 'you', 'Accept adds the ticker to your list to paste into TRAPP2-3.'],
    ['guess', 'Guesses and edits waiting for you', 'you', 'News articles, edits, price calls and posts the app wasn\'t sure about. Answer them under To decide.'],
    ['lost', 'Answers that lost their question', 'you', 'Answered shows each one with a way to bring it back or mark it checked.'],
    ['held', 'Waiting on a filing or a run', 'run', 'Not in Review because they fill themselves. Each says what it waits for.'],
    ['later', 'New companies in the news, next in line', 'run', 'Review asks about 100 at a time. These come up as you answer.'],
    ['uncut', 'Found by the audit, not named by it', 'build', 'The statements audit keeps its first 300 cards. The rest are counted here until it writes them all.'],
    ['absent', 'Lines the filing doesn\'t have', 'none', 'The company\'s own statement has no such line, so nothing is missing.'],
    ['debt', 'Notes and preferreds', 'none', 'They have no statements of their own and use their issuer\'s.'],
  ];
  const OPEN = new Set(['checks', 'missing', 'identity', 'stale']);

  const seenAt = c => { const m = /\((?:[^()]*?)(\d{4}-\d{2}-\d{2})\)/.exec(c || ''); return m ? m[1] : ''; };
  const pctIn = s => { const m = /\(([\d.]+) ?% apart/.exec(s || ''); return m ? m[1] + '%' : ''; };
  const KIND = {                                // a Review card -> its list, and the row's words and numbers
    missing: q => {
      const by = new Map();
      for (const f of q.fields || []) by.set(span(f), (by.get(span(f)) || []).concat(f.label || f.field));
      return { g: q.sev === 'error' ? 'missing' : 'line', say: by.size ? `No ${[...by].map(([p, xs]) => `${xs.length > 1 ? xs.slice(0, -1).join(', ') + ' or ' + xs[xs.length - 1] : xs[0]} for the ${p}`).join('; no ')}.` : q.detail || q.label,
        nums: (q.fields || []).flatMap(f => (f.suggested && isNum(f.suggested.value) ? [[`${cap(f.label || f.field)}, suggested`, f.suggested.value, f.suggested.how]] : []).concat(Array.isArray(f.last) ? [[`${cap(f.label || f.field)}, last on file`, f.last[1], `period ending ${day(f.last[0])}`]] : [])) };
    },
    identity: q => ({ g: 'identity', say: /current assets/.test(q.label || '') ? `Current assets are larger than total assets on the balance sheet of ${day(q.period)}.` : `Assets and liabilities plus equity are ${pctIn(q.label) || 'too far'} apart on the balance sheet of ${day(q.period)}.`,
      nums: (q.parts || []).map(p => [p[0], p[1], p[2]]), why: q.parts ? '' : q.detail }),
    stale: q => ({ g: 'stale', say: q.filedPeriod ? `The page shows statements to ${day(q.shown) || 'an earlier period'}; the filing for ${day(q.filedPeriod)} is out.` : plain(q), why: q.filedPeriod ? q.detail : '' }),
    disagree: q => ({ g: 'disagree', say: `${cap((/: (.+?) - SEC/.exec(q.label || '') || [])[1] || q.field)}, ${q.stmt ? span(q) : ''}: ${pctIn(q.label) || 'more than 5%'} apart.`,
      nums: [['SEC', (q.values || {}).sec, (/SEC's figure \(([^)]*)\)/.exec(q.detail || '') || [])[1]], ['Yahoo', (q.values || {}).yahoo, '']] }),
    ratio: q => ({ g: 'ratio', say: `The current ratio${seenAt(q.label) || /, (\d{4}-\d\d-\d\d)/.test(q.label || '') ? ` of ${day(seenAt(q.label) || /, (\d{4}-\d\d-\d\d)/.exec(q.label)[1])}` : ''} differs from Yahoo's.`, nums: [['From the statements', (q.values || {}).ours, ''], ['Yahoo', (q.values || {}).yahoo, '']] }),
    manual: q => ({ g: 'manual', say: plain(q), nums: [['Yours', (q.values || {}).manual, 'entered in Review'], ['SEC', (q.values || {}).sec, '']].concat(isNum((q.values || {}).yahoo) ? [['Yahoo', q.values.yahoo, '']] : []) }),
    xchk: q => ({ g: 'manual', say: plain(q), why: q.detail }),
    ledger: q => ({ g: 'ledger', say: q.label, why: q.detail, how: q.fix }),
    person: q => ({ g: 'person', say: `${(q.names || []).join(' or ')}: one person or two?`, why: [q.again && `Asked again: ${q.again.why}.`, q.notice || String(q.detail || '').split(/\. The SEC leadership /)[0]].filter(Boolean).join(' ') }),
    name: q => ({ g: 'name', say: `${(q.choices || []).map(c => c.shows).join(' or ')}?`, why: String(q.detail || '').split(/\. Until you say, /)[0] }),
    holder: q => ({ g: 'holder', say: `${q.name || 'A holder'}${isNum(q.pct) && q.pct <= 100 ? ` holds ${q.pct.toFixed(1)}%` : ', stake not known'}${q.form ? ` (${q.form}${q.date ? ', ' + day(q.date) : ''})` : ''}.${(q.older || []).map(o => ` Before that${isNum(o.pct) && o.pct <= 100 ? ` ${o.pct.toFixed(1)}%` : ', stake not known'}${o.form ? ` (${o.form}${o.date ? ', ' + day(o.date) : ''})` : ''}.`).join('')}` }),
    newticker: q => ({ g: 'newticker', co: q.name, say: `${[q.exchange, q.secType].filter(Boolean).join(' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Listed'}${isNum(q.mcap) ? `, $${fig(q.mcap)}` : ''}${isNum(q.n) ? `, named in ${n(q.n, 'story', 'stories')}` : ''}.` }),
  };
  const plain = q => String(q.label || q.detail || 'Data check').replace(q.ticker ? new RegExp('^' + q.ticker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':? ') : /^$/, '').replace(/^./, c => c.toUpperCase());

  function cardRows(q) {                        // one open Review item -> its row, or a row per line of a ticker list
    const base = { id: q.id, card: q.id, t: q.ticker || '', co: q.co || '', mcap: isNum(q.mcap) ? q.mcap : 0, filing: q.filing || null };
    if (q.type !== 'dataCheck') {
      const d = L.describe(q);
      return [Object.assign(base, { g: 'guess', sev: 'ask', t: q.ticker || q.matchedTicker || q.primaryTicker || '', card: '', go: q.id, say: d.q || q.type, why: d.x || '' })];
    }
    if (q.kind === 'symbols' && (q.lines || []).length) return q.lines.map(l => Object.assign({}, base, { id: `${q.id}#${l.line}`, g: 'symbols', sev: l.status === 'reassigned' ? 'divergence' : 'watch', t: l.listed || l.symbol, co: `${q.book}, line ${l.line}`, say: cap(l.why), why: l.source || '', how: cap(l.suggest) }));
    const k = KIND[q.kind], x = k ? k(q) : { g: 'checks', say: q.label, why: q.detail, how: q.fix };
    return [Object.assign(base, { sev: ['person', 'name', 'holder', 'newticker'].includes(q.kind) ? 'ask' : SEV[q.sev] ? q.sev : 'watch' }, x, x.co || base.co ? null : { co: '' })];
  }

  function rows() {
    const W = window.ValuatioWrap, out = [], cards = (typeof loadReviewQueue === 'function' ? loadReviewQueue() : []).filter(Boolean);
    const checks = W && W.checks ? W.checks().filter(c => c.sev !== 'ok' && !c.reviewed) : [], byCheck = new Map(), seen = new Set();
    for (const q of cards) if (q.kind === 'wrap') byCheck.set(q.id, q);
    for (const q of cards) if (q.kind !== 'wrap') for (const r of cardRows(q)) { out.push(r); seen.add(r.g); }
    const paths = W && W.missing ? W.missing() : [];
    paths.forEach(p => out.push({ id: 'file:' + p, g: 'files', sev: 'watch', t: (/([^/]+)\.\w+$/.exec(p) || [])[1] || p, co: '', say: p }));
    if (paths.length) seen.add('files');
    for (const c of checks) {                   // a check that has its own list below isn't a row as well
      if (seen.has(COVERS[c.id])) continue;
      const q = byCheck.get(c.review) || null, [who, how] = COVERS[c.id] && c.id !== 'app.mirror' ? ['run', NOCARDS] : checkWay(c);
      if (q) byCheck.delete(q.id);
      out.push({ id: 'check:' + c.id, g: 'checks', sev: who === 'none' && c.sev === 'watch' ? 'note' : SEV[c.sev] ? c.sev : 'watch', t: '', area: c.area + (c.client ? ', this browser' : ''), co: '', say: c.title, why: c.detail || '', how: how === NOCARDS ? how : c.fix ? `${c.fix} ${who === 'none' ? '' : how}`.trim() : how, who, card: q ? q.id : '' });
    }
    for (const q of byCheck.values()) {         // a check's card from an earlier session that is still open
      const [who, how] = checkWay({ id: q.check || '', sev: q.sev });
      out.push({ id: q.id, card: q.id, g: 'checks', sev: SEV[q.sev] ? q.sev : 'watch', t: '', area: `${q.area || ''}${q.session ? ', ' + day(q.session) : ''}`, co: '', say: q.label, why: q.detail || '', how: q.fix || how, who });
    }
    for (const f of L.faults ? L.faults() : []) out.push({ id: `lost:${f.id}@${f.at}`, g: 'lost', sev: 'watch', t: f.t, area: f.kind, co: `${f.t ? f.kind + ', answered' : 'Answered'} ${new Date(f.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`, say: f.q || `Missing: ${list(f.lacks)}.`, why: `${f.q ? `Missing: ${list(f.lacks)}. ` : ''}${f.why}`, fault: 1 });
    const h = (D.state.feed && D.state.feed.held) || {};
    (h.fin || []).forEach(x => out.push({ id: 'held:' + x.t, g: 'held', sev: 'wait', t: x.t, co: x.n, say: x.fields && x.fields.length ? `Waiting for ${list(x.fields)}.` : 'Waiting for its statements.', why: x.why }));
    (h.news || []).forEach(x => out.push({ id: 'later:' + x[0], g: 'later', sev: 'wait', t: x[0], co: x[1], say: isNum(x[2]) ? `Named in ${n(x[2], 'story', 'stories')}.` : '' }));
    if (h.auditCut) out.push({ id: 'uncut', g: 'uncut', sev: 'watch', t: '', area: 'Financials', co: '', say: `${n(h.auditCut, 'more card was', 'more cards were')} found by the statements audit and not written to its file, so they can't be named here yet.` });
    (h.notPresented || []).forEach(x => out.push({ id: 'absent:' + x.t, g: 'absent', sev: 'note', t: x.t, co: x.n, say: `No ${list(x.fields || [])} in the filing.` }));
    (h.listedDebt || []).forEach(x => out.push({ id: 'debt:' + x[0], g: 'debt', sev: 'note', t: x[0], co: x[1], say: 'Uses its issuer\'s statements.' }));
    const G = Object.fromEntries(GROUPS.map(g => [g[0], g])), at = Object.fromEntries(GROUPS.map((g, i) => [g[0], i]));
    for (const r of out) r.who = r.who || G[r.g][2];
    return out.map((r, i) => [r, i]).sort(([a, i], [b, j]) => at[a.g] - at[b.g] || RANK[a.sev] - RANK[b.sev] || (b.mcap || 0) - (a.mcap || 0) || i - j).map(x => x[0]);
  }
  const words = r => [r.t, r.co, r.area, r.say, r.why, r.how, SEV[r.sev][1]].concat((r.nums || []).flat()).join(' ').toLowerCase();
  function found(all, but) {                    // after the search and the two filters (`but`: one filter left out, for its own counts)
    const w = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(r => (but === 'sev' || st.sev === 'all' || r.sev === st.sev) && (but === 'who' || st.who === 'all' || r.who === st.who) && (!w.length || (t => w.every(x => t.includes(x)))(words(r))));
  }
  const OPENISH = r => !['ask', 'wait', 'note'].includes(r.sev);      // what needs a fix; the questions, what waits and what needs nothing are counted apart
  const companies = xs => new Set(xs.filter(r => ['missing', 'identity', 'stale', 'manual', 'disagree', 'line', 'ratio'].includes(r.g)).map(r => r.t)).size;

  // ---------------------------------------------------------------- the view ----
  const CSS = `
  .fl-top { display:flex; flex-wrap:wrap; gap:8px; margin:0 0 10px; }
  .fl-in { flex:1 1 240px; min-width:0; box-sizing:border-box; background:var(--bg-card); border:1px solid var(--rule); color:var(--ink); font-family:var(--mono); font-size:12px; padding:9px 10px; border-radius:3px; }
  .fl-chips { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 8px; align-items:center; }
  .fl-chips > span { font-family:var(--mono); font-size:10px; color:var(--ink-faint); min-width:74px; }
  .fl-chip { background:none; border:1px solid var(--rule); border-radius:14px; color:var(--ink-dim); font-family:var(--mono); font-size:10.5px; line-height:1; padding:7px 11px; cursor:pointer; white-space:nowrap; }
  .fl-chip b { color:var(--ink); font-weight:600; margin-left:5px; }
  .fl-chip[aria-pressed="true"] { border-color:var(--amber); color:var(--ink); background:var(--bg-elev); }
  .fl-g { border:1px solid var(--rule); background:var(--bg-card); margin:0 0 10px; }
  .fl-h { display:grid; grid-template-columns:14px minmax(0,1fr) auto; gap:10px; align-items:baseline; width:100%; background:none; border:0; color:var(--ink); text-align:left; padding:13px 14px; cursor:pointer; font-family:var(--mono); font-size:12.5px; line-height:1.4; }
  .fl-h:hover { background:var(--bg-elev); }
  .fl-h i { font-style:normal; color:var(--ink-faint); }
  .fl-h b { font-weight:700; font-variant-numeric:tabular-nums; }
  .fl-h b em { font-style:normal; font-weight:400; color:var(--ink-faint); }
  .fl-how { font-family:var(--mono); font-size:10.5px; line-height:1.6; color:var(--ink-dim); padding:0 14px 12px 38px; }
  .fl-how strong { color:var(--ink); font-weight:600; }
  .fl-r { display:grid; grid-template-columns:92px minmax(0,1fr) auto; gap:0 14px; border-top:1px solid var(--rule); border-left:3px solid var(--c); padding:11px 14px 12px 11px; content-visibility:auto; contain-intrinsic-size:auto 84px; font-family:var(--mono); }
  .fl-t { font-size:12px; font-weight:700; color:var(--ink); line-height:1.5; overflow-wrap:anywhere; }
  .fl-t.a { font-size:10.5px; font-weight:400; color:var(--ink-dim); }
  .fl-co { font-size:11px; color:var(--ink-dim); line-height:1.5; }
  .fl-co u { text-decoration:none; color:var(--c); margin-right:8px; white-space:nowrap; }
  .fl-s { font-size:12px; line-height:1.55; color:var(--ink); overflow-wrap:anywhere; }
  .fl-w { font-size:10.5px; line-height:1.55; color:var(--ink-dim); margin-top:3px; overflow-wrap:anywhere; }
  .fl-w a { color:var(--amber); }
  .fl-v { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:6px 16px; margin-top:7px; }
  .fl-v div { min-width:0; font-size:10px; line-height:1.45; color:var(--ink-faint); overflow-wrap:anywhere; }
  .fl-v b { display:block; font-size:12px; font-weight:600; color:var(--ink); font-variant-numeric:tabular-nums; }
  .fl-a { display:flex; flex-direction:column; gap:6px; align-items:flex-end; }
  .fl-a .btn { font-size:10px; padding:7px 12px; white-space:nowrap; }
  .fl-c { grid-column:1/-1; margin-top:10px; }
  .fl-c .company-card { margin:0 !important; background:var(--bg) !important; }
  .fl-none { font-family:var(--mono); font-size:11px; line-height:1.6; color:var(--ink-faint); padding:14px; }
  @media (max-width:700px) {
    .fl-chips > span { flex-basis:100%; }
    .fl-h { padding:14px 11px; }
    .fl-how { padding:0 11px 12px 11px; }
    .fl-r { grid-template-columns:minmax(0,1fr) auto; padding:11px 11px 12px 9px; contain-intrinsic-size:auto 118px; }
    .fl-b { grid-column:1/-1; grid-row:2; margin-top:3px; }
    .fl-v { grid-template-columns:repeat(auto-fill,minmax(135px,1fr)); }
  }`;
  function css() { try { if (!document.getElementById('fl-css') && document.head) { const s = document.createElement('style'); s.id = 'fl-css'; s.textContent = CSS; document.head.appendChild(s); } } catch (e) {} }

  const btn = (label, call, kind) => `<button class="btn ${kind || 'btn-ghost'}" type="button" onclick="${call}">${label}</button>`;
  function row(r) {
    const s = SEV[r.sev], on = r.card && st.card === r.id, q = on ? loadReviewQueue().find(x => x && x.id === r.card) : null;
    const f = r.filing, link = f && /^https:\/\/www\.sec\.gov\/[\w./-]+$/.test(f.url || '') ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">Open the ${esc(f.form || 'filing')}${f.filed ? ` filed ${esc(day(f.filed))}` : ''} ↗</a>` : '';
    const nums = on ? [] : (r.nums || []).filter(x => x[1] != null);     // open: the card has them
    return `<div class="fl-r" style="--c:${s[2]}" data-fl="${esc(r.id)}">
      <div class="fl-t${r.t ? '' : ' a'}">${esc(r.t || r.area || '')}</div>
      <div class="fl-b"><div class="fl-co"><u>${s[0]} ${s[1]}</u>${esc(r.co)}</div>${r.say ? `<div class="fl-s">${esc(r.say)}</div>` : ''}
        ${nums.length ? `<div class="fl-v">${nums.map(x => `<div>${esc(x[0])}<b>${esc(fig(x[1]))}</b>${esc(x[2] || '')}</div>`).join('')}</div>` : ''}
        ${r.why ? `<div class="fl-w">${esc(r.why)}</div>` : ''}${r.how ? `<div class="fl-w">${r.g === 'checks' ? `<span style="color:var(--ink)">${esc(WHO[r.who])}.</span> ` : ''}${esc(r.how)}</div>` : ''}${link ? `<div class="fl-w">${link}</div>` : ''}</div>
      <div class="fl-a">${r.card ? btn(on ? 'Close' : r.sev === 'ask' ? 'Answer' : r.who === 'you' ? 'Fix' : 'Open', `FixList.card('${js(r.id)}')`, on ? 'btn-ghost' : r.who === 'you' ? '' : 'btn-ghost') : r.go ? btn('Answer', `FixList.decide('${js(r.go)}')`) : r.fault ? btn('Fix', 'ReviewLog.showFaults()') : ''}</div>
      ${on ? `<div class="fl-c">${q ? D.card(q) : '<div class="fl-none">This one is answered.</div>'}</div>` : ''}</div>`;
  }
  const isOpen = (g, hits) => (st.open && g in st.open ? st.open[g] : st.q || st.sev !== 'all' || st.who !== 'all' ? hits <= 400 : OPEN.has(g));
  function group(g, hits, all) {
    const [key, title, who, how] = g, open = isOpen(key, hits.length), worst = hits.length ? hits[0].sev : 'note';
    return `<button class="fl-h" type="button" aria-expanded="${open}" onclick="FixList.toggle('${key}')"><i>${open ? '▾' : '▸'}</i><span><span style="color:${SEV[worst][2]};margin-right:7px">${SEV[worst][0]}</span>${esc(title)}</span><b>${int(hits.length)}${hits.length === all ? '' : ` <em>of ${int(all)}</em>`}</b></button>`
      + (open ? `${how ? `<div class="fl-how"><strong>${esc(WHO[who])}.</strong> ${esc(how)}</div>` : ''}<div>${hits.map(row).join('')}</div>` : '');
  }
  function chips(all) {
    const one = (what, k, label, xs) => `<button class="fl-chip" type="button" aria-pressed="${st[what] === k}" onclick="FixList.filter('${what}','${k}')">${label}<b>${int(xs.length)}</b></button>`;
    const s = found(all, 'sev'), w = found(all, 'who');
    return `<div class="fl-chips" role="group" aria-label="What it is"><span>What it is</span>${one('sev', 'all', 'All', s)}${Object.keys(SEV).filter(k => all.some(r => r.sev === k)).map(k => one('sev', k, `<i style="font-style:normal;color:${SEV[k][2]};margin-right:5px">${SEV[k][0]}</i>${SEV[k][3]}`, s.filter(r => r.sev === k))).join('')}</div>
      <div class="fl-chips" role="group" aria-label="Who fixes it"><span>Who fixes it</span>${one('who', 'all', 'Anyone', w)}${Object.keys(WHO).filter(k => all.some(r => r.who === k)).map(k => one('who', k, WHO[k], w.filter(r => r.who === k))).join('')}</div>`;
  }
  function head(all) {
    const now = all.filter(OPENISH), err = now.filter(r => r.sev === 'error'), ask = all.filter(r => r.sev === 'ask').length, rest = all.length - now.length - ask, f = D.state.feed, short = D.state.short;
    const read = f ? `Review's cards are from the run of ${new Date(f.generatedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET.` : D.state.err ? `Review's cards could not be read: ${D.state.err}.` : 'Reading Review\'s cards…';
    return `<div class="regime-section-title" style="padding-left:0;padding-right:0">NEEDS FIXING · ${int(now.length)}</div>
      <div class="gt-section-sub">${err.length ? `<strong>${n(err.length, 'error')}</strong> ${err.length === 1 ? 'comes' : 'come'} first. ` : ''}${companies(now) ? `${n(companies(now), 'company has', 'companies have')} a figure to fix. ` : ''}${ask || rest ? `Listed below them: ${[ask ? n(ask, 'question for you', 'questions for you') : '', rest ? `${int(rest)} that ${rest === 1 ? 'waits' : 'wait'} on something else or ${rest === 1 ? 'needs' : 'need'} nothing` : ''].filter(Boolean).join(' and ')}. ` : ''}Only your own devices can open this page. ${esc(read)}${short ? ` <span style="color:var(--red, var(--neg))">${int(short.n)} more cards are in a file that didn't load (${esc(short.why)}), so press Re-read.</span>` : ''}</div>`;
  }
  const paint = {};                             // the last HTML of each part: a part is redrawn only when it changed, so what you type stays
  function put(id, html) {
    const el = document.getElementById(id);
    if (!el || (paint[id] === html && el.innerHTML)) return;
    const typed = el.querySelectorAll ? [...el.querySelectorAll('input[id],textarea[id],select[id]')].map(x => [x.id, x.value]) : [], focus = document.activeElement && document.activeElement.id;
    paint[id] = html; el.innerHTML = html;
    for (const [k, v] of typed) { const x = v && document.getElementById(k); if (x && !x.value) x.value = v; }
    if (focus && typed.some(x => x[0] === focus)) { const x = document.getElementById(focus); if (x) x.focus({ preventScroll: true }); }
  }
  function draw(body) {
    css();
    const all = rows(), hits = found(all), frame = document.getElementById('fl-view');
    if (!frame) {
      Object.keys(paint).forEach(k => delete paint[k]);
      body.innerHTML = `<div id="fl-bar"></div><div id="fl-view"><div id="fl-head"></div>
        <div class="fl-top"><input id="fl-search" class="fl-in" type="search" value="${esc(st.q)}" placeholder="Search a company, a figure, a file" aria-label="Search everything that needs fixing" oninput="FixList.search(this.value)">
          ${btn('Copy this list', 'FixList.copy(this)')}${btn('↻ Re-read', 'FixList.reread(this)')}</div>
        <div id="fl-filters"></div>${GROUPS.map(g => `<div class="fl-g" id="fl-g-${g[0]}" style="display:none"></div>`).join('')}<div id="fl-empty"></div></div>`;
    }
    put('fl-bar', bar(all)); put('fl-head', head(all)); put('fl-filters', chips(all));
    for (const g of GROUPS) {
      const mine = hits.filter(r => r.g === g[0]), el = document.getElementById('fl-g-' + g[0]);
      if (el) el.style.display = mine.length ? '' : 'none';
      put('fl-g-' + g[0], mine.length ? group(g, mine, all.filter(r => r.g === g[0]).length) : '');
    }
    put('fl-empty', hits.length ? '' : `<div class="fl-none">${all.length ? 'Nothing fits this search and filter.' : 'Nothing needs fixing.'}</div>`);
  }
  const tab = k => `<button class="seg-btn ${st.on ? 'active' : ''}" style="font-size:10.5px;padding:8px 14px" aria-pressed="${st.on}" id="fl-tab" onclick="FixList.go()">Needs fixing · <span id="fl-n">${int(k)}</span></button>`;
  const total = all => all.filter(OPENISH).length;
  function count(all) { const el = document.getElementById('fl-n'); if (el) el.textContent = int(total(all || rows())); }
  function bar(all) {                              // reviewlog.js's own two buttons, with this one in front
    const open = (typeof loadReviewQueue === 'function' ? loadReviewQueue() : []).length;
    return L.tabs(open).replace(/seg-btn active/g, 'seg-btn').replace(/aria-pressed="true"/g, 'aria-pressed="false"').replace(/(id="rvl-tabs"[^>]*>)/, m => m + tab(total(all)));
  }

  // ---------------------------------------------------------------- the list as text (Copy this list, Copy report) ----
  const line = r => [r.t || r.area, r.co && `(${r.co})`, `[${SEV[r.sev][1]}]`, r.say, (r.nums || []).filter(x => x[1] != null).map(x => `${x[0]} ${fig(x[1])}${x[2] ? ` (${x[2]})` : ''}`).join(', '), r.why, r.how && `Fix: ${r.how}`, r.filing && r.filing.url].filter(Boolean).join(' · ').replace(/\s+/g, ' ');
  function text(list) {
    const L_ = [];
    for (const [key, title, who, how] of GROUPS) {
      const mine = list.filter(r => r.g === key);
      if (!mine.length) continue;
      L_.push('', `${title.toUpperCase()} (${int(mine.length)})`);
      if (how) L_.push(`${WHO[who]}. ${how}`);
      mine.forEach(r => L_.push('- ' + line(r)));
    }
    return L_.join('\n').trim();
  }
  // For the Market Wrap's Copy report: everything but the questions, which are counted and stay on this page.
  function report() {
    if (!owner()) return '';
    const all = rows(), ask = all.filter(r => r.sev === 'ask'), rest = all.filter(r => r.sev !== 'ask' && r.g !== 'checks');
    const by = GROUPS.map(g => [g[1], ask.filter(r => r.g === g[0]).length]).filter(x => x[1]).map(x => `${x[0]} ${int(x[1])}`);
    return `EVERYTHING THAT NEEDS FIXING (${int(total(all))}; the checks above are part of it)\n\n${text(rest)}${ask.length ? `\n\nQUESTIONS IN REVIEW (${int(ask.length)}): ${by.join(' · ')}. Each one is on Review > Needs fixing, where Copy this list copies them.` : ''}`;
  }
  async function copy(b) {
    const hits = found(rows()), txt = `VALUATIO · NEEDS FIXING · ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} ET · ${n(hits.length, 'item')}${st.q ? ` for "${st.q}"` : ''}\n\n${text(hits)}`;
    let ok = false;
    try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) {}
    if (b) { const t = b.textContent; b.textContent = ok ? `Copied ${int(hits.length)} ✓` : 'Copy failed'; setTimeout(() => { b.textContent = t; }, 2200); }
    return txt;
  }

  // ---------------------------------------------------------------- in Review ----
  const redraw = () => { if (typeof renderReviewHub === 'function') renderReviewHub(); };
  function refreshAll(force) {                  // the checks and the cards, read again; each redraws when it's there
    const W = window.ValuatioWrap;
    return Promise.all([W && W.read ? W.read(force) : null, D.sync(force)].map(p => Promise.resolve(p).catch(() => null))).then(() => { if (st.on) redraw(); });
  }
  const hub = window.renderReviewHub;
  if (typeof hub === 'function') window.renderReviewHub = function () {
    const body = document.getElementById('review-body');
    if (!body || !owner()) { st.on = false; return hub.apply(this, arguments); }
    if (st.on) {
      try { if (typeof updateReviewBadge === 'function') updateReviewBadge(); } catch (e) {}
      try { if (window.ReviewUndo) window.ReviewUndo.restore(); } catch (e) {}
      return draw(body);
    }
    const out = hub.apply(this, arguments);
    try { const t = document.getElementById('rvl-tabs'); if (t && !document.getElementById('fl-tab')) t.insertAdjacentHTML('afterbegin', tab(total(rows()))); else count(); } catch (e) {}
    return out;
  };
  function leave() { if (!st.on) return; st.on = false; const b = document.getElementById('review-body'); if (b) b.innerHTML = ''; }
  for (const f of ['go', 'showFaults']) { const was = L[f]; if (typeof was === 'function') L[f] = (...x) => { leave(); return was(...x); }; }   // the other two views
  function go(o) {                              // o: { g } opens that list, { q } searches
    if (!owner()) return;
    L.state.view = 'open'; st.on = true;
    if (o) { st.sev = st.who = 'all'; st.q = o.q || ''; st.open = o.g ? { [o.g]: true } : null; }
    const v = document.getElementById('fl-view'); if (v && o) v.remove();
    if (Date.now() - st.asked > 60000) { st.asked = Date.now(); refreshAll(false); }
    redraw();
    if (o && o.g) { const el = document.getElementById('fl-g-' + o.g); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
  }
  window.FixList = { VER, go, rows, report, text, copy, state: st, found: () => found(rows()),
    open: o => { if (!owner()) return; try { if (typeof switchTab === 'function') switchTab('review'); } catch (e) {} go(o || null); },
    toggle: g => { st.open = Object.assign({}, st.open, { [g]: !isOpen(g, found(rows()).filter(r => r.g === g).length) }); redraw(); },
    filter: (what, k) => { st[what] = st[what] === k ? 'all' : k; st.open = null; redraw(); },
    search: q => { st.q = String(q || ''); st.open = null; clearTimeout(st.wait); st.wait = setTimeout(redraw, 160); },
    card: id => { st.card = st.card === id ? '' : id; redraw(); },
    decide: id => { L.go('open'); try { const el = [...document.querySelectorAll('[data-rev]')].find(x => x.getAttribute('data-rev') === id); if (el) { el.scrollIntoView({ block: 'center' }); el.style.outline = '2px solid var(--amber)'; setTimeout(() => { el.style.outline = ''; }, 2500); } } catch (e) {} },
    reread: b => { if (b) { b.disabled = true; b.textContent = 'Reading…'; } return refreshAll(true).then(() => { if (b) { b.disabled = false; b.textContent = '↻ Re-read'; } }); } };
})();
