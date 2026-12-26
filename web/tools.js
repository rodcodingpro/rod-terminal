/* Quant Terminal v2 tools: real-time feeds, diffusion lab, Greeks animator, delta-hedge simulator,
   VaR lab, PCA factor structure, 3D vol surface. Simulations run in the browser (fast + animated). */

// ================================================================ shared maths
const RNG = (() => { let s = 1234567; return { seed: v => s = v >>> 0 || 1, u: () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) + .5) / 4294967296; } }; })();
const gauss = () => { const u = RNG.u(), v = RNG.u(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const poisson = lam => { const L = Math.exp(-lam); let k = 0, p = 1; do { k++; p *= RNG.u(); } while (p > L); return k - 1; };
const npdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function bsVal(S, K, T, r, s, kind) {
  if (kind === 'stock') return S;
  if (T <= 1e-9) return kind === 'call' ? Math.max(S - K, 0) : Math.max(K - S, 0);
  return bsJS(S, K, T, r, s, kind === 'call');
}
function bsDelta(S, K, T, r, s, call) { if (T <= 1e-9) return call ? (S > K ? 1 : 0) : (S < K ? -1 : 0); const d1 = (Math.log(S / K) + (r + s * s / 2) * T) / (s * Math.sqrt(T)); return call ? ncdf(d1) : ncdf(d1) - 1; }
const moments = a => { const n = a.length, m = a.reduce((x, y) => x + y, 0) / n; let v = 0, s3 = 0, s4 = 0; for (const x of a) { const d = x - m; v += d * d; s3 += d * d * d; s4 += d * d * d * d; } v /= n; const sd = Math.sqrt(v); return { mean: m, sd, skew: sd ? s3 / n / sd ** 3 : 0, kurt: sd ? s4 / n / v / v - 3 : 0 }; };
const histogram = (a, bins, lo, hi) => { lo = lo ?? Math.min(...a); hi = hi ?? Math.max(...a); if (hi <= lo) hi = lo + 1; const c = new Array(bins).fill(0); for (const x of a) { const i = Math.floor((x - lo) / (hi - lo) * bins); if (i >= 0 && i < bins) c[i]++; } return { counts: c, edges: Array.from({ length: bins + 1 }, (_, i) => lo + (hi - lo) * i / bins) }; };
const playBtn = (btn, on) => { btn.textContent = on ? '|| PAUSE' : '▶ PLAY'; btn.classList.toggle('on', on); };

// ================================================================ REALTIME (no delay)
const RT = { ws: null, poll: null, ticks: [], book: null, last: null, prevLast: null, provider: null, sym: null, count: 0, t0: 0, raf: null, vwapPV: 0, vwapV: 0, buyV: 0, sellV: 0, lat: [] };
function rtStop() { if (RT.ws) { RT.ws.onclose = null; RT.ws.close(); } RT.ws = null; clearInterval(RT.poll); RT.poll = null; }
function rtReset() {
  Object.assign(RT, { ticks: [], book: null, _lastBook: null, last: null, prevLast: null, count: 0, t0: performance.now(), vwapPV: 0, vwapV: 0, buyV: 0, sellV: 0, lat: [], delayed: false });
  $('#rt-tape').innerHTML = ''; $('#rt-dom').innerHTML = ''; $('#rt-bookimb').textContent = '';
  $('#rt-last').textContent = '—'; $('#rt-last').className = 'rt-big'; RT.flashUntil = 0; $('#rt-spread').textContent = ''; $('#rt-bookbar').style.width = '50%'; $('#rt-flowtxt').textContent = ''; $('#rt-help').style.display = 'none';
}
function rtTick(t, price, size, side) {
  RT.prevLast = RT.last; RT.last = price; RT.count++; if (RT.prevLast != null && price !== RT.prevLast) { RT.flashUntil = performance.now() + 500; RT.flashDir = price > RT.prevLast ? 'u' : 'd'; }
  RT.ticks.push({ t, p: price, s: size, side }); if (RT.ticks.length > 1500) RT.ticks.shift();
  RT.vwapPV += price * size; RT.vwapV += size; if (side > 0) RT.buyV += size; else if (side < 0) RT.sellV += size;
  if (!RT.delayed) { RT.lat.push(Date.now() - t); if (RT.lat.length > 50) RT.lat.shift(); }
  const tape = $('#rt-tape');
  const avgS = RT.vwapV / Math.max(RT.count, 1), isBig = !RT.delayed && RT.count > 10 && size >= Math.max(2, avgS * 3);
  const row = document.createElement('div'); row.className = 'tsr ' + (side > 0 ? 'up' : side < 0 ? 'down' : '') + (isBig ? ' big' : '');
  row.innerHTML = `<span>${new Date(t).toLocaleTimeString('en-GB', { hour12: false })}.${String(t % 1000).padStart(3, '0')}</span><span>${fmt(price, price < 10 ? 4 : 2)}</span><span>${RT.delayed ? '·' : fmt(size, Number.isInteger(size) ? 0 : size < 10 ? 4 : 0)}</span>`;
  tape.prepend(row); while (tape.childElementCount > 60) tape.lastChild.remove();
}
function rtConnect() {
  rtStop(); rtReset();
  const prov = $('#rt-prov').value, sym = $('#rt-sym').value.trim();
  RT.provider = prov; RT.sym = sym;
  const status = m => $('#rt-status').innerHTML = m;
  if (prov === 'binance' || prov === 'binanceus') {
    const s = sym.toLowerCase().replace(/[^a-z0-9]/g, ''), host = prov === 'binance' ? 'stream.binance.com:9443' : 'stream.binance.us:9443';
    status(`connecting to ${host} …`);
    const ws = new WebSocket(`wss://${host}/stream?streams=${s}@trade/${s}@depth20@100ms`); RT.ws = ws;
    ws.onopen = () => status(`<span class="up">● LIVE</span> Binance ${s.toUpperCase()} · real-time trades + 20-level order book (no delay, no key)`);
    ws.onmessage = e => { const m = JSON.parse(e.data), d = m.data; if (!d) return;
      if (m.stream.endsWith('@trade')) rtTick(d.T, +d.p, +d.q, d.m ? -1 : 1);
      else RT.book = { bids: d.bids.map(([p, q]) => ({ price: +p, size: +q })), asks: d.asks.map(([p, q]) => ({ price: +p, size: +q })) }; };
    ws.onerror = () => status('<span class="down">● connection error</span> (Binance.com may be blocked on your network/country, try Binance US)');
    ws.onclose = () => status('<span class="down">● disconnected</span>');
  } else if (prov === 'finnhub') {
    const key = $('#rt-key').value.trim(); localStorage.setItem('finnhubKey', key);
    if (!key) { status('<span class="amber">Paste a free Finnhub API key (finnhub.io → Get free API key).</span>'); return; }
    const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(key)}`); RT.ws = ws; status('connecting to Finnhub …');
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'subscribe', symbol: sym.toUpperCase() })); status(`<span class="up">● LIVE</span> Finnhub ${sym.toUpperCase()} · real-time US trades (market hours) · no order book on free plan`); };
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.type === 'trade') for (const t of m.data) rtTick(t.t, t.p, t.v, 0); if (m.type === 'error') status('<span class="down">' + m.msg + '</span>'); };
    ws.onerror = () => status('<span class="down">● Finnhub error (check API key)</span>');
  } else if (prov === 'yahoo') {
    RT.delayed = true; let prev = null;
    const poll = async () => {
      try {
        const q = await api('quote?s=' + encodeURIComponent(sym));
        if (q.last != null && q.last !== prev) { rtTick(Date.now(), q.last, 1, prev == null ? 0 : q.last > prev ? 1 : -1); prev = q.last; }
        if (q.bid && q.ask) RT.book = { bids: [{ price: q.bid, size: q.bid_size || 0 }], asks: [{ price: q.ask, size: q.ask_size || 0 }] };
        status(`<span class="amber">● YAHOO</span> ${sym} · polled every 2 s · ${/=F$/.test(sym) ? 'futures are ~10 min delayed (CME licensing). Zero delay NQ = IBKR.' : 'stocks/ETFs: near real-time in US hours'}`);
      } catch (e) { status('<span class="down">' + e.message + '</span>'); }
    };
    status('polling Yahoo …'); poll(); RT.poll = setInterval(poll, 2000);
  } else {
    status('polling IBKR via local server …'); let since = 0;
    RT.poll = setInterval(async () => {
      try {
        const d = await (await fetch(`/api/rt?s=${encodeURIComponent(sym)}&since=${since}`)).json();
        if (d.error && !d.connected) {
          status('<span class="down">IBKR not connected: ' + d.error + '</span>');
          if (d.help) { $('#rt-help').style.display = ''; $('#rt-help').innerHTML = '<b class="amber">How to get zero-delay NQ</b><br>' + d.help.replace(/ (\d\)) /g, '<br>$1 '); clearInterval(RT.poll); RT.poll = null; }
          return;
        }
        status(`<span class="up">● LIVE</span> IBKR ${sym} · real-time ${d.book ? '+ Level 2' : ''}${d.error ? ' · Warning: ' + d.error : ''}`);
        for (const [t, p, sz, side] of d.ticks || []) { rtTick(t * 1000, p, sz, side); since = Math.max(since, t); }
        if (d.book) RT.book = d.book;
        if (d.quote && d.quote.last && !d.ticks?.length) RT.last = d.quote.last;
      } catch (e) { status('<span class="down">server: ' + e.message + '</span>'); }
    }, 250);
  }
  if (!RT.raf) rtDraw();
}
function rtDraw() {
  RT.raf = requestAnimationFrame(rtDraw);
  if (S.tab !== 'rt') return;
  const big = $('#rt-last');
  { const lv = document.querySelector('.rt-live'); if (lv) { const dl = RT.delayed && /=F$/.test(RT.sym || ''); const t = dl ? 'DELAYED ~10 MIN' : RT.delayed ? 'POLLED EVERY 2 S' : 'LIVE'; if (lv.dataset.t !== t) { lv.dataset.t = t; lv.innerHTML = '<i></i>' + t; lv.style.color = dl ? '#f59e0b' : ''; } } }   // do not call delayed prices LIVE
  if (RT.last != null) { const up = RT.prevLast == null || RT.last >= RT.prevLast; big.textContent = fmt(RT.last, RT.last < 10 ? 4 : 2); big.className = 'rt-big ' + (up ? 'up' : 'down') + (performance.now() < (RT.flashUntil || 0) ? ' fl-' + RT.flashDir : ''); $('#rt-symlbl').textContent = (RT.sym || '').toUpperCase(); }
  const secs = (performance.now() - RT.t0) / 1000, vw = RT.vwapV ? RT.vwapPV / RT.vwapV : null, lat = RT.lat.length ? RT.lat.reduce((a, b) => a + b) / RT.lat.length : null;
  const imb = RT.buyV + RT.sellV ? (RT.buyV - RT.sellV) / (RT.buyV + RT.sellV) : 0;
  const kp = (l, v) => `<div class="kp"><span>${l}</span><b>${v}</b></div>`, spr = RT.book && RT.book.bids && RT.book.bids[0] && RT.book.asks && RT.book.asks[0] ? RT.book.asks[0].price - RT.book.bids[0].price : null;
  $('#rt-stats').innerHTML = kp('ticks', RT.count) + kp('ticks / s', (RT.count / Math.max(secs, 1)).toFixed(1)) + kp('tick VWAP', vw ? fmt(vw, vw < 10 ? 4 : 2) : '—') +
    kp('latency', RT.delayed ? (/=F$/.test(RT.sym) ? '~10 min (CME delay)' : 'Yahoo poll 2 s') : lat == null ? '—' : Math.round(lat) + ' ms') + kp('spread', spr != null ? fmt(spr, spr < 1 ? 4 : 2) : '—') + kp('volume', RT.delayed ? '—' : fmt(RT.vwapV, 0));
  $('#rt-flowtxt').innerHTML = `<b class="up">${Math.round((1 + imb) * 50)}% BUY</b> · <b class="down">${Math.round((1 - imb) * 50)}% SELL</b>`;
  $('#rt-imb').style.width = (50 + imb * 50) + '%';
  // streaming tick chart
  const cv = $('#c-rt'); const { ctx, w, h } = QT.setup(cv); const tk = RT.ticks.slice(-600);
  if (tk.length > 1) {
    let lo = Math.min(...tk.map(t => t.p)), hi = Math.max(...tk.map(t => t.p)); const pad = (hi - lo) * .1 || hi * .0005; lo -= pad; hi += pad;
    const L = 6, R = 80, T = 10, B = 18, pw = w - L - R, ph = h - T - B, X = i => L + i / (tk.length - 1) * pw, Y = v => T + (hi - v) / (hi - lo) * ph;
    ctx.strokeStyle = QT.C.grid; ctx.fillStyle = QT.C.axis; ctx.font = QT.FONT; ctx.textAlign = 'left';
    for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(fmt(v, v < 10 ? 4 : 2), L + pw + 6, y); }
    if (vw) { ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(L, Y(vw)); ctx.lineTo(L + pw, Y(vw)); ctx.stroke(); ctx.setLineDash([]); }
    const g = ctx.createLinearGradient(0, T, 0, T + ph); g.addColorStop(0, 'rgba(34,197,94,.25)'); g.addColorStop(1, 'rgba(34,197,94,0)');
    ctx.beginPath(); tk.forEach((t, i) => i ? ctx.lineTo(X(i), Y(t.p)) : ctx.moveTo(X(i), Y(t.p))); ctx.lineTo(X(tk.length - 1), T + ph); ctx.lineTo(X(0), T + ph); ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); tk.forEach((t, i) => i ? ctx.lineTo(X(i), Y(t.p)) : ctx.moveTo(X(i), Y(t.p))); ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.lineWidth = 1;
    const mx = Math.max(...tk.map(t => t.s)) || 1;
    tk.forEach((t, i) => { ctx.fillStyle = t.side > 0 ? 'rgba(34,197,94,.5)' : t.side < 0 ? 'rgba(239,68,68,.5)' : 'rgba(148,163,184,.4)'; const bh = t.s / mx * ph * .25; ctx.fillRect(X(i) - 1, T + ph - bh, 2, bh); });
    const ly = Y(tk.at(-1).p); ctx.fillStyle = '#22c55e'; ctx.fillRect(L + pw + 1, ly - 9, R - 2, 18); ctx.fillStyle = '#000'; ctx.fillText(fmt(tk.at(-1).p, tk.at(-1).p < 10 ? 4 : 2), L + pw + 6, ly);
    ctx.fillStyle = QT.C.axis; ctx.fillText(`last ${tk.length} trades · dashed = tick VWAP`, L + 4, h - 8);
  } else { ctx.fillStyle = QT.C.axis; ctx.font = QT.FONT; ctx.fillText('waiting for ticks…', 20, 30); }
  // live DOM
  if (RT.book && RT._lastBook !== RT.book) {
    RT._lastBook = RT.book;
    const asks = RT.book.asks.slice(0, 12).reverse(), bids = RT.book.bids.slice(0, 12), mx = Math.max(...asks.concat(bids).map(x => x.size), 1e-9);
    const dp = RT.last && RT.last < 10 ? 4 : 2, sz = v => fmt(v, Number.isInteger(v) ? 0 : v < 10 ? 4 : 2), dom = $('#rt-dom'), rows = dom.querySelectorAll('.dom-row');
    if (rows.length === asks.length + 1 + bids.length) {          // same shape: update in place so the bars glide instead of jumping
      asks.forEach((a, i) => { const r = rows[i]; r.querySelector('.p').textContent = fmt(a.price, dp); r.querySelector('.a').textContent = sz(a.size); r.querySelector('.va').style.width = (a.size / mx * 42) + '%'; });
      rows[asks.length].querySelector('.p').textContent = RT.last ? fmt(RT.last, dp) : '';
      bids.forEach((b, i) => { const r = rows[asks.length + 1 + i]; r.querySelector('.p').textContent = fmt(b.price, dp); r.querySelector('.b').textContent = sz(b.size); r.querySelector('.vb').style.width = (b.size / mx * 42) + '%'; });
    } else dom.innerHTML = asks.map(a => `<div class="dom-row ask"><span class="b"></span><span class="p">${fmt(a.price, dp)}</span><span class="a">${sz(a.size)}</span><i class="va" style="width:${a.size / mx * 42}%"></i></div>`).join('') +
      `<div class="dom-row last"><span class="b"></span><span class="p">${RT.last ? fmt(RT.last, dp) : ''}</span><span class="a"></span></div>` +
      bids.map(b => `<div class="dom-row bid"><span class="b">${sz(b.size)}</span><span class="p">${fmt(b.price, dp)}</span><span class="a"></span><i class="vb" style="width:${b.size / mx * 42}%"></i></div>`).join('');
    const bv = bids.reduce((a, b) => a + b.size, 0), av = RT.book.asks.slice(0, 12).reduce((a, b) => a + b.size, 0), tot = bv + av || 1;
    $('#rt-bookimb').innerHTML = `<b class="${bv > av ? 'up' : 'down'}">${bv > av ? 'BID' : 'ASK'}-HEAVY ${Math.round(Math.max(bv, av) / tot * 100)}%</b>`;
    $('#rt-bookbar').style.width = (bv / tot * 100) + '%';
    const b0 = RT.book.bids[0], a0 = RT.book.asks[0];
    $('#rt-spread').innerHTML = b0 && a0 ? `<span>SPREAD ${fmt(a0.price - b0.price, dp)}</span><i>·</i><span>MID ${fmt((a0.price + b0.price) / 2, dp)}</span>` : '';
  } else if (!RT.book) $('#rt-dom').innerHTML = '<div class="note">No order book on this feed. Binance (crypto) or IBKR (NQ with CME L2 subscription) provide one.</div>';
}
function rtInit() {
  $('#rt-key').value = localStorage.getItem('finnhubKey') || '';
  const defaults = { binance: 'btcusdt', binanceus: 'btcusd', finnhub: 'QQQ', ibkr: 'NQ=F', yahoo: 'NQ=F' };
  $('#rt-sym').value = 'NQ=F';
  $('#rt-prov').onchange = () => { $('#rt-sym').value = $('#rt-prov').value === 'yahoo' ? S.sym : defaults[$('#rt-prov').value]; rtConnect(); $('#rt-keywrap').style.display = $('#rt-prov').value === 'finnhub' ? '' : 'none'; };
  $('#rt-go').onclick = rtConnect; $('#rt-stop').onclick = () => { rtStop(); $('#rt-status').textContent = 'stopped'; };
}

// ================================================================ DIFFUSION LAB (animated)
const MODELS = {
  'GBM (Black-Scholes)': { p: { S0: 100, mu: 0.08, sigma: 0.25 }, desc: 'dS = μS dt + σS dW. Log-normal prices, constant vol: the Black-Scholes world.' },
  'Heston (stochastic vol)': { p: { S0: 100, mu: 0.05, v0: 0.04, kappa: 2, theta: 0.04, xi: 0.6, rho: -0.7 }, desc: 'dS = μS dt + √v S dW₁, dv = κ(θ−v)dt + ξ√v dW₂, corr ρ. Vol clusters; ρ<0 gives the leverage effect and left skew.' },
  'Merton jump-diffusion': { p: { S0: 100, mu: 0.08, sigma: 0.15, lambda: 1.5, muJ: -0.08, sigJ: 0.12 }, desc: 'GBM + Poisson jumps (λ per year, log-jump ~ N(μJ, σJ)). Fat tails and crash risk.' },
  'Ornstein-Uhlenbeck (mean reversion)': { p: { S0: 0, mu: 0, kappa: 3, sigma: 0.6 }, desc: 'dX = κ(μ−X)dt + σ dW. Spreads, rates, pairs. Half-life = ln2/κ years.' },
  'CIR (interest rates)': { p: { S0: 0.04, kappa: 1.2, theta: 0.045, sigma: 0.12 }, desc: 'dr = κ(θ−r)dt + σ√r dW. Mean-reverting and stays positive (Feller: 2κθ ≥ σ²).' },
  'Rough vol (rBergomi)': { p: { S0: 100, H: 0.1, eta: 1.9, rho: -0.9, xi0: 0.04 }, desc: 'v = ξ₀ exp(η W^H − η²t^{2H}/2), H≈0.1. Rough, spiky volatility; matches the short-dated skew.' },
};
const DL = { running: false, raf: null };
function dlParams() { const o = {}; $$('#dl-params input').forEach(i => o[i.dataset.k] = +i.value); return o; }
function dlRenderParams() {
  const m = MODELS[$('#dl-model').value];
  $('#dl-params').innerHTML = Object.entries(m.p).map(([k, v]) => `<label>${k} <input data-k="${k}" value="${v}" size="5"></label>`).join('');
  $('#dl-desc').textContent = m.desc;
}
function dlReset() {
  cancelAnimationFrame(DL.raf); DL.running = false; playBtn($('#dl-play'), false);
  const model = $('#dl-model').value, p = dlParams(), N = +$('#dl-n').value, steps = +$('#dl-steps').value, T = +$('#dl-T').value;
  RNG.seed(+$('#dl-seed').value || 1);
  Object.assign(DL, { model, p, N, steps, T, dt: T / steps, k: 0, x: new Float64Array(N).fill(p.S0), v: new Float64Array(N).fill(p.v0 ?? p.xi0 ?? 0), paths: [], vpaths: [] });
  const show = Math.min(N, 120); for (let i = 0; i < show; i++) { DL.paths.push([p.S0]); DL.vpaths.push([DL.v[i]]); }
  if (model.startsWith('Rough')) {   // precompute Volterra weights & Brownian increments
    const a = p.H - .5, dt = DL.dt; DL.K = []; for (let i = 1; i <= steps; i++) { const row = new Float64Array(i); for (let j = 0; j < i; j++) { const lo = (i - j) * dt, hi = (i - j - 1) * dt; row[j] = Math.sqrt(2 * p.H * (lo ** (2 * a + 1) - hi ** (2 * a + 1)) / (2 * a + 1) / dt); } DL.K.push(row); }
    DL.dW = Array.from({ length: N }, () => new Float64Array(steps)); DL.logS = new Float64Array(N).fill(Math.log(p.S0));
  }
  dlDraw();
}
function dlStep() {
  const { model, p, N, dt } = DL, sq = Math.sqrt(dt), k = DL.k;
  for (let i = 0; i < N; i++) {
    const z1 = gauss();
    if (model.startsWith('GBM')) DL.x[i] *= Math.exp((p.mu - p.sigma ** 2 / 2) * dt + p.sigma * sq * z1);
    else if (model.startsWith('Heston')) {
      const z2 = p.rho * z1 + Math.sqrt(1 - p.rho ** 2) * gauss(), v = Math.max(DL.v[i], 0);
      DL.x[i] *= Math.exp((p.mu - v / 2) * dt + Math.sqrt(v) * sq * z1);
      DL.v[i] = Math.max(DL.v[i] + p.kappa * (p.theta - v) * dt + p.xi * Math.sqrt(v) * sq * z2, 0);
    } else if (model.startsWith('Merton')) {
      const nJ = poisson(p.lambda * dt), comp = p.lambda * (Math.exp(p.muJ + p.sigJ ** 2 / 2) - 1);
      let j = 0; for (let q = 0; q < nJ; q++) j += p.muJ + p.sigJ * gauss();
      DL.x[i] *= Math.exp((p.mu - comp - p.sigma ** 2 / 2) * dt + p.sigma * sq * z1 + j);
    } else if (model.startsWith('Ornstein')) {
      const e = Math.exp(-p.kappa * dt); DL.x[i] = p.mu + (DL.x[i] - p.mu) * e + p.sigma * Math.sqrt((1 - e * e) / (2 * p.kappa)) * z1;
    } else if (model.startsWith('CIR')) {
      const r = Math.max(DL.x[i], 0); DL.x[i] = Math.max(r + p.kappa * (p.theta - r) * dt + p.sigma * Math.sqrt(r) * sq * z1, 0);
    } else {   // rough Bergomi
      DL.dW[i][k] = z1 * sq; const row = DL.K[k]; let wh = 0; for (let j = 0; j <= k; j++) wh += row[j] * DL.dW[i][j];
      const t = (k + 1) * dt, vPrev = DL.v[i];
      const zS = p.rho * z1 + Math.sqrt(1 - p.rho ** 2) * gauss();
      DL.logS[i] += -vPrev / 2 * dt + Math.sqrt(vPrev) * sq * zS; DL.x[i] = Math.exp(DL.logS[i]);
      DL.v[i] = p.xi0 * Math.exp(p.eta * wh - p.eta ** 2 / 2 * t ** (2 * p.H));
    }
  }
  DL.k++;
  for (let i = 0; i < DL.paths.length; i++) { DL.paths[i].push(DL.x[i]); DL.vpaths[i].push(DL.v[i]); }
}
function dlDraw() {
  const cv = $('#c-dl'), { ctx, w, h } = QT.setup(cv), L = 6, R = 70, T = 24, B = 20;
  const hasVol = /Heston|Rough/.test(DL.model), ph = hasVol ? (h - T - B) * .68 : h - T - B, pw = w - L - R;
  const all = DL.paths.flat(); let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * .05 || 1; lo -= pad; hi += pad;
  const X = k => L + k / DL.steps * pw, Y = v => T + (hi - v) / (hi - lo) * ph;
  ctx.font = QT.FONT; ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.fillText(`${DL.model} · t = ${(DL.k * DL.dt).toFixed(3)} / ${DL.T} y · ${DL.N} paths (${DL.paths.length} drawn)`, L + 2, 10);
  ctx.strokeStyle = QT.C.grid; ctx.fillStyle = QT.C.axis;
  for (let k = 0; k <= 5; k++) { const v = lo + (hi - lo) * k / 5, y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(fmt(v, Math.abs(v) < 1 ? 3 : 1), L + pw + 6, y); }
  DL.paths.forEach((pth, i) => { ctx.strokeStyle = `hsla(${(i * 37) % 360},70%,60%,.45)`; ctx.beginPath(); pth.forEach((v, k) => k ? ctx.lineTo(X(k), Y(v)) : ctx.moveTo(X(k), Y(v))); ctx.stroke(); });
  if (DL.k > 0) { const m = moments(Array.from(DL.x)); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(DL.k), Y(m.mean)); ctx.lineTo(X(DL.k) - 8, Y(m.mean)); ctx.stroke(); ctx.lineWidth = 1; }
  if (hasVol) {
    const vt = T + ph + 8, vh = h - vt - B, vall = DL.vpaths.flat().map(Math.sqrt); const vhi = Math.max(...vall) * 1.05 || 1;
    ctx.fillStyle = QT.C.axis; ctx.fillText('instantaneous vol √v', L + 2, vt + 8); ctx.fillText((vhi * 100).toFixed(0) + '%', L + pw + 6, vt + 6);
    DL.vpaths.slice(0, 25).forEach((pth, i) => { ctx.strokeStyle = `hsla(${(i * 37) % 360},70%,60%,.5)`; ctx.beginPath(); pth.forEach((v, k) => { const y = vt + vh - Math.sqrt(v) / vhi * vh; k ? ctx.lineTo(X(k), y) : ctx.moveTo(X(k), y); }); ctx.stroke(); });
  }
  // distribution of current values (all N paths)
  const xs = Array.from(DL.x), m = moments(xs);
  const hd = histogram(xs, 50, lo, hi);
  QT.hist($('#c-dlh'), hd, { title: `distribution at t=${(DL.k * DL.dt).toFixed(2)}y (all ${DL.N} paths)`, xfmt: v => fmt(v, Math.abs(v) < 1 ? 3 : 0), split: DL.p.S0, markers: [{ v: m.mean, label: 'mean', color: '#f59e0b' }] });
  const below = xs.filter(x => x < DL.p.S0).length / xs.length;
  $('#dl-stats').innerHTML = `<span>mean</span><b>${fmt(m.mean, 3)}</b><span>std</span><b>${fmt(m.sd, 3)}</b><span>skew</span><b>${m.skew.toFixed(2)}</b><span>excess kurtosis</span><b class="${m.kurt > 1 ? 'amber' : ''}">${m.kurt.toFixed(2)}</b><span>P(X < X₀)</span><b>${(below * 100).toFixed(1)}%</b><span>min / max</span><b>${fmt(Math.min(...xs), 2)} / ${fmt(Math.max(...xs), 2)}</b>`;
}
function dlLoop() {
  if (!DL.running) return;
  const per = Math.max(1, Math.round(+$('#dl-speed').value));
  for (let s = 0; s < per && DL.k < DL.steps; s++) dlStep();
  dlDraw();
  if (DL.k >= DL.steps) { DL.running = false; playBtn($('#dl-play'), false); return; }
  DL.raf = requestAnimationFrame(dlLoop);
}
function dlInit() {
  $('#dl-model').innerHTML = Object.keys(MODELS).map(m => `<option>${m}</option>`).join('');
  $('#dl-model').onchange = () => { dlRenderParams(); dlReset(); };
  $('#dl-play').onclick = () => { if (DL.k >= DL.steps) dlReset(); DL.running = !DL.running; playBtn($('#dl-play'), DL.running); if (DL.running) dlLoop(); };
  $('#dl-reset').onclick = dlReset;
  dlRenderParams();
}

// ================================================================ GREEKS ANIMATOR
const GA = { running: false, raf: null };
function gaLegs(K, w) {
  const s = $('#ga-strat').value, up = K * (1 + w), dn = K * (1 - w);
  return {
    'Long call': [['call', 1, K]], 'Long put': [['put', 1, K]], 'Short put': [['put', -1, K]], 'Long straddle': [['call', 1, K], ['put', 1, K]],
    'Short straddle': [['call', -1, K], ['put', -1, K]], 'Bull call spread': [['call', 1, K], ['call', -1, up]],
    'Iron condor': [['put', 1, K * (1 - 2 * w)], ['put', -1, dn], ['call', -1, up], ['call', 1, K * (1 + 2 * w)]],
    'Long call butterfly': [['call', 1, dn], ['call', -2, K], ['call', 1, up]], 'Covered call': [['stock', 1, 0], ['call', -1, up]],
  }[s];
}
function gaValue(legs, S, T, r, s) { return legs.reduce((a, [k, q, K]) => a + q * bsVal(S, K, T, r, s, k), 0); }
function gaDraw() {
  const S0 = +$('#ga-S').value, sig = +$('#ga-v').value / 100, r = +$('#ga-r').value / 100, Tdays = +$('#ga-T').value, day = +$('#ga-day').value;
  const T = Math.max(Tdays - day, 0) / 365, legs = gaLegs(S0, +$('#ga-w').value / 100), greek = $('#ga-greek').value;
  const xs = Array.from({ length: 161 }, (_, i) => S0 * (.75 + .5 * i / 160)), h = S0 * 1e-3;
  const val = xs.map(S => gaValue(legs, S, T, r, sig)), exp = xs.map(S => gaValue(legs, S, 0, r, sig)), cost = gaValue(legs, S0, Tdays / 365, r, sig);
  const G = xs.map(S => {
    const f = (S_, T_, s_) => gaValue(legs, S_, T_, r, s_);
    if (greek === 'delta') return (f(S + h, T, sig) - f(S - h, T, sig)) / (2 * h);
    if (greek === 'gamma') return (f(S + h, T, sig) - 2 * f(S, T, sig) + f(S - h, T, sig)) / (h * h);
    if (greek === 'theta /day') return T > 1 / 365 ? (f(S, T - 1 / 365, sig) - f(S, T, sig)) : 0;
    if (greek === 'vega /1pt') return (f(S, T, sig + .005) - f(S, T, sig - .005));
    return 0;
  });
  const lab = xs.map(v => fmt(v, 0));
  QT.lines($('#c-ga1'), { x: lab, series: [{ name: `P&L today (${(T * 365).toFixed(0)}d left)`, data: val.map(v => v - cost), color: '#3b82f6', width: 2.2, fill: 'rgba(59,130,246,.08)' }, { name: 'at expiry', data: exp.map(v => v - cost), color: '#f59e0b', dash: [5, 3] }] }, { zero: true, title: `${$('#ga-strat').value}: P&L vs spot as time passes`, xlen: 7 });
  QT.lines($('#c-ga2'), { x: lab, series: [{ name: greek, data: G, color: '#22c55e', width: 2, fill: 'rgba(34,197,94,.1)' }] }, { zero: true, title: `${greek} vs spot (day ${day} of ${Tdays})`, xlen: 7 });
  $('#ga-day-l').textContent = `day ${day} / ${Tdays} (${(T * 365).toFixed(0)} days to expiry)`;
}
function gaLoop() {
  if (!GA.running) return;
  const sl = $('#ga-day'); sl.value = Math.min(+sl.max, +sl.value + Math.max(1, +sl.max / 120)); gaDraw();
  if (+sl.value >= +sl.max) { GA.running = false; playBtn($('#ga-play'), false); return; }
  GA.raf = setTimeout(() => requestAnimationFrame(gaLoop), 60);
}
function gaInit() {
  $('#ga-day').max = $('#ga-T').value;
  ['#ga-strat', '#ga-greek', '#ga-day', '#ga-S', '#ga-v', '#ga-r', '#ga-w'].forEach(s => $(s).oninput = gaDraw);
  $('#ga-T').oninput = () => { $('#ga-day').max = $('#ga-T').value; gaDraw(); };
  $('#ga-play').onclick = () => { if (+$('#ga-day').value >= +$('#ga-day').max) $('#ga-day').value = 0; GA.running = !GA.running; playBtn($('#ga-play'), GA.running); if (GA.running) gaLoop(); };
}

// ================================================================ DELTA-HEDGE SIMULATOR
const HS = { running: false };
function hsPath(p) {
  const n = Math.round(p.days * p.perDay), dt = p.days / 365 / n, path = [p.S0];
  for (let i = 0; i < n; i++) path.push(path.at(-1) * Math.exp((p.mu - p.sr ** 2 / 2) * dt + p.sr * Math.sqrt(dt) * gauss()));
  return { path, dt, n };
}
function hsPnL(p, path, dt, n, trace) {
  // SELL 1 call at implied vol, delta-hedge with implied-vol delta, financing at r
  const call = $('#hs-kind').value === 'call';
  let cash = bsVal(p.S0, p.K, p.days / 365, p.r, p.si, call ? 'call' : 'put'), delta = bsDelta(p.S0, p.K, p.days / 365, p.r, p.si, call), shares = delta;
  cash -= shares * p.S0; const pnl = [0], deltas = [delta];
  for (let i = 1; i <= n; i++) {
    const S = path[i], T = p.days / 365 - i * dt;
    cash *= Math.exp(p.r * dt);
    const nd = bsDelta(S, p.K, Math.max(T, 0), p.r, p.si, call); cash -= (nd - shares) * S + Math.abs(nd - shares) * S * p.cost; shares = nd;
    const opt = bsVal(S, p.K, Math.max(T, 0), p.r, p.si, call ? 'call' : 'put');
    if (trace) { pnl.push(cash + shares * S - opt); deltas.push(nd); }
    if (i === n) return { final: cash + shares * S - opt, pnl, deltas };
  }
}
function hsParams() { return { S0: +$('#hs-S').value, K: +$('#hs-K').value, days: +$('#hs-d').value, si: +$('#hs-iv').value / 100, sr: +$('#hs-rv').value / 100, r: .04, mu: .05, perDay: +$('#hs-f').value, cost: +$('#hs-c').value / 1e4 }; }
function hsRun() {
  const p = hsParams(); RNG.seed(+$('#hs-seed').value || 7);
  const { path, dt, n } = hsPath(p), tr = hsPnL(p, path, dt, n, true);
  let i = 1; HS.running = true;
  const theo = bsVal(p.S0, p.K, p.days / 365, p.r, p.si, $('#hs-kind').value) - bsVal(p.S0, p.K, p.days / 365, p.r, p.sr, $('#hs-kind').value);
  const step = () => {
    if (!HS.running) return;
    i = Math.min(n, i + Math.max(1, Math.round(n / 150)));
    const lab = path.slice(0, i + 1).map((_, k) => 'd' + (k * dt * 365).toFixed(1));
    QT.lines($('#c-hs1'), { x: lab, series: [{ name: 'stock', data: path.slice(0, i + 1), color: '#3b82f6', width: 1.8 }, { name: 'strike', data: path.slice(0, i + 1).map(() => p.K), color: '#f59e0b', dash: [4, 3] }] }, { title: `Path at realized vol ${(p.sr * 100).toFixed(0)}% (option sold at implied ${(p.si * 100).toFixed(0)}%)` });
    QT.lines($('#c-hs2'), { x: lab, series: [{ name: 'hedged P&L', data: tr.pnl.slice(0, i + 1), color: tr.pnl[i] >= 0 ? '#22c55e' : '#ef4444', width: 2, fill: tr.pnl[i] >= 0 ? 'rgba(34,197,94,.12)' : 'rgba(239,68,68,.12)' }, { name: 'delta held', data: tr.deltas.slice(0, i + 1).map(d => d * Math.max(...tr.pnl.map(Math.abs), 1)), color: '#a855f7', dash: [2, 3] }] }, { zero: true, title: `Short option, delta-hedged ${p.perDay}×/day: P&L ${fmt(tr.pnl[i])} (theory ≈ ${fmt(theo)})` });
    if (i < n) requestAnimationFrame(step); else { HS.running = false; hsMany(p, theo); }
  };
  step();
}
function hsMany(p, theo) {
  const runs = +$('#hs-n').value, finals = [];
  for (let k = 0; k < runs; k++) { const { path, dt, n } = hsPath(p); finals.push(hsPnL(p, path, dt, n, false).final); }
  const m = moments(finals);
  QT.hist($('#c-hs3'), histogram(finals, 40), { title: `Final P&L of ${runs} hedged runs`, split: 0, markers: [{ v: m.mean, label: 'mean ' + fmt(m.mean), color: '#f59e0b' }, { v: theo, label: 'theory ' + fmt(theo), color: '#22c55e', row: 1 }] });
  $('#hs-stats').innerHTML = `<span>mean P&L</span><b class="${m.mean >= 0 ? 'up' : 'down'}">${fmt(m.mean)}</b><span>theory BS(σᵢ)−BS(σᵣ)</span><b>${fmt(theo)}</b><span>std of P&L</span><b>${fmt(m.sd)}</b><span>P(loss)</span><b>${(finals.filter(x => x < 0).length / runs * 100).toFixed(0)}%</b>`;
}

// ================================================================ VaR LAB
async function varTab() {
  $('#tab-note').textContent = 'computing VaR…';
  const tk = $('#var-t').value.replace(/\s/g, ''), w = $('#var-w').value.replace(/\s/g, ''), conf = $('#var-c').value, hz = $('#var-h').value, nt = $('#var-n').value;
  const d = await api(`var?tickers=${encodeURIComponent(tk)}&weights=${encodeURIComponent(w)}&conf=${conf}&horizon=${hz}&notional=${nt}&period=5y`);
  const meth = Object.entries(d.methods);
  $('#var-table').innerHTML = `<tr><th>Method (${(d.conf * 100).toFixed(1)}%, ${d.horizon}d)</th><th>VaR %</th><th>VaR $</th><th>ES %</th><th>ES $</th></tr>` +
    meth.map(([k, v]) => `<tr><td>${k}</td><td class="down">${pct(v.var)}</td><td class="down">$${fmt(v.var * d.notional, 0)}</td><td>${v.es == null ? '—' : pct(v.es)}</td><td>${v.es == null ? '—' : '$' + fmt(v.es * d.notional, 0)}</td></tr>`).join('') +
    `<tr><td colspan="5" class="dim" style="text-align:left;white-space:normal">Daily vol ${pct(d.daily_vol)} · skew ${d.skew.toFixed(2)} · excess kurtosis ${d.excess_kurtosis.toFixed(1)} (fat tails ⇒ normal VaR is too low) · ${d.n_obs} days</td></tr>`;
  const bt = d.backtest, ok = bt.kupiec_p > .05;
  $('#var-bt').innerHTML = `Backtest of rolling 250-day historical VaR: <b>${bt.exceptions}</b> exceptions vs <b>${bt.expected.toFixed(1)}</b> expected over ${bt.n} days · Kupiec p = <b class="${ok ? 'up' : 'down'}">${bt.kupiec_p.toFixed(3)}</b> → ${ok ? 'model OK' : 'model REJECTED (too many/few breaches)'}`;
  const hv = d.methods.Historical.var / Math.sqrt(d.horizon), pv = d.methods['Parametric (normal)'].var / Math.sqrt(d.horizon);
  QT.hist($('#c-var1'), d.hist, { title: 'Daily portfolio returns', split: -hv, xfmt: v => (v * 100).toFixed(1) + '%', markers: [{ v: -hv, label: 'hist VaR', color: '#ef4444' }, { v: -pv, label: 'normal VaR', color: '#06b6d4', row: 1 }] });
  const step = Math.max(1, Math.floor(bt.dates.length / 700)), th = a => a.filter((_, i) => i % step === 0);
  QT.lines($('#c-var2'), { x: th(bt.dates), series: [{ name: 'daily return', data: th(bt.returns).map(v => v * 100), color: 'rgba(148,163,184,.55)', width: 1 }, { name: 'VaR line', data: th(bt.var).map(v => v * 100), color: '#ef4444', width: 1.6 }] }, { title: 'VaR backtest: returns below the red line are exceptions', yfmt: v => v.toFixed(1) + '%', zero: true });
  QT.bars($('#c-var3'), { labels: d.tickers, series: [{ name: 'component VaR', data: d.component_var.map(v => v * 100), color: '#f59e0b' }] }, { title: 'Risk contribution (Euler / component VaR, % of portfolio)', yfmt: v => v.toFixed(2) + '%' });
  $('#tab-note').textContent = `${d.tickers.join(', ')} · ${d.n_obs} days`;
}

// ================================================================ PCA / FACTORS
async function pcaTab() {
  $('#tab-note').textContent = 'running PCA…';
  const d = await api('pca?tickers=' + encodeURIComponent($('#pca-t').value.replace(/\s/g, '')) + '&period=' + $('#pca-p').value);
  const n = d.tickers.length, corr = []; for (let i = 0; i < n; i++) corr.push(d.corr.slice(i * n, i * n + n));
  QT.heatmap($('#c-pca1'), { x: d.tickers, y: d.tickers, z: corr }, { title: 'Correlation matrix', range: [-1, 1], legendFmt: v => v.toFixed(1), tip: (i, j, v) => [{ text: `${d.tickers[j]} × ${d.tickers[i]}` }, { text: `ρ = ${v == null ? '—' : v.toFixed(2)}` }] });
  QT.bars($('#c-pca2'), { labels: d.explained.map((_, i) => 'PC' + (i + 1)), series: [{ name: 'explained', data: d.explained.map(v => v * 100), color: '#3b82f6', colors: d.eigvals.map(e => e > d.mp_max ? '#f59e0b' : '#3b82f6') }] }, { title: `Scree: variance explained (amber = above Marchenko-Pastur noise edge λ>${d.mp_max.toFixed(2)})`, yfmt: v => v.toFixed(0) + '%' });
  QT.bars($('#c-pca3'), { labels: d.tickers, series: d.loadings.slice(0, 3).map((l, k) => ({ name: 'PC' + (k + 1), data: l, color: COLORS[k] })) }, { title: 'Loadings: PC1 ≈ market, PC2/PC3 ≈ style / sector / rates', rotate: n > 10 });
  const step = Math.max(1, Math.floor(d.dates.length / 600));
  QT.lines($('#c-pca4'), { x: d.dates.filter((_, i) => i % step === 0), series: d.factor_cum.slice(0, 3).map((f, k) => ({ name: 'PC' + (k + 1) + ' factor', data: f.filter((_, i) => i % step === 0), color: COLORS[k] })) }, { title: 'Cumulative factor returns (standardised)', zero: true });
  QT.lines($('#c-pca5'), { x: d.absorption.dates, series: [{ name: `absorption ratio (top ${d.absorption.n_pc} PCs, ${d.absorption.window}d)`, data: d.absorption.ratio.map(v => v * 100), color: '#ef4444', width: 2, fill: 'rgba(239,68,68,.1)' }] }, { title: 'Absorption ratio: high = everything moves together = fragile market', yfmt: v => v.toFixed(0) + '%' });
  $('#pca-stats').innerHTML = `<span>PC1 explains</span><b class="amber">${pct(d.explained[0], 1)}</b><span>top 3</span><b>${pct(d.cum_explained[2] ?? 1, 1)}</b><span>significant factors</span><b>${d.n_significant}</b><span>latest absorption</span><b>${pct(d.absorption.ratio.at(-1) || 0, 1)}</b>`;
  $('#tab-note').textContent = `${n} assets · ${d.n_obs} days`;
}

// ================================================================ VOL SURFACE 3D
let SURF = null;
async function surf3d() {
  const s = $('#sf-sym').value.toUpperCase();
  $('#tab-note').textContent = `loading ${s} option chains…`;
  const d = await api('surface?s=' + encodeURIComponent(s)); SURF = d;
  if (!d.expiries.length) { $('#tab-note').textContent = 'no option data'; return; }
  const mode = $('#sf-mode').value;
  $('#c-heat').style.display = mode === '2d' ? '' : 'none'; $('#c-3d').style.display = mode === '3d' ? '' : 'none';
  if (mode === '3d') QT.surface3d($('#c-3d'), { x: d.strikes, y: d.expiries, z: d.iv }, { title: `${s} implied volatility surface 3D · spot ${fmt(d.spot)}`, xfmt: v => fmt(v, 0) });
  else QT.heatmap($('#c-heat'), { x: d.strikes, y: d.expiries, z: d.iv }, { title: `${s} implied volatility surface (OTM options) · spot ${fmt(d.spot)}`, mark: d.spot, xfmt: v => fmt(v, 0) });
  const ex = Object.keys(d.smiles), allK = [...new Set(ex.flatMap(e => d.smiles[e].K))].sort((a, b) => a - b);
  QT.lines($('#c-smile'), { x: allK.map(k => fmt(k, 0)), series: ex.map((e, i) => ({ name: e, color: COLORS[i], data: allK.map(k => { const j = d.smiles[e].K.indexOf(k); return j >= 0 ? d.smiles[e].iv[j] * 100 : null; }) })) }, { title: 'Volatility smile / skew by expiry', yfmt: v => v.toFixed(0) + '%', xlen: 6 });
  QT.lines($('#c-term'), { x: d.term.map(t => t.expiry), series: [{ name: 'ATM implied vol', data: d.term.map(t => t.atm_iv * 100), color: '#f59e0b', width: 2 }] }, { title: 'Term structure (ATM IV vs expiry)', yfmt: v => v.toFixed(1) + '%' });
  const tm = d.term; const inv = tm.length > 1 && tm[0].atm_iv > tm.at(-1).atm_iv;
  $('#tab-note').textContent = `${d.expiries.length} expiries · term structure ${inv ? 'INVERTED (stress)' : 'upward (calm)'}`;
}

// ================================================================ OPTIONS CHAIN · IV · GREEKS
const CH = { d: null, side: 'call', i: null, under: null, exp: 0 };
const f2 = (v, d = 2) => v == null || !isFinite(v) ? '—' : fmt(v, d);
const pc = (v, d = 1) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%';
async function chainTab(silent) {
  if (silent !== true) silent = false;
  const sym = $('#ch-sym').value.trim() || S.sym;
  if (!silent) $('#tab-note').textContent = 'loading option chain…';
  if (CH.busy) return; CH.busy = true; let d;
  try { d = await api(`chain?s=${encodeURIComponent(sym)}&exp=${CH.exp}`); } finally { CH.busy = false; }
  const wrapY = (silent && $('.chain-wrap')) ? $('.chain-wrap').scrollTop : null; CH.silent = silent; CH.d = d;
  if (CH.under !== d.underlying) { CH.under = d.underlying; CH.i = null; }
  $('#ch-exp').innerHTML = d.expiries.map((e, i) => `<option value="${i}" ${i == CH.exp ? 'selected' : ''}>${e}</option>`).join('');
  if (!$('#ch-sym').value) $('#ch-sym').placeholder = d.underlying;
  if (CH.i == null || CH.i >= d.strikes.length) { CH.i = d.strikes.indexOf(d.atm_strike); CH.side = 'call'; }
  const ivr = d.iv_index;
  $('#ch-stats').innerHTML = [
    ['Spot', f2(d.spot)], ['Expiry', `${d.expiry} (${Math.round(d.days)}d)`], ['ATM IV', `<b class="amber">${pc(d.atm_iv)}</b>`], ['Realized vol 20d', pc(d.rv20)],
    ['IV / RV', `<b class="${d.iv_rv > 1.15 ? 'down' : d.iv_rv < 0.9 ? 'up' : ''}">${f2(d.iv_rv)}</b>`], ['Expected move ±', `${f2(d.exp_move)} (${pc(d.exp_move / d.spot)})`],
    ['ATM straddle', f2(d.straddle)], ['25Δ skew', pc(d.skew25)], ['Put/Call OI', f2(d.pcr_oi)], ['Max pain', f2(d.max_pain)],
    ['Dealer GEX', `<b class="${d.gex_total >= 0 ? 'up' : 'down'}">${d.gex_total >= 0 ? '+' : '−'}$${fmt(Math.abs(d.gex_total) / 1e6, 1)}M / 1%</b>`],
    [ivr ? `IV rank (${ivr.name} 1y)` : 'RV percentile 1y', ivr ? pc(ivr.rank, 0) : pc(d.rv_pct, 0)],
  ].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
  chTable(); chCharts(); chReading(); ivExtras(d);
  if (wrapY != null) { const wr = $('.chain-wrap'); if (wr) wr.scrollTop = wrapY; }
  api(`capm?s=${encodeURIComponent(d.underlying)}&bench=SPY&period=3y&rf=${(S.quotes['^IRX'] ? S.quotes['^IRX'].last : 5)}`).then(c => {
    if (CH.d !== d) return; const el = $('#ch-stats'); if (!el) return;
    el.insertAdjacentHTML('beforeend', [['Beta vs SPY', `<b class="${c.beta > 1.1 ? 'down' : ''}">${f2(c.beta)}</b>`], ['Alpha (annual)', `<b class="${c.alpha_ann >= 0 ? 'up' : 'down'}">${c.alpha_ann >= 0 ? '+' : '−'}${pc(Math.abs(c.alpha_ann))}</b>`], ['R² vs SPY', pc(c.r2, 0)], ['Correlation', f2(c.corr)], ['Sharpe (3y)', f2(c.asset.sharpe)]].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join(''));
  }).catch(() => { });
  $('#tab-note').textContent = `${d.underlying} options · ${d.strikes.length} strikes`;
}

// ---- more IV information (computed from the chain that is already loaded + the term structure of all expiries)
function ivAtDelta(o, strikes, target, isCall) {
  const dl = o.delta, iv = o.iv; let best = null;
  for (let i = 0; i < strikes.length - 1; i++) {
    const a = dl[i], b = dl[i + 1]; if (a == null || b == null || iv[i] == null || iv[i + 1] == null) continue;
    if ((a - target) * (b - target) <= 0 && a !== b) { const f = (target - a) / (b - a); best = iv[i] + f * (iv[i + 1] - iv[i]); break; }
  }
  return best;
}
CH.hist = CH.hist || {}; CH.term = CH.term || { t: 0, sym: '', d: null };
function ivExtras(d) {
  const el = $('#ch-iv'); if (!el) return;
  const key = d.underlying + '|' + d.expiry, H = CH.hist[key] = CH.hist[key] || [];
  if (d.atm_iv != null && (!H.length || Date.now() - H.at(-1).t > 4000)) H.push({ t: Date.now(), iv: d.atm_iv }); if (H.length > 400) H.shift();
  const c25 = ivAtDelta(d.calls, d.strikes, 0.25, true), p25 = ivAtDelta(d.puts, d.strikes, -0.25, false), atm = d.atm_iv;
  const rr = c25 != null && p25 != null ? c25 - p25 : null, bf = c25 != null && p25 != null && atm != null ? (c25 + p25) / 2 - atm : null;
  const first = H[0], prev = H.length > 1 ? H.at(-2) : null, sd = (a, b) => (a == null || b == null) ? '—' : `${a - b >= 0 ? '+' : '−'}${(Math.abs(a - b) * 100).toFixed(2)} pts`;
  const volpts = d.atm_iv != null && d.rv20 != null ? d.atm_iv - d.rv20 : null, dm = d.spot * (d.atm_iv || 0) / Math.sqrt(252);
  const rows = [
    ['ATM IV now', `<b class="amber">${pc(atm, 2)}</b>`], ['Change since last refresh', prev ? sd(atm, prev.iv) : '—'], ['Change since you opened', first ? sd(atm, first.iv) : '—'],
    ['IV − realized (vol points)', volpts == null ? '—' : `<b class="${volpts > 0.03 ? 'down' : volpts < -0.02 ? 'up' : ''}">${volpts >= 0 ? '+' : '−'}${(Math.abs(volpts) * 100).toFixed(1)}</b>`],
    ['25Δ call IV', pc(c25, 1)], ['25Δ put IV', pc(p25, 1)], ['Risk reversal (call − put)', rr == null ? '—' : `<b class="${rr < 0 ? 'down' : 'up'}">${rr >= 0 ? '+' : '−'}${(Math.abs(rr) * 100).toFixed(1)} pts</b>`],
    ['Butterfly (wings − ATM)', bf == null ? '—' : `${bf >= 0 ? '+' : '−'}${(Math.abs(bf) * 100).toFixed(1)} pts`],
    ['Implied move / day', `±${f2(dm)} (${pc(dm / d.spot, 2)})`], ['Implied move to expiry', `±${f2(d.exp_move)} (${pc(d.exp_move / d.spot, 2)})`],
    [d.iv_index ? d.iv_index.name + ' percentile 1y' : 'RV percentile 1y', pc(d.iv_index ? d.iv_index.pct : d.rv_pct, 0)],
  ];
  const sp = H.length > 2 ? (() => { const lo = Math.min(...H.map(x => x.iv)), hi = Math.max(...H.map(x => x.iv)), w = 110, h = 18, r = (hi - lo) || 1e-6;
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="vertical-align:middle"><polyline fill="none" stroke="#f59e0b" stroke-width="1.5" points="${H.map((x, i) => `${(i / (H.length - 1) * w).toFixed(1)},${(h - 2 - (x.iv - lo) / r * (h - 4)).toFixed(1)}`).join(' ')}"/></svg>`; })() : '';
  el.innerHTML = `<div class="ivx-h">IV DETAIL <span class="dim small">updates by itself ${sp}</span></div><div class="kv inline wide">` + rows.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('') + '</div><div id="ch-term" class="dim small">term structure: loading…</div>';
  // term structure: ATM IV of every expiry (cached 2 min)
  const paint = tm => { const e = $('#ch-term'); if (!e || !tm || !tm.length) return; const slope = tm.length > 1 ? tm.at(-1).atm_iv - tm[0].atm_iv : 0;
    e.innerHTML = '<b>Term structure (ATM IV by expiry):</b> ' + tm.slice(0, 10).map(x => `<span class="tag ${x.expiry === d.expiry ? 'a' : ''}">${x.expiry.slice(5)} ${(x.atm_iv * 100).toFixed(1)}%</span>`).join(' ') + ` &nbsp; ${tm.length > 1 && slope < 0 ? '<span class="tag r">INVERTED: near-term fear</span>' : '<span class="tag g">normal (upward)</span>'}`; };
  if (CH.term.sym === d.underlying && Date.now() - CH.term.t < 120000) paint(CH.term.d);
  else api('surface?s=' + encodeURIComponent(d.underlying)).then(s => { CH.term = { t: Date.now(), sym: d.underlying, d: s.term }; paint(s.term); }).catch(() => { const e = $('#ch-term'); if (e) e.textContent = ''; });
}
function chTable() {
  const d = CH.d, c = d.calls, p = d.puts, cols = [['oi', 0], ['iv', 'p'], ['delta', 3], ['gamma', 4], ['theta', 3], ['vega', 3], ['mid', 2]];
  const cell = (o, k, dd, i, side) => `<td class="${side}" data-side="${side === 'c' ? 'call' : 'put'}" data-i="${i}">${dd === 'p' ? pc(o[k][i]) : f2(o[k][i], dd)}</td>`;
  const head = '<tr><th colspan="7">CALLS</th><th></th><th colspan="7">PUTS</th></tr><tr>' + cols.map(([k]) => `<th>${k === 'oi' ? 'OI' : k === 'iv' ? 'IV' : k}</th>`).join('') + '<th>STRIKE</th>' + [...cols].reverse().map(([k]) => `<th>${k === 'oi' ? 'OI' : k === 'iv' ? 'IV' : k}</th>`).join('') + '</tr>';
  $('#ch-table').innerHTML = head + d.strikes.map((K, i) => `<tr class="${K < d.spot ? 'itm-c' : 'itm-p'} ${K === d.atm_strike ? 'atm' : ''}">` +
    cols.map(([k, dd]) => cell(c, k, dd, i, 'c')).join('') + `<td class="k">${f2(K)}</td>` + [...cols].reverse().map(([k, dd]) => cell(p, k, dd, i, 'p')).join('') + '</tr>').join('');
  $$('#ch-table td[data-i]').forEach(td => td.onclick = () => { CH.side = td.dataset.side; CH.i = +td.dataset.i; chMark(); chReading(); });
  chMark(); const r = $('#ch-table tr.atm'), wrap = $('.chain-wrap'); if (r && !CH.silent) wrap.scrollTop = Math.max(0, r.offsetTop - wrap.clientHeight / 2);
}
function chMark() { $$('#ch-table td.sel').forEach(t => t.classList.remove('sel')); $$(`#ch-table td[data-i="${CH.i}"][data-side="${CH.side}"]`).forEach(t => t.classList.add('sel')); }
function chCharts() {
  const d = CH.d, lab = d.strikes.map(k => fmt(k, 0));
  QT.lines($('#c-ch-smile'), { x: lab, series: [
    { name: 'call IV', data: d.calls.iv.map(v => v == null ? null : v * 100), color: '#22c55e' },
    { name: 'put IV', data: d.puts.iv.map(v => v == null ? null : v * 100), color: '#ef4444' },
    { name: 'RV20', data: d.strikes.map(() => d.rv20 * 100), color: '#94a3b8', dash: [4, 3] }] },
    { title: `IV smile ${d.expiry} (spot ${fmt(d.spot)}) vs realized vol`, yfmt: v => v.toFixed(0) + '%', xlen: 6 });
  QT.bars($('#c-ch-gex'), { labels: lab, series: [{ name: 'GEX', data: d.gex.map(v => (v || 0) / 1e6), color: '#22c55e', colors: d.gex.map(v => v >= 0 ? '#22c55e' : '#ef4444') }] },
    { title: 'Dealer gamma exposure by strike ($M per 1% move)', yfmt: v => v.toFixed(1), rotate: true });
}
function chReading() {
  const d = CH.d, side = CH.side, i = CH.i, o = side === 'call' ? d.calls : d.puts, K = d.strikes[i], g = k => o[k][i];
  const iv = g('iv'), mid = g('mid'), S0 = d.spot;
  const head = `<div class="ph">${d.underlying} ${d.expiry} · <b class="amber">${f2(K)} ${side.toUpperCase()}</b> · mid $${f2(mid)} ($${f2(mid * 100, 0)} per contract)</div>`;
  if (iv == null || !isFinite(iv)) { $('#ch-read').innerHTML = head + '<p class="dim">No valid quote for this contract (no bid/ask). Pick another strike.</p>'; return; }
  const delta = g('delta'), gamma = g('gamma'), theta = g('theta'), vega = g('vega'), rho = g('rho'), pitm = g('pitm');
  const be = side === 'call' ? K + mid : K - mid, dayMove = S0 * (d.atm_iv || iv) / Math.sqrt(252), thetaMove = Math.sqrt(2 * Math.abs(theta) / gamma);
  const rich = d.iv_rv > 1.15, cheap = d.iv_rv < 0.9;
  const T = (t, c) => `<span class="tag ${c}">${t}</span>`;
  let h = head;
  h += `<h4>Δ Delta ${f2(delta, 3)}</h4><p>Moves ≈ $${f2(Math.abs(delta))} for each $1 in ${d.underlying}, like ${side === 'call' ? 'owning' : 'being short'} ${Math.abs(delta * 100).toFixed(0)} shares per contract. Market-implied chance of finishing in the money: <b>${pc(pitm, 0)}</b>.</p>`;
  h += `<h4>Γ Gamma ${f2(gamma, 4)}</h4><p>Delta changes by ${f2(gamma, 4)} per $1. A 1% move (${f2(S0 * .01)}) shifts delta by <b>${f2(gamma * S0 * .01, 3)}</b>. ${gamma * S0 * .01 > .05 ? 'High: the position changes fast (near the money or close to expiry).' : 'Moderate: delta is fairly stable.'}</p>`;
  h += `<h4>Θ Theta ${f2(theta, 3)}/day</h4><p>Loses <b>$${f2(Math.abs(theta * 100), 0)}/day per contract</b> if nothing moves. The holder needs a daily move of about ±${f2(thetaMove)} (${pc(thetaMove / S0, 2)}) for gamma gains to cover theta. The typical daily move implied by IV is ±${f2(dayMove)} (${pc(dayMove / S0, 2)}).</p>`;
  h += `<h4>Vega ${f2(vega, 3)}</h4><p>Each +1 vol point adds $${f2(vega * 100, 0)} per contract. This option's IV is <b>${pc(iv)}</b>; ${d.underlying} realized vol over 20d is ${pc(d.rv20)} → IV/RV ${f2(d.iv_rv)}.</p>`;
  h += `<h4>ρ Rho ${f2(rho, 3)}</h4><p>+1% interest rates changes the price by $${f2(rho * 100, 0)} per contract. ${d.days < 60 ? 'Small for short-dated options.' : 'Matters more for longer-dated options.'}</p>`;
  h += `<h4>Buyer vs seller at this price</h4>`;
  h += `<p>${T('BUYER', 'g')} pays $${f2(mid * 100, 0)} (max loss). Breakeven at expiry ${f2(be)} (${pc(be / S0 - 1, 2)} from spot). Wins if ${d.underlying} moves more than the IV of ${pc(iv)} implies.</p>`;
  h += `<p>${T('SELLER', 'r')} collects $${f2(mid * 100, 0)}. Keeps it all if ${d.underlying} ends ${side === 'call' ? 'below' : 'above'} ${f2(K)}; loses past ${f2(be)}. Risk is ${side === 'call' ? 'unlimited' : 'large'} unless hedged or spread.</p>`;
  h += `<h4>What the volatility says</h4>`;
  h += `<p>${rich ? T('OPTIONS RICH', 'r') + `IV is ${f2(d.iv_rv)}× recent realized vol. Buyers need a bigger move than recent history; sellers are paid a premium (the variance risk premium) in exchange for tail risk.`
      : cheap ? T('OPTIONS CHEAP', 'g') + `IV is below recent realized vol (${f2(d.iv_rv)}×). Option buyers pay less than recent movement would suggest; sellers get less compensation.`
      : T('FAIR', 'a') + `IV is close to realized vol (${f2(d.iv_rv)}×): no strong edge either way from the vol level.`}</p>`;
  if (d.skew25 != null) h += `<p>${d.skew25 > .04 ? T('STEEP PUT SKEW', 'r') + 'The market pays up for crash protection: downside puts are expensive relative to calls.' : d.skew25 < 0 ? T('CALL SKEW', 'g') + 'Calls are priced above puts: upside chasing.' : T('NORMAL SKEW', 'a') + 'Usual mild premium on puts.'} (25Δ put − call = ${pc(d.skew25)})</p>`;
  h += `<p>${d.gex_total < 0 ? T('NEG GAMMA', 'r') + 'Estimated dealers short gamma: their hedging tends to <b>amplify</b> moves. Expect wider swings.' : T('POS GAMMA', 'g') + 'Estimated dealers long gamma: their hedging tends to <b>dampen</b> moves (mean reversion toward big strikes).'}</p>`;
  if (d.iv_index) h += `<p>${d.iv_index.name} at ${f2(d.iv_index.last)} is at the ${pc(d.iv_index.pct, 0)} percentile of its past year: implied vol is ${d.iv_index.pct > .7 ? 'high' : d.iv_index.pct < .3 ? 'low' : 'mid-range'} historically.</p>`;
  h += `<p>The market prices ±${f2(d.exp_move)} (${pc(d.exp_move / S0)}) by ${d.expiry}; the ATM straddle costs ${f2(d.straddle)}. Max pain ${f2(d.max_pain)} vs spot ${f2(S0)}.</p>`;
  h += `<p class="dim small">This reads the numbers; it is not a buy or sell recommendation. Yahoo option quotes are delayed, and outside US hours mids can be stale. GEX assumes dealers are long calls and short puts.</p>`;
  $('#ch-read').innerHTML = h;
}

