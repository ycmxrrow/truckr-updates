/* SPOTR (Fide Freight) — hidden page that keeps Truckstop / DAT loaded in invisible frames.
   Quotes and spot posts run here: no tabs, no windows, no pop-ups. Uses your normal Chrome sign-in. */
const frames = {}; // site -> { el, url, ready, waiters: [] }
let idleTimer = null;

function frameFor(site, url) {
  let fr = frames[site];
  if (fr && fr.url === url) return fr;
  if (fr) fr.el.remove();
  const el = document.createElement('iframe');
  el.style.cssText = 'width:1366px;height:1000px;border:0';
  fr = frames[site] = { el, url, ready: false, waiters: [], pending: {}, jobs: 0 };
  el.src = url;
  document.body.appendChild(el);
  return fr;
}
function whenReady(fr, ms) {
  if (fr.ready) return Promise.resolve(true);
  return new Promise(res => { fr.waiters.push(res); setTimeout(() => res(false), ms); });
}
window.addEventListener('message', e => {
  const d = e.data || {};
  for (const fr of Object.values(frames)) {
    if (e.source !== fr.el.contentWindow) continue;
    if (d.spotr === 'ready') { fr.ready = true; fr.waiters.splice(0).forEach(w => w(true)); }
    if (d.spotr === 'result' && fr.pending[d.id]) { const p = fr.pending[d.id]; delete fr.pending[d.id]; p(d.result); }
  }
});
function fresh(fr) { fr.ready = false; fr.el.src = 'about:blank'; setTimeout(() => { fr.el.src = fr.url; }, 60); } // a real reload (the URL may only differ by #hash) // reload so the next job starts from a clean form
function bumpIdle() { // free memory after 15 idle minutes
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { for (const k of Object.keys(frames)) { frames[k].el.remove(); delete frames[k]; } }, 15 * 60000);
}

let seq = 0;
// API jobs (posting, take-downs, RateView, Truckstop rates) run side by side and leave the page loaded;
// the page is reloaded only when its sign-in went stale, and then only once nothing else is running.
async function runJob({ site, url, kind, load, match, timeout }) {
  bumpIdle();
  const fr = frameFor(site, url);
  while (fr.reloading) await fr.reloading;
  if (!(await whenReady(fr, 45000))) { fresh(fr); return { ok: false, error: 'notready' }; }
  fr.jobs++;
  const id = ++seq;
  try {
    const result = await new Promise(res => {
      fr.pending[id] = res;
      fr.el.contentWindow.postMessage({ spotr: 'job', id, kind, load, match }, '*');
      setTimeout(() => { if (fr.pending[id]) { delete fr.pending[id]; res({ ok: false, error: 'timeout' }); } }, timeout || 60000);
    });
    if (result && (result.error === 'stale' || result.error === 'login' || result.reload)) fr.needReload = true;
    return result;
  } finally {
    fr.jobs--;
    if (fr.needReload && !fr.jobs) { fr.needReload = false; fresh(fr); fr.reloading = whenReady(fr, 45000).then(() => { fr.reloading = null; }); }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.target !== 'offscreen') return;
  if (msg.type === 'DROP') { const fr = frames[msg.site]; if (fr && !fr.jobs) { fr.el.remove(); delete frames[msg.site]; } respond({ ok: true }); return; } // free the page once its sign-in is borrowed
  if (msg.type === 'WARM') { (msg.sites || []).forEach(s => frameFor(s.site, s.url)); bumpIdle(); respond({ ok: true }); return; }
  if (msg.type === 'OCR') { ocr(msg.dataUrl).then(text => respond({ ok: true, text }), e => respond({ ok: false, error: String(e && e.message || e) })); return true; }
  if (msg.type === 'RATE_JOB' || msg.type === 'JOB') { runJob(Object.assign({ kind: 'rate' }, msg)).then(respond); return true; }
});

// ---------- reading a picture of a table (Quad pastes its load list as an image) ----------
// Runs only here, only when such an email is opened; the reader is let go a minute after.
let ocrWorker = null, ocrIdle = null;
async function ocr(dataUrl) {
  clearTimeout(ocrIdle);
  if (!ocrWorker) {
    const u = p => chrome.runtime.getURL('lib/tess/' + p);
    ocrWorker = await Tesseract.createWorker('eng', 1, { workerPath: u('worker.min.js'), corePath: u('tesseract-core-simd-lstm.wasm.js'), langPath: chrome.runtime.getURL('lib/tess'), workerBlobURL: false, cacheMethod: 'none', gzip: true });
  }
  // twice the size reads small table text much more reliably
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image did not load')); i.src = dataUrl; });
  const k = img.naturalWidth < 1600 ? 2 : 1;
  const c = document.createElement('canvas'); c.width = img.naturalWidth * k; c.height = img.naturalHeight * k;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  { // black text on white: grey row stripes and faint grid lines confuse the reader
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; const v = y > 215 ? 255 : y; p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255; }
    g.putImageData(d, 0, 0);
  }
  const r = await ocrWorker.recognize(c);
  ocrIdle = setTimeout(() => { if (ocrWorker) { ocrWorker.terminate(); ocrWorker = null; } }, 60000);
  return r.data.text || '';
}
