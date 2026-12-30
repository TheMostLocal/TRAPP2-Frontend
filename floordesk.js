/* ==========================================================================
   floordesk.js — THE TRADING FLOOR on the Bets tab (z382; build order #10, §1o): a third view beside ◆ Portfolio and ▤ Ledger.
   Every trader of the floor with what it may trade, its rules, and - once Collin switches it on - its own paper book: what it
   is worth, what it holds and why, what it closed, what it looked at, what it was not allowed to do.
   Reads TRAPP2-BOT only, public files, no key: data/floor/floor.json (who is on), config/floor/mandates.json (the rules), and
   data/floor/books/<ID>.json (a trader's own book, read when that trader is opened). VAL's book is the bot's journal: the other
   two views show it. Nothing here trades or switches anything. Money is in US dollars, as the bot keeps it.
   app.js draws the Bets tab as before; attach() adds the button after each drawing, as botmirror.js does with its strip.
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal') + '/TRAPP2-BOT/main/';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v == null || v === '' || !isFinite(+v) ? null : +v);
  const $ = (v, d) => (num(v) == null ? '—' : `${v < 0 ? '−' : ''}$${Math.abs(+v).toLocaleString('en-US', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d })}`);
  const signed = (v, d) => (num(v) == null ? '—' : `<span style="color:${v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'inherit'}">${v > 0 ? '+' : ''}${$(v, d)}</span>`);
  const pct = (v, d) => (num(v) == null ? '' : `<span style="color:${v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'inherit'}">${v < 0 ? '−' : '+'}${Math.abs(+v).toFixed(d == null ? 1 : d)}%</span>`);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s || '')); return m ? `${MON[+m[2] - 1]} ${+m[3]}` : '—'; };
  const at = iso => { const d = new Date(iso); return iso && isFinite(d) ? d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '—'; };
  const colour = id => ((window.BotMirror || {}).colors || {})[id] || 'var(--ink)';
  const MONO = 'font-family:var(--mono);', FAINT = 'color:var(--ink-faint);';
  const S = { sel: null, floor: null, rules: null, books: {}, at: 0, busy: false, err: null, open: {} };

  // ------------------------------------------------------------------------------------------------ words (pure, tested)
  const FIELD = { 'Banks - Regional': 'regional banks', Technology: 'technology companies' };
  const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const val = r => (r && typeof r === 'object' && 'value' in r ? r.value : r);
  // what a trader may trade and how, from the "field" of its rules: the same data the bot's own check reads
  function fieldWords(rules) {
    const f = val((rules || {}).field);
    if (!f || !Array.isArray(f.may)) return '';
    const what = [], us = f.country ? (f.country === 'United States' ? 'US ' : `${f.country} `) : '';
    const kinds = Array.isArray(f.kinds) ? f.kinds : [], may = k => f.may.includes(k);
    if (f.spreadsOn) what.push('any stock or fund with a full option chain');
    if (kinds.includes('stock')) {
      const of = f.ofFrom && typeof f.ofFrom === 'object' ? Object.keys(f.ofFrom).map(k => val(rules[k])).filter(Boolean) : [];
      what.push(of.length ? us + list(of.map(x => FIELD[x] || `${x} stocks`)) : `${us}stocks`);
    }
    if (kinds.includes('fund')) {
      const n = Array.isArray(f.funds) ? f.funds.slice() : [];
      for (const k of f.fundsFrom || []) { const v = val(rules[k]); if (typeof v === 'string') n.push(v); else if (Array.isArray(v)) n.push(...v); else if (v && typeof v === 'object') n.push(...Object.keys(v)); }
      const u = [...new Set(n)];
      what.push(`${u.length === 1 ? 'the fund' : `${u.length} funds`} (${u.slice(0, 6).join(', ')}${u.length > 6 ? ' …' : ''})`);
    }
    if (kinds.includes('leveraged fund')) what.push(`${list((f.leverage || []).map(x => `${x}x`))} funds on the stock market`);
    const buys = [['buy shares', 'shares'], ['buy calls', 'calls'], ['buy puts', 'puts']].filter(x => may(x[0])).map(x => x[1]), both = may('buy spreads') && may('sell spreads');
    if (may('buy spreads') && !both) buys.push('option spreads');
    const how = [buys.length ? `buys ${list(buys)}` : '', may('short shares') ? 'sells short' : '', both ? 'buys and sells option spreads' : may('sell spreads') ? 'sells option spreads' : ''].filter(Boolean);
    return `${list(what)}. How: ${list(how)}.`;
  }
  function ruleValue(r) {
    const v = r.value, u = r.unit || '';
    if (v == null) return 'not set';
    if (v === true || v === false) return v ? 'yes' : 'no';
    if (Array.isArray(v)) return v.join(', ');
    if (typeof v === 'object') return Object.keys(v).join(', ');
    if (typeof v !== 'number') return String(v);
    if (u.startsWith('$')) return (v >= 1e9 ? `$${v / 1e9}B` : v >= 1e6 ? `$${v / 1e6}M` : `$${v.toLocaleString('en-US')}`) + u.slice(1);
    return `${v.toLocaleString('en-US')}${u === '%' ? '%' : u === 'x' ? 'x' : u ? ' ' + u : ''}`;
  }
  const FROM = { rule: 'approved', val: "VAL's guard", build: 'set when built' };
  // a figure with its name; a sentence needs none
  const factWords = x => (Array.isArray(x) ? (String(x[1]).split(' ').length > 7 ? x[1] : `${x[0]} ${x[1]}`) : String(x == null ? '' : x));
  const STRUCT = { long_call: 'call', long_put: 'put', bull_put_credit: 'sold put spread', bear_call_credit: 'sold call spread', bull_call_debit: 'bought call spread', bear_put_debit: 'bought put spread' };
  // a position in one line: "short", "put $90 Jan 29", "2 sold put spreads 90/95 Jan 29"
  function positionWords(t) {
    if (t.instrument !== 'option') return t.direction === 'short' ? 'short' : 'long';
    const n = num(t.optionContracts) || 0, w = STRUCT[t.optionStructure] || t.optionStructure || 'option';
    const k = Array.isArray(t.optionLegs) && t.optionLegs.length ? t.optionLegs.map(x => +x.strike).sort((a, b) => a - b).join('/') : `$${t.optionStrike}`;
    return `${n} ${w}${n === 1 ? '' : 's'} ${k} ${day(t.optionExpiry)}`;
  }
  const money = t => (num(t.notional) || 0) + (num(t.pnl) || 0);
  const earned = t => (num(t.realizedPL) != null ? +t.realizedPL : num(t.pnl) || 0) + (num(t.dividendIncome) || 0);

  // ------------------------------------------------------------------------------------------------ reading
  async function get(path, every) {
    try {
      const r = await fetch(`${RAW()}${path}?_v=${Math.floor(Date.now() / (every || 120000))}`, { cache: 'no-store' });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  async function load(force) {
    if (S.busy) { S.again = true; return; }                     // another trader was opened meanwhile: once more, for that one
    S.busy = true;
    try { do { S.again = false; await read(force); } while (S.again); } finally { S.busy = false; }
  }
  async function read(force) {
    if (force || !S.floor || Date.now() - S.at > 115000) {
      const [f, r] = await Promise.all([get('data/floor/floor.json'), S.rules ? S.rules : get('config/floor/mandates.json', 3600000)]);
      S.err = f && Array.isArray(f.members) ? null : 'The floor file can’t be read right now.';
      if (!S.err) { S.floor = f; S.at = Date.now(); }
      if (r && r.traders) S.rules = r;
    }
    const m = member(S.sel) || (S.floor && S.floor.members[0]);
    if (!m) return;
    S.sel = m.id;
    const file = m.money && m.money.file, had = S.books[m.id];
    if (!/^data\/floor\/books\/[A-Z][A-Z0-9]{1,11}\.json$/.test(file || '')) return;                       // no book yet, or not a book's name
    if (!force && had && had.asOf === m.money.asOf && Date.now() - had._at < 115000) return;
    const b = await get(file);
    if (b && Array.isArray(b.trades)) S.books[m.id] = Object.assign(b, { _at: Date.now() });
  }
  const member = id => (S.floor ? S.floor.members.find(m => m.id === id) : null) || null;

  // ------------------------------------------------------------------------------------------------ pieces
  const card = (title, inner) => `<div class="company-card" style="margin:0 0 14px"><div style="${MONO}font-size:10px;letter-spacing:.12em;color:var(--ink-dim);text-transform:uppercase;margin-bottom:8px">${title}</div>${inner}</div>`;
  const say = t => `<div style="${MONO}font-size:10.5px;color:var(--ink-dim);line-height:1.65">${t}</div>`;
  const tile = (k, v) => `<div style="flex:1 1 104px;min-width:104px"><div style="${MONO}font-size:9px;${FAINT}letter-spacing:.08em;text-transform:uppercase">${k}</div><div style="${MONO}font-size:14px;font-weight:700;margin-top:2px;overflow-wrap:anywhere">${v}</div></div>`;
  const fold = (id, head, inner) => `<details data-fd-fold="${esc(id)}"${S.open[id] ? ' open' : ''} style="border-top:1px solid var(--rule);padding:7px 0"><summary style="cursor:pointer;${MONO}font-size:11px;line-height:1.55;list-style-position:inside">${head}</summary>${inner}</details>`;
  const link = tk => `<button type="button" data-fd-tk="${esc(tk)}" title="open ${esc(tk)}" style="background:none;border:none;padding:0;margin:0;cursor:pointer;${MONO}font-size:inherit;font-weight:700;color:var(--ink);text-decoration:underline;text-underline-offset:2px;text-decoration-color:var(--rule)">${esc(tk)}</button>`;
  const lines = a => (a || []).map(x => `<div style="margin-top:4px">${esc(x)}</div>`).join('');
  function curve(b) {
    const p = (b.equityCurve || []).filter(x => num(x.value) != null), start = num(b.startingMoney) || (p[0] && p[0].value);
    if (p.length < 2 || !start) return '';
    const W = 600, H = 90, v = p.map(x => +x.value), lo = Math.min(start, ...v), hi = Math.max(start, ...v), sp = hi - lo || 1;
    const x = i => (i / (p.length - 1)) * W, y = z => H - 4 - ((z - lo) / sp) * (H - 8), end = v[v.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(b.trader)}'s book, ${esc(day(p[0].date))} to ${esc(day(p[p.length - 1].date))}: ${esc($(v[0], 0))} to ${esc($(end, 0))}" style="width:100%;height:90px;display:block;margin-top:10px">`
      + `<line x1="0" x2="${W}" y1="${y(start).toFixed(1)}" y2="${y(start).toFixed(1)}" stroke="var(--ink-faint)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`
      + `<polyline fill="none" stroke="${end >= start ? 'var(--pos)' : 'var(--neg)'}" stroke-width="2" vector-effect="non-scaling-stroke" points="${v.map((z, i) => `${x(i).toFixed(1)},${y(z).toFixed(1)}`).join(' ')}"/></svg>`
      + `<div style="display:flex;justify-content:space-between;${MONO}font-size:9px;${FAINT}"><span>${esc(day(p[0].date))}</span><span>dashed: the ${esc($(start, 0))} it started with</span><span>${esc(day(p[p.length - 1].date))}</span></div>`;
  }
  // one position: a line that fits any width; the case opens under it
  function row(t, total) {
    const done = t.status === 'closed', c = t.case || {}, pl = done ? earned(t) : num(t.pnl) || 0;
    const still = (t.companyEvent || {}).why || ((t.frozen || {}).why ? `${t.frozen.why}: nothing is sold at that price` : ''), deal = t.pendingDeal && (t.pendingDeal.text || `${t.pendingDeal.by || 'another company'} is buying it`);
    const head = `${link(t.ticker)} <span style="color:var(--ink-dim)">${esc(positionWords(t))}</span> · ${done ? `${signed(pl)} ${pct(t.returnPct)}` : `${$(money(t), 0)}${total > 0 ? ` <span style="${FAINT}">(${(100 * money(t) / total).toFixed(1)}%)</span>` : ''} · ${signed(pl)} ${pct(t.returnPct)}`}`
      + ` <span style="${FAINT}">· ${done ? `${esc(day(t.entryDate))} to ${esc(day(t.exitDate))} · ${esc(t.exitReason || '')}` : `since ${esc(day(t.entryDate))}`}</span>${!done && still ? ' <span style="color:var(--amber)">· held still</span>' : ''}`;
    const px = `${$(t.entryPrice)} ${done ? `to ${$(t.exitPrice)}` : `now ${$(t.lastPrice)}`}${!done && num(t.stopPrice) != null ? ` · out at ${$(t.stopPrice)}` : ''}${t.instrument === 'option' ? ` · at most ${$(t.maxLoss, 0)} to lose` : ''}`;
    return fold(`${t.id}`, head, `<div style="${MONO}font-size:10.5px;color:var(--ink-dim);line-height:1.6;padding:4px 0 6px 14px">${esc(t.name && t.name !== t.ticker ? t.name + ': ' : '')}${px}`
      + (!done && still ? `<div style="margin-top:4px;color:var(--amber)">${esc(still)}</div>` : '') + (!done && deal ? `<div style="margin-top:4px;color:var(--amber)">A deal is announced: ${esc(deal)}</div>` : '')
      + lines(c.see) + (Array.isArray(c.wrongIf) && c.wrongIf.length ? `<div style="margin-top:4px"><strong>What would prove it wrong:</strong> ${esc(c.wrongIf.join('; '))}</div>` : '')
      + (done && t.exitNote ? `<div style="margin-top:4px"><strong>Why it was closed:</strong> ${esc(t.exitNote)}</div>` : '') + '</div>');
  }
  // closed trades: what each kind of reason has made so far (the trader's own record), the newest ten, the rest folded
  function closedCard(b, done) {
    const by = Object.entries((b.memory || {}).bySetup || {}).sort((x, y) => y[1].n - x[1].n).slice(0, 8), rest = done.slice(10, 60);
    const kinds = by.length ? `<div style="padding:0 0 8px">${by.map(([k, v]) => `<div style="${MONO}font-size:10.5px;line-height:1.6;color:var(--ink-dim)">${esc(k.replace(/_/g, ' '))}: ${esc(v.n)} trade${v.n === 1 ? '' : 's'}, ${Math.round(100 * (num(v.won) || 0) / (num(v.n) || 1))}% won, ${signed(v.pl, 0)}</div>`).join('')}</div>` : '';
    return card(`Closed · ${done.length}`, kinds + done.slice(0, 10).map(t => row(t)).join('')
      + (rest.length ? fold(`closed-${b.trader}`, `${rest.length} more`, rest.map(t => row(t)).join('') + (done.length > 60 ? say(`The ${done.length - 60} before these are in the book’s file.`) : '')) : ''));
  }
  function lookCard(b) {
    const k = b.look, names = k && Array.isArray(k.names) ? k.names : null;
    if (!names) return '';
    const one = n => `<div style="${MONO}font-size:10.5px;line-height:1.6;padding:5px 0;border-bottom:1px dotted var(--rule);overflow-wrap:anywhere">${link(n.t)} <span style="color:var(--ink-dim)">${esc(n.setup || n.group || '')}</span> <span style="color:${/^(opened|bought)$/.test(n.state || '') ? 'var(--pos)' : 'var(--ink-faint)'}">· ${esc(n.state || '')}</span>`
      + ((n.facts || []).length ? `<div style="${FAINT}">${esc(n.facts.slice(0, 3).map(factWords).join(' · '))}</div>` : '') + '</div>';
    const rest = names.slice(8);
    return card(`What ${esc(b.trader)} looked at · ${esc(day(k.date))}`, names.length ? names.slice(0, 8).map(one).join('') + (rest.length ? fold(`look-${b.trader}`, `${rest.length} more`, rest.map(one).join('')) : '') : say('Nothing fitted its rules that day.'));
  }
  const barLine = (name, have, want, note) => `<div style="${MONO}font-size:10.5px;margin:7px 0"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(name)}</span><span>${note}</span></div>`
    + `<div style="position:relative;height:6px;background:var(--bg-elev);border:1px solid var(--rule);border-radius:3px;margin-top:3px"><div style="height:100%;width:${Math.max(0, Math.min(100, have)).toFixed(1)}%;background:var(--amber);border-radius:2px"></div>`
    + `<div style="position:absolute;top:-3px;height:12px;width:2px;background:var(--ink);left:${Math.max(0, Math.min(100, want)).toFixed(1)}%"></div></div></div>`;
  function own(b) {
    const x = b.mix, f = b.floor, p = b.plan, W = { stocks: 'Stock funds', bonds: 'Bond funds', gold: 'Gold', bills: 'T-bills' };
    let h = '';
    if (x && x.want) h += card('The mix', Object.keys(W).map(g => barLine(W[g], num((x.have || {})[g]) || 0, num(x.want[g]) || 0, `${(num((x.have || {})[g]) || 0).toFixed(1)}% <span style="${FAINT}">of ${(num(x.want[g]) || 0).toFixed(0)}%</span>`)).join('') + say(`Moved ${(num(x.movedLast30Days) || 0).toFixed(1)} points in the last 30 days. ${esc((x.signal || {}).why || '')}`));
    if (p && Array.isArray(p.why)) h += card(`The plan · ${esc(day(p.date))}`, say(lines(p.why)));
    if (f) {
      h += card('The floor added up', `<div style="display:flex;flex-wrap:wrap;gap:10px 14px">${tile('Money', $(f.money, 0))}${tile('Leans with the market', `${(num(f.leanPct) || 0) > 0 ? '+' : ''}${(num(f.leanPct) || 0).toFixed(0)}%`)}${tile('Long / short', `${num(f.longPct) == null ? '—' : f.longPct.toFixed(0)} / ${num(f.shortPct) == null ? '—' : f.shortPct.toFixed(0)}%`)}${tile('Below its high', `${(num(f.drawdownPct) || 0).toFixed(1)}%`)}</div>`
        + say(`Most in one company: ${Object.entries(f.companiesPct || {}).slice(0, 5).map(([k, v]) => `${esc(k)} ${(+v).toFixed(1)}%`).join(', ') || 'nothing held'}.<br>By sector, longs less shorts: ${Object.entries(f.sectorsPct || {}).slice(0, 6).map(([k, v]) => `${esc(k)} ${(+v).toFixed(1)}%`).join(', ') || 'nothing held'}.`));
      const st = (b.stops || []).slice(-20).reverse();
      h += card('Trades she stopped or made smaller', st.length ? st.map(s => `<div style="${MONO}font-size:10.5px;line-height:1.6;padding:4px 0;border-bottom:1px dotted var(--rule)">${esc(day(s.date))} · <strong>${esc(s.trader)}</strong> ${esc(s.ticker)}: ${$(s.asked, 0)} asked, ${+s.left ? `${$(s.left, 0)} allowed` : 'not opened'}<div style="${FAINT}">${esc(String(s.why || '').replace(/^VERA: /, ''))}</div></div>`).join('') : say('None yet.'));
    }
    return h;
  }
  function rulesCard(m) {
    const r = S.rules && S.rules.traders && S.rules.traders[m.id];
    if (!r) return '';
    const one = o => Object.keys(o).filter(k => k !== 'field' && k !== 'books' && !(k === 'highFrom' && val(o[k]) == null)).map(k => `<div style="display:flex;gap:10px;padding:4px 0;border-bottom:1px dotted var(--rule);${MONO}font-size:10.5px;line-height:1.5"><strong style="flex:0 0 92px;min-width:0;overflow-wrap:anywhere">${esc(ruleValue(o[k]))}</strong><span style="color:var(--ink-dim);flex:1 1 0;min-width:0">${esc(o[k].what || k)}<span style="${FAINT}"> · ${esc(FROM[o[k].from] || '')}</span></span></div>`).join('');
    return card(`${esc(m.id)}'s rules`, fold(`rules-${m.id}`, `${Object.keys(r).length - 1} rules, as the bot reads them`, `<div style="padding:4px 0 2px">${one(r)}${say('<br>For every trader:')}${one(S.rules.shared || {})}</div>`));
  }
  function trader(m) {
    const b = S.books[m.id], rules = S.rules && S.rules.traders ? S.rules.traders[m.id] : null, isVal = m.id === 'VAL', c = colour(m.id);
    const pill = `<span style="${MONO}font-size:9.5px;padding:2px 8px;border-radius:10px;border:1px solid ${m.trading ? 'var(--pos)' : 'var(--rule)'};color:${m.trading ? 'var(--pos)' : 'var(--ink-faint)'}">${esc(m.trading ? 'trading' : 'switched off')}</span>`;
    let h = `<div class="company-card" style="margin:0 0 14px;border-left:3px solid ${c}"><div style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline"><span style="font-family:var(--serif);font-size:20px;font-style:italic;color:${c}">${esc(m.id)}</span><span style="${MONO}font-size:11px;color:var(--ink-dim)">${esc(m.role || '')}${m.desk ? ` · ${esc(m.desk)}` : ''}</span>${pill}</div>`
      + `<div style="${MONO}font-size:11px;color:var(--ink-dim);line-height:1.65;margin-top:6px">${esc(m.mandate || '')}</div>` + (rules ? `<div style="${MONO}font-size:11px;line-height:1.65;margin-top:4px"><strong>May trade:</strong> ${esc(fieldWords(rules))}</div>` : '');
    if (!m.trading && m.status) h += `<div style="${MONO}font-size:11px;${FAINT}line-height:1.65;margin-top:4px">${esc(m.status)}</div>`;
    if (isVal) return h + say('<br>VAL is the original bot. Her book is the bot’s own journal: ◆ Portfolio and ▤ Ledger show it. Her rules are locked.') + '</div>';
    if (!b) {
      h += `<div style="${MONO}font-size:11px;color:var(--ink-dim);line-height:1.65;margin-top:8px">${m.money ? 'Its book can’t be read right now.' : 'No book yet. The first pass after Collin switches this trader on opens one with $100,000 of paper money.'}</div></div>`;
      return h + rulesCard(m);
    }
    const n = b.counts || {}, risk = b.risk || {}, wl = (num(n.wins) || 0) + (num(n.losses) || 0);
    h += `<div style="display:flex;flex-wrap:wrap;gap:10px 14px;margin-top:12px">${tile('Worth', `${$(b.value, 0)} ${pct(b.returnPct)}`)}${tile('Cash', $(b.cash, 0))}${tile('Open', num(n.open) || 0)}${tile('Closed', `${num(n.closed) || 0}${wl ? ` <span style="${FAINT}font-weight:400">${Math.round(100 * (num(n.wins) || 0) / wl)}% won</span>` : ''}`)}${tile('Below its high', `${(num(risk.drawdownPct) || 0).toFixed(1)}%`)}</div>`
      + curve(b) + (risk.opensNothing ? `<div style="${MONO}font-size:10.5px;color:var(--neg);margin-top:8px;line-height:1.6">Adds nothing now: ${esc(risk.opensNothing)}</div>` : '') + `<div style="${MONO}font-size:9.5px;${FAINT}margin-top:8px">as of ${esc(at(b.asOf))} · paper money, US dollars</div></div>`;
    const open = b.trades.filter(t => t.status === 'open').sort((x, y) => money(y) - money(x)), done = b.trades.filter(t => t.status === 'closed').sort((x, y) => String(y.exitAt || y.exitDate).localeCompare(String(x.exitAt || x.exitDate)));
    h += card(`Open positions · ${open.length}`, open.length ? open.map(t => row(t, num(b.value))).join('') : say('Nothing held.'));
    h += own(b);
    if (done.length) h += closedCard(b, done);
    h += lookCard(b);
    if ((b.reviews || []).length) h += card('Reviews for Collin', b.reviews.slice(-5).reverse().map(r => `<div style="${MONO}font-size:10.5px;color:var(--ink-dim);line-height:1.65;padding:4px 0;border-bottom:1px dotted var(--rule)"><strong>${esc(day(r.date))}</strong>${lines(r.text)}</div>`).join(''));
    if ((b.refused || []).length) h += card('Refused: not its field', b.refused.slice(-10).reverse().map(r => `<div style="${MONO}font-size:10.5px;line-height:1.6;padding:3px 0">${esc(at(r.at))} · ${esc(r.ticker)}: ${esc(r.why)}</div>`).join(''));
    return h + rulesCard(m);
  }
  function inner() {
    const F = S.floor;
    if (!F) return say(S.err || 'Reading the floor…');
    const on = F.members.filter(m => m.trading).length, f = F.floor || {};
    const chip = m => `<button type="button" data-fd-id="${esc(m.id)}" aria-pressed="${m.id === S.sel}" title="${esc(`${m.role || ''}: ${m.status || ''}`)}" style="${MONO}font-size:11px;padding:6px 11px;border-radius:14px;cursor:pointer;border:1px solid ${m.id === S.sel ? 'var(--amber)' : 'var(--rule)'};background:${m.id === S.sel ? 'var(--bg-elev)' : 'transparent'};color:${m.trading ? 'var(--ink)' : 'var(--ink-faint)'}"><span aria-hidden="true" style="color:${m.trading ? 'var(--pos)' : 'var(--ink-faint)'}">${m.trading ? '●' : '○'}</span> ${esc(m.id)}</button>`;
    return `<div class="company-card" style="margin:0 0 14px"><div style="font-family:var(--serif);font-size:18px;font-style:italic">The Trading Floor</div>`
      + `<div style="${MONO}font-size:11px;color:var(--ink-dim);line-height:1.65;margin-top:4px">${F.members.length} traders, ${on} trading. Each has its own $100,000 of paper money and its own book. Every ticker book is open to all of them, and each trades only in its own field. Collin switches them on and off.</div>`
      + (f.trades != null ? `<div style="${MONO}font-size:11px;line-height:1.65;margin-top:4px">All books together: ${esc(f.trades)} trades, ${esc(f.open)} open${num(f.winRate) == null ? '' : `, ${Math.round(100 * f.winRate)}% won`}, realized ${signed(f.realizedPnl)}</div>` : '')
      + `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px">${F.members.map(chip).join('')}</div>${S.err ? say(`${esc(S.err)} This is the last copy, ${esc(at(F.asOf))}.`) : ''}</div>` + (member(S.sel) ? trader(member(S.sel)) : '');
  }
  const html = () => `<div id="floor-desk" data-floor-desk="1">${inner()}</div>`;
  function paint() { const el = document.getElementById('floor-desk'); if (el) el.innerHTML = inner(); }
  async function refresh(force) { await load(force); paint(); }
  function mount() {
    const el = document.getElementById('floor-desk');
    if (!el) return;
    el.addEventListener('click', e => {
      const to = sel => (e.target && e.target.closest ? e.target.closest(sel) : null), id = to('[data-fd-id]'), tk = to('[data-fd-tk]');
      if (id) { S.sel = id.getAttribute('data-fd-id'); paint(); refresh(); return; }
      if (tk) { e.preventDefault(); e.stopPropagation(); if (typeof window.executeCommand === 'function') window.executeCommand(tk.getAttribute('data-fd-tk')); }
    });
    el.addEventListener('toggle', e => { const k = e.target && e.target.getAttribute && e.target.getAttribute('data-fd-fold'); if (k) S.open[k] = e.target.open; }, true);
    refresh();
  }
  // ------------------------------------------------------------------------------------------------ the third button on Bets
  const lit = (b, on) => { b.setAttribute('aria-pressed', String(on)); b.style.background = on ? 'var(--amber)' : 'transparent'; b.style.color = on ? '#000' : 'var(--ink-dim)'; b.style.fontWeight = on ? '700' : '400'; };
  // While the Floor is open its page stands under the buttons; the other view's cards stay where they are, hidden, so nothing they
  // started looks for a missing element.
  function attach() {
    const first = document.querySelector('#bets-body .bets-view-btn'), bar = first && first.parentElement;
    if (!bar) return;
    let mine = bar.querySelector('[data-view="floor"]');
    if (!mine) {
      mine = first.cloneNode(false);
      mine.setAttribute('data-view', 'floor'); mine.textContent = '◈ The Floor'; lit(mine, false); bar.appendChild(mine);
      mine.addEventListener('click', () => { if (!S.on) { S.on = true; attach(); } });
      bar.addEventListener('click', e => { const b = e.target && e.target.closest ? e.target.closest('.bets-view-btn') : null; if (b && b !== mine) S.on = false; }, true);   // first, then app.js draws that view
    }
    if (!S.on || document.getElementById('floor-desk')) return;
    bar.querySelectorAll('.bets-view-btn').forEach(b => lit(b, b === mine));
    for (let n = bar.nextElementSibling; n; n = n.nextElementSibling) n.style.display = 'none';
    bar.insertAdjacentHTML('afterend', html());
    mount();
  }
  function hook() {
    const orig = window.renderBetsTab;
    if (typeof orig !== 'function') return false;
    if (!orig._floor) {
      const w = function () { const r = orig.apply(this, arguments); try { attach(); } catch (e) { console.warn('[floor] page not shown:', e.message); } return r; };
      window.renderBetsTab = Object.assign(w, orig, { _floor: true });      // other modules' marks on it stay (botsync.js _z100)
    }
    attach();
    return true;
  }
  window.FloorDesk = { html, mount, attach, refresh, load, fieldWords, ruleValue, positionWords, factWords, _state: S };
  if (!hook()) document.addEventListener('DOMContentLoaded', hook);
})();
