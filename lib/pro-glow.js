/* The soft light that follows the cursor across TRUCKR's buttons (same as CLOSR's). CSS reads --mx / --my. */
(function (G) {
  const SEL = 'button,.btn,.glow,.drop';
  function glow(root) {
    let last = null;
    root.addEventListener('pointermove', e => {
      const el = e.target && e.target.closest ? e.target.closest(SEL) : null;
      if (last && last !== el) { last.style.removeProperty('--mx'); last.style.removeProperty('--my'); }
      last = el; if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left).toFixed(0) + 'px'); el.style.setProperty('--my', (e.clientY - r.top).toFixed(0) + 'px');
    }, { passive: true });
  }
  G.SPRO_GLOW = glow; glow(document);
})(window);