// ================================================================ QUANT ANALYSIS
async function qaTab() {
  $('#tab-note').textContent = 'running diagnostics: Hurst, variance ratio, GARCH, hidden Markov regimes…';
  const d = await api('quant?s=' + encodeURIComponent(S.sym));
  const H = d.hurst, ac = d.acf, g = d.garch, hm = d.hmm, ds = d.dist, T = (t, c) => `<span class="tag ${c}">${t}</span>`;
  const hLab = H > .55 ? 'trending' : H < .45 ? 'mean-reverting' : 'close to a random walk';
  QT.lines($('#c-qa-hurst'), { x: d.hurst_roll.dates, series: [{ name: 'rolling Hurst (1y window)', data: d.hurst_roll.h, color: '#f59e0b', width: 1.8 }, { name: '0.5 = random walk', data: d.hurst_roll.h.map(() => .5), color: '#64748b', dash: [4, 3] }] },
    { title: `Hurst exponent ${H.toFixed(2)}: ${hLab}`, yfmt: v => v.toFixed(2), xlen: 7 });
  QT.bars($('#c-qa-acf'), { labels: ac.lag.map(String), series: [{ name: 'returns', data: ac.r, color: '#3b82f6' }, { name: '|returns| (volatility clustering)', data: ac.abs, color: '#f59e0b' }] },
    { title: `Autocorrelation by lag (days) · Ljung-Box p = ${ac.ljung_box_p.toFixed(3)}`, hlines: [{ v: ac.band, color: '#64748b', label: '95%' }, { v: -ac.band, color: '#64748b', label: '' }], yfmt: v => v.toFixed(2) });
  const fx = g.forecast.map((_, i) => 'f+' + (i + 1)), nul = a => a.map(() => null);
  QT.lines($('#c-qa-garch'), { x: [...g.dates, ...fx], series: [
    { name: 'GARCH conditional vol', data: [...g.cond.map(v => v * 100), ...nul(fx)], color: '#ef4444', width: 1.6 },
    { name: 'realized vol 20d', data: [...g.rv20.map(v => v == null ? null : v * 100), ...nul(fx)], color: '#64748b' },
    { name: '22-day forecast', data: [...nul(g.dates), ...g.forecast.map(v => v * 100)], color: '#f59e0b', width: 2.2, dash: [4, 2] }] },
    { title: `GARCH(1,1) volatility (annualized %) · now ${pc(g.vol_now)} · long-run ${pc(g.long_run_vol)}`, yfmt: v => v.toFixed(0) + '%', xlen: 7 });
  QT.lines($('#c-qa-hmm'), { x: hm.dates, series: [
    { name: 'P(high-vol regime) %', data: hm.p_high.map(v => v * 100), color: '#ef4444', fill: 'rgba(239,68,68,.15)', width: 1.4 },
    { name: 'realized vol 20d %', data: hm.rv20.map(v => v == null ? null : v * 100), color: '#94a3b8' }] },
    { title: `Hidden Markov model: regime probability · now ${pc(hm.p_now, 0)} high-vol`, yfmt: v => v.toFixed(0), xlen: 7 });
  QT.bars($('#c-qa-dow'), { labels: d.dow.labels, series: [{ name: 'avg daily return (bps)', data: d.dow.mean_bps, color: '#3b82f6', colors: d.dow.mean_bps.map(v => v >= 0 ? '#22c55e' : '#ef4444') }] },
    { title: 'Day-of-week effect: average return (bps)', yfmt: v => v.toFixed(0) });
  if (d.hour) QT.bars($('#c-qa-hour'), { labels: d.hour.labels, series: [{ name: 'avg absolute move (bps)', data: d.hour.absmove_bps, color: '#f59e0b' }] },
    { title: 'When it moves: avg absolute 1h move by hour (New York time)', yfmt: v => v.toFixed(0), rotate: true });
  { const v = d.vol_ann, cu = v.current, fm = x => (x * 100).toFixed(1) + '%';
    QT.lines($('#c-qa-vol'), { x: v.dates, series: [{ name: '21-day', data: v.v21.map(x => x == null ? null : x * 100), color: '#f59e0b', width: 1.6 }, { name: '63-day', data: v.v63.map(x => x == null ? null : x * 100), color: '#06b6d4', width: 1.6 }, { name: '252-day', data: v.v252.map(x => x == null ? null : x * 100), color: '#a3e635', width: 1.8 }, { name: 'full-sample', data: v.dates.map(() => v.full * 100), color: '#64748b', dash: [5, 3] }] },
      { title: `Annualized volatility · now (21d) ${fm(cu.v21)} · full sample ${fm(v.full)}`, yfmt: x => x.toFixed(0) + '%', xlen: 7 });
    $('#qa-vol-card').innerHTML = `<div class="ph">Annualized volatility</div><p style="font-size:26px;margin:4px 0"><b class="amber">${fm(v.full)}</b> <span class="dim small">σ<sub>daily</sub> × √252</span></p>
      <table class="vr"><tr><th>window</th><th>annualized</th></tr>${Object.entries(cu).map(([k, x]) => `<tr><td>${k.slice(1)} days</td><td class="${x > v.full * 1.2 ? 'down' : x < v.full * .8 ? 'up' : ''}">${fm(x)}</td></tr>`).join('')}</table>
      <p class="dim">21-day vol is in the <b>${v.pctile_21 == null ? '—' : (v.pctile_21 * 100).toFixed(0) + '%'}</b> percentile of its history (min ${fm(v.min21)}, median ${fm(v.median21)}, max ${fm(v.max21)}).</p>
      <p class="dim">1σ expected move: ${Object.entries(v.exp_move).map(([k, x]) => `${k} ±${fm(x)}`).join(' · ')}</p>`; }
  // ---- reading
  const sigVR = d.vr.filter(v => v.p < .05), mr = sigVR.filter(v => v.vr < 1).length, mo = sigVR.filter(v => v.vr > 1).length;
  const best = (lab, arr) => { let bi = 0, wi = 0; arr.forEach((v, i) => { if (v > arr[bi]) bi = i; if (v < arr[wi]) wi = i; }); return [lab[bi], arr[bi], lab[wi], arr[wi]]; };
  const [bd, bdv, wd, wdv] = best(d.dow.labels, d.dow.mean_bps), [bm, bmv, wm, wmv] = best(d.month.labels, d.month.mean_bps);
  const fat = ds.tail3 / ds.tail3_normal;
  let h = `<div class="ph">${d.symbol} · daily ${d.from} → ${d.to} · ${d.n} returns</div>`;
  h += `<h4>Trend or mean reversion?</h4><p>${H > .55 ? T('TRENDING', 'g') : H < .45 ? T('MEAN-REVERTING', 'a') : T('RANDOM WALK', 'r')} Hurst ${H.toFixed(2)}. ${H > .55 ? 'Moves tend to continue: trend-following rules fit better.' : H < .45 ? 'Moves tend to reverse: fade-the-extreme rules fit better.' : 'Little persistence either way: simple rules have no obvious edge.'}</p>`;
  h += `<table class="vr"><tr><th>horizon</th><th>variance ratio</th><th>p-value</th><th></th></tr>${d.vr.map(v => `<tr><td>${v.q}d</td><td>${v.vr.toFixed(3)}</td><td class="${v.p < .05 ? 'amber' : 'dim'}">${v.p.toFixed(3)}</td><td>${v.p < .05 ? (v.vr < 1 ? 'reversion' : 'momentum') : 'n.s.'}</td></tr>`).join('')}</table>`;
  h += `<p class="dim">VR < 1 = mean reversion, > 1 = momentum, only meaningful if p < 0.05 (${sigVR.length ? `${mr} reversion, ${mo} momentum signals` : 'none significant here'}).</p>`;
  h += `<h4>Autocorrelation</h4><p>Lag-1 return autocorrelation ${ac.r[0].toFixed(3)} (band ±${ac.band.toFixed(3)}). ${Math.abs(ac.r[0]) > ac.band ? (ac.r[0] < 0 ? 'Significant: up days tend to be followed by down days.' : 'Significant: up days tend to be followed by up days.') : 'Not significant: yesterday says little about today.'} Absolute returns autocorrelate ${ac.abs[0].toFixed(2)} → ${ac.abs[0] > .1 ? '<b>volatility clusters</b> (calm follows calm, storms follow storms).' : 'weak volatility clustering.'}</p>`;
  h += `<h4>Volatility (GARCH)</h4><p>${g.vol_now > g.long_run_vol * 1.15 ? T('VOL ABOVE NORMAL', 'r') : g.vol_now < g.long_run_vol * .85 ? T('VOL BELOW NORMAL', 'g') : T('VOL NORMAL', 'a')} now ${pc(g.vol_now)} vs long-run ${pc(g.long_run_vol)}. Persistence α+β = ${g.persistence.toFixed(3)}, shocks halve in ~${g.half_life ? g.half_life.toFixed(0) : '∞'} days. Forecast in 22 days: ${pc(g.forecast.at(-1))}.</p>`;
  h += `<h4>Regime (hidden Markov model)</h4><p>${hm.p_now > .5 ? T('HIGH-VOL REGIME', 'r') : T('CALM REGIME', 'g')} probability of high-vol ${pc(hm.p_now, 0)}. Calm: vol ${pc(hm.vol[0], 0)}, lasts ~${hm.duration[0].toFixed(0)} days. Stress: vol ${pc(hm.vol[1], 0)}, lasts ~${hm.duration[1].toFixed(0)} days (${pc(hm.share_high, 0)} of the time).</p>`;
  h += `<h4>Tails</h4><p>Skew ${ds.skew.toFixed(2)} ${ds.skew < -.3 ? '(crashes bigger than rallies)' : ''}, excess kurtosis ${ds.kurt.toFixed(1)}. Moves beyond 3σ happen on ${pc(ds.tail3, 2)} of days, <b>${fat.toFixed(1)}×</b> what a normal distribution predicts: size positions for fat tails.</p>`;
  if (d.ou_half_life) h += `<p>Deviations from the 50-day average close half the gap in ~${d.ou_half_life.toFixed(0)} days (OU half-life).</p>`;
  h += `<h4>Seasonality</h4><p>Best weekday ${bd} (${bdv.toFixed(1)} bps), worst ${wd} (${wdv.toFixed(1)} bps). Best month ${bm} (${bmv.toFixed(0)} bps/day), worst ${wm} (${wmv.toFixed(0)}).${d.hour ? ` Most active hour (NY): ${best(d.hour.labels, d.hour.absmove_bps)[0]}.` : ''} Calendar effects are small and often noise: check the t-stats before trusting them.</p>`;
  h += `<h4>Strategies to test in STRATEGY</h4><p>${H > .55 || mo > mr ? 'Trend: Donchian 55/20, Kalman trend, MA 50/200, Dual momentum.' : H < .45 || mr > mo ? 'Mean reversion: RSI(2) pullback, Bollinger reversion, Mean reversion z20.' : 'No strong structure: compare Vol-targeted hold and Low-vol regime against Buy & hold.'}</p>`;
  h += `<p class="dim small">Statistics describe the past sample. They are not a forecast or a trade recommendation.</p>`;
  $('#qa-read').innerHTML = h;
  $('#tab-note').textContent = `${d.symbol} · quant diagnostics`;
}

