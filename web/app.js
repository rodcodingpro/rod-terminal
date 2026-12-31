/* Quant Terminal front-end. Talks to the local Python server (/api/*). */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const S = { sym: 'NQ=F', iv: '5m', period: '5d', tab: 'signals', watch: [], quotes: {}, lab: null, surfSym: 'QQQ' };
const fmt = QT.fmt, pct = (v, d = 2) => v == null ? '—' : (v * 100).toFixed(d) + '%';
const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
const COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ef4444', '#06b6d4', '#ec4899', '#eab308'];
const PV = { 'NQ=F': 20, 'MNQ=F': 2, 'ES=F': 50, 'MES=F': 5, 'YM=F': 5, 'RTY=F': 50, 'GC=F': 100, 'CL=F': 1000 };
const dec = s => s.includes('=X') ? (s.includes('JPY') ? 3 : 5) : 2;          // forex: 5 decimals (JPY pairs 3)
const px = (s, v) => { if (v == null || !isFinite(v)) return '—'; if (s && s.includes('=X')) return v.toFixed(dec(s)); if (s && s.endsWith('-USD') && Math.abs(v) < 10) return v.toFixed(Math.abs(v) < 1 ? 5 : 4); return fmt(v); };

// the names people type -> the names Yahoo uses (an index needs ^ in front)
const SYM_ALIAS = { NDX: '^NDX', NAS100: '^NDX', US100: '^NDX', IXIC: '^IXIC', SPX: '^GSPC', SP500: '^GSPC', US500: '^GSPC', GSPC: '^GSPC', DJI: '^DJI', DJIA: '^DJI', US30: '^DJI', RUT: '^RUT', VIX: '^VIX', VXN: '^VXN', TNX: '^TNX', DXY: 'DX-Y.NYB', NQ: 'NQ=F', MNQ: 'MNQ=F', MES: 'MES=F', RTY: 'RTY=F' };
const realSym = s => {
  s = String(s || '').toUpperCase().trim(); if (SYM_ALIAS[s]) return SYM_ALIAS[s];
  let m = s.match(/^(NQ|MNQ|ES|MES|YM|RTY|GC|CL)1!$/); if (m) return m[1] + '=F';
  m = s.match(/^(BTC|ETH|SOL|XRP|DOGE|BNB|ADA)USDT?$/); if (m) return m[1] + '-USD';
  return /^(EUR|GBP|AUD|NZD|USD)(USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD)$/.test(s) && s.slice(0, 3) !== s.slice(3) ? s + '=X' : s;
};
let _fails = 0, _bad = '', _probeT = 0;
function staleBar(txt) {
  let b = document.getElementById('stale-bar'); if (!b && !txt) return;
  if (!b) { b = document.createElement('div'); b.id = 'stale-bar'; document.body.appendChild(b); }
  if (txt) b.textContent = txt; b.style.display = txt ? 'block' : 'none';
}
const badText = s => `${s} was not found. Check the spelling, or pick it from the search list.`;
async function dataOk(ok) {     // red banner when prices stop: first find out if it is the data source or only this symbol
  _fails = ok ? 0 : _fails + 1;
  if (_fails < 3) { if (ok && !_bad) staleBar(''); return; }
  if (_bad || Date.now() - _probeT < 10000) return; _probeT = Date.now();
  const sym = S.sym, ask = s => fetch('/api/quote?book=0&s=' + encodeURIComponent(s)).then(r => r.json()).catch(() => ({ error: 'no answer' }));
  const [other, own] = await Promise.all([ask(sym === 'NQ=F' ? 'ES=F' : 'NQ=F'), ask(sym)]);
  if (sym !== S.sym) return;
  if (!own.error && own.last > 0) return;                       // this symbol is fine: some other request failed
  if (other.error || !(other.last > 0)) { staleBar('DATA NOT UPDATING: the data source (Yahoo) is not answering. Numbers on screen may be old.'); return; }
  _bad = sym; staleBar(own.last > 0 ? `No new prices for ${sym} right now. Trying again by itself.` : badText(sym));
}
// a small chart of a LAYOUT: only the chart, its live price and its gamma levels. No tabs, news, watchlist or order book.
const PANEL = /[?&]panel=1/.test(location.search);   // one panel of MY SCREENS (desk.html)
const SOLO = /[?&]solo=/.test(location.search) && !/[?&]tab=/.test(location.search);
// The browser sends at most 6 requests at a time, shared by ALL charts on the screen. Candles go first, then live prices; slow work waits.
const GATE = (() => {
  try { if (window.parent !== window && window.parent.__gate) return window.parent.__gate; } catch (e) { }
  const MAX = [6, 3, 3], run = new Set(), wait = [], kind = p => /^bars/.test(p) ? 0 : /^quote\?/.test(p) ? 1 : 2, gone = j => { try { return j.w.closed || j.w.document !== j.doc; } catch (e) { return true; } };
  const next = () => {
    for (let lv = 0; lv < 3; lv++) for (let i = 0; i < wait.length && run.size < 6; i++) {
      const j = wait[i]; if (j.lv !== lv) continue;
      const act = [...run]; if (act.filter(x => x.lv === lv).length >= MAX[lv] || (j.slow && act.some(x => x.slow))) continue;
      wait.splice(i--, 1); if (gone(j)) continue;
      run.add(j); j.t = Date.now(); const end = () => { if (run.delete(j)) next(); };
      try { j.fn().then(v => { end(); j.ok(v); }, e => { end(); j.no(e); }); } catch (e) { end(); j.no(e); }
    }
  };
  setInterval(() => { let n = 0; for (const j of [...run]) if (gone(j) || Date.now() - j.t > 100000) { run.delete(j); n++; } if (n) next(); }, 1500);   // a chart that was closed gives its place back
  return window.__gate = { add: (w, path, fn) => new Promise((ok, no) => { wait.push({ w, doc: w.document, fn, ok, no, lv: kind(path), slow: /^exprange/.test(path) }); next(); }) };
})();
const _inflight = {};
function api(path) {            // same request already running -> share it (no pile-up on a slow connection)
  if (_inflight[path]) return _inflight[path];
  const ctl = new AbortController(); let to = 0;
  const p = GATE.add(window, path, async () => {
    to = setTimeout(() => ctl.abort(), 90000);
    let sh = null; if (PANEL) try { sh = window.parent.__share || null; } catch (e) { }   // many panels, same question: the screen asks once
    const r = sh ? await sh(path) : await fetch('/api/' + path, { signal: ctl.signal });
    const j = sh ? JSON.parse(r.text) : await r.json();
    if (r.ok && window.BOOT) BOOT.mark('srv');
    if (r.status === 401 && AUTH.me) { location.reload(); }
    if (!r.ok || j.error) throw new Error(j.error || r.status);
    dataOk(true);
    return j;
  }).catch(e => { if (!/^(DEMO|401)/.test(String(e.message))) dataOk(false); throw e; }).finally(() => { clearTimeout(to); delete _inflight[path]; });
  return _inflight[path] = p;
}
const isDaily = iv => /(d|wk|mo)$/.test(iv);
const tz = () => (window.SETTINGS ? SETTINGS.get().tz : 'America/New_York');
// ?full=1, 2, 3... = one more full window (another monitor). Each keeps its own page, layout, time frame and symbol; everything else is shared
const FULL2 = +(location.search.match(/[?&]full=(\d+)/) || [])[1] || 0, W2 = '.w' + (FULL2 + 1), OWN2 = new Set(['rod.ws', 'rod.mc', 'rod.tf', 'rod.tabpin', 'rod.tabbar.off', 'rod.hide', 'rod.bcol']);
const LS = {
  get(k, d) { try { const v = (FULL2 && OWN2.has(k) ? localStorage.getItem(k + W2) : null) || localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(FULL2 && OWN2.has(k) ? k + W2 : k, JSON.stringify(v)); } catch (e) { } }
};
if (FULL2 && navigator.locks) navigator.locks.request('rod-full-' + FULL2, { ifAvailable: true }, l => l && new Promise(() => { }));   // says that this window number is in use, until it closes
if (FULL2 && !localStorage.getItem('rod.mc' + W2)) {   // first time: copy the layout. The copied charts get their own ids, so their indicators are separate
  const m = LS.get('rod.mc', null), ids = {}; if (m) {
    const fresh = p => { if (!p || !p.id) return; if (!ids[p.id]) { ids[p.id] = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); const v = LS.get('qt.inds.' + p.id, null); if (v) LS.set('qt.inds.' + ids[p.id], v); } p.id = ids[p.id]; };
    (m.panes || []).forEach(fresh); (m.own || []).forEach(o => (o.panes || []).forEach(fresh)); LS.set('rod.mc', m); }
}
const nyTime = (t, long) => {
  const d = new Date(t * 1000);
  const o = long ? (isDaily(S.iv) ? { year: 'numeric', month: 'short', day: '2-digit', timeZone: tz() } : { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz() })
    : (isDaily(S.iv) ? { month: 'short', year: '2-digit', timeZone: tz() } : { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz() });
  return d.toLocaleString('en-US', o);
};

