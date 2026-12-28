/* TRUCKR Pro: what the popup and the command center share. Reads the load book and the carrier ledger, turns them into
   rows and numbers, and says things the same way on both pages. Reads only: every change goes through the background. */
const TPG = (() => {
  'use strict';
  const DAY = 864e5;
  const KEYS = ['settings', 'book', 'bookAt', 'bookStatus', 'accounts', 'carrierLog', 'muted', 'truckrElsewhere', 'spotrId'];
  const SITES = {
    dat: { name: 'DAT One', short: 'DAT', home: 'https://one.dat.com/', posts: 'https://one.dat.com/my-shipments' },
    truckstop: { name: 'Truckstop', short: 'TS', home: 'https://main.truckstop.com/', posts: 'https://main.truckstop.com/app/loads/my-loads' },
    salesforce: { name: 'Salesforce', short: 'SF', home: '', posts: '' },
  };
  const OUTLOOK = /^https:\/\/outlook\.(office\.com|office365\.com|live\.com|cloud\.microsoft)\//i;
  const OUTLOOK_TABS = ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*', 'https://outlook.live.com/*'];

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { if (v == null || v === '' || typeof v === 'boolean') return null; const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, '')); return isFinite(n) ? n : null; };
  const tms = v => { if (v == null || v === '') return 0; const t = typeof v === 'number' ? v : Date.parse(v); return isFinite(t) ? t : 0; };
  const money = n => (n = num(n)) == null ? '' : (n < 0 ? '-$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');
  const gapText = g => g == null ? '' : g === 0 ? 'at post' : (g > 0 ? '+' : '-') + '$' + Math.round(Math.abs(g)).toLocaleString('en-US');
  const gapCls = g => g == null ? '' : g <= 0 ? 'ok' : 'over';
  const dayStart = t => { const d = new Date(t == null ? Date.now() : t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // "2026-12-28" is a day, not a moment: read it as local so it never slides back a day
  const day = iso => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(iso || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0; };
  const md = iso => { const t = day(iso); if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const age = ms => { if (!(ms >= 0)) return ''; const m = Math.floor(ms / 60e3); if (m < 1) return 'now'; if (m < 60) return m + 'm'; const h = Math.floor(m / 60); return h < 24 ? h + 'h' : Math.floor(h / 24) + 'd'; };
  const when = (v, now) => { const t = tms(v); if (!t) return ''; now = now || Date.now(); const d = new Date(t); if (t >= dayStart(now)) return clock(t); if (t >= dayStart(now) - DAY) return 'Yesterday ' + clock(t); return `${d.getMonth() + 1}/${d.getDate()} ${clock(t)}`; };
  const place = p => p && p.city ? p.city + (p.state ? ', ' + p.state : '') : '';
  const lane = l => { const o = place(l && l.origin), d = place(l && l.dest); return o && d ? `${o} → ${d}` : o || d || 'Lane not read'; };
  const stops = l => { const n = ((l && l.picks) || []).length + ((l && l.drops) || []).length; return n > 2 ? n : 0; };

  const ACT = { details: 'Details', counter: 'Counter', accept: 'Accepted', pass: 'Passed', covered: 'Told covered', info: 'Asked for info', muted: 'Muted' };
  const ACT_CLS = { details: 'ok', counter: 'gold', accept: 'ok', pass: 'dim', covered: 'dim', info: 'gold', muted: 'dim' };
  const actText = e => { const a = e && e.act; if (!a) return 'No answer yet'; const t = ACT[a] || String(a); return num(e.amount) ? `${t} ${money(e.amount)}` : t; };
  const isAsk = e => !!e && e.act !== 'muted';

  // ---------- the state both pages read ----------
  async function ask(m, ms) {
    let t; const late = new Promise(r => { t = setTimeout(() => r(null), ms || 12000); });
    try { return (await Promise.race([chrome.runtime.sendMessage(m), late])) || null; } catch (e) { return null; } finally { clearTimeout(t); }
  }
  const shape = s => ({
    version: s.version || '', settings: s.settings || {}, book: Array.isArray(s.book) ? s.book.filter(l => l && typeof l === 'object') : [], bookAt: tms(s.bookAt), status: s.status || null,
    accounts: s.accounts || {}, log: Array.isArray(s.log) ? s.log.filter(e => e && typeof e === 'object') : [], muted: Object.assign({ convs: {}, senders: {} }, s.muted), away: s.away || {}, spotr: s.spotr || null,
  });
  // straight from storage: instant, and still right when the background is asleep or older than this page
  async function stored() {
    let s = {}; try { s = await chrome.storage.local.get(KEYS); } catch (e) { s = {}; }
    const st = s.bookStatus || null;
    return shape({ settings: s.settings, book: s.book, bookAt: s.bookAt, status: st, accounts: s.accounts, log: s.carrierLog, muted: s.muted, away: s.truckrElsewhere, spotr: st && st.spotr ? { name: 'SPOTR', version: st.spotr } : null });
  }
  async function state() {
    const [mine, p] = await Promise.all([stored(), ask({ type: 'PRO_STATE' }, 5000)]);
    if (!p || p.ok === false) return mine;
    const out = Object.assign({}, mine); // anything the background left out keeps what storage says
    ['version', 'settings', 'book', 'bookAt', 'status', 'accounts', 'log', 'muted', 'away'].forEach(k => { if (p[k] != null) out[k] = p[k]; });
    if (p.spotr !== undefined) out.spotr = p.spotr && typeof p.spotr === 'object' ? p.spotr : p.spotr ? { name: 'SPOTR', version: typeof p.spotr === 'string' ? p.spotr : '' } : null;
    return shape(out);
  }
  const DATA_KEYS = ['settings', 'book', 'bookStatus', 'accounts', 'carrierLog', 'muted', 'truckrElsewhere'];
  function onChange(fn) {
    let t; chrome.storage.onChanged.addListener((ch, area) => { if (area && area !== 'local') return; const hit = Object.keys(ch).filter(k => DATA_KEYS.includes(k)); if (!hit.length) return; clearTimeout(t); t = setTimeout(() => fn(hit), 120); });
  }

  // ---------- one row per load that is up on a board ----------
  const onBoard = l => l.src !== 'manual' && !!(l.boards && l.boards.length) && !l.down;
  function forLoad(log, l) {
    let f = null; try { f = typeof TRP !== 'undefined' && TRP.forLoad ? TRP.forLoad(log, l) : null; } catch (e) { f = null; }
    f = f || {}; const carriers = (f.carriers || []).filter(isAsk), offers = (f.offers || []).filter(o => o && num(o.amount) != null);
    return { n: carriers.length, waiting: carriers.filter(c => !c.act).length, offers, best: num(f.best), avg: num(f.avg), carriers };
  }
  // down = the board still shows it and it shouldn't: only said about a post TRUCKR has seen on the board itself
  function rows(st, now) {
    now = now || Date.now(); const today = dayStart(now);
    return st.book.filter(onBoard).map((l, i) => {
      const f = forLoad(st.log, l), rate = num(l.rate), pu = day(l.pickupDate), posted = tms(l.postedAt);
      const past = !!pu && pu < today, closed = l.cancelled ? 'cancelled' : l.covered ? 'covered' : '';
      return { id: l.uid || 'row' + i, load: l, lane: lane(l), rate, pu, puText: md(l.pickupDate), puToday: pu === today, past, closed, down: l.live && !l.teammate ? closed || (past ? 'past' : '') : '', team: !!l.teammate, posted, age: posted ? Math.max(0, now - posted) : null,
        sf: l.sf || null, n: f.n, waiting: closed ? 0 : f.waiting, offers: f.offers, carriers: f.carriers, best: f.best, avg: f.avg, gap: f.best != null && rate ? Math.round(f.best - rate) : null };
    });
  }
  // a teammate's post on the shared account only counts as his once a carrier asked him about it
  const mine = r => !r.team || r.n > 0;
  function downText(r) {
    if (r.down === 'cancelled') return 'Cancelled in Salesforce. Take the post down.';
    if (r.down === 'covered') return 'Covered in Salesforce. Take the post down.';
    if (r.down === 'past') return `Pickup was ${r.puText}. Take it down or move the date.`;
    return '';
  }
  const offerOf = e => e.offer === 'posted' ? num(e.post) : num(e.offer);
  function numbers(st, rs, from, now) {
    now = now || Date.now(); const list = st.log.filter(e => isAsk(e) && tms(e.at) >= from), L = rs.filter(mine), open = L.filter(r => !r.closed && !r.down);
    const gaps = open.filter(r => r.gap != null).sort((a, b) => a.gap - b.gap);
    const speed = list.filter(e => e.act && tms(e.actAt) >= tms(e.at)).map(e => tms(e.actAt) - tms(e.at)).sort((a, b) => a - b);
    const over = list.map(e => ({ o: offerOf(e), p: num(e.post) })).filter(x => x.o && x.p).map(x => x.o - x.p);
    return { asked: list.length, answered: list.filter(e => e.act).length, waiting: open.reduce((a, r) => a + r.waiting, 0), waitingLoads: open.filter(r => r.waiting).length, live: L.length, quiet: open.filter(r => !r.n).length, down: L.filter(r => r.down).length,
      best: gaps[0] || null, offers: list.filter(e => offerOf(e)).length, avgOver: over.length ? Math.round(over.reduce((a, b) => a + b, 0) / over.length) : null, overN: over.length, speed: speed.length ? speed[(speed.length - 1) >> 1] : null };
  }

  // ---------- carrier memory: one entry per carrier across the whole log (same rules as TRP.sameCarrier, indexed so 1,500 lines stay quick) ----------
  function carriers(log) {
    const by = new Map(), out = [];
    const dom = e => { try { return typeof TRP !== 'undefined' && TRP.companyDomain ? TRP.companyDomain(e) : ''; } catch (x) { return ''; } };
    log.filter(e => e.from || e.mc || e.dot).forEach(e => {
      const from = String(e.from || '').toLowerCase(), d = dom(from), keys = [e.mc && 'm:' + e.mc, e.dot && 'd:' + e.dot, from && 'e:' + from, d && 'c:' + d].filter(Boolean);
      let g = null; for (const k of keys) { g = (by.get(k) || []).find(x => !(x.mc && e.mc && x.mc !== e.mc) && !(!(x.mc && e.mc) && x.dot && e.dot && x.dot !== e.dot)); if (g) break; }
      if (!g) { g = { mc: '', dot: '', name: '', from: '', equip: '', list: [] }; out.push(g); }
      ['mc', 'dot', 'name', 'from', 'equip'].forEach(k => { if (!g[k] && e[k]) g[k] = String(e[k]); });
      g.list.push(e); keys.forEach(k => { const a = by.get(k) || []; if (!a.includes(g)) { a.push(g); by.set(k, a); } });
    });
    out.forEach(g => {
      g.list.sort((a, b) => tms(b.at) - tms(a.at)); g.id = g.mc ? 'm' + g.mc : g.from ? 'e' + g.from : 'd' + g.dot; g.last = tms(g.list[0].at); g.times = g.list.length;
      g.lanes = [...new Set(g.list.map(e => e.lane).filter(Boolean))]; const off = g.list.find(e => offerOf(e)); g.lastOffer = off ? offerOf(off) : null; g.lastPost = off ? num(off.post) : null;
      g.emails = [...new Set(g.list.map(e => String(e.from || '').toLowerCase()).filter(Boolean))]; g.muted = g.list.every(e => e.act === 'muted');
      g.hay = [g.mc, g.dot, g.equip, ...g.emails, ...new Set(g.list.map(e => e.name)), ...g.lanes].filter(Boolean).join(' ').toLowerCase();
    });
    return out.sort((a, b) => b.last - a.last);
  }

  // ---------- is each sign-in good? ----------
  function sameMe(S, who) { // true = his own login, false = someone else's, null = can't tell
    const me = String(S.myEmail || '').toLowerCase().trim(), my = String(S.myName || '').toLowerCase().trim();
    if (!who || (!who.email && !who.name)) return null;
    const em = String(who.email || '').toLowerCase(), nm = String(who.name || '').toLowerCase();
    if (me && em) return em === me || em.split('@')[0] === me.split('@')[0];
    if (my && nm) return nm.includes(my.split(' ')[0]) && nm.includes(my.split(' ').slice(-1)[0]);
    return null;
  }
  const USE = { dat: 'useDat', truckstop: 'useTruckstop', salesforce: 'useSalesforce' };
  function signin(k, st) {
    const S = st.settings, a = st.accounts[k] || {}, name = SITES[k].name, who = a.who || {}, live = k === 'salesforce' ? (st.status && st.status.sf) : ((st.status && st.status.live) || {})[k];
    if (S[USE[k]] === false) return { cls: '', state: 'off', tip: `${name} is turned off in Settings` };
    if (k !== 'salesforce' && (st.away[k] || a.error === 'elsewhere')) return { cls: 'warn', state: 'away', tip: `${name} is in use on your other computer` };
    if (k === 'salesforce' ? a.ok === false : a.ok === false && !(live && live.ok)) return { cls: 'bad', state: 'out', tip: a.error === 'signed out' ? `Signed out of ${name}. Click to sign in` : `Not signed in to ${name}. Click to sign in` };
    if (live && !live.ok) return { cls: 'warn', state: 'out', tip: `TRUCKR couldn't read ${name} on the last check. Click to open it` };
    if (a.ok && sameMe(S, who) === false && k !== 'truckstop') return { cls: 'warn', state: 'other', tip: `${name}: signed in as ${who.name || who.email}, not you` };
    if ((live && live.ok) || a.ok) return { cls: 'ok', state: 'ok', tip: `${name}: signed in${who.name || who.email ? ' as ' + (who.name || who.email) : ''}${live && live.n != null ? ` · ${live.n} load${live.n === 1 ? '' : 's'}` : ''}` };
    return { cls: '', state: 'unknown', tip: `${name}: not checked yet` };
  }
  const sfUrl = st => { const h = String(st.settings.sfHost || (st.accounts.salesforce || {}).host || '').replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return h ? `https://${h}/` : 'https://login.salesforce.com/'; };
  const homeUrl = (k, st) => k === 'salesforce' ? sfUrl(st) : SITES[k].home;
  // only real web links from a load ever become an href
  const webUrl = u => /^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '';

  return { DAY, SITES, OUTLOOK, OUTLOOK_TABS, ACT, ACT_CLS, USE, esc, num, tms, money, gapText, gapCls, dayStart, day, md, clock, age, when, place, lane, stops, actText, isAsk, ask, shape, stored, state, onChange, rows, mine, downText, numbers, offerOf, carriers, sameMe, signin, sfUrl, homeUrl, webUrl };
})();
if (typeof module !== 'undefined') module.exports = TPG;
