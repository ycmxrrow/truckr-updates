/* TRUCKR Pro: one-click updates from GitHub (ycmxrrow/truckr-updates).
   The first time, you point it at your TRUCKR folder once; after that "Update now" downloads the new files
   straight into that folder and restarts TRUCKR. Your settings and saved loads are kept. */
(async function () {
  const $ = id => document.getElementById(id);
  const REPO = 'ycmxrrow/truckr-updates', DIR = '';
  const running = chrome.runtime.getManifest().version;
  const log = t => { $('log').textContent = t; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bar = p => { $('bar').hidden = p == null; if (p != null) $('bar').firstElementChild.style.width = Math.round(p * 100) + '%'; };
  const msg = (t, cls) => { $('msg').innerHTML = t; $('msg').className = cls || ''; };
  const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

  // read-only GitHub key for a private repo: saved only in this browser, sent only to GitHub
  const ghFetch = async (url, opt) => { opt = opt || {}; const h = Object.assign({}, opt.headers); const { ghKey } = await chrome.storage.local.get('ghKey');
    if (ghKey) {
      // with a key, read files through api.github.com (it accepts every kind of GitHub key; raw.githubusercontent.com does not always)
      const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/([^?]+)/.exec(url);
      if (m) { url = `https://api.github.com/repos/${m[1]}/${m[2]}/contents/${m[4]}?ref=${m[3]}`; h.Accept = 'application/vnd.github.raw'; }
      if (/^https:\/\/api\.github\.com\//i.test(url)) h.Authorization = 'Bearer ' + ghKey;
    }
    return fetch(url, Object.assign({}, opt, { headers: h })); };
  // tells you exactly what GitHub thinks of the saved key
  const keyCheck = async () => {
    const { ghKey } = await chrome.storage.local.get('ghKey'); if (!ghKey) return '';
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}`, { headers: { Authorization: 'Bearer ' + ghKey, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (r.ok) return '';
      if (r.status === 401) return 'GitHub says this key isn\'t valid (a typo, or it expired). Make a new one and paste it below.';
      if (r.status === 404) return `This key can't see <b>${REPO}</b>. On GitHub, open the key (Settings &gt; Developer settings &gt; Fine-grained tokens), and under Repository access add <b>${REPO.split('/')[1]}</b>. Then click Check again.`;
      if (r.status === 403) return 'GitHub turned the key down (403). On GitHub, give the key Contents: Read-only permission, then click Check again.';
      return 'GitHub answered ' + r.status + ' for this key.';
    } catch (e) { return 'Could not reach GitHub: ' + esc(e.message); }
  };
  const showKey = async () => { const { ghKey } = await chrome.storage.local.get('ghKey'); $('keySt').textContent = ghKey ? 'Key saved in this browser. It is only ever sent to GitHub.' : 'No key saved.'; };
  $('again').onclick = () => location.reload();
  $('key').onkeydown = e => { if (e.key === 'Enter') $('keySave').click(); };
  if (location.hash === '#key') $('key').focus();
  $('keySave').onclick = async () => { const k = $('key').value.trim(); if (!k) return; await chrome.storage.local.set({ ghKey: k }); $('key').value = ''; location.reload(); };
  await showKey();

  // the folder handle is kept in this extension's own database, so you only pick the folder once
  const db = () => new Promise((res, rej) => { const r = indexedDB.open('truckr', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const kv = async (k, v) => { const d = await db(); return new Promise((res, rej) => { const tx = d.transaction('kv', v === undefined ? 'readonly' : 'readwrite'); const st = tx.objectStore('kv'); const q = v === undefined ? st.get(k) : st.put(v, k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };

  // the exact commit, so every file comes from the same version (no half-updated mix while GitHub refreshes)
  async function latest() {
    let sha = 'main';
    try { const r = await ghFetch(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { Accept: 'application/vnd.github.sha' }, cache: 'no-store' }); if (r.ok) sha = (await r.text()).trim(); } catch (e) { /* fall back to main */ }
    const base = `https://raw.githubusercontent.com/${REPO}/${sha}/${DIR}`;
    const b = await ghFetch(base + 'build.json' + (sha === 'main' ? '?t=' + Date.now() : ''), { cache: 'no-store' });
    if (b.status === 404 || b.status === 401 || b.status === 403) throw new Error('GitHub can\'t show the update without your key (or the key expired). Paste your GitHub key below.');
    if (!b.ok) throw new Error('GitHub ' + b.status);
    return { base, sha, build: await b.json() };
  }
  async function folderOk(dir) {
    try {
      const txt = await (await (await dir.getFileHandle('manifest.json')).getFile()).text();
      if (!/^TRUCKR( Pro)?$/.test(JSON.parse(txt).name)) return false; // it was named TRUCKR up to 1.1.31
      // it must be the folder Chrome is running TRUCKR from (a second copy in Downloads would never update the running one)
      const mine = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).text();
      return txt === mine;
    } catch (e) { return false; }
  }
  async function permitted(dir, ask) {
    const o = { mode: 'readwrite' };
    if ((await dir.queryPermission(o)) === 'granted') return true;
    return ask ? (await dir.requestPermission(o)) === 'granted' : false;
  }
  async function writeFile(dir, path, buf) {
    const parts = path.split('/'); let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
    const w = await fh.createWritable(); await w.write(buf); await w.close();
    const back = await (await fh.getFile()).arrayBuffer();
    if (back.byteLength !== buf.byteLength) throw new Error(path + ' did not save completely');
  }

  // one file, checked against the size build.json gives for it; a dropped connection gets two more tries
  async function getFile(f, want) {
    for (let k = 0; ; k++) {
      try {
        const r = await ghFetch(L.base + f.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' });
        if (!r.ok) throw new Error(`${f}: GitHub ${r.status}`);
        const buf = await r.arrayBuffer(); // raw bytes: fonts and icons come through untouched
        if (want && buf.byteLength !== want) throw new Error(`${f} came down incomplete (${buf.byteLength} of ${want} bytes). Try again in a minute.`);
        return buf;
      } catch (e) { if (k === 2) throw e; await new Promise(z => setTimeout(z, 600 * (k + 1))); }
    }
  }

  let L = null;
  try { L = await latest(); } catch (e) { const why = await keyCheck(); msg(why || (/^GitHub can't/.test(e.message) ? '' : 'Could not reach GitHub right now: ') + esc(e.message), 'bad'); $('again').hidden = false; return; }
  const newV = esc(L.build.version);
  $('vers').textContent = `You have v${running}. GitHub has v${L.build.version}.`;
  if (cmpVer(L.build.version, running) <= 0) { msg(`You're up to date (v${running}).`, 'ok'); $('again').hidden = false; return; }

  let dir = await kv('dir').catch(() => null);
  const ready = async () => {
    if (!dir) { msg(`v${newV} is ready. First, show TRUCKR where its folder is (one time only).`); $('link').hidden = false; $('link').className = ''; $('link').textContent = 'Choose my TRUCKR folder'; $('go').hidden = true;
      $('hint').innerHTML = 'Pick the folder you loaded in chrome://extensions, e.g. <code>Documents\\TRUCKR</code>. When Chrome asks, choose <b>Allow on every visit</b> / <b>Edit files</b>.'; return; }
    $('link').hidden = false; $('link').className = 'ghost'; $('link').textContent = 'Use a different folder'; $('go').hidden = false;
    msg(`v${newV} is ready to install.`); $('hint').textContent = `Folder: ${dir.name}. Your settings and saved loads are kept.`;
  };
  $('link').onclick = async () => {
    try {
      const d = await window.showDirectoryPicker({ id: 'truckr', mode: 'readwrite' });
      if (!(await folderOk(d))) { msg('That isn\'t the TRUCKR folder Chrome is running. In chrome://extensions, open TRUCKR\'s Details and pick the folder shown under Source.', 'bad'); return; }
      dir = d; await kv('dir', d); await ready();
    } catch (e) { if (e.name !== 'AbortError') msg('Could not use that folder: ' + esc(e.message), 'bad'); }
  };
  $('go').onclick = async () => {
    $('go').disabled = true;
    try {
      if (!(await permitted(dir, true))) { msg('Chrome needs your OK to update the files in that folder. Click Update now again and choose Allow.', 'bad'); $('go').disabled = false; return; }
      if (!(await folderOk(dir))) { dir = null; await kv('dir', null); await ready(); return; }
      const files = Object.keys(L.build.files || {});
      const order = files.filter(f => f !== 'manifest.json').concat(['build.json', 'manifest.json']).filter((f, i, a) => a.indexOf(f) === i);
      const got = {}; let n = 0;
      msg(`Downloading v${newV}…`); bar(0);
      for (const f of order) { got[f] = await getFile(f, (L.build.files || {})[f]); n++; bar(n / order.length * .7); log(`${n} of ${order.length} files downloaded`); }
      if (JSON.parse(new TextDecoder().decode(got['manifest.json'])).version !== L.build.version) throw new Error('GitHub is still putting this version together. Try again in a minute.');
      msg('Saving into your folder…'); n = 0;
      for (const f of order) { await writeFile(dir, f, got[f]); n++; bar(.7 + n / order.length * .3); log(`${n} of ${order.length} files saved`); } // manifest.json last: until it lands, Chrome still sees the old version
      await chrome.storage.local.set({ justUpdated: { from: running, to: L.build.version, at: Date.now() } });
      msg(`Installed v${newV}. Restarting TRUCKR… (this tab closes)`, 'ok');
      setTimeout(() => chrome.runtime.reload(), 600);
    } catch (e) { bar(null); log(''); msg('Update stopped: ' + esc(e.message) + ' Nothing is broken: your current version keeps running.', 'bad'); $('go').disabled = false; }
  };
  await ready();
  if (dir && (await permitted(dir, false))) $('hint').textContent = `Folder: ${dir.name}. Click Update now.`;
})();
