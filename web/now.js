/* RIGHT NOW tab: one page that answers "what is the market doing at this moment" (speed, day range, VIX curve, breadth, options that expire next, news).
   OCALC: option trade calculator on the OPTIONS page. CHARM: how delta changes when one day passes.
   Everything is computed from public, delayed data and a Black-Scholes model. It describes odds and history, it is not advice. */
const OPTM = (() => {   // Black-Scholes, no dividends (same model as the server)
  const N = x => { const a = Math.abs(x), t = 1 / (1 + .2316419 * a), p = Math.exp(-a * a / 2) * .3989422804014327 * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? 1 - p : p; };
  const d1 = (S, K, T, r, v) => (Math.log(S / K) + (r + v * v / 2) * T) / (v * Math.sqrt(T));
  function price(S, K, T, r, v, call) { if (T <= 1e-9 || v <= 1e-6) return Math.max(0, call ? S - K : K - S); const a = d1(S, K, T, r, v), b = a - v * Math.sqrt(T), q = K * Math.exp(-r * T); return call ? S * N(a) - q * N(b) : q * N(-b) - S * N(-a); }
  function delta(S, K, T, r, v, call) { const c = T <= 1e-9 ? (S > K ? 1 : S < K ? 0 : .5) : N(d1(S, K, T, r, v)); return call ? c : c - 1; }
  const above = (S, X, t, r, v) => X <= 0 ? 1 : t <= 1e-9 ? (S > X ? 1 : 0) : N(d1(S, X, t, r, v) - v * Math.sqrt(t));   // chance that the price is above X after t years
  const charm = (S, K, T, r, v) => v == null || !(v > 0) ? null : delta(S, K, Math.max(0, T - 1 / 365), r, v, true) - delta(S, K, T, r, v, true);   // delta change when one day passes. Same number for calls and puts
  function breakeven(paid, K, T, r, v, call) {   // price of the stock where the option is worth what you paid
    let lo = K * .05, hi = K * 5; const f = S => price(S, K, T, r, v, call) - paid; if (f(lo) * f(hi) > 0) return null;
    for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; } return (lo + hi) / 2;
  }
  function iv(px, S, K, T, r, call) {   // volatility that gives this option price
    if (!(px > 0) || px <= price(S, K, T, r, 1e-7, call) + 1e-6) return null; let lo = .005, hi = 6; if (price(S, K, T, r, hi, call) < px) return null;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (price(S, K, T, r, m, call) < px) lo = m; else hi = m; } return (lo + hi) / 2;
  }
  const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
  function daysLeft(expiry) {   // real time until 16:00 New York on the expiration date, in days (the server rounds it, which is far off on the last day)
    let t = new Date(expiry + 'T20:00:00Z').getTime(); t += (16 - (+NY.format(t) % 24)) * 36e5; return Math.max(5 / 1440, (t - Date.now()) / 864e5);
  }
  return { N, price, delta, above, charm, breakeven, iv, daysLeft };
})();

