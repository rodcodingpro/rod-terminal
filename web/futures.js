/* Futures workspace: workspace switch, SIGNALS tab, GAMMA LEVELS tab, signal strip, chart level overlay.
   Everything here is a model estimate built from public data. It is not advice and it is not a guarantee. */
const FUT_TABS = new Set(['signals', 'now', 'board', 'gamma', 'rt', 'paper']);
const QUANT_TABS = new Set(['surfx', 'surf', 'qa', 'mc', 'chain', 'port', 'vol']);
const FLOW_TABS = new Set(['fp', 'hm']);
const WS = (() => {
  let cur = LS.get('rod.ws', 'futures'), cws = LS.get('rod.cws', []);   // cws = your own workspaces: [{ id, name, tabs: [tab ids], noChart: true = the price chart is hidden }]
  { // research tabs that were replaced -> the new ones (custom workspaces keep working)
    const MAP = { opt: 'sharpe', dl: 'ff', ga: 'lat', hs: 'pay', pca: 'gbm' }; let ch = false;
    cws.forEach(c => { if (!c.tabs || !c.tabs.some(t => t in MAP)) return; const out = []; c.tabs.forEach(t => { if (t in MAP) { if (!out.includes(MAP[t])) out.push(MAP[t]); } else out.push(t); }); if (!out.includes('volr')) out.push('volr'); c.tabs = out; ch = true; });
    if (ch) LS.set('rod.cws', cws);
  }
  { let ch = false; cws.forEach(c => { if (c.tabs && c.tabs.some(t => ['vwap', 'var', 'rt'].includes(t))) { c.tabs = c.tabs.filter(t => !['vwap', 'var', 'rt'].includes(t)); if (!c.tabs.length) c.tabs = ['signals']; ch = true; } }); if (ch) LS.set('rod.cws', cws); }   // the VWAP LAB and REALTIME tabs were removed
  if (cur === 'research') cur = 'futures';   // the RESEARCH button was removed; its tabs can be added to your own workspace with +
  if (/[?&]solo=/.test(location.search)) cur = 'futures';   // a small LAYOUT chart is always a chart, whatever page the app was on (it hid itself when the app was on QUANT)
  const lock = /[?&](pop=1|solo=)/.test(location.search) ? cur : null;   // a window dragged to another monitor always stays on its own page
  const saveC = () => LS.set('rod.cws', cws), custom = () => cws.find(x => x.id === cur);
  const base = t => FUT_TABS.has(t) ? 'futures' : QUANT_TABS.has(t) ? 'quant' : FLOW_TABS.has(t) ? 'flow' : 'research';
  const of = t => { const c = custom(); return c && c.tabs.includes(t) ? cur : base(t); };
  const has = t => { const c = custom(); return c ? c.tabs.includes(t) : base(t) === cur; };
  const ptab = PANEL && new URLSearchParams(location.search).get('tab');   // a panel of MY SCREENS has one fixed tab
  const first = () => { if (ptab) return ptab; const c = custom(); if (c) return c.tabs[0] || null; return cur === 'futures' ? 'signals' : cur === 'quant' ? 'surfx' : cur === 'flow' ? 'fp' : cur === 'world' ? null : 'lab'; };
  const start = () => { const r = window.RESUME; if (r && r.tab && has(r.tab)) { if (r.open) showTabs(); return r.tab; } return first(); };   // after an update you come back to the tab you were on
  // MARKET page: under the chart there is one thin line of tabs. Click a tab: its panel opens. Click the chart or the same tab: it closes. PIN keeps it open.
  const solo = /[?&]solo=/.test(location.search), pinned = () => !!LS.get('rod.tabpin', false), noBar = () => !!LS.get('rod.tabbar.off', false);   // noBar: the line of tabs itself is hidden
  let tabsOpen = false, want = 0;
  const tabsHidden = () => document.body.classList.contains('mk-fold');
  function paintTabs() {
    const mk = cur === 'futures' && !solo, p = $('#tab-pin'); if (!mk) tabsOpen = false; else if (Date.now() - want < 1000) { tabsOpen = true; want = 0; }
    document.body.classList.toggle('mk-page', mk); document.body.classList.toggle('mk-fold', mk && !tabsOpen && !pinned()); document.body.classList.toggle('mk-bare', mk && !tabsOpen && !pinned() && noBar()); if (mk) document.body.classList.remove('bcol');
    { const b = $('#btn-tabbar'), on = !noBar(); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.title = on ? 'Hide the line of tabs under the chart' : 'Show the line of tabs under the chart'; } }
    if (p) { const on = pinned(); p.classList.toggle('on', on); p.setAttribute('aria-pressed', on); p.querySelector('span').textContent = on ? 'PINNED' : 'PIN'; p.title = on ? 'The panel stays open. Click to let it close by itself again' : 'Keep this panel open'; }
  }
  function setOpen(on) {
    if (tabsOpen === on && tabsHidden() === !on) return; tabsOpen = on; paintTabs();
    [30, 200].forEach(t => setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); window.dispatchEvent(new Event('resize')); }, t));
  }
  function setBar(on) {   // the x on the line and the TABS button above the chart: hide or show the whole line
    LS.set('rod.tabbar.off', !on); if (!on) { LS.set('rod.tabpin', false); document.body.classList.remove('theater'); } tabsOpen = false; paintTabs();
    [30, 200].forEach(t => setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); window.dispatchEvent(new Event('resize')); }, t));
  }
  const showTabs = () => { if (cur === 'futures') setOpen(true); else want = Date.now(); };   // used when you open a tab on purpose from somewhere else
  const foldTabs = () => { if (cur === 'futures' && !pinned() && !document.body.classList.contains('theater')) setOpen(false); };
  function tabClick(t) {   // a click on a tab. true = it only closed the panel
    if (cur !== 'futures' || solo) return false; if (!tabsHidden() && S.tab === t && !pinned()) { foldTabs(); return true; }
    setOpen(true); return false;
  }
  function watchChart() {   // a plain click on the chart closes the panel (not a drag, a drawing, or a click on an order line)
    let d = null;
    document.addEventListener('mousedown', e => { d = e.button === 0 && e.target.id === 'c-main' && typeof PC !== 'undefined' && PC._st.tool === 'cursor' && PC._st.extHot == null ? [e.clientX, e.clientY] : null; }, true);
    document.addEventListener('mouseup', e => { if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 4) { d = null; return; } d = null; if (solo && window.parent !== window) window.parent.postMessage('rod-fold', location.origin); else foldTabs(); }, true);
    window.addEventListener('message', e => { if (e.origin === location.origin && e.data === 'rod-fold' && !(typeof MC !== 'undefined' && MC.switched())) foldTabs(); });   // LAYOUT: each small chart is its own page
  }
  const applyLayout = t => { const c = custom(); document.body.dataset.ws = c ? base(t || first() || 'signals') : cur; document.body.classList.toggle('lab-nochart', !!(c && c.noChart)); paintTabs(); if (typeof layoutSoon === 'function') layoutSoon(); };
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
    if (lock && w !== lock && (['world', 'futures', 'quant', 'flow'].includes(lock) || cws.find(x => x.id === lock))) { if (cur === lock) return; w = lock; }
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
      <div class="cws-h">Show the price chart above your tabs?</div>
      <div class="cws-ch" role="radiogroup" aria-label="Price chart"><button type="button" role="radio" data-ch="1"><b>With chart</b><small>Price chart on top, your tabs below</small></button><button type="button" role="radio" data-ch="0"><b>No chart</b><small>Only your tabs, on the full page</small></button></div>
      <div class="cws-h cws-pick">Choose the tabs you want in it (click to add or remove).</div>
      <div class="cws-g">${Object.keys(GN).map(g => `<div class="cws-gn">${GN[g]}</div>` + all.filter(x => x.grp === g).map(x => `<button type="button" data-t="${x.id}" class="${sel.has(x.id) ? 'on' : ''}">${esc(x.name)}</button>`).join('')).join('')}</div>
      <div class="cws-b">${c ? '<button type="button" class="cws-del">Delete</button>' : ''}<span class="spacer"></span><button type="button" class="cws-cancel">Cancel</button><button type="button" class="cws-ok">${c ? 'Save' : 'Create'}</button></div></div>`;
    document.body.appendChild(m); const order = c ? [...c.tabs] : [], close = () => m.remove(); $('#cws-name', m).focus();
    let noChart = !!(c && c.noChart); const paintCh = () => $$('#cws-modal [data-ch]').forEach(b => { const on = (b.dataset.ch === '0') === noChart; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); paintCh();
    $$('#cws-modal [data-ch]').forEach(b => b.onclick = () => { noChart = b.dataset.ch === '0'; paintCh(); });
    m.onclick = e => { if (e.target === m) close(); const t = e.target.closest('button[data-t]'); if (t) { const id = t.dataset.t, k = order.indexOf(id); if (k >= 0) order.splice(k, 1); else order.push(id); t.classList.toggle('on', k < 0); } };
    $('.cws-cancel', m).onclick = close;
    if (c) $('.cws-del', m).onclick = () => { UI.sure('Delete the workspace "' + c.name + '"? (Your tabs are not deleted, only this shortcut.)', 'Delete').then(y => { if (!y) return; cws = cws.filter(x => x !== c); saveC(); close(); set(cur === c.id ? 'futures' : cur); }); };
    $('.cws-ok', m).onclick = () => { const name = $('#cws-name', m).value.trim() || 'My setup'; if (!order.length) { $('.cws-pick', m).textContent = 'Pick at least one tab.'; $('.cws-pick', m).style.color = '#f87171'; return; }
      if (c) { c.name = name; c.tabs = order; c.noChart = noChart; } else { const n = { id: 'c' + Date.now().toString(36), name, tabs: order, noChart }; cws.push(n); c = n; } saveC(); close(); set(c.id); };
    m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && e.target.id === 'cws-name') $('.cws-ok', m).click(); });
  }
  function wire() {
    const bar = $('#wsw'); if (!bar || bar._w) return; bar._w = 1; const p = $('#tab-pin'); if (p) p.onclick = () => { LS.set('rod.tabpin', !pinned()); tabsOpen = true; paintTabs(); }; { const x = $('#tab-hide'), b = $('#btn-tabbar'); if (x) x.onclick = () => { setBar(false); if (window.UI && !LS.get('rod.tabbar.tip', false)) { LS.set('rod.tabbar.tip', true); UI.toast('Tabs hidden. Click TABS above the chart to bring them back', 'ok'); } }; if (b) b.onclick = () => setBar(noBar()); } watchChart();
    bar.addEventListener('click', e => { if (e.target.closest('#ws-add')) { editor(null); return; } if (e.target.closest('.cws-e')) { editor(custom()); return; } const b = e.target.closest('button[data-ws]'); if (b) set(b.dataset.ws); });
    bar.addEventListener('contextmenu', e => { const b = e.target.closest('.cws'); if (b) { e.preventDefault(); const c = cws.find(x => x.id === b.dataset.ws); if (c) editor(c); } });
  }
  return { toggleBar: () => setBar(noBar()), tabsHidden, showTabs, foldTabs, tabClick, set, of, has, first, start, refresh, applyLayout, wire, renderC, edit: c => editor(c || null), customs: () => cws, get cur() { return cur; } };
})();
// start on the first tab of this page, before anything opens a tab (the default tab belongs to MARKET and would pull the window there)
{ const f = WS.first(); if (f && !WS.has(S.tab)) S.tab = f; }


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
    const so = SETTINGS.get(), d = await api(`gamma?s=${encodeURIComponent(sym)}&show=${so.gmWindow / 100}&days=${so.gmDays}`); cache.gm[sym] = { t: Date.now() - (d.ok && !(d.missing || []).length ? 0 : 240000), d }; return d;   // incomplete: ask again after 1 minute
  }

  // ------------------------------------------------------------ expected range (day + week + month + implied vol)
  async function getRange(sym, force) {
    const c = cache.rg && cache.rg[sym]; if (!force && c && Date.now() - c.t < 300000) return c.d;
    const d = await api('exprange?s=' + encodeURIComponent(sym)); (cache.rg = cache.rg || {})[sym] = { t: Date.now(), d }; return d;
  }
  const rgWhen = r => r.for_session === 'today' ? 'today' : 'tomorrow';
  function rangeLevels(r) {
    if (!r || !r.ok || !(r.pred > 0)) return [];
    if (r.for_session === 'today' && r.today_low != null) {
      const top = r.today_low + r.pred, bot = r.today_high - r.pred, out = [];
      if (top > r.today_high) out.push({ price: top, label: 'Range top if low holds ' + fmt(top, 0), kind: 'level' });
      if (bot < r.today_low) out.push({ price: bot, label: 'Range bottom if high holds ' + fmt(bot, 0), kind: 'level' });
      return out;
    }
    return [{ price: r.ref_price + r.pred / 2, label: 'Expected range top ' + fmt(r.ref_price + r.pred / 2, 0), kind: 'level' },
            { price: r.ref_price - r.pred / 2, label: 'Expected range bottom ' + fmt(r.ref_price - r.pred / 2, 0), kind: 'level' }];
  }
  function rangeHtml(r, sym) {
    if (!r && !GAMMA_SYMS.has(sym)) return '';
    if (!r || !r.ok) return `<div class="note">Expected range is not available right now${r && r.error ? ' (' + r.error + ')' : ''}.</div>`;
    const w = rgWhen(r), I = r.inputs, mx = Math.max(...r.models.map(m => m.mae));
    const rows = r.models.map(m => `<tr class="${m.key === r.best ? 'best' : ''}"><td class="l">${m.key === 'vol' ? 'Options market (' + r.vol_name + ')' : m.key === 'all' ? 'Day + week + month + ' + r.vol_name : m.name}</td>
      <td><div class="rg-bar"><i class="${m.key === 'all' ? 'all' : ''}" style="width:${(m.mae / mx * 100).toFixed(1)}%"></i></div></td>
      <td>${fmt(m.mae, 1)} pts</td><td class="${m.vs_base < -.005 ? 'up' : 'dim'}">${m.vs_base == null || m.key === 'same' ? '' : (m.vs_base * 100).toFixed(1) + '%'}</td></tr>`).join('');
    const sofar = r.today_so_far != null ? ` So far today: <b>${fmt(r.today_so_far, 0)} pts</b> (${(r.used * 100).toFixed(0)}% of the expected range).` : '';
    return `<div class="sec">Expected range ${w} <small>${sym} &middot; how far price should travel from low to high</small></div>
      <div class="rg-wrap"><div class="tile big"><small>EXPECTED RANGE ${w.toUpperCase()}</small><b>~${fmt(r.pred, 0)} pts</b><span>${(r.pred_pct * 100).toFixed(2)}% of price &middot; bigger than ${(r.percentile * 100).toFixed(0)}% of the last 500 days</span></div>
      <div class="rg-txt">Half of the days land between <b>${fmt(r.band50[0], 0)}</b> and <b>${fmt(r.band50[1], 0)}</b> pts, and 8 days in 10 between <b>${fmt(r.band80[0], 0)}</b> and <b>${fmt(r.band80[1], 0)}</b> pts.${sofar}
      <div class="dim">Inputs: last day ${fmt(I.day, 0)} &middot; week ${fmt(I.week, 0)} &middot; month ${fmt(I.month, 0)}${I.vol_implied != null ? ' &middot; ' + r.vol_name + ' ' + fmt(I.vol_last, 1) + ' implies ' + fmt(I.vol_implied, 0) : ''} pts.</div></div></div>
      <table class="tbl rgt"><tr><th class="l">Model (average error, smaller is better)</th><th></th><th>Error</th><th>vs same as today</th></tr>${rows}</table>
      <div class="note">Tested out of sample: ${r.n_test} days since ${r.test_from}, each forecast made only with data from before that day. The range is a size, not a direction: it does not say if price goes up or down. Lines on the chart (Levels button) show where that size would put the high and low. This is an estimate, not a promise.</div>`;
  }

  // ------------------------------------------------------------ Sharpe ratio: return per unit of risk
  async function getSharpe(sym, force) {
    const c = cache.sh && cache.sh[sym]; if (!force && c && Date.now() - c.t < 600000) return c.d;
    const d = await api('sharpe?s=' + encodeURIComponent(sym)); (cache.sh = cache.sh || {})[sym] = { t: Date.now(), d }; return d;
  }
  function sharpeHtml(r, sym) {
    if (!r || !r.ok || !r.rows.length) return `<div class="note">Sharpe ratio is not available for ${sym} right now${r && r.error ? ' (' + r.error + ')' : ''}.</div>`;
    const grade = v => v == null ? '<span class="dim">-</span>' : v >= 1 ? '<span class="up">good</span>' : v >= 0 ? '<span class="dim">weak</span>' : '<span class="down">negative</span>';
    const pc = (v, d) => (v >= 0 ? '+' : '') + (v * 100).toFixed(d == null ? 1 : d) + '%';
    const rows = r.rows.map(x => `<tr><td class="l">${x.label}</td><td class="${x.ret >= 0 ? 'up' : 'down'}">${pc(x.ret)}</td><td>${(x.vol * 100).toFixed(1)}%</td>
      <td><b class="${x.sharpe == null ? '' : x.sharpe >= 0 ? 'up' : 'down'}">${x.sharpe == null ? '-' : x.sharpe.toFixed(2)}</b></td><td>${grade(x.sharpe)}</td><td class="${x.total >= 0 ? 'up' : 'down'}">${pc(x.total)}</td></tr>`).join('');
    return `<div class="sec">Return per unit of risk: Sharpe ratio <small>${sym} &middot; daily closes up to ${r.as_of}</small></div>
      <table class="tbl shp"><tr><th class="l">Period</th><th>Return per year</th><th>Risk per year (volatility)</th><th>Sharpe</th><th>Reading</th><th>Real return in the period</th></tr>${rows}</table>
      <div class="note"><b>Sharpe ratio = (return &minus; risk-free rate) &divide; risk.</b> It tells how much return you got for each unit of risk (the swings in price). Above 1 is good, 0 to 1 is weak, below 0 means you lost money. Return and risk are yearly numbers made from the daily changes (&times;${r.periods_per_year} days for return, &times;&radic;${r.periods_per_year} for risk). I use a risk-free rate of ${(r.rf * 100).toFixed(0)}% to keep it simple. A short period (1 month) jumps around a lot, so trust the longer ones more. This is the past of ${sym}, it is not a promise.</div>`;
  }


  // ------------------------------------------------------------ VOL tab (QUANT): VIX / VXN mean reversion (Ornstein-Uhlenbeck, simulated) + expected moves
  const VO = { days: 60, years: 1, loaded: null };
  async function getMR(force) {
    const key = VO.days + '|' + VO.years; cache.mr = cache.mr || {}; const c = cache.mr[key]; if (!force && c && Date.now() - c.t < 900000) return c.d;
    const d = await api(`meanrev?days=${VO.days}&years=${VO.years}`); cache.mr[key] = { t: Date.now(), d }; return d;
  }
  const mrPct = (x, d = 0) => (x * 100).toFixed(d) + '%';
  const mrOrd = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  function mrCard(k, x) {
    if (!x || x.error) return `<div class="mr-card"><b>${k.toUpperCase()}</b> <span class="dim">not available right now</span></div>`;
    const st = x.stats || {};
    if (!x.sim) return `<div class="mr-card"><div class="mr-h"><b>${x.name}</b><span>no mean reversion found in the data: the pull back to an average is too weak to measure</span></div></div>`;
    const ev = x.t < -3.5 ? ['strong', 'up'] : x.t < -2 ? ['moderate', 'amber'] : ['weak', 'down'], below = x.last < x.theta, pct = Math.abs(x.last / x.theta - 1) * 100, P = x.sim.prob, E = x.sim.end;
    const tile = (a, b, c, cls) => `<div class="mr-k"><small>${a}</small><b class="${cls || ''}">${b}</b><em>${c}</em></div>`;
    return `<div class="mr-card"><div class="mr-h"><b>${x.name}</b><span>${x.last.toFixed(2)} is <b>${pct.toFixed(0)}% ${below ? 'below' : 'above'}</b> its usual level (${x.theta.toFixed(1)}) &middot; evidence of mean reversion: <b class="${ev[1]}">${ev[0]}</b> (t = ${x.t.toFixed(1)}, fitted on ${Math.round(x.n / 252)} years, ${x.from} to ${x.to})</span></div>
      <div class="mr-ks">${tile('Mean level', x.theta.toFixed(1), 'where it gets pulled back to')}${tile('Now', x.last.toFixed(1), (x.z >= 0 ? '+' : '') + x.z.toFixed(1) + ' typical swings from the mean', x.z > 1 ? 'down' : x.z < -1 ? 'up' : '')}
        ${tile('Half-life', x.half_life_days < 400 ? x.half_life_days.toFixed(0) + ' days' : '—', 'time to close half of the gap')}${tile('Speed', x.kappa.toFixed(1) + ' / yr', 'the leash: higher = pulls faster')}
        ${tile('Typical swing', '&plusmn;' + x.sd_inf.toFixed(1), 'normal distance from the mean')}${tile('Percentile', mrOrd(Math.round(st.pct_rank * 100)), 'of the last ' + Math.round(x.n / 252) + ' years')}
        ${tile('In ' + x.days + ' days', E.mean.toFixed(1), '90% range ' + E.lo.toFixed(1) + ' to ' + E.hi.toFixed(1))}${tile('Cross the mean', mrPct(P.cross_mean), 'chance it touches ' + x.theta.toFixed(1) + ' in ' + x.days + ' days')}
        ${tile('Ends higher', mrPct(P.end_above_now), 'chance it is above ' + x.last.toFixed(1) + ' in ' + x.days + ' days')}${tile('Spike', mrPct(P.touch_spike), 'chance it touches ' + P.spike.toFixed(1) + ' (mean + 2 swings)')}
        ${tile('1-year range', st.lo_1y.toFixed(1) + ' &ndash; ' + st.hi_1y.toFixed(1), '1-year average ' + st.avg_1y.toFixed(1))}${tile('Long-run median', st.median_all.toFixed(1), 'average ' + st.avg_all.toFixed(1))}</div>
      <canvas class="mr-cv big" data-k="${k}" data-c="main"></canvas>
      <div class="mr-row"><canvas class="mr-cv" data-k="${k}" data-c="z"></canvas><canvas class="mr-cv" data-k="${k}" data-c="end"></canvas></div></div>`;
  }
  function mrHtml(m) {
    if (!m || !m.ok) return '';
    return `${mrCard('vix', m.vix)}${mrCard('vxn', m.vxn)}
      <div class="note"><b>How to read it.</b> <b>Top chart:</b> green = the past; the dashed white line = the <b>mean level</b> the model pulls it back to; the blue band = its normal distance (one and two typical swings) around the mean; thin grey lines = <b>simulated futures</b> (40 of 4,000 shown), each a random walk with a leash to the mean; the orange fan = where 50% (dark) and 90% (light) of the simulations end up, orange line = median. Move the mouse over the chart for exact numbers.
      <b>Bottom left:</b> how far the level is from the mean in typical swings (above +2 = unusually high, below &minus;2 = unusually low). <b>Bottom right:</b> where the ${m.vix && m.vix.days || VO.days} simulated days end: the taller the bar, the more likely the level.
      <b>The model:</b> one regression on daily closes, <i>change tomorrow = a + b &times; level today</i>. Mean = &minus;a/b, half-life = ln2 / ln(1/(1+b)). It is a <b>tendency, not a promise</b>: in a crisis (2008, 2020) VIX can stay far above its mean for months. The simulation never goes below 8. This is a calculation, not advice.</div>`;
  }
  function mrDraw(m) {
    if (!m || !m.ok) return;
    document.querySelectorAll('#vol-root .mr-cv').forEach(cv => {
      const x = m[cv.dataset.k]; if (!x || !x.hist || !x.sim) return; const kind = cv.dataset.c;
      cv.style.height = kind === 'main' ? '520px' : '260px';
      const col = { grn: '#a3e635', amb: '#f59e0b', txt: '#e8f0f6', dim: '#7d8b99', blue: 'rgba(59,130,246,' };
      const draw = mo => {
        const { ctx, w, h } = QT.setup(cv); ctx.clearRect(0, 0, w, h); ctx.font = '11px "JetBrains Mono",Consolas,monospace'; ctx.textBaseline = 'middle';
        if (kind === 'main') {
          const L = 10, R = 66, T = 26, B = 28, pw = w - L - R, ph = h - T - B, H = x.hist.v.length, D = x.days, N = H - 1 + D, sim = x.sim, S2 = x.sd_inf;
          const all = [...x.hist.v, ...sim.p05, ...sim.p95, x.theta - 2 * S2, x.theta + 2 * S2];
          const lo = Math.min(...all) * .96, hi = Math.max(...all) * 1.03, X = i => L + i / N * pw, Y = v => T + (hi - v) / (hi - lo) * ph;
          ctx.fillStyle = col.txt; ctx.textAlign = 'left'; ctx.font = 'bold 12px "JetBrains Mono",Consolas,monospace'; ctx.fillText(`${x.name} · history, mean level and ${D}-day simulation`, L, 10); ctx.font = '11px "JetBrains Mono",Consolas,monospace';
          ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.fillStyle = col.dim;
          for (const t of QT.niceTicks(lo, hi, 9)) { const y = Math.round(Y(t)) + .5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(t.toFixed(0), L + pw + 8, y); }
          ctx.fillStyle = col.blue + '.06)'; ctx.fillRect(L, Y(x.theta + 2 * S2), pw, Y(x.theta - 2 * S2) - Y(x.theta + 2 * S2)); ctx.fillStyle = col.blue + '.09)'; ctx.fillRect(L, Y(x.theta + S2), pw, Y(x.theta - S2) - Y(x.theta + S2));
          ctx.fillStyle = col.dim; ctx.textAlign = 'right'; [[2, '+2 swings'], [1, '+1'], [-1, '-1'], [-2, '-2 swings']].forEach(([k2, t]) => ctx.fillText(t, L + pw - 4, Y(x.theta + k2 * S2) + (k2 > 0 ? 8 : -8)));
          const fan = (a, b, c) => { ctx.fillStyle = c; ctx.beginPath(); for (let t = 0; t <= D; t++) ctx[t ? 'lineTo' : 'moveTo'](X(H - 1 + t), Y(sim[b][t])); for (let t = D; t >= 0; t--) ctx.lineTo(X(H - 1 + t), Y(sim[a][t])); ctx.closePath(); ctx.fill(); };
          fan('p05', 'p95', 'rgba(245,158,11,.12)'); fan('p25', 'p75', 'rgba(245,158,11,.22)');
          ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(148,163,184,.2)'; for (const p of sim.paths) { ctx.beginPath(); p.forEach((v, t) => ctx[t ? 'lineTo' : 'moveTo'](X(H - 1 + t), Y(v))); ctx.stroke(); }
          ctx.lineWidth = 1.8; ctx.strokeStyle = col.grn; ctx.beginPath(); x.hist.v.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(v))); ctx.stroke();
          ctx.lineWidth = 2.2; ctx.strokeStyle = col.amb; ctx.beginPath(); sim.p50.forEach((v, t) => ctx[t ? 'lineTo' : 'moveTo'](X(H - 1 + t), Y(v))); ctx.stroke();
          ctx.lineWidth = 1.5; ctx.setLineDash([7, 5]); ctx.strokeStyle = col.txt; ctx.beginPath(); ctx.moveTo(L, Y(x.theta)); ctx.lineTo(L + pw, Y(x.theta)); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = col.txt; ctx.textAlign = 'left'; ctx.fillText('mean ' + x.theta.toFixed(1), L + 6, Y(x.theta) - 9);
          ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(X(H - 1), T); ctx.lineTo(X(H - 1), T + ph); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = col.grn; ctx.beginPath(); ctx.arc(X(H - 1), Y(x.last), 4, 0, 7); ctx.fill(); ctx.textAlign = 'right'; ctx.fillText(x.name + ' ' + x.last.toFixed(1), X(H - 1) - 8, Y(x.last) - 11);
          ctx.textAlign = 'left'; ctx.fillStyle = col.amb; [['p95', '95%'], ['p50', 'median'], ['p05', '5%']].forEach(([k2, t]) => ctx.fillText(sim[k2][D].toFixed(1), L + pw + 8, Y(sim[k2][D]) + (k2 === 'p50' ? 0 : k2 === 'p95' ? -9 : 9)));
          ctx.fillStyle = col.dim; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
          for (let j = 0; j <= 4; j++) { const i = Math.round((H - 1) * j / 4); ctx.fillText(x.hist.dates[i], Math.min(Math.max(X(i), L + 36), L + pw - 36), h - 8); }
          ctx.fillText('+' + D + ' days (simulated)', X(H - 1 + D * .5) + 20, h - 8); ctx.textBaseline = 'middle';
          if (mo && mo.x > L && mo.x < L + pw && mo.y > T && mo.y < T + ph) {
            const i = Math.round((mo.x - L) / pw * N), cx = X(i); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(cx, T); ctx.lineTo(cx, T + ph); ctx.stroke();
            const lines = i < H ? [{ text: x.hist.dates[i] }, { text: `${x.name} ${x.hist.v[i].toFixed(2)}` }, { text: `z ${x.hist.z[i] >= 0 ? '+' : ''}${x.hist.z[i].toFixed(2)} (vs mean ${x.theta.toFixed(1)})` }]
              : [{ text: `day +${i - (H - 1)} (simulated)` }, { text: `median ${sim.p50[i - H + 1].toFixed(1)}` }, { text: `50% range ${sim.p25[i - H + 1].toFixed(1)} to ${sim.p75[i - H + 1].toFixed(1)}` }, { text: `90% range ${sim.p05[i - H + 1].toFixed(1)} to ${sim.p95[i - H + 1].toFixed(1)}` }];
            QT.tooltip(ctx, cx, mo.y, lines, w, h);
          }
        } else if (kind === 'z') {
          const L = 10, R = 66, T = 26, B = 24, pw = w - L - R, ph = h - T - B, z = x.hist.z, H = z.length, lim = Math.max(3, ...z.map(Math.abs)) * 1.05, X = i => L + i / (H - 1) * pw, Y = v => T + (lim - v) / (2 * lim) * ph;
          ctx.fillStyle = col.txt; ctx.textAlign = 'left'; ctx.font = 'bold 12px "JetBrains Mono",Consolas,monospace'; ctx.fillText(`${x.name} · distance from the mean (typical swings)`, L, 10); ctx.font = '11px "JetBrains Mono",Consolas,monospace';
          ctx.fillStyle = 'rgba(239,68,68,.08)'; ctx.fillRect(L, Y(lim), pw, Y(2) - Y(lim)); ctx.fillStyle = 'rgba(34,197,94,.08)'; ctx.fillRect(L, Y(-2), pw, Y(-lim) - Y(-2));
          ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.fillStyle = col.dim; ctx.textAlign = 'left';
          [-2, -1, 0, 1, 2].forEach(t => { const y = Math.round(Y(t)) + .5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText((t > 0 ? '+' : '') + t, L + pw + 8, y); });
          ctx.fillStyle = 'rgba(239,68,68,.7)'; ctx.fillText('unusually high', L + 6, Y(2) - 9); ctx.fillStyle = 'rgba(34,197,94,.8)'; ctx.fillText('unusually low', L + 6, Y(-2) + 9);
          ctx.lineWidth = 1.6; ctx.strokeStyle = col.grn; ctx.beginPath(); z.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(v))); ctx.stroke();
          ctx.fillStyle = col.grn; ctx.beginPath(); ctx.arc(X(H - 1), Y(z[H - 1]), 4, 0, 7); ctx.fill(); ctx.textAlign = 'right'; ctx.fillText((x.z >= 0 ? '+' : '') + x.z.toFixed(2), X(H - 1) - 8, Y(z[H - 1]) - 10);
          if (mo && mo.x > L && mo.x < L + pw && mo.y > T && mo.y < T + ph) { const i = Math.max(0, Math.min(H - 1, Math.round((mo.x - L) / pw * (H - 1)))); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(X(i), T); ctx.lineTo(X(i), T + ph); ctx.stroke(); QT.tooltip(ctx, X(i), mo.y, [{ text: x.hist.dates[i] }, { text: `${x.name} ${x.hist.v[i].toFixed(2)}` }, { text: `${z[i] >= 0 ? '+' : ''}${z[i].toFixed(2)} swings from the mean` }], w, h); }
        } else {
          const L = 10, R = 20, T = 26, B = 30, pw = w - L - R, ph = h - T - B, hs = x.sim.end.hist, nb = hs.counts.length, mx = Math.max(...hs.counts), lo = hs.edges[0], hi = hs.edges[nb];
          const X = v => L + (v - lo) / (hi - lo) * pw, bw = pw / nb;
          ctx.fillStyle = col.txt; ctx.textAlign = 'left'; ctx.font = 'bold 12px "JetBrains Mono",Consolas,monospace'; ctx.fillText(`${x.name} · where the ${x.days} simulated days end`, L, 10); ctx.font = '11px "JetBrains Mono",Consolas,monospace';
          hs.counts.forEach((c, i) => { const bh = c / mx * ph, mid = (hs.edges[i] + hs.edges[i + 1]) / 2; ctx.fillStyle = mid < x.theta ? 'rgba(34,197,94,.6)' : 'rgba(245,158,11,.6)'; ctx.fillRect(L + i * bw + 1, T + ph - bh, bw - 2, bh); });
          const vline = (v, c, t, dy) => { if (v < lo || v > hi) return; ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(X(v), T); ctx.lineTo(X(v), T + ph); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = c; ctx.textAlign = 'center'; ctx.fillText(t, X(v), T + 8 + dy); };
          vline(x.theta, col.txt, 'mean ' + x.theta.toFixed(1), 0); vline(x.last, col.grn, 'now ' + x.last.toFixed(1), 14);
          ctx.fillStyle = col.dim; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; for (const t of QT.niceTicks(lo, hi, 7)) if (t >= lo && t <= hi) ctx.fillText(t.toFixed(0), X(t), h - 12); ctx.textBaseline = 'middle';
          if (mo && mo.x > L && mo.x < L + pw && mo.y > T && mo.y < T + ph) { const i = Math.max(0, Math.min(nb - 1, Math.floor((mo.x - L) / bw))); QT.tooltip(ctx, mo.x, mo.y, [{ text: `${hs.edges[i].toFixed(1)} to ${hs.edges[i + 1].toFixed(1)}` }, { text: `${(hs.counts[i] / hs.counts.reduce((a, b) => a + b, 0) * 100).toFixed(1)}% of simulations` }], w, h); }
        }
      };
      QT.attachHover(cv, draw); draw(null);
    });
  }
  async function volTab(force) {
    const root = $('#vol-root'); if (!root) return;
    if (!root.dataset.built) {
      root.dataset.built = '1';
      root.innerHTML = `<div class="lb-bar" id="vo-bar">${LB.f('Simulate ahead', LB.sel('vo-days', [[30, '30 days'], [60, '60 days'], [90, '90 days'], [120, '120 days'], [250, '1 year']], VO.days))}${LB.f('History on the chart', LB.sel('vo-years', [[1, '1 year'], [2, '2 years'], [3, '3 years'], [5, '5 years'], [10, '10 years']], VO.years))}<button class="lb-go" id="vo-run">REFRESH</button><span class="dim" id="vo-note" style="margin-left:10px"></span></div>
        <div id="vo-top"></div><div class="sec">Implied volatility and IV percentile <small>percentile = on how many % of the days of the year before it was lower. Low = options are cheap, high = expensive</small></div><div id="vo-ivp" class="vo-ivp"><div class="lb-msg">Loading VIX and VXN history...</div></div><div class="sec">Mean reversion <small>Ornstein-Uhlenbeck: how VIX and VXN are pulled back to their average, with simulated futures</small></div><div id="vo-mr"><div class="lb-msg">Reading 10 years of VIX and VXN...</div></div>`;
      $('#vo-days').onchange = e => { VO.days = +e.target.value; volTab(); }; $('#vo-years').onchange = e => { VO.years = +e.target.value; volTab(); }; $('#vo-run').onclick = () => volTab(true);
      let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.tab === 'vol' && VO.loaded) mrDraw(VO.loaded); }, 120); });
    }
    const top = () => { const e = $('#vo-top'); if (e) e.innerHTML = ivMoveHtml() + volvolHtml(cache.vv && cache.vv.d); }; top();
    getVV(force).then(() => top()).catch(() => { });
    ivpTab(force);
    try { const m = await getMR(force); VO.loaded = m; const e = $('#vo-mr'); if (e) { e.innerHTML = mrHtml(m); requestAnimationFrame(() => mrDraw(m)); } $('#vo-note').textContent = m.vix && m.vix.to ? 'data to ' + m.vix.to : ''; }
    catch (e) { const el = $('#vo-mr'); if (el) el.innerHTML = '<div class="lb-msg">Could not load VIX / VXN history right now (' + e.message + ').</div>'; }
  }

  // ------------------------------------------------------------ expected move from VIX / VXN (index level / sqrt(252))
  async function getVV(force) {
    const c = cache.vv; if (!force && c && Date.now() - c.t < 600000) return c.d;
    const d = await api('volvol'); cache.vv = { t: Date.now(), d }; return d;
  }
  // ------------------------------------------------------------ VIX / VXN over time (top) and their IV percentile (bottom)
  async function ivpTab(force) {
    const el = $('#vo-ivp'), y = VO.years, c = cache['ivp' + y]; if (!el) return;
    try {
      const d = !force && c && Date.now() - c.t < 600000 ? c.d : await api('ivhist?years=' + y); cache['ivp' + y] = { t: Date.now(), d };
      if (VO.years !== y) return;
      el.innerHTML = ivpHtml('VXN', 'Nasdaq 100 volatility', d.vxn) + ivpHtml('VIX', 'S&amp;P 500 volatility', d.vix);
      ['vxn', 'vix'].forEach(k => { if (d[k] && !d[k].error) ivpHover(el.querySelector(`[data-ivp="${k.toUpperCase()}"]`), d[k]); });
    } catch (e) { el.innerHTML = '<div class="lb-msg">Could not load the VIX / VXN history right now.</div>'; }
  }
  const IVP = { W: 760, L: 8, R: 46, T1: 10, B1: 170, T2: 196, B2: 316, H: 340 };
  function ivpHtml(name, sub, x) {
    if (!x || x.error || x.dates.length < 2) return `<div class="vd-c"><b>${name}</b><div class="vd-s">not available right now</div></div>`;
    const { W, L, R, T1, B1, T2, B2, H } = IVP, n = x.iv.length, step = Math.max(...x.iv) - Math.min(...x.iv) > 45 ? 20 : 10, lo = Math.floor(Math.min(...x.iv) / 5) * 5, hi = Math.ceil(Math.max(...x.iv) / 5) * 5;
    const X = i => L + i * (W - L - R) / (n - 1), Y1 = v => T1 + (hi - v) / (hi - lo) * (B1 - T1), Y2 = v => T2 + (100 - v) / 100 * (B2 - T2), P = (a, Y) => a.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
    const grid = (v, y) => `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#222"/><text x="${W - R + 6}" y="${y + 4}" fill="#8a8a8a" font-size="11">${v}%</text>`;
    let g = `<rect x="${L}" y="${Y2(100)}" width="${W - L - R}" height="${Y2(70) - Y2(100)}" fill="#ef4444" fill-opacity=".09"/><rect x="${L}" y="${Y2(30)}" width="${W - L - R}" height="${Y2(0) - Y2(30)}" fill="#22c55e" fill-opacity=".09"/>`;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += grid(v, Y1(v)); [0, 30, 70, 100].forEach(v => { g += grid(v, Y2(v)); });
    const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], gap = Math.max(1, Math.round(n / 21 / 7)); let last = '', c = 0;
    x.dates.forEach((d, i) => { const m = d.slice(0, 7); if (m !== last) { if (last && c++ % gap === 0 && i < n - n / 30) g += `<text x="${X(i).toFixed(1)}" y="${H - 6}" fill="#8a8a8a" font-size="11">${mo[+d.slice(5, 7) - 1]}${n > 300 || d.slice(5, 7) === '01' ? " '" + d.slice(2, 4) : ''}</text>`; last = m; } });
    g += `<polyline fill="none" stroke="#e5e5e5" stroke-width="1.8" stroke-linejoin="round" points="${P(x.iv, Y1)}"/><polyline fill="none" stroke="#22c55e" stroke-width="1.6" stroke-linejoin="round" points="${P(x.pct, Y2)}"/>`;
    g += `<circle cx="${X(n - 1)}" cy="${Y1(x.iv[n - 1])}" r="4" fill="#e5e5e5"/><circle cx="${X(n - 1)}" cy="${Y2(x.pct[n - 1])}" r="4" fill="#22c55e"/><line class="hv" y1="${T1}" y2="${B2}" stroke="#94a3b8" stroke-dasharray="2 3" style="display:none"/>`;
    const p = x.pct[n - 1];
    return `<div class="vd-c" data-ivp="${name}"><div class="vd-h"><div><b>${name}</b><div class="vd-s">${sub}</div></div><div class="vo-ivn"></div></div>
      <div class="vo-ivk"><span><i style="background:#e5e5e5"></i>Implied volatility</span><span><i style="background:#22c55e"></i>IV percentile</span></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;font-family:'JetBrains Mono',Consolas,monospace">${g}</svg>
      <div class="vd-s">Now ${p.toFixed(0)}%: ${p > 70 ? 'high, options cost more than usual.' : p < 30 ? 'low, options are cheaper than usual.' : 'normal.'} IV rank ${x.rank.toFixed(0)}%.</div></div>`;
  }
  function ivpHover(card, x) {
    const svg = card.querySelector('svg'), hv = svg.querySelector('.hv'), out = card.querySelector('.vo-ivn'), n = x.iv.length, { W, L, R } = IVP;
    const say = i => { out.innerHTML = `<span class="dim">${x.dates[i]}</span> <b>${x.iv[i].toFixed(1)}%</b> <b style="color:#22c55e">${x.pct[i].toFixed(0)}%</b>`; }; say(n - 1);
    svg.onmousemove = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (n - 1)))), px = L + i * (W - L - R) / (n - 1); hv.setAttribute('x1', px); hv.setAttribute('x2', px); hv.style.display = ''; say(i); };
    svg.onmouseleave = () => { hv.style.display = 'none'; say(n - 1); };
  }
  function volvolHtml(vv) {
    if (!vv || !vv.ok) return '';
    const D = Math.sqrt(252), rd = r => r == null ? '' : r > .8 ? '<span class="down">HIGH: the index itself can jump</span>' : r < .3 ? '<span class="up">LOW: calm</span>' : '<span class="dim">normal</span>';
    const rows = [['VVIX', 'VIX', vv.vix], ['VVXN', 'VXN', vv.vxn]].map(([n, base, x]) => {
      if (!x || x.error || !(x.volvol > 0)) return `<tr><td class="l"><b>${n}</b></td><td colspan="5" class="dim">not available right now</td></tr>`;
      const d = x.volvol / D, pts = x.level * d / 100;
      return `<tr><td class="l"><b>${n}</b><small>${x.source}</small></td><td><b>${x.volvol.toFixed(1)}</b></td><td>${base} ${x.level.toFixed(2)}</td>
        <td><b>&plusmn;${d.toFixed(1)}%</b><small>&plusmn;${pts.toFixed(2)} ${base} points</small></td><td>${x.rank != null ? (n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'))(Math.round(x.rank * 100)) : '-'}</td><td class="l">${rd(x.rank)}</td></tr>`;
    }).join('');
    return `<div class="sec">Volatility of volatility <small>how fast VIX and VXN themselves move</small></div>
      <table class="tbl ivm"><tr><th class="l">Index</th><th>Level</th><th>Reads</th><th>Its own daily move</th><th>Percentile</th><th class="l">Meaning</th></tr>${rows}</table>
      <div class="note">VVIX is the official CBOE index for the VIX. There is no official one for the VXN, so <b>VVXN here is computed by me</b>: the yearly volatility of the daily changes of the VXN over the last 20 days. The same formula applies: <b>level &divide; 15.87 = how much the VIX / VXN itself moves in a day</b>. When this is high, the fear index can jump, and big moves in NQ and ES come more often.</div>`;
  }
  function ivMoveHtml() {
    const D = Math.sqrt(252), rows = [['S&P 500', '^VIX', 'VIX', 'ES=F', 'ES'], ['Nasdaq-100', '^VXN', 'VXN', 'NQ=F', 'NQ']].map(([n, vs, vn, fs, fn]) => {
      const v = S.quotes[vs] && S.quotes[vs].last, p = S.quotes[fs] && S.quotes[fs].last;
      if (!(v > 0) || !(p > 0)) return `<tr><td class="l"><b>${n}</b><small>${vn}</small></td><td colspan="6" class="dim">waiting for ${vn} / ${fn} prices...</td></tr>`;
      const d = v / D, pts = p * d / 100, wk = d * Math.sqrt(5), mo = d * Math.sqrt(21);
      return `<tr><td class="l"><b>${n}</b><small>${vn} &divide; ${D.toFixed(2)}</small></td><td>${v.toFixed(2)}</td>
        <td><b>&plusmn;${d.toFixed(2)}%</b></td><td><b>&plusmn;${fmt(pts, 0)}</b><small>${fn} points</small></td>
        <td><span class="down">${fmt(p - pts, 0)}</span> &ndash; <span class="up">${fmt(p + pts, 0)}</span><small>${fn} now ${fmt(p, 0)}</small></td>
        <td>&plusmn;${wk.toFixed(1)}%<small>${fmt(p * wk / 100, 0)} pts</small></td><td>&plusmn;${mo.toFixed(1)}%<small>${fmt(p * mo / 100, 0)} pts</small></td></tr>`;
    }).join('');
    return `<div class="sec">Expected move from VIX and VXN <small>the options market's own daily estimate</small></div>
      <table class="tbl ivm"><tr><th class="l">Index</th><th>Level</th><th>Daily move</th><th>In points</th><th>1-day zone</th><th>Weekly</th><th>Monthly</th></tr>${rows}</table>
      <div class="note"><b>How it works:</b> VIX and VXN are <b>yearly</b> numbers. A year has about 252 trading days and &radic;252 &asymp; 15.87 (people round it to 16). So <b>daily move = VIX &divide; 15.87</b>. Weekly uses &radic;5 days and monthly &radic;21 days. About 2 days in 3 should end inside the 1-day zone and about 19 in 20 inside twice that. Real markets have fat tails, so big days come more often than this math says. This is the close-to-close move: the high-low range is usually about 1.6 times bigger.</div>`;
  }

  // ------------------------------------------------------------ market read from the QQQ / SPY option surfaces
  const undSym = () => { const v = LS.get('rod.sigUnd', ''); if (v === 'QQQ' || v === 'SPY') return v; return /^(ES|MES|\^GSPC|SPY)/i.test(S.sym) ? 'SPY' : 'QQQ'; };
  async function getRead(u, force) {
    const c = cache.rd && cache.rd[u]; if (!force && c && Date.now() - c.t < 60000) return c.d;
    const d = await api('mread?s=' + u); (cache.rd = cache.rd || {})[u] = { t: Date.now(), d }; return d;
  }
  const vcol = v => v == null ? 'dim' : v > .05 ? 'up' : v < -.05 ? 'down' : 'dim';
  function readHtml(r, u) {
    if (!r || !r.ok) return `<div class="note">Option data for ${u} is not available right now${r && r.error ? ' (' + r.error + ')' : ''}. It retries automatically.</div>`;
    const st = r.stance, cls = actCls(st), L = r.levels || {};
    const rows = r.factors.map(x => `<tr><td class="l"><b>${x.name}</b></td><td>${x.val}<small>${x.extra || ''}</small></td>
      <td><div class="vbar"><i class="${vcol(x.vote)}" style="${x.vote == null ? 'display:none' : x.vote >= 0 ? `left:50%;width:${Math.abs(x.vote) * 50}%` : `right:50%;width:${Math.abs(x.vote) * 50}%`}"></i></div></td>
      <td class="${vcol(x.vote)}">${x.vote == null ? 'RISK' : x.vote > .05 ? 'UP' : x.vote < -.05 ? 'DOWN' : 'FLAT'}</td><td class="l dim">${x.text}</td></tr>`).join('');
    return `<div class="rd-wrap"><div class="tile big ${cls}"><small>${u} OPTIONS READ</small><b>${st}</b><span>score ${sgn(r.score)} &middot; confidence ${r.confidence}</span></div>
      <div class="rd-txt"><b>${r.headline}</b><div class="dim">${r.sizing} Levels on ${u}: ${L.call_wall ? 'call wall ' + fmt(L.call_wall) : ''}${L.put_wall ? ' &middot; put wall ' + fmt(L.put_wall) : ''}${L.flip ? ' &middot; gamma flip ' + fmt(L.flip) : ''}.</div></div></div>
      <table class="tbl rdt"><tr><th class="l">Surface</th><th>Now</th><th>Vote</th><th></th><th class="l">What it says</th></tr>${rows}</table>
      <div class="note">Made from the ${u} option chain (${r.n_exp} nearest expiries): IV, gamma, delta, volume, vanna and volga surfaces. Volga does not vote, it only tells you how careful to be. Dealer-based parts (gamma, vanna) are estimates. This is a filter, not a promise: use a stop.</div>`;
  }

  // ------------------------------------------------------------ plain-English reading
  function headline(d) { return d && d.read && d.read.ok ? d.read.headline : 'No clear edge right now. Waiting is a position.'; }
  function regimeText(rg) {
    const st = rg.state === 'LOW' ? 'calm (low)' : rg.state === 'HIGH' ? 'stressed (high)' : 'normal';
    return `${rg.name} is ${rg.last.toFixed(1)}, higher than ${(rg.rank * 100).toFixed(0)}% of the last year: ${st}.`;
  }

  // ------------------------------------------------------------ SIGNALS tab
  const insOpen = new Set(LS.get('rod.insOpen', []));   // which Insights sections you left open
  async function signalsTab(force) {
    const body = $('#sg-body'); body.innerHTML = '<div class="note">Reading the option surfaces and 10 years of data...</div>';
    $('#tab-note').textContent = '';
    const und = undSym(); let d, rd = null;
    let rgd = null;
    let shd = null; const shSym = S.sym;
    getSharpe(shSym, force).then(x => { shd = x; const e = $('#sh-slot'); if (e && shSym === S.sym) e.innerHTML = sharpeHtml(x, shSym); }).catch(() => { });
    try { [d, rd, rgd] = await Promise.all([getSignals(S.sym, force), getRead(und, force).catch(e => ({ ok: false, error: e.message })), (GAMMA_SYMS.has(S.sym) ? getRange(S.sym, force).catch(e => ({ ok: false, error: e.message })) : null)]); } catch (e) { if (shSym !== S.sym) return; body.innerHTML = `<div class="note">Signals error: ${e.message}</div>`; return; }
    if (shSym !== S.sym) return;   // you moved to another chart while this was loading
    d.read = rd;
    const c = d.composite, rg = d.regime, ma = d.ma, sz = d.sizing, m = c.metrics, bh = c.bh_metrics;
    const lab = c.label, rs = d.rule_stance;
    const rankPct = (rg.rank * 100).toFixed(0);
    const tiles = `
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


    const sizeTxt = sz.contracts > 0 ? `<b>${sz.contracts}</b> contract${sz.contracts > 1 ? 's' : ''}` : sz.micro_contracts > 0 ? `<b>${sz.micro_contracts}</b> micro contract${sz.micro_contracts > 1 ? 's' : ''}` : `<b class="down">0</b> (account too small: one micro contract would risk $${fmt(sz.one_micro_risk, 0)}, more than your $${fmt(sz.risk_usd, 0)} limit)`;

    const rules_html = `          <table class="tbl rules"><tr><th class="l">Rule</th><th>Action</th><th>Now</th><th>Days</th><th>Avg</th><th>Win</th><th>t</th><th>t 2y</th><th class="l">Verdict</th></tr>${rules}</table>
          <div class="note">How to read it: every rule was tested on the full history. A signal is taken at the close and the next day's return is measured. <b>|t| of 2 or more</b> means the edge is unlikely to be luck. Most simple rules show no edge on their own, so the table tells you honestly when that is the case.</div>
          `, sizer_html = `          <div class="sizer"><label>Account $ <input id="sz-acct" value="${sz.account}" size="8"></label><label>Risk % <input id="sz-risk" value="${sz.risk_pct}" size="3"></label><button class="mini" id="sz-go">calculate</button>
            <div class="sz-out"><span>ATR(14)</span><b>${fmt(sz.atr)}</b><span>Stop distance</span><b>${fmt(sz.stop_pts)} pts</b><span>Risk per contract</span><b>$${fmt(sz.per_contract_risk, 0)}</b><span>Max loss allowed</span><b>$${fmt(sz.risk_usd, 0)}</b></div>
            <div class="sz-res">Size: ${sizeTxt}</div></div>`, qd_html = `      <div class="tiles qd">${(d.quant_stats || []).map(q => `<div class="tile"><small>${q.k}</small><b>${q.fmt === 'pct' ? (q.v * 100).toFixed(2) + '%' : q.fmt === 'pts' ? fmt(q.v, 1) : q.v.toFixed(2)}</b><span>${q.hint}</span></div>`).join('')}</div>`;
    const open = k => (insOpen.has(k) ? ' open' : ''), det = (k, title, sub, inner) => `<details class="sg-d" data-k="${k}"${open(k)}><summary><b>${title}</b><small>${sub}</small></summary><div class="sg-di">${inner}</div></details>`;
    const rdTile = rd && rd.ok ? `<div class="tile big ${actCls(rd.stance)}"><small>${und} OPTIONS READ</small><b>${rd.stance}</b><span>score ${sgn(rd.score)} &middot; confidence ${rd.confidence}</span></div>` : `<div class="tile"><small>${und} OPTIONS READ</small><b>—</b><span>not available right now</span></div>`;
    const rgTile = rgd && rgd.ok ? `<div class="tile"><small>RANGE ${rgWhen(rgd).toUpperCase()}</small><b>~${fmt(rgd.pred, 0)} pts</b><span>${rgd.pred_pct != null ? (rgd.pred_pct * 100).toFixed(1) + '% of price' : ''}</span></div>` : '';
    body.innerHTML = `
      <div class="sg-head"><span class="dim small">${d.symbol} &middot; daily bars to ${d.as_of} &middot; ${d.bars} days of history</span>
        <button class="mini" id="sg-refresh"><span data-ic="refresh" data-sz="12"></span> refresh</button></div>
      <div class="vd-4 ins-cards" id="ins-cards"></div>
      <div class="sg-more">
      ${det('shp', 'Sharpe ratio', 'return per unit of risk for ' + S.sym, '<div id="sh-slot">' + (shd ? sharpeHtml(shd, S.sym) : '') + '</div>')}
      ${det('siz', 'Position size', 'risk per trade, 1.5 x ATR stop', sizer_html)}
      ${det('qd', 'Quant dashboard', 'the numbers behind the insights, in plain words', qd_html)}
      </div>`;
    { const box = $('#ins-cards'), card = (k, v, s2, col) => `<div class="vd-c"><div class="vd-l">${k}</div><div class="vd-big" style="font-size:17px;margin-top:4px${col ? ';color:' + col : ''}">${v}</div><div class="vd-s">${s2}</div></div>`;
      const sh1 = shd && shd.rows ? shd.rows.find(r => r.label === '1 year') : null, shv = sh1 && sh1.sharpe != null ? sh1.sharpe : null;
      const szv = sz.contracts > 0 ? sz.contracts + ' contract' + (sz.contracts > 1 ? 's' : '') : sz.micro_contracts > 0 ? sz.micro_contracts + ' micro' : '0 (too small)';
      const base = [card('SHARPE RATIO (1Y)', shv == null ? '…' : shv.toFixed(2), shv == null ? 'loading' : shv > 1 ? 'Good. Return per unit of risk.' : shv > 0 ? 'Positive, but weak for the risk.' : 'Negative: lost money for the risk taken.', shv == null ? '' : shv > 1 ? '#22c55e' : shv > 0 ? '#f59e0b' : '#ef4444'),
        card('POSITION SIZE', szv, `${sz.risk_pct}% risk · stop ${fmt(sz.stop_pts)} pts · max loss $${fmt(sz.risk_usd, 0)}`)];
      box.innerHTML = base.join('') + card('OPTIONS', '…', 'reading the option chain') + card('GAMMA LEVELS', '…', 'loading');
      const put = (i, html) => { const c = box.children[i]; if (c && S.sym === shSym) c.outerHTML = html; };
      api('voldesk?s=' + encodeURIComponent(shSym)).then(v => { const pr = v.prem; if (!pr) return put(2, card('OPTIONS', '-', 'no volatility history')); const sc = Math.round(100 * (.6 * pr.pctile + .4 * Math.max(0, Math.min(1, (pr.ratio - .8) / .8)))); put(2, card('OPTIONS', sc >= 65 ? 'Expensive' : sc <= 35 ? 'Cheap' : 'Fair', `IV ${pr.iv.toFixed(1)}% vs realized ${pr.rv20.toFixed(1)}% · score ${sc}. Full desk: QUANT tab.`, sc >= 65 ? '#a3e635' : sc <= 35 ? '#60a5fa' : '#e5e5e5')); }).catch(() => put(2, card('OPTIONS', '-', 'no data')));
      if (GAMMA_SYMS.has(S.sym)) getGamma(shSym).then(g => { if (!g || !g.ok) return put(3, card('GAMMA LEVELS', '-', 'no option data')); put(3, card('GAMMA LEVELS', g.flip_fut != null ? fmt(g.flip_fut, 0) : '-', `flip · put wall ${g.put_wall_fut ? fmt(g.put_wall_fut, 0) : '-'} · call wall ${g.call_wall_fut ? fmt(g.call_wall_fut, 0) : '-'}`)); }).catch(() => put(3, card('GAMMA LEVELS', '-', 'no data'))); else put(3, card('GAMMA LEVELS', '-', 'not available for this symbol'));
    }
    hydrateIcons(body);
    $$('#sg-body details.sg-d').forEach(el => el.addEventListener('toggle', () => { el.open ? insOpen.add(el.dataset.k) : insOpen.delete(el.dataset.k); LS.set('rod.insOpen', [...insOpen]); }));
    $('#sg-refresh').onclick = () => signalsTab(true);
    const go = () => { SETTINGS.set('sigAcct', Math.max(1000, +$('#sz-acct').value || 50000)); SETTINGS.set('sigRisk', Math.min(10, Math.max(.1, +$('#sz-risk').value || 1))); signalsTab(true); };
    $('#sz-go').onclick = go; $('#sz-acct').onkeydown = $('#sz-risk').onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#tab-note').textContent = '';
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
  function drawGex(mo) {
    const cv = $('#c-gex'); if (!cv || !GEX) return; const { d, win } = GEX, dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#05080c'; g.fillRect(0, 0, w, h);
    const r = d.ratio || 1, spot = d.futures_spot || d.spot, mono = getComputedStyle(document.body).getPropertyValue('--mono') || 'monospace', ui = getComputedStyle(document.body).getPropertyValue('--ui') || 'sans-serif';
    // VERTICAL layout: strikes run left to right, call gamma stands up (green), put gamma hangs down (red)
    const low = h < 360, lane0 = low ? 28 : 46, top = low ? 74 : 98, bot = 52, axisW = 74, rightW = 14, pw = w - axisW - rightW, ph = h - top - bot, pmin = spot * (1 - win / 100), pmax = spot * (1 + win / 100), xP = p => axisW + (p - pmin) / (pmax - pmin) * pw;
    const rows = d.strikes.map((k, i) => ({ p: k * r, c: d.call_gex[i], u: d.put_gex[i], n: d.net[i] })).filter(x => x.p >= pmin && x.p <= pmax).sort((a, b) => a.p - b.p);
    g.textBaseline = 'middle'; g.font = `700 12px ${ui}`; g.fillStyle = '#e6edf5'; g.textAlign = 'left'; g.fillText(`${d.symbol} GAMMA EXPOSURE BY STRIKE`, 10, 14); g.font = `10px ${ui}`; g.fillStyle = '#7d8896'; if (!low) g.fillText(`$ per 1% move, dealer view (estimated) · window +-${win}% · ${d.expiries_used.length} expiries`, 10, 28);
    if (!rows.length) { g.fillStyle = '#7d8896'; g.font = `13px ${ui}`; g.fillText('No strikes in this window. Widen the window.', axisW + 20, h / 2); return; }
    const mx = Math.max(...rows.map(x => Math.max(Math.abs(x.c), Math.abs(x.u), Math.abs(x.n)))), y0 = top + ph / 2, sc = (ph / 2 - 8) / mx, yG = v => y0 - v * sc;
    const gaps = rows.slice(1).map((x, i) => x.p - rows[i].p).sort((a, b) => a - b), gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : (pmax - pmin) / 10, bw = Math.max(2, Math.min(36, gap / (pmax - pmin) * pw * .72));
    const wc = d.call_wall_fut, wp = d.put_wall_fut, fl = d.flip_fut;
    // zones: between the walls, and above / below the flip
    if (fl != null && fl > pmin && fl < pmax) { g.fillStyle = 'rgba(239,68,68,.045)'; g.fillRect(axisW, top, xP(fl) - axisW, ph); g.fillStyle = 'rgba(34,197,94,.045)'; g.fillRect(xP(fl), top, axisW + pw - xP(fl), ph); }
    if (wc && wp) { const xa = xP(Math.max(wp, pmin)), xb = xP(Math.min(wc, pmax)); g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(xa, top, xb - xa, ph); }
    // gamma axis ($) with grid
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.fillStyle = '#7d8896'; g.font = `10px ${mono}`; g.textAlign = 'right';
    for (const t of QT.niceTicks(-mx, mx, 7)) { const y = Math.round(yG(t)) + .5; if (y < top - 1 || y > top + ph + 1) continue; g.beginPath(); g.moveTo(axisW, y); g.lineTo(axisW + pw, y); g.stroke(); g.fillText((t >= 0 ? '' : '-') + money(Math.abs(t)).replace('-', ''), axisW - 6, y); }
    // strike axis
    const pstep = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000].find(st => (pmax - pmin) / st <= Math.max(6, pw / 70)) || 1000; g.textAlign = 'center';
    for (let p = Math.ceil(pmin / pstep) * pstep; p <= pmax; p += pstep) { const x = xP(p); g.strokeStyle = 'rgba(255,255,255,.04)'; g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + ph); g.stroke(); g.fillStyle = '#7d8896'; g.fillText(p.toLocaleString(undefined, { maximumFractionDigits: 0 }), x, top + ph + 14); }
    g.strokeStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.moveTo(axisW, y0); g.lineTo(axisW + pw, y0); g.stroke();
    // bars
    let hit = null, hd = 1e9;
    for (const x of rows) {
      const cx = xP(x.p); g.fillStyle = 'rgba(34,197,94,.85)'; g.fillRect(cx - bw / 2, yG(x.c), bw, y0 - yG(x.c)); g.fillStyle = 'rgba(239,68,68,.85)'; g.fillRect(cx - bw / 2, y0, bw, yG(x.u) - y0);
      if (bw >= 22) { g.font = `10px ${mono}`; g.textAlign = 'center'; if (Math.abs(x.c) > mx * .18) { g.fillStyle = '#cfe9d8'; g.fillText(money(x.c), cx, yG(x.c) - 8); } if (Math.abs(x.u) > mx * .18) { g.fillStyle = '#f0cccc'; g.fillText(money(x.u), cx, yG(x.u) + 9); } }
      if (mo) { const dd = Math.abs(cx - mo.x); if (dd < hd) { hd = dd; hit = x; } }
    }
    // net gamma per strike (line)
    g.strokeStyle = '#f59e0b'; g.lineWidth = 1.8; g.beginPath(); rows.forEach((x, i) => { const px = xP(x.p), y = yG(x.n); i ? g.lineTo(px, y) : g.moveTo(px, y); }); g.stroke(); g.lineWidth = 1;
    // levels: vertical lines, labels in staggered lanes along the top
    const LV = [['Call wall', wc, '#ef4444'], ['Put wall', wp, '#22c55e'], ['Gamma flip', fl, '#f59e0b'], ['Magnet', d.magnet_fut, '#a855f7']].filter(t => t[1] != null && t[1] >= pmin && t[1] <= pmax).sort((a, b) => a[1] - b[1]);
    g.font = `700 10.5px ${ui}`; const lanes = [-1e9, -1e9, -1e9];
    for (const [n, p, col] of LV) {
      const x = xP(p); g.strokeStyle = col; g.setLineDash([8, 4]); g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, lane0); g.lineTo(x, top + ph); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
      const txt = `${n} ${fmt(p, 0)}`, tw = g.measureText(txt).width + 12; let ln = lanes.findIndex(e => e < x - tw / 2 - 4); if (ln < 0) ln = 0; lanes[ln] = x + tw / 2;
      const bx = Math.min(Math.max(x - tw / 2, axisW), axisW + pw - tw), cy = lane0 + ln * 18;
      g.fillStyle = col; g.fillRect(bx, cy - 8, tw, 16); g.fillStyle = '#04121c'; g.textAlign = 'center'; g.fillText(txt, bx + tw / 2, cy);
    }
    // spot
    const xs = xP(spot); g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(xs, top - 6); g.lineTo(xs, top + ph); g.stroke(); g.lineWidth = 1;
    { const txt = fmt(spot, 0), tw = g.measureText(txt).width + 14; g.fillStyle = '#fff'; g.fillRect(xs - tw / 2, top + ph + 20, tw, 18); g.fillStyle = '#000'; g.textAlign = 'center'; g.font = `700 11px ${mono}`; g.fillText(txt, xs, top + ph + 29); }
    // legend
    g.font = `700 10px ${ui}`; g.textAlign = 'left'; { const L = pw > 620 ? ['▲ CALL GAMMA (dealers stabilize)', '▼ PUT GAMMA (dealers amplify)', 'orange line = net gamma per strike'] : pw > 250 ? ['▲ CALL GAMMA', '▼ PUT GAMMA', '━ NET'] : ['▲ CALL', '▼ PUT', '━ NET']; let lx = axisW; L.forEach((t, i) => { g.fillStyle = ['#86e5a6', '#f29a9a', '#f59e0b'][i]; g.fillText(t, lx, h - 8); lx += g.measureText(t).width + (pw > 620 ? 28 : 14); }); }
    // hover
    if (mo && hit && hd < Math.max(bw, 14) && mo.y > top && mo.y < top + ph) {
      const cx = xP(hit.p); g.strokeStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(cx, top); g.lineTo(cx, top + ph); g.stroke();
      QT.tooltip(g, cx, mo.y, [{ text: 'Strike ' + fmt(hit.p, 0) + ' (' + dist2(hit.p, spot) + ')' }, { text: 'call gamma ' + money(hit.c) }, { text: 'put gamma ' + money(hit.u) }, { text: 'net ' + money(hit.n) }], w, h);
    }
  }
  const dist2 = (p, s) => ((p / s - 1) * 100 >= 0 ? '+' : '') + ((p / s - 1) * 100).toFixed(2) + '%';
  async function gammaTab(force) {
    const body = $('#gm-body'); body.innerHTML = '<div class="note">Loading option chains and computing dealer gamma...</div>'; $('#tab-note').textContent = '';
    const gsym = S.sym; let d; try { d = await getGamma(gsym, force); } catch (e) { d = { ok: false, retry: true }; }
    if (gsym !== S.sym) return;
    clearTimeout(gammaTab._t); const again = () => { gammaTab._t = setTimeout(() => { if (S.tab === 'gamma' && !document.hidden) gammaTab(true); }, 30000); };
    if (!d.ok && (d.retry || /Yahoo/.test(d.error || ''))) { again(); body.innerHTML = '<div class="note">Yahoo is not sending option prices right now. This page tries again every 30 seconds.</div>'; return; }
    if (!d.ok) { body.innerHTML = `<div class="note">No gamma data for ${S.sym}: ${d.error || 'no option data'}. Try NQ=F, ES=F, YM=F, RTY=F, GC=F, CL=F, QQQ or SPY.</div>`; return; }
    const spot = d.futures_spot || d.spot, pos = d.regime === 'positive', win = LS.get('rod.gmwin', 10), dist = p => p == null ? '-' : ((p / spot - 1) * 100 >= 0 ? '+' : '') + ((p / spot - 1) * 100).toFixed(2) + '%';
    const flipF = d.flip_fut, tile = (k, v, s, c = '') => `<div class="tile ${c}"><small>${k}</small><b>${v}</b><span>${s}</span></div>`;
    const B = []; // plain-English reading
    if ((d.missing || []).length) B.push(`Yahoo did not send the options that expire on <b>${d.missing.map(e => new Date(e + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })).join(', ')}</b>, so these levels leave them out.`);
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
    { const c = $('#c-gex'); c.onmousemove = e => { const bb = c.getBoundingClientRect(); drawGex({ x: e.clientX - bb.left, y: e.clientY - bb.top }); }; c.onmouseleave = () => drawGex(); }
    $('#tab-note').textContent = `${d.symbol} · ${pos ? 'positive' : 'negative'} gamma · flip ${flipF != null ? fmt(flipF, 0) : 'none'}`;
    pushLevels(d);
  }

  // ------------------------------------------------------------ chart overlay + signal strip
  function pushLevels(d, rg) {
    if (rg === undefined) { const c = cache.rg && cache.rg[S.sym]; rg = c ? c.d : null; }
    const rl = rangeLevels(rg);
    PC.setGamma({ sym: S.sym, list: d && d.ok ? d.levels.map(l => ({ price: l.price, label: l.name, kind: l.kind })) : [], note: 'no option data right now' });   // for the Gamma levels indicator
    if (!d || !d.ok) { PC.setLevels(rl); return; }
    const minor = SETTINGS.get().gmMinor !== false;
    PC.setLevels(d.levels.filter(l => minor || !['pos', 'neg'].includes(l.kind)).map(l => ({ price: l.price, label: l.name, kind: l.kind })).concat(rl));
  }
  async function refreshLevels() {
    const sym = S.sym; if (!GAMMA_SYMS.has(sym)) { PC.setLevels([]); PC.setGamma({ sym, list: [], note: 'not available for ' + sym }); return; }
    let gd = null, rg = null;
    try { gd = await getGamma(sym); } catch (e) { }
    if (sym === S.sym) pushLevels(gd);                    // draw the gamma walls at once (do not wait for the slower range forecast)
    if (SOLO && !PC.levelsOn()) return;                   // small charts: the slow range forecast only when LEVELS is on
    try { rg = await getRange(sym); } catch (e) { }
    if (sym === S.sym && rg) pushLevels(gd, rg);
  }
  async function strip() {
    if (SOLO) return;
    const el = $('#sigbar'), sym = S.sym; let d;
    const und = undSym(); let rd = null, rgd = null; try { rd = await getRead(und); } catch (e) { }
    if (GAMMA_SYMS.has(sym)) { try { rgd = await getRange(sym); } catch (e) { } }
    try { d = await getSignals(sym); } catch (e) { if (sym === S.sym) el.innerHTML = `<span class="dim">Insights need daily history for ${sym}: ${e.message}</span>`; return; }
    if (sym !== S.sym) return;
    const c = d.composite, rg = d.regime, ma = d.ma, rs = d.rule_stance;
    let g = '';
    if (cache.gm[sym] && cache.gm[sym].d.ok) { const x = cache.gm[sym].d, f = x.flip_fut; g = `<span class="sb" data-go="gamma"><small>GAMMA</small><b class="${x.regime === 'positive' ? 'up' : 'down'}">${x.regime.toUpperCase()}</b>${f != null ? `<em>flip ${fmt(f, 0)}</em>` : ''}</span>`; }
    el.innerHTML = `<span class="sb sym">${LOGOS.html(sym, 18)}<b>${sym}</b></span>
      <span class="sb" data-go="signals"><small>${und} READ</small>${rd && rd.ok ? tag(rd.stance, actCls(rd.stance)) + '<em>' + sgn(rd.score) + '</em>' : '<em>...</em>'}</span>
      <span class="sb" data-go="signals"><small>VOL RULES</small>${tag(rs, actCls(rs))}</span>
      <span class="sb" data-go="surfx"><small>${rg.name}</small><b>${rg.last.toFixed(1)}</b><em>${rg.state} (${(rg.rank * 100).toFixed(0)}th pct)</em></span>
      <span class="sb" data-go="board"><small>MA 20/100</small><b class="${ma.state === 'ABOVE' ? 'up' : ma.state === 'BELOW' ? 'down' : ''}">${ma.state}</b><em>${(ma.dist20 * 100).toFixed(1)}% / ${(ma.dist100 * 100).toFixed(1)}%</em></span>${g}
      ${rgd && rgd.ok ? `<span class="sb" data-go="signals" title="Expected high-low range ${rgWhen(rgd)}: day + week + month + ${rgd.vol_name}"><small>RANGE ${rgWhen(rgd).toUpperCase()}</small><b>~${fmt(rgd.pred, 0)} pts</b><em>${rgd.used != null ? (rgd.used * 100).toFixed(0) + '% used' : (rgd.pred_pct * 100).toFixed(1) + '%'}</em></span>` : ''}
      <span class="sb grow"><em>${rd && rd.ok ? rd.headline : ''}</em></span><button class="mini" id="sb-open">details</button>`;
    $('#sb-open').onclick = () => { WS.showTabs(); openTab('signals'); }; $$('#sigbar [data-go]').forEach(x => x.onclick = () => { WS.showTabs(); openTab(x.dataset.go); });
  }

  function onSymbol() {
    const go = () => { strip(); refreshLevels().then(() => strip()); };
    if (!onSymbol.first) { onSymbol.first = 1; setTimeout(go, /[?&]solo=/.test(location.search) ? 700 : 3500); } else go();
  }
  function init() {
    PC.onLevels = () => refreshLevels();
    TABS.signals = () => signalsTab(); TABS.gamma = () => gammaTab(); TABS.vol = () => volTab();
    setInterval(() => { if (S.tab === 'vol' && !document.hidden) { const e = $('#vo-top'); if (e) e.innerHTML = ivMoveHtml() + volvolHtml(cache.vv && cache.vv.d); } }, 5000);
    WS.wire();
    const H = Object.assign({ watch: false, quote: true }, LS.get('rod.hide', {})); H.quote = true;   // the quote panel button was removed: keep the panel hidden
    if (!LS.get('rod.hideFix', 0)) { H.watch = false; LS.set('rod.hideFix', 1); }   // the old minimize button saved the watchlist as hidden: show it once
    const applyHide = () => { document.body.classList.toggle('no-watch', H.watch); document.body.classList.toggle('no-quote', H.quote); $('#btn-watch').classList.toggle('on', !H.watch); LS.set('rod.hide', H); setTimeout(() => { if (typeof PC !== 'undefined') PC.redraw(); }, 60); };
    $('#btn-watch').onclick = () => { H.watch = !H.watch; applyHide(); }; applyHide();
    WS.set(WS.cur, true); if (S.booted && WS.first()) setTimeout(() => openTab(WS.start()), 0);   // slow start: the app was ready before this file
    const lb = $('#btn-levels'); if (lb) {
      const sync = () => lb.classList.toggle('on', APC().levelsOn());
      lb.onclick = () => { const a = APC(); a.setLevels(a._st.levels, !a.levelsOn()); if (a.levelsOn() && a.onLevels) a.onLevels(); sync(); }; sync();
    }
    setInterval(() => { if (!document.hidden) { strip(); refreshLevels(); } }, Math.max(30, SETTINGS.get().sigRefresh) * 1000);
    let gmPrev = !!SETTINGS.get().gmOverlay;
    SETTINGS.onChange(() => { cache.sig = {}; strip(); const on = !!SETTINGS.get().gmOverlay; if (on !== gmPrev) { gmPrev = on; PC.setLevels(PC._st.levels, on); const b = $('#btn-levels'); if (b) b.classList.toggle('on', on); } });
    setInterval(() => WS.refresh(), 1000);
  }
  return { init, onSymbol, getSignals, getGamma, strip };
})();
window.FUTURES = FX;
function futuresInit() { FX.init(); if (/[?&]solo=/.test(location.search)) FX.onSymbol(); }   // small chart panes boot before this file is loaded: start the gamma levels now
