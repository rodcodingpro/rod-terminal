/* Multi-chart layout: each pane is the same chart in its own frame (solo mode).
   Every chart is a box [left, top, right, bottom] in % of the chart area. The lines between charts can be dragged (sizes are saved),
   and people can draw their own layouts: those keep their own charts, time frames, indicators and sizes. */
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
  // built-in layouts are columns of charts (c = widths, r = heights inside each column)
  function colBoxes(g, z) {
    const ok = (a, n) => Array.isArray(a) && a.length === n && a.every(v => v > 0), cuts = a => { const t = a.reduce((x, v) => x + v, 0); let s = 0; return [0].concat(a.map((v, i) => { s += v; return i === a.length - 1 ? 100 : R3(100 * s / t); })); };
    const X = cuts(ok(z.c, g.length) ? z.c : g.map(() => 1)), out = [];
    g.forEach((col, i) => { const Y = cuts(z.r && ok(z.r[i], col.length) ? z.r[i] : col.map(() => 1)); col.forEach((n, j) => { out[n] = [X[i], Y[j], X[i + 1], Y[j + 1]]; }); });
    return out;
  }
  const R3 = v => Math.round(v * 1000) / 1000, EPS = .02;
  const good = (B, n) => Array.isArray(B) && B.length === n && B.every(x => Array.isArray(x) && x.length === 4 && x.every(v => v >= 0 && v <= 100) && x[2] > x[0] && x[3] > x[1]);
  function boxes(k = st.lay) {
    const o = own(k), L = LAY[k]; if (!o && !L) return null;
    if (o) { if (!o.b && o.cols) { let i = 0; o.b = colBoxes(o.cols.map(n => Array.from({ length: n }, () => i++)), o); delete o.cols; delete o.c; delete o.r; } return o.b.map(x => x.slice()); }   // cols: layouts saved by the first version
    const B = (st.box || {})[k]; return good(B, L.n) ? B.map(x => x.slice()) : colBoxes(L.g, (st.sz || {})[k] || { c: L.c });
  }
  function keepBoxes(B) { const o = own(); if (o) o.b = B; else { st.box = st.box || {}; st.box[st.lay] = B; } save(); }
  const cross = (a, b) => a[0] < b[2] - EPS && b[0] < a[2] - EPS && a[1] < b[3] - EPS && b[1] < a[3] - EPS;
  const clash = B => B.some((a, i) => B.some((b, j) => j > i && cross(a, b)));
  // the lines between charts: d = 0 for a vertical line, 1 for a horizontal one; a = charts before it, b = charts after it
  function lines(B) {
    const out = [];
    [0, 1].forEach(d => { const e = 1 - d, L = [];
      B.forEach((p, i) => B.forEach((q, j) => { if (Math.abs(p[d + 2] - q[d]) > EPS || Math.min(p[e + 2], q[e + 2]) - Math.max(p[e], q[e]) <= EPS) return;
        const hit = L.filter(l => l.a.has(i) || l.b.has(j)), n = { d, at: q[d], a: new Set([i]), b: new Set([j]) }; hit.forEach(l => { l.a.forEach(x => n.a.add(x)); l.b.forEach(x => n.b.add(x)); L.splice(L.indexOf(l), 1); }); L.push(n); }));
      L.forEach(l => { const all = [...l.a, ...l.b].map(i => B[i]); l.from = Math.min(...all.map(x => x[e])); l.to = Math.max(...all.map(x => x[e + 2])); out.push(l); }); });
    return out;
  }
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
  const POPW = /[?&]pop=1/.test(location.search);   // a dragged-out page keeps the symbol it came with; only a click on a chart changes it
  function follow(click) {
    if (POPW && click !== true) return;
    clearTimeout(ft); ft = setTimeout(() => {
      if (!S.booted || st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on')) return;
      if (st.panes[act]) show(st.panes[act]);
    }, 30);
  }
  const pick = i => { if (act !== i) { act = i; mark(); } follow(true); };
  function menu(btn) {
    document.querySelectorAll('.mc-menu').forEach(m => m.remove());
    const m = document.createElement('div'); m.className = 'mc-menu'; const r = btn.getBoundingClientRect(); m.style.top = r.bottom + 4 + 'px'; m.style.right = Math.max(8, innerWidth - r.right) + 'px';
    const svg = d => `<svg viewBox="0 0 34 26" fill="currentColor" fill-opacity=".35" stroke="currentColor">${d}</svg>`;
    const paint = () => { m.innerHTML = Object.entries(LAY).map(([k, v]) => `<button class="cbtn ${st.lay === k ? 'on' : ''}" data-l="${k}">${svg(v.d)}${v.label}</button>`).join('') +
      (st.own || []).map(o => `<span class="mc-own"><button class="cbtn ${st.lay === o.id ? 'on' : ''}" data-l="${o.id}">${svg(icon(o.id))}<em>${esc(o.name)}</em></button><button class="mc-ed" data-ed="${o.id}" title="Edit this layout" aria-label="Edit ${esc(o.name)}">edit</button><button class="mc-del" data-del="${o.id}" title="Delete this layout" aria-label="Delete ${esc(o.name)}">x</button></span>`).join('') +
      `<button class="cbtn mc-new" data-new="1">${svg('<path d="M17 6v14M10 13h14" fill="none" stroke-width="2" stroke-linecap="round"/>')}New layout</button>`; };
    paint();
    m.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.new) { m.remove(); builder(); }
      else if (b.dataset.ed) { m.remove(); builder(own(b.dataset.ed)); }
      else if (b.dataset.del) { if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Delete?'; return; } remove(b.dataset.del); paint(); }
      else { setLayout(b.dataset.l); m.remove(); } };
    document.body.appendChild(m); setTimeout(() => document.addEventListener('click', function f(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', f); } }), 0);
  }
  function icon(k) {   // small drawing of a layout, with its real proportions
    return boxes(k).map(x => `<rect x="${(2 + x[0] * .3 + .7).toFixed(1)}" y="${(2 + x[1] * .22 + .7).toFixed(1)}" width="${Math.max(1, (x[2] - x[0]) * .3 - 1.4).toFixed(1)}" height="${Math.max(1, (x[3] - x[1]) * .22 - 1.4).toFixed(1)}" rx="1.5"/>`).join('');
  }
  const seed = i => ({ s: DEF[i % 4], tf: S.iv });
  function setLayout(k) {
    const from = own(), to = own(k), B = boxes(k); if (!B) return;
    if (to) { if (!from) st.base = st.panes; st.panes = to.panes; } else if (from) { st.panes = st.base || []; st.base = null; }
    const was = st.lay; st.lay = k;
    if (k !== '1') {
      while (st.panes.length < B.length) st.panes.push(st.panes.length ? seed(st.panes.length) : { s: S.sym, tf: S.iv });
      if (!to && was === '1') {   // from one chart to several: the asset on screen stays selected
        let i = st.panes.slice(0, B.length).findIndex(p => p.s === S.sym); if (i < 0) { i = 0; st.panes[0].s = S.sym; st.panes[0].tf = S.iv; } act = i;
      }
    }
    save(); render();
  }
  function remove(id) {
    const o = own(id); if (!o) return; if (st.lay === id) setLayout('1');
    o.panes.forEach(forget); st.own = st.own.filter(x => x !== o); save();
  }
  // the charts load only when this window really shows the chart page: a window on QUANT does not load (and update) three charts nobody sees
  let wait = false, ro = null;
  const shown = pc => pc.offsetWidth > 0 && pc.offsetHeight > 0;
  function later(pc) { wait = true; if (ro) return; const go = () => { if (wait && shown(pc)) { wait = false; render(); } }; ro = new ResizeObserver(go); ro.observe(pc); setInterval(go, 700); }
  // a chart that did not start after a while is loaded again (twice at most)
  function rescue(host) {
    host.querySelectorAll('.mc-pane iframe').forEach(f => { let n = 0; const look = () => { if (!f.isConnected) return; let ok = false; try { ok = f.contentWindow.eval('typeof S!=="undefined"&&!!S.booted'); } catch (e) { } if (ok || n++ >= 2) return; f.src = f.src; setTimeout(look, 20000); }; setTimeout(look, 20000); });
  }
  function render() {
    const host = document.getElementById('mc'), pc = document.getElementById('p-chart'), B = boxes(), btn = document.getElementById('btn-layout');
    if (!B || st.lay === '1') { pc.classList.remove('mc-on'); host.innerHTML = ''; btn && btn.classList.remove('on'); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); return; }
    pc.classList.add('mc-on'); btn && btn.classList.add('on');
    while (st.panes.length < B.length) st.panes.push(seed(st.panes.length));
    st.panes.forEach(p => { p.s = realSym(p.s); giveId(p); }); save();
    if (!shown(pc)) { host.innerHTML = ''; later(pc); return; } wait = false;
    host.innerHTML = st.panes.slice(0, B.length).map((p, i) => `<div class="mc-pane" data-i="${i}"><div class="mc-h"><input value="${esc(p.s)}" spellcheck="false" title="Type a symbol and press Enter">${TFS.map(t => `<button class="mini ${p.tf === t ? 'on' : ''}" data-tf="${t}">${t}</button>`).join('')}<button class="mini x" data-x="1" title="Close this chart">x</button></div><iframe src="${url(p)}"></iframe></div>`).join('');
    place(B, true); if (act >= B.length) act = 0; mark(); follow(); rescue(host);
  }
  function place(B, redo) {   // only moves the boxes: the charts inside keep running
    const host = document.getElementById('mc'), px = (v, end) => v <= EPS || v >= 100 - EPS ? 0 : end ? -3 : 3;
    B.forEach((x, i) => { const s = host.querySelector(`.mc-pane[data-i="${i}"]`).style, [l, t, r, m] = x; s.left = `calc(${l}% + ${px(l)}px)`; s.top = `calc(${t}% + ${px(t)}px)`; s.width = `calc(${r - l}% + ${px(r, 1) - px(l)}px)`; s.height = `calc(${m - t}% + ${px(m, 1) - px(t)}px)`; });
    if (!redo) return;
    host.querySelectorAll('.mc-sp').forEach(x => x.remove());
    lines(B).forEach(l => { const el = document.createElement('div'); el.className = 'mc-sp ' + (l.d ? 'h' : 'v'); el.title = 'Drag to resize. Double-click: put it in the middle'; el._l = l; put(el, l.at); host.appendChild(el); });
  }
  function put(el, at) { const l = el._l, s = el.style; if (l.d) { s.top = at + '%'; s.left = l.from + '%'; s.width = l.to - l.from + '%'; } else { s.left = at + '%'; s.top = l.from + '%'; s.height = l.to - l.from + '%'; } }
  function dragSizes(host) {
    const moved = (B0, l, at) => { const B = B0.map(x => x.slice()); l.a.forEach(i => { B[i][l.d + 2] = at; }); l.b.forEach(i => { B[i][l.d] = at; }); return B; };
    host.addEventListener('pointerdown', e => {
      const sp = e.target.closest('.mc-sp'); if (!sp || e.button) return; e.preventDefault();
      const B0 = boxes(), l = sp._l, r = host.getBoundingClientRect(), len = l.d ? r.height : r.width, p0 = l.d ? e.clientY : e.clientX, min = (l.d ? 110 : 170) / len * 100;
      const lo = Math.max(...[...l.a].map(i => Math.min(l.at, B0[i][l.d] + min))), hi = Math.min(...[...l.b].map(i => Math.max(l.at, B0[i][l.d + 2] - min))); let B = null;
      try { sp.setPointerCapture(e.pointerId); } catch (x) { } sp.classList.add('on'); document.body.classList.add('mc-drag', l.d ? 'mc-dh' : 'mc-dv');
      const move = m => { const at = R3(Math.max(lo, Math.min(hi, l.at + ((l.d ? m.clientY : m.clientX) - p0) / len * 100))), n = moved(B0, l, at); if (clash(n)) return; B = n; place(B); put(sp, at); };
      const end = () => { sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', end); sp.removeEventListener('pointercancel', end); sp.classList.remove('on'); document.body.classList.remove('mc-drag', 'mc-dv', 'mc-dh'); if (B) { keepBoxes(B); place(B, true); } };
      sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
    });
    host.addEventListener('dblclick', e => { const sp = e.target.closest('.mc-sp'); if (!sp) return; const B0 = boxes(), l = sp._l, at = R3((Math.max(...[...l.a].map(i => B0[i][l.d])) + Math.min(...[...l.b].map(i => B0[i][l.d + 2]))) / 2), B = moved(B0, l, at); if (!clash(B)) { keepBoxes(B); place(B, true); } });
  }
  // ---------- draw your own layout. o = the layout to edit; nothing = a new one, which starts as a copy of what is on screen
  function builder(o) {
    if (document.querySelector('.wl-modal')) return; const MAX = 8, GRID = 100 / 24, MIN = GRID * 3;
    const many = o || st.lay !== '1', src = o ? o.panes : st.panes, B0 = o ? boxes(o.id) : many ? boxes() : [[0, 0, 50, 100], [50, 0, 100, 100]];
    let C = B0.map((b, i) => many ? { b, s: src[i].s, tf: src[i].tf, from: src[i].id, p: o ? src[i] : null } : { b, s: i ? (S.sym === 'ES=F' ? 'NQ=F' : 'ES=F') : S.sym, tf: S.iv });
    const area = document.getElementById('p-chart').getBoundingClientRect(), ratio = Math.max(.36, Math.min(.7, area.height / area.width || .5)), W = Math.min(1040, innerWidth - 80, (innerHeight - 250) / ratio);
    const m = document.createElement('div'); m.className = 'wl-modal';
    m.innerHTML = `<div class="wl-box mc-bd" role="dialog" aria-label="${o ? 'Edit layout' : 'New layout'}" style="width:${Math.max(560, W + 38)}px"><div class="mc-hd"><div class="wl-t">${o ? 'Edit layout' : 'New layout'}</div><input id="mc-name" maxlength="18" placeholder="Name, e.g. My screen" spellcheck="false" autocomplete="off" value="${o ? esc(o.name) : ''}"><button class="cbtn" data-a="add">+ Add chart</button><button class="cbtn" data-a="empty">Start empty</button></div>
      <div class="mc-cv" style="width:${W}px;height:${W * ratio}px"></div>
      <div class="mc-tip"><b>Draw</b> on an empty space to add a chart (a click fills the space). <b>Drag</b> a chart to move it, or drop it on another one to swap them. <b>Pull</b> its edges to make it bigger or smaller.</div><div class="wl-err"></div><div class="wl-b"><button class="cbtn" data-a="cancel">Cancel</button><button class="cbtn acc" data-a="ok">${o ? 'Save' : 'Create'}</button></div></div>`;
    document.body.appendChild(m); const q = s => m.querySelector(s), cv = q('.mc-cv'), err = q('.wl-err'), close = () => m.remove(), full = () => { if (C.length < MAX) return false; err.textContent = `${MAX} charts is the maximum`; return true; };
    const css = b => `left:${b[0]}%;top:${b[1]}%;width:${b[2] - b[0]}%;height:${b[3] - b[1]}%`;
    const paint = () => { err.textContent = ''; cv.innerHTML = C.map((c, i) => `<div class="mc-bx" data-i="${i}" style="${css(c.b)}"><div class="mc-bi"><input value="${esc(c.s)}" spellcheck="false" autocomplete="off" aria-label="Symbol of chart ${i + 1}"><select aria-label="Time frame of chart ${i + 1}">${(TFS.includes(c.tf) ? TFS : [c.tf].concat(TFS)).map(t => `<option ${t === c.tf ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div><button class="mc-x" data-a="del" title="Remove this chart" aria-label="Remove chart ${i + 1}">x</button>${['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map(h => `<i data-h="${h}"></i>`).join('')}</div>`).join('') + (C.length ? '' : '<div class="mc-no">Draw your first chart here with the mouse</div>'); };
    const el = i => cv.querySelector(`.mc-bx[data-i="${i}"]`);
    const snap = (v, d, skip) => { let best = null; C.forEach((c, i) => { if (i !== skip) [c.b[d], c.b[d + 2]].forEach(x => { if (Math.abs(x - v) < 1.6 && (best == null || Math.abs(x - v) < Math.abs(best - v))) best = x; }); }); return best != null ? best : v < 1.6 ? 0 : v > 98.4 ? 100 : R3(Math.round(v / GRID) * GRID); };
    const at = e => { const r = cv.getBoundingClientRect(), f = v => Math.max(0, Math.min(100, v)); return [f((e.clientX - r.left) / r.width * 100), f((e.clientY - r.top) / r.height * 100)]; };
    const over = (P, skip) => C.findIndex((c, i) => i !== skip && P[0] > c.b[0] && P[0] < c.b[2] && P[1] > c.b[1] && P[1] < c.b[3]);
    function space(P) {   // the biggest empty box (around the point P)
      const cut = d => [...new Set([0, 100].concat(...C.map(c => [c.b[d], c.b[d + 2]])))].sort((a, b) => a - b), X = cut(0), Y = cut(1); let best = null, size = 0;
      X.forEach((l, i) => X.slice(i + 1).forEach(r => { if (r - l < MIN - EPS || (P && (P[0] < l || P[0] > r))) return; Y.forEach((t, j) => Y.slice(j + 1).forEach(u => { const a = (r - l) * (u - t); if (u - t < MIN - EPS || a <= size || (P && (P[1] < t || P[1] > u)) || C.some(c => cross(c.b, [l, t, r, u]))) return; size = a; best = [l, t, r, u]; })); }));
      return best;
    }
    const add = b => { C.push({ b, s: DEF.find(s => !C.some(c => c.s === s)) || 'NQ=F', tf: (C[0] || { tf: S.iv }).tf }); paint(); const i = el(C.length - 1).querySelector('input'); i.focus(); i.select(); };
    function addAny() {   // no empty space left: cut the biggest chart in two
      if (full()) return; const s = space(); if (s) { add(s); return; }
      const c = C.slice().sort((a, b) => (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]) - (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]))[0], w = c.b[2] - c.b[0], h = (c.b[3] - c.b[1]) * ratio, d = w >= h ? 0 : 1, mid = R3((c.b[d] + c.b[d + 2]) / 2);
      if (mid - c.b[d] < MIN - EPS) { err.textContent = 'No room for another chart. Make one smaller first.'; return; } const n = c.b.slice(); n[d] = mid; c.b[d + 2] = mid; add(n);
    }
    function pull(i, h, P, B) {   // resize: growing pushes the neighbours, shrinking leaves an empty space
      const N = B.map(x => x.slice()), me = N[i];
      [['w', 0, 0], ['e', 0, 1], ['n', 1, 0], ['s', 1, 1]].forEach(([k, d, up]) => { if (!h.includes(k)) return; const x = 1 - d, side = up ? d + 2 : d, was = me[side]; let v = snap(P[d], d, i);
        const next = N.filter((n, j) => j !== i && n[x] < me[x + 2] - EPS && n[x + 2] > me[x] + EPS && (up ? n[d] >= was - EPS : n[d + 2] <= was + EPS));
        if (up) { v = Math.max(v, me[d] + MIN); next.forEach(n => { v = Math.min(v, Math.max(was, n[d + 2] - MIN)); }); next.forEach(n => { if (v > n[d]) n[d] = v; }); }
        else { v = Math.min(v, me[d + 2] - MIN); next.forEach(n => { v = Math.max(v, Math.min(was, n[d] + MIN)); }); next.forEach(n => { if (v < n[d + 2]) n[d + 2] = v; }); }
        me[side] = v; });
      return clash(N) ? null : N;
    }
    cv.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('input,select,button')) return; e.preventDefault(); if (document.activeElement && cv.contains(document.activeElement)) document.activeElement.blur();
      const bx = e.target.closest('.mc-bx'), i = bx ? +bx.dataset.i : -1, h = e.target.dataset.h, P0 = at(e), start = C.map(c => c.b.slice()); let last = null, far = false, target = -1, ghost = null;
      if (!bx && full()) return;
      if (!bx) { ghost = document.createElement('div'); ghost.className = 'mc-gh'; cv.appendChild(ghost); }
      try { cv.setPointerCapture(e.pointerId); } catch (x) { } if (bx) bx.classList.add('on');
      const move = ev => { const P = at(ev); if (!far && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; far = true;
        if (h) { const N = pull(i, h, P, start); if (N) { last = N; N.forEach((b, j) => { el(j).style.cssText = css(b); }); } }
        else if (bx) { const b = start[i], w = b[2] - b[0], u = b[3] - b[1], pos = (d, len) => { const v = Math.max(0, Math.min(100 - len, b[d] + P[d] - P0[d])), a = snap(v, d, i), z = snap(v + len, d, i) - len; return R3(Math.max(0, Math.min(100 - len, Math.abs(z - v) < Math.abs(a - v) ? z : a))); }, l = pos(0, w), t = pos(1, u);
          last = [l, t, R3(l + w), R3(t + u)]; const hit = C.some((c, j) => j !== i && cross(c.b, last)); target = hit ? over(P, i) : -1; bx.style.cssText = css(last); bx.classList.toggle('bad', hit && target < 0); cv.querySelectorAll('.mc-bx').forEach((x, j) => x.classList.toggle('to', j === target)); if (hit) last = null; }
        else { const a = [0, 1].map(d => snap(P0[d], d)), z = [0, 1].map(d => snap(P[d], d)), b = [Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.max(a[0], z[0]), Math.max(a[1], z[1])]; const no = b[2] - b[0] < MIN - EPS || b[3] - b[1] < MIN - EPS || C.some(c => cross(c.b, b)); ghost.style.cssText = css(b); ghost.classList.toggle('bad', no); last = no ? null : b; } };
      const end = ev => { ['pointermove', 'pointerup', 'pointercancel'].forEach((t, k) => cv.removeEventListener(t, k ? end : move)); if (ghost) ghost.remove(); if (bx) bx.classList.remove('on', 'bad'); if (ev.type === 'pointercancel') { paint(); return; }
        if (h) { if (last) last.forEach((b, j) => { C[j].b = b; }); if (far) paint(); }
        else if (bx) { if (!far) return; if (target >= 0) { const b = C[target].b; C[target].b = C[i].b; C[i].b = b; } else if (last) C[i].b = last; paint(); }
        else if (last) add(last); else if (!far) { const s = space(P0); if (s) add(s); } else err.textContent = 'That box is too small or on top of another chart'; };
      cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    });
    const ok = () => {
      const name = q('#mc-name').value.trim(); if (!name) { err.textContent = 'Type a name'; q('#mc-name').focus(); return; }
      if ((st.own || []).some(x => x !== o && x.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'You already have a layout with this name'; return; }
      if (!C.length) { err.textContent = 'Add at least one chart'; return; }
      const i = C.findIndex(c => !c.s.trim()); if (i >= 0) { err.textContent = 'Every chart needs a symbol'; el(i).querySelector('input').focus(); return; }
      const panes = C.map(c => { const x = c.p || {}; x.s = realSym(c.s.trim().toUpperCase()); x.tf = c.tf; giveId(x, c.from); return x; }), b = C.map(c => c.b.slice()); let t = o;
      if (o) { o.panes.filter(x => !panes.includes(x)).forEach(forget); o.name = name; o.b = b; o.panes = panes; if (st.lay === o.id) st.panes = panes; } else { t = { id: 'u' + newId(), name, b, panes }; st.own = (st.own || []).concat(t); }
      act = 0; setLayout(t.id); close(); UI.toast(`Layout "${esc(name)}" saved. It is in the LAYOUT menu.`, 'ok');
    };
    cv.addEventListener('input', e => { const bx = e.target.closest('.mc-bx'); if (bx) C[+bx.dataset.i][e.target.tagName === 'SELECT' ? 'tf' : 's'] = e.target.value; });
    m.onclick = e => { const b = e.target.closest('button'), a = b && b.dataset.a; if (a === 'cancel') close(); else if (a === 'ok') ok(); else if (a === 'add') addAny(); else if (a === 'empty') { C = []; paint(); } else if (a === 'del') { C.splice(+b.closest('.mc-bx').dataset.i, 1); paint(); } };
    m.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') close(); else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { if (e.target.id === 'mc-name') ok(); else e.target.blur(); } };
    paint(); if (!o) q('#mc-name').focus();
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
    const o = own(), B = boxes(), n = B.length - 1;
    if (n < 1) { const p = { s: st.panes[0].s, tf: st.panes[0].tf }; setLayout('1'); show(p); return; }
    if (n === 1) { const left = st.panes[i ? 0 : 1]; if (!o) st.panes.splice(i, 1).forEach(forget); act = 0; const p = { s: left.s, tf: left.tf }; setLayout('1'); show(p); return; }   // your own layout stays saved with its charts
    if (o) { const x = B[i]; fill: for (const d of [1, 0]) for (const up of [0, 1]) {   // the neighbours take the free space
        const e = 1 - d, near = B.filter((y, j) => j !== i && Math.abs(up ? y[d] - x[d + 2] : y[d + 2] - x[d]) < EPS && y[e] > x[e] - EPS && y[e + 2] < x[e + 2] + EPS);
        if (Math.abs(near.reduce((a, y) => a + y[e + 2] - y[e], 0) - (x[e + 2] - x[e])) < .1) { near.forEach(y => { if (up) y[d] = x[d]; else y[d + 2] = x[d + 2]; }); break fill; } }
      B.splice(i, 1); o.b = B; }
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
