/* ProChart: TradingView-style main chart for the Quant Terminal (no dependencies).
   - wheel = zoom time, drag = scroll, drag the PRICE axis = zoom price, drag the TIME axis = zoom time
   - empty space to the right of the last bar, scroll into the future
   - indicators: overlays (SMA, EMA, Bollinger, VWAP, Keltner, Donchian, Supertrend, LinReg) and panes (RSI, MACD, ...)
   - drawing tools saved per symbol (trend line, ray, horizontal/vertical line, channel, fib, rectangle, text,
     long/short position, ruler), magnet, lock, hide, delete
   - fullscreen and wide modes */
const PC = (() => {
  const C = QT.C, FONT = QT.FONT, fmt = QT.fmt;
  const opt = () => (window.SETTINGS ? SETTINGS.get() : {});
  setInterval(() => { if (st.d && opt().countdown !== false && st.meta.ivSec) req(); }, 1000);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
  };

  // ============================================================ indicator maths (null-aware)
  const sma = (a, n) => { const o = Array(a.length).fill(null); let s = 0, k = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) { s = 0; k = 0; continue; } s += v; k++; if (k > n) { s -= a[i - n]; k = n; } if (k === n) o[i] = s / n; } return o; };
  const ema = (a, n) => { const o = Array(a.length).fill(null), al = 2 / (n + 1); let e = null, s = 0, k = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (e == null) { s += v; k++; if (k === n) { e = s / n; o[i] = e; } } else { e = v * al + e * (1 - al); o[i] = e; } } return o; };
  const rma = (a, n) => { const o = Array(a.length).fill(null); let e = null, s = 0, k = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (e == null) { s += v; k++; if (k === n) { e = s / n; o[i] = e; } } else { e = (e * (n - 1) + v) / n; o[i] = e; } } return o; };
  const rstd = (a, n) => { const o = Array(a.length).fill(null); for (let i = n - 1; i < a.length; i++) { let m = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (a[j] == null) { ok = false; break; } m += a[j]; } if (!ok) continue; m /= n; let v = 0; for (let j = i - n + 1; j <= i; j++) v += (a[j] - m) ** 2; o[i] = Math.sqrt(v / n); } return o; };
  const rmax = (a, n) => a.map((_, i) => i < n - 1 ? null : Math.max(...a.slice(i - n + 1, i + 1)));
  const rmin = (a, n) => a.map((_, i) => i < n - 1 ? null : Math.min(...a.slice(i - n + 1, i + 1)));
  const trueRange = d => d.c.map((_, i) => i ? Math.max(d.h[i] - d.l[i], Math.abs(d.h[i] - d.c[i - 1]), Math.abs(d.l[i] - d.c[i - 1])) : d.h[i] - d.l[i]);
  const wma = (a, n) => a.map((_, i) => { if (i < n - 1) return null; let s = 0, w = 0; for (let j = 0; j < n; j++) { const v = a[i - n + 1 + j]; if (v == null) return null; s += v * (j + 1); w += j + 1; } return s / w; });
  const lin = (a, b, fa, fb) => a.map((v, i) => v == null || b[i] == null ? null : fa * v + fb * b[i]);
  const shiftFwd = (a, k) => a.map((_, i) => i - k >= 0 ? a[i - k] : null);
  const rsum = (a, n) => a.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) { if (a[j] == null) return null; s += a[j]; } return s; });
  const sub = (a, b) => a.map((v, i) => v == null || b[i] == null ? null : v - b[i]);
  const rsiCalc = (c, n) => { const up = c.map((v, i) => i ? Math.max(v - c[i - 1], 0) : null), dn = c.map((v, i) => i ? Math.max(c[i - 1] - v, 0) : null); const g = rma(up, n), l = rma(dn, n); return g.map((x, i) => x == null ? null : l[i] === 0 ? 100 : 100 - 100 / (1 + x / l[i])); };

  // ============================================================ indicator registry
  const KINDS = {
    sma: { g: 'Trend', label: 'SMA', info: 'Simple moving average', p: { len: 20 }, color: '#3b82f6' },
    ema: { g: 'Trend', label: 'EMA', info: 'Exponential moving average', p: { len: 21 }, color: '#22c55e' },
    wma: { g: 'Trend', label: 'WMA', info: 'Weighted moving average (recent bars count more)', p: { len: 20 }, color: '#38bdf8' },
    hma: { g: 'Trend', label: 'Hull MA', info: 'Hull moving average: fast and smooth', p: { len: 21 }, color: '#f472b6' },
    dema: { g: 'Trend', label: 'DEMA', info: 'Double exponential MA (less lag)', p: { len: 21 }, color: '#fb923c' },
    tema: { g: 'Trend', label: 'TEMA', info: 'Triple exponential MA (even less lag)', p: { len: 21 }, color: '#a3e635' },
    vwma: { g: 'Trend', label: 'VWMA', info: 'Volume-weighted moving average', p: { len: 20 }, color: '#2dd4bf' },
    ribbon: { g: 'Trend', label: 'EMA ribbon', info: '6 EMAs (8 to 89): trend strength at a glance', p: { base: 8 }, color: '#22c55e' },
    st: { g: 'Trend', label: 'Supertrend', info: 'Trend line that flips green / red', p: { len: 10, mult: 3 }, color: '#22c55e' },
    ichi: { g: 'Trend', label: 'Ichimoku cloud', info: 'Tenkan, Kijun and the cloud', p: { tenkan: 9, kijun: 26, span: 52 }, color: '#22c55e' },
    lr: { g: 'Trend', label: 'Linear regression channel', info: 'Best-fit line with a channel', p: { len: 100, mult: 2 }, color: '#ec4899' },
    bb: { g: 'Bands', label: 'Bollinger Bands', info: 'Average ± standard deviations', p: { len: 20, mult: 2 }, color: '#a855f7' },
    vwap: { g: 'Bands', label: 'VWAP + σ bands (session)', info: 'Session VWAP with 1σ / 2σ bands (intraday)', p: { bands: 2 }, color: '#f59e0b' },
    kc: { g: 'Bands', label: 'Keltner Channel', info: 'EMA ± ATR', p: { len: 20, mult: 2 }, color: '#06b6d4' },
    dc: { g: 'Bands', label: 'Donchian Channel', info: 'Highest high / lowest low', p: { len: 20 }, color: '#22c55e' },
    env: { g: 'Bands', label: 'Envelope', info: 'SMA ± a fixed percent', p: { len: 20, pct: 1 }, color: '#eab308' },
    gex: { g: 'Levels', label: 'Gamma levels', info: 'Call wall, put wall, flip and magnet from the options', p: {}, color: '#a855f7', s: { pos: { off: true }, neg: { off: true } } },
    vol: { g: 'Volume', label: 'Volume', info: 'Volume bars', p: {}, color: '#64748b' },
    obv: { g: 'Volume', label: 'OBV (on-balance volume)', info: 'Running volume total, up days minus down days', pane: true, p: {}, color: '#3b82f6' },
    mfi: { g: 'Volume', label: 'MFI (money flow)', info: 'Volume-weighted RSI, 0 to 100', pane: true, p: { len: 14 }, color: '#14b8a6' },
    cmf: { g: 'Volume', label: 'Chaikin money flow', info: 'Buying vs selling pressure', pane: true, p: { len: 20 }, color: '#22c55e' },
    adl: { g: 'Volume', label: 'Accumulation / distribution', info: 'Money flow line', pane: true, p: {}, color: '#a78bfa' },
    rsi: { g: 'Momentum', label: 'RSI', info: 'Relative strength, 0 to 100', pane: true, p: { len: 14 }, color: '#a855f7' },
    macd: { g: 'Momentum', label: 'MACD', info: 'Trend and momentum with histogram', pane: true, p: { fast: 12, slow: 26, sig: 9 }, color: '#3b82f6' },
    stoch: { g: 'Momentum', label: 'Stochastic', info: 'Close inside the recent range', pane: true, p: { len: 14, smooth: 3 }, color: '#3b82f6' },
    srsi: { g: 'Momentum', label: 'Stochastic RSI', info: 'Stochastic applied to the RSI', pane: true, p: { len: 14, smooth: 3 }, color: '#60a5fa' },
    cci: { g: 'Momentum', label: 'CCI', info: 'Commodity channel index (±100)', pane: true, p: { len: 20 }, color: '#f59e0b' },
    willr: { g: 'Momentum', label: 'Williams %R', info: 'Overbought above -20, oversold below -80', pane: true, p: { len: 14 }, color: '#f472b6' },
    roc: { g: 'Momentum', label: 'Rate of change %', info: 'Percent change over N bars', pane: true, p: { len: 12 }, color: '#38bdf8' },
    mom: { g: 'Momentum', label: 'Momentum', info: 'Price now minus price N bars ago', pane: true, p: { len: 10 }, color: '#fb923c' },
    ao: { g: 'Momentum', label: 'Awesome oscillator', info: 'Fast minus slow average of the bar midpoint', pane: true, p: { fast: 5, slow: 34 }, color: '#22c55e' },
    adx: { g: 'Momentum', label: 'ADX / DMI', info: 'Trend strength (ADX) with +DI and -DI', pane: true, p: { len: 14 }, color: '#e5e7eb' },
    aroon: { g: 'Momentum', label: 'Aroon', info: 'Time since the last high / low', pane: true, p: { len: 25 }, color: '#22c55e' },
    atr: { g: 'Volatility', label: 'ATR', info: 'Average true range', pane: true, p: { len: 14 }, color: '#06b6d4' },
    rv: { g: 'Volatility', label: 'Realized vol (annualized %)', info: 'Historical volatility, annualized', pane: true, p: { len: 20 }, color: '#ef4444' },
    bbw: { g: 'Volatility', label: 'Bollinger width %', info: 'How wide the bands are (squeeze detector)', pane: true, p: { len: 20, mult: 2 }, color: '#a855f7' },
    bbp: { g: 'Volatility', label: 'Bollinger %B', info: 'Where price sits inside the bands (0 to 1)', pane: true, p: { len: 20, mult: 2 }, color: '#c084fc' },
    z: { g: 'Volatility', label: 'Z-score vs SMA (mean reversion)', info: 'Distance from the average in σ', pane: true, p: { len: 20 }, color: '#f59e0b' },
    dist: { g: 'Volatility', label: 'Distance from SMA %', info: 'How far price is from its average', pane: true, p: { len: 50 }, color: '#fbbf24' },
    er: { g: 'Volatility', label: 'Efficiency ratio', info: 'Trend (1) vs noise (0)', pane: true, p: { len: 10 }, color: '#94a3b8' },
  };
  const DEFAULT_INDS = [   // a clean chart for new accounts: nothing but volume. Add what you want from INDICATORS.
    { kind: 'vwap', p: { bands: 2 }, color: '#f59e0b', on: false, tf: 'all' },
    { kind: 'sma', p: { len: 20 }, color: '#f59e0b', on: false, tf: 'daily' },
    { kind: 'sma', p: { len: 50 }, color: '#3b82f6', on: false, tf: 'daily' },
    { kind: 'sma', p: { len: 200 }, color: '#a855f7', on: false, tf: 'daily' },
    { kind: 'vol', p: {}, color: '#64748b', on: true, tf: 'all' },
  ];
  const OLD_DEFAULT_INDS = JSON.stringify([
    { kind: 'vwap', p: { bands: 2 }, color: '#f59e0b', on: true, tf: 'all' },
    { kind: 'sma', p: { len: 20 }, color: '#f59e0b', on: true, tf: 'daily' },
    { kind: 'sma', p: { len: 50 }, color: '#3b82f6', on: true, tf: 'daily' },
    { kind: 'sma', p: { len: 200 }, color: '#a855f7', on: true, tf: 'daily' },
    { kind: 'vol', p: {}, color: '#64748b', on: true, tf: 'all' },
  ]);

  function computeRaw(ind, d, ppy) {
    const p = ind.p, c = d.c, col = ind.color || KINDS[ind.kind].color, out = { lines: [], fills: [], hist: [], hlines: [], range: null, label: '' };
    const L = (data, color = col, extra = {}) => out.lines.push({ data, color, ...extra });
    switch (ind.kind) {
      case 'sma': L(sma(c, p.len)); out.label = `SMA ${p.len}`; break;
      case 'ema': L(ema(c, p.len)); out.label = `EMA ${p.len}`; break;
      case 'bb': { const m = sma(c, p.len), s = rstd(c, p.len), u = m.map((v, i) => v == null ? null : v + p.mult * s[i]), l = m.map((v, i) => v == null ? null : v - p.mult * s[i]);
        out.fills.push({ up: u, dn: l, color: col + '14' }); L(u); L(l); L(m, col, { dash: [4, 3] }); out.label = `BB ${p.len} ${p.mult}`; break; }
      case 'vwap': {
        if (!d.vwap) { out.label = 'VWAP (intraday only)'; break; }
        const ds = { solid: [], dashed: [4, 3], dotted: [2, 3] }[ind.line];   // band line style picked in the Indicators panel
        if (p.bands >= 2) { L(d.up2, '#06b6d4', { k: 'b2', dash: ds || [2, 3], sess: true }); L(d.dn2, '#06b6d4', { k: 'b2', dash: ds || [2, 3], sess: true }); }
        if (p.bands >= 1) { L(d.up1, '#a855f7', { k: 'b1', dash: ds || [4, 3], sess: true }); L(d.dn1, '#a855f7', { k: 'b1', dash: ds || [4, 3], sess: true }); }
        L(d.vwap, col, { k: 'main', width: 1.6, sess: true }); out.label = 'VWAP'; break;
      }
      case 'kc': { const m = ema(c, p.len), a = rma(trueRange(d), p.len), u = m.map((v, i) => v == null || a[i] == null ? null : v + p.mult * a[i]), l = m.map((v, i) => v == null || a[i] == null ? null : v - p.mult * a[i]);
        out.fills.push({ up: u, dn: l, color: col + '12' }); L(u); L(l); L(m, col, { dash: [4, 3] }); out.label = `KC ${p.len} ${p.mult}`; break; }
      case 'dc': { const u = rmax(d.h, p.len), l = rmin(d.l, p.len); out.fills.push({ up: u, dn: l, color: col + '10' }); L(u); L(l); L(u.map((v, i) => v == null ? null : (v + l[i]) / 2), col, { dash: [4, 3] }); out.label = `Donchian ${p.len}`; break; }
      case 'st': {
        const a = rma(trueRange(d), p.len), line = Array(c.length).fill(null), dir = Array(c.length).fill(0);
        let fu = null, fl = null, tr = 1;
        for (let i = 1; i < c.length; i++) {
          if (a[i] == null) continue; const hl2 = (d.h[i] + d.l[i]) / 2, bu = hl2 + p.mult * a[i], bl = hl2 - p.mult * a[i];
          fu = fu == null || bu < fu || c[i - 1] > fu ? bu : fu; fl = fl == null || bl > fl || c[i - 1] < fl ? bl : fl;
          if (tr === 1 && c[i] < fl) tr = -1; else if (tr === -1 && c[i] > fu) tr = 1;
          line[i] = tr === 1 ? fl : fu; dir[i] = tr;
        }
        L(line.map((v, i) => dir[i] === 1 ? v : null), '#22c55e', { width: 1.6 }); L(line.map((v, i) => dir[i] === -1 ? v : null), '#ef4444', { width: 1.6 });
        out.label = `Supertrend ${p.len} ${p.mult} ${dir.at(-1) === 1 ? '▲' : '▼'}`; break;
      }
      case 'lr': {
        const n = Math.min(p.len, c.length), i0 = c.length - n; let sx = 0, sy = 0, sxy = 0, sxx = 0;
        for (let i = 0; i < n; i++) { sx += i; sy += c[i0 + i]; sxy += i * c[i0 + i]; sxx += i * i; }
        const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), a0 = (sy - b * sx) / n;
        let se = 0; for (let i = 0; i < n; i++) se += (c[i0 + i] - (a0 + b * i)) ** 2; se = Math.sqrt(se / n);
        const mid = c.map((_, i) => i < i0 ? null : a0 + b * (i - i0));
        const u = mid.map(v => v == null ? null : v + p.mult * se), l = mid.map(v => v == null ? null : v - p.mult * se);
        out.fills.push({ up: u, dn: l, color: col + '12' }); L(u); L(l); L(mid, col, { dash: [4, 3] });
        out.label = `LinReg ${p.len} · slope ${fmt(b, 2)}/bar`; break;
      }
      case 'gex': out.label = 'Gamma levels'; break;
      case 'vol': out.label = 'Vol'; out.volume = true; break;
      case 'rsi': L(rsiCalc(c, p.len)); out.range = [0, 100]; out.hlines = [30, 70]; out.label = `RSI ${p.len}`; break;
      case 'macd': { const m = sub(ema(c, p.fast), ema(c, p.slow)), s = ema(m, p.sig), hst = sub(m, s);
        out.hist.push({ data: hst, colors: hst.map((v, i) => v == null ? null : v >= 0 ? (i && v < hst[i - 1] ? '#15803d' : '#22c55e') : (i && v > hst[i - 1] ? '#b91c1c' : '#ef4444')) });
        L(m, '#3b82f6'); L(s, '#f59e0b'); out.hlines = [0]; out.label = `MACD ${p.fast} ${p.slow} ${p.sig}`; break; }
      case 'stoch': { const hh = rmax(d.h, p.len), ll = rmin(d.l, p.len), raw = c.map((v, i) => hh[i] == null ? null : 100 * (v - ll[i]) / ((hh[i] - ll[i]) || 1)), k = sma(raw, p.smooth), dd = sma(k, p.smooth);
        L(k, '#3b82f6'); L(dd, '#f59e0b'); out.range = [0, 100]; out.hlines = [20, 80]; out.label = `Stoch ${p.len} ${p.smooth}`; break; }
      case 'atr': L(rma(trueRange(d), p.len)); out.label = `ATR ${p.len}`; break;
      case 'obv': { let s = 0; L(c.map((v, i) => { if (i) s += v > c[i - 1] ? d.v[i] : v < c[i - 1] ? -d.v[i] : 0; return s; })); out.label = 'OBV'; break; }
      case 'z': { const m = sma(c, p.len), s = rstd(c, p.len); const z = c.map((v, i) => m[i] == null || !s[i] ? null : (v - m[i]) / s[i]);
        out.hist.push({ data: z, colors: z.map(v => v == null ? null : v > 2 ? '#ef4444' : v < -2 ? '#22c55e' : 'rgba(245,158,11,.55)') }); out.hlines = [-2, 0, 2]; out.label = `Z ${p.len}`; break; }
      case 'wma': L(wma(c, p.len)); out.label = `WMA ${p.len}`; break;
      case 'hma': { const h2 = Math.max(1, Math.round(p.len / 2)), sq = Math.max(1, Math.round(Math.sqrt(p.len))); L(wma(lin(wma(c, h2), wma(c, p.len), 2, -1), sq)); out.label = `HMA ${p.len}`; break; }
      case 'dema': { const e1 = ema(c, p.len), e2 = ema(e1, p.len); L(lin(e1, e2, 2, -1)); out.label = `DEMA ${p.len}`; break; }
      case 'tema': { const e1 = ema(c, p.len), e2 = ema(e1, p.len), e3 = ema(e2, p.len); L(e1.map((v, i) => v == null || e2[i] == null || e3[i] == null ? null : 3 * v - 3 * e2[i] + e3[i])); out.label = `TEMA ${p.len}`; break; }
      case 'vwma': { const pv = rsum(c.map((v, i) => v * d.v[i]), p.len), vv = rsum(d.v, p.len); L(pv.map((v, i) => v == null || !vv[i] ? null : v / vv[i])); out.label = `VWMA ${p.len}`; break; }
      case 'ribbon': { const ls = [8, 13, 21, 34, 55, 89]; ls.forEach((n, k) => L(ema(c, n), `hsl(${150 - k * 24},70%,${58 - k * 3}%)`, { width: 1.1 })); out.label = 'EMA ribbon 8-89'; break; }
      case 'ichi': { const hh = (n) => rmax(d.h, n), ll = (n) => rmin(d.l, n), mid = n => { const lo = ll(n); return hh(n).map((v, i) => v == null ? null : (v + lo[i]) / 2); };
        const tk = mid(p.tenkan), kj = mid(p.kijun), sa = shiftFwd(lin(tk, kj, .5, .5), p.kijun), sb = shiftFwd(mid(p.span), p.kijun);
        out.fills.push({ up: sa, dn: sb, color: 'rgba(34,197,94,.10)' }); L(sa, '#22c55e', { dash: [3, 3] }); L(sb, '#ef4444', { dash: [3, 3] }); L(tk, '#38bdf8'); L(kj, '#f43f5e'); out.label = `Ichimoku ${p.tenkan}/${p.kijun}/${p.span}`; break; }
      case 'env': { const m = sma(c, p.len), f = p.pct / 100; out.fills.push({ up: m.map(v => v == null ? null : v * (1 + f)), dn: m.map(v => v == null ? null : v * (1 - f)), color: col + '10' }); L(m.map(v => v == null ? null : v * (1 + f))); L(m.map(v => v == null ? null : v * (1 - f))); L(m, col, { dash: [4, 3] }); out.label = `Envelope ${p.len} ${p.pct}%`; break; }
      case 'cci': { const tp = c.map((v, i) => (d.h[i] + d.l[i] + v) / 3), m = sma(tp, p.len); L(tp.map((v, i) => { if (m[i] == null) return null; let md = 0; for (let j = i - p.len + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]); md /= p.len; return md ? (v - m[i]) / (0.015 * md) : 0; })); out.hlines = [-100, 0, 100]; out.label = `CCI ${p.len}`; break; }
      case 'willr': { const hh = rmax(d.h, p.len), ll = rmin(d.l, p.len); L(c.map((v, i) => hh[i] == null ? null : -100 * (hh[i] - v) / ((hh[i] - ll[i]) || 1))); out.range = [-100, 0]; out.hlines = [-80, -50, -20]; out.label = `%R ${p.len}`; break; }
      case 'mfi': { const tp = c.map((v, i) => (d.h[i] + d.l[i] + v) / 3), pos = tp.map((v, i) => i && v > tp[i - 1] ? v * d.v[i] : 0), neg = tp.map((v, i) => i && v < tp[i - 1] ? v * d.v[i] : 0), ps = rsum(pos, p.len), ns = rsum(neg, p.len); L(ps.map((v, i) => v == null ? null : ns[i] === 0 ? 100 : 100 - 100 / (1 + v / ns[i]))); out.range = [0, 100]; out.hlines = [20, 50, 80]; out.label = `MFI ${p.len}`; break; }
      case 'roc': L(c.map((v, i) => i < p.len ? null : 100 * (v / c[i - p.len] - 1))); out.hlines = [0]; out.label = `ROC ${p.len}`; break;
      case 'mom': L(c.map((v, i) => i < p.len ? null : v - c[i - p.len])); out.hlines = [0]; out.label = `Mom ${p.len}`; break;
      case 'ao': { const m = c.map((_, i) => (d.h[i] + d.l[i]) / 2), a = sub(sma(m, p.fast), sma(m, p.slow)); out.hist.push({ data: a, colors: a.map((v, i) => v == null ? null : v >= 0 ? (i && v < a[i - 1] ? '#15803d' : '#22c55e') : (i && v > a[i - 1] ? '#b91c1c' : '#ef4444')) }); out.hlines = [0]; out.label = `AO ${p.fast}/${p.slow}`; break; }
      case 'adx': { const n = c.length, pdm = Array(n).fill(0), mdm = Array(n).fill(0), tr = trueRange(d);
        for (let i = 1; i < n; i++) { const up = d.h[i] - d.h[i - 1], dn = d.l[i - 1] - d.l[i]; pdm[i] = up > dn && up > 0 ? up : 0; mdm[i] = dn > up && dn > 0 ? dn : 0; }
        const atr = rma(tr, p.len), pdi = rma(pdm, p.len).map((v, i) => v == null || !atr[i] ? null : 100 * v / atr[i]), mdi = rma(mdm, p.len).map((v, i) => v == null || !atr[i] ? null : 100 * v / atr[i]);
        const dx = pdi.map((v, i) => v == null || mdi[i] == null ? null : (v + mdi[i]) ? 100 * Math.abs(v - mdi[i]) / (v + mdi[i]) : 0);
        L(rma(dx, p.len), '#e5e7eb', { width: 1.6 }); L(pdi, '#22c55e'); L(mdi, '#ef4444'); out.hlines = [20, 40]; out.label = `ADX ${p.len}`; break; }
      case 'aroon': { const up = c.map((_, i) => { if (i < p.len) return null; let k = 0, b = -Infinity; for (let j = i - p.len; j <= i; j++) if (d.h[j] >= b) { b = d.h[j]; k = j; } return 100 * (p.len - (i - k)) / p.len; }), dn = c.map((_, i) => { if (i < p.len) return null; let k = 0, b = Infinity; for (let j = i - p.len; j <= i; j++) if (d.l[j] <= b) { b = d.l[j]; k = j; } return 100 * (p.len - (i - k)) / p.len; });
        L(up, '#22c55e'); L(dn, '#ef4444'); out.range = [0, 100]; out.hlines = [30, 70]; out.label = `Aroon ${p.len}`; break; }
      case 'srsi': { const r = rsiCalc(c, p.len), hh = rmax(r.map(v => v == null ? -Infinity : v), p.len), ll = rmin(r.map(v => v == null ? Infinity : v), p.len), raw = r.map((v, i) => v == null || !isFinite(hh[i]) || !isFinite(ll[i]) || hh[i] === ll[i] ? null : 100 * (v - ll[i]) / (hh[i] - ll[i])), k = sma(raw, p.smooth);
        L(k, '#3b82f6'); L(sma(k, p.smooth), '#f59e0b'); out.range = [0, 100]; out.hlines = [20, 80]; out.label = `StochRSI ${p.len}`; break; }
      case 'cmf': { const mf = c.map((v, i) => { const r = d.h[i] - d.l[i]; return r ? ((v - d.l[i]) - (d.h[i] - v)) / r * d.v[i] : 0; }), a = rsum(mf, p.len), b = rsum(d.v, p.len), x = a.map((v, i) => v == null || !b[i] ? null : v / b[i]);
        out.hist.push({ data: x, colors: x.map(v => v == null ? null : v >= 0 ? '#22c55e' : '#ef4444') }); out.hlines = [0]; out.label = `CMF ${p.len}`; break; }
      case 'adl': { let s = 0; L(c.map((v, i) => { const r = d.h[i] - d.l[i]; s += r ? ((v - d.l[i]) - (d.h[i] - v)) / r * d.v[i] : 0; return s; })); out.label = 'A/D line'; break; }
      case 'bbw': { const m = sma(c, p.len), sd = rstd(c, p.len); L(m.map((v, i) => v == null ? null : 200 * p.mult * sd[i] / v)); out.label = `BB width ${p.len}`; break; }
      case 'bbp': { const m = sma(c, p.len), sd = rstd(c, p.len); L(c.map((v, i) => m[i] == null || !sd[i] ? null : (v - (m[i] - p.mult * sd[i])) / (2 * p.mult * sd[i]))); out.hlines = [0, .5, 1]; out.label = `%B ${p.len}`; break; }
      case 'dist': { const m = sma(c, p.len), x = c.map((v, i) => m[i] == null ? null : 100 * (v / m[i] - 1)); out.hist.push({ data: x, colors: x.map(v => v == null ? null : v >= 0 ? 'rgba(34,197,94,.7)' : 'rgba(239,68,68,.7)') }); out.hlines = [0]; out.label = `Dist SMA${p.len} %`; break; }
      case 'er': { const sd = c.map((v, i) => i ? Math.abs(v - c[i - 1]) : 0), s2 = rsum(sd, p.len); L(c.map((v, i) => i < p.len || !s2[i] ? null : Math.abs(v - c[i - p.len]) / s2[i])); out.range = [0, 1]; out.hlines = [.3, .6]; out.label = `ER ${p.len}`; break; }
      case 'rv': { const lr = c.map((v, i) => i ? Math.log(v / c[i - 1]) : null); L(rstd(lr, p.len).map(v => v == null ? null : v * Math.sqrt(ppy) * 100)); out.label = `RVol ${p.len}`; break; }
    }
    return out;
  }

  // ============================================================ your own style for each indicator (ind.s), edited in its settings window
  // names of the lines, in the order computeRaw draws them. 'main' uses the indicator's own colour.
  const CH = [['main', 'Upper and lower lines'], ['main'], ['mid', 'Middle line']];
  const LNAMES = {
    bb: CH, kc: CH, dc: CH, env: CH, lr: CH, st: [['up', 'Uptrend line'], ['dn', 'Downtrend line']],
    macd: [['a', 'MACD line'], ['b', 'Signal line']], stoch: [['a', '%K line'], ['b', '%D line']], srsi: [['a', '%K line'], ['b', '%D line']],
    adx: [['a', 'ADX line'], ['b', '+DI line'], ['c', '-DI line']], aroon: [['a', 'Aroon up'], ['b', 'Aroon down']],
    ribbon: [8, 13, 21, 34, 55, 89].map(n => ['e' + n, 'EMA ' + n]), ichi: [['sa', 'Cloud line A'], ['sb', 'Cloud line B'], ['tk', 'Tenkan line'], ['kj', 'Kijun line']],
  };
  const VNAMES = { main: 'VWAP line', b1: 'Band 1 (upper and lower)', b2: 'Band 2 (upper and lower)' };
  const GNAMES = { resistance: 'Call wall', support: 'Put wall', flip: 'Gamma flip', magnet: 'Magnet', pos: 'Positive gamma strikes', neg: 'Negative gamma strikes' };
  const UPDN = [['#22c55e', 'Above 0, rising'], ['#15803d', 'Above 0, falling'], ['#ef4444', 'Below 0, falling'], ['#b91c1c', 'Below 0, rising']];
  const HNAMES = { macd: UPDN, ao: UPDN, z: [['#ef4444', 'Above +2'], ['#22c55e', 'Below -2'], ['rgba(245,158,11,.55)', 'In between']], cmf: [['#22c55e', 'Above 0'], ['#ef4444', 'Below 0']],
    dist: [['rgba(34,197,94,.7)', 'Above 0'], ['rgba(239,68,68,.7)', 'Below 0']], vol: [['#22c55e', 'Up bars'], ['#ef4444', 'Down bars']] };
  const DASHES = { solid: [], dashed: [4, 3], dotted: [2, 3] };
  const cctx = document.createElement('canvas').getContext('2d');
  const rgbaOf = c => { cctx.fillStyle = '#000'; cctx.fillStyle = c; const v = cctx.fillStyle; if (v[0] === '#') return { hex: v, a: 1 }; const m = v.match(/[\d.]+/g).map(Number); return { hex: '#' + m.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join(''), a: m[3] ?? 1 }; };
  const withA = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
  const lineKey = (ind, l, i) => l.k || (LNAMES[ind.kind] && LNAMES[ind.kind][i] ? LNAMES[ind.kind][i][0] : 'main');
  function compute(ind, d, ppy) {
    const out = computeRaw(ind, d, ppy), s = ind.s || {}, last = out.lines.length - 1;
    out.lines.forEach((l, i) => { const o = s[lineKey(ind, l, i)]; if (i === last) out.leg = o && o.off ? [] : [l]; if (!o) return; l.off = !!o.off; if (o.c) l.color = o.c; if (o.w) l.width = o.w; if (o.d) l.dash = DASHES[o.d].map(x => x * Math.max(1, (l.width || 1.25) / 1.6)); });
    out.lines = out.lines.filter(l => !l.off);
    if (s.fill) { if (s.fill.off) out.fills = []; out.fills.forEach(f => { const q = rgbaOf(f.color); f.color = withA(s.fill.c || q.hex, s.fill.o ?? q.a); }); }
    const H = HNAMES[ind.kind];
    if (H && out.hist.length) { const map = {}; H.forEach(([c], i) => { if (s['h' + i] && s['h' + i].c) map[c] = withA(s['h' + i].c, rgbaOf(c).a); }); out.hist.forEach(h => { h.colors = h.colors.map(c => map[c] || c); }); if (s.hist && s.hist.off) out.hist = []; }
    if (ind.kind === 'vol') out.vc = [0, 1].map(i => withA((s['h' + i] && s['h' + i].c) || H[i][0], (s.op && s.op.o) ?? .28));
    if (s.hl) { if (s.hl.v) out.hlines = out.hlines.map((v, i) => s.hl.v[i] ?? v); if (s.hl.off) out.hlines = []; out.hlColor = s.hl.c; }
    return out;
  }

  // ============================================================ state
  const PID = (location.search.match(/[?&]pid=(\w+)/) || [])[1], INDK = PID ? 'qt.inds.' + PID : /[?&]full=\d/.test(location.search) ? 'qt.inds.w' + (+location.search.match(/full=(\d+)/)[1] + 1) : 'qt.inds';   // each LAYOUT chart keeps its own indicators
  const st = {
    cv: null, d: null, meta: {}, inds: (() => { const v = LS.get(INDK, null) || LS.get('qt.inds', null); return !v || JSON.stringify(v) === OLD_DEFAULT_INDS ? JSON.parse(JSON.stringify(DEFAULT_INDS)) : v; })(), views: {}, view: null,
    tool: 'cursor', drawings: [], sel: null, creating: null, measure: null, magnet: LS.get('qt.magnet', false),
    levels: [], gex: null, showLevels: LS.get('qt.levels2', false), locked: false, hidden: false, legendMin: LS.get('qt.legendMin', false), mouse: null, drag: null, g: null, raf: 0, comp: [],
  };
  const RP = st.rp = { on: false, picking: false, full: null, cut: 0, playing: false, speed: 1, timer: 0, key: '' };
  const saveInds = () => LS.set(INDK, st.inds);
  // the same chart open in a second window: a change in one shows in the other right away (LAYOUT charts are separate)
  window.addEventListener('storage', e => {
    if (e.key !== INDK || !e.newValue || e.newValue === JSON.stringify(st.inds)) return;
    try { const v = JSON.parse(e.newValue); if (!Array.isArray(v)) return; st.inds = v; recompute(); if (st.indEl && st.indEl.classList.contains('on')) buildIndPanel(st.indEl); } catch (x) { }
  });
  const HIST = { u: [], r: [], last: null };
  const histPush = () => { const s = JSON.stringify(st.drawings); if (HIST.last == null) { HIST.last = s; return; } if (s === HIST.last) return; HIST.u.push(HIST.last); if (HIST.u.length > 100) HIST.u.shift(); HIST.r.length = 0; HIST.last = s; };
  const histGo = redo => { const from = redo ? HIST.r : HIST.u, to = redo ? HIST.u : HIST.r; if (!from.length) return; to.push(HIST.last); HIST.last = from.pop(); st.drawings = JSON.parse(HIST.last); st.sel = null; st.creating = null; if (st.meta.sym) LS.set('qt.draw.' + st.meta.sym, st.drawings); req(); };
  const saveDraw = () => { if (st.meta.sym) { LS.set('qt.draw.' + st.meta.sym, st.drawings); histPush(); } };
  const req = () => { if (!st.raf) st.raf = requestAnimationFrame(render); };
  const tfOk = ind => ind.on && (ind.tf === 'all' || !ind.tf || (ind.tf === 'intraday') === !!st.meta.intraday);

  // time <-> fractional bar index (extrapolates beyond the data with the median bar spacing)
  function dtMed() { const t = st.d.t, n = t.length; if (n < 3) return 60; const g = []; for (let i = Math.max(1, n - 200); i < n; i++) g.push(t[i] - t[i - 1]); g.sort((a, b) => a - b); return g[g.length >> 1] || 60; }
  function tOf(x) {
    const t = st.d.t, n = t.length, dt = st.dt;
    if (x <= 0) return t[0] + x * dt; if (x >= n - 1) return t[n - 1] + (x - (n - 1)) * dt;
    const i = Math.floor(x), f = x - i; return t[i] + f * (t[i + 1] - t[i]);
  }
  function iOf(tt) {
    const t = st.d.t, n = t.length, dt = st.dt;
    if (tt <= t[0]) return (tt - t[0]) / dt; if (tt >= t[n - 1]) return n - 1 + (tt - t[n - 1]) / dt;
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= tt) lo = m; else hi = m; }
    return lo + (tt - t[lo]) / ((t[hi] - t[lo]) || 1);
  }

  // ============================================================ rendering
  function render() {
    st.raf = 0; const cv = st.cv, d = st.d; if (!cv || !d) return;
    const { ctx, w, h } = QT.setup(cv), n = d.c.length, v = st.view, O = opt(), dec = O.precision === 'auto' ? (st.meta.dec ?? 2) : +O.precision;
    if (O.bgType === 'gradient') { const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, C.bg); gr.addColorStop(1, O.bg2); ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); }
    const R = 76, B = 22, pw = w - R;
    const panes = st.comp.filter(x => KINDS[x.ind.kind].pane);
    const defH = panes.length ? Math.min(h * .2, (h - B) * .5 / panes.length) : 0;
    let hs = panes.map(x => x.ind.min ? 22 : Math.max(40, x.ind.h || defH)), tot = hs.reduce((a, b) => a + b, 0), room = h - B - 110;
    if (tot > room && tot > 0) { const f = room / tot; hs = hs.map((v, k) => panes[k].ind.min ? v : Math.max(30, v * f)); tot = hs.reduce((a, b) => a + b, 0); }
    const paneH = defH, mainH = h - B - tot; let acc = mainH; const paneTops = hs.map(v => { const t = acc; acc += v; return t; });
    v.bw = Math.max(.8, Math.min(60, v.bw));
    const maxEnd = n - 1 + pw / v.bw * .85; v.end = Math.max(Math.min(10, n - 1), Math.min(maxEnd, v.end));
    const X = i => pw - (v.end - i) * v.bw, iAt = x => v.end - (pw - x) / v.bw;
    const i0 = Math.max(0, Math.floor(iAt(0))), i1 = Math.min(n - 1, Math.ceil(iAt(pw)));
    const volOn = st.comp.some(x => x.out.volume && !x.ind.hidden);
    const T0 = 6, mh = mainH - T0 - 4, volH = volOn ? mh * .16 : 0;
    // price range
    let lo = Infinity, hi = -Infinity;
    if (v.ymode === 'manual') { lo = v.lo; hi = v.hi; }
    else {
      for (let i = i0; i <= i1; i++) { if (d.l[i] < lo) lo = d.l[i]; if (d.h[i] > hi) hi = d.h[i]; }
      for (const x of st.comp) if (!KINDS[x.ind.kind].pane && !x.ind.hidden) for (const l of x.out.lines) for (let i = i0; i <= i1; i++) { const y = l.data[i]; if (y != null) { if (y < lo) lo = y; if (y > hi) hi = y; } }
      if (!isFinite(lo)) { lo = Math.min(...d.l); hi = Math.max(...d.h); }
      if (isFinite(lo)) { const px = d.c[i1]; if (px > 0) for (const lv of shownLevels()) { const p = lv.price; if (p > 0 && Math.abs(p / px - 1) < .006) { if (p < lo) lo = p; if (p > hi) hi = p; } } }   // keep the gamma walls that are close to price in view
      const rg = (hi - lo) || hi * .002, mt = (O.marginTop ?? 8) / 100, mb = (O.marginBottom ?? 8) / 100 + (volOn ? .12 : 0);
      const span = rg / Math.max(.2, 1 - mt - mb); hi = hi + span * mt; lo = lo - span * mb; v.lo = lo; v.hi = hi;
    }
    const Y = p => T0 + (hi - p) / (hi - lo) * mh, P = y => hi - (y - T0) / mh * (hi - lo);
    st.g = { w, h, R, B, pw, mainH, paneH, panes, paneTops, paneHs: hs, X, iAt, Y, P, i0, i1, lo, hi, legendBtns: [] };

    // grid + price axis
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, mainH); ctx.clip();
    ctx.lineWidth = 1; const gridDef = (SETTINGS.theme && SETTINGS.theme().grid) || '#141a22';
    const yt = niceTicks(lo, hi, Math.max(4, Math.round(mh / 55)));
    if (O.hgrid !== false) { ctx.strokeStyle = O.hgridColor || gridDef; for (const t of yt) { const y = Math.round(Y(t)) + .5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); } }
    const every = Math.max(1, Math.ceil(95 / v.bw)), first = Math.ceil(iAt(0) / every) * every;
    if (O.vgrid !== false) { ctx.strokeStyle = O.vgridColor || gridDef; for (let i = first; i <= iAt(pw); i += every) { const x = Math.round(X(i)) + .5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h - B); ctx.stroke(); } }
    // watermark
    if (O.watermark && O.watermark !== 'none') {
      const fs = Math.max(28, Math.min(pw / 7, mainH / 3)); ctx.globalAlpha = (O.wmOpacity ?? 6) / 100; ctx.fillStyle = O.wmColor || '#fff'; ctx.textAlign = 'center';
      ctx.font = `800 ${fs}px sans-serif`; ctx.fillText(st.meta.sym, pw / 2, mainH / 2 - (O.watermark === 'symtf' ? fs * .3 : 0));
      if (O.watermark === 'symtf') { ctx.font = `600 ${fs * .4}px sans-serif`; ctx.fillText(st.meta.iv, pw / 2, mainH / 2 + fs * .45); }
      ctx.globalAlpha = 1; ctx.font = FONT;
    }
    // future area tint
    if (X(n - 1) < pw) { ctx.fillStyle = 'rgba(255,255,255,.012)'; ctx.fillRect(X(n - 1) + v.bw / 2, 0, pw, mainH); }

    // overlay fills (break at session changes)
    const brk = (l, i) => l.sess && d.sess && i > 0 && d.sess[i] !== d.sess[i - 1];
    for (const x of st.comp) if (!KINDS[x.ind.kind].pane && !x.ind.hidden) for (const f of x.out.fills) {
      ctx.fillStyle = f.color; let seg = [];
      const flush = () => { if (seg.length > 1) { ctx.beginPath(); seg.forEach((i, k) => k ? ctx.lineTo(X(i), Y(f.up[i])) : ctx.moveTo(X(i), Y(f.up[i]))); for (let k = seg.length - 1; k >= 0; k--) ctx.lineTo(X(seg[k]), Y(f.dn[seg[k]])); ctx.closePath(); ctx.fill(); } seg = []; };
      for (let i = Math.max(0, i0 - 1); i <= i1; i++) { if (f.up[i] == null || f.dn[i] == null || (f.sess && brk(f, i))) flush(); if (f.up[i] != null && f.dn[i] != null) seg.push(i); }
      flush();
    }
    // volume
    if (volOn) {
      let vmax = 1; for (let i = i0; i <= i1; i++) vmax = Math.max(vmax, d.v[i] || 0);
      const bwv = Math.max(1, v.bw * .7), vc = (st.comp.find(x => x.out.vc && !x.ind.hidden) || { out: { vc: ['rgba(34,197,94,.28)', 'rgba(239,68,68,.28)'] } }).out.vc;
      for (let i = i0; i <= i1; i++) { const vh = (d.v[i] || 0) / vmax * volH; ctx.fillStyle = vc[d.c[i] >= d.o[i] ? 0 : 1]; ctx.fillRect(X(i) - bwv / 2, mainH - 4 - vh, bwv, vh); }
    }
    // price series (candles / hollow / Heikin Ashi / OHLC bars / line / area)
    const bw = Math.max(1, v.bw * .72), ct = (window.SETTINGS && SETTINGS.get().chartType) || 'candles';
    const K = ct === 'ha' && st.ha ? st.ha : d;
    if (ct === 'line' || ct === 'area') {
      if (ct === 'area') { const gr = ctx.createLinearGradient(0, T0, 0, mainH); gr.addColorStop(0, C.amber + '55'); gr.addColorStop(1, C.amber + '00'); ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(X(i0), mainH); for (let i = i0; i <= i1; i++) ctx.lineTo(X(i), Y(d.c[i])); ctx.lineTo(X(i1), mainH); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = ct === 'area' ? C.amber : '#60a5fa'; ctx.lineWidth = 1.6; ctx.beginPath(); for (let i = i0; i <= i1; i++) i === i0 ? ctx.moveTo(X(i), Y(d.c[i])) : ctx.lineTo(X(i), Y(d.c[i])); ctx.stroke(); ctx.lineWidth = 1;
    } else for (let i = i0; i <= i1; i++) {
      const up = K.c[i] >= K.o[i], col = up ? (O.cUp || C.up) : (O.cDown || C.down), x = X(i), xr = Math.round(x) + .5;
      const wick = O.wickSame === false ? (up ? O.wickUp : O.wickDown) : col, bord = O.borders ? (up ? O.borderUp : O.borderDown) : null;
      ctx.strokeStyle = wick; ctx.fillStyle = col;
      if (ct === 'bars') { const t = Math.max(2, bw / 2); ctx.beginPath(); ctx.moveTo(xr, Y(K.h[i])); ctx.lineTo(xr, Y(K.l[i])); ctx.moveTo(x - t, Y(K.o[i])); ctx.lineTo(xr, Y(K.o[i])); ctx.moveTo(xr, Y(K.c[i])); ctx.lineTo(x + t, Y(K.c[i])); ctx.stroke(); continue; }
      const yo = Y(K.o[i]), yc = Y(K.c[i]), top = Math.min(yo, yc), bot = Math.max(yo, yc);
      ctx.beginPath(); ctx.moveTo(xr, Y(K.h[i])); ctx.lineTo(xr, ct === 'hollow' && up && bw > 2 ? top : Y(K.l[i])); if (ct === 'hollow' && up && bw > 2) { ctx.moveTo(xr, bot); ctx.lineTo(xr, Y(K.l[i])); } ctx.stroke();
      if (bw > 2) { if (ct === 'hollow' && up) { ctx.strokeStyle = col; ctx.strokeRect(x - bw / 2 + .5, top + .5, bw - 1, Math.max(1, bot - top)); } else { ctx.fillRect(x - bw / 2, top, bw, Math.max(1, bot - top)); if (bord && bw > 3) { ctx.strokeStyle = bord; ctx.strokeRect(x - bw / 2 + .5, top + .5, bw - 1, Math.max(1, bot - top) - 1); } } }
    }
    // overlay lines
    for (const x of st.comp) if (!KINDS[x.ind.kind].pane && !x.ind.hidden) for (const l of x.out.lines) drawLine(ctx, l, X, Y, Math.max(0, i0 - 1), i1, brk);
    // drawings
    if (!st.hidden) for (const dr of st.drawings) drawShape(ctx, dr, dr === st.sel, dr === st.hover && opt().hoverHighlight !== false);
    if (st.creating) drawShape(ctx, st.creating, true);
    if (st.measure) drawShape(ctx, st.measure, false);
    drawLevels(ctx, pw, Y, mainH);
    drawExternal(ctx, pw, Y, mainH); drawMarks(ctx, pw, Y, mainH);
    // last price line
    const last = d.c[n - 1], yl = Y(last), lc = last >= d.o[n - 1] ? C.up : C.down;
    if (O.priceLine !== false) { ctx.setLineDash([2, 3]); ctx.strokeStyle = lc; ctx.beginPath(); ctx.moveTo(0, yl); ctx.lineTo(pw, yl); ctx.stroke(); ctx.setLineDash([]); }
    if (O.hiLo !== false && i1 > i0) {
      let ih = i0, il = i0; for (let i = i0; i <= i1; i++) { if (d.h[i] > d.h[ih]) ih = i; if (d.l[i] < d.l[il]) il = i; }
      ctx.fillStyle = C.axis; ctx.font = '10px ' + FONT.split(' ').slice(1).join(' ');
      ctx.textAlign = X(ih) > pw - 80 ? 'right' : 'left'; ctx.fillText('H ' + fmt(d.h[ih], dec), X(ih) + (ctx.textAlign === 'left' ? 4 : -4), Y(d.h[ih]) - 8);
      ctx.textAlign = X(il) > pw - 80 ? 'right' : 'left'; ctx.fillText('L ' + fmt(d.l[il], dec), X(il) + (ctx.textAlign === 'left' ? 4 : -4), Y(d.l[il]) + 9); ctx.font = FONT;
    }
    ctx.restore();

    // axis background + labels
    ctx.fillStyle = C.axisBg || '#070a0e'; ctx.fillRect(pw, 0, R, h); ctx.fillRect(0, h - B, w, B);
    ctx.strokeStyle = C.axisLine || '#1b232e'; ctx.beginPath(); ctx.moveTo(pw + .5, 0); ctx.lineTo(pw + .5, h); ctx.moveTo(0, h - B + .5); ctx.lineTo(w, h - B + .5); ctx.stroke();
    ctx.fillStyle = C.axis; ctx.textAlign = 'left'; ctx.font = `${O.scaleSize || 11}px ` + FONT.split(' ').slice(1).join(' ');
    for (const t of yt) { const y = Y(t); if (y > 8 && y < mainH - 6) ctx.fillText(fmt(t, dec), pw + 6, y); }
    if (v.ymode === 'manual') { ctx.fillStyle = C.amber; ctx.fillText('manual', pw + 6, mainH - 22); ctx.fillText('2×click', pw + 6, mainH - 9); }
    ctx.textAlign = 'center'; ctx.fillStyle = C.axis;
    const wide = st.meta.intraday && every * (st.dt || 60) >= 6 * 3600;   // labels are far apart in time: add the date, otherwise 11:00, 08:00, 05:00... looks like it runs backwards
    for (let i = first; i <= iAt(pw); i += every) ctx.fillText(st.meta.xlabel(tOf(i), wide), X(i), h - B / 2);
    ctx.font = FONT;
    for (const [y, x, col] of st.g.extTags || []) tag(ctx, pw, y, x, col, '#000', mainH);   // stop, target and order prices
    // horizontal-line price tags + position tags on axis
    if (!st.hidden) for (const dr of st.drawings) if (dr.type === 'hline') tag(ctx, pw, Y(dr.pts[0].p), fmt(dr.pts[0].p, dec), dr.color || C.amber, '#000', mainH);
    if (O.lastLabel !== false) {
      tag(ctx, pw, yl, fmt(last, dec), lc, '#000', mainH);
      if (O.countdown !== false && st.meta.ivSec && yl > 0 && yl < mainH) {     // time left until this candle closes
        const sec = st.meta.ivSec, now = Date.now() / 1000 - (st.lagSym === st.meta.sym && st.lag < 1800 ? st.lag : 0), rem = Math.max(0, Math.ceil(sec - (((now - d.t[n - 1]) % sec + sec) % sec)));
        const hh = Math.floor(rem / 3600), mm = Math.floor(rem % 3600 / 60), ss = rem % 60, p2 = x => String(x).padStart(2, '0');
        const txt = rem >= 86400 ? `${Math.floor(rem / 86400)}d ${p2(Math.floor(rem % 86400 / 3600))}h` : hh ? `${hh}:${p2(mm)}:${p2(ss)}` : `${p2(mm)}:${p2(ss)}`;
        ctx.globalAlpha = .82; ctx.fillStyle = lc; ctx.fillRect(pw + 1, yl + 9, 74, 15); ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.font = '10px ' + FONT.split(' ').slice(1).join(' ');
        ctx.textAlign = 'left'; ctx.fillText(txt, pw + 6, yl + 16.5); ctx.font = FONT;
      }
    }

    // panes
    panes.forEach((x, k) => drawPane(ctx, x, k, { X, i0, i1, pw, R, top: paneTops[k], ph: hs[k], w }));
    // legend
    legend(ctx, pw);
    // crosshair
    const m = st.mouse;
    if (m && m.x < pw && m.y < h - B && !(st.drag && st.drag.type === 'pan') && st.extHot == null) {
      const ic = Math.max(i0, Math.min(Math.round(iAt(m.x)), n - 1 + 9999)), x = X(Math.round(iAt(m.x)));
      ctx.strokeStyle = O.crossColor || '#4b5768'; ctx.lineWidth = O.crossWidth || 1; ctx.setLineDash(O.crossStyle === 'solid' ? [] : O.crossStyle === 'dotted' ? [1, 3] : [4, 4]);
      ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, h - B); ctx.moveTo(0, m.y + .5); ctx.lineTo(pw, m.y + .5); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
      if (m.y < mainH) tag(ctx, pw, m.y, fmt(P(m.y), dec), '#334155', '#e6edf3', h);
      else { const pi = paneTops.findIndex((t, k) => m.y >= t && m.y < t + hs[k]), pn = panes[pi]; if (pn && pn.P && !pn.ind.min) tag(ctx, pw, m.y, fmt(pn.P(m.y), 2), '#334155', '#e6edf3', h); }
      const lab = st.meta.xlabel(tOf(Math.round(iAt(m.x))), true), tw = ctx.measureText(lab).width + 12;
      ctx.fillStyle = '#334155'; ctx.fillRect(x - tw / 2, h - B + 1, tw, B - 2); ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'center'; ctx.fillText(lab, x, h - B / 2);
    }
    st.g.iAt = iAt;
    if (st.ctrl && st.mouse && st.mouse.x < pw && st.mouse.y < mainH && (st.tool !== 'cursor' || st.creating)) { const sp = ptAt(st.mouse), sx = X(iOf(sp.t)), sy = Y(sp.p); ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.stroke(); ctx.lineWidth = 1; }
    if (RP.picking && st.mouse && st.mouse.x < pw && st.mouse.y < mainH) { const bi = Math.max(0, Math.min(n - 1, Math.round(iAt(st.mouse.x)))), x = Math.round(X(bi)) + .5; ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mainH); ctx.stroke(); ctx.lineWidth = 1; ctx.fillStyle = '#22c55e'; ctx.font = '16px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('\u2702', x, 18); ctx.font = FONT; }
    if (v.end < n - 1.5) { // "go to latest" button
      ctx.fillStyle = '#1e293b'; ctx.fillRect(pw - 34, mainH - 30, 26, 22); ctx.fillStyle = C.amber; ctx.textAlign = 'center'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('»', pw - 21, mainH - 19); ctx.font = FONT;
      st.g.latestBtn = [pw - 34, mainH - 30, 26, 22];
    } else st.g.latestBtn = null;
  }

  function drawLine(ctx, l, X, Y, a, b, brk) {
    ctx.strokeStyle = l.color; ctx.lineWidth = l.width || 1.25; ctx.setLineDash(l.dash || []); ctx.beginPath();
    let on = false;
    for (let i = a; i <= b; i++) { const y = l.data[i]; if (y == null || (brk && brk(l, i))) { on = false; if (y == null) continue; } on ? ctx.lineTo(X(i), Y(y)) : ctx.moveTo(X(i), Y(y)); on = true; }
    ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
  }
  function tag(ctx, pw, y, text, bg, fg, maxY) {
    if (y < 0 || y > maxY) return; ctx.fillStyle = bg; ctx.fillRect(pw + 1, y - 9, 74, 18); ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.fillText(text, pw + 6, y);
  }
  function niceTicks(min, max, n) {
    const span = max - min; if (!(span > 0)) return [min]; const s0 = span / n, mag = 10 ** Math.floor(Math.log10(s0));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= s0); const o = []; for (let v = Math.ceil(min / step) * step; v <= max; v += step) o.push(+v.toFixed(10)); return o;
  }

  function drawPane(ctx, x, k, g) {
    const { X, i0, i1, pw, top, ph } = g, o = x.out;
    const sepHot = st.sepHover === k || (st.drag && st.drag.type === 'pane' && st.drag.k === k);
    ctx.strokeStyle = sepHot ? C.amber : (C.axisLine || '#1b232e'); ctx.lineWidth = sepHot ? 2 : 1; ctx.beginPath(); ctx.moveTo(0, top + .5); ctx.lineTo(g.w, top + .5); ctx.stroke(); ctx.lineWidth = 1;
    if (x.ind.min || x.ind.hidden) { paneLegend(ctx, x, top, o.label + (x.ind.hidden ? '  (hidden)' : '')); x.P = null; return; }
    let lo = Infinity, hi = -Infinity;
    if (o.range) [lo, hi] = o.range;
    else { for (const s of [...o.lines, ...o.hist]) for (let i = i0; i <= i1; i++) { const v = s.data[i]; if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } for (const hl of o.hlines) { lo = Math.min(lo, hl); hi = Math.max(hi, hl); } }
    if (!isFinite(lo)) { lo = 0; hi = 1; } const pad = (hi - lo) * .1 || 1; lo -= pad; hi += pad;
    const Y = v => top + 4 + (hi - v) / (hi - lo) * (ph - 8); x.P = y => hi - (y - top - 4) / (ph - 8) * (hi - lo);
    ctx.save(); ctx.beginPath(); ctx.rect(0, top, pw, ph); ctx.clip();
    ctx.setLineDash([3, 3]); ctx.strokeStyle = o.hlColor || '#2a3442';
    for (const hl of o.hlines) { ctx.beginPath(); ctx.moveTo(0, Y(hl)); ctx.lineTo(pw, Y(hl)); ctx.stroke(); }
    ctx.setLineDash([]);
    if (o.range && o.hlines.length === 2) { ctx.fillStyle = 'rgba(168,85,247,.05)'; ctx.fillRect(0, Y(o.hlines[1]), pw, Y(o.hlines[0]) - Y(o.hlines[1])); }
    const bw = Math.max(1, st.view.bw * .7);
    for (const hs of o.hist) for (let i = i0; i <= i1; i++) { const v = hs.data[i]; if (v == null) continue; ctx.fillStyle = hs.colors[i]; const y0 = Y(Math.max(lo, Math.min(hi, 0))), y1 = Y(v); ctx.fillRect(X(i) - bw / 2, Math.min(y0, y1), bw, Math.max(1, Math.abs(y1 - y0))); }
    for (const l of o.lines) drawLine(ctx, l, X, Y, Math.max(0, i0 - 1), i1);
    ctx.restore();
    ctx.fillStyle = C.axis; ctx.textAlign = 'left';
    for (const t of niceTicks(lo, hi, 2)) { const y = Y(t); if (y > top + 8 && y < top + ph - 6) ctx.fillText(fmt(t, Math.abs(t) < 10 ? 2 : 0), pw + 6, y); }
    const mi = hoverIdx(); let txt = o.label;
    for (const l of [...o.lines, ...o.hist]) { const v = l.data[mi]; if (v != null) txt += '  ' + fmt(v, Math.abs(v) < 10 ? 2 : 1); }
    paneLegend(ctx, x, top, txt);
  }
  // little icon buttons (eye / minimise / settings / remove) drawn next to a legend line
  function icon(ctx, kind, x, y, on = true) {
    ctx.save(); ctx.strokeStyle = ctx.fillStyle = '#cbd5e1'; ctx.lineWidth = 1.3; ctx.globalAlpha = on ? .95 : .55;
    ctx.fillStyle = 'rgba(30,41,59,.85)'; ctx.fillRect(x - 1, y - 8, 18, 16); ctx.fillStyle = '#cbd5e1';
    const cx = x + 8, cy = y;
    if (kind === 'eye' || kind === 'eyeoff') { ctx.beginPath(); ctx.ellipse(cx, cy, 6, 3.6, 0, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, 1.7, 0, 7); ctx.fill(); if (kind === 'eyeoff') { ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(cx - 6, cy + 5); ctx.lineTo(cx + 6, cy - 5); ctx.stroke(); } }
    else if (kind === 'down' || kind === 'up' || kind === 'right') { ctx.beginPath(); if (kind === 'down') { ctx.moveTo(cx - 4, cy - 2); ctx.lineTo(cx, cy + 2.5); ctx.lineTo(cx + 4, cy - 2); } else if (kind === 'up') { ctx.moveTo(cx - 4, cy + 2); ctx.lineTo(cx, cy - 2.5); ctx.lineTo(cx + 4, cy + 2); } else { ctx.moveTo(cx - 2, cy - 4); ctx.lineTo(cx + 2.5, cy); ctx.lineTo(cx - 2, cy + 4); } ctx.stroke(); }
    else if (kind === 'gear') { ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, 7); ctx.stroke(); for (let a = 0; a < 8; a++) { const t = a * Math.PI / 4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(t) * 4, cy + Math.sin(t) * 4); ctx.lineTo(cx + Math.cos(t) * 6, cy + Math.sin(t) * 6); ctx.stroke(); } }
    else if (kind === 'x') { ctx.beginPath(); ctx.moveTo(cx - 3.5, cy - 3.5); ctx.lineTo(cx + 3.5, cy + 3.5); ctx.moveTo(cx + 3.5, cy - 3.5); ctx.lineTo(cx - 3.5, cy + 3.5); ctx.stroke(); }
    ctx.restore();
  }
  function iconRow(ctx, x, y, ind, kinds, rowTop, rowH) {
    const m = st.mouse, show = m && m.y >= rowTop && m.y <= rowTop + rowH && m.x < st.g.pw;
    if (!show && !ind.hidden) return;
    kinds.forEach((k, j) => { if (!show && k !== 'eyeoff') return; const bx = x + j * 20; icon(ctx, k, bx, y, true); st.g.legendBtns.push({ x: bx - 1, y: y - 8, w: 18, h: 16, act: k, ind }); });
  }
  function paneLegend(ctx, x, top, txt) {
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = x.ind.hidden ? '#64748b' : (x.ind.color || '#9aa4b2'); ctx.fillText(txt, 6, top + 11);
    const tx = 12 + ctx.measureText(txt).width;
    iconRow(ctx, tx, top + 11, x.ind, [x.ind.hidden ? 'eyeoff' : 'eye', x.ind.min ? 'up' : 'down', 'gear', 'x'], top, 22);
  }
  const hoverIdx = () => { const n = st.d.c.length; if (!st.mouse || !st.g) return n - 1; return Math.max(0, Math.min(n - 1, Math.round(st.g.iAt(st.mouse.x)))); };
  function legend(ctx, pw) {
    const d = st.d, i = hoverIdx(), dec = opt().precision === 'auto' ? (st.meta.dec ?? 2) : +opt().precision, chg = d.c[i] - (i ? d.c[i - 1] : d.o[i]);
    ctx.textAlign = 'left'; let y = 12, x = 8;
    const seg = (t, c) => { ctx.fillStyle = c; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 8; };
    const cc = d.c[i] >= d.o[i] ? C.up : C.down;
    const O = opt();
    if (O.lgSymbol !== false) seg(`${st.meta.sym} · ${st.meta.iv}`, '#e6edf3');
    if (O.lgOHLC !== false) { seg('O', C.axis); seg(fmt(d.o[i], dec), cc); seg('H', C.axis); seg(fmt(d.h[i], dec), cc); seg('L', C.axis); seg(fmt(d.l[i], dec), cc); seg('C', C.axis); seg(fmt(d.c[i], dec), cc); }
    if (O.lgChange !== false) seg(`${chg >= 0 ? '+' : ''}${fmt(chg, dec)} (${(chg / (d.c[i] - chg) * 100).toFixed(2)}%)`, cc);
    if (O.lgVol !== false) seg('Vol ' + fmt(d.v[i], 0), C.axis);
    const ov = st.comp.filter(c => !KINDS[c.ind.kind].pane);
    if (O.lgInd !== false && ov.length) {
      if (!st.legendMin) for (const c of ov) {
        y += 17; x = 8; seg(c.out.label, c.ind.hidden ? '#64748b' : (c.ind.color || '#9aa4b2')); if (c.ind.kind === 'gex' && !c.ind.hidden && !gexOk()) seg(st.gex && st.gex.sym === st.meta.sym ? st.gex.note : 'loading...', C.axis);
        if (O.lgIndValues !== false && !c.ind.hidden) for (const l of c.out.leg || []) { const v = l.data[i]; if (v != null) seg(fmt(v, dec), '#cbd5e1'); }
        iconRow(ctx, x, y, c.ind, [c.ind.hidden ? 'eyeoff' : 'eye', 'gear', 'x'], y - 8, 16);
      }
      y += 17; x = 8;   // collapse / expand the indicator list
      icon(ctx, st.legendMin ? 'right' : 'down', 6, y, true); st.g.legendBtns.push({ x: 5, y: y - 8, w: 18, h: 16, act: 'legend' });
      if (st.legendMin) { ctx.fillStyle = C.axis; ctx.fillText(`${ov.length} indicator${ov.length > 1 ? 's' : ''}`, 28, y); }
    }
  }

  // ============================================================ drawings
  const FIB = [[0, '#94a3b8'], [.236, '#ef4444'], [.382, '#f59e0b'], [.5, '#22c55e'], [.618, '#06b6d4'], [.786, '#3b82f6'], [1, '#94a3b8'], [1.618, '#a855f7']];
  function handlesOf(dr) {
    const g = st.g, P = dr.pts.map(q => ({ x: g.X(iOf(q.t)), y: g.Y(q.p) }));
    if (dr.type === 'long' || dr.type === 'short') {
      const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x);
      return [{ x: x0, y: P[0].y, k: 'entry' }, { x: x0, y: P[1].y, k: 'target' }, { x: x0, y: P[2].y, k: 'stop' }, { x: x1, y: P[0].y, k: 'width' }];
    }
    if (dr.type === 'hline') return [{ x: Math.min(g.pw - 30, Math.max(30, P[0].x)), y: P[0].y, k: 0 }];
    if (dr.type === 'vline') return [{ x: P[0].x, y: g.mainH / 2, k: 0 }];
    return P.map((p, k) => ({ ...p, k }));
  }
  function applyHandle(dr, k, np, orig) {
    if (k === 'entry') { dr.pts[0] = { t: dr.pts[0].t, p: np.p }; }
    else if (k === 'target') dr.pts[1] = { t: dr.pts[1].t, p: np.p };
    else if (k === 'stop') dr.pts[2] = { t: dr.pts[2].t, p: np.p };
    else if (k === 'width') { dr.pts[1] = { t: np.t, p: dr.pts[1].p }; dr.pts[2] = { t: np.t, p: dr.pts[2].p }; }
    else if (dr.type === 'hline') dr.pts[0] = { t: dr.pts[0].t, p: np.p };
    else if (dr.type === 'vline') dr.pts[0] = { t: np.t, p: dr.pts[0].p };
    else dr.pts[k] = np;
  }
  function drawShape(ctx, dr, selected, hovered) {
    const g = st.g, dec = st.meta.dec ?? 2, col = dr.color || C.amber;
    const pt = k => ({ x: g.X(iOf(dr.pts[k].t)), y: g.Y(dr.pts[k].p) });
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = dr.width || 1.5; ctx.setLineDash(DASH[dr.dash] || []);
    const a = pt(0), b = dr.pts[1] ? pt(1) : null;
    const handles = [];
    switch (dr.type) {
      case 'trend': ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); break;
      case 'ray': { const dx = b.x - a.x, dy = b.y - a.y, k = dx === 0 ? 1 : (dx > 0 ? (g.pw - a.x) / dx : -a.x / dx); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + dx * Math.max(k, 1), a.y + dy * Math.max(k, 1)); ctx.stroke(); break; }
      case 'hline': ctx.beginPath(); ctx.moveTo(0, a.y); ctx.lineTo(g.pw, a.y); ctx.stroke(); if (dr.alert) { ctx.setLineDash([]); ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(dr.alertDone ? 'ALERT (triggered)' : 'ALERT', 6, a.y - 6); ctx.font = FONT; } break;
      case 'hray': ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(g.pw, a.y); ctx.stroke(); break;
      case 'extended': { const dx = b.x - a.x || 1e-6, k0 = -a.x / dx, k1 = (g.pw - a.x) / dx; ctx.beginPath(); ctx.moveTo(a.x + dx * k0, a.y + (b.y - a.y) * k0); ctx.lineTo(a.x + dx * k1, a.y + (b.y - a.y) * k1); ctx.stroke(); break; }
      case 'arrow': { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); const an = Math.atan2(b.y - a.y, b.x - a.x), L = 12 + (dr.width || 1.5) * 2; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - L * Math.cos(an - .45), b.y - L * Math.sin(an - .45)); ctx.lineTo(b.x - L * Math.cos(an + .45), b.y - L * Math.sin(an + .45)); ctx.closePath(); ctx.fill(); break; }
      case 'vline': ctx.beginPath(); ctx.moveTo(a.x, 0); ctx.lineTo(a.x, g.h - g.B); ctx.stroke(); break;
      case 'rect': ctx.globalAlpha = .12; ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); ctx.globalAlpha = 1; ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); break;
      case 'channel': {
        const c = dr.pts[2] ? pt(2) : b, off = c.y - (a.y + (b.y - a.y) * ((c.x - a.x) / ((b.x - a.x) || 1)));
        ctx.globalAlpha = .1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y + off); ctx.lineTo(a.x, a.y + off); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(a.x, a.y + off); ctx.lineTo(b.x, b.y + off); ctx.stroke();
        ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(a.x, a.y + off / 2); ctx.lineTo(b.x, b.y + off / 2); ctx.stroke(); ctx.setLineDash([]);
        break;
      }
      case 'fib': {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x) + 60, p0 = dr.pts[0].p, p1 = dr.pts[1].p;
        FIB.forEach(([lv, fc], k) => {
          const p = p1 + (p0 - p1) * lv, y = g.Y(p);
          if (k) { const yp = g.Y(p1 + (p0 - p1) * FIB[k - 1][0]); ctx.fillStyle = fc; ctx.globalAlpha = .06; ctx.fillRect(x0, Math.min(y, yp), x1 - x0, Math.abs(y - yp)); ctx.globalAlpha = 1; }
          ctx.strokeStyle = fc; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
          ctx.fillStyle = fc; ctx.textAlign = 'right'; ctx.fillText(`${lv} (${fmt(p, dec)})`, x0 - 4, y);
        });
        ctx.setLineDash([3, 3]); ctx.strokeStyle = '#64748b'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); break;
      }
      case 'text': {
        const fs = dr.size || 12; ctx.setLineDash([]); ctx.font = `bold ${fs}px ` + FONT.split(' ').slice(1).join(' '); const tw = ctx.measureText(dr.text).width;
        ctx.fillStyle = 'rgba(10,14,20,.85)'; ctx.fillRect(a.x - 4, a.y - fs * .85, tw + 8, fs * 1.7); ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(dr.text, a.x, a.y); ctx.font = FONT; break;
      }
      case 'long': case 'short': {
        const c = pt(2), x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), e = dr.pts[0].p, tg = dr.pts[1].p, sl = dr.pts[2].p;
        ctx.fillStyle = 'rgba(34,197,94,.16)'; ctx.fillRect(x0, Math.min(a.y, b.y), x1 - x0, Math.abs(b.y - a.y));
        ctx.fillStyle = 'rgba(239,68,68,.16)'; ctx.fillRect(x0, Math.min(a.y, c.y), x1 - x0, Math.abs(c.y - a.y));
        ctx.strokeStyle = '#cbd5e1'; ctx.beginPath(); ctx.moveTo(x0, a.y); ctx.lineTo(x1, a.y); ctx.stroke();
        const rr = Math.abs(tg - e) / (Math.abs(e - sl) || 1), pv = st.meta.pointValue;
        const lab = (y, t, cl) => { ctx.font = FONT; const tw = ctx.measureText(t).width + 10; ctx.fillStyle = cl; ctx.fillRect((x0 + x1) / 2 - tw / 2, y - 9, tw, 18); ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.fillText(t, (x0 + x1) / 2, y); };
        const dT = tg - e, dS = sl - e;
        lab(b.y + (b.y < a.y ? -12 : 12), `Target ${fmt(dT, dec)} (${(dT / e * 100).toFixed(2)}%)${pv ? ' $' + fmt(Math.abs(dT) * pv, 0) : ''}`, '#22c55e');
        lab(c.y + (c.y > a.y ? 12 : -12), `Stop ${fmt(dS, dec)} (${(dS / e * 100).toFixed(2)}%)${pv ? ' $' + fmt(Math.abs(dS) * pv, 0) : ''}`, '#ef4444');
        lab(a.y, `${dr.type.toUpperCase()} ${fmt(e, dec)} · R:R ${rr.toFixed(2)}`, '#cbd5e1');
        break;
      }
      case 'measure': {
        const dp = dr.pts[1].p - dr.pts[0].p, bars = Math.round(iOf(dr.pts[1].t) - iOf(dr.pts[0].t)), upm = dp >= 0;
        ctx.fillStyle = upm ? 'rgba(59,130,246,.18)' : 'rgba(239,68,68,.18)'; ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        const t = `${fmt(dp, dec)} (${(dp / dr.pts[0].p * 100).toFixed(2)}%)  ${bars} bars`, tw = ctx.measureText(t).width + 12;
        ctx.fillStyle = upm ? '#2563eb' : '#dc2626'; ctx.fillRect((a.x + b.x) / 2 - tw / 2, (upm ? Math.min(a.y, b.y) - 24 : Math.max(a.y, b.y) + 6), tw, 18);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(t, (a.x + b.x) / 2, (upm ? Math.min(a.y, b.y) - 15 : Math.max(a.y, b.y) + 15)); return;
      }
      default: drawExtra(ctx, dr, a, b, col, pt);
    }
    ctx.setLineDash([]);
    if (dr.locked && selected) { ctx.fillStyle = C.amber; ctx.font = 'bold 10px sans-serif'; ctx.fillText('LOCKED', a.x + 8, a.y - 8); ctx.font = FONT; }
    if (selected || hovered) for (const hd of handlesOf(dr)) {
      ctx.globalAlpha = selected ? 1 : .55; ctx.fillStyle = C.bg; ctx.strokeStyle = hd.k === 'width' ? '#e6edf3' : C.amber; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(hd.x, hd.y, selected ? 5 : 4, 0, 7); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1;
  }
  const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy; let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  function hit(m) {
    if (st.hidden || st.locked) return null; const g = st.g;
    for (let k = st.drawings.length - 1; k >= 0; k--) {
      const dr = st.drawings[k], P = dr.pts.map(q => ({ x: g.X(iOf(q.t)), y: g.Y(q.p) }));
      if (dr === st.sel || dr === st.hover) for (const hd of handlesOf(dr)) if (Math.hypot(m.x - hd.x, m.y - hd.y) < 10) return { dr, handle: hd.k };
      const [a, b] = P; let on = false;
      switch (dr.type) {
        case 'trend': on = segDist(m, a, b) < 6; break;
        case 'ray': on = segDist(m, a, { x: a.x + (b.x - a.x) * 50, y: a.y + (b.y - a.y) * 50 }) < 6; break;
        case 'hline': on = Math.abs(m.y - a.y) < 6; break;
        case 'hray': on = Math.abs(m.y - a.y) < 6 && m.x > a.x - 6; break;
        case 'arrow': on = segDist(m, a, b) < 6; break;
        case 'extended': { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; on = Math.abs((m.x - a.x) * dy - (m.y - a.y) * dx) / L < 6; break; }
        case 'vline': on = Math.abs(m.x - a.x) < 6; break;
        case 'text': on = m.x > a.x - 4 && m.x < a.x + 9 * dr.text.length && Math.abs(m.y - a.y) < 11; break;
        case 'channel': { const off = P[2].y - (a.y + (b.y - a.y) * ((P[2].x - a.x) / ((b.x - a.x) || 1))); on = segDist(m, a, b) < 6 || segDist(m, { x: a.x, y: a.y + off }, { x: b.x, y: b.y + off }) < 6; break; }
        case 'long': case 'short': { const ys = P.map(q => q.y); on = m.x > Math.min(a.x, b.x) && m.x < Math.max(a.x, b.x) && m.y > Math.min(...ys) && m.y < Math.max(...ys); break; }
        case 'cross': on = Math.abs(m.x - a.x) < 6 || Math.abs(m.y - a.y) < 6; break;
        case 'buymark': case 'sellmark': on = Math.abs(m.x - a.x) < 12 && Math.abs(m.y - a.y) < 16; break;
        case 'callout': { const w2 = 9 * (dr.text || '').length + 12; on = (m.x > a.x + 14 && m.x < a.x + 14 + w2 && m.y > a.y - 44 && m.y < a.y - 16) || Math.hypot(m.x - a.x, m.y - a.y) < 8; break; }
        case 'avwap': { const s = avwapSeries(dr); if (!s) break; const i = Math.round(st.g.iAt(m.x)) - s.i0; on = i >= 0 && i < s.v.length && Math.abs(st.g.Y(s.v[i]) - m.y) < 6; break; }
        case 'zone': on = m.x > Math.min(a.x, b.x) - 4 && m.y > Math.min(a.y, b.y) - 4 && m.y < Math.max(a.y, b.y) + 4; break;
        case 'timeband': on = m.x > Math.min(a.x, b.x) - 4 && m.x < Math.max(a.x, b.x) + 4; break;
        case 'pitchfork': case 'triangle': case 'abcd': case 'fibext': { const xs = P.map(q => q.x), ys = P.map(q => q.y); on = m.x > Math.min(...xs) - 5 && m.x < Math.max(...xs) + (dr.type === 'pitchfork' || dr.type === 'fibext' ? 400 : 5) && m.y > Math.min(...ys) - 5 && m.y < Math.max(...ys) + 5; break; }
        case 'fanlines': on = m.x > a.x - 4 && Math.abs(m.y - a.y) < Math.abs(b.y - a.y) * (m.x - a.x) / ((b.x - a.x) || 1) * 1.2 + 8 && m.y > Math.min(a.y, b.y) - 20 - Math.abs(b.y - a.y) && m.y < Math.max(a.y, b.y) + 20 + Math.abs(b.y - a.y); break;
        default: on = m.x > Math.min(a.x, b.x) - 4 && m.x < Math.max(a.x, b.x) + (dr.type === 'fib' ? 60 : 4) && m.y > Math.min(a.y, b.y) - 4 && m.y < Math.max(a.y, b.y) + 4;
      }
      if (on) return { dr, handle: -1 };
    }
    return null;
  }
  // Hold SHIFT while drawing a line: it snaps to horizontal, vertical or 45 degrees.
  const SNAP_TYPES = new Set(['trend', 'ray', 'extended', 'arrow', 'hray', 'measure', 'fanlines', 'gannbox', 'regchan']);
  function snapM(m, a) {
    const g = st.g, ax = g.X(iOf(a.t)), ay = g.Y(a.p), dx = m.x - ax, dy = m.y - ay, adx = Math.abs(dx), ady = Math.abs(dy);
    if (ady < adx * .4142) return { x: m.x, y: ay };
    if (adx < ady * .4142) return { x: ax, y: m.y };
    return { x: m.x, y: ay + Math.sign(dy) * adx };
  }
  function ptAt(m) {
    const g = st.g, d = st.d, n = d.c.length; let i = Math.round(g.iAt(m.x)), p = g.P(m.y);
    if (st.ctrl && n) { let best = null, bd = 60; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) for (const v of [d.h[j], d.l[j], d.o[j], d.c[j]]) { const dd = Math.hypot(g.X(j) - m.x, g.Y(v) - m.y); if (dd < bd) { bd = dd; best = { j, v }; } } if (best) return { t: tOf(best.j), p: best.v }; }
    if (st.magnet && i >= 0 && i < n) { let best = null, bd = 18; for (const v of [d.o[i], d.h[i], d.l[i], d.c[i]]) { const dd = Math.abs(g.Y(v) - m.y); if (dd < bd) { bd = dd; best = v; } } if (best != null) p = best; }
    return { t: tOf(i), p };
  }
  const NPTS = { ellipse: 2, triangle: 3, pitchfork: 3, fanlines: 2, fibext: 3, zone: 2, timeband: 2, cross: 1, regchan: 2, avwap: 1, gannbox: 2, abcd: 4, buymark: 1, sellmark: 1, callout: 1, trend: 2, ray: 2, extended: 2, arrow: 2, rect: 2, fib: 2, channel: 3, long: 2, short: 2, measure: 2, hline: 1, hray: 1, vline: 1, text: 1 };
  const DASH = { dashed: [7, 5], dotted: [2, 4] };

  // ---------------- extra drawing tools (original implementations)
  // anchored VWAP: volume-weighted average price from the clicked bar to the last bar, with +-1 sigma bands
  function avwapSeries(dr) {
    const d = st.d; if (!d || !dr.pts[0]) return null; const n = d.c.length;
    const i0 = Math.max(0, Math.min(n - 1, Math.round(iOf(dr.pts[0].t)))), key = n + ':' + i0 + ':' + d.c[n - 1];
    if (dr._k === key && dr._s) return dr._s;
    let sv = 0, spv = 0, spp = 0; const v = [], sd = [];
    for (let i = i0; i < n; i++) {
      const w = (d.v && d.v[i] > 0) ? d.v[i] : 1, tp = (d.h[i] + d.l[i] + d.c[i]) / 3;
      sv += w; spv += w * tp; spp += w * tp * tp; const m = spv / sv; v.push(m); sd.push(Math.sqrt(Math.max(0, spp / sv - m * m)));
    }
    Object.defineProperty(dr, '_k', { value: key, writable: true, enumerable: false }); Object.defineProperty(dr, '_s', { value: { i0, v, sd }, writable: true, enumerable: false });
    return dr._s;
  }
  function regression(i0, i1) {
    const c = st.d.c, n = i1 - i0 + 1; let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = i0; i <= i1; i++) { sx += i; sy += c[i]; sxx += i * i; sxy += i * c[i]; }
    const den = n * sxx - sx * sx || 1, b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n; let se = 0, st2 = 0; const my = sy / n;
    for (let i = i0; i <= i1; i++) { const e = c[i] - (a + b * i); se += e * e; st2 += (c[i] - my) ** 2; }
    return { a, b, sd: Math.sqrt(se / n), r2: st2 ? 1 - se / st2 : 0 };
  }
  function drawExtra(ctx, dr, a, b, col, pt) {
    const g = st.g, dec = st.meta.dec ?? 2, d = st.d, n = d.c.length;
    const p2 = dr.pts[2] ? pt(2) : null, p3 = dr.pts[3] ? pt(3) : null;
    const wash = al => { ctx.globalAlpha = al; ctx.fill(); ctx.globalAlpha = 1; };
    const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
    const label = (txt, x, y, bg, al = 'left') => { ctx.font = FONT; const w = ctx.measureText(txt).width + 8; const x0 = al === 'left' ? x : al === 'right' ? x - w : x - w / 2; ctx.fillStyle = bg; ctx.fillRect(x0, y - 8, w, 16); ctx.fillStyle = '#000'; ctx.textAlign = 'left'; ctx.fillText(txt, x0 + 4, y); };
    const H = g.mainH;
    switch (dr.type) {
      case 'ellipse': ctx.beginPath(); ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(.5, Math.abs(b.x - a.x) / 2), Math.max(.5, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2); wash(.1); ctx.stroke(); break;
      case 'triangle': ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); if (p2) ctx.lineTo(p2.x, p2.y); ctx.closePath(); wash(.12); ctx.stroke(); break;
      case 'pitchfork': {
        if (!p2) { line(a.x, a.y, b.x, b.y); break; }
        const mx = (b.x + p2.x) / 2, my = (b.y + p2.y) / 2, vx = mx - a.x, vy = my - a.y;
        const K = vx > 1e-6 ? Math.max(1, (g.pw - Math.min(a.x, b.x, p2.x)) / vx) : 1;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + vx * K, b.y + vy * K); ctx.lineTo(p2.x + vx * K, p2.y + vy * K); ctx.lineTo(p2.x, p2.y); ctx.closePath(); wash(.08);
        line(a.x, a.y, a.x + vx * K, a.y + vy * K); line(b.x, b.y, b.x + vx * K, b.y + vy * K); line(p2.x, p2.y, p2.x + vx * K, p2.y + vy * K);
        ctx.setLineDash([3, 3]); line(b.x, b.y, p2.x, p2.y); line(a.x, a.y, mx, my); ctx.setLineDash([]); break;
      }
      case 'fanlines': {
        [[.382, '#ef4444'], [.5, '#22c55e'], [.618, '#06b6d4'], [.786, '#3b82f6'], [1, '#94a3b8']].forEach(([r0, c0]) => {
          const ty = a.y + (b.y - a.y) * r0, dx = b.x - a.x || 1e-6, k = Math.max(1, (g.pw - a.x) / dx); ctx.strokeStyle = c0; line(a.x, a.y, a.x + dx * k, a.y + (ty - a.y) * k);
          ctx.fillStyle = c0; ctx.textAlign = 'left'; ctx.fillText(String(r0), b.x + 3, ty);
        }); break;
      }
      case 'fibext': {
        if (!p2) { ctx.setLineDash([3, 3]); line(a.x, a.y, b.x, b.y); break; }
        const A = dr.pts[0].p, B = dr.pts[1].p, Cc = dr.pts[2].p, x0 = p2.x;
        ctx.setLineDash([3, 3]); ctx.strokeStyle = '#64748b'; line(a.x, a.y, b.x, b.y); line(b.x, b.y, p2.x, p2.y); ctx.setLineDash([]);
        [[0, '#94a3b8'], [.618, '#06b6d4'], [1, '#22c55e'], [1.272, '#f59e0b'], [1.618, '#ef4444'], [2, '#a855f7'], [2.618, '#ec4899']].forEach(([lv, c0]) => {
          const p = Cc + (B - A) * lv, y = g.Y(p); ctx.strokeStyle = c0; ctx.lineWidth = 1; line(x0, y, g.pw, y); ctx.fillStyle = c0; ctx.textAlign = 'right'; ctx.fillText(`${lv} (${fmt(p, dec)})`, g.pw - 4, y - 6);
        }); break;
      }
      case 'zone': {
        const top = Math.min(a.y, b.y), bot = Math.max(a.y, b.y), x0 = Math.min(a.x, b.x);
        ctx.save(); ctx.globalAlpha = .1; ctx.fillRect(x0, top, Math.max(0, g.pw - x0), bot - top); ctx.restore();
        ctx.strokeRect(x0, top, Math.max(0, g.pw - x0), bot - top);
        ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(`${fmt(Math.max(dr.pts[0].p, dr.pts[1].p), dec)} - ${fmt(Math.min(dr.pts[0].p, dr.pts[1].p), dec)}`, x0 + 6, top + 12); break;
      }
      case 'timeband': { const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x); ctx.save(); ctx.globalAlpha = .12; ctx.fillRect(x0, 0, x1 - x0, H); ctx.restore(); line(x0, 0, x0, H); line(x1, 0, x1, H);
        const bars = Math.round(Math.abs(iOf(dr.pts[1].t) - iOf(dr.pts[0].t))); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(bars + ' bars', (x0 + x1) / 2, 12); break; }
      case 'cross': line(0, a.y, g.pw, a.y); line(a.x, 0, a.x, H); ctx.beginPath(); ctx.arc(a.x, a.y, 3, 0, 7); ctx.fill(); break;
      case 'regchan': {
        const ia = Math.round(Math.min(iOf(dr.pts[0].t), iOf(dr.pts[1].t))), ib = Math.round(Math.max(iOf(dr.pts[0].t), iOf(dr.pts[1].t)));
        const i0 = Math.max(0, ia), i1 = Math.min(n - 1, ib); if (i1 - i0 < 2) { line(a.x, a.y, b.x, b.y); break; }
        const R = regression(i0, i1), y = (i, k) => g.Y(R.a + R.b * i + k * R.sd);
        ctx.beginPath(); ctx.moveTo(g.X(i0), y(i0, 2)); ctx.lineTo(g.X(i1), y(i1, 2)); ctx.lineTo(g.X(i1), y(i1, -2)); ctx.lineTo(g.X(i0), y(i0, -2)); ctx.closePath(); wash(.07);
        line(g.X(i0), y(i0, 0), g.X(i1), y(i1, 0)); line(g.X(i0), y(i0, 2), g.X(i1), y(i1, 2)); line(g.X(i0), y(i0, -2), g.X(i1), y(i1, -2));
        ctx.setLineDash([4, 3]); line(g.X(i0), y(i0, 1), g.X(i1), y(i1, 1)); line(g.X(i0), y(i0, -1), g.X(i1), y(i1, -1)); ctx.setLineDash([]);
        ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(`slope ${R.b >= 0 ? '+' : ''}${fmt(R.b, dec)}/bar · R² ${R.r2.toFixed(2)} · ±2σ ${fmt(2 * R.sd, dec)}`, g.X(i0) + 4, y(i0, 2) - 6); break;
      }
      case 'avwap': {
        const s = avwapSeries(dr); if (!s) break; const X = k => g.X(s.i0 + k);
        const path = m => { ctx.beginPath(); s.v.forEach((v, k) => { const yy = g.Y(v + m * s.sd[k]); k ? ctx.lineTo(X(k), yy) : ctx.moveTo(X(k), yy); }); ctx.stroke(); };
        path(0); ctx.setLineDash([3, 3]); ctx.globalAlpha = .6; path(1); path(-1); ctx.globalAlpha = 1; ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(a.x, g.Y(s.v[0]), 3.5, 0, 7); ctx.fill(); ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText('AVWAP ' + fmt(s.v[s.v.length - 1], dec), a.x + 6, g.Y(s.v[0]) - 8); break;
      }
      case 'gannbox': {
        const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        ctx.save(); ctx.globalAlpha = .06; ctx.fillRect(x0, y0, w, h); ctx.restore(); ctx.strokeRect(x0, y0, w, h);
        ctx.globalAlpha = .55; [1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 7 / 8].forEach(f => { line(x0 + w * f, y0, x0 + w * f, y0 + h); line(x0, y0 + h * f, x0 + w, y0 + h * f); });
        ctx.globalAlpha = 1; line(x0, y0, x0 + w, y0 + h); line(x0, y0 + h, x0 + w, y0); line(x0, y0 + h / 2, x0 + w, y0 + h / 2); break;
      }
      case 'abcd': {
        const P = [a, b, p2, p3].filter(Boolean); ctx.beginPath(); P.forEach((q, k) => k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke();
        P.forEach((q, k) => { ctx.fillStyle = col; ctx.textAlign = 'center'; const up = k % 2 === (dr.pts[1].p > dr.pts[0].p ? 1 : 0); ctx.fillText('ABCD'[k], q.x, q.y + (up ? -10 : 12)); });
        if (p2) { const ab = dr.pts[1].p - dr.pts[0].p, bc = dr.pts[2].p - dr.pts[1].p; ctx.fillStyle = '#94a3b8'; ctx.fillText(`BC ${(Math.abs(bc / ab) * 100).toFixed(1)}% of AB`, (b.x + p2.x) / 2, (b.y + p2.y) / 2 + (bc < 0 ? 14 : -8)); }
        if (p3) { const ab = dr.pts[1].p - dr.pts[0].p, cd = dr.pts[3].p - dr.pts[2].p; ctx.fillStyle = '#94a3b8'; ctx.fillText(`CD ${(Math.abs(cd / ab) * 100).toFixed(1)}% of AB`, (p2.x + p3.x) / 2, (p2.y + p3.y) / 2 + (cd < 0 ? 14 : -8)); }
        ctx.setLineDash([3, 3]); if (p2) line(a.x, a.y, p2.x, p2.y); if (p3) line(b.x, b.y, p3.x, p3.y); ctx.setLineDash([]); break;
      }
      case 'buymark': case 'sellmark': {
        const up = dr.type === 'buymark', s = 9, y = a.y + (up ? 6 : -6); ctx.beginPath();
        if (up) { ctx.moveTo(a.x, y); ctx.lineTo(a.x - s, y + 14); ctx.lineTo(a.x + s, y + 14); } else { ctx.moveTo(a.x, y); ctx.lineTo(a.x - s, y - 14); ctx.lineTo(a.x + s, y - 14); }
        ctx.closePath(); ctx.fill(); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(up ? 'BUY' : 'SELL', a.x, up ? y + 26 : y - 21); break;
      }
      case 'callout': {
        const txt = dr.text || '', w = ctx.measureText(txt).width + 12, bx = a.x + 14, by = a.y - 44;
        ctx.fillStyle = 'rgba(10,14,20,.9)'; ctx.fillRect(bx, by, w, 26); ctx.strokeRect(bx, by, w, 26); line(a.x, a.y, bx, by + 26);
        ctx.beginPath(); ctx.arc(a.x, a.y, 3, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.textAlign = 'left'; ctx.fillText(txt, bx + 6, by + 14); break;
      }
    }
    ctx.lineWidth = dr.width || 1.5;
  }
  // gamma / key levels pushed in from outside (see futures.js)
  const LV_COL = { resistance: '#ef4444', support: '#22c55e', flip: '#f59e0b', magnet: '#a855f7', pos: '#4ade80', neg: '#f87171', level: '#06b6d4' };
  const MAJOR = ['resistance', 'support', 'flip', 'magnet'];
  const gexOk = () => !!st.gex && st.gex.sym === st.meta.sym && st.gex.list.length > 0;
  function shownLevels() {   // the "Gamma levels" indicator (own style) and what the LEVELS button adds; a level is never drawn twice
    const inds = gexOk() ? st.comp.filter(x => x.ind.kind === 'gex' && !x.ind.hidden).map(x => x.ind) : [], out = [];
    for (const ind of inds.slice(0, 1)) { const s = ind.s || {}; for (const lv of st.gex.list) { const o = s[lv.kind] || {}; if (!o.off) out.push({ ...lv, color: o.c, width: o.w, dash: o.d && DASHES[o.d], notag: !!(s.tag && s.tag.off), own: true }); } }
    if (st.showLevels) out.push(...(inds.length ? st.levels.filter(lv => !GNAMES[lv.kind]) : st.levels));
    return out;
  }
  function drawLevels(ctx, pw, Y, mainH) {
    const all = shownLevels(); if (!all.length) return; ctx.save(); ctx.font = '600 10px ' + FONT.split(' ').slice(1).join(' '); ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    const items = [];
    for (const lv of all) { const y = Y(lv.price); if (!(y > 4 && y < mainH - 4)) continue; const c = lv.color || LV_COL[lv.kind] || '#06b6d4', major = MAJOR.includes(lv.kind); items.push({ lv, y, c, major }); }
    for (const it of items) { ctx.strokeStyle = it.c; ctx.lineWidth = it.lv.width || (it.major ? 1.1 : .8); ctx.setLineDash(it.lv.dash || (it.major ? [7, 5] : [2, 5])); ctx.globalAlpha = it.major ? .6 : .35; ctx.beginPath(); ctx.moveTo(0, it.y); ctx.lineTo(pw, it.y); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.setLineDash([]); let prev = -99;
    for (const it of items.filter(x => x.major && !x.lv.notag).sort((a, b) => a.y - b.y)) {   // tags on the right edge, only for the main levels, never overlapping
      const y = Math.max(it.y, prev + 15); prev = y; const t = `${it.lv.label} ${fmt(it.lv.price, st.meta.dec ?? 2)}`, w = ctx.measureText(t).width + 10;
      ctx.fillStyle = it.c; ctx.globalAlpha = .92; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(pw - w - 4, y - 7, w, 14, 7) : ctx.rect(pw - w - 4, y - 7, w, 14); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = '#04121c'; ctx.fillText(t, pw - 9, y + .5);
    }
    ctx.restore();
  }

  // ============================================================ events
  function sepAt(m) { const g = st.g; if (!g || !g.paneTops || m.x >= g.pw) return -1; return g.paneTops.findIndex(t => Math.abs(m.y - t) <= 4); }
  function legendAction(b) {
    const ind = b.ind;
    if (b.act === 'legend') { st.legendMin = !st.legendMin; LS.set('qt.legendMin', st.legendMin); req(); return; }
    if (b.act === 'eye' || b.act === 'eyeoff') ind.hidden = !ind.hidden;
    else if (b.act === 'down' || b.act === 'up') ind.min = !ind.min;
    else if (b.act === 'gear') { openIndSet(ind); return; }
    else if (b.act === 'x') { st.inds.splice(st.inds.indexOf(ind), 1); recompute(); }
    saveInds(); if (st.indEl.classList.contains('on')) buildIndPanel(st.indEl); req();
  }
  function zone(m) { const g = st.g; if (!g) return 'none'; if (m.x >= g.pw) return m.y < g.mainH ? 'paxis' : 'none'; if (m.y >= g.h - g.B) return 'taxis'; return m.y < g.mainH ? 'main' : 'pane'; }
  const pos = e => { const r = st.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function bind(cv) {
    cv.addEventListener('mousedown', e => {
      if (e.button !== 0) return; st.ctrl = e.ctrlKey || e.metaKey; const m = pos(e), z = zone(m), g = st.g, v = st.view; st.mouse = m;
      if (RP.picking) { if (z === 'main' && g.iAt) pickAt(g.iAt(m.x)); return; }
      const lb = (g.legendBtns || []).find(b => m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h);
      if (lb) { legendAction(lb); return; }
      const sep = sepAt(m); if (sep >= 0) { const top = g.paneTops[sep]; st.drag = { type: 'pane', k: sep, ind: g.panes[sep].ind, bottom: top + g.paneHs[sep] }; return; }
      if (g.latestBtn) { const [bx, by, bw2, bh] = g.latestBtn; if (m.x > bx && m.x < bx + bw2 && m.y > by && m.y < by + bh) { goLatest(); return; } }
      if (z === 'paxis') { if (v.ymode !== 'manual') { v.ymode = 'manual'; } st.drag = { type: 'yscale', y0: m.y, lo: v.lo, hi: v.hi }; return; }
      if (z === 'taxis') { st.drag = { type: 'xscale', x0: m.x, bw: v.bw, anchor: v.end }; return; }
      if (z === 'main' && st.tool !== 'cursor') { clickTool(m); return; }
      if (st.measure && !st.creating) st.measure = null;
      if (z === 'main') {
        const h = hit(m);
        const ex = extHit(m);
        if (ex) { if (ex.close) { st.ext.onCancel && st.ext.onCancel(ex.id); req(); return; } if (ex.drag) { st.drag = { type: 'ext', id: ex.id, price: ex.price }; req(); return; } }
        if (h && h.dr.locked) { st.sel = h.dr; req(); return; }
        if (h) { st.sel = h.dr; st.drag = { type: h.handle !== -1 ? 'handle' : 'move', dr: h.dr, k: h.handle, m0: m, orig: h.dr.pts.map(q => ({ ...q, i: iOf(q.t) })) }; req(); return; }
        st.sel = null;
      }
      st.drag = { type: 'pan', x0: m.x, y0: m.y, end: v.end, lo: v.lo, hi: v.hi }; cv.style.cursor = 'grabbing'; req();
    });
    window.addEventListener('mousemove', e => {
      if (!st.cv || !st.g) return; const m = pos(e), dg = st.drag, v = st.view, g = st.g;
      if (!dg && (m.x < 0 || m.y < 0 || m.x > g.w || m.y > g.h)) { if (st.mouse) { st.mouse = null; req(); } return; }
      st.mouse = m; st.shift = e.shiftKey; st.ctrl = e.ctrlKey || e.metaKey;
      if (dg) {
        if (dg.type === 'pan') { v.end = dg.end - (m.x - dg.x0) / v.bw; if (v.ymode === 'manual') { const dp = (m.y - dg.y0) / (g.mainH - 10) * (dg.hi - dg.lo); v.lo = dg.lo + dp; v.hi = dg.hi + dp; } }
        else if (dg.type === 'yscale') { const f = Math.exp((m.y - dg.y0) * .006), mid = (dg.lo + dg.hi) / 2, half = (dg.hi - dg.lo) / 2 * f; v.lo = mid - half; v.hi = mid + half; }
        else if (dg.type === 'ext') { dg.price = g.P(m.y); }
        else if (dg.type === 'pane') { dg.ind.min = false; dg.ind.h = Math.max(40, Math.min(g.h - g.B - 110, dg.bottom - m.y)); }
        else if (dg.type === 'xscale') { const f = Math.exp(-(m.x - dg.x0) * .006); v.bw = Math.max(.8, Math.min(60, dg.bw * f)); }
        else if ((dg.type === 'move' || dg.type === 'handle') && !st.locked) {
          const di = (m.x - dg.m0.x) / v.bw, dp = g.P(m.y) - g.P(dg.m0.y), dr = dg.dr;
          if (dg.type === 'move') dr.pts = dg.orig.map(q => ({ t: tOf(Math.round(q.i + di)), p: q.p + dp }));
          else {
            const o = SNAP_TYPES.has(dr.type) && st.shift && dr.pts.length === 2 && (dg.k === 0 || dg.k === 1) ? dr.pts[1 - dg.k] : null;
            applyHandle(dr, dg.k, ptAt(o ? snapM(m, o) : m), dg.orig);
          }
        }
      } else if (st.creating) { const cr0 = st.creating, np = ptAt(st.shift && SNAP_TYPES.has(cr0.type) ? snapM(m, cr0.pts[0]) : m), k = lastIdx(st.creating); st.creating.pts[k] = np; if (st.creating.type === 'long' || st.creating.type === 'short') updPos(st.creating); }
      if (!dg) { const sp = sepAt(m); if (sp !== st.sepHover) { st.sepHover = sp; req(); } if (sp >= 0) { st.cv.style.cursor = 'row-resize'; return; }
        if ((g.legendBtns || []).some(b => m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h)) { st.cv.style.cursor = 'pointer'; req(); return; } }
      if (!dg) { const hv = zone(m) === 'main' && st.tool === 'cursor' && !st.creating ? hit(m) : null; const nh = hv ? hv.dr : null; if (nh !== st.hover) { st.hover = nh; } st.hoverHandle = hv && hv.handle !== -1;
        if (hv) { st.cv.style.cursor = st.hoverHandle ? (hv.handle === 'width' ? 'ew-resize' : hv.handle === 'target' || hv.handle === 'stop' || hv.handle === 'entry' || hv.dr.type === 'hline' ? 'ns-resize' : 'grab') : (hv.dr.locked ? 'not-allowed' : 'move'); req(); return; } }
      if (!dg) { const z = zone(m), ex = z === 'main' && st.tool === 'cursor' && extHit(m); st.cv.style.cursor = z === 'paxis' ? 'ns-resize' : z === 'taxis' ? 'ew-resize' : st.tool !== 'cursor' ? 'crosshair' : ex ? (ex.close ? 'pointer' : ex.drag ? 'ns-resize' : 'default') : (z === 'main' && hit(m)) ? 'pointer' : 'crosshair'; }
      req();
    });
    window.addEventListener('mouseup', () => { if (!st.drag) return; if (st.drag.type === 'pane') saveInds(); if (st.drag.type === 'move' || st.drag.type === 'handle') saveDraw();
      if (st.drag.type === 'ext' && st.ext.onDrag) st.ext.onDrag(st.drag.id, st.drag.price); st.drag = null; if (st.cv) st.cv.style.cursor = 'crosshair'; req(); });
    cv.addEventListener('mouseleave', () => { if (!st.drag) { st.mouse = null; req(); } });
    cv.addEventListener('wheel', e => {
      e.preventDefault(); const m = pos(e), v = st.view, g = st.g, z = zone(m);
      if (z === 'paxis' || (e.ctrlKey && z === 'main')) { if (v.ymode !== 'manual') v.ymode = 'manual'; const f = e.deltaY > 0 ? 1.1 : 1 / 1.1, pm = g.P(m.y); v.lo = pm - (pm - v.lo) * f; v.hi = pm + (v.hi - pm) * f; req(); return; }
      if (e.shiftKey) { v.end += (e.deltaY > 0 ? 1 : -1) * 40 / v.bw * 3; req(); return; }
      const ia = g.iAt(m.x); v.bw = Math.max(.8, Math.min(60, v.bw * (e.deltaY > 0 ? 1 / 1.12 : 1.12))); v.end = ia + (g.pw - m.x) / v.bw; req();
    }, { passive: false });
    cv.addEventListener('dblclick', e => {
      const m = pos(e), z = zone(m);
      if (z === 'paxis') { st.view.ymode = 'auto'; req(); return; }
      if (z === 'taxis') { goLatest(true); return; }
      const h = z === 'main' && hit(m);
      if (h && h.dr.type === 'text') { UI.ask('Text:', h.dr.text).then(t => { if (t != null) { h.dr.text = t; saveDraw(); req(); } }); }
    });
    window.addEventListener('keyup', e => { if (e.key === 'Control' || e.key === 'Meta') { st.ctrl = false; req(); } });
    window.addEventListener('blur', () => { st.ctrl = false; });
    window.addEventListener('keydown', e => {
      if (e.key === 'Control' || e.key === 'Meta') { st.ctrl = true; req(); return; }
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y' || e.key === 'Y')) { e.preventDefault(); if (st.creating && e.key.toLowerCase() === 'z') { st.creating = null; req(); } else histGo(e.key.toLowerCase() === 'y' || e.shiftKey); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { st.drawings = st.drawings.filter(x => x !== st.sel); st.sel = null; saveDraw(); req(); }
      if (e.key === 'Escape') { st.creating = null; st.measure = null; setTool('cursor'); req(); }
      if (e.altKey && (e.key === 'r' || e.key === 'R')) goLatest(true);
      if (e.altKey && !e.ctrlKey) { const k = { t: 'trend', h: 'hline', v: 'vline', f: 'fib', c: 'channel', l: 'long', s: 'short', m: 'measure', x: 'text', p: 'pitchfork', a: 'avwap', z: 'zone' }[e.key.toLowerCase()]; if (k) { e.preventDefault(); setTool(k); } }
    });
    new ResizeObserver(() => { if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; } render(); }).observe(cv);
  }
  const lastIdx = cr => (cr.type === 'long' || cr.type === 'short') ? 1 : cr.pts.length - 1;
  function updPos(dr) { const e = dr.pts[0].p, tg = dr.pts[1].p; dr.pts[2] = { t: dr.pts[1].t, p: e - (tg - e) / 2 }; }
  function clickTool(m) {
    const type = st.tool; let p = ptAt(m);
    if (st.creating && SNAP_TYPES.has(st.creating.type) && st.shift) p = ptAt(snapM(m, st.creating.pts[0]));
    if (!st.creating) {
      const need = NPTS[type];
      if (type === 'text' || type === 'callout') { UI.ask('Text:').then(t => { if (t) { add({ type, pts: [p], text: t, color: type === 'text' ? '#e6edf3' : C.amber }); } }); doneTool(type); return; }
      if (type === 'buymark' || type === 'sellmark') { add({ type, pts: [p], color: type === 'buymark' ? '#22c55e' : '#ef4444', colorFixed: true }); doneTool(type); return; }
      if (need === 1) { add({ type, pts: [p], color: C.amber }); doneTool(type); return; }
      if (type === 'long' || type === 'short') {          // one click = placed and fixed. Drag the handles afterwards.
        const up = type === 'long' ? -1 : 1, tgt = ptAt({ x: m.x, y: m.y + up * 80 }), w = tOf(Math.round(st.g.iAt(m.x)) + 28);
        const dr = { type, pts: [p, { t: w, p: tgt.p }], color: C.amber }; updPos(dr); add(dr); doneTool(type); return;
      }
      st.creating = { type, pts: [p, { ...p }], color: type === 'channel' ? '#3b82f6' : type === 'rect' ? '#a855f7' : C.amber };
      if (type === 'long' || type === 'short') { st.creating.pts[1] = { t: tOf(Math.round(st.g.iAt(m.x)) + 20), p: p.p * (type === 'long' ? 1.004 : .996) }; updPos(st.creating); }
      req(); return;
    }
    const cr = st.creating; cr.pts[lastIdx(cr)] = p;
    if (cr.type === 'long' || cr.type === 'short') updPos(cr);
    if (cr.type !== 'long' && cr.type !== 'short' && cr.pts.length < NPTS[cr.type]) { cr.pts.push({ ...p }); req(); return; }
    st.creating = null;
    if (cr.type === 'measure') { st.measure = cr; setTool('cursor'); req(); return; }
    add(cr); doneTool(cr.type);
  }
  function add(dr) {
    dr.id = Date.now() + Math.random(); const O = opt();
    if (!['text', 'long', 'short', 'fib', 'measure'].includes(dr.type)) { if (!dr.colorFixed && O.drawColor && dr.color !== '#eab308') dr.color = O.drawColor; if (!dr.width) dr.width = O.drawWidth; }
    st.drawings.push(dr); st.sel = dr; saveDraw(); req();
  }
  const doneTool = t => setTool(opt().keepTool ? t : 'cursor');
  function goLatest(resetZoom) { const v = st.view, n = st.d.c.length; if (resetZoom) { v.bw = st.meta.intraday ? 6 : Math.max(2, (st.g.pw - 60) / Math.min(n, 300)); v.ymode = 'auto'; } v.end = n - 1 + (opt().rightBars ?? 10); req(); }

  // ============================================================ external lines (paper orders & positions)
  st.ext = {};
  function extLines() { try { return (st.ext.lines && st.ext.lines(st.meta.sym)) || []; } catch (e) { return []; } }
  function drawExternal(ctx, pw, Y, mainH) {
    const old = st.extBoxes || [], m = st.mouse, boxes = st.g.extBoxes = st.extBoxes = [], tags = st.g.extTags = [], dec = st.meta.dec ?? 2, ls = extLines();
    const dg = st.drag && st.drag.type === 'ext' ? st.drag : null, lead = dg && ls.find(l => l.id === dg.id), dt = lead ? dg.price - lead.price : 0;
    const at = l => l === lead ? dg.price : dg && l.follow != null && l.follow === dg.id ? l.price + dt : l.price;   // stop and target travel with the entry
    const hov = !dg && m && st.tool === 'cursor' && m.x < pw ? old.find(b => Math.abs(m.y - b.y) <= 11 && m.x >= b.x0 && m.x <= b.cx1) || old.find(b => Math.abs(m.y - b.ly) < 4) : null, hot = st.extHot = dg ? dg.id : hov ? hov.id : null;
    const cl = v => Math.max(0, Math.min(mainH, v)), sans = 'Inter,system-ui,sans-serif';
    for (const l of ls) if (l.zone) { const e = ls.find(x => x.id === l.zone.id), a = cl(Y(at(l))), b = cl(Y(e ? at(e) : l.zone.p)); ctx.globalAlpha = .07; ctx.fillStyle = l.color; ctx.fillRect(0, Math.min(a, b), pw, Math.abs(a - b)); ctx.globalAlpha = 1; }
    for (const l of ls) {
      const price = at(l), y = Y(price); if (y < 0 || y > mainH) continue;
      const on = hot === l.id, pos = l.kind === 'position', col = l.color, live = l === lead && l.live ? l.live(price) : l;
      ctx.strokeStyle = col; ctx.lineWidth = on ? 2 : pos ? 1.5 : 1; ctx.setLineDash(pos ? [] : [5, 4]); ctx.beginPath(); ctx.moveTo(0, Math.round(y) + .5); ctx.lineTo(pw, Math.round(y) + .5); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
      // one rounded label: [ coloured name | money | ticks | x ]
      const H = 24, f1 = '700 11px ' + sans, f2 = '600 12px ' + sans, f3 = '500 11px ' + sans, name = l.tag || '', txt = live.text || l.label || '', sub = live.sub || '';
      ctx.font = f1; const w1 = name ? ctx.measureText(name).width + 18 : 0; ctx.font = f2; const w2 = ctx.measureText(txt).width + 18; ctx.font = f3; const w3 = sub ? ctx.measureText(sub).width + 10 : 0;
      const cw = l.cancel ? 24 : 0, tw = w1 + w2 + w3, W = tw + cw, ty = Math.max(H / 2 + 1, Math.min(mainH - H / 2 - 1, pos ? y + 17 : y));   // the position label sits just below its line
      let bx = Math.max(4, pw - W - (pw > 620 ? 150 : 12));
      for (let k = 0; k < 12; k++) { const hit = boxes.find(o => Math.abs(o.y - ty) < H + 1 && bx < o.cx1 + 6 && bx + W > o.x0 - 6); if (!hit) break; bx = hit.x0 - W - 8; }
      ctx.save(); ctx.beginPath(); ctx.roundRect(bx, ty - H / 2, W, H, 7); ctx.fillStyle = '#111'; ctx.fill(); ctx.clip();
      if (w1) { ctx.fillStyle = col; ctx.fillRect(bx, ty - H / 2, w1, H); ctx.fillStyle = '#000'; ctx.font = f1; ctx.textAlign = 'left'; ctx.fillText(name, bx + 9, ty + .5); }
      ctx.textAlign = 'left'; ctx.font = f2; ctx.fillStyle = l.tag && (l.live || pos) ? col : '#f2f2f2'; ctx.fillText(txt, bx + w1 + 9, ty + .5);
      if (w3) { ctx.font = f3; ctx.fillStyle = '#a3a3a3'; ctx.fillText(sub, bx + w1 + w2 - 2, ty + .5); }
      if (cw) { const x = bx + tw + cw / 2, over = m && Math.abs(m.y - ty) <= 11 && m.x >= bx + tw && m.x <= bx + W; if (over) { ctx.fillStyle = '#2e2e2e'; ctx.fillRect(bx + tw, ty - H / 2, cw, H); } ctx.strokeStyle = over ? '#fff' : '#a3a3a3'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 3.5, ty - 3.5); ctx.lineTo(x + 3.5, ty + 3.5); ctx.moveTo(x + 3.5, ty - 3.5); ctx.lineTo(x - 3.5, ty + 3.5); ctx.stroke(); }
      ctx.restore(); ctx.strokeStyle = col; ctx.lineWidth = on ? 2 : 1; ctx.beginPath(); ctx.roundRect(bx + .5, ty - H / 2 + .5, W - 1, H - 1, 7); ctx.stroke(); ctx.lineWidth = 1;
      ctx.font = FONT; tags.push([y, fmt(price, dec), col]);
      boxes.push({ id: l.id, y: ty, ly: y, x0: bx, x1: bx + tw, cx0: bx + tw, cx1: bx + W, drag: !!l.draggable, price: l.price, line: l });
    }
  }
  function drawMarks(ctx, pw, Y, mainH) {
    // entry/exit arrows on the exact candle (x = candle of the fill second, y = the fill price, so they never move): blue up-arrow = buy (under the candle), red down-arrow = sell (over the candle)
    try {
      const marks = (st.ext.marks && st.ext.marks(st.meta.sym)) || [], D = st.d, tt = D.t, n = tt.length, g = st.g;
      for (const m of marks) {
        const ts = m.t / 1000; if (!n || ts < tt[0] || ts >= tt[n - 1] + (st.meta.ivSec || 60)) continue;
        let lo = 0, hi = n - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tt[mid] <= ts) lo = mid; else hi = mid - 1; }
        const x = g.X(lo); if (x < -10 || x > pw + 10) continue;
        const buy = m.side === 'buy', col = buy ? '#3b82f6' : '#ef4444', yy = m.p > 0 ? (buy ? Y(m.p) + 5 : Y(m.p) - 5) : (buy ? Y(D.l[lo]) + 3 : Y(D.h[lo]) - 3), dir = buy ? 1 : -1, L = 9;
        if (yy < 0 || yy > mainH) continue;
        ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(x, yy); ctx.lineTo(x - 3.5, yy + dir * 4.5); ctx.lineTo(x - 1.3, yy + dir * 4.5); ctx.lineTo(x - 1.3, yy + dir * L); ctx.lineTo(x + 1.3, yy + dir * L); ctx.lineTo(x + 1.3, yy + dir * 4.5); ctx.lineTo(x + 3.5, yy + dir * 4.5); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.font = FONT; ctx.lineWidth = 1;
      }
    } catch (e) { }
  }
  function extHit(m) {
    const bs = (st.g && st.g.extBoxes) || [], res = b => ({ id: b.id, drag: b.drag, price: b.price, line: b.line });
    for (const b of bs) if (Math.abs(m.y - b.y) <= 12) { if (b.cx1 > b.cx0 && m.x >= b.cx0 && m.x <= b.cx1) return { id: b.id, close: true, line: b.line }; if (m.x >= b.x0 && m.x <= b.x1) return res(b); }   // labels first, then the lines
    const b = bs.find(b => Math.abs(m.y - b.ly) < 4); return b ? res(b) : null;
  }
  // price alerts on horizontal lines (right-click a line → "Alert when crossed")
  function checkAlerts(prevLast, last) {
    if (prevLast == null) return; let ch = false;
    for (const dr of st.drawings) if (dr.type === 'hline' && dr.alert && !dr.alertDone) {
      const p = dr.pts[0].p;
      if ((prevLast < p && last >= p) || (prevLast > p && last <= p)) { dr.alertDone = true; ch = true; window.UI && UI.toast(`<b>${st.meta.sym}</b> crossed ${fmt(p, st.meta.dec ?? 2)} (now ${fmt(last, st.meta.dec ?? 2)})`, 'warn', 9000); window.SOUND && SOUND.play('alert'); }
    }
    if (ch) saveDraw();
  }

  // ============================================================ right-click menus
  const PALETTE = ['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#06b6d4', '#a855f7', '#ec4899', '#eab308', '#f97316', '#84cc16', '#e6edf3', '#94a3b8'];
  const NAMES = { trend: 'Trend line', ray: 'Ray', extended: 'Extended line', arrow: 'Arrow', hline: 'Horizontal line', hray: 'Horizontal ray', vline: 'Vertical line', channel: 'Parallel channel',
    fib: 'Fib retracement', rect: 'Rectangle', text: 'Text', long: 'Long position', short: 'Short position',
    ellipse: 'Ellipse', triangle: 'Triangle', pitchfork: 'Pitchfork', fanlines: 'Fib fan', fibext: 'Fib extension', zone: 'Supply / demand zone', timeband: 'Time band', cross: 'Cross line',
    regchan: 'Regression channel', avwap: 'Anchored VWAP', gannbox: 'Gann box', abcd: 'ABCD pattern', buymark: 'Buy marker', sellmark: 'Sell marker', callout: 'Callout' };
  function drawingMenu(e, dr) {
    const upd = f => () => { f(); saveDraw(); req(); };
    const items = [{ header: `${NAMES[dr.type] || dr.type}${dr.locked ? ' · locked' : ''}` },
      { swatches: PALETTE, current: dr.color, pick: c => { dr.color = c; saveDraw(); req(); } },
      !['text', 'long', 'short'].includes(dr.type) && { label: 'Width', choices: [1, 2, 3, 4].map(w => ({ label: w + 'px', value: w })), current: dr.width, pick: w => { dr.width = w; saveDraw(); req(); } },
      !['text', 'long', 'short', 'fib'].includes(dr.type) && { label: 'Style', choices: [{ label: '━', value: 'solid' }, { label: '╍', value: 'dashed' }, { label: '┈', value: 'dotted' }], current: dr.dash || 'solid', pick: v => { dr.dash = v; saveDraw(); req(); } },
      dr.type === 'text' && { label: 'Size', choices: [10, 12, 14, 18, 24].map(v => ({ label: v, value: v })), current: dr.size || 12, pick: v => { dr.size = v; saveDraw(); req(); } },
      dr.type === 'text' && { label: 'Edit text…', icon: IC('pencil'), action: () => { UI.ask('Text:', dr.text).then(t => { if (t != null) upd(() => { dr.text = t; })(); }); } },
      dr.type === 'hline' && { label: dr.alert ? 'Remove price alert' : 'Alert when price crosses', icon: IC('bell'), action: upd(() => { dr.alert = !dr.alert; dr.alertDone = false; }) },
      (dr.type === 'hline' || dr.type === 'hray') && window.PAPER && { label: `Buy limit/stop here (${fmt(dr.pts[0].p, st.meta.dec ?? 2)})`, icon: '▲', action: () => st.ext.order && st.ext.order('buy', dr.pts[0].p) },
      (dr.type === 'hline' || dr.type === 'hray') && window.PAPER && { label: `Sell limit/stop here`, icon: '▼', action: () => st.ext.order && st.ext.order('sell', dr.pts[0].p) },
      (dr.type === 'long' || dr.type === 'short') && { label: `Flip to ${dr.type === 'long' ? 'short' : 'long'}`, icon: IC('flip'), action: upd(() => { dr.type = dr.type === 'long' ? 'short' : 'long'; const e0 = dr.pts[0].p; dr.pts[1].p = 2 * e0 - dr.pts[1].p; dr.pts[2].p = 2 * e0 - dr.pts[2].p; }) },
      (dr.type === 'long' || dr.type === 'short') && st.ext.bracket && { label: `Place this ${dr.type} as a paper order`, icon: IC('briefcase'), cls: 'acc', action: () => st.ext.bracket(dr.type === 'long' ? 'buy' : 'sell', dr.pts[0].p, dr.pts[1].p, dr.pts[2].p) },
      { sep: true },
      { label: dr.locked ? 'Unlock' : 'Lock', icon: IC(dr.locked ? 'unlock' : 'lock'), action: upd(() => { dr.locked = !dr.locked; }) },
      { label: 'Clone', icon: IC('copy'), hint: '', action: upd(() => { const c = JSON.parse(JSON.stringify(dr)); c.id = Date.now() + Math.random(); c.locked = false; c.pts = c.pts.map(q => ({ t: tOf(iOf(q.t) + 5), p: q.p })); st.drawings.push(c); st.sel = c; }) },
      { label: 'Bring to front', icon: IC('front'), action: upd(() => { st.drawings = st.drawings.filter(x => x !== dr).concat([dr]); }) },
      { label: 'Send to back', icon: IC('back'), action: upd(() => { st.drawings = [dr].concat(st.drawings.filter(x => x !== dr)); }) },
      { sep: true },
      { label: 'Delete', icon: IC('trash'), hint: 'Del', cls: 'red', action: upd(() => { st.drawings = st.drawings.filter(x => x !== dr); st.sel = null; }) }];
    UI.menu(e.clientX, e.clientY, items);
  }
  function backgroundMenu(e, m) {
    const g = st.g, price = g.P(m.y), dec = st.meta.dec ?? 2, last = st.d.c.at(-1), ps = fmt(price, dec);
    const CT = [['candles', 'Candles'], ['hollow', 'Hollow'], ['ha', 'Heikin Ashi'], ['bars', 'Bars'], ['line', 'Line'], ['area', 'Area']];
    const pt = { t: tOf(Math.round(g.iAt(m.x))), p: price };
    const items = [{ header: `${st.meta.sym} · ${ps}` }];
    if (st.ext.menu) items.push(...st.ext.menu({ price, last, sym: st.meta.sym, dec }), { sep: true });
    items.push(
      { label: `Horizontal line at ${ps}`, icon: '―', action: () => add({ type: 'hline', pts: [pt], color: '#06b6d4' }) },
      { label: `Price alert at ${ps}`, icon: IC('bell'), action: () => { add({ type: 'hline', pts: [pt], color: '#eab308', alert: true, dash: 'dashed' }); UI.toast(`Alert set at ${ps}`, 'info'); } },
      { label: 'Text here…', icon: 'T', action: () => { UI.ask('Text:').then(t => { if (t) add({ type: 'text', pts: [pt], text: t, color: '#e6edf3' }); }); } },
      { sep: true },
      { label: 'Chart type', choices: CT.map(([v, l]) => ({ label: l, value: v })), current: SETTINGS.get().chartType, pick: v => { SETTINGS.set('chartType', v); req(); } },
      { label: 'Indicators…', icon: 'ƒx', action: () => { st.indEl.classList.add('on'); buildIndPanel(st.indEl); } },
      { label: 'Reset chart view', icon: '⟲', hint: 'Alt+R', action: () => goLatest(true) },
      { label: 'Auto-scale price', icon: '↕', disabled: st.view.ymode !== 'manual', action: () => { st.view.ymode = 'auto'; req(); } },
      { label: st.magnet ? 'Magnet off' : 'Magnet on (snap to OHLC)', icon: IC('magnet'), action: () => { st.magnet = !st.magnet; LS.set('qt.magnet', st.magnet); syncToggles(); } },
      { sep: true },
      { label: st.hidden ? 'Show drawings' : 'Hide drawings', icon: IC('eye'), action: () => { st.hidden = !st.hidden; syncToggles(); req(); } },
      { label: st.locked ? 'Unlock all drawings' : 'Lock all drawings', icon: IC('lock'), action: () => { st.locked = !st.locked; syncToggles(); } },
      { label: `Delete all drawings (${st.drawings.length})`, icon: IC('trash'), cls: 'red', disabled: !st.drawings.length, action: () => { UI.sure(`Delete all ${st.drawings.length} drawings on ${st.meta.sym}?`, 'Delete').then(y => { if (y) { st.drawings = []; st.sel = null; saveDraw(); req(); } }); } },
      { sep: true },
      { label: 'Settings…', icon: IC('gear'), action: () => SETTINGS.open('chart') });
    UI.menu(e.clientX, e.clientY, items);
  }
  function onContext(e) {
    e.preventDefault(); const m = pos(e), z = zone(m); if (z !== 'main' || !st.g) return;
    if (st.creating) { st.creating = null; setTool('cursor'); req(); return; }
    const ex = extHit(m);
    if (ex && st.ext.lineMenu) { UI.menu(e.clientX, e.clientY, st.ext.lineMenu(ex.id)); return; }
    const h = !st.hidden && hitAny(m);
    if (h) { st.sel = h.dr; req(); drawingMenu(e, h.dr); return; }
    backgroundMenu(e, m);
  }
  function hitAny(m) { const l = st.locked; st.locked = false; const h = hit(m); st.locked = l; return h; }

  // ============================================================ UI: toolbar + indicator panel
  const ICON = {
    cursor: '<path d="M12 3v18M3 12h18" />',
    trend: '<path d="M4 20L20 4" /><circle cx="4" cy="20" r="1.8"/><circle cx="20" cy="4" r="1.8"/>',
    extended: '<path d="M2 21L22 3" /><circle cx="8" cy="15.6" r="1.8"/><circle cx="16" cy="8.4" r="1.8"/>',
    arrow: '<path d="M4 20L19 5" /><path d="M11 5h8v8" />',
    hray: '<path d="M6 12h16" /><circle cx="6" cy="12" r="2"/>',
    ray: '<path d="M4 18L21 6" /><circle cx="4" cy="18" r="1.8"/><path d="M17 5l4 1-2 3.5"/>',
    hline: '<path d="M3 12h18" /><circle cx="12" cy="12" r="1.8"/>',
    vline: '<path d="M12 3v18" /><circle cx="12" cy="12" r="1.8"/>',
    channel: '<path d="M3 15L19 5M5 21L21 11" /><path d="M4 18L20 8" stroke-dasharray="2 2"/>',
    fib: '<path d="M3 5h18M3 9h18M3 13h18M3 19h18" /><path d="M5 19L19 5" stroke-dasharray="2 2"/>',
    rect: '<rect x="4" y="6" width="16" height="12" />',
    text: '<path d="M5 5h14M12 5v15" />',
    long: '<path d="M4 4h16v8H4z" fill="rgba(34,197,94,.35)" stroke="#22c55e"/><path d="M4 12h16v8H4z" fill="rgba(239,68,68,.3)" stroke="#ef4444"/>',
    short: '<path d="M4 4h16v8H4z" fill="rgba(239,68,68,.3)" stroke="#ef4444"/><path d="M4 12h16v8H4z" fill="rgba(34,197,94,.35)" stroke="#22c55e"/>',
    measure: '<path d="M3 17L17 3l4 4L7 21z" /><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
    magnet: '<path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3z" />',
    lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4" />',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6" />',
    triangle: '<path d="M12 4L21 19H3z" />',
    pitchfork: '<path d="M4 18L20 10M7 6L21 6M7 14L21 14M4 18L10 10" /><circle cx="4" cy="18" r="1.5"/>',
    fanlines: '<path d="M4 20L21 5M4 20L21 10M4 20L21 15M4 20L21 20" />',
    fibext: '<path d="M3 20L8 9L12 15" /><path d="M12 15H21M12 8H21M12 4H21" stroke-dasharray="2 2"/>',
    zone: '<rect x="3" y="8" width="18" height="8" fill="rgba(148,163,184,.25)" />',
    timeband: '<rect x="8" y="3" width="8" height="18" fill="rgba(148,163,184,.25)" />',
    cross: '<path d="M3 12h18M12 3v18" /><circle cx="12" cy="12" r="2"/>',
    regchan: '<path d="M3 17L21 8M3 12L21 3M3 22L21 13" /><path d="M3 17L21 8" stroke-dasharray="2 2"/>',
    avwap: '<path d="M4 18c4-1 6-7 9-8s5 1 8-3" /><circle cx="4" cy="18" r="1.8"/><path d="M4 21h2" />',
    gannbox: '<rect x="4" y="4" width="16" height="16" /><path d="M4 4l16 16M4 20L20 4M12 4v16M4 12h16" />',
    abcd: '<path d="M3 18L8 6L14 14L21 4" /><path d="M3 18H4"/>',
    buymark: '<path d="M12 5l7 12H5z" fill="rgba(34,197,94,.45)" stroke="#22c55e"/>',
    sellmark: '<path d="M12 19L5 7h14z" fill="rgba(239,68,68,.45)" stroke="#ef4444"/>',
    callout: '<path d="M4 5h16v10H12l-4 4v-4H4z" />',
    hide: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3"/>',
    trash: '<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15" />',
  };
  const TIPS = { cursor: 'Cursor / select (Esc)', extended: 'Extended line', arrow: 'Arrow', hray: 'Horizontal ray', trend: 'Trend line', ray: 'Ray', hline: 'Horizontal line', vline: 'Vertical line', channel: 'Parallel channel (3 clicks)', fib: 'Fibonacci retracement',
    rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle (3 clicks)', pitchfork: 'Andrews pitchfork (3 clicks)', fanlines: 'Fib fan', fibext: 'Fib extension (3 clicks: A, B, C)', zone: 'Supply / demand zone', timeband: 'Time band', cross: 'Cross line', regchan: 'Regression channel (+-2 sigma)', avwap: 'Anchored VWAP (click a bar)', gannbox: 'Gann box', abcd: 'ABCD pattern (4 clicks)', buymark: 'Buy marker', sellmark: 'Sell marker', callout: 'Callout note', text: 'Text (double-click to edit)', long: 'Long position (entry, target, stop)', short: 'Short position', measure: 'Measure (price %, bars)', magnet: 'Magnet: snap to OHLC', lock: 'Lock all drawings', hide: 'Hide drawings', trash: 'Delete all drawings on this symbol' };
  const svg = k => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  const GROUPS = [
    { name: 'Cursor', tools: ['cursor'] },
    { name: 'Lines', tools: ['trend', 'ray', 'extended', 'arrow', 'hline', 'hray', 'vline', 'cross'] },
    { name: 'Channels & forks', tools: ['channel', 'pitchfork', 'regchan'] },
    { name: 'Fibonacci & Gann', tools: ['fib', 'fibext', 'fanlines', 'gannbox'] },
    { name: 'Shapes & zones', tools: ['rect', 'ellipse', 'triangle', 'zone', 'timeband'] },
    { name: 'Anchored & patterns', tools: ['avwap', 'abcd'] },
    { name: 'Notes & markers', tools: ['text', 'callout', 'buymark', 'sellmark'] },
    { name: 'Positions', tools: ['long', 'short'] },
    { name: 'Measure', tools: ['measure'] },
  ];
  const groupCur = LS.get('qt.toolgroups', {});
  let flyEl = null;
  function setTool(t) {
    st.tool = t; st.creating = null;
    GROUPS.forEach((g, k) => { if (g.tools.includes(t)) { groupCur[k] = t; LS.set('qt.toolgroups', groupCur); } });
    document.querySelectorAll('#draw-bar .tb-g').forEach(b => { const g = GROUPS[+b.dataset.g]; let cur = groupCur[+b.dataset.g]; if (!g.tools.includes(cur)) cur = g.tools[0]; b.querySelector('.ico').innerHTML = svg(cur); b.dataset.tool = cur; b.classList.toggle('on', g.tools.includes(t)); });
    if (flyEl) { flyEl.remove(); flyEl = null; }
  }
  function syncToggles() {
    document.querySelectorAll('#draw-bar [data-toggle]').forEach(b => b.classList.toggle('on', { magnet: st.magnet, lock: st.locked, hide: st.hidden }[b.dataset.toggle]));
    req();
  }
  function showFly(btn, k) {
    if (flyEl) flyEl.remove(); const g = GROUPS[k]; if (g.tools.length < 2) return;
    const r = btn.getBoundingClientRect(); flyEl = document.createElement('div'); flyEl.className = 'fly';
    const KEYS = { pitchfork: 'Alt+P', avwap: 'Alt+A', zone: 'Alt+Z', trend: 'Alt+T', hline: 'Alt+H', vline: 'Alt+V', fib: 'Alt+F', channel: 'Alt+C', long: 'Alt+L', short: 'Alt+S', measure: 'Alt+M', text: 'Alt+X' };
    flyEl.innerHTML = `<div class="fly-h">${g.name}</div>` + g.tools.map(t => `<div class="fly-i ${t === st.tool ? 'on' : ''}" data-t="${t}">${svg(t)}<span>${TIPS[t]}</span><em>${KEYS[t] || ''}</em></div>`).join('');
    flyEl.style.left = r.right - 1 + 'px'; flyEl.style.top = Math.min(r.top, innerHeight - (g.tools.length * 32 + 40)) + 'px';
    flyEl.querySelectorAll('[data-t]').forEach(x => x.onclick = () => setTool(x.dataset.t));
    flyEl.onmouseleave = () => { if (flyEl) { flyEl.remove(); flyEl = null; } };
    document.body.appendChild(flyEl);
  }
  function buildToolbar(el) {
    el.innerHTML = GROUPS.map((g, k) => `<button class="tb-g" data-g="${k}" title="${g.name}"><span class="ico"></span>${g.tools.length > 1 ? '<span class="tri"></span>' : ''}</button>`).join('') +
      '<i></i>' + ['magnet', 'lock', 'hide'].map(k => `<button data-toggle="${k}" title="${TIPS[k]}">${svg(k)}</button>`).join('') + `<i></i><button data-act="trash" title="${TIPS.trash}">${svg('trash')}</button>`;
    el.querySelectorAll('.tb-g').forEach(b => {
      let tmr = null;
      b.onclick = e => { const r = b.getBoundingClientRect(); if (GROUPS[+b.dataset.g].tools.length > 1 && e.clientX > r.right - 11 && e.clientY > r.bottom - 11) { showFly(b, +b.dataset.g); return; } setTool(b.dataset.tool); };
      b.oncontextmenu = e => { e.preventDefault(); showFly(b, +b.dataset.g); };
      b.onmouseenter = () => { clearTimeout(tmr); tmr = setTimeout(() => showFly(b, +b.dataset.g), 280); };
      b.onmouseleave = e => { clearTimeout(tmr); if (flyEl && !flyEl.contains(e.relatedTarget)) setTimeout(() => { if (flyEl && !flyEl.matches(':hover') && !b.matches(':hover')) { flyEl.remove(); flyEl = null; } }, 300); };
    });
    const tg = { magnet: () => { st.magnet = !st.magnet; LS.set('qt.magnet', st.magnet); }, lock: () => { st.locked = !st.locked; }, hide: () => { st.hidden = !st.hidden; } };
    el.querySelectorAll('[data-toggle]').forEach(b => { b.onclick = () => { tg[b.dataset.toggle](); syncToggles(); }; });
    el.querySelector('[data-act="trash"]').onclick = () => { if (st.drawings.length) UI.sure(`Delete all ${st.drawings.length} drawings on ${st.meta.sym}?`, 'Delete').then(y => { if (y) { st.drawings = []; st.sel = null; saveDraw(); req(); } }); };
    setTool('cursor'); syncToggles();
  }
  const savePos = () => { const el = st.indEl; if (!el) return; const r = el.getBoundingClientRect(); LS.set('qt.ip', { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }); };
  // ------------------------------------------------------------ settings window of one indicator
  const PNAMES = { len: 'Length', mult: 'Width (multiplier)', pct: 'Percent', bands: 'Bands', fast: 'Fast length', slow: 'Slow length', sig: 'Signal length', smooth: 'Smoothing', tenkan: 'Tenkan', kijun: 'Kijun', span: 'Span' };
  const pKeys = ind => Object.keys(KINDS[ind.kind].p).filter(q => q !== 'base');
  function setParam(ind, q, txt) {   // false when the value is not usable
    let v = parseFloat(txt); if (!isFinite(v)) return false; if (q !== 'mult' && q !== 'pct') v = Math.round(v);
    if (!(v > 0 || (v === 0 && q === 'bands'))) return false; ind.p[q] = v; return true;
  }
  let setInd = null;
  function closeIndSet() { setInd = null; const w = st.indEl && st.indEl.parentNode.querySelector('#ind-set'); if (w) w.remove(); }
  function openIndSet(ind) {
    closeIndSet(); setInd = ind; const K = KINDS[ind.kind], undo = JSON.stringify(ind);
    const w = document.createElement('div'); w.id = 'ind-set'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', K.label + ' settings'); st.indEl.parentNode.appendChild(w);
    // the look before your own changes, read from the indicator itself on 4 made-up bars
    const f4 = v => [v, v, v, v], FAKE = { o: f4(1), h: f4(2), l: f4(1), c: [1, 2, 1, 2], v: f4(1), t: [1, 2, 3, 4], vwap: f4(1), up1: f4(1), dn1: f4(1), up2: f4(1), dn2: f4(1) };
    const sty = key => ind.s && ind.s[key] || {};
    const put = (key, o) => { ind.s = ind.s || {}; ind.s[key] = { ...ind.s[key], ...o }; for (const q in ind.s[key]) if (ind.s[key][q] === undefined) delete ind.s[key][q]; live(); };
    const live = () => { saveInds(); recompute(); if (st.indEl.classList.contains('on')) buildIndPanel(st.indEl); };
    const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
    const sw = (key, c) => `<label class="ip-sw" style="--c:${c}" title="Color"><input type="color" data-c="${key}" value="${c}" aria-label="Color"></label>`;
    const eye = (key, name) => `<label class="ip-tg" title="Show / hide"><input type="checkbox" data-vis="${key}" ${sty(key).off ? '' : 'checked'} aria-label="Show ${name}"><i></i></label>`;
    const slide = (key, a) => `<label class="is-op">Strength <input type="range" min="0" max="100" value="${Math.round(a * 100)}" data-op="${key}"><b>${Math.round(a * 100)}%</b></label>`;
    const lineCtl = (key, dn) => `<select data-w="${key}" aria-label="Thickness">${opts([[1, 'Thin'], ['', 'Normal'], [2, 'Medium'], [3, 'Thick'], [4, 'Extra thick']], sty(key).w || '')}</select><select data-d="${key}" aria-label="Line style">${opts([['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], sty(key).d || dn)}</select>`;
    let rows = [];
    const colourOf = key => { const r = rows.find(x => x.key === key); return key === 'main' || key === 'name' ? (ind.color || K.color) : sty(key).c || (r && r.def()) || '#ffffff'; };
    function body() {
      const raw = () => { try { return computeRaw(ind, FAKE, 252); } catch (e) { return { lines: [], fills: [], hist: [], hlines: [] }; } }, R = raw(), seen = new Set(); rows = [];
      R.lines.forEach((l, i) => { const key = lineKey(ind, l, i); if (seen.has(key)) return; seen.add(key);
        const name = ind.kind === 'vwap' ? VNAMES[key] : LNAMES[ind.kind] ? LNAMES[ind.kind][i][1] : 'Line', dn = !(l.dash && l.dash.length) ? 'solid' : l.dash[0] === 2 ? 'dotted' : 'dashed';
        rows.push({ key, name, def: () => rgbaOf(raw().lines[i].color).hex, ctl: lineCtl(key, dn), vis: true }); });
      if (ind.kind === 'gex') { for (const key in GNAMES) rows.push({ key, name: GNAMES[key], def: () => LV_COL[key], ctl: lineCtl(key, MAJOR.includes(key) ? 'dashed' : 'dotted'), vis: true }); rows.push({ key: 'tag', name: 'Name and price on the right', nocol: true, ctl: '', vis: true }); }
      if (ind.kind === 'vwap') rows.reverse();
      if (R.fills.length) rows.push({ key: 'fill', name: ind.kind === 'ichi' ? 'Cloud shading' : 'Shading', def: () => rgbaOf(raw().fills[0].color).hex, ctl: slide('fill', sty('fill').o ?? rgbaOf(R.fills[0].color).a), vis: true });
      const nc = rows.length; if (R.hist.length && R.lines.length) rows.push({ key: 'hist', name: 'Bars', nocol: true, ctl: '', vis: true });
      (HNAMES[ind.kind] || []).forEach(([c, name], i) => rows.push({ key: 'h' + i, name, def: () => rgbaOf(c).hex, ctl: '' }));
      if (ind.kind === 'vol') rows.push({ key: 'op', name: 'Bars', nocol: true, ctl: slide('op', sty('op').o ?? .28) });
      if (R.hlines.length) rows.push({ key: 'hl', name: 'Guide levels', def: () => '#2a3442', ctl: R.hlines.map((v, i) => `<input type="number" step="any" data-hl="${i}" value="${(sty('hl').v || [])[i] ?? v}" aria-label="Guide level ${i + 1}">`).join(''), vis: true });
      if (!seen.has('main') && ind.kind !== 'vol') rows.push({ key: 'name', name: 'Name on the chart', ctl: '' });
      const ps = pKeys(ind);
      w.innerHTML = `<div class="ip-head"><div><div class="ip-title">${K.label}</div><div class="ip-sub">Changes show on the chart right away and are saved</div></div><button type="button" class="ip-x" data-x title="Close" aria-label="Close">✕</button></div>
        <div class="is-body">${ps.length ? `<div class="is-h">VALUES</div><div class="is-ps">${ps.map(q => `<label>${PNAMES[q] || q}${q === 'bands' ? `<select data-p="bands">${opts([[0, 'Off'], [1, '1'], [2, '2']], Math.max(0, Math.min(2, Math.floor(ind.p.bands ?? 2))))}</select>` : `<input type="number" step="any" data-p="${q}" value="${ind.p[q] ?? K.p[q]}">`}</label>`).join('')}</div>` : ''}
        <div class="is-h">COLORS AND LINES</div>${rows.map(r => `<div class="is-row${sty(r.key).off ? ' off' : ''}" data-row="${r.key}">${r.nocol ? '<span class="is-nosw"></span>' : sw(r.key, colourOf(r.key))}<span class="is-n">${r.name}</span><span class="is-ctl">${r.ctl}</span>${r.vis ? eye(r.key, r.name) : '<span class="is-notg"></span>'}</div>`).join('')}
        <div class="is-h">SHOW ON</div><div class="ip-seg is-seg">${[['all', 'All timeframes'], ['intraday', 'Intraday only'], ['daily', 'Daily and up']].map(([v, l]) => `<button type="button" data-tf="${v}" class="${(ind.tf || 'all') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="is-foot"><button type="button" data-def>Back to default</button><button type="button" data-undo>Undo changes</button><span class="spacer"></span><button type="button" class="ok" data-x>Done</button></div>`;
      const all = (q, fn) => w.querySelectorAll(q).forEach(fn);
      const paint = () => all('[data-c]', x => { const c = colourOf(x.dataset.c); x.parentNode.style.setProperty('--c', c); if (x.value !== c) x.value = c; });
      all('[data-x]', b => b.onclick = closeIndSet);
      all('[data-c]', x => x.oninput = () => { const k = x.dataset.c; if (k === 'main' || k === 'name') { ind.color = x.value; live(); } else put(k, { c: x.value }); paint(); });
      all('[data-w]', x => x.onchange = () => put(x.dataset.w, { w: +x.value || undefined }));
      all('[data-d]', x => x.onchange = () => put(x.dataset.d, { d: x.value }));
      all('[data-vis]', x => x.onchange = () => { put(x.dataset.vis, { off: x.checked ? undefined : true }); x.closest('.is-row').classList.toggle('off', !x.checked); });
      all('[data-op]', x => x.oninput = () => { x.nextElementSibling.textContent = x.value + '%'; put(x.dataset.op, { o: x.value / 100 }); });
      all('[data-hl]', x => x.onchange = () => { const v = R.hlines.map((d0, i) => (sty('hl').v || [])[i] ?? d0), n = parseFloat(x.value); if (isFinite(n)) { v[+x.dataset.hl] = n; put('hl', { v }); } else x.value = v[+x.dataset.hl]; });
      all('[data-p]', x => x.onchange = () => { const ok = setParam(ind, x.dataset.p, x.value); if (ok) live(); if (x.tagName === 'SELECT') body(); else x.value = ind.p[x.dataset.p] ?? K.p[x.dataset.p]; });
      all('[data-tf]', b => b.onclick = () => { ind.tf = b.dataset.tf; live(); all('[data-tf]', z => z.classList.toggle('on', z === b)); });
      w.querySelector('[data-def]').onclick = () => { delete ind.s; if (K.s) ind.s = JSON.parse(JSON.stringify(K.s)); delete ind.line; ind.color = K.color; ind.p = { ...K.p }; ind.tf = 'all'; live(); body(); };
      w.querySelector('[data-undo]').onclick = () => { const o = JSON.parse(undo); for (const q in ind) if (!['on', 'hidden', 'min'].includes(q)) delete ind[q]; for (const q in o) if (!['on', 'hidden', 'min'].includes(q)) ind[q] = o[q]; live(); body(); };
      w.querySelector('.ip-head').onmousedown = e => { if (e.target.closest('button')) return; e.preventDefault(); const r = w.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = ev => { w.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px'; w.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px'; }, up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
        addEventListener('mousemove', mv); addEventListener('mouseup', up); };
    }
    w.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeIndSet(); });
    body();
    // beside the Indicators window when there is room, else on the right
    const W = w.offsetWidth, p = st.indEl.classList.contains('on') ? st.indEl.getBoundingClientRect() : null;
    w.style.left = Math.max(8, p && p.right + 10 + W < innerWidth ? p.right + 10 : innerWidth - W - 90) + 'px'; w.style.top = Math.max(8, Math.min(p ? p.top : 110, innerHeight - w.offsetHeight - 10)) + 'px';
  }
  function buildIndPanel(el) {
    const keep = ['#ip-list', '#ip-grid'].map(q => { const x = el.querySelector(q); return x ? x.scrollTop : 0; });
    const GROUPS = ['All', 'Trend', 'Bands', 'Levels', 'Volume', 'Momentum', 'Volatility'];
    const ui = el._ui || (el._ui = { cat: 'All', q: '' });
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    el.innerHTML = `<div class="ip-head" id="ip-drag"><div><div class="ip-title">Indicators</div><div class="ip-sub">drag here to move · drag the corner to resize · saved automatically</div></div><button class="ip-x" id="ind-close" title="Close">✕</button></div>
      <div class="ip-body"><div class="ip-col"><div class="ip-sec">ON THIS CHART <span class="ip-n" id="ip-n"></span><button class="ip-link" id="ind-reset">reset</button></div><div class="ip-list" id="ip-list"></div></div>
      <div class="ip-col"><div class="ip-sec">ADD INDICATOR <span class="ip-n">${Object.keys(KINDS).length}</span></div>
      <div class="ip-search"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="ip-q" placeholder="Search (rsi, ichimoku, hull...)" value="${esc(ui.q)}" autocomplete="off"></div>
      <div class="ip-cats" id="ip-cats">${GROUPS.map(g => `<button data-cat="${g}" class="${ui.cat === g ? 'on' : ''}">${g}</button>`).join('')}</div>
      <div class="ip-grid" id="ip-grid"></div></div></div><span class="ip-gripbar"></span>`;
    // move the panel by its header; the position and size are remembered
    { const hd = el.querySelector('#ip-drag');
      hd.onmousedown = e => { if (e.target.closest('button')) return; e.preventDefault(); const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = ev => { el.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px'; };
        const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); savePos(); };
        addEventListener('mousemove', mv); addEventListener('mouseup', up); }; }
    const save = () => { saveInds(); recompute(); };
    const list = el.querySelector('#ip-list'), grid = el.querySelector('#ip-grid');
    function renderList() {
      el.querySelector('#ip-n').textContent = st.inds.length;
      list.innerHTML = st.inds.length ? st.inds.map((ind, k) => {
        const K = KINDS[ind.kind]; if (!K) return '';
        const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
        const nb = Math.max(0, Math.min(2, Math.floor(ind.p.bands ?? 2)));
        const ps = ind.kind === 'vwap' ? `<label class="ip-p"><span>bands</span><select data-k="${k}" data-p="bands">${opts([[0, 'Off'], [1, '1'], [2, '2']], nb)}</select></label>` : pKeys(ind).map(q => `<label class="ip-p"><span>${q}</span><input type="number" step="any" data-k="${k}" data-p="${q}" value="${ind.p[q] ?? K.p[q]}"></label>`).join('');
        const tf = ind.tf || 'all';
        return `<div class="ip-row${ind.on ? '' : ' off'}" draggable="true" data-i="${k}">
          <span class="ip-grip" title="Drag to reorder">⋮⋮</span>
          <label class="ip-sw" style="--c:${ind.color || K.color}" title="Color"><input type="color" data-col="${k}" value="${ind.color || K.color}"></label>
          <div class="ip-name"><b>${K.label}</b><small>${K.pane ? 'own pane' : 'on price'}</small></div>
          <div class="ip-ps">${ps}</div>
          <div class="ip-seg" title="Show on which timeframes">${['all', 'intraday', 'daily'].map(t => `<button data-tf="${k}" data-v="${t}" class="${tf === t ? 'on' : ''}">${t === 'all' ? 'All' : t === 'intraday' ? 'Intra' : 'Daily'}</button>`).join('')}</div>
          <label class="ip-tg" title="Show / hide"><input type="checkbox" data-on="${k}" ${ind.on ? 'checked' : ''}><i></i></label>
          <button class="ip-gear" data-set="${k}" title="Settings: colors, lines and values" aria-label="${K.label} settings"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/></svg></button>
          <button class="ip-del" data-del="${k}" title="Remove">✕</button></div>`;
      }).join('') : '<div class="ip-empty">No indicators yet. Pick one below.</div>';
      list.querySelectorAll('[data-on]').forEach(x => x.onchange = () => { st.inds[x.dataset.on].on = x.checked; x.closest('.ip-row').classList.toggle('off', !x.checked); save(); });
      list.querySelectorAll('[data-p]').forEach(x => x.onchange = () => { setParam(st.inds[x.dataset.k], x.dataset.p, x.value); save(); renderList(); if (setInd === st.inds[x.dataset.k]) openIndSet(setInd); });
      list.querySelectorAll('[data-set]').forEach(x => x.onclick = () => openIndSet(st.inds[x.dataset.set]));
      list.querySelectorAll('[data-col]').forEach(x => x.oninput = () => { st.inds[x.dataset.col].color = x.value; x.parentNode.style.setProperty('--c', x.value); saveInds(); recompute(); });
      list.querySelectorAll('[data-tf]').forEach(x => x.onclick = () => { st.inds[x.dataset.tf].tf = x.dataset.v; save(); renderList(); });
      list.querySelectorAll('[data-del]').forEach(x => x.onclick = () => { const row = x.closest('.ip-row'); row.classList.add('gone'); setTimeout(() => { st.inds.splice(+x.dataset.del, 1); save(); renderList(); }, 160); });
      // drag to reorder
      let from = -1;
      list.querySelectorAll('.ip-row').forEach(row => {
        row.ondragstart = e => { from = +row.dataset.i; row.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(from)); };
        row.ondragend = () => { row.classList.remove('drag'); list.querySelectorAll('.ip-row').forEach(r => r.classList.remove('over-a', 'over-b')); };
        row.ondragover = e => { e.preventDefault(); const r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2; list.querySelectorAll('.ip-row').forEach(x => x.classList.remove('over-a', 'over-b')); row.classList.add(below ? 'over-b' : 'over-a'); };
        row.ondrop = e => { e.preventDefault(); if (from < 0) return; const to = +row.dataset.i, r = row.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2; const it = st.inds.splice(from, 1)[0]; let at = to + (below ? 1 : 0); if (from < at) at--; st.inds.splice(at, 0, it); from = -1; save(); renderList(); };
      });
      list.querySelectorAll('input[type=number]').forEach(x => x.onkeydown = e => e.stopPropagation());
    }
    function renderGrid() {
      const q = ui.q.trim().toLowerCase();
      const items = Object.entries(KINDS).filter(([k, v]) => (ui.cat === 'All' || v.g === ui.cat) && (!q || (v.label + ' ' + v.info + ' ' + k + ' ' + v.g).toLowerCase().includes(q)));
      grid.innerHTML = items.length ? items.map(([k, v]) => `<button class="ip-card" data-add="${k}" title="${esc(v.info)}"><i style="--c:${v.color}"></i><span><b>${v.label}</b><small>${v.info}</small></span><em>${v.pane ? 'pane' : 'price'}</em></button>`).join('') : '<div class="ip-empty">Nothing found.</div>';
      grid.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const k = b.dataset.add; st.inds.push({ kind: k, p: { ...KINDS[k].p }, color: KINDS[k].color, on: true, tf: 'all', ...(KINDS[k].s ? { s: JSON.parse(JSON.stringify(KINDS[k].s)) } : {}) }); save(); renderList(); b.classList.add('added'); setTimeout(() => b.classList.remove('added'), 500); const l = list; l.scrollTop = l.scrollHeight; });
    }
    el.querySelector('#ip-q').oninput = e => { ui.q = e.target.value; renderGrid(); };
    el.querySelector('#ip-q').onkeydown = e => e.stopPropagation();
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { ui.cat = b.dataset.cat; el.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b)); renderGrid(); });
    el.querySelector('#ind-reset').onclick = () => { st.inds = JSON.parse(JSON.stringify(DEFAULT_INDS)); save(); renderList(); };
    el.querySelector('#ind-close').onclick = () => el.classList.remove('on');
    renderList(); renderGrid(); ['#ip-list', '#ip-grid'].forEach((q, i) => { el.querySelector(q).scrollTop = keep[i]; });
  }

  function recompute() {
    if (setInd && !st.inds.includes(setInd)) closeIndSet();
    const d = st.d; if (!d) return;
    const dt = st.dt, ppy = st.meta.intraday ? 252 * ((/=F$/.test(st.meta.sym) ? 23 : 6.5) * 3600 / dt) : (st.meta.iv === '1wk' ? 52 : 252);
    st.comp = st.inds.filter(tfOk).map(ind => ({ ind, out: compute(ind, d, ppy) }));
    req();
  }

  function heikin(d) {
    const n = d.c.length, o = new Array(n), c = new Array(n), h = new Array(n), l = new Array(n);
    for (let i = 0; i < n; i++) { c[i] = (d.o[i] + d.h[i] + d.l[i] + d.c[i]) / 4; o[i] = i ? (o[i - 1] + c[i - 1]) / 2 : (d.o[i] + d.c[i]) / 2; h[i] = Math.max(d.h[i], o[i], c[i]); l[i] = Math.min(d.l[i], o[i], c[i]); }
    return { o, h, l, c };
  }

  // ============================================================ replay (scissors)
  const sliceD = (d, n) => { const o = {}; for (const k of Object.keys(d)) { const x = d[k]; o[k] = Array.isArray(x) || ArrayBuffer.isView(x) ? x.slice(0, n) : x; } return o; };
  let rpEl = null;
  function rpBar() {
    if (rpEl) return rpEl; const host = st.cv.parentElement; rpEl = document.createElement('div'); rpEl.id = 'rp-bar';
    rpEl.innerHTML = '<span class="rp-msg"></span><button class="rp-b" data-a="play" title="Play / pause (Space)">\u25B6</button><button class="rp-b" data-a="step" title="One bar forward">\u25B6|</button><select class="rp-sp" title="Speed"><option value="0.5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option><option value="5">5x</option><option value="10">10x</option><option value="30">30x</option></select><button class="rp-b" data-a="pick" title="Choose a new start point">\u2702 NEW START</button><button class="rp-b rp-x" data-a="exit" title="Leave the replay">EXIT</button>';
    host.appendChild(rpEl);
    rpEl.addEventListener('click', e => { const a = e.target.dataset && e.target.dataset.a; if (a === 'play') (RP.playing ? rpPause() : rpPlay()); else if (a === 'step') { rpPause(); rpStep(); } else if (a === 'pick') startPick(); else if (a === 'exit') exitReplay(); });
    rpEl.querySelector('.rp-sp').onchange = e => { RP.speed = +e.target.value; if (RP.playing) { rpPause(); rpPlay(); } };
    return rpEl;
  }
  function rpUi() {
    const el = rpBar(), on = RP.on || RP.picking; el.style.display = on ? 'flex' : 'none'; if (!on) return;
    const msg = el.querySelector('.rp-msg'); el.querySelector('[data-a=play]').textContent = RP.playing ? '\u23F8' : '\u25B6';
    for (const b of el.querySelectorAll('[data-a=play],[data-a=step],.rp-sp,[data-a=pick]')) b.style.display = RP.on ? '' : 'none';
    msg.textContent = RP.picking ? '\u2702 Click on the chart where you want the replay to start (Esc = cancel)' : 'REPLAY  ' + (st.d && st.d.t.length ? st.meta.xlabel(st.d.t[st.d.t.length - 1], true) : '');
  }
  function applyCut() {
    const prevN = RP.first ? null : st.d.c.length; RP.cut = Math.max(2, Math.min(RP.full.c.length, RP.cut)); st.d = sliceD(RP.full, RP.cut); st.dt = dtMed(); st.ha = heikin(st.d);
    if (st.view) st.view.end = prevN == null ? RP.cut - 1 + (opt().rightBars ?? 10) : st.view.end + (RP.cut - prevN);   // keep where the user dragged the chart
    RP.first = false; recompute(); rpUi();
  }
  function startPick() { if (RP.on) exitReplay(true); RP.picking = true; st.cv.style.cursor = 'crosshair'; rpUi(); req(); }
  function pickAt(i) {
    RP.picking = false; RP.full = st.d; RP.key = st.meta.sym + '|' + st.meta.iv; RP.on = true; RP.first = true; RP.cut = Math.max(5, Math.min(st.d.c.length - 1, Math.round(i) + 1)); applyCut(); rpPlayDefault();
  }
  function rpPlayDefault() { rpPause(); }
  function rpStep() { if (!RP.on) return; if (RP.cut >= RP.full.c.length) { rpPause(); return; } RP.cut++; applyCut(); }
  function rpPlay() { if (!RP.on) return; rpPause(); RP.playing = true; RP.timer = setInterval(rpStep, Math.max(25, 1000 / RP.speed)); rpUi(); }
  function rpPause() { RP.playing = false; clearInterval(RP.timer); RP.timer = 0; if (rpEl) rpUi(); }
  function exitReplay(keep) {
    rpPause(); RP.picking = false; if (RP.on && RP.full) { RP.on = false; st.d = RP.full; st.dt = dtMed(); st.ha = heikin(st.d); recompute(); if (!keep) goLatest(); }
    RP.on = false; rpUi(); req();
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && RP.picking) { RP.picking = false; rpUi(); req(); } else if (e.key === ' ' && RP.on && !/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) { e.preventDefault(); RP.playing ? rpPause() : rpPlay(); } });

  // ============================================================ public API
  function init(canvas, toolbarEl, indPanelEl) { st.cv = canvas; bind(canvas); canvas.addEventListener('contextmenu', onContext); buildToolbar(toolbarEl); st.indEl = indPanelEl; buildIndPanel(indPanelEl); }
  function set(d, meta) {
    if (RP.on) { if (meta.sym + '|' + meta.iv === RP.key) { RP.full = d; return; } exitReplay(); }
    const prevN = st.d ? st.d.c.length : 0, key = meta.sym + '|' + meta.iv + '|' + meta.period;
    if (st.meta.sym !== meta.sym) { st.drawings = LS.get('qt.draw.' + meta.sym, []); st.sel = null; st.creating = null; st.measure = null; HIST.u = []; HIST.r = []; HIST.last = JSON.stringify(st.drawings); }
    const prevLast = st.d && st.meta.sym === meta.sym ? st.d.c.at(-1) : null;
    cleanWicks(d, meta); noteVol(d); st.d = d; st.meta = meta; reapplyLive(); st.dt = dtMed(); st.ha = heikin(d); checkAlerts(prevLast, d.c.at(-1));
    let v = st.views[key];
    if (!v) { const pw = (st.cv.getBoundingClientRect().width || 1000) - 76; const bars = meta.intraday ? Math.min(d.c.length, 220) : Math.min(d.c.length, 300); v = st.views[key] = { bw: Math.max(1, (pw - 70) / bars), end: d.c.length - 1 + (opt().rightBars ?? 10), ymode: 'auto' }; }
    else if (st.view === v && v.end >= prevN - 1) v.end += d.c.length - prevN;   // was following the live edge
    st.view = v; recompute();
  }
  // live tick: move the last candle with every price change. The live candle survives data refreshes.
  function pushBar(d, bt, o, h, l, c) {
    const n = d.c.length;
    for (const k of Object.keys(d)) { const a = d[k]; if (Array.isArray(a) && a.length === n && !['t', 'o', 'h', 'l', 'c', 'v'].includes(k)) a.push(a[n - 1]); }
    d.t.push(bt); d.o.push(o); d.h.push(h); d.l.push(l); d.c.push(c); d.v.push(0);
  }
  // bad prints are removed by the server (terminal/data.py), with rules that never change a closed candle later. Here: only impossible values.
  function cleanWicks(d, meta) {
    if (!meta.intraday || !d.o || !d.h || !d.l) return;
    for (let i = 0; i < d.c.length; i++) {
      if (!(d.c[i] > 0)) { d.o[i] = d.h[i] = d.l[i] = d.c[i] = i ? d.c[i - 1] : d.o[i]; continue; }
      for (const k of ['o', 'h', 'l']) if (!(d[k][i] > 0)) d[k][i] = d.c[i];
    }
  }
  // how much this market normally moves from one bar to the next (median of the last 60 bars): the bad-price limits follow it
  function noteVol(d) {
    const n = d.c.length, r = []; for (let i = Math.max(1, n - 60); i < n; i++) if (d.c[i] > 0 && d.c[i - 1] > 0) r.push(Math.abs(d.c[i] / d.c[i - 1] - 1));
    r.sort((a, b) => a - b); st.nr = r.length >= 15 ? r[r.length >> 1] : 0.0003;
  }
  const tkey = () => st.meta.sym + '|' + st.meta.iv;
  // new data arrived: put back what the live price already showed and the data does not have yet
  function reapplyLive() {
    const L = st.live, P = st.shut, d = st.d, key = tkey(), n = d.t.length - 1;
    const keep = (i, x) => { d.c[i] = x.c; d.h[i] = Math.max(d.h[i], x.h); d.l[i] = Math.min(d.l[i], x.l); };
    if (P) { if (P.key === key && P.t === d.t[n]) keep(n, P); else if (P.key !== key || P.t < d.t[n]) st.shut = null; }   // just closed here, still open in this (older) answer
    if (!L) return;
    if (L.key !== key || L.t < d.t[n]) { st.live = null; return; }
    if (L.t === d.t[n]) keep(n, L); else pushBar(d, L.t, L.o, L.h, L.l, L.c);
  }
  // A new candle starts only when a price with a LATER MARKET TIME arrives. Free futures data is about 10 minutes late:
  // using the clock of this computer put late prices in the wrong candle, and closed candles then changed.
  function roll(p, pt) {
    const d = st.d, i = d.c.length - 1, sec = (st.meta && st.meta.ivSec) || 0;
    if (!(sec && sec < 86400 && st.meta.intraday)) return;
    const gap = pt - d.t[i]; if (gap < sec) return;
    if (st.tw && st.tw.d === d) { const v = st.tw.to; d.c[i] = v; d.h[i] = Math.max(d.h[i], v); d.l[i] = Math.min(d.l[i], v); }   // the closed candle ends at its last real price
    st.shut = { key: tkey(), t: d.t[i], h: d.h[i], l: d.l[i], c: d.c[i] };
    const bt = d.t[i] + Math.floor(gap / sec) * sec, o = gap > 3 * sec ? p : d.c[i];   // after a data gap the new candle opens at today's price, it does not stretch from the old close
    st.live = { key: tkey(), t: bt, o, h: Math.max(o, p), l: Math.min(o, p), c: p };
    pushBar(d, bt, o, st.live.h, st.live.l, o); st.tw = null;
    if (st.view && st.view.end >= i - 1) st.view.end++;
    st.dt = dtMed(); try { recompute(); } catch (e) { }
  }
  // the last candle glides to the new price (about 0.3 s), so it keeps moving between data updates
  function glide(ts) {
    const w = st.tw, d = st.d; if (!w || !d || d !== w.d) { st.tw = null; return; }
    const i = d.c.length - 1, k = Math.min(1, (ts - w.t0) / w.dur), e = 1 - Math.pow(1 - k, 3), v = k >= 1 ? w.to : w.from + (w.to - w.from) * e;
    d.c[i] = v; if (d.h && v > d.h[i]) d.h[i] = v; if (d.l && v < d.l[i]) d.l[i] = v;
    try { st.ha = heikin(d); } catch (e2) { } req();
    if (k < 1) requestAnimationFrame(glide); else st.tw = null;
  }
  const isDailyIv = iv => /^(1d|1w|1wk|1mo|d|w)/i.test(String(iv || ''));
  function tick(p, pt) {   // pt = the market time of this price (seconds)
    const d = st.d; if (!d || RP.on || !(p > 0) || !(pt > 0) || !d.c.length) return;
    const key = tkey(), ref = (st.lastP && st.lastPSym === key) ? st.lastP : d.c[d.c.length - 1];
    if (st.lagSym !== st.meta.sym) { st.lagSym = st.meta.sym; st.lag = Infinity; }
    st.lag = Math.min(st.lag, Math.max(0, Date.now() / 1000 - pt));   // how late this feed is
    const lastT = d.t[d.t.length - 1]; if (pt < lastT || (st.meta.ivSec === 86400 && pt - lastT >= 86400)) return;   // older than the candle on screen, or a new day that has no candle yet
    const lim = isDailyIv(st.meta.iv) ? 0.03 : Math.min(0.006, Math.max(0.0025, 15 * (st.nr || 0.0003)));
    if (ref > 0 && Math.abs(p / ref - 1) > lim && (st.bad = (st.bad || 0) + 1) < 6) return;   // crazy price: ignore it unless it repeats 6 times in a row (a real jump repeats)
    st.bad = 0; st.lastP = p; st.lastPSym = key;
    roll(p, pt);
    const i = d.c.length - 1, L = st.live, from = d.c[i];
    if (L && L.key === key && L.t === d.t[i]) { L.c = p; L.h = Math.max(L.h, p); L.l = Math.min(L.l, p); } else st.live = { key, t: d.t[i], o: d.o[i], h: p, l: p, c: p };
    if (from === p && !st.tw) return;
    const run = !!st.tw; st.tw = { d, from, to: p, t0: performance.now(), dur: 320 };
    if (!run) requestAnimationFrame(glide);
  }
  return { init, set, tick, replay: () => (RP.on || RP.picking ? exitReplay() : startPick()), replayOn: () => RP.on || RP.picking, redraw: req, setExternal: x => { st.ext = x || {}; req(); }, addDrawing: dr => add(dr), setLevels: (l, on) => { st.levels = l || []; if (on !== undefined) { st.showLevels = on; LS.set('qt.levels2', on); } req(); }, setGamma: g => { st.gex = g; req(); }, levelsOn: () => st.showLevels, getDrawings: () => st.drawings, toggleIndicators: () => { const el = st.indEl, r = st.cv ? st.cv.getBoundingClientRect() : null; if (r) { el.style.setProperty('--ipx', Math.round(r.left + 52) + 'px'); const tp = Math.round(Math.max(52, r.top + 8)); el.style.top = tp + 'px'; el.style.maxHeight = Math.max(320, innerHeight - tp - 14) + 'px'; } const sv = LS.get('qt.ip', null); if (sv) { el.style.left = Math.max(0, Math.min(innerWidth - 120, sv.x)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - 60, sv.y)) + 'px'; el.style.width = Math.min(innerWidth - 10, sv.w) + 'px'; el.style.height = Math.min(innerHeight - 10, sv.h) + 'px'; el.style.maxHeight = 'none'; } else { el.style.maxHeight = ''; } if (!el._ro) { el._ro = 1; let t; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (el.classList.contains('on')) savePos(); }, 250); }).observe(el); } el.classList.toggle('on'); buildIndPanel(el); }, goLatest: () => goLatest(true), KINDS, _st: st };
})();
