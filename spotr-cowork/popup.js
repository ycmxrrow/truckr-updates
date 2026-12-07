(async function () {
  const $ = id => document.getElementById(id);
  const esc = SP.fmt.esc;
  $('opts').onclick = () => chrome.runtime.openOptionsPage();

  // ---- cloud update button ----
  const ver = chrome.runtime.getManifest().version;
  $('ver').textContent = 'v' + ver;
  const updMsg = t => { $('updMsg').style.display = 'block'; $('updMsg').textContent = t; };
  const { justUpdated } = await chrome.storage.local.get('justUpdated');
  if (justUpdated && Date.now() - justUpdated.at < 3 * 864e5) updMsg(`Updated to v${justUpdated.to} (was v${justUpdated.from}).`);
  $('upd').onclick = async () => {
    $('upd').disabled = true; updMsg('Checking for updates…');
    let r = await chrome.runtime.sendMessage({ type: 'CHECK_UPDATE' });
    // files still landing on disk: keep checking every second for up to 20s instead of making you retry
    for (let i = 0; i < 20 && r.status === 'syncing'; i++) {
      updMsg(`Getting v${r.version} ready…`);
      await new Promise(res => setTimeout(res, 1000));
      r = await chrome.runtime.sendMessage({ type: 'CHECK_UPDATE' });
    }
    $('upd').disabled = false;
    if (r.status === 'github') { updMsg(`v${r.version} is ready. Opening the updater…`); chrome.tabs.create({ url: chrome.runtime.getURL('update.html') }); }
    else if (r.status === 'update_available') updMsg(`Installing v${r.version || 'new'}… done in a second. Reopen this window to see it.`);
    else if (r.status === 'no_update') updMsg(`You're up to date (v${ver}).`);
    else if (r.status === 'throttled') updMsg('Chrome just checked a moment ago. Try again in a few minutes.');
    else if (r.status === 'syncing') updMsg(`v${r.version} isn't fully copied yet. Click again in a moment.`);
    else updMsg('Could not check right now: ' + (r.error || r.status));
  };

  // ---- a board your other computer is using: SPOTR waits (no sign-in fights); one click takes it back ----
  { const { spotrElsewhere: away = {} } = await chrome.storage.local.get('spotrElsewhere'); const names = { dat: 'DAT One', truckstop: 'Truckstop' }; const list = Object.keys(away).filter(k => names[k]);
    if (list.length) { const box = $('awayMsg'); box.style.display = 'block'; box.innerHTML = '<b>' + list.map(k => names[k]).join(' and ') + '</b> ' + (list.length > 1 ? 'are' : 'is') + ' in use on your other computer. SPOTR is waiting so the two computers don\u2019t sign each other out. ';
      const b = document.createElement('button'); b.textContent = 'Use it here'; b.style.cssText = 'margin-left:4px;padding:2px 8px;background:#ff5e14;color:#fff;border:1px solid #ff5e14;border-radius:4px;cursor:pointer';
      b.onclick = async () => { b.disabled = true; b.textContent = 'Taking it back\u2026'; await chrome.runtime.sendMessage({ type: 'USE_HERE' }).catch(() => {}); box.textContent = 'Using it on this computer now.'; }; box.appendChild(b); } }
  const store = await SP.getAll();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = tab && tab.url ? new URL(tab.url).hostname : '';
  const site = /dat\.com$/.test(host) ? 'dat' : /truckstop\.com$/.test(host) ? 'truckstop' : null;
  if (site && store.settings.invisible === false) { // old visible-tab posting only: SPOTR now posts through DAT/Truckstop directly, so these setup tools aren't needed
    $('pageTools').style.display = 'block';
    $('pageTitle').textContent = 'This page — ' + store.settings.sites[site].label;
    $('setPage').onclick = async () => {
      const st = await SP.getAll();
      st.settings.sites[site].url = tab.url;
      st.settings.sites[site].preSteps = []; st.settings.sites[site].urlLocked = true;
      await SP.save({ settings: st.settings });
      $('pageMsg').textContent = 'Saved. SPOTR will open this exact page.';
    };
    $('teach').onclick = async () => {
      try { await chrome.tabs.sendMessage(tab.id, { type: 'TEACH' }); }
      catch (e) { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib/core.js', 'content/poster.js'] }); await chrome.tabs.sendMessage(tab.id, { type: 'TEACH' }); }
      window.close();
    };
  }

  // ---- read whatever email is open in the active tab ----
  const mailHost = /(^|\.)outlook\.(office|office365|live)\.com$|outlook\.cloud\.microsoft$|^mail\.google\.com$/.test(host);
  if (mailHost) {
    let sel = null;
    try { sel = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SELECTED' }); } catch (e) { /* page still loading */ }
    if (sel) {
      const st = await SP.getAll();
      const sender = sel.sender && sel.sender.email ? sel.sender : SP.senderFromText(sel.text, st.settings.myDomain);
      const p = SP.findProfile(st, sender).profile; if (p && !sender.name) sender.name = p.name;
      const loads = SP.parseEmail(sel.text, sender, st);
      SP.rememberCovered(loads);
      $('selMsg').style.display = 'none';
      const h = document.createElement('div'); $('selBar').appendChild(h);
      SPUI.mount(h, { loads, sender, store: st });
    } else $('selMsg').textContent = 'No loads in this email.';
  } else {
    $('selSec').style.display = 'none';
  }

})();
