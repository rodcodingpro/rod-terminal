/* LABS: Monte Carlo, VaR, VWAP lab. Each tab builds its own panel once, then re-draws on RUN.
   All charts are QT canvases: wheel+Ctrl / +/- buttons to zoom, drag to pan, ⛶ for full screen. */
const LB = {
  kpi: (k, v, sub = '', c = '') => `<div class="lb-k ${c}"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`,
  cv: (id, h = 260, cls = 'c6') => `<div class="lb-cv ${cls}" style="--h:${h}px"><canvas id="${id}"></canvas></div>`,
  f: (label, inner) => `<label class="lb-f"><span>${label}</span>${inner}</label>`,
  sel: (id, opts, val) => `<select id="${id}">${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${l}</option>`; }).join('')}</select>`,
  inp: (id, val, w = 90, extra = '') => `<input id="${id}" value="${val}" style="width:${w}px" ${extra}>`,
  card: (title, html, cls = 'c6') => `<div class="lb-card ${cls}"><h3>${title}</h3>${html}</div>`,
  msg: (root, text, err) => { root.innerHTML = `<div class="lb-msg ${err ? 'err' : ''}">${text}</div>`; },
  p: (v, d = 2) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%',
  n: (v, d = 2) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }),
  usd: (v, d = 0) => v == null || !isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }),
  c: v => v > 0 ? 'up' : v < 0 ? 'down' : '',
  step: (a, max = 900) => { const k = Math.max(1, Math.ceil(a.length / max)); return a.filter((_, i) => i % k === 0 || i === a.length - 1); },
  busy: (on) => { $('#tab-note').textContent = on || ''; },
};
const lbp = LB.p, lbn = LB.n;

// ====================================================================== MONTE CARLO
const MCX = { built: false, dirty: false };
function mcBuild() {
  const root = $('#mc-root'); MCX.built = true;
  root.innerHTML = `<div class="lb-bar">
    ${LB.f('Symbol', LB.inp('mcx-sym', S.sym, 110))}
    ${LB.f('Strategy', '<select id="mcx-strat"></select>')}
    ${LB.f('Method', LB.sel('mcx-m', [['block', 'Block bootstrap (keeps vol clusters)'], ['iid', 'Plain bootstrap'], ['normal', 'Normal (bell curve)'], ['student', 'Student-t (fat tails)']], 'block'))}
    ${LB.f('Horizon (days)', LB.inp('mcx-h', 252, 70, 'type="number" min="5" max="1260"'))}
    <div class="lb-chips" id="mcx-hp">${[['1M', 21], ['3M', 63], ['6M', 126], ['1Y', 252], ['2Y', 504]].map(([l, v]) => `<button class="lb-chip" data-h="${v}">${l}</button>`).join('')}</div>
    ${LB.f('Paths', LB.sel('mcx-n', [1000, 3000, 5000, 10000], 3000))}
    ${LB.f('History', LB.sel('mcx-y', [['3', '3 years'], ['5', '5 years'], ['10', '10 years']], '10'))}
    ${LB.f('Block (days)', LB.inp('mcx-b', 20, 60, 'type="number" min="2" max="120"'))}
    ${LB.f('Capital $', LB.inp('mcx-cap', 100000, 90))}
    ${LB.f('Ruin = drawdown %', LB.inp('mcx-ruin', 20, 60, 'type="number"'))}
    ${LB.f('Target return %', LB.inp('mcx-tg', 10, 60, 'type="number"'))}
    ${LB.f('Extra drift %/yr', LB.inp('mcx-dr', 0, 60, 'type="number" step="1"'))}
    ${LB.f('Student df', LB.inp('mcx-df', 5, 50, 'type="number" min="3" max="30"'))}
    ${LB.f('Seed', LB.inp('mcx-seed', 7, 50, 'type="number"'))}
    <button class="lb-ghost" id="mcx-rnd" title="new random seed">🎲</button><button class="lb-go" id="mcx-run">RUN</button></div>
    <div id="mcx-out"><div class="lb-msg">Press RUN to simulate future paths.</div></div>`;
  api('strategies').then(a => { $('#mcx-strat').innerHTML = a.map(n => `<option>${n}</option>`).join(''); });
  $('#mcx-run').onclick = mc; $('#mcx-rnd').onclick = () => { $('#mcx-seed').value = Math.floor(Math.random() * 9999); mc(); };
  $$('#mcx-hp [data-h]').forEach(b => b.onclick = () => { $('#mcx-h').value = b.dataset.h; mc(); });
  $('#mcx-sym').oninput = () => { MCX.dirty = true; };
  $('#mcx-sym').addEventListener('keydown', e => { if (e.key === 'Enter') mc(); });
  attachSearch($('#mcx-sym'), s => { $('#mcx-sym').value = s; MCX.dirty = true; mc(); });
  ['mcx-strat', 'mcx-m', 'mcx-n', 'mcx-y'].forEach(id => $('#' + id).onchange = mc);
}

// Monte Carlo summary: one range bar (bad / median / good), four chance meters, one small facts strip.
function mcHero(d, o, fp, lbp, LB) {
  const lo = Math.min(fp['5'], 0), hi = Math.max(fp['95'], 0), span = (hi - lo) || 1, pos = v => (((v - lo) / span) * 100).toFixed(1);
  const sign = v => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
  const meter = (label, v, sub, col) => `<div class="mc-m"><div class="mc-mt"><span>${label}</span><b style="color:${col}">${(v * 100).toFixed(0)}%</b></div><i><u style="width:${Math.max(1.5, Math.min(100, v * 100))}%;background:${col}"></u></i><small>${sub}</small></div>`;
  const fact = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  return `<div class="mc-top">
    <div class="mc-range">
      <div class="mc-rh"><h4>Where the money ends up</h4><small>${o.paths.toLocaleString()} simulated paths · ${o.horizon} days · start ${LB.usd(o.capital)}</small></div>
      <div class="mc-trio">
        <div class="bad"><span>Bad case · 1 in 20</span><b>${sign(fp['5'])}</b><small>${LB.usd(d.capital_pct['5'])}</small></div>
        <div class="mid"><span>Typical (median)</span><b>${sign(fp['50'])}</b><small>${LB.usd(d.capital_pct['50'])}</small></div>
        <div class="good"><span>Good case · 1 in 20</span><b>${sign(fp['95'])}</b><small>${LB.usd(d.capital_pct['95'])}</small></div>
      </div>
      <div class="mc-bar"><i style="left:${pos(fp['5'])}%;width:${(pos(fp['95']) - pos(fp['5'])).toFixed(1)}%"></i>${lo < 0 ? `<em style="left:${pos(0)}%"><s>0%</s></em>` : ''}<u class="b" style="left:${pos(fp['5'])}%"></u><u class="m" style="left:${pos(fp['50'])}%"></u><u class="g" style="left:${pos(fp['95'])}%"></u></div>
    </div>
    <div class="mc-meters">
      ${meter('Chance of a loss', d.p_loss, 'ends below the start', '#fbbf24')}
      ${meter('Chance of hitting target', d.p_target, 'return of ' + (o.target * 100).toFixed(0) + '% or more', '#a3e635')}
      ${meter('Chance of ruin', d.p_ruin, 'drawdown of ' + (o.ruin * 100).toFixed(0) + '% or more', d.p_ruin > .1 ? '#f87171' : '#fbbf24')}
      ${meter('Time under water', d.pct_time_underwater, 'days below a past peak', '#94a3b8')}
    </div>
  </div>
  <div class="mc-facts">
    ${fact('Average outcome', lbp(d.mean_final, 1))}${fact('Worst 5% averages', lbp(d.es5_final, 1))}${fact('Median worst drawdown', lbp(d.mdd_median, 1))}
    ${fact('Worst drawdown (bad 5%)', lbp(d.mdd_p5, 1))}${fact('Yearly growth (median)', lbp(d.cagr_pct['50'], 1))}${fact('Sharpe (median path)', LB.n(d.sharpe_median, 2))}
  </div>`;
}
async function mc() {
  if (!MCX.built) mcBuild();
  if (!MCX.dirty) $('#mcx-sym').value = S.sym;
  const out = $('#mcx-out'), g = id => $('#' + id).value, sym = g('mcx-sym').trim().toUpperCase() || S.sym;
  $$('#mcx-hp [data-h]').forEach(b => b.classList.toggle('on', b.dataset.h === g('mcx-h')));
  LB.busy('simulating…');
  let d;
  try {
    d = await api(`montecarlo?s=${encodeURIComponent(sym)}&strategy=${encodeURIComponent(g('mcx-strat') || 'Buy & hold')}&horizon=${g('mcx-h')}&paths=${g('mcx-n')}&years=${g('mcx-y')}&block=${g('mcx-b')}&method=${g('mcx-m')}&capital=${g('mcx-cap')}&ruin=${g('mcx-ruin')}&target=${g('mcx-tg')}&drift=${g('mcx-dr')}&dft=${g('mcx-df')}&seed=${g('mcx-seed')}`);
  } catch (e) { LB.msg(out, 'No real data for ' + sym + ' right now (' + e.message + '). Try again in a moment.', true); LB.busy(''); return; }
  const f = d.fan, o = d.options, hs = d.hist_stats, fp = d.final_pct, cap = o.capital, G = d.gbm_1m;
  const x = f['50'].map((_, i) => i), toPct = a => a.map(v => (v - 1) * 100), mname = { block: `block bootstrap (${o.block}-day blocks)`, iid: 'plain bootstrap', normal: 'normal distribution', student: 'Student-t' }[o.method];
  out.innerHTML = `<div class="lb">
    ${mcHero(d, o, fp, lbp, LB)}
    <div class="lb-grid">
      ${LB.cv('mcx-fan', 340, 'c8')}${LB.cv('mcx-hist', 340, 'c4')}
      ${LB.cv('mcx-dd', 270, 'c4')}${LB.cv('mcx-cdf', 270, 'c4')}${LB.cv('mcx-capc', 270, 'c4')}
      ${LB.cv('mcx-spag', 270, 'c6')}${LB.cv('mcx-gbm', 270, 'c6')}
      ${LB.card('Percentile table', `<table class="lt"><tr><th>percentile</th><th>return</th><th>final value</th><th>meaning</th></tr>${[1, 5, 10, 25, 50, 75, 90, 95, 99].map(p => `<tr><td>${p}%</td><td class="${LB.c(fp[p])}">${lbp(fp[p], 1)}</td><td>${LB.usd(d.capital_pct[p])}</td><td class="dim">${p}% of paths ended below this</td></tr>`).join('')}</table>`, 'c6')}
      ${LB.card('What was simulated', `<p><b>${sym}</b> · strategy <b>${d.strategy}</b> · ${o.paths.toLocaleString()} paths of ${o.horizon} days · method <b>${mname}</b>.</p>
        <p>History used: ${hs.n} daily returns, average <b>${lbp(hs.ann_mean, 1)}</b>/yr, volatility <b>${lbp(hs.ann_vol, 1)}</b>/yr${o.drift_shift ? `, plus a what-if drift of ${(o.drift_shift * 100).toFixed(1)}%/yr` : ''}.</p>
        <p>Best path ${lbp(d.best, 0)}, worst path ${lbp(d.worst, 0)}. Chance of doubling: ${lbp(d.p_double, 1)}.</p>
        <p class="dim">Bootstrap reuses the past, so it is only as good as the past is representative. It is a range of possibilities, not a forecast. Tip: switch the method to Student-t to see what fat tails do to the bad cases.</p>`, 'c6')}
    </div></div>`;
  const gx = LB.step(x, 700);
  QT.lines($('#mcx-fan'), { x: x.map(i => 'd' + i), series: [
    { band: [toPct(f['1']), toPct(f['99'])], color: 'rgba(163,230,53,.10)' }, { band: [toPct(f['5']), toPct(f['95'])], color: 'rgba(163,230,53,.16)' }, { band: [toPct(f['25']), toPct(f['75'])], color: 'rgba(163,230,53,.30)' },
    ...d.sample_paths.slice(0, 8).map(p => ({ data: x.map(i => (p[Math.min(p.length - 1, Math.round(i / (x.length - 1) * (p.length - 1)))] - 1) * 100), color: 'rgba(148,163,184,.22)', width: 1 })),
    { name: '5%', data: toPct(f['5']), color: '#ef4444', dash: [4, 3] }, { name: 'median', data: toPct(f['50']), color: '#f59e0b', width: 2.2 }, { name: '95%', data: toPct(f['95']), color: '#22c55e', dash: [4, 3] }] },
    { zero: true, title: `${sym}: ${o.paths.toLocaleString()} simulated paths · bands 1-99 / 5-95 / 25-75%`, yfmt: v => v.toFixed(0) + '%' });
  QT.hist($('#mcx-hist'), d.hist, { title: 'Distribution of the final return', split: 0, xfmt: v => (v * 100).toFixed(0) + '%', markers: [{ v: fp['5'], label: '5%', color: '#ef4444' }, { v: fp['50'], label: 'median', color: '#f59e0b', row: 1 }, { v: o.target, label: 'target', color: '#a3e635', row: 2 }] });
  QT.hist($('#mcx-dd'), d.mdd_hist, { title: 'Worst drawdown on each path', xfmt: v => (v * 100).toFixed(0) + '%', markers: [{ v: -o.ruin, label: 'ruin', color: '#ef4444' }, { v: d.mdd_median, label: 'median', color: '#f59e0b', row: 1 }] });
  const tx = d.terminal_x; QT.lines($('#mcx-cdf'), { x: tx.map((_, i) => (i / (tx.length - 1) * 100).toFixed(0) + '%'), series: [{ name: 'final return, sorted', data: tx.map(v => v * 100), color: '#06b6d4', width: 2, fill: 'rgba(6,182,212,.10)' }] }, { zero: true, title: 'Outcome ladder: worst path → best path', yfmt: v => v.toFixed(0) + '%' });
  QT.bars($('#mcx-capc'), { labels: ['1%', '5%', '10%', '25%', '50%', '75%', '90%', '95%', '99%'], series: [{ name: 'final value', data: [1, 5, 10, 25, 50, 75, 90, 95, 99].map(p => d.capital_pct[p]), color: '#a3e635', colors: [1, 5, 10, 25, 50, 75, 90, 95, 99].map(p => d.capital_pct[p] >= cap ? '#22c55e' : '#ef4444') }] }, { title: `Final value of ${LB.usd(cap)}`, yfmt: v => '$' + fmt(v, 0) });
  const sp = d.sample_paths.slice(0, 12); QT.lines($('#mcx-spag'), { x: sp[0].map((_, i) => 'd' + Math.round(i * (x.length - 1) / (sp[0].length - 1))), series: sp.map((p, i) => ({ data: p.map(v => (v - 1) * 100), color: COLORS[i % COLORS.length], width: 1.3 })) }, { zero: true, title: '12 individual paths (each is one possible future)', yfmt: v => v.toFixed(0) + '%' });
  QT.lines($('#mcx-gbm'), { x: G.x.map(v => fmt(v, 0)), series: [{ name: `risk-neutral pdf σ=${(G.sigma * 100).toFixed(1)}% (${G.vol_source})`, data: G.pdf, color: '#06b6d4', fill: 'rgba(6,182,212,.15)' }] }, { title: `Black-Scholes 1-month range from ${fmt(G.S0)} · 68%: ${fmt(G.p16, 0)} – ${fmt(G.p84, 0)}`, yfmt: () => '', xlen: 8 });
  LB.busy(`${sym} · ${d.strategy} · ${mname}`);
}

// ====================================================================== VaR
const VX = { built: false };
function varBuild() {
  const root = $('#var-root'); VX.built = true;
  root.innerHTML = `<div class="lb-bar">
    ${LB.f('Tickers (comma)', LB.inp('vx-t', 'QQQ,SPY,TLT,GLD,BTC-USD', 250))}
    ${LB.f('Weights (blank = equal)', LB.inp('vx-w', '0.35,0.25,0.2,0.15,0.05', 190))}
    <button class="lb-ghost" id="vx-eq">Equal weights</button>
    ${LB.f('Confidence', LB.sel('vx-c', [['0.9', '90%'], ['0.95', '95%'], ['0.975', '97.5%'], ['0.99', '99%'], ['0.995', '99.5%']], '0.99'))}
    ${LB.f('Horizon (days)', LB.sel('vx-h', [1, 5, 10, 21], 1))}
    ${LB.f('Portfolio $', LB.inp('vx-n', 100000, 100))}
    ${LB.f('History', LB.sel('vx-p', [['2y', '2 years'], ['5y', '5 years'], ['10y', '10 years']], '5y'))}
    <button class="lb-go" id="vx-run">RUN</button></div>
    <div id="vx-out"><div class="lb-msg">Press RUN to measure the risk of the portfolio.</div></div>`;
  $('#vx-run').onclick = varTab;
  $('#vx-eq').onclick = () => { $('#vx-w').value = ''; varTab(); };
  ['vx-c', 'vx-h', 'vx-p'].forEach(id => $('#' + id).onchange = varTab);
  ['vx-t', 'vx-w', 'vx-n'].forEach(id => $('#' + id).addEventListener('keydown', e => { if (e.key === 'Enter') varTab(); }));
}
async function varTab() {
  if (!VX.built) varBuild();
  const g = id => $('#' + id).value.replace(/\s/g, ''), out = $('#vx-out');
  LB.busy('computing VaR…');
  let d;
  try { d = await api(`var?tickers=${encodeURIComponent(g('vx-t'))}&weights=${encodeURIComponent(g('vx-w'))}&conf=${g('vx-c')}&horizon=${g('vx-h')}&notional=${g('vx-n')}&period=${g('vx-p')}`); }
  catch (e) { LB.msg(out, 'No real price history right now (' + e.message + '). Try again in a moment.', true); LB.busy(''); return; }
  const N = d.notional, m = d.methods, hv = m.Historical, bt = d.backtest, ok = bt.kupiec_p > .05, cl = (d.conf * 100).toFixed(1).replace('.0', '') + '%';
  const wsum = d.weights.reduce((a, b) => a + b, 0);
  out.innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi(`VaR ${cl} · ${d.horizon}d`, LB.usd(hv.var * N), lbp(hv.var, 2) + ' (historical)', 'r')}
      ${LB.kpi('Expected shortfall', LB.usd(hv.es * N), 'average loss beyond VaR', 'r')}
      ${LB.kpi('Annual volatility', lbp(d.port_ann_vol, 1), 'daily ' + lbp(d.daily_vol, 2), 'a')}
      ${LB.kpi('Annual return', lbp(d.port_ann_ret, 1), 'average over the sample', d.port_ann_ret >= 0 ? 'g' : 'r')}
      ${LB.kpi('Sharpe (rf = 0)', lbn(d.port_sharpe, 2), 'return / risk')}
      ${LB.kpi('Max drawdown', lbp(d.max_dd, 1), 'worst peak-to-trough', 'r')}
      ${LB.kpi('Diversification', lbn(d.diversification_ratio, 2) + '×', 'weighted vol / portfolio vol', 'l')}
      ${LB.kpi('Skew / kurtosis', `${d.skew.toFixed(2)} / ${d.excess_kurtosis.toFixed(1)}`, d.excess_kurtosis > 1 ? 'fat tails: normal VaR too low' : 'close to normal', d.excess_kurtosis > 1 ? 'a' : '')}
      ${LB.kpi('Backtest', ok ? 'PASS' : 'FAIL', `${bt.exceptions} breaches vs ${bt.expected.toFixed(1)} expected · p=${bt.kupiec_p.toFixed(3)}`, ok ? 'g' : 'r')}
      ${LB.kpi('Up days', lbp(d.pos_days, 0), d.n_obs + ' days · ' + d.tickers.length + ' assets')}
    </div>
    <div class="lb-grid">
      ${LB.card(`Four ways to compute VaR (${cl}, ${d.horizon} day${d.horizon > 1 ? 's' : ''})`, `<table class="lt"><tr><th>Method</th><th>VaR %</th><th>VaR $</th><th>ES %</th><th>ES $</th></tr>${Object.entries(m).map(([k, v]) => `<tr><td>${k}</td><td class="down">${lbp(v.var, 2)}</td><td class="down">${LB.usd(v.var * N)}</td><td>${v.es == null ? '—' : lbp(v.es, 2)}</td><td>${v.es == null ? '—' : LB.usd(v.es * N)}</td></tr>`).join('')}</table>
        <p class="dim">Historical = real worst days. Parametric = bell curve. Cornish-Fisher = bell curve corrected for skew and fat tails. Monte Carlo = simulated correlated returns.</p>`, 'c6')}
      ${LB.card('VaR at other confidence levels (1 day)', `<table class="lt"><tr><th>Confidence</th><th>Hist VaR</th><th>Normal VaR</th><th>ES</th><th>ES $</th></tr>${Object.entries(d.levels).map(([c, v]) => `<tr><td>${(c * 100).toFixed(1).replace('.0', '')}%</td><td class="down">${lbp(v.hist, 2)}</td><td>${lbp(v.param, 2)}</td><td>${v.es == null ? '—' : lbp(v.es, 2)}</td><td>${v.es == null ? '—' : LB.usd(v.es * N)}</td></tr>`).join('')}</table>
        <h3 style="margin-top:12px">Longer horizons (square-root-of-time)</h3><table class="lt"><tr><th>Days</th><th>Hist VaR</th><th>Hist $</th><th>Normal VaR</th></tr>${Object.entries(d.horizons).map(([h, v]) => `<tr><td>${h}</td><td class="down">${lbp(v.var, 2)}</td><td>${LB.usd(v.var * N)}</td><td>${lbp(v.param, 2)}</td></tr>`).join('')}</table>`, 'c6')}
      ${LB.card('Risk by asset', `<table class="lt"><tr><th>Asset</th><th>Weight</th><th>Ann. return</th><th>Ann. vol</th><th>Alone VaR</th><th>Contribution $</th><th>% of risk</th><th>Worst day</th></tr>${d.assets.map(a => `<tr><td><b>${a.symbol}</b></td><td>${lbp(a.weight, 1)}</td><td class="${LB.c(a.ann_ret)}">${lbp(a.ann_ret, 1)}</td><td>${lbp(a.ann_vol, 1)}</td><td>${lbp(a.standalone_var, 2)}</td><td class="down">${LB.usd(a.component_var * N)}</td><td><b>${lbp(a.pct_risk, 0)}</b></td><td class="down">${lbp(a.worst_day, 1)}</td></tr>`).join('')}</table>
        <p class="dim">An asset with 5% of the money but 30% of the risk is the one to cut. “Contribution” adds up to the portfolio VaR.</p>`, 'c8')}
      ${LB.card('Stress tests', `<table class="lt"><tr><th>Scenario</th><th>P&L %</th><th>P&L $</th></tr>${d.stress.map(s => `<tr><td>${s.name}</td><td class="down">${lbp(s.pct, 1)}</td><td class="down">${LB.usd(s.usd)}</td></tr>`).join('')}</table>`, 'c4')}
      ${LB.cv('vx-h1', 290, 'c4')}${LB.cv('vx-bar', 290, 'c4')}${LB.cv('vx-corr', 290, 'c4')}
      ${LB.cv('vx-bt', 280, 'c8')}${LB.card('Ten worst days of this portfolio', `<table class="lt"><tr><th>Date</th><th>Return</th><th>$</th></tr>${d.worst_days.map(w => `<tr><td>${w.date}</td><td class="down">${lbp(w.ret, 2)}</td><td class="down">${LB.usd(w.usd)}</td></tr>`).join('')}</table>`, 'c4')}
      ${LB.cv('vx-vol', 250, 'c4')}${LB.cv('vx-dd', 250, 'c4')}${LB.cv('vx-cum', 250, 'c4')}
      ${LB.card('How to read this', `<p>${ok ? `<span class="lb-tag">MODEL OK</span>` : `<span class="lb-tag r">MODEL REJECTED</span>`} The rolling 250-day historical VaR was breached <b>${bt.exceptions}</b> times in ${bt.n} days (expected ${bt.expected.toFixed(1)}). Kupiec p = ${bt.kupiec_p.toFixed(3)}: ${ok ? 'the number of breaches is consistent with the confidence level.' : 'too many or too few breaches, so this VaR is not reliable here.'}</p>
        <p>With a ${cl} VaR you expect to lose <b>more</b> than ${LB.usd(hv.var * N)} about ${((1 - d.conf) * 100).toFixed(1).replace('.0', '')}% of the time over ${d.horizon} day(s). Expected shortfall says how bad it is when that happens: about ${LB.usd(hv.es * N)}.</p><p class="dim">Weights used sum to ${(wsum * 100).toFixed(0)}% (re-scaled to 100%). Past data is not a forecast.</p>`, 'c12')}
    </div></div>`;
  const hvd = hv.var / Math.sqrt(d.horizon), pvd = m['Parametric (normal)'].var / Math.sqrt(d.horizon);
  QT.hist($('#vx-h1'), d.hist, { title: 'Daily portfolio returns', split: -hvd, xfmt: v => (v * 100).toFixed(1) + '%', markers: [{ v: -hvd, label: 'hist VaR', color: '#ef4444' }, { v: -pvd, label: 'normal VaR', color: '#06b6d4', row: 1 }] });
  QT.bars($('#vx-bar'), { labels: d.tickers, series: [{ name: 'component VaR', data: d.component_var.map(v => v * 100), color: '#f59e0b' }] }, { title: 'Risk contribution (% of portfolio)', yfmt: v => v.toFixed(2) + '%' });
  const nT = d.tickers.length, Z = []; for (let i = 0; i < nT; i++) Z.push(d.corr.slice(i * nT, (i + 1) * nT));
  if (nT > 1) QT.heatmap($('#vx-corr'), { x: d.tickers, y: d.tickers, z: Z }, { title: 'Correlation', range: [-1, 1] }); else $('#vx-corr').closest('.lb-cv').remove();
  const th = a => LB.step(a, 700);
  QT.lines($('#vx-bt'), { x: th(bt.dates), series: [{ name: 'daily return', data: th(bt.returns).map(v => v * 100), color: 'rgba(148,163,184,.55)', width: 1 }, { name: 'VaR line', data: th(bt.var).map(v => v * 100), color: '#ef4444', width: 1.6 }] }, { title: 'VaR backtest: returns below the red line are breaches', yfmt: v => v.toFixed(1) + '%', zero: true });
  QT.lines($('#vx-vol'), { x: th(d.dates_all), series: [{ name: '21-day vol (annual)', data: th(d.rolling_vol).map(v => v == null ? null : v * 100), color: '#f59e0b', width: 1.6, fill: 'rgba(245,158,11,.10)' }] }, { title: 'Rolling volatility', yfmt: v => v.toFixed(0) + '%', xlen: 7 });
  QT.lines($('#vx-dd'), { x: th(d.dates_all), series: [{ name: 'drawdown', data: th(d.drawdown).map(v => v * 100), color: '#ef4444', width: 1.4, fill: 'rgba(239,68,68,.15)' }] }, { title: 'Drawdown', yfmt: v => v.toFixed(0) + '%', xlen: 7, zero: true });
  QT.lines($('#vx-cum'), { x: th(d.dates_all), series: [{ name: 'growth of 1', data: th(d.cum), color: '#a3e635', width: 1.8 }] }, { title: 'Growth of $1 (this weighting)', yfmt: v => v.toFixed(2), xlen: 7 });
  LB.busy(`${d.tickers.join(', ')} · ${d.n_obs} days`);
}

