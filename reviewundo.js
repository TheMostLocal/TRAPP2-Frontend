// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   reviewundo.js      (index.html loads it after app.js, datareview.js and newtickers.js)
//
//  z384 (Claude Duet) - TAKING AN ANSWER BACK (owner 12-30: "Last thing for the answered page on review allow a reverse or edit
//  function. For instance I already see one I accidentally accepted that isn't right, please allow me to reverse or throw back
//  in to review whatever works best"; "This will only be a permission for Admin"; STATUS §1r entries 168, 177).
//  Two buttons on every item of Review's Answered view (reviewlog.js), on the owner's device only:
//    Put back in Review   what the answer changed is undone (effect(), kind by kind) and the question is open again
//    Change answer        a question with two answers (one person or two, holder, new ticker) changes in one tap; any other
//                         goes back to Review and opens there, on top, ready for the other answer
//  The question comes back as the card it was (the record keeps it 30 days, reviewlog.js card()), else from the feed on screen,
//  else rebuilt from its id and names, else with the next data check. One that can't come back says so and gets no button.
//  z388: a card this device no longer holds is rebuilt from the record, or fetched from the copy XTRAPP or the data checks saved then
//  (reviewfind.js), so a news answer, a news fix or a thesis can always go back, however old it is.
//  The history only grows: an undo is a record of its own, so nothing is lost and the undo itself reaches the other devices.
//  app.js is not touched. These of its functions are wrapped here, as tachart.js replaces taRenderChart:
//    loadReviewResolved   without what was put back; of two answers to one question the newer (ReviewLog.live)
//    _xtKeepHistory       before a push replaces XTRAPP's file, the answers of the devices it knows go into reviewResolved too
//    revertLeadershipEdit, revertNewsFix, restoreNewsArticle, newsReportRemove, reviewNewsConfirm / Fix / Bad   what they
//                         delete or replace is noted first
//    renderReviewHub      a card that was put back is there even if the feed was built before the undo reached it (restore())
//  The pipelines read the same answers: TRAPP2-ANALYTICS z385 (pipeline/review_state.py) applies the undo to what is recorded.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ReviewUndo || !window.ReviewLog) return;
  const L = window.ReviewLog, VER = 'z407';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const js = s => esc(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  const n = (k, w) => `${k.toLocaleString('en-US')} ${w}${k === 1 ? '' : 's'}`;
  const QKEY = () => (typeof REVIEW_QUEUE_KEY !== 'undefined' ? REVIEW_QUEUE_KEY : 'valuatio.reviewQueue.v1');
  const queue = () => { try { const q = JSON.parse(localStorage.getItem(QKEY()) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } };

  // ---------------------------------------------------------------- app.js, wrapped ----
  const base = window.loadReviewResolved;
  if (typeof base === 'function') window.loadReviewResolved = () => L.live(base());
  const join = window._xtKeepHistory;
  if (typeof join === 'function') window._xtKeepHistory = async (payload, ...rest) => {
    const changed = await join(payload, ...rest);
    if (!payload || payload._schema !== 'valuatio-xtrapp-v1' || !Array.isArray(payload.reviewHistory)) return changed;
    const next = L.settle(payload.reviewResolved, payload.reviewHistory);
    if (JSON.stringify(next) === JSON.stringify(payload.reviewResolved)) return changed;
    payload.reviewResolved = next;
    return true;
  };
  const slugOf = it => { const name = String((it && it.key) || '').split(':')[1] || ''; return name && typeof slugifyName === 'function' ? slugifyName(name) : ''; };
  const fixes = () => (typeof loadArticleFixes === 'function' ? loadArticleFixes() || {} : {});
  const BEFORE = {                              // button -> what it is about to delete or replace, for the way back
    revertLeadershipEdit: it => { const s = slugOf(it), p = s && typeof loadLeadershipOverrides === 'function' ? (loadLeadershipOverrides().people || {})[s] : null; return p ? { person: p } : null; },
    revertNewsFix: it => { const f = fixes()[it && it.key]; return f ? { fix: f } : null; },
    newsReportRemove: it => { const f = fixes()[it && (it.articleKey || it.key || it.url)]; return { fix: f || null }; },
    reviewNewsConfirm: it => { const f = fixes()[it && it.articleKey]; return f ? { fix: f } : null; },          // an earlier fix the answer replaces
    restoreNewsArticle: it => { const a = typeof loadArticleStates === 'function' ? (loadArticleStates() || {})[it && it.key] : null; return a ? { state: a } : null; },
  };
  BEFORE.reviewNewsFix = BEFORE.reviewNewsBad = BEFORE.reviewNewsConfirm;
  for (const [name, look] of Object.entries(BEFORE)) {
    const act = window[name];
    if (typeof act === 'function') window[name] = function (x, ...more) {     // x: the card, or its id
      try { const it = typeof x === 'string' ? queue().find(c => c && c.id === x) : x, w = it && look(it); if (w) L.was(it.id, w); } catch (e) {}
      return act.call(this, x, ...more);
    };
  }

  // ---------------------------------------------------------------- the question, back as a card ----
  const TWO = {                                 // the answer -> its side, the words of the record, the words on the button
    person: { same: ['yes', 'Same person', 'same person'], different: ['no', 'Different people', 'different people'], vague: ['vague', 'Not specific enough', 'not specific enough'] },      // z402: vague, for a last name alone
    holder: { yes: ['yes', 'Has a role', 'yes, has a role'], no: ['no', 'No role', 'no role'] },         // z396: the words; the codes stay
    newticker: { yes: ['yes', 'Accepted', 'accepted'], no: ['no', 'Not for the app', 'declined'] },
  };
  const SOURCE = { person: ['SEC filings', 'Leadership'], name: ['SEC filings', 'Leadership'], holder: ['SEC filings', 'Leadership'], wrap: ['Market Wrap', ''], fin: ['Financials audit', 'Financials'], ledger: ['Bot ledger audit', 'Bot'] };
  const feedHas = id => { try { return (window.DataReview.state.feed.items || []).find(x => x && x.id === id) || null; } catch (e) { return null; } };
  function rebuild(k, i) {                      // answered before the card was kept: what the id, the names and the question give
    const ref = i.ref || {}, t = i.t || '', it = { id: i.id, type: 'dataCheck', kind: k, source: (SOURCE[k] || [])[0], area: (SOURCE[k] || [])[1], sev: 'watch', ticker: t };
    let m;
    if (k === 'person' && (m = /^person:([^:]+):([^+]+)\+(.+)$/.exec(i.id))) {
      const names = ref.names;                  // z388: only as they were written - the id has their words sorted A to Z
      if (!Array.isArray(names) || names.length !== 2) return null;
      return Object.assign(it, { ticker: m[1], names, label: `${m[1]}: one person or two? '${names[0]}' and '${names[1]}'`, detail: i.x || '' });
    }
    if (k === 'holder' && (m = /^holder:([^:]+):(.+)$/.exec(i.id))) {
      const name = (ref.names || [])[0], p = /([\d.]+)% of /.exec(i.x || '');
      if (!name) return null;
      return Object.assign(it, { ticker: m[1], name, label: (!i.old && L.asked(i.id, i.q)) || L.askRole(name, m[1]) }, p ? { pct: parseFloat(p[1]) } : null);
    }
    if (k === 'newticker' && (m = /^newticker:(.+)$/.exec(i.id))) return Object.assign(it, { source: 'News', area: 'News', ticker: m[1], name: m[1], label: `${m[1]}: add it to the app?` });
    if (k === 'missing' && (ref.fix || []).length) {        // the fields the answer filled
      const fields = ref.fix.map(f => { const [stmt, period, field] = String(f).split('|'); return { stmt, period, field, label: String(field || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase()) }; }).filter(f => f.period && f.field);
      return fields.length ? Object.assign(it, { source: 'Financials audit', area: 'Financials', label: `${t}: ${n(fields.length, 'financial field')} to check again`, fields }) : null;
    }
    if (k === 'news' && ref.article && i.q) return { id: i.id, type: 'news', articleKey: ref.article, url: /^https?:/.test(ref.article) ? ref.article : null, headline: i.q, matchedTicker: t || null, allTickers: t ? [t] : [] };
    // z388: the app's own cards, from what the record says
    const OPT = { newsFix: [['Approve fix', 'approveNewsFix'], ['Revert', 'revertNewsFix']], newsRemoved: [['Confirm bad/irrelevant', 'confirmNewsRemoval'], ['Restore', 'restoreNewsArticle']], leadershipEdit: [['Approve', 'approveLeadershipEdit'], ['Revert', 'revertLeadershipEdit']],
      newsReport: [[`Keep ${t || 'ticker'}`, 'newsReportKeep'], ['Fix ticker…', 'newsReportFix'], ['Remove article', 'newsReportRemove']] }[k];
    if (OPT && ref.key && i.q) return { id: i.id, type: k, _dedupe: `${k}:${ref.key}`, key: ref.key, label: i.q, detail: i.x || '', ticker: t || null, value: null, confidence: null, options: OPT.map(([label, action]) => ({ label, action })) };
    if (k === 'grade' && t) return { id: i.id, type: 'grade', ticker: t, reason: i.q || 'flagged from Research for data/grade review' };
    if (k === 'thesis' && ref.thesis && typeof _thesesLive === 'function') {
      const th = _thesesLive().find(x => x && x.id === ref.thesis);
      if (th) return { id: i.id, type: 'thesis', thesisId: th.id, ticker: th.ticker, strike: th.strike, direction: th.direction, targetDate: th.targetDate, sourceText: th.sourceText || '', thesis: Object.assign({}, th, { snapshots: [] }), allTickers: [th.ticker] };
    }
    if (['wrap', 'fin', 'ledger'].includes(k) && i.q && !i.old) return Object.assign(it, { label: i.q, detail: i.x || '' });
    return null;
  }
  // The card -> 'now'; in a saved copy -> 'find' (z388); a question only a data check can ask again -> 'later'; nothing to show -> null
  const cardOf = (r, i) => L.card(i, r.k) || (L.found && L.found.card(i.id)) || feedHas(i.id) || rebuild(r.k, i);
  const can = (r, i) => !!(L.found && !r.miss && L.found.can(r, i));
  function way(r, i) {
    if (cardOf(r, i)) return 'now';
    if (can(r, i)) return 'find';
    if (r.k === 'wrap') return null;            // that day's check: the next one asks its own
    return L.FEED.has(r.k) ? 'later' : null;
  }

  // ---------------------------------------------------------------- what the answer changed, undone ----
  // -> a sentence when something stays, or ''. A value that was changed again since the answer is left alone.
  function effect(r, i, it) {
    const ref = i.ref || r.ref || {}, a = r.a, T = i.t || r.t || '', was = ref.was || {}, upTo = Date.parse(r.at) + (r.items ? 120000 : 3000);
    const FM = window.FinMerge, fixAt = k => ((FM && FM.loadFixes()[String(T).toUpperCase()]) || {})[k];
    if (r.k === 'missing' || (r.k === 'fin' && a === 'value') || (r.k === 'disagree' && a === 'yahoo')) {
      let kept = 0;
      for (const k of ref.fix || []) { const f = fixAt(k); if (!f || f.del) continue; if (Date.parse(f.setAt) <= upTo) FM.clearFix(T, k); else kept++; }
      return kept ? `${n(kept, 'value')} you changed later stayed.` : (r.k === 'missing' && !(ref.fix || []).length && r.old ? 'A value you entered stays until you change it.' : '');
    }
    if (r.k === 'manual' && a === 'sec') {
      const k = (ref.fix || [])[0], v = it && it.values && it.values.manual, f = k && fixAt(k);
      if (typeof v !== 'number' || !k || !FM) return 'Your own value was not kept, so enter it again.';
      if (!f || f.del) FM.setFix(T, k, { value: v, note: 'yours, put back in Review' });
      return '';
    }
    if (r.k === 'fieldEdit' && a === 'revert') {
      const ch = (it && it.changes) || [];
      if (!ch.length && it && it.field) return '';      // an edit from the edit log: its card has no value to put back
      if (!ch.length) return 'The edit itself was not kept, so make it again.';
      for (const c of ch) if (c.newValue != null && typeof setOverride === 'function' && !(typeof getOverride === 'function' && getOverride(T, c.field) != null)) setOverride(T, c.field, c.newValue, { source: 'editor' });
      try {
        const row = (state.stockbook && state.stockbook.rows || []).find(x => x.ticker === T);
        if (row) { delete row._preOverride; if (typeof applyOverridesToRow === 'function') applyOverridesToRow(row); if (typeof normalizeRowFields === 'function') normalizeRowFields(row); }
        _researchCache = null;
      } catch (e) {}
      return '';
    }
    if (r.k === 'leadershipEdit' && a === 'revertLeadershipEdit') {
      if (!was.person || typeof loadLeadershipOverrides !== 'function') return 'The edit itself was not kept, so make it again.';
      const s = loadLeadershipOverrides(), slug = was.person.slug;
      if (slug && !s.people[slug]) { s.people[slug] = Object.assign({}, was.person, { updatedAt: new Date().toISOString() }); saveLeadershipOverrides(s); }
      return '';
    }
    if (r.k === 'news' && a === 'fix') return '';          // z411: your fix stays on the article and the card asks again; 'Take it back' there removes it
    if (r.k === 'news' && ['correct', 'ticker', 'bad'].includes(a)) return fixBack(ref.article || (it && it.articleKey), was.fix, upTo);
    if (r.k === 'newsReport' && a === 'newsReportRemove') return fixBack(it && (it.articleKey || it.key || it.url), was.fix, upTo);
    if (r.k === 'newsFix' && a === 'revertNewsFix') return was.fix ? fixBack(it && it.key, was.fix, upTo) : 'The fix itself was not kept, so make it again.';
    if (r.k === 'newsRemoved' && a === 'restoreNewsArticle') {
      const k = it && it.key;
      if (k && was.state && typeof loadArticleStates === 'function') { const m = loadArticleStates(); if (!m[k]) { m[k] = was.state; saveArticleStates(m); } }
      return '';
    }
    if (r.k === 'thesis') return thesis(a, ref.thesis, it);
    if (r.k === 'sentiment' && it && typeof loadPosts === 'function' && typeof savePosts === 'function') {
      savePosts(loadPosts().filter(p => !(p.text === it.text && Math.abs(Date.parse(p.acceptedAt) - Date.parse(r.at)) < 5000)));
      return a === 'bullish' || a === 'bearish' ? 'What the model learned from it stays in the lexicon.' : '';
    }
    if (r.k === 'newticker' && a === 'yes') return 'If it already went into a book by itself, its line goes out again by itself, unless a trader holds it. A line you pasted stays.';
    return '';
  }
  function fixBack(key, before, upTo) {         // an article's fix as it was before the answer; with none before, its deletion travels (recordXtrappTombstone)
    const m = fixes(), f = key && m[key];
    if (!key || (!f && !before)) return '';
    if (f && (f.ts || 0) > upTo) return 'The fix you made to it later stayed.';
    if (before) m[key] = Object.assign({}, before, { ts: Date.now() + 1 });       // newer than what the answer left, on every device
    else { if (typeof recordXtrappTombstone === 'function') recordXtrappTombstone('fix', key); delete m[key]; }
    saveArticleFixes(m);
    try {
      const art = (state.news.items || []).find(x => articleKey(x) === key);
      if (art) { if (art._tickerCorrected && f && f.originalTicker !== undefined) { art.ticker = f.originalTicker || ''; art.tickers = f.originalTicker ? [f.originalTicker] : []; } delete art._suppressed; delete art._tickerCorrected; delete art._tickerConfirmed; }
    } catch (e) {}
    return '';
  }
  function thesis(a, id, it) {
    if (!it || typeof _thesesLive !== 'function' || !['correct', 'ticker', 'flip', 'delete'].includes(a)) return '';
    const list = _thesesLive(), now = new Date().toISOString(), as = { ticker: it.ticker, direction: it.direction, reviewed: { decision: 'put back in Review', at: now } };
    let t = list.find(x => x.id === (id || it.thesisId));
    if (!t && a === 'delete' && it.thesis) {    // a deletion wins everywhere, so it comes back under a new id
      t = Object.assign({}, it.thesis, { id: `t${Date.now()}-${list.length}`, snapshots: [] });
      list.push(t); it.thesisId = t.id; it.thesis = Object.assign({}, it.thesis, { id: t.id });
    }
    if (!t) return '';
    Object.assign(t, as);
    if (typeof saveTheses === 'function') saveTheses(state.probability.theses);
    if (typeof renderProbabilityTab === 'function') { try { renderProbabilityTab(); } catch (e) {} }
    return '';
  }

  // ---------------------------------------------------------------- the two buttons ----
  function hit(id, at) {                        // the record (as shown) and the item of it -> { r, i }
    for (const r of L.rows()) {
      if (r.at !== at || r.g === 'back') continue;
      if (!r.items) { if (r.id === id) return { r, i: r }; continue; }
      const i = r.items.find(x => x.id === id);
      if (i) return { r, i };
    }
    return null;
  }
  function putBack(list) {                      // -> { now, later, notes }: how many are open again now, how many with the next check
    const at = new Date().toISOString(), cards = [], notes = new Set();
    let later = 0;
    for (const h of list) {
      const it = cardOf(h.r, h.i), copy = it && Object.assign({}, it);
      const note = effect(h.r, h.i, copy);
      if (note) notes.add(note);
      if (copy) cards.push(copy); else later++;
    }
    L.undo(list);                               // first: from here on the answer no longer counts (loadReviewResolved)
    const q = queue(), by = new Map(q.map(x => [x && x.id, x]));
    for (const c of cards.reverse()) {
      const cur = by.get(c.id);
      if (cur && Array.isArray(cur.fields) && Array.isArray(c.fields)) cur.fields = c.fields.concat(cur.fields.filter(f => !c.fields.some(g => g.stmt === f.stmt && g.field === f.field && g.period === f.period)));   // part of a card that is still open
      else if (!cur) q.unshift(Object.assign(c, { feed: false, queuedAt: at }));
      (cur || c).back = at;
    }
    try { localStorage.setItem(QKEY(), JSON.stringify(q)); } catch (e) {}
    try { saveReviewResolved(loadReviewResolved()); } catch (e) {}
    try { if (typeof _xtrappSoon === 'function') _xtrappSoon('review'); } catch (e) {}
    if (typeof renderNewsFeed === 'function' && list.some(h => /^news/.test(h.r.k))) { try { renderNewsFeed(); } catch (e) {} }
    return { now: cards.length, later, notes: [...notes].join(' ') };
  }
  // The feed keeps its own cards: one built before the undo reached the pipelines lacks the question and would take the card away
  // again (datareview.js apply). For two days it comes back from the history, on every device; by then a run has asked again.
  function restore() {
    const x = L.index(), from = new Date(Date.now() - 2 * 864e5).toISOString(), open = [...x.open].filter(([, at]) => at > from);
    if (!open.length) return 0;
    const res = loadReviewResolved(), q = queue(), have = new Set(q.map(c => c && c.id)), add = [];
    for (const [id, at] of open) {
      if (have.has(id) || res[id]) continue;
      for (const r of L.rows()) {
        const i = r.g === 'back' && L.FEED.has(r.k) && (r.items ? r.items.find(c => c.id === id) : r.id === id && r);
        const it = i && cardOf(r, i);
        if (it) { add.push(Object.assign({}, it, { feed: false, queuedAt: at, back: at })); break; }
      }
    }
    if (add.length) { try { localStorage.setItem(QKEY(), JSON.stringify(add.concat(q))); } catch (e) {} }
    return add.length;
  }
  const hub = window.renderReviewHub;
  if (typeof hub === 'function') window.renderReviewHub = function () { try { restore(); } catch (e) { console.warn('[review] put back:', e.message); } return hub.apply(this, arguments); };
  const redraw = () => { if (typeof renderReviewHub === 'function') renderReviewHub(); };
  // The app's status line is on another tab, so the row itself says what happened, where it stood, until you filter or leave the view.
  const tell = (row, say, place) => { L.state.now[`${row.id}@${row.at}${row.g === 'back' ? '#back' : ''}`] = { say, at: place }; redraw(); };
  async function fetched(h, items) {             // z388: the cards this device let go, from the saved copies, before anything is undone
    const need = items.filter(i => way(h.r, i) === 'find');
    if (!need.length) return true;
    tell(h.r, need.length === 1 ? 'Getting the question from your saved copies…' : `Getting ${n(need.length, 'question')} from your saved copies…`, h.r.at);
    if (h.r.old) await window.ReviewFind.run(true); else await window.ReviewFind.fetchCards(h.r, need);
    return true;
  }
  const NOCOPY = "The saved copies couldn't be read, so nothing was changed. Check your connection and the GitHub token, then try again.";
  async function back(id, at) {
    let h = L.owner() && hit(id, at);
    if (!h || !way(h.r, h.i)) return;
    if (way(h.r, h.i) === 'find') {
      await fetched(h, [h.i]); h = hit(id, at);
      if (!h || !['now', 'later'].includes(way(h.r, h.i))) { if (h) tell(h.r, NOCOPY, at); return; }
    }
    const d = putBack([h]);
    tell({ id: h.r.id, at: h.r.at, g: 'back' }, `${d.now ? 'Back in Review, under To decide.' : 'Taken back. The question returns with the next data check, if the problem is still there.'}${d.notes ? ' ' + d.notes : ''}`, at);
  }
  async function backAll(id, at) {              // a whole press; id: any item of it
    let h = L.owner() && hit(id, at);
    if (!h || !h.r.items) return;
    if (h.r.items.some(i => way(h.r, i) === 'find')) { await fetched(h, h.r.items); h = hit(id, at); if (!h || !h.r.items) return; }
    const list = h.r.items.map(i => ({ r: h.r, i })).filter(x => ['now', 'later'].includes(way(x.r, x.i)));
    if (!list.length) { tell(h.r, NOCOPY, at); return; }
    const ok = typeof appConfirm === 'function' ? await appConfirm(`Put ${list.length === 1 ? 'this item' : `these ${list.length.toLocaleString('en-US')} items`} back in Review? What the answers changed is undone.`) : true;
    if (!ok) return;
    const d = putBack(list);
    tell({ id: h.r.id, at: h.r.at, g: 'back' }, `${n(list.length, 'item')} back in Review, under To decide${d.later ? `, ${d.later.toLocaleString('en-US')} of them with the next data check` : ''}.${d.notes ? ' ' + d.notes : ''}`, at);
  }
  const plain = r => !Object.keys(r.more || {}).length;
  // z402: the answers a question takes besides the one it has -> [[code, side, words, words on the button]]: 'Not specific enough' only where a name is
  // a last name alone; the last name's question has its own on the card
  const lone = i => ((i.ref || {}).names || []).some(x => !String(x).replace(/^(?:mr|mrs|ms|dr|miss|sir)\.? /i, '').trim().includes(' '));
  function others(r, i) {
    if (r.k === 'name' && r.a) {
      const D = window.DataReview, c = cardOf(r, i), all = ((c && c.choices) || []).map(x => [D.nameCode(x), 'yes', `Last name ${D.lastIn(x)}: ${x.shows}`, `last name ${D.lastIn(x)}`]);
      return all.length ? all.concat([['unsure', 'seen', "Can't tell, shown as filed", "can't tell"]]).filter(x => x[0] !== r.a) : [];
    }
    const two = TWO[r.k];
    if (!two || !two[r.a] || !plain(i === r ? r : i)) return [];
    return Object.keys(two).filter(a => a !== r.a && (a !== 'vague' || lone(i) || (i !== r && lone(r)))).map(a => [a].concat(two[a]));
  }
  async function change(id, at, want) {
    let h = L.owner() && hit(id, at);
    if (!h) return;
    const all = others(h.r, h.i), pick = all.find(x => x[0] === want) || all[0];
    if (pick) {                                 // a short list of answers: the other one, now
      const [to, v, w, word] = pick, now = new Date(Math.max(Date.now(), Date.parse(h.r.at) + 1)).toISOString(), m = loadReviewResolved(), i = h.i;
      delete m[`${id}#${h.r.a}`]; m[id] = m[`${id}#${to}`] = now;
      saveReviewResolved(m);
      const it = cardOf(h.r, i), rec = { id, at: now, k: h.r.k, t: i.t || h.r.t, q: L.asked(id, i.q || h.r.q), x: i.x, v, a: to, w: h.r.k === 'newticker' && to === 'yes' ? `Accepted, goes in ${(it && it.book) || 'TRAPP2-3'}` : w, ref: i.ref || (h.r.items ? null : h.r.ref), c: i.c };
      L.add(rec);
      try { if (typeof _xtrappSoon === 'function') _xtrappSoon('review'); } catch (e) {}
      tell(rec, `Changed to ${word}.${{ person: ' The SEC leadership follows at the next SEC run (7:05 AM / 6:10 PM ET).', name: ' Every spelling follows at the next SEC run (7:05 AM / 6:10 PM ET).', holder: ' The management score follows at the next SEC run (7:05 AM / 6:10 PM ET).' }[h.r.k] || ''}`, at);
      return;
    }
    if (way(h.r, h.i) === 'find') { await fetched(h, [h.i]); h = hit(id, at); if (h && way(h.r, h.i) !== 'now') tell(h.r, NOCOPY, at); }
    if (!h || way(h.r, h.i) !== 'now') return;
    const more = h.r.more;
    const d = putBack([h]);
    if (h.r.k === 'holder' && more && window.DataReview && window.DataReview.state.roles) {   // the role as it was typed, open to change
      const own = !Object.prototype.hasOwnProperty.call((window.DataReview._role || {}).ROLES || {}, more.role || '');
      window.DataReview.state.roles[id] = { role: own ? 'own' : more.role, own: own ? more.role || '' : '', status: more.status || '', from: more.from || '', to: more.to || '', source: more.source || '', note: more.note || '', counts: h.r.a || '' };
    }
    L.go('open');
    show(id, `Open again: give the other answer here.${d.notes ? ' ' + d.notes : ''}`);
  }
  function open(id) { if (L.owner()) { L.go('open'); show(id, ''); } }
  function show(id, say) {                      // to the card, wherever the hub drew it
    try {
      const el = [...document.querySelectorAll('.company-card[data-rev]')].find(x => x.getAttribute('data-rev') === id);
      if (el && say && el.insertAdjacentHTML) el.insertAdjacentHTML('beforeend', `<div class="rvu-say" style="font-family:var(--mono);font-size:11px;line-height:1.55;color:var(--amber);margin-top:8px">${esc(say)}</div>`);
      if (el && el.scrollIntoView) { el.scrollIntoView({ block: 'center' }); el.style.outline = '2px solid var(--amber)'; setTimeout(() => { el.style.outline = ''; }, 2500); }
    } catch (e) {}
  }

  const btn = (label, call, small) => `<button class="btn btn-ghost" style="font-size:${small ? 9 : 10}px${small ? ';padding:3px 8px' : ''}" onclick="${call}">${label}</button>`;
  const faint = t => `<span style="font-family:var(--mono);font-size:10px;line-height:1.5;color:var(--ink-faint)">${t}</span>`;
  function buttons(r, i, small) {
    const w = way(r, i), to = others(r, i), args = `'${js(i.id)}','${js(r.at)}'`;
    if (!w && !to.length) return small || L.lacks(r).includes('a way back') ? '' : faint(r.k === 'wrap' ? "That day's check is over, so it can't go back to Review." : "Nothing saved can bring the question back to Review.");
    return (to.length ? to.map(x => btn(`Change to ${esc(x[3])}`, `ReviewUndo.change(${args}${to.length > 1 ? `,'${x[0]}'` : ''})`, small)).join('') : w === 'now' || w === 'find' ? btn('Change answer', `ReviewUndo.change(${args})`, small) : '')
      + (w ? btn('Put back in Review', `ReviewUndo.back(${args})`, small) : '')
      + (w === 'later' && !small ? faint('The question returns with the next data check, if the problem is still there.') : '');
  }
  const isOpen = id => queue().some(c => c && c.id === id);
  L.rowAction = r => {
    if (!L.owner() || r.v === 'none') return '';
    if (r.g === 'back') { const id = r.items ? (r.items.find(i => isOpen(i.id)) || {}).id : isOpen(r.id) && r.id; return id ? btn('Show it in Review', `ReviewUndo.open('${js(id)}')`) : ''; }
    if (r.how === 'bulk' && r.items) { const k = r.items.filter(i => way(r, i)).length; return k ? btn(k === 1 ? 'Put it back in Review' : `Put all ${k.toLocaleString('en-US')} back in Review`, `ReviewUndo.backAll('${js(r.items[0].id)}','${js(r.at)}')`) : ''; }
    return r.n && !r.items ? '' : buttons(r, r, false);
  };
  L.itemAction = (r, i) => (!L.owner() || r.g === 'back' || r.v === 'none' ? '' : buttons(r, i, true));

  // ---------------------------------------------------------------- on top of the hub: what was put back ----
  const DR = window.DataReview, all = DR && DR.section;
  if (all) DR.section = items => {              // the data checks draw 20 of 400: one that was just put back would be out of sight
    const top = (items || []).filter(q => q && q.back).sort((a, b) => (a.back < b.back ? 1 : -1)), rest = all((items || []).filter(q => !(q && q.back)));
    if (!top.length || !L.owner()) return top.length ? all(items) : rest;
    return `<div style="margin-bottom:20px" id="rvu-back"><div class="regime-section-title" style="padding-left:0;padding-right:0">PUT BACK FROM ANSWERED · ${top.length}</div>${top.slice(0, 50).map(DR.card).join('')}${top.length > 50 ? `<div class="gt-section-sub">${(top.length - 50).toLocaleString('en-US')} more after these.</div>` : ''}</div>${rest}`;
  };

  L.wayBack = (r, i) => (r.k === 'wrap' ? true : way(r, i));   // a finished session's check has no question left to ask: not a fault
  window.ReviewUndo = { VER, back, backAll, change, open, way, cardOf, effect, buttons, restore };
})();