// ------------------------------------------------------------------ clock + status
function clocks() {
  const t = new Date();
  $('#clock-ny').innerHTML = `<span class="dim">NY</span> ${t.toLocaleTimeString('en-GB', { timeZone: 'America/New_York' })}`;
  $('#clock-lx').innerHTML = `<span class="dim">LIS</span> ${t.toLocaleTimeString('en-GB', { timeZone: 'Europe/Lisbon' })}`;
}
function feedNoticeClose() {
  S.noticeKey = null; clearTimeout(S.noticeT);
  const el = document.getElementById('feed-notice'); if (!el) return;
  el.classList.add('out'); setTimeout(() => el.remove(), 450);
}
function feedNotice(n, key) {
  if (S.noticeKey === key) return;
  S.noticeKey = key;
  let el = document.getElementById('feed-notice');
  if (el) el.remove();
  el = document.createElement('div'); el.id = 'feed-notice'; el.setAttribute('role', 'status'); document.body.appendChild(el);
  el.className = 'feed-notice ' + n.kind;
  el.innerHTML = '<div class="fn-bar"><i></i></div><button class="fn-x" aria-label="Close notice">×</button>' +
    '<div class="fn-head"><span class="fn-orb"><i></i><i></i><b></b></span><div><div class="fn-k">Market notice</div><div class="fn-t"></div></div></div>' +
    '<div class="fn-sep"></div><div class="fn-rows"></div>';
  el.querySelector('.fn-t').textContent = n.title;
  const body = el.querySelector('.fn-rows');
  n.rows.forEach(([k, v], i) => { const r = document.createElement('div'); r.className = 'fn-row'; r.style.animationDelay = (0.35 + i * 0.12) + 's';
    const kk = document.createElement('div'); kk.className = 'fn-rk'; kk.textContent = k; const vv = document.createElement('div'); vv.className = 'fn-rv'; vv.textContent = v; r.append(kk, vv); body.appendChild(r); });
  el.querySelector('.fn-x').onclick = feedNoticeClose;
  clearTimeout(S.noticeT);
  S.noticeT = setTimeout(() => { el.classList.add('out'); setTimeout(() => { if (el.isConnected) el.remove(); }, 450); }, 15000);   // closes by itself; the badge at the top stays
}

// Notice only on US market holidays / early closes (once per day). No notice for feed problems: the app retries by itself.
const HOLIDAYS = { '2026-01-01': 'New Year’s Day', '2026-01-19': 'Martin Luther King Jr. Day', '2026-02-16': 'Presidents’ Day', '2026-04-03': 'Good Friday', '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Independence Day (observed)', '2026-09-07': 'Labor Day', '2026-11-26': 'Thanksgiving Day', '2026-12-25': 'Christmas Day',
  '2027-01-01': 'New Year’s Day', '2027-01-18': 'Martin Luther King Jr. Day', '2027-02-15': 'Presidents’ Day', '2027-03-26': 'Good Friday', '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth (observed)', '2027-07-05': 'Independence Day (observed)', '2027-09-06': 'Labor Day', '2027-11-25': 'Thanksgiving Day', '2027-12-24': 'Christmas Day (observed)' };
const EARLY = { '2026-11-27': 'Day after Thanksgiving', '2026-12-24': 'Christmas Eve', '2027-11-26': 'Day after Thanksgiving' };
function holidayNotice() {
  const d = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const h = HOLIDAYS[d], e = EARLY[d]; if (!h && !e) { if (S.noticeKey) feedNoticeClose(); return; }
  try { if (LS.get('rod.holidayShown', '') === d) return; LS.set('rod.holidayShown', d); } catch (_) {}
  feedNotice(h ? { kind: 'info', title: 'US markets are closed today', rows: [['Holiday', h], ['Impact', 'No new regular-session prices for stocks, ETFs and index futures (CME futures follow a holiday schedule). Crypto and forex are not affected.']] }
               : { kind: 'info', title: 'US markets close early today', rows: [['Occasion', e], ['Schedule', 'Stocks and ETFs close at 1:00 p.m. New York time; CME equity futures close earlier than usual.']] }, 'hol-' + d);
}
async function status() {
  try {
    const s = await api('status');
    const b = $('#feed');
    b.className = 'badge ' + (s.demo ? 'demo' : 'live');
    b.textContent = s.demo ? 'DEMO DATA' : (s.ibkr === 'connected' ? 'LIVE · IBKR' : 'LIVE'); b.title = s.demo ? '' : 'Source: Yahoo Finance (a few minutes late)';
    holidayNotice();
    $('#errors').textContent = s.errors.length ? 'Warning: ' + s.errors.at(-1) : '';
    if (!S.watch.length) S.watch = s.watchlist;
  } catch (e) { $('#feed').className = 'badge err'; $('#feed').textContent = 'SERVER OFFLINE'; }
}

// ------------------------------------------------------------------ watchlist, tape, gauges
const _w = x => x.split(/\s+/).filter(Boolean);
const WL_DEF = { v: 4, active: 'Key', lists: {
  'Key': ['NQ=F', 'ES=F', 'MNQ=F', 'MES=F', 'YM=F', 'QQQ', 'SPY', '^VIX', '^VXN', 'BTC-USD'],
  'Futures': _w('NQ=F ES=F MNQ=F MES=F YM=F MYM=F RTY=F M2K=F GC=F MGC=F SI=F HG=F PL=F PA=F CL=F BZ=F NG=F RB=F HO=F ZN=F ZB=F ZF=F ZT=F ZC=F ZW=F ZS=F ZL=F ZM=F KC=F CT=F SB=F CC=F LE=F HE=F 6E=F 6B=F 6J=F 6A=F 6C=F 6S=F BTC=F ETH=F'),
  'CME contracts': _w('MNQZ26.CME NQZ26.CME ESZ26.CME MESZ26.CME YMZ26.CME RTYZ26.CME MNQH27.CME NQH27.CME ESH27.CME'),
  'Index futures': ['MNQ=F', 'NQ=F', 'ES=F', 'MES=F'],
  'Stocks': _w('NVDA AAPL MSFT AMZN META GOOGL GOOG TSLA AVGO ORCL AMD NFLX PLTR TSM ASML ADBE CRM INTC QCOM MU AMAT LRCX KLAC ARM SMCI PANW CRWD SNOW SHOP UBER ABNB COIN MSTR HOOD SOFI RBLX DELL IBM CSCO NOW INTU TXN'),
  'Stocks · Other': _w('JPM BAC GS MS WFC C BLK V MA AXP BRK-B UNH LLY JNJ PFE MRK ABBV TMO ISRG XOM CVX COP OXY SLB WMT COST HD LOW TGT NKE MCD SBUX KO PEP PG DIS BA CAT GE HON LMT RTX F GM T VZ'),
  'Indices & ETFs': _w('^GSPC ^NDX ^DJI ^RUT ^FTSE ^GDAXI ^N225 ^HSI SPY QQQ IWM DIA VTI VOO SMH SOXX XLK XLF XLE XLV XLY XLP XLI XLU ARKK TQQQ SQQQ UVXY TLT IEF HYG LQD GLD SLV USO UNG EEM EFA FXI'),
  'Crypto': _w('BTC-USD ETH-USD SOL-USD XRP-USD BNB-USD DOGE-USD ADA-USD AVAX-USD LINK-USD DOT-USD TRX-USD LTC-USD BCH-USD NEAR-USD UNI7083-USD ATOM-USD XLM-USD ETC-USD FIL-USD APT-USD ARB11841-USD OP-USD INJ-USD SUI20947-USD SHIB-USD PEPE24478-USD TON11419-USD HBAR-USD AAVE-USD MKR-USD'),
  'Forex': _w('EURUSD=X GBPUSD=X USDJPY=X USDCHF=X AUDUSD=X NZDUSD=X USDCAD=X EURGBP=X EURJPY=X GBPJPY=X EURCHF=X AUDJPY=X CADJPY=X CHFJPY=X NZDJPY=X EURAUD=X EURCAD=X EURNZD=X GBPAUD=X GBPCAD=X GBPCHF=X AUDCAD=X AUDNZD=X USDMXN=X USDBRL=X USDZAR=X USDTRY=X USDSEK=X USDNOK=X USDSGD=X USDHKD=X USDCNH=X USDINR=X'),
  'Macro & vol': ['^VIX', '^VXN', '^TNX', '^FVX', '^TYX', 'DX-Y.NYB', 'GC=F', 'CL=F', 'HG=F'],
  'My list': ['NQ=F', 'QQQ', 'NVDA', 'BTC-USD'] } };
