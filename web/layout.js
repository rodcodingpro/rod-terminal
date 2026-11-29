// Drag the gaps between the panels to make them bigger or smaller. Double-click a gap to reset it.
(() => {
  if (/[?&]solo=/.test(location.search)) return;
  const grid = document.getElementById('grid'); if (!grid) return;
  const KEY = 'rod.lay', get = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  let L = get(); const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) { } };
  const apply = () => {
    const s = grid.style;
    L.wl ? s.setProperty('--wl-w', L.wl + 'px') : s.removeProperty('--wl-w');
    L.rt ? s.setProperty('--rt-w', L.rt + 'px') : s.removeProperty('--rt-w');
    L.bt ? s.setProperty('--bt-f', L.bt) : s.removeProperty('--bt-f');
    document.body.classList.toggle('lay-bt', !!L.bt);
  };
  const mk = (cls, title) => { const d = document.createElement('div'); d.className = 'splt ' + cls; d.title = title; grid.appendChild(d); return d; };
  const hWl = mk('v', 'Drag to resize the watchlist (double-click: reset)'), hRt = mk('v', 'Drag to resize the order panel (double-click: reset)'), hBt = mk('h', 'Drag to make the chart taller or shorter (double-click: reset)');
  const vis = el => el && el.offsetParent !== null && el.getBoundingClientRect().width > 4;
  const place = () => {
    const g = grid.getBoundingClientRect(), w = document.getElementById('p-watch'), c = document.getElementById('p-chart'), r = document.getElementById('p-right'), b = document.getElementById('p-bottom');
    const box = (el, x, y, wd, ht) => { el.style.display = 'block'; el.style.left = x - g.left + 'px'; el.style.top = y - g.top + 'px'; el.style.width = wd + 'px'; el.style.height = ht + 'px'; };
    const cr = vis(c) ? c.getBoundingClientRect() : null;
    if (vis(w) && cr && cr.left > w.getBoundingClientRect().right) { const wr = w.getBoundingClientRect(); box(hWl, wr.right, wr.top, cr.left - wr.right, wr.height); } else hWl.style.display = 'none';
    if (vis(r) && cr && r.getBoundingClientRect().left > cr.right) { const rr = r.getBoundingClientRect(); box(hRt, cr.right, rr.top, rr.left - cr.right, rr.height); } else hRt.style.display = 'none';
    if (vis(b) && cr && b.getBoundingClientRect().top > cr.bottom) { const br = b.getBoundingClientRect(); box(hBt, br.left, cr.bottom, br.width, br.top - cr.bottom); } else hBt.style.display = 'none';
  };
  let raf = 0; const sched = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
  const drag = (el, fn, reset) => {
    el.addEventListener('mousedown', e => {
      e.preventDefault(); document.body.classList.add('splt-drag'); el.classList.add('on');
      const mv = ev => { fn(ev); apply(); sched(); window.dispatchEvent(new Event('resize')); };
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); document.body.classList.remove('splt-drag'); el.classList.remove('on'); save(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
    el.addEventListener('dblclick', () => { reset(); apply(); save(); sched(); window.dispatchEvent(new Event('resize')); });
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  drag(hWl, e => { const g = grid.getBoundingClientRect(); L.wl = Math.round(clamp(e.clientX - g.left - 8, 120, 900)); }, () => { delete L.wl; });
  drag(hRt, e => { const g = grid.getBoundingClientRect(); L.rt = Math.round(clamp(g.right - 8 - e.clientX, 160, 900)); }, () => { delete L.rt; });
  drag(hBt, e => { const g = grid.getBoundingClientRect(); L.bt = +clamp((g.bottom - 8 - e.clientY - 4) / (g.height - 16), .03, .97).toFixed(3); }, () => { delete L.bt; });
  apply();
  new ResizeObserver(sched).observe(grid);
  new MutationObserver(sched).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-ws', 'data-tab'] });
  const r = document.getElementById('p-right'); if (r) new MutationObserver(sched).observe(r, { attributes: true });
  setInterval(place, 800); window.addEventListener('load', () => setTimeout(place, 300)); place();
})();
