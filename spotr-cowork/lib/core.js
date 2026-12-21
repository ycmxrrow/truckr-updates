/* SPOTR (Fide Freight) — core: defaults, parser, learning, storage.
   Loaded in content scripts, popup, options and the background worker. */
var SP = (function () {
  'use strict';
  // SPOTR (Collin) or SPOTR CoWork (a coworker's copy): CoWork starts with no customers and no one else's name or ids
  const ED = (typeof globalThis !== 'undefined' && globalThis.SP_EDITION) || { name: 'SPOTR', cowork: false };

  // ---------- Equipment catalog (editable in Settings) ----------
  // kw = phrases that identify the trailer in an email. dat/ts = the exact option text on each board.
  const EQUIPMENT = [
    { key: 'flatstep',  name: 'Flatbed or Step Deck', kw: ['flatbed or step deck', 'flatbed/step deck', 'flat or step', 'f/sd'], dat: 'Flatbed/Step Deck - FS', ts: 'FSD - Flatbed or Step Deck', length: 48 },
    { key: 'flatbed',   name: 'Flatbed',     kw: ['flatbed', 'flat bed', 'flatbeds', '48 flat', '53 flat'], dat: 'Flatbed - F', ts: 'F - Flatbed', length: 48 },
    { key: 'stepdeck',  name: 'Step Deck',   kw: ['step deck', 'stepdeck', 'drop deck', 'single drop'], dat: 'Step Deck - SD', ts: 'SD - Step Deck', length: 48 },
    { key: 'doubledrop',name: 'Double Drop', kw: ['double drop'], dat: 'Double Drop - DD', ts: 'DD - Double Drop', length: 48 },
    { key: 'rgn',       name: 'RGN / Lowboy',kw: ['rgn', 'lowboy', 'low boy', 'removable gooseneck'], dat: 'Removable Gooseneck - RG', ts: 'RGN - Removable Gooseneck', length: 53 },
    { key: 'conestoga', name: 'Conestoga',   kw: ['conestoga', 'rolling tarp'], dat: 'Conestoga - CN', ts: 'CONG - Conestoga', length: 48 },
    { key: 'reefer',    name: 'Reefer',      kw: ['reefer', 'refrigerated', 'temp control', 'temp controlled', 'frozen'], dat: 'Reefer - R', ts: 'R - Reefer', length: 53 },
    { key: 'van',       name: 'Dry Van',     kw: ['dry van', 'van', 'vans', '53 van', '53\' van'], dat: 'Van - V', ts: 'V - Van', length: 53 },
    { key: 'hotshot',   name: 'Hotshot',     kw: ['hotshot', 'hot shot'], dat: 'Hotshot - HS', ts: 'HS - Hot Shot', length: 40 },
    { key: 'poweronly', name: 'Power Only',  kw: ['power only'], dat: 'Power Only - PO', ts: 'PO - Power Only', length: 53 },
    { key: 'tanker',    name: 'Tanker',      kw: ['tanker', 'tankers', 'tank trailer', 'tank truck', 'tanker endorsement', 'food grade tanker'], dat: 'Tanker Aluminum - TA', ts: 'TNK - Tanker', length: 42 },
    { key: 'boxtruck',  name: 'Box Truck',   kw: ['box truck', 'straight truck'], dat: 'Straight Box Truck - SB', ts: 'SB - Straight Box Truck', length: 26 }
  ];

  // Accessorials / load options. ts = Truckstop "More Load Options" chips, dat = DAT checkboxes.
  const OPTIONS = [
    { key: 'tarps',   name: 'Tarps',    kw: ['tarp', 'tarps', 'tarped', 'tarping'], ts: ['Tarps'], dat: ["Tarps 6'", "Tarps 8'"] },
    { key: 'chains',  name: 'Chains',   kw: ['chains', 'chained'], ts: ['Chains'], dat: ['Chains'] },
    { key: 'straps',  name: 'Straps',   kw: ['straps', 'strapped'], ts: ['Straps'], dat: ['Straps'] },
    { key: 'coilracks', name: 'Coil Racks', kw: ['coil rack', 'coil racks'], ts: ['Coil Racks'], dat: ['Coil Racks'] },
    { key: 'dunnage', name: 'Dunnage',  kw: ['dunnage'], ts: ['Dunnage'], dat: ['Dunnage Required'] },
    { key: 'team',    name: 'Team',     kw: ['team'], ts: ['Team'], dat: ['Team'] },
    { key: 'hazmat',  name: 'HazMat',   kw: ['hazmat', 'haz mat', 'hazardous'], ts: ['Hazardous'], dat: ['HazMat'] },
    { key: 'oversize',name: 'Over-Dimensional', kw: ['oversize', 'over dimensional', 'od load', 'permits', 'wide load'], ts: ['Oversized'], dat: ['Over-Dimensional'] },
    { key: 'sides',   name: 'With Sides', kw: ['with sides', 'side kit'], ts: ['Sides'], dat: ['With Sides'] },
    { key: 'ramps',   name: 'Ramps',    kw: ['ramps'], ts: ['Ramps'], dat: ['Ramps'] }
  ];

  // Commodity guesses (Truckstop dropdown text). Learning adds to this per customer.
  const COMMODITY_KW = [
    { kw: ['steel', 'sheet', 'sheets', 'coil', 'coils', 'plate', 'beam', 'beams', 'rebar', 'pipe', 'tubing', 'angle iron', 'i-beam', 'galvanized'], val: 'Steel Products' },
    { kw: ['lumber', 'plywood', 'osb', 'timber'], val: 'Lumber' },
    { kw: ['machinery', 'excavator', 'loader', 'forklift on'], val: 'Machinery' },
    { kw: ['brick', 'cinder block', 'pavers', 'concrete'], val: 'Building Materials' },
    { kw: ['aluminum'], val: 'Aluminum' }
  ];

  const STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AB BC MB NB NL NS ON PE QC SK'.split(' ');

  const DEFAULT_SETTINGS = {
    myDomain: ED.cowork ? '' : 'fidefreight.com',
    me: ED.cowork ? { name: '', email: '', phone: '' } : { name: 'Collin Morrow', email: 'collin@fidefreight.com', phone: '313-484-3519' },
    readPictures: !!ED.cowork,      // read a load list pasted as a picture from ANY sender (CoWork learns this pattern for everyone)
    autoLists: !!ED.cowork,         // a sender who emails lists of loads: each newer list replaces the last (loads missing from it come down)
    rateOffset: 200,                // posted rate = target - offset (learned per customer)
    pickupMode: 'today',            // today | nextBusinessDay
    transitDays: 1,
    ts: { pickupStart: '09:00', pickupEnd: '15:00', dropStart: '07:00', dropEnd: '15:00' },
    dat: { pickupHours: '07:00-15:00', dropHours: '07:00-15:00' },
    reviewUnknownSenders: false,    // true = a new customer's Spot Post opens the review panel first (off: one click, review only when something's missing)
    reviewKnownSenders: false,      // known customers = true one-click
    sites: {
      dat: {
        enabled: true, label: 'DAT One',
        url: 'https://one.dat.com/my-shipments/forms/new-shipment',
        preSteps: ['New Shipment', 'Post a Shipment'],
        autoPost: false,
        postButtons: ['Post'],
        includeRate: true, includeComments: true
      },
      truckstop: {
        enabled: true, label: 'Truckstop',
        url: 'https://main.truckstop.com/app/post/loads/manage#loads/loads',
        preSteps: ['Post Load', 'Post a Load', 'Post Loads', 'New Load', 'Add Load', '+ Post Load'],
        preStepsAny: true,               // these are alternatives: click whichever one is on the page
        autoPost: false,
        postButtons: ['Post Load', 'Post'],
        mode: 'Truck Load'
      }
    },
    windowLayout: 'sideBySide',
    tsPostAsUserId: ED.cowork ? '' : 'cf957c99-a269-71d0-8141-ac051acdf3d7', postAsV: 2, // Truckstop "Post As": Collin Morrow (CoWork: blank = whoever is signed in)
    syncBoards: true,                // covered -> take posts down; changed details -> update the posts
    invisible: true,                 // Spot Post fills and posts on both boards in the background (no tabs/windows)
    // Quick quote: market rate from Truckstop Rate Insights (and DAT market rates) + your margin
    quote: {
      hotshotMinMiles: 250,          // Truckstop shows no Hot Shot rates on shorter runs -> quote with Flatbed
      datForFlatbed: true,           // Flatbed quotes also pull DAT RateView (2 pricing sources)
      sources: { truckstop: true, dat: false }, // DAT market rate can be switched on in Settings
      basis: 'truckstop',            // truckstop | dat | higher | average  (falls back to whichever came back)
      margin: 12, marginType: 'percent', marginV: 2, // 12% on the carrier rate (Premium Steel keeps +$200 in its own setup)
      roundTo: 25,
      template: 'Hi {first},\n\nWe can cover {origin} to {dest} ({equipment}) on {pickup} for {rate} all-in.\n\nThanks,',
      keepOpen: false,
      tsRateUrl: 'https://main.truckstop.com/app/rateinsights/',
      showWindow: false               // quotes run in a hidden frame: no tabs, windows or pop-ups
    },     // sideBySide | tabs
    selectors: { dat: {}, truckstop: {} }, // taught selectors (Teach mode)
    equipment: EQUIPMENT,
    options: OPTIONS,
    commodityKw: COMMODITY_KW
  };

  const SEED_PROFILES = ED.cowork ? {} : {
    '@brownstrauss.com': {
      email: '@brownstrauss.com', name: 'Brown Strauss Steel', company: 'Brown Strauss Steel', postQuotes: true,
      equipment: 'flatbed', lockEquipment: false, length: 48, options: [], // flatbed unless the email asks for a hotshot (or it's light enough for one)
      tsCommodity: 'Steel Products', datCommodity: 'Steel Beams', force: ['datCommodity', 'lockEquipment', 'noteTags', 'longNoteTags', 'equipment', 'defaultOrigin', 'fixedOrigin', 'ocrImages'], // always Steel Beams (per Collin), even over an older saved setting
      defaultOrigin: { city: 'Peotone', state: 'IL', zip: '60468' }, fixedOrigin: true, contacts: ['John Robinson', 'Brandon Salin'], // pickup is ALWAYS Peotone: every "1st stop / 2nd stop" in their emails is a delivery
      noteTags: [], longNoteTags: ['Legal Load'], longFreightOk: true, ocrImages: true, // their pick lists come as pictures // over 53': say "Legal Load" (it's legal), no stretch warning
      posts: 1, seeded: true, seedVer: 9 // v9: reads their pick-list pictures (one load, every row a drop); v8: knows John Robinson + Brandon Salin by name (Outlook often shows only the name); v7: always pick up in Peotone (stops are drops); v6: hotshots allowed, Legal Load only over 53'; v5: Steel Beams; v4: back to 48' default (older SPOTR saved one load's 60' as the default)
    },
    '@labsupplytx.com': {
      email: '@labsupplytx.com', name: 'Lab Supply', company: 'Lab Supply', quoteOnly: true, quoteMode: 'rateview',
      equipment: 'van', lockEquipment: true, quotePct: 12, roundTo: 1, knownOrigins: ['Richmond, IN', 'Columbia City, IN'],
      contacts: ['Christy Cook'], subjectRe: 'NEED RATES', seedVer: 6, defaultWeight: 43500, defaultDatCommodity: 'Pet Feed', // no weight in the email -> 43,500 lbs
      tsCommodity: 'Food Products (non-perishable)', commodityWords: ['animal bedding', 'bedding', 'cat litter', 'litter', 'shavings', 'wood pellets', 'pellets', 'hay', 'straw', 'bird ?seed', 'pet food', 'dog food', 'cat food'],
      force: ['defaultDatCommodity', 'tsCommodity', 'commodityWords'], // Pet Feed (Truckstop has no pet feed: Food Products) unless the email names the goods
      postSingle: true, // a one-lane email ("11/5 / HAW RIVER, NC – DURHAM, NC / DELIVERY 11/5 BY 2PM") can be quoted or spot posted
      posts: 0, seeded: true
    },
    '@cssincusa.com': { // "We need to get a freight rate…": Pick Up Address / Delivery Address blocks, ctns, pallets, lbs, dims, Commodity:, REFERENCE # … SO #
      email: '@cssincusa.com', name: 'CSS Inc', company: 'CSS Inc', postQuotes: true,
      equipment: 'van', lockEquipment: true, smallVan: true, // small (1-2 pallets, light) = sprinter van size: post as a partial van
      posts: 0, seeded: true, seedVer: 1
    },
    '@bluebladesteel.com': { // Elena (Blue Blade Steel): "Please quote… Pick up zip-42101 / Deliver zip-07033 / Full truck (dryvan only)" — palletized steel coils, straps (Collin, 12/15)
      email: '@bluebladesteel.com', name: 'Blue Blade Steel', company: 'Blue Blade Steel', postQuotes: true, contacts: ['Elena'],
      equipment: 'van', lockEquipment: true, length: 53, posts: 0, seeded: true, seedVer: 1
    },
    'notifications@freightview.com': { // Freightview TMS "Spot quote request" emails (Homelike Flooring): Equipment / Hauling / Pick up / Deliver at blocks, quoted in their portal
      email: 'notifications@freightview.com', name: 'Homelike Flooring (Freightview)', company: 'Homelike Flooring', postQuotes: true, exactSender: true,
      equipment: 'van', lockEquipment: false, noLearnEq: true, length: 53, defaultDatCommodity: 'Flooring', posts: 0, seeded: true, seedVer: 1
    },
    'insighttms@t-insight.com': { // Insight TMS (MercuryGate) "Request for Bids" for VALLEN - USA / VALLEN - CANADA
      email: 'insighttms@t-insight.com', name: 'Vallen (Insight TMS bids)', company: 'Vallen', postQuotes: true, exactSender: true,
      equipment: 'van', lockEquipment: false, noLearnEq: true, noHotshot: true, smallVan: true, // 53' dry van unless the bid says otherwise
      defaultDatCommodity: 'Industrial Supplies', contactBy: 'email', // carriers reach you by email only on Vallen posts
      force: ['equipment', 'noLearnEq', 'lockEquipment'], posts: 0, seeded: true, seedVer: 3
    },
    '@southshorecompanies.com': { // Kyle Plummer: "Pick up – St Joseph, MI / Delivery- West Chester Twn, OH 45069", truckloads
      email: '@southshorecompanies.com', name: 'Southshore Companies', company: 'Southshore Companies', postQuotes: true,
      equipment: 'van', lockEquipment: true, length: 53, defaultWeight: 30000, defaultDatCommodity: 'Cardboard Boxes/Recycling materials', contacts: ['Kyle Plummer'], placeAlias: { 'st\\.?\\s*joe': 'St Joseph, MI 49085' }, force: ['placeAlias'], posts: 0, seeded: true, seedVer: 4 // "St Joe" = their St. Joseph, MI (12/21)
    },
    '@rogersfoam.com': { // Sharad Hulsoor: "Need a rate for this with loading tomorrow. / Coldwater MI 49036 to Morrisville PA 19067"
      email: '@rogersfoam.com', name: 'Rogers Foam', company: 'Rogers Foam Corporation', postQuotes: true,
      equipment: 'van', lockEquipment: true, length: 53, defaultWeight: 44000, contacts: ['Sharad Hulsoor'], posts: 0, seeded: true, seedVer: 1
    },
    'tms@hatfieldandassociates.com': { // Modine (bids through Hatfield & Associates' TMS): SPOTR fills the bid page
      email: 'tms@hatfieldandassociates.com', name: 'Modine', company: 'Modine (Hatfield & Associates)', exactSender: true, quoteOnly: true,
      bid: { name: 'Collin', phone: '313-484-3519', email: 'collin@fidefreight.com', quoteNo: '1', marginPct: 12 }, posts: 0, seeded: true, seedVer: 1
    },
    'carrierdevelopment@quad.com': { // "Quad Spot Quote Loads": Load Id / Trip Id table with every stop ZIP. Spot post them; the newest list replaces the last
      email: 'carrierdevelopment@quad.com', exactSender: true, name: 'Quad Spot Quote', company: 'Quad', equipment: 'van', lockEquipment: false, length: 53,
      listReplaces: true, autoPostList: false, defaultDatCommodity: 'Printed Materials', tsCommodity: 'Paper', datCommodity: '', contactBy: 'email', listMin: 1, force: ['contactBy', 'listReplaces', 'listMin', 'tsCommodity', 'datCommodity', 'defaultDatCommodity'], posts: 0, seeded: true, seedVer: 3 // DAT: your email only, no phone; every email (even 1 load) replaces the last list
    },
    '@dantzler1865.com': { // Joel Montero (Dantzler Inc, lumber): "Please provide me with rate for Flatbed with 8' tarps" + Pick up: / Deliver: address blocks
      email: '@dantzler1865.com', name: 'Dantzler', company: 'Dantzler Inc', postQuotes: true, contacts: ['Joel Montero'],
      equipment: 'flatbed', lockEquipment: false, length: 48, options: ['tarps'], defaultWeight: 45000, defaultDatCommodity: 'Lumber', tsCommodity: 'Lumber', autoUpdate: false, force: ['autoUpdate'], // no reposting on its own: you Spot Post Dantzler loads yourself
      posts: 0, seeded: true, seedVer: 2 // no weight in their emails: a full flatbed of lumber, 45,000 lbs (change in Settings -> Customers)
    },
    '@quad.com': { // Daniel Schoen (Quad dispatch): "West Fargo – 3 drops I can do $2300" + the load list pasted as a picture
      email: '@quad.com', name: 'Quad', company: 'Quad', postQuotes: true, equipment: 'van', lockEquipment: false, length: 53,
      noPostRate: false, rateOffset: 200, contactBy: 'email', force: ['noPostRate', 'rateOffset', 'contactBy', 'tsCommodity', 'datCommodity', 'defaultDatCommodity'], // DAT: your email only, no phone; post the rate $200 under Daniel's target
      ocrImages: true, defaultDatCommodity: 'Printed Materials', tsCommodity: 'Paper', datCommodity: '', homeState: 'WI', posts: 0, seeded: true, seedVer: 4 // v3: $200 under target (was $300)
    },
    '@ntlifts.com': { // Tim Byl (New Tec / NT Lifts, Sioux Center IA): "New Tec Load List" with the loads in an attached PDF (Origin | Destination | Load Size | Weight | Trailer Type | Rate)
      email: '@ntlifts.com', name: 'NT Lifts', company: 'New Tec (NT Lifts)', postQuotes: true, readPdf: true, contacts: ['Tim Byl'],
      equipment: 'flatbed', lockEquipment: false, length: 48, datCommodity: 'Material Handling Equipment', tsCommodity: 'Machinery Used or Reconditioned', contactBy: 'email', rateOffset: 150, force: ['readPdf', 'datCommodity', 'contactBy', 'rateOffset'], // lifts and construction equipment (Tim, 11/19); DAT: your email only, no phone (12/14)
      posts: 0, seeded: true, seedVer: 4
    },
    '@srinc.us.com': { // Dalpat Singh / Ravi S (Sigma Recycling Inc): "Bloomington MN to Anderson IN / 53"FT - 44K" + "1 Load pick-up Tuesday 12/01 and delivery Wednesday 12/02 @ 12PM"
      email: '@srinc.us.com', name: 'Sigma Recycling', company: 'Sigma Recycling Inc', postQuotes: true, subjectLoads: true, contacts: ['Dalpat Singh', 'Ravi S'],
      equipment: 'van', lockEquipment: false, length: 53, defaultWeight: 44000, defaultDatCommodity: 'Scrap', datCommodity: 'Scrap', tsCommodity: 'Scrap', force: ['subjectLoads'],
      posts: 0, seeded: true, seedVer: 1
    },
    '@aamstrand.com': { // Jessica Amador (AAM Strand, Manteno IL): "Looking to book a full truck load from Manteno IL to Kenosha Wi … COMMODITY: ROPE, NEW"
      email: '@aamstrand.com', name: 'AAM Strand', company: 'AAM Strand', postQuotes: true, contacts: ['Jessica Amador'],
      equipment: 'van', lockEquipment: false, length: 53, defaultDatCommodity: 'Rope', posts: 0, seeded: true, seedVer: 1 // a full truckload, 53' dry van unless she says otherwise
    },
    '@zschimmer-schwarz.com': { // Khalia Batson (Zschimmer & Schwarz, Milledgeville GA): kosher tanker loads ("COCONUT FATTY ACID (C101) - KOSHER", 45,000 lbs, 110-120°F)
      email: '@zschimmer-schwarz.com', name: 'Zschimmer & Schwarz', company: 'Zschimmer & Schwarz', postQuotes: true, contacts: ['Khalia Batson'],
      equipment: 'tanker', lockEquipment: false, length: 42, defaultWeight: 45000, tsCommodity: 'Chemicals', force: ['equipment', 'tsCommodity'],
      posts: 0, seeded: true, seedVer: 1
    },
    '@rfplumber.com': { // Matt Ensworth / Kevin Dolan: "Troutdale Oregon too Oroville CA 12,000 LBS ready", "Orovillle too Campbell plus sf 9900 lbs"
      email: '@rfplumber.com', name: 'RFP Lumber', company: 'RFP Lumber Co', postQuotes: true, terse: true, alwaysQuote: true,
      equipment: 'flatbed', lockEquipment: false, length: 48, defaultDatCommodity: 'Lumber', partialUnder: 24000, partialLength: 20, partialAlsoAs: ['hotshot'],
      homeState: 'CA', knownCities: { oroville: 'CA', troutdale: 'OR', campbell: 'CA', 'san francisco': 'CA' }, cityAliases: { sf: 'San Francisco, CA' },
      tsCommodity: 'Lumber', datCommodity: 'Lumber', force: ['tsCommodity', 'datCommodity', 'partialUnder', 'partialLength'], // always lumber; light loads (multi-stop too) are 20' partials unless he says the space
      contacts: ['Matt Ensworth', 'Kevin Dolan'], posts: 0, seeded: true, seedVer: 4
    },
    '@newtechwood.com': {
      email: '@newtechwood.com', name: 'NewTechWood', company: 'NewTechWood', quoteOnly: true,
      partialHotshotPct: 70, force: ['partialHotshotPct'], blendQuote: true, seedVer: 4, // partial: send 70% of the full quote (was 80% until 11/12/2026, not competitive); price = DAT Flatbed + TS Flatbed + TS Hotshot averaged
      lockEquipment: false, posts: 0, seeded: true
    },
    'steve@premiumsteelsales.com': {
      email: 'steve@premiumsteelsales.com', name: 'Steve Mullaly', company: 'Premium Steel Sales',
      equipment: 'flatbed', lockEquipment: true, length: 48, options: ['tarps'],
      tsCommodity: 'Steel Products', datCommodity: 'note:first', // DAT commodity = first part of his note ("Sheets on Skids")
      ts: { pickupStart: '09:00', pickupEnd: '15:00', dropStart: '07:00', dropEnd: '15:00' },
      dat: { pickupHours: '07:00-15:00', dropHours: '07:00-15:00' },
      transitDays: 1, rateOffset: 200, quoteMargin: 200, listReplaces: true, autoPostList: true, posts: 1, seeded: true, seedVer: 5
    }
  };

  // ---------- small utils ----------
  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const mdyyyy = iso => { const d = fromIso(iso); return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`; };
  const mdyy = iso => { const d = fromIso(iso); return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${String(d.getFullYear()).slice(2)}`; };
  const to12h = hm => { let [h, m] = hm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${pad(m)} ${ap}`; };
  const money = n => n == null || n === '' ? '' : '$' + Number(n).toLocaleString('en-US');
  const lbs = n => n == null || n === '' ? '' : Number(n).toLocaleString('en-US');
  const ascii = s => (s || '').replace(/[\u2012-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  const titleCase = s => s.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, (m, p, c) => p + c.toUpperCase()); // "lowe's" -> "Lowe's" (not "Lowe'S")
  // A place name the boards can look up: "Lowe's of E. Rutherford" -> "East Rutherford", "Ft. Wayne" -> "Fort Wayne"
  const DIR = { n: 'North', s: 'South', e: 'East', w: 'West', ne: 'Northeast', nw: 'Northwest', se: 'Southeast', sw: 'Southwest' };
  function plainCity(c) {
    let t = String(c || '').trim();
    t = t.replace(/^.*?\b[\w&.-]+['’]s\s+(?:of|in|at)\s+/i, '');                  // "Lowe's of …", "Menard's in …"
    t = t.replace(/^(?:the\s+)?(?:[\w&.'’-]+\s+){0,3}(?:warehouse|plant|dc|distribution center|store|yard|terminal|facility|mill)\s+(?:of|in|at)\s+/i, '');
    t = t.replace(/^(n|s|e|w|ne|nw|se|sw)\.?\s+(?=[a-z])/i, (m, d) => DIR[d.toLowerCase()] + ' ');
    t = t.replace(/^ft\.?\s+/i, 'Fort ').replace(/^mt\.?\s+/i, 'Mount ').replace(/^pt\.?\s+/i, 'Port ');
    return t.replace(/\s+/g, ' ').trim();
  }
  // every way worth trying to find a place on a board, best first
  function placeVariants(loc) {
    const out = [], add = (city, zip) => { const k = (city || '') + '|' + (zip || ''); if (city && !out.some(x => x.k === k)) out.push({ k, city, state: loc.state, zip: zip || '' }); };
    const pc = plainCity(loc.city);
    add(loc.city, loc.zip); add(pc, loc.zip); add(pc, '');
    if (/^saint\s/i.test(pc)) add(pc.replace(/^saint\s/i, 'St. '), ''); if (/^st\.?\s/i.test(pc)) add(pc.replace(/^st\.?\s/i, 'Saint '), '');
    const words = pc.split(' '); if (words.length > 2) add(words.slice(-2).join(' '), ''); // last resort: the last two words
    return out.map(({ k, ...x }) => x);
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // shippers are closed: New Year's Day, Memorial Day, July 4th, Labor Day, Thanksgiving, Christmas
  const holidayCache = {};
  function isHoliday(d) {
    const y = d.getFullYear();
    const H = holidayCache[y] || (holidayCache[y] = (() => {
      const nth = (m, wd, n) => { const x = new Date(y, m, 1); x.setDate(1 + (wd - x.getDay() + 7) % 7 + 7 * (n - 1)); return x; };
      const lastMon = (() => { const x = new Date(y, 5, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; })();
      const tg = nth(10, 4, 4), tg2 = new Date(tg); tg2.setDate(tg2.getDate() + 1);
      const obs = x => { const o = new Date(x); if (o.getDay() === 6) o.setDate(o.getDate() - 1); else if (o.getDay() === 0) o.setDate(o.getDate() + 1); return o; };
      return new Set([new Date(y, 0, 1), lastMon, obs(new Date(y, 6, 4)), nth(8, 1, 1), tg, tg2, new Date(y, 11, 24), obs(new Date(y, 11, 25))].map(x => `${x.getMonth()}-${x.getDate()}`));
    })());
    return H.has(`${d.getMonth()}-${d.getDate()}`);
  }
  const offDay = r => r.getDay() === 0 || r.getDay() === 6 || isHoliday(r);
  function addBusinessDays(d, n) {
    const r = new Date(d);
    while (offDay(r)) r.setDate(r.getDate() + 1);
    let left = n;
    while (left > 0) { r.setDate(r.getDate() + 1); if (!offDay(r)) left--; }
    return r;
  }
  function hasPhrase(text, phrase) {
    const p = phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
    return new RegExp('(^|[^a-z0-9])' + p + '(?=$|[^a-z0-9])', 'i').test(text);
  }
  const STOP = new Set('the and for with from to on of a an at in is are be by or this that load loads available skids skid pick pickup deliver delivery unload side lbs please thanks thank you rate all'.split(' '));
  const tokens = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t));

  // ---------- parser ----------
  // City, ST 12345  — the comma is optional ("Gary IN 46402") when the state is in capitals and a ZIP follows
  const LOC = "([A-Za-z](?:[A-Za-z.'\\-]| (?! )){1,40}?)(,\\s*|\\s+(?!(?:of|or|in|on|to|at|by|an|as|is|it|my|we|up|so|no|do|if|be|us|am|go|me|he)(?![A-Za-z])(?!\\.?,?\\s+\\d{5})))([A-Za-z]{2})\\.?(?:,?\\s+(\\d{5})(?:-\\d{4})?)?(?![A-Za-z])";
  const LANE_RE = new RegExp(LOC + "\\s*(?:to|-+>?|–|—|→|>|=>|/|thru)\\s*" + LOC, 'i');
  const LANE_RE_G = new RegExp(LANE_RE.source, 'gi');
  const LOC_RE = new RegExp(LOC, 'i');
  const ORIGIN_LABEL = /^\s*(?:origin|pick\s*-?\s*up|pu|shipper|ship\s*from|from)\b\s*[:#-]?\s*/i;
  const DEST_LABEL = /^\s*(?:destination|dest|del(?:ivery)?|drop|consignee|ship\s*to|to)\b\s*[:#-]?\s*/i;

  function cleanCity(c) {
    c = String(c || '').replace(/^.*\b(?:from|out of)\s+(?=[A-Z])/, ''); // "Can you quote a flatbed from Elkhart" -> "Elkhart"
    // "A blind shipment from Lake Odessa" / "Load picking up in Flint" -> just the city
    c = String(c || '').replace(/^.*?\b(?:shipments?|loads?|freight|picks?|picking up|pick-?up|pu|ships?|shipping|leaving|going|coming|delivering|delivers?)\s+(?:out\s+)?(?:from|in|at|out of)\s+/i, '').replace(/^(?:an?|the)\s+(?:\w+\s+){0,3}?from\s+/i, '');
    c = plainCity(c); // "Lowe's of E. Rutherford" -> "East Rutherford", "Ft. Wayne" -> "Fort Wayne"
    return titleCase(c.replace(/^(?:from|origin|pu|pickup|pick up|ship from|to|dest|destination|del|delivery)(?:\s*[:\-]\s*|\s+)/i, '').replace(/\s+(?:twn|twp|township)\.?$/i, '').trim()); // "West Chester Twn" -> West Chester ("Greenwood Village" stays)
  }
  // words in front of a city that aren't part of its name: "Need a flatbed Gary" -> "Gary", "Up to 3 loads Gary" -> "Gary"
  const CONNECT = new Set(['of', 'or', 'in', 'the', 'on', 'de', 'la', 'del', 'du', 'le', 'by', 'and', 'au']);
  function leadTrim(raw, st) {
    let ws = String(raw || '').trim().split(/\s+/);
    if (ws.length < 2) return raw;
    const mixed = /[A-Z]/.test(raw) && /[a-z]/.test(raw); // all-caps / all-lowercase text carries no clue
    if (mixed) { // place names are capitalized: everything up to the last lowercase word (or number) is the sentence around it
      let j = -1; ws.forEach((w, k) => { if ((/^[a-z]/.test(w) && !CONNECT.has(w.toLowerCase()) && !/^d'/.test(w)) || /^\d+$/.test(w)) j = k; });
      if (j >= 0 && j + 1 < ws.length) ws = ws.slice(j + 1);
    }
    while (ws.length > 1 && NOT_CITY.has(ws[0].toLowerCase().replace(/[^a-z]/g, '')) && (!mixed || /^[a-z]/.test(ws[0])) && !stateCityExact(ws.join(' '), st)) ws.shift(); // "Van Buren" / "Flat Rock" stay whole
    return ws.join(' ');
  }
  function mkLoc(m, i) {
    const rawSt = m[i + 2] || '', st = rawSt.toUpperCase();
    if (!STATES.includes(st)) return null;
    if (!m[i + 1].includes(',') && (rawSt !== st || !m[i + 3])) return null; // no comma: need "IN 46402"
    const whole = String(m[i] || '').trim();
    const city = stateCityExact(whole, st) ? titleCase(whole) : cleanCity(leadTrim(whole, st)); // "King of Prussia" is a real city: leave it alone
    if (!city || city.length < 2) return null;
    return { city, state: st, zip: m[i + 3] || '' };
  }

  // ---- quote-request emails (no "A to B" line) ----
  // emails ABOUT a quote (results, thank-yous, awards, tenders) are not requests for one
  const QUOTE_RESULT_RE = /\b(bid (?:was )?declined|quote (?:was )?(?:not )?accepted|(?:has|have) accepted your (?:quote|bid)|accepted your (?:quote|bid)|thank(?:s| you) for (?:your|the) (?:quote|bid)|you quoted|was not accepted|bid (?:was )?(?:awarded|lost|rejected)|quote (?:has been )?(?:awarded|received|submitted|expired|cancell?ed)|load tender|tender for load)\b/i;
  // subjects that ask for a price ("Lansing, Michigan quote; 11/4", "Spot quote request", "NEED RATES", "RFQ")
  const QUOTE_SUBJ_RE = /\b(quotes?|quoting|rates?\s+(?:needed|request)|need(?:ing)? rates?|rfq|rfp|bid request|spot (?:bid|quote|quoting)|pricing)\b/i;
  const QUOTE_RE = /\b(please quote|(?:see|get|have|need) (?:your|a|some) (?:rates?|quotes?|pricing)|(?:would like|want) (?:to see )?(?:your |a |some )?(?:rates?|quotes?|pricing)|(?:please )?provide (?:a |(?:us|me) (?:a |with (?:a )?)?)?(?:spot )?(?:quote|rate|price)s?|available for spot quot\w*|spot quot\w*|request(?:ed)? to quote|quote request|need(?:ing)? rates?|rates? needed|(?:send|give) (?:me|us) (?:a |your )?(?:best )?(?:rate|quote|price|offer|number)|(?:your|a) best (?:offer|rate|price|number)|looking to book (?:a |an )?(?:full truck\s*load|truck\s*load|ftl|shipment)|bid on|quote (?:a|on|for|request|me|this|these)|quotes? needed|rate request|request for (?:a )?(?:quote|rate)|need (?:a )?(?:rate|quote|price)|rates? (?:on|for) (?:this|these|the following)|can you (?:quote|price)|pricing (?:on|for)|price (?:on|for) (?:this|these)|what (?:would|will|do) you (?:charge|need)|how much (?:would|to|for)|looking to (?:ship|move|deliver|send)|need a truck|looking for a truck|(?:can|could|may) (?:i|we) (?:get|have|see) (?:a |some )?(?:rates?|quotes?|prices?|pricing)|(?:can|could) you (?:send|give|get) (?:me|us) (?:a |some )?(?:rates?|quotes?|prices?|pricing)|what (?:can|could) you do (?:it|this|that) for|what(?:'s| is| would be) (?:your|the) (?:rate|price|cost))\b|^\s*quote\s*:?\s*$/im;
  // operational emails about loads already booked: not spot posts, not quote requests
  const OPS_RE = /\b(pod|p\.o\.d\.|proof of delivery|bol\b|bill of lading|invoice|rate con(?:firmation)?|load tender|tender(?:ed)?|please schedule|appointment (?:is )?(?:confirmed|scheduled|set)|tracking (?:update|link)|eta\b|has (?:been )?delivered|picked up|check call|detention|lumper|claim|carrier packet|w-?9|insurance cert)/i;
  const ORIG_LBL = /^\s*(?:pick\s*-?\s*up\s*(?:at|from|location|address)|ship(?:ping)?\s*from|origin|shipper|pu\s*location|location)\s*:?\s*$/i;
  const DEST_LBL = /^\s*(?:ship(?:ping)?\s*to|deliver(?:y)?\s*(?:to|location|address)?|consignee|destination|drop\s*(?:off)?(?:\s*location)?|receiver)\s*:?\s*(.*)$/i;
  const CSZ = new RegExp("^\\s*([A-Za-z][A-Za-z.' \\-]{1,30}?)(,\\s*|\\s+)([A-Za-z]{2})\\.?(?:,?\\s+(\\d{5})(?:-\\d{4})?)?\\s*$");
  let fullStRe = null;
  function cszLine(t, loose) {             // "JACKSONVILLE, FL 32219" / "Charlotte NC" / "Jacksonville, Florida 32220"
    let m = (t || '').trim().match(CSZ);
    if (!m && /,\s*[A-Za-z]{4,}/.test(t || '')) { // the state written out in full
      fullStRe = fullStRe || new RegExp(',\\s*(' + Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).join('|') + ')\\.?(?=\\s+\\d{5}(?:-\\d{4})?\\s*$|\\s*$)', 'i');
      const t2 = String(t).trim().replace(fullStRe, (x, n) => ', ' + STATE_NAMES[n.toLowerCase().replace(/\s+/g, ' ')]);
      if (t2 !== String(t).trim()) m = t2.match(CSZ);
    }
    if (!m) return null;
    const st = m[3].toUpperCase();
    if (!STATES.includes(st)) return null;
    if (!m[2].includes(',') && !(m[4] || (loose && m[3] === st))) return null;
    const full = m[1].trim().replace(/\s+vlg\.?$/i, ' Village'), short = full.replace(/\s+(?:twn|twp|township|village)\.?$/i, '');
    return { city: titleCase(/\svillage$/i.test(full) && (stateCityExact(full, st) || (m[4] && !stateCityExact(short, st))) ? full : short), state: st, zip: m[4] || '' }; // "Greenwood Village, CO" is a real town; "West Chester Twp" -> West Chester
  }
  function findQuoteLane(lines) {
    let origin = null, dest = null, oLine = -1, dLine = -1;
    // destination: address block under "Shipping To:" / "Deliver To:" / "Consignee"
    lines.forEach((l, i) => {
      if (dest) return;
      const m = l.match(DEST_LBL);
      if (!m) return;
      const same = cszLine(m[1]); if (same) { dest = same; dLine = i; return; }
      // the block's City, ST ZIP line is the real address; a store name like "LOWE'S OF E. RUTHERFORD, NJ" above it is not
      let first = null, fl = -1;
      for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) { if (/^\s*(?:pick\s*-?\s*up|p\/?u\b|origin|shipper|ship(?:ping)?\s*from)/i.test(lines[j]) || DEST_LBL.test(lines[j])) break; /* "Deliver next week 12/29" then "Pick up St Joe": the pickup's place isn't the delivery */ const c = cszLine(lines[j]); if (!c) continue; if (c.zip) { dest = c; dLine = j; break; } if (!first) { first = c; fl = j; } }
      if (!dest && first) { dest = Object.assign({}, first, { city: plainCity(first.city) }); dLine = fl; }
    });
    // origin: labeled block, or a table/inline "Shipper Name - City ST" (e.g. "Dixie Plywood - Charlotte NC")
    lines.forEach((l, i) => {
      if (origin || i === dLine) return;
      if (ORIG_LBL.test(l)) { for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) { const c = cszLine(lines[j]); if (c) { origin = c; oLine = j; return; } } }
      const cells = l.split(/\t|\s{2,}/).map(c => c.trim()).filter(Boolean);
      for (const c of cells.reverse()) {
        const part = c.replace(/\s*[(\[][^)\]]*[)\]]\s*$/, '').split(/\s[-–—@]\s|\s\/\s/).pop();
        const hit = cszLine(part, true);
        if (hit && (c !== part || /location|ship|pick/i.test(lines[i - 1] || ''))) { origin = hit; oLine = i; return; }
      }
    });
    if (!origin || !dest) return null;
    return { line: Math.min(oLine, dLine), origin, dest, laneText: '', quoteStyle: true };
  }

  // ---- smarter quote-request reading ----
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function monthDate(str, base) { // "Tue, Nov 3, 2026" / "November 3" / "Nov. 3rd"
    const m = (str || '').match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i);
    if (!m) return null;
    return parseDate(`${MONTHS[m[1].toLowerCase()]}/${m[2]}${m[3] ? '/' + m[3] : ''}`, base);
  }
  // tables (TMS / shipper spot lists): read the header row, then one lane per row
  const COLS = [
    ['ref', /^(load|shipment|order|pro|bol|quote)\s*(id|#|no\.?|number)?$|^ref(erence)?\s*#?$/i],
    ['pu', /^(pickup|pick\s*up|ship|ready)\s*(date|dt|time)?$|^origin\s*(date|dt|time)$|^pu\s*date$/i], // a bare "Origin" column is the place (NT Lifts' load list), not the date
    ['oCity', /^(origin|orig|pickup|shipper|from)\s*city$/i], ['oSt', /^(origin|orig|pickup|shipper|from)\s*(st|state|prov)$/i], ['oZip', /^(origin|orig|pickup|shipper|from)\s*(zip|postal)/i],
    ['oCsz', /^(origin|orig|pickup|from|shipper)$|^(origin|pickup)\s*(location|city\/st(ate)?)$/i],
    ['del', /^(delivery|deliver|del|drop|due|dest(ination)?)\s*(date|dt|time)$/i],
    ['dCity', /^(dest(ination)?|delivery|consignee|to)\s*city$/i], ['dSt', /^(dest(ination)?|delivery|consignee|to)\s*(st|state|prov)$/i], ['dZip', /^(dest(ination)?|delivery|consignee|to)\s*(zip|postal)/i],
    ['dCsz', /^(dest(ination)?|delivery|consignee|to)$|^(dest(ination)?|delivery)\s*(location|city\/st(ate)?)$/i],
    ['stop', /^stop\s*\d+\s*(zip|city|location)?$/i],
    ['miles', /^(miles|mileage|distance|trip\s*miles)$/i], ['weight', /^(weight|wt|lbs|weight\s*\(?lbs\)?)$/i],
    ['eq', /^(equipment|equip|trailer|trailer\s*type|equipment\s*type)$/i], ['rate', /^(rate|price|offer|pay|target(\s*rate)?|all[- ]?in(\s*rate)?)\s*\$?$/i], ['size', /^(load\s*size|size|dims?|dimensions)\b/i], ['mode', /^(mode|service)$/i], ['notes', /^(special\s*needs|notes?|comments?|requirements|accessorials?)$/i]
  ];
  // MercuryGate "Request for Bids" (Insight TMS / Vallen): "bid on a load for VALLEN - USA", a Plan: table of
  // numbered Pickup / Drop stops ("CO,  CO,  ADDR,  MONROE, OH. 45050" / Qty / Weight / Schedule), then
  // Pallets / Equipment / Services / Special Instructions.
  const BID_ACCT_RE = /\bbid on a load for\s+(.+?)\s*\.?\s*$/im;
  function bidLoc(addr) {
    const first = String(addr || '').replace(/\u00a0/g, ' ').split('\n')[0].replace(/&amp;/g, '&').trim();
    const parts = first.split(/,\s+/).map(x => x.trim()).filter(Boolean);
    for (let i = parts.length - 1; i > 0; i--) {
      const m = parts[i].match(/^([A-Za-z]{2})\.?(?:\s+(.*))?$/);
      if (!m || !STATES.includes(m[1].toUpperCase())) continue;
      const z = (m[2] || '').trim().toUpperCase();
      const zip = /^\d{5}(?:-\d{4})?$/.test(z) ? z.slice(0, 5) : /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/.test(z) ? z.replace(/^(...)(?!\s)/, '$1 ') : '';
      return { city: titleCase(parts[i - 1]).replace(/\bMc([a-z])/g, (x, c) => 'Mc' + c.toUpperCase()), state: m[1].toUpperCase(), zip };
    }
    return null;
  }
  // A load list pasted as a picture (Quad), read by SPOTR's picture reader and added under "[table]":
  // "3833864 11/05/2026 12:30 LOMIRA WI 53048 11/06/2026 14:00 WEST FARGO ND 58078 3 553 45506 Truck Regular 48/53 Foot Trail..."
  // plus the email's own lines with the customer's target per load: "West Fargo – 3 drops I can do $2300", "Los Angeles – 2 drops needs a team I can do $4900"
  // ZIP code -> state (first 3 digits), to fix a misread state ("WL" for WI) in a picture of a table
  const ZIP3 = [[10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 59, 'VT'], [60, 69, 'CT'], [70, 89, 'NJ'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'], [200, 205, 'DC'], [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'], [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'], [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [570, 577, 'SD'], [580, 588, 'ND'], [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'], [716, 729, 'AR'], [730, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'], [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'], [889, 898, 'NV'], [900, 961, 'CA'], [967, 968, 'HI'], [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK']];
  const zipState = z => { const n = Number(String(z || '').slice(0, 3)); const r = ZIP3.find(([a, b]) => n >= a && n <= b); return r ? r[2] : ''; };
  const fixSt = (st, zip) => { const u = String(st || '').toUpperCase(); return (Object.values(STATE_NAMES).includes(u) || u === 'DC') ? u : (zipState(zip) || u); };
  // "West Fargo – 3 drops I can do $2300" / "Des Moines, IA – 3 drops due by 11/12 $1600" / "Portland, OR – 2 drops due by 11/18 $6k"
  function quadAsks(mail) {
    const asks = []; let m;
    // also "Hudson - $1k" (one drop) and "Lomira – 2P 2D Tanker endorsement $900" (2 pickups, 2 drops)
    const askRe = /^\s*([A-Za-z][A-Za-z .'-]*?)(?:\s*,\s*([A-Za-z]{2}))?\s*[–—-]+\s*(?:(\d{1,2})\s*drops?\b|\d\s*P\s*(\d)\s*D\b)?([^$\n]*)\$\s?([\d,]+(?:\.\d+)?)\s*(k)?/gim;
    while ((m = askRe.exec(mail))) asks.push({ city: m[1].trim(), st: (m[2] || '').toUpperCase(), drops: Number(m[3] || m[4] || 1), extra: m[5], due: ((m[5] || '').match(/\b(\d{1,2}\/\d{1,2})\b/) || [])[1] || '', rate: Math.round(Number(m[6].replace(/,/g, '')) * (m[7] ? 1000 : 1)), used: false, at: m.index });
    return asks;
  }
  // Quad: Daniel's loads, filled in from the Load Id rows of the "Quad Spot Quote Loads" emails (all stops, times, weight, miles)
  // book: { [trip # or load id]: { loadId, tripId, origin, dest, drops:[…], pickupDate, deliveryDate, puWin, delWin, weight, miles, special, at } }
  function quadBookLanes(lanes, clean, lines, book, base) {
    const at = clean.indexOf('[table]');
    const mail = at >= 0 ? clean.slice(0, at) : clean;
    const recs = [...new Map(Object.values(book || {}).filter(r => r && r.tripId).map(r => [r.tripId, r])).values()];
    const MISS = 'Not in a Quad Spot Quote Loads email SPOTR has read yet: open the newest one once to add every stop';
    if (!recs.length) { lanes.forEach(l => { l.warn = MISS; }); return lanes; }
    const sq = x => String(x || '').toLowerCase().replace(/[^a-z]/g, '');
        const num = x => String(x || '').replace(/^Q/i, '');
    const fill = (lane, rec) => {
      const multi = rec.drops && rec.drops.length > 1;
      lane.origin = rec.origin; lane.dest = rec.dest;
      lane.stops = multi ? { picks: [rec.origin], drops: rec.drops } : null;
      const f = lane.fixed = Object.assign({}, lane.fixed || {});
      f.pickupDate = parseDate(rec.pickupDate, base) || f.pickupDate; f.deliveryDate = parseDate(rec.deliveryDate, base) || f.deliveryDate;
      if (rec.puWin && rec.puWin[0]) f.puWin = rec.puWin; if (rec.delWin && rec.delWin[0]) f.delWin = rec.delWin;
      f.sameDayDel = rec.pickupDate === rec.deliveryDate;
      if (rec.weight) f.weight = rec.weight; if (rec.miles) f.miles = rec.miles;
      f.ref = rec.loadId; f.tripId = rec.tripId; f.loadId = rec.loadId; f.special = rec.special || '';
      const team = /team/i.test(f.notes || '');
      f.notes = [multi ? `${rec.drops.length} drops` : '', rec.special || '', team ? 'Team needed' : ''].filter(Boolean).join(' · ');
      lane.fromBook = true;
      return lane;
    };
    if (lanes.length) { // the picture's rows: same trip #
      lanes.forEach(l => { const rec = l.fixed && (book[num(l.fixed.ref)] || book[l.fixed.ref]); if (rec) fill(l, rec); else l.warn = MISS; });
      return lanes;
    }
    // no picture (or it couldn't be read): Daniel's own lines -> the matching trip (destination, drop count, due date)
    const out = [];
    const today = isoDate(base);
    for (const a of quadAsks(mail)) {
      const ok = recs.filter(r => sq(r.dest.city) === sq(a.city) && (!a.st || r.dest.state === a.st) && (r.drops ? r.drops.length : 1) === a.drops && !out.some(o => o.fixed.tripId === r.tripId) && (!r.pickupDate || r.pickupDate >= today));
      // "due by 11/20": delivers on or a few days before that day (the exact day first, then the newest list)
      const dueD = a.due ? parseDate(a.due, base) : null;
      const gap = r => { const d = parseDate(r.deliveryDate, base); return dueD && d ? Math.round((dueD - d) / 864e5) : null; };
      const best = ok.filter(r => !dueD || (gap(r) != null && gap(r) >= 0 && gap(r) <= 4)).sort((x, y) => (dueD ? gap(x) - gap(y) : 0) || (y.at || 0) - (x.at || 0))[0];
      if (!best) continue;
      const line = Math.max(0, lines.findIndex(l => l.includes(a.city) && /drops?/i.test(l)));
      const team = /\bteam\b/i.test(a.extra || '');
      out.push(fill({ line, laneText: '', pre: '', quoteStyle: true, table: true, picTable: true,
        fixed: { eqText: '', detect: 'dry van', length: 53, targetRate: a.rate, options: team ? ['team'] : [], notes: team ? 'Team needed' : '' } }, best));
      if (team) out[out.length - 1].fixed.notes = [out[out.length - 1].fixed.notes, 'Team needed'].filter(Boolean).join(' · ');
    }
    return out;
  }
  let picTargets = null;
  function findPicTableLanes(clean, lines, base) {
    const at = clean.indexOf('[table]'); if (at < 0) return [];
    // the picture reader's stray marks between columns ("WAUKESHA Wi = 53186", "ELPASO T™X 79910", "ABILENE ™ 79601"): the ZIP gives the state anyway
    const pic = clean.slice(at).replace(/™/g, '').replace(/(\s)[=|~_«»©®]+(?=\s)/g, '$1').replace(/(\d{5})\s+[=|~_«»©®]+(?=\s)/g, '$1'), mail = clean.slice(0, at);
    // the row up to the destination ZIP; the rest ("2 1622 46974 Truck Regular 48/53 Foot Trail... No") is read loosely,
    // because the picture reader glues or garbles those small numbers ("2 162246974", "31363-46584", "2 © $35 33723", "11/17/202607:00")
    const rowRe = /(\d{6,9})\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*(\d{1,2}:\d{2})\s+([A-Za-z][A-Za-z .'-]*?)\s*,?\s+(?:([A-Za-z]{2})\s+)?(\d{5})\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*(\d{1,2}:\d{2})\s+([A-Za-z][A-Za-z .'-]*?)\s*,?\s+(?:([A-Za-z]{2})\s+)?(\d{5})([^\n]*)/g;
    const asks = quadAsks(mail); let m;
    const sq = x => String(x || '').toLowerCase().replace(/[^a-z]/g, '');
    const out = [];
    const tc = x => x.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
    // "WESTFARGO ND 58078" -> West Fargo (the ZIP's own town when the letters match)
    const place = (city, st, zip) => { const z = zipLoc(zip); const c = city.trim().replace(/\s+/g, ' '); const cut = /\.{2,}$|…$/.test(c); return { city: z && z.city && (sq(z.city) === sq(c) || (cut && sq(c).length >= 4 && sq(z.city).startsWith(sq(c)))) ? z.city : tc(c.replace(/\s*(?:\.{2,}|…)$/, '')), state: fixSt(st, zip), zip }; }; // "GLENDALE HEI..." -> Glendale Heights (its ZIP's town)
    const tail = t => {
      const mi = t.search(/\b(?:truck|air\s*freight|intermodal|ltl)|truck/i);
      const nums = (mi >= 0 ? t.slice(0, mi) : t).replace(/,/g, '');
      const eq = mi >= 0 ? t.slice(mi) : '';
      const toks = nums.match(/\d+/g) || [];
      let drops = null, miles = null, weight = null;
      if (toks.length >= 3 && toks[0].length <= 2 && toks[toks.length - 1].length >= 4) { drops = +toks[0]; miles = +toks[toks.length - 2]; weight = +toks[toks.length - 1]; }
      else if (toks.length) { // glued together: drops (1 digit) + miles + weight (5 digits, or 4 when short)
        const d = toks.join('');
        drops = +d[0]; const rest = d.slice(1);
        const wl = rest.length >= 7 ? 5 : rest.length >= 5 ? 4 : rest.length;
        weight = +rest.slice(rest.length - wl) || null; miles = +rest.slice(0, rest.length - wl) || null;
      }
      if (weight && (weight < 500 || weight > 48000)) weight = null;
      if (miles && miles < 50) miles = null; // a misread ("$35" for 535): SPOTR works the miles out itself
      return { drops: drops || 1, miles, weight, eq };
    };
    while ((m = rowRe.exec(pic))) {
      const tl = tail(m[12]);
      const drops = tl.drops;
      const dest = place(m[9], m[10], m[11]);
      let dCity = dest.city;
      const stOk = a => !a.st || a.st === dest.state; // two Bismarck, ND loads (3 and 4 drops): the drop count picks the right price
      const ask = asks.find(a => !a.used && sq(a.city) === sq(dCity) && a.drops === drops && stOk(a)) || asks.find(a => !a.used && sq(a.city) === sq(dCity) && stOk(a)) || asks.find(a => !a.used && editDist(sq(a.city), sq(dCity)) <= 2);
      if (ask) { ask.used = true; dCity = ask.city; }
      const team = /\bteam\b/i.test((ask && ask.extra) || '') || /expedi/i.test(tl.eq);
      const line = Math.max(0, lines.findIndex(l => l.includes(m[1])));
      out.push({ line, origin: place(m[4], m[5], m[6]), dest: Object.assign(dest, { city: dCity }),
        laneText: '', pre: '', quoteStyle: true, table: true, picTable: true,
        fixed: { pickupDate: parseDate(m[2], base), deliveryDate: parseDate(m[7], base), weight: tl.weight, ref: m[1], miles: tl.miles,
          eqText: '', detect: /48\s*\/\s*53|foot\s*trail/i.test(tl.eq) || !/\S/.test(tl.eq) ? 'dry van' : tl.eq,
          notes: [drops > 1 ? `${drops} drops` : '', team ? 'Team needed' : ''].filter(Boolean).join(' · '),
          length: 53, puWin: [m[3].padStart(5, '0'), m[3].padStart(5, '0')], delWin: [m[8].padStart(5, '0'), m[8].padStart(5, '0')], sameDayDel: m[2] === m[7],
          targetRate: ask ? ask.rate : null, options: team ? ['team'] : [] } });
    }
    // no price in this email for a load: Daniel's earlier price for the same load (same destination and drop count)
    const tb = picTargets || {};
    out.forEach(l => { if (l.fixed.targetRate) return; const t = tb['t' + l.fixed.ref]; const dr = Number((l.fixed.notes.match(/(\d+) drops/) || [])[1]) || 1;
      if (t && sq(t.city) === sq(l.dest.city) && t.drops === dr) { l.fixed.targetRate = t.target; l.fixed.targetFrom = 'earlier email'; } });
    return out;
  }
  function findBidPlanLanes(clean, lines, base) {
    const acct = (clean.match(BID_ACCT_RE) || [])[1];
    if (!acct || !/^\s*Plan:/im.test(clean)) return [];
    const stopRe = /^\s*(\d{1,2})\s+(Pickup|Pick\s*up|Drop|Stop|Delivery)\s+([\s\S]*?)Qty:\s*([\d.]+)\s*Weight:\s*([\d,.]+)\s*lb[\s\S]*?Schedule:\s*(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}:\d{2}\s*[AP]M)\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}:\d{2}\s*[AP]M)/gim;
    const stops = []; let m;
    while ((m = stopRe.exec(clean))) stops.push({ pick: /^p/i.test(m[2]), loc: bidLoc(m[3]), qty: Number(m[4]), weight: Math.round(Number(m[5].replace(/,/g, ''))), d1: m[6], t1: m[7], d2: m[8], t2: m[9] });
    const picks = stops.filter(x => x.pick && x.loc), drops = stops.filter(x => !x.pick && x.loc);
    if (!picks.length || !drops.length) return [];
    const field = k => ((clean.match(new RegExp('^\\s*' + k + ':[ \\t]*(.*)$', 'im')) || [])[1] || '').trim();
    const load = field('Load'), equip = field('Equipment'), services = field('Services'), special = field('Special Instructions'), pallets = Number(field('Pallets')) || 0;
    const h24 = t => { const x = t.match(/(\d{1,2}):(\d{2})\s*([AP])M/i); if (!x) return ''; const hh = Number(x[1]) % 12 + (/p/i.test(x[3]) ? 12 : 0); return `${pad(hh)}:${x[2]}`; };
    // the carrier-relevant parts of the instructions (drop PO / REF numbers, phone numbers, boilerplate)
    const keep = special.split(/\s+:\s+|\s*;\s*/).map(x => x.trim()).filter(x => x && !/(?:\bP\.?O\.?|REF|ORDER|PICKUP|DN|WT|CPO|DELIVERY REF|ACCOUNT|BOL)\s*#|^WT\s|@|\b\d{3}[-.)\s]+\d{3}[-.\s]\d{4}\b|vallensupport|please contact/i.test(x));
    const svc = services.split(/\s*;\s*/).map(x => x.replace(/\s*\(.*\)\s*/, '').trim()).filter(Boolean);
    const all = (equip + ' ' + special).toUpperCase();
    let length = null;
    const lf = all.match(/(\d{1,2})\s*(?:'|’|FT\.?|FEET)\s*(?:MINIMUM\s+|MIN\.?\s+)?LINEAR|LINEAR\s*(?:FT|FEET|FOOT|CLEARANCE|SPACE)?\s*(?:MINIMUM|MIN\.?|REQUIRED|NEEDED)?\s*(?:OF\s*)?[:\-–]?\s*(\d{1,2})\s*(?:'|’|FT|FEET)?/);
    if (lf) length = Number(lf[1] || lf[2]) || null;
    const tl = all.match(/\b(48|53)\s*(?:'|’|FT)\s*(?:\/\s*53\s*(?:'|’|FT)?\s*)?(?:AIR[- ]?RIDE\s+)?(?:EQUIPPED\s+)?(?:DRY\s+)?(?:VAN|FLATBED|TRAILER|FLAT)/);
    if (!length && tl) length = Number(tl[1]);
    const eqText = equip.replace(/\bFlat with Tarp\b/gi, 'flatbed tarps').replace(/\bFlat Bed Trailer\b/gi, 'flatbed').replace(/\(\w+\)/g, ' ')
      + ' ' + special.replace(/\bno\s+(?:box\s*trucks?|reefers?|hot\s*shots?|flatbeds?|step\s*decks?)\b|\bhot\s*shots?\s+(?:are\s+)?not\s+(?:accepted|allowed)\b/gi, ' ');
    const line = Math.max(0, lines.findIndex(l => /^\s*1\s+(?:Pickup|Pick\s*up)\b/i.test(l)));
    const o = picks[0], d = drops[drops.length - 1];
    const multi = picks.length > 1 || drops.length > 1;
    return [{ line, origin: o.loc, dest: d.loc, laneText: '', pre: '', quoteStyle: true, table: true, bid: { account: acct, pallets, services: svc, equipment: equip },
      stops: multi ? { picks: picks.map(x => x.loc), drops: drops.map(x => x.loc) } : null,
      fixed: { pickupDate: parseDate(o.d1, base), deliveryDate: parseDate(d.d1, base), weight: o.weight || null, ref: load, eqText: '', detect: eqText,
        notes: [pallets ? `${pallets} pallet${pallets === 1 ? '' : 's'}` : '', ...svc.filter(x => !/overlength/i.test(x)), ...keep].filter(Boolean).join(' · '),
        length, partial: !!(length && length < 48), puWin: [h24(o.t1), h24(o.t2)], delWin: [h24(d.t1), h24(d.t2)], sameDayDel: o.d1 === d.d1 } }];
  }
  // Short one-line requests (RFP Lumber): "Troutdale Oregon too Oroville CA 12,000 LBS ready", "Orovillle too Campbell plus sf 9900 lbs"
  const STATE_NAMES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY' };
  // ", Utah" / ", New Mexico" (after a comma, or a city followed by the state then a dash, ZIP, "DELIVERY" or the end of the line)
  const STATE_CODES = Object.values(STATE_NAMES).concat(['DC']);
  const ABBR_ALONE_RE = new RegExp('\\b(KCK|KCMO|PHX|SLC|OKC|STL|DFW|ABQ|NYC)\\b(?!\\s*,?\\s*(?:' + STATE_CODES.join('|') + ')\\b)', 'gi');
  const MAJOR_CITY = { chicago: 'IL', houston: 'TX', dallas: 'TX', 'fort worth': 'TX', 'san antonio': 'TX', austin: 'TX', 'el paso': 'TX', atlanta: 'GA', denver: 'CO', phoenix: 'AZ', tucson: 'AZ', 'las vegas': 'NV', reno: 'NV', 'salt lake city': 'UT', seattle: 'WA', spokane: 'WA', boise: 'ID', detroit: 'MI', 'grand rapids': 'MI', cleveland: 'OH', columbus: 'OH', cincinnati: 'OH', toledo: 'OH', pittsburgh: 'PA', philadelphia: 'PA', baltimore: 'MD', boston: 'MA', nashville: 'TN', memphis: 'TN', knoxville: 'TN', louisville: 'KY', indianapolis: 'IN', milwaukee: 'WI', minneapolis: 'MN', 'st. paul': 'MN', omaha: 'NE', 'oklahoma city': 'OK', tulsa: 'OK', 'little rock': 'AR', 'new orleans': 'LA', 'baton rouge': 'LA', 'st. louis': 'MO', 'st louis': 'MO', 'kansas city': 'MO', wichita: 'KS', 'des moines': 'IA', albuquerque: 'NM', charlotte: 'NC', raleigh: 'NC', jacksonville: 'FL', miami: 'FL', orlando: 'FL', tampa: 'FL', birmingham: 'AL', 'san diego': 'CA', sacramento: 'CA', fresno: 'CA', 'los angeles': 'CA', 'san francisco': 'CA', 'salt lake': 'UT', buffalo: 'NY', albany: 'NY', richmond: 'VA', 'virginia beach': 'VA' };
  const CITY_ABBR = { phx: ['Phoenix', 'AZ'], slc: ['Salt Lake City', 'UT'], okc: ['Oklahoma City', 'OK'], kck: ['Kansas City', 'KS'], kcmo: ['Kansas City', 'MO'], kc: ['Kansas City', ''], stl: ['St. Louis', 'MO'], nyc: ['New York', 'NY'], 'la': ['Los Angeles', 'CA'], sf: ['San Francisco', 'CA'], 'san fran': ['San Francisco', 'CA'], abq: ['Albuquerque', 'NM'], dfw: ['Dallas', 'TX'], chi: ['Chicago', 'IL'], chitown: ['Chicago', 'IL'], indy: ['Indianapolis', 'IN'], nola: ['New Orleans', 'LA'], 'ft worth': ['Fort Worth', 'TX'], 'ft. worth': ['Fort Worth', 'TX'], 'ft wayne': ['Fort Wayne', 'IN'], 'ft. wayne': ['Fort Wayne', 'IN'], 'ft lauderdale': ['Fort Lauderdale', 'FL'], 'ft. lauderdale': ['Fort Lauderdale', 'FL'], 'ft myers': ['Fort Myers', 'FL'], 'ft. myers': ['Fort Myers', 'FL'], 'ft smith': ['Fort Smith', 'AR'], 'ft. smith': ['Fort Smith', 'AR'], 'ft collins': ['Fort Collins', 'CO'], 'ft. collins': ['Fort Collins', 'CO'] };
  const STATE_ZIP_RE = new RegExp('([A-Za-z.])\\s+(' + Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).map(n => n.replace(/ /g, '\\s+')).join('|') + ')\\s*,?\\s*(\\d{5})\\b', 'gi');
  const STATE_LONG_RE = new RegExp('(,\\s*)(' + Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).map(n => n.replace(/ /g, '\\s+')).join('|') + ')(?=\\s*(?:\\d{5}|[-–—]|\\s{2,}|\\t|$|\\.|,|\\)|\\s+(?:to\\b|too\\b|->|→|deliver|del\\b|pick|pu\\b|by\\b|on\\b|asap|ready|\\d)))()', 'gim');
  const editDist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  // cities in a state, from the ZIP list: exact name, else the closest spelling (1-2 letters off, same first letter)
  let cityIdx = null;
  function stateCityExact(city, st) { stateCity('', st); const l = cityIdx && cityIdx[st]; return !!(l && l[String(city || '').toLowerCase().trim()]); }
  function stateCityLoose(city, st) { const q = String(city || '').toLowerCase().trim(); return stateCityExact(q, st) || stateCityExact(q.replace(/^st\.?\s/, 'saint ').replace(/^ft\.?\s/, 'fort ').replace(/^mt\.?\s/, 'mount '), st); }
  function stateCity(city, st) {
    if (!cityIdx) { cityIdx = {}; String((typeof globalThis !== 'undefined' && globalThis.SP_ZIPS) || '').split(';').forEach(rec => { const c = rec.indexOf(':'); if (c < 0) return; const [s0, nm] = rec.slice(0, c).split('|'); (cityIdx[s0] = cityIdx[s0] || {})[nm.toLowerCase()] = nm; }); }
    const list = cityIdx[st]; if (!list) return null; const q = String(city || '').toLowerCase().trim();
    if (list[q]) return list[q];
    if (q.length < 5) return null;
    let best = null, bd = 9; for (const k of Object.keys(list)) { if (k[0] !== q[0] || Math.abs(k.length - q.length) > 2) continue; const d = editDist(k, q); if (d < bd) { bd = d; best = list[k]; } }
    return bd <= (q.length >= 8 ? 2 : 1) ? best : null;
  }
  // "RFP oroville too 5 stops below" + "1 stop American canyon 3150 lbs 10’" lines: one pickup, every stop a drop
  function findStopList(lines, subj, profile) {
    // a stop line: "1 stop American canyon 3150 lbs 10'", "1-stop Hayward", "Stop 2: Chino"
    const STOP_RE = /^\s*(?:\d+\s*[-–]?\s*)?(?:stop|drop)s?\s*#?\s*\d*\s*[:\-–]?\s*([A-Za-z][A-Za-z .'\-]{1,40}?)(?:\s+([\d,]{2,7})\s*(?:lbs?|#|pounds)\b(?:\s*(\d{1,2})\s*(?:'|’|ft|feet)?)?)?\s*[.,;]?\s*$/i;
    let hi = lines.findIndex(l => /\b(?:to|too|->|→)\s+(?:\d+|two|three|four|five|six)\s+(?:stops?|drops?)\b/i.test(l)), o = null;
    if (hi >= 0) {
      const head = lines[hi].match(/^\s*(?:rfp\s+|re:\s*|fw:\s*)?(.{2,40}?)\s+(?:to|too|->|→)\s+(?:\d+|two|three|four|five|six)\s+(?:stops?|drops?)/i); if (!head) return [];
      o = terseLoc(head[1].replace(/^rfp\s+/i, ''), profile);
    } else { // "Oroville Ca   ready tarp" then a "1-stop Hayward" line per drop: the line above the stops is the pickup
      const first = lines.findIndex(l => STOP_RE.test(l)); if (first < 1) return [];
      for (let i = first - 1; i >= 0; i--) { if (!lines[i].trim()) continue; hi = i; break; }
      if (hi < 0) return [];
      o = terseLoc(lines[hi].replace(/^\s*(?:rfp\s+|re:\s*|fw:\s*)/i, '').replace(/\s+(?:ready|tarp\w*|now|asap|today|tomorrow|pick\s*up|p\/u|loaded|\d[\d,]*\s*(?:lbs?|#)|\d{1,2}\/\d{1,2})\b.*$/i, ''), profile);
    }
    if (!o) return [];
    const drops = [];
    for (let i = hi + 1; i < lines.length; i++) {
      const m = lines[i].match(STOP_RE);
      if (!m) { if (drops.length && lines[i].trim() && !/^\s*$/.test(lines[i])) { if (!/^\s*(?:\d+\s*)?(?:stop|drop)/i.test(lines[i])) break; } continue; }
      const d = terseLoc(m[1], profile); if (!d) return [];
      const w = m[2] ? Number(m[2].replace(/,/g, '')) : 0, len = m[3] ? Number(m[3]) : null;
      d.note = w ? `${w.toLocaleString()} lbs${len ? ' ' + len + "'" : ''}` : ''; d.w = w; d.len = len;
      drops.push(Object.assign(d, { line: i }));
    }
    if (drops.length < 2) return [];
    const all = lines.join('\n');
    const tot = (all.match(/total\s*weight\D{0,12}([\d,]{3,7})/i) || [])[1] || (!drops.some(d => d.w) && (all.match(/\b(\d{1,2},?\d{3})\s*(?:lbs?|#|pounds)\b/i) || [])[1]); // "11,000 LBS rate and availability": the whole load
    const weight = tot ? Number(tot.replace(/,/g, '')) : drops.reduce((a, d) => a + (d.w || 0), 0) || null;
    return [{ line: hi, endLine: drops[drops.length - 1].line, origin: o, dest: drops[drops.length - 1], laneText: '', quoteStyle: true, terse: true, src: lines[hi].trim(),
      stops: { picks: [o], drops: drops.map(d => ({ city: d.city, state: d.state, zip: d.zip || '', note: d.note })) },
      fixed: { weight, length: null, notes: '', eqText: (lines[hi].match(/\b(?:tarp\w*|chains?|coil\s*racks?|hot\s*shot|step\s*deck|flatbed|conestoga|straps?)\b/gi) || []).join(' ') }, stopLens: drops.map(d => d.len || 0), deckFeet: drops.some(d => d.len) ? Math.max(...drops.map(d => d.len || 0)) : null, multiDrop: true }];
  }
  function terseLoc(txt, profile) {
    const t = String(txt || '').replace(/[.,;:!?]+$/, '').replace(/\s+/g, ' ').trim(); if (!t) return null;
    const aliases = Object.assign({ sf: 'San Francisco, CA', 'san fran': 'San Francisco, CA', la: 'Los Angeles, CA', slc: 'Salt Lake City, UT', kc: 'Kansas City, MO', okc: 'Oklahoma City, OK' }, (profile && profile.cityAliases) || {});
    const al = aliases[t.toLowerCase()]; if (al) { const [c, st] = al.split(/,\s*/); return { city: c, state: st, zip: '' }; }
    { const a = CITY_ABBR[t.toLowerCase()]; if (a && a[1]) return { city: a[0], state: a[1], zip: '' }; } // "phx" -> Phoenix, AZ
    const z = t.match(/\s(\d{5})$/); const t2 = z ? t.slice(0, z.index) : t;
    let city = t2, st = '';
    const sn = Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).find(n => new RegExp('[\\s,]' + n + '$', 'i').test(' ' + t2));
    if (sn) { city = t2.slice(0, t2.length - sn.length); st = STATE_NAMES[sn]; }
    else { const m = t2.match(/^(.+?)[,\s]+([A-Za-z]{2})$/); if (m && STATES.includes(m[2].toUpperCase())) { city = m[1]; st = m[2].toUpperCase(); } }
    city = city.replace(/[,\s]+$/, '').trim(); if (!city || /\d/.test(city) || city.split(' ').length > 4) return null;
    const known = (profile && profile.knownCities) || {};
    const k = Object.keys(known).find(x => x === city.toLowerCase()) || Object.keys(known).find(x => x.length > 4 && editDist(x, city.toLowerCase()) <= 1); // "Orovillle" -> Oroville
    if (k) { city = titleCase(k); st = st || known[k]; }
    if (/[!?]/.test(t)) return null; // "be sure! Sounds good" is a sentence, not a place
    if (!st && !k && MAJOR_CITY[city.toLowerCase()] && !(profile && profile.homeState && stateCity(city, profile.homeState))) st = MAJOR_CITY[city.toLowerCase()]; // "Oroville to Chicago": a big city everyone knows
    if (!st) { st = (profile && profile.homeState) || ''; if (st && !k) { const fix = stateCity(city, st); if (!fix && typeof globalThis !== 'undefined' && globalThis.SP_ZIPS) return null; if (fix) city = fix; } } // a real city in their home state ("Cambell" -> Campbell), or it's not a place
    return st ? { city: titleCase(city), state: st, zip: z ? z[1] : '' } : null;
  }
  // A warehouse pick list pasted as a picture (Brown Strauss: "Order | Order Weight | ... | Name | Address | City | State" rows):
  // ONE load, every row a drop in the order listed, picked up at the customer's usual pickup. The email's own "Total weight" / "Longest length" win.
  function findPickListLanes(clean, lines, profile) {
    const ti = lines.findIndex(l => /^\s*\[table\]\s*$/.test(l)); if (ti < 0) return [];
    const ST_FIX = { '1A': 'IA', 'lA': 'IA', 'IL1': 'IL', '1L': 'IL', 'NF': 'NE', 'N E': 'NE' };
    const drops = [];
    const rowSt = lines.slice(ti + 1).map(l => { const t = l.trim().split(/\s+/).pop() || ''; return ST_FIX[t] || t.toUpperCase(); }).filter(x => STATES.includes(x)); // states the other rows show
    { const n = {}; rowSt.forEach(x => { n[x] = (n[x] || 0) + 1; }); rowSt.sort((a, b) => n[b] - n[a]); } // the most common first ("Ames" is in Iowa and Nebraska)
    for (let i = ti + 1; i < lines.length; i++) {
      const ln = lines[i].replace(/[|\[\]{}‘’'“”]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s+[a-z]{1,2}$/, ''); // "Ames a": the state came out as junk
      if (!/\b[A-Z]{1,3}[0O]{2}\d{5,}\b/i.test(ln) && !/\d{1,3}[,.]\d{3}[.,]\d{2,3}/.test(ln)) continue; // an order row: order # or a 12,510.720 weight
      const toks = ln.split(' ');
      let st = toks[toks.length - 1]; st = ST_FIX[st] || st.toUpperCase();
      let cityToks = toks.slice(0, -1);
      if (!STATES.includes(st)) { st = ''; cityToks = toks; } // state lost by the picture reader ("Ames a"): find it from the town
      let hit = null;
      for (let n = 3; n >= 1 && !hit; n--) {
        const c = cityToks.slice(-n).join(' '); if (!c || /\d/.test(c)) continue;
        if (st) { if (stateCityExact(c, st)) hit = { city: titleCase(c), state: st }; }
        else { for (const s2 of [...new Set(rowSt.concat(profile && profile.defaultOrigin ? [profile.defaultOrigin.state] : []))]) if (stateCityExact(c, s2)) { hit = { city: titleCase(c), state: s2 }; break; } }
      }
      if (!hit && st) { const c = cityToks.slice(-1).join(' '); const fx = stateCity(c, st); if (fx) hit = { city: fx, state: st }; }
      if (!hit) { const junk = cityToks.slice(-1)[0] || ''; if (/^[A-Z][a-z]{2,}$/.test(junk) && !st) { /* can't tell the state */ } continue; }
      const wm = ln.match(/\b(\d{1,3}(?:[,.]\d{3})*[.,]\d{2,3}|\d{6,8})\b/); let w = 0;
      if (wm) { const raw = wm[1]; w = /^\d{6,8}$/.test(raw) ? Math.round(Number(raw) / 1000) : Math.round(Number(raw.replace(/[.,](\d{2,3})$/, '#$1').replace(/[.,]/g, '').replace('#', '.'))); }
      if (w < 100) w = 0; // a misread number, not a weight
      drops.push(Object.assign(hit, { zip: '', w, line: i }));
    }
    if (drops.length < 2) return [];
    const top = clean.split(/\[table\]/)[0];
    const tw = (top.match(/total\s*(?:weight|wt\.?|lbs)\D{0,12}([\d,]{4,7})/i) || [])[1];
    const weight = tw ? Number(tw.replace(/,/g, '')) : drops.reduce((a, d) => a + (d.w || 0), 0) || null;
    const ll = (top.match(/(?:longest|max(?:imum)?|overall)\s*(?:length|lgth|piece)?\D{0,12}(\d{1,3})\s*(?:'|’|ft|feet|foot)/i) || [])[1];
    const o = (profile && profile.defaultOrigin) ? Object.assign({}, profile.defaultOrigin) : null; if (!o) return [];
    return [{ line: 0, endLine: 0, origin: o, dest: drops[drops.length - 1], laneText: '', quoteStyle: true, src: '', pickList: true,
      stops: { picks: [o], drops: drops.map(d => ({ city: d.city, state: d.state, zip: '', note: d.w ? `${d.w.toLocaleString()} lbs` : '' })) },
      fixed: { weight, length: ll ? Number(ll) : null, notes: '', eqText: '' }, multiDrop: true }];
  }
  function findTerseLane(lines, subj, profile) {
    const srcs = lines.slice(0, 8).map(l => l.trim()).filter(Boolean).concat(subj ? [subj] : []);
    for (const src0 of srcs) {
      // "6400 lbs Oroville to New Freedom Pa.": the weight can come first, and the line can end with a period
      const src = src0.replace(/^\d[\d,.]*\s*(?:k\b|lbs?\.?|#|pounds)\s*(?:of\s+\w+\s+)?(?:from\s+)?/i, '').replace(/[.!]+$/, '');
      const m = src.match(/^(?:re:\s*|fw:\s*)?(.{2,40}?)\s+(?:to|too|->|→|–|-)\s+(.{2,80})$/i); if (!m) continue;
      const rest = m[2].replace(/\s+(?:\d[\d,]*\s*(?:lbs?|#|pounds)|tarp\w*|\d+\s*(?:'|’|ft)|ready|rate|asap|partial|today|tomorrow|\d{1,2}\/\d{1,2}).*$/i, '');
      const parts = rest.split(/\s+(?:plus|&|and|then)\s+/i);
      const o = terseLoc(m[1], profile), drops = parts.map(x => terseLoc(x, profile));
      if (o && drops.length && drops.every(Boolean)) {
        const lane = { line: Math.max(0, lines.findIndex(l => l.trim() === src0)), origin: o, dest: drops[drops.length - 1], laneText: '', quoteStyle: true, terse: true, src: src0 };
        if (drops.length > 1) lane.stops = { picks: [o], drops };
        return [lane];
      }
    }
    return [];
  }
  // Sigma Recycling (Dalpat Singh): the lane + trailer + weight live in the subject ("Bloomington MN to Anderson IN / 53"FT - 44K"),
  // the loads are lines in the body ("1 Load pick-up Tuesday 12/01 and delivery Wednesday 12/02 @ 12PM"), the target rate in an earlier reply ("rate $1750 all in")
  function findSubjectLoads(clean, lines, subj, profile, base, ours) {
    const s = String(subj || '').replace(/^\s*(?:(?:re|fw|fwd)\s*:\s*)+/i, '').replace(/[”“″]/g, '"').trim();
    const m = s.match(/^(.+?)\s*,?\s+([A-Za-z]{2})\s+(?:to|too|->|→|–|-)\s+(.+?)\s*,?\s+([A-Za-z]{2})\b(.*)$/i); if (!m) return [];
    const o = cszLine(`${m[1].trim()}, ${m[2].toUpperCase()}`, true), d = cszLine(`${m[3].trim()}, ${m[4].toUpperCase()}`, true);
    if (!o || !d) return [];
    const rest = m[5] || '';
    const len = Number((rest.match(/\b(53|48|40|26|24|20)\s*(?:"|'|’|ft\.?|foot|feet)\s*(?:ft\.?)?/i) || [])[1]) || profile.length || 53;
    const wk = rest.match(/\b(\d{2}(?:\.\d)?)\s*k\b/i), wl = (rest + ' ' + clean).match(/\b(\d{2},?\d{3})\s*(?:lbs?|#|pounds)\b/i);
    const weight = wk ? Math.round(Number(wk[1]) * 1000) : wl ? Number(wl[1].replace(/,/g, '')) : (profile.defaultWeight || null);
    // the customer's own lines only (not our quote quoted further down)
    const mine = lines.map((l, i) => ours(i) ? '' : l);
    let target = null;
    for (const l of mine) { const r = l.match(/\b(?:looking for|target|budget|need|can do|rate(?:\s+is)?)\b[^$\n]{0,25}\$\s?([\d,]{3,6})/i); if (r) { target = Number(r[1].replace(/,/g, '')); break; } }
    const dt = v => v ? parseDate(v, base) : null;
    const hr = v => { const t = String(v || '').match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i); return t ? `${String(Number(t[1]) % 12 + (/p/i.test(t[3]) ? 12 : 0)).padStart(2, '0')}:${t[2] || '00'}` : ''; };
    const out = [];
    const LOAD = /\b(\d+)\s*(?:loads?|trucks?|tls?)\b[^\n]{0,20}?\bpick\s*-?\s*up\s+(?:on\s+)?(?:[a-z]+day,?\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s*(?:@|at)\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?))?[^\n]{0,15}?\bdeliver(?:y|ed)?\s+(?:on\s+)?(?:[a-z]+day,?\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s*(?:@|at|by)\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?))?/i;
    mine.forEach((l, i) => {
      const g = l.match(LOAD); if (!g) return;
      for (let k = 0; k < Math.min(Number(g[1]) || 1, 10); k++)
        out.push({ line: i, origin: Object.assign({}, o), dest: Object.assign({}, d), laneText: '', pre: '', quoteStyle: true, table: true, coverLoads: true,
          fixed: { pickupDate: dt(g[2]), deliveryDate: dt(g[4]), puTime: hr(g[3]), delTime: hr(g[5]), weight, length: len, targetRate: target, eqText: '', detect: 'dry van',
            notes: [g[5] ? `Delivery ${g[4]} @ ${g[5].toUpperCase().replace(/\s+/g, '')}` : '', g[3] ? `Pickup ${g[2]} @ ${g[3].toUpperCase().replace(/\s+/g, '')}` : ''].filter(Boolean).join(' · ') } });
    });
    if (!out.length) { // "We have 2 loads ready for this week loading": that many loads, dates to come
      const n = Math.min(Number((mine.join('\n').match(/\b(\d+)\s*(?:loads?|trucks?|tls?)\b/i) || [])[1]) || 1, 10);
      for (let k = 0; k < n; k++) out.push({ line: 0, origin: Object.assign({}, o), dest: Object.assign({}, d), laneText: '', pre: '', quoteStyle: true, table: true, coverLoads: !!target,
        fixed: { weight, length: len, targetRate: target, eqText: '', detect: 'dry van', notes: n > 1 ? `${n} loads` : '' } });
    }
    return out;
  }
  function findTableLanes(lines, base) {
    const cells = l => l.split(/\t| {3,}|\s*\|\s*/).map(c => c.trim());
    for (let h = 0; h < lines.length; h++) {
      const head = cells(lines[h]); if (head.length < 4) continue;
      const map = {};
      head.forEach((c, i) => { const hit = COLS.find(([k, re]) => re.test(c) && (k === 'stop' || map[k] == null)); if (hit) { if (hit[0] === 'stop') (map.stop = map.stop || []).push(i); else map[hit[0]] = i; } });
      const hasO = map.oCity != null || map.oCsz != null || map.oZip != null, hasD = map.dCity != null || map.dCsz != null || map.dZip != null;
      if (!hasO || !hasD || Object.keys(map).length < 4) continue;
      const out = [];
      const tripI = head.findIndex(c => /^trip\s*(?:id|#|no\.?)?$/i.test(c)); // Quad Spot Quote Loads: Load Id + Trip Id (Daniel's "source load")
      for (let r = h + 1; r < lines.length; r++) {
        const row = lines[r].split(/\t|\s*\|\s*/).map(c => c.trim());
        // a cell that wraps onto two lines in a PDF ("Step or Hotshot" / "w/Ramps") lands on its own lines above and below the row: put it back in its column
        const lone = j => j > h && j < lines.length && lines[j].trim() && !/\t|\s\|\s/.test(lines[j]) && lines[j].trim().length < 40 && !cszLine(lines[j].trim(), true);
        if (row.length === head.length - 1 && map.eq != null && row.length >= 4) {
          const wrap = [r - 1, r + 1].filter(lone).map(j => lines[j].trim());
          if (wrap.length) row.splice(map.eq, 0, wrap.join(' '));
        }
        if (row.length < Math.min(head.length, 4)) { if (out.length && (!lines[r].trim() || lone(r))) continue; if (out.length && !/\t/.test(lines[r]) && lines[r].trim().length < 30 && (() => { const nx = lines.slice(r + 1, r + 3).find(x => x.trim()); return nx && cells(nx)[0] === head[0] && cells(nx).length === head.length; })()) continue; if (out.length) break; else continue; } // "Going Out": a second table under its own heading
        const g = k => map[k] != null ? (row[map[k]] || '') : '';
        const loc = (city, st, zip, csz) => {
          if (csz) { const c = cszLine(csz, true); if (c) return c; }
          st = (st || '').toUpperCase(); if (!city || !STATES.includes(st)) return null;
          return { city: titleCase(city), state: st, zip: (zip.match(/\d{5}/) || [''])[0] };
        };
        const o = loc(g('oCity'), g('oSt'), g('oZip'), g('oCsz')), d = loc(g('dCity'), g('dSt'), g('dZip'), g('dCsz'));
        if (!o || !d) continue;
        const dt = v => { const m = (v || '').match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/); return m ? parseDate(m[0], base) : monthDate(v, base); };
        const tm = v => { const m = (v || '').match(/\b(\d{1,2}):(\d{2})\b/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
        const stops = (map.stop || []).map(i => (row[i] || '').trim()).filter(Boolean);
        const tripId = tripI >= 0 ? (row[tripI] || '').replace(/\s+/g, '') : '';
        // every stop by its ZIP -> the real drop list (DAT comments + Truckstop stops), and "3 drops" in the notes
        const stopLocs = tripId ? stops.map(z => /^\d{5}$/.test(z) ? zipLoc(z) : null) : [];
        const allStops = !!stops.length && stopLocs.length === stops.length && stopLocs.every(x => x && x.city);
        const tm2 = v => { const t = tm(v); return t ? [t, t] : ['', '']; };
        const eqCell = g('eq'), dimL = (g('size').match(/(\d{1,2}(?:\.\d)?)\s*(?:'|’|ft)?\s*x\s*\d/i) || [])[1];
        const dock = /\bdock\s*(?:height|high)\b/i.test(eqCell); // "Any Dock Height": any trailer will do (Collin: post it as a hotshot when it fits)
        out.push({ line: r, origin: o, dest: d, laneText: '', pre: '', quoteStyle: true, table: true, stops: allStops ? { picks: [o], drops: [...stopLocs, d] } : null,
          dimsFeet: dimL ? Math.ceil(Number(dimL)) : null, noHot: /^\s*flat\s*(?:bed)?\s*$/i.test(eqCell), // just "Flat": a flatbed, not a hotshot
          fixed: { pickupDate: dt(g('pu')), deliveryDate: dt(g('del')), puTime: tm(g('pu')), delTime: tm(g('del')), weight: Number((g('weight').match(/[\d,]+/) || [''])[0].replace(/,/g, '')) || null,
            miles: Number((g('miles').match(/[\d,]+/) || [''])[0].replace(/,/g, '')) || null, ref: g('ref').replace(/\s+/g, ''),
            targetRate: Number((g('rate').match(/\$?\s*([\d,]{3,7})(?:\.\d{2})?/) || ['', ''])[1].replace(/,/g, '')) || null,
            length: (() => { const m = g('size').match(/(\d{1,2}(?:\.\d)?)\s*(?:'|’|ft)?\s*x\s*(\d{1,2}(?:\.\d)?)\s*(?:'|’|ft)?\s*x\s*(\d{1,2}(?:\.\d)?)/i); return m ? Math.ceil(Number(m[1])) : null; })(), // "11 x 7 x 8" (ft, L x W x H): 11'
            dims: (g('size').match(/\d{1,2}(?:\.\d)?\s*x\s*\d{1,2}(?:\.\d)?\s*x\s*\d{1,2}(?:\.\d)?/i) || [''])[0].replace(/\s+/g, ''), eqText: tripId || dock ? '' : g('eq'), detect: tripId ? g('eq') || 'dry van' : undefined, special: tripId ? g('notes') : '', tripId,
            puWin: tripId ? tm2(g('pu')) : null, delWin: tripId ? tm2(g('del')) : null,
            notes: [g('size') && /\d\s*x\s*\d/i.test(g('size')) ? g('size').replace(/\s+/g, '') + ' ft (LxWxH)' : '', dock ? 'Any dock height trailer' : '', g('notes'), allStops ? `${stops.length + 1} drops` : stops.length ? `${stops.length} extra stop${stops.length > 1 ? 's' : ''} (${stops.join(', ')})` : ''].filter(Boolean).join(' · ') } });
      }
      if (out.length) return out;
    }
    return [];
  }
  // "Pick up: Adairsville, GA 30103" / "Deliver at:" blocks, "pickup in Peotone", "from NTW HOUSTON (3x DROPS)", subject lanes
  const O_LBL = /^\s*(?:pick\s*-?\s*up(?!\s*(?:on|date|time|#|no\b|number|hours?|appt|appointment))(?:\s*(?:at|from|location|address|city|point))?|origin|ship(?:per|ping)?(?:\s*from)?|ship\s*from|loading\s*at|load\s*at|pu)\s*[:\-–]\s*(.*)$|^\s*(?:pick\s*-?\s*up\s*(?:at|from|location|address)|shipper|origin)\s*$|^\s*from\s*:\s*$|^\s*pick\s*-?\s*up\s*:?\s*$/i; // a bare "Pickup" heading, or "FROM:" heading over the address (not an email's From: line)
  const D_LBL = /^\s*(?:deliver(?:y|ing)?(?!\s*(?:on|date|time|by|appt|appointment|#))(?:\s*(?:at|to|location|address|city|point))?|drop(?:\s*-?\s*off)?(?:\s*(?:at|to))?|consignee|destination|dest|ship(?:ping)?\s*to|receiver|unload(?:ing)?\s*at)\s*[:\-–]\s*(.*)$|^\s*(?:deliver(?:y)?\s*(?:to|at)?|consignee|destination|ship(?:ping)?\s*to|receiver)\s*:?\s*$|^\s*to\s*:\s*$/i; // a bare "TO:" heading
  function blockLoc(lines, i, first) {
    const c0 = cszLine(first || '', true); if (c0) return c0;
    // Outlook sometimes shows every line as its own paragraph (a blank line between each): then only 2+ blanks end the block
    const spaced = lines.length > 8 && lines.filter(x => !x.trim()).length / lines.length > 0.4;
    let found = null;
    for (let j = i + 1, seen = 0, blank = 0, gaps = 0; j < lines.length && seen < 8; j++) {
      const t = lines[j].trim();
      if (!t) {
        blank++;
        // a store name with no ZIP ("LOWE'S OF E. RUTHERFORD, NJ"): the street address with City, ST ZIP may come after a blank line
        if (found && !found.zip && blank === 1 && gaps < 2) { gaps++; continue; }
        if (seen && (!spaced || blank >= 2)) break; if (!seen && blank > (spaced ? 3 : 1)) break; continue;
      }
      blank = 0; seen++;
      const c = cszLine(t, true) || cszLine(t.replace(/\s*\(.*\)\s*$/, ''), true);
      if (c && c.zip) return c;        // City, ST ZIP: the real address
      if (c && !found) found = c;
    }
    return found ? Object.assign({}, found, { city: plainCity(found.city) }) : null;
  }
  function findSmartQuoteLanes(lines, subj, profile, store) {
    let origin = null, dest = null, oLine = -1;
    lines.forEach((l, i) => {
      if (!origin) { const m = l.match(O_LBL); if (m && !/^\s*(?:\d{1,2}\/\d{1,2}|(?:mon|tue|wed|thu|fri|sat|sun)\w*|today|tomorrow|asap)\b/i.test(m[1] || '')) { const c = blockLoc(lines, i, m[1]); if (c) { origin = c; oLine = i; } } } // "PICKUP: 11/06" is a date, not a place
      if (!dest) { const m = l.match(D_LBL); if (m) { const c = blockLoc(lines, i, m[1]); if (c) dest = c; } }
    });
    // "N stops" / "3x DROPS" followed by a list of City, ST ZIP lines
    const all = lines.join('\n');
    // the signature and anything under it ("Thanks, John …", "TRUCK ENTRANCE ADDRESS: … Peotone IL", "DO NOT USE: …") is never a stop
    const sigAt = lines.findIndex((l, i) => i > 0 && (SIGN_CUT.test(l)));
    const csz = []; lines.forEach((l, i) => { if (sigAt > 0 && i >= sigAt) return; const c = cszLine(l.replace(/\s*\(.*?\)\s*$/, ''), false); if (c) csz.push({ c, i }); });
    const fac = (all.match(/\bfrom\s+((?!outside\b|the\b|our\b|your\b|a\b|an\b)[A-Za-z][\w&.' ]{1,30}?)\s*(?:[-–(]|\d{1,2}\/\d{1,2}|\bfor\b|:|\n|$)/i) || [])[1];
    const HOU = { city: 'Houston', state: 'TX', zip: '' };
    const WOOLF = { city: 'Crystal Lake', state: 'IL', zip: '60012' }; // Woolf Distributing (NewTechWood's Illinois warehouse): 8550 Ridgefield Rd, Crystal Lake, IL 60012
    const facilities = Object.assign({ 'ntw houston': HOU, 'ntw hou': HOU, 'hou': HOU, 'woolf': WOOLF, 'woolf il': WOOLF, 'woolf distributing': WOOLF }, (profile && profile.facilities) || {});
    let facLoc = fac && facilities[fac.trim().toLowerCase()];
    // "from Woolf IL - 2 Stops": a warehouse name with its state, not a town. A real "City ST" is used as the pickup city.
    const facCs = fac && cszLine(fac, true);
    if (!origin && facCs) {
      facLoc = facLoc || facilities[facCs.city.toLowerCase()];
      if (facLoc) origin = Object.assign({}, facLoc);
      else if (stateCityExact(facCs.city, facCs.state)) origin = facCs;
      else if (typeof globalThis !== 'undefined' && globalThis.SP_ZIPS) origin = { city: facCs.city, state: '', zip: '', facility: facCs.city }; // unknown place: SPOTR asks where it is, once
    }
    if (!origin && fac && !facCs) {
      const pin = all.match(/\bpick(?:ing)?\s*-?\s*up\s+in\s+([A-Z][A-Za-z.' ]{2,25}?)(?:,?\s+([A-Z]{2})\b)?[.,\n]/);
      if (!pin) origin = facLoc ? Object.assign({}, facLoc) : { city: fac.trim(), state: '', zip: '', facility: fac.trim() };
    }
    if (!origin) { // a known facility named anywhere, e.g. a "Location" column that says "NTW Houston"
      const hit = Object.keys(facilities).sort((a, b) => b.length - a.length).find(k => new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?=$|[^a-z0-9])', 'i').test(all));
      if (hit) origin = Object.assign({}, facilities[hit]);
    }
    const home = profile && (profile.defaultOrigin || (profile.facilities || {})['your usual pickup']); // set by you, learned after 3 posts, or answered once on the bar
    if (!origin) { // "for pickup in Peotone" (no state given)
      const m = all.match(/\bpick(?:ing)?\s*-?\s*up\s+(?:in|at|from)\s+([A-Z][A-Za-z.' ]{2,25}?)(?:,?\s+([A-Z]{2})\b)?(?:\s+(\d{5}))?\s*[.,;\n]/);
      if (m) m[1] = m[1].replace(/\s+(?:tomorrow|today|tonight|on|by|as|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*$/i, '');
      if (m && m[1].trim() && !/^(the|our|your|a)\b/i.test(m[1])) origin = { city: titleCase(m[1].trim()), state: m[2] && STATES.includes(m[2]) ? m[2] : '', zip: m[3] || '' };
    }
    if (origin && home && !origin.state && origin.city.toLowerCase() === home.city.toLowerCase()) origin = Object.assign({}, home);
    const stopsWord = /\b(\d+)\s*x?\s*(?:stops?|drops?|deliveries)\b/i.test(all);
    if (!origin && csz.length >= 2) { // "1st stop / Brown Strauss Menomonie / … / 2nd stop / Kato Manufacturing / …"
      const ORD = /^\s*(?:(?:1|2|3|4|5|6)\s*(?:st|nd|rd|th)|first|second|third|fourth|fifth|stop\s*#?\s*\d)\s*(?:stop)?\s*:?\s*$/i;
      const heads = lines.map((l, i) => ORD.test(l) ? i : -1).filter(i => i >= 0);
      if (heads.length >= 2) {
        const under = heads.map((h, k) => csz.find(x => x.i > h && x.i < (heads[k + 1] != null ? heads[k + 1] : h + 8))).filter(Boolean);
        if (under.length === heads.length) {
          const first = lines.slice(heads[0] + 1, under[0].i + 1).join(' ').toLowerCase();
          const co = String((profile && (profile.company || profile.name)) || '').toLowerCase().split(/\s+/).slice(0, 2).join(' ');
          const own = (co && first.includes(co)) || !home || /\b(?:pick\s*-?\s*up|shipper|origin|load(?:ing)? at)\b/.test(first);
          if (own) { origin = Object.assign({}, under[0].c); oLine = under[0].i; const ds = under.slice(1).map(x => x.c); dest = ds[ds.length - 1];
            const lane = { line: Math.max(0, oLine), origin, dest, laneText: '', quoteStyle: true };
            if (ds.length > 1) lane.stops = { picks: [origin], drops: ds };
            return [lane]; }
        }
      }
    }
    let drops = [];
    if ((stopsWord || home) && csz.length >= 2) drops = csz.filter(x => x.i !== oLine).map(x => x.c);
    // only delivery addresses ("Deliver to: …") and no pickup anywhere, from someone whose usual pickup SPOTR doesn't know yet:
    // don't guess (the first delivery is NOT the pickup). The bar asks once "Where is your usual pickup?" and remembers it for this customer.
    { const dAt = lines.findIndex(l => D_LBL.test(l));
      if (!origin && !home && dAt >= 0 && csz.length && csz.every(x => x.i > dAt)) {
        if (csz.length >= 2 && !drops.length) drops = csz.map(x => x.c);
        origin = { city: '', state: '', zip: '', facility: 'your usual pickup' };
      } }
    const sameAs = (a, b) => a && b && String(a.city).toLowerCase() === String(b.city).toLowerCase() && (!a.state || !b.state || a.state === b.state);
    { const o0 = origin || home; if (o0) drops = drops.filter(d => !sameAs(d, o0)); } // the pickup town is not a drop
    if (!origin && home && (dest || csz.length)) origin = Object.assign({}, home); // the customer's usual pickup
    // "Deliver to" + its address first, more delivery addresses under it: that labeled one is where the load ends (the others are stops on the way)
    if (dest && drops.length > 1) { const k = drops.findIndex(d => sameAs(d, dest)); if (k >= 0 && k < drops.length - 1) drops.push(drops.splice(k, 1)[0]); }
    if (!dest && drops.length) dest = drops[drops.length - 1];
    if (!dest && origin && csz.length) { const last = csz.filter(x => x.i !== oLine).pop(); if (last) dest = last.c; }
    if (!origin && !dest) { // the subject: "Spot quote request for Adairsville, GA to Columbia, MO"
      const m = (subj || '').match(LANE_RE); const o = m && mkLoc(m, 1), d = m && mkLoc(m, 5);
      if (o && d) { origin = o; dest = d; }
    }
    if (!origin || !dest) return [];
    const lane = { line: Math.max(0, oLine), origin, dest, laneText: '', quoteStyle: true };
    if (drops.length > 1) lane.stops = { picks: [origin], drops };
    return [lane];
  }

  // ---- Smart read: a quote / truck request from a customer SPOTR doesn't know yet, written any way at all ----
  // "Can you quote a flatbed from Elkhart, IN to Dallas, TX", "Muskegon, MI going to Columbus, OH", "Origin: 49503",
  // "Holland, Michigan to Indianapolis, Indiana", "Salinas CA to Chicago IL". Reads only the new part of the email
  // (not the signature or the quoted thread) and needs two different places.
  let zipMap = null;
  function zipLoc(z) {
    if (!zipMap) {
      zipMap = new Map();
      const raw = (typeof globalThis !== 'undefined' && globalThis.SP_ZIPS) || '';
      raw.split(';').forEach(rec => { const c = rec.indexOf(':'); if (c < 0) return; const [st, city] = rec.slice(0, c).split('|'); const zs = rec.slice(c + 1); for (let i = 0; i + 5 <= zs.length; i += 5) zipMap.set(zs.slice(i, i + 5), { city, state: st }); });
    }
    const hit = zipMap.get(String(z));
    if (hit && STATES.includes(hit.state)) return { city: hit.city, state: hit.state, zip: String(z) };
    const st = zipState(z); // not in the list: the state still comes from the ZIP's first 3 digits
    return st ? { city: '', state: st, zip: String(z) } : null;
  }
  const FREIGHT_WORDS = /\b(?:truck|trucks|load|loads|flatbed|flat\s*bed|flat|van|dry\s*van|reefer|step\s*deck|stepdeck|sd|rgn|lowboy|hot\s*shot|hotshot|conestoga|power\s*only|ltl|ftl|tl|partial|pallets?|skids?|lbs?|pounds|#\s*\d|tarps?|straps|pick\s*-?\s*up|picks|deliver\w*|ship\w*|freight|lane|miles|rate|quote|price|pricing|charge|origin|destination|consignee|shipper)\b/gi;
  const SIGN_CUT = /^\s*(?:thanks?(?: you)?|thx|regards|best(?: regards)?|sincerely|cheers|respectfully|kind regards|warm regards|sent from my)\b[\s,.!]*$|^\s*(?:truck entrance(?: address)?|do not use)\s*:?/i;
  const SIGNOFF = /^\s*(?:thanks?(?: you)?|thx|regards|best(?: regards)?|sincerely|cheers|respectfully|kind regards|warm regards|sent from my|--\s*$|_{3,})\b/i;
  // "Hey there / Thanks for the call. / Please quote…": a thank-you at the top of the email opens it, it doesn't sign it off
  const isSignoff = (ls, i) => i > 0 && SIGNOFF.test(ls[i]) && !(/^\s*(?:thanks?|thank\s+you)\s+(?:so\s+much\s+)?for\b/i.test(ls[i]) && ls.slice(0, i).filter(x => x.trim()).length <= 2 && ls.slice(i + 1).filter(x => x.trim()).length >= 2);
  const NOT_CITY = new Set('can could would will you we i please quote rate price pricing need needs a an the flatbed flat van reefer truck load loads step deck hotshot hot shot conestoga lbs going headed heading delivering deliver delivers delivery team expedited partial dedicated ltl ftl tl dry rgn lowboy power only box sprinter cargo trailer trailers flatbeds vans trucks rates quotes pick picks picking up ship ships shipping out of from to into in at for on by of and or with our my your this that it is be thursday friday monday tuesday wednesday saturday sunday tomorrow today next week ready get send give me us what how much hi hello hey good morning afternoon looking also'.split(' '));
  const STATE_FULL_RE = new RegExp('(' + Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).join('|') + ')', 'i');
  function smartCity(words, st) {
    if (st) { // a real city whose name has small words in it ("King of Prussia", "Truth or Consequences", "Lake in the Hills")
      const ws = String(words || '').replace(/[()"“”]/g, ' ').trim().split(/\s+/).map(w => w.replace(/^[^A-Za-z]+|[^A-Za-z.'\-]+$/g, ''));
      for (let n = Math.min(5, ws.length); n >= 2; n--) { const c = ws.slice(-n).join(' '); if (/^[A-Z]/.test(c) && stateCityExact(c, st)) return titleCase(c); }
    }
    return smartCity0(words);
  }
  function smartCity0(words) { // keep the place name at the end of a run of words: "can you quote a flatbed from Elkhart" -> "Elkhart"
    const ws = String(words || '').replace(/[()"“”]/g, ' ').trim().split(/\s+/);
    const out = [];
    for (let i = ws.length - 1; i >= 0 && out.length < 4; i--) {
      const w = ws[i].replace(/^[^A-Za-z]+|[^A-Za-z.'\-]+$/g, '');
      if (!w || NOT_CITY.has(w.toLowerCase())) break;
      if (!/^[A-Z]/.test(w) && !/^(?:st\.?|ft\.?|mt\.?|de|la|du|le)$/i.test(w)) break; // place names are capitalized
      out.unshift(w);
    }
    return out.length ? cleanCity(out.join(' ')) : '';
  }
  function findPlaces(text) {
    const found = [];
    const add = (idx, end, loc) => { if (loc && (loc.city || loc.zip) && !found.some(f => idx < f.end && end > f.idx)) found.push({ idx, end, loc }); };
    let m;
    const at = (m, city) => m.index + Math.max(0, m[1].toLowerCase().lastIndexOf(city.split(' ')[0].toLowerCase()));
    // City, ST 12345 / City ST 12345 / City, ST / CITY ST
    const r1 = /([A-Za-z][A-Za-z.' \-]{1,60}?)(,\s*|\s+(?!(?:of|or|in|on|to|at|by|an|as|is|it|my|we|up|so|no|do|if|be|us|am|go|me|he)(?![A-Za-z]))(?!(?:St|Ft|ST|FT)\.?\s|Mt\.?\s+[A-Z]|MT\.\s))([A-Za-z]{2})\.?(?:,?\s+(\d{5})(?:-\d{4})?)?(?![A-Za-z])/g;
    while ((m = r1.exec(text))) {
      const st = m[3].toUpperCase(); if (!STATES.includes(st)) continue;
      const comma = m[2].includes(','), caps = m[3] === st;
      if (!comma && !(caps && (m[4] || /^[A-Z][A-Za-z.'\-]*$/.test(m[1].trim().split(/\s+/).pop())))) continue; // "picks up in", "ship or" aren't places
      if (!comma && !m[4] && /^(?:IN|OR|ME|OK|HI|DE|AL|LA|CO|ID|MA|PA|OH)$/.test(st) && !/\b(?:to|from|of|in|at)\s*$/i.test(text.slice(Math.max(0, m.index - 12), m.index)) && !/\n\s*$|^\s*$/.test(text.slice(Math.max(0, m.index - 3), m.index)) && m[1].trim().split(/\s+/).length > 3) continue;
      const city = smartCity(m[1], st); if (!city || city.length < 2) continue;
      if (!comma && !m[4] && typeof globalThis !== 'undefined' && globalThis.SP_ZIPS && !stateCityLoose(city, st) && !stateCityLoose(plainCity(city), st)) continue; // "Woolf IL" with no comma or ZIP and no such town: a company name, not a place
      add(at(m, city), m.index + m[0].length, { city, state: st, zip: m[4] || '' });
    }
    // City, Michigan / City Michigan
    const r2 = new RegExp("([A-Za-z][A-Za-z.' \\-]{1,60}?),?\\s+" + STATE_FULL_RE.source + "(?:,?\\s+(\\d{5}))?(?![A-Za-z])", 'gi');
    while ((m = r2.exec(text))) {
      const st = STATE_NAMES[m[2].toLowerCase()]; const city = smartCity(m[1], st); if (!st || !city) continue;
      add(at(m, city), m.index + m[0].length, { city, state: st, zip: m[3] || '' });
    }
    // a ZIP on its own: "Origin: 49503"
    const r3 = /(^|[^\d$#.,\-\/])(\d{5})(?!\d|,\d|\s*(?:lbs?|#|pounds|ft|'|"|pcs|pieces|units|cases))/gi;
    while ((m = r3.exec(text))) { const z = zipLoc(m[2]); if (z && z.city) add(m.index + m[1].length, m.index + m[0].length, z); }
    return found.sort((a, b) => a.idx - b.idx);
  }
  function findFreeLane(clean, subj) {
    // the new part only, down to the sign-off
    let top = clean.split(/\n\s*(?:-{2,}\s*original message|From:\s*\S.*\n\s*(?:Sent|Date):|On .{4,80}wrote:)/i)[0];
    const ls = top.split('\n'); const cut = ls.findIndex((l, i) => isSignoff(ls, i)); if (cut > 0) top = ls.slice(0, cut).join('\n');
    const body = (subj ? subj + '\n' : '') + top;
    const fw = (body.match(FREIGHT_WORDS) || []).length;
    if (fw < 2) return [];
    const places = findPlaces(body);
    if (places.length < 2) return [];
    const key = l => (l.city || '').toLowerCase() + '|' + l.state;
    // labelled: "from / out of / origin / pick up in" … "to / going to / deliver to / destination"
    const before = (p, n) => body.slice(Math.max(0, p.idx - n), p.idx).toLowerCase();
    const isO = p => /(?:\bfrom|out of|origin\s*:?|pick\s*-?\s*up\s*(?:in|at|from|:)?|picks? up (?:in|at)|shipper\s*:?|ship(?:ping)? from\s*:?|leaving|loads? (?:in|at))\s*$/.test(before(p, 30));
    const isD = p => /(?:\bto|into|going to|headed to|heading to|deliver(?:ing|y|s)?\s*(?:to|in|at|:)?|destination\s*:?|dest\s*:?|consignee\s*:?|drop(?:ping)?\s*(?:off)?\s*(?:in|at|:)?|ship(?:ping)? to\s*:?|receiver\s*:?)\s*$/.test(before(p, 30));
    let o = places.find(isO), d = places.find(p => p !== o && isD(p) && (!o || key(p.loc) !== key(o.loc)));
    if (!o) o = places.find(p => p !== d && (!d || key(p.loc) !== key(d.loc)));
    if (!d) d = places.find(p => p !== o && p.idx > o.idx && key(p.loc) !== key(o.loc)) || places.find(p => p !== o && key(p.loc) !== key(o.loc));
    if (!o || !d) return [];
    const lineOf = idx => body.slice(0, idx).split('\n').length - 1 - (subj ? 1 : 0);
    return [{ line: Math.max(0, lineOf(o.idx)), origin: Object.assign({}, o.loc), dest: Object.assign({}, d.loc), laneText: '', quoteStyle: true, smart: true }];
  }

  // ---- carrier inquiries ("Is this still available? MC 1030036") are not loads ----
  const CARRIER_SIGNS = [
    [/\bMC\s*#?\s*:?\s*\d{5,8}\b/i, 2], [/\b(?:US\s*)?DOT\s*#?\s*:?\s*\d{5,8}\b/i, 2],
    [/\b(?:from|saw|seen|about)\b[^.\n]{0,25}\b(?:load|post(?:ing)?)\b[^.\n]{0,20}\b(?:on|from)\s+(?:dat|truckstop|truck\s*stop|123\s*loadboard|the\s+board|load\s*board)\b/i, 2],
    [/\bposted on (?:dat|truckstop|truck stop|the board)\b/i, 2],
    [/\b(?:still|is (?:this|thus|it|that)|load) (?:still )?available\b|\bavailable\s*\?/i, 1],
    [/\bmy (?:truck|driver|trailer|dispatcher)\b|\b(?:i|we) have an? (?:truck|driver|empty)\b/i, 1],
    [/\bdispatch(?:er|ing)?\b|\bcarrier\b|\bowner[- ]operator\b/i, 1],
    [/\btrip miles\b|\bdeadhead\b|\bempty in\b|\bready (?:now|today|tomorrow)\b/i, 1],
    [/\bhow much (?:does it|is it|it) pay|what(?:'s| is) (?:the|your) (?:rate|best)|\brate\s*con\b|\bbook (?:it|this)\b/i, 1],
    // "Can we please get more info about the 674 from Tampa…", "I'd like to get some details for this load", "What are the dimensions? Pallet count?"
    [/\b(?:get|have|send|need|want)\b[^.\n]{0,15}\b(?:more\s+)?(?:info|information|details)\b[^.\n]{0,12}\b(?:about|on|for|of)\s+(?:the|this|that|your)\b/i, 2],
    [/\bwhat are the dim(?:ension)?s\b|\bpallet count\s*\?|\bhow many pallets\s*\?|\bwhat(?:'s| is) the (?:weight|commodity)\s*\?/i, 1],
    [/^\s*(?:equipment|company|truck|trailer)\s*:\s*\S/im, 1],
    [/\b(?:hello|hi|hey|good (?:morning|afternoon)),?\s+fide\s+freight\b|\bget it covered\b|\bcan (?:we|you) (?:do|take|haul) (?:it|this|that) for\b|\bcan you do \$\s?\d/i, 1]
  ];
  function carrierScore(text) { return CARRIER_SIGNS.reduce((n, [re, w]) => n + (re.test(text) ? w : 0), 0); }

  function findLanes(lines) {
    const lanes = [];
    lines.forEach((ln, i) => {
      for (const m of ln.matchAll(LANE_RE_G)) {
        const o = mkLoc(m, 1), d = mkLoc(m, 5);
        if (o && d) {
          const pre = ln.slice(0, m.index), post = ln.slice(m.index + m[0].length);
          // extra stops: "From: Franklin, OH 45005 & Middletown, OH 45044 to Kenosha, WI" / "... to A, ST & B, ST"
          const grab = (txt, tail) => {
            const out = []; if (!txt) return out;
            const parts = txt.split(/\s*(?:&|\+|;|\band\b|\bthen\b|,(?=\s*[A-Za-z][A-Za-z .'-]+,\s*[A-Za-z]{2}\b))\s*/i);
            for (const part of parts) {
              const t = part.replace(/^.*?\b(?:from|pu|pick\s*-?\s*ups?|origin|to|del|delivery)\s*[:#-]\s*/i, '').replace(/^\s*(?:from|to)\s+/i, '').replace(/^\s*[#\d]+\s+(?=[A-Za-z])/, '');
              const mm = t.match(new RegExp('^' + LOC_RE.source + '\\s*\\.?\\s*$', 'i')); const l = mm && mkLoc(mm, 1);
              if (l) out.push(l); else if (tail) break;
            }
            return out;
          };
          const picks = [...grab(pre.replace(/\s*(?:&|\band\b|\+)\s*$/i, ''), false), o];
          const drops = [d, ...grab((post.match(/^\s*\.?\s*(?:&|\band\b|\+)\s*(.*)$/i) || [])[1], true)];
          let laneText = m[0];
          if (picks.length > 1) laneText = pre.replace(/^.*?\bfrom\s*:?\s*/i, '').replace(/^\s*#?\d{1,8}[).:]?\s+/, '') + laneText;
          if (drops.length > 1) laneText += post;
          const lane = { line: i, origin: picks[0], dest: drops[drops.length - 1], laneText, pre };
          const col = pre.replace(/\u00a0/g, ' ');
          if (picks.length === 1 && /\S\s{2,}$|\t\s*$/.test(col) && !/\d|:|\bfrom\b/i.test(col) && col.trim().length <= 40) lane.label = col.trim(); // "TULANE      RICHMOND, IN – ..."

          if (picks.length + drops.length > 2) lane.stops = { picks, drops };
          lanes.push(lane); break;
        }
      }
    });
    if (lanes.length) return lanes;
    // labeled-line fallback: "Origin: X, ST" ... "Destination: Y, ST"
    let pending = null;
    lines.forEach((ln, i) => {
      if (ORIGIN_LABEL.test(ln)) { const m = ln.replace(ORIGIN_LABEL, '').match(LOC_RE); if (m && mkLoc(m, 1)) pending = { line: i, origin: mkLoc(m, 1), laneText: m[0], pre: '' }; }
      else if (pending && DEST_LABEL.test(ln)) { const m = ln.replace(DEST_LABEL, '').match(LOC_RE); if (m && mkLoc(m, 1)) { pending.dest = mkLoc(m, 1); pending.endLine = i; lanes.push(pending); pending = null; } }
    });
    return lanes;
  }

  // DAT commodity from the note: the goods, not the requirements ("(3) Need Coil Racks" -> "Coils")
  const GOODS = ['coils', 'sheets on skids', 'sheets', 'plates', 'plate', 'bars', 'rebar', 'pipe', 'tubing', 'tubes', 'beams', 'angles', 'channels', 'wire', 'rods', 'slabs', 'billets', 'blanks', 'strips', 'skids', 'bundles', 'lumber', 'pallets', 'machinery'];
  function goodsFrom(first, note) {
    let t = (first || '').replace(/^\s*\(?\d+\)?\s*[x-]?\s*/, '').replace(/\b(?:needs?|needed|required|requires?|must have)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (/\bcoil\s*racks?\b/i.test(t) || /^\s*coils?\b/i.test(t)) return 'Coils';
    const reqOnly = /^(?:(?:coil|lumber|pipe)?\s*racks?|tarps?|straps?|chains?|dunnage|edge protectors?|side unload|forklift|crane|overhead crane|unload|loading|\s|,|&|and)+$/i;
    const notGoods = /\b\d{1,2}\/\d{1,2}\b|\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b|^(?:del|pu|deliver\w*|pick\s*up|appt|call|sprinter)\b|[?!]|^(?:hi|hello|hey|good (?:morning|afternoon|evening|day)|thanks?|thank you|covered|available)\b|\b(?:please|quote|rates?|pricing|from|stops?|drops?|partial|dedicated|hot\s*shot|hotshot|flatbed|step\s*deck|van|reefer|trailer|truck|load has|covered|notice|appointment)\b|^\W*$|^\d+\s*\/|^\//i; // a date/time, greeting, the ask or instructions: not what's shipping
    t = t.replace(/^\s*(?:flatbed|van|reefer|step\s*deck|hotshot)\s*[-–:]\s*/i, ''); // "flatbed - Plate Steel" -> Plate Steel
    if (t && t.split(/\s+/).length <= 7 && !reqOnly.test(t) && !notGoods.test(t)) return t;
    const all = ' ' + (note || '').toLowerCase() + ' ';
    const g = GOODS.find(w => new RegExp('\\b' + w + '\\b').test(all)) || (/\bcoil/i.test(all) ? 'coils' : '');
    return g ? titleCase(g) : '';
  }
  // "2 PU 1 DEL / 1 PU Franklin, OH / 2 PU Middletown, OH / DEL Kenosha, WI" so carriers see every stop
  function stopsText(st) {
    if (!st) return '';
    const P = st.picks, D = st.drops, c = l => `${l.city}, ${l.state}`;
    return [`${P.length} PU ${D.length} DEL`,
      ...P.map((l, i) => `${P.length > 1 ? i + 1 + ' ' : ''}PU ${c(l)}`),
      ...D.map((l, i) => `${D.length > 1 ? i + 1 + ' ' : ''}DEL ${c(l)}`)].join('\n');
  }
  // DAT comments hold 140 characters: just the stops, in order, same-state cities run together
  // "1 PU 5 DEL / PU Oroville, CA / DEL American Canyon > Oakland > Hayward > Campbell > Watsonville, CA"
  // Linear feet of deck from the pieces' dimensions ("1 crate 2,655 lbs 91” x 46” x 20”", "20x Pallet: 193x38x9", "2 @ 48x40x50").
  // First number = length along the trailer, second = width across (side by side when they fit in 8'6"); stacked up to 8' high unless "do not stack".
  const DIM_RE = /(\d{1,3}(?:\.\d+)?)\s*(["”″]|'{2}|’’|in(?:ch(?:es)?)?\.?|ft\.?|feet|'|’)?\s*[xX×*]\s*(\d{1,3}(?:\.\d+)?)\s*(["”″]|'{2}|’’|in(?:ch(?:es)?)?\.?|ft\.?|feet|'|’)?(?:\s*[xX×*]\s*(\d{1,3}(?:\.\d+)?)\s*(["”″]|'{2}|’’|in(?:ch(?:es)?)?\.?|ft\.?|feet|'|’)?)?/g;
  function linearFeet(text) {
    const t = String(text || '');
    const noStack = /\b(?:do\s+not|don'?t|cannot|can'?t|no)\s+stack|\bnon[-\s]?stack(?:able)?\b/i.test(t);
    const groups = []; let m;
    DIM_RE.lastIndex = 0;
    while ((m = DIM_RE.exec(t))) {
      const units = [m[2], m[4], m[6]];
      if (m[5] == null && !units.some(Boolean)) continue;                 // "2x4" lumber, "1x Pallet": not a size
      const ft = u => u && /^(?:ft|feet|'|’)/i.test(u) && !/^(?:'{2}|’’)/.test(u);
      const unit = units.find(Boolean); const isFt = ft(unit);
      const toIn = (v, u) => Number(v) * ((u ? ft(u) : isFt) ? 12 : 1);
      let along = toIn(m[1], m[2]), across = toIn(m[3], m[4]); const high = m[5] != null ? toIn(m[5], m[6]) : null;
      if (along < 12 || across < 6 || along > 720) continue;               // too small to be a piece of freight (or a phone number)
      if (across > 102 && along <= 102) [along, across] = [across, along]; // wider than the deck: turn it
      // how many: "20x Pallet:" / "1 crate" / "(2)" / "2 @" just before the size (same or the line above)
      const before = t.slice(Math.max(0, m.index - 90), m.index);
      const q = before.match(/(?:^|[\s(])(\d{1,3})\s*(?:x\s*)?\)?\s*(?:@|(?:pallets?|crates?|skids?|pcs?\.?|pieces?|bundles?|boxes?|units?|coils?|beams?|totes?|drums?)\b)[^\n\d]{0,40}(?:\n[^\n\d]{0,10})?(?:[\d,]+\s*(?:lbs?|#|pounds)[^\n\d]{0,10})?$/i);
      const n = q ? Number(q[1]) : 1;
      groups.push({ n: n || 1, along, across, high });
    }
    if (!groups.length) return null;
    let inches = 0;
    for (const g of groups) {
      const perRow = Math.max(1, Math.floor(102 / g.across));
      const stack = noStack || !g.high ? 1 : Math.max(1, Math.floor(96 / g.high));
      inches += Math.ceil(g.n / (perRow * stack)) * g.along;
    }
    const feet = Math.min(53, Math.max(1, Math.ceil(inches / 12)));
    return { feet, groups };
  }
  function datStopsText(st) {
    if (!st) return '';
    const run = (list) => { const out = []; list.forEach(l => { const last = out[out.length - 1]; if (last && last.state === l.state) last.cities.push(l.city); else out.push({ state: l.state, cities: [l.city] }); }); return out.map(g => `${g.cities.join(' > ')}, ${g.state}`).join(' > '); };
    return [`${st.picks.length} PU ${st.drops.length} DEL`, `PU ${run(st.picks)}`, `DEL ${run(st.drops)}`].join('\n');
  }
  function parseDate(str, base) {
    const iso = str.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
    if (iso) { const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])); return isNaN(d) ? null : d; }
    const m = str.match(/(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?/);
    if (!m || Number(m[1]) > 12 || Number(m[2]) > 31) return null;
    let y = m[3] ? Number(m[3]) : base.getFullYear();
    if (y < 100) y += 2000;
    const d = new Date(y, Number(m[1]) - 1, Number(m[2]));
    if (!m[3] && d < new Date(base.getFullYear(), base.getMonth(), base.getDate() - 30)) d.setFullYear(y + 1);
    // "12/7/25" typed in December 2026: last year's number by habit. A date about a year back (within a month of today's date) means this year
    if (m[3] && y === base.getFullYear() - 1) { const t = new Date(d); t.setFullYear(base.getFullYear()); if (Math.abs(t - base) < 45 * 864e5) return t; }
    return isNaN(d) ? null : d;
  }

  function parseBlock(block, base) {
    const out = {};
    // weight
    let m = block.match(/(\d{1,3}(?:,\d{3})+|\d{3,6})\s*(?:#|lbs?\.?|pounds)/i);
    if (m) { out.weight = Number(m[1].replace(/,/g, '')); out._w = m[0]; }
    else if ((m = block.match(/(\d{2,3}(?:\.\d)?)\s*k\s*(?:lbs?|#)?\b/i))) { out.weight = Math.round(Number(m[1]) * 1000); out._w = m[0]; }
    else if ((m = block.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:net\s+|short\s+)?tons?\b/i)) && Number(m[1]) <= 30) { out.weight = Math.round(Number(m[1]) * 2000); out._w = m[0]; } // "22 tons"
    else if ((m = block.match(/(?:^|[^$\d,])(\d{1,2},\d{3})(?=\s*[-–—(]|\s+\w)/))) { const w = Number(m[1].replace(/,/g, '')); if (w >= 1000 && w <= 80000) { out.weight = w; out._w = m[1]; } }
    // rate
    m = block.match(/(?:rate|target|all[- ]?in|pay(?:ing)?)?\s*:?\s*\$\s?(\d{1,3}(?:,\d{3})+|\d{3,6})(?:\.\d{2})?(?:\s*(?:all[- ]in|flat))?/i);
    if (m) { out.targetRate = Number(m[1].replace(/,/g, '')); out._r = m[0]; }
    // length
    const lenRe = /(\d{2})\s*(?:'|’|ft\.?|feet|foot)(?!\s*tarp)(?!\s*-?\s*(?:wide|width|w\b|high|tall|height|h\b))(?:\s*(?:of\s+)?(?:deck|space|trailer|long|needed))?/ig; // "12 ft wide" is a width
    while ((m = lenRe.exec(block))) { const n = Number(m[1]); if (n >= 10 && n <= 53) { out.length = n; out._l = m[0]; break; } }
    // dates
    const DAYW = '(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\\.?,?\\s*)?', DT = '(20\\d{2}-\\d{1,2}-\\d{1,2}|\\d{1,2}[\\/-]\\d{1,2}(?:[\\/-]\\d{2,4})?)(?![\\d\\/-])(?!\\s*(?:pallets?|plts?|skids?|pcs|pieces|bundles|ft|feet|\'|lbs?))';
    m = block.match(new RegExp('(?:p\\/?u|pick(?:s|ing)?\\s*-?\\s*up|ship(?:s|ping)?|ready|avail\\w*|loads?)\\s*(?:date)?\\s*[:\\-]?\\s*(?:on\\s*|between\\s*|starting\\s*|from\\s*)?' + DAYW + DT, 'i'));
    if (m) out.pickupDate = parseDate(m[1], base);
    // "to be picked up in Peotone on 11/24" / "picking up Monday 11/24": the date a few words after
    if (!out.pickupDate && (m = block.match(new RegExp('\\bpick(?:ed|ing|s)?\\s*-?\\s*up\\b[^\\n.$]{0,40}?\\b(?:on|for|by)?\\s*' + DAYW + DT, 'i')))) out.pickupDate = parseDate(m[1], base);
    m = block.match(new RegExp('(?:del\\w*|drop|due|deliver\\w*)\\s*(?:date)?\\s*[:\\-]?\\s*(?:(?:next|this)\\s+week\\s*,?\\s*)?(?:on\\s*|by\\s*|before\\s*)?' + DAYW + DT, 'i')); // "Deliver next week 12/29"
    if (m) out.deliveryDate = parseDate(m[1], base);
    if (!out.deliveryDate && (m = block.match(/\bdeliver\w*\s+(?:on\s+|by\s+|before\s+)?(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i))) { // "must deliver Thursday": the next one
      const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[1].toLowerCase()); const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
      d.setDate(d.getDate() + ((want - d.getDay() + 7) % 7 || 7)); out.deliveryDate = d;
    }
    if (!out.pickupDate && (m = block.match(/(?:^|\n)\s*(?:pick\s*-?\s*up\s*|ship\s*)?date\s*:\s*(?:\w+,?\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i))) out.pickupDate = parseDate(m[1], base); // "Date: 11/12"
    if (!out.pickupDate && /\btomorrow\b/i.test(block)) { const t = new Date(base); t.setDate(t.getDate() + 1); out.pickupDate = t; }
    return out;
  }

  function extractNote(block, parts) {
    let s = block;
    [parts._w, parts._r, parts._l].filter(Boolean).forEach(x => { s = s.replace(x, ' '); });
    s = s.replace(/\b(?:p\/?u|pick\s*-?\s*up|del\w*)\s*(?:date)?\s*[:\-]?\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/ig, ' ');
    s = s.replace(/\b48\s*\/\s*(?:53)?\s*(?:foot|ft\.?|')?\s*(?:dry\s*)?(?:trailers?|vans?)?(?=\s|$|[·\-])/ig, ' ');
    s = s.replace(/\s+/g, ' ').replace(/^[\s\-–—|,:;.·]+|[\s\-–—|,:;.·]+$/g, '');
    return s;
  }

  function detectEquipment(text, catalog) {
    let best = null, bestLen = 0;
    for (const e of catalog) for (const k of e.kw) if (k.length > bestLen && hasPhrase(text, k)) { best = e.key; bestLen = k.length; }
    return best;
  }
  function detectOptions(text, catalog) { return catalog.filter(o => o.kw.some(k => hasPhrase(text, k))).map(o => o.key); }
  function detectCommodity(text, list) { for (const c of list) if (c.kw.some(k => hasPhrase(text, k))) return c.val; return ''; }

  // ---------- load status: Available vs Covered ----------
  const AVAIL_WORDS = ['available', 'avail', 'open', 'still available', 'still open', 'open loads', 'available loads', 'new loads', 'spot loads', 'need trucks', 'needs trucks', 'loads available', 'today', 'for today', 'for tomorrow'];
  const COVERED_WORDS = ['covered', 'booked', 'filled', 'taken', 'cancelled', 'canceled', 'no longer available', 'not available', 'unavailable', 'gone', 'pulled', 'on hold', 'covered loads', 'booked loads', 'all covered', 'these are covered', 'the following are covered'];
  const INLINE_COVERED = /\b(covered|booked|cancel+ed|no longer available|not available|unavailable)\b/i;
  const headNorm = l => (l || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  /** Is this line a section heading like "Available" / "Covered:" ? returns 'available' | 'covered' | null */
  function headingStatus(line, profile) {
    const raw = (line || '').trim();
    if (!raw || raw.length > 45 || LANE_RE.test(raw) || /\d{3,}/.test(raw)) return null;
    const h = headNorm(raw);
    if (!h) return null;
    const cov = COVERED_WORDS.concat((profile && profile.coveredWords) || []);
    const av = AVAIL_WORDS.concat((profile && profile.availableWords) || []);
    if (cov.includes(h) || cov.some(w => h === w + ' loads' || h === w + ' load')) return 'covered';
    if (av.includes(h) || av.some(w => h === w + ' loads' || h === w + ' load')) return 'available';
    return null;
  }
  const loadKey = (sender, L) => [senderKey(sender), L.ref || '', L.origin.city, L.origin.state, L.dest.city, L.dest.state].join('|').toLowerCase();

  // lines that belong to a lane: everything up to the first blank line or sign-off
  function takeUntilBlank(arr) {
    const out = [];
    for (const l of arr) {
      if (!l.trim()) { if (out.length) break; else continue; }
      if (/^(thanks|thank you|regards|best|sincerely|-- ?$)/i.test(l.trim())) break;
      if (headingStatus(l, null)) break;
      out.push(l);
    }
    return out;
  }
  /** Work out the sender from pasted email text (From: line or first outside address). */
  function senderFromText(text, myDomain) {
    const RE = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g;
    const mine = e => myDomain && e.toLowerCase().endsWith('@' + myDomain.toLowerCase());
    const froms = [...(text || '').matchAll(/^\s*From:\s*([^\n<]*?)\s*<?([\w.+'-]+@[\w-]+(?:\.[\w-]+)+)>?/gim)];
    for (const f of froms) if (!mine(f[2])) return { email: f[2].toLowerCase(), name: f[1].replace(/["',]/g, '').trim() };
    const any = ((text || '').match(RE) || []).find(e => !mine(e));
    return { email: (any || '').toLowerCase(), name: '' };
  }
  function emailDomain(e) { return (e || '').toLowerCase().split('@')[1] || ''; }
  // who to remember things under: their address, or "@company.com" when Outlook only showed a name
  const senderKey = s => ((s && s.email) || ((s && s.domain) ? '@' + s.domain : '')).toLowerCase();
  function findProfile(store, sender) {
    const e = (sender && sender.email || '').toLowerCase();
    if (e && store.profiles[e]) return { profile: store.profiles[e], match: 'sender' };
    const dom = emailDomain(e) || ((sender && sender.domain) || '').toLowerCase();
    if (dom) { const p = Object.values(store.profiles).find(p => !p.exactSender && emailDomain(p.email) === dom); if (p) return { profile: p, match: 'company' }; }
    // Outlook sometimes shows only the sender's name (e.g. Bcc'd lists): match the name, then the subject
    const nm = ((sender && sender.name) || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (nm) { const p = Object.values(store.profiles).find(p => [p.name].concat(p.contacts || []).some(n => n && n.toLowerCase() === nm)); if (p) return { profile: p, match: 'name' }; }
    const subj = (sender && sender.subject) || '';
    if (subj) { const p = Object.values(store.profiles).find(p => p.subjectRe && new RegExp(p.subjectRe, 'i').test(subj)); if (p) return { profile: p, match: 'subject' }; }
    return { profile: null, match: null };
  }

  function learnedGuess(store, toks, field) {
    const score = {};
    toks.forEach(t => { const k = store.keywords[t]; if (k && k[field]) for (const [v, c] of Object.entries(k[field])) score[v] = (score[v] || 0) + c; });
    const top = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
    if (!top || top[1] < 3) return null;
    const total = Object.values(score).reduce((a, b) => a + b, 0);
    return top[1] / total >= 0.7 ? top[0] : null; // a clear winner only: mixed history = no guess
  }

  /** Parse an email body into loads. store = {settings, profiles, keywords}. */
  /** A message with no lanes that says loads are covered ("194 covered", "Covered", "All covered"). */
  const NOT_COV = /\?|\b(?:not|isn'?t|aren'?t|wasn'?t|hasn'?t|haven'?t|never)\s+(?:yet\s+|been\s+|be\s+|get\s+|getting\s+)*(?:covered|booked|filled|taken)\b|\bun\s?covered\b|\bstill\s+(?:need|needs|open|available|looking)\b|\bneeds?\s+(?:to\s+be\s+|it\s+|this\s+|these\s+|them\s+)?covered\b|\b(?:except|but not|other than|besides|aside from)\b|\b(?:can|could|will|would)\s+you\b|\bplease\s+cover\b/i;
  const plainStatements = t => String(t || '').split(/\n|(?<=[.!?])\s+/).filter(x => !NOT_COV.test(x)).join('\n');
  function coverageNote(text, profile) {
    const t = (text || '').split(/\n\s*(?:-{2,}\s*original message|From:\s*\S.*\n\s*(?:Sent|Date):)/i)[0];
    { // MercuryGate (Vallen / Insight TMS): "Your Bid Has NOT Been Accepted" -> someone else has the load: take it down
      const lost = /\byour bid (?:was|has)\s+not\s+(?:been\s+)?accepted\b|\bbid (?:was )?(?:awarded|given) to another\b/i;
      const m = t.match(/\bLoad:\s*([A-Z0-9-]{5,})/i);
      if (lost.test(t.slice(0, 400)) && m) return { refs: [m[1].toUpperCase()], words: 'bid not accepted' };
    }
    let head = t.split('\n').slice(0, 15).join('\n');
    head = head.replace(/\b(?:get|got|getting|can|could|will|we'?ll|i'?ll)\b[^.\n]{0,25}\bcover(?:ed)?\s+(?:for|at)\s*\$?\s?\d[^.\n]*/gi, ' ') // "can get this covered for $2,300" is a price, not a status
      .replace(/\bcover(?:ed)?\s+(?:for|at)\s*\$?\s?\d[^.\n]*/gi, ' ')
      .replace(/\$\s?\d[\d,]*(?:\.\d+)?k?/gi, ' ')                                         // money: $2,300
      .replace(/\b\d{1,2}[\/:]\d{1,2}(?:[\/:]\d{2,4})?\b/g, ' ');                          // dates / times
    // a question ("Is 337 covered?"), a "not yet" ("Not covered yet", "still need 337 covered") or an exception ("all covered except 340")
    // is never a reason to take a load down: only plain statements count
    head = plainStatements(head);
    if (!INLINE_COVERED.test(head) && !head.split('\n').some(l => headingStatus(l, profile) === 'covered')) return null;
    const refs = (head.match(/#?\b\d{2,8}\b/g) || []).map(r => r.replace('#', '')).filter(r => !/^(19|20)\d\d$/.test(r));
    return { refs, words: (head.match(INLINE_COVERED) || ['covered'])[0], text: head };
  }
  // covered-load notes: read/write only that one list (fast), one change at a time so none get lost
  let covQ = Promise.resolve();
  function withCovered(fn) {
    const run = covQ.then(async () => {
      const covered = hasChrome ? ((await chrome.storage.local.get('covered')).covered || {}) : {};
      if (await fn(covered)) await save({ covered });
    });
    covQ = run.catch(() => {});
    return run;
  }
  async function rememberCoveredRefs(sender, refs, mailAt) {
    const e = (sender && sender.email || '').toLowerCase();
    if (!e || !refs || !refs.length) return;
    return withCovered(cov => { let ch = false; refs.forEach(r => { const k = e + '|#' + r; if (!cov[k] || cov[k].reopened) { cov[k] = { at: Date.now(), mailAt: mailAt || null }; ch = true; } }); return ch; });
  }
  // a load the customer lists as available again in an email sent AFTER it was covered (Steve re-lists a load whose truck fell through)
  async function reopenCovered(loads) {
    return withCovered(cov => {
      loads.forEach(l => {
        cov[l.key] = { at: Date.now(), reopened: true, why: 'listed again' };
        const rk = ((l.sender && l.sender.email) || '').toLowerCase() + '|#' + l.ref;
        if (l.ref && cov[rk]) cov[rk].reopened = true;
      });
      return true;
    });
  }

  // a smart-read load (sender SPOTR doesn't know yet): fill in what a free-written email says, keep the note clean
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  function smartTidy(load, clean, parts, base, S) {
    const top = clean.split(/\n\s*(?:-{2,}\s*original message|From:\s*\S.*\n\s*(?:Sent|Date):|On .{4,80}wrote:)/i)[0];
    if (!parts.pickupDate) { // "picks up Monday", "Thursday", "next Tuesday"
      const m = top.match(/\b(?:(next)\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b(?!\s*,?\s*\d{1,2}\/)/i);
      if (m) {
        const want = DAYS.findIndex(d => d.startsWith(m[2].toLowerCase().slice(0, 3)));
        const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        let add = (want - d.getDay() + 7) % 7; if (m[1] && add === 0) add = 7;
        d.setDate(d.getDate() + add);
        load.pickupDate = isoDate(d); parts.pickupDate = d;
        if (load.deliveryDate && load.deliveryDate < load.pickupDate) { const dd = new Date(d); dd.setDate(dd.getDate() + 1); load.deliveryDate = isoDate(dd); }
      } else {
        const m2 = top.split('\n').filter(l => !/\b(?:del(?:iver\w*)?|drop(?:\s*off)?|due|arrive|eta)\b/i.test(l)).join('\n').match(/\b(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/); // a date on a "Deliver next week 12/29" line is the delivery's
        if (m2) { const d = parseDate(m2[1], base); if (d) { load.pickupDate = isoDate(d); parts.pickupDate = d; } }
        else if (parts.deliveryDate) { // only a delivery date: pick up the business day before it (not before today)
          const d = new Date(parts.deliveryDate); do { d.setDate(d.getDate() - 1); } while (offDay(d));
          const t0 = new Date(base.getFullYear(), base.getMonth(), base.getDate());
          if (d >= t0 && load.pickupDate < isoDate(d)) load.pickupDate = isoDate(d);
        }
      }
    }
    if (!load.equipment) { // "48ft flat", "flat with tarps"
      const t = top.toLowerCase();
      const eq = /\b(?:48|53)\s*(?:'|’|ft\.?|foot)?\s*flat\b|\bflat\s+(?:w\/|with)\s*tarps?\b/.test(t) ? 'flatbed' : /\bstep\b/.test(t) ? 'stepdeck' : /\bvan\b/.test(t) ? 'van' : '';
      if (eq && S.equipment.some(e => e.key === eq)) { load.equipment = eq; load.eqSource = 'email'; }
    }
    // the note: drop greetings, the ask itself, sign-offs and leftovers ("Hi Collin, - ? of steel")
    const keep = s => { const t = s.trim(); return t.length > 3 && !/\?/.test(t) && !/^(?:hi|hello|hey|good (?:morning|afternoon|evening)|thanks?|thank you|regards|best)\b/i.test(t) && !QUOTE_RE.test(t) && /[a-z]{3}/i.test(t); };
    const cities = [load.origin.city, load.dest.city].filter(Boolean).map(c => c.toLowerCase());
    const keepS = s => keep(s) && !cities.some(c => s.toLowerCase().includes(c)) && !/^(?:we|i|our)\s+(?:usually|normally|can|could|will|would)\b/i.test(s.trim()) && s.trim().split(/\s+/).length <= 14;
    const tidy = v => String(v || '').split(/\s+[-–—|·]\s+|\n|(?<=[.!?])\s+/).map(x => x.replace(/[.\s]+$/, '')).filter(keepS).join(' - ').trim();
    load.note = load.special = tidy(load.note);
    if (load.dat) load.dat = Object.assign({}, load.dat, { comments: tidy(load.dat.comments) });
    load.smartRead = true;
  }
  const INFO_ONLY = [
    /^(?:needs?|requires?|req\.?|with)?\s*(?:an?\s+)?(?:\d{1,2}|one|two|three|four|five)(?:\s*(?:-|–|—|to|or)\s*(?:\d{1,2}|one|two|three|four|five))?\s*-?\s*(?:business\s+|working\s+)?(?:day|hr|hour)s?\s*-?\s*(?:advance\s+|prior\s+)?(?:notice|appointment|appt|lead(?:\s*time)?)\b.*$/i,
    /^(?:next\s+week|this\s+week|later\s+this\s+week)\b.*$/i,
    /^.*\bappo?i?n?t(?:ment)?s?\b.*\b(?:next|this)\s+week\b.*$/i,
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:quote|rate|price)\b.*$/i, /^(?:please\s+quote|.*\blongest(?:\s+length)?\s*,?\s*$)/i, // the ask / leftovers, not load info
    /^covered\b.*$/i, /^the (?:below|following) loads? (?:has|have) been covered\b.*$/i,
    /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening|day))\b[\w ]{0,25}[,!.]?$/i, // a greeting is never a load note
    /^(?:call|email)\s+(?:for|to\s+(?:make|set))\s+(?:an?\s+)?(?:appt|appointment)s?\b.*$/i,
  ];
  function stripInfoNote(note) {
    return String(note || '').split(/\s+[-·]\s+/).map(x => x.trim()).filter(x => x && !INFO_ONLY.some(re => re.test(x))).join(' - ');
  }
  const explicitEqWasNotHot = eq => !!eq && !['flatbed', 'flatstep', 'hotshot'].includes(eq); // the email itself asked for a step deck, RGN, van…
  function parseEmail(text, sender, store, now) {
    const S = store.settings;
    const base = now ? new Date(now) : new Date();
    let clean = (text || '').replace(/\u00a0/g, ' ').replace(/\r/g, '')
      .replace(/[ ]*\n((?:\t\n)+)[ ]*/g, (m, t) => '\t'.repeat(t.length / 2)) // Outlook shows a table's cells one per line ("1177020\n\t\nQ3835262\n\t\n…", empty cells = "\n\t\n\t\n"): one row per line again
      .replace(/(\d{1,3}),\s+(\d{3})(?=\s*(?:lbs?|#|pounds)\b)/gi, '$1,$2') // "47, 953lbs" -> 47,953
      .replace(/(\b\d{5}(?:-\d{4})?)\s*(?:\s7|\/)\s+(?=[A-Z][A-Za-z .'-]+,\s*[A-Z]{2}\b)/g, '$1 & ') // "Detroit, MI 48234 7 Masury, OH" ("7" = a mistyped &) -> 2 pickups
      .replace(/^[^\n]*\b(?:originated from outside (?:of )?(?:the|your|our) organi[sz]ation|external (?:email|sender)\b[^\n]*(?:caution|links|attachments)|caution:\s*external)[^\n]*$/gim, ''); // Outlook's "CAUTION: This email originated from outside…" banner is not part of the load
    // a state written out ("SALT LAKE CITY, UTAH", "Dallas, Texas 75201", "Erie Pennsylvania -"): read it as its 2-letter code so no lane is missed
    clean = clean.replace(STATE_LONG_RE, (m, sep, name, tail) => sep + STATE_NAMES[name.toLowerCase().replace(/\s+/g, ' ')] + tail);
    { // a customer's own name for a place ("Pick up St Joe" = Southshore's St. Joseph, MI)
      const pa = (findProfile(store, sender).profile || {}).placeAlias;
      if (pa) for (const [k, v] of Object.entries(pa)) clean = clean.replace(new RegExp('\\b' + k + '\\b(?!\\s*,?\\s*(?:[A-Z]{2}\\b|' + Object.keys(STATE_NAMES).join('|') + '))', 'gi'), v);
    }
    clean = clean.replace(/\bzip(?:\s*code)?\s*[-:#=]?\s*(\d{5})(?!\d)/gi, '$1'); // "Pick up zip-42101" / "Deliver zip: 07033": just the ZIP
    // "Kansas City Kansas, 66155" -> "Kansas City, KS 66155"; "River Falls, WI. 54022" -> "River Falls, WI 54022"
    clean = clean.replace(STATE_ZIP_RE, (m, pre, name, zip) => `${pre}, ${STATE_NAMES[name.toLowerCase().replace(/\s+/g, ' ')]} ${zip}`)
      .replace(/,\s*([A-Z]{2})\.\s*(\d{5})\b/g, (m, st, z) => STATE_CODES.includes(st) ? `, ${st} ${z}` : m);
    // "KCK to River Falls, WI": shorthand towns written alone
    clean = clean.replace(ABBR_ALONE_RE, (m, a) => { const c = CITY_ABBR[a.toLowerCase()]; return c && c[1] ? `${c[0]}, ${c[1]}` : m; });
    clean = clean.replace(/(,\s*[A-Z]{2}\b\.?)\s+or\s+(?=(?:from\s+)?[A-Z][a-z])/g, '$1\nor '); // "…to River Falls, WI. or Kansas City, KS to Peoria, IL": two lanes on one line
    // "From Oxnard CA to St Joseph MI": no commas -> "From Oxnard, CA to St Joseph, MI"
    clean = clean.split('\n').map(l => {
      const m = l.match(/^(\s*(?:from\s+)?)([A-Za-z][A-Za-z .'-]{1,40}?)\s+([A-Za-z]{2})\s+(to|too|->|→|–|-)\s+([A-Za-z][A-Za-z .'-]{1,40}?)\s+([A-Za-z]{2})\b(\.?)(.*)$/i);
      if (!m || /,/.test(m[2] + m[5]) || !STATE_CODES.includes(m[3].toUpperCase()) || !STATE_CODES.includes(m[6].toUpperCase())) return l;
      return `${m[1]}${m[2]}, ${m[3].toUpperCase()} ${m[4]} ${m[5]}, ${m[6].toUpperCase()}${m[8]}`;
    }).join('\n');
    const lines = clean.split('\n').map(l => l.replace(/\s+$/, ''));
    // lines that belong to an email WE sent (quoted further down a customer's reply): "From: Collin Morrow <collin@fidefreight.com>" … up to the next "From:"
    const ourRanges = []; {
      const dom = String(S.myDomain || (ED.cowork ? 'no-domain.invalid' : 'fidefreight.com')).toLowerCase().replace(/[.]/g, '\\.');
      const meRe = new RegExp('^\\s*(?:from|sent by)\\s*:.*@' + dom + '\\b', 'i'), anyFrom = /^\s*from\s*:\s*\S/i, onWrote = new RegExp('^\\s*on .{4,80}@' + dom + '.{0,40}wrote:\\s*$', 'i');
      let start = -1;
      lines.forEach((l, i) => {
        if (meRe.test(l) || onWrote.test(l)) { if (start >= 0) ourRanges.push([start, i - 1]); start = i; }
        else if (start >= 0 && (anyFrom.test(l) || /^\s*on .{4,80}wrote:\s*$/i.test(l))) { ourRanges.push([start, i - 1]); start = -1; }
      });
      if (start >= 0) ourRanges.push([start, lines.length - 1]);
    }
    const ourQuoteLine = i => i != null && i >= 0 && ourRanges.some(([a, b]) => i >= a && i <= b);
    let isQuoteReq = false;
    { // not a load: senders you marked "Not a load", and carriers asking about your posts
      const pr = findProfile(store, sender);
      if (pr.profile && pr.match === 'sender' && pr.profile.ignore) return [];
      const top = clean.split(/\n\s*(?:-{2,}\s*original message|From:\s*\S.*\n\s*(?:Sent|Date):)/i)[0];
      if (/\b(?:uses\s+freightview|provide\s+(?:us\s+)?(?:a|your)\s+(?:spot\s+)?(?:quote|rate)\s+for\s+(?:the\s+following|this)\s+shipment|spot\s+quote\s+request)\b/i.test(top + ' ' + ((sender && sender.subject) || ''))) isQuoteReq = true; // Freightview (Homelike Flooring) quote requests: the "carrier portal" footer isn't a carrier writing in
      if (!isQuoteReq && carrierScore(top) >= (pr.profile ? 3 : 2)) return []; // someone SPOTR doesn't know: two carrier signs are enough
    }
    // only the new part of the message counts (not the old email it quotes) + the subject line
    const topPart = clean.split(/\n\s*(?:-{2,}\s*original message|From:\s*\S.*\n\s*(?:Sent|Date):|On .{4,80}wrote:)/i)[0];
    const subj = (sender && sender.subject) || '';
    if (QUOTE_RESULT_RE.test(subj) || QUOTE_RESULT_RE.test(topPart.slice(0, 600))) return []; // a quote result / tender, not a request
    const bidLanes = findBidPlanLanes(clean, lines, base);
    picTargets = store.quadBook || null;
    const picLanes = bidLanes.length ? [] : findPicTableLanes(clean, lines, base); // a load list pasted as a picture (Quad)
    const quoteAsk = !!bidLanes.length || !!picLanes.length || QUOTE_RE.test(topPart) || QUOTE_RE.test(subj) || QUOTE_SUBJ_RE.test(subj);
    isQuoteReq = quoteAsk;
    const prof00 = findProfile(store, sender).profile;
    const pickLanes = !bidLanes.length && !picLanes.length && prof00 && prof00.fixedOrigin ? findPickListLanes(clean, lines, prof00) : []; // a pick list picture (Brown Strauss): one multi-drop load
    let lanes = bidLanes.length ? bidLanes : picLanes.length ? picLanes : pickLanes.length ? pickLanes : findTableLanes(lines, base); // MercuryGate bid plan / "Origin City | Origin St | Dest City ..." tables
    // Quad (Daniel): every load filled in from its Load Id row in the "Quad Spot Quote Loads" emails
    if (prof00 && prof00.email === '@quad.com' && store.quadBook && !(lanes[0] && lanes[0].fixed && lanes[0].fixed.tripId) && (!lanes.length || picLanes.length)) lanes = quadBookLanes(lanes, clean, lines, store.quadBook, base);
    // Daniel's "City, ST – 3 drops due by 11/12 $1600" lines with no load list to match them to: don't guess a lane from them ("Des Moines → Wichita")
    if (!lanes.length && prof00 && prof00.email === '@quad.com' && quadAsks(clean).length >= 2) return [];
    if (!lanes.length && prof00 && prof00.subjectLoads) lanes = findSubjectLoads(clean, lines, subj, prof00, base, ourQuoteLine); // Sigma Recycling: lane in the subject, loads in the body
    if (!lanes.length) lanes = findLanes(lines);
    if (!lanes.length) { const q = findQuoteLane(lines); if (q) { if (quoteAsk) q.quoteStyle = true; lanes = [q]; } }
    // a quote request with one stacked lane ("Pick up – St Joseph, MI" / "Delivery- West Chester, OH"): read the whole email for dates, weight, notes
    if (quoteAsk && lanes.length === 1 && lanes[0].endLine != null && lanes[0].endLine > lanes[0].line && !lanes[0].table) lanes[0].quoteStyle = true;
    if (!lanes.length && quoteAsk) lanes = findSmartQuoteLanes(lines, subj, prof00, store);
    if (!lanes.length && prof00 && prof00.terse) lanes = findStopList(lines, subj, prof00); // a multi-stop list ("oroville too 5 stops below")
    if (!lanes.length && prof00 && prof00.terse) lanes = findTerseLane(lines, subj, prof00); // customers who send one-line lanes
    if (!lanes.length && !(prof00 && prof00.noSmartRead)) lanes = findFreeLane(clean, subj); // smart read: anyone else's quote / truck request
    if (prof00 && prof00.terse && lanes.length === 1 && !lanes[0].terse && !lanes[0].table && !lanes[0].stops) Object.assign(lanes[0], { terse: true, quoteStyle: true, src: subj || lanes[0].src }); // RFP: weight / tarps can be in the subject ("Truck Big Truck 48,000 LBS tarp 8'")
    if (!prof00 && lanes.length === 1 && !lanes[0].table && !lanes[0].bid) { lanes[0].quoteStyle = true; lanes[0].smart = true; } // smart read: a sender SPOTR doesn't know yet
    const { profile, match } = findProfile(store, sender);
    // matched by the person's name only (Outlook hid the address): file the loads under the customer, same as when the address shows
    if (profile && match === 'name' && sender && !sender.email && !sender.domain && /^@/.test(profile.email || '')) sender.domain = profile.email.slice(1);
    // customers who ALWAYS ship from one place (Brown Strauss: Peotone, IL): that's the pickup, and every place the email lists is a delivery, in order
    if (profile && profile.fixedOrigin && profile.defaultOrigin && profile.defaultOrigin.city) {
      const home = Object.assign({}, profile.defaultOrigin), same = (a, b) => a && b && String(a.city).toLowerCase() === String(b.city).toLowerCase() && (!a.state || !b.state || a.state === b.state);
      lanes.forEach(l => {
        const listed = [...((l.stops && l.stops.picks) || [l.origin]), ...((l.stops && l.stops.drops) || [l.dest])].filter(x => x && x.city && !x.facility);
        const drops = listed.filter((x, k) => !same(x, home) && listed.findIndex(y => same(x, y)) === k);
        if (!drops.length) return;
        l.origin = home; l.dest = drops[drops.length - 1];
        l.stops = drops.length > 1 ? { picks: [home], drops } : null;
      });
    }
    // line just above a lane that belongs to it, e.g. "Needs 1 day notice" (or a bare load #)
    const isDetail = t => /(#|lbs?\b|\$\s?\d)/i.test(t);
    lanes.forEach(l => {
      if (l.fromBook) return; // Quad: everything comes from the Load Id row
      const ok = t => t && t.length < 60 && !headingStatus(t, profile) && !LANE_RE.test(t) && !isDetail(t) && !/,\s*[A-Z]{2}\b/.test(t);
      for (let j = l.line - 1, n = 0, blanks = 0; j >= 0 && n < 2; j--, n++) {
        const t = lines[j].trim();
        if (!t && blanks < 4 && !lanes.some(o => o.line === j)) { blanks++; n--; continue; } // Outlook tables put blank lines between rows
        if (!ok(t) || lanes.some(o => o.line === j)) break;
        if (l.table && l.fixed && l.fixed.eqText && l.fixed.eqText.includes(t)) break; // the top half of a wrapped trailer cell ("Step or Hotshot" / "w/Ramps"), already in the row
        blanks = 0;
        if (/^#?\d{2,8}$/.test(t)) { if (l.refAbove) break; l.refAbove = t.replace('#', ''); }
        else if (/^\(?\d+\s*(?:pick\s*-?\s*ups?|pu'?s|stops?|drops?|deliver(?:y|ies)|del'?s)\)?$/i.test(t)) { /* "2 pickups": shown as the stop list */ }
        else if (/^\*{0,2}\d{1,2}[\/.]\d{1,2}(?:[\/.]\d{2,4})?\*{0,2}$/.test(t)) { /* a date line above: that's the pickup date, not a note */ }
        else if (QUOTE_RE.test(t) || /\b(?:need|needs|needing|please|can you|could you|may i|can i|could i)\b[^.]{0,30}\b(?:rates?|quotes?|prices?|pricing)\b/i.test(t)) { /* the ask itself ("Need a rate for this…"), not a load note */ }
        else { if (l.preNote || l.bid) break; l.preNote = t; }
        l.preIdx = j;
      }
    });
    // a reply ("Covered" / "194 covered") on top of the original email it quotes
    const qIdx = lines.findIndex((l, i) => /^\s*-{2,}\s*original message/i.test(l) || /^\s*On .{4,80}wrote:\s*$/i.test(l) ||
      (/^\s*From:\s*\S/i.test(l) && !LANE_RE.test(l) && /^\s*(Sent|Date):/i.test(lines[i + 1] || '')));
    let reply = null;
    if (qIdx > 0 && !lanes.some(l => l.line < qIdx)) {
      const top = plainStatements(lines.slice(0, qIdx).join('\n')); // "Is 404 covered?" / "Not covered yet" / "all covered except 405" don't cover anything
      if (INLINE_COVERED.test(top) || lines.slice(0, qIdx).some(l => headingStatus(l, profile) === 'covered')) {
        const refs = (top.match(/#?\b\d{2,8}\b/g) || []).map(r => r.replace('#', ''));
        reply = { refs, words: (top.match(INLINE_COVERED) || ['covered'])[0] };
      }
    }
    let topCovered = null;
    if (lanes.length) {
      const topLines = lines.slice(0, lanes[0].preIdx != null ? lanes[0].preIdx : lanes[0].line);
      // "Covered!!! The below load has been covered." right above the first load is about the whole email, not just that load
      const pre0 = lanes[0].preNote && INLINE_COVERED.test(lanes[0].preNote) && /\b(?:below|following|these|those|all|loads?)\b/i.test(lanes[0].preNote) ? lanes[0].preNote : '';
      let top = [...topLines, pre0].join('\n')
        .replace(/\b(?:get|got|getting|can|could|will|we'?ll|i'?ll)\b[^.\n]{0,25}\bcover(?:ed)?\s+(?:for|at)\b[^.\n]*/gi, ' ')
        .replace(/\bcover(?:ed)?\s+(?:for|at)\b[^.\n]*/gi, ' ');
      const neg = /\b(not|un)\s*covered\b|\bstill (?:open|available)\b|\bneeds? (?:to be )?covered\b|\bcan you cover\b/i;
      top = plainStatements(top);
      const hit = top.match(INLINE_COVERED);
      // "That one got booked :/ These are the ones I have left." -> one OTHER load was booked; the ones listed are still open
      const covSent = hit ? (top.split(/[.!?\n:;]+/).find(x => INLINE_COVERED.test(x)) || '') : '';
      const oneOther = lanes.length > 1 && /\b(?:that|this)\s+one\b|\bthe other\b|^\s*(?:it|that)\b/i.test(covSent) && !/\b(?:all|both|these|those|everything|them|they)\b/i.test(covSent);
      const leftOpen = /\b(?:have|got|has)\s+left\b|\bones?\s+(?:i|we)\s+(?:have|got)\s+left\b|\bremaining\b|\bstill\s+(?:have|open|available|need)\b|\bleft\s+(?:to cover|open)\b/i.test(top);
      if (hit && !neg.test(top) && !oneOther && !leftOpen) topCovered = hit[0];
    }
    const emailEquip = lanes.length > 1 ? detectEquipment(clean.split('\n').filter((_, i) => !lanes.some(l => i >= l.line)).join('\n'), S.equipment) : null;

    const qCut = (() => { const i = lines.findIndex((l, k) => /^\s*-{2,}\s*original message/i.test(l) || /^\s*On .{4,80}wrote:\s*$/i.test(l) || (/^\s*From:\s*\S/i.test(l) && !LANE_RE.test(l) && /^\s*(Sent|Date):/i.test(lines[k + 1] || ''))); return i < 0 ? Infinity : i; })();
    const opsEmail = !quoteAsk && OPS_RE.test(topPart + ' ' + subj) && !/^\s*available\b/im.test(topPart);
    const prof0 = findProfile(store, sender).profile;
    const knownSpot = !!(prof0 && (prof0.posts > 0 || prof0.seeded) && (!prof0.quoteOnly || prof0.postSingle));
    // a reply in the thread that's just conversation ("10-4 thank you!", "Yessir, conestoga will work", "can you tell me the ETA?"): no load bar,
    // the lane is only in the subject and the older emails it quotes. (A "covered" reply still takes loads down.)
    const chatReply = /^\s*(?:re|aw|sv)\s*:/i.test(subj) && !(prof0 && (prof0.subjectLoads || prof0.terse)) && (() => {
      const nl = topPart.split('\n'); const cut = nl.findIndex((l, i) => isSignoff(nl, i)); const top = (cut > 0 ? nl.slice(0, cut) : nl).join('\n');
      if (LANE_RE.test(top) || findPlaces(top).length) return false;
      if (/\b\d{1,2}\/\d{1,2}\b|\$\s?\d|\b\d[\d,]*\s*(?:k\b|lbs?\b|#|pounds)|\b(?:quote|rate|price|pick\s*-?\s*up|deliver|load|truck|pallet|skid|crate)s?\b[^.\n?]{0,40}\b(?:for|on|from|to|at)\b[^.\n?]{0,25}\d/i.test(top)) return false;
      return true;
    })();
    const gate = load => {
      if (load.status === 'covered') return true;                    // kept so covered loads are remembered
      if (opsEmail) return false;
      const inQuoted = load._line > qCut;
      if (inQuoted && !quoteAsk) return false;                        // a lane in an older email further down the thread (only the ones a reply covers count)
      if (quoteAsk || load._terse || (prof0 && prof0.terse)) return true; // customers who send one-line lanes (RFP Lumber): every lane they send counts
      const ev = [load.weight, load._eqExplicit || load.eqSource === 'customer (locked)', load.targetRate, load._dateExplicit, load.section && headingStatus(load.section, prof0) === 'available', load.ref].filter(Boolean).length;
      return knownSpot ? ev >= 2 : ev >= 3;                           // strangers need clear load details
    };
    // "TULANE  RICHMOND, IN – COVINGTON, LA": a name column before the origin. The words every lane
    // shares (or a known origin for this customer) are the real origin city; the rest is the label.
    {
      const known = ((prof0 && prof0.knownOrigins) || []).map(x => x.toLowerCase().split(',')[0].trim());
      const words = l => l.origin.city.split(/\s+/);
      let common = null;
      const caps = lanes.every(l => { const t = (lines[l.line] || '').replace(/[^A-Za-z]/g, ''); return t && t === t.toUpperCase(); });
      if (lanes.length >= 2 && caps) {
        const st = lanes[0].origin.state;
        if (lanes.every(l => l.origin.state === st)) {
          const ws = lanes.map(words); let k = 0;
          while (ws.every(w => w.length > k) && ws.every(w => w[w.length - 1 - k].toLowerCase() === ws[0][ws[0].length - 1 - k].toLowerCase())) k++;
          if (k && ws.some(w => w.length > k)) common = k;
        }
      }
      lanes.forEach(l => {
        const w = words(l), c = l.origin.city.toLowerCase();
        const kn = known.find(x => c === x || c.endsWith(' ' + x));
        const keep = kn ? kn.split(/\s+/).length : (common && w.length > common ? common : 0);
        if (keep && w.length > keep) { l.label = l.label || w.slice(0, w.length - keep).join(' '); l.origin = Object.assign({}, l.origin, { city: w.slice(-keep).join(' ') }); }
      });
    }
    // a date on its own line above a group of lanes is their pickup date ("11/9", "10.26")
    lanes.forEach(l => {
      for (let j = l.line - 1; j >= 0 && j >= l.line - 40; j--) {
        const m = lines[j].trim().match(/^\*{0,2}(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\*{0,2}$/);
        if (m) { const d = parseDate(`${m[1]}/${m[2]}${m[3] ? '/' + m[3] : ''}`, base); if (d) l.headDate = d; break; }
      }
    });
    // one weight for the whole list ("43,500" on its own line)
    const soloW = [...new Set(lines.slice(0, lanes[0] ? lanes[0].line : 0).map(x => (x.trim().match(/^\*{0,2}(\d{1,2},\d{3})\s*(?:lbs?|#|pounds)?\*{0,2}$/i) || [])[1]).filter(Boolean))];
    const emailWeight = soloW.length === 1 ? Number(soloW[0].replace(/,/g, '')) : null;
    const sigLine = lines.findIndex((l, i) => i > ((lanes[0] && lanes[0].line) || 0) && SIGN_CUT.test(l)); // where the signature starts (its addresses / hours aren't the load's)
    const keyCount = {}; // two identical lanes in one list (NT Lifts: two Melrose Park, IL loads): each its own load
    return lanes.map((lane, idx) => {
      const nextL = lanes[idx + 1];
      const end = nextL ? (nextL.preIdx != null ? nextL.preIdx : nextL.line) : Math.min(lines.length, (lane.endLine || lane.line) + 6);
      const blockLines = [lines[lane.line].replace(lane.laneText, ' ').replace(/^\s*#?\d{1,8}[).:]?\s+/, ' ').replace(/\bfrom\s*:?\s*$/i, ' ')]
        .concat(takeUntilBlank(lines.slice((lane.endLine || lane.line) + 1, end)))
        .map(l => l.trim()).filter(l => l && !headingStatus(l, profile));
      { // the signature isn't part of the load: stop at the sender's name, a title, a phone number or a web address
        const nm = ((sender && sender.name) || '').trim().toLowerCase();
        const sig = blockLines.findIndex((l, k) => k > 0 && ((nm && l.toLowerCase() === nm) || /\b\d{3}[-.\s)]+\d{3}[-.\s]\d{4}\b|\bwww\.|https?:\/\/|\S@\S/i.test(l) || (l.length < 40 && /\b(?:manager|coordinator|director|specialist|supervisor|dispatcher|logistics|shipping|traffic)\b/i.test(l) && !/\d/.test(l))));
        if (sig > 0) blockLines.splice(sig);
        const boiler = blockLines.findIndex((l, k) => k > 0 && /^(?:all loads\b|appointments? (?:must|are)\b|please (?:advise|let me know|call|reply)\b|let me know\b|thanks?\b|thank you\b|regards\b|caution:)/i.test(l));
        if (boiler > 0) blockLines.splice(boiler);
      }
      // stop the block at a blank-ish signature area
      let block = blockLines.join(' ').replace(/\bfrom\s*:\s*(?=\s|$)/ig, ' ').trim();
      if (lane.quoteStyle && !lane.table) block = (sigLine > 0 ? lines.slice(0, sigLine) : lines).join(' \n ') + (lane.terse && lane.src ? ' \n ' + lane.src : ''); // one-line lanes: the subject line counts too
      let refM = lines[lane.line].match(/^\s*#?(\d{1,8})[).:]?\s/) || (lane.refAbove ? [0, lane.refAbove] : null);
      if (!refM) for (let j = lane.line - 1; j >= Math.max(0, lane.line - 7); j--) { // ref in its own column/row (blank rows skipped)
        if (!lines[j].trim()) continue;
        if (LANE_RE.test(lines[j])) break;
        const m = lines[j].match(/^\s*#?(\d{2,8})\s*$/); if (m) { refM = m; break; }
      }
      refM = refM || [];
      if (lane.quoteStyle && !lane.table) {
        const so = clean.match(/\b(?:SO|S\.O\.|PO|P\.O\.|BOL|Order|Load)\s*#\s*:?\s*([A-Z0-9-]*\d[A-Z0-9-]{2,19})/i); // "REFERENCE # CSS INC SO # 120452" -> 120452
        const m = so || clean.match(/\b(?:PO|P\.O\.|Order|Load|Ref(?:erence)?)\s*#\s*:?\s*([A-Z0-9-]{3,20})/i); refM = m ? [0, m[1]] : [];
      }
      if (lane.fixed && lane.fixed.ref) refM = [0, lane.fixed.ref];
      const parts = parseBlock(block, base);
      // a price inside OUR OWN quote (a customer's reply quoting "Flint, MI → St. Joseph, MI - $890") is what we charge them, never a target to post from
      if (ourQuoteLine(lane.line) || ourQuoteLine(lane.endLine)) { parts.targetRate = null; lane.ourQuote = true; }
      if (!parts.pickupDate && lane.quoteStyle) { const pd = (block.match(/pick\s*-?\s*up[^\n]{0,45}?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i) || [])[1]; if (pd) parts.pickupDate = parseDate(pd, base); }
      if (!parts.pickupDate) { const md = (block.match(/pick\s*-?\s*up[^\n]{0,15}?(?:on|date)?\s*:?\s*(?:mon|tue|wed|thu|fri|sat|sun)?\w*,?\s*((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+\d{1,2}(?:,?\s*\d{4})?)/i) || [])[1]; if (md) parts.pickupDate = monthDate(md, base); }
      if (lane.fixed) {
        const fx = lane.fixed;
        if (fx.pickupDate) parts.pickupDate = fx.pickupDate; if (fx.deliveryDate) parts.deliveryDate = fx.deliveryDate;
        if (fx.weight) parts.weight = fx.weight;
        if (fx.length) parts.length = fx.length; if (fx.weight) parts._w = parts._w || String(fx.weight);
        if (fx.targetRate) parts.targetRate = fx.targetRate;
        block = [fx.eqText, fx.notes].filter(Boolean).join(' · ');
      }
      let note = [lane.preNote, extractNote(block, parts)].filter(Boolean).join(' - ');
      // "DELIVERY 11/5 BY 2PM OR 11/6 7AM": keep the delivery window for the carrier, and end drop hours at that time
      const dw = block.match(/\b(?:del(?:iver(?:y|ing)?)?|drop(?:\s*off)?|deliver)\b\s*:?\s*(?:on\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+((?:by|before|no later than|nlt|@|at)\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b[^.;·\n]{0,40})/i);
      let dropBy = '';
      if (dw) {
        note = note.replace(/(?:^|\s-\s)?\s*(?:by|before|no later than|nlt|@|at)\s+\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?\b[^.;·]{0,40}/i, ' ').replace(/^[\s\-–—|,:;.]+|[\s\-–—|,:;.]+$/g, '').trim();
        note = [`DEL ${dw[1]} ${dw[2].trim().replace(/\s+/g, ' ')}`, note].filter(Boolean).join(' - ');
        let h = Number(dw[3]) % 12 + (/p/i.test(dw[5]) ? 12 : 0); dropBy = `${pad(h)}:${dw[4] || '00'}`;
      }
      if (lane.quoteStyle && !lane.table) {
        const tw = clean.match(/total\s*weight\D{0,12}([\d,]+(?:\.\d+)?)/i) || clean.match(/\bweight\s*:?\s*([\d,]+(?:\.\d+)?)\s*(?:#|lbs?)?/i);
        if (tw) parts.weight = Math.round(Number(tw[1].replace(/,/g, '')));
        else { // "TOTAL OF 2660#" / "Total: 2,660 lbs" or, with no total, every piece's weight added up ("1 CRATE @ 72 X 54 X 22" / "576#" …)
          const tt = topPart.match(/\btotal(?:\s+(?:of|is|=|weight|wt))?\s*:?\s*\**\s*([\d,]{3,7})\s*\**\s*(?:#|lbs?\b|pounds)/i);
          const pcs = topPart.split('\n').map(x => x.trim().match(/^\**\s*([\d,]{2,6})\s*(?:#|lbs?\.?|pounds)\s*\**(?:\s+(?!.*\b(?:each|per|ea)\b)[^\d\n]{0,40})?$/i)).filter(Boolean).map(m => Number(m[1].replace(/,/g, '')));
          if (tt) parts.weight = Number(tt[1].replace(/,/g, ''));
          else if (pcs.length > 1 && (topPart.match(/\b\d+\s*(?:crates?|skids?|pallets?|pcs?|pieces?|boxes|bundles?)\b/gi) || []).length >= pcs.length) parts.weight = pcs.reduce((a, b) => a + b, 0);
        }
        // short note: the lines that matter to a carrier
        note = (sigLine > 0 ? lines.slice(0, sigLine) : lines).map(l => l.trim().replace(/^\*+|\*+$/g, "").trim()).filter((l, k, a) => a.indexOf(l) === k).filter(l => l.length < 130 && !/@/.test(l) && /(\b(?:partial|appointment|appt|no stake|stakebed|tarp(?:s|ed)?|must tarp|liftgate|forklift|crates?|hazmat|oversized?|over-?dimensional|permits?|escorts?|wide|tall|high|dims?|dimensions?|straps?|chains?|dunnage|coil racks?|twic|(?<![\w-])crane|side (?:un)?load|(?<![\w-])team(?!-)|\d+\s*(?:TLs?|FTLs?|truckloads?|loads))\b|\b\d{2,3}\s*["”'’]?\s*x\s*\d{2,3}\s*["”'’]?\s*x\s*\d{2,3}|pallets?:?$|\bctns?\b|cartons?|receiving hours|rec(?:eiving)? hrs|delivery hours)/i.test(l))
          .map(l => { const v = l.match(/\b(\d+)\s*(TLs?|FTLs?|truckloads?|loads)\b[^.\n]*?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*(?:-|–|to|thru|through)\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i); return v ? `${v[1]} ${/^l/i.test(v[2]) ? 'loads' : 'TLs'} ${v[3]}-${v[4]}` : l; }) // "9 TLs shipping between 11/18- 01/13/2027 ..." -> "9 TLs 11/18-01/13/2027"
          .map(l => l.replace(/^please quote (?:a|an)?\s*/i, '').replace(/\s*for:?\s*$/i, ''))
          // the ask itself ("Can you please provide me with rate for Flatbed with 8' Tarp") isn't a note: keep only the tarp size from it
          .map(l => { if (!/\b(?:can you|could you|please|provide|need)\b[^.]{0,40}\b(?:rates?|quotes?|pricing|price)\b/i.test(l)) return l; const tp = l.match(/\b(4|6|8)\s*(?:'|’|ft\.?|foot|feet)?\s*-?\s*tarps?\b/i); return tp ? `${tp[1]}' Tarps` : ''; })
          .filter(Boolean).join(' · ').slice(0, 160);
      }
      const allText = lane.laneText + ' ' + block;
      const warnings = [];
      { // freight longer than a 53' trailer ("Length – 60’"): say so on the bar and in the post's note
        // every way the freight's length gets written: "Longest – 60’", "Longest length – 65’ (last stop)", "60' max length",
        // "LL 48’ max length", "Length: 24 ft", "45' long", "30' bars" -> the longest one wins
        const src = lane.quoteStyle ? clean + (lane.terse && lane.src ? '\n' + lane.src : '') : block;
        const lens = [];
        const L1 = /\b(?:longest(?:\s*-?\s*(?:length|piece|pieces))?|length|max(?:imum)?\s*length|LL)\s*(?:is\s*)?[:\-–—]?\s*(\d{2,3})\s*(?:'|’|ft\b\.?|feet|foot)/gi;
        const L2 = /\b(\d{2,3})\s*(?:'|’|ft\.?|feet|foot)\s*(?:max(?:imum)?\s*)?(?:length|long|max\b|material|pieces?|bars?|beams?|stake)/gi;
        for (const re of [L1, L2]) { let x; while ((x = re.exec(src))) { const n = Number(x[1]); if (n >= 8 && n <= 99) lens.push(n); } }
        const lmN = lens.length ? Math.max(...lens) : 0;
        const lm = lmN ? [String(lmN), String(lmN)] : null;
        if (lmN && (lmN <= 53 || (profile && profile.longFreightOk))) parts.length = lmN;
        if (lm && Number(lm[1]) > 53) { if (!(profile && profile.longFreightOk)) warnings.push(`Freight is ${lm[1]}' long: may need a stretch / extendable trailer`); if (!new RegExp(lm[1] + "\\s*(?:'|’|ft)").test(note)) note = [note, `${lm[1]}' long`].filter(Boolean).join(' · '); }
      }
      // words this customer always wants in the post's description (Brown Strauss: "Legal Load")
      // ...and only for freight over 53' (Brown Strauss: "Legal Load" when the beams run past a 53' trailer)
      if (Number(parts.length) > 53) ((profile && profile.longNoteTags) || []).forEach(t => { if (!new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(note)) note = [note, t].filter(Boolean).join(' · '); });
      ((profile && profile.noteTags) || []).forEach(t => { if (!new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(note)) note = [note, t].filter(Boolean).join(' · '); });
      const toks = tokens(note);

      // ---- status: section heading above the lane, words on the lane itself, or a later email
      let status = 'available', statusWhy = '', section = '';
      for (let j = lane.line - 1; j >= 0; j--) {
        const hs = headingStatus(lines[j], profile);
        if (hs) { status = hs; section = lines[j].trim(); statusWhy = hs === 'covered' ? `under "${section}"` : ''; break; }
      }
      if (!section) { // remember the nearest short line above as a possible heading (for learning)
        for (let j = lane.line - 1; j >= 0 && j >= lane.line - 6; j--) { const t = lines[j].trim(); if (t && t.length < 40 && !LANE_RE.test(t) && !/\d{3,}/.test(t)) { section = t; break; } if (LANE_RE.test(lines[j])) break; }
      }
      const inl = (lines[lane.line] + ' ' + block + ' ' + (lane.preNote || '')).match(INLINE_COVERED);
      if (inl) { status = 'covered'; statusWhy = `says "${inl[0]}"`; }
      if (topCovered && status !== 'covered' && !(section && headingStatus(section, profile) === 'available' && lines.indexOf(section) > 0 && lines.findIndex(l => l.trim() === section) > lines.findIndex(l => INLINE_COVERED.test(l)))) { status = 'covered'; statusWhy = `email says "${topCovered}"`; }
      if (reply && lane.line > qIdx && (!reply.refs.length || reply.refs.includes(refM[1]))) { status = 'covered'; statusWhy = `reply says "${reply.words}"`; }
      // ---- equipment: locked customer > explicit in email > learned keywords > customer default
      const explicitEq = detectEquipment(lane.fixed && lane.fixed.detect ? lane.fixed.detect : block, S.equipment) || (/\b(?:48\s*\/\s*53|53)\s*(?:'|’|ft\.?|foot|feet)\s*(?:dry\s*)?(?:trailer|van)\b|\bdry\s*van\b/i.test(lane.fixed && lane.fixed.detect ? lane.fixed.detect : block) ? 'van' : null) || emailEquip;
      const explicitEq2 = explicitEq || (!lane.fixed && !lane.table ? detectEquipment(lines[lane.line] || '', S.equipment) : null); // "can you quote a reefer Lockbourne, OH to Maroa, IL": the trailer on the lane's own line
      let equipment = null, eqSource = '';
      if (profile && profile.lockEquipment && profile.equipment) {
        equipment = profile.equipment; eqSource = 'customer (locked)';
        if (explicitEq && explicitEq !== equipment) warnings.push(`Email mentions ${eqName(S, explicitEq)} but ${profile.name || 'customer'} is locked to ${eqName(S, equipment)}`);
      } else if (explicitEq2) { equipment = explicitEq2; eqSource = 'email'; }
      else if (!(profile && profile.noLearnEq) && learnedGuess(store, toks, 'equipment')) { equipment = learnedGuess(store, toks, 'equipment'); eqSource = 'learned'; } // Vallen: always its own trailer unless the bid names one
      else if (profile && profile.equipment) { equipment = profile.equipment; eqSource = 'customer'; }
      // no trailer named, but it needs tarps / chains / coil racks: that's open deck (flatbed; the Hotshot rule below picks Hotshot when it's under 12k lbs and 40')
      if (!equipment) {
        const od = detectOptions(allText.replace(/\b(?:no|without|w\/o|not)\s+(?:a\s+)?(?:tarps?|tarped|tarping|chains?|coil\s*racks?)\b|\b(?:tarps?|tarping)\s+(?:not\s+)?(?:needed|required)\s*:\s*no\b/gi, ' '), S.options).filter(o => ['tarps', 'chains', 'coilracks'].includes(o));
        if (od.length) { equipment = 'flatbed'; eqSource = `open deck: needs ${od.map(o => o === 'coilracks' ? 'coil racks' : o).join(' + ')}`; }
      }
      const eqDef = S.equipment.find(e => e.key === equipment);

      // ---- options
      const opts = new Set(detectOptions(allText.replace(/[\w]-team\b|\bteam(?=-)/gi, ' ').replace(/\b(?:no|without|w\/o|not)\s+(?:a\s+)?(?:tarps?|straps?|chains?|liftgate|team|hazmat)\b/gi, ' '), S.options));
      if (profile && profile.options) profile.options.forEach(o => opts.add(o));

      // ---- commodity
      // Lab Supply: "Pet Feed" unless the email names the goods ("ANIMAL BEDDING"); never a scrap of the notes ("AM (I CAN GET LATER...)")
      const named = profile && profile.commodityWords ? (clean.match(new RegExp('\\b(?:' + profile.commodityWords.join('|') + ')\\b', 'i')) || [])[0] : '';
      // commodity accuracy: the email's own words > the customer's set commodity > a learned guess. A customer with a set
      // commodity (Quad = Printed Materials) never gets a guess from another customer's freight ("Steel Products").
      const saidCom = detectCommodity(allText, S.commodityKw);
      const hasDefault = !!(profile && profile.defaultDatCommodity);
      const guessVal = v => COMMODITY_KW.some(c => c.val === v); // "Steel Products"/"Lumber"... = a keyword guess, never a customer's own commodity
      const tsCommodity = hasDefault ? (saidCom || (profile && profile.tsCommodity && !guessVal(profile.tsCommodity) ? profile.tsCommodity : '')) : ((profile && profile.tsCommodity) || saidCom || learnedGuess(store, toks, 'commodity') || '');
      const firstPart = ascii((lane.preNote && note.startsWith(lane.preNote + ' - ') ? note.slice(lane.preNote.length + 3) : note).split(/\s+[-–—|]\s+|\s*[;|]\s*/)[0] || '');
      let datCommodity = profile && profile.datCommodity;
      const comLbl = !datCommodity && lane.quoteStyle && (clean.match(/^\s*commodity\s*:\s*(.{3,80})$/im) || [])[1];
      if (comLbl) datCommodity = ascii(comLbl).replace(/\s+\d+\s*oz\b.*$/i, '').slice(0, 50).trim(); // "OFF Clean Feel Insect Repellent Spritz 6oz/8 US" -> without the pack size
      const fixedDat = !!datCommodity && datCommodity !== 'note:first'; // customer's own DAT commodity is used exactly as set
      if (!fixedDat) datCommodity = lane.bid ? '' : (profile && profile.commodityWords) ? (named ? titleCase(named.toLowerCase()) : '') : (goodsFrom(firstPart, note) || (hasDefault ? (saidCom || '') : tsCommodity)); // a bid's notes are instructions, not goods
      const usedDefault = !datCommodity && !!(profile && profile.defaultDatCommodity);
      if (usedDefault) datCommodity = profile.defaultDatCommodity; // Lab Supply "Pet Feed", Vallen "Industrial Supplies" unless the email says
      if (!fixedDat && !usedDefault && !(profile && profile.commodityWords)) { // lead with the material from the commodity ("Steel Products" -> "Steel Sheets on Skids")
        const mat = (tsCommodity || '').split(/[\s,]+/)[0];
        if (mat && mat.length > 2 && datCommodity && !new RegExp('\\b' + mat + '\\b', 'i').test(datCommodity)) datCommodity = `${mat} ${datCommodity}`;
      }

      // ---- dates
      // "TODAY 11AM- 2pm (LATEST)" / "FORT WORTH,TX – SALT LAKE CITY, UTAH   DELIVERY 12/4 8AM": the date after DELIVERY is the delivery, the day + hours on top are the pickup
      let delAppt = topPart.match(/\b(?:delivery|deliver(?:ing|s)?|del|drop(?:\s*off)?)\b\s*(?:date\s*)?:?\s*(?:(?:next|this)\s+week\s*,?\s*)?(?:on\s+)?(?:(?:mon|tue|wed|thu|fri|sat|sun)\w*\.?,?\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s*(?:@|at|by|appt\.?|-)?\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?)?/i);
      if (delAppt && !delAppt[2]) { // "Delivery Date: 12/9/25" with "Delivery Time: 10:00 AM" on its own line
        const dt = topPart.match(/\b(?:delivery|del|drop)\s*(?:time|appt|appointment)\s*:?\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/i);
        if (dt) { delAppt = Object.assign([], delAppt); delAppt[2] = dt[1]; delAppt[3] = dt[2]; delAppt[4] = dt[3]; delAppt[0] = delAppt[0] + ' ' + dt[0]; }
      }
      const puWinM = topPart.match(/^\s*\**\s*(?:(?:p\/?u|pick\s*-?\s*up|ready|load(?:ing)?)\s*:?\s*)?(today|tomorrow|tonight|(?:mon|tue|wed|thu|fri|sat|sun)\w*\.?,?\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*,?\s*(?:@|at|from|between)?\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?\s*(?:-|–|—|to|and)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/im);
      if (delAppt && !lane.table && !lane.fixed) {
        const dd = parseDate(delAppt[1], base);
        if (dd && !parts.deliveryDate) parts.deliveryDate = dd;
        if (dd && parts.pickupDate && isoDate(parts.pickupDate) === isoDate(dd) && topPart.split(delAppt[1]).length === 2 && !(puWinM && !/today|tomorrow|tonight/i.test(puWinM[1]) && isoDate(parseDate(puWinM[1].match(/\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/)[0], base)) === isoDate(dd))) parts.pickupDate = null; // that date was the delivery's
      }
      if (puWinM && !lane.table && !lane.fixed && !parts.pickupDate) {
        if (/today|tonight/i.test(puWinM[1])) parts.pickupDate = new Date(base);
        else if (/tomorrow/i.test(puWinM[1])) { const t = new Date(base); t.setDate(t.getDate() + 1); parts.pickupDate = t; }
        else parts.pickupDate = parseDate(puWinM[1].match(/\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/)[0], base);
      }
      if (!parts.pickupDate && !lane.headDate) { // "with loading tomorrow" / "picks up today" anywhere in the new message
        const rel = topPart.match(/\b(?:load(?:ing|s)?|pick(?:s|ing)?\s*-?\s*up|ship(?:s|ping)?|ready)\b[^.\n]{0,25}?\b(today|tomorrow)\b|\b(today|tomorrow)\b[^.\n]{0,15}\b(?:load(?:ing)?|pick\s*-?\s*up|ship(?:ping)?)\b/i);
        if (rel) { const t = new Date(base); if (/tomorrow/i.test(rel[1] || rel[2])) t.setDate(t.getDate() + 1); parts.pickupDate = t; }
      }
      let pickup = parts.pickupDate || lane.headDate || (S.pickupMode === 'nextBusinessDay' ? addBusinessDays(base, 1) : addBusinessDays(base, 0));
      // "Needs 1 day notice" / "1 day appointment" / "24 hr notice": the earliest pickup is the next business day
      // "Needs 2–3-day notice for pickup" / "48 hr notice": at least that many business days out (the smaller number of a range)
      { const W = { one: 1, two: 2, three: 3, four: 4, five: 5 };
        const nm = [lane.preNote, note, block].join(' ').match(/\b(\d{1,2}|one|two|three|four|five)(?:\s*(?:-|–|—|to|or)\s*(?:\d{1,2}|one|two|three|four|five))?\s*-?\s*(?:business\s+|working\s+)?(day|hr|hour)s?\s*-?\s*(?:advance\s+|prior\s+)?(?:notice|appointment|appt|lead)/i);
        if (nm) {
          const n = W[nm[1].toLowerCase()] || Number(nm[1]);
          const days = /^h/i.test(nm[2]) ? Math.max(1, Math.ceil(n / 24)) : n;
          if (days >= 1 && days <= 10) { const nb = addBusinessDays(base, days); if (pickup < nb) pickup = nb; }
        } }
      // "Next week for appointments" / "picks up next week": not before next Monday
      if (!parts.pickupDate && !lane.headDate && /\bnext\s+week\b/i.test([lane.preNote, note].join(' '))) {
        const nm = new Date(base.getFullYear(), base.getMonth(), base.getDate()); nm.setDate(nm.getDate() + ((8 - nm.getDay()) % 7 || 7));
        if (pickup < nm) pickup = nm;
      }
      // pickup notice / appointment timing is for you, not for carriers: keep it off DAT and Truckstop
      const infoNote = note; note = stripInfoNote(note);
      const transit = (profile && profile.transitDays != null) ? profile.transitDays : S.transitDays;
      { const today0 = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        if (pickup < today0) { const was = pickup; pickup = addBusinessDays(today0, 0); warnings.push(`Pickup ${was.getMonth() + 1}/${was.getDate()} has passed: using ${pickup.getMonth() + 1}/${pickup.getDate()}`); if (parts.deliveryDate && parts.deliveryDate < pickup) parts.deliveryDate = null; } }
      if (parts.deliveryDate && parts.deliveryDate < pickup) parts.deliveryDate = null; // a delivery before the pickup is a misread
      if (!parts.deliveryDate) { const md = (block.match(/\bdeliver\w*\s+(?:on\s+|by\s+|before\s+)?(?:\w+,?\s+)?((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+\d{1,2}(?:st|nd|rd|th)?)/i) || [])[1]; const d = md && monthDate(md, base); if (d && d >= pickup) parts.deliveryDate = d; }
      let delivery = parts.deliveryDate || addBusinessDays(pickup, transit);
      if (!parts.deliveryDate && /\bsame[- ]day (?:delivery|deliver|drop)\b|\bdeliver(?:s|ed|y)? (?:the )?same day\b/i.test(lane.quoteStyle ? topPart : block)) delivery = pickup; // "Same day delivery appointment available"

      // ---- rate
      // posted rate: Premium Steel (and any customer with its own $ offset) = target - $; everyone else keeps a 12% margin
      const pctOff = Number(S.postMarginPct) > 0 ? Number(S.postMarginPct) : 12;
      const flatOff = profile && profile.rateOffset != null && Number(profile.rateOffset) > 0; // an offset of $0 or less would post at/over the customer's rate: use the normal margin
      const offset = flatOff ? profile.rateOffset : (parts.targetRate ? Math.round(parts.targetRate * pctOff / 100) : 0);
      const rate = parts.targetRate ? Math.max(0, flatOff ? parts.targetRate - offset : Math.round(parts.targetRate * (1 - pctOff / 100) / 25) * 25) : null;

      const load = {
        id: 'L' + Date.now().toString(36) + idx,
        ref: refM[1] || '',
        origin: lane.origin, dest: lane.dest,
        pickupDate: isoDate(pickup), deliveryDate: isoDate(delivery),
        equipment, eqSource,
        length: parts.length || (profile && profile.length) || (eqDef && eqDef.length) || '',
        weight: parts.weight || emailWeight || (profile && profile.defaultWeight) || '',
        label: lane.label || '', rawLine: (lines[lane.line] || '').trim(), group: lane.headDate ? isoDate(lane.headDate) : '',
        targetRate: parts.targetRate || null, rate, rateOffset: offset,
        options: [...opts],
        note,
        tsCommodity, datCommodity, comFixed: !!fixedDat,
        ts: Object.assign({}, S.ts, profile && profile.ts, dropBy ? { dropEnd: dropBy } : {}),
        dat: Object.assign({}, S.dat, profile && profile.dat, dropBy ? { dropHours: `${(((profile && profile.dat) || S.dat).dropHours || '07:00-15:00').split('-')[0] < dropBy ? (((profile && profile.dat) || S.dat).dropHours || '07:00').split('-')[0] : '00:00'}-${dropBy}` } : {}, { comments: [datStopsText(lane.stops), ascii(note).replace(/\s+-\s+/g, ' ')].filter(Boolean).join('\n') }),
        stops: lane.stops || null,
        contactBy: (profile && profile.contactBy) || '',    // 'email' = only your email on the post (no phone)
        special: note, infoNote: infoNote !== note ? infoNote : '',
        sender: sender || {}, profileMatch: match,
        lengthFromEmail: !!parts.length, partial: /\bpartial\b/i.test(lane.quoteStyle ? clean : allText),
        status, statusWhy, section, quoteRequest: !!(isQuoteReq || lane.quoteStyle), fromOurQuote: !!lane.ourQuote,
        warnings
      };
      const mm = (lane.quoteStyle ? clean : allText).match(/(?:trip\s*miles|miles|distance|mileage)\s*:?\s*([\d,]{2,5})|\b([\d,]{2,5})\s*(?:mi|miles)\b/i);
      if (mm && !lane.table) load.miles = Number((mm[1] || mm[2]).replace(/,/g, ''));
      if (lane.fixed && lane.fixed.miles) load.miles = lane.fixed.miles;
      if (lane.warn) load.warnings.push(lane.warn);
      // a mistyped state: "HOOKSETT, NJ 03106" (03106 is Hooksett, NH). The ZIP decides when its town matches (or the written state has no such town)
      { const seenFix = new Set();
        const fixSt = loc => { if (!loc || !/^\d{5}$/.test(loc.zip || '') || !loc.state) return; const z = zipLoc(loc.zip); if (!z || !z.state || z.state === loc.state) return;
          const sameTown = z.city && String(z.city).toLowerCase().replace(/[^a-z]/g, '') === String(loc.city || '').toLowerCase().replace(/[^a-z]/g, '');
          if (!sameTown && stateCityLoose(loc.city, loc.state)) { // a real town in the state they wrote: the ZIP is the typo ("Toledo, OH 46312"): drop it, the boards place the town by name
            const k0 = `${loc.city}|${loc.state}|z`; if (!seenFix.has(k0)) { seenFix.add(k0); load.warnings.push(`${titleCase(loc.city)}, ${loc.state}: ZIP ${loc.zip} is in ${z.state}, so SPOTR left the ZIP off`); }
            loc.zip = ''; return; }
          const k = `${loc.city}|${loc.state}`; if (!seenFix.has(k)) { seenFix.add(k); load.warnings.push(`${titleCase(loc.city)}, ${loc.state} ${loc.zip}: that ZIP is in ${z.state}, so SPOTR used ${titleCase(loc.city)}, ${z.state}`); }
          loc.state = z.state; };
        // shorthand towns ("Phx, AZ", "SLC", "KCK"): the boards need the real name
        const ABBR = CITY_ABBR;
        const unAbbr = loc => { if (!loc || !loc.city) return; const a = ABBR[String(loc.city).toLowerCase().trim()]; if (!a) return; if (a[1] && loc.state && loc.state !== a[1]) return; if (!a[1] && !loc.state) return; loc.city = a[0]; if (!loc.state) loc.state = a[1]; };
        [load.origin, load.dest, ...((load.stops && load.stops.picks) || []), ...((load.stops && load.stops.drops) || [])].forEach(unAbbr);
        [load.origin, load.dest, ...((load.stops && load.stops.picks) || []), ...((load.stops && load.stops.drops) || [])].forEach(fixSt);
        if (load.stops) load.dat = Object.assign({}, load.dat, { comments: String(load.dat.comments || '').replace(/^((?:\d+ PU \d+ DEL)\n)[\s\S]*?(?=\n(?!PU |DEL )|$)/, () => datStopsText(load.stops)) }); }
      if (lane.coverLoads && load.targetRate) load.quoteRequest = false; // Sigma: loads with dates and their rate: Spot Post, not a quote
      if (lane.picTable && load.targetRate) load.quoteRequest = false; // Daniel's load list with his prices: loads to cover (Spot Post all), not quotes to send back
      if (lane.fixed && lane.fixed.tripId) { load.tripId = lane.fixed.tripId; load.loadId = lane.fixed.loadId || load.ref; if (!lane.fromBook) { load.bookRow = true; load.quoteRequest = false; }
        // DAT comments: every stop, then the Special Needs ("Pallet Jack (9), Driver Assist (3)"), then the drop count
        const sn = String(lane.fixed.special || '').replace(/\s*,\s*/g, ', ').trim(), nd = lane.stops && lane.stops.drops ? lane.stops.drops.length : 0;
        const team = /team/i.test(lane.fixed.notes || '') ? 'Team needed' : '';
        load.dat = Object.assign({}, load.dat, { comments: [datStopsText(lane.stops), ascii(sn), nd > 1 ? `${nd} drops` : '', team].filter(Boolean).join('\n') });
        load.note = load.special = [sn, nd > 1 ? `${nd} drops` : '', team].filter(Boolean).join(' · ');
      } // a Spot Quote list: loads to spot post (no rate lookups for all of them)
      load.key = loadKey(sender, load);
      if (lane.table && !load.ref) { keyCount[load.key] = (keyCount[load.key] || 0) + 1; if (keyCount[load.key] > 1) load.key += '|' + keyCount[load.key]; }
      // covered in another email you've already seen (e.g. Steve's "Covered" follow-up)
      const cv = store.covered && (store.covered[load.key] || (load.ref && store.covered[((sender && sender.email) || '').toLowerCase() + '|#' + load.ref]));
      if (load.status === 'available' && cv && !cv.reopened && Date.now() - cv.at < 10 * 864e5) { load.status = 'covered'; load.statusWhy = 'marked covered in a later email'; }
      // you already posted it and now it's covered -> remind to take it down
      if (load.status === 'covered') {
        const se = ((sender && sender.email) || '').toLowerCase(), cty = x => String(x && x.city || '').toLowerCase().replace(/[^a-z]/g, '');
        const h = (store.history || []).find(x => x.key === load.key && Date.now() - new Date(x.at) < 10 * 864e5)
          // the same load under a mistyped load # (Steve listed #303, covered "#305"): same sender, lane and weight
          || (store.history || []).find(x => !x.twin && (x.senderEmail || '') === se && Date.now() - new Date(x.at) < 10 * 864e5 && x.load && postLocs(x).o && cty(postLocs(x).o) === cty(load.origin) && cty(postLocs(x).d) === cty(load.dest) &&
            (!x.load.weight || !load.weight || Math.abs(Number(x.load.weight) - Number(load.weight)) <= Number(load.weight) * 0.02) && !(store.history || []).some(y => y.ref && load.ref && String(y.ref) === String(load.ref) && (y.senderEmail || '') === se));
        if (h) { load.postedAt = h.at; load.postedKey = h.key; }
      }
      if (lane.fixed && lane.fixed.puWin && lane.fixed.puWin[0]) { // the bid's own pickup / delivery windows
        const [p1, p2] = lane.fixed.puWin, [d1, d2] = lane.fixed.delWin;
        load.ts = Object.assign({}, load.ts, { pickupStart: p1, pickupEnd: p2 || p1 }, d1 ? { dropStart: d1, dropEnd: d2 || d1 } : {});
        load.dat = Object.assign({}, load.dat, { pickupHours: `${p1}-${p2 || p1}` }, d1 ? { dropHours: `${d1}-${d2 || d1}` } : {});
        if (lane.fixed.partial) load.partial = true;
      }
      if (lane.bid) {
        load.label = load.label || titleCase(lane.bid.account.replace(/\s*-\s*USA$/i, '').replace(/^(\w+)\s*-\s*CANADA\s*-\s*(?:USA TO CANADA|INTRA CANADA)/i, '$1 Canada')).slice(0, 24);
        if (/\bhazard/i.test(lane.bid.services.join(' ')) && !load.options.includes('hazmat')) load.options.push('hazmat');
        // Vallen: no hot shots (receiver needs dock height) -> flatbed
        if (profile && profile.noHotshot && load.equipment === 'hotshot') { load.equipment = 'flatbed'; load.length = lane.fixed.length || 48; load.warnings.push('Hot shot asked, but Vallen loads skip hot shots (not dock high): using Flatbed'); }
        if (/\bsprinter\b/i.test(lane.fixed.detect)) { load.partial = true; load.small = true; if (!lane.fixed.length) load.length = 10; if (!/sprinter/i.test(load.note)) { load.note = load.special = ['Sprinter Van OK', load.note].filter(Boolean).join(' · '); load.dat.comments = ['Sprinter Van OK', load.dat.comments].filter(Boolean).join('\n'); } }
      }
      if (profile && profile.smallVan && lane.quoteStyle) { // CSS: 1 pallet, 258 lbs -> sprinter van size
        const pal = Number(((lane.quoteStyle ? clean : allText).match(/\b(\d{1,2})\s*(?:pallets?|plts?|skids?)\b/i) || [])[1]) || 0;
        if (load.weight && load.weight <= 3500 && pal && pal <= 2) {
          load.partial = true; load.length = load.lengthFromEmail ? load.length : 10; load.small = true;
          const tag = 'Sprinter Van OK';
          load.note = load.special = [tag, load.note].filter(Boolean).join(' · ');
          load.dat.comments = [tag, load.dat.comments].filter(Boolean).join('\n');
        }
      }
      if (lane.stops && lane.stops.drops.some(d => d.note)) { // Truckstop: every stop with its weight / footage in Special Information too
        const list = lane.stops.drops.map((d, k) => `${k + 1} ${d.city}`).join(', ');
        load.note = load.special = [`${lane.stops.drops.length} drops: ${list}`, load.note].filter(Boolean).join(' - ');
      }
      { const ra = topPart.match(/\bready\s+(?:after|at|by|from)\s+(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?/i); // "Ready after 11 today": pickup window starts then
        if (ra) { let h = Number(ra[1]) % 12 + (/p/i.test(ra[3] || '') || (!ra[3] && Number(ra[1]) < 6) ? 12 : 0); const hh = `${pad(h)}:${ra[2] || '00'}`;
          if (h >= 5 && h <= 20) { load.ts = Object.assign({}, load.ts, { pickupStart: hh, pickupEnd: load.ts && load.ts.pickupEnd > hh ? load.ts.pickupEnd : `${pad(Math.min(23, h + 4))}:00` }); load.dat = Object.assign({}, load.dat, { pickupHours: `${hh}-${(load.dat.pickupHours || '').split('-')[1] > hh ? load.dat.pickupHours.split('-')[1] : pad(Math.min(23, h + 4)) + ':00'}` }); } } }
      { // the customer's own hours: "TODAY 11AM- 2pm" = pickup 11:00-14:00, "DELIVERY 12/4 8AM" = a delivery appointment at 08:00
        const h24 = (h, m, ap, other) => { let n = Number(h) % 12; if (/p/i.test(ap || '') || (!ap && /p/i.test(other || '') && Number(h) < 12 && Number(h) !== 11)) n += 12; else if (!ap && !other && Number(h) < 6) n += 12; return `${pad(n)}:${m || '00'}`; };
        if (puWinM && !lane.table && !lane.fixed) {
          const a = h24(puWinM[2], puWinM[3], puWinM[4], puWinM[7]), b = h24(puWinM[5], puWinM[6], puWinM[7]);
          if (a < b) { load.ts = Object.assign({}, load.ts, { pickupStart: a, pickupEnd: b }); load.dat = Object.assign({}, load.dat, { pickupHours: `${a}-${b}` }); }
        }
        if (delAppt && delAppt[2] && !lane.table && !lane.fixed && !/\b(?:by|before|nlt)\b/i.test(delAppt[0])) { // "by 2pm" keeps its window (handled above)
          const t = h24(delAppt[2], delAppt[3], delAppt[4]);
          load.ts = Object.assign({}, load.ts, { dropStart: t, dropEnd: t }); load.dat = Object.assign({}, load.dat, { dropHours: `${t}-${t}` });
          const tag = `DEL ${delAppt[1].replace(/\/\d{2,4}$/, '')} ${Number(delAppt[2])}${delAppt[3] ? ':' + delAppt[3] : ''}${delAppt[4].toUpperCase()}M`;
          if (!/\bDEL\b/.test(load.note || '')) load.note = load.special = [tag, load.note].filter(Boolean).join(' - ');
        }
      }
      { // Freightview: "Pick up: Adairsville, GA 30103 / Opens at: 3:00 PM | Closes at: 5:00 PM", same for "Deliver at:"
        const t24 = (h, m, ap) => `${pad(Number(h) % 12 + (/p/i.test(ap) ? 12 : 0))}:${m || '00'}`;
        const win = re => { const m = topPart.match(re); return m ? [t24(m[1], m[2], m[3]), t24(m[4], m[5], m[6])] : null; };
        const T = '(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\.?';
        const pw = win(new RegExp('^\\s*pick\\s*-?\\s*up(?:\\s+at)?\\s*:[^\\n]*\\n\\s*opens\\s+at\\s*:\\s*' + T + '[^\\n]*?closes\\s+at\\s*:\\s*' + T, 'im'));
        const dw = win(new RegExp('^\\s*deliver(?:y)?(?:\\s+at)?\\s*:[^\\n]*\\n\\s*opens\\s+at\\s*:\\s*' + T + '[^\\n]*?closes\\s+at\\s*:\\s*' + T, 'im'));
        if (pw && pw[0] < pw[1] && !lane.fixed) { load.ts = Object.assign({}, load.ts, { pickupStart: pw[0], pickupEnd: pw[1] }); load.dat = Object.assign({}, load.dat, { pickupHours: `${pw[0]}-${pw[1]}` }); }
        if (dw && dw[0] < dw[1] && !lane.fixed) { load.ts = Object.assign({}, load.ts, { dropStart: dw[0], dropEnd: dw[1] }); load.dat = Object.assign({}, load.dat, { dropHours: `${dw[0]}-${dw[1]}` }); }
        const fv = topPart.match(/^\s*(.{2,40}?)\s+uses\s+freightview\b/im); // the shipper behind the Freightview email
        if (fv && !load.label) load.label = fv[1].trim().slice(0, 24);
      }
      { // "Product: COCONUT FATTY ACID (C101) - KOSHER" is the commodity; "HazMat?: No" / "Kosher?: YES" form lines aren't carrier notes
        const pr = topPart.match(/^\s*(?:product|commodity|material|hauling)\s*:\s*\n?\s*([^\n]{3,60})$/im);
        if (pr && (!load.datCommodity || load.datCommodity === (profile && profile.tsCommodity) || load.datCommodity === (profile && profile.defaultDatCommodity))) {
          const c = pr[1].replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
          if (c) load.datCommodity = titleCase(c.toLowerCase());
        }
        const junk = x => /^\s*(?:haz\s*mat|hazardous|kosher)\s*\??\s*:\s*(?:no|n|none)?\s*$/i.test(x) || /^\s*haz\s*mat\s*\??\s*:\s*no\b/i.test(x);
        const clean = t => String(t || '').split(/\s+-\s+|\s*·\s*|\n/).filter(x => x && !junk(x)).join(' - ');
        if (/haz\s*mat\s*\??\s*:\s*no/i.test(load.note || '')) { load.note = load.special = clean(load.note); if (load.dat) load.dat = Object.assign({}, load.dat, { comments: String(load.dat.comments || '').split('\n').filter(x => !junk(x)).join('\n') }); }
      }
      if (load.equipment === 'tanker' && !ED.cowork) { // every tanker post (Collin, 12/8): the heat + kosher requirement goes out with it
        const TANK = 'Temperature required to be atleast 110-120°F for unloading with INTRANSIT HEAT. THIS IS A KOSHER LOAD AND MUST BE A KOSHER CERTIFIED TRUCK';
        if (!/KOSHER CERTIFIED TRUCK/i.test(load.note || '')) load.note = load.special = [TANK, load.note].filter(Boolean).join(' - ');
        if (load.dat && !/KOSHER CERTIFIED TRUCK/i.test(load.dat.comments || '')) load.dat = Object.assign({}, load.dat, { comments: [TANK, load.dat.comments].filter(Boolean).join('\n') });
      }
      if (lane.picTable) { load.options = [...new Set(lane.fixed.options || [])]; load.datCommodity = (profile && profile.defaultDatCommodity) || ''; if (!load.label && profile && profile.name) load.label = profile.name; }
      if (profile && profile.noPostRate && load.rate != null) { load.rate = null; load.noPostRate = true; } // Quad: post without a rate (the target is only for you)
      if (/\bblind\s+(?:shipment|load|bol|pickup|pick\s*up|delivery)?/i.test(lines[lane.line] || '') && !/\bblind\b/i.test(load.note || '')) { // "A blind shipment from Lake Odessa…"
        load.note = load.special = ['Blind shipment', load.note].filter(Boolean).join(' · ');
        load.dat = Object.assign({}, load.dat, { comments: ['Blind shipment', load.dat && load.dat.comments].filter(Boolean).join('\n') });
      }
      if (lane.smart) smartTidy(load, clean, parts, base, S);
      load._line = lane.line;
      load._terse = !!lane.terse;
      const custPartial = !!(profile && profile.partialUnder && load.weight && load.weight < profile.partialUnder); // RFP Lumber: light loads are partials, multi-stop ones too
      if (custPartial) load.partial = true;
      if (load.partial && profile && profile.partialLength && (!load.lengthFromEmail || lane.stopLens)) { const lens = lane.stops && lane.stops.drops ? lane.stopLens || [] : []; // RFP Lumber partials post at 20' unless he gives the space ("10'" per stop: their total)
        load.length = lens.length && lens.every(Boolean) ? lens.reduce((a, b) => a + b, 0) : Math.max(profile.partialLength, lane.deckFeet || 0); }
      if (load.partial && profile && profile.partialAlsoAs && profile.partialAlsoAs.length) load.alsoEquipment = profile.partialAlsoAs.filter(e => e !== load.equipment); // RFP Lumber: also post the partial as a Hotshot
      // pieces with sizes on an open-deck load: post the linear feet they take up as the length (Truckstop + DAT)
      const OPEN_DECK = ['flatbed', 'stepdeck', 'flatstep', 'hotshot'];
      const lin = !load.lengthFromEmail && !(lane.fixed && lane.fixed.length) && !lane.multiDrop ? linearFeet(lanes.length === 1 ? topPart : blockLines.join('\n')) : null;
      if (lin && lane.deckFeet == null && OPEN_DECK.includes(load.equipment)) lane.deckFeet = lin.feet;
      if (lane.dimsFeet && lane.deckFeet == null) lane.deckFeet = lane.dimsFeet; // a load list's "Load Size 11 x 7 x 8" column
      // open deck up to 12,000 lbs that fits in 40': that's a Hotshot (quote and post), like the NewTechWood quotes
      { const OPEN = ['flatbed', 'stepdeck', 'flatstep', 'hotshot'], maxW = S.hotshotMaxWeight != null ? S.hotshotMaxWeight : 12000;
        const locked = profile && profile.lockEquipment && profile.equipment && profile.equipment !== 'hotshot';
        if (maxW && OPEN.includes(load.equipment) && load.equipment !== 'hotshot' && load.weight && load.weight <= maxW && !locked && !(profile && profile.noHotshot) && !lane.noHot && !explicitEqWasNotHot(explicitEq) && !(explicitEq === 'flatbed' && /\bdedicated\b|\bflat\s*bed\s+only\b|\bonly\s+flat\s*beds?\b|\bno\s+hot\s*shots?\b|\b(?:48|53)\s*(?:ft|')/i.test(clean)) && S.equipment.some(e => e.key === 'hotshot')) { // "DEDICATED FLATBED" stays a flatbed however light
          const need = lane.deckFeet != null ? lane.deckFeet : (load.lengthFromEmail ? Number(load.length) || null : null);
          if (need == null || need < 40) {
            load.equipment = 'hotshot'; load.eqSource = 'hotshot: under 12k lbs, fits 40\'';
            if ((lane.multiDrop && !custPartial) || !load.partial) { load.length = 40; load.partial = false; } // a multi-stop or full hotshot: the whole 40' deck (not RFP's partials)
            load.alsoEquipment = (load.alsoEquipment || []).filter(e => e !== 'hotshot');
          }
        } }
      if (lin && OPEN_DECK.includes(load.equipment)) {
        load.length = lin.feet; load.lengthFromDims = true;
        // takes part of the deck -> a partial, unless the email wants the whole truck ("DEDICATED FLATBED"); NewTechWood's partial price only follows their own "PARTIAL" ask
        if (lin.feet < (load.equipment === 'hotshot' ? 40 : 48) && !/\bdedicated\b|\bfull\s+(?:truck|load|flatbed|hotshot)\b|\bexclusive\s+use\b/i.test(lane.quoteStyle ? clean : allText) && !(profile && profile.blendQuote)) load.partial = true;
      }
      if (lane.dimsFeet && !lin) { // the load list's own size: that much deck (a partial when it doesn't fill the trailer)
        load.length = lane.dimsFeet; load.lengthFromDims = true;
        const deck = load.equipment === 'hotshot' ? 40 : (S.equipment.find(e => e.key === load.equipment) || {}).length || 48;
        if (lane.dimsFeet < deck) load.partial = true;
      }
      // a hotshot deck is 40' max: anything longer goes on a flatbed (48', or the freight's own length up to 53')
      if (load.equipment === 'hotshot' && Number(load.length) > 40) {
        load.equipment = 'flatbed'; load.eqSource = 'over 40\' (hotshot max): flatbed';
        if (!load.lengthFromEmail && !load.lengthFromDims) load.length = 48;
        load.warnings.push(`${load.length}' won't fit a 40' hotshot: posting as Flatbed`);
      }
      if (!load.equipment && profile && profile.equipment) { load.equipment = profile.equipment; load.eqSource = 'customer'; } // never "Trailer?" for a customer with a usual trailer
      { const ts = (lane.quoteStyle ? clean : allText).match(/\b(4|6|8)\s*(?:'|’|ft\.?|foot|feet)?\s*(?:-\s*)?tarps?\b/i); if (ts && load.options.includes('tarps')) load.tarpSize = ts[1]; } // "Flatbed with 8' Tarp"
      load._eqExplicit = !!explicitEq;
      // NewTechWood "CHEAPEST WAY POSSIBLE" = a sprinter van: keep what the sprinter email needs (pallets, sizes, handling)
      load.sprinterAsk = /\bcheapest\s+way(?:\s+possible)?\b/i.test(clean);
      if (load.sprinterAsk) {
        // "1x Pallet: (MUST BE TARPED)" / "1 Pallet:" / "2 @ 48x40x50" / "Pallet: 96x38x12", the size on the same line or a line or two below
        const D3 = '(\\d{1,3}(?:\\.\\d+)?\\s*["”″]?\\s*[xX×*]\\s*\\d{1,3}(?:\\.\\d+)?\\s*["”″]?\\s*[xX×*]\\s*\\d{1,3}(?:\\.\\d+)?)';
        const dimsOf = s => s.replace(/["”″\s]/g, '').replace(/[X×*]/g, 'x');
        const groups = []; const reG = new RegExp('(?:^|[^\\d.])(\\d{1,3})\\s*[xX]?\\s*(pallets?|crates?|skids?|bundles?|boxes?|pcs?|pieces?)\\b\\s*:?[^\\n\\d]{0,80}(?:\\n[^\\S\\n]*){0,3}' + D3, 'gi'); let mg;
        while ((mg = reG.exec(clean))) groups.push({ n: Number(mg[1]) || 1, kind: mg[2].toLowerCase().replace(/^pcs?$|^pieces?$/, 'piece').replace(/s$/, ''), dims: dimsOf(mg[3]) });
        if (!groups.length) { // no count by the size: every size in the email, one each (or the "N pallets" count when there's a single size)
          const all = [...clean.matchAll(new RegExp(D3, 'g'))].map(m => dimsOf(m[1])).filter(x => { const [a, b] = x.split('x').map(Number); return a >= 12 && b >= 6; });
          const cnt = clean.match(/\b(\d{1,3})\s*[xX]?\s*(pallets?|crates?|skids?|bundles?|boxes?)\b/i);
          const kind = cnt ? cnt[2].toLowerCase().replace(/s$/, '') : 'pallet';
          if (all.length === 1) groups.push({ n: cnt ? Number(cnt[1]) || 1 : 1, kind, dims: all[0] });
          else all.forEach(x => groups.push({ n: 1, kind, dims: x }));
        }
        load.pieces = groups;
        const h = [];
        h.push('EDGE PROTECTORS REQUIRED'); // always, on every sprinter email (Collin), whether the customer says it or not
        if (/\btarp(?:ed|s)?\b/i.test(clean) && !/\bno\s+tarps?\b/i.test(clean)) h.push('MUST BE TARPED');
        load.handling = h;
      }
      load.eqAsked = explicitEq || ''; // the trailer the email itself names ("DEDICATED FLATBED" -> flatbed); quotes price only that trailer
      load._dateExplicit = !!(parts.pickupDate || lane.headDate);
      load.missing = ['equipment', 'weight'].filter(k => !load[k]);
      if (!load.length) load.missing.push('length');
      applyFixes(store, profile, load);
      if (load.autoFixed) { load.key = loadKey(sender, load); load.missing = ['equipment', 'weight'].filter(k => !load[k]); if (!load.length) load.missing.push('length'); }
      return load;
    }).filter(gate).filter(l => l.status === 'covered' || !chatReply).filter((l, i, all) => !(l.fromOurQuote && all.some(o => !o.fromOurQuote && o.origin.city.toLowerCase() === l.origin.city.toLowerCase() && o.dest.city.toLowerCase() === l.dest.city.toLowerCase()))); // our own quote lines, when the customer's request is in the thread too
  }
  // dry van loads are posted on DAT only, never Truckstop
  function vanNoTs(load) { return !!load && ['van', 'boxtruck'].includes(load.equipment); } // dry vans and straight box trucks post on DAT only (never Truckstop)
  function eqName(S, key) { const e = S.equipment.find(x => x.key === key); return e ? e.name : key; }

  // ---------- storage ----------
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  function deepMerge(a, b) {
    if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
    const o = Object.assign({}, a);
    for (const k of Object.keys(b || {})) o[k] = (k in a) && typeof a[k] === 'object' && !Array.isArray(a[k]) && a[k] ? deepMerge(a[k], b[k]) : b[k];
    return o;
  }
  async function getAll() {
    const raw = hasChrome ? await chrome.storage.local.get(['settings', 'profiles', 'keywords', 'history', 'covered', 'quotes', 'fixes', 'quadBook']) : {};
    return {
      quadBook: raw.quadBook || {},
      settings: (() => {
        const s0 = deepMerge(DEFAULT_SETTINGS, raw.settings || {});
        const rq = (raw.settings && raw.settings.quote) || {};
        if (!(rq.marginV >= 2)) { s0.quote.margin = 12; s0.quote.marginType = 'percent'; s0.quote.marginV = 2; } // old default was +$200 flat
        if (!((raw.settings || {}).siteResetV >= 1)) { // undo a page saved with the old "Set this page as the post page" button: SPOTR posts in the background now
          ['dat', 'truckstop'].forEach(k => { const d = DEFAULT_SETTINGS.sites[k], c = s0.sites[k]; if (c && d && c.urlLocked) { c.url = d.url; c.preSteps = d.preSteps; c.urlLocked = false; } });
          s0.siteResetV = 1;
        }
        if (!((raw.settings || {}).reviewV >= 1)) { s0.reviewUnknownSenders = false; s0.reviewV = 1; } // Spot Post is one click for every sender (the review panel only opens when a load is missing its trailer, weight or length)
        EQUIPMENT.forEach(e => { if (Array.isArray(s0.equipment) && !s0.equipment.some(x => x.key === e.key)) s0.equipment.push(Object.assign({}, e)); }); // trailers added in a new version (Tanker) show up for everyone
        if (!s0.myDomain && s0.me && /@/.test(s0.me.email || '')) s0.myDomain = s0.me.email.split('@')[1].toLowerCase(); // your own emails = your email's domain
        if (!ED.cowork && !((raw.settings || {}).postAsV >= 2)) { s0.tsPostAsUserId = 'cf957c99-a269-71d0-8141-ac051acdf3d7'; s0.postAsV = 2; } // Truckstop posts go out as Collin Morrow now (not Christopher Taber)
        return s0;
      })(),
      profiles: (() => {
        const p = raw.profiles ? Object.assign({}, raw.profiles) : {};
        const removed = (raw.settings && raw.settings.removedSeeds) || [];
        for (const [k, v] of Object.entries(SEED_PROFILES)) {
          if (!p[k] && !removed.includes(k)) p[k] = JSON.parse(JSON.stringify(v));
          else if (p[k]) {
            const upgrade = (v.seedVer || 1) > (p[k].seedVer || 1); // a newer built-in setup for this customer replaces the old one
            const mine = p[k].userSet || {};                                // ...except what you corrected yourself
            for (const [f, x] of Object.entries(v)) if (p[k][f] === undefined || (upgrade && !mine[f] && !['posts', 'quoteMargin', 'name', 'fixes', 'userSet'].includes(f))) p[k][f] = JSON.parse(JSON.stringify(x));
            (v.force || []).forEach(f => { p[k][f] = JSON.parse(JSON.stringify(v[f])); }); // set in stone for this customer
            // repair (1.40.7): a margin learned from a 70% partial quote was taken off the full price (-$700 or so), then the 70% again
            if (v.noLearnEq && !p[k].vanFix1) { delete p[k].length; p[k].fixes = (p[k].fixes || []).filter(r => r.field !== 'equipment' && r.field !== 'length'); p[k].vanFix1 = true; } // Vallen: back to its 53' dry van (1.40.8)
            if (v.partialHotshotPct && !p[k].marginFix1) { if (p[k].quoteMargin != null && p[k].quoteMargin < 0) delete p[k].quoteMargin; p[k].marginFix1 = true; }
          }
          // a person's own profile made by an older SPOTR (e.g. christy@labsupplytx.com) would hide the company setup: fold it in
          if (k.startsWith('@') && p[k]) for (const [e, q] of Object.entries(p)) {
            if (e !== k && !SEED_PROFILES[e] && !q.manual && e.endsWith(k) && !q.ignore) { p[k].posts = (p[k].posts || 0) + (q.posts || 0); delete p[e]; }
          }
        }
        return p;
      })(),
      keywords: raw.keywords || {},
      history: raw.history || [],
      covered: raw.covered || {},
      quotes: raw.quotes || [],
      fixes: raw.fixes || []          // corrections you made that apply to every customer (e.g. a city SPOTR misread)
    };
  }
  async function save(part) { if (hasChrome) await chrome.storage.local.set(part); }

  /** Learn from what was actually posted. parsed = original guess, final = what you posted. */
  /** An email from a customer that looks like a load / bid but no lane could be read: keep it so the format can be taught. */
  async function noteMiss(sender, text) {
    const t = String(text || '');
    if (!/\b[A-Z][A-Za-z .'-]+,\s*[A-Z]{2}\b/.test(t) && !/\b(?:pick\s*up|deliver|bid|quote|rate|load)\b/i.test(t)) return;
    const st = hasChrome ? await chrome.storage.local.get('misses') : {};
    const list = st.misses || [];
    const key = ((sender && sender.email) || '') + '|' + ((sender && sender.subject) || '') + '|' + t.slice(0, 80);
    if (list.some(m => m.key === key)) return;
    list.push({ key, at: Date.now(), from: (sender && (sender.email || sender.name)) || '', subject: (sender && sender.subject) || '', text: t.replace(/\s+\n/g, '\n').slice(0, 600) });
    await save({ misses: list.slice(-30) });
  }
  // ---------- self-learning: every post teaches SPOTR, and your corrections become automatic fixes ----------
  // field -> how to read it off a load (compared as text) and how to put a corrected value back
  const FIX_FIELDS = {
    equipment: { get: L => L.equipment || '', set: (L, v) => { L.equipment = v; } , label: 'Trailer', perCustomer: true },
    length: { get: L => String(L.length || ''), set: (L, v) => { L.length = Number(v) || L.length; }, label: 'Length' },
    weight: { get: L => String(L.weight || ''), set: (L, v) => { L.weight = Number(v) || L.weight; }, label: 'Weight' },
    datCommodity: { get: L => L.datCommodity || '', set: (L, v) => { L.datCommodity = v; }, label: 'DAT commodity', perCustomer: true },
    tsCommodity: { get: L => L.tsCommodity || '', set: (L, v) => { L.tsCommodity = v; }, label: 'Truckstop commodity', perCustomer: true },
    options: { get: L => (L.options || []).slice().sort().join(','), set: (L, v) => { L.options = v ? v.split(',') : []; }, label: 'Options', perCustomer: true },
    origin: { get: L => L.origin ? `${L.origin.city}, ${L.origin.state}` : '', set: (L, v, f) => { const [c, st] = v.split(/,\s*/); L.origin = { city: c, state: st, zip: f.zip || '' }; }, label: 'Pickup', global: true },
    dest: { get: L => L.dest ? `${L.dest.city}, ${L.dest.state}` : '', set: (L, v, f) => { const [c, st] = v.split(/,\s*/); L.dest = { city: c, state: st, zip: f.zip || '' }; }, label: 'Delivery', global: true }
  };
  const fxNorm = v => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();
  /** Apply the corrections you've made before: same wrong value from the same customer -> fixed automatically. */
  function applyFixes(store, profile, load) {
    const rules = [].concat((profile && profile.fixes) || [], store.fixes || []);
    rules.forEach(r => {
      const F = FIX_FIELDS[r.field]; if (!F) return;
      if (profile && profile.noLearnEq && (r.field === 'equipment' || r.field === 'length')) return; // Vallen: its 53' dry van, never one past load's trailer
      const cur = F.get(load);
      if (r.other != null && (r.field === 'origin' || r.field === 'dest') && fxNorm(FIX_FIELDS[r.field === 'origin' ? 'dest' : 'origin'].get(load)) !== fxNorm(r.other)) return; // a city fixed with the ▾: only on that same lane
      if (fxNorm(cur) !== fxNorm(r.from) || fxNorm(cur) === fxNorm(r.to)) return;
      if ((r.field === 'datCommodity' || r.field === 'tsCommodity') && profile && profile.defaultDatCommodity && (!r.from || (r.n || 1) < 2)) return; // one-off commodity edits stay one-off
      if (r.field === 'weight' || r.field === 'length') { if (!r.from) { /* "blank -> X" is a customer default */ } else return; } // per-load numbers: only fill blanks
      F.set(load, r.to, r);
      (load.autoFixed = load.autoFixed || []).push(`${F.label}: ${r.from || 'blank'} → ${r.to}`);
    });
  }
  /** Learn from what was actually posted. parsed = SPOTR's first read, final = what you posted. */
  async function learn(final, parsed) {
    const store = await getAll();
    const sender = final.sender || {};
    const found = findProfile(store, sender).profile;
    const email = found ? found.email.toLowerCase() : senderKey(sender);
    if (email) {
      const fresh = !store.profiles[email];
      const p = store.profiles[email] || { email, name: sender.name || '', company: '', lockEquipment: !ED.cowork, posts: 0 };
      // the usual pickup: after 3 posts from the same town (and most of them), an email with no pickup uses it ("Peotone unless specified")
      if (!p.seeded && final.origin && final.origin.city && !(final.stops && final.stops.picks && final.stops.picks.length > 1)) {
        const ok = `${final.origin.city}|${final.origin.state || ''}|${final.origin.zip || ''}`;
        p.originSeen = p.originSeen || {}; p.originSeen[ok] = (p.originSeen[ok] || 0) + 1;
        const tot = Object.values(p.originSeen).reduce((a, b) => a + b, 0);
        const [topK, topN] = Object.entries(p.originSeen).sort((a, b) => b[1] - a[1])[0];
        if (!p.userSet || !p.userSet.defaultOrigin) { if (topN >= 3 && topN / tot >= 0.7) { const [c, st0, z] = topK.split('|'); p.defaultOrigin = { city: c, state: st0, zip: z }; p.originLearned = true; } else if (p.originLearned) { delete p.defaultOrigin; delete p.originLearned; } }
      }
      p.name = p.name || sender.name || '';
      if (fresh || (!p.seeded && !(p.posts > 0))) { // first post from a new customer sets its starting setup
        p.equipment = final.equipment;
        p.length = Number(final.length) || p.length;
        p.options = final.options.slice();
        p.tsCommodity = final.tsCommodity;
        const firstPart = ascii((final.note || '').split(/\s+[-–—|]\s+|\s*[;|]\s*/)[0] || '');
        const auto = goodsFrom(firstPart, final.note || '');
        p.datCommodity = (firstPart && (final.datCommodity === firstPart || (auto && new RegExp(auto + '$', 'i').test(final.datCommodity || '')))) ? 'note:first' : final.datCommodity;
        p.ts = { pickupStart: final.ts.pickupStart, pickupEnd: final.ts.pickupEnd, dropStart: final.ts.dropStart, dropEnd: final.ts.dropEnd };
        p.dat = { pickupHours: final.dat.pickupHours, dropHours: final.dat.dropHours };
        const days = Math.round((fromIso(final.deliveryDate) - fromIso(final.pickupDate)) / 864e5);
        if (days >= 0 && days < 10) p.transitDays = days;
      }
      // what you changed before posting = a correction. Remember it so the same mistake fixes itself next time.
      if (parsed) {
        p.fixes = p.fixes || []; p.userSet = p.userSet || {};
        for (const [f, F] of Object.entries(FIX_FIELDS)) {
          const from = F.get(parsed), to = F.get(final);
          if (fxNorm(from) === fxNorm(to) || !to) continue;
          if ((f === 'weight' || f === 'length') && from) continue;           // a one-off number for this load, not a rule
          const list = F.global ? store.fixes : p.fixes;
          const extra = f === 'origin' ? { zip: final.origin.zip || '' } : f === 'dest' ? { zip: final.dest.zip || '' } : {};
          const old = list.find(r => r.field === f && fxNorm(r.from) === fxNorm(from));
          if (old) { old.to = to; old.n = (old.n || 1) + 1; old.at = Date.now(); Object.assign(old, extra); }
          else list.push(Object.assign({ field: f, from, to, n: 1, at: Date.now() }, extra));
          if (F.perCustomer) { p.userSet[f] = true; if (f === 'equipment' || f === 'tsCommodity' || f === 'options') p[f] = f === 'options' ? final.options.slice() : final[f]; }
        }
        p.fixes = p.fixes.slice(-60); if (store.fixes.length > 200) store.fixes.splice(0, store.fixes.length - 200);
      }
      if (final.targetRate && final.rate != null && final.rate !== '' && Number(final.targetRate) - Number(final.rate) > 0) p.rateOffset = Number(final.targetRate) - Number(final.rate);
      p.posts = (p.posts || 0) + 1;
      p.lastPost = new Date().toISOString();
      store.profiles[email] = p;
    }
    // keyword -> equipment / commodity / option associations (gets smarter every post)
    const toks = tokens(final.note + ' ' + (parsed && parsed.note || ''));
    [...new Set(toks)].forEach(t => {
      const k = store.keywords[t] || (store.keywords[t] = { n: 0 });
      k.n++;
      if (final.equipment) { k.equipment = k.equipment || {}; k.equipment[final.equipment] = (k.equipment[final.equipment] || 0) + 1; }
      if (final.tsCommodity) { k.commodity = k.commodity || {}; k.commodity[final.tsCommodity] = (k.commodity[final.tsCommodity] || 0) + 1; }
    });
    await save({ profiles: store.profiles, keywords: store.keywords, fixes: store.fixes });
  }

  /** Remember covered loads so other copies of the same load are hidden too. */
  // Quad Spot Quote Loads: remember every Load Id row (by Trip # and Load Id) so Daniel's emails can be filled in from it
  let bookQ = Promise.resolve();
  function rememberQuadBook(loads, mailAt) {
    const rows = (loads || []).filter(l => l.bookRow && l.tripId && l.origin && l.dest);
    // Daniel's target per load ("El Paso – 2 drops … $3900"), so a later email listing the same load without prices still posts at target - $300
    const tgts = (loads || []).filter(l => !l.bookRow && l.targetRate && l.ref && l.dest && /@quad\.com$/i.test((l.sender && l.sender.email) || ''));
    if (!rows.length && !tgts.length) return Promise.resolve(false);
    const run = bookQ.then(async () => {
      const book = hasChrome ? ((await chrome.storage.local.get('quadBook')).quadBook || {}) : {};
      let ch = false;
      const at = mailAt || Date.now();
      for (const l of rows) {
        const k = String(l.tripId).replace(/^Q/i, ''), old = book[k];
        if (old && (old.at || 0) > at) continue; // a newer list already has this load
        const rec = { loadId: l.loadId || l.ref, tripId: l.tripId, origin: l.origin, dest: l.dest, drops: l.stops ? l.stops.drops : [l.dest], pickupDate: l.pickupDate, deliveryDate: l.deliveryDate,
          puWin: l.ts && l.ts.pickupStart ? [l.ts.pickupStart, l.ts.pickupEnd] : null, delWin: l.ts && l.ts.dropStart ? [l.ts.dropStart, l.ts.dropEnd] : null,
          weight: l.weight || null, miles: l.miles || null, special: (l.note || '').split(' · ').filter(x => !/^\d+ drops$/.test(x)).join(' · '), at };
        if (old && JSON.stringify(old) === JSON.stringify(rec)) continue;
        book[k] = rec; if (rec.loadId) book[String(rec.loadId)] = rec; ch = true;
      }
      for (const l of tgts) {
        const rec = { target: l.targetRate, city: l.dest.city, drops: l.stops ? l.stops.drops.length : (Number(((l.note || '').match(/(\d+) drops/) || [])[1]) || 1), at };
        for (const r of [l.ref, l.tripId && String(l.tripId).replace(/^Q/i, '')].filter(Boolean)) {
          const k = 't' + r; if (book[k] && (book[k].at || 0) > at) continue;
          if (!book[k] || book[k].target !== rec.target || book[k].city !== rec.city) { book[k] = rec; ch = true; }
        }
      }
      if (!ch) return false;
      const cut = Date.now() - 21 * 864e5; // keep three weeks
      for (const [k, r] of Object.entries(book)) if (!r || (r.at || 0) < cut) delete book[k];
      if (hasChrome) await chrome.storage.local.set({ quadBook: book });
      return true;
    });
    bookQ = run.catch(() => {});
    return run;
  }
  async function rememberCovered(loads) {
    const cov0 = (loads || []).filter(l => l.status === 'covered' && l.statusWhy !== 'marked covered in a later email');
    if (!cov0.length) return; // nothing to note: no storage work at all
    return withCovered(cov => {
      let changed = false;
      cov0.forEach(l => { if (!cov[l.key] || cov[l.key].reopened) { cov[l.key] = { at: Date.now(), mailAt: l.mailAt || null }; changed = true; } });
      const cutoff = Date.now() - 30 * 864e5;
      Object.keys(cov).forEach(k => { if (cov[k].at < cutoff) { delete cov[k]; changed = true; } });
      return changed;
    });
  }
  /** You corrected the tool: this load is covered / not covered. Learns the heading word for that customer. */
  async function teachStatus(load, status) {
    const st = await getAll();
    if (status === 'covered') st.covered[load.key] = { at: Date.now(), manual: true };
    else {
      st.covered[load.key] = { at: Date.now(), reopened: true };
      const rk = ((load.sender && load.sender.email) || '').toLowerCase() + '|#' + load.ref;
      if (load.ref && st.covered[rk]) st.covered[rk].reopened = true;
    }
    const fp = findProfile(st, load.sender).profile;
    const email = fp ? fp.email.toLowerCase() : senderKey(load.sender);
    const h = headNorm(load.section);
    if (email && h && h.length < 40) {
      const p = st.profiles[email] || (st.profiles[email] = { email, name: load.sender.name || '', lockEquipment: true, posts: 0 });
      const add = status === 'covered' ? 'coveredWords' : 'availableWords', del = status === 'covered' ? 'availableWords' : 'coveredWords';
      p[add] = [...new Set([...(p[add] || []), h])];
      p[del] = (p[del] || []).filter(w => w !== h);
    }
    await save({ covered: st.covered, profiles: st.profiles });
  }

  // ---------- quick quote ----------
  const laneKey = (sender, L) => [senderKey(sender), L.origin.city, L.origin.state, L.dest.city, L.dest.state, L.equipment || ''].join('|').toLowerCase();
  function computeQuote(store, L, results) {
    const S = store.settings.quote;
    const got = {};
    (results || []).forEach(r => { if (r.ok && r.rates && r.rates.estimate) got[r.site] = r.rates.estimate; });
    let base = null, src = '';
    const ts = got.truckstop, dat = got.dat;
    const blendR = (results || []).filter(r => r.blend && r.ok && r.rates && r.rates.estimate);
    if (blendR.length) { // NewTechWood: DAT Flatbed + Truckstop Flatbed + Truckstop Hotshot, averaged
      base = Math.round(blendR.reduce((a, r) => a + r.rates.estimate, 0) / blendR.length);
      src = blendR.length > 1 ? 'avg of ' + blendR.map(r => r.name).join(' + ') : blendR[0].name;
    } else if (S.basis === 'dat') { base = dat || ts; src = dat ? 'DAT' : 'Truckstop'; }
    else if (S.basis === 'higher') { base = Math.max(ts || 0, dat || 0) || null; src = base === ts ? 'Truckstop' : 'DAT'; }
    else if (S.basis === 'average' && ts && dat) { base = Math.round((ts + dat) / 2); src = 'avg of Truckstop + DAT'; }
    else { base = ts || dat; src = ts ? 'Truckstop' : 'DAT'; }
    const { profile } = findProfile(store, L.sender);
    let margin = profile && profile.quoteMargin != null ? profile.quoteMargin : profile && profile.quotePct != null ? Math.round((base || 0) / (1 - profile.quotePct / 100) - (base || 0)) : (S.marginType === 'percent' ? Math.round((base || 0) / (1 - S.margin / 100) - (base || 0)) : S.margin);
    // always a margin: a learned margin of $0 or less (a price typed under the market) never becomes the quote; the default margin is used instead
    if (!(margin > 0)) margin = S.marginType === 'percent' ? Math.round((base || 0) / (1 - (S.margin || 12) / 100) - (base || 0)) : (S.margin > 0 ? S.margin : 200);
    const round = n => S.roundTo ? Math.round(n / S.roundTo) * S.roundTo : Math.round(n);
    const k = laneKey(L.sender, L);
    const last = (store.quotes || []).find(q => q.key === k && Date.now() - new Date(q.at) < 45 * 864e5);
    let quote = base ? round(base + margin) : null, partialPct = null;
    if (quote && profile && profile.partialHotshotPct && L.partial && (L.equipment === 'hotshot' || profile.blendQuote)) { partialPct = profile.partialHotshotPct; quote = round(quote * partialPct / 100); }
    // two sources far apart (e.g. $700 vs $3,300): say so instead of quietly picking one
    const ests = (results || []).filter(r => r.ok && r.rates && r.rates.estimate).map(r => r.rates.estimate);
    const lo = Math.min(...ests), hi = Math.max(...ests);
    const spread = !blendR.length && ests.length > 1 && lo > 0 && (hi - lo) / lo >= 0.4 ? { lo, hi, pct: Math.round((hi - lo) / lo * 100) } : null;
    return { base, src, margin, quote, partialPct, last, spread };
  }
  async function saveQuote(L, base, quote, learnMargin) {
    const st = await getAll();
    st.quotes.unshift({ key: laneKey(L.sender, L), at: new Date().toISOString(), base, quote, lane: `${L.origin.city}, ${L.origin.state} → ${L.dest.city}, ${L.dest.state}`, sender: (L.sender && L.sender.email) || '' });
    st.quotes = st.quotes.slice(0, 300);
    const fp = findProfile(st, L.sender).profile;
    const e = fp ? fp.email.toLowerCase() : senderKey(L.sender);
    if (e && base && quote && learnMargin) { // you changed the number: learn that margin for this customer
      const p = st.profiles[e] || (st.profiles[e] = { email: e, name: (L.sender && L.sender.name) || '', lockEquipment: true, posts: 0 });
      // a partial sent at 70% of the full quote (NewTechWood): the margin is on the FULL price, so undo the 70% first
      const pct = fp && fp.partialHotshotPct && L.partial && (L.equipment === 'hotshot' || fp.blendQuote) ? fp.partialHotshotPct : null;
      const mg = pct ? Math.round(quote * 100 / pct - base) : quote - base;
      if (mg > 0) p.quoteMargin = mg; // a price at or under the market isn't a margin to repeat
    }
    await save({ quotes: st.quotes, profiles: st.profiles });
  }
  // Replies written the way Collin writes them (from his sent quotes):
  //   one lane:   "Hey Kelly,\n\nI can get this covered for $750"
  //   several:    "Good morning Kyle,\n\nFlint, MI → St. Joseph, MI - $890\n\nLake Odessa, MI → Detroit, MI - $820"
  // Outlook adds his signature ("Thanks, Collin Morrow …") below, so the text stops at the price.
  function firstName(sender) {
    let n = String((sender && sender.name) || '').trim();
    if (/@/.test(n)) n = '';
    const lastFirst = /,/.test(n); // "Escamilla, Jo Anne" -> Jo Anne as well
    if (lastFirst) n = n.split(',')[1].trim();           // "Schoen, Daniel J" -> Daniel
    const parts = n.split(/\s+/).filter(Boolean);
    let f = parts[0] || '';
    if (/^(shipping|traffic|logistics|dispatch|transportation|team|accounts?|customer|freight|sales|info|insighttms|carrier|warehouse|the)$/i.test(f)) return ''; // "Shipping Traffic" is a mailbox, not a person
    const cap = w => w.split('-').map(x => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join('-');
    // two-part first names: "Jo Anne Escamilla" -> Jo Anne, "Mary Beth Smith" -> Mary Beth, "Lee Ann …" -> Lee Ann
    const DOUBLE = /^(jo|joe|ann|anne|sue|lee|mary|jean|betty|billy|bobby|bette|peggy|rose|la|de|di)$/i;
    if (parts.length >= (lastFirst ? 2 : 3) && DOUBLE.test(f) && /^[A-Za-z]{2,}$/.test(parts[1]) && !/^[A-Z]\.?$/.test(parts[1])) return cap(f) + ' ' + cap(parts[1]);
    return f ? cap(f) : '';
  }
  // "11/5 PU EDGE PROTECTORS REQUIRED HOUSTON, TX -> Colleyville, TX 76034 1 PALLET 52x39x48 1,019 LBS" / "Hey Mason, ..."
  function sprinterEmail(store, L) {
    const c = Object.assign(ED.cowork ? { first: '', email: '' } : { first: 'Mason', email: 'mason.cross@foxcarriers.com' }, (store.settings || {}).sprinterContact || {});
    const md = L.pickupDate ? (() => { const [y, m, d] = String(L.pickupDate).split('-').map(Number); return m && d ? `${m}/${d}` : ''; })() : '';
    const tc = s => String(s || '').toLowerCase().replace(/\b([a-z])/g, x => x.toUpperCase());
    const o = `${String(L.origin.city || '').toUpperCase()}, ${L.origin.state || ''}`;
    const d = `${tc(L.dest.city)}, ${L.dest.state || ''}${L.dest.zip ? ' ' + L.dest.zip : ''}`;
    const pcs = (L.pieces || []);
    const total = pcs.reduce((a, g) => a + g.n, 0);
    const kind = (pcs[0] && pcs[0].kind || 'pallet').toUpperCase();
    const pc = pcs.length ? `${total} ${kind}${total === 1 ? '' : 'S'} ${pcs.length === 1 ? pcs[0].dims : pcs.map(g => `${g.n}@${g.dims}`).join(', ')}` : '';
    const lbs = L.weight ? `${Number(L.weight).toLocaleString('en-US')} LBS` : '';
    const hand = [...new Set(['EDGE PROTECTORS REQUIRED', ...(L.handling || [])])]; // always asked for, even on a load read by an older SPOTR
    const subject = [md && md + ' PU', `${o} -> ${d}`, pc, lbs, ...hand].filter(Boolean).join(' '); // "11/24 PU HOUSTON, TX -> Cedar Rapids, IA 52402 1 PALLET 96x38x18 632 LBS EDGE PROTECTORS REQUIRED"
    return { to: c.email, subject, body: `Hey ${c.first || 'there'},\n\nLet me know what you can do on this one.` };
  }
  function greeting(sender, multi, now) {
    const f = firstName(sender), h = (now || new Date()).getHours();
    const g = multi && h < 12 ? 'Good morning' : multi && h >= 12 && h < 17 ? 'Good afternoon' : 'Hey';
    return f ? `${g} ${f},` : (g === 'Hey' ? 'Hi there,' : g + ',');
  }
  function quoteText(store, L, quote, opts) {
    // an email with several lanes: name the lane you're answering ("Old Town, ME → Jamesville, NY - $1,900")
    if (opts && opts.lane) return `${greeting(L.sender, false)}\n\n${L.origin.city}, ${L.origin.state} → ${L.dest.city}, ${L.dest.state} - ${money(quote)}`;
    return `${greeting(L.sender, false)}\n\nI can get this covered for ${money(quote)}`;
  }
  function quoteListText(loads, quotes) { // quotes: index -> price
    const rows = loads.map((L, i) => quotes[i] ? `${L.origin.city}, ${L.origin.state} → ${L.dest.city}, ${L.dest.state} - ${money(quotes[i])}` : null).filter(Boolean);
    if (!rows.length) return '';
    const first = loads.find((L, i) => quotes[i]);
    if (rows.length === 1) return quoteText(null, first, quotes[loads.indexOf(first)]);
    return `${greeting(first && first.sender, true)}\n\n${rows.join('\n\n')}`;
  }

  /** "Not a load": never scan this sender again (carriers, vendors, etc.). */
  async function ignoreSender(sender, kind) {
    const st = await getAll(); const e = senderKey(sender);
    if (!e) return;
    st.profiles[e] = Object.assign(st.profiles[e] || { email: e, name: (sender && sender.name) || '', posts: 0 }, { ignore: true, kind: kind || 'not a load' });
    await save({ profiles: st.profiles });
  }

  // what the customer's email said about a load: if this changes in a newer email, SPOTR updates the post
  function loadFp(L) {
    return JSON.stringify([L.targetRate || L.rate || null, L.weight || '', L.pickupDate || '', L.deliveryDate || '', L.equipment || '', String(L.length || ''),
      [...(L.options || [])].sort(), ascii(L.note || '').toLowerCase(), L.stops ? stopsText(L.stops) : '']);
  }
  function postLocs(h) {
    if (h.o && h.d) return { o: h.o, d: h.d };
    const m = (h.lane || '').match(/^(.+?),\s*([A-Z]{2})\s*→\s*(.+?),\s*([A-Z]{2})$/);
    return m ? { o: { city: m[1], state: m[2] }, d: { city: m[3], state: m[4] } } : { o: null, d: null };
  }
  // the most recent post of this load (same load key, or same customer + load # + destination)
  function findPost(history, L, days = 10) {
    const sk = (L.key || '').split('|')[0];
    return (history || []).find(h => !h.twin && Date.now() - new Date(h.at) < days * 864e5 && (h.sites || []).some(x => x.posted) &&
      (h.key === L.key || (L.loadId && h.load && String(h.load.loadId || '') === String(L.loadId)) || (L.ref && h.ref === L.ref && (h.key || '').split('|')[0] === sk && postLocs(h).d && L.dest && postLocs(h).d.city.toLowerCase() === L.dest.city.toLowerCase())));
  }
  // a customer's facility named in emails ("from AmLum"): remember where it is
  // Outlook often shows only a sender's NAME (no address): remember the names of a customer's people the first time their address shows up,
  // so their later emails are still recognized as that customer
  async function addContact(sender) {
    const nm = String((sender && sender.name) || '').trim(); if (!nm || /@/.test(nm) || !(sender && sender.email)) return;
    const st = await getAll(); const { profile } = findProfile(st, sender); if (!profile) return;
    const key = Object.keys(st.profiles).find(k => st.profiles[k] && (st.profiles[k].email || k) === profile.email) || profile.email; const p = st.profiles[key]; if (!p) return;
    const clean = nm.replace(/\s*<.*$/, '').replace(/^(.+),\s*(.+)$/, '$2 $1').trim(); // "Schoen, Daniel J" -> "Daniel J Schoen"
    const list = p.contacts || []; if (list.some(c => c.toLowerCase() === nm.toLowerCase() || c.toLowerCase() === clean.toLowerCase())) return;
    p.contacts = [...list, nm].slice(-20); await save({ profiles: st.profiles });
  }
  // you picked the trailer for a customer SPOTR didn't know one for: it's theirs from now on (the first pick sets it; changing it later in Settings or before a post updates it)
  async function saveCustomerEquipment(sender, key, length) {
    const st = await getAll();
    const { profile } = findProfile(st, sender);
    const pk = (profile && profile.email) || senderKey(sender); if (!pk || !key) return;
    const p = st.profiles[pk] || (st.profiles[pk] = { email: pk, name: (sender && sender.name) || '', company: '', lockEquipment: false, posts: 0 });
    p.equipment = key; if (length) p.length = Number(length) || p.length; // corrects the customer's learned trailer; SPOTR keeps learning from later posts as before
    p.fixes = (p.fixes || []).filter(r => r.field !== 'equipment'); // an older trailer correction (e.g. a reefer picked by mistake) doesn't come back
    await save({ profiles: st.profiles });
  }
  // the ▾ under a city: "St Joseph, MI" read as the pickup was really "Oxnard, CA". Fixed for this customer on this lane from now on
  async function saveLocationFix(sender, field, fromStr, otherStr, to) {
    if (!to || !/^(origin|dest)$/.test(field)) return;
    const st = await getAll();
    const { profile } = findProfile(st, sender);
    const pk = (profile && profile.email) || senderKey(sender); if (!pk) return;
    const p = st.profiles[pk] || (st.profiles[pk] = { email: pk, name: (sender && sender.name) || '', company: '', lockEquipment: false, posts: 0 });
    const toStr = `${to.city}, ${to.state}`;
    p.fixes = (p.fixes || []).filter(r => !(r.field === field && fxNorm(r.from) === fxNorm(fromStr) && fxNorm(r.other) === fxNorm(otherStr)));
    if (fxNorm(fromStr) !== fxNorm(toStr)) p.fixes.push({ field, from: fromStr, other: otherStr, to: toStr, zip: to.zip || '', n: 1, at: Date.now() });
    p.fixes = p.fixes.slice(-60);
    await save({ profiles: st.profiles });
  }
  // a quote for a customer SPOTR has no trailer for yet: remember the trailer it used (same as their first post would), so the next email starts with it
  async function rememberEquipment(L) {
    if (!L || !L.equipment) return;
    const st = await getAll();
    const { profile } = findProfile(st, L.sender);
    const pk = (profile && profile.email) || senderKey(L.sender); if (!pk) return;
    const p = st.profiles[pk];
    if (p && p.equipment) return; // already learned: posts keep it up to date
    const np = p || (st.profiles[pk] = { email: pk, name: (L.sender && L.sender.name) || '', company: '', lockEquipment: !ED.cowork, posts: 0 });
    np.equipment = L.equipment; if (L.length) np.length = Number(L.length) || np.length;
    await save({ profiles: st.profiles });
  }
  async function saveFacility(sender, name, loc) {
    const st = await getAll();
    const { profile } = findProfile(st, sender);
    const key = (profile && profile.email) || senderKey(sender); if (!key) return;
    const p = st.profiles[key] || (st.profiles[key] = { email: key, name: (sender && sender.name) || '', lockEquipment: false, posts: 0 });
    p.facilities = Object.assign({}, p.facilities, { [String(name).toLowerCase().trim()]: { city: loc.city, state: loc.state, zip: loc.zip || '' } });
    await save({ profiles: st.profiles });
  }
  const parseCityState = t => { const m = String(t || '').trim().match(/^([A-Za-z][A-Za-z.' -]{1,40}?)\s*,?\s+([A-Za-z]{2})(?:\s+(\d{5}))?$/); return m && STATES.includes(m[2].toUpperCase()) ? { city: titleCase(m[1]), state: m[2].toUpperCase(), zip: m[3] || '' } : null; };
  async function addHistory(entry) {
    const { history } = await getAll();
    history.unshift(entry);
    await save({ history: history.slice(0, 200) });
  }

  return {
    EQUIPMENT, OPTIONS, DEFAULT_SETTINGS, SEED_PROFILES, EDITION: ED,
    parseEmail, sprinterEmail, noteMiss, addContact, saveFacility, saveCustomerEquipment, saveLocationFix, rememberEquipment, parseCityState, loadFp, findPost, postLocs, carrierScore, ignoreSender, computeQuote, saveQuote, quoteText, quoteListText, firstName, coverageNote, rememberCoveredRefs, reopenCovered, rememberQuadBook, plainCity, placeVariants, STATE_NAMES, senderFromText, learn, rememberCovered, teachStatus, getAll, save, addHistory, findProfile, eqName, vanNoTs,
    fmt: { mdyyyy, mdyy, to12h, money, lbs, ascii, isoDate, fromIso, esc },
    _t: { findLanes, parseBlock, tokens, detectEquipment, stopsText }
  };
})();
if (typeof module !== 'undefined') module.exports = SP;
