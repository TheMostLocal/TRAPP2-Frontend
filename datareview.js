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
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.DataReview) return;

  const VER = 'z276';                           // z265: the SEC leadership's 'one person or two?' cards (kind 'person'); z266: a manual value vs the SEC's (kind 'manual'); z268: a book's tickers.txt lines to change (kind 'symbols'); z276: 'is this 5 %+ holder management?' (kind 'holder')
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
  const st = { feed: null, at: 0, busy: false, filter: 'all', limit: 20, err: '' };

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
  const rawQ = () => { try { const q = JSON.parse(localStorage.getItem(QKEY()) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } };
  const writeQ = q => { try { localStorage.setItem(QKEY(), JSON.stringify(q)); } catch (e) {} };      // no tombstones: not a decision
  const resolved = () => (typeof loadReviewResolved === 'function' ? loadReviewResolved() : {});
  function refreshHub() {
    try { if (typeof updateReviewBadge === 'function') updateReviewBadge(); } catch (e) {}
    try {                                        // the Review tab on screen (the app keeps no state.tab - read the panel)
      const body = document.getElementById('review-body');
      if (body && body.offsetParent !== null && typeof renderReviewHub === 'function') renderReviewHub();
    } catch (e) {}
  }

  async function sync(force) {
    if (st.busy) return st.feed;
    if (!force && st.feed && Date.now() - st.at < 5 * 60000) return st.feed;
    st.busy = true;
    try {
      const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/review/open.json?_=${Math.floor(Date.now() / (force ? 1000 : 300000))}`, { cache: 'no-cache' });
      if (!r.ok) { st.err = r.status === 404 ? 'no feed yet (TRAPP2-ANALYTICS data/review/open.json - written by the Market Wrap once z220 runs)' : `feed HTTP ${r.status}`; return st.feed; }
      const f = await r.json();
      if (!f || f._schema !== SCHEMA || !Array.isArray(f.items)) { st.err = 'feed unreadable'; return st.feed; }
      st.feed = f; st.at = Date.now(); st.err = '';
      apply(f);
    } catch (e) { st.err = 'feed not reachable: ' + e.message; }
    finally { st.busy = false; }
    return st.feed;
  }
  function apply(f) {
    const res = resolved(), q = rawQ(), byId = new Map(q.map(x => [x && x.id, x]));
    const live = new Set();
    for (const it of f.items) {
      if (!it || !it.id || res[it.id]) continue;
      live.add(it.id);
      const cur = byId.get(it.id);
      const item = Object.assign({}, it, { type: 'dataCheck', feed: true, queuedAt: (cur && cur.queuedAt) || new Date().toISOString(), feedAt: f.generatedAt });
      if (cur) Object.assign(cur, item); else q.push(item);
    }
    const out = q.filter(x => x && !(x.feed && !live.has(x.id)) && !res[x.id]);   // cleared at the source: gone, not "decided"
    writeQ(out);
    refreshHub();
  }

  // ---------------------------------------------------------------- what a bulk fill can take ----
  const ASKED = new Set(['person', 'holder']);  // z276: questions that need their answer, never a bare '✓ Reviewed'
  const areaOf = q => q.source === 'Market Wrap' ? 'wrap' : q.source === 'Financials audit' ? 'fin' : q.source === 'SEC filings' ? 'sec'
    : q.source === 'Bot ledger audit' ? 'bot' : q.source === 'Symbol registry' ? 'sym' : 'local';   // z265: + People, Bot ledger; z268: + Lists
  const sugIdx = q => (q && q.kind === 'missing' ? (q.fields || []) : []).reduce((a, f, i) => (f && f.suggested && num(f.suggested.value) != null ? a.concat(i) : a), []);
  const yahooOk = q => !!(q && q.kind === 'disagree' && q.values && num(q.values.yahoo) != null && q.stmt && q.period && q.field && q.ticker);
  const bulkCounts = list => (list || []).reduce((n, q) => ({ sug: n.sug + sugIdx(q).length, yahoo: n.yahoo + (yahooOk(q) ? 1 : 0) }), { sug: 0, yahoo: 0 });

  // ---------------------------------------------------------------- the cards ----
  function header(q) {
    const s = SEV[q.sev] || SEV.watch;
    const where = q.source === 'Market Wrap' ? `Market Wrap · ${esc(q.area || '')}` : q.source === 'Financials audit' ? 'Financials' : esc(q.source || q.area || 'This browser');
    return `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-family:var(--mono);font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:4px">`
      + `<span style="color:${s.color};font-weight:700">${s.icon} ${s.label}</span><span style="color:var(--ink-faint)">${where}${q.ticker ? ' · ' + esc(q.ticker) : ''}</span>`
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
  function card(q) {
    const s = SEV[q.sev] || SEV.watch;
    const id = idq(q.id), fin = q.ticker && (q.area === 'Financials' || q.kind === 'xchk');
    let body = '', actions = [];
    if (q.kind === 'missing' && (q.fields || []).length) {
      body = fieldRows(q);
      actions.push(btn('Save values', `DataReview.save('${id}')`, 'pos'));
      const nSug = sugIdx(q).length;
      if (nSug > 1) actions.push(btn(`Use all ${nSug} suggested`, `DataReview.suggestedAll('${id}')`, 'ghost'));
    } else if (q.kind === 'person' && Array.isArray(q.names) && q.names.length === 2) {
      // z265: one company's two people who could be one ('J. E. Davis' / 'James E. Davis' at DGX) - asked, not guessed
      body = `<div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin:4px 0">${esc(q.names[0])} <span style="color:var(--ink-faint)">·</span> ${esc(q.names[1])}${q.why ? ` <span style="color:var(--ink-faint);font-size:9.5px">(${esc(q.why)})</span>` : ''}</div>`;
      actions.push(btn('Same person', `DataReview.person('${id}','same')`, 'pos'), btn('Different people', `DataReview.person('${id}','different')`, 'ghost'));
    } else if (q.kind === 'holder' && q.name) {
      // z276: an individual's 13D / 13G stake no officer / director on file matches - asked, not guessed (Yes counts it as ownership held)
      body = `<div style="font-family:var(--mono);font-size:11px;color:var(--ink);margin:4px 0">${esc(q.name)}${num(q.pct) != null ? ` <span style="color:var(--ink-faint)">·</span> ${esc(num(q.pct).toFixed(1))}% of ${esc(q.ticker || '')}` : ''}</div>`;
      actions.push(btn('Yes - management', `DataReview.holder('${id}','yes')`, 'pos'), btn('No - outside holder', `DataReview.holder('${id}','no')`, 'ghost'));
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
    if (!ASKED.has(q.kind) && !actions.some(a => a.includes('DataReview.done'))) actions.push(btn('✓ Reviewed', `DataReview.done('${id}')`, q.kind === 'missing' ? 'ghost' : 'pos'));
    return `<div class="company-card drv-card" style="border-left:3px solid ${s.color};margin:0 0 10px" data-rev="${esc(q.id)}">
      ${header(q)}
      <div style="font-family:var(--mono);font-size:12px;color:var(--ink);margin-bottom:4px;overflow-wrap:anywhere">${esc(q.label || 'Data check')}</div>
      ${q.detail ? `<div style="font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-faint);margin-bottom:6px;overflow-wrap:anywhere">${esc(q.detail)}</div>` : ''}
      ${q.fix ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--amber);margin-bottom:6px;overflow-wrap:anywhere">Fix: ${esc(q.fix)}</div>` : ''}
      ${body}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${actions.join('')}</div>
    </div>`;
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
    const list = (items || []).slice().sort((a, b) => (ORDER[a.sev] ?? 9) - (ORDER[b.sev] ?? 9) || (b.mcap || 0) - (a.mcap || 0));
    const n = { all: list.length, fin: 0, wrap: 0, sec: 0, bot: 0, sym: 0, local: 0 }, sev = {};
    list.forEach(q => { n[areaOf(q)]++; sev[q.sev] = (sev[q.sev] || 0) + 1; });
    const shown = list.filter(q => st.filter === 'all' || areaOf(q) === st.filter);
    const page = shown.slice(0, st.limit);
    const bulk = bulkCounts(shown);
    const nDone = shown.filter(q => !ASKED.has(q.kind)).length;           // z265 / z276: a question needs its answer, not 'reviewed'
    const chip = (k, label) => `<button class="seg-btn ${st.filter === k ? 'active' : ''}" style="font-size:9.5px" onclick="DataReview.filter('${k}')">${label} · ${n[k]}</button>`;
    const f = st.feed;
    const meta = f ? `feed built ${esc(new Date(f.generatedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} ET · ${f.counts && f.counts.reviewed ? f.counts.reviewed + ' already reviewed' : ''}` : esc(st.err || 'reading the feed…');
    return `<div style="margin-bottom:20px" id="drv-section">
      <div class="regime-section-title" style="padding-left:0;padding-right:0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>DATA CHECKS · ${list.length}${sev.error ? ` · <span style="color:var(--red, var(--neg))">${sev.error} error</span>` : ''}${sev.stale ? ` · <span style="color:var(--amber)">${sev.stale} stale</span>` : ''}</span>
        <span style="display:flex;gap:6px;flex-wrap:wrap">
          ${btn('↻ Re-read', 'DataReview.sync(true)', 'ghost')}
          ${bulk.sug ? btn(`Use all suggested · ${bulk.sug}`, 'DataReview.suggestedShown()', 'ghost') : ''}
          ${bulk.yahoo ? btn(`Use all Yahoo · ${bulk.yahoo}`, 'DataReview.useYahooShown()', 'ghost') : ''}
          ${nDone ? btn(`✓ Mark these ${nDone} reviewed`, 'DataReview.doneShown()', 'ghost') : ''}
        </span>
      </div>
      <div class="gt-section-sub">What the Market Wrap and the financial statements audit found that a person should look at - missing figures, statements behind the latest 10-Q / 10-K, sources that disagree, inputs past their schedule. Enter a value from the filing or mark it not applicable: it rides in XTRAPP and every page and pipeline uses it. ${meta}</div>
      ${list.length ? `<div class="seg-control" style="margin:0 0 10px;flex-wrap:wrap">${chip('all', 'All')}${chip('fin', 'Financials')}${chip('wrap', 'Market Wrap')}${n.sec ? chip('sec', 'People') : ''}${n.bot ? chip('bot', 'Bot ledger') : ''}${n.sym ? chip('sym', 'Lists') : ''}${n.local ? chip('local', 'This browser') : ''}</div>` : `<div class="company-card"><div style="font-family:var(--mono);font-size:11px;color:var(--ink-faint);padding:10px">No open data checks${f ? '' : ' yet'}.</div></div>`}
      ${page.map(card).join('')}
      ${shown.length > page.length ? `<div style="text-align:center">${btn(`Show ${Math.min(20, shown.length - page.length)} more of ${shown.length - page.length}`, 'DataReview.more()', 'ghost')}</div>` : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- the decisions ----
  const find = id => rawQ().find(x => x && x.id === id);
  const say = (id, v, a, w, ref) => { try { if (window.ReviewLog) window.ReviewLog.say(id, { v, a, w, ref }); } catch (e) {} };   // z369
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
  const shownQ = () => { const res = resolved(); return rawQ().filter(q => q && q.type === 'dataCheck' && !res[q.id] && (st.filter === 'all' || areaOf(q) === st.filter)); };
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
  function holder(id, ans) {                    // z276: reviewResolved[id + '#yes' | '#no'] beside the decision - pipeline/people_review.py records it
    if (ans !== 'yes' && ans !== 'no') return;
    try {
      if (typeof loadReviewResolved === 'function' && typeof saveReviewResolved === 'function') {
        const m = loadReviewResolved();
        m[`${id}#${ans}`] = new Date().toISOString();
        saveReviewResolved(m);
      }
    } catch (e) {}
    say(id, ans === 'yes' ? 'yes' : 'no', ans, ans === 'yes' ? 'Management' : 'Outside holder');
    decide(id);
    flash(ans === 'yes' ? 'Management - the stake counts as ownership held at the next SEC run (07:05 / 18:10 ET)' : 'An outside holder - never counted, not asked again');
  }
  function person(id, ans) {                    // z265: the answer rides in XTRAPP beside the decision - reviewResolved[id + '#same' | '#different']
    if (ans !== 'same' && ans !== 'different') return;
    try {
      if (typeof loadReviewResolved === 'function' && typeof saveReviewResolved === 'function') {
        const m = loadReviewResolved();
        m[`${id}#${ans}`] = new Date().toISOString();
        saveReviewResolved(m);
      }
    } catch (e) {}
    say(id, ans === 'same' ? 'yes' : 'no', ans, ans === 'same' ? 'Same person' : 'Different people');
    decide(id);                                 // -> reviewResolved[id], XTRAPP pushed within seconds
    flash(ans === 'same' ? 'Same person - merged in the SEC leadership at the next SEC run (07:05 / 18:10 ET)' : 'Different people - kept apart, not asked again');
  }
  async function doneShown() {
    const res = resolved();
    const ids = rawQ().filter(q => q && q.type === 'dataCheck' && !ASKED.has(q.kind) && !res[q.id] && (st.filter === 'all' || areaOf(q) === st.filter)).map(q => q.id);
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
    if (items.length) {
      const res = resolved(), q = rawQ(), have = new Set(q.map(x => x && x.id));
      let added = 0;
      for (const it of items) if (!res[it.id] && !have.has(it.id)) { q.push(it); added++; }
      if (added) { writeQ(q); refreshHub(); }
    }
    const html = lines.length ? `<div class="financials-meta" style="display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline"><span style="color:var(--amber);letter-spacing:.08em">CROSS-CHECK · YOUR GOOGLE SHEET</span>${lines.join('<span style="color:var(--ink-faint)">·</span>')}${items.length ? '<span style="color:var(--ink-faint)">gaps went to Review</span>' : ''}</div>` : '';
    return { html, items };
  }

  // ---------------------------------------------------------------- boot ----
  function init() {
    setTimeout(() => sync(false), 6000);                       // after the app's own first loads
    setInterval(() => { if (!document.hidden) sync(false); }, 15 * 60000);
  }
  window.DataReview = { VER, sync, apply, section, card, crossCheck, parseVal, save, suggested, suggestedAll, suggestedShown, na, useYahoo, useYahooShown, done, doneShown, open, wrap, person, holder, useSec, copyList, listText,
    filter: k => { st.filter = k; st.limit = 20; if (typeof renderReviewHub === 'function') renderReviewHub(); },
    more: () => { st.limit += 20; if (typeof renderReviewHub === 'function') renderReviewHub(); }, state: st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
