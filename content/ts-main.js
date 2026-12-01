/* TRUCKR: runs in Truckstop's own page. When you save a change to one of your loads (edit, refresh, repost, delete)
   it tells TRUCKR to re-read your posts right away. Reads nothing else and never changes anything on Truckstop. */
(function () {
  if (window.__truckrTs) return; window.__truckrTs = 1;
  const isWrite = (m, u) => /^(post|put|patch|delete)$/i.test(m || '') && /api\.truckstop\.com\/.*load/i.test(u || '') && !/search|lookup|suggest|count/i.test(u || '');
  const changed = () => { try { window.postMessage({ truckrTsChanged: Date.now() }, location.origin); } catch (e) { /* */ } };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { try { if (isWrite(String(m), String(u))) this.addEventListener('loadend', () => { if (this.status >= 200 && this.status < 300) changed(); }); } catch (e) { /* */ } return oo.apply(this, arguments); };
  const of = window.fetch;
  window.fetch = function (u, o) {
    try {
      const url = String((u && u.url) || u), m = (o && o.method) || (u && u.method) || 'GET';
      if (isWrite(m, url)) { const p = of.apply(this, arguments); p.then(r => { if (r && r.ok) changed(); }).catch(() => {}); return p; }
    } catch (e) { /* never break Truckstop */ }
    return of.apply(this, arguments);
  };
})();
