/* SPOTR: runs in DAT One's own page so SPOTR can use the sign-in DAT already has
   (to find and take down your posts). Only hands the token to SPOTR's script on this same page. */
(function () {
  if (window.__spotrDat) return; window.__spotrDat = 1;
  let tok = '', user = '';
  // any DAT host (api, identity, gateway…) — DAT moves its APIs around
  const isApi = u => /^https:\/\/([a-z0-9\-]+\.)*dat\.com\//i.test(u || '') && !/^https:\/\/one\.dat\.com\/(?!api)/i.test(u || '');
  const jwtExp = v => { try { return JSON.parse(atob(String(v).replace(/^bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 || 0; } catch (e) { return 0; } };
  const keep = v => { if (v && /^bearer\s/i.test(v) && v !== tok) { const e = jwtExp(v); if (e && e < Date.now()) return; tok = v; window.postMessage({ spotrDatToken: v }, location.origin); } };
  // fallback: DAT keeps its sign-in in the page's storage (Auth0 cache); use it when no request has shown it yet
  const fromStorage = () => {
    let best = '', bestExp = 0;
    const look = (s) => { if (!s || s.length > 200000) return; const m = s.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []; m.forEach(t => { const e = jwtExp(t); let aud = ''; try { aud = JSON.stringify(JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aud || ''); } catch (x) {} if (e > Date.now() + 60000 && e > bestExp && /dat/i.test(aud + s.slice(0, 80))) { best = t; bestExp = e; } }); };
    for (const st of [window.localStorage, window.sessionStorage]) { try { for (let i = 0; i < st.length; i++) { const k = st.key(i); look(k + ' ' + st.getItem(k)); } } catch (e) {} }
    if (best) keep('Bearer ' + best);
  };
  const who = u => { const m = String(u || '').match(/identity\.api\.dat\.com\/account\/v1\/users\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i); if (m) { user = m[1]; window.postMessage({ spotrDatUser: m[1] }, location.origin); } };
  const oo = XMLHttpRequest.prototype.open, oh = XMLHttpRequest.prototype.setRequestHeader;
  // 1.44.14: when you click Refresh on DAT One, remember exactly how DAT refreshes a post, so BIDR in CLOSR can send the same refresh
  const sawRefresh = (m, u, b) => { try { m = String(m || 'GET').toUpperCase(); const body = typeof b === 'string' ? b : ''; if (m === 'GET' || !isApi(u) || !/refresh/i.test(u + ' ' + body) || body.length > 20000) return; if (/oauth|\/token|identity\.|\/auth|login|session|refresh_token|grant_type/i.test(u + ' ' + body) || !/posting|shipment|load|graphql/i.test(u)) return;   /* 1.44.15: never a sign-in refresh, only a post's */ window.postMessage({ spotrDatRefresh: { method: m, url: String(u), body } }, location.origin); } catch (e) {} };
  const os0 = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (b) { sawRefresh(this.__spotrM, this.__spotrU, b); return os0.apply(this, arguments); };
  XMLHttpRequest.prototype.open = function (m, u) { this.__spotrU = String(u); this.__spotrM = m; if (isApi(this.__spotrU)) who(u); return oo.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (/^authorization$/i.test(k) && isApi(this.__spotrU)) keep(v); return oh.apply(this, arguments); };
  const of = window.fetch;
  window.fetch = function (u, o) {
    try {
      const url = String((u && u.url) || u); const h = (o && o.headers) || (u && u.headers);
      const a = h && (typeof h.get === 'function' ? h.get('Authorization') : (Array.isArray(h) ? (h.find(x => /^authorization$/i.test(x[0])) || [])[1] : (h.Authorization || h.authorization)));
      if (isApi(url)) { keep(a); who(url); sawRefresh((o && o.method) || (u && u.method), url, o && o.body); }
    } catch (e) { /* never break DAT */ }
    return of.apply(this, arguments);
  };
  window.addEventListener('message', e => {
    if (e.source === window && e.data && e.data.spotrDatAsk) {
      if (!tok || (jwtExp(tok) && jwtExp(tok) < Date.now() + 60000)) { tok = ''; fromStorage(); }
      if (tok) window.postMessage({ spotrDatToken: tok }, location.origin);
      if (user) window.postMessage({ spotrDatUser: user }, location.origin);
    }
  });
})();
