/* ==========================================================================
   credit.js — CREDIT: JUNK & CORPORATE BONDS (z132). Macro Data → Credit. Load after charts.js.

   Free primary sources only, read from TRAPP2-1 (Mid-Day refresh):
     • ICE BofA US corporate indices via FRED — option-adjusted spreads (OAS) for high yield
       (all, BB, B, CCC & lower), investment grade (all, AAA, AA, A, BBB), Euro HY, EM corporates;
       effective yields; total-return indices. FRED carries ~3 years of these (ICE licensing),
       so every percentile here is "of the last ~3 years" and says so.
     • Moody's seasoned Aaa / Baa corporate yields and Baa − 10Y (back to 1986) for the long view.
     • FINRA TRACE corporate-bond breadth (IG vs HY advances / declines / 52-week highs & lows),
       when the FINRA API secrets are set (pipeline/fetch_finra_credit.py).
     • The books' credit ETFs (HYG, JNK, LQD, EMB, VCSH) — price return, distributions excluded.
   Read: junk spread level (tight < 300 bp · normal < 450 · wide < 650 · stressed < 900 · distressed),
   its 1-month move, CCC − BB (decompression = the weakest credits lagging), HY − IG.
   z247 (build order #7, TRAPP2-FIRM STATUS §1r entries 8 + 11): CREDIT IN CONTEXT - TRAPP2-ANALYTICS
   data/derived/credit_context.json (pipeline/credit_context.py, written by Today's Trends): is a credit-stress episode
   on (the spread 1.00 pt (HY) / 0.50 pt (Baa) above its 6-month low), what the S&P 500 did after every past one against
   every day, and the banks + Fed beside it. Context, not a driver: the bot doesn't read it.
   z248: the Fed's side by the books (fast cuts, a bull-steepening un-inversion, emergency lending; out of room as context)
   and the evidence - each sign, and banks + Fed together, against every NBER recession since 1955 / 1990.
   ========================================================================== */
