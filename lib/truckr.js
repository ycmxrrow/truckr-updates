/* TRUCKR — by Collin Morrow (Fide Freight)
   Shared brain: reads a carrier's email about one of your posted loads, finds that load, and writes the reply.
   Used by the Outlook bar, the popup and the background. No network calls in here. */
const TR = (() => {
  'use strict';

  const STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AB BC MB NB NL NS ON PE QC SK'.split(' '));
  const STATE_NAMES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', ontario: 'ON', quebec: 'QC', alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB' };

  const DEFAULTS = {
    greeting: 'Hi there,',
    showDates: true, datesOn: true,          // "PU 11/17 07:00-15:00" instead of "PU 07:00-15:00"
    noTarpLine: true,          // open deck with no tarps -> "No tarps - strap n go"
    puHours: '07:00-15:00',    // used only when the load has no hours of its own
    delHours: '07:00-15:00',
    replyAll: false,           // carriers: plain Reply (only the person who asked)
    coveredText: 'This one has been covered. Thank you!'
  };

  let RULES = { skipSubject: [], skipSenders: [], accessorials: [] }; // extra rules pulled from GitHub (Check for updates)
  function setRules(r) { if (r && typeof r === 'object') RULES = Object.assign({ skipSubject: [], skipSenders: [], accessorials: [] }, r); }

  // ---------- small helpers ----------
  const txtOf = v => v == null ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.map(txtOf).filter(Boolean).join(' ') : typeof v === 'object' ? txtOf(v.comment || v.comments || v.text || v.value || v.description || v.name || v.note || Object.values(v).filter(z => typeof z === 'string').join(' ')) : '';
  const clean = s => txtOf(s).replace(/\[object Object\],?/g, ' ').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const titleCase = s => clean(s).toLowerCase().replace(/\b([a-z])/g, (m, c) => c.toUpperCase()).replace(/\b(Ft|Mt|St|Pt)\b\.?/g, '$1');
  const num = v => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return isFinite(n) && n > 0 ? n : null; };
  const money = n => '$' + Math.round(n).toLocaleString('en-US');
  const pad = n => String(n).padStart(2, '0');
  const ABBR = { ft: 'fort', mt: 'mount', st: 'saint', ste: 'sainte', pt: 'port', w: 'west', e: 'east', n: 'north', s: 'south', no: 'north', so: 'south', hts: 'heights', spgs: 'springs', jct: 'junction', ctr: 'center', vlg: 'village', twp: 'township', hbr: 'harbor', harbour: 'harbor', bch: 'beach', lk: 'lake', lks: 'lakes', cy: 'city', sta: 'station', pk: 'park', hl: 'hill', hls: 'hills', vly: 'valley', mtn: 'mountain', grv: 'grove', isl: 'island', fls: 'falls', cyn: 'canyon', crk: 'creek', pln: 'plain', plns: 'plains', spg: 'springs', spr: 'springs', bldg: '', ctry: 'country', frst: 'forest', gdns: 'gardens', jctn: 'junction' }; // DAT shortens long city names ("Benton Hbr")
  const cityKey = c => String(c || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(Boolean).map(w => ABBR[w] || w).join(' ');
  const stateKey = s => { const t = String(s || '').trim(); return t.length === 2 ? t.toUpperCase() : (STATE_NAMES[t.toLowerCase()] || t.toUpperCase()); };
  const samePlace = (a, b) => !!(a && b && cityKey(a.city) && cityKey(a.city) === cityKey(b.city) && (!a.state || !b.state || stateKey(a.state) === stateKey(b.state)));
  const placeText = p => p ? `${titleCase(p.city)}, ${stateKey(p.state)}` : '';
  const laneText = (o, d) => `${placeText(o)} → ${placeText(d)}`;
  const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const md = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[2])}/${Number(m[3])}` : ''; };

  // "0700-1500", "7:00 AM - 3:00 PM", "07:00" ... -> "07:00"
  function hhmm(t) {
    const m = String(t || '').trim().match(/^(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?m?\.?$/i);
    if (!m) return '';
    let h = Number(m[1]); const mi = Number(m[2] || 0);
    if (m[3]) { if (/p/i.test(m[3]) && h < 12) h += 12; if (/a/i.test(m[3]) && h === 12) h = 0; }
    if (h > 23 || mi > 59) return '';
    return `${pad(h)}:${pad(mi)}`;
  }
  function hoursRange(v) {
    if (!v) return '';
    const parts = String(v).split(/\s*(?:-|–|—|to)\s*/i);
    if (parts.length < 2) { const one = hhmm(parts[0]); return one ? one : ''; }
    const a = hhmm(parts[0]), b = hhmm(parts[1]);
    return a && b ? `${a}-${b}` : '';
  }
  const timeOf = iso => { const m = String(iso || '').match(/T(\d{2}):(\d{2})/); return m ? `${m[1]}:${m[2]}` : ''; };
  // a DAT time like 2026-11-17T16:00:00.000Z is noon in Pennsylvania: read it as the local day, not the UTC one
  const localDay = iso => { if (!iso) return ''; if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(String(iso))) return dayOf(iso); const d = new Date(iso); if (isNaN(d)) return dayOf(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dayOf = iso => { const m = String(iso || '').match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; };

  // find a value anywhere inside a board's load object (DAT and Truckstop nest things differently and move them around)
  function deep(obj, keyRe, test, depth = 0, seen = new Set()) {
    if (!obj || typeof obj !== 'object' || depth > 6 || seen.has(obj)) return undefined;
    seen.add(obj);
    for (const [k, v] of Object.entries(obj)) if (keyRe.test(k) && test(v)) return v;
    for (const v of Object.values(obj)) { if (v && typeof v === 'object') { const r = deep(v, keyRe, test, depth + 1, seen); if (r !== undefined) return r; } }
    return undefined;
  }
  const isNum = v => typeof v === 'number' && v > 0 || (typeof v === 'string' && /^\d[\d,.]*$/.test(v) && Number(v.replace(/,/g, '')) > 0);
  const isStr = v => typeof v === 'string' && v.trim().length > 1;

  // ---------- accessorials ----------
  const OPT_TEXT = {
    tarps: 'Tarps required', chains: 'Chains required', straps: 'Straps required', coilracks: 'Coil racks required',
    dunnage: 'Dunnage required', team: 'Team required', hazmat: 'Hazmat', oversize: 'Over-dimensional (permits)',
    sides: 'Sides required', ramps: 'Ramps required'
  };
  const NOTE_ACC = [
    [/\b(\d{1,2})\s*(?:'|ft|foot|feet)?\s*(?:drop\s+)?tarps?\b/i, m => `Tarps required (${m[1]}')`, 'tarps'],
    [/\bsmoke\s+tarps?\b/i, () => 'Smoke tarps required', 'tarps'],
    [/\blumber\s+tarps?\b/i, () => 'Lumber tarps required', 'tarps'],
    [/\btarps?\s+(?:required|needed|req'?d)\b|\bmust\s+tarp\b|\bneeds?\s+tarps?\b/i, () => 'Tarps required', 'tarps'],
    [/\bno\s+tarps?\b|\btarps?\s*(?:not\s+(?:needed|required)|:\s*no)\b/i, () => 'No tarps', 'notarps'],
    [/\bedge\s*protect(?:ors?|ion)\b|\bedge\s*guards?\b/i, () => 'Edge protectors required', 'edge'],
    [/\bcorner\s*protect(?:ors?|ion)\b/i, () => 'Corner protectors required', 'corner'],
    [/\bcoil\s*racks?\b/i, () => 'Coil racks required', 'coilracks'],
    [/\bchains?\b(?!\s*(?:not|no))/i, () => 'Chains required', 'chains'],
    [/\bdunnage\b/i, () => 'Dunnage required', 'dunnage'],
    [/\bload\s*(?:locks?|bars?)\b/i, () => 'Load locks required', 'loadlocks'],
    [/\bload\s*levell?ers?\b/i, () => 'Load levelers required', 'levelers'],
    [/\bramps?\b/i, () => 'Ramps required', 'ramps'],
    [/\btwic\b/i, () => 'TWIC card required', 'twic'],
    [/\blift\s*gate\b/i, () => 'Liftgate required', 'liftgate'],
    [/\bpallet\s*jack\b/i, () => 'Pallet jack required', 'palletjack'],
    [/\bdriver\s*assist\b/i, () => 'Driver assist', 'assist'],
    [/\bhand\s*unload\b/i, () => 'Hand unload', 'handunload'],
    [/\bhaz\s*mat\b|\bhazardous\b/i, () => 'Hazmat', 'hazmat'],
    [/\bteam\b(?!\s*(?:not|no))/i, () => 'Team required', 'team'],
    [/\bpermits?\b|\boversized?\b|\bover[\s-]*dimensional\b/i, () => 'Over-dimensional (permits)', 'oversize'],
    [/\bstraps?\b(?!\s*n)/i, () => 'Straps required', 'straps']
  ];
  const OPEN_DECK = /flat|step|hot\s*shot|hotshot|conestoga|deck|rgn|lowboy|double\s*drop|landoll|maxi/i;

  function accessorials(load) {
    const out = [], keys = new Set();
    const push = (t, k) => { if (k && keys.has(k)) return; if (out.some(x => x.toLowerCase() === t.toLowerCase())) return; if (k) keys.add(k); out.push(t); };
    const notes = [load.notes, load.special].filter(Boolean).join(' \n ');
    // remote rules first (Check for updates can add phrases without a new version)
    (RULES.accessorials || []).forEach(r => { try { if (new RegExp(r.re, 'i').test(notes)) push(r.text, r.key || r.text); } catch (e) { /* bad rule */ } });
    NOTE_ACC.forEach(([re, f, k]) => { const m = notes.match(re); if (m && !(k === 'tarps' && keys.has('notarps'))) push(f(m), k); });
    (load.options || []).forEach(k => { if (k === 'tarps' && keys.has('notarps')) return; if (OPT_TEXT[k]) push(OPT_TEXT[k], k); });
    const ORDER = ['tarp', 'no tarp', 'coil', 'chain', 'strap', 'edge', 'corner', 'dunnage', 'load lock', 'load level', 'ramp', 'side'];
    const rank = t => { const i = ORDER.findIndex(w => t.toLowerCase().startsWith(w) || t.toLowerCase().includes(' ' + w)); return i < 0 ? 99 : i; };
    out.sort((a, b) => rank(a) - rank(b));
    return { lines: out, keys };
  }

  // ---------- normalize loads from SPOTR / DAT / Truckstop into one shape ----------
  function blank() {
    return { uid: '', src: '', boards: [], customer: '', ref: '', origin: null, dest: null, picks: [], drops: [], pickupDate: '', deliveryDate: '',
      hours: { dat: null, ts: null, any: null }, weight: null, length: null, commodity: '', rate: null, equipment: '', equipmentName: '', options: [], notes: '', postedAt: '', ids: {} };
  }
  const uidOf = l => [cityKey(l.origin && l.origin.city), stateKey(l.origin && l.origin.state), cityKey(l.dest && l.dest.city), stateKey(l.dest && l.dest.state), l.pickupDate || ''].join('|');

  function fromSpotr(p, eqNames, optNames) {
    const L = p.load || {}, x = blank();
    x.src = 'spotr'; x.boards = (p.sites || []).slice(); x.ids = p.ids || {};
    x.customer = (L.sender && (L.sender.name || L.sender.email)) || p.sender || '';
    x.ref = L.ref || p.ref || '';
    x.refs = [L.ref, p.ref, L.tripId, L.loadId, p.key && /^[A-Z]?\d{5,}$/i.test(p.key) ? p.key : ''].filter(Boolean).map(String); // Quad "Q3841912" / "1181399" ...
    x.origin = L.origin; x.dest = L.dest;
    if (L.stops && (L.stops.picks || L.stops.drops)) { x.picks = (L.stops.picks || []).filter(Boolean); x.drops = (L.stops.drops || []).filter(Boolean); }
    x.pickupDate = L.pickupDate || ''; x.deliveryDate = L.deliveryDate || '';
    const d = L.dat || {}, t = L.ts || {};
    x.hours.dat = { pu: hoursRange(d.pickupHours), del: hoursRange(d.dropHours) };
    x.hours.ts = { pu: hoursRange(t.pickupStart && t.pickupEnd ? `${t.pickupStart}-${t.pickupEnd}` : t.pickupStart), del: hoursRange(t.dropStart && t.dropEnd ? `${t.dropStart}-${t.dropEnd}` : t.dropEnd) };
    x.weight = num(L.weight); x.length = num(L.length);
    x.commodity = clean(L.datCommodity || L.tsCommodity || '');
    x.rate = num(p.rate != null ? p.rate : L.rate);
    x.equipment = L.equipment || ''; x.equipmentName = p.equipment || (eqNames[L.equipment] || L.equipment || '');
    x.options = (L.options || []).slice();
    x.notes = clean(L.special || L.note || '');
    x.postedAt = p.at || '';
    x.partial = !!L.partial;
    x.uid = uidOf(x);
    return x;
  }

  function fromTruckstop(l) {
    const x = blank(); x.src = 'truckstop'; x.boards = ['truckstop'];
    const stops = (l.loadStops || l.stops || []).slice().sort((a, b) => (a.eventSeqNumber || a.sequence || 0) - (b.eventSeqNumber || b.sequence || 0));
    const loc = s => { const c = (s && (s.location || s)) || {}; return c.city ? { city: c.city, state: c.state || c.stateCode || c.stateProv || '' } : null; };
    const isPick = s => /pick|origin|^1$/i.test(String(s.type || s.stopType || s.loadStopType || ''));
    const picks = stops.filter(isPick), drops = stops.filter(s => !isPick(s));
    const first = picks[0] || stops[0], last = drops[drops.length - 1] || stops[stops.length - 1];
    x.origin = loc(first); x.dest = loc(last);
    if (stops.length > 2) { x.picks = (picks.length ? picks : [first]).map(loc).filter(Boolean); x.drops = (drops.length ? drops : [last]).map(loc).filter(Boolean); }
    const e = s => s && (s.earlyDateTime || s.EarlyDateTime || s.earlyDate || ''), lt = s => s && (s.lateDateTime || s.LateDateTime || s.lateDate || '');
    x.pickupDate = dayOf(e(first)); x.deliveryDate = dayOf(e(last)) || dayOf(lt(last));
    const rng = s => { let a = timeOf(e(s)), b = timeOf(lt(s)); if (a === '00:00') a = ''; if (b === '00:00' || b === '23:59') b = ''; return a && b && a !== b ? `${a}-${b}` : (a || ''); }; // 00:00 = Truckstop's "no time given"
    x.hours.ts = { pu: rng(first), del: rng(last) };
    x.weight = num((l.dimensional && l.dimensional.weight) || deep(l, /^weight$/i, isNum));
    x.length = num((l.dimensional && l.dimensional.length) || deep(l, /^length$/i, isNum));
    const ra = l.rateAttributes || {};
    x.rate = num((ra.postedAllInRate && (ra.postedAllInRate.amount || ra.postedAllInRate)) || deep(l, /postedAllInRate|allInRate|postedRate/i, v => isNum(v) || (v && isNum(v.amount)))) ;
    if (!x.rate) { const v = deep(l, /postedAllInRate|allInRate/i, v => v && typeof v === 'object' && isNum(v.amount)); if (v) x.rate = num(v.amount); }
    const com = l.commodity || deep(l, /commodity/i, v => isStr(v) || (v && isStr(v.description)));
    x.commodity = clean(typeof com === 'string' ? com : (com && (com.description || com.name)) || '');
    x.notes = clean(l.specialInformation || l.specialInfo || deep(l, /special/i, isStr) || '');
    const eqd = deep(l, /equipment.*(description|name)$|^equipmentType$/i, isStr);
    x.equipmentName = clean(eqd || ''); x.equipment = /van/i.test(x.equipmentName) ? 'van' : /hot/i.test(x.equipmentName) ? 'hotshot' : /step/i.test(x.equipmentName) ? 'stepdeck' : /flat/i.test(x.equipmentName) ? 'flatbed' : '';
    const opts = deep(l, /equipmentOptions|loadOptions|options/i, v => Array.isArray(v) && v.length);
    if (opts) x.optionText = opts.map(o => typeof o === 'string' ? o : (o.description || o.name || '')).filter(Boolean).join(', ');
    x.ids = { truckstop: l.loadId || l.id || '' };
    x.fromLive = true;
    if (l.__mine === false) x.teammate = true; // on the shared Truckstop account, posted by someone else
    x.ref = l.loadNumber || l.referenceNumber || '';
    x.refs = [l.loadNumber, l.referenceNumber].filter(Boolean).map(String);
    x.postedAt = l.createDateTime ? l.createDateTime + 'Z' : '';
    { const u = l.updateDateTime || l.modifiedDateTime || l.lastModifiedDateTime || ''; x.updatedAt = u ? (/Z|[+-]\d\d:?\d\d$/.test(u) ? u : u + 'Z') : x.postedAt; }
    x.uid = uidOf(x);
    return x.origin && x.dest ? x : null;
  }

  function fromDat(it) {
    const x = blank(); x.src = 'dat'; x.boards = ['dat'];
    const src = Object.assign({}, it, it.full ? { full: it.full } : {});
    let o = null, d = null;
    (function walk(v, depth) { if (!v || typeof v !== 'object' || depth > 5 || (o && d)) return; if (v.origin && v.destination && (v.origin.city || (v.origin.place && v.origin.place.city))) { o = v.origin.place || v.origin; d = v.destination.place || v.destination; return; } Object.values(v).forEach(z => walk(z, depth + 1)); })(src, 0);
    if (!o || !d) return null;
    x.origin = { city: o.city, state: o.stateProv || o.state || '' }; x.dest = { city: d.city, state: d.stateProv || d.state || '' };
    // DAT's dates and hours live on the stops (waypoints), never on 'exposure' (that's when the POST went up, not the pickup):
    //  list item: waypoints.origin / waypoints.destination  ·  full shipment: routeSegments[].waypoints[] { type: PICKUP | DROPOFF, exposedAddress }
    const wps = [];
    (function walk(v, depth) {
      if (!v || typeof v !== 'object' || depth > 6) return;
      if (v.waypoints) {
        const w = v.waypoints;
        if (Array.isArray(w)) w.forEach(p => wps.push({ type: /drop|deliver|dest/i.test(p.type || p.stopType || '') ? 'del' : 'pu', a: (p.exposedAddress || p.address || p).appointment || p.appointment || {} }));
        else { if (w.origin) wps.push({ type: 'pu', a: w.origin.appointment || {} }); if (w.destination) wps.push({ type: 'del', a: w.destination.appointment || {} }); }
      }
      Object.entries(v).forEach(([k, z]) => { if (k !== 'waypoints' && k !== 'exposure') walk(z, depth + 1); });
    })(src, 0);
    const puA = (wps.find(w => w.type === 'pu' && w.a.startWhen) || wps.find(w => w.type === 'pu') || {}).a || {};
    const delA = (wps.slice().reverse().find(w => w.type === 'del' && w.a.startWhen) || wps.slice().reverse().find(w => w.type === 'del') || {}).a || {};
    x.pickupDate = localDay(puA.startWhen);
    x.deliveryDate = localDay(delA.startWhen); // DAT usually has no drop date: SPOTR / Salesforce fill it in, else it's estimated
    x.hours.dat = { pu: hoursRange(puA.deliveryHours || '') || '', del: hoursRange(delA.deliveryHours || '') || '' };
    x.weight = num(deep(src, /weight/i, isNum)); x.length = num(deep(src, /length/i, isNum));
    { const mv = deep(src, /tripLength|tripMiles|^miles$|distance/i, v => isNum(v) || (v && typeof v === 'object' && isNum(v.miles))); x.miles = num(mv && typeof mv === 'object' ? mv.miles : mv); }
    const rate = deep(src, /rateUsd|^rate$|amount|allIn/i, v => isNum(v) || (v && typeof v === 'object' && isNum(v.rateUsd || v.amount)));
    x.rate = num(rate && typeof rate === 'object' ? (rate.rateUsd || rate.amount) : rate);
    // DAT keeps the commodity as { details: 'Printed Materials' } (the way SPOTR posts it), sometimes as plain text
    { const cv = deep(src, /commodity/i, v => isStr(v) || (v && typeof v === 'object' && isStr(v.details || v.description || v.name || v.commodity))); x.commodity = clean(cv && typeof cv === 'object' ? (cv.details || cv.description || cv.name || cv.commodity) : (cv || '')); }
    const com = deep(src, /^comments?$|comment1|comment2/i, v => isStr(v) || (Array.isArray(v) && v.length));
    // DAT sends comments as a list of objects ({ comment: '…' }), not text: pull the words out of each one
    const words = v => v == null ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.map(words).filter(Boolean).join(' ') : typeof v === 'object' ? words(v.comment || v.comments || v.text || v.value || v.description || v.note || Object.values(v).filter(z => typeof z === 'string').join(' ')) : '';
    x.notes = Array.isArray(com) ? com.map(c => clean(words(c))).filter(Boolean).join(' · ') : clean(words(com));
    x.equipmentName = clean(deep(src, /equipmentType|equipment$/i, isStr) || '');
    x.equipment = /^v|van/i.test(x.equipmentName) ? 'van' : /hs|hot/i.test(x.equipmentName) ? 'hotshot' : /^sd|step/i.test(x.equipmentName) ? 'stepdeck' : /^f|flat/i.test(x.equipmentName) ? 'flatbed' : '';
    x.fromLive = true;
    x.ids = { dat: (it.postingId || '') + (it.shipmentId ? '@' + it.shipmentId : '') };
    x.ref = deep(src, /referenceId|reference/i, isStr) || '';
    x.refs = x.ref ? [String(x.ref)] : [];
    x.postedAt = (it.history && it.history.created && it.history.created.when) || '';
    { const h = it.history || {}; x.updatedAt = (h.updated && h.updated.when) || (h.serviced && h.serviced.when) || (h.modified && h.modified.when) || x.postedAt; }
    x.uid = uidOf(x);
    return x;
  }

  // two records of one load. The LIVE board post is what carriers are looking at, so when you edit a post on DAT / Truckstop
  // its weight, length, rate, commodity, dates and hours replace what SPOTR / Salesforce had saved. Details only ever move
  // between records of the same pickup day (never from another shipment on the same lane).
  const POSTED = ['weight', 'length', 'rate', 'commodity', 'equipment', 'equipmentName', 'notes', 'optionText'];
  const isBoard = l => l && (l.src === 'dat' || l.src === 'truckstop');
  // the same board post: DAT ids are "postingId@shipmentId" (SPOTR keeps one of them), Truckstop is the load id
  const idParts = v => String(v || '').split('@').filter(Boolean);
  const sameId = (a, b) => ['dat', 'truckstop'].some(k => { const p = idParts(a.ids && a.ids[k]), q = idParts(b.ids && b.ids[k]); return p.some(x => q.includes(x)); });
  const sameDay = (a, b) => !!a.pickupDate && a.pickupDate === b.pickupDate;
  function merge(a, b) {
    a.boards = [...new Set([...a.boards, ...b.boards])];
    a.ids = Object.assign({}, b.ids, a.ids);
    const dayOk = sameDay(a, b) || sameId(a, b);
    const liveWins = isBoard(b) && !a.fromLive; // first live post seen for a saved record: its values are the current ones
    if (liveWins) {
      POSTED.forEach(k => { if (b[k]) a[k] = b[k]; });
      if (b.pickupDate) a.pickupDate = b.pickupDate;
      if (b.deliveryDate) a.deliveryDate = b.deliveryDate;
      ['dat', 'ts'].forEach(k => { if (b.hours[k] && (b.hours[k].pu || b.hours[k].del)) a.hours[k] = b.hours[k]; });
      if (b.updatedAt) a.updatedAt = b.updatedAt;
      // the same post (same DAT / Truckstop id) moved to another pickup or delivery: the board's lane is the current one
      if (sameId(a, b)) {
        if (b.origin && !samePlace(a.origin, b.origin) && !(a.picks || []).some(p => samePlace(p, b.origin))) { a.origin = b.origin; a.picks = []; }
        if (b.dest && !sameDest(a, b)) { a.dest = b.dest; a.drops = []; }
        if (b.miles) a.miles = b.miles;
      }
      a.fromLive = true;
    } else if (dayOk) {
      POSTED.concat(['deliveryDate', 'ref']).forEach(k => { if (!a[k] && b[k]) a[k] = b[k]; });
      ['dat', 'ts'].forEach(k => { if (!(a.hours[k] && a.hours[k].pu) && b.hours[k] && b.hours[k].pu) a.hours[k] = b.hours[k]; });
      if (isBoard(b)) { a.fromLive = true; if (b.updatedAt && (!a.updatedAt || b.updatedAt > a.updatedAt)) a.updatedAt = b.updatedAt; }
    }
    if (!a.ref && b.ref) a.ref = b.ref;
    a.refs = [...new Set([].concat(a.refs || [], b.refs || []))];
    if ((a.picks.length + a.drops.length) < (b.picks.length + b.drops.length)) { a.picks = b.picks; a.drops = b.drops; a.origin = b.origin; a.dest = b.dest; }
    a.live = true;
    return a;
  }
  // same lane AND same pickup day (DAT and SPOTR dates now agree exactly; Truckstop can read a day off, so it gets one day of slack)
  // a multi-drop load is posted to each board under ONE of its drops (Truckstop: Oroville → Hayward, DAT: Oroville → Chino):
  // a post whose delivery is any drop of a multi-stop record (same pickup, same day) is that load
  const inDrops = (rec, place) => (rec.drops || []).some(d => samePlace(d, place));
  const sameDest = (a, b) => samePlace(a.dest, b.dest) || inDrops(a, b.dest) || inDrops(b, a.dest);
  const near = (a, b) => samePlace(a.origin, b.origin) && sameDest(a, b) && (!a.pickupDate === !b.pickupDate) && (!a.pickupDate || Math.abs(new Date(a.pickupDate) - new Date(b.pickupDate)) <= ((a.boards || []).concat(b.boards || []).includes('truckstop') && a.src !== b.src ? 864e5 : 0));

  // ---------- Salesforce (Revenova TMS rtms__Load__c): the loads you build ----------
  const SF_COVERED = /^(dispatched|in transit|at pickup|at delivery|loaded|delivered|completed|invoiced|paid|closed)$/i;
  const SF_DEAD = /^(cancel+ed|void|deleted|declined)$/i;
  function fromSalesforce(r, host) {
    const x = blank(); x.src = 'salesforce'; x.boards = [];
    const stops = ((r.rtms__Stops__r && r.rtms__Stops__r.records) || []).slice().sort((a, b) => (a.rtms__Number__c || 0) - (b.rtms__Number__c || 0));
    const place = st => { const v = String(st.rtms__City_Index__c || '').split(','); return v[0] ? { city: titleCase(v[0]), state: stateKey((v[1] || st.rtms__State_Index__c || '').trim()) } : null; };
    const picks = stops.filter(st => st.rtms__Is_Pickup__c), drops = stops.filter(st => !st.rtms__Is_Pickup__c);
    x.origin = (picks[0] && place(picks[0])) || (r.Origin_City__c ? { city: titleCase(r.Origin_City__c), state: stateKey(r.Origin_State__c) } : null);
    x.dest = (drops.length && place(drops[drops.length - 1])) || (r.Destination_City__c ? { city: titleCase(r.Destination_City__c), state: stateKey(r.Destination_State__c) } : null);
    if (stops.length > 2) { x.picks = picks.map(place).filter(Boolean); x.drops = drops.map(place).filter(Boolean); }
    x.pickupDate = r.rtms__Expected_Ship_Date2__c || (picks[0] && picks[0].rtms__Expected_Date__c) || '';
    x.deliveryDate = r.rtms__Expected_Delivery_Date2__c || (drops.length && drops[drops.length - 1].rtms__Expected_Date__c) || '';
    const hrs = st => st ? (hoursRange(st.rtms__Appointment_Time__c) || hoursRange(st.rtms__Shipping_Receiving_Hours__c)) : '';
    const h = { pu: hrs(picks[0]), del: hrs(drops[drops.length - 1]) };
    x.hours = { dat: h, ts: h, any: h };
    x.weight = num(r.rtms__Total_Weight__c);
    x.length = num(r.Length__c) || num(r.rtms__Linear_Feet__c);
    // "Steel Beams, 4743 lbs\nSteel Beams, 665 lbs" / "20   ABRASIVE GRINDING WHEELS, 30060 lbs" -> "Steel Beams" / "Abrasive Grinding Wheels"
    const coms = [...new Set(String(r.rtms__Cargo_Summary__c || '').split('\n').map(l => clean(l.replace(/,\s*[\d,.]+\s*lbs?\b.*$/i, '').replace(/^\d+\s+/, '').replace(/\([^)]*\)/g, ''))).filter(Boolean))];
    const empty = /\bempty\b/i.test(r.rtms__Load_Posting_Description__c || '');
    x.commodity = coms.map(c => { const k = c.match(/^(\d{2})\s*'?\s*(HC|HQ|GP|DV|ST|RF|OT|FR)$/i); if (k) return `${empty ? 'Empty ' : ''}${k[1]}' ${/hc|hq/i.test(k[2]) ? 'High Cube ' : ''}Container`; return c === c.toUpperCase() && c.length > 4 ? titleCase(c) : c; }).join(', ');
    x.rate = num(r.rtms__Offer_Rate__c);
    x.equipmentName = clean(r.Equipment_Type_Read_Only__c || '');
    const e = x.equipmentName.toLowerCase();
    x.equipment = /van/.test(e) && !/sprinter/.test(e) ? 'van' : /sprinter/.test(e) ? 'sprinter' : /hot/.test(e) ? 'hotshot' : /step/.test(e) ? 'stepdeck' : /reefer/.test(e) ? 'reefer' : /box|straight/.test(e) ? 'boxtruck' : /flat|conestoga/.test(e) ? 'flatbed' : '';
    x.options = [].concat(/tarp/.test(e) ? ['tarps'] : [], r.rtms__Team__c ? ['team'] : [], r.rtms__Hazardous_Materials__c ? ['hazmat'] : [], r.OD__c ? ['oversize'] : []);
    x.notes = clean(r.rtms__Load_Posting_Description__c || ''); // the carrier-facing posting text (never the rate-con instructions)
    x.customer = (r.rtms__Customer__r && r.rtms__Customer__r.Name) || '';
    x.ref = r.Name;
    x.refs = [r.Name, r.rtms__PO_Number__c, r.rtms__Customer_Reference__c].filter(Boolean).map(String);
    x.partial = !!r.Partial_Load__c;
    x.postedAt = r.LastModifiedDate || '';
    x.sf = { id: r.Id, name: r.Name, status: r.rtms__Load_Status__c || '', url: host ? `https://${host}/lightning/r/rtms__Load__c/${r.Id}/view` : '', offer: num(r.rtms__Offer_Rate__c), max: num(r.rtms__Max_Pay_Amount__c), customer: x.customer, stops: stops.length };
    x.covered = SF_COVERED.test(x.sf.status); x.cancelled = SF_DEAD.test(x.sf.status);
    x.uid = uidOf(x);
    return x.origin && x.dest ? x : null;
  }
  // the same freight? origin matches, and the delivery matches the other's delivery or one of its drops (a post can show only the first drop)
  function sfSame(a, s) {
    if (!samePlace(a.origin, s.origin) && !(s.picks || []).some(p => samePlace(a.origin, p))) return false;
    const aDrops = [a.dest].concat(a.drops || []), sDrops = [s.dest].concat(s.drops || []);
    if (!aDrops.some(d => sDrops.some(e => samePlace(d, e)))) return false;
    return !a.pickupDate || !s.pickupDate || Math.abs(new Date(a.pickupDate) - new Date(s.pickupDate)) <= 3 * 864e5;
  }
  // what differs between what carriers saw (the post) and Salesforce
  function sfCheck(a, s) {
    const out = [];
    if (a.weight && s.weight && Math.abs(a.weight - s.weight) > Math.max(50, s.weight * 0.02)) out.push({ k: 'weight', post: Math.round(a.weight).toLocaleString('en-US') + ' lbs', sf: Math.round(s.weight).toLocaleString('en-US') + ' lbs' });
    if (a.rate && s.rate && Math.abs(a.rate - s.rate) >= 1) out.push({ k: 'rate', post: money(a.rate), sf: money(s.rate) });
    if (a.pickupDate && s.pickupDate && a.pickupDate !== s.pickupDate) out.push({ k: 'pickup date', post: md(a.pickupDate), sf: md(s.pickupDate) });
    const stopsA = (a.picks.length + a.drops.length) || 2, stopsS = (s.picks.length + s.drops.length) || 2;
    if (stopsS > stopsA) out.push({ k: 'stops', post: `${stopsA} stops`, sf: `${stopsS} stops (${[].concat(s.picks, s.drops).map(placeText).join(' / ')})` });
    if (a.length && s.length && Math.abs(a.length - s.length) >= 1) out.push({ k: 'length', post: Math.round(a.length) + "'", sf: Math.round(s.length) + "'" });
    const flat = e => /^(flatbed|stepdeck|flatstep|conestoga)$/.test(e);
    if (a.equipment && s.equipment && a.equipment !== s.equipment && !(flat(a.equipment) && flat(s.equipment))) out.push({ k: 'equipment', post: a.equipmentName || a.equipment, sf: s.equipmentName || s.equipment });
    const ha = (a.hours.dat && a.hours.dat.pu) || (a.hours.ts && a.hours.ts.pu), hs = s.hours.any && s.hours.any.pu;
    if (ha && hs && ha !== hs) out.push({ k: 'PU hours', post: ha, sf: hs });
    if (s.covered) out.push({ k: 'status', post: 'still posted', sf: s.sf.status });
    if (s.cancelled) out.push({ k: 'status', post: 'still posted', sf: 'Cancelled' });
    return out;
  }
  function attachSf(a, s) {
    // a covered / cancelled Salesforce load only closes a post that IS that load: same pickup day and weight, and the post went up
    // before the load was covered / cancelled. A new post (a new quote on the same lane) after that is a new load: still open.
    if (s.covered || s.cancelled) {
      const wClose = !a.weight || !s.weight || Math.abs(a.weight - s.weight) <= Math.max(50, Math.max(a.weight, s.weight) * 0.02);
      const postedAfter = a.postedAt && s.postedAt && new Date(a.postedAt).getTime() > new Date(s.postedAt).getTime();
      if (!sameDay(a, s) || !wClose || postedAfter) { a.sfPast = a.sfPast || { name: s.sf.name, status: s.sf.status, url: s.sf.url }; return false; }
    }
    a.sf = s.sf; a.covered = s.covered; a.cancelled = s.cancelled; a.sfLoad = s;
    a.checks = sfCheck(a, s);
    // gaps on the post are filled from Salesforce; Salesforce's full stop list wins (carriers need every drop)
    // a Salesforce load a few days off is only shown as a check on the bar — its weight / commodity are never copied onto this post
    if (!sameDay(a, s)) { a.sfLoose = true; return; }
    ['weight', 'length', 'commodity', 'rate', 'equipment', 'equipmentName', 'deliveryDate', 'customer'].forEach(k => { if (!a[k] && s[k]) a[k] = s[k]; });
    if (!(a.hours.dat && a.hours.dat.pu) && !(a.hours.ts && a.hours.ts.pu)) a.hours = s.hours;
    if ((s.picks.length + s.drops.length) > (a.picks.length + a.drops.length)) { a.picks = s.picks; a.drops = s.drops; if (!a.origin) a.origin = s.origin; }
    return true;
  }
  // use Salesforce's values for everything (button on the bar when they differ)
  function useSf(a) { const s = a.sfLoad; if (!s) return a; return Object.assign({}, a, { weight: s.weight || a.weight, length: s.length || a.length, commodity: s.commodity || a.commodity, rate: s.rate || a.rate, pickupDate: s.pickupDate || a.pickupDate, deliveryDate: s.deliveryDate || a.deliveryDate, hours: s.hours, picks: s.picks, drops: s.drops, equipment: s.equipment || a.equipment, equipmentName: s.equipmentName || a.equipmentName, options: [...new Set([].concat(a.options || [], s.options || []))], checks: [] }); }

  // SPOTR's answer + your own saved loads/edits -> the load book TRUCKR answers from
  function buildBook(resp, store) {
    const eqNames = {}, optNames = {};
    ((resp && resp.equipment) || []).forEach(e => { eqNames[e.key] = e.name; });
    ((resp && resp.options) || []).forEach(o => { optNames[o.key] = o.name; });
    const book = [];
    // SPOTR posts: newest first; a load re-posted after an update replaces the older record of the same load
    ((resp && resp.posts) || []).filter(p => !p.twin).forEach(p => { const x = fromSpotr(p, eqNames, optNames); if (!x.origin || !x.dest) return;
      // the same uid = the same load re-posted (newest kept) only when it's the same freight; a second load on that lane and day is its own load
      const twin = book.find(b => b.uid === x.uid || b.uid.split('#')[0] === x.uid);
      if (!twin) { book.push(x); return; }
      const sameFreight = (!twin.weight || !x.weight || Math.abs(twin.weight - x.weight) <= Math.max(50, twin.weight * 0.02)) && (!twin.ref || !x.ref || twin.ref === x.ref);
      if (!sameFreight) { x.uid = x.uid + '#' + Math.round(x.weight || 0); if (!book.some(b => b.uid === x.uid)) book.push(x); } });
    const live = (resp && resp.live) || {};
    const liveOk = { dat: !!(live.dat && live.dat.ok), truckstop: !!(live.truckstop && live.truckstop.ok) };
    const add = x => { if (!x) return; const byId = book.find(b => b.src !== x.src && !isBoard(b) && sameId(b, x)); if (byId) { merge(byId, x); return; } const dd = b => (b.pickupDate && x.pickupDate) ? Math.abs(new Date(b.pickupDate) - new Date(x.pickupDate)) : 1e12; const site = x.src === 'truckstop' ? 'truckstop' : 'dat';
      const wOk = b => !b.weight || !x.weight || Math.abs(b.weight - x.weight) <= Math.max(50, Math.max(b.weight, x.weight) * 0.02);
      // a record already matched to ANOTHER post on this board, or with a different weight, is a different load on the same lane
      const hit = book.filter(b => near(b, x) && !(b.boards.includes(x.boards[0]) && b.live && b.src === x.src) && !(b.ids && b.ids[site] && x.ids[site] && !sameId(b, x))).sort((p, q) => (wOk(q) - wOk(p)) || (dd(p) - dd(q)))[0]; /* the one with the same weight first (an edited weight still finds its load) */ /* same lane: the post with the same pickup day first */ if (hit) merge(hit, x); else { x.live = true; book.push(x); } };
    if (liveOk.truckstop) (live.truckstop.loads || []).forEach(l => { try { add(fromTruckstop(l)); } catch (e) { /* skip odd item */ } });
    if (liveOk.dat) (live.dat.loads || []).forEach(l => { try { add(fromDat(l)); } catch (e) { /* skip odd item */ } });
    // when both boards answered, a SPOTR record that's on neither board any more has been taken down
    // a SPOTR record missing from every board it went to (and that board answered with your other posts) has been taken down
    const liveN = { dat: liveOk.dat ? (live.dat.loads || []).length : 0, truckstop: liveOk.truckstop ? (live.truckstop.loads || []).length : 0 };
    book.forEach(b => { if (b.src === 'spotr' && !b.live && b.boards.length && b.boards.every(s => liveOk[s] && liveN[s] > 0)) b.down = true; });
    // Salesforce: verify each post against the load you built, and add Salesforce loads that aren't on the boards / in SPOTR
    const sfr = resp && resp.salesforce;
    if (sfr && sfr.ok) {
      (sfr.loads || []).map(r => { try { return fromSalesforce(r, sfr.host); } catch (e) { return null; } }).filter(Boolean).sort((p, q) => (p.covered || p.cancelled ? 1 : 0) - (q.covered || q.cancelled ? 1 : 0)).forEach(s => { // open Salesforce loads first
        const hits = book.filter(b => !b.sf && sfSame(b, s));
        const exact = hits.filter(b => sameDay(b, s));
        if (hits.length) (exact.length ? exact : hits).forEach(b => attachSf(b, s));
        else if (!s.cancelled && (!s.covered || Date.now() - new Date(s.pickupDate || 0) < 2 * 864e5)) book.push(s);
      });
    }
    // teammates' Salesforce loads: only to verify a post that none of your own loads matched (never added on their own)
    const sft = resp && resp.salesforceTeam;
    if (sft && sft.ok) (sft.loads || []).map(r => { try { return fromSalesforce(r, sft.host); } catch (e) { return null; } }).filter(Boolean).forEach(s => {
      s.sf.by = (r => r && r.Name)((sft.loads.find(r => r.Id === s.sf.id) || {}).CreatedBy) || '';
      book.filter(b => !b.sf && b.src !== 'salesforce' && sfSame(b, s)).forEach(b => attachSf(b, s));
    });
    // your own loads (saved from the bar) and your edits
    const st = store || {};
    Object.values(st.manual || {}).forEach(m => { const x = Object.assign(blank(), m, { src: 'manual' }); x.uid = uidOf(x); if (!book.some(b => b.uid === x.uid)) book.push(x); });
    Object.entries(st.edits || {}).forEach(([uid, e]) => { const b = book.find(x => x.uid === uid); if (!b) return; if (b.updatedAt && e.at && new Date(b.updatedAt).getTime() > e.at) return; const v = Object.assign({}, e); delete v.at; Object.assign(b, v, { edited: true }); });
    return smartDedupe(book.filter(b => !b.down || Date.now() - new Date(b.postedAt || 0) < 3 * 864e5));
  }

  // ---------- Smart Thinking: the same load seen more than once is ONE load ----------
  // The same freight shows up several times: posted twice on DAT, on DAT + Truckstop, in SPOTR, built in Salesforce,
  // or saved by you. Same lane + same pickup day + same kind of truck + same weight/length = one load; its copies
  // are folded into it (boards, ids, details) and counted, so the list and the reply never repeat a load.
  const SRC_RANK = { spotr: 4, salesforce: 3, manual: 2, dat: 1, truckstop: 1 };
  const eqClass = l => { const e = String(l.equipment || l.equipmentName || '').toLowerCase(); return /flat|^f|step|^sd|hot|^hs|conestoga/.test(e) ? 'open' : /reefer|^r/.test(e) ? 'reefer' : /box|^sb|straight|sprinter/.test(e) ? 'box' : /van|^v/.test(e) ? 'van' : ''; };
  const close = (a, b, tol) => !a || !b || Math.abs(a - b) <= Math.max(tol, Math.max(a, b) * 0.02);
  function sameLoad(a, b) {
    if (!samePlace(a.origin, b.origin) || !sameDest(a, b)) return false;
    const viaDrop = !samePlace(a.dest, b.dest); // one copy shows only one drop of the multi-stop load
    if ((a.pickupDate || '') !== (b.pickupDate || '')) return false; // same pickup day, both known (or both blank)
    const ea = eqClass(a), eb = eqClass(b); if (ea && eb && ea !== eb) return false;
    if (!close(a.weight, b.weight, 50) || !close(a.length, b.length, 1)) return false;
    if (!viaDrop && (a.picks.length + a.drops.length > 2 || b.picks.length + b.drops.length > 2) && (a.picks.length !== b.picks.length || a.drops.length !== b.drops.length)) return false;
    if (!!a.covered !== !!b.covered || !!a.cancelled !== !!b.cancelled) return false;
    return true;
  }
  function smartDedupe(book) {
    const out = [];
    book.slice().sort((p, q) => (SRC_RANK[q.src] || 0) - (SRC_RANK[p.src] || 0)).forEach(l => {
      const keep = out.find(k => sameLoad(k, l));
      if (!keep) { l.copies = 1; out.push(l); return; }
      merge(keep, l);
      if (!keep.sf && l.sf) { keep.sf = l.sf; keep.sfLoad = l.sfLoad; keep.checks = l.checks; }
      ['dat', 'ts'].forEach(k => { if (!(keep.hours[k] && keep.hours[k].del) && l.hours[k] && l.hours[k].del) keep.hours[k] = Object.assign({}, keep.hours[k], { del: l.hours[k].del }); });
      keep.copies = (keep.copies || 1) + 1;
      // two posts of it on the SAME board = you put up more than one truck of it (or posted it twice)
      if (l.src === keep.src || (l.boards || []).some(b => (keep.seenBoards || keep.boards || []).includes(b) && l.live && (l.src === 'dat' || l.src === 'truckstop'))) keep.sameBoardTwice = true;
      keep.seenBoards = [...new Set([...(keep.seenBoards || keep.boards || []), ...(l.boards || [])])];
    });
    return out;
  }

  // ---------- reading the carrier's email ----------
  const STOP_WORDS = new Set('good morning afternoon evening looking interested inquiring asking checking regarding hey thanks thank have got see saw do you we i my can still any ready loaded load loads from to inquiry about re fw fwd the a mi miles for on available truck trucks pick up drop off origin destination lane need needs details detail hello hi is this still please info more rate and by at of in your posted dat truckstop via'.split(' '));
  const CS_RE = /([A-Za-z][A-Za-z.'’-]*(?:[ \t]+[A-Za-z][A-Za-z.'’-]*){0,3})(?:[ \t]*,[ \t]*([A-Za-z]{2})|[ \t]+([A-Z]{2}))(?![A-Za-z])/g;
  function cityStates(line) {
    const out = []; let m; CS_RE.lastIndex = 0;
    while ((m = CS_RE.exec(line))) {
      const st = (m[2] || m[3] || '').toUpperCase();
      if (!STATES.has(st)) continue;
      const words = m[1].split(/\s+/);
      while (words.length && STOP_WORDS.has(words[0].toLowerCase().replace(/[^a-z]/g, ''))) words.shift();
      if (!words.length || STOP_WORDS.has(words[words.length - 1].toLowerCase())) continue;
      if (words.length === 1 && words[0].length < 2) continue;
      if (/^(mc|dot|usdot|ph|fx|cell|main|direct|ext)$/i.test(words[0])) continue;
      out.push({ city: titleCase(words.join(' ')), state: st, at: m.index + m[0].indexOf(words[0]) });
    }
    return out;
  }

  function newPart(body) {
    let t = String(body || '').replace(/\r/g, '');
    // stop at the quoted thread / forwarded header / the external-sender banner
    const cut = t.search(/\n\s*On .{4,120}?wrote:|\n-{2,}\s*Original Message|\n_{5,}\s*\nFrom:|\nFrom:\s.*\n(?:Sent|Date):|\nCAUTION: This email originated/i);
    if (cut > 0) t = t.slice(0, cut);
    return t.trim();
  }

  function parseDate(s, now) {
    const base = now || new Date();
    let m = String(s || '').match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    let mo, da;
    if (m) { mo = Number(m[1]); da = Number(m[2]); }
    else { m = String(s || '').match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i); if (m) { mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[1].toLowerCase()) / 3 + 1; da = Number(m[2]); } }
    if (!mo) {
      const w = String(s || '').match(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|n|sday|nesday|rsday|urday)?\b/i);
      if (w) { const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w[1].toLowerCase()); const d = new Date(base.getFullYear(), base.getMonth(), base.getDate()); d.setDate(d.getDate() + ((want - d.getDay() + 7) % 7)); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    }
    if (!mo || mo > 12 || !da || da > 31) return '';
    let y = base.getFullYear(); const d = new Date(y, mo - 1, da);
    if (d - base > 200 * 864e5) y--; else if (base - d > 200 * 864e5) y++;
    return `${y}-${pad(mo)}-${pad(da)}`;
  }

  const SKIP_SUBJECT = /\b(truck\s*list|available\s+trucks?|capacity\s+list|accepted\s+by|rate\s*con|confirmation|invoice|pod\b|bol\b|tracking|check\s*call|onboard|packet|rfq|rfp|request\s+for\s+bids?|quote\s+request|delivered|unload(?:ed)?\b|empty\s+at)\b|\bload[\s-]*#?\s*\d{5,}\b/i;
  const SKIP_SENDER = /@(fidefreight\.com|highway\.com|.*salesforce\.com|.*dat\.com|.*truckstop\.com|t-insight\.com)$|^(no-?reply|noreply|donotreply|notifications?)@/i;

  const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|icloud|me|mac|outlook|hotmail|live|msn|aol|comcast|att|sbcglobal|bellsouth|verizon|protonmail|proton|gmx|mail|zoho|yandex)\.[a-z.]+$/i;
  function detectSource(subject, text) {
    const all = subject + '\n' + text;
    if (/truckstop/i.test(all)) return 'truckstop';
    if (/posted on dat|load-details-email-template|\bDAT\s*(?:one|board|load)?\b/.test(all)) return 'dat';
    if (/loadlink/i.test(all)) return 'loadlink';
    if (/123\s*loadboard/i.test(all)) return '123loadboard';
    // DAT One's "email the poster" subject: "Winchester, VA to Mechanicsville, VA for 11/17"
    if (/,\s*[A-Z]{2}\s+to\s+.+,\s*[A-Z]{2}\s+for\s+\d{1,2}\/\d{1,2}/.test(subject)) return 'dat';
    if (/^Pick Up:/m.test(text) && /Trip Miles:/i.test(text)) return 'dat';
    return '';
  }
  function equipmentHint(s) {
    const m = s.match(/\bequipment\s*:\s*([A-Za-z ]{1,20})/i);
    const t = (m ? m[1] : s);
    if (m) { const c = m[1].trim().toUpperCase(); if (/^(F|FD|FLAT)/.test(c)) return 'flatbed'; if (/^(V|VAN)/.test(c)) return 'van'; if (/^R/.test(c)) return 'reefer'; if (/^(SD|STEP)/.test(c)) return 'stepdeck'; if (/^HS|HOT/.test(c)) return 'hotshot'; }
    if (/\bhot\s*shot\b/i.test(t)) return 'hotshot';
    if (/\bstep\s*deck\b/i.test(t)) return 'stepdeck';
    if (/\bflat\s*bed\b|\bconestoga\b/i.test(t)) return 'flatbed';
    if (/\breefer\b/i.test(t)) return 'reefer';
    if (/\bdry\s*van\b|\b53'?\s*(?:ft)?\s*(?:dry\s*)?van\b|\btandem trailer\b/i.test(t)) return 'van';
    if (/\bbox\s*truck\b|\bstraight\s*truck\b/i.test(t)) return 'boxtruck';
    if (/\bsprinter\b|\bcargo\s*van\b/i.test(t)) return 'sprinter';
    return '';
  }

  // subject + body of the open email -> what the carrier is asking about
  function parseInquiry(mail, store, now) {
    const subject = clean(mail.subject || '').replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, '');
    const from = (mail.from && mail.from.email || '').toLowerCase();
    const full = String(mail.body || '');
    const text = newPart(full);
    const res = { subject, from, fromName: (mail.from && mail.from.name) || '', source: '', lane: null, stops: [], date: '', mc: '', dot: '', offer: null, postedRate: null, equipment: '', miles: null, ask: '', replied: false, skip: '' };
    if (SKIP_SENDER.test(from)) { res.skip = 'not a carrier'; return res; }
    const custs = (store && store.customers) || [], dom = from.split('@')[1] || '';
    // a customer known by @domain never covers free mail (gmail, yahoo...): most carriers write from those
    if (custs.includes(from) || (dom && !FREE_MAIL.test(dom) && custs.includes('@' + dom))) { res.skip = 'customer'; return res; } // SPOTR's customers: SPOTR handles their emails, never TRUCKR
    try { if ((RULES.skipSenders || []).some(r => new RegExp(r, 'i').test(from))) { res.skip = 'rule'; return res; } } catch (e) { /* bad rule */ }
    if (SKIP_SUBJECT.test(subject)) { res.skip = 'not a load inquiry'; return res; }
    try { if ((RULES.skipSubject || []).some(r => new RegExp(r, 'i').test(subject))) { res.skip = 'rule'; return res; } } catch (e) { /* bad rule */ }

    // your own email (an outbound / prospecting email, or the sent copy): your signature is in the new part
    if (/Collin Morrow\s*\n?[\s\S]{0,200}?(Business Development|collin@fidefreight\.com|313-484-3519)/i.test(text) && !/\bwrote:/i.test(text.slice(0, text.search(/Collin Morrow/i)))) { res.skip = 'your own email'; return res; }
    res.source = detectSource(subject, text);
    res.replied = /Collin Morrow\s*<?collin@fidefreight\.com>?\s*wrote:|From:\s*Collin Morrow/i.test(full);
    // the lane: subject first, then labeled lines (Origin / Pick Up ...), then one line naming two places
    let places = cityStates(subject.replace(/\([^)]*\)/g, ' ').replace(/,\s*([A-Z]{2})(?=[A-Z][a-z])/g, (m, st) => STATES.has(st) ? `, ${st} ` : m));
    if (places.length < 2) {
      const o = text.match(/(?:origin|pick\s*-?\s*up|from)\s*:\s*([^\n]+)/i), d = text.match(/(?:destination|drop\s*-?\s*off|deliver(?:y)?(?:\s*to)?|to)\s*:\s*([^\n]+)/i);
      const po = o && cityStates(o[1])[0], pd = d && cityStates(d[1])[0];
      if (po && pd) places = [po, pd];
    }
    if (places.length < 2) {
      // a short lane line ("Peotone, IL Morton, IL"), never a sentence ("headquartered in Grand Rapids, MI and offices in Boise, ID")
      const line = text.split('\n').slice(0, 12).find(l => l.trim().length <= 90 && cityStates(l).length >= 2 && !/\b\d{5}\b/.test(l) && !/\b(headquarter|office|located|based|branch|terminal|we (?:are|have)|our)\b/i.test(l));
      if (line) places = cityStates(line);
    }
    if (places.length >= 2) { res.lane = { o: places[0], d: places[places.length - 1] }; res.stops = places; }
    const head = subject + '\n' + text.slice(0, 1500);
    res.date = parseDate((head.match(/(?:pickup\s*date\s*:|for|by|on|pickup)\s*(?:[A-Za-z]{3,9}\.?\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|[A-Za-z]{3,9}\.?\s+\d{1,2})/i) || [])[1] || (subject.match(/\b\d{1,2}\/\d{1,2}\b/) || [])[0] || (text.slice(0, 400).match(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/) || [])[0] || '', now);
    if (!res.date) { const wd = head.slice(0, 600).match(/\b(?:for|on|this|next|pick(?:ing|s)?\s*up|pu|loading|ready)\s+((?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?)\b/i); if (wd) res.date = parseDate(wd[1], now); } // "for Friday" -> the coming Friday
    const mc = full.match(/\bMC\s*(?:#|No\.?|number|num)?\s*(?:is\s+)?[:\-]?\s*#?\s*(\d{4,8})\b/i); if (mc) res.mc = mc[1];
    { const top = (subject + ' ' + text.slice(0, 400)).toUpperCase();
      res.refs = [...new Set((top.match(/\b[A-Z]{0,4}-?\d{5,10}[A-Z]?\b/g) || []).map(r => r.replace(/-/g, '')).filter(r => /[A-Z]/.test(r) || r.length >= 6))]; } // a bare 5-digit number is a ZIP
    const dot = full.match(/\b(?:US\s*)?DOT\s*(?:#|No\.?|number)?\s*[:\-]?\s*#?\s*(\d{5,8})\b/i); if (dot) res.dot = dot[1];
    const pr = head.match(/posted\s*rate\s*:?\s*\$\s?([\d,]{3,7})/i) || newPart(head).match(/\$\s?(\d{1,2},?\d{3}|\d{3})(?:\.\d\d)?\b(?![\d,])/); if (pr) res.postedRate = num(pr[1]);
    res.weights = (newPart(head).match(/\b\d{1,2},?\d{3}\s*(?:lbs?|#|pounds)/gi) || []).map(w => num(w.replace(/[^\d]/g, ''))).filter(Boolean);
    const offerTxt = text.replace(/posted\s*rate\s*:?\s*\$\s?[\d,]+/ig, ' ');
    const of = offerTxt.match(/\$\s?([\d,]{3,6})(?![\d,])|\b([\d,]{3,6})\s*\$/);
    if (of) res.offer = num(of[1] || of[2]);
    else if (/\b(?:for|at)\s+(?:the\s+)?posted\s+rate\b/i.test(text)) res.offer = 'posted';
    res.equipment = equipmentHint(head);
    const mi = head.match(/(?:trip\s*miles\s*:?\s*)(\d[\d,]{1,4})|\b(\d[\d,]{1,4})\s*mi\b/i); if (mi) res.miles = num(mi[1] || mi[2]);
    const asks = [];
    if (/straight\s*th?(?:ro)?u/i.test(text)) asks.push('deliver straight thru?');
    if (/flexible\s+rate|best\s+rate|max(?:imum)?\s+rate|rate\s*\?/i.test(text)) asks.push('asking about rate');
    if (/commodity/i.test(text)) asks.push('asking commodity');
    if (/dimension|dims?\b/i.test(text)) asks.push('asking dims');
    if (/tarp/i.test(text)) asks.push('asking about tarps');
    res.ask = asks.join(' · ');
    // TRUCKR is only for carriers asking about your posts. A customer's load / quote email (SPOTR's job) never gets a bar.
    const top = (subject + '\n' + text.slice(0, 900));
    const boardSrc = /^(dat|truckstop|loadlink|123loadboard)$/.test(res.source);
    const carrierWords = /\b(looking\s+at\s+(?:your|the|this)|(?:your|the)\s+(?:load|post)\s+(?:from|out\s+of)|still\s+available|is\s+(?:this|it)\s+(?:load\s+)?available|need\s+(?:more\s+)?details|any\s+details|the\s+details|details\s*\?|what\s+are\s+the\s+details|load\s+details|details\s+(?:please|pls)|more\s+(?:info|details)|info\s+please|send\s+(?:over|the\s+details)|interested\s+in\s+(?:this|the|your)\s+load|saw\s+your\s+(?:load|post)|we\s+can\s+cover|i\s+can\s+(?:take|cover)|can\s+(?:we|i)\s+(?:get|have)\s+(?:more\s+)?(?:info|details)|truck\s+available|posted\s+rate|flexible\s+rate|dispatch(?:er)?|my\s+mc|carrier)\b/i.test(top);
    const customerWords = /\b(please\s+quote|quote\s+(?:request|this|the\s+following)|need\s+(?:a\s+)?(?:rate|quote|pricing)|rate\s+request|looking\s+to\s+ship|we\s+have\s+(?:a\s+)?(?:load|shipment)|ready\s+to\s+ship|please\s+(?:book|send\s+a\s+truck)|need\s+a\s+truck|spot\s+(?:load|quote)|freight\s+rate)\b/i.test(top);
    if (!(boardSrc || res.mc || res.dot || carrierWords) || (customerWords && !boardSrc && !res.mc && !res.dot)) res.skip = 'not a carrier inquiry';
    return res;
  }

  // ---------- which of your loads is it? ----------
  function wordIn(text, phrase) {
    const k = cityKey(phrase); if (!k) return false;
    return (' ' + cityKey(text) + ' ').includes(' ' + k + ' ');
  }
  function scoreLoad(inq, load, text) {
    let s = 0; const why = [];
    const picks = load.picks.length ? load.picks : [load.origin], drops = load.drops.length ? load.drops : [load.dest];
    if (inq.lane) {
      if (samePlace(inq.lane.o, load.origin)) { s += 50; why.push('pickup'); }
      else if (picks.some(p => samePlace(inq.lane.o, p))) { s += 45; why.push('pickup stop'); }
      else if (stateKey(inq.lane.o.state) === stateKey(load.origin.state)) s += 6;
      if (samePlace(inq.lane.d, load.dest)) { s += 50; why.push('delivery'); }
      else if (drops.some(p => samePlace(inq.lane.d, p)) || picks.some(p => samePlace(inq.lane.d, p))) { s += 45; why.push('delivery stop'); }
      else if (stateKey(inq.lane.d.state) === stateKey(load.dest.state)) s += 6;
    } else {
      // no clean lane in the email ("TROUTDALE TO OROVILLE", "OR to CA"): look for the load's cities / states in it
      const oc = wordIn(text, load.origin.city), dc = wordIn(text, load.dest.city);
      if (oc) { s += 40; why.push('pickup city'); }
      if (dc) { s += 40; why.push('delivery city'); }
      const st = new Set((text.match(/\b[A-Z]{2}\b/g) || []).filter(x => STATES.has(x)));
      if (!oc && st.has(stateKey(load.origin.state))) s += 12;
      if (!dc && st.has(stateKey(load.dest.state))) s += 12;
    }
    if (inq.date && load.pickupDate) { if (inq.date === load.pickupDate) { s += 10; why.push('date'); } else s -= Math.min(10, Math.abs(new Date(inq.date) - new Date(load.pickupDate)) / 864e5 * 2); }
    if (inq.source === 'truckstop' && load.boards.length && !load.boards.includes('truckstop')) s -= 15;
    if (inq.source === 'dat' && load.boards.length && !load.boards.includes('dat')) s -= 15;
    if (inq.equipment && load.equipment) { const open = e => /flat|step|hot/.test(e); if (inq.equipment === load.equipment) s += 5; else if (open(inq.equipment) !== open(load.equipment)) s -= 10; }
    if (inq.postedRate && load.rate && Math.abs(inq.postedRate - load.rate) < 1) { s += 10; why.push('rate'); }
    if (inq.weights && inq.weights.length && load.weight) { if (inq.weights.some(w => Math.abs(w - load.weight) <= Math.max(50, load.weight * 0.02))) { s += 12; why.push('weight'); } else s -= 6; }
    if (inq.miles && load.miles && Math.abs(inq.miles - load.miles) <= Math.max(10, load.miles * 0.05)) s += 5;
    if (load.down) s -= 20;
    if (load.teammate) s -= 8; // a teammate's post on the same lane only wins when none of yours fits
    if (load.covered || load.cancelled) s -= 5; // an open load on the same lane wins over a covered one
    // newer posts first when everything else is equal
    s += Math.max(0, 3 - (Date.now() - new Date(load.postedAt || 0)) / 864e5);
    return { s: Math.round(s), why };
  }
  function match(inq, book) {
    const text = [inq.subject, newPart(inq.body || '')].join('\n');
    // the carrier quoted your load / trip number: that load, whatever else the email says
    const norm = r => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const said = (inq.refs || []).filter(r => r !== norm(inq.mc) && r !== norm(inq.dot));
    if (said.length) {
      const hits = (book || []).filter(l => (l.refs || [l.ref]).some(r => r && norm(r).length >= 5 && said.includes(norm(r))));
      if (hits.length === 1) return { ranked: [{ load: hits[0], s: 200, why: ['reference ' + (hits[0].refs || [hits[0].ref]).find(r => r && said.includes(norm(r)))] }], best: hits[0], sure: true };
    }
    const ranked = (book || []).map(load => Object.assign({ load }, scoreLoad(inq, load, text))).filter(r => r.s > 15).sort((a, b) => b.s - a.s);
    const top = ranked[0];
    let sure = !!top && (top.s >= 85 || (top.s >= 60 && (!ranked[1] || top.s - ranked[1].s >= 20)));
    if (sure && ranked[1] && ranked[1].load !== top.load && top.s - ranked[1].s < 10 && ranked[1].s >= 85) sure = false; // same lane, two loads: you pick
    // no lane in the email: only pick a load when BOTH its cities are named (a city in a signature or address isn't enough)
    if (sure && !inq.lane && !(top.why.includes('pickup city') && top.why.includes('delivery city'))) sure = false;
    // "OR to CA" in the subject: the only load you have up between those two states
    if (!sure && top && !inq.lane && (m2 => !!m2 && STATES.has(m2[1]) && STATES.has(m2[2]))((inq.subject || '').match(/\b([A-Z]{2})\s*(?:to|-|–|>|→|\/)\s*([A-Z]{2})\b/)) && top.s >= 24 && ranked.filter(r => r.s >= 24).length === 1) sure = true;
    if (!sure && top && inq.lane) {
      const oneSide = (top.why.includes('delivery') || top.why.includes('delivery stop')) && stateKey(inq.lane.o.state) === stateKey(top.load.origin.state)
        || (top.why.includes('pickup') || top.why.includes('pickup stop')) && stateKey(inq.lane.d.state) === stateKey(top.load.dest.state);
      if (oneSide && !ranked.slice(1).some(r => r.s >= 40)) { sure = true; top.why.push('nearby city'); }
    }
    return { ranked: ranked.slice(0, 8), best: sure ? top.load : null, sure };
  }

  // ---------- the reply, in Collin's format ----------
  function sourceOf(inq, load) {
    if (inq && inq.source) return inq.source;
    if (load) {
      if (/van|reefer|box|sprinter/i.test(load.equipment || load.equipmentName)) return 'dat'; // dry van / box truck posts go to DAT only
      if (load.boards.length === 1) return load.boards[0];
    }
    return '';
  }
  // DAT posts often carry no delivery date: estimate it from the trip (about 500 mi a day; short runs deliver the same day)
  function estDelivery(puIso, miles, load) {
    const m = String(puIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return '';
    let days = 1;
    if (miles > 0) days = miles <= 250 ? 0 : Math.ceil((miles - 250) / 500);
    else if (load && load.origin && load.dest && stateKey(load.origin.state) === stateKey(load.dest.state)) days = 0;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function buildReply(load, inq, settings) {
    const S = Object.assign({}, DEFAULTS, settings || {});
    if (load.covered || load.cancelled) return [S.greeting, '', S.coveredText].filter((x, i) => x || i === 1).join('\n');
    const src = sourceOf(inq, load);
    const H = (src === 'truckstop' ? [load.hours.ts, load.hours.dat] : [load.hours.dat, load.hours.ts]).find(h => h && (h.pu || h.del)) || {};
    const one = h => String(h || '').replace(/^(\d{1,2}:\d{2})\s*-\s*\1$/, '$1'); // an appointment ("20:00-20:00") reads as one time
    const pu = one(H.pu || S.puHours), del = one(H.del || S.delHours);
    const dt = iso => S.showDates && iso ? md(iso) + ' ' : '';
    const puDate = load.pickupDate || (inq && inq.date) || '';
    const delDate = load.deliveryDate || estDelivery(puDate, load.miles || (inq && inq.miles), load);
    const L = [];
    if (S.greeting) L.push(S.greeting, '');
    const picks = load.picks.length ? load.picks : [load.origin], drops = load.drops.length ? load.drops : [load.dest];
    const multi = picks.length + drops.length > 2;
    if (multi) L.push(`${picks.length} PU ${drops.length} DEL`);
    L.push(`PU ${dt(puDate)}${pu}`);
    L.push(`DEL ${dt(delDate)}${del}`);
    L.push(`Weight - ${load.weight ? Math.round(load.weight).toLocaleString('en-US') + ' lbs' : ''}`);
    L.push(`Length - ${load.length ? Math.round(load.length) + "'" : ''}`);
    const com = customerCommodity(load) || carrierCommodity(load.commodity);
    if (com) L.push(`Commodity - ${com}`); // no commodity: leave the line out
    L.push(load.rate ? `Rate - ${money(load.rate)}` : 'Please advise your best rate'); // no target rate: ask the carrier
    const acc = accessorials(load);
    const lines = acc.lines.slice();
    const openDeck = OPEN_DECK.test(load.equipment + ' ' + load.equipmentName);
    if (S.noTarpLine && openDeck && !acc.keys.has('tarps') && !acc.keys.has('notarps')) lines.push('No tarps - strap n go');
    if (acc.keys.has('notarps')) { const i = lines.indexOf('No tarps'); if (i >= 0) lines[i] = 'No tarps - strap n go'; }
    lines.forEach(x => L.push(x));
    if (multi) {
      L.push('');
      picks.forEach((p, i) => L.push(`${i + 1} PU ${placeText(p)}`));
      drops.forEach((p, i) => L.push(`${i + 1} DEL ${placeText(p)}`));
    }
    return L.join('\n').replace(/\[object Object\],?\s*/g, '').replace(/\n{3,}/g, '\n\n');
  }
  // the commodity as a carrier needs it: no PO / order / SKU numbers, piece counts or customer part numbers, short
  // customers whose freight is always the same thing: their commodity is never taken from a post / guess (Quad = printed materials)
  const CUSTOMER_COMMODITY = [[/\bquad\b|@quad\.com|quad spot quote/i, 'Printed Materials']];
  function customerCommodity(load) {
    const who = [load.customer, load.sf && load.sf.customer].filter(Boolean).join(' ');
    const extra = (RULES.customerCommodity || []).map(r => { try { return [new RegExp(r.re, 'i'), r.text]; } catch (e) { return null; } }).filter(Boolean);
    const hit = extra.concat(CUSTOMER_COMMODITY).find(([re]) => re.test(who));
    return hit ? hit[1] : '';
  }
  function carrierCommodity(c) {
    let v = String(c || '').replace(/\[object Object\]/g, ' ');
    v = v.replace(/\b(?:p\.?o\.?|po#|order|ord|so|bol|b\/l|pro|ref|sku|item|part|pn|lot|job|load)\s*(?:#|no\.?|num(?:ber)?)?\s*[:#-]?\s*[A-Z0-9-]*\d[A-Z0-9-]*/gi, ' ')
      .replace(/#\s*[A-Z0-9-]*\d[A-Z0-9-]*/gi, ' ')
      .replace(/\b\d+\s*(?:pcs?|pieces?|plts?|pallets?|skids?|cartons?|ctns?|units?|boxes|bundles?)\b/gi, ' ')
      .replace(/\b[A-Z]*\d{4,}[A-Z0-9-]*\b/g, ' ')
      .replace(/\s*[,;/]\s*(?=[,;/]|$)/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, '');
    const parts = [...new Set(v.split(/\s*,\s*/).map(x => x.trim()).filter(x => x && /[a-z]/i.test(x)))];
    v = parts.slice(0, 3).join(', ');
    return v.length > 60 ? v.slice(0, 60).replace(/[\s,]+\S*$/, '') : v;
  }
  // what's still blank in the reply (the bar asks for these before sending)
  function missing(load) { return ['weight', 'length', 'commodity'].filter(k => !load[k]); }

  return { smartDedupe, sameLoad, useSf, fromSalesforce, sfSame, DEFAULTS, setRules, parseInquiry, match, buildReply, buildBook, missing, laneText, placeText, uidOf, cityStates, newPart, hoursRange, fromSpotr, fromTruckstop, fromDat, sourceOf, md, money, accessorials, titleCase, samePlace, carrierCommodity, customerCommodity, merge };
})();
if (typeof module !== 'undefined') module.exports = TR;
