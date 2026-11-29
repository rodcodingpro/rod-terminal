/* RESEARCH tabs: Sharpe & Sortino, Fama-French / CAPM, binomial lattice, option price & payoff, geometric Brownian motion, volatility risk. */
const bsFull = (S, K, T, r, s, call, q = 0) => {
  if (T <= 1e-9 || s <= 1e-9) { const f = call ? Math.max(S - K, 0) : Math.max(K - S, 0); return { price: f, d1: 0, d2: 0, delta: call ? (S > K ? 1 : 0) : (S < K ? -1 : 0), gamma: 0, vega: 0, theta: 0, rho: 0 }; }
  const sq = s * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + s * s / 2) * T) / sq, d2 = d1 - sq, eq = Math.exp(-q * T), er = Math.exp(-r * T);
  const price = call ? S * eq * ncdf(d1) - K * er * ncdf(d2) : K * er * ncdf(-d2) - S * eq * ncdf(-d1);
  const delta = call ? eq * ncdf(d1) : eq * (ncdf(d1) - 1), gamma = eq * npdf(d1) / (S * sq), vega = S * eq * npdf(d1) * Math.sqrt(T) / 100;
  const base = -(S * eq * npdf(d1) * s) / (2 * Math.sqrt(T)), theta = (call ? base - r * K * er * ncdf(d2) + q * S * eq * ncdf(d1) : base + r * K * er * ncdf(-d2) - q * S * eq * ncdf(-d1)) / 365;
  const rho = (call ? 1 : -1) * K * T * er * ncdf(call ? d2 : -d2) / 100;
  return { price, d1, d2, delta, gamma, vega, theta, rho };
};
const RS = { cache: {}, built: {} };
const rsDefault = () => ({ sym: S.sym.replace(/^\^/, ''), bench: 'SPY', period: '5y', rf: 5, win: 126, src: 'etf' });
RS.st = rsDefault(); RS.dirty = false;