(function () {
  'use strict';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // z309 (Claude Duet, SR-106 - '82th', '83th'): English ordinals: 1st 2nd 3rd 4th ... 11th 12th 13th ... 21st 22nd 23rd
  const ordinal = n => { const v = Math.abs(n) % 100; return n + (v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th')); };
  const SPREADS = [
    ['BAMLH0A0HYM2', 'High yield (all)', 'hy'], ['BAMLH0A1HYBB', 'BB', 'hy'], ['BAMLH0A2HYB', 'B', 'hy'], ['BAMLH0A3HYC', 'CCC & lower', 'hy'],
    ['BAMLC0A0CM', 'Investment grade (all)', 'ig'], ['BAMLC0A1CAAA', 'AAA', 'ig'], ['BAMLC0A2CAA', 'AA', 'ig'], ['BAMLC0A3CA', 'A', 'ig'], ['BAMLC0A4CBBB', 'BBB', 'ig'],
    ['BAMLHE00EHYIOAS', 'Euro high yield', 'x'], ['BAMLEMCBPIOAS', 'EM corporates', 'x'], ['BAA10Y', "Moody's Baa − 10Y", 'x'],
  ];
  const YIELDS = [['BAMLH0A0HYM2EY', 'High-yield effective yield'], ['BAMLC0A0CMEY', 'IG effective yield'], ['DBAA', "Moody's Baa yield"], ['DAAA', "Moody's Aaa yield"]];
  const TR = [['BAMLHYH0A0HYM2TRIV', 'High-yield total return'], ['BAMLCC0A0CMTRIV', 'IG total return']];
  const LADDER = [['AAA', 'BAMLC0A1CAAA'], ['AA', 'BAMLC0A2CAA'], ['A', 'BAMLC0A3CA'], ['BBB', 'BAMLC0A4CBBB'], ['BB', 'BAMLH0A1HYBB'], ['B', 'BAMLH0A2HYB'], ['CCC', 'BAMLH0A3HYC']];
  const ETFS = [['HYG', 'High-yield (iShares)'], ['JNK', 'High-yield (SPDR)'], ['LQD', 'IG corporates'], ['EMB', 'EM sovereign $'], ['VCSH', 'Short-term IG']];
  const S = { data: null, at: 0, pick: 'BAMLH0A0HYM2', finra: null };

  async function getJSON(u) { const r = await fetch(u + (u.includes('?') ? '&' : '?') + '_=' + Math.floor(Date.now() / 600000), { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }
  async function series(id) {
    try {
      const d = await getJSON(`${RAW()}/TRAPP2-1/main/data/macro/${id}.json`);
      return (d.observations || []).filter(o => o && o.date && o.value !== '.' && o.value !== '' && o.value != null && isFinite(+o.value)).map(o => ({ d: String(o.date).slice(0, 10), v: +o.value }));
    } catch (e) { return []; }
  }
  async function load() {
    if (S.data && Date.now() - S.at < 10 * 60000) return S.data;
    const ids = [...SPREADS, ...YIELDS, ...TR].map(x => x[0]);
    const vals = await Promise.all(ids.map(series));
    const data = {}; ids.forEach((id, i) => { data[id] = vals[i]; });
    try { S.finra = await getJSON(`${RAW()}/TRAPP2-1/main/data/credit/finra_breadth.json`); } catch (e) { S.finra = null; }
    S.data = data; S.at = Date.now();
    return data;
  }
  // value on/before a date; change in bp over a calendar lookback; percentile of the latest within the history
  const at = (s, d) => { let v = null; for (const o of s) { if (o.d <= d) v = o; else break; } return v; };
  const back = (s, days) => { if (!s.length) return null; const last = s[s.length - 1]; return at(s, new Date(Date.parse(last.d + 'T12:00:00Z') - days * 864e5).toISOString().slice(0, 10)); };
  const pctile = s => { if (s.length < 20) return null; const v = s[s.length - 1].v; return s.filter(o => o.v <= v).length / s.length; };
  const bp = v => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}`);
  const lvlBp = v => (v == null ? '—' : `${Math.round(v * 100)} bp`);
  const pc = v => (v == null ? '—' : v.toFixed(2) + '%');
  function regimeOf(hyBp) {
    if (hyBp == null) return null;
    return hyBp < 300 ? ['TIGHT', 'var(--amber)'] : hyBp < 450 ? ['NORMAL', 'var(--pos)'] : hyBp < 650 ? ['WIDE', 'var(--amber)'] : hyBp < 900 ? ['STRESSED', 'var(--neg)'] : ['DISTRESSED', 'var(--neg)'];
  }
  function read(d) {
    const hy = d.BAMLH0A0HYM2, ig = d.BAMLC0A0CM, ccc = d.BAMLH0A3HYC, bb = d.BAMLH0A1HYBB;
    if (!hy || !hy.length) return null;
    const L = s => (s && s.length ? s[s.length - 1].v : null), M = s => { const b = s && back(s, 30); return b && s.length ? (s[s.length - 1].v - b.v) * 100 : null; };
    const hyBp = L(hy) * 100, hy1m = M(hy), p = pctile(hy), rg = regimeOf(hyBp);
    const dec = ccc && bb && ccc.length && bb.length ? (L(ccc) - L(bb)) * 100 : null;
    const dec1m = ccc && bb ? (() => { const c = back(ccc, 30), b = back(bb, 30); return c && b && dec != null ? dec - (c.v - b.v) * 100 : null; })() : null;
    const move = hy1m == null ? '' : hy1m >= 25 ? `widening (${bp(hy1m)} bp in a month)` : hy1m <= -25 ? `tightening (${bp(hy1m)} bp in a month)` : `steady (${bp(hy1m)} bp in a month)`;
    const parts = [`Junk ${rg[0].toLowerCase()} at ${Math.round(hyBp)} bp${p != null ? ` (${ordinal(Math.round(p * 100))} percentile of ~3 years)` : ''}${move ? ', ' + move : ''}`];      // z358: no month of history yet: no loose comma
    if (dec != null) parts.push(`CCC − BB ${Math.round(dec)} bp${dec1m != null ? ` (${bp(dec1m)} 1M${dec1m >= 25 ? ': the weakest credits are lagging — decompression' : dec1m <= -25 ? ': the weakest credits are catching up — reach for yield' : ''})` : ''}`);
    if (ig && ig.length) parts.push(`IG ${Math.round(L(ig) * 100)} bp (${bp(M(ig))} 1M)`);
    return { text: parts.join(' · '), regime: rg, hyBp, hy1m, p };
  }

  // ---------------------------------------------------------------- z247 credit in context ----
  const CTX = { doc: null, at: 0 };
  async function loadContext() {
    if (CTX.doc && Date.now() - CTX.at < 10 * 60000) return CTX.doc;
    try { CTX.doc = await getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/derived/credit_context.json`); CTX.at = Date.now(); } catch (e) { CTX.doc = null; }
    return CTX.doc;
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : '—'; };
  const mon = s => { const m = /^(\d{4})-(\d{2})/.exec(String(s || '')); return m ? `${MON[+m[2] - 1]} ${m[1]}` : '—'; };
  const sp = x => (x == null || !isFinite(x) ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`);
  const sh = x => (x == null || !isFinite(x) ? '—' : `${Math.round(x * 100)}%`);
  const num = (x, nd) => (x == null || !isFinite(x) ? '—' : (+x).toFixed(nd));
  // z350 (SR-104): the header read 'normal, steady' over a box saying 'a credit-stress episode is on'. Both are right - the
  // level is ordinary, the widening from the 6-month low isn't undone - so the header now says the second half too.
  function episodeLine(doc) {
    const hy = doc && doc.series && doc.series.hy, e = hy && ((doc.now || {}).episodeOn || []).includes('hy') && hy.episode;
    if (!e || hy.gap == null) return '';
    return `The level is ${esc(hy.band || 'ordinary')}, but the widening that began ${day(e.start)} is not over: still ${Math.round(hy.gap * 100)} bp above its 6-month low (it ends when the gap is under 50 bp).`;
  }
  // z355 (SR-104, Claude Duet): the header reads the spread from TRAPP2-1's FRED copy, the box below from
  // TRAPP2-ANALYTICS' credit_context.json; each is refreshed by its own job, so for a day the two can show two numbers
  // and two dates (the 12-25 audit: 358 bp on Dec 22 over 3.55% on Dec 23). The header now takes the box's reading when
  // it is the newer one, and the box says so when the header is ahead, so the page never shows two 'now's unexplained.
  const DAY = 864e5;
  function reconcile(d, doc) {
    const hy = d && d.BAMLH0A0HYM2, c = doc && doc.series && doc.series.hy;
    if (!Array.isArray(hy) || !c || !c.date || c.value == null || !isFinite(+c.value)) return { added: false, note: '' };
    const cd = String(c.date).slice(0, 10), cv = +c.value, last = hy.length ? hy[hy.length - 1] : null;
    if (!last || cd > last.d) { hy.push({ d: cd, v: cv }); return { added: true, note: '' }; }
    if (cd < last.d) {
      const n = Math.round((Date.parse(last.d + 'T12:00:00Z') - Date.parse(cd + 'T12:00:00Z')) / DAY);
      return { added: false, note: `The header's ${Math.round(last.v * 100)} bp is from ${day(last.d)}, ${n} day${n === 1 ? '' : 's'} newer than this box's ${Math.round(cv * 100)} bp (${day(cd)}). The box catches up with the next Today's Trends run.` };
    }
    const atD = hy.find(o => o.d === cd);
    if (atD && Math.abs(atD.v - cv) >= 0.005) return { added: false, note: `For ${day(cd)} this box has ${Math.round(cv * 100)} bp and the header ${Math.round(atD.v * 100)} bp: FRED revised the day between the two reads.` };
    return { added: false, note: '' };
  }
  function headHtml(d) {
    const r = read(d), hy = d.BAMLH0A0HYM2 || [];
    const asOf = hy.length ? hy[hy.length - 1].d : '—';
    return { r, html: `
        <div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline">
          <div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim)">CREDIT · JUNK &amp; CORPORATE BONDS</div>
          ${r ? `<div style="font-family:var(--mono);font-size:15px;font-weight:700;color:${r.regime[1]}">${r.regime[0]} · ${Math.round(r.hyBp)} bp</div>` : ''}
          <div style="margin-left:auto;font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">ICE BofA via FRED · ${esc(asOf)}</div></div>
        <div style="font-family:var(--mono);font-size:10.5px;color:var(--ink);margin-top:6px;line-height:1.6">${r ? esc(r.text) : 'High-yield spreads not in the data yet.'}</div>` };
  }
  function contextHtml(doc) {
    const note = t => `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${t}</div>`;
    if (!doc || !doc.series || !doc.series.hy) return note("Credit in context arrives with TRAPP2-ANALYTICS' next Today's Trends run (data/derived/credit_context.json).");
    const hy = doc.series.hy, baa = doc.series.baa, f = doc.followed || {}, fol = f.baa, folM = f.baaM, bf = doc.banksFed || {}, now = doc.now || {};
    const on = (now.episodeOn || []).length > 0;
    const col = on ? 'var(--amber)' : 'var(--ink-dim)';
    const head = `<h4>Credit in context <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· context, not a driver · what usually followed, both ways · data to ${esc(day(now.asOf))}</span></h4>`;
    const state = `<div style="font-family:var(--mono);font-size:10.5px;color:${col};font-weight:700;margin-bottom:4px">${on ? 'A credit-stress episode is on' : 'No credit-stress episode on'}${hy.episode ? ` · high yield since ${esc(day(hy.episode.start))} (6-month low ${num(hy.episode.low && hy.episode.low.value, 2)}% on ${esc(day(hy.episode.low && hy.episode.low.date))})` : ''}</div>
      <div style="font-family:var(--mono);font-size:10px;color:var(--ink);line-height:1.6">${esc(now.read || '')}</div>`;
    const pk = hy.recentPeak || {};
    const peak = pk.value != null ? `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.6">Recent high ${num(pk.value, 2)}% on ${esc(day(pk.date))} - ${pk.widestSince ? `the widest since ${esc(day(pk.widestSince.date))} (${num(pk.widestSince.value, 2)}%)` : 'the widest in the ~3 years FRED keeps'}. At or above ${sh(hy.shareAtOrBelow)} of days since ${esc(mon(hy.first))}.</div>` : '';
    const fact = doc.fact && doc.fact.text ? `<div style="font-size:12px;color:var(--ink);line-height:1.55;margin:8px 0;padding:8px 10px;border-left:2px solid ${col};background:rgba(224,176,76,.05)">${esc(doc.fact.text)}</div>` : '';
    let table = '';
    if (fol && fol.horizons) {
      const rows = [['3m', '3 months'], ['6m', '6 months'], ['12m', '12 months']].map(([k, lab]) => {
        const h = fol.horizons[k] || {}, a = h.after || {}, b = h.all || {};
        return `<tr><td>${lab}</td><td>${a.n ? `up ${a.up} of ${a.n} (${sh(a.upShare)}) · median ${sp(a.median)}` : '—'}</td><td>${b.n ? `up ${sh(b.upShare)} · median ${sp(b.median)}` : '—'}</td></tr>`;
      }).join('');
      const rec = fol.recession || {}, fall = fol.fall20 || {};
      table = `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:10px 0 4px">THE S&amp;P 500 AFTER A BAA WIDENING (0.5 pt off its 6-month low) · ${fol.episodes} since ${esc(String(fol.from || '').slice(0, 4))}, against every trading day</div>
        <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:440px"><thead><tr><th style="text-align:left">Later</th><th style="text-align:left">After a widening</th><th style="text-align:left">Every day</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-dim);line-height:1.6;margin-top:4px">${rec.n ? `A new recession began within a year after ${rec.newWithin12m} of ${rec.n} (${rec.atStart} started inside one; every day: ${sh((rec.allDays || {}).newWithin12mShare)}).` : ''} ${fall.n ? `A 20% fall within a year after ${fall.hits} of ${fall.n} (every day: ${sh((fall.allDays || {}).share)}).` : ''}</div>`;
      if (folM && folM.horizons && folM.horizons['12m']) {
        const a = folM.horizons['12m'].after || {}, b = folM.horizons['12m'].all || {};
        table += `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);line-height:1.6">The long check, monthly since ${esc(String(folM.from || '').slice(0, 4))}: ${folM.episodes} widenings - up a year later after ${a.up} of ${a.n} (${sh(a.upShare)}, median ${sp(a.median)}) against ${sh(b.upShare)} of all 12-month stretches (median ${sp(b.median)}).</div>`;
      }
    }
    const item = (lab, val, sub) => `<div style="min-width:130px;flex:1"><div style="font-family:var(--mono);font-size:8.5px;letter-spacing:.08em;color:var(--ink-faint)">${lab}</div><div style="font-family:var(--mono);font-size:11px;color:var(--ink)">${val}</div>${sub ? `<div style="font-family:var(--mono);font-size:8.5px;color:var(--ink-faint)">${sub}</div>` : ''}</div>`;
    const pil = p => (p && p.score != null ? `${Math.round(p.score)}/100${p.elevated ? ' · elevated' : ''}` : '—');
    // z248: the Fed's side by the books (fast cuts, a bull-steepening un-inversion, emergency lending; out of room =
    // context) and the evidence for banks, the Fed and both together against every NBER recession
    const fed = doc.fed || {}, sg = fed.signs || {}, tg = doc.together || {};
    const yn = o => (o == null ? '<span style="color:var(--ink-faint)">not read</span>' : o ? '<b style="color:var(--neg)">yes</b>' : 'no');
    const pt = x => (x == null || !isFinite(x) ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} pt`);
    const fc = sg.fastCuts || {}, bu = sg.bullUninversion || {}, el = sg.emergencyLending || {}, oor = sg.outOfRoom || {};
    const signRow = (lab, on, detail) => `<tr><td style="text-align:left">${lab}</td><td>${yn(on)}</td><td style="text-align:left;color:var(--ink-dim)">${detail}</td></tr>`;
    const fedRows = signRow('Fast cuts', fc.on, fc.fedFunds != null ? `fed funds ${num(fc.fedFunds, 2)}% (${esc(mon((fc.month || '') + '-01'))}), ${pt(fc.chg6m)} in 6 months · on at −1.00 pt` : esc(fc.rule || ''))
      + signRow('Bull-steepening un-inversion', bu.on, bu.curve != null ? `10y − 3m ${bu.curve >= 0 ? '+' : '−'}${Math.abs(bu.curve).toFixed(2)} (${esc(day(bu.date))}) · ${bu.invertedWithin12m ? `inverted as late as ${esc(day(bu.lastInverted))}` : 'not inverted in the last year'} · 3-month bill ${pt(bu.billChg3m)} in 3 months` : esc(bu.rule || ''))
      + signRow('Emergency lending', el.on, el.valueM != null ? `discount-window primary credit $${(el.valueM / 1000).toFixed(1)}B (${esc(day(el.date))}) · on at $25B` : 'discount-window primary credit - arrives with the next early-warning fetch')
      + signRow('Out of room <span style="color:var(--ink-faint)">(context)</span>', oor.on, oor.fedFunds != null ? `room to cut ${num(oor.roomToCutPts, 2)} pts · near zero (0.50% or less) is shown, not counted` : '');
    const verdict = tg.both ? '<b style="color:var(--neg)">Banks and the Fed are weakening together - entry 11\'s signal.</b>'
      : tg.banksWeak ? 'Banks are tightening; the Fed shows no weakness: context.'
      : tg.fedWeak ? 'The Fed shows weakness; banks aren\'t tightening: context.'
      : (tg.banksWeak === false && tg.fedWeak === false) ? 'Neither banks nor the Fed show weakness: the credit move stays context.'
      : 'Banks or the Fed: not read yet.';
    const ev = (doc.evidence && doc.evidence.rows) || [];
    const evRow = r => `<tr><td style="text-align:left">${esc(r.label)}</td><td>${esc(String(r.from || '').slice(0, 4))}</td><td>${r.on}</td><td>${sh(r.recessionSoon)}</td><td>${sh(r.base)}</td><td title="${esc((r.byRecession || []).map(x => `${x.peak}: ${x.leadMonths == null ? 'missed' : x.leadMonths >= 0 ? x.leadMonths + ' months before' : -x.leadMonths + ' months after the start'}`).join(' · '))}">${r.flagged} of ${r.recessions}</td><td>${r.falseAlarms} of ${r.episodes}</td></tr>`;
    const evTable = ev.length ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:10px 0 4px">THE EVIDENCE - each sign against every NBER recession (data as published then)</div>
      <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:560px"><thead><tr><th style="text-align:left">Sign</th><th>Since</th><th>Months on</th><th>Recession on or within a year</th><th>Every month</th><th>Recessions flagged</th><th>False alarms</th></tr></thead>
      <tbody>${ev.filter(r => ['fed', 'bank', 'both', 'zlb'].indexOf(r.key) >= 0).map(evRow).join('')}</tbody></table></div>
      <div style="font-family:var(--mono);font-size:8.5px;color:var(--ink-faint);line-height:1.6;margin-top:3px">Flagged = on from 12 months before a recession's start to 3 months after (hover for how early). A false alarm = an episode with no recession under way or within a year. ${esc((doc.evidence && doc.evidence.rule) || '')}</div>` : '';
    const banks = `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:12px 0 4px">BANKS + FED BESIDE IT (STATUS §1r entry 11: the signal is the two weakening together)</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px 14px">
        ${item('LOAN OFFICERS TIGHTENING', bf.sloos ? `net ${num(bf.sloos.value, 1)}%` + (bf.sloosSmall ? ` · small firms ${num(bf.sloosSmall.value, 1)}%` : '') : '—', bf.sloos ? `${esc(mon(bf.sloos.date))} survey · business loans · weak at 20%+` : '')}
        ${item('LENDERS PILLAR', pil(bf.lenders), 'early-warning engine · 75+ = elevated')}
        ${item('LOSS DATA PILLAR', pil(bf.loss), 'delinquencies, charge-offs')}
        ${item('DELINQUENCIES', bf.delinquencies ? `${num(bf.delinquencies.value, 2)}%` : '—', bf.delinquencies ? `all bank loans · ${esc(mon(bf.delinquencies.date))}` : '')}
      </div>
      <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:10px 0 4px">THE FED - WEAK WHEN PUSHED INTO CRISIS MODE (any of the first three)</div>
      <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:520px"><tbody>${fedRows}</tbody></table></div>
      <div style="font-family:var(--mono);font-size:10px;color:${tg.both ? 'var(--neg)' : 'var(--ink-dim)'};margin-top:6px">${verdict}</div>
      ${evTable}
      ${(fed.sources || []).length ? `<details style="margin-top:6px"><summary style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);cursor:pointer">Why these signs (the books and the professionals)</summary><ul style="font-size:10.5px;color:var(--ink-dim);line-height:1.5;margin:6px 0 0 16px;padding:0">${fed.sources.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}`;
    const eps = [].concat((hy.recentEpisodes || []).map(e => ['High yield', e]), ((baa && baa.recentEpisodes) || []).slice(-6).map(e => ['Baa', e]));
    const after = e => { const r = ((fol && fol.rows) || []).find(x => x.start === e.start); return r && r.after && r.after['12m'] != null ? sp(r.after['12m']) : '—'; };   // the S&P from a Baa episode that started the same day
    const epTable = eps.length ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:12px 0 4px">RECENT EPISODES</div>
      <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:480px"><thead><tr><th style="text-align:left">Spread</th><th style="text-align:left">Started</th><th>6-month low</th><th>Peak</th><th style="text-align:left">Over</th><th>S&amp;P 12m on</th></tr></thead>
      <tbody>${eps.map(([lab, e]) => `<tr><td>${lab}${e.retrigger ? ' <span style="color:var(--amber)">re-trigger</span>' : ''}</td><td>${esc(day(e.start))}</td><td>${num(e.low && e.low.value, 2)}</td><td>${num(e.peak && e.peak.value, 2)} <span style="color:var(--ink-faint)">${esc(day(e.peak && e.peak.date))}</span></td><td>${e.end ? esc(day(e.end)) : '<b style="color:var(--amber)">on</b>'}</td><td>${after(e)}</td></tr>`).join('')}</tbody></table></div>` : '';
    const rules = `<div style="font-family:var(--mono);font-size:8.5px;color:var(--ink-faint);line-height:1.6;margin-top:8px">An episode: the spread 1.00 pt (high yield) or 0.50 pt (Baa) above its 6-month low; over when the gap is under half that; a re-trigger starts within ${esc(doc.retriggerDays || 30)} days of the last one's end. High yield: ICE BofA via FRED (~3 years kept). Baa − 10Y: Moody's via FRED, daily since 1986, monthly since 1953. S&amp;P 500 price change, no dividends. Recessions: NBER. Built ${esc(doc.build || '')}.</div>`;
    return head + state + peak + fact + table + banks + epTable + rules;
  }

  function ladderSvg(d) {
    const W = 340, H = 170, L0 = 40, R = 10, T = 12, B = 26;
    const pts = k => LADDER.map(([lab, id]) => { const s = d[id] || []; const o = k === 0 ? s[s.length - 1] : back(s, k); return o ? o.v * 100 : null; });
    const now = pts(0), m1 = pts(30), y1 = pts(365);
    const all = [...now, ...m1, ...y1].filter(v => v != null && v > 0);
    if (!all.length) return '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Rating spreads arrive with the next Mid-Day refresh.</div>';
    const lo = Math.log10(Math.min(...all) * 0.8), hi = Math.log10(Math.max(...all) * 1.2);
    const X = i => L0 + (i + 0.5) * (W - L0 - R) / LADDER.length, Y = v => T + (hi - Math.log10(v)) / (hi - lo) * (H - T - B);
    const line = (arr, col, dash, w) => { let p = '', pen = false; arr.forEach((v, i) => { if (v == null || !(v > 0)) { pen = false; return; } p += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)} `; pen = true; });
      return `<path d="${p}" fill="none" stroke="${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>` + arr.map((v, i) => v > 0 ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${w + 0.8}" fill="${col}"/>` : '').join(''); };
    const ticks = [25, 50, 100, 200, 400, 800, 1600].filter(v => Math.log10(v) >= lo && Math.log10(v) <= hi);
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Spread by rating">
      ${ticks.map(v => `<line x1="${L0}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--rule)" stroke-width="0.6"/><text x="${L0 - 4}" y="${(Y(v) + 3).toFixed(1)}" font-size="8.5" text-anchor="end" fill="var(--ink-faint)" font-family="var(--mono)">${v}</text>`).join('')}
      <line x1="${X(3.5).toFixed(1)}" x2="${X(3.5).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="var(--ink-faint)" stroke-dasharray="2,3"/><text x="${(X(3.5) + 3).toFixed(1)}" y="${T + 8}" font-size="8" fill="var(--ink-faint)" font-family="var(--mono)">junk →</text>
      ${line(y1, 'var(--ink-faint)', '1.5,2.5', 1)}${line(m1, 'var(--ink-dim)', '4,3', 1.2)}${line(now, 'var(--amber)', '', 1.8)}
      ${LADDER.map(([lab], i) => `<text x="${X(i).toFixed(1)}" y="${H - 8}" font-size="9" text-anchor="middle" fill="var(--ink-dim)" font-family="var(--mono)">${lab}</text>`).join('')}
    </svg>
    <div style="display:flex;gap:12px;flex-wrap:wrap;font-family:var(--mono);font-size:9px;color:var(--ink-faint)"><span style="color:var(--amber)">● now</span><span style="color:var(--ink-dim)">– – 1 month ago</span><span>··· 1 year ago</span><span>OAS in bp · log scale · ratings equally spaced</span></div>`;
  }

  // z400 (SR-252): 'BB' and 'AA' here are rating grades, not BlackBerry and Alcoa: tk-nolink keeps ux.js from linking them
  function boardRows(d) {
    const row = (id, name, unit) => {
      const s = d[id] || [];
      if (!s.length) return `<tr><td class="tk-nolink">${esc(name)}</td><td colspan="6" style="color:var(--ink-faint)">next Mid-Day refresh</td></tr>`;
      const last = s[s.length - 1].v, ch = k => { const b = back(s, k); return b ? (last - b.v) * 100 : null; }, p = pctile(s);
      const cell = v => `<td style="color:${v == null ? 'var(--ink-faint)' : unit === 'tr' ? (v >= 0 ? 'var(--pos)' : 'var(--neg)') : (v > 0 ? 'var(--neg)' : v < 0 ? 'var(--pos)' : 'inherit')}">${v == null ? '—' : unit === 'tr' ? (v >= 0 ? '+' : '') + v.toFixed(2) + '%' : bp(v)}</td>`;
      if (unit === 'tr') { const r = k => { const b = back(s, k); return b ? (last / b.v - 1) * 100 : null; }; return `<tr data-cr-pick="${id}" style="cursor:pointer"><td class="tk-nolink">${esc(name)}</td><td>${last.toFixed(1)}</td>${cell(r(7))}${cell(r(30))}${cell(r(91))}${cell(r(365))}<td>—</td></tr>`; }
      return `<tr data-cr-pick="${id}" style="cursor:pointer"><td class="tk-nolink">${esc(name)}</td><td>${unit === 'y' ? pc(last) : lvlBp(last)}</td>${cell(ch(7))}${cell(ch(30))}${cell(ch(91))}${cell(ch(365))}<td>${p == null ? '—' : ordinal(Math.round(p * 100))}</td></tr>`;
    };
    return SPREADS.map(([id, n]) => row(id, n, 's')).join('') +
      `<tr><td colspan="7" style="color:var(--ink-faint);font-size:9px;padding-top:8px">YIELDS</td></tr>` + YIELDS.map(([id, n]) => row(id, n, 'y')).join('') +
      `<tr><td colspan="7" style="color:var(--ink-faint);font-size:9px;padding-top:8px">TOTAL RETURN (index level · % change)</td></tr>` + TR.map(([id, n]) => row(id, n, 'tr')).join('');
  }

  function finraHtml() {
    const f = S.finra;
    // z309 (Claude Duet, SR-105): the secret names are setup for the owner's device only
    if (!f || !Array.isArray(f.rows) || !f.rows.length) return `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);line-height:1.6">${(typeof isOwnerDevice === 'function' && isOwnerDevice()) ? 'TRACE breadth (FINRA): not connected. Add the free FINRA API credentials as TRAPP2-1 secrets FINRA_CLIENT_ID / FINRA_CLIENT_SECRET (FINRA API Console) and the next Mid-Day refresh adds investment-grade vs high-yield advances, declines and 52-week highs / lows.' : 'TRACE breadth (FINRA): not available yet.'}</div>`;
    const dateK = Object.keys(f.rows[0]).find(k => /date/i.test(k)) || 'tradeReportDate';
    const catK = Object.keys(f.rows[0]).find(k => /categ|product|grade|type/i.test(k));
    const last = f.rows.map(r => String(r[dateK] || '')).sort().pop();
    const today = f.rows.filter(r => String(r[dateK] || '') === last);
    const nums = Object.keys(f.rows[0]).filter(k => k !== dateK && k !== catK && today.some(r => typeof r[k] === 'number'));
    return `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-bottom:4px">FINRA TRACE · ${esc(f.dataset)} · ${esc(last)}</div>
      <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:420px"><thead><tr><th style="text-align:left">${esc(catK || 'segment')}</th>${nums.map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead>
      <tbody>${today.map(r => `<tr><td>${esc(catK ? r[catK] : '')}</td>${nums.map(k => `<td>${r[k] == null ? '—' : (+r[k]).toLocaleString()}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  async function etfHtml() {
    if (!(window.VChart && window.VChart.fetchDaily)) return '';
    // z400 (SR-256): these are the books' daily closes (HYG $76.28 on Dec 29) and the tape at the top is the latest price
    // (HYG $76.08 on Dec 30); under 'Last' the two looked like one figure. The column says close, and of which day
    const hist = await Promise.all(ETFS.map(async ([t]) => { try { return await window.VChart.fetchDaily(t) || []; } catch (e) { return []; } }));
    const day0 = hist.map(h => (h.length ? String(h[h.length - 1].d).slice(0, 10) : '')).sort().pop();
    const md = s => day(s).replace(/, \d{4}$/, '');
    const rows = ETFS.map(([t, n], i) => {
      const h = hist[i];
      if (!h.length) return '';
      const last = h[h.length - 1], own = String(last.d).slice(0, 10), r = days => { const from = new Date(Date.parse(last.d + 'T12:00:00Z') - days * 864e5).toISOString().slice(0, 10); let b = null; for (const x of h) { if (x.d <= from) b = x; else break; } return b ? (last.c / b.c - 1) * 100 : null; };
      const c = v => `<td style="color:${v == null ? 'var(--ink-faint)' : v >= 0 ? 'var(--pos)' : 'var(--neg)'}">${v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%'}</td>`;
      return `<tr><td><a href="#" data-cr-etf="${t}" style="color:var(--amber);font-weight:700;text-decoration:none">${t}</a> <span style="color:var(--ink-faint)">${esc(n)}</span></td><td>$${last.c.toFixed(2)}${own !== day0 ? ` <span style="color:var(--amber);font-size:9px">${esc(md(own))}</span>` : ''}</td>${c(r(30))}${c(r(91))}${c(r(365))}</tr>`;
    });
    if (!day0) return '';
    return `<div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:420px"><thead><tr><th style="text-align:left">ETF</th><th>Close, ${esc(md(day0))}</th><th>1M</th><th>3M</th><th>1Y</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">Daily closes, and the returns run to that day; the ticker tape shows the latest price. Price return — the funds' monthly distributions are excluded (the ICE total-return rows above include coupons).</div>`;
  }

  async function render(host) {
    if (!host) return;
    if (!S.data) host.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);padding:20px 0">Loading credit…</div>';
    const d = await load();
    if (!host.isConnected) return;
    const H = headHtml(d), r = H.r;
    host.innerHTML = `
      <section class="company-card" id="cr-head-card" style="margin:0 0 12px;border-left:3px solid ${r ? r.regime[1] : 'var(--rule)'}">
        <div id="cr-head">${H.html}</div>
        <div id="cr-episode" style="font-family:var(--mono);font-size:10px;color:var(--amber);margin-top:3px;line-height:1.6"></div>
        <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px">Bands for the junk spread: tight &lt; 300 bp · normal &lt; 450 · wide &lt; 650 · stressed &lt; 900 · distressed beyond. Context, not a signal: the bot records it on every trade.</div>
      </section>
      <section class="company-card" style="margin:0 0 12px" id="cr-context"><div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Loading credit in context…</div></section>
      <section class="company-card" style="margin:0 0 12px"><h4>Spread board <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· option-adjusted spread over Treasuries · changes in bp · percentile of ~3 years · tap a row to chart it</span></h4>
        <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:520px"><thead><tr><th style="text-align:left">Series</th><th>Now</th><th>1W</th><th>1M</th><th>3M</th><th>1Y</th><th>Pctile</th></tr></thead><tbody>${boardRows(d)}</tbody></table></div></section>
      <section class="company-card" style="margin:0 0 12px"><h4>Quality ladder <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· spread by rating, AAA → CCC</span></h4>${ladderSvg(d)}</section>
      <section class="company-card" style="margin:0 0 12px"><div id="cr-chart"></div></section>
      <section class="company-card" style="margin:0 0 12px"><h4>Credit ETFs</h4><div id="cr-etfs"><div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Loading…</div></div></section>
      <section class="company-card" style="margin:0 0 12px"><h4>TRACE breadth</h4>${finraHtml()}</section>
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);line-height:1.6;margin-bottom:12px">Sources: ICE BofA indices (FRED; ICE limits FRED to ~3 years), Moody's seasoned yields (FRED, since 1986), FINRA TRACE (official API, noncommercial use), the books' ETF closes. Not wired, by design: BondTerminal (paid terminal), aistockwire / CCIR / ZeroHedge (articles and research pages without a data feed — scraping them would break their terms and break on any redesign). Single bonds (e.g. CoreWeave's 2030–2032 notes) can come from FINRA's TRACE trade data with the same credentials — next step once connected.</div>`;
    host.querySelectorAll('[data-cr-pick]').forEach(tr => tr.onclick = () => { S.pick = tr.dataset.crPick; drawChart(d); host.querySelector('#cr-chart').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    drawChart(d);
    loadContext().then(doc => {
      const rc = reconcile(d, doc);                                                                                  // z355
      if (rc.added && host.isConnected) {
        const H2 = headHtml(d), hd = host.querySelector('#cr-head'), card = host.querySelector('#cr-head-card');
        if (hd) hd.innerHTML = H2.html;
        if (card && H2.r) card.style.borderLeftColor = H2.r.regime[1];
        drawChart(d);                                                                                                // z358: the chart ends on the header's day
      }
      const el = host.querySelector('#cr-context');
      if (el && host.isConnected) el.innerHTML = contextHtml(doc) + (rc.note ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:6px;line-height:1.6">${esc(rc.note)}</div>` : '');   // z247
      const n = host.querySelector('#cr-episode'); if (n && host.isConnected) n.textContent = episodeLine(doc);      // z350
    }).catch(() => {});
    const etf = await etfHtml();
    const box = host.querySelector('#cr-etfs');
    if (box) { box.innerHTML = etf || '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No ETF history.</div>';
      box.querySelectorAll('[data-cr-etf]').forEach(a => a.onclick = e => { e.preventDefault(); const inp = document.getElementById('ticker'); if (inp) inp.value = a.dataset.crEtf; if (typeof switchTab === 'function') switchTab('valuation'); if (typeof loadValuation === 'function') loadValuation(); }); }
  }
  function drawChart(d) {
    const el = document.getElementById('cr-chart'), id = S.pick;
    if (!el || !(window.VChart && window.VChart.mountSeriesChart)) return;
    const meta = [...SPREADS, ...YIELDS, ...TR].find(x => x[0] === id) || [id, id];
    const isSpread = SPREADS.some(x => x[0] === id), isTR = TR.some(x => x[0] === id);
    const s = d[id] || [];
    window.VChart.mountSeriesChart(el, { key: 'credit-' + id, ticker: id, title: meta[1] + (isSpread ? ' · OAS' : ''), bars: false,
      daily: s.map(o => ({ d: o.d, c: isSpread ? o.v * 100 : o.v })), range: '1Y', ranges: ['1M', '3M', '6M', 'YTD', '1Y', 'ALL'],
      upIsBad: isSpread || YIELDS.some(x => x[0] === id),
      changeFmt: isSpread ? ((v, b) => `${v >= b ? '+' : '−'}${Math.abs(Math.round(v - b))} bp`) : isTR ? null : ((v, b) => `${v >= b ? '+' : '−'}${Math.abs(v - b).toFixed(2)} pp`),
      fmt: v => (isSpread ? Math.round(v) + ' bp' : isTR ? v.toFixed(1) : v.toFixed(2) + '%'), axisFmt: v => (isSpread ? Math.round(v) + '' : isTR ? Math.round(v) + '' : v.toFixed(1) + '%') });
  }
  window.CreditTab = { render, load, _read: read, _episodeLine: episodeLine, _back: back, _pctile: pctile, _regimeOf: regimeOf, _contextHtml: contextHtml, _reconcile: reconcile, _headHtml: headHtml, build: 'z358', version: 'z248' };
})();
