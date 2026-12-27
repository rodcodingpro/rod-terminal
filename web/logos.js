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
  // ---- drawn pictures for things that have no company logo: metals, oil, gas, grains, bonds, index futures
  const svg = (bg, body) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#g)"/>${body}</svg>`);
  const bar = (a, b, c) => svg([a, b], `<path d="M13 40 L21 24 H43 L51 40 Z" fill="${c}"/><path d="M21 24 H43 L40 29 H24 Z" fill="#fff" opacity=".55"/><rect x="13" y="40" width="38" height="5" rx="1.5" fill="#000" opacity=".25"/>`);
  const ART = {
    gold: bar('#fde047', '#b45309', '#fbbf24'), silver: bar('#e2e8f0', '#64748b', '#cbd5e1'), plat: bar('#e5e7eb', '#475569', '#d1d5db'), pall: bar('#cbd5e1', '#334155', '#b6c2d0'),
    copper: bar('#fb923c', '#7c2d12', '#ea580c'),
    oil: svg(['#44403c', '#0c0a09'], '<path d="M32 12 C32 12 18 28 18 38 a14 14 0 0 0 28 0 C46 28 32 12 32 12Z" fill="#f5f5f4"/><path d="M26 38 a6 6 0 0 0 6 6" stroke="#44403c" stroke-width="3" fill="none" stroke-linecap="round"/>'),
    gas: svg(['#38bdf8', '#075985'], '<path d="M33 11 C36 21 46 26 46 38 a14 14 0 0 1-28 0 C18 31 22 27 25 22 C26 27 29 28 30 28 C30 22 31 16 33 11Z" fill="#fff"/><path d="M32 52 a7 7 0 0 1-7-7 c0-4 4-6 6-10 c1 3 8 6 8 10 a7 7 0 0 1-7 7Z" fill="#38bdf8"/>'),
    grain: svg(['#facc15', '#a16207'], '<path d="M32 52 V20" stroke="#fff7d6" stroke-width="3" stroke-linecap="round"/><g fill="#fff7d6"><ellipse cx="25" cy="26" rx="4" ry="7" transform="rotate(-30 25 26)"/><ellipse cx="39" cy="26" rx="4" ry="7" transform="rotate(30 39 26)"/><ellipse cx="25" cy="38" rx="4" ry="7" transform="rotate(-30 25 38)"/><ellipse cx="39" cy="38" rx="4" ry="7" transform="rotate(30 39 38)"/><ellipse cx="32" cy="16" rx="3.5" ry="6"/></g>'),
    bond: svg(['#64748b', '#1e293b'], '<path d="M14 26 L32 14 L50 26 Z" fill="#e2e8f0"/><g fill="#e2e8f0"><rect x="18" y="28" width="5" height="16"/><rect x="29.5" y="28" width="5" height="16"/><rect x="41" y="28" width="5" height="16"/><rect x="14" y="46" width="36" height="5" rx="1"/></g>'),
    idx: svg(['#334155', '#0f172a'], '<g stroke-linecap="round"><path d="M19 18 V46 M32 14 V40 M45 22 V50" stroke="#94a3b8" stroke-width="2"/><rect x="15" y="24" width="8" height="14" fill="#22c55e"/><rect x="28" y="20" width="8" height="14" fill="#ef4444"/><rect x="41" y="30" width="8" height="14" fill="#22c55e"/></g>'),
    usd: svg(['#22c55e', '#14532d'], '<text x="32" y="43" font-family="Arial" font-weight="700" font-size="32" fill="#fff" text-anchor="middle">$</text>'),
    cattle: svg(['#a16207', '#451a03'], '<path d="M14 20 q4 8 10 8 h16 q6 0 10-8 q-2 12-8 14 v6 a8 8 0 0 1-16 0 v-6 q-6-2-8-14Z" fill="#fde68a"/>'),
    etf: svg(['#0ea5e9', '#1e3a8a'], '<circle cx="32" cy="32" r="15" fill="#e0f2fe"/><path d="M32 32 V17 A15 15 0 0 1 45 39.5 Z" fill="#0ea5e9"/><path d="M32 32 L45 39.5 A15 15 0 0 1 19 39.5 Z" fill="#22c55e"/>'),
    soft: svg(['#a16207', '#422006'], '<ellipse cx="32" cy="32" rx="12" ry="17" fill="#fde7c3" transform="rotate(25 32 32)"/><path d="M26 18 q10 12 12 28" stroke="#a16207" stroke-width="3" fill="none"/>'),
  };
  const FX = { EUR: 'eu', USD: 'us', GBP: 'gb', JPY: 'jp', CHF: 'ch', AUD: 'au', CAD: 'ca', NZD: 'nz', CNY: 'cn', CNH: 'cn', MXN: 'mx', SEK: 'se', NOK: 'no', TRY: 'tr', BRL: 'br', INR: 'in', ZAR: 'za', SGD: 'sg', HKD: 'hk', KRW: 'kr' };
  const art = sym => {
    const r = sym.replace(/=F$/, '').replace(/[0-9]+$/, '');
    if (/^\^(TNX|FVX|TYX)$/.test(sym) || /^(ZN|ZB|ZF|ZT|UB|TN)$/.test(r)) return ART.bond;
    if (/^(DX-Y\.NYB|DX)$/.test(sym) || sym === 'DX=F') return ART.usd;
    if (!/=F$/.test(sym)) return '';
    if (/^(GC|MGC|YG|QO)$/.test(r)) return ART.gold; if (/^(SI|SIL|QI)$/.test(r)) return ART.silver; if (r === 'PL') return ART.plat; if (r === 'PA') return ART.pall; if (/^(HG|MHG)$/.test(r)) return ART.copper;
    if (/^(CL|MCL|QM|BZ|RB|HO)$/.test(r)) return ART.oil; if (/^(NG|QG|MNG)$/.test(r)) return ART.gas;
    if (/^(ZC|ZW|ZS|ZM|ZL|ZO|KE|ZR)$/.test(r)) return ART.grain; if (/^(LE|GF|HE)$/.test(r)) return ART.cattle; if (/^(KC|CC|SB|CT|OJ)$/.test(r)) return ART.soft;
    if (/^(NQ|MNQ|ES|MES|YM|MYM|RTY|M2K|NKD|EMD)$/.test(r)) return ART.idx;
    return '';
  };
  const sources = sym => {
    const m = M[sym] || [], dom = m[1], out = [], a = art(sym);
    if (a && !dom) out.push(a);
    if (/=X$/.test(sym)) { const c = FX[sym.slice(0, 3)]; if (c) out.push(`https://flagcdn.com/w80/${c}.png`); }
    if (/-USD$/.test(sym)) out.push(`https://assets.coincap.io/assets/icons/${sym.replace('-USD', '').toLowerCase()}@2x.png`, `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${sym.replace('-USD', '').toLowerCase()}.png`);
    else if (!/[=^]/.test(sym)) out.push(`https://financialmodelingprep.com/image-stock/${sym.replace(/\..*$/, '')}.png`);
    const ed = dom || (/^XL[A-Z]$/.test(sym) || /^(SPY|DIA|MDY|SLV|KRE|KBE|XBI|XOP|XHB|XRT|XME|GDX)$/.test(sym) ? 'ssga.com' : /^V[A-Z]{2,3}$/.test(sym) ? 'vanguard.com' : /^ARK[A-Z]$/.test(sym) ? 'ark-funds.com' : /^(IVV|EF[A-Z]|EW[A-Z]|IY[A-Z]|IJ[A-Z]|IB[A-Z]|SH[VY])$/.test(sym) ? 'ishares.com' : /^(QQQ[A-Z]?|RSP|SPLG)$/.test(sym) ? 'invesco.com' : '');
    if (ed) out.push(`https://www.google.com/s2/favicons?domain=${ed}&sz=128`, `https://icons.duckduckgo.com/ip3/${ed}.ico`);
    if (a && dom) out.push(a);
    if (/^\^/.test(sym)) out.push(ART.idx);
    else if (!/[=]/.test(sym) && /^[A-Z]{3,5}$/.test(sym) && /^(XL[A-Z]|SOX[A-Z]|SMH|SOXX|ARK[A-Z]|VT[A-Z]*|V[A-Z]{2}|I[A-Z]{3}|TQQQ|SQQQ|SPXL|SPXS|UPRO|SDS|SSO|TNA|TZA|USO|UNG|SLV|GDX|GDXJ|HYG|LQD|AGG|BND|EEM|EFA|FXI|KWEB|XBI|IBIT|FBTC|BITO|ETHA|SCHD|JEPI|JEPQ|DIA|IWM|TLT|IEF|SHY)$/.test(sym)) out.push(ART.etf);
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