// ====================================================================== VWAP LAB
const VWX = { built: false, market: 'auto', dirty: false };
const VW_PRESETS = {
  futures: ['NQ=F', 'MNQ=F', 'ES=F', 'MES=F', 'YM=F', 'RTY=F', 'CL=F', 'GC=F', 'NG=F'],
  stock: ['NVDA', 'TSLA', 'AAPL', 'MSFT', 'AMD', 'META', 'AMZN', 'SPY', 'QQQ'],
  crypto: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD', 'DOGE-USD'],
  forex: ['EURUSD=X', 'GBPUSD=X', 'USDJPY=X', 'AUDUSD=X', 'USDCAD=X'],
};
const VW_COST = { futures: 0.5, stock: 0.02, crypto: 5, forex: 0.00005, auto: 0.5 };
function vwMarketOf(s) { return s.endsWith('=F') ? 'futures' : s.endsWith('-USD') ? 'crypto' : s.endsWith('=X') ? 'forex' : 'stock'; }
function vwBuild() {
  const root = $('#vwap-root'); VWX.built = true;
  root.innerHTML = `<div class="lb-bar">
    ${LB.f('Market', `<div class="lb-seg" id="vwx-mk">${[['auto', 'Auto'], ['futures', 'Futures'], ['stock', 'Stocks'], ['crypto', 'Crypto'], ['forex', 'Forex']].map(([v, l]) => `<button data-m="${v}" class="${v === 'auto' ? 'on' : ''}">${l}</button>`).join('')}</div>`)}
    ${LB.f('Symbol', LB.inp('vwx-sym', S.sym, 120))}
    ${LB.f('Bars', LB.sel('vwx-iv', [['1m', '1 minute (7 days)'], ['5m', '5 minutes (60 days)'], ['15m', '15 minutes (60 days)'], ['30m', '30 minutes (60 days)'], ['60m', '1 hour (2 years)']], '5m'))}
    ${LB.f('Cost / side', LB.inp('vwx-cost', 0.5, 70))}
    ${LB.f('Band k (σ)', LB.inp('vwx-k', 2, 50, 'type="number" step="0.5"'))}
    ${LB.f('Opening range (min)', LB.inp('vwx-or', 30, 60, 'type="number"'))}
    ${LB.f('Units per trade', LB.inp('vwx-qty', '', 80, 'placeholder="auto"'))}
    <button class="lb-go" id="vwx-run">RUN</button>
    <div class="lb-chips" id="vwx-pre" style="flex-basis:100%"></div></div>
    <div id="vwx-out"><div class="lb-msg">Press RUN to backtest VWAP rules on the chosen market.</div></div>`;
  const setPre = () => { const m = VWX.market === 'auto' ? vwMarketOf($('#vwx-sym').value.trim().toUpperCase() || S.sym) : VWX.market; $('#vwx-pre').innerHTML = VW_PRESETS[m].map(s => `<button class="lb-chip" data-s="${s}">${s}</button>`).join(''); $$('#vwx-pre [data-s]').forEach(b => b.onclick = () => { $('#vwx-sym').value = b.dataset.s; VWX.dirty = true; setPre(); vwap(); }); };
  VWX.setPre = setPre; setPre();
  $$('#vwx-mk [data-m]').forEach(b => b.onclick = () => { VWX.market = b.dataset.m; $$('#vwx-mk button').forEach(x => x.classList.toggle('on', x === b)); const m = VWX.market === 'auto' ? vwMarketOf($('#vwx-sym').value.trim().toUpperCase() || S.sym) : VWX.market;
    if (VWX.market !== 'auto' && vwMarketOf($('#vwx-sym').value.trim().toUpperCase()) !== VWX.market) { $('#vwx-sym').value = VW_PRESETS[VWX.market][0]; VWX.dirty = true; }
    $('#vwx-cost').value = VW_COST[m]; $('#vwx-qty').value = ''; setPre(); vwap(); });
  $('#vwx-run').onclick = vwap; $('#vwx-iv').onchange = vwap;
  $('#vwx-sym').oninput = () => { VWX.dirty = true; };
  $('#vwx-sym').addEventListener('keydown', e => { if (e.key === 'Enter') { const m = vwMarketOf($('#vwx-sym').value.trim().toUpperCase()); if (VWX.market === 'auto') $('#vwx-cost').value = VW_COST[m]; setPre(); vwap(); } });
  attachSearch($('#vwx-sym'), s => { $('#vwx-sym').value = s; VWX.dirty = true; if (VWX.market === 'auto') $('#vwx-cost').value = VW_COST[vwMarketOf(s.toUpperCase())]; setPre(); vwap(); });
}
async function vwap() {
  if (!VWX.built) vwBuild();
  if (!VWX.dirty) { $('#vwx-sym').value = S.sym; if (VWX.market === 'auto') { $('#vwx-cost').value = VW_COST[vwMarketOf(S.sym)]; VWX.setPre(); } }
  const g = id => $('#' + id).value.trim(), out = $('#vwx-out'), sym = (g('vwx-sym') || S.sym).toUpperCase();
  LB.busy('backtesting VWAP rules…');
  let d;
  try { d = await api(`vwaplab?s=${encodeURIComponent(sym)}&interval=${g('vwx-iv')}&cost=${g('vwx-cost')}&k=${g('vwx-k')}&or=${g('vwx-or')}&market=${VWX.market}${g('vwx-qty') ? '&qty=' + g('vwx-qty') : ''}`); }
  catch (e) { LB.msg(out, 'No real intraday data for ' + sym + ' right now (' + e.message + ').', true); LB.busy(''); return; }
  const names = Object.keys(d.results), R = d.results, ctx = d.context, st = ctx.stats, dec = d.market === 'forex' ? 5 : 2;
  const best = names.reduce((a, b) => R[b].total_usd > R[a].total_usd ? b : a, names[0]);
  const unit = { futures: `$${d.point_value}/point per contract`, stock: `${d.point_value} shares`, crypto: `${d.point_value} coin(s)`, forex: `${d.point_value.toLocaleString()} units` }[d.market];
  const ls = ctx.last_session, ps = ctx.prev_session;
  out.innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi('Market', d.market.toUpperCase(), `${d.symbol} · ${d.interval} · ${d.bars} bars`, 'l')}
      ${LB.kpi('Best rule', best, LB.usd(R[best].total_usd) + ' · Sharpe ' + R[best].sharpe.toFixed(2), R[best].total_usd >= 0 ? 'g' : 'r')}
      ${LB.kpi('Now vs VWAP', lbn(st.last_close, dec), `VWAP ${lbn(st.last_vwap, dec)} · ${st.last_close >= st.last_vwap ? 'above' : 'below'}`, st.last_close >= st.last_vwap ? 'g' : 'r')}
      ${LB.kpi('Distance', lbn((st.last_close - st.last_vwap) / (st.last_sd || 1), 2) + ' σ', 'in session std-devs', 'a')}
      ${LB.kpi('Sessions closed above VWAP', lbp(st.pct_close_above_vwap, 0), `${st.sessions} sessions`)}
      ${LB.kpi('Bars above VWAP', lbp(st.pct_bars_above_vwap, 0), 'share of all bars')}
      ${LB.kpi('Avg session range', lbn(st.avg_range_pts, dec), LB.usd(st.avg_range_usd))}
      ${LB.kpi('Revert after ±2σ', st.touch_after_2sd == null ? '—' : lbp(st.touch_after_2sd, 0), `${st.events_2sd} events touched VWAP again`, 'l')}
    </div>
    <div class="lb-grid">
      ${LB.cv('vwx-eq', 330, 'c8')}${LB.cv('vwx-sess', 330, 'c4')}
      ${LB.card('Results by rule', `<table class="lt"><tr><th>Rule</th><th>P&L $</th><th>Trades</th><th>Win days</th><th>Avg win</th><th>Avg loss</th><th>Profit factor</th><th>Sharpe</th><th>t-stat</th><th>Max DD $</th><th>Best day</th><th>Worst day</th></tr>${names.map(n => { const r = R[n]; return `<tr><td><b>${n}</b></td><td class="${LB.c(r.total_usd)}">${LB.usd(r.total_usd)}</td><td>${r.trades}</td><td>${lbp(r.win_rate, 0)}</td><td class="up">${LB.usd(r.avg_win)}</td><td class="down">${LB.usd(r.avg_loss)}</td><td>${r.profit_factor == null ? '—' : r.profit_factor.toFixed(2)}</td><td>${r.sharpe.toFixed(2)}</td><td class="${Math.abs(r.t_stat) >= 2 ? 'amber' : 'dim'}">${r.t_stat.toFixed(2)}</td><td class="down">${LB.usd(r.mdd_usd)}</td><td class="up">${LB.usd(r.best_usd)}</td><td class="down">${LB.usd(r.worst_usd)}</td></tr>`; }).join('')}</table>
        <p class="dim">Size: ${unit}. Cost per side ${d.market === 'forex' ? g('vwx-cost') : g('vwx-cost')} price units. Rules: <b>trend</b> long above the session VWAP, short below; <b>band fade</b> buy below VWAP−kσ, sell above +kσ, exit at VWAP; <b>opening range</b> break of the first ${g('vwx-or')} minutes confirmed by VWAP. Flat at the session end. |t| ≥ 2 = statistically meaningful.</p>`, 'c12')}
      ${LB.cv('vwx-ls', 300, 'c6')}${LB.cv('vwx-ps', 300, 'c6')}
      ${LB.cv('vwx-dd', 260, 'c4')}${LB.cv('vwx-dh', 260, 'c4')}${LB.cv('vwx-z', 260, 'c4')}
      ${LB.cv('vwx-cv', 260, 'c6')}${LB.cv('vwx-rg', 260, 'c6')}
    </div></div>`;
  const days = R[names[0]].days;
  const bh = ctx.buy_hold_usd.length === days.length ? ctx.buy_hold_usd : null;
  QT.lines($('#vwx-eq'), { x: days, series: [...names.map((n, i) => ({ name: n, data: R[n].pnl_usd, color: COLORS[i], width: 2 })), ...(bh ? [{ name: 'buy & hold (session closes)', data: bh, color: '#64748b', dash: [4, 3] }] : [])] },
    { zero: true, title: `${d.symbol} · cumulative P&L (${unit}) · ${d.from} → ${d.to}`, yfmt: v => '$' + fmt(v, 0) });
  const hs = R[best].hist; QT.hist($('#vwx-sess'), { edges: ctx.z_hist.edges, counts: ctx.z_hist.counts }, { title: 'Where price sits vs VWAP (σ units)', split: 0, xfmt: v => v.toFixed(1), markers: [{ v: 0, label: 'VWAP', color: '#f59e0b' }] });
  const sessChart = (id, s, title) => QT.lines($('#' + id), { x: s.t, series: [{ band: [s.dn2, s.up2], color: 'rgba(163,230,53,.07)' }, { band: [s.dn1, s.up1], color: 'rgba(163,230,53,.14)' }, { name: 'close', data: s.close, color: '#e5e7eb', width: 1.6 }, { name: 'VWAP', data: s.vwap, color: '#f59e0b', width: 2 }, { name: '+2σ', data: s.up2, color: '#ef4444', dash: [3, 3], width: 1 }, { name: '−2σ', data: s.dn2, color: '#22c55e', dash: [3, 3], width: 1 }] }, { title: `${title} · ${s.date}`, yfmt: v => fmt(v, dec), xlen: 5 });
  sessChart('vwx-ls', ls, 'Latest session with VWAP bands'); sessChart('vwx-ps', ps, 'Previous session');
  QT.lines($('#vwx-dd'), { x: days, series: names.map((n, i) => ({ name: n, data: R[n].dd_usd, color: COLORS[i], width: 1.4 })) }, { zero: true, title: 'Drawdown per rule ($)', yfmt: v => '$' + fmt(v, 0) });
  QT.hist($('#vwx-dh'), { edges: hs.edges, counts: hs.counts }, { title: `Daily P&L distribution · ${best}`, split: 0, xfmt: v => '$' + fmt(v, 0) });
  QT.bars($('#vwx-z'), { labels: names.map(n => n.replace('VWAP ', '').replace('Opening range + VWAP', 'OR + VWAP')), series: [{ name: 'avg daily $', data: names.map(n => R[n].avg_daily_usd), color: '#a3e635', colors: names.map(n => R[n].avg_daily_usd >= 0 ? '#22c55e' : '#ef4444') }] }, { title: 'Average P&L per session ($)', yfmt: v => '$' + fmt(v, 0) });
  QT.bars($('#vwx-cv'), { labels: ctx.days.map(x => x.slice(5)), series: [{ name: 'close vs VWAP %', data: ctx.close_vs_vwap, color: '#06b6d4', colors: ctx.close_vs_vwap.map(v => v >= 0 ? '#22c55e' : '#ef4444') }] }, { title: 'Where each session closed vs its VWAP (%)', yfmt: v => v.toFixed(2) + '%', rotate: true });
  QT.bars($('#vwx-rg'), { labels: ctx.days.map(x => x.slice(5)), series: [{ name: 'range', data: ctx.range_pts, color: '#f59e0b' }] }, { title: 'Session range (price units)', yfmt: v => fmt(v, dec), rotate: true });
  LB.busy(`${d.symbol} · ${d.market} · ${d.bars} bars`);
}
