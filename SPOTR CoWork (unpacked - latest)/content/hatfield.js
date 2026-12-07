/* SPOTR (Fide Freight) — Modine spot quote bids on Hatfield & Associates' TMS (tms.hatfieldandassociates.com/public/spot-quote-response/…).
   Reads the load on the page, gets DAT RateView, and fills the bid form: responder details + Base Freight (DAT linehaul + margin) + FSC (DAT fuel).
   It never presses Submit Bid — you review the numbers and submit. */
(function () {
  'use strict';
  if (window.__spotrHA) return; window.__spotrHA = 1;
  if (!/\/public\/spot-quote-response\//i.test(location.pathname)) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const money = n => '$' + Math.round(n).toLocaleString('en-US');
  const STATES = Object.assign({}, SP.STATE_NAMES, { 'district of columbia': 'DC' });

  // "SEALY TEXAS 77474 UNITED STATES" -> { city: 'Sealy', state: 'TX', zip: '77474' }
  function place(block) {
    const lines = String(block || '').split('\n').map(x => x.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i].replace(/\s+UNITED STATES\s*$/i, '').replace(/\s+USA?\s*$/i, '');
      const names = Object.keys(STATES).sort((a, b) => b.length - a.length);
      for (const n of names) {
        const m = l.match(new RegExp('^(.+?),?\\s+' + n.replace(/ /g, '\\s+') + '\\s+(\\d{5})(?:-\\d{4})?$', 'i'));
        if (m) return { city: m[1].toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()), state: STATES[n], zip: m[2] };
      }
      const m2 = l.match(/^(.+?),?\s+([A-Z]{2})\s+(\d{5})(?:-\d{4})?$/);
      if (m2 && Object.values(STATES).includes(m2[2])) return { city: m2[1].toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()), state: m2[2], zip: m2[3] };
    }
    return null;
  }
  const iso = mdy => { const m = String(mdy || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
  function field(text, label) { // value after "Label:" up to the next "Label:" line
    const re = new RegExp(label + ':\\s*([\\s\\S]*?)(?=\\n\\s*[A-Z][A-Za-z#() ./-]{2,40}:\\s|\\n\\s*\\n\\s*[A-Z][A-Za-z ]{2,30}:|$)', 'i');
    const m = text.match(re); return m ? m[1].trim() : '';
  }
  function readLoad() {
    const t = (document.body.innerText || '').replace(/\r/g, '').replace(/\t/g, '\n');
    const o = place(field(t, 'Ship From')), d = place(field(t, 'Ship To'));
    if (!o || !d) return null;
    const win = field(t, 'Pick-up Window'), del = field(t, 'Requested Delivery Date'), com = field(t, 'Comments');
    const w = Number(((t.match(/Total Weight:\s*([\d,]+)/i) || [])[1] || '').replace(/,/g, '')) || null;
    const eqText = [com, field(t, 'Equipment Type'), field(t, 'Target Carrier Type')].join(' ');
    const equipment = /reefer|refrig/i.test(eqText) ? 'reefer' : /flat|step\s*deck|rgn|conestoga/i.test(eqText) ? 'flatbed' : 'van';
    return { origin: o, dest: d, pickupDate: iso(win), deliveryDate: iso(del), weight: w, equipment, length: 53, ref: ((t.match(/Spot Quote Request \((SQ-\d+)\)/i) || [])[1] || ''),
      sender: { email: 'tms@hatfieldandassociates.com', name: 'Modine' } };
  }
  // the bid form's inputs, by the label next to them
  function inputs() {
    const out = {};
    document.querySelectorAll('input').forEach(e => {
      let n = e, lab = '';
      for (let k = 0; k < 5 && n && !lab; k++) { n = n.parentElement; const t = (n && n.innerText || '').trim(); if (t && t.length < 80) lab = t; }
      lab = lab.replace(/[*:\s]+/g, ' ').trim().toLowerCase();
      if (/responder name/.test(lab)) out.name = e; else if (/responder phone/.test(lab)) out.phone = e;
      else if (/responder quote/.test(lab)) out.quoteNo = e; else if (/base freight/.test(lab)) out.base = e;
      else if (/fsc/.test(lab)) out.fsc = e; else if (/other charge/.test(lab)) out.other = e;
      else if (/responder email/.test(lab) || (e.maxLength === 200 && !out.email)) out.email = e;
    });
    return out;
  }
  function set(el, v) { // Angular listens for input + blur
    if (!el || v == null) return;
    el.focus(); el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true }));
  }
  // small SPOTR panel at the top of the page
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;right:14px;top:70px;z-index:2147483000;width:340px';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host{all:initial} *{box-sizing:border-box;font-family:Segoe UI,system-ui,Arial,sans-serif}
    .p{background:#1f1f1e;color:#f3f1ec;border:1px solid #3b3a37;border-left:4px solid #ff5e14;border-radius:10px;padding:10px 12px;font-size:12.5px;box-shadow:0 8px 28px rgba(0,0,0,.35)}
    b.br{font-weight:800;letter-spacing:.4px}b.br i{font-style:normal;color:#ff5e14}.m{color:#a9a69e}.row{display:flex;justify-content:space-between;margin:3px 0}
    .tot{font-size:15px;font-weight:700;color:#ff8a4c}.bad{color:#ff6b6b}.ok{color:#4ac26b}
    button{cursor:pointer;border-radius:8px;border:1px solid #ff5e14;background:#ff5e14;color:#fff;font-weight:600;font-size:12px;padding:5px 10px;margin-top:6px}
    button.g{background:transparent;color:#ff8a4c}</style>
    <div class="p"><div><b class="br">SPOT<i>R</i></b> <span class="m">Modine bid</span></div><div id="body" class="m">Reading the load…</div></div>`;
  document.documentElement.appendChild(host);
  const body = root.getElementById('body');

  let load = null, rate = null, prof = null, stSettings = null;
  async function getRate() {
    body.innerHTML = `<div>${load.origin.city}, ${load.origin.state} → ${load.dest.city}, ${load.dest.state} · ${load.equipment === 'van' ? "53' Dry Van" : load.equipment}${load.weight ? ' · ' + load.weight.toLocaleString() + ' lbs' : ''}</div><div class="m">Getting rates…</div>`;
    let r; try { r = await chrome.runtime.sendMessage({ type: 'RATEVIEW', load }); } catch (e) { r = { ok: false, error: e.message }; }
    if (!r || !r.ok || !r.rv) { body.innerHTML += `<div class="bad">${(r && r.error) || 'DAT RateView had no rate for this lane'}. Enter Base Freight and FSC yourself.</div>`; return null; }
    const rv = r.rv, pick = (rv.areas[rv.bestArea] || {})[rv.bestTime] || rv.best || Object.values(Object.values(rv.areas)[0] || {})[0];
    if (!pick || !pick.miles) { body.innerHTML += `<div class="bad">DAT RateView had no rate for this lane.</div>`; return null; }
    const pct = prof && prof.bid && prof.bid.marginPct != null ? Number(prof.bid.marginPct) : 12;
    const line = pick.avg * pick.miles, fuel = (pick.fuel || 0) * pick.miles;
    return { line, fuel, miles: pick.miles, pct, base: Math.round(line / (1 - pct / 100) / 5) * 5, fsc: Math.round(fuel), area: rv.bestArea, time: rv.bestTime };
  }
  function show() {
    if (!rate) return;
    body.innerHTML = `<div>${load.origin.city}, ${load.origin.state} → ${load.dest.city}, ${load.dest.state} · ${rate.miles.toLocaleString()} mi</div>
      <div class="row"><span class="m">DAT linehaul (carrier)</span><span>${money(rate.line)}</span></div>
      <div class="row"><span class="m">Base Freight (+${rate.pct}% margin)</span><span>${money(rate.base)}</span></div>
      <div class="row"><span class="m">FSC (DAT fuel)</span><span>${money(rate.fsc)}</span></div>
      <div class="row"><span>Bid total</span><span class="tot">${money(rate.base + rate.fsc)}</span></div>
      <div class="m" id="st"></div><button id="fill">Fill the bid again</button>`;
    root.getElementById('fill').onclick = () => fill(true);
  }
  function fill(force) {
    const f = inputs(); const b = (prof && prof.bid) || {};
    if (!f.name) return false;
    const empty = el => el && (!el.value || el.value === '0' || force);
    const me = (stSettings && stSettings.me) || {}; // your name / phone / email from SPOTR's Settings (CoWork: whoever uses it)
    if (empty(f.name)) set(f.name, b.name || (me.name || '').split(' ')[0]); if (empty(f.phone)) set(f.phone, b.phone || me.phone || '');
    if (empty(f.email)) set(f.email, b.email || me.email || ''); if (empty(f.quoteNo)) set(f.quoteNo, b.quoteNo || '1');
    if (rate) { if (empty(f.base)) set(f.base, rate.base); if (empty(f.fsc)) set(f.fsc, rate.fsc); }
    const st = root.getElementById('st'); if (st) st.innerHTML = '<span class="ok">Filled. Check it, then click Submit Bid.</span>';
    return true;
  }
  (async () => {
    for (let i = 0; i < 40 && !load; i++) { load = readLoad(); if (!load) await sleep(500); }
    if (!load) { body.textContent = "Couldn't read the pickup / delivery from this page."; return; }
    try { const st = await SP.getAll(); stSettings = st.settings; prof = SP.findProfile(st, load.sender).profile; } catch (e) { prof = null; }
    // open the bid form (only shows it; nothing is sent)
    const open = [...document.querySelectorAll('button')].find(b => /enter a bid/i.test(b.textContent || ''));
    if (open && !inputs().name) open.click();
    rate = await getRate(); show();
    for (let i = 0; i < 30 && !fill(false); i++) await sleep(500);
    let filledOnce = !!inputs().name && !!inputs().name.value;
    const mo = new MutationObserver(() => { if (filledOnce || !inputs().name) return; filledOnce = fill(false); if (filledOnce) mo.disconnect(); }); // the form appears later: fill it once
    if (!filledOnce) mo.observe(document.body, { childList: true, subtree: true });
  })();
})();
