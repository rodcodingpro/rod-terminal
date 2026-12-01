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
    return { trades: closes.length, win: closes.length ? wins.length / closes.length : null, pf: gl ? gw / gl : null, avgW: wins.length ? gw / wins.length : null, avgL: losses.length ? -gl / losses.length : null, mdd };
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
  function modify(id, price) { const o = A.orders.find(x => x.id === id); if (!o) return; o.price = roundTick(price, o.sym); save(); UI.toast(`Order #${id} moved to ${f2(o.price, dp(o.sym))}`, 'info'); check(o.sym); render(); }
  function check(sym) {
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
  async function fetchPx(sym) { try { const q = await api('quote?s=' + encodeURIComponent(sym) + '&book=0'); if (q.last != null) feed(sym, q.last); } catch (e) { } }
  function feed(sym, px) { if (px == null || !isFinite(px) || px <= 0) return; const old = PX[sym]; if (old != null && Math.abs(px / old - 1) > .03) { const o = OUT[sym]; if (!o || Math.abs(px / o - 1) > .01) { OUT[sym] = px; return; } } delete OUT[sym]; const ch = PX[sym] !== px; PX[sym] = px; if (A.orders.some(o => o.sym === sym)) check(sym); if (ch && (A.pos[sym] || sym === S.sym)) { renderTicket(); if (S.tab === 'paper') renderTab(); } }
  function symbols() { return [...new Set([...Object.keys(A.pos), ...A.orders.map(o => o.sym)])]; }
  setInterval(() => { for (const s of symbols()) if (s !== S.sym && !(S.quotes[s] && Date.now() - (S.quotes[s]._t || 0) < 6000)) fetchPx(s); snap(); }, 4000);

  // ---------------------------------------------------------------- order panel (opens from the TRADE buttons)
  const T = { side: 'buy', type: 'market', qty: null, tpOn: false, slOn: false, tif: 'Day', price: null, tp: null, sl: null, editing: null, tab: 'order' };
  const getQty = () => T.qty || cfg().defQty;
  let panel = null;
  const isOpen = () => panel && panel.classList.contains('open');
  function openPanel(side) {
    if (!panel) buildPanel();
    if (side) T.side = side;
    panel.classList.add('open'); document.body.classList.add('trade-open');
    resetLevels(); renderPanel(true);
  }
  function closePanel() { if (panel) panel.classList.remove('open'); document.body.classList.remove('trade-open'); }
  function togglePanel() { isOpen() ? closePanel() : openPanel(); }
  const tk = () => spec(S.sym).tick;
  function ref() {   // entry reference: limit/stop price, else ask (buy) / bid (sell)
    const px = PX[S.sym]; if (T.type !== 'market' && T.price) return T.price;
    return px == null ? null : T.side === 'buy' ? px + tk() : px;
  }
  function resetLevels() {
    const px = PX[S.sym], c = cfg(); if (px == null) return;
    if (!T.price || T.sym !== S.sym) T.price = roundTick(T.side === 'buy' ? px - 4 * tk() : px + 4 * tk(), S.sym);
    T.sym = S.sym; const r = ref(), sg = T.side === 'buy' ? 1 : -1;
    T.tp = roundTick(r + sg * c.tpPts, S.sym); T.sl = roundTick(r - sg * c.slPts, S.sym);
  }
  function buildPanel() {
    panel = document.createElement('aside'); panel.id = 'trade-panel';
    panel.innerHTML = `
      <div class="tp-head"><b id="tp-sym"></b><span class="tp-tag" id="tp-kind"></span><span class="spacer"></span>
        <button class="tp-ic" id="tp-set" title="Trading settings">${IC('gear')}</button><button class="tp-ic" id="tp-close" title="Close (Esc)">✕</button></div>
      <div class="tp-tabs"><button data-tt="order" class="on">Order</button><button data-tt="pos">Positions <span id="tp-npos"></span></button></div>
      <div class="tp-body" data-tb="order">
        <div class="tp-sides"><button class="tp-sell" data-side="sell"><span>Sell</span><b id="tp-bid">—</b></button><em id="tp-spread"></em><button class="tp-buy" data-side="buy"><span>Buy</span><b id="tp-ask">—</b></button></div>
        <div class="tp-types">${['market', 'limit', 'stop'].map(t => `<button data-ty="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
        <div class="tp-field" id="tp-pricef"><label>Price</label><div class="tp-in"><input id="tp-price" inputmode="decimal"><span class="tp-step"><i data-st="1">▲</i><i data-st="-1">▼</i></span></div><small id="tp-pricehint"></small></div>
        <div class="tp-field"><label>Quantity <small id="tp-unit"></small></label><div class="tp-in"><input id="tp-qty" inputmode="numeric"><span class="tp-step"><i data-q="1">▲</i><i data-q="-1">▼</i></span></div><small id="tp-qhint"></small></div>
        <div class="tp-info" id="tp-info"></div>
        <div class="tp-sec">Exits</div>
        <div class="tp-exit" data-ex="tp"><label class="tp-sw"><input type="checkbox" id="tp-tpon"><i></i>Take profit</label>
          <div class="tp-2"><input id="tp-tpp" placeholder="price"><input id="tp-tpt" placeholder="ticks"></div><small id="tp-tph"></small></div>
        <div class="tp-exit" data-ex="sl"><label class="tp-sw"><input type="checkbox" id="tp-slon"><i></i>Stop loss</label>
          <div class="tp-2"><input id="tp-slp" placeholder="price"><input id="tp-slt" placeholder="ticks"></div><small id="tp-slh"></small></div>
        <div class="tp-sec">Extra</div>
        <div class="tp-field tp-row"><label>Time in force</label><select id="tp-tif"><option>Day</option><option>GTC</option><option>Week</option></select></div>
        <div id="tp-pos" class="tp-pos"></div>
      </div>
      <div class="tp-body" data-tb="pos" hidden><div id="tp-plist"></div></div>
      <div class="tp-foot"><button id="tp-submit"></button></div>`;
    document.body.appendChild(panel);
    const q = s => panel.querySelector(s);
    q('#tp-close').onclick = closePanel; q('#tp-set').onclick = () => SETTINGS.open('trade');
    panel.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { T.tab = b.dataset.tt; panel.querySelectorAll('[data-tt]').forEach(x => x.classList.toggle('on', x === b)); panel.querySelectorAll('[data-tb]').forEach(x => x.hidden = x.dataset.tb !== T.tab); q('.tp-foot').hidden = T.tab !== 'order'; renderPanel(); });
    panel.querySelectorAll('[data-side]').forEach(b => b.onclick = () => { T.side = b.dataset.side; T.price = null; resetLevels(); renderPanel(true); });
    panel.querySelectorAll('[data-ty]').forEach(b => b.onclick = () => { T.type = b.dataset.ty; T.price = null; resetLevels(); renderPanel(true); });
    panel.querySelectorAll('[data-st]').forEach(i => i.onclick = () => { T.price = roundTick((T.price || ref()) + +i.dataset.st * tk(), S.sym); renderPanel(true); });
    panel.querySelectorAll('[data-q]').forEach(i => i.onclick = () => { T.qty = Math.max(1, getQty() + +i.dataset.q); renderPanel(true); });
    const num = (id, fn) => { const el = q(id); el.onfocus = () => T.editing = id; el.onblur = () => { T.editing = null; renderPanel(true); }; el.oninput = () => { const v = parseFloat(el.value); if (isFinite(v)) { fn(v); renderPanel(false); } }; };
    num('#tp-price', v => { T.price = v; });
    num('#tp-qty', v => { T.qty = Math.max(1, Math.round(v)); });
    const sg = () => T.side === 'buy' ? 1 : -1;
    num('#tp-tpp', v => { T.tp = v; T.tpOn = true; }); num('#tp-slp', v => { T.sl = v; T.slOn = true; });
    num('#tp-tpt', v => { T.tp = roundTick(ref() + sg() * v * tk(), S.sym); T.tpOn = true; }); num('#tp-slt', v => { T.sl = roundTick(ref() - sg() * v * tk(), S.sym); T.slOn = true; });
    q('#tp-tpon').onchange = e => { T.tpOn = e.target.checked; renderPanel(true); }; q('#tp-slon').onchange = e => { T.slOn = e.target.checked; renderPanel(true); };
    q('#tp-tif').onchange = e => { T.tif = e.target.value; };
    q('#tp-submit').onclick = submit;
    panel.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.target.blur(); submit(); } if (e.key === 'Escape') closePanel(); });
  }
  async function submit() {
    if (PX[S.sym] == null) await fetchPx(S.sym);
    const r = ref(); if (r == null) { UI.toast('No price yet for ' + S.sym, 'err'); return; }
    place({ sym: S.sym, side: T.side, type: T.type, qty: getQty(), price: T.type === 'market' ? null : T.price, tp: T.tpOn ? T.tp : null, sl: T.slOn ? T.sl : null, tif: T.tif });
  }
  function renderPanel(full) {
    updAcct(); if (!isOpen()) return;
    const q = s => panel.querySelector(s), sym = S.sym, sp = spec(sym), px = PX[sym], d = dp(sym), c = cfg(), sg = T.side === 'buy' ? 1 : -1;
    if (T.sym !== sym) { T.price = null; resetLevels(); }
    q('#tp-sym').textContent = sym; q('#tp-kind').textContent = sp.fut ? 'FUTURE' : /=X$/.test(sym) ? 'FX' : /-USD$/.test(sym) ? 'CRYPTO' : 'STOCK';
    const bid = px, ask = px != null ? px + sp.tick : null;
    const setP = (el, v) => { const old = parseFloat(el.dataset.v); el.textContent = f2(v, d); if (v != null && isFinite(old) && v !== old) { el.parentElement.classList.remove('fl-up', 'fl-dn'); void el.offsetWidth; el.parentElement.classList.add(v > old ? 'fl-up' : 'fl-dn'); } el.dataset.v = v; };
    setP(q('#tp-bid'), bid); setP(q('#tp-ask'), ask); q('#tp-spread').textContent = sp.tick;
    panel.querySelectorAll('[data-side]').forEach(b => b.classList.toggle('on', b.dataset.side === T.side));
    panel.querySelectorAll('[data-ty]').forEach(b => b.classList.toggle('on', b.dataset.ty === T.type));
    q('#tp-pricef').style.display = T.type === 'market' ? 'none' : '';
    const r = ref(), qty = getQty();
    if (T.type !== 'market' && T.price && px != null) { const tks = Math.round((T.price - (T.side === 'buy' ? ask : bid)) / sp.tick); q('#tp-pricehint').textContent = `${T.side === 'buy' ? 'Ask' : 'Bid'} ${tks >= 0 ? '+' : '−'} ${Math.abs(tks)} ticks`; }
    if (full || T.editing !== '#tp-price') q('#tp-price').value = T.price ? (+T.price).toFixed(Math.max(d, 2)) : '';
    if (full || T.editing !== '#tp-qty') q('#tp-qty').value = qty;
    q('#tp-unit').textContent = sp.fut ? 'contracts' : 'shares';
    const riskPts = T.slOn && r ? Math.abs(r - T.sl) : null;
    q('#tp-qhint').innerHTML = riskPts != null ? `risk <b class="down">$${(riskPts * sp.pv * qty).toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>` : '';
    const tt = totals(), notional = r ? r * qty * sp.pv : 0;
    q('#tp-info').innerHTML = `<span>Trade value</span><b>${notional ? money(notional) : '—'}</b><span>${sp.fut ? 'Point / tick value' : 'Tick'}</span><b>${sp.fut ? `$${sp.pv} / $${(sp.pv * sp.tick).toFixed(2)}` : sp.tick}</b><span>Equity</span><b class="${tt.eq >= A.start ? 'up' : 'down'}">${money(tt.eq)}</b>`;
    q('#tp-tpon').checked = T.tpOn; q('#tp-slon').checked = T.slOn;
    panel.querySelector('[data-ex="tp"]').classList.toggle('on', T.tpOn); panel.querySelector('[data-ex="sl"]').classList.toggle('on', T.slOn);
    if (r != null) {
      if (!T.tp || !T.sl) resetLevels();
      const tpT = Math.round((T.tp - r) * sg / sp.tick), slT = Math.round((r - T.sl) * sg / sp.tick);
      if (full || T.editing !== '#tp-tpp') q('#tp-tpp').value = (+T.tp).toFixed(Math.max(d, 2)); if (full || T.editing !== '#tp-tpt') q('#tp-tpt').value = tpT;
      if (full || T.editing !== '#tp-slp') q('#tp-slp').value = (+T.sl).toFixed(Math.max(d, 2)); if (full || T.editing !== '#tp-slt') q('#tp-slt').value = slT;
      q('#tp-tph').innerHTML = `<span class="up">+${money(Math.abs(T.tp - r) * sp.pv * qty)}</span>`; q('#tp-slh').innerHTML = `<span class="down">−${money(Math.abs(r - T.sl) * sp.pv * qty)}</span>${T.tpOn && T.slOn ? ` · R:R ${(tpT / (slT || 1)).toFixed(2)}` : ''}`;
    }
    const sb = q('#tp-submit'); sb.className = T.side === 'buy' ? 'buy' : 'sell';
    sb.innerHTML = `${T.side === 'buy' ? 'Buy' : 'Sell'}<small>${qty} ${sym} @ ${T.type === 'market' ? 'MARKET' : f2(T.price, d) + ' ' + T.type.toUpperCase()}${T.tpOn || T.slOn ? ' · bracket' : ''}</small>`;
    const p = A.pos[sym];
    q('#tp-pos').innerHTML = p ? (() => { const u = unreal(sym); return `<div class="tk-pl ${u >= 0 ? 'pos' : 'neg'}"><b>${p.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.qty)}</b> @ ${f2(p.avg, d)} <b class="pl">${u >= 0 ? '+' : ''}${money(u)}</b></div>
      <div class="tk-act"><button data-a="flat">Flatten</button><button data-a="rev">Reverse</button></div>`; })() : `<span class="dim">${sym} · no position</span>`;
    panel.querySelectorAll('#tp-pos [data-a]').forEach(b => b.onclick = () => b.dataset.a === 'flat' ? flatten(sym) : reverse(sym));
    const pos = Object.entries(A.pos); q('#tp-npos').textContent = pos.length ? `(${pos.length})` : '';
    if (T.tab === 'pos') q('#tp-plist').innerHTML = `<div class="tp-acct"><span>Equity</span><b class="${tt.eq >= A.start ? 'up' : 'down'}">${money(tt.eq)}</b><span>Unrealized</span><b class="${tt.unreal >= 0 ? 'up' : 'down'}">${money(tt.unreal)}</b><span>Realized</span><b class="${A.realized >= 0 ? 'up' : 'down'}">${money(A.realized)}</b></div>` +
      (pos.length ? pos.map(([s, p]) => { const u = unreal(s); return `<div class="tp-prow ${u >= 0 ? 'pos' : 'neg'}"><a data-open="${s}">${s}</a><span>${p.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.qty)} @ ${f2(p.avg, dp(s))}</span><b>${u >= 0 ? '+' : ''}${money(u)}</b><button data-flat="${s}">✕</button></div>`; }).join('') : '<p class="dim">No open positions.</p>') +
      `<p><button id="tp-acctbtn" class="mini">Open the full account (PAPER tab)</button></p>`;
    panel.querySelectorAll('#tp-plist [data-flat]').forEach(b => b.onclick = () => flatten(b.dataset.flat));
    panel.querySelectorAll('#tp-plist [data-open]').forEach(a => a.onclick = () => setSymbol(a.dataset.open));
    const ab = q('#tp-acctbtn'); if (ab) ab.onclick = () => { document.body.classList.remove('bcol'); openTab('paper'); };
  }
  function updAcct() { const tt = totals(), el = document.querySelector('#tk-acct'); if (el) el.innerHTML = `<b class="${tt.eq >= A.start ? 'up' : 'down'}">${money(tt.eq)}</b>`; }
  function renderTicket() { updAcct(); if (isOpen() && !T.editing) renderPanel(false); }

  // ---------------------------------------------------------------- PAPER tab
  function renderTab() {
    const el = $('#paper-body'); if (!el) return;
    const t = totals(), st = stats(), pct = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
    $('#pp-stats').innerHTML = [['Equity', `<b class="${t.eq >= A.start ? 'up' : 'down'}">${money(t.eq)}</b>`], ['Balance', money(t.bal)], ['Unrealized', `<span class="${t.unreal >= 0 ? 'up' : 'down'}">${money(t.unreal)}</span>`],
      ['Realized', `<span class="${A.realized >= 0 ? 'up' : 'down'}">${money(A.realized)}</span>`], ['Return', `<span class="${t.ret >= 0 ? 'up' : 'down'}">${pct(t.ret)}</span>`], ['Commissions', money(A.comm)],
      ['Closed trades', st.trades], ['Win rate', pct(st.win)], ['Profit factor', st.pf == null ? '—' : st.pf.toFixed(2)], ['Avg win / loss', `${st.avgW == null ? '—' : money(st.avgW)} / ${st.avgL == null ? '—' : money(st.avgL)}`],
      ['Max drawdown', `<span class="down">${pct(st.mdd)}</span>`], ['Exposure', money(t.expo)]].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
    const pos = Object.entries(A.pos);
    $('#pp-pos').innerHTML = '<tr><th>Symbol</th><th>Side</th><th>Qty</th><th>Avg</th><th>Last</th><th>P&L $</th><th>P&L %</th><th></th></tr>' + (pos.length ? pos.map(([s, p]) => {
      const u = unreal(s), px = PX[s], pc = px ? (px / p.avg - 1) * Math.sign(p.qty) : null;
      return `<tr><td><a data-open="${s}">${s}</a></td><td class="${p.qty > 0 ? 'up' : 'down'}">${p.qty > 0 ? 'LONG' : 'SHORT'}</td><td>${Math.abs(p.qty)}</td><td>${f2(p.avg, dp(s))}</td><td>${f2(px, dp(s))}</td>
        <td class="${u >= 0 ? 'up' : 'down'}">${money(u)}</td><td class="${pc >= 0 ? 'up' : 'down'}">${pc == null ? '—' : (pc * 100).toFixed(2) + '%'}</td><td><button class="mini" data-flat="${s}">close</button> <button class="mini" data-rev="${s}">reverse</button></td></tr>`;
    }).join('') : '<tr><td colspan="8" class="dim">No open positions. Use the ORDER TICKET (right) or right-click the chart.</td></tr>');
    $('#pp-ord').innerHTML = '<tr><th>#</th><th>Symbol</th><th>Side</th><th>Type</th><th>Qty</th><th>Price</th><th>Dist.</th><th></th></tr>' + (A.orders.length ? A.orders.map(o => {
      const px = PX[o.sym], dist = px && o.price ? (o.price / px - 1) * 100 : null;
      return `<tr><td>${o.id}</td><td><a data-open="${o.sym}">${o.sym}</a></td><td class="${o.side === 'buy' ? 'up' : 'down'}">${o.side.toUpperCase()}</td><td>${o.type.toUpperCase()}${o.tag ? ' · ' + o.tag : ''}</td><td>${o.qty}</td><td>${o.price ? f2(o.price, dp(o.sym)) : 'MKT'}</td><td class="dim">${dist == null ? '' : dist.toFixed(2) + '%'}</td><td><button class="mini" data-cancel="${o.id}">cancel</button></td></tr>`;
    }).join('') : '<tr><td colspan="8" class="dim">No working orders.</td></tr>');
    $('#pp-fills').innerHTML = '<tr><th>Time</th><th>Symbol</th><th>Side</th><th>Qty</th><th>Price</th><th>Type</th><th>P&L</th><th>Comm.</th></tr>' + (A.fills.length ? A.fills.slice(0, 200).map(f =>
      `<tr><td class="dim">${new Date(f.t).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td><td>${f.sym}</td><td class="${f.side === 'buy' ? 'up' : 'down'}">${f.side.toUpperCase()}</td><td>${f.qty}</td><td>${f2(f.price, dp(f.sym))}</td><td class="dim">${f.type}${f.tag ? ' · ' + f.tag : ''}</td><td class="${f.pnl > 0 ? 'up' : f.pnl < 0 ? 'down' : 'dim'}">${f.pnl ? money(f.pnl) : '—'}</td><td class="dim">${money(f.comm)}</td></tr>`).join('') : '<tr><td colspan="8" class="dim">No fills yet.</td></tr>');
    $$('#paper-body [data-flat]').forEach(b => b.onclick = () => flatten(b.dataset.flat));
    $$('#paper-body [data-rev]').forEach(b => b.onclick = () => reverse(b.dataset.rev));
    $$('#paper-body [data-cancel]').forEach(b => b.onclick = () => cancel(+b.dataset.cancel));
    $$('#paper-body [data-open]').forEach(a => a.onclick = () => setSymbol(a.dataset.open));
    const eq = A.eq.length ? A.eq : [[Date.now(), A.start]];
    QT.lines($('#c-paper'), { x: eq.map(e => new Date(e[0]).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })), series: [
      { name: 'equity', data: eq.map(e => e[1]), color: QT.C.amber, width: 2, fill: QT.C.amber + '22' }, { name: 'start', data: eq.map(() => A.start), color: '#64748b', dash: [4, 3] }] },
      { title: `Paper account equity · ${money(t.eq)} (${pct(t.ret)})`, xlen: 11 });
  }
  function render() { renderTicket(); if (S.tab === 'paper') renderTab(); PC.redraw(); }

  // ---------------------------------------------------------------- chart integration
  function chartLines(sym) {
    const out = [], d = dp(sym), p = A.pos[sym];
    const c = cfg();
    if (p && c.showPositions) {
      const u = unreal(sym), px = PX[sym], pts = px != null ? (px - p.avg) * Math.sign(p.qty) : 0;
      const pl = c.plMode === 'pts' ? `${pts >= 0 ? '+' : ''}${f2(pts, d)} pts` : c.plMode === 'pct' ? `${pts >= 0 ? '+' : ''}${(pts / p.avg * 100).toFixed(2)}%` : (u >= 0 ? '+' : '') + money(u);
      out.push({ id: 'pos', kind: 'position', price: p.avg, color: p.qty > 0 ? '#3b82f6' : '#a855f7', labelColor: u > 0 ? '#16a34a' : u < 0 ? '#dc2626' : '#64748b', labelText: '#fff',
        label: `${p.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(p.qty)} @ ${f2(p.avg, d)} · ${pl}`, cancel: true });
    }
    if (c.showOrders) for (const o of A.orders.filter(o => o.sym === sym && o.price)) out.push({
      id: o.id, kind: 'order', price: o.price, draggable: true, cancel: true,
      color: o.tag === 'TP' ? '#22c55e' : o.tag === 'SL' ? '#ef4444' : o.side === 'buy' ? '#38bdf8' : '#fb923c',
      label: `${o.tag ? o.tag + ' · ' : ''}${o.side.toUpperCase()} ${o.type === 'stop' ? 'STP' : 'LMT'} ${o.qty} @ ${f2(o.price, d)}`,
    });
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
    const o = A.orders.find(x => x.id === id); if (!o) return [{ header: 'order gone' }];
    return [{ header: `Order #${o.id} · ${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.qty}` }, { label: 'Drag the line to move the price', icon: IC('arrowsV'), disabled: true },
      { label: 'Change price…', icon: IC('pencil'), action: () => { UI.ask('New price:', o.price).then(t => { const v = parseFloat(t); if (isFinite(v)) modify(o.id, v); }); } },
      { label: 'Cancel order', icon: '✕', cls: 'red', action: () => cancel(o.id) }];
  }
  function init() {
    PC.setExternal({
      lines: chartLines, menu: chartMenu, lineMenu,
      marks: sym => A.fills.filter(f => f.sym === sym).map(f => ({ t: f.t, p: f.price, side: f.side, qty: f.qty })),
      onDrag: (id, price) => { if (id === 'pos') return; modify(id, price); },
      onCancel: id => {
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
  return { init, place, cancel, modify, flatten, reverse, reset, feed, renderTab, renderTicket: () => renderTicket(), openPanel, closePanel, togglePanel, beep, totals, get account() { return A; }, PX };
})();
window.PAPER = PAPER;
