/* SPOTR (Fide Freight) — background: opens DAT One + Truckstop side by side and fills both at the same time. */
importScripts('lib/edition.js', 'lib/zips.js', 'lib/citygeo.js', 'lib/core.js', 'lib/boards.js');

const SITES = ['dat', 'truckstop'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getTabs() { return (await chrome.storage.session.get('tabs')).tabs || {}; }
async function setTab(site, id) { const t = await getTabs(); t[site] = id; await chrome.storage.session.set({ tabs: t }); }
async function alive(id) { try { return id != null && await chrome.tabs.get(id); } catch (e) { return null; } }

async function waitComplete(tabId, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = await alive(tabId);
    if (!t) throw new Error('tab closed');
    if (t.status === 'complete') return t;
    await sleep(250);
  }
  return null;
}

async function bounds() {
  const w = await chrome.windows.getLastFocused().catch(() => null);
  const left = (w && w.left) || 0, top = (w && w.top) || 0, width = (w && w.width) || 1600, height = (w && w.height) || 900;
  const half = Math.floor(width / 2);
  return { dat: { left, top, width: half, height }, truckstop: { left: left + half, top, width: width - half, height } };
}

/** Get a fresh post form tab for a site. reuse=false forces a new tab (multi-load batch without auto-post). */
async function openSite(site, cfg, settings, reuse) {
  const tabs = await getTabs();
  const existing = reuse ? await alive(tabs[site]) : null;
  if (existing) {
    await chrome.tabs.update(existing.id, { url: cfg.url, active: true });
    await chrome.windows.update(existing.windowId, { focused: true, state: 'normal' }).catch(() => {});
    return existing.id;
  }
  if (settings.windowLayout === 'sideBySide') {
    const b = (await bounds())[site];
    let win;
    try { win = await chrome.windows.create(Object.assign({ url: cfg.url, type: 'normal', focused: true }, b)); }
    catch (e) { win = await chrome.windows.create({ url: cfg.url, type: 'normal', focused: true }); }
    const id = win.tabs[0].id;
    await setTab(site, id);
    return id;
  }
  const t = await chrome.tabs.create({ url: cfg.url, active: false });
  await setTab(site, t.id);
  return t.id;
}

async function send(tabId, msg, tries = 25) {
  for (let i = 0; i < tries; i++) {
    try { return await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }); }
    catch (e) {
      // content script not there yet (or page not matched) — inject and retry
      if (i === 3) { try { await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/core.js', 'content/poster.js'] }); } catch (x) { /* */ } }
      await sleep(400);
    }
  }
  throw new Error('page did not respond');
}

async function postToSite(site, load, settings, reuse) {
  const cfg = settings.sites[site];
  try {
    const tabId = await openSite(site, cfg, settings, reuse);
    await sleep(300);
    await waitComplete(tabId);
    const r = await send(tabId, { type: 'FILL', site, load });
    return Object.assign({ site, label: cfg.label }, r);
  } catch (e) {
    return { site, label: cfg.label, ok: false, error: e.message };
  }
}

// Invisible spot post: fill + post inside SPOTR's hidden frame for that board
// ---------- SPOTR worker: one minimized Chrome window that holds the DAT + Truckstop pages ----------
// Never shown on screen (no pop-ups, nothing changes in your own window). The pages there have a real
// layout, which Truckstop's dropdowns need. Each board keeps its page loaded so jobs start instantly.
const workerLocks = {};
// one at a time, so two quick clicks can never create two worker windows (each new window flashes on screen)
let workerChain = Promise.resolve();
function workerTab(site, url) {
  const run = workerChain.then(() => workerTabNow(site, url));
  workerChain = run.catch(() => {});
  return run;
}
async function workerTabNow(site, url) {
  const { worker = {} } = await chrome.storage.session.get('worker');
  let win = worker.win != null ? await chrome.windows.get(worker.win, { populate: true }).catch(() => null) : null;
  if (!win) {
    // close any leftover SPOTR worker windows before making the single new one
    const { workerWins = [] } = await chrome.storage.local.get('workerWins');
    for (const id of workerWins) await chrome.windows.remove(id).catch(() => {});
    win = await chrome.windows.create({ url: 'about:blank', state: 'minimized', focused: false, type: 'normal' });
    worker.win = win.id; worker.tabs = {}; worker.blank = win.tabs[0].id;
    await chrome.storage.local.set({ workerWins: [win.id] });
  }
  let tab = worker.tabs && worker.tabs[site] != null ? await alive(worker.tabs[site]) : null;
  if (tab && tab.windowId !== win.id) tab = null;
  if (!tab) {
    if (worker.blank != null && await alive(worker.blank)) { tab = await chrome.tabs.update(worker.blank, { url, autoDiscardable: false }); worker.blank = null; }
    else tab = await chrome.tabs.create({ windowId: win.id, url, active: false });
    try { await chrome.tabs.update(tab.id, { autoDiscardable: false }); } catch (e) { /* older Chrome */ }
    worker.tabs = Object.assign(worker.tabs || {}, { [site]: tab.id });
  }
  await chrome.storage.session.set({ worker });
  return tab;
}
async function workerJob(site, url, msg, timeoutMs) {
  while (workerLocks[site]) await workerLocks[site];
  let release; workerLocks[site] = new Promise(r => { release = r; });
  try {
    const tab = await workerTab(site, url);
    const t = await alive(tab.id);
    if (!t.url || !t.url.startsWith(url.split('#')[0])) { await chrome.tabs.update(tab.id, { url }); await sleep(400); }
    await waitComplete(tab.id);
    const r = await Promise.race([send(tab.id, msg), sleep(timeoutMs).then(() => ({ ok: false, error: 'timeout' }))]);
    // reset to a clean form for next time (a real reload, not just a same-page hash change)
    chrome.tabs.update(tab.id, { url }).then(() => chrome.tabs.reload(tab.id)).catch(() => {});
    return r;
  } finally { workerLocks[site] = null; release(); }
}

