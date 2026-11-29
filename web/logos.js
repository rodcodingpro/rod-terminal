/* Company / asset logos next to every symbol.
   Sources are tried in order (company website icon, ticker logo, crypto icon). If none loads (offline, blocked,
   unknown symbol) a clean monogram badge stays visible, so a row never looks broken.
   Note: the logo images are fetched by your browser from public image hosts; nothing else is sent. */
const LOGOS = (() => {
  // symbol: [display name, website domain or '', badge colour]
  const M = {
    'NQ=F': ['Nasdaq 100 futures', 'nasdaq.com', '#0ea5e9'], 'MNQ=F': ['Micro Nasdaq 100', 'nasdaq.com', '#0ea5e9'],
    'ES=F': ['S&P 500 futures', 'spglobal.com', '#ef4444'], 'MES=F': ['Micro S&P 500', 'spglobal.com', '#ef4444'],
    'YM=F': ['Dow futures', 'dowjones.com', '#3b82f6'], 'RTY=F': ['Russell 2000 futures', 'lseg.com', '#8b5cf6'],
    'GC=F': ['Gold', '', '#eab308'], 'SI=F': ['Silver', '', '#94a3b8'], 'CL=F': ['Crude oil WTI', '', '#78716c'],
    'NG=F': ['Natural gas', '', '#38bdf8'], 'HG=F': ['Copper', '', '#ea580c'], 'ZN=F': ['10Y T-note', '', '#64748b'],
    '^GSPC': ['S&P 500', 'spglobal.com', '#ef4444'], '^NDX': ['Nasdaq 100', 'nasdaq.com', '#0ea5e9'], '^DJI': ['Dow Jones', 'dowjones.com', '#3b82f6'],
    '^RUT': ['Russell 2000', 'lseg.com', '#8b5cf6'], '^VIX': ['VIX', 'cboe.com', '#f59e0b'], '^VXN': ['VXN', 'cboe.com', '#f59e0b'],
    '^TNX': ['US 10Y yield', '', '#64748b'], 'DX-Y.NYB': ['Dollar index', 'ice.com', '#22c55e'],
    SPY: ['SPDR S&P 500 ETF', 'ssga.com', '#ef4444'], QQQ: ['Invesco QQQ', 'invesco.com', '#0ea5e9'], IWM: ['iShares Russell 2000', 'ishares.com', '#8b5cf6'],
    DIA: ['SPDR Dow ETF', 'ssga.com', '#3b82f6'], TLT: ['iShares 20Y Treasury', 'ishares.com', '#64748b'], GLD: ['SPDR Gold', 'ssga.com', '#eab308'],
    SMH: ['VanEck Semiconductor', 'vaneck.com', '#14b8a6'], TQQQ: ['ProShares 3x QQQ', 'proshares.com', '#0ea5e9'], SQQQ: ['ProShares -3x QQQ', 'proshares.com', '#ef4444'],
    NVDA: ['NVIDIA', 'nvidia.com', '#76b900'], AAPL: ['Apple', 'apple.com', '#9ca3af'], MSFT: ['Microsoft', 'microsoft.com', '#0ea5e9'],
    AMZN: ['Amazon', 'amazon.com', '#f59e0b'], META: ['Meta', 'meta.com', '#3b82f6'], GOOGL: ['Alphabet', 'google.com', '#22c55e'],
    TSLA: ['Tesla', 'tesla.com', '#ef4444'], AMD: ['AMD', 'amd.com', '#22c55e'], AVGO: ['Broadcom', 'broadcom.com', '#ef4444'],
    NFLX: ['Netflix', 'netflix.com', '#ef4444'], PLTR: ['Palantir', 'palantir.com', '#64748b'], INTC: ['Intel', 'intel.com', '#3b82f6'],
    TSM: ['TSMC', 'tsmc.com', '#ef4444'], ASML: ['ASML', 'asml.com', '#3b82f6'], MU: ['Micron', 'micron.com', '#3b82f6'],
    SMCI: ['Super Micro', 'supermicro.com', '#22c55e'], COIN: ['Coinbase', 'coinbase.com', '#3b82f6'], MSTR: ['Strategy', 'strategy.com', '#ef4444'],
    JPM: ['JPMorgan Chase', 'jpmorganchase.com', '#64748b'], GS: ['Goldman Sachs', 'goldmansachs.com', '#38bdf8'], BAC: ['Bank of America', 'bankofamerica.com', '#ef4444'],
    XOM: ['Exxon Mobil', 'exxonmobil.com', '#ef4444'], JNJ: ['Johnson & Johnson', 'jnj.com', '#ef4444'], KO: ['Coca-Cola', 'coca-colacompany.com', '#ef4444'],
    WMT: ['Walmart', 'walmart.com', '#3b82f6'], 'BRK-B': ['Berkshire Hathaway', 'berkshirehathaway.com', '#64748b'], V: ['Visa', 'visa.com', '#3b82f6'],
    'GALP.LS': ['Galp Energia', 'galp.com', '#f97316'], 'EDP.LS': ['EDP', 'edp.com', '#22c55e'], 'BCP.LS': ['Millennium bcp', 'millenniumbcp.pt', '#ef4444'],
    'BTC-USD': ['Bitcoin', '', '#f7931a'], 'ETH-USD': ['Ethereum', '', '#627eea'], 'SOL-USD': ['Solana', '', '#14f195'],
    'XRP-USD': ['XRP', '', '#64748b'], 'DOGE-USD': ['Dogecoin', '', '#c2a633'], 'BNB-USD': ['BNB', '', '#f3ba2f'],
  };
  const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h},55%,42%)`; };
  const mono = s => /=F$/.test(s) ? s.replace('=F', '') : /^\^/.test(s) ? s.slice(1, 4) : /-USD$/.test(s) ? s.replace('-USD', '').slice(0, 4) : /=X$/.test(s) ? s.slice(0, 3) : s.replace(/\..*$/, '').slice(0, 4);
  const sources = sym => {
    const m = M[sym] || [], dom = m[1], out = [];
    if (dom) out.push(`https://www.google.com/s2/favicons?domain=${dom}&sz=64`);
    if (/-USD$/.test(sym)) out.push(`https://assets.coincap.io/assets/icons/${sym.replace('-USD', '').toLowerCase()}@2x.png`);
    else if (!/[=^]/.test(sym) && !m[1]) out.push(`https://financialmodelingprep.com/image-stock/${sym.replace(/\..*$/, '')}.png`);
    else if (!/[=^]/.test(sym)) out.push(`https://financialmodelingprep.com/image-stock/${sym.replace(/\..*$/, '')}.png`);
    return out;
  };
  const name = sym => (M[sym] || [])[0] || '';
  const color = sym => (M[sym] || [])[2] || hue(sym);
  // markup: monogram underneath, logo image on top (removed if it fails to load)
  function html(sym, px = 22) {
    if (window.SETTINGS && SETTINGS.get().logos === false) return '';
    const srcs = sources(sym), t = mono(sym);
    const fs = Math.max(7, Math.round(px * (t.length > 3 ? .3 : t.length > 2 ? .36 : .42)));
    return `<span class="lg" style="--lg:${px}px;--lgc:${color(sym)};--lgf:${fs}px"><b>${t}</b>${srcs.length ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" data-sym="${sym}" data-i="0" src="${srcs[0]}" onerror="LOGOS.fail(this)">` : ''}</span>`;
  }
  function fail(img) {
    const srcs = sources(img.dataset.sym), i = +img.dataset.i + 1;
    if (i < srcs.length) { img.dataset.i = i; img.src = srcs[i]; } else img.remove();
  }
  return { html, fail, name, color, mono, META: M };
})();
