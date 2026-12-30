/* TRUCKR Pro: Outlook on the web. When a carrier's first email about one of your posted loads is open, a bar goes above it.
   This file watches Outlook, reads the open email, asks TR.gate whether it is a carrier's first email about a post, and types the reply.
   The bar itself is drawn by content/bar.js (TRBAR.mount). Nothing is ever sent from here: you press Send in Outlook. */
(function () {
  'use strict';
  if (window.__truckrOutlook) { try { window.__truckrOutlook.stop(); } catch (e) { /* old copy */ } }
  document.querySelectorAll('truckr-bar').forEach(e => e.remove());
  const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  const EMAIL_RE = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
  const BODY_SEL = 'div[aria-label="Message body"], div[aria-label="Message Body"], div[id^="UniqueMessageBody"]';
  const OURS = /@(?:[\w-]+\.)*fidefreight\.com$/i;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const send = msg => { try { return Promise.resolve(chrome.runtime.sendMessage(msg)).catch(() => null); } catch (e) { return Promise.resolve(null); } };

  // ---------- what the background keeps for this page ----------
  let BOOK = [], SETTINGS = Object.assign({}, TR.DEFAULTS), CUSTOMERS = [], STATUS = null, bookAt = 0, MUTED = { convs: {}, senders: {} }, LOG = [], gen = 0;
  const logFns = new Set();
  const setMuted = v => { MUTED = Object.assign({ convs: {}, senders: {} }, v || {}); };
  // the book is read straight from TRUCKR's storage (instant); the background keeps it fresh and this page hears every change
  async function loadBook(nudge) {
    try {
      const r = await chrome.storage.local.get(['book', 'bookAt', 'bookStatus', 'settings', 'customers', 'rules', 'muted', 'carrierLog']);
      BOOK = r.book || []; SETTINGS = Object.assign({}, TR.DEFAULTS, r.settings || {}); CUSTOMERS = r.customers || []; STATUS = r.bookStatus || null; bookAt = r.bookAt || 0; setMuted(r.muted); LOG = r.carrierLog || []; if (r.rules) TR.setRules(r.rules); gen++;
      if (nudge !== false && (!r.bookAt || Date.now() - r.bookAt > 90000)) send({ type: 'GET_BOOK' }); // stale: background syncs, the change arrives here
    } catch (e) { /* extension reloading */ }
  }
  let lastBookSig = '';
  const onStore = (ch, area) => {
    if (area && area !== 'local') return;
    if (ch.carrierLog) { LOG = ch.carrierLog.newValue || []; logFns.forEach(f => { try { f(LOG); } catch (e) { logFns.delete(f); } }); }
    if (ch.bookAt) bookAt = ch.bookAt.newValue || 0;
    if (ch.bookStatus) { const sig = s => JSON.stringify(Object.entries((s && s.live) || {}).map(([k, v]) => [k, !!v.ok, !!v.cached])), was = sig(STATUS); STATUS = ch.bookStatus.newValue || null; if (sig(STATUS) !== was && !ch.book) { gen++; kick(); } }
    if (ch.doneThreads && !ch.doneThreads.newValue) Object.keys(DONE).forEach(k => delete DONE[k]);
    if (!(ch.book || ch.settings || ch.rules || ch.customers || ch.muted)) return;
    if (ch.book && !ch.settings && !ch.rules && !ch.customers && !ch.muted) { const sig = JSON.stringify(ch.book.newValue || []); if (sig === lastBookSig) return; lastBookSig = sig; } // same loads as before: leave the bars alone
    loadBook(false).then(kick);
  };
  chrome.storage.onChanged.addListener(onStore);

  // ---------- reading the open message ----------
  const inEditor = e => e.isContentEditable || !!e.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"]');
  function bodies() {
    const reading = [...document.querySelectorAll(BODY_SEL)].filter(e => !inEditor(e));
    return reading.filter(e => !reading.some(o => o !== e && o.contains(e))).filter(e => {
      const r = e.getBoundingClientRect(), p = e.parentElement && e.parentElement.getBoundingClientRect(); // an empty email has no height of its own
      return (r.height > 0 || (p && p.width > 0 && r.width > 0)) && r.bottom > -innerHeight && r.top < innerHeight * 2; });
  }
  // Outlook lists every message of the conversation, folded or not, as MSG_…_FROM. Folded ones have no text box, only a name ("You" for yours).
  const FROMS = '[id^="MSG_"][id$="_FROM"]';
  const paneOf = body => body.closest('#ReadingPaneContainerId') || body.closest('[role="main"]');
  const fromOf = body => { const pane = paneOf(body); if (!pane) return null; let hit = null; for (const f of pane.querySelectorAll(FROMS)) { if (above(f, body) && !f.closest(BODY_SEL)) hit = f; else if (hit) break; } return hit; };
  // A reply's signature sits in a second text box of the same message. It is not another email: only the first box counts, the rest is read with it.
  const REST = new WeakMap();
  function messages() {
    const first = new Map(), out = [];
    for (const b of bodies()) { const f = fromOf(b); if (f && first.has(f)) { REST.get(first.get(f)).push(b); continue; } if (f) first.set(f, b); REST.set(b, []); out.push(b); }
    return out;
  }
  const textOf = body => [body, ...(REST.get(body) || [])].map(b => b.innerText || '').join('\n');
  const above = (c, body) => !body.contains(c) && !!(c.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING);
  const isRecipient = (c, loose) => { let a = c; for (let k = 0; k < 5 && a; k++, a = a.parentElement) { const t = (a.textContent || '').trim(); if (t.length < 800 && (loose ? /^(?:to|cc|bcc)\b/i : /^(?:to|cc|bcc)\s*:/i).test(t) || /_(?:TO|CC|BCC)$/i.test(a.id || '')) return true; } return false; };
  function senderFor(body) {
    let n = body;
    for (let i = 0; i < 14 && n; i++) {
      n = n.parentElement; if (!n) break;
      const cands = [...n.querySelectorAll('[title*="@"], [aria-label*="@"], span, button, a')].filter(c => above(c, body) && !c.closest(BODY_SEL)).reverse();
      for (const c of cands) {
        const tc = c.textContent || '';
        const t = (c.getAttribute('title') || '') + ' ' + (c.getAttribute('aria-label') || '') + ' ' + (!c.children.length || (tc.length < 120 && /<[^<>@\s]+@[^<>\s]+>/.test(tc)) ? tc : '');
        const m = t.match(EMAIL_RE);
        if (!m || isRecipient(c)) continue;
        const nm = (c.getAttribute('aria-label') || c.textContent || '').replace(/<.*?>|\[.*?\]/g, '').replace(EMAIL_RE, '').replace(/^(from)\s*:?/i, '').trim();
        return { email: m[0].toLowerCase(), name: nm.length < 60 ? nm : '', el: c };
      }
    }
    return { email: '', name: '', el: null };
  }
  function subjectFor(body) {
    let n = body;
    for (let i = 0; i < 14 && n; i++) {
      n = n.parentElement; if (!n) break;
      const hs = [...n.querySelectorAll('[role="heading"], [id*="subject" i], [class*="subject" i]')]
        .filter(h => above(h, body) && (h.textContent || '').trim().length && (h.textContent || '').length < 200 && !/@/.test(h.textContent));
      // Outlook marks the From / To / date lines as headings too ("Wed 11/11/2026 4:01 PM"): the subject is the one Outlook ids as *_SUBJECT, else the last heading that isn't a header line
      const subj = hs.filter(h => /_SUBJECT$/i.test(h.id || ''));
      if (subj.length) return { text: subj[subj.length - 1].textContent.trim(), el: subj[subj.length - 1] };
      const rest = hs.filter(h => !/_(FROM|TO|CC|BCC|DATETIME|SENDER)$/i.test(h.id || '') && !/^\s*(to|cc|bcc|from)\s*:/i.test(h.textContent) && !/^\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+\d{1,2}\/\d{1,2}\/\d{2,4}|^\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s+\d{1,2}:\d{2}|^\s*\d{1,2}:\d{2}\s*(?:am|pm)\s*$/i.test(h.textContent));
      if (rest.length) return { text: rest[rest.length - 1].textContent.trim(), el: rest[rest.length - 1] };
    }
    return { text: '', el: null };
  }
  // What else is in this conversation, read from Outlook's own list of messages: did you answer, and did anyone write before this one?
  // Outlook drops the "RE:" from the subject it shows, so this is how a thread is told from a first email.
  function threadOf(body) {
    const none = { n: 0, you: false, others: false }; const pane = paneOf(body), mine = fromOf(body); if (!pane || !mine) return none;
    const who = f => { const l = f.querySelector('[aria-label^="From:" i]'); return ((l && l.getAttribute('aria-label')) || f.textContent || '').replace(/^\s*from\s*:\s*/i, '').replace(/<.*$/, '').trim().toLowerCase(); };
    const isYou = f => /^you$/i.test((f.textContent || '').trim()) || who(f) === 'collin morrow';
    const draft = f => { let a = f; for (let i = 0; i < 7 && a && a !== pane; i++, a = a.parentElement) { if (a.querySelectorAll(FROMS).length > 1) return false; if (a.querySelector('[contenteditable="true"]') || /\[draft\]/i.test((a.textContent || '').slice(0, 300))) return true; } return false; };
    const all = [...pane.querySelectorAll(FROMS)].filter(f => !f.closest(BODY_SEL)), me = who(mine);
    const box = boxOf(mine, pane);
    const replied = [...box.querySelectorAll('[id^="infoBar"]')].some(e => /^\s*you replied\b/i.test(e.textContent || ''));   /* Outlook's own "You replied on ..." line */
    const rest = all.filter(f => f !== mine && !draft(f));
    return { n: all.length, you: !isYou(mine) && (replied || rest.some(isYou)), others: rest.some(f => !isYou(f) && who(f) !== me) };
  }
  // when a message was sent (Outlook's date line above the body), for picking the carrier's first email in a thread
  function mailTime(body) {
    let n = body;
    for (let i = 0; i < 14 && n; i++) {
      n = n.parentElement; if (!n) break;
      const d = [...n.querySelectorAll('[id$="_DATETIME"], [aria-label*="Date" i], time')].filter(h => above(h, body));
      for (let k = d.length - 1; k >= 0; k--) { const t = Date.parse(((d[k].getAttribute('datetime') || d[k].textContent || '').replace(/^\s*[A-Za-z]{3,9},?\s+/, ''))); if (!isNaN(t)) return t; }
    }
    return Infinity;
  }
  // the message's own block: the biggest box around it that holds no other message
  function boxOf(from, pane) { let box = from; while (box.parentElement && box.parentElement !== pane && box.parentElement.querySelectorAll(FROMS).length === 1) box = box.parentElement; return box; }
  function blockOf(body) {
    const f = fromOf(body); if (f) return boxOf(f, paneOf(body));
    let n = body.parentElement, last = n;
    for (let i = 0; i < 10 && n && n !== document.body; i++, n = n.parentElement) { const other = [...n.querySelectorAll(BODY_SEL)].some(b => b !== body && !body.contains(b) && !b.contains(body)); if (other || n.getAttribute('role') === 'main') break; last = n; }
    return last;
  }
  // who it went to and whether files came with it, only when Outlook shows it right there
  function extras(body) {
    const box = blockOf(body); if (!box) return { to: null, hasAttachment: null, history: false };
    const to = [];
    [...box.querySelectorAll('[id$="_TO"], [id$="_CC"]')].filter(e => above(e, body)).slice(0, 4).forEach(e => { [e, ...e.querySelectorAll('[title*="@"], [aria-label*="@"]')].forEach(x => { const m = ((x.getAttribute('title') || '') + ' ' + (x.getAttribute('aria-label') || '') + ' ' + (x === e ? x.textContent || '' : '')).match(new RegExp(EMAIL_RE.source, 'g')); if (m) to.push(...m.map(v => v.toLowerCase())); }); });
    const files = [...box.querySelectorAll('[role="option"][aria-label], [role="listitem"][aria-label]')].some(e => /\.(?:pdf|docx?|xlsx?|png|jpe?g|csv|zip|eml|msg)\b/i.test(e.getAttribute('aria-label') || ''));
    // "Show message history": Outlook folded an older thread under this message, so it is a reply even when its subject lost the RE:
    const history = [...box.querySelectorAll('[aria-label*="message history" i], [title*="message history" i]')].some(e => !e.closest('[contenteditable="true"]'));
    return { to: to.length ? [...new Set(to)] : null, hasAttachment: files, history };
  }

  // ---------- threads you've already answered ----------
  // A thread you've already answered (or a reply in any thread) never opens TRUCKR on its own.
  // Alt+Shift+T or the popup's "Show it here" brings it back for that one conversation.
  const DONE = {}, FORCED = new Set();
  // remembered per carrier: DAT's subject ("New London, OH to Benton Hbr, MI for 12/01") is the same for every carrier who asks
  const doneKey = (conv, who) => conv && who ? conv + '|' + String(who).toLowerCase() : '';
  chrome.storage.local.get('doneThreads').then(r => { Object.assign(DONE, (r && r.doneThreads) || {}); }).catch(() => {});
  let doneT = null;
  const markDone = key => {
    if (!key || DONE[key]) return; DONE[key] = Date.now();
    clearTimeout(doneT); doneT = setTimeout(async () => { try { const { doneThreads = {} } = await chrome.storage.local.get('doneThreads'); const all = Object.assign(doneThreads, DONE); Object.keys(all).forEach(k => { if (Date.now() - all[k] > 30 * 864e5) delete all[k]; }); await chrome.storage.local.set({ doneThreads: all }); } catch (e) { /* */ } }, 1500);
  };
  const REPLIED_RE = /From:\s*Collin Morrow|collin@fidefreight\.com>?\s*(?:\n|.){0,40}?wrote:|Collin Morrow\s*<?collin@fidefreight\.com>?\s*wrote:|On .{4,80}Collin Morrow.{0,60}wrote:/i;
  // a folded message of yours in the same conversation: your name standing on its own, outside this message's From and To lines
  function youWroteIn(body, st) {
    let pane = body; for (let i = 0; i < 16 && pane.parentElement && pane.parentElement !== document.body; i++) { pane = pane.parentElement; if (pane.getAttribute('role') === 'main' || (st.subjEl && pane.contains(st.subjEl) && i > 5)) break; }
    if (!st.subjEl || !pane.contains(st.subjEl)) return false;
    const found = document.evaluate(".//*[not(*) and (normalize-space(text())='Collin Morrow' or starts-with(normalize-space(text()),'Collin Morrow<') or starts-with(normalize-space(text()),'Collin Morrow <'))]", pane, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < found.snapshotLength; i++) {
      const e = found.snapshotItem(i);
      if (e.closest(BODY_SEL) || inEditor(e) || e.closest('truckr-bar, fide-spot-post, [role="tree"], [role="navigation"], [role="banner"]') || isRecipient(e, true)) continue;
      if (!(e.compareDocumentPosition(st.subjEl) & Node.DOCUMENT_POSITION_PRECEDING)) continue; // above the subject: Outlook's own header, not a message
      if (above(e, body) && st.fromEl && (st.fromEl.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) continue; // between this carrier's From line and the text: the To line
      let a = e, box = false; for (let k = 0; k < 8 && a && a !== pane; k++, a = a.parentElement) if (a.querySelector('[contenteditable="true"]')) { box = true; break; }
      if (!box) return true; // a reply box being written is not an answer yet
    }
    return false;
  }

  // ---------- Outlook reply ----------
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const editors = () => [...document.querySelectorAll('[contenteditable="true"][aria-label*="essage body" i], div[contenteditable="true"][role="textbox"], div.editable[contenteditable="true"]')].filter(vis);
  // Outlook reuses the same boxes for the next email, so `same` is asked before the click and again before anything is typed
  async function replyWith(body, text, all, same) {
    if (!same()) return false;
    const before = new Set(editors());
    const lab = b => (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').trim();
    const btns = [...document.querySelectorAll('button, [role="button"], [role="menuitem"]')].filter(vis);
    const pick = re => { const bs = btns.filter(b => re.test(lab(b))); if (!bs.length) return null; const up = bs.filter(b => b.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING); return up[up.length - 1] || bs[0]; };
    const REPLY = /^reply$/i, REPLY_ALL = /^reply[\s-]*all$/i, order = all ? [REPLY_ALL, REPLY] : [REPLY, REPLY_ALL];
    const box = blockOf(body), own = btns.filter(b => box && box.contains(b) && !body.contains(b));
    let btn = own.find(b => order[0].test(lab(b))) || own.find(b => order[1].test(lab(b))) || null;
    if (!btn && threadOf(body).n < 2) btn = pick(order[0]) || pick(order[1]); // the ribbon's Reply answers whichever message Outlook has selected: only safe when there is one
    if (!btn) return false;
    btn.click();
    let ed = null;
    for (let i = 0; i < 40 && !ed; i++) { await sleep(120); ed = editors().find(e => !before.has(e)) || null; }
    if (!ed || !same(true)) return false;
    ed.focus();
    const sel = window.getSelection(), range = document.createRange();
    range.setStart(ed, 0); range.collapse(true); sel.removeAllRanges(); sel.addRange(range);
    const html = text.split('\n').map(l => '<div>' + (l ? esc(l) : '<br>') + '</div>').join('');
    let ok = false;
    try { ok = document.execCommand('insertHTML', false, html); } catch (e) { ok = false; }
    if (!ok) { try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; } }
    return ok;
  }

  // ---------- one email, read once ----------
  const plain = b => (b.textContent || '').replace(/\s+/g, ''); // the letters only: the same email reads the same however Outlook lays it out
  const hashOf = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
  const seenState = new WeakMap(); // body element -> what was read, so an unchanged email costs almost nothing on the next pass
  // Outlook reuses the same box for the next email: the text, the From line and the subject all have to be the ones that were read
  const stamp = (body, st) => { const tc = [body, ...(REST.get(body) || [])].map(b => b.textContent || '').join('|'); return tc.length + '|' + tc.slice(0, 80) + '|' + tc.slice(-80) + '|' + [st.fromEl, st.subjEl].map(e => e ? (e.isConnected ? (e.getAttribute('title') || '') + (e.getAttribute('aria-label') || '') + (e.textContent || '').slice(0, 200) : 'gone') : '-').join('|'); };
  function read(body) {
    const old = seenState.get(body), now = Date.now();
    if (old && old.from.email && old.quick === stamp(body, old)) return old;
    const from = senderFor(body), subj = subjectFor(body), text = textOf(body);
    const st = { subj: subj.text, subjEl: subj.el, from: { email: from.email, name: from.name }, fromEl: from.el, t: text, conv: TR.convKey(subj.text, from.email), at: now, time: mailTime(body), extra: null, v: null, vKey: '' };
    st.id = st.conv + '|' + st.from.email + '|' + hashOf(plain(body).slice(0, 1200));
    st.key = doneKey(st.conv, st.from.email);
    if (old && old.sig0 === hashOf(st.subj + text)) st.at = old.at; // still waiting for the same email's From line
    st.sig0 = hashOf(st.subj + text);
    st.quick = stamp(body, st);
    seenState.set(body, st);
    return st;
  }
  const ledgerSent = new Map();
  const apiFor = (host, body, st) => ({
    /* opening: the box may be redrawn by Outlook, but if emails are on screen one of them has to be this one */
    /* Outlook can swap the text box of an open email for a new one: always work from the box this bar sits on right now. It is the same email
       when the sender and subject are, and its text starts the same way (2.0.0 compared too strictly and refused to open the reply) */
    reply: text => {
      const now = () => messages().find(b => barOf(b) === host) || (body.isConnected ? body : null), was = host._text || plain(body).slice(0, 200);
      const same = opening => {
        const mine = b => { const x = read(b), t = plain(b).slice(0, 200), n = Math.min(t.length, was.length); return x.conv === st.conv && x.from.email === st.from.email && t.slice(0, n) === was.slice(0, n); };
        const b = now(); if (b && mine(b)) return true; if (!opening) return false;
        const on = messages(); return !on.length || on.some(mine); };
      return replyWith(now() || body, String(text || ''), !!SETTINGS.replyAll, same); },
    copy: async text => { try { await navigator.clipboard.writeText(String(text || '')); return true; } catch (e) { return false; } },
    markDone: () => { host._answeredHere = st.id; markDone(st.key); },
    mute: async how => {
      host._mutedHere = st.id;
      if (host._key) send({ type: 'INQUIRY_ACT', key: host._key, action: 'muted' });
      const by = how === 'sender'; if (by) MUTED.senders[st.from.email] = Date.now(); else MUTED.convs[st.key || st.conv] = Date.now(); /* this carrier's email only: every carrier on a DAT post writes with the same subject */
      FORCED.delete(st.conv);
      return send(by ? { type: 'MUTE', sender: st.from.email, on: true } : { type: 'MUTE', conv: st.key || st.conv, on: true });
    },
    send, log: () => LOG, onLog: fn => { logFns.add(fn); return () => logFns.delete(fn); }
  });

  // ---------- watching Outlook ----------
  const barOf = body => { let e = body.previousElementSibling; while (e && e.nodeName !== 'TRUCKR-BAR' && e.nodeName === 'FIDE-SPOT-POST') e = e.previousElementSibling; return e && e.nodeName === 'TRUCKR-BAR' ? e : null; };
  const spotrOn = body => !!(body.parentElement && body.parentElement.querySelector(':scope > fide-spot-post'));
  const ownFolder = () => /\/(sentitems|drafts|outbox)\b/i.test(location.pathname + location.hash); // your sent mail: never a carrier inquiry
  const say = { spotr: 'SPOTR has this email.', folder: 'This is your own sent mail.', done: 'You already answered this carrier.', later: "This isn't a carrier's first email in the thread.", loading: 'Outlook is still opening this email.' };
  const NEVER = /^(?:customer|spotr|folder)$/; // not even by hand: a customer's email is SPOTR's
  let last = []; // the emails on screen and what was decided about each (the popup asks with WHY_HERE)
  async function scan() {
    if (!alive()) { stop(); return; }
    const all = messages(), info = new Map(all.map(b => [b, read(b)])), answered = new Set(), seenConv = new Set(), folder = ownFolder(), out = [];
    // TRUCKR is for the carrier's FIRST email. Once you've answered (your message is in the thread, or quoted in theirs), no bar.
    for (const b of all) { const x = info.get(b); if (x.key && !OURS.test(x.from.email) && REPLIED_RE.test(x.t)) { answered.add(x.key); markDone(x.key); } }
    // your own message on screen answers the carrier it's addressed to (quoted "From: … <email>"), else the carriers who wrote before it
    for (const b of all) {
      const x = info.get(b); if (!x.conv || !OURS.test(x.from.email)) continue;
      const quoted = ((x.t.match(/From:[^\n<]*<([^>\s]+@[^>\s]+)>/i) || [])[1] || '').toLowerCase();
      for (const c of all) { const y = info.get(c); if (y.conv !== x.conv || !y.key || OURS.test(y.from.email)) continue; if (quoted ? quoted === y.from.email : y.time <= x.time) { answered.add(y.key); markDone(y.key); } }
    }
    // the carrier's first message in the conversation = the oldest one on screen
    const firstOf = new Map(), spotrConv = new Set();
    for (const b of all) { const x = info.get(b); if (x.conv && spotrOn(b)) spotrConv.add(x.conv); if (!x.conv || OURS.test(x.from.email)) continue; const prev = firstOf.get(x.conv); if (!prev || x.time < info.get(prev).time) firstOf.set(x.conv, b); }
    for (const body of all) {
      const st = info.get(body), forced = FORCED.has(st.conv);
      let host = barOf(body);
      const drop = () => { if (host) { host.remove(); host = null; } };
      const note = (shown, code, why, load, lane) => { out.push({ body, st, shown, code, why, load: load ? { uid: load.uid, lane: TR.laneText(load.origin, load.dest), rate: load.rate || null } : null, lane: lane || '', forced }); };
      if (host && host._id && host._id !== st.id) { if (host._busy && host._mail === st.subj + '|' + st.from.email) host._id = st.id; else drop(); } // same email still filling in while you type: keep it. Else Outlook put another email in this box: never leave the last one's bar on it
      if (folder) { drop(); note(false, 'folder', say.folder); continue; }
      // SPOTR's email (a customer's load / quote): TRUCKR never shows on the same email, whichever of the two got here first
      if (spotrOn(body) || (st.conv && spotrConv.has(st.conv))) { if (body.parentElement) body.parentElement.querySelectorAll(':scope > truckr-bar').forEach(e => e.remove()); note(false, 'spotr', say.spotr); continue; }
      if (!st.from.email && Date.now() - st.at < 4000) { drop(); note(false, 'loading', say.loading); setTimeout(kick, 500); continue; } // the From line may still be loading
      const th = threadOf(body), alone = th.n > 1 && !th.you && !th.others; /* a carrier who wrote twice and has no answer yet still gets the bar */
      const live = gen + '|' + (st.extra ? 1 : 0) + (alone ? 'a' : '');
      if (!st.v || st.vKey !== live) {
        if (!st.extra) st.extra = extras(body);
        const inq = TR.parseInquiry({ subject: st.subj, from: st.from, body: st.t }, { customers: CUSTOMERS }, isFinite(st.time) ? new Date(st.time) : undefined); inq.body = st.t;
        const m = TR.match(inq, BOOK);
        st.v = { inq, m, gate: TR.gate(inq, m, { book: BOOK, muted: MUTED, now: Date.now(), to: st.extra.to, hasAttachment: st.extra.hasAttachment, reply: st.extra.history && !alone, conv: st.conv }) };
        st.vKey = gen + '|1' + (alone ? 'a' : '');
      }
      const { inq, m, gate } = st.v, lane = inq.lane ? TR.laneText(inq.lane.o, inq.lane.d) : '';
      const hide = (code, why) => { drop(); note(false, code, why, m.best, lane); };
      if (NEVER.test(gate.code)) { hide(gate.code, gate.why); continue; }
      if (host && host._mutedHere === st.id) { note(false, 'muted', gate.why, m.best, lane); continue; } // its own "muted" note takes itself away
      if (st.conv && seenConv.has(st.conv)) { hide('later', say.later); continue; } // one TRUCKR bar per conversation, never one per message
      if (firstOf.get(st.conv) && firstOf.get(st.conv) !== body) { hide('later', say.later); continue; }
      if (!forced) {
        if (!gate.show) { hide(gate.code, gate.why); continue; }
        if (th.you) { markDone(st.key); hide('answered', 'You already answered in this thread.'); continue; }
        if (th.others) { hide('later', say.later); continue; } // someone else is in this thread too: not a carrier's first email
        if (answered.has(st.key) || youWroteIn(body, st)) { markDone(st.key); hide('answered', 'You already answered in this thread.'); continue; }
        /* a newer email from a carrier you answered before is a new question: right away under a subject like "Load", after half a day under the same lane */
        const fresh = DONE[st.key] && isFinite(st.time) && !st.extra.history && th.n === 1 && st.time > DONE[st.key] + (inq.laneFrom === 'subject' ? 12 * 36e5 : 6e4);
        if (DONE[st.key] && !fresh && !(host && host._answeredHere === st.id)) { hide('done', say.done); continue; } // the bar you just used stays until you leave the email
      } else if (OURS.test(st.from.email) && all.some(b => b !== body && info.get(b).conv === st.conv && !OURS.test(info.get(b).from.email))) { hide('own', gate.why); continue; } // brought back by hand: it goes on the carrier's message, not yours
      if (st.conv) seenConv.add(st.conv);
      note(true, gate.show ? gate.code : 'forced', gate.why, m.best, lane);
      const k = st.id + ':' + gen + (forced ? ':f' : '');
      if (host && (host.dataset.k === k || host._dismissed || host._busy)) continue; // never redraw while you're typing in it
      if (!host) { host = document.createElement('truckr-bar'); body.parentElement.insertBefore(host, body); }
      host.dataset.k = k; host._id = st.id; host._mail = st.subj + '|' + st.from.email; host._text = plain(body).slice(0, 200);
      let entry = null; try { entry = typeof TRP !== 'undefined' ? TRP.entry(inq, m.best, st.conv) : null; } catch (e) { /* the bar still works without the log */ }
      host._key = entry ? entry.key : '';
      host._load = m.best;
      TRBAR.mount(host, { id: st.id, inq, m, body, load: m.best, conv: st.conv, key: host._key, gate, settings: SETTINGS, status: STATUS, forced, api: host._api && host._apiId === st.id ? host._api : (host._apiId = st.id, host._api = apiFor(host, body, st)) });
      // the carrier log: once per email, and again only when it finds its load
      if (entry && entry.key && ledgerSent.get(st.id) !== (entry.load || '-')) { ledgerSent.set(st.id, entry.load || '-'); if (ledgerSent.size > 500) ledgerSent.delete(ledgerSent.keys().next().value); send({ type: 'INQUIRY_SEEN', entry }); }
      // a carrier's email just opened: read your posts again now, so an edit or repost from a minute ago is in the reply
      if (m.best && host._fresh !== st.id) { host._fresh = st.id; if (Date.now() - bookAt > 12000) send({ type: 'SYNC', mode: 'light' }); }
      // nothing matched yet: your posts may have changed since the last sync, so pull them once and look again
      if (!m.best && !host._synced) { host._synced = true; send({ type: 'SYNC', mode: 'light' }); }
    }
    last = out;
  }

  // wait for Outlook to settle, but never more than half a second behind it; while you type a reply, stay out of the way
  let t = null, busy = false, firstKick = 0;
  const typing = () => { const a = document.activeElement; return !!a && a.nodeName !== 'TRUCKR-BAR' && (a.isContentEditable || /^(?:INPUT|TEXTAREA)$/.test(a.nodeName)) && Date.now() - lastKey < 1200; };
  let lastKey = 0; const onKey = () => { lastKey = Date.now(); };
  document.addEventListener('keydown', onKey, { capture: true, passive: true });
  async function run() {
    t = null; if (document.hidden) { firstKick = 0; return; }
    if (busy) { kick(); return; }
    if (typing()) { firstKick = 0; t = setTimeout(run, 900); return; }
    firstKick = 0; busy = true; try { await scan(); } catch (e) { /* never break Outlook */ } busy = false;
  }
  function kick() { const now = Date.now(); if (!firstKick) firstKick = now; if (t && now - firstKick > 450) return; clearTimeout(t); t = setTimeout(run, 120); }
  const obs = new MutationObserver(recs => {
    let go = false;
    for (const r of recs) {
      for (const n of r.addedNodes) if (n.nodeName === 'FIDE-SPOT-POST' && n.parentElement) n.parentElement.querySelectorAll(':scope > truckr-bar').forEach(e => e.remove()); // SPOTR just took this email: step aside right away
      if (go) continue;
      const tg = r.target;
      if (tg.nodeName === 'TRUCKR-BAR' || tg.isContentEditable) continue;
      const mine = n => n.nodeName === 'TRUCKR-BAR';
      if ([...r.addedNodes, ...r.removedNodes].every(mine)) continue;
      go = true;
    }
    if (go) kick();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  const onVis = () => { if (!document.hidden) { loadBookIfOld(); kick(); } };
  let lookedAt = Date.now(); const loadBookIfOld = () => { if (Date.now() - lookedAt > 60000) { lookedAt = Date.now(); loadBook().then(kick); } };
  document.addEventListener('visibilitychange', onVis);

  // bring TRUCKR back on the conversation(s) open on screen
  function showHere() {
    messages().filter(b => vis(b) || vis(b.parentElement)).forEach(b => { const c = read(b).conv; if (c) FORCED.add(c); });
    kick();
  }
  async function whyHere() {
    if (!busy) { busy = true; try { await scan(); } catch (e) { /* */ } busy = false; }
    const seen = last.filter(x => x.body.isConnected), best = seen.find(x => x.shown) || seen.find(x => !OURS.test(x.st.from.email) && x.code !== 'later') || seen[0];
    if (!best) return { open: false, shown: false, why: 'Open an email to use TRUCKR.', code: 'none', subject: '', from: '', conv: '', load: null, lane: '', forced: false };
    return { open: true, shown: best.shown, why: best.why, code: best.code, subject: best.st.subj, from: best.st.from.email, conv: best.st.conv, load: best.load, lane: best.lane, forced: best.forced };
  }

  const onMsg = (msg, sender, respond) => {
    if (msg.type === 'REPLY_OPEN') {
      const bars = [...document.querySelectorAll('truckr-bar')].filter(b => b.style.display !== 'none' && vis(b));
      const b = bars.sort((a, c) => Math.abs(a.getBoundingClientRect().top) - Math.abs(c.getBoundingClientRect().top))[0];
      if (b && b._reply) { Promise.resolve(b._reply()).then(ok => respond({ ok: !!ok }), () => respond({ ok: false })); return true; }
      showHere(); respond({ ok: false, shown: true }); // no bar on this email (an answered thread): bring it back
    }
    if (msg.type === 'SHOW_BAR') { showHere(); respond({ ok: true }); }
    if (msg.type === 'WHY_HERE') { whyHere().then(respond, () => respond(null)); return true; }
  };
  chrome.runtime.onMessage.addListener(onMsg);
  function stop() {
    obs.disconnect(); clearTimeout(t); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey, { capture: true }); logFns.clear();
    try { chrome.storage.onChanged.removeListener(onStore); chrome.runtime.onMessage.removeListener(onMsg); } catch (e) { /* the extension was reloaded */ }
  }
  window.__truckrOutlook = { stop };
  loadBook().then(kick);
})();
