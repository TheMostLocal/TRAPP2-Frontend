// ============================================================
//   newsread.js - z336 (Opus, 12-29): what the News feed shows from the news store.
//
//   Collin 12-29 0841 ET (STATUS ⏰ 155 (2)): "an Unread page as the default, read ones kept in All… confirm the
//   timestamps… the values beside Edit tickers are sometimes not relevant… analyst target prices said verbatim, and
//   whether a named person said it or the author… new products, scandals, buzz… awards paired with the right companies."
//
//   The pipeline (TRAPP2-ANALYTICS news.yml → fetch_news.py, pipeline/news_enrich.py) reads each story once; this file
//   draws what it found: the Unread / All bar, the time in ET with its check, topic chips, the targets with the sentence
//   word for word and who said it, and a buzz chip when a ticker's articles in 24 h run well past its weekly pace.
//   Loaded after app.js (escapeHtml, _newsMs, articleKey, setArticleState, renderNewsFeed, state are app.js globals).
// ============================================================
(function () {
  const g = typeof window !== 'undefined' ? window : globalThis;
  const esc = s => (typeof g.escapeHtml === 'function' ? g.escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const ms = v => (typeof g._newsMs === 'function' ? g._newsMs(v) : (typeof v === 'number' ? v : Date.parse(v)));
  // app.js's `state` is a top-level const: shared by name between the page's scripts, but not a property of window
  const S = () => (typeof state !== 'undefined' ? state : g.state);   // eslint-disable-line no-undef

  // ---------------- the Unread / All bar ----------------
  let pageArticles = [];
  function viewBar(view, counts, page) {
    pageArticles = page || [];
    const n = x => Number(x || 0).toLocaleString();
    const btn = (v, label, c) => `<button type="button" class="seg-btn${view === v ? ' active' : ''}" aria-pressed="${view === v}" onclick="_newsSetView('${v}')">${label} <b>${n(c)}</b></button>`;
    const other = view !== 'unread' && view !== 'all';
    const st = S();
    const line = typeof g._newsStoreLine === 'function' && st && st.news && st.news.storeFrom ? ' · ' + esc(g._newsStoreLine()) : '';
    return `<div class="news-viewbar" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 12px">
      <span class="seg-control">${btn('unread', 'Unread', counts && counts.unread)}${btn('all', 'All', counts && counts.all)}</span>
      ${view === 'unread' && pageArticles.length ? `<button type="button" class="btn btn-ghost" style="font-size:10px" onclick="_newsMarkPageRead()">✓ Mark these ${n(pageArticles.length)} read</button>` : ''}
      ${other ? `<span style="font-family:var(--mono);font-size:10px;color:var(--amber)">Showing: ${esc(view)}</span>` : ''}
      <span style="font-family:var(--mono);font-size:9px;color:var(--ink-faint)">Read ones stay in All${line}</span>
    </div>`;
  }
  function setView(v) {
    const st = S();
    if (!st || !st.news) return;
    st.news.filterView = v;
    st.news.page = 1;
    try { const sel = document.getElementById('news-filter-view'); if (sel) sel.value = v; } catch (e) {}
    if (typeof g.renderNewsFeed === 'function') g.renderNewsFeed();
  }
  function markPageRead() {
    if (typeof g.setArticleState !== 'function') return;
    for (const a of pageArticles) { try { g.setArticleState(a, 'read'); } catch (e) {} }
    if (typeof g.renderNewsFeed === 'function') g.renderNewsFeed();
  }

  // ---------------- the time, confirmed ----------------
  const ET_FMT = (() => { try { return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return null; } })();
  function timeHtml(a, rel) {
    const t = ms(a && a.datetime);
    if (t == null || !isFinite(t)) return esc(rel || '');
    const et = ET_FMT ? ET_FMT.format(new Date(t)) + ' ET' : new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const utc = new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    let mark = '', tip = '', col = 'var(--pos)';
    if (a.timeCheck === 'estimated') { mark = '≈'; col = 'var(--amber)'; tip = 'The source gave no publish time - this is when the pipeline first read it'; }
    else if (a.timeCheck === 'future') { mark = '!'; col = 'var(--amber)'; tip = 'The source dated it after it was read - shown at the time it was read'; }
    else if (a.timeCheck === 'old') { mark = '!'; col = 'var(--amber)'; tip = `The source dates it ${utc} UTC - over 400 days before it was read`; }
    else if (a._fromStore || a.timeCheck === 'ok') {
      mark = '✓';
      tip = `Published ${utc} UTC by ${a.source || 'the source'} - checked by the pipeline: not after it was read, not over 400 days old`
        + (a.firstSeen ? ` · first stored ${String(a.firstSeen).slice(0, 16).replace('T', ' ')} UTC` : '');
    }
    return `${esc(rel || '')} · ${esc(et)}${mark ? ` <span title="${esc(tip)}" style="color:${col};font-weight:700">${mark}</span>` : ''}`;
  }

  // ---------------- topics: products, scandals, awards … ----------------
  const TOPIC = {
    legal: ['⚖ legal / scandal', 'var(--neg)'], product: ['◆ product', '#7faaca'], award: ['🏆 award', 'var(--amber)'],
    analyst: ['◎ analyst', 'var(--amber)'], mna: ['M&A', '#b48ead'], earnings: ['earnings', 'var(--ink-dim)'],
    guidance: ['guidance', 'var(--ink-dim)'], management: ['management', 'var(--ink-dim)'], layoffs: ['layoffs', 'var(--neg)'],
    insider: ['insider', 'var(--ink-dim)'], dividend: ['dividend', 'var(--ink-dim)'], buyback: ['buyback', 'var(--ink-dim)'], macro: ['macro', 'var(--ink-faint)'],
  };
  const ORDER = ['legal', 'product', 'award', 'analyst', 'mna', 'earnings', 'guidance', 'management', 'layoffs', 'insider', 'dividend', 'buyback', 'macro'];
  function topicChips(a) {
    const have = new Set((a && a.topics) || []);
    // z399 (SR-251): the pipeline's 'legal' is a word list ("far from settled"): the chip stays when the words mean it
    if (have.has('legal') && g.NewsEvents && g.NewsEvents.isLegal) { try { if (!g.NewsEvents.isLegal(a)) have.delete('legal'); } catch (e) {} }
    return ORDER.filter(k => have.has(k)).slice(0, 3).map(k => {
      const [label, col] = TOPIC[k];
      let extra = '';
      if (k === 'product' && a.product) extra = ': ' + a.product;
      if (k === 'award' && a.awardOf) extra = ' · ' + a.awardOf;
      const tip = k === 'legal' ? 'Suits, probes, fraud, recalls, fines, short-seller reports, breaches - read from the headline and summary'
        : k === 'award' && a.awardOf ? `The award goes to ${a.awardOf} - the company named in front of it`
        : k === 'product' ? 'A launch, unveiling or approval - the name as the article writes it' : `Topic read from the headline and summary: ${k}`;
      return `<span class="news-item-mcap" style="color:${col};border-color:${col}" title="${esc(tip)}">${esc(label + extra)}</span>`;
    }).join('');
  }

  // ---------------- analyst targets, word for word ----------------
  const money = (cur, v) => (v == null || !isFinite(v) ? '' : (cur || '$') + Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }));
  function whoSaid(t) {
    const by = (t && t.by) || {};
    if (by.kind === 'analyst') return { short: by.name + (by.firm ? ` (${by.firm})` : ''), long: `${by.name}${by.firm ? ' of ' + by.firm : ''} - a named analyst said it` };
    if (by.kind === 'firm') return { short: by.firm, long: `${by.firm}'s note - no analyst named; the article reports it` };
    if (by.kind === 'consensus') return { short: 'consensus', long: "The analysts' average - no one person" };
    return { short: by.name || 'the author', long: `${by.name || 'The author'} - the article's own words, not a named analyst` };
  }
  const ACT = { raise: 'raised to', lower: 'cut to', initiate: 'started at', reiterate: 'kept at', set: 'set at', states: 'at' };
  // z399: a target the story only looks back at ('a $1 price target in 2022') is no target now; a withdrawn one says so
  const standing = (t, a) => { try { return g.NewsEvents ? g.NewsEvents.target(t, a) : null; } catch (e) { return null; } };
  function targetChip(t, a) {
    if (standing(t, a) === 'past') return '';
    const w = whoSaid(t);
    const tip = `“${t.quote || ''}” - ${w.long}`;
    return `<span class="news-entity-chip" title="${esc(tip)}" style="padding:1px 6px;border:1px solid var(--amber);border-radius:2px;font-family:var(--mono);font-size:10px;color:var(--amber)">🎯 ${standing(t, a) === 'withdrawn' ? 'withdrawn: ' : ''}${esc(money(t.cur, t.value))}${t.from != null ? ` ← ${esc(money(t.cur, t.from))}` : ''} · ${esc(w.short)}</span>`;
  }
  function targetsHtml(a) {
    const ts = ((a && a.targets) || []).filter(t => standing(t, a) !== 'past');
    if (!ts.length) return '';
    return `<div class="news-targets" style="margin:8px 0 2px;padding:8px 10px;border-left:2px solid var(--amber);background:rgba(212,162,76,0.05)">` + ts.slice(0, 3).map(t => {
      const w = whoSaid(t);
      const on = t.ticker ? ` · on ${esc(t.ticker)}` : t.on ? ` · on ${esc(t.on)}` : '';
      return `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.6">🎯 PRICE TARGET ${standing(t, a) === 'withdrawn' ? 'withdrawn, it was' : esc(ACT[t.action] || 'at')} <b style="color:var(--ink)">${esc(money(t.cur, t.value))}</b>`
        + `${t.from != null ? ` from ${esc(money(t.cur, t.from))}` : ''}${t.rating ? ` · ${esc(t.rating)}` : ''}${on} · <span title="${esc(w.long)}">said by ${esc(w.short)}${t.by && t.by.kind === 'author' && t.by.name ? ' (the author)' : ''}</span></div>`
        + `<div style="font-size:11px;color:var(--ink);font-style:italic;margin:2px 0 6px">“${esc(t.quote || '')}” <span style="font-style:normal;font-family:var(--mono);font-size:9px;color:var(--ink-faint)">- the ${esc(t.where || 'text')}, word for word</span></div>`;
    }).join('') + `</div>`;
  }

  // ---------------- buzz: a ticker's articles in 24 h against its week ----------------
  let buzzMemo = { key: '', map: new Map() };
  function buzz(items) {
    const list = Array.isArray(items) ? items : [];
    const key = list.length + ':' + (list.length ? String(list[0].url || '') + String(list[list.length - 1].url || '') : '');
    if (buzzMemo.key === key) return buzzMemo.map;
    const now = Date.now(), cnt = new Map();
    for (const a of list) {
      const t = ms(a && a.datetime);
      if (t == null || now - t > 7 * 86400000) continue;
      const tick = new Set([a.ticker].concat(a.tickers || []).filter(Boolean));
      for (const k of tick) {
        const c = cnt.get(k) || { n24: 0, n7: 0 };
        c.n7++;
        if (now - t <= 86400000) c.n24++;
        cnt.set(k, c);
      }
    }
    const map = new Map();
    for (const [k, c] of cnt) {
      const pace = c.n24 / Math.max(1, c.n7 / 7);
      if (c.n24 >= 4 && pace >= 2.5) map.set(k, { n24: c.n24, n7: c.n7, pace: Math.round(pace * 10) / 10 });
    }
    buzzMemo = { key, map };
    return map;
  }
  function buzzChip(t, b) {
    return `<span class="news-item-mcap" style="color:var(--amber);border-color:var(--amber);font-weight:700" title="${esc(`${b.n24} articles on ${t} in the last 24 h against ${b.n7} in 7 days - ${b.pace}× its daily pace`)}">🔥 buzz ${b.n24}/24h</span>`;
  }

  // a % beside Edit tickers only when its words say what moved
  const PCT_CONTEXT = /\b(?:shares?|stock|rose|rise|fell|fall|jump|slid|slide|gain|drop|surg|plung|climb|sank|soar|tumbl|rall|revenue|sales|eps|earnings|profit|margin|guidance|growth|stake|dividend|yield|upside|downside|volume)\w*/i;

  if (typeof document !== 'undefined' && document.head && !document.getElementById('newsread-css')) {
    const st = document.createElement('style');
    st.id = 'newsread-css';
    st.textContent = '.news-item.is-read{opacity:.62}.news-item.is-read .news-item-title a::before{content:"✓ ";color:var(--pos)}';
    document.head.appendChild(st);
  }

  Object.assign(g, {
    _newsViewBar: viewBar, _newsSetView: setView, _newsMarkPageRead: markPageRead, _newsTimeHtml: timeHtml,
    _newsTopicChips: topicChips, _newsTargetChip: targetChip, _newsTargetsHtml: targetsHtml, _newsBuzz: buzz,
    _newsBuzzChip: buzzChip, _NEWS_PCT_CONTEXT: PCT_CONTEXT, _newsWhoSaid: whoSaid,
  });
})();
