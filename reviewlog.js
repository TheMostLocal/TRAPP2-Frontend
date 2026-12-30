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
//      old         1 = decided before z369: rebuilt from the id and the time, nothing else was saved
//      s           1 = shortened on this device to save space (XTRAPP keeps the whole record) }
//  The store: localStorage valuatio.reviewHistory.v1, an array; it rides in XTRAPP (private) as reviewHistory. Nothing cuts it
//  by age. Two devices' lists are joined, never replaced: on load (fetchXtrappData), and before a push replaces the file
//  (app.js _xtKeepHistory). reviewResolved itself is unchanged - TRAPP2-ANALYTICS people_review.py reads its exact ids.
//
//  FOR THE UNDO (entry 168, Opus's): the list only grows, so an undo is a new record - ReviewLog.add({ id, k, t, q, v, a: 'undo',
//  w: 'Undone' }) after taking the id (and id#same / #different / #yes / #no) out of reviewResolved. Set ReviewLog.rowAction to
//  a function (record) -> HTML and its buttons show on each row; until then a row has none.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ReviewLog) return;

  const VER = 'z369', KEY = 'valuatio.reviewHistory.v1';
  const ROOM = 300000;                          // characters on a device before the oldest records are shortened (to about 200 each; localStorage is shared with the whole app)
  const WHOLE = 100;                            // the newest records are never shortened
  const PAGE = 30;
  const KIND = { person: 'One person or two', holder: 'Holder: management or not', missing: 'Missing figure', manual: "Your value vs the SEC's",
    disagree: 'SEC vs Yahoo', symbols: 'Ticker lists', xchk: 'Google Sheet check', ledger: 'Bot ledger', wrap: 'Market Wrap check', fin: 'Financials check',
    fieldEdit: 'Field edit', leadershipEdit: 'Leadership edit', news: 'News ticker', newsFix: 'News fix', newsRemoved: 'Removed article', newsReport: 'Reported article',
    thesis: 'Thesis', sentiment: 'Post: bull or bear', ticker: 'Post: which ticker', grade: 'Reported ticker', newticker: 'New ticker from the news' };
  const ANS = {                                 // one group per answer, in the order of the filter
    yes: { label: 'Accepted', mark: '✓', color: 'var(--pos)' },
    no: { label: 'Declined', mark: '✕', color: 'var(--neg)' },
    chg: { label: 'Changed', mark: '✎', color: 'var(--amber)' },
    seen: { label: 'Reviewed or skipped', mark: '•', color: 'var(--ink-dim)' },
    lost: { label: 'Answer not saved', mark: '?', color: 'var(--ink-faint)' },
    none: { label: 'Left without an answer', mark: '–', color: 'var(--ink-faint)' },
  };
  const SAID_NEW = { yes: 'Accepted', no: 'Not for the app' };                          // z376: newticker:<T>#yes / #no
  const SAID = { same: ['yes', 'Same person'], different: ['no', 'Different people'], yes: ['yes', 'Management'], no: ['no', 'Outside holder'] };
  const st = { view: 'open', ans: 'all', kind: 'all', q: '', limit: PAGE, err: '' };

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
      seen = { raw, list: (Array.isArray(l) ? l : []).filter(ok) };
    }
    return seen.list.slice();
  }
  function shorten(list, room) {                // the oldest first: the card's details go, what it was, the company, the answer and the date stay
    const out = list.slice().sort(byTime);
    let size = JSON.stringify(out).length;
    for (let i = 0; i < out.length - WHOLE && size > room; i++) {
      const r = out[i];
      if (r.s || r.old) continue;
      const n = Object.assign({}, r, { s: 1 }, r.q ? { q: clip(r.q, 90) } : {});
      delete n.x;
      if (n.ref && !n.ref.fix && !n.ref.fields && !n.ref.thesis) delete n.ref;   // names are in the id; a link is long
      if (n.items) n.items = n.items.map(x => { const y = { id: x.id }; if (x.t) y.t = x.t; if (x.q) y.q = clip(x.q, 40); return y; });
      size += JSON.stringify(n).length - JSON.stringify(r).length;
      out[i] = n;
    }
    for (let i = 0; i < out.length - WHOLE / 10 && size > room; i++) {   // still too long: the lists of the oldest bulk presses, down to their count
      if (!out[i].items) continue;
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
    for (const r of m.values()) if (!r.old) for (const x of r.items || [r]) (full[x.id] = full[x.id] || []).push(Date.parse(r.at));
    // a date-only row whose real record has arrived from the other device goes (a long bulk press takes minutes)
    return [...m.values()].filter(r => !(r.old && (full[r.id] || []).some(t => Math.abs(t - Date.parse(r.at)) < 600000))).sort(byTime);
  }
  function mergeIn(remote) {                    // XTRAPP's list, on load -> did this device learn anything?
    const mine = load(), all = merge(mine, remote);
    const news = JSON.stringify(all) !== JSON.stringify(mine);
    if (news) save(all);
    if (absorb() || news) refresh();
    return news;
  }
  function add(rec) {
    const r = Object.assign({}, rec, { at: (rec && rec.at) || new Date().toISOString() });
    if (!ok(r)) return null;
    for (const k of Object.keys(r)) if (r[k] == null || r[k] === '') delete r[k];
    save(merge(load(), [r]));
    return r;
  }

  // ---------------------------------------------------------------- what a card was ----
  const kindOf = it => (it.type === 'dataCheck' ? (KIND[it.kind] ? it.kind : it.source === 'Market Wrap' ? 'wrap' : it.area === 'Financials' ? 'fin' : it.kind || 'wrap') : it.type || 'other');
  const kindLabel = k => KIND[k] || String(k || 'Other').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
  const fieldName = f => `${f.label || f.field} (${String(f.stmt || '').endsWith('Quarterly') ? 'quarter' : 'year'} ending ${f.period})`;
  function describe(it) {
    const v = it.values || {};
    switch (kindOf(it)) {
      case 'person': return { q: it.label, x: String(it.detail || '').split(/\. The SEC leadership /)[0] || (it.names || []).join(' · '), ref: Array.isArray(it.names) ? { names: it.names } : null };
      case 'holder': return { q: it.label, x: `${it.name || ''}${typeof it.pct === 'number' ? `, ${it.pct.toFixed(1)}% of ${it.ticker || 'the company'}` : ''}`, ref: it.name ? { names: [it.name] } : null };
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
  const said = new Map();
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
        const x = { id: r.id }, ref = r.ref && (r.ref.fix || r.ref.fields || r.ref.thesis) ? r.ref : null;
        if (r.t) x.t = r.t;
        if (r.q) x.q = clip(r.q, 90);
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
    const d = describe(it);
    const ref = Object.assign({}, d.ref, s && s.ref);
    const r = { id: String(it.id), at, k: kindOf(it), t: it.ticker || it.matchedTicker || it.primaryTicker || '', q: clip(d.q, 220), x: clip(d.x, 240), v: (s && s.v) || 'none', a: (s && s.a) || '',
      w: clip((s && s.w) || 'Left Review without an answer', 300), left: (s && s.left) || null, ref: Object.keys(ref).length ? ref : null, more: extras(s && s.more) };
    if (r.k === 'missing' && s && s.ref) r.x = '';   // the answer names the same fields
    for (const k of Object.keys(r)) if (r[k] == null || r[k] === '') delete r[k];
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
  const words = k => String(k || '').split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  function fromId(id) {
    let m;
    if ((m = /^person:([^:]+):([^+]+)\+(.+)$/.exec(id))) return { k: 'person', t: m[1], q: `${m[1]}: one person or two? ${words(m[2])} and ${words(m[3])} (the names as the item's id spells them)` };
    if ((m = /^holder:([^:]+):(.+)$/.exec(id))) return { k: 'holder', t: m[1], q: `${m[1]}: is ${words(m[2])} management? (the name as the item's id spells it)` };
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
      const m = /^((?:person|holder|newticker):.+)#(same|different|yes|no)$/.exec(k), id = m ? m[1] : k;
      const e = ids[id] = ids[id] || { at: null, said: [] };
      if (m) e.said.push([m[2], at]); else e.at = at;
    }
    const recs = [];
    for (const [id, e] of Object.entries(ids)) {
      if (have.has(id)) continue;
      const base = Object.assign({ id }, fromId(id), { old: 1 });
      if (!e.said.length) recs.push(Object.assign({}, base, { at: e.at }));
      else for (const [a, at] of e.said) recs.push(Object.assign({}, base, { at: e.said.length === 1 && e.at ? e.at : at, a, v: SAID[a][0], w: (/^newticker:/.test(id) && SAID_NEW[a]) || SAID[a][1] }));
    }
    if (recs.length) save(merge(mine, recs));
    return recs.length;
  }

  // ---------------------------------------------------------------- the view (the owner's device only) ----
  const owner = () => { try { return typeof isOwnerDevice === 'function' && isOwnerDevice() === true; } catch (e) { return false; } };
  const groupOf = r => (ANS[r.v] ? r.v : 'lost');
  const when = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
  const count = () => load().reduce((c, r) => c + (groupOf(r) !== 'none' ? many(r) : 0), 0);
  const n = (k, w) => `${k.toLocaleString('en-US')} ${w}${k === 1 ? '' : 's'}`;

  function tabs(open) {                         // on top of the hub, for the owner; a visitor gets nothing
    if (!owner()) return '';
    const b = (k, label, c) => `<button class="seg-btn ${st.view === k ? 'active' : ''}" style="font-size:10.5px;padding:8px 14px" aria-pressed="${st.view === k}" onclick="ReviewLog.go('${k}')">${label} · <span id="rvl-n-${k}">${c.toLocaleString('en-US')}</span></button>`;
    return `<div class="seg-control" id="rvl-tabs" style="margin:0 0 16px">${b('open', 'To decide', open)}${b('answered', 'Answered', count())}</div>`;
  }
  function found() {                            // newest first, after the search and the kind; then by answer
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
    for (const r of load().reverse()) {
      if (st.kind !== 'all' && (r.k || 'other') !== st.kind) continue;
      if (!words.length) { out.push(r); continue; }
      const own = `${r.t || ''} ${kindLabel(r.k)} ${r.q || ''} ${r.x || ''} ${r.w || ''} ${Object.values(r.more || {}).join(' ')} ${ANS[groupOf(r)].label} ${when(r.at)}`.toLowerCase();
      if (words.every(w => own.includes(w))) out.push(r);
      else if (r.items) {                       // in a bulk press: only the cards that fit
        const hit = r.items.filter(x => { const t = `${own} ${x.t || ''} ${x.q || ''} ${x.w || ''}`.toLowerCase(); return words.every(w => t.includes(w)); });
        if (hit.length) out.push(Object.assign({}, r, { items: hit, of: r.items.length }));
      }
    }
    return out;
  }
  function pressed(r) {                         // the cards of one bulk press, folded until asked for (open while searching)
    if (!r.items) return r.n ? `<div style="font-family:var(--mono);font-size:12px;color:var(--ink);margin-bottom:4px">${n(r.n, 'item')} in one press</div>` : '';
    const line = x => `<div style="padding:4px 0;border-top:1px dashed var(--rule);overflow-wrap:anywhere" data-rvl="${esc(x.id)}">${x.t ? `<b style="color:var(--ink-dim)">${esc(x.t)}</b> ` : ''}${esc(x.q || '')}${x.w ? ` <span style="color:var(--ink-dim)">· ${esc(x.w)}</span>` : ''}</div>`;
    return `<details${r.of ? ' open' : ''} style="margin-bottom:4px"><summary style="font-family:var(--mono);font-size:12px;line-height:1.5;color:var(--ink);cursor:pointer">${r.of ? `${n(r.items.length, 'item')} found of ${r.of.toLocaleString('en-US')} in one press` : `${n(r.items.length, 'item')} in one press`}</summary>
      <div style="font-family:var(--mono);font-size:10px;line-height:1.5;color:var(--ink-faint);margin-top:6px;max-height:320px;overflow-y:auto">${r.items.slice(0, 200).map(line).join('')}${r.items.length > 200 ? `<div style="padding:6px 0">The first 200 of ${r.items.length.toLocaleString('en-US')}. Search a company or a word to find the others.</div>` : ''}</div></details>`;
  }
  function row(r, later) {
    const g = groupOf(r), A = ANS[g], faint = 'font-family:var(--mono);font-size:10px;line-height:1.55;color:var(--ink-faint);overflow-wrap:anywhere';
    const act = typeof api.rowAction === 'function' ? api.rowAction(r) || '' : '';
    return `<div class="company-card rvl-row" data-rvl="${esc(r.id)}" data-at="${esc(r.at)}" data-answer="${esc(r.a || '')}" style="border-left:3px solid ${A.color};margin:0 0 10px">
      <div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-family:var(--mono);font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:5px">
        <span style="color:${A.color};font-weight:700">${A.mark} ${A.label}</span><span style="color:var(--ink-dim)">${esc(kindLabel(r.k))}${r.t ? ' · ' + esc(r.t) : ''}</span>
        <span style="color:var(--ink-faint);margin-left:auto;text-transform:none;letter-spacing:0;white-space:nowrap">${esc(when(r.at))}</span></div>
      ${r.how === 'bulk' ? pressed(r) : ''}${r.q ? `<div style="font-family:var(--mono);font-size:12px;line-height:1.5;color:var(--ink);margin-bottom:4px;overflow-wrap:anywhere">${esc(r.q)}</div>` : ''}
      ${r.x ? `<div style="${faint};margin-bottom:5px">${esc(r.x)}</div>` : ''}
      ${r.w ? `<div style="font-family:var(--mono);font-size:11px;line-height:1.5;color:var(--ink-dim);overflow-wrap:anywhere">${g === 'none' ? '' : 'Your answer: '}<b style="color:var(--ink)">${esc(r.w)}</b>${r.how === 'bulk' ? ' <span style="color:var(--ink-faint)">· in bulk</span>' : ''}${r.left ? ` <span style="color:var(--ink-faint)">· ${n(r.left, 'field')} stayed open</span>` : ''}</div>` : ''}
      ${details(r.more) ? `<div class="rvl-more" style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--ink-dim);overflow-wrap:anywhere">${details(r.more)}</div>` : ''}
      ${r.old ? `<div style="${faint}">${r.w ? "The rest of the card wasn't" : `The ${r.q ? 'full ' : ''}question and your answer weren't`} saved at the time.</div>` : r.s ? `<div style="${faint}">Shortened on this device to save space. XTRAPP keeps the whole record.</div>` : ''}
      ${later ? `<div style="${faint}">You answered this again on ${esc(when(later))}.</div>` : ''}
      ${act ? `<div class="rvl-act" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${act}</div>` : ''}
    </div>`;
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
    const c = { all: 0 };
    for (const r of list) { const g = groupOf(r); c[g] = (c[g] || 0) + many(r); if (g !== 'none') c.all += many(r); }
    const b = (k, label) => `<button class="seg-btn ${st.ans === k ? 'active' : ''}" style="font-size:9.5px" aria-pressed="${st.ans === k}" onclick="ReviewLog.answer('${k}')">${label} · ${(c[k] || 0).toLocaleString('en-US')}</button>`;
    return b('all', 'All') + Object.keys(ANS).filter(k => ['yes', 'no', 'chg'].includes(k) || c[k] || st.ans === k).map(k => b(k, ANS[k].label)).join('');
  }
  function body(list) {
    const shown = list.filter(r => (st.ans === 'all' ? groupOf(r) !== 'none' : groupOf(r) === st.ans)), page = shown.slice(0, st.limit);
    const last = {};
    for (const r of load()) if (!r.left && groupOf(r) !== 'none' && !(last[r.id] > r.at)) last[r.id] = r.at;
    if (!shown.length) return `<div class="company-card"><div style="font-family:var(--mono);font-size:11px;color:var(--ink-faint);padding:10px">${count() ? 'Nothing answered fits this search and filter.' : 'Nothing answered yet. What you accept, decline or change in Review shows here.'}</div></div>`;
    return page.map(r => row(r, !r.left && last[r.id] > r.at ? last[r.id] : null)).join('')
      + (shown.length > page.length ? `<div style="text-align:center"><button class="btn btn-ghost" style="font-size:10px" onclick="ReviewLog.more()">Show ${Math.min(PAGE, shown.length - page.length)} more of ${(shown.length - page.length).toLocaleString('en-US')}</button></div>` : '');
  }
  function kinds() {
    const c = {};
    for (const r of load()) if (groupOf(r) !== 'none') { const k = r.k || 'other'; c[k] = (c[k] || 0) + many(r); }
    if (st.kind !== 'all' && !c[st.kind]) c[st.kind] = 0;
    return `<option value="all">Every kind</option>` + Object.keys(c).sort((a, b) => kindLabel(a).localeCompare(kindLabel(b))).map(k => `<option value="${esc(k)}"${st.kind === k ? ' selected' : ''}>${esc(kindLabel(k))} · ${c[k]}</option>`).join('');
  }
  function notes() {
    const old = load().filter(r => r.old).length;
    return (st.err ? `<div style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--red, var(--neg));margin:0 0 10px">${esc(st.err)}</div>` : '')
      + (old ? `<div style="font-family:var(--mono);font-size:10px;line-height:1.6;color:var(--ink-faint);margin:0 0 12px">${n(old, 'older answer')} from before this page: only the item's id and the date were kept, so most don't say what you answered.</div>` : '');
  }
  function show(el) {                           // renderReviewHub asks first: is the answered view on screen?
    if (!owner()) { st.view = 'open'; return false; }
    if (st.view !== 'answered') return false;
    const put = (id, h) => { const x = el.querySelector('#' + id); if (x && x.innerHTML !== h) x.innerHTML = h; }, list = found();
    if (!(el.querySelector && el.querySelector('#rvl-list'))) {
      const box = 'background:var(--bg-card);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:11px;padding:7px 9px;border-radius:3px;box-sizing:border-box;min-width:0';
      el.innerHTML = tabs(openCount()) + `<div id="rvl-view">
        <div class="regime-section-title" style="padding-left:0;padding-right:0">ANSWERED REVIEW ITEMS</div>
        <div class="gt-section-sub">Every review item you accepted, declined or changed, newest first. Accepted means what the card showed stands, and changed means you put something else in. Only you can open this list, and it follows you to your other devices through XTRAPP.</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px">
          <input id="rvl-search" type="search" value="${esc(st.q)}" placeholder="Search a company, a name, an answer" aria-label="Search answered items" style="${box};flex:1 1 220px" oninput="ReviewLog.search(this.value)">
          <select id="rvl-kind" aria-label="Kind of item" style="${box};flex:0 1 220px" onchange="ReviewLog.kind(this.value)">${kinds()}</select></div>
        <div class="seg-control" id="rvl-chips" style="margin:0 0 12px;flex-wrap:wrap">${chips(list)}</div>
        <div id="rvl-notes">${notes()}</div>
        <div id="rvl-list">${body(list)}</div></div>`;
      return true;
    }
    put('rvl-n-open', openCount().toLocaleString('en-US')); put('rvl-n-answered', count().toLocaleString('en-US'));   // the search box keeps its focus
    put('rvl-kind', kinds()); put('rvl-chips', chips(list)); put('rvl-notes', notes()); put('rvl-list', body(list));
    return true;
  }
  const openCount = () => { try { return loadReviewQueue().length; } catch (e) { return 0; } };
  function refresh() {
    try { const el = document.getElementById('review-body'); if (el && el.offsetParent !== null && st.view === 'answered') show(el); } catch (e) {}
  }
  function go(v) {
    st.view = v === 'answered' && owner() ? 'answered' : 'open';
    if (st.view === 'answered') absorb();
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }

  const api = window.ReviewLog = { VER, KEY, load, save, merge, mergeIn, add, say, bulk, took, part, absorb, describe, fromId, tabs, show, go, state: st, rowAction: null,
    answer: k => { st.ans = k; st.limit = PAGE; refresh(); },
    kind: k => { st.kind = k; st.limit = PAGE; refresh(); },
    search: q => { st.q = String(q || ''); st.limit = PAGE; refresh(); },
    more: () => { st.limit += PAGE; refresh(); } };
})();