function rsBar(pre, extra = '') {
  return `<div class="lb-bar">
    ${LB.f('Symbol', LB.inp(pre + '-sym', RS.st.sym, 110))}
    ${LB.f('Benchmark', LB.inp(pre + '-bm', RS.st.bench, 80))}
    ${LB.f('History', LB.sel(pre + '-p', [['2y', '2 years'], ['3y', '3 years'], ['5y', '5 years'], ['10y', '10 years']], RS.st.period))}
    ${LB.f('Risk-free r %', LB.inp(pre + '-rf', RS.st.rf, 60, 'type="number" step="0.25"'))}
    ${LB.f('Rolling window', LB.sel(pre + '-w', [[63, '3 months'], [126, '6 months'], [252, '1 year']], RS.st.win))}
    ${extra}<button class="lb-go" id="${pre}-run">RUN</button></div>`;
}
function rsWire(pre, run) {
  const go = () => { RS.st = { ...RS.st, sym: $(`#${pre}-sym`).value.trim().toUpperCase() || S.sym, bench: $(`#${pre}-bm`).value.trim().toUpperCase() || 'SPY', period: $(`#${pre}-p`).value, rf: +$(`#${pre}-rf`).value, win: +$(`#${pre}-w`).value }; if ($(`#${pre}-src`)) RS.st.src = $(`#${pre}-src`).value; run(); };
  $(`#${pre}-run`).onclick = go;
  [`${pre}-p`, `${pre}-w`, `${pre}-src`].forEach(id => { const e = $('#' + id); if (e) e.onchange = go; });
  [`${pre}-sym`, `${pre}-bm`, `${pre}-rf`].forEach(id => $('#' + id).addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  $(`#${pre}-sym`).oninput = () => { RS.dirty = true; };
  attachSearch($(`#${pre}-sym`), s => { $(`#${pre}-sym`).value = s; RS.dirty = true; go(); });
}
async function rsFetch() {
  const s = RS.st, key = JSON.stringify(s);
  if (RS.cache[key] && Date.now() - RS.cache[key].t < 120000) return RS.cache[key].d;
  const d = await api(`research?s=${encodeURIComponent(s.sym)}&bench=${encodeURIComponent(s.bench)}&period=${s.period}&rf=${s.rf}&window=${s.win}&src=${s.src}`);
  RS.cache[key] = { t: Date.now(), d }; return d;
}
function rsSync(pre) { if (!RS.dirty && S.sym.replace(/^\^/, '') !== RS.st.sym) { RS.st.sym = S.sym.replace(/^\^/, ''); } const e = $(`#${pre}-sym`); if (e && !RS.dirty) e.value = RS.st.sym; }
const sgn = v => v == null ? '' : v >= 0 ? '+' : '−';
const stars = p => p == null ? '' : p < .001 ? '***' : p < .01 ? '**' : p < .05 ? '*' : '';

// ====================================================================== SHARPE & SORTINO
async function sharpeTab() {
  const root = $('#sharpe-root');
  if (!RS.built.sharpe) { RS.built.sharpe = true; root.innerHTML = rsBar('shp') + '<div id="shp-out"><div class="lb-msg">Loading…</div></div>'; rsWire('shp', sharpeTab); }
  rsSync('shp'); const out = $('#shp-out'); LB.busy('loading prices…');
  let d; try { d = await rsFetch(); } catch (e) { LB.msg(out, 'No real data for ' + RS.st.sym + ' or ' + RS.st.bench + ' right now (' + e.message + ').', true); LB.busy(''); return; }
  const a = d.stock, b = d.bench, rf = d.rf, dts = LB.step(d.dates, 700), ix = d.dates.map((_, i) => i).filter(i => dts.includes(d.dates[i])), pick = arr => ix.map(i => arr[i]);
  const better = (x, y) => x == null || y == null ? '' : x >= y ? 'g' : 'r';
  out.innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi(`Sharpe · ${d.symbol}`, lbn(a.sharpe, 2), `SPY: ${lbn(b.sharpe, 2)}`, better(a.sharpe, b.sharpe))}
      ${LB.kpi(`Sortino · ${d.symbol}`, lbn(a.sortino, 2), `SPY: ${lbn(b.sortino, 2)}`, better(a.sortino, b.sortino))}
      ${LB.kpi('Annual return', lbp(a.ann_return, 1), `${d.bench_symbol}: ${lbp(b.ann_return, 1)}`, better(a.ann_return, b.ann_return))}
      ${LB.kpi('Annual volatility', lbp(a.ann_vol, 1), `${d.bench_symbol}: ${lbp(b.ann_vol, 1)}`, 'a')}
      ${LB.kpi('Max drawdown', lbp(a.max_dd, 1), `${d.bench_symbol}: ${lbp(b.max_dd, 1)}`, 'r')}
      ${LB.kpi('CAGR', lbp(a.cagr, 1), `${d.bench_symbol}: ${lbp(b.cagr, 1)}`)}
      ${LB.kpi('Total return', lbp(a.total_return, 0), `${d.bench_symbol}: ${lbp(b.total_return, 0)}`)}
      ${LB.kpi('Worst / best day', `${lbp(a.worst_day, 1)} / ${lbp(a.best_day, 1)}`, `95% 1-day VaR ${lbp(a.var95_1d, 2)}`)}
    </div>
    <div class="lb-grid">
      ${LB.cv('shp-eq', 300, 'c6')}${LB.cv('shp-rs', 300, 'c6')}
      ${LB.cv('shp-ro', 280, 'c6')}${LB.cv('shp-rv', 280, 'c6')}
      ${LB.cv('shp-h', 260, 'c4')}
      ${LB.card('Sharpe ratio vs Sortino ratio', `<span class="eq">Sharpe  = (E[r] − r<sub>f</sub>) / σ</span><span class="eq">Sortino = (E[r] − r<sub>f</sub>) / σ<sub>downside</sub></span>
        <p><b>Sharpe</b> divides the extra return over the risk-free rate (${(rf * 100).toFixed(2)}%) by <i>all</i> volatility, up and down. <b>Sortino</b> divides by the downside deviation only, so big up-moves are not punished. Annualised with √252.</p>
        <p>Here ${d.symbol} has Sharpe <b>${lbn(a.sharpe, 2)}</b> and Sortino <b>${lbn(a.sortino, 2)}</b>; the benchmark ${d.bench_symbol} has ${lbn(b.sharpe, 2)} and ${lbn(b.sortino, 2)}. ${a.sharpe != null && b.sharpe != null ? (a.sharpe >= b.sharpe ? `<span class="lb-tag">${d.symbol} paid more per unit of risk</span>` : `<span class="lb-tag r">${d.bench_symbol} paid more per unit of risk</span>`) : ''}</p>
        <p class="dim">A Sharpe above 1 is good, above 2 is excellent but rare. Sample ${d.n} days (${d.from} → ${d.to}). Past performance is not a forecast.</p>`, 'c8')}
    </div></div>`;
  const col = { a: '#a3e635', b: '#64748b' };
  QT.lines($('#shp-eq'), { x: pick(d.dates), series: [{ name: d.symbol, data: pick(d.eq), color: col.a, width: 2 }, { name: d.bench_symbol + ' (benchmark)', data: pick(d.eq_bench), color: col.b, width: 1.6 }] }, { title: 'Growth of $1', yfmt: v => v.toFixed(2), xlen: 7 });
  const R = d.rolling; QT.lines($('#shp-rs'), { x: pick(d.dates), series: [{ name: d.symbol, data: pick(R.sharpe), color: col.a, width: 2 }, { name: d.bench_symbol, data: pick(R.sharpe_bench), color: col.b, width: 1.5 }] }, { zero: true, title: `Rolling Sharpe ratio (${d.window}-day window)`, yfmt: v => v.toFixed(1), xlen: 7 });
  QT.lines($('#shp-ro'), { x: pick(d.dates), series: [{ name: d.symbol, data: pick(R.sortino), color: '#f59e0b', width: 2 }, { name: d.bench_symbol, data: pick(R.sortino_bench), color: col.b, width: 1.5 }] }, { zero: true, title: `Rolling Sortino ratio (${d.window}-day window)`, yfmt: v => v.toFixed(1), xlen: 7 });
  QT.lines($('#shp-rv'), { x: pick(d.dates), series: [{ name: d.symbol, data: pick(R.vol).map(v => v == null ? null : v * 100), color: '#ef4444', width: 2 }, { name: d.bench_symbol, data: pick(R.vol_bench).map(v => v == null ? null : v * 100), color: col.b, width: 1.5 }] }, { title: `Rolling annualised volatility (${d.window}-day)`, yfmt: v => v.toFixed(0) + '%', xlen: 7 });
  QT.hist($('#shp-h'), { edges: d.hist.edges, counts: d.hist.counts }, { title: `Daily returns · skew ${d.hist.skew.toFixed(2)} · kurtosis ${d.hist.kurt.toFixed(1)}`, split: 0, xfmt: v => (v * 100).toFixed(1) + '%', markers: [{ v: d.hist.mu, label: 'mean', color: '#f59e0b' }] });
  LB.busy(`${d.symbol} vs ${d.bench_symbol} · ${d.n} days`);
}

// ====================================================================== FAMA-FRENCH + CAPM
async function ffTab() {
  const root = $('#ff-root');
  if (!RS.built.ff) { RS.built.ff = true; root.innerHTML = rsBar('ffx', LB.f('Factors', LB.sel('ffx-src', [['etf', 'ETF proxies (works offline)'], ['french', 'Kenneth French library']], RS.st.src))) + '<div id="ffx-out"><div class="lb-msg">Loading…</div></div>'; rsWire('ffx', ffTab); }
  rsSync('ffx'); const out = $('#ffx-out'); LB.busy('running regressions…');
  let d; try { d = await rsFetch(); } catch (e) { LB.msg(out, 'No real data for ' + RS.st.sym + ' right now (' + e.message + ').', true); LB.busy(''); return; }
  const c = d.capm, f = d.ff3, nm = ['Alpha (annual)', 'MKT β (market)', 'SMB β (size)', 'HML β (value)'];
  const read = (lab, b, t, hi, lo) => `${lab}: <b>${b.toFixed(2)}</b> (t=${t.toFixed(1)}) ${Math.abs(t) < 2 ? '<span class="dim">not significant</span>' : b > hi ? hi : lo}`;
  const dts = LB.step(d.dates, 700), ix = d.dates.map((_, i) => i).filter(i => dts.includes(d.dates[i])), pick = arr => ix.map(i => arr[i]), R = d.rolling;
  const tilt = (b, t, pos, neg) => Math.abs(t) < 2 ? 'no clear tilt' : b > 0 ? pos : neg;
  out.innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi('CAPM beta', lbn(c.beta, 2), c.beta > 1.1 ? 'moves MORE than the market' : c.beta < .9 ? 'moves LESS than the market' : 'moves with the market', 'l')}
      ${LB.kpi('CAPM alpha (annual)', sgn(c.alpha_ann) + lbp(Math.abs(c.alpha_ann), 1), `t = ${c.t[0].toFixed(1)} ${stars(c.p[0])}`, c.alpha_ann >= 0 ? 'g' : 'r')}
      ${LB.kpi('CAPM R²', lbp(c.r2, 0), 'share of moves explained by the market')}
      ${LB.kpi('FF3 alpha (annual)', sgn(f.alpha_ann) + lbp(Math.abs(f.alpha_ann), 1), `t = ${f.t[0].toFixed(1)} ${stars(f.p[0])}`, f.alpha_ann >= 0 ? 'g' : 'r')}
      ${LB.kpi('β size (SMB)', lbn(f.coef[2], 2), tilt(f.coef[2], f.t[2], 'small-cap tilt', 'large-cap tilt'), 'a')}
      ${LB.kpi('β value (HML)', lbn(f.coef[3], 2), tilt(f.coef[3], f.t[3], 'value tilt', 'growth tilt'), 'a')}
      ${LB.kpi('FF3 R²', lbp(f.r2, 0), `adj. ${lbp(f.adj_r2, 0)} · ${d.n} days`)}
      ${LB.kpi('Residual risk', lbp(f.resid_vol * Math.sqrt(252), 1), 'annual vol not explained by factors')}
    </div>
    <div class="lb-grid">
      ${LB.card('CAPM regression', `<span class="eq">R<sub>i</sub> − R<sub>f</sub> = α + β (R<sub>m</sub> − R<sub>f</sub>) + ε</span><table class="lt"><tr><th></th><th>Estimate</th><th>Std err</th><th>t-stat</th><th>p-value</th></tr>
        <tr><td>Alpha (annual)</td><td class="${LB.c(c.alpha_ann)}">${lbp(c.alpha_ann, 2)}</td><td>${lbp(c.se[0] * 252, 2)}</td><td>${c.t[0].toFixed(2)}</td><td>${c.p[0].toFixed(3)} ${stars(c.p[0])}</td></tr>
        <tr><td>Beta (market)</td><td><b>${c.beta.toFixed(3)}</b></td><td>${c.se[1].toFixed(3)}</td><td>${c.t[1].toFixed(2)}</td><td>${c.p[1].toFixed(3)} ${stars(c.p[1])}</td></tr></table>
        <p class="dim">R² ${lbp(c.r2, 1)} · ${c.n} daily observations · * p&lt;0.05 ** p&lt;0.01 *** p&lt;0.001</p>`, 'c6')}
      ${LB.card('Fama-French 3-factor regression', `<span class="eq">R<sub>i</sub> − R<sub>f</sub> = α + β<sub>m</sub>MKT + β<sub>s</sub>SMB + β<sub>h</sub>HML + ε</span><table class="lt"><tr><th></th><th>Estimate</th><th>Std err</th><th>t-stat</th><th>p-value</th></tr>
        ${nm.map((n, i) => `<tr><td>${n}</td><td class="${i === 0 ? LB.c(f.alpha_ann) : ''}"><b>${i === 0 ? lbp(f.alpha_ann, 2) : f.coef[i].toFixed(3)}</b></td><td>${i === 0 ? lbp(f.se[0] * 252, 2) : f.se[i].toFixed(3)}</td><td>${f.t[i].toFixed(2)}</td><td>${f.p[i].toFixed(3)} ${stars(f.p[i])}</td></tr>`).join('')}</table>
        <p class="dim">Factors: ${d.factor_src}. Window ${d.from} → ${d.to}.</p>`, 'c6')}
      ${LB.cv('ffx-ld', 280, 'c4')}${LB.cv('ffx-ct', 280, 'c4')}${LB.cv('ffx-cb', 280, 'c4')}
      ${LB.cv('ffx-rb', 300, 'c6')}${LB.cv('ffx-ra', 300, 'c6')}
      ${LB.card('How to read it', `<p>${read('Market β', f.coef[1], f.t[1], 'aggressive: amplifies market moves.', 'defensive: dampens market moves.')} · ${read('Size β (SMB)', f.coef[2], f.t[2], 'behaves like small caps.', 'behaves like large caps.')} · ${read('Value β (HML)', f.coef[3], f.t[3], 'behaves like value stocks.', 'behaves like growth stocks.')}.</p>
        <p><b>Alpha</b> is the return left after paying for the factor exposures: ${Math.abs(f.t[0]) < 2 ? `${lbp(f.alpha_ann, 1)} a year, but <b>not statistically different from zero</b> (t = ${f.t[0].toFixed(1)}), so the factors explain the performance` : `<b>${lbp(f.alpha_ann, 1)}</b> a year with t = ${f.t[0].toFixed(1)}: ${f.alpha_ann > 0 ? 'positive, unexplained by these factors' : 'negative, it underperformed what its exposures predict'}`}.</p>
        <p class="dim">${d.factor_src.startsWith('ETF') ? 'The ETF proxies are: MKT−RF = SPY − r, SMB = IWM − IWB (small minus big), HML = IWD − IWF (value minus growth). They approximate the official factors; choose “Kenneth French library” to use the official daily data when the app can reach the internet.' : 'Official Kenneth R. French daily factors.'} Betas are estimates with error: look at the t-stats.</p>`, 'c12')}
    </div></div>`;
  QT.bars($('#ffx-ld'), { labels: ['MKT', 'SMB', 'HML'], series: [{ name: 'FF3 loading β', data: [f.coef[1], f.coef[2], f.coef[3]], color: '#a3e635', colors: [f.coef[1], f.coef[2], f.coef[3]].map(v => v >= 0 ? '#22c55e' : '#ef4444') }] }, { title: 'Factor loadings (β)', yfmt: v => v.toFixed(2) });
  QT.bars($('#ffx-ct'), { labels: ['Alpha', 'MKT', 'SMB', 'HML'], series: [{ name: 'contribution', data: [d.contrib.alpha * 100, d.contrib.MKT * 100, d.contrib.SMB * 100, d.contrib.HML * 100], color: '#f59e0b', colors: [d.contrib.alpha, d.contrib.MKT, d.contrib.SMB, d.contrib.HML].map(v => v >= 0 ? '#22c55e' : '#ef4444') }] }, { title: 'Annual excess return explained (loading × premium, %)', yfmt: v => v.toFixed(1) + '%' });
  QT.bars($('#ffx-cb'), { labels: ['CAPM β', 'FF3 MKT β'], series: [{ name: 'beta', data: [c.beta, f.coef[1]], color: '#06b6d4' }] }, { title: 'Market beta: CAPM vs 3-factor', yfmt: v => v.toFixed(2), hlines: [{ v: 1, color: '#64748b', label: 'market = 1' }] });
  QT.lines($('#ffx-rb'), { x: pick(d.dates), series: [{ name: 'MKT β', data: pick(R.mkt), color: '#a3e635', width: 2 }, { name: 'SMB β', data: pick(R.smb), color: '#f59e0b', width: 1.6 }, { name: 'HML β', data: pick(R.hml), color: '#06b6d4', width: 1.6 }, { name: 'CAPM β', data: pick(R.beta_capm), color: '#94a3b8', width: 1.2, dash: [4, 3] }] }, { zero: true, title: `Rolling Fama-French factor betas (${d.window}-day window)`, yfmt: v => v.toFixed(2), xlen: 7 });
  QT.lines($('#ffx-ra'), { x: pick(d.dates), series: [{ name: 'FF3 alpha (annual %)', data: pick(R.alpha_ff).map(v => v == null ? null : v * 100), color: '#a3e635', width: 2 }, { name: 'CAPM alpha (annual %)', data: pick(R.alpha_capm).map(v => v == null ? null : v * 100), color: '#94a3b8', width: 1.3 }] }, { zero: true, title: 'Rolling alpha (annualised)', yfmt: v => v.toFixed(0) + '%', xlen: 7 });
  LB.busy(`${d.symbol} · ${d.factor_src}`);
}

