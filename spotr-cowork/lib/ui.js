/* SPOTR (Fide Freight) — shared UI: load bar + review panel (shadow DOM). Used in the inbox and the popup. */
var SPUI = (function () {
  'use strict';
  const F = SP.fmt, esc = F.esc;

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box;font-family:Segoe UI,system-ui,-apple-system,Arial,sans-serif}
  .bar{border:1px solid #f3d3c2;border-left:4px solid #ff5e14;background:#fff7f2;border-radius:8px;padding:8px 10px;margin:8px 0;color:#1b2333;font-size:13px}
  .hdr{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:2px}
  .brand{font-weight:800;color:#1d2026;letter-spacing:.4px}.brand i{font-style:normal;color:#ff5e14}
  .who{color:#4a5568}
  .tag{font-size:11px;padding:1px 6px;border-radius:10px;background:#ffe8dc;color:#8a3410}
  .tag.new{background:#fff3cd;color:#7a5a00}
  .row{display:flex;align-items:center;gap:10px;padding:5px 0;border-top:1px dashed #f1e0d6;flex-wrap:wrap}
  .row:first-of-type{border-top:0}
  .lane{font-weight:600}
  .meta{color:#334;}
  .warn{color:#8a5300;font-size:12px;width:100%}
  .miss{color:#b42318;font-size:12px;width:100%}
  .sp{margin-left:auto;display:flex;gap:10px}
  button{cursor:pointer;border-radius:6px;border:1px solid #ff5e14;background:#ff5e14;color:#fff;font-weight:600;font-size:12px;padding:5px 12px}
  button.ghost{background:#fff;color:#c2410c}
  button:disabled{opacity:.55;cursor:default}
  .status{width:100%;font-size:12px;color:#1d4d1d}.status:empty{display:none}
  .status .bad{color:#b42318}
  .status .hint{color:#6b7280}
  .hint{font-size:11px;color:#1a5d2e;margin:2px 0}
  .bar.quiet{border-left-color:#9aa5b8;background:#f7f8fa;padding:6px 10px}
  .bar.quiet .brand,.bar.quiet .brand i{color:#6b7280}
  .need{color:#b42318;font-weight:600}
  .tgt{color:#6b4e16;background:#fff4d6;border-radius:4px;padding:0 5px}.tgtq{color:#6b4e16}
  .sp a{color:#c2410c;cursor:pointer;font-size:12px;text-decoration:none;align-self:center}
  .sp a:hover{text-decoration:underline}
  .alert{background:#fde8e7;border:1px solid #f4b4ae;color:#8f1d14;border-radius:6px;padding:5px 8px;margin:4px 0;font-size:12px;font-weight:600}
  .okline{background:#eaf6ee;border:1px solid #b7e1c3;color:#1a5d2e;border-radius:6px;padding:5px 8px;margin:4px 0;font-size:12px;font-weight:600}
  details.cov{margin-top:4px;font-size:12px;color:#6b7280}
  details.cov summary{cursor:pointer}
  .crow{display:flex;justify-content:space-between;gap:8px;padding:3px 0 3px 14px}
  .crow a{color:#c2410c;cursor:pointer}
  .why{color:#9aa5b8}
  .qp:empty,.qp[hidden]{display:none}
  .row.tap{cursor:pointer}.row.tap:hover>.lane{color:#c2410c}

  button.board{padding:3px 10px;font-size:12px;border-radius:14px}
  button.board.good{background:#e7f6ec;border-color:#1a7f37;color:#1a7f37}
  button.board.fail{background:#fde8e7;border-color:#b42318;color:#b42318}
  .why2{font-size:12px;margin:0 8px 0 4px}
  .hdr.tog{cursor:pointer;user-select:none;border-radius:6px;margin:-2px -4px 2px;padding:2px 4px}
  .hdr.tog:hover{background:rgba(255,94,20,.07)}
  .hdr.tog:focus-visible{outline:2px solid #ff5e14;outline-offset:1px}
  .chev{display:inline-block;color:#ff5e14;font-size:12px;transition:transform .15s;width:10px}
  .chev.open{transform:rotate(90deg)}
  .count{font-weight:700;color:#1d2026;background:#ffe8dc;border-radius:10px;padding:1px 8px;font-size:12px}
  .peek{color:#6b7280;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:420px}
  .list[hidden]{display:none}
  .sum:empty{display:none}
  .sum{font-size:12px;color:#1d4d1d;padding-top:2px}
  .lane .mi{font-weight:400;color:#6b7280}
  .need input.fac{font:12px Segoe UI,Arial;border:1px solid #f3a77c;border-radius:4px;padding:2px 5px;margin-left:4px}
  .need button{padding:2px 8px}
  .eqwrap{position:relative;display:inline-block}
  select.eqchg{position:absolute;left:50%;top:100%;transform:translate(-50%,-5px);width:18px;height:14px;line-height:13px;font-size:13px;padding:0;margin:0;border:0;outline:0;background:transparent;color:inherit;opacity:.6;appearance:none;-webkit-appearance:none;text-align:center;text-align-last:center;cursor:pointer}
  select.eqchg:hover,select.eqchg:focus{opacity:.9}
  .sp{position:relative}
  .rmx{position:absolute;right:0;top:100%;display:flex;gap:6px;margin-top:2px}
  button.rmb{background:transparent;border:0;padding:0 2px;margin:0;min-width:0;box-shadow:none;color:#d92d20;font-size:11px;font-weight:700;line-height:14px;cursor:pointer;opacity:.85}
  button.rmb:hover{opacity:1;background:transparent;text-decoration:underline}
  button.rmb:disabled{opacity:.4;cursor:default}
  .citywrap{position:relative;display:inline-block}
  button.citychg{position:absolute;left:50%;top:100%;transform:translate(-50%,-5px);width:18px;height:14px;line-height:13px;font-size:13px;padding:0;margin:0;border:0;outline:0;background:transparent;color:inherit;opacity:.6;cursor:pointer;min-width:0;box-shadow:none}
  button.citychg:hover,button.citychg:focus{opacity:.9;background:transparent}
  input.cityin{font:inherit;width:150px;padding:1px 4px;border:1px solid currentColor;border-radius:4px;background:transparent;color:inherit}
  .need select.eqpick{font:12px Segoe UI,Arial;border:1px solid #f3a77c;border-radius:4px;padding:1px 4px;margin-left:4px;max-width:150px}
  .lane .lbl{font-size:10px;font-weight:700;color:#c2410c;background:#ffe8dc;border-radius:4px;padding:1px 5px;letter-spacing:.3px}
  .qp{width:100%}
  .rv .tabs{display:flex;gap:4px;margin-bottom:6px;flex-wrap:wrap}
  .rv .tabs button{background:#fff;color:#4a5568;border:1px solid #d6dbe4;padding:2px 10px;font-weight:600;border-radius:12px}
  .rv .tabs button.on{background:#1d2026;border-color:#1d2026;color:#fff}
  .rv .tabs button:disabled{opacity:.35}
  .rv .tabs button.picked:not(.on){border-color:#ff5e14;color:#c2410c}
  .rv .tabs button.datlink{background:#0046e0;border-color:#0046e0;color:#fff}
  .rv table{border-collapse:collapse;width:100%;font-size:12px}
  .rv th{font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:.4px;text-align:left;padding:2px 6px;border-bottom:1px solid #eef1f6}
  .rv td{padding:3px 6px;border-bottom:1px solid #f4f5f8;white-space:nowrap}
  .rv tr.pick{cursor:pointer}.rv tr.pick:hover td{background:#fff7f2}
  .rv tr.sel td{background:#ffe8dc;font-weight:700}
  .rv td.tot{font-weight:700;color:#1d2026}
  .rv .na td{color:#b8bfcc;cursor:default}
  .rv .fc td{border-top:1px dashed #e3d6cd}
  .src.pk{cursor:pointer;border-radius:5px;padding:1px 5px}.src.pk:hover{background:#ffe8dc}.src.pk.on{background:#ffe8dc;outline:1px solid #ff5e14}
  .rv .best{font-size:9px;background:#1d2026;color:#fff;border-radius:6px;padding:0 5px;margin-left:4px;font-weight:600}
  .qbox{margin:4px 0 2px;padding:7px 9px;border:1px solid #f3d3c2;background:#fff;border-radius:7px;font-size:12px}
  .qbox .srcs{display:flex;flex-wrap:nowrap;gap:6px 12px;margin-bottom:6px;overflow-x:auto;scrollbar-width:thin}
  .qbox .srcs .src{white-space:nowrap;flex:0 0 auto}
  .qbox .src b{color:#1d2026}
  .qbox .bad{color:#b42318}
  .qbox .qwait{color:#6b7280}
  .qrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .qrow label{font-weight:700;color:#1d2026;display:flex;align-items:center;gap:3px}
  .qin{width:92px;font-size:14px;font-weight:700;padding:3px 6px;border:1px solid #ff5e14;border-radius:5px;color:#1d2026}
  .qbox .hint,.qmsg{color:#6b7280}
  .qmsg:empty{display:none}
  .qmsg{margin-top:4px;color:#1a7f37}
  .ovl{position:fixed;inset:0;background:rgba(10,20,40,.45);z-index:2147483646;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:30px 12px}
  .modal{background:#fff;border-radius:10px;width:min(860px,100%);padding:16px 18px;color:#1b2333;font-size:13px;box-shadow:0 10px 40px rgba(0,0,0,.3)}
  .modal h2{margin:0 0 4px;font-size:17px}
  .modal h3{margin:14px 0 6px;font-size:13px;color:#ff5e14;text-transform:uppercase;letter-spacing:.5px}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
  .grid.c3{grid-template-columns:repeat(3,1fr)}
  label.f{display:flex;flex-direction:column;gap:3px;font-size:11px;color:#4a5568}
  label.f input,label.f select,label.f textarea{font-size:13px;padding:5px 7px;border:1px solid #c3cbd9;border-radius:5px;color:#111;background:#fff}
  label.f textarea{min-height:52px;resize:vertical}
  .span2{grid-column:span 2}.span4{grid-column:span 4}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chips label{display:flex;gap:4px;align-items:center;border:1px solid #c3cbd9;border-radius:14px;padding:2px 8px;font-size:12px}
  .foot{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:14px}
  .foot .left{margin-right:auto;display:flex;gap:12px;align-items:center}
  .src{font-size:11px;color:#6b7280}
  @media (max-width:640px){.grid{grid-template-columns:1fr 1fr}}

  /* ---- Obsidian (CLOSR look) with Fide orange ---- */
  .bar{--ob-bg:#1f1f1e;--ob-panel:#2a2927;--ob-raise:#33322f;--ob-line:#3b3a37;--ob-fg:#f3f1ec;--ob-muted:#a9a69e;--fide:#ff5e14;--fide-hi:#ff8a4c;--fide-soft:rgba(255,94,20,.14);--ok:#4ac26b;--ok-soft:rgba(74,194,107,.12);--bad:#ff6b6b;--bad-soft:rgba(229,72,77,.14);--gold:#f5b800}
  .bar{background:var(--ob-bg);border:1px solid var(--ob-line);border-left:4px solid var(--fide);border-radius:10px;color:var(--ob-fg);box-shadow:0 4px 18px rgba(0,0,0,.28)}
  .brand{color:var(--ob-fg)}.brand i{color:var(--fide)}
  .who,.meta,.lane .mi,.peek,.why,.src,details.cov,.status .hint,.qbox .hint,.qmsg:not(:empty),.qbox .qwait{color:var(--ob-muted)}
  .lane{color:var(--ob-fg)}
  .tag,.count{background:var(--fide-soft);color:var(--fide-hi)}
  .tag.new{background:rgba(245,184,0,.14);color:var(--gold)}
  .row{border-top:1px solid var(--ob-line)}
  .warn{color:var(--gold)}.miss,.need,.status .bad,.qbox .bad{color:var(--bad)}
  .status,.sum,.hint{color:var(--ok)}
  button{background:var(--fide);border-color:var(--fide);color:#fff;border-radius:8px}
  button:hover:not(:disabled){background:var(--fide-hi);border-color:var(--fide-hi)}
  button.ghost{background:transparent;color:var(--fide-hi);border-color:var(--fide)}
  button.ghost:hover:not(:disabled){background:var(--fide-soft);color:var(--fide-hi)}
  button.board.good{background:var(--ok-soft);border-color:var(--ok);color:var(--ok)}
  button.board.fail{background:var(--bad-soft);border-color:var(--bad);color:var(--bad)}
  .bar.quiet{background:var(--ob-panel);border-left-color:#6b6a65}
  .bar.quiet .brand,.bar.quiet .brand i{color:var(--ob-muted)}
  .tgt{background:rgba(245,184,0,.14);color:var(--gold)}.tgtq{color:var(--gold)}
  .sp a,.crow a{color:var(--fide-hi)}
  .alert{background:var(--bad-soft);border-color:rgba(229,72,77,.45);color:#ffb3b3}
  .okline{background:var(--ok-soft);border-color:rgba(74,194,107,.4);color:var(--ok)}
  .hdr.tog:hover{background:var(--fide-soft)}
  .row.tap:hover>.lane{color:var(--fide-hi)}
  /* a load line lights up under the mouse, presses in when clicked, and stays lit while its quote is open */
  .row{border-radius:8px;transition:background-color .15s,box-shadow .15s,transform .08s;margin:0 -6px;padding-left:6px;padding-right:6px}
  .row:hover:not(:has(.qp:hover)){background:var(--fide-soft);box-shadow:inset 3px 0 0 var(--fide)}
  .row.tap:active{transform:scale(.995);background:rgba(255,94,20,.22)}
  .row:has(> .qp:not([hidden]):not(:empty)){background:rgba(255,94,20,.08);box-shadow:inset 3px 0 0 var(--fide)}
  .row:has(> .qp:not([hidden]):not(:empty))>.lane{color:var(--fide-hi)}
  .row .qp{cursor:default}
  .lane .lbl{background:var(--fide-soft);color:var(--fide-hi)}
  select.eqchg{background:transparent;color:var(--ob-fg)}
  select.eqchg option{background:var(--ob-panel);color:var(--ob-fg)}
  .need select.eqpick{background:var(--ob-panel);color:var(--ob-fg);border-color:var(--fide)}
  .need input.fac,.qin{background:var(--ob-panel);color:var(--ob-fg);border-color:var(--fide)}
  .qbox{background:var(--ob-panel);border-color:var(--ob-line)}
  .qbox .src b,.qrow label,.rv td.tot{color:var(--ob-fg)}
  .src.pk:hover,.src.pk.on{background:var(--fide-soft)}
  .rv .tabs button{background:var(--ob-raise);color:var(--ob-muted);border-color:var(--ob-line)}
  .rv .tabs button.on{background:var(--fide);border-color:var(--fide);color:#fff}
  .rv .tabs button.picked:not(.on){border-color:var(--fide);color:var(--fide-hi)}
  .rv .tabs button.datlink{background:#0046e0;border-color:#0046e0;color:#fff}
  .rv th{color:var(--ob-muted);border-bottom-color:var(--ob-line)}
  .rv td{border-bottom-color:var(--ob-line);color:var(--ob-fg)}
  .rv tr.pick:hover td{background:var(--ob-raise)}
  .rv tr.sel td{background:var(--fide-soft)}
  .rv .na td{color:#6b6a65}
  .rv .fc td{border-top-color:var(--ob-line)}
  .rv .best{background:var(--fide);color:#fff}
  .ovl{background:rgba(0,0,0,.6)}
  .modal{background:var(--ob-bg);color:var(--ob-fg);border:1px solid var(--ob-line);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.5);--ob-bg:#1f1f1e;--ob-panel:#2a2927;--ob-line:#3b3a37;--ob-fg:#f3f1ec;--ob-muted:#a9a69e;--fide:#ff5e14;--fide-hi:#ff8a4c}
  .modal h3{color:var(--fide)}
  .modal label.f{color:var(--ob-muted)}
  .modal label.f input,.modal label.f select,.modal label.f textarea{background:var(--ob-panel);color:var(--ob-fg);border-color:var(--ob-line)}
  .modal label.f input:focus,.modal label.f select:focus,.modal label.f textarea:focus{outline:none;border-color:var(--fide)}
  .modal .chips label{border-color:var(--ob-line)}
  .modal button{background:var(--fide);border-color:var(--fide);color:#fff;border-radius:8px}
  .modal button.ghost{background:transparent;color:var(--fide-hi)}
  .modal .src{color:var(--ob-muted)}
  `;

  const locStr = l => l.state ? `${l.city}, ${l.state}` : l.city;
  // a city with a small ▾ under it: fix a pickup/delivery SPOTR read wrong (Oxnard, CA read as St Joseph, MI)
  const cityHtml = (L, i, k) => `<span class="citywrap" data-cw="${i}:${k}">${esc(locStr(L[k]))}<button type="button" class="citychg" data-citychg="${i}:${k}" title="Wrong ${k === 'origin' ? 'pickup' : 'delivery'} city? Fix it: SPOTR remembers it for this customer's lane" aria-label="Fix city">▾</button></span>`;
  const kLbs = w => w ? (w >= 1000 ? Math.round(w / 100) / 10 + 'k' : w + ' lbs') : '';

  function summary(store, L) {
    const eq = SP.eqName(store.settings, L.equipment);
    return [
      eq ? `<span class="eqwrap"><b>${esc(eq)}</b>${L.length ? ' ' + esc(L.length) + "'" : ''}<select class="eqpick eqchg" data-eqpick="${esc(L.key || '')}" title="Change the trailer: SPOTR remembers it for this customer" aria-label="Change trailer"><option value="">▾</option>${(store.settings.equipment || []).map(e => `<option value="${esc(e.key)}" ${e.key === L.equipment ? 'disabled' : ''}>${esc(e.name)}</option>`).join('')}</select></span>` : `<span class="need">Trailer? <select class="eqpick" data-eqpick="${esc(L.key || '')}" title="Pick the trailer: SPOTR remembers it for this customer"><option value="">pick…</option>${(store.settings.equipment || []).map(e => `<option value="${esc(e.key)}">${esc(e.name)}</option>`).join('')}</select></span>`,
      L.weight ? esc(kLbs(L.weight)) : '',
      L.rate ? `<b>${esc(F.money(L.rate))}</b>` : '',
      !L.rate && L.targetRate ? `<span class="tgt" title="The customer's target: just for you, not posted on the boards">target ${esc(F.money(L.targetRate))} · no rate posted</span>` : ''
    ].filter(Boolean).join(' · ');
  }
  const timeStr = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  /** Render the bar for one email: open loads with a Spot Post button; covered loads tucked away. */
  // Quad: the customer's own target (never posted) next to what the market pays a carrier
  function tgtHint(L, carrier, ctx, prof) {
    if (!L.noPostRate || !L.targetRate || !carrier) return '';
    const name = ((prof) || (ctx && ctx.sender && store0 && SP.findProfile(store0, ctx.sender).profile) || {}).name || 'Customer';
    const room = L.targetRate - carrier;
    return `<div class="hint tgtq"><b>${esc(name)} target ${esc(F.money(L.targetRate))}</b> vs market carrier ${esc(F.money(carrier))}: ${room >= 0 ? `${esc(F.money(room))} room (${esc(Math.round(room / L.targetRate * 100))}% margin if covered at market)` : `${esc(F.money(-room))} under market, coverage will be tight`}</div>`;
  }
  let store0 = null;
  function mount(host, ctx) {
    store0 = ctx.store;
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const { store, sender } = ctx;
    const loads = ctx.loads;
    const known = SP.findProfile(store, sender);
    const p = known.profile;
    const needsReview = L => L.missing.length > 0 ||
      (!p && store.settings.reviewUnknownSenders) || (p && store.settings.reviewKnownSenders);
    const open = loads.map((L, i) => ({ L, i })).filter(x => x.L.status !== 'covered');
    const covered = loads.map((L, i) => ({ L, i })).filter(x => x.L.status === 'covered');
    // already up on the boards (from this email or an earlier copy of the same load)
    const postedH = L => (store.history || []).find(x => (x.key === L.key || (L.loadId && x.load && String(x.load.loadId || "") === String(L.loadId))) && !x.twin && !x.replaced && !x.removed && x.sites && x.sites.some(z => z.posted) && Date.now() - new Date(x.at) < 3 * 864e5);
    const unposted = open.filter(x => !postedH(x.L));
    // small red ✕ DAT / ✕ TS under the buttons: take this load off that board (only where it's up)
    const rmX = (L, i) => { const h = postedH(L); const up = h ? h.sites.filter(z => z.posted && !z.pulled).map(z => z.site) : [];
      return up.length ? `<span class="rmx">${up.map(st => `<button class="rmb" data-rm="${i}:${st}" title="Take this load off ${st === 'dat' ? 'DAT' : 'Truckstop'}">✕ ${st === 'dat' ? 'DAT' : 'TS'}</button>`).join('')}</span>` : ''; };
    const takeDown = covered.filter(x => x.L.postedAt);
    const who = sender.name || (p && p.name) || sender.email || '';

    const multi = loads.length > 1;
    if (host._expanded == null) host._expanded = false;           // multi-load emails start folded up
    const reopenI = UI_REOPEN && Date.now() - UI_REOPEN.at < 10000 && !(host._reopened === UI_REOPEN.at && host._reopenN >= 3) ? loads.findIndex(x => x.key === UI_REOPEN.key) : -1;
    if (reopenI >= 0) host._expanded = true; // you just changed a trailer: keep SPOTR open on that lane
    const isOpen = !multi || host._expanded;
    const laneWord = open.some(x => x.L.quoteRequest) || (p && p.quoteOnly) ? 'lanes' : 'loads';
    root.innerHTML = `<style>${CSS}</style>
      <div class="bar ${open.length ? '' : 'quiet'}">
        <div class="hdr ${multi ? 'tog' : ''}" ${multi ? 'data-toggle role="button" tabindex="0" aria-expanded="' + isOpen + '"' : ''}>
          ${multi ? `<span class="chev ${isOpen ? 'open' : ''}">▸</span>` : ''}
          <span class="brand">SPOT<i>R</i></span>

          ${!p && !open.some(x => x.L.smartRead) ? '<span class="tag new">New</span>' : ''}
          ${!open.length ? '<span class="who">· All loads covered</span>' : ''}
          ${multi && open.length ? `<span class="count">${open.length} ${laneWord}${covered.length ? ` · ${covered.length} covered` : ''}</span>` : ''}
          ${multi && !isOpen ? `<span class="peek">${esc(open.slice(0, 2).map(x => `${x.L.origin.city} → ${x.L.dest.city}`).join(', '))}${open.length > 2 ? ', …' : ''}</span>` : ''}
          <span class="sp">${open.length > 1 && !open.some(x => x.L.quoteRequest) && unposted.length ? `<button data-all>${unposted.length === open.length ? `Post all ${open.length}` : `Post ${unposted.length} not posted`}</button>` : ''}${open.length > 1 && open.every(x => useRV(p, x.L)) && (open.some(x => x.L.quoteRequest) || (p && p.quoteOnly)) ? `<button class="ghost" data-qall>Quote all ${open.length}</button><button data-replyall ${ctx.onReply ? '' : 'hidden'}>Reply with quotes</button>` : ''}</span>
        </div>
        ${takeDown.map(({ L }) => takeDownLine(store, L)).join('')}
        <div class="list" ${isOpen ? '' : 'hidden'}>
        ${open.map(({ L, i }) => `
          <div class="row tap" data-i="${i}" title="Click to get rates for this lane">
            <span class="lane">${L.ref ? '#' + esc(L.ref) + ' ' : ''}${cityHtml(L, i, 'origin')} → ${cityHtml(L, i, 'dest')} <span class="mi" data-mi="${i}">${L.miles ? '· ' + esc(L.miles.toLocaleString()) + ' mi' : ''}</span></span>
            ${L.origin.facility && !L.origin.state ? `<span class="need">Where is ${esc(L.origin.facility)}? <input class="fac" data-fac="${i}" placeholder="City, ST" size="14"> <button class="ghost" data-facgo="${i}">Save</button></span>` : ''}
            <span class="meta">${summary(store, L)}</span>
            <span class="sp">${L.sprinterAsk && (!SP.EDITION.cowork || ((store.settings || {}).sprinterContact || {}).email) ? `<button class="ghost" data-sprint="${i}" title="Email ${esc(((store.settings || {}).sprinterContact || {}).first || 'Mason')} at Fox Carriers for a sprinter van rate: subject and message filled in, you hit Send">Sprinter ✉</button>` : ''}${!(p && !p.ignore) && L.quoteRequest && !L.smartRead ? `<button data-quote="${i}" title="Get market rates and draft a quote">Quote</button>` : `<button class="ghost" data-quote="${i}" title="Get market rates and draft a quote">Quote</button><button data-post="${i}">Spot Post</button>`}${rmX(L, i)}</span>
            ${L.warnings.map(w => `<div class="warn">${esc(w)}</div>`).join('')}${(L.autoFixed || []).length ? `<div class="hint" title="SPOTR fixed this the way you corrected it before">✓ Auto-fixed: ${esc(L.autoFixed.join(' · '))}</div>` : ''}
            <div class="status" data-status="${i}"></div>
            <div class="qp" data-qp="${i}"></div>
          </div>`).join('')}
        ${covered.length ? `<details class="cov"><summary>${covered.length} covered, hidden</summary>
          ${covered.map(({ L, i }) => `<div class="crow"><span>${L.ref ? '#' + esc(L.ref) + ' ' : ''}${esc(locStr(L.origin))} → ${esc(locStr(L.dest))} <span class="why">${esc(L.statusWhy)}</span></span><a data-uncov="${i}">Not covered</a></div>`).join('')}</details>` : ''}
        </div>
      </div>`;

    const tg = root.querySelector('[data-toggle]');
    if (tg) {
      // fold/unfold in place (keeps any posting results or quotes you already have on screen)
      const flip = e => {
        if (e.target.closest('button, a')) return;
        host._expanded = !host._expanded;
        root.querySelector('.list').hidden = !host._expanded;
        root.querySelector('.chev').classList.toggle('open', host._expanded);
        const pk = root.querySelector('.peek'); if (pk) pk.style.display = host._expanded ? 'none' : '';
        tg.setAttribute('aria-expanded', host._expanded);
      };
      tg.addEventListener('click', flip);
      tg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(e); } });
    }

    root.querySelectorAll('[data-post]').forEach(b => b.addEventListener('click', async ev => {
      const i = +b.dataset.post, L = loads[i];
      // already posted recently? ask once before posting the same load again
      if (!b.dataset.again) {
        const h = ((await SP.getAll()).history || []).find(x => x.key === L.key && Date.now() - new Date(x.at) < 12 * 3600e3 && (x.sites || []).some(s => s.posted));
        if (h) { b.dataset.again = '1'; const t = b.textContent; b.textContent = `Posted ${timeStr(h.at)} · post again?`; setTimeout(() => { delete b.dataset.again; b.textContent = t; }, 5000); return; }
      }
      if (b.dataset.again) L.postAgain = true; // you asked to post it again
      delete b.dataset.again;
      if (ev.shiftKey || needsReview(L)) openReview(root, store, L, final => doPost(root, [final], [L], [i]));
      else doPost(root, [L], [L], [i]);
    }));
    root.querySelectorAll('[data-review]').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.review;
      openReview(root, store, loads[i], final => doPost(root, [final], [loads[i]], [i]));
    }));
    if (open.length) chrome.runtime.sendMessage({ type: 'WARM' }).catch(() => {});
    // moving the mouse onto the bar readies the board sign-ins too, so Quote answers right away even on an email that's been open a while
    if (open.length && !host._warmHover) { host._warmHover = true; host.addEventListener('mouseenter', () => { chrome.runtime.sendMessage({ type: 'WARM' }).catch(() => {}); }); }
    if (!host._prefetched && open.some(x => useRV(p, x.L) && (x.L.quoteRequest || (p && p.quoteOnly)))) {
      host._prefetched = true;
      const q = open.filter(x => useRV(p, x.L)).map(x => x.L);
      [0, 1, 2, 3].forEach(async () => { while (q.length) { const L = q.shift(); await chrome.runtime.sendMessage({ type: 'RATEVIEW', load: L }).catch(() => {}); } });
    }
    open.forEach(({ L, i }) => {
      const h = postedH(L) || (store.history || []).find(x => x.key === L.key && !x.twin && x.sites && Date.now() - new Date(x.at) < 3 * 864e5);
      const s = root.querySelector(`[data-status="${i}"]`);
      if (h && s && !s.textContent) renderBoards(s, h.sites.filter(x => !(x.site === 'truckstop' && SP.vanNoTs(h.load || L))), h.at, site => chrome.runtime.sendMessage({ type: 'RETRY_SITE', site, at: h.at, key: h.key, load: Object.assign({}, h.load || L, { srcFp: h.srcFp || SP.loadFp(L) }) }));
    });
    // fill in mileage next to each lane
    open.forEach(({ L, i }) => {
      if (L.miles) return;
      chrome.runtime.sendMessage({ type: 'MILES', origin: L.origin, dest: L.dest }).then(r => {
        if (r && r.miles) { L.miles = r.miles; const s = root.querySelector(`[data-mi="${i}"]`); if (s) s.textContent = '· ' + r.miles.toLocaleString() + ' mi'; }
      }).catch(() => {});
    });
    const qall = root.querySelector('[data-qall]');
    if (qall) qall.addEventListener('click', async ev => {
      ev.stopPropagation();
      if (!host._expanded) { host._expanded = true; root.querySelector('.list').hidden = false; const c = root.querySelector('.chev'); if (c) c.classList.add('open'); const pk = root.querySelector('.peek'); if (pk) pk.style.display = 'none'; }
      qall.disabled = true;
      const q = open.slice(); // 4 lanes at a time
      await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) { const { L, i } = q.shift(); await runRateView(root, store, p || {}, L, i, host, ctx); } }));
      qall.disabled = false;
    });
    const rall = root.querySelector('[data-replyall]');
    if (rall) rall.addEventListener('click', async ev => {
      ev.stopPropagation();
      const text = quoteReplyText(loads, host._quotes || {});
      if (!text) { rall.textContent = 'Quote a lane first'; setTimeout(() => { rall.textContent = 'Reply with quotes'; }, 2500); return; }
      const ok = await ctx.onReply(text);
      if (!ok) { try { await navigator.clipboard.writeText(text); } catch (e) { /* */ } rall.textContent = 'Copied. Paste into your reply'; setTimeout(() => { rall.textContent = 'Reply with quotes'; }, 4000); }
    });
    // a facility the email names without a city ("from AmLum"): ask once, remember for this customer
    root.querySelectorAll('[data-facgo]').forEach(b => {
      const i = +b.dataset.facgo, inp = root.querySelector(`[data-fac="${i}"]`);
      const go = async () => {
        const loc = SP.parseCityState(inp.value);
        if (!loc) { inp.style.borderColor = '#b42318'; inp.placeholder = 'e.g. Lakewood, NJ'; return; }
        const L = loads[i], name = L.origin.facility;
        await SP.saveFacility(sender, name, loc);
        loads.forEach(x => { if (x.origin.facility === name) { x.origin = Object.assign({}, loc); if (x.stops) x.stops.picks = [x.origin]; } });
        mount(host, ctx);
      };
      b.addEventListener('click', ev => { ev.stopPropagation(); go(); });
      inp.addEventListener('click', ev => ev.stopPropagation());
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
    });
    // "Trailer?": pick it once and it's saved for this customer (every later email from them uses it, quotes and posts)
    root.querySelectorAll('[data-eqpick]').forEach(sel => {
      sel.addEventListener('click', ev => ev.stopPropagation());
      sel.addEventListener('change', async ev => {
        ev.stopPropagation(); const key = sel.value; if (!key) return;
        const eqDef = (store.settings.equipment || []).find(e => e.key === key) || {};
        const L0 = loads.find(x => (x.key || '') === sel.dataset.eqpick) || loads.find(x => !x.equipment);
        const was = L0 ? L0.equipment : '';
        const oldDef = (store.settings.equipment || []).find(e => e.key === was) || {};
        await SP.saveCustomerEquipment((L0 && L0.sender) || sender, key, eqDef.length);
        loads.forEach(x => { if (x === L0 || !x.equipment || (was && x.equipment === was)) {
          const keepLen = x.length && x.lengthFromEmail; // a length the email gave stays; a trailer's default length follows the trailer
          x.equipment = key; x.eqSource = 'customer (you picked)';
          if (!keepLen && (!x.length || Number(x.length) === Number(oldDef.length))) x.length = eqDef.length || x.length;
          x.alsoEquipment = (x.alsoEquipment || []).filter(e => e !== key);
        } });
        if (host._quotes) host._quotes = {}; // re-quote with the new trailer
        if (L0) UI_REOPEN = { key: L0.key, at: Date.now() }; host._expanded = true;
        mount(host, ctx);
      });
    });
    root.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', async ev => {
      ev.stopPropagation();
      const [ii, site] = b.dataset.rm.split(':'); const L = loads[+ii]; const h = postedH(L); if (!h) return;
      const name = site === 'dat' ? 'DAT' : 'Truckstop';
      b.disabled = true; b.textContent = '…';
      const st = root.querySelector(`[data-status="${ii}"]`);
      let r; try { r = await chrome.runtime.sendMessage({ type: 'REMOVE_SITE', at: h.at, key: h.key, site }); } catch (e) { r = { ok: false, error: e.message }; }
      if (r && r.ok) { const z = h.sites.find(x => x.site === site); if (z) z.pulled = true; b.remove(); if (st) renderBoards(st, h.sites.filter(x => !(x.site === 'truckstop' && SP.vanNoTs(h.load || L))), h.at, null); }
      else { b.disabled = false; b.textContent = `✕ ${site === 'dat' ? 'DAT' : 'TS'}`; if (st) st.innerHTML = `<span class="bad">Couldn't take it off ${name}: ${esc((r && r.error) || 'no response')}</span>`; }
    }));
    root.querySelectorAll('[data-citychg]').forEach(b => {
      b.addEventListener('click', ev => {
        ev.stopPropagation(); ev.preventDefault();
        const [ii, k] = b.dataset.citychg.split(':'); const L = loads[+ii]; const wrap = b.parentElement; if (!L || !wrap) return;
        const was = locStr(L[k]);
        wrap.innerHTML = `<input class="cityin" value="${esc(was)}" placeholder="City, ST" title="City, ST (ZIP optional). Enter to save, Esc to cancel">`;
        const inp = wrap.querySelector('input'); let done = false;
        ['click', 'mousedown', 'keyup', 'keypress'].forEach(e => inp.addEventListener(e, x => x.stopPropagation()));
        const finish = async ok => {
          if (done) return; done = true;
          const v = SP.parseCityState(inp.value.replace(/\s*,\s*/, ', ').replace(/,\s*([A-Za-z]{2})\s*,?\s*(\d{5})$/, ', $1 $2'));
          if (!ok || !v || `${v.city}, ${v.state}` === was && (!v.zip || v.zip === L[k].zip)) { mount(host, ctx); return; }
          const other = k === 'origin' ? 'dest' : 'origin';
          await SP.saveLocationFix(L.sender || sender, k, L[k].state ? `${L[k].city}, ${L[k].state}` : '', L[other] && L[other].state ? `${L[other].city}, ${L[other].state}` : '', v);
          L[k] = { city: v.city, state: v.state, zip: v.zip || '' }; L.miles = null;
          (L.autoFixed = L.autoFixed || []).push(`${k === 'origin' ? 'Pickup' : 'Delivery'}: ${was} → ${v.city}, ${v.state}`);
          if (host._quotes) host._quotes = {}; // re-quote on the right lane
          UI_REOPEN = { key: L.key, at: Date.now() }; host._expanded = true;
          mount(host, ctx);
        };
        inp.addEventListener('keydown', x => { x.stopPropagation(); if (x.key === 'Enter') { x.preventDefault(); finish(true); } else if (x.key === 'Escape') finish(false); });
        inp.addEventListener('blur', () => finish(true));
        inp.focus(); inp.select();
      });
    });
    // a city the email gave without its state ("pickup in Peotone"): look the state up
    open.forEach(({ L }) => ['origin', 'dest'].forEach(k => {
      const l = L[k]; if (l.state || l.facility || l._asked) return; l._asked = true;
      chrome.runtime.sendMessage({ type: 'CITYSTATE', city: l.city }).then(r => { if (r && r.state) { l.state = r.state; if (r.zip && !l.zip) l.zip = r.zip; mount(host, ctx); } }).catch(() => {});
    }));
    // click a lane to open / fold its quote, like the main drop-down
    root.querySelectorAll('.row[data-i]').forEach(r => r.addEventListener('click', ev => {
      // clicks inside a lane's quote box (timeframe rows, filter tabs) never fold it; the row you clicked may already be redrawn, so check the click's path
      if (ev.composedPath().some(n => n && n.nodeType === 1 && (n.matches('[data-qp], button, input, a, label, [data-status]')))) return;
      if (!ev.target.isConnected) return;
      const i = +r.dataset.i, qp = root.querySelector(`[data-qp="${i}"]`);
      if (!qp) return;
      if (qp.firstChild) { qp.hidden = !qp.hidden; r.classList.toggle('folded', qp.hidden); return; }
      const b = root.querySelector(`[data-quote="${i}"]`); if (b) b.click();
    }));
    // "cheapest way possible": one click opens an Outlook email to the sprinter carrier with everything filled in
    root.querySelectorAll('[data-sprint]').forEach(b => b.addEventListener('click', ev => {
      ev.stopPropagation();
      const L = loads[+b.dataset.sprint]; const m = SP.sprinterEmail(store, L);
      const base = /outlook\.office365\.com$/.test(location.hostname) ? 'https://outlook.office365.com' : /outlook\.cloud\.microsoft$/.test(location.hostname) ? 'https://outlook.cloud.microsoft' : 'https://outlook.office.com';
      try { chrome.storage.local.set({ sprintFont: { at: Date.now(), subject: m.subject } }); } catch (e) {} // the compose window sets the message in Aptos 12
      window.open(`${base}/mail/deeplink/compose?to=${encodeURIComponent(m.to)}&subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`, '_blank', 'popup,width=900,height=760');
      const st = root.querySelector(`[data-status="${b.dataset.sprint}"]`); if (st) st.textContent = `Email to ${m.to} opened: "${m.subject}". Review it and hit Send.`;
    }));
    root.querySelectorAll('[data-quote]').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.quote, L = loads[i];
      if (!L.origin.state || !L.dest.state) { const f = root.querySelector(`[data-fac="${i}"]`); if (f) { f.focus(); f.style.borderColor = '#b42318'; } return; }
      const qp0 = root.querySelector(`[data-qp="${i}"]`);
      if (qp0 && qp0.firstChild && qp0.hidden) { qp0.hidden = false; const r = b.closest('.row'); if (r) r.classList.remove('folded'); return; }
      if (useRV(p, L)) { runRateView(root, store, p, L, i, host, ctx); return; }
      if (!L.equipment) openReview(root, store, L, final => { loads[i] = final; runQuote(root, store, final, i, ctx); }, 'Get rates');
      else runQuote(root, store, L, i, ctx);
    }));
    const nl = root.querySelector('[data-notload]');
    if (nl) nl.addEventListener('click', async () => { await SP.ignoreSender(sender); host.remove(); });
    root.querySelectorAll('[data-cov]').forEach(b => b.addEventListener('click', async () => {
      const L = loads[+b.dataset.cov];
      L.status = 'covered'; L.statusWhy = 'you marked it covered';
      await SP.teachStatus(L, 'covered');
      mount(host, ctx);
    }));
    root.querySelectorAll('[data-uncov]').forEach(b => b.addEventListener('click', async () => {
      const L = loads[+b.dataset.uncov];
      L.status = 'available'; L.statusWhy = ''; delete L.postedAt;
      await SP.teachStatus(L, 'available');
      mount(host, ctx);
    }));
    const all = root.querySelector('[data-all]');
    if (all) all.addEventListener('click', () => {
      const firstBad = (unposted.length ? unposted : open).find(x => needsReview(x.L));
      if (firstBad) { openReview(root, store, firstBad.L, final => { loads[firstBad.i] = Object.assign(final, { missing: [] }); mount(host, ctx); }); return; }
      if (!host._expanded) { host._expanded = true; root.querySelector('.list').hidden = false; root.querySelector('.chev').classList.add('open'); const pk = root.querySelector('.peek'); if (pk) pk.style.display = 'none'; }
      const todo = unposted.length ? unposted : open; // only the loads that aren't up yet
      doPost(root, todo.map(x => x.L), todo.map(x => x.L), todo.map(x => x.i));
    });
    // after a trailer change: reopen that lane's quote with the new trailer's rates
    if (reopenI >= 0) { host._reopenN = host._reopened === UI_REOPEN.at ? (host._reopenN || 0) + 1 : 1; host._reopened = UI_REOPEN.at; const qb = root.querySelector(`[data-quote="${reopenI}"]`); if (qb) setTimeout(() => qb.click(), 0); }
  }
  let UI_REOPEN = null;

  // ✓ DAT / ✗ Truckstop as buttons: click to open that board's posted loads
  const BOARD_PAGES = { dat: 'https://one.dat.com/my-shipments', truckstop: 'https://main.truckstop.com/app/post/loads/manage#loads/loads' };
  // retry: posts the load to just that board (the other board's post is left alone)
  function renderBoards(el, sites, at, retry) {
    el.innerHTML = (at ? `<span class="hint">Posted ${esc(timeStr(at))}</span> ` : '') + sites.map(x => {
      const label = x.site === 'dat' ? 'DAT' : 'Truckstop';
      if (x.pulled) return `<button class="board" data-board="${x.site}" title="You took this load off ${label}">– ${label} · removed</button>`;
      const good = x.ok && x.posted;
      const why = good ? ((x.missed || []).length ? 'Posted. Skipped: ' + x.missed.join(', ') : 'Posted. Click to open') : (x.postError || x.error || ('Missing: ' + (x.missed || []).join(', ')));
      if (!good && retry) return `<button class="board fail" data-retry="${x.site}" title="${esc(why)}">✗ ${label} · Post now</button><span class="bad why2">${esc(why)}</span>`;
      return `<button class="board ${good ? 'good' : 'fail'}" data-board="${x.site}" title="${esc(why)}">${good ? '✓' : '✗'} ${label}</button>${good ? '' : `<span class="bad why2">${esc(why)}</span>`}`;
    }).join(' ');
    el.querySelectorAll('[data-board]').forEach(b => b.addEventListener('click', () => window.open(BOARD_PAGES[b.dataset.board], '_blank')));
    el.querySelectorAll('[data-retry]').forEach(b => b.addEventListener('click', async () => {
      const site = b.dataset.retry; b.disabled = true; b.textContent = `Posting to ${site === 'dat' ? 'DAT' : 'Truckstop'}…`;
      let r; try { r = await retry(site); } catch (e) { r = { error: e.message }; }
      if (r && r.entry) renderBoards(el, r.entry.sites, r.entry.at, retry);
      else { b.disabled = false; b.textContent = '✗ Retry'; const w = el.querySelector('.why2'); if (w) w.textContent = (r && r.error) || 'No response'; }
    }));
  }

  // covered load you had posted: show whether SPOTR took it down
  function takeDownLine(store, L) {
    const lane = `${L.ref ? '#' + esc(L.ref) + ' ' : ''}${esc(locStr(L.origin))} → ${esc(locStr(L.dest))}`;
    const h = SP.findPost(store.history, L) || (store.history || []).find(x => (x.key === L.key || (L.postedKey && x.key === L.postedKey)) && x.removed);
    const name = s => s === 'dat' ? 'DAT' : 'Truckstop';
    if (h && h.removed) {
      const bad = h.removed.sites.filter(x => !x.ok);
      if (!bad.length) return `<div class="okline">${lane} is covered. Taken down from ${h.removed.sites.map(x => name(x.site)).join(' + ')} at ${esc(timeStr(h.removed.at))}.</div>`;
      const signIn = bad.every(x => /sign[ -]?in|log ?in|stale|hiccup|in time|no response|notready/i.test(x.error || ''));
      if (signIn) return `<div class="alert">${lane} is covered. ${bad.map(x => name(x.site)).join(' + ')} signed you out, so it's still posted there. SPOTR takes it down on its own as soon as you open ${bad.map(x => name(x.site)).join(' / ')} in a Chrome tab and sign in.</div>`;
      return `<div class="alert">${lane} is covered. Couldn't take it down on ${bad.map(x => `${name(x.site)} (${esc(x.error)})`).join(', ')}. Remove it there.</div>`;
    }
    if (store.settings.syncBoards === false) return `<div class="alert">${lane} is covered. You posted it at ${esc(timeStr(L.postedAt))}, so take it down on DAT and Truckstop.</div>`;
    return `<div class="okline">${lane} is covered. Taking it down from DAT and Truckstop…</div>`;
  }
  async function doPost(root, finals, parsed, idxs) {
    finals.forEach((f, k) => { f.srcFp = SP.loadFp(parsed[k] || f); });
    idxs.forEach(i => { const s = root.querySelector(`[data-status="${i}"]`); if (s) s.textContent = 'Posting to DAT + Truckstop in the background…'; });
    root.querySelectorAll('button').forEach(b => b.disabled = true);
    try {
      for (let k = 0; k < finals.length; k++) await SP.learn(finals[k], parsed[k]);
      const res = await chrome.runtime.sendMessage({ type: 'SPOT_POST', loads: finals });
      (res && res.results || []).forEach((r, k) => {
        const s = root.querySelector(`[data-status="${idxs[k]}"]`);
        if (s && r.skipped === 'already posting') { s.textContent = 'Already being posted (no double post)'; return; }
        if (s) renderBoards(s, r.sites.filter(x => !(x.site === 'truckstop' && SP.vanNoTs(finals[k]))), r.at || new Date().toISOString(), site => chrome.runtime.sendMessage({ type: 'RETRY_SITE', site, at: r.at, key: finals[k].key, load: finals[k] }));
      });
      if (res && res.error) idxs.forEach(i => { const s = root.querySelector(`[data-status="${i}"]`); if (s) s.innerHTML = `<span class="bad">${esc(res.error)}</span>`; });
    } catch (e) {
      idxs.forEach(i => { const s = root.querySelector(`[data-status="${i}"]`); if (s) s.innerHTML = `<span class="bad">${esc(e.message)}</span>`; });
    }
    root.querySelectorAll('button').forEach(b => b.disabled = false);
  }

  // ---------- DAT RateView quote (customers set to RateView, e.g. Lab Supply) ----------
  const RV_AREAS = [['3_DIGIT_ZIP', '3dz'], ['MARKET_AREA', 'Mkt'], ['EXTENDED_MARKET_AREA', 'X-Mkt'], ['REGION', 'Region']];
  const RV_TIMES = [['3_DAYS', '3 Day'], ['7_DAYS', '7 Day'], ['15_DAYS', '15 Day'], ['30_DAYS', '30 Day'], ['60_DAYS', '60 Day'], ['90_DAYS', '90 Day'], ['365_DAYS', '1 Year']];
  const rvTot = r => Math.round((r.avg + (r.fuel || 0)) * r.miles);
  const rvLow = r => Math.round((r.low + (r.fuel || 0)) * r.miles), rvHigh = r => Math.round((r.high + (r.fuel || 0)) * r.miles);
  const manyLanes = ctx => !!(ctx && ctx.loads && ctx.loads.filter(L => L.status !== 'covered').length > 1);
  function quoteReplyText(loads, quotes) { // in Collin's own words (see SP.quoteListText)
    const open = loads.map((L, i) => ({ L, i })).filter(x => x.L.status !== 'covered');
    const q = {}; open.forEach((x, k) => { if (quotes[x.i]) q[k] = quotes[x.i]; });
    return SP.quoteListText(open.map(x => x.L), q);
  }
  // dry van / reefer quotes come from DAT RateView (Truckstop is only used for flatbed / hotshot)
  function useRV(p, L) { return (p && p.quoteMode === 'rateview') || ['van', 'reefer'].includes(L.equipment); }
  async function runRateView(root, store, prof, L, i, host, ctx) {
    prof = prof || {};
    SP.rememberEquipment(L).catch(() => {});
    const qp = root.querySelector(`[data-qp="${i}"]`);
    if (!qp) return;
    qp.innerHTML = `<div class="qbox"><span class="qwait">Getting rates…</span></div>`;
    let res; try { res = await chrome.runtime.sendMessage({ type: 'RATEVIEW', load: L }); } catch (e) { res = { error: e.message }; }
    if (!res || !res.ok) { qp.innerHTML = `<div class="qbox"><span class="bad">${esc((res && res.error) || 'No response')}</span></div>`; return; }
    const Q = store.settings.quote;
    const rv = res.rv, roundTo = prof.roundTo || Q.roundTo || 5;
    const pct = prof.quotePct != null ? prof.quotePct : prof.quoteMargin != null ? null : (Q.marginType === 'percent' ? Q.margin : null);
    const flat = pct == null ? (prof.quoteMargin != null ? prof.quoteMargin : Q.margin) : 0;
    const st = host._rv || (host._rv = {});
    // view = the filter tab showing; pick = the rate the quote is built from. Switching tabs re-quotes from that area (same timeframe);
    // clicking a row picks that timeframe.
    const first = rv.areas[rv.bestArea] ? rv.bestArea : (rv.available || []).find(a => rv.areas[a] && Object.keys(rv.areas[a]).length);
    const sel = st[i] || (st[i] = { view: first, pickArea: first, pickTime: rv.areas[first] && rv.areas[first][rv.bestTime] ? rv.bestTime : ((RV_TIMES.find(([k]) => rv.areas[first] && rv.areas[first][k]) || ['FORECAST'])[0]) });
    const areaName = a => (RV_AREAS.find(([k]) => k === a) || [, a])[1];
    const timeName = t => t === 'FORECAST' ? '+35D Forecast' : (RV_TIMES.find(([k]) => k === t) || [, t])[1];
    const draw = () => {
      const A = rv.areas[sel.view] || {};
      const pick = sel.pickTime === 'FORECAST' ? rv.forecast : (rv.areas[sel.pickArea] || {})[sel.pickTime];
      const isPick = key => key === 'FORECAST' ? sel.pickTime === 'FORECAST' : (sel.pickTime === key && sel.pickArea === sel.view);
      const shown = A[Object.keys(A)[0]];
      const carrier = pick ? rvTot(pick) : null;
      // margin % works like DAT's Quote Calculator: a share of the price you quote (carrier ÷ (1 − 12%))
      const quote = carrier ? Math.round((pct != null ? carrier / (1 - pct / 100) : carrier + flat) / roundTo) * roundTo : null;
      if (quote && !sel.manual) (host._quotes || (host._quotes = {}))[i] = quote;
      const row = (key, name, r, cls) => r
        ? `<tr class="pick ${isPick(key) ? 'sel' : ''} ${cls || ''}" data-t="${key}"><td>${name}${key === rv.bestTime && sel.view === rv.bestArea ? '<span class="best">BEST FIT</span>' : ''}</td><td class="tot">${esc(F.money(rvTot(r)))}</td><td>${esc(F.money(rvLow(r)))} – ${esc(F.money(rvHigh(r)))}</td><td>$${esc((r.avg + (r.fuel || 0)).toFixed(2))}/mi</td><td>${r.reports != null ? esc(r.reports) + ' rpts · ' + esc(r.companies) + ' cos' : esc(r.from ? r.from + ' → ' + r.to : '')}</td></tr>`
        : `<tr class="na ${cls || ''}"><td>${name}</td><td colspan="4">not enough data</td></tr>`;
      qp.innerHTML = `<div class="qbox rv">
        <div class="tabs">${RV_AREAS.map(([k, n]) => `<button data-a="${k}" class="${sel.view === k ? 'on' : ''}${sel.pickArea === k && sel.pickTime !== 'FORECAST' ? ' picked' : ''}" ${rv.areas[k] && Object.keys(rv.areas[k]).length ? '' : 'disabled'}>${n}</button>`).join('')}<button class="datlink" data-rvopen title="Open this lane in DAT RateView">DAT ↗</button>
          <span class="hint" style="margin-left:auto">${esc(rv.lane || '')} · ${esc(rv.eq)} · broker spot · fuel included${shown && shown.miles ? ' · ' + esc(shown.miles.toLocaleString()) + ' mi' : ''}${shown && shown.from ? ' · ' + esc(shown.from + ' → ' + shown.to) : ''}</span></div>
        <table><tr><th>Timeframe</th><th>Carrier rate</th><th>Range</th><th>Per mile</th><th>Data</th></tr>
          ${RV_TIMES.map(([k, n]) => row(k, n, A[k])).join('')}
          ${row('FORECAST', '+35D Forecast', rv.forecast, 'fc')}
        </table>
        ${tgtHint(L, carrier, null, prof)}
        <div class="qrow" style="margin-top:6px"><label>Quote $<input class="qin" type="number" step="${roundTo}" value="${(host._quotes && host._quotes[i]) || quote || ''}"></label>
          <span class="hint">${carrier ? `<b>${esc(sel.pickTime === 'FORECAST' ? timeName('FORECAST') : areaName(sel.pickArea) + ' · ' + timeName(sel.pickTime))}</b> ${esc(F.money(carrier))} carrier${quote ? ` + ${esc(F.money(quote - carrier))} margin` : ''}${pct != null ? ` (${esc(pct)}%)` : ''}${sel.manual ? ' · your number' : ''} · switch filters or click a row to re-quote` : 'Click a rate to quote from it'}</span>
          <span class="sp">${ctx && ctx.onReply ? '<button data-rvreply>Reply with quote</button>' : ''}<button class="ghost" data-copyline>Copy</button></span></div>
        <div class="qmsg"></div></div>`;
      // switching filters (3dz / Mkt / X-Mkt / Region) re-quotes from that area, same timeframe when it has one
      qp.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        const a = b.dataset.a, A = rv.areas[a] || {};
        sel.view = a;
        const want = sel.wantTime || sel.pickTime; // the timeframe you chose stays your choice, even if this area lacks it
        const t = want !== 'FORECAST' && A[want] ? want : (A[rv.bestTime] ? rv.bestTime : (RV_TIMES.find(([k]) => A[k]) || [])[0]);
        sel.wantTime = want;
        if (t) { sel.pickArea = a; sel.pickTime = t; sel.manual = false; }
        draw();
      });
      qp.querySelector('[data-rvopen]').onclick = () => {
        const slug = x => `${x.city}-${x.state}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const o = rv.o || L.origin, d = rv.d || L.dest;
        window.open(`https://iq.dat.com/rateview/${slug(o)}~${slug(d)}~${(rv.eq || 'VAN').toLowerCase()}`, '_blank');
      };
      qp.querySelectorAll('tr.pick').forEach(r => r.onclick = () => { sel.pickTime = r.dataset.t; sel.wantTime = r.dataset.t; if (r.dataset.t !== 'FORECAST') sel.pickArea = sel.view; sel.manual = false; draw(); });
      const qin = qp.querySelector('.qin');
      qin.oninput = () => { const v = Number(qin.value); if (v) { (host._quotes || (host._quotes = {}))[i] = v; sel.manual = true; } };
      const rvr = qp.querySelector('[data-rvreply]');
      if (rvr) rvr.onclick = async () => { // same reply as the flatbed quotes: "Hey Justyn, I can get this covered for $X"
        const v = Number(qin.value) || (host._quotes || {})[i] || quote; const m = qp.querySelector('.qmsg');
        if (!v) { m.textContent = 'Pick a rate first'; return; }
        const text = SP.quoteText(store, L, v, { lane: manyLanes(ctx) });
        if (carrier) SP.saveQuote(L, carrier, v, v !== quote);
        const ok = await ctx.onReply(text);
        if (ok) m.textContent = 'Reply opened with your quote. Review it and hit Send.';
        else { try { await navigator.clipboard.writeText(text); } catch (e) { /* */ } m.textContent = "Couldn't open the reply box, so the quote is copied. Click Reply and paste."; }
      };
      qp.querySelector('[data-copyline]').onclick = async () => {
        const v = Number(qin.value) || (host._quotes || {})[i] || quote;
        const text = v ? F.money(v) : '';
        try { await navigator.clipboard.writeText(text); qp.querySelector('.qmsg').textContent = `Copied ${text}`; } catch (e) { qp.querySelector('.qmsg').textContent = text; }
        if (carrier) SP.saveQuote(L, carrier, (host._quotes || {})[i] || quote, false);
      };
    };
    draw();
  }

  // ---------- Quick quote panel ----------
  async function runQuote(root, store, L, i, ctx) {
    SP.rememberEquipment(L).catch(() => {});
    const qp = root.querySelector(`[data-qp="${i}"]`);
    const QS = store.settings.quote;
    const flatQ = L.equipment === 'flatbed' || (L.equipment === 'hotshot' && L.miles && L.miles < (QS.hotshotMinMiles || 250));
    const srcs = Object.entries(QS.sources).filter(([k, on]) => on || (k === 'dat' && flatQ && QS.datForFlatbed !== false)).map(([k]) => k === 'dat' ? 'DAT' : 'Truckstop');
    qp.innerHTML = `<div class="qbox"><span class="qwait">Getting rates…</span></div>`;
    let res;
    try { res = await chrome.runtime.sendMessage({ type: 'QUOTE', load: L }); } catch (e) { res = { error: e.message }; }
    if (!res || res.error) { qp.innerHTML = `<div class="qbox"><span class="bad">${esc((res && res.error) || 'No response')}</span></div>`; return; }
    const st = await SP.getAll();
    const q = SP.computeQuote(st, L, res.results);
    const line = r => {
      const name = r.name || (r.site === 'dat' ? 'DAT RateView' : 'Truckstop');
      if (!r.ok) return `<span class="src bad">${name}: ${esc(r.error || 'no rate')}</span>`;
      const x = r.rates;
      return `<span class="src pk" data-src="${esc(r.blend || r.site)}" title="Click to quote from ${name} alone"><b>${name}</b>${!r.blend && (x.switched || x.flat) ? ' <i>(FB)</i>' : ''} ${esc(F.money(x.estimate))}${x.perMile ? ' · $' + esc(x.perMile.toFixed(2)) + '/mi' : ''}${x.low && x.high ? ' · ' + esc(F.money(x.low)) + '–' + esc(F.money(x.high)) : ''}${x.trend ? ' · ' + esc(x.trend) : ''}${x.conf ? ` · <span title="Truckstop confidence score (Rate Insights)">conf ${esc(x.conf)}/10</span>` : ''}</span>`;
    };
    if (!q.base) {
      qp.innerHTML = `<div class="qbox">${res.results.map(line).join('')}<div class="hint">No market rate came back. If a board asks you to log in, sign in and try again, or use Teach fields on that board.</div></div>`;
      return;
    }
    const sign = q.margin >= 0 ? '+' : '−';
    qp.innerHTML = `<div class="qbox">
        <div class="srcs">${res.results.map(line).join('')}</div>
        ${res.results.filter(r => r.ok && r.rates && (r.rates.switched || r.rates.note)).map(r => `<div class="hint">${esc([r.rates.switched, r.rates.note].filter(Boolean).join(' · '))}</div>`).join('')}
        ${tgtHint(L, q.base, ctx)}
        <div class="qrow"><label>Quote $<input class="qin" type="number" step="25" value="${q.quote}"></label>
          ${q.spread ? `<span class="warn" title="The rate sources are far apart: check the lane and miles before you send this">⚠ sources ${esc(q.spread.pct)}% apart (${esc(F.money(q.spread.lo))} – ${esc(F.money(q.spread.hi))})</span>` : ''}
          <span class="hint">${q.partialPct ? '(' : ''}${esc(q.src)} ${esc(F.money(q.base))} ${sign} ${esc(F.money(Math.abs(q.margin)))}${q.partialPct ? `) × ${esc(q.partialPct)}% partial` : ''}${q.last ? ` · last quoted ${esc(F.money(q.last.quote))} on ${esc(new Date(q.last.at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }))}` : ''}</span>
          <span class="sp">${ctx.onReply ? '<button data-reply>Reply with quote</button>' : ''}<button class="ghost" data-copy>Copy</button><button class="ghost datlink" data-tsopen title="Open Truckstop Rate Insights (lane copied for pasting)">TS ↗</button><button class="ghost datlink" data-rvopen title="Open this lane in DAT RateView">DAT ↗</button></span></div>
        <div class="qmsg"></div></div>`;
    const val = () => Number(qp.querySelector('.qin').value) || q.quote;
    const msg = t => { qp.querySelector('.qmsg').textContent = t; };
    const hintEl = qp.querySelector('.qrow .hint');
    // click the boards' rates to choose what the quote is built from: each click turns that board on or off (at least one stays on),
    // two or more on = their average (NewTechWood's blend works the same way)
    const okSite = r => r.ok && r.rates && r.rates.estimate;
    const keyOf = r => r.blend || r.site;
    const chosen = new Set();
    const paint = () => qp.querySelectorAll('.src.pk').forEach(e => e.classList.toggle('on', chosen.has(e.dataset.src)));
    const recalc = () => {
      const picked = res.results.filter(r => okSite(r) && chosen.has(keyOf(r))); if (!picked.length) return;
      let q2;
      if (picked.length > 1 && !picked[0].blend) { // DAT + Truckstop both on: average them
        q2 = SP.computeQuote(st, L, picked.map(r => Object.assign({}, r, { blend: r.site, name: r.name || (r.site === 'dat' ? 'DAT' : 'Truckstop') })));
        q2.spread = null;
      } else q2 = SP.computeQuote(st, L, picked);
      if (!q2.base) return;
      Object.assign(q, q2);
      qp.querySelector('.qin').value = q2.quote;
      const sg = q2.margin >= 0 ? '+' : '−';
      hintEl.textContent = `${q2.partialPct ? '(' : ''}${q2.src} ${F.money(q2.base)} ${sg} ${F.money(Math.abs(q2.margin))}${q2.partialPct ? `) × ${q2.partialPct}% partial` : ''}`;
    };
    qp.querySelectorAll('.src.pk').forEach(e => { e.title = 'Click to turn this rate on or off for the quote (two or more on = their average)'; e.onclick = () => {
      const k = e.dataset.src;
      if (chosen.has(k)) { if (chosen.size === 1) return; chosen.delete(k); } else chosen.add(k);
      paint(); recalc();
    }; });
    if (res.blend) res.results.filter(okSite).forEach(r => chosen.add(keyOf(r))); // the blended price uses all of them
    else { const first = res.results.find(x => okSite(x) && (q.src || '').startsWith(x.site === 'dat' ? 'DAT' : 'Truckstop')); if (/^avg of/.test(q.src || '')) res.results.filter(okSite).forEach(r => chosen.add(keyOf(r))); else if (first) chosen.add(first.site); }
    paint();
    qp.querySelector('[data-tsopen]').onclick = async () => {
      const lane = `${L.origin.city}, ${L.origin.state} → ${L.dest.city}, ${L.dest.state}`;
      const tsr = res.results.find(r => r.site === 'truckstop' && r.ok && r.rates && r.rates.riLink);
      if (tsr) { window.open(tsr.rates.riLink, '_blank'); msg(`Opened Truckstop Rate Insights for ${lane}`); return; }
      try { await navigator.clipboard.writeText(`${L.origin.city}, ${L.origin.state}`); } catch (e) { /* */ }
      window.open(QS.tsRateUrl && !/rate-insights$/.test(QS.tsRateUrl) ? QS.tsRateUrl : 'https://main.truckstop.com/app/rateinsights/', '_blank');
      msg(`Truckstop had no rate for this lane, so Rate Insights opened blank (pickup city copied)`);
    };
    qp.querySelector('[data-rvopen]').onclick = () => {
      const slug = x => `${x.city}-${x.state}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const eq = { flatbed: 'flatbed', hotshot: 'flatbed', stepdeck: 'flatbed', reefer: 'reefer' }[L.equipment] || 'van';
      window.open(`https://iq.dat.com/rateview/${slug(L.origin)}~${slug(L.dest)}~${eq}`, '_blank');
    };
    const copy = qp.querySelector('[data-copy]');
    copy.onclick = async () => {
      const text = F.money(val()); // just the price
      try { await navigator.clipboard.writeText(text); msg(`Copied ${text}`); } catch (e) { msg('Copy blocked by the browser: ' + text); }
      SP.saveQuote(L, q.base, val(), val() !== q.quote);
    };
    const rb = qp.querySelector('[data-reply]');
    if (rb) rb.onclick = async () => {
      const text = SP.quoteText(st, L, val(), { lane: manyLanes(ctx) });
      SP.saveQuote(L, q.base, val(), val() !== q.quote);
      const ok = await ctx.onReply(text);
      if (ok) msg('Reply opened with your quote. Review it and hit Send.');
      else { try { await navigator.clipboard.writeText(text); } catch (e) { /* */ } msg("Couldn't open the reply box, so the quote is copied. Click Reply and paste."); }
    };
  }

  function openReview(root, store, L, onSubmit, goLabel) {
    const S = store.settings;
    const ov = document.createElement('div');
    ov.className = 'ovl';
    const opt = (v, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>`;
    const inp = (name, label, val, type = 'text', cls = '') => `<label class="f ${cls}">${label}<input name="${name}" type="${type}" value="${esc(val == null ? '' : val)}"></label>`;
    ov.innerHTML = `<div class="modal">
      <h2>Review spot post ${L.ref ? '#' + esc(L.ref) : ''}</h2>
      <div class="src">Whatever you change here is remembered for ${esc(L.sender.name || L.sender.email || 'this customer')} next time.</div>
      <h3>Lane</h3>
      <div class="grid">
        ${inp('oCity', 'Origin city', L.origin.city)}${inp('oState', 'ST', L.origin.state)}${inp('oZip', 'ZIP', L.origin.zip)}<span></span>
        ${inp('dCity', 'Destination city', L.dest.city)}${inp('dState', 'ST', L.dest.state)}${inp('dZip', 'ZIP', L.dest.zip)}<span></span>
        ${inp('pickupDate', 'Pickup date', L.pickupDate, 'date')}${inp('deliveryDate', 'Delivery date', L.deliveryDate, 'date')}
      </div>
      <h3>Equipment & load</h3>
      <div class="grid">
        <label class="f">Equipment <span class="src">(${esc(L.eqSource || 'not detected')})</span><select name="equipment"><option value="">— pick —</option>${S.equipment.map(e => opt(e.key, L.equipment) + esc(e.name) + '</option>').join('')}</select></label>
        ${inp('length', 'Length (ft)', L.length, 'number')}${inp('weight', 'Weight (lbs)', L.weight, 'number')}
        <label class="f">Lock equipment for customer<select name="lock"><option value="1" selected>Yes — always this trailer</option><option value="0">No</option></select></label>
        ${inp('targetRate', 'Target rate ($)', L.targetRate, 'number')}${inp('rate', 'Posted all-in rate ($)', L.rate, 'number')}
        <div class="span2"><div class="f" style="font-size:11px;color:#4a5568;margin-bottom:4px">Load options / accessorials</div>
          <div class="chips">${S.options.map(o => `<label><input type="checkbox" name="opt" value="${esc(o.key)}" ${L.options.includes(o.key) ? 'checked' : ''}>${esc(o.name)}</label>`).join('')}</div></div>
      </div>
      <h3>Truckstop</h3>
      <div class="grid">
        ${inp('tsPS', 'Early pick-up time', L.ts.pickupStart, 'time')}${inp('tsPE', 'Late pick-up time', L.ts.pickupEnd, 'time')}
        ${inp('tsDS', 'Early drop-off time', L.ts.dropStart, 'time')}${inp('tsDE', 'Late drop-off time', L.ts.dropEnd, 'time')}
        ${inp('tsCommodity', 'Commodity (dropdown text)', L.tsCommodity, 'text', 'span2')}
        <label class="f span2">Special information<textarea name="special">${esc(L.special)}</textarea></label>
      </div>
      <h3>DAT One</h3>
      <div class="grid">
        ${inp('datPH', 'Pickup hours', L.dat.pickupHours)}${inp('datDH', 'Drop off hours', L.dat.dropHours)}
        ${inp('datCommodity', 'Commodity', L.datCommodity, 'text', 'span2')}
        <label class="f span4">Comments<textarea name="datComments">${esc(L.dat.comments)}</textarea></label>
      </div>
      <div class="foot">
        <span class="left"><label><input type="checkbox" name="toDat" checked> DAT One</label><label><input type="checkbox" name="toTs" ${SP.vanNoTs(L) ? '' : 'checked'}> Truckstop</label></span>
        <button class="ghost" data-x>Cancel</button><button data-go>${esc(goLabel || 'Spot Post')}</button>
      </div></div>`;
    root.appendChild(ov);
    const q = n => ov.querySelector(`[name="${n}"]`);
    // auto-recalc posted rate when the target changes
    q('targetRate').addEventListener('input', () => { const t = Number(q('targetRate').value); if (t && !L.noPostRate) q('rate').value = Math.max(0, t - (L.rateOffset || 0)); });
    q('equipment').addEventListener('change', () => { const e = S.equipment.find(x => x.key === q('equipment').value); if (e && !q('length').value) q('length').value = e.length; });
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
    ov.querySelector('[data-go]').onclick = async () => {
      if (!q('equipment').value) { q('equipment').focus(); q('equipment').style.borderColor = '#b42318'; return; }
      const final = JSON.parse(JSON.stringify(L));
      Object.assign(final, {
        origin: { city: q('oCity').value.trim(), state: q('oState').value.trim().toUpperCase(), zip: q('oZip').value.trim() },
        dest: { city: q('dCity').value.trim(), state: q('dState').value.trim().toUpperCase(), zip: q('dZip').value.trim() },
        pickupDate: q('pickupDate').value, deliveryDate: q('deliveryDate').value,
        equipment: q('equipment').value, length: Number(q('length').value) || '', weight: Number(q('weight').value) || '',
        targetRate: Number(q('targetRate').value) || null, rate: q('rate').value === '' ? null : Number(q('rate').value),
        options: [...ov.querySelectorAll('[name=opt]:checked')].map(x => x.value),
        tsCommodity: q('tsCommodity').value.trim(), datCommodity: q('datCommodity').value.trim(),
        special: q('special').value.trim(),
        missing: [], postTo: { dat: q('toDat').checked, truckstop: q('toTs').checked }
      });
      final.ts = { pickupStart: q('tsPS').value, pickupEnd: q('tsPE').value, dropStart: q('tsDS').value, dropEnd: q('tsDE').value };
      final.dat = { pickupHours: q('datPH').value.trim(), dropHours: q('datDH').value.trim(), comments: q('datComments').value.trim() };
      // lock flag stored on the profile
      if (final.sender && final.sender.email) {
        const st = await SP.getAll(); const e = final.sender.email.toLowerCase();
        st.profiles[e] = Object.assign(st.profiles[e] || { email: e, name: final.sender.name || '', posts: 0 }, { lockEquipment: q('lock').value === '1' });
        await SP.save({ profiles: st.profiles });
      }
      ov.remove();
      onSubmit(final);
    };
  }

  /** Small grey line for a "Covered" message that has no lanes in it. */
  function mountNote(host, text) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="bar quiet"><div class="hdr"><span class="brand">SPOT<i>R</i></span><span class="who">${esc(text)}</span></div></div>`;
  }

  return { mount, mountNote, openReview, CSS };
})();
