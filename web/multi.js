/* Multi-chart layout: each pane is the same chart in its own frame (solo mode).
   A layout is a row of columns, each column a stack of charts. The lines between charts can be dragged (sizes are saved),
   and people can make their own layouts: those keep their own charts, time frames, indicators and sizes. */
const MC = (() => {
  const LAY = {
    1: { n: 1, label: '1 chart', g: [[0]], d: '<rect x="2" y="2" width="30" height="22" rx="2"/>' },
    '3r': { n: 3, label: '2 + 1 big', g: [[1, 2], [0]], d: '<rect x="2" y="2" width="14" height="10" rx="2"/><rect x="2" y="14" width="14" height="10" rx="2"/><rect x="18" y="2" width="14" height="22" rx="2"/>' },
    '2h': { n: 2, label: '2 side by side', g: [[0], [1]], d: '<rect x="2" y="2" width="14" height="22" rx="2"/><rect x="18" y="2" width="14" height="22" rx="2"/>' },
    '2v': { n: 2, label: '2 stacked', g: [[0, 1]], d: '<rect x="2" y="2" width="30" height="10" rx="2"/><rect x="2" y="14" width="30" height="10" rx="2"/>' },
    '3': { n: 3, label: '1 big + 2', g: [[0], [1, 2]], c: [2, 1], d: '<rect x="2" y="2" width="18" height="22" rx="2"/><rect x="22" y="2" width="10" height="10" rx="2"/><rect x="22" y="14" width="10" height="10" rx="2"/>' },
    '4': { n: 4, label: '4 grid', g: [[0, 2], [1, 3]], d: '<rect x="2" y="2" width="14" height="10" rx="2"/><rect x="18" y="2" width="14" height="10" rx="2"/><rect x="2" y="14" width="14" height="10" rx="2"/><rect x="18" y="14" width="14" height="10" rx="2"/>' },
    '4h': { n: 4, label: '4 in a row', g: [[0], [1], [2], [3]], d: '<rect x="2" y="2" width="6.5" height="22" rx="1.5"/><rect x="10" y="2" width="6.5" height="22" rx="1.5"/><rect x="18" y="2" width="6.5" height="22" rx="1.5"/><rect x="26" y="2" width="6.5" height="22" rx="1.5"/>' },
    '4v': { n: 4, label: '4 stacked', g: [[0, 1, 2, 3]], d: '<rect x="2" y="2" width="30" height="4.5" rx="1.5"/><rect x="2" y="8" width="30" height="4.5" rx="1.5"/><rect x="2" y="14" width="30" height="4.5" rx="1.5"/><rect x="2" y="20" width="30" height="4.5" rx="1.5"/>' },
  };
  const DEF = ['NQ=F', 'ES=F', 'YM=F', 'RTY=F'], TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
  let st = Object.assign({ lay: '1', panes: [] }, LS.get('rod.mc', {}));
  const own = (k = st.lay) => (st.own || []).find(o => o.id === k);   // a layout made by the user
  if (own()) st.panes = own().panes;
  const save = () => { if (own()) own().panes = st.panes; LS.set('rod.mc', st); };
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  // sizes of a layout: c = width of each column, r = heights inside each column (only the proportions matter)
  function geo(k = st.lay) {
    const o = own(k), L = LAY[k]; if (!o && !L) return null;
    let g = L && L.g; if (o) { let i = 0; g = o.cols.map(n => Array.from({ length: n }, () => i++)); }
    const z = o || (st.sz || {})[k] || {}, ok = (a, n) => Array.isArray(a) && a.length === n && a.every(v => v > 0);
    return { g, n: g.flat().length, c: ok(z.c, g.length) ? z.c.slice() : (L && L.c || g.map(() => 1)).slice(), r: g.map((col, i) => z.r && ok(z.r[i], col.length) ? z.r[i].slice() : col.map(() => 1)) };
  }
  function keepGeo(G) { const o = own(); if (o) { o.c = G.c; o.r = G.r; } else { st.sz = st.sz || {}; st.sz[st.lay] = { c: G.c, r: G.r }; } save(); }
  // every chart has its own id, so its indicators are saved apart from the other charts (it starts with a copy of the main chart's)
  const indKey = p => 'qt.inds.' + p.id;
  const giveId = (p, from) => { if (p.id) return; p.id = newId(); const v = (from && LS.get('qt.inds.' + from, null)) || LS.get('qt.inds', null); if (v) LS.set(indKey(p), v); };
  const forget = p => { if (p && p.id) try { localStorage.removeItem(indKey(p)); } catch (e) { } };
  const url = p => `?solo=1&s=${encodeURIComponent(p.s)}&tf=${p.tf}&pid=${p.id}`;
  let act = 0;   // which pane the top buttons (INDICATORS, REPLAY, LEVELS, RESET) talk to
  const pcw = () => { if (st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on')) return PC; const f = document.querySelector(`.mc-pane[data-i="${act}"] iframe`); try { return (f && f.contentWindow && f.contentWindow.eval('typeof PC!=="undefined"?PC:null')) || PC; } catch (e) { return PC; } };
  const mark = () => { document.querySelectorAll('.mc-pane').forEach(p => p.classList.toggle('act', +p.dataset.i === act)); if (window.mcActive) window.mcActive(); };
  // the page (title, market board, insights, gamma, trade ticket) shows the chart you clicked
  let ft = 0, sw = false;   // sw: the last click moved to another chart (then the panel under the charts stays open)
  function show(p) {
    const tf = p.tf !== S.iv;
    if (tf) { S.iv = p.tf; S.period = autoPeriod(p.tf); S.range = null; renderTF(); }
    if (p.s !== S.sym) setSymbol(p.s); else if (tf) chart();
  }
  function follow() {
    clearTimeout(ft); ft = setTimeout(() => {
      if (!S.booted || st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on')) return;
      if (st.panes[act]) show(st.panes[act]);
    }, 30);
  }
  const pick = i => { if (act !== i) { act = i; mark(); } follow(); };
  function menu(btn) {
    document.querySelectorAll('.mc-menu').forEach(m => m.remove());
    const m = document.createElement('div'); m.className = 'mc-menu'; const r = btn.getBoundingClientRect(); m.style.top = r.bottom + 4 + 'px'; m.style.right = Math.max(8, innerWidth - r.right) + 'px';
    const svg = d => `<svg viewBox="0 0 34 26" fill="currentColor" fill-opacity=".35" stroke="currentColor">${d}</svg>`;
    const paint = () => { m.innerHTML = Object.entries(LAY).map(([k, v]) => `<button class="cbtn ${st.lay === k ? 'on' : ''}" data-l="${k}">${svg(v.d)}${v.label}</button>`).join('') +
      (st.own || []).map(o => `<span class="mc-own"><button class="cbtn ${st.lay === o.id ? 'on' : ''}" data-l="${o.id}">${svg(icon(o.id))}<em>${esc(o.name)}</em></button><button class="mc-del" data-del="${o.id}" title="Delete this layout" aria-label="Delete ${esc(o.name)}">x</button></span>`).join('') +
      `<button class="cbtn mc-new" data-new="1">${svg('<path d="M17 6v14M10 13h14" fill="none" stroke-width="2" stroke-linecap="round"/>')}New layout</button>`; };
    paint();
    m.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.new) { m.remove(); builder(); }
      else if (b.dataset.del) { if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Delete?'; return; } remove(b.dataset.del); paint(); }
      else { setLayout(b.dataset.l); m.remove(); } };
    document.body.appendChild(m); setTimeout(() => document.addEventListener('click', function f(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', f); } }), 0);
  }
  function icon(k) {   // small drawing of a layout, with its real proportions
    const G = geo(k), W = 30, H = 22, sc = G.c.reduce((a, v) => a + v, 0); let x = 2, out = '';
    G.g.forEach((col, i) => { const w = W * G.c[i] / sc, sr = G.r[i].reduce((a, v) => a + v, 0); let y = 2; col.forEach((_, j) => { const h = H * G.r[i][j] / sr; out += `<rect x="${(x + .8).toFixed(1)}" y="${(y + .8).toFixed(1)}" width="${Math.max(1, w - 1.6).toFixed(1)}" height="${Math.max(1, h - 1.6).toFixed(1)}" rx="1.5"/>`; y += h; }); x += w; });
    return out;
  }
  const seed = i => ({ s: DEF[i % 4], tf: S.iv });
  function setLayout(k) {
    const from = own(), to = own(k), G = geo(k); if (!G) return;
    if (to) { if (!from) st.base = st.panes; st.panes = to.panes; } else if (from) { st.panes = st.base || []; st.base = null; }
    const was = st.lay; st.lay = k;
    if (k !== '1') {
      while (st.panes.length < G.n) st.panes.push(st.panes.length ? seed(st.panes.length) : { s: S.sym, tf: S.iv });
      if (!to && was === '1') {   // from one chart to several: the asset on screen stays selected
        let i = st.panes.slice(0, G.n).findIndex(p => p.s === S.sym); if (i < 0) { i = 0; st.panes[0].s = S.sym; st.panes[0].tf = S.iv; } act = i;
      }
    }
    save(); render();
  }
  function remove(id) {
    const o = own(id); if (!o) return; if (st.lay === id) setLayout('1');
    o.panes.forEach(forget); st.own = st.own.filter(x => x !== o); save();
  }
  function render() {
    const host = document.getElementById('mc'), pc = document.getElementById('p-chart'), G = geo(), btn = document.getElementById('btn-layout');
    if (!G || st.lay === '1') { pc.classList.remove('mc-on'); host.innerHTML = ''; btn && btn.classList.remove('on'); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); return; }
    pc.classList.add('mc-on'); btn && btn.classList.add('on');
    while (st.panes.length < G.n) st.panes.push(seed(st.panes.length));
    st.panes.forEach(p => { p.s = realSym(p.s); giveId(p); }); save();
    host.innerHTML = st.panes.slice(0, G.n).map((p, i) => `<div class="mc-pane" data-i="${i}"><div class="mc-h"><input value="${esc(p.s)}" spellcheck="false" title="Type a symbol and press Enter">${TFS.map(t => `<button class="mini ${p.tf === t ? 'on' : ''}" data-tf="${t}">${t}</button>`).join('')}<button class="mini x" data-x="1" title="Close this chart">x</button></div><iframe src="${url(p)}"></iframe></div>`).join('') +
      G.g.map((col, i) => (i ? `<div class="mc-sp v" data-c="${i}" title="Drag to resize. Double-click: same size"></div>` : '') + col.slice(1).map((_, j) => `<div class="mc-sp h" data-c="${i}" data-r="${j + 1}" title="Drag to resize. Double-click: same size"></div>`).join('')).join('');
    place(G); if (act >= G.n) act = 0; mark(); follow();
  }
  function place(G) {   // only moves the boxes: the charts inside keep running
    const host = document.getElementById('mc'), pct = a => { const t = a.reduce((x, v) => x + v, 0); let s = 0; return a.map(v => { const o = [100 * s / t, 100 * v / t]; s += v; return o; }); };
    const X = pct(G.c);
    G.g.forEach((col, i) => { const Y = pct(G.r[i]), [x, w] = X[i];
      if (i) host.querySelector(`.mc-sp.v[data-c="${i}"]`).style.left = x + '%';
      col.forEach((n, j) => { const [y, h] = Y[j], s = host.querySelector(`.mc-pane[data-i="${n}"]`).style;
        s.left = `calc(${x}% + ${i ? 3 : 0}px)`; s.width = `calc(${w}% - ${(i ? 3 : 0) + (i < G.g.length - 1 ? 3 : 0)}px)`; s.top = `calc(${y}% + ${j ? 3 : 0}px)`; s.height = `calc(${h}% - ${(j ? 3 : 0) + (j < col.length - 1 ? 3 : 0)}px)`;
        if (j) { const p = host.querySelector(`.mc-sp.h[data-c="${i}"][data-r="${j}"]`).style; p.left = x + '%'; p.width = w + '%'; p.top = y + '%'; } }); });
  }
  function dragSizes(host) {
    host.addEventListener('pointerdown', e => {
      const sp = e.target.closest('.mc-sp'); if (!sp || e.button) return; e.preventDefault();
      const G = geo(), v = sp.classList.contains('v'), c = +sp.dataset.c, a = v ? G.c : G.r[c], k = v ? c : +sp.dataset.r, b = host.getBoundingClientRect(), len = v ? b.width : b.height;
      const tot = a.reduce((x, y) => x + y, 0), a0 = a[k - 1], a1 = a[k], p0 = v ? e.clientX : e.clientY, min = Math.min((v ? 170 : 110) / len * tot, (a0 + a1) / 2);
      try { sp.setPointerCapture(e.pointerId); } catch (x) { } sp.classList.add('on'); document.body.classList.add('mc-drag', v ? 'mc-dv' : 'mc-dh');
      const move = m => { const d = ((v ? m.clientX : m.clientY) - p0) / len * tot, n = Math.max(min, Math.min(a0 + a1 - min, a0 + d)); a[k - 1] = n; a[k] = a0 + a1 - n; place(G); };
      const end = () => { sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', end); sp.removeEventListener('pointercancel', end); sp.classList.remove('on'); document.body.classList.remove('mc-drag', 'mc-dv', 'mc-dh'); if (a[k] !== a1) keepGeo(G); };
      sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
    });
    host.addEventListener('dblclick', e => { const sp = e.target.closest('.mc-sp'); if (!sp) return; const G = geo(), c = +sp.dataset.c, v = sp.classList.contains('v'), a = v ? G.c : G.r[c]; a.fill(1); place(G); keepGeo(G); });
  }
  // ---------- "New layout": starts as a copy of what is on screen
  function builder() {
    if (document.querySelector('.wl-modal')) return; const MAX = 8, G = st.lay === '1' ? null : geo();
    const cell = i => { const p = st.panes[i]; return { s: p.s, tf: p.tf, from: p.id }; };
    let cols = G ? G.g.map((col, i) => ({ w: G.c[i], q: col.map((n, j) => Object.assign(cell(n), { h: G.r[i][j] })) })) : [{ w: 1, q: [{ s: S.sym, tf: S.iv, h: 1 }] }, { w: 1, q: [{ s: S.sym === 'ES=F' ? 'NQ=F' : 'ES=F', tf: S.iv, h: 1 }] }];
    const m = document.createElement('div'); m.className = 'wl-modal';
    m.innerHTML = `<div class="wl-box mc-bd" role="dialog" aria-label="New layout"><div class="wl-t">New layout</div><input id="mc-name" maxlength="18" placeholder="Name, e.g. My screen" spellcheck="false" autocomplete="off"><div class="mc-pv"></div><div class="mc-tip">Type the symbol of each chart. After you create it, drag the lines between the charts to make them bigger or smaller.</div><div class="wl-err"></div><div class="wl-b"><button class="cbtn" data-a="cancel">Cancel</button><button class="cbtn acc" data-a="ok">Create</button></div></div>`;
    document.body.appendChild(m); const q = s => m.querySelector(s), pv = q('.mc-pv'), err = q('.wl-err'), count = () => cols.reduce((a, c) => a + c.q.length, 0);
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const paint = () => { const full = count() >= MAX, last = count() <= 2;
      pv.innerHTML = cols.map((c, i) => `<div class="mc-pc" style="flex:${c.w} 1 0"><div class="mc-ps">${c.q.map((p, j) => `<div class="mc-px" style="flex:${p.h} 1 0"><input data-c="${i}" data-j="${j}" value="${esc(p.s)}" spellcheck="false" autocomplete="off" aria-label="Symbol of chart ${j + 1} in column ${i + 1}"><button data-a="del" data-c="${i}" data-j="${j}" ${last ? 'disabled' : ''} title="Remove this chart">x</button></div>`).join('')}</div><button class="mini" data-a="row" data-c="${i}" ${full ? 'disabled' : ''}>+ chart</button></div>`).join('') + `<button class="mini mc-ac" data-a="col" ${full || cols.length >= 5 ? 'disabled' : ''}>+ column</button>`; err.textContent = full ? `${MAX} charts is the maximum` : ''; };
    const close = () => m.remove();
    const ok = () => {
      const name = q('#mc-name').value.trim(); if (!name) { err.textContent = 'Type a name'; q('#mc-name').focus(); return; }
      if ((st.own || []).some(o => o.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'You already have a layout with this name'; return; }
      const cells = cols.flatMap(c => c.q), i = cells.findIndex(p => !p.s.trim()); if (i >= 0) { err.textContent = 'Every chart needs a symbol'; pv.querySelectorAll('input')[i].focus(); return; }
      const o = { id: 'u' + newId(), name, cols: cols.map(c => c.q.length), c: cols.map((c, _, all) => Math.max(c.w, all.reduce((t, x) => t + x.w, 0) * .14)), r: cols.map(c => c.q.map(p => p.h)), panes: cells.map(p => { const x = { s: realSym(p.s.trim().toUpperCase()), tf: p.tf }; giveId(x, p.from); return x; }) };
      st.own = (st.own || []).concat(o); act = 0; setLayout(o.id); close(); UI.toast(`Layout "${esc(name)}" saved. It is in the LAYOUT menu.`, 'ok');
    };
    pv.oninput = e => { const d = e.target.dataset; cols[+d.c].q[+d.j].s = e.target.value; };
    m.onclick = e => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a, c = +b.dataset.c;
      if (a === 'cancel') close(); else if (a === 'ok') ok();
      else if (a === 'row') { const l = cols[c].q; l.push({ s: DEF[count() % 4], tf: l[0].tf, h: mean(l.map(p => p.h)) }); paint(); }
      else if (a === 'col') { cols.push({ w: mean(cols.map(x => x.w)), q: [{ s: DEF[count() % 4], tf: cols[0].q[0].tf, h: 1 }] }); paint(); }
      else if (a === 'del') { cols[c].q.splice(+b.dataset.j, 1); if (!cols[c].q.length) cols.splice(c, 1); paint(); } };
    m.onmousedown = e => { if (e.target === m) close(); };
    m.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') close(); else if (e.key === 'Enter' && e.target.tagName === 'INPUT') ok(); };
    paint(); q('#mc-name').focus();
  }
  // this chart is still starting: load only this one again with the new choice (the others stay as they are)
  function reload(i) { const p = st.panes[i], f = document.querySelector(`.mc-pane[data-i="${i}"] iframe`); if (p && f) f.src = url(p); }
  function init() {
    document.getElementById('btn-layout').onclick = e => { e.stopPropagation(); menu(e.currentTarget); };
    const host = document.getElementById('mc'); dragSizes(host);
    host.addEventListener('load', e => { const f = e.target, pn = f.closest && f.closest('.mc-pane'); if (!pn || f.tagName !== 'IFRAME') return; const i = +pn.dataset.i; const go = () => { sw = act !== i; pick(i); }; try { ['mousedown'].forEach(ev => f.contentWindow.document.addEventListener(ev, go, { passive: true, capture: true })); } catch (x) { } }, true);
    window.addEventListener('blur', () => { const f = document.activeElement; const pn = f && f.closest && f.closest('.mc-pane'); if (pn && +pn.dataset.i !== act) pick(+pn.dataset.i); });
    host.addEventListener('mousedown', e => { const pn = e.target.closest('.mc-h') && e.target.closest('.mc-pane'); if (pn && !e.target.closest('[data-x]')) pick(+pn.dataset.i); });
    host.addEventListener('keydown', e => { const inp = e.target.closest('.mc-h input'); if (inp && e.key === 'Enter') { const pn = inp.closest('.mc-pane'), i = +pn.dataset.i, s = realSym(inp.value); if (!s) return; inp.value = s; st.panes[i].s = s; save(); try { pn.querySelector('iframe').contentWindow.setSymbol(s); } catch (x) { reload(i); } pick(i); } });
    host.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const pn = b.closest('.mc-pane'), i = +pn.dataset.i;
      if (b.dataset.tf) { st.panes[i].tf = b.dataset.tf; save(); pn.querySelectorAll('[data-tf]').forEach(x => x.classList.toggle('on', x === b)); try { pn.querySelector('iframe').contentWindow.setTF(b.dataset.tf); } catch (x) { reload(i); } pick(i); }
      else if (b.dataset.x) closeChart(i); });
    if (!document.body.classList.contains('solo')) render();
  }
  function closeChart(i) {
    const o = own(), n = geo().n - 1;
    if (n === 1) { const left = st.panes[i ? 0 : 1]; if (!o) st.panes.splice(i, 1).forEach(forget); act = 0; const p = { s: left.s, tf: left.tf }; setLayout('1'); show(p); return; }   // your own layout stays saved with its charts
    if (o) { const G = geo(), c = G.g.findIndex(col => col.includes(i)), j = G.g[c].indexOf(i); G.r[c].splice(j, 1); if (!--o.cols[c]) { o.cols.splice(c, 1); G.c.splice(c, 1); G.r.splice(c, 1); } o.c = G.c; o.r = G.r; }
    else st.lay = n >= 4 ? '4' : n === 3 ? '3' : '2h';
    st.panes.splice(i, 1).forEach(forget); if (act > i) act--; save(); render();
  }
  // top-bar symbol box / watchlist click: with several charts it changes ONLY the selected chart (the one with the green border)
  function onTop(s) {
    if (st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on') || window.__symSync) return false;
    const i = Math.min(act, st.panes.length - 1), pn = document.querySelector(`.mc-pane[data-i="${i}"]`); if (!pn || !st.panes[i]) return false;
    st.panes[i].s = s; save(); const inp = pn.querySelector('.mc-h input'); if (inp) inp.value = s;
    try { pn.querySelector('iframe').contentWindow.setSymbol(s); } catch (x) { reload(i); } return true;
  }
  // time frame buttons at the top: with several charts they change the selected one too
  function onTF(iv, period, range) {
    if (st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on')) return;
    const p = st.panes[act], pn = document.querySelector(`.mc-pane[data-i="${act}"]`); if (!p || !pn) return;
    p.tf = iv; save(); pn.querySelectorAll('[data-tf]').forEach(x => x.classList.toggle('on', x.dataset.tf === iv));
    try { pn.querySelector('iframe').contentWindow.setTF(iv, period, range); } catch (x) { reload(act); }
  }
  return { init, setLayout, pcw, onTop, onTF, follow, switched: () => sw };
})();
if (!new URLSearchParams(location.search).get('solo')) window.addEventListener('load', () => MC.init());
