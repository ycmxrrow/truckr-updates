/* TRUCKR Pro — background: keeps the load book (your live DAT + Truckstop posts) ready so carrier replies are instant. */
importScripts('lib/truckr.js', 'lib/pro-data.js', 'lib/boards.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const RULES_URL = 'https://raw.githubusercontent.com/ycmxrrow/truckr-updates/main/rules.json';
const GH_BUILD_URL = 'https://raw.githubusercontent.com/ycmxrrow/truckr-updates/main/build.json';

/* 2.0.0: one change at a time per saved list. Two answers landing together used to read the same list and the second one wiped out the first
   (both boards signing in at once, an edit saved while the posts were being read). */
const locks = {};
function lock(name, fn) { const p = (locks[name] || Promise.resolve()).then(() => fn()); locks[name] = p.catch(() => {}); return p; }
const within = (p, ms, error) => Promise.race([Promise.resolve(p).catch(e => ({ ok: false, error: e.message })), sleep(ms).then(() => ({ ok: false, error }))]);
async function getSettings() { const { settings } = await chrome.storage.local.get('settings'); return Object.assign({}, TR.DEFAULTS, ACCOUNT_DEFAULTS, settings || {}); }
async function getStore() {
  const s = await chrome.storage.local.get(['settings', 'manual', 'edits', 'book', 'bookAt', 'bookStatus', 'rules', 'spotrId', 'customers', 'accounts']);
  s.settings = Object.assign({}, TR.DEFAULTS, ACCOUNT_DEFAULTS, s.settings || {});
  s.manual = s.manual || {}; s.edits = s.edits || {}; s.book = s.book || []; s.customers = s.customers || [];
  return s;
}

// ---------- accounts: every DAT One, Truckstop and Salesforce sign-in TRUCKR reads from (Settings → Accounts) ----------
// tsOnlyMine off = also read teammates' posts on the shared Truckstop account (a load posted from another login, or
// "Post As" you from someone else's, is still found); your own posts always win a tie.
const ACCOUNT_DEFAULTS = { useDat: true, useTruckstop: true, useSalesforce: true, tsOnlyMine: false, hiddenPage: true, sfHost: '', sfTeam: true, myName: 'Collin Morrow', myEmail: 'collin@fidefreight.com' };
function setAccount(k, v) { return lock('accounts', async () => { const { accounts = {} } = await chrome.storage.local.get('accounts'); accounts[k] = Object.assign({}, accounts[k], v, { at: Date.now() }); await chrome.storage.local.set({ accounts }); return accounts; }); }
const SITES = { dat: { label: 'DAT One', url: 'https://one.dat.com/my-shipments', host: /^https:\/\/one\.dat\.com\//i }, truckstop: { label: 'Truckstop', url: 'https://main.truckstop.com/app/loads/my-loads', host: /^https:\/\/(main|app)\.truckstop\.com\//i } };
const tokWait = {};
async function cachedTok(site) { const { tok = {} } = await chrome.storage.session.get('tok'); const t = tok[site]; return t && (!t.exp || t.exp > Date.now() + 60000) ? t : null; }
function saveTok(site, v) { return lock('tok', async () => { const { tok = {} } = await chrome.storage.session.get('tok'); tok[site] = v; await chrome.storage.session.set({ tok }); }); }
function forgetToken(site) { return lock('tok', async () => { const { tok = {} } = await chrome.storage.session.get('tok'); delete tok[site]; await chrome.storage.session.set({ tok }); }); }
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
function setElse(site, on) { return lock('else', async () => { const m = await elseMap(); if (on) m[site] = Date.now(); else delete m[site]; try { await chrome.storage.local.set({[ELSE_K]: m}); } catch (e) {} }); }
async function adopt(site, r) { await setElse(site, false);   /* you're using it on this computer */
  const v = { ok: true, jwt: r.jwt, tok: r.tok, user: r.user, exp: r.exp || 0, at: Date.now() };
  await saveTok(site, v);
  try { const who = site === 'dat' ? await Promise.race([BOARDS.datWho(v.tok, v.user), sleep(8000).then(() => { throw new Error('slow'); })]) : BOARDS.tsWho(v.jwt); await setAccount(site, { ok: true, error: '', who }); } catch (e) { await setAccount(site, { ok: true, error: '' }); }
  return v;
}
async function boardToken(site, mode, force) {
  if (!force) { const c = await cachedTok(site); if (c) return c; }
  if (tokWait[site]) return tokWait[site];
  tokWait[site] = (async () => {
    const S = await getSettings();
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
  const S = await getSettings();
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
/* 2.0.0: SPOTR is called "SPOTR Pro" now. Looked up by name every time (Pro first, never "SPOTR CoWork"), so a new copy of SPOTR is found by itself. */
async function spotrIds() {
  const { spotrId: cached } = await chrome.storage.local.get('spotrId');
  let all; try { all = await chrome.management.getAll(); } catch (e) { return cached ? [{ id: cached, name: 'SPOTR', version: '' }] : []; }
  const rank = e => (/pro$/i.test(e.name.trim()) ? 2 : 0) + (e.id === cached ? 1 : 0);
  return all.filter(e => e.enabled && e.type === 'extension' && /^SPOTR( Pro)?$/i.test(String(e.name || '').trim())).sort((a, b) => rank(b) - rank(a)).map(e => ({ id: e.id, name: e.name, version: e.version }));
}
async function keepSpotrId(id) { const { spotrId: cached } = await chrome.storage.local.get('spotrId'); if (cached !== id) await chrome.storage.local.set({ spotrId: id }); }
async function spotrId() { const [s] = await spotrIds(); if (!s) return null; await keepSpotrId(s.id); return s.id; }
async function spotrInfo() { const [s] = await spotrIds(); return s ? { name: s.name, version: s.version } : null; }
async function askSpotr(msg, timeout) {
  const ids = await spotrIds(), OLD = 'SPOTR needs v1.37.5 or newer (click Check for updates in SPOTR)'; let error = 'SPOTR did not answer';
  if (!ids.length) return { ok: false, error: 'SPOTR not found. Load SPOTR in Chrome (chrome://extensions) and make sure it is turned on.' };
  for (const s of ids.length > 1 ? ids : [ids[0], ids[0]]) {
    try {
      const r = await Promise.race([chrome.runtime.sendMessage(s.id, Object.assign({ app: 'TRUCKR' }, msg)), sleep(timeout || 40000).then(() => ({ ok: false, error: 'SPOTR took too long' }))]);
      if (r) { await keepSpotrId(s.id); return r; }
      error = OLD;
    } catch (e) { error = /receiving end|not exist/i.test(e.message) ? OLD : e.message; }
    if (ids.length === 1) await sleep(400);   /* SPOTR may be starting up */
  }
  return { ok: false, error };
}

// ---------- Salesforce: your loads, straight from your normal Salesforce sign-in (read-only) ----------
const SF_API = 'v60.0';
async function sfSession() {
  const all = await chrome.cookies.getAll({ name: 'sid' }).catch(() => []);
  const S = await getSettings();
  let c = all.filter(x => /\.my\.salesforce\.com$/i.test(x.domain) && x.value);
  const want = String(S.sfHost || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (want) c = c.filter(x => x.domain.replace(/^\./, '').toLowerCase() === want);
  else { const prod = c.filter(x => !/--/.test(x.domain)); if (prod.length) c = prod; }
  c.sort((a, b) => (b.expirationDate || 0) - (a.expirationDate || 0));
  if (!c.length) return null;
  return { host: c[0].domain.replace(/^\./, ''), sid: c[0].value };
}
async function sfGet(sess, path, ms) {
  const r = await fetch(`https://${sess.host}${path}`, { headers: { Authorization: 'Bearer ' + sess.sid, Accept: 'application/json' }, signal: AbortSignal.timeout(ms || 20000) });   /* 2.0.0: a Salesforce page that never answers can't freeze the sync */
  if (r.status === 401) { const e = new Error('Salesforce sign-in expired. Open Salesforce in a tab.'); e.code = 'login'; throw e; }
  if (!r.ok) throw new Error('Salesforce ' + r.status + ' ' + (await r.text()).slice(0, 160));
  return r.json();
}
const SF_FIELDS = 'Id, Name, rtms__Load_Status__c, Origin_City__c, Origin_State__c, Destination_City__c, Destination_State__c, rtms__Expected_Ship_Date2__c, rtms__Expected_Delivery_Date2__c, rtms__Total_Weight__c, Length__c, rtms__Linear_Feet__c, rtms__Cargo_Summary__c, rtms__Load_Posting_Description__c, rtms__Offer_Rate__c, rtms__Max_Pay_Amount__c, Equipment_Type_Read_Only__c, Partial_Load__c, rtms__Team__c, rtms__Hazardous_Materials__c, OD__c, rtms__Customer__r.Name, CreatedBy.Name, LastModifiedDate, (SELECT rtms__Number__c, rtms__City_Index__c, rtms__State_Index__c, rtms__Is_Pickup__c, rtms__Expected_Date__c, rtms__Shipping_Receiving_Hours__c, rtms__Appointment_Time__c FROM rtms__Stops__r ORDER BY rtms__Number__c)';
const soqlText = s => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
let sfMe = null;
async function sfLoads() {
  const sess = await sfSession();
  if ((await getSettings()).useSalesforce === false) return null;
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
  if (!lanes.length || (await getSettings()).sfTeam === false) return null;
  const sess = await sfSession(); if (!sess) return null;
  const conds = lanes.slice(0, 25).map(l => `(Origin_City__c = '${soqlText(l.o.city)}' AND Destination_City__c = '${soqlText(l.d.city)}')`).join(' OR ');
  try {
    const q = `SELECT ${SF_FIELDS} FROM rtms__Load__c WHERE rtms__Expected_Ship_Date2__c >= LAST_N_DAYS:4 AND (${conds}) ORDER BY CreatedDate DESC LIMIT 100`;
    const j = await sfGet(sess, `/services/data/${SF_API}/query?q=${encodeURIComponent(q)}`);
    return { ok: true, host: sess.host, loads: j.records || [] };
  } catch (e) { return { ok: false, error: e.message }; }
}

// the last good answers, for when a quick check can't reach a board or Salesforce this time. Kept in memory: rewriting them on disk every minute made every
// open Outlook tab carry them too. A copy goes to disk every few minutes so an update doesn't lose it.
let diskAt = 0, sampleAt = 0;
async function lastGood() {
  const live = {}, a = await chrome.storage.local.get('lastLive').catch(() => ({})), b = await chrome.storage.session.get(['lastLive', 'lastSf', 'sampleAt']).catch(() => ({}));
  [a.lastLive, b.lastLive].forEach(m => Object.entries(m || {}).forEach(([k, v]) => { if (v && v.v && (!live[k] || v.at >= live[k].at)) live[k] = v; }));
  Object.values(a.lastLive || {}).forEach(v => { if (v && v.at > diskAt) diskAt = v.at; }); if (b.sampleAt > sampleAt) sampleAt = b.sampleAt;
  return { live, sf: b.lastSf || null };
}
async function keepGood(live, sf) {
  const v = { lastLive: live }; if (sf) v.lastSf = sf;
  try { await chrome.storage.session.set(v); } catch (e) { /* too big for memory: the copy on disk is used */ diskAt = 0; }
  if (Date.now() - diskAt > 4 * 60000) { diskAt = Date.now(); await chrome.storage.local.set({ lastLive: live }).catch(() => {}); }
}
// how many posts should come down (Salesforce says covered or cancelled): a small number on TRUCKR's icon, nothing when there are none
function badge(book) {
  try {
    const n = TRP.stats([], book).takeDown;
    chrome.action.setBadgeBackgroundColor({ color: '#e31937' }); if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ color: '#ffffff' });
    chrome.action.setBadgeText({ text: n ? String(n) : '' });
    chrome.action.setTitle({ title: n ? `TRUCKR Pro: ${n === 1 ? '1 post' : n + ' posts'} to take down, covered or cancelled in Salesforce` : 'TRUCKR Pro' });
  } catch (e) { /* no icon yet */ }
}

let syncing = null, syncMode = '', fullNext = null;
/* one sync at a time, shared by everyone who asks. 2.0.0: clicking Sync while a quick check runs now gets its own full sync right after (it used to be dropped) */
function sync(mode, auto) {
  if (syncing) {
    if (mode !== 'full' || syncMode === 'full') return syncing;
    if (auto) return syncing; /* the popup asking on its own never adds a sign-in check */
    if (!fullNext) fullNext = syncing.then(() => { fullNext = null; return sync('full'); });
    return fullNext;
  }
  syncMode = mode || 'light';
  syncing = syncRun(mode).catch(e => ({ ok: false, error: e.message })).finally(() => { syncing = null; });
  return syncing;
}
async function syncRun(mode) {
  const t0 = Date.now();
  const live = mode === 'none' ? null : (mode || 'light');
  /* a board your other computer is using: nobody on this computer signs back in to it (SPOTR's hidden page included), or the two computers keep kicking each other off */
  const away = await elseMap(); const awayAny = Object.keys(away).length > 0;
  const spotrLive = live ? (awayAny ? 'light' : live) : false;
  const boardMs = live === 'full' ? 120000 : 60000;
  const [r0, sf0, ownDat, ownTs] = await Promise.all([within(askSpotr({ type: 'TRUCKR_LOADS', live: spotrLive }, mode === 'full' && !awayAny ? 60000 : 30000), 125000, 'SPOTR took too long'), within(sfLoads(), 60000, 'Salesforce took too long'),
    live ? within(boardLive('dat', live), boardMs, 'timeout') : null, live ? within(boardLive('truckstop', live), boardMs, 'timeout') : null]);
  const spotrOk = !!(r0 && r0.ok), good = await lastGood();
  // Salesforce signed out for a moment: the last list (up to 30 minutes old) still says which loads are covered
  const sfOld = sf0 && !sf0.ok && good.sf && Date.now() - good.sf.at < 30 * 60000 ? good.sf.v : null, sf = sfOld || sf0;
  // SPOTR down: TRUCKR's own board reads still answer carriers
  const r = Object.assign({ ok: true, posts: [], live: {}, equipment: [], options: [], customers: [] }, spotrOk ? r0 : {}, { salesforce: sf, spotrDown: !spotrOk, spotrError: spotrOk ? '' : (r0 && r0.error) || '' });
  r.live = Object.assign({}, r.live);
  [['dat', ownDat], ['truckstop', ownTs]].forEach(([k, own]) => { const m = mergeLive(k, r.live[k], own); if (m) r.live[k] = m; });
  const status = { mode: mode || 'light', at: new Date().toISOString(), ms: 0, spotr: spotrOk ? r0.version : null, error: r.spotrError, live: {}, sf: sf0 ? (sf0.ok ? { ok: true, n: sf0.loads.length } : Object.assign({ ok: false, error: sf0.error || '' }, sfOld ? { cached: true, n: sfOld.loads.length } : {})) : null };
  Object.entries(r.live).forEach(([k, v]) => { status.live[k] = v && v.ok ? { ok: true, n: (v.loads || []).length } : { ok: false, error: (v && v.error) || 'no answer' }; if (v && v.ok && v.via) status.live[k].via = v.via; });
  const keep = {}; Object.entries(r.live).forEach(([k, v]) => { if (v && v.ok) keep[k] = { at: Date.now(), v }; });
  // keep the last good board list when a quick ("light") check couldn't reach a board this time
  Object.keys(good.live).forEach(k => { const g = good.live[k]; if (!(r.live[k] && r.live[k].ok) && Date.now() - g.at < 10 * 60000) { r.live[k] = g.v; status.live[k] = { ok: true, cached: true, n: (g.v.loads || []).length, error: (status.live[k] && status.live[k].error) || '' }; } });
  if (Object.keys(keep).length || (sf0 && sf0.ok)) await keepGood(Object.assign({}, good.live, keep), sf0 && sf0.ok ? { at: Date.now(), v: sf0 } : null);
  // nothing answered at all (offline, laptop just woke up): keep the loads TRUCKR already has instead of an empty list
  if (!spotrOk && !(sf && sf.ok) && !Object.values(r.live).some(v => v && v.ok)) {
    status.ms = Date.now() - t0;
    await chrome.storage.local.set({ bookStatus: status });
    return { ok: false, error: status.error || 'Nothing answered', status };
  }
  // posts no Salesforce load of yours matched: find them under a teammate's name too
  const lanes = TR.buildBook(r, await getStore()).filter(b => !b.sf && b.src !== 'salesforce' && b.origin && b.dest).map(b => ({ o: b.origin, d: b.dest }));
  const team = await sfTeam(lanes.filter((l, i) => lanes.findIndex(x => TR.samePlace(x.o, l.o) && TR.samePlace(x.d, l.d)) === i));
  if (team && team.ok && team.loads.length) { r.salesforceTeam = team; status.sfTeam = team.loads.length; }
  // a sample of what each board sent, for fixing field mapping if DAT / Truckstop change their data (once an hour is plenty)
  const sample = {}; if (mode === 'full' || Date.now() - sampleAt > 36e5) Object.entries(r.live).forEach(([k, v]) => { if (v && v.loads && v.loads[0]) sample[k] = JSON.stringify(v.loads[0]).slice(0, 6000); });
  /* the list is put together with what's saved right now, so an edit or a load you saved while the boards were being read is in it */
  const n = await lock('book', async () => {
    const st = await getStore(), book = TR.buildBook(r, st);
    // everyone SPOTR treats as a customer. SPOTR down, or it knows nobody yet: the ones TRUCKR already knows stay
    const now = (r.posts || []).map(p => (p.senderEmail || '').toLowerCase()).concat(spotrOk ? r.customers || [] : []).filter(Boolean);
    const customers = [...new Set(spotrOk && (r.customers || []).length ? now : now.concat(st.customers))];
    status.ms = Date.now() - t0; status.n = book.length;
    const v = { book, bookAt: Date.now(), bookStatus: status, customers };
    try { await chrome.storage.local.set(Object.keys(sample).length ? Object.assign({ boardSample: sample }, v) : v); if (Object.keys(sample).length) { sampleAt = Date.now(); chrome.storage.session.set({ sampleAt }).catch(() => {}); } }
    catch (e) { await chrome.storage.local.remove(['boardSample', 'lastLive']); await chrome.storage.local.set(v); }   /* storage full: the spare copies go first */
    badge(book); return book.length;
  });
  /* 1.1.29: a quick check that can't reach a board no longer signs it back in out of sight on its own (that kept signing you out of DAT / Truckstop).
     It waits for a DAT / Truckstop tab, or for you to click Sync in TRUCKR */
  return { ok: true, n, status };
}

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
  if (!msg || msg.target === 'truckrc-offscreen') return; // for the hidden page
  if (msg.type === 'TRUCKR_USE_HERE') return; // answered below, once the sign-in is back
  (async () => {
    if (msg.type === 'ACCOUNTS') { // Settings → Accounts: check every sign-in now
      const st = await getStore();
      if (msg.check) {
        if (msg.forget) await forgetToken(msg.forget);
        if (msg.forget === 'salesforce') sfMe = null;
        await Promise.all([st.settings.useDat !== false ? boardToken('dat', 'full', !!msg.forget) : null, st.settings.useTruckstop !== false ? boardToken('truckstop', 'full', !!msg.forget) : null, sfLoads(), spotrId()]);
        sync('full');
      }
      const s2 = await getStore();
      return respond({ accounts: s2.accounts || {}, settings: s2.settings, spotr: await spotrInfo() });
    }
    if (msg.type === 'BOARD_CHANGED') { // you just saved a change to a post on DAT / Truckstop: re-read your posts so the next reply has it
      clearTimeout(chgT1); clearTimeout(chgT2);
      chgT1 = setTimeout(() => sync('light'), 2500); chgT2 = setTimeout(() => (syncing || Promise.resolve()).then(() => sync('light')), 12000); // again once the board has finished saving
      return respond({ ok: true });
    }
    if (msg.type === 'BOARD_OPEN') { const r = await fromTabs(msg.site); if (r && r.ok) { await adopt(msg.site, r); sync('light'); } else if (r && r.error === 'login') await setAccount(msg.site, { ok: false, error: 'signed out' }); return respond({ ok: true }); }
    if (msg.type === 'GET_BOOK') {
      let st = await getStore();
      const stale = !st.bookAt || Date.now() - st.bookAt > (msg.maxAge || 90000);
      if (stale) { const job = sync('light'); if (!st.bookAt) { await Promise.race([job, sleep(4000)]); st = await getStore(); } } // first time: wait a moment, never long (the bar fills in when the sync lands)
      return respond({ book: st.book, bookAt: st.bookAt, status: st.bookStatus, settings: st.settings, customers: st.customers, rules: st.rules || null });
    }
    if (msg.type === 'SYNC') { const r = await sync(msg.mode || 'full', !!msg.auto); const st = await getStore(); return respond(Object.assign({ book: st.book, bookAt: st.bookAt, status: st.bookStatus }, r)); }
    if (msg.type === 'SAVE_LOAD') { // a load you typed in the bar (not on the boards / not from SPOTR)
      const L = msg.load; L.uid = TR.uidOf(L); L.savedAt = new Date().toISOString();
      await lock('manual', async () => {
        const { manual = {} } = await chrome.storage.local.get('manual');
        manual[L.uid] = L;
        // forget loads you saved more than 14 days ago
        Object.keys(manual).forEach(k => { if (Date.now() - new Date(manual[k].savedAt || 0) > 14 * 864e5) delete manual[k]; });
        await chrome.storage.local.set({ manual });
      });
      await addToBook(L);
      return respond({ ok: true, uid: L.uid });
    }
    if (msg.type === 'SAVE_EDIT') { // your changes to a posted load (rate, hours, commodity...)
      await lock('edits', async () => {
        const { edits = {} } = await chrome.storage.local.get('edits');
        edits[msg.uid] = Object.assign({}, edits[msg.uid], msg.edit, { at: Date.now() });
        Object.keys(edits).forEach(k => { if (Date.now() - (edits[k].at || 0) > 14 * 864e5) delete edits[k]; });
        await chrome.storage.local.set({ edits });
      });
      await lock('book', async () => {
        const { book = [] } = await chrome.storage.local.get('book');
        const b = book.find(x => x.uid === msg.uid); if (b) { Object.assign(b, msg.edit, { edited: true }, msg.edit && msg.edit.rate ? { rateEdited: true } : {}); await chrome.storage.local.set({ book }); badge(book); }
      });
      return respond({ ok: true });
    }
    if (msg.type === 'LOG_REPLY') {
      await lock('replies', async () => {
        const { replies = [] } = await chrome.storage.local.get('replies');
        replies.unshift(Object.assign({ at: new Date().toISOString() }, msg.entry));
        await chrome.storage.local.set({ replies: replies.slice(0, 150) });
      });
      return respond({ ok: true });
    }
    if (msg.type === 'INQUIRY_SEEN') { // a carrier's email about one of your posts was opened
      if (!msg.entry || !msg.entry.key) return respond({ ok: false, error: 'no entry' });
      const log = await ledger(l => TRP.upsert(l, msg.entry)); return respond({ ok: true, entry: log.find(e => e.key === msg.entry.key) || null });
    }
    if (msg.type === 'INQUIRY_ACT') { // what you answered
      const log = await ledger(l => TRP.act(l, msg.key, msg.action, msg.amount)); const e = log.find(x => x.key === msg.key) || null; return respond({ ok: !!e, entry: e });
    }
    if (msg.type === 'MUTE') return respond(await mute(msg));
    if (msg.type === 'CARRIER_LOOKUP') return respond(await carrierLookup(msg));
    if (msg.type === 'PRO_STATE') {
      const st = await getStore(), x = await chrome.storage.local.get(['carrierLog', 'muted']);
      return respond({ version: chrome.runtime.getManifest().version, book: st.book, bookAt: st.bookAt || 0, status: st.bookStatus || null, accounts: st.accounts || {}, settings: st.settings, spotr: await spotrInfo(), log: TRP.prune(x.carrierLog), away: await elseMap(), muted: Object.assign({ convs: {}, senders: {} }, x.muted) });
    }
    if (msg.type === 'CHECK_UPDATE') return respond(await checkForUpdate());
    if (msg.type === 'SAVE_SETTINGS') {
      await lock('settings', async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: Object.assign({}, TR.DEFAULTS, ACCOUNT_DEFAULTS, settings, msg.settings) }); });
      if (msg.resync) { await chrome.storage.session.remove('tok'); sfMe = null; sync('full'); }
      return respond({ ok: true });
    }
    respond(null);
  })().catch(e => respond({ ok: false, error: e.message }));
  return true;
});
function addToBook(L) {
  return lock('book', async () => {
    const { book = [] } = await chrome.storage.local.get('book');
    const x = Object.assign({ boards: [], picks: [], drops: [], options: [], hours: { dat: null, ts: null } }, L, { src: 'manual' });
    const i = book.findIndex(b => b.uid === x.uid);
    if (i >= 0) book[i] = Object.assign(book[i], x); else book.unshift(x);
    await chrome.storage.local.set({ book });
  });
}

