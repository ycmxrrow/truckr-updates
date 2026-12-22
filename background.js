/* TRUCKR — background: keeps the load book (your live DAT + Truckstop posts) ready so carrier replies are instant. */
importScripts('lib/truckr.js', 'lib/boards.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const RULES_URL = 'https://raw.githubusercontent.com/ycmxrrow/truckr-updates/main/rules.json';
const GH_BUILD_URL = 'https://raw.githubusercontent.com/ycmxrrow/truckr-updates/main/build.json';

async function getStore() {
  const s = await chrome.storage.local.get(['settings', 'manual', 'edits', 'book', 'bookAt', 'bookStatus', 'rules', 'spotrId', 'customers', 'lastLive', 'accounts']);
  s.settings = Object.assign({}, TR.DEFAULTS, ACCOUNT_DEFAULTS, s.settings || {});
  s.manual = s.manual || {}; s.edits = s.edits || {}; s.book = s.book || []; s.customers = s.customers || [];
  return s;
}

// ---------- accounts: every DAT One, Truckstop and Salesforce sign-in TRUCKR reads from (Settings → Accounts) ----------
// tsOnlyMine off = also read teammates' posts on the shared Truckstop account (a load posted from another login, or
// "Post As" you from someone else's, is still found); your own posts always win a tie.
const ACCOUNT_DEFAULTS = { useDat: true, useTruckstop: true, useSalesforce: true, tsOnlyMine: false, hiddenPage: true, sfHost: '', sfTeam: true, myName: 'Collin Morrow', myEmail: 'collin@fidefreight.com' };
async function setAccount(k, v) { const { accounts = {} } = await chrome.storage.local.get('accounts'); accounts[k] = Object.assign({}, accounts[k], v, { at: Date.now() }); await chrome.storage.local.set({ accounts }); return accounts; }
const SITES = { dat: { label: 'DAT One', url: 'https://one.dat.com/my-shipments', host: /^https:\/\/one\.dat\.com\//i }, truckstop: { label: 'Truckstop', url: 'https://main.truckstop.com/app/loads/my-loads', host: /^https:\/\/(main|app)\.truckstop\.com\//i } };
const tokWait = {};
async function cachedTok(site) { const { tok = {} } = await chrome.storage.session.get('tok'); const t = tok[site]; return t && (!t.exp || t.exp > Date.now() + 60000) ? t : null; }
async function saveTok(site, v) { const { tok = {} } = await chrome.storage.session.get('tok'); tok[site] = v; await chrome.storage.session.set({ tok }); }
async function forgetToken(site) { const { tok = {} } = await chrome.storage.session.get('tok'); delete tok[site]; await chrome.storage.session.set({ tok }); }
async function fromTabs(site) {
  const host = site === 'truckstop' ? /^https:\/\/(main|app)\.truckstop\.com\//i : SITES[site].host;
  const open = (await chrome.tabs.query({})).filter(x => host.test(x.url || ''));
  for (const tb of open.filter(x => !x.discarded)) {
    let r = null; try { r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TRC_TOKEN', site }), sleep(16000).then(() => null)]); } catch (e) { r = null; }
    if (!r) { try { await chrome.scripting.executeScript({ target: { tabId: tb.id }, files: ['content/board.js'] }); await sleep(600); r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TRC_TOKEN', site }), sleep(10000).then(() => null)]); } catch (e) { r = null; } }   /* 1.1.29: the tab was open before TRUCKR loaded */
    if (r && (r.ok || r.error === 'login')) return r;
  }
  return open.length ? { ok: false, error: 'tab', tabOpen: true } : null;
}
async function ensureOffscreen() {
  if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
  try { await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['DOM_SCRAPING'], justification: 'Read your DAT / Truckstop sign-in to list your posted loads, without opening tabs' }); }
  catch (e) { if (!/single offscreen|already/i.test(e.message)) throw e; }
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [912], addRules: [{ id: 912, priority: 1,
    action: { type: 'modifyHeaders', responseHeaders: ['x-frame-options', 'content-security-policy', 'content-security-policy-report-only'].map(h => ({ header: h, operation: 'remove' })) },
    condition: { resourceTypes: ['sub_frame'], requestDomains: ['truckstop.com', 'dat.com'], tabIds: [-1] } }] });
}
let offClose = null;
function closeOffscreenSoon() { clearTimeout(offClose); offClose = setTimeout(async () => { if (Object.keys(tokWait).length) return closeOffscreenSoon(); try { if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument(); } catch (e) { /* closed */ } }, 10000); }
async function offMsg(m) { for (let k = 0; k < 4; k++) { try { return await chrome.runtime.sendMessage(m); } catch (e) { if (!/receiving end|establish connection/i.test(e.message) || k === 3) throw e; await sleep(300); } } }
// one active DAT / Truckstop session per login: when your other computer takes over, TRUCKR waits instead of taking it back
const ELSE_K = 'truckrElsewhere';
async function elseMap() { try { return (await chrome.storage.local.get(ELSE_K))[ELSE_K] || {}; } catch (e) { return {}; } }
async function setElse(site, on) { const m = await elseMap(); if (on) m[site] = Date.now(); else delete m[site]; try { await chrome.storage.local.set({[ELSE_K]: m}); } catch (e) {} }
async function adopt(site, r) { await setElse(site, false);   /* you're using it on this computer */
  const v = { ok: true, jwt: r.jwt, tok: r.tok, user: r.user, exp: r.exp || 0, at: Date.now() };
  await saveTok(site, v);
  try { const who = site === 'dat' ? await BOARDS.datWho(v.tok, v.user) : BOARDS.tsWho(v.jwt); await setAccount(site, { ok: true, error: '', who }); } catch (e) { await setAccount(site, { ok: true, error: '' }); }
  return v;
}
async function boardToken(site, mode, force) {
  if (!force) { const c = await cachedTok(site); if (c) return c; }
  if (tokWait[site]) return tokWait[site];
  tokWait[site] = (async () => {
    const S = (await getStore()).settings;
    let r = await fromTabs(site);
    const waiting = !!(await elseMap())[site] && force !== 'here';   /* in use on your other computer: don't take it back */
    /* 1.1.29: with the board open in a tab, TRUCKR only reads that tab's sign-in. Loading the board out of sight beside it made two copies renew
       the same sign-in at once, and DAT / Truckstop then signed you out everywhere */
    if (!(r && r.ok) && mode === 'full' && S.hiddenPage !== false && !(r && (r.error === 'login' || r.tabOpen)) && !waiting) {
      try { await ensureOffscreen(); r = await offMsg({ target: 'truckrc-offscreen', type: 'TOKEN', site, url: SITES[site].url, timeout: 30000 }); }
      catch (e) { r = { ok: false, error: e.message }; }
      offMsg({ target: 'truckrc-offscreen', type: 'DROP', site }).catch(() => {});
      closeOffscreenSoon();
    }
    if (!(r && r.ok)) {
      const meanwhile = await cachedTok(site); if (meanwhile) return meanwhile;
      const err = r && r.error === 'login' ? 'signed out' : waiting ? 'elsewhere' : mode === 'full' ? 'not signed in' : 'not checked yet';
      if (mode === 'full' || waiting || (r && r.error === 'login')) await setAccount(site, { ok: false, error: err });
      return { ok: false, error: err };
    }
    return adopt(site, r);
  })();
  try { return await tokWait[site]; } finally { delete tokWait[site]; }
}
// TRUCKR's own read of a board (alongside SPOTR's): every post on your sign-in, with whose post it is
async function boardLive(site, mode) {
  const S = (await getStore()).settings;
  if ((site === 'dat' && S.useDat === false) || (site === 'truckstop' && S.useTruckstop === false)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await boardToken(site, mode, attempt > 0);
    if (!t.ok) return { ok: false, error: t.error };
    const r = await Promise.race([site === 'dat' ? BOARDS.datList(t.tok) : BOARDS.tsList(t.jwt, S.tsOnlyMine === true), sleep(25000).then(() => ({ ok: false, error: 'timeout' }))]);
    if (r && r.error === 'stale') { await forgetToken(site); await setElse(site, true); await setAccount(site, { ok: false, error: 'elsewhere' }); return { ok: false, error: 'in use on your other computer' }; }   /* rejected: another computer took the session; wait, don't fight */
    return r;
  }
  return { ok: false, error: 'sign-in' };
}
// SPOTR's list + TRUCKR's own list of a board -> one list (nothing missed if either one reached it)
const liveKey = (site, l) => site === 'truckstop' ? String(l.loadId || l.id || '') : String(l.postingId || l.shipmentId || '');
let chgT1 = null, chgT2 = null;
const updAt = l => { const h = (l && l.history) || {}; return (h.updated && h.updated.when) || (h.serviced && h.serviced.when) || l.updateDateTime || ''; };
// SPOTR's copy of a post's details is used only when it's the same version of the post TRUCKR read
function mergeLive(site, a, b) {
  const okA = a && a.ok, okB = b && b.ok;
  if (!okA && !okB) return a || b || null;
  const loads = [], seen = new Map();
  [okB ? b.loads : [], okA ? a.loads : []].forEach(list => (list || []).forEach(l => { const k = liveKey(site, l); if (k && seen.has(k)) { const mine = seen.get(k); if (l.full && !mine.full && updAt(l) === updAt(mine)) mine.full = l.full; return; } if (k) seen.set(k, l); loads.push(l); }));
  return { ok: true, loads, via: [okA ? 'SPOTR' : '', okB ? 'TRUCKR' : ''].filter(Boolean).join(' + ') };
}

// ---------- SPOTR is the bridge to DAT + Truckstop (it already has your sign-ins) ----------
async function spotrId(force) {
  const { spotrId: cached } = await chrome.storage.local.get('spotrId');
  if (cached && !force) return cached;
  try {
    const all = await chrome.management.getAll();
    const s = all.find(e => e.enabled && e.type === 'extension' && /^SPOTR$/i.test(e.name));
    if (s) { await chrome.storage.local.set({ spotrId: s.id }); return s.id; }
  } catch (e) { /* management not available */ }
  return null;
}
async function askSpotr(msg, timeout) {
  let id = await spotrId(false);
  for (let k = 0; k < 2; k++) {
    if (!id) return { ok: false, error: 'SPOTR not found. Load SPOTR in Chrome (chrome://extensions) and make sure it is turned on.' };
    try {
      const r = await Promise.race([chrome.runtime.sendMessage(id, Object.assign({ app: 'TRUCKR' }, msg)), sleep(timeout || 40000).then(() => ({ ok: false, error: 'SPOTR took too long' }))]);
      if (r) return r;
      return { ok: false, error: 'SPOTR needs v1.37.5 or newer (click Check for updates in SPOTR)' };
    } catch (e) { if (k === 0) { id = await spotrId(true); continue; } return { ok: false, error: /receiving end|not exist/i.test(e.message) ? 'SPOTR needs v1.37.5 or newer (click Check for updates in SPOTR)' : e.message }; }
  }
  return { ok: false, error: 'SPOTR did not answer' };
}

// ---------- Salesforce: your loads, straight from your normal Salesforce sign-in (read-only) ----------
const SF_API = 'v60.0';
async function sfSession() {
  const all = await chrome.cookies.getAll({ name: 'sid' }).catch(() => []);
  const S = (await getStore()).settings;
  let c = all.filter(x => /\.my\.salesforce\.com$/i.test(x.domain) && x.value);
  const want = String(S.sfHost || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (want) c = c.filter(x => x.domain.replace(/^\./, '').toLowerCase() === want);
  else { const prod = c.filter(x => !/--/.test(x.domain)); if (prod.length) c = prod; }
  c.sort((a, b) => (b.expirationDate || 0) - (a.expirationDate || 0));
  if (!c.length) return null;
  return { host: c[0].domain.replace(/^\./, ''), sid: c[0].value };
}
async function sfGet(sess, path) {
  const r = await fetch(`https://${sess.host}${path}`, { headers: { Authorization: 'Bearer ' + sess.sid, Accept: 'application/json' } });
  if (r.status === 401) { const e = new Error('Salesforce sign-in expired. Open Salesforce in a tab.'); e.code = 'login'; throw e; }
  if (!r.ok) throw new Error('Salesforce ' + r.status + ' ' + (await r.text()).slice(0, 160));
  return r.json();
}
const SF_FIELDS = 'Id, Name, rtms__Load_Status__c, Origin_City__c, Origin_State__c, Destination_City__c, Destination_State__c, rtms__Expected_Ship_Date2__c, rtms__Expected_Delivery_Date2__c, rtms__Total_Weight__c, Length__c, rtms__Linear_Feet__c, rtms__Cargo_Summary__c, rtms__Load_Posting_Description__c, rtms__Offer_Rate__c, rtms__Max_Pay_Amount__c, Equipment_Type_Read_Only__c, Partial_Load__c, rtms__Team__c, rtms__Hazardous_Materials__c, OD__c, rtms__Customer__r.Name, CreatedBy.Name, LastModifiedDate, (SELECT rtms__Number__c, rtms__City_Index__c, rtms__State_Index__c, rtms__Is_Pickup__c, rtms__Expected_Date__c, rtms__Shipping_Receiving_Hours__c, rtms__Appointment_Time__c FROM rtms__Stops__r ORDER BY rtms__Number__c)';
let sfMe = null;
async function sfLoads() {
  const sess = await sfSession();
  if ((await getStore()).settings.useSalesforce === false) return null;
  if (!sess) { await setAccount('salesforce', { ok: false, error: 'not signed in' }); return { ok: false, error: 'Open Salesforce in a Chrome tab (signed in) so TRUCKR can read your loads' }; }
  try {
    if (!sfMe || sfMe.host !== sess.host || sfMe.sid !== sess.sid) {
      const me = await sfGet(sess, `/services/data/${SF_API}/chatter/users/me`);
      let email = me.email || '';
      if (!email) { try { const u = await sfGet(sess, `/services/data/${SF_API}/query?q=${encodeURIComponent(`SELECT Email FROM User WHERE Id = '${me.id}'`)}`); email = (u.records && u.records[0] && u.records[0].Email) || ''; } catch (e) { /* */ } }
      sfMe = { host: sess.host, sid: sess.sid, id: me.id, name: me.name || '', email: String(email).toLowerCase() };
      await setAccount('salesforce', { ok: true, error: '', who: { name: sfMe.name, email: sfMe.email, id: me.id }, host: sess.host });
    }
    const id = sfMe.id;
    const who = ['CreatedById', 'rtms__Customer_Sales_Rep__c', 'Client_Operations_Rep__c', 'Assigned_Carrier_Sales__c', 'rtms__Carrier_Sales_Rep__c'].map(f => `${f} = '${id}'`).join(' OR ');
    const q = `SELECT ${SF_FIELDS} FROM rtms__Load__c WHERE rtms__Expected_Ship_Date2__c >= LAST_N_DAYS:4 AND (${who}) ORDER BY CreatedDate DESC LIMIT 200`;
    let j = await sfGet(sess, `/services/data/${SF_API}/query?q=${encodeURIComponent(q)}`); const loads = j.records || [];
    while (j.nextRecordsUrl && loads.length < 400) { j = await sfGet(sess, j.nextRecordsUrl); loads.push(...(j.records || [])); }
    return { ok: true, host: sess.host, loads };
  } catch (e) { if (e.code === 'login') { sfMe = null; await setAccount('salesforce', { ok: false, error: 'signed out' }); } return { ok: false, error: e.message }; }
}
// posts with no Salesforce load of yours: look for the load under anyone (built by a teammate, or you're not on it)
async function sfTeam(lanes) {
  if (!lanes.length || (await getStore()).settings.sfTeam === false) return null;
  const sess = await sfSession(); if (!sess) return null;
  const q1 = s => String(s || '').replace(/'/g, "\\'");
  const conds = lanes.slice(0, 25).map(l => `(Origin_City__c = '${q1(l.o.city)}' AND Destination_City__c = '${q1(l.d.city)}')`).join(' OR ');
  try {
    const q = `SELECT ${SF_FIELDS} FROM rtms__Load__c WHERE rtms__Expected_Ship_Date2__c >= LAST_N_DAYS:4 AND (${conds}) ORDER BY CreatedDate DESC LIMIT 100`;
    const j = await sfGet(sess, `/services/data/${SF_API}/query?q=${encodeURIComponent(q)}`);
    return { ok: true, host: sess.host, loads: j.records || [] };
  } catch (e) { return { ok: false, error: e.message }; }
}

let syncing = null, lastFull = 0;
async function sync(mode) {
  if (syncing) return syncing;
  syncing = (async () => {
    const t0 = Date.now();
    const live = mode === 'none' ? null : (mode || 'light');
    /* a board your other computer is using: nobody on this computer signs back in to it (SPOTR's hidden page included), or the two computers keep kicking each other off */
    const away = await elseMap(); const awayAny = Object.keys(away).length > 0;
    const spotrLive = live ? (awayAny ? 'light' : live) : false;
    const [r0, sf, ownDat, ownTs] = await Promise.all([askSpotr({ type: 'TRUCKR_LOADS', live: spotrLive }, mode === 'full' && !awayAny ? 60000 : 30000), sfLoads(),
      live ? boardLive('dat', live).catch(e => ({ ok: false, error: e.message })) : null, live ? boardLive('truckstop', live).catch(e => ({ ok: false, error: e.message })) : null]);
    // SPOTR down: TRUCKR's own board reads still answer carriers
    const r = Object.assign({ ok: true, posts: [], live: {}, equipment: [], options: [], customers: [] }, r0 && r0.ok ? r0 : {}, { salesforce: sf, spotrDown: !(r0 && r0.ok), spotrError: r0 && !r0.ok ? r0.error : '' });
    r.live = Object.assign({}, r.live);
    [['dat', ownDat], ['truckstop', ownTs]].forEach(([k, own]) => { const m = mergeLive(k, r.live[k], own); if (m) r.live[k] = m; });
    const st = await getStore();
    const status = { mode: mode || 'light', at: new Date().toISOString(), ms: 0, spotr: r0 && r0.ok ? r0.version : null, error: r.spotrError || '', live: {}, sf: sf ? (sf.ok ? { ok: true, n: sf.loads.length } : { ok: false, error: sf.error || '' }) : null };
    if (r.ok) {
      Object.entries(r.live || {}).forEach(([k, v]) => { status.live[k] = v && v.ok ? { ok: true, n: (v.loads || []).length } : { ok: false, error: (v && v.error) || 'no answer' }; });
      // keep the last good board list when a quick ("light") check couldn't reach a board this time
      if (st.lastLive) Object.keys(st.lastLive).forEach(k => { if (!(r.live && r.live[k] && r.live[k].ok) && st.lastLive[k] && Date.now() - st.lastLive[k].at < 10 * 60000) { r.live = r.live || {}; r.live[k] = st.lastLive[k].v; status.live[k] = { ok: true, cached: true, n: (st.lastLive[k].v.loads || []).length, error: (status.live[k] && status.live[k].error) || '' }; } });
      const keep = {}; Object.entries(r.live || {}).forEach(([k, v]) => { if (v && v.ok && !(status.live[k] && status.live[k].cached)) keep[k] = { at: Date.now(), v }; });
      if (Object.keys(keep).length) { const { lastLive = {} } = await chrome.storage.local.get('lastLive'); await chrome.storage.local.set({ lastLive: Object.assign(lastLive, keep) }); }
      const { lastLive: ll } = await chrome.storage.local.get('lastLive'); st.lastLive = ll;
      let book = TR.buildBook(r, st);
      // posts no Salesforce load of yours matched: find them under a teammate's name too
      const lanes = book.filter(b => !b.sf && b.src !== 'salesforce' && b.origin && b.dest).map(b => ({ o: b.origin, d: b.dest }));
      const team = await sfTeam(lanes.filter((l, i) => lanes.findIndex(x => TR.samePlace(x.o, l.o) && TR.samePlace(x.d, l.d)) === i));
      if (team && team.ok && team.loads.length) { r.salesforceTeam = team; book = TR.buildBook(r, st); status.sfTeam = team.loads.length; }
      Object.values(r.live).forEach(v => { if (v && v.via) status.live[Object.keys(r.live).find(k => r.live[k] === v)].via = v.via; });
      const customers = [...new Set((r.posts || []).map(p => (p.senderEmail || '').toLowerCase()).concat(r.customers || []).filter(Boolean))]; // everyone SPOTR treats as a customer
      // a sample of what each board sent, for fixing field mapping if DAT / Truckstop change their data
      const sample = {}; Object.entries(r.live || {}).forEach(([k, v]) => { if (v && v.loads && v.loads[0]) sample[k] = JSON.stringify(v.loads[0]).slice(0, 6000); });
      status.ms = Date.now() - t0; status.n = book.length;
      await chrome.storage.local.set({ book, bookAt: Date.now(), bookStatus: status, customers, boardSample: sample });
      if (mode === 'full') { lastFull = Date.now(); chrome.storage.session.set({ lastFull }).catch(() => {}); }
      // a quick check couldn't reach a board (its sign-in ran out): sign it back in right away with SPOTR's hidden page, no tab needed
      /* 1.1.29: a quick check that can't reach a board no longer signs it back in out of sight on its own (that kept signing you out of DAT / Truckstop).
         It waits for a DAT / Truckstop tab, or for you to click Sync in TRUCKR */
      return { ok: true, n: book.length, status };
    }
    // SPOTR not reachable: Salesforce + the last book + your saved loads
    const book = TR.buildBook({ posts: [], live: {}, salesforce: sf }, st).concat((st.book || []).filter(b => b.src !== 'manual' && b.src !== 'salesforce'));
    status.ms = Date.now() - t0;
    await chrome.storage.local.set({ bookStatus: status, book: dedupe(book) });
    return { ok: false, error: status.error, status };
  })();
  try { return await syncing; } finally { syncing = null; }
}
let fullT = null, fullAsked = 0;
function fullSoon() { if (fullT || Date.now() - fullAsked < 2 * 60000) return; fullAsked = Date.now(); fullT = setTimeout(() => { fullT = null; sync('full'); }, 1500); }
const dedupe = list => list.filter((b, i) => list.findIndex(x => x.uid === b.uid) === i);

// ---------- rules + version from GitHub ----------
// ---------- read-only GitHub key: lets TRUCKR read a PRIVATE truckr-updates repo (saved only in this browser, sent only to GitHub) ----------
let ghLastStatus = 0;
async function ghFetch(url, opt) {
  opt = opt || {}; const h = Object.assign({}, opt.headers);
  const { ghKey } = await chrome.storage.local.get('ghKey');
  if (ghKey) {
    // with a key, read files through api.github.com (it accepts every kind of GitHub key; raw.githubusercontent.com does not always)
    const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/([^?]+)/.exec(url);
    if (m) { url = `https://api.github.com/repos/${m[1]}/${m[2]}/contents/${m[4]}?ref=${m[3]}`; h.Accept = 'application/vnd.github.raw'; }
    if (/^https:\/\/api\.github\.com\//i.test(url)) h.Authorization = 'Bearer ' + ghKey;
  }
  const r = await fetch(url, Object.assign({}, opt, { headers: h })); ghLastStatus = r.status; return r;
}
async function pullRules() {
  try {
    const r = await ghFetch(RULES_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return { ok: false, error: 'GitHub ' + r.status };
    const rules = await r.json();
    await chrome.storage.local.set({ rules, rulesAt: Date.now() });
    TR.setRules(rules);
    return { ok: true, rules };
  } catch (e) { return { ok: false, error: e.message }; }
}
async function githubVersion() {
  try { const r = await ghFetch(GH_BUILD_URL + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; return (await r.json()).version || null; } catch (e) { return null; }
}

// ---------- updates: same as SPOTR — new files land in the TRUCKR folder, then "Check for updates" switches over ----------
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
async function diskBuild() { const r = await fetch(chrome.runtime.getURL('build.json') + '?t=' + Date.now(), { cache: 'no-store' }); return r.json(); }
async function diskReady(build) {
  const checks = await Promise.all(Object.entries(build.files).filter(([p]) => !/\.png$/i.test(p)).map(async ([path, size]) => {
    const r = await fetch(chrome.runtime.getURL(path) + '?t=' + Date.now(), { cache: 'no-store' }).catch(() => null);
    return !!r && r.ok && (await r.arrayBuffer()).byteLength === size;
  }));
  return checks.every(Boolean);
}
async function checkForUpdate() {
  const running = chrome.runtime.getManifest().version;
  const rules = await pullRules();
  const gh = await githubVersion();
  let build = null; try { build = await diskBuild(); } catch (e) { /* */ }
  if (build && cmpVer(build.version, running) > 0) {
    if (!(await diskReady(build))) return { status: 'syncing', version: build.version, rules: rules.ok };
    setTimeout(() => chrome.runtime.reload(), 250);
    return { status: 'update_available', version: build.version, rules: rules.ok };
  }
  if (gh && cmpVer(gh, running) > 0) return { status: 'github_newer', version: gh, rules: rules.ok };
  if (!gh && [401, 403, 404].includes(ghLastStatus)) return { status: 'need_key', version: running, rules: rules.ok };
  return { status: 'no_update', version: running, rules: rules.ok, rulesError: rules.ok ? '' : rules.error };
}

// ---------- messages from the Outlook bar + popup ----------
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg && msg.target === 'truckrc-offscreen') return; // for the hidden page
  (async () => {
    if (msg.type === 'ACCOUNTS') { // Settings → Accounts: check every sign-in now
      const st = await getStore();
      if (msg.check) {
        if (msg.forget) await forgetToken(msg.forget);
        if (msg.forget === 'salesforce') sfMe = null;
        await Promise.all([st.settings.useDat !== false ? boardToken('dat', 'full', !!msg.forget) : null, st.settings.useTruckstop !== false ? boardToken('truckstop', 'full', !!msg.forget) : null, sfLoads(), spotrId(true)]);
        sync('full');
      }
      const s2 = await getStore(); const sid = await spotrId(false);
      let spotr = null; if (sid) { try { const e = await chrome.management.get(sid); spotr = { name: e.name, version: e.version }; } catch (e) { /* */ } }
      return respond({ accounts: s2.accounts || {}, settings: s2.settings, spotr });
    }
    if (msg.type === 'BOARD_CHANGED') { // you just saved a change to a post on DAT / Truckstop: re-read your posts so the next reply has it
      clearTimeout(chgT1); clearTimeout(chgT2);
      chgT1 = setTimeout(() => sync('light'), 2500); chgT2 = setTimeout(() => sync('light'), 12000); // again once the board has finished saving
      return respond({ ok: true });
    }
    if (msg.type === 'BOARD_OPEN') { const r = await fromTabs(msg.site); if (r && r.ok) { await adopt(msg.site, r); sync('light'); } else if (r && r.error === 'login') await setAccount(msg.site, { ok: false, error: 'signed out' }); return respond({ ok: true }); }
    if (msg.type === 'GET_BOOK') {
      let st = await getStore();
      const stale = !st.bookAt || Date.now() - st.bookAt > (msg.maxAge || 90000);
      if (stale) { const job = sync('light'); if (!st.bookAt) { await Promise.race([job, sleep(4000)]); st = await getStore(); } } // first time: wait a moment, never long (the bar fills in when the sync lands)
      return respond({ book: st.book, bookAt: st.bookAt, status: st.bookStatus, settings: st.settings, customers: st.customers, rules: st.rules || null });
    }
    if (msg.type === 'SYNC') { const r = await sync(msg.mode || 'full'); const st = await getStore(); return respond(Object.assign({ book: st.book, bookAt: st.bookAt, status: st.bookStatus }, r)); }
    if (msg.type === 'SAVE_LOAD') { // a load you typed in the bar (not on the boards / not from SPOTR)
      const { manual = {} } = await chrome.storage.local.get('manual');
      const L = msg.load; L.uid = TR.uidOf(L); L.savedAt = new Date().toISOString();
      manual[L.uid] = L;
      // forget loads you saved more than 14 days ago
      Object.keys(manual).forEach(k => { if (Date.now() - new Date(manual[k].savedAt || 0) > 14 * 864e5) delete manual[k]; });
      await chrome.storage.local.set({ manual });
      await addToBook(L);
      return respond({ ok: true, uid: L.uid });
    }
    if (msg.type === 'SAVE_EDIT') { // your changes to a posted load (rate, hours, commodity...)
      const { edits = {} } = await chrome.storage.local.get('edits');
      edits[msg.uid] = Object.assign({}, edits[msg.uid], msg.edit, { at: Date.now() });
      Object.keys(edits).forEach(k => { if (Date.now() - (edits[k].at || 0) > 14 * 864e5) delete edits[k]; });
      await chrome.storage.local.set({ edits });
      const { book = [] } = await chrome.storage.local.get('book');
      const b = book.find(x => x.uid === msg.uid); if (b) { Object.assign(b, msg.edit, { edited: true }); await chrome.storage.local.set({ book }); }
      return respond({ ok: true });
    }
    if (msg.type === 'LOG_REPLY') {
      const { replies = [] } = await chrome.storage.local.get('replies');
      replies.unshift(Object.assign({ at: new Date().toISOString() }, msg.entry));
      await chrome.storage.local.set({ replies: replies.slice(0, 150) });
      return respond({ ok: true });
    }
    if (msg.type === 'CHECK_UPDATE') return respond(await checkForUpdate());
    if (msg.type === 'SAVE_SETTINGS') {
      const { settings = {} } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: Object.assign({}, TR.DEFAULTS, ACCOUNT_DEFAULTS, settings, msg.settings) });
      if (msg.resync) { await chrome.storage.session.remove('tok'); sfMe = null; sync('full'); }
      return respond({ ok: true });
    }
    respond(null);
  })().catch(e => respond({ ok: false, error: e.message }));
  return true;
});
async function addToBook(L) {
  const { book = [] } = await chrome.storage.local.get('book');
  const x = Object.assign({ boards: [], picks: [], drops: [], options: [], hours: { dat: null, ts: null } }, L, { src: 'manual' });
  const i = book.findIndex(b => b.uid === x.uid);
  if (i >= 0) book[i] = Object.assign(book[i], x); else book.unshift(x);
  await chrome.storage.local.set({ book });
}

// keep the book fresh while Outlook is open (quick check: never loads a board page in the background)
chrome.alarms.create('truckr-sync', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== 'truckr-sync') return;
  const tabs = await chrome.tabs.query({ url: ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*', 'https://outlook.live.com/*'] });
  if (!tabs.length && Date.now() - closrUp > 2 * 60000) return; // nothing to answer without Outlook open (1.1.28: or CLOSR's EMAILR)
  await sync('light');   /* 1.1.29: the every-minute check never signs in on its own (it used to every 10 minutes, which signed you out of DAT / Truckstop) */
});

chrome.runtime.onStartup.addListener(() => { sync('light'); });   /* 1.1.29: never signs in out of sight on its own */
chrome.storage.session.get('lastFull').then(r => { if (r && r.lastFull) lastFull = r.lastFull; }).catch(() => {});

// also sync on its own whenever Outlook, DAT One, Truckstop or Salesforce finishes loading in a tab,
// or you switch to your Outlook tab (a new post / new Salesforce load shows up without waiting for the minute)
const WATCH = /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft|one\.dat\.com|(main|app)\.truckstop\.com|[^/]*\.(lightning\.force|my\.salesforce)\.com)\//i;
let tabT = null;
const soon = () => { clearTimeout(tabT); tabT = setTimeout(() => sync('light'), 1500); };
chrome.tabs.onUpdated.addListener((id, info, tab) => { if (info.status === 'complete' && WATCH.test(tab.url || '')) soon(); });
chrome.tabs.onActivated.addListener(async ({ tabId }) => { try { const t = await chrome.tabs.get(tabId); if (/outlook/i.test(t.url || '')) soon(); } catch (e) { /* tab gone */ } });
chrome.runtime.onInstalled.addListener(async details => {
  if (details.reason === 'update') await chrome.storage.local.set({ justUpdated: { from: details.previousVersion, to: chrome.runtime.getManifest().version, at: Date.now() } });
  const { rules } = await chrome.storage.local.get('rules'); if (rules) TR.setRules(rules);
  // 1.1.5: dates on the PU / DEL lines are on by default now (you can still turn them off in the settings)
  const { settings } = await chrome.storage.local.get('settings');
  if (settings && !settings.datesOn) await chrome.storage.local.set({ settings: Object.assign({}, settings, { showDates: true, datesOn: true }) });
  // put the new version into Outlook tabs that are already open (no refresh needed)
  for (const cs of chrome.runtime.getManifest().content_scripts) {
    if (cs.world === 'MAIN') continue;
    const tabs = await chrome.tabs.query({ url: cs.matches });
    for (const t of tabs) chrome.scripting.executeScript({ target: { tabId: t.id }, files: cs.js }).catch(() => {});
  }
  sync('light');
});
chrome.storage.local.get('rules').then(({ rules }) => { if (rules) TR.setRules(rules); });

// Alt+Shift+T: reply to the carrier email that's open
chrome.commands.onCommand.addListener(async cmd => {
  if (cmd !== 'truckr-reply') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'REPLY_OPEN' }).catch(() => {});
});
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg || msg.type !== 'TRUCKR_USE_HERE' || !SITES[msg.site]) return;
  (async () => { await setElse(msg.site, false); const t = await boardToken(msg.site, 'full', 'here'); respond({ ok: !!(t && t.ok), error: t && t.error }); })();
  return true;
});   /* "Use it here": you chose this computer */
// ---------- CLOSR bridge: EMAILR (inside CLOSR) hands TRUCKR a carrier email; TRUCKR answers with the same reply it writes in Outlook ----------
const CLOSR_BR = 'http://127.0.0.1:47615'; let closrBrRunning = false; let closrUp = 0;   /* 1.1.28: CLOSR open = keep the load book fresh, like Outlook open does */
let closrBrGen = 0, closrBrBeat = 0;   /* 1.1.25: a request that never answers can't lock the bridge any more */
/* 1.1.30: a stronger link with CLOSR: emails are answered side by side (one slow board check never holds up the next carrier), a lost connection comes back
   in half a second instead of 5, an answer is sent again if CLOSR missed it, and CLOSR tells TRUCKR the moment SPOTR posts so your new load is known right away.
   Actions: hello {} -> {version, actions, posts, bookAt} | refresh {} -> re-reads your posts | (none) an email -> {reply, load, sure} */
