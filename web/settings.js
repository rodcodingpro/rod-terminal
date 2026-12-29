/* Rod Terminal: UI helpers (toast, context menu, modal) + settings & themes (saved in localStorage). */
const UI = (() => {
  function toast(msg, kind = 'info', ms) {
    ms = ms || ((window.SETTINGS && SETTINGS.get().toastSecs) || 3.5) * 1000;
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'toast ' + kind; t.innerHTML = msg; box.appendChild(t);
    setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 400);
  }
  // items: {header}, {sep:true}, {label, hint, action, cls, icon}, {swatches:[..], current, pick}, {choices:[{label,value}], current, pick, label}, {color:true, current, pick}
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function menu(x, y, items) {
    closeMenu();
    const m = document.createElement('div'); m.className = 'ctx'; menuEl = m;
    for (const it of items) {
      if (!it) continue;
      if (it.header) { const h = document.createElement('div'); h.className = 'ctx-h'; h.innerHTML = it.header; m.appendChild(h); continue; }
      if (it.sep) { const s = document.createElement('div'); s.className = 'ctx-sep'; m.appendChild(s); continue; }
      if (it.swatches) {
        const r = document.createElement('div'); r.className = 'ctx-sw';
        it.swatches.forEach(c => { const b = document.createElement('i'); b.style.background = c; if (c === it.current) b.className = 'on'; b.title = c; b.onclick = () => { it.pick(c); closeMenu(); }; r.appendChild(b); });
        const ci = document.createElement('input'); ci.type = 'color'; ci.value = it.current && it.current.length === 7 ? it.current : '#f59e0b'; ci.title = 'custom colour';
        ci.oninput = () => it.pick(ci.value); r.appendChild(ci); m.appendChild(r); continue;
      }
      if (it.choices) {
        const r = document.createElement('div'); r.className = 'ctx-ch'; r.innerHTML = `<span>${it.label}</span>`;
        it.choices.forEach(o => { const b = document.createElement('button'); b.innerHTML = o.label; if (o.value === it.current) b.className = 'on'; b.onclick = () => { it.pick(o.value); closeMenu(); }; r.appendChild(b); });
        m.appendChild(r); continue;
      }
      const b = document.createElement('div'); b.className = 'ctx-i ' + (it.cls || '') + (it.disabled ? ' dis' : '');
      b.innerHTML = `<span class="ic">${it.icon || ''}</span><span>${it.label}</span><span class="hint">${it.hint || ''}</span>`;
      if (!it.disabled) b.onclick = () => { closeMenu(); it.action && it.action(); };
      m.appendChild(b);
    }
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
  }
  window.addEventListener('mousedown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  window.addEventListener('keydown', e => { if (e.key !== 'Escape') return; closeMenu();
    if ((e.target.closest && e.target.closest('.wl-modal')) || document.querySelector('.crop-ov,.spk-pop')) return;   // Esc in a small pop-up closes only that pop-up
    if (modalEl && modalEl.leave) modalEl.leave(); else closeModal(); });
  window.addEventListener('blur', closeMenu);
  let modalEl = null;
  function closeModal() { if (modalEl) { modalEl.remove(); modalEl = null; } }
  function modal(title, body, wide) {
    closeModal();
    const o = document.createElement('div'); o.className = 'modal-bg'; modalEl = o;
    o.innerHTML = `<div class="modal ${typeof wide === 'string' ? wide : wide ? 'wide' : ''}"><div class="modal-h"><img src="logo.svg" alt=""><b>${title}</b><button class="x">✕</button></div><div class="modal-b"></div></div>`;
    o.querySelector('.modal-b').appendChild(typeof body === 'string' ? Object.assign(document.createElement('div'), { innerHTML: body }) : body);
    o.querySelector('.x').onclick = closeModal; o.onmousedown = e => { if (e.target === o) closeModal(); };
    document.body.appendChild(o); return o;
  }
  // in-app replacements for the browser's prompt() / confirm() boxes (no Chrome/Google pop-ups)
  function ask(title, def = '') {
    return new Promise(res => {
      const m = document.createElement('div'); m.className = 'wl-modal';
      m.innerHTML = '<div class="wl-box"><div class="wl-t"></div><input maxlength="80" spellcheck="false" autocomplete="off"><div class="wl-b"><button class="cbtn" data-c>Cancel</button><button class="cbtn" data-ok>OK</button></div></div>';
      m.querySelector('.wl-t').textContent = String(title).replace(/:$/, ''); const inp = m.querySelector('input'); inp.value = def == null ? '' : def;
      document.body.appendChild(m); inp.focus(); inp.select();
      const end = v => { m.remove(); res(v); };
      m.querySelector('[data-ok]').onclick = () => end(inp.value); m.querySelector('[data-c]').onclick = () => end(null);
      m.addEventListener('mousedown', e => { if (e.target === m) end(null); });
      inp.onkeydown = e => { if (e.key === 'Enter') end(inp.value); else if (e.key === 'Escape') end(null); };
    });
  }
  function sure(msg, okLabel = 'Yes', noLabel = 'Cancel', focusNo = false) {
    return new Promise(res => {
      const m = document.createElement('div'); m.className = 'wl-modal';
      m.innerHTML = '<div class="wl-box"><div class="wl-msg"></div><div class="wl-b"><button class="cbtn" data-c>Cancel</button><button class="cbtn" data-ok></button></div></div>';
      m.querySelector('.wl-msg').textContent = msg; const ok = m.querySelector('[data-ok]'); ok.textContent = okLabel; const no = m.querySelector('[data-c]'); no.textContent = noLabel;
      document.body.appendChild(m); (focusNo ? no : ok).focus();
      const end = v => { m.remove(); res(v); };
      ok.onclick = () => end(true); m.querySelector('[data-c]').onclick = () => end(false);
      m.addEventListener('mousedown', e => { if (e.target === m) end(false); });
      m.onkeydown = e => { if (e.key === 'Escape') end(false); };
    });
  }
  // clean confirm card for closing a position / cancelling an order: shows the asset, what will happen, and the P&L
  function confirmX(o) {
    return new Promise(res => {
      const m = document.createElement('div'); m.className = 'cx-bg'; const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      let logo = ''; try { logo = (typeof LOGOS !== 'undefined' && LOGOS.html) ? LOGOS.html(o.sym, 44) : ''; } catch (e) { }
      m.innerHTML = `<div class="cx-card" role="dialog" aria-modal="true"><div class="cx-top">${logo}<div><div class="cx-sym">${esc(o.sym)}</div><div class="cx-sub">${esc(o.sub || '')}</div></div></div>
        <div class="cx-q">${esc(o.title)}</div>${o.detail ? `<div class="cx-det ${o.cls || ''}">${esc(o.detail)}</div>` : ''}
        <div class="cx-b"><button class="cx-keep" data-c>${esc(o.keep || 'Keep it')}</button><button class="cx-ok" data-ok>${esc(o.ok || 'Yes, close')}</button></div></div>`;
      document.body.appendChild(m); const ok = m.querySelector('[data-ok]'), keep = m.querySelector('[data-c]'); keep.focus();
      const end = v => { m.classList.add('out'); setTimeout(() => m.remove(), 140); res(v); };
      ok.onclick = () => end(true); keep.onclick = () => end(false);
      m.addEventListener('mousedown', e => { if (e.target === m) end(false); });
      m.onkeydown = e => { if (e.key === 'Escape') end(false); else if (e.key === 'Enter' && document.activeElement === ok) end(true); };
    });
  }
  return { toast, menu, closeMenu, modal, closeModal, ask, sure, confirmX };
})();