// ---------- Board work runs right here in SPOTR's background, straight through DAT's and Truckstop's systems.
// A board page is loaded (hidden) only for a moment to borrow your sign-in, then closed again; the sign-in
// is reused until it expires (DAT: hours, Truckstop: ~20 min). Nothing stays running in the background.
const tokWait = {};
// ---------- one DAT / Truckstop session per login: when your other computer takes over, SPOTR waits instead of taking it back ----------
// (signing back in from the hidden page kicked the other computer off, which then signed back in: the two kept knocking each other off)
const ELSE_K = 'spotrElsewhere'; let HERE_UNTIL = 0;   // a click of yours (quote, post, retry, "Use it here") may take a board back for 3 minutes
async function elseMap() { try { return (await chrome.storage.local.get(ELSE_K))[ELSE_K] || {}; } catch (e) { return {}; } }
async function setElse(site, on) { const m = await elseMap(); if (!!m[site] === !!on) return; if (on) m[site] = Date.now(); else delete m[site]; try { await chrome.storage.local.set({ [ELSE_K]: m }); } catch (e) {} if (on) log('elsewhere', { site }); }
const byYou = () => Date.now() < HERE_UNTIL;
// a board said "stale" to a sign-in that hadn't run out yet: someone signed in on another computer
async function staleSeen(site, t) { if (byYou()) return false; if (t && t.exp && t.exp < Date.now() + 90000) return false; await setElse(site, true); return true; }
async function boardToken(site, force, tabsOnly) {
  const { tok = {} } = await chrome.storage.session.get('tok');
  const t = tok[site];
  if (!force && t && (!t.exp || t.exp > Date.now() + 60000)) return t;
  if (tokWait[site]) return tokWait[site];
  if (tabsOnly) { // warming up: only borrow from a DAT / Truckstop tab you already have open, never load a board in the background
    const host = site === 'dat' ? /^https:\/\/one\.dat\.com\//i : /^https:\/\/(main|app)\.truckstop\.com\//i;
    for (const tb of (await chrome.tabs.query({})).filter(x => host.test(x.url || '') && !x.discarded)) {
      let r = null; try { r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TOKEN', site }), sleep(5000).then(() => null)]); } catch (e) { r = null; }
      if (!r) { try { await chrome.scripting.executeScript({ target: { tabId: tb.id }, files: ['lib/edition.js', 'lib/core.js', 'content/poster.js'] }); await sleep(600); r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TOKEN', site }), sleep(8000).then(() => null)]); } catch (e) { r = null; } }   // 1.44.17: tab opened before SPOTR loaded
      if (r && r.ok) { const v = { ok: true, jwt: r.jwt, tok: r.tok, user: r.user, exp: r.exp || 0, at: Date.now() }; const { tok: cur = {} } = await chrome.storage.session.get('tok'); cur[site] = v; await chrome.storage.session.set({ tok: cur }); await setElse(site, false); return v; }
    }
    return { ok: false };
  }
  tokWait[site] = (async () => {
    const S = (await SP.getAll()).settings, url = S.sites[site].url, label = S.sites[site].label;
    let r = null;
    // 1) a DAT / Truckstop tab you already have open (instant, nothing loads)
    const host = site === 'dat' ? /^https:\/\/one\.dat\.com\//i : /^https:\/\/(main|app)\.truckstop\.com\//i;
    const open = (await chrome.tabs.query({})).filter(x => host.test(x.url || ''));
    for (const tb of open.filter(x => !x.discarded)) {
      try { r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TOKEN', site }), sleep(20000).then(() => null)]); } catch (e) { r = null; }
      if (!(r && r.ok)) { // 1.44.17: the tab was open before SPOTR (re)loaded, so nothing of SPOTR's is in it yet: put it in and ask again
        try { await chrome.scripting.executeScript({ target: { tabId: tb.id }, files: ['lib/edition.js', 'lib/core.js', 'content/poster.js'] }); await sleep(600); r = await Promise.race([chrome.tabs.sendMessage(tb.id, { type: 'TOKEN', site }), sleep(15000).then(() => null)]); } catch (e) { r = r || null; }
      }
      if (r && r.ok) break;
    }
    // 1.44.17: DAT and Truckstop keep ONE sign-in that they renew on their own. Loading the board in SPOTR's hidden page while you
    // have it open in a tab makes two copies renew the same sign-in at once, and the board then signs you out everywhere.
    // So with a board tab open, SPOTR only ever reads that tab's sign-in, never loads its own.
    if (!(r && r.ok) && open.length) { const why = r && r.error === 'login' ? `Sign in to ${label} in your Chrome tab, then try again.` : `SPOTR couldn't read ${label}'s sign-in from your open tab. Click into that ${label} tab once (or reload it), then try again.`; log('sign-in', { site, ok: false, error: 'tab open: ' + ((r && r.error) || 'no answer') }); return { ok: false, error: why, tabOpen: true }; }
    // 2) otherwise load the board in SPOTR's hidden page just long enough to read the sign-in
    //    (not while your other computer is using this board, unless you just clicked something here)
    const away = !(r && r.ok) && !byYou() && !!(await elseMap())[site];
    if (away) r = { ok: false, error: 'elsewhere' };
    if (!(r && r.ok) && !away && S.hiddenPage !== false && S.hiddenPage !== 'tabsOnly') {
      try {
        await ensureOffscreen();
        r = await offMsg({ target: 'offscreen', type: 'JOB', site, url, kind: 'token', timeout: 30000 });
        if (r && r.error === 'stale') r = await offMsg({ target: 'offscreen', type: 'JOB', site, url, kind: 'token', timeout: 30000 });
      } catch (e) { r = { ok: false, error: e.message }; }
      offMsg({ target: 'offscreen', type: 'DROP', site }).catch(() => {});
      closeOffscreenSoon();
      if (!(r && r.ok)) log('sign-in', { site, ok: false, error: (r && r.error) || 'no answer' });
    }
    if (away) return { ok: false, error: `${label} is in use on your other computer. SPOTR is waiting so the two don't sign each other out (click Use it here in SPOTR to take it back).`, elsewhere: true };
    if (!(r && r.ok)) return { ok: false, error: `${label} needs your sign-in. Open ${label} in a Chrome tab once (and sign in), then try again.` };
    await setElse(site, false);
    const v = { ok: true, jwt: r.jwt, tok: r.tok, user: r.user, exp: r.exp || 0, at: Date.now() };
    const { tok: cur = {} } = await chrome.storage.session.get('tok');
    cur[site] = v; await chrome.storage.session.set({ tok: cur });
    return v;
  })();
  try { return await tokWait[site]; } finally { delete tokWait[site]; }
}
// read the text out of a picture in an email (a load table pasted as an image). Cached, so each picture is read once.
const ocrMem = new Map();
async function ocrImage({ url, dataUrl, key }) {
  const k = key || url;
  if (k && ocrMem.has(k)) return ocrMem.get(k);
  const { ocrCache = {} } = await chrome.storage.local.get('ocrCache');
  if (k && ocrCache[k]) return { ok: true, text: ocrCache[k].text };
  const job = (async () => {
    let d = dataUrl;
    if (!d && url) { // Outlook keeps pasted pictures on its attachment server
      const r = await fetch(url, { credentials: 'include' }); if (!r.ok) throw new Error('picture ' + r.status);
      const b = await r.blob(); d = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    }
    if (!d) return { ok: false, error: 'no picture' };
    await ensureOffscreen();
    const t0 = Date.now();
    const r = await offMsg({ target: 'offscreen', type: 'OCR', dataUrl: d });
    closeOffscreenSoon();
    log('read-picture', { ok: !!(r && r.ok), ms: Date.now() - t0, chars: r && r.text ? r.text.length : 0, error: (r && r.error) || '' });
    if (r && r.ok && k) {
      const { ocrCache: c = {} } = await chrome.storage.local.get('ocrCache'); c[k] = { text: r.text, at: Date.now() };
      const ks = Object.keys(c); if (ks.length > 60) ks.sort((a, b) => c[a].at - c[b].at).slice(0, ks.length - 40).forEach(x => delete c[x]);
      await chrome.storage.local.set({ ocrCache: c });
    }
    return r || { ok: false, error: 'no answer' };
  })();
  if (k) ocrMem.set(k, job);
  try { return await job; } finally { if (k) setTimeout(() => ocrMem.delete(k), 5000); }
}
async function offMsg(m) { // the hidden page may still be starting: retry briefly
  for (let k = 0; k < 4; k++) {
    try { return await chrome.runtime.sendMessage(m); }
    catch (e) { if (!/receiving end|establish connection/i.test(e.message) || k === 3) throw e; await sleep(300); }
  }
}
let offClose = null;
function closeOffscreenSoon() { // nothing left to do there: close the hidden page completely
  clearTimeout(offClose);
  offClose = setTimeout(async () => { if (Object.keys(tokWait).length) return closeOffscreenSoon(); try { if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument(); } catch (e) { /* already closed */ } }, 10000);
}
async function forgetToken(site) { const { tok = {} } = await chrome.storage.session.get('tok'); delete tok[site]; await chrome.storage.session.set({ tok }); }
async function apiJob(site, kind, data) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await boardToken(site, attempt > 0);
    if (!t.ok) return { ok: false, error: t.error };
    const fn = BOARDS[site] && BOARDS[site][kind];
    if (!fn) return { ok: false, error: 'not supported' };
    const r = await fn(data, { store: await SP.getAll(), tsJwt: t.jwt, datTok: t.tok, datUser: t.user });
    if (r && r.error === 'stale') { await forgetToken(site); if (await staleSeen(site, t)) return { ok: false, error: 'in use on your other computer', elsewhere: true }; continue; }
    return r;
  }
  return { ok: false, error: 'login' };
}
async function boardJob(site, url, msg, timeoutMs) {
  const S = (await SP.getAll()).settings;
  if (S.hiddenPage === false) return workerJob(site, url, msg, timeoutMs); // old minimized-window mode (Settings)
  const kind = msg.type === 'FILL' ? 'post' : msg.type === 'RATE' ? 'quote' : msg.type === 'RATEVIEW' ? 'rateview' : 'remove';
  const data = kind === 'remove' ? msg.match : msg.load;
  const r = await Promise.race([apiJob(site, kind, data), sleep(timeoutMs || 60000).then(() => ({ ok: false, error: 'timeout' }))]);
  // a board that refuses calls from the background (network / 403): run that one job inside the board's own page instead
  if (r && !r.ok && /failed to fetch|networkerror|load failed| 403\b/i.test(r.error || '')) {
    log('page-fallback', { site, kind, why: r.error });
    try {
      await ensureOffscreen();
      const fk = kind === 'quote' ? 'rate' : kind;
      const f = await offMsg({ target: 'offscreen', type: 'JOB', site, url, kind: fk, load: msg.load, match: msg.match, timeout: timeoutMs });
      closeOffscreenSoon();
      if (f && !['stale', 'login', 'notready'].includes(f.error)) return f;
    } catch (e) { /* keep the first answer */ }
  }
  return r;
}
async function postHidden(site, load, S) {
  const cfg = S.sites[site];
  try {
    let r = await boardJob(site, cfg.url, { type: 'FILL', site, load, opts: { hidden: true } }, 90000);
    if (r && r.error === 'stale') r = { ok: false, error: 'login' };
    const res = Object.assign({ site, label: cfg.label }, r || { ok: false, error: 'no response' });
    if (res.error === 'timeout') res.error = `${cfg.label} didn't answer in time`;
    if (res.error === 'login') res.error = `${cfg.label} wants you to sign in. Open it once in Chrome and sign in.`;
    return res;
  } catch (e) { return { site, label: cfg.label, ok: false, error: e.message }; }
}
// Pre-load the boards in the hidden page as soon as an email with loads is open (makes clicks fast)
let lastWarm = 0; const warmBack = {};
async function warm() {
  if (Date.now() - lastWarm < 45000) return;
  lastWarm = Date.now();
  return warmNow();
}
function warmSites(S) {
  const sites = [];
  SITES.filter(s => S.sites[s].enabled).forEach(s => sites.push({ site: s, url: S.sites[s].url }));
  if (S.quote.sources.truckstop && !sites.some(x => x.site === 'truckstop')) sites.push({ site: 'truckstop', url: S.sites.truckstop.url });
  return sites;
}
async function warmNow() { // have the sign-ins ready so the first click is fast (nothing stays loaded)
  const S = (await SP.getAll()).settings;
  if (S.hiddenPage === false) { for (const s of warmSites(S)) await workerTab(s.site, s.url); return; }
  // A sign-in lasts ~20 minutes on Truckstop (hours on DAT). Getting a new one means loading the board out of sight, which is the
  // slow part (20-40s) of a "cold" quote. So it's done here, ahead of time, whenever an email with loads is on screen and the
  // sign-in is missing or about to run out: by the time you click Quote, the rates come straight back (1-2s).
  const { tok = {} } = await chrome.storage.session.get('tok');
  await Promise.all(warmSites(S).map(async s => {
    const t = tok[s.site];
    if (t && t.ok && (!t.exp || t.exp > Date.now() + 4 * 60000)) return;            // still good for a while
    const light = await boardToken(s.site, !!t, true).catch(() => null);             // a board tab you have open: instant
    if (light && light.ok) return;
    // 1.44.17: warm-ups only borrow an open tab's sign-in; loading the board out of sight on its own kept signing you out of DAT / Truckstop
  }));
}
async function closeWorkerWindows() { // SPOTR's old minimized window isn't needed any more
  const { workerWins = [] } = await chrome.storage.local.get('workerWins');
  const { worker = {} } = await chrome.storage.session.get('worker');
  for (const id of new Set([...workerWins, worker.win].filter(x => x != null))) await chrome.windows.remove(id).catch(() => {});
  await chrome.storage.local.set({ workerWins: [] }); await chrome.storage.session.set({ worker: {} });
}

// ---------- diagnostics: last 200 events (Settings > Diagnostics > Copy) ----------
async function log(event, data) {
  try {
    const { diag = [] } = await chrome.storage.local.get('diag');
    diag.unshift(Object.assign({ at: new Date().toISOString(), event, v: chrome.runtime.getManifest().version }, data));
    await chrome.storage.local.set({ diag: diag.slice(0, 200) });
  } catch (e) { /* never block work on logging */ }
}

// loads being posted right now (by key): the same load is never posted twice at once (a click + the auto-post, two Outlook windows…)
const postingNow = new Set();
async function spotPost(loads) {
  const t0 = Date.now();
  const store = await SP.getAll();
  const S = store.settings;
  const results = [];
  for (let i = 0; i < loads.length; i++) {
    const load = loads[i];
    const k = load.key || '';
    // no double posts: skip a load that's being posted right now, or that went up in the last 30 minutes and is still up
    // (an update to a posted load, and your own "post again?" click, still go through)
    if (k && !load.replaceOf && !load.postAgain) {
      if (postingNow.has(k)) { results.push({ loadId: load.id, sites: [], at: new Date().toISOString(), skipped: 'already posting' }); log('double-post-blocked', { lane: `${load.origin.city} > ${load.dest.city}`, why: 'already posting' }); continue; }
      const up = ((await SP.getAll()).history || []).find(h => !h.twin && h.key === k && !h.removed && !h.replaced && !h.removing && (h.sites || []).some(x => x.posted) && Date.now() - new Date(h.at) < 30 * 60000);
      if (up) { results.push({ loadId: load.id, sites: (up.sites || []).map(x => Object.assign({}, x, { label: (S.sites[x.site] || {}).label || x.site, already: true })), at: up.at, skipped: 'already posted' }); log('double-post-blocked', { lane: `${load.origin.city} > ${load.dest.city}`, why: 'posted ' + up.at }); continue; }
    }
    if (k) postingNow.add(k);
    try {
    const sites = SITES.filter(s => S.sites[s].enabled && !(load.postTo && load.postTo[s] === false) && !(s === 'truckstop' && SP.vanNoTs(load))); // dry van: DAT only
    // both boards in parallel = posted at the same time
    const r = await Promise.all(sites.map(s => S.invisible ? postHidden(s, load, S) : postToSite(s, load, S, i === 0 || S.sites[s].autoPost)));
    const at = new Date().toISOString();
    results.push({ loadId: load.id, sites: r, at });
    log('spot-post', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, ms: Date.now() - t0, sites: r.map(x => ({ site: x.site, ok: x.ok, posted: x.posted, missed: x.missed, error: x.error || x.postError || '', page: x.page || '' })) });
    closrEvent('posted', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, sites: r.filter(x => x.posted).map(x => x.site) });   /* 1.44.10: BIDR in CLOSR refreshes the moment SPOTR posts */
    await SP.addHistory({
      at, key: load.key, ref: load.ref, mailAt: load.mailAt || null, tsAllStops: true, sender: load.sender && (load.sender.name || load.sender.email),
      senderEmail: ((load.sender && load.sender.email) || '').toLowerCase(), o: load.origin, d: load.dest,
      ids: Object.fromEntries(r.filter(x => x.posted && x.postId).map(x => [x.site, x.postId])), srcFp: load.srcFp || SP.loadFp(load),
      load: Object.assign({}, load, { sender: { email: load.sender && load.sender.email, name: load.sender && load.sender.name } }),
      lane: `${load.origin.city}, ${load.origin.state} → ${load.dest.city}, ${load.dest.state}`,
      equipment: SP.eqName(S, load.equipment), rate: load.rate,
      sites: r.map(x => ({ site: x.site, ok: !!x.ok, posted: !!x.posted, missed: x.missed || [], error: x.error || '', postError: x.postError || '' })),
      result: r.map(x => `${x.label}: ${x.ok ? (x.posted ? 'posted' : 'filled') : 'failed'}${(x.missed || []).length ? ' (missed ' + x.missed.join(', ') + ')' : ''}`).join(' | ')
    });
    // the same load also posted as another trailer type (RFP Lumber partials: Flatbed + Hotshot)
    for (const eq of (load.partial ? load.alsoEquipment || [] : []).filter(e => e !== load.equipment)) {
      const tw = Object.assign({}, load, { equipment: eq, alsoEquipment: [], twinOf: load.id, id: load.id + '~' + eq,
        keepIds: { dat: r.filter(x => x.site === 'dat' && x.postId).map(x => x.postId), truckstop: r.filter(x => x.site === 'truckstop' && x.postId).map(x => x.postId) } });
      const tSites = sites.filter(s => !(s === 'truckstop' && SP.vanNoTs(tw)));
      const r2 = await Promise.all(tSites.map(s => postHidden(s, tw, S)));
      log('spot-post', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, as: SP.eqName(S, eq), sites: r2.map(x => ({ site: x.site, ok: x.ok, posted: x.posted, error: x.error || x.postError || '' })) });
      await SP.addHistory({
        at: new Date().toISOString(), twin: true, key: load.key, ref: load.ref, mailAt: load.mailAt || null, sender: load.sender && (load.sender.name || load.sender.email),
        senderEmail: ((load.sender && load.sender.email) || '').toLowerCase(), o: load.origin, d: load.dest,
        ids: Object.fromEntries(r2.filter(x => x.posted && x.postId).map(x => [x.site, x.postId])), srcFp: load.srcFp || SP.loadFp(load),
        load: Object.assign({}, tw, { keepIds: null, sender: { email: load.sender && load.sender.email, name: load.sender && load.sender.name } }),
        lane: `${load.origin.city}, ${load.origin.state} → ${load.dest.city}, ${load.dest.state}`, equipment: SP.eqName(S, eq), rate: load.rate,
        sites: r2.map(x => ({ site: x.site, ok: !!x.ok, posted: !!x.posted, missed: x.missed || [], error: x.error || '', postError: x.postError || '' })),
        result: r2.map(x => `${x.label} (${SP.eqName(S, eq)}): ${x.ok && x.posted ? 'posted' : 'failed'}`).join(' | ')
      });
    }
    if (i < loads.length - 1 && sites.some(s => S.sites[s].autoPost)) await sleep(2500);
    } finally { if (k) postingNow.delete(k); }
  }
  return { results };
}