let WL = LS.get('rod.watchlists', WL_DEF);
// one-time refresh of the built-in lists (keeps the user's own lists and extra symbols)
if (!WL.v || WL.v < WL_DEF.v) {
  const old = WL.lists || {}, o = {};
  for (const k in WL_DEF.lists) o[k] = (k === 'My list' || k === 'Key') && old[k] ? old[k] : [...WL_DEF.lists[k]];
  for (const k in old) if (!(k in o) && !['FX', 'Forex'].includes(k)) o[k] = old[k];
  WL = { v: WL_DEF.v, active: o[WL.active] ? WL.active : 'Key', lists: o, open: WL.open }; LS.set('rod.watchlists', WL);
}
if (!WL.open) WL.open = ['Key', 'Futures']; WL.full = WL.full || [];
const wlVis = () => { const o = []; for (const n in WL.lists) if (WL.open.includes(n)) o.push(...(WL.full.includes(n) ? WL.lists[n] : WL.lists[n].slice(0, WL_CAP))); return [...new Set(o)]; };
const GAUGE_SYMS = ['^VIX', '^VXN', '^TNX', 'DX-Y.NYB'];
const wlSort = { k: null, dir: 1 }, WL_CAP = 8;
const wlSave = () => LS.set('rod.watchlists', WL);
function renderWLTabs() {
  $('#wl-tabs').innerHTML = Object.keys(WL.lists).map(n => `<button class="${n === WL.active ? 'on' : ''}" data-wl="${n}">${n}<span>${WL.lists[n].length}</span></button>`).join('');
  $$('#wl-tabs [data-wl]').forEach(b => {
    b.onclick = () => { WL.active = b.dataset.wl; wlSort.k = null; wlSave(); renderWLTabs(); renderWatch(); watch(); };
    b.ondragover = e => { e.preventDefault(); b.classList.add('drop'); }; b.ondragleave = () => b.classList.remove('drop');
    b.ondrop = e => { e.preventDefault(); b.classList.remove('drop'); const sym = e.dataTransfer.getData('text/plain'), l = WL.lists[b.dataset.wl];
      if (sym && !l.includes(sym)) { l.push(sym); wlSave(); renderWLTabs(); UI.toast(`Copied <b>${sym}</b> to ${b.dataset.wl}`, 'ok'); } };
  });
}
function wlAdd(sym) {
  const l = WL.lists[WL.active]; sym = realSym(sym);
  if (l.includes(sym)) { UI.toast(`${sym} is already in ${WL.active}`, 'info'); return; }
  l.push(sym); wlSave(); renderWLTabs(); renderWatch(); watch(); UI.toast(`Added <b>${sym}</b> to ${WL.active}`, 'ok');
}
// real-time colours: last price turns green on an uptick, red on a downtick (with a short flash)
S.tick = {};
function noteTick(sym, last) {
  const prev = S.quotes[sym] && S.quotes[sym].last;
  if (prev != null && last != null && last !== prev) S.tick[sym] = { dir: last > prev ? 'up' : 'dn', t: Date.now() };
}
const tickCls = sym => { const t = S.tick[sym]; return t ? `tk-${t.dir}${Date.now() - t.t < 1500 ? ' fl-' + t.dir : ''}` : ''; };
function tickCell(sym) {
  const q = S.quotes[sym], td = document.querySelector(`#watch tr[data-s="${CSS.escape(sym)}"] td:nth-child(2)`); if (!q || !td) return;
  td.textContent = px(q.symbol, q.last); td.className = ''; void td.offsetWidth; td.className = tickCls(sym);
}
function renderWatch() {
  const row = (sym, ln) => { const q = S.quotes[sym];
    return `<tr data-s="${sym}" data-l="${ln}" draggable="true" class="${sym === S.sym ? 'sel' : ''}"><td><span class="grip">⋮⋮</span>${LOGOS.html(sym, 22)}<span class="wl-nm"><b>${sym}</b><small>${LOGOS.name(sym)}</small></span>${window.PAPER && PAPER.account.pos[sym] ? ' <i class="pdot" title="open paper position"></i>' : ''}</td><td class="${tickCls(sym)}">${q ? px(q.symbol, q.last) : '…'}</td><td class="${q ? cls(q.change_pct) : ''}">${q ? (q.change_pct * 100).toFixed(2) + '%' : ''}<b class="wl-x" data-x="${sym}" data-l="${ln}" title="remove">✕</b></td></tr>`; };
  let html = '';
  for (const n in WL.lists) {
    const open = WL.open.includes(n), full = WL.full.includes(n); let list = [...WL.lists[n]];
    if (wlSort.k) list.sort((a, b) => { const qa = S.quotes[a] || {}, qb = S.quotes[b] || {}; const va = wlSort.k === 'symbol' ? a : qa[wlSort.k], vb = wlSort.k === 'symbol' ? b : qb[wlSort.k]; return (va > vb ? 1 : va < vb ? -1 : 0) * wlSort.dir; });
    html += `<tr class="wl-sec ${open ? 'open' : ''}" data-sec="${n}"><td colspan="3"><i class="wl-car"></i><b>${n.toUpperCase()}</b><span class="wl-n">${list.length}</span><button class="wl-plus" data-plus="${n}" title="Add a symbol to ${n}">+</button></td></tr>`;
    if (open) { html += (full ? list : list.slice(0, WL_CAP)).map(sym => row(sym, n)).join(''); if (list.length > WL_CAP) html += `<tr class="wl-more" data-more="${n}"><td colspan="3">${full ? 'Show less' : 'Show all ' + list.length}</td></tr>`; if (!list.length) html += '<tr><td colspan="3" class="dim">Empty. Press + to add.</td></tr>'; }
  }
  $('#watch tbody').innerHTML = html;
  $$('#watch tr[data-s]').forEach(tr => tr.onclick = e => { if (e.target.dataset.x) return; userSymbol(tr.dataset.s); });
  $$('#watch [data-x]').forEach(x => x.onclick = () => { const ln = x.dataset.l; WL.lists[ln] = WL.lists[ln].filter(s => s !== x.dataset.x); wlSave(); renderWLTabs(); renderWatch(); });
  $$('#watch tr.wl-sec').forEach(tr => tr.onclick = e => { const n = tr.dataset.sec; if (e.target.closest('.wl-plus')) { WL.active = n; if (!WL.open.includes(n)) WL.open.push(n); wlSave(); renderWatch(); const q = $('#wl-q'); q.placeholder = 'Add to ' + n + ': type a name or symbol…'; q.focus(); return; } WL.open = WL.open.includes(n) ? WL.open.filter(x => x !== n) : [...WL.open, n]; wlSave(); renderWatch(); watch(); });
  $$('#watch tr.wl-more').forEach(tr => tr.onclick = () => { const n = tr.dataset.more; WL.full = WL.full.includes(n) ? WL.full.filter(x => x !== n) : [...WL.full, n]; wlSave(); renderWatch(); watch(); });
  // drag rows to reorder inside a section (dropping on another section copies the symbol there)
  $$('#watch tr[data-s]').forEach(tr => {
    tr.ondragstart = e => { e.dataTransfer.setData('text/plain', tr.dataset.s); e.dataTransfer.setData('text/list', tr.dataset.l); e.dataTransfer.effectAllowed = 'move'; tr.classList.add('dragging'); };
    tr.ondragend = () => { tr.classList.remove('dragging'); $$('#watch tr').forEach(x => x.classList.remove('drop-above', 'drop-below')); };
    tr.ondragover = e => { e.preventDefault(); const r = tr.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2; $$('#watch tr').forEach(x => x.classList.remove('drop-above', 'drop-below')); tr.classList.add(below ? 'drop-below' : 'drop-above'); };
    tr.ondrop = e => {
      e.preventDefault(); const from = e.dataTransfer.getData('text/plain'), fl = e.dataTransfer.getData('text/list'), to = tr.dataset.s, ln = tr.dataset.l; if (!from || from === to) return;
      const r = tr.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2, l = WL.lists[ln].filter(x => x !== from);
      l.splice(l.indexOf(to) + (below ? 1 : 0), 0, from); WL.lists[ln] = l; wlSort.k = null; wlSave(); renderWatch();
    };
  });
  $$('#watch th[data-k]').forEach(th => { th.classList.toggle('sorted', wlSort.k === th.dataset.k); th.onclick = () => { wlSort.dir = wlSort.k === th.dataset.k ? -wlSort.dir : 1; wlSort.k = th.dataset.k; renderWatch(); }; });
}
let GAUGE_LIST = [], GH = Object.assign({ open: true, hid: [], pick: false }, LS.get('rod.gh', {}));
function renderGH() {
  document.body.classList.toggle('gh-closed', !GH.open); $('#gh-arrow').textContent = GH.open ? '▾' : '▸'; $('#gh-toggle').textContent = GH.open ? 'CLOSE' : 'OPEN'; $('#gh-pick').style.display = GH.open ? '' : 'none';
  $('#gh-chips').style.display = GH.open && GH.pick ? 'flex' : 'none';
  $('#gh-chips').innerHTML = GAUGE_LIST.map(([s, l]) => `<button class="mini ${GH.hid.includes(s) ? '' : 'on'}" data-s="${s}">${l.split(' ')[0]}</button>`).join('');
}
const ghSave = () => { LS.set('rod.gh', GH); renderGH(); watch(); };
$('#gh').addEventListener('click', e => { if (e.target.id === 'gh-pick') { GH.pick = !GH.pick; ghSave(); return; } GH.open = !GH.open; ghSave(); });
$('#gh-chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const s = b.dataset.s; GH.hid = GH.hid.includes(s) ? GH.hid.filter(x => x !== s) : [...GH.hid, s]; ghSave(); });
async function watch() {
  try {
    const list = WL.lists.Key || [];
    const syms = [...new Set([...wlVis(), ...list, ...GAUGE_SYMS, ...(window.PAPER ? Object.keys(PAPER.account.pos) : [])])];
    const qs = await api('watchlist?s=' + encodeURIComponent(syms.join(',')));
    const now = Date.now();
    qs.forEach(q => { if (q.error && (S.quotes[q.symbol] || !q.last)) return; noteTick(q.symbol, q.last); q._t = now; S.quotes[q.symbol] = q; if (window.PAPER && q.symbol !== S.sym) PAPER.feed(q.symbol, q.last); });
    if (window.BOOT && qs.some(q => q.last > 0 && !q.error)) BOOT.mark('quotes');
    renderWatch();
    $('#tape-inner').innerHTML = list.map(s => S.quotes[s]).filter(Boolean).map(q => `<span><b>${q.symbol}</b>${px(q.symbol, q.last)} <span class="${cls(q.change)}">${q.change >= 0 ? '▲' : '▼'} ${px(q.symbol, Math.abs(q.change))} (${(q.change_pct * 100).toFixed(2)}%)</span></span>`).join('');
    { const ti = $('#tape-inner'), w = ti.scrollWidth; if (w && Math.abs(w - (ti._w || 0)) > w * 0.08) { ti._w = w; ti.style.animationDuration = Math.max(40, Math.round(w / 42)) + 's'; } }  // constant, calm speed (~42 px/s) however many symbols
    const g = [['^VIX', 'VIX · S&P 500 implied vol', 10, 50], ['^VXN', 'VXN · Nasdaq-100 implied vol', 12, 60], ['^TNX', 'US 10Y yield %', 3, 5.5], ['DX-Y.NYB', 'Dollar index', 90, 110]];
    GAUGE_LIST = g; renderGH();
    $('#gauges').innerHTML = g.filter(([s]) => S.quotes[s] && !GH.hid.includes(s)).map(([s, label, lo, hi]) => {
      const q = S.quotes[s], f = Math.max(0, Math.min(1, (q.last - lo) / (hi - lo)));
      const col = f > .66 ? 'var(--red)' : f > .4 ? 'var(--amber)' : 'var(--green)';
      return `<div class="gauge" data-s="${s}" title="Open ${s} on the chart"><div class="k">${label}</div><div class="v" style="color:${col}">${px(q.symbol, q.last)} <span class="small ${cls(q.change)}">${(q.change_pct * 100).toFixed(1)}%</span></div><div class="bar"><i style="width:${f * 100}%;background:${col}"></i></div></div>`;
    }).join('');
  } catch (e) { console.warn(e); }
}

// ------------------------------------------------------------------ symbol search (Yahoo search + offline list)
function attachSearch(input, onPick, opts = {}) {
  const box = document.createElement('div'); box.className = 'sbox'; document.body.appendChild(box);
  let items = [], sel = -1, timer = null;
  const close = () => { box.style.display = 'none'; sel = -1; };
  const show = () => {
    if (!items.length) { close(); return; }
    const r = input.getBoundingClientRect(); box.style.left = r.left + 'px'; box.style.top = r.bottom + 3 + 'px'; box.style.minWidth = Math.max(r.width, 340) + 'px'; box.style.display = 'block';
    box.innerHTML = items.map((x, i) => `<div class="si ${i === sel ? 'on' : ''}" data-i="${i}">${LOGOS.html(x.symbol, 20)}<b>${x.symbol}</b><span>${x.name || ''}</span><em>${x.exch || ''}${x.type ? ' · ' + x.type.toLowerCase() : ''}</em></div>`).join('') + (opts.hint ? `<div class="sh">${opts.hint}</div>` : '');
    box.querySelectorAll('.si').forEach(el => el.onmousedown = e => { e.preventDefault(); pick(items[+el.dataset.i].symbol); });
  };
  const pick = sym => { close(); onPick(sym.toUpperCase().trim()); if (opts.clear) input.value = ''; input.blur(); };
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim(); if (!q) { items = []; close(); return; }
    timer = setTimeout(async () => { try { items = await api('search?q=' + encodeURIComponent(q)); sel = -1; show(); } catch (e) { } }, 200);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); show(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); show(); e.preventDefault(); }
    else if (e.key === 'Enter') {
      e.preventDefault(); const typed = input.value.trim().toUpperCase(); if (!typed && sel < 0) return;
      if (sel < 0 && realSym(typed) !== typed) { pick(realSym(typed)); return; }
      const exact = items.find(x => x.symbol.toUpperCase() === typed);
      pick(sel >= 0 && items[sel] ? items[sel].symbol : exact ? exact.symbol : items.length && !/[=^.\-]/.test(typed) ? items[0].symbol : typed);
    }
    else if (e.key === 'Escape') { close(); input.blur(); }
  });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => setTimeout(close, 150));
}