// ---------- the carrier log (storage key carrierLog) + muted threads and senders ----------
// every change waits its turn; a burst of them is read once and written once
let ledgerOps = [], ledgerBusy = false;
function ledger(op) { return new Promise((res, rej) => { ledgerOps.push({ op, res, rej }); if (!ledgerBusy) ledgerRun(); }); }
async function ledgerRun() {
  ledgerBusy = true;
  while (ledgerOps.length) {
    const batch = ledgerOps.splice(0);
    try {
      const { carrierLog } = await chrome.storage.local.get('carrierLog'); const was = Array.isArray(carrierLog) ? carrierLog : []; let log = was;
      batch.forEach(b => { try { log = b.op(log); } catch (e) { b.err = e; } });
      if (log !== was) await chrome.storage.local.set({ carrierLog: TRP.prune(log) });
      batch.forEach(b => b.err ? b.rej(b.err) : b.res(log));
    } catch (e) { batch.forEach(b => b.rej(e)); }
  }
  ledgerBusy = false;
}
function mute(msg) {
  return lock('muted', async () => {
    const { muted: m } = await chrome.storage.local.get('muted'); const muted = { convs: Object.assign({}, m && m.convs), senders: Object.assign({}, m && m.senders) };
    const set = (map, k) => { if (!k) return; if (msg.on === false) delete map[k]; else map[k] = Date.now(); };
    set(muted.convs, String(msg.conv || '')); set(muted.senders, String(msg.sender || '').trim().toLowerCase());
    Object.keys(muted.convs).forEach(k => { if (Date.now() - muted.convs[k] > 90 * 864e5) delete muted.convs[k]; });
    await chrome.storage.local.set({ muted }); return { ok: true, muted };
  });
}