// ===================================================================== sounds (synthesized, no files needed)
const SOUND = (() => {
  let ctx = null;
  const ac = () => (ctx = ctx || new (window.AudioContext || window.webkitAudioContext)());
  function tone(freq, start, dur, type = 'sine', vol = 1, slideTo = null) {
    const c = ac(), o = c.createOscillator(), g = c.createGain(), v = (SETTINGS.get().volume / 100) * 0.18 * vol;
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + start + dur);
    g.gain.setValueAtTime(0.0001, c.currentTime + start); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), c.currentTime + start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
    o.connect(g); g.connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.02);
  }
  function noise(start, dur, vol = 1) {
    const c = ac(), b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = c.createBufferSource(), g = c.createGain(); g.gain.value = (SETTINGS.get().volume / 100) * 0.12 * vol; s.buffer = b; s.connect(g); g.connect(c.destination); s.start(c.currentTime + start);
  }
  const LIB = {
    none: () => { },
    beep: () => tone(660, 0, .15),
    click: () => tone(2400, 0, .03, 'triangle', .7),
    tick: () => tone(4200, 0, .015, 'square', .3),
    pop: () => tone(380, 0, .08, 'sine', 1, 950),
    chime: () => { tone(880, 0, .35); tone(1320, .09, .45); },
    ding: () => { tone(1568, 0, .8, 'sine', .9); tone(3136, 0, .3, 'sine', .25); },
    bell: () => { [1, 2.76, 5.4].forEach((m, k) => tone(660 * m, 0, 1.2 - k * .3, 'sine', 1 / (k + 1))); },
    coin: () => { tone(988, 0, .08, 'square', .5); tone(1319, .08, .35, 'square', .5); },
    cash: () => { noise(0, .08, .8); tone(2093, .06, .25, 'sine', .7); tone(2637, .12, .4, 'sine', .6); },
    success: () => { tone(523, 0, .12); tone(659, .1, .12); tone(784, .2, .3); },
    down: () => { tone(784, 0, .12); tone(659, .1, .12); tone(523, .2, .3); },
    alarm: () => { for (let k = 0; k < 3; k++) { tone(880, k * .3, .14, 'square', .45); tone(660, k * .3 + .15, .14, 'square', .45); } },
    laser: () => tone(1800, 0, .18, 'sawtooth', .35, 200),
    blip: () => tone(1040, 0, .06, 'square', .35),
    filled: () => { tone(1175, 0, .12, 'triangle', .8); tone(1568, .1, .14, 'triangle', .8); tone(2349, .2, .45, 'sine', .7); },
    level: () => { [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, k * .07, .16, 'square', .35)); tone(1568, .4, .5, 'square', .4); },
    power: () => { [392, 523, 659, 784, 1047, 1319, 1568].forEach((f, k) => tone(f, k * .045, .1, 'square', .3)); },
    jackpot: () => { for (let k = 0; k < 8; k++) { tone(1568 + (k % 2) * 330, k * .06, .08, 'square', .35); noise(k * .06, .03, .4); } tone(2093, .55, .7, 'sine', .8); tone(2637, .6, .7, 'sine', .6); },
    chaching: () => { noise(0, .05, .9); tone(2200, .02, .1, 'square', .4); tone(1760, .16, .55, 'sine', .9); tone(2637, .16, .55, 'sine', .7); tone(3520, .2, .4, 'sine', .35); },
    sonar: () => { tone(1100, 0, 1.1, 'sine', 1); tone(1100, .45, .9, 'sine', .25); },
    fanfare: () => { [[523, 0, .14], [523, .15, .14], [523, .3, .14], [659, .45, .3], [523, .8, .14], [659, .95, .14], [784, 1.1, .6]].forEach(([f, t, d]) => { tone(f, t, d, 'sawtooth', .35); tone(f * 2, t, d, 'square', .12); }); },
    doorbell: () => { tone(784, 0, .5, 'sine', 1); tone(659, .45, .9, 'sine', 1); },
    airport: () => { tone(1047, 0, .45, 'sine', .9); tone(784, .4, .7, 'sine', .9); },
    notify: () => { tone(1568, 0, .09, 'sine', .8); tone(2093, .1, .22, 'sine', .8); },
    openbell: () => { for (let k = 0; k < 4; k++) [1, 2.76, 5.4].forEach((m, j) => tone(880 * m, k * .28, .9 - j * .25, 'sine', .8 / (j + 1))); },
    zap: () => { tone(2400, 0, .12, 'sawtooth', .3, 120); noise(0, .1, .4); },
  };
  const NAMES = { none: 'Silent', beep: 'Beep', click: 'Click', tick: 'Tick', pop: 'Pop', chime: 'Chime', ding: 'Ding', bell: 'Bell', coin: 'Coin', cash: 'Cash register', success: 'Success', down: 'Down', alarm: 'Alarm', laser: 'Laser', blip: 'Blip', filled: 'Order filled (sound)', chaching: 'Cha-ching!', jackpot: 'Jackpot (slot machine)', level: 'Level up (game)', power: 'Power-up (game)', fanfare: 'Fanfare (trumpets)', sonar: 'Sonar ping', doorbell: 'Doorbell', airport: 'Airport ding-dong', notify: 'Notification', openbell: 'Opening bell (Wall Street)', zap: 'Zap', custom: 'My own file (choose…)' };
  function play(event) {
    const S = SETTINGS.get(); if (!S.sound) return;
    const key = 'snd_' + event, name = S[key] || 'none'; run(name, key);
  }
  // your own sound file (mp3 / wav / ogg), kept in this browser; pick it in Settings > Sounds
  function run(name, key) {
    try {
      if (name === 'custom') {
        const u = localStorage.getItem('rod.sndfile.' + key); if (!u) return LIB.filled();
        const a = new Audio(u); a.volume = Math.min(1, SETTINGS.get().volume / 100); a.play().catch(() => { }); return;
      }
      (LIB[name] || LIB.none)();
    } catch (e) { }
  }
  return { play, test: (n, key) => run(n, key), NAMES };
})();