// ------------------------------------------------------------------ timeframes (any N minutes / hours / days / weeks / months)
const TF_ALL = { Minutes: ['1m', '2m', '3m', '5m', '10m', '15m', '20m', '30m', '45m'], Hours: ['1h', '2h', '3h', '4h', '6h', '8h', '12h'], Days: ['1d', '2d', '3d'], Weeks: ['1wk', '2wk'], Months: ['1mo', '3mo', '6mo'] };
let TF_FAV = LS.get('rod.tffav', ['1m', '5m', '15m', '1h', '4h', '1d', '1wk']);
const RANGES = [['3M', '1d', '3mo'], ['6M', '1d', '6mo'], ['1Y', '1d', '1y'], ['5Y', '1d', '5y'], ['10Y', '1wk', '10y'], ['MAX', '1mo', 'max']];
const tfLabel = iv => { const m = iv.match(/^(\d+)(m|h|d|wk|mo)$/); return m ? m[1] + { m: 'm', h: 'H', d: 'D', wk: 'W', mo: 'Mo' }[m[2]] : iv; };
const tfMinutes = iv => { const m = iv.match(/^(\d+)(m|h|d|wk|mo)$/); return m ? +m[1] * { m: 1, h: 60, d: 1440, wk: 10080, mo: 43200 }[m[2]] : 0; };
function autoPeriod(iv) {
  const m = iv.match(/^(\d+)(m|h|d|wk|mo)$/); if (!m) return '5d'; const k = +m[1], u = m[2];
  if (u === 'm') return k < 5 ? '5d' : '1mo';
  if (u === 'h') return k <= 2 ? '6mo' : '1y';
  if (u === 'd') return k === 1 ? '2y' : '5y';
  return u === 'wk' ? '10y' : 'max';
}
function setTF(iv, period, range) { S.iv = iv; S.period = period || autoPeriod(iv); S.range = range || null; LS.set('rod.tf', [S.iv, S.period, S.range]); renderTF(); chart(); try { if (!SOLO && typeof MC !== 'undefined') MC.onTF(S.iv, S.period, S.range); } catch (e) { } }
function renderTF() {
  $('#intervals').innerHTML = TF_FAV.map(iv => `<button data-tf="${iv}" class="${!S.range && S.iv === iv ? 'on' : ''}">${tfLabel(iv)}</button>`).join('') +
    (!S.range && !TF_FAV.includes(S.iv) ? `<button class="on">${tfLabel(S.iv)}</button>` : '');
  $('#tf-ranges').innerHTML = RANGES.map(([l]) => `<button data-r="${l}" class="${S.range === l ? 'on' : ''}">${l}</button>`).join('');
  $$('#intervals [data-tf]').forEach(b => b.onclick = () => setTF(b.dataset.tf));
  $$('#tf-ranges [data-r]').forEach(b => b.onclick = () => { const [l, iv, p] = RANGES.find(r => r[0] === b.dataset.r); setTF(iv, p, l); });
}
let tfTimer = 0;
function tfClose() { clearTimeout(tfTimer); const o = $('.tfmenu'); if (o) o.remove(); }
function tfMenu(open) {
  const old = $('.tfmenu'); if (old) { if (open) return; old.remove(); return; }
  const m = document.createElement('div'); m.className = 'tfmenu';
  m.innerHTML = '<div class="tf-cols">' + Object.entries(TF_ALL).map(([g, ivs]) => `<div class="tf-g"><div class="tf-h">${g}</div><div class="tf-chips">${ivs.map(iv => `<div class="tf-i ${S.iv === iv && !S.range ? 'on' : ''}"><span data-go="${iv}">${tfLabel(iv)}</span><b data-fav="${iv}" title="pin to the top bar">${TF_FAV.includes(iv) ? '★' : '☆'}</b></div>`).join('')}</div></div>`).join('') + '</div>' +
    `<div class="tf-custom"><span class="tf-h">CUSTOM</span><input id="tf-n" type="number" min="1" value="7"><select id="tf-u"><option value="m">min</option><option value="h">hours</option><option value="d">days</option><option value="wk">weeks</option><option value="mo">months</option></select>
     <button id="tf-star" title="pin to the top bar">☆ pin</button><span class="dim small">type a number + Enter</span></div>`;
  m.querySelector('.tf-custom').insertAdjacentHTML('beforebegin', `<div class="tf-g" style="padding:6px 12px 2px"><div class="tf-h">RANGES</div><div class="tf-chips" style="display:flex;flex-wrap:wrap;gap:6px">${RANGES.map(([l]) => `<div class="tf-i ${S.range === l ? 'on' : ''}"><span data-rg="${l}">${l}</span></div>`).join('')}</div></div>`);
  m.querySelectorAll('[data-rg]').forEach(x => x.onclick = () => { const [l, iv, p] = RANGES.find(r => r[0] === x.dataset.rg); setTF(iv, p, l); tfClose(); });
  document.body.appendChild(m); const r = $('#tf-more').getBoundingClientRect(); m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = r.bottom + 2 + 'px';
  const fav = iv => { TF_FAV = TF_FAV.includes(iv) ? TF_FAV.filter(v => v !== iv) : [...TF_FAV, iv].sort((a, b) => tfMinutes(a) - tfMinutes(b)); LS.set('rod.tffav', TF_FAV); renderTF(); };
  m.querySelectorAll('[data-go]').forEach(x => x.onclick = () => { setTF(x.dataset.go); tfClose(); });
  m.querySelectorAll('[data-fav]').forEach(x => x.onclick = () => { fav(x.dataset.fav); x.textContent = TF_FAV.includes(x.dataset.fav) ? '★' : '☆'; });
  const cust = () => `${Math.max(1, Math.round(+$('#tf-n').value || 1))}${$('#tf-u').value}`;
  $('#tf-n').onkeydown = e => { if (e.key === 'Enter') { setTF(cust()); tfClose(); } };
  $('#tf-u').onchange = () => { setTF(cust()); tfClose(); };
  m.querySelector('#tf-star').onclick = () => { const iv = cust(); if (!TF_FAV.includes(iv)) { fav(iv); UI.toast(`${tfLabel(iv)} added to the top bar`, 'ok'); } };
  const keep = () => clearTimeout(tfTimer), leave = () => { clearTimeout(tfTimer); tfTimer = setTimeout(() => { if (!m.contains(document.activeElement) || document.activeElement.tagName === 'BODY') tfClose(); }, 300); };
  m.onmouseenter = keep; m.onmouseleave = leave; $('#tf-more').onmouseleave = leave;
  setTimeout(() => window.addEventListener('mousedown', function h(e) { if (!m.isConnected) { window.removeEventListener('mousedown', h); return; } if (!m.contains(e.target) && !e.target.closest('#tf-more')) { tfClose(); window.removeEventListener('mousedown', h); } }), 0);
}