// ====================================================================== BINOMIAL LATTICE
const LAT = { built: false, v: { S: 100, K: 100, T: 1, r: 5, s: 25, N: 6, kind: 'call', style: 'european', q: 0 } };
function crr(S, K, T, r, s, N, call, amer, q = 0) {
  const dt = T / N, u = Math.exp(s * Math.sqrt(dt)), d = 1 / u, disc = Math.exp(-r * dt), p = (Math.exp((r - q) * dt) - d) / (u - d);
  const px = [], val = [];
  for (let i = 0; i <= N; i++) { px.push([]); for (let j = 0; j <= i; j++) px[i].push(S * Math.pow(u, j) * Math.pow(d, i - j)); }
  for (let i = 0; i <= N; i++) val.push(new Array(i + 1));
  for (let j = 0; j <= N; j++) val[N][j] = call ? Math.max(px[N][j] - K, 0) : Math.max(K - px[N][j], 0);
  for (let i = N - 1; i >= 0; i--) for (let j = 0; j <= i; j++) { let v = disc * (p * val[i + 1][j + 1] + (1 - p) * val[i + 1][j]); if (amer) v = Math.max(v, call ? px[i][j] - K : K - px[i][j]); val[i][j] = v; }
  return { u, d, p, dt, px, val };
}
function latBuild() {
  LAT.built = true; const v = LAT.v;
  $('#lat-root').innerHTML = `<div class="lb-bar">
    ${LB.f('Stock S', LB.inp('lt-S', v.S, 70))}${LB.f('Strike K', LB.inp('lt-K', v.K, 70))}${LB.f('Years T', LB.inp('lt-T', v.T, 60, 'step="0.05"'))}
    ${LB.f('Rate r %', LB.inp('lt-r', v.r, 55))}${LB.f('Volatility σ %', LB.inp('lt-s', v.s, 60))}${LB.f('Dividend q %', LB.inp('lt-q', v.q, 55))}
    ${LB.f('Steps N <em id="lt-Nv"></em>', '<input type="range" id="lt-N" min="1" max="300" step="1">')}
    ${LB.f('Type', LB.sel('lt-k', ['call', 'put'], v.kind))}${LB.f('Exercise', LB.sel('lt-st', [['european', 'European'], ['american', 'American']], v.style))}
    <button class="lb-ghost" id="lt-sync">use chart symbol</button></div><div id="lt-out"></div>`;
  $('#lt-N').value = v.N;
  ['lt-S', 'lt-K', 'lt-T', 'lt-r', 'lt-s', 'lt-q'].forEach(id => $('#' + id).oninput = latTab);
  ['lt-k', 'lt-st'].forEach(id => $('#' + id).onchange = latTab); $('#lt-N').oninput = latTab;
  $('#lt-sync').onclick = () => { const q = S.quotes[S.sym]; if (q && q.last) { const sp = q.last, step = sp > 5000 ? 100 : sp > 500 ? 5 : sp > 100 ? 1 : .5; $('#lt-S').value = sp.toFixed(2); $('#lt-K').value = (Math.round(sp / step) * step).toFixed(2); latTab(); } };
}
function latTab() {
  if (!LAT.built) latBuild();
  const g = id => +$('#' + id).value, S0 = g('lt-S'), K = g('lt-K'), T = g('lt-T'), r = g('lt-r') / 100, s = g('lt-s') / 100, q = g('lt-q') / 100, N = Math.round(g('lt-N')), call = $('#lt-k').value === 'call', am = $('#lt-st').value === 'american';
  LAT.v = { S: S0, K, T, r: r * 100, s: s * 100, N, kind: call ? 'call' : 'put', style: am ? 'american' : 'european', q: q * 100 }; $('#lt-Nv').textContent = N;
  if (!(S0 > 0 && K > 0 && T > 0 && s > 0)) { LB.msg($('#lt-out'), 'Enter positive S, K, T and σ.', true); return; }
  const t = crr(S0, K, T, r, s, N, call, am, q), bs = bsFull(S0, K, T, r, s, call, q), price = t.val[0][0];
  const delta = (t.val[1][1] - t.val[1][0]) / (t.px[1][1] - t.px[1][0]), B = (t.val[1][1] - delta * t.px[1][1]) / Math.exp(r * t.dt);
  const arb = t.p < 0 || t.p > 1;
  const conv = []; const Ns = []; for (let n = 1; n <= 200; n += n < 40 ? 1 : 4) { Ns.push(n); conv.push(crr(S0, K, T, r, s, n, call, am, q).val[0][0]); }
  $('#lt-out').innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi('Lattice price', lbn(price, 4), `${N} steps · ${am ? 'American' : 'European'}`, 'l')}
      ${LB.kpi('Black-Scholes (limit)', lbn(bs.price, 4), 'European, N → ∞', 'a')}
      ${LB.kpi('Difference', sgn(price - bs.price) + Math.abs(price - bs.price).toFixed(4), am ? 'American ≥ European' : 'shrinks as N grows')}
      ${LB.kpi('Up factor u', t.u.toFixed(4), 'u = e^(σ√Δt)')}
      ${LB.kpi('Down factor d', t.d.toFixed(4), 'd = 1/u (recombining)')}
      ${LB.kpi('Risk-neutral p', t.p.toFixed(4), arb ? 'outside 0–1: arbitrage, raise N' : 'p = (e^((r−q)Δt) − d)/(u − d)', arb ? 'r' : '')}
      ${LB.kpi('Hedge ratio Δ', lbn(delta, 4), `shares per option · bond ${lbn(B, 2)}`, 'g')}
      ${LB.kpi('Δt', t.dt.toFixed(4) + ' y', `${(t.dt * 365).toFixed(1)} days per step`)}
    </div>
    <div class="lb-grid">
      ${LB.cv('lt-tree', 420, 'c8')}${LB.cv('lt-conv', 420, 'c4')}
      ${LB.card('How the recombining binomial lattice works', `<p>Each step the stock either goes <b>up</b> by u or <b>down</b> by d = 1/u. Because an up-then-down equals a down-then-up, the tree <b>recombines</b>: after n steps there are only n + 1 prices, not 2<sup>n</sup>.</p>
        <span class="eq">S<sub>i,j</sub> = S · u<sup>j</sup> · d<sup>i−j</sup></span><span class="eq">V<sub>i,j</sub> = e<sup>−rΔt</sup> [ p V<sub>i+1,j+1</sub> + (1−p) V<sub>i+1,j</sub> ]</span>
        <p>Work backwards from the payoff at expiry (${call ? 'max(S − K, 0)' : 'max(K − S, 0)'}). The price is today's value at the root. The replicating portfolio holds <b>Δ = ${lbn(delta, 3)}</b> shares and a bond of ${lbn(B, 2)}: it has no arbitrage, so the option must cost ${lbn(price, 4)}.${am ? ' American: at each node take the larger of continuation and early exercise.' : ''}</p>`, 'c12')}
    </div></div>`;
  latDraw($('#lt-tree'), t, N, K, call, am);
  QT.lines($('#lt-conv'), { x: Ns.map(String), series: [{ name: 'lattice price', data: conv, color: '#a3e635', width: 1.8 }, { name: 'Black-Scholes', data: Ns.map(() => bs.price), color: '#f59e0b', dash: [5, 3] }] }, { title: 'Convergence as steps N grow', yfmt: v => v.toFixed(2) });
}
function latDraw(cv, t, N, K, call, am) {
  const show = Math.min(N, 7);
  const draw = m => {
    const { ctx, w, h } = QT.setup(cv), L = 52, R = 52, T0 = 40, B = 20, pw = w - L - R, ph = h - T0 - B;
    ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = 'bold 12px "JetBrains Mono",Consolas,monospace'; ctx.fillText(`Recombining binomial lattice${N > show ? ` (first ${show} of ${N} steps)` : ''}`, 10, 12); ctx.font = QT.FONT;
    const X = i => L + i / show * pw, Y = (i, j) => T0 + ph / 2 - (j - i / 2) / Math.max(show / 2, 1) * (ph / 2 - 20);
    ctx.strokeStyle = '#1d232b'; ctx.lineWidth = 1;
    for (let i = 0; i < show; i++) for (let j = 0; j <= i; j++) { ctx.beginPath(); ctx.moveTo(X(i), Y(i, j)); ctx.lineTo(X(i + 1), Y(i + 1, j + 1)); ctx.moveTo(X(i), Y(i, j)); ctx.lineTo(X(i + 1), Y(i + 1, j)); ctx.stroke(); }
    const bw = Math.min(86, pw / show - 12), bh = 34; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= show; i++) for (let j = 0; j <= i; j++) {
      const x = X(i), y = Y(i, j), ex = i === N, v = t.val[i][j], itm = ex ? v > 0 : (call ? t.px[i][j] > K : t.px[i][j] < K), early = am && !ex && v > 0 && Math.abs(v - (call ? t.px[i][j] - K : K - t.px[i][j])) < 1e-9;
      ctx.fillStyle = i === 0 ? 'rgba(250,204,21,.18)' : early ? 'rgba(239,68,68,.2)' : itm ? 'rgba(163,230,53,.14)' : '#090c10'; ctx.strokeStyle = i === 0 ? '#facc15' : early ? '#ef4444' : itm ? '#a3e635' : '#2b333d';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 7) : ctx.rect(x - bw / 2, y - bh / 2, bw, bh); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#cfe0ea'; ctx.fillText('S ' + fmt(t.px[i][j], 2), x, y - 7); ctx.fillStyle = itm ? '#d9f99d' : '#9fb3c2'; ctx.font = 'bold 11px "JetBrains Mono",Consolas,monospace'; ctx.fillText((call ? 'C ' : 'P ') + fmt(v, 2), x, y + 8); ctx.font = QT.FONT;
    }
    ctx.textBaseline = 'middle'; ctx.fillStyle = QT.C.axis; ctx.textAlign = 'center'; for (let i = 0; i <= show; i++) ctx.fillText(i === 0 ? 'now' : `t=${(i * t.dt).toFixed(2)}y`, X(i), h - 8);
    ctx.textAlign = 'left'; ctx.fillStyle = '#a3e635'; ctx.fillText('■ in the money', w - 330, 12); ctx.fillStyle = '#facc15'; ctx.fillText('■ today', w - 215, 12); if (am) { ctx.fillStyle = '#ef4444'; ctx.fillText('■ exercise early', w - 150, 12); }
  };
  QT.attachHover(cv, draw); QT.attachTools(cv); draw(null);
}

// ====================================================================== OPTION PRICE, PAYOFF, BREAK-EVEN
const PAYX = { built: false, v: { S: null, K: null, T: 0.25, r: 5, s: 25, kind: 'call', mkt: '' } };
function payBuild() {
  PAYX.built = true; const v = PAYX.v, q = S.quotes[S.sym] || {}, sp = q.last || 100, step = sp > 5000 ? 100 : sp > 500 ? 5 : sp > 100 ? 1 : .5;
  if (!v.S) { v.S = +sp.toFixed(2); v.K = +(Math.round(sp / step) * step).toFixed(2); }
  $('#pay-root').innerHTML = `<div class="lb-bar">
    ${LB.f('Stock S', LB.inp('py-S', v.S, 80))}${LB.f('Strike K', LB.inp('py-K', v.K, 80))}${LB.f('Years T <em id="py-Tv"></em>', '<input type="range" id="py-T" min="0.01" max="3" step="0.01">')}
    ${LB.f('Rate r %', LB.inp('py-r', v.r, 55))}${LB.f('Volatility σ % <em id="py-sv"></em>', '<input type="range" id="py-s" min="1" max="150" step="0.5">')}
    ${LB.f('Type', LB.sel('py-k', ['call', 'put'], v.kind))}${LB.f('Market price (optional)', LB.inp('py-m', v.mkt, 90, 'placeholder="to compare"'))}
    <button class="lb-ghost" id="py-sync">use chart symbol</button></div><div id="py-out"></div>`;
  $('#py-T').value = v.T; $('#py-s').value = v.s;
  ['py-S', 'py-K', 'py-r', 'py-m'].forEach(id => $('#' + id).oninput = payTab); ['py-T', 'py-s'].forEach(id => $('#' + id).oninput = payTab); $('#py-k').onchange = payTab;
  $('#py-sync').onclick = () => { const q = S.quotes[S.sym]; if (!q || !q.last) return; const sp = q.last, step = sp > 5000 ? 100 : sp > 500 ? 5 : sp > 100 ? 1 : .5; $('#py-S').value = sp.toFixed(2); $('#py-K').value = (Math.round(sp / step) * step).toFixed(2); const vv = S.quotes[S.sym.startsWith('NQ') || S.sym === 'QQQ' ? '^VXN' : '^VIX']; if (vv) $('#py-s').value = vv.last.toFixed(1); payTab(); };
}
function payTab() {
  if (!PAYX.built) payBuild();
  const g = id => +$('#' + id).value, S0 = g('py-S'), K = g('py-K'), T = g('py-T'), r = g('py-r') / 100, sg = g('py-s') / 100, call = $('#py-k').value === 'call', mkt = parseFloat($('#py-m').value);
  PAYX.v = { S: S0, K, T, r: r * 100, s: sg * 100, kind: call ? 'call' : 'put', mkt: $('#py-m').value }; $('#py-Tv').textContent = T.toFixed(2) + ' y'; $('#py-sv').textContent = (sg * 100).toFixed(1) + '%';
  if (!(S0 > 0 && K > 0)) return;
  const b = bsFull(S0, K, T, r, sg, call), cb = bsFull(S0, K, T, r, sg, true), pb = bsFull(S0, K, T, r, sg, false), prem = b.price, be = call ? K + prem : K - prem;
  const parity = cb.price - pb.price, rhs = S0 - K * Math.exp(-r * T), lower = call ? Math.max(S0 - K * Math.exp(-r * T), 0) : Math.max(K * Math.exp(-r * T) - S0, 0);
  const lo = S0 * .5, hi = S0 * 1.5, xs = Array.from({ length: 121 }, (_, i) => lo + (hi - lo) * i / 120);
  const payoff = xs.map(x => call ? Math.max(x - K, 0) : Math.max(K - x, 0)), now = xs.map(x => bsFull(x, K, T, r, sg, call).price), pnl = payoff.map(v => v - prem);
  const vs = Array.from({ length: 60 }, (_, i) => .01 + i * 1.5 / 59), vsP = vs.map(v => bsFull(S0, K, T, r, v, call).price);
  const ts = Array.from({ length: 60 }, (_, i) => .005 + i * 3 / 59), tsP = ts.map(v => bsFull(S0, K, v, r, sg, call).price);
  let cmp = '';
  if (isFinite(mkt) && mkt > 0) { const diff = mkt - prem; cmp = LB.kpi('Market vs model', sgn(diff) + Math.abs(diff).toFixed(3), diff > 0 ? 'market is ABOVE the no-arbitrage price (rich)' : 'market is BELOW the model (cheap)', Math.abs(diff) / prem > .1 ? 'a' : 'g'); }
  $('#py-out').innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi(`Theoretical price C = f(S,K,T,r,σ)`.replace('C', call ? 'C' : 'P'), lbn(prem, 4), 'Black-Scholes, no-arbitrage', 'l')}
      ${LB.kpi('Break-even at expiry', lbn(be, 2), `${call ? 'K + premium' : 'K − premium'} · needs ${sgn(be - S0)}${Math.abs((be / S0 - 1) * 100).toFixed(1)}% from S`, 'a')}
      ${LB.kpi(`Payoff ${call ? 'max(S<sub>T</sub> − K, 0)' : 'max(K − S<sub>T</sub>, 0)'}`, lbn(call ? Math.max(S0 - K, 0) : Math.max(K - S0, 0), 2), 'if expired right now')}
      ${LB.kpi('Intrinsic / time value', `${lbn(call ? Math.max(S0 - K, 0) : Math.max(K - S0, 0), 2)} / ${lbn(prem - (call ? Math.max(S0 - K, 0) : Math.max(K - S0, 0)), 2)}`, 'what you pay for time')}
      ${LB.kpi('Max loss / max profit', `${lbn(prem, 2)} / ${call ? '∞' : lbn(K - prem, 2)}`, 'long ' + (call ? 'call' : 'put'), 'r')}
      ${LB.kpi('Δ delta', lbn(b.delta, 3), `Γ ${b.gamma.toFixed(5)}`)}
      ${LB.kpi('Vega (1 vol pt)', lbn(b.vega, 3), `Θ/day ${lbn(b.theta, 3)} · ρ ${lbn(b.rho, 3)}`)}
      ${LB.kpi('P(finish in the money)', lbp(ncdf(call ? b.d2 : -b.d2), 1), 'risk-neutral N(d2)')}
      ${cmp}
    </div>
    <div class="lb-grid">
      ${LB.cv('py-pay', 360, 'c8')}${LB.cv('py-vol', 360, 'c4')}
      ${LB.cv('py-tm', 260, 'c4')}
      ${LB.card('Theoretical no-arbitrage price', `<span class="eq">${call ? 'C' : 'P'} = ${call ? 'S·N(d₁) − K·e<sup>−rT</sup>·N(d₂)' : 'K·e<sup>−rT</sup>·N(−d₂) − S·N(−d₁)'}</span>
        <span class="eq">d₁ = [ln(S/K) + (r + σ²/2)T] / (σ√T) = ${b.d1.toFixed(4)}   d₂ = d₁ − σ√T = ${b.d2.toFixed(4)}</span>
        <p>The price depends only on <b>S, K, T, r, σ</b>. No arbitrage means you can replicate the option with shares and a bond; if the market price differs from this value, buying the cheap one and selling the expensive one locks in a risk-free profit.</p>
        <table class="lt"><tr><th>Check</th><th>Value</th><th></th></tr>
        <tr><td>Put-call parity  C − P</td><td>${lbn(parity, 4)}</td><td class="dim">= S − K e^(−rT) = ${lbn(rhs, 4)}</td></tr>
        <tr><td>Lower bound for this ${call ? 'call' : 'put'}</td><td>${lbn(lower, 4)}</td><td class="${prem >= lower - 1e-9 ? 'up' : 'down'}">${prem >= lower - 1e-9 ? 'price ≥ bound ✓' : 'violated'}</td></tr>
        <tr><td>Call / Put price</td><td>${lbn(cb.price, 3)} / ${lbn(pb.price, 3)}</td><td></td></tr></table>`, 'c8')}
    </div></div>`;
  QT.lines($('#py-pay'), { x: xs.map(v => fmt(v, 0)), series: [{ name: 'payoff at expiry ' + (call ? 'max(S−K,0)' : 'max(K−S,0)'), data: payoff, color: '#f59e0b', width: 2, dash: [5, 3] }, { name: `value today (T=${T.toFixed(2)}y)`, data: now, color: '#06b6d4', width: 2 }, { name: 'profit/loss at expiry (after premium)', data: pnl, color: '#a3e635', width: 2.4, fill: 'rgba(163,230,53,.08)' }] }, { zero: true, title: `Long ${call ? 'call' : 'put'} · K=${K} · break-even ${fmt(be, 2)} · premium ${fmt(prem, 2)}`, yfmt: v => fmt(v, 1), xlen: 6 });
  QT.lines($('#py-vol'), { x: vs.map(v => (v * 100).toFixed(0) + '%'), series: [{ name: 'price vs volatility σ', data: vsP, color: '#ef4444', width: 2 }] }, { title: 'Price rises with volatility', yfmt: v => fmt(v, 1) });
  QT.lines($('#py-tm'), { x: ts.map(v => v.toFixed(2) + 'y'), series: [{ name: 'price vs time to expiry T', data: tsP, color: '#a855f7', width: 2 }] }, { title: 'Price vs time to expiry', yfmt: v => fmt(v, 1) });
}

