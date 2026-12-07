/* SPOTR on QuadBLU (Vendor Portal -> Spot Quote Loads): show 100 rows per page, so every load Quad has posted is on one page,
   and check the bid board right away (loads that left it come down off DAT + Truckstop). */
(function () {
  if (window.__spotrQuadblu) return; window.__spotrQuadblu = true;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  function rows100() {
    if (!/spotQuoteLoads/i.test(location.href + ' ' + location.hash)) return;
    document.querySelectorAll('.-pageSizeOptions select, select').forEach(s => {
      const has = [...s.options].some(o => o.value === '100'); const isSize = [...s.options].some(o => /rows/i.test(o.textContent));
      if (has && isSize && s.value !== '100') { setter.call(s, '100'); s.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  }
  let t = null; const kick = () => { clearTimeout(t); t = setTimeout(rows100, 300); };
  new MutationObserver(kick).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('hashchange', kick); kick();
  try { chrome.runtime.sendMessage({ type: 'QUAD_BOARD' }).catch(() => {}); } catch (e) { /* extension reloading */ }
})();
