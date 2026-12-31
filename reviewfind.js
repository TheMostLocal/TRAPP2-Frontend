// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   reviewfind.js      (index.html loads it after reviewundo.js)
//
//  z388 (Claude Duet) - ANSWERS THAT WERE SAVED WITHOUT THEIR QUESTION (owner 12-30, on a 'News ticker, Answer not saved' row:
//  "I don't like seeing this. What went wrong? ... we should be able to reservese news as well and it shouldn't be leaving the
//  context out again ... The admin is the fixer"; STATUS §1r entry 179).
//  What went wrong: until z369 (12-30 15:10 ET) an answer left only the item's id and a time. An app tab that has been open since
//  before then still saves that way, on any device. The question and the answer are not gone, they were saved elsewhere:
//    the question   XTRAPP's own history in Git: every push carried the open cards (reviewQueue). The newest push from before the
//                   answer has the card. The data checks' cards don't ride there: TRAPP2-ANALYTICS data/review/open.json has a
//                   history of its own (rest.json beside it), and the newest feed from before the answer has them.
//                   'One person or two' and the holders also stand in the SEC data's own lists (data/sec/same_person, data/sec/holders), whose
//                   history is read when the feed's doesn't have a card, and at last the list of the answers there (decisions.json): the names.
//    the answer     what the same press wrote: an article's ticker fix (its time is within milliseconds of the answer's), a value
//                   (finFixes setAt), a thesis' 'reviewed' or deletion, an override, a tracked post, a deletion's tombstone.
//  Each row found becomes a whole record (reviewlog.js record()), so it can be put back or changed like any other; `got` says where
//  each half came from, and an answer that was worked out rather than read says so. A row that can't be found keeps why (`miss`) and
//  the buttons to act on it. Nothing is guessed: a fix belongs to an answer only if it was written in the same press.
//  XTRAPP is only read here (its commits and one file at a commit, with this device's token). What is found travels to the other
//  devices the usual way, in reviewHistory. A few files are read, once: one copy serves every answer that was open in it.
//  Also: a card this device no longer holds is fetched the same way when you press Put back in Review (fetchCards()), and Review says when
//  a newer Valuatio is out than the one this tab runs (newer()), so no tab keeps answering with old code.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ReviewFind || !window.ReviewLog) return;
  const L = window.ReviewLog, VER = 'z402';
  const PRESS = 1000;                           // ms: what one press writes, it writes within milliseconds; two presses are further apart
  const PAGE = 30, SITTING = 2 * 36e5;          // commits per question; answers this close together share one
  const FILES = 14, ASKS = 40;                  // files read and commits asked for in one go; the rest goes on the next time
  const st = { busy: false, err: '', at: 0, done: null, cards: new Map(), nope: new Set(), no: {}, stale: false, checked: 0 };

  const J = (f, d) => { try { return (typeof f === 'function' ? f() : null) || d; } catch (e) { return d; } };
  const fixes = () => J(typeof loadArticleFixes === 'function' && loadArticleFixes, {});
  const tombs = () => J(typeof loadXtrappTombstones === 'function' && loadXtrappTombstones, {});
  const ms = v => (typeof v === 'number' ? v : Date.parse(v));
  const with_ = (r, t) => { const d = Date.parse(r.at) - ms(t); return d >= -5 && d <= PRESS; };   // written by the press that answered r
  const asked = id => { const m = /-(\d{12,})$/.exec(id); return m ? Number(m[1]) : 0; };           // when a card of the app itself was made (its id ends with the time)
  const fed = r => L.FEED.has(r.k) && r.k !== 'xchk';                                               // in the data checks' feed; the sheet cross-check is made in the browser
  const token = () => { try { return typeof getGitHubToken === 'function' ? getGitHubToken() : ''; } catch (e) { return ''; } };
  const day = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';

  // ---------------------------------------------------------------- the saved copies ----
  const repos = () => (typeof GH_API_REPOS !== 'undefined' ? GH_API_REPOS : 'https://api.github.com/repos/TheMostLocal');
  const SRC = { xtrapp: { repo: 'XTRAPP', path: 'data/xtrapp_data.json', cards: j => j.reviewQueue }, feed: { repo: 'TRAPP2-ANALYTICS', path: 'data/review/open.json', cards: j => j.items },
    rest: { repo: 'TRAPP2-ANALYTICS', path: 'data/review/rest.json', cards: j => j.items } };        // the feed's second file, since TRAPP2-ANALYTICS z392
  // the SEC data's own questions, made into cards the way the Market Wrap makes them (pipeline/market_wrap.py people_cards(), holder_cards())
  const base = q => ({ id: q.id, type: 'dataCheck', source: 'SEC filings', area: 'Leadership', sev: 'watch', ticker: q.ticker });
  const who = x => { const all = x.roles || [], now = all.filter(r => r.status !== 'former'); return `'${x.name}' - ${(now.length ? now : all).slice(0, 4).map(r => `${r.title} (${r.source || '?'}${r.start ? `, ${r.start} on` : ''}${r.asOf ? `, as of ${r.asOf}` : ''})`).join(', ') || 'no role on file'}`; };
  SRC.same = { repo: 'TRAPP2-ANALYTICS', path: 'data/sec/same_person/open.json', cards: j => (j.items || []).filter(q => q && q.a && q.b && q.a.name && q.b.name).map(q => Object.assign(base(q), { kind: 'person', sev: (q.both || []).length ? 'divergence' : 'watch',
    label: `${q.ticker}: one person or two? '${q.a.name}' and '${q.b.name}'`, detail: `${who(q.a)} · ${who(q.b)}. The SEC leadership lists them as two people (${q.why}).`, names: [q.a.name, q.b.name], why: q.why, both: q.both || [] })) };
  SRC.holders = { repo: 'TRAPP2-ANALYTICS', path: 'data/sec/holders/open.json', cards: j => (j.items || []).filter(q => q && q.name).map(q => {
    const pct = typeof q.pct === 'number' && q.pct >= 0 && q.pct <= 100 ? q.pct : null;
    return Object.assign(base(q), { kind: 'holder', name: q.name, form: q.kind, pct, date: q.date, acc: q.acc, label: `${L.askRole(q.name, q.ticker)} (${q.kind || '13D / 13G'}${q.date ? ' ' + q.date : ''}, ${pct == null ? 'stake not known' : `${pct.toFixed(1)}%${q.basis === 'filing' ? ', by the filing' : ' of the shares'}`})`, detail: 'No officer or director on file has that name.' });
  }) };
  const own = k => (k === 'person' ? 'same' : k === 'holder' ? 'holders' : '');
  const places = r => (fed(r) ? ['feed', 'rest', own(r.k)].filter(Boolean) : ['xtrapp']);     // where a card of this kind can be, the likeliest first
  async function ask(url, raw) {
    const H = { Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, t = token();
    let r = t ? await fetch(url, { headers: Object.assign({ Authorization: 'Bearer ' + t }, H), cache: 'no-store' }) : null;
    if ((!r || !r.ok) && !url.includes('/XTRAPP/')) r = await fetch(url, { headers: H, cache: 'no-store' });   // public: a token for other repos may be refused
    if (!r || !r.ok) throw new Error(r ? `GitHub answered ${r.status}` : 'no GitHub token on this device');
    return r.json();
  }
  // the n saved copies from just before `at`. Answers given in one sitting share one question to GitHub: it asks up to the last of them (`upTo`),
  // and first up to the last of all (a short history is then known whole)
  async function before(src, at, n, last, upTo, asks, budget) {
    const T = Date.parse, pick = w => w.list.filter(c => T(c.at) <= T(at)).slice(0, n), good = w => T(at) <= T(w.to) && (pick(w).length === n || w.all);
    for (const to of [null, asks.length ? null : last, upTo, at]) {
      if (to) {
        if (budget.asks-- <= 0) return null;
        const list = (await ask(`${repos()}/${SRC[src].repo}/commits?path=${encodeURIComponent(SRC[src].path)}&until=${encodeURIComponent(to)}&per_page=${PAGE}`)).map(c => ({ sha: c.sha, at: c.commit.committer.date }));
        asks.push({ to, list, all: list.length < PAGE });
      }
      const w = asks.find(good);
      if (w) return pick(w);
    }
    return pick(asks[asks.length - 1]);
  }
  async function copy(src, sha) {               // the cards of one saved copy, by id
    const j = await ask(`${repos()}/${SRC[src].repo}/contents/${SRC[src].path}?ref=${encodeURIComponent(sha)}`, true), m = new Map();
    for (const c of SRC[src].cards(j) || []) if (c && c.id) m.set(c.id, c);
    return m;
  }
  // the last place: the answers people_review.py recorded, with the names as they were asked. The file starts with the first answer it records.
  async function decided(k, ids) {
    const out = new Map(), dir = k === 'person' ? 'same_person' : 'holders';
    let j;
    try { j = await ask(`${repos()}/TRAPP2-ANALYTICS/contents/data/sec/${dir}/decisions.json?ref=main`, true); } catch (e) { return out; }
    for (const id of ids) {
      const m = /^(?:person|holder):([^:]+):(.+)$/.exec(id), all = m ? [((j.decisions || {})[m[1]] || {})[m[2]]].concat((j.earlier || []).filter(x => x && x.ticker === m[1] && x.key === m[2])) : [];
      const d = all.find(x => x && (k === 'person' ? (x.names || []).length === 2 && x.names.every(Boolean) : x.name));
      if (d) out.set(id, Object.assign(base({ id, ticker: m[1] }), k === 'person' ? { kind: k, names: d.names, label: `${m[1]}: one person or two? '${d.names[0]}' and '${d.names[1]}'`, detail: '' } : { kind: k, name: d.name, pct: null, label: L.askRole(d.name, m[1]), detail: '' }));
    }
    return out;
  }
  // rows: [{ id, at, k }], the oldest answer first: the newest copy from before it also has whatever else was open then
  async function look(src, rows, budget, found, none) {
    const T = x => Date.parse(x.at), left = rows.slice().sort((a, b) => T(a) - T(b)), asks = [], read = new Map();
    while (left.length && budget.files > 0 && budget.asks > 0) {
      const r = left[0], t0 = asked(r.id);
      const list = await before(src, r.at, src === 'xtrapp' ? 1 : 3, left[left.length - 1].at, left.filter(x => T(x) - T(r) <= SITTING).pop().at, asks, budget);
      if (!list) return;
      let hit = false;
      for (const c of list) {
        if (hit || T(c) < t0) break;                                  // saved before the question was asked: it can't have it
        if (read.has(c.sha)) continue;                                // read for an earlier answer, and this one wasn't in it
        if (budget.files-- <= 0) return;
        const m = await copy(src, c.sha); read.set(c.sha, 1);
        for (let i = left.length - 1; i >= 0; i--) {
          const x = left[i];
          if (T(x) >= T(c) && m.has(x.id)) { found.set(x.id + '@' + x.at, { card: m.get(x.id), src: src === 'rest' ? 'feed' : ['same', 'holders'].includes(src) ? 'sec' : src, on: c.at }); none.delete(x.id + '@' + x.at); left.splice(i, 1); if (x === r) hit = true; }
        }
      }
      if (!hit) { const k = r.id + '@' + r.at; if (!none.has(k)) none.set(k, !list.length ? 'no copy' : T(list[0]) < t0 ? 'between' : 'not in it'); left.splice(left.indexOf(r), 1); }
    }
  }

  // ---------------------------------------------------------------- the answer, from what the press wrote ----
  // -> { v, a, w, ref, by }: by = where it was read; 'stands' | 'skip' | 'gone' | 'only' = worked out from what is (not) there; no v = not known
  const NOT = { by: '' };
  function newsAnswer(r, key) {
    const f = key && fixes()[key];
    if (f && with_(r, f.ts) && !f.fixHeadline) {
      const t = (f.tickers || []).filter(Boolean), ref = { article: key };
      if (f.verdict === 'confirmed') return { v: 'yes', a: 'correct', w: `All correct${t[0] ? ': ' + t[0] : ''}`, ref, by: 'fix' };
      if (f.verdict === 'fixed') return { v: 'chg', a: 'ticker', w: `Ticker fixed to ${t.join(', ')}`, ref, by: 'fix' };
      if (f.verdict === 'bad') return { v: 'no', a: 'bad', w: 'Bad article, hidden from future pulls', ref, by: 'fix' };
    }
    if (f || tombs()['fix:' + key]) return NOT;                                   // fixed (or its fix removed) at another time: this answer is overwritten
    return { v: 'seen', a: 'skip', w: 'Skipped', by: 'skip' };
  }
  function answer(r, it) {
    const k = r.k, T = String(it.ticker || r.t || ''), key = it.key;
    const D = window.DataReview, pick = k === 'name' && D && D.nameCode && (it.choices || []).find(c => D.nameCode(c) === r.a);       // z402
    if (pick) return { v: 'yes', a: r.a, w: `Last name ${D.lastIn(pick)}: ${pick.shows}`, by: 'id' };
    if (['person', 'name', 'holder', 'newticker'].includes(k)) return r.a ? { v: r.v, a: r.a, w: r.w, by: 'id' } : NOT;
    if (k === 'news') return newsAnswer(r, it.articleKey);
    if (k === 'newsFix') {
      if (with_(r, tombs()['fix:' + key])) return { v: 'no', a: 'revertNewsFix', w: 'Revert', by: 'tomb' };
      const f = fixes()[key];
      return f && f.ts <= Date.parse(r.at) ? { v: 'yes', a: 'approveNewsFix', w: 'The ticker fix stayed (approved or skipped)', by: 'stands' } : NOT;
    }
    if (k === 'newsReport') { const f = fixes()[it.articleKey || key]; return f && f.verdict === 'bad' ? { v: 'no', a: 'newsReportRemove', w: 'Remove article', by: 'stands' } : f ? NOT : { v: 'yes', a: 'newsReportKeep', w: 'The article stayed (kept or skipped)', by: 'stands' }; }
    if (k === 'newsRemoved') { const s = J(typeof loadArticleStates === 'function' && loadArticleStates, {})[key]; return s && s.status === 'dismissed' ? { v: 'yes', a: 'confirmNewsRemoval', w: 'The article stayed removed (confirmed or skipped)', by: 'stands' } : NOT; }
    if (k === 'leadershipEdit') {
      const name = String(key || '').split(':')[1] || '', s = name && typeof slugifyName === 'function' ? slugifyName(name) : '';
      if (s && with_(r, tombs()['lead:' + s])) return { v: 'no', a: 'revertLeadershipEdit', w: 'Revert', by: 'tomb' };
      return s && (J(typeof loadLeadershipOverrides === 'function' && loadLeadershipOverrides, {}).people || {})[s] ? { v: 'yes', a: 'approveLeadershipEdit', w: 'The edit stayed (approved or skipped)', by: 'stands' } : NOT;
    }
    if (k === 'thesis') {
      const id = it.thesisId, t = J(typeof _thesesLive === 'function' && _thesesLive, []).find(x => x && x.id === id), dead = J(typeof loadThesisTombstones === 'function' && loadThesisTombstones, {})[id], ref = { thesis: id };
      if (t && t.reviewed && with_(r, t.reviewed.at)) {
        const d = t.reviewed.decision;
        return d === 'confirmed' ? { v: 'yes', a: 'correct', w: 'Correct', ref, by: 'thesis' } : d === 'ticker fixed' ? { v: 'chg', a: 'ticker', w: `Ticker changed to ${t.ticker}${it.ticker && it.ticker !== t.ticker ? `, was ${it.ticker}` : ''}`, ref, by: 'thesis' }
          : d === 'direction flipped' ? { v: 'chg', a: 'flip', w: `Direction flipped to ${t.direction}`, ref, by: 'thesis' } : NOT;
      }
      if (dead && with_(r, dead)) return { v: 'no', a: 'delete', w: 'Thesis deleted', ref, by: 'thesis' };
      if (dead && ms(dead) < Date.parse(r.at)) return { v: 'seen', a: 'gone', w: `Nothing changed: you had deleted the thesis on ${day(ms(dead))}`, ref, by: 'gone' };
      return t && !t.reviewed ? { v: 'seen', a: 'skip', w: 'Skipped', ref, by: 'skip' } : NOT;
    }
    if (k === 'fieldEdit') {
      const ch = it.changes || (it.field ? [{ field: it.field, newValue: it.value }] : []), o = J(typeof loadOverrides === 'function' && loadOverrides, {})[T] || {}, dead = tombs();
      if (ch.some(c => with_(r, dead[`ovr:${T}:${c.field}`]))) return { v: 'no', a: 'revert', w: 'Reverted to the source', by: 'tomb' };
      if (ch.some(c => o[c.field] && o[c.field].source === 'review' && with_(r, o[c.field].setAt))) return { v: 'yes', a: 'approve', w: 'Approved and verified', by: 'value' };
      return ch.length && ch.every(c => o[c.field] && ms(o[c.field].setAt) <= Date.parse(r.at)) ? { v: 'seen', a: 'keep', w: 'Kept as it is, not verified', by: 'stands' } : NOT;
    }
    if (k === 'sentiment' || k === 'ticker') {
      const p = J(typeof loadPosts === 'function' && loadPosts, []).find(x => x && x.text === it.text && with_(r, x.acceptedAt)), w = p && { bullish: 'Bullish', bearish: 'Bearish' }[p.sentiment];
      return w ? { v: p.sentiment === it.brainGuess ? 'yes' : 'chg', a: p.sentiment, w: it.brainGuess && p.sentiment !== it.brainGuess ? `${w}, where the model read ${it.brainGuess}` : w, by: 'post' } : NOT;
    }
    const F = (window.FinMerge ? J(window.FinMerge.loadFixes, {}) : {})[T.toUpperCase()] || {};
    if (k === 'missing') {
      const got = (it.fields || []).map(f => [f, `${f.stmt}|${f.period}|${f.field}`]).filter(([, key2]) => F[key2] && !F[key2].del && with_(r, F[key2].setAt));
      if (!got.length) return NOT;
      const f0 = F[got[0][1]], sug = /^suggested/.test(f0.note || ''), ref = { fix: got.map(x => x[1]) }, all = got.map(([f, key2]) => `${L.fieldName(f)}${F[key2].na ? '' : ': ' + L.figure(F[key2].value)}`).join(' · ');
      return f0.na ? { v: 'no', a: 'na', w: `Marked not applicable: ${all}`, ref, by: 'value' } : sug ? { v: 'yes', a: 'suggested', w: `Used the suggested value${got.length === 1 ? '' : 's'}. ${all}`, ref, by: 'value' } : { v: 'chg', a: 'value', w: `Entered ${all}`, ref, by: 'value' };
    }
    if (k === 'disagree') {
      const key2 = `${it.stmt}|${it.period}|${it.field}`, f = F[key2], v = it.values || {};
      if (f && with_(r, f.setAt)) return { v: 'chg', a: 'yahoo', w: `Used Yahoo's ${L.figure(v.yahoo)} in place of the SEC's ${L.figure(v.sec)}`, ref: { fix: [key2] }, by: 'value' };
      return f ? NOT : { v: 'yes', a: 'keep', w: `The SEC figure stayed, ${L.figure(v.sec)}`, by: 'stands' };
    }
    if (k === 'manual') {
      const f = F[it.fixKey], v = it.values || {};
      if (f && f.del && with_(r, f.setAt)) return { v: 'chg', a: 'sec', w: `Used the SEC's ${L.figure(v.sec)} in place of yours`, by: 'value' };
      return f && !f.del && ms(f.setAt) <= Date.parse(r.at) ? { v: 'yes', a: 'keep', w: `Yours stayed, ${L.figure(v.manual)}`, by: 'stands' } : NOT;
    }
    if (L.FEED.has(k)) return { v: 'seen', a: 'reviewed', w: 'Marked reviewed', by: 'only' };                      // the one answer such a card takes
    return { v: 'seen', a: 'closed', w: 'Closed (confirmed or skipped)', by: 'stands' };
  }
  function byTime(r) {                          // a news answer whose card is in no copy: the one fix the same press wrote -> the card, from the fix
    const f = fixes(), all = L.load(), ats = [], taken = new Set();
    for (const x of all) if (x.k === 'news' && x.a !== 'undo') { ats.push(Date.parse(x.at)); for (const i of x.items || [x]) if (i.ref && i.ref.article) taken.add(i.ref.article); }
    const at = Date.parse(r.at), mine = Object.entries(f).filter(([key, x]) => x && !x.fixHeadline && !taken.has(key) && ['confirmed', 'fixed', 'bad'].includes(x.verdict) && with_(r, x.ts) && !ats.some(t => t !== at && t >= x.ts && t < at));
    if (mine.length !== 1) return null;         // none, or two so close that either could be it
    const [key, x] = mine[0], art = J(() => (state.news.items || []).find(a => articleKey(a) === key), null) || {};
    return { id: r.id, type: 'news', articleKey: key, url: /^https?:/.test(key) ? key : null, headline: x.headline || art.headline || '(no headline)', matchedTicker: x.originalTicker || null, allTickers: x.originalTicker ? [x.originalTicker] : [], source: art.source || null };
  }

  // ---------------------------------------------------------------- the rows made whole ----
  const isOld = r => r && r.old && r.a !== 'undo' && !r.items;
  const open = () => L.load().filter(r => isOld(r) && !r.miss);
  function whole(r, hit) {
    const s = answer(r, hit.card), rec = L.record(Object.assign({}, hit.card, { id: r.id }), Object.assign({}, s, { v: s.v || 'lost' }), r.at);
    if (!s.v) { delete rec.v; delete rec.a; delete rec.w; }
    rec.got = { q: hit.src, a: s.by || '' };
    if (hit.on) rec.got.on = hit.on;
    return rec;
  }
  const WHY = {
    between: 'It was asked and answered between two saves, so no saved copy has the question.',
    'no copy': 'No copy was saved before you answered it.',
    'not in it': "The last copy saved before your answer doesn't have the question.",
  };
  async function run(force) {
    if (st.busy || !L.owner()) return null;
    let rows = L.load().filter(r => isOld(r) && (force || !r.miss));
    if (!rows.length) return null;
    st.busy = true; st.err = ''; L.refresh();
    const found = new Map(), none = new Map(), budget = { files: FILES, asks: ASKS }, key = r => r.id + '@' + r.at, out = [];
    if (force) st.no = {};
    try {
      for (const src of ['xtrapp', 'feed', 'rest', 'same', 'holders']) {         // each row in each of its places, in this order, until one has it
        const no = st.no[src] = st.no[src] || new Map(), mine = rows.filter(r => { const p = places(r), i = p.indexOf(src), k = key(r); return i >= 0 && !found.has(k) && !no.has(k) && p.slice(0, i).every(x => st.no[x].has(k)); });
        if (!mine.length) continue;
        if (src === 'xtrapp' && !token()) { st.err = "This device has no GitHub token, so it can't read XTRAPP's saved copies. Add it in Home, Connections."; continue; }
        try { await look(src, mine, budget, found, no); } catch (e) { st.err = `Some saved copies couldn't be read (${e.message}). It tries again the next time you open this list.`; }
      }
      for (const r of rows) { const k = key(r), p = places(r); if (!found.has(k) && p.every(x => st.no[x] && st.no[x].has(k))) none.set(k, st.no[p[0]].get(k)); }   // in none of them. One that wasn't looked in yet leaves the row for the next go
      for (const k of ['person', 'holder']) {
        const mine = rows.filter(r => r.k === k && none.has(key(r)));
        if (mine.length) { const d = await decided(k, mine.map(r => r.id)); for (const r of mine) if (d.has(r.id)) { found.set(key(r), { card: d.get(r.id), src: 'decided' }); none.delete(key(r)); } }
      }
      for (const r of rows) {
        const k = key(r), card = found.get(k) || (r.k === 'news' && (none.has(k) || st.err) && (c => c && { card: c, src: 'fix' })(byTime(r)));
        if (card) out.push(whole(r, card));
        else if (none.has(k)) out.push(Object.assign({}, r, { miss: { at: new Date().toISOString(), why: none.get(k) } }));
      }
      if (out.length) L.replace(out);
    } finally { st.busy = false; st.at = Date.now(); }
    L.refresh();
    if (!st.err && out.length < rows.length && budget.asks < ASKS) soon(1500);                                                       // more than one go can read: on it goes
    if (out.some(r => !r.miss)) { try { if (typeof _xtrappSoon === 'function') _xtrappSoon('review'); } catch (e) {} }
    return { back: out.filter(r => !r.miss).length, not: out.filter(r => r.miss).length };
  }
  let timer = null;
  function soon(wait) {                         // after a sync and when the list opens; nothing to find = nothing asked of GitHub
    if (timer || st.busy || !L.owner() || !open().length || (st.err && Date.now() - st.at < 60000)) return;
    timer = setTimeout(() => { timer = null; run().catch(e => console.warn('[review] find:', e.message)); }, wait);
  }

  // the cards this device let go (an old answer, a full storage), fetched when they are wanted: -> how many are here now
  const can = (r, i) => !st.nope.has(i.id) && !!(fed(r) || token()) && r.k !== 'other';
  async function fetchCards(r, items) {
    const found = new Map(), none = new Map();
    try {
      for (const src of places(r)) await look(src, items.filter(i => !found.has(i.id + '@' + r.at)).map(i => ({ id: i.id, at: r.at })), { files: 6, asks: 6 }, found, none);
    } catch (e) { return 0; }
    for (const i of items) { const h = found.get(i.id + '@' + r.at); if (h) st.cards.set(i.id, h.card); else if (none.has(i.id + '@' + r.at)) st.nope.add(i.id); }
    return found.size;
  }

  // ---------------------------------------------------------------- what the list says ----
  const FROM = { xtrapp: on => `the question from the copy XTRAPP saved on ${day(on)}`, feed: on => `the question from the data checks saved on ${day(on)}`, sec: on => `the question from the SEC data's own list saved on ${day(on)}`,
    decided: () => 'the names from the answers the SEC data keeps', fix: () => 'the headline and the link from the ticker fix your answer saved' };
  const BY = { id: 'your answer was kept', fix: 'your answer from the ticker fix saved in the same press', tomb: 'your answer from the removal saved in the same press', thesis: 'your answer from the thesis itself', value: 'your answer from the value saved in the same press', post: 'your answer from the post you tracked',
    skip: 'your answer worked out: every other button would have saved something, and nothing was saved', stands: 'your answer worked out from what is still in place', gone: 'your answer worked out from the date the thesis was deleted', only: 'the only answer this kind of card takes', '': "your answer isn't in any saved copy, or a later change replaced it" };
  const GUESS = new Set(['skip', 'stands', 'gone', 'only']);
  function origin(r) { const g = r.got; return g && FROM[g.q] ? `Brought back: ${FROM[g.q](g.on)}, ${BY[g.a] || BY['']}.` : ''; }
  const btn = (label, call) => `<button class="btn btn-ghost" style="font-size:10px" onclick="${call}">${label}</button>`;
  const js = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  function help(r) {                            // under a row that is short of something: look again, open the company, close it as checked
    const T = r.t && /^[A-Z0-9.^=-]{1,12}$/.test(r.t) ? r.t : '';
    return (r.old ? btn('Look again', 'ReviewFind.again()') : '') + (T ? btn(`Open ${T}`, `ReviewFind.company('${js(T)}')`) : '') + btn('I checked it', `ReviewFind.checked('${js(r.id)}','${js(r.at)}')`);
  }
  function checked(id, at) {                    // your word that nothing is left to fix: it stops being a fault, the record stays
    if (!L.owner()) return;
    const r = L.load().find(x => x.id === id && x.at === at);
    if (r) { L.replace([Object.assign({}, r, { ack: new Date().toISOString() })]); L.refresh(); try { if (typeof _xtrappSoon === 'function') _xtrappSoon('review'); } catch (e) {} }
  }
  const again = () => run(true).catch(e => console.warn('[review] find:', e.message));
  function company(t) { try { if (typeof openTickerInValuation === 'function') openTickerInValuation(t); } catch (e) {} }

  // ---------------------------------------------------------------- is this tab older than the site? ----
  const ours = /(?:^|\/)(app|reviewlog|reviewundo|reviewfind|datareview|newtickers|newsfix)\.js\?v=([\w.-]+)/;
  const versions = list => { const o = {}; for (const s of list) { const m = ours.exec(s || ''); if (m) o[m[1]] = m[2]; } return o; };
  async function newer() {                      // at most every 15 minutes, while Review is open, on the owner's device
    if (!L.owner() || st.stale || Date.now() - st.checked < 9e5) return st.stale;
    st.checked = Date.now();
    try {
      const mine = versions([...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')));
      if (!mine.app) return false;
      const r = await fetch(`index.html?_=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return false;
      const live = versions([...(await r.text()).matchAll(/<script[^>]* src="([^"]+)"/g)].map(m => m[1]));
      st.stale = !!live.app && Object.keys(live).some(k => live[k] !== mine[k]);
      if (st.stale) { const el = document.getElementById('rvl-top'); if (el) el.innerHTML = L.top(); }
    } catch (e) {}
    return st.stale;
  }
  const oldTab = () => (st.stale ? `<div style="border:1px solid var(--amber);border-radius:3px;padding:9px 11px;margin:0 0 12px;font-family:var(--mono);font-size:11px;line-height:1.55;color:var(--ink)">A newer Valuatio is out. Reload this tab before you answer, so every answer is saved the newest way. <button class="btn" style="font-size:10px;margin-left:6px" onclick="location.reload()">Reload</button></div>` : '');

  L.found = { origin, help, soon, state: st, guess: r => !!(r.got && GUESS.has(r.got.a)), why: r => (r.miss && WHY[r.miss.why]) || '', oldTab, newer, card: id => st.cards.get(id) || null, can };
  window.ReviewFind = { VER, run, fetchCards, again, checked, company, answer, newer, soon, state: st };
})();
