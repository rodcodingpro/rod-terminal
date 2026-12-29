/* Rod Terminal: paper trading engine (simulated account, saved on this computer).
   Market / limit / stop orders, take-profit + stop-loss brackets (OCO), netting positions,
   realized & unrealized P&L, commissions, slippage, equity curve, chart lines, order ticket. */
const PAPER = (() => {
  const KEY = 'rod.paper';
  const SPEC = {
    'NQ=F': [20, .25], 'MNQ=F': [2, .25], 'ES=F': [50, .25], 'MES=F': [5, .25], 'YM=F': [5, 1], 'MYM=F': [.5, 1], 'RTY=F': [50, .1], 'M2K=F': [5, .1],
    'GC=F': [100, .1], 'MGC=F': [10, .1], 'SI=F': [5000, .005], 'CL=F': [1000, .01], 'MCL=F': [100, .01], 'NG=F': [10000, .001], 'HG=F': [25000, .0005], 'ZN=F': [1000, .015625],
  };
  const spec = s => { const x = SPEC[s]; if (x) return { pv: x[0], tick: x[1], fut: true }; if (/=F$/.test(s)) return { pv: 1, tick: .01, fut: true }; if (/=X$/.test(s)) return { pv: 1, tick: .0001, fut: false }; return { pv: 1, tick: .01, fut: false }; };
  const cfg = () => SETTINGS.get();
  const sp0 = s => { const x = spec(s); return x.fut ? 'Futures' : /=X$/.test(s) ? 'FX' : /-USD$/.test(s) ? 'Crypto' : 'Stock'; };
  const dp = s => (typeof dec === 'function' ? dec(s) : 2);
  const START = 100000;   // fixed: the only way to "add" money is to reset to 100K
  const fresh = () => ({ start: START, realized: 0, comm: 0, pos: {}, orders: [], fills: [], eq: [], seq: 1 });
  let A = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } })();
  const PX = {}, OUT = {};     // latest prices; OUT = a suspicious jump (> 3%) waits for a second matching price before it can fill orders
  let pushT = 0;
  const push = () => { clearTimeout(pushT); pushT = setTimeout(() => { try { fetch('/api/store/paper', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(A) }).catch(() => { }); } catch (e) { } }, 600); };
  const save = () => { A.u = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(A)); } catch (e) { } push(); };
  // the account is also kept on the server (SQLite), so it survives a change of browser or launcher
  async function pull() {
    try {
      const r = await api('store/paper'), s = r && r.data;
      if (s && s.start != null && (s.u || 0) > (A.u || 0)) { A = s; try { localStorage.setItem(KEY, JSON.stringify(A)); } catch (e) { } render(); }
      else if (!s && (A.fills.length || Object.keys(A.pos).length || A.orders.length)) push();
    } catch (e) { }
  }
  setTimeout(() => pull(), 1500);
  // several charts (LAYOUT) = several small pages: keep each one in step with the account saved by the others
  window.addEventListener('storage', e => { if (e.key !== KEY || !e.newValue) return; try { const s = JSON.parse(e.newValue); if (s && s.start != null && (s.u || 0) > (A.u || 0)) { A = s; render(); } } catch (x) { } });
  let PV = null;   // in a small chart pane: the entry / TP / SL preview lines sent by the main window
  const f2 = (v, d = 2) => v == null || !isFinite(v) ? '—' : QT.fmt(v, d);
  const money = v => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const roundTick = (p, s) => { const t = spec(s).tick; return Math.round(p / t) * t; };
  const beep = ev => window.SOUND && SOUND.play(ev || 'alert');

  // ---------------------------------------------------------------- account maths
  function unreal(sym) { const p = A.pos[sym], px = PX[sym]; if (!p || !p.qty || px == null) return 0; return (px - p.avg) * p.qty * spec(sym).pv; }
  function totals() {
    let u = 0, expo = 0; for (const s in A.pos) { u += unreal(s); if (PX[s] != null) expo += Math.abs(A.pos[s].qty) * PX[s] * spec(s).pv; }
    const bal = A.start + A.realized - A.comm, eq = bal + u;
    return { bal, eq, unreal: u, expo, ret: eq / A.start - 1 };
  }
  function stats() {
    const closes = A.fills.filter(f => f.pnl), wins = closes.filter(f => f.pnl > 0), losses = closes.filter(f => f.pnl < 0);
    const gw = wins.reduce((a, f) => a + f.pnl, 0), gl = -losses.reduce((a, f) => a + f.pnl, 0);
    let peak = A.start, mdd = 0; for (const e of A.eq) { peak = Math.max(peak, e[1]); mdd = Math.min(mdd, e[1] / peak - 1); }
    const pn = closes.map(f => f.pnl), mu = pn.length ? pn.reduce((a, b) => a + b, 0) / pn.length : 0, sd = pn.length > 4 ? Math.sqrt(pn.reduce((a, b) => a + (b - mu) * (b - mu), 0) / (pn.length - 1)) : 0;
    return { trades: closes.length, win: closes.length ? wins.length / closes.length : null, pf: gl ? gw / gl : null, avgW: wins.length ? gw / wins.length : null, avgL: losses.length ? -gl / losses.length : null, mdd, sharpe: sd > 0 ? mu / sd : null };
  }
  function snap() { const t = totals(); const now = Date.now(); const last = A.eq.at(-1); if (!last || now - last[0] > 20000 || Math.abs(t.eq - last[1]) > 1e-6 && now - last[0] > 3000) { A.eq.push([now, +t.eq.toFixed(2)]); if (A.eq.length > 3000) A.eq.splice(0, A.eq.length - 3000); save(); } }

  // ---------------------------------------------------------------- orders
  function place(o) {
    o = Object.assign({ type: 'market', qty: cfg().defQty }, o);
    o.qty = Math.abs(Math.round(+o.qty)); if (!o.qty) { UI.toast('Quantity must be at least 1', 'err'); beep('error'); return null; }
    if (o.type !== 'market' && !(o.price > 0)) { UI.toast('Enter a price for the ' + o.type + ' order', 'err'); beep('error'); return null; }
    if (o.price) o.price = roundTick(o.price, o.sym);
    o.id = A.seq++; o.t = Date.now(); o.status = 'working'; A.orders.push(o); save();
    const px = PX[o.sym];
    if (px == null) { fetchPx(o.sym).then(() => { check(o.sym); render(); }); UI.toast(`Order #${o.id} sent: waiting for a ${o.sym} price…`, 'info'); }
    else { if (o.type !== 'market') { beep('order'); } if (o.type !== 'market') UI.toast(`${o.side === 'buy' ? '▲ BUY' : '▼ SELL'} ${o.type.toUpperCase()} ${o.qty} ${o.sym} @ ${f2(o.price, dp(o.sym))} working`, 'info'); check(o.sym); }
    render(); return o;
  }
  function cancel(id, quiet) {
    const o = A.orders.find(x => x.id === id); if (!o) return;
    A.orders = A.orders.filter(x => x.id !== id); save(); if (!quiet) { UI.toast(`Order #${id} cancelled`, 'info'); beep('cancel'); } render();
  }
  function modify(id, price) { const o = A.orders.find(x => x.id === id); if (!o) return; const v = roundTick(price, o.sym), dt = v - o.price; o.price = v; for (const k of ['tp', 'sl']) if (o[k]) o[k] = roundTick(o[k] + dt, o.sym); save(); UI.toast(`Order #${id} moved to ${f2(o.price, dp(o.sym))}`, 'info'); check(o.sym); render(); }
  function check(sym) {
    if (PANEL) return;   // the main window fills the orders
    const px = PX[sym]; if (px == null) return;
    const slip = cfg().slipTicks * spec(sym).tick;
    for (const o of [...A.orders]) {
      if (o.sym !== sym || !A.orders.includes(o)) continue;
      let fillPx = null;
      if (o.type === 'market') fillPx = o.side === 'buy' ? px + slip : px - slip;
      else if (o.type === 'limit') { if (o.side === 'buy' && px <= o.price) fillPx = Math.min(px, o.price); if (o.side === 'sell' && px >= o.price) fillPx = Math.max(px, o.price); }
      else if (o.type === 'stop') { if (o.side === 'buy' && px >= o.price) fillPx = Math.max(px, o.price) + slip; if (o.side === 'sell' && px <= o.price) fillPx = Math.min(px, o.price) - slip; }
      if (fillPx != null) fill(o, roundTick(fillPx, sym));
    }
  }
  function fill(o, price) {
    A.orders = A.orders.filter(x => x !== o);
    const sp = spec(o.sym), q = o.side === 'buy' ? o.qty : -o.qty, p = A.pos[o.sym] || { qty: 0, avg: 0 };
    const comm = sp.fut ? cfg().commFut * o.qty : cfg().commStk * o.qty;
    let pnl = 0;
    if (!p.qty || Math.sign(p.qty) === Math.sign(q)) { p.avg = (p.avg * Math.abs(p.qty) + price * Math.abs(q)) / (Math.abs(p.qty) + Math.abs(q)); p.qty += q; }
    else {
      const closing = Math.min(Math.abs(q), Math.abs(p.qty)); pnl = (price - p.avg) * closing * Math.sign(p.qty) * sp.pv;
      const rem = Math.abs(q) - closing; p.qty += Math.sign(q) * closing;
      if (!p.qty) p.avg = 0; if (rem > 0) { p.qty = Math.sign(q) * rem; p.avg = price; }
    }
    A.realized += pnl; A.comm += comm;
    if (p.qty) A.pos[o.sym] = p; else delete A.pos[o.sym];
    A.fills.unshift({ id: o.id, t: Date.now(), sym: o.sym, side: o.side, type: o.type, qty: o.qty, price, comm, pnl, tag: o.tag || '' });
    if (A.fills.length > 1000) A.fills.length = 1000;
    // bracket children (one-cancels-other)
    if (o.oco) A.orders = A.orders.filter(x => x.oco !== o.oco);
    if ((o.tp || o.sl) && !o.oco) {
      const g = 'oco' + o.id, opp = o.side === 'buy' ? 'sell' : 'buy';
      if (o.tp) A.orders.push({ id: A.seq++, sym: o.sym, side: opp, type: 'limit', qty: o.qty, price: roundTick(o.tp, o.sym), oco: g, tag: 'TP', t: Date.now(), status: 'working' });
      if (o.sl) A.orders.push({ id: A.seq++, sym: o.sym, side: opp, type: 'stop', qty: o.qty, price: roundTick(o.sl, o.sym), oco: g, tag: 'SL', t: Date.now(), status: 'working' });
    }
    if (!A.pos[o.sym]) A.orders = A.orders.filter(x => !(x.sym === o.sym && x.oco));    // flat: cancel leftover brackets
    save(); snap(); beep(pnl > 0 ? 'profit' : pnl < 0 ? 'loss' : o.side === 'buy' ? 'fillBuy' : 'fillSell');
    UI.toast(`${o.side === 'buy' ? '<b class="up">▲ BOUGHT</b>' : '<b class="down">▼ SOLD</b>'} ${o.qty} ${o.sym} @ ${f2(price, dp(o.sym))}${o.tag ? ' (' + o.tag + ')' : ''}${pnl ? ` · P&L <b class="${pnl >= 0 ? 'up' : 'down'}">${money(pnl)}</b>` : ''}`, pnl < 0 ? 'err' : 'ok', 5000);
    render();
  }
  function flatten(sym) { const p = A.pos[sym]; A.orders = A.orders.filter(x => x.sym !== sym || !x.oco); if (p && p.qty) place({ sym, side: p.qty > 0 ? 'sell' : 'buy', qty: Math.abs(p.qty), type: 'market', tag: 'flatten' }); }
  function reverse(sym) { const p = A.pos[sym]; if (!p) return; A.orders = A.orders.filter(x => x.sym !== sym || !x.oco); place({ sym, side: p.qty > 0 ? 'sell' : 'buy', qty: Math.abs(p.qty) * 2, type: 'market', tag: 'reverse' }); }
  function reset() { A = fresh(); save(); render(); }

  // ---------------------------------------------------------------- prices
  const PXT = {};
  async function fetchPx(sym) { try { const q = await api('quote?s=' + encodeURIComponent(sym) + '&book=0'); if (q.last != null) feed(sym, q.last); } catch (e) { } }
  function feed(sym, px) { if (px == null || !isFinite(px) || px <= 0) return; const old = PX[sym]; if (old != null && Math.abs(px / old - 1) > .03) { const o = OUT[sym]; if (!o || Math.abs(px / o - 1) > .01) { OUT[sym] = px; return; } } delete OUT[sym]; const ch = PX[sym] !== px; PX[sym] = px; PXT[sym] = Date.now(); if (A.orders.some(o => o.sym === sym)) check(sym); if (ch && (A.pos[sym] || sym === S.sym)) { renderTicket(); if (S.tab === 'paper') renderTab(); } }
  function symbols() { return [...new Set([...Object.keys(A.pos), ...A.orders.map(o => o.sym)])]; }
  setInterval(() => { if (PANEL) return; for (const s of symbols()) if (s !== S.sym && !(S.quotes[s] && Date.now() - (S.quotes[s]._t || 0) < 6000)) fetchPx(s); snap(); }, 4000);

  // ---------------------------------------------------------------- order panel (opens from the TRADE buttons)
  // The ticket remembers: the price of each order type, your own stop / target PRICES (want), and their distance from the entry (dist, saved per symbol).
  const TK = (() => { try { return JSON.parse(localStorage.getItem('rod.ticket')) || {}; } catch (e) { return {}; } })();
  const T = { side: 'buy', type: 'market', qty: null, tpOn: !!TK.tpOn, slOn: !!TK.slOn, exSet: TK.tpOn !== undefined, tif: 'Day', px: {}, want: { buy: {}, sell: {} }, dist: null, sent: false, editing: null, tab: 'order' };
  const saveTk = () => { try { localStorage.setItem('rod.ticket', JSON.stringify({ tpOn: T.tpOn, slOn: T.slOn, dist: Object.assign({}, TK.dist, T.sym && T.dist ? { [T.sym]: T.dist } : {}) })); if (T.sym && T.dist) TK.dist = Object.assign({}, TK.dist, { [T.sym]: T.dist }); } catch (e) { } };
  const getQty = () => T.qty || cfg().defQty;
  let panel = null;
  const isOpen = () => panel && panel.classList.contains('open');
  function openPanel(side) {
    if (!panel) buildPanel();
    if (side) T.side = side;
    panel.classList.add('open'); document.body.classList.add('trade-open');
    T.sent = false; renderPanel(true);
  }
  function closePanel() { if (panel) panel.classList.remove('open'); document.body.classList.remove('trade-open'); PC.redraw(); }
  function togglePanel() { isOpen() ? closePanel() : openPanel(); }
  const tk = () => spec(S.sym).tick, sgn = () => T.side === 'buy' ? 1 : -1;
  function syncSym() {   // new symbol: start clean, with the distances last used on it
    const px = PX[S.sym]; if (px == null) return false; if (T.sym === S.sym && T.dist) return true;
    const c = cfg(), far = c.slPts > px * .05 || c.tpPts > px * .1;   // 20 / 40 points make no sense on a $30 stock: use 1% / 2%
    T.sym = S.sym; T.px = {}; T.want = { buy: {}, sell: {} }; T.sent = false;
    T.dist = Object.assign({}, (TK.dist || {})[S.sym] || { tp: far ? px * .02 : c.tpPts, sl: far ? px * .01 : c.slPts }); return true;
  }
  const pk = () => T.side + T.type;
  function getPrice() {
    const px = PX[S.sym]; if (T.type === 'market' || px == null) return null;
    if (T.px[pk()] == null) T.px[pk()] = roundTick(T.type === 'stop' ? px + sgn() * 4 * tk() : T.side === 'buy' ? px + tk() : px, S.sym);   // limit starts AT the market (fills now): drag the line to wait for a better price
    return T.px[pk()];
  }
  function ref() {   // entry reference: limit/stop price, else ask (buy) / bid (sell)
    const px = PX[S.sym]; if (px == null || !syncSym()) return null; if (T.type !== 'market') return getPrice();
    return T.side === 'buy' ? px + tk() : px;
  }
  const levOk = (k, v, r) => v > 0 && (k === 'tp' ? 1 : -1) * sgn() * (v - r) > 0;   // target on the winning side, stop on the losing side
  function lev(k) {   // your own price when it makes sense for this entry, else the same distance from the entry
    const r = ref(); if (r == null) return null; const w = T.want[T.side][k];
    return w != null && levOk(k, w, r) ? w : roundTick(r + (k === 'tp' ? 1 : -1) * sgn() * Math.max(tk(), T.dist[k]), S.sym);
  }
  const levMoved = k => { const r = ref(), w = T.want[T.side][k]; return r != null && w != null && !levOk(k, w, r); };
  function setLev(k, v) { const r = ref(); if (r == null || !(v > 0)) return; T.want[T.side][k] = v; if (levOk(k, v, r)) T.dist[k] = Math.abs(v - r); T[k + 'On'] = true; T.exSet = true; T.sent = false; saveTk(); }
  function setTicks(k, n) { if (ref() == null || !(n > 0)) return; T.want[T.side][k] = null; T.dist[k] = n * tk(); T[k + 'On'] = true; T.exSet = true; T.sent = false; saveTk(); }
  function moveEntry(v) { const dt = v - getPrice(), w = T.want[T.side]; T.px[pk()] = v; for (const k of ['tp', 'sl']) if (w[k] != null) w[k] = roundTick(w[k] + dt, S.sym); T.sent = false; }
  const TYPE_TXT = { market: 'Fills right away at the current price', limit: 'Waits for your price, or a better one', stop: 'Goes in when the price reaches your level' };
  function buildPanel() {
    panel = document.createElement('aside'); panel.id = 'trade-panel'; panel.setAttribute('aria-label', 'Paper trading');
    const step = (a, name) => `<button type="button" ${a}="-1" aria-label="Less ${name}">−</button>`, stepUp = (a, name) => `<button type="button" ${a}="1" aria-label="More ${name}">+</button>`;
    const exit = (k, name) => `<div class="od-exit ${k}" data-ex="${k}"><label class="od-exh"><span>${name}</span><b id="tp-${k}h"></b><span class="ip-tg"><input type="checkbox" id="tp-${k}on" aria-label="${name}"><i></i></span></label>
          <div class="od-exf"><label>Price<input id="tp-${k}p" inputmode="decimal"></label><label>Ticks<input id="tp-${k}t" inputmode="numeric"></label></div><small id="tp-${k}n" hidden></small></div>`;
    panel.innerHTML = `
      <div class="od-head"><div><b id="tp-sym"></b><span id="tp-kind"></span></div><span class="spacer"></span>
        <button type="button" class="od-ic" id="tp-set" title="Trading settings" aria-label="Trading settings">${IC('gear')}</button><button type="button" class="od-ic" id="tp-close" title="Close (Esc)" aria-label="Close">✕</button></div>
      <div class="od-seg od-tabs"><button type="button" data-tt="order" class="on">Order</button><button type="button" data-tt="pos">Positions <span id="tp-npos"></span></button></div>
      <div class="tp-body" data-tb="order">
        <div id="tp-pos"></div>
        <div class="od-sides"><button type="button" class="sell" data-side="sell"><span>Sell</span><b id="tp-bid">—</b></button><button type="button" class="buy" data-side="buy"><span>Buy</span><b id="tp-ask">—</b></button></div>
        <div class="od-seg">${['market', 'limit', 'stop'].map(t => `<button type="button" data-ty="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
        <p class="od-note" id="tp-typen"></p>
        <div class="od-row" id="tp-pricef"><label for="tp-price">Price<small id="tp-pricehint"></small></label><div class="od-num">${step('data-st', 'price')}<input id="tp-price" inputmode="decimal">${stepUp('data-st', 'price')}</div></div>
        <div class="od-row"><label for="tp-qty">Quantity<small id="tp-unit"></small></label><div class="od-num">${step('data-q', 'quantity')}<input id="tp-qty" inputmode="numeric">${stepUp('data-q', 'quantity')}</div></div>
        <div class="od-quick">${[1, 2, 3, 5, 10].map(n => `<button type="button" data-qq="${n}">${n}</button>`).join('')}</div>
        ${exit('tp', 'Take profit')}${exit('sl', 'Stop loss')}
        <div class="od-rr" id="tp-rr" hidden><span class="down" id="tp-rrl"></span><div><i id="tp-rrb"></i></div><span class="up" id="tp-rrw"></span><p id="tp-rrt"></p></div>
        <div class="od-info" id="tp-info"></div>
        <div class="od-info od-tif"><label for="tp-tif">Time in force</label><select id="tp-tif"><option>Day</option><option>GTC</option><option>Week</option></select></div>
      </div>
      <div class="tp-body" data-tb="pos" hidden><div id="tp-plist"></div></div>
      <div class="od-foot"><button type="button" id="tp-submit"></button></div>`;
    document.body.appendChild(panel);
    const q = s => panel.querySelector(s), all = (s, fn) => panel.querySelectorAll(s).forEach(fn);
    q('#tp-close').onclick = closePanel; q('#tp-set').onclick = () => SETTINGS.open('trade');
    all('[data-tt]', b => b.onclick = () => { T.tab = b.dataset.tt; all('[data-tt]', x => x.classList.toggle('on', x === b)); all('[data-tb]', x => x.hidden = x.dataset.tb !== T.tab); q('.od-foot').hidden = T.tab !== 'order'; renderPanel(true); });
    all('[data-side]', b => b.onclick = () => { T.side = b.dataset.side; T.sent = false; renderPanel(true); });
    all('[data-ty]', b => b.onclick = () => { T.type = b.dataset.ty; T.sent = false; if (T.type !== 'market' && !T.exSet) { T.tpOn = true; T.slOn = true; } renderPanel(true); });   // stop, target and prices stay where you put them
    all('[data-st]', i => i.onclick = () => { if (ref() == null) return; T.px[pk()] = roundTick(getPrice() + +i.dataset.st * tk(), S.sym); T.sent = false; renderPanel(true); });
    all('[data-q]', i => i.onclick = () => { T.qty = Math.max(1, getQty() + +i.dataset.q); T.sent = false; renderPanel(true); });
    all('[data-qq]', i => i.onclick = () => { T.qty = +i.dataset.qq; T.sent = false; renderPanel(true); });
    const num = (id, fn) => { const el = q(id); el.onfocus = () => { T.editing = id; el.select(); }; el.onblur = () => { T.editing = null; renderPanel(true); }; el.oninput = () => { const v = parseFloat(el.value); if (isFinite(v)) { fn(v); renderPanel(false); } }; };
    num('#tp-price', v => { if (v > 0 && ref() != null) { T.px[pk()] = v; T.sent = false; } });
    num('#tp-qty', v => { T.qty = Math.max(1, Math.round(v)); T.sent = false; });
    for (const k of ['tp', 'sl']) {
      num(`#tp-${k}p`, v => setLev(k, v)); num(`#tp-${k}t`, v => setTicks(k, Math.round(v)));
      q(`#tp-${k}on`).onchange = e => { T[k + 'On'] = e.target.checked; T.exSet = true; T.sent = false; saveTk(); renderPanel(true); };
    }
    q('#tp-tif').onchange = e => { T.tif = e.target.value; };
    q('#tp-submit').onclick = submit;
    panel.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.target.blur(); submit(); } if (e.key === 'Escape') closePanel(); });
  }
  async function submit() {
    if (PX[S.sym] == null || (T.type === 'market' && Date.now() - (PXT[S.sym] || 0) > 1200)) await Promise.race([fetchPx(S.sym), new Promise(r => setTimeout(r, 700))]);   // fill on a fresh price, never wait long
    const r = ref(); if (r == null) { UI.toast('No price yet for ' + S.sym, 'err'); return; }
    const o = { sym: S.sym, side: T.side, type: T.type, qty: getQty(), price: getPrice(), tp: T.tpOn ? lev('tp') : null, sl: T.slOn ? lev('sl') : null, tif: T.tif };
    T.sent = true;   // the real order lines take over from the preview; the next order starts with the same distances
    if (place(o)) T.want[o.side] = {}; else T.sent = false; renderPanel(true);
  }
  function renderPanel(full) {
    updAcct(); if (!isOpen()) return;
    const q = s => panel.querySelector(s), sym = S.sym, sp = spec(sym), px = PX[sym], d = dp(sym), dd = Math.max(d, 2);
    q('#tp-sym').textContent = sym; q('#tp-kind').textContent = sp.fut ? 'Future' : /=X$/.test(sym) ? 'FX' : /-USD$/.test(sym) ? 'Crypto' : 'Stock';
    const setP = (el, v) => { const old = parseFloat(el.dataset.v); el.textContent = f2(v, d); if (v != null && isFinite(old) && v !== old) { el.parentElement.classList.remove('fl-up', 'fl-dn'); void el.offsetWidth; el.parentElement.classList.add(v > old ? 'fl-up' : 'fl-dn'); } el.dataset.v = v; };
    setP(q('#tp-bid'), px); setP(q('#tp-ask'), px != null ? px + sp.tick : null);
    const seg = (a, v) => panel.querySelectorAll(`[data-${a}]`).forEach(b => { const on = b.dataset[a] === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    const r = ref(), qty = getQty(), price = getPrice(); seg('side', T.side); seg('ty', T.type); seg('qq', qty);
    q('#tp-typen').textContent = TYPE_TXT[T.type]; q('#tp-pricef').hidden = T.type === 'market';
    if (price != null) { const n = Math.round((price - (T.side === 'buy' ? px + sp.tick : px)) / sp.tick); q('#tp-pricehint').textContent = n ? `${Math.abs(n)} ticks ${n > 0 ? 'above' : 'below'} now` : 'at the current price'; }
    const val = (id, v) => { if (full || T.editing !== id) q(id).value = v; };
    val('#tp-price', price != null ? price.toFixed(dd) : ''); val('#tp-qty', qty); q('#tp-unit').textContent = sp.fut ? 'contracts' : 'shares';
    const usd = {}, tks = {};
    for (const k of ['tp', 'sl']) {
      const on = T[k + 'On'], v = lev(k), box = panel.querySelector(`[data-ex="${k}"]`), mv = on && levMoved(k), n = q(`#tp-${k}n`); q(`#tp-${k}on`).checked = on; box.classList.toggle('on', on);
      if (v == null) continue; tks[k] = Math.round(Math.abs(v - r) / sp.tick); usd[k] = Math.abs(v - r) * sp.pv * qty;
      val(`#tp-${k}p`, v.toFixed(dd)); val(`#tp-${k}t`, tks[k]);
      q(`#tp-${k}h`).textContent = on ? (k === 'tp' ? '+' : '−') + money(usd[k]) : 'Off';
      n.hidden = !mv; if (mv) n.textContent = `${f2(T.want[T.side][k], d)} is ${(T.want[T.side][k] > r) ? 'above' : 'below'} the entry, so it keeps the same distance.`;
    }
    const rr = q('#tp-rr'), both = r != null && T.tpOn && T.slOn; rr.hidden = !both;
    if (both) { q('#tp-rrl').textContent = '−$' + Math.round(usd.sl).toLocaleString('en-US'); q('#tp-rrw').textContent = '+$' + Math.round(usd.tp).toLocaleString('en-US'); q('#tp-rrb').style.width = (usd.sl / (usd.sl + usd.tp || 1) * 100).toFixed(1) + '%'; q('#tp-rrt').innerHTML = `Risk / reward <b>1 : ${(tks.tp / (tks.sl || 1)).toFixed(2)}</b>`; }
    const tt = totals(), notional = r ? r * qty * sp.pv : 0;
    q('#tp-info').innerHTML = `<span>Trade value</span><b>${notional ? money(notional) : '—'}</b><span>${sp.fut ? 'One point / one tick' : 'Tick'}</span><b>${sp.fut ? `$${sp.pv} / $${(sp.pv * sp.tick).toFixed(2)}` : sp.tick}</b><span>Account equity</span><b>${money(tt.eq)}</b>`;
    PC.redraw();
    const sb = q('#tp-submit'); sb.className = T.side;
    sb.innerHTML = `${T.side === 'buy' ? 'Buy' : 'Sell'} ${qty} ${sym}<small>${T.type === 'market' ? 'at market' : `${T.type} at ${f2(price, d)}`}${T.slOn && r != null ? ` · stop ${f2(lev('sl'), d)}` : ''}${T.tpOn && r != null ? ` · target ${f2(lev('tp'), d)}` : ''}</small>`;
    const p = A.pos[sym];
    q('#tp-pos').innerHTML = p ? (() => { const u = unreal(sym); return `<div class="od-pos"><div><span class="${p.qty > 0 ? 'up' : 'down'}">${p.qty > 0 ? 'Long' : 'Short'} ${Math.abs(p.qty)}</span><small>from ${f2(p.avg, d)}</small></div><b class="${u >= 0 ? 'up' : 'down'}">${u >= 0 ? '+' : ''}${money(u)}</b><button type="button" data-a="flat">Close</button><button type="button" data-a="rev">Reverse</button></div>`; })() : '';
    panel.querySelectorAll('#tp-pos [data-a]').forEach(b => b.onclick = () => b.dataset.a === 'flat' ? flatten(sym) : reverse(sym));
    const pos = Object.entries(A.pos); q('#tp-npos').textContent = pos.length ? `(${pos.length})` : '';
    if (T.tab === 'pos') q('#tp-plist').innerHTML = `<div class="od-info"><span>Equity</span><b>${money(tt.eq)}</b><span>Open P&amp;L</span><b class="${tt.unreal >= 0 ? 'up' : 'down'}">${money(tt.unreal)}</b><span>Realized</span><b class="${A.realized >= 0 ? 'up' : 'down'}">${money(A.realized)}</b></div>` +
      (pos.length ? pos.map(([s, p]) => { const u = unreal(s); return `<div class="od-pos"><div><a data-open="${s}">${s}</a><small>${p.qty > 0 ? 'Long' : 'Short'} ${Math.abs(p.qty)} from ${f2(p.avg, dp(s))}</small></div><b class="${u >= 0 ? 'up' : 'down'}">${u >= 0 ? '+' : ''}${money(u)}</b><button type="button" data-flat="${s}">Close</button></div>`; }).join('') : '<p class="od-note">No open positions.</p>') +
      `<button type="button" id="tp-acctbtn" class="od-wide">Open the full account</button>`;
    panel.querySelectorAll('#tp-plist [data-flat]').forEach(b => b.onclick = () => flatten(b.dataset.flat));
    panel.querySelectorAll('#tp-plist [data-open]').forEach(a => a.onclick = () => setSymbol(a.dataset.open));
    const ab = q('#tp-acctbtn'); if (ab) ab.onclick = () => { document.body.classList.remove('bcol'); WS.showTabs(); openTab('paper'); };
  }
  function updAcct() { const tt = totals(), el = document.querySelector('#tk-acct'); if (el) el.innerHTML = `<b class="${tt.eq >= A.start ? 'up' : 'down'}">${money(tt.eq)}</b>`; }
  function renderTicket() { updAcct(); if (isOpen() && !T.editing) renderPanel(false); }

  // ---------------------------------------------------------------- PAPER tab
  function renderTab() {
    const el = $('#paper-body'); if (!el) return;
    const t = totals(), st = stats(), pct = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
    const cl = v => v >= 0 ? 'up' : 'down', sg = v => (v >= 0 ? '+' : '−') + money(Math.abs(v)).replace('−', '');
    const card = (k, v) => `<div class="pp-c"><small>${k}</small><b>${v}</b></div>`;
    $('#pp-stats').innerHTML = `<div class="pp-hero"><div class="pp-eq"><small>Equity</small><b class="${t.eq >= A.start ? 'up' : 'down'}">${money(t.eq)}</b><em class="${cl(t.ret)}">${t.ret >= 0 ? '▲' : '▼'} ${pct(Math.abs(t.ret))} since start</em></div>
      <div class="pp-side">${card('Balance', money(t.bal))}${card('Open P&L', `<span class="${cl(t.unreal)}">${sg(t.unreal)}</span>`)}${card('Realized', `<span class="${cl(A.realized)}">${sg(A.realized)}</span>`)}</div></div>
      <div class="pp-mini">${card('Closed trades', st.trades)}${card('Win rate', pct(st.win))}${card('Profit factor', st.pf == null ? '—' : st.pf.toFixed(2))}${card('Avg win / loss', `${st.avgW == null ? '—' : money(st.avgW)} <i>/</i> ${st.avgL == null ? '—' : money(st.avgL)}`)}${card('Sharpe (per trade)', st.sharpe == null ? '—' : st.sharpe.toFixed(2))}${card('Max drawdown', `<span class="down">${pct(st.mdd)}</span>`)}${card('Exposure', money(t.expo))}${card('Commissions', money(A.comm))}</div>`;
    const pos = Object.entries(A.pos);
    $('#pp-pos').innerHTML = '<tr><th class="l">Symbol</th><th>Side</th><th>Qty</th><th>Avg</th><th>Last</th><th>P&L $</th><th>P&L %</th><th></th></tr>' + (pos.length ? pos.map(([s, p]) => {
      const u = unreal(s), px = PX[s], pc = px ? (px / p.avg - 1) * Math.sign(p.qty) : null;
      return `<tr><td><a data-open="${s}">${s}</a></td><td><span class="pp-pill ${p.qty > 0 ? 'up' : 'down'}">${p.qty > 0 ? 'LONG' : 'SHORT'}</span></td><td>${Math.abs(p.qty)}</td><td>${f2(p.avg, dp(s))}</td><td>${f2(px, dp(s))}</td>
        <td class="${u >= 0 ? 'up' : 'down'}">${money(u)}</td><td class="${pc >= 0 ? 'up' : 'down'}">${pc == null ? '—' : (pc * 100).toFixed(2) + '%'}</td><td class="r"><button class="pp-btn" data-flat="${s}">Close</button><button class="pp-btn" data-rev="${s}">Reverse</button></td></tr>`;
    }).join('') : '<tr><td colspan="8" class="pp-empty">No open positions. Press TRADE at the top, or right-click the chart.</td></tr>');
    $('#pp-ord').innerHTML = '<tr><th>#</th><th class="l">Symbol</th><th>Side</th><th>Type</th><th>Qty</th><th>Price</th><th>Dist.</th><th></th></tr>' + (A.orders.length ? A.orders.map(o => {
      const px = PX[o.sym], dist = px && o.price ? (o.price / px - 1) * 100 : null;
      return `<tr><td>${o.id}</td><td><a data-open="${o.sym}">${o.sym}</a></td><td><span class="pp-pill ${o.side === 'buy' ? 'up' : 'down'}">${o.side.toUpperCase()}</span></td><td>${o.type.toUpperCase()}${o.tag ? ' · ' + o.tag : ''}</td><td>${o.qty}</td><td>${o.price ? f2(o.price, dp(o.sym)) : 'MKT'}</td><td class="dim">${dist == null ? '' : dist.toFixed(2) + '%'}</td><td><button class="pp-btn" data-cancel="${o.id}">Cancel</button></td></tr>`;
    }).join('') : '<tr><td colspan="8" class="pp-empty">No working orders.</td></tr>');
    $('#pp-fills').innerHTML = '<tr><th class="l">Time</th><th class="l">Symbol</th><th>Side</th><th>Qty</th><th>Price</th><th>Type</th><th>P&L</th><th>Comm.</th></tr>' + (A.fills.length ? A.fills.slice(0, 200).map(f =>
      `<tr><td class="dim">${new Date(f.t).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td><td>${f.sym}</td><td><span class="pp-pill ${f.side === 'buy' ? 'up' : 'down'}">${f.side.toUpperCase()}</span></td><td>${f.qty}</td><td>${f2(f.price, dp(f.sym))}</td><td class="dim">${f.type}${f.tag ? ' · ' + f.tag : ''}</td><td class="${f.pnl > 0 ? 'up' : f.pnl < 0 ? 'down' : 'dim'}">${f.pnl ? money(f.pnl) : '—'}</td><td class="dim">${money(f.comm)}</td></tr>`).join('') : '<tr><td colspan="8" class="dim">No fills yet.</td></tr>');
    $$('#paper-body [data-flat]').forEach(b => b.onclick = () => flatten(b.dataset.flat));
    $$('#paper-body [data-rev]').forEach(b => b.onclick = () => reverse(b.dataset.rev));
    $$('#paper-body [data-cancel]').forEach(b => b.onclick = () => cancel(+b.dataset.cancel));
    $$('#paper-body [data-open]').forEach(a => a.onclick = () => setSymbol(a.dataset.open));
    const eq = A.eq.length ? A.eq : [[Date.now(), A.start]];
    QT.lines($('#c-paper'), { x: eq.map(e => new Date(e[0]).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })), series: [
      { name: 'equity', data: eq.map(e => e[1]), color: QT.C.amber, width: 2, fill: QT.C.amber + '22' }, { name: 'start', data: eq.map(() => A.start), color: '#64748b', dash: [4, 3] }] },
      { title: `Equity curve · ${money(t.eq)}`, xlen: 11 });
  }
  function render() { renderTicket(); if (S.tab === 'paper') renderTab(); PC.redraw(); }

  // ---------------------------------------------------------------- chart integration
  function exitLine(id, k, price, entry, qty, sym, more) {   // a stop or target line; the money and ticks follow while you drag it
    const sp = spec(sym), live = v => { const u = (v - entry) * qty * sp.pv; return { text: `${u >= 0 ? '+' : '−'}$${Math.abs(Math.round(u)).toLocaleString('en-US')}`, sub: `${Math.round(Math.abs(v - entry) / sp.tick)} ticks` }; };
    return Object.assign({ id, kind: 'order', price, draggable: true, color: k === 'tp' ? '#22c55e' : '#ef4444', tag: k === 'tp' ? 'Take profit' : 'Stop loss', live }, live(price), more);
  }
  function chartLines(sym) {
    const out = [], d = dp(sym), p = A.pos[sym];
    const c = cfg();
    if (p && c.showPositions) {
      const u = unreal(sym), px = PX[sym], pts = px != null ? (px - p.avg) * Math.sign(p.qty) : 0;
      const pl = c.plMode === 'pts' ? `${pts >= 0 ? '+' : ''}${f2(pts, d)} pts` : c.plMode === 'pct' ? `${pts >= 0 ? '+' : ''}${(pts / p.avg * 100).toFixed(2)}%` : (u >= 0 ? '+' : '') + money(u);
      out.push({ id: 'pos', kind: 'position', price: p.avg, color: u > 0 ? '#22c55e' : u < 0 ? '#ef4444' : '#a3a3a3',
        tag: `${p.qty > 0 ? 'Long' : 'Short'} ${Math.abs(p.qty)}`, text: pl, sub: 'from ' + f2(p.avg, d), cancel: true });
    }
    if (isOpen() && T.tab === 'order' && !T.sent && sym === S.sym && ref() != null) {   // entry / take profit / stop loss preview: drag them
      const r = ref(), sp = spec(sym), q = getQty(), mk = T.type === 'market', zone = { id: 'pv-e', p: r };
      if (!mk) out.push({ id: 'pv-e', kind: 'order', price: r, draggable: true, color: '#f2f2f2', tag: `${T.side === 'buy' ? 'Buy' : 'Sell'} ${T.type}`, text: `${q} ${sp.fut ? (q > 1 ? 'contracts' : 'contract') : (q > 1 ? 'shares' : 'share')}` });
      if (T.tpOn) out.push(exitLine('pv-tp', 'tp', lev('tp'), r, sgn() * q, sym, { follow: 'pv-e', zone, cancel: true }));
      if (T.slOn) out.push(exitLine('pv-sl', 'sl', lev('sl'), r, sgn() * q, sym, { follow: 'pv-e', zone, cancel: true }));
    }
    if (c.showOrders) for (const o of A.orders.filter(o => o.sym === sym && o.price)) {
      const ent = p ? p.avg : o.price, dir = o.side === 'buy' ? 1 : -1;
      if (o.tag === 'TP' || o.tag === 'SL') out.push(exitLine(o.id, o.tag.toLowerCase(), o.price, ent, -dir * o.qty, sym, { cancel: true }));
      else {
        out.push({ id: o.id, kind: 'order', price: o.price, draggable: true, cancel: true, color: '#f2f2f2', tag: `${o.side === 'buy' ? 'Buy' : 'Sell'} ${o.type}`, text: String(o.qty), sub: 'waiting' });
        for (const k of ['tp', 'sl']) if (o[k]) out.push(exitLine(o.id + ':' + k, k, o[k], o.price, dir * o.qty, sym, { cancel: true, follow: o.id }));
      }
    }
    if (PV && PV.sym === sym && PV.lines) for (const l of PV.lines) out.push(l);
    return out;
  }
  function chartMenu({ price, last, sym, dec: dd }) {
    const q = getQty(), ps = QT.fmt(price, dd), p = A.pos[sym], c = cfg(), sgn = s => s === 'buy' ? 1 : -1;
    const bk = (side, ref) => ({ tp: ref + sgn(side) * c.tpPts, sl: ref - sgn(side) * c.slPts });
    const items = [
      { label: `<b class="up">Buy ${q} market</b>`, icon: '▲', hint: last ? QT.fmt(last, dd) : '', action: () => place({ sym, side: 'buy', qty: q, type: 'market' }) },
      { label: `<b class="down">Sell ${q} market</b>`, icon: '▼', hint: last ? QT.fmt(last, dd) : '', action: () => place({ sym, side: 'sell', qty: q, type: 'market' }) },
      price < last ? { label: `Buy ${q} limit @ ${ps}`, icon: '▲', cls: 'up', action: () => place({ sym, side: 'buy', qty: q, type: 'limit', price }) } : { label: `Buy ${q} stop @ ${ps}`, icon: '▲', cls: 'up', action: () => place({ sym, side: 'buy', qty: q, type: 'stop', price }) },
      price > last ? { label: `Sell ${q} limit @ ${ps}`, icon: '▼', cls: 'down', action: () => place({ sym, side: 'sell', qty: q, type: 'limit', price }) } : { label: `Sell ${q} stop @ ${ps}`, icon: '▼', cls: 'down', action: () => place({ sym, side: 'sell', qty: q, type: 'stop', price }) },
      { label: `Buy ${q} @ ${ps} + TP ${c.tpPts} / SL ${c.slPts} pts`, icon: IC('buy'), action: () => place(Object.assign({ sym, side: 'buy', qty: q, type: price < last ? 'limit' : 'stop', price }, bk('buy', price))) },
      { label: `Sell ${q} @ ${ps} + TP ${c.tpPts} / SL ${c.slPts} pts`, icon: IC('sell'), action: () => place(Object.assign({ sym, side: 'sell', qty: q, type: price > last ? 'limit' : 'stop', price }, bk('sell', price))) },
    ];
    if (p) items.push({ label: `Flatten ${p.qty > 0 ? 'long' : 'short'} ${Math.abs(p.qty)} (${money(unreal(sym))})`, icon: IC('flatten'), cls: 'acc', action: () => flatten(sym) }, { label: 'Reverse position', icon: IC('flip'), action: () => reverse(sym) });
    if (A.orders.some(o => o.sym === sym)) items.push({ label: `Cancel all ${sym} orders`, icon: '✕', action: () => { A.orders.filter(o => o.sym === sym).forEach(o => cancel(o.id, true)); UI.toast('Orders cancelled', 'info'); } });
    return [{ header: 'Paper trading' }, ...items];
  }
  function lineMenu(id) {
    if (id === 'pos') { const s = S.sym; return [{ header: 'Position' }, { label: 'Flatten (close at market)', icon: IC('flatten'), cls: 'acc', action: () => flatten(s) }, { label: 'Reverse', icon: IC('flip'), action: () => reverse(s) }]; }
    if (typeof id === 'string') return [{ header: 'Drag the line to move it' }];
    const o = A.orders.find(x => x.id === id); if (!o) return [{ header: 'order gone' }];
    return [{ header: `Order #${o.id} · ${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.qty}` }, { label: 'Drag the line to move the price', icon: IC('arrowsV'), disabled: true },
      { label: 'Change price…', icon: IC('pencil'), action: () => { UI.ask('New price:', o.price).then(t => { const v = parseFloat(t); if (isFinite(v)) modify(o.id, v); }); } },
      { label: 'Cancel order', icon: '✕', cls: 'red', action: () => cancel(o.id) }];
  }
  function previewShare() {
    if (document.body.classList.contains('solo')) { window.addEventListener('message', e => { const m = e.data; if (e.origin === location.origin && m && m.rodPv) { PV = m.rodPv; PC.redraw(); } }); return; }
    let last = '', n = 0;
    setInterval(() => {
      const host = document.getElementById('mc'); if (!host || !host.querySelector('iframe')) { last = ''; return; }
      const ls = isOpen() && T.tab === 'order' ? chartLines(S.sym).filter(l => String(l.id).startsWith('pv-')).map(l => Object.assign({}, l, { draggable: false, cancel: false, live: undefined })) : [];
      const j = JSON.stringify({ sym: S.sym, ls }); if (j === last && ++n % 6) return; last = j;
      host.querySelectorAll('iframe').forEach(f => { try { f.contentWindow.postMessage({ rodPv: { sym: S.sym, lines: ls } }, location.origin); } catch (x) { } });
    }, 300);
  }
  function init() {
    previewShare();
    PC.setExternal({
      lines: chartLines, menu: chartMenu, lineMenu,
      marks: sym => A.fills.filter(f => f.sym === sym).map(f => ({ t: f.t, p: f.price, side: f.side, qty: f.qty })),
      onDrag: (id, price) => {
        if (id === 'pos') return;
        if (typeof id === 'string' && id.startsWith('pv-')) { const v = roundTick(price, S.sym); if (id === 'pv-e') moveEntry(v); else setLev(id.slice(3), v); renderPanel(true); PC.redraw(); return; }
        if (typeof id === 'string' && id.includes(':')) { const [n, k] = id.split(':'), o = A.orders.find(x => x.id === +n); if (!o) return; const v = roundTick(price, o.sym), up = (k === 'tp') === (o.side === 'buy');
          if (up ? v <= o.price : v >= o.price) { UI.toast(`The ${k === 'tp' ? 'take profit' : 'stop loss'} must be ${up ? 'above' : 'below'} the entry`, 'err'); return; } o[k] = v; save(); render(); return; }
        modify(id, price); },
      onCancel: id => {
        if (id === 'pv-tp' || id === 'pv-sl') { T[id.slice(3) + 'On'] = false; T.exSet = true; saveTk(); renderPanel(true); return; }
        if (typeof id === 'string' && id.includes(':')) { const [n, k] = id.split(':'), o = A.orders.find(x => x.id === +n); if (o) { o[k] = null; save(); render(); UI.toast(`${k === 'tp' ? 'Take profit' : 'Stop loss'} removed from order #${n}`, 'info'); } return; }
        const act = () => { if (id === 'pos') flatten(S.sym); else cancel(id); };
        if (cfg().confirmX === false) return act();
        const sym = S.sym, d = dp(sym);
        if (id === 'pos') { const ps = A.pos[sym]; if (!ps || !ps.qty) return act(); const u = unreal(sym);
          UI.confirmX({ sym, sub: sp0(sym), title: 'Close this position at market?', detail: `${ps.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(ps.qty)} @ ${f2(ps.avg, d)}  ·  ${u >= 0 ? '+' : '−'}$${f2(Math.abs(u), 2)} now`, cls: u >= 0 ? 'up' : 'down', ok: 'Close position' }).then(y => { if (y) act(); }); }
        else { const o = A.orders.find(x => x.id === id); if (!o) return act();
          UI.confirmX({ sym: o.sym || sym, sub: 'Working order', title: 'Cancel this order?', detail: `${o.side.toUpperCase()} ${o.type.toUpperCase()}${o.tag ? ' ' + o.tag : ''} ${o.qty} @ ${f2(o.price, d)}`, ok: 'Cancel order', keep: 'Keep order' }).then(y => { if (y) act(); }); }
      },
      order: (side, price) => { const last = PX[S.sym]; place({ sym: S.sym, side, qty: getQty(), type: (side === 'buy') === (price < last) ? 'limit' : 'stop', price }); },
      bracket: (side, entry, tp, sl) => { const last = PX[S.sym]; place({ sym: S.sym, side, qty: getQty(), type: (side === 'buy') === (entry < last) ? 'limit' : 'stop', price: entry, tp, sl }); },
    });
    $('#pp-reset').onclick = () => { UI.sure('Reset the paper account to $100,000? Positions, orders and history are deleted.', 'Reset').then(y => { if (y) reset(); }); };
    $('#pp-csv').onclick = () => {
      const rows = [['time', 'symbol', 'side', 'qty', 'price', 'type', 'pnl', 'commission']].concat(A.fills.map(f => [new Date(f.t).toISOString(), f.sym, f.side, f.qty, f.price, f.type + (f.tag ? ' ' + f.tag : ''), f.pnl.toFixed(2), f.comm.toFixed(2)]));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' })); a.download = 'rod-paper-trades.csv'; a.click();
    };
  }
  // ---------------------------------------------------------------- TRADE button menu (Paper / Rithmic)
  const fast = () => isOpen() || Object.keys(A.pos).includes(S.sym) || A.orders.some(o => o.sym === S.sym);
  function acctMenu(anchor) {
    let m = document.getElementById('acct-menu'); if (m) { m.remove(); return; }
    m = document.createElement('div'); m.id = 'acct-menu'; m.className = 'acct-menu';
    const tt = totals();
    m.innerHTML = `<div class="am-h">Trade with</div>
      <button class="am-i" data-a="paper"><img src="paper-logo.png" alt=""><span><b>Paper trading</b><small>Practice account · equity ${money(tt.eq)}</small></span><em>ready</em></button>
      <button class="am-i off" data-a="rithmic"><i class="am-r"><img src="/rithmic/rithmic-icon.png" alt="Rithmic"></i><span><b>Rithmic</b><small>Eval or funded account · sign in</small></span><em>beta</em></button>
      <div class="am-n" hidden></div>`;
    const r = anchor.getBoundingClientRect(); m.style.top = (r.bottom + 6) + 'px'; m.style.left = Math.max(8, Math.min(r.left, innerWidth - 330)) + 'px';
    document.body.appendChild(m);
    const off = e => { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
    m.querySelector('[data-a=paper]').onclick = () => { m.remove(); document.removeEventListener('mousedown', off, true); openPanel(); };
    m.querySelector('[data-a=rithmic]').onclick = () => { m.remove(); document.removeEventListener('mousedown', off, true); rithmicDialog(); };
  }
  // ---------------------------------------------------------------- Rithmic login (evaluation / funded account)
  async function rithmicDialog() {
    const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let st = {}; try { st = await api('rithmic_status'); } catch (e) { st = { state: {}, systems: ['Rithmic Paper Trading', 'Rithmic 01', 'Rithmic 04 Colo', 'Rithmic Test'] }; }
    const S0 = st.state || {}, systems = st.systems || [];
    let user0 = ''; try { user0 = localStorage.getItem('rod.rt.user') || ''; } catch (e) { }
    const m = document.createElement('div'); m.className = 'cx-bg rx-bg';
    const attr = `<div class="rx-attr"><div class="rx-logos"><img src="/rithmic/market-data-white.png" alt="Market Data by Rithmic" height="17"><img src="/rithmic/omne-white.png" alt="Powered by OMNE" height="24"></div>
      <p>The R | Protocol API&trade; software is Copyright &copy; 2026 by Rithmic, LLC. All rights reserved. Trading Platform by Rithmic&trade; is a trademark of Rithmic, LLC.</p>
      <p>The OMNE&trade; software is Copyright &copy; 2026 by Omnesys, LLC and Omnesys Technologies, Inc. All rights reserved. Powered by OMNE&trade; is a trademark of Omnesys, LLC and Omnesys Technologies, Inc.</p></div>`;
    const sysOpts = systems.map(x => `<option>${esc(x)}</option>`).join('') + '<option value="__other">Other (my prop firm gave me a name)</option>';
    const form = () => `<div class="rx-seg" id="rx-kind"><button data-k="eval" class="on">Evaluation</button><button data-k="funded">Funded</button></div>
      <label class="rx-l">Username<input id="rx-u" autocomplete="username" spellcheck="false" value="${esc(user0)}" placeholder="your Rithmic username"></label>
      <label class="rx-l">Password<span class="rx-pw"><input id="rx-p" type="password" autocomplete="current-password" placeholder="your Rithmic password"><button type="button" id="rx-eye" title="Show / hide">👁</button></span></label>
      <label class="rx-l">System<select id="rx-s">${sysOpts}</select></label>
      <input id="rx-so" class="rx-so" hidden placeholder="type the system name from your prop firm" spellcheck="false">
      <label class="rx-rem"><input type="checkbox" id="rx-r" ${user0 ? 'checked' : ''}> Remember my username <small>(never the password)</small></label>
      <div class="rx-msg" id="rx-msg" hidden></div>
      <div class="cx-b"><button class="cx-keep" data-c>Cancel</button><button class="cx-ok rx-go" id="rx-go">Connect</button></div>
      <div class="rx-foot">Your password stays on this computer and goes only to Rithmic. It is never saved.</div>${attr}`;
    const done = () => `<div class="rx-ok"><i></i><b>Connected to Rithmic</b><span>${esc(S0.user)} · ${esc(S0.system)} · ${S0.kind === 'funded' ? 'Funded' : 'Evaluation'}</span><small>Beta: orders are not enabled yet. Use Paper trading to place trades.</small></div>
      <div class="cx-b"><button class="cx-keep" data-c>Close</button><button class="cx-ok rx-go" id="rx-out">Disconnect</button></div>${attr}`;
    m.innerHTML = `<div class="cx-card rx-card" role="dialog" aria-modal="true"><div class="cx-top"><i class="am-r"><img src="/rithmic/rithmic-icon.png" alt="Rithmic"></i><div><div class="cx-sym">Connect Rithmic</div><div class="cx-sub">Evaluation or funded account</div></div></div><div id="rx-body">${S0.connected ? done() : form()}</div></div>`;
    document.body.appendChild(m); const q = s => m.querySelector(s);
    const end = () => { m.classList.add('out'); setTimeout(() => m.remove(), 140); };
    m.addEventListener('mousedown', e => { if (e.target === m) end(); }); m.onkeydown = e => { if (e.key === 'Escape') end(); };
    const wire = () => {
      q('[data-c]').onclick = end;
      const out = q('#rx-out'); if (out) { out.onclick = async () => { try { await fetch('/api/rithmic/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (e) { } S0.connected = false; rtFooter(false); q('#rx-body').innerHTML = form(); wire(); }; return; }
      let kind = 'eval';
      q('#rx-kind').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; q('#rx-kind').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
      q('#rx-eye').onclick = () => { const p = q('#rx-p'); p.type = p.type === 'password' ? 'text' : 'password'; };
      q('#rx-s').onchange = () => { q('#rx-so').hidden = q('#rx-s').value !== '__other'; if (!q('#rx-so').hidden) q('#rx-so').focus(); };
      const msg = (t, cls) => { const n = q('#rx-msg'); n.hidden = !t; n.className = 'rx-msg ' + (cls || ''); n.textContent = t || ''; };
      const go = async () => {
        const user = q('#rx-u').value.trim(), password = q('#rx-p').value, sv = q('#rx-s').value, system = sv === '__other' ? q('#rx-so').value.trim() : sv;
        if (!user || !password || !system) { msg('Fill in your username, password and system.', 'err'); return; }
        const b = q('#rx-go'); b.disabled = true; b.textContent = 'Connecting…'; msg('Connecting to Rithmic…', 'info');
        try { localStorage.setItem('rod.rt.user', q('#rx-r').checked ? user : ''); } catch (e) { }
        let r; try { r = await (await fetch('/api/rithmic/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user, password, system, kind }) })).json(); } catch (e) { r = { ok: false, error: 'Could not reach the app. Try again.' }; }
        q('#rx-p').value = ''; b.disabled = false; b.textContent = 'Connect';
        if (r && r.ok) { Object.assign(S0, r.state || {}, { connected: true }); rtFooter(true); q('#rx-body').innerHTML = done(); wire(); } else msg((r && r.error) || 'Could not connect to Rithmic.', 'err');
      };
      q('#rx-go').onclick = go; m.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') go(); });
      (q('#rx-u').value ? q('#rx-p') : q('#rx-u')).focus();
    };
    wire();
  }
  // Rithmic attribution strip: shown whenever the app is connected to Rithmic (logos + copyright notices they require)
  function rtFooter(on) {
    let f = document.getElementById('rt-attr');
    if (!on) { if (f) f.remove(); return; }
    if (f) return;
    f = document.createElement('div'); f.id = 'rt-attr';
    f.title = 'The R | Protocol API software is Copyright © 2026 by Rithmic, LLC. All rights reserved. Trading Platform by Rithmic is a trademark of Rithmic, LLC. The OMNE software is Copyright © 2026 by Omnesys, LLC and Omnesys Technologies, Inc. All rights reserved. Powered by OMNE is a trademark of Omnesys, LLC and Omnesys Technologies, Inc.';
    f.innerHTML = '<img src="/rithmic/market-data-white.png" alt="Market Data by Rithmic" height="11"><img src="/rithmic/omne-small-white.png" alt="Powered by OMNE" height="11"><span>R | Protocol API&trade; &copy; 2026 Rithmic, LLC. All rights reserved. OMNE&trade; &copy; 2026 Omnesys, LLC and Omnesys Technologies, Inc.</span>';
    document.body.appendChild(f);
  }
  setTimeout(() => { try { api('rithmic_status').then(x => rtFooter(!!(x && x.state && x.state.connected))).catch(() => { }); } catch (e) { } }, 2500);
  return { init, fast, acctMenu, place, cancel, modify, flatten, reverse, reset, feed, renderTab, renderTicket: () => renderTicket(), openPanel, closePanel, togglePanel, beep, totals, get account() { return A; }, PX };
})();
window.PAPER = PAPER;