// ------------------------------------------------------------------ chart
function chartWait(on) {   // "loading" sign when a new symbol or time frame takes a moment
  clearTimeout(chartWait.t); const host = $('#c-main').parentElement; let el = $('#c-wait');
  if (!on) { if (el) el.style.display = 'none'; return; }
  chartWait.t = setTimeout(() => { if (!el) { el = document.createElement('div'); el.id = 'c-wait'; host.appendChild(el); } el.textContent = `Loading ${S.sym} ${tfLabel(S.iv)}...`; el.style.display = 'block'; }, 250);
}
async function chart() {
  const k0 = S.sym + '|' + S.iv + '|' + S.period, onScreen = () => { const m = PC._st.meta; return m.sym + '|' + m.iv + '|' + m.period === k0; };
  if (!onScreen()) chartWait(true);
  try {
    const d = await api(`bars?s=${encodeURIComponent(S.sym)}&interval=${S.iv}&period=${S.period}`);
    if (k0 !== S.sym + '|' + S.iv + '|' + S.period) return;      // symbol/timeframe changed while loading: drop the old answer
    const intraday = !isDaily(S.iv);
    PC.set(d, { sym: S.sym, iv: S.iv, period: S.period, intraday, dec: dec(S.sym), xlabel: nyTime, pointValue: PV[S.sym], ivSec: tfMinutes(S.iv) * 60 }); chartWait(false);
    if (window.BOOT && d.c && d.c.length) BOOT.mark('chart');
    const last = d.c.at(-1), vw = d.vwap ? d.vwap.at(-1) : null, ageMin = d.t.length ? (Date.now() / 1000 - d.t.at(-1)) / 60 : 0;
    const tzn = (tz() || '').split('/').pop().replace('_', ' '), stale = intraday && ageMin > 20 ? ` · <span class="down">last data ${ageMin >= 120 ? Math.round(ageMin / 60) + ' h' : Math.round(ageMin) + ' min'} ago</span>` : intraday && d.src ? ` · <span class="amber" title="Yahoo's futures prices are frozen, so the app uses CNBC for now. They come about one minute late and move about once a minute.">backup prices (${d.src}), ~1 min late</span>` : intraday && PC._st.lagSym === S.sym && PC._st.lag > 90 && PC._st.lag < 1800 ? ` · <span class="amber" title="Free Yahoo data: this market arrives late. The candles use the real market time.">prices ${Math.round(PC._st.lag / 60)} min late</span>` : '';
    $('#chart-sub').innerHTML = (intraday && vw ? `${S.iv} · ${d.c.length} bars · price ${last >= vw ? '<span class="up">ABOVE</span>' : '<span class="down">BELOW</span>'} session VWAP ${fmt(vw)} (${((last / vw - 1) * 100).toFixed(2)}%)` : `${S.iv} · ${d.c.length} bars`) + stale + (intraday ? ` · times: ${tzn}` : '');
  } catch (e) { if (k0 === S.sym + '|' + S.iv + '|' + S.period && !onScreen()) { if (_bad === S.sym) chartWait(false); setTimeout(() => { if (k0 === S.sym + '|' + S.iv + '|' + S.period && !onScreen()) chart(); }, 2000); }   // the new chart did not come: ask again soon
    if (k0 === S.sym + '|' + S.iv + '|' + S.period) $('#chart-sub').innerHTML = _bad === S.sym ? '<span class="amber">No data for this symbol.</span>' : '<span class="amber">No fresh data from Yahoo right now: showing the last real chart, retrying automatically.</span>'; }
}

// ------------------------------------------------------------------ quote + DOM
let _qBusy = false;
async function quote() {
  if (_qBusy) return; _qBusy = true;
  try {
    const qs = S.sym;
    const q = await api('quote?s=' + encodeURIComponent(qs));
    if (qs !== S.sym) return;   // the symbol changed while waiting: this price belongs to the OLD asset, never draw it
    if (q && !q.error && q.last > 0 && _bad) { _bad = ''; staleBar(''); }
    if (!q || q.error || !(q.last > 0)) return;   // the data source failed: keep the last real numbers (never show the fake fallback price)
    // yesterday's close sent as the live price (a sudden jump to exactly that number): ignore it, for the chart and for paper trading
    if (quote.sym === qs && quote.p > 0 && q.last === q.prev_close && Math.abs(q.last / quote.p - 1) > .001) return;
    quote.sym = qs; quote.p = q.last;
    if (q && q.last > 0 && !q.error) { try { if (PC._st.meta.sym === qs) PC.tick(q.last, q.demo ? Date.now() / 1000 : q.time); } catch (e) { } try { FLOW.tick(q.last, q.demo ? 0 : q.time); } catch (e) { } }
    if (window.PAPER) PAPER.feed(S.sym, q.last);
    noteTick(S.sym, q.last); if (S.quotes[S.sym]) { Object.assign(S.quotes[S.sym], { last: q.last, change: q.change, change_pct: q.change_pct }); tickCell(S.sym); }
    $('#quote').innerHTML = `<div class="last ${tickCls(S.sym)}">${px(q.symbol, q.last)}</div>
      <div class="chg ${cls(q.change)}">${q.change >= 0 ? '▲' : '▼'} ${px(q.symbol, Math.abs(q.change))}  (${(q.change_pct * 100).toFixed(2)}%)</div>
      <span class="k">BID</span><span class="v up">${px(q.symbol, q.bid)} ${q.bid_size ? '× ' + q.bid_size : ''}</span>
      <span class="k">ASK</span><span class="v down">${px(q.symbol, q.ask)} ${q.ask_size ? '× ' + q.ask_size : ''}</span>
      <span class="k">HIGH</span><span class="v">${px(q.symbol, q.high)}</span><span class="k">LOW</span><span class="v">${px(q.symbol, q.low)}</span>
      <span class="k">PREV</span><span class="v">${px(q.symbol, q.prev_close)}</span><span class="k">VOL</span><span class="v">${fmt(q.volume, 0)}</span>`;
  } catch (e) { } finally { _qBusy = false; }
}
async function dom() {
  try {
    const d = await api('dom?s=' + encodeURIComponent(S.sym));
    $('#dom-src').textContent = d.source;
    let rows = [];
    if (d.book) {
      const asks = [...d.book.asks].reverse(), bids = d.book.bids, mx = Math.max(...asks.concat(bids).map(x => x.size), 1);
      rows = asks.map(a => `<div class="dom-row ask"><span class="b"></span><span class="p">${fmt(a.price)}</span><span class="a">${a.size}</span><i class="va" style="width:${a.size / mx * 42}%"></i></div>`)
        .concat(bids.map(b => `<div class="dom-row bid"><span class="b">${b.size}</span><span class="p">${fmt(b.price)}</span><span class="a"></span><i class="vb" style="width:${b.size / mx * 42}%"></i></div>`));
    } else {
      const step = d.step, last = d.last, center = Math.round(last / step) * step;
      const prof = d.profile || {}, mx = Math.max(...Object.values(prof), 1);
      for (let k = 14; k >= -14; k--) {
        const p = +(center + k * step).toFixed(4), vol = prof[p.toFixed(4)] || 0;
        const isBid = d.bid && Math.abs(p - Math.floor(d.bid / step) * step) < step / 2, isAsk = d.ask && Math.abs(p - Math.ceil(d.ask / step) * step) < step / 2;
        const isLast = k === 0;
        rows.push(`<div class="dom-row ${isLast ? 'last' : isBid ? 'bid' : isAsk ? 'ask' : ''}"><span class="b">${isBid && d.bid_size ? d.bid_size : ''}</span><span class="p">${fmt(p)}</span><span class="a">${isAsk && d.ask_size ? d.ask_size : (vol ? fmt(vol, 0) : '')}</span>${vol ? `<i class="vp" style="width:${vol / mx * 42}%"></i>` : ''}</div>`);
      }
    }
    $('#dom').innerHTML = rows.join('');
  } catch (e) { $('#dom').innerHTML = `<div class="note">DOM unavailable: ${e.message}</div>`; }
}

