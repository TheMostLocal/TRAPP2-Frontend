/* ==========================================================================
   wrapyear.js — THE YEARLY TAB OF MARKET WRAP (z317). Loaded before wrap.js, which draws it.

   Off-day inspection 12-26 (STATUS §1r entry 110): the wrap stopped at the month; "how was 2026?" had no page.
     • The year to date against the S&P 500: main indexes, sectors, bonds, the dollar, commodities, crypto and world
       indexes, each with the date of its last close. Price changes only (no dividends, no bond interest) - it says so.
     • Until the year's last close it says when that is and how many sessions are left; after it, the same block reads
       "2026" and final. When a new year has begun, last year's final results are right under it (open in January).
   Data: TRAPP2-ANALYTICS data/wrap/latest.json, periods.yearly / prevYear (pipeline/market_wrap.py). The year's rank
   among all calendar years since 1957 is the wrap's own In-context sentence. Country tags: §1r entry 14.
   ========================================================================== */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '');
  const col = v => (num(v) == null ? 'var(--ink-faint)' : v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'var(--ink-dim)');
  const f2 = v => sign(v) + Math.abs(v).toFixed(2);
  const day = (iso, o) => { const d = new Date(String(iso || '').slice(0, 10) + 'T12:00:00Z'); return isFinite(d) ? d.toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC', month: 'short', day: 'numeric' }, o || {})) : '—'; };
  const GROUPS = [['index', 'Main indexes'], ['sector', 'Sectors, best to worst'], ['vol', 'Volatility'], ['rates', 'Rates'], ['bond', 'Bond funds'], ['fx', 'Dollar'],
    ['commodity', 'Commodities'], ['crypto', 'Crypto'], ['world', 'World indexes, best to worst (own currency)']];
  const tag = c => `<span title="Country this reading is for" style="border:1px solid var(--rule);border-radius:3px;padding:0 4px;font-size:8.5px;letter-spacing:.04em;color:var(--ink-faint)">${esc(c || 'US')}</span>`;

  function change(r) {
    if (num(r.chg) == null) return `<span style="color:var(--ink-faint)" title="${esc(r.missing || '')}">n/a</span>`;
    if (r.group === 'rates' && num(r.chgBp) != null) return `<span style="color:${col(r.chgBp)}">${sign(r.chgBp)}${Math.abs(r.chgBp).toFixed(0)} bp</span>`;
    if (r.group === 'vol' && num(r.points) != null) return `<span style="color:${col(-r.points)}">${f2(r.points)} pts</span>`;
    return `<span style="color:${col(r.chg)}">${f2(r.chg)}%</span>`;
  }
  // One table: name, the year's change, points ahead of or behind the S&P 500, the date of the close it runs to.
  function table(p) {
    const dim = 'color:var(--ink-faint);font-size:9.5px;font-weight:400', td = (h, x) => `<td style="text-align:right;white-space:nowrap;padding:2px 0 2px 12px;${x || ''}">${h}</td>`;
    const th = (h, x) => `<th scope="col" style="text-align:right;white-space:nowrap;padding:0 0 2px 12px;${dim};${x || ''}">${h}</th>`;
    let h = `<table style="width:100%;border-collapse:collapse;font-family:var(--mono);font-size:11px;font-variant-numeric:tabular-nums"><thead><tr>${th('', 'text-align:left;padding-left:0')}${th(esc(p.year))}${th('points vs S&amp;P')}${th('close of')}</tr></thead><tbody>`, gone = [];
    GROUPS.forEach(([g, label]) => {
      const all = (p.markets || []).filter(r => r.group === g);
      let rs = all.filter(r => num(r.chg) != null);
      if (g === 'sector' || g === 'world') rs = rs.slice().sort((a, b) => b.chg - a.chg);
      gone = gone.concat(all.filter(r => num(r.chg) == null));
      if (!rs.length) return;
      const one = new Set(rs.map(r => r.country || 'US')).size === 1;      // one tag on the group, or one on each row
      h += `<tr><td colspan="4" style="padding:9px 0 3px;font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-faint)">${esc(label)}${one ? ' ' + tag(rs[0].country) : ''}</td></tr>`;
      rs.forEach(r => {
        h += `<tr><td title="${esc(r.sym)}" style="color:var(--ink-dim);padding:2px 0">${esc(r.name)}${one ? '' : ' ' + tag(r.country)}</td>${td(change(r))}`
          + td(num(r.vs) == null ? '<span style="color:var(--ink-faint)">—</span>' : `<span style="color:${col(r.vs)}">${f2(r.vs)}</span>`) + td(esc(day(r.asOf)), dim) + '</tr>';
      });
    });
    h += '</tbody></table>';
    if (gone.length) h += `<div class="wrap-note">No ${esc(p.year)} result on file for ${gone.map(r => `<span title="${esc(r.missing || '')}">${esc(r.name)}</span>`).join(', ')}.</div>`;
    return h;
  }
  // when the year's numbers become final - or that they are
  function finalLine(p) {
    if (p.complete) return `Final: ${p.year}'s results run through its last close, ${day(p.through)}.`;
    if (!p.finalClose) return '';
    const n = num(p.sessionsLeft), last = day(p.finalClose, { weekday: 'long', month: 'long' });
    return n === 0 ? `The last session of ${p.year} is ${last}: these become final after its close.`
      : `Not final: ${p.year}'s last close is ${last}${n ? `, ${n} trading day${n === 1 ? '' : 's'} away` : ''}.`;
  }
  function block(p, rank, sec) {
    const gap = p.path && num(p.path.expected) != null && p.path.sessions < p.path.expected ? `The daily path has ${p.path.sessions} of ${p.path.expected} sessions.` : '';
    return `<div ${sec}><div class="wrap-period"><span>${esc(p.label)}</span><span class="wrap-faint">${esc(`${day(p.from, { year: 'numeric' })} close → ${day(p.through)} · ${p.sessions} session${p.sessions === 1 ? '' : 's'}${p.final === false ? ' · provisional' : ''}`)}</span></div>
      <div class="wrap-headline">${esc(p.headline)}</div><div class="wrap-small" style="margin-top:6px">${esc(finalLine(p))}</div>${rank ? `<div class="wrap-small" style="margin-top:6px" title="${esc(rank.basis || '')}">${esc(rank.text)}</div>` : ''}</div>
      <div ${sec}><div class="modal-label">Against the S&amp;P 500</div>${table(p)}</div>
      <div ${sec}><div class="modal-label">The read</div><ul class="wrap-list">${(p.bullets || []).map(b => `<li>${esc(b)}</li>`).join('')}</ul><div class="wrap-note">${esc([p.note, gap].filter(Boolean).join(' '))}</div></div>`;
  }
  function view(w) {
    const P = (w && w.periods) || {}, y = P.yearly, prev = P.prevYear;
    if (!y) return '<div class="wrap-sec wrap-small">The yearly numbers come with the next Market Wrap run (trading days from 9:45 AM New York time).</div>';
    const rank = (((w.context || {}).facts) || []).find(f => f && f.kind === 'yearRank' && f.text);
    const early = num(y.sessions) != null && y.sessions < 21;                // the first month: last year is what people look for
    return block(y, rank, 'class="wrap-sec"')
      + (prev && prev.markets ? `<div class="wrap-sec"><details class="wrap-details"${early ? ' open' : ''}><summary>${esc(prev.label)}: the year before</summary>${block(prev, null, 'style="margin-top:14px"')}</details></div>` : '');
  }
  // Copy report
  function lines(w) {
    const P = (w && w.periods) || {}, y = P.yearly, L = [];
    if (!y) return L;
    L.push('', `YEARLY - ${y.label} (${y.from} -> ${y.through}, ${y.sessions} session${y.sessions === 1 ? '' : 's'})`, y.headline, finalLine(y));
    (y.bullets || []).forEach(b => L.push('- ' + b));
    if (P.prevYear) L.push('', `LAST YEAR - ${P.prevYear.headline}`);
    return L;
  }
  window.WrapYear = { view, lines, finalLine, table };
})();