// ---------- who is this carrier? Read from Salesforce with the sign-in you already have (never changes anything) ----------
// Carriers are Accounts (TMS type "Carrier (Ground)"); MC, DOT, approval and Highway status sit on their Transportation Profile.
const CARR_P = 'rtms__Transportation_Profile__r.';
const CARR_LAST = "(SELECT Origin_City__c, Origin_State__c, Destination_City__c, Destination_State__c, rtms__Expected_Ship_Date2__c FROM rtms__Carrier_Loads__r WHERE rtms__Load_Status__c IN ('Dispatched', 'In Transit', 'Delivered', 'Completed') AND rtms__Expected_Ship_Date2__c <= TODAY ORDER BY rtms__Expected_Ship_Date2__c DESC LIMIT 1)";
const CARR_BASE = ['Id', 'Name', CARR_P + 'rtms__MC_Number__c', CARR_P + 'rtms__USDOT_Number__c', CARR_P + 'rtms__Carrier_Review_Status__c', CARR_P + 'rtms__Blocked_Carrier__c'];
const CARR_MORE = ['Carrier_Load_Count__c', CARR_P + 'Highway_Connection_Status__c', CARR_P + 'Has_Expired_Auto_Cargo_Policy__c'];
const CARR_TYPE = "rtms__TMS_Type__c INCLUDES ('Carrier (Ground)')";
let carrPlain = false; const carrWait = {};
const numOnly = v => { const d = String(v == null ? '' : v).replace(/\D/g, '').replace(/^0+/, ''); return d.length >= 2 && d.length <= 8 ? d : ''; };
const inList = a => [...new Set(a)].map(x => `'${soqlText(x)}'`).join(', ');
const sfq = (sess, q, ms) => sfGet(sess, `/services/data/${SF_API}/query?q=${encodeURIComponent(q)}`, ms);
async function carrRows(sess, where) {
  const q = plain => `SELECT ${CARR_BASE.concat(plain ? [] : CARR_MORE).join(', ')}, ${CARR_LAST} FROM Account WHERE ${CARR_TYPE} AND ${where}${plain ? '' : ' ORDER BY Carrier_Load_Count__c DESC NULLS LAST'} LIMIT 5`;
  if (!carrPlain) { try { return (await sfq(sess, q(false), 7000)).records || []; } catch (e) { if (!/INVALID_FIELD/i.test(e.message)) throw e; carrPlain = true; } }   /* a field isn't there, or you can't see it: ask for less */
  return (await sfq(sess, q(true), 7000)).records || [];
}
async function carrFind(sess, w) {
  if (w.mc) { const p = w.mc.padStart(6, '0'), r = await carrRows(sess, `${CARR_P}rtms__MC_Number__c IN (${inList(['MC' + w.mc, 'MC' + p, w.mc, p])})`); if (r.length) return { by: 'mc', rows: r }; }
  if (w.dot) { const r = await carrRows(sess, `${CARR_P}rtms__USDOT_Number__c IN (${inList([w.dot, w.dot.padStart(7, '0'), w.dot.padStart(8, '0')])})`); if (r.length) return { by: 'dot', rows: r }; }
  if (!w.email) return null;
  const ids = list => [...new Set(list.map(c => c.AccountId).filter(x => /^[A-Za-z0-9]{15,18}$/.test(x || '')))].slice(0, 20);
  const one = ids((await sfq(sess, `SELECT AccountId FROM Contact WHERE Email = '${soqlText(w.email)}' AND AccountId != null LIMIT 20`, 7000)).records || []);
  if (one.length) { const r = await carrRows(sess, `Id IN (${inList(one)})`); if (r.length) return { by: 'email', rows: r }; }
  const dom = TRP.companyDomain(w.email); if (!dom) return null;   /* gmail, yahoo...: the address alone says nothing about the company */
  const found = await sfGet(sess, `/services/data/${SF_API}/search/?q=${encodeURIComponent(`FIND {"${dom.replace(/-/g, '\\-')}"} IN EMAIL FIELDS RETURNING Contact(Email, AccountId WHERE AccountId != null LIMIT 50)`)}`, 7000);
  const same = ids((found.searchRecords || []).filter(c => String(c.Email || '').toLowerCase().endsWith('@' + dom))); if (!same.length) return null;
  const r = await carrRows(sess, `Id IN (${inList(same)})`);
  return new Set(r.map(a => numOnly((a.rtms__Transportation_Profile__r || {}).rtms__MC_Number__c) || a.Id)).size === 1 ? { by: 'domain', rows: r } : null;   /* an address shared by several carriers can't say which one */
}
function carrAnswer(sess, w, hit) {
  const prof = a => a.rtms__Transportation_Profile__r || {}, banned = a => prof(a).rtms__Blocked_Carrier__c === true || /^do not use$/i.test(prof(a).Highway_Connection_Status__c || '');
  const a = hit.rows.find(banned) || hit.rows[0], P = prof(a), rs = String(P.rtms__Carrier_Review_Status__c || ''), hw = String(P.Highway_Connection_Status__c || '');
  const status = banned(a) ? 'do not use' : /^approved$/i.test(rs) ? 'approved' : /^rejected$/i.test(rs) ? 'rejected' : 'not set up';
  const mc = numOnly(P.rtms__MC_Number__c), dot = numOnly(P.rtms__USDOT_Number__c), notes = [];
  if (w.mc && mc && w.mc !== mc) notes.push('The MC in this email is not the one Salesforce has for them, check it.');
  else if (w.dot && dot && w.dot !== dot) notes.push('The DOT in this email does not match their MC, check it.');
  if (status === 'do not use') notes.push(/^do not use$/i.test(hw) ? 'Marked do not use in Highway.' : 'Blocked in Salesforce.');
  else if (status === 'rejected') notes.push('Rejected in Salesforce. They need approval again before you can book them.');
  else if (status === 'not set up') notes.push('Not set up yet. They need to finish onboarding.');
  else if (/^needs to onboard$/i.test(hw)) notes.push('Approved, but they still need to onboard in Highway.');
  if (status === 'approved' && P.Has_Expired_Auto_Cargo_Policy__c === true) notes.push('Salesforce shows an expired insurance policy, check it.');
  const L = ((a.rtms__Carrier_Loads__r || {}).records || [])[0] || null, n = a.Carrier_Load_Count__c;
  return { ok: true, found: true, name: a.Name || '', mc, dot, status, loads: typeof n === 'number' ? n : carrPlain || L ? null : 0, lastLoad: (L && L.rtms__Expected_Ship_Date2__c) || '',
    lastLane: L && L.Origin_City__c && L.Destination_City__c ? TR.laneText({ city: L.Origin_City__c, state: L.Origin_State__c }, { city: L.Destination_City__c, state: L.Destination_State__c }) : '', url: `https://${sess.host}/lightning/r/Account/${a.Id}/view`, note: notes.join(' '), by: hit.by };
}
const CARR_NONE = { ok: false, found: false, name: '', mc: '', dot: '', status: '', loads: null, lastLoad: '', lastLane: '', url: '', note: '', by: '' };
async function carrierLookup(msg) {
  const mail = String(msg.email || '').trim().toLowerCase(), w = { mc: numOnly(msg.mc), dot: numOnly(msg.dot), email: /^[a-z0-9._%+'&-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(mail) ? mail : '' };
  if (!w.mc && !w.dot && !w.email) return Object.assign({}, CARR_NONE);
  const key = [w.mc, w.dot, w.email].join('|');
  const { carr = {} } = await chrome.storage.session.get('carr').catch(() => ({})); const c = carr[key];
  if (c && Date.now() - c.at < (c.v.found ? 2 * 36e5 : 10 * 60000)) return c.v;
  if (!carrWait[key]) carrWait[key] = (async () => {
    if ((await getSettings()).useSalesforce === false) return CARR_NONE;
    const sess = await sfSession(); if (!sess) return CARR_NONE;
    const hit = await carrFind(sess, w);
    const v = hit ? carrAnswer(sess, w, hit) : Object.assign({}, CARR_NONE, { ok: true, mc: w.mc, dot: w.dot }, w.mc || w.dot ? { status: 'not set up', note: 'Not in Salesforce yet. They need to be set up before you can book them.' } : {});
    await lock('carr', async () => {   /* kept in memory only, gone when Chrome closes */
      const { carr: all = {} } = await chrome.storage.session.get('carr'); all[key] = { at: Date.now(), v };
      Object.keys(all).sort((x, y) => all[y].at - all[x].at).slice(200).forEach(k => delete all[k]); await chrome.storage.session.set({ carr: all });
    }).catch(() => {});
    return v;
  })().catch(() => CARR_NONE).finally(() => { delete carrWait[key]; });
  return Promise.race([carrWait[key], sleep(8000).then(() => CARR_NONE)]);   /* slow: the bar goes on without it, and the answer is ready next time */
}

/* 2.0.0: a timer is only set when it's missing. Setting it again on every wake-up pushed the next check back each time. */
async function keepAlarm(name, mins) { try { const a = await chrome.alarms.get(name); if (!a || a.periodInMinutes !== mins) await chrome.alarms.create(name, { periodInMinutes: mins }); } catch (e) { chrome.alarms.create(name, { periodInMinutes: mins }); } }
// keep the book fresh while Outlook is open (quick check: never loads a board page in the background)
keepAlarm('truckr-sync', 1);
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== 'truckr-sync') return;
  const tabs = await chrome.tabs.query({ url: ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*', 'https://outlook.live.com/*'] });
  if (!tabs.length && Date.now() - closrUp > 2 * 60000) return; // nothing to answer without Outlook open (1.1.28: or CLOSR's EMAILR)
  await sync('light');   /* 1.1.29: the every-minute check never signs in on its own (it used to every 10 minutes, which signed you out of DAT / Truckstop) */
});

chrome.runtime.onStartup.addListener(() => { sync('light'); });   /* 1.1.29: never signs in out of sight on its own */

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
    const tabs = await chrome.tabs.query({ url: cs.matches });   /* the files go in together, in the manifest's order */
    for (const t of tabs) if (!t.discarded) chrome.scripting.executeScript({ target: { tabId: t.id }, files: cs.js }).catch(() => {});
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
  (async () => { await setElse(msg.site, false); const t = await boardToken(msg.site, 'full', 'here'); respond({ ok: !!(t && t.ok), error: t && t.error }); })().catch(e => respond({ ok: false, error: e.message }));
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
/* 2.0.0: extra fields for CLOSR next to the reply (an older CLOSR ignores them): whether TRUCKR is sure this is a carrier asking about a post, and the other answers */
function closrExtras(inq, res, load, st, settings, m) {
  const x = {};
  try { if (TR.gate) { const g = TR.gate(Object.assign({ body: m.text || '' }, inq), res, { book: st.book || [], muted: st.muted || { convs: {}, senders: {} }, now: Date.now(), to: null, hasAttachment: null }); if (g) x.gate = { show: !!g.show, why: g.why || '', code: g.code || '', score: g.score || 0 }; } } catch (e) { /* the reply still goes */ }
  try { if (TR.quickReplies) x.quick = TR.quickReplies(load, inq, settings, {}).filter(q => q.k !== 'accept' || !(load.covered || load.cancelled || TRP.ask(load, inq).over)).map(q => ({ k: q.k, label: q.label, text: q.text, need: q.need || '' })); } catch (e) { /* the reply still goes */ }
  try { x.counters = TRP.counter(load, inq); } catch (e) { /* the reply still goes */ }
  return x;
}
async function closrBridgeJob(job) { let out;
  try { let st = await chrome.storage.local.get(['book', 'bookAt', 'settings', 'customers', 'rules', 'muted']); if (st.rules) TR.setRules(st.rules); const settings = Object.assign({}, TR.DEFAULTS, st.settings || {}); const m = job.msg || {};
    if (m.action === 'hello') out = { ok: true, name: 'TRUCKR', version: chrome.runtime.getManifest().version, actions: ['hello', 'refresh', 'preview', 'open'], posts: (st.book || []).length, bookAt: st.bookAt || 0 };
    else if (m.action === 'open') out = await openInTab(m.url);
    else if (m.action === 'refresh') { await closrFresh(20000); st = await chrome.storage.local.get(['book', 'bookAt']); out = { ok: true, posts: (st.book || []).length, bookAt: st.bookAt || 0 }; }
    else {
    const inq = TR.parseInquiry({ subject: m.subject || '', from: { email: m.addr || '', name: m.from || '' }, body: m.text || '' }, { customers: st.customers || [] });
    const pick = book => { const res = TR.match(inq, book || []); return { res, load: res.best || (res.ranked && res.ranked[0] && res.ranked[0].load) }; };
    let { res, load } = pick(st.book);
    /* 1.1.28: EMAILR in CLOSR doesn't keep Outlook open in Chrome, so the book can be old: no match or an old book = check DAT and Truckstop now, then match again */
    if (!load || Date.now() - (st.bookAt || 0) > 3 * 60000) { try { await closrFresh(15000); } catch (e) {} st = await chrome.storage.local.get(['book', 'bookAt', 'customers', 'muted']); ({ res, load } = pick(st.book)); }
    if (!load) out = { ok: false, error: (st.book || []).length ? 'TRUCKR could not match this email to one of your posted loads.' : 'TRUCKR has no posted loads yet. Make sure SPOTR is on in Chrome and signed in to DAT and Truckstop.' };
    else out = { ok: true, reply: TR.buildReply(load, inq, settings), load: TR.laneText(load.origin, load.dest), sure: !!res.sure };
    if (load) Object.assign(out, closrExtras(inq, res, load, st, settings, m)); } } catch (e) { out = { ok: false, error: 'TRUCKR: ' + (e && e.message || e) }; }
  const body = JSON.stringify(Object.assign({ id: job.id }, out));
  for (const w of [0, 400, 1000, 2500]) { if (w) await sleep(w); try { const r = await fetch(CLOSR_BR + '/bridge/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); if (r.ok || (r.status >= 400 && r.status < 500)) break; } catch (e) {} } }
keepAlarm('closr-bridge', 0.5); chrome.alarms.onAlarm.addListener(a => { if (a && a.name === 'closr-bridge') closrBridgeLoop(); }); setTimeout(closrBridgeLoop, 500);
