/* MY SCREENS: build your own page with any panels, any size, any place. One screen = one window on the monitor you choose.
   This file is shared by the app (Settings > My screens) and by the screen itself (desk.html + desk.js).
   Saved in rod.desks = [{ id, name, mon: 'other' | 'this', sym, panels: [{ id, k, s, tf, link, x, y, w, h }] }]; x, y, w, h are parts of G. */
const DESKS = (() => {
  const G = 240, KEY = 'rod.desks', MAXP = 30;
  // kind: [name, group, page it lives on, tab, does it follow a symbol?]
  const KINDS = {
    chart: ['Price chart', 'Charts and prices', '', '', 1], watch: ['Watchlist', 'Charts and prices', 'futures', '', 0], quote: ['Quote and order book', 'Charts and prices', 'futures', '', 1],
    signals: ['Insights', 'Market', 'futures', 'signals', 1], now: ['Right now', 'Market', 'futures', 'now', 1], board: ['Market board', 'Market', 'futures', 'board', 1], gamma: ['Gamma exposure', 'Market', 'futures', 'gamma', 1],
    surfx: ['Surfaces', 'Quant', 'quant', 'surfx', 0], chain: ['Options', 'Quant', 'quant', 'chain', 1], vol: ['VIX / VXN', 'Quant', 'quant', 'vol', 0], qa: ['Quant analysis', 'Quant', 'quant', 'qa', 1], mc: ['Monte Carlo', 'Quant', 'quant', 'mc', 1], port: ['Portfolio', 'Quant', 'quant', 'port', 0],
    fp: ['Footprint', 'Order flow', 'flow', 'fp', 0], hm: ['Bookmap + DOM', 'Order flow', 'flow', 'hm', 0],
    world: ['World: news, calendar, globe', 'News', 'world', '', 0], news: ['News list', 'News', 'research', 'news', 0],
    lab: ['Strategy lab', 'Research', 'research', 'lab', 1], sharpe: ['Sharpe / Sortino', 'Research', 'research', 'sharpe', 1], ff: ['Fama-French / CAPM', 'Research', 'research', 'ff', 1], volr: ['Volatility risk', 'Research', 'research', 'volr', 1],
    lat: ['Binomial lattice', 'Research', 'research', 'lat', 0], pay: ['Option price and payoff', 'Research', 'research', 'pay', 0], gbm: ['Brownian motion', 'Research', 'research', 'gbm', 0],
  };
  const c = (s, x, y, w, h, tf, link) => ({ k: 'chart', s, tf: tf || '1h', link: !!link, x, y, w, h }), p = (k, x, y, w, h) => ({ k, link: true, x, y, w, h });
  const TPL = [
    ['trade', 'Trading desk', 'Main chart, VIX, VXN, options, surfaces and watchlist', [c('NQ=F', 0, 0, 110, 140, '1h', 1), c('^VIX', 0, 140, 55, 100), c('^VXN', 55, 140, 55, 100), p('chain', 110, 0, 130, 125), p('surfx', 110, 125, 85, 115), p('watch', 195, 125, 45, 115)]],
    ['charts', 'Six charts', 'NQ, ES, QQQ, SPY, VIX and VXN', ['NQ=F', 'ES=F', 'QQQ', 'SPY', '^VIX', '^VXN'].map((s, i) => c(s, (i % 3) * 80, i < 3 ? 0 : 120, 80, 120))],
    ['vol', 'Volatility', 'VIX / VXN, surfaces, options and gamma', [p('vol', 0, 0, 120, 120), p('surfx', 120, 0, 120, 120), p('chain', 0, 120, 120, 120), p('gamma', 120, 120, 120, 120)]],
    ['empty', 'Empty', 'Start from zero and add what you want', []],
  ];
  const uid = () => Math.random().toString(36).slice(2, 8), esc = s => String(s).replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
  const all = () => { try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter(d => d && d.id && Array.isArray(d.panels)); } catch (e) { return []; } };
  const put = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };
  const get = id => all().find(d => d.id === id);
  const update = (id, o) => { const l = all(), d = l.find(x => x.id === id); if (!d) return false; Object.assign(d, o); return put(l); };   // a deleted screen is never written back
  const remove = id => put(all().filter(d => d.id !== id));
  function create(tpl, mon) {
    const l = all(), t = TPL.find(x => x[0] === tpl) || TPL[3]; let n = l.length + 1; while (l.some(d => d.name === 'Screen ' + n)) n++;
    const d = { id: uid(), name: 'Screen ' + n, mon: mon || 'other', sym: 'NQ=F', panels: t[3].map(x => Object.assign({ id: uid() }, x)) }; l.push(d); put(l); return d;
  }
  const isOpen = async id => { try { return (await navigator.locks.query()).held.some(l => l.name === 'rod-desk-' + id); } catch (e) { return false; } };
  // ---- open it on the monitor you chose. "other" = not the monitor of the main window
  const soon = {};
  async function open(id) {
    const d = get(id); if (!d) return;
    if (Date.now() - (soon[id] || 0) < 4000) return; if (await isOpen(id)) { UI.toast(`"${d.name}" is already open`); return; } soon[id] = Date.now();
    const here = [screen.availLeft + screen.availWidth / 2, screen.availTop + screen.availHeight / 2]; let at = null;
    if (d.mon === 'this') at = here;
    else if (/[?&](full|pop)=/.test(location.search)) { try { const m = JSON.parse(localStorage.getItem('rod.mainscr')); if (m && (m[0] !== here[0] || m[1] !== here[1])) at = m; } catch (e) { } }
    ROD_POPOUT('desk_' + id, at && at[0], at && at[1]);
  }
  async function openAll() {
    const l = all(); if (!l.length) { UI.toast('You have no screens yet. Create one in Settings, My screens.'); return; }
    for (const d of l) if (!await isOpen(d.id)) { await open(d.id); await new Promise(r => setTimeout(r, 700)); }
  }
  // ---- Settings > My screens
  function render(box) {
    const l = all(), one = window.screen.isExtended === false;
    const mini = q => `<span class="dk-mini" aria-hidden="true">${q.map(p => `<i style="left:${p.x / G * 100}%;top:${p.y / G * 100}%;width:${p.w / G * 100}%;height:${p.h / G * 100}%"></i>`).join('')}</span>`;
    box.innerHTML = (l.length ? '<div class="sh2">Your screens</div><div class="scard">' + l.map(d => `<div class="srow dk-row" data-d="${d.id}">${mini(d.panels)}<div class="sl"><input class="dk-name" maxlength="24" value="${esc(d.name)}" aria-label="Screen name" spellcheck="false"><small>${d.panels.length} panel${d.panels.length === 1 ? '' : 's'}</small></div>
        <div class="sc"><select class="dk-mon" aria-label="Monitor for ${esc(d.name)}"><option value="other"${d.mon === 'other' ? ' selected' : ''}>Other monitor</option><option value="this"${d.mon === 'this' ? ' selected' : ''}>This monitor</option></select><button type="button" class="play dk-open">Open</button><button type="button" class="play dk-del">Delete</button></div></div>`).join('') + '</div>' : '') +
      `<div class="sh2">New screen</div><div class="dk-tpls">${TPL.map(t => `<button type="button" data-tpl="${t[0]}">${mini(t[3])}<b>${t[1]}</b><small>${t[2]}</small></button>`).join('')}</div>
      <p class="dim">${one ? 'Only one monitor is connected, so screens open on this one. ' : ''}Pick a start and it opens right away. There you can add, move and resize every panel. It saves by itself.</p>`;
    box.querySelectorAll('.dk-row').forEach(r => {
      const id = r.dataset.d, nm = r.querySelector('.dk-name');
      nm.onchange = () => { const v = nm.value.trim(); if (v) update(id, { name: v }); else nm.value = get(id).name; };
      r.querySelector('.dk-mon').onchange = e => update(id, { mon: e.target.value });
      r.querySelector('.dk-open').onclick = () => open(id);
      r.querySelector('.dk-del').onclick = () => UI.sure(`Delete the screen "${get(id).name}"? Its layout is lost.`, 'Delete').then(y => { if (y) { remove(id); render(box); } });
    });
    box.querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => { const d = create(b.dataset.tpl, one ? 'this' : 'other'); render(box); open(d.id); });
  }
  if (!/desk\.html/.test(location.pathname) && !/[?&](full|pop|solo)=/.test(location.search)) {   // where the main window is, so an extra window knows which monitor is "the other one"
    const note = () => { try { localStorage.setItem('rod.mainscr', JSON.stringify([screen.availLeft + screen.availWidth / 2, screen.availTop + screen.availHeight / 2])); } catch (e) { } }; note(); setInterval(note, 10000);
  }
  return { G, KEY, MAXP, KINDS, TPL, uid, esc, all, get, update, remove, create, open, openAll, isOpen, render };
})();
window.DESKS = DESKS;
