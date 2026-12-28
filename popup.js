/* TRUCKR Pro popup: the email on screen, today's numbers, what's live, and the settings behind the gear. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const { esc, money, gapText, gapCls, ask, SITES } = TPG;
  const ver = chrome.runtime.getManifest().version;
  const send = (m, ms) => ask(m, ms || 60000);
  const openTab = url => chrome.tabs.create({ url });
  const page = p => chrome.runtime.getURL(p);
  let toastT; const toast = t => { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); };
  let st = TPG.shape({}), S = {};
  const defaults = () => Object.assign({}, TR.DEFAULTS);
  const take = next => { st = next; S = Object.assign(defaults(), st.settings); st.settings = S; };

  // ---------- updates ----------
  const updMsg = (text, btn) => { // text only, never HTML: version strings come from GitHub
    const box = $('updMsg'); box.hidden = false; box.textContent = text;
    if (btn) { const b = document.createElement('button'); b.id = 'go'; b.textContent = btn.label; b.onclick = btn.go; box.appendChild(b); }
  };
  $('ver').textContent = 'v' + ver;
  chrome.storage.local.get('justUpdated').then(({ justUpdated: j }) => { if (j && Date.now() - j.at < 3 * 864e5 && $('updMsg').hidden) updMsg(`Updated to v${j.to} (was v${j.from}).`); }).catch(() => {});
  $('upd').onclick = async () => {
    $('upd').disabled = true; updMsg('Checking for updates…');
    let r = await send({ type: 'CHECK_UPDATE' });
    // files still landing on disk: keep checking for up to 20 seconds instead of making him retry
    for (let i = 0; i < 20 && r && r.status === 'syncing'; i++) { updMsg(`Getting v${r.version} ready…`); await new Promise(res => setTimeout(res, 1000)); r = await send({ type: 'CHECK_UPDATE' }); }
    $('upd').disabled = false;
    const rules = r && r.rules ? ' Reply rules refreshed.' : '';
    if (!r || r.ok === false) updMsg('Could not check right now. Try again in a minute.');
    else if (r.status === 'update_available') updMsg(`Installing v${r.version}. Done in a second. Reopen this window to see it.`);
    else if (r.status === 'need_key') updMsg('GitHub needs your key to check for updates.', { label: 'Add GitHub key', go: () => openTab(page('update.html#key')) });
    else if (r.status === 'github_newer') updMsg(`v${r.version} is ready.${rules}`, { label: 'Update now', go: () => openTab(page('update.html')) });
    else if (r.status === 'syncing') updMsg(`v${r.version} isn't fully copied yet. Click Update again in a moment.`);
    else updMsg(`You're up to date (v${ver}).${rules}`);
  };

  // ---------- sign-in dots ----------
  function renderSigns() {
    ['dat', 'truckstop', 'salesforce'].forEach(k => {
      const b = $('sig-' + k), s = TPG.signin(k, st);
      b.querySelector('.dot').className = 'dot ' + s.cls; b.title = s.tip; b.dataset.state = s.state;
      b.setAttribute('aria-label', s.tip);
      b.onclick = () => { if (s.state === 'out') openTab(TPG.homeUrl(k, st)); else if (s.state === 'other' || s.state === 'off') showSettings('accounts'); else toast(s.tip); };
    });
    const away = ['dat', 'truckstop'].filter(k => TPG.signin(k, st).state === 'away'), box = $('awayMsg');
    if (box.dataset.busy) return;
    const out = ['dat', 'truckstop'].filter(k => TPG.signin(k, st).state === 'out');
    box.hidden = !away.length && !(out.length && !rs.length); if (box.hidden) return;
    if (!away.length) { // nothing to show because nobody is signed in: say so, one click each
      box.textContent = `Sign in to ${out.map(k => SITES[k].name).join(' and ')} so TRUCKR can read your posts.`;
      const row = document.createElement('div'); row.className = 'btns'; box.append(row);
      return out.forEach(k => { const b = document.createElement('button'); b.textContent = `Open ${SITES[k].name}`; b.onclick = () => openTab(TPG.homeUrl(k, st)); row.append(b); });
    }
    box.innerHTML = `<b>${away.map(k => esc(SITES[k].name)).join(' and ')}</b> ${away.length > 1 ? 'are' : 'is'} in use on your other computer. TRUCKR is waiting so the two computers don't sign each other out.`;
    const b = document.createElement('button'); b.id = 'useHere'; b.textContent = 'Use it here';
    b.onclick = async () => {
      box.dataset.busy = '1'; b.disabled = true; b.textContent = 'Taking it back…';
      let bad = null; for (const k of away) { const r = await useHere(k); if (!r) bad = k; }
      delete box.dataset.busy; await refresh();
      if (bad && !$('useHere')) toast('Using it on this computer now.'); else if (bad) toast(`Open ${SITES[bad].name} in a tab and sign in to finish.`); else toast('Using it on this computer now.');
    };
    box.append(' ', b);
  }
  async function useHere(site) { const r = await send({ type: 'TRUCKR_USE_HERE', site }, 70000); return !!r && r.ok !== false; }

  // ---------- the email on screen ----------
  let mailTab = null;
  function mail(o) {
    $('mailDot').className = 'dot ' + (o.dot || ''); $('mailT').textContent = o.title; $('mailT').title = o.title;
    $('mailW').hidden = !o.why; $('mailW').textContent = o.why || ''; $('mailS').hidden = !o.sub; $('mailS').textContent = o.sub || ''; $('mailS').title = o.sub || '';
    const b = $('mailB'); b.textContent = ''; b.hidden = !o.btn && !o.keys;
    if (o.btn) { const x = document.createElement('button'); x.id = 'mailGo'; x.textContent = o.btn.label; x.className = o.btn.ghost ? 'ghost' : ''; x.onclick = () => o.btn.go(x); b.appendChild(x); }
    if (o.keys) { const k = document.createElement('span'); k.className = 'muted'; const kb = document.createElement('kbd'); kb.textContent = 'Alt+Shift+T'; k.append(o.keys + ' ', kb); b.appendChild(k); }
  }
  const mailLane = r => { if (typeof r.lane === 'string' && r.lane) return r.lane; const l = r.load; if (l && typeof l === 'object') return l.lane || TPG.lane(l); if (typeof l === 'string' && l) { const hit = st.book.find(x => x.uid === l); return hit ? TPG.lane(hit) : /\|/.test(l) ? '' : l; } return ''; };
  async function renderMail() {
    let tab = null; try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch (e) { tab = null; }
    if (!tab || !TPG.OUTLOOK.test(tab.url || '')) {
      let other = null; try { other = (await chrome.tabs.query({ url: TPG.OUTLOOK_TABS }))[0]; } catch (e) { other = null; }
      return mail({ title: 'Outlook isn\'t on this tab', why: 'Open a carrier\'s email there and the reply is written above it.',
        btn: other ? { label: 'Go to Outlook', ghost: true, go: async () => { try { await chrome.tabs.update(other.id, { active: true }); if (chrome.windows && other.windowId != null) await chrome.windows.update(other.windowId, { focused: true }); } catch (e) { /* tab just closed */ } window.close(); } }
          : { label: 'Open Outlook', ghost: true, go: () => openTab('https://outlook.office.com/mail/') } });
    }
    mailTab = tab;
    let r = null; try { r = await Promise.race([chrome.tabs.sendMessage(tab.id, { type: 'WHY_HERE' }), new Promise(z => setTimeout(() => z(null), 4000))]); } catch (e) { r = null; }
    if (!r) return mail({ dot: 'warn', title: 'Reload Outlook once', why: 'This Outlook tab was open before TRUCKR started, so TRUCKR can\'t read it yet.', btn: { label: 'Reload Outlook', go: () => { chrome.tabs.reload(tab.id); window.close(); } } });
    if (!r.open) return mail({ title: 'No email open', why: 'Click a carrier\'s email in Outlook.' });
    const sub = [r.from, r.subject].filter(x => typeof x === 'string' && x).join(' · ');
    if (r.shown) return mail({ dot: 'ok', title: mailLane(r) || 'TRUCKR is on this email', why: r.load || mailLane(r) ? 'The reply is written above it. Look it over, then press Send.' : 'Pick the load on the bar and the reply is written for you.', sub });
    return mail({ title: 'Staying off this email', why: r.why || 'It doesn\'t look like a carrier asking about a load you posted.', sub, keys: /^(customer|spotr|folder)$/.test(r.code || '') ? '' : 'or press',
      btn: /^(customer|spotr|folder)$/.test(r.code || '') ? null : { label: 'Show it here', go: async b => {
        b.disabled = true; let x = null; try { x = await chrome.tabs.sendMessage(mailTab.id, { type: 'SHOW_BAR' }); } catch (e) { x = null; }
        if (!x || x.ok === false) { b.disabled = false; return toast((x && x.error) || 'Open the email in Outlook first.'); }
        toast('Shown on the open email.'); setTimeout(renderMail, 700);
      } } });
  }

  // ---------- today + live posts ----------
  let rs = [];
  const carrierWord = n => n === 1 ? '1 carrier' : `${n} carriers`;
  function renderNumbers() {
    const N = TPG.numbers(st, rs, TPG.dayStart());
    const tile = (v, l, hue, tip, hot) => `<div class="stat pro-tile${hot ? ' hot' : ''}" style="--hue:${hue}" title="${esc(tip)}"><span>${esc(l)}</span><b${String(v).length > 4 ? ' class="long"' : ''}>${esc(v)}</b></div>`;
    $('stats').innerHTML = tile(N.asked, 'Asking', 352, 'Carriers who asked about your posts today', N.asked > 0) + tile(N.answered, 'Answered', 142, 'Carriers from today you answered with TRUCKR')
      + tile(N.waiting, 'Waiting', 32, 'Carriers on your live posts with no answer yet')
      + tile(N.best ? gapText(N.best.gap).replace('at post', '$0') : '–', 'Best gap', 222, N.best ? `Closest offer to your posted rate: ${money(N.best.best)} on ${N.best.lane}` : 'The offer closest to your posted rate. No offers on your live posts yet');
  }
  const rank = r => r.down ? 1 : r.closed ? 3 : r.waiting ? 0 : 2; // carriers waiting first, then what has to come down
  const order = (a, b) => (rank(a) - rank(b)) || (b.waiting - a.waiting) || (b.n - a.n) || (b.posted - a.posted);
  function renderLive() {
    const L = rs.filter(TPG.mine).sort(order), down = L.filter(r => r.down).length, asked = L.reduce((a, r) => a + r.n, 0), wait = L.filter(r => !r.down).reduce((a, r) => a + r.waiting, 0);
    $('liveN').textContent = L.length;
    $('liveSub').textContent = !L.length ? (['dat', 'truckstop'].every(k => TPG.signin(k, st).state === 'out') ? 'Sign in to see them' : 'Nothing up right now') : asked ? `${carrierWord(asked)} asking${wait ? ` · ${wait} waiting` : ''}` : 'No carriers yet';
    $('liveFlag').textContent = down ? `${down} to take down` : '';
    const box = $('live'), at = box.scrollTop;
    if (!L.length) { box.innerHTML = `<div class="empty">${st.bookAt ? 'Nothing live on DAT or Truckstop right now.' : 'TRUCKR hasn\'t read your posts yet.<br>Open DAT or Truckstop, sign in, and they show up here.'}</div>`; return; }
    box.innerHTML = L.map(r => {
      const l = r.load, pu = r.down === 'past' ? '' : r.past ? `<span class="due">PU was ${esc(r.puText)}</span>` : r.puToday ? '<span class="due">PU today</span>' : r.puText ? `<b>PU ${esc(r.puText)}</b>` : '';
      const facts = [pu, esc(l.equipmentName || l.equipment || ''), l.weight ? esc(Math.round(l.weight).toLocaleString('en-US')) + ' lbs' : '', r.closed && !r.down ? esc(r.sf && r.sf.status || r.closed) + ' in Salesforce' : '', r.team ? 'teammate\'s post' : ''].filter(Boolean).join(' · ');
      const chips = (l.boards || []).map(b => `<span class="pro-chip bd" title="On ${esc((SITES[b] || {}).name || b)}">${esc((SITES[b] || {}).short || b)}</span>`).join('');
      const asks = r.n ? `<span class="pro-chip${r.waiting && !r.down ? ' gold' : ''}">${r.n} asked${r.waiting && !r.down ? ` · ${r.waiting} waiting` : ''}</span>` : '<span class="quiet">No carriers yet</span>';
      const best = r.best != null ? `<span class="pro-chip${r.gap != null && r.gap <= 0 ? ' ok' : ''}" title="Lowest offer so far">best ${esc(money(r.best))}${r.gap != null ? ` (${esc(gapText(r.gap))})` : ''}</span>` : '';
      return `<div class="post${r.down ? ' down' : r.waiting ? ' wait' : r.n ? ' asked' : ''}" data-id="${esc(r.id)}" role="button" tabindex="0" title="Open in the command center">
        <div class="l1"><span class="lane">${esc(r.lane)}</span>${r.rate ? `<span class="rate">${esc(money(r.rate))}</span>` : '<span class="rate none">No rate</span>'}</div>
        <div class="l2">${facts}</div>${r.down ? `<div class="warnline">${esc(TPG.downText(r))}</div>` : ''}
        <div class="l3">${chips}${asks}${best}${r.age != null ? `<span class="age" title="Posted">${esc(TPG.age(r.age))}</span>` : ''}</div></div>`;
    }).join('');
    box.scrollTop = at;
  }
  const openLoad = el => { const p = el && el.closest('.post'); if (p) openTab(page('command.html') + '#load=' + encodeURIComponent(p.dataset.id)); };
  $('live').addEventListener('click', e => openLoad(e.target));
  $('live').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLoad(e.target); } });
  $('liveBtn').onclick = () => { const open = $('liveBox').hidden; $('liveBtn').setAttribute('aria-expanded', open); $('liveBox').hidden = !open; fit(); };
  // Chrome stops the popup at 600px: size the list so the bottom bar stays on screen
  function fit() { const b = $('live'); if ($('liveBox').hidden || document.body.classList.contains('tab')) return; b.style.maxHeight = 'none'; const over = $('vMain').getBoundingClientRect().bottom + window.scrollY - 600; if (over > 0) b.style.maxHeight = Math.max(168, b.offsetHeight - over) + 'px'; }
  $('navCmd').onclick = () => openTab(page('command.html'));
  $('navSet').onclick = $('gear').onclick = () => showSettings();

  function render() {
    rs = TPG.rows(st); renderSigns(); renderNumbers(); renderLive(); fit();
    $('tick').textContent = st.bookAt ? 'Synced ' + TPG.clock(st.bookAt) : 'Not synced yet'; $('tick').title = 'Syncs on its own every minute while Outlook is open';
  }
  async function refresh() { take(await TPG.state()); render(); if (!$('vSettings').hidden && !$('tAccounts').hidden) { A.accounts = st.accounts; renderAccounts(); } }

  // ---------- settings: their own screen ----------
  let tabNow = 'reply'; const dirty = { reply: false, wording: false };
  const said = (t, cls) => { $('saved').textContent = t || ''; $('saved').className = 'muted ' + (cls || ''); };
  function showSettings(name) {
    $('vMain').hidden = true; $('vSettings').hidden = false; $('sigs').hidden = true; $('back').hidden = false; $('gear').style.visibility = 'hidden'; $('tagline').textContent = 'Settings';
    fillReply(S); fillWording(templates()); dirty.reply = dirty.wording = false; setTab(name || 'reply'); window.scrollTo(0, 0);
  }
  $('back').onclick = () => {
    if ((dirty.reply || dirty.wording) && !$('back').dataset.sure) { $('back').dataset.sure = '1'; if (!dirty[tabNow]) setTab(dirty.reply ? 'reply' : 'wording'); return said('Not saved. Back again to leave', 'warn'); }
    delete $('back').dataset.sure; dirty.reply = dirty.wording = false;
    $('vMain').hidden = false; $('vSettings').hidden = true; $('sigs').hidden = false; $('back').hidden = true; $('gear').style.visibility = ''; $('tagline').textContent = 'Carrier reply command'; render(); };
  function setTab(name) {
    tabNow = name; said(dirty[name] ? 'Not saved yet' : '', 'warn');
    document.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
    $('tReply').hidden = name !== 'reply'; $('tWording').hidden = name !== 'wording'; $('tAccounts').hidden = name !== 'accounts'; $('savebar').hidden = name === 'accounts';
    $('reset').hidden = name === 'wording';
    if (name === 'accounts') loadAccounts(false);
  }
  document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });

  function fillReply(v) {
    $('greeting').value = v.greeting == null ? '' : v.greeting; $('puHours').value = v.puHours || ''; $('delHours').value = v.delHours || ''; $('coveredText').value = v.coveredText || '';
    $('showDates').checked = !!v.showDates; $('noTarpLine').checked = !!v.noTarpLine; $('replyAll').checked = !!v.replyAll;
    ['puHours', 'delHours'].forEach(k => $(k).classList.remove('err'));
  }
  $('tReply').addEventListener('input', () => { dirty.reply = true; said('Not saved yet', 'warn'); });
  $('tWording').addEventListener('input', () => { dirty.wording = true; said('Not saved yet', 'warn'); });

  // the quick replies he can reword; anything new the engine adds shows up here on its own
  const TPL = { counter: ['Counter', 'Your number back to them'], accept: ['Accept', 'You take their rate'], acceptMc: ['Accept, no MC', 'When the email has no MC or DOT'], pass: ['Pass', 'Their rate is too high'], info: ['Ask for info', 'Rate and where the truck is'], infoMc: ['Ask for info, no MC', 'When the email has no MC or DOT'] };
  const NEEDS_RATE = { counter: 1, accept: 1, acceptMc: 1 }, TIP = { amount: 'the dollar amount', rate: 'the dollar amount', lane: 'the lane', date: 'the pickup date', name: 'the carrier\'s name' };
  // only offer the blanks this version of the reply engine really fills in, so nothing like {rate} is ever sent as typed
  const FILLS = [], FIELDS = (() => {
    const L = { origin: { city: 'Aa', state: 'OH' }, dest: { city: 'Bb', state: 'IL' }, pickupDate: '2026-01-02', rate: 100, picks: [], drops: [], boards: ['dat'], hours: {} };
    const fills = k => { try { const r = TR.quickReplies(L, { from: 'a@b.co', fromName: 'Cc Dd', offer: 100 }, { greeting: '', templates: { counter: `[{${k}}]` } }, { amount: 100 }).find(x => x.k === 'counter'); return !!r && !r.text.includes(`{${k}}`); } catch (e) { return false; } };
    const ok = ['name', 'rate', 'amount', 'lane', 'date'].filter(fills); FILLS.push(...ok); if (ok.includes('rate') && ok.includes('amount')) ok.splice(ok.indexOf(/\{amount\}/.test(JSON.stringify(TR.DEFAULTS.templates || {})) ? 'rate' : 'amount'), 1); return ok; // same thing twice: keep the one the original wording uses
  })();
  const tplDefaults = () => { const d = TR.DEFAULTS.templates; return d && typeof d === 'object' ? d : {}; };
  const templates = () => Object.assign({}, tplDefaults(), S.templates || {});
  const tplKeys = () => { const t = tplDefaults(); return Object.keys(TPL).filter(k => typeof t[k] === 'string').concat(Object.keys(t).filter(k => !TPL[k] && typeof t[k] === 'string')); };
  function fillWording(v) {
    const keys = tplKeys(), box = $('tWording');
    if (!keys.length) { box.innerHTML = '<div class="empty">No quick replies to reword in this version.</div>'; return; }
    box.innerHTML = `<span class="sub">What the bar's quick buttons write. TRUCKR fills in the parts in braces.</span>` + keys.map(k => { const [t, d] = TPL[k] || [k, ''];
      return `<div class="tpl" data-k="${esc(k)}"><div class="th"><b>${esc(t)}</b><span class="sub">${esc(d)}</span><button class="link" data-reset title="Put the original wording back">Reset</button></div>
        <textarea rows="3" aria-label="${esc(t)} wording" spellcheck="true">${esc(v[k] == null ? '' : v[k])}</textarea>
        <div class="ins">${FIELDS.filter(f => NEEDS_RATE[k] || !/^(rate|amount)$/.test(f)).map(f => `<button class="ghost" data-ins="{${f}}" title="Insert ${esc(TIP[f] || f)}">{${f}}</button>`).join('')}<span class="hint"></span></div></div>`; }).join('');
    box.querySelectorAll('.tpl').forEach(tplHint);
  }
  function tplHint(el) {
    const ta = el.querySelector('textarea'), k = el.dataset.k, odd = (ta.value.match(/\{\w+\}/g) || []).find(t => !FILLS.includes(t.slice(1, -1).toLowerCase()));
    el.querySelector('.hint').textContent = !ta.value.trim() ? 'Empty: the original is used' : odd ? `${odd} won't be filled in` : NEEDS_RATE[k] && !/\{(rate|amount)\}/i.test(ta.value) ? 'No dollar amount in it' : ''; ta.rows = Math.min(14, Math.max(2, Math.ceil(ta.value.length / 48) + ta.value.split('\n').length - 1));
  }
  $('tWording').addEventListener('input', e => { const el = e.target.closest('.tpl'); if (el) tplHint(el); });
  $('tWording').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const el = b.closest('.tpl'), ta = el.querySelector('textarea');
    if (b.dataset.ins) { ta.setRangeText(b.dataset.ins, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); } else if ('reset' in b.dataset) ta.value = tplDefaults()[el.dataset.k] || '';
    tplHint(el); dirty.wording = true; said('Not saved yet', 'warn');
  });

  // one screen saves only its own fields; everything else in settings stays as it is
  async function save(part, resync) {
    const r = await send({ type: 'SAVE_SETTINGS', settings: part, resync: !!resync });
    if (!r || r.ok === false) return false;
    S = Object.assign({}, S, part); st.settings = S; return true;
  }
  $('save').onclick = async () => {
    const tab = tabNow; let part, note = 'Saved';
    if (tab === 'reply') {
      const pu = TR.hoursRange($('puHours').value), del = TR.hoursRange($('delHours').value); let bad = false;
      [['puHours', pu], ['delHours', del]].forEach(([k, v]) => { const miss = !!$(k).value.trim() && !v; $(k).classList.toggle('err', miss); bad = bad || miss; });
      if (bad) return said('Write hours like 07:00-15:00', 'warn');
      part = { greeting: $('greeting').value, puHours: pu || TR.DEFAULTS.puHours, delHours: del || TR.DEFAULTS.delHours, coveredText: $('coveredText').value.trim() || TR.DEFAULTS.coveredText,
        showDates: $('showDates').checked, datesOn: true, noTarpLine: $('noTarpLine').checked, replyAll: $('replyAll').checked };
    } else {
      const t = templates(); document.querySelectorAll('#tWording .tpl').forEach(el => { const k = el.dataset.k, v = el.querySelector('textarea').value.replace(/\s+$/, ''); t[k] = v.trim() ? v : tplDefaults()[k]; });
      part = { templates: t };
    }
    $('save').disabled = true; const ok = await save(part); $('save').disabled = false;
    if (!ok) return said('Didn\'t save. Try again.', 'warn');
    dirty[tab] = false; if (tab === 'reply') fillReply(S); else fillWording(templates());
    said(note, 'ok'); setTimeout(() => { if ($('saved').textContent === note) said(''); }, 2200);
  };
  $('reset').onclick = () => { fillReply(TR.DEFAULTS); dirty.reply = true; said('Click Save to keep them', 'warn'); };

  // ---------- accounts ----------
  let A = { accounts: {}, spotr: undefined };
  function card(k) {
    const a = A.accounts[k] || {}, use = S[TPG.USE[k]] !== false, who = a.who || {}, mine = TPG.sameMe(S, who), name = SITES[k].name, away = a.error === 'elsewhere' || (k !== 'salesforce' && !!st.away[k]);
    const dot = !use ? '' : away ? 'warn' : a.ok ? (mine === false ? 'warn' : 'ok') : a.error ? 'bad' : '';
    const text = away ? '<b>In use on your other computer.</b> TRUCKR is waiting so it won\'t sign you out there.'
      : a.ok ? `Signed in${who.name || who.email ? ` as <b>${esc(who.name || who.email)}</b>${who.name && who.email ? ' · ' + esc(who.email) : ''}` : ''}${k === 'salesforce' && a.host ? ' · ' + esc(a.host) : ''}${a.at ? ` <span class="muted">(checked ${esc(TPG.when(a.at))})</span>` : ''}`
        : a.error === 'signed out' ? 'Signed out. Sign in again.' : a.error ? 'Not signed in yet.' : 'Not checked yet.';
    const warn = !away && a.ok && mine === false ? (k === 'truckstop' ? `Signed in with ${esc(who.name || who.email)}'s login. That's fine if it's the shared company account: TRUCKR still reads every post on it. If not, switch to your own login.`
      : `This is not your account. Sign out of ${esc(name)} in Chrome and sign in as yourself, or TRUCKR will answer from someone else's loads.`) : '';
    const extra = k === 'truckstop' ? `<label class="chk"><input type="checkbox" data-opt="tsOnlyMine" ${S.tsOnlyMine === true ? 'checked' : ''}><span>Only loads I posted<span class="sub" style="display:block">Off: teammates' posts on the shared account count too. Yours win a tie.</span></span></label>`
      : k === 'salesforce' ? `<label class="f">Salesforce address<input type="text" data-opt="sfHost" value="${esc(S.sfHost || '')}" placeholder="yourcompany.my.salesforce.com" spellcheck="false"><span class="sub">Only needed if you use more than one.</span></label>` : '';
    return `<div class="acct" data-k="${k}"><div class="ah"><span class="dot ${dot}"></span><b>${esc(name)}</b><label><input type="checkbox" data-use="${k}" ${use ? 'checked' : ''}> Use</label></div>
      <div class="who">${use ? text : '<span class="muted">Not used.</span>'}</div>${use && warn ? `<div class="warn">${warn}</div>` : ''}
      ${use ? `<div class="btns">${away ? `<button class="sm" data-usehere="${k}">Use it here</button>` : ''}<button class="ghost sm" data-signin="${k}">${a.ok ? 'Switch account' : 'Sign in'}</button><button class="ghost sm" data-recheck="${k}">Check again</button></div>${extra}` : ''}</div>`;
  }
  function renderAccounts() {
    const f = document.activeElement; if (f && f.dataset && f.dataset.opt === 'sfHost') return; // he's typing in there
    const sp = A.spotr === undefined ? st.spotr : A.spotr;
    $('accts').innerHTML = ['dat', 'truckstop', 'salesforce'].map(card).join('')
      + (sp ? `<div class="acct"><div class="ah"><span class="dot ok"></span><b>${esc(sp.name || 'SPOTR')}${sp.version ? ' v' + esc(sp.version) : ''}</b></div><div class="who">Connected. Its posting records add the customer's email details.</div></div>`
        : '<div class="acct"><div class="ah"><span class="dot bad"></span><b>SPOTR</b></div><div class="who">Not found. Turn SPOTR on in chrome://extensions. Until then TRUCKR answers from its own DAT, Truckstop and Salesforce reads.</div></div>');
    $('sfTeam').checked = S.sfTeam !== false; $('hiddenPage').checked = S.hiddenPage !== false;
  }
  const acctMsg = t => { $('acctMsg').textContent = t; };
  $('accts').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.usehere) { b.disabled = true; b.textContent = 'Taking it back…'; await useHere(d.usehere); await refresh(); return loadAccounts(false); }
    if (d.signin) { openTab(TPG.homeUrl(d.signin, st)); return acctMsg(`${SITES[d.signin].name} opened in a new tab. ${(A.accounts[d.signin] || {}).ok ? 'Sign out there, then sign in as yourself.' : 'Sign in there.'} TRUCKR picks it up on its own.`); }
    if (d.recheck) { b.disabled = true; loadAccounts(true, d.recheck); }
  });
  $('accts').addEventListener('change', async e => {
    const c = e.target; let ok = null;
    if (c.dataset.use) { ok = await save({ [TPG.USE[c.dataset.use]]: c.checked }); renderAccounts(); }
    else if (c.dataset.opt) ok = await save({ [c.dataset.opt]: c.type === 'checkbox' ? c.checked : c.value.trim() }, true);
    if (ok != null) acctMsg(ok ? 'Saved' : 'Didn\'t save. Try again.');
  });
  $('sfTeam').onchange = async () => acctMsg(await save({ sfTeam: $('sfTeam').checked }, true) ? 'Saved' : 'Didn\'t save. Try again.');
  $('hiddenPage').onchange = async () => acctMsg(await save({ hiddenPage: $('hiddenPage').checked }) ? 'Saved' : 'Didn\'t save. Try again.');
  async function loadAccounts(check, forget) {
    A.accounts = st.accounts; renderAccounts();
    if (check) { acctMsg('Checking your sign-ins…'); $('checkAll').disabled = true; }
    const r = await send({ type: 'ACCOUNTS', check: !!check, forget: forget || '' }, 90000);
    if (r && r.accounts) { A = { accounts: r.accounts, spotr: r.spotr }; st.accounts = r.accounts; S = Object.assign({}, S, r.settings); st.settings = S; }
    renderAccounts();
    if (check) { $('checkAll').disabled = false; acctMsg(r ? 'Checked.' : 'Couldn\'t check right now. Try again.'); }
  }
  $('checkAll').onclick = () => loadAccounts(true);

  // ---------- start: stored numbers right away, then the background's, then a fresh sync ----------
  (async () => {
    if (/^#settings/.test(location.hash)) document.body.classList.add('tab');
    take(await TPG.stored()); render(); renderMail();
    const m = /^#settings(?:=(\w+))?/.exec(location.hash); if (m) showSettings(['reply', 'wording', 'accounts'].includes(m[1]) ? m[1] : 'reply');
    TPG.onChange(refresh);
    take(await TPG.state()); render(); if (m && !dirty.reply && !dirty.wording) { fillReply(S); fillWording(templates()); }
    const bad = st.status && Object.values(st.status.live || {}).some(v => v && !v.ok);
    ask({ type: 'SYNC', mode: bad ? 'full' : 'light', auto: true }, 90000);
  })();
})();
