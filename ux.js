/* ==========================================================================
   ux.js — app-wide UX helpers (z88). Loaded after app.js.

   1. Tickers are clickable everywhere. Any on-screen element whose whole text is
      a ticker in the Stock Book (a table cell, a chip, a "connected company",
      an "also mentioned" tag ...) and any "(TSLA)" / "$TSLA" inside news text
      becomes a link to that ticker's Valuation page. Elements that already have
      their own click behaviour (buttons, inputs, links, onclick rows) are left
      alone - except the existing openTickerInValuation links, which now also
      land you on the Overview at the top of the page (they used to re-value the
      ticker but leave you scrolled deep inside the Company tab, which looked
      like nothing happened).
   ========================================================================== */
(function () {
  'use strict';

  // ---------- known tickers ----------
  let known = null, knownN = 0;
  function knownSet() {
    let rows = null;
    try { rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || null; } catch (e) {}
    if (rows && rows.length !== knownN) {
      known = new Set(rows.map(r => String(r.ticker || '').toUpperCase()).filter(Boolean));
      knownN = rows.length;
    }
    return known;
  }
  const SHAPE = /^\$?(?:[A-Z][A-Z0-9]{0,6}(?:[.-][A-Z0-9]{1,4})?(?:=F|=X)?|\^[A-Z0-9]{2,9}|[0-9]{4,6}\.[A-Z]{1,2})$/;
  // Places where a ticker-looking word is NOT a link (inputs, controls, the
  // ticker being valued, the tape, chart internals, code).
  const SKIP = 'input,textarea,select,option,button,a,label,svg,canvas,script,style,code,pre,[contenteditable="true"],' +
               '.tk-nolink,.ticker-tape,#s-tic,#ticker,.val-subtabs,.tabs,.tab-btn,.ta-tools,.ta-tool,.modal-title,[onclick],[role="button"]';

  // Words that are also tickers but appear far more often as UI labels / units.
  // (Explicit "(USD)" / "$ALL" mentions in text still link.)
  const STOP = new Set(['A', 'ALL', 'AI', 'ANY', 'ARE', 'BUY', 'CAN', 'CASH', 'ETF', 'FOR', 'GO', 'HIGH', 'IT', 'KEY', 'LONG',
                        'LOW', 'NEW', 'NOW', 'ON', 'ONE', 'OPEN', 'SELL', 'SHORT', 'TOP', 'TWO', 'USD', 'YOU', 'BE', 'SO', 'UP']);
  // z350 (SR-141): SAR in "3.75 SAR" or "USD/SAR" is the riyal, not Saratoga; COP the peso, not ConocoPhillips. A currency
  // code beside a number, a slash or "per" in its own cell is left as text
  const CCY = new Set('AED ARS AUD BRL CAD CHF CLP CNY COP CZK DKK EGP EUR GBP HKD HUF IDR ILS INR ISK JPY KRW KWD MAD MXN MYR NGN NOK NZD PEN PHP PKR PLN QAR RON RUB SAR SEK SGD THB TRY TWD UAH USD VND ZAR'.split(' '));
  function isCurrencyCode(el, t) {
    if (!CCY.has(t)) return false;
    const near = String((el.parentElement && el.parentElement.textContent) || el.textContent || '').slice(0, 160);
    return new RegExp(`[\\d.,]\\s*${t}\\b|\\b[A-Z]{3}\\s*/\\s*${t}\\b|\\b${t}\\s*/\\s*[A-Z]{3}\\b|\\bper\\s+${t}\\b|\\b${t}\\s+per\\b|${t}=X`).test(near);
  }
  // z400 (SR-252): a rating is a grade, not a company: 'AA' is not Alcoa, 'BB' not BlackBerry, 'CC' not Chemours. The Credit
  // pages mark theirs tk-nolink; anywhere else the word 'rating' beside the grade says so (the WACC box: 'Synthetic Rating AA').
  // 'OI' at the head of an options table is open interest (O-I Glass), 'RSI' the indicator (Rush Street), 'OR' the word (OR Royalties)
  const GRADE = new Set(['AAA', 'AA', 'BBB', 'BB', 'CCC', 'CC']);
  function isLabelWord(el, t) {
    if (GRADE.has(t)) return !el.closest('td') && /\brating/i.test(String((el.parentElement && el.parentElement.textContent) || '').slice(0, 160));
    if (t === 'OI') return !!el.closest('th');
    if (t === 'RSI') return !/rush street/i.test(String((el.parentElement && el.parentElement.textContent) || '').slice(0, 160)) && !el.closest('td');
    return t === 'OR' && !el.closest('td');
  }
  function tagLeaf(el, set) {
    if (el.nodeType !== 1 || el.classList.contains('tk-link')) return;
    if (el.children.length) {
      // e.g. <div>XLK <span>(auto)</span></div>: link the ticker text node only
      if (el.children.length > 3 || (el.textContent || '').length > 40 || el.closest(SKIP)) return;
      for (const n of [...el.childNodes]) {
        if (n.nodeType !== 3) continue;
        const raw = n.textContent.trim();
        if (!raw || raw.length > 14 || !SHAPE.test(raw)) continue;
        const t = raw.replace(/^\$/, '');
        if (!set.has(t) || STOP.has(t) || t.length === 1 || isCurrencyCode(el, t) || isLabelWord(el, t)) continue;
        const s = document.createElement('span');
        s.className = 'tk-link'; s.dataset.tk = t; s.tabIndex = 0; s.setAttribute('role', 'link'); s.title = `Value ${t}`;
        s.textContent = n.textContent;
        n.parentNode.replaceChild(s, n);
      }
      return;
    }
    const raw = (el.textContent || '').trim();
    if (raw.length < 1 || raw.length > 14 || !SHAPE.test(raw)) return;
    const t = raw.replace(/^\$/, '');
    if (!set.has(t) || STOP.has(t) || t.length === 1) return;   // single letters = grades/labels (A, B, C, F, X)
    if (el.closest(SKIP) || isCurrencyCode(el, t) || isLabelWord(el, t)) return;
    el.classList.add('tk-link');
    el.dataset.tk = t;
    if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
    el.setAttribute('role', 'link');
    el.title = el.title || `Value ${t}`;
  }

  // "(TSLA)" and "$TSLA" inside running news / description text
  const INLINE_SCOPES = '.news-item-summary,.news-item-body,.news-summary,.news-item-text,#s-description,.summary-description';
  // z400: '(AP)' in 'NEW YORK (AP)' is a news agency, not Ampco-Pittsburgh; 'average brokerage recommendation (ABR)' is not Arbor
  // Realty, 'artificial intelligence (AI)' not C3.ai. A symbol in brackets links when the words before it name the company: one of
  // its name's words, or one that spells the symbol ('Google (GOOG)', 'SpaceX (SPCX)'). '$TSLA' always links.
  const DULL = new Set(['the', 'inc', 'corp', 'corporation', 'company', 'co', 'group', 'holdings', 'holding', 'ltd', 'limited', 'plc', 'of', 'and', 'class', 'trust', 'fund', 'etf', 'n', 'v', 's', 'a']);
  const wordsOf = x => (String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || []);
  let nameMemo = { rows: null, map: new Map() };
  function nameOf(t) {
    let rows = null;
    try { rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || null; } catch (e) {}
    if (rows !== nameMemo.rows) nameMemo = { rows, map: new Map((rows || []).map(r => [String(r.ticker || '').toUpperCase(), r.name || ''])) };
    return nameMemo.map.get(t) || '';
  }
  const spells = (w, t) => { if (t.length < 3 || w[0] !== t[0].toLowerCase()) return false; let i = 0; for (const ch of w) if (ch === t[i].toLowerCase() && ++i === t.length) return true; return false; };
  function namedBefore(txt, at, t, name) {
    if (!name) return true;                                      // no name on file to check it with: as before
    const before = wordsOf(txt.slice(Math.max(0, at - 90), at)).slice(-8), nm = wordsOf(name).filter(w => !DULL.has(w));
    if (!before.length) return false;
    if (nm.some(n => before.some(w => w === n || (n.length >= 4 && w.length >= 4 && (w.startsWith(n) || n.startsWith(w) || w.endsWith(n) || n.endsWith(w)))))) return true;
    return !CCY.has(t) && before.some(w => w === t.toLowerCase() || spells(w, t.replace(/[^A-Z]/g, '')));
  }
  const INLINE_RE = /\(([A-Z][A-Z0-9.]{0,6})\)|\$([A-Z][A-Z0-9.]{0,6})\b/g;
  function linkifyInline(root, set) {
    const scopes = root.matches && root.matches(INLINE_SCOPES) ? [root] : [...(root.querySelectorAll ? root.querySelectorAll(INLINE_SCOPES) : [])];
    for (const sc of scopes) {
      const walker = document.createTreeWalker(sc, NodeFilter.SHOW_TEXT);
      const nodes = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement && !n.parentElement.closest('.tk-link,' + SKIP) && INLINE_RE.test(n.textContent)) nodes.push(n);
        INLINE_RE.lastIndex = 0;
      }
      for (const n of nodes) {
        const txt = n.textContent, frag = document.createDocumentFragment();
        let last = 0, m, changed = false;
        INLINE_RE.lastIndex = 0;
        while ((m = INLINE_RE.exec(txt))) {
          const t = m[1] || m[2];
          if (!set.has(t) || (m[1] && !namedBefore(txt, m.index, t, nameOf(t)))) continue;
          const tokStart = m.index + m[0].indexOf(t);
          frag.appendChild(document.createTextNode(txt.slice(last, tokStart)));
          const s = document.createElement('span');
          s.className = 'tk-link'; s.dataset.tk = t; s.tabIndex = 0; s.setAttribute('role', 'link'); s.title = `Value ${t}`;
          s.textContent = t;
          frag.appendChild(s);
          last = tokStart + t.length; changed = true;
        }
        if (!changed) continue;
        frag.appendChild(document.createTextNode(txt.slice(last)));
        n.parentNode.replaceChild(frag, n);
      }
    }
  }

  function scan(root) {
    const set = knownSet();
    if (!set || !set.size || !root) return;
    if (root.nodeType === 1) tagLeaf(root, set);
    const els = root.querySelectorAll ? root.querySelectorAll('span,td,th,div,li,strong,b,em,small,p,h4,h5') : [];
    for (const el of els) tagLeaf(el, set);
    linkifyInline(root, set);
  }

  // ---------- news cards: a company's health and value are for companies ----------
  // z400 (SR-255): the dollar index read 'CO. NEUTRAL 63' with a 'Value DX-Y.NYB' button, gold 'CO. NEUTRAL 51'. An index, a future,
  // a currency, a coin or a fund has no company health, so the grade is left out, and the button opens the chart instead of
  // promising a value. Wrapped here because app.js reads both by name when it draws
  function assetOf(x) {
    const row = x && typeof x === 'object' ? x : null, t = String((row ? row.ticker : x) || '').toUpperCase();
    try {
      const r = row || (typeof state !== 'undefined' && state.stockbook && (state.stockbook.rows || []).find(q => String(q.ticker || '').toUpperCase() === t)) || null;
      if (r && typeof classifyAssetRow === 'function') return classifyAssetRow(r);
      if (typeof classifyAsset === 'function') return classifyAsset(t);
    } catch (e) {}
    return 'equity';
  }
  const isCompany = x => ['equity', 'private'].includes(assetOf(x));
  const healthOf = window.computeCompanyHealth;
  if (typeof healthOf === 'function' && !healthOf._z400) {
    const w = function (s) { return s && !isCompany(s) ? null : healthOf.apply(this, arguments); };
    w._z400 = true; window.computeCompanyHealth = w;
  }
  function fixCards(root) {
    for (const b of (root && root.querySelectorAll ? root.querySelectorAll('button.news-item-cta') : [])) {
      const m = /^\s*Value (\S+) →\s*$/.exec(b.textContent || '');
      if (!m || isCompany(m[1])) continue;
      b.textContent = `Open ${m[1]} →`;
      b.title = `${m[1]} is not a company, so there is nothing to value: this opens its chart`;
    }
  }
  const drawFeed = window.renderNewsFeed;
  if (typeof drawFeed === 'function' && !drawFeed._z400) {
    const w = function () { const out = drawFeed.apply(this, arguments); try { fixCards(document.getElementById('news-feed')); } catch (e) {} return out; };
    w._z400 = true; Object.keys(drawFeed).forEach(k => { w[k] = drawFeed[k]; }); window.renderNewsFeed = w;
  }

  // Batched re-scan of whatever the app (re)renders.
  const pending = new Set();
  let timer = null;
  function queue(node) {
    pending.add(node);
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const nodes = [...pending]; pending.clear();
      for (const n of nodes) if (n.isConnected) scan(n);
    }, 250);
  }
  const mo = new MutationObserver(muts => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) queue(n);
    // text-only updates (e.g. a cell's textContent replaced)
    for (const m of muts) if (m.type === 'characterData' && m.target.parentElement) queue(m.target.parentElement);
  });
  function start() {
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    // full pass once the Stock Book has loaded (it arrives after first paint)
    let tries = 0;
    const wait = setInterval(() => {
      const set = knownSet();
      if ((set && set.size) || ++tries > 60) { clearInterval(wait); if (set && set.size) scan(document.body); }
    }, 1000);
  }

  // ---------- navigation ----------
  function goToValuation(t) {
    t = String(t || '').trim().toUpperCase().replace(/^\$/, '');
    if (!t) return;
    const inp = document.getElementById('ticker');
    if (!inp) return;
    inp.value = t;
    try { if (typeof switchTab === 'function') switchTab('valuation'); } catch (e) {}
    // land on the Overview (company summary + chart), at the top
    const ov = document.querySelector('.val-subtab[data-subtab="overview"]');
    if (ov && !ov.classList.contains('active')) ov.click();
    document.getElementById('fetch-btn')?.click();
    const top = () => { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } };
    top();
    setTimeout(top, 400);
  }
  window.openTickerInValuation = goToValuation;      // existing inline links use this name
  window.valueTicker = goToValuation;

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest && e.target.closest('.tk-link');
    if (!el || !el.dataset.tk) return;
    e.preventDefault();
    e.stopPropagation();
    goToValuation(el.dataset.tk);
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('tk-link')) {
      e.preventDefault();
      goToValuation(e.target.dataset.tk);
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
