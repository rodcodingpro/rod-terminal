/* One of MY SCREENS: a free board of panels. Every panel is a real page of the app in its own frame.
   Drag a title to move it: drop on the left / right / top / bottom of a panel to sit next to it, in the middle to swap, at the edge of the screen for a whole side.
   Drag the line between panels to resize. The panels always fill the monitor and never cover each other. */
(async () => {
  const $ = s => document.querySelector(s), { G, KINDS, MAXP, uid, esc } = DESKS, MIN = 20, ID = new URLSearchParams(location.search).get('id'), board = $('#board');
  let D = DESKS.get(ID), big = null;
  const stop = t => { board.innerHTML = `<div class="none"><div>${t}</div></div>`; };
  if (!D) { stop('This screen was deleted. You can close this window.'); return; }
  if (navigator.locks) { const free = await new Promise(ok => navigator.locks.request('rod-desk-' + ID, { ifAvailable: true }, l => { ok(!!l); return l ? new Promise(() => { }) : null; }).catch(() => ok(true))); if (!free) { stop('This screen is already open in another window.'); return; } }

  // ---------- one line to the server for all panels: the same question asked by many panels is asked once
  const run = new Set(), wait = [], gone = j => { try { return j.w.closed || j.w.document !== j.doc; } catch (e) { return true; } };
  const next = () => { for (let lv = 0; lv < 3; lv++) for (let i = 0; i < wait.length && run.size < 6; i++) { const j = wait[i]; if (j.lv !== lv) continue; const act = [...run]; if (act.filter(x => x.lv === lv).length >= [6, 3, 3][lv] || (j.slow && act.some(x => x.slow))) continue; wait.splice(i--, 1); if (gone(j)) continue; run.add(j); j.t = Date.now(); const end = () => { if (run.delete(j)) next(); }; try { j.fn().then(v => { end(); j.ok(v); }, e => { end(); j.no(e); }); } catch (e) { end(); j.no(e); } } };
  setInterval(() => { let n = 0; for (const j of [...run]) if (gone(j) || Date.now() - j.t > 100000) { run.delete(j); n++; } if (n) next(); }, 1500);
  window.__gate = { add: (w, path, fn) => new Promise((ok, no) => { wait.push({ w, doc: w.document, fn, ok, no, lv: /^bars/.test(path) ? 0 : /^quote\?/.test(path) ? 1 : 2, slow: /^exprange/.test(path) }); next(); }) };
  const memo = new Map();
  window.__share = path => {
    const m = memo.get(path), now = Date.now(); if (m && (!m.t || now - m.t < (/^quote/.test(path) ? 900 : 2500))) return m.p;
    const c = new AbortController(), to = setTimeout(() => c.abort(), 90000), e = { t: 0 };
    e.p = fetch('/api/' + path, { signal: c.signal }).then(async r => ({ ok: r.ok, status: r.status, text: await r.text() })).finally(() => { clearTimeout(to); e.t = Date.now(); });
    e.p.catch(() => memo.delete(path)); memo.set(path, e); if (memo.size > 150) for (const [k, v] of memo) if (v.t && now - v.t > 5000) memo.delete(k); return e.p;
  };

  // ---------- save
  const say = (t, ms) => { $('#say').textContent = t || ''; clearTimeout(say.t); if (t) say.t = setTimeout(() => $('#say').textContent = '', ms || 3500); };
  const save = () => { if (!DESKS.update(ID, { name: D.name, sym: D.sym, panels: D.panels })) say('Not saved: this screen was deleted in Settings.', 9000); };

  // ---------- layout: whole numbers from 0 to G
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, rect = p => ({ x: p.x, y: p.y, w: p.w, h: p.h });
  const good = l => l.every((a, i) => a.w >= MIN && a.h >= MIN && a.x >= 0 && a.y >= 0 && a.x + a.w <= G && a.y + a.h <= G && l.every((b, j) => j <= i || !hit(a, b)));
  function heal(l, h) {   // a panel left: its neighbours on one side take the empty place
    for (const [side, a, s] of [['l', 'y', 'h'], ['r', 'y', 'h'], ['t', 'x', 'w'], ['b', 'x', 'w']]) {
      const n = l.filter(p => (side === 'l' ? p.x + p.w === h.x : side === 'r' ? p.x === h.x + h.w : side === 't' ? p.y + p.h === h.y : p.y === h.y + h.h) && p[a] >= h[a] && p[a] + p[s] <= h[a] + h[s]);
      if (n.reduce((t, p) => t + p[s], 0) !== h[s]) continue;
      n.forEach(p => { if (side === 'l') p.w += h.w; else if (side === 'r') { p.x = h.x; p.w += h.w; } else if (side === 't') p.h += h.h; else { p.y = h.y; p.h += h.h; } }); return;
    }
  }
  function cut(t, p, side) {   // t gives half of its place to p
    const w = t.w >> 1, h = t.h >> 1, o = rect(t);
    if (side === 'l') { Object.assign(p, o, { w }); t.x += w; t.w -= w; } else if (side === 'r') { t.w -= w; Object.assign(p, o, { x: t.x + t.w, w }); }
    else if (side === 't') { Object.assign(p, o, { h }); t.y += h; t.h -= h; } else { t.h -= h; Object.assign(p, o, { y: t.y + t.h, h }); }
  }
  function hole(l) {   // the biggest empty place
    const H = new Int16Array(G); let best = null;
    for (let y = 0; y < G; y++) {
      for (let x = 0; x < G; x++) H[x] = l.some(p => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h) ? 0 : H[x] + 1;
      const st = []; for (let x = 0; x <= G; x++) { const h = x < G ? H[x] : 0; let s = x; while (st.length && st[st.length - 1][1] >= h) { const [x0, h0] = st.pop(); s = x0; if (h0 >= MIN && x - x0 >= MIN && (!best || h0 * (x - x0) > best.w * best.h)) best = { x: x0, y: y - h0 + 1, w: x - x0, h: h0 }; } st.push([s, h]); }
    }
    return best;
  }
  function plan(id, ux, uy) {   // where everything goes if the panel is dropped here
    const l = D.panels.map(p => ({ id: p.id, ...rect(p) })), p = l.find(q => q.id === id), o = l.filter(q => q !== p), from = rect(p), b = board.getBoundingClientRect(), ex = 14 / b.width * G, ey = 14 / b.height * G;
    const side = ux < ex ? 'l' : ux > G - ex ? 'r' : uy < ey ? 't' : uy > G - ey ? 'b' : '';
    if (side && o.length > 1) {   // a whole side of the screen
      heal(o, from); const T = G / 3, a = side === 'l' || side === 'r' ? 'x' : 'y', s = a === 'x' ? 'w' : 'h', f = v => Math.round(v * 2 / 3) + (side === 'l' || side === 't' ? T : 0);
      o.forEach(q => { const e = f(q[a] + q[s]); q[a] = f(q[a]); q[s] = e - q[a]; }); Object.assign(p, { x: 0, y: 0, w: G, h: G }, { [a]: side === 'l' || side === 't' ? 0 : G - T, [s]: T }); return good(l) ? { l, p, t: 'Whole side' } : null;
    }
    const inside = q => ux >= q.x && ux < q.x + q.w && uy >= q.y && uy < q.y + q.h; if (inside(from)) return null;
    const t = o.find(inside);
    if (!t) { const r = { x: Math.floor(ux), y: Math.floor(uy), w: 1, h: 1 }, ok = q => q.x >= 0 && q.y >= 0 && q.x + q.w <= G && q.y + q.h <= G && !o.some(z => hit(q, z)); for (let go = true; go;) { go = false; for (const d of [[-1, 0, 1, 0], [0, 0, 1, 0], [0, -1, 0, 1], [0, 0, 0, 1]]) { const q = { x: r.x + d[0], y: r.y + d[1], w: r.w + d[2], h: r.h + d[3] }; if (ok(q)) { Object.assign(r, q); go = true; } } } Object.assign(p, r); return good(l) ? { l, p, t: 'Here' } : null; }
    const rx = (ux - t.x) / t.w, ry = (uy - t.y) / t.h, m = Math.min(rx, 1 - rx, ry, 1 - ry);
    if (m > .28) { const r = rect(t); Object.assign(t, from); Object.assign(p, r); return { l, p, t: 'Swap' }; }
    const sd = m === rx ? 'l' : m === 1 - rx ? 'r' : m === ry ? 't' : 'b'; heal(o, from); cut(t, p, sd); return good(l) ? { l, p, t: { l: 'Left', r: 'Right', t: 'Top', b: 'Bottom' }[sd] } : null;
  }
  const take = l => { l.forEach(q => Object.assign(D.panels.find(p => p.id === q.id), rect(q))); paint(); save(); };
  function even() {
    const n = D.panels.length; if (!n) return; const b = board.getBoundingClientRect(), rows = Math.max(1, Math.round(Math.sqrt(n * b.height * 1.5 / b.width)));
    const l = [...D.panels].sort((a, c) => a.y - c.y || a.x - c.x); let i = 0;
    for (let r = 0; r < rows; r++) { const k = Math.floor((r + 1) * n / rows) - Math.floor(r * n / rows), y = Math.round(r * G / rows), y2 = Math.round((r + 1) * G / rows); for (let q = 0; q < k; q++) { const x = Math.round(q * G / k); Object.assign(l[i++], { x, y, w: Math.round((q + 1) * G / k) - x, h: y2 - y }); } }
    paint(); save();
  }

  // ---------- panels
  const el = id => board.querySelector(`.pn[data-id="${id}"]`), win = p => { const e = el(p.id), f = e && e.querySelector('iframe'); return f && f.contentWindow; }, api = p => { try { return win(p).ROD_PANEL || null; } catch (e) { return null; } };
  const symOf = p => p.link ? D.sym : p.s || D.sym;
  const url = p => { const s = encodeURIComponent(symOf(p)); return p.k === 'chart' ? `/?solo=1&panel=1&s=${s}&tf=${p.tf || '1h'}&pid=d${p.id}` : `/?pop=1&panel=1&ws=${KINDS[p.k][2]}&kind=${p.k}&s=${s}` + (KINDS[p.k][3] ? '&tab=' + KINDS[p.k][3] : ''); };
  const queue = []; let busy = 0;   // three panels load at a time, so the first ones are ready fast
  function pump() { while (busy < 3 && queue.length) { const p = queue.shift(), e = el(p.id); if (!e) continue; busy++; const f = e.querySelector('iframe'); let n = 0; const t0 = Date.now(), look = setInterval(() => { const a = api(p), done = a && a.ready(); if (!done && e.isConnected && Date.now() - t0 < 25000) return; clearInterval(look); if (done || n) { const w = e.querySelector('.wait'); if (w) w.remove(); } if (done) a.sym(symOf(p)); else { const w = e.querySelector('.wait'); if (w) w.textContent = 'Slow to load…'; setTimeout(() => w && w.remove(), 4000); } busy--; pump(); }, 200); f.src = url(p); } }
  const LINK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.500 1.500M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.500-1.500"/></svg>';
  function build(p) {
    const K = KINDS[p.k], c = p.k === 'chart', e = document.createElement('section'); e.className = 'pn'; e.dataset.id = p.id; e.setAttribute('aria-label', K[0]);
    e.innerHTML = `<div class="in"><div class="hd" title="Drag to move. Double-click for full size">${c ? '' : `<b>${K[0]}</b>`}${K[4] ? `<input class="sy" spellcheck="false" autocomplete="off" aria-label="Symbol" title="Type a symbol and press Enter"><button type="button" class="lk" aria-label="Follow the symbol at the top">${LINK}</button>` : ''}${c ? `<select class="tf" aria-label="Time frame">${['1m', '5m', '15m', '1h', '4h', '1d', '1wk'].map(t => `<option${t === (p.tf || '1h') ? ' selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="ind" title="Indicators">Indicators</button><button type="button" class="lev" title="Gamma levels">Levels</button>` : ''}<span class="grow"></span><button type="button" class="z" data-z="-1" title="Smaller text" aria-label="Smaller text">−</button><button type="button" class="z" data-z="1" title="Bigger text" aria-label="Bigger text">+</button><button type="button" class="mx" title="Full size (double-click the title)" aria-label="Full size">⤢</button><button type="button" class="x" title="Remove this panel" aria-label="Remove ${K[0]}">✕</button></div><div class="fr"><iframe title="${K[0]}"></iframe></div><div class="wait">Loading…</div></div>${['l', 'r', 't', 'b'].map(s => `<div class="ed ${s}" data-e="${s}" title="Drag to resize"></div>`).join('')}`;
    board.appendChild(e); const q = s => e.querySelector(s), me = () => D.panels.find(x => x.id === p.id);
    if (K[4]) { const i = q('.sy'); i.onkeydown = v => { if (v.key === 'Enter') { const s = fix(i.value); if (s) { const m = me(); m.link = false; m.s = s; send(m); save(); } i.blur(); } else if (v.key === 'Escape') i.blur(); }; i.onblur = () => heads(); i.onfocus = () => i.select();
      q('.lk').onclick = () => { const m = me(); if (m.link) { m.s = D.sym; m.link = false; } else { m.link = true; send(m); } save(); heads(); say(m.link ? 'This panel follows the symbol at the top' : 'This panel keeps its own symbol'); }; }
    if (c) { q('.tf').onchange = v => { const m = me(); m.tf = v.target.value; const a = api(m); if (a) a.tf(m.tf); save(); }; q('.ind').onclick = () => { const a = api(me()); if (a) a.ind(); }; q('.lev').onclick = () => { const a = api(me()); if (a) a.lev(); }; }
    new ResizeObserver(() => fit(p.id)).observe(q('.fr')); e.querySelectorAll('.z').forEach(b => b.onclick = () => { const m = me(); m.z = Math.max(.5, Math.min(2, +((m.z || 1) * (b.dataset.z > 0 ? 1.12 : 1 / 1.12)).toFixed(3))); if (Math.abs(m.z - 1) < .04) delete m.z; fit(p.id); save(); });
    q('.mx').onclick = () => full(p.id); q('.hd').ondblclick = v => { if (!v.target.closest('button,input,select')) full(p.id); };
    q('.x').onclick = () => { const m = me(); D.panels = D.panels.filter(x => x !== m); heal(D.panels, m); if (big === p.id) big = null; e.remove(); try { localStorage.removeItem('qt.inds.d' + p.id); } catch (z) { } paint(); save(); };
    q('.hd').addEventListener('pointerdown', v => { if (v.button === 0 && !v.target.closest('button,input,select')) move(v, p.id); });
    e.querySelectorAll('.ed').forEach(d => d.addEventListener('pointerdown', v => { if (v.button === 0) size(v, p.id, d); }));
    queue.push(p); pump();
  }
  // big pages are made for a whole window: in a small panel they get smaller, so everything still fits
  const WIDE = { chart: 420, watch: 300, quote: 300, news: 700 };
  function fit(id) { const e = el(id), p = D.panels.find(q => q.id === id); if (!e || !p) return; const b = e.querySelector('.fr'), w = b.clientWidth, h = b.clientHeight; if (!w || !h) return; const z = Math.max(.35, Math.min(1, Math.max(.6, w / (WIDE[p.k] || 1150))) * (p.z || 1)), s = e.querySelector('iframe').style; s.width = Math.round(w / z) + 'px'; s.height = Math.round(h / z) + 'px'; s.transform = z === 1 ? '' : `scale(${z})`; e.classList.toggle('thin', w < 330); e.classList.toggle('slim', w < 300); }
  const full = id => { big = big === id ? null : id; paint(); };
  function heads() { D.panels.forEach(p => { const e = el(p.id); if (!e) return; const i = e.querySelector('.sy'), l = e.querySelector('.lk'); if (i && document.activeElement !== i) i.value = symOf(p); if (l) { l.classList.toggle('on', !!p.link); l.setAttribute('aria-pressed', !!p.link); l.title = p.link ? 'Follows the symbol at the top. Click to keep its own symbol' : 'Keeps its own symbol. Click to follow the symbol at the top'; } }); if (document.activeElement !== $('#sym')) $('#sym').value = D.sym; }
  function paint() {
    D.panels.forEach(p => { let e = el(p.id); if (!e) { build(p); e = el(p.id); } const s = e.style; s.left = p.x / G * 100 + '%'; s.top = p.y / G * 100 + '%'; s.width = p.w / G * 100 + '%'; s.height = p.h / G * 100 + '%'; e.classList.toggle('big', big === p.id); });
    const n = board.querySelector('.none'); if (D.panels.length) { if (n) n.remove(); } else if (!n) { const v = document.createElement('div'); v.className = 'none'; v.innerHTML = '<div>This screen is empty.</div><button type="button" class="main">+ Add panel</button>'; v.querySelector('button').onclick = dialog; board.appendChild(v); }
    heads();
  }

  // ---------- symbols
  const ALIAS = { VIX: '^VIX', VXN: '^VXN', NDX: '^NDX', SPX: '^GSPC', DJI: '^DJI', RUT: '^RUT', NQ: 'NQ=F', MNQ: 'MNQ=F', ES: 'ES=F', MES: 'MES=F', YM: 'YM=F', RTY: 'RTY=F', BTC: 'BTC-USD', ETH: 'ETH-USD' };
  const fix = s => { s = String(s || '').toUpperCase().trim().slice(0, 20); for (const p of D.panels) { const a = api(p); if (a) { const r = a.real(s); if (r !== s) return r; break; } } return ALIAS[s] || s; };
  const send = p => { const a = api(p); if (a && a.ready()) a.sym(symOf(p)); };
  function all(s, but) { D.sym = s; D.panels.forEach(p => { if (p !== but && (p.k === 'watch' || (p.link && KINDS[p.k][4]))) send(p); }); heads(); save(); }
  $('#sym').onkeydown = e => { if (e.key === 'Enter') { const s = fix(e.target.value); if (s) all(s); e.target.blur(); } else if (e.key === 'Escape') e.target.blur(); }; $('#sym').onblur = heads; $('#sym').onfocus = e => e.target.select();
  let last = Date.now(); ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(k => addEventListener(k, () => { last = Date.now(); }, { passive: true, capture: true }));
  addEventListener('message', e => {
    if (e.origin !== location.origin) return; if (e.data === 'rod-busy') { last = Date.now(); return; }
    const s = e.data && e.data.rodSym; if (typeof s !== 'string') return; const p = D.panels.find(x => win(x) === e.source); if (!p) return;   // you picked a symbol inside a panel
    if (p.k === 'watch' || (p.link && KINDS[p.k][4])) all(s, p); else { p.s = s; save(); heads(); }
  });

  // ---------- drag a title
  function drag(e, cls, mv, up) {
    const t = e.currentTarget; try { t.setPointerCapture(e.pointerId); } catch (x) { } const on = () => document.body.classList.add('drag', ...cls); if (cls.length === 0) on();
    const m = v => mv(v, on), end = v => { t.removeEventListener('pointermove', m); t.removeEventListener('pointerup', end); t.removeEventListener('pointercancel', end); removeEventListener('keydown', esc1, true); document.body.classList.remove('drag', 'move'); up(v && v.type === 'pointerup'); }, esc1 = v => { if (v.key === 'Escape') { v.stopPropagation(); end(null); } };
    t.addEventListener('pointermove', m); t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end); addEventListener('keydown', esc1, true);
  }
  function move(e, id) {
    if (big) return; const x0 = e.clientX, y0 = e.clientY; let g = null, res = null;
    drag(e, ['move'], (v, on) => {
      if (!g) { if (Math.hypot(v.clientX - x0, v.clientY - y0) < 6) return; on(); el(id).classList.add('held'); g = document.createElement('div'); g.id = 'ghost'; g.hidden = true; board.appendChild(g); }
      const b = board.getBoundingClientRect(), c = q => Math.max(0, Math.min(G - .01, q)); res = plan(id, c((v.clientX - b.left) / b.width * G), c((v.clientY - b.top) / b.height * G)); g.style.display = res ? 'flex' : 'none';
      if (res) { const p = res.p; g.textContent = res.t; g.style.left = p.x / G * 100 + '%'; g.style.top = p.y / G * 100 + '%'; g.style.width = p.w / G * 100 + '%'; g.style.height = p.h / G * 100 + '%'; }
    }, ok => { if (g) g.remove(); const h = el(id); if (h) h.classList.remove('held'); if (ok && res) take(res.l); });
  }
  // ---------- drag a line: every panel that touches it on both sides moves with it
  function size(e, id, d) {
    e.preventDefault(); const p = D.panels.find(q => q.id === id), sd = d.dataset.e, X = sd === 'l' || sd === 'r', a = X ? 'x' : 'y', s = X ? 'w' : 'h', o = X ? 'y' : 'x', z = X ? 'h' : 'w', E = sd === 'l' || sd === 't' ? p[a] : p[a] + p[s];
    if (E <= 0 || E >= G) return;
    const set = new Map([[p, sd === 'r' || sd === 'b' ? 1 : 2]]); for (let go = true; go;) { go = false; for (const q of D.panels) { if (set.has(q)) continue; const k = q[a] + q[s] === E ? 1 : q[a] === E ? 2 : 0; if (k && [...set].some(([r, j]) => j !== k && q[o] < r[o] + r[z] && r[o] < q[o] + q[z])) { set.set(q, k); go = true; } } }
    const before = new Map(D.panels.map(q => [q, rect(q)])), b = board.getBoundingClientRect(), p0 = X ? e.clientX : e.clientY, len = X ? b.width : b.height; let cur = 0; d.classList.add('on');
    const at = n => { D.panels.forEach(q => Object.assign(q, before.get(q))); set.forEach((k, q) => { if (k === 1) q[s] += n; else { q[a] += n; q[s] -= n; } }); return good(D.panels); };
    drag(e, [], v => { const n = Math.round(((X ? v.clientX : v.clientY) - p0) / len * G); let k = n; while (k !== 0 && !at(k)) k -= Math.sign(k); at(k); cur = k; paint(); }, ok => { d.classList.remove('on'); if (!ok) at(0); paint(); if (ok && cur) save(); });
  }

  // ---------- add
  function add(k, s) {
    if (D.panels.length >= MAXP) { say(`One screen holds up to ${MAXP} panels. Make another screen in Settings.`); return false; }
    const p = { id: uid(), k, link: k !== 'chart' && !s, x: 0, y: 0, w: G, h: G }; if (k === 'chart') { p.s = s || D.sym; p.tf = '1h'; }
    const h = hole(D.panels); if (h) Object.assign(p, h);
    else { const b = board.getBoundingClientRect(), t = [...D.panels].sort((x, y) => y.w * y.h - x.w * x.h).find(q => q.w >= 2 * MIN || q.h >= 2 * MIN); if (!t) { say('No room left. Make a panel bigger first, or make another screen.'); return false; } const wide = t.w * b.width >= t.h * b.height; cut(t, p, (wide && t.w >= 2 * MIN) || t.h < 2 * MIN ? 'r' : 'b'); }
    big = null; D.panels.push(p); paint(); save(); return true;
  }
  function dialog() {
    if ($('#dlg')) return; const m = document.createElement('div'); m.id = 'dlg'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Add panel'); const gs = [...new Set(Object.values(KINDS).map(k => k[1]))];
    m.innerHTML = `<div class="box"><header><h2>Add panel</h2><button type="button" class="main ok">Done</button></header><div class="ls"><h3>Chart of any symbol</h3><div class="q"><input id="dq" placeholder="NVDA, VIX, BTC..." spellcheck="false" autocomplete="off" aria-label="Symbol for the new chart"><button type="button" data-chart="1">Add chart</button></div>${gs.map(g => `<h3>${g}</h3>` + Object.entries(KINDS).filter(([k, v]) => v[1] === g && k !== 'chart').map(([k, v]) => `<button type="button" data-k="${k}"><span>${v[0]}</span><em></em></button>`).join('')).join('')}</div></div>`;
    document.body.appendChild(m); const close = () => { m.remove(); removeEventListener('keydown', key, true); }, key = e => { if (e.key === 'Escape') close(); }; addEventListener('keydown', key, true);
    const count = () => m.querySelectorAll('[data-k]').forEach(b => { const n = D.panels.filter(p => p.k === b.dataset.k).length; b.querySelector('em').textContent = n ? (n > 1 ? n + ' on screen' : 'On screen') : ''; }); count();
    const ch = () => { const i = $('#dq'), s = fix(i.value); if (!s) { i.focus(); return; } if (add('chart', s)) i.value = ''; i.focus(); }; $('#dq').onkeydown = e => { if (e.key === 'Enter') ch(); }; $('#dq').focus();
    m.onclick = e => { if (e.target === m || e.target.closest('.ok')) return close(); if (e.target.closest('[data-chart]')) return ch(); const b = e.target.closest('[data-k]'); if (b && add(b.dataset.k)) count(); };
  }

  // ---------- top bar
  document.title = 'Rod · ' + D.name; $('#name').value = D.name; $('#name').onchange = e => { const v = e.target.value.trim(); if (v) { D.name = v; document.title = 'Rod · ' + v; save(); } else e.target.value = D.name; }; $('#name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('#add').onclick = dialog; $('#even').onclick = even;
  const fs = () => { if (window.pywebview && pywebview.api && pywebview.api.fullscreen) pywebview.api.fullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); };
  $('#full').onclick = fs; addEventListener('keydown', e => { if (e.key === 'F11') { e.preventDefault(); fs(); } else if (e.key === 'Escape' && big && !$('#dlg')) full(big); });
  const clock = () => { $('#clock').textContent = 'NY ' + new Date().toLocaleTimeString('en-GB', { timeZone: 'America/New_York' }); }; clock(); setInterval(clock, 1000);
  addEventListener('storage', e => { if (e.key !== DESKS.KEY) return; const n = DESKS.get(ID); if (n && n.name !== D.name) { D.name = n.name; $('#name').value = n.name; document.title = 'Rod · ' + n.name; } });
  // new version of the pages: loads when you have not touched this screen for a moment
  setInterval(async () => { try { const s = await (await fetch('/api/update_status')).json(); if (s.ready && s.kind === 'web' && s.at * 1000 > performance.timeOrigin && Date.now() - last > 20000 && !$('#dlg') && !/INPUT|SELECT/.test(document.activeElement.tagName)) location.reload(); } catch (e) { } }, 20000);

  // not logged in: say it once here instead of a login box in every panel
  for (let said = false; ;) { let r = null; try { r = await fetch('/api/auth/me'); } catch (e) { } if (!r || r.status !== 401) break; if (!said) { said = true; stop('Log in on the main window. This screen then opens by itself.'); } await new Promise(k => setTimeout(k, 3000)); }
  board.innerHTML = ''; paint();
  window.DESK = { get d() { return D; }, add, even, plan, take, good, all };
})();