// ====================================================================== GEOMETRIC BROWNIAN MOTION
const GBMX = { built: false, v: { S: 100, mu: 10, s: 25, T: 1, paths: 100, steps: 252, seed: 42 } };
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gbmBuild() {
  GBMX.built = true; const v = GBMX.v;
  $('#gbm-root').innerHTML = `<div class="lb-bar">
    ${LB.f('Start price S₀', LB.inp('gb-S', v.S, 80))}${LB.f('Drift μ %/yr <em id="gb-mv"></em>', '<input type="range" id="gb-mu" min="-50" max="80" step="1">')}
    ${LB.f('Volatility σ %/yr <em id="gb-sv"></em>', '<input type="range" id="gb-s" min="1" max="150" step="1">')}${LB.f('Years T', LB.inp('gb-T', v.T, 55, 'step="0.25"'))}
    ${LB.f('Steps / year', LB.sel('gb-st', [[12, 'monthly'], [52, 'weekly'], [252, 'daily'], [1008, '6-hourly']], v.steps))}${LB.f('Paths', LB.sel('gb-n', [20, 100, 300, 1000], v.paths))}${LB.f('Seed', LB.inp('gb-seed', v.seed, 55))}
    <button class="lb-ghost" id="gb-cal">Calibrate from ${S.sym}</button><button class="lb-ghost" id="gb-rnd">🎲 new draw</button><button class="lb-go" id="gb-run">SIMULATE</button></div><div id="gb-out"></div>`;
  $('#gb-mu').value = v.mu; $('#gb-s').value = v.s;
  $('#gb-run').onclick = gbmTab; ['gb-mu', 'gb-s'].forEach(id => $('#' + id).oninput = gbmTab); ['gb-S', 'gb-T', 'gb-seed'].forEach(id => $('#' + id).addEventListener('change', gbmTab)); ['gb-st', 'gb-n'].forEach(id => $('#' + id).onchange = gbmTab);
  $('#gb-rnd').onclick = () => { $('#gb-seed').value = Math.floor(Math.random() * 99999); gbmTab(); };
  $('#gb-cal').onclick = async () => { try { const d = await api(`bars?s=${encodeURIComponent(S.sym)}&interval=1d&period=5y`), c = d.c.filter(v => v > 0), r = c.slice(1).map((v, i) => Math.log(v / c[i])), m = r.reduce((a, b) => a + b, 0) / r.length, sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
    $('#gb-S').value = c.at(-1).toFixed(2); $('#gb-mu').value = Math.max(-50, Math.min(80, Math.round((m + sd * sd / 2) * 252 * 100))); $('#gb-s').value = Math.max(1, Math.min(150, Math.round(sd * Math.sqrt(252) * 100))); gbmTab(); UI.toast(`Calibrated to ${S.sym}: μ and σ from 5 years of daily returns`, 'ok'); } catch (e) { UI.toast('No real data to calibrate right now', 'err'); } };
}
function gbmTab() {
  if (!GBMX.built) gbmBuild();
  const g = id => +$('#' + id).value, S0 = g('gb-S'), mu = g('gb-mu') / 100, sg = g('gb-s') / 100, T = Math.max(.05, g('gb-T')), spy = g('gb-st'), np_ = g('gb-n'), seed = g('gb-seed');
  GBMX.v = { S: S0, mu: mu * 100, s: sg * 100, T, paths: np_, steps: spy, seed }; $('#gb-mv').textContent = (mu * 100).toFixed(0) + '%'; $('#gb-sv').textContent = (sg * 100).toFixed(0) + '%';
  if (!(S0 > 0)) return;
  const n = Math.max(2, Math.round(T * spy)), dt = T / n, rnd = mulberry(seed), gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const paths = [], rets = []; let sumR = 0, cntR = 0, sumR2 = 0;
  for (let p = 0; p < np_; p++) { const a = [S0]; for (let i = 0; i < n; i++) { const xi = gauss(), ret = mu * dt + sg * xi * Math.sqrt(dt); a.push(a[i] * Math.exp((mu - sg * sg / 2) * dt + sg * Math.sqrt(dt) * xi)); if (p < 40) { rets.push(ret); sumR += ret; sumR2 += ret * ret; cntR++; } } paths.push(a); }
  const fin = paths.map(a => a.at(-1)), mean = fin.reduce((a, b) => a + b, 0) / fin.length, sorted = [...fin].sort((a, b) => a - b), q = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const mR = sumR / cntR, sdR = Math.sqrt(sumR2 / cntR - mR * mR), th = { mean: S0 * Math.exp(mu * T), med: S0 * Math.exp((mu - sg * sg / 2) * T), sdlog: sg * Math.sqrt(T) };
  const bins = 36, lo = sorted[0], hi = sorted.at(-1), cnt = new Array(bins).fill(0); fin.forEach(v => cnt[Math.min(bins - 1, Math.floor((v - lo) / (hi - lo) * bins))]++);
  const ed = Array.from({ length: bins + 1 }, (_, i) => lo + (hi - lo) * i / bins);
  const rlo = Math.min(...rets), rhi = Math.max(...rets), rb = 30, rc = new Array(rb).fill(0); rets.forEach(v => rc[Math.min(rb - 1, Math.floor((v - rlo) / (rhi - rlo) * rb))]++);
  const re = Array.from({ length: rb + 1 }, (_, i) => rlo + (rhi - rlo) * i / rb);
  const showP = paths.slice(0, Math.min(60, np_)), xs = Array.from({ length: n + 1 }, (_, i) => (i * dt).toFixed(2) + 'y'), thin = LB.step(xs, 600), ti = xs.map((_, i) => i).filter(i => thin.includes(xs[i]));
  $('#gb-out').innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi('Mean of S<sub>T</sub> (simulated)', lbn(mean, 2), `theory S₀e^(μT) = ${lbn(th.mean, 2)}`, 'l')}
      ${LB.kpi('Median of S<sub>T</sub>', lbn(q(.5), 2), `theory S₀e^((μ−σ²/2)T) = ${lbn(th.med, 2)}`)}
      ${LB.kpi('5% – 95% range', `${lbn(q(.05), 0)} – ${lbn(q(.95), 0)}`, 'where the price ends', 'a')}
      ${LB.kpi('P(S<sub>T</sub> &lt; S₀)', lbp(fin.filter(v => v < S0).length / fin.length, 0), 'chance of a loss', 'r')}
      ${LB.kpi('Step return mean', lbp(mR, 3), `theory μ·dt = ${lbp(mu * dt, 3)}`)}
      ${LB.kpi('Step return st.dev.', lbp(sdR, 3), `theory σ√dt = ${lbp(sg * Math.sqrt(dt), 3)}`)}
      ${LB.kpi('dt', dt.toFixed(5) + ' y', `${n} steps · ${np_} paths`)}
      ${LB.kpi('Price can never be negative', 'S>0', 'log-normal: e^(...) &gt; 0', 'g')}
    </div>
    <div class="lb-grid">
      ${LB.cv('gb-p', 380, 'c8')}${LB.cv('gb-h', 380, 'c4')}
      ${LB.cv('gb-r', 260, 'c4')}
      ${LB.card('Geometric Brownian motion', `<span class="eq">dS / S  =  μ dt + σ dW      ⇒      % return = μ·dt + σ·ξ·√dt</span>
        <span class="eq">S(t+dt) = S(t) · exp[ (μ − σ²/2)·dt + σ·√dt·ξ ]      ξ ~ N(0,1)</span>
        <p>The <b>% change of the stock in continuous time</b> has two parts: a predictable <b>drift</b> μ·dt (μ = expected return of the stock, per year) and a random <b>shock</b> σ·ξ·√dt (σ = standard-deviation volatility, ξ = a standard normal draw). Over a year the log-price is normally distributed, so the price is <b>log-normal</b>: skewed right, never below zero.</p>
        <p>The median is lower than the mean by the factor e^(−σ²T/2) (the <i>volatility drag</i>): with σ = ${(sg * 100).toFixed(0)}% and T = ${T} y the median is ${lbn(th.med, 2)} while the mean is ${lbn(th.mean, 2)}.</p>`, 'c8')}
    </div></div>`;
  QT.lines($('#gb-p'), { x: ti.map(i => xs[i]), series: [...showP.map((a, i) => ({ data: ti.map(k => a[k]), color: `hsla(${(i * 37) % 360},70%,60%,.45)`, width: 1 })), { name: 'expected S₀e^(μt)', data: ti.map(k => S0 * Math.exp(mu * k * dt)), color: '#facc15', width: 2.4, dash: [6, 3] }, { name: 'median', data: ti.map(k => S0 * Math.exp((mu - sg * sg / 2) * k * dt)), color: '#fff', width: 1.6 }, { name: '±1σ band top', data: ti.map(k => S0 * Math.exp(mu * k * dt + sg * Math.sqrt(k * dt))), color: '#22c55e', width: 1.2, dash: [3, 3] }, { name: '±1σ band bottom', data: ti.map(k => S0 * Math.exp(mu * k * dt - sg * Math.sqrt(k * dt))), color: '#ef4444', width: 1.2, dash: [3, 3] }] }, { title: `${np_} GBM paths · S₀=${S0} · μ=${(mu * 100).toFixed(0)}% · σ=${(sg * 100).toFixed(0)}%`, yfmt: v => fmt(v, 0), xlen: 6 });
  QT.hist($('#gb-h'), { edges: ed, counts: cnt }, { title: 'Where the price ends (S at T): log-normal', xfmt: v => fmt(v, 0), split: S0, markers: [{ v: q(.5), label: 'median', color: '#fff' }, { v: mean, label: 'mean', color: '#facc15', row: 1 }] });
  QT.hist($('#gb-r'), { edges: re, counts: rc }, { title: 'Per-step % returns (bell-shaped)', xfmt: v => (v * 100).toFixed(2) + '%', split: 0, markers: [{ v: mu * dt, label: 'μ·dt', color: '#facc15' }] });
  LB.busy(`GBM · ${np_} paths · ${n} steps`);
}

// ====================================================================== VOLATILITY RISK
const VOLX = { built: false };
async function volrTab() {
  const root = $('#volr-root');
  if (!VOLX.built) { VOLX.built = true; root.innerHTML = `<div class="lb-bar">${LB.f('Symbol', LB.inp('vr-sym', S.sym, 120))}${LB.f('History', LB.sel('vr-p', [['2y', '2 years'], ['5y', '5 years'], ['10y', '10 years']], '5y'))}<button class="lb-go" id="vr-run">RUN</button></div><div id="vr-out"></div>`;
    $('#vr-run').onclick = volrTab; $('#vr-p').onchange = volrTab; $('#vr-sym').addEventListener('keydown', e => { if (e.key === 'Enter') volrTab(); }); $('#vr-sym').oninput = () => { VOLX.dirty = true; }; attachSearch($('#vr-sym'), s => { $('#vr-sym').value = s; VOLX.dirty = true; volrTab(); }); }
  if (!VOLX.dirty) $('#vr-sym').value = S.sym;
  const sym = $('#vr-sym').value.trim().toUpperCase() || S.sym, out = $('#vr-out'); LB.busy('loading prices…');
  let d; try { d = await api(`bars?s=${encodeURIComponent(sym)}&interval=1d&period=${$('#vr-p').value}`); } catch (e) { LB.msg(out, 'No real daily prices for ' + sym + ' right now (' + e.message + ').', true); LB.busy(''); return; }
  const ok = d.c.map((_, i) => i).filter(i => d.c[i] > 0 && d.o[i] > 0 && d.h[i] > 0 && d.l[i] > 0), c = ok.map(i => d.c[i]), o = ok.map(i => d.o[i]), hh = ok.map(i => d.h[i]), ll = ok.map(i => d.l[i]), dates = ok.map(i => new Date(d.t[i] * 1000).toISOString().slice(0, 10));
  const r = c.slice(1).map((v, i) => Math.log(v / c[i])), n = r.length; if (n < 40) { LB.msg(out, 'Not enough history.', true); return; }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); }, A = Math.sqrt(252);
  const roll = (w) => r.map((_, i) => i + 1 < w ? null : sd(r.slice(i + 1 - w, i + 1)) * A);
  const ew = []; { let v = r[0] * r[0]; for (let i = 0; i < n; i++) { v = i ? .94 * v + .06 * r[i] * r[i] : v; ew.push(Math.sqrt(v) * A); } }
  const park = Math.sqrt(mean(ok.slice(1).map(i => Math.log(d.h[i] / d.l[i]) ** 2)) / (4 * Math.log(2))) * A;
  const gk = Math.sqrt(Math.max(0, mean(ok.slice(1).map(i => .5 * Math.log(d.h[i] / d.l[i]) ** 2 - (2 * Math.log(2) - 1) * Math.log(d.c[i] / d.o[i]) ** 2)))) * A;
  const sFull = sd(r) * A, wins = [10, 21, 63, 126, 252].filter(w => n > w), cur = wins.map(w => [w, sd(r.slice(-w)) * A]), v21 = roll(21), vv = v21.filter(v => v != null), rank = vv.filter(v => v < vv.at(-1)).length / vv.length;
  const px = c.at(-1), dd = Math.sqrt;
  const horizons = [['1 day', 1], ['1 week', 5], ['1 month', 21], ['3 months', 63], ['1 year', 252]];
  const m1 = r.map(v => Math.abs(v - mean(r)) > sd(r)).filter(Boolean).length / n, m2 = r.map(v => Math.abs(v - mean(r)) > 2 * sd(r)).filter(Boolean).length / n, m3 = r.map(v => Math.abs(v - mean(r)) > 3 * sd(r)).filter(Boolean).length / n;
  const cone = [10, 21, 42, 63, 126, 252].filter(w => n > w + 30).map(w => { const a = roll(w).filter(v => v != null).sort((x, y) => x - y); return { w, min: a[0], p10: a[Math.floor(.1 * a.length)], med: a[Math.floor(.5 * a.length)], p90: a[Math.floor(.9 * a.length)], max: a.at(-1), now: a.at(-1) && roll(w).at(-1) }; });
  const bins = 41, lo = -4 * sd(r), hi = 4 * sd(r), cnt = new Array(bins).fill(0), ed = Array.from({ length: bins + 1 }, (_, i) => lo + (hi - lo) * i / bins); r.forEach(v => { if (v >= lo && v < hi) cnt[Math.floor((v - lo) / (hi - lo) * bins)]++; });
  const dts = LB.step(dates.slice(1), 700), ix = dates.slice(1).map((_, i) => i).filter(i => dts.includes(dates[i + 1])), pick = a => ix.map(i => a[i]);
  out.innerHTML = `<div class="lb">
    <div class="lb-kpis">
      ${LB.kpi('Annualised volatility', lbp(sFull, 1), `σ<sub>daily</sub> ${lbp(sFull / A, 2)} × √252`, 'l')}
      ${cur.map(([w, v]) => LB.kpi(`${w}-day vol`, lbp(v, 1), w === 21 ? `percentile ${(rank * 100).toFixed(0)}% of history` : '', v > sFull * 1.2 ? 'r' : v < sFull * .8 ? 'g' : '')).join('')}
      ${LB.kpi('EWMA vol (λ 0.94)', lbp(ew.at(-1), 1), 'RiskMetrics style', 'a')}
      ${LB.kpi('Parkinson / Garman-Klass', `${lbp(park, 1)} / ${lbp(gk, 1)}`, 'use high-low-open-close range')}
      ${LB.kpi('Daily 95% VaR (σ-based)', lbp(1.645 * sFull / A, 2), 'bell-curve assumption', 'r')}
    </div>
    <div class="lb-grid">
      ${LB.cv('vr-roll', 300, 'c8')}${LB.cv('vr-h', 300, 'c4')}
      ${LB.card('Expected move from volatility', `<table class="lt"><tr><th>Horizon</th><th>1σ move</th><th>68% range</th><th>2σ move</th><th>95% range</th></tr>${horizons.map(([l, k]) => { const s1 = sFull * dd(k / 252); return `<tr><td>${l}</td><td>±${lbp(s1, 1)}</td><td>${fmt(px * Math.exp(-s1), 2)} – ${fmt(px * Math.exp(s1), 2)}</td><td>±${lbp(2 * s1, 1)}</td><td>${fmt(px * Math.exp(-2 * s1), 2)} – ${fmt(px * Math.exp(2 * s1), 2)}</td></tr>`; }).join('')}</table>
        <p class="dim">σ<sub>T</sub> = σ<sub>annual</sub>·√T (volatility grows with the square root of time). Last price ${fmt(px, 2)}.</p>`, 'c6')}
      ${LB.card('Volatility cone (rolling vol percentiles)', `<table class="lt"><tr><th>Window</th><th>Min</th><th>10%</th><th>Median</th><th>90%</th><th>Max</th><th>Now</th></tr>${cone.map(k => `<tr><td>${k.w}d</td><td>${lbp(k.min, 0)}</td><td>${lbp(k.p10, 0)}</td><td>${lbp(k.med, 0)}</td><td>${lbp(k.p90, 0)}</td><td>${lbp(k.max, 0)}</td><td><b class="${k.now > k.p90 ? 'down' : k.now < k.p10 ? 'up' : 'amber'}">${lbp(k.now, 0)}</b></td></tr>`).join('')}</table>
        <p class="dim">Now above the 90% column = unusually volatile; below 10% = unusually calm.</p>`, 'c6')}
      ${LB.card('Quantifying risk with volatility', `<p>Volatility σ is the <b>standard deviation of returns</b>: the typical size of a move. If returns were a bell curve, ±1σ would contain 68% of days, ±2σ 95% and ±3σ 99.7%.</p>
        <table class="lt"><tr><th>Move bigger than</th><th>Normal predicts</th><th>${sym} actually</th><th>Ratio</th></tr><tr><td>1σ</td><td>31.7%</td><td>${lbp(m1, 1)}</td><td>${(m1 / .3173).toFixed(2)}×</td></tr><tr><td>2σ</td><td>4.55%</td><td>${lbp(m2, 2)}</td><td>${(m2 / .0455).toFixed(2)}×</td></tr><tr><td>3σ</td><td>0.27%</td><td>${lbp(m3, 2)}</td><td><b class="${m3 / .0027 > 1.5 ? 'down' : ''}">${(m3 / .0027).toFixed(1)}×</b></td></tr></table>
        <p class="dim">Real markets have fat tails: big moves happen more often than σ alone suggests. ${m3 / .0027 > 1.5 ? `Here 3σ days happen ${(m3 / .0027).toFixed(1)}× more than a bell curve says.` : ''} Volatility also clusters: calm periods and stormy periods, so use the recent windows, not only the full-sample number.</p>`, 'c12')}
    </div></div>`;
  QT.lines($('#vr-roll'), { x: pick(dates.slice(1)), series: [{ name: '21-day', data: pick(v21).map(v => v == null ? null : v * 100), color: '#f59e0b', width: 1.8 }, { name: '63-day', data: pick(roll(63)).map(v => v == null ? null : v * 100), color: '#06b6d4', width: 1.6 }, { name: 'EWMA 0.94', data: pick(ew).map(v => v * 100), color: '#ef4444', width: 1.2 }, { name: 'full sample', data: pick(r).map(() => sFull * 100), color: '#64748b', dash: [5, 3], width: 1.4 }] }, { title: `${sym} annualised volatility`, yfmt: v => v.toFixed(0) + '%', xlen: 7 });
  QT.hist($('#vr-h'), { edges: ed, counts: cnt }, { title: 'Daily returns vs ±1σ / ±2σ', split: 0, xfmt: v => (v * 100).toFixed(1) + '%', markers: [{ v: sd(r), label: '+1σ', color: '#f59e0b' }, { v: -sd(r), label: '−1σ', color: '#f59e0b', row: 1 }, { v: 2 * sd(r), label: '+2σ', color: '#ef4444', row: 2 }, { v: -2 * sd(r), label: '−2σ', color: '#ef4444', row: 3 }] });
  LB.busy(`${sym} · ${n} daily returns`);
}
