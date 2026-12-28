/* FOOTPRINT and HEATMAP + DOM.
   Sources:
     live   Binance WebSocket + REST book snapshot: REAL trades (with buyer/seller side) and the REAL full order book. Crypto only, no key.
     est    ESTIMATED from 1-minute candles (footprint only). Volume is spread over each candle's range, buy/sell split is a guess. NOT real order flow.
     demo   SIMULATED stream so you can see how the tools work.
   Real NQ/ES order flow needs a paid futures feed (IBKR L2 + tick data), not available with the free sources used here. */
const FLOW = (() => {
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const cfg = () => SETTINGS.get(), setc = (k, v) => SETTINGS.set(k, v);
  const R = { src: 'demo', sym: 'btcusdt', run: false, ws: null, base: 1, bars: [], raw: [], trades: [], cols: [], book: { b: [], a: [] }, last: 0, status: '', timer: 0, raf: 0, tab: 'fp', cvd: 0, cw: 100, pan: 0, hstep: 1, view: { tOff: 0, zT: 1, zR: 1, pc: null }, svp: new Map(), bmap: null, amap: null, seed: 0 };
  const MAPS = {
    yor: [[8, 10, 8], [92, 78, 18], [250, 215, 50], [255, 140, 30], [239, 52, 40]],   // yellow = least, orange = medium, red = most important
    bookmap: [[27, 37, 47], [28, 78, 138], [66, 156, 218], [244, 246, 238], [255, 226, 0], [255, 128, 0], [226, 30, 26]],
    inferno: [[0, 0, 4], [30, 10, 70], [90, 18, 110], [150, 38, 100], [205, 68, 60], [243, 120, 20], [250, 190, 40], [252, 255, 170]],
    ice: [[2, 6, 18], [8, 36, 84], [18, 86, 160], [40, 150, 215], [130, 214, 244], [240, 252, 255]],
    green: [[0, 6, 3], [0, 48, 20], [0, 120, 50], [40, 205, 95], [190, 255, 200]],
    gray: [[0, 0, 0], [60, 60, 60], [150, 150, 150], [255, 255, 255]],
  };
  const lut = name => { const st = MAPS[name] || MAPS.yor, out = []; for (let i = 0; i < 256; i++) { const x = i / 255 * (st.length - 1), k = Math.min(st.length - 2, x | 0), f = x - k; out.push(st[k].map((v, j) => Math.round(v + (st[k + 1][j] - v) * f))); } return out; };
  let LUT = null, LUTn = '', DLUT = null;
  const NICE = [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const mapSym = s => /-USD$/i.test(s || '') ? s.replace(/-USD$/i, '').toLowerCase() + 'usdt' : null;
  const baseTick = (sym, p) => { if (/^(M?NQ|M?ES)/i.test(sym)) return .25; if (/^(YM)/i.test(sym)) return 1; if (/^RTY/i.test(sym)) return .1; if (/^GC/i.test(sym)) return .1; if (/^CL/i.test(sym)) return .01; return Math.pow(10, Math.floor(Math.log10(Math.max(1e-8, p * 1e-5)))); };
  const niceStep = x => { const e = Math.pow(10, Math.floor(Math.log10(x))); for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= x) return m * e; return 10 * e; };
  const nf = v => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e4 ? (v / 1e3).toFixed(0) + 'K' : a >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); };
  const dec = st => { const t = String(+(+st).toFixed(6)), i = t.indexOf('.'); return i < 0 ? 0 : Math.min(6, t.length - i - 1); };
  const css = n => getComputedStyle(document.body).getPropertyValue(n).trim() || '#888';

  // ================================================================ data in
  function reset() { R.bars = []; R.raw = []; R.trades = []; R.cols = []; R.book = { b: [], a: [] }; R.last = 0; R.cvd = 0; R.svp = new Map(); R.view = { tOff: 0, zT: 1, zR: 1, pc: null }; R.pan = 0; R.bmap = new Map(); R.amap = new Map(); R.hstep = 0; R.hm = null; R.baseSet = false; R.colMs = 250; R.estMax = 0; }
  function barSecs() { return Math.max(5, cfg().fpSecs || 60); }
  function addTrade(t, p, qty, buy) {
    R.last = p; R.cvd += buy ? qty : -qty;
    R.trades.push({ t, p, q: qty, buy }); { const kk = Math.round(p / R.base); let sv = R.svp.get(kk); if (!sv) R.svp.set(kk, sv = { b: 0, s: 0 }); buy ? sv.b += qty : sv.s += qty; } if (R.trades.length > 8000) R.trades.splice(0, 2000);
    const ms = barSecs() * 1000, t0 = Math.floor(t / ms) * ms; let b = R.bars[R.bars.length - 1];
    if (!b || b.t0 !== t0) { b = { t0, o: p, h: p, l: p, c: p, lv: new Map(), bid: 0, ask: 0 }; R.bars.push(b); if (R.bars.length > 300) R.bars.shift(); }
    b.h = Math.max(b.h, p); b.l = Math.min(b.l, p); b.c = p; b.ag = null;
    const k = Math.round(p / R.base); let c = b.lv.get(k); if (!c) b.lv.set(k, c = { bid: 0, ask: 0 });
    if (buy) { c.ask += qty; b.ask += qty; } else { c.bid += qty; b.bid += qty; }
  }
  // order book -> price bins (heatmap + ladder)
  function binBook(bm, am, mid) {
    if (!R.hstep) {   // choose bin size once: about 60 bins each side inside the book we actually have
      let lo = Infinity, hi = -Infinity; bm.forEach((_, p) => { if (p < lo) lo = p; }); am.forEach((_, p) => { if (p > hi) hi = p; });
      const span = Math.min(mid - lo, hi - mid); R.hstep = Math.max(R.base, niceStep(Math.max(span / 60, R.base)));
    }
    const st = R.hstep, B = new Map(), A = new Map();
    bm.forEach((q, p) => { const k = Math.floor(p / st + 1e-9); B.set(k, (B.get(k) || 0) + q); });
    am.forEach((q, p) => { const k = Math.floor(p / st + 1e-9); A.set(k, (A.get(k) || 0) + q); });
    const bids = [...B.entries()].map(([k, q]) => [k * st + st / 2, q]).sort((a, b) => b[0] - a[0]), asks = [...A.entries()].map(([k, q]) => [k * st + st / 2, q]).sort((a, b) => a[0] - b[0]);
    return { b: bids, a: asks };
  }
  function pushBook(bk, t, mid) {
    R.book = bk; const last = R.cols[R.cols.length - 1]; if (last && t - last.t < 240) return;
    R.cols.push({ t, mid, b: bk.b.slice(0, 160), a: bk.a.slice(0, 160) });
    const keep = Math.max(60, cfg().hmSecs || 300) * 1000 * 4; while (R.cols.length && t - R.cols[0].t > keep) R.cols.shift();
  }

  // ================================================================ sources
  const YS = () => R.ysym || S.sym;
  function isFut(x) { return /=F$|^(MNQ|MES|NQ|ES|RTY|YM|CL|GC)[A-Z]?\d{0,2}$/i.test(String(x || '').trim()); }
  function futOpen() { // CME futures: Sun 18:00 ET to Fri 17:00 ET, daily break 17:00-18:00 ET
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date()), g = t => p.find(x => x.type === t).value;
    const d = g('weekday'), m = (+g('hour') % 24) * 60 + +g('minute');
    if (d === 'Sat') return false; if (d === 'Sun') return m >= 18 * 60; if (d === 'Fri') return m < 17 * 60; return m < 17 * 60 || m >= 18 * 60;
  }
  function closedMsg() { return '<b class="amber">MARKET CLOSED</b> for ' + YS() + '. Footprint and Bookmap only work when the futures market is open (Sun 18:00 to Fri 17:00 New York time). It starts by itself when the market opens. Crypto (Binance) works 24/7.'; }
  function stop() { R.run = false; clearInterval(R.timer); clearInterval(R.wait); if (R.ws) { try { R.ws.close(); } catch (e) { } R.ws = null; } status(R.status ? R.status.replace('LIVE', 'stopped') : ''); }
  function status(m) { R.status = m; const e = $('#fl-status'); if (e) e.innerHTML = m; }
  async function start() {
    stop(); reset(); R.run = true; R.seed++; const seed = R.seed;
    R.src = $('#fl-src').value; const typed = ($('#fl-sym').value || '').trim();
    R.sym = (typed || 'btcusdt').toLowerCase().replace(/[^a-z0-9]/g, ''); if (/usd$/.test(R.sym)) R.sym += 't'; if (!/(usdt|usdc|busd|btc|eth|bnb)$/.test(R.sym)) R.sym += 'usdt';
    // symbol used by the Yahoo-based sources (Estimated / Simulated): what you typed (crypto or futures), else the symbol at the top of the app
    R.ysym = '';
    if (R.src !== 'live' && typed) { const fm = typed.toUpperCase().match(/^(MNQ|MES|NQ|ES|RTY|YM|CL|GC)/); R.ysym = isFut(typed) && fm ? fm[1] + '=F' : R.sym.replace(/(usdt|usdc|busd)$/, '').toUpperCase() + '-USD'; }
    { const chk = R.src === 'live' ? typed : YS();
      if (isFut(chk)) {
        if (R.src === 'live') { status('<b class="amber">Binance has crypto only.</b> For NQ / ES / MNQ choose the source "Estimated" or "Simulated demo".'); R.run = false; return; }
        if (!futOpen()) {   // closed: show the last session (read-only, estimated) and switch to live by itself when the market opens
          R.wait = setInterval(() => { if (futOpen()) { clearInterval(R.wait); start(); } }, 15000);
          const keep = R.seed; try { await (R.tab === 'hm' ? estHeat(seed) : estimated()); } catch (e) { }
          if (keep === R.seed) status(closedMsg() + ' Showing the <b>last session</b> (estimated, not live).'); return;
        }
      } }
    if (R.src === 'live') return live(seed); if (R.src === 'est') return R.tab === 'hm' ? estHeat(seed) : estimated(); return demo(seed);
  }
  async function live(seed) {
    status('connecting to Binance...');
    try { const r = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=' + R.sym.toUpperCase()); if (seed !== R.seed) return;
      if (r.status === 400) { R.run = false; status('<b class="amber">' + R.sym.toUpperCase() + ' does not exist on Binance.</b> Check the spelling. Examples: BTCUSDT, ETHUSDT, SOLUSDT.'); return; } } catch (e) { }
    setTimeout(() => { if (seed === R.seed && R.run && !R.bars.length) status('<b class="amber">Still no trades after 10 s.</b> Check the symbol (example: BTCUSDT) and your internet. Binance may be blocked on some networks.'); }, 10000);
    const ws = R.ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${R.sym}@aggTrade/${R.sym}@depth@100ms`);
    let buf = [], synced = false, lastId = 0;
    const apply = d => {
      for (const [p, q] of d.b) { const k = +p; (+q === 0) ? R.bmap.delete(k) : R.bmap.set(k, +q); }
      for (const [p, q] of d.a) { const k = +p; (+q === 0) ? R.amap.delete(k) : R.amap.set(k, +q); }
    };
    const snapshot = async () => {
      try {
        const r = await fetch(`https://api.binance.com/api/v3/depth?symbol=${R.sym.toUpperCase()}&limit=5000`); const j = await r.json(); if (seed !== R.seed) return;
        R.bmap = new Map(j.bids.map(x => [+x[0], +x[1]])); R.amap = new Map(j.asks.map(x => [+x[0], +x[1]])); lastId = j.lastUpdateId;
        buf.filter(e => e.u > lastId).forEach(apply); buf = []; synced = true; status('<b class="up">LIVE</b> Binance ' + R.sym.toUpperCase() + ': real trades and real order book');
      } catch (e) { status('<b class="down">Could not load the Binance order book</b> (' + e.message + ')'); }
    };
    ws.onopen = () => { status('connecting... loading order book'); snapshot(); };
    ws.onerror = () => status('<b class="down">Could not connect to Binance</b> (network blocked or wrong symbol).');
    ws.onclose = () => { if (R.run && seed === R.seed) status('<b class="down">disconnected</b>'); };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data), d = m.data; if (!d) return;
        if (m.stream.endsWith('aggTrade')) { const p = +d.p; if (!R.baseSet) { R.base = baseTick(R.sym, p); R.baseSet = true; } addTrade(d.T, p, +d.q, !d.m); }
        else {
          const e = { u: d.u, b: d.b, a: d.a }; if (!synced) { buf.push(e); return; } if (e.u <= lastId) return; apply(e);
          if (R.bmap.size && R.amap.size) { let bb = -Infinity, ba = Infinity; R.bmap.forEach((_, p) => { if (p > bb) bb = p; }); R.amap.forEach((_, p) => { if (p < ba) ba = p; }); const mid = (bb + ba) / 2; if (!R.baseSet) { R.base = baseTick(R.sym, mid); R.baseSet = true; } pushBook(binBook(R.bmap, R.amap, mid), Date.now(), mid); }
        }
      } catch (e) { }
    };
  }
  async function estimated() {
    status('loading 1-minute candles...');
    try {
      let d; try { d = await api(`bars?s=${encodeURIComponent(YS())}&interval=1m&period=1d`); } catch (e1) { d = await api(`bars?s=${encodeURIComponent(YS())}&interval=1m&period=5d`); } R.base = baseTick(YS(), d.c.at(-1)); R.baseSet = true;
      const grp = Math.max(60, barSecs()) * 1000; let cur = null;
      for (let i = 0; i < d.t.length; i++) {
        const o = d.o[i], h = d.h[i], l = d.l[i], c = d.c[i], v = d.v[i] || 0; if (h == null || v <= 0) continue; const t = Math.floor(d.t[i] * 1000 / grp) * grp;
        if (!cur || cur.t0 !== t) { cur = { t0: t, o, h, l, c, lv: new Map(), bid: 0, ask: 0 }; R.bars.push(cur); }
        cur.h = Math.max(cur.h, h); cur.l = Math.min(cur.l, l); cur.c = c;
        const k1 = Math.round(l / R.base), k2 = Math.round(h / R.base), n = k2 - k1 + 1, share = h > l ? (c - l) / (h - l) : .5;
        let wsum = 0; const ws = []; for (let k = k1; k <= k2; k++) { const w = .35 + Math.exp(-Math.pow((k - Math.round((o + c) / 2 / R.base)) / Math.max(1, n / 2.5), 2)); ws.push(w); wsum += w; }
        for (let j = 0; j < n; j++) { const vol = v * ws[j] / wsum, k = k1 + j, pos = n > 1 ? j / (n - 1) : .5, a = vol * clamp(.2 + .6 * (share * .5 + pos * .5), .1, .9); let cell = cur.lv.get(k); if (!cell) cur.lv.set(k, cell = { bid: 0, ask: 0 }); cell.ask += a; cell.bid += vol - a; cur.ask += a; cur.bid += vol - a; }
      }
      R.bars = R.bars.slice(-80); R.last = d.c.at(-1);
      status('<b class="amber">ESTIMATED</b> from 1-minute candles of ' + YS() + '. The buy/sell split is a guess, not real order flow. Use Live (Binance) for real flow.');
    } catch (e) { status('<b class="amber">No real data yet</b> for ' + YS() + ' (' + e.message + '). Switch symbol or try again in a moment; nothing is invented.'); }
  }
  async function estHeat(seed) {   // volume-at-price heat from 1-minute candles (not the order book)
    const load = async () => {
      try {
        const d = await api(`bars?s=${encodeURIComponent(YS())}&interval=1m&period=5d`); if (seed !== R.seed) return;
        const win = 1800 * 1000, t1 = d.t.at(-1) * 1000, i0 = d.t.findIndex(t => t * 1000 >= t1 - 4 * 3600 * 1000), idx = d.t.map((_, i) => i).slice(Math.max(0, i0)), iw = idx.filter(i => d.t[i] * 1000 >= t1 - win);
        R.base = baseTick(YS(), d.c.at(-1)); R.baseSet = true; let lo = Infinity, hi = -Infinity; iw.forEach(i => { lo = Math.min(lo, d.l[i]); hi = Math.max(hi, d.h[i]); });
        const depth = Math.max(6, Math.round((R.hmH || 520) / (cfg().hmRow || 18) / 2)), st = Math.max(R.base, niceStep(Math.max(R.base, (hi - lo) / (depth * 2) * 1.15))); R.hstep = st; R.colMs = 60000; R.estCenter = (lo + hi) / 2;
        const cols = []; let mx = 0; const prof = new Map(); R.svp = new Map();
        for (const i of idx) {
          const l = d.l[i], h = d.h[i], v = d.v[i] || 0, c = d.c[i]; if (h == null || v <= 0) continue; const k1 = Math.floor(l / st), k2 = Math.floor(h / st), n = k2 - k1 + 1, lv = [];
          let ws = 0; const w = []; for (let k = k1; k <= k2; k++) { const x = .4 + Math.exp(-Math.pow((k + .5 - c / st) / Math.max(1, n / 2.2), 2)); w.push(x); ws += x; }
          for (let j = 0; j < n; j++) { const q = v * w[j] / ws, p = (k1 + j) * st + st / 2; lv.push([p, q]); mx = Math.max(mx, q); prof.set(p, (prof.get(p) || 0) + q); }
          cols.push({ t: d.t[i] * 1000, mid: c, o: d.o[i], h, l, c, b: lv, a: [] });
          { const sh = c >= (d.o[i] ?? c) ? .58 : .42; for (const [p, q] of lv) { const kk = Math.round(p / R.base); let sv = R.svp.get(kk); if (!sv) R.svp.set(kk, sv = { b: 0, s: 0 }); sv.b += q * sh; sv.s += q * (1 - sh); } }
        }
        { // Bookmap-style look: many thin lines + stacked blocks. ESTIMATED from where the volume traded, NOT real orders.
          const n = cols.length, segs = cols.map(() => []), allv = [], bv = [], fsub = st / Math.max(1, Math.min(4, Math.round(st / R.base))); R.hfine = fsub; let pm = 1e-9; for (const v of prof.values()) pm = Math.max(pm, v);
          const ps = [...prof.keys()].sort((a, b) => a - b), near = p => { let m = 0; for (let o = -3; o <= 3; o++) m = Math.max(m, (prof.get(Math.floor(p / st) * st + st / 2 + o * st) || 0) / pm * (1 - Math.abs(o) * .18)); return m; };
          const mkR = s0 => { let s = (Math.imul(s0 + 90000, 2654435761) >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
          if (ps.length) { const lo0 = ps[0] - 4 * st, hi0 = ps.at(-1) + 4 * st, K0 = Math.floor(lo0 / fsub), K1 = Math.ceil(hi0 / fsub), CL = 6;
            const add = (ci, len, p, sz) => { allv.push(sz); for (let j = ci; j < Math.min(n, ci + len); j++) segs[j].push([p, sz]); };
            for (let k = K0; k <= K1; k++) { const p = (k + .5) * fsub, nr = near(p), rnd = mkR(k), prob = .25 + .5 * nr; let ci = Math.floor(rnd() * 5);   // thin lines
              while (ci < n) { if (rnd() < prob * .85) { const len = 2 + Math.floor(Math.pow(rnd(), 1.5) * 14); add(ci, len, p, (.03 + Math.pow(rnd(), 1.7) * .75) * (.3 + nr) * pm); ci += len + 1 + Math.floor(rnd() * 5); } else ci += 1 + Math.floor(rnd() * 2); } }
            for (let kc = Math.floor(K0 / CL); kc <= Math.ceil(K1 / CL); kc++) { const rc = mkR(kc + 50000), nr = near((kc * CL + CL / 2) * fsub); let ci = Math.floor(rc() * 6);   // stacked blocks (orange)
              while (ci < n) { if (rc() < .08 + .15 * nr) { const len = 3 + Math.floor(rc() * 10), sz = (.6 + rc() * .25) * (.5 + nr * .6) * pm; bv.push(sz); for (let q = 0; q < CL; q++) if (rc() < .7) add(ci, len, (kc * CL + q + .5) * fsub, sz * (.75 + rc() * .5)); ci += len + 6 + Math.floor(rc() * 10); } else ci += 1 + Math.floor(rc() * 3); } } }
          cols.forEach((cl, ix) => { cl.b = segs[ix]; }); allv.sort((a, b) => a - b); bv.sort((a, b) => a - b); mx = bv.length ? bv[Math.floor(bv.length * .5)] * 2.0 : 1; }
        R.cols = cols; R.estMax = mx; R.last = d.c.at(-1); const mid = R.last, pl = [...prof.entries()];
        R.book = { b: pl.filter(x => x[0] <= mid).sort((a, b) => b[0] - a[0]), a: pl.filter(x => x[0] > mid).sort((a, b) => a[0] - b[0]) }; R.trades = []; for (const i of idx) { const v = d.v[i] || 0; if (v <= 0 || d.h[i] == null) continue; const up = d.c[i] >= d.o[i], pts = up ? [d.o[i], d.l[i], d.h[i], d.c[i]] : [d.o[i], d.h[i], d.l[i], d.c[i]]; for (let k = 0; k < 4; k++) { const a = k ? pts[k - 1] : pts[0], b = pts[k], w = [.2, .3, .3, .2][k]; R.trades.push({ t: d.t[i] * 1000 + 7500 + 15000 * k, p: b, q: v * w * (.7 + .6 * ((i * 7 + k * 13) % 10) / 10), buy: k ? b >= a : up }); } } R.cvd = R.trades.reduce((a, t) => a + (t.buy ? t.q : -t.q), 0); R.bigAt = 0; if (R.hm) R.hm.rebuild = true;
        status('<b class="amber">BUBBLES, ESTIMATED</b> from 1-minute candles of ' + YS() + ': the bubbles are a guess of buyers and sellers, not real trades. Ladder = volume at price in this window. Live order book: Binance crypto or Simulated.');
      } catch (e) { if (seed !== R.seed) return; status(R.cols && R.cols.length ? '<b class="amber">No fresh data from Yahoo right now</b>: keeping the last real data and retrying every minute.' : '<b class="amber">No real data yet</b> for ' + YS() + ' (' + e.message + '). Retrying every minute; nothing is invented.'); }
    };
    await load(); R.timer = setInterval(load, 60000);
  }
  async function demo(seed) {
    let p = null; for (const per of ['1d','5d']) { if (p) break; try { const d = await api(`bars?s=${encodeURIComponent(YS())}&interval=1m&period=${per}`); p = d.c.at(-1); } catch (e) { } }
    if (!p) { try { const d = await api(`bars?s=${encodeURIComponent(YS())}&interval=1d&period=1mo`); p = d.c.at(-1); } catch (e) { } }   // market closed: last daily close
    if (!p) { status('<b class="amber">No real price for ' + YS() + ' yet</b>: the simulation needs a starting price. Try again in a moment.'); return; }
    R.base = baseTick(YS(), p); R.baseSet = true; R.hstep = R.base * (R.base < 1 ? 1 : 1); const st = R.base; let drift = 0; const walls = new Map();
    status('<b class="amber">SIMULATED</b> order flow around ' + YS() + ' (random, for demonstration only).');
    const step = now => {
      drift = drift * .92 + (Math.random() - .5) * .7; p += drift * st * .45 + (Math.random() - .5) * st * .7;
      const n = Math.random() < .6 ? 1 + (Math.random() * 5 | 0) : 0;
      for (let i = 0; i < n; i++) { const buy = Math.random() < .5 + drift * .06, big = Math.random() < .05; addTrade(now, Math.round((p + (buy ? st / 2 : -st / 2)) / st) * st, Math.max(.1, (big ? 9 : 1) * Math.random() * 4), buy); }
      const bids = [], asks = [], base = Math.round(p / st) * st;
      for (let i = 1; i <= 220; i++) for (const s of [-1, 1]) {
        const px = base + s * i * st, k = Math.round(px / st); let w = walls.get(k); if (w == null) walls.set(k, w = Math.random() < .018 ? 9 + Math.random() * 20 : Math.random() * .5);
        w = Math.max(.04, w * (w > 1.2 ? .9965 : 1) + (Math.random() - .5) * .1 - (i <= 3 ? w * .12 : 0) + (Math.random() < .0004 ? 8 + Math.random() * 16 : 0)); if (w > 30) w = 30; walls.set(k, w); (s < 0 ? bids : asks).push([px, w * (1 + 6 / (i + 4))]);
      }
      if (walls.size > 1200) { const ks = [...walls.keys()].sort((a, b) => Math.abs(a - p / st) - Math.abs(b - p / st)); ks.slice(700).forEach(k => walls.delete(k)); }
      pushBook({ b: bids, a: asks }, now, p);
    };
    const now0 = Date.now(), N = 1500; for (let i = N; i > 0; i--) step(now0 - i * 100);   // pre-fill 150 s of history so the screen is not empty
    R.timer = setInterval(() => step(Date.now()), 100);
  }

  // ================================================================ canvas helpers
  function fit(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return { g, w, h, dpr };
  }
  const MONO = () => css('--mono'), UI = () => css('--ui');
  function agg(b, m) {   // price levels of one bar grouped by step = base * m
    if (b.ag && b.ag.m === m) return b.ag.map; const map = new Map();
    b.lv.forEach((v, k) => { const k2 = Math.floor(k / m); let c = map.get(k2); if (!c) map.set(k2, c = { bid: 0, ask: 0 }); c.bid += v.bid; c.ask += v.ask; });
    b.ag = { m, map }; return map;
  }

  // ================================================================ footprint
  const FPD = {
    scheme: 'rg', colBuy: '#22c55e', colSell: '#ef4444', colText: '#d6dde6', colBg: '#05080c', colPOC: '#f5b83d', colVA: '#f5b83d', colLast: '#06b6d4', colImb: '#ffffff',
    mode: 'bidask', font: 12, fontFam: 'mono', bold: false, round: 0, cellBorder: 'none', bg: 55, gap: 3, norm: 'pow', normScope: 'global', hideZero: false, full: false, big: 0,
    imbMode: 'diag', imbStyle: 'bar', minImb: 0, stackMin: 3, stacked: true, unfinished: true,
    profile: true, profPos: 'right', profW: 84, profMode: 'total', profLines: false, va: true, vaPct: 70, pocLine: true, vwap: false, last: true, grid: true,
    candleMode: 'candle', delta: true, footVol: true, footDpct: false, labels: true, timeFmt: '24', cvd: true, hdrInfo: true,
    rowH: 'auto', follow: true, crosshair: true, tip: true,
    pinDelta: true, pinAuto: true, pinHi: '#22c55e', pinLo: '#ef4444', pinStyle: 'both', pinMin: 0,
  };
  const FPC = Object.assign({}, FPD, (() => { try { return JSON.parse(localStorage.getItem('rod.fpc') || '{}'); } catch (e) { return {}; } })());
  const SCHEMES = { rg: ['239,68,68', '34,197,94'], bo: ['249,115,22', '59,130,246'], mono: ['150,150,150', '235,235,235'], pv: ['236,72,153', '56,189,248'] };
  const FPSEC = [
    ['Colours', [
      ['scheme', 'Colour set', 'sel', [['rg', 'Red / green'], ['bo', 'Orange / blue'], ['pv', 'Pink / sky'], ['mono', 'Gray'], ['custom', 'Custom (pick below)']]],
      ['colBuy', 'Buy colour (custom)', 'col'], ['colSell', 'Sell colour (custom)', 'col'], ['colText', 'Number colour', 'col'], ['colBg', 'Background', 'col'], ['colPOC', 'Point of control', 'col'], ['colVA', 'Value area mark', 'col'], ['colLast', 'Last price line', 'col'], ['colImb', 'Imbalance highlight', 'col'], ['pinAuto', 'Delta pins: use the normal buy / sell colours', 'chk'], ['pinHi', 'Delta pin: highest', 'col'], ['pinLo', 'Delta pin: lowest', 'col'],
      ['bg', 'Cell colour strength %', 'num', [0, 100, 5]], ['norm', 'Colour scale', 'sel', [['pow', 'Balanced'], ['linear', 'Linear'], ['sqrt', 'Soft (sqrt)'], ['log', 'Log (shows small cells)']]], ['normScope', 'Compare cells with', 'sel', [['global', 'all shown bars'], ['bar', 'their own bar']]]]],
    ['Cells', [
      ['mode', 'Cell shows', 'sel', [['bidask', 'Bid x Ask'], ['delta', 'Delta only'], ['volume', 'Volume only'], ['dv', 'Delta left, Volume right'], ['vd', 'Volume left, Delta right'], ['profile', 'Volume bars']]],
      ['font', 'Number size', 'num', [8, 20, 1]], ['fontFam', 'Font', 'sel', [['mono', 'Monospace'], ['ui', 'Sans']]], ['bold', 'Bold numbers', 'chk'], ['round', 'Rounded corners (px)', 'num', [0, 8, 1]],
      ['cellBorder', 'Cell border', 'sel', [['none', 'None'], ['thin', 'Thin'], ['full', 'Coloured']]], ['gap', 'Gap between bars', 'num', [0, 14, 1]], ['hideZero', 'Hide tiny cells', 'chk'], ['full', 'Full numbers (no K / M)', 'chk'], ['big', 'Outline cells above % of biggest', 'num', [0, 100, 5]]]],
    ['Delta pins', [
      ['pinDelta', 'Pin the highest and the lowest delta cell of every bar', 'chk'], ['pinAuto', 'Use the normal buy / sell colours', 'chk'], ['pinHi', 'Highest delta colour (when the box above is off)', 'col'], ['pinLo', 'Lowest delta colour (when the box above is off)', 'col'],
      ['pinStyle', 'Pin style', 'sel', [['both', 'Outline + tag'], ['outline', 'Outline only'], ['tag', 'Tag only']]], ['pinMin', 'Only if the delta is at least', 'num', [0, 5000, 5]]]],
    ['Imbalance', [
      ['imbMode', 'Compare', 'sel', [['diag', 'Diagonal (ask vs bid one row below)'], ['same', 'Same row (ask vs bid)']]], ['imbStyle', 'Highlight style', 'sel', [['bar', 'Edge bar + bold'], ['box', 'Box'], ['text', 'Colour text']]],
      ['minImb', 'Needs at least this volume', 'num', [0, 5000, 5]], ['stacked', 'Mark stacked imbalances', 'chk'], ['stackMin', 'Stack = this many rows', 'num', [2, 8, 1]], ['unfinished', 'Mark unfinished auctions (high / low)', 'chk']]],
    ['Profile + lines', [
      ['profile', 'Volume profile', 'chk'], ['profPos', 'Profile side', 'sel', [['right', 'Right'], ['left', 'Left']]], ['profW', 'Profile width', 'num', [40, 220, 4]], ['profMode', 'Profile bars', 'sel', [['total', 'Total'], ['split', 'Bid / ask split']]],
      ['profLines', 'Profile POC / VAH / VAL lines', 'chk'], ['va', 'Value area mark on each bar', 'chk'], ['vaPct', 'Value area %', 'num', [50, 95, 5]], ['pocLine', 'Extend POC to the right', 'chk'], ['vwap', 'VWAP line', 'chk'], ['last', 'Last price line', 'chk'], ['grid', 'Row stripes', 'chk']]],
    ['Bars + footer', [
      ['candleMode', 'Bar symbol', 'sel', [['candle', 'Candle'], ['ohlc', 'OHLC ticks'], ['none', 'None']]], ['hdrInfo', 'Header: bar info (O H L C Vol Delta)', 'chk'],
      ['delta', 'Footer: delta', 'chk'], ['footVol', 'Footer: volume', 'chk'], ['footDpct', 'Footer: delta %', 'chk'], ['labels', 'Footer: time', 'chk'], ['timeFmt', 'Time format', 'sel', [['24', '24 hour'], ['12', '12 hour']]], ['cvd', 'Cumulative delta line', 'chk']]],
    ['Layout', [
      ['rowH', 'Row height', 'sel', [['auto', 'Auto'], [14, '14 px'], [18, '18 px'], [22, '22 px'], [28, '28 px'], [36, '36 px'], [46, '46 px']]], ['follow', 'Auto-follow price', 'chk'], ['crosshair', 'Crosshair on hover', 'chk'], ['tip', 'Hover info box', 'chk']]],
  ];
  const FPPRE = {
    'Classic': {},
    'Delta heat': { mode: 'delta', scheme: 'bo', norm: 'sqrt', bg: 80, round: 2, cvd: true },
    'Volume bars': { mode: 'profile', cellBorder: 'none', bg: 60 },
    'Minimal': { scheme: 'mono', bg: 22, grid: false, profile: false, cvd: false, va: false, stacked: false, imbStyle: 'text', unfinished: false, footVol: false },
    'Sierra': { scheme: 'custom', colBuy: '#5ad06a', colSell: '#e45b5b', colBg: '#0b0e13', bg: 40, norm: 'linear', cellBorder: 'thin', imbStyle: 'box', font: 11 },
    'Neon': { scheme: 'custom', colBuy: '#00ffa3', colSell: '#ff2e93', colBg: '#07060f', colText: '#ffffff', colPOC: '#ffe600', colVA: '#ffe600', bg: 70, round: 3, cellBorder: 'full', norm: 'sqrt', fontFam: 'ui', bold: true },
    'Big numbers': { font: 15, rowH: 28, gap: 6, bold: true, profile: false, cvd: false },
    'Scalper': { mode: 'bidask', imbStyle: 'box', stackMin: 2, vwap: true, profLines: true, profile: true, rowH: 18, font: 11, normScope: 'bar' },
  };
  const getPP = () => { try { return JSON.parse(localStorage.getItem('rod.fpp') || '{}'); } catch (e) { return {}; } };
  const saveFPC = () => { try { localStorage.setItem('rod.fpc', JSON.stringify(FPC)); } catch (e) { } };
  const fnum = v => FPC.full ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) : nf(v);
  const fmtT = ts => { const d = new Date(ts); const o = { hour: '2-digit', minute: '2-digit', hour12: FPC.timeFmt === '12' }; if (barSecs() < 60) o.second = '2-digit'; return d.toLocaleTimeString([], o); };
  function drawFP() {
    const cv = $('#c-fp'); if (!cv) return; const { g, w, h } = fit(cv), c = cfg(); g.textBaseline = 'middle';
    const FF = () => FPC.fontFam === 'ui' ? UI() : MONO(), col3 = hx => { const m = /^#?([0-9a-f]{6})$/i.exec(hx || ''); if (!m) return '128,128,128'; const n = parseInt(m[1], 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; };
    g.fillStyle = FPC.colBg; g.fillRect(0, 0, w, h);
    const bars = R.bars; if (!bars.length) { g.fillStyle = css('--dim'); g.font = `13px ${UI()}`; g.textAlign = 'left'; g.fillText(R.run ? 'Waiting for trades...' : 'Choose a source and press START.', 20, 30); return; }
    const [cBid, cAsk] = FPC.scheme === 'custom' ? [col3(FPC.colSell), col3(FPC.colBuy)] : (SCHEMES[FPC.scheme] || SCHEMES.rg), cPOC = col3(FPC.colPOC), cVA = col3(FPC.colVA), cImb = FPC.colImb, bgS = FPC.bg / 100, rgba = (c3, a) => `rgba(${c3},${a})`;
    const nvf = (x, m) => { const r = m > 0 ? Math.max(0, x / m) : 0; return FPC.norm === 'linear' ? r : FPC.norm === 'sqrt' ? Math.sqrt(r) : FPC.norm === 'log' ? Math.log1p(r * 20) / Math.log1p(20) : Math.pow(r, .7); };
    const fR = (x, y, ww, hh) => { if (FPC.round > 0 && ww > 4 && hh > 4) { g.beginPath(); g.roundRect(x, y, ww, hh, FPC.round); g.fill(); } else g.fillRect(x, y, ww, hh); };
    const footRows = (FPC.delta ? 1 : 0) + (FPC.footVol ? 1 : 0) + (FPC.footDpct ? 1 : 0) + (FPC.labels ? 1 : 0), FH = 13;
    const hdr = 34, cvdH = FPC.cvd ? 44 : 0, ftr = (footRows ? footRows * FH + 10 : 10) + cvdH, axisW = 70, profW = FPC.profile ? FPC.profW : 0, profL = FPC.profPos === 'left', X0 = profL ? profW : 0, cw = clamp(R.cw, 50, 240), gap = FPC.gap;
    const n = Math.max(1, Math.floor((w - axisW - profW - 8) / cw)), vis = bars.slice(-n), availH = h - hdr - ftr, mode = FPC.mode, nums = c.fpNums !== false;
    let lo = Infinity, hi = -Infinity; vis.forEach(b => { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); });
    const spanTicks = Math.max(1, Math.round((hi - lo) / R.base)), rhMin = FPC.rowH === 'auto' ? 17 : +FPC.rowH, want = Math.max(4, Math.floor(availH / rhMin));
    const mult = R.step === 'auto' || !R.step ? NICE.find(m => spanTicks / m + 3 <= want) || NICE.at(-1) : +R.step;
    const st = R.base * mult, rowsNeed = Math.round((hi - lo) / st) + 3, rh = FPC.rowH === 'auto' ? clamp(availH / rowsNeed, 17, 38) : +FPC.rowH, rowsFit = Math.floor(availH / rh);
    let topK = Math.floor(hi / st) + 1; if (rowsNeed > rowsFit || !FPC.follow || FPC.rowH !== 'auto') topK = Math.round((R.last || hi) / st) + Math.floor(rowsFit / 2);
    topK += Math.round(R.pan); const yK = k => hdr + (topK - k) * rh, d = dec(st), imb = (c.fpImb || 300) / 100, vaF = FPC.vaPct / 100;
    const prof = new Map(), profB = new Map(), profA = new Map(); let vmax = 1e-9, pmax = 1e-9, dmax = 1e-9, pv = 0, vv = 0; const vw = [];
    const info = vis.map(b => { const m = agg(b, mult); let poc = null, pvv = -1, tot = 0, bmax = 1e-9, bdm = 1e-9, kh = -1e18, kl = 1e18;
      m.forEach((v, k) => { const t = v.bid + v.ask; tot += t; if (t > pvv) { pvv = t; poc = k; } bmax = Math.max(bmax, t); bdm = Math.max(bdm, Math.abs(v.ask - v.bid)); vmax = Math.max(vmax, t); dmax = Math.max(dmax, Math.abs(v.ask - v.bid)); prof.set(k, (prof.get(k) || 0) + t); profB.set(k, (profB.get(k) || 0) + v.bid); profA.set(k, (profA.get(k) || 0) + v.ask); pmax = Math.max(pmax, prof.get(k)); pv += k * st * t; vv += t; if (k > kh) kh = k; if (k < kl) kl = k; });
      vw.push(vv > 0 ? pv / vv : null);
      let va = null; if (poc != null && tot > 0) { let l2 = poc, h2 = poc, acc = pvv; while (acc < tot * vaF) { const dn = m.get(l2 - 1), up = m.get(h2 + 1), vd = dn ? dn.bid + dn.ask : 0, vu = up ? up.bid + up.ask : 0; if (!dn && !up) break; if (vu >= vd) { h2++; acc += vu; } else { l2--; acc += vd; } } va = [l2, h2]; }
      return { m, poc, va, tot, bmax, bdm, kh, kl }; });
    // axis + stripes
    g.font = `11px ${MONO()}`; g.textAlign = 'left';
    for (let r = 0; r <= rowsFit; r++) { const k = topK - r, y = yK(k) + rh / 2; if (y > hdr + availH) break; if (FPC.grid && r % 2 === 0) { g.fillStyle = 'rgba(255,255,255,.025)'; g.fillRect(0, y - rh / 2, w - axisW, rh); } g.fillStyle = css('--dim'); g.fillText((k * st).toFixed(d), w - axisW + 8, y); }
    g.strokeStyle = css('--line2'); g.beginPath(); g.moveTo(w - axisW + .5, hdr); g.lineTo(w - axisW + .5, hdr + availH); g.stroke();
    if (FPC.profile) {
      const px0 = profL ? 2 : w - axisW - profW + 4, dirn = profL ? 1 : -1, pw = profW - 10, pa = profL ? 2 : w - axisW - 2;
      prof.forEach((v, k) => { const y = yK(k); if (y < hdr - rh || y > hdr + availH) return; const L = v / pmax * pw;
        if (FPC.profMode === 'split') { const lb = profB.get(k) / pmax * pw, la = profA.get(k) / pmax * pw; g.fillStyle = rgba(cBid, .55); g.fillRect(profL ? 2 : pa - lb, y + 1.5, lb, rh - 3); g.fillStyle = rgba(cAsk, .55); g.fillRect(profL ? 2 + lb : pa - lb - la, y + 1.5, la, rh - 3); }
        else { g.fillStyle = 'rgba(100,150,230,.38)'; g.fillRect(profL ? 2 : pa - L, y + 1.5, L, rh - 3); } });
      g.fillStyle = css('--dim'); g.font = `9px ${UI()}`; g.textAlign = profL ? 'left' : 'right'; g.fillText('VOLUME PROFILE', profL ? 4 : w - axisW - 4, hdr + availH + 11);
    }
    if (FPC.profLines && prof.size) {   // composite POC / VAH / VAL
      let pk = null, pvm = -1, tot = 0; prof.forEach((v, k) => { tot += v; if (v > pvm) { pvm = v; pk = k; } }); let l2 = pk, h2 = pk, acc = pvm; while (acc < tot * vaF) { const dn = prof.get(l2 - 1), up = prof.get(h2 + 1); if (dn == null && up == null) break; if ((up || 0) >= (dn || 0)) { h2++; acc += up || 0; } else { l2--; acc += dn || 0; } }
      const ln = (k, lab, cc, dash) => { const y = yK(k) + rh / 2; if (y < hdr || y > hdr + availH) return; g.strokeStyle = cc; g.setLineDash(dash); g.beginPath(); g.moveTo(X0, y); g.lineTo(w - axisW, y); g.stroke(); g.setLineDash([]); g.fillStyle = cc; g.font = `9px ${UI()}`; g.textAlign = 'left'; g.fillText(lab, X0 + 4, y - 6); };
      ln(pk, 'POC', rgba(cPOC, .9), []); ln(h2 + .5 - .5, 'VAH', rgba(cVA, .6), [4, 3]); ln(l2, 'VAL', rgba(cVA, .6), [4, 3]);
    }
    const fs = FPC.font, wgt = FPC.bold ? '700 ' : '', geo = { X0, cw, n: vis.length, vis, info, yK, rh, st, hdr, availH, w, axisW, topK, ftr, profW };
    R.fpGeo = geo;
    vis.forEach((b, i) => {
      const x = X0 + 4 + i * cw, inf = info[i], cs = FPC.candleMode, off = cs === 'none' ? 2 : 10, cx0 = x + off, bwid = cw - off - gap, half = (bwid - 2) / 2, vm = FPC.normScope === 'bar' ? inf.bmax : vmax, dm = FPC.normScope === 'bar' ? inf.bdm : dmax;
      if (R.fpSel === b.t0) { g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x - 1, hdr, cw - 1, availH); g.strokeStyle = 'rgba(255,255,255,.4)'; g.strokeRect(x - .5, hdr + .5, cw - 2, availH); }
      if (cs !== 'none') { const up = b.c >= b.o, cc = up ? rgba(cAsk, 1) : rgba(cBid, 1), yH = yK(b.h / st) + rh / 2, yL = yK(b.l / st) + rh / 2, yO = yK(b.o / st) + rh / 2, yC = yK(b.c / st) + rh / 2; g.fillStyle = cc; g.strokeStyle = cc; g.fillRect(x + 3, Math.min(yH, yL), 1.5, Math.abs(yL - yH) + 1);
        if (cs === 'candle') g.fillRect(x, Math.min(yO, yC), 7, Math.max(2, Math.abs(yC - yO))); else { g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 1, yO); g.lineTo(x + 3.5, yO); g.moveTo(x + 4, yC); g.lineTo(x + 8.5, yC); g.stroke(); g.lineWidth = 1; } }
      inf.m.forEach((v, k) => { const lw = inf.m.get(k - 1), up = inf.m.get(k + 1);
        if (FPC.imbMode === 'same') { v._ai = v.bid > 0 && v.ask / v.bid >= imb && v.ask >= FPC.minImb; v._bi = v.ask > 0 && v.bid / v.ask >= imb && v.bid >= FPC.minImb; }
        else { v._ai = !!(lw && lw.bid > 0 && v.ask / lw.bid >= imb && v.ask >= FPC.minImb); v._bi = !!(up && up.ask > 0 && v.bid / up.ask >= imb && v.bid >= FPC.minImb); } });
      { let hv = 0, lv = 0; inf.dHi = inf.dLo = null; inf.m.forEach((v, k) => { const q = v.ask - v.bid; if (q > hv) { hv = q; inf.dHi = k; } if (q < lv) { lv = q; inf.dLo = k; } }); inf.dHiV = hv; inf.dLoV = lv; }
      const stackA = new Set(), stackB = new Set(); inf.stA = stackA; inf.stB = stackB;
      if (FPC.stacked) { const ks = [...inf.m.keys()].sort((p, q) => p - q); let ra = [], rb = []; const fl = () => { if (ra.length >= FPC.stackMin) ra.forEach(z => stackA.add(z)); if (rb.length >= FPC.stackMin) rb.forEach(z => stackB.add(z)); ra = []; rb = []; };
        let prev = null; for (const k of ks) { const v = inf.m.get(k); if (prev != null && k !== prev + 1) fl(); if (v._ai) ra.push(k); else { if (ra.length >= FPC.stackMin) ra.forEach(z => stackA.add(z)); ra = []; } if (v._bi) rb.push(k); else { if (rb.length >= FPC.stackMin) rb.forEach(z => stackB.add(z)); rb = []; } prev = k; } fl(); }
      inf.m.forEach((v, k) => {
        const y = yK(k); if (y < hdr - rh || y > hdr + availH) return; const tot = v.bid + v.ask; if (FPC.hideZero && tot < vmax * .01) return; const dl = v.ask - v.bid, tcol = FPC.colText, F1 = `${wgt}${fs}px ${FF()}`;
        if (mode === 'bidask') {
          g.fillStyle = rgba(cBid, .06 + bgS * .75 * nvf(v.bid, vm)); fR(cx0, y + 1, half, rh - 2); g.fillStyle = rgba(cAsk, .06 + bgS * .75 * nvf(v.ask, vm)); fR(cx0 + half + 2, y + 1, half, rh - 2);
          if (nums && bwid >= 50) { g.textAlign = 'right'; g.fillStyle = v._bi && FPC.imbStyle !== 'box' ? (FPC.imbStyle === 'text' ? rgba(cBid, 1) : cImb) : tcol; g.font = (v._bi ? '700 ' : wgt) + `${fs}px ${FF()}`; g.fillText(fnum(v.bid), cx0 + half - 4, y + rh / 2 + .5); g.textAlign = 'left'; g.fillStyle = v._ai && FPC.imbStyle !== 'box' ? (FPC.imbStyle === 'text' ? rgba(cAsk, 1) : cImb) : tcol; g.font = (v._ai ? '700 ' : wgt) + `${fs}px ${FF()}`; g.fillText(fnum(v.ask), cx0 + half + 6, y + rh / 2 + .5); }
        } else if (mode === 'delta') {
          g.fillStyle = rgba(dl >= 0 ? cAsk : cBid, Math.min(.92, .06 + bgS * .85 * nvf(Math.abs(dl), dm))); fR(cx0, y + 1, bwid, rh - 2);
          if (nums) { g.textAlign = 'center'; g.fillStyle = tcol; g.font = F1; g.fillText((dl >= 0 ? '+' : '-') + fnum(Math.abs(dl)), cx0 + bwid / 2, y + rh / 2 + .5); }
        } else if (mode === 'dv' || mode === 'vd') {
          const sc = dl >= 0 ? cAsk : cBid, dTxt = (dl >= 0 ? '+' : '-') + fnum(Math.abs(dl)), vTxt = fnum(tot), dFirst = mode === 'dv';
          const fillD = rgba(sc, Math.min(.92, .06 + bgS * .85 * nvf(Math.abs(dl), dm))), fillV = rgba(sc, Math.min(.92, .05 + bgS * .75 * nvf(tot, vm)));
          g.fillStyle = dFirst ? fillD : fillV; fR(cx0, y + 1, half, rh - 2); g.fillStyle = dFirst ? fillV : fillD; fR(cx0 + half + 2, y + 1, half, rh - 2);
          if (nums && bwid >= 50) { g.font = F1; g.fillStyle = tcol; g.textAlign = 'right'; g.fillText(dFirst ? dTxt : vTxt, cx0 + half - 4, y + rh / 2 + .5); g.textAlign = 'left'; g.fillText(dFirst ? vTxt : dTxt, cx0 + half + 6, y + rh / 2 + .5); }
        } else if (mode === 'volume') {
          g.fillStyle = rgba(dl >= 0 ? cAsk : cBid, Math.min(.92, .05 + bgS * .9 * nvf(tot, vm))); fR(cx0, y + 1, bwid, rh - 2);
          if (nums) { g.textAlign = 'center'; g.fillStyle = tcol; g.font = F1; g.fillText(fnum(tot), cx0 + bwid / 2, y + rh / 2 + .5); }
        } else {
          const L = nvf(tot, vm) * bwid; g.fillStyle = rgba(dl >= 0 ? cAsk : cBid, .25 + bgS * .5); fR(cx0, y + 2, Math.max(1, L), rh - 4);
          if (nums && bwid > 50) { g.textAlign = 'left'; g.fillStyle = tcol; g.font = F1; g.fillText(fnum(tot), cx0 + 4, y + rh / 2 + .5); }
        }
        if (FPC.cellBorder !== 'none') { g.strokeStyle = FPC.cellBorder === 'thin' ? 'rgba(255,255,255,.09)' : rgba(dl >= 0 ? cAsk : cBid, .55); g.lineWidth = 1; g.strokeRect(cx0 + .5, y + 1.5, bwid - 1, rh - 3); }
        if (mode === 'bidask') {
          if (FPC.imbStyle === 'bar') { if (v._bi) { g.fillStyle = rgba(cBid, 1); g.fillRect(cx0, y + 1, stackB.has(k) ? 4 : 2, rh - 2); } if (v._ai) { g.fillStyle = rgba(cAsk, 1); g.fillRect(cx0 + 2 * half - (stackA.has(k) ? 2.5 : .5), y + 1, stackA.has(k) ? 4 : 2, rh - 2); } }
          else if (FPC.imbStyle === 'box') { g.lineWidth = stackA.has(k) || stackB.has(k) ? 2.2 : 1.3; if (v._bi) { g.strokeStyle = cImb; g.strokeRect(cx0 + .5, y + 1.5, half - 1, rh - 3); } if (v._ai) { g.strokeStyle = cImb; g.strokeRect(cx0 + half + 2.5, y + 1.5, half - 1, rh - 3); } g.lineWidth = 1; }
        }
        if (FPC.pinDelta && (k === inf.dHi && inf.dHiV >= FPC.pinMin || k === inf.dLo && -inf.dLoV >= FPC.pinMin)) {
          const hi = k === inf.dHi, pc = FPC.pinAuto ? rgba(hi ? cAsk : cBid, 1) : (hi ? FPC.pinHi : FPC.pinLo), val = hi ? inf.dHiV : inf.dLoV;
          if (FPC.pinStyle !== 'tag') { g.strokeStyle = pc; g.lineWidth = 2; g.strokeRect(cx0 - .5, y + 1, bwid + 1, rh - 2); g.lineWidth = 1; }
          if (FPC.pinStyle !== 'outline') { const tw = 38; g.fillStyle = pc; g.beginPath(); g.roundRect(cx0 + bwid - tw, y - 5, tw, 11, 3); g.fill(); g.fillStyle = '#04121c'; g.font = `700 9px ${MONO()}`; g.textAlign = 'center'; g.fillText((val >= 0 ? '+' : '-') + fnum(Math.abs(val)), cx0 + bwid - tw / 2, y + .5); }
        }
        if (FPC.big > 0 && tot >= vmax * FPC.big / 100) { g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(cx0 + .5, y + 1.5, bwid - 1, rh - 3); }
        if (c.fpPOC !== false && k === inf.poc) { g.strokeStyle = rgba(cPOC, 1); g.lineWidth = 1.6; g.strokeRect(cx0 - .5, y + 1, bwid + 1, rh - 2); g.lineWidth = 1; if (FPC.pocLine) { g.strokeStyle = rgba(cPOC, .3); g.beginPath(); g.moveTo(cx0 + bwid, y + rh / 2); g.lineTo(w - axisW - (profL ? 0 : profW), y + rh / 2); g.stroke(); } }
      });
      if (FPC.unfinished) { const hv = inf.m.get(inf.kh), lv = inf.m.get(inf.kl); g.fillStyle = cImb; if (hv && hv.bid === 0 && hv.ask > 0) { const y = yK(inf.kh); g.beginPath(); g.moveTo(cx0 + bwid / 2 - 5, y - 1); g.lineTo(cx0 + bwid / 2 + 5, y - 1); g.lineTo(cx0 + bwid / 2, y - 7); g.fill(); } if (lv && lv.ask === 0 && lv.bid > 0) { const y = yK(inf.kl) + rh; g.beginPath(); g.moveTo(cx0 + bwid / 2 - 5, y + 1); g.lineTo(cx0 + bwid / 2 + 5, y + 1); g.lineTo(cx0 + bwid / 2, y + 7); g.fill(); } }
      if (FPC.va && inf.va) { const ya = yK(inf.va[1]) + 1, yb = yK(inf.va[0]) + rh - 1; g.fillStyle = rgba(cVA, .8); g.fillRect(x + cw - gap - 1, ya, 2.5, yb - ya); }
      let fy = hdr + availH + 12; const dlt = b.ask - b.bid, dcol = rgba(dlt >= 0 ? cAsk : cBid, 1);
      g.textAlign = 'center';
      if (FPC.delta) { g.font = `700 11px ${MONO()}`; g.fillStyle = dcol; g.fillText((dlt >= 0 ? '+' : '-') + fnum(Math.abs(dlt)), x + cw / 2, fy); fy += FH; }
      if (FPC.footDpct) { g.font = `10px ${MONO()}`; g.fillStyle = dcol; g.fillText(((dlt / Math.max(1e-9, b.ask + b.bid)) * 100).toFixed(1) + '%', x + cw / 2, fy); fy += FH; }
      if (FPC.footVol) { g.font = `10px ${MONO()}`; g.fillStyle = '#9aa6b4'; g.fillText('V ' + fnum(b.ask + b.bid), x + cw / 2, fy); fy += FH; }
      if (FPC.labels) { g.font = `10px ${MONO()}`; g.fillStyle = '#6b7684'; g.fillText(fmtT(b.t0), x + cw / 2, fy); }
    });
    if (FPC.vwap && vis.length > 1) { g.strokeStyle = '#f97316'; g.lineWidth = 1.6; g.setLineDash([6, 3]); g.beginPath(); let on = false; vw.forEach((v, i) => { if (v == null) return; const x = X0 + 4 + i * cw + cw / 2, y = yK(v / st) + rh / 2; on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; }); g.stroke(); g.setLineDash([]); g.lineWidth = 1; }
    if (FPC.cvd && vis.length > 1) {
      let acc = 0; const pts = vis.map(b => (acc += b.ask - b.bid)), mn = Math.min(0, ...pts), mx = Math.max(0, ...pts), y1 = h - cvdH + 4, y2 = h - 4, yy = v => y2 - (v - mn) / Math.max(1e-9, mx - mn) * (y2 - y1);
      g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(0, yy(0)); g.lineTo(w - axisW, yy(0)); g.stroke(); g.strokeStyle = '#06b6d4'; g.lineWidth = 1.6; g.beginPath(); pts.forEach((v, i) => { const x = X0 + 4 + i * cw + cw / 2; i ? g.lineTo(x, yy(v)) : g.moveTo(x, yy(v)); }); g.stroke(); g.lineWidth = 1;
      g.fillStyle = css('--dim'); g.font = `9px ${UI()}`; g.textAlign = 'left'; g.fillText('CUMULATIVE DELTA (shown bars)', 6, y1 + 5);
    }
    if (FPC.last && R.last) { const y = yK(R.last / st) + rh / 2; g.strokeStyle = FPC.colLast; g.globalAlpha = .9; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(0, y); g.lineTo(w - axisW, y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; g.fillStyle = FPC.colLast; g.fillRect(w - axisW + 1, y - 9, axisW - 2, 18); g.fillStyle = '#04121c'; g.textAlign = 'left'; g.font = `700 11px ${MONO()}`; g.fillText(R.last.toFixed(d), w - axisW + 6, y); }
    // header
    const sb = R.fpSel != null ? bars.find(b => b.t0 === R.fpSel) : null, hb = sb || bars.at(-1), lastD = hb.ask - hb.bid, sum = vis.reduce((a, b) => a + b.ask - b.bid, 0), bs = barSecs() >= 60 ? barSecs() / 60 + 'm' : barSecs() + 's';
    g.fillStyle = '#0a1018'; g.fillRect(0, 0, w, hdr); g.textAlign = 'left'; g.font = `700 12px ${UI()}`; g.fillStyle = css('--text'); g.fillText(`${R.src === 'live' ? R.sym.toUpperCase() : YS()}  FOOTPRINT`, 10, hdr / 2);
    let tx = 180; g.font = `11px ${MONO()}`;
    const put = (t, cc) => { g.fillStyle = cc || css('--dim'); g.fillText(t, tx, hdr / 2); tx += g.measureText(t).width; };
    put(`step ${st.toFixed(d)} x${mult}  ${bs}   `);
    if (FPC.hdrInfo) { put(sb ? 'SELECTED ' : 'LAST BAR ', sb ? '#f5b83d' : null); put(`O ${hb.o.toFixed(d)}  H ${hb.h.toFixed(d)}  L ${hb.l.toFixed(d)}  C ${hb.c.toFixed(d)}   Vol ${fnum(hb.ask + hb.bid)}   Delta `, '#cfd8e3'); put((lastD >= 0 ? '+' : '-') + fnum(Math.abs(lastD)), lastD >= 0 ? rgba(cAsk, 1) : rgba(cBid, 1)); put(`   shown ${(sum >= 0 ? '+' : '-') + fnum(Math.abs(sum))}`); }
    if (tx < w - 330) { g.textAlign = 'right'; g.font = `10px ${UI()}`; g.fillStyle = css('--dim'); g.fillText('wheel = width | drag = move | click = select', w - 10, hdr / 2); }
    // hover: crosshair + info box
    const hv = R.fpHover;
    if (hv && hv.x > X0 && hv.x < w - axisW && hv.y > hdr && hv.y < hdr + availH) {
      const i = Math.floor((hv.x - X0 - 4) / cw), k = topK - Math.floor((hv.y - hdr) / rh), b = vis[i], inf = info[i];
      if (FPC.crosshair) { g.strokeStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(0, hv.y); g.lineTo(w - axisW, hv.y); g.stroke(); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(w - axisW + 1, yK(k) + 1, axisW - 2, rh - 2); g.fillStyle = '#04121c'; g.textAlign = 'left'; g.font = `700 11px ${MONO()}`; g.fillText((k * st).toFixed(d), w - axisW + 6, yK(k) + rh / 2); }
      if (FPC.tip && b && inf) {
        const v = inf.m.get(k), L = [`${fmtT(b.t0)}   price ${(k * st).toFixed(d)}`];
        if (v) { const t = v.bid + v.ask, dl = v.ask - v.bid; L.push(`bid ${fnum(v.bid)}   ask ${fnum(v.ask)}`, `volume ${fnum(t)}  (${(t / Math.max(1e-9, inf.tot) * 100).toFixed(1)}% of bar)`, `delta ${(dl >= 0 ? '+' : '-') + fnum(Math.abs(dl))}`); if (v._ai || v._bi) L.push(`IMBALANCE ${v._ai ? 'buyers' : 'sellers'}${(inf.stA.has(k) || inf.stB.has(k)) ? ' (stacked)' : ''}`); if (k === inf.poc) L.push('point of control'); } else L.push('no trades at this price');
        L.push(`bar: O ${b.o.toFixed(d)} H ${b.h.toFixed(d)} L ${b.l.toFixed(d)} C ${b.c.toFixed(d)}`, `bar delta ${((b.ask - b.bid) >= 0 ? '+' : '-') + fnum(Math.abs(b.ask - b.bid))}  vol ${fnum(b.ask + b.bid)}`);
        g.font = `11px ${MONO()}`; const bw = Math.max(...L.map(s => g.measureText(s).width)) + 18, bh = L.length * 15 + 10; let bx = hv.x + 16, by = hv.y + 12; if (bx + bw > w - axisW) bx = hv.x - bw - 12; if (by + bh > h - 4) by = h - bh - 4;
        g.fillStyle = 'rgba(8,12,18,.95)'; g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.roundRect(bx, by, bw, bh, 7); g.fill(); g.stroke(); g.textAlign = 'left'; L.forEach((s, q) => { g.fillStyle = q === 0 ? '#fff' : s.startsWith('IMBAL') ? '#f5b83d' : '#c9d3df'; g.fillText(s, bx + 9, by + 13 + q * 15); });
      }
    }
  }

  // ================================================================ heatmap + DOM ladder
  function bigThreshold(c, tMin) {   // "big" is measured against the trades inside the visible window
    if (c.bpMode === 'abs') return Math.max(0, +c.bpMin || 0);
    const arr = []; for (let i = R.trades.length - 1; i >= 0 && arr.length < 800; i--) { const t = R.trades[i]; if (t.t < tMin) break; arr.push(t.q); }
    if (arr.length < 6) return 0; arr.sort((a, b) => a - b); return arr[Math.min(arr.length - 1, Math.floor(arr.length * (c.bpPct || 70) / 100))];
  }
  async function loadGex() {
    const c = cfg(); if (c.gexOn === false || R.src === 'live' || !window.FUTURES || !FUTURES.getGamma) { R.gex = []; return; }
    if (R.gexAt && Date.now() - R.gexAt < 300000 && R.gexSym === YS()) return; R.gexAt = Date.now(); R.gexSym = YS();
    try { const d = await FUTURES.getGamma(YS()); R.gex = d && d.ok ? d.levels : []; } catch (e) { R.gex = []; }
  }
  function drawHM() {
    const cv = $('#c-hm'); if (!cv) return; const { g, w, h, dpr } = fit(cv), c = cfg();
    if (LUTn !== (c.hmMap || 'yor')) { LUT = lut(c.hmMap || 'yor'); LUTn = c.hmMap || 'yor'; if (R.hm) R.hm.rebuild = true; }
    const bgc = `rgb(${LUT[0].join(',')})`; g.fillStyle = bgc; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
    const cols = R.cols; if (cols.length < 2) { g.fillStyle = css('--dim'); g.font = `13px ${UI()}`; g.textAlign = 'left'; g.fillText(R.run ? 'Loading order book...' : 'Choose a source and press START.', 20, 30); return; }
    const ladW = c.domOn === false ? 0 : clamp(c.domW || 350, 200, 700), axisW = 0, axR = 68, topH = 26, botH = c.hmBottom !== false && c.hmCvd !== false && h > 300 ? clamp(c.hmBotH || 124, 50, Math.floor(h * .6)) : 0, volOn = c.hmBottom !== false && c.hmVol !== false, W = Math.floor(w - ladW - axR), H = Math.floor(h - topH - botH), st = R.hstep || R.base, V = R.view, depth = clamp(Math.round(H / ((c.hmRow || 12) / V.zR) / 2), 6, 200), span = depth * st; R.hmH = H;
    const est = R.src === 'est', nowL = est ? cols[cols.length - 1].t + 60000 : Date.now(), win = Math.max(20000, Math.min(Math.max(c.hmSecs || 300, est ? 1200 : 0) * 1000 * V.zT, (nowL - cols[0].t) * 1.04)), ppm = W / win;   // px per ms
    V.tOff = clamp(V.tOff, -win * .5, Math.max(0, nowL - cols[0].t - win * .25)); const now = nowL - V.tOff, frozen = V.tOff !== 0;
    const last = cols[cols.length - 1], mid = last.mid || R.last;
    let Hm = R.hm; const Wp = Math.round(W * dpr), Hp = Math.round(H * dpr);
    if (!Hm || Hm.Wp !== Wp || Hp !== Hm.Hp) { Hm = R.hm = { off: document.createElement('canvas'), Wp, Hp, rebuild: true, center: est && R.estCenter ? R.estCenter : mid, lastT: now, carry: 0, vmax: 1, prevMid: mid }; Hm.off.width = Wp; Hm.off.height = Hp; Hm.g = Hm.off.getContext('2d'); }
    { const sig = Math.round(V.tOff / Math.max(1, win / W)) + '|' + V.pc + '|' + V.zT + '|' + V.zR, snap = x => Math.round(x / st) * st; if (Hm.sig !== sig) { Hm.sig = sig; Hm.rebuild = true; }
      if (V.pc != null) { if (Hm.center !== snap(V.pc)) { Hm.center = snap(V.pc); Hm.rebuild = true; } }
      else { const cm = est && R.estCenter ? R.estCenter : mid; if (Math.abs(cm - Hm.center) > span * .45 || Hm.depth !== depth || Hm.win !== win && Math.abs((Hm.win || win) - win) / win > .12) { Hm.rebuild = true; Hm.center = snap(cm); } } }
    const top = Hm.center + span, bot = Hm.center - span, yP = p => (top - p) / (top - bot) * Hp, rowP = Math.max(1, Hp / (depth * 2)), ppmP = ppm * dpr, hg = Hm.g, contrast = c.hmContrast || 1;
    // reference size for the colour scale follows the biggest resting order currently near the price (smoothed)
    let cur = 1e-9; for (const x of last.b) if (x[0] > bot) cur = Math.max(cur, x[1]); for (const x of last.a) if (x[0] < top) cur = Math.max(cur, x[1]);
    Hm.vmax = Hm.vmax * .985 + cur * .015; if (cur > Hm.vmax) Hm.vmax = cur; if (R.src === 'est') Hm.vmax = Math.max(1e-9, R.estMax); const cap = Hm.vmax * .9, color = s => { const fl = Math.max(c.hmFloor == null ? .35 : c.hmFloor, R.src === 'est' ? .06 : 0), r = s / cap, v = r <= fl ? 0 : Math.min(1, Math.pow((r - fl) / (1 - fl), 1.05) * contrast), q = LUT[Math.round((R.src === 'est' ? [0, .22, .38, .55, .7, .85, 1][Math.min(6, Math.ceil(Math.pow(v, .8) * 6))] : v) * 255)]; return `rgb(${q[0]},${q[1]},${q[2]})`; };
    const est0 = R.src === 'est', paintCol = (xp, wp, col) => { if (c.hmHeat === false) return; for (const side of [col.b, col.a]) for (const [p, s] of side) { if (p > top || p < bot) continue; const col2 = color(s); if (col2 === bgcLut) continue; const th = est0 ? Math.max(1.6 * dpr, Math.min(3 * dpr, rowP * .22)) : Math.max(2 * dpr, rowP * .55); hg.fillStyle = col2; hg.fillRect(xp, est0 ? yP(p) - th / 2 : yP(p + st / 2) + (rowP - th) / 2, wp, th); } };
    const bgcLut = `rgb(${LUT[0].join(',')})`; const bigT = bigThreshold(c, now - win), bpOn = c.bpOn !== false, bpS = c.bpScale || 1;
    const upC = '#3ddc84', dnC = '#ff5a52';
    const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), cUp = hx(c.colUp || '#22c55e'), cDn = hx(c.colDn || '#ef4444');
    const sphere = (xp, y, r, buy) => { hg.fillStyle = `rgba(${buy ? cUp : cDn},.88)`; hg.beginPath(); hg.arc(xp, y, r, 0, 6.3); hg.fill(); };   // flat, smooth, no shine
    const dot = (xp, t) => { const y = yP(t.p), rel = bigT > 0 ? t.q / bigT : .3; if (bpOn && bigT > 0 && rel >= .9) { const r = Math.min(46, 8 + 14 * Math.pow(Math.min(rel, 8), .75)) * bpS * dpr; sphere(xp, y, r, t.buy); if (c.bpLabels !== false && r > 12 * dpr) { hg.fillStyle = '#fff'; hg.font = `700 ${Math.round(Math.max(9, Math.min(15, r / dpr * .6)) * dpr)}px ${MONO()}`; hg.textAlign = 'center'; hg.fillText(nf(t.q), xp, y); } return; } const r = 1.5 * dpr; hg.fillStyle = t.buy ? 'rgba(61,220,132,.8)' : 'rgba(255,90,82,.8)'; hg.beginPath(); hg.arc(xp, y, r, 0, 6.3); hg.fill(); };
    const candle = (cl, xp, cw) => { const x = xp + cw / 2; hg.fillStyle = hg.strokeStyle = cl.c >= cl.o ? upC : dnC; hg.lineWidth = 1 * dpr; hg.beginPath(); hg.moveTo(x, yP(cl.h)); hg.lineTo(x, yP(cl.l)); hg.stroke(); const y1 = yP(cl.o), y2 = yP(cl.c); hg.fillRect(x - 1.1 * dpr, Math.min(y1, y2), 2.2 * dpr, Math.max(1.2 * dpr, Math.abs(y2 - y1))); };
    const pathOf = cl => { const up = cl.c >= cl.o, a = [cl.o, up ? cl.l : cl.h, up ? cl.h : cl.l, cl.c], out = [a[0]]; let s = (Math.imul(Math.round(cl.t / 1000), 2654435761) >>> 0) || 1; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      for (let q = 1; q < 4; q++) { const m = 4; for (let j = 1; j <= m; j++) { const f1 = j / m, v = a[q - 1] + (a[q] - a[q - 1]) * f1, nz = j < m ? (rnd() - .5) * (cl.h - cl.l) * .35 : 0; out.push(Math.max(cl.l, Math.min(cl.h, v + nz))); } } return out; };
    const seg = (x0, y0, x1, y1) => { hg.strokeStyle = y1 <= y0 ? upC : dnC; hg.lineWidth = 1.5 * dpr; hg.beginPath(); hg.moveTo(x0, y0); hg.lineTo(x1, y1); hg.stroke(); };
    if (Hm.rebuild) {
      hg.fillStyle = bgc; hg.fillRect(0, 0, Wp, Hp); const cw = Math.max(1.5, R.colMs * ppmP + .8);
      for (const cl of cols) { const xp = Wp - (now - cl.t) * ppmP; if (xp < -cw) continue; paintCol(xp, cw, cl); }
      { let px0 = null; for (const cl of cols) { const xp = Wp - (now - cl.t) * ppmP; if (xp < 0) continue; if (cl.h != null) { const pts = pathOf(cl), nq = pts.length - 1; if (px0) seg(px0[0], px0[1], xp, yP(pts[0])); for (let q = 1; q <= nq; q++) seg(xp + cw * (q - 1) / nq, yP(pts[q - 1]), xp + cw * q / nq, yP(pts[q])); px0 = [xp + cw, yP(pts[nq])]; } else { const y = yP(cl.mid); if (px0) seg(px0[0], px0[1], xp, y); px0 = [xp, y]; } } }
      if (c.hmTrades !== false) for (const t of R.trades) { const xp = Wp - (now - t.t) * ppmP; if (xp >= 0) dot(xp, t); }
      Hm.rebuild = false; Hm.lastT = now; Hm.carry = 0; Hm.prevMid = mid; Hm.depth = depth; Hm.win = win; Hm.tIdx = R.trades.length;
    } else if (!frozen) {
      let dx = (now - Hm.lastT) * ppmP + Hm.carry; const ix = Math.floor(dx); Hm.carry = dx - ix;
      if (ix >= 1) {
        hg.globalCompositeOperation = 'copy'; hg.drawImage(Hm.off, -ix, 0); hg.globalCompositeOperation = 'source-over'; hg.fillStyle = bgc; hg.fillRect(Wp - ix, 0, ix, Hp);
        paintCol(Wp - ix, ix + 1, last);
        if (last.h != null) { const pts = pathOf(last), nq = pts.length - 1, cw2 = ix + 1; for (let q = 1; q <= nq; q++) seg(Wp - ix + cw2 * (q - 1) / nq, yP(pts[q - 1]), Wp - ix + cw2 * q / nq, yP(pts[q])); } else seg(Wp - ix, yP(Hm.prevMid), Wp, yP(mid)); Hm.prevMid = mid; Hm.lastT = now;
        if (c.hmTrades !== false) { const arr = R.trades; if (Hm.tIdx > arr.length) Hm.tIdx = Math.max(0, arr.length - 50); for (let i = Hm.tIdx; i < arr.length; i++) dot(Wp - Math.min(ix, (now - arr[i].t) * ppmP), arr[i]); Hm.tIdx = arr.length; }
      }
    }
    g.drawImage(Hm.off, 0, 0, Wp, Hp, axisW, topH, W, H);
    if (c.hmHeat !== false && W > 420) { const lx0 = axisW + 12, ly0 = topH + 10, lg = g.createLinearGradient(lx0 + 84, 0, lx0 + 194, 0); [60, 120, 190, 255].forEach((q, i) => lg.addColorStop(i / 3, `rgb(${LUT[q].join(',')})`));   // heat scale legend (like the design)
      g.fillStyle = 'rgba(17,17,17,.85)'; g.strokeStyle = '#262626'; g.beginPath(); g.roundRect(lx0, ly0, 262, 26, 8); g.fill(); g.stroke(); g.font = `600 10px ${UI()}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#c8c8c8'; g.fillText('Heat scale', lx0 + 10, ly0 + 13); g.fillStyle = lg; g.beginPath(); g.roundRect(lx0 + 84, ly0 + 10, 110, 6, 3); g.fill(); g.fillStyle = '#8a8a8a'; g.fillText('low  >  high', lx0 + 204, ly0 + 13); }
    // price axis
    g.fillStyle = '#121a23'; g.fillRect(W, topH, axR, H); g.fillStyle = css('--dim'); g.font = `10px ${MONO()}`; g.textAlign = 'left'; const d = dec(st), nl = Math.max(4, Math.floor(H / 30));
    g.strokeStyle = 'rgba(255,255,255,.06)'; for (let i = 0; i <= nl; i++) { const p = top - (top - bot) * i / nl, y = topH + Math.min(H - 7, Math.max(7, (top - p) / (top - bot) * H)); g.fillText(p.toFixed(d), W + 8, y); g.beginPath(); g.moveTo(axisW, y); g.lineTo(axisW + W, y); g.stroke(); }
    const ly = topH + (top - (R.last || mid)) / (top - bot) * H; g.fillStyle = '#06b6d4'; g.fillRect(W, ly - 8, axR - 1, 16); g.fillStyle = '#04121c'; g.font = `700 11px ${MONO()}`; g.fillText((R.last || mid).toFixed(d), W + 8, ly); g.strokeStyle = 'rgba(6,182,212,.55)'; g.beginPath(); g.moveTo(axisW, ly); g.lineTo(W, ly); g.stroke();
    // time axis labels
    g.fillStyle = css('--dim'); g.font = `10px ${UI()}`; g.textAlign = 'left'; for (let i = 0; i < 10; i++) { const t = now - win * (1 - i / 9.5), x = axisW + W * i / 9.5; g.fillText(new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), x + 4, topH - 13); g.strokeStyle = 'rgba(255,255,255,.16)'; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(x, topH); g.lineTo(x, topH + H); g.stroke(); g.setLineDash([]); }
    R.hmGeo = { botH, axisW, axR, topH, W, H, ladW, w, h, top, bot, win, now, st, ppm, ppx: (top - bot) / H, live: null };
    // crosshair (mouse over the map)
    const hv = R.hmHover; R.hmHoverP = null;
    if (hv && hv.x > axisW && hv.x < axisW + W && hv.y > topH && hv.y < topH + H) {
      const hp = top - (hv.y - topH) / H * (top - bot), ht = now - (axisW + W - hv.x) / ppm; R.hmHoverP = hp;
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(axisW, hv.y); g.lineTo(axisW + W, hv.y); g.moveTo(hv.x, topH); g.lineTo(hv.x, topH + H); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#e5e7eb'; g.fillRect(W, hv.y - 8, axR - 1, 16); g.fillStyle = '#0b0f14'; g.font = `700 11px ${MONO()}`; g.textAlign = 'left'; g.fillText(hp.toFixed(d), W + 8, hv.y);
      g.fillStyle = 'rgba(8,12,18,.9)'; g.fillRect(hv.x + 6, topH + 4, 70, 14); g.fillStyle = '#e5e7eb'; g.font = `10px ${MONO()}`; g.textAlign = 'left'; g.fillText(new Date(ht).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), hv.x + 10, topH + 11);
    }
    if (V.tOff !== 0 || V.pc != null || V.zT !== 1 || V.zR !== 1) { const bx = axisW + W - 118, by = topH + 6; R.hmGeo.live = [bx, by, 112, 20]; g.fillStyle = 'rgba(163,230,53,.92)'; g.beginPath(); g.roundRect(bx, by, 112, 20, 6); g.fill(); g.fillStyle = '#10200a'; g.font = `700 10px ${UI()}`; g.textAlign = 'center'; g.fillText(V.tOff !== 0 ? 'BACK TO LIVE >>' : 'RESET VIEW', bx + 56, by + 10); }
    // volume bars + CVD line under the map (like Bookmap)
    if (botH || volOn) {
      const y0 = topH + H, vh = 0, nb = Math.max(24, Math.floor(W / 6)), bw = W / nb, t0 = now - win, bvB = new Float64Array(nb), bvS = new Float64Array(nb), dl = new Float64Array(nb); let any = false;
      if (botH) { g.fillStyle = 'rgba(10,16,24,1)'; g.fillRect(axisW, y0, W, botH); } g.strokeStyle = botH ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,0)'; g.beginPath(); g.moveTo(axisW, y0 + .5); g.lineTo(axisW + W, y0 + .5); g.moveTo(axisW, y0 + vh + .5); g.lineTo(axisW + W, y0 + vh + .5); g.stroke();
      for (const t of R.trades) { if (t.t < t0 || t.t > now) continue; const bi = Math.min(nb - 1, Math.floor((t.t - t0) / win * nb)); t.buy ? bvB[bi] += t.q : bvS[bi] += t.q; dl[bi] += t.buy ? t.q : -t.q; any = true; }
      let vm = 1e-9; for (let i = 0; i < nb; i++) vm = Math.max(vm, bvB[i] + bvS[i]);
      if (volOn) for (let i = 0; i < nb; i++) { const hb = bvB[i] / vm * 48, hs = bvS[i] / vm * 48, x = axisW + i * bw; g.fillStyle = 'rgba(46,190,100,.85)'; g.fillRect(x, y0 + vh - 3 - hb, Math.max(1, bw - 1), hb); g.fillStyle = 'rgba(224,60,50,.85)'; g.fillRect(x, y0 + vh - 3 - hb - hs, Math.max(1, bw - 1), hs); }
      let acc = 0; if (botH) { const cy1 = y0 + 16, cy2 = y0 + botH - 6; const pts = []; for (let i = 0; i < nb; i++) { acc += dl[i]; pts.push(acc); } const mn = Math.min(0, ...pts), mx = Math.max(0, ...pts), yy = v => cy2 - (v - mn) / Math.max(1e-9, mx - mn) * (cy2 - cy1);
      g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(axisW, yy(0)); g.lineTo(axisW + W, yy(0)); g.stroke();
      { const z = yy(0); pts.forEach((v, i) => { const x = axisW + i * bw, y = yy(v); g.fillStyle = v >= 0 ? `rgba(${cUp},.85)` : `rgba(${cDn},.85)`; g.fillRect(x, Math.min(y, z), Math.max(1, bw - 1), Math.max(1, Math.abs(z - y))); }); }
      } g.font = `700 10px ${UI()}`; g.fillStyle = css('--dim'); g.textAlign = 'left'; if (volOn) g.fillText('VOLUME', axisW + 6, y0 - 50); if (botH) g.fillText('CVD  ' + (acc >= 0 ? '+' : '-') + nf(Math.abs(acc)), axisW + 6, y0 + 10);
      if (!any && botH) { g.fillStyle = css('--dim'); g.textAlign = 'center'; g.fillText('no trades in this window yet', axisW + W / 2, y0 + botH / 2); }
      g.fillStyle = '#121a23'; g.fillRect(W, y0, axR, botH);
    }
    // key levels: GEX (call wall, put wall, gamma flip, ...) + an ESTIMATED "HF zone" = where most volume traded in this window. Small fixed markers, they do not move with the map.
    loadGex(); const lv = [];
    if (c.gexOn !== false) for (const l of (R.gex || [])) { const nm = String(l.name || ''), isP = /put/i.test(nm), isC = /call/i.test(nm), isF = /flip|zero/i.test(nm); if ((isP && c.gxPut === false) || (isC && c.gxCall === false) || (isF && c.gxFlip === false) || (!isP && !isC && !isF && c.gxOther === false)) continue; lv.push({ name: nm, price: l.price, col: isP ? '#22c55e' : isC ? '#ef4444' : isF ? '#facc15' : '#ff8c1e' }); }
    if (c.gxOther !== false && R.svp && R.svp.size > 4) { const arr = []; let tot = 0; R.svp.forEach((v, t) => { const p = t * R.base; if (p > top || p < bot) return; const q = v.b + v.s; tot += q; arr.push([p, q]); });
      if (arr.length > 4 && tot > 0) { arr.sort((x, y) => x[0] - y[0]); let pi = 0; arr.forEach((x, i) => { if (x[1] > arr[pi][1]) pi = i; }); let lo = pi, hi = pi, acc = arr[pi][1]; while (acc < tot * .5 && (lo > 0 || hi < arr.length - 1)) { const l = lo > 0 ? arr[lo - 1][1] : -1, r = hi < arr.length - 1 ? arr[hi + 1][1] : -1; if (l >= r) { lo--; acc += l; } else { hi++; acc += r; } } lv.push({ name: 'HF ZONE est.', price: arr[pi][0], lo: arr[lo][0], hi: arr[hi][0], col: '#c58bff' }); } }
    R.lv = lv.sort((x, y) => y.price - x.price);
    if (lv.length) { g.save(); g.beginPath(); g.rect(axisW, topH, W, H); g.clip(); g.font = `700 10px ${UI()}`; g.textAlign = 'left';
      let gi = 0; const slotX = [.2, .42, .64, .84];
      for (const l of lv) { if (l.lo != null) { const y1 = topH + (top - l.hi) / (top - bot) * H, y2 = topH + (top - l.lo) / (top - bot) * H; g.fillStyle = l.col; g.fillRect(axisW + W - 5, y1, 4, Math.max(3, y2 - y1)); }
        if (l.price > top || l.price < bot) continue; const y = topH + (top - l.price) / (top - bot) * H, txt = String(l.name).toUpperCase() + '  ' + l.price.toFixed(d), tw = g.measureText(txt).width + 18, bx = axisW + W * slotX[gi % 4] - tw / 2; let above = gi % 2 === 0; if (above && y - 40 < topH + 2) above = false; else if (!above && y + 42 > topH + H) above = true; const by = above ? y - 40 : y + 18; gi++;
        g.fillStyle = l.col; g.fillRect(bx + tw / 2 - 1, above ? y - 18 : y, 2, 18); g.beginPath(); g.arc(bx + tw / 2, y, 3.5, 0, 6.3); g.fill();
        g.fillStyle = '#0c0c0c'; g.strokeStyle = l.col; g.lineWidth = 1; g.beginPath(); g.roundRect(bx, by, tw, 22, 4); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(txt, bx + 9, by + 11); }
      g.restore(); }
    // big resting orders (walls)
    if (c.bpRest !== false && R.src !== 'est') { const lim = cap * (c.bpRestPct || 70) / 100, wl = []; for (const x of last.b) if (x[1] >= lim && x[0] > bot && x[0] < top) wl.push([x, 1]); for (const x of last.a) if (x[1] >= lim && x[0] > bot && x[0] < top) wl.push([x, 0]);
      wl.sort((a, b) => b[0][1] - a[0][1]); g.font = `700 10px ${MONO()}`; g.textAlign = 'right'; for (const [x, isB] of wl.slice(0, 8)) { const y = topH + (top - x[0]) / (top - bot) * H, t = (isB ? 'BID ' : 'ASK ') + nf(x[1]); const tw = g.measureText(t).width + 10; g.fillStyle = isB ? 'rgba(22,163,74,.85)' : 'rgba(220,38,38,.85)'; g.fillRect(axisW + W - tw - 4, y - 7, tw, 14); g.fillStyle = '#fff'; g.fillText(t, axisW + W - 9, y); } }
    // big players list (advanced panel)
    { const el = $('.fl-bigs'); if (el && (!R.bigListAt || performance.now() - R.bigListAt > 1000)) { R.bigListAt = performance.now(); const bt = bigT; const rows = bt > 0 ? R.trades.filter(t => t.q >= bt).slice(-12).reverse() : []; el.innerHTML = rows.length ? rows.map(t => `<div class="${t.buy ? 'up' : 'down'}">${new Date(t.t).toLocaleTimeString()} &nbsp; ${t.buy ? 'BUY ' : 'SELL'} ${nf(t.q)} @ ${t.p.toFixed(d)}</div>`).join('') : '<span class="dim">No big trades yet. Needs live or simulated trades (not the estimated source). Big = at least ' + (bt ? nf(bt) : 'auto') + '.</span>'; } }
    if (ladW > 0) drawDOM(g, w, h, ladW, topH, H, st, d, c, top, depth * 2, R.last || mid);
  }
  // DOM like Bookmap: rows sit exactly on the same price rows as the map. Columns can be ordered / hidden in ADVANCED.
  const DOMDEF = ['BUY', 'SELL', 'BID', 'PR', 'ASK', 'CVP'], DOMW = { PR: 1.3, SVP: 1.15, CVP: 1.25, BUY: .85, SELL: .85, BID: 1.05, ASK: 1.05 };
  function drawDOM(g, w, h, ladW, topH, H, st, d, c, top, N, px) {
    const est = R.src === 'est', lx = w - ladW, rh = H / N, bk = R.book, heat = c.domLook === 'heat', txt = rh >= 10, key = p => Math.floor(p / st + 1e-6);
    g.fillStyle = '#121a23'; g.fillRect(lx, 0, ladW, h); g.strokeStyle = css('--line2'); g.beginPath(); g.moveTo(lx + .5, 0); g.lineTo(lx + .5, h); g.stroke();
    const seen = new Set(), slots = [0, 1, 2, 3, 4, 5].map(i => c['domC' + i] || DOMDEF[i]).filter(x => { if (!x || x === 'none' || !DOMW[x] || seen.has(x) ) return false; seen.add(x); return true; });
    const tot = slots.reduce((a, x) => a + DOMW[x], 0); let ax = lx; const cx = {}; slots.forEach(x => { const cw = ladW * DOMW[x] / tot; cx[x] = [ax, cw]; ax += cw; });
    g.font = `700 10px ${UI()}`; g.fillStyle = css('--dim'); g.textAlign = 'center'; g.textBaseline = 'middle'; slots.forEach(x => g.fillText(est && (x === 'BID' || x === 'ASK') ? x + '*' : x, cx[x][0] + cx[x][1] / 2, topH / 2));
    const bm = new Map(), am = new Map(); bk.b.forEach(x => bm.set(key(x[0]), (bm.get(key(x[0])) || 0) + x[1])); bk.a.forEach(x => am.set(key(x[0]), (am.get(key(x[0])) || 0) + x[1]));
    const svpAt = k => { let b = 0, s = 0; const t0 = Math.ceil(k * st / R.base - 1e-6), t1 = Math.ceil((k + 1) * st / R.base - 1e-6) - 1; for (let t = t0; t <= t1; t++) { const v = R.svp.get(t); if (v) { b += v.b; s += v.s; } } return [b, s]; };
    const kTop = Math.round(top / st) - 1, rows = []; let mx = 1e-9, mv = 1e-9, mt = 1e-9;
    for (let i = 0; i < N; i++) { const k = kTop - i, b = bm.get(k) || 0, a = am.get(k) || 0, [vb, vs] = svpAt(k); rows.push({ k, b, a, vb, vs }); mx = Math.max(mx, b, a); mv = Math.max(mv, vb, vs); mt = Math.max(mt, vb + vs); }
    const ramp = f => { const q = (DLUT || (DLUT = lut('bookmap')))[Math.round(Math.min(1, Math.pow(f, .7)) * 255)]; return `rgb(${q[0]},${q[1]},${q[2]})`; };
    const bb = bk.b[0] ? key(bk.b[0][0]) : null, ba = bk.a[0] ? key(bk.a[0][0]) : null, lastK = key(px), hovK = R.hmHoverP != null ? key(R.hmHoverP) : null, fs = clamp(Math.floor(rh - 3), 8, 12); g.font = `${fs}px ${MONO()}`;
    const pocK = rows.reduce((m, r) => (r.vb + r.vs > (m ? m.vb + m.vs : 0) ? r : m), null);
    rows.forEach((r, i) => { const y = topH + i * rh, cy = y + rh / 2, hh = Math.max(1, rh - 1), isLast = r.k === lastK;
      if (i % 2) { g.fillStyle = 'rgba(255,255,255,.02)'; g.fillRect(lx, y, ladW, rh); }
      if (cx.CVP) { const [x0, cw] = cx.CVP, v = r.vb + r.vs; if (v > 0) { const wt = v / mt * (cw - 4), wb = wt * r.vb / v; g.fillStyle = 'rgba(46,190,100,.9)'; g.fillRect(x0 + 2, y + 1, wb, hh - 1); g.fillStyle = 'rgba(224,60,50,.9)'; g.fillRect(x0 + 2 + wb, y + 1, wt - wb, hh - 1); if (txt && cw > 70) { g.fillStyle = '#e5e7eb'; g.textAlign = 'right'; g.fillText(nf(v), x0 + cw - 3, cy); } } }
      if (cx.SVP) { const [x0, cw] = cx.SVP, v = r.vb + r.vs; if (v > 0) { g.fillStyle = pocK && r.k === pocK.k ? 'rgba(251,191,36,.6)' : 'rgba(120,140,170,.38)'; g.fillRect(x0 + 2, y + 1, v / mt * (cw - 4), hh - 1); if (txt) { g.fillStyle = css('--text'); g.textAlign = 'right'; g.fillText(nf(v), x0 + cw - 3, cy); } } }
      if (cx.BUY && r.vb > 0) { const [x0, cw] = cx.BUY; g.fillStyle = `rgba(34,197,94,${.1 + .5 * r.vb / mv})`; g.fillRect(x0 + 1, y + 1, cw - 2, hh - 1); if (txt) { g.fillStyle = '#9af0b6'; g.textAlign = 'right'; g.fillText(nf(r.vb), x0 + cw - 3, cy); } }
      if (cx.SELL && r.vs > 0) { const [x0, cw] = cx.SELL; g.fillStyle = `rgba(239,68,68,${.1 + .5 * r.vs / mv})`; g.fillRect(x0 + 1, y + 1, cw - 2, hh - 1); if (txt) { g.fillStyle = '#f4a3a3'; g.textAlign = 'right'; g.fillText(nf(r.vs), x0 + cw - 3, cy); } }
      for (const [side, val] of [['BID', r.b], ['ASK', r.a]]) { if (!cx[side] || val <= 0) continue; const [x0, cw] = cx[side], f = val / mx, isB = side === 'BID';
        if (heat) { g.fillStyle = ramp(f); g.fillRect(x0 + 1, y + 1, cw - 2, hh - 1); g.fillStyle = f > .22 ? '#0b0b0b' : '#cfe0ff'; }
        else { g.fillStyle = isB ? '#16a34a' : '#c0392b'; g.fillRect(x0, y, cw, rh); g.fillStyle = isB ? `rgba(110,240,150,${.25 + .55 * f})` : `rgba(255,120,100,${.25 + .55 * f})`; const bw = f * (cw - 2); g.fillRect(isB ? x0 + cw - 1 - bw : x0 + 1, y + 1, bw, hh - 1); g.fillStyle = '#fff'; }
        if (txt) { g.textAlign = isB ? 'right' : 'left'; g.fillText(nf(val), isB ? x0 + cw - 4 : x0 + 4, cy); } }
      if (cx.PR) { const [x0, cw] = cx.PR; g.fillStyle = isLast ? '#06b6d4' : '#101a24'; g.fillRect(x0 + 1, y + 1, cw - 2, hh - 1); g.fillStyle = isLast ? '#04121c' : css('--text'); g.font = (isLast ? '700 ' : '') + `${fs}px ${MONO()}`; g.textAlign = 'center'; g.fillText((r.k * st).toFixed(d), x0 + cw / 2, cy); g.font = `${fs}px ${MONO()}`; }
      if (r.k === bb) { g.fillStyle = '#22c55e'; g.fillRect(lx, y + 1, 3, hh - 1); } if (r.k === ba) { g.fillStyle = '#ef4444'; g.fillRect(lx, y + 1, 3, hh - 1); }
      if (r.k === hovK) { g.fillStyle = 'rgba(255,255,255,.13)'; g.fillRect(lx, y, ladW, rh); }
      if (isLast) { g.strokeStyle = '#06b6d4'; g.lineWidth = 1; g.strokeRect(lx + 1.5, y + .5, ladW - 3, rh - 1); } });
    // below the rows: bid/ask balance + round CVD gauge
    const y0 = topH + H, room = h - y0;
    const KL = c.gxList !== false && R.lv && R.lv.length ? R.lv : null;
    if (KL && room > 70) { const nR = Math.min(KL.length, Math.floor((room - 34) / 22)); g.textBaseline = 'middle'; g.font = `700 10px ${UI()}`; g.fillStyle = css('--text'); g.textAlign = 'left'; g.fillText('KEY LEVELS', lx + 10, y0 + 14); g.textAlign = 'right'; g.fillStyle = css('--dim'); g.fillText(est ? 'estimated' : '', lx + ladW - 10, y0 + 14);
      KL.slice(0, nR).forEach((l, i) => { const yy = y0 + 34 + i * 22; g.fillStyle = l.col; g.fillRect(lx + 10, yy - 7, 4, 14); g.font = `700 10px ${UI()}`; g.textAlign = 'left'; g.fillText(String(l.name).toUpperCase(), lx + 20, yy); g.font = `600 11px ${MONO()}`; g.fillStyle = '#f2f2f2'; g.textAlign = 'right'; g.fillText(l.price.toFixed(d), lx + ladW - 70, yy); g.fillStyle = css('--dim'); const df = l.price - px; g.fillText((df >= 0 ? '+' : '-') + Math.abs(df).toFixed(d > 2 ? 2 : d), lx + ladW - 10, yy); }); }
    else if (room > 60) {
      const sb = rows.reduce((a, r) => a + r.b, 0), sa = rows.reduce((a, r) => a + r.a, 0), rt = sb / Math.max(1e-9, sa + sb);
      if (!est) { g.fillStyle = 'rgba(239,68,68,.65)'; g.fillRect(lx + 8, y0 + 6, (ladW - 16) * (1 - rt), 5); g.fillStyle = 'rgba(34,197,94,.65)'; g.fillRect(lx + 8 + (ladW - 16) * (1 - rt), y0 + 6, (ladW - 16) * rt, 5); }
      const cm = Math.max(1, ...R.trades.slice(-2000).map(t => t.q)) * 60, cv = clamp(R.cvd / cm, -1, 1), gx = lx + ladW / 2, gy = y0 + room / 2 + 6, gr = Math.min(30, room / 2 - 14);
      g.lineWidth = 6; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(gx, gy, gr, Math.PI * .8, Math.PI * 2.2); g.stroke();
      g.strokeStyle = cv >= 0 ? '#22c55e' : '#ef4444'; g.beginPath(); g.arc(gx, gy, gr, Math.PI * 1.5, Math.PI * 1.5 + cv * Math.PI * .7, cv < 0); g.stroke(); g.lineCap = 'butt'; g.lineWidth = 1;
      g.textAlign = 'center'; g.font = `700 9px ${UI()}`; g.fillStyle = css('--dim'); g.fillText('CVD', gx, gy - 6); g.font = `700 12px ${MONO()}`; g.fillStyle = css('--text'); g.fillText((R.cvd >= 0 ? '' : '-') + nf(Math.abs(R.cvd)), gx, gy + 8);
      g.font = `10px ${UI()}`; g.fillStyle = css('--dim'); g.textAlign = 'left'; g.fillText(`rows ${st.toFixed(d)}   amber = most volume${est ? '' : '   green / red edge = best bid / ask'}`, lx + 8, h - 5);
    }
  }

  // ================================================================ UI
  function advHTML(c, opts) {
    const ck = (k, l, d) => `<label class="fl-i"><input type="checkbox" data-h="${k}" ${(c[k] == null ? d : c[k]) ? 'checked' : ''}> ${l}</label>`, nm = (k, l, d, a, b, st) => `<label class="fl-i">${l} <input type="number" data-h="${k}" min="${a}" max="${b}" step="${st}" value="${c[k] == null ? d : c[k]}"></label>`;
    return `<details class="fl-cust fl-adv"><summary>ADVANCED: BIG PLAYERS, GEX, DOM</summary><div class="fl-grid" style="display:block">
      <div class="fp-body">${ck('bpOn', 'Show big trades as bubbles (green = buyers, red = sellers)', true)}
      <label class="fl-i">Big trade is <select data-h="bpMode">${opts([['auto', 'Automatic (top % of recent trades)'], ['abs', 'A fixed size']], c.bpMode || 'auto')}</select></label>
      ${nm('bpPct', 'Top % (auto)', 70, 30, 99.9, 0.5)}${nm('bpMin', 'Fixed size (units)', 1, 0, 100000, 0.1)}${nm('bpScale', 'Bubble size', 1, 0.4, 3, 0.1)}
      ${ck('bpRest', 'Tag big resting orders (walls) on the map', true)}${nm('bpRestPct', 'Wall is at least % of the biggest', 70, 20, 100, 5)}
      ${ck('hmHeat', 'Show the liquidity heat background (like Bookmap)', true)}
      ${ck('gexOn', 'Show GEX levels (call wall, put wall, gamma flip) on the map', true)}
      ${ck('domOn', 'Show the DOM', true)}<label class="fl-i">DOM look <select data-h="domLook">${opts([['bars', 'Bars (like Bookmap)'], ['heat', 'Heat colours (red = most liquidity)']], c.domLook || 'bars')}</select></label>
      ${[0, 1, 2, 3, 4, 5].map(i => `<label class="fl-i">DOM column ${i + 1} <select data-h="domC${i}">${opts([['none', '(none)'], ['BUY', 'BUY'], ['SELL', 'SELL'], ['BID', 'BID'], ['PR', 'PRICE'], ['ASK', 'ASK'], ['CVP', 'CVP (volume profile)'], ['SVP', 'SVP (total volume)']], c['domC' + i] || DOMDEF[i])}</select></label>`).join('')}
      ${nm('domW', 'DOM width (px)', 350, 200, 520, 10)}
      <label class="fl-i">Buy / positive colour <input type="color" data-h="colUp" value="${c.colUp || '#22c55e'}"></label><label class="fl-i">Sell / negative colour <input type="color" data-h="colDn" value="${c.colDn || '#ef4444'}"></label>${ck('bpLabels', 'Show the size inside big bubbles', true)}</div>
      <div class="fp-pre"><b>BIG PLAYERS (latest big trades)</b></div><div class="fl-bigs" style="font:11px var(--mono);padding:4px 12px 8px;max-height:150px;overflow:auto"></div></div></details>`;
  }
  const SETKEYS = ['hmMap', 'hmContrast', 'hmFloor', 'hmSecs', 'hmHeat', 'gxCall', 'gxPut', 'gxFlip', 'gxOther', 'gxList', 'bpOn', 'bpPct', 'bpScale', 'bpLabels', 'colUp', 'colDn', 'hmCvd', 'hmVol', 'domOn', 'domW', 'domLook', 'hmRow', 'hmTrades', 'gexOn'];
  function drawerHTML(c, opts) {
    const row = (l, x) => `<div class="fd-r"><label>${l}</label>${x}</div>`, ck = (k, d) => `<input type="checkbox" data-d="${k}" ${(c[k] == null ? d : c[k]) ? 'checked' : ''}>`, rg = (k, a, b2, s, v) => `<input type="range" data-d="${k}" min="${a}" max="${b2}" step="${s}" value="${v}">`, sl = (k, arr, cur) => `<select data-d="${k}">${opts(arr, cur)}</select>`, col = (k, d) => `<input type="color" data-d="${k}" value="${c[k] || d}">`, sec = (t, rs) => `<div class="fd-s"><div class="fd-t">${t}</div>${rs.join('')}</div>`;
    return `<div class="fd-h"><b>SETTINGS</b><button class="fd-x" aria-label="Close settings">x</button></div>`
      + sec('HEAT MAP', [row('Colour scheme', sl('hmMap', [['yor', 'Yellow, orange, red'], ['bookmap', 'Bookmap (blue)'], ['inferno', 'Inferno'], ['ice', 'Ice'], ['green', 'Matrix'], ['gray', 'Gray']], c.hmMap || 'yor')), row('Show the heat', ck('hmHeat', true)), row('Contrast', rg('hmContrast', .3, 3, .05, c.hmContrast || 1)), row('Noise cut', rg('hmFloor', 0, .5, .01, c.hmFloor == null ? .35 : c.hmFloor)), row('Time shown', sl('hmSecs', [[60, '1 min'], [300, '5 min'], [1800, '30 min'], [7200, '2 hours'], [21600, '6 hours']], c.hmSecs || 300))])
      + sec('GAMMA & LEVELS', [row('Show levels on the map', ck('gexOn', true)), row('Call wall', ck('gxCall', true)), row('Put wall', ck('gxPut', true)), row('Gamma flip', ck('gxFlip', true)), row('Other levels + HF zone (est.)', ck('gxOther', true)), row('Key levels list', ck('gxList', true))])
      + sec('BUBBLES', [row('Show bubbles', ck('bpOn', true)), row('More bubbles', rg('bpN', 1, 60, 1, 100 - (c.bpPct || 70))), row('Bubble size', rg('bpScale', .3, 3, .1, c.bpScale || 1)), row('Show size inside', ck('bpLabels', true)), row('Buy colour', col('colUp', '#22c55e')), row('Sell colour', col('colDn', '#ef4444'))])
      + sec('CVD & VOLUME', [row('Show CVD', ck('hmCvd', true)), row('Show volume', ck('hmVol', true)), row('Show trades', ck('hmTrades', true))])
      + sec('DOM LADDER', [row('Show the DOM', ck('domOn', true)), row('DOM look', sl('domLook', [['bars', 'Bars'], ['heat', 'Heat colours']], c.domLook || 'bars')), row('DOM width', rg('domW', 200, 520, 10, c.domW || 350))])
      + sec('CHART', [row('Zoom', sl('hmRow', [[28, 'very close'], [22, 'close'], [18, 'normal'], [12, 'fine'], [9, 'very fine']], c.hmRow || 12))])
      + `<div class="fd-b"><button class="fd-reset mini">RESET</button><button class="fd-ok mini on">CLOSE</button></div>`;
  }
  function pane(kind) {
    const el = $('#tab-' + kind); if (!el || el.dataset.built) return; el.dataset.built = 1; const c = cfg();
    const opts = (arr, cur) => arr.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
    const extra = kind === 'fp'
      ? `Bar <select class="fl-bar">${opts([[15, '15 s'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [900, '15 min']], c.fpSecs)}</select>
         Price step <select class="fl-step">${opts([['auto', 'Auto'], [1, 'x1 (tick)'], [2, 'x2'], [4, 'x4'], [5, 'x5'], [10, 'x10'], [20, 'x20'], [50, 'x50'], [100, 'x100']], R.step || 'auto')}</select>
         Imbalance <select class="fl-imb">${opts([[150, '150%'], [200, '200%'], [300, '300%'], [400, '400%'], [500, '500%']], c.fpImb)}</select>
         Cells <select class="fl-mode">${opts([['bidask', 'Bid x Ask'], ['delta', 'Delta only'], ['volume', 'Volume only'], ['dv', 'Delta left, Volume right'], ['vd', 'Volume left, Delta right'], ['profile', 'Volume bars']], FPC.mode)}</select>
         <label><input type="checkbox" class="fl-nums" ${c.fpNums !== false ? 'checked' : ''}> numbers</label> <label><input type="checkbox" class="fl-delta" ${c.fpDelta !== false ? 'checked' : ''}> delta</label>`
      : `<span class="dim">Wheel = time zoom, Shift+wheel = price zoom, drag = move, drag the edge of the DOM or CVD panel = resize, double-click = live.</span> Zoom <select class="fl-depth">${opts([[28, 'very close'], [22, 'close'], [18, 'normal'], [12, 'fine (like Bookmap)'], [9, 'very fine']], c.hmRow || 12)}</select>
         Time <select class="fl-win">${opts([[60, '1 min'], [300, '5 min'], [1800, '30 min'], [7200, '2 hours'], [21600, '6 hours']], c.hmSecs)}</select>
         Colour <select class="fl-map">${opts([['yor', 'Yellow, orange, red (default)'], ['bookmap', 'Bookmap (blue, yellow, orange, red)'], ['inferno', 'Inferno'], ['ice', 'Ice'], ['green', 'Matrix'], ['gray', 'Gray']], c.hmMap)}</select>
         Contrast <input type="range" class="fl-con" min="0.3" max="3" step="0.05" value="${c.hmContrast || 1}"> Noise cut <input type="range" class="fl-flo" min="0" max="0.5" step="0.01" value="${c.hmFloor == null ? .12 : c.hmFloor}" title="Hide small orders so only the big walls glow"> More bubbles <input type="range" class="fl-bpn" min="1" max="60" step="1" value="${100 - (c.bpPct || 70)}" title="Slide right = more bubbles per minute"> Bubble size <input type="range" class="fl-bub" min="0.3" max="3" step="0.1" value="${c.bpScale || 1}" title="Make bubbles bigger or smaller"> <label><input type="checkbox" class="fl-num" ${c.bpLabels === true ? 'checked' : ''}> numbers</label> <label><input type="checkbox" class="fl-vol" ${c.hmVol !== false ? 'checked' : ''}> volume</label> <label><input type="checkbox" class="fl-cvd" ${c.hmCvd !== false ? 'checked' : ''}> CVD</label> <label><input type="checkbox" class="fl-tr" ${c.hmTrades !== false ? 'checked' : ''}> trades</label> <button class="fl-set mini on">SETTINGS</button>`;
    el.innerHTML = `<div class="controls fl-ctl">Source <select class="fl-src"><option value="live">Live: Binance (real trades + order book)</option><option value="est">${kind === 'hm' ? 'Volume heat from 1m candles (estimated, works for NQ/ES)' : 'Estimated from 1m candles (not real)'}</option><option value="demo">Simulated demo</option></select>
      Symbol <input class="fl-sym" size="9" value="" placeholder="btcusdt" title="Binance symbol: btcusdt, ethusdt, solusdt..."> <button class="fl-go on">START</button><button class="fl-stop">STOP</button> <span class="fl-status dim"></span> <span class="fl-spd"></span></div>
      <div class="controls fl-ctl">${extra}</div>${kind === 'fp' ? '<details class="fl-cust"><summary>CUSTOMIZE FOOTPRINT</summary><div class="fl-grid"></div></details>' : advHTML(c, opts)}<canvas id="c-${kind}" class="fl-cv"></canvas>${kind === 'hm' ? '<div class="fl-drawer" hidden></div>' : ''}`;
    $('.fl-go', el).onclick = () => { R.tab = kind; sync(el); paneStatus(); start(); }; $('.fl-stop', el).onclick = () => stop();
    const on = (sel, ev, fn) => { const e = $(sel, el); if (e) e[ev] = fn; };
    on('.fl-bar', 'onchange', e => { setc('fpSecs', +e.target.value); if (R.run) { sync(el); start(); } });
    on('.fl-step', 'onchange', e => { R.step = e.target.value; R.bars.forEach(b => b.ag = null); });
    on('.fl-mode', 'onchange', e => { FPC.mode = e.target.value; saveFPC(); });
    on('.fl-imb', 'onchange', e => setc('fpImb', +e.target.value)); on('.fl-nums', 'onchange', e => setc('fpNums', e.target.checked)); on('.fl-delta', 'onchange', e => setc('fpDelta', e.target.checked));
    on('.fl-depth', 'onchange', e => { setc('hmRow', +e.target.value); R.hmH = 0; }); on('.fl-win', 'onchange', e => { setc('hmSecs', +e.target.value); if (R.hm) R.hm.rebuild = true; });
    on('.fl-map', 'onchange', e => setc('hmMap', e.target.value)); on('.fl-flo', 'oninput', e => { setc('hmFloor', +e.target.value); if (R.hm) R.hm.rebuild = true; }); on('.fl-con', 'oninput', e => { setc('hmContrast', +e.target.value); if (R.hm) R.hm.rebuild = true; }); on('.fl-bpn', 'oninput', e => { setc('bpPct', 100 - +e.target.value); R.bigAt = 0; if (R.hm) R.hm.rebuild = true; }); on('.fl-bub', 'oninput', e => { setc('bpScale', +e.target.value); if (R.hm) R.hm.rebuild = true; }); on('.fl-num', 'onchange', e => { setc('bpLabels', e.target.checked); if (R.hm) R.hm.rebuild = true; }); on('.fl-vol', 'onchange', e => setc('hmVol', e.target.checked)); on('.fl-cvd', 'onchange', e => setc('hmCvd', e.target.checked)); on('.fl-tr', 'onchange', e => { setc('hmTrades', e.target.checked); if (R.hm) R.hm.rebuild = true; });
    const adv = $('.fl-adv', el); if (adv) adv.addEventListener('input', e => { const t = e.target, k = t.dataset.h; if (!k) return; setc(k, t.type === 'checkbox' ? t.checked : (t.tagName === 'SELECT' || t.type === 'color') ? t.value : +t.value); R.bigAt = 0; if (k === 'gexOn') R.gexAt = 0; if (R.hm) R.hm.rebuild = true; });
    if (kind === 'hm') {
      const dw = $('.fl-drawer', el), build = () => { dw.innerHTML = drawerHTML(cfg(), opts); };
      $('.fl-set', el).onclick = () => { if (dw.hidden) build(); dw.hidden = !dw.hidden; };
      const apply = e => { const t = e.target, k = t.dataset.d; if (!k) return; let v = t.type === 'checkbox' ? t.checked : t.type === 'color' ? t.value : t.tagName === 'SELECT' ? (t.value === '' || isNaN(+t.value) ? t.value : +t.value) : +t.value; if (k === 'bpN') { setc('bpPct', 100 - v); } else setc(k, v); R.bigAt = 0; if (k === 'hmRow') R.hmH = 0; if (k === 'gexOn') R.gexAt = 0; if (R.hm) R.hm.rebuild = true; };
      dw.addEventListener('input', apply); dw.addEventListener('change', apply);
      dw.addEventListener('click', e => { const t = e.target.closest('button'); if (!t) return; if (t.classList.contains('fd-x') || t.classList.contains('fd-ok')) dw.hidden = true; else if (t.classList.contains('fd-reset')) { SETKEYS.forEach(k => setc(k, null)); R.gexAt = 0; if (R.hm) R.hm.rebuild = true; build(); } });
      const cv = $('#c-hm'); let dr = null; cv.style.cursor = 'crosshair';
      const inMap = x => R.hmGeo && x >= R.hmGeo.axisW && x < R.hmGeo.axisW + R.hmGeo.W, inDom = x => R.hmGeo && x > R.hmGeo.w - R.hmGeo.ladW;
      const V = () => R.view, view0 = () => { if (V().pc == null && R.hm) V().pc = R.hm.center; };
      cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(), x = e.clientX - r.left, up = e.deltaY < 0, G = R.hmGeo; if (!G) return;
        if (inDom(x)) { view0(); V().pc += (up ? 1 : -1) * G.st * 3; }
        else if (e.shiftKey || e.ctrlKey || x > G.axisW + G.W) V().zR = clamp(V().zR * (up ? .85 : 1.18), .2, 5);
        else V().zT = clamp(V().zT * (up ? .85 : 1.18), .15, 3); }, { passive: false });
      const edge = (lx, ly) => { const G = R.hmGeo; if (!G) return null; if (G.ladW > 0 && Math.abs(lx - (G.w - G.ladW)) <= 5) return 'rdom'; if (G.botH > 0 && Math.abs(ly - (G.topH + G.H)) <= 5 && lx < G.axisW + G.W) return 'rbot'; return null; };
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(); dr = { x: e.clientX, y: e.clientY, tOff: V().tOff, pc: null, mv: 0, lx: e.clientX - r.left, ly: e.clientY - r.top }; { const ed = edge(dr.lx, dr.ly); if (ed) { dr.mode = ed; dr.v0 = ed === 'rdom' ? R.hmGeo.ladW : R.hmGeo.botH; return; } } if (inMap(dr.lx)) { view0(); dr.pc = V().pc; dr.mode = 'map'; cv.style.cursor = 'grabbing'; } else if (inDom(dr.lx)) { view0(); dr.pc = V().pc; dr.mode = 'dom'; cv.style.cursor = 'ns-resize'; } else if (R.hmGeo && dr.lx >= R.hmGeo.axisW + R.hmGeo.W) { dr.zR = V().zR; dr.pc = V().pc == null ? 0 : V().pc; dr.mode = 'ax'; cv.style.cursor = 'ns-resize'; } });
      cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); R.hmHover = { x: e.clientX - r.left, y: e.clientY - r.top }; if (dr && (dr.mode === 'rdom' || dr.mode === 'rbot')) { dr.mv = 9; if (dr.mode === 'rdom') setc('domW', clamp(Math.round(dr.v0 - (e.clientX - dr.x)), 200, 700)); else setc('hmBotH', clamp(Math.round(dr.v0 - (e.clientY - dr.y)), 50, 500)); return; } if (!dr) { const ed = edge(R.hmHover.x, R.hmHover.y); cv.style.cursor = ed === 'rdom' ? 'col-resize' : ed === 'rbot' ? 'row-resize' : 'crosshair'; } if (!dr || dr.pc == null || !R.hmGeo) return; const G = R.hmGeo, dx = e.clientX - dr.x, dy = e.clientY - dr.y; dr.mv = Math.max(dr.mv, Math.abs(dx) + Math.abs(dy)); if (dr.mode === 'ax') V().zR = clamp(dr.zR * Math.exp(-dy / 160), .2, 5); else if (dr.mode === 'dom') V().pc = dr.pc + dy * G.ppx; else { V().tOff = dr.tOff + dx / G.ppm; V().pc = dr.pc + dy * G.ppx; } });
      cv.addEventListener('pointerup', e => { cv.style.cursor = 'crosshair'; const G = R.hmGeo; if (dr && dr.mv < 4 && G && G.live && dr.lx > G.live[0] && dr.lx < G.live[0] + G.live[2] && dr.ly > G.live[1] && dr.ly < G.live[1] + G.live[3]) R.view = { tOff: 0, zT: 1, zR: 1, pc: null }; dr = null; });
      cv.addEventListener('pointerleave', () => R.hmHover = null); cv.addEventListener('dblclick', () => { R.view = { tOff: 0, zT: 1, zR: 1, pc: null }; });
    }
    if (kind === 'fp') {
      const gridEl = $('.fl-grid', el); let sec = 0;
      const fld = ([k, label, type, o]) => type === 'chk' ? `<label class="fl-i"><input type="checkbox" data-k="${k}" ${FPC[k] ? 'checked' : ''}> ${label}</label>`
        : type === 'col' ? `<label class="fl-i">${label} <input type="color" data-k="${k}" value="${FPC[k]}"></label>`
        : type === 'sel' ? `<label class="fl-i">${label} <select data-k="${k}">${o.map(([v, l]) => `<option value="${v}" ${String(FPC[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`
        : `<label class="fl-i">${label} <input type="number" data-k="${k}" min="${o[0]}" max="${o[1]}" step="${o[2]}" value="${FPC[k]}"></label>`;
      const render = () => { const pp = getPP();
        gridEl.innerHTML = `<div class="fp-pre"><b>PRESETS</b> ${Object.keys(FPPRE).map(n => `<button class="mini" data-pre="${n}">${n}</button>`).join('')}${Object.keys(pp).map(n => `<button class="mini mine" data-mine="${n}" title="your preset">${n}</button><button class="mini x" data-del="${n}" title="delete">x</button>`).join('')}
          <button class="mini" data-save="1">+ SAVE MINE</button><button class="mini" data-png="1">PNG</button><button class="fl-reset mini">RESET ALL</button></div>
          <div class="fp-tabs">${FPSEC.map((x, i) => `<button class="mini ${i === sec ? 'on' : ''}" data-sec="${i}">${x[0]}</button>`).join('')}</div><div class="fp-body">${FPSEC[sec][1].map(fld).join('')}</div>`; };
      render();
      gridEl.oninput = gridEl.onchange = e => { const t = e.target, k = t.dataset.k; if (!k) return; FPC[k] = t.type === 'checkbox' ? t.checked : t.tagName === 'SELECT' ? (isNaN(+t.value) || t.value === '' ? t.value : +t.value) : t.type === 'color' ? t.value : +t.value; if (t.type === 'color' && (k === 'colBuy' || k === 'colSell')) { FPC.scheme = 'custom'; } saveFPC(); if (k === 'scheme' || k === 'rowH') render(); };
      gridEl.onclick = e => { const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
        if (d.sec != null) { sec = +d.sec; render(); } else if (d.pre) { Object.assign(FPC, FPD, FPPRE[d.pre]); saveFPC(); render(); } else if (d.mine) { Object.assign(FPC, FPD, getPP()[d.mine]); saveFPC(); render(); }
        else if (d.del) { const pp = getPP(); delete pp[d.del]; localStorage.setItem('rod.fpp', JSON.stringify(pp)); render(); }
        else if (d.save) { UI.ask('Name for your preset:').then(n => { n = (n || '').trim(); if (n) { const pp = getPP(); pp[n] = Object.assign({}, FPC); localStorage.setItem('rod.fpp', JSON.stringify(pp)); render(); } }); }
        else if (d.png) { const c2 = $('#c-fp'); const a = document.createElement('a'); a.download = 'footprint.png'; a.href = c2.toDataURL('image/png'); a.click(); }
        else if (t.classList.contains('fl-reset')) { Object.assign(FPC, FPD); saveFPC(); render(); } };
      const cv = $('#c-fp'); let dr = null;
      cv.addEventListener('wheel', e => { e.preventDefault(); R.cw = clamp(R.cw * (e.deltaY < 0 ? 1.12 : .89), 54, 220); }, { passive: false });
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); dr = { y: e.clientY, x: e.clientX, pan: R.pan, mv: 0 }; });
      cv.addEventListener('pointerup', e => { if (dr && dr.mv < 4 && R.fpGeo) { const r = cv.getBoundingClientRect(), G = R.fpGeo, x = e.clientX - r.left, i = Math.floor((x - G.X0 - 4) / G.cw), b = G.vis[i]; R.fpSel = b && R.fpSel !== b.t0 ? b.t0 : null; } dr = null; });
      cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); R.fpHover = { x: e.clientX - r.left, y: e.clientY - r.top }; if (dr) { dr.mv = Math.max(dr.mv, Math.abs(e.clientY - dr.y) + Math.abs(e.clientX - dr.x)); R.pan = dr.pan + (e.clientY - dr.y) / 18; } });
      cv.addEventListener('pointerleave', () => R.fpHover = null); cv.addEventListener('dblclick', () => { R.pan = 0; R.cw = 100; R.fpSel = null; });
    }
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function sync(el) {   // hidden shared fields read by start()
    const s = $('.fl-src', el), y = $('.fl-sym', el); let h1 = $('#fl-src'), h2 = $('#fl-sym');
    if (!h1) { h1 = document.createElement('select'); h1.id = 'fl-src'; h1.hidden = true; h1.innerHTML = s.innerHTML; document.body.appendChild(h1); h2 = document.createElement('input'); h2.id = 'fl-sym'; h2.hidden = true; document.body.appendChild(h2); }
    h1.value = s.value; h2.value = y.value;
  }
  // spread + tape speed (live, from the book and the trades we already receive)
  function spdTick() {
    const els = $$('.fl-spd'); if (!els.length) return;
    let bb = null, ba = null;
    if (R.bmap && R.bmap.size && R.amap && R.amap.size) { R.bmap.forEach((_, p) => { if (bb == null || p > bb) bb = p; }); R.amap.forEach((_, p) => { if (ba == null || p < ba) ba = p; }); }
    else if (R.book && R.book.b && R.book.b[0] && R.book.a && R.book.a[0]) { bb = R.book.b[0][0]; ba = R.book.a[0][0]; }
    const now = Date.now(), W = 10000; let n = 0, q = 0, i = R.trades.length - 1;
    for (; i >= 0 && now - R.trades[i].t <= W; i--) { n++; q += R.trades[i].q; }
    const live = R.src !== 'est' && n > 0, sp = bb != null && ba != null ? ba - bb : null;
    const html = (sp != null && sp >= 0 ? `<span class="dim">SPREAD</span> <b>${sp.toFixed(sp < 1 ? 4 : 2)}</b> <span class="dim">(${(R.base ? sp / R.base : 0).toFixed(1)} ticks)</span>` : '') + (live ? ` <span class="dim">TAPE</span> <b>${(n / (W / 1000)).toFixed(1)}</b> <span class="dim">trades/s</span> <b>${(q / (W / 1000)).toFixed(q / (W / 1000) < 10 ? 1 : 0)}</b> <span class="dim">size/s</span>` : '');
    els.forEach(e => { e.innerHTML = html; });
  }
  setInterval(spdTick, 1000);
  function paneStatus() { $$('.fl-status').forEach(e => { e.id = ''; }); const e = $(`#tab-${R.tab} .fl-status`); if (e) e.id = 'fl-status'; status(R.status); }
  function open(kind) {
    pane(kind); R.tab = kind; const el = $('#tab-' + kind), mapped = mapSym(S.sym), srcSel = $('.fl-src', el), symIn = $('.fl-sym', el);
    if (!el.dataset.init) { el.dataset.init = 1; srcSel.value = mapped ? 'live' : 'est'; if (mapped) symIn.value = mapped; sync(el); }
    if (!symIn.dataset.wired) { symIn.dataset.wired = 1; symIn.addEventListener('input', () => { el.dataset.touched = 1; }); }
    if (!el.dataset.touched) { symIn.value = mapped || ''; sync(el); }
    if (R.run) srcSel.value = R.src; paneStatus(); loop(); sync(el);
    const need = kind === 'hm' ? !R.cols.length : !R.bars.length;
    if (!R.run || need || (R.src === 'est' && R.lastKind !== kind)) { R.lastKind = kind; if (R.run) stop(); sync(el); start(); }   // start automatically; restart if the other tab needs other data
  }
  function loop() {
    if (R.raf) return;
    const f = () => { R.raf = 0; if (!['fp', 'hm'].includes(S.tab) || !document.body.contains($('#tab-' + S.tab))) return; try { (S.tab === 'fp' ? drawFP : drawHM)(); } catch (e) { console.error(e); } R.raf = requestAnimationFrame(f); };
    R.raf = requestAnimationFrame(f);
  }
  function init() { TABS.fp = () => open('fp'); TABS.hm = () => open('hm'); }
  // live tick: every price change moves the current Bookmap line / DOM centre right away (estimated mode)
  function tick(p, pt) {
    if (!(p > 0) || R.src !== 'est' || !R.cols || !R.cols.length) return;
    const cl = R.cols[R.cols.length - 1]; if (cl.c === p) return;
    if (pt && (pt * 1000 < cl.t || pt * 1000 >= cl.t + 60000)) return;   // this price belongs to another minute: never change a closed one
    cl.c = p; cl.mid = p; cl.h = Math.max(cl.h, p); cl.l = Math.min(cl.l, p); R.last = p;
    if (R.book) { const all = [...R.book.b, ...R.book.a]; R.book = { b: all.filter(x => x[0] <= p).sort((a, b) => b[0] - a[0]), a: all.filter(x => x[0] > p).sort((a, b) => a[0] - b[0]) }; }
  }
  return { init, start, stop, open, tick };
})();
