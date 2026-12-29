/* SURFACES page (QUANT workspace). Real 3D (three.js): drag = rotate, wheel = zoom, hover = read any point.
   Option surfaces come from option chains (QQQ/SPY... as proxy for futures), price surfaces from the futures bars.
   All numbers are model estimates from public data. Not advice. */
const SFX = (() => {
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nn = v => v != null && isFinite(v);
  const mat = g => (g || []).map(r => r.map(v => nn(v) ? v : NaN));
  const money = v => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return s + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); };
  const f0 = v => fmt(v, 0), f1 = v => (+v).toFixed(1), f2 = v => (+v).toFixed(2), f3 = v => (+v).toFixed(3), pct = v => (+v).toFixed(1) + '%', bps = v => (+v).toFixed(1) + ' bp', num = v => fmt(v, 0);
  const sh = s => String(s).slice(5);   // 2026-11-25 -> 11-25
  // ------------------------------------------------------------ colour maps
  const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const MAPS = {
    calm: ['#0b1220', '#1b3a5c', '#2f6f8f', '#5fa8a3', '#a8d5b8', '#f1efe0'],
    turbo: ['#30123b', '#4662d7', '#36aaf9', '#1ae4b6', '#72fe5e', '#c7ef34', '#faba39', '#f66b19', '#c82803', '#7a0403'],
    viridis: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
    inferno: ['#000004', '#420a68', '#932667', '#dd513a', '#fca50a', '#fcffa4'],
    ice: ['#07152b', '#123f7a', '#1f78c1', '#5ec2e6', '#e8fbff'],
    redgreen: ['#ff4d4d', '#8e2b2b', '#10161f', '#1d6b3e', '#22d36b'],
    coolwarm: ['#3b6cff', '#2a3f8f', '#10161f', '#8f4a1a', '#ff8a1f'],
    fire: ['#10090a', '#5b1a1a', '#b3341d', '#ee8a1f', '#fff1a8'],
  };
  const MAPN = { calm: 'Calm', turbo: 'Rainbow (default)', viridis: 'Viridis', inferno: 'Inferno', ice: 'Ice', redgreen: 'Red / green', coolwarm: 'Blue / orange', fire: 'Fire' };
  const cmap = n => { const st = (MAPS[n] || MAPS.turbo).map(hex); return t => { t = Math.max(0, Math.min(1, t)); const x = t * (st.length - 1), i = Math.min(st.length - 2, Math.floor(x)), f = x - i, a = st[i], b = st[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }; };

  // ------------------------------------------------------------ surface catalogue
  function charmGrid(O) {   // delta change after one day, from the IV of every point and the real time left
    if (O.grids.charm) return; const rt = O.expiries.map(e => OPTM.daysLeft(e) / 365);
    O.grids.charm = O.grids.iv.map((row, i) => row.map((v, j) => nn(v) ? OPTM.charm(O.spot, O.strikes[j], rt[i], .0431, v / 100 * Math.sqrt(O.T[i] / rt[i])) : null));
  }
  const OPT = (key, o) => (D, st) => { const O = D.opt; if (!O || !O.ok) return null; if (key === 'charm') charmGrid(O); return Object.assign({ x: O.strikes, y: O.expiries.map((e, i) => `${sh(e)} (${Math.max(1, Math.round(O.T[i] * 365))}d)`), z: mat(O.grids[key]), xl: 'strike', yl: 'expiry', mark: O.spot, xf: f0 }, o(O)); };
  const CAT = [
    { g: 'OPTIONS', id: 'iv', n: 'Implied vol surface', get: OPT('iv', O => ({ zl: 'IV %', zf: pct })), d: 'How expensive options are, by strike (left to right) and expiry (front to back). The classic vol surface.' },
    { g: 'OPTIONS', id: 'skew', n: 'Skew surface', div: true, get: OPT('skew', O => ({ zl: 'IV minus ATM IV (vol points)', zf: v => (v >= 0 ? '+' : '') + f1(v) })), d: 'IV minus the at-the-money IV of the same expiry. Left side high = puts are expensive (fear of a drop).' },
    { g: 'OPTIONS', id: 'gex', n: 'Dealer gamma (GEX) surface', div: true, get: OPT('gex', O => ({ zl: 'dealer GEX per 1% move', zf: money })), d: 'Estimated dealer gamma by strike and expiry. Green = dealers dampen moves, red = dealers amplify moves.' },
    { g: 'OPTIONS', id: 'gamma', n: 'Gamma surface', get: OPT('gamma', O => ({ zl: 'gamma (shares per 1% move, per contract)', zf: f2 })), d: 'How fast delta changes. Biggest near the money and for short expiries.' },
    { g: 'OPTIONS', id: 'delta', n: 'Delta surface', div: true, get: OPT('delta', O => ({ zl: 'delta (OTM option)', zf: f2 })), d: 'Delta of the out-of-the-money option at each point (puts below spot, calls above).' },
    { g: 'OPTIONS', id: 'vega', n: 'Vega surface', get: OPT('vega', O => ({ zl: 'vega ($ per 1 vol pt)', zf: f2 })), d: 'Money made or lost when IV moves by 1 point. Long expiries carry the most vega.' },
    { g: 'OPTIONS', id: 'theta', n: 'Theta surface', div: true, get: OPT('theta', O => ({ zl: 'theta ($ per day)', zf: f2 })), d: 'Time decay per day. The most negative area is where options lose the most each day.' },
    { g: 'OPTIONS', id: 'vanna', n: 'Vanna surface', div: true, get: OPT('vanna', O => ({ zl: 'vanna (delta change per 1 vol pt)', zf: f3 })), d: 'How delta changes when vol changes. Drives dealer hedging flows when VIX / VXN moves.' },
    { g: 'OPTIONS', id: 'charm', n: 'Charm surface', div: true, get: OPT('charm', O => ({ zl: 'charm (delta change after 1 day)', zf: f3 })), d: 'How delta changes when one day passes and nothing else moves. Strongest close to expiry. Drives dealer hedging into the close.' },
    { g: 'OPTIONS', id: 'volga', n: 'Vomma (volga) surface', div: true, get: OPT('volga', O => ({ zl: 'vomma (vega change per 1 vol pt)', zf: f3 })), d: 'How vega changes when vol changes: the convexity of vol. Large in the wings.' },
    { g: 'OPTIONS', id: 'pitm', n: 'Probability ITM surface', get: OPT('pitm', O => ({ zl: 'prob. finish in the money %', zf: v => (v * 100).toFixed(0) + '%' })), d: 'Model chance that the option ends in the money (risk-neutral).' },
    { g: 'OPTIONS', id: 'price', n: 'Option price surface', get: OPT('price', O => ({ zl: 'OTM option price $', zf: f2 })), d: 'Model price of the out-of-the-money option.' },
    { g: 'OPTIONS', id: 'oi', n: 'Open interest surface', get: OPT('oi', O => ({ zl: 'open interest (contracts)', zf: num })), d: 'Where the contracts are. Big peaks often act like magnets or walls.' },
    { g: 'OPTIONS', id: 'pcr', n: 'Put / call OI ratio', div: true, center: 1, get: OPT('pcr', O => ({ zl: 'put OI / call OI', zf: f2 })), d: 'Above 1 = more puts than calls at that strike (hedging or bearish bets).' },
    { g: 'OPTIONS', id: 'volume', n: 'Volume surface', get: OPT('volume', O => ({ zl: 'volume today', zf: num })), d: 'Where trading is happening today.' },
    { g: 'PRICE', id: 'rv', n: 'Realized vol surface', get: (D) => { const R = D.px && D.px.rv; if (!R || !R.ok) return null; return { x: R.dates.map(sh), y: R.windows.map(w => w + 'd'), z: mat(R.z), xl: 'date', yl: 'window', zl: 'realized vol %', zf: pct, xs: true }; }, d: 'Realized (actual) volatility measured over different windows, through time. Short window above long window = vol is rising now.' },
    { g: 'PRICE', id: 'sea_m', n: 'Seasonality: average move', div: true, get: D => { const S = D.px && D.px.season; if (!S || !S.ok) return null; return { x: S.hours, y: S.days, z: mat(S.mean), xl: 'hour (New York)', yl: 'weekday', zl: 'avg 1h return (bp)', zf: bps, cells: true }; }, d: 'Average 1-hour return for each weekday and hour over the last 2 years. Basis points: 100 bp = 1%.' },
    { g: 'PRICE', id: 'sea_h', n: 'Seasonality: hit rate', div: true, center: 50, get: D => { const S = D.px && D.px.season; if (!S || !S.ok) return null; return { x: S.hours, y: S.days, z: mat(S.hit), xl: 'hour (New York)', yl: 'weekday', zl: '% of hours that closed up', zf: v => v.toFixed(0) + '%', cells: true }; }, d: 'How often each hour closed higher. 50% = coin flip.' },
    { g: 'PRICE', id: 'sea_v', n: 'Intraday volatility', get: D => { const S = D.px && D.px.season; if (!S || !S.ok) return null; return { x: S.hours, y: S.days, z: mat(S.vol), xl: 'hour (New York)', yl: 'weekday', zl: 'avg absolute 1h move (bp)', zf: bps, cells: true }; }, d: 'When the market moves the most. Use it to know when to trade and when to wait.' },
    { g: 'PRICE', id: 'corr', n: 'Correlation matrix', div: true, center: 0, win: true, get: (D, st) => { const C = D.px && D.px.corr; if (!C || !C.ok) return null; return { x: C.labels, y: C.labels, z: mat(C.mats[st.win] || C.mats['60']), xl: '', yl: '', zl: `correlation (${st.win}d)`, zf: f2, cells: true, sq: true }; }, d: 'How assets move together. +1 = same direction, -1 = opposite. Pick the window above.' },
    { g: 'PRICE', id: 'corr_r', n: 'Rolling correlation', div: true, center: 0, get: D => { const C = D.px && D.px.corr; if (!C || !C.ok) return null; const R = C.roll; return { x: R.dates.map(sh), y: R.labels, z: mat(R.z), xl: 'date', yl: 'vs ' + (D.px.symbol || ''), zl: '60d correlation', zf: f2, xs: true }; }, d: 'How the correlation of each asset with your instrument changed over time (60-day window).' },
    { g: 'PROBABILITY', id: 'cone_iv', n: 'Price probability (implied vol)', get: D => cone(D, 'iv'), d: 'Where the price could be in 1 to 30 days if the market vol is right. Tall ridge = most likely price.' },
    { g: 'PROBABILITY', id: 'cone_rv', n: 'Price probability (realized vol)', get: D => cone(D, 'rv'), d: 'Same, but using the actual 20-day realized vol. Compare with the implied one.' },
  ];
  function cone(D, k) { const C = D.px && D.px.cone; if (!C || !C.ok || !C[k]) return null; return { x: C.prices, y: C.days.map(d => d + 'd'), z: mat(C[k].z), xl: 'price', yl: 'days ahead', zl: 'probability density', zf: v => v.toExponential(1), mark: C.spot, xf: f0, xs: true }; }

  // ------------------------------------------------------------ state
  const st = { D: { opt: null, px: null }, sym: '', cur: 'iv', cm: null, view: '3d', zs: 1, smooth: LS.get('rod.sfx.smooth', true), wire: LS.get('rod.sfx.wire', true), auto: LS.get('rod.sfx.auto', false), clip: LS.get('rod.sfx.clip', true), win: '60', cmUser: LS.get('rod.sfx.cm', null), loading: false };
  let el, gl, hm2, tip, built = false, three = null, spec = null, grid = null, hov = null, raf = 0, io = null;

  // ------------------------------------------------------------ page
  function build() {
    if (built) return; built = true; el = $('#tab-surfx');
    const groups = [...new Set(CAT.map(c => c.g))];
    el.innerHTML = `<div class="sx">
      <aside class="sx-nav" id="sx-nav">${groups.map(g => `<div class="sx-g">${g}</div>` + CAT.filter(c => c.g === g).map(c => `<button data-id="${c.id}">${c.n}</button>`).join('')).join('')}</aside>
      <section class="sx-main">
        <div class="sx-bar">
          <label>Symbol <input id="sx-sym" size="8" spellcheck="false" title="Futures or stock. Option surfaces use QQQ for NQ, SPY for ES, etc."></label><button id="sx-go" class="mini">LOAD</button><span class="sx-chips">${['QQQ', 'SPY', '^VIX', '^VXN'].map(x => `<button class="mini sx-chip" data-s="${x}">${x.replace('^', '')}</button>`).join('')}</span>
          
          <label>Colours <select id="sx-cm">${Object.keys(MAPS).map(k => `<option value="${k}">${MAPN[k]}</option>`).join('')}</select></label>
          <label class="sx-win" style="display:none">Window <select id="sx-win"><option>20</option><option selected>60</option><option>120</option><option>250</option></select></label>
          <label title="Height of the 3D surface">Height <input type="range" id="sx-zs" min=".3" max="2.5" step=".05" value="1"></label>
          <label><input type="checkbox" id="sx-smooth"> smooth</label><label><input type="checkbox" id="sx-wire"> grid lines</label><label><input type="checkbox" id="sx-clip" title="Cut the extreme 2% so one spike does not flatten everything"> trim spikes</label><label><input type="checkbox" id="sx-auto"> auto-rotate</label>
          <span class="sx-views"><button data-v="iso" title="Corner view">3D</button><button data-v="top" title="From above">Top</button><button data-v="front" title="Front: strike axis">Front</button><button data-v="side" title="Side: expiry axis">Side</button></span>
          <button id="sx-full" class="mini" title="Full screen (Esc to leave)">\u26F6 FULL SCREEN</button><span class="spacer"></span><span id="sx-note" class="dim small"></span>
        </div>
        <div class="sx-stage" id="sx-stage"><canvas id="sx-gl"></canvas><canvas id="sx-2d" style="display:none"></canvas><div class="sx-tip" id="sx-tip" style="display:none"></div><div class="sx-cb" id="sx-cb"></div><div class="sx-hint">drag = rotate &middot; wheel = zoom &middot; hover = read a point</div></div>
        <div class="sx-sl"><canvas id="sx-s1"></canvas><canvas id="sx-s2"></canvas></div>
      </section>
      <aside class="sx-read" id="sx-read"><div class="note">Loading...</div></aside></div>`;
    gl = $('#sx-gl'); hm2 = $('#sx-2d'); tip = $('#sx-tip');
    $('#sx-nav').onclick = e => { const b = e.target.closest('button[data-id]'); if (b) pick(b.dataset.id); };
    { const d0 = /^(QQQ|SPY|\^VIX|\^VXN)$/.test(S.sym) ? S.sym : 'QQQ'; $('#sx-sym').value = d0; st.sym = d0; }
    const chipOn = () => $$('.sx-chip').forEach(b => b.classList.toggle('on', b.dataset.s === st.sym));
    $$('.sx-chip').forEach(b => b.onclick = () => { $('#sx-sym').value = b.dataset.s; st.sym = b.dataset.s; chipOn(); load(true); }); chipOn();
    $('#sx-go').onclick = () => { st.sym = $('#sx-sym').value.trim().toUpperCase() || S.sym; load(true); };
    $('#sx-sym').onkeydown = e => { if (e.key === 'Enter') $('#sx-go').click(); };
    $('#sx-go').style.display = 'none';   // no LOAD button: it loads by itself when you type a symbol and keeps updating
    { let dt = 0; $('#sx-sym').addEventListener('input', () => { clearTimeout(dt); dt = setTimeout(() => $('#sx-go').click(), 800); }); }
    setInterval(() => { if (S.tab === 'surfx' && !document.hidden && !st.loading && built) load(false, true); }, 60000);
    
    $('#sx-cm').onchange = e => { st.cmUser = e.target.value; LS.set('rod.sfx.cm', st.cmUser); render(); };
    $('#sx-win').onchange = e => { st.win = e.target.value; render(); };
    $('#sx-zs').oninput = e => { st.zs = +e.target.value; if (three) { three.setZ(st.zs); } };
    for (const [id, k] of [['smooth', 'smooth'], ['wire', 'wire'], ['clip', 'clip'], ['auto', 'auto']]) { const c = $('#sx-' + id); c.checked = st[k]; c.onchange = () => { st[k] = c.checked; LS.set('rod.sfx.' + k, st[k]); k === 'auto' ? three && (three.auto = st.auto) : render(); }; }
    { const main = el.querySelector('.sx-main'), fb = $('#sx-full'), upd = () => { const on = document.fullscreenElement === main || main.classList.contains('sx-fs'); fb.textContent = on ? '\u2715 EXIT FULL SCREEN' : '\u26F6 FULL SCREEN'; for (const ms of [60, 250, 600]) setTimeout(() => { if (three) three.resize(); drawAll(); render(); }, ms); };
      fb.onclick = () => { if (document.fullscreenElement === main) { document.exitFullscreen(); return; } if (main.classList.contains('sx-fs')) { main.classList.remove('sx-fs'); upd(); return; } if (main.requestFullscreen) main.requestFullscreen().catch(() => { main.classList.add('sx-fs'); upd(); }); else { main.classList.add('sx-fs'); upd(); } };
      document.addEventListener('fullscreenchange', upd); window.addEventListener('keydown', e => { if (e.key === 'Escape' && main.classList.contains('sx-fs')) { main.classList.remove('sx-fs'); upd(); } }); }
    $$('.sx-views button').forEach(b => b.onclick = () => three && three.view(b.dataset.v));
    io = new ResizeObserver(() => { if (three) three.resize(); drawAll(); }); io.observe($('#sx-stage'));
    bindHover();
  }
  function open() {
    build(); if (!st.D.opt && !st.loading) load(false); else render();
    if (three) three.start();
  }
  async function load(force, silent) {
    st.loading = true; const sym = st.sym || S.sym;
    if (!silent) { $('#sx-note').textContent = `loading ${sym}...`; $('#sx-read').innerHTML = '<div class="note">Loading option chains and prices...</div>'; }
    const [o, p] = await Promise.allSettled([api('surf_opt?s=' + encodeURIComponent(sym)), api('surf_px?s=' + encodeURIComponent(sym))]);
    st.D = { opt: o.status === 'fulfilled' ? o.value : { ok: false, error: o.reason && o.reason.message }, px: p.status === 'fulfilled' ? p.value : { ok: false } };
    st.loading = false; st.D.sym = sym;
    if (st.D.opt && st.D.opt.ok) { /* ok */ } else if (!CAT.find(c => c.id === st.cur && c.g !== 'OPTIONS')) st.cur = 'rv';
    render();
  }
  function pick(id) { st.cur = id; render(); }

  // ------------------------------------------------------------ render
  function render() {
    if (!built) return;
    const c = CAT.find(x => x.id === st.cur) || CAT[0]; spec = c.get(st.D, st);
    $$('#sx-nav button').forEach(b => { const cc = CAT.find(x => x.id === b.dataset.id); b.classList.toggle('on', b.dataset.id === st.cur); b.classList.toggle('off', !cc.get(st.D, st)); });
    $('.sx-win').style.display = c.win ? '' : 'none';
    const cm = st.cmUser || (c.div ? 'redgreen' : 'turbo'); $('#sx-cm').value = cm; st.cm = cm;
    const demo = (st.D.opt && st.D.opt.demo) || (st.D.px && st.D.px.demo);
    $('#sx-note').innerHTML = (st.D.opt && st.D.opt.ok ? `options from <b>${esc(st.D.opt.underlying)}</b>` : 'no option data') + (demo ? ' &middot; <b class="amber">DEMO data</b>' : '');
    if (!spec) { grid = null; showEmpty(c); readPanel(c); return; }
    grid = prepare(spec, c);
    const is3 = st.view === '3d';
    gl.style.display = is3 ? '' : 'none'; hm2.style.display = is3 ? 'none' : '';
    if (is3) { ensureThree(); three.set(grid, spec, c); } else { draw2d(); }
    colorbar(); drawSlices(null); readPanel(c); $('#tab-note').textContent = `${c.n}`;
  }
  function showEmpty(c) {
    gl.style.display = 'none'; hm2.style.display = ''; const g = hm2.getContext('2d'), r = hm2.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; hm2.width = r.width * dpr; hm2.height = r.height * dpr; hm2.style.width = r.width + 'px'; hm2.style.height = r.height + 'px'; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#070b12'; g.fillRect(0, 0, r.width, r.height); g.fillStyle = '#8a97a8'; g.font = '13px Inter,sans-serif'; g.textAlign = 'center';
    g.fillText(c.g === 'OPTIONS' ? 'No option data for this symbol. Try QQQ, SPY, NVDA, TSLA or a futures symbol with an ETF proxy (NQ=F, ES=F).' : 'No data for this surface.', r.width / 2, r.height / 2); $('#sx-cb').innerHTML = '';
  }
  function prepare(sp, c) {
    let z = sp.z.map(r => r.slice()); let x = sp.x.slice(), y = sp.y.slice();
    // fill holes (nearest valid along the row, then column)
    for (let j = 0; j < z.length; j++) { const r = z[j]; let last = NaN; for (let i = 0; i < r.length; i++) { if (isFinite(r[i])) last = r[i]; else if (isFinite(last)) r[i] = last; } last = NaN; for (let i = r.length - 1; i >= 0; i--) { if (isFinite(r[i])) last = r[i]; else if (isFinite(last)) r[i] = last; } }
    const flat = z.flat().filter(isFinite).sort((a, b) => a - b); if (!flat.length) return null;
    let lo = flat[0], hi = flat[flat.length - 1];
    if (st.clip && flat.length > 40) { lo = flat[Math.floor(flat.length * .02)]; hi = flat[Math.ceil(flat.length * .98) - 1]; if (hi <= lo) { lo = flat[0]; hi = flat[flat.length - 1]; } }
    if (c.div) { const ce = c.center != null ? c.center : 0, m = Math.max(Math.abs(hi - ce), Math.abs(lo - ce)) || 1; lo = ce - m; hi = ce + m; }
    for (const r of z) for (let i = 0; i < r.length; i++) if (!isFinite(r[i])) r[i] = (lo + hi) / 2;
    let zr = z, xr = x, yr = y, k = 1;
    if (st.smooth && !sp.cells && z.length > 1 && z[0].length > 1) {   // bilinear upsample
      k = Math.max(1, Math.min(4, Math.ceil(60 / Math.max(z.length, 1)), Math.ceil(90 / z[0].length) + 1));
      const ny = z.length, nx = z[0].length, NY = (ny - 1) * k + 1, NX = (nx - 1) * k + 1; zr = [];
      for (let J = 0; J < NY; J++) { const j = J / k, j0 = Math.min(ny - 2, Math.floor(j)), fj = j - j0, row = []; for (let I = 0; I < NX; I++) { const i = I / k, i0 = Math.min(nx - 2, Math.floor(i)), fi = i - i0; row.push(z[j0][i0] * (1 - fi) * (1 - fj) + z[j0][i0 + 1] * fi * (1 - fj) + z[j0 + 1][i0] * (1 - fi) * fj + z[j0 + 1][i0 + 1] * fi * fj); } zr.push(row); }
    }
    return { z, zr, x, y, lo, hi, k, c, ce: c.center != null ? c.center : null };
  }
  const norm = (g, v) => { const t = (v - g.lo) / (g.hi - g.lo || 1); return Math.max(0, Math.min(1, t)); };
  const color = v => cmap(st.cm)(v);
  function colorbar() {
    if (!grid) { $('#sx-cb').innerHTML = ''; return; }
    const f = cmap(st.cm), stops = Array.from({ length: 12 }, (_, i) => { const c = f(i / 11); return `rgb(${c.map(v => Math.round(v * 255)).join(',')})`; }).join(',');
    const zf = spec.zf || f2;
    $('#sx-cb').innerHTML = `<b>${esc(spec.zl || '')}</b><div class="sx-cbar" style="background:linear-gradient(to top,${stops})"></div><span class="hi">${esc(zf(grid.hi))}</span><span class="lo">${esc(zf(grid.lo))}</span>`;
  }

  // ------------------------------------------------------------ 3D scene
  function ensureThree() {
    if (three) return; const W = () => gl.parentElement.clientWidth, H = () => gl.parentElement.clientHeight;
    const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: false }); renderer.setClearColor(0x000000, 1); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, .05, 100);
    scene.add(new THREE.AmbientLight(0xffffff, .78)); const dl = new THREE.DirectionalLight(0xffffff, .55); dl.position.set(-2, 4, 3); scene.add(dl);
    const rig = { az: -.62, el: .6, dist: 4.3, tx: 0, ty: .35, tz: 0 }, T = { renderer, scene, cam, rig, group: new THREE.Group(), auto: st.auto, zs: st.zs, mesh: null, hpt: null, dirty: true, running: false, base: { x: 2, z: 2 } };
    scene.add(T.group); T.hpt = new THREE.Mesh(new THREE.SphereGeometry(.028, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff })); T.hpt.visible = false; scene.add(T.hpt);
    const sprite = (txt, col = '#9fb0c4', sz = .17) => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.font = '600 30px Inter,Arial,sans-serif'; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 128, 34); const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(sz * 4, sz, 1); s.renderOrder = 10; return s; };
    T.resize = () => { const w = W(), h = H(); if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); T.dirty = true; };
    const place = () => { const { az, el, dist } = rig; cam.position.set(rig.tx + dist * Math.cos(el) * Math.sin(az), rig.ty + dist * Math.sin(el), rig.tz + dist * Math.cos(el) * Math.cos(az)); cam.lookAt(rig.tx, rig.ty, rig.tz); };
    T.view = v => { const P = { iso: [-.62, .6, 4.3], top: [0, 1.5, 4.6], front: [0, .12, 4.3], side: [-Math.PI / 2, .12, 4.3] }[v]; if (!P) return; T.anim = { from: { az: rig.az, el: rig.el, dist: rig.dist }, to: { az: P[0], el: P[1], dist: P[2] }, t0: performance.now() }; T.dirty = true; T.start(); };
    T.setZ = z => { T.zs = z; if (T.mesh) { T.group.scale.y = z; T.hpt.visible = false; } T.dirty = true; T.start(); };
    T.set = (g, sp, c) => {
      while (T.group.children.length) { const o = T.group.children.pop(); o.geometry && o.geometry.dispose(); o.material && (o.material.map && o.material.map.dispose(), o.material.dispose()); }
      const Z = g.zr, ny = Z.length, nx = Z[0].length, pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), f = cmap(st.cm), H0 = 1.0;
      const asp = sp.sq ? 1 : Math.max(.6, Math.min(1.4, nx / Math.max(ny, 1) / 3 + .55)); T.base = { x: 2, z: 2 * Math.min(1.2, Math.max(.7, asp * .9)) };
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = (j * nx + i) * 3, t = norm(g, Z[j][i]), c3 = f(t); pos[k] = (i / (nx - 1) - .5) * T.base.x; pos[k + 1] = t * H0; pos[k + 2] = (j / (ny - 1) - .5) * T.base.z; col[k] = c3[0]; col[k + 1] = c3[1]; col[k + 2] = c3[2]; }
      const idx = []; for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c2 = a + nx, d = c2 + 1; idx.push(a, c2, b, b, c2, d); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); T.mesh = mesh; T.group.add(mesh); T.nx = nx; T.ny = ny; T.pos = pos;
      if (st.wire) { const lp = []; const step = Math.max(1, g.k); for (let j = 0; j < ny; j += step) for (let i = 0; i < nx - 1; i++) { const a = (j * nx + i) * 3, b = a + 3; lp.push(pos[a], pos[a + 1] + .002, pos[a + 2], pos[b], pos[b + 1] + .002, pos[b + 2]); } for (let i = 0; i < nx; i += step) for (let j = 0; j < ny - 1; j++) { const a = (j * nx + i) * 3, b = a + nx * 3; lp.push(pos[a], pos[a + 1] + .002, pos[a + 2], pos[b], pos[b + 1] + .002, pos[b + 2]); }
        const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); T.group.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: .28 }))); }
      // floor, box, ticks
      const bx = T.base.x / 2, bz = T.base.z / 2, ed = [], ln = (a, b) => ed.push(...a, ...b);
      ln([-bx, 0, -bz], [bx, 0, -bz]); ln([bx, 0, -bz], [bx, 0, bz]); ln([bx, 0, bz], [-bx, 0, bz]); ln([-bx, 0, bz], [-bx, 0, -bz]);
      ln([-bx, 0, -bz], [-bx, H0, -bz]); ln([bx, 0, -bz], [bx, H0, -bz]); ln([-bx, H0, -bz], [bx, H0, -bz]); ln([-bx, H0, -bz], [-bx, H0, bz]); ln([-bx, 0, bz], [-bx, H0, bz]);
      for (let q = 1; q < 5; q++) { const y = q / 5 * H0; ln([-bx, y, -bz], [bx, y, -bz]); ln([-bx, y, -bz], [-bx, y, bz]); }
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ed, 3)); T.group.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x2a2f36, transparent: true, opacity: .8 })));
      const xs = sp.xs, nxl = Math.min(g.x.length, 5);
      for (let q = 0; q < nxl; q++) { const i = Math.round(q / (nxl - 1 || 1) * (g.x.length - 1)), v = g.x[i], s = sprite(typeof v === 'number' ? (sp.xf || f2)(v) : String(v), '#8b97a6', .13); s.position.set((i / (g.x.length - 1 || 1) - .5) * T.base.x, -.02, bz + .17); T.group.add(s); }
      const nyl = Math.min(g.y.length, 5);
      for (let q = 0; q < nyl; q++) { const j = Math.round(q / (nyl - 1 || 1) * (g.y.length - 1)), s = sprite(String(g.y[j]), '#8b97a6', .12); s.position.set(-bx - .24, -.02, (j / (g.y.length - 1 || 1) - .5) * T.base.z); T.group.add(s); }
      const zf = sp.zf || f2; for (let q = 0; q <= 4; q += 2) { const s = sprite(zf(g.lo + (g.hi - g.lo) * q / 4), '#6b7684', .12); s.position.set(-bx - .22, q / 4 * H0, bz + .02); T.group.add(s); }
      const lx = sprite(sp.xl || '', '#d0d6de', .13); lx.position.set(0, -.02, bz + .42); T.group.add(lx); const ly = sprite(sp.yl || '', '#d0d6de', .13); ly.position.set(-bx - .6, -.02, 0); T.group.add(ly);
      if (sp.mark != null && typeof g.x[0] === 'number') { const x0 = g.x[0], x1 = g.x[g.x.length - 1], u = (sp.mark - x0) / (x1 - x0 || 1); if (u > 0 && u < 1) { const xx = (u - .5) * T.base.x, mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute([xx, 0, -bz, xx, H0, -bz, xx, H0, -bz, xx, H0, bz, xx, H0, bz, xx, 0, bz], 3)); T.group.add(new THREE.LineSegments(mg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .9 }))); const ms = sprite('spot ' + (sp.xf || f2)(sp.mark), '#ffd23f', .16); ms.position.set(xx, H0 + .08, -bz); T.group.add(ms); } }
      T.group.scale.y = T.zs; T.hpt.visible = false; T.dirty = true; T.start();
    };
    T.pick = (cx, cy) => {
      if (!T.mesh) return null; const r = gl.getBoundingClientRect(), v = new THREE.Vector2((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), rc = new THREE.Raycaster(); rc.setFromCamera(v, cam);
      const h = rc.intersectObject(T.mesh)[0]; if (!h) return null; const p = T.group.worldToLocal(h.point.clone());
      const i = Math.round((p.x / T.base.x + .5) * (T.nx - 1)), j = Math.round((p.z / T.base.z + .5) * (T.ny - 1));
      return { i: Math.max(0, Math.min(T.nx - 1, i)), j: Math.max(0, Math.min(T.ny - 1, j)), pt: h.point };
    };
    T.start = () => { if (T.running) return; T.running = true; const loop = t => { if (!T.running) return; requestAnimationFrame(loop); if (!gl.offsetParent) return;
      if (T.anim) { const k = Math.min(1, (t - T.anim.t0) / 700), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2, A = T.anim; rig.az = A.from.az + (A.to.az - A.from.az) * e; rig.el = A.from.el + (A.to.el - A.from.el) * e; rig.dist = A.from.dist + (A.to.dist - A.from.dist) * e; T.dirty = true; if (k >= 1) T.anim = null; }
      if (T.auto && !T.drag) { rig.az += .004; T.dirty = true; }
      if (T.dirty) { place(); renderer.render(scene, cam); T.dirty = false; } else if (!T.auto && !T.anim && !T.drag) { T.running = false; } }; requestAnimationFrame(loop); };
    // pointer
    gl.addEventListener('pointerdown', e => { T.drag = { x: e.clientX, y: e.clientY, m: 0 }; gl.setPointerCapture(e.pointerId); });
    gl.addEventListener('pointermove', e => { if (T.drag) { const dx = e.clientX - T.drag.x, dy = e.clientY - T.drag.y; T.drag.x = e.clientX; T.drag.y = e.clientY; T.drag.m += Math.abs(dx) + Math.abs(dy); rig.az -= dx * .0075; rig.el = Math.max(.04, Math.min(1.5, rig.el + dy * .006)); T.dirty = true; T.anim = null; T.start(); tip.style.display = 'none'; } else hover3(e); });
    gl.addEventListener('pointerup', () => { T.drag = null; });
    gl.addEventListener('pointerleave', () => { hov = null; tip.style.display = 'none'; T.hpt.visible = false; T.dirty = true; T.start(); drawSlices(null); });
    gl.addEventListener('wheel', e => { e.preventDefault(); rig.dist = Math.max(1.6, Math.min(9, rig.dist * Math.exp(e.deltaY * .0012))); T.dirty = true; T.start(); }, { passive: false });
    gl.addEventListener('dblclick', () => T.view('iso'));
    three = T; T.resize(); return T;
  }
  function hover3(e) {
    if (!three || !grid) return; const p = three.pick(e.clientX, e.clientY); if (!p) { tip.style.display = 'none'; three.hpt.visible = false; three.dirty = true; three.start(); return; }
    const k = grid.k, i = Math.round(p.i / k), j = Math.round(p.j / k);   // nearest ORIGINAL cell
    const ii = Math.max(0, Math.min(grid.x.length - 1, i)), jj = Math.max(0, Math.min(grid.y.length - 1, j));
    const v = grid.zr[p.j][p.i]; three.hpt.position.copy(p.pt); three.group.worldToLocal(three.hpt.position); three.hpt.position.copy(p.pt); three.hpt.visible = true; three.dirty = true; three.start();
    showTip(e, ii, jj, v);
  }
  function showTip(e, i, j, v) {
    hov = { i, j }; const r = $('#sx-stage').getBoundingClientRect(), zf = spec.zf || f2, xv = grid.x[i], xl = typeof xv === 'number' ? (spec.xf || f2)(xv) : xv;
    tip.style.display = 'block'; tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 220) + 'px'; tip.style.top = Math.min(e.clientY - r.top + 14, r.height - 80) + 'px';
    tip.innerHTML = `<b>${esc(zf(v))}</b><br><span>${esc(spec.xl || 'x')}: ${esc(xl)}</span><br><span>${esc(spec.yl || 'y')}: ${esc(grid.y[j])}</span>`; drawSlices(hov);
  }

  // ------------------------------------------------------------ 2D heatmap
  function draw2d() {
    if (!grid) return; const wrap = hm2.parentElement, w = wrap.clientWidth, h = wrap.clientHeight; if (!w || !h) return; const dpr = window.devicePixelRatio || 1;
    hm2.width = w * dpr; hm2.height = h * dpr; hm2.style.width = w + 'px'; hm2.style.height = h + 'px'; const g = hm2.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#070b12'; g.fillRect(0, 0, w, h);
    const L = 86, R = 90, T = 18, B = 46, pw = w - L - R, ph = h - T - B, Z = grid.z, ny = Z.length, nx = Z[0].length, cw = pw / nx, ch = ph / ny, f = cmap(st.cm), zf = spec.zf || f2;
    grid.box = { L, T, pw, ph, nx, ny };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = f(norm(grid, Z[j][i])); g.fillStyle = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`; g.fillRect(L + i * cw, T + (ny - 1 - j) * ch, cw + .6, ch + .6); }
    g.font = '10px Inter,sans-serif'; g.fillStyle = '#8a97a8'; g.textBaseline = 'middle'; g.textAlign = 'right';
    const sy = Math.max(1, Math.ceil(ny / (ph / 16))); for (let j = 0; j < ny; j += sy) g.fillText(String(grid.y[j]), L - 6, T + (ny - 1 - j) * ch + ch / 2);
    g.textAlign = 'center'; g.textBaseline = 'top'; const sx = Math.max(1, Math.ceil(nx / (pw / 56))); for (let i = 0; i < nx; i += sx) { const v = grid.x[i]; g.fillText(typeof v === 'number' ? (spec.xf || f2)(v) : String(v), L + i * cw + cw / 2, T + ph + 6); }
    g.fillStyle = '#e5edf7'; g.font = '600 11px Inter,sans-serif'; g.fillText(spec.xl || '', L + pw / 2, T + ph + 26); g.save(); g.translate(14, T + ph / 2); g.rotate(-Math.PI / 2); g.fillText(spec.yl || '', 0, 0); g.restore();
    if (spec.cells && cw > 38 && ch > 15) { g.font = '10px JetBrains Mono,monospace'; g.textBaseline = 'middle'; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const t = norm(grid, Z[j][i]); g.fillStyle = t > .78 || t < .22 ? '#fff' : '#cdd7e4'; g.fillText(zf(Z[j][i]).replace(' bp', ''), L + i * cw + cw / 2, T + (ny - 1 - j) * ch + ch / 2); } }
    if (spec.mark != null && typeof grid.x[0] === 'number') { const u = (spec.mark - grid.x[0]) / (grid.x[nx - 1] - grid.x[0] || 1); if (u > 0 && u < 1) { g.strokeStyle = '#ffd23f'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(L + u * pw, T); g.lineTo(L + u * pw, T + ph); g.stroke(); g.setLineDash([]); } }
    if (hov) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(L + hov.i * cw, T + (ny - 1 - hov.j) * ch, cw, ch); }
  }
  function bindHover() {
    hm2.addEventListener('pointermove', e => {
      if (!grid || !grid.box) return; const r = hm2.getBoundingClientRect(), b = grid.box, x = e.clientX - r.left - b.L, y = e.clientY - r.top - b.T; if (x < 0 || y < 0 || x > b.pw || y > b.ph) { tip.style.display = 'none'; return; }
      const i = Math.min(b.nx - 1, Math.floor(x / (b.pw / b.nx))), j = Math.min(b.ny - 1, b.ny - 1 - Math.floor(y / (b.ph / b.ny))); showTip(e, i, j, grid.z[j][i]); draw2d();
    });
    hm2.addEventListener('pointerleave', () => { tip.style.display = 'none'; hov = null; draw2d(); drawSlices(null); });
  }

  // ------------------------------------------------------------ slices (row and column through the hovered point)
  function drawSlices(h) {
    const cs = [$('#sx-s1'), $('#sx-s2')]; if (!built || !grid) { cs.forEach(c => { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); }); return; }
    const i = h ? h.i : Math.floor(grid.x.length / 2), j = h ? h.j : 0, zf = spec.zf || f2;
    const line = (cv, xs, ys, title, mi, xf) => {
      const w = cv.clientWidth, hh = cv.clientHeight; if (!w || !hh) return; const dpr = window.devicePixelRatio || 1; cv.width = w * dpr; cv.height = hh * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hh);
      const L = 12, R = 12, T = 34, B = 22, pw = w - L - R, ph = hh - T - B; let lo = Math.min(...ys), hi = Math.max(...ys); if (hi === lo) { hi += 1; lo -= 1; } const pad = (hi - lo) * .12; lo -= pad; hi += pad;
      const X = k => L + k / (ys.length - 1 || 1) * pw, Y = v => T + ph - (v - lo) / (hi - lo) * ph;
      // rainbow gradient left to right, the same colours as the surface
      const f = cmap(st.cm), gr = g.createLinearGradient(L, 0, L + pw, 0); for (let q = 0; q <= 8; q++) { const c = f(q / 8); gr.addColorStop(q / 8, `rgb(${c[0] * 255 | 0},${c[1] * 255 | 0},${c[2] * 255 | 0})`); }
      const fl = g.createLinearGradient(0, T, 0, T + ph); fl.addColorStop(0, 'rgba(255,255,255,.14)'); fl.addColorStop(1, 'rgba(255,255,255,0)');
      g.beginPath(); ys.forEach((v, k) => k ? g.lineTo(X(k), Y(v)) : g.moveTo(X(k), Y(v))); g.lineTo(X(ys.length - 1), T + ph); g.lineTo(X(0), T + ph); g.closePath(); g.fillStyle = fl; g.fill();
      g.strokeStyle = '#1c1c1c'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, T + ph + .5); g.lineTo(L + pw, T + ph + .5); g.stroke();
      g.strokeStyle = gr; g.lineWidth = 2.4; g.lineJoin = 'round'; g.beginPath(); ys.forEach((v, k) => k ? g.lineTo(X(k), Y(v)) : g.moveTo(X(k), Y(v))); g.stroke();
      const mx = X(mi), my = Y(ys[mi]); g.strokeStyle = 'rgba(255,255,255,.18)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(mx, T); g.lineTo(mx, T + ph); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(mx, my, 4.5, 0, 7); g.fill(); g.stroke();
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = '#8b8b8b'; g.font = '600 10px Inter,sans-serif'; g.fillText(title.toUpperCase(), L, 14);
      g.textAlign = 'right'; g.fillStyle = '#fff'; g.font = '600 15px JetBrains Mono,monospace'; g.fillText(zf(ys[mi]), w - R, 18);
      g.font = '10px JetBrains Mono,monospace'; g.fillStyle = '#6f6f6f'; g.textBaseline = 'top';
      const lab = k => typeof xs[k] === 'number' ? (xf || f2)(xs[k]) : String(xs[k]); g.textAlign = 'left'; g.fillText(lab(0), L, T + ph + 6); g.textAlign = 'right'; g.fillText(lab(xs.length - 1), L + pw, T + ph + 6); g.textAlign = 'center'; if (mi > 1 && mi < xs.length - 2) g.fillText(lab(mi), mx, T + ph + 6);
    };
    const xv = grid.x[i], yv = grid.y[j];
    line(cs[0], grid.x, grid.z[j], `${spec.yl || 'row'}: ${yv}  (across ${spec.xl || 'x'})`, i, spec.xf);
    line(cs[1], grid.y, grid.z.map(r => r[i]), `${spec.xl || 'column'}: ${typeof xv === 'number' ? (spec.xf || f2)(xv) : xv}  (across ${spec.yl || 'y'})`, j);
  }
  function drawAll() { if (!built) return; if (st.view === '2d') draw2d(); drawSlices(hov); }

  // ------------------------------------------------------------ reading + signals
  const chip = (t, c) => `<span class="sx-chip ${c}">${esc(t)}</span>`;
  function opt() { return st.D.opt && st.D.opt.ok ? st.D.opt : null; }
  // cards for the selected surface only: [title, big number, plain meaning, colour]
  let shownId = '';
  function focusCards(c, O, P) {
    const out = [], add = (t, v, m, k) => out.push([t, v, m, k || 'neutral']), id = c.id, sg = (v, d) => (v > 0 ? '+' : '') + (+v).toFixed(d);
    const usd = v => (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(Math.abs(v) < 10 ? 2 : 0);
    if (c.g === 'OPTIONS') {
      if (!O) return out; const g = O.grids[id]; if (!g || !g.length) return out;
      const K = O.strikes, S = O.spot, t = O.term || [], last = g.length - 1, ex = j => `${sh(O.expiries[j])}, ${Math.max(1, Math.round(O.T[j] * 365))}d`;
      const near = x => K.reduce((b, k, i) => Math.abs(k - x) < Math.abs(K[b] - x) ? i : b, 0), i0 = near(S), iL = near(S * .95), iR = near(S * 1.05), ty = i => K[i] >= S ? 'call' : 'put', at = i => `${fmt(K[i], 0)} ${ty(i)}`;
      const v0 = g[0][i0], vB = g[last][i0], ok = nn(v0), far = last > 0 && nn(vB), sum = n => (O.grids[n] || []).flat().reduce((a, v) => a + (nn(v) ? v : 0), 0);
      const top = () => { const p = K.map((_, i) => g.reduce((a, r) => a + (nn(r[i]) ? r[i] : 0), 0)); return p.indexOf(Math.max(...p)); };
      if (id === 'iv') {
        if (t.length) { const a = t[0].atm_iv * 100, b = t[t.length - 1].atm_iv * 100, inv = t.length > 1 && a > b * 1.02; add('IV NOW', pct(a), `At the money, nearest expiry (${sh(t[0].expiry)}). The market expects a move of about ±${(a / 15.87).toFixed(2)}% a day.`);
          if (t.length > 1) add('NEAR AND FAR EXPIRY', `${pct(a)} → ${pct(b)}`, inv ? 'Near is higher than far: short-term fear.' : 'Near is not higher than far: normal, calm.', inv ? 'bear' : 'bull'); }
        if (O.atm_iv && P.cone && P.cone.rv) { const rv = P.cone.rv.vol, iv = O.atm_iv, r = iv > rv * 1.1, q = iv < rv * .92; add('IV AGAINST REAL MOVES', `${(iv * 100).toFixed(0)}% / ${(rv * 100).toFixed(0)}%`, r ? 'IV is above the real 20-day volatility: options look expensive.' : q ? 'IV is below the real 20-day volatility: options look cheap.' : 'IV is close to the real 20-day volatility: fair.', r ? 'warn' : 'neutral'); }
      } else if (id === 'skew') {
        const a = g[0][iL], b = g[0][iR];
        if (O.rr5 != null) add('SKEW NOW', `${sg(O.rr5, 1)} pts`, `IV of the 5% higher strike minus the 5% lower strike. ${O.rr5 < -4 ? 'Puts are expensive: people pay for protection.' : O.rr5 > -1 ? 'Flat: little fear of a drop.' : 'Normal put skew.'}`, O.rr5 < -4 ? 'bear' : O.rr5 > -1 ? 'warn' : 'neutral');
        if (nn(a) && nn(b)) { const sm = a > .5 && b > .5; add('SHAPE', sm ? 'Smile' : a > .5 ? 'Skew to puts' : b > .5 ? 'Skew to calls' : 'Flat', sm ? 'Both sides are above the middle.' : a > .5 ? 'Only the lower strikes are above the middle.' : b > .5 ? 'Only the higher strikes are above the middle.' : 'Both sides are close to the middle.'); add('LOWER STRIKES (PUTS)', `${sg(a, 1)} pts`, `${at(iL)}: IV compared with at the money.`); add('HIGHER STRIKES (CALLS)', `${sg(b, 1)} pts`, `${at(iR)}: IV compared with at the money.`); }
      } else if (id === 'gex') {
        if (O.net_gex) add('NET GEX', money(O.net_gex), `Per 1% move. ${O.net_gex > 0 ? 'Positive: dealers calm the moves.' : 'Negative: dealers make the moves bigger.'}`, O.net_gex > 0 ? 'bull' : 'bear');
        const fl = flipStrike(O); if (fl) add('FLIP', fmt(fl, 0), `${sg((fl / S - 1) * 100, 1)}% from the price now (${fmt(S, 2)}). This is where gamma changes sign.`);
      } else if (id === 'gamma') {
        if (ok) add('GAMMA NOW', (v0 / S).toFixed(3), `${at(i0)} (${ex(0)}). If the price moves $1, its delta changes by about this much.`);
        if (far) add('FAR EXPIRY', (vB / S).toFixed(3), `Same strike (${ex(last)}). Gamma is usually bigger when expiry is close.`);
      } else if (id === 'delta') {
        // same strike for both: call delta = put delta + 1
        if (ok) { const cl = v0 < 0 ? v0 + 1 : v0; for (const [n, v] of [['CALL', cl], ['PUT', cl - 1]]) add(`${n} DELTA NOW`, sg(v, 2), `${fmt(K[i0], 0)} ${n.toLowerCase()} (${ex(0)}). If the price goes up $1, one contract ${v < 0 ? 'loses' : 'gains'} about ${usd(Math.abs(v) * 100)}.`, v < 0 ? 'bear' : 'bull'); }
      } else if (id === 'vega') {
        if (ok) add('VEGA NOW', f2(v0), `${at(i0)} (${ex(0)}). If IV goes up 1 point, one contract gains about ${usd(v0 * 100)}.`);
        if (far) add('FAR EXPIRY', f2(vB), `Same strike (${ex(last)}): about ${usd(vB * 100)} per contract. More time means more vega.`);
      } else if (id === 'theta') {
        if (ok) add('THETA NOW', f2(v0), `${at(i0)} (${ex(0)}). One contract ${v0 < 0 ? 'loses' : 'gains'} about ${usd(Math.abs(v0) * 100)} a day if nothing else changes.`, 'bear');
        if (far) add('FAR EXPIRY', f2(vB), `Same strike (${ex(last)}): about ${usd(Math.abs(vB) * 100)} a day per contract.`);
      } else if (id === 'vanna' || id === 'volga') {
        const w = id === 'vanna' ? 'delta' : 'vega', n = id === 'vanna' ? 'VANNA' : 'VOMMA';
        for (const [i, l] of [[iL, '5% LOWER STRIKE'], [i0, 'AT THE MONEY'], [iR, '5% HIGHER STRIKE']]) if (nn(g[0][i])) add(`${n} · ${l}`, sg(g[0][i], 3), `${at(i)} (${ex(0)}). If IV goes up 1 point, its ${w} changes by about this much.`);
      } else if (id === 'charm') {
        for (const [i, l] of [[iL, '5% LOWER STRIKE'], [i0, 'AT THE MONEY'], [iR, '5% HIGHER STRIKE']]) if (nn(g[0][i])) { const v = g[0][i]; add(`CHARM · ${l}`, sg(v, 3), `${at(i)} (${ex(0)}). After 1 day, with the same price, its delta changes by about ${sg(v, 3)}. Dealers who hold 1,000 of these adjust about ${fmt(Math.abs(v) * 100000, 0)} shares.`); }
        if (far) add('FAR EXPIRY', sg(vB, 3), `Same strike (${ex(last)}). Charm is small when there is a lot of time left.`);
      } else if (id === 'pitm') {
        for (const [i, l] of [[iL, '5% LOWER STRIKE'], [i0, 'AT THE MONEY'], [iR, '5% HIGHER STRIKE']]) if (nn(g[0][i])) { const v = g[0][i] * 100; add(l, v < 1 ? 'under 1%' : v.toFixed(0) + '%', `Model chance that the ${at(i)} (${ex(0)}) ends in the money.`); }
      } else if (id === 'price') {
        if (ok) add('PRICE NOW', usd(v0), `${at(i0)} (${ex(0)}), model price per share. About ${usd(v0 * 100)} per contract.`);
        if (far) add('FAR EXPIRY', usd(vB), `Same strike (${ex(last)}). More time costs more.`);
      } else if (id === 'oi') { const i = top(); add('BIGGEST STRIKE', 'near ' + fmt(K[i], 0), `Most open contracts, all expiries together (price now ${fmt(S, 2)}).`); }
      else if (id === 'pcr') { const cc = sum('oi_call'), pp = sum('oi_put'); if (cc) add('PUT / CALL NOW', f2(pp / cc), `All strikes shown. ${pp > cc ? 'More puts than calls.' : 'More calls than puts.'}`, pp > cc ? 'bear' : 'bull'); }
      else if (id === 'volume') { const v = sum('volume'), i = top(); if (v) { add('VOLUME', num(v), 'Contracts traded at the strikes shown, all expiries.'); add('BUSIEST STRIKE', 'near ' + fmt(K[i], 0), `Most trading (price now ${fmt(S, 2)}).`); } else add('VOLUME', '0', 'No volume reported right now.'); }
      return out;
    }
    if (id === 'rv' && P.rv && P.rv.ok) { const l = P.rv.last, a = l['10'] || l['5'], b = l['60'] || l['90']; if (a && b) add('REALIZED VOL', `${pct(a)} / ${pct(b)}`, `Short window against long window: ${a > b * 1.2 ? 'volatility is rising.' : a < b * .8 ? 'volatility is falling.' : 'stable.'}`, a > b * 1.2 ? 'bear' : a < b * .8 ? 'bull' : 'neutral'); }
    else if (id.startsWith('sea') && P.season && P.season.ok) { const Q = P.season, b = best(id === 'sea_h' ? Q.hit : id === 'sea_v' ? Q.vol : Q.mean), z = spec && spec.zf || f1, n = id === 'sea_v' ? ['MOVES THE MOST', 'MOVES THE LEAST'] : ['BEST HOUR', 'WEAKEST HOUR']; if (b) { add(n[0], `${Q.days[b.maxJ]} ${Q.hours[b.maxI]}`, z(b.max) + ' (New York time)', 'bull'); add(n[1], `${Q.days[b.minJ]} ${Q.hours[b.minI]}`, z(b.min) + ' (New York time)', id === 'sea_v' ? 'neutral' : 'bear'); } }
    else if (id.startsWith('corr') && P.corr && P.corr.ok) { const C = P.corr, m = id === 'corr' && C.mats[st.win] || C.mats['60'], r = m[0].map((v, i) => [C.labels[i], v]).slice(1).filter(x => nn(x[1])).sort((a, b) => b[1] - a[1]); if (r.length) { add('MOVES MOST ALIKE', r[0][0], `Correlation ${f2(r[0][1])} with ${C.labels[0]}.`, 'bull'); const z = r[r.length - 1]; add('MOVES LEAST ALIKE', z[0], `Correlation ${f2(z[1])} with ${C.labels[0]}.`); } }
    else if (id.startsWith('cone') && P.cone && P.cone.ok) { const q = P.cone[id === 'cone_iv' ? 'iv' : 'rv']; if (q) add('NEXT DAY', `${fmt(q.q['0.16'][0], 0)} to ${fmt(q.q['0.84'][0], 0)}`, `About 2 days in 3 should end here, using ${pct(q.vol * 100)} volatility.`); }
    return out;
  }
  function best(g) { let max = -1e9, min = 1e9, maxI = 0, maxJ = 0, minI = 0, minJ = 0; (g || []).forEach((r, j) => r.forEach((v, i) => { if (!nn(v)) return; if (v > max) { max = v; maxI = i; maxJ = j; } if (v < min) { min = v; minI = i; minJ = j; } })); return max > -1e9 ? { max, min, maxI, maxJ, minI, minJ } : null; }
  function flipStrike(O) {
    const g = O.grids.gex; if (!g) return null; const K = O.strikes, prof = K.map((_, i) => g.reduce((a, r) => a + (nn(r[i]) ? r[i] : 0), 0)); let cum = 0, best = null, bd = 1e18;
    const c = []; prof.forEach(v => { cum += v; c.push(cum); }); for (let i = 1; i < c.length; i++) if (c[i - 1] * c[i] < 0) { const k = K[i - 1] + (K[i] - K[i - 1]) * (0 - c[i - 1]) / (c[i] - c[i - 1]), d = Math.abs(k - O.spot); if (d < bd) { bd = d; best = k; } } return best;
  }

  // real numbers for any option surface: values at spot -10% / -5% / ATM / +5% / +10% for the first expiries, plus min and max
  function optNumbers(c, O) {
    const g = O.grids[c.id]; if (!g || !g.length) return null; const zf = spec && spec.zf || f2, K = O.strikes, S = O.spot, cols = [-10, -5, 0, 5, 10];
    const near = pc => { const tg = S * (1 + pc / 100); let b = 0, bd = 1e18; K.forEach((k, i) => { const d = Math.abs(k - tg); if (d < bd) { bd = d; b = i; } }); return b; };
    const ci = cols.map(near); let mx = -1e18, mn = 1e18, mxp = null, mnp = null;
    g.forEach((r, j) => r.forEach((v, i) => { if (!nn(v)) return; if (v > mx) { mx = v; mxp = [i, j]; } if (v < mn) { mn = v; mnp = [i, j]; } }));
    const lab = (p) => p ? `${fmt(K[p[0]], 0)} · ${sh(O.expiries[p[1]])}` : '-';
    const rows = Math.min(g.length, 5), head = cols.map(x => x === 0 ? 'ATM' : (x > 0 ? '+' : '') + x + '%');
    let h = `<div class="sx-sec">REAL NUMBERS (spot ${fmt(S, 2)})</div><table class="sx-nt"><tr><th>expiry</th>${head.map(x => `<th>${x}</th>`).join('')}</tr>`;
    for (let j = 0; j < rows; j++) h += `<tr><td>${esc(sh(O.expiries[j]))} <small>${Math.max(1, Math.round(O.T[j] * 365))}d</small></td>${ci.map(i => `<td>${nn(g[j][i]) ? esc(zf(g[j][i])) : '-'}</td>`).join('')}</tr>`;
    h += '</table>';
    const ex = [['highest', nn(mx) && mxp ? zf(mx) + ' at ' + lab(mxp) : '-'], ['lowest', nn(mn) && mnp ? zf(mn) + ' at ' + lab(mnp) : '-']];
    return { html: h, rows: ex };
  }
  function readPanel(c) {
    const el2 = $('#sx-read'), O = opt(), P = st.D.px || {}, sig = focusCards(c, O, P); let rows = [], bullets = [], numHtml = '';
    const zf = spec && spec.zf || f2;
    if (c.id === 'iv' && O) { const t = O.term || []; rows = []; bullets = []; (O.fwd || []).slice(0, 4).forEach(f => rows.push([`fwd vol ${sh(f.from)}->${sh(f.to)}`, f.fwd_iv ? pct(f.fwd_iv * 100) : '-'])); }
    else if (c.id === 'gex' && O) { bullets = ['Green ridge = strikes where dealers hold long gamma: price tends to be pinned there.', 'Red = dealers short gamma: moves are pushed further.', 'GEX is an estimate: it assumes customers are long calls and long puts and dealers take the other side.']; }
    else if (c.id === 'oi' && O) { const tot = O.grids.oi.flat().reduce((a, v) => a + (nn(v) ? v : 0), 0), cc = O.grids.oi_call.flat().reduce((a, v) => a + (nn(v) ? v : 0), 0), pp = O.grids.oi_put.flat().reduce((a, v) => a + (nn(v) ? v : 0), 0); rows = [['total OI', num(tot)], ['call OI', num(cc)], ['put OI', num(pp)], ['put / call', cc ? f2(pp / cc) : '-']]; bullets = ['The biggest peaks are strikes with a lot of contracts: often support / resistance near expiry.']; }
    else if (c.id === 'rv' && P.rv && P.rv.ok) { rows = Object.entries(P.rv.last).map(([w, v]) => [`${w}-day RV`, pct(v)]); bullets = ['If the short windows (front rows) are higher than the long ones, volatility is rising now.', 'If they are lower, the market is calming down.']; }
    else if (c.id.startsWith('sea') && P.season && P.season.ok) { const S2 = P.season, b = best(c.id === 'sea_h' ? S2.hit : c.id === 'sea_v' ? S2.vol : S2.mean); if (b) rows = [['highest', `${S2.days[b.maxJ]} ${S2.hours[b.maxI]}`], ['lowest', `${S2.days[b.minJ]} ${S2.hours[b.minI]}`]]; bullets = ['Seasonality is a tendency, not a promise. Few samples per cell: do not trade it alone.']; }
    else if ((c.id === 'corr' || c.id === 'corr_r') && P.corr && P.corr.ok) { const C = P.corr, m = C.mats[st.win] || C.mats['60']; const rr = m[0].map((v, i) => [C.labels[i], v]).slice(1).filter(r => nn(r[1])).sort((a, b) => b[1] - a[1]); rows = rr.map(r => [r[0], f2(r[1])]); bullets = [`Correlation with ${C.labels[0]} (${st.win}d). Near +1 = moves together, near -1 = hedge.`]; }
    else if (c.id.startsWith('cone') && P.cone && P.cone.ok) { const k = c.id === 'cone_iv' ? 'iv' : 'rv', q = P.cone[k]; if (q) { const S0 = P.cone.spot; rows = [['spot', fmt(S0, 2)], ['vol used', pct(q.vol * 100)]]; for (const d of [1, 5, 10, 20]) { const hi = q.q['0.84'][d - 1], lo = q.q['0.16'][d - 1]; rows.push([`${d}d 68% range`, `${fmt(lo, 0)} to ${fmt(hi, 0)} (±${((hi - lo) / 2 / S0 * 100).toFixed(1)}%)`]); } bullets = [`Vol source: ${P.iv_src || ''}. About 68% of outcomes fall inside the 1-sigma range.`]; } }
    else if (spec) bullets = [c.d];
    if (O && O.grids && O.grids[c.id]) { const N = optNumbers(c, O); if (N) { numHtml = N.html; rows = rows.concat(N.rows); } }
    if (shownId !== c.id) { shownId = c.id; el2.scrollTop = 0; }
    el2.innerHTML = `<div class="sx-sec">${esc(c.n.toUpperCase())}</div><div class="sx-d">${esc(c.d)}</div><div class="sx-sg">${sig.length ? sig.map(s => `<div class="sx-s ${s[3]}"><b>${esc(s[0])}</b><strong>${esc(s[1])}</strong><span>${esc(s[2])}</span></div>`).join('') : '<div class="dim small">No data for this surface yet.</div>'}</div>` +
      numHtml + (rows.length ? `<table class="sx-t">${rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>` : '') + (bullets.length && c.id !== undefined && bullets[0] !== c.d ? `<ul class="sx-ul">${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : '') +
      `<div class="sx-warn">Model estimates from public data (Yahoo / demo). Not advice.</div>`;
  }
  function init() { TABS.surfx = open; }
  return { init, open, load };
})();
