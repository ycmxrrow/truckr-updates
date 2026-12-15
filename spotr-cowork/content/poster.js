// Quad's Trip ID for a load: from the Spot Quote list, or Daniel's "Source Load" number (that IS the Trip ID)
var quadTripOf = load => { const t = String((load && load.tripId) || '').replace(/[^A-Za-z0-9]/g, ''); if (t) return t;
  const em = String((load && ((load.sender && load.sender.email) || load.senderEmail)) || '');
  return /@quad\.com$/i.test(em) && /^\d{7}$/.test(String(load.ref || '')) && !load.loadId ? String(load.ref) : ''; };
/* SPOTR (Fide Freight) — fills the post form on DAT One and Truckstop, plus Teach mode. */
(function () {
  'use strict';
  if (window.__fideSpotPoster) return; window.__fideSpotPoster = true;
  const F = SP.fmt;
  const SITE = /dat\.com$/i.test(location.hostname) ? 'dat' : /truckstop\.com$/i.test(location.hostname) ? 'truckstop' : (document.documentElement.dataset.fideSite || null);

  // ---------- field specs (labels match the on-screen text; Teach mode overrides) ----------
  function specs(site, L, S) {
    const eq = S.equipment.find(e => e.key === L.equipment) || {};
    const optDefs = L.options.map(k => S.options.find(o => o.key === k)).filter(Boolean);
    const cfg = S.sites[site];
    if (site === 'dat') {
      const city = l => `${l.city}, ${l.state}`;
      const f = [
        { id: 'origin', name: 'Origin', fc: 'locationInput', labels: ['Origin (City, ST, ZIP)', 'Origin'], type: 'city', value: city(L.origin), match: L.origin },
        { id: 'dest', name: 'Destination', fc: 'locationInput', labels: ['Destination (City, ST, ZIP)', 'Destination'], type: 'city', value: city(L.dest), match: L.dest },
        { id: 'pickupEarliest', name: 'Pickup Earliest', fc: 'pickupEarliest', labels: ['Pickup Earliest', 'Pickup Date', 'Pick Up Earliest'], type: 'date', value: F.mdyy(L.pickupDate) },
        { id: 'pickupLatest', name: 'Pickup Latest', fc: 'pickupLatest', labels: ['Pickup Latest', 'Pick Up Latest'], type: 'date', value: F.mdyy(L.pickupDate) },
        { id: 'pickupHours', name: 'Pickup Hours', fc: 'pickupHours', labels: ['Pickup Hours'], type: 'text', value: L.dat.pickupHours, optional: !L.dat.pickupHours },
        { id: 'dropHours', name: 'Drop Off Hours', fc: 'dropOffHours', labels: ['Drop Off Hours', 'Dropoff Hours', 'Drop-Off Hours'], type: 'text', value: L.dat.dropHours, optional: !L.dat.dropHours },
        { id: 'full', name: 'Full', labels: ['Full'], type: 'radio', value: true, optional: true },
        { id: 'equipment', name: 'Equipment Type', fc: 'equipmentType', labels: ['Equipment Type', 'Equipment'], type: 'combo', value: eq.dat || eq.name, search: (eq.dat || eq.name || '').split(' - ')[0] },
        { id: 'length', name: 'Length', fc: 'length', labels: ['Length (ft)', 'Length'], type: 'text', value: String(L.length || '') },
        { id: 'weight', name: 'Weight', fc: 'weight', labels: ['Weight (lbs.)', 'Weight (lbs)', 'Weight'], type: 'text', value: String(L.weight || '') }
      ];
      optDefs.forEach(o => (o.dat || []).forEach(lbl => f.push({ id: 'opt:' + lbl, name: lbl, labels: [lbl], type: 'check', value: true })));
      f.push({ id: 'contactEmail', name: 'Contact email', type: 'checkRe', re: /@[\w.-]+\s*\(email\)\s*$/i, value: true, optional: true });
      f.push({ id: 'contactPhone', name: 'Contact phone', type: 'checkRe', re: /\(primary phone\)\s*$/i, value: true, optional: true });
      if (cfg.includeComments && L.dat.comments) f.push({ id: 'comments', name: 'Comments', fc: 'comments', labels: ['Comments'], type: 'text', value: String(L.dat.comments).split('\n').map(F.ascii).filter(Boolean).join('\n') });
      f.push({ id: 'commodity', name: 'Commodity', fc: 'commodity', labels: ['Commodity'], type: 'text', value: L.datCommodity || L.tsCommodity || '', optional: !(L.datCommodity || L.tsCommodity) });
      if (cfg.includeRate && L.rate) f.push({ id: 'rate', name: 'Rate', labels: ['Rate', 'Rate / Trip', 'Rate Trip'], type: 'text', value: String(L.rate) });
      return f;
    }
    // Truckstop
    const city = l => `${l.city}, ${l.state}`;
    const f = [
      { id: 'origin', name: 'Origin', labels: ['Origin City & State, or Zip Code', 'Origin City', 'Origin'], type: 'city', value: city(L.origin), match: L.origin },
      { id: 'pickupDate', name: 'Early Pick-Up Date', labels: ['Early Pick-Up Date', 'Pick-Up Date'], type: 'date', value: F.mdyyyy(L.pickupDate) },
      { id: 'pickupTime', name: 'Early Pick-Up Time', labels: ['Early Pick-Up Time'], type: 'time', value: L.ts.pickupStart },
      { id: 'pickupLateDate', name: 'Late Pick-Up Date', labels: ['Late Pick-Up Date'], type: 'date', value: F.mdyyyy(L.pickupDate) },
      { id: 'pickupLateTime', name: 'Late Pick-Up Time', labels: ['Late Pick-Up Time'], type: 'time', value: L.ts.pickupEnd },
      { id: 'dest', name: 'Destination', labels: ['Destination City & State, or Zip Code', 'Destination City', 'Destination'], type: 'city', value: city(L.dest), match: L.dest },
      { id: 'dropDate', name: 'Early Drop-Off Date', labels: ['Early Drop-Off Date', 'Drop-Off Date'], type: 'date', value: F.mdyyyy(L.deliveryDate) },
      { id: 'dropTime', name: 'Early Drop-Off Time', labels: ['Early Drop-Off Time'], type: 'time', value: L.ts.dropStart },
      { id: 'dropLateDate', name: 'Late Drop-Off Date', labels: ['Late Drop-Off Date'], type: 'date', value: F.mdyyyy(L.deliveryDate) },
      { id: 'dropLateTime', name: 'Late Drop-Off Time', labels: ['Late Drop-Off Time'], type: 'time', value: L.ts.dropEnd },
      { id: 'equipment', name: 'Equipment', labels: ['Equipment'], type: 'select', value: eq.ts || eq.name },
      { id: 'mode', name: 'Mode', labels: ['Mode'], type: 'select', value: cfg.mode || 'Truck Load', optional: true },
      { id: 'rate', name: 'All-in Rate', labels: ['All-in Rate', 'Rate'], type: 'text', value: L.rate ? String(L.rate) : '', optional: !L.rate },
      { id: 'weight', name: 'Weight', labels: ['Weight'], type: 'text', value: String(L.weight || '') },
      { id: 'length', name: 'Length', labels: ['Length'], type: 'text', value: String(L.length || '') }
    ];
    const tsOpts = [].concat(...optDefs.map(o => o.ts || []));
    if (tsOpts.length) f.push({ id: 'options', name: 'More Load Options', labels: ['More Load Options'], type: 'multi', value: tsOpts });
    f.push({ id: 'special', name: 'Special Information', labels: ['Special Information', 'Special Instructions'], type: 'text', value: L.special || '', optional: !L.special });
    f.push({ id: 'commodity', name: 'Commodity', labels: ['Commodity'], type: 'select', value: L.tsCommodity || '', optional: !L.tsCommodity });
    if (S.sites.truckstop.useRefAsLoadNumber && L.ref) f.push({ id: 'loadNumber', name: 'Load Number', labels: ['Load Number'], type: 'text', value: L.ref });
    return f;
  }

  // ---------- DOM helpers ----------
  // hidden frames get their timers slowed to once a second by Chrome; use message ticks there instead (fast)
  const IN_HIDDEN = window.top !== window && location.ancestorOrigins && location.ancestorOrigins.length && location.ancestorOrigins[0].indexOf('chrome-extension://') === 0;
  const tickCh = new MessageChannel(), tickQ = []; tickCh.port1.onmessage = () => { const r = tickQ.shift(); if (r) r(); };
  const tick = () => new Promise(r => { tickQ.push(r); tickCh.port2.postMessage(0); });
  const sleep = (IN_HIDDEN || true)
    ? async ms => { // fast ticks only inside SPOTR's own short-lived hidden page; a DAT / Truckstop tab you have open (even in the background) uses normal, CPU-free timers
        if (!IN_HIDDEN) return new Promise(r => setTimeout(r, ms));
        const end = Date.now() + ms; while (Date.now() < end) await tick(); }
    : ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
  // inside SPOTR's hidden frame the page has no screen size, so "visible" = rendered (not display:none / hidden)
  const HIDDEN_FRAME = window.top !== window && location.ancestorOrigins && location.ancestorOrigins.length && location.ancestorOrigins[0].indexOf('chrome-extension://') === 0;
  const shown = el => { if (!el || !el.isConnected) return false; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
  const visible = el => { if (HIDDEN_FRAME) return shown(el); if (!el || !el.getBoundingClientRect) return false; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const INPUT_SEL = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [role=combobox], [contenteditable=true], mat-select, [aria-haspopup=listbox]';
  const OPTION_SEL = '[role=option], mat-option, .mat-option, .mat-mdc-option, .ng-option, .dropdown-item, .p-dropdown-item, .k-list-item, .select__option, .pac-item, [class*="suggestion"] li, [class*="autocomplete"] li, [role=listbox] li, [role=menuitem]';
  async function waitFor(fn, ms = 3000, step = 100) { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }

  function ownLabels(el) {
    const out = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title'), el.getAttribute('formcontrolname'), el.getAttribute('name')];
    const lb = el.getAttribute('aria-labelledby');
    if (lb) lb.split(/\s+/).forEach(id => { const n = document.getElementById(id); if (n) out.push(n.textContent); });
    if (el.labels) [...el.labels].forEach(l => out.push(l.textContent));
    return out.filter(Boolean).map(norm);
  }

  function findField(spec, used) {
    const taught = (STORE.settings.selectors[SITE] || {})[spec.id];
    if (taught) { try { const el = document.querySelector(taught); if (el && visible(el)) return el; } catch (e) { /* bad selector */ } }
    if (spec.fc) { // exact form-control name (DAT One): fastest and most reliable
      const el = [...document.querySelectorAll(`[formcontrolname="${spec.fc}"]`)].filter(e => !used.has(e))[0];
      if (el && visible(el)) return el;
    }
    if (spec.type === 'check' || spec.type === 'radio') return findCheck(spec.labels);
    if (spec.type === 'checkRe') { // checkbox whose label matches a pattern, e.g. "collin@fidefreight.com (Email)"
      const lab = [...document.querySelectorAll('label, mat-checkbox, span, div')].filter(e => e.textContent.length < 80 && spec.re.test(e.textContent.trim())).sort((a, b) => depth(b) - depth(a))[0];
      if (!lab) return null;
      let anc = lab; for (let i = 0; i < 4 && anc; i++, anc = anc.parentElement) { const c = anc.querySelector('input[type=checkbox], [role=checkbox]'); if (c) return c; }
      return null;
    }
    const targets = spec.labels.map(norm);
    const inputs = [...document.querySelectorAll(INPUT_SEL)].filter(e => visible(e) && !used.has(e) && !e.closest('fide-teach'));
    for (const t of targets) {
      // 1) the input's own label / aria-label / placeholder
      for (const el of inputs) if (ownLabels(el).includes(t)) return el;
      // 2) a visible text element whose text == label, then the next input after it
      const hits = textEls().filter(e => norm(e.textContent) === t).sort((a, b) => depth(b) - depth(a));
      for (const lab of hits) {
        let anc = lab;
        for (let i = 0; i < 5 && anc; i++, anc = anc.parentElement) {
          const cand = [...anc.querySelectorAll(INPUT_SEL)].filter(e => visible(e) && !used.has(e) &&
            (lab.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING || lab.contains(e)));
          if (cand.length) return cand[0];
        }
      }
    }
    return null;
  }
  const depth = e => { let d = 0; while (e) { d++; e = e.parentElement; } return d; };
  let _tx = null, _txAt = 0;
  function textEls() {
    if (_tx && Date.now() - _txAt < 400) return _tx;
    _tx = [...document.querySelectorAll('label, span, div, p, legend, mat-label, h4, h5, h6, dt, th, td, strong')].filter(e => e.childElementCount <= 3 && e.textContent.length < 80 && visible(e));
    _txAt = Date.now(); return _tx;
  }

  function findCheck(labels) {
    const targets = labels.map(norm);
    const textEls = [...document.querySelectorAll('label, span, div, p, mat-checkbox, mat-radio-button')].filter(e => e.textContent.length < 60 && visible(e));
    for (const t of targets) {
      const hits = textEls.filter(e => norm(e.textContent) === t).sort((a, b) => depth(b) - depth(a));
      for (const lab of hits) {
        let anc = lab;
        for (let i = 0; i < 4 && anc; i++, anc = anc.parentElement) {
          const c = anc.querySelector('input[type=checkbox], input[type=radio], [role=checkbox], [role=radio]');
          if (c) return c;
        }
      }
    }
    return null;
  }

  function fire(el, type, opts = {}) {
    const Ctor = /^(key)/.test(type) ? KeyboardEvent : /^(mouse|click)/.test(type) ? MouseEvent : /^pointer/.test(type) ? (window.PointerEvent || MouseEvent) : /^(focus|blur)/.test(type) ? FocusEvent : /^input/.test(type) ? (window.InputEvent || Event) : Event;
    el.dispatchEvent(new Ctor(type, Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
  }
  function realClick(el) { ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => fire(el, t, { button: 0 })); }
  function setNative(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  }
  function innerInput(el) { return el.matches('input,textarea,select') ? el : (el.querySelector('input:not([type=hidden]),textarea') || el); }

  async function typeInto(el, value) {
    el = innerInput(el);
    el.scrollIntoView({ block: 'center' });
    el.focus(); fire(el, 'focus', { bubbles: false }); fire(el, 'focusin');
    if (el.isContentEditable) { el.textContent = value; fire(el, 'input'); return; }
    try { el.select(); } catch (e) { /* */ }
    let ok = false;
    try { ok = document.execCommand('insertText', false, value) && el.value === value; } catch (e) { ok = false; }
    if (!ok) {
      setNative(el, ''); fire(el, 'input', { inputType: 'deleteContentBackward' });
      setNative(el, value); fire(el, 'input', { data: value, inputType: 'insertText' });
    }
    fire(el, 'keyup', { key: value.slice(-1) || 'a' });
    fire(el, 'change');
  }
  function blur(el) { el = innerInput(el); fire(el, 'blur', { bubbles: false }); fire(el, 'focusout'); try { el.blur(); } catch (e) { /* */ } }
  function esc() { fire(document.activeElement || document.body, 'keydown', { key: 'Escape', code: 'Escape', keyCode: 27 }); }

  function score(text, target) {
    const n = norm(text), t = norm(target);
    if (!n || !t) return 0;
    if (n === t || n.replace(/ /g, '') === t.replace(/ /g, '')) return 100;
    if (n.startsWith(t)) return 85;
    if (n.includes(t)) return 70;
    if (t.includes(n) && n.length > 2) return 50;
    const tt = t.split(' '), hit = tt.filter(w => n.split(' ').includes(w)).length;
    return hit ? Math.round(40 * hit / tt.length) : 0;
  }
  function visibleOptions() { return [...document.querySelectorAll(OPTION_SEL)].filter(o => visible(o) && o.textContent.trim() && !o.closest('fide-teach')); }
  function bestOption(target, min = 40) {
    let best = null, bs = 0;
    for (const o of visibleOptions()) { const s = score(o.textContent, target); if (s > bs) { bs = s; best = o; } }
    return bs >= min ? best : null;
  }

  // ---------- fillers ----------
  async function fillCity(el, spec) {
    await typeInto(el, spec.value);
    const want = `${spec.match.city} ${spec.match.state}`;
    const opt = await waitFor(() => visibleOptions().find(o => norm(o.textContent).includes(norm(spec.match.city)) && new RegExp('\\b' + spec.match.state + '\\b', 'i').test(o.textContent)) || null, 3500);
    if (opt) { realClick(opt); await sleep(250); }
    else {
      const any = bestOption(want, 50);
      if (any) { realClick(any); await sleep(250); }
      else { const i = innerInput(el); fire(i, 'keydown', { key: 'ArrowDown', keyCode: 40 }); await sleep(120); fire(i, 'keydown', { key: 'Enter', keyCode: 13 }); }
    }
    blur(el);
    return true;
  }

  async function fillSelect(el, value, typeFirst) {
    if (el.tagName === 'SELECT') {
      let best = null, bs = 0;
      [...el.options].forEach(o => { const s = score(o.textContent, value); if (s > bs) { bs = s; best = o; } });
      if (!best || bs < 40) return false;
      setNative(el, best.value); fire(el, 'input'); fire(el, 'change');
      return true;
    }
    const inner = innerInput(el);
    el.scrollIntoView({ block: 'center' });
    if (typeFirst && inner.tagName === 'INPUT') await typeInto(inner, typeFirst);
    else { realClick(el); inner.focus && inner.focus(); }
    let opt = await waitFor(() => bestOption(value, 60), 2500);
    if (!opt && inner.tagName === 'INPUT' && !typeFirst) { await typeInto(inner, value.split(' - ').pop()); opt = await waitFor(() => bestOption(value, 50), 2500); }
    if (!opt) { esc(); return false; }
    realClick(opt);
    await sleep(200);
    blur(el);
    return true;
  }

  async function fillMulti(el, values) {
    let n = 0;
    for (const v of values) {
      const box = (el.parentElement && el.parentElement.parentElement) || el;
      const already = (' ' + norm(box.textContent) + ' ').includes(' ' + norm(v) + ' ');
      if (already) { n++; continue; }
      realClick(el); innerInput(el).focus();
      const opt = await waitFor(() => bestOption(v, 60), 2500);
      if (opt) {
        const cb = opt.querySelector('input[type=checkbox]');
        const selected = opt.getAttribute('aria-selected') === 'true' || (cb && cb.checked);
        if (!selected) realClick(opt);
        n++;
      }
      await sleep(200);
    }
    esc(); await sleep(150); blur(el);
    return n === values.length;
  }

  async function fillDate(el, value, iso) {
    const i = innerInput(el);
    if (i.type === 'date') { setNative(i, iso); fire(i, 'input'); fire(i, 'change'); return true; }
    await typeInto(i, value); await sleep(120); esc(); blur(i);
    return true;
  }
  async function fillTime(el, hm) {
    const i = innerInput(el);
    if (i.tagName === 'SELECT' || (i.getAttribute('role') === 'combobox' && i.tagName !== 'INPUT')) return fillSelect(el, F.to12h(hm));
    if (i.type === 'time') { setNative(i, hm); fire(i, 'input'); fire(i, 'change'); return true; }
    await typeInto(i, F.to12h(hm)); await sleep(120);
    const opt = bestOption(F.to12h(hm), 100); if (opt) realClick(opt);
    esc(); blur(i);
    return true;
  }
  async function setCheck(el, on) {
    const checked = el.checked != null ? el.checked : el.getAttribute('aria-checked') === 'true';
    if (checked !== on) { el.scrollIntoView({ block: 'center' }); el.click(); await sleep(80); }
    return true;
  }

  async function runPreSteps(steps, any) {
    if (any) { // click whichever of these buttons/links the page has
      const ts = steps.map(norm);
      const el = await waitFor(() => [...document.querySelectorAll('button, a, [role=button], [role=menuitem], [role=tab]')]
        .find(e => visible(e) && e.textContent.length < 40 && ts.includes(norm(e.textContent))) || null, 10000, 250);
      if (el) { realClick(el); await sleep(1200); }
      return;
    }
    for (const step of steps || []) {
      const t = norm(step);
      const el = await waitFor(() => {
        const c = [...document.querySelectorAll('button, a, [role=button], [role=menuitem], [role=tab], li, span, div')]
          .filter(e => visible(e) && e.textContent.length < 60 && norm(e.textContent) === t)
          .sort((a, b) => depth(b) - depth(a));
        return c[0] || null;
      }, 6000);
      if (!el) continue;
      realClick(el.closest('button, a, [role=button], [role=menuitem]') || el);
      await sleep(1200);
    }
  }

  let STORE = null;
  // ================= Truckstop's real page (web components / shadow DOM, data-cy tags) =================
  const deepAll = (root, sel, out = []) => { if (!root) return out; root.querySelectorAll(sel).forEach(e => out.push(e)); root.querySelectorAll('*').forEach(e => e.shadowRoot && deepAll(e.shadowRoot, sel, out)); return out; };
  const sr = h => (h && h.shadowRoot) || h;
  const cyIn = (root, name) => deepAll(sr(root), `[data-cy="${name}"]`);
  const innerIn = host => deepAll(sr(host), 'input, textarea')[0];
  function tsForm() {
    const f = deepAll(document, 'ts-load-post-form')[0]; const st = f && cyIn(f, 'bin-load.stops')[0];
    const a = st ? cyIn(st, 'location.address') : [];
    return a.length >= 2 && innerIn(a[0]) && innerIn(a[1]) && cyIn(f, 'bin-load.equipment')[0] && innerIn(cyIn(f, 'bin-load.equipment')[0]) ? f : null;
  }
  async function tsOpenForm() {
    let f = await waitFor(() => tsForm() || (deepAll(document, 'button').some(x => /add load post/i.test((x.textContent || '').trim())) ? 'btn' : null), 25000, 250);
    if (f === 'btn') f = tsForm();
    if (!f) {
      const b = await waitFor(() => deepAll(document, 'button').find(x => /add load post|post a load|post load/i.test((x.textContent || '').trim())), 5000, 300);
      if (b) { realClick(b); f = await waitFor(tsForm, 15000, 300); }
    }
    return f;
  }
  // Background windows never get real focus events, so send them ourselves (Truckstop's
  // typeaheads only open their suggestion list after focusin), then type key by key.
  function tsType(inp, text) {
    inp.focus();
    inp.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    inp.dispatchEvent(new FocusEvent('focus', { composed: true }));
    setNative(inp, ''); fire(inp, 'input', { inputType: 'deleteContentBackward' });
    for (const ch of String(text)) {
      fire(inp, 'keydown', { key: ch });
      setNative(inp, inp.value + ch); fire(inp, 'input', { data: ch, inputType: 'insertText' });
      fire(inp, 'keyup', { key: ch });
    }
  }
  const opts = host => deepAll(sr(host), 'li, [role=option]').filter(o => (o.textContent || '').trim());
  async function tsPick(host, typed, pickFn) {
    const inp = innerIn(host); if (!inp) return null;
    realClick(inp); tsType(inp, typed);
    let o = await waitFor(() => { const l = opts(host); return l.length ? pickFn(l) : null; }, 3500, 150);
    if (!o && /\s/.test(typed)) { tsType(inp, typed.split(/[\s,]+/)[0]); o = await waitFor(() => { const l = opts(host); return l.length ? pickFn(l) : null; }, 3500, 150); }
    if (!o) return null;
    realClick(o); await sleep(350);
    fire(inp, 'blur', { bubbles: false });
    return inp.value;
  }
  const best = target => list => { let b = null, s = 0; list.forEach(o => { const v = score(o.textContent, target); if (v > s) { s = v; b = o; } }); return s >= 60 ? b : null; };
  async function tsCity(host, loc) {
    const want = new RegExp('\\b' + loc.state + '\\b');
    return tsPick(host, `${loc.city}, ${loc.state}`, l => l.find(o => norm(o.textContent).includes(norm(loc.city)) && want.test(o.textContent)) || l[0]);
  }
  async function tsDate(host, iso) {
    const inp = innerIn(host); if (!inp) return false;
    const d = SP.fmt.fromIso(iso);
    const label = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    realClick(inp); inp.focus();
    const cal = await waitFor(() => deepAll(document, '.flatpickr-calendar.open').pop(), 3000, 100);
    if (!cal) return false;
    let day = null;
    for (let i = 0; i < 14 && !day; i++) {
      day = [...cal.querySelectorAll('.flatpickr-day')].find(x => x.getAttribute('aria-label') === label && !/prevMonthDay|nextMonthDay/.test(x.className));
      if (!day) { const nx = cal.querySelector('.flatpickr-next-month'); if (!nx) break; realClick(nx); await sleep(150); }
    }
    if (!day) return false;
    fire(day, 'mousedown', { button: 0 }); day.click(); await sleep(300);
    return !!inp.value;
  }
  async function tsTime(host, hm) {
    const inp = innerIn(host); if (!inp || !hm) return false;
    realClick(inp); inp.focus();
    const cal = await waitFor(() => deepAll(document, '.flatpickr-calendar.open').pop(), 2500, 100);
    if (!cal) return false;
    const close = () => { fire(inp, 'keydown', { key: 'Escape', keyCode: 27 }); realClick(document.body); };
    let [h, m] = hm.split(':').map(Number);
    const hi = cal.querySelector('.flatpickr-hour'), mi = cal.querySelector('.flatpickr-minute'), ap = cal.querySelector('.flatpickr-am-pm');
    if (!hi || !mi) { close(); await sleep(150); return false; }
    const pm = h >= 12, h12 = ap ? (h % 12 || 12) : h;
    for (const [el, v] of [[hi, String(h12)], [mi, String(m).padStart(2, '0')]]) { el.focus(); setNative(el, v); fire(el, 'input'); fire(el, 'change'); fire(el, 'blur', { bubbles: false }); }
    if (ap && /pm/i.test(ap.textContent) !== pm) realClick(ap);
    await sleep(150);
    fire(document.activeElement || inp, 'keydown', { key: 'Enter', keyCode: 13 });
    realClick(document.body); await sleep(200);
    return !!inp.value;
  }
  async function tsText(host, value) { const inp = innerIn(host); if (!inp) return false; realClick(inp); tsType(inp, String(value)); fire(inp, 'change'); fire(inp, 'blur', { bubbles: false }); await sleep(120); return true; }
  async function tsEquipment(f, eqText) {
    const host = cyIn(f, 'bin-load.equipment')[0];
    const code = (eqText || '').split(' - ')[0];
    const v = await tsPick(host, code, best(eqText));
    return v && score(v, eqText) >= 60;
  }

  /** Read Low / Booked Estimate / High from Truckstop's Rate Insights box. */
  function tsReadRates(text) {
    const t = (text || '').replace(/\s+/g, ' ');
    const after = t.slice(Math.max(0, t.search(/get rate insights/i)));
    const upto = after.split(/view more rate insights|use estimate/i)[0];
    const amts = [...upto.matchAll(/\$\s?([\d,]+)(?!\s*\/)/g)].map(m => Number(m[1].replace(/,/g, ''))).filter(v => v >= 50);
    if (!amts.length || !/estimate/i.test(upto)) return null;
    const three = amts.slice(0, 3);
    const s = [...three].sort((a, b) => a - b);
    const out = three.length >= 3 ? { low: s[0], estimate: s[1], high: s[2] } : { estimate: three[0] };
    if (/short-haul/i.test(t)) out.note = 'Short-haul load';
    out.raw = upto.slice(0, 300);
    return out;
  }
  async function tsRateInsights(prevText) {
    const btn = await waitFor(() => deepAll(document, 'button').find(b => /get rate insights/i.test(b.textContent || '') && !b.disabled), 8000, 200);
    if (!btn) return { error: 'disabled' };
    const box = btn.closest('fm-rate-insight') || btn.parentElement.parentElement;
    const before = prevText != null ? prevText : (box.innerText || box.textContent);
    btn.click();
    let rates = null;
    await waitFor(() => { const tx = box.innerText || box.textContent; if (tx === before) return null; rates = tsReadRates(tx); return rates; }, 14000, 300);
    return rates ? { rates, text: box.innerText || box.textContent } : { error: 'none', text: box.innerText || box.textContent };
  }

  // ---------- Truckstop Rate Insights straight from Truckstop's own API (no form, no dropdowns) ----------
  // Uses the session the Truckstop page already has (its sign-in token), same calls the page makes.
  function tsToken() {
    try {
      const t = localStorage.getItem('token'); if (!t) return null;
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
    const S = STORE.settings, tok = t.token;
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
  function tsClaims() { try { const p = JSON.parse(atob(localStorage.getItem('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return p.claims || {}; } catch (e) { return {}; } }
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
    const S = STORE.settings, tok = t.token;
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
      note: load.special ? SP.fmt.ascii(load.special).slice(0, 500) : null, postAsUserId: ((STORE || {}).settings || {}).tsPostAsUserId || tsClaims().v5AccountUserId,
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
    const otherRefs = new Set(((((STORE || {})).history) || []).filter(h => h.ref && load.ref && h.ref !== load.ref && h.ids && h.ids.truckstop).map(h => String(h.ids.truckstop).toLowerCase()));
    let n = 0;
    for (const l of dups.filter(x => String(x.loadId).toLowerCase() !== String(keepId || '').toLowerCase() && !((load.keepIds && load.keepIds.truckstop) || []).map(v => String(v).toLowerCase()).includes(String(x.loadId).toLowerCase()) && !(tsEqOf(x) && myTsEq && tsEqOf(x) !== myTsEq) && !otherRefs.has(String(x.loadId).toLowerCase()))) {
      let r = await fetch(`${TS_API}/loadmanagement/v2/load/${l.loadId}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
      if (r.status === 404 || r.status === 400) r = await fetch(`${TS_API}/loadmanagement/v1/load/${l.loadId}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
      if (r.ok || r.status === 404) n++;
    }
    return n;
  }
  async function tsRemove(m) {
    await waitFor(() => { const x = tsToken(); return x && x.exp > Date.now() + 5000; }, 15000, 200);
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
  window.addEventListener('message', e => {
    if (e.source !== window || !e.data) return;
    if (e.data.spotrDatToken) datTok = e.data.spotrDatToken;
    if (e.data.spotrDatUser) chrome.storage.local.set({ datUser: e.data.spotrDatUser }).catch(() => {});
    if (e.data.spotrDatRefresh) learnRefresh(e.data.spotrDatRefresh).catch(() => {});
  });
  // 1.44.14: DAT One's own Refresh call, saved with the post's ids swapped for placeholders (BIDR replays it for any post)
  async function learnRefresh(rec) {
    if (/oauth|\/token|identity\.|\/auth|login|session|refresh_token|grant_type/i.test(rec.url + ' ' + (rec.body || '')) || !/posting|shipment|load|graphql/i.test(rec.url)) return;   /* 1.44.15: a sign-in token refresh is not a post refresh */
    const idLike = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,}$/.test(v) && /\d/.test(v) && !/^(true|false|null)$/i.test(v);
    const toks = new Set(); String(rec.url).split(/[/?&=#]/).filter(idLike).forEach(t => toks.add(t));
    let body = null; try { body = rec.body ? JSON.parse(rec.body) : null; } catch (e) { body = null; }
    (function walk(x, k, n) { if (n > 6 || x == null) return; if (typeof x === 'string') { if (idLike(x) && /id|posting|shipment|load/i.test(k || '')) toks.add(x); return; } if (typeof x === 'object') Object.entries(x).forEach(([kk, v]) => walk(v, Array.isArray(x) ? k : kk, n + 1)); })(body, '', 0);
    if (toks.size !== 1) return;   // only a single post's refresh is a safe pattern to copy
    const tok = [...toks][0]; let kind = 'PID';
    try { const r = await fetch(DAT_API + '/shipment/v1/shipmentListingItems?pageSize=50&page=1&orderBy=desc(history.serviced.when)', { headers: { Authorization: datTok, Accept: 'application/json' } }); const j = await r.json(); const arr = Array.isArray(j) ? j : (j && (j.data || j.items)) || []; if (arr.some(it => it.shipmentId === tok)) kind = 'SID'; } catch (e) { /* posting id is the usual one */ }
    const fill = s => String(s || '').split(tok).join('{{' + kind + '}}');
    await chrome.storage.local.set({ datRefreshTpl: { method: rec.method, url: fill(rec.url), body: fill(rec.body), at: new Date().toISOString() } });
  }
  async function datToken() {
    if (!datTok) window.postMessage({ spotrDatAsk: 1 }, location.origin);
    await waitFor(() => datTok, 15000, 200);
    return datTok;
  }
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
    const unpost = id => datApi(`/posting/v2/loads/${id}`, 'PATCH', { exposure: { isExposed: false } });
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
    const S = STORE.settings;
    const [o, d] = await Promise.all([datPlace(load.origin), datPlace(load.dest)]);
    if (!o || !d) return { ok: false, error: `DAT couldn't find ${!o ? load.origin.city : load.dest.city}` };
    const pt = x => ({ city: x.city, state: x.state, latitude: x.latitude, longitude: x.longitude });
    const r = await datGql('MarketRates', DAT_RATES_Q, { criteria: { origin: pt(o), destination: pt(d), equipmentTypes: [datEqCode(S, load.equipment)] } });
    const s = r && r.spotRates, c = r && r.contractRates;
    if (!s || !s.avgTotalTripRate) return { ok: false, error: 'DAT has no spot rate for this lane' };
    return { ok: true, rates: { estimate: Math.round(s.avgTotalTripRate), low: Math.round(s.totalTripRateLow) || null, high: Math.round(s.totalTripRateHigh) || null, perMile: s.avgTotalPerMileRate ? Math.round(s.avgTotalPerMileRate * 100) / 100 : null, miles: s.tripMiles || null, contract: c && c.avgTotalTripRate ? Math.round(c.avgTotalTripRate) : null, via: 'api' } };
  }
  async function datUserId() {
    window.postMessage({ spotrDatAsk: 1 }, location.origin); await sleep(150);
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
      const otherShip = new Set(((((STORE || {})).history) || []).filter(h => h.ref && load.ref && h.ref !== load.ref && h.ids && h.ids.dat).map(h => String(h.ids.dat).split('@')[1] || String(h.ids.dat)));
      const keepIds = new Set(((load.keepIds && load.keepIds.dat) || []).flatMap(x => String(x).split('@')));
      const myEq = datEqCode(S0(), load.equipment), eqOf = it => String((it.freight && (it.freight.equipmentType || it.freight.equipment)) || it.equipmentType || '');
      for (const it of old.filter(x => x.shipmentId !== keepShip && x.postingId !== keepPost && !keepIds.has(x.shipmentId) && !keepIds.has(x.postingId) && !(eqOf(x) && eqOf(x) !== myEq) && !otherShip.has(x.shipmentId) && !otherShip.has(x.postingId))) await datApi(`/posting/v2/loads/${it.postingId}`, 'PATCH', { exposure: { isExposed: false } }).catch(() => {});
    } catch (e) { /* the new post is up either way */ }
  }
  async function datApiPost(load) {
    const S = STORE.settings, cfg = S.sites.dat;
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
    STORE = STORE || await SP.getAll();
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

  // SPOTR's background does the board work itself; a board page only lends it the sign-in
  async function tokenHere() {
    if (onLoginPage()) return { ok: false, error: 'login' };
    if (SITE === 'truckstop') {
      const t = await waitFor(() => { const x = tsToken(); return x && x.exp > Date.now() + 60000 ? x : null; }, 15000, 200);
      return t ? { ok: true, jwt: localStorage.getItem('token'), exp: t.exp } : { ok: false, error: 'stale' };
    }
    const tok = await datToken();
    if (!tok) return { ok: false, error: 'stale' };
    window.postMessage({ spotrDatAsk: 1 }, location.origin); await sleep(200);
    const { datUser } = await chrome.storage.local.get('datUser');
    let exp = 0; try { exp = JSON.parse(atob(tok.replace(/^bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch (e) { /* unknown */ }
    return { ok: true, tok, user: datUser || '', exp };
  }
  async function removeHere(m) {
    try { return SITE === 'dat' ? await datRemove(m) : await tsRemove(m); }
    catch (e) { return { ok: false, error: e.code === 'stale' || e.code === 'token' ? 'stale' : e.message }; }
  }

  async function tsQuote(load) {
    const f = await tsOpenForm();
    if (!f) return { ok: false, error: "Truckstop's post form didn't open" };
    const stops = cyIn(f, 'bin-load.stops')[0];
    const addr = cyIn(stops, 'location.address'), ed = cyIn(stops, 'location.early-date');
    if (addr.length < 2) return { ok: false, error: 'Truckstop origin/destination boxes not found' };
    if (!(await tsCity(addr[0], load.origin))) return { ok: false, error: `Truckstop couldn't find ${load.origin.city}, ${load.origin.state}` };
    if (!(await tsCity(addr[1], load.dest))) return { ok: false, error: `Truckstop couldn't find ${load.dest.city}, ${load.dest.state}` };
    const S = STORE.settings;
    const eqDef = S.equipment.find(e => e.key === load.equipment) || S.equipment.find(e => e.key === 'flatbed');
    const flat = S.equipment.find(e => e.key === 'flatbed');
    // Hot Shot has no Truckstop rates on short hauls: use Flatbed under 250 miles
    let useEq = eqDef, switched = null;
    if (load.equipment === 'hotshot' && load.miles && load.miles < (S.quote.hotshotMinMiles || 250)) { useEq = flat; switched = `${eqDef.name} has no Truckstop rates under ${S.quote.hotshotMinMiles || 250} mi, so this is the Flatbed rate`; }
    if (!(await tsEquipment(f, useEq.ts))) return { ok: false, error: `Could not pick ${useEq.ts} on Truckstop` };
    const pickDate = () => tsDate(ed[0], load.pickupDate); // last: this is what switches Get Rate Insights on
    if (!(await pickDate())) return { ok: false, error: 'Could not set the pickup date on Truckstop' };
    let r = await tsRateInsights();
    if (!r.rates && useEq.key !== 'flatbed') { // nothing for this trailer: try Flatbed automatically
      if (await tsEquipment(f, flat.ts)) { await pickDate(); r = await tsRateInsights(r.text); if (r.rates) switched = `No Truckstop rate for ${useEq.name} on this lane, so this is the Flatbed rate`; }
    }
    if (!r.rates) return { ok: false, error: r.error === 'disabled' ? 'Truckstop kept Get Rate Insights turned off (a field was not accepted)' : 'Truckstop returned no rate for this lane' };
    const dist = cyIn(f, 'bin-load.distance')[0]; const dv = dist && innerIn(dist) && Number((innerIn(dist).value || '').replace(/[^\d.]/g, ''));
    if (dv) r.rates.miles = dv;
    if (switched) r.rates.switched = switched;
    return { ok: true, rates: r.rates };
  }

  const REQUIRED = {
    truckstop: ['Origin', 'Early Pick-Up Date', 'Destination', 'Equipment', 'Weight', 'Length'],
    dat: ['Origin', 'Destination', 'Pickup Earliest', 'Equipment Type', 'Length', 'Weight']
  };
  function requiredMissed(site, load, missed) {
    const optNames = [].concat(...load.options.map(k => { const o = STORE.settings.options.find(x => x.key === k) || {}; return (site === 'dat' ? o.dat : o.ts) || []; }));
    return missed.filter(m => REQUIRED[site].includes(m) || optNames.includes(m));
  }
  // click Post and wait for the board to confirm
  async function postAndConfirm(btn, formGone) {
    const inner = deepAll(sr(btn), 'button')[0] || btn;
    realClick(inner);
    const ok = await waitFor(() => formGone() || /posted successfully|successfully posted|load posted|shipment (has been )?posted|success/i.test(document.body.innerText || document.body.textContent || ''), 15000, 300);
    return !!ok;
  }

  async function tsFillPost(load, f) {
    const S = STORE.settings, missed = []; let filled = 0, total = 0;
    const step = async (name, fn) => { total++; let ok = false; try { ok = await fn(); } catch (e) { ok = false; } if (ok) filled++; else missed.push(name); };
    const stops = cyIn(f, 'bin-load.stops')[0];
    const addr = cyIn(stops, 'location.address'), ed = cyIn(stops, 'location.early-date'), et = cyIn(stops, 'location.early-time'), ld = cyIn(stops, 'location.late-date'), lt = cyIn(stops, 'location.late-time');
    await step('Origin', () => tsCity(addr[0], load.origin));
    await step('Destination', () => tsCity(addr[1], load.dest));
    const eq0 = S.equipment.find(e => e.key === load.equipment);
    if (eq0) await step('Equipment', () => tsEquipment(f, eq0.ts));
    await step('Early Pick-Up Date', () => tsDate(ed[0], load.pickupDate));
    if (load.ts.pickupStart) await step('Early Pick-Up Time', () => tsTime(et[0], load.ts.pickupStart));
    if (ld[0]) await step('Late Pick-Up Date', () => tsDate(ld[0], load.pickupDate));
    if (load.ts.pickupEnd && lt[0]) await step('Late Pick-Up Time', () => tsTime(lt[0], load.ts.pickupEnd));
    if (ed[1]) await step('Early Drop-Off Date', () => tsDate(ed[1], load.deliveryDate));
    if (load.ts.dropStart && et[1]) await step('Early Drop-Off Time', () => tsTime(et[1], load.ts.dropStart));
    if (ld[1]) await step('Late Drop-Off Date', () => tsDate(ld[1], load.deliveryDate));
    if (load.ts.dropEnd && lt[1]) await step('Late Drop-Off Time', () => tsTime(lt[1], load.ts.dropEnd));
    if (load.rate) await step('All-in Rate', () => tsText(cyIn(f, 'bin-load.rate')[0], load.rate));
    if (load.weight) await step('Weight', () => tsText(cyIn(f, 'bin-load.weight')[0], load.weight));
    if (load.length) await step('Length', () => tsText(cyIn(f, 'bin-load.length')[0], load.length));
    const tsOpts = [].concat(...load.options.map(k => (S.options.find(o => o.key === k) || {}).ts || []));
    for (const o of tsOpts) await step(o, () => tsPick(cyIn(f, 'bin-load.more-load-options')[0], o, best(o)).then(Boolean));
    if (load.special) await step('Special Information', () => tsText(cyIn(f, 'bin-load.special-info')[0], load.special));
    if (load.tsCommodity) await step('Commodity', () => tsPick(cyIn(f, 'bin-load.commodity')[0], load.tsCommodity, best(load.tsCommodity)).then(Boolean));
    return { filled, total, missed };
  }

  const onLoginPage = () => !!document.querySelector('input[type=password]') && !tsForm() && !document.querySelector('[formcontrolname="locationInput"]');
  async function fill(load, opts) {
    opts = opts || {};
    STORE = await SP.getAll();
    if (onLoginPage()) return { ok: false, error: 'login' };
    const S = STORE.settings, cfg = S.sites[SITE];
    if (SITE === 'dat' && !opts.only && opts.hidden) {
      const must = ['Origin', 'Destination', 'Pickup Earliest', 'Equipment Type', 'Length', 'Weight'].filter((n, i) => !([load.origin, load.dest, load.pickupDate, load.equipment, load.length, load.weight][i]));
      if (must.length) return { ok: true, posted: false, postError: 'Not posted, missing: ' + must.join(', '), filled: 0, total: 6, missed: must };
      try { return await datApiPost(load); } catch (e) { return { ok: false, error: e.code === 'stale' ? 'stale' : e.message }; }
    }
    if (SITE === 'truckstop' && !opts.only && opts.hidden) {
      const must = ['Origin', 'Destination', 'Early Pick-Up Date', 'Equipment', 'Weight', 'Length'].filter((n, i) => !([load.origin, load.dest, load.pickupDate, load.equipment, load.weight, load.length][i]));
      if (must.length) return { ok: true, posted: false, postError: 'Not posted, missing: ' + must.join(', '), filled: 0, total: 6, missed: must };
      const fresh = () => { const t = tsToken(); return t && t.exp > Date.now() + 5000 ? t : null; };
      await waitFor(fresh, 15000, 200);
      if (!fresh()) return { ok: false, error: onLoginPage() ? 'login' : 'stale' };
      try { const r = await tsApiPost(load); if (!r.ok && !r.error) r.error = 'Truckstop did not post it'; return r.ok ? r : Object.assign({ posted: false, postError: r.error }, r, { ok: r.error === 'stale' ? false : true }); }
      catch (e) { return { ok: false, error: e.code === 'token' ? 'stale' : e.message }; }
    }
    if (SITE === 'truckstop' && !opts.only) {
      // Truckstop's app can take a while to start in the background window: wait for it
      const f = await tsOpenForm();
      if (!f) return { ok: false, error: onLoginPage() ? 'login' : "Truckstop's Add Load Post form didn't open (the page may still be loading). Try again in a moment.", page: location.pathname + location.hash };
      {
        const r = await tsFillPost(load, f);
        let posted = false, postError = '';
        const must = requiredMissed('truckstop', load, r.missed);
        if ((cfg.autoPost || opts.hidden) && !must.length) {
          const b = deepAll(document, '[data-cy="standard-post.post-load"]')[0] || deepAll(document, 'ts-button, button').find(x => /^post load$/i.test((x.textContent || '').trim()));
          if (b) posted = await postAndConfirm(b, () => !tsForm()); else postError = 'Post Load button not found';
          if (b && !posted) postError = "Truckstop didn't confirm the post";
        } else if (must.length) postError = 'Not posted, missing: ' + must.join(', ');
        if (!opts.hidden) banner(r.missed, posted);
        return Object.assign({ ok: true, posted, postError }, r);
      }
    }
    let list = specs(SITE, load, S);
    if (opts.only) list = list.filter(f => opts.only.includes(f.id));
    const first = list[0];
    let ready = await waitFor(() => findField(first, new Set()), 5000, 250);
    if (!ready && cfg.preSteps && cfg.preSteps.length) { await runPreSteps(cfg.preSteps, cfg.preStepsAny); ready = await waitFor(() => findField(first, new Set()), 12000, 300); }
    if (!ready) return { ok: false, error: 'Post form not found — open the post page and use "Set this page as post page" in the extension', filled: 0, total: list.length, missed: [] };

    const used = new Set(), missed = [];
    let filled = 0;
    const total = list.filter(f => !f.optional || f.value).length;
    for (const f of list) {
      if (f.value === '' || f.value == null || (Array.isArray(f.value) && !f.value.length)) continue;
      const el = findField(f, used);
      if (!el) { if (!f.optional) missed.push(f.name); continue; }
      used.add(el);
      let ok = false;
      try {
        if (f.type === 'city') ok = await fillCity(el, f);
        else if (f.type === 'date') ok = await fillDate(el, f.value, f.id.toLowerCase().includes('drop') ? load.deliveryDate : load.pickupDate);
        else if (f.type === 'time') ok = await fillTime(el, f.value);
        else if (f.type === 'select') ok = await fillSelect(el, f.value);
        else if (f.type === 'combo') ok = await fillSelect(el, f.value, f.search);
        else if (f.type === 'multi') ok = await fillMulti(el, f.value);
        else if (f.type === 'check' || f.type === 'radio' || f.type === 'checkRe') ok = await setCheck(el, true);
        else { const i = innerInput(el); if (i.tagName === 'SELECT') ok = await fillSelect(i, f.value); else { await typeInto(i, i.tagName === 'TEXTAREA' ? f.value : String(f.value).replace(/\s*\n\s*/g, ' / ')); blur(i); ok = true; } }
      } catch (e) { ok = false; }
      if (ok) { filled++; mark(el, true); } else { if (!f.optional) missed.push(f.name); mark(el, false); }
      await sleep(90);
    }
    let posted = false, postError = "", postId = "";
    if (opts.noPost) return { ok: true, filled, total, missed, posted };
    const must = requiredMissed(SITE, load, missed);
    if (opts.hidden ? !must.length : (cfg.autoPost && !missed.length)) {
      const btn = findPostButton(cfg);
      if (btn) {
        const start = location.href;
        posted = await postAndConfirm(btn, () => location.href !== start || !findField(list[0], new Set()));
        if (!posted) postError = `${cfg.label} didn't confirm the post`;
        if (posted && SITE === 'dat') { // remember DAT's id for this post, so SPOTR can take it down or update it later
          try { await sleep(1500); const hit = (await datFindMine({ o: load.origin, d: load.dest, at: new Date().toISOString() }))[0]; if (hit) postId = hit.postingId; } catch (e) { /* found later by lane */ }
        }
      } else postError = 'Post button not found';
    } else if (opts.hidden && must.length) postError = 'Not posted, missing: ' + must.join(', ');
    if (!opts.hidden) banner(missed, posted);
    return { ok: true, filled, total, missed, posted, postError, postId };
  }

  function findPostButton(cfg) {
    const taught = (STORE.settings.selectors[SITE] || {}).postButton;
    if (taught) { const b = document.querySelector(taught); if (b && visible(b)) return b; }
    const names = (cfg.postButtons || ['Post']).map(norm);
    const btns = [...document.querySelectorAll('button, [role=button], input[type=submit]')].filter(b => visible(b) && !b.disabled);
    for (const n of names) { const b = btns.find(x => norm(x.textContent || x.value) === n); if (b) return b; }
    return null;
  }
  function mark(el, ok) { try { el.style.outline = ok ? '2px solid #22a06b' : '2px solid #e5484d'; setTimeout(() => { el.style.outline = ''; }, 6000); } catch (e) { /* */ } }
  function banner(missed, posted) {
    let b = document.getElementById('fide-sp-banner');
    if (!b) { b = document.createElement('div'); b.id = 'fide-sp-banner'; document.body.appendChild(b); }
    b.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;padding:10px 14px;border-radius:8px;font:600 13px Segoe UI,Arial;color:#fff;box-shadow:0 4px 18px rgba(0,0,0,.25);max-width:360px;background:' + (missed.length ? '#b42318' : '#1a7f37');
    b.textContent = missed.length ? `SPOTR: check ${missed.join(', ')} (red outline), then click Post.` : posted ? 'SPOTR: posted ✔' : 'SPOTR: all fields filled — review and click Post.';
    setTimeout(() => b.remove(), 12000);
  }

  // ---------- Teach mode ----------
  function selectorFor(el) {
    if (el.id && !/\d{3,}|[:.]/.test(el.id)) return '#' + CSS.escape(el.id);
    for (const a of ['formcontrolname', 'name', 'data-testid', 'data-test', 'data-qa', 'aria-label', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v) { const s = `${el.tagName.toLowerCase()}[${a}="${CSS.escape(v)}"]`; if (document.querySelectorAll(s).length === 1) return s; }
    }
    const path = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id && !/\d{3,}|[:.]/.test(n.id)) { path.unshift('#' + CSS.escape(n.id)); break; }
      const sib = [...n.parentElement.children].filter(c => c.tagName === n.tagName);
      if (sib.length > 1) s += `:nth-of-type(${sib.indexOf(n) + 1})`;
      path.unshift(s);
    }
    return path.join(' > ');
  }
  async function teach() {
    STORE = await SP.getAll();
    const demo = { origin: { city: 'X', state: 'OH' }, dest: { city: 'Y', state: 'AR' }, pickupDate: '2026-01-01', deliveryDate: '2026-01-02', equipment: 'flatbed', length: 48, weight: 1, rate: 1, options: ['tarps'], ts: STORE.settings.ts, dat: Object.assign({ comments: 'x' }, STORE.settings.dat), special: 'x', tsCommodity: 'x', datCommodity: 'x' };
    const list = specs(SITE, demo, STORE.settings).map(f => ({ id: f.id, name: f.name })).concat([{ id: 'postButton', name: 'Post button' }])
      .concat(SITE === 'truckstop' ? [{ id: 'rateButton', name: 'Get Rate Insights button' }, { id: 'ratePanel', name: 'Rate Insights box' }] : [{ id: 'ratePanel', name: 'Market Rates box' }]);
    const sel = STORE.settings.selectors[SITE] = STORE.settings.selectors[SITE] || {};
    let host = document.querySelector('fide-teach'); if (host) host.remove();
    host = document.createElement('fide-teach'); document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    let picking = null;
    const draw = () => {
      root.innerHTML = `<style>
        .p{position:fixed;top:10px;right:10px;z-index:2147483647;background:#fff;border:2px solid #ff5e14;border-radius:10px;width:300px;max-height:85vh;overflow:auto;font:13px Segoe UI,Arial;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.3)}
        .h{background:#ff5e14;color:#fff;padding:8px 10px;font-weight:700;display:flex;justify-content:space-between}
        .r{display:flex;justify-content:space-between;align-items:center;padding:5px 10px;border-bottom:1px solid #eee}
        .r.on{background:#fff1e6}
        button{font:600 11px Segoe UI,Arial;border:1px solid #ff5e14;background:#fff;color:#ff5e14;border-radius:5px;padding:2px 7px;cursor:pointer}
        .ok{color:#1a7f37;font-weight:700}.tip{padding:8px 10px;color:#444;font-size:12px}
      </style><div class="p"><div class="h">Teach ${SITE === 'dat' ? 'DAT One' : 'Truckstop'} fields <button data-close style="background:#fff">Done</button></div>
      <div class="tip">${picking ? `<b>Now click the "${picking.name}" box on the page.</b>` : 'Only needed if a field gets missed. Click "Set", then click that box on the form.'}</div>
      ${list.map(f => `<div class="r ${picking && picking.id === f.id ? 'on' : ''}"><span>${sel[f.id] ? '<span class="ok">✔</span> ' : ''}${F.esc(f.name)}</span><span><button data-set="${f.id}">Set</button>${sel[f.id] ? ` <button data-clear="${f.id}">Clear</button>` : ''}</span></div>`).join('')}</div>`;
      root.querySelector('[data-close]').onclick = () => { host.remove(); document.removeEventListener('click', onPick, true); };
      root.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { picking = list.find(f => f.id === b.dataset.set); draw(); });
      root.querySelectorAll('[data-clear]').forEach(b => b.onclick = async () => { delete sel[b.dataset.clear]; await save(); draw(); });
    };
    const save = async () => { const st = await SP.getAll(); st.settings.selectors[SITE] = sel; await SP.save({ settings: st.settings }); };
    const onPick = async e => {
      if (!picking || e.composedPath().includes(host)) return;
      e.preventDefault(); e.stopPropagation();
      let el = e.target;
      if (picking.id === 'postButton' || picking.id === 'rateButton') el = el.closest('button, [role=button], input[type=submit]') || el;
      else if (picking.id === 'ratePanel') el = el;
      else el = el.closest(INPUT_SEL) || el.querySelector && el.querySelector(INPUT_SEL) || el.closest('mat-form-field, [class*=field], [class*=select]') || el;
      sel[picking.id] = selectorFor(el);
      mark(el, true);
      picking = null; await save(); draw();
    };
    document.addEventListener('click', onPick, true);
    draw();
  }

  // ---------- Rate lookup for quoting (fills the lane only — never posts) ----------
  const QUOTE_FIELDS = { truckstop: ['origin', 'pickupDate', 'dest', 'equipment', 'mode'], dat: ['origin', 'dest', 'pickupEarliest', 'pickupLatest', 'full', 'equipment', 'length', 'weight'] };
  const money = s => Number(String(s).replace(/[$,\s]/g, ''));
  function rateBox() {
    const sel = (STORE.settings.selectors[SITE] || {}).ratePanel;
    if (sel) { const el = document.querySelector(sel); if (el) return el; }
    const head = SITE === 'dat' ? /^(market rates|spot rate)$/i : /^rate insights$/i;
    const h = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,span,div,p,strong,label')].find(e => e.children.length <= 2 && head.test((e.textContent || '').trim()) && visible(e));
    if (!h) return null;
    let box = h;
    for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if (/\$\s?\d/.test(box.innerText || '') && (box.innerText || '').length > 40) break; }
    return box;
  }
  function parseRates(text) {
    const t = (text || '').replace(/\u00a0/g, ' ');
    const out = { raw: t.replace(/\s+/g, ' ').trim().slice(0, 400) };
    const amt = '\\$\\s?([\\d,]+(?:\\.\\d{2})?)';
    let m;
    if (SITE === 'dat') {
      m = t.match(new RegExp('SPOT RATE[\\s\\S]{0,80}?' + amt, 'i')); if (m) out.estimate = money(m[1]);
      m = t.match(/SPOT RATE[\s\S]{0,160}?\(\s*\$\s?([\d.]+)\s*\/\s*mi/i); if (m) out.perMile = Number(m[1]);
      m = t.match(/SPOT RATE[\s\S]{0,220}?Range:?\s*\$\s?([\d,]+)\s*[-–]\s*\$\s?([\d,]+)/i); if (m) { out.low = money(m[1]); out.high = money(m[2]); }
      m = t.match(new RegExp('CONTRACT RATE[\\s\\S]{0,80}?' + amt, 'i')); if (m) out.contract = money(m[1]);
    } else {
      const after = lbl => { const r = t.match(new RegExp(amt + '\\s*(?:\\n\\s*)?(?:' + lbl + ')', 'i')); return r ? money(r[1]) : null; };
      out.estimate = after('booked\\s*estimate|estimate|booked'); out.low = after('low'); out.high = after('high');
      if (out.estimate) { m = t.match(/\$\s?([\d.]+)\s*(?:\/\s*mi|per mile)/i); if (m) out.perMile = Number(m[1]); m = t.match(/(\d[\d,]{1,5})\s*mi\b/i); if (m) out.miles = money(m[1]); return out; }
      m = t.match(new RegExp('(?:estimate|market rate|avg|average|today)[^$\\n]{0,30}' + amt, 'i')); if (m) out.estimate = money(m[1]);
      m = t.match(/\$\s?([\d,]+)\s*[-–to]+\s*\$\s?([\d,]+)/i); if (m) { out.low = money(m[1]); out.high = money(m[2]); }
      m = t.match(/(?:low|min)[^$\n]{0,20}\$\s?([\d,]+)/i); if (m) out.low = money(m[1]);
      m = t.match(/(?:high|max)[^$\n]{0,20}\$\s?([\d,]+)/i); if (m) out.high = money(m[1]);
      m = t.match(/\$\s?([\d.]+)\s*(?:\/\s*mi|per mile|\/mile)/i); if (m) out.perMile = Number(m[1]);
      m = t.match(/(up|down|\+|-)\s?([\d.]+)\s?%/i); if (m) out.trend = (/down|-/.test(m[1]) ? '-' : '+') + m[2] + '%';
      if (!out.estimate) { // unlabeled: take the middle whole-dollar amount
        const all = [...t.matchAll(/\$\s?([\d,]{3,})(?!\.\d|\s*\/)/g)].map(x => money(x[1])).filter(v => v >= 100).sort((a, b) => a - b);
        if (all.length) out.estimate = all[Math.floor(all.length / 2)];
      }
    }
    m = t.match(/([\d,]{2,6})\s*mi\b/i); if (m) out.miles = money(m[1]);
    if (out.estimate && out.miles && !out.perMile) out.perMile = Math.round(out.estimate / out.miles * 100) / 100;
    return out;
  }
  async function getRates(load, opts) {
    const noForm = opts && opts.inUserTab; // never touch the form on a tab you're using
    if (onLoginPage()) return { ok: false, error: 'login' };
    if (SITE === 'truckstop') {
      STORE = STORE || await SP.getAll();
      // fastest + invisible: Truckstop's own rate API with the page's sign-in
      const fresh = () => { const t = tsToken(); return t && t.exp > Date.now() + 5000 ? t : null; };
      await waitFor(fresh, 10000, 200);
      try {
        const a = await tsApiQuote(load);
        if (a.ok || a.error !== 'token') return a;
      } catch (e) { if (e.code !== 'token' && !/Failed to fetch/i.test(e.message)) return { ok: false, error: e.message }; }
      if (!fresh()) return { ok: false, error: 'stale' }; // SPOTR reloads the page and asks again
      if (noForm) return { ok: false, error: 'Truckstop returned no rate for this lane' };
      const real = await waitFor(() => tsForm() || deepAll(document, 'ts-load-manager, fm-load-manage, ts-loads-bin-tab')[0], 10000, 250);
      if (real) return tsQuote(load);
    }
    if (SITE === 'dat') {
      STORE = STORE || await SP.getAll();
      try { const a = await datApiQuote(load); if (a.ok || !/stale/.test(a.error || '')) return a; } catch (e) { if (e.code === 'stale') return { ok: false, error: 'stale' }; if (noForm) return { ok: false, error: e.message }; }
      if (noForm) return { ok: false, error: 'stale' };
    }
    const r = await fill(load, { only: QUOTE_FIELDS[SITE], noPost: true });
    if (!r.ok) return r;
    let box;
    if (SITE === 'truckstop') {
      const taught = (STORE.settings.selectors.truckstop || {}).rateButton;
      const btn = await waitFor(() => (taught && document.querySelector(taught)) ||
        [...document.querySelectorAll('button,[role=button],a')].find(b => /get rate insights/i.test(b.textContent || '') && visible(b)), 6000);
      if (!btn) return { ok: false, error: 'Get Rate Insights button not found' };
      const before = (rateBox() || {}).innerText || '';
      realClick(btn);
      box = await waitFor(() => { const b = rateBox(); const tx = b && b.innerText || ''; return b && tx !== before && /\$\s?\d/.test(tx) ? b : null; }, 15000, 300);
      const tx = (rateBox() || document.body).innerText || '';
      if (!box) return { ok: false, error: /join over|subscribe|upgrade|free trial|learn more/i.test(tx) ? 'Rate Insights is not included on this Truckstop account' : 'No rate came back from Truckstop' };
    } else {
      box = await waitFor(() => { const b = rateBox(); return b && /SPOT RATE[\s\S]*\$\s?\d/i.test(b.innerText || '') ? b : null; }, 15000, 300);
      if (!box) return { ok: false, error: 'DAT market rates did not appear' };
    }
    await sleep(500);
    const rates = parseRates(rateBox().innerText);
    if (!rates.estimate) return { ok: false, error: 'Could not read the rate', raw: rates.raw };
    return { ok: true, rates };
  }

  // ---------- running inside SPOTR's hidden frame (quote job) ----------
  const inSpotrFrame = window.top !== window && location.ancestorOrigins && location.ancestorOrigins.length &&
    location.ancestorOrigins[0].indexOf('chrome-extension://') === 0;
  if (inSpotrFrame) {
    const parentOrigin = location.ancestorOrigins[0];
    window.addEventListener('message', async e => {
      if (e.source !== window.parent || !e.data || e.data.spotr !== 'job') return;
      let result;
      try {
        STORE = await SP.getAll();
        if (document.querySelector('input[type=password]') && !document.querySelector('[class*=rate]')) result = { ok: false, error: 'login' };
        else if (e.data.kind === 'post') result = await fill(e.data.load, { hidden: true });
        else if (e.data.kind === 'remove') result = await removeHere(e.data.match);
        else if (e.data.kind === 'rateview') result = await datRateView(e.data.load);
        else if (e.data.kind === 'token') result = await tokenHere();
        else result = await getRates(e.data.load);
      } catch (err) { result = { ok: false, error: err.message }; }
      if (result && e.data.kind === 'rate' && !(result.rates && result.rates.via === 'api')) result.reload = true; // a form was used: start clean next time
      window.parent.postMessage({ spotr: 'result', id: e.data.id, result }, parentOrigin);
    });
    const hello = () => window.parent.postMessage({ spotr: 'ready' }, parentOrigin);
    if (document.readyState === 'complete') setTimeout(hello, 800); else window.addEventListener('load', () => setTimeout(hello, 800));
    return; // the hidden frame only does quote jobs
  }
  if (window.top !== window) return; // ignore other frames inside the board's pages

  (async function learnPostPage() {
    for (let i = 0; i < 6; i++) {
      await new Promise(r => setTimeout(r, 5000));
      if (document.hidden) continue; // a board tab sitting in the background costs nothing
      try {
        STORE = await SP.getAll();
        const cfg = STORE.settings.sites[SITE];
        if (!cfg || cfg.urlLocked) return;
        const demo = { origin: { city: 'X', state: 'OH' }, dest: { city: 'Y', state: 'AR' }, pickupDate: '2026-01-01', deliveryDate: '2026-01-02', equipment: 'flatbed', length: 48, weight: 1, rate: 1, options: [], ts: STORE.settings.ts, dat: Object.assign({ comments: 'x' }, STORE.settings.dat), special: 'x', tsCommodity: 'x', datCommodity: 'x' };
        const f = specs(SITE, demo, STORE.settings)[0];
        if (findField(f, new Set())) {
          if (cfg.url !== location.href) { cfg.url = location.href; cfg.urlLearned = true; await SP.save({ settings: STORE.settings }); }
          return;
        }
      } catch (e) { return; }
    }
  })();

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg.type === 'RATE' && msg.site === SITE) { getRates(msg.load, msg.opts).then(respond, e => respond({ ok: false, error: e.message })); return true; }
    if (msg.type === 'TOKEN' && msg.site === SITE) { tokenHere().then(respond, e => respond({ ok: false, error: e.message })); return true; }
    if (msg.type === 'RATEVIEW' && SITE === 'dat') { datRateView(msg.load).then(respond, e => respond({ ok: false, error: e.message })); return true; }
    if (msg.type === 'REMOVE' && msg.site === SITE) { removeHere(msg.match).then(respond, e => respond({ ok: false, error: e.message })); return true; }
    if (msg.type === 'FILL' && msg.site === SITE) { fill(msg.load, msg.opts).then(respond, e => respond({ ok: false, error: e.message })); return true; }
    if (msg.type === 'TEACH') { teach(); respond({ ok: true }); }
    if (msg.type === 'PING') respond({ site: SITE });
  });
  window.__fideSpotPostFill = fill; // used by tests
})();