// ------------------------------------------------------------------ news
async function news() {
  try {
    const items = await api('news?s=' + encodeURIComponent(S.sym));
    const now = Date.now() / 1000;
    $('#news').innerHTML = items.map(n => {
      const age = now - n.time, fresh = age < 1800;
      const t = new Date(n.time * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
      const ago = age < 3600 ? Math.round(age / 60) + 'm' : age < 86400 ? Math.round(age / 3600) + 'h' : Math.round(age / 86400) + 'd';
      return `<div class="nw ${fresh ? 'fresh' : ''}"><span class="t">${t}</span><a href="${n.link}" target="_blank" rel="noopener">${n.title}</a><span class="src">${n.publisher} · ${ago} ago</span></div>`;
    }).join('');
    $('#tab-note').textContent = S.tab === 'news' ? `${items.length} headlines · refreshed ${new Date().toLocaleTimeString('en-GB')}` : $('#tab-note').textContent;
  } catch (e) { $('#news').innerHTML = `<div class="note">News error: ${e.message}</div>`; }
}

// ------------------------------------------------------------------ strategy lab
async function lab() {
  $('#tab-note').textContent = 'running 10-year daily backtests…';
  const d = await api('backtest?s=' + encodeURIComponent(S.sym) + '&years=10');
  S.lab = d;
  const names = Object.keys(d.strategies), step = Math.max(1, Math.floor(d.dates.length / 600));
  const thin = a => a.filter((_, i) => i % step === 0 || i === a.length - 1);
  const x = thin(d.dates);
  QT.lines($('#c-eq'), { x, series: names.map((n, i) => ({ name: n, data: thin(d.strategies[n].equity), color: COLORS[i] || `hsl(${(i * 53) % 360},70%,62%)` })) }, { log: true, title: `${S.sym} · equity of $1 (log) · 2 bps costs`, yfmt: v => v.toFixed(2) + 'x' });
  QT.lines($('#c-uw'), { x, series: ['Buy & hold', 'MA 50/200', 'Buy dips in uptrend'].map((n) => ({ name: n, data: thin(d.strategies[n].underwater).map(v => v * 100), color: COLORS[names.indexOf(n)], fill: COLORS[names.indexOf(n)] + '30' })) }, { zero: true, title: 'Underwater plot · % below the previous peak', yfmt: v => v.toFixed(0) + '%' });
  const best = names.reduce((a, b) => d.strategies[a].metrics.sharpe > d.strategies[b].metrics.sharpe ? a : b);
  $('#lab-table').innerHTML = '<tr><th>Strategy</th><th>CAGR</th><th>Vol</th><th>Sharpe</th><th>Sortino</th><th>Max DD</th><th>Calmar</th><th>VaR95 1d</th><th>CVaR95 1d</th><th>Exposure</th></tr>' +
    names.map(n => { const m = d.strategies[n].metrics; return `<tr class="${n === best ? 'best' : ''}"><td>${n === best ? '★ ' : ''}${n}</td><td class="${cls(m.cagr)}">${pct(m.cagr, 1)}</td><td>${pct(m.vol, 1)}</td><td>${m.sharpe.toFixed(2)}</td><td>${m.sortino.toFixed(2)}</td><td class="down">${pct(m.mdd, 1)}</td><td>${m.calmar.toFixed(2)}</td><td>${pct(m.var95)}</td><td>${pct(m.cvar95)}</td><td>${pct(m.exposure, 0)}</td></tr>`; }).join('');
  $('#mc-strat').innerHTML = names.map(n => `<option>${n}</option>`).join('');
  $('#tab-note').textContent = `${d.dates[0]} → ${d.dates.at(-1)} · ★ = best Sharpe ratio (past performance ≠ future)`;
}

// ------------------------------------------------------------------ Monte Carlo
async function mc() {
  if (!$('#mc-strat').options.length) $('#mc-strat').innerHTML = (await api('strategies')).map(n => `<option>${n}</option>`).join('');
  $('#tab-note').textContent = 'simulating…';
  const st = $('#mc-strat').value, h = $('#mc-h').value, n = $('#mc-n').value;
  const d = await api(`montecarlo?s=${encodeURIComponent(S.sym)}&strategy=${encodeURIComponent(st)}&horizon=${h}&paths=${n}`);
  const f = d.fan, x = f['50'].map((_, i) => 'd' + i);
  const toPct = a => a.map(v => (v - 1) * 100);
  QT.lines($('#c-fan'), { x, series: [
    { band: [toPct(f['5']), toPct(f['95'])], color: 'rgba(59,130,246,.12)' }, { band: [toPct(f['25']), toPct(f['75'])], color: 'rgba(59,130,246,.25)' },
    ...d.sample_paths.slice(0, 8).map(p => ({ data: p.flatMap((v, i) => Array(Math.ceil(x.length / p.length)).fill((v - 1) * 100)).slice(0, x.length), color: 'rgba(148,163,184,.22)', width: 1 })),
    { name: '5th pct', data: toPct(f['5']), color: '#ef4444', dash: [4, 3] }, { name: 'median', data: toPct(f['50']), color: '#f59e0b', width: 2 }, { name: '95th pct', data: toPct(f['95']), color: '#22c55e', dash: [4, 3] }] },
    { zero: true, title: `${st}: ${n} bootstrapped paths (20-day blocks)`, yfmt: v => v.toFixed(0) + '%' });
  QT.hist($('#c-mchist'), d.hist, { title: 'Distribution of final return', split: 0, xfmt: v => (v * 100).toFixed(0) + '%', markers: [{ v: d.final_pct['5'], label: '5%', color: '#ef4444' }, { v: d.final_pct['50'], label: 'median', color: '#f59e0b', row: 1 }] });
  const g = d.gbm_1m;
  QT.lines($('#c-gbm'), { x: g.x.map(v => fmt(v, 0)), series: [{ name: `pdf σ=${(g.sigma * 100).toFixed(1)}% (${g.vol_source})`, data: g.pdf, color: '#06b6d4', fill: 'rgba(6,182,212,.15)' }] },
    { title: `Black-Scholes 1-month range from ${fmt(g.S0)}`, yfmt: () => '', xlen: 8 });
  $('#mc-stats').innerHTML = `median <b>${pct(d.final_pct['50'], 1)}</b> · 5% worst <b class="down">${pct(d.final_pct['5'], 1)}</b> · P(loss) <b>${pct(d.p_loss, 0)}</b> · median max DD <b class="down">${pct(d.mdd_median, 1)}</b> · BS 68% range <b>${fmt(g.p16, 0)} – ${fmt(g.p84, 0)}</b> (±${pct(g.exp_move_pct, 1)})`;
  $('#tab-note').textContent = 'Bootstrap reuses history (10y): it is only as good as the past is representative.';
}

// ------------------------------------------------------------------ VWAP lab
async function vwap() {
  $('#tab-note').textContent = 'backtesting VWAP rules…';
  const d = await api(`vwaplab?s=${encodeURIComponent(S.sym)}&interval=${$('#vw-iv').value}&cost=${$('#vw-cost').value}&k=${$('#vw-k').value}`);
  const names = Object.keys(d.results), days = d.results[names[0]].days;
  QT.lines($('#c-vw'), { x: days, series: names.map((n, i) => ({ name: n, data: d.results[n].pnl_usd, color: COLORS[i] })) }, { zero: true, title: `${d.symbol} VWAP rules · $ P&L per contract ($${d.point_value}/pt) · ${d.from} → ${d.to}`, yfmt: v => '$' + fmt(v, 0) });
  $('#vw-table').innerHTML = '<tr><th>Rule</th><th>P&L $</th><th>Trades</th><th>Sharpe</th><th>t-stat</th><th>Max DD $</th><th>Days</th></tr>' +
    names.map(n => { const r = d.results[n]; return `<tr><td>${n}</td><td class="${cls(r.total_usd)}">${fmt(r.total_usd, 0)}</td><td>${r.trades}</td><td>${r.sharpe.toFixed(2)}</td><td class="${Math.abs(r.t_stat) >= 2 ? 'amber' : 'dim'}">${r.t_stat.toFixed(2)}</td><td class="down">${fmt(r.mdd_usd, 0)}</td><td>${r.n_days}</td></tr>`; }).join('') +
    `<tr><td colspan="7" class="dim" style="text-align:left;white-space:normal">Rules (flat at 16:00 NY): <b>trend</b> long above session VWAP, short below; <b>band fade</b> buy below VWAP−kσ, sell above +kσ, exit at VWAP; <b>opening range</b> break of the 9:30–10:00 range in the VWAP direction, exit on a VWAP cross. |t| ≥ 2 ≈ statistically meaningful.</td></tr>`;
  $('#vw-note').textContent = `${d.bars} bars`;
  $('#tab-note').textContent = 'Costs matter: try 0.25 vs 1.0 pts/side and watch the edge change.';
}

// ------------------------------------------------------------------ options
const ncdf = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), y = 1 - .3989422804 * Math.exp(-x * x / 2) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? y : 1 - y; };
const bsJS = (S, K, T, r, s, call) => { const d1 = (Math.log(S / K) + (r + s * s / 2) * T) / (s * Math.sqrt(T)), d2 = d1 - s * Math.sqrt(T); return call ? S * ncdf(d1) - K * Math.exp(-r * T) * ncdf(d2) : K * Math.exp(-r * T) * ncdf(-d2) - S * ncdf(-d1); };
function optDefaults() {
  const q = S.quotes[S.sym] || {}, vol = S.sym.endsWith('=F') && S.sym.startsWith('NQ') ? S.quotes['^VXN'] : S.quotes['^VIX'];
  if (!$('#bs-S').value || $('#bs-S').dataset.sym !== S.sym) {
    const sp = q.last || 100; $('#bs-S').value = sp.toFixed(2); $('#bs-S').dataset.sym = S.sym;
    const step = sp > 5000 ? 100 : sp > 500 ? 5 : 1; $('#bs-K').value = (Math.round(sp / step) * step).toFixed(2);
    $('#bs-v').value = vol ? vol.last.toFixed(2) : '25';
  }
}
async function opt() {
  optDefaults();
  const p = `bs?S=${$('#bs-S').value}&K=${$('#bs-K').value}&days=${$('#bs-d').value}&sigma=${$('#bs-v').value}&r=${$('#bs-r').value}&kind=${$('#bs-kind').value}`;
  const g = await api(p);
  $('#bs-out').innerHTML = [['Price', fmt(g.price)], ['Delta', g.delta.toFixed(3)], ['Gamma', g.gamma.toFixed(5)], ['Vega/1pt', fmt(g.vega_1pt)], ['Theta/day', fmt(g.theta_day)], ['Rho/1%', fmt(g.rho_1pct)], ['P(ITM)', pct(g.prob_itm, 1)], ['NQ $ value', '$' + fmt(g.price * 20, 0)]].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
  QT.lines($('#c-bs'), { x: g.curve.S.map(v => fmt(v, 0)), series: [{ name: `value today (${$('#bs-d').value}d)`, data: g.curve.now, color: '#3b82f6', width: 2 }, { name: 'payoff at expiry', data: g.curve.expiry, color: '#f59e0b', dash: [5, 3] }] }, { title: `Black-Scholes ${$('#bs-kind').value} value vs spot`, xlen: 8 });
  await payoff();
}
async function payoff() {
  optDefaults();
  const Sp = +$('#bs-S').value, sig = +$('#bs-v').value / 100, T = +$('#bs-d').value / 365, r = +$('#bs-r').value / 100, w = +$('#pay-w').value / 100;
  const c = K => bsJS(Sp, K, T, r, sig, true), p = K => bsJS(Sp, K, T, r, sig, false);
  const K0 = Sp, up = Sp * (1 + w), dn = Sp * (1 - w), up2 = Sp * (1 + 2 * w), dn2 = Sp * (1 - 2 * w);
  const L = (kind, qty, K, prem) => ({ kind, qty, K, premium: prem });
  const book = {
    'Long call': [L('call', 1, K0, c(K0))], 'Long put': [L('put', 1, K0, p(K0))],
    'Covered call': [L('stock', 1, 0, Sp), L('call', -1, up, c(up))], 'Protective put': [L('stock', 1, 0, Sp), L('put', 1, dn, p(dn))],
    'Bull call spread': [L('call', 1, K0, c(K0)), L('call', -1, up, c(up))], 'Bear put spread': [L('put', 1, K0, p(K0)), L('put', -1, dn, p(dn))],
    'Long straddle': [L('call', 1, K0, c(K0)), L('put', 1, K0, p(K0))], 'Long strangle': [L('call', 1, up, c(up)), L('put', 1, dn, p(dn))],
    'Iron condor': [L('put', 1, dn2, p(dn2)), L('put', -1, dn, p(dn)), L('call', -1, up, c(up)), L('call', 1, up2, c(up2))],
    'Long call butterfly': [L('call', 1, dn, c(dn)), L('call', -2, K0, c(K0)), L('call', 1, up, c(up))],
    'Collar': [L('stock', 1, 0, Sp), L('put', 1, dn, p(dn)), L('call', -1, up, c(up))],
  };
  const name = $('#pay-strat').value, legs = book[name];
  const d = await api(`payoff?S=${Sp}&legs=${encodeURIComponent(JSON.stringify(legs))}`);
  const net = legs.filter(l => l.kind !== 'stock').reduce((a, l) => a + l.qty * l.premium, 0);
  const pv = S.sym.startsWith('NQ') ? 20 : S.sym.startsWith('ES') ? 50 : 100;
  $('#pay-out').innerHTML = [['Net premium', (net >= 0 ? 'pay ' : 'receive ') + fmt(Math.abs(net))], ['Max profit', fmt(d.max_profit)], ['Max loss', fmt(d.max_loss)], ['Breakeven', d.breakevens.map(b => fmt(b, 0)).join(' / ') || '—'], ['Multiplier', '×' + pv], ['Max loss $', '$' + fmt(d.max_loss * pv, 0)]].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
  QT.lines($('#c-pay'), { x: d.x.map(v => fmt(v, 0)), series: [{ name: name + ' P&L at expiry', data: d.pnl, color: '#22c55e', width: 2, fill: 'rgba(34,197,94,.12)' }] }, { zero: true, title: `${name} · legs priced with Black-Scholes at σ=${(sig * 100).toFixed(1)}%`, xlen: 8 });
}

