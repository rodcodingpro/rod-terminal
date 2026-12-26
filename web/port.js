/* PORTFOLIO REBALANCE: efficient frontier, tangency (max-Sharpe) portfolio, rolling Sharpe, utility, rebalance trades.
   Everything is computed on the server from real Yahoo daily prices (annualised, 252 days). */
const PX = Object.assign({ built: false, tickers: ['QQQ', 'SPY', 'TLT', 'GLD', 'BTC-USD', 'NVDA'], rf: 5, T: 0.5, A: 3, period: '3y', value: 100000, short: false, maxw: 60, mode: 'tangency', w: {}, cur: {}, window: 63 }, (() => { try { return JSON.parse(localStorage.getItem('rod.port') || '{}'); } catch (e) { return {}; } })(), { built: false });
const pxSave = () => { try { localStorage.setItem('rod.port', JSON.stringify({ tickers: PX.tickers, rf: PX.rf, T: PX.T, A: PX.A, period: PX.period, value: PX.value, short: PX.short, maxw: PX.maxw, mode: PX.mode, w: PX.w, cur: PX.cur, window: PX.window })); } catch (e) { } };
let pxTimer = 0, pxData = null, pxSeq = 0;
const pxSoon = (ms = 350) => { clearTimeout(pxTimer); pxTimer = setTimeout(portTab, ms); };

function portBuild() {
  PX.built = true; const root = $('#port-root');
  root.innerHTML = `<div class="lb-bar" id="px-bar">
      ${LB.f('Assets (comma)', LB.inp('px-t', PX.tickers.join(','), 280))}
      <button class="lb-ghost" id="px-addpop" title="quick sets">Presets ▾</button>
      ${LB.f('Risk-free rate r <em id="px-rfv"></em>', '<input type="range" id="px-rf" min="0" max="10" step="0.25">')}
      ${LB.f('Horizon T <em id="px-Tv"></em>', '<input type="range" id="px-T" min="0.1" max="5" step="0.1">')}
      ${LB.f('Risk aversion A <em id="px-Av"></em>', '<input type="range" id="px-A" min="0.5" max="12" step="0.5">')}
      ${LB.f('History', LB.sel('px-p', [['1y', '1 year'], ['2y', '2 years'], ['3y', '3 years'], ['5y', '5 years'], ['10y', '10 years']], PX.period))}
      ${LB.f('Rolling window', LB.sel('px-win', [[21, '1 month'], [63, '3 months'], [126, '6 months'], [252, '1 year']], PX.window))}
      ${LB.f('Portfolio $', LB.inp('px-v', PX.value, 100))}
      ${LB.f('Max weight <em id="px-mwv"></em>', '<input type="range" id="px-mw" min="20" max="100" step="5">')}
      <span class="lb-toggle ${PX.short ? 'on' : ''}" id="px-sh"><i></i>Allow shorting</span>
      <button class="lb-go" id="px-run">OPTIMISE</button></div>
    <div id="px-out"><div class="lb-msg">Loading prices…</div></div>`;
  const syncLbl = () => { $('#px-rfv').textContent = PX.rf.toFixed(2) + '%'; $('#px-Tv').textContent = PX.T.toFixed(1) + ' y'; $('#px-Av').textContent = PX.A.toFixed(1); $('#px-mwv').textContent = PX.maxw + '%'; };
  $('#px-rf').value = PX.rf; $('#px-T').value = PX.T; $('#px-A').value = PX.A; $('#px-mw').value = PX.maxw; syncLbl();
  const slider = (id, key) => { const el = $('#' + id); el.oninput = e => { PX[key] = +e.target.value; syncLbl(); pxSave(); }; el.onchange = () => pxSoon(60); };
  slider('px-rf', 'rf'); slider('px-T', 'T'); slider('px-A', 'A'); slider('px-mw', 'maxw');
  $('#px-p').onchange = e => { PX.period = e.target.value; pxSave(); portTab(); };
  $('#px-win').onchange = e => { PX.window = +e.target.value; pxSave(); portTab(); };
  $('#px-v').onchange = e => { PX.value = Math.max(100, +e.target.value || 100000); pxSave(); portTab(); };
  $('#px-sh').onclick = () => { PX.short = !PX.short; $('#px-sh').classList.toggle('on', PX.short); pxSave(); portTab(); };
  $('#px-run').onclick = () => { readTickers(); portTab(); };
  $('#px-t').addEventListener('keydown', e => { if (e.key === 'Enter') { readTickers(); portTab(); } });
  const sets = { 'Multi-asset': 'QQQ,SPY,TLT,GLD,BTC-USD,NVDA', 'Mega-cap tech': 'AAPL,MSFT,NVDA,AMZN,META,GOOGL', 'US sectors': 'XLK,XLF,XLE,XLV,XLY,XLP,XLI,XLU', 'Classic 60/40': 'SPY,TLT,GLD,IEF', 'Crypto + stocks': 'BTC-USD,ETH-USD,SOL-USD,NVDA,COIN,QQQ', 'Index futures': 'NQ=F,ES=F,YM=F,RTY=F,GC=F,CL=F' };
  $('#px-addpop').onclick = e => { e.stopPropagation(); const old = $('.px-pop'); if (old) { old.remove(); return; } const b = e.target.getBoundingClientRect(), m = document.createElement('div'); m.className = 'spk-pop px-pop'; m.style.cssText = `left:${b.left}px;top:${b.bottom + 6}px;width:260px`;
    m.innerHTML = Object.keys(sets).map(k => `<button class="spk-i" style="width:100%;margin:2px 0" data-k="${k}"><span>${k}</span> <small style="opacity:.6">${sets[k].split(',').length}</small></button>`).join(''); document.body.appendChild(m);
    m.onclick = ev => { const i = ev.target.closest('[data-k]'); if (!i) return; $('#px-t').value = sets[i.dataset.k]; PX.w = {}; PX.cur = {}; m.remove(); readTickers(); portTab(); };
    setTimeout(() => addEventListener('mousedown', function h(ev) { if (!m.contains(ev.target)) { m.remove(); removeEventListener('mousedown', h); } }), 0); };
}
function readTickers() {
  const t = [...new Set($('#px-t').value.toUpperCase().split(/[\s,;]+/).filter(Boolean))].slice(0, 20);
  if (t.length >= 2) { if (t.join() !== PX.tickers.join()) { PX.w = {}; PX.cur = {}; } PX.tickers = t; } pxSave();
}
const pxEq = n => Array(n).fill(100 / n);
function pxWeights(key) { const n = PX.tickers.length; return PX.tickers.map((t, i) => PX[key][t] != null ? PX[key][t] : 100 / n); }

