/* Futures workspace: workspace switch, SIGNALS tab, GAMMA LEVELS tab, signal strip, chart level overlay.
   Everything here is a model estimate built from public data. It is not advice and it is not a guarantee. */
const FUT_TABS = new Set(['signals', 'board', 'gamma', 'rt', 'vwap', 'paper']);
const QUANT_TABS = new Set(['surfx', 'surf', 'qa', 'mc', 'var', 'chain', 'port']);
const FLOW_TABS = new Set(['fp', 'hm']);
const WS = (() => {
  let cur = LS.get('rod.ws', 'futures'), cws = LS.get('rod.cws', []);   // cws = your own workspaces: [{ id, name, tabs: [tab ids] }]
  { // research tabs that were replaced -> the new ones (custom workspaces keep working)
    const MAP = { opt: 'sharpe', dl: 'ff', ga: 'lat', hs: 'pay', pca: 'gbm' }; let ch = false;
    cws.forEach(c => { if (!c.tabs || !c.tabs.some(t => t in MAP)) return; const out = []; c.tabs.forEach(t => { if (t in MAP) { if (!out.includes(MAP[t])) out.push(MAP[t]); } else out.push(t); }); if (!out.includes('volr')) out.push('volr'); c.tabs = out; ch = true; });
    if (ch) LS.set('rod.cws', cws);
  }
  if (cur === 'research') cur = 'futures';   // the RESEARCH button was removed; its tabs can be added to your own workspace with +
  const saveC = () => LS.set('rod.cws', cws), custom = () => cws.find(x => x.id === cur);
  const base = t => FUT_TABS.has(t) ? 'futures' : QUANT_TABS.has(t) ? 'quant' : FLOW_TABS.has(t) ? 'flow' : 'research';
  const of = t => { const c = custom(); return c && c.tabs.includes(t) ? cur : base(t); };
  const has = t => { const c = custom(); return c ? c.tabs.includes(t) : base(t) === cur; };
  const first = () => { const c = custom(); if (c) return c.tabs[0] || null; return cur === 'futures' ? 'signals' : cur === 'quant' ? 'surfx' : cur === 'flow' ? 'fp' : cur === 'world' ? null : 'lab'; };
  const applyLayout = t => { const c = custom(); document.body.dataset.ws = c ? base(t || first() || 'signals') : cur; if (typeof layoutSoon === 'function') layoutSoon(); };
  // the PAPER tab only exists while a paper trade is open; it shows the live P&L
  function refresh() {
    const inTrade = !!(window.PAPER && Object.keys(PAPER.account.pos).length), c = custom();
    document.body.classList.toggle('in-trade', inTrade);
    $$('#tabs button[data-ws]').forEach(b => { b.style.display = (c ? c.tabs.includes(b.dataset.tab) : b.dataset.ws === cur) && (b.dataset.tab !== 'paper' || inTrade) ? '' : 'none'; });
    if (inTrade) { const t = PAPER.totals(); const pb = $('#tab-paper-btn'); if (pb) pb.innerHTML = `<span data-ic="briefcase"></span>PAPER <b class="${t.unreal >= 0 ? 'up' : 'down'}" style="margin-left:7px;font-family:var(--mono)">${t.unreal >= 0 ? '+' : '-'}$${Math.abs(t.unreal).toFixed(0)}</b>`; hydrateIcons($('#tabs')); }
    else if (S.tab === 'paper' && first()) openTab(first());
  }
  function set(w, quiet) {
    if (w !== 'world' && !['futures', 'quant', 'flow', 'research'].includes(w) && !cws.find(x => x.id === w)) w = 'futures';
    document.body.classList.add('ws-sw'); cur = w; LS.set('rod.ws', w); applyLayout();
    $$('#wsw button[data-ws]').forEach(b => b.classList.toggle('on', b.dataset.ws === w));
    renderC(); refresh();
    document.body.classList.toggle('is-world', w === 'world');
    if (typeof WORLD !== 'undefined') { if (w === 'world') WORLD.show(); else WORLD.hide(); }
    if (typeof PC !== 'undefined') PC.redraw();
    setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); }, 100); clearTimeout(set._t); set._t = setTimeout(() => document.body.classList.remove('ws-sw'), 360);
    if (!quiet && first()) openTab(first());
  }
  // ---- your own workspaces (the "+" button at the end of the workspace bar)
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function renderC() {
    const bar = $('#wsw'); if (!bar) return; $$('#wsw .cws').forEach(b => b.remove()); const add = $('#ws-add');
    for (const c of cws) { const b = document.createElement('button'); b.className = 'cws' + (c.id === cur ? ' on' : ''); b.dataset.ws = c.id; b.title = 'Right-click to edit'; b.innerHTML = `<span data-ic="layers"></span>${esc(c.name).toUpperCase()}${c.id === cur ? '<i class="cws-e" title="Edit this workspace">✎</i>' : ''}`; add ? bar.insertBefore(b, add) : bar.appendChild(b); }
    if (typeof hydrateIcons === 'function') hydrateIcons(bar);
  }
  function editor(c) {
    const all = $$('#tabs button[data-tab]').map(b => ({ id: b.dataset.tab, name: b.dataset.tab === 'paper' ? 'PAPER' : b.textContent.trim(), grp: base(b.dataset.tab) }));
    const GN = { futures: 'MARKET', quant: 'QUANT', flow: 'ORDER FLOW', research: 'RESEARCH' }, sel = new Set(c ? c.tabs : []);
    const m = document.createElement('div'); m.id = 'cws-modal';
    m.innerHTML = `<div class="cws-card"><h3>${c ? 'Edit workspace' : 'New workspace'}</h3><label class="cws-n">Name <input id="cws-name" maxlength="18" placeholder="My setup" value="${c ? esc(c.name) : ''}"></label>
      <div class="cws-h">Choose the tabs you want in it (click to add or remove).</div>
      <div class="cws-g">${Object.keys(GN).map(g => `<div class="cws-gn">${GN[g]}</div>` + all.filter(x => x.grp === g).map(x => `<button type="button" data-t="${x.id}" class="${sel.has(x.id) ? 'on' : ''}">${esc(x.name)}</button>`).join('')).join('')}</div>
      <div class="cws-b">${c ? '<button type="button" class="cws-del">Delete</button>' : ''}<span class="spacer"></span><button type="button" class="cws-cancel">Cancel</button><button type="button" class="cws-ok">${c ? 'Save' : 'Create'}</button></div></div>`;
    document.body.appendChild(m); const order = c ? [...c.tabs] : [], close = () => m.remove(); $('#cws-name', m).focus();
    m.onclick = e => { if (e.target === m) close(); const t = e.target.closest('button[data-t]'); if (t) { const id = t.dataset.t, k = order.indexOf(id); if (k >= 0) order.splice(k, 1); else order.push(id); t.classList.toggle('on', k < 0); } };
    $('.cws-cancel', m).onclick = close;
    if (c) $('.cws-del', m).onclick = () => { UI.sure('Delete the workspace "' + c.name + '"? (Your tabs are not deleted, only this shortcut.)', 'Delete').then(y => { if (!y) return; cws = cws.filter(x => x !== c); saveC(); close(); set(cur === c.id ? 'futures' : cur); }); };
    $('.cws-ok', m).onclick = () => { const name = $('#cws-name', m).value.trim() || 'My setup'; if (!order.length) { $('.cws-h', m).textContent = 'Pick at least one tab.'; $('.cws-h', m).style.color = '#f87171'; return; }
      if (c) { c.name = name; c.tabs = order; } else { const n = { id: 'c' + Date.now().toString(36), name, tabs: order }; cws.push(n); c = n; } saveC(); close(); set(c.id); };
    m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && e.target.id === 'cws-name') $('.cws-ok', m).click(); });
  }
  function wire() {
    const bar = $('#wsw'); if (!bar || bar._w) return; bar._w = 1;
    bar.addEventListener('click', e => { if (e.target.closest('#ws-add')) { editor(null); return; } if (e.target.closest('.cws-e')) { editor(custom()); return; } const b = e.target.closest('button[data-ws]'); if (b) set(b.dataset.ws); });
    bar.addEventListener('contextmenu', e => { const b = e.target.closest('.cws'); if (b) { e.preventDefault(); const c = cws.find(x => x.id === b.dataset.ws); if (c) editor(c); } });
  }
  return { set, of, has, first, refresh, applyLayout, wire, renderC, get cur() { return cur; } };
})();