// ------------------------------------------------------------------ surface
async function surf() {
  const s = $('#sf-sym').value.toUpperCase();
  $('#tab-note').textContent = `loading ${s} option chains…`;
  const d = await api('surface?s=' + encodeURIComponent(s));
  if (!d.expiries.length) { $('#tab-note').textContent = 'no option data'; return; }
  QT.heatmap($('#c-heat'), { x: d.strikes, y: d.expiries, z: d.iv }, { title: `${s} implied volatility surface (OTM options) · spot ${fmt(d.spot)}`, mark: d.spot, xfmt: v => fmt(v, 0) });
  const ex = Object.keys(d.smiles);
  QT.lines($('#c-smile'), { x: null, series: [] }, {});
  // smiles on a common strike axis
  const allK = [...new Set(ex.flatMap(e => d.smiles[e].K))].sort((a, b) => a - b);
  QT.lines($('#c-smile'), { x: allK.map(k => fmt(k, 0)), series: ex.map((e, i) => ({ name: e, color: COLORS[i], data: allK.map(k => { const j = d.smiles[e].K.indexOf(k); return j >= 0 ? d.smiles[e].iv[j] * 100 : null; }) })) }, { title: 'Volatility smile / skew by expiry', yfmt: v => v.toFixed(0) + '%', xlen: 6 });
  QT.lines($('#c-term'), { x: d.term.map(t => t.expiry), series: [{ name: 'ATM implied vol', data: d.term.map(t => t.atm_iv * 100), color: '#f59e0b', width: 2 }] }, { title: 'Term structure (ATM IV vs expiry)', yfmt: v => v.toFixed(1) + '%' });
  $('#tab-note').textContent = `${d.expiries.length} expiries · inverted term structure (short-dated > long-dated) = stress`;
}

// ------------------------------------------------------------------ wiring
const TABS = { news, lab, mc, vwap, opt, surf };
async function openTab(t) {
  if (typeof WS !== 'undefined' && WS.cur !== 'world' && !WS.has(t)) WS.set(WS.of(t), true);
  document.body.classList.remove('tab-sw'); void document.body.offsetWidth; document.body.classList.add('tab-sw'); clearTimeout(openTab._t); openTab._t = setTimeout(() => document.body.classList.remove('tab-sw'), 260); S.tab = t; document.body.dataset.tab = t; if (typeof WS !== 'undefined') WS.applyLayout(t); $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + t));
  $('#tab-note').textContent = '';
  if (typeof TABS[t] !== "function" || SOLO) return;
  try { await TABS[t](); } catch (e) { $('#tab-note').textContent = 'error: ' + e.message; console.error(e); }
  if (['mc', 'var', 'qa'].includes(t)) setTimeout(() => { const b = document.querySelector('#tab-' + t + ' .lb-go'); const k = t + '|' + S.sym; if (b && openTab._auto !== k) { openTab._auto = k; b.click(); } }, 350);   // Quant tabs run by themselves
  if (window.BOOT && !openTab._first) { openTab._first = 1; BOOT.mark('view'); }
}
function userSymbol(s) { setSymbol(s); if (PANEL) window.parent.postMessage({ rodSym: S.sym }, location.origin); try { if (typeof MC !== 'undefined' && MC.onTop) MC.onTop(S.sym); } catch (e) { } }
function setSymbol(s) {
  S.sym = realSym(s); _bad = ''; _fails = 0; _probeT = 0; staleBar(''); if (window.PAPER) PAPER.renderTicket(); $('#symbol').value = S.sym; $('#chart-title').innerHTML = LOGOS.html(S.sym, 22) + `<span>${S.sym}</span><small class="ct-name">${LOGOS.name(S.sym)}</small>`; document.title = `${S.sym} · Rod`;
  $$('#watch tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.s === S.sym));
  renderWatch(); chart(); quote(); if (!SOLO) dom(); if (!['surf', 'var', 'port', 'lat', 'pay', 'gbm', 'rt', 'chain', 'qa'].includes(S.tab)) openTab(S.tab); if (S.tab === 'chain' && !$('#ch-sym').value) { CH.exp = 0; chainTab(); } if (S.tab === 'qa') qaTab();
  if (window.FUTURES) FUTURES.onSymbol();
}
if ($('#go')) $('#go').onclick = () => userSymbol($('#symbol').value);
$('#tape-inner').addEventListener('click', e => { const sp = e.target.closest('#tape-inner > span'); if (sp && sp.querySelector('b')) userSymbol(sp.querySelector('b').textContent); });
$('#gauges').addEventListener('click', e => { const g = e.target.closest('.gauge'); if (g && g.dataset.s) userSymbol(g.dataset.s); });
attachSearch($('#symbol'), userSymbol, { hint: 'Enter = open symbol · ↑↓ to choose' });
attachSearch($('#wl-q'), wlAdd, { clear: true, hint: 'Enter = add to the current list' });
$('#tf-more').onclick = () => tfMenu(); $('#tf-more').onmouseenter = () => { clearTimeout(tfTimer); tfMenu(true); };
$('#btn-me').onclick = () => SETTINGS.open('account');
function appFull() {   // the whole app, full screen (desktop app: native window; browser: the page)
  if (window.pywebview && window.pywebview.api && window.pywebview.api.fullscreen) { window.pywebview.api.fullscreen(); return; }
  if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { });
}
$('#btn-appfull').onclick = appFull;
document.addEventListener('keydown', e => { if (e.key === 'F11') { e.preventDefault(); appFull(); } });
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); SETTINGS.open('account'); } });
$('#wl-new').onclick = () => {
  if (document.querySelector('.wl-modal')) return;
  const m = document.createElement('div'); m.className = 'wl-modal';
  m.innerHTML = '<div class="wl-box"><div class="wl-t">New watchlist</div><input id="wl-name" maxlength="24" placeholder="Name, e.g. My trades" spellcheck="false" autocomplete="off"><div class="wl-err"></div><div class="wl-b"><button class="cbtn" id="wl-cancel">Cancel</button><button class="cbtn acc" id="wl-ok">Create</button></div></div>';
  document.body.appendChild(m); const inp = m.querySelector('#wl-name'), err = m.querySelector('.wl-err'); inp.focus();
  const close = () => m.remove();
  const ok = () => { const n = inp.value.trim(); if (!n) { err.textContent = 'Type a name'; return; } if (WL.lists[n]) { err.textContent = 'You already have a list with this name'; return; } WL.lists[n] = []; WL.active = n; wlSort.k = null; wlSave(); renderWLTabs(); renderWatch(); watch(); close(); };
  m.querySelector('#wl-ok').onclick = ok; m.querySelector('#wl-cancel').onclick = close;
  m.addEventListener('mousedown', e => { if (e.target === m) close(); });
  inp.onkeydown = e => { if (e.key === 'Enter') ok(); else if (e.key === 'Escape') close(); };
};
{ const setMini = on => { document.body.classList.toggle('wl-mini', on); $('#wl-arrow').textContent = on ? '▸' : '▾'; LS.set('rod.wlmini', on); };
  $('#wl-h').onclick = e => { if (e.target.closest('button')) return; setMini(!document.body.classList.contains('wl-mini')); }; setMini(!!LS.get('rod.wlmini', false)); }
$$('#tabs button[data-tab]').forEach(b => b.onclick = () => { if (WS.tabClick(b.dataset.tab)) return; if (document.body.classList.contains('bcol')) toggleBottom(false); openTab(b.dataset.tab); });
function toggleBottom(force) {
  const on = force === undefined ? !document.body.classList.contains('bcol') : force;
  document.body.classList.toggle('bcol', on); $('#bcol').innerHTML = IC(on ? 'up' : 'down'); LS.set('rod.bcol', on);
  setTimeout(() => { PC.redraw(); if (!on && S.tab !== 'news') openTab(S.tab); }, 60);
}
$('#bcol').onclick = () => toggleBottom();
$('#btn-trade').onclick = e => PAPER.acctMenu(e.currentTarget);
$$('[data-open-trade]').forEach(b => b.onclick = () => PAPER.openPanel(b.dataset.openTrade || undefined));
window.addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return; if (e.altKey && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); if (WS.cur === 'futures') { if (WS.tabsHidden()) { WS.showTabs(); openTab(S.tab); } else WS.foldTabs(); } else toggleBottom(); } if (e.shiftKey && (e.key === 'T')) { e.preventDefault(); PAPER.togglePanel(); } });
window.addEventListener('resize', () => { clearTimeout(window._rz); window._rz = setTimeout(() => { chart(); if (S.tab !== 'news') openTab(S.tab); }, 200); });

