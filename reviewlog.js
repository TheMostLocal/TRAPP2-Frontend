// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   reviewlog.js      (index.html loads it before app.js uses it - the Review hub, datareview.js)
//
//  z369 (Claude Duet) - REVIEW'S ANSWERED ITEMS (owner 12-30: "I need to see a page for all accepted review items as
//  well" "Or declinjed" · "Build the page now" · "This will only be a permission for Admin"; STATUS §1r entries 168, 169).
//  Until z369 a decision left only its id and a time (reviewResolved, 120 days). Now each one keeps its record:
//    { id, at      the item's id and when it left Review (= reviewResolved[id]) - together the record's key
//      k, t        the kind of item, the company
//      q, x        what was asked, what the card showed (names, values)
//      v           'yes' accepted (what was shown or in place stands) · 'no' declined (turned down) · 'chg' you put something
//                  else in · 'seen' reviewed or skipped, no yes or no · 'none' left Review without an answer
//      a, w        the answer as a code ('same', 'different', 'yes', 'no', 'approve' ...) and in plain words
//      how         'bulk' when one press decided several items (absent: one by one). One press is one record per kind and answer:
//                  items [{ id, t, q, w, ref }] are the cards it decided (n = how many, once a device has let the list go)
//      ref         what an undo needs: {names} · {fix: ["stmt|date|field"]} (FinMerge.clearFix) · {fields} (clearOverrideField)
//                  · {thesis} · {article} · {key, action}
//      more        details you gave beside the answer, each optional: {role, status: 'current' | 'former', from, to, source: an https
//                  link, note} - the holder card's role (its own build) says them with the answer: say(id, { v, a, w, more })
//      left        fields of the same card still open after this answer (the card stayed in Review)
//      c           the card itself, short (keep()), so that it can go back to Review: 30 days, the newest 300,000 characters
//      got         z388: this answer had been saved without its question, and both came back from another copy: { q: 'xtrapp' | 'feed' |
//                  'fix', on: when that copy was saved, a: what the answer was read from } (reviewfind.js)
//      miss        z388: on such a row that is in no copy: { at, why }        ack   you said you checked it: no fault any more
//      of          on an undo ('a: undo', v 'back'): the time of the answer that was taken back; items [{ id, of }] for a bulk press;
//                  p: 1 = it answered part of a card (left), so only those fields came back
//      old         1 = decided before z369: rebuilt from the id and the time, nothing else was saved
//      s           1 = shortened on this device to save space (XTRAPP keeps the whole record) }
//  The store: localStorage valuatio.reviewHistory.v1, an array; it rides in XTRAPP (private) as reviewHistory. Nothing cuts it
//  by age. Two devices' lists are joined, never replaced: on load (fetchXtrappData), and before a push replaces the file
//  (app.js _xtKeepHistory). reviewResolved itself is unchanged - TRAPP2-ANALYTICS people_review.py reads its exact ids.
//
//  z384 - THE UNDO (owner 12-30: "allow a reverse or edit function ... please allow me to reverse or throw back in to review
//  whatever works best"; reviewundo.js has the buttons and what each answer changed). The list only grows: taking an answer
//  back is one more record, a 'undo', and an answer counts only if it is newer than the item's newest undo. live() applies
//  that to reviewResolved, so neither another device nor an older XTRAPP file can bring an answer back; settle() puts the
//  answers this list knows into a reviewResolved that lacks them. An item shows once, as it stands: its newest answer, with
//  the ones before it under it; one that was put back has its own chip and is no longer counted as answered.
//
//  z388 - NO ROW WITHOUT ITS CONTEXT (owner 12-30: "it shouldn't be leaving the context out again ... The admin is the fixer").
//  reviewfind.js brings back what was saved without its question. lacks() says what an answered item is short of (the question,
//  your answer, a way back); one that is short of anything is a fault: it has its own chip here, a line on top of Review, and
//  faults() lists it for any admin page: [{ id, at, k, kind, t, q, lacks: [...], why }]; showFaults() opens them here.
//
//  z403 - A SKIPPED ARTICLE STAYS AWAY. A news card's id is the moment it was queued, so 'decided' said nothing about the article: each
//  news load made a new card for one you had skipped. skipped(article's key) reads the history: true while the newest word on that
//  article's skip is the skip, false once it was put back. Another article about the same company has its own key and comes in.
//  sk: the article's key as a short code, on a record that was shortened (the link itself is long; XTRAPP keeps it).
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ReviewLog) return;

  const VER = 'z403', KEY = 'valuatio.reviewHistory.v1';
  const ROOM = 300000;                          // characters on a device before the oldest records are shortened (to about 200 each; localStorage is shared with the whole app)
  const WHOLE = 100;                            // the newest records are never shortened
  const PAGE = 30;
  const CARD = { days: 400, room: 300000, max: 3000 };  // z384: how long, how much and how big a card is kept (z388: 30 days was too short, only the room counts now)
  const KIND = { person: 'One person or two', name: 'Which is the last name', holder: 'Role at the company', missing: 'Missing figure', manual: "Your value vs the SEC's",
    disagree: 'SEC vs Yahoo', symbols: 'Ticker lists', xchk: 'Google Sheet check', ledger: 'Bot ledger', wrap: 'Market Wrap check', fin: 'Financials check',
    fieldEdit: 'Field edit', leadershipEdit: 'Leadership edit', news: 'News ticker', newsFix: 'News fix', newsRemoved: 'Removed article', newsReport: 'Reported article',
    thesis: 'Thesis', sentiment: 'Post: bull or bear', ticker: 'Post: which ticker', grade: 'Reported ticker', newticker: 'New ticker from the news', company: 'Company event' };
  const ANS = {                                 // one group per answer, in the order of the filter
    yes: { label: 'Accepted', mark: '✓', color: 'var(--pos)' },
    no: { label: 'Declined', mark: '✕', color: 'var(--neg)' },
    chg: { label: 'Changed', mark: '✎', color: 'var(--amber)' },
    vague: { label: 'Not specific enough', mark: '≈', color: 'var(--amber)' },            // z402: a last name alone
    back: { label: 'Put back', mark: '↩', color: 'var(--ink-dim)' },                      // z384
    seen: { label: 'Reviewed', mark: '•', color: 'var(--ink-dim)' },
    skip: { label: 'Skipped', mark: '»', color: 'var(--ink-dim)' },                       // z403: a = 'skip', apart from what you marked reviewed
    lost: { label: 'Answer not saved', mark: '?', color: 'var(--ink-faint)' },
    none: { label: 'Left without an answer', mark: '–', color: 'var(--ink-faint)' },
  };
  const SAID_NEW = { yes: 'Accepted', no: 'Not for the app' };                          // z376: newticker:<T>#yes / #no
  const SAID = { same: ['yes', 'Same person'], different: ['no', 'Different people'], yes: ['yes', 'Has a role'], no: ['no', 'No role'], vague: ['vague', 'Not specific enough'], unsure: ['seen', "Can't tell, shown as filed"] };
  const saidBy = a => SAID[a] || ['yes', `Last name ${String(a).slice(5).replace(/(^|-)([a-z])/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())}`];      // z402: 'last-chen'
  // z396: the holder question asks for the role, not 'is X management?' (Collin 12-30). Answers stored before keep their words and codes; the rows read them in the new ones.
  const askRole = (name, t) => `Does ${name} have a role at ${t}, and what is it?`;     // = datareview.js's
  const ROLE_SAID = { 'Management': 'Has a role', 'Outside holder': 'No role', 'Not counted as management': 'Not counted in the score' };
  const asked = (id, q) => (/^holder:/.test(id) ? String(q || '').replace(/^([A-Z0-9][A-Z0-9.-]*): is (.+?) management\?/, (m, t, name) => askRole(name, t)) : q || '');
  const answered = (id, w) => (/^(?:bulk:)?holder:/.test(id) && ROLE_SAID[w]) || w || '';
  const st = { view: 'open', ans: 'all', kind: 'all', q: '', limit: PAGE, err: '', now: {} };   // now: what you just took back or changed, by row (nowKey): { say, at: the place it keeps on screen }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  const val = v => (v == null || v === '' ? '—' : typeof v === 'object' ? clip(JSON.stringify(v), 60) : clip(v, 60));
  const figure = v => {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    const a = Math.abs(v);
    return a >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : a >= 1e4 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2);
  };
  const ok = r => !!(r && typeof r === 'object' && typeof r.id === 'string' && r.id && isFinite(Date.parse(r.at)));
  const keyOf = r => r.id + '@' + r.at;
  const mark = s => {                           // z403: a text as 11 letters or so (53 bits), the same on every device
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  const isSkip = r => r.a === 'skip' && r.v === 'seen';
  const nowKey = r => keyOf(r) + (r.g === 'back' ? '#back' : '');
  const many = r => (Array.isArray(r.items) ? r.items.length : r.n || 1);   // a press over 400 cards is 400 answers
  const byTime = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // ---------------------------------------------------------------- the store ----
  let seen = { raw: null, list: [] }, held = null;   // held: the list when this browser's storage refused it (it still goes to XTRAPP)
  function load() {
    if (held) return held.slice();
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) {}
    if (raw !== seen.raw) {
      let l = [];
      try { l = JSON.parse(raw || '[]'); } catch (e) {}
      seen = { raw, list: (Array.isArray(l) ? l : []).filter(ok).map(r => { if (!r.old || !ID_NAMED.test(r.q || '')) return r; const o = Object.assign({}, r); delete o.q; return o; }) };
    }
    return seen.list.slice();
  }
  function shorten(list, room) {                // the oldest first: the card's details go, what it was, the company, the answer and the date stay
    const out = list.slice().sort(byTime);
    let size = JSON.stringify(out).length;
    for (let i = 0; i < out.length - WHOLE && size > room; i++) {     // z384: the kept cards first (XTRAPP has them)
      if (!cardSize(out[i])) continue;
      const n = bare(out[i]);
      size += JSON.stringify(n).length - JSON.stringify(out[i]).length;
      out[i] = n;
    }
    for (let i = 0; i < out.length - WHOLE && size > room; i++) {
      const r = out[i];
      if (r.s || r.old || r.a === 'undo') continue;
      const n = Object.assign({}, r, { s: 1 }, r.q ? { q: clip(r.q, 90) } : {});
      delete n.x;
      if (isSkip(r) && r.ref && r.ref.article) n.sk = mark(String(r.ref.article));      // z403: it still keeps its article away
      if (n.ref && !n.ref.fix && !n.ref.fields && !n.ref.thesis) delete n.ref;   // names are in the id; a link is long
      if (n.items) n.items = n.items.map(x => { const y = { id: x.id }; if (x.t) y.t = x.t; if (x.q) y.q = clip(x.q, 40); return y; });
      size += JSON.stringify(n).length - JSON.stringify(r).length;
      out[i] = n;
    }
    for (let i = 0; i < out.length - WHOLE / 10 && size > room; i++) {   // still too long: the lists of the oldest bulk presses, down to their count
      if (!out[i].items || out[i].a === 'undo') continue;
      const n = Object.assign({}, out[i], { n: out[i].items.length, s: 1 });
      delete n.items;
      size += JSON.stringify(n).length - JSON.stringify(out[i]).length;
      out[i] = n;
    }
    return out;
  }
  function save(list) {
    let l = list.filter(ok).sort(byTime);
    if (JSON.stringify(l).length > ROOM) l = shorten(l, ROOM * 0.9);
    for (const room of [0, ROOM / 3]) {
      try {
        const x = room ? shorten(l, room) : l, raw = JSON.stringify(x);
        localStorage.setItem(KEY, raw);
        seen = { raw, list: x }; held = null; st.err = '';
        return true;
      } catch (e) { /* storage full: once more, shorter */ }
    }
    held = l;
    st.err = "This browser's storage is full, so new answers are kept only until you close the page. They still go to XTRAPP when it syncs.";
    return false;
  }
  // Two lists -> one: every record of both; of two copies of one record the fuller is kept, whichever list it came from.
  function better(a, b) {
    const n = r => (r.old ? 0 : r.s ? 1 : 2);
    if (n(a) !== n(b)) return n(a) > n(b) ? a : b;
    const x = JSON.stringify(a), y = JSON.stringify(b);
    return x.length !== y.length ? (x.length > y.length ? a : b) : (x >= y ? a : b);
  }
  function merge(a, b) {
    const m = new Map();
    for (const r of [].concat(Array.isArray(a) ? a : [], Array.isArray(b) ? b : [])) {
      if (!ok(r)) continue;
      const k = keyOf(r);
      m.set(k, m.has(k) ? better(m.get(k), r) : r);
    }
    const full = {};
    for (const r of m.values()) if (!r.old && r.a !== 'undo') for (const x of r.items || [r]) (full[x.id] = full[x.id] || []).push(Date.parse(r.at));
    // a date-only row whose real record has arrived from the other device goes (a long bulk press takes minutes)
    return trim([...m.values()].filter(r => !(r.old && (full[r.id] || []).some(t => Math.abs(t - Date.parse(r.at)) < 600000))).sort(byTime));
  }
  // z384: the cards. Kept while they are young and fit; the same rule on every device, so two lists agree on what is left.
  const cardSize = r => (r.c ? JSON.stringify(r.c).length : 0) + (r.items || []).reduce((n, x) => n + (x.c ? JSON.stringify(x.c).length : 0), 0);
  const off = r => { const o = Object.assign({}, r); delete o.c; return o; };
  const bare = r => (r.items ? Object.assign(off(r), { items: r.items.map(x => (x.c ? off(x) : x)) }) : off(r));
  function trim(list) {
    const from = new Date(Date.now() - CARD.days * 864e5).toISOString();
    let room = CARD.room;
    for (let i = list.length - 1; i >= 0; i--) {
      const size = cardSize(list[i]);
      if (size && (list[i].at < from || (room -= size) < 0)) list[i] = bare(list[i]);
    }
    return list;
  }
  const FEED = new Set(['person', 'name', 'holder', 'missing', 'manual', 'disagree', 'symbols', 'xchk', 'ledger', 'wrap', 'fin', 'newticker', 'company']);   // the data-check cards
  const SKIP = new Set(['id', 'feed', 'feedAt', 'queuedAt', 'back', '_dedupe']);
  const SAME = { t: r => r.t, q: r => r.q, x: r => r.x, n: r => (r.ref || {}).names, u: r => (r.ref || {}).article };
  function keep(it, r) {                        // the card without what the record already says: c['='] names those parts
    const c = {}, same = {};
    if (it.type !== (FEED.has(r.k) ? 'dataCheck' : r.k)) c.type = it.type;
    if (it.type === 'dataCheck' && it.kind !== r.k) c.kind = it.kind;
    for (const [k, v] of Object.entries(it)) {
      if (v == null || v === '' || k === 'type' || k === 'kind' || SKIP.has(k) || (Array.isArray(v) && !v.length)) continue;
      const m = Object.keys(SAME).find(s => { const w = SAME[s](r); return w != null && JSON.stringify(w) === JSON.stringify(v); });
      if (m) same[k] = m;
      else if (k === 'stories' && Array.isArray(v)) c[k] = v.slice(0, 1);
      else if (k === 'thesis' && v && typeof v === 'object') { c[k] = Object.assign({}, v); delete c[k].snapshots; }
      else c[k] = v;
    }
    if (Object.keys(same).length) c['='] = same;
    return JSON.stringify(c).length <= CARD.max ? c : null;
  }
  function card(r, k) {                         // the card back from the record (k: the kind, for one item of a bulk press), or null
    if (!r || !r.c) return null;
    const it = Object.assign({ id: r.id, type: FEED.has(k || r.k) ? 'dataCheck' : k || r.k }, FEED.has(k || r.k) ? { kind: k || r.k } : null, r.c);
    for (const [f, m] of Object.entries(it['='] || {})) if (SAME[m]) it[f] = SAME[m](r);
    delete it['='];
    if (it.type === 'dataCheck' && !it.kind) it.kind = k || r.k;     // a kind this file doesn't know yet
    if (it.type !== 'dataCheck' && it.key && it.options) it._dedupe = `${it.type}:${it.key}`;
    return it;
  }

  // z384: what stands. Every item's newest answer and newest undo, from the whole list, worked out once per change of it.
  const ASK = /^((?:person|holder|newticker|name):.+)#(same|different|vague|yes|no|unsure|last-[a-z-]+)$/;      // = TRAPP2-ANALYTICS review_state.py ANSWER
  let ix = { of: null };
  const each = r => r.items || (r.n ? [] : [r]);                      // n: a press whose list this device has let go
  function index() {                            // open: the newest undo of an item · undone: the same, of a whole card · part: of some of its fields, by answer
    const l = held || (load(), seen.list);
    if (ix.of === l) return ix;
    const x = { of: l, last: new Map(), open: new Map(), undone: new Map(), part: new Map(), past: new Map(), rows: null, skip: new Set(), sk: new Set() };
    const up = (m, k, v) => { if (!(m.get(k) >= v)) m.set(k, v); };
    for (const r of l) for (const i of each(r)) {
      if (r.a !== 'undo') { if (!r.left && r.v !== 'none') up(x.last, i.id, r.at); continue; }
      up(x.open, i.id, r.at);
      if (i.p) up(x.part, i.id + '@' + i.of, r.at); else up(x.undone, i.id, r.at);
    }
    ix = x;
    for (const r of l) if (r.a !== 'undo' && !r.left && r.v !== 'none') for (const i of each(r)) if (x.last.get(i.id) > r.at) x.past.set(i.id, (x.past.get(i.id) || []).concat({ at: r.at, w: answered(i.id, i.w || r.w), back: putBack(i.id, r) }));
    for (const r of l) if (isSkip(r) && !r.items && !putBack(r.id, r)) { if (r.ref && r.ref.article) x.skip.add(String(r.ref.article)); else if (r.sk) x.sk.add(r.sk); }   // z403
    return ix;
  }
  const putBack = (id, r) => { const t = r.left ? index().part.get(id + '@' + r.at) : index().undone.get(id); return t > r.at ? t : ''; };   // when this answer was taken back, or ''
  function skipped(key) {                       // z403: did you skip this article, and is that still your word on it?
    if (!key || !owner()) return false;
    const x = index();
    return x.skip.has(String(key)) || (x.sk.size > 0 && x.sk.has(mark(String(key))));
  }
  function rows() {                             // the list as it is shown, newest first: an item once, a bulk press without what has moved on
    const x = index();
    if (x.rows) return x.rows;
    const out = [], over = (id, r) => !r.left && r.v !== 'none' && x.last.get(id) > r.at;
    for (const r of x.of.slice().sort(byTime).reverse()) {
      if (r.a === 'undo') continue;
      if (!r.items) { if (!over(r.id, r)) out.push(putBack(r.id, r) ? Object.assign({}, r, { g: 'back' }) : r); continue; }
      const here = r.items.filter(i => !over(i.id, r)), stay = here.filter(i => !putBack(i.id, r)), back = here.filter(i => putBack(i.id, r));
      if (stay.length) out.push(stay.length === r.items.length ? r : Object.assign({}, r, { items: stay, of: r.items.length }));
      if (back.length) out.push(Object.assign({}, r, { items: back, of: r.items.length, g: 'back' }));
    }
    return (x.rows = out);
  }
  function live(map) {                          // reviewResolved as it stands: without what was put back, and of two answers to one question the newer
    const u = index().open, out = {}, best = new Map();
    for (const [k, at] of Object.entries(map || {})) {
      const m = k.includes('#') ? ASK.exec(k) : null, id = m ? m[1] : k;
      if (u.has(id) && !(at > u.get(id))) continue;
      if (m) { const b = best.get(id); if (b && b.at >= at) continue; if (b) delete out[b.k]; best.set(id, { k, at }); }
      out[k] = at;
    }
    return out;
  }
  function settle(map, list) {                  // reviewResolved with every decision this list knows, the newest of each item last
    const out = Object.assign({}, map), from = new Date(Date.now() - 120 * 864e5).toISOString();
    const codes = new Map(), note = k => { const m = ASK.exec(k); if (m) codes.set(m[1], (codes.get(m[1]) || new Set()).add(k)); };       // z402: a name's codes aren't a fixed list
    Object.keys(out).forEach(note);
    const clear = (id, at) => { for (const k of codes.get(id) || []) if (out[k] <= at) delete out[k]; };
    for (const r of (Array.isArray(list) ? list : []).filter(ok).sort(byTime)) {
      if (r.left || r.at < from) continue;
      for (const i of each(r)) {
        if (r.a === 'undo') { if (out[i.id] <= r.at) delete out[i.id]; clear(i.id, r.at); continue; }
        if (!(out[i.id] >= r.at)) out[i.id] = r.at;
        if (r.a && ASK.test(`${i.id}#${r.a}`) && ![...(codes.get(i.id) || [])].some(k => out[k] > r.at)) { clear(i.id, r.at); out[`${i.id}#${r.a}`] = r.at; note(`${i.id}#${r.a}`); }
      }
    }
    return out;
  }
  function undo(list) {                         // [{ r, i }] = a record and the item of it to take back -> the new record
    const now = new Date(Math.max(Date.now(), ...list.map(h => Date.parse(index().last.get(h.i.id) || h.r.at) + 1))).toISOString(), a = list[0];
    const rec = { at: now, k: a.r.k, v: 'back', a: 'undo', w: 'Put back in Review' };
    const one = h => Object.assign({ id: h.i.id, of: h.r.at }, h.r.left ? { p: 1 } : null);
    return add(list.length === 1 && !a.r.items ? Object.assign(one(a), { t: a.i.t }, rec) : Object.assign({ id: `undo:${a.i.id}`, how: 'bulk', items: list.map(one) }, rec));
  }
  function mergeIn(remote) {                    // XTRAPP's list, on load -> did this device learn anything?
    const mine = load(), all = merge(mine, remote);
    const news = JSON.stringify(all) !== JSON.stringify(mine);
    if (news) {
      save(all);
      try {                                     // z384: another device's newer answer, or its undo, decides here too
        if (typeof loadReviewResolved === 'function' && typeof saveReviewResolved === 'function') saveReviewResolved(settle(loadReviewResolved(), all));
      } catch (e) {}
    }
    if (absorb() || news) refresh();
    if (api.found) api.found.soon(5000);        // z388: an old tab or another device may have sent answers without their question
    return news;
  }
  function add(rec) {
    const r = Object.assign({}, rec, { at: (rec && rec.at) || new Date().toISOString() });
    if (!ok(r)) return null;
    for (const k of Object.keys(r)) if (r[k] == null || r[k] === '') delete r[k];
    save(merge(load(), [r]));
    return r;
  }

  function replace(recs) {                      // z388: the same answers with more to say (reviewfind.js): each takes the place of its row
    const m = new Map(recs.filter(ok).map(r => [keyOf(r), r]));
    return save(trim(load().map(r => m.get(keyOf(r)) || r).sort(byTime)));
  }

  // ---------------------------------------------------------------- what a card was ----
  const kindOf = it => (it.type === 'dataCheck' ? (KIND[it.kind] ? it.kind : it.source === 'Market Wrap' ? 'wrap' : it.area === 'Financials' ? 'fin' : it.kind || 'wrap') : it.type || 'other');
  const kindLabel = k => KIND[k] || String(k || 'Other').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
  const fieldName = f => `${f.label || f.field} (${String(f.stmt || '').endsWith('Quarterly') ? 'quarter' : 'year'} ending ${f.period})`;
  function describe(it) {
    const v = it.values || {};
    switch (kindOf(it)) {
      case 'person': return { q: it.label, x: String(it.detail || '').split(/\. The SEC leadership /)[0] || (it.names || []).join(' · '), ref: Array.isArray(it.names) ? { names: it.names } : null };
      case 'name': return { q: it.label, x: String(it.detail || '').split(/\. Until you say, /)[0], ref: it.name ? { names: [it.name] } : null };      // z402
      case 'holder': return { q: asked(it.id, it.label), x: `${it.name || ''}${typeof it.pct === 'number' ? `, ${it.pct.toFixed(1)}% of ${it.ticker || 'the company'}` : ''}`, ref: it.name ? { names: [it.name] } : null };
      case 'manual': return { q: it.label, x: `Yours ${figure(v.manual)} · SEC ${figure(v.sec)}${typeof v.yahoo === 'number' ? ' · Yahoo ' + figure(v.yahoo) : ''}`, ref: it.fixKey ? { fix: [it.fixKey] } : null };
      case 'disagree': return { q: it.label, x: `SEC ${figure(v.sec)} · Yahoo ${figure(v.yahoo)}` };
      case 'missing': return { q: it.label, x: (it.fields || []).map(fieldName).join(' · ') };
      case 'symbols': return { q: it.label, x: (it.lines || []).map(l => `${l.listed || l.symbol}: ${l.suggest}`).join(' · ') };
      case 'sentiment': case 'ticker': return { q: `"${it.text || ''}"`, x: [it.author, it.primaryTicker && 'ticker ' + it.primaryTicker, it.priceTarget != null && 'target $' + it.priceTarget, it.brainGuess && `the model read ${it.brainGuess}`].filter(Boolean).join(' · ') };
      case 'news': return { q: it.headline, x: `Matched to ${it.matchedTicker || 'no ticker'}${!it.matchedTicker && (it.allTickers || []).length ? ` (seen: ${it.allTickers.slice(0, 6).join(', ')})` : ''}${it.suggestedTicker ? `, ${it.suggestedTicker} suggested` : ''}${it.source ? ' · ' + it.source : ''}`, ref: it.articleKey && it.articleKey.length <= 300 ? { article: it.articleKey } : null };
      case 'thesis': return { q: it.sourceText ? `"${it.sourceText}"` : `${it.ticker || ''} thesis`, x: `Read as ${it.ticker || '?'} ${it.direction || ''} $${it.strike} by ${String(it.targetDate || '—').slice(0, 10)}`, ref: it.thesisId ? { thesis: it.thesisId } : null };
      case 'fieldEdit': {
        const ch = Array.isArray(it.changes) && it.changes.length ? it.changes : it.field ? [{ field: it.field, oldValue: it.oldValue, newValue: it.value }] : [];
        return { q: `Edit to ${it.ticker || 'a company'}: ${ch.map(c => c.label || c.field).join(', ')}`, x: ch.map(c => `${c.label || c.field}: ${val(c.oldDisplay != null ? c.oldDisplay : c.oldValue)} → ${val(c.newDisplay != null ? c.newDisplay : c.newValue)}`).join(' · '), ref: ch.length ? { fields: ch.map(c => c.field) } : null };
      }
      default: return { q: it.label || it.reason || it.headline || it.text, x: [it.detail, it.value != null ? 'value ' + val(it.value) : ''].filter(Boolean).join(' · '), ref: it.key && String(it.key).length <= 300 ? { key: it.key } : null };
    }
  }

  // ---------------------------------------------------------------- the decisions ----
  // say() names the answer, then the item leaves the queue (saveReviewQueue -> took()) in the same breath. An item that leaves
  // with nothing said is written down as just that: no answer is ever guessed.
  const said = new Map(), prior = new Map();
  const was = (id, data) => { prior.set(String(id), data); Promise.resolve().then(() => prior.clear()); };   // z384: what a button is about to delete
  let press = null;                             // the records of one bulk press, saved together when it ends
  function bulk(on) {
    if (on) { if (!press) { press = []; Promise.resolve().then(() => bulk(false)); } return; }   // ends with the press, even if it broke off
    const recs = press; press = null;
    if (recs && recs.length) save(merge(load(), group(recs)));
  }
  const ALL = { yahoo: "Used Yahoo's figures", suggested: 'Used the suggested values', keep: 'Kept the value in place' };
  function group(recs) {                        // one record per kind and answer; a press that decided one card is that card's record
    const by = new Map();
    for (const r of recs) { const k = [r.k, r.v, r.a].join('|'); if (r.left || r.old) by.set(keyOf(r), [r]); else by.set(k, (by.get(k) || []).concat(r)); }
    return [...by.values()].map(l => {
      if (l.length === 1) return Object.assign({}, l[0], { how: 'bulk' });
      const head = w => String(w || '').split(/[:.] /)[0], w = l.every(r => r.w === l[0].w) ? l[0].w : ALL[l[0].a] || (l.every(r => head(r.w) === head(l[0].w)) ? head(l[0].w) : 'Several answers');
      return { id: `bulk:${l[0].k}:${l[0].id}`, at: l[0].at, k: l[0].k, v: l[0].v, a: l[0].a, w, how: 'bulk', items: l.map(r => {
        const x = { id: r.id }, ref = r.ref && (r.ref.fix || r.ref.fields || r.ref.thesis || r.ref.was || (r.c && (r.ref.article || r.ref.names))) ? r.ref : null;
        if (r.t) x.t = r.t;
        if (r.q) x.q = clip(r.q, 90);
        if (r.c) { const c = keep(card(r), Object.assign({ k: r.k, ref }, x)); if (c) x.c = c; }          // z384
        if (r.w !== w && (ref || ALL[r.a] === w || w === 'Several answers')) x.w = clip(r.w, 140);
        if (ref) x.ref = ref;
        return x;
      }) };
    });
  }
  function say(id, s) {
    said.set(String(id), s || {});
    Promise.resolve().then(() => said.clear());  // meant for this press only
  }
  const MORE = { role: 120, status: 7, from: 20, to: 20, source: 300, note: 240 };
  function extras(m) {                          // the optional details, cleaned: nothing empty, a link only as https, current / former only
    const o = {};
    for (const k of Object.keys(MORE)) { const t = m && m[k] != null ? clip(m[k], MORE[k]) : ''; if (t) o[k] = t; }
    if (o.status && !/^(current|former)$/.test(o.status)) delete o.status;
    if (o.source && !/^https:\/\/[^\s"'<>]+$/.test(o.source)) delete o.source;
    return Object.keys(o).length ? o : null;
  }
  function record(it, s, at) {
    const d = describe(it), old = prior.get(String(it.id));
    const ref = Object.assign({}, d.ref, s && s.ref, old && JSON.stringify(old).length <= CARD.max ? { was: old } : null);
    const r = { id: String(it.id), at, k: kindOf(it), t: it.ticker || it.matchedTicker || it.primaryTicker || (it.type === 'news' && (/^Ticker fixed to ([^,\s]+)/.exec((s && s.w) || '') || [])[1]) || '', q: clip(d.q, 220), x: clip(d.x, 240), v: (s && s.v) || 'none', a: (s && s.a) || '',
      w: clip((s && s.w) || 'Left Review without an answer', 300), left: (s && s.left) || null, ref: Object.keys(ref).length ? ref : null, more: extras(s && s.more) };
    if (r.k === 'missing' && s && s.ref) r.x = '';   // the answer names the same fields
    for (const k of Object.keys(r)) if (r[k] == null || r[k] === '') delete r[k];
    if (r.v !== 'none') { const c = keep(it, r); if (c) r.c = c; }   // z384
    return r;
  }
  function took(items, at) {                    // items that just left the queue for good
    const recs = (items || []).filter(it => it && it.id != null).map(it => { const s = said.get(String(it.id)); said.delete(String(it.id)); return record(it, s, at); });
    if (press) press.push(...recs); else if (recs.length) save(merge(load(), recs));
    return recs;
  }
  function part(it, s) {                        // some of a card's fields answered, the rest still open
    if (!it || it.id == null) return;
    const r = record(it, s, new Date().toISOString());
    if (press) press.push(r); else save(merge(load(), [r]));
  }

  // ---------------------------------------------------------------- decided before z369 ----
  // reviewResolved kept an id and a time: the kind and the company are in the id, the answer only for 'one person or two' and holders.
  // A person's or a holder's id holds the words of the name sorted A to Z ('stedke-trevor' is Trevor J. Stedke), so it is never shown as a name
  // (owner 12-30 16:16: "also his namewould be Trevor Stedke not the opposite way"): idWords() gives the words, for a row whose names aren't back.
  const ID_NAMED = /\(the names? as the item's id spells (?:them|it)\)$/;      // how z369 to z384 wrote it
  const idWords = id => { const m = /^(?:person|holder|name):[^:]+:(.+)$/.exec(id); return m ? m[1].split('+').map(k => k.split('-').filter(Boolean).join(', ')) : null; };
  function fromId(id) {
    let m;
    if ((m = /^person:([^:]+):([^+]+)\+(.+)$/.exec(id))) return { k: 'person', t: m[1] };
    if ((m = /^(holder|name):([^:]+):(.+)$/.exec(id))) return { k: m[1], t: m[2] };
    if ((m = /^company:([^:]+):/.exec(id))) return { k: 'company', t: m[1] };
    if ((m = /^newticker:(.+)$/.exec(id))) return { k: 'newticker', t: m[1], q: `${m[1]}: add it to the app? The news named it, and no book had it` };
    if ((m = /^fin:([^:]+):([^:]+)/.exec(id))) return { k: KIND[m[2]] ? m[2] : 'fin', t: m[1] };
    if ((m = /^xchk:([^:]+):([^:]+)/.exec(id))) return { k: 'xchk', t: m[1], q: `${m[1]}: ${{ eps: 'EPS', revenue: 'revenue', shares: 'shares' }[m[2]] || m[2]} against your Google Sheet` };
    if ((m = /^ledger:([A-Z0-9.]+(?:-[A-Z])?)-\d{4}-\d{2}-\d{2}/.exec(id))) return { k: 'ledger', t: m[1] };
    if (/^ledger:/.test(id)) return { k: 'ledger' };
    if ((m = /^symbols:([^:]+)/.exec(id))) return { k: 'symbols', q: `${m[1]}'s ticker list` };
    if ((m = /^wrap:(.+?)(?::(\d{4}-\d{2}-\d{2}))?$/.exec(id))) return { k: 'wrap', q: `Check "${m[1]}"${m[2] ? ', session ' + m[2] : ''}` };
    if ((m = /^rev-fieldedit-(.+)-\d{10,}$/.exec(id))) return { k: 'fieldEdit', t: m[1] };
    if (/^rev-\d{10,}$/.test(id)) return { k: 'fieldEdit', q: 'A field edit. A newer edit may have replaced it before you answered.' };
    if ((m = /^rev-([A-Za-z]+)-\d{10,}$/.exec(id))) return { k: m[1] };
    return { k: 'other' };
  }
  function absorb(resolved) {                   // ids with no record yet -> date-only rows, so the 120-day cut can't take them any more
    const res = resolved || (typeof loadReviewResolved === 'function' ? loadReviewResolved() : {}), mine = load();
    const have = new Set(mine.filter(r => !r.left).flatMap(r => [r.id].concat((r.items || []).map(x => x.id)))), ids = {};
    for (const [k, at] of Object.entries(res || {})) {
      const m = ASK.exec(k), id = m ? m[1] : k;
      const e = ids[id] = ids[id] || { at: null, said: [] };
      if (m) e.said.push([m[2], at]); else e.at = at;
    }
    const recs = [];
    for (const [id, e] of Object.entries(ids)) {
      if (have.has(id)) continue;
      const base = Object.assign({ id }, fromId(id), { old: 1 });
      if (!e.said.length) recs.push(Object.assign({}, base, { at: e.at }));
      else for (const [a, at] of e.said) recs.push(Object.assign({}, base, { at: e.said.length === 1 && e.at ? e.at : at, a, v: saidBy(a)[0], w: (/^newticker:/.test(id) && SAID_NEW[a]) || saidBy(a)[1] }));
    }
    if (recs.length) save(merge(mine, recs));
    return recs.length;
  }

  // ---------------------------------------------------------------- the view (the owner's device only) ----
  const owner = () => { try { return typeof isOwnerDevice === 'function' && isOwnerDevice() === true; } catch (e) { return false; } };
  const groupOf = r => r.g || (isSkip(r) ? 'skip' : ANS[r.v] ? r.v : 'lost');
  const when = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
  const counts = r => !['none', 'back'].includes(groupOf(r));          // z384: what was put back is not answered
  const count = () => rows().reduce((c, r) => c + (counts(r) ? many(r) : 0), 0);
  const n = (k, w) => `${k.toLocaleString('en-US')} ${w}${k === 1 ? '' : 's'}`;

  // z388: what an answered item is short of. Nothing is short of anything when it was put back, left without an answer, or was checked by you.
  function lacks(r) {
    if (!r || r.ack || r.a === 'undo' || r.v === 'none' || r.g === 'back' || (r.n && !r.items)) return [];
    const its = r.items || [r], out = [];
    if (its.some(i => !(i.q || r.q))) out.push(idWords(r.id) ? 'the names as the filings write them' : 'the question');
    if (groupOf(r) === 'lost') out.push('your answer');
    if (typeof api.wayBack === 'function' && its.some(i => !api.wayBack(r, i))) out.push('a way back');
    return out;
  }
  const whyOf = r => (api.found && api.found.why(r)) || (r.old ? 'Valuatio saved only the time of this answer.' : `The app saved this answer without ${lacks(r).join(' or ')}.`);
  const faulty = () => (owner() ? rows().filter(r => lacks(r).length) : []);
  const faults = () => faulty().map(r => ({ id: r.id, at: r.at, k: r.k || 'other', kind: kindLabel(r.k), t: r.t || '', q: asked(r.id, r.q), lacks: lacks(r), why: whyOf(r) }));
  function top() {                              // over both views: a newer Valuatio is out · answers that need you
    const f = api.found && api.found.state.busy ? 0 : faulty().length;
    return (api.found ? api.found.oldTab() : '') + (f && !(st.view === 'answered' && st.ans === 'fix') ? `<div style="font-family:var(--mono);font-size:11px;line-height:1.55;color:var(--ink);margin:0 0 12px">${n(f, 'answered item')} ${f === 1 ? 'is' : 'are'} missing the question, your answer or a way back. <button class="btn btn-ghost" style="font-size:10px;margin-left:6px" onclick="ReviewLog.showFaults()">Show ${f === 1 ? 'it' : 'them'}</button></div>` : '');
  }
  function showFaults() { if (!owner()) return; st.view = 'answered'; st.ans = 'fix'; st.kind = 'all'; st.q = ''; st.now = {}; st.limit = PAGE; if (typeof renderReviewHub === 'function') renderReviewHub(); }

  function tabs(open) {                         // on top of the hub, for the owner; a visitor gets nothing
    if (!owner()) return '';
    if (api.found) { Promise.resolve(api.found.newer()).catch(() => {}); }
    const b = (k, label, c) => `<button class="seg-btn ${st.view === k ? 'active' : ''}" style="font-size:10.5px;padding:8px 14px" aria-pressed="${st.view === k}" onclick="ReviewLog.go('${k}')">${label} · <span id="rvl-n-${k}">${c.toLocaleString('en-US')}</span></button>`;
    return `<div class="seg-control" id="rvl-tabs" style="margin:0 0 16px">${b('open', 'To decide', open)}${b('answered', 'Answered', count())}</div><div id="rvl-top">${top()}</div>`;
  }
  function found() {                            // newest first, after the search and the kind; then by answer
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
    for (const r of rows()) {
      if (st.kind !== 'all' && (r.k || 'other') !== st.kind) continue;
      if (!words.length) { out.push(r); continue; }
      const own = `${r.t || ''} ${kindLabel(r.k)} ${asked(r.id, r.q) || (idWords(r.id) || []).join(' ')} ${r.x || ''} ${answered(r.id, r.w)} ${Object.values(r.more || {}).join(' ')} ${ANS[groupOf(r)].label} ${when(r.at)} ${(index().past.get(r.id) || []).map(p => p.w).join(' ')}`.toLowerCase();
      if (words.every(w => own.includes(w))) out.push(r);
      else if (r.items) {                       // in a bulk press: only the cards that fit
        const hit = r.items.filter(x => { const t = `${own} ${x.t || ''} ${asked(x.id, x.q)} ${answered(x.id, x.w)}`.toLowerCase(); return words.every(w => t.includes(w)); });
        if (hit.length) out.push(Object.assign({}, r, { items: hit, of: r.of || r.items.length, hit: 1 }));
      }
    }
    const place = r => (st.now[nowKey(r)] || {}).at || r.at;
    return Object.keys(st.now).length ? out.map((r, i) => [r, i]).sort(([a, i], [b, j]) => (place(a) < place(b) ? 1 : place(a) > place(b) ? -1 : i - j)).map(x => x[0]) : out;
  }
  function pressed(r) {                         // the cards of one bulk press, folded until asked for (open while searching)
    if (!r.items) return r.n ? `<div style="font-family:var(--mono);font-size:12px;color:var(--ink);margin-bottom:4px">${n(r.n, 'item')} in one press</div>` : '';
    const line = x => `<div style="padding:4px 0;border-top:1px dashed var(--rule);overflow-wrap:anywhere" data-rvl="${esc(x.id)}">${x.t ? `<b style="color:var(--ink-dim)">${esc(x.t)}</b> ` : ''}${esc(asked(x.id, x.q))}${x.w ? ` <span style="color:var(--ink-dim)">· ${esc(answered(x.id, x.w))}</span>` : ''}${act(api.itemAction, r, x, '3px')}</div>`;
    return `<details${r.hit ? ' open' : ''} style="margin-bottom:4px"><summary style="font-family:var(--mono);font-size:12px;line-height:1.5;color:var(--ink);cursor:pointer">${r.of ? `${n(r.items.length, 'item')}${r.hit ? ' found' : ''} of ${r.of.toLocaleString('en-US')} in one press` : `${n(r.items.length, 'item')} in one press`}</summary>
      <div style="font-family:var(--mono);font-size:10px;line-height:1.5;color:var(--ink-faint);margin-top:6px;max-height:320px;overflow-y:auto">${r.items.slice(0, 200).map(line).join('')}${r.items.length > 200 ? `<div style="padding:6px 0">The first 200 of ${r.items.length.toLocaleString('en-US')}. Search a company or a word to find the others.</div>` : ''}</div></details>`;
  }
  function act(fn, r, x, top) {                 // the undo's buttons (reviewundo.js), or nothing
    const h = typeof fn === 'function' ? (x ? fn(r, x) : fn(r)) || '' : '';
    return h ? `<div class="rvl-act" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:${top}">${h}</div>` : '';
  }
  function row(r) {
    const g = groupOf(r), A = ANS[g], faint = 'font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-faint);overflow-wrap:anywhere';
    const short = lacks(r), got = r.got && api.found ? api.found.origin(r) : '', busy = r.old && !r.miss && api.found && api.found.state.busy;
    const back = g === 'back' ? putBack(r.items ? r.items[0].id : r.id, r) : '', before = r.items || r.left ? [] : index().past.get(r.id) || [], now = st.now[nowKey(r)];
    return `<div class="company-card rvl-row" data-rvl="${esc(r.id)}" data-at="${esc(r.at)}" data-answer="${esc(r.a || '')}" style="border-left:3px solid ${A.color};margin:0 0 10px">
      <div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-family:var(--mono);font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:5px">
        <span style="color:${A.color};font-weight:700">${A.mark} ${A.label}</span><span style="color:var(--ink-dim)">${esc(kindLabel(r.k))}${r.t ? ' · ' + esc(r.t) : ''}</span>
        <span style="color:var(--ink-faint);margin-left:auto;text-transform:none;letter-spacing:0;white-space:nowrap">${esc(when(r.at))}</span></div>
      ${r.how === 'bulk' ? pressed(r) : ''}${r.q ? `<div style="font-family:var(--mono);font-size:12px;line-height:1.5;color:var(--ink);margin-bottom:4px;overflow-wrap:anywhere">${esc(asked(r.id, r.q))}</div>` : ''}
      ${!r.q && idWords(r.id) ? `<div class="rvl-idw" style="${faint};margin-bottom:5px">The item's id only has the words of ${r.k === 'person' ? 'the names' : 'the name'}, sorted A to Z, not in the order they're written: ${idWords(r.id).map(w => esc(w)).join(' · ')}</div>` : ''}
      ${r.x ? `<div style="${faint};margin-bottom:5px">${esc(r.x)}</div>` : ''}
      ${r.k === 'person' && r.c && r.c.why ? `<div class="rvl-why" style="${faint};margin-bottom:5px">Why it was asked: ${esc(r.c.why)}${(r.c.both || []).length ? `, and both are listed as the current ${esc(r.c.both.join(', '))}` : ''}.</div>` : ''}
      ${r.w ? `<div style="font-family:var(--mono);font-size:11px;line-height:1.5;color:var(--ink-dim);overflow-wrap:anywhere">${g === 'none' ? '' : g === 'back' ? 'Your answer was: ' : api.found && api.found.guess(r) ? 'Your answer, worked out: ' : 'Your answer: '}<b style="color:var(--ink)">${esc(answered(r.id, r.w))}</b>${r.how === 'bulk' ? ' <span style="color:var(--ink-faint)">· in bulk</span>' : ''}${r.left ? ` <span style="color:var(--ink-faint)">· ${n(r.left, 'field')} stayed open</span>` : ''}</div>` : ''}
      ${details(r.more) ? `<div class="rvl-more" style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--ink-dim);overflow-wrap:anywhere">${details(r.more)}</div>` : ''}
      ${got ? `<div class="rvl-got" style="${faint}">${esc(got)}</div>` : ''}
      ${busy ? `<div style="${faint}">Looking for the question in your saved copies…</div>` : short.length ? `<div class="rvl-short" style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--amber);overflow-wrap:anywhere">Missing: ${esc(short.join(', '))}. ${esc(whyOf(r))}</div>` : ''}
      ${r.ack ? `<div style="${faint}">You marked this as checked on ${esc(when(r.ack))}.</div>` : ''}
      ${r.old && !busy && !short.length && !r.ack ? `<div style="${faint}">Saved before Valuatio kept the whole card.</div>` : r.s ? `<div style="${faint}">Shortened on this device to save space. XTRAPP keeps the whole record.</div>` : ''}
      ${g !== 'back' && !r.items && againOf(r) ? `<div class="rvl-again" style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--amber);overflow-wrap:anywhere">Asked again under To decide: ${esc(againOf(r))}. This answer counts until you give a new one.</div>` : ''}
      ${back ? `<div style="${faint}">You put ${r.items ? 'these' : 'this'} back in Review on ${esc(when(back))}.</div>` : ''}
      ${before.length ? `<div style="${faint}">Before that: ${before.slice(-3).reverse().map(p => `${esc(p.w || 'answer not saved')}, ${esc(when(p.at))}${p.back ? ' (put back)' : ''}`).join(' · ')}</div>` : ''}
      ${now ? `<div class="rvl-now" style="font-family:var(--mono);font-size:11px;line-height:1.55;color:var(--amber);margin-top:4px;overflow-wrap:anywhere">${esc(now.say)}</div>` : ''}
      ${act(api.rowAction, r, null, '8px')}
      ${short.length && !busy && api.found ? `<div class="rvl-help" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${api.found.help(r)}</div>` : ''}
    </div>`;
  }
  function againOf(r) {                          // z402: why this answered card is back in Review, or ''
    if (r.k !== 'person') return '';
    try { const c = loadReviewQueue().find(x => x && x.id === r.id && x.again); return c ? c.again.why || 'the name on it was not clear' : ''; } catch (e) { return ''; }
  }
  function details(m) {                         // 'Role: Chairman (current), since 1997 · note · source forbes.com'
    const x = extras(m);
    if (!x) return '';
    const span = x.from && x.to ? `${x.from} to ${x.to}` : x.from ? `${/former/i.test(x.status || '') ? 'from' : 'since'} ${x.from}` : x.to ? `until ${x.to}` : '';
    const role = [x.role ? `${x.role}${x.status ? ` (${x.status})` : ''}` : x.status ? x.status : '', span].filter(Boolean).join(', ');
    const link = x.source ? `source <a href="${esc(x.source)}" target="_blank" rel="noopener noreferrer" style="color:var(--amber)">${esc(x.source.replace(/^https:\/\/(www\.)?/, '').split(/[/?#]/)[0])}</a>` : '';
    return [role ? `Role: ${esc(role)}` : '', x.note ? esc(x.note) : '', link].filter(Boolean).join(' · ');
  }
  function chips(list) {
    const c = { all: 0 }, f = list.filter(r => lacks(r).length).length;
    for (const r of list) { const g = groupOf(r); c[g] = (c[g] || 0) + many(r); if (counts(r)) c.all += many(r); }
    const b = (k, label) => `<button class="seg-btn ${st.ans === k ? 'active' : ''}" style="font-size:9.5px" aria-pressed="${st.ans === k}" onclick="ReviewLog.answer('${k}')">${label} · ${(c[k] || 0).toLocaleString('en-US')}</button>`;
    return b('all', 'All') + Object.keys(ANS).filter(k => ['yes', 'no', 'chg'].includes(k) || c[k] || st.ans === k).map(k => b(k, ANS[k].label)).join('')
      + (f || st.ans === 'fix' ? `<button class="seg-btn ${st.ans === 'fix' ? 'active' : ''}" style="font-size:9.5px;color:var(--amber)" aria-pressed="${st.ans === 'fix'}" onclick="ReviewLog.answer('fix')">To fix · ${f.toLocaleString('en-US')}</button>` : '');
  }
  function body(list) {
    const shown = list.filter(r => (st.ans === 'all' ? counts(r) : st.ans === 'fix' ? lacks(r).length : groupOf(r) === st.ans) || st.now[nowKey(r)]), page = shown.slice(0, st.limit);
    if (!shown.length) return `<div class="company-card"><div style="font-family:var(--mono);font-size:11px;color:var(--ink-faint);padding:10px">${count() ? 'Nothing answered fits this search and filter.' : 'Nothing answered yet. What you accept, decline or change in Review shows here.'}</div></div>`;
    return page.map(r => row(r)).join('')
      + (shown.length > page.length ? `<div style="text-align:center"><button class="btn btn-ghost" style="font-size:10px" onclick="ReviewLog.more()">Show ${Math.min(PAGE, shown.length - page.length)} more of ${(shown.length - page.length).toLocaleString('en-US')}</button></div>` : '');
  }
  function kinds() {
    const c = {};
    for (const r of rows()) if (groupOf(r) !== 'none') { const k = r.k || 'other'; c[k] = (c[k] || 0) + many(r); }
    if (st.kind !== 'all' && !c[st.kind]) c[st.kind] = 0;
    return `<option value="all">Every kind</option>` + Object.keys(c).sort((a, b) => kindLabel(a).localeCompare(kindLabel(b))).map(k => `<option value="${esc(k)}"${st.kind === k ? ' selected' : ''}>${esc(kindLabel(k))} · ${c[k]}</option>`).join('');
  }
  function notes() {
    const all = load(), back = all.filter(r => r.got), old = all.filter(r => r.old && !r.ack), F = api.found, faint = 'font-family:var(--mono);font-size:10px;line-height:1.6;color:var(--ink-faint);margin:0 0 12px';
    const by = l => { const c = {}; for (const r of l) { const k = kindLabel(r.k); c[k] = (c[k] || 0) + 1; } return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b)).map(k => `${c[k]} ${k}`).join(' · '); };
    return (st.err ? `<div style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--red, var(--neg));margin:0 0 10px">${esc(st.err)}</div>` : '')
      + (F && F.state.busy ? `<div id="rvl-found" style="${faint}">Looking for the question behind ${n(old.length, 'older answer')} in your saved copies. It takes a few seconds, once.</div>`
        : back.length || old.length ? `<div id="rvl-found" style="${faint}">${n(back.length + old.length, 'older answer')} had been saved with only the time. ${back.length ? `${back.length === 1 && !old.length ? 'It is' : `${back.length.toLocaleString('en-US')} ${back.length === 1 ? 'is' : 'are'}`} back in full: ${esc(by(back))}.` : ''}${old.length ? ` ${old.length.toLocaleString('en-US')} still ${old.length === 1 ? 'lacks' : 'lack'} part of the card: ${esc(by(old))}.` : ''}</div>` : '')
      + (F && F.state.err && old.length && !F.state.busy ? `<div style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--amber);margin:0 0 12px">${esc(F.state.err)} <button class="btn btn-ghost" style="font-size:10px;margin-left:6px" onclick="ReviewFind.again()">Look again</button></div>` : '');
  }
  function show(el) {                           // renderReviewHub asks first: is the answered view on screen?
    if (!owner()) { st.view = 'open'; return false; }
    if (st.view !== 'answered') return false;
    const put = (id, h) => { const x = el.querySelector('#' + id); if (x && x.innerHTML !== h) x.innerHTML = h; }, list = found();
    if (!(el.querySelector && el.querySelector('#rvl-list'))) {
      const box = 'background:var(--bg-card);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:11px;padding:7px 9px;border-radius:3px;box-sizing:border-box;min-width:0';
      el.innerHTML = tabs(openCount()) + `<div id="rvl-view">
        <div class="regime-section-title" style="padding-left:0;padding-right:0">ANSWERED REVIEW ITEMS</div>
        <div class="gt-section-sub">Every review item you accepted, declined or changed, newest first. Accepted means what the card showed stands, and changed means you put something else in. You can change an answer or put the item back in Review. Only you can open this list, and it follows you to your other devices through XTRAPP.</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px">
          <input id="rvl-search" type="search" value="${esc(st.q)}" placeholder="Search a company, a name, an answer" aria-label="Search answered items" style="${box};flex:1 1 220px" oninput="ReviewLog.search(this.value)">
          <select id="rvl-kind" aria-label="Kind of item" style="${box};flex:0 1 220px" onchange="ReviewLog.kind(this.value)">${kinds()}</select></div>
        <div class="seg-control" id="rvl-chips" style="margin:0 0 12px;flex-wrap:wrap">${chips(list)}</div>
        <div id="rvl-notes">${notes()}</div>
        <div id="rvl-list">${body(list)}</div></div>`;
      return true;
    }
    put('rvl-n-open', openCount().toLocaleString('en-US')); put('rvl-n-answered', count().toLocaleString('en-US'));   // the search box keeps its focus
    put('rvl-top', top()); put('rvl-kind', kinds()); put('rvl-chips', chips(list)); put('rvl-notes', notes()); put('rvl-list', body(list));
    return true;
  }
  const openCount = () => { try { return loadReviewQueue().length; } catch (e) { return 0; } };
  function refresh() {
    try { const el = document.getElementById('review-body'); if (el && el.offsetParent !== null && st.view === 'answered') show(el); } catch (e) {}
  }
  function go(v) {
    st.view = v === 'answered' && owner() ? 'answered' : 'open'; st.now = {};
    if (st.view === 'answered') { absorb(); if (api.found) api.found.soon(50); }
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }

  const api = window.ReviewLog = { VER, KEY, load, save, merge, mergeIn, add, say, bulk, took, part, absorb, describe, fromId, tabs, show, go, state: st, rowAction: null, itemAction: null,
    live, settle, undo, was, card, rows, index, skipped, FEED, owner, refresh, askRole, asked,                             // z384: for reviewundo.js
    replace, record, fieldName, figure, lacks, faults, showFaults, top, found: null, wayBack: null,                                // z388: found = reviewfind.js, wayBack = reviewundo.js
    answer: k => { st.ans = k; st.now = {}; st.limit = PAGE; refresh(); },
    kind: k => { st.kind = k; st.now = {}; st.limit = PAGE; refresh(); },
    search: q => { st.q = String(q || ''); st.now = {}; st.limit = PAGE; refresh(); },
    more: () => { st.limit += PAGE; refresh(); } };
})();
