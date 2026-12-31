// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   datareview.js      (index.html loads it after app.js and finmerge.js)
//
//  z220 - THE DATA CHECKS IN REVIEW (owner 12-17: "We can't have missing data ... the report should list anything a
//  human may miss that would send it to review ... the same branching and logic as Review and the XTRAPP file").
//  One loop, the Review hub's own:
//    TRAPP2-ANALYTICS data/review/open.json (the Market Wrap writes it every Today's Trends run: each error / stale
//    check, each open card of the financial statements audit) -> the Review queue (type 'dataCheck', feed: true)
//    -> you decide here -> the decision is the hub's (reviewResolved -> XTRAPP) and a value you enter is a fix
//    (finFixes -> XTRAPP, finmerge.js) -> the audit, the Financials page and the Market Wrap read both back.
//  A card the feed no longer has (the check cleared, a pipeline filled the gap) leaves the queue without being
//  marked decided, so it can come back if the problem does. The feed's cards don't ride in XTRAPP's queue (they
//  reload from the feed); your decisions and fixes do.
//  + THIS BROWSER'S CROSS-CHECK: where a Google Sheet is loaded on this device (Data Sources), the Financials page
//  compares the statements with the sheet's own figures - EPS (TTM), shares, revenue (TTM) - and a gap goes to the
//  same Review queue. The sheets carry quote-level figures only (no balance sheet), so they can check, not fill.
//  z225 - BULK FILL (owner 12-18: "a 'use suggested all' button ... being there instead of missing is priority",
//  "this would also apply to 'use yahoo'"). "Use all suggested" fills every field that HAS a suggested value - one
//  card's, or every card the current filter shows; fields without one stay open, nothing is written blank.
//  "Use all Yahoo" takes Yahoo's figure on every SEC-vs-Yahoo card the filter shows. Same fixes, same notes as the
//  one-field buttons (plus bulk: true), so a later re-check of suggested values can find exactly what was taken.
//  z369: every answer given here goes into Review's history (reviewlog.js: what was asked, the answer, when) - the
//  Answered view lists it. say() names the answer just before the card leaves; a card with fields still open is part().
//  z370 - A ROLE ON THE HOLDER CARD (owner 12-30: "needs to allow me to add a role to this person and not just a yes or no.
//  More info the better, if not known Yes or No are to be accepted"). It still takes one tap;
//  the role (the common ones or your own words) brings current / former, from, to, a source link and a note, all
//  optional. The card says what the answer does to the management score and what becomes public before it is saved: a former
//  role, a family tie or a controlling stake is never counted. The role rides in Review's history (reviewlog.js
//  'more') -> TRAPP2-ANALYTICS pipeline/people_review.py -> data/sec/holders/decisions.json, a PUBLIC file: the role, its dates and
//  a public link, never the note -> the company's SEC leadership (secfilings.js), marked as entered. The rules below are
//  people_review.py's (ROLES, public_role, public_day, public_link), so the card's preview is what gets published.
//  The stake is the filing's own % where its share count doesn't fit ours, and a % over 100 is never shown.
//  z393 - THE WHOLE LIST (owner 12-30: "lets list all the companies that need fixed ... 100% transparent"). The Market Wrap writes two files since
//  TRAPP2-ANALYTICS z392: open.json (400 cards, every error first, and the new tickers) and rest.json (every other card, and what is held back).
//  Both are read, on the owner's device only, and kept in memory: this browser stores no feed card, so 900 cards cost no storage.
//  z396 - WHAT ROLE, NOT 'MANAGEMENT?' (owner 12-30: "I would rather this ask if he has a role in the company and what is it? This is too bland
//  'Management' seems to not include a chairman or exec role"). The holder card asks 'Does <name> have a role at <T>, and what is it?' with the
//  roles on the card itself: the board, every chief officer, the executives, or your own words. 'Yes, role not known' and 'No role' stay one tap.
//  Ids, '#yes' / '#no' and what counts in the score are as before: an office held now counts, a former one or a mere tie doesn't.
//  z402 - WHOSE NAME IS IT (owner 12-30: "some of these are displayed "(first name) (last name)" and some others "(last name) (first name)" ... we should
//  probably add a not specific enough and put a notice on it but still assume if something comes in saying just Stedke that its for Trevor"). A card with
//  a last name alone says so and takes a third answer, 'Not specific enough' (#vague): the name stays with the one person it fits, marked as assumed.
//  A name whose order no filing settles is a card of its own (kind 'name'): which word is the last name (#last-chen), or Can't tell (#unsure). A card you
//  answered while it showed a name the wrong way round, or a last name alone, comes back once (again: { answer, at, why }): your answer counts until
//  you give a new one. The names themselves are settled in TRAPP2-ANALYTICS (z394, pipeline/person_names.py).
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.DataReview) return;

  const VER = 'z402';                           // z265: the SEC leadership's 'one person or two?' cards (kind 'person'); z266: a manual value vs the SEC's (kind 'manual'); z268: a book's tickers.txt lines to change (kind 'symbols'); z276: a 5 %+ holder's role at the company (kind 'holder')
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const SCHEMA = 'valuatio-review-feed/v1';
  const QKEY = () => (typeof REVIEW_QUEUE_KEY !== 'undefined' ? REVIEW_QUEUE_KEY : 'valuatio.reviewQueue.v1');
  const SEV = {
    error: { icon: '✖', label: 'ERROR', color: 'var(--red, var(--neg))' },
    stale: { icon: '◷', label: 'STALE', color: 'var(--amber)' },
    divergence: { icon: '◆', label: 'DIVERGENCE', color: 'var(--data-amber)' },
    watch: { icon: '•', label: 'WATCH', color: 'var(--ink-dim)' },
  };
  const ORDER = { error: 0, stale: 1, divergence: 2, watch: 3 };
  const st = { feed: null, at: 0, busy: false, filter: 'all', limit: 20, limitP: 20, err: '', roles: {} };   // z370 roles: what is typed on an open holder card, kept when the hub redraws

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const idq = id => String(id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const domId = id => 'drv-' + String(id).replace(/[^A-Za-z0-9_-]/g, '_');
  const fmtV = v => {
    if (num(v) == null) return '—';
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e4) return Math.round(v).toLocaleString('en-US');
    return v.toFixed(2);
  };
  // "32.2B" / "1,234.5" / "-5.6M" / "(4.90)" -> a number, or null
  function parseVal(s) {
    let t = String(s == null ? '' : s).trim().replace(/[$,\s]/g, '');
    if (!t) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    const m = /^([+-]?\d*\.?\d+)([kKmMbBtT]?)$/.exec(t);
    if (!m) return NaN;
    const mult = { '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2].toLowerCase()];
    const v = parseFloat(m[1]) * mult;
    return neg ? -v : v;
  }

  // ---------------------------------------------------------------- the queue (the hub's storage) ----
  // z393: the feed's cards stay in memory (900 and more, about 0.8 MB) and are read again on every visit. This browser stores only what no
  // file can bring back: your own items, and a card that was put back in Review (reviewundo.js reads and writes the stored list itself).
  let mem = new Map();
  const storedQ = () => { try { const q = JSON.parse(localStorage.getItem(QKEY()) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } };
  const sameField = (a, b) => a.stmt === b.stmt && a.field === b.field && a.period === b.period;
  function withFeed(stored) {                   // the stored items in their order, then the feed's; one in both is the feed's card
    if (!mem.size) return stored;
    const out = [], seen = new Set();
    for (const s of stored) {
      const x = s && mem.get(s.id);
      if (!x) { if (s) out.push(s); continue; }
      seen.add(x.id);
      if (s.feed) { out.push(x); continue; }
      const f = Array.isArray(x.fields) && Array.isArray(s.fields) ? { fields: s.fields.concat(x.fields.filter(g => !s.fields.some(h => sameField(h, g)))) } : null;   // put back while the rest of it was still open
      out.push(Object.assign({}, x, s.back ? { back: s.back } : null, f));
    }
    for (const x of mem.values()) if (!seen.has(x.id)) out.push(x);
    return out;
  }
  const rawQ = () => withFeed(storedQ());
  function writeQ(q) {                          // no tombstones: not a decision
    mem = new Map(q.filter(x => x && x.feed).map(x => [x.id, x]));
    try { localStorage.setItem(QKEY(), JSON.stringify(q.filter(x => x && (!x.feed || x.back)))); } catch (e) {}
  }
  const resolved = () => (typeof loadReviewResolved === 'function' ? loadReviewResolved() : {});
  const waits = (x, res) => !res[x.id] || !!(x.again && Date.parse(res[x.id]) <= Date.parse(x.again.at) + 5000);     // z402: asked again = open until it is answered anew (= app.js loadReviewQueue)
  function refreshHub() {
    try { if (typeof updateReviewBadge === 'function') updateReviewBadge(); } catch (e) {}
    try {                                        // the Review tab on screen (the app keeps no state.tab - read the panel)
      const body = document.getElementById('review-body');
      if (body && body.offsetParent !== null && typeof renderReviewHub === 'function') renderReviewHub();
    } catch (e) {}
  }

  const getFeed = async (file, force) => {
    const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/review/${file}?_=${Math.floor(Date.now() / (force ? 1000 : 300000))}`, { cache: 'no-cache' });
    if (!r.ok) return { status: r.status };
    const f = await r.json();
    return f && f._schema === SCHEMA && Array.isArray(f.items) ? f : { status: 'unreadable' };
  };
  async function sync(force) {
    if (!owner()) return null;                  // z393: a visitor's browser neither reads nor keeps the cards
    if (st.busy) return st.feed;
    if (!force && st.feed && Date.now() - st.at < 5 * 60000) return st.feed;
    st.busy = true;
    try {
      // z393: two files since TRAPP2-ANALYTICS z392 - the first cards, errors on top, and every other one (rest.json; none yet = the first is all there is)
      const [f, r] = await Promise.all([getFeed('open.json', force), getFeed('rest.json', force).catch(e => ({ status: e.message }))]);
      if (!f.items) { st.err = f.status === 404 ? 'no feed yet (TRAPP2-ANALYTICS data/review/open.json - written by the Market Wrap once z220 runs)' : f.status === 'unreadable' ? 'feed unreadable' : `feed HTTP ${f.status}`; return st.feed; }
      const have = new Set(f.items.map(x => x && x.id)), rest = (r.items || []).filter(x => x && !have.has(x.id));
      st.short = !r.items && f.counts && f.counts.rest ? { n: f.counts.rest, why: r.status } : null;      // the first file says there are more, and they didn't come
      st.feed = Object.assign({}, f, { items: f.items.concat(rest), held: r.held || null }); st.at = Date.now(); st.err = '';
      apply(st.feed);
    } catch (e) { st.err = 'feed not reachable: ' + e.message; }
    finally { st.busy = false; }
    return st.feed;
  }
  // The fields still open on a card: one you filled stays away for three days, until the audit has read it. Still missing then = it shows again.
  function openFields(it, fixes) {
    const fx = it.ticker && fixes[String(it.ticker).toUpperCase()], from = Date.now() - 3 * 864e5;
    return fx ? it.fields.filter(f => { const x = fx[`${f.stmt}|${f.period}|${f.field}`]; return !x || x.del || !(Date.parse(x.setAt) > from); }) : it.fields;
  }
  function apply(f) {
    const res = resolved(), stored = storedQ(), byId = new Map(rawQ().map(x => [x && x.id, x])), next = new Map(), fixes = (window.FinMerge && window.FinMerge.loadFixes()) || {};
    for (const it of f.items) {
      if (!it || !it.id || !waits(it, res)) continue;
      // z398: one holder with two filings is one question (UA: Prem Watsa, 13D 2026-12-23 and 13G 2025-12-22) - the newest filing asks it, the card keeps the older one's stake
      const twin = next.get(it.id), old = x => ({ form: x.form || '', date: x.date || '', pct: x.pct });
      if (twin && String(twin.date || '') >= String(it.date || '')) { if (twin.date !== it.date || twin.pct !== it.pct) twin.older = (twin.older || []).concat(old(it)); continue; }
      const cur = byId.get(it.id), fields = it.kind === 'missing' && Array.isArray(it.fields) && it.fields.length ? openFields(it, fixes) : null;
      if (fields && !fields.length) continue;
      next.set(it.id, Object.assign({}, it, it.kind === 'holder' ? holderItem(it) : null, fields ? { fields } : null, cur && cur.back ? { back: cur.back } : null, twin ? { older: [old(twin)].concat(twin.older || []) } : null, { type: 'dataCheck', feed: true, queuedAt: (cur && cur.queuedAt) || new Date().toISOString(), feedAt: f.generatedAt }));
    }
    const own = stored.filter(x => x && (next.has(x.id) || (!res[x.id] && !x.feed))).map(x => next.get(x.id) || x), has = new Set(own.map(x => x.id));
    writeQ(own.concat([...next.values()].filter(x => !has.has(x.id))));      // cleared at the source: gone, not "decided"
    refreshHub();
  }

  // ---------------------------------------------------------------- what a bulk fill can take ----
  const ASKED = new Set(['person', 'name', 'holder', 'newticker']);  // z276: questions that need their answer, never a bare '✓ Reviewed'
  // z398: Review's categories (owner 12-30: "its says 1,441 to decide on but only 500 in ALL ... We can add more categories"). Every item that waits,
  // the data checks and the model's own guesses alike, is in exactly one: the first that fits. So the categories add up to All, and All is To decide.
  const CATS = [
    ['miss', 'Missing figures', ['missing']], ['bal', 'Balance sheets', ['identity']], ['late', 'Behind a filing', ['stale']], ['diff', 'Sources differ', ['disagree', 'ratio', 'manual', 'xchk']],
    ['wrap', 'Site checks', ['wrap']], ['bot', 'Bot trades', ['ledger']], ['sym', 'Ticker lists', ['symbols']], ['role', 'Role at the company', ['holder']], ['person', 'One person or two', ['person']], ['name', 'Which is the last name', ['name']], ['news', 'New tickers', ['newticker']],
    ['art', 'News articles', ['news']], ['artfix', 'News fixes', ['newsFix', 'newsRemoved', 'newsReport']], ['edit', 'Edits', ['fieldEdit', 'leadershipEdit']], ['thesis', 'Price calls', ['thesis']], ['post', 'Posts', ['sentiment', 'ticker']], ['other', 'Other', []],
  ];
  const CAT = Object.fromEntries(CATS.flatMap(c => c[2].map(k => [k, c[0]])));
  const catOf = q => CAT[q.type === 'dataCheck' ? q.kind || (q.source === 'Market Wrap' ? 'wrap' : '') : q.type] || 'other';
  const inFilter = q => st.filter === 'all' || catOf(q) === st.filter;
  const some = k => k.toLocaleString('en-US');
  function chips(queue) {                       // on top of everything that waits; a category with nothing in it isn't shown
    const n = {};
    for (const q of queue) n[catOf(q)] = (n[catOf(q)] || 0) + 1;
    const chip = (k, label, c) => `<button class="seg-btn ${st.filter === k ? 'active' : ''}" style="font-size:9.5px" aria-pressed="${st.filter === k}" onclick="DataReview.filter('${k}')">${label} · ${some(c)}</button>`;
    return `<div class="seg-control" id="drv-cats" style="margin:0 0 14px;flex-wrap:wrap">${chip('all', 'All', queue.length)}${CATS.filter(c => n[c[0]] || st.filter === c[0]).map(c => chip(c[0], c[1], n[c[0]] || 0)).join('')}</div>`;
  }
  const sugIdx = q => (q && q.kind === 'missing' ? (q.fields || []) : []).reduce((a, f, i) => (f && f.suggested && num(f.suggested.value) != null ? a.concat(i) : a), []);
  const yahooOk = q => !!(q && q.kind === 'disagree' && q.values && num(q.values.yahoo) != null && q.stmt && q.period && q.field && q.ticker);
  const bulkCounts = list => (list || []).reduce((n, q) => ({ sug: n.sug + sugIdx(q).length, yahoo: n.yahoo + (yahooOk(q) ? 1 : 0) }), { sug: 0, yahoo: 0 });

  // ---------------------------------------------------------------- the cards ----
  function header(q) {
    const s = SEV[q.sev] || SEV.watch;
    const where = q.source === 'Market Wrap' ? `Market Wrap · ${esc(q.area || '')}` : q.source === 'Financials audit' ? 'Financials' : esc(q.source || q.area || 'This browser');
    return `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-family:var(--mono);font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:4px">`
      + `<span style="color:${s.color};font-weight:700">${s.icon} ${s.label}</span>${q.again ? '<span class="drv-again" style="color:var(--amber);font-weight:700">↩ ASKED AGAIN</span>' : ''}<span style="color:var(--ink-faint)">${where}${q.ticker ? ' · ' + esc(q.ticker) : ''}</span>`
      + (q.session ? `<span style="color:var(--ink-faint)">session ${esc(q.session)}</span>` : '') + `</div>`;
  }
  const btn = (label, call, kind) => `<button class="btn ${kind === 'ghost' ? 'btn-ghost' : ''}" style="font-size:10px;${kind === 'pos' ? 'background:var(--pos)' : kind === 'neg' ? 'background:var(--neg)' : ''}" onclick="${call}">${label}</button>`;
  function fieldRows(q) {
    return (q.fields || []).map((f, i) => {
      const per = String(f.stmt || '').endsWith('Quarterly') ? 'quarter' : 'year';
      const sug = f.suggested && num(f.suggested.value) != null ? f.suggested : null;
      return `<div class="drv-field" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:center;padding:6px 0;border-top:1px dashed var(--rule)">
          <div style="font-family:var(--mono);font-size:10.5px;color:var(--ink);min-width:0;overflow-wrap:anywhere">${esc(f.label || f.field)} <span style="color:var(--ink-faint)">· ${esc(String(f.stmt || '').replace('Quarterly', ''))} ${per} ending ${esc(f.period)}</span>
            ${sug ? `<div style="font-size:9.5px;color:var(--ink-dim)">suggested ${esc(fmtV(sug.value))} = ${esc(sug.how)}</div>` : ''}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">
            <input id="${domId(q.id)}-${i}" inputmode="decimal" placeholder="value (e.g. 32.2B)" aria-label="${esc(f.label || f.field)} value" style="width:120px;background:var(--bg);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:10px;padding:4px 6px;border-radius:3px">
            ${sug ? btn('Use suggested', `DataReview.suggested('${idq(q.id)}',${i})`, 'ghost') : ''}
            ${btn('N/A', `DataReview.na('${idq(q.id)}',${i})`, 'ghost')}
          </div></div>`;
    }).join('');
  }
  // z398: a balance sheet that doesn't add up - every part with its source, and a box for the right figure. It is saved like any other fix
  // (finmerge.js; a balance sheet is one instant, so either key fixes the year and the quarter) and the card closes once the sheet balances.
  const PART = { 'Total assets': 'totalAssets', 'Total liabilities': 'totalLiabilities', "Shareholders' equity": 'totalStockholdersEquity', 'Total equity, minority interest included': 'totalEquity', 'Temporary equity': 'temporaryEquity',
    "The filing's own total of liabilities and equity": 'totalLiabilitiesAndStockholdersEquity', 'Current assets': 'totalCurrentAssets' };
  function gapOf(parts) {                       // assets less liabilities, equity and temporary equity, as fin_audit.py adds them -> { gap, pct } or null
    const v = Object.fromEntries(parts.map(p => [PART[p[0]], num(p[1])])), A = v.totalAssets, E = v.totalEquity != null ? v.totalEquity : v.totalStockholdersEquity;
    if (A == null || A <= 0 || v.totalLiabilities == null || E == null) return null;
    const gap = A - v.totalLiabilities - E - (v.temporaryEquity || 0);
    return { gap, pct: Math.abs(gap) / A * 100 };
  }
  function partRows(q) {
    const g = gapOf(q.parts);
    return `<div style="margin:4px 0">${q.parts.map((p, i) => `<div class="drv-field" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:center;padding:6px 0;border-top:1px dashed var(--rule)">
          <div style="font-family:var(--mono);font-size:10.5px;color:var(--ink);min-width:0;overflow-wrap:anywhere">${esc(p[0])} <b>${esc(fmtV(p[1]))}</b><div style="font-size:9.5px;color:var(--ink-faint)">${esc(p[2] || '')}</div></div>
          ${PART[p[0]] ? `<input id="${domId(q.id)}-${i}" inputmode="decimal" placeholder="right figure" aria-label="${esc(p[0])}, the right figure" style="width:120px;background:var(--bg);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:10px;padding:4px 6px;border-radius:3px">` : ''}</div>`).join('')}
      ${g ? `<div style="font-family:var(--mono);font-size:10.5px;color:var(--amber);padding:7px 0 0;border-top:1px solid var(--rule)">Assets less liabilities and equity: ${esc(fmtV(g.gap))} (${g.pct.toFixed(1)}% of assets)</div>` : ''}</div>`;
  }
  function saveParts(id) {
    const q = find(id);
    if (!q || !Array.isArray(q.parts) || !q.period || !window.FinMerge || !owner()) return;
    const parts = q.parts.map(p => p.slice()), typed = [], keys = []; let bad = 0;
    parts.forEach((p, i) => {
      const el = document.getElementById(`${domId(id)}-${i}`), v = PART[p[0]] ? parseVal(el ? el.value : '') : null;
      if (v == null) return;
      if (!isFinite(v)) { bad++; if (el) el.style.borderColor = 'var(--neg)'; return; }
      const key = `balanceQuarterly|${q.period}|${PART[p[0]]}`;
      window.FinMerge.setFix(q.ticker, key, { value: v, note: 'entered in Review' });
      p[1] = v; p[2] = 'yours, entered in Review'; keys.push(key); typed.push(`${p[0]}: ${fmtV(v)}`);
    });
    if (bad) flash(`${bad} value${bad === 1 ? '' : 's'} not understood - use a number like 32.2B or 1,234`, 'error');
    if (!typed.length) { if (!bad) flash('Enter the right figure beside the one that is wrong', 'error'); return; }
    const g = gapOf(parts), w = 'Entered ' + typed.join(' · ');
    if (g && g.pct > 2) {                       // still apart: saved, and the card stays open with what is left
      try { if (window.ReviewLog) window.ReviewLog.part(q, { v: 'chg', a: 'value', w: `${w}. Still ${g.pct.toFixed(1)}% apart`, ref: { fix: keys }, left: 1 }); } catch (e) {}
      const all = rawQ(), cur = all.find(x => x && x.id === id);
      if (cur) { cur.parts = parts; writeQ(all); }
      parts.forEach((p, i) => { const el = document.getElementById(`${domId(id)}-${i}`); if (el) el.value = ''; });
      refreshHub();
      flash(`${q.ticker}: saved, but the sheet is still ${g.pct.toFixed(1)}% apart`, 'error');
      return;
    }
    say(id, 'chg', 'value', w, { fix: keys });
    decide(id);
    flash(`${q.ticker}: saved, and the balance sheet adds up`);
  }
  // z402: what is wrong with the name on the card, and why an answered one is back
  const notice = q => (q.notice ? `<div class="drv-notice" style="border-left:2px solid var(--amber);padding:2px 0 2px 9px;margin:6px 0;font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--ink);overflow-wrap:anywhere">${esc(q.notice)}</div>` : '');
  const nameCode = c => 'last-' + String(c.last || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  const lastIn = c => { const w = String(c.shows || '').split(' '), k = String(c.last || '').split(' ').length, bare = x => x.toLowerCase().replace(/[^a-z]/g, ''); for (let i = w.length - k; i >= 0; i--) if (bare(w.slice(i, i + k).join('')) === bare(c.last)) return w.slice(i, i + k).join(' '); return c.last; };
  function card(q) {
    if (q.kind === 'newticker' && window.NewTickers) return window.NewTickers.card(q);   // z376: newtickers.js
    const s = SEV[q.sev] || SEV.watch;
    const id = idq(q.id), fin = q.ticker && (q.area === 'Financials' || q.kind === 'xchk');
    let body = '', actions = [];
    if (q.kind === 'missing' && (q.fields || []).length) {
      body = fieldRows(q);
      actions.push(btn('Save values', `DataReview.save('${id}')`, 'pos'));
      const nSug = sugIdx(q).length;
      if (nSug > 1) actions.push(btn(`Use all ${nSug} suggested`, `DataReview.suggestedAll('${id}')`, 'ghost'));
    } else if (q.kind === 'identity' && Array.isArray(q.parts) && q.parts.length && q.period) {
      body = partRows(q);
      actions.push(btn('Save figures', `DataReview.saveParts('${id}')`, 'pos'));
    } else if (q.kind === 'person' && Array.isArray(q.names) && q.names.length === 2) {
      // z265: one company's two people who could be one ('J. E. Davis' / 'James E. Davis' at DGX) - asked, not guessed
      body = `<div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin:4px 0">${esc(q.names[0])} <span style="color:var(--ink-faint)">·</span> ${esc(q.names[1])}${q.why ? ` <span style="color:var(--ink-faint);font-size:9.5px">(${esc(q.why)})</span>` : ''}</div>`;
      actions.push(btn('Same person', `DataReview.person('${id}','same')`, 'pos'), btn('Different people', `DataReview.person('${id}','different')`, 'ghost'));
      if (q.bare) actions.push(btn('Not specific enough', `DataReview.person('${id}','vague')`, 'ghost'));        // z402
    } else if (q.kind === 'name' && (q.choices || []).length) {
      // z402: 'Chen Yu' - both words are first names and last names, and no filing settles it. Each button shows the name as it would read.
      actions.push(...q.choices.map(c => btn(`<span style="text-transform:none;letter-spacing:.02em">${esc(c.shows)} <span style="opacity:.75">· last name ${esc(lastIn(c))}</span></span>`, `DataReview.name('${id}','${nameCode(c)}')`)), btn("Can't tell", `DataReview.name('${id}','unsure')`, 'ghost'));
    } else if (q.kind === 'holder' && q.name) {
      return holderCard(q, s);
    } else if (q.kind === 'manual' && q.values && num(q.values.manual) != null && q.fixKey && q.ticker) {
      // z266 (§1r entry 45): a value you entered differs from the SEC filing - the page keeps yours until you decide
      body = `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin:4px 0">yours ${esc(fmtV(q.values.manual))} · SEC ${esc(fmtV(q.values.sec))}${num(q.values.yahoo) != null ? ' · Yahoo ' + esc(fmtV(q.values.yahoo)) : ''}</div>`;
      actions.push(btn('Keep mine', `DataReview.done('${id}')`, 'pos'), btn("Use the SEC's", `DataReview.useSec('${id}')`, 'ghost'));
    } else if (q.kind === 'symbols' && Array.isArray(q.lines) && q.lines.length) {
      // z268: one book's tickers.txt lines no book prices (or whose symbol now means another company) - why, the source, the line to write
      body = `<div style="margin:4px 0">${q.lines.map(symLine).join('')}</div>`;
      actions.push(btn('Copy the list', `DataReview.copyList('${id}')`, 'ghost'));
    } else if (q.kind === 'disagree' && q.values && num(q.values.yahoo) != null) {
      body = `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin:4px 0">SEC ${esc(fmtV(q.values.sec))} · Yahoo ${esc(fmtV(q.values.yahoo))}</div>`;
      actions.push(btn('Keep the SEC figure', `DataReview.done('${id}')`, 'pos'), btn("Use Yahoo's", `DataReview.useYahoo('${id}')`, 'ghost'));
    }
    if (fin) actions.push(btn('Open financials', `DataReview.open('${id}')`, 'ghost'));
    if (q.source === 'Market Wrap') actions.push(btn('Open in Market Wrap', `DataReview.wrap()`, 'ghost'));
    if (!ASKED.has(q.kind) && !actions.some(a => a.includes('DataReview.done'))) actions.push(btn('✓ Reviewed', `DataReview.done('${id}')`, actions.some(a => /save(Parts)?\('/.test(a)) ? 'ghost' : 'pos'));
    return `<div class="company-card drv-card" style="border-left:3px solid ${s.color};margin:0 0 10px" data-rev="${esc(q.id)}">
      ${header(q)}
      <div style="font-family:var(--mono);font-size:12px;color:var(--ink);margin-bottom:4px;overflow-wrap:anywhere">${esc(q.label || 'Data check')}</div>
      ${notice(q)}
      ${q.detail ? `<div style="font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-faint);margin-bottom:6px;overflow-wrap:anywhere">${esc(q.detail)}</div>` : ''}
      ${q.fix ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--amber);margin-bottom:6px;overflow-wrap:anywhere">Fix: ${esc(q.fix)}</div>` : ''}
      ${body}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${actions.join('')}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- z370: the holder card and its role ----
  const owner = () => typeof isOwnerDevice !== 'function' || isOwnerDevice() === true;     // the site's own check (app.js)
  // z396: the list as the card shows it (people_review.py has the same names). true: an office, counts while current · false: a tie or a
  // stake, never an office by itself · null: you say which. A second word is the label where the short title needs one.
  const ROLE_LIST = [
    ['The board', true, ['Chairman', 'Executive chairman', 'Vice chairman', 'Lead independent director', 'Director']],
    ['Chief officers', true, ['CEO', 'Co-CEO', 'CFO', 'COO', ['CTO', 'CTO (technology)'], ['CIO', 'CIO (information)'], 'Chief accounting officer', 'Chief administrative officer',
      'Chief commercial officer', 'Chief compliance officer', 'Chief human resources officer', 'Chief investment officer', 'Chief legal officer', 'Chief marketing officer',
      'Chief medical officer', 'Chief product officer', 'Chief revenue officer', 'Chief risk officer', 'Chief scientific officer', 'Chief strategy officer']],
    ['Executives', true, ['President', 'Executive vice president', 'Senior vice president', 'General counsel', 'Treasurer', 'Secretary', 'Chief of staff', 'Officer or director']],
    ['Ties to the company', false, ['Founder', 'Family member', 'Controlling holder']],
  ];
  const ROLES = Object.fromEntries(ROLE_LIST.flatMap(([, counts, l]) => l.map(r => [Array.isArray(r) ? r[0] : r, counts])));
  ROLES.Founder = null;                         // a founder may run the company or only own it: the card asks
  const askRole = (name, T) => `Does ${name || 'this holder'} have a role at ${T || 'the company'}, and what is it?`;     // = reviewlog.js's
  const PRIVATE_HOSTS = /(?:^|\.)(?:docs\.google\.com|drive\.google\.com|mail\.google\.com|sheets\.google\.com|calendar\.google\.com|photos\.google\.com|outlook\.[a-z.]+|sharepoint\.com|onedrive\.live\.com|1drv\.ms|dropbox\.com|box\.com|icloud\.com|notion\.(?:so|site)|slack\.com|discord\.(?:com|gg)|claude\.ai|chatgpt\.com|supabase\.(?:co|com)|local|localhost|internal|lan|home|corp|test|example|invalid)$/i;
  const today = () => new Date().toISOString().slice(0, 10);
  const ended = to => !!to && (to + '-12-31'.slice(to.length - 4)) < today();               // '2018' ends with the year
  function publicDay(v) {                       // '1997' · '1997-03' · '1997-03-04', a real day from 1850 on, or ''
    const t = String(v == null ? '' : v).trim();
    if (!/^\d{4}(-\d{2}){0,2}$/.test(t)) return '';
    const full = (t + '-01-01').slice(0, 10), d = new Date(full + 'T00:00:00Z'), y = +t.slice(0, 4);
    return isFinite(d) && d.toISOString().slice(0, 10) === full && y >= 1850 && y <= new Date().getUTCFullYear() + 20 ? t : '';
  }
  function publicLink(v) {                      // an https page on a public site, without its query and fragment, or ''
    const t = String(v == null ? '' : v).trim();
    if (!t || t.length > 300 || !/^https:\/\/[!-~]+$/.test(t) || /["'<>\\`{}|^]/.test(t)) return '';
    let u; try { u = new URL(t); } catch (e) { return ''; }
    const host = u.hostname.replace(/\.$/, '');
    if (u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host) || PRIVATE_HOSTS.test(host)) return '';
    return `https://${host}${u.pathname || '/'}`;
  }
  function publicTitle(v) {                     // a role that reads as one: from the list, or letters only, up to 60 characters
    const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return Object.prototype.hasOwnProperty.call(ROLES, t) || (t.length <= 60 && /^\p{L}[\p{L} .,&'’()/-]*$/u.test(t) && !/(?:www\.|\.(?:com|org|net|io|gov)\b|\/{2})/i.test(t)) ? t : '';
  }
  const BLANK = { role: '', own: '', status: '', from: '', to: '', source: '', note: '', counts: '' };
  const draft = id => (st.roles[id] = st.roles[id] || Object.assign({}, BLANK));
  const typed = id => st.roles[id] || BLANK;    // to draw a card: nothing is kept for one you never touched
  const roleOf = d => (d.role === 'own' ? d.own.replace(/\s+/g, ' ').trim() : d.role);
  function counted(d) {                         // does the stake count with this role? true · false · null: you still have to say
    if (d.status === 'former' || ended(publicDay(d.to))) return false;
    const r = ROLES[roleOf(d)];
    return r === true || r === false ? r : d.counts === 'yes' ? true : d.counts === 'no' ? false : null;
  }
  function holderItem(it) {                     // a feed built before z370 divided Televisa's shares by its ADSs: 15,099.6 %
    if (num(it.pct) == null || (it.pct >= 0 && it.pct <= 100)) return null;
    const f = /\((13[DG] [\d-]+)/.exec(it.label || '');
    return { pct: null, label: `${askRole(it.name, it.ticker)}${f ? ` (${f[1]}, stake not known)` : ''}` };
  }
  const points = p => (p >= 5 ? 6 : p >= 1 ? 3 : 0);
  function effect(q, yes) {                     // what the answer does to the management score, in one sentence
    const T = q.ticker || 'the company', p = num(q.pct), now = num(q.counted), stays = `${T}'s management score stays as it is`;
    if (!yes) return `The stake isn't counted, so ${stays}.`;
    if (p == null || p > 100) return `The size of the stake isn't known, so ${stays}.`;
    const held = `The ${p.toFixed(1)}% counts as held by ${T}'s own officers and directors`;
    if (now == null) return `${held}: +3 in ${T}'s management score from 1%, +6 from 5%.`;
    const add = points(now + p) - points(now);
    return add ? `${held}. That adds ${add} points to ${T}'s management score.` : `${held}, but ${stays}: ${points(now) ? 'it already has these points' : 'the total is under 1%'}.`;
  }
  function publicLine(d) {                      // exactly what people_review.py will write to the public file
    const t = publicTitle(roleOf(d)), src = publicLink(d.source), out = [], kept = [];
    const status = ended(publicDay(d.to)) ? 'former' : d.status;
    if (t) out.push(t + (status ? ` (${status})` : ''), d.from && publicDay(d.from) ? `from ${d.from.trim()}` : '', d.to && publicDay(d.to) ? `to ${d.to.trim()}` : '', src ? `the link to ${src.slice(8).split('/')[0].replace(/^www\./, '')}` : '');
    if (roleOf(d) && !t) kept.push('the role (a public one has letters only, up to 60)');
    if (d.source.trim() && !(t && src)) kept.push(t ? "the link (it isn't a public https page)" : 'the link');
    if (d.note.trim()) kept.push('your note');
    const pub = out.filter(Boolean);
    return (pub.length ? `Public in the leadership list, as entered by Collin: ${pub.join(', ')}.` : roleOf(d) ? 'Nothing about the role becomes public.' : '') + (kept.length ? ` Only you see ${kept.join(' and ')}.` : '');
  }
  const FIELD = 'background:var(--bg);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:11px;padding:7px 8px;border-radius:3px;box-sizing:border-box;min-width:0;width:100%';
  const pick = (d, r) => { const v = Array.isArray(r) ? r[0] : r; return `<option value="${esc(v)}"${d.role === v ? ' selected' : ''}>${esc(Array.isArray(r) ? r[1] : r)}</option>`; };
  function roleForm(q) {                        // z396: the role is the question, so it is always on the card; the rest opens once one is picked
    const id = idq(q.id), dom = domId(q.id), d = typed(q.id), T = q.ticker || 'the company';
    const lab = (t, inner, basis) => `<label style="display:block;flex:1 1 ${basis}px;min-width:0;font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)">${t}<span style="display:block;margin-top:3px">${inner}</span></label>`;
    const inp = (k, ph, extra) => `<input id="${dom}-${k}" value="${esc(d[k])}" placeholder="${esc(ph)}" autocomplete="off" ${extra || ''} style="${FIELD}" oninput="DataReview.role('${id}','${k}',this.value)">`;
    const seg = (k, v, t) => `<button type="button" class="seg-btn ${d[k] === v ? 'active' : ''}" aria-pressed="${d[k] === v}" style="font-size:10.5px;padding:7px 11px" onclick="DataReview.role('${id}','${k}','${d[k] === v ? '' : v}')">${t}</button>`;
    const group = (t, inner) => `<div style="flex:0 1 auto;font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)" role="group" aria-label="${esc(t)}"><div>${t}</div><div class="seg-control" style="margin-top:3px">${inner}</div></div>`;
    const ask = !!roleOf(d) && ROLES[roleOf(d)] == null && d.status !== 'former' && !ended(publicDay(d.to));
    const role = lab(`Role at ${esc(T)}`, `<select id="${dom}-role" style="${FIELD}" onchange="DataReview.role('${id}','role',this.value)"><option value="">Pick the role</option>${ROLE_LIST.map(([g, , l]) => `<optgroup label="${esc(g)}">${l.map(r => pick(d, r)).join('')}</optgroup>`).join('')}<option value="own"${d.role === 'own' ? ' selected' : ''}>In your own words</option></select>`, 190);
    const box = inner => `<div class="drv-role" style="border-top:1px dashed var(--rule);margin-top:10px;padding-top:10px;max-width:760px">${inner}</div>`;
    if (!d.role) return box(`<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">${role}
        <div style="display:flex;gap:6px;flex-wrap:wrap">${btn('Yes, role not known', `DataReview.holder('${id}','yes')`, 'pos')}${btn('No role', `DataReview.holder('${id}','no')`, 'ghost')}</div></div>`);
    return box(`<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start">
        ${role}
        ${d.role === 'own' ? lab('Your words', inp('own', 'e.g. Senior adviser', 'maxlength="60"'), 190) : ''}
        ${group('Now or before', seg('status', 'current', 'Current') + seg('status', 'former', 'Former'))}
        ${ask ? group('Helps run it, or on the board now?', seg('counts', 'yes', 'Yes') + seg('counts', 'no', 'No')) : ''}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px">
        ${lab('From', inp('from', '1997 or 1997-03-04', 'inputmode="numeric" maxlength="10"'), 130)}
        ${lab('To', inp('to', 'empty if not over', 'inputmode="numeric" maxlength="10"'), 130)}
        ${lab('Source link', inp('source', 'https://', 'inputmode="url" maxlength="300"'), 220)}
      </div>
      <div style="display:flex;margin-top:10px">${lab('Note, only for you', inp('note', 'anything worth keeping', 'maxlength="240"'), 220)}</div>
      <div id="${dom}-says" aria-live="polite" style="font-family:var(--mono);font-size:10.5px;line-height:1.6;color:var(--ink-dim);margin-top:10px;overflow-wrap:anywhere">${roleSays(q)}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">${btn(saveWord(q), `DataReview.saveRole('${id}')`, 'pos').replace('<button ', `<button id="${dom}-save" `)}${btn('Cancel', `DataReview.openRole('${id}',false)`, 'ghost')}</div>`);
  }
  const saveWord = q => (counted(typed(q.id)) === false ? 'Save, not counted' : 'Save the role');
  function roleSays(q) {                        // under the fields: what is missing or wrong, else what saving does and what becomes public
    const d = typed(q.id), c = counted(d);
    if (d.err) return `<span style="color:var(--red, var(--neg))">${esc(d.err)}</span>`;
    if (!roleOf(d)) return 'Write the role. Cancel brings back Yes and No.';
    const why = c === false && (d.status === 'former' || ended(publicDay(d.to))) ? "A former role doesn't count. " : c === false && ROLES[roleOf(d)] === false ? `${roleOf(d)} isn't an office at the company. ` : '';
    return `<b style="color:var(--ink)">${c == null ? 'Say whether this person helps run the company or sits on its board now.' : esc(why + effect(q, c))}</b><br>${esc(publicLine(d))}`;
  }
  function holderCard(q, s) {
    // z276: an individual's 13D / 13G stake no officer / director on file matches - asked, not guessed (Yes counts it as ownership held).
    // z396: the question is the role. Once one is picked, its own Save is the one answer on the card: a plain Yes beside it would drop what was typed.
    const id = idq(q.id), T = q.ticker || 'the company', p = num(q.pct) != null && q.pct <= 100 ? q.pct : null, mine = owner();
    const stake = p == null ? 'stake not known' : q.basis === 'filing' ? `${p.toFixed(1)}% of ${T}, as the filing states it` : `${p.toFixed(1)}% of ${T}${num(q.filed) != null && q.filed > p * 1.25 ? ` (the filing says ${q.filed.toFixed(1)}%, of one class of shares)` : ''}`;
    const link = q.cik && q.acc ? `https://www.sec.gov/Archives/edgar/data/${encodeURIComponent(q.cik)}/${encodeURIComponent(String(q.acc).replace(/-/g, ''))}/${encodeURIComponent(q.acc)}-index.htm` : '';
    const who = l => (l || []).map(o => `${esc(o[0])}, ${esc(o[1])}${o[3] ? ` <span style="color:var(--ink-faint)">(${esc(o[2] || '')} ${esc(o[3])})</span>` : ''}`).join(' · ');
    const line = (t, h) => (h ? `<div style="margin-top:3px"><span style="color:var(--ink-faint)">${t}:</span> ${h}</div>` : '');
    const known = q.cik || q.officers || q.others;                                          // a feed from before z370 has none of these
    const help = known ? `<div class="drv-help" style="font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-dim);margin:6px 0;overflow-wrap:anywhere">
        ${line('Filing', link ? `<a href="${esc(link)}" target="_blank" rel="noopener" style="color:var(--amber)">${esc(q.form || '13D / 13G')} of ${esc(q.date || '')}</a>${q.form === '13D' ? ' (its Item 2 gives the job this person states)' : ''}` : '')}
        ${line(`Running ${esc(T)}, by its filings`, who(q.officers) || 'no officer on file')}
        ${line('Same surname on file', who(q.same))}
        ${line('Other people with a stake', (q.others || []).map(o => `${esc(o[0])}${num(o[1]) ? ` ${esc(o[1].toFixed(1))}%` : ''}`).join(' · '))}</div>` : '';
    const say = typed(q.id).role ? '' : `<div style="font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-dim);margin-bottom:6px;overflow-wrap:anywhere">No officer or director on file has ${q.fits ? 'exactly ' : ''}this name. With a role now: ${esc(effect(q, true).replace(/^./, c => c.toLowerCase()))} No role, or only a former one: never counted. You're asked once.</div>`;
    return `<div class="company-card drv-card" style="border-left:3px solid ${s.color};margin:0 0 10px" data-rev="${esc(q.id)}">
      ${header(q)}
      <div style="font-family:var(--mono);font-size:12px;color:var(--ink);margin-bottom:4px;overflow-wrap:anywhere">${esc(askRole(q.name, T))}</div>
      <div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin:4px 0;overflow-wrap:anywhere">${esc(q.name)} <span style="color:var(--ink-faint)">·</span> ${esc(stake)}</div>
      ${notice(q)}${help}${say}${mine ? roleForm(q) : ''}</div>`;
  }
  function openRole(id, on) {                    // Cancel: what was typed goes, Yes and No are back
    if (!find(id) || !owner()) return;
    if (on) draft(id); else delete st.roles[id];
    refreshHub();
  }
  function role(id, k, v) {                     // one field typed or picked; a pick redraws the card, typing only the lines under it
    const q = find(id);
    if (!q || !(k in BLANK)) return;
    const d = draft(id), c = counted(d);
    d[k] = String(v == null ? '' : v); d.err = '';
    if (k === 'role') d.counts = '';
    if (['role', 'status', 'counts'].includes(k) || counted(d) !== c) { refreshHub(); const el = document.getElementById(`${domId(id)}-${k}`); if (el && el.focus) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} } return; }
    const says = document.getElementById(domId(id) + '-says'), save = document.getElementById(domId(id) + '-save');
    if (says) says.innerHTML = roleSays(q);
    if (save) save.textContent = saveWord(q);
  }
  function roleError(d) {                       // what stops the save, in words, or ''
    if (!roleOf(d)) return d.role === 'own' ? 'Write the role, or pick one from the list.' : 'Pick the role first. Without one, Yes or No is enough.';
    for (const [k, n] of [['from', 'From'], ['to', 'To']]) if (d[k].trim() && !publicDay(d[k])) return `${n} needs a year (1997), a month (1997-03) or a day (1997-03-04).`;
    const a = publicDay(d.from), b = publicDay(d.to), m = Math.min(a.length, b.length);
    if (a && b && a.slice(0, m) > b.slice(0, m)) return 'From is after To.';
    if (d.status === 'current' && ended(b)) return "To has passed, so the role can't be current. Pick Former or clear To.";
    if (d.source.trim() && !/^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/.test(d.source.trim())) return 'The source link has to start with https://';
    if (counted(d) == null) return 'Say whether this person helps run the company or sits on its board now: Yes or No.';
    if (!window.ReviewLog) return "The role can't be saved on this page yet. Reload it, or answer with Yes or No.";
    return '';
  }
  function saveRole(id) {
    const q = find(id);
    if (!q || q.kind !== 'holder' || !owner()) return;
    const d = draft(id);
    d.err = roleError(d);
    if (d.err) { refreshHub(); return; }
    const more = { role: roleOf(d), status: ended(publicDay(d.to)) ? 'former' : d.status, from: d.from.trim(), to: d.to.trim(), source: d.source.trim(), note: d.note.trim() };
    delete st.roles[id];
    holder(id, counted(d) ? 'yes' : 'no', more);
  }
  const SYM_TAG = { renamed: 'renamed', merged: 'merged', acquired: 'acquired', delisted: 'delisted', reassigned: 'another company',
    form: 'form', elsewhere: 'elsewhere', expired: 'expired', 'data-miss': 'no price', unknown: 'no record' };
  function symLine(x) {                         // z268: line 161 · BK - renamed: why … → change the line to BNY
    const bad = x.status === 'reassigned';
    const src = x.source && /^https:\/\//.test(x.source) ? ` <a href="${esc(x.source)}" target="_blank" rel="noopener" style="color:var(--amber)">source</a>` : '';
    return `<div style="padding:5px 0;border-top:1px dashed var(--rule);font-family:var(--mono);font-size:10px;line-height:1.5;overflow-wrap:anywhere">
        <span style="color:var(--ink)">line ${esc(x.line)} · <b>${esc(x.listed || x.symbol)}</b></span>
        <span style="color:${bad ? 'var(--amber)' : 'var(--ink-faint)'};text-transform:uppercase;font-size:8.5px;letter-spacing:.05em"> ${esc(SYM_TAG[x.status] || x.status)}</span>
        <div style="color:var(--ink-faint)">${esc(x.why)}${src}</div>
        <div style="color:var(--ink-dim)">→ ${esc(x.suggest)}</div></div>`;
  }
  function section(items) {
    if (!st.feed && !st.busy && Date.now() - st.at > 60000) { st.at = Date.now(); sync(false); }
    const list = (items || []).slice().sort((a, b) => (ORDER[a.sev] ?? 9) - (ORDER[b.sev] ?? 9) || (b.again ? 1 : 0) - (a.again ? 1 : 0) || (b.mcap || 0) - (a.mcap || 0));
    const shown = list.filter(inFilter), sev = {};
    shown.forEach(q => { sev[q.sev] = (sev[q.sev] || 0) + 1; });
    const page = shown.slice(0, st.limit);
    const bulk = bulkCounts(shown.filter(q => !q.back));                    // z398: what you put back is answered one by one, never by a bulk press
    const nDone = shown.filter(q => !ASKED.has(q.kind) && !q.back).length;           // z265 / z276: a question needs its answer, not 'reviewed'
    const f = st.feed;
    if (!f && !st.err && !st.busy && owner()) sync(false);                  // z393: opened before the first read, so read now; it draws again when done
    const meta = f ? `feed built ${esc(new Date(f.generatedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} ET${f.counts && f.counts.reviewed ? ' · ' + f.counts.reviewed + ' already reviewed' : ''}${st.short ? ` · <span style="color:var(--neg)">${st.short.n} more cards are in a second file that didn't load (${esc(st.short.why)}), so press Re-read</span>` : ''}` : esc(st.err || 'reading the feed…');
    return `<div style="margin-bottom:20px" id="drv-section">
      <div class="regime-section-title" style="padding-left:0;padding-right:0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>${st.filter === 'all' ? 'DATA CHECKS' : esc((CATS.find(c => c[0] === st.filter) || [])[1] || '').toUpperCase()} · ${some(shown.length)}${sev.error ? ` · <span style="color:var(--red, var(--neg))">${sev.error} error</span>` : ''}${sev.stale ? ` · <span style="color:var(--amber)">${sev.stale} stale</span>` : ''}</span>
        <span style="display:flex;gap:6px;flex-wrap:wrap">
          ${btn('↻ Re-read', 'DataReview.sync(true)', 'ghost')}
          ${bulk.sug ? btn(`Use all suggested · ${bulk.sug}`, 'DataReview.suggestedShown()', 'ghost') : ''}
          ${bulk.yahoo ? btn(`Use all Yahoo · ${bulk.yahoo}`, 'DataReview.useYahooShown()', 'ghost') : ''}
          ${st.filter === 'news' && window.NewTickers ? window.NewTickers.bulkButtons() : ''}
          ${nDone ? btn(`✓ Mark these ${some(nDone)} data checks reviewed`, 'DataReview.doneShown()', 'ghost') : ''}
        </span>
      </div>
      <div class="gt-section-sub">What the Market Wrap and the financial statements audit found that a person should look at - missing figures, statements behind the latest 10-Q / 10-K, sources that disagree, inputs past their schedule. Enter a value from the filing or mark it not applicable: it rides in XTRAPP and every page and pipeline uses it. ${meta}</div>
      ${shown.length ? '' : `<div class="company-card"><div style="font-family:var(--mono);font-size:11px;color:var(--ink-faint);padding:10px">${f ? 'No open data checks.' : st.err ? 'The cards could not be read.' : 'Reading the cards…'}</div></div>`}
      ${window.NewTickers ? window.NewTickers.toAdd() : ''}
      ${page.map(card).join('')}
      ${shown.length > page.length ? `<div style="text-align:center;display:flex;gap:6px;justify-content:center;flex-wrap:wrap">${btn(`Show ${Math.min(20, shown.length - page.length)} more of ${some(shown.length - page.length)}`, 'DataReview.more()', 'ghost')}${btn(`Show all ${some(shown.length)}`, 'DataReview.allD()', 'ghost')}</div>` : page.length > 20 ? `<div style="text-align:center">${btn('Show the first 20', 'DataReview.lessD()', 'ghost')}</div>` : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- the decisions ----
  const find = id => rawQ().find(x => x && x.id === id);
  const say = (id, v, a, w, ref, more) => { try { if (window.ReviewLog) window.ReviewLog.say(id, { v, a, w, ref, more }); } catch (e) {} };   // z369; z370: more
  const bulk = on => { try { if (window.ReviewLog) window.ReviewLog.bulk(on); } catch (e) {} };
  function decide(id) {                         // the hub's own resolve path: reviewResolved -> XTRAPP (each caller says its answer first)
    if (typeof reviewDismiss === 'function') reviewDismiss(id, 'said');
    else { writeQ(rawQ().filter(x => x && x.id !== id)); refreshHub(); }
  }
  function flash(msg, kind) { try { if (typeof flashStatus === 'function') flashStatus(msg, kind || 'success'); } catch (e) {} }
  function fixKey(f) { return `${f.stmt}|${f.period}|${f.field}`; }
  const named = f => `${f.label || f.field}, ${String(f.stmt || '').endsWith('Quarterly') ? 'quarter' : 'year'} ending ${f.period}`;
  function afterFix(q, handled, v, a, w) {      // z369: v, a, w = the answer, for Review's history
    const left = (q.fields || []).filter((_, i) => !handled.has(i)), took = (q.fields || []).filter((_, i) => handled.has(i));
    const ref = { fix: took.map(fixKey) };
    if (!left.length) { say(q.id, v, a, w, ref); decide(q.id); return; }
    try { if (window.ReviewLog) window.ReviewLog.part(Object.assign({}, q, { fields: took }), { v, a, w, ref, left: left.length }); } catch (e) {}
    const all = rawQ(), cur = all.find(x => x && x.id === q.id);
    if (cur) { cur.fields = left; writeQ(all); }
    refreshHub();
  }
  function save(id) {
    const q = find(id);
    if (!q || !window.FinMerge) return;
    const handled = new Set(), typed = []; let bad = 0;
    (q.fields || []).forEach((f, i) => {
      const el = document.getElementById(`${domId(id)}-${i}`);
      const v = parseVal(el ? el.value : '');
      if (v == null) return;
      if (!isFinite(v)) { bad++; if (el) el.style.borderColor = 'var(--neg)'; return; }
      window.FinMerge.setFix(q.ticker, fixKey(f), { value: v, note: 'entered in Review' });
      handled.add(i); typed.push(`${named(f)}: ${fmtV(v)}`);
    });
    if (bad) flash(`${bad} value${bad === 1 ? '' : 's'} not understood - use a number like 32.2B, 1,234 or 4.90`, 'error');
    if (handled.size) { flash(`${q.ticker}: ${handled.size} value${handled.size === 1 ? '' : 's'} saved - XTRAPP syncs them; the page, the audit and the wrap read them`); afterFix(q, handled, 'chg', 'value', 'Entered ' + typed.join(' · ')); }
    else if (!bad) flash('Enter a value, use the suggested one, or mark the field N/A', 'error');
  }
  function suggested(id, i) {
    const q = find(id), f = q && (q.fields || [])[i];
    if (!f || !f.suggested || num(f.suggested.value) == null || !window.FinMerge) return;
    window.FinMerge.setFix(q.ticker, fixKey(f), { value: f.suggested.value, note: 'suggested: ' + (f.suggested.how || '') });
    flash(`${q.ticker}: ${f.label || f.field} = ${fmtV(f.suggested.value)} (suggested) saved`);
    afterFix(q, new Set([i]), 'yes', 'suggested', `Used the suggested value. ${named(f)}: ${fmtV(f.suggested.value)}`);
  }
  function na(id, i) {
    const q = find(id), f = q && (q.fields || [])[i];
    if (!f || !window.FinMerge) return;
    window.FinMerge.setFix(q.ticker, fixKey(f), { na: true, note: 'not applicable (your review)' });
    flash(`${q.ticker}: ${f.label || f.field} marked not applicable`);
    afterFix(q, new Set([i]), 'no', 'na', `Marked not applicable: ${named(f)}`);
  }
  function useYahoo(id) {
    const q = find(id);
    if (!q || !q.values || num(q.values.yahoo) == null || !window.FinMerge || !q.stmt || !q.period || !q.field) return;
    window.FinMerge.setFix(q.ticker, `${q.stmt}|${q.period}|${q.field}`, { value: q.values.yahoo, note: "Yahoo's figure over the SEC's (your review)" });
    flash(`${q.ticker}: Yahoo's ${q.field} used`);
    sayYahoo(q);
    decide(id);
  }
  function sayYahoo(q) { say(q.id, 'chg', 'yahoo', `Used Yahoo's ${fmtV(q.values.yahoo)} in place of the SEC's ${fmtV(q.values.sec)}`, { fix: [`${q.stmt}|${q.period}|${q.field}`] }); }
  // z225 bulk fill: the one-field logic, applied to every field / card that has the value - never a blank
  function fillSuggested(q) {                   // -> number of fields filled on this card
    const idx = sugIdx(q);
    if (!idx.length || !window.FinMerge) return 0;
    idx.forEach(i => { const f = q.fields[i]; window.FinMerge.setFix(q.ticker, fixKey(f), { value: f.suggested.value, note: 'suggested: ' + (f.suggested.how || ''), bulk: true }); });
    afterFix(q, new Set(idx), 'yes', 'suggested', `Used the suggested value${idx.length === 1 ? '' : 's'}. ${idx.map(i => `${named(q.fields[i])}: ${fmtV(q.fields[i].suggested.value)}`).join(' · ')}`);   // a card with fields still open stays in Review with just those
    return idx.length;
  }
  function suggestedAll(id) {
    const q = find(id);
    const n = fillSuggested(q);
    if (n) flash(`${q.ticker}: ${n} suggested value${n === 1 ? '' : 's'} saved${(q.fields || []).length > n ? ` - ${(q.fields || []).length - n} without a suggestion still open` : ''}`);
  }
  const shownQ = () => { const res = resolved(); return rawQ().filter(q => q && q.type === 'dataCheck' && !res[q.id] && !q.back && inFilter(q)); };
  async function suggestedShown() {
    const cards = shownQ().filter(q => sugIdx(q).length);
    const total = cards.reduce((s, q) => s + sugIdx(q).length, 0);
    if (!total || !window.FinMerge) return;
    const ok = typeof appConfirm === 'function' ? await appConfirm(`Use the suggested value for ${total} field${total === 1 ? '' : 's'} on ${cards.length} card${cards.length === 1 ? '' : 's'}? Each is saved as a fix (it rides in XTRAPP to every device). Fields without a suggestion stay open.`) : true;
    if (!ok) return;
    let n = 0;
    bulk(true);
    cards.forEach(q => { n += fillSuggested(find(q.id)); });
    bulk(false);
    refreshHub();
    flash(`${n} suggested value${n === 1 ? '' : 's'} saved across ${cards.length} card${cards.length === 1 ? '' : 's'}`);
  }
  async function useYahooShown() {
    const cards = shownQ().filter(yahooOk);
    if (!cards.length || !window.FinMerge) return;
    const ok = typeof appConfirm === 'function' ? await appConfirm(`Use Yahoo's figure over the SEC's on ${cards.length} card${cards.length === 1 ? '' : 's'}? Each is saved as a fix (it rides in XTRAPP to every device).`) : true;
    if (!ok) return;
    bulk(true);
    cards.forEach(q => {
      window.FinMerge.setFix(q.ticker, `${q.stmt}|${q.period}|${q.field}`, { value: q.values.yahoo, note: "Yahoo's figure over the SEC's (your review)", bulk: true });
      sayYahoo(q);
      decide(q.id);
    });
    bulk(false);
    refreshHub();
    flash(`Yahoo's figure used on ${cards.length} card${cards.length === 1 ? '' : 's'}`);
  }
  function done(id) {                           // z369: 'Keep mine' and 'Keep the SEC figure' press this too - the value in place stands
    const q = find(id), v = (q && q.values) || {};
    if (q && q.kind === 'manual' && num(v.manual) != null) say(id, 'yes', 'keep', `Kept yours, ${fmtV(v.manual)}`);
    else if (q && q.kind === 'disagree' && num(v.yahoo) != null) say(id, 'yes', 'keep', `Kept the SEC figure, ${fmtV(v.sec)}`);
    else say(id, 'seen', 'reviewed', 'Marked reviewed');
    decide(id);
  }
  function listText(q) {                        // z268: the card as plain text - what to change in data/tickers.txt
    return [`${q.book || ''} data/tickers.txt - ${q.lines.length} line${q.lines.length === 1 ? '' : 's'} (Valuatio symbol registry, ${String(q.asOf || '').slice(0, 10)})`]
      .concat(q.lines.map(x => `line ${x.line}: ${x.listed || x.symbol} - ${x.suggest}. ${x.why}${x.source ? ' [' + x.source + ']' : ''}`)).join('\n');
  }
  function copyList(id) {
    const q = find(id);
    if (!q || !Array.isArray(q.lines)) return '';
    const txt = listText(q);
    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => flash(`${q.book}: ${q.lines.length} lines copied`), () => flash('Copy failed - the browser refused the clipboard', 'error'));
    } catch (e) {}
    return txt;
  }
  function useSec(id) {                         // z266: your value leaves the page (the SEC's shows); the audit keeps it in its history
    const q = find(id);
    if (!q || !q.fixKey || !q.ticker || !window.FinMerge) return;
    window.FinMerge.clearFix(q.ticker, q.fixKey);
    say(id, 'chg', 'sec', `Used the SEC's ${fmtV((q.values || {}).sec)} in place of yours`);
    decide(id);
    flash(`${q.ticker}: the SEC's figure is used - your value stays in the history (data/fin/manual_values.json)`);
  }
  function holder(id, ans, more) {              // z276: reviewResolved[id + '#yes' | '#no'] beside the decision - pipeline/people_review.py records it
    if ((ans !== 'yes' && ans !== 'no') || !owner()) return;                                // z370: the owner's device only
    try {
      if (typeof loadReviewResolved === 'function' && typeof saveReviewResolved === 'function') {
        const m = loadReviewResolved();
        m[`${id}#${ans}`] = new Date().toISOString();
        saveReviewResolved(m);
      }
    } catch (e) {}
    say(id, ans === 'yes' ? 'yes' : 'no', ans, ans === 'yes' ? 'Has a role' : more ? 'Not counted in the score' : 'No role', null, more);     // z396: the words; the codes stay
    delete st.roles[id];
    decide(id);
    if (more) { flash(`${more.role} saved${ans === 'yes' ? ', and the stake counts in the management score' : ', not counted in the management score'}. The leadership list and the score take it at the next SEC run (07:05 / 18:10 ET)`); return; }
    flash(ans === 'yes' ? 'Has a role - the stake counts in the management score from the next SEC run (07:05 / 18:10 ET)' : 'No role - never counted, not asked again');
  }
  // the answer beside the decision, reviewResolved[id + '#' + its code]; a card that was asked again leaves its old answer to Review's history
  function put(id, code) {
    try {
      if (typeof loadReviewResolved !== 'function' || typeof saveReviewResolved !== 'function') return;
      const m = loadReviewResolved(), q = find(id);
      if (q && q.again) for (const k of Object.keys(m)) if (k === id || k.startsWith(id + '#')) delete m[k];
      m[`${id}#${code}`] = new Date().toISOString();
      saveReviewResolved(m);
    } catch (e) {}
  }
  const PERSON = { same: ['yes', 'Same person', 'Same person - merged in the SEC leadership at the next SEC run (07:05 / 18:10 ET)'],
    different: ['no', 'Different people', 'Different people - kept apart, not asked again'],
    vague: ['vague', 'Not specific enough', 'Not specific enough - the name stays with the one person it fits, marked as assumed'] };        // z402
  function person(id, ans) {                    // z265: the answer rides in XTRAPP beside the decision
    if (!Object.prototype.hasOwnProperty.call(PERSON, ans)) return;
    const [v, w, told] = PERSON[ans];
    put(id, ans);
    say(id, v, ans, w);
    decide(id);                                 // -> reviewResolved[id], XTRAPP pushed within seconds
    flash(told);
  }
  function name(id, code) {                     // z402: which word is the last name
    const q = find(id), c = ((q && q.choices) || []).find(x => nameCode(x) === code);
    if (!q || (!c && code !== 'unsure')) return;
    put(id, code);
    say(id, c ? 'yes' : 'seen', code, c ? `Last name ${lastIn(c)}: ${c.shows}` : "Can't tell, shown as filed");
    decide(id);
    flash(c ? `${c.shows} - every spelling follows at the next SEC run (07:05 / 18:10 ET)` : "Can't tell - the name stays as filed, not asked again");
  }
  async function doneShown() {
    const res = resolved();
    const ids = rawQ().filter(q => q && q.type === 'dataCheck' && !ASKED.has(q.kind) && !res[q.id] && !q.back && inFilter(q)).map(q => q.id);
    if (!ids.length) return;
    const ok = typeof appConfirm === 'function' ? await appConfirm(`Mark these ${ids.length} data checks reviewed? They leave Review on every device and stay down until the problem changes.`) : true;
    if (!ok) return;
    const keep = new Set(ids);
    bulk(ids.length > 1);
    ids.forEach(id => say(id, 'seen', 'reviewed', 'Marked reviewed'));
    if (typeof saveReviewQueue === 'function' && typeof loadReviewQueue === 'function') saveReviewQueue(loadReviewQueue().filter(x => !keep.has(x.id)));
    bulk(false);
    refreshHub();
    flash(`${ids.length} data checks marked reviewed`);
  }
  function open(id) {
    const q = find(id);
    if (!q || !q.ticker) return;
    try { const b = document.querySelector('.val-subtab[data-subtab="financials"]'); if (b) b.click(); } catch (e) {}
    if (typeof openTickerInValuation === 'function') openTickerInValuation(q.ticker);
  }
  function wrap() { try { if (window.ValuatioWrap) (window.ValuatioWrap.openChecks || window.ValuatioWrap.open)(); } catch (e) {} }

  // ---------------------------------------------------------------- this browser's cross-check (Google Sheets) ----
  // The sheet row the app loaded for this ticker (Data Sources): GOOGLEFINANCE's eps (TTM), shares, revenue. Compared
  // with the statements only where the statements are the SEC's in USD (an ADR's per-share figures are per ordinary
  // share in the home currency - not comparable).
  function sheetNumber(row, ...keys) {
    if (!row) return null;
    for (const k of keys) {
      for (const kk of Object.keys(row)) {
        if (kk.toLowerCase().replace(/[^a-z]/g, '') !== k) continue;
        const v = parseFloat(String(row[kk]).replace(/[$,\s]/g, ''));
        if (isFinite(v)) return v;
      }
    }
    return null;
  }
  function crossCheck(stock, merged) {
    const row = stock && stock.sheetRow;
    if (!row || !merged || !String(merged.source || '').startsWith('sec')) return { html: '', items: [] };
    const T = String(stock.ticker || '').toUpperCase(), ttm = merged.ttm || {};
    const q0 = (merged.incomeQuarterly || [])[0] || {};
    const lines = [], items = [];
    const cmp = (key, label, ours, theirs, tol, oursNote) => {
      if (num(ours) == null || num(theirs) == null || theirs === 0) return;
      const gap = Math.abs(ours - theirs) / Math.max(Math.abs(ours), Math.abs(theirs));
      const ok = gap <= tol;
      // z240 SR-F8 (addendum 70 item 3): ✓ only within 1 % per share / 2 % for totals; ≈ with the gap up to the tolerance; ⚠ beyond
      const tight = key === 'eps' ? 0.01 : 0.02;
      const mark = gap <= tight ? '✓' : ok ? `≈ ${(gap * 100).toFixed(1)}%` : `⚠ ${(gap * 100).toFixed(1)}%`;
      lines.push(`<span style="white-space:nowrap" title="${esc(oursNote)}">${esc(label)}: statements ${esc(fmtV(ours))} · sheet ${esc(fmtV(theirs))} <span style="color:${gap <= tight ? 'var(--pos)' : ok ? 'var(--ink-dim)' : 'var(--neg)'}">${mark}</span></span>`);
      if (!ok) items.push({ id: `xchk:${T}:${key}:${ttm.through || q0.date || ''}`, type: 'dataCheck', kind: 'xchk', source: 'This browser', area: 'Financials',
        sev: gap > 0.25 ? 'error' : 'watch', ticker: T, mcap: stock.marketCap || null,
        label: `${T}: ${label} - the statements say ${fmtV(ours)}, your Google Sheet ${fmtV(theirs)} (${(gap * 100).toFixed(1)}% apart)`,
        detail: `${oursNote}. The sheet's figure is GOOGLEFINANCE's (Data Sources on this device). A stock split, a restatement or a stale sheet row are the usual causes - check the filing, then fix the statements here or the sheet.`,
        queuedAt: new Date().toISOString() });
    };
    cmp('eps', 'EPS (TTM, diluted)', ttm.epsdiluted, sheetNumber(row, 'eps'), 0.10, `sum of the 4 quarters to ${ttm.through || '?'} (SEC filings)`);
    cmp('revenue', 'Revenue (TTM)', ttm.revenue, sheetNumber(row, 'revenue', 'revenuettm'), 0.05, `sum of the 4 quarters to ${ttm.through || '?'} (SEC filings)`);
    cmp('shares', 'Shares', num(q0.weightedAverageShsOutDil) != null ? q0.weightedAverageShsOutDil : q0.weightedAverageShsOut, sheetNumber(row, 'shares', 'sharesoutstanding'), 0.10,
      `diluted average shares, quarter to ${q0.date || '?'} (SEC filings)`);
    if (items.length && owner()) {
      const res = resolved(), q = rawQ(), have = new Set(q.map(x => x && x.id));
      let added = 0;
      for (const it of items) if (!res[it.id] && !have.has(it.id)) { q.push(it); added++; }
      if (added) { writeQ(q); refreshHub(); }
    }
    const html = lines.length ? `<div class="financials-meta" style="display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline"><span style="color:var(--amber);letter-spacing:.08em">CROSS-CHECK · YOUR GOOGLE SHEET</span>${lines.join('<span style="color:var(--ink-faint)">·</span>')}${items.length && owner() ? '<span style="color:var(--ink-faint)">gaps went to Review</span>' : ''}</div>` : '';
    return { html, items };
  }

  // ---------------------------------------------------------------- boot ----
  function init() {
    if (!owner()) { const q = storedQ(); if (q.some(x => x && x.feed)) writeQ(q.filter(x => x && !x.feed)); }   // z393: a visitor's browser kept them until now
    setTimeout(() => sync(false), 6000);                       // after the app's own first loads
    setInterval(() => { if (!document.hidden) sync(false); }, 15 * 60000);
  }
  window.DataReview = { VER, sync, apply, withFeed, store: writeQ, chips, catOf, inFilter, section, card, crossCheck, parseVal, save, saveParts, gapOf, suggested, suggestedAll, suggestedShown, na, useYahoo, useYahooShown, done, doneShown, open, wrap, person, name, waits, lastIn, nameCode, holder, openRole, role, saveRole, _role: { ROLES, publicDay, publicLink, publicTitle, publicLine, counted, effect, roleError }, useSec, copyList, listText,
    filter: k => { st.filter = k; st.limit = st.limitP = 20; if (typeof renderReviewHub === 'function') renderReviewHub(); },
    moreP: () => { st.limitP += 20; if (typeof renderReviewHub === 'function') renderReviewHub(); },
    allP: () => { st.limitP = 1e9; if (typeof renderReviewHub === 'function') renderReviewHub(); }, lessP: () => { st.limitP = 20; if (typeof renderReviewHub === 'function') renderReviewHub(); },      // z411: show all, and back
    more: () => { st.limit += 20; if (typeof renderReviewHub === 'function') renderReviewHub(); },
    allD: () => { st.limit = 1e9; if (typeof renderReviewHub === 'function') renderReviewHub(); }, lessD: () => { st.limit = 20; if (typeof renderReviewHub === 'function') renderReviewHub(); }, state: st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