// ---------- Mileage for the bar (OpenStreetMap geocoding + OSRM road distance, cached) ----------
// most cities are known without asking anyone (built-in list): instant, and no map-service rate limit
let cityGeo = null;
function localGeo(loc) {
  if (!cityGeo) { cityGeo = new Map(); String(self.SP_CITYGEO || '').split(';').forEach(r => { const c = r.indexOf(':'); if (c > 0) cityGeo.set(r.slice(0, c), r.slice(c + 1)); }); }
  const v = cityGeo.get(`${String(loc.state || '').toUpperCase()}|${String(loc.city || '').toLowerCase().replace(/^st\.?\s/, 'saint ').trim()}`) || cityGeo.get(`${String(loc.state || '').toUpperCase()}|${String(loc.city || '').toLowerCase().trim()}`);
  if (!v) return null; const [lat, lon] = v.split(',').map(Number); return { lat, lon };
}
async function geocode(loc) {
  { const g = localGeo(loc); if (g) return g; }
  const key = `${loc.city}|${loc.state}|${loc.zip || ''}`.toLowerCase();
  const { geo = {} } = await chrome.storage.local.get('geo');
  if (geo[key]) return geo[key];
  const q = loc.zip ? `postalcode=${encodeURIComponent(loc.zip)}&countrycodes=us` : `city=${encodeURIComponent(loc.city)}&state=${encodeURIComponent(loc.state)}&countrycodes=us,ca`;
  const look = async qs => (await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&${qs}`, { headers: { 'Accept': 'application/json' } })).json());
  let j = await look(q);
  if (!j[0] && loc.zip && loc.city) { await sleep(1100); j = await look(`city=${encodeURIComponent(loc.city)}&state=${encodeURIComponent(loc.state)}&countrycodes=us,ca`); } // zip unknown -> try the city
  if (!j[0]) throw new Error('not found');
  const v = { lat: Number(j[0].lat), lon: Number(j[0].lon) };
  geo[key] = v;
  const gk = Object.keys(geo); if (gk.length > 600) gk.slice(0, gk.length - 500).forEach(k => delete geo[k]); // keep the cache small
  await chrome.storage.local.set({ geo });
  return v;
}
// "pickup in Peotone": find the state (and ZIP) for a city the email gave without one
async function cityState(city) {
  const key = String(city || '').toLowerCase().trim(); if (!key) return {};
  const { cst = {} } = await chrome.storage.local.get('cst');
  if (cst[key]) return cst[key];
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=3&countrycodes=us&addressdetails=1&city=${encodeURIComponent(city)}`, { headers: { Accept: 'application/json' } });
  const j = await r.json();
  const hit = (j || []).find(x => x.address && x.address['ISO3166-2-lvl4']);
  if (!hit) return {};
  const v = { state: hit.address['ISO3166-2-lvl4'].replace(/^US-/, ''), zip: (hit.address.postcode || '').slice(0, 5) };
  cst[key] = v; await chrome.storage.local.set({ cst });
  return v;
}
async function laneMiles(o, d) {
  const key = `${o.city}|${o.state}>${d.city}|${d.state}`.toLowerCase();
  const { mi = {} } = await chrome.storage.local.get('mi');
  if (mi[key]) return mi[key];
  const a = await geocode(o); await sleep(1100); const b = await geocode(d);
  let miles = null;
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`);
    const j = await r.json(); if (j.routes && j.routes[0]) miles = Math.round(j.routes[0].distance * 0.000621371);
  } catch (e) { /* fall back below */ }
  if (!miles) { const R = 3958.8, t = x => x * Math.PI / 180, dl = t(b.lat - a.lat), dn = t(b.lon - a.lon); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dn / 2) ** 2; miles = Math.round(2 * R * Math.asin(Math.sqrt(h)) * 1.18); }
  mi[key] = miles;
  const mk = Object.keys(mi); if (mk.length > 600) mk.slice(0, mk.length - 500).forEach(k => delete mi[k]);
  await chrome.storage.local.set({ mi });
  return miles;
}

// ---------- Quick quote: open the boards in small side windows, read market rates, close ----------
// Invisible: the board loads inside a hidden frame of an offscreen page (no tab, no window).
async function ensureOffscreen() {
  clearTimeout(offClose);
  if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
  try { await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['DOM_SCRAPING'], justification: 'Read Truckstop Rate Insights for quick quotes without opening tabs' }); }
  catch (e) { if (!/single offscreen|already/i.test(e.message)) throw e; }
  // let Truckstop/DAT load inside that hidden frame (only frames that aren't in any tab)
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [901],
    addRules: [{ id: 901, priority: 1,
      action: { type: 'modifyHeaders', responseHeaders: ['x-frame-options', 'content-security-policy', 'content-security-policy-report-only'].map(h => ({ header: h, operation: 'remove' })) },
      condition: { resourceTypes: ['sub_frame'], requestDomains: ['truckstop.com', 'dat.com'], tabIds: [-1] } }]
  });
}
async function rateHidden(site, load, settings) {
  const cfg = settings.sites[site];
  // a board that is still signing in doesn't hold the other rates back: after 12s the quote shows without it
  // (the sign-in keeps going in the background, so the next click has it)
  let r = await Promise.race([boardJob(site, cfg.url, { type: 'RATE', site, load }, 60000), sleep(12000).then(() => ({ ok: false, error: 'slow' }))]);
  if (r && r.error === 'slow') return { site, label: cfg.label, ok: false, error: `${cfg.label} is still signing in. Click Quote again in a few seconds.` };
  if (r && r.error === 'stale') r = { ok: false, error: 'login' };
  const res = Object.assign({ site, label: cfg.label }, r || { ok: false, error: 'no response' });
  if (res.error === 'timeout') res.error = `${cfg.label} didn't answer in time`;
  if (res.error === 'login') res.error = `${cfg.label} wants you to sign in. Open ${cfg.label} once in Chrome, sign in, then try Quote again.`;
  return res;
}
async function rateFrom(site, load, settings, slot) {
  if (!settings.quote.showWindow) return rateHidden(site, load, settings);
  const cfg = settings.sites[site];
  let win = null;
  try {
    const w = await chrome.windows.getLastFocused().catch(() => null);
    const left = ((w && w.left) || 0) + ((w && w.width) || 1400) - 760 * (slot + 1);
    try {
      win = settings.quote.showWindow
        ? await chrome.windows.create({ url: cfg.url, focused: false, type: 'normal', left: Math.max(0, left), top: ((w && w.top) || 0) + 40, width: 740, height: 820 })
        : null;
    }
    catch (e) { win = await chrome.windows.create({ url: cfg.url, focused: false }); }
    const tabId = win.tabs[0].id;
    await sleep(300);
    await waitComplete(tabId);
    const r = await send(tabId, { type: 'RATE', site, load });
    return Object.assign({ site, label: cfg.label }, r);
  } catch (e) {
    return { site, label: cfg.label, ok: false, error: e.message };
  } finally {
    if (win && !settings.quote.keepOpen) chrome.windows.remove(win.id).catch(() => {});
  }
}
// Truckstop Rate Insights' Hotshot median runs low for what hotshots actually take: quote from $150 above it (Settings: quote.tsHotshotAdd)
function hotshotBump(r, S) {
  const add = S.quote.tsHotshotAdd != null ? Number(S.quote.tsHotshotAdd) : 150;
  if (!add || !r || !r.ok || !r.rates || !r.rates.estimate || r.rates.switched || r.rates.bumped) return r;
  const x = r.rates; x.median = x.estimate; x.estimate += add; if (x.low) x.low += add; if (x.high) x.high += add;
  if (x.miles) x.perMile = Math.round(x.estimate / x.miles * 100) / 100;
  x.bumped = add; x.note = [x.note, `Hotshot: Rate Insights median ${'$' + x.median.toLocaleString()} + $${add}`].filter(Boolean).join(' · ');
  return r;
}
function repriceRoute(res, route, load, S) {
  if (route) { // multi-stop: the boards price start -> finish, so re-price on the full route's miles + a fee per extra stop
    const fee = S.quote.stopFee != null ? Number(S.quote.stopFee) : 100, extra = route.stops.length - 2;
    const P = (load.stops.picks || []).length || 1, D = (load.stops.drops || []).length || 1;
    let noted = false;
    res.forEach(r => {
      if (!r.ok || !r.rates || !r.rates.estimate) return;
      const x = r.rates, direct = x.miles || route.direct;
      if (x.routePriced) { // Truckstop already priced the whole route: just add the stop fees
        x.estimate += fee * extra; if (x.low) x.low += fee * extra; if (x.high) x.high += fee * extra;
        if (!noted) { noted = true; x.note = [x.note, `${P} PU ${D} DEL: ${route.stops.map(s => s.city).join(' → ')} = ${route.miles} mi + $${fee} × ${extra} extra stop${extra > 1 ? 's' : ''}`].filter(Boolean).join(' · '); }
        return;
      }
      const perMile = x.perMile || (direct ? x.estimate / direct : null);
      if (!perMile || !route.miles) return;
      const scale = v => v ? Math.round(v * route.miles / (direct || route.miles)) + fee * extra : v;
      x.estimate = Math.round(perMile * route.miles) + fee * extra; x.low = scale(x.low); x.high = scale(x.high);
      x.miles = route.miles; x.perMile = Math.round(x.estimate / route.miles * 100) / 100;
      if (!noted) { noted = true; x.note = [x.note, `${P} PU ${D} DEL: ${route.stops.map(s => s.city).join(' → ')} = ${route.miles} mi, priced per mile + $${fee} × ${extra} extra stop${extra > 1 ? 's' : ''}`].filter(Boolean).join(' · '); }
    });
  }
  return res;
}
async function quickQuote(load) {
  const S = (await SP.getAll()).settings;
  // Speed: the boards are asked right away. Mileage (and a multi-stop route) is worked out at the same time,
  // not before; Truckstop measures the lane itself.
  let route = null;
  const stops = load.stops ? [...(load.stops.picks || []), ...(load.stops.drops || [])] : [];
  const routeJob = stops.length > 2 ? Promise.race([(async () => {
    // the whole route in one map request (every stop in order); leg by leg only if that fails
    try {
      const pts = []; for (const st of stops) pts.push(await geocode(st));
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${pts.map(p => p.lon + ',' + p.lat).join(';')}?overview=false`);
      const j = await r.json();
      if (j.routes && j.routes[0]) { const direct = load.miles || await laneMiles(load.origin, load.dest).catch(() => null); return { stops, miles: Math.round(j.routes[0].distance * 0.000621371), direct }; }
    } catch (e) { /* leg by leg below */ }
    const legs = []; for (let i = 1; i < stops.length; i++) legs.push(await laneMiles(stops[i - 1], stops[i])); // one leg at a time (map service limit)
    const direct = load.miles || await laneMiles(load.origin, load.dest).catch(() => null);
    return legs.every(Boolean) ? { stops, miles: Math.round(legs.reduce((a, b) => a + b, 0)), direct } : null;
  })().catch(() => null), sleep(15000).then(() => null)]) : Promise.resolve(null);
  // Flatbed quotes also get DAT RateView, so there are 2 pricing sources
  const min = S.quote.hotshotMinMiles || 250;
  const flatLoad = () => Object.assign({}, load, { equipment: 'flatbed', length: load.equipment === 'flatbed' ? load.length : 48 });
  const flatNeeded = load.equipment === 'flatbed' || (load.equipment === 'hotshot' && load.miles && load.miles < min);
  const datFlat = S.quote.datForFlatbed !== false && S.sites.dat.enabled !== false;
  const datRate = l => rateFrom('dat', l, S, 1).then(r => { if (r.ok && r.rates && l.equipment === 'flatbed' && load.equipment !== 'flatbed') r.rates.flat = true; return r; });
  posting++;
  try {
    const t0 = Date.now();
    // multi-stop: get the route miles first so Truckstop prices the whole route (its rate moves a lot with miles)
    if (stops.length > 2) { route = await routeJob; if (route) load = Object.assign({}, load, { routeMiles: route.miles }); }
    const jobs = [];
    const qprof = SP.findProfile(await SP.getAll(), load.sender).profile;
    // the trailer the email itself asks for decides what gets priced: "DEDICATED FLATBED" = flatbed rates only (no hotshot),
    // a step deck / conestoga / van ask = that trailer only; hotshot or "cheapest way" asks keep the NewTechWood blend
    const asked = load.eqAsked || '';
    if (qprof && qprof.blendQuote && (!asked || asked === 'flatbed' || asked === 'hotshot')) { // NewTechWood: one price from DAT Flatbed + Truckstop Flatbed (+ Truckstop Hotshot unless a flatbed was asked for)
      const hot = Object.assign({}, load, { equipment: 'hotshot', length: load.equipment === 'hotshot' && load.length ? load.length : 40 });
      const tag = (name, id) => r => Object.assign(r, { blend: id, name });
      jobs.push(datRate(flatLoad()).then(tag('DAT FB', 'dat-flat')));
      jobs.push(rateFrom('truckstop', flatLoad(), S, 0).then(tag('Truckstop FB', 'ts-flat')));
      if (asked !== 'flatbed') jobs.push(rateFrom('truckstop', hot, S, 0).then(r => { if (r.ok && r.rates && r.rates.switched) return Object.assign(r, { ok: false, error: 'no HS rate under 250 mi', blend: 'ts-hot', name: 'Truckstop HS' }); return tag('Truckstop HS', 'ts-hot')(hotshotBump(r, S)); }));
      const [res, rt] = await Promise.all([Promise.all(jobs), routeJob]);
      route = route || rt;
      const tsR = res.find(r => r.site === 'truckstop' && r.rates && r.rates.miles);
      if (!load.miles && tsR) load.miles = tsR.rates.miles;
      repriceRoute(res, route, load, S);
      log('quote', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, eq: load.equipment, blend: true, miles: load.miles, ms: Date.now() - t0, results: res.map(x => ({ site: x.blend, ok: x.ok, error: x.error || '', est: x.rates && x.rates.estimate })) });
      return { results: res, blend: true };
    }
    if (S.quote.sources.truckstop) jobs.push(rateFrom('truckstop', load, S, 0).then(r => load.equipment === 'hotshot' ? hotshotBump(r, S) : r));
    let datQueued = false;
    if (S.quote.sources.dat) { jobs.push(datRate(flatNeeded ? flatLoad() : load)); datQueued = true; }
    else if (flatNeeded && datFlat) { jobs.push(datRate(flatLoad())); datQueued = true; }
    const [res, rt] = await Promise.all([Promise.all(jobs), routeJob]);
    route = route || rt;
    const tsR = res.find(r => r.site === 'truckstop');
    if (!load.miles && tsR && tsR.rates && tsR.rates.miles) load.miles = tsR.rates.miles;
    const ts = res.find(r => r.site === 'truckstop');
    // Truckstop had nothing for the trailer and fell back to Flatbed: add DAT's Flatbed rate too
    if (!datQueued && datFlat && ts && ts.ok && ts.rates && ts.rates.switched) res.push(await datRate(flatLoad()));
    repriceRoute(res, route, load, S);
    log('quote', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, eq: load.equipment, miles: load.miles, stops: stops.length, routeMiles: route && route.miles, ms: Date.now() - t0, results: res.map(x => ({ site: x.site, ok: x.ok, error: x.error || '', est: x.rates && x.rates.estimate })) });
    return { results: res };
  } finally { posting--; }
}

// DAT RateView for a lane (all areas and timeframes + forecast), cached 30 min
const rvCache = new Map();
async function rateView(load) {
  const key = [load.origin.city, load.origin.state, load.dest.city, load.dest.state, load.equipment].join('|').toLowerCase();
  const c = rvCache.get(key); if (c && Date.now() - c.at < 30 * 60000) return c.r;
  if (rvInflight.has(key)) return rvInflight.get(key); // the same lane is already being looked up (prefetch + click)
  const run = rateViewNow(load, key); rvInflight.set(key, run);
  try { return await run; } finally { rvInflight.delete(key); }
}
const rvInflight = new Map();
async function rateViewNow(load, key) {
  const S = (await SP.getAll()).settings;
  const t0 = Date.now();
  let r = await boardJob('dat', S.sites.dat.url, { type: 'RATEVIEW', site: 'dat', load }, 60000);
  if (r && r.error === 'stale') r = { ok: false, error: 'DAT One wants you to sign in' };
  log('rateview', { lane: `${load.origin.city}, ${load.origin.state} > ${load.dest.city}, ${load.dest.state}`, ms: Date.now() - t0, ok: !!(r && r.ok), error: (r && r.error) || '' });
  if (r && r.ok) { rvCache.set(key, { at: Date.now(), r }); if (rvCache.size > 200) rvCache.delete(rvCache.keys().next().value); }
  return r || { ok: false, error: 'no response' };
}
// one board failed: post to just that board and add it to the same post record
async function retrySite({ site, at, key, load }) {
  const S = (await SP.getAll()).settings;
  posting++;
  try {
    // Truckstop timed out (504) on the first try: the load may have gone up anyway. Look before posting it a second time.
    if (site === 'truckstop') {
      try {
        const t = await boardToken('truckstop', false);
        const lst = t && t.ok ? await Promise.race([BOARDS.truckstop.list(null, { store: await SP.getAll(), tsJwt: t.jwt }), sleep(20000).then(() => null)]) : null;
        const lc = v => String(v || '').toLowerCase();
        const hit = lst && lst.ok && (lst.loads || []).find(l => { const j = lc(JSON.stringify(l)); return j.includes(lc(load.origin.city)) && j.includes(lc(load.dest.city)) && (!load.pickupDate || j.includes(load.pickupDate)); });
        if (hit) {
          await patchHistory(at, key, h => { h.sites = (h.sites || []).filter(x => x.site !== site).concat([{ site, ok: true, posted: true, missed: [], error: '', postError: '' }]); const id = hit.loadId || hit.id; if (id) h.ids = Object.assign({}, h.ids, { truckstop: id }); });
          log('retry-post', { site, lane: `${load.origin.city} > ${load.dest.city}`, ok: true, posted: true, note: 'was already up on Truckstop' });
          return { entry: { at, sites: [{ site, ok: true, posted: true }] } };
        }
      } catch (e) { /* couldn't look: post it */ }
    }
    const r = await postHidden(site, load, S);
    log('retry-post', { site, lane: `${load.origin.city} > ${load.dest.city}`, ok: r.ok, posted: r.posted, error: r.error || r.postError || '' });
    let entry = null;
    await patchHistory(at, key, h => {
      h.sites = (h.sites || []).filter(x => x.site !== site).concat([{ site, ok: !!r.ok, posted: !!r.posted, missed: r.missed || [], error: r.error || '', postError: r.postError || '' }]);
      if (r.posted && r.postId) h.ids = Object.assign({}, h.ids, { [site]: r.postId });
      if (!h.load) h.load = load; if (!h.srcFp && load.srcFp) h.srcFp = load.srcFp;
      h.result = h.sites.map(x => `${x.site === 'dat' ? 'DAT One' : 'Truckstop'}: ${x.ok ? (x.posted ? 'posted' : 'filled') : 'failed'}`).join(' | ');
      entry = { at: h.at, sites: h.sites };
    });
    return entry ? { entry } : { error: r.error || r.postError || 'Not posted' };
  } finally { posting--; }
}
// ---------- signed back in -> post what was waiting on the sign-in ----------
// A board's sign-in can expire (Truckstop logs you out now and then). Posts that failed only because of that
// go up on their own as soon as you open that board signed in again — no need to click "Post now" on each.
const retryAt = {};
async function retryWaiting(site) {
  const st = await SP.getAll(), now = Date.now();
  const wait = st.history.filter(h => now - new Date(h.at) < 864e5 && !h.removed && !h.replaced && !h.removing && h.load &&
    !(st.covered[h.key] && !st.covered[h.key].reopened) &&
    (h.sites || []).some(x => x.site === site && !x.posted && /sign[ -]?in|log ?in|stale|hiccup|allowed values|API 50[234]\b/i.test((x.error || '') + ' ' + (x.postError || ''))));
  // take-downs that failed for the same reason (covered loads still up on the board)
  const SIGN = /sign[ -]?in|log ?in|stale|hiccup|in time|no response|notready/i;
  const downs = st.history.filter(h => now - new Date(h.at) < 10 * 864e5 && h.removed && !h.replaced && (h.removed.sites || []).some(x => x.site === site && !x.ok && SIGN.test(x.error || '')));
  if (!wait.length && !downs.length) return;
  if (retryAt[site] && Date.now() - retryAt[site] < 90000) return; retryAt[site] = Date.now();
  const t = await boardToken(site, false, true); if (!t || !t.ok) return;   // 1.44.17: automatic retries never sign in on their own
  for (const h of wait) await retrySite({ site, at: h.at, key: h.key, load: h.load }).catch(() => null);
  for (const h of downs) {
    const S = (await SP.getAll()).settings;
    const r = (await removeFromBoards(h, S, h.removed.why || 'covered', [site]).catch(e => [{ site, ok: false, error: e.message }]))[0] || { site, ok: false, error: 'no response' };
    await patchHistory(h.at, h.key, x => { if (x.removed) x.removed.sites = x.removed.sites.map(y => y.site === site ? { site, ok: !!r.ok, error: r.error || '', retried: new Date().toISOString() } : y); });
  }
  log('signed-in-retry', { site, posts: wait.length, takeDowns: downs.length });
}
chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (info.status !== 'complete' || !tab || !tab.url) return;
  const site = /^https:\/\/main\.truckstop\.com\//i.test(tab.url) ? 'truckstop' : /^https:\/\/one\.dat\.com\//i.test(tab.url) ? 'dat' : '';
  if (site) setTimeout(() => retryWaiting(site).catch(() => {}), 5000);
});

// ---------- Keep the boards in step with the customer's emails ----------
// Covered -> take the post down on DAT + Truckstop. Same load with new details in a newer email -> take down + post the new version.
let syncing = Promise.resolve();
function sync(msg) { const run = syncing.then(() => syncNow(msg)); syncing = run.catch(() => {}); return run; }
async function removeFromBoards(h, S, why, only) {
  const { o, d } = SP.postLocs(h);
  const sites = (h.sites || []).filter(x => x.posted && (!only || only.includes(x.site))).map(x => x.site);
  const out = [];
  for (const site of sites) {
    const cfg = S.sites[site];
    const match = { id: (h.ids || {})[site] || '', o, d, at: h.at, strict: why === 'updated' };
    let r = await boardJob(site, cfg.url, { type: 'REMOVE', site, match }, 60000).catch(e => ({ ok: false, error: e.message }));
    if (r && r.error === 'stale') r = { ok: false, error: `${cfg.label} wants you to sign in` };
    if (r && r.error === 'timeout') r = { ok: false, error: `${cfg.label} didn't answer in time` };
    out.push(Object.assign({ site, label: cfg.label }, r || { ok: false, error: 'no response' }));
  }
  log('take-down', { lane: h.lane, why, sites: out.map(x => ({ site: x.site, ok: x.ok, removed: x.removed, error: x.error || '' })) });
  return out;
}
// the red ✕ under a posted load: take it off that one board now
async function removeSite({ at, key, site }) {
  const st = await SP.getAll(); const S = st.settings;
  const h = (st.history || []).find(x => x.at === at && x.key === key); if (!h) return { ok: false, error: 'post not found' };
  const [r] = await removeFromBoards(h, S, 'manual', [site]);
  if (!r) return { ok: false, error: 'not posted there' };
  if (r.ok) await patchHistory(at, key, x => { const z = (x.sites || []).find(y => y.site === site); if (z) { z.pulled = true; z.pulledAt = new Date().toISOString(); } });
  return r.ok ? { ok: true, removed: r.removed } : { ok: false, error: r.error || 'no response' };
}
async function patchHistory(at, key, fn) {
  const st = await SP.getAll();
  const h = st.history.find(x => x.at === at && x.key === key);
  if (h) { fn(h); await SP.save({ history: st.history }); }
}
const sameCity = (a, b) => !!(a && b) && String(a.city || '').toLowerCase().replace(/[^a-z]/g, '') === String(b.city || '').toLowerCase().replace(/[^a-z]/g, '') && String(a.state || '').toUpperCase() === String(b.state || '').toUpperCase();
async function syncNow(msg) {
  const st = await SP.getAll(), S = st.settings;
  if (S.syncBoards === false) return { changed: false };
  const now = Date.now();
  const { emailSeen = {} } = await chrome.storage.local.get('emailSeen');
  if (msg.emailH && !emailSeen[msg.emailH]) { emailSeen[msg.emailH] = now; const k = Object.keys(emailSeen); if (k.length > 800) k.sort((a, b) => emailSeen[a] - emailSeen[b]).slice(0, k.length - 600).forEach(x => delete emailSeen[x]); await chrome.storage.local.set({ emailSeen }); }
  const firstSeen = msg.emailH ? emailSeen[msg.emailH] : now;
  let changed = false;
  // 1) covered loads you posted -> take them down
  for (const h of st.history.filter(h => now - new Date(h.at) < 10 * 864e5 && !h.removed && !h.replaced && (h.sites || []).some(x => x.posted))) {
    const sk = (h.key || '').split('|')[0];
    let c = st.covered[h.key] || (h.ref && st.covered[sk + '|#' + h.ref]) || (h.ref && h.senderEmail && st.covered[h.senderEmail + '|#' + h.ref]);
    if (!c) { // the covered email's load matches this post by sender + lane + weight (posts made before its load # was read)
      // a load # that doesn't match can still be this load when the customer mistyped it (Steve covered "305" for the load he listed as "303"):
      // same sender + same lane + same weight, and that other load # was never posted by us
      const refKnown = r => st.history.some(x => x.ref && String(x.ref) === String(r) && (x.senderEmail || '') === (h.senderEmail || ''));
      const L = (msg.loads || []).find(L => L.status === 'covered' && (!h.ref || !L.ref || h.ref === L.ref || (!refKnown(L.ref) && h.load && h.load.weight && L.weight && Math.abs(Number(h.load.weight) - Number(L.weight)) <= Number(L.weight) * 0.02)) &&
        (((L.sender && L.sender.email) || '').toLowerCase() === (h.senderEmail || '') || (L.key || '').split('|')[0] === sk) &&
        SP.postLocs(h).o && sameCity(SP.postLocs(h).o, (L.stops && L.stops.picks && L.stops.picks[0]) || L.origin) && sameCity(SP.postLocs(h).d, L.dest) &&
        (!h.load || !h.load.weight || !L.weight || Math.abs(Number(h.load.weight) - Number(L.weight)) <= Number(L.weight) * 0.02));
      if (L) c = { at: now };
    }
    if (!c || c.reopened || c.at < new Date(h.at).getTime()) continue; // covered before you posted it: you posted it on purpose
    await patchHistory(h.at, h.key, x => { x.removing = now; });
    const res = await removeFromBoards(h, S, 'covered');
    await patchHistory(h.at, h.key, x => { delete x.removing; x.removed = { at: new Date().toISOString(), why: 'covered', sites: res.map(r => ({ site: r.site, ok: !!r.ok, error: r.error || '' })) }; });
    changed = true;
  }
  // an older email opened after a newer one from the same sender never rolls the posts back to its older details
  let olderMail = false;
  { const se = ((msg.sender && msg.sender.email) || '').toLowerCase();
    if (se && msg.mailAt) { const { lastMail = {} } = await chrome.storage.local.get('lastMail');
      if (lastMail[se] && msg.mailAt < lastMail[se] - 60000) olderMail = true;
      else if (!lastMail[se] || msg.mailAt > lastMail[se]) { lastMail[se] = msg.mailAt; await chrome.storage.local.set({ lastMail }); } } }
  // 2) same load, new details in a newer email -> replace the post
  for (const L of (olderMail ? [] : msg.loads || []).filter(L => L.status !== 'covered')) {
    { const pr = SP.findProfile(st, L.sender || msg.sender).profile; if (pr && pr.autoUpdate === false) continue; } // customers you post by hand only (Dantzler): never repost on its own
    const fresh = await SP.getAll();
    // the same load posted earlier with its first DELIVERY taken as the pickup (Brown Strauss "1st stop …" before SPOTR knew they always ship from Peotone)
    const lc = x => String((x && x.city) || '').toLowerCase();
    const h = SP.findPost(fresh.history, L) || (L.stops && L.stops.drops ? fresh.history.find(x => !x.twin && !x.removed && !x.replaced && (x.sites || []).some(z => z.posted) && Date.now() - new Date(x.at) < 3 * 864e5 &&
      ['', (L.key || '').split('|')[0]].includes((x.key || '').split('|')[0]) && // same customer (or posted earlier from a name-only sender)
      lc(SP.postLocs(x).d) === lc(L.dest) && lc(SP.postLocs(x).o) !== lc(L.origin) && L.stops.drops.some(d => lc(d) === lc(SP.postLocs(x).o))) : null)
      // ...or with a company name read as the town ("Apm Terminals Mobile, AL" for Mobile, AL): same customer, pickup and state, the town inside that name
      || fresh.history.find(x => !x.twin && !x.removed && !x.replaced && (x.sites || []).some(z => z.posted) && Date.now() - new Date(x.at) < 3 * 864e5 &&
        ['', (L.key || '').split('|')[0]].includes((x.key || '').split('|')[0]) && lc(SP.postLocs(x).o) === lc(L.origin) && SP.postLocs(x).d &&
        (SP.postLocs(x).d.state || '') === (L.dest.state || '') && lc(SP.postLocs(x).d) !== lc(L.dest) && new RegExp('\\b' + lc(L.dest).replace(/[^a-z ]/g, '') + '$').test(lc(SP.postLocs(x).d)));
    if (!h || h.removed || h.replaced || h.removing) continue;
    // the customer's setup now gives a commodity the post went up without (e.g. Southshore "Cardboard Boxes/Recycling materials")
    const comFix = !!(L.datCommodity && h.load && (!h.load.datCommodity || (L.comFixed && h.load.datCommodity !== L.datCommodity)) && !(h.sites || []).every(x => x.site !== 'dat'));
    // a customer rule now gives a different trailer length than the post went up with (e.g. RFP Lumber partials at 20')
    const lenFix = !!(h.load && !L.lengthFromEmail && L.length && h.load.length && Number(L.length) !== Number(h.load.length) && L.partial); // (also when the post went up as a full truck and the rule now makes it a partial)
    // the customer's set offset changed (Quad: $300 -> $200 under Daniel's target): repost at target - the new offset
    const offPr = SP.findProfile(st, L.sender || msg.sender).profile || {};
    const offFix = !!(h.load && h.load.rate != null && h.load.targetRate && L.targetRate && L.rate != null && !L.noPostRate && (offPr.force || []).includes('rateOffset') && offPr.rateOffset != null &&
      Number(h.load.targetRate) - Number(h.load.rate) !== Number(offPr.rateOffset) && Number(L.targetRate) - Number(L.rate) === Number(offPr.rateOffset));
    // Truckstop's commodity under an older guess ("Steel Products") and the customer's setup now says otherwise (RFP Lumber: Lumber)
    const tsComFix = !!(h.load && L.tsCommodity && h.load.tsCommodity !== L.tsCommodity && (SP.findProfile(st, L.sender || msg.sender).profile || {}).tsCommodity === L.tsCommodity && (h.sites || []).some(x => x.site === 'truckstop' && x.posted));
    // posted with a rate taken from OUR OWN quote (a customer's reply quoting our price): repost with no rate
    const rateFix = !!(h.load && h.load.rate != null && h.load.targetRate && L.rate == null && !L.targetRate && L.quoteRequest);
    // posted too early for the notice it needs ("Needs 2–3-day notice for pickup"): move the post to the right pickup day
    const dateFix = !!(h.load && h.load.pickupDate && L.pickupDate && L.pickupDate > h.load.pickupDate && /\b(?:notice|appointment|appt|lead|next\s+week)\b/i.test([L.note, L.special, L.infoNote].join(' ')));
    // the post went up with info that's only for you ("Needs a 1-day notice", "Next week for appointments"): repost without it
    const INFO = /\b(?:notice|next\s+week)\b/i;
    const infoFix = !!(h.load && INFO.test([h.load.special, h.load.dat && h.load.dat.comments].join(' ')) && !INFO.test([L.special, L.dat && L.dat.comments].join(' ')));
    // under 12,000 lbs and fits 40' open deck: the post should be a Hotshot (it went up as a Flatbed)
    const eqFix = !!(h.load && L.equipment === 'hotshot' && /^hotshot:/.test(L.eqSource || '') && h.load.equipment !== 'hotshot');
    // a multi-drop post that went up with every stop's weight/footage in the DAT comments (and the first drop as its destination): repost clean
    const stopFix = !!(h.load && L.stops && L.stops.drops && L.stops.drops.length > 1 && h.load.dat && /\d[\d,]* lbs/.test(h.load.dat.comments || '') && !/\d[\d,]* lbs/.test((L.dat && L.dat.comments) || ''));
    // posted with no rate under an older rule (Quad) and the customer's setup now posts target - offset: repost with the rate
    const priceFix = !!(h.load && h.load.noPostRate && h.load.rate == null && L.rate != null && L.targetRate && !L.noPostRate);
    // SPOTR now reads the stops differently than when it posted (e.g. a signature's "Peotone IL" was taken as a drop): repost with the right stops
    const dropList = x => ((x && x.stops && x.stops.drops) || []).map(d => `${d.city},${d.state}`.toLowerCase()).join('>');
    const dropFix = !!(h.load && ((h.load.dest && L.dest && lc(h.load.dest) !== lc(L.dest)) || (h.load.stops && dropList(h.load) !== dropList(L) && (L.stops || h.load.stops)) || (h.load.origin && L.origin && lc(h.load.origin) !== lc(L.origin))));
    // a multi-drop load that went up on Truckstop before SPOTR listed every drop there (only the final one): repost with all of them
    const tsStopsFix = !!(h.load && h.load.stops && h.load.stops.drops && h.load.stops.drops.length > 1 && !h.tsAllStops && (h.sites || []).some(x => x.site === 'truckstop' && x.posted));
    if (!comFix && !tsComFix && !offFix && !lenFix && !rateFix && !dateFix && !infoFix && !eqFix && !stopFix && !priceFix && !dropFix && !tsStopsFix) {
      if (h.srcFp ? SP.loadFp(L) === h.srcFp : (h.rate == null || L.rate == null || Number(h.rate) === Number(L.rate) || now - new Date(h.at) > 864e5)) continue; // nothing changed: leave it alone
      if (firstSeen <= new Date(h.at).getTime()) continue;     // an email you'd already seen before posting (older info)
    }
    const base = h.load || Object.assign({}, L, { rate: null });
    const next = Object.assign({}, base, {
      id: L.id, key: L.key, ref: L.ref || base.ref, origin: L.origin, dest: L.dest, stops: L.stops || null,
      pickupDate: L.pickupDate, deliveryDate: L.deliveryDate, weight: L.weight || base.weight, length: (L.lengthFromEmail || lenFix || eqFix) ? L.length : base.length, equipment: eqFix ? 'hotshot' : base.equipment, partial: L.partial != null ? L.partial : base.partial, alsoEquipment: L.alsoEquipment || base.alsoEquipment || [],
      targetRate: L.targetRate, rate: rateFix ? null : (priceFix || offFix) ? L.rate : L.targetRate ? Math.max(0, L.targetRate - (base.targetRate && base.rate != null ? base.targetRate - base.rate : (L.rateOffset || 0))) : base.rate,
      noPostRate: L.noPostRate || false, options: L.options && L.options.length ? L.options : base.options, note: L.note, special: L.note,
      dat: Object.assign({}, base.dat, { comments: L.dat && L.dat.comments }), datCommodity: (comFix ? L.datCommodity : '') || L.datCommodity || base.datCommodity, tsCommodity: L.tsCommodity || base.tsCommodity,
      replaceOf: h.at, sender: base.sender || L.sender, srcFp: SP.loadFp(L), mailAt: L.mailAt || msg.mailAt || base.mailAt || null, postTo: Object.fromEntries(['dat', 'truckstop'].map(s => [s, (h.sites || []).some(x => x.site === s)]))
    });
    // post the new version FIRST, then take the old one down only where the new one went up.
    // (Taking down first left a load off DAT when DAT then refused the new post.)
    const live = (h.sites || []).filter(x => x.posted).map(x => x.site);
    next.postTo = Object.fromEntries(['dat', 'truckstop'].map(s => [s, live.includes(s)]));
    await patchHistory(h.at, h.key, x => { x.removing = now; });
    const pr = await spotPost([next]).catch(e => ({ results: [{ sites: live.map(site => ({ site, ok: false, error: e.message })) }] }));
    const up = ((pr.results && pr.results[0] && pr.results[0].sites) || []).filter(r => r.ok && r.posted !== false).map(r => r.site);
    const res = up.length ? await removeFromBoards(h, S, 'updated', up) : [];
    await patchHistory(h.at, h.key, x => {
      delete x.removing;
      const left = live.filter(s => !up.includes(s));
      if (!left.length) x.replaced = { at: new Date().toISOString(), sites: res.map(r => ({ site: r.site, ok: !!r.ok, error: r.error || '' })) };
      else { // the old post stays up on the board that refused the update (still covered-tracked); try again next sync
        (x.sites || []).forEach(z => { if (up.includes(z.site)) z.posted = false; });
        x.updateFailed = { at: new Date().toISOString(), sites: left };
      }
    });
    if (up.length) for (const tw of (await SP.getAll()).history.filter(x => x.twin && x.key === h.key && !x.removed && !x.replaced && new Date(x.at) <= new Date(h.at).getTime() + 6e5 && new Date(x.at) >= new Date(h.at).getTime() - 6e4)) {
      const r3 = await removeFromBoards(tw, S, 'updated', up);
      await patchHistory(tw.at, tw.key, x => { x.replaced = { at: new Date().toISOString(), sites: r3.map(r => ({ site: r.site, ok: !!r.ok, error: r.error || '' })) }; });
    }
    log('update', { lane: `${next.origin.city} > ${next.dest.city}`, posted: up, kept: live.filter(s => !up.includes(s)), results: pr.results });
    changed = true;
  }
  // 3) Steve's newest Available list: his loads that are no longer on it are covered -> take them down
  let prof = msg.sender && SP.findProfile(st, msg.sender).profile;
  const list = (msg.loads || []);
  const sEmail = ((msg.sender && msg.sender.email) || '').toLowerCase();
  // CoWork learns list senders by itself: someone who emails 3+ open loads at once (a list / table, not quote requests) sends full lists,
  // so each newer list replaces the last one, like Steve's and Quad's do in Collin's SPOTR. (Settings → Customers → "Full lists" to change it.)
  if (st.settings.autoLists && sEmail && msg.mailAt && list.filter(L => L.status !== 'covered' && !L.quoteRequest).length >= 3 && !(prof && (prof.listReplaces || (prof.userSet || {}).listReplaces))) {
    const fresh = await SP.getAll(); const key = prof ? Object.keys(fresh.profiles).find(k => fresh.profiles[k] === prof || (fresh.profiles[k].email || '') === (prof.email || '')) : sEmail;
    const p = fresh.profiles[key] || { email: sEmail, name: (msg.sender && msg.sender.name) || '', lockEquipment: false, posts: 0 };
    p.listReplaces = true; p.listLearned = new Date().toISOString(); fresh.profiles[key] = p;
    await SP.save({ profiles: fresh.profiles }); prof = p;
    log('learned-list-sender', { sender: sEmail, loads: list.length });
  }
  if (prof && prof.listReplaces && msg.mailAt && sEmail && list.filter(L => L.status !== 'covered').length >= (prof.listMin || 2)) { // Quad's Spot Quote emails: even a 1-load email is the whole list
    const { lastList = {} } = await chrome.storage.local.get('lastList');
    if (!lastList[sEmail] || msg.mailAt >= lastList[sEmail]) {
      lastList[sEmail] = msg.mailAt; await chrome.storage.local.set({ lastList });
      const fresh = await SP.getAll();
      // Quad: the Spot Quote list is the whole board for every Quad load, so a load you posted from Daniel's email (matched to its Load Id) counts too
      const quadList = sEmail === 'carrierdevelopment@quad.com';
      const mine = h => (h.senderEmail || '') === sEmail || (quadList && /@quad\.com$/.test(h.senderEmail || '') && h.load && h.load.loadId);
      const onList = h => list.some(L => (tripNo(h.load && h.load.tripId) && tripNo(L.tripId) && tripNo(h.load.tripId) === tripNo(L.tripId)) || // Quad: the Trip Id ties Daniel's loads and the Spot Quote rows together
        (h.ref && L.ref && String(h.ref) === String(L.ref)) || (h.load && h.load.loadId && L.loadId && String(h.load.loadId) === String(L.loadId)) ||
        (!h.ref || !L.ref) && sameCity(SP.postLocs(h).o, (L.stops && L.stops.picks && L.stops.picks[0]) || L.origin) && sameCity(SP.postLocs(h).d, L.dest));
      let gone = fresh.history.filter(h => mine(h) && now - new Date(h.at) < 10 * 864e5 && !h.removed && !h.replaced && !h.removing &&
        (h.sites || []).some(x => x.posted) && (h.mailAt ? h.mailAt < msg.mailAt : new Date(h.at).getTime() < msg.mailAt - 60000) && !onList(h)); // from an older email than this list (or posted before it was sent), and not on it
      // Quad: a load left off the newer email but still on the QuadBLU bid board still needs coverage -> it stays up
      if (/@quad\.com$/i.test(sEmail) && gone.length) {
        const board = await quadBoardTrips().catch(() => null);
        if (board) {
          const keep = gone.filter(h => quadTrip(h) && board.has(quadTrip(h)));
          if (keep.length) { gone = gone.filter(h => !keep.includes(h)); log('list-kept-on-quadblu', { sender: sEmail, lanes: keep.map(h => `Q${quadTrip(h)} ${h.lane}`) }); }
        }
      }
      for (const h of gone) {
        await patchHistory(h.at, h.key, x => { x.removing = now; });
        const res = await removeFromBoards(h, S, 'not on newer list');
        await patchHistory(h.at, h.key, x => { delete x.removing; x.removed = { at: new Date().toISOString(), why: 'not on newer list', sites: res.map(r => ({ site: r.site, ok: !!r.ok, error: r.error || '' })) }; });
        if (h.key) { const c = (await SP.getAll()).covered; if (!c[h.key] || c[h.key].reopened) { c[h.key] = { at: Date.now(), mailAt: msg.mailAt, why: 'not on newer list' }; await SP.save({ covered: c }); } }
        changed = true;
      }
      if (gone.length) log('list-takedown', { sender: sEmail, mailAt: new Date(msg.mailAt).toISOString(), lanes: gone.map(h => h.lane) });
      // ...and every load on it that isn't up yet goes up on its own (so the boards always match his newest list)
      if (prof.autoPostList && Math.abs(Date.now() - msg.mailAt) < 12 * 3600e3) {
        const st2 = await SP.getAll();
        const { autoTried = {} } = await chrome.storage.local.get('autoTried');
        const todo = list.filter(L => L.status === 'available' && !(L.missing && L.missing.length) && L.origin && L.dest && L.equipment && L.weight &&
          !SP.findPost(st2.history, L, 3) &&
          !(st2.covered[L.key] && !st2.covered[L.key].reopened) && !(L.ref && st2.covered[sEmail + '|#' + L.ref] && !st2.covered[sEmail + '|#' + L.ref].reopened) &&
          !(autoTried[L.key] && Date.now() - autoTried[L.key] < 30 * 60000));
        for (const L of todo) { autoTried[L.key] = Date.now(); }
        if (todo.length) {
          await chrome.storage.local.set({ autoTried });
          const pr = await spotPost(todo.map(L => Object.assign({}, L, { srcFp: SP.loadFp(L), auto: true, mailAt: L.mailAt || msg.mailAt })));
          log('list-autopost', { sender: sEmail, mailAt: new Date(msg.mailAt).toISOString(), lanes: todo.map(L => `#${L.ref} ${L.origin.city} > ${L.dest.city}`), results: (pr.results || []).map(r => (r.sites || []).map(x => `${x.site}:${x.posted ? 'ok' : (x.error || x.postError || 'failed')}`).join(',')) });
          changed = true;
        }
      }
    }
  }
  if (/@quad\.com$/i.test(sEmail)) quadBoardSync(true).catch(() => {}); // a Quad email: check the bid board right away too
  // a board that hiccuped earlier: try those posts again (at most every 90 seconds per board)
  for (const site of ['truckstop', 'dat']) retryWaiting(site).catch(() => {});
  return { changed };
}

async function startWorker() {
  try { await closeWorkerWindows(); await sleep(3000); lastWarm = 0; await warmNow(); } catch (e) { /* loads on first use */ }
}
chrome.runtime.onStartup.addListener(startWorker);
chrome.runtime.onInstalled.addListener(() => startWorker());
// one-time repair (1.35.6): Daniel's "Wichita got booked but thank you" (11/10 12:02 PM) marked his whole list covered and took 11 other loads down.
// Clear those covered marks so the 11 show as available again (Wichita stays covered).
async function fixQuadCov() {
  const { fixQuadCov1 } = await chrome.storage.local.get('fixQuadCov1');
  if (fixQuadCov1) return;
  const st = await SP.getAll();
  const cov = st.covered || {};
  let n = 0;
  for (const h of st.history || []) {
    if ((h.senderEmail || '').toLowerCase() !== 'djschoen@quad.com' || !h.removed || h.removed.why !== 'covered' || !/^2026-11-10T1[78]:/.test(h.removed.at || '')) continue;
    const d = SP.postLocs(h).d;
    if (d && /wichita/i.test(d.city || '')) continue;
    if (cov[h.key]) { delete cov[h.key]; n++; }
    if (h.ref && cov['djschoen@quad.com|#' + h.ref]) { delete cov['djschoen@quad.com|#' + h.ref]; n++; }
  }
  if (n) await SP.save({ covered: cov });
  await chrome.storage.local.set({ fixQuadCov1: Date.now() });
  log('repair', { what: 'quad covered marks', cleared: n });
}
fixQuadCov().catch(() => {});

chrome.windows.onFocusChanged.addListener(async id => {
  const { worker = {} } = await chrome.storage.session.get('worker');
  if (worker.win != null && id === worker.win) chrome.windows.update(id, { state: 'minimized' }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg && ['QUOTE', 'RATE', 'RATEVIEW', 'SPOT_POST', 'RETRY_SITE', 'WHOAMI', 'FILL'].includes(msg.type)) HERE_UNTIL = Date.now() + 3 * 60000;   // you clicked: this computer may take a board back
  if (msg && msg.type === 'USE_HERE') { HERE_UNTIL = Date.now() + 3 * 60000; (async () => { const sites = msg.site ? [msg.site] : Object.keys(await elseMap()); for (const s of sites) { await setElse(s, false); await forgetToken(s); await boardToken(s, true).catch(() => null); } respond({ ok: true }); })(); return true; }
  if (msg.type === 'QUAD_BOARD') { quadBoardSync(true).then(respond, e => respond({ ok: false, error: e.message })); return true; }
  if (msg.type === 'WARM') { warm().then(() => respond({ ok: true }), () => respond({ ok: false })); return true; }
  if (msg.type === 'CITYSTATE') { cityState(msg.city).then(r => respond(r), e => respond({ error: e.message })); return true; }
  if (msg.type === 'MILES') { laneMiles(msg.origin, msg.dest).then(m => respond({ miles: m }), e => respond({ error: e.message })); return true; }
  if (msg.type === 'RATEVIEW') { rateView(msg.load).then(respond, e => respond({ ok: false, error: e.message })); return true; }
  if (msg.type === 'REMOVE_SITE') { removeSite(msg).then(respond, e => respond({ ok: false, error: e.message })); return true; } // the red ✕ DAT / ✕ TS under a load
  if (msg.type === 'RETRY_SITE') { retrySite(msg).then(respond, e => respond({ error: e.message })); return true; }
  if (msg.type === 'SYNC') { sync(msg).then(respond, e => respond({ error: e.message })); return true; }
  if (msg.type === 'PDF_TEXT') { (async () => { await ensureOffscreen(); const r = await offMsg({ target: 'offscreen', type: 'PDF', b64: msg.b64 }); closeOffscreenSoon(); return r; })().then(respond, e => respond({ ok: false, error: e.message })); return true; }
  if (msg.type === 'OCR_IMG') { ocrImage(msg).then(respond, e => respond({ ok: false, error: e.message })); return true; }
  if (msg.type === 'QUOTE') { quickQuote(msg.load).then(respond, e => respond({ error: e.message })); return true; }
  if (msg.type === 'WHOAMI') { whoAmI(msg.site, msg.fresh).then(respond, e => respond({ site: msg.site, ok: false, error: e.message })); return true; }
  if (msg.type === 'SPOT_POST') { posting++; spotPost(msg.loads).then(respond, e => respond({ error: e.message })).finally(() => posting--); return true; }
  if (msg.type === 'CHECK_UPDATE') { checkForUpdate().then(respond); return true; }
  if (msg.type === 'OPEN_OPTIONS') { chrome.runtime.openOptionsPage(); respond({ ok: true }); }
});

// ---------- Quad's bid board (QuadBLU vendor portal → Spot Quote Loads) ----------
// The board is the truth: a Quad load you posted whose Trip Id is no longer on it was taken off the bid board -> take it down from DAT + Truckstop.
// Uses your normal QuadBLU sign-in in Chrome (nothing to set up). Checked every 10 minutes and whenever a Quad email is read.
const QB = 'https://quadblu.qg.com';
const tripNo = v => { const m = String(v || '').match(/(\d{6,9})/); return m ? m[1] : ''; };
async function quadFetch(path, body) {
  const opts = { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }, body: JSON.stringify(body || {}) };
  try { const r = await fetch(QB + path, opts); const t = await r.text(); if (r.ok && /^\s*[\[{]/.test(t)) return JSON.parse(t); } catch (e) { /* try through an open QuadBLU tab */ }
  for (const tb of await chrome.tabs.query({ url: QB + '/*' })) { // your QuadBLU tab makes the same call with its own sign-in
    try { const [res] = await chrome.scripting.executeScript({ target: { tabId: tb.id }, args: [path, opts], func: async (p, o) => { try { const r = await fetch(p, o); const t = await r.text(); return r.ok && /^\s*[\[{]/.test(t) ? t : null; } catch (e) { return null; } } });
      if (res && res.result) return JSON.parse(res.result); } catch (e) { /* next tab */ }
  }
  return null;
}
async function quadCarrierId() {
  const { quadCarrier } = await chrome.storage.local.get('quadCarrier'); if (quadCarrier) return quadCarrier;
  const j = await quadFetch('/site/VendorPortal/GetCarriersForSpotQuoting', {});
  const arr = Array.isArray(j) ? j : (j && (j.data || Object.values(j).find(Array.isArray))) || [];
  const c = arr.find(x => /fide/i.test(JSON.stringify(x))) || arr[0];
  const id = c && (c.carrierId || c.CarrierId || c.id || c.value);
  if (id) await chrome.storage.local.set({ quadCarrier: id });
  return id || null;
}
// a posted load's Trip Id: from its Spot Quote row / Daniel's matched load, or Daniel's picture "Source Load" number (= the Trip Id)
const quadTrip = h => tripNo((h.load && h.load.tripId) || '') || (/^\d{7}$/.test(String(h.ref || '')) && !(h.load && h.load.loadId) ? String(h.ref) : '');
// the Trip Ids on QuadBLU right now (or from the last look in the past 15 minutes); null when the board can't be read
async function quadBoardTrips() {
  const carrierId = await quadCarrierId().catch(() => null);
  if (carrierId) {
    const rows = await quadFetch('/site/VendorPortal/GetExternalSpotQuotes', { carrierId });
    const list = Array.isArray(rows) ? rows : (rows && (rows.data || Object.values(rows).find(Array.isArray))) || null;
    if (list && list.length) { const trips = new Set(list.map(r => tripNo(r.tripId)).filter(Boolean)); await chrome.storage.local.set({ quadBoard: { at: Date.now(), trips: [...trips] } }); return trips; }
  }
  const { quadBoard } = await chrome.storage.local.get('quadBoard');
  return quadBoard && Date.now() - quadBoard.at < 15 * 60000 && (quadBoard.trips || []).length ? new Set(quadBoard.trips) : null;
}
let quadBusy = null, quadLast = 0;
async function quadBoardSync(force) {
  if (quadBusy) return quadBusy;
  if (!force && Date.now() - quadLast < 4 * 60000) return { skipped: 'recent' };
  quadBusy = (async () => {
    const st = await SP.getAll(), now = Date.now();
    const isQuad = h => /@quad\.com$/i.test(h.senderEmail || '');
    const up = st.history.filter(h => isQuad(h) && !h.twin && !h.removed && !h.replaced && !h.removing && (h.sites || []).some(x => x.posted) && now - new Date(h.at) < 10 * 864e5);
    if (!up.length) return { ok: true, posted: 0 };          // nothing of Quad's up: no need to ask the board
    quadLast = Date.now();
    const carrierId = await quadCarrierId(); if (!carrierId) return { ok: false, error: 'QuadBLU sign-in needed' };
    const rows = await quadFetch('/site/VendorPortal/GetExternalSpotQuotes', { carrierId });
    const list = Array.isArray(rows) ? rows : (rows && (rows.data || Object.values(rows).find(Array.isArray))) || null;
    if (!list || !list.length) return { ok: false, error: list ? 'board came back empty (left as is)' : 'QuadBLU sign-in needed' }; // never take everything down on a hiccup
    const onBoard = new Set(list.map(r => tripNo(r.tripId)).filter(Boolean));
    await chrome.storage.local.set({ quadBoard: { at: Date.now(), trips: [...onBoard] } });
    // a posted load's Trip Id: from its Spot Quote row / Daniel's matched load, or Daniel's picture "Source Load" number (= the Trip Id)
    const trip = quadTrip;
    const gone = up.filter(h => trip(h) && !onBoard.has(trip(h)));
    const S = st.settings;
    for (const h of gone) {
      await patchHistory(h.at, h.key, x => { x.removing = Date.now(); });
      const res = await removeFromBoards(h, S, 'off Quad bid board');
      await patchHistory(h.at, h.key, x => { delete x.removing; x.removed = { at: new Date().toISOString(), why: 'off Quad bid board', sites: res.map(r => ({ site: r.site, ok: !!r.ok, error: r.error || '' })) }; });
      if (h.key) { const c = (await SP.getAll()).covered; if (!c[h.key] || c[h.key].reopened) { c[h.key] = { at: Date.now(), why: 'off Quad bid board' }; await SP.save({ covered: c }); } }
    }
    if (gone.length) log('quad-board-takedown', { onBoard: onBoard.size, lanes: gone.map(h => `Q${trip(h)} ${h.lane}`) });
    return { ok: true, onBoard: onBoard.size, posted: up.length, removed: gone.length };
  })();
  try { return await quadBusy; } finally { quadBusy = null; }
}
chrome.alarms.create('quadBoard', { periodInMinutes: 10 });
chrome.alarms.create('retryBoards', { periodInMinutes: 5 }); // posts a board timed out on ("Truckstop hiccup …") go up again on their own
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'quadBoard') quadBoardSync(false).catch(() => {});
  if (a.name === 'retryBoards') for (const site of ['truckstop', 'dat']) retryWaiting(site).catch(() => {});
});

// ---------- Settings → "Board sign-ins": WHO is signed in on DAT One / Truckstop (so a coworker can see SPOTR posts under the right profile) ----------
const jwtBody = t => { try { return JSON.parse(atob(String(t || '').replace(/^bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };
function pickWho(obj) { // name / email / company from whatever fields a board's sign-in carries
  const flat = {}; const walk = (o, d) => { if (!o || typeof o !== 'object' || d > 3) return; for (const [k, v] of Object.entries(o)) { const kk = k.split('/').pop(); if (v && typeof v === 'object') walk(v, d + 1); else if (v != null && v !== '' && flat[kk] == null) flat[kk] = String(v); } };
  walk(obj, 0);
  const get = re => { const k = Object.keys(flat).find(x => re.test(x)); return k ? flat[k] : ''; };
  const email = get(/^e-?mail(address)?$|^userEmail$|^preferred_username$|^upn$/i) || Object.values(flat).find(v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) || '';
  const first = get(/^(given_?name|first_?name|firstName)$/i), last = get(/^(family_?name|last_?name|lastName|surname)$/i);
  const name = get(/^(name|full_?name|fullName|displayName|userName)$/i) || [first, last].filter(Boolean).join(' ');
  const company = get(/^(company_?name|companyName|organization_?name|orgName|accountName|account_?name|carrierName|brokerName|officeName)$/i);
  return { name: /@/.test(name) ? '' : name, email, company };
}
async function whoAmI(site, fresh) {
  const S = (await SP.getAll()).settings; const label = S.sites[site].label;
  if (fresh) { await forgetToken(site).catch(() => {}); if (site === 'dat') await chrome.storage.local.remove('datUser'); } // "Check again": read the sign-in Chrome has NOW (after switching accounts)
  const t = await boardToken(site, !!fresh);
  if (!t || !t.ok) return { site, label, ok: false, error: (t && t.error) || `Not signed in to ${label}` };
  let who = { name: '', email: '', company: '' }, userId = '';
  if (site === 'truckstop') {
    const p = jwtBody(t.jwt); who = pickWho(p); userId = String((p.claims || {}).v5AccountUserId || '');
  } else {
    const p = jwtBody(t.tok); who = pickWho(p); userId = t.user || '';
    if (userId && (!who.email || !who.name)) { // DAT's own account record for that user
      try { const r = await fetch(`https://identity.api.dat.com/account/v1/users/${userId}`, { headers: { Authorization: t.tok, Accept: 'application/json' } });
        if (r.ok) { const j = await r.json(); const w = pickWho(j); who = { name: who.name || w.name, email: who.email || w.email, company: who.company || w.company }; } } catch (e) { /* the token's own details are enough */ }
    }
  }
  const postAs = site === 'truckstop' && S.tsPostAsUserId && userId && S.tsPostAsUserId.toLowerCase() !== userId.toLowerCase() ? S.tsPostAsUserId : '';
  return { site, label, ok: true, name: who.name, email: who.email, company: who.company, userId, postAs, until: t.exp ? new Date(t.exp).toISOString() : '' };
}

// ---------- TRUCKR (carrier replies) asks SPOTR for the loads you have up on DAT + Truckstop ----------
// Read-only: SPOTR's posting records (full details) + what's live on each board right now, with SPOTR's sign-in.
// "light" = only a sign-in SPOTR already has or a board tab you have open (never loads a board in the background).
async function truckrLoads(msg) {
  const st = await SP.getAll(), S = st.settings, now = Date.now();
  const posts = (st.history || []).filter(h => now - new Date(h.at) < 10 * 864e5 && !h.removed && !h.replaced && h.load && (h.sites || []).some(x => x.posted))
    .map(h => ({ at: h.at, key: h.key, ref: h.ref, sender: h.sender, senderEmail: h.senderEmail, ids: h.ids, twin: !!h.twin, equipment: h.equipment, rate: h.rate,
      sites: (h.sites || []).filter(x => x.posted).map(x => x.site), load: h.load }));
  const out = { ok: true, version: chrome.runtime.getManifest().version, at: new Date().toISOString(), posts,
    equipment: S.equipment.map(e => ({ key: e.key, name: e.name, length: e.length })), options: S.options.map(o => ({ key: o.key, name: o.name })), live: {},
    // every customer SPOTR knows (email or @domain): TRUCKR never shows on their emails
    customers: Object.entries(st.profiles || {}).filter(([k, p]) => p && !p.ignore).map(([k, p]) => String(p.email || k).toLowerCase()).filter(k => /@/.test(k)) };
  if (msg.live) {
    await Promise.all(SITES.filter(s => S.sites[s].enabled).map(async site => {
      try {
        if (msg.live === 'light' && tokWait[site]) { out.live[site] = { ok: false, error: 'signing in' }; return; } // a quick check never waits on a sign-in
        for (let attempt = 0; attempt < 2; attempt++) {
          const t = await boardToken(site, attempt > 0, msg.live === 'light');
          if (!t || !t.ok) { out.live[site] = { ok: false, error: (t && t.error) || 'not signed in' }; return; }
          const r = await Promise.race([BOARDS[site].list(msg.unposted && site === 'dat' ? { unposted: true } : null, { store: st, tsJwt: t.jwt, datTok: t.tok, datUser: t.user }), sleep(25000).then(() => ({ ok: false, error: 'timeout' }))]);
          if (r && r.error === 'stale') { await forgetToken(site); if (await staleSeen(site, t)) { out.live[site] = { ok: false, error: 'in use on your other computer' }; return; } if (msg.live === 'light') { out.live[site] = { ok: false, error: 'sign-in expired' }; return; } continue; }
          out.live[site] = r; return;
        }
        out.live[site] = { ok: false, error: 'sign-in' };
      } catch (e) { out.live[site] = { ok: false, error: e.message }; }
    }));
  }
  return out;
}
chrome.runtime.onMessageExternal.addListener((msg, sender, respond) => {
  if (!msg || msg.app !== 'TRUCKR' || !sender.id) return;
  if (msg.type === 'PING') { respond({ ok: true, version: chrome.runtime.getManifest().version }); return; }
  if (msg.type === 'TRUCKR_LOADS') { truckrLoads(msg).then(respond, e => respond({ ok: false, error: e.message })); return true; }
});

chrome.runtime.onInstalled.addListener(async details => {
  const raw = await chrome.storage.local.get(['profiles']);
  if (!raw.profiles) await chrome.storage.local.set({ profiles: SP.SEED_PROFILES });
  if (details.reason === 'install' && SP.EDITION.cowork) chrome.runtime.openOptionsPage(); // CoWork: first thing, fill in your name, email and phone
  // clean up "covered" notes that were wrongly picked up from your own emails
  { const st = await SP.getAll(); const dom = '@' + (st.settings.myDomain || (SP.EDITION.cowork ? 'no-domain.invalid' : 'fidefreight.com'));
    let ch = false; for (const k of Object.keys(st.covered)) if (k.split('|')[0].endsWith(dom)) { delete st.covered[k]; ch = true; }
    if (ch) await SP.save({ covered: st.covered }); }
  { // migrations: new Truckstop start page, NewTechWood quote-only
    const st = await SP.getAll(); let ch = false;
    const ts = st.settings.sites.truckstop;
    if (!ts.urlLocked && !ts.urlLearned && /^https:\/\/app\.truckstop\.com\/?$/.test(ts.url)) {
      Object.assign(ts, { url: SP.DEFAULT_SETTINGS.sites.truckstop.url, preSteps: SP.DEFAULT_SETTINGS.sites.truckstop.preSteps, preStepsAny: true }); ch = true;
    }
    const dat = st.settings.sites.dat;
    if (!dat.urlLocked && !dat.urlLearned && /^https:\/\/one\.dat\.com\/my-shipments\/?$/.test(dat.url)) { dat.url = SP.DEFAULT_SETTINGS.sites.dat.url; ch = true; }
    if (SP.SEED_PROFILES['@newtechwood.com'] && !st.profiles['@newtechwood.com']) { st.profiles['@newtechwood.com'] = SP.SEED_PROFILES['@newtechwood.com']; ch = true; }
    if (ch) await SP.save({ settings: st.settings, profiles: st.profiles });
  }
  if (details.reason === 'update') await chrome.storage.local.set({ justUpdated: { from: details.previousVersion, to: chrome.runtime.getManifest().version, at: Date.now() } });
  // put the new version into tabs that are already open (no page refresh needed)
  const m = chrome.runtime.getManifest();
  for (const cs of m.content_scripts) {
    const tabs = await chrome.tabs.query({ url: cs.matches });
    for (const t of tabs) chrome.scripting.executeScript({ target: { tabId: t.id }, files: cs.js }).catch(() => {});
  }
});

// ---------- cloud updates (Chrome Web Store) ----------
// When Chrome has downloaded a new version, apply it right away unless a post is running.
let posting = 0;
chrome.runtime.onUpdateAvailable.addListener(async () => {
  while (posting > 0) await sleep(1000);
  chrome.runtime.reload();
});
// ---------- free updates from a synced folder (OneDrive / SharePoint) ----------
// The extension folder lives in a synced folder. When a new version lands on disk, build.json
// lists every file's size. Only when all files have finished syncing do we reload into it.
const cmpVer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
async function diskBuild() {
  const r = await fetch(chrome.runtime.getURL('build.json') + '?t=' + Date.now(), { cache: 'no-store' });
  return r.json();
}
async function diskReady(build) {
  // check every file at once (fast) — skip images, they never change between versions
  const checks = await Promise.all(Object.entries(build.files).filter(([p]) => !/\.png$/i.test(p)).map(async ([path, size]) => {
    const r = await fetch(chrome.runtime.getURL(path) + '?t=' + Date.now(), { cache: 'no-store' }).catch(() => null);
    return !!r && r.ok && (await r.arrayBuffer()).byteLength === size;
  }));
  return checks.every(Boolean);
}
async function checkDisk(applyNow) {
  const running = chrome.runtime.getManifest().version;
  let build;
  try { build = await diskBuild(); } catch (e) { return { status: 'no_update', version: running }; }
  if (cmpVer(build.version, running) <= 0) return { status: 'no_update', version: running };
  if (!(await diskReady(build))) return { status: 'syncing', version: build.version };
  if (applyNow) { setTimeout(async () => { const t = Date.now(); while (posting > 0 && Date.now() - t < 15000) await sleep(500); chrome.runtime.reload(); }, 250); } // never wait more than 15 s
  return { status: 'update_available', version: build.version };
}
// SPOTR CoWork: new versions come from GitHub (ycmxrrow/truckr-updates, folder spotr-cowork/), installed by update.html into the coworker's folder
const GH_SPOTR = 'https://raw.githubusercontent.com/ycmxrrow/truckr-updates/main/spotr-cowork/';
async function checkGitHub() {
  const running = chrome.runtime.getManifest().version;
  try {
    const r = await fetch(GH_SPOTR + 'build.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return { status: 'error', error: 'GitHub ' + r.status };
    const b = await r.json();
    if (cmpVer(String(b.version), running) <= 0) { try { chrome.action.setBadgeText({ text: '' }); } catch (e) { /* */ } return { status: 'no_update', version: running }; }
    try { chrome.action.setBadgeText({ text: 'UP' }); chrome.action.setBadgeBackgroundColor({ color: '#ff5e14' }); } catch (e) { /* */ }
    return { status: 'github', version: b.version };
  } catch (e) { return { status: 'error', error: e.message }; }
}
if (SP.EDITION && SP.EDITION.cowork) { // look once a day, show "UP" on the icon when there's a new version (nothing installs without a click)
  chrome.alarms.create('ghUpdate', { periodInMinutes: 360, delayInMinutes: 1 });
  chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ghUpdate') checkGitHub().catch(() => {}); });
}
async function checkForUpdate() {
  if (SP.EDITION && SP.EDITION.cowork) { const g = await checkGitHub(); if (g.status !== 'error') return g; return checkDisk(true); }
  if (!('update_url' in chrome.runtime.getManifest())) return checkDisk(true);
  try {
    const r = await chrome.runtime.requestUpdateCheck();
    const status = r.status || r[0], version = r.version || (r[1] && r[1].version);
    return { status, version };
  } catch (e) { return { status: 'error', error: e.message }; }
}
// No automatic checks: updates install only when you click "Check for updates" in the popup.

// Keyboard shortcut (default Alt+Shift+S): Spot Post the email that's open right now
chrome.commands.onCommand.addListener(async cmd => {
  if (cmd !== 'spot-post-selected') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return;
  let r = null;
  try { r = await chrome.tabs.sendMessage(tab.id, { type: 'SPOT_POST_SELECTED' }); } catch (e) { /* not an inbox tab */ }
  if (!r || !r.ok) { try { await chrome.action.openPopup(); } catch (e) { /* older Chrome */ } }
});

// ---------- CLOSR bridge (1.43.0): EMAILR inside CLOSR hands SPOTR an email; SPOTR reads it, Collin reviews in EMAILR, then SPOTR posts with Chrome's own DAT / Truckstop sign-ins ----------
const CLOSR_BR = 'http://127.0.0.1:47615'; let closrBrRunning = false, closrBrGen = 0, closrBrBeat = 0;
/* 1.44.4: a request that never answers can't lock the bridge any more (every poll times out, and the 30-second alarm restarts a stalled loop) */
async function closrBridgeLoop() {
  if (closrBrRunning && Date.now() - closrBrBeat < 70000) return;
  const gen = ++closrBrGen; closrBrRunning = true;
  try {
    while (gen === closrBrGen) {
      closrBrBeat = Date.now(); let j = null; const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
      try { const r = await fetch(CLOSR_BR + '/bridge/next?tool=spotr&wait=20&v=' + chrome.runtime.getManifest().version, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('bridge'); j = await r.json(); }
      catch (e) { clearTimeout(to); await new Promise(res => setTimeout(res, 5000)); continue; }   // CLOSR not open: try again shortly
      clearTimeout(to);
      if (j && j.job) { closrBrBeat = Date.now(); if ((j.job.msg || {}).action === 'boards') closrBridgeJob(j.job).catch(() => {}); else await closrBridgeJob(j.job); }   /* 1.44.12: BIDR's board read runs beside EMAILR's requests, never in front of them */
    }
  } finally { if (gen === closrBrGen) closrBrRunning = false; }
}
const brLoc = l => l ? [l.city, l.state].filter(Boolean).join(', ') : '';
function brView(L, st) {   // what EMAILR shows for review; SPOTR's own load stays inside it untouched
  let eq = ''; try { eq = SP.eqName(st.settings, L.equipment) || L.equipment || ''; } catch (e) { eq = L.equipment || ''; }
  return Object.assign({}, L, { equipmentName: eq, summary: [L.ref ? '#' + L.ref : '', brLoc(L.origin) + ' → ' + brLoc(L.dest), L.pickupDate || '', [eq, L.length ? L.length + ' ft' : ''].filter(Boolean).join(' ')].filter(Boolean).join(' · ') });
}
// 1.44.10: tells CLOSR (BIDR) right away when SPOTR posts, so the bid board updates without waiting for its next check. Never blocks posting
function closrEvent(kind, data) { try { fetch(CLOSR_BR + '/bridge/event?tool=spotr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ kind, at: new Date().toISOString() }, data || {})) }).catch(() => {}); } catch (e) {} }
async function closrBridgeJob(job) {
  let out; const m = job.msg || {};
  try {
    if (m.action === 'preview') {
      const st = await SP.getAll(); const sender = { name: m.from || '', email: String(m.addr || '').toLowerCase(), subject: m.subject || '' };
      const all = SP.parseEmail(String(m.subject || '') + '\n' + String(m.text || ''), sender, st) || [];
      const open = all.filter(L => L && L.origin && L.dest && L.status !== 'covered'); const covered = all.length - open.length;
      if (!open.length) out = { ok: false, error: all.length ? 'Every load in this email is already covered.' : 'SPOTR could not read a load from this email.' };
      else { const loads = open.map(L => brView(L, st)); out = { ok: true, loads, load: loads[0], boards: ['DAT', 'Truckstop'], summary: loads.length > 1 ? loads.length + ' loads in this email' + (covered ? ' (' + covered + ' covered, skipped)' : '') : loads[0].summary }; }
    } else if (m.action === 'post') {
      const loads = (Array.isArray(m.loads) && m.loads.length ? m.loads : [m.load]).filter(Boolean);
      if (!loads.length) out = { ok: false, error: 'No load to post' };
      else {
        HERE_UNTIL = Date.now() + 3 * 60000;   // Collin asked for this post here: use this computer's board sign-ins
        for (const L of loads) { try { await SP.learn(L, L); } catch (e) {} }
        posting++; let res; try { res = await spotPost(loads); } finally { posting--; }
        const rs = (res && res.results) || []; const bad = [];
        rs.forEach(r => (r.sites || []).forEach(s => { if (!s.posted) bad.push((s.site === 'dat' ? 'DAT' : 'Truckstop') + ((s.error || s.postError) ? ' (' + (s.error || s.postError) + ')' : '')); }));
        const skipped = rs.filter(r => r.skipped).length;
        if (res && res.error) out = { ok: false, error: res.error };
        else if (bad.length) out = { ok: false, error: 'Not posted on ' + bad.join(', ') };
        else out = { ok: true, message: skipped === rs.length && rs.length ? 'Already posted in the last 30 minutes' : 'Posted ' + (loads.length > 1 ? loads.length + ' loads ' : '') + 'to DAT and Truckstop' };
        out.results = rs.map(r => ({ skipped: r.skipped || '', sites: (r.sites || []).map(x => ({ site: x.site, ok: !!x.ok, posted: !!x.posted, postId: x.postId || '', error: x.error || x.postError || '', missed: x.missed || [] })) }));   /* 1.44.11: BIDR shows exactly what each board did */
      }
    } else if (m.action === 'remove') {   // 1.44.13: BIDR's delete / unpost / edit: take one post down from DAT or Truckstop right now
      const st = await SP.getAll(), S = st.settings; const site = m.site === 'truckstop' ? 'truckstop' : 'dat';
      HERE_UNTIL = Date.now() + 3 * 60000;
      let r = await boardJob(site, S.sites[site].url, { type: 'REMOVE', site, match: { id: m.id || '', o: m.o, d: m.d, at: m.at || '', strict: !!m.id, hard: !!m.hard } }, 60000).catch(e => ({ ok: false, error: e.message }));
      if (r && r.error === 'stale') r = { ok: false, error: S.sites[site].label + ' wants you to sign in' };
      if (r && r.error === 'timeout') r = { ok: false, error: S.sites[site].label + ' did not answer in time' };
      if (r && r.ok && m.id) {   // SPOTR's own record of that post: taken down, so it never reposts or comes back
        const hist = st.history || []; let ch = false; const want = String(m.id).split('@');
        hist.forEach(h => { const have = String((h.ids || {})[site] || '').split('@'); if (h.removed || !have[0] || !(have[0] === want[0] || (have[1] && have[1] === want[1]))) return;
          h.sites = (h.sites || []).map(x => x.site === site ? Object.assign({}, x, { posted: false }) : x); if (!h.sites.some(x => x.posted)) h.removed = { at: new Date().toISOString(), why: 'removed in BIDR' }; ch = true; });
        if (ch) await SP.save({ history: hist });
      }
      out = Object.assign({ site }, r || { ok: false, error: 'no response' });
    } else if (m.action === 'refresh' || m.action === 'repost') {   // 1.44.14: BIDR's Refresh / Repost on a DAT post, the way DAT One does it
      HERE_UNTIL = Date.now() + 3 * 60000;
      const r = await Promise.race([apiJob('dat', m.action, { id: m.id || '' }), sleep(45000).then(() => ({ ok: false, error: 'timeout' }))]).catch(e => ({ ok: false, error: e.message }));
      out = Object.assign({ site: 'dat' }, r || { ok: false, error: 'no response' });
      if (out.error === 'login' || out.error === 'stale') out.error = 'DAT wants you to sign in';
    } else if (m.action === 'boards') {   // 1.44.10: BIDR (inside CLOSR) reads your live DAT + Truckstop posts and SPOTR's recent posts. Read-only
      out = await truckrLoads({ live: m.live === 'full' ? 'full' : 'light', unposted: !!m.unposted });
    } else if (m.action === 'quote') {   // 1.43.2: EMAILR's Quote button: the same quick quote as Outlook, priced with your margins
      const st = await SP.getAll(); const L = Object.assign({}, m.load || {}); delete L.equipmentName; delete L.summary;
      if (!L.sender) L.sender = { name: m.from || '', email: String(m.addr || '').toLowerCase(), subject: m.subject || '' };
      if (!L.origin || !L.dest) out = { ok: false, error: 'SPOTR needs a pickup and delivery to quote this.' };
      else {
        HERE_UNTIL = Date.now() + 3 * 60000;
        const res = await quickQuote(L);
        const q = SP.computeQuote(st, L, res.results || []);
        const greetOf = t => String(t || '').split('\n\n')[0];
        out = { ok: !!q.quote, error: q.quote ? '' : ((res.results || []).map(r => r.error).filter(Boolean)[0] || 'No rate came back from DAT or Truckstop'),
          quote: q.quote, base: q.base, src: q.src, margin: q.quote && q.base ? q.quote - q.base : q.margin, partialPct: q.partialPct, spread: q.spread, miles: L.routeMiles || L.miles || ((res.results || []).find(r => r.rates && r.rates.miles) || { rates: {} }).rates.miles || null,
          sources: (res.results || []).map(r => ({ name: r.name || (r.site === 'dat' ? 'DAT' : 'Truckstop'), ok: !!(r.ok && r.rates && r.rates.estimate), est: r.rates && r.rates.estimate, error: r.error || '' })),
          greet: greetOf(SP.quoteText(st, L, 1)), greetMany: greetOf(SP.quoteListText([L, L], { 0: 1, 1: 1 })) };
      }
    } else if (m.action === 'quoteSave') {   // you sent the quote from EMAILR: remember it (and learn the margin if you changed the price)
      const L = Object.assign({}, m.load || {}); delete L.equipmentName; delete L.summary;
      if (!L.sender) L.sender = { name: m.from || '', email: String(m.addr || '').toLowerCase(), subject: m.subject || '' };
      try { await SP.saveQuote(L, m.base, m.quote, !!m.learn); out = { ok: true }; } catch (e) { out = { ok: false, error: e.message }; }
    } else out = { ok: false, error: 'Unknown action' };
  } catch (e) { out = { ok: false, error: 'SPOTR: ' + ((e && e.message) || e) }; }
  try { await fetch(CLOSR_BR + '/bridge/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ id: job.id }, out)) }); } catch (e) {}
}
chrome.alarms.create('closr-bridge', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(a => { if (a && a.name === 'closr-bridge') closrBridgeLoop(); });
setTimeout(closrBridgeLoop, 500);