// ================================================================ wiring
function toolsInit() {
  rtInit();
  $('#sf-run').onclick = surf3d; $('#sf-mode').onchange = surf3d;
  $('#ch-run').onclick = () => { CH.exp = 0; chainTab(); }; $('#ch-run').style.display = 'none';   // no LOAD button needed: it loads by itself
  { let dt = 0; $('#ch-sym').addEventListener('input', () => { clearTimeout(dt); dt = setTimeout(() => { CH.exp = 0; CH.i = null; chainTab(); }, 700); }); }
  setInterval(() => { if (S.tab === 'chain' && !document.hidden) chainTab(true).catch(() => { }); }, 15000);
  $('#ch-exp').onchange = () => { CH.exp = +$('#ch-exp').value; CH.i = null; chainTab(); };
  $('#ch-sym').addEventListener('keydown', e => { if (e.key === 'Enter') { CH.exp = 0; chainTab(); } });
  // BIG SCREEN: the tools panel takes the whole window (no watchlist, no chart, no side panel). Esc or the same button leaves.
  const theater = on => { const b = document.body; on = on === undefined ? !b.classList.contains('theater') : on; b.classList.toggle('theater', on); b.classList.toggle('maxi', on); b.classList.toggle('wide', on); $('#theater').classList.toggle('on', on); $('#maxi').classList.remove('on'); [60, 250, 600].forEach(t => setTimeout(() => { try { chart(); if (S.tab !== 'news') openTab(S.tab); } catch (e) { } window.dispatchEvent(new Event('resize')); }, t)); };
  $('#theater').onclick = () => theater();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('theater') && !document.querySelector('.qt-full')) theater(false); });
  $('#maxi').onclick = () => { document.body.classList.toggle('maxi'); $('#maxi').classList.toggle('on'); setTimeout(() => { chart(); if (S.tab !== 'news') openTab(S.tab); }, 50); };
  Object.assign(TABS, {
    rt: async () => { if (!RT.ws && !RT.poll) rtConnect(); },
    mc, vwap, var: varTab, port: portTab, sharpe: sharpeTab, ff: ffTab, lat: async () => latTab(), pay: async () => payTab(), gbm: async () => gbmTab(), volr: volrTab,
    surf: surf3d, chain: chainTab, qa: qaTab,
  });
}
