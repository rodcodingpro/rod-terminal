// QUICK KEYS: one key opens a page, a tab or a tool. Every key can be changed in Settings > Quick keys.
// They never fire while you type, while a window (Settings, a question) is open, or together with Ctrl / Alt.
const KEYS = (() => {
  const Q = new URLSearchParams(location.search), solo = /[?&]solo=/.test(location.search), pop = Q.get('pop') === '1';
  const $1 = s => document.querySelector(s), click = s => { const b = $1(s); if (b) b.click(); };
  const page = id => () => { if (WS.cur !== id) WS.set(id); };
  const tab = t => () => {
    const b = $1(`#tabs button[data-tab="${t}"]`); if (!b) return;
    if (WS.has(t) && WS.cur !== 'world') { b.click(); return; }                       // same page: exactly like clicking the tab (again = close)
    if (WS.cur === 'world') WS.set(WS.of(t), true); WS.showTabs(); openTab(t);
  };
  // [id, name, default key, what it does]
  const GROUPS = [
    ['Pages', [['p_market', 'Market', 'M', page('futures')], ['p_quant', 'Quant', 'A', page('quant')], ['p_flow', 'Order flow', 'F', page('flow')], ['p_world', 'World', 'W', page('world')], ['p_home', 'Start page', 'H', () => window.HOME && HOME.open()]]],
    ['Market page', [['line', 'Hide or show the line of tabs', 'Q', () => { if (WS.cur === 'futures') WS.toggleBar(); }], ['t_signals', 'Insights', 'I', tab('signals')], ['t_now', 'Right now', '', tab('now')], ['t_board', 'Market board', 'B', tab('board')], ['t_gamma', 'Gamma exposure', 'G', tab('gamma')]]],
    ['Quant page', [['t_surfx', 'Surfaces', 'S', tab('surfx')], ['t_qa', 'Quant analysis', 'D', tab('qa')], ['t_mc', 'Monte Carlo', 'C', tab('mc')], ['t_chain', 'Options', 'O', tab('chain')], ['t_port', 'Portfolio', 'P', tab('port')], ['t_vol', 'VIX / VXN', 'V', tab('vol')]]],
    ['Order flow page', [['t_fp', 'Footprint', '', tab('fp')], ['t_hm', 'Bookmap + DOM', 'K', tab('hm')]]],
    ['Chart and trading', [['trade', 'Open or close the paper trading panel', 'T', () => { PAPER.togglePanel(); [0, 60, 250].forEach(t => setTimeout(() => { const f = document.activeElement; if (f && f.tagName === 'INPUT') f.blur(); }, t)); }], ['levels', 'Levels on the chart', 'L', () => click('#btn-levels')], ['ind', 'Indicators', 'N', () => click('#btn-ind')], ['replay', 'Replay', '', () => click('#btn-replay')], ['wide', 'Wide chart', '', () => click('#btn-wide')], ['full', 'Full screen chart', '', () => click('#btn-full')]]],
    ['Second monitor', [['dup', 'Open the whole app on another monitor', '', () => { if (!FULL2) ROD_POPOUT('full'); }]]],
  ];
  const ALL = GROUPS.flatMap(g => g[1]), DEF = Object.fromEntries(ALL.map(a => [a[0], a[2]]));
  const map = () => Object.assign({}, DEF, SETTINGS.get().keys || {}), name = id => (ALL.find(a => a[0] === id) || [])[1] || id;
  // what the user pressed, as one short name. '' = not usable as a quick key
  function read(e) {
    if (/^F([1-9]|10)$/.test(e.key) && e.key !== 'F5') return e.key;
    let k = e.key; if (k.length === 1 && !/[\x21-\x7e\u00c0-\u024f]/.test(k) && /^Key[A-Z]$/.test(e.code)) k = e.code[3];   // other alphabets: use the letter printed on the key
    return k.length === 1 && k !== ' ' ? k.toUpperCase() : '';
  }
  const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(SELECT|TEXTAREA|IFRAME)$/.test(a.tagName) || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|color|range)$/.test(a.type))); };
  const busy = () => !!document.querySelector('.modal-bg,.wl-modal,.cx-bg,#home,#splash,#auth,.crop-ov,.ctx,.tvset');
  function run(k) {
    if (!k || SETTINGS.get().keysOn === false || busy()) return false;
    const m = map(), a = ALL.find(x => m[x[0]] === k); if (!a) return false;
    try { a[3](); } catch (e) { console.warn('quick key', a[0], e); } return true;
  }
  if (!pop) {
    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || typing()) return;
      const k = read(e); if (!k) return;
      if (solo) { if (window.parent !== window && !busy()) window.parent.postMessage({ rodKey: k }, location.origin); return; }   // LAYOUT: a small chart passes the key to the app
      if (run(k)) e.preventDefault();
    });
    if (!solo) window.addEventListener('message', e => { if (e.origin === location.origin && e.data && typeof e.data.rodKey === 'string') run(e.data.rodKey); });
  }
  // the key is shown when the mouse rests on a page or tab button
  function hints() {
    if (solo || pop) return; const m = map(), on = SETTINGS.get().keysOn !== false;
    const put = (s, id) => { const b = $1(s); if (b) b.title = on && m[id] ? 'Quick key: ' + m[id] : ''; };
    [['futures', 'p_market'], ['quant', 'p_quant'], ['flow', 'p_flow'], ['world', 'p_world']].forEach(([w, id]) => put(`#wsw button[data-ws="${w}"]`, id));
    { const d = $1('#btn-dup'); if (d) d.title = 'Open the whole app again on another monitor' + (on && m.dup ? ' (quick key: ' + m.dup + ')' : ''); }
    ALL.filter(a => a[0].startsWith('t_')).forEach(a => put(`#tabs button[data-tab="${a[0].slice(2)}"]`, a[0]));
  }
  // ---- Settings > Quick keys
  let stop = null;
  function render(box) {
    if (stop) stop(); const m = map(), off = SETTINGS.get().keysOn === false;
    box.innerHTML = GROUPS.map(([g, list]) => `<div class="sh2">${g}</div><div class="scard">` + list.map(a => `<div class="srow"><div class="sl">${a[1]}</div><div class="sc"><button type="button" class="qk${m[a[0]] ? '' : ' none'}" data-qk="${a[0]}" aria-label="Key for ${a[1]}: ${m[a[0]] || 'none'}">${m[a[0]].replace('&', '&amp;').replace('<', '&lt;') || 'None'}</button></div></div>`).join('') + '</div>').join('') +
      '<div class="qk-foot"><button type="button" id="qk-reset">Use the original keys</button></div>';
    box.classList.toggle('qk-off', off);
    const say = t => { const n = box.parentElement && box.parentElement.querySelector('#qk-msg'); if (n) n.textContent = t || ''; };
    box.querySelector('#qk-reset').onclick = () => { SETTINGS.set('keys', {}); render(box); say('The original keys are back.'); };
    box.querySelectorAll('[data-qk]').forEach(b => b.onclick = () => {
      if (stop) stop(); const id = b.dataset.qk, before = b.textContent; b.classList.add('wait'); b.textContent = 'Press a key'; say('Press the new key. Backspace removes it, Esc keeps the old one.');
      const end = () => { window.removeEventListener('keydown', on, true); window.removeEventListener('mousedown', out, true); b.classList.remove('wait'); b.textContent = before; stop = null; };
      const out = e => { if (e.target !== b) { end(); say(''); } };
      const save = (k, msg) => { const n = Object.assign({}, SETTINGS.get().keys || {}); const other = k && ALL.find(a => a[0] !== id && map()[a[0]] === k); if (other) n[other[0]] = ''; n[id] = k; end(); SETTINGS.set('keys', n); render(box); say(msg || (other ? `${k} now does "${name(id)}". "${other[1]}" has no key.` : `${k} now does "${name(id)}".`)); const nb = box.querySelector(`[data-qk="${id}"]`); if (nb) nb.focus(); };
      const on = e => {
        if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.key === 'Escape') { end(); say(''); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { save('', `"${name(id)}" has no key.`); return; }
        const k = e.ctrlKey || e.altKey || e.metaKey ? '' : read(e); if (!k) { say('That key cannot be used. Try a letter, a number or F1 to F10 (not F5).'); return; }
        save(k);
      };
      stop = end; window.addEventListener('keydown', on, true); window.addEventListener('mousedown', out, true);
    });
  }
  SETTINGS.onChange(hints); setTimeout(hints, 1500);
  return { render, run, map, cancel: () => stop && stop() };
})();
window.KEYS = KEYS;