const FX = (() => {
  const money = v => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return s + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); };
  const sgn = v => (v >= 0 ? '+' : '') + v.toFixed(2);
  const tag = (txt, c) => `<span class="tg ${c}">${txt}</span>`;
  const actCls = a => a === 'BUY' || a === 'LONG' ? 'buy' : a === 'SELL' || a === 'SHORT' ? 'sell' : 'wait';
  const cache = { sig: {}, gm: {} };
  const GAMMA_SYMS = new Set(['NQ=F', 'MNQ=F', 'ES=F', 'MES=F', 'YM=F', 'RTY=F', 'GC=F', 'CL=F', '^NDX', '^GSPC', 'QQQ', 'SPY', 'DIA', 'IWM', 'GLD', 'USO']);
  const acct = () => { const s = SETTINGS.get(); return { account: s.sigAcct, risk: s.sigRisk, lo: s.sigLo / 100, hi: s.sigHi / 100, atr: s.sigAtr }; };

  async function getSignals(sym, force) {
    const a = acct(), k = `${sym}|${a.account}|${a.risk}|${a.lo}|${a.hi}|${a.atr}`, c = cache.sig[k];
    if (!force && c && Date.now() - c.t < 120000) return c.d;
    const d = await api(`signals?s=${encodeURIComponent(sym)}&account=${a.account}&risk=${a.risk}&lo=${a.lo}&hi=${a.hi}&atr=${a.atr}`); cache.sig[k] = { t: Date.now(), d }; return d;
  }
  async function getGamma(sym, force) {
    const c = cache.gm[sym]; if (!force && c && Date.now() - c.t < 300000) return c.d;
    const so = SETTINGS.get(), d = await api(`gamma?s=${encodeURIComponent(sym)}&show=${so.gmWindow / 100}&days=${so.gmDays}`); cache.gm[sym] = { t: Date.now(), d }; return d;
  }

  // ------------------------------------------------------------ plain-English reading
  function headline(d) {
    const c = d.composite, r = d.rule_stance, lab = c.label;
    if (lab === 'BUY' && r === 'SHORT') return 'Mixed: the strategies lean BUY but a volatility rule says SHORT. Wait, or trade very small.';
    if (lab === 'SELL' && r === 'LONG') return 'Mixed: the strategies lean SELL but a volatility rule says LONG. Wait, or trade very small.';
    if (lab === 'BUY') return r === 'LONG' ? 'Strategies and volatility rules both lean LONG.' : 'Most strategies are long. Bias: LONG.';
    if (lab === 'SELL') return r === 'SHORT' ? 'Strategies and volatility rules both lean SHORT.' : 'Most strategies are short or out. Bias: SHORT or stay flat.';
    if (r === 'LONG' || r === 'SHORT') return `Strategies disagree, but a volatility rule says ${r}. Treat it as a weak signal.`;
    return 'No clear edge right now. Waiting is a position.';
  }
  function regimeText(rg) {
    const st = rg.state === 'LOW' ? 'calm (low)' : rg.state === 'HIGH' ? 'stressed (high)' : 'normal';
    return `${rg.name} is ${rg.last.toFixed(1)}, higher than ${(rg.rank * 100).toFixed(0)}% of the last year: ${st}.`;
  }

  // ------------------------------------------------------------ SIGNALS tab
  async function signalsTab(force) {
    const body = $('#sg-body'); body.innerHTML = '<div class="note">Computing 27 strategies and 5 volatility rules on 10 years of data...</div>';
    $('#tab-note').textContent = '';
    let d; try { d = await getSignals(S.sym, force); } catch (e) { body.innerHTML = `<div class="note">Signals error: ${e.message}</div>`; return; }
    const c = d.composite, rg = d.regime, ma = d.ma, sz = d.sizing, m = c.metrics, bh = c.bh_metrics;
    const lab = c.label, rs = d.rule_stance;
    const rankPct = (rg.rank * 100).toFixed(0);
    const tiles = `
      <div class="tile big ${actCls(lab)}"><small>STRATEGY VOTE</small><b>${lab}</b><span>score ${sgn(c.score)} &middot; ${c.n_buy} buy / ${c.n_sell} sell / ${c.n_flat} flat</span></div>
      <div class="tile big ${actCls(rs)}"><small>VOLATILITY RULES</small><b>${rs}</b><span>${d.rules_active.length ? d.rules_active.join(', ') : 'no rule active'}</span></div>
      <div class="tile"><small>${rg.name} (${rg.symbol})</small><b>${rg.last.toFixed(1)}</b><span>${rg.state} &middot; ${rankPct}th percentile</span>
        <div class="rbar"><i style="left:${rankPct}%"></i><u style="left:${rg.lo * 100}%"></u><u style="left:${rg.hi * 100}%"></u></div></div>
      <div class="tile"><small>PRICE vs MA 20 / 100</small><b class="${ma.state === 'ABOVE' ? 'up' : ma.state === 'BELOW' ? 'down' : ''}">${ma.state}</b><span>MA20 ${fmt(ma.ma20)} (${(ma.dist20 * 100).toFixed(1)}%) &middot; MA100 ${fmt(ma.ma100)} (${(ma.dist100 * 100).toFixed(1)}%)</span></div>
      <div class="tile"><small>IV vs REALIZED VOL</small><b>${rg.iv_rv ? rg.iv_rv.toFixed(2) + 'x' : '-'}</b><span>${rg.iv_rv > 1.3 ? 'options expensive' : rg.iv_rv < 0.9 ? 'options cheap' : 'fair'} &middot; realized 20d ${rg.realized20.toFixed(1)}%</span></div>`;

    const rules = d.rules.map(r => {
      const s = r.stats || {}, ok = r.verdict && /edge|works|supports/i.test(r.verdict) && !/no measurable|weak/i.test(r.verdict);
      return `<tr class="${r.active ? 'act' : ''}"><td class="l"><b>${r.name}</b><small>${r.when}</small></td>
        <td>${tag(r.action, actCls(r.action))}</td><td>${r.active ? tag('ACTIVE NOW', 'on') : '<span class="dim">off</span>'}</td>
        <td>${s.days ?? '-'}<small>${s.pct_time != null ? (s.pct_time * 100).toFixed(0) + '% of days' : ''}</small></td>
        <td class="${(s.avg_5d || 0) * (r.action === 'SHORT' ? -1 : 1) > 0 ? 'up' : 'down'}">${s.avg_5d != null ? (s.avg_5d * 100).toFixed(2) + '%' : '-'}<small>next 5 days</small></td>
        <td>${s.win_5d != null ? (s.win_5d * 100).toFixed(0) + '%' : '-'}</td><td class="${Math.abs(s.t || 0) >= 2 ? 'amber' : 'dim'}">${s.t != null ? s.t.toFixed(2) : '-'}</td>
        <td class="${Math.abs(s.t_2y || 0) >= 2 ? 'amber' : 'dim'}">${s.t_2y != null ? s.t_2y.toFixed(2) : '-'}</td>
        <td class="l"><span class="${ok ? 'up' : 'dim'}">${r.verdict || ''}</span></td></tr>
        <tr class="why"><td colspan="9" class="l dim">${r.why}</td></tr>`;
    }).join('');

    const strats = d.strategies.slice().sort((a, b) => (b.voter - a.voter) || (b.sharpe - a.sharpe)).map(s => `<tr class="${s.voter ? '' : 'nv'}">
      <td class="l">${s.name}${s.voter ? '' : '<small>info only, not in the vote</small>'}</td><td>${tag(s.signal, actCls(s.signal))}</td>
      <td>${(s.pos * 100).toFixed(0)}%</td><td class="${s.sharpe > 0.5 ? 'up' : s.sharpe < 0 ? 'down' : ''}">${s.sharpe.toFixed(2)}</td>
      <td class="${s.cagr >= 0 ? 'up' : 'down'}">${(s.cagr * 100).toFixed(1)}%</td><td class="down">${(s.mdd * 100).toFixed(0)}%</td>
      <td class="${s.ret12m >= 0 ? 'up' : 'down'}">${(s.ret12m * 100).toFixed(1)}%</td></tr>`).join('');

    const sizeTxt = sz.contracts > 0 ? `<b>${sz.contracts}</b> contract${sz.contracts > 1 ? 's' : ''}` : sz.micro_contracts > 0 ? `<b>${sz.micro_contracts}</b> micro contract${sz.micro_contracts > 1 ? 's' : ''}` : `<b class="down">0</b> (account too small: one micro contract would risk $${fmt(sz.one_micro_risk, 0)}, more than your $${fmt(sz.risk_usd, 0)} limit)`;

    body.innerHTML = `
      <div class="sg-head"><div class="sg-verdict ${actCls(lab)}">${headline(d)}</div><span class="dim small">${d.symbol} &middot; daily bars to ${d.as_of} &middot; ${d.bars} days of history</span>
        <button class="mini" id="sg-refresh"><span data-ic="refresh" data-sz="12"></span> refresh</button></div>
      <div class="tiles">${tiles}</div>
      <div class="sec">Quant dashboard <small>the numbers behind the signals, in plain words</small></div>
      <div class="tiles qd">${(d.quant_stats || []).map(q => `<div class="tile"><small>${q.k}</small><b>${q.fmt === 'pct' ? (q.v * 100).toFixed(2) + '%' : q.fmt === 'pts' ? fmt(q.v, 1) : q.v.toFixed(2)}</b><span>${q.hint}</span></div>`).join('')}</div>
      <div class="sg-cols">
        <div class="sg-col">
          <div class="sec">1. Volatility + moving average rules <small>${regimeText(rg)}</small></div>
          <table class="tbl rules"><tr><th class="l">Rule</th><th>Action</th><th>Now</th><th>Days</th><th>Avg</th><th>Win</th><th>t</th><th>t 2y</th><th class="l">Verdict</th></tr>${rules}</table>
          <div class="note">How to read it: every rule was tested on the full history. A signal is taken at the close and the next day's return is measured. <b>|t| of 2 or more</b> means the edge is unlikely to be luck. Most simple rules show no edge on their own, so the table tells you honestly when that is the case.</div>
          <div class="sec">2. Position size <small>risk per trade, 1.5 x ATR stop</small></div>
          <div class="sizer"><label>Account $ <input id="sz-acct" value="${sz.account}" size="8"></label><label>Risk % <input id="sz-risk" value="${sz.risk_pct}" size="3"></label><button class="mini" id="sz-go">calculate</button>
            <div class="sz-out"><span>ATR(14)</span><b>${fmt(sz.atr)}</b><span>Stop distance</span><b>${fmt(sz.stop_pts)} pts</b><span>Risk per contract</span><b>$${fmt(sz.per_contract_risk, 0)}</b><span>Max loss allowed</span><b>$${fmt(sz.risk_usd, 0)}</b></div>
            <div class="sz-res">Size: ${sizeTxt}</div></div>
        </div>
        <div class="sg-col">
          <div class="sec">Combined vote (equal weight) vs buy and hold</div>
          <canvas id="c-sg-eq"></canvas>
          <div class="kv wide"><span>Vote CAGR</span><b class="${m.cagr >= 0 ? 'up' : 'down'}">${(m.cagr * 100).toFixed(1)}%</b><span>Buy&hold CAGR</span><b>${(bh.cagr * 100).toFixed(1)}%</b>
            <span>Vote Sharpe</span><b>${m.sharpe.toFixed(2)}</b><span>Buy&hold Sharpe</span><b>${bh.sharpe.toFixed(2)}</b>
            <span>Vote max DD</span><b class="down">${(m.mdd * 100).toFixed(0)}%</b><span>Buy&hold max DD</span><b class="down">${(bh.mdd * 100).toFixed(0)}%</b>
            <span>Time invested</span><b>${(c.exposure * 100).toFixed(0)}%</b><span>Last 12 months</span><b class="${c.ret12m >= 0 ? 'up' : 'down'}">${(c.ret12m * 100).toFixed(1)}%</b></div>
          <div class="note warn">Back-tests use 2 bps costs and trade at the next bar, but they are still the past. No strategy list can promise profit. Use the vote as a filter and always use a stop.</div>
        </div>
      </div>`;
    hydrateIcons(body);
    const step = Math.max(1, Math.floor(c.dates.length / 500)), th = a => a.filter((_, i) => i % step === 0 || i === a.length - 1);
    QT.lines($('#c-sg-eq'), { x: th(c.dates), series: [{ name: 'Strategy vote', data: th(c.equity), color: '#22c55e', width: 2 }, { name: 'Buy & hold', data: th(c.bh_equity), color: '#64748b' }] }, { log: true, title: 'Equity of $1 (log)', yfmt: v => v.toFixed(2) + 'x' });
    $('#sg-refresh').onclick = () => signalsTab(true);
    const go = () => { SETTINGS.set('sigAcct', Math.max(1000, +$('#sz-acct').value || 50000)); SETTINGS.set('sigRisk', Math.min(10, Math.max(.1, +$('#sz-risk').value || 1))); signalsTab(true); };
    $('#sz-go').onclick = go; $('#sz-acct').onkeydown = $('#sz-risk').onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#tab-note').textContent = `${d.symbol} · vote ${lab} · rules ${rs}`;
  }

  // ------------------------------------------------------------ GAMMA tab
  const MEAN = {
    resistance: 'Biggest call gamma above price. Dealers tend to sell into rallies here: possible ceiling.',
    support: 'Biggest put gamma below price. Dealers tend to buy dips here: possible floor.',
    flip: 'Above this price dealers dampen moves (calmer, mean reverting). Below it they add to moves (faster, trending).',
    magnet: 'Strike with the largest total gamma. Price tends to gravitate here, especially near expiry.',
    pos: 'Positive gamma strike: sticky zone, moves slow down.',
    neg: 'Negative gamma strike: air pocket, moves speed up.',
  };
  let GEX = null;
  function gexAt(d, price) {   // net gamma ($) if price were here, from the curve (ETF terms -> futures price)
    const r = d.ratio || 1, xs = d.curve.spot.map(v => v * r), ys = d.curve.net; if (price <= xs[0]) return ys[0]; if (price >= xs.at(-1)) return ys.at(-1);
    let i = 1; while (xs[i] < price) i++; const f = (price - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + (ys[i] - ys[i - 1]) * f;
  }
  function drawGex() {
    const cv = $('#c-gex'); if (!cv || !GEX) return; const { d, win } = GEX, dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#05080c'; g.fillRect(0, 0, w, h);
    const r = d.ratio || 1, spot = d.futures_spot || d.spot, mono = getComputedStyle(document.body).getPropertyValue('--mono') || 'monospace', ui = getComputedStyle(document.body).getPropertyValue('--ui') || 'sans-serif';
    const top = 34, bot = 22, axisW = 66, rightW = 150, pw = w - axisW - rightW, ph = h - top - bot, pmin = spot * (1 - win / 100), pmax = spot * (1 + win / 100), yP = p => top + (pmax - p) / (pmax - pmin) * ph;
    const rows = d.strikes.map((k, i) => ({ p: k * r, c: d.call_gex[i], u: d.put_gex[i], n: d.net[i] })).filter(x => x.p >= pmin && x.p <= pmax).sort((a, b) => b.p - a.p);
    g.textBaseline = 'middle'; g.font = `700 12px ${ui}`; g.fillStyle = '#e6edf5'; g.textAlign = 'left'; g.fillText(`${d.symbol} GAMMA EXPOSURE BY STRIKE`, 10, 14); g.font = `10px ${ui}`; g.fillStyle = '#7d8896'; g.fillText(`$ per 1% move, dealer view (estimated) · window +-${win}% · ${d.expiries_used.length} expiries`, 10, 28);
    if (!rows.length) { g.fillStyle = '#7d8896'; g.font = `13px ${ui}`; g.fillText('No strikes in this window. Widen the window.', axisW + 20, h / 2); return; }
    const mx = Math.max(...rows.map(x => Math.max(Math.abs(x.c), Math.abs(x.u)))), cx = axisW + pw / 2, sc = (pw / 2 - 30) / mx, gaps = rows.slice(1).map((x, i) => rows[i].p - x.p).sort((a, b) => a - b), gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : (pmax - pmin) / 10, th = Math.max(3, Math.min(28, gap / (pmax - pmin) * ph * .74));
    // zones
    const wc = d.call_wall_fut, wp = d.put_wall_fut, fl = d.flip_fut;
    if (wc && wp) { g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(axisW, yP(Math.min(wc, pmax)), pw, yP(Math.max(wp, pmin)) - yP(Math.min(wc, pmax))); }
    if (fl != null && fl > pmin && fl < pmax) { g.fillStyle = 'rgba(34,197,94,.045)'; g.fillRect(axisW, top, pw, yP(fl) - top); g.fillStyle = 'rgba(239,68,68,.045)'; g.fillRect(axisW, yP(fl), pw, top + ph - yP(fl)); }
    // grid + price axis
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.fillStyle = '#7d8896'; g.font = `10px ${mono}`; g.textAlign = 'right'; const step = [5, 10, 25, 50, 100, 250, 500, 1000].find(s => (pmax - pmin) / s <= 14) || 1000;
    for (let p = Math.ceil(pmin / step) * step; p <= pmax; p += step) { const y = yP(p); g.beginPath(); g.moveTo(axisW, y); g.lineTo(axisW + pw, y); g.stroke(); g.fillText(p.toLocaleString(undefined, { maximumFractionDigits: 0 }), axisW - 6, y); }
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(cx, top); g.lineTo(cx, top + ph); g.stroke();
    // bars
    for (const x of rows) {
      const y = yP(x.p); g.fillStyle = 'rgba(34,197,94,.82)'; g.fillRect(cx, y - th / 2, x.c * sc, th); g.fillStyle = 'rgba(239,68,68,.82)'; g.fillRect(cx + x.u * sc, y - th / 2, -x.u * sc, th);
      if (th >= 11) { g.font = `10px ${mono}`; g.fillStyle = '#cfe9d8'; g.textAlign = 'left'; if (Math.abs(x.c) > mx * .12) g.fillText(money(x.c), cx + x.c * sc + 4, y); g.fillStyle = '#f0cccc'; g.textAlign = 'right'; if (Math.abs(x.u) > mx * .12) g.fillText(money(x.u), cx + x.u * sc - 4, y); }
    }
    // net gamma per strike (line)
    g.strokeStyle = '#f59e0b'; g.lineWidth = 1.8; g.beginPath(); rows.forEach((x, i) => { const px = cx + x.n * sc, y = yP(x.p); i ? g.lineTo(px, y) : g.moveTo(px, y); }); g.stroke(); g.lineWidth = 1;
    // levels
    const LV = [['Call wall', wc, '#ef4444'], ['Put wall', wp, '#22c55e'], ['Gamma flip', fl, '#f59e0b'], ['Magnet', d.magnet_fut, '#a855f7']], put = []; 
    g.textAlign = 'left'; g.font = `700 10.5px ${ui}`;
    for (const [n, p, col] of LV) { if (p == null || p < pmin || p > pmax) continue; const y = yP(p); g.strokeStyle = col; g.setLineDash([8, 4]); g.lineWidth = 1.3; g.beginPath(); g.moveTo(axisW, y); g.lineTo(axisW + pw, y); g.stroke(); g.setLineDash([]); put.push([y, n, p, col]); }
    put.sort((a, b) => a[0] - b[0]); let prev = -99; for (const t of put) { let y = Math.max(t[0], prev + 17); prev = y; const txt = `${t[1]} ${fmt(t[2], 0)}`, tw = g.measureText(txt).width + 12; g.fillStyle = t[3]; g.fillRect(axisW + pw + 6, y - 8, tw, 16); g.fillStyle = '#04121c'; g.fillText(txt, axisW + pw + 12, y); g.strokeStyle = t[3]; g.beginPath(); g.moveTo(axisW + pw, t[0]); g.lineTo(axisW + pw + 6, y); g.stroke(); }
    // spot
    const ys = yP(spot); g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(axisW, ys); g.lineTo(axisW + pw, ys); g.stroke(); g.lineWidth = 1; g.fillStyle = '#fff'; g.fillRect(0, ys - 9, axisW - 3, 18); g.fillStyle = '#000'; g.textAlign = 'right'; g.font = `700 11px ${mono}`; g.fillText(fmt(spot, 0), axisW - 8, ys);
    g.textAlign = 'center'; g.font = `700 10px ${ui}`; g.fillStyle = '#86e5a6'; g.fillText('CALL GAMMA (dealers stabilise) →', cx + pw / 4, h - 9); g.fillStyle = '#f29a9a'; g.fillText('← PUT GAMMA (dealers amplify)', cx - pw / 4, h - 9); g.fillStyle = '#f59e0b'; g.fillText('orange line = net per strike', cx, top - 4);
  }
  async function gammaTab(force) {
    const body = $('#gm-body'); body.innerHTML = '<div class="note">Loading option chains and computing dealer gamma...</div>'; $('#tab-note').textContent = '';
    let d; try { d = await getGamma(S.sym, force); } catch (e) { body.innerHTML = `<div class="note">Gamma error: ${e.message}</div>`; return; }
    if (!d.ok) { body.innerHTML = `<div class="note">No gamma data for ${S.sym}: ${d.error || 'no option data'}. Try NQ=F, ES=F, YM=F, RTY=F, GC=F, CL=F, QQQ or SPY.</div>`; return; }
    const spot = d.futures_spot || d.spot, pos = d.regime === 'positive', win = LS.get('rod.gmwin', 10), dist = p => p == null ? '-' : ((p / spot - 1) * 100 >= 0 ? '+' : '') + ((p / spot - 1) * 100).toFixed(2) + '%';
    const flipF = d.flip_fut, tile = (k, v, s, c = '') => `<div class="tile ${c}"><small>${k}</small><b>${v}</b><span>${s}</span></div>`;
    const B = []; // plain-English reading
    B.push(flipF == null ? `Net gamma is <b>${pos ? 'positive' : 'negative'}</b> over the whole range: ${pos ? 'dealers dampen moves (calmer, range-like).' : 'dealers add to moves (faster, trending).'}`
      : d.above_flip ? `Price is <b>above the flip</b> (${fmt(flipF, 0)}, ${dist(flipF)}): dealers buy dips and sell rallies, so moves tend to be smoothed. Fading extremes works better than chasing breakouts.`
        : `Price is <b>below the flip</b> (${fmt(flipF, 0)}, ${dist(flipF)}): dealers sell weakness and buy strength, so moves are amplified. Expect larger swings; reclaiming the flip would calm things.`);
    if (d.call_wall_fut) B.push(`<b>Call wall ${fmt(d.call_wall_fut, 0)}</b> (${dist(d.call_wall_fut)}): the strike with the most call gamma. Often acts like resistance; a clean break can squeeze price faster.`);
    if (d.put_wall_fut) B.push(`<b>Put wall ${fmt(d.put_wall_fut, 0)}</b> (${dist(d.put_wall_fut)}): the biggest put gamma. Often support; losing it can speed up selling.`);
    if (d.call_wall_fut && d.put_wall_fut) B.push(`The two walls frame a range of about <b>${((d.call_wall_fut / d.put_wall_fut - 1) * 100).toFixed(1)}%</b> around price.`);
    if (d.magnet_fut) B.push(`<b>Magnet ${fmt(d.magnet_fut, 0)}</b> (${dist(d.magnet_fut)}): the strike with the largest total gamma. Price is often pulled toward it into expiry.`);
    if (d.per_expiry && d.per_expiry.length) { const tot = d.per_expiry.reduce((a, x) => a + x.abs_gex, 0), mxE = d.per_expiry.reduce((a, x) => x.abs_gex > a.abs_gex ? x : a); B.push(`${(mxE.abs_gex / tot * 100).toFixed(0)}% of the gamma sits in the <b>${mxE.expiry}</b> expiry (${mxE.days.toFixed(0)} days). When it expires the levels can shift.`); }
    B.push(d.pcr_oi > 1.2 ? 'Put/call open interest is high: lots of hedging or fear.' : d.pcr_oi < .7 ? 'Put/call open interest is low: mostly call positioning (greed).' : 'Put/call open interest is balanced.');
    const pts = [['-3%', spot * .97], ['-2%', spot * .98], ['-1%', spot * .99], ['Price now', spot], ['+1%', spot * 1.01], ['+2%', spot * 1.02], ['+3%', spot * 1.03]];
    if (flipF) pts.push(['Gamma flip', flipF]); if (d.put_wall_fut) pts.push(['Put wall', d.put_wall_fut]); if (d.call_wall_fut) pts.push(['Call wall', d.call_wall_fut]);
    pts.sort((a, b) => b[1] - a[1]);
    const scen = pts.map(([n, p]) => { const g = gexAt(d, p); return `<tr class="${n === 'Price now' ? 'act' : ''}"><td class="l"><b>${n}</b></td><td>${fmt(p, 0)}</td><td class="${g >= 0 ? 'up' : 'down'}">${money(g)}</td><td class="l dim">${g >= 0 ? 'dampening' : 'amplifying'}</td></tr>`; }).join('');
    const exp = (d.per_expiry || []).map(x => `<tr><td class="l">${x.expiry}</td><td>${x.days.toFixed(0)}d</td><td class="${x.net_gex >= 0 ? 'up' : 'down'}">${money(x.net_gex)}</td><td>${money(x.abs_gex)}</td></tr>`).join('');
    body.innerHTML = `
      <div class="sg-head"><div class="sg-verdict ${pos ? 'buy' : 'sell'}">${pos ? 'POSITIVE' : 'NEGATIVE'} GAMMA: ${pos ? 'dealers dampen moves' : 'dealers amplify moves'}</div><span class="dim small">${d.underlying}${d.underlying !== d.symbol ? ' options mapped to ' + d.symbol : ''} &middot; ${d.expiries_used.length} expiries &middot; ${d.n_contracts} contracts${d.demo ? ' &middot; DEMO DATA' : ''}</span>
        <span class="spacer"></span><label class="small dim">Window <select id="gx-win">${[3, 5, 8, 10, 15, 20].map(v => `<option value="${v}" ${v === win ? 'selected' : ''}>+-${v}%</option>`).join('')}</select></label>
        <label class="small dim"><input type="checkbox" id="gx-minor" ${SETTINGS.get().gmMinor ? 'checked' : ''}> extra strikes on chart</label> <button class="mini" id="gm-refresh"><span data-ic="refresh" data-sz="12"></span> refresh</button></div>
      <div class="gx-grid"><div class="gx-cv"><canvas id="c-gex"></canvas></div>
        <div class="gx-side">
          <div class="tiles gx-tiles">${tile('NET GAMMA', money(d.net_gex), 'per 1% move', pos ? 'buy' : 'sell')}${tile('GAMMA FLIP', flipF != null ? fmt(flipF, 0) : '-', flipF != null ? dist(flipF) : (d.flip_note || ''), 'k-flip')}${tile('CALL WALL', d.call_wall_fut ? fmt(d.call_wall_fut, 0) : '-', dist(d.call_wall_fut), 'k-resistance')}${tile('PUT WALL', d.put_wall_fut ? fmt(d.put_wall_fut, 0) : '-', dist(d.put_wall_fut), 'k-support')}${tile('MAGNET', d.magnet_fut ? fmt(d.magnet_fut, 0) : '-', dist(d.magnet_fut), 'k-magnet')}${tile('PUT / CALL OI', d.pcr_oi != null ? d.pcr_oi.toFixed(2) : '-', d.pcr_oi > 1.2 ? 'fear / hedging' : d.pcr_oi < .7 ? 'greed' : 'balanced')}</div>
          <div class="gx-box"><div class="ph">WHAT IT MEANS NOW</div><ul class="gx-read">${B.map(x => `<li>${x}</li>`).join('')}</ul></div>
          <div class="gx-box"><div class="ph">GAMMA IF PRICE WERE HERE</div><table class="tbl"><tr><th class="l">Where</th><th>Price</th><th>Net gamma</th><th class="l">Effect</th></tr>${scen}</table></div>
          ${exp ? `<div class="gx-box"><div class="ph">BY EXPIRY</div><table class="tbl"><tr><th class="l">Expiry</th><th>In</th><th>Net</th><th>Total</th></tr>${exp}</table></div>` : ''}
          <div class="note warn">These levels are <b>estimates</b>: end-of-day open interest, assuming customers are long options and dealers short. The real dealer book is unknown. Use as reference zones, not exact lines.${d.underlying !== d.symbol ? ` Futures price = ${d.underlying} strike x ${(d.ratio || 1).toFixed(3)}.` : ''}</div>
        </div></div>`;
    hydrateIcons(body); GEX = { d, win };
    $('#gx-win').onchange = e => { GEX.win = +e.target.value; LS.set('rod.gmwin', GEX.win); drawGex(); };
    $('#gx-minor').onchange = e => { SETTINGS.set('gmMinor', e.target.checked); pushLevels(d); };
    $('#gm-refresh').onclick = () => gammaTab(true);
    new ResizeObserver(() => drawGex()).observe($('#c-gex').parentElement); setTimeout(drawGex, 30);
    $('#tab-note').textContent = `${d.symbol} · ${pos ? 'positive' : 'negative'} gamma · flip ${flipF != null ? fmt(flipF, 0) : 'none'}`;
    pushLevels(d);
  }

  // ------------------------------------------------------------ chart overlay + signal strip
  function pushLevels(d) {
    if (!d || !d.ok) { PC.setLevels([]); return; }
    const minor = SETTINGS.get().gmMinor !== false;
    PC.setLevels(d.levels.filter(l => minor || !['pos', 'neg'].includes(l.kind)).map(l => ({ price: l.price, label: l.name, kind: l.kind })));
  }
  async function refreshLevels() {
    const sym = S.sym; if (!GAMMA_SYMS.has(sym)) { PC.setLevels([]); return; }
    try { const d = await getGamma(sym); if (sym === S.sym) pushLevels(d); } catch (e) { PC.setLevels([]); }
  }
  async function strip() {
    const el = $('#sigbar'), sym = S.sym; let d;
    try { d = await getSignals(sym); } catch (e) { if (sym === S.sym) el.innerHTML = `<span class="dim">Signals need daily history for ${sym}: ${e.message}</span>`; return; }
    if (sym !== S.sym) return;
    const c = d.composite, rg = d.regime, ma = d.ma, rs = d.rule_stance;
    let g = '';
    if (cache.gm[sym] && cache.gm[sym].d.ok) { const x = cache.gm[sym].d, f = x.flip_fut; g = `<span class="sb" data-go="gamma"><small>GAMMA</small><b class="${x.regime === 'positive' ? 'up' : 'down'}">${x.regime.toUpperCase()}</b>${f != null ? `<em>flip ${fmt(f, 0)}</em>` : ''}</span>`; }
    el.innerHTML = `<span class="sb sym">${LOGOS.html(sym, 18)}<b>${sym}</b></span>
      <span class="sb" data-go="signals"><small>VOTE</small>${tag(c.label, actCls(c.label))}<em>${sgn(c.score)}</em></span>
      <span class="sb" data-go="signals"><small>VOL RULES</small>${tag(rs, actCls(rs))}</span>
      <span class="sb" data-go="surfx"><small>${rg.name}</small><b>${rg.last.toFixed(1)}</b><em>${rg.state} (${(rg.rank * 100).toFixed(0)}th pct)</em></span>
      <span class="sb" data-go="board"><small>MA 20/100</small><b class="${ma.state === 'ABOVE' ? 'up' : ma.state === 'BELOW' ? 'down' : ''}">${ma.state}</b><em>${(ma.dist20 * 100).toFixed(1)}% / ${(ma.dist100 * 100).toFixed(1)}%</em></span>${g}
      <span class="sb grow"><em>${headline(d)}</em></span><button class="mini" id="sb-open">details</button>`;
    $('#sb-open').onclick = () => openTab('signals'); $$('#sigbar [data-go]').forEach(x => x.onclick = () => openTab(x.dataset.go));
  }

  function onSymbol() {
    const go = () => { strip(); refreshLevels().then(() => strip()); };
    if (!onSymbol.first) { onSymbol.first = 1; setTimeout(go, 3500); } else go();
  }
  function init() {
    TABS.signals = () => signalsTab(); TABS.gamma = () => gammaTab();
    WS.wire();
    const H = Object.assign({ watch: false, quote: true }, LS.get('rod.hide', {}));
    if (!LS.get('rod.hideFix', 0)) { H.watch = false; LS.set('rod.hideFix', 1); }   // the old minimize button saved the watchlist as hidden: show it once
    const applyHide = () => { document.body.classList.toggle('no-watch', H.watch); document.body.classList.toggle('no-quote', H.quote); $('#btn-watch').classList.toggle('on', !H.watch); $('#btn-quote').classList.toggle('on', !H.quote); LS.set('rod.hide', H); setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); }, 60); };
    $('#btn-watch').onclick = () => { H.watch = !H.watch; applyHide(); }; $('#btn-quote').onclick = () => { H.quote = !H.quote; applyHide(); }; applyHide();
    WS.set(WS.cur, true);
    const lb = $('#btn-levels'); if (lb) {
      const sync = () => lb.classList.toggle('on', APC().levelsOn());
      lb.onclick = () => { const a = APC(); a.setLevels(a._st.levels, !a.levelsOn()); sync(); }; sync();
    }
    setInterval(() => { if (!document.hidden) { strip(); refreshLevels(); } }, Math.max(30, SETTINGS.get().sigRefresh) * 1000);
    let gmPrev = !!SETTINGS.get().gmOverlay;
    SETTINGS.onChange(() => { cache.sig = {}; strip(); const on = !!SETTINGS.get().gmOverlay; if (on !== gmPrev) { gmPrev = on; PC.setLevels(PC._st.levels, on); const b = $('#btn-levels'); if (b) b.classList.toggle('on', on); } });
    setInterval(() => WS.refresh(), 1000);
  }
  return { init, onSymbol, getSignals, getGamma, strip };
})();
window.FUTURES = FX;
function futuresInit() { FX.init(); }
