// HOME: the page you see after the startup screen. Pick where to go: Market, Quant, Order Flow, World, your own
// workspaces, or create a new one. Each card has a small animation. "Show on start" can be turned off.
(function () {
  if (new URLSearchParams(location.search).get('pop') === '1' || /[?&]solo=/.test(location.search)) return;
  const KEY = 'rod.home';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const A = {
    futures: `<svg viewBox="0 0 120 70">${[[10, 38, 18, 30, 1], [26, 30, 14, 40, 0], [42, 34, 24, 26, 1], [58, 22, 20, 34, 1], [74, 28, 16, 38, 0], [90, 16, 22, 30, 1], [106, 24, 18, 36, 0]].map((c, i) => `<g class="hm-cd" style="animation-delay:${i * .18}s"><line x1="${c[0]}" y1="${c[1] - 6}" x2="${c[0]}" y2="${c[1] + c[2] + 6}"/><rect x="${c[0] - 4}" y="${c[1]}" width="8" height="${c[2]}" class="${c[4] ? 'f' : ''}"/></g>`).join('')}</svg>`,
    quant: `<svg viewBox="0 0 120 70">${[0, 1, 2, 3].map(i => `<path class="hm-wv" style="animation-delay:${-i * .6}s;opacity:${1 - i * .2}" d="M0 ${24 + i * 10} C20 ${8 + i * 10},40 ${40 + i * 10},60 ${24 + i * 10} S100 ${8 + i * 10},120 ${24 + i * 10}"/>`).join('')}</svg>`,
    flow: `<svg viewBox="0 0 120 70">${[44, 70, 96, 60, 84, 52, 100, 66].map((w, i) => `<rect class="hm-br" style="animation-delay:${i * .15}s;--w:${w}" x="${60 - w / 2}" y="${4 + i * 8}" width="${w}" height="5" rx="2"/>`).join('')}</svg>`,
    world: `<svg viewBox="0 0 120 70"><circle cx="60" cy="35" r="30"/><g class="hm-gl"><ellipse cx="60" cy="35" rx="30" ry="30" style="--d:0s"/><ellipse cx="60" cy="35" rx="30" ry="30" style="--d:-1.3s"/><ellipse cx="60" cy="35" rx="30" ry="30" style="--d:-2.6s"/></g><path d="M30 35h60M36 20h48M36 50h48"/></svg>`,
    custom: `<svg viewBox="0 0 120 70"><g class="hm-ly"><path d="M60 8l40 20-40 20-40-20z"/><path d="M20 38l40 20 40-20" style="opacity:.6"/><path d="M20 48l40 20 40-20" style="opacity:.3"/></g></svg>`,
    add: `<svg viewBox="0 0 120 70"><rect x="30" y="8" width="60" height="54" rx="10" class="hm-dash"/><path d="M60 24v22M49 35h22" class="hm-pl"/></svg>`
  };
  const MAIN = [['futures', 'MARKET', 'Charts · watchlist · insights'], ['quant', 'QUANT', 'Surfaces · Monte Carlo · options'], ['flow', 'ORDER FLOW', 'Footprint · bookmap · tape'], ['world', 'WORLD', 'News · calendar · globe']];
  let el = null;
  function close(go) {
    if (!el) return; const e = el; el = null; e.classList.add('out'); document.removeEventListener('keydown', key, true);
    setTimeout(() => e.remove(), 450);
    if (go && typeof WS !== 'undefined') { try { WS.set(go); } catch (x) { } }
  }
  function key(e) {
    if (e.key === 'Escape') { close(); return; }
    const n = +e.key; if (n >= 1 && n <= 9 && el && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')) { const c = el.querySelectorAll('.hm-card')[n - 1]; if (c) c.click(); }
  }
  function open() {
    if (el) return; const cws = (typeof WS !== 'undefined' && WS.customs) ? WS.customs() : [];
    const card = (id, t, sub, anim, i, extra) => `<button class="hm-card ${extra || ''}" data-go="${id}" style="--i:${i}"><div class="hm-t">${t}</div><div class="hm-s">${sub}</div><i class="hm-k">${i + 1}</i></button>`;
    let i = 0, cards = MAIN.map(m => card(m[0], m[1], m[2], A[m[0]], i++)).join('');
    cws.forEach(c => { cards += card(c.id, esc(c.name).toUpperCase(), (c.tabs || []).length + ' tabs · yours', A.custom, i++); });
    cards += card('__new', 'CREATE YOUR OWN', 'Pick the tabs you want', A.add, i++, 'hm-new');
    el = document.createElement('div'); el.id = 'home';
    el.innerHTML = `<div class="hm-sky"></div><div class="hm-in"><div class="hm-h">ROD <b>TERMINAL</b></div><div class="hm-q">Where do you want to go?</div><div class="hm-grid">${cards}</div>
      <div class="hm-f"><label class="hm-chk"><input type="checkbox" id="hm-show" ${localStorage.getItem(KEY) === 'off' ? '' : 'checked'}><span></span>Show this page when the app starts</label><span class="hm-esc">Esc to skip</span></div></div>`;
    document.body.appendChild(el);
    el.querySelector('#hm-show').onchange = e => { try { localStorage.setItem(KEY, e.target.checked ? 'on' : 'off'); } catch (x) { } };
    el.addEventListener('click', ev => { const c = ev.target.closest('.hm-card'); if (!c) return; const g = c.dataset.go; if (g === '__new') { close(); setTimeout(() => WS.edit(null), 200); } else close(g); });
    document.addEventListener('keydown', key, true);
  }
  window.HOME = { open, close };
  // top bar button to come back to this page
  function btn() { const b = document.getElementById('topbar'); if (!b || document.getElementById('btn-home')) return; const x = document.createElement('button'); x.id = 'btn-home'; x.className = 'cbtn'; x.title = 'Home'; x.innerHTML = '<span data-ic="grid"></span>'; x.onclick = open; b.insertBefore(x, b.firstChild); if (typeof hydrateIcons === 'function') hydrateIcons(b); }
  function boot() {
    btn();
    if (localStorage.getItem(KEY) === 'off' || window.RESUME || /[?&]full=\d/.test(location.search)) return;   // RESUME: the page reloaded itself for an update
    const t0 = Date.now(); (function w() { if (document.getElementById('splash') && Date.now() - t0 < 100000) { setTimeout(w, 200); return; } setTimeout(open, 250); })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
