/* TRUCKR Pro: the carrier log. Who asked about which of your posts, what they offered, and what you answered.
   Pure functions: nothing in here reads or writes storage, or talks to the network. Max pay is never returned.

   entry(inq, load, conv) -> one log line (its .key is what INQUIRY_ACT needs)      upsert / act / prune -> a new list (act with '' = undo)
   forLoad(log, load) -> { n, waiting, offers: [{ amount, name, mc, from, at, key }] lowest first, best: number|null, avg: number|null,
     carriers: [{ key, conv, at, last, from, name, mc, dot, equip, source, offer: number|null, act, amount, actAt, asks }] }   (one line per carrier)
   carrier(log, { from, mc, dot }, exceptKey) -> { times, lanes: [text], last: ms, lastOffer, acts: { counter: 2 } } | null    (exceptKey = the email on screen)
   ask(load, inq) -> { ask, post, ok, over }   ok = at or under your post; over = above max pay, for your screen only
   counter(load, inq) -> [] | [your posted rate, held] | 2-3 amounts
   board(book, log, now) -> [{ uid, load, lane, o, d, pu, del, equip, boards, post, sf: { name, status, url }|null, postedAt, age: ms, n, waiting, offers, best, avg,
     gap: best - post, carriers, lastAsk, covered, cancelled, takeDown, teammate }]
   stats(log, book, now) -> { today, answered, offers, week, waiting, posts, asked, quiet, takeDown, replyMins }
   Background answers: CARRIER_LOOKUP -> { ok, found, name, mc, dot, status: 'approved'|'do not use'|'rejected'|'not set up'|'', loads, lastLoad: 'YYYY-MM-DD', lastLane, url, note, by }
     ('rejected' = needs approval again, usually lapsed paperwork; it is not a ban). ok:false = show nothing.
   PRO_STATE -> { version, book, bookAt, status, accounts, settings, spotr: { name, version }|null, log, away, muted }.   MUTE { conv, sender, on } -> { ok, muted } */