function chartFull() {
  if (window.pywebview && window.pywebview.api) { document.body.classList.toggle('chartfull'); window.pywebview.api.fullscreen(); return; }
  const el = $('#p-chart');
  if (document.fullscreenElement) document.exitFullscreen();
  else if (el.requestFullscreen) el.requestFullscreen().catch(() => document.body.classList.toggle('chartfull'));
  else document.body.classList.toggle('chartfull');
}
// With several charts (LAYOUT), the top buttons talk to the chart you last CLICKED (green outline)
window.APC = () => { try { return (typeof MC !== 'undefined' && MC.pcw) ? MC.pcw() : PC; } catch (e) { return PC; } };
window.mcActive = () => { const a = APC(), r = $('#btn-replay'), lb = $('#btn-levels'); if (r) r.classList.toggle('on', a.replayOn()); if (lb) lb.classList.toggle('on', a.levelsOn()); };
$('#btn-ind').onclick = () => APC().toggleIndicators();
$('#btn-latest').onclick = () => APC().goLatest();
$('#btn-replay').onclick = () => { APC().replay(); setTimeout(() => $('#btn-replay').classList.toggle('on', APC().replayOn()), 30); };
$('#btn-wide').onclick = () => { document.body.classList.toggle('wide'); $('#btn-wide').classList.toggle('on', document.body.classList.contains('wide')); [60, 250].forEach(t => setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); window.dispatchEvent(new Event('resize')); }, t)); };
$('#btn-full').onclick = chartFull;
window.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('chartfull')) chartFull(); });

if (PANEL) {
  document.body.classList.add('panelv', 'pk-' + (new URLSearchParams(location.search).get('kind') || 'chart')); if (!SOLO) document.body.classList.add('theater');
  window.ROD_PANEL = { ready: () => !!S.booted, sym: s => { if (realSym(s) !== S.sym) setSymbol(s); }, tf: iv => setTF(iv), real: realSym, ind: () => PC.toggleIndicators(), lev: () => $('#btn-levels').click() };
}
(async function boot() {
  const Q = new URLSearchParams(location.search); if (Q.get('solo')) { document.body.classList.add('solo', 'wide'); LS.set = () => { }; }
  else await AUTH.gate();
  const SP = () => { }; const spT0 = Date.now(); SP(12);
  hydrateIcons(); SETTINGS.apply(); SETTINGS.onChange(() => { PC.redraw(); });
  const tf = LS.get('rod.tf', null); if (tf) { S.iv = tf[0]; S.period = tf[1]; S.range = tf[2]; } if (Q.get('tf')) { S.iv = Q.get('tf'); S.period = autoPeriod(S.iv); S.range = null; }
  renderTF(); renderWLTabs(); if (LS.get('rod.bcol', false)) { document.body.classList.add('bcol'); $('#bcol').innerHTML = IC('up'); }
  PC.init($('#c-main'), $('#draw-bar'), $('#ind-panel'));
  PAPER.init(); TABS.paper = async () => PAPER.renderTab();
  setInterval(() => { const t = PAPER.totals(), a = PAPER.account; $('#paper-badge').innerHTML = `<span class="pb-ic">${IC('briefcase',13)}</span> <b class="${t.eq >= a.start ? 'up' : 'down'}">$${t.eq.toLocaleString('en-US', { maximumFractionDigits: 0 })}</b> <span class="${t.unreal >= 0 ? 'up' : 'down'}">${t.unreal >= 0 ? '+' : ''}${t.unreal.toFixed(0)}</span>`; }, 1000);
  $('#paper-badge').onclick = () => { WS.showTabs(); openTab('paper'); };
  clocks(); setInterval(clocks, 1000);
  SP(40); if (!SOLO) { status(); setInterval(status, 5000); watch(); setInterval(watch, 4000); } SP(90);
  const RS = window.RESUME || {}; if (RS.sym && !/[?&]pop=1/.test(location.search)) S.sym = RS.sym;
  setSymbol(new URLSearchParams(location.search).get('s') || RS.sym || (/[?&](pop|full)=\d/.test(location.search) && LS.get('rod.popsym', null)) || 'NQ=F'); S.booted = true; try { if (!SOLO && typeof MC !== 'undefined') MC.follow(); } catch (e) { }
  (function qloop() { quote().finally(() => setTimeout(qloop, (window.PAPER && PAPER.fast && PAPER.fast()) ? 450 : 1000)); })(); if (!SOLO) setInterval(dom, 3000);
  setInterval(() => { if (!isDaily(S.iv) && !(PANEL && !SOLO)) chart(); }, 8000);
  if (!SOLO) { news(); setInterval(() => { if (S.tab === 'news') news(); }, 45000); }
  const t = new URLSearchParams(location.search).get('tab'); { if (t) { const go = () => setTimeout(() => openTab(t), 0); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); } else setTimeout(() => { const f = typeof WS !== 'undefined' ? WS.start() : null; if (f) openTab(f); else if (window.BOOT) BOOT.mark('view'); }, 0); };
  SP(100);
})();

// keep the page from ever sliding sideways/up (a dropdown or panel could scroll the hidden body)
['scroll'].forEach(ev => { window.addEventListener(ev, () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); }, { passive: true }); document.addEventListener(ev, () => { const e = document.scrollingElement; if (e && (e.scrollLeft || e.scrollTop)) { e.scrollLeft = 0; e.scrollTop = 0; } }, { passive: true }); });

// automatic updates: the app looks for new versions while it is open (see terminal/updater.py).
// New pages load by themselves when you stop using the app for a moment, and you come back to the same place.
// A big update needs a restart: it only happens when you click the button.
window.UPD = (function () {
  if (SOLO || PANEL) return null; let last = Date.now(), t0 = Date.now(), chip = null, want = false, IDLE = 20000, timer = 0;
  ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(k => window.addEventListener(k, () => { last = Date.now(); }, { passive: true, capture: true }));
  window.addEventListener('message', e => { if (e.origin === location.origin && e.data === 'rod-busy') last = Date.now(); });   // LAYOUT: you are using one of the small charts
  const typing = () => /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && Date.now() - last < 120000;
  const keep = () => { try { return (typeof WS !== 'undefined' && WS.cur === 'flow') || APC().replayOn() || !!document.querySelector('#cws-modal,.wl-modal,#auth'); } catch (e) { return false; } };   // live order flow, a replay or an open window: only when you click
  function show(txt, btn, fn) {
    if (!chip) { chip = document.createElement('div'); chip.id = 'upd-chip'; chip.setAttribute('role', 'status'); chip.innerHTML = '<span></span><button type="button"></button>'; document.body.appendChild(chip); }
    chip.firstChild.textContent = txt; const b = chip.lastChild; b.textContent = btn; b.style.display = btn ? '' : 'none'; b.onclick = fn;
  }
  function reload() {
    if (!document.querySelector('#splash,#home')) try { sessionStorage.setItem('rod_resume', JSON.stringify({ sym: S.sym, tab: S.tab, open: typeof WS !== 'undefined' && !WS.tabsHidden() })); } catch (e) { }
    location.reload();
  }
  function big(build) {
    const d = document.createElement('div'); clearInterval(timer);
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,8,12,.92);display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;color:#e8eef5;font:600 18px system-ui';
    d.innerHTML = '<div>Updating Rod Terminal...</div><div style="font:400 14px system-ui;opacity:.7">Atualizando. A app vai reiniciar sozinha em alguns segundos / It will restart by itself in a few seconds.</div>';
    document.body.appendChild(d);
  }
  let next = 0, busy = false;
  async function tick() {
    if (want && !keep() && !typing() && (document.hidden || Date.now() - last > IDLE)) { want = false; reload(); return; }
    if (busy || Date.now() < next) return; busy = true; next = Date.now() + (Date.now() - t0 < 120000 ? 3000 : 20000);
    try {
      const r = await fetch('/api/update_status'); if (!r.ok) return; const s = await r.json(); if (s.build != null && !/build \d+/.test(document.title)) document.title += ' · build ' + s.build;
      if (s.ready && s.kind === 'app') { big(s.build); return; }
      if (s.ready && s.kind === 'web' && s.at * 1000 > performance.timeOrigin) {   // this page is older than the new files
        if (!want) { want = true; if (Date.now() - t0 < 15000) { reload(); return; } show('New version ready. It loads when you stop for a moment.', 'Load now', reload); }
      } else if (s.offer && !want) {
        next = Date.now() + 3000;
        if (s.busy) show('Downloading the update...', '', null);
        else show(s.err || 'Big update ready. The app closes and opens again.', 'Restart now', () => { show('Downloading the update...', '', null); next = Date.now() + 1500; fetch('/api/update_install', { method: 'POST' }).catch(() => { }); });
      }
    } catch (e) { } finally { busy = false; }
  }
  timer = setInterval(tick, 1000);
  return { tick, set idle(v) { IDLE = v; } };
})();
if ((SOLO || PANEL) && window.parent !== window) { let q = 0; ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(k => window.addEventListener(k, () => { if (Date.now() - q > 2000) { q = Date.now(); window.parent.postMessage('rod-busy', location.origin); } }, { passive: true, capture: true })); }

// Quant tabs: change any setting and it recalculates by itself (no RUN/LOAD click)
(() => { let dt = 0; document.addEventListener('change', e => { const bar = e.target.closest && e.target.closest('.lb-bar'); if (!bar) return; if (!['mc', 'var', 'qa', 'port'].includes(S.tab)) return; const go = bar.querySelector('.lb-go'); if (!go) return; clearTimeout(dt); dt = setTimeout(() => go.click(), 500); }); })();

// data only: hide long teaching notes (errors and warnings stay)
// Long explanations stay hidden. A page that redraws itself adds them again, so they are hidden before they are painted (no flash).
const NOTES = '.note:not(.warn),.chx-note,.vd-note,.sx-note,.sg-how';
const hideNote = e => { if (!e.classList.contains('expl') && e.textContent.length > 110 && !/error|unavailable|not available|No gamma|No valid/i.test(e.textContent)) e.classList.add('expl'); };
new MutationObserver(list => { for (const m of list) { const box = m.target.closest && m.target.closest(NOTES); if (box) hideNote(box); for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(NOTES)) hideNote(n); if (n.firstElementChild) n.querySelectorAll(NOTES).forEach(hideNote); } } }).observe(document.body, { childList: true, subtree: true });
setInterval(() => document.querySelectorAll(NOTES).forEach(hideNote), 1500);