const closrJobs = new Set();
async function closrBridgeLoop() { if (closrBrRunning && Date.now() - closrBrBeat < 70000) return; const gen = ++closrBrGen; closrBrRunning = true; let fails = 0;
  try { while (gen === closrBrGen) { while (closrJobs.size >= 4 && gen === closrBrGen) { closrBrBeat = Date.now(); await Promise.race([...closrJobs, sleep(5000)]); }
      closrBrBeat = Date.now(); let j = null; const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
      try { const r = await fetch(CLOSR_BR + '/bridge/next?tool=truckr&wait=20&v=' + chrome.runtime.getManifest().version, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('bridge'); closrUp = Date.now(); j = await r.json(); } catch (e) { clearTimeout(to); fails++; await new Promise(res => setTimeout(res, Math.min(5000, 250 * Math.pow(2, fails)))); continue; }
      clearTimeout(to); fails = 0; if (j && j.job) { closrBrBeat = Date.now(); const p = closrBridgeJob(j.job).catch(() => {}).then(() => closrJobs.delete(p)); closrJobs.add(p); } } } finally { if (gen === closrBrGen) closrBrRunning = false; } }
let closrSync = null; const closrFresh = ms => { if (!closrSync) closrSync = sync('light').catch(() => {}).finally(() => { closrSync = null; }); return Promise.race([closrSync, sleep(ms)]); };   /* one check at a time, shared */
/* 1.1.31: CLOSR's ZoomInfo buttons use the ZoomInfo page you already have open instead of adding another one. ZoomInfo addresses only. */
async function openInTab(url) { let u; try { u = new URL(String(url || '')); } catch (e) { return { ok: false, error: 'That is not a web address.' }; } if (u.protocol !== 'https:' || u.hostname !== 'app.zoominfo.com') return { ok: false, error: 'Only ZoomInfo pages can be opened this way.' };
  const tabs = (await chrome.tabs.query({ url: 'https://app.zoominfo.com/*' })).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)); let t = tabs[0], reused = !!t;
  if (t) { const loaded = !t.discarded && t.status === 'complete'; await chrome.tabs.update(t.id, { url: u.href, active: true }); if (loaded) { await sleep(150); try { await chrome.tabs.reload(t.id); } catch (e) {} } }   /* ZoomInfo's address only changes after the #, so the page is told to load it */
  else t = await chrome.tabs.create({ url: u.href, active: true });
  try { await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} return { ok: true, reused }; }
