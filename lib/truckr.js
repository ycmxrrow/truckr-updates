/* TRUCKR — by Collin Morrow (Fide Freight)
   Shared brain: reads a carrier's email about one of your posted loads, finds that load, and writes the reply.
   Used by the Outlook bar, the popup and the background. No network calls in here.
   TR.gate is the one decision whether a bar shows; TR.quickReplies writes the one-click answers. */
var TR = (() => {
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
    coveredText: 'This one has been covered. Thank you!',
    // the wording behind the bar's other buttons; {amount}, {lane} and {date} are filled in. The ...Mc ones are used when the email has no MC or DOT number.
    templates: {
      counter: 'I could do {amount} on this one. Let me know',
      accept: "{amount} works for me. I'll send over a highway packet.\n\nCan you please send me the following -\nDispatch name:\nDispatch phone:\nDriver name:\nDriver phone:\nTruck #:\nTrailer #:\nLast 4 of VIN:\nPhoto copy of CDL:\nETA to PU:",
      acceptMc: "{amount} will work for me. What's your MC, and who should I call for dispatch and driver info?",
      pass: 'We might be too far off on the rate for this one. Thank you for reaching out',
      info: "What's your best rate on this one, where is the truck now, and what would ETA be for PU?",
      infoMc: "What's your MC and best rate on this one, and where is the truck now?"
    }
  };

  let RULES = { skipSubject: [], skipSenders: [], skipText: [], accessorials: [] }; // extra rules pulled from GitHub (Check for updates)
  function setRules(r) { if (r && typeof r === 'object') RULES = Object.assign({ skipSubject: [], skipSenders: [], skipText: [], accessorials: [] }, r); }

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
    [/\b(?:with|w\/|needs?|must\s+have|requires?)\s*ramps?\b|\bramps?\s*(?:required|needed|req'?d)\b/i, () => 'Ramps required', 'ramps'],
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

  // gear that only goes with open deck: never in a reply about a van, reefer or box truck
  const CLOSED_BOX = /van|reefer|box|straight|sprinter/i, DECK_GEAR = new Set(['tarps', 'notarps', 'chains', 'coilracks', 'ramps', 'sides', 'levelers']);
  function accessorials(load) {
    const out = [], keys = new Set();
    const closed = CLOSED_BOX.test(`${load.equipment || ''} ${load.equipmentName || ''}`) && !OPEN_DECK.test(`${load.equipment || ''} ${load.equipmentName || ''}`);
    const push = (t, k) => { if (k && keys.has(k)) return; if (closed && DECK_GEAR.has(k)) return; if (out.some(x => x.toLowerCase() === t.toLowerCase())) return; if (k) keys.add(k); out.push(t); };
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
    x.rates = { truckstop: x.rate || null };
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

  const DAT_TRUCK = { V: 'Dry Van', F: 'Flatbed', R: 'Reefer', SD: 'Step Deck', HS: 'Hotshot', FH: 'Hotshot', FO: 'Flatbed', FT: 'Flatbed', FN: 'Conestoga', CN: 'Conestoga', SB: 'Straight Box Truck', DD: 'Double Drop', LB: 'Lowboy', RG: 'RGN', FS: 'Flatbed or Step Deck', PO: 'Power Only', TA: 'Tanker' };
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
    const hrs = (list, t) => (list.find(w => w.type === t && w.a.deliveryHours) || { a: {} }).a.deliveryHours || '';
    x.hours.dat = { pu: hoursRange(puA.deliveryHours || hrs(wps, 'pu')) || '', del: hoursRange(delA.deliveryHours || hrs(wps.slice().reverse(), 'del')) || '' };
    x.weight = num(deep(src, /weight/i, isNum)); x.length = num(deep(src, /length/i, isNum));
    { const mv = deep(src, /tripLength|tripMiles|^miles$|distance/i, v => isNum(v) || (v && typeof v === 'object' && isNum(v.miles))); x.miles = num(mv && typeof mv === 'object' ? mv.miles : mv); }
    const rate = deep(src, /rateUsd|^rate$|amount|allIn/i, v => isNum(v) || (v && typeof v === 'object' && isNum(v.rateUsd || v.amount)));
    // the rate on the post itself comes first (exposure.loadBoard, loadOfferRateUsd); any other amount in DAT's answer only when that isn't there
    { const own = deep(it, /^loadOfferRateUsd$/i, isNum) || deep(src, /^loadOfferRateUsd$/i, isNum); x.rate = num(own || (rate && typeof rate === 'object' ? (rate.rateUsd || rate.amount) : rate)); }
    x.rates = { dat: x.rate || null };
    // the accessorial boxes ticked on the DAT post (TARPS_8, RAMPS ...): what the post says now, whatever SPOTR remembers
    { const at = deep(src, /^equipmentAttributes/i, v => v && typeof v === 'object' && Array.isArray(v.attributes)); if (at) { x.optKnown = true; x.options = [...new Set(at.attributes.map(v => String((v && (v.name || v.code || v.value)) || v).toUpperCase()).map(v => /TARP/.test(v) ? 'tarps' : /COIL/.test(v) ? 'coilracks' : /CHAIN/.test(v) ? 'chains' : /STRAP/.test(v) ? 'straps' : /RAMP/.test(v) ? 'ramps' : /SIDE/.test(v) ? 'sides' : /DUNNAGE/.test(v) ? 'dunnage' : /TEAM/.test(v) ? 'team' : /HAZ/.test(v) ? 'hazmat' : /OVERSIZE|OVER_DIM/.test(v) ? 'oversize' : '').filter(Boolean))]; } }
    x.full = !!it.full;
    // DAT keeps the commodity as { details: 'Printed Materials' } (the way SPOTR posts it), sometimes as plain text
    { const cv = deep(src, /commodity/i, v => isStr(v) || (v && typeof v === 'object' && isStr(v.details || v.description || v.name || v.commodity))); x.commodity = clean(cv && typeof cv === 'object' ? (cv.details || cv.description || cv.name || cv.commodity) : (cv || '')); }
    const com = deep(src, /^comments?$|comment1|comment2/i, v => isStr(v) || (Array.isArray(v) && v.length));
    // DAT sends comments as a list of objects ({ comment: '…' }), not text: pull the words out of each one
    const words = v => v == null ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.map(words).filter(Boolean).join(' ') : typeof v === 'object' ? words(v.comment || v.comments || v.text || v.value || v.description || v.note || Object.values(v).filter(z => typeof z === 'string').join(' ')) : '';
    x.notes = Array.isArray(com) ? com.map(c => clean(words(c))).filter(Boolean).join(' · ') : clean(words(com));
    { const code = clean(deep(src, /equipmentType|equipment$/i, v => typeof v === 'string' && !!v.trim()) || ''); x.equipmentName = DAT_TRUCK[code.toUpperCase()] || code; } /* DAT sends "V", "F", "SD": one letter counts */
    x.equipment = /reefer/i.test(x.equipmentName) ? 'reefer' : /box/i.test(x.equipmentName) ? 'boxtruck' : /sprinter|cargo van/i.test(x.equipmentName) ? 'sprinter' : /conestoga/i.test(x.equipmentName) ? 'flatbed' : /^v|van/i.test(x.equipmentName) ? 'van' : /hs|hot/i.test(x.equipmentName) ? 'hotshot' : /^sd|step/i.test(x.equipmentName) ? 'stepdeck' : /^f|flat/i.test(x.equipmentName) ? 'flatbed' : '';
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
  // a post you reused for another load keeps its DAT id: SPOTR's record of the old load is not this load
  const reused = (rec, live) => { const o = samePlace(rec.origin, live.origin), d = sameDest(rec, live), w = rec.weight && live.weight && Math.abs(rec.weight - live.weight) > Math.max(50, Math.max(rec.weight, live.weight) * 0.02); return (!o && !d) || ((!o || !d) && !!w); };
  // the rate carriers see: what the live post says, never an older number from SPOTR or Salesforce. A post with no rate has no rate.
  const liveRate = a => { if (a.rateEdited || !a.rates) return; a.rate = a.rates.dat || a.rates.truckstop || null; };
  function merge(a, b) {
    a.boards = [...new Set([...a.boards, ...b.boards])];
    a.ids = Object.assign({}, b.ids, a.ids);
    const dayOk = sameDay(a, b) || sameId(a, b);
    const liveWins = isBoard(b) && !a.fromLive; // first live post seen for a saved record: its values are the current ones
    if (liveWins) {
      POSTED.forEach(k => { if (b[k]) a[k] = b[k]; });
      if (b.full) a.notes = b.notes || ''; /* DAT's whole post was read: comments you removed are gone from the reply too */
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
    if (b.optKnown) { a.options = b.options.slice(); a.optKnown = true; }
    if (b.rates) { a.rates = Object.assign({}, b.rates, a.rates); if (b.rateEdited && !a.rateEdited) { a.rateEdited = true; a.rate = b.rate; } liveRate(a); }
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
    x.rate = null; /* Salesforce's offer rate is only shown to you (sf.offer): it is not what the post says, so it never goes in a reply */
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
    { const of = s.sf && s.sf.offer; if (a.rate && of && Math.abs(a.rate - of) >= 1) out.push({ k: 'rate', post: money(a.rate), sf: money(of) }); }
    // a commodity with no word in common ("Material Handling Equipment" / "Industrial Supplies"): usually left over from an older post
    { const words = v => String(v || '').toLowerCase().match(/[a-z]{4,}/g) || [], p = words(a.commodity), q = words(s.commodity); if (!customerCommodity(a) && !customerCommodity(s) && p.length && q.length && !p.some(w => q.some(z => z.slice(0, 5) === w.slice(0, 5)))) out.push({ k: 'commodity', post: a.commodity, sf: s.commodity }); }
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
    ['weight', 'length', 'commodity', 'equipment', 'equipmentName', 'deliveryDate', 'customer'].forEach(k => { if (!a[k] && s[k]) a[k] = s[k]; });
    if (!(a.hours.dat && a.hours.dat.pu) && !(a.hours.ts && a.hours.ts.pu)) a.hours = s.hours;
    if ((s.picks.length + s.drops.length) > (a.picks.length + a.drops.length)) { a.picks = s.picks; a.drops = s.drops; if (!a.origin) a.origin = s.origin; }
    return true;
  }
  // use Salesforce's values for everything (button on the bar when they differ)
  function useSf(a) { const s = a.sfLoad; if (!s) return a; return Object.assign({}, a, { weight: s.weight || a.weight, length: s.length || a.length, commodity: s.commodity || a.commodity, rate: a.rate, pickupDate: s.pickupDate || a.pickupDate, deliveryDate: s.deliveryDate || a.deliveryDate, hours: s.hours, picks: s.picks, drops: s.drops, equipment: s.equipment || a.equipment, equipmentName: s.equipmentName || a.equipmentName, options: [...new Set([].concat(a.options || [], s.options || []))], checks: [] }); }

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
    const add = x => { if (!x) return; const byId = book.find(b => b.src !== x.src && !isBoard(b) && sameId(b, x)); if (byId && reused(byId, x)) { byId.down = true; byId.ids = {}; } else if (byId) { merge(byId, x); return; } const dd = b => (b.pickupDate && x.pickupDate) ? Math.abs(new Date(b.pickupDate) - new Date(x.pickupDate)) : 1e12; const site = x.src === 'truckstop' ? 'truckstop' : 'dat';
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
    Object.entries(st.edits || {}).forEach(([uid, e]) => { const b = book.find(x => x.uid === uid); if (!b) return; if (b.updatedAt && e.at && new Date(b.updatedAt).getTime() > e.at) return; const v = Object.assign({}, e); delete v.at; Object.assign(b, v, { edited: true }); if (e.rate) b.rateEdited = true; });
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
  const STOP_WORDS = new Set('good morning afternoon evening looking interested inquiring asking checking regarding hey thanks thank have got see saw do you we i my can still any ready loaded load loads from to inquiry about re fw fwd the a mi miles for on available truck trucks pick up drop off origin destination lane need needs details detail hello hi is this still please info more rate and by at of in your posted dat truckstop via team trip team pickup delivery deliver pu del dh empty out going your our'.split(' '));
  // "… about the 700 mile trip from Forest Park IL": only what follows the last of these belongs to the city
  const CUT_WORDS = new Set('from to in at near into for on is and via with about load loads lane posted loading picking going delivering trip inquiry available truck trucks pickup dropoff delivery origin destination dest route miles mile mi empty posting between shipment freight sir team dear regarding interested'.split(' '));
  const ST_ALT = [...STATES].join('|');
  // two letters that are also everyday words: in small letters they only count as a state at the end of a place, not in a sentence
  const WORD_STATES = new Set('in or me hi ok oh la ma pa de id al co mo ct mt'.split(' '));
  const CS_RE = new RegExp(`(?<![A-Za-z.'’-])([A-Za-z][A-Za-z.'’-]*(?:[ \\t]+(?!(?:${ST_ALT})\\b)[A-Za-z][A-Za-z.'’-]*){0,3})(?:[ \\t]*,[ \\t]*([A-Za-z]{2})|[ \\t]+([A-Z]{2}))(?![A-Za-z])`, 'g');
  const FULL_STATE = new RegExp(`([A-Za-z]{2,})[ \\t]*,?[ \\t]+(${Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).join('|')})(?=[ \\t]*(?:$|\\n|[-–—>→|/(;:.]|,[ \\t]*(?!(?:${ST_ALT})\\b)|\\bto\\b|\\d))`, 'gi');
  // the ways carriers type a place: "Akron.OH", "Fort Valley .GA", "Akron, OHMacon Hts, GA", "Akron Ohio"
  function tidyPlaces(s) {
    return String(s || '').replace(/\u00a0/g, ' ')
      .replace(new RegExp(`([A-Za-z]{3,})[ \\t]*\\.[ \\t]*,?[ \\t]*(${ST_ALT})(?![A-Za-z@]|\\.[A-Za-z])`, 'g'), (m, c, st) => /^(www|inc|llc|corp|ltd|co|no|dr|mr|mrs|ext|ave|blvd|rd|hwy)$/i.test(c) ? m : `${c}, ${st}`)
      .replace(/,\s*([A-Z]{2})(?=[A-Z][a-z])/g, (m, st) => STATES.has(st) ? `, ${st} ` : m)
      .replace(FULL_STATE, (m, c, st) => CUT_WORDS.has(c.toLowerCase()) || STOP_WORDS.has(c.toLowerCase()) || /^(north|south|west|new|east|central|northern|southern|eastern|western)$/i.test(c) ? m : `${c}, ${STATE_NAMES[st.toLowerCase()]}`);
  }
  const NICK = { KC: 'Kansas City, MO', STL: 'St Louis, MO', ATL: 'Atlanta, GA', CHI: 'Chicago, IL', HOU: 'Houston, TX', DFW: 'Dallas, TX', PHX: 'Phoenix, AZ', NYC: 'New York, NY', INDY: 'Indianapolis, IN', JAX: 'Jacksonville, FL', SLC: 'Salt Lake City, UT', OKC: 'Oklahoma City, OK', LAX: 'Los Angeles, CA' };
  const nick = s => String(s || '').replace(/(?<![A-Za-z,] ?)\b(KC|STL|ATL|CHI|HOU|DFW|PHX|NYC|INDY|JAX|SLC|OKC|LAX)\b(?=\s*(?:$|to\b|TO\b|[-–—>→]))|(\b(?:to|TO)\s+|[-–—>→]\s*)(KC|STL|ATL|CHI|HOU|DFW|PHX|NYC|INDY|JAX|SLC|OKC|LAX)\b/g, (m, a, pre, b) => a ? NICK[a] : pre + NICK[b]);
  function cityStates(line) {
    const out = [], src = tidyPlaces(line); let m; CS_RE.lastIndex = 0;
    while ((m = CS_RE.exec(src))) {
      const raw = m[2] || m[3] || '', st = raw.toUpperCase();
      if (!STATES.has(st)) continue;
      let words = m[1].split(/\s+/);
      if (raw !== st && WORD_STATES.has(raw.toLowerCase()) && !/^\s*(?:$|[-–—>→|/(;:,.\d]|to\b)/i.test(src.slice(m.index + m[0].length))) continue;
      for (let i = words.length - 1; i >= 0; i--) if (CUT_WORDS.has(words[i].toLowerCase().replace(/[^a-z]/g, ''))) { words = words.slice(i + 1); break; }
      while (words.length && STOP_WORDS.has(words[0].toLowerCase().replace(/[^a-z]/g, ''))) words.shift();
      if (!words.length || STOP_WORDS.has(words[words.length - 1].toLowerCase())) { CS_RE.lastIndex = m.index + 1; continue; } // "TO DE PERE WI": read on from the next word
      const nm = words.join(' ').replace(/^[.'’-]+|[.'’-]+$/g, '');
      if (nm.replace(/[^A-Za-z]/g, '').length < 2) continue;
      if (/^(mc|dot|usdot|ph|fx|cell|main|direct|ext|inc|llc|corp|suite|ste|unit|phone|fax|tel)$/i.test(words[0])) continue;
      out.push({ city: titleCase(nm), state: st, at: m.index + Math.max(0, m[0].indexOf(words[0])) });
    }
    return out;
  }

  // the external-sender warning Outlook adds: never the carrier's words. At the end it closes the email; at the top it is lifted out.
  const BANNER = /\b(?:CAUTION|WARNING|EXTERNAL(?: EMAIL)?|NOTICE)\s*[:!-]*\s*This (?:email|message|e-mail)[^\n]*?(?:originated|came|is|was sent) (?:from )?(?:outside|an external)[\s\S]{0,40}?organi[sz]ation[^\n]*(?:\n?[^\n]{0,40}(?:recogni[sz]e the sender|content is safe)[^\n]*)?/i;
  const QUOTE_CUT = /(?:^|\n)[ \t>]*On .{4,160}?\bwrote:|(?:^|\n)[ \t>]*On [^\n]{4,120}\n[^\n]{0,120}\bwrote:|\n\s*<?[\w.+'-]+@[\w.-]+>?\s+wrote:|\n[ \t]*-{2,}[ \t]*(?:Original|Forwarded) Message|\n_{5,}\s*\n\s*From:|(?:^|\n)[ \t*]*From:[*]?\s[^\n]*\n+[ \t*]*(?:Sent|Date|To):|\n[ \t]*Begin forwarded message/i;
  // a very long email, a page of blank lines or a mile-long link must never slow Outlook down
  const lite = body => String(body || '').slice(0, 24000).replace(/\r/g, '').replace(/\S{150,}/g, m => m.slice(0, 150)).replace(/[ \t\u00a0]{3,}/g, '  ').replace(/\n(?:[ \t]{0,2}\n){2,}/g, '\n\n');
  function newPart(body) {
    let t = lite(body);
    const b = t.match(BANNER);
    if (b) t = b.index > 0 && t.slice(0, b.index).trim() ? t.slice(0, b.index) : t.slice(0, b.index) + t.slice(b.index + b[0].length);
    // stop at the quoted thread / forwarded header
    const cut = t.search(QUOTE_CUT);
    if (cut >= 0) t = t.slice(0, cut);
    return t.trim();
  }
  // what the carrier typed, and the signature under it. An MC number or "dispatch" in a signature says who they are, never what they want.
  const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.\-‑]{0,3}\d{3}[\s.\-‑]?\d{4}/;
  const SIGN_OFF = /^(?:(?:many\s+)?thanks?(?:\s+(?:you|so much|again|in advance|a lot|much))*|thank\s+you.{0,30}|thx|ty|(?:(?:best|kind|warm|kindest|with)\s+)*regards|best|(?:all the )?best wishes|sincerely|respectfully|cheers|sent from my .{0,30}|get outlook for .{0,20}|sent via .{0,20})[\s,.!]*$/i;
  function splitSig(text) {
    const lines = String(text || '').split('\n'); let n = 0, end = lines.length;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].replace(/[\u200b\u200e\u202a-\u202e]/g, '').trim(); if (!l) continue;
      const words = (l.match(/[A-Za-z]{2,}/g) || []).length;
      if (/^[-_=*~]{2,}$/.test(l)) { if (n) { end = i; break; } continue; }
      if (SIGN_OFF.test(l) && n) { end = i; break; }
      const contact = (PHONE.test(l) || /[\w.+-]+@[\w-]+\.\w+/.test(l) || /\bwww\.|https?:/i.test(l)) && words <= 9 && !/\?/.test(l);
      const address = /\b[A-Z]{2}\.?,?\s+\d{5}(?:-\d{4})?\b/.test(l) && !/^(?:pick|drop|origin|dest|pu\b|del)/i.test(l) || /^\d{2,6}\s+[A-Za-z0-9 .]+\b(?:st|street|ave|avenue|rd|road|dr|drive|blvd|hwy|highway|ln|lane|ct|court|pkwy|way|suite|ste|unit)\b\.?/i.test(l);
      if (n && (contact || address)) { end = i; break; }
      n++;
    }
    return { top: lines.slice(0, end).join('\n').trim(), sig: lines.slice(end).join('\n').trim() };
  }

  const MONTHS = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
  const MON_RE = '(?:jan|ene|feb|mar|apr|abr|may|jun|jul|aug|ago|sep|oct|nov|dec|dic)[a-z]*\\.?';
  const DATE_TXT = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}\\b|(?<![\\d/$.])(?!(?<=\\d\\s)(?:1/2|1/4|3/4)(?![\\d/]))\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?(?![\\d/])|\\b${MON_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!:)|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b`, 'i');
  function parseDate(s, now) {
    const base = now ? new Date(now) : new Date();
    const t = String(s || '');
    let mo, da;
    const iso = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); if (iso && Number(iso[2]) <= 12 && Number(iso[3]) <= 31) return iso[0];
    let m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (m) { mo = Number(m[1]); da = Number(m[2]); }
    else {
      m = t.match(new RegExp(`\\b(${MON_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'));
      if (m) { mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; da = Number(m[2]); }
      else { m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MON_RE})(?![a-z])`, 'i')); if (m) { mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; da = Number(m[1]); } }
    }
    if (!mo) {
      const w = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|n|sday|nesday|rsday|urday)?\b/i);
      if (w) { const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w[1].toLowerCase()); const d = new Date(base.getFullYear(), base.getMonth(), base.getDate()); d.setDate(d.getDate() + ((want - d.getDay() + 7) % 7)); return isoDay(d); }
    }
    if (!mo || mo > 12 || !da || da > 31) return '';
    let y = base.getFullYear(); const d = new Date(y, mo - 1, da);
    if (d - base > 200 * 864e5) y--; else if (base - d > 200 * 864e5) y++;
    return `${y}-${pad(mo)}-${pad(da)}`;
  }

  // the carrier's own number: "$3,000", "2900$", "can you do 2900", "2900 is my best", "2.8k". Never a per-mile rate, a weight, or insurance.
  function readOffer(text) {
    const t = String(text || '').replace(/posted\s*rate\s*:?\s*\$?\s?[\d,]+(?:\.\d\d)?/ig, ' ').replace(/\b(?:MC|DOT|USDOT)\b\s*(?:#|number|no\.?)?\s*[:#-]*\s*[\d ]{4,9}/gi, ' ');
    const N = '(\\d{1,2},\\d{3}|\\d{3,5}|\\d{1,2}(?:\\.\\d{1,2})?\\s?k)(?:\\.\\d\\d)?';
    const val = s => { const k = /k$/i.test(s.trim()); const n = Number(s.replace(/[,\s]|k$/gi, '')) * (k ? 1000 : 1); return n >= 100 && n <= 60000 ? Math.round(n) : null; };
    const unit = '(?![\\d,.]*\\d)(?!\\s*(?:lbs?|pounds|miles?|mi\\b|ft\\b|feet|\'|"|%|/\\s*mi|per\\s+mi|a\\s+mile|hours?|hrs?|pallets?|pcs|am\\b|pm\\b|k?\\s*(?:lbs|cargo|insurance|liability)))';
    const bad = /^[^\n.!?]{0,24}\b(?:insurance|cargo|liability|coverage|advance|detention|tonu|layover|deposit|fee|bond|claim)\b/i;
    const tries = [`\\$\\s?${N}${unit}`, `(?<![\\d,./#-])${N}\\s?(?:\\$|usd\\b|dollars\\b)`,
      `\\b(?:meet\\s+(?:me|us)(?:\\s+(?:at|for))?|rate\\s+of|(?:can|could|would|will)\\s+(?:you\\s+|we\\s+|i\\s+)?(?:do|run|take|haul|cover|move|make)(?:\\s+(?:it|this|that))?(?:\\s+(?:one|load))?(?:\\s+(?:for|at))?|(?:do|run|take|haul|cover|move)\\s+(?:it|this|that)(?:\\s+(?:one|load))?\\s+(?:for|at)|(?:i|we)(?:'m|'re|\\s+am|\\s+are)?\\s+(?:need|want|asking|looking\\s+(?:for|at|to\\s+get)|at)|(?:my|our)\\s+(?:best|rate|offer|price|ask)(?:\\s+(?:rate|price|offer))?(?:\\s+is|\\s+would\\s+be)?|best\\s+i\\s+can\\s+do\\s+is|(?:offer|bid|asking)(?:\\s+is)?|need(?:ing)?|how\\s+about|what\\s+about)\\s*:?\\s*(?:around|about|at\\s+least|like)?\\s*${N}${unit}`,
      `(?<![\\d,./#-])${N}\\s+(?:is\\s+(?:my|our|the)\\s+best|all[\\s-]*in|flat\\b(?!\\s*bed)|works|and\\s+(?:it'?s|we)|firm|to\\s+the\\s+truck)`];
    for (const src of tries) {
      const re = new RegExp(src, 'gi'); let m;
      while ((m = re.exec(t))) { const v = val(m[1]); if (v && !bad.test(t.slice(m.index + m[0].length))) return v; }
    }
    // a bare number closing a short message: "can pick up at 3, 2700"
    const tail = t.trim().length < 160 && t.trim().match(/(?:^|[,\n:]|\bfor)\s*(\d,?\d{3})\s*[.!?]?$/i);
    if (tail && !/^20[2-3]\d$/.test(tail[1])) return val(tail[1]);
    return null;
  }

  const SKIP_SUBJECT = /\b(truck\s*list|available\s+trucks|trucks\s+available|empty\s+trucks|capacity|accepted\s+by|rate\s*con(?:firmation)?s?|confirmation|(?:load\s+)?tender(?:ed)?|invoices?|pods?\b|bols?\b|proof\s+of\s+delivery|bill\s+of\s+lading|tracking|check\s*calls?|status\s+(?:update|request)|onboard(?:ing)?|(?:carrier|setup|set-up)\s+packet|packet|carrier\s+(?:setup|agreement|profile|registration)|certificate\s+of\s+insurance|\bcoi\b|w-?9|insurance|factoring|notice\s+of\s+assignment|remittance|payments?|past\s+due|statement|claim|detention|lumper|layover|tonu|scale\s+ticket|rfq|rfp|rfi|request\s+for\s+(?:bids?|quotes?|pricing)|quote\s+requests?|spot\s+quote|bid\s+(?:list|request)|delivered|unload(?:ed|ing)?\b|empty\s+at|driver\s+info(?:rmation)?|pick\s*-?up\s+(?:number|#)|pu\s*#|appointment|newsletter|webinar|unsubscribe|invitation|meeting|reminder|verification\s+code|double[\s-]*broker\w*|fraud|scam|password|preferred\s+carrier|do\s+not\s+use|authority\s+(?:revoked|change))\b|\bload[\s-]*#?\s*\d{5,}\b/i;
  const SKIP_SENDER = /@(?:[\w-]+\.)*(?:fidefreight\.com|highway\.com|salesforce\.com|dat\.com|truckstop\.com|t-insight\.com|rmis\.com|mycarrierpackets\.com|carrierassure\.com|macropoint\.com|fourkites\.com|project44\.com|triumphpay\.com|docusign\.(?:net|com)|microsoft\.com|linkedin\.com|zoominfo\.com|ringcentral\.com|slack\.com)$|^(?:no-?_?reply|do-?_?not-?_?reply|notifications?|notify|alerts?|mailer-daemon|postmaster|bounces?|newsletters?|marketing|ratecon|updates?|news)(?:[+.\-_][^@]*)?@/i;

  const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|rocketmail|icloud|me|mac|outlook|hotmail|live|msn|aol|comcast|att|sbcglobal|bellsouth|verizon|charter|cox|earthlink|juno|protonmail|proton|pm|gmx|mail|inbox|zoho|yandex)\.[a-z.]+$/i;
  const REPLY_PREFIX = /^\s*(?:(?:re|aw|sv|antw|odp|r|fw|fwd|wg|tr|rv)\s*(?:\[\d+\])?\s*:\s*|\[?external\]?\s*:?\s+)+/i;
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
    s = String(s || '').split('\n').filter(l => /\bequipment\s*:/i.test(l) || !/\b(?:manager|dispatcher)\b/i.test(l) && (l.match(/\b(?:van|reefer|flat\s?bed|step\s?deck|hot\s?shot|power\s?only)s?\b/gi) || []).length < 3).join('\n');
    const m = s.match(/\bequipment\s*:\s*([A-Za-z0-9' ]{1,30})/i);
    const t = (m ? m[1] : s);
    if (m) { const c = m[1].trim().toUpperCase(); if (/HOT\s*SHOT|^HS\b/.test(c)) return 'hotshot'; if (/^(F|FD|FLAT)/.test(c)) return 'flatbed'; if (/^(V|VAN)/.test(c)) return 'van'; if (/^R/.test(c)) return 'reefer'; if (/^(SD|STEP)/.test(c)) return 'stepdeck'; }
    if (/\bhot\s*-?\s*shots?\b/i.test(t) || /\bHS\b/.test(t)) return 'hotshot';
    if (/\bstep\s*-?\s*decks?\b/i.test(t)) return 'stepdeck';
    if (/\bflat\s*-?\s*beds?\b|\bcoe?ne?stogas?\b|\bcong\b/i.test(t)) return 'flatbed';
    if (/\breefers?\b/i.test(t)) return 'reefer';
    if (/\bdry\s*-?\s*vans?\b|\b53'?\s*(?:ft)?\s*(?:dry\s*)?van\b|\btandem trailer\b|\bvan\s+(?:48|53)\s*(?:ft|'|’)/i.test(t)) return 'van';
    if (/\bbox\s*-?\s*trucks?\b|\bstraight\s*-?\s*trucks?\b/i.test(t)) return 'boxtruck';
    if (/\bsprinters?\b|\bcargo\s*vans?\b/i.test(t)) return 'sprinter';
    return '';
  }

  // the lane: subject first, then labeled lines (Origin / Pick Up ...), "from A to B", then one line (or two lines) naming two places
  const OFFICE = /\b(headquarter\w*|offices?|located|based|branch|terminal|we (?:are|have)|our)\b/i;
  function findLane(subject, text, top) {
    const ZIP = new RegExp(`\\b(?:${ST_ALT})\\b\\.?,?\\s+\\d{5}\\b`);
    const bare = s => tidyPlaces(s).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    let places = cityStates(bare(subject));
    if (places.length < 2) { const n = cityStates(bare(nick(subject))); if (n.length >= 2) places = n; }
    if (places.length < 2) { // "gary in to tulsa ok": small letters, no commas
      const w = bare(subject).match(/^\W*(?:load\s+(?:from\s+)?|from\s+)?([a-z][a-z.' ]{1,24}?),?\s+([a-z]{2})\s*(?:\bto\b|[-–—>→]+)\s*([a-z][a-z.' ]{1,24}?),?\s+([a-z]{2})(?![a-z])/i);
      if (w && STATES.has(w[2].toUpperCase()) && STATES.has(w[4].toUpperCase())) places = [{ city: titleCase(w[1]), state: w[2].toUpperCase(), at: 0 }, { city: titleCase(w[3]), state: w[4].toUpperCase(), at: 1 }];
    }
    if (places.length >= 2) return { places, where: 'subject' };
    const o = text.match(/(?:origin|pick\s*-?\s*up|\bPU|from)\s*:\s*([^\n]+)/i), d = text.match(/(?:\bdest(?:ination)?|drop\s*-?\s*off|deliver(?:y)?(?:\s*to)?|\bDEL|\bto)\s*:\s*([^\n]+)/i);
    const po = o && cityStates(bare(o[1]))[0], pd = d && cityStates(bare(d[1]))[0];
    if (po && pd) return { places: [po, pd], where: 'labels' };
    const body = bare(top || text);
    for (const l of body.split('\n').slice(0, 14)) {
      const cs = cityStates(l);
      if (cs.length < 2 || ZIP.test(l)) continue;
      // a short lane line ("Peotone, IL Morton, IL") or "from A to B" in a sentence, never "headquartered in Grand Rapids, MI and offices in Boise, ID"
      const between = l.slice(cs[0].at, cs[1].at);
      if (/\bto\s*$|(?:-|–|—|→|>)\s*$/i.test(between)) return { places: cs.length === 2 ? cs : cs.slice(0, 2), where: 'text' };
      if (l.trim().length <= 90 && !OFFICE.test(l)) return { places: cs, where: 'text' };
    }
    // one place per line, with dates or hours between them (copied out of the board)
    const solo = body.split('\n').map(l => l.trim()).slice(0, 14).filter(l => l && !ZIP.test(l)).map(l => { const c = cityStates(l); return c.length === 1 && l.length <= c[0].city.length + 22 ? c[0] : null; }).filter(Boolean);
    if (solo.length === 2 || solo.length === 3) return { places: solo, where: 'text' };
    if (places.length === 1 && solo.length === 1 && !samePlace(places[0], solo[0])) return { places: [places[0], solo[0]], where: 'text' };
    if (!places.length) places = body.split('\n').slice(0, 10).filter(l => !ZIP.test(l) && !OFFICE.test(l)).flatMap(cityStates);
    return { places, where: '' };
  }

  // subject + body of the open email -> what the carrier is asking about. inq.skip names a reason this is not a carrier's inquiry
  // (kept for the CLOSR bridge and older callers); the decision to show a bar is TR.gate.
  function parseInquiry(mail, store, now) {
    const rawSubject = clean(mail.subject || '');
    const subject = rawSubject.replace(REPLY_PREFIX, '');
    const from = (mail.from && mail.from.email || '').toLowerCase().trim();
    const whole = String(mail.body || ''), full = lite(whole);
    const text = newPart(full), { top, sig } = splitSig(text);
    const res = { subject, from, fromName: (mail.from && mail.from.name) || '', source: '', lane: null, stops: [], date: '', mc: '', dot: '', offer: null, postedRate: null, equipment: '', miles: null, ask: '', replied: false, skip: '',
      body: whole, text, top, sig, rawSubject, isReply: REPLY_PREFIX.test(rawSubject) && !/^\[?external/i.test(rawSubject), laneFrom: '', places: [] };
    const custs = (store && store.customers) || [], dom = from.split('@')[1] || '';
    const rule = (list, v) => (list || []).some(r => { try { return new RegExp(r, 'i').test(v); } catch (e) { return false; } }); // a bad rule never breaks reading
    // a customer known by @domain never covers free mail (gmail, yahoo...): most carriers write from those
    if (SKIP_SENDER.test(from)) res.skip = /@(?:[\w-]+\.)*fidefreight\.com$/i.test(from) ? 'your team' : 'not a carrier';
    else if (custs.some(c => { const k = String(c || '').toLowerCase(); return !!k && (k === from || (!!dom && !FREE_MAIL.test(dom) && k === '@' + dom)); })) res.skip = 'customer'; // SPOTR's customers: SPOTR handles their emails, never TRUCKR
    else if (rule(RULES.skipSenders, from)) res.skip = 'rule';
    else if (SKIP_SUBJECT.test(subject)) res.skip = 'not a load inquiry';
    else if (rule(RULES.skipSubject, subject)) res.skip = 'rule';
    // your own email (an outbound / prospecting email, or the sent copy): your signature is in the new part
    else if (/Collin Morrow\s*\n?[\s\S]{0,200}?(Business Development|collin@fidefreight\.com|313-484-3519)/i.test(text) && !/\bwrote:/i.test(text.slice(0, text.search(/Collin Morrow/i)))) res.skip = 'your own email';

    res.source = detectSource(subject, text);
    res.replied = QUOTED_US.test(full);
    const L = findLane(subject, text, top);
    res.places = L.places; res.laneFrom = L.where;
    if (L.where) {
      const p = L.places, last = p[p.length - 1];
      res.lane = { o: p[0], d: p.length > 2 && samePlace(p[0], last) ? p[p.length - 2] : last }; res.stops = p; // "A - B - A" is the run to B and back
    }
    const head = subject + '\n' + text.slice(0, 1500);
    { // the pickup day: the subject's first, then a labeled / "for 12/18" date, then the first date near the top
      const lab = head.match(new RegExp(`(?:pick\\s*-?\\s*up(?:\\s*date)?\\s*:?|for|by|on|at|available)\\s*(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(${DATE_TXT.source})`, 'i'));
      const d = (subject.match(DATE_TXT) || [])[0] || (lab && lab[1]) || (text.slice(0, 400).match(DATE_TXT) || [])[0] || '';
      res.date = parseDate(d, now);
    }
    if (!res.date) { const wd = head.slice(0, 600).match(/\b(?:for|on|this|next|pick(?:ing|s)?\s*up|pu|loading|ready)\s+((?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?)\b/i); if (wd) res.date = parseDate(wd[1], now); } // "for Friday" -> the coming Friday
    const mine = rawSubject + '\n' + text; // numbers come from the new part: a quoted thread can hold someone else's
    const mc = (mine.match(/\bM\.?C\.?\s*(?:#|No\.?|number|num|authority)?\s*(?:is\s+)?[:#=\-–]*\s*(?:is\s+)?#?\s*(?:MC)?\s*(\d{3}\s\d{3}(?!\d|[\s-]\d{4})|\d{4,8})\b/i) || full.match(/\bMC\s*(?:#|No\.?|number|num)?\s*(?:is\s+)?[:\-]?\s*#?\s*(\d{4,8})\b/i)); if (mc) res.mc = mc[1].replace(/\s/g, '');
    { const up = (subject + ' ' + text.slice(0, 400)).toUpperCase();
      res.refs = [...new Set((up.match(/\b[A-Z]{0,4}-?\d{5,10}[A-Z]?\b/g) || []).map(r => r.replace(/-/g, '')).filter(r => /[A-Z]/.test(r) || r.length >= 6))]; // a bare 5-digit number is a ZIP
      const named = up.match(/\b(?:LOAD|REF(?:ERENCE)?|POST(?:ING)?|ID)\s*(?:ID|NUMBER|NO\.?|#)?\s*[:#-]*\s*(\d{5,10})\b/); res.loadRef = named ? named[1] : ''; }
    const dot = (mine.match(/\b(?:U\.?S\.?\s*)?D\.?O\.?T\.?\s*(?:#|No\.?|number)?\s*(?:is\s+)?[:#=\-–]*\s*#?\s*(\d{5,8})\b/i) || full.match(/\b(?:US\s*)?DOT\s*(?:#|No\.?|number)?\s*[:\-]?\s*#?\s*(\d{5,8})\b/i)); if (dot) res.dot = dot[1];
    // "Origin: … Dest: … Rate: $2,400" is the post copied out of the board: that's your rate, not their offer
    const copied = /\b(?:origin|pick\s*up)\s*:/i.test(text) && /\b(?:dest(?:ination)?|drop\s*off)\s*:/i.test(text);
    const copiedRate = copied && text.match(/(?:^|\n|\s)(?:rate|pay(?:s|ing)?|price)\s*:\s*\$\s?(\d{1,2},?\d{3}|\d{3})(?:\.\d\d)?\b/i);
    const pr = head.match(/posted\s*rate\s*:?\s*\$\s?([\d,]{3,7})/i) || copiedRate || newPart(head).match(/\$\s?(\d{1,2},?\d{3}|\d{3})(?:\.\d\d)?\b(?![\d,])/); if (pr) res.postedRate = num(pr[1]);
    res.weights = (newPart(head).match(/\b\d{1,3},?\d{3}\s*(?:lbs?|#|pounds)/gi) || []).map(w => num(w.replace(/[^\d]/g, ''))).filter(Boolean);
    const offerTxt = copiedRate ? text.replace(copiedRate[0], ' ') : text;
    const of = readOffer(splitSig(offerTxt).top) || readOffer(subject);
    if (of) { res.offer = of; if (res.postedRate === of && !/posted\s*rate/i.test(head) && !copiedRate) res.postedRate = null; }
    else if (/\b(?:for|at)\s+(?:the\s+|your\s+)?posted(?:\s+(?:rate|price))\b|\bposted\s+(?:rate|price)\s+(?:works|is\s+(?:good|fine|ok))/i.test(top) && !/\?\s*$/.test((top.match(/[^\n.!?]*posted[^\n.!?]*[.!?]?/i) || [''])[0])) res.offer = 'posted';
    res.equipment = equipmentHint(text) && /\bequipment\s*:/i.test(text) ? equipmentHint(text) : equipmentHint(subject + '\n' + top) || equipmentHint(head);
    if (!res.equipment) { const c = subject.match(/^(V|VR|R|F|FD|SD|FSD|HS)\s+load\b/i) || (L.where === 'subject' && subject.slice(L.places[L.places.length - 1].at).match(/\s(VR|V|R|FSD|FD|F|SD|HS)(?=\s|$)/)); if (c) res.equipment = { V: 'van', VR: 'van', R: 'reefer', F: 'flatbed', FD: 'flatbed', FSD: 'flatbed', SD: 'stepdeck', HS: 'hotshot' }[c[1].toUpperCase()]; } // the board's own trailer code
    // "Akron, OH 49 mi Macon, GA": the miles between the cities are his empty miles, not the trip
    const mi = head.replace(/((?<![A-Z])[A-Z]{2})\s+\d[\d,]*\s*mi\b(?=\s+[A-Za-z][A-Za-z.' ]+,\s*[A-Z]{2}\b)/g, '$1').match(/(?:trip\s*miles\s*:?\s*)(\d[\d,]{1,4})|\b(\d[\d,]{1,4})\s*(?:loaded\s+)?(?:mi|miles?)\b(?!\s*(?:out|away|dh|deadhead|east|west|north|south)\b)/i); if (mi) res.miles = num(mi[1] || mi[2]);
    else if (L.where === 'subject') { const lead = subject.match(/^(\d{2,4})\s+[A-Za-z]/); if (lead) res.miles = num(lead[1]); } // DAT's list: "495 Akron, OH (106) Macon, GA"
    const asks = [];
    if (/straight\s*th?(?:ro)?u/i.test(top)) asks.push('deliver straight thru?');
    if (/flexible\s+rate|best\s+(?:rate|price)|max(?:imum)?\s+rate|rate\s*\?|your\s+rate|how\s+much|\bpay(?:s|ing)?\b/i.test(top)) asks.push('asking about rate');
    if (/commodity|what(?:'|’)?s?\s+(?:is\s+)?(?:shipping|the\s+freight)/i.test(top)) asks.push('asking commodity');
    if (/dimension|\bdims?\b/i.test(top)) asks.push('asking dims');
    if (/\btarps?\b[^\n.]{0,30}\?|need\s+tarps?|tarped/i.test(top)) asks.push('asking about tarps');
    if (/\b(?:pick\s*up|pu|del(?:ivery)?|drop)\b[^\n.?]{0,30}\b(?:times?|window|hours|appointment|date)\b[^\n]{0,20}\?|when\s+(?:is|does|do)\b[^\n.?]{0,40}\b(?:deliver|pick|load)/i.test(top)) asks.push('asking about times');
    res.ask = asks.join(' · ');
    // SPOTR can save a carrier on gmail as a customer by mistake. Their own MC or DOT number plus an ask or an offer on a load says carrier.
    if (res.skip === 'customer' && FREE_MAIL.test(dom) && /\b(?:M\.?C|D\.?O\.?T)\b\W{0,4}(?:no|number)?\W{0,3}\d{5,8}\b/i.test(text) && (res.offer || /\b(?:we|i)\s+(?:can|could|will)\s+(?:move|haul|run|cover|take|do)\b|\bstill\s+available\b|\bload\s+details?\b|\b(?:more\s+)?(?:details|info)\b/i.test(text))) res.skip = '';
    if (!res.skip && !carrierish(res)) res.skip = 'not a carrier inquiry';
    return res;
  }

  // ---------- which of your loads is it? ----------
  // "Springfeild" for "Springfield": one letter off (two in a long name), same state. Only for what a carrier typed, never to join two posts.
  function almost(a, b) {
    if (!a || !b || stateKey(a.state) !== stateKey(b.state)) return false;
    const x = cityKey(a.city), y = cityKey(b.city); if (x === y) return !!x;
    const max = Math.min(x.length, y.length) >= 10 ? 2 : Math.min(x.length, y.length) >= 6 ? 1 : 0;
    if (!max || Math.abs(x.length - y.length) > max || x[0] !== y[0]) return false;
    let p = Array.from({ length: y.length + 1 }, (_, i) => i);
    for (let i = 1; i <= x.length; i++) { const q = [i]; for (let j = 1; j <= y.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); p = q; }
    return p[y.length] <= max;
  }
  function wordIn(text, phrase) {
    const k = cityKey(phrase); if (!k) return false;
    return (' ' + cityKey(text) + ' ').includes(' ' + k + ' ');
  }
  const STATE_PAIR = /(?:^|[^A-Za-z,.])([A-Z]{2})\s*(?:to|TO|-|–|—|>|→|\/|->)\s*([A-Z]{2})(?![A-Za-z])/;
  function statePair(subject) { const m = String(subject || '').match(STATE_PAIR); return m && STATES.has(m[1]) && STATES.has(m[2]) ? [m[1], m[2]] : null; }
  const openEq = e => /flat|step|hot|conestoga/.test(e);
  function scoreLoad(inq, load, text) {
    let s = 0; const why = [];
    const picks = load.picks.length ? load.picks : [load.origin], drops = load.drops.length ? load.drops : [load.dest];
    if (inq.lane) {
      if (almost(inq.lane.o, load.origin)) { s += 50; why.push('pickup'); }
      else if (picks.some(p => almost(inq.lane.o, p))) { s += 45; why.push('pickup stop'); }
      else if (stateKey(inq.lane.o.state) === stateKey(load.origin.state)) s += 6;
      if (almost(inq.lane.d, load.dest)) { s += 50; why.push('delivery'); }
      else if (drops.some(p => almost(inq.lane.d, p)) || picks.some(p => almost(inq.lane.d, p))) { s += 45; why.push('delivery stop'); }
      else if (stateKey(inq.lane.d.state) === stateKey(load.dest.state)) s += 6;
    } else {
      // no clean lane in the email ("TROUTDALE TO OROVILLE", "OR to CA"): look for the load's cities / states in it
      const oc = wordIn(text, load.origin.city), dc = wordIn(text, load.dest.city);
      if (oc) { s += 40; why.push('pickup city'); }
      if (dc) { s += 40; why.push('delivery city'); }
      const pair = statePair(inq.subject);
      if (pair) { if (!oc && pair[0] === stateKey(load.origin.state)) s += 12; if (!dc && pair[1] === stateKey(load.dest.state)) s += 12; }
      else {
        const st = new Set((text.match(/\b[A-Z]{2}\b/g) || []).filter(x => STATES.has(x)));
        if (!oc && st.has(stateKey(load.origin.state))) s += 12;
        if (!dc && st.has(stateKey(load.dest.state))) s += 12;
      }
    }
    if (inq.date && load.pickupDate) { if (inq.date === load.pickupDate) { s += 10; why.push('date'); } else s -= Math.min(10, Math.abs(new Date(inq.date) - new Date(load.pickupDate)) / 864e5 * 2); }
    if (inq.source === 'truckstop' && load.boards.length && !load.boards.includes('truckstop')) s -= 15;
    if (inq.source === 'dat' && load.boards.length && !load.boards.includes('dat')) s -= 15;
    if (inq.equipment && load.equipment) { if (inq.equipment === load.equipment) s += 5; else if (openEq(inq.equipment) !== openEq(load.equipment)) s -= 10; }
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
  // up on both boards with two rates: the carrier gets the rate of the board they saw
  function asSeen(inq, m) {
    const src = inq && inq.source; if (src !== 'dat' && src !== 'truckstop') return m;
    const swap = l => l && l.rates && !l.rateEdited && src in l.rates && l.rates[src] !== l.rate ? Object.assign({}, l, { rate: l.rates[src] }) : l;
    const ranked = m.ranked.map(r => { const l = swap(r.load); return l === r.load ? r : Object.assign({}, r, { load: l }); }), i = m.ranked.findIndex(r => r.load === m.best);
    return Object.assign({}, m, { ranked, best: i >= 0 ? ranked[i].load : m.best });
  }
  function match(inq, book) {
    const text = [inq.subject, inq.top != null ? inq.top : splitSig(newPart(inq.body || '')).top].join('\n'); // a city in the signature is where they are, not the load
    // the carrier quoted your load / trip number: that load, whatever else the email says
    const norm = r => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const said = (inq.refs || []).filter(r => r !== norm(inq.mc) && r !== norm(inq.dot));
    const named = r => said.includes(norm(r)) || (!!inq.loadRef && norm(r).replace(/^LOAD/, '') === inq.loadRef);
    if (said.length || inq.loadRef) {
      const hits = (book || []).filter(l => (l.refs || [l.ref]).some(r => r && norm(r).length >= 5 && named(r)));
      if (hits.length === 1) return asSeen(inq, { ranked: [{ load: hits[0], s: 200, why: ['reference ' + (hits[0].refs || [hits[0].ref]).find(r => r && named(r))] }], best: hits[0], sure: true });
    }
    const ranked = (book || []).filter(l => l && l.origin && l.dest).map(load => Object.assign({ load }, scoreLoad(inq, load, text))).filter(r => r.s > 15).sort((a, b) => b.s - a.s);
    const top = ranked[0], hasBoth = r => r.why.some(w => /^pickup/.test(w)) && r.why.some(w => /^delivery/.test(w));
    let sure = !!top && (top.s >= 85 || (top.s >= 60 && (!ranked[1] || top.s - ranked[1].s >= 20)));
    if (inq.lane && top) { // a lane in the email: both its ends have to fit. One right city plus a matching date is another load.
      sure = hasBoth(top);
      if (sure && ranked[1] && hasBoth(ranked[1]) && top.s - ranked[1].s < 10) sure = false; // same lane, two loads: you pick
    }
    // no lane in the email: only pick a load when BOTH its cities are named (a city in a signature or address isn't enough)
    if (sure && !inq.lane && !(top.why.includes('pickup city') && top.why.includes('delivery city'))) sure = false;
    // "OR to CA" in the subject: the only load you have up between those two states
    if (!sure && top && !inq.lane && statePair(inq.subject)) { const p = statePair(inq.subject), on = ranked.filter(r => stateKey(r.load.origin.state) === p[0] && stateKey(r.load.dest.state) === p[1]); if (on.length === 1 && on[0] === top) { sure = true; top.why.push('states'); } }
    if (!sure && top && inq.lane) {
      const side = r => (r.why.includes('delivery') || r.why.includes('delivery stop')) && stateKey(inq.lane.o.state) === stateKey(r.load.origin.state)
        || (r.why.includes('pickup') || r.why.includes('pickup stop')) && stateKey(inq.lane.d.state) === stateKey(r.load.dest.state);
      if (side(top) && !ranked.slice(1).some(r => r.s >= 40)) { sure = true; top.why.push('nearby city'); }
    }
    return asSeen(inq, { ranked: ranked.slice(0, 8), best: sure ? top.load : null, sure });
  }

  // ---------- is this a carrier asking about a load you posted? ----------
  // What ties the email to a post (the load number, both cities, one city + the right state) and what it asks (details, the rate, an offer).
  // An MC number, "dispatch" or a city in a signature is never a reason by itself.
  const QUOTED_US = /(?:From:\s*[^\n]*(?:Collin Morrow|@fidefreight\.com))|(?:Collin Morrow|@fidefreight\.com)[^\n]{0,60}\s*(?:\n[^\n]{0,60})?\bwrote:/i;
  const TEMPLATE = /from\s+load\s+posted\s+on|load-details-email-template|\btrip\s*miles\s*:|\b(?:post(?:ed|ing)?|found|seen|saw|see|listed|load)\s+(?:it\s+|this\s+|your\s+(?:load|post(?:ing)?)\s+)?on\s+(?:the\s+)?(?:dat|truckstop|load\s*board|loadlink|123\s*loadboard)\b|\b(?:saw|seen|see|found|came\s+across|noticed)\s+(?:that\s+)?(?:your|this|the|you\s+(?:have|posted))\b[^\n.]{0,60}\b(?:load|post(?:ing|ed)?|freight)\b|\byou(?:'re|\s+are|\s+have)?\s+post(?:ed|ing)\b/i;
  const TEMPLATE_SUBJ = /\b(?:load\s+inquiry|posted\s+load|load\s+posted|inquiry\s*[-:|]|reference\s*id\b)|,\s*[A-Z]{2}\s+to\s+.+,\s*[A-Z]{2}\s+for\s+\d{1,2}\/\d{1,2}/i;
  const OPEN_ASK = /\bdo\s+you\s+(?:guys\s+)?(?:still\s+)?need\s+(?:a\s+|this\s+|it\s+)?(?:truck|carrier|driver|covered|\w+\s+truck)\b|\b(?:still\s+)?moving\s+this\b|\b(?:still|is\s+(?:this|it|that|the|your)(?:\s+(?:\w+\s+){0,3}(?:load|lane|one|freight|shipment))?)\s+(?:still\s+)?(?:avail\w*|open|there|good|up|active|moving|on\s+the\s+board)|\bload\s+avail\w*|\bavail\w*\s*\?|\bstill\s+(?:have|need|got|looking|trying|available|open)\b|\b(?:has|have|was|is|did)\s+(?:this|it|that|the|your)\b[^\n.?]{0,30}\b(?:covered|booked|gone|taken|moved)\b[^\n.]{0,12}\?|\b(?:is\s+)?(?:it|this)\s+covered\s*\?/i;
  const DETAIL = '(?:details?|info(?:rmation)?|specifics|particulars|specs)';
  const DETAIL_ASK = new RegExp(`(?:^|\\n)[^\\n]{0,24}\\b${DETAIL}\\s*(?:pls|plz|please|\\?|$|\\n)|\\b(?:more|full|complete|load|any|all|share|send|provide|get|have|need|give|want|know|with|see|please|pls|the)\\b[^\\n.?!]{0,40}\\b${DETAIL}\\b|\\b(?:tell|let)\\s+(?:me|us)\\s+(?:know\\s+)?(?:more|about)\\b|\\bknow\\s+more\\b`, 'i');
  const RATE_ASK = /\b(?:the\s+)?(?:best|most|max)\s+you\s+(?:can|could)\b|\b(?:best|target|max(?:imum)?|top|your|posted|flexible|the|a|what|current|good)\s+(?:\w+\s+)?(?:rate|price|pay)\b|\brate\s*(?:\?|pls|plz|please)|\bhow\s+much\b|\bwhat(?:'|’)?s?\s+(?:does|do|is|are|you|u)?\b[^\n.?]{0,25}\b(?:pay(?:s|ing)?|rate|offer(?:ing)?)\b|\b(?:it|this|load)\s+pay(?:s|ing)?\b|\bpaying\s*\?/i;
  const FREIGHT_ASK = /\bwhat(?:'|’)?s?\b[^\n.?]{0,30}\b(?:shipping|commodity|weight|dims?|dimensions?|length|freight|pick\s*-?up|hauling|requirements?|equipment)\b|\b(?:commodity|weight|dims?|dimensions?|length|tarps?|times?|window|hours|appointments?|requirements?)\s*\?|\bwhen\s+(?:is|does|do|can|will|it)\b[^\n.]{0,60}\b(?:pick|deliver|load|ready|drop|ship)\w*|\bis\s+(?:it|this)\s+(?:a\s+)?(?:full|partial|tarp\w*|legal|clean|new|used|fcfs|appointment|appt)\b/i;
  const WANTS = /\binterested\b(?!\s+in\s+(?:working|partner|doing|any|becoming|hauling|a\s+))|\b(?:i|we|to|can|will|could|would|let'?s|like\s+to)\s+(?:\w+\s+){0,2}(?:book|take|cover|haul|grab|do|run)\s+(?:it|this|that|your|the)\b|\bbook\s+(?:it|this|me|us)\b/i;
  const LOAD_REF = /\b(?:this|your|the|that|above|mentioned|posted)\s+(?:[\w.,]+\s+){0,5}(?:load|lane|post(?:ing)?|freight|shipment)\b|\bload\s+(?:from|picking|going|in|out\s+of)\b/i;
  const TRUCK_SAID = /\b(?:i|we)\s+(?:do\s+|also\s+|currently\s+|just\s+)?(?:have|got|had|can\s+(?:have|send|get|cover|pick|take|haul|do|load|be\s+there))\b|\b(?:i|we)(?:'|’)?ve\s+got\b|\b(?:truck|driver|flatbed|hotshot|van|conestoga|step\s*deck|reefer|rgn|lowboy|unit)s?\s+(?:is\s+|are\s+|will\s+be\s+)?(?:empty|available|ready|sitting|near|close|in|at|there)\b|\b(?:empty|ready|available)\s+(?:truck|driver|now|today|tomorrow|in|near|at|for)\b|\bcan\s+(?:pick|load|deliver|make\s+it|be\s+there)\b|\bcall\s+(?:me|us|back)\b|\bgive\s+(?:me|us)\s+a\s+call\b|\blet'?s\s+(?:do|book|get|move)\b/i;
  // a load that is already booked: status, numbers, paperwork
  const BOOKED_SOFT = /\brate\s*-?\s*con(?:firmation|f|s)?\b|\bratecon\b|\bdriver\s+(?:is\s+)?(?:\w+\s+)?(?:unloading|waiting|running|deliver\w*|rolling|here|late)\b/i; // said in first emails too ("2,600 works, send the rate con")
  const DRIVER_LINES = /\bdriver(?:'s)?\s*(?:name|phone|number|cell)?\s*[:#]|\b(?:truck|tractor|trailer|plate|unit)\s*(?:number|no\.?)?\s*[:#]*\s*\d/gi;
  const BOOKED = /\brate\s*-?\s*con(?:firmation)?\b[^\n.]{0,20}\b(?:attached|signed|back)\b|\bload\s+tender\b|\bsigned\b[^\n.]{0,30}\b(?:attached|copy|rc|rate|confirmation|back)\b|\b(?:pick\s*-?\s*up|pu|p\/u|delivery|del|appointment|appt|release|po)\s*(?:numbers?(?!\s+of\b)|no\.|#s?)(?![a-z])|\bdriver(?:'|’)?s?\s+(?:info(?:rmation)?|name|phone|cell|number|contact|details)\b|\bdriver\s+(?:(?:is|was|has|got|will\s+be|just|already|been)\s+)+(?:\w+\s+)?(?:loaded|on\s*-?\s*site|at\s+(?:the\s+)?(?:shipper|receiver|pick|deliver|consignee)|en\s*route|on\s+(?:the\s+|his\s+)?way|checked|delayed|stuck|under\s+load|arriv\w*)\b|\b(?:has|have|was|were|got|is|are|been)\s+(?:been\s+)?(?:now\s+)?(?:loaded|delivered|unloaded|picked\s+up|dispatched)\b(?![^\n.]{0,30}\?)|\b(?:loaded|unloaded|delivered)\s+(?:and|at\s+\d|this\s+morning|yesterday|on\s+time|successfully|empty)\b|\bcheck(?:ed)?\s*-?\s*(?:in|out|calls?)\b(?!\s+(?:with|on\s+(?:this|the|your|if)))|\btracking\b(?![^\n.]{0,40}\?)|\bmacropoint\b(?![^\n.]{0,40}\?)|\bfourkites\b|\bcurrent\s+loc(?:ation)?\b|\b(?:detention|lumper|layover|TONU)\b(?![^\n.]{0,40}\?)|\btruck\s+order(?:ed)?\s+not\s+used\b|\bproof\s+of\s+delivery\b|\bPODs?\b|\bBOLs?\b|\bbill\s+of\s+lading\b|\b(?:fell|fall|falling)\s+(?:off|through)\b|\bbr(?:oke|eak(?:ing)?)\s*-?\s*down\b|\breschedul\w*|\brunning\s+(?:late|behind)\b|\bour\s+(?:booked|current|next)\s+load\b/i;
  // someone following a shipment (a customer, a warehouse), not a truck asking for one
  const FOLLOW_UP = /\bcustomer\s+(?:said|says|wants|needs|asked|is)\b|\bplease\s+see\s+(?:the\s+)?attached\b|\b(?:see|find)\s+attached\b|\battached\s+(?:is|are)\b|\bnew\s+order\b|\b(?:an?|any|the)\s+(?:\w+\s+)?updates?\b(?!\s+(?:on\s+)?(?:rate|price))|\bupdate\s+the\b|\b(?:moved|pushed|pushing|changed)\s+(?:back\s+)?(?:to|out|until|the)\b|\bstill\s+on\s+(?:for|track|schedule)\b|\bneeds?\s+(?:to\s+be\s+|this\s+)?(?:picked\s+up|delivered|moved|shipped)\b|\bneeds?\s+to\s+(?:deliver|ship|pick|move|go)\b|\bwhen\s+will\s+(?:it|this|the\s+(?:truck|driver|load|shipment))\s+(?:deliver|arrive|be|get|pick)\b|\b(?:where\s+is|who\s+is)\s+the\s+(?:truck|driver|load|carrier)\b|\bour\s+(?:warehouse|dock|plant|shipping|facility|customer)\b|\b(?:is|did|has)\s+the\s+(?:truck|driver|carrier)\b/i;
  // an answer in a conversation, with the thread above it folded away or its RE: missing
  const CONVO = /^\W*(?:(?:ok(?:ay)?|k|sounds\s+good|received|got\s+it|got\s+(?:him|her|them)|10-4|copy(?:\s+that)?|no|nope|yes|yeah|yep|yes\s*sir|sure|perfect|great|awesome|will\s+do|sorry|any\s+(?:luck|word|news))\b|\?{2,}|\S+\s+\S+\s+reacted\s+via\b)|\breacted\s+(?:via|to)\b/i;
  const PAPERWORK = /\binvoices?\b|\bfactoring\b|\bquick\s*pay\b|\bremit\w*|\bpayments?\b|\bpast\s+due\b|\bnotice\s+of\s+assignment\b|\bcertificate\s+of\s+insurance\b|\bCOI\b|\bW-?9\b|\b(?:carrier|set\s*-?\s*up|our)\s+packet\b|\bonboard\w*|\bset\s+(?:us|me)\s+up\b|\b(?:get|become|be)\s+(?:set\s*up|approved|added)\b|\bcarrier\s+(?:profile|agreement|list|network)\b/i;
  const SHIPPER = /\bplease\s+(?:provide\s+(?:a|your|us\s+with)?\s*)?(?:quote|pricing)\b|\b(?:can|could|would)\s+(?:you|i|we)\s+(?:please\s+)?(?:quote|price|get\s+(?:a\s+)?(?:quote|pricing|price))\b|\bquote\s+(?:requests?|this|these|the\s+following|me|us|for|on|needed|pls|please)\b|\b(?:need|want|looking\s+for|requesting|request)\s+(?:a|an|your|some)?\s*(?:\w+\s+)?(?:quotes?|pricing)\b|\b(?:need|get|requesting)\s+(?:a|an)\s+(?:\w+\s+)?(?:rate|price)\b|\b(?:cover|move|haul|handle|run|do|get)\s+(?:this|it|that|these)(?:\s+one)?\s+for\s+(?:me|us)\b|\brate\s+can\s+you\s+(?:do|move|haul|run)\s+(?:this|it)\s+for\b|\bneed\s+(?:it|this|them)\s+(?:there|delivered|picked)\b|\bcan\s+(?:we|you)\s+get\s+(?:this|it)\s+(?:picked|delivered|moved|covered)\b|\brates?\s+(?:for|on)\s+(?:the\s+following|these)\b|\blooking\s+to\s+ship\b|\bready\s+to\s+ship\b|\b(?:freight|load|material|products?|orders?|shipments?|pallets?|skids?)\b[^\n.]{0,30}\bready\s+for\s+pick\s*-?up\b|\brate\s+requests?\b|\brequest\s+for\s+(?:a\s+)?rates?\b|\bpick\s*-?up\s+address\b|\bship\s+(?:to|from|date)\b|\bplease\s+(?:book|schedule|arrange|send\s+(?:a|me\s+a)\s+truck)\b|\bLTL\b|\bspot\s+(?:loads?|quotes?|bids?)\b|\bfreight\s+(?:quote|rate)\b|\b(?:price|cost|rate|quote)\b[^\n.?]{0,24}\bto\s+(?:move|ship|deliver)\b|\btarget\s+(?:rate|price)?\s*:?\s*\$|\btarget\s+is\b/i;
  // what a shipper writes out and a carrier never does: piece sizes, pallet counts, dock hours, PO numbers, site contacts
  const FREIGHT_SPEC = [/\b\d{1,3}(?:\.\d+)?\s*["”']?\s*[LWH]?\s*x\s*\d{1,3}(?:\.\d+)?\s*["”']?\s*[LWH]?\s*x\s*\d{1,3}/i, /\b\d+\s*(?:pallets?|skids?|plts?|pcs|pieces|cartons|ctns|crates?|bundles)\b/i, /\b(?:dock|receiving|shipping|warehouse)\s+hours\b|\bfirst\s+come\s+first\s+serve/i, /\bP\.?O\.?\s*(?:#|numbers?|no\.)?\s*:?\s*\w{0,3}\d{4,}/i, /\b\d{1,2}[,.]?\d{3}\s*(?:lbs?|pounds|#)/i, /(?<!\b(?:truck|driver|we|is|are|be|unit|rig|i'm|and)\s+)\bready\s+(?:at|on|by|\d)/i, /\bcontact\s*:|\bdriver\s+instructions\b/i, /\b(?:total|gross|net)\s+weight\b/i, /\bcommodity\s*:\s*\w|\bNMFC\b|\bfreight\s+class\b|\bvalue\s*:\s*\$/i, /\bship(?:per|s)?\s*(?:from|to)?\s*:|\bconsignee\b|\bdeliver\s+to\s*:/i];
  const LOADS_OFFERED = /\b(?:we|i)\s+(?:currently\s+|also\s+)?have\s+(?:a|an|another|the\s+following|several|some|multiple|two|three|\d+)\s+(?:\w+\s+){0,2}(?:loads?|shipments?|orders?)\b|\bavailable\s+loads\b|\bloads\s+(?:are\s+)?available\b|(?<!\byou\s+(?:still\s+|guys\s+|all\s+)?)\bneed(?:ing)?\s+(?:a|an|some|\d+)?\s*(?:\w+\s+)?(?:trucks?|carriers?|coverage)\s+(?:for|on|to|from|in|out|asap|today|tomorrow)\b|(?<!\byou\s+(?:still\s+|guys\s+|all\s+)?)\b(?:looking\s+for|need)\s+(?:a\s+)?(?:truck|carrier)s?\b|\bcoverage\s+needed\b|\bnew\s+loads?\s+(?:for|list|added)\b|\b(?:regular|dedicated|recurring)\s+(?:freight|lanes?|loads?|runs?)\b|\binterested\s+in\s+(?:bidding|quoting)\b|\bload\s+list\b|\btrucks?\s+in\s+hand\b|\bopen\s+loads?\b/i;
  const CAPACITY = /\b(?:any|other|more|future|upcoming|additional|regular|consistent|steady)\s+(?:available\s+|outbound\s+|inbound\s+)?(?:loads?|freight|lanes?|shipments?)\b|\b(?:if|when(?:ever)?|in\s+case)\s+you\s+(?:have|get|need|ever)\b|\blooking\s+for\s+(?:a\s+|some\s+|your\s+)?(?:\w+\s+)?(?:loads?|freight|lanes?|reloads?|work|partner\w*)\b|\bneed\s+(?:a\s+)?(?:re)?loads?\b|\bdo\s+you\s+have\s+(?:any(?:thing)?|a\s+load|loads?|something)\b|\b(?:our|following|these|my|several|multiple|\d+)\s+(?:available\s+|empty\s+)?trucks\b|\btrucks\s+(?:are\s+|will\s+be\s+)?(?:available|empty|ready)\b|\bavailable\s+(?:trucks|equipment|capacity|units|drivers)\b|\bcapacity\b|\bwe\s+(?:specialize|offer|provide|operate|run|service|are\s+an?\s+(?:asset|carrier|trucking|family))\b|\bour\s+(?:services|fleet|company|team\s+(?:can|is))\b|\b(?:work|working|partner\w*|do\s+business)\s+(?:with\s+you|together)\b(?=[^\n]*\bfuture\b)|\bpreferred\s+(?:carrier|lanes?)\b/i;
  const BULK = /\bunsubscribe\b|\bopt[\s-]*out\b|\bview\s+(?:this\s+(?:email\s+)?)?in\s+(?:your\s+)?browser\b|\bmanage\s+(?:your\s+)?(?:email\s+)?preferences\b|\bwebinar\b|\bfree\s+trial\b|\b(?:book|schedule)\s+a\s+(?:demo|call\s+with)\b|\bnewsletter\b|\b(?:job|career)\s+(?:opening|opportunit|offer|alert)\w*|\bwe(?:'|’)?re\s+hiring\b|\bapply\s+now\b|\bmy\s+resume\b|\bdo\s+not\s+reply\s+to\s+this\b|\bautomated\s+(?:message|email|notification)\b/i;
  const CARRIER_NAME = /truck|transp|transit|trans\b|logist|express|xpress|expedit|dispatch|carrier|haul|cargo|hot\s*shot|flatbed|lines\b|freight|fleet|enterpri|trans(?:llc|inc|corp|co)\b/i;
  const FILLER = new Set('load loads lane from to for on in at the a an your this is it of and or with about inquiry inquiries posted posting post reference referenceid ref id info information details detail please pls plz still available availability dh dho dhd deadhead o d v f r fd vr sd hs po rgn van dry flatbed flat bed hotshot hot shot step deck stepdeck reefer conestoga truck empty now today tomorrow need needs more rate best mi mile miles loaded full partial ftl ltl pu del pickup pick up delivery drop off team teams hi hello hey mc dot dat truckstop loadboard board asap ready interested looking i we have can you do us usa regarding asking question request offer feet ft lbs k legal tarp tarps tarped no mon tue wed thu fri sat sun monday tuesday wednesday thursday friday saturday sunday jan feb mar apr may jun jul aug sep oct nov dec dic ene'.split(' '));

  // the subject is just the lane ("Akron, OH (106) Macon, GA 12/18 V"), give or take a couple of words such as the carrier's name
  function laneSubject(inq) {
    const s0 = tidyPlaces(cityStates(inq.subject).length < 2 ? nick(inq.subject) : inq.subject).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    let places = cityStates(s0), s = s0; if (places.length < 2 && inq.laneFrom === 'subject') places = inq.places;
    places.forEach(p => { s = s.replace(new RegExp(p.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '\\.?\\s*,?\\s*' + p.state, 'i'), ' '); });
    const pair = statePair(inq.subject); if (pair && places.length < 2) s = s.replace(STATE_PAIR, ' ');
    const left = (s.match(/[A-Za-z][A-Za-z'’]+/g) || []).filter(w => !FILLER.has(w.toLowerCase()));
    // "Troutdale to Oroville": two names and nothing else
    const two = !places.length && !pair && s.trim().match(/^(?:load\s+)?(?:from\s+)?([A-Za-z][A-Za-z.' ]{2,24}?)\s+(?:to|TO|-|–|→|>)\s+([A-Za-z][A-Za-z.' ]{2,24}?)(?:\s+(?:for|on)?\s*[\d/]+)?$/);
    const name = x => { const w = x.trim().toLowerCase().split(/\s+/); return w.length <= 3 && !w.some(y => STOP_WORDS.has(y) && !/^(?:the|la|st)$/.test(y) || FILLER.has(y)); };
    return { cities: !!two && name(two[1]) && name(two[2]), lane: places.length >= 2, pair: !!pair, only: (places.length >= 2 || !!pair) && left.length <= 3, left: left.length };
  }
  const wordsIn = s => (String(s || '').replace(/\b(?:MC|US\s*DOT|DOT)\b[\s#:.\-–]*[\d ]*/gi, ' ').match(/[A-Za-z]{2,}/g) || []).length;

  function evidence(inq) {
    const top = (inq.top != null ? inq.top : splitSig(newPart(inq.body || '')).top).slice(0, 6000), text = (inq.text != null ? inq.text : newPart(inq.body || '')).slice(0, 8000);
    const said = inq.subject + '\n' + top, ls = laneSubject(inq);
    const id = !!(inq.mc || inq.dot), named = CARRIER_NAME.test(inq.from + ' ' + inq.fromName);
    const e = { top, text, ls, id, named, words: wordsIn(top),
      board: TEMPLATE.test(text), template: TEMPLATE.test(text) || TEMPLATE_SUBJ.test(inq.rawSubject || inq.subject),
      open: OPEN_ASK.test(said), detail: DETAIL_ASK.test(top) || DETAIL_ASK.test(inq.subject), rate: RATE_ASK.test(top), freight: FREIGHT_ASK.test(top), ref: LOAD_REF.test(said), want: WANTS.test(said), offer: !!inq.offer, truck: TRUCK_SAID.test(top) };
    e.ask = e.open || e.detail || e.rate || e.freight || e.offer || e.want;
    e.quiet = e.words <= 10; e.blank = e.words <= 3;
    e.bodyLane = !!inq.lane && inq.laneFrom === 'text' && e.words <= 12; // the body is little more than the lane
    e.spec = FREIGHT_SPEC.filter(re => re.test(text)).length;
    e.shipper = SHIPPER.test(said) || (e.spec >= 2 && !e.id && !e.template); e.loads = LOADS_OFFERED.test(said); e.booked = BOOKED.test(said) || (text.match(DRIVER_LINES) || []).length >= 2; e.softBooked = BOOKED_SOFT.test(said); e.follow = FOLLOW_UP.test(said); e.convo = CONVO.test(top);
    // a list of loads or trucks names many places
    e.nPlaces = new Set(text.split('\n').slice(0, 60).flatMap(cityStates).map(p => p.city + p.state)).size;
    e.paper = PAPERWORK.test(said); e.capacity = CAPACITY.test(said); e.bulk = BULK.test(lite(inq.body || text));
    return e;
  }
  // without looking at your posts: could a carrier have written this?
  function carrierish(inq) {
    const e = evidence(inq);
    if ((e.shipper || e.loads) && !e.template && !e.id) return false;
    return e.template || e.ask || e.id || e.ref || (e.ls.only && (e.quiet || e.truck));
  }

  // your customers' names are on your loads: an email from zenithmill.com about "Zenithmill Steel LLC" freight is the customer's, not a carrier's
  function bookCustomer(from, book) {
    const dom = String(from || '').split('@')[1] || ''; if (!dom || FREE_MAIL.test(dom)) return false;
    const lab = dom.split('.').slice(0, -1).pop().replace(/[^a-z0-9]/g, ''); if (lab.length < 4) return false;
    return (book || []).some(l => [l.customer, l.sf && l.sf.customer].some(c => {
      const w = String(c || '').toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean); if (!w.length) return false;
      const all = w.join('');
      return w[0] === lab || (lab.length >= 6 && all.startsWith(lab)) || (w.length > 1 && (w[0] + w[1]).length >= 7 && lab.startsWith(w[0] + w[1]));
    }));
  }
  const convKey = (subject, from) => clean(subject || '').replace(REPLY_PREFIX, '').trim().toLowerCase() || (from ? '~' + String(from).toLowerCase() : '');

  const WHY = {
    customer: "This is a customer's email.", team: 'This is from your own team.', own: 'You wrote this one.', notice: 'This is a notice, not a carrier writing to you.', rule: 'Emails like this are set to stay quiet.',
    muted: 'You muted this one.', reply: 'This is a reply, not a first email.', answered: 'You already answered in this thread.', subject: 'The subject is not about a posted load.',
    booked: 'This is about a load that is already booked.', shipment: "This doesn't read like a carrier asking for a load.", other: 'This was sent to a teammate, not to you.', paperwork: 'This is about paperwork or setup.', quote: 'This looks like someone asking you for a quote.', loads: 'This is someone offering loads.',
    bulk: 'This is a mass email.', capacity: 'This is a carrier looking for any load, not one of yours.', nolane: 'No load or lane is named in this email.', weak: 'Nothing here asks about a load you posted.',
    sender: "Outlook hasn't shown who sent this yet.", match: 'A carrier is asking about a load you posted.', lane: 'A carrier is asking about a lane. No post of yours matches it yet.' };
  function gate(inq, m, ctx) {
    ctx = ctx || {}; inq = inq || {}; m = m || {}; const signals = [];
    const out = (show, code, score, why) => ({ show, why: why || WHY[code], code, score: Math.round(score || 0), signals });
    // who it is from
    const team = /@(?:[\w-]+\.)*fidefreight\.com$/i.test(inq.from || '');
    if (inq.skip === 'customer') return out(false, 'customer', -100);
    if (inq.skip === 'your team' || team) return out(false, /^collin@/i.test(inq.from) ? 'own' : 'team', -100);
    if (inq.skip === 'your own email') return out(false, 'own', -100);
    if (inq.skip === 'not a carrier') return out(false, 'notice', -100);
    if (inq.skip === 'rule') return out(false, 'rule', -100);
    const mu = ctx.muted || {}, conv = ctx.conv || convKey(inq.rawSubject || inq.subject, inq.from);
    const to = (ctx.to || []).map(x => String(x || '').toLowerCase()).filter(x => /@/.test(x));
    if (to.some(x => /@(?:[\w-]+\.)*fidefreight\.com$/.test(x)) && !to.some(x => /^collin(?:\.morrow)?@/.test(x))) return out(false, 'other', -90);
    if (((mu.convs || {})[conv + '|' + inq.from]) || ((mu.convs || {})[conv]) || ((mu.senders || {})[inq.from])) return out(false, 'muted', -100);
    // only the first email
    if (inq.isReply || ctx.reply) return out(false, 'reply', -90);
    if (inq.replied || ctx.answered) return out(false, 'answered', -90);

    const e = evidence(inq);
    if (!inq.from && !e.id && !e.board) return out(false, 'sender', -20); // could be a customer's
    const rk = m.ranked || [], best = m.best || null, r0 = rk[0], why0 = (r0 && r0.why) || [];
    const has = (w, re) => (w || []).some(x => re.test(x));
    const both = r => !!r && has(r.why, /^pickup/) && has(r.why, /^delivery/), exact = has(why0, /^reference/);
    const tie = exact || both(r0) || !!best, oneCity = has(why0, /^(?:pickup|delivery)/);
    const pair = statePair(inq.subject), lane = !!inq.lane || !!pair || both(r0);
    if ((RULES.skipText || []).some(r => { try { return new RegExp(r, 'i').test(inq.subject + '\n' + e.top); } catch (x) { return false; } })) return out(false, 'rule', -100); // phrases added from GitHub
    // evidence, for the score and the popup
    const add = (on, n, label) => { if (on) { signals.push(label); return n; } return 0; };
    let score = add(exact, 60, 'load number') + add(!exact && both(r0), 50, 'both cities match a post') + add(!exact && !both(r0) && !!best, 35, 'near one of your posts') + add(!tie && !!inq.lane, 15, 'names a lane') + add(!tie && !inq.lane && !!pair, 8, 'names two states')
      + add(e.template, 30, 'sent from a load board') + add(e.open, 25, 'asks if it is available') + add(e.detail, 20, 'asks for details') + add(e.rate, 15, 'asks about the rate') + add(e.freight, 15, 'asks about the freight') + add(e.offer, 20, 'makes an offer') + add(e.want, 15, 'wants the load') + add(!e.want && e.ref, 8, 'talks about the load')
      + add(e.truck, 8, 'has a truck') + add(e.ls.only, 15, 'subject is the lane') + add(e.id, 8, 'MC or DOT number') + add(!e.id && e.named, 3, 'carrier name');
    const no = (code, n) => { signals.push('against: ' + code); return out(false, code, score - n); };
    const asked = e.open || e.detail || e.rate || e.freight || e.offer || e.want, laneAsk = lane && (e.ls.only || tie || inq.laneFrom === 'subject' || e.bodyLane);

    if (!e.id && !e.board && bookCustomer(inq.from, ctx.book)) return no('customer', 80);
    if (inq.skip === 'not a load inquiry') {
      const numberOnly = !SKIP_SUBJECT.test(inq.subject.replace(/\bload[\s-]*#?\s*\d{5,}\b/ig, ' ')); // "Load 100001 still available?"
      if (!(numberOnly && (e.open || e.board) && !e.booked)) return no('subject', 60);
    }
    if (e.booked && !e.board && !(e.open && e.id)) return no('booked', 60);
    if (e.softBooked && !e.board && !(laneAsk && (e.open || e.detail || e.rate || e.freight || e.offer))) return no('booked', 50);
    if (e.follow && !e.board && !(e.id && (asked || e.ls.only && e.quiet))) return no('shipment', 50);
    if (e.convo && !e.board && !e.open && !e.detail) return no('reply', 50);
    if (e.loads && !e.board) return no('loads', 60);
    if (e.shipper && !e.board && !(e.id && laneAsk && asked) && !(tie && e.named && asked && e.spec < 2 && !/\b(?:quote|rate\s+request|pricing)\b/i.test(inq.subject))) return no('quote', 60);
    if (e.bulk && !(laneAsk && (asked || e.board))) return no('bulk', 60);
    if (e.paper && !(laneAsk && (asked || e.board))) return no('paperwork', 50);
    if (e.capacity && !e.board && !(laneAsk && (asked || (e.ls.only || tie || inq.laneFrom === 'subject') && (e.id || e.quiet))) && !(tie && asked)) return no('capacity', 50);
    if (((inq.places || []).length > 4 || e.nPlaces > 5) && !e.board && !(best && (best.picks || []).length + (best.drops || []).length > 2)) return no(e.id || e.named ? 'capacity' : 'loads', 50);
    if (e.words > 220 && !tie && !e.board) return no('weak', 40);

    const who = e.id || e.named;
    let show = false;
    if (lane) show = e.template || asked && (who || tie || e.ls.only || e.bodyLane || e.open && e.ref) || e.ref && who
      || (e.ls.only || e.bodyLane) && (e.id || e.blank || e.truck || e.named && (e.quiet || /\?/.test(e.top))) || tie && (e.truck || e.id);
    else if (tie) show = e.template || asked || e.truck || e.ref && who;
    else if (e.ls.cities && asked && who) show = true; // "Troutdale to Oroville", no states
    else { // one place, or none: only when they clearly talk about a load of yours there
      const at = (inq.places || []).length === 1 || oneCity;
      show = at && e.ref && /\b(?:load|post(?:ing|ed)?|lane|freight)\b/i.test(inq.subject + '\n' + e.top) && (asked || e.truck);
      if (!show && e.board && e.ref && e.id && asked && e.truck && !e.shipper) show = true;
      if (!show) return no(at ? 'weak' : 'nolane', 30);
    }
    if (!show) return no('weak', 30);
    return out(true, tie ? 'match' : 'lane', Math.max(score, 1));
  }

  // ---------- one-click answers ----------
  // Plain text for each button, short like he writes them: no greeting, one or two lines. Wording lives in settings.templates (the popup's
  // Reply wording); {amount} (or {rate}), {lane} and {date} are filled in. Max pay, customer names and PO numbers never get in here:
  // only those three values are ever put in a text.
  function quickReplies(load, inq, settings, opt) {
    const S = Object.assign({}, DEFAULTS, settings || {}), T = Object.assign({}, DEFAULTS.templates, (settings && settings.templates) || {});
    inq = inq || {}; opt = opt || {};
    const o = (load && load.origin) || (inq.lane && inq.lane.o), d = (load && load.dest) || (inq.lane && inq.lane.d);
    const post = load ? num(load.rate) : null, asked = inq.offer === 'posted' ? post : num(inq.offer), given = num(opt.amount), knowsMc = !!(inq.mc || inq.dot);
    const wording = k => { const t = T[k]; return String(t != null && String(t).trim() ? t : DEFAULTS.templates[k] || ''); };
    const fill = (k, amount) => wording(k).replace(/\{(?:amount|rate)\}/gi, () => amount ? money(amount) : '$____').replace(/\{lane\}/gi, () => o && d ? `${placeText(o)} to ${placeText(d)}` : 'this lane').replace(/\{date\}/gi, () => md((load && load.pickupDate) || inq.date) || 'the pickup date').trim();
    const need = (k, amount) => !amount && /\{(?:amount|rate)\}/i.test(wording(k)) ? 'amount' : '';
    const accept = knowsMc ? 'accept' : 'acceptMc', info = knowsMc ? 'info' : 'infoMc', agreed = given || asked || post;
    return [
      { k: 'details', label: 'Details', text: load ? buildReply(load, inq, S) : '', need: '' },
      { k: 'counter', label: 'Counter', text: fill('counter', given), need: need('counter', given) },
      { k: 'accept', label: 'Accept', text: fill(accept, agreed), need: need(accept, agreed) },
      { k: 'pass', label: 'Pass', text: fill('pass', given || asked || post).replace('$____', 'that'), need: '' },
      { k: 'covered', label: 'Covered', text: [S.greeting, '', S.coveredText].filter((x, n) => x || n === 1).join('\n').trim(), need: '' },
      { k: 'info', label: 'Ask info', text: fill(info, given || asked || post).replace('$____', 'your rate'), need: '' }
    ];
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

  return { smartDedupe, sameLoad, useSf, fromSalesforce, sfSame, DEFAULTS, setRules, parseInquiry, match, gate, quickReplies, convKey, splitSig, buildReply, buildBook, missing, laneText, placeText, uidOf, cityStates, newPart, hoursRange, fromSpotr, fromTruckstop, fromDat, sourceOf, md, money, accessorials, titleCase, samePlace, carrierCommodity, customerCommodity, merge };
})();
if (typeof module !== 'undefined') module.exports = TR;