async function portTab() {
  if (!PX.built) portBuild();
  const out = $('#px-out'), seq = ++pxSeq; LB.busy('optimising…');
  const wq = PX.mode === 'custom' ? `&weights=${pxWeights('w').join(',')}` : '', cq = `&current=${pxWeights('cur').join(',')}`;
  let d;
  try { d = await api(`portfolio?tickers=${encodeURIComponent(PX.tickers.join(','))}&rf=${PX.rf}&T=${PX.T}&A=${PX.A}&period=${PX.period}&window=${PX.window}&value=${PX.value}&short=${PX.short ? 1 : 0}&maxw=${PX.maxw}&target=${PX.mode}${wq}${cq}`); }
  catch (e) { if (seq === pxSeq) { LB.msg(out, 'Could not load real prices for these assets right now (' + e.message + '). Check the symbols or try again in a moment.', true); LB.busy(''); } return; }
  if (seq !== pxSeq) return; pxData = d; pxDraw(d);
}

const pxSec = (n, t, sub) => `<div class="px-sec"><b>${n}</b><span>${t}</span><em>${sub || ''}</em></div>`;


const PXC = { 'Tangency (max Sharpe)': '#facc15', 'Your target': '#a3e635', 'Min variance': '#22c55e', 'Equal weight': '#64748b' };
function pxDiv(d) {
  const w = d.user.w, vols = d.assets.map(a => a.vol); const wv = w.reduce((t, x, i) => t + Math.abs(x) * vols[i], 0), pv = d.user.vol;
  const dr = pv > 0 ? wv / pv : 1;
  return `<b>${dr.toFixed(2)}×</b> (weighted average volatility ${lbp(wv, 1)} ÷ portfolio volatility ${lbp(pv, 1)}). ${dr >= 1.3 ? 'Good: mixing these assets removes a lot of risk.' : dr >= 1.1 ? 'Some benefit from mixing.' : 'Low: the assets move almost together.'}`;
}
function pxScore(d) {
  const keys = Object.keys(PXC), P = d.perf, R = d.roll_stats || {}; const c = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const best = f => { let b = null; keys.forEach(k => { const v = P[k][f]; if (v != null && (b == null || v > P[b][f])) b = k; }); return b; };
  const bs = best('sharpe'), bso = best('sortino');
  return `<table class="lt px-score"><tr><th>Portfolio</th><th>Return /yr (CAGR)</th><th>Risk (σ)</th><th>Sharpe</th><th>Sortino</th><th>Max drawdown</th><th>Total</th><th>Best day</th><th>Worst day</th><th>Rolling Sharpe now</th></tr>${keys.map(k => { const p = P[k], r = R[k]; return `<tr><td><i class="px-dot" style="background:${PXC[k]}"></i><b>${k}</b></td><td class="${c(p.cagr)}">${lbp(p.cagr, 1)}</td><td>${lbp(p.ann_vol, 1)}</td><td class="${k === bs ? 'amber' : ''}"><b>${lbn(p.sharpe, 2)}</b>${k === bs ? ' ★' : ''}</td><td class="${k === bso ? 'amber' : ''}">${lbn(p.sortino, 2)}${k === bso ? ' ★' : ''}</td><td class="down">${lbp(p.max_dd, 1)}</td><td class="${c(p.total_return)}">${lbp(p.total_return, 0)}</td><td class="up">${lbp(p.best_day, 1)}</td><td class="down">${lbp(p.worst_day, 1)}</td><td>${r ? lbn(r.now, 2) : '—'}</td></tr>`; }).join('')}</table>
    <p class="dim">★ = best in the column. Sortino counts only the losing days as risk. Max drawdown = worst fall from a peak. All numbers use the same weights for the whole period (no rebalancing), annualised with 252 days, r = ${(d.rf * 100).toFixed(2)}%.</p>`;
}
function pxRollTable(d) {
  const R = d.roll_stats || {}, keys = Object.keys(PXC);
  return `<table class="lt"><tr><th>Portfolio</th><th>Now</th><th>Average</th><th>Low</th><th>High</th><th>Days &gt; 0</th></tr>${keys.map(k => { const r = R[k]; return r ? `<tr><td><i class="px-dot" style="background:${PXC[k]}"></i>${k}</td><td class="${r.now > r.avg ? 'up' : 'down'}"><b>${lbn(r.now, 2)}</b></td><td>${lbn(r.avg, 2)}</td><td class="down">${lbn(r.min, 2)}</td><td class="up">${lbn(r.max, 2)}</td><td>${(r.pct_pos * 100).toFixed(0)}%</td></tr>` : ''; }).join('')}</table>
    <p class="dim">Rolling Sharpe = the Sharpe ratio of only the last ${d.window} days, moved forward day by day. “Now” above “Average” (green) means the portfolio is doing better than usual right now. If it swings a lot, the Sharpe is not stable.</p>`;
}