var TRP = (() => {
  'use strict';
  const DAY = 864e5, KEEP_DAYS = 60, KEEP_MAX = 1500;

  // ---------- small helpers ----------
  const str = v => v == null ? '' : String(v).trim();
  const digits = v => str(v).replace(/\D/g, '').replace(/^0+/, '');
  const amt = v => { if (v == null || v === '' || typeof v === 'boolean') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return isFinite(n) && n > 0 ? n : null; };
  const arr = v => Array.isArray(v) ? v : [];
  const place = p => p && p.city ? { city: str(p.city), state: str(p.state) } : null;
  const T = () => (typeof TR !== 'undefined' && TR) || null;
  const cityKey = c => str(c).toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const samePlace = (a, b) => { if (!a || !b) return false; const t = T(); if (t && t.samePlace) return t.samePlace(a, b); return !!cityKey(a.city) && cityKey(a.city) === cityKey(b.city) && (!a.state || !b.state || a.state.toUpperCase() === b.state.toUpperCase()); };
  const laneText = (o, d) => { if (!o || !d) return ''; const t = T(); if (t && t.laneText) return t.laneText(o, d); return `${o.city}, ${o.state} → ${d.city}, ${d.state}`; };
  const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|rocketmail|icloud|me|mac|outlook|hotmail|live|msn|aol|comcast|att|sbcglobal|bellsouth|verizon|charter|cox|earthlink|juno|protonmail|proton|pm|gmx|mail|inbox|zoho|yandex|fastmail|tutanota|hey)\.[a-z.]+$/i;
  const domainOf = e => { const m = str(e).toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/); return m ? m[1] : ''; };
  const companyDomain = e => { const d = domainOf(e); return d && !FREE_MAIL.test(d) && !/(^|\.)(dat|truckstop|loadlink|123loadboard|highway)\.(com|ca)$/i.test(d) ? d : ''; };

  // the ids a post keeps when its pickup day is moved, so its carriers stay with it
  function idsOf(load) {
    if (!load) return [];
    const i = load.ids || {}, out = [];
    str(i.dat).split('@').forEach(x => { if (x) out.push('d:' + x); });
    if (str(i.truckstop)) out.push('t:' + str(i.truckstop));
    if (load.sf && load.sf.id && !load.sfLoose) out.push('s:' + load.sf.id);
    return out;
  }
  const maxOf = load => amt(load && load.sf && load.sf.max) || amt(load && load.max);
  const offerOf = (e, load) => e.offer === 'posted' ? (amt(e.post) || amt(load && load.rate)) : amt(e.offer);

  // ---------- one email -> one line in the log ----------
  function entry(inq, load, conv) {
    inq = inq || {};
    const o = place(load && load.origin) || place(inq.lane && inq.lane.o), d = place(load && load.dest) || place(inq.lane && inq.lane.d);
    const now = Date.now(), from = str(inq.from).toLowerCase(), pu = str((load && load.pickupDate) || inq.date);
    const lane = laneText(o, d) || str(inq.subject).slice(0, 120);
    let source = str(inq.source); if (!source && load && T() && T().sourceOf) { try { source = str(T().sourceOf(inq, load)); } catch (e) { source = ''; } }
    return {
      key: str(conv) ? str(conv) + '|' + from : [from, lane.toLowerCase(), pu].join('|'), at: now, last: now, conv: str(conv), lane, o, d,
      load: str(load && load.uid), loadName: str((load && load.sf && !load.sfLoose && load.sf.name) || (load && load.ref)), ids: idsOf(load), pu, post: amt(load && load.rate) || amt(inq.postedRate),
      from, name: str(inq.fromName).slice(0, 80), mc: digits(inq.mc), dot: digits(inq.dot), equip: str(inq.equipment || (load && (load.equipmentName || load.equipment))), source,
      offer: inq.offer === 'posted' ? 'posted' : amt(inq.offer), act: '', amount: null, actAt: 0, seen: 1
    };
  }

  function prune(log, now) {
    now = now || Date.now();
    const out = arr(log).filter(e => e && e.key && now - (Number(e.last) || Number(e.at) || 0) <= KEEP_DAYS * DAY).sort((a, b) => (b.last || b.at || 0) - (a.last || a.at || 0));
    return out.length > KEEP_MAX ? out.slice(0, KEEP_MAX) : out;
  }

  // the same email opened again updates its line. What you answered is never lost. Nothing new = the same list back (no write needed).
  const FILL = ['conv', 'lane', 'o', 'd', 'load', 'loadName', 'pu', 'post', 'from', 'name', 'mc', 'dot', 'equip', 'source', 'offer'];
  function upsert(log, e) {
    const list = arr(log); if (!e || !e.key) return list;
    const i = list.findIndex(x => x && x.key === e.key), now = Number(e.last) || Date.now();
    if (i < 0) return prune([Object.assign({ at: now, last: now, act: '', amount: null, actAt: 0, seen: 1 }, e)].concat(list), Math.max(now, Date.now()));
    const was = list[i], x = Object.assign({}, was);
    FILL.forEach(k => { const v = e[k]; if (v !== undefined && v !== null && v !== '') x[k] = v; });
    if (arr(e.ids).length) x.ids = [...new Set((x.load === was.load ? arr(was.ids) : []).concat(e.ids))];
    const same = FILL.concat('ids').every(k => JSON.stringify(x[k]) === JSON.stringify(was[k]));
    if (same && now - (was.last || 0) < 10000) return list;
    x.last = Math.max(now, was.last || 0); x.seen = (Number(was.seen) || 1) + 1;
    return prune([x].concat(list.filter((_, j) => j !== i)), Math.max(now, Date.now()));
  }

  const ACTS = ['details', 'counter', 'accept', 'pass', 'covered', 'info', 'muted'];
  function act(log, key, action, amount, now) {
    const list = arr(log), i = list.findIndex(x => x && x.key === key);
    if (i < 0 || (action && !ACTS.includes(action))) return list;
    const out = list.slice(); out[i] = Object.assign({}, out[i], { act: action || '', amount: action ? amt(amount) : null, actAt: action ? (now || Date.now()) : 0 });
    return out;
  }

  // ---------- who is who ----------
  // same MC or DOT, same email, or the same company address. Two different MC numbers are never the same carrier.
  function sameCarrier(a, b) {
    const am = digits(a.mc), bm = digits(b.mc), ad = digits(a.dot), bd = digits(b.dot);
    if (am && bm) return am === bm;
    if (ad && bd) return ad === bd;
    const af = str(a.from).toLowerCase(), bf = str(b.from).toLowerCase();
    if (af && af === bf) return true;
    const x = companyDomain(af); return !!x && x === companyDomain(bf);
  }
  function group(entries) {
    const out = [];
    entries.forEach(e => { const g = out.find(z => z.some(y => sameCarrier(y, e))); if (g) g.push(e); else out.push([e]); });
    return out;
  }

  function isFor(e, load, ids) {
    if (!e || !load) return false;
    if (e.load && e.load === load.uid) return true;
    if (arr(e.ids).some(x => ids.includes(x))) return true;
    if (e.load) return false;
    return samePlace(e.o, load.origin) && samePlace(e.d, load.dest) && !!e.pu && e.pu === load.pickupDate;
  }

  // everyone who asked about one load. One line per carrier (its newest email), its newest offer kept.
  function forLoad(log, load) {
    const empty = { n: 0, waiting: 0, offers: [], best: null, avg: null, carriers: [] };
    if (!load) return empty;
    const ids = idsOf(load), mine = arr(log).filter(e => isFor(e, load, ids)).sort((a, b) => (b.last || 0) - (a.last || 0));
    if (!mine.length) return empty;
    const carriers = group(mine).map(g => {
      const top = g[0], off = g.find(e => offerOf(e, load)), acted = g.filter(e => e.act).sort((a, b) => (b.actAt || 0) - (a.actAt || 0))[0];
      const pick = k => (g.find(e => e[k]) || {})[k] || '';
      const newer = acted && g.some(e => !e.act && (e.at || 0) > (acted.actAt || 0));
      return { key: top.key, conv: top.conv || '', at: top.at, last: top.last, from: top.from, name: pick('name'), mc: pick('mc'), dot: pick('dot'), equip: pick('equip'), source: pick('source'),
        offer: off ? offerOf(off, load) : null, offerKey: off ? off.key : '', offerAt: off ? off.at : 0, act: acted && !newer ? acted.act : '', amount: acted && !newer ? acted.amount : null, actAt: acted && !newer ? acted.actAt : 0, asks: g.length };
    });
    const offers = carriers.filter(c => c.offer && c.act !== 'muted').map(c => ({ amount: c.offer, name: c.name, mc: c.mc, from: c.from, at: c.offerAt, key: c.offerKey })).sort((a, b) => a.amount - b.amount || b.at - a.at);
    return { n: carriers.length, waiting: carriers.filter(c => !c.act).length, offers, best: offers.length ? offers[0].amount : null, avg: offers.length ? Math.round(offers.reduce((s, x) => s + x.amount, 0) / offers.length) : null, carriers };
  }

  // what you already know about a carrier. exceptKey = the email on screen, so it doesn't count itself
  function carrier(log, who, exceptKey) {
    who = who || {}; if (!who.from && !who.mc && !who.dot) return null;
    const mine = arr(log).filter(e => e && e.key !== exceptKey && sameCarrier(e, who)).sort((a, b) => (b.last || 0) - (a.last || 0));
    if (!mine.length) return null;
    const off = mine.find(e => offerOf(e)), acts = {};
    mine.forEach(e => { if (e.act) acts[e.act] = (acts[e.act] || 0) + 1; });
    return { times: mine.length, lanes: [...new Set(mine.map(e => e.lane).filter(Boolean))], last: mine[0].at || mine[0].last, lastOffer: off ? offerOf(off) : null, acts };
  }

  // ---------- what to say back ----------
  // Their ask next to your posted rate. over = more than max pay (for your screen only, never for a reply).
  function ask(load, inq) {
    const post = amt(load && load.rate) || amt(inq && inq.postedRate), max = maxOf(load), raw = inq && inq.offer;
    const a = raw === 'posted' ? post : amt(raw);
    return { ask: a, post, ok: !!(a && post && a <= post && !(max && a > max)), over: !!(a && max && a > max) };
  }
  /* 2-3 round numbers from a little over your posted rate up to about halfway to their ask. The room is measured to their ask or to max pay,
     whichever is lower, and the top stays near the middle of it, so no number is ever max pay or sits right under it when there is room.
     No room left: your posted rate again (hold). Their ask is at or under your post: nothing to counter, accept it. */
  function counter(load, inq) {
    const w = ask(load, inq); if (!w.ask || w.ok) return [];
    const max = maxOf(load), top = Math.min(w.ask, max || Infinity);
    if (w.post && w.ask <= w.post) return [];
    if (w.post && top <= w.post) return !max || w.post < max ? [w.post] : [];
    const lo = w.post || top * 0.85, gap = Math.min(top - lo, w.post ? w.post * 0.5 : Infinity);
    const step = gap >= 250 ? 50 : 25;
    const out = [...new Set((w.post ? [1 / 6, 1 / 3, 1 / 2] : [1 / 6, 2 / 5, 2 / 3]).map(f => Math.round((lo + gap * f) / step) * step))].filter(n => n > 0 && n > (w.post || 0) && n < top).sort((a, b) => a - b);
    return out.length ? out : w.post && (!max || w.post < max) ? [w.post] : [];
  }

  // ---------- the whole board ----------
  const isPosted = b => !!(b && b.src !== 'manual' && !b.down && arr(b.boards).length);
  const takeDown = b => isPosted(b) && !b.teammate && !!b.live && !!(b.covered || b.cancelled);
  function board(book, log, now) {
    now = now || Date.now();
    return arr(book).filter(isPosted).map(b => {
      const f = forLoad(log, b), post = amt(b.rate), t = new Date(b.postedAt || 0).getTime();
      return { uid: b.uid, load: (b.sf && b.sf.name) || b.ref || '', lane: laneText(b.origin, b.dest), o: b.origin, d: b.dest, pu: b.pickupDate || '', del: b.deliveryDate || '', equip: b.equipmentName || b.equipment || '', boards: arr(b.boards).slice(),
        post, sf: b.sf ? { name: b.sf.name || '', status: b.sf.status || '', url: b.sf.url || '' } : null, postedAt: b.postedAt || '', age: t > 0 ? Math.max(0, now - t) : null,
        n: f.n, waiting: f.waiting, offers: f.offers, best: f.best, avg: f.avg, gap: f.best && post ? Math.round(f.best - post) : null, carriers: f.carriers, lastAsk: f.carriers.length ? f.carriers[0].last : 0,
        covered: !!b.covered, cancelled: !!b.cancelled, takeDown: takeDown(b), teammate: !!b.teammate };
    }).filter(r => !r.teammate || r.n).sort((a, b) => (b.takeDown - a.takeDown) || (b.waiting - a.waiting) || (b.n - a.n) || String(a.pu || '9').localeCompare(String(b.pu || '9')));
  }

  function stats(log, book, now) {
    now = now || Date.now();
    const d0 = new Date(now); d0.setHours(0, 0, 0, 0); const day = d0.getTime();
    const list = arr(log).filter(Boolean), today = list.filter(e => e.at >= day), rows = board(book, log, now), mine = rows.filter(r => !r.teammate), open = mine.filter(r => !r.covered && !r.cancelled);
    const mins = today.filter(e => e.act && e.act !== 'muted' && e.actAt >= e.at).map(e => (e.actAt - e.at) / 60000).sort((a, b) => a - b);
    return { today: today.length, answered: today.filter(e => e.act && e.act !== 'muted').length, offers: today.filter(e => offerOf(e)).length, week: list.filter(e => e.at >= now - 7 * DAY).length,
      waiting: open.reduce((s, r) => s + r.waiting, 0), posts: open.length, asked: open.filter(r => r.n).length, quiet: open.filter(r => !r.n).length, takeDown: mine.filter(r => r.takeDown).length,
      replyMins: mins.length ? Math.round(mins[Math.floor((mins.length - 1) / 2)]) : null };
  }

  return { entry, upsert, act, prune, forLoad, carrier, ask, counter, stats, board, sameCarrier, companyDomain, KEEP_MAX, KEEP_DAYS };
})();
if (typeof module !== 'undefined') module.exports = TRP;
