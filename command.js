/* TRUCKR Pro command center: every live post, who asked about it, what they want for it, and what he told them.
   Read only, except: undo a mute, take a board back from the other computer. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const { esc, money, gapText, gapCls, SITES, DAY } = TPG;
  const V = { range: 1, sort: { col: 'hot', dir: -1 }, filter: 'all', q: '', open: new Set(), cq: '', copen: null, cmax: 25, look: {} };
  let st = TPG.shape({}), rs = [], cs = [], ready = false;
  try { const r = Number(localStorage.getItem('truckrRange')); if ([1, 7, 30, 60].includes(r)) V.range = r; } catch (e) { /* private window */ }

  let toastT; const toast = t => { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600); };
  // redraw only what changed, and keep the keyboard where it was
  function paint(el, html) {
    if (el._html === html) return; const a = document.activeElement, f = a && el.contains(a) && a.dataset ? a.dataset.f : '', tw = el.querySelector('.tw'), y = tw ? tw.scrollTop : 0;
    el.innerHTML = el._html = html; const t2 = el.querySelector('.tw'); if (t2 && y) t2.scrollTop = y;
    if (f) { const b = [...el.querySelectorAll('[data-f]')].find(x => x.dataset.f === f); if (b) b.focus({ preventScroll: true }); }
  }
  const empty = (t, s, sm) => `<div class="empty${sm ? ' sm' : ''}"><b>${esc(t)}</b><span>${esc(s)}</span></div>`;
  const caret = '<svg class="caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.2 4.2 6 8l3.8-3.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const mins = ms => { const m = Math.round(ms / 60e3); return m < 1 ? '<1<small>min</small>' : m < 90 ? `${m}<small>min</small>` : m < 36 * 60 ? `${Math.round(m / 6) / 10}<small>hr</small>` : `${Math.round(m / 1440)}<small>days</small>`; };
  const link = (u, text, tip) => { const url = TPG.webUrl(u); return url ? `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer"${tip ? ` title="${esc(tip)}"` : ''}>${esc(text)}</a>` : ''; };
  const boardLinks = r => (r.load.boards || []).filter(b => SITES[b]).map(b => link(SITES[b].posts, `Open ${SITES[b].name}`)).join('');

  // ---------- numbers ----------
  const RNAME = { 1: 'today', 7: 'in 7 days', 30: 'in 30 days', 60: 'in 60 days' };
  function renderKpis() {
    const N = TPG.numbers(st, rs, TPG.dayStart() - (V.range - 1) * DAY), k = (lab, val, ft, tip) => `<div class="kpi"${tip ? ` title="${esc(tip)}"` : ''}><div class="lab">${esc(lab)}</div><div class="val">${val}</div><div class="ft">${esc(ft)}</div></div>`;
    paint($('kpis'), k('Asking', N.asked, N.asked ? `carriers ${RNAME[V.range]}, ${N.offers} with an offer` : `No carriers ${RNAME[V.range]}`)
      + k('Answered', N.asked ? `${Math.round(N.answered / N.asked * 100)}<small>%</small>` : '–', N.asked ? `${N.answered} of ${N.asked}` : 'Nothing to answer yet')
      + k('Waiting', N.waiting, N.waiting ? `on ${N.waitingLoads} live load${N.waitingLoads === 1 ? '' : 's'}, right now` : 'Nobody is waiting on you')
      + k('Live posts', N.live, N.live ? (N.quiet ? `${N.quiet} with no carriers yet` : 'Every open one has carriers') : 'Nothing up right now')
      + k('Ask vs post', N.avgOver == null ? '–' : esc(gapText(N.avgOver).replace('at post', '$0')), N.overN ? `average over ${N.overN} offer${N.overN === 1 ? '' : 's'}` : 'No offers to compare yet', 'What carriers ask for, next to your posted rate')
      + k('Time to answer', N.speed == null ? '–' : mins(N.speed), N.speed == null ? 'Starts with your first answer' : 'typical, from opening to reply')
      + k('Take down', N.down, N.down ? 'still on a board and shouldn\'t be' : 'Nothing to take down'));
  }
  function renderDowns() {
    const L = rs.filter(r => TPG.mine(r) && r.down); $('downPanel').hidden = !L.length;
    paint($('downs'), L.map(r => `<div class="dn"><div class="t"><b>${esc(r.lane)}</b><div>${esc(TPG.downText(r))}</div></div><div class="b">${boardLinks(r)}${r.sf ? link(r.sf.url, r.sf.name || 'Salesforce', 'Open the load in Salesforce') : ''}</div></div>`).join(''));
  }

  // ---------- the board ----------
  const COLS = [['lane', 'Lane', ''], ['on', 'On', ''], ['rate', 'Post', 'n'], ['n', 'Carriers', 'n'], ['best', 'Best offer', 'n'], ['gap', 'vs post', 'n'], ['age', 'Posted', 'n'], ['sf', 'Salesforce', '']];
  const VAL = { lane: r => r.lane.toLowerCase(), on: r => (r.load.boards || []).join(), rate: r => r.rate, n: r => r.n, best: r => r.best, gap: r => r.gap, age: r => r.age, sf: r => (r.sf && (r.sf.status || r.sf.name)) || null };
  const hot = r => (r.waiting ? 2e6 : r.down ? 0 : r.closed ? -1e6 : 1e6) + r.waiting * 1000 + r.n * 10;
  function sorted(L) {
    const { col, dir } = V.sort; if (col === 'hot') return L.sort((a, b) => hot(b) - hot(a) || (a.pu || 9e15) - (b.pu || 9e15));
    return L.sort((a, b) => { const x = VAL[col](a), y = VAL[col](b); if (x == null || y == null) return (x == null) - (y == null); return (x < y ? -1 : x > y ? 1 : 0) * dir; }); // blanks always last
  }
  const FILTERS = [['all', 'All', () => true], ['wait', 'Waiting', r => r.waiting > 0], ['offer', 'With offers', r => r.offers.length > 0], ['quiet', 'No carriers', r => !r.n && !r.closed && !r.down], ['down', 'Take down', r => !!r.down]];
  const hay = r => r._hay || (r._hay = [r.lane, r.puText, r.load.equipmentName, r.load.equipment, r.load.commodity, r.load.customer, r.load.ref, r.sf && r.sf.name, r.sf && r.sf.status, ...r.carriers.flatMap(c => [c.name, c.from, c.mc && 'mc' + c.mc, c.mc, c.dot])].filter(Boolean).join(' ').toLowerCase());
  const has = (h, q) => q.toLowerCase().replace(/\bmc[\s#:]+(?=\d)/g, 'mc').split(/\s+/).filter(Boolean).every(w => h.includes(w));
  const arrow = on => `<span class="ar">${on ? (V.sort.dir > 0 ? '▴' : '▾') : ''}</span>`;
  function renderBoard() {
    const base = rs.filter(TPG.mine).filter(r => !V.q || has(hay(r), V.q));
    paint($('filters'), FILTERS.map(([k, t, f]) => { const n = base.filter(f).length; return `<button data-k="${k}" data-f="f:${k}" class="${V.filter === k ? 'on' : ''}" aria-pressed="${V.filter === k}">${t} <b>${n}</b></button>`; }).join(''));
    const L = sorted(base.filter(FILTERS.find(f => f[0] === V.filter)[2]));
    if (!rs.some(TPG.mine)) return paint($('board'), !ready ? empty('Reading your posts…', '') : st.bookAt ? empty('Nothing live right now', 'Post a load on DAT or Truckstop and it shows up here within a minute.') : empty('Your posts aren\'t in yet', 'Open DAT or Truckstop in a tab and sign in. Your loads show up here on their own.'));
    if (!L.length) return paint($('board'), empty('No loads match', 'Try another word, or go back to All.'));
    paint($('board'), `<div class="tw"><table><thead><tr>${COLS.map(([k, t, c]) => { const on = V.sort.col === k; return `<th class="${c}${on ? ' on' : ''}" aria-sort="${on ? (V.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button data-sort="${k}" data-f="s:${k}">${c ? arrow(on) + t : t + arrow(on)}</button></th>`; }).join('')}<th aria-label="Open"></th></tr></thead><tbody>${L.map(rowHtml).join('')}</tbody></table></div>`);
  }
  function rowHtml(r) {
    const l = r.load, open = V.open.has(r.id), n = TPG.stops(l);
    const pu = r.puToday ? '<span class="due">PU today</span>' : r.past ? `<span class="due">PU was ${esc(r.puText)}</span>` : r.puText ? `PU ${esc(r.puText)}` : 'No pickup date';
    const sub = [pu, esc(l.equipmentName || l.equipment || ''), l.length ? esc(Math.round(l.length)) + '\'' : '', l.weight ? esc(Math.round(l.weight).toLocaleString('en-US')) + ' lbs' : '', n ? n + ' stops' : '', r.team ? 'teammate\'s post' : ''].filter(Boolean).join(' · ');
    const sf = r.sf ? `<span class="pro-chip ${r.closed ? 'bad' : 'ok'}">${esc(r.sf.status || 'Built')}</span><div class="csub" style="margin-top:3px">${esc(r.sf.name || '')}</div>` : `<span class="dim">${TPG.signin('salesforce', st).cls === 'ok' ? 'Not built yet' : 'Not checked'}</span>`;
    return `<tr class="r${open ? ' open' : ''}${r.down ? ' bad' : r.waiting ? ' wait' : r.n ? ' asked' : ''}" data-id="${esc(r.id)}" data-f="r:${esc(r.id)}" tabindex="0" aria-expanded="${open}">
      <td><div class="lname">${esc(r.lane)}</div><div class="csub">${sub}</div></td>
      <td style="white-space:nowrap">${(l.boards || []).map(b => `<span class="pro-chip" title="${esc((SITES[b] || {}).name || b)}">${esc((SITES[b] || {}).short || b)}</span>`).join('')}</td>
      <td class="n">${r.rate ? `<span class="big">${esc(money(r.rate))}</span>` : '<span class="dim">No rate</span>'}</td>
      <td class="n">${r.n ? `<span class="big">${r.n}</span>${r.waiting ? `<div class="wt" style="font-size:11.5px">${r.waiting} waiting</div>` : '<div class="csub">all answered</div>'}` : '<span class="dim">None yet</span>'}</td>
      <td class="n">${r.best != null ? `<span class="big">${esc(money(r.best))}</span>${r.offers.length > 1 ? `<div class="csub">avg ${esc(money(r.avg))}</div>` : ''}` : '<span class="dim">–</span>'}</td>
      <td class="n"><span class="${gapCls(r.gap)}">${esc(gapText(r.gap)) || '<span class="dim">–</span>'}</span></td>
      <td class="n" title="${r.posted ? esc(new Date(r.posted).toLocaleString()) : ''}">${r.age != null ? esc(TPG.age(r.age)) : '<span class="dim">–</span>'}</td>
      <td>${sf}</td><td style="width:32px">${caret}</td></tr>${open ? detail(r) : ''}`;
  }
  const hours = l => { const h = l.hours || {}, p = ['dat', 'ts', 'any'].map(k => h[k]).find(x => x && (x.pu || x.del)) || {}; return p; };
  function detail(r) {
    const l = r.load, h = hours(l), f = (k, v) => v ? `<span><b>${k}</b> ${esc(v)}</span>` : '', max = r.sf && r.sf.max;
    const stops = TPG.stops(l) ? [...(l.picks || []), ...(l.drops || [])].map(TPG.place).filter(Boolean).join(' / ') : '';
    const facts = f('PU', [r.puText, h.pu].filter(Boolean).join(' ')) + f('DEL', [TPG.md(l.deliveryDate), h.del].filter(Boolean).join(' ')) + f('Stops', stops) + f('Commodity', l.commodity) + f('Customer', l.customer)
      + (max ? `<span title="Never goes into a reply"><b>Max pay</b> ${esc(money(max))} <span class="dim">only you see this</span></span>` : '');
    const L = r.carriers.slice().sort((a, b) => (!!a.act - !!b.act) || ((a.offer || 9e9) - (b.offer || 9e9)) || (TPG.tms(b.at) - TPG.tms(a.at)));
    const list = L.length ? `<div class="in"><table><thead><tr><th>Carrier</th><th>MC / DOT</th><th>Truck</th><th class="n">Wants</th><th class="n">vs post</th><th>Asked</th><th>Your answer</th></tr></thead><tbody>${L.map(c => { const g = c.offer && r.rate ? Math.round(c.offer - r.rate) : null;
      return `<tr><td>${c.name || !c.from ? `<div style="font-weight:600">${esc(c.name || 'Unknown')}</div>` : ''}${c.from ? copyBtn(c.from) : ''}</td><td class="nw">${mcText(c)}</td><td>${esc(c.equip || '') || '<span class="dim">–</span>'}</td>
        <td class="n">${c.offer ? `<span class="big">${esc(money(c.offer))}</span>` : '<span class="dim">No number</span>'}</td><td class="n"><span class="${gapCls(g)}">${esc(gapText(g)) || '<span class="dim">–</span>'}</span></td>
        <td>${esc(TPG.when(c.at))}${c.asks > 1 ? `<div class="csub">asked ${c.asks} times</div>` : ''}</td><td>${answer(c)}</td></tr>`; }).join('')}</tbody></table></div>`
      : empty('No carriers yet', 'The next one who emails about this lane shows up here with what they want.', true);
    return `<tr class="x"><td colspan="9"><div class="facts"><div class="fl">${facts}</div><span class="act">${boardLinks(r)}${r.sf ? link(r.sf.url, 'Open Salesforce') : ''}</span></div>${list}</td></tr>`;
  }
  const mcText = c => [c.mc && 'MC ' + esc(c.mc), c.dot && 'DOT ' + esc(c.dot)].filter(Boolean).join('<br>') || '<span class="dim">Not given</span>';
  const copyBtn = e => `<button class="copy" data-copy="${esc(e)}" title="Copy this email address">${esc(e)}</button>`;
  const answer = e => e.act ? `<span class="pro-chip ${TPG.ACT_CLS[e.act] || ''}">${esc(TPG.actText(e))}</span>${e.actAt ? `<div class="csub" style="margin-top:2px">${esc(TPG.when(e.actAt))}</div>` : ''}` : '<span class="wt">No answer yet</span>';

  // ---------- carrier memory ----------
  const LOOK = { approved: ['ok', 'Approved in Salesforce'], 'do not use': ['bad', 'Do not use'], rejected: ['gold', 'Needs approval again'], 'not set up': ['dim', 'Not set up yet'] };
  function lookText(id) {
    const r = V.look[id]; if (!r) return `<button class="sm" data-look="${esc(id)}" data-f="l:${esc(id)}">Check in Salesforce</button>`;
    if (r === 'wait') return '<span class="muted">Checking Salesforce…</span>';
    if (r.ok === false) return `<span class="muted">Couldn't reach Salesforce. Open it in a tab, sign in, then</span><button class="sm" data-look="${esc(id)}" data-f="l:${esc(id)}">Try again</button>`; if (!r.found) return '<span class="muted">Not in Salesforce.</span>';
    const s = LOOK[String(r.status || '').toLowerCase()] || (r.status ? ['', r.status] : null), n = Number(r.loads) || 0;
    return `<b>${esc(r.name || '')}</b>${s ? `<span class="pro-chip ${s[0]}">${esc(s[1])}</span>` : ''}<span>${n ? `${n} load${n === 1 ? '' : 's'} with us` : 'No loads with us yet'}${r.lastLoad ? `, last ${esc(TPG.md(r.lastLoad) || r.lastLoad)}` : ''}${r.lastLane ? ` · ${esc(r.lastLane)}` : ''}</span>${r.note ? `<span class="muted">${esc(r.note)}</span>` : ''}${link(r.url, 'Open in Salesforce')}`;
  }
  function renderMem() {
    const L = cs.filter(c => !V.cq || has(c.hay + (c.mc ? ' mc' + c.mc : ''), V.cq));
    if (!cs.length) return paint($('mem'), empty('No carriers yet', 'The first time a carrier emails about one of your posts, TRUCKR remembers them here: lanes, what they asked for, and what you said.'));
    if (!L.length) return paint($('mem'), empty('No carrier matches', 'Try the MC number, part of the email address, or a city.'));
    paint($('mem'), `<div class="tw"><table><thead><tr><th>Carrier</th><th>MC / DOT</th><th class="n">Asked</th><th>Lanes</th><th class="n">Last ask</th><th class="n">Last seen</th><th aria-label="Open"></th></tr></thead><tbody>${L.slice(0, V.cmax).map(c => {
      const open = V.copen === c.id, g = c.lastOffer && c.lastPost ? Math.round(c.lastOffer - c.lastPost) : null;
      return `<tr class="r${open ? ' open' : ''}" data-c="${esc(c.id)}" data-f="c:${esc(c.id)}" tabindex="0" aria-expanded="${open}"><td><div class="lname">${esc(c.name || c.from || 'Unknown')}</div>${c.name && c.from ? `<div class="csub">${esc(c.from)}</div>` : ''}</td><td class="nw">${mcText(c)}</td>
        <td class="n"><span class="big">${c.times}</span></td><td>${c.lanes.slice(0, 2).map(x => `<div class="ln" title="${esc(x)}">${esc(x)}</div>`).join('')}${c.lanes.length > 2 ? `<div class="csub">and ${c.lanes.length - 2} more</div>` : ''}</td>
        <td class="n">${c.lastOffer ? `${esc(money(c.lastOffer))}${g != null ? `<div class="csub ${gapCls(g)}">${esc(gapText(g))}</div>` : ''}` : '<span class="dim">–</span>'}</td><td class="n">${esc(TPG.when(c.last))}</td><td style="width:32px">${caret}</td></tr>
        ${open ? `<tr class="x"><td colspan="7"><div class="sfline">${lookText(c.id)}${c.emails.map(copyBtn).join(' ')}</div><div class="in"><table><thead><tr><th>When</th><th>Lane</th><th class="n">Wanted</th><th class="n">Your post</th><th>Your answer</th></tr></thead><tbody>${c.list.slice(0, 20).map(e => `<tr><td style="white-space:nowrap">${esc(TPG.when(e.at))}</td><td>${esc(e.lane || '')}</td><td class="n">${TPG.offerOf(e) ? esc(money(TPG.offerOf(e))) : '<span class="dim">–</span>'}</td><td class="n">${e.post ? esc(money(e.post)) : '<span class="dim">–</span>'}</td><td>${answer(e)}</td></tr>`).join('')}</tbody></table></div></td></tr>` : ''}`;
    }).join('')}</tbody></table></div>${L.length > V.cmax ? `<div class="more"><button data-more>Show more (${L.length - V.cmax})</button></div>` : ''}`);
  }

  // ---------- muted ----------
  function renderMuted() {
    const at = v => TPG.tms(v && typeof v === 'object' ? v.at : v), nice = v => { const t = at(v); return t > 1e12 ? 'Muted ' + TPG.when(t) : 'Muted'; };
    const S = Object.entries(st.muted.senders || {}).filter(([, v]) => v), C = Object.entries(st.muted.convs || {}).filter(([, v]) => v);
    if (!S.length && !C.length) return paint($('muted'), empty('Nothing muted', 'Mute a thread or a sender from the bar and it lands here, so you can undo it.', true));
    const byNew = (a, b) => at(b[1]) - at(a[1]);
    const line = (kind, key, title, sub) => `<div class="mu"><div class="t"><div style="font-weight:600" title="${esc(title)}">${esc(title)}</div><div class="csub" title="${esc(sub)}">${esc(sub)}</div></div><button class="sm" data-un="${kind}" data-key="${esc(key)}">Undo</button></div>`;
    paint($('muted'), (S.length ? '<div class="sec">Senders</div>' + S.sort(byNew).map(([k, v]) => { const c = cs.find(x => x.emails.includes(k.toLowerCase())); return line('sender', k, k, [c && c.name, nice(v)].filter(Boolean).join(' · ')); }).join('') : '')
      + (C.length ? '<div class="sec">Threads</div>' + C.sort(byNew).map(([k, v]) => { const e = st.log.find(x => x.conv === k || x.key === k || `${x.conv}|${x.from}` === k), o = v && typeof v === 'object' ? v : {}; return line('conv', k, o.label || o.subject || o.lane || (e && e.lane) || 'Email thread', [o.from || (e && (e.name || e.from)), nice(v)].filter(Boolean).join(' · ')); }).join('') : ''));
  }

  function renderAway() {
    const away = ['dat', 'truckstop'].filter(k => TPG.signin(k, st).state === 'away'), out = ['dat', 'truckstop', 'salesforce'].filter(k => TPG.signin(k, st).state === 'out'), el = $('away'); if (el.dataset.busy) return;
    el.hidden = !away.length && !out.length; if (el.hidden) return;
    const names = a => a.map(k => SITES[k].name).join(' and ');
    paint(el, away.length ? `<span><b>${esc(names(away))}</b> ${away.length > 1 ? 'are' : 'is'} in use on your other computer. TRUCKR is waiting so the two don't sign each other out.</span><span class="sp"></span><button class="sm pro-glass" data-here="${away.join()}">Use it here</button>`
      : `<span><b>${esc(names(out))}</b> ${out.length > 1 ? 'need' : 'needs'} you to sign in. TRUCKR picks it up on its own after that.</span><span class="sp"></span>${out.map(k => link(TPG.homeUrl(k, st), `Open ${SITES[k].name}`)).join('')}`);
  }

  function render() { renderAway(); renderKpis(); renderDowns(); renderBoard(); renderMem(); renderMuted(); $('tick').textContent = st.bookAt ? 'Synced ' + TPG.clock(st.bookAt) : ''; $('foot').textContent = `TRUCKR v${chrome.runtime.getManifest().version} · Carriers are kept for 60 days, only in this browser`; }
  const take = next => { st = next; st.settings = Object.assign({}, TR.DEFAULTS, st.settings); rs = TPG.rows(st); cs = TPG.carriers(st.log); };

  // ---------- clicks ----------
  const setRange = r => { V.range = r; try { localStorage.setItem('truckrRange', r); } catch (e) { /* */ } document.querySelectorAll('#range button').forEach(b => { b.classList.toggle('on', +b.dataset.r === r); b.setAttribute('aria-pressed', +b.dataset.r === r); }); };
  $('range').onclick = e => { const b = e.target.closest('button'); if (b) { setRange(+b.dataset.r); renderKpis(); } };
  $('filters').onclick = e => { const b = e.target.closest('button'); if (b) { V.filter = b.dataset.k; renderBoard(); } };
  $('q').oninput = () => { V.q = $('q').value.trim(); renderBoard(); };
  $('cq').oninput = () => { V.cq = $('cq').value.trim(); V.cmax = 25; renderMem(); };
  async function copy(b) { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied ' + b.dataset.copy); } catch (e) { toast('Couldn\'t copy. Select it and press Ctrl+C.'); } }
  const picking = () => { const s = window.getSelection && String(window.getSelection()); return !!s && s.length > 1; }; // he's selecting text, not opening a row
  function onBoard(e) {
    const b = e.target.closest('button'); if (b && b.dataset.copy) return copy(b); if (e.target.closest('a')) return;
    if (b && b.dataset.sort) { const k = b.dataset.sort; if (V.sort.col === k) { if (V.sort.dir === (k === 'lane' ? -1 : 1)) V.sort = { col: 'hot', dir: -1 }; else V.sort.dir = -V.sort.dir; } else V.sort = { col: k, dir: ['lane', 'on', 'sf', 'gap', 'best'].includes(k) ? 1 : -1 }; return renderBoard(); }
    const r = e.target.closest('tr.r'); if (!r || picking()) return; const id = r.dataset.id; if (V.open.has(id)) V.open.delete(id); else V.open.add(id); renderBoard();
  }
  $('board').addEventListener('click', onBoard);
  $('mem').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (b && b.dataset.copy) return copy(b); if (b && 'more' in b.dataset) { V.cmax += 50; return renderMem(); } if (e.target.closest('a')) return;
    if (b && b.dataset.look) { const id = b.dataset.look, c = cs.find(x => x.id === id); if (!c) return; V.look[id] = 'wait'; renderMem(); V.look[id] = (await TPG.ask({ type: 'CARRIER_LOOKUP', mc: c.mc, dot: c.dot, email: c.from }, 15000)) || { ok: false }; return renderMem(); }
    const r = e.target.closest('tr.r'); if (!r || picking()) return; V.copen = V.copen === r.dataset.c ? null : r.dataset.c; renderMem();
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr.r')) { e.preventDefault(); e.target.click(); } });
  $('muted').addEventListener('click', async e => {
    const b = e.target.closest('button[data-un]'); if (!b) return; b.disabled = true; const key = b.dataset.key, kind = b.dataset.un;
    const r = await TPG.ask({ type: 'MUTE', [kind]: key, on: false }); if (!r || r.ok === false) { b.disabled = false; return toast('Didn\'t work. Try again.'); }
    delete st.muted[kind === 'sender' ? 'senders' : 'convs'][key]; renderMuted(); toast(kind === 'sender' ? 'TRUCKR shows on their emails again' : 'TRUCKR shows on that thread again');
  });
  $('away').addEventListener('click', async e => {
    const b = e.target.closest('button[data-here]'); if (!b) return; const el = $('away'); el.dataset.busy = '1'; b.disabled = true; b.textContent = 'Taking it back…';
    let good = true; for (const site of b.dataset.here.split(',')) { const r = await TPG.ask({ type: 'TRUCKR_USE_HERE', site }, 70000); good = good && !!r && r.ok !== false; }
    delete el.dataset.busy; el._html = null; await refresh(); toast(good ? 'Using it on this computer now' : 'Sign in on that board to finish');
  });
  function fromHash() { // the popup sends him here with a load to open
    const m = /[#&]load=([^&]+)/.exec(location.hash); if (!m) return; let id = ''; try { id = decodeURIComponent(m[1]); } catch (e) { return; }
    if (!rs.some(r => r.id === id)) return; V.open.add(id); V.filter = 'all'; V.q = $('q').value = ''; renderBoard();
    const el = [...document.querySelectorAll('#board tr.r')].find(x => x.dataset.id === id); if (el) el.scrollIntoView({ block: 'center' }); return true;
  }
  window.addEventListener('hashchange', fromHash);

  async function refresh() { take(await TPG.state()); ready = true; render(); }
  (async () => {
    setRange(V.range); take(await TPG.stored()); ready = !!(st.bookAt || st.status); render(); const there = fromHash();
    TPG.onChange(refresh); await refresh(); if (!there) fromHash();
    setInterval(() => { if (document.hidden) return; rs = TPG.rows(st); renderKpis(); renderBoard(); }, 60000); // ages move on
    TPG.ask({ type: 'SYNC', mode: 'light' }, 60000);
  })();
})();