const NOWTAB = (() => {
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const BIG = 'AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA COST NFLX PLTR AMD CSCO TMUS PEP LIN INTU QCOM TXN ISRG AMGN BKNG AMAT ADBE PANW MU ADP LRCX CMCSA GILD'.split(' ');
  const SECT = { XLK: 'Technology', XLC: 'Communication', XLY: 'Consumer', XLF: 'Banks', XLV: 'Health', XLI: 'Industry', XLP: 'Staples', XLE: 'Energy', XLU: 'Utilities', XLB: 'Materials', XLRE: 'Real estate' };
  const CURVE = [['^VIX9D', '9 days'], ['^VIX', '30 days'], ['^VIX3M', '3 months'], ['^VIX6M', '6 months']];
  const cache = {}, get = (path, sec) => { const c = cache[path]; if (c && Date.now() - c.t < sec * 1000) return c.p; const p = api(path); cache[path] = { t: Date.now(), p }; p.catch(() => { if (cache[path] && cache[path].p === p) delete cache[path]; }); return p; };
  const HF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }), nyH = t => +HF.format(t * 1000) % 24;
  const med = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return !n ? null : n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
  const ago = s => s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min' : s < 129600 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' days';
  const until = s => { const m = Math.max(0, Math.round(s / 60)); return m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : Math.floor(m / 1440) + ' d ' + Math.floor(m % 1440 / 60) + ' h'; };
  const dec = v => v >= 1000 ? 0 : v >= 20 ? 1 : 2;

  // speed: the high-low range of the last hour against what this time of day usually does (last 60 days)
  function speed(b5, b60) {
    const n = b5.t.length; if (n < 13 || b60.t.length < 100) return null;
    const last = b5.t[n - 1], end = last + 300, stale = Date.now() / 1000 - end, from = b5.t.findIndex(t => t > last - 3600);
    const hi = Math.max(...b5.h.slice(from).filter(isFinite)), lo = Math.min(...b5.l.slice(from).filter(v => v > 0)), by = {};
    b60.t.forEach((t, i) => { if (t > last - 3600 * 2) return; const r = b60.h[i] - b60.l[i]; if (r > 0) (by[nyH(t)] = by[nyH(t)] || []).push(r); });
    const h = nyH(last), f = (last % 3600 + 300) / 3600, a = med(by[h] || []), p = med(by[(h + 23) % 24] || []); if (a == null && p == null) return null;
    const usual = a == null ? p : p == null ? a : a * f + p * (1 - f), next = med(by[(h + 1) % 24] || []);
    return { range: hi - lo, usual, x: (hi - lo) / usual, next, stale, closed: stale > 2700, last: b5.c[n - 1], end };
  }
  function session(b5) { if (!b5.sess) return null; const k = b5.sess[b5.sess.length - 1]; let hi = -Infinity, lo = Infinity; b5.sess.forEach((s, i) => { if (s === k) { if (b5.h[i] > hi) hi = b5.h[i]; if (b5.l[i] > 0 && b5.l[i] < lo) lo = b5.l[i]; } }); return { hi, lo, range: hi - lo }; }
  const ok = r => r.status === 'fulfilled' && r.value && r.value.ok !== false ? r.value : null;
  const card = (title, big, cls, sub, extra = '') => `<div class="nw-c"><small>${title}</small><b class="${cls || ''}">${big}</b><span>${sub}</span>${extra}</div>`;
  const bar = (f, cls) => `<i class="nw-bar"><u class="${cls || ''}" style="width:${Math.max(2, Math.min(100, f * 100)).toFixed(0)}%"></u></i>`;

  function curveSvg(q) {
    const W = 300, H = 92, v = q.map(x => x.v), lo = Math.min(...v), hi = Math.max(...v), X = i => 26 + i * (W - 52) / (q.length - 1), Y = a => 58 - (a - lo) / (hi - lo || 1) * 34;
    return `<svg class="nw-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="VIX by time"><polyline fill="none" stroke="#e5e5e5" stroke-width="2" points="${q.map((x, i) => X(i) + ',' + Y(x.v).toFixed(1)).join(' ')}"/>${q.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.v).toFixed(1)}" r="3.5" fill="#fff"/><text x="${X(i)}" y="${(Y(x.v) - 9).toFixed(1)}" text-anchor="middle" fill="#f2f2f2">${x.v.toFixed(1)}</text><text x="${X(i)}" y="${H - 6}" text-anchor="middle" fill="#9a9a9a">${x.n}</text>`).join('')}</svg>`;
  }
  function zeroSvg(d) {
    const W = 620, H = 150, id = d.strikes.map((k, i) => i).filter(i => Math.abs(d.strikes[i] - d.spot) <= Math.max(d.spot * .02, 3 * (d.exp_move || 0))), v = id.map(i => (d.gex[i] || 0) / 1e6), m = Math.max(1e-9, ...v.map(Math.abs)), bw = (W - 20) / id.length;
    if (!id.length) return ''; const X = k => { const a = d.strikes[id[0]], b = d.strikes[id[id.length - 1]]; return 10 + bw / 2 + (k - a) / (b - a || 1) * (W - 20 - bw); }, every = Math.ceil(id.length / 9);
    return `<svg class="nw-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Dealer gamma by strike"><line x1="0" x2="${W}" y1="66" y2="66" stroke="#333"/>${id.map((i, j) => { const h = Math.abs(v[j]) / m * 54; return `<rect x="${(X(d.strikes[i]) - bw * .36).toFixed(1)}" y="${(v[j] >= 0 ? 66 - h : 66).toFixed(1)}" width="${(bw * .72).toFixed(1)}" height="${h.toFixed(1)}" fill="${v[j] >= 0 ? '#22c55e' : '#ef4444'}"><title>${d.strikes[i]}: ${v[j].toFixed(1)}M per 1% move</title></rect>${j % every ? '' : `<text x="${X(d.strikes[i]).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#9a9a9a">${d.strikes[i]}</text>`}`; }).join('')}<line x1="${X(d.spot)}" x2="${X(d.spot)}" y1="6" y2="${H - 22}" stroke="#fff" stroke-dasharray="3 3"/><text x="${X(d.spot) + 5}" y="14" fill="#fff">price ${d.spot.toFixed(1)}</text></svg>`;
  }

  async function tab() {
    const box = $('#now-body'), sym = S.sym; if (!box) return; if (box.dataset.sym !== sym) { box.innerHTML = '<div class="note">Reading the market...</div>'; box.dataset.sym = ''; }
    const e = encodeURIComponent(sym), [b5r, b60r, rgr, gmr, chr, vxr, brr, clr] = await Promise.allSettled([get(`bars?s=${e}&interval=5m&period=2d`, 25), get(`bars?s=${e}&interval=60m&period=60d`, 900), get('exprange?s=' + e, 120), get('gamma?s=' + e, 120), get(`chain?s=${e}&exp=0`, 90),
      get('watchlist?s=' + encodeURIComponent(CURVE.map(x => x[0]).join(',')), 60), get('watchlist?s=' + BIG.concat(Object.keys(SECT), ['QQQ', 'QQQE', 'SPY', 'RSP']).join(','), 60), get('calendar', 600)]);
    if (sym !== S.sym) return;   // you moved to another chart while this was loading
    const b5 = ok(b5r), b60 = ok(b60r), rg = ok(rgr), gm = ok(gmr), ch = ok(chr), vx = ok(vxr), br = ok(brr), cl = ok(clr), cards = [], say = [];
    const sp = b5 && b60 ? speed(b5, b60) : null, se = b5 && b5.t.length ? session(b5) : null, dd = sp ? dec(sp.last) : 0, p = v => fmt(v, dd); let word = 'NO DATA', cls = '';
    if (sp && sp.closed) { word = 'CLOSED'; say.push(`The last price is ${ago(sp.stale)} old, so this market is not trading now.`); }
    else if (sp) { word = sp.x > 1.5 ? 'WILD' : sp.x < .67 ? 'QUIET' : 'NORMAL'; cls = sp.x > 1.5 ? 'sell' : ''; say.push(`The last hour moved ${p(sp.range)} points. Usual for this time: ${p(sp.usual)}.`); }
    if (sp) cards.push(card('Speed · last hour', sp.x.toFixed(1) + 'x usual', sp.x > 1.5 ? 'down' : '', `${p(sp.range)} points high to low, usual ${p(sp.usual)}${sp.next ? ` · next hour usually ${p(sp.next)}` : ''}`, bar(sp.x / 2, sp.x > 1.5 ? 'r' : '')));
    if (se && rg && rg.pred) {
      const u = se.range / rg.pred;
      if (sp && sp.closed) cards.push(card('Next session, expected range', p(rg.pred) + ' pts', '', `last session moved ${p(se.range)} points`));
      else { cards.push(card('Day range used', (u * 100).toFixed(0) + '%', u > 1 ? 'down' : '', `${p(se.range)} of ${p(rg.pred)} expected points · low ${p(se.lo)}, high ${p(se.hi)}`, bar(u, u > 1 ? 'r' : ''))); say.push(u > 1 ? `The day already moved more than expected (${(u * 100).toFixed(0)}%).` : `${(u * 100).toFixed(0)}% of the expected day range is used.`); }
    }
    if (sp && b5.vwap && b5.vwap.length) { const i = b5.vwap.length - 1, w = b5.vwap[i], sd = b5.up1[i] - w, z = sd > 0 ? (sp.last - w) / sd : null; if (w) cards.push(card('Price vs VWAP', (sp.last >= w ? 'ABOVE' : 'BELOW'), sp.last >= w ? 'up' : 'down', `${p(Math.abs(sp.last - w))} points from ${p(w)}${z == null ? '' : ` · ${Math.abs(z).toFixed(1)} bands away`}`)); }
    if (sp && gm) { const L = [['Call wall', gm.call_wall_fut || gm.call_wall], ['Put wall', gm.put_wall_fut || gm.put_wall], ['Gamma flip', gm.flip_fut || gm.flip]].filter(x => x[1]).sort((a, b) => Math.abs(a[1] - sp.last) - Math.abs(b[1] - sp.last)); if (L.length) cards.push(card('Closest level', L[0][0], '', L.map(x => `${x[0]} ${p(x[1])} (${x[1] >= sp.last ? '+' : '−'}${p(Math.abs(x[1] - sp.last))})`).join(' · '))); }
    // next news
    const now = Date.now() / 1000, ev = cl ? (cl.events || []).filter(x => x.ccy === 'USD' && x.time > now - 300 && /high|medium/i.test(x.impact)).sort((a, b) => a.time - b.time) : [];
    const near = ev[0], soon = near && near.time - now < 3600, hh = t => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    if (cl) { cards.push(card('Next US news', near ? 'in ' + until(near.time - now) : 'Nothing left', soon ? 'down' : '', near ? `${esc(near.title)} · ${hh(near.time)}${/high/i.test(near.impact) ? ' · big one' : ''}` : 'no medium or big US news left on this week\'s calendar')); if (soon) say.push(`News soon: ${esc(near.title)} in ${until(near.time - now)}.`); }
    // VIX curve
    const vq = vx ? CURVE.map(([s, n]) => { const x = vx.find(y => y.symbol === s); return x && x.last > 0 ? { s, n, v: x.last } : null; }).filter(Boolean) : [], vv = s => (vq.find(x => x.s === s) || {}).v; let curve = '<p class="nw-n">No VIX data right now.</p>';
    if (vq.length > 1) { const a = vv('^VIX9D'), b = vv('^VIX'), c = vv('^VIX3M'), st = b && c && b > c, ne = !st && a && b && a > b;
      curve = curveSvg(vq) + `<p class="nw-n"><span class="tag ${st ? 'r' : ne ? 'a' : 'g'}">${st ? 'STRESS' : ne ? 'NERVOUS' : 'CALM'}</span> ${st ? 'The next 30 days cost more than 3 months: the market is scared now.' : ne ? 'The next 9 days cost more than 30 days: something close worries the market.' : 'Near dates are cheaper than far dates: the usual, calm picture.'}</p>`; if (st || ne) say.push(st ? 'The VIX curve shows stress.' : 'The VIX curve is nervous about the next days.'); }
    // breadth
    let breadth = '<p class="nw-n">No stock data right now.</p>';
    if (br) { const Q = Object.fromEntries(br.map(x => [x.symbol, x])), chg = s => Q[s] && Q[s].last > 0 && isFinite(Q[s].change_pct) && Q[s].change_pct != null ? Q[s].change_pct * 100 : null, bg = BIG.map(chg).filter(v => v != null), up = bg.filter(v => v > 0).length, sec = Object.keys(SECT).map(s => [SECT[s], chg(s)]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]), sup = sec.filter(x => x[1] > 0).length;
      const age = Q.AAPL && Q.AAPL.time ? now - Q.AAPL.time : 0, cmp = (n, a, b) => chg(a) == null || chg(b) == null ? '' : `<tr><td>${n}</td><td>index ${sg(chg(a))}</td><td>average stock ${sg(chg(b))}</td></tr>`;
      if (bg.length > 9) breadth = `<div class="nw-2"><div><b class="${up / bg.length >= .6 ? 'up' : up / bg.length <= .4 ? 'down' : ''}">${up} of ${bg.length}</b><span>big Nasdaq stocks are up</span>${bar(up / bg.length, 'g')}</div><div><b class="${sup >= 7 ? 'up' : sup <= 4 ? 'down' : ''}">${sup} of ${sec.length}</b><span>S&amp;P sectors are up</span>${bar(sup / (sec.length || 1), 'g')}</div></div><table class="chx-dl">${cmp('Nasdaq 100', 'QQQ', 'QQQE')}${cmp('S&amp;P 500', 'SPY', 'RSP')}</table><p class="nw-n">Best: ${sec.slice(0, 2).map(x => `${x[0]} ${sg(x[1])}`).join(', ')}. Worst: ${sec.slice(-2).reverse().map(x => `${x[0]} ${sg(x[1])}`).join(', ')}.${age > 5400 ? ` <b>US stocks are closed:</b> these are the numbers from ${ago(age)} ago.` : ''}</p>`; }
    // options that expire next (0DTE on the day)
    let zero = '<p class="nw-n">No option chain for this symbol.</p>', zt = 'Options that expire today (0DTE)';
    if (ch && ch.strikes && ch.gex) {
      const left = OPTM.daysLeft(ch.expiry), hrs = left * 24, today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) === ch.expiry, g = ch.gex.map(v => v || 0), top = g.reduce((a, v, i) => Math.abs(v) > Math.abs(g[a]) ? i : a, 0), oi = o => (o.oi || []).reduce((a, v, i) => (v || 0) > ((o.oi || [])[a] || 0) ? i : a, 0), sum = a => (a || []).reduce((x, v) => x + (v || 0), 0), k = gm && gm.ratio && gm.ratio !== 1 ? gm.ratio : 0, both = v => fmt(v, 0) + (k ? ` (${sym.replace('=F', '')} ${fmt(v * k, 0)})` : '');
      if (!today) zt = `Next options to expire: ${mdate(ch.expiry)}`; const tot = ch.gex_total;
      zero = zeroSvg(ch) + `<table class="chx-dl"><tr><td>Time left</td><td>${hrs < 48 ? (hrs < 3 ? hrs.toFixed(1) : hrs.toFixed(0)) + ' hours' : left.toFixed(1) + ' days'}</td></tr><tr><td>Expected move until then</td><td>±${f2(ch.exp_move)} (±${pc(ch.exp_move / ch.spot)})</td></tr><tr><td>Strike with the most gamma</td><td>${both(ch.strikes[top])}</td></tr><tr><td>Most calls at</td><td>${both(ch.strikes[oi(ch.calls)])}</td></tr><tr><td>Most puts at</td><td>${both(ch.strikes[oi(ch.puts)])}</td></tr><tr><td>Traded: calls / puts</td><td>${fmt(sum(ch.calls.vol), 0)} / ${fmt(sum(ch.puts.vol), 0)}</td></tr></table>
        <p class="nw-n"><span class="tag ${tot >= 0 ? 'g' : 'r'}">${tot >= 0 ? 'CALMING' : 'PUSHING'}</span> ${tot >= 0 ? 'Dealer gamma is positive here: their hedging tends to slow moves down.' : 'Dealer gamma is negative here: their hedging tends to make moves bigger.'} Estimated from ${ch.underlying} open interest.</p>`;
    }
    box.dataset.sym = sym;
    box.innerHTML = `<div class="nw-top ${cls}"><b>${word}</b><p>${say.join(' ')}</p><em>${sp ? `last price ${ago(sp.stale)}${sp.stale < 90 ? '' : ' ago'}` : ''}</em></div><div class="nw-g">${cards.join('')}</div>
      <div class="nw-r"><div class="chx-card"><h3>VIX curve</h3>${curve}</div><div class="chx-card"><h3>Market breadth</h3>${breadth}</div></div><div class="chx-card nw-z"><h3>${zt}</h3>${zero}</div>
      <p class="nw-n">"Usual" is the middle value for the same hour over the last 60 days. Free prices are about 10 minutes late. This says how much the market moves, not where it goes.</p>`;
    $('#tab-note').textContent = `${sym} · ${word.toLowerCase()}`;
  }
  const sg = v => `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%</span>`;
  function init() { TABS.now = tab; setInterval(() => { if (S.tab === 'now' && !document.hidden && !document.body.classList.contains('mk-fold') && !/[?&]solo=/.test(location.search)) tab().catch(() => { }); }, 30000); }
  return { init, speed, session };
})();

const OCALC = (() => {
  const st = { key: '', paid: null, n: 1, side: 1, day: null, iv: 0, tgt: null, m: null }, $f = s => $('#oc-' + s), usd = v => { const r = Math.round(v); return (r < 0 ? '−$' : r > 0 ? '+$' : '$') + fmt(Math.abs(r), 0); };
  const HOL = new Set(['01-01', '06-19', '07-04', '12-25']);
  function charmAdd(d) { d.rT = OPTM.daysLeft(d.expiry) / 365; [d.calls, d.puts].forEach((o, j) => { o.charm = d.strikes.map((K, i) => o.iv[i] == null ? null : OPTM.charm(d.spot, K, d.rT, d.r, OPTM.iv(o.mid[i], d.spot, K, d.rT, d.r, !j) || o.iv[i] * Math.sqrt(d.T / d.rT))); }); }
  // the days you can sell: now, every market close until expiration. left = days that remain to expiration at that moment
  function days(d) {
    const dl = d.rT * 365, out = [{ left: dl, t: 0, n: 'Now' }], end = new Date(d.expiry + 'T12:00:00Z');
    for (let k = Math.ceil(dl); k > 0; k--) { const t = dl - k; if (t <= .01) continue; const x = new Date(end - k * 864e5), w = x.getUTCDay(), iso = x.toISOString(); if (w === 0 || w === 6 || HOL.has(iso.slice(5, 10))) continue; if (dl > 45 && w !== 5) continue; out.push({ left: k, t, n: x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) + ', close' }); }
    out.push({ left: 0, t: dl, n: 'At expiration' }); return out;
  }
  function build(el) {
    el.innerHTML = `<div class="chx-h"><h3 id="oc-t">Trade calculator</h3><span class="chx-sub">click another strike to change the option</span></div>
      <div class="oc-in"><label>I <select id="oc-side"><option value="1">bought it</option><option value="-1">sold it</option></select></label><label>at price $<input id="oc-paid" inputmode="decimal" size="6"></label><label>contracts <input id="oc-n" inputmode="numeric" size="4" value="1"></label><label>close it <select id="oc-day"></select></label><label title="What if implied volatility changes until then? In points: 2 means from 20% to 22%">IV change <input id="oc-iv" inputmode="decimal" size="4" value="0"> pts</label><label>if the price is <input id="oc-tgt" inputmode="decimal" size="7"></label></div>
      <div class="chx-k5 oc-k" id="oc-k"></div><div class="oc-w"><div id="oc-svg" class="chx-svg"></div><div class="oc-tb"><table class="tbl" id="oc-tab"></table></div></div>
      <p class="chx-note" style="display:block">Odds come from the option's own implied volatility. They are what the market prices in, not a prediction. Fees and the bid/ask gap are not included.</p>`;
    const num = (id, f) => { $f(id).oninput = () => { const v = parseFloat($f(id).value.replace(',', '.')); f(isFinite(v) ? v : null); calc(); }; };
    num('paid', v => { st.paid = v; const all = LS.get('rod.oc.paid', {}); if (v > 0) all[st.key] = v; else delete all[st.key]; const ks = Object.keys(all); while (ks.length > 60) delete all[ks.shift()]; LS.set('rod.oc.paid', all); });
    num('n', v => { st.n = v > 0 ? Math.floor(v) || 1 : 1; }); num('iv', v => { st.iv = v || 0; }); num('tgt', v => { st.tgt = v; });
    $f('side').onchange = () => { st.side = +$f('side').value; calc(); }; $f('day').onchange = () => { st.day = $f('day').value; calc(); };
  }
  function draw() {   // called every time an option is selected or refreshed
    const el = $('#ch-calc'), d = CH.d; if (!el || !d) return; const o = CH.side === 'call' ? d.calls : d.puts, i = CH.i, K = d.strikes[i], mid = o.mid[i], iv = o.iv[i] == null ? null : OPTM.iv(mid, d.spot, K, d.rT, d.r, CH.side === 'call') || o.iv[i] * Math.sqrt(d.T / d.rT);
    if (iv == null || !isFinite(iv) || !(mid > 0)) { if (!$f('t')) build(el); st.m = null; $f('k').innerHTML = '<p class="chx-note" style="display:block">No valid quote for this option. Click another strike.</p>'; $f('svg').innerHTML = $f('tab').innerHTML = ''; return; }
    if (!$f('t')) build(el); const key = [d.underlying, d.expiry, K, CH.side].join('|'), D = days(d); st.m = { d, K, iv, mid, call: CH.side === 'call', D };
    if (key !== st.key) { st.key = key; st.paid = (LS.get('rod.oc.paid', {}))[key] || +mid.toFixed(2); $f('paid').value = st.paid; st.tgt = null; $f('tgt').value = ''; st.day = null; }
    $f('tgt').placeholder = d.spot.toFixed(2); $f('t').textContent = `Trade calculator: ${d.underlying} ${mdate(d.expiry)} · ${f2(K, K % 1 ? 2 : 0)} ${CH.side}`;
    const h = D.map(x => `<option value="${x.t === 0 ? 'now' : x.left}">${x.n}</option>`).join(''), s = $f('day'); if (s.dataset.h !== h) { s.innerHTML = h; s.dataset.h = h; } if (st.day == null || ![...s.options].some(x => x.value === st.day)) st.day = '0'; s.value = st.day; calc();
  }
  function calc() {
    const m = st.m; if (!m) return; const { d, K, iv, call, D } = m, S0 = d.spot, paid = st.paid; if (!(paid > 0)) { $f('k').innerHTML = '<p class="chx-note" style="display:block">Type the price you paid.</p>'; $f('svg').innerHTML = $f('tab').innerHTML = ''; return; }
    const at = D.find(x => (x.t === 0 ? 'now' : String(x.left)) === st.day) || D[D.length - 1], mul = 100 * st.n * st.side, val = (P, x, dv = st.iv) => OPTM.price(P, K, x.left / 365, d.r, Math.max(.01, iv + (x.t > 0 ? dv / 100 : 0)), call), pl = (P, x) => (val(P, x) - paid) * mul;
    const chance = (x, dv) => { const b = OPTM.breakeven(paid, K, x.left / 365, d.r, Math.max(.01, iv + (x.t > 0 ? dv / 100 : 0)), call); if (b == null) return [null, null]; const a = OPTM.above(S0, b, x.t / 365, d.r, iv), win = call ? a : 1 - a; return [b, st.side > 0 ? win : 1 - win]; };
    const ex = D[D.length - 1], [be, pr] = chance(at, st.iv), [beE, prE] = chance(ex, 0), P = st.tgt > 0 ? st.tgt : S0, now = (m.mid - paid) * mul, r = pl(P, at), k = (l, v, s, c = '') => `<div class="chx-k"><small>${l}</small><b class="${c}">${v}</b><em>${s}</em></div>`, isEx = at === ex;
    $f('k').innerHTML = k('Profit or loss now', usd(now), `option is worth $${f2(m.mid)} · you ${st.side > 0 ? 'paid' : 'got'} $${f2(paid)}`, now >= 0 ? 'up' : 'down') + k(`If ${d.underlying} is ${f2(P)}`, usd(r), `${at.n} · option about $${f2(val(P, at))}`, r >= 0 ? 'up' : 'down') +
      k('Breakeven that day', be == null ? '-' : f2(be), be == null ? 'not reachable' : `${be >= S0 ? '+' : '−'}${pc(Math.abs(be / S0 - 1), 2)} from now · ${st.side * (call ? 1 : -1) > 0 ? 'needs to be above' : 'needs to be below'}`) + k('Chance of profit', at.t === 0 || pr == null ? '-' : pc(pr, 0), at.t === 0 ? 'pick a day to see the odds' : isEx ? 'if you keep it to expiration' : `that day · ${pc(prE, 0)} at expiration (${f2(beE)})`) +
      k('Most you can lose', st.side > 0 ? '−$' + fmt(paid * 100 * st.n, 0) : call ? 'No limit' : '−$' + fmt((K - paid) * 100 * st.n, 0), st.side > 0 ? 'all you paid' : call ? 'the price can rise without end' : 'if the price goes to zero', 'down');
    // drawing
    const el = $f('svg'), W = Math.max(380, el.clientWidth || 600), H = 270, L = 12, R = 62, T = 14, B = 26, sd = iv * Math.sqrt(Math.max(d.rT, 1 / 365)) * S0, x0 = Math.min(S0 - 2.6 * sd, P, K - sd * .3), x1 = Math.max(S0 + 2.6 * sd, P, K + sd * .3), xs = Array.from({ length: 121 }, (_, i) => x0 + (x1 - x0) * i / 120), A = xs.map(v => pl(v, at)), E = xs.map(v => pl(v, ex)); let lo = Math.min(0, ...A, ...E), hi = Math.max(0, ...A, ...E); const pad = (hi - lo) * .08 || 1; lo -= pad; hi += pad;
    const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B), line = a => a.map((v, i) => `${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join(' '); let g = `<defs><clipPath id="oc-up"><rect x="0" y="0" width="${W}" height="${Y(0)}"/></clipPath><clipPath id="oc-dn"><rect x="0" y="${Y(0)}" width="${W}" height="${H}"/></clipPath></defs>`;
    nice(lo, hi, 4).forEach(v => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? '#666' : '#1a2129'}"/><text x="${W - R + 6}" y="${Y(v) + 4}" fill="#9a9a9a">${v < 0 ? '−' : ''}$${fmt(Math.abs(v), 0)}</text>`; }); nice(x0, x1, 6).forEach(v => { g += `<text x="${X(v)}" y="${H - 8}" fill="#9a9a9a" text-anchor="middle">${fmt(v, x1 - x0 < 8 ? 1 : 0)}</text>`; });
    const area = `${X(x0)},${Y(0)} ${line(A)} ${X(x1)},${Y(0)}`; g += `<polygon points="${area}" fill="rgba(34,197,94,.16)" clip-path="url(#oc-up)"/><polygon points="${area}" fill="rgba(239,68,68,.16)" clip-path="url(#oc-dn)"/>`;
    if (!isEx) g += `<polyline fill="none" stroke="#f59e0b" stroke-width="1.6" stroke-dasharray="6 4" points="${line(E)}"/>`; g += `<polyline fill="none" stroke="#fff" stroke-width="2.4" points="${line(A)}"/><line x1="${X(S0)}" x2="${X(S0)}" y1="${T}" y2="${H - B}" stroke="#9a9a9a" stroke-dasharray="3 3"/><text x="${X(S0) + 5}" y="${T + 10}" fill="#ddd">now ${f2(S0)}</text>`;
    if (be != null && be > x0 && be < x1) g += `<circle cx="${X(be)}" cy="${Y(0)}" r="4.5" fill="#fff" stroke="#000"/><text x="${X(be) + 7}" y="${Y(0) - 7}" fill="#fff">breakeven ${f2(be)}</text>`; if (st.tgt > 0) g += `<circle cx="${X(P)}" cy="${Y(r)}" r="4.5" fill="${r >= 0 ? '#22c55e' : '#ef4444'}" stroke="#000"/>`;
    el.style.position = 'relative'; el.innerHTML = svgEl(W, H, g) + `<p class="nw-n"><span class="oc-l"></span> ${at.n}${isEx ? '' : ' &nbsp; <span class="oc-l e"></span> At expiration'}</p>`; const svg = el.querySelector('svg');
    svg.onmousemove = e => { const q = svg.getBoundingClientRect(), v = Math.max(x0, Math.min(x1, x0 + (e.clientX - q.left - L) / (W - L - R) * (x1 - x0))), a = pl(v, at), b = pl(v, ex); chTip(el, `<b>${f2(v)}</b><br><span class="${a >= 0 ? 'up' : 'down'}">${at.n} ${usd(a)}</span>${isEx ? '' : `<br>At expiration ${usd(b)}`}`, e.clientX - q.left, e.clientY - q.top); }; svg.onmouseleave = () => chTip(el, null);
    // table: price by day
    const cols = D.length <= 5 ? D : [0, 1, 2, 3].map(i => D[Math.round(i * (D.length - 1) / 4)]).concat(ex), step = sd / 2, rows = [4, 3, 2, 1, 0, -1, -2, -3, -4].map(i => S0 + i * step);
    $f('tab').innerHTML = `<tr><th class="l">Price</th>${cols.map(c => `<th>${c.n.replace(', close', '').replace('At expiration', 'Expiry')}</th>`).join('')}</tr>` + rows.map((v, i) => `<tr class="${i === 4 ? 'oc-now' : ''}"><td class="l">${f2(v)}</td>${cols.map(c => { const q = pl(v, c); return `<td class="${q >= 0 ? 'up' : 'down'}">${usd(q)}</td>`; }).join('')}</tr>`).join('');
  }
  window.addEventListener('resize', () => { if (S.tab === 'chain' && st.m) calc(); });
  return { draw, charmAdd, days, chance(d, K, paid, iv, call) { const b = call ? K + paid : K - paid, a = OPTM.above(d.spot, b, d.T, d.r, iv); return call ? a : 1 - a; } };
})();
