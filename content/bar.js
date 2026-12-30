/* TRUCKR Pro: the bar above a carrier's email. Draws into the host's open shadow root.
   Loaded after lib/truckr.js and lib/pro-data.js, before content/outlook.js, which finds the email and calls TRBAR.mount().
   Everything from an email, a board or Salesforce goes through esc() before it is drawn. Nothing is ever sent from here. */
var TRBAR = (function () {
  'use strict';

  // ---------- small helpers ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
  const safe = (fn, dflt) => { try { const v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt; } };
  const toNum = v => { const n = Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isFinite(n) && n > 0 ? n : null; };
  const money = n => '$' + Math.round(n).toLocaleString('en-US');
  const lbs = n => Math.round(n).toLocaleString('en-US') + ' lbs';
  const md = iso => safe(() => TR.md(iso), '') || '';
  const link = u => /^https:\/\//i.test(String(u || '')) ? String(u) : '';
  const place = p => p && p.city ? safe(() => TR.placeText(p), '') || '' : '';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const pro = () => typeof TRP !== 'undefined' && TRP ? TRP : {};
  const SRC_NAME = { dat: 'DAT', truckstop: 'Truckstop', loadlink: 'Loadlink', '123loadboard': '123Loadboard' };
  const LABEL = { details: 'Details', counter: 'Counter', accept: 'Accept', pass: 'Pass', covered: 'Covered', info: 'Ask info' };
  const TIP = { details: 'Send the load details', counter: 'Offer your own rate', accept: 'Agree the rate and ask for MC and dispatch info', pass: 'Too high, thanks', covered: 'Tell them it is covered', info: 'Ask for MC, rate and where the truck is' };
  const DONE_TEXT = { details: 'Load details', counter: 'Counter', accept: 'Accepted', pass: 'Passed', covered: 'Covered', info: 'Asked for info' };
  const TAKES = { counter: 1, accept: 1 }; // the answers with a number in them
  const FIELD = 'input,textarea,select';

  // ---------- fonts: a shadow root can't declare its own, so they join the page once (same files and names as SPOTR) ----------
  let fontsOn = false;
  function fonts(doc) {
    if (fontsOn) return; fontsOn = true;
    try {
      const d = doc || document, had = new Set([...d.fonts].map(f => f.family.replace(/["']/g, '')));
      for (const [name, file, o] of [['SPOTR Michroma', 'michroma', {}], ['SPOTR Saira', 'saira', { weight: '100 900', stretch: '50% 125%' }]]) {
        if (had.has(name)) continue;
        fetch(chrome.runtime.getURL(`fonts/${file}.woff2`)).then(r => r.arrayBuffer()).then(b => new FontFace(name, b, o).load()).then(f => d.fonts.add(f)).catch(() => {});
      }
    } catch (e) { /* the bar still works in the fallback font */ }
  }

  const CSS = `
  :host{all:initial;display:block;position:relative;z-index:3;margin:6px 0 12px}
  *{box-sizing:border-box}
  .box{container-type:inline-size;
    --bg:#0a0a0d;--panel:#121217;--line:rgba(255,255,255,.08);--line2:rgba(255,255,255,.14);--fg:#f4f4f6;--soft:#cfcfd8;--muted:#a3a3ae;--red:#e31937;--hi:#ff5d73;--gold:#ffd36b;--ok:#4ade80;--bad:#ff8496;
    --word:"SPOTR Michroma","Eurostile","Arial Black",sans-serif;--font:"SPOTR Saira",system-ui,-apple-system,"Segoe UI",Arial,sans-serif;
    --ghost:linear-gradient(180deg,rgba(255,255,255,.085),rgba(255,255,255,.022));
    --cap:linear-gradient(180deg,#75474f 0%,#5a323a 24%,#421f26 50%,#401a21 66%,#5a1824 100%) padding-box,linear-gradient(90deg,transparent 12%,#fff 40%,transparent 66%) 0 100%/100% 50% no-repeat border-box,linear-gradient(100deg,#c0858e,#dba6ad 30%,#f07b8a 74%,#a53342) border-box;
    --cap-sh:0 0 11px rgba(227,25,55,.36),0 3px 10px rgba(0,0,0,.4);--cap-hi:0 0 18px rgba(227,25,55,.62),0 3px 12px rgba(0,0,0,.4)}
  .bar{position:relative;font:400 13px/1.35 var(--font);color:var(--fg);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:8px 13px 10px;color-scheme:dark;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums;
    background:radial-gradient(46% 130px at 0 0,rgba(227,25,55,.24),transparent 74%),radial-gradient(40% 150px at 100% 0,rgba(70,95,225,.15),transparent 74%),linear-gradient(180deg,#141419,#0a0a0d);box-shadow:0 10px 26px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.08)}
  .bar::before{content:"";position:absolute;left:14px;right:14px;top:-1px;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(255,70,95,.95) 30%,rgba(90,110,255,.5) 64%,transparent)}
  .bar.stop{border-color:rgba(255,107,128,.42)}
  button,input,textarea{font:inherit;color:inherit;letter-spacing:inherit;margin:0}
  a{color:inherit}
  .sp{flex:1 1 auto}
  .cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}

  /* header */
  .top{display:flex;align-items:center;gap:4px 11px;min-height:26px;cursor:pointer;user-select:none}
  .word{font:400 13px/1 var(--word);letter-spacing:.2em;color:#f6f6f8;text-shadow:0 0 14px rgba(227,25,55,.65),0 0 28px rgba(227,25,55,.3);margin-right:2px}
  .lane{font-size:17px;font-weight:600;line-height:1.2;color:#fff;letter-spacing:.005em;min-width:0;flex:0 0 auto;max-width:100%}.lane.cut{flex:0 1 auto}
  .lane i{font-style:normal;color:var(--hi);font-weight:500;padding:0 .12em}
  .lane span{white-space:nowrap}
  .tags{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
  .tag{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line2);background:rgba(255,255,255,.03);border-radius:4px;padding:1px 7px;font-size:11.5px;line-height:1.45;font-weight:500;color:var(--soft);white-space:nowrap;text-decoration:none}
  .tag.src{border-color:rgba(227,25,55,.5);background:rgba(227,25,55,.22);color:#fff;font-weight:600}
  .tag.gold{border-color:rgba(255,211,107,.35);background:rgba(255,211,107,.09);color:var(--gold)}
  .tag.ok{border-color:rgba(74,222,128,.38);background:rgba(74,222,128,.1);color:#8ff0b2}
  .tag.bad{border-color:rgba(255,107,128,.5);background:rgba(227,25,55,.18);color:#ffc2cb;font-weight:600}
  a.tag:hover{border-color:rgba(255,120,140,.5);color:#fff}
  .who1{color:var(--soft);font-weight:500}
  .quiet{border:0;background:transparent;color:var(--muted);font-size:12px;padding:3px 5px;border-radius:6px;cursor:pointer;white-space:nowrap}
  .quiet:hover{color:#fff;background:rgba(255,255,255,.06)}
  .quiet.on{color:#fff;background:rgba(255,255,255,.08)}
  .quiet.red{color:var(--hi)}.quiet.red:hover{color:#ffb3be;background:rgba(227,25,55,.14)}
  .chev{display:inline-flex;align-items:center;justify-content:center;width:26px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--muted);cursor:pointer;flex:0 0 auto}
  .chev:hover{color:#fff;background:rgba(255,255,255,.06)}
  .chev svg{display:block;transition:transform .15s}.closed .chev svg{transform:rotate(-90deg)}
  .acts{display:flex;align-items:center;gap:2px;position:relative;flex:0 0 auto;margin-right:-5px}
  .menu{position:absolute;right:26px;top:100%;margin-top:5px;z-index:5;min-width:232px;max-width:300px;background:#17171d;border:1px solid var(--line2);border-radius:10px;padding:4px;box-shadow:0 14px 34px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.07);cursor:default}
  .menu button{display:block;width:100%;text-align:left;background:transparent;border:0;border-radius:7px;padding:7px 10px;cursor:pointer;color:var(--fg);font-weight:500;line-height:1.3}
  .menu small{display:block;font-size:11.5px;color:var(--muted);font-weight:400;overflow:hidden;text-overflow:ellipsis}
  .menu button:hover,.menu button:focus-visible{background:rgba(227,25,55,.2)}

  /* notices */
  .note{display:flex;align-items:center;gap:5px 12px;flex-wrap:wrap;margin-top:7px;padding:5px 6px 5px 11px;border-radius:9px;border:1px solid rgba(255,211,107,.3);background:rgba(255,211,107,.075);font-size:12.5px;color:#ffe3a1}
  .note+.main,.note+.hist+.main{border-top:0;padding-top:2px}
  .note .gh{padding:3px 12px}
  .note b{font-weight:600;color:#fff}
  .note .t{flex:1 1 220px;min-width:0}
  .note s{text-decoration:none;color:var(--gold);opacity:.95}
  .note.stop{border-color:rgba(255,107,128,.5);background:linear-gradient(90deg,rgba(227,25,55,.34),rgba(227,25,55,.12));color:#ffd5db}
  .note.stop b{font-size:14.5px}

  /* body: what they want and what the load is on the left, the answer on the right */
  .main{display:grid;grid-template-columns:minmax(290px,40%) minmax(0,1fr);gap:0 18px;margin-top:6px;padding-top:8px;border-top:1px solid var(--line)}
  .info{display:flex;flex-direction:column;gap:7px;min-width:0}
  .bid{display:flex;flex-direction:column;gap:7px;min-width:0}
  .who{display:flex;align-items:baseline;gap:2px 9px;flex-wrap:wrap;line-height:1.3}
  .who .n{font-size:14.5px;font-weight:600;color:#fff;max-width:100%}
  .who .m{color:var(--muted);font-size:12.5px;white-space:nowrap}
  .who .w{font-weight:600;color:#ffb3be;font-size:13px}
  .who .w.ok{color:#8ff0b2}.who .w.gold{color:var(--gold)}
  .hist{font-size:12px;color:var(--muted);line-height:1.4}.who+.hist{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .hist b{font-weight:500;color:var(--soft)}.hist .bad{color:var(--bad);font-weight:600}.hist .gold{color:var(--gold)}
  .lab{display:block;font-size:9.5px;font-weight:700;font-stretch:125%;letter-spacing:.13em;text-transform:uppercase;color:var(--muted);line-height:1.35;white-space:nowrap}
  .facts{display:grid;grid-template-columns:auto auto auto auto minmax(90px,1fr);gap:7px 18px;margin:0}
  .facts div{min-width:0}
  .facts dt{margin:0}.facts dd{margin:1px 0 0;font-size:14px;font-weight:500;line-height:1.25;color:#fff}
  .facts dd small{display:block;font-size:12px;font-weight:400;color:var(--soft);white-space:nowrap}
  .facts dd.two{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px}
  .facts .miss{color:var(--gold);font-weight:500}
  .stops{font-size:12px;color:var(--soft);line-height:1.4}.stops .lab{display:inline;margin-right:7px}
  .cash{display:grid;grid-auto-flow:column;grid-auto-columns:auto;border:1px solid var(--line);border-radius:10px;background:linear-gradient(160deg,rgba(255,255,255,.05),rgba(255,255,255,.014) 60%,rgba(227,25,55,.04));box-shadow:inset 0 1px 0 rgba(255,255,255,.06)}
  .cash>div{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:0 7px;padding:4px 9px 5px 10px;min-width:0;border-left:1px solid var(--line)}.cash>div:first-child{border-left:0}
  .cash .v{display:block;font-size:17px;font-weight:500;line-height:1.2;color:#fff;white-space:nowrap}
  .cash small{display:block;font-size:11px;line-height:1.12;color:var(--muted);white-space:nowrap}.cash small span{display:block}
  .cash .lab,.cash label{grid-column:1/-1}.cash label{display:block}
  .cash .up .v,.cash .up small{color:var(--gold)}.cash .over .v,.cash .over small{color:var(--bad)}.cash .good .v,.cash .good small{color:#8ff0b2}
  .cash .mine{background:repeating-linear-gradient(135deg,rgba(255,255,255,.028) 0 5px,transparent 5px 10px)}.cash .mine .v{color:var(--soft)}
  .deal{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .deal .lab{margin-right:3px}
  .chip{border:1px solid rgba(255,255,255,.17);background:var(--ghost);border-radius:999px;padding:3px 12px;font-weight:600;font-size:13px;line-height:1.35;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.1)}
  .chip:hover{border-color:rgba(255,120,140,.55);color:#fff}
  .chip.on{border-color:rgba(255,120,140,.75);background:rgba(227,25,55,.28);color:#fff}
  .amt{display:inline-flex;align-items:center;height:27px;border:1px solid var(--line2);border-radius:8px;background:var(--bg);padding:0 8px;color:var(--muted);cursor:text}
  .amt input{width:58px;border:0;outline:0;background:transparent;color:#fff;font-weight:600;font-size:14px;padding:0 0 0 2px}
  .amt input::placeholder{color:#9a9aa5;opacity:1;font-weight:500}
  .amt.on{border-color:rgba(255,120,140,.6)}.amt:focus-within{border-color:var(--hi);box-shadow:0 0 0 3px rgba(227,25,55,.22)}
  .cash .amt{height:23px;margin:1px 0 0 -2px}.cash .amt input{width:62px}.cash .add{display:flex;align-items:center;gap:7px}
  .warn{font-size:12px;color:var(--gold)}.warn:empty{display:none}
  .write{display:flex;flex-direction:column;min-width:0;position:relative}
  .txt{flex:1 1 auto;display:block;width:100%;resize:none;border:1px solid var(--line2);border-radius:10px;background:rgba(0,0,0,.32);color:#f0f0f4;font:400 12.75px/1.31 var(--font);font-variant-numeric:tabular-nums;padding:7px 11px;min-height:96px;box-shadow:inset 0 1px 4px rgba(0,0,0,.35);scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
  .txt:focus{outline:0;border-color:var(--hi);box-shadow:0 0 0 3px rgba(227,25,55,.2)}
  .txt::placeholder{color:var(--muted)}
  .edited{display:flex;align-items:center;justify-content:flex-end;gap:6px;font-size:11.5px;color:var(--muted);padding-top:3px;min-height:20px}
  .edited[hidden]{display:none}.edited.gold{color:var(--gold)}
  .edited .quiet{padding:0 4px;font-size:11.5px}

  /* the answer row */
  .foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
  .seg{display:flex;border:1px solid var(--line2);border-radius:999px;background:rgba(0,0,0,.3);padding:2px;min-width:0}
  .seg button{border:1px solid transparent;background:transparent;border-radius:999px;padding:3px 12px;font-size:12.5px;font-weight:500;line-height:1.4;color:var(--soft);cursor:pointer;white-space:nowrap}
  .seg button:hover:not(:disabled){color:#fff;background:rgba(255,255,255,.07)}
  .seg button.on{color:#fff;font-weight:600;background:rgba(227,25,55,.3);border-color:rgba(255,120,140,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.14)}
  .seg button:disabled{color:#74747f;cursor:not-allowed}
  .go,.gh{border-radius:999px;font-weight:600;font-stretch:108%;letter-spacing:.03em;font-size:12.5px;line-height:1.4;padding:5px 14px;cursor:pointer;white-space:nowrap;transition:filter .15s,border-color .15s,box-shadow .15s}
  .go{border:1px solid transparent;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.5);background:radial-gradient(70px circle at var(--mx,-200px) var(--my,-200px),rgba(255,255,255,.22),transparent 70%) padding-box,var(--cap);box-shadow:var(--cap-sh)}
  .go.big{padding:6px 26px;font-size:13.5px}
  .go:hover:not(:disabled){box-shadow:var(--cap-hi);filter:brightness(1.12)}
  .gh{border:1px solid rgba(255,255,255,.17);color:var(--fg);background:radial-gradient(70px circle at var(--mx,-200px) var(--my,-200px),rgba(255,255,255,.2),transparent 70%),var(--ghost);box-shadow:inset 0 1px 0 rgba(255,255,255,.1)}
  .gh:hover:not(:disabled){border-color:rgba(255,120,140,.5);color:#fff}
  .go:active:not(:disabled),.gh:active:not(:disabled){transform:translateY(1px)}
  .go:disabled,.gh:disabled{opacity:.5;cursor:default}
  .say{font-size:12.5px;color:#8ff0b2;min-width:0}.say:empty{display:none}.say.bad{color:#ffb3be}
  button:focus-visible,a:focus-visible{outline:2px solid #ff8a9b;outline-offset:2px}
  .menu button:focus-visible{outline-offset:-2px}

  /* which load? */
  .ask{margin:8px 0 7px;padding-top:9px;border-top:1px solid var(--line);font-size:13.5px;font-weight:500;color:#fff}
  .ask small{font-size:12.5px;font-weight:400;color:var(--muted)}
  .picks{display:flex;flex-direction:column;gap:5px}
  .pick{display:grid;grid-template-columns:minmax(170px,1.5fr) 74px 92px 92px 48px 74px minmax(0,1.2fr) 14px;align-items:center;gap:0 12px;width:100%;text-align:left;border:1px solid var(--line);border-radius:9px;background:linear-gradient(160deg,rgba(255,255,255,.045),rgba(255,255,255,.012));padding:6px 11px;cursor:pointer;color:var(--muted);line-height:1.3}
  .pick:hover{border-color:rgba(255,120,140,.5);background:linear-gradient(90deg,rgba(227,25,55,.2),rgba(227,25,55,.04) 70%)}
  .pick .l{font-weight:600;color:#fff}
  .pick .d{color:#fff;font-weight:600}
  .pick .x{display:flex;gap:5px;overflow:hidden;justify-content:flex-end}
  .pick .x .tag{flex:0 0 auto}.pick .cu{font-size:12px;color:var(--soft);align-self:center;margin-right:3px}
  .pick .go2{color:var(--hi)}
  .pick.dead .l{color:var(--soft);font-weight:500}

  /* load editor */
  .ed{margin-top:8px;padding-top:9px;border-top:1px solid var(--line)}
  .grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px 10px}
  .grid label{display:flex;flex-direction:column;gap:3px;min-width:0}
  .grid .w2{grid-column:span 2}.grid .w3{grid-column:span 3}.grid .w4{grid-column:span 4}
  .grid input{width:100%;height:30px;border:1px solid var(--line2);border-radius:7px;background:var(--bg);color:#fff;font-size:13.5px;padding:0 9px}
  .grid input::placeholder{color:#8a8a95}
  .grid input:focus{outline:0;border-color:var(--hi);box-shadow:0 0 0 3px rgba(227,25,55,.2)}
  .grid input.need{border-color:var(--bad)}

  /* one line: collapsed, replied, hidden */
  .bar.line{padding:7px 13px}
  .done{color:#8ff0b2;font-weight:600;font-size:13.5px;display:flex;align-items:center;gap:7px}
  .done svg{flex:0 0 auto}

  @container (min-width:1080px){
    .main{grid-template-columns:430px minmax(0,1fr)}
    .bid{flex-direction:row;align-items:center;flex-wrap:wrap;gap:7px 16px}.cash{flex:0 1 auto;grid-auto-columns:minmax(112px,auto)}
  }
  @container (max-width:819px){
    .main{grid-template-columns:minmax(250px,44%) minmax(0,1fr);gap:7px 14px}
    .info{display:contents}.info>*{grid-column:1/-1}.write{grid-column:1;order:1}.info>.bid{grid-column:2;order:1}
    .top:not(.one){flex-wrap:wrap}.top:not(.one)>*{order:3}.top:not(.one)>.word{order:0}.top:not(.one)>.src{order:1}.top:not(.one)>.sp{order:1}.top:not(.one)>.acts{order:1}
    .top:not(.one)::after{content:"";order:2;flex:0 0 100%;height:0;margin-top:-4px}
    .cash{grid-auto-flow:row;grid-template-columns:repeat(2,minmax(0,1fr))}.cash>div:nth-child(odd){border-left:0}.cash>div:nth-child(n+3){border-top:1px solid var(--line)}
    .cash.n1{grid-template-columns:1fr}.cash.n3>div:last-child{grid-column:span 2}
    .pick{grid-template-columns:auto auto auto auto minmax(0,1fr) 14px;gap:1px 12px}.pick .l{grid-column:1/-2;grid-row:1}.pick .go2{grid-column:-2;grid-row:1/3}.pick .q{display:none}
    .pick .x{justify-content:flex-start;grid-column:1/-2}.pick .x:empty{display:none}
    .grid{grid-template-columns:repeat(4,minmax(0,1fr))}.grid .w3,.grid .w4{grid-column:span 2}
    .seg button{padding:3px 8px}.foot{gap:7px}.gh,.go{padding-left:11px;padding-right:11px}.go.big{padding:6px 19px}
    .deal{gap:5px}.deal .lab{margin-right:0;letter-spacing:.08em}.chip{padding:3px 8px}.amt{padding:0 6px}.amt input{width:44px}
  }
  @container (max-width:669px){
    .seg{width:100%}.seg button{flex:1 1 auto;padding:4px 4px}
    .foot .go.big{flex:1 1 auto}.foot .sp{display:none}
    .say{flex:1 0 100%;order:-1}
  }
  @container (max-width:619px){
    .chip{padding:3px 11px}.amt input{width:56px}
    .main{display:flex;flex-direction:column;gap:8px}.write{order:2}
    .facts{gap:7px 12px;grid-template-columns:auto auto auto auto minmax(0,1fr)}.facts dd{font-size:13.5px}
    .who+.hist{white-space:normal}
    .cash,.cash.n1{grid-auto-flow:column;grid-template-columns:none;grid-auto-columns:auto}.cash>div:nth-child(odd){border-left:1px solid var(--line)}.cash>div:first-child{border-left:0}.cash>div:nth-child(n+3){border-top:0}.cash.n3>div:last-child{grid-column:auto}
    .cash>div{padding:4px 7px 5px 8px;grid-template-columns:minmax(0,1fr)}.cash .v{font-size:16px}.cash small{line-height:1.25}.cash small span{display:inline}.cash .o{display:none!important}
    .txt{max-height:136px}
    .sfs{display:none}
    .lane{font-size:16px}
    .grid{grid-template-columns:repeat(2,minmax(0,1fr))}.grid .w2,.grid .w3,.grid .w4{grid-column:span 2}
    .ed .foot .hist{flex:1 1 0}
    .one .x3{display:none}
  }
  @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;

  const CHEV = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true"><path d="M2.5 8l3.4 3.4L12.6 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ---------- what he did on an email is remembered here, so a refresh (or leaving and coming back) never loses it ----------
  const MEMO = new Map(), LOOKUP = new Map(), INST = new WeakMap(), LIVE = new Set();
  const fresh = () => ({ view: 'main', kind: '', texts: {}, bases: {}, amounts: {}, pick: null, mods: {}, closed: false, draft: null, isNew: false, doneAt: 0, doneText: '', checkedAt: 0 });
  function memo(k) {
    if (!MEMO.has(k)) { MEMO.set(k, fresh()); if (MEMO.size > 200) MEMO.delete(MEMO.keys().next().value); }
    return MEMO.get(k);
  }
  const mailOf = inq => String((inq.from && inq.from.email) || inq.from || '').toLowerCase();

  // ---------- the load on the bar = the book's load + what he changed here ----------
  function baseLoad(I) {
    const p = I.st.pick;
    if (!p) return I.ctx.load || null;
    if (p.uid) { const r = I.ranked.find(x => x.load.uid === p.uid); if (r) { if (r.load.edited) I.st.mods.edit = null; return r.load; } }
    return p.load || null;
  }
  function derive(I) {
    const base = baseLoad(I), m = I.st.mods;
    I.orig = base;
    let l = base;
    if (l && m.edit) l = Object.assign({}, l, m.edit);
    if (l && m.sf) l = safe(() => TR.useSf(l), l) || l;
    if (l && m.open) l = Object.assign({}, l, { covered: false, cancelled: false, checks: [], sf: null, sfPast: l.sf ? { name: l.sf.name, status: l.sf.status, url: l.sf.url } : l.sfPast });
    if (l && m.rate !== undefined) l = Object.assign({}, l, { rate: m.rate });
    I.load = l; I.host._load = l;
  }
  // he changed the load himself: the text is written again from it
  const rewrite = I => { I.st.texts = {}; I.st.bases = {}; };
  const closedLoad = l => !!(l && (l.covered || l.cancelled));

  function amountFor(I, k) {
    const a = I.st.amounts[k];
    if (a !== undefined) return toNum(a);
    if (k === 'accept') return toNum(I.inq.offer) || toNum(I.load && I.load.rate) || toNum(I.inq.postedRate);
    return null;
  }
  function replies(I) {
    const { inq, load } = I, S = I.ctx.settings || {};
    const kind = I.st.kind, amount = amountFor(I, kind === 'accept' ? 'accept' : 'counter');
    const list = safe(() => TR.quickReplies(load, inq, S, { amount: amount || undefined }), null);
    const out = (Array.isArray(list) ? list : []).filter(r => r && r.k && LABEL[r.k]).map(r => ({ k: r.k, label: LABEL[r.k], text: String(r.text || ''), need: r.need || '' }));
    if (!out.some(r => r.k === 'details' && r.text)) {
      const text = safe(() => TR.buildReply(load, inq, S), '') || '';
      const i = out.findIndex(r => r.k === 'details'), d = { k: 'details', label: LABEL.details, text, need: '' };
      if (i >= 0) out[i] = d; else out.unshift(d);
    }
    if (!out.some(r => r.k === 'covered')) out.push({ k: 'covered', label: LABEL.covered, text: safe(() => TR.buildReply(Object.assign({}, load, { covered: true }), inq, S), '') || '', need: '' });
    return out;
  }
  function choose(I) { // which answer is showing
    const st = I.st, dead = closedLoad(I.load);
    let k = st.kind || (dead ? 'covered' : 'details');
    if (dead && !st.texts[k] && /^(details|counter|accept)$/.test(k)) k = 'covered';
    I.list = replies(I);
    if (!I.list.some(r => r.k === k)) k = 'details';
    if (k !== st.kind && st.kind) { const was = st.kind; st.kind = k; I.list = replies(I); st.kind = was; }
    I.kind = k; I.cur = I.list.find(r => r.k === k);
    I.auto = I.cur.need === 'amount' && !amountFor(I, k) ? '' : I.cur.text;
    I.text = st.texts[k] !== undefined ? st.texts[k] : I.auto;
  }

  // ---------- ledger + Salesforce history ----------
  const log = I => { const l = safe(() => I.ctx.api.log(), []); return Array.isArray(l) ? l : []; };
  const keyOf = I => I.ctx.key || safe(() => pro().entry(I.inq, I.load, I.ctx.conv).key, '') || '';
  const send = (I, msg) => { try { return Promise.resolve(I.ctx.api.send(msg)).catch(() => null); } catch (e) { return Promise.resolve(null); } };
  function lookup(I) {
    const { mc, dot } = I.inq, email = mailOf(I.inq);
    if (!mc && !dot && !email) return;
    const k = [mc || '', dot || '', email].join('|');
    I.lookKey = k;
    if (LOOKUP.has(k)) return;
    LOOKUP.set(k, null);
    if (LOOKUP.size > 300) LOOKUP.delete(LOOKUP.keys().next().value);
    send(I, { type: 'CARRIER_LOOKUP', mc: mc || '', dot: dot || '', email }).then(r => {
      if (!r || !r.ok) { LOOKUP.delete(k); return; }
      LOOKUP.set(k, r);
      LIVE.forEach(x => { if (x.lookKey === k && x.host.isConnected) patchWho(x); });
    });
  }

  // ---------- drawing ----------
  const laneHtml = (o, d) => `<span>${esc(place(o) || '?')}</span> <i aria-label="to">→</i> <span>${esc(place(d) || '?')}</span>`;
  const nStops = l => l && l.picks && l.drops && l.picks.length + l.drops.length > 2 ? [l.picks.length, l.drops.length] : null;

  function header(I, one) {
    const { inq, load, st } = I, l = load && !load.standIn ? load : null, tags = [];
    const o = l ? l.origin : inq.lane && inq.lane.o, d = l ? l.dest : inq.lane && inq.lane.d;
    const src = SRC_NAME[safe(() => TR.sourceOf(inq, l), '')] || 'Email';
    if (!one && l) {
      const sf = l.sf;
      if (sf && sf.name) { const t = `${esc(sf.name)}${sf.status ? `<span class="sfs"> · ${esc(sf.status)}</span>` : ''}`; tags.push(link(sf.url) ? `<a class="tag" href="${esc(link(sf.url))}" target="_blank" rel="noopener" title="Open in Salesforce${sf.by ? '. Built by ' + esc(sf.by) : ''}">${t} ↗</a>` : `<span class="tag">${t}</span>`); }
      if (sf && sf.by && !l.teammate) tags.push(`<span class="tag gold">Built by ${esc(sf.by)}</span>`);
      if (!sf && l.src !== 'salesforce' && l.src !== 'manual' && safe(() => I.ctx.status.sf.ok, false) && !l.sfPast) tags.push('<span class="tag gold">Not built in Salesforce</span>');
      if (!sf && l.sfPast && l.sfPast.name) { const t = `Earlier ${esc(l.sfPast.name)}: ${esc(String(l.sfPast.status || '').toLowerCase())}`; tags.push(link(l.sfPast.url) ? `<a class="tag" href="${esc(link(l.sfPast.url))}" target="_blank" rel="noopener" title="An earlier load on this lane, not this post">${t} ↗</a>` : `<span class="tag" title="An earlier load on this lane, not this post">${t}</span>`); }
      if (l.teammate) tags.push(`<span class="tag gold"${sf && sf.by ? ` title="Built by ${esc(sf.by)}"` : ''}>Teammate's post</span>`);
      if (l.down) tags.push('<span class="tag gold">Not on the boards now</span>');
      if (l.sameBoardTwice) tags.push(`<span class="tag" title="The same load is up more than once">Posted ${esc(l.copies || 2)} times</span>`);
      if (l.src === 'manual') tags.push('<span class="tag">Saved by you</span>');
      if (inq.replied) tags.push('<span class="tag ok">You already answered</span>');
    }
    if (one) { const w = wants(I); tags.push(`<span class="who1 cut x3">${esc(carrierName(I))}</span>`, `<span class="tag ${closedLoad(l) ? 'bad' : w.c === 'ok' ? 'ok' : w.c === 'gold' ? 'gold' : ''}">${closedLoad(l) ? (l.cancelled ? 'Cancelled' : 'Covered') : esc(w.t)}</span>`); }
    const other = !one && l && st.view === 'main' ? '<button class="quiet x3" data-act="change" data-k="change" title="Pick another load or enter one">Wrong load?</button>' : '';
    const lane = o || d ? laneHtml(o, d) : esc(inq.subject || 'Carrier email');
    return `<div class="top${one ? ' one' : ''}" data-act="toggle"><span class="word">TRUCKR</span><div class="lane${one ? ' cut' : ''}" title="${esc(inq.subject || '')}">${lane}</div><span class="tag src">${esc(src)}</span><div class="tags">${tags.join('')}</div><span class="sp"></span>
      <div class="acts">${other}<button class="quiet x3${I.menu ? ' on' : ''}" data-act="menu" data-k="menu" aria-haspopup="menu" aria-expanded="${!!I.menu}">Not a load inquiry</button>${I.menu ? menuHtml(I) : ''}
      <button class="chev" data-act="fold" data-k="fold" aria-expanded="${!one}" aria-label="${one ? 'Show TRUCKR' : 'Collapse TRUCKR'}" title="${one ? 'Show' : 'Collapse'}">${CHEV}</button></div></div>`;
  }
  const menuHtml = I => `<div class="menu" role="menu"><button role="menuitem" data-act="mute" data-how="thread" data-k="m1">Hide it on this email<small>TRUCKR stays off this conversation</small></button><button role="menuitem" data-act="mute" data-how="sender" data-k="m2">Never show for this sender<small>${esc(mailOf(I.inq) || 'this address')}</small></button></div>`;

  function carrierName(I) {
    const { inq } = I, em = mailOf(inq), ent = safe(() => pro().entry(inq, I.load, I.ctx.conv).name, '');
    return String(inq.company || ent || inq.fromName || (inq.from && inq.from.name) || em || 'Carrier').trim();
  }
  function wants(I) { // what they want, in a few words
    const { inq, load } = I, of = toNum(inq.offer);
    if (inq.offer === 'posted') return { t: 'Takes your posted rate', c: 'ok' };
    if (of) return { t: 'Asks ' + money(of), c: load && load.rate && of <= load.rate ? 'ok' : 'gold' };
    const a = String(inq.ask || '').split(' · ').filter(Boolean).map(x => x.replace(/^asking (?:about )?/i, '').replace(/\?$/, ''));
    if (a.length) return { t: 'Asks about ' + a.join(', ').replace(/deliver straight thru/i, 'delivering straight through'), c: '' };
    return { t: 'Wants the details', c: '' };
  }
  const ago = v => { const t = typeof v === 'number' ? v : Date.parse(v || ''); if (!t) return ''; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  const ACT_WORD = { details: 'you sent details', counter: 'you countered', accept: 'you agreed', pass: 'you passed', covered: 'you said covered', info: 'you asked for info' };
  function whoHtml(I) {
    const { inq } = I, em = mailOf(inq), w = wants(I), bits = [];
    let stop = '', tip = '';
    const ids = [inq.mc ? 'MC ' + inq.mc : '', !inq.mc && inq.dot ? 'DOT ' + inq.dot : ''].filter(Boolean).join(' ');
    const key = keyOf(I), past = log(I).filter(e => e && e.key !== key && !(e.conv && e.conv === I.ctx.conv && String(e.from || '').toLowerCase() === em));
    const c = past.length ? safe(() => pro().carrier(past, { from: em, mc: inq.mc || '', dot: inq.dot || '' }), null) : null;
    if (c && c.times > 0) {
      const mine = past.filter(e => e.act && safe(() => pro().sameCarrier(e, { from: em, mc: inq.mc || '', dot: inq.dot || '' }), false)).sort((x, y) => (y.actAt || 0) - (x.actAt || 0))[0], aw = mine && ACT_WORD[mine.act];
      bits.push(`<b>Asked ${c.times === 1 ? 'once' : plural(c.times, 'time')} before</b>${ago(c.last) ? ', ' + (c.times === 1 ? '' : 'last ') + esc(ago(c.last)) : ''}${toNum(c.lastOffer) ? ' at ' + esc(money(c.lastOffer)) : ''}${aw ? ', ' + aw : ''}`);
    }
    const s = I.lookKey && LOOKUP.get(I.lookKey);
    if (s && s.found) {
      const sv = String(s.status || '').toLowerCase(), warn = { 'do not use': ['bad', 'Do not use'], rejected: ['gold', 'needs approval again'], 'not set up': ['gold', 'not set up yet'] }[sv];
      const w0 = String(s.name || '').toLowerCase().split(/[^a-z0-9]+/)[0], nm = w0 && !carrierName(I).toLowerCase().includes(w0) ? esc(s.name) + ', ' : '';
      const when = s.lastLoad && md(s.lastLoad) ? ', last ' + esc(md(s.lastLoad)) : '';
      const t = `${nm}${warn && warn[0] === 'bad' ? '' : (warn ? `<span class="${warn[0]}">${warn[1]}</span>` : esc(sv || 'on file')) + ', '}${s.loads > 0 ? `<b>${esc(plural(s.loads, 'load'))}${c ? '' : ' with us'}</b>${c ? '' : when}` : 'no loads yet'}`;
      tip = [s.name, s.lastLane ? 'Last load ' + s.lastLane + when.replace(', last', '') : '', s.note].filter(Boolean).join('. ');
      if (warn && warn[0] === 'bad') stop = '<span class="tag bad">Marked do not use</span>';
      bits.push(link(s.url) ? `<a href="${esc(link(s.url))}" target="_blank" rel="noopener">Salesforce</a>: ${t}` : `Salesforce: ${t}`);
    }
    return `<div class="who"><span class="n cut" title="${esc(em)}">${esc(carrierName(I))}</span>${ids ? `<span class="m">${esc(ids)}</span>` : ''}<span class="w ${w.c}">${esc(w.t)}</span>${stop}</div>${bits.length ? `<div class="hist" title="${esc(tip)}">${bits.join(' · ')}</div>` : ''}`;
  }

  function notices(I) {
    const l = I.load, out = []; if (!l || l.standIn) return '';
    if (closedLoad(l)) out.push(`<div class="note stop" role="alert"><span class="t"><b>${l.cancelled ? 'Cancelled' : 'Covered'} in Salesforce.</b> Take the post down.</span><button class="gh" data-act="open" data-k="open" title="A new quote on this lane: answer with the load details">It's open again</button></div>`);
    else {
      const ch = (l.checks || []).filter(c => c && c.k !== 'status');
      if (ch.length && l.sf) out.push(`<div class="note"><span class="t"><b>Post vs Salesforce:</b> ${ch.map(c => `${esc(c.k)} ${esc(c.post)} vs <s>${esc(c.sf)}</s>`).join(' · ')}</span><button class="gh" data-act="usesf" data-k="usesf">Use Salesforce details</button></div>`);
    }
    // a board TRUCKR couldn't read: say so, because the rate and details may be from before your last edit
    if (!closedLoad(l)) {
      const live = (I.ctx.status && I.ctx.status.live) || {}, bad = [['dat', 'DAT'], ['truckstop', 'Truckstop']].filter(([k]) => live[k] && (!live[k].ok || live[k].cached) && ((l.boards || []).includes(k) || (!l.fromLive && k === 'dat')));
      if (bad.length) { const names = bad.map(b => b[1]).join(' and '), away = bad.filter(([k]) => /other computer|elsewhere/i.test(live[k].error || ''));
        out.push(`<div class="note stop" role="alert"><span class="t"><b>Check the rate.</b> ${away.length ? `${esc(names)} is in use on your other computer, so these details may be old.` : `TRUCKR can't read ${esc(names)} right now, so these details may be old. Open ${esc(names)} and sign in.`}</span>${away.length ? `<button class="gh" data-act="here" data-site="${esc(away.map(b => b[0]).join())}" data-k="here">Use it here</button>` : ''}</div>`); }
    }
    if (I.ctx.forced && I.ctx.gate && I.ctx.gate.show === false && I.ctx.gate.why) out.push(`<div class="hist" style="margin-top:7px">You opened TRUCKR here. It stayed off because: ${esc(I.ctx.gate.why)}</div>`);
    return out.join('');
  }

  function factsHtml(I) {
    const l = I.load, S = I.ctx.settings || {};
    // the dates and hours exactly as the reply says them
    const say = safe(() => TR.buildReply(Object.assign({}, l, { covered: false, cancelled: false }), I.inq, Object.assign({}, S, { showDates: true })), '') || '';
    const cell = (k, iso) => { const m = say.match(new RegExp('^' + k + ' (?:(\\d{1,2}/\\d{1,2}) )?(.*)$', 'm')) || []; return { d: m[1] || md(iso), h: (m[2] || '').trim() }; };
    const pu = cell('PU', l.pickupDate), del = cell('DEL', l.deliveryDate);
    const miss = t => `<span class="miss">${t}</span>`;
    const eq = l.equipmentName || l.equipment || '';
    const com = safe(() => TR.customerCommodity(l) || TR.carrierCommodity(l.commodity), l.commodity) || '';
    const f = (t, v, s, c) => `<div class="${c || ''}"><dt class="lab">${t}</dt><dd class="${c === 'com' ? 'two' : ''}">${v}${s ? `<small>${s}</small>` : ''}</dd></div>`;
    const day = d => `${esc(d || 'No date')}`;
    const S2 = nStops(l);
    return `<dl class="facts">${f('Pickup', day(pu.d), esc(pu.h))}${f('Delivery', day(del.d), esc(del.h) + (l.deliveryDate || !del.d ? '' : ' est.'))}${f('Truck', eq ? esc(eq.charAt(0).toUpperCase() + eq.slice(1)) : miss('Missing'), l.length ? esc(Math.round(l.length)) + ' ft' : miss('No length'))}${f('Weight', l.weight ? esc(lbs(l.weight)) : miss('Missing'), l.miles ? esc(Math.round(l.miles).toLocaleString('en-US')) + ' mi' : '')}${f('Commodity', com ? esc(com) : miss('Missing'), '', 'com')}</dl>`
      + (S2 ? `<div class="stops"><span class="lab">${S2[0]} PU ${S2[1]} DEL</span>${esc([].concat(l.picks, l.drops).map(place).filter(Boolean).join(' → '))}</div>` : '');
  }

  function moneyHtml(I) {
    const { load: l, inq, st } = I, of = toNum(inq.offer), rate = toNum(l.rate), max = toNum(l.sf && l.sf.max), cells = [];
    const had = toNum(I.orig && I.orig.rate) || (st.mods.edit && toNum(st.mods.edit.rate)) || (st.mods.sf && rate);
    if (rate && had && st.mods.rate === undefined) cells.push(`<div><span class="lab">Your post</span><span class="v">${money(rate)}</span>${l.miles ? `<small><span>$${(rate / l.miles).toFixed(2)}</span> <span>a mile</span></small>` : ''}</div>`);
    else cells.push(`<div><label><span class="lab">No posted rate</span><span class="add"><span class="amt">$<input data-in="rate" data-k="rate" inputmode="numeric" autocomplete="off" placeholder="Add one" aria-label="Add a rate to the reply" value="${esc(st.mods.rate ? st.mods.rate.toLocaleString('en-US') : '')}"></span><small><span>blank asks</span> <span>for theirs</span></small></span></label></div>`);
    if (!rate && toNum(l.sf && l.sf.offer)) cells.push(`<div class="mine"><span class="lab">Salesforce offer</span><span class="v">${money(toNum(l.sf.offer))}</span><small title="Never goes in a reply"><span>only you</span> <span>see this</span></small></div>`);
    if (of) {
      const gap = rate ? of - rate : 0, over = max && of > max;
      cells.push(`<div class="${over ? 'over' : !rate ? '' : gap > 0 ? 'up' : 'good'}"><span class="lab">They ask</span><span class="v">${money(of)}</span>${!rate ? '' : `<small><span>${gap ? money(Math.abs(gap)) + (gap > 0 ? ' over' : ' under') : 'same as'}</span> <span${gap ? ' class="o"' : ''}>your post</span></small>`}</div>`);
    }
    const fl = l.uid ? safe(() => pro().forLoad(log(I), l), null) : null, best = fl && toNum(fl.best && typeof fl.best === 'object' ? fl.best.amount : fl.best), n = fl && fl.n || 0;
    if (best) cells.push(`<div class="${of && best >= of ? 'good' : ''}"><span class="lab">Best so far</span><span class="v">${money(best)}</span><small><span>${of && best >= of ? 'this one' : 'of ' + esc(n)}</span> <span>${of && best >= of ? (n > 1 ? 'of ' + esc(n) : 'only offer') : n === 1 ? 'carrier' : 'carriers'}</span></small></div>`);
    else if (n > 1) cells.push(`<div><span class="lab">Asked so far</span><span class="v">${esc(n)}</span><small><span>carriers,</span> <span>no offers</span></small></div>`);
    if (max) cells.push(`<div class="mine"><span class="lab">Max pay</span><span class="v">${money(max)}</span><small title="Never goes in a reply"><span>only you</span> <span>see this</span></small></div>`);
    return `<div class="cash n${cells.length}">${cells.join('')}</div>`;
  }

  function counters(I) {
    const max = toNum(I.load.sf && I.load.sf.max);
    const c = safe(() => pro().counter(I.load, I.inq), []);
    return [...new Set((Array.isArray(c) ? c : []).map(toNum).filter(x => x && !(max && x > max)))].slice(0, 3);
  }
  function dealHtml(I) {
    if (closedLoad(I.load)) return '';
    const of = toNum(I.inq.offer), need = !!TAKES[I.kind], k = need ? I.kind : 'counter';
    if (!need && !(of && I.list.some(r => r.k === 'counter'))) return '';
    if (!I.list.some(r => r.k === k)) return '';
    const v = amountFor(I, k), chips = k === 'counter' ? counters(I) : [...new Set([of, toNum(I.load.rate)].filter(Boolean))];
    const raw = I.st.amounts[k];
    return `<div class="deal"><span class="lab">${k === 'accept' ? 'Agree at' : 'Counter at'}</span>${chips.map((c, i) => `<button class="chip${need && v === c ? ' on' : ''}" data-act="chip" data-kind="${esc(k)}" data-v="${c}" data-k="chip${i}" aria-pressed="${need && v === c}">${money(c)}</button>`).join('')}<label class="amt${need ? ' on' : ''}">$<input data-in="amount" data-kind="${esc(k)}" data-k="amount" inputmode="numeric" autocomplete="off" placeholder="${chips.length ? 'Other' : 'Rate'}" aria-label="${k === 'accept' ? 'Rate you agree to' : 'Your counter offer'}" value="${esc(need ? (raw !== undefined ? raw : v ? v.toLocaleString('en-US') : '') : '')}"></label><span class="warn" data-warn>${esc(overMax(I))}</span></div>`;
  }
  const overMax = I => { const max = toNum(I.load && I.load.sf && I.load.sf.max), v = TAKES[I.kind] && amountFor(I, I.kind); return max && v && v > max ? 'Over your max pay' : ''; };

  function editedHtml(I) {
    const st = I.st, k = I.kind, on = st.texts[k] !== undefined && st.texts[k] !== I.auto, stale = on && st.bases[k] !== undefined && st.bases[k] !== I.auto && !!I.auto;
    return `<div class="edited${stale ? ' gold' : ''}" data-edited ${on ? '' : 'hidden'}><span>${stale ? 'The load changed since you edited this.' : 'Edited by you.'}</span><button class="quiet red" data-act="reset" data-k="reset">${stale ? 'Use the new text' : 'Start over'}</button></div>`;
  }
  function mainHtml(I) {
    const dead = closedLoad(I.load), si = I.load.standIn;
    const seg = I.list.map(r => { const off = dead && /^(details|counter|accept)$/.test(r.k) && r.k !== I.kind; return `<button role="radio" aria-checked="${r.k === I.kind}" tabindex="${r.k === I.kind ? 0 : -1}" class="${r.k === I.kind ? 'on' : ''}" data-act="kind" data-kind="${esc(r.k)}" data-k="seg-${esc(r.k)}" ${off ? 'disabled title="Press It\'s open again first"' : `title="${esc(TIP[r.k])}"`}>${esc(r.label)}</button>`; }).join('');
    const write = `<div class="write"><textarea class="txt" data-in="text" data-k="text" spellcheck="true" aria-label="Your reply" placeholder="${TAKES[I.kind] ? 'Enter your rate and the reply writes itself.' : 'Your reply'}">${esc(I.text)}</textarea>${editedHtml(I)}</div>`;
    const info = `<div class="info"><div data-who>${whoHtml(I)}</div>${si ? '<div class="hist">No posted load matches this email, so the reply says it is covered.</div>' : `${factsHtml(I)}<div class="bid"><div data-money>${moneyHtml(I)}</div>${dealHtml(I)}</div>`}</div>`;
    const go = `<button class="go big" data-act="reply" data-k="reply" title="Opens Outlook's reply with this text. You press Send." ${I.sending ? 'disabled' : ''}>${I.sending ? 'Opening' : 'Reply'}</button><button class="gh" data-act="copy" data-k="copy">Copy</button>`;
    return `<div class="main">${write}${info}</div>
      <div class="foot">${go}${si ? '<button class="quiet red" data-act="change" data-k="change">Back to your loads</button>' : `<div class="seg" role="radiogroup" aria-label="Answer with">${seg}</div>`}${sayHtml(I)}<span class="sp"></span>${si ? '' : '<button class="gh" data-act="edit" data-k="edit">Edit load</button>'}</div>`;
  }
  const sayHtml = I => `<span class="say${I.say && I.say.bad ? ' bad' : ''}" data-say role="status" aria-live="polite">${esc(I.say ? I.say.t : '')}</span>`;

  function pickHtml(I) {
    const { inq, ranked, st } = I, same = ranked.filter(r => r.s >= 85), two = !I.ctx.load && same.length > 1;
    const rows = ranked.slice(0, st.more ? 8 : two ? Math.min(4, same.length) : 3);
    const lane = inq.lane ? safe(() => TR.laneText(inq.lane.o, inq.lane.d), '') : '';
    let ask;
    if (two) ask = `You have ${same.length} loads on this lane. <small>Pick the one they mean.</small>`;
    else if (ranked.length) ask = st.pick || I.ctx.load ? 'Which load is it?' : `No sure match${lane ? ' for ' + esc(lane) : ''}. <small>Is it one of these?</small>`;
    else ask = `No posted load matches${lane ? ' ' + esc(lane) : ' this email'}.`;
    const waiting = !I.ctx.load && !st.pick && !two && !I.host._synced && Date.now() - st.checkedAt < 12000;
    if (waiting) ask += ' <small>Checking DAT, Truckstop and Salesforce.</small>';
    // what tells the loads apart is shown in white
    const val = { d: l => md(l.pickupDate), e: l => String(l.equipmentName || l.equipment || ''), w: l => l.weight ? lbs(l.weight) : '', n: l => l.length ? Math.round(l.length) + ' ft' : '', r: l => l.rate ? money(l.rate) : 'No rate' };
    const diff = {}; Object.keys(val).forEach(k => { diff[k] = new Set((two ? same : rows).map(r => val[k](r.load))).size > 1; });
    const row = r => {
      const l = r.load, i = ranked.indexOf(r), c = k => `<span class="${diff[k] ? 'd' : ''} cut">${esc(k === 'd' && val.d(l) ? 'PU ' + val.d(l) : val[k](l))}</span>`, S = nStops(l), x = [];
      if (l.customer) x.push(`<span class="cu cut">${esc(l.customer)}</span>`);
      if (closedLoad(l)) x.push(`<span class="tag bad">${l.cancelled ? 'Cancelled' : 'Covered'}</span>`);
      if (l.teammate) x.push('<span class="tag gold">Teammate</span>');
      if (l.down) x.push('<span class="tag gold">Not posted now</span>');
      if (S) x.push(`<span class="tag">${S[0]} PU ${S[1]} DEL</span>`);
      if (l.sf && l.sf.name) x.push(`<span class="tag q">${esc(l.sf.name)}</span>`);
      return `<button class="pick${closedLoad(l) ? ' dead' : ''}" data-act="pick" data-i="${i}" data-k="pick${i}"><span class="l cut">${esc(safe(() => TR.laneText(l.origin, l.dest), ''))}</span>${c('d')}${c('e')}${c('w')}${c('n')}${c('r')}<span class="x">${x.join('')}</span><span class="go2" aria-hidden="true">›</span></button>`;
    };
    const back = st.view === 'pick' && I.load && !I.load.standIn;
    return `<div class="ask">${ask}</div>${rows.length ? `<div class="picks">${rows.map(row).join('')}</div>` : ''}
      <div class="foot"><button class="${rows.length ? 'gh' : 'go'}" data-act="new" data-k="new">${rows.length ? 'Not listed: enter details' : 'Enter details'}</button><button class="gh" data-act="saycovered" data-k="saycovered" title="Answer that it is covered">Say it's covered</button>${ranked.length > rows.length ? `<button class="quiet" data-act="more" data-k="more">Show ${ranked.length - rows.length} more</button>` : ''}<span class="sp"></span>${sayHtml(I)}${back ? '<button class="gh" data-act="back" data-k="back">Cancel</button>' : ''}</div>`;
  }

  function draftOf(I, isNew) {
    const { inq } = I, l = !isNew && I.load || {}, src = safe(() => TR.sourceOf(inq, l), '');
    const h = l.hours || {}, H = (src === 'truckstop' ? [h.ts, h.dat, h.any] : [h.dat, h.ts, h.any]).find(x => x && (x.pu || x.del)) || {};
    return { from: place(inq.lane && inq.lane.o), to: place(inq.lane && inq.lane.d), puDate: md(l.pickupDate || inq.date || ''), pu: H.pu || '', delDate: md(l.deliveryDate || ''), del: H.del || '', weight: l.weight || '', length: l.length || '', commodity: l.commodity || '', rate: l.rate || '', equipmentName: l.equipmentName || inq.equipment || '', notes: [l.notes, (l.options || []).join(', ')].filter(Boolean).join(', ') };
  }
  function editHtml(I) {
    const d = I.st.draft || (I.st.draft = draftOf(I, I.st.isNew));
    const f = (k, t, ph, c, im) => `<label class="${c || ''}"><span class="lab">${t}</span><input data-in="f" data-f="${k}" data-k="f-${k}" value="${esc(d[k])}" placeholder="${esc(ph || '')}" autocomplete="off" ${im ? 'inputmode="numeric"' : ''}></label>`;
    return `<div class="ed"><div class="grid">${I.st.isNew ? f('from', 'Pickup city', 'Toledo, OH', 'w3') + f('to', 'Delivery city', 'Erie, PA', 'w3') : ''}${f('puDate', 'Pickup date', '11/12')}${f('pu', 'Pickup hours', '07:00-15:00')}${f('delDate', 'Delivery date', '11/13')}${f('del', 'Delivery hours', '07:00-15:00')}${f('equipmentName', 'Truck', 'Flatbed')}${f('length', 'Length (ft)', '48', '', 1)}${f('weight', 'Weight (lbs)', '42,000', '', 1)}${f('rate', 'Rate ($)', 'Optional', '', 1)}${f('commodity', 'Commodity', 'Steel coils', 'w2')}${f('notes', 'Tarps, straps, notes', 'Tarps, coil racks', 'w2')}</div>
      <div class="foot"><span class="hist">Saved for this load, so the next carrier gets it too.</span><span class="sp"></span>${sayHtml(I)}<button class="gh" data-act="cancel" data-k="cancel">Cancel</button><button class="go" data-act="save" data-k="save">Save</button></div></div>`;
  }

  function lineHtml(I) {
    const st = I.st, muted = st.view === 'muted';
    return `<div class="top one"><span class="word">TRUCKR</span><span class="done" role="status">${muted ? '' : TICK}<span>${muted ? 'Hidden. Press Alt+Shift+T to bring it back.' : 'Reply opened. Press Send in Outlook.'}</span></span>${!muted && st.doneText ? `<span class="who1 cut x3">${esc(st.doneText)}</span>` : ''}<span class="sp"></span>${muted ? '' : '<button class="quiet" data-act="again" data-k="again">Show the bar</button>'}</div>`;
  }

  function render(I) {
    const { root, st } = I; if (!root) return;
    const a = root.activeElement, fk = I.focus || (a && a.dataset && a.dataset.k), sel = !I.focus && a && a.matches && a.matches('textarea,input') ? [a.selectionStart, a.selectionEnd, a.scrollTop] : null;
    I.focus = '';
    derive(I);
    if (I.load) choose(I); else { I.list = []; I.cur = null; I.kind = ''; I.text = I.auto = ''; }
    let cls = '', html;
    const view = st.view === 'main' && !I.load ? 'pick' : st.view;
    if (view === 'done' || view === 'muted') { cls = 'line'; html = lineHtml(I); }
    else if (st.closed) { cls = 'line closed'; html = header(I, true); }
    else { cls = closedLoad(I.load) && view === 'main' ? 'stop' : ''; html = header(I) + (view === 'edit' ? editHtml(I) : view === 'pick' ? pickHtml(I) : notices(I) + mainHtml(I)); }
    I.shown = view;
    I.wrap.innerHTML = `<div class="bar ${cls}" role="region" aria-label="TRUCKR reply">${html}</div>`;
    fit(I);
    if (fk) {
      const n = [...root.querySelectorAll('[data-k]')].find(x => x.dataset.k === fk);
      if (n) { n.focus({ preventScroll: true }); if (sel && n.matches('textarea,input')) { try { n.setSelectionRange(sel[0], sel[1]); n.scrollTop = sel[2]; } catch (e) { /* */ } } }
    }
  }
  // the box is as tall as the text, up to a limit, so the email stays in view
  function fit(I) {
    const t = I.root.querySelector('.txt'); if (!t) return;
    const right = t.parentElement; t.style.height = '0'; t.style.flex = 'none'; t.style.minHeight = '0';
    const need = t.scrollHeight + 3; t.style.height = ''; t.style.flex = '';
    t.style.minHeight = Math.max(72, Math.min(172, need)) + 'px'; right.dataset.h = need;
  }
  function patchWho(I) { const w = I.root.querySelector('[data-who]'); if (w) w.innerHTML = whoHtml(I); }
  function patchLog(I) { patchWho(I); const m = I.root.querySelector('[data-money]'); if (m && !m.contains(I.root.activeElement)) m.innerHTML = moneyHtml(I); }
  function say(I, t, bad) { I.say = t ? { t, bad } : null; const e = I.root.querySelector('[data-say]'); if (e) { e.textContent = t || ''; e.className = 'say' + (bad ? ' bad' : ''); } }

  // ---------- actions ----------
  function setText(I, v) { const t = I.root.querySelector('.txt'); if (t && t.value !== v) t.value = v; I.text = v; fit(I); const e = I.root.querySelector('[data-edited]'); if (e) e.outerHTML = editedHtml(I); }
  function setKind(I, k, focus) { I.st.kind = k; say(I, ''); I.focus = focus || 'seg-' + k; render(I); }
  function setAmount(I, k, v, typed) {
    const st = I.st, before = amountFor(I, k), moved = I.kind !== k;
    st.amounts[k] = typed ? v : toNum(v) ? toNum(v).toLocaleString('en-US') : '';
    st.kind = k; I.say = null;
    const now = amountFor(I, k), mine = st.texts[k];
    if (mine !== undefined) { // his own wording stays: only the number in it moves
      const old = st.lastAmt && st.lastAmt[k] || before;
      if (now && old) st.texts[k] = mine.replace(new RegExp(money(old).replace(/[$,]/g, '\\$&') + '(?![\\d,]*\\d)', 'g'), () => money(now));
    }
    if (now) (st.lastAmt = st.lastAmt || {})[k] = now;
    if (moved || !typed) { I.focus = typed ? 'amount' : I.root.activeElement && I.root.activeElement.dataset.k; const a = I.root.activeElement, p = typed && a && a.selectionStart; render(I); if (typed) { const n = I.root.querySelector('[data-in=amount]'); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(p, p); } catch (e) { /* */ } } } if (mine !== undefined) { st.bases[k] = I.auto; setText(I, I.text); } return; }
    choose(I); if (mine !== undefined) st.bases[k] = I.auto;
    setText(I, I.text);
    I.root.querySelectorAll('.chip').forEach(c => { const on = toNum(c.dataset.v) === now; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    const w = I.root.querySelector('[data-warn]'); if (w) w.textContent = overMax(I);
  }
  function setRate(I, v) {
    const n = toNum(v);
    if (n) I.st.mods.rate = n; else if (I.orig && I.orig.rate) I.st.mods.rate = null; else delete I.st.mods.rate;
    I.rateTyped = true; delete I.st.texts.details; delete I.st.bases.details;
    derive(I); choose(I); setText(I, I.text);
  }
  function choosePick(I, pick) { const st = I.st; st.pick = pick; st.mods = {}; st.kind = ''; st.amounts = {}; st.lastAmt = {}; st.draft = null; rewrite(I); st.view = 'main'; I.say = null; I.focus = 'reply'; render(I); }

  async function copyText(I, t) {
    let ok = false;
    try { ok = !!(await I.ctx.api.copy(t)); } catch (e) { ok = false; }
    if (!ok) { try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { ok = false; } }
    return ok;
  }
  async function doReply(I) {
    if (I.sending) return false;
    const st = I.st;
    if (st.closed) { st.closed = false; render(I); }
    if (I.shown === 'done' || I.shown === 'muted') { st.view = 'main'; st.closed = false; render(I); }
    if (!I.load || I.shown === 'pick') { say(I, 'Pick the load first', true); return false; }
    if (I.shown === 'edit') { say(I, 'Save or cancel your changes first', true); return false; }
    const kind = I.kind, need = !!TAKES[kind], hold = I.cur.need === 'amount', amount = need ? amountFor(I, kind) : null, text = I.text;
    if (!text.trim() || (hold && !amount)) { say(I, hold && !amount ? 'Enter your rate first' : 'The reply is empty', true); const f = I.root.querySelector(hold && !amount ? '[data-in=amount]' : '.txt'); if (f) f.focus(); return false; }
    if (kind === 'accept' && overMax(I) && st.overOk !== amount) { st.overOk = amount; say(I, 'Over your max pay. Press Reply again to agree anyway.', true); return false; }
    const load = I.load, orig = I.orig || {}, edited = st.texts[kind] !== undefined && st.texts[kind] !== I.auto, key = keyOf(I), inq = I.inq, ctx = I.ctx;
    I.sending = true; say(I, ''); const btn = I.root.querySelector('[data-act=reply]'); if (btn) { btn.disabled = true; btn.textContent = 'Opening'; }
    let ok = false;
    try { ok = !!(await ctx.api.reply(text)); } catch (e) { ok = false; }
    I.sending = false;
    if (ok) {
      if (load.rate && orig.rate !== load.rate && load.uid && load.src !== 'manual') send(I, { type: 'SAVE_EDIT', uid: load.uid, edit: { rate: load.rate } });
      if (key) send(I, { type: 'INQUIRY_ACT', key, action: kind, amount: need ? amount : kind === 'details' ? load.rate || null : null });
      safe(() => ctx.api.markDone());
      st.view = 'done'; st.doneAt = Date.now(); st.doneText = DONE_TEXT[kind] + (amount ? ' at ' + money(amount) : '') + ' to ' + carrierName(I);
      I.say = null; render(I);
    } else {
      const c = await copyText(I, text);
      I.say = { t: c ? "Couldn't open the reply, so it's copied. Click Reply and paste." : "Couldn't open the reply. Copy the text and paste it into a reply.", bad: true };
      render(I);
    }
    send(I, { type: 'LOG_REPLY', entry: { lane: inq.lane ? safe(() => TR.laneText(inq.lane.o, inq.lane.d), inq.subject) : inq.subject, to: inq.from, mc: inq.mc, source: safe(() => TR.sourceOf(inq, load), ''), load: load.uid || '', edited, ok, kind, amount } });
    return ok;
  }

  async function saveEdit(I) {
    const st = I.st, d = st.draft || {}, { inq } = I;
    const range = v => safe(() => TR.hoursRange(v), '') || String(v || '').trim();
    const eqn = String(d.equipmentName || '').trim(), pu = range(d.pu), del = range(d.del);
    const iso = v => { const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/); if (!m) return ''; const now = new Date(); let y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : now.getFullYear(); if (!m[3] && Number(m[1]) < now.getMonth() - 5) y++; return `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`; };
    const edit = { weight: toNum(d.weight), length: toNum(d.length), commodity: String(d.commodity || '').trim(), rate: toNum(d.rate), equipmentName: eqn,
      equipment: /van/i.test(eqn) ? 'van' : /hot/i.test(eqn) ? 'hotshot' : /step/i.test(eqn) ? 'stepdeck' : /flat/i.test(eqn) ? 'flatbed' : (!st.isNew && I.load && I.load.equipment) || '',
      notes: String(d.notes || '').trim(), options: [], hours: { dat: { pu, del }, ts: { pu, del } } };
    const pd = iso(d.puDate), dd = iso(d.delDate);
    if (pd) edit.pickupDate = pd; if (dd) edit.deliveryDate = dd;
    if (st.isNew || !I.load || I.load.standIn) {
      const city = k => (safe(() => TR.cityStates(String(d[k] || '')), []) || [])[0] || (inq.lane && d[k] === place(k === 'from' ? inq.lane.o : inq.lane.d) ? (k === 'from' ? inq.lane.o : inq.lane.d) : null);
      const o = city('from'), t = city('to');
      I.root.querySelectorAll('[data-f=from],[data-f=to]').forEach(x => x.classList.toggle('need', !(x.dataset.f === 'from' ? o : t)));
      if (!o || !t) { say(I, 'Enter both cities, like Toledo, OH', true); const f = I.root.querySelector(o ? '[data-f=to]' : '[data-f=from]'); if (f) f.focus(); return; }
      const L = Object.assign({ origin: o, dest: t, pickupDate: inq.date || '', picks: [], drops: [], boards: inq.source === 'dat' || inq.source === 'truckstop' ? [inq.source] : [] }, edit);
      const r = await send(I, { type: 'SAVE_LOAD', load: L });
      if (!r || !r.ok) { say(I, "Couldn't save. Try again.", true); return; }
      choosePick(I, { uid: r.uid, load: Object.assign(L, { uid: r.uid, src: 'manual' }) });
    } else {
      send(I, { type: 'SAVE_EDIT', uid: I.load.uid, edit });
      st.mods.edit = edit; delete st.mods.rate; st.draft = null; st.view = 'main'; rewrite(I); I.focus = 'reply'; render(I);
    }
    say(I, 'Saved');
  }

  function act(I, el, e) {
    const st = I.st, a = el.dataset.act;
    if (a !== 'menu' && a !== 'mute' && I.menu) { I.menu = false; if (a === 'toggle') { render(I); return; } }
    if (a === 'toggle' || a === 'fold') { if (a === 'toggle' && e.target.closest('a,button,.menu')) return; st.closed = !st.closed; if (a === 'fold') I.focus = 'fold'; render(I); return; }
    if (a === 'menu') { I.menu = !I.menu; I.focus = I.menu ? 'm1' : 'menu'; render(I); return; }
    if (a === 'mute') {
      I.menu = false; st.view = 'muted'; render(I);
      Promise.resolve(safe(() => I.ctx.api.mute(el.dataset.how), null)).catch(() => {}).then(() => setTimeout(() => { if (st.view === 'muted' && I.host.isConnected) I.host.remove(); }, 2500));
      return;
    }
    if (a === 'kind') { if (!el.disabled) { setKind(I, el.dataset.kind, TAKES[el.dataset.kind] && !amountFor(I, el.dataset.kind) ? 'amount' : ''); } return; }
    if (a === 'chip') { setAmount(I, el.dataset.kind, el.dataset.v, false); return; }
    if (a === 'reset') { delete st.texts[I.kind]; delete st.bases[I.kind]; I.focus = 'text'; render(I); return; }
    if (a === 'reply') { doReply(I); return; }
    if (a === 'copy') { if (!I.text.trim()) { say(I, 'Nothing to copy yet', true); return; } copyText(I, I.text).then(ok => say(I, ok ? 'Copied' : "Couldn't copy", !ok)); return; }
    if (a === 'here') { el.disabled = true; el.textContent = 'Switching'; Promise.all(String(el.dataset.site || '').split(',').filter(Boolean).map(site => send(I, { type: 'TRUCKR_USE_HERE', site }))).then(() => send(I, { type: 'SYNC', mode: 'light' })); return; }
    if (a === 'usesf') { st.mods.sf = true; delete st.mods.rate; rewrite(I); I.focus = 'reply'; render(I); return; }
    if (a === 'open') { st.mods.open = true; st.kind = ''; I.focus = 'reply'; render(I); return; }
    if (a === 'change') { st.view = 'pick'; if (I.load && I.load.standIn) { st.pick = null; st.view = 'main'; } I.say = null; I.focus = 'pick0'; render(I); return; }
    if (a === 'more') { st.more = true; render(I); return; }
    if (a === 'pick') { const r = I.ranked[Number(el.dataset.i)]; if (r) { if (I.load && r.load.uid === I.load.uid && !I.load.standIn) { st.view = 'main'; render(I); } else choosePick(I, { uid: r.load.uid, load: r.load }); } return; }
    if (a === 'saycovered') { const o = I.inq.lane || {}; choosePick(I, { load: { standIn: true, uid: '', src: '', boards: [], covered: true, origin: o.o || null, dest: o.d || null, picks: [], drops: [], hours: {}, options: [], notes: '', equipment: '', equipmentName: '', commodity: '', ids: {} } }); return; }
    if (a === 'new' || a === 'edit') { st.isNew = a === 'new'; st.back = st.view; st.view = 'edit'; st.draft = null; I.say = null; I.focus = a === 'new' ? 'f-pu' : 'f-rate'; render(I); if (a === 'edit') { const f = I.root.activeElement; if (f && f.select) f.select(); } return; }
    if (a === 'cancel') { st.view = st.isNew ? st.back || 'main' : 'main'; st.draft = null; I.say = null; I.focus = st.isNew ? 'new' : 'edit'; render(I); return; }
    if (a === 'back') { st.view = 'main'; I.focus = 'change'; render(I); return; }
    if (a === 'save') { saveEdit(I); return; }
    if (a === 'again') { st.view = 'main'; st.doneAt = 0; I.focus = 'reply'; render(I); }
  }
  function typed(I, el) {
    const st = I.st; I.typedAt = Date.now();
    if (el.dataset.in === 'text') {
      if (st.texts[I.kind] === undefined) st.bases[I.kind] = I.auto;
      st.texts[I.kind] = el.value; I.text = el.value; st.kind = I.kind; if (I.say) say(I, '');
      const e = I.root.querySelector('[data-edited]'); if (e) e.outerHTML = editedHtml(I);
      if (el.value === I.auto) { delete st.texts[I.kind]; delete st.bases[I.kind]; }
      const top = el.scrollTop; fit(I); el.scrollTop = top;
    } else if (el.dataset.in === 'amount') setAmount(I, el.dataset.kind, el.value, true);
    else if (el.dataset.in === 'rate') setRate(I, el.value);
    else if (el.dataset.in === 'f') { st.draft = st.draft || {}; st.draft[el.dataset.f] = el.value; el.classList.remove('need'); }
  }
  function step(I, el, dir, sel) { const all = [...I.root.querySelectorAll(sel)].filter(x => !x.disabled), n = all[(all.indexOf(el) + dir + all.length) % all.length]; return n || null; }
  // returns true when the key was TRUCKR's
  function key(I, e, el) {
    const k = e.key, a = el.dataset && el.dataset.act;
    if (e.isComposing) return false;
    if (I.menu) {
      if (k === 'Escape') { I.menu = false; I.focus = 'menu'; render(I); return true; }
      if (k === 'ArrowDown' || k === 'ArrowUp') { const n = step(I, el, k === 'ArrowDown' ? 1 : -1, '.menu button'); if (n) n.focus(); e.preventDefault(); return true; }
    }
    if (I.shown === 'edit' && !I.st.closed) {
      if (k === 'Escape') { act(I, { dataset: { act: 'cancel' } }, e); return true; }
      if (k === 'Enter' && el.matches('input')) { e.preventDefault(); saveEdit(I); return true; }
    }
    if (k === 'Enter' && (e.ctrlKey || e.metaKey) && el.matches(FIELD)) { e.preventDefault(); doReply(I); return true; }
    if (k === 'Enter' && (el.dataset.in === 'amount' || el.dataset.in === 'rate')) { e.preventDefault(); doReply(I); return true; }
    if (k === 'Escape' && el.matches(FIELD)) { el.blur(); return true; }
    if (a === 'kind' && /^Arrow/.test(k)) { const n = step(I, el, /Right|Down/.test(k) ? 1 : -1, '.seg button'); e.preventDefault(); if (n) setKind(I, n.dataset.kind); return true; }
    if (a === 'pick' && /^Arrow(Up|Down)$/.test(k)) { const n = step(I, el, k === 'ArrowDown' ? 1 : -1, '.pick'); e.preventDefault(); if (n) n.focus(); return true; }
    return k === 'Enter' || k === ' ' || k === 'Escape';
  }

  // Outlook acts on single letters (E archives, Delete deletes). Keys pressed in the bar are caught on the window, before Outlook sees them.
  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    const inst = e => { const p = e.composedPath ? e.composedPath() : []; for (const n of p) { if (n === document) break; const I = INST.get(n); if (I) return { I, el: p[0] }; } return null; };
    const ate = new Set(); // a key the bar used on the way down is not Outlook's on the way up, even if the focus has moved by then
    ['keydown', 'keypress', 'keyup'].forEach(t => window.addEventListener(t, e => {
      if (t === 'keyup' && ate.delete(e.code)) { e.stopImmediatePropagation(); return; }
      const h = inst(e); if (!h || !h.el || !h.el.matches) return;
      const field = h.el.matches(FIELD);
      const mine = t === 'keydown' ? key(h.I, e, h.el) : /^(Enter| |Escape)$/.test(e.key);
      if (field || mine) { if (t === 'keydown') ate.add(e.code); e.stopImmediatePropagation(); }
    }, true));
    window.addEventListener('pointerdown', e => { const h = inst(e); if (h) h.I.down = Date.now(); LIVE.forEach(I => { if (!I.host.isConnected) { LIVE.delete(I); return; } if (I.menu && !e.composedPath().some(n => n.classList && (n.classList.contains('menu') || (n.dataset && n.dataset.act === 'menu')))) { if (h && h.I === I) return; I.menu = false; render(I); } }); }, true);
    window.addEventListener('pointerup', () => { setTimeout(() => LIVE.forEach(I => { I.down = 0; }), 250); }, true);
  }

  function setup(host) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const I = { host, root, st: null, menu: false, focus: '', say: null, down: 0, typedAt: 0, sending: false };
    root.innerHTML = `<style>${CSS}</style><div class="box"></div>`;
    I.wrap = root.querySelector('.box');
    root.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (e.target.closest('a')) return; if (I.menu && !e.target.closest('.menu,[data-act=menu]') && (!el || el.dataset.act === 'toggle')) { I.menu = false; render(I); return; } if (el && !el.disabled) act(I, el, e); });
    root.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.in) typed(I, e.target); e.stopPropagation(); });
    ['copy', 'cut', 'paste', 'beforeinput', 'contextmenu'].forEach(t => root.addEventListener(t, e => { if (e.target.matches && e.target.matches(FIELD)) e.stopPropagation(); }));
    let last = null;
    root.addEventListener('pointermove', e => {
      const el = e.target.closest ? e.target.closest('.go,.gh') : null;
      if (last && last !== el) { last.style.removeProperty('--mx'); last.style.removeProperty('--my'); }
      last = el; if (!el) return;
      const r = el.getBoundingClientRect(); el.style.setProperty('--mx', Math.round(e.clientX - r.left) + 'px'); el.style.setProperty('--my', Math.round(e.clientY - r.top) + 'px');
    }, { passive: true });
    // true while he is in the middle of something: a refresh waits. A field left alone for a minute doesn't hold it up (his text is kept anyway).
    const busy = () => { const a = root.activeElement; return !!(I.sending || I.menu || (I.down && Date.now() - I.down < 5000) || (I.st && I.st.view === 'edit' && !I.st.closed) || (a && a.matches(FIELD) && Date.now() - Math.max(I.typedAt, I.focusAt || 0) < 60000)); };
    root.addEventListener('focusin', () => { I.focusAt = Date.now(); });
    try { Object.defineProperty(host, '_busy', { configurable: true, get: busy, set() { /* worked out live */ } }); } catch (e) { /* */ }
    host._reply = () => doReply(I);
    if (typeof ResizeObserver !== 'undefined') { let w = 0; new ResizeObserver(() => { const n = host.clientWidth; if (n && Math.abs(n - w) > 1) { w = n; fit(I); } }).observe(host); }
    INST.set(host, I); LIVE.add(I);
    return I;
  }

  function mount(host, ctx) {
    fonts(host.ownerDocument); wire();
    let I = INST.get(host); const isNew = !I;
    if (!I) I = setup(host);
    LIVE.forEach(x => { if (x !== I && !x.host.isConnected) LIVE.delete(x); }); LIVE.add(I);
    I.ctx = Object.assign({ settings: {}, m: {} }, ctx); I.ctx.api = ctx.api || {};
    I.inq = ctx.inq || {}; I.ranked = ((ctx.m && ctx.m.ranked) || []).filter(r => r && r.load);
    const conv = ctx.conv || I.inq.subject || '', k = conv + '|' + mailOf(I.inq) + '|' + (ctx.id || ''); /* one memory per email: the same carrier can write twice under one subject */
    const first = isNew || I.memoKey !== k, asked = !!ctx.forced && !I.wasForced; I.wasForced = !!ctx.forced;
    if (I.memoKey !== k) { I.memoKey = k; I.menu = false; I.say = null; }
    const st = I.st = memo(k);
    if (!st.checkedAt) { st.checkedAt = Date.now(); setTimeout(() => { if (I.st === st && I.shown === 'pick' && host.isConnected && !host._busy) render(I); }, 12200); }
    if (first && st.view === 'muted') st.view = 'main';
    if (st.view === 'done' && (asked || (first && Date.now() - st.doneAt > 10 * 60000))) st.view = 'main';
    if (asked) st.closed = false;
    render(I); lookup(I);
    if (!I.heard && ctx.api && ctx.api.onLog) {
      I.heard = true;
      const off = safe(() => ctx.api.onLog(() => {
        if (!host.isConnected) { I.heard = false; if (typeof off === 'function') off(); return; }
        if (I.shown === 'main' && !I.st.closed) safe(() => patchLog(I));
      }));
    }
    return I;
  }

  return { mount, fonts };
})();
if (typeof module !== 'undefined') module.exports = TRBAR;
