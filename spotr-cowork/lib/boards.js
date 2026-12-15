// Quad's Trip ID for a load: from the Spot Quote list, or Daniel's "Source Load" number (that IS the Trip ID)
var quadTripOf = load => { const t = String((load && load.tripId) || '').replace(/[^A-Za-z0-9]/g, ''); if (t) return t;
  const em = String((load && ((load.sender && load.sender.email) || load.senderEmail)) || '');
  return /@quad\.com$/i.test(em) && /^\d{7}$/.test(String(load.ref || '')) && !load.loadId ? String(load.ref) : ''; };
/* SPOTR — DAT One + Truckstop through their own systems (posting, take-downs, Truckstop rates, DAT RateView).
   Runs in SPOTR's background with the sign-in borrowed from a DAT / Truckstop page, so no board page has to
   stay open (fast, and nothing running in the background slowing the computer down). */
const BOARDS = (() => {
  'use strict';
  const F = SP.fmt;
  const norm = s => (s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let CTX = { store: null };
  function tsToken() {
    try {
      const t = CTX.tsJwt; if (!t) return null;
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!p.accessToken) return null;
      return { token: p.accessToken, exp: (p.exp || 0) * 1000 };
    } catch (e) { return null; }
  }
  const TS_API = 'https://api.truckstop.com';
  async function tsApi(path, body, tok) {
    // Truckstop's servers sometimes time out (502 / 503 / 504): try again twice, a moment apart, before giving up
    let r = null;
    for (let tryN = 0; tryN < 3; tryN++) {
      r = await fetch(TS_API + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + tok }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
      if (![502, 503, 504].includes(r.status) || tryN === 2 || (body && !/rate|search|geolocation|lookup/i.test(path))) break; // never send a new post twice (it may have gone through)
      await new Promise(res => setTimeout(res, 2000 * (tryN + 1)));
    }
    if ([502, 503, 504].includes(r.status)) throw new Error(`Truckstop hiccup (its server didn't answer, ${r.status}): SPOTR will post it again automatically`);
    if (r.status === 401 || r.status === 403) { const e = new Error('token'); e.code = 'token'; throw e; }
    if (!r.ok) { // say what Truckstop didn't like ("The location … is invalid") instead of just a status number
      let why = ''; try { const j = await r.json(); why = (j && ((Array.isArray(j.statusSet) && j.statusSet.map(x => x.message || x.descriptor).filter(Boolean).join('; ')) || j.detail || (Array.isArray(j.errors) ? j.errors.map(x => x.message || x).join('; ') : j.errors && typeof j.errors === 'object' && Object.entries(j.errors).map(([k, v]) => `${k.replace(/^\$\.?/, '')}: ${[].concat(v).join(', ')}`).join('; ')) || j.message || j.title || (j.error && (j.error.message || j.error)))) || ''; } catch (e) { /* no details */ }
      throw new Error(r.status === 400 ? `Truckstop couldn't use this lane${why ? ': ' + String(why).slice(0, 220) : ' (check the cities and states)'}` : 'Truckstop API ' + r.status); }
    return r.json();
  }
  const tsPlaceCache = new Map(); // same city -> same Truckstop location: look it up once
  async function tsPlace(loc, tok) {
    const k = [loc.city, loc.state, loc.zip || ''].join('|').toLowerCase();
    if (!tsPlaceCache.has(k)) tsPlaceCache.set(k, tsPlace0(loc, tok).catch(e => { tsPlaceCache.delete(k); throw e; }));
    return tsPlaceCache.get(k);
  }
  async function tsPlace0(loc, tok) {
    const q = `requestType=0&includeStateMatch=true&successOnEmpty=true&includeZipcode=false&request=${encodeURIComponent(loc.city + ', ' + loc.state)}`;
    let list = await tsApi('/geolocation/v6/autocomplete/trimble?' + q, null, tok);
    if ((!Array.isArray(list) || !list.length) && loc.zip) list = await tsApi('/geolocation/v6/autocomplete/trimble?' + q.replace(/request=.*/, 'request=' + encodeURIComponent(loc.zip)), null, tok);
    if (!Array.isArray(list) || !list.length) return null;
    const c = norm(loc.city);
    let hit = list.find(x => x.stateCode === loc.state && norm(x.city) === c);
    if (!hit && loc.zip) { // Truckstop doesn't know the town by that name ("Greenwood Village, CO"): place it by its ZIP instead
      const byZip = await tsApi('/geolocation/v6/autocomplete/trimble?' + q.replace(/request=.*/, 'request=' + encodeURIComponent(loc.zip)), null, tok).catch(() => null);
      if (Array.isArray(byZip) && byZip.length) list = byZip;
      hit = list.find(x => x.stateCode === loc.state && norm(x.city) === c) || list.find(x => x.stateCode === loc.state && String(x.zipCode || '') === String(loc.zip));
    }
    hit = hit || list.find(x => x.stateCode === loc.state) || list[0];
    // Truckstop's own ZIP for a town it knows by name (it has none for some, like Chopin, LA): ours can make it reject the lane ("Location by City 'Chopin', ZipCode '71412' not found")
    const byName = hit && norm(hit.city) === c && hit.stateCode === loc.state;
    return hit && hit.coordinate ? { address: '', city: hit.city, stateCode: hit.stateCode, zipCode: byName && !hit.zipCode ? '' : (loc.zip || hit.zipCode || ''), country: String(hit.countryCode || hit.country || '').toUpperCase(), latitude: hit.coordinate.latitude, longitude: hit.coordinate.longitude } : null;
  }
  // a Truckstop Rate Insights link that opens straight to this lane's results (same as its "Copy link")
  async function tsRiLink(load, o, d, miles, eqCode, when, tok) {
    const eqs = await tsList('/domaindata/v1/equipment', tok).catch(() => []);
    const e = eqs.find(x => String(x.code).toUpperCase() === eqCode.toUpperCase()) || {};
    const id = crypto.randomUUID(), day = when.slice(0, 10) + 'T00:00:00.000', w = Number(load.weight) || null, len = Number(load.length) || null;
    const form = { cube: 0, customerLoadId: id, deliveryDate: '', destination: { latitude: d.latitude, longitude: d.longitude }, destinationCity: d.city, destinationCountry: 'USA',
      destinationState: d.stateCode, destinationStateCode: d.stateCode, destinationStateName: d.stateCode, destinationZipCode: d.zipCode || '', equipmentOptions: [],
      equipmentType: { code: eqCode, description: e.description || `${eqCode} - ${e.definition || ''}`.trim(), equipmentCategoryId: e.equipmentCategoryId || null, id: e.id || null, rank: null, v5Id: e.v5Id || e.id || null },
      isFormValid: true, length: len, loadId: id, mileage: miles, origin: { latitude: o.latitude, longitude: o.longitude }, originCity: o.city, originCountry: 'USA',
      originState: o.stateCode, originStateCode: o.stateCode, originStateName: o.stateCode, originZipCode: o.zipCode || '', pickUpDate: day, postedDate: day, weight: w, weightInPounds: w };
    const ld = { id, createdOn: day, tripDistance: miles, originEarlyTime: day, originCity: o.city, originState: o.stateCode, originZipCode: o.zipCode || '', originCountry: 'USA',
      destinationCity: d.city, destinationState: d.stateCode, destinationCountry: 'USA', destinationZipCode: d.zipCode || '', modeCode: 'TL', modeId: 1,
      dimensionsWeight: w, dimensionsLength: len, equipmentCode: eqCode, equipmentName: e.definition || '', equipmentId: e.id || null,
      originLat: o.latitude, originLon: o.longitude, destinationLat: d.latitude, destinationLon: d.longitude };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify({ load: ld, rateInsightsSearchForm: form }))));
    return 'https://main.truckstop.com/app/rateinsights?rateInsightsSearch=' + encodeURIComponent(b64);
  }
  async function tsApiQuote(load) {
    const t = tsToken();
    if (!t || t.exp < Date.now() + 5000) return { ok: false, error: 'token' };
    const S = CTX.store.settings, tok = t.token;
    const [o, d] = await Promise.all([tsPlace(load.origin, tok), tsPlace(load.dest, tok)]);
    if (!o) return { ok: false, error: `Truckstop couldn't find ${load.origin.city}, ${load.origin.state}` };
    if (!d) return { ok: false, error: `Truckstop couldn't find ${load.dest.city}, ${load.dest.state}` };
    const ll = x => ({ latitude: x.latitude, longitude: x.longitude });
    const [dist, fuel] = await Promise.all([
      tsApi('/geolocation/v7/distance', { origin: ll(o), destination: ll(d) }, tok).catch(() => null),
      tsApi('/fuelprice/v1/fuelPricePerGallon', { origin: { city: o.city, state: o.stateCode, country: 'USA' }, destination: { city: d.city, state: d.stateCode, country: 'USA' } }, tok).catch(() => null)
    ]);
    const miles = load.routeMiles || (dist && dist.value) || load.miles || 0; // multi-stop: price the whole route (miles move this rate the most)
    const eqDef = S.equipment.find(e => e.key === load.equipment) || S.equipment.find(e => e.key === 'flatbed');
    const flat = S.equipment.find(e => e.key === 'flatbed');
    const code = e => ((e && e.ts) || 'F').split(' - ')[0].trim() || 'F';
    const min = S.quote.hotshotMinMiles || 250;
    let useEq = eqDef, switched = null;
    if (load.equipment === 'hotshot' && miles && miles < min) { useEq = flat; switched = `${eqDef.name} has no Truckstop rates under ${min} mi, so this is the Flatbed rate`; }
    const [y, m, dd] = (load.pickupDate || SP.fmt.isoDate(new Date())).split('-').map(Number);
    const when = new Date(y, m - 1, dd).toISOString();
    const est = eq => tsApi('/modeledrate/v3/booked/rateestimate', {
      loadId: crypto.randomUUID(), rateDateTime: when, bookedDateTime: when, shipDateTime: when, deliveryDateTime: when,
      origin: o, destination: d, mileage: miles, transportationMode: 'TL', equipmentCode: code(eq), equipmentOptions: [], weight: load.weight || null,
      numberOfLoads: 0, multiPickDrop: 'NO', commodityId: null, servicesAndRequirements: 'None', accessorial: 'None', fuelIncluded: true,
      fuelPricePerTrip: (fuel && fuel.fuelPrice) || 0, palletCount: 0, rateInsightsPageType: 2, requestId: crypto.randomUUID()
    }, tok);
    const trendOf = eq => tsApi('/modeledrate/v3/booked/trend/fourweek', {
      loadId: crypto.randomUUID(), rateDateTime: when, bookedDateTime: when, shipDateTime: when, deliveryDateTime: when,
      origin: o, destination: d, mileage: miles, transportationMode: 'TL', equipmentCode: code(eq), equipmentOptions: [], weight: load.weight || null,
      numberOfLoads: 0, multiPickDrop: 'NO', commodityId: null, servicesAndRequirements: 'None', accessorial: 'None', fuelIncluded: true,
      fuelPricePerTrip: (fuel && fuel.fuelPrice) || 0, palletCount: 0, rateInsightsPageType: 2, requestId: crypto.randomUUID()
    }, tok).catch(() => null);
    const trendP = trendOf(useEq);
    let r = await est(useEq);
    const good = x => x && /success/i.test(x.result || '') && x.predictedRate > 0;
    if (!good(r) && useEq.key !== 'flatbed') { const r2 = await est(flat); if (good(r2)) { r = r2; switched = `No Truckstop rate for ${useEq.name} on this lane, so this is the Flatbed rate`; useEq = flat; } }
    if (!good(r)) return { ok: false, error: 'Truckstop returned no rate for this lane' + (r && r.message ? ` (${r.message})` : '') };
    const rates = { estimate: Math.round(r.predictedRate), low: Math.round(r.lowerRate) || null, high: Math.round(r.upperRate) || null, perMile: r.ratePerMile || null, miles: Math.round(miles) || null, eq: useEq.key, via: 'api' };
    if (r.average) rates.conf = Math.round(r.average) / 10;                 // Truckstop's confidence score, x/10 (same as Rate Insights)
    if (load.routeMiles) rates.routePriced = true;
    try { // 4-week booked trend: is this lane getting cheaper or pricier?
      const tr = useEq.key === eqDef.key ? await trendP : null;
      const ser = tr && tr.trendlineCollections && tr.trendlineCollections[0] && tr.trendlineCollections[0].trendlineSeries;
      if (ser && ser.length >= 2 && ser[0].totalRate) { const ch = (ser[ser.length - 1].totalRate - ser[0].totalRate) / ser[0].totalRate * 100; if (Math.abs(ch) >= 1) rates.trend = `${ch > 0 ? '↑' : '↓'} ${Math.abs(ch).toFixed(0)}% over 4 wks`; }
    } catch (e) { /* no trend */ }
    if (switched) rates.switched = switched;
    try { rates.riLink = await tsRiLink(load, o, d, miles, code(useEq), when, tok); } catch (e) { /* TS button falls back to the Rate Insights page */ }
    return { ok: true, rates };
  }

  // ---------- Truckstop: post / find / take down through Truckstop's own API (no form, no dropdowns) ----------
  const tsDomain = {};
  async function tsList(path, tok) { if (!tsDomain[path]) tsDomain[path] = tsApi(path, null, tok).then(x => Array.isArray(x) ? x : (x && (x.data || x.items)) || []); return tsDomain[path]; }
  function tsClaims() { try { const p = JSON.parse(atob(CTX.tsJwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return p.claims || {}; } catch (e) { return {}; } }
  // Truckstop's trailer row for one of ours: its code ("SD"), or else its name ("Step Deck" / "Stepdeck" / "Step-Deck"), so a code Truckstop spells differently still posts
  function tsEqFind(list, eq) {
    const sq = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const code = sq(String((eq && eq.ts) || 'F').split(' - ')[0]), names = [eq && eq.name, eq && String(eq.ts || '').split(' - ').slice(1).join(' - '), ...((eq && eq.kw) || [])].map(sq).filter(Boolean);
    const nm = x => [x.definition, x.description, x.name].map(sq).filter(Boolean);
    return list.find(x => sq(x.code) === code) || list.find(x => nm(x).some(n => names.includes(n) || names.includes(n.replace(new RegExp('^' + sq(x.code)), '')))) || (eq && eq.key === 'tanker' ? list.find(x => nm(x).some(n => /tank/.test(n))) : null) || null; // Truckstop may only list "Tanker Steel" / "Tanker Aluminum"
  }
  const CA_PROV = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']; // Canadian provinces (Vallen ships USA -> Canada)
  async function tsStop(loc, tok, type, seq, date, early, late) {
    const pl = await tsPlace(loc, tok);
    if (!pl) throw new Error(`Truckstop couldn't find ${loc.city}, ${loc.state}`);
    const tz = await tsApi(`/geolocation/v6/timezone/latitude/${pl.latitude}/longitude/${pl.longitude}`, null, tok).catch(() => null);
    const at = hm => hm ? `${date}T${hm.length === 4 ? '0' + hm : hm}:00.000` : null;
    return { EarlyDateTime: at(early || '00:00'), EventSeqNumber: seq, LateDateTime: late ? at(late) : null,
      Location: { City: pl.city, State: pl.stateCode, PostalCode: pl.zipCode || '', Country: CA_PROV.includes(pl.stateCode) ? (/^CA/.test(pl.country) ? pl.country : 'CAN') : 'USA', CountryCode: CA_PROV.includes(pl.stateCode) ? (/^CA/.test(pl.country) ? pl.country : 'CAN') : 'USA', TimeZone: tz || undefined, Coordinate: { Latitude: pl.latitude, Longitude: pl.longitude } }, Type: type };
  }
  async function tsApiPost(load) {
    const t = tsToken(); if (!t || t.exp < Date.now() + 5000) return { ok: false, error: 'stale' };
    const S = CTX.store.settings, tok = t.token;
    const eq = S.equipment.find(e => e.key === load.equipment);
    if (!eq) return { ok: false, error: 'Not posted, missing: Equipment' };
    const code = (eq.ts || 'F').split(' - ')[0].trim();
    const [eqList, optList, comList] = await Promise.all([tsList('/domaindata/v1/equipment', tok), tsList('/freightmatching/v1/domaindata/equipmentoptions/internal', tok), tsList('/domaindata/v2/commodity', tok)]);
    const eqRow = tsEqFind(eqList, eq);
    if (!eqRow) return { ok: false, error: `Truckstop has no trailer type "${eq.ts}"` };
    const missed = [];
    const optIds = [];
    [].concat(...load.options.map(k => (S.options.find(o => o.key === k) || {}).ts || [])).forEach(n => {
      // Truckstop's own wording can differ a little ("Coil Racks" vs "Coil Rack" / "Coil Racks Required"): match on the words, singular or plural
      const stem = v => norm(v).split(/[^a-z0-9]+/).filter(Boolean).map(w => w.replace(/(?:es|s)$/, ''));
      const has = (x, n2) => { const a = stem(x.description), b = stem(n2); return b.length && b.every(w => a.some(q => q === w || q.startsWith(w) || w.startsWith(q))); };
      const o = optList.find(x => norm(x.description) === norm(n)) || optList.find(x => norm(x.description).startsWith(norm(n))) || optList.find(x => has(x, n));
      if (o) optIds.push(o.v5ID != null ? o.v5ID : o.id); else missed.push(n);
    });
    if (missed.length && typeof chrome !== 'undefined' && chrome.storage) chrome.storage.local.set({ tsOptionNames: optList.map(x => x.description).slice(0, 300) }).catch(() => {}); // Truckstop's own option names, to match next time
    let commodityId = null;
    if (load.tsCommodity) { const c = comList.find(x => norm(x.definition) === norm(load.tsCommodity)) || comList.find(x => norm(x.definition).includes(norm(load.tsCommodity))); if (c) commodityId = c.id; else missed.push('Commodity'); }
    const picks = (load.stops && load.stops.picks) || [load.origin], drops = (load.stops && load.stops.drops) || [load.dest];
    const T = Object.assign({}, load.ts || {});
    { // self-repair: Truckstop wants every stop's time after the one before (same-day drop can't start before pickup)
      const pu = load.pickupDate, del = load.deliveryDate || load.pickupDate;
      if (del < pu) load = Object.assign({}, load, { deliveryDate: pu });
      if ((load.deliveryDate || pu) === pu) {
        if (T.dropStart && T.pickupStart && T.dropStart <= T.pickupStart) T.dropStart = `${String(Math.min(23, Number(T.pickupStart.slice(0, 2)) + 1)).padStart(2, '0')}${T.pickupStart.slice(2)}`;
        if (T.dropEnd && T.dropStart && T.dropEnd <= T.dropStart) T.dropEnd = T.dropStart < '23:00' ? `${String(Number(T.dropStart.slice(0, 2)) + 1).padStart(2, '0')}${T.dropStart.slice(2)}` : '23:59';
      }
    }
    const stops = [];
    for (let i = 0; i < picks.length; i++) stops.push(await tsStop(picks[i], tok, 1, stops.length, load.pickupDate, T.pickupStart, T.pickupEnd));
    // every drop is its own Truckstop stop, in order; the last one is the lane's destination
    for (let i = 0; i < drops.length; i++) stops.push(await tsStop(drops[i], tok, 2, stops.length, load.deliveryDate || load.pickupDate, T.dropStart, T.dropEnd));
    // several drops: each one gets its own time, in route order (drive time between stops at ~50 mph + an hour to unload; a driver's day ends ~5 PM),
    // instead of every drop sharing the same delivery window
    if (drops.length > 1) {
      const P = s => { const [d, t] = String(s || '').split('T'); return d && t ? new Date(`${d}T${t.slice(0, 5)}:00Z`) : null; };
      const F = x => x.toISOString().slice(0, 16) + ':00.000';
      const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.Latitude - a.Latitude) * r, dLo = (b.Longitude - a.Longitude) * r;
        return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(a.Latitude * r) * Math.cos(b.Latitude * r) * Math.sin(dLo / 2) ** 2)); };
      const first = picks.length, s0 = stops[first], e0 = P(s0.EarlyDateTime), l0 = P(s0.LateDateTime);
      const win = e0 && l0 && l0 > e0 ? Math.min(8, (l0 - e0) / 36e5) : 4, dayStart = e0 ? e0.getUTCHours() : 7;
      let t = e0 ? new Date(e0.getTime() + 36e5) : null; // at the first drop at its window's opening, an hour to unload
      for (let i = first + 1; t && i < stops.length; i++) {
        const a = stops[i - 1].Location.Coordinate, b = stops[i].Location.Coordinate;
        const hrs = a && b ? (km(a, b) * 0.621 * 1.25) / 50 : 2;
        t = new Date(t.getTime() + hrs * 36e5);
        if (t.getUTCHours() >= 17 || t.getUTCDate() !== new Date(t.getTime() - hrs * 36e5).getUTCDate()) { // past the driver's day: the next morning
          const n = new Date(t); if (t.getUTCHours() >= 17 || t.getUTCHours() < dayStart) { if (t.getUTCHours() >= 17) n.setUTCDate(n.getUTCDate() + 1); n.setUTCHours(dayStart, 0, 0, 0); } t = n; }
        const early = new Date(Math.ceil(t.getTime() / 36e5) * 36e5), late = new Date(Math.max(early.getTime() + 2 * 36e5, Math.min(early.getTime() + win * 36e5, new Date(early).setUTCHours(17, 0, 0, 0))));
        stops[i].EarlyDateTime = F(early); stops[i].LateDateTime = F(late);
        t = new Date(early.getTime() + 36e5);
      }
    }
    const body = {
      commodityId, dimensional: { height: null, cube: null, length: Number(load.length) || null, palletCount: null, pieceCount: null, width: null, weight: Number(load.weight) || null },
      distance: null, equipmentAttributes: { equipmentTypeId: eqRow.id, equipmentOptions: optIds, transportationModeId: load.partial ? 4 : 1, otherEquipmentNeeds: null },
      freightClassId: 1, loadActionAttributes: { loadActionId: 4, loadActionOption: 'PostOnly' }, loadLabel: null, loadNumber: quadTripOf(load), loadReferenceNumbers: [],
      loadStops: stops, tenderNotes: null, termsAndConditions: { id: null }, loadTrackingRequired: false,
      note: load.special ? SP.fmt.ascii(load.special).slice(0, 500) : null, postAsUserId: S.tsPostAsUserId || tsClaims().v5AccountUserId,
      rateAttributes: { postedAllInRate: { amount: load.rate ? Number(load.rate) : null, currencyCode: 'USD' }, tenderAllInRate: { amount: null, currencyCode: 'USD' } },
      carrierTenderGroupIds: [], annotations: [2], loadSource: '', isPrivate: null
    };
    // Truckstop sometimes answers with a web error page (its server or gateway having a moment): wait and try again
    let r, txt, j;
    for (let k = 0; k < 3; k++) {
      r = await fetch(TS_API + '/loadmanagement/v2/load', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      txt = r ? await r.text().catch(() => '') : ''; j = null; try { j = JSON.parse(txt); } catch (e) { /* not JSON */ }
      const hiccup = !r || ((r.status >= 500 || r.status === 429 || /^\s*</.test(txt)) && !(r && r.ok && j));
      if (!hiccup) break;
      if (k < 2) await new Promise(res => setTimeout(res, k ? 6000 : 2500));
    }
    if (r && (r.status === 401 || r.status === 403) && !/^\s*</.test(txt)) return { ok: false, error: 'stale' };
    if (!r || !r.ok || (/^\s*</.test(txt) && !j)) {
      const msgs = j && ((j.statusSet || []).map(x => x.message).concat(j.message ? [j.message] : [])).filter(Boolean);
      if (msgs && msgs.length) return { ok: false, error: 'Truckstop said: ' + msgs.join('; ') };
      const code = r ? r.status : 'no connection';
      return { ok: false, error: `Truckstop's server had a hiccup (error ${code}). SPOTR tried 3 times. Click "Post now" in a minute.`, hiccup: true };
    }
    const id = (j && (j.loadId || j.id || (j.data && (j.data.loadId || j.data.id)))) || (typeof j === 'string' ? j : '') || txt.replace(/"/g, '').trim();
    const newId = /^[0-9a-f-]{20,}$/i.test(id || '') ? id : '';
    // the same load already up on Truckstop: take the old copy down, only now that the new one is up
    if (newId) await tsDedupe(Object.assign({}, load, { tsEquipmentTypeId: eqRow.id }), tok, newId).catch(() => 0);
    return { ok: true, posted: true, postId: newId, filled: stops.length + 4, total: stops.length + 4, missed };
  }
  const same = (a, b) => a && b && norm(a.city) === norm(b.city) && String(a.state || a.stateProv || '').toUpperCase() === String(b.state || b.stateProv || '').toUpperCase();
  async function tsFindMine(m) {
    const t = tsToken(); if (!t) return [];
    const me = String(tsClaims().v5AccountUserId || '').toLowerCase(); const out = [];
    for (let pg = 1; pg <= 5; pg++) {
      const j = await tsApi('/loadmanagement/v2/load/nonpublic/search?shouldpreferprimary=false', { searchCriteria: [{ name: 'DeletedState', operator: 'eq', value: '0' }], sortCriteria: [], pagination: { pageSize: 100, pageNumber: pg } }, t.token);
      (j.data || []).forEach(l => {
        const s = l.loadStops || [], o = s[0] && s[0].location, d = s[s.length - 1] && s[s.length - 1].location;
        const mine = String(l.createdBy || '').toLowerCase() === me || String(l.postAsUserId || '').toLowerCase() === me; // you posted it (also when posted "as" Christopher Taber)
        const near = !m.at || Math.abs(new Date(l.createDateTime + 'Z') - new Date(m.at)) < 2 * 864e5;
        if (mine && near && /posted/i.test((l.loadState || {}).loadStateDescription || '') && same(o, m.o) && same(d, m.d)) out.push(l);
      });
      if (!j.pagination || pg >= j.pagination.totalPages) break;
    }
    return out;
  }
  // the same load (same pickup, delivery and weight) already posted by you in the last 4 days -> remove before posting again
  async function tsDedupe(load, tok, keepId) {
    const tsEqOf = l => String((l.equipmentAttributes && l.equipmentAttributes.equipmentTypeId) || l.equipmentTypeId || '');
    const myTsEq = String(load.tsEquipmentTypeId || '');
    const picks = (load.stops && load.stops.picks) || [load.origin], drops = (load.stops && load.stops.drops) || [load.dest];
    const found = await tsFindMine({ o: picks[0], d: drops[drops.length - 1] });
    const w = Number(load.weight) || 0;
    const dups = found.filter(l => {
      const lw = Number((l.dimensional || {}).weight) || 0;
      const fresh = Date.now() - new Date((l.createDateTime || '') + 'Z') < 4 * 864e5;
      return fresh && (!w || !lw || Math.abs(lw - w) <= w * 0.02);
    });
    // never remove a different load you posted on purpose (same lane + weight, different load # in SPOTR's history)
    const otherRefs = new Set((((CTX.store).history) || []).filter(h => h.ref && load.ref && h.ref !== load.ref && h.ids && h.ids.truckstop).map(h => String(h.ids.truckstop).toLowerCase()));
    let n = 0;
    for (const l of dups.filter(x => String(x.loadId).toLowerCase() !== String(keepId || '').toLowerCase() && !((load.keepIds && load.keepIds.truckstop) || []).map(v => String(v).toLowerCase()).includes(String(x.loadId).toLowerCase()) && !(tsEqOf(x) && myTsEq && tsEqOf(x) !== myTsEq) && !otherRefs.has(String(x.loadId).toLowerCase()))) {
      let r = await fetch(`${TS_API}/loadmanagement/v2/load/${l.loadId}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
      if (r.status === 404 || r.status === 400) r = await fetch(`${TS_API}/loadmanagement/v1/load/${l.loadId}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
      if (r.ok || r.status === 404) n++;
    }
    return n;
  }
  async function tsRemove(m) {
    const t = tsToken(); if (!t || t.exp < Date.now() + 5000) return { ok: false, error: 'stale' };
    const ids = m.id ? [m.id] : m.strict ? [] : (await tsFindMine(m)).map(l => l.loadId);
    if (!ids.length) return { ok: true, removed: 0, note: 'not on Truckstop any more' };
    let n = 0, err = '';
    for (const id of ids) {
      let r = await fetch(`${TS_API}/loadmanagement/v2/load/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t.token } });
      if (r.status === 404 || r.status === 400) r = await fetch(`${TS_API}/loadmanagement/v1/load/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t.token } });
      if (r.ok || r.status === 404) n++; else err = 'Truckstop ' + r.status;
    }
    return n ? { ok: true, removed: n } : { ok: false, error: err || 'Truckstop did not remove it' };
  }

  // ---------- DAT One: find / take down your posts with DAT's own sign-in ----------
  let datTok = '';
  async function datToken() { return datTok; }
  const DAT_API = 'https://freight.api.dat.com';
  async function datApi(path, method, body) {
    const tok = await datToken(); if (!tok) { const e = new Error('stale'); e.code = 'stale'; throw e; }
    const r = await fetch(DAT_API + path, { method: method || 'GET', headers: Object.assign({ Authorization: tok, Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { datTok = ''; const e = new Error('stale'); e.code = 'stale'; throw e; }
    if (!r.ok) throw new Error('DAT ' + r.status);
    const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
  }
  function datEnds(item) { // finds the origin / destination objects wherever DAT puts them
    let o = null, d = null;
    (function walk(x, depth) { if (!x || typeof x !== 'object' || depth > 4 || (o && d)) return; if (x.origin && x.destination && x.origin.city) { o = x.origin; d = x.destination; return; } Object.values(x).forEach(v => walk(v, depth + 1)); })(item, 0);
    return { o, d };
  }
  async function datFindMine(m) {
    const out = [];
    for (let pg = 1; pg <= 3; pg++) {
      const list = await datApi(`/shipment/v1/shipmentListingItems?pageSize=50&page=${pg}&orderBy=desc(history.serviced.when)`);
      const arr = Array.isArray(list) ? list : (list && (list.data || list.items)) || [];
      arr.forEach(it => {
        const { o, d } = datEnds(it);
        const created = it.history && it.history.created && it.history.created.when;
        const near = !m.at || !created || Math.abs(new Date(created) - new Date(m.at)) < 2 * 864e5;
        if (it.postingId && /^POSTED/i.test(it.status || '') && ((m.sid && it.shipmentId === m.sid) || (near && same(o, m.o) && same(d, m.d)))) out.push(it);
      });
      if (arr.length < 50) break;
    }
    return out;
  }
  async function datRemove(m) {
    // DAT gives a load a new posting id every time it refreshes, so a saved id can be gone (404).
    // The shipment id never changes: use it (or the lane) to find the load's current posting.
    const [pid0, sid] = String(m.id || '').split('@');
    const unpost0 = id => datApi(`/posting/v2/loads/${id}`, 'PATCH', { exposure: { isExposed: false } });
    // 1.44.13: BIDR's Delete takes the shipment off DAT completely; when DAT refuses the delete, it is unposted instead
    const unpost = async id => { if (m.hard) { try { await datApi(`/posting/v2/loads/${id}`, 'DELETE'); return; } catch (e) { if (e.code === 'stale') throw e; } } return unpost0(id); };
    if (pid0) { try { await unpost(pid0); return { ok: true, removed: 1 }; } catch (e) { if (!/DAT 40[04]/.test(e.message)) throw e; } }
    const found = await datFindMine({ o: m.o, d: m.d, at: m.at, sid });
    const bySid = sid ? found.filter(x => x.shipmentId === sid) : [];
    const hits = bySid.length ? bySid : (m.strict ? [] : found); // strict (replacing a post): never guess by lane, the new copy is on the same lane
    if (!hits.length) return { ok: true, removed: 0, note: 'not on DAT any more' };
    let n = 0;
    for (const it of hits) { await unpost(it.postingId); n++; }
    return { ok: true, removed: n };
  }
  // ---------- DAT One: post + market rates straight through DAT's own system ----------
  async function datGql(op, query, variables) {
    const tok = await datToken(); if (!tok) { const e = new Error('stale'); e.code = 'stale'; throw e; }
    const r = await fetch(DAT_API + '/one-web-bff/graphql', { method: 'POST', headers: { Authorization: tok, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ operationName: op, variables, query }) });
    if (r.status === 401) { datTok = ''; const e = new Error('stale'); e.code = 'stale'; throw e; }
    const j = await r.json(); if (j.errors && !j.data) throw new Error('DAT: ' + (j.errors[0] && j.errors[0].message));
    return j.data;
  }
  const DAT_LOC_Q = 'query GetLocationSuggestions($lookupTerm: String!) {\n  locationSuggestions(term: $lookupTerm) {\n    id\n    name\n    city\n    state\n    latitude\n    longitude\n    postalCode\n    marketArea\n    __typename\n  }\n}\n';
  async function datPlace(loc) {
    // try the name as written, then a cleaned-up name ("Lowe's of E. Rutherford" -> "East Rutherford"), then the ZIP alone
    const tries = SP.placeVariants(loc).map(v => ({ v, term: v.zip ? `${v.city}, ${v.state} ${v.zip}` : `${v.city}, ${v.state}` }));
    if (loc.zip) tries.push({ v: loc, term: loc.zip, zipOnly: true });
    for (const t of tries) {
      const list = ((await datGql('GetLocationSuggestions', DAT_LOC_Q, { lookupTerm: t.term }).catch(e => { if (e.code === 'stale') throw e; return null; })) || {}).locationSuggestions || [];
      const hit = list.find(x => norm(x.city) === norm(t.v.city) && x.state === loc.state) || list.find(x => x.state === loc.state && (t.zipOnly || !t.v.zip || String(x.postalCode || '').slice(0, 3) === String(t.v.zip).slice(0, 3))) || (t.zipOnly ? list[0] : null);
      if (hit) return hit;
    }
    return null;
  }
  const DAT_RATES_Q = 'query MarketRates($criteria: RateRequestCriteria!) { contractRates(criteria: $criteria) { id avgTotalTripRate totalTripRateLow totalTripRateHigh tripMiles avgTotalPerMileRate __typename } spotRates(criteria: $criteria) { id avgTotalTripRate totalTripRateLow totalTripRateHigh tripMiles avgTotalPerMileRate totalPerMileRateLow totalPerMileRateHigh daysBack __typename } }';
  function datEqCode(S, key) { if (key === 'hotshot') return 'FH'; /* DAT's code for Flatbed Hotshot (HS isn't one) */ const e = S.equipment.find(x => x.key === key) || {}; const t = e.dat || ''; return (t.split(' - ').pop() || '').trim() || 'F'; }
  async function datApiQuote(load) {
    const S = CTX.store.settings;
    const [o, d] = await Promise.all([datPlace(load.origin), datPlace(load.dest)]);
    if (!o || !d) return { ok: false, error: `DAT couldn't find ${!o ? load.origin.city : load.dest.city}` };
    const pt = x => ({ city: x.city, state: x.state, latitude: x.latitude, longitude: x.longitude });
    const r = await datGql('MarketRates', DAT_RATES_Q, { criteria: { origin: pt(o), destination: pt(d), equipmentTypes: [datEqCode(S, load.equipment)] } });
    const s = r && r.spotRates, c = r && r.contractRates;
    if (!s || !s.avgTotalTripRate) return { ok: false, error: 'DAT has no spot rate for this lane' };
    return { ok: true, rates: { estimate: Math.round(s.avgTotalTripRate), low: Math.round(s.totalTripRateLow) || null, high: Math.round(s.totalTripRateHigh) || null, perMile: s.avgTotalPerMileRate ? Math.round(s.avgTotalPerMileRate * 100) / 100 : null, miles: s.tripMiles || null, contract: c && c.avgTotalTripRate ? Math.round(c.avgTotalTripRate) : null, via: 'api' } };
  }
  async function datUserId() {
    if (CTX.datUser) return CTX.datUser;
    const { datUser } = await chrome.storage.local.get('datUser'); if (datUser) return datUser;
    try { const p = JSON.parse(atob(datTok.replace(/^bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); const v = Object.entries(p).find(([k, v]) => /user.?id$|^sub$/i.test(k.split('/').pop()) && /^[0-9a-f-]{36}$/i.test(String(v))); if (v) return v[1]; } catch (e) { /* look it up */ }
    const list = await datApi('/shipment/v1/shipmentListingItems?pageSize=5&page=1&orderBy=desc(history.serviced.when)');
    const it = (Array.isArray(list) ? list : []).find(x => x.history && x.history.created && x.history.created.who);
    const id = it ? it.history.created.who : '';
    if (id) chrome.storage.local.set({ datUser: id }).catch(() => {});
    return id;
  }
  const datAttr = label => String(label).toUpperCase().replace(/['’"]/g, '').replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  // DAT allows 2 comments of up to 70 characters each: pack the lines in order, word-wrapped, " / " between them
  // short trucking wording so the comments fit DAT's 70-character lines
  function datShort(line) {
    return String(line).replace(/\s+[–—-]\s+/g, ' ')
      .replace(/\b(\d+)\s+(PU|DEL)\b/g, '$1$2')                 // "2 PU 1 DEL" -> "2PU 1DEL"
      .replace(/,\s*([A-Z]{2})\b/g, ' $1')                         // "Franklin, OH" -> "Franklin OH"
      .replace(/\b(?:is\s+)?(?:needed|need|needs|required|req'?d|must have)\b/gi, '')
      .replace(/\bunload(?:ing)?\b/gi, 'Unld').replace(/\bload(?:ing)?\s+dock\b/gi, 'Dock')
      .replace(/\boverhead\b/gi, 'OH').replace(/\bappointment\b/gi, 'Appt').replace(/\bdelivery\b/gi, 'Del').replace(/\bpick\s*-?\s*up\b/gi, 'PU')
      .replace(/\bdriver assist\b/gi, 'Drvr Assist').replace(/\bnotice\b/gi, 'ntc').replace(/\bminimum\b/gi, 'min').replace(/\bmaximum\b/gi, 'max')
      .replace(/\s+(?:to|-)\s+side\b/gi, '-Side').replace(/\bwith\b/gi, 'w/').replace(/\band\b/gi, '&')
      .replace(/\s*·\s*/g, ', ').replace(/\s{2,}/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '').trim();
  }
  function datComments(text) {
    const lines = String(text).split('\n').map(x => datShort(x.trim())).filter(Boolean);
    const out = ['']; let full = false;
    const put = (piece, sep) => { // false when there's no room left anywhere
      const cur = out[out.length - 1];
      if (!cur) { if (piece.length <= 70) { out[out.length - 1] = piece; return true; } }
      else if ((cur + sep + piece).length <= 70) { out[out.length - 1] = cur + sep + piece; return true; }
      if (out.length < 2 && piece.length <= 70) { out.push(piece); return true; }
      return false;
    };
    for (const line of lines) {
      if (full) break;
      if (put(line, ' / ')) continue;                       // keep each line whole when it fits
      for (const [k, w] of line.split(/\s+/).entries()) if (!put(w, k ? ' ' : ' / ')) { full = true; break; } // otherwise word by word
    }
    return out.filter(Boolean);
  }
  const S0 = () => CTX.store.settings;
  async function datDedupe(load, me, keepPost, keepShip) {
    try { // the same load already posted on DAT (same pickup, delivery, weight): unpost the old copy, but only now that the new one is up
      const picks = (load.stops && load.stops.picks) || [load.origin], drops = (load.stops && load.stops.drops) || [load.dest], w = Number(load.weight) || 0;
      const old = (await datFindMine({ o: picks[0], d: drops[drops.length - 1] })).filter(it => {
        const who = it.history && ((it.history.created && it.history.created.who) || (it.history.serviced && it.history.serviced.who));
        const lw = Number(it.freight && it.freight.weightPounds) || 0;
        const at = it.history && it.history.created && it.history.created.when;
        return (!me || !who || who === me) && (!at || Date.now() - new Date(at) < 4 * 864e5) && (!w || !lw || Math.abs(lw - w) <= w * 0.02);
      });
      const otherShip = new Set((((CTX.store).history) || []).filter(h => h.ref && load.ref && h.ref !== load.ref && h.ids && h.ids.dat).map(h => String(h.ids.dat).split('@')[1] || String(h.ids.dat)));
      const keepIds = new Set(((load.keepIds && load.keepIds.dat) || []).flatMap(x => String(x).split('@')));
      const myEq = datEqCode(S0(), load.equipment), eqOf = it => String((it.freight && (it.freight.equipmentType || it.freight.equipment)) || it.equipmentType || '');
      for (const it of old.filter(x => x.shipmentId !== keepShip && x.postingId !== keepPost && !keepIds.has(x.shipmentId) && !keepIds.has(x.postingId) && !(eqOf(x) && eqOf(x) !== myEq) && !otherShip.has(x.shipmentId) && !otherShip.has(x.postingId))) await datApi(`/posting/v2/loads/${it.postingId}`, 'PATCH', { exposure: { isExposed: false } }).catch(() => {});
    } catch (e) { /* the new post is up either way */ }
  }
  async function datApiPost(load) {
    const S = CTX.store.settings, cfg = S.sites.dat;
    await datToken();
    if (!datTok) return { ok: false, error: 'stale' };
    const me = await datUserId().catch(() => '');
    const picks = (load.stops && load.stops.picks) || [load.origin], drops = (load.stops && load.stops.drops) || [load.dest];
    const when = `${load.pickupDate}T16:00:00.000Z`;
    const addr = async (loc, hours) => {
      let zip = loc.zip; if (!zip) { const p = await datPlace(loc).catch(() => null); zip = p && p.postalCode; }
      const a = { city: loc.city, stateProv: loc.state, appointment: { startWhen: when } };
      if (zip) a.postalCode = zip; if (hours) a.appointment.deliveryHours = hours;
      return a;
    };
    const D = load.dat || {};
    const waypoints = [];
    // DAT shows the first pickup and the FINAL drop as the lane; every stop in between is listed in the comments
    waypoints.push({ type: 'PICKUP', exposedAddress: await addr(picks[0], D.pickupHours) });
    waypoints.push({ type: 'DROPOFF', exposedAddress: await addr(drops[drops.length - 1], D.dropHours) });
    const freight = { equipmentType: datEqCode(S, load.equipment), fullPartial: load.partial ? 'PARTIAL' : 'FULL' };
    if (load.length) freight.lengthFeet = Number(load.length);
    if (load.weight) freight.weightPounds = Number(load.weight);
    const comments = cfg.includeComments !== false && D.comments ? String(D.comments).split('\n').map(F.ascii).filter(Boolean).join('\n') : '';
    if (comments) freight.comments = datComments(comments).map(c => ({ comment: c }));
    const com = load.datCommodity || load.tsCommodity; if (com) freight.commodity = { details: F.ascii(com) };
    const loadBoard = { includesExtendedNetwork: true, qualificationSettings: { useCompanyDefault: false } };
    if (cfg.includeRate && load.rate) loadBoard.transactionDetails = { loadOfferRateUsd: Number(load.rate), transactionType: 'NONBOOKABLE_OFFER_RATE' };
    const uid = await datUserId();
    // "8' Tarp" in the email: only DAT's Tarps 8' box (not 6' and 8' both)
    const attrs = [].concat(...load.options.map(k => (S.options.find(o => o.key === k) || {}).dat || [])).filter(n => !load.tarpSize || !/^tarps\s*\d+/i.test(n) || new RegExp('^tarps\\s*' + load.tarpSize + '\\b', 'i').test(n)).map(datAttr);
    const seg = { freight, waypoints, exposure: { loadBoard }, isTrackingRequired: false,
      posterInfo: { contactMethods: uid ? (load.contactBy === 'email' ? [{ userId: uid, method: 'EMAIL' }] : load.contactBy === 'phone' ? [{ userId: uid, method: 'PRIMARY_PHONE' }] : [{ userId: uid, method: 'PRIMARY_PHONE' }, { userId: uid, method: 'EMAIL' }]) : [] },
      experimentalMetadata: { equipmentAttributes_VA_3694: { attributes: attrs } } };
    // Quad: the Trip ID goes in DAT's Reference ID (8 characters max) so posts line up with QuadBLU
    const tripRef = quadTripOf(load).slice(0, 8);
    if (tripRef) seg.exposure.referenceId = tripRef; // where DAT One's own Post a Shipment form puts it
    const send = () => fetch(DAT_API + '/shipment/v1/shipments', { method: 'POST', headers: { Authorization: datTok, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ routeSegments: [seg] }) });
    let r = await send();
    let txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { /* text */ }
    if (!r.ok && r.status !== 401 && /comment|maxlength|70 char/i.test(txt) && seg.freight.comments && seg.freight.comments.length > 1) {
      seg.freight.comments = seg.freight.comments.slice(0, 1); // this DAT account takes one comment only
      r = await send(); txt = await r.text(); j = null; try { j = JSON.parse(txt); } catch (e) { /* text */ }
    }
    if (!r.ok && r.status !== 401 && seg.exposure.referenceId && /reference/i.test(txt)) { // DAT wouldn't take the Reference ID: post without it
      delete seg.exposure.referenceId; r = await send(); txt = await r.text(); j = null; try { j = JSON.parse(txt); } catch (e) { /* text */ }
    }
    if (r.status === 401) { datTok = ''; return { ok: false, error: 'stale' }; }
    if (!r.ok) return { ok: true, posted: false, postError: 'DAT said: ' + ((j && (String(j.message || '').replace(/^\s*:\s*/, '') || (j.errors && j.errors.map(x => x.message || x.detail).join('; ')))) || txt.slice(0, 160) || r.status), filled: 0, total: 6, missed: [] };
    let postId = ''; (function walk(x, n) { if (postId || !x || typeof x !== 'object' || n > 5) return; if (x.postingId) { postId = x.postingId; return; } Object.values(x).forEach(v => walk(v, n + 1)); })(j, 0);
    if (!postId) { try { await sleep(1200); const hit = (await datFindMine({ o: load.origin, d: load.dest, at: new Date().toISOString() }))[0]; if (hit) postId = hit.postingId; } catch (e) { /* found by lane later */ } }
    const shipId = j && typeof j.id === 'string' ? j.id : '';
    if (postId && shipId) postId += '@' + shipId; // posting id changes on every DAT refresh; the shipment id doesn't
    if (postId || shipId) await datDedupe(load, me, postId.split('@')[0], shipId); // can't tell the new copy apart: leave both up rather than risk taking down the new one
    return { ok: true, posted: true, postId, filled: waypoints.length + 4, total: waypoints.length + 4, missed: [] };
  }

  // ---------- DAT RateView (same data as iq.dat.com RateView): every area + timeframe, and the +35 day forecast ----------
  const RV_API = 'https://analytics.api.dat.com/analyticsfacade/graphql';
  const RV_RATE_Q = 'fragment rateFields on Rate { high average low escalation originAreaName originAreaType destinationAreaName destinationAreaType reports companies rateStrength dailyFuelMile dailyFuelTrip mileage } query ($originCity: String!, $originStateProv: String!, $originPostalCode: String, $destinationCity: String!, $destinationStateProv: String!, $destinationPostalCode: String, $equipmentType: String!, $rateType: RateType!, $hasGeoAccess: Boolean!) { response: CurrentRates( query: {origin: {city: $originCity, stateProv: $originStateProv, postalCode: $originPostalCode}, destination: {city: $destinationCity, stateProv: $destinationStateProv, postalCode: $destinationPostalCode}, equipment: $equipmentType, rateType: $rateType} hasGeoAccess: $hasGeoAccess ) { bestFit { ...rateFields } bestFitArea ratesByArea { area timeframes { timeframe rate { ...rateFields } } } availableAreas hasError error errorCode errorMessage } }';
  const RV_FC_Q = 'query ($query: PocRateLaneQuery!) { response: PocBrokerCarrierSpotForecast(query: $query) { error hasError rates { average high low date mileage } origin destination originType destinationType } }';
  async function rvGql(query, variables) {
    const tok = await datToken(); if (!tok) { const e = new Error('stale'); e.code = 'stale'; throw e; }
    const r = await fetch(RV_API, { method: 'POST', headers: { Authorization: tok, 'Content-Type': 'application/json', Accept: 'application/json', 'Apollo-Require-Preflight': 'true', 'x-dat-deployment': 'prod', 'dat-source-app': 'datiq.web|1.0.0', 'x-dat-source-feature': 'iq-rateview' }, body: JSON.stringify({ query, variables }) });
    if (r.status === 401) { datTok = ''; const e = new Error('stale'); e.code = 'stale'; throw e; }
    if (r.status === 403) throw new Error('This DAT account has no RateView access');
    const j = await r.json(); if (!j.data) throw new Error('DAT RateView: ' + ((j.errors && j.errors[0] && j.errors[0].message) || r.status));
    return j.data.response;
  }
  // RateView first turns "Richmond, IN" into DAT's own place + ZIP ("Richmond, IN (47374)"); the 3dz / market
  // areas come from that ZIP, so SPOTR does the same lookup to get exactly RateView's numbers.
  const RV_GEO_Q = 'query ($query: PocGeoLocationQuery!) { response: PocGeoLocation(query: $query) { city stateProv postalCode hasError error } }';
  const rvGeoMem = {};
  async function rvGeo(loc) {
    const k = `${loc.city}, ${loc.state}`.toLowerCase();
    if (rvGeoMem[k]) return rvGeoMem[k];
    const { rvGeo: saved = {} } = await chrome.storage.local.get('rvGeo');
    if (saved[k]) return (rvGeoMem[k] = saved[k]);
    let g = null;
    for (const v of SP.placeVariants(loc).filter(x => !x.zip).concat(loc.zip ? [{ city: loc.zip, state: loc.state }] : [])) { // "Lowe's of E. Rutherford" -> "East Rutherford", then the ZIP
      try { const r = await rvGql(RV_GEO_Q, { query: { search: /^\d{5}$/.test(v.city) ? v.city : `${v.city}, ${v.state}`.toLowerCase() } }); if (r && !r.hasError && r.city && (r.stateProv || loc.state) === loc.state) { g = { city: r.city, state: r.stateProv || loc.state, zip: r.postalCode || loc.zip || '' }; break; } } catch (e) { if (e.code === 'stale') throw e; }
    }
    if (!g) return { city: SP.plainCity(loc.city), state: loc.state, zip: loc.zip || '' };
    rvGeoMem[k] = g; saved[k] = g;
    const ks = Object.keys(saved); if (ks.length > 800) ks.slice(0, 200).forEach(x => delete saved[x]);
    chrome.storage.local.set({ rvGeo: saved }).catch(() => {});
    return g;
  }
  async function datRateView(load) {
        const eq = { van: 'VAN', reefer: 'REEFER' }[load.equipment] || (/reefer/i.test(load.equipment) ? 'REEFER' : /van/i.test(load.equipment) ? 'VAN' : 'FLATBED');
    try {
      const [o, d] = await Promise.all([rvGeo(load.origin), rvGeo(load.dest)]);
      const v = { originCity: o.city, originStateProv: o.state, destinationCity: d.city, destinationStateProv: d.state, equipmentType: eq, rateType: 'SPOT', hasGeoAccess: true };
      if (o.zip) v.originPostalCode = o.zip; if (d.zip) v.destinationPostalCode = d.zip;
      const [cur, fc] = await Promise.all([rvGql(RV_RATE_Q, v), rvGql(RV_FC_Q, { query: { originCity: v.originCity, originStateProv: v.originStateProv, destinationCity: v.destinationCity, destinationStateProv: v.destinationStateProv, equipmentType: eq, time: '35DAYS' } }).catch(() => null)]);
      if (!cur || cur.hasError) return { ok: false, error: 'DAT RateView: ' + ((cur && (cur.errorMessage || cur.error)) || 'no data for this lane') };
      // Short lanes come back from DAT as a PER-TRIP rate (RateView "Trip Rate"), not per mile: e.g. Linden -> Swedesboro 89 mi
      // = $569.67 trip + $74.75 fuel = $644. Turn those into per-mile so every total is rate x miles like long lanes.
      const tripRate = r => r && r.average > 20 && r.mileage > 0;
      const pack = r => r && r.average != null ? (tripRate(r)
        ? { avg: r.average / r.mileage, low: r.low / r.mileage, high: r.high / r.mileage, fuel: r.dailyFuelTrip ? r.dailyFuelTrip / r.mileage : (r.dailyFuelMile || 0), miles: r.mileage, perTrip: true, reports: r.reports, companies: r.companies, strength: r.rateStrength, from: r.originAreaName, to: r.destinationAreaName }
        : { avg: r.average, low: r.low, high: r.high, fuel: r.dailyFuelMile || 0, miles: r.mileage, reports: r.reports, companies: r.companies, strength: r.rateStrength, from: r.originAreaName, to: r.destinationAreaName }) : null;
      const areas = {};
      (cur.ratesByArea || []).forEach(a => { areas[a.area] = {}; (a.timeframes || []).forEach(t => { const p = pack(t.rate); if (p) areas[a.area][t.timeframe] = p; }); });
      const best = pack(cur.bestFit);
      const esc = { THREEDAYS: '3_DAYS', SEVENDAYS: '7_DAYS', FIFTEENDAYS: '15_DAYS', THIRTYDAYS: '30_DAYS', SIXTYDAYS: '60_DAYS', NINETYDAYS: '90_DAYS' }[(cur.bestFit || {}).escalation] || '7_DAYS';
      let forecast = null;
      const fr = fc && !fc.hasError && fc.rates && fc.rates.length ? fc.rates[fc.rates.length - 1] : null;
      const fuel = (best && best.fuel) || 0;
      if (fr) forecast = fr.average > 20 && fr.mileage > 0 // per-trip forecast on short lanes
        ? { avg: fr.average / fr.mileage, low: fr.low / fr.mileage, high: fr.high / fr.mileage, fuel, miles: fr.mileage, perTrip: true, date: fr.date, from: fc.origin, to: fc.destination }
        : { avg: fr.average, low: fr.low, high: fr.high, fuel, miles: fr.mileage, date: fr.date, from: fc.origin, to: fc.destination };
      return { ok: true, rv: { eq, areas, o, d, lane: `${o.city}, ${o.state}${o.zip ? ' (' + o.zip + ')' : ''} → ${d.city}, ${d.state}${d.zip ? ' (' + d.zip + ')' : ''}`, available: cur.availableAreas || Object.keys(areas), bestArea: cur.bestFitArea, bestTime: esc, best, forecast } };
    } catch (e) { return { ok: false, error: e.code === 'stale' ? 'stale' : e.message }; }
  }


  // ---------- TRUCKR: every load you have posted right now (so carrier emails get answered with the load's details) ----------
  async function tsListMine() {
    const t = tsToken(); if (!t || t.exp < Date.now() + 5000) return { ok: false, error: 'stale' };
    const me = String(tsClaims().v5AccountUserId || '').toLowerCase(); const out = [];
    for (let pg = 1; pg <= 5; pg++) {
      const j = await tsApi('/loadmanagement/v2/load/nonpublic/search?shouldpreferprimary=false', { searchCriteria: [{ name: 'DeletedState', operator: 'eq', value: '0' }], sortCriteria: [], pagination: { pageSize: 100, pageNumber: pg } }, t.token);
      (j.data || []).forEach(l => {
        const mine = !me || String(l.createdBy || '').toLowerCase() === me || String(l.postAsUserId || '').toLowerCase() === me;
        if (mine && /posted/i.test((l.loadState || {}).loadStateDescription || '')) out.push(l);
      });
      if (!j.pagination || pg >= j.pagination.totalPages) break;
    }
    // 1.44.16: Truckstop's list only has id numbers for the trailer and commodity: add their names, so BIDR and TRUCKR can show (and repost) them
    try {
      const [eqList, comList] = await Promise.all([tsList('/domaindata/v1/equipment', t.token).catch(() => []), tsList('/domaindata/v2/commodity', t.token).catch(() => [])]);
      out.forEach(l => {
        const eid = (l.equipmentAttributes && l.equipmentAttributes.equipmentTypeId) || l.equipmentTypeId; const e = eid != null ? eqList.find(x => String(x.id) === String(eid)) : null;
        if (e && !(l.equipment && (l.equipment.code || l.equipment.description))) { l.equipment = { id: e.id, code: e.code || '', description: e.description || e.definition || e.name || '' }; l.equipmentCode = l.equipment.code; l.equipmentDescription = l.equipment.description; }
        if (l.equipmentAttributes && l.equipmentAttributes.transportationModeId === 4 && !l.loadSize) l.loadSize = 'Partial';
        const c = l.commodityId != null ? comList.find(x => String(x.id) === String(l.commodityId)) : null;
        if (c && !(l.commodity && l.commodity.description)) { l.commodity = { id: c.id, description: c.definition || c.description || c.name || '' }; l.commodityDescription = l.commodity.description; }
      });
    } catch (e) { /* names are extra; the list still works */ }
    return { ok: true, loads: out };
  }
  // 1.44.14: DAT's own Refresh (the way DAT One does it, learned the first time you click Refresh there), then DAT's posting service
  async function datRefresh(m) {
    const [pid, sid] = String(m.id || '').split('@'); if (!pid) return { ok: false, error: 'no id' };
    let T = null; try { T = (await chrome.storage.local.get('datRefreshTpl')).datRefreshTpl; } catch (e) { T = null; }
    if (T && (/oauth|\/token|identity\.|\/auth|login|session|refresh_token|grant_type/i.test(T.url + ' ' + (T.body || '')) || !/posting|shipment|load|graphql/i.test(T.url))) { T = null; try { await chrome.storage.local.remove('datRefreshTpl'); } catch (e) {} }   /* 1.44.15: forget a sign-in call saved by mistake */
    if (T && T.url && !(/\{\{SID\}\}/.test(T.url + T.body) && !sid)) {
      const fill = s => String(s || '').split('{{PID}}').join(pid).split('{{SID}}').join(sid || '');
      const tok = await datToken(); if (!tok) { const e = new Error('stale'); e.code = 'stale'; throw e; }
      const r = await fetch(fill(T.url), { method: T.method || 'POST', headers: Object.assign({ Authorization: tok, Accept: 'application/json' }, T.body ? { 'Content-Type': 'application/json' } : {}), body: T.body ? fill(T.body) : undefined });
      if (r.status === 401) { datTok = ''; const e = new Error('stale'); e.code = 'stale'; throw e; }
      if (r.ok) return { ok: true, refreshed: true, how: 'dat' };
    }
    for (const [p, meth] of [[`/posting/v2/loads/${pid}/refresh`, 'POST'], [`/posting/v2/loads/${pid}/refresh`, 'PUT']]) {
      try { await datApi(p, meth, {}); return { ok: true, refreshed: true, how: 'api' }; } catch (e) { if (e.code === 'stale') throw e; }
    }
    return { ok: false, error: 'no-refresh' };
  }
  async function datRepost(m) {   // an unposted DAT shipment back on the board, same shipment
    const [pid0, sid] = String(m.id || '').split('@');
    if (pid0) { try { await datApi(`/posting/v2/loads/${pid0}`, 'PATCH', { exposure: { isExposed: true } }); return { ok: true, reposted: 1 }; } catch (e) { if (e.code === 'stale') throw e; } }
    return { ok: false, error: 'no-repost' };
  }
  async function datListMine(opt) {
    const out = [];
    for (let pg = 1; pg <= 3; pg++) {
      const list = await datApi(`/shipment/v1/shipmentListingItems?pageSize=50&page=${pg}&orderBy=desc(history.serviced.when)`);
      const arr = Array.isArray(list) ? list : (list && (list.data || list.items)) || [];
      arr.forEach(it => { if (it.postingId && (/^POSTED/i.test(it.status || '') || (opt && opt.unposted && /^UNPOSTED/i.test(it.status || '')))) out.push(it); });   /* BIDR also lists your unposted shipments, the way DAT's My Shipments does */
      if (arr.length < 50) break;
    }
    // the full shipment (hours, weight, length, commodity, comments) when DAT gives it; the list item alone otherwise
    await Promise.all(out.slice(0, 40).map(async it => {
      if (!it.shipmentId) return;
      try { const full = await datApi(`/shipment/v1/shipments/${it.shipmentId}`); if (full && typeof full === 'object') it.full = full; } catch (e) { if (e.code === 'stale') throw e; }
    }));
    return { ok: true, loads: out };
  }

  const wrap = fn => async (data, ctx) => {
    // jobs for both boards run at the same time: keep the other board's sign-in instead of wiping it
    CTX = Object.assign({}, CTX, ctx, { tsJwt: ctx.tsJwt || CTX.tsJwt, datTok: ctx.datTok || CTX.datTok, datUser: ctx.datUser || CTX.datUser });
    if (ctx.datTok) datTok = ctx.datTok;
    try { return await fn(data); }
    catch (e) { return { ok: false, error: (e.code === 'stale' || e.code === 'token') ? 'stale' : e.message }; }
  };
  const req = (load, names, vals) => names.filter((n, i) => !vals[i]);
  return {
    truckstop: {
      quote: wrap(async load => { const r = await tsApiQuote(load); return r.error === 'token' ? { ok: false, error: 'stale' } : r; }),
      post: wrap(async load => {
        const must = req(load, ['Origin', 'Destination', 'Early Pick-Up Date', 'Equipment', 'Weight', 'Length'], [load.origin, load.dest, load.pickupDate, load.equipment, load.weight, load.length]);
        if (must.length) return { ok: true, posted: false, postError: 'Not posted, missing: ' + must.join(', '), filled: 0, total: 6, missed: must };
        const r = await tsApiPost(load);
        if (r.ok || r.error === 'stale') return r;
        return Object.assign({ posted: false, postError: r.error }, r, { ok: true });
      }),
      remove: wrap(tsRemove),
      list: wrap(tsListMine)
    },
    dat: {
      post: wrap(async load => {
        const must = req(load, ['Origin', 'Destination', 'Pickup Earliest', 'Equipment Type', 'Length', 'Weight'], [load.origin, load.dest, load.pickupDate, load.equipment, load.length, load.weight]);
        if (must.length) return { ok: true, posted: false, postError: 'Not posted, missing: ' + must.join(', '), filled: 0, total: 6, missed: must };
        return datApiPost(load);
      }),
      remove: wrap(datRemove),
      quote: wrap(datApiQuote),
      rateview: wrap(datRateView),
      list: wrap(datListMine),
      refresh: wrap(datRefresh),
      repost: wrap(datRepost)
    }
  };
})();
if (typeof module !== 'undefined') module.exports = BOARDS;