function pxDraw(d) {
  const out = $('#px-out'), n = d.tickers.length, T = d.tangency, U = d.user, C = d.current, MV = d.minvar, EQ = d.equal, rf = d.rf, o = d.utility.optimal;
  if (PX.mode !== 'custom') d.tickers.forEach((t, i) => { PX.w[t] = +(U.w[i] * 100).toFixed(1); });
  const modes = [['tangency', 'Tangency (max Sharpe)'], ['minvar', 'Minimum variance'], ['equal', 'Equal weight'], ['custom', 'Custom']];
  const scroll = out.closest('.tab').scrollTop;
  out.innerHTML = `<div class="lb">
    <div class="lb-card c12"><div class="hero">Rational investors who like returns but dislike volatility should only hold the <b>highest Sharpe portfolio</b> (the <b>tangency portfolio</b>) to maximise their utility, and then dial the risk up or down by mixing it with the risk-free asset.</div></div>
    ${pxSec(1, 'Overview', 'best mix of your assets, risk and reward')}
    <div class="lb-kpis px-kpis">
      ${LB.kpi('Tangency Sharpe', lbn(T.sharpe, 2), `(E[r] − r) / σ with r = ${(rf * 100).toFixed(2)}%`, 'l')}
      ${LB.kpi('Tangency return', lbp(T.ret, 1), 'expected, annual', 'g')}
      ${LB.kpi('Tangency risk σ', lbp(T.vol, 1), 'annual volatility', 'a')}
      ${LB.kpi('Min-variance σ', lbp(MV.vol, 1), 'Sharpe ' + lbn(MV.sharpe, 2))}
      ${LB.kpi('Your target', 'Sharpe ' + lbn(U.sharpe, 2), `${lbp(U.ret, 1)} return · ${lbp(U.vol, 1)} risk`, U.sharpe >= T.sharpe - 1e-3 ? 'g' : '')}
      ${LB.kpi('Your current mix', 'Sharpe ' + lbn(C.sharpe, 2), `${lbp(C.ret, 1)} return · ${lbp(C.vol, 1)} risk`)}
      ${LB.kpi(`In T = ${d.T.toFixed(1)} y (tangency)`, LB.usd(d.horizon[1].exp), `${LB.usd(d.horizon[1].lo)} – ${LB.usd(d.horizon[1].hi)} (90%)`, 'g')}
      ${LB.kpi('Risk-free in T', LB.usd(d.horizon[0].exp), `e^(r·T) = ${Math.exp(rf * d.T).toFixed(4)}`)}
    </div>
    <div class="lb-grid">
      ${LB.cv('px-fr', 560, 'c8')}
      <div class="lb-card c4"><h3>Target portfolio</h3>
        <div class="lb-seg" id="px-mode" style="margin-bottom:10px;flex-wrap:wrap">${modes.map(([k, l]) => `<button data-m="${k}" class="${PX.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div id="px-ws">${d.tickers.map((t, i) => `<div class="lb-w"><span><b>${t}</b></span><input type="range" min="${PX.short ? -100 : 0}" max="${PX.short ? 200 : 100}" step="0.5" data-t="${t}" value="${PX.w[t] ?? U.w[i] * 100}" ${PX.mode === 'custom' ? '' : 'disabled'}><em>${(PX.mode === 'custom' ? (PX.w[t] ?? 0) : U.w[i] * 100).toFixed(1)}%</em></div>`).join('')}</div>
        ${PX.mode === 'custom' ? `<p class="dim" style="margin-top:8px">Weights are re-scaled to add up to 100%. Total now: <b>${d.tickers.reduce((a, t) => a + (PX.w[t] || 0), 0).toFixed(1)}%</b>. <button class="lb-ghost" id="px-w-t">use tangency</button></p>` : `<p class="dim" style="margin-top:8px">Pick “Custom” to drag the weights yourself.</p>`}
        <h3 style="margin-top:14px">What you hold today</h3>
        <div id="px-cs">${d.tickers.map(t => `<div class="lb-w"><span><b>${t}</b></span><input type="range" min="0" max="100" step="0.5" data-c="${t}" value="${PX.cur[t] ?? 100 / n}"><em>${(PX.cur[t] ?? 100 / n).toFixed(1)}%</em></div>`).join('')}</div>
        <p class="dim" style="margin-top:6px"><button class="lb-ghost" id="px-c-eq">equal</button> <button class="lb-ghost" id="px-c-t">= tangency</button></p></div>
      ${LB.card(`Tangency portfolio (highest Sharpe)`, `<table class="lt"><tr><th>Asset</th><th>Weight</th><th>E[r]</th><th>σ</th><th>Raw Sharpe</th><th>Sortino</th><th>Max DD</th></tr>${d.assets.map(a => `<tr><td><b>${a.symbol}</b></td><td><b class="${a.w_tan > 0.0005 ? 'amber' : 'dim'}">${lbp(a.w_tan, 1)}</b></td><td class="${LB.c(a.ret)}">${lbp(a.ret, 1)}</td><td>${lbp(a.vol, 1)}</td><td>${lbn(a.sharpe, 2)}</td><td>${lbn(a.sortino, 2)}</td><td class="down">${lbp(a.max_dd, 0)}</td></tr>`).join('')}<tr><td><b>Portfolio</b></td><td>100%</td><td class="up">${lbp(T.ret, 1)}</td><td>${lbp(T.vol, 1)}</td><td><b class="amber">${lbn(T.sharpe, 2)}</b></td><td>${lbn(d.perf['Tangency (max Sharpe)'].sortino, 2)}</td><td class="down">${lbp(d.perf['Tangency (max Sharpe)'].max_dd, 0)}</td></tr></table>
        <p class="dim">Raw Sharpe = (annual return − r) / annual volatility, full sample, r = ${(rf * 100).toFixed(2)}%. “Risk of return” = volatility; “measure of risk” also shown as downside (Sortino) and drawdown.</p>`, 'c7')}
      ${LB.card('Rebalance trades to reach the target', `<table class="lt"><tr><th>Asset</th><th>Now</th><th>Target</th><th>Drift</th><th>Trade $</th><th>Shares</th><th></th></tr>${d.trades.map(t => `<tr><td><b>${t.symbol}</b></td><td>${lbp(t.current_w, 1)}</td><td>${lbp(t.target_w, 1)}</td><td class="${Math.abs(t.drift) > .05 ? 'amber' : 'dim'}">${(t.drift * 100).toFixed(1)} pp</td><td class="${t.trade_usd > 0 ? 'up' : t.trade_usd < 0 ? 'down' : ''}">${LB.usd(t.trade_usd)}</td><td>${t.shares == null ? '—' : t.shares.toFixed(Math.abs(t.shares) < 10 ? 3 : 1)}</td><td><span class="lb-tag ${t.side === 'SELL' ? 'r' : t.side === 'HOLD' ? 'a' : ''}">${t.side}</span></td></tr>`).join('')}</table>
        <p class="dim">Turnover ${lbp(d.turnover, 1)} of the portfolio (${LB.usd(d.turnover * d.value)}). Prices are the last daily close. This is a calculation, not an order and not advice.</p>`, 'c5')}
    </div>
    ${pxSec(2, 'Where the money goes', 'weights, who creates the risk, how assets move together')}
    <div class="lb-grid">
      ${LB.cv('px-al', 320, 'c6')}${LB.cv('px-rc', 320, 'c6')}
      ${LB.cv('px-co', 340, 'c6')}${LB.card('How to read this', `<p><b>Weights vs risk.</b> If an asset has a small weight but a big share of the risk (orange bar taller than the green bar), it drives your portfolio more than you think.</p><p><b>Correlation.</b> Blue = moves the opposite way (good for diversification), green = moves the same way. Low numbers between your biggest positions are what make the Sharpe go up.</p><p><b>Diversification:</b> ${pxDiv(d)}</p>`, 'c6')}
    </div>
    ${pxSec(3, 'Performance over time', 'how each choice would have done, same weights all along')}
    <div class="lb-grid">
      ${LB.card('Scorecard', pxScore(d), 'c12')}
      ${LB.cv('px-eq', 320, 'c6')}${LB.cv('px-dd', 320, 'c6')}
      ${LB.cv('px-rs', 320, 'c6')}${LB.cv('px-rv', 320, 'c6')}
      ${LB.card('Rolling Sharpe, in numbers (' + d.window + '-day window)', pxRollTable(d), 'c5')}${LB.cv('px-mo', 60 + 30 * Math.max(1, new Set(d.monthly.map(m => m.y)).size), 'c7')}
    </div>
    ${pxSec(4, 'Rational investor', 'how much risk to take, and what could happen')}
    <div class="lb-grid">
      ${LB.card('Utility of a rational investor', `<span class="eq">U = E[r] − (A / 2) · σ²    with A = ${d.A.toFixed(1)}</span>
        <table class="lt"><tr><th>Portfolio</th><th>E[r]</th><th>σ</th><th>Utility U</th></tr>${[...d.utility.table].sort((a, b) => b.utility - a.utility).map((u, i) => `<tr><td>${i === 0 ? '<span class="lb-tag">BEST</span> ' : ''}${u.name}</td><td>${lbp(u.ret, 1)}</td><td>${lbp(u.vol, 1)}</td><td class="${i === 0 ? 'up' : ''}"><b>${(u.utility * 100).toFixed(2)}%</b></td></tr>`).join('')}</table>
        <p>With A = ${d.A.toFixed(1)} the best mix is <b>${(o.y * 100).toFixed(0)}%</b> in the tangency portfolio and <b>${((1 - o.y) * 100).toFixed(0)}%</b> in the risk-free asset (${o.y > 1 ? 'borrowing at r to lever up' : 'lending at r'}): y* = (E[r<sub>T</sub>] − r) / (A σ<sub>T</sub>²). Any investor, whatever A, picks the <b>same risky portfolio</b>: the one with the highest Sharpe.</p>`, 'c6')}
      ${LB.card(`Where each choice could be in T = ${d.T.toFixed(1)} years (starting ${LB.usd(d.value)})`, `<table class="lt"><tr><th>Choice</th><th>Expected</th><th>Bad (5%)</th><th>Good (95%)</th><th>P(beats r)</th></tr>${d.horizon.map(h => `<tr><td>${h.name}</td><td><b>${LB.usd(h.exp)}</b></td><td class="down">${LB.usd(h.lo)}</td><td class="up">${LB.usd(h.hi)}</td><td>${h.p_beat_rf == null ? '—' : lbp(h.p_beat_rf, 0)}</td></tr>`).join('')}</table>
        <p class="dim">Log-normal approximation: value = V·exp((μ − σ²/2)·T ± 1.645·σ·√T). The risk-free asset grows by e^(r·T).</p>`, 'c6')}
    </div></div>`;
  out.closest('.tab').scrollTop = scroll;
  pxCharts(d);
  // controls
  $$('#px-mode [data-m]').forEach(b => b.onclick = () => { PX.mode = b.dataset.m; if (PX.mode === 'custom') d.tickers.forEach((t, i) => { PX.w[t] = +(U.w[i] * 100).toFixed(1); }); pxSave(); portTab(); });
  $$('#px-ws [data-t]').forEach(r => { r.oninput = () => { PX.w[r.dataset.t] = +r.value; r.nextElementSibling.textContent = (+r.value).toFixed(1) + '%'; pxSave(); }; r.onchange = () => pxSoon(60); });
  $$('#px-cs [data-c]').forEach(r => { r.oninput = () => { PX.cur[r.dataset.c] = +r.value; r.nextElementSibling.textContent = (+r.value).toFixed(1) + '%'; pxSave(); }; r.onchange = () => pxSoon(60); });
  const bw = $('#px-w-t'); if (bw) bw.onclick = () => { d.tickers.forEach((t, i) => { PX.w[t] = +(T.w[i] * 100).toFixed(1); }); pxSave(); portTab(); };
  $('#px-c-eq').onclick = () => { PX.cur = {}; pxSave(); portTab(); };
  $('#px-c-t').onclick = () => { d.tickers.forEach((t, i) => { PX.cur[t] = +(T.w[i] * 100).toFixed(1); }); pxSave(); portTab(); };
  LB.busy(`${d.tickers.join(', ')} · ${d.n_obs} days · ${d.from} → ${d.to}`);
}

function pxCharts(d) {
  const n = d.tickers.length, T = d.tangency, U = d.user, C = d.current, MV = d.minvar, rf = d.rf;
  // ---- frontier scatter
  const cv = $('#px-fr'), pts = [];
  const draw = m => {
    const { ctx, w, h } = QT.setup(cv), L = 52, R = 18, Tp = 34, B = 36, pw = w - L - R, ph = h - Tp - B;
    const vx = [...d.cloud.map(c => c[0]), ...d.frontier.map(f => f.vol), ...d.assets.map(a => a.vol), d.cml[1].vol * .9], vy = [...d.cloud.map(c => c[1]), ...d.frontier.map(f => f.ret), ...d.assets.map(a => a.ret), rf];
    let x0 = 0, x1 = Math.max(...vx) * 1.08, y0 = Math.min(...vy, 0) - .02, y1 = Math.max(...vy) * 1.1 + .02; if (y0 > 0) y0 = 0;
    const X = v => L + (v - x0) / (x1 - x0) * pw, Y = v => Tp + (y1 - v) / (y1 - y0) * ph;
    ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText('Risk vs return: efficient frontier and capital market line', L, 12); ctx.font = QT.FONT;
    ctx.strokeStyle = QT.C.grid; ctx.fillStyle = QT.C.axis; ctx.textAlign = 'right';
    for (const t of QT.niceTicks(y0, y1, 6)) { const y = Math.round(Y(t)) + .5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText((t * 100).toFixed(0) + '%', L - 6, y); }
    ctx.textAlign = 'center'; for (const t of QT.niceTicks(x0, x1, 7)) { const x = Math.round(X(t)) + .5; ctx.beginPath(); ctx.moveTo(x, Tp); ctx.lineTo(x, Tp + ph); ctx.stroke(); ctx.fillText((t * 100).toFixed(0) + '%', x, h - B + 14); }
    ctx.fillStyle = QT.C.axis; ctx.fillText('risk: annual volatility', L + pw / 2, h - 6);
    ctx.save(); ctx.beginPath(); ctx.rect(L, Tp, pw, ph); ctx.clip();
    for (const c of d.cloud) { const t = Math.max(0, Math.min(1, (c[2] - 0) / (T.sharpe || 1))); ctx.fillStyle = `rgba(${Math.round(60 + 140 * t)},${Math.round(110 + 110 * t)},${Math.round(190 - 100 * t)},.45)`; ctx.beginPath(); ctx.arc(X(c[0]), Y(c[1]), 2.4, 0, 7); ctx.fill(); }
    ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 2.4; ctx.beginPath(); d.frontier.forEach((f, i) => i ? ctx.lineTo(X(f.vol), Y(f.ret)) : ctx.moveTo(X(f.vol), Y(f.ret))); ctx.stroke();
    ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.6; ctx.beginPath(); const e = d.cml[1]; ctx.moveTo(X(0), Y(rf)); ctx.lineTo(X(e.vol), Y(e.ret)); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    ctx.restore();
    pts.length = 0;
    const dot = (x, y, r, fill, label, stroke, info) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(X(x), Y(y), r, 0, 7); ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.6; ctx.stroke(); ctx.lineWidth = 1; } if (label) { ctx.fillStyle = '#cfe0ea'; ctx.textAlign = 'left'; ctx.fillText(label, X(x) + r + 4, Y(y)); } pts.push({ x: X(x), y: Y(y), info }); };
    d.assets.forEach(a => dot(a.vol, a.ret, 5, '#334155', a.symbol, '#94a3b8', [{ text: a.symbol }, { text: `return ${lbp(a.ret, 1)}` }, { text: `risk ${lbp(a.vol, 1)}` }, { text: `Sharpe ${lbn(a.sharpe, 2)}` }]));
    dot(0, rf, 5, '#f59e0b', 'risk-free ' + (rf * 100).toFixed(1) + '%', null, [{ text: 'Risk-free asset' }, { text: `r = ${(rf * 100).toFixed(2)}%` }]);
    dot(MV.vol, MV.ret, 6, '#22c55e', 'min variance', '#fff', [{ text: 'Minimum variance' }, { text: `return ${lbp(MV.ret, 1)} · risk ${lbp(MV.vol, 1)}` }, { text: `Sharpe ${lbn(MV.sharpe, 2)}` }]);
    dot(C.vol, C.ret, 6, 'rgba(0,0,0,0)', 'now', '#cbd5e1', [{ text: 'Your current mix' }, { text: `return ${lbp(C.ret, 1)} · risk ${lbp(C.vol, 1)}` }, { text: `Sharpe ${lbn(C.sharpe, 2)}` }]);
    const nearT = Math.hypot(X(U.vol) - X(T.vol), Y(U.ret) - Y(T.ret)) < 30;
    dot(U.vol, U.ret, 6, '#fff', nearT ? '' : 'target', '#a3e635', [{ text: 'Your target' }, { text: `return ${lbp(U.ret, 1)} · risk ${lbp(U.vol, 1)}` }, { text: `Sharpe ${lbn(U.sharpe, 2)}` }]);
    // star for the tangency portfolio
    { const x = X(T.vol), y = Y(T.ret); ctx.fillStyle = '#facc15'; ctx.strokeStyle = '#000'; ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 6 : 14, a = -Math.PI / 2 + i * Math.PI / 5; ctx[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a)); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#facc15'; ctx.textAlign = 'left'; ctx.font = '600 12.5px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(`TANGENCY${nearT ? ' = target' : ''}  Sharpe ${lbn(T.sharpe, 2)}`, x + 18, y - 4); ctx.font = QT.FONT; pts.push({ x, y, info: [{ text: 'Tangency portfolio' }, { text: `return ${lbp(T.ret, 1)} · risk ${lbp(T.vol, 1)}` }, { text: `Sharpe ${lbn(T.sharpe, 2)} (highest possible)` }] }); }
    ctx.textAlign = 'left'; ctx.fillStyle = '#a3e635'; ctx.fillRect(L + pw - 270, Tp + 8, 18, 3); ctx.fillStyle = QT.C.text; ctx.fillText('efficient frontier', L + pw - 246, Tp + 10); ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([5, 3]); ctx.beginPath(); ctx.moveTo(L + pw - 270, Tp + 24); ctx.lineTo(L + pw - 252, Tp + 24); ctx.stroke(); ctx.setLineDash([]); ctx.fillText('capital market line (slope = Sharpe)', L + pw - 246, Tp + 24);
    if (m) { let best = null, bd = 18; for (const p of pts) { const dd = Math.hypot(p.x - m.x, p.y - m.y); if (dd < bd) { bd = dd; best = p; } } if (best) QT.tooltip(ctx, best.x, best.y, best.info, w, h); }
  };
  QT.attachHover(cv, draw); QT.attachTools(cv); draw(null);
  // ---- allocation
  QT.bars($('#px-al'), { labels: d.tickers, series: [{ name: 'Tangency', data: T.w.map(v => v * 100), color: '#facc15' }, { name: 'Min variance', data: MV.w.map(v => v * 100), color: '#22c55e' }, { name: 'Your target', data: U.w.map(v => v * 100), color: '#a3e635' }, { name: 'Now', data: C.w.map(v => v * 100), color: '#64748b' }] }, { title: 'Weights by portfolio (%)', yfmt: v => v.toFixed(0) + '%' });
  QT.bars($('#px-rc'), { labels: d.tickers, series: [{ name: 'Weight', data: U.w.map(v => v * 100), color: '#22c55e' }, { name: 'Share of risk', data: d.risk_contrib.map(v => v * 100), color: '#f59e0b' }] }, { title: 'Your target: weight vs share of risk (%)', yfmt: v => v.toFixed(0) + '%' });
  const Z = []; for (let i = 0; i < n; i++) Z.push(d.corr.slice(i * n, (i + 1) * n));
  QT.heatmap($('#px-co'), { x: d.tickers, y: d.tickers, z: Z }, { title: 'Correlation', range: [-1, 1], diverge: true, gap: true, cells: v => v.toFixed(2), tip: (i, j, v) => [{ text: d.tickers[j] + ' vs ' + d.tickers[i] }, { text: 'correlation ' + (v == null ? '—' : v.toFixed(2)) }] });
  // ---- time series (same x for all)
  const dts = LB.step(d.dates, 700), idxs = d.dates.map((_, i) => i).filter(i => dts.includes(d.dates[i])), keys = Object.keys(PXC), xs = idxs.map(i => d.dates[i]);
  const ser = src => keys.map(k => ({ name: k, data: idxs.map(i => src[k][i]), color: PXC[k], width: k === 'Your target' ? 2.4 : 1.3 }));
  QT.lines($('#px-eq'), { x: xs, series: ser(d.equity) }, { title: 'Growth of $1', yfmt: v => v.toFixed(2), xlen: 7 });
  QT.lines($('#px-dd'), { x: xs, series: ser(d.drawdown) }, { zero: true, title: 'Drawdown: how far below the last peak', yfmt: v => (v * 100).toFixed(0) + '%', xlen: 7 });
  QT.lines($('#px-rs'), { x: xs, series: ser(d.rolling_sharpe) }, { zero: true, title: `Rolling Sharpe (${d.window}-day window, r = ${(rf * 100).toFixed(1)}%)`, yfmt: v => v.toFixed(1), xlen: 7 });
  QT.lines($('#px-rv'), { x: xs, series: ser(d.rolling_vol) }, { title: `Rolling volatility (${d.window}-day, annual)`, yfmt: v => (v * 100).toFixed(0) + '%', xlen: 7 });
  // ---- monthly returns of the target
  const ys = [...new Set(d.monthly.map(m => m.y))].sort(), M = ys.map(y => Array(12).fill(null)); d.monthly.forEach(m => { M[ys.indexOf(m.y)][m.m - 1] = m.r; });
  const mx = Math.max(.02, ...d.monthly.map(m => Math.abs(m.r)));
  QT.heatmap($('#px-mo'), { x: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], y: ys.map(String), z: M }, { title: 'Your target: return by month', range: [-mx, mx], diverge: true, gap: true, cells: v => (v * 100).toFixed(1), legendFmt: v => (v * 100).toFixed(0) + '%', tip: (i, j, v) => [{ text: ys[j] + ' · ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i] }, { text: v == null ? 'no data' : 'return ' + (v * 100).toFixed(1) + '%' }] });
}
