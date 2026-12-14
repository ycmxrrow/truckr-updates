/* SPOTR (Fide Freight) — inbox watcher (Outlook on the web + Gmail).
   Every time an email opens, it is parsed; if it has lanes, a Spot Post bar appears above the message. */
(function () {
  'use strict';
  const isGmail = location.hostname === 'mail.google.com';
  const EMAIL_RE = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
  let store = null;
  // the Sprinter ✉ email (Outlook compose window SPOTR just opened): the message in Aptos 12, like Collin's own emails
  if (!isGmail && /\/mail\/deeplink\/compose/i.test(location.pathname)) {
    try { chrome.storage.local.get('sprintFont').then(({ sprintFont: sf }) => {
      if (!sf || Date.now() - sf.at > 90000) return;
      const FONT = 'font-family:Aptos,Aptos_EmbeddedFont,Aptos_MSFontService,Calibri,Helvetica,sans-serif;font-size:12pt;color:rgb(0,0,0)';
      let tries = 0;
      const tick = () => {
        if (++tries > 60) return;
        const ed = [...document.querySelectorAll('div[contenteditable="true"][role="textbox"], div[contenteditable="true"][aria-label*="essage body" i], div[contenteditable="true"][aria-label*="orps du message" i]')].find(e => /what you can do/i.test(e.innerText || ''));
        if (!ed) { setTimeout(tick, 500); return; }
        setTimeout(() => {
          if (ed.querySelector('[data-spotr-font]')) return;
          const w = document.createElement('div'); w.setAttribute('data-spotr-font', '1'); w.setAttribute('style', FONT);
          while (ed.firstChild) w.appendChild(ed.firstChild);
          w.querySelectorAll('div,p,span,font').forEach(n => { if (n.closest('#Signature, [id*="ignature"]')) return; n.style.fontFamily = ''; n.style.fontSize = ''; if (n.tagName === 'FONT') { n.removeAttribute('face'); n.removeAttribute('size'); } });
          ed.appendChild(w);
          ed.dispatchEvent(new InputEvent('input', { bubbles: true }));
          chrome.storage.local.remove('sprintFont');
        }, 900); // after Outlook adds the signature
      };
      tick();
    }).catch(() => {}); } catch (e) {}
  }
  // after an update, clear bars left by the previous version
  document.querySelectorAll('fide-spot-post').forEach(e => e.remove());
  const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };

  async function refreshStore() { store = await SP.getAll(); }
  let gen = 0; // bumps when customers/covered loads change so open emails re-check
  // only re-read when something SPOTR parses with changed (not history / quotes / logs), and at most every 1.5s
  let rsT = null;
  chrome.storage.onChanged.addListener(ch => {
    if (!(ch.profiles || ch.covered || ch.settings || ch.keywords || ch.fixes || ch.quadBook)) return;
    clearTimeout(rsT); rsT = setTimeout(async () => { await refreshStore(); if (ch.profiles || ch.covered || ch.settings || ch.fixes || ch.quadBook) { gen++; kick && kick(); } }, 1500);
  });

  const BODY_SEL = isGmail
    ? 'div.a3s'
    : 'div[aria-label="Message body"], div[aria-label="Message Body"], div[aria-label="Corps du message"], div[id^="UniqueMessageBody"]';
  function bodies() {
    const els = [...document.querySelectorAll(BODY_SEL)];
    // skip anything you're typing in (new email, reply, forward) and keep outermost bodies only
    const reading = els.filter(e => !e.isContentEditable && !e.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"], .editable'));
    const outer = reading.filter(e => !reading.some(o => o !== e && o.contains(e)));
    // speed: the message you're looking at first; messages far off screen (older ones in a long thread) wait until you scroll to them
    const vh = window.innerHeight || 900;
    const pos = outer.map(e => { const r = e.getBoundingClientRect(); return { e, top: r.top, bottom: r.bottom, seen: r.height > 0 && r.bottom > -vh && r.top < vh * 2 }; });
    // what's on screen right now goes first (top to bottom), then the ones just above / below it
    const onNow = p => p.bottom > 0 && p.top < vh;
    return pos.filter(p => p.seen).sort((a, b) => (onNow(b) - onNow(a)) || (Math.abs(a.top) - Math.abs(b.top))).map(p => p.e);
  }

  function senderFor(body) {
    const myDom = (store.settings.myDomain || '').toLowerCase();
    const external = e => e && (!myDom || !e.toLowerCase().endsWith('@' + myDom));
    let header = null, name = '';
    if (isGmail) {
      const msg = body.closest('.gs') || body.closest('.adn');
      const g = msg && msg.querySelector('.gD[email]');
      if (g) { header = g.getAttribute('email'); name = g.getAttribute('name') || g.textContent.trim(); }
    } else {
      // Outlook: the sender is the nearest address above this message that is NOT in its To/Cc lines
      const isRecipient = c => { let a = c; for (let k = 0; k < 5 && a; k++, a = a.parentElement) { const t = (a.textContent || '').trim(); if (t.length < 800 && /^(to|cc|bcc)\s*:/i.test(t)) return true; } return false; };
      const recips = [];
      let n = body, toRow = null;
      for (let i = 0; i < 14 && n && !header; i++) {
        n = n.parentElement;
        if (!n) break;
        const cands = [...n.querySelectorAll('[title*="@"], [aria-label*="@"], span, button, a')]
          // never an address written inside another message of the thread (your reply's signature above Daniel's email)
          .filter(c => !body.contains(c) && !c.closest(BODY_SEL) && (c.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)).reverse();
        for (const c of cands) {
          const tc = c.textContent || '';
          // "Schoen, Daniel J<DJSCHOEN@quad.com>" is split over child spans in a thread's older message header
          const t = (c.getAttribute('title') || '') + ' ' + (c.getAttribute('aria-label') || '') + ' ' + (!c.children.length || (tc.length < 120 && /<[^<>@\s]+@[^<>\s]+>/.test(tc)) ? tc : '');
          const m = t.match(EMAIL_RE);
          if (!m) continue;
          if (isRecipient(c)) { recips.push(m[0].toLowerCase()); continue; }
          header = m[0];
          const nm = (c.getAttribute('aria-label') || c.textContent || '').replace(/<.*?>|\[.*?\]/g, '').replace(EMAIL_RE, '').replace(/^(from|von|de)\s*:?/i, '').trim();
          name = nm.length < 60 ? nm : '';
          break;
        }
        if (!toRow) toRow = [...n.querySelectorAll('div, span')].filter(e => !body.contains(e) && /^to\s*:/i.test((e.textContent || '').trim()) && (e.textContent || '').length < 800 && (e.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)).pop() || null;
      }
      if (!header) {
        // Outlook showed only a display name ("Kelly Morrison"): take the name just above the To: line
        if (toRow) {
          const leaves = [...document.querySelectorAll('span, button, div, a')].filter(e => !e.children.length && (e.compareDocumentPosition(toRow) & Node.DOCUMENT_POSITION_FOLLOWING));
          const nm = leaves.reverse().map(e => (e.textContent || '').trim()).find(t => /^[A-Z][\w'.-]+(?:\s[A-Z][\w'.-]+){0,3}$/.test(t) && !/^(Reply|Forward|To|Cc|From|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/.test(t));
          if (nm) name = nm;
        }
        // no To: line either (Bcc'd lists): the first name-like text in this message's header
        if (!name) {
          const okName = t => /^[A-Z][\w'.-]+(?:\s[A-Z][\w'.-]+){1,3}$/.test(t) && !/^(Reply|Forward|To|Cc|From|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Reply all|Message body)\b/i.test(t);
          let a = body;
          for (let i = 0; i < 8 && a && !name; i++) {
            a = a.parentElement; if (!a) break;
            const leaf = [...a.querySelectorAll('span, div, a, button')].find(e => !e.children.length && !body.contains(e) && (e.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) && okName((e.textContent || '').trim()));
            if (leaf) name = leaf.textContent.trim();
          }
        }
        // company from the external recipients (they often send to their own team and Bcc brokers)
        const doms = recips.map(e => e.split('@')[1]).filter(d => d && d !== myDom && !/^(gmail|yahoo|outlook|hotmail|aol|icloud)\./.test(d));
        if (doms.length) return { email: '', name, domain: doms.sort((a, b) => doms.filter(x => x === b).length - doms.filter(x => x === a).length)[0] };
      }
    }
    // a forwarded email from a teammate: use the original sender inside the body
    if (!external(header)) {
      const fw = (body.innerText || '').match(/From:\s*([^\n<]*)<?\s*([\w.+'-]+@[\w-]+(?:\.[\w-]+)+)/i);
      if (fw && external(fw[2])) return { email: fw[2].toLowerCase(), name: fw[1].replace(/[",]/g, '').trim() };
    }
    return { email: (header || '').toLowerCase(), name: name.replace(/["]/g, '').trim() };
  }

  // ---- open Reply on this message and drop the quote at the top of the reply ----
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  function editors() {
    return [...document.querySelectorAll('[contenteditable="true"][aria-label*="essage body" i], [contenteditable="true"][aria-label*="essage Body"], div[contenteditable="true"][role="textbox"], div.editable[contenteditable="true"]')].filter(vis);
  }
  async function replyWith(body, text) {
    const before = new Set(editors());
    // Reply all (everyone on the customer's email stays on the quote); plain Reply only if Outlook shows no Reply all button
    const lab = b => (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('data-tooltip') || b.textContent || '').trim();
    const all = [...document.querySelectorAll('button, [role="button"], [role="menuitem"]')].filter(vis);
    const pick = re => { const btns = all.filter(b => re.test(lab(b))); if (!btns.length) return null;
      // the button that belongs to this message: nearest one above it, else the first one
      const above = btns.filter(b => b.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING);
      return above[above.length - 1] || btns[0]; };
    const btn = pick(/^reply[\s-]*all$/i) || pick(/^reply$/i);
    if (!btn) return false;
    btn.click();
    let ed = null;
    for (let i = 0; i < 40 && !ed; i++) { await sleep(150); ed = editors().find(e => !before.has(e)) || null; }
    if (!ed) return false;
    ed.focus();
    const sel = window.getSelection(), range = document.createRange();
    range.setStart(ed, 0); range.collapse(true); sel.removeAllRanges(); sel.addRange(range);
    // one line per row, no trailing blank row: Outlook's reply box already has the blank line before your signature
    const html = text.split('\n').map(l => '<div>' + (l ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;') : '<br>') + '</div>').join('');
    let ok = false;
    try { ok = document.execCommand('insertHTML', false, html); } catch (e) { ok = false; }
    if (!ok) { try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; } }
    return ok;
  }

  // when the message was sent, from the header Outlook shows above it ("Tue 11/3/2026 11:29 AM")
  const TIME_RE = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,?\s+(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})\s*([AP]M)\b/i;
  function mailTimeFor(body) {
    if (isGmail) return 0;
    const parse = v => { const m = String(v || '').match(TIME_RE); if (!m) return 0; const hh = Number(m[4]) % 12 + (/p/i.test(m[6]) ? 12 : 0); const d = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]), hh, Number(m[5])); return isNaN(d) ? 0 : d.getTime(); };
    const before = el => !!(el.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) && !el.contains(body) && !body.contains(el);
    let n = body;
    for (let i = 0; i < 10 && n; i++) {
      n = n.parentElement; if (!n) break;
      // Outlook's own sent-time element for this message (not the "You replied on …" banner)
      const els = [...n.querySelectorAll('[id$="_DATETIME"], [data-testid="SentReceivedSavedTime"]')].filter(before);
      if (els.length) { const t = parse(els[els.length - 1].textContent); if (t) return t; }
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let t, last = 0;
      while ((t = w.nextNode())) { if (body.contains(t)) break; const v = t.nodeValue || ''; if (/\byou\s+(?:replied|forwarded)\b/i.test(v)) continue; const x = parse(v); if (x) last = x; }
      if (last) return last;
    }
    return 0;
  }

  function subjectFor(body) {
    if (isGmail) { const h = document.querySelector('h2.hP'); return h ? h.textContent.trim() : ''; }
    { // the conversation's own subject line (new Outlook: <span id="CONV_…_SUBJECT" role="heading">), the nearest one above this email
      const subj = [...document.querySelectorAll('[id$="_SUBJECT"]')].filter(h => !body.contains(h) && (h.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) && (h.getAttribute('title') || h.textContent || '').trim()).pop();
      if (subj && (subj.textContent || '').trim()) return (subj.getAttribute('title') || subj.textContent).trim();
    }
    let n = body;
    for (let i = 0; i < 14 && n; i++) {
      n = n.parentElement; if (!n) break;
      const hs = [...n.querySelectorAll('[role="heading"], [id*="subject" i], [class*="subject" i]')]
        .filter(h => !body.contains(h) && (h.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) && (h.textContent || '').trim().length && (h.textContent || '').length < 200 && !/@/.test(h.textContent)
          && !/^\s*(?:(?:mon|tue|wed|thu|fri|sat|sun)\w*,?\s+)?\d{1,2}\/\d{1,2}\/\d{2,4}(?:\s+\d{1,2}:\d{2}\s*[ap]m)?\s*$/i.test(h.textContent)); // not the "Tue 11/17/2026 3:52 PM" sent time (the new Outlook marks it as a heading too)
      if (hs.length) return hs[hs.length - 1].textContent.trim();
    }
    return '';
  }

  const synced = new Set(), missed = new Set();
  const timeTries = new Map();
const picMem = new Map(); // key -> text ('' while reading)
async function pictureText(body, text, sender, force) {
  const prof = SP.findProfile(store, sender).profile;
  if (!force && (!prof || !prof.ocrImages)) return '';
  const all = [...body.querySelectorAll('img')];
  if (!all.length) return '';
  await Promise.all(all.filter(i => !i.complete).map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 6000); })));
  const imgs = all.filter(i => i.naturalWidth >= 500 && i.naturalHeight >= 120);
  if (!imgs.length) return '';
  const out = [];
  for (const img of imgs) {
    const key = 'p' + hash(text) + '|' + img.naturalWidth + 'x' + img.naturalHeight;
    if (picMem.has(key)) { out.push(await picMem.get(key)); continue; }
    const job = (async () => {
      let dataUrl = '';
      try { // the picture as Outlook already shows it
        const r = await fetch(img.currentSrc || img.src); if (r.ok) { const b = await r.blob(); dataUrl = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); }
      } catch (e) { /* not reachable from the page: SPOTR fetches it */ }
      if (!dataUrl) try { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); dataUrl = c.toDataURL('image/png'); } catch (e) { dataUrl = ''; }
      let r = null;
      try { r = await chrome.runtime.sendMessage({ type: 'OCR_IMG', key, dataUrl: dataUrl || undefined, url: dataUrl ? undefined : (img.currentSrc || img.src) }); } catch (e) { r = null; }
      return (r && r.ok && r.text) || '';
    })();
    picMem.set(key, job);
    out.push(await job);
  }
  return out.filter(Boolean).join('\n');
}
// ---------- a load list sent as a PDF attachment (NT Lifts' "Load List"): Outlook's own sign-in reads the attachment, SPOTR reads its table ----------
const pdfMem = new Map();
function outlookToken() { // the sign-in Outlook already keeps in this tab (Mail.Read for outlook.office.com)
  let best = null;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!/accesstoken/i.test(k)) continue;
    try { const j = JSON.parse(localStorage.getItem(k)); if (/^eyJ/.test(j.secret || '') && /https:\/\/outlook\.office\.com\/Mail\.Read/i.test(j.target || '') && Number(j.expiresOn) * 1000 > Date.now() + 60000 && (!best || Number(j.expiresOn) > best.exp)) best = { tok: j.secret, exp: Number(j.expiresOn) }; } catch (e) { /* not a token */ } } } catch (e) { /* no storage */ }
  return best && best.tok;
}
async function pdfText(body, text, sender, force) {
  const prof = SP.findProfile(store, sender).profile;
  if (!force && !(prof && prof.readPdf)) return '';
  // the email's own attachment chips ("Logistics Load List - 11-24-26.pdf Open 346 KB")
  let n = body, chips = [];
  for (let i = 0; i < 12 && n && !chips.length; i++) { n = n.parentElement; if (!n) break; chips = [...n.querySelectorAll('[role="option"][aria-label], [role="listitem"][aria-label]')].filter(e => /\.pdf\b/i.test(e.getAttribute('aria-label') || '')); }
  if (!chips.length) return '';
  const nm = x => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const names = chips.map(e => (e.getAttribute('aria-label') || '').match(/^(.*?\.pdf)\b/i)).filter(Boolean).map(m => nm(m[1]));
  const key = 'pdf|' + hash(text) + '|' + names.join('|');
  if (pdfMem.has(key)) return pdfMem.get(key);
  const job = (async () => {
    const tok = outlookToken(); if (!tok) return '';
    const H = { Authorization: 'Bearer ' + tok, Accept: 'application/json' }, API = 'https://outlook.office.com/api/v2.0/me/messages';
    const get = async u => { try { const r = await fetch(u, { headers: H }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    // which message this is: the id in the address bar, else the newest one with this subject from this sender
    let id = (decodeURIComponent(location.pathname + location.search).match(/\b(AAMk[A-Za-z0-9_+\/=-]{40,})/) || [])[1] || '';
    let atts = id ? await get(`${API}/${encodeURIComponent(id)}/attachments?$select=Name,ContentType,Size,IsInline`) : null;
    if (!atts || !(atts.value || []).some(a => names.includes(nm(a.Name)))) {
      // by subject first; a reply ("RE: New Tec Load List 11/24/26") has its own subject, so then the sender's recent emails with attachments
      const subj = (sender.subject || '').replace(/'/g, "''");
      const bySubj = subj ? await get(`${API}?$filter=${encodeURIComponent(`HasAttachments eq true and Subject eq '${subj}'`)}&$top=10&$select=Id,Subject,From,ReceivedDateTime`) : null;
      const since = new Date(Date.now() - 21 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
      const recent = await get(`${API}?$filter=${encodeURIComponent(`ReceivedDateTime ge ${since} and HasAttachments eq true`)}&$orderby=ReceivedDateTime desc&$top=60&$select=Id,Subject,From,ReceivedDateTime`);
      const fromThem = m => { const f = ((m.From || {}).EmailAddress || {}); return (!sender.email && !sender.name) || (sender.email && (f.Address || '').toLowerCase() === sender.email.toLowerCase()) || (sender.name && nm(f.Name) === nm(sender.name)); };
      const seenIds = new Set();
      const msgs = [...((bySubj && bySubj.value) || []), ...((recent && recent.value) || [])].filter(m => fromThem(m) && !seenIds.has(m.Id) && seenIds.add(m.Id))
        .sort((a, b) => String(b.ReceivedDateTime).localeCompare(String(a.ReceivedDateTime))).slice(0, 12);
      for (const m of msgs) { const a = await get(`${API}/${encodeURIComponent(m.Id)}/attachments?$select=Name,ContentType,Size,IsInline`); if (a && (a.value || []).some(x => names.includes(nm(x.Name)))) { id = m.Id; atts = a; break; } }
    }
    if (!atts) return '';
    const out = [];
    for (const a of (atts.value || []).filter(a => names.includes(nm(a.Name)) && (a.Size || 0) < 6e6).slice(0, 3)) {
      const full = await get(`${API}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(a.Id)}`);
      if (!full || !full.ContentBytes) continue;
      let r = null; try { r = await chrome.runtime.sendMessage({ type: 'PDF_TEXT', b64: full.ContentBytes }); } catch (e) { r = null; }
      if (r && r.ok && r.text) out.push(r.text);
    }
    return out.join('\n\n');
  })().catch(() => '');
  pdfMem.set(key, job);
  job.then(t => { if (!t) pdfMem.delete(key); }); // a miss (Outlook still loading, sign-in refreshing) is tried again next time, never remembered
  return job;
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }

  const perf = []; const P = (ev, x) => { perf.push(Object.assign({ t: Math.round(performance.now()), ev }, x || {})); if (perf.length > 120) perf.splice(0, perf.length - 120); };
  async function scan(again) {
    const T0 = performance.now(); P('scan', { again: !!again });
    if (!store) await refreshStore();
    const seen = [], notesNoRef = [], toSync = [], covWrites = [];
    let changed = false;
    for (const body of bodies()) {
      const existing = body.previousElementSibling && body.previousElementSibling.matches && body.previousElementSibling.matches('fide-spot-post') ? body.previousElementSibling : null;
      // cheap fingerprint first: skip messages that haven't changed since the last pass (no layout, no parsing)
      const tc = body.textContent || '';
      const quick = tc.length + '|' + tc.slice(0, 80) + '|' + tc.slice(-80);
      const st0 = bodyState.get(body);
      // Outlook can show the message before its From line: for the first 10 seconds an email with no bar is read again (cheap) until the sender shows up
      const young = st0 && !st0.hasBar && Date.now() - (st0.at || 0) < 10000;
      if (st0 && !young && st0.gen === gen && st0.quick === quick && (!st0.hasBar || (existing && existing.isConnected))) { if (existing && existing._loads) seen.push({ sender: st0.sender, loads: existing._loads }); continue; }
      const tb = performance.now();
      const text = body.innerText || '';
      if (text.length < 4) { bodyState.set(body, { at: (st0 && st0.at) || Date.now(), gen, quick, sender: {}, hasBar: false }); continue; }
      const h = hash(text);
      const sender = (st0 && st0.h === h && !young) ? st0.sender : fwdSender(Object.assign(senderFor(body), { subject: subjectFor(body) }), body);
      bodyState.set(body, { at: (st0 && st0.at) || Date.now(), gen, quick, h, sender, hasBar: !!existing });
      const myDom = (store.settings.myDomain || '').toLowerCase();
      if (sender.email && sender.name && !(st0 && st0.h === h)) SP.addContact(sender).catch(() => {}); // learn the customer's people by name
      if (myDom && sender.email && sender.email.endsWith('@' + myDom)) { if (existing) existing.remove(); continue; } // your own / internal emails
      // a message YOU sent (Outlook often shows only your name on it, and a "Sam Davis <…>" To line): your own signature ends its new part
      if (myDom && !sender.forwardedBy && (() => { const top = text.split(/\n\s*(?:From:\s|Sent:\s|-{2,}\s*Original Message|On .{4,80}wrote:)/i)[0]; return new RegExp('[\\w.+-]+@' + myDom.replace(/\./g, '\\.') + '\\b', 'i').test(top.slice(-900)); })()) { if (existing) existing.remove(); continue; }
      if (existing && existing.dataset.h === h) { if (existing._loads) seen.push({ sender, loads: existing._loads }); continue; }
      // a customer who pastes the load list as a picture (Quad): read the picture's text too
      const t1 = performance.now();
      const pic = await pictureText(body, text, sender);
      // Outlook loads a pasted picture lazily (a 1x1 stand-in first): read this email again as soon as the real picture shows up
      if (!body._picWatch && (SP.findProfile(store, sender).profile || {}).ocrImages) {
        const stand = [...body.querySelectorAll('img')].filter(i => !i.complete || i.naturalWidth <= 2);
        if (stand.length) { body._picWatch = true; stand.forEach(i => i.addEventListener('load', () => { if (i.naturalWidth >= 500) { bodyState.delete(body); kick(); } })); }
      }
      const pdf = await pdfText(body, text, sender); // a load list attached as a PDF (NT Lifts)
      // the attachment chip or Outlook's sign-in can show up a moment after the email: look again a few times
      if (!pdf && (SP.findProfile(store, sender).profile || {}).readPdf && (body._pdfTries || 0) < 6) { body._pdfTries = (body._pdfTries || 0) + 1; setTimeout(() => { bodyState.delete(body); kick(); }, 2500); }
      let loads = SP.parseEmail(text + (pic ? '\n\n[table]\n' + pic : '') + (pdf ? '\n\n[table]\n' + pdf : ''), sender, store);
      // a known customer's PDF quote / load list when the email itself has no loads ("Please find attached our current load list")
      if (!loads.length && !pdf && SP.findProfile(store, sender).profile && /\battach/i.test(text.slice(0, 1500))) {
        const pdf2 = await pdfText(body, text, sender, true);
        if (pdf2) loads = SP.parseEmail(text + '\n\n[table]\n' + pdf2, sender, store);
      }
      // a load list pasted as a picture by someone SPOTR doesn't know yet (CoWork reads pictures for everyone): only freight-looking emails, only when the text had no loads
      if (!loads.length && !pic && store.settings.readPictures && !SP.findProfile(store, sender).profile && /\b(?:loads?|quotes?|drops?|pick\s*-?\s*ups?|deliver(?:y|ies)?|rates?|lanes?|spot|trucks?)\b/i.test(text.slice(0, 1500))) {
        const pic2 = await pictureText(body, text, sender, true);
        if (pic2) loads = SP.parseEmail(text + '\n\n[table]\n' + pic2, sender, store);
      }
      // "Quad Spot Quote Loads" (Load Id / Trip Id list): no bar, SPOTR just remembers every load so Daniel's emails get all their stops
      // ...and they're spot postable right here (all stops), kept in sync with each newer list like Steve's
      if (loads.some(l => l.bookRow)) SP.rememberQuadBook(loads, mailTimeFor(body)).catch(() => {});
      const t2 = performance.now();
      const mt = mailTimeFor(body);
      if (loads.some(l => l.targetRate && !l.bookRow) && /@quad\.com$/i.test(sender.email || '')) SP.rememberQuadBook(loads, mt).catch(() => {}); // Daniel's prices, for his later lists without prices
      if (mt) loads.forEach(l => { l.mailAt = mt; }); // when this email was sent (keeps newer and older lists apart)
      if (mt) { // listed again in an email sent after it was covered -> available again
        const se = (sender.email || '').toLowerCase();
        const back = loads.filter(l => l.status === 'covered' && l.statusWhy === 'marked covered in a later email' && (() => {
          const c = store.covered[l.key] || (l.ref && store.covered[se + '|#' + l.ref]); const t = c && (c.mailAt || c.at); return !!t && mt > t + 60000; })());
        if (back.length) { back.forEach(l => { l.status = 'available'; l.statusWhy = 'listed again in a newer email'; delete l.postedAt; }); await SP.reopenCovered(back); await refreshStore(); }
      }
      // Steve's lists need the email's sent time to tell newer from older: if Outlook hasn't shown it yet, read this email again shortly
      const waitTime = !mt && loads.length && (SP.findProfile(store, sender).profile || {}).listReplaces && (timeTries.get(h) || 0) < 12;
      if (waitTime) { timeTries.set(h, (timeTries.get(h) || 0) + 1); setTimeout(() => { const e = body.parentElement && body.parentElement.querySelector('fide-spot-post'); if (e) e.dataset.h = ''; bodyState.delete(body); kick(); }, 1500); }
      if (!waitTime && !synced.has(h + '|' + (sender.email || sender.domain || '')) && (loads.length || SP.findProfile(store, sender).profile)) { synced.add(h + '|' + (sender.email || sender.domain || '')); toSync.push({ h, loads, mailAt: (loads[0] && loads[0].mailAt) || mailTimeFor(body), sender }); } // quote emails you also spot posted (Southshore, Brown Strauss…) stay in sync too
      if (!loads.length) {
        bodyState.set(body, { at: (st0 && st0.at) || Date.now(), gen, quick, h, sender, hasBar: false }); // remember it: don't re-read this email on every page change
        // a "Covered" message with no lanes in it (e.g. "194 covered" or just "Covered")
        const prof = SP.findProfile(store, sender).profile;
        const cn = prof ? SP.coverageNote(text, prof) : null; // only from customers who send you spot loads
        if (!cn) { if (prof && !prof.ignore && !prof.bid && !(SP.QUOTE_RESULT_RE && SP.QUOTE_RESULT_RE.test(text.slice(0, 600)))) if (!missed.has(h)) { missed.add(h); SP.noteMiss(sender, text).catch(() => {}); } if (existing) existing.remove(); continue; }
        if (existing) existing.remove(); // covered notes are remembered quietly, no bar
        if (cn.refs.length) { covWrites.push([sender, cn.refs, mailTimeFor(body)]); changed = true; } // saved after the bars are up
        else notesNoRef.push({ sender, text: cn.text || '' });
        continue;
      }
      if (loads.every(l => l.status === 'covered') && !loads.some(l => l.postedAt)) SP.rememberCovered(loads); // a covered email still gets a (quiet) bar saying what happened
      const host = existing || document.createElement('fide-spot-post');
      host.dataset.h = h;
      host.style.display = 'block';
      host._loads = loads;
      if (!existing) body.parentElement.insertBefore(host, body);
      SP.rememberCovered(loads);
      bodyState.set(body, { at: (st0 && st0.at) || Date.now(), gen, quick, h, sender, hasBar: true });
      seen.push({ sender, loads });
      SPUI.mount(host, { loads, sender, store, onReply: text => replyWith(body, text) });
      P('bar', { n: loads.length, read: Math.round(t1 - tb), parse: Math.round(t2 - t1), total: Math.round(performance.now() - tb), sinceScan: Math.round(performance.now() - T0) });
    }
    if (!again && bodies().some(b => { const x = bodyState.get(b); return x && !x.hasBar && x.h && Date.now() - (x.at || 0) < 10000; })) setTimeout(() => kick(), 700); // an email just opened with no bar yet: look again shortly (its From line may still be loading)
    for (const w of covWrites) await SP.rememberCoveredRefs(w[0], w[1], w[2]);
    // "Covered" with no load numbers covers that sender's loads in the same conversation
    for (const { sender: ns, text: nt } of notesNoRef) {
      const hit = [];
      const mine = [];
      seen.filter(x => x.sender.email && x.sender.email === ns.email).forEach(x => x.loads.forEach(l => mine.push(l)));
      // "Wichita got booked but thank you": only the load(s) going to the city it names, never his whole list
      const esc = x => String(x || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const named = l => [l.dest, ...((l.stops && l.stops.drops) || [])].some(p => p && p.city && new RegExp('\\b' + esc(p.city).replace(/\s+/g, '\\s+') + '\\b', 'i').test(nt));
      const pick = mine.filter(named);
      // no place named: "That one got booked" is ONE load (don't guess which); "All covered" / "these are booked" is all of them
      const said = (nt.split(/[.!?\n:;]+/).find(x => /\b(?:covered|booked|taken|gone|filled|cancel+ed|moved|dispatched)\b/i.test(x)) || '');
      const plural = /\b(?:all|both|these|those|everything|every\s+one|them|they|loads)\b/i.test(said);
      (pick.length ? pick : (mine.length === 1 || plural) ? mine : []).forEach(l => {
        if (l.status !== 'covered') { l.status = 'covered'; l.statusWhy = 'replied "Covered"'; hit.push(l); }
      });
      if (hit.length) { await SP.rememberCovered(hit); changed = true; }
    }
    // keep DAT + Truckstop in step: take down covered loads, update loads whose details changed
    if (toSync.length) (async () => {
      await new Promise(r => setTimeout(r, 400)); // let "covered" notes finish saving
      let any = false;
      for (const x of toSync) { try { const r = await chrome.runtime.sendMessage({ type: 'SYNC', emailH: x.h, loads: x.loads, mailAt: x.mailAt, sender: x.sender && { email: x.sender.email, name: x.sender.name } }); if (r && r.changed) any = true; } catch (e) { /* extension reloading */ } }
      if (any) { await refreshStore(); gen++; document.querySelectorAll('fide-spot-post').forEach(e => { if (e._loads) e.dataset.h = ''; }); scan(true); }
    })();
    if (changed && !again) {
      await refreshStore();
      gen++;
      document.querySelectorAll('fide-spot-post').forEach(e => { if (e._loads) e.dataset.h = ''; });
      await scan(true);
    }
  }

  // ---- "selected email" = the message open in the reading pane right now ----
  function readingPaneFallback() {
    return [...document.querySelectorAll('#ReadingPaneContainerId, [aria-label="Reading Pane"], [aria-label="Reading pane"], div[role="main"]')]
      .filter(e => e.offsetParent !== null && (e.innerText || '').length > 15);
  }
  // a forwarded load email ("Fw: Quad Spot Quote Loads" sent on by a coworker): file it under the customer who wrote it, not the person who forwarded it
  function fwdSender(sender, body) {
    if (!sender || !sender.email || !/^\s*(?:fw|fwd)\s*:/i.test(sender.subject || '')) return sender;
    const fwdDom = (sender.email.split('@')[1] || '').toLowerCase();
    const orig = SP.senderFromText((body && body.innerText) || '', fwdDom);
    if (!orig.email || orig.email.split('@')[1] === fwdDom) return sender;
    return Object.assign({}, sender, { email: orig.email, name: orig.name || orig.email, domain: orig.email.split('@')[1], forwardedBy: sender.email });
  }
  function onScreen(el) {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * (r.width > 0 ? 1 : 0);
  }
  async function getSelected() {
    if (!store) await refreshStore();
    let cands = bodies().filter(b => b.offsetParent !== null);
    if (!cands.length) cands = readingPaneFallback();
    const parsed = cands.map(body => {
      let sender = senderFor(body);
      if (!sender.email) sender = SP.senderFromText(body.innerText || '', store.settings.myDomain);
      sender = fwdSender(sender, body);
      return { body, sender, text: body.innerText || '', loads: SP.parseEmail(body.innerText || '', sender, store) };
    }).filter(x => x.loads.length);
    if (!parsed.length) return null;
    // most visible message wins (conversation view can show several)
    parsed.sort((a, b) => onScreen(b.body) - onScreen(a.body));
    return parsed[0];
  }

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg.type === 'GET_SELECTED') {
      getSelected().then(sel => respond(sel ? { sender: sel.sender, text: sel.text } : null));
      return true;
    }
    if (msg.type === 'SPOT_POST_SELECTED') {
      getSelected().then(async sel => {
        if (!sel) return respond({ ok: false, error: 'No lanes found in the open email' });
        await scan();
        const host = sel.body.previousElementSibling && sel.body.previousElementSibling.matches('fide-spot-post') ? sel.body.previousElementSibling : null;
        if (host) {
          host.scrollIntoView({ block: 'nearest' });
          const btn = host.shadowRoot.querySelector('[data-all]') || host.shadowRoot.querySelector('[data-post]');
          if (!btn) return respond({ ok: false, error: 'All loads in this email are covered' });
          btn.click();
          return respond({ ok: true });
        }
        respond({ ok: false, needsPopup: true });
      });
      return true;
    }
  });

  let t = null;
  const bodyState = new WeakMap();
  // Light-touch watching so Chrome stays fast. Outlook changes its page non-stop (timers, presence dots, the inbox list,
  // the reply box while you type). SPOTR only reacts quickly when an email's own text appears or changes; everything else
  // is looked at lazily (at most every 2s), typing in a reply is ignored, and nothing runs while the tab is in the background.
  const isMine = n => n && n.nodeName === 'FIDE-SPOT-POST';
  const obs = new MutationObserver(recs => {
    let any = false;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i], tg = r.target;
      if (isMine(tg) || tg.isContentEditable) continue; // SPOTR's own bar, or you typing
      const a = r.addedNodes;
      if (a.length === 1 && isMine(a[0])) continue;
      for (let j = 0; j < a.length; j++) { // a message opened / loaded: read it right away
        const n = a[j];
        if (n.nodeType === 1 && !n.isContentEditable && (n.matches(BODY_SEL) || (n.firstElementChild && n.querySelector(BODY_SEL)))) { kick(true); return; }
      }
      if (a.length && tg.nodeType === 1 && tg.closest(BODY_SEL)) { kick(true); return; } // an open email's text filled in
      if (a.length || r.removedNodes.length) any = true;
    }
    if (any) lazyKick();
  });
  let lazyT = null;
  const lazyKick = () => { if (!lazyT) lazyT = setTimeout(() => { lazyT = null; kick(); }, 2000); };
  let busy = false, firstKick = 0, runAgain = false;
  const run = async () => {
    P('run', { busy }); diagOn();
    firstKick = 0;
    if (document.hidden) { pendingWhileHidden = true; return; }
    if (busy) { runAgain = true; return; } // read again the moment this pass ends
    busy = true; const s0 = performance.now(); try { await scan(); } catch (e) { P("err", { m: String(e && e.message).slice(0, 80) }); } busy = false; P("done", { ms: Math.round(performance.now() - s0) });
    if (runAgain) { runAgain = false; run(); }
  };
  let pendingWhileHidden = false;
  // older messages in a long thread get read once you stop scrolling to them (not on every scroll frame)
  let scrollT = null;
  document.addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(() => {
    const els = document.querySelectorAll(BODY_SEL); for (let i = 0; i < els.length; i++) if (!bodyState.has(els[i]) && !els[i].isContentEditable) { kick(); return; } }, 250); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && pendingWhileHidden) { pendingWhileHidden = false; kick(); } });
  // fast = an email just opened / its text just arrived: read it on the next frame (~16ms).
  // Otherwise wait for Outlook to settle a moment (0.1s), and never put off a due read for more than 0.3s.
  const kick = fast => {
    if (!alive()) { obs.disconnect(); return; }
    const now = Date.now();
    if (!firstKick) firstKick = now;
    const age = now - firstKick;
    if (t && (age > 300 || (fast && age > 50))) return; // already due very soon: keep it
    clearTimeout(t);
    const wait = fast ? 16 : age > 300 ? 0 : 100;
    t = setTimeout(() => { t = null; run(); }, wait);
  };
  obs.observe(document.documentElement, { childList: true, subtree: true });
  refreshStore().then(kick);
  // support: add #spotr-diag to the Outlook address to see SPOTR's recent activity (read-only)
  const diagDump = async () => { if (!/spotr-diag/.test(location.href)) return; const d = await chrome.storage.local.get(['diag', 'lastList', 'lastMail', 'autoTried']); const st = await SP.getAll();
    document.documentElement.dataset.spotrDiag = JSON.stringify({ v: chrome.runtime.getManifest().version, perf: perf.slice(-60), diag: (d.diag || []).slice(0, 80), lastList: d.lastList, lastMail: d.lastMail, autoTried: d.autoTried,
      history: (st.history || []).slice(0, 40).map(h => ({ at: h.at, ref: h.ref, lane: h.lane, rate: h.rate, mailAt: h.mailAt, sites: (h.sites || []).map(x => x.site + (x.posted ? '+' : '-')).join(''), removed: h.removed && h.removed.why, replaced: !!h.replaced, twin: !!h.twin })),
      covered: Object.fromEntries(Object.entries(st.covered || {}).filter(([k]) => /premiumsteel/.test(k))),
      ignored: Object.values(st.profiles || {}).filter(p => p && (p.ignore || p.quoteOnly === false)).map(p => [p.email, !!p.ignore]),
      open: (() => { try { const b = bodies()[0]; if (!b) return null; const sd = fwdSender(Object.assign(senderFor(b), { subject: subjectFor(b) }), b); const pr = SP.findProfile(st, sd); const L = SP.parseEmail(b.innerText || '', sd, st);
        return { sender: sd, prof: pr.profile ? { email: pr.profile.email, match: pr.match, ignore: !!pr.profile.ignore, keys: Object.keys(pr.profile) } : null, loads: L.length }; } catch (e) { return { err: String(e && e.message) }; } })() }); };
  let diagT = null; const diagOn = () => { if (/spotr-diag/.test(location.href) && !diagT) diagT = setInterval(() => diagDump().catch(() => {}), 3000); };
  window.addEventListener('hashchange', diagOn); diagOn();
})();