async function closrBridgeJob(job) { let out;
  try { let st = await chrome.storage.local.get(['book', 'bookAt', 'settings', 'customers', 'rules']); if (st.rules) TR.setRules(st.rules); const settings = Object.assign({}, TR.DEFAULTS, st.settings || {}); const m = job.msg || {};
    if (m.action === 'hello') out = { ok: true, name: 'TRUCKR', version: chrome.runtime.getManifest().version, actions: ['hello', 'refresh', 'preview', 'open'], posts: (st.book || []).length, bookAt: st.bookAt || 0 };
    else if (m.action === 'open') out = await openInTab(m.url);
    else if (m.action === 'refresh') { await closrFresh(20000); st = await chrome.storage.local.get(['book', 'bookAt']); out = { ok: true, posts: (st.book || []).length, bookAt: st.bookAt || 0 }; }
    else {
    const inq = TR.parseInquiry({ subject: m.subject || '', from: { email: m.addr || '', name: m.from || '' }, body: m.text || '' }, { customers: st.customers || [] });
    const pick = book => { const res = TR.match(inq, book || []); return { res, load: res.best || (res.ranked && res.ranked[0] && res.ranked[0].load) }; };
    let { res, load } = pick(st.book);
    /* 1.1.28: EMAILR in CLOSR doesn't keep Outlook open in Chrome, so the book can be old: no match or an old book = check DAT and Truckstop now, then match again */
    if (!load || Date.now() - (st.bookAt || 0) > 3 * 60000) { try { await closrFresh(15000); } catch (e) {} st = await chrome.storage.local.get(['book', 'bookAt', 'customers']); ({ res, load } = pick(st.book)); }
    if (!load) out = { ok: false, error: (st.book || []).length ? 'TRUCKR could not match this email to one of your posted loads.' : 'TRUCKR has no posted loads yet. Make sure SPOTR is on in Chrome and signed in to DAT and Truckstop.' };
    else out = { ok: true, reply: TR.buildReply(load, inq, settings), load: TR.laneText(load.origin, load.dest), sure: !!res.sure }; } } catch (e) { out = { ok: false, error: 'TRUCKR: ' + (e && e.message || e) }; }
  const body = JSON.stringify(Object.assign({ id: job.id }, out));
  for (const w of [0, 400, 1000, 2500]) { if (w) await sleep(w); try { const r = await fetch(CLOSR_BR + '/bridge/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); if (r.ok || (r.status >= 400 && r.status < 500)) break; } catch (e) {} } }
chrome.alarms.create('closr-bridge', { periodInMinutes: 0.5 }); chrome.alarms.onAlarm.addListener(a => { if (a && a.name === 'closr-bridge') closrBridgeLoop(); }); setTimeout(closrBridgeLoop, 500);