// ===================================================================== settings (TradingView-style dialog)
const SETTINGS = (() => {
  const THEMES = {
    'Rod Pro': { bg: '#090c13', panel: '#0f1420', panel2: '#131a29', head: '#151c2b', input: '#0b1019', btn: '#172033', line: '#1b2436', line2: '#27324a', row: '#121a29', hover: '#1b2539', text: '#d8deec', dim: '#7886a2', accent: '#38bdf8', chartBg: '#0d121d', grid: '#172034' },
    'Rod Midnight': { bg: '#000000', panel: '#05070a', panel2: '#070a0e', head: '#080b10', input: '#0a0f15', btn: '#0d131b', line: '#151c25', line2: '#1f2a36', row: '#0d1218', hover: '#101822', text: '#c9d1d9', dim: '#6b7684', accent: '#f59e0b', chartBg: '#05070a', grid: '#141a22' },
    'Bloomberg': { bg: '#000000', panel: '#000000', panel2: '#050505', head: '#0b0b0b', input: '#0d0d0d', btn: '#141414', line: '#222222', line2: '#333333', row: '#121212', hover: '#1b1b1b', text: '#f5c46b', dim: '#a07a35', accent: '#ff9900', chartBg: '#000000', grid: '#1a1a1a' },
    'TradingView Dark': { bg: '#0c0e15', panel: '#131722', panel2: '#161a25', head: '#1a1e2a', input: '#1e222d', btn: '#22262f', line: '#2a2e39', line2: '#363a45', row: '#1c2030', hover: '#262b38', text: '#d1d4dc', dim: '#787b86', accent: '#2962ff', chartBg: '#131722', grid: '#1f2431' },
    'Deep Navy': { bg: '#030814', panel: '#071022', panel2: '#09152a', head: '#0c1a33', input: '#0d1b35', btn: '#102243', line: '#16284a', line2: '#1f3560', row: '#0d1a33', hover: '#132649', text: '#cfe0ff', dim: '#6f86ad', accent: '#22d3ee', chartBg: '#071022', grid: '#102041' },
    'Carbon Lime': { bg: '#0a0a0a', panel: '#111111', panel2: '#141414', head: '#181818', input: '#1a1a1a', btn: '#1f1f1f', line: '#262626', line2: '#333333', row: '#1a1a1a', hover: '#242424', text: '#e5e5e5', dim: '#8a8a8a', accent: '#f2f2f2', chartBg: '#111111', grid: '#1d1d1d' },
    'Graphite Blue': { bg: '#0b0d10', panel: '#111418', panel2: '#14181d', head: '#181c22', input: '#1a1f26', btn: '#1e242c', line: '#262d36', line2: '#323b46', row: '#181d23', hover: '#212831', text: '#dbe2ea', dim: '#7b8794', accent: '#60a5fa', chartBg: '#111418', grid: '#1c2229' },
    'Matrix': { bg: '#000000', panel: '#020703', panel2: '#030a05', head: '#041008', input: '#05120a', btn: '#07170d', line: '#0d2615', line2: '#14361f', row: '#06140b', hover: '#0a1f10', text: '#86efac', dim: '#3f8f5a', accent: '#22c55e', chartBg: '#020703', grid: '#0a1d10' },
    'Crimson': { bg: '#070304', panel: '#0d0607', panel2: '#110809', head: '#160a0c', input: '#180b0e', btn: '#1e0e11', line: '#2a1418', line2: '#3a1c22', row: '#170a0d', hover: '#221013', text: '#f1d5d9', dim: '#94636b', accent: '#f43f5e', chartBg: '#0d0607', grid: '#1d0e11' },
    'Purple Haze': { bg: '#07050d', panel: '#0d0a17', panel2: '#110d1e', head: '#151026', input: '#17122a', btn: '#1c1633', line: '#261e43', line2: '#332858', row: '#151027', hover: '#1f1838', text: '#e4dcff', dim: '#8678b3', accent: '#a855f7', chartBg: '#0d0a17', grid: '#1a1430' },
  };
  const DEF = {
    theme: 'Carbon Lime', custom: {}, fontSize: 12, tape: true,
    // symbol
    chartType: 'candles', up: '#22c55e', down: '#ef4444', borders: false, borderUp: '#22c55e', borderDown: '#ef4444', wickSame: true, wickUp: '#22c55e', wickDown: '#ef4444', precision: 'auto',
    // status line
    lgSymbol: true, lgOHLC: true, lgChange: true, lgVol: true, lgInd: true, lgIndValues: true,
    // scales & lines
    lastLabel: true, priceLine: true, countdown: true, hiLo: true, scaleText: '', scaleSize: 11, scaleLine: '', tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'; } catch (e) { return 'America/New_York'; } })(),
    // canvas
    bgType: 'solid', bg2: '#101826', hgrid: true, vgrid: true, hgridColor: '', vgridColor: '', crossColor: '#64748b', crossStyle: 'dashed', crossWidth: 1,
    watermark: 'none', wmColor: '#ffffff', wmOpacity: 6, marginTop: 8, marginBottom: 8, rightBars: 10,
    // trade
    paperStart: 100000, commFut: 2.25, commStk: 0.005, slipTicks: 1, defQty: 1, tpPts: 40, slPts: 20, showPositions: true, showOrders: true, plMode: 'usd', confirmX: true,
    // alerts & sounds
    sound: true, volume: 60, snd_fillBuy: 'coin', snd_fillSell: 'pop', snd_order: 'click', snd_cancel: 'tick', snd_profit: 'cash', snd_loss: 'down', snd_alert: 'alarm', snd_error: 'beep', snd_button: 'none', toastSecs: 4,
    // workspace
    wsDefault: 'futures', sigStrip: true, logos: true, compact: false,
    // signals + gamma
    sigLo: 30, sigHi: 70, sigAtr: 1.5, sigAcct: 50000, sigRisk: 1, sigRefresh: 120, gmOverlay: false, gmMinor: false, gmWindow: 12, gmDays: 45,
    // world page
    wRot: 1, wNews: true, wPlanes: true, wShips: true, wTerm: true, wLabels: true, wGrid: false, wTour: true, wTourSecs: 9, wRefresh: 5, wAIS: '', wMaxPlanes: 1500, wAtmo: true,
    wImpHigh: true, wImpMed: true, wImpLow: true, wImpHol: false,
    // footprint + heatmap
    fpTick: 1, fpImb: 300, fpNums: true, fpPOC: true, fpDelta: true, fpSecs: 60, hmContrast: 1, hmSecs: 300, hmDepth: 40, hmMap: 'yor', hmTrades: true,
    // drawings
    drawColor: '#f59e0b', drawWidth: 1.5, keepTool: false, hoverHighlight: true,
    // quick keys (keys = only the ones the user changed)
    keysOn: true, keys: {},
  };
  const load = () => { try { return JSON.parse(localStorage.getItem('rod.settings') || '{}'); } catch (e) { return {}; } };
  let S = Object.assign({}, DEF, load());
  const save = () => { try { localStorage.setItem('rod.settings', JSON.stringify(S)); } catch (e) { } };
  if (!S.designV2) { if (S.theme === 'Rod Midnight') S.theme = 'Rod Pro'; S.designV2 = true; save(); }   // one-time move to the new look; pick any theme again in Settings
  if (S.cUp === undefined) { S.cUp = S.up; S.cDown = S.down; save(); }   // candle body colours are now separate from the app-wide up/down colours
  if (!S.cV2) { S.up = '#22c55e'; S.down = '#ef4444'; S.cV2 = true; save(); }   // app-wide green/red back to normal (they were being changed by the candle Body colour)
  if (!S.bmV6) { S.bpLabels = false; S.bmV6 = true; save(); }
  if (!S.bmV5) { delete S.hmRow; S.bmV5 = true; save(); }
  if (!S.bmV4) { delete S.hmFloor; S.bmV4 = true; save(); }   // new sparse Bookmap look
  if (!S.bmV3) { S.hmMap = 'bookmap'; S.bmV3 = true; save(); }
  // Bookmap colours as the default map
  if (!S.bmV7) { S.hmMap = 'yor'; S.bpLabels = true; S.bmV7 = true; save(); }   // yellow / orange / red heat + numbers inside bubbles by default
  if (!S.tzV2) { try { S.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || S.tz; } catch (e) { } S.tzV2 = true; save(); }   // chart times follow this PC's own time zone (change it in Settings > Symbol)
  if (!S.sndV7) { Object.keys(S).forEach(k => { if (/^snd_/.test(k) && /^v_/.test(S[k])) S[k] = 'filled'; }); S.sndV7 = true; save(); }   // woman voices removed
  if (!S.designV3) { S.theme = 'Carbon Lime'; S.custom = {}; S.designV3 = true; save(); }   // new default look: Carbon Lime (pick another in Settings > Appearance)
  const listeners = [];
  const theme = () => Object.assign({}, THEMES[S.theme] || THEMES['Carbon Lime'], S.custom);
  function apply() {
    const t = theme(), r = document.documentElement.style;
    const map = { bg: '--bg', panel: '--panel', panel2: '--panel2', head: '--head', input: '--input', btn: '--btn', line: '--line', line2: '--line2', row: '--row', hover: '--hover', text: '--text', dim: '--dim', accent: '--amber' };
    for (const [k, v] of Object.entries(map)) r.setProperty(v, t[k]);
    r.setProperty('--accent-bg', t.accent + '22'); r.setProperty('--green', S.up); r.setProperty('--red', S.down); r.setProperty('--fs', S.fontSize + 'px');
    Object.assign(QT.C, { bg: t.chartBg, grid: S.hgrid ? (S.hgridColor || t.grid) : 'rgba(0,0,0,0)', up: S.up, down: S.down, amber: t.accent, axisBg: t.panel2, axisLine: S.scaleLine || t.line2, text: t.dim, axis: S.scaleText || t.dim });
    document.body.classList.toggle('no-tape', !S.tape); document.body.classList.toggle('no-sigbar', S.sigStrip === false); document.body.classList.toggle('compact', !!S.compact);
    listeners.forEach(f => { try { f(S); } catch (e) { } });
  }
  const set = (k, v) => { S[k] = v; save(); apply(); };

  // ----------------------------------------------------------------- dialog
  // [id, name, one line that says what the page is for], in groups
  const GROUPS = [
    ['You', [['account', 'Your account', 'Your photo, name and password.']]],
    ['Chart', [['symbol', 'Symbol', 'Chart type, candle colours and time zone.'], ['status', 'Status line', 'What you see in the top-left corner of the chart.'], ['scales', 'Scales & lines', 'Price labels and lines on the right side of the chart.'], ['canvas', 'Canvas', 'Chart background, grid, crosshair and margins.'], ['draw', 'Drawings', 'How new lines and shapes look and behave.']]],
    ['App', [['look', 'Appearance', 'Colours and text size of the whole app.'], ['workspace', 'Workspace', 'What opens first and what is shown on screen.'], ['screens', 'My screens', 'Build your own screens for each monitor, with the panels you want.'], ['keys', 'Quick keys', 'One key opens a page, a tab or a tool. Click a key to change it.'], ['sounds', 'Alerts & sounds', 'Sounds for orders and alerts, and pop-up time.']]],
    ['Trading', [['trade', 'Trading', 'Paper account costs, order defaults and what shows on the chart.'], ['signals', 'Insights & gamma', 'Volatility limits, position size and gamma levels.'], ['flow', 'Footprint & heatmap', 'How the order-flow charts are drawn.']]],
    ['More', [['world', 'World page', 'The globe, news tour, planes and ships.'], ['about', 'About', 'Data sources, backup and reset.']]],
  ];
  const SECTIONS = GROUPS.flatMap(g => g[1]);
  const tv = () => theme();
  const colorV = k => S[k] || ({ hgridColor: tv().grid, vgridColor: tv().grid, scaleText: tv().dim, scaleLine: tv().line2 }[k]) || '#ffffff';
  const col = k => `<label class="sw-in" style="--c:${colorV(k)}"><input type="color" data-k="${k}" value="${colorV(k)}"></label>`;
  const chk = (k, label) => `<label class="chk"><input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}><span>${label}</span></label>`;
  const sel = (k, opts) => `<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(S[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const num = (k, unit = '', step = 1, w = 90) => `<span class="num"><input type="number" data-k="${k}" data-num="1" step="${step}" value="${S[k]}" style="width:${w}px">${unit ? `<em>${unit}</em>` : ''}</span>`;
  const row = (label, ctrl) => `<div class="srow"><div class="sl">${label}</div><div class="sc">${ctrl}</div></div>`;
  const h = t => `<div class="sh2">${t}</div>`;
  const sndRow = (k, label) => { const cur = S['snd_' + k] || 'none';
    return row(label, `<span class="spk"><select data-k="snd_${k}" hidden>${Object.entries(SOUND.NAMES).map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` +
      `<button type="button" class="spk-b" data-pick="snd_${k}"><span>${SOUND.NAMES[cur] || cur}</span><i></i></button></span><button class="play" data-test="snd_${k}" title="Play this sound">Play</button>`); };
  function pane(id) {
    switch (id) {
      case 'account': return '<div id="acct"></div>';
      case 'symbol': return h('Chart type') + row('Type', sel('chartType', [['candles', 'Candles'], ['hollow', 'Hollow candles'], ['ha', 'Heikin Ashi'], ['bars', 'OHLC bars'], ['line', 'Line'], ['area', 'Area']])) +
        h('Candles') + row('Body', col('cUp') + col('cDown')) + row(chk('borders', 'Borders'), col('borderUp') + col('borderDown')) +
        row(chk('wickSame', 'Wick same as body'), col('wickUp') + col('wickDown')) +
        h('Data') + row('Precision', sel('precision', [['auto', 'Default'], [0, '1'], [1, '0.1'], [2, '0.01'], [3, '0.001'], [4, '0.0001']])) + row('Time zone', sel('tz', [['Pacific/Honolulu', '(UTC-10) Honolulu'], ['America/Anchorage', '(UTC-9) Anchorage'], ['America/Los_Angeles', '(UTC-8) Los Angeles'], ['America/Denver', '(UTC-7) Denver'], ['America/Chicago', '(UTC-6) Chicago (CME)'], ['America/New_York', '(UTC-5) New York'], ['America/Sao_Paulo', '(UTC-3) São Paulo'], ['UTC', 'UTC'], ['Europe/Lisbon', '(UTC+0) Lisbon'], ['Europe/London', '(UTC+0) London'], ['Europe/Paris', '(UTC+1) Paris / Madrid / Berlin'], ['Europe/Athens', '(UTC+2) Athens / Helsinki'], ['Europe/Moscow', '(UTC+3) Moscow'], ['Asia/Dubai', '(UTC+4) Dubai'], ['Asia/Kolkata', '(UTC+5:30) Mumbai'], ['Asia/Singapore', '(UTC+8) Singapore / Hong Kong'], ['Asia/Shanghai', '(UTC+8) Shanghai'], ['Asia/Tokyo', '(UTC+9) Tokyo'], ['Asia/Seoul', '(UTC+9) Seoul'], ['Australia/Sydney', '(UTC+10) Sydney'], ['Pacific/Auckland', '(UTC+12) Auckland']]));
      case 'status': return h('Legend (top-left of the chart)') + row(chk('lgSymbol', 'Symbol & timeframe'), '') + row(chk('lgOHLC', 'Open, high, low, close values'), '') + row(chk('lgChange', 'Bar change'), '') +
        row(chk('lgVol', 'Volume'), '') + h('Indicators') + row(chk('lgInd', 'Indicator titles'), '') + row(chk('lgIndValues', 'Indicator values'), '');
      case 'scales': return h('Price scale') + row(chk('lastLabel', 'Last price label'), '') + row(chk('priceLine', 'Last price line'), '') + row(chk('countdown', 'Countdown to bar close'), '') +
        row(chk('hiLo', 'High & low of the visible range'), '') + h('Scales') + row('Text', col('scaleText') + sel('scaleSize', [[10, '10'], [11, '11'], [12, '12'], [13, '13'], [14, '14']])) + row('Lines', col('scaleLine'));
      case 'canvas': return h('Chart basic styles') + row('Background', sel('bgType', [['solid', 'Solid'], ['gradient', 'Gradient']]) + col('chartBgC') + (S.bgType === 'gradient' ? col('bg2') : '')) +
        row(chk('vgrid', 'Vertical grid lines'), col('vgridColor')) + row(chk('hgrid', 'Horizontal grid lines'), col('hgridColor')) +
        row('Crosshair', col('crossColor') + sel('crossStyle', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]) + sel('crossWidth', [[1, '1px'], [2, '2px'], [3, '3px']])) +
        row('Watermark', sel('watermark', [['none', 'Hidden'], ['symbol', 'Symbol'], ['symtf', 'Symbol + timeframe']]) + col('wmColor') + num('wmOpacity', '%', 1, 64)) +
        h('Margins') + row('Top', num('marginTop', '%')) + row('Bottom', num('marginBottom', '%')) + row('Right', num('rightBars', 'bars'));
      case 'look': return h('Custom colours <button class="mini" id="set-reset-col">reset colours</button>') +
        ['bg:App background', 'panel:Panels', 'head:Headers', 'accent:Accent', 'text:Text', 'dim:Secondary text', 'line2:Borders', 'hover:Hover'].map(x => { const [k, l] = x.split(':'); return row(l, `<label class="sw-in" style="--c:${tv()[k]}"><input type="color" data-tc="${k}" value="${tv()[k]}"></label>`); }).join('') +
        h('Layout') + row('Font size', sel('fontSize', [[11, '11'], [12, '12'], [13, '13'], [14, '14']])) + row(chk('tape', 'Scrolling ticker tape'), '');
      case 'trade': return h('Paper account') + row('Account size', '<b>$100,000</b> <span class="dim">(fixed: you can only reset back to $100,000, not add money)</span>') + row('Futures commission', num('commFut', '$ / contract / side', .01)) + row('Stock commission', num('commStk', '$ / share', .001)) +
        row('Slippage (market & stop)', num('slipTicks', 'ticks')) + h('Order ticket defaults') + row('Quantity', num('defQty')) + row('Take profit', num('tpPts', 'pts')) + row('Stop loss', num('slPts', 'pts')) +
        h('On the chart') + row(chk('showPositions', 'Show positions'), sel('plMode', [['usd', 'P&L in $'], ['pts', 'P&L in points'], ['pct', 'P&L in %']])) + row(chk('showOrders', 'Show working orders'), '') + row(chk('confirmX', 'Ask me before the ✕ closes a position or cancels an order (shows the asset name)'), '') +
        `<p><button id="set-paper-reset" class="danger">Reset paper account to $100,000</button></p>`;
      case 'workspace': return h('Start-up') + row('Open on', sel('wsDefault', [['futures', 'Futures'], ['research', 'Research'], ['world', 'World']])) +
        h('Layout') + row(chk('sigStrip', 'Signal strip under the ticker tape'), '') + row(chk('logos', 'Company logos next to symbols'), '') + row(chk('compact', 'Compact tables and tiles'), '') +
        `<p class="dim">The PAPER tab and the P&amp;L badge only appear while you are in a paper trade. The order panel only opens when you click TRADE.</p>`;
      case 'signals': return h('Volatility regime') + row('LOW if percentile is at or below', num('sigLo', '%', 5)) + row('HIGH if percentile is at or above', num('sigHi', '%', 5)) +
        h('Position sizing') + row('Account size', num('sigAcct', '$', 1000, 110)) + row('Risk per trade', num('sigRisk', '% of account', .1)) + row('Stop distance', num('sigAtr', 'x ATR(14)', .25)) +
        h('Refresh') + row('Signal strip refresh', num('sigRefresh', 'seconds', 30)) +
        h('Gamma levels') + row(chk('gmOverlay', 'Show gamma levels on the chart (off by default; same as the LEVELS button)'), '') + row(chk('gmMinor', 'Also draw positive / negative gamma strikes'), '') +
        row('Strike window around price', num('gmWindow', '%', 1)) + row('Use expiries up to', num('gmDays', 'days', 5));
      case 'world': return h('Globe') + row('Globe spin speed', num('wRot', 'x (0 = stopped, 1 = slow)', .5, 90)) + row(chk('wTerm', 'Day / night shading'), '') + row(chk('wAtmo', 'Atmosphere glow'), '') +
        row(chk('wGrid', 'Latitude / longitude grid'), '') + row(chk('wLabels', 'City labels'), '') +
        h('Layers') + row(chk('wNews', 'News and calendar markers'), '') + row(chk('wPlanes', 'Live aircraft'), '') + row(chk('wShips', 'Ships'), '') + row('Max aircraft drawn', num('wMaxPlanes', '', 250, 90)) +
        h('News tour') + row(chk('wTour', 'Fly from news to news automatically'), '') + row('Seconds per stop', num('wTourSecs', 'seconds', 1)) + row('Refresh news every', num('wRefresh', 'minutes', 1)) +
        h('Impact folders shown at start') + row(chk('wImpHigh', 'Red: high impact'), '') + row(chk('wImpMed', 'Orange: medium'), '') + row(chk('wImpLow', 'Yellow: low'), '') + row(chk('wImpHol', 'Grey: holidays'), '') +
        h('Real ship data (optional)') + row('aisstream.io API key', `<input type="password" data-k="wAIS" value="${S.wAIS || ''}" placeholder="free key from aisstream.io" style="width:230px">`) +
        `<p class="dim">Without a key, ships are SIMULATED along the main shipping lanes and labelled that way. With a free aisstream.io key your browser connects to their live AIS feed. Aircraft are real (OpenSky Network).</p>`;
      case 'flow': return h('Footprint') + row('Price step', num('fpTick', 'x tick size', 1)) + row('Imbalance highlight at', num('fpImb', '% (ask vs bid diagonal)', 50, 90)) + row('Live bar length', num('fpSecs', 'seconds', 15)) +
        row(chk('fpNums', 'Show bid x ask numbers'), '') + row(chk('fpPOC', 'Mark the point of control'), '') + row(chk('fpDelta', 'Show delta under each bar'), '') +
        h('Heatmap') + row('History', num('hmSecs', 'seconds', 60)) + row('Book depth levels', num('hmDepth', 'levels each side', 5)) + row('Contrast', num('hmContrast', 'x', .1)) +
        row('Colours', sel('hmMap', [['yor', 'Yellow, orange, red (default)'], ['bookmap', 'Bookmap (blue, yellow, orange, red)'], ['inferno', 'Inferno'], ['ice', 'Ice'], ['green', 'Matrix green'], ['gray', 'Grayscale']])) + row(chk('hmTrades', 'Show executed trades as dots'), '');
      case 'sounds': return h('Sound') + row(chk('sound', 'Enable sounds'), '') + row('Volume', `<input type="range" min="0" max="100" data-k="volume" data-num="1" value="${S.volume}"><em class="vol">${S.volume}%</em>`) +
        h('Events') + sndRow('fillBuy', 'Buy order filled') + sndRow('fillSell', 'Sell order filled') + sndRow('profit', 'Position closed in profit') + sndRow('loss', 'Position closed at a loss') +
        sndRow('order', 'Order placed') + sndRow('cancel', 'Order cancelled') + sndRow('alert', 'Price alert') + sndRow('error', 'Error') + sndRow('button', 'Button clicks') +
        h('Notifications') + row('Pop-up duration', num('toastSecs', 'seconds'));
      case 'screens': return '<div id="dk-set"></div>';
      case 'keys': return row(chk('keysOn', 'Use quick keys'), '') + '<p class="dim" id="qk-msg" role="status"></p><div id="qk"></div>';
      case 'draw': return h('New drawings') + row('Default colour & width', col('drawColor') + sel('drawWidth', [[1, '1px'], [1.5, '1.5px'], [2, '2px'], [3, '3px']])) +
        row(chk('keepTool', 'Keep the drawing tool selected after drawing'), '') + row(chk('hoverHighlight', 'Highlight a drawing when the mouse is over it'), '') +
        `<p class="dim">Click a drawing to select it, drag its body to move it, drag the square handles to edit it, right-click for colour, width, style, lock, clone and delete. Delete key removes the selected drawing.</p>`;
      case 'about': return `<div class="about"><img src="logo.svg" alt=""><div><b>ROD/TERMINAL</b><br><span class="dim">Quant · options · volatility · paper trading</span><br><br>
        Data: Yahoo Finance (yfinance), Binance/Finnhub websockets, Interactive Brokers (optional).<br>Settings, drawings, watchlists and the paper account are saved on this computer.<br><br>
        <button id="set-export">Backup settings and drawings</button> <button id="set-wipe" class="danger">Reset all settings</button></div></div>`;
    }
    return '';
  }
  function open(section = 'symbol') {
    const snapshot = JSON.stringify(S);
    const wrap = document.createElement('div'); wrap.className = 'tvset';
    const tpls = () => { try { return JSON.parse(localStorage.getItem('rod.templates') || '{}'); } catch (e) { return {}; } };
    wrap.innerHTML = `<aside>${GROUPS.map(([g, list]) => `<div class="sgrp">${g}</div>` + list.map(([k, l]) => `<button data-sec="${k}">${l}</button>`).join('')).join('')}</aside><main></main>
      <footer><select id="tpl"></select><span class="spacer"></span><button id="set-cancel">Cancel</button><button id="set-ok" class="ok">OK</button></footer>`;
    const fillTpl = () => { wrap.querySelector('#tpl').innerHTML = `<option value="">Templates</option><option value="__save">Save as…</option><option value="__def">Apply defaults</option>` +
      Object.keys(tpls()).map(n => `<option value="t:${n}">${n}</option>`).join('') + (Object.keys(tpls()).length ? '<option value="__del">Delete a template…</option>' : ''); };
    const o = UI.modal('Settings', wrap, 'tv');
    o.querySelector('.x').onclick = () => cancel();
    o.onmousedown = e => { if (e.target === o) cancel(); };
    // every way out except OK comes through here; with unsaved changes it asks first
    let asking = false;
    async function cancel() {
      if (asking) return;
      if (JSON.stringify(S) !== snapshot || AUTH.accountDirty()) { asking = true; const y = await UI.sure('Leave without saving? The changes you made here will be lost.', 'Leave', 'Keep editing', true); asking = false; if (!y) return; }
      if (!wrap.isConnected) return;
      S = JSON.parse(snapshot); save(); apply(); UI.closeModal();
    }
    o.leave = cancel;
    let cur = section; AUTH.editAccount();
    function show(id) {
      const main = wrap.querySelector('main'), y = cur === id ? main.scrollTop : 0, [, name, about] = SECTIONS.find(x => x[0] === id) || ['', '', ''];
      cur = id; wrap.querySelectorAll('[data-sec]').forEach(b => b.classList.toggle('on', b.dataset.sec === id));
      main.innerHTML = `<div class="st-top"><h2>${name}</h2><p>${about}</p></div>` + pane(id);
      // every heading gets one card with its rows
      main.querySelectorAll(':scope > .sh2').forEach(hd => { const c = document.createElement('div'); c.className = 'scard'; let n = hd.nextElementSibling; while (n && !n.matches('.sh2')) { const nx = n.nextElementSibling; c.appendChild(n); n = nx; } hd.after(c); });
      wrap.querySelector('#tpl').style.visibility = id === 'account' || id === 'about' ? 'hidden' : '';   // templates do not touch the account
      bind(main); if (id === 'account') AUTH.renderAccount(main.querySelector('#acct')); if (window.KEYS) { KEYS.cancel(); if (id === 'keys') KEYS.render(main.querySelector('#qk')); } if (id === 'screens') DESKS.render(main.querySelector('#dk-set'));
      main.scrollTop = y;
    }
    function bind(main) {
      main.querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k, ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(ev, () => {
          let v = el.type === 'checkbox' ? el.checked : el.dataset.num ? parseFloat(el.value) : el.value;
          if (el.tagName === 'SELECT' && /^-?\d+(\.\d+)?$/.test(v)) v = parseFloat(v);
          if (el.dataset.num && !isFinite(v)) return;
          if (k === 'chartBgC') { S.custom.chartBg = v; save(); apply(); } else { S[k] = v; save(); apply(); }
          if (el.type === 'color') el.parentElement.style.setProperty('--c', v);
          if (k === 'volume') main.querySelector('.vol').textContent = v + '%';
          if (k === 'bgType' || k === 'wickSame' || k === 'borders' || k === 'keysOn') show(cur);
        });
      });
      const bgc = main.querySelector('[data-k="chartBgC"]'); if (bgc) { bgc.value = tv().chartBg; bgc.parentElement.style.setProperty('--c', tv().chartBg); }
      main.querySelectorAll('[data-tc]').forEach(el => el.oninput = () => { S.custom[el.dataset.tc] = el.value; el.parentElement.style.setProperty('--c', el.value); save(); apply(); });
      main.querySelectorAll('[data-theme]').forEach(el => el.onclick = () => { S.custom = {}; S.theme = el.dataset.theme; save(); apply(); show('look'); });
      main.querySelectorAll('[data-test]').forEach(b => b.onclick = () => SOUND.test(S[b.dataset.test], b.dataset.test));
      main.querySelectorAll('[data-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); SNDPICK.open(b, S, () => { }); });
      main.querySelectorAll('select[data-k^="snd_"]').forEach(el => el.addEventListener('change', () => {
        if (el.value !== 'custom') return; const k = el.dataset.k, f = document.createElement('input'); f.type = 'file'; f.accept = 'audio/*';
        f.onchange = () => { const file = f.files[0]; if (!file) { S[k] = 'filled'; save(); show(cur); return; }
          if (file.size > 1500000) { UI.toast('That file is too big (max 1.5 MB). Use a shorter sound.', 'err'); S[k] = 'filled'; save(); show(cur); return; }
          const r = new FileReader(); r.onload = () => { try { localStorage.setItem('rod.sndfile.' + k, r.result); S[k] = 'custom'; save(); SOUND.test('custom', k); UI.toast('Your sound is saved', 'ok'); } catch (e) { UI.toast('Could not save the sound', 'err'); S[k] = 'filled'; save(); } show(cur); }; r.readAsDataURL(file); };
        f.click(); }));
      const q = s => main.querySelector(s);
      if (q('#set-reset-col')) q('#set-reset-col').onclick = () => { S.custom = {}; save(); apply(); show('look'); };
      if (q('#set-paper-reset')) q('#set-paper-reset').onclick = () => { UI.sure('Reset the paper account to $100,000? Positions, orders and history are deleted.', 'Reset').then(y => { if (y) { window.PAPER && PAPER.reset(); UI.toast('Paper account reset', 'info'); } }); };
      if (q('#set-export')) q('#set-export').onclick = () => {
        const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^(rod|qt)\./.test(k)) data[k] = localStorage.getItem(k); }
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })); a.download = 'rod-terminal-backup.json'; a.click();
      };
      if (q('#set-wipe')) q('#set-wipe').onclick = () => { UI.sure('Reset all settings to defaults? (drawings, watchlists and the paper account are kept)', 'Reset').then(y => { if (y) { S = Object.assign({}, DEF); save(); apply(); show(cur); } }); };
    }
    wrap.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => show(b.dataset.sec));
    wrap.querySelector('#set-cancel').onclick = cancel;
    // OK saves everything, also name, phone and a typed password; if one of them is refused the window stays open and says why
    wrap.querySelector('#set-ok').onclick = async e => {
      const b = e.currentTarget; if (b.disabled) return; b.disabled = true;
      let ok = false; try { ok = await AUTH.saveAccount(); } finally { b.disabled = false; }
      if (!ok) { if (cur !== 'account') show('account'); AUTH.showErrors(); return; }
      save(); apply(); UI.closeModal(); UI.toast('Settings saved', 'ok', 1800); };
    fillTpl();
    wrap.querySelector('#tpl').onchange = e => {
      const v = e.target.value, all = tpls(); e.target.value = '';
      if (v === '__save') { UI.ask('Template name:').then(n => { n = (n || '').trim(); if (n) { const c = Object.assign({}, S); all[n] = c; localStorage.setItem('rod.templates', JSON.stringify(all)); fillTpl(); UI.toast(`Template "${n}" saved`, 'ok'); } }); }
      else if (v === '__def') { const keep = { paperStart: S.paperStart }; S = Object.assign({}, DEF, keep); save(); apply(); show(cur); }
      else if (v === '__del') { UI.ask('Delete which template? (' + Object.keys(all).join(', ') + ')').then(n => { if (n && all[n]) { delete all[n]; localStorage.setItem('rod.templates', JSON.stringify(all)); fillTpl(); } }); }
      else if (v.startsWith('t:')) { S = Object.assign({}, DEF, all[v.slice(2)]); save(); apply(); show(cur); UI.toast(`Template "${v.slice(2)}" applied`, 'ok'); }
    };
    show(section);
  }
  return { get: () => S, set, apply, open, onChange: f => listeners.push(f), THEMES, theme };
})();
window.UI = UI; window.SETTINGS = SETTINGS; window.SOUND = SOUND;

// smooth sound picker: grouped cards, click = choose + preview
const SNDPICK = (() => {
  const GROUPS = [['Basic', ['none', 'beep', 'click', 'tick', 'pop', 'blip']], ['Bells & chimes', ['chime', 'ding', 'bell', 'doorbell', 'airport', 'notify', 'sonar', 'openbell']], ['Money', ['coin', 'cash', 'chaching', 'jackpot', 'filled']], ['Game & alerts', ['success', 'down', 'alarm', 'laser', 'zap', 'level', 'power', 'fanfare']], ['Your own', ['custom']]];
  let el = null;
  const close = () => { if (el) { el.classList.add('out'); const e = el; setTimeout(() => e.remove(), 140); el = null; } };
  function open(btn, S) {
    if (el) { close(); return; }
    const k = btn.dataset.pick, cur = S[k] || 'none', sel = btn.parentElement.querySelector('select');
    el = document.createElement('div'); el.className = 'spk-pop';
    el.innerHTML = GROUPS.map(([g, ids]) => `<div class="spk-g"><div class="spk-h">${g}</div><div class="spk-grid">${ids.map(id => `<button type="button" class="spk-i ${id === cur ? 'on' : ''}" data-id="${id}"><span>${id === 'none' ? 'Silent' : id === 'custom' ? 'My file…' : SOUND.NAMES[id]}</span></button>`).join('')}</div></div>`).join('');
    document.body.appendChild(el);
    const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
    el.style.top = (r.bottom + h + 12 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    el.onclick = e => { const i = e.target.closest('.spk-i'); if (!i) return; const id = i.dataset.id;
      el.querySelectorAll('.spk-i').forEach(x => x.classList.toggle('on', x === i));
      if (id !== 'custom') { try { SOUND.test(id, k); } catch (_) { } }
      sel.value = id; btn.firstElementChild.textContent = id === 'none' ? 'Silent' : SOUND.NAMES[id]; sel.dispatchEvent(new Event('change', { bubbles: true }));
      if (id === 'custom' || e.detail >= 2) close(); };
    setTimeout(() => { const h2 = e => { if (el && !el.contains(e.target)) { close(); removeEventListener('mousedown', h2); } else if (!el) removeEventListener('mousedown', h2); }; addEventListener('mousedown', h2); addEventListener('keydown', function k2(e) { if (e.key === 'Escape') { close(); removeEventListener('keydown', k2); } }); }, 0);
  }
  return { open, close };
})();
// button-click sound (Settings → Alerts & sounds → Button clicks)
document.addEventListener('click', e => { if (e.target.closest('button') && SETTINGS.get().snd_button !== 'none') SOUND.play('button'); }, true);
