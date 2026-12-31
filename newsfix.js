/* ==========================================================================
   newsfix.js — ONE NEWS ARTICLE PUT RIGHT, AND A LONG LIST APPROVED QUICKLY (z411, Opus)
   Load after app.js and before datareview.js / reviewundo.js.

   Collin's note from the app, 12-30 1835 ET (FIX #1): "the save button isn't working [with no main ticker] … I don't need a no
   ticker button, allow to save a fix with no data inputted instead … after hitting save fix or bad article, the box should go
   away and then on the article that has the fix article and all correct buttons … make that say 'are you sure?' before fully
   approving … another button … sudo approve and automatically approve without the are you sure … Approve selected … Auto approve
   these … should ask just an are you sure box and automatically approve all … a select all button because I like to deselect
   sometimes too … a show all … Just show the full 900 lol."

   What went wrong: a fix with other tickers but no main one was refused, and the reason was printed in the page's status line,
   behind the box. And "All correct" after a fix wrote a new, empty record over it.

   How it works now:
     · THE BOX saves whatever is filled in. No main ticker = general news; the other tickers stay on it. It says what is wrong
       inside the box. What the app can read itself (the sector funds the words name, the figures, how this week's stories lean,
       the feed's own summary) is offered, never filled in unasked.
     · TWO STEPS on the card in Review: a fix from the box, "All correct", "ticker only" and "Bad article" each show what will
       be kept and ask "Are you sure?". "Sudo approve" in the box does both steps at once. Everything can be put back from
       Answered (reviewundo.js), as before.
     · THE LIST: Select all / Deselect all, Approve selected and Auto-approve ask once and then do the whole list in one go.
       Ticks are kept here (not in the page), so they survive "Show more" and an answer on another card.

   The record of a fix (app.js setArticleFix, carried by XTRAPP, read by TRAPP2-ANALYTICS fetch_news.py) keeps its shape: no main
   ticker is the verdict 'noticker', as before; its `tickers` may now hold the other ones.
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.NewsFix) return;
  const VER = 'z411';
  const st = { ask: new Map(), sel: new Set(), busy: false };          // ask: card id -> { a, tickers, at }: the answer that waits for its second tap
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  const js = s => esc(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  const flash = (m, k) => { try { if (typeof flashStatus === 'function') flashStatus(m, k || 'success'); } catch (e) {} };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // ------------------------------------------------------------------------------------------------ words (pure, tested)
  const SYMBOL = /^[\^A-Z0-9][A-Z0-9.\-=^:/]{0,15}$/;
  const symbols = s => [...new Set(String(s || '').toUpperCase().split(/[,;\s]+/).map(x => x.replace(/^\$/, '')).filter(Boolean))];
  // State Street's eleven sector funds, and the words that name a whole sector in a headline (a company's own name is the matcher's job)
  const FUNDS = [
    ['XLK', 'technology', 'Technology', /\b(?:tech|technology|artificial intelligence|software|semiconductors?|chips?|chipmakers?|data cent(?:er|re)s?|cloud computing)\b/i, /\bAI\b/],
    ['XLV', 'health care', 'Healthcare', /\b(?:pharma|pharmaceuticals?|drugmakers?|biotechs?|biotechnology|health ?care|hospitals?|medical devices?|medtech)\b/i],
    ['XLI', 'industrials', 'Industrials', /\b(?:industrials?|industrial stocks|manufacturers?|manufacturing|airlines?|aerospace|defen[cs]e (?:stocks|companies|contractors|spending)|railroads?|machinery|truckers?|trucking)\b/i],
    ['XLF', 'financials', 'Financial Services', /\b(?:banks?|banking|lenders?|financials|financial stocks|insurers?)\b/i],
    ['XLE', 'energy', 'Energy', /\b(?:oil|crude|natural gas|energy (?:stocks|sector|prices)|drillers?|refiners?|OPEC)\b/i],
    ['XLY', 'consumer discretionary', 'Consumer Cyclical', /\b(?:retailers?|retail (?:stocks|sales)|automakers?|carmakers?|homebuilders?|restaurants?|consumer discretionary)\b/i],
    ['XLP', 'consumer staples', 'Consumer Defensive', /\b(?:consumer staples|staples stocks|grocers?|packaged foods?|beverage makers?)\b/i],
    ['XLU', 'utilities', 'Utilities', /\b(?:utilities|utility stocks|power demand)\b/i],
    ['XLB', 'materials', 'Basic Materials', /\b(?:materials stocks|miners|mining stocks|steelmakers?|chemical makers?|copper|lithium)\b/i],
    ['XLRE', 'real estate', 'Real Estate', /\b(?:REITs?|real estate|office landlords?)\b/i],
    ['XLC', 'communication services', 'Communication Services', /\b(?:media stocks|telecoms?|streaming|social media|communication services)\b/i],
  ];
  function sectorFunds(text) {                  // -> [{ t, label }] in the order the words name them
    const s = String(text || ''), out = [];
    for (const [t, label, , ...res] of FUNDS) {
      const at = Math.min(...res.map(r => { const m = r.exec(s); return m ? m.index : Infinity; }));
      if (at < Infinity) out.push({ t, label, at });
    }
    return out.sort((a, b) => a.at - b.at).map(({ t, label }) => ({ t, label }));
  }
  function figuresIn(text) {                    // the amounts and percentages with the words before them: "revenue +18%", "$2.4B"
    const s = String(text || '').replace(/\s+/g, ' '), out = [];
    const re = /((?:[A-Za-z][\w'’-]*\s+){0,3})((?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:trillion|billion|million)|[TBMK]\b)?)|(?:[+\-−]?\d[\d,]*(?:\.\d+)?\s?%))/g;
    for (let m; (m = re.exec(s)) && out.length < 5;) {
      const words = m[1].trim().split(/\s+/).filter(w => w && !/^(?:a|an|the|of|by|to|at|in|on|for|and|or|its|their|with|from|about|roughly|nearly|over|under|more|than|is|was|up|down)$/i.test(w)).slice(-2).join(' ');
      const x = `${words ? words + ' ' : ''}${m[2].replace(/\s+/g, ' ').trim()}`;
      if (!out.includes(x)) out.push(x);
    }
    return out;
  }
  const LEAN = { bullish: '▲ bullish', bearish: '▼ bearish', neutral: '· neutral' };
  // how the stories of the last seven days about these tickers lean; a sector fund counts its sector's stories. Each ticker weighs the same.
  // rows: [{ t, n, score }] with score -1 to +1; label only when every counted ticker has three stories or more, else null (left unmarked)
  function moodOf(tickers, stories, sectorOf, readOf, now) {
    const since = now - 7 * 864e5, rows = [];
    for (const t of tickers.slice(0, 6)) {
      const f = FUNDS.find(x => x[0] === t), pick = [];
      for (const a of stories) {
        if (pick.length >= 250) break;
        if (!a || a._suppressed || !(+a.datetime >= since)) continue;
        if (a.ticker === t || (a.tickers || []).includes(t) || (f && a.ticker && sectorOf(a.ticker) === f[2])) pick.push(a);
      }
      const v = pick.map(readOf).filter(x => x != null);
      rows.push({ t, label: f ? f[1] : t, n: v.length, score: v.length ? v.reduce((x, y) => x + y, 0) / v.length : null });
    }
    const ok = rows.filter(r => r.n >= 3);
    if (!ok.length) return { rows, label: null, score: null };
    const score = ok.reduce((x, r) => x + r.score, 0) / ok.length;
    return { rows, score, label: score > 0.15 ? 'bullish' : score < -0.15 ? 'bearish' : 'neutral' };
  }
  // what the box holds -> the record of the fix. Anything saves: nothing at all, only other tickers, only a tone. was: the article as the feed had it
  function built(now, was) {
    const [m, ...rest] = now.main, extras = rest.concat(now.extra).filter((t, i, a) => t !== m && a.indexOf(t) === i), wrong = now.main.concat(extras).filter(t => !SYMBOL.test(t));
    if (wrong.length) return { wrong: [...new Set(wrong)] };
    const tickers = m ? [m, ...extras] : extras, kept = !!m && same(tickers, [was.ticker, ...(was.tickers || []).filter(t => t !== was.ticker)].filter(Boolean));
    return { verdict: m ? (kept ? 'confirmed' : 'fixed') : 'noticker', tickers, opts: {
      headline: now.headline && now.headline !== was.headline ? now.headline : null, summary: now.summary && now.summary !== was.summary ? now.summary : null,   // only what you changed: the feed's own words are not kept as yours
      sentiment: now.sent || null, impact: now.imp || null, stats: now.stats || null, editedAt: new Date().toISOString(), main: kept ? m : null } };
  }
  // a fix in words, for the card and for Review's history
  function words(fix, pulled) {
    if (!fix) return '';
    if (fix.verdict === 'bad') return 'Bad article, hidden from now on';
    const t = (fix.tickers || []).filter(Boolean), no = fix.verdict === 'noticker' || !t.length, also = no ? t : t.slice(1);
    const out = [no ? 'no main ticker (general news)' : t[0]];
    if (also.length) out.push(`also ${also.join(', ')}`);
    if (fix.sentiment) out.push(LEAN[fix.sentiment] || fix.sentiment);
    if (fix.impact) out.push(`${fix.impact} impact`);
    if (fix.fixHeadline && fix.fixHeadline !== (pulled || {}).headline) out.push('new headline');
    if (fix.fixSummary) out.push('new description');
    if (fix.stats) out.push(`figures: ${clip(fix.stats, 60)}`);
    return out.join(' · ');
  }

  // ------------------------------------------------------------------------------------------------ the article and its card
  const queue = () => { try { return loadReviewQueue(); } catch (e) { return []; } };
  const fixes = () => { try { return loadArticleFixes() || {}; } catch (e) { return {}; } };
  let seen = null;                              // the fixes, read once per drawing (900 cards would read the store 900 times)
  const fixesNow = () => { if (!seen) { seen = fixes(); Promise.resolve().then(() => { seen = null; }); } return seen; };
  let live = null;                              // the feed by article, once per drawing: a card says what the feed says NOW (a ticker found since)
  const liveNow = () => { if (!live) { live = new Map(feed().map(a => [articleKey(a), a])); Promise.resolve().then(() => { live = null; }); } return live; };
  function asOf(q) {                            // a card's main ticker and the other ones in the story, as they stand now
    const a = liveNow().get(q.articleKey) || {}, main = a.ticker || q.matchedTicker || '';
    return { main, others: [...new Set((a.tickers || q.allTickers || []).filter(t => t && t !== main))] };
  }
  const feed = () => { try { return (state.news && state.news.items) || []; } catch (e) { return []; } };
  const cardOf = key => queue().find(x => x && x.type === 'news' && x.articleKey === key) || null;
  const row = t => { try { return typeof getStockbookRow === 'function' ? getStockbookRow(t) : null; } catch (e) { return null; } };
  const pulled = key => { try { return ((_newsMemCache && _newsMemCache.items) || []).find(a => articleKey(a) === key) || _newsHeld.get(key) || null; } catch (e) { return null; } };
  function articleOf(key) {                     // from the feed; else (a story that waits here is held back from it) what was pulled, its card, its fix
    const live = feed().find(a => articleKey(a) === key);
    if (live) return live;
    const raw = pulled(key);
    const c = queue().find(x => x && (x.articleKey === key || (x.key === key && /^news/.test(x.type || '')))), f = fixes()[key], url = /^https?:/.test(key) ? key : null;
    if (!c && !f) return null;
    const t = (c && c.type === 'news' ? c.matchedTicker : (f && f.originalTicker)) || '';
    return { url: (c && c.url) || url || undefined, id: url || (c && c.url) ? undefined : key, ticker: t, tickers: (c && c.allTickers) || (t ? [t] : []),
      headline: (c && c.type === 'news' && c.headline) || (f && (f.fixHeadline || f.headline)) || '', summary: (raw && !raw._humanEdited && raw.summary) || '', source: (c && c.source) || (raw && raw.source) || '', _fromCard: true };
  }
  const pulledOf = a => a._pulled || { ticker: a.ticker || '', tickers: (a.tickers || []).slice(), headline: a.headline || '', summary: a.summary || '', expandedSummary: a.expandedSummary || '', sentiment: a.sentiment || null, impact: a.impact || null };
  // ------------------------------------------------------------------------------------------------ the page, in parts
  // Review draws itself anew after every answer. With 900 cards that took a third of a second each time, lost what was typed on the other
  // cards and moved the page under your thumb. draw() keeps the cards that didn't change and touches only the parts that did.
  let on = null;                                // { list: the element with the cards, top, head, end, rest: their HTML, els: id -> element, html: id -> HTML }
  const made = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  function draw(body, p) {                      // -> false: no real page (the tests), the caller writes it whole
    if (!body || typeof body.appendChild !== 'function' || typeof document.createElement !== 'function') return false;
    const part = k => body.querySelector(`:scope > [data-rv="${k}"]`);
    if (!on || !on.list.isConnected || on.list.parentElement !== body) {
      body.innerHTML = ['top', 'head', 'cards', 'end', 'rest'].map(k => `<div data-rv="${k}">${k === 'cards' ? p.cards.map(c => c[1]).join('') : p[k]}</div>`).join('');
      const list = part('cards'), kids = [...list.children];
      on = { list, top: p.top, head: p.head, end: p.end, rest: p.rest, els: new Map(p.cards.map((c, i) => [c[0], kids[i]])), html: new Map(p.cards) };
    } else {
      for (const k of ['top', 'head', 'end', 'rest']) if (on[k] !== p[k]) { part(k).innerHTML = p[k]; on[k] = p[k]; }
      const want = new Set(p.cards.map(c => c[0]));
      for (const [id, el] of on.els) if (!want.has(id)) { el.remove(); on.els.delete(id); on.html.delete(id); }
      let at = on.list.firstElementChild;
      for (const [id, html] of p.cards) {
        let el = on.els.get(id);
        if (!el || on.html.get(id) !== html) {
          const n_ = made(html);
          if (el) { if (at === el) at = el.nextElementSibling; el.remove(); }
          on.els.set(id, n_); on.html.set(id, html); el = n_;
        }
        if (el === at) at = at.nextElementSibling; else on.list.insertBefore(el, at);
      }
    }
    body.querySelectorAll('.review-select').forEach(c => { if (c.checked !== st.sel.has(c.dataset.rev)) c.checked = st.sel.has(c.dataset.rev); });
    return true;
  }
  const drawn = () => (on && on.list.isConnected ? on.els : new Map());
  function redraw(id) {                         // one card where it stands; the whole page only when it isn't on it
    const el = drawn().get(id), q = queue().find(x => x.id === id);
    seen = null;
    if (el && q && q.type === 'news') { const html = card(q), n_ = made(html); el.replaceWith(n_); on.els.set(id, n_); on.html.set(id, html); const c = n_.querySelector('.review-select'); if (c) c.checked = st.sel.has(id); return; }
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }
  const news = () => { if (typeof renderNewsFeed === 'function') { try { renderNewsFeed(); } catch (e) {} } };

  // ------------------------------------------------------------------------------------------------ the card in Review
  const pick = q => `<label style="position:absolute;top:4px;right:4px;display:flex;align-items:center;gap:4px;cursor:pointer;padding:6px"><input type="checkbox" class="review-select" data-rev="${esc(q.id)}" style="cursor:pointer;width:15px;height:15px"><span style="font-family:var(--mono);font-size:9px;color:var(--ink-faint)">select</span></label>`;
  const btn = (label, call, bg, title) => `<button class="btn${bg ? '' : ' btn-ghost'}" style="font-size:10px;${bg ? `background:${bg}` : ''}" onclick="${call}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
  function sure(what, yes, no) {
    return `<div role="group" aria-label="Are you sure?" style="border:1px solid var(--amber);border-radius:4px;padding:8px 10px;font-family:var(--mono);font-size:11px;line-height:1.55;color:var(--ink)">
        <div style="overflow-wrap:anywhere">${what}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:7px"><strong style="color:var(--amber)">Are you sure?</strong>${yes}${no}</div></div>`;
  }
  function card(q) {
    const id = js(q.id), f = fixesNow()[q.articleKey], a = st.ask.get(q.id), { main, others } = asOf(q);
    let act;
    if (f) act = sure(`<strong>Your fix:</strong> ${esc(words(f, { headline: q.headline }))}`, btn('✓ Yes, approve', `NewsFix.yes('${id}')`, 'var(--pos)'),
      btn('✎ Change it', `openArticleEditor('${js(q.articleKey)}')`) + btn('↩ Take it back', `NewsFix.takeBack('${id}')`, '', 'Removes your fix. The article is as the feed had it, and the card stays open.'));
    else if (a) act = sure(esc(a.a === 'bad' ? 'Bad article: hidden from now on.' : a.a === 'ticker' ? `Main ticker: ${a.tickers[0]}${a.tickers.length > 1 ? `, also ${a.tickers.slice(1).join(', ')}` : ''}.`
      : main ? `All correct: ${main}${others.length ? `, also ${others.join(', ')}` : ''}.` : `All correct: general news with no main ticker${others.length ? `, also ${others.join(', ')}` : ''}.`),
      btn('✓ Yes', `NewsFix.yes('${id}')`, a.a === 'bad' ? 'var(--neg)' : 'var(--pos)'), btn('No, go back', `NewsFix.no('${id}')`));
    else act = `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        ${btn('✓ All correct', `NewsFix.ask('${id}','correct')`, 'var(--pos)')}
        <button class="btn" style="font-size:10px;background:#7faaca;color:#000" onclick="openArticleEditor('${js(q.articleKey)}')" title="Edit ticker, headline, description, sentiment and impact">✎ Fix article (any field)</button>
        <input id="newsfix-${esc(q.id)}" placeholder="quick ticker fix" aria-label="The right ticker for this article" style="background:var(--bg-card);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:10px;padding:4px 6px;border-radius:3px;width:130px;text-transform:uppercase">
        ${btn('↳ ticker only', `NewsFix.ask('${id}','ticker')`)}${btn('✕ Bad article', `NewsFix.ask('${id}','bad')`, 'var(--neg)')}${btn('Skip', `reviewDismiss('${id}')`, '', 'Keeps this article out of Review. You can put it back from Answered.')}
      </div>`;
    return `
    <div class="company-card" style="border-left:3px solid ${f || a ? 'var(--amber)' : '#7faaca'};margin:0 0 10px;position:relative" data-rev="${esc(q.id)}">
      ${pick(q)}
      <div style="font-family:var(--mono);font-size:9px;color:#7faaca;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;padding-right:70px">📰 News ticker check${q.source ? ' · ' + esc(q.source) : ''}</div>
      <div style="font-family:var(--serif);font-size:13px;color:var(--ink);margin-bottom:6px;padding-right:20px">${esc(q.headline)}</div>
      <div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);margin-bottom:8px;overflow-wrap:anywhere">
        Matched to: <strong style="color:var(--ink)">${esc(main || '—')}</strong>${main && !q.matchedTicker ? ' (found since)' : ''}${q.suggestedTicker ? ` · matcher suggests <strong style="color:var(--amber)">${esc(q.suggestedTicker)}</strong>` : ''}${others.length ? ` (${main ? '+ ' : 'the feed names '}${esc(others.join(', '))})` : ''}
        ${q.url ? ` · <a href="${esc(q.url)}" target="_blank" rel="noopener" style="color:var(--amber)">read ↗</a>` : ''}
      </div>
      ${act}
    </div>`;
  }
  function ask(id, a) {
    const o = { a, at: Date.now() };
    if (a === 'ticker') {
      const el = document.getElementById('newsfix-' + id);
      o.tickers = symbols(el && el.value);
      const bad = o.tickers.filter(t => !SYMBOL.test(t));
      if (!o.tickers.length || bad.length) { if (el) { el.style.borderColor = 'var(--neg)'; el.focus && el.focus(); } flash(bad.length ? `${bad.join(', ')} can't be a ticker` : 'Type the right ticker first', 'error'); return; }
    }
    st.ask.clear();                             // one question at a time
    const open = [...drawn().keys()].filter(x => x !== id && asked.has(x));
    asked.clear(); asked.add(id); st.ask.set(id, o);
    for (const x of open) redraw(x);
    redraw(id);
  }
  const asked = new Set();                      // the cards drawn with a question, so an earlier one goes back to its buttons
  function no(id) { st.ask.delete(id); asked.delete(id); redraw(id); }
  function yes(id) {
    const a = st.ask.get(id), q = queue().find(x => x.id === id), f = q && fixes()[q.articleKey];
    if (!q || (!a && !f)) return;
    if (a && Date.now() - a.at < 350) return;   // the second half of a double tap is not a second thought
    st.ask.delete(id); asked.delete(id); st.sel.delete(id);
    if (!f && a.a === 'ticker') reviewNewsFix(id, a.tickers);
    else if (!f && a.a === 'bad') reviewNewsBad(id);
    else reviewNewsConfirm(id);                 // what stands is accepted: the fix if there is one, else the feed's ticker
  }
  function drop(key) {                          // a fix taken away: its deletion travels, and the article in the feed is as it came
    const m = fixes();
    if (m[key]) { if (typeof recordXtrappTombstone === 'function') recordXtrappTombstone('fix', key); delete m[key]; saveArticleFixes(m); }
    const a = feed().find(x => articleKey(x) === key);
    if (a && typeof unapplyArticleFix === 'function') unapplyArticleFix(a);
  }
  function takeBack(id) {
    const q = queue().find(x => x.id === id);
    if (!q) return;
    drop(q.articleKey); news(); redraw(id);
    flash('Your fix is taken back. The card stays open.');
  }

  // ------------------------------------------------------------------------------------------------ the box
  const INPUT = 'width:100%;background:var(--bg-card);border:1px solid var(--rule);color:var(--ink);font-family:var(--mono);font-size:12px;padding:7px;border-radius:4px;box-sizing:border-box';
  const label = (text, more, id) => `<label${id ? ` for="${id}"` : ''} style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);text-transform:uppercase;letter-spacing:0.05em;margin:10px 0 3px;display:block">${text}${more || ''}</label>`;
  const chip = (text, attr, title) => `<button type="button" class="btn btn-ghost" ${attr} style="font-size:10px;padding:3px 8px;border:1px dashed var(--amber)"${title ? ` title="${esc(title)}"` : ''}>${text}</button>`;
  function open(key) {
    const article = articleOf(key);
    if (!article) { flash('Article not found in the current feed', 'error'); return; }
    const fix = fixes()[key] || null, was = pulledOf(article), t0 = (fix && fix.tickers) || [], bad = !!fix && fix.verdict === 'bad';
    const noMain = fix && !bad ? fix.verdict === 'noticker' || !t0.length : !was.ticker;
    const main = noMain ? '' : (fix && !bad ? t0[0] : was.ticker) || '';
    const extra = (fix && !bad ? t0 : was.tickers || []).filter(t => t && t !== main);
    const v = { sent: (fix && fix.sentiment) || null, imp: (fix && fix.impact) || null };
    const head0 = (fix && fix.fixHeadline) || was.headline || '', sum0 = (fix && fix.fixSummary) || was.summary || '';
    const proposed = !main && !fix && article._proposedTicker;
    document.getElementById('article-editor-modal')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'article-editor-modal';
    wrap.dataset.article = key;                  // the feedback tool's "Point at it" says which article (z412)
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Edit article');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;padding:12px';
    const seg = (cls, xs) => `<div style="display:flex;gap:6px;flex-wrap:wrap">${xs.map(([s, l]) => `<button type="button" class="btn btn-ghost ${cls}" data-s="${s}" aria-pressed="false" style="font-size:11px">${l}</button>`).join('')}</div>`;
    wrap.innerHTML = `
      <div style="background:var(--bg-panel,#16181d);border:1px solid var(--rule);border-radius:8px;max-width:560px;width:100%;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;overflow:hidden">
       <div style="overflow-y:auto;padding:14px 16px 8px;-webkit-overflow-scrolling:touch">
        <div style="font-family:var(--mono);font-size:10px;color:#7faaca;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px" class="card-title">✎ Edit article</div>
        <div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);line-height:1.5">${esc(article.source || '')}${fix ? `${article.source ? ' · ' : ''}your last fix: ${esc(words(fix, was))}` : ''}${article.url ? ` · <a href="${esc(article.url)}" target="_blank" rel="noopener" style="color:var(--amber)">read the article ↗</a>` : ''}</div>
        ${label('Headline', '', 'ae-headline')}<input id="ae-headline" style="${INPUT}" value="${esc(head0)}">
        ${label('Main ticker', ' <span style="text-transform:none;letter-spacing:0">· empty = general news, not about one company</span>', 'ae-main')}
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><input id="ae-main" style="${INPUT};text-transform:uppercase;width:140px" autocapitalize="characters" autocomplete="off" value="${esc(main)}"><span id="ae-main-tip">${proposed ? chip(`matcher suggests ${esc(proposed)}`, `data-ae-main="${esc(proposed)}"`) : ''}</span></div>
        ${label('Other tickers in it', '', 'ae-extra')}<input id="ae-extra" style="${INPUT};text-transform:uppercase" autocapitalize="characters" autocomplete="off" value="${esc(extra.join(', '))}" placeholder="e.g. MSFT, NVDA">
        <div id="ae-funds" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:5px"></div>
        ${label('Figures it mentions', '', 'ae-stats')}<input id="ae-stats" style="${INPUT}" value="${esc((fix && fix.stats) || '')}" placeholder="e.g. revenue +18% · $2.4B buyback · EPS $1.92">
        <div id="ae-figures" style="margin-top:5px"></div>
        ${label('Description', '', 'ae-summary')}<textarea id="ae-summary" style="${INPUT};min-height:84px;resize:vertical">${esc(sum0)}</textarea>
        <div id="ae-from" style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:3px"></div>
        ${label('Sentiment', ' <span style="text-transform:none;letter-spacing:0">· tap again to leave it unmarked</span>')}${seg('ae-sent', [['bullish', '▲ bullish'], ['neutral', '· neutral'], ['bearish', '▼ bearish']])}
        <div id="ae-mood" style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.55;margin-top:5px"></div>
        ${label('Impact')}${seg('ae-imp', [['high', 'high'], ['medium', 'medium'], ['low', 'low']])}
        <div id="ae-low" style="margin-top:5px"></div>
       </div>
       <div style="border-top:1px solid var(--rule);padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px))">
        <div id="ae-msg" role="status" style="font-family:var(--mono);font-size:11px;line-height:1.5;color:var(--neg);overflow-wrap:anywhere"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn" id="ae-save" style="font-size:11px;background:var(--pos)" title="Saves it as it stands, with whatever is filled in. The card then asks if you are sure.">Save fix</button>
          <button type="button" class="btn" id="ae-sudo" style="font-size:11px;background:var(--amber);color:#000" title="Saves and approves in one tap, without asking again">⚡ Sudo approve</button>
          <button type="button" class="btn" id="ae-bad" style="font-size:11px;background:var(--neg)">✕ Bad article</button>
          <button type="button" class="btn btn-ghost" id="ae-cancel" style="font-size:11px">Cancel</button>
        </div>
       </div>
      </div>`;
    document.body.appendChild(wrap);
    const $ = s => wrap.querySelector(s), msg = m => { $('#ae-msg').textContent = m || ''; $('#ae-msg').style.margin = m ? '0 0 8px' : '0'; };
    const mark = () => { for (const [cls, k] of [['.ae-sent', 'sent'], ['.ae-imp', 'imp']]) wrap.querySelectorAll(cls).forEach(b => { const on = b.dataset.s === v[k]; b.setAttribute('aria-pressed', String(on)); b.style.outline = on ? '2px solid var(--amber)' : 'none'; }); };
    const typed = () => ({ main: symbols($('#ae-main').value), extra: symbols($('#ae-extra').value), headline: $('#ae-headline').value.trim(), stats: $('#ae-stats').value.trim(), summary: $('#ae-summary').value.trim(), sent: v.sent, imp: v.imp });
    let start = null;                            // what the box held when it opened, to know if there is anything to lose
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    const leave = () => { if (JSON.stringify(typed()) !== start) { msg('Not saved yet. Press Save fix, or Cancel to drop it.'); return; } close(); };
    const onKey = e => { if (e.key === 'Escape' && document.body.contains(wrap) && !document.getElementById('fb-modal')) leave(); };      // the feedback box may lie on top
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', e => { if (e.target === wrap) leave(); });

    // what the app can read itself, offered under each field
    const offer = () => {
      const now = typed(), text = `${now.headline}. ${now.summary}`, has = new Set(now.main.concat(now.extra));
      const f = sectorFunds(text).filter(x => !has.has(x.t));
      $('#ae-funds').innerHTML = f.map(x => chip(`+ ${x.t} ${x.label}`, `data-ae-add="${x.t}"`, 'State Street sector fund: the words name this sector')).join('') + (f.length > 1 ? chip('+ all', `data-ae-add="${f.map(x => x.t).join(',')}"`) : '');
      const g = now.stats ? [] : figuresIn(text);
      $('#ae-figures').innerHTML = g.length ? chip(`use: ${esc(g.join(' · '))}`, 'data-ae-figures') : '';
      $('#ae-low').innerHTML = !now.main.length && !v.imp ? chip('general news: low', 'data-ae-low', 'News that is about no one company seldom moves a price by itself') : '';
      const all = [...has], m = all.length && feed().length ? mood(all, key) : null, el = $('#ae-mood');
      el.innerHTML = !m || !m.rows.some(r => r.n) ? '' : `${m.rows.length > 1 ? "This week's stories" : `This week's stories about ${esc(m.rows[0].label)}`}: ${m.rows.filter(r => r.n).map(r => `${m.rows.length > 1 ? esc(r.label) + ' ' : ''}${r.score > 0 ? '+' : r.score < 0 ? '−' : ''}${Math.abs(r.score).toFixed(2)} <span style="color:var(--ink-faint)">(${r.n})</span>`).join(' · ')}. `
        + (m.label ? `${m.rows.filter(r => r.n >= 3).length > 1 ? 'Average' : 'Lean'} ${m.score > 0 ? '+' : m.score < 0 ? '−' : ''}${Math.abs(m.score).toFixed(2)} ${v.sent === m.label ? `= ${LEAN[m.label]}` : chip(`use ${LEAN[m.label]}`, `data-ae-sent="${m.label}"`)}` : 'Too few to say, so it stays unmarked.');
    };
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(offer, 350); };
    wrap.addEventListener('input', () => { msg(''); later(); });
    wrap.addEventListener('click', e => {
      const at = s => (e.target && e.target.closest ? e.target.closest(s) : null), add = at('[data-ae-add]'), m = at('[data-ae-main]'), s = at('[data-ae-sent]');
      if (add) { const el = $('#ae-extra'); el.value = symbols(el.value).concat(add.dataset.aeAdd.split(',')).filter((t, i, a) => a.indexOf(t) === i).join(', '); offer(); }
      if (m) { $('#ae-main').value = m.dataset.aeMain; $('#ae-main-tip').innerHTML = ''; offer(); }
      if (s) { v.sent = s.dataset.aeSent; mark(); offer(); }
      if (at('[data-ae-figures]')) { $('#ae-stats').value = figuresIn(`${$('#ae-headline').value}. ${$('#ae-summary').value}`).join(' · '); offer(); }
      const a = at('.ae-sent'), b = at('.ae-imp');
      if (a) { v.sent = v.sent === a.dataset.s ? null : a.dataset.s; mark(); offer(); }
      if (b || at('[data-ae-low]')) { v.imp = !b ? 'low' : v.imp === b.dataset.s ? null : b.dataset.s; mark(); offer(); }
    });
    $('#ae-cancel').addEventListener('click', close);

    function save(sudo) {
      const now = typed(), x = built(now, was);
      if (x.wrong) { msg(`${x.wrong.join(', ')} can't be a ticker. Put it right or take it out.`); return; }
      const learn = now.sent && now.sent !== (fix && fix.sentiment) && (now.sent === 'bullish' || now.sent === 'bearish');
      setArticleFix(article, x.verdict, x.tickers, x.opts);
      done(sudo, learn ? { text: `${now.headline || was.headline}. ${now.summary || was.summary}`, dir: now.sent } : null);
    }
    function done(sudo, learn) {
      const f = fixes()[key], q = cardOf(key), said = words(f, was);
      if (!article._fromCard) { if (typeof unapplyArticleFix === 'function') unapplyArticleFix(article); applyArticleFix(article); }
      let cues = 0;                              // a tone you mark teaches the word list, once (as before)
      if (learn) try { if (typeof retrainLexicon === 'function') cues = retrainLexicon(learn.text, learn.dir) || 0; } catch (e) {}
      close();
      if (q) {
        st.ask.delete(q.id); asked.delete(q.id);
        if (sudo) { st.sel.delete(q.id); reviewNewsConfirm(q.id); }
        else { redraw(q.id); const el = drawn().get(q.id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
      } else if (f && f.verdict !== 'bad') report(key, article, f, said, sudo);
      news();
      flash(`${sudo ? 'Approved' : q ? 'Saved. The card asks once more' : 'Saved'}: ${said}${cues ? ` · learned ${cues} ${learn.dir} cue${cues === 1 ? '' : 's'}` : ''}`);
    }
    $('#ae-save').addEventListener('click', () => save(false));
    $('#ae-sudo').addEventListener('click', () => save(true));
    $('#ae-bad').addEventListener('click', () => { setArticleFix(article, 'bad', []); done(false, null); });
    mark(); offer(); start = JSON.stringify(typed());
    if (!sum0) stored(article, key).then(r => {  // the feed on this page has no summary: the news store may
      if (!r || !r.summary || !document.body.contains(wrap) || $('#ae-summary').value.trim()) return;
      const clean = JSON.stringify(typed()) === start;
      $('#ae-summary').value = clip(r.summary, 1200); $('#ae-from').textContent = "the feed's own summary, from the news store";
      was.summary = clip(r.summary, 1200);
      if (clean) start = JSON.stringify(typed());
      offer();
    }, () => {});
  }
  function mood(tickers, key) {
    const read = a => { const f = a.sentiment || (typeof extractSentiment === 'function' ? extractSentiment(`${a.headline || ''} ${a.summary || ''}`).label : null); return f === 'bullish' ? 1 : f === 'bearish' ? -1 : f === 'neutral' ? 0 : null; };
    try { return moodOf(tickers, feed().filter(a => articleKey(a) !== key), t => (row(t) || {}).sector || '', read, Date.now()); } catch (e) { return null; }
  }
  async function stored(article) {               // this one story from the news store (public read key, as the feed reads it)
    const base = typeof getAnalyticsSupabaseUrl === 'function' ? getAnalyticsSupabaseUrl() : '';
    if (!base || !article.url || typeof _analyticsSupabaseHeaders !== 'function') return null;
    const r = await fetch(`${base}/rest/v1/news_articles?select=summary,source,published_at&url=eq.${encodeURIComponent(article.url)}&limit=1`, { headers: _analyticsSupabaseHeaders() });
    return r.ok ? (await r.json())[0] || null : null;
  }
  // a fix made from the news feed, with no open card: it waits in Review as a 'news fix' for your yes; sudo answers it at once
  function report(key, article, f, said, sudo) {
    const main = f.verdict === 'noticker' ? null : (f.tickers || [])[0] || null, all = queue(), old = all.find(x => x && x.type === 'newsFix' && x.key === key);
    const say = { label: `News fix: ${said}`, detail: `"${clip(f.fixHeadline || article.headline, 120)}"`, ticker: main };
    if (old) { Object.assign(old, say); saveReviewQueue(all); }                        // made again before you approved the first one
    else flagForReview('newsFix', Object.assign({ key, options: [{ label: 'Approve fix', action: 'approveNewsFix' }, { label: 'Revert', action: 'revertNewsFix' }] }, say));
    const rep = queue().find(x => x && x.type === 'newsReport' && (x.articleKey || x.key) === key);
    if (rep) { try { if (window.ReviewLog) window.ReviewLog.say(rep.id, { v: 'chg', a: 'newsReportFix', w: `Fixed: ${said}` }); } catch (e) {} saveReviewQueue(queue().filter(x => x.id !== rep.id)); }
    const c = queue().find(x => x && x.type === 'newsFix' && x.key === key);
    if (sudo && c) { try { if (window.ReviewLog) window.ReviewLog.say(c.id, { v: 'yes', a: 'approveNewsFix', w: 'Approve fix' }); } catch (e) {} saveReviewQueue(queue().filter(x => x.id !== c.id)); }
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }

  // ------------------------------------------------------------------------------------------------ the list
  const n = k => k.toLocaleString('en-US');
  const shownIds = () => { const DR = window.DataReview; return queue().filter(q => q.type !== 'dataCheck' && (!DR || !DR.inFilter || DR.inFilter(q))).map(q => q.id); };
  const chosen = () => { const ids = new Set(shownIds()); for (const id of [...st.sel]) if (!ids.has(id)) st.sel.delete(id); return st.sel; };
  function toolbar(total, whole, where) {       // at the top of the list and, when all of it is on the page, under it too
    const k = chosen().size, all = k > 0 && k >= total;
    const b = (label_, call, style, title) => `<button class="btn${style ? '' : ' btn-ghost'}" style="font-size:10px;padding:5px 10px;${style || ''}" onclick="${call}" title="${esc(title)}">${label_}</button>`;
    return `<span class="nfx-bar" data-total="${total}" data-whole="${whole ? 1 : ''}" data-where="${where || ''}" style="display:flex;gap:6px;flex-wrap:wrap">${b(all ? '☑ Deselect all' : `☐ Select all ${n(total)}`, 'NewsFix.selectAll()', '', all ? 'Takes every tick off' : 'Ticks every item of this list, also those further down. Take single ticks off afterwards.')}${
      k && !all ? b('Clear ticks', 'NewsFix.clear()', '', 'Takes every tick off') : ''}${b(`✓ Approve selected${k ? ` · ${n(k)}` : ''}`, 'reviewApproveSelected()', k ? 'background:var(--pos);' : '', 'Asks once, then approves everything you ticked')}${
      b(`✓✓ Auto-approve ${whole ? 'all' : 'these'} (${n(total)})`, 'reviewAutoApproveAll()', k ? '' : 'background:var(--pos);', `Asks once, then accepts the current value of the ${n(total)} pending items of this list (data checks are decided one by one)`)}</span>`;
  }
  function bars() { document.querySelectorAll('.nfx-bar').forEach(el => { el.outerHTML = toolbar(+el.dataset.total, !!el.dataset.whole, el.dataset.where); }); }
  function ticks() { document.querySelectorAll('.review-select').forEach(c => { c.checked = st.sel.has(c.dataset.rev); }); bars(); }
  function selectAll() { const ids = shownIds(), k = chosen().size; if (k && k >= ids.length) st.sel.clear(); else ids.forEach(id => st.sel.add(id)); ticks(); }
  function clear() { st.sel.clear(); ticks(); }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('change', e => {
    const c = e.target; if (!c || !c.classList || !c.classList.contains('review-select')) return;
    if (c.checked) st.sel.add(c.dataset.rev); else st.sel.delete(c.dataset.rev);
    bars();
  });
  // Many items in one press. The news items are written together (one by one, 900 of them rewrote the whole store 900 times and held the
  // page for minutes); every other kind goes through its own answer, with the page redrawn once at the end.
  function approveMany(items) {
    const m = fixes(), at = Date.now(), gone = new Set(), log = window.ReviewLog;
    let k = 0;
    st.busy = true;
    try {
      if (log) log.bulk(items.length > 1);
      for (const q of items.filter(x => x.type === 'news')) {
        const f = m[q.articleKey], { main, others } = asOf(q);
        if (f) { if (log && log.was) log.was(q.id, { fix: f }); }
        else m[q.articleKey] = Object.assign({ verdict: main ? 'confirmed' : 'noticker', tickers: main ? [main].concat(others) : others, originalTicker: main || null, headline: clip(q.headline, 200), ts: at, note: null, fixHeadline: null, fixSummary: null, sentiment: null, impact: null, stats: null, editedAt: new Date(at).toISOString() }, main ? { main } : null);
        const s = answerOf(Object.assign({}, q, { matchedTicker: main }), f);
        if (log) log.say(q.id, s);
        gone.add(q.id); k++;
      }
      if (gone.size) { saveArticleFixes(m); saveReviewQueue(queue().filter(x => !gone.has(x.id))); for (const a of feed()) { try { applyArticleFix(a); } catch (e) {} } }
      for (const q of items) if (q.type !== 'news' && _reviewApproveOne(q)) k++;
    } finally { if (log) log.bulk(false); st.busy = false; }
    st.sel.clear(); st.ask.clear(); asked.clear();
    return k;
  }
  function answerOf(q, f) {                     // what a yes on this card means, for Review's history
    const ref = q.articleKey && q.articleKey.length <= 300 ? { article: q.articleKey } : null;
    if (f && f.verdict === 'bad') return { v: 'no', a: 'bad', w: 'Bad article, hidden from future pulls', ref };
    if (f && f.verdict !== 'confirmed') return { v: 'chg', a: 'fix', w: `Fixed: ${words(f, { headline: q.headline })}`, ref };
    return { v: 'yes', a: 'correct', w: `All correct${q.matchedTicker ? ': ' + q.matchedTicker : ''}`, ref };
  }

  // a long list: the browser lays out only the cards near the screen (900 cards on one page)
  try { const css = document.createElement('style'); css.textContent = '#review-body .company-card[data-rev]{content-visibility:auto;contain-intrinsic-size:auto 150px}'; document.head.appendChild(css); } catch (e) {}

  window.NewsFix = { VER, open, draw, card, pick, ask, yes, no, takeBack, drop, toolbar, selectAll, clear, chosen, approveMany, answerOf, words, built, symbols, sectorFunds, figuresIn, moodOf, quiet: () => st.busy, _st: st };
  window.openArticleEditor = open;
})();
