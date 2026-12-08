(async function () {
  const $ = id => document.getElementById(id);
  const esc = SP.fmt.esc;
  let st = await SP.getAll();

  const fld = (path, label, val, type = 'text') => type === 'bool'
    ? `<label class="inline"><input type="checkbox" data-p="${path}" ${val ? 'checked' : ''}>${label}</label>`
    : `<label>${label}<input data-p="${path}" type="${type}" value="${esc(val)}"></label>`;

  async function render() {
    const S = st.settings;
    $('general').innerHTML = [
      fld('me.name', 'Your name (posts, quote replies)', (S.me || {}).name || '', 'text'),
      fld('me.email', 'Your email', (S.me || {}).email || '', 'text'),
      fld('me.phone', 'Your phone', (S.me || {}).phone || '', 'text'),
      fld('sprinterContact.first', 'Sprinter van carrier: first name (blank = no Sprinter ✉ button)', (S.sprinterContact || {}).first || '', 'text'),
      fld('sprinterContact.email', 'Sprinter van carrier: email', (S.sprinterContact || {}).email || '', 'text'),
      fld('readPictures', 'Read load lists pasted as pictures from anyone', !!S.readPictures, 'bool'),
      fld('autoLists', 'Learn list senders on its own (newer list replaces the last)', !!S.autoLists, 'bool'),
      fld('rateOffset', 'Default margin: post target minus $', S.rateOffset, 'number'),
      fld('transitDays', 'Default transit (business days)', S.transitDays, 'number'),
      `<label>Default pickup date<select data-p="pickupMode"><option value="today" ${S.pickupMode === 'today' ? 'selected' : ''}>Today</option><option value="nextBusinessDay" ${S.pickupMode === 'nextBusinessDay' ? 'selected' : ''}>Next business day</option></select></label>`,
      fld('myDomain', 'Your email domain (ignored as sender)', S.myDomain),
      fld('ts.pickupStart', 'Truckstop early pick-up time', S.ts.pickupStart, 'time'),
      fld('ts.pickupEnd', 'Truckstop late pick-up time', S.ts.pickupEnd, 'time'),
      fld('ts.dropStart', 'Truckstop early drop-off time', S.ts.dropStart, 'time'),
      fld('ts.dropEnd', 'Truckstop late drop-off time', S.ts.dropEnd, 'time'),
      fld('dat.pickupHours', 'DAT pickup hours', S.dat.pickupHours),
      fld('dat.dropHours', 'DAT drop off hours', S.dat.dropHours),
      `<label>Window layout<select data-p="windowLayout"><option value="sideBySide" ${S.windowLayout === 'sideBySide' ? 'selected' : ''}>DAT + Truckstop side by side</option><option value="tabs" ${S.windowLayout === 'tabs' ? 'selected' : ''}>Background tabs</option></select></label>`,
      '<span></span>',
      fld('reviewUnknownSenders', 'Review first post from new customers', S.reviewUnknownSenders, 'bool'),
      fld('reviewKnownSenders', 'Always review (turns off one-click)', S.reviewKnownSenders, 'bool'),
      fld('sites.dat.includeRate', 'Post rate on DAT', S.sites.dat.includeRate, 'bool'),
      fld('sites.dat.includeComments', 'Post note as DAT comments', S.sites.dat.includeComments, 'bool'),
      fld('syncBoards', 'Take covered loads down and update changed loads on DAT + Truckstop', S.syncBoards !== false, 'bool')
    ].join('');

    const Q = S.quote;
    $('quote').innerHTML = [
      fld('quote.sources.truckstop', 'Use Truckstop Rate Insights', Q.sources.truckstop, 'bool'),
      fld('quote.sources.dat', 'Use DAT market rate on every quote', Q.sources.dat, 'bool'),
      fld('quote.datForFlatbed', 'Add DAT RateView on Flatbed quotes', Q.datForFlatbed !== false, 'bool'),
      `<label>Quote from<select data-p="quote.basis">${[['truckstop', 'Truckstop (DAT if missing)'], ['dat', 'DAT (Truckstop if missing)'], ['higher', 'Higher of the two'], ['average', 'Average of the two']].map(([v, t]) => `<option value="${v}" ${Q.basis === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`,
      `<label>Margin type<select data-p="quote.marginType"><option value="flat" ${Q.marginType === 'flat' ? 'selected' : ''}>Flat $</option><option value="percent" ${Q.marginType === 'percent' ? 'selected' : ''}>Percent</option></select></label>`,
      fld('quote.margin', 'Default margin (added to market)', Q.margin, 'number'),
      fld('quote.roundTo', 'Round quote to nearest $', Q.roundTo, 'number'),
      fld('quote.stopFee', 'Extra stop fee on multi-stop quotes $', Q.stopFee != null ? Q.stopFee : 100, 'number'),
      fld('quote.tsRateUrl', 'Truckstop Rate Insights page (TS ↗ button)', Q.tsRateUrl || '', 'text'),
      fld('tsPostAsUserId', SP.EDITION.cowork ? 'Truckstop "Post As" user id (blank = you)' : 'Truckstop "Post As" user id (blank = you; default Collin Morrow)', S.tsPostAsUserId || '', 'text'),
      fld('quote.showWindow', 'Show the board while quoting (troubleshooting only)', Q.showWindow, 'bool'),
      fld('quote.keepOpen', '…and keep it open afterwards', Q.keepOpen, 'bool')
    ].join('');
    $('qtpl').value = Q.template;

    $('sites').innerHTML = `<tr><th>Board</th><th>On</th><th>Post page URL</th><th>Steps to open form</th><th>Post button text</th><th>Auto-click Post</th></tr>` +
      ['dat', 'truckstop'].map(k => { const c = S.sites[k]; return `<tr>
        <td><b>${esc(c.label)}</b></td>
        <td><input type="checkbox" data-p="sites.${k}.enabled" ${c.enabled ? 'checked' : ''}></td>
        <td style="min-width:280px"><input data-p="sites.${k}.url" value="${esc(c.url)}"></td>
        <td><input data-p="sites.${k}.preSteps" data-list value="${esc(c.preSteps.join(', '))}"></td>
        <td><input data-p="sites.${k}.postButtons" data-list value="${esc(c.postButtons.join(', '))}"></td>
        <td><input type="checkbox" data-p="sites.${k}.autoPost" ${c.autoPost ? 'checked' : ''}></td></tr>`; }).join('');

    const eqOpts = cur => S.equipment.map(e => `<option value="${e.key}" ${e.key === cur ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
    $('profiles').innerHTML = `<tr><th>Email</th><th>Name</th><th>Trailer</th><th>Lock</th><th>Len</th><th>Accessorials (keys)</th><th>Truckstop commodity</th><th>DAT commodity</th><th>TS PU</th><th>TS DEL</th><th>DAT hrs</th><th>Transit</th><th>Margin $</th><th>Quote +$</th><th title="This customer emails full lists: loads missing from a newer list are taken down">Full lists</th><th title="Pickup used when an email doesn't name one (learned after 3 posts from the same town)">Usual pickup</th><th title="Read load lists pasted as pictures">Pictures</th><th title="DAT posts show only your email (no phone)">DAT email only</th><th>Posts</th><th title="Never scan this sender (carriers etc.)">Ignore</th><th></th></tr>` +
      Object.values(st.profiles).sort((a, b) => (b.posts || 0) - (a.posts || 0)).map(p => {
        const e = esc(p.email), ts = p.ts || {}, dat = p.dat || {};
        return `<tr data-prof="${e}">
          <td style="min-width:200px"><input data-f="email" value="${e}"></td>
          <td><input data-f="name" value="${esc(p.name)}"></td>
          <td><select data-f="equipment"><option value=""></option>${eqOpts(p.equipment)}</select></td>
          <td><input type="checkbox" data-f="lockEquipment" ${p.lockEquipment ? 'checked' : ''}></td>
          <td style="width:55px"><input data-f="length" type="number" value="${esc(p.length)}"></td>
          <td><input data-f="options" value="${esc((p.options || []).join(', '))}"></td>
          <td><input data-f="tsCommodity" value="${esc(p.tsCommodity)}"></td>
          <td><input data-f="datCommodity" value="${esc(p.datCommodity)}"></td>
          <td style="min-width:150px"><input data-f="ts.pickupStart" type="time" value="${esc(ts.pickupStart || '')}" style="width:48%"><input data-f="ts.pickupEnd" type="time" value="${esc(ts.pickupEnd || '')}" style="width:48%"></td>
          <td style="min-width:150px"><input data-f="ts.dropStart" type="time" value="${esc(ts.dropStart || '')}" style="width:48%"><input data-f="ts.dropEnd" type="time" value="${esc(ts.dropEnd || '')}" style="width:48%"></td>
          <td style="min-width:110px"><input data-f="dat.pickupHours" value="${esc(dat.pickupHours || '')}" title="pickup"><input data-f="dat.dropHours" value="${esc(dat.dropHours || '')}" title="drop off"></td>
          <td style="width:50px"><input data-f="transitDays" type="number" value="${esc(p.transitDays)}"></td>
          <td style="width:65px"><input data-f="rateOffset" type="number" value="${esc(p.rateOffset)}"></td>
          <td style="width:65px"><input data-f="quoteMargin" type="number" value="${esc(p.quoteMargin)}" placeholder="default"></td>
          <td><input type="checkbox" data-f="listReplaces" ${p.listReplaces ? 'checked' : ''}></td>
          <td style="min-width:120px"><input data-f="_origin" value="${esc(p.defaultOrigin ? [p.defaultOrigin.city, p.defaultOrigin.state].filter(Boolean).join(', ') + (p.defaultOrigin.zip ? ' ' + p.defaultOrigin.zip : '') : '')}" placeholder="City, ST"></td>
          <td><input type="checkbox" data-f="ocrImages" ${p.ocrImages ? 'checked' : ''}></td>
          <td><input type="checkbox" data-f="_emailOnly" ${p.contactBy === 'email' ? 'checked' : ''}></td>
          <td>${p.posts || 0}</td>
          <td><input type="checkbox" data-f="ignore" ${p.ignore ? 'checked' : ''}></td>
          <td><button class="del" data-delprof="${e}">✕</button></td></tr>`;
      }).join('');

    $('equipment').innerHTML = `<tr><th>Key</th><th>Name</th><th>Email keywords (comma)</th><th>DAT option text</th><th>Truckstop option text</th><th>Default len</th><th></th></tr>` +
      S.equipment.map((e, i) => `<tr data-eq="${i}">
        <td style="width:90px"><input data-f="key" value="${esc(e.key)}"></td>
        <td><input data-f="name" value="${esc(e.name)}"></td>
        <td style="min-width:260px"><input data-f="kw" value="${esc(e.kw.join(', '))}"></td>
        <td><input data-f="dat" value="${esc(e.dat)}"></td>
        <td><input data-f="ts" value="${esc(e.ts)}"></td>
        <td style="width:60px"><input data-f="length" type="number" value="${esc(e.length)}"></td>
        <td><button class="del" data-deleq="${i}">✕</button></td></tr>`).join('');

    $('options').innerHTML = `<tr><th>Key</th><th>Name</th><th>Email keywords</th><th>Truckstop chips</th><th>DAT checkboxes</th></tr>` +
      S.options.map((o, i) => `<tr data-opt="${i}">
        <td>${esc(o.key)}</td><td><input data-f="name" value="${esc(o.name)}"></td>
        <td><input data-f="kw" value="${esc(o.kw.join(', '))}"></td>
        <td><input data-f="ts" value="${esc(o.ts.join(' | '))}"></td>
        <td><input data-f="dat" value="${esc(o.dat.join(' | '))}"></td></tr>`).join('');

    { // smart fixes + emails it couldn't read
      const rows = [];
      Object.entries(st.profiles).forEach(([k, p]) => (p.fixes || []).forEach((r, i) => rows.push({ who: p.name || k, r, del: () => { p.fixes.splice(i, 1); } })));
      (st.fixes || []).forEach((r, i) => rows.push({ who: 'Everyone', r, del: () => { st.fixes.splice(i, 1); } }));
      $('fixes').innerHTML = rows.length ? '<tr><th>Customer</th><th>Field</th><th>SPOTR read</th><th>You changed it to</th><th>Times</th><th></th></tr>' + rows.map((x, i) => `<tr><td>${esc(x.who)}</td><td>${esc(x.r.field)}</td><td>${esc(x.r.from || '(blank)')}</td><td>${esc(x.r.to)}</td><td>${x.r.n || 1}</td><td><button class="ghost" data-delfix="${i}">Forget</button></td></tr>`).join('') : '<tr><td class="muted">No fixes yet. Correct a load before posting and SPOTR will remember it.</td></tr>';
      document.querySelectorAll('[data-delfix]').forEach(b => b.onclick = async () => { rows[Number(b.dataset.delfix)].del(); await SP.save({ profiles: st.profiles, fixes: st.fixes }); render(); });
      const ms = (await chrome.storage.local.get('misses')).misses || [];
      $('misses').innerHTML = ms.length ? '<tr><th>When</th><th>From</th><th>Subject</th><th>Start of email</th></tr>' + ms.slice().reverse().map(m => `<tr><td>${esc(new Date(m.at).toLocaleString())}</td><td>${esc(m.from)}</td><td>${esc(m.subject)}</td><td style="white-space:pre-wrap;max-width:520px">${esc(m.text)}</td></tr>`).join('') : '<tr><td class="muted">None. SPOTR read every customer email it saw.</td></tr>';
    }
    const kws = Object.entries(st.keywords).sort((a, b) => b[1].n - a[1].n).slice(0, 60);
    const top = o => o ? Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(SP.eqName(S, k))} ×${v}`).join(', ') : '';
    $('keywords').innerHTML = kws.length ? `<tr><th>Word</th><th>Seen</th><th>Equipment</th><th>Commodity</th></tr>` + kws.map(([w, k]) => `<tr><td>${esc(w)}</td><td>${k.n}</td><td>${top(k.equipment)}</td><td>${k.commodity ? Object.entries(k.commodity).map(([c, v]) => esc(c) + ' ×' + v).join(', ') : ''}</td></tr>`).join('') : '<tr><td class="muted">Nothing learned yet — post a few loads.</td></tr>';

    document.querySelectorAll('[data-delprof]').forEach(b => b.onclick = () => { collect(); const k = b.dataset.delprof; delete st.profiles[k]; if (SP.SEED_PROFILES[k]) st.settings.removedSeeds = [...new Set([...(st.settings.removedSeeds || []), k])]; render(); });
    document.querySelectorAll('[data-deleq]').forEach(b => b.onclick = () => { collect(); st.settings.equipment.splice(+b.dataset.deleq, 1); render(); });
  }

  function setPath(obj, path, v) { const ks = path.split('.'); let o = obj; ks.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; }
  function val(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') return el.value === '' ? null : Number(el.value);
    if (el.hasAttribute('data-list')) return el.value.split(',').map(s => s.trim()).filter(Boolean);
    return el.value.trim();
  }
  function collect() {
    document.querySelectorAll('[data-p]').forEach(el => setPath(st.settings, el.dataset.p, val(el)));
    const profiles = {};
    document.querySelectorAll('[data-prof]').forEach(tr => {
      const old = st.profiles[tr.dataset.prof] || {};
      const p = JSON.parse(JSON.stringify(old));
      tr.querySelectorAll('[data-f]').forEach(el => setPath(p, el.dataset.f, val(el)));
      p.email = (p.email || '').toLowerCase();
      // the CoWork columns: what you set here stays (SPOTR stops changing it on its own)
      p.userSet = p.userSet || {};
      if (!!p.listReplaces !== !!old.listReplaces) p.userSet.listReplaces = true;
      if ((p.equipment || '') !== (old.equipment || '')) { // you changed the trailer here: it's this customer's trailer now, and older trailer corrections for them don't override it
        p.userSet.equipment = true; p.fixes = (p.fixes || []).filter(r => r.field !== 'equipment');
        const eqDef = (st.settings.equipment || []).find(e => e.key === p.equipment); if (eqDef && eqDef.length && (!p.length || Number(p.length) === Number(((st.settings.equipment || []).find(e => e.key === old.equipment) || {}).length))) p.length = eqDef.length;
      }
      if (p._emailOnly !== undefined) { p.contactBy = p._emailOnly ? 'email' : (old.contactBy === 'email' ? '' : old.contactBy || ''); delete p._emailOnly; }
      if (p._origin !== undefined) {
        const o = String(p._origin || '').trim(), was = old.defaultOrigin ? [old.defaultOrigin.city, old.defaultOrigin.state].filter(Boolean).join(', ') + (old.defaultOrigin.zip ? ' ' + old.defaultOrigin.zip : '') : '';
        if (o !== was) {
          const m = o.match(/^(.+?),?\s+([A-Za-z]{2})(?:\s+(\d{5}))?$/);
          if (!o) { delete p.defaultOrigin; p.userSet.defaultOrigin = true; }
          else if (m) { p.defaultOrigin = { city: m[1].trim(), state: m[2].toUpperCase(), zip: m[3] || '' }; p.userSet.defaultOrigin = true; delete p.originLearned; }
        }
        delete p._origin;
      }
      p.options = typeof p.options === 'string' ? p.options.split(',').map(s => s.trim()).filter(Boolean) : p.options;
      if (p.email) profiles[p.email] = p;
    });
    st.profiles = profiles;
    document.querySelectorAll('[data-eq]').forEach(tr => {
      const e = st.settings.equipment[+tr.dataset.eq];
      tr.querySelectorAll('[data-f]').forEach(el => { e[el.dataset.f] = el.dataset.f === 'kw' ? el.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : val(el); });
    });
    document.querySelectorAll('[data-opt]').forEach(tr => {
      const o = st.settings.options[+tr.dataset.opt];
      tr.querySelectorAll('[data-f]').forEach(el => {
        const f = el.dataset.f;
        o[f] = f === 'kw' ? el.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : (f === 'ts' || f === 'dat') ? el.value.split('|').map(s => s.trim()).filter(Boolean) : el.value.trim();
      });
    });
  }

  // ---------- Board sign-ins: who SPOTR posts as on each board ----------
  const BOARDS_UI = [{ site: 'dat', label: 'DAT One', url: 'https://one.dat.com/' }, { site: 'truckstop', label: 'Truckstop', url: 'https://main.truckstop.com/' }];
  function signinRow(b, r, busy) {
    const me = ((st.settings.me || {}).email || '').toLowerCase();
    let status;
    if (busy) status = `<span class="muted" style="margin:0">Checking ${esc(b.label)} sign-in…</span>`;
    else if (!r || !r.ok) status = `<span style="color:#e5484d;font-weight:600">✕ Not signed in</span> <span class="muted" style="margin:0">${esc((r && r.error) || '')}</span>`;
    else {
      const em = (r.email || '').toLowerCase();
      const mine = !me || !em || em === me;
      status = `<span style="color:${mine ? '#30a46c' : '#f5a524'};font-weight:600">${mine ? '✓' : '⚠'} Signed in as ${esc(r.name || r.email || 'an account')}</span>`
        + (r.email && r.name ? ` <span class="muted" style="margin:0">${esc(r.email)}</span>` : '')
        + (r.company ? ` <span class="muted" style="margin:0">· ${esc(r.company)}</span>` : '')
        + (!mine ? `<div style="color:#f5a524;margin-top:4px">That isn't your email (${esc(me)}). Sign out of ${esc(b.label)}, sign in with your own account, then Check again.</div>` : '')
        + (r.postAs ? `<div style="color:#f5a524;margin-top:4px">Truckstop "Post As" in Settings is set to another user id (${esc(r.postAs)}): posts go out under that user. Clear it to post as yourself.</div>` : '');
    }
    return `<div data-signin="${b.site}" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid rgba(127,127,127,.2)">
      <b style="min-width:90px">${esc(b.label)}</b><div style="flex:1;min-width:260px">${status}</div>
      <button data-open="${b.site}" class="ghost">Open ${esc(b.label)} sign-in</button><button data-check="${b.site}">Check again</button></div>`;
  }
  async function checkSignin(b, fresh) {
    const box = document.querySelector(`[data-signin="${b.site}"]`); if (box) box.outerHTML = signinRow(b, null, true); wireSignins();
    let r; try { r = await chrome.runtime.sendMessage({ type: 'WHOAMI', site: b.site, fresh }); } catch (e) { r = { ok: false, error: e.message }; }
    const box2 = document.querySelector(`[data-signin="${b.site}"]`); if (box2) box2.outerHTML = signinRow(b, r, false); wireSignins();
  }
  function wireSignins() {
    document.querySelectorAll('[data-open]').forEach(el => el.onclick = () => { const b = BOARDS_UI.find(x => x.site === el.dataset.open); chrome.tabs.create({ url: b.url }); });
    document.querySelectorAll('[data-check]').forEach(el => el.onclick = () => checkSignin(BOARDS_UI.find(x => x.site === el.dataset.check), true));
  }
  $('signins').innerHTML = BOARDS_UI.map(b => signinRow(b, null, true)).join(''); wireSignins();
  BOARDS_UI.forEach(b => checkSignin(b, false));

  // the Save buttons only show when something changed that needs saving
  const showSave = on => { if ($('saveBar')) $('saveBar').hidden = !on; if ($('saveCust')) $('saveCust').hidden = !on; };
  const doSave = async () => { collect(); await SP.save({ settings: st.settings, profiles: st.profiles }); dirty = false; if ($('saveCust')) $('saveCust').hidden = true; document.querySelectorAll('.savemsg').forEach(e => { e.textContent = 'Saved ✔ Open emails update in a couple of seconds'; e.className = 'savemsg ok'; }); setTimeout(() => { if (!dirty) { showSave(false); document.querySelectorAll('.savemsg').forEach(e => { e.textContent = ''; }); } }, 2500); };
  let dirty = false;
  document.addEventListener('input', ev => { if (ev.target.closest && ev.target.closest('main') && !(ev.target.id || '').startsWith('paste')) { dirty = true; showSave(true); document.querySelectorAll('.savemsg').forEach(e => { e.textContent = 'Unsaved changes: click Save'; e.className = 'savemsg warn'; }); } }, true);
  document.addEventListener('change', ev => { if (ev.target.closest && ev.target.closest('main') && ev.target.type !== 'file' && !(ev.target.id || '').startsWith('paste')) { dirty = true; showSave(true); document.querySelectorAll('.savemsg').forEach(e => { e.textContent = 'Unsaved changes: click Save'; e.className = 'savemsg warn'; }); } }, true);
  document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-delprof],[data-deleq],[data-delopt],#addProfile,#addEq,#addOpt'); if (b) { dirty = true; setTimeout(() => { showSave(true); document.querySelectorAll('.savemsg').forEach(e => { e.textContent = 'Unsaved changes: click Save'; e.className = 'savemsg warn'; }); }, 0); } }, true);
  window.addEventListener('beforeunload', ev => { if (dirty) { ev.preventDefault(); ev.returnValue = ''; } });
  $('save').onclick = doSave;
  if ($('saveCust')) $('saveCust').onclick = doSave;
  $('addProfile').onclick = () => { collect(); st.profiles['new@customer.com'] = { email: 'new@customer.com', name: '', lockEquipment: true, options: [], posts: 0 }; render(); };
  $('addEq').onclick = () => { collect(); st.settings.equipment.push({ key: 'new', name: 'New', kw: [], dat: '', ts: '', length: 53 }); render(); };
  $('export').onclick = () => {
    const blob = new Blob([JSON.stringify({ settings: st.settings, profiles: st.profiles, keywords: st.keywords }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'fide-spot-post-backup.json'; a.click();
  };
  $('import').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const data = JSON.parse(await f.text());
    await SP.save({ settings: data.settings || st.settings, profiles: data.profiles || st.profiles, keywords: data.keywords || st.keywords });
    st = await SP.getAll(); render();
  };
  $('resetSel').onclick = async () => { collect(); st.settings.selectors = { dat: {}, truckstop: {} }; await SP.save({ settings: st.settings }); $('saved').textContent = 'Taught fields cleared'; };
  render();

  // ---- paste an email ----
  $('pasteFind').onclick = async () => {
    const s2 = await SP.getAll();
    const text = $('pasteTxt').value;
    const sender = SP.senderFromText(text, s2.settings.myDomain);
    const pr = SP.findProfile(s2, sender).profile; if (pr && !sender.name) sender.name = pr.name;
    const loads = SP.parseEmail(text, sender, s2);
    $('pasteMsg').textContent = loads.length ? `${loads.length} load(s) found${sender.email ? ' from ' + sender.email : ' (add the From: line to match the customer)'}` : 'No lanes found (need "City, ST to City, ST")';
    const holder = $('pasteBar'); holder.innerHTML = '';
    if (loads.length) { const h = document.createElement('div'); holder.appendChild(h); SPUI.mount(h, { loads, sender, store: s2 }); }
  };

  // ---- diagnostics ----
  const { diag = [] } = await chrome.storage.local.get('diag');
  $('diagList').innerHTML = diag.slice(0, 8).map(d => `<div>${esc(new Date(d.at).toLocaleTimeString())} · ${esc(d.event)} · ${esc(d.lane || '')} · ${(d.ms / 1000).toFixed(1)}s · ${esc((d.sites || d.results || []).map(x => x.site + ':' + (x.posted || x.est ? 'ok' : (x.error || 'no'))).join(' '))}</div>`).join('') || '<span class="muted">Nothing yet</span>';
  $('diagCopy').onclick = async () => {
    const S2 = (await SP.getAll()).settings;
    const dump = { version: chrome.runtime.getManifest().version, browser: navigator.userAgent, sites: { dat: S2.sites.dat.url, truckstop: S2.sites.truckstop.url }, invisible: S2.invisible, log: diag.slice(0, 60) };
    await navigator.clipboard.writeText(JSON.stringify(dump, null, 1));
    $('diagMsg').textContent = 'Copied ✔';
  };

  // ---- recent posts ----
  const hist = st.history || [];
  if (hist.length) {
    $('recent').classList.add('recent'); $('recent').classList.remove('muted');
    $('recent').innerHTML = hist.slice(0, 25).map(h => `<div><b>${esc(h.lane)}</b> · ${esc(h.equipment)} · ${esc(SP.fmt.money(h.rate))}<br><span class="muted" style="margin:0">${new Date(h.at).toLocaleString()} · ${esc(h.sender || '')} · ${esc(h.result)}</span></div>`).join('');
  }
})();
