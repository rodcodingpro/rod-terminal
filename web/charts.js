/* QT Charts: a tiny dependency-free canvas charting engine for the Quant Terminal.
   Candles + overlays + volume, line/area charts (log/linear), histograms, heatmaps.
   Every chart has a crosshair with a tooltip. */
const QT = (() => {
  const C = {
    bg: '#05070a', grid: '#141a22', axis: '#5b6573', text: '#9aa4b2', up: '#22c55e', down: '#ef4444',
    cross: '#3b4656', tipBg: 'rgba(10,14,20,.94)', tipBorder: '#263241', amber: '#f59e0b',
  };
  const FONT = '11px "JetBrains Mono", "Cascadia Mono", Consolas, monospace';

  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const w = Math.max(50, r.width), h = Math.max(50, r.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = FONT; ctx.textBaseline = 'middle';
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    return { ctx, w, h };
  }

  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—' :
    Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.abs(v) >= 1e4 ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : v.toFixed(d);

  function niceTicks(min, max, n = 6) {
    if (!isFinite(min) || !isFinite(max) || min === max) { const c = isFinite(min) ? min : 0; return [c - 1, c, c + 1]; }
    const span = max - min, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || mag * 10;
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }

  function extent(arrs) {
    let lo = Infinity, hi = -Infinity;
    for (const a of arrs) for (const v of a) if (v != null && isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo, hi];
  }

  function tooltip(ctx, x, y, lines, w, h) {
    ctx.font = FONT;
    const pad = 6, lh = 15, tw = Math.max(...lines.map(l => ctx.measureText(l.text).width)) + pad * 2 + 10;
    const th = lines.length * lh + pad * 2;
    let tx = x + 14, ty = y + 14;
    if (tx + tw > w) tx = x - tw - 14; if (ty + th > h) ty = h - th - 4; if (ty < 2) ty = 2; if (tx < 2) tx = 2;
    ctx.fillStyle = C.tipBg; ctx.strokeStyle = C.tipBorder; ctx.lineWidth = 1;
    ctx.fillRect(tx, ty, tw, th); ctx.strokeRect(tx + .5, ty + .5, tw, th);
    lines.forEach((l, i) => {
      if (l.color) { ctx.fillStyle = l.color; ctx.fillRect(tx + pad, ty + pad + i * lh + 4, 6, 6); }
      ctx.fillStyle = l.color ? '#d7dee8' : C.text; ctx.fillText(l.text, tx + pad + (l.color ? 10 : 0), ty + pad + i * lh + 7);
    });
  }

  function attachHover(canvas, draw) {
    if (canvas._qtHover) { canvas._qtDraw = draw; return; }
    canvas._qtDraw = draw; canvas._qtHover = true;
    // redraw whenever the canvas changes size (tab was hidden while drawing, window resized, panel opened...) so it never shows a blurry stretched picture
    if (window.ResizeObserver) { let lw = 0, lh = 0; new ResizeObserver(() => { const r = canvas.getBoundingClientRect(); if (Math.abs(r.width - lw) < .5 && Math.abs(r.height - lh) < .5) return; lw = r.width; lh = r.height; if (r.width > 10 && r.height > 10) { try { canvas._qtDraw(null); } catch (e) { } } }).observe(canvas); }
    canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); canvas._qtDraw({ x: e.clientX - r.left, y: e.clientY - r.top }); });
    canvas.addEventListener('mouseleave', () => canvas._qtDraw(null));
  }

  // ------------------------------------------------------------------ candles
  // drag to pan, wheel to zoom, double-click to reset (state survives data refreshes of the same chart)
  function attachPanZoom(canvas) {
    if (canvas._qtPZ) return; canvas._qtPZ = true; canvas.style.cursor = 'crosshair';
    const st = () => canvas._qtState;
    const clampSt = () => { const s = st(), n = canvas._qtN; s.view = Math.max(10, Math.min(n, Math.round(s.view))); s.end = Math.max(s.view, Math.min(n, Math.round(s.end))); };
    canvas.addEventListener('wheel', e => {
      e.preventDefault(); const s = st(), r = canvas.getBoundingClientRect(), pw = canvas._qtPW || r.width;
      const f = Math.max(0, Math.min(1, (e.clientX - r.left - 8) / pw)), anchor = s.end - s.view + f * s.view;
      s.view *= e.deltaY > 0 ? 1.15 : 1 / 1.15; s.view = Math.max(10, Math.min(canvas._qtN, s.view));
      s.end = anchor + (1 - f) * s.view; clampSt(); canvas._qtDraw(canvas._qtMouse);
    }, { passive: false });
    canvas.addEventListener('mousedown', e => { canvas._qtDrag = { x: e.clientX, end: st().end }; canvas.style.cursor = 'grabbing'; });
    window.addEventListener('mouseup', () => { if (canvas._qtDrag) { canvas._qtDrag = null; canvas.style.cursor = 'crosshair'; } });
    canvas.addEventListener('mousemove', e => {
      const r = canvas.getBoundingClientRect(); canvas._qtMouse = { x: e.clientX - r.left, y: e.clientY - r.top };
      const dg = canvas._qtDrag; if (!dg) return;
      const s = st(); s.end = dg.end - (e.clientX - dg.x) / ((canvas._qtPW || r.width) / s.view); clampSt();
    });
    canvas.addEventListener('dblclick', () => { canvas._qtState.reset = true; canvas._qtDraw(null); });
  }


  // ------------------------------------------------------------------ zoom + full screen (every chart)
  // a single floating toolbar follows the chart under the mouse: [+] [-] [reset] [full screen]
  const TB = { el: null, cv: null, t: 0 };
  function redraw(cv) { try { cv._qtDraw && cv._qtDraw(cv._qtMouse || null); } catch (e) { } }
  function zoomBy(cv, f, cx = .5) {
    const z = cv._qtZ || { a: 0, b: 1 }, span = z.b - z.a, ns = Math.min(1, Math.max(.01, span * f)), c = z.a + cx * span;
    let a = c - cx * ns, b = a + ns; if (a < 0) { b -= a; a = 0; } if (b > 1) { a -= b - 1; b = 1; }
    cv._qtZ = ns >= .999 ? null : { a: Math.max(0, a), b }; redraw(cv); tbPos();
  }
  function fsOn(cv) { return cv.classList.contains('qt-full'); }
  function fsToggle(cv) {
    if (fsOn(cv)) { cv.classList.remove('qt-full'); cv._qtPh && cv._qtPh.remove(); cv._qtPh = null; document.querySelectorAll('.qt-backdrop').forEach(x => x.remove()); document.body.classList.remove('qt-fs'); }
    else { const r = cv.getBoundingClientRect(), ph = document.createElement('div'); ph.style.cssText = `width:${r.width}px;height:${r.height}px;flex:none`; cv.before(ph); cv._qtPh = ph;
      const bd = document.createElement('div'); bd.className = 'qt-backdrop'; bd.onclick = () => fsToggle(cv); document.body.appendChild(bd); cv.classList.add('qt-full'); document.body.classList.add('qt-fs'); }
    setTimeout(() => { redraw(cv); tbPos(); }, 30);
  }
  function tbPos() {
    if (!TB.el || !TB.cv || !TB.cv.isConnected) return; const r = TB.cv.getBoundingClientRect();
    TB.el.classList.toggle('nz', !TB.cv._qtZoom); TB.el.querySelector('[data-a=full]').textContent = fsOn(TB.cv) ? '✕' : '⛶';
    const w = TB.el.offsetWidth, vw = innerWidth, right = Math.min(r.right, vw);   // always INSIDE the chart (never over the next one)
    TB.el.style.left = Math.max(r.left + 4, right - w - 8) + 'px'; TB.el.style.top = (Math.max(r.top, 0) + 24) + 'px';
  }
  function tbBuild() {
    if (TB.el) return; const el = TB.el = document.createElement('div'); el.className = 'qt-tb';
    el.innerHTML = '<button data-a="in" title="Zoom in (or Ctrl + mouse wheel)">+</button><button data-a="out" title="Zoom out">−</button><button data-a="reset" title="Reset zoom (double click)">⟲</button><button data-a="full" title="Full screen (Esc to leave)">⛶</button>';
    el.onmouseenter = () => clearTimeout(TB.t); el.onmouseleave = () => tbHideSoon();
    el.onclick = e => { const b = e.target.closest('button'); if (!b || !TB.cv) return; const a = b.dataset.a;
      if (a === 'in') zoomBy(TB.cv, .6); else if (a === 'out') zoomBy(TB.cv, 1 / .6); else if (a === 'reset') { TB.cv._qtZ = null; if (TB.cv._qtState) TB.cv._qtState.reset = true; redraw(TB.cv); } else if (a === 'full') fsToggle(TB.cv); };
    document.body.appendChild(el);
    addEventListener('keydown', e => { if (e.key === 'Escape') { const f = document.querySelector('canvas.qt-full'); if (f) fsToggle(f); } });
    addEventListener('scroll', () => tbPos(), true); addEventListener('resize', () => tbPos());
  }
  function tbHideSoon() { clearTimeout(TB.t); TB.t = setTimeout(() => { if (TB.el && !(TB.cv && fsOn(TB.cv))) TB.el.classList.remove('on'); }, 450); }
  function attachTools(canvas) {
    if (canvas._qtTools) return; canvas._qtTools = true;
    canvas.addEventListener('mouseenter', () => { const r = canvas.getBoundingClientRect(); if (r.width < 160 || r.height < 90) return; tbBuild(); TB.cv = canvas; clearTimeout(TB.t); TB.el.classList.add('on'); tbPos(); });
    canvas.addEventListener('mouseleave', tbHideSoon);
    canvas.addEventListener('wheel', e => {
      if (!canvas._qtZoom || canvas._qtState) return;                      // candles have their own wheel zoom
      if (!(e.ctrlKey || fsOn(canvas) || canvas._qtZ)) return;            // otherwise the wheel scrolls the page
      e.preventDefault(); const r = canvas.getBoundingClientRect(), P = canvas._qtPlot || { L: 8, pw: r.width - 74 };
      zoomBy(canvas, e.deltaY > 0 ? 1.25 : .8, Math.max(0, Math.min(1, (e.clientX - r.left - P.L) / P.pw)));
    }, { passive: false });
    let dg = null;
    canvas.addEventListener('mousedown', e => { if (canvas._qtZoom && canvas._qtZ && !canvas._qtState) dg = { x: e.clientX, z: { ...canvas._qtZ } }; });
    addEventListener('mousemove', e => { if (!dg) return; const P = canvas._qtPlot || { pw: 300 }, span = dg.z.b - dg.z.a, d = -(e.clientX - dg.x) / P.pw * span; let a = dg.z.a + d, b = dg.z.b + d; if (a < 0) { b -= a; a = 0; } if (b > 1) { a -= b - 1; b = 1; } canvas._qtZ = { a, b }; redraw(canvas); });
    addEventListener('mouseup', () => { dg = null; });
    canvas.addEventListener('dblclick', () => { if (canvas._qtZ) { canvas._qtZ = null; redraw(canvas); } });
  }

  function candles(canvas, d, opt = {}) {
    const n = d.c.length; if (!n) return;
    const key = opt.key || '';
    let stt = canvas._qtState;
    if (!stt || stt.key !== key) stt = canvas._qtState = { key, view: Math.min(opt.maxBars || 400, n), end: n };
    else if (stt.end >= (canvas._qtN || n)) stt.end = n;        // was following the latest bar: keep following
    canvas._qtN = n; stt.view = Math.min(stt.view, n); stt.end = Math.min(Math.max(stt.end, stt.view), n);
    const draw = (m) => {
      if (stt.reset) { stt.view = Math.min(opt.maxBars || 400, n); stt.end = n; stt.reset = false; }
      const view = stt.view, s0 = stt.end - view, e = stt.end;
      const { ctx, w, h } = setup(canvas);
      const L = 8, R = 78, T = 18, volH = opt.volume === false ? 0 : Math.floor(h * .18), B = 22;
      const ph = h - T - B - volH - 6, pw = w - L - R; canvas._qtPW = pw;
      const ov = Object.entries(opt.overlays || {}).filter(([, o]) => o.show !== false && d[o.key]);
      let [lo, hi] = extent([d.l.slice(s0, e), d.h.slice(s0, e), ...ov.map(([, o]) => d[o.key].slice(s0, e))]);
      const padv = (hi - lo) * .04; lo -= padv; hi += padv;
      const X = i => L + (i - s0 + .5) * pw / view, Y = v => T + (hi - v) / (hi - lo) * ph;
      const bw = Math.max(1, pw / view * .7);
      // grid + y axis
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.fillStyle = C.axis; ctx.textAlign = 'left';
      for (const t of niceTicks(lo, hi, 7)) { const y = Math.round(Y(t)) + .5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(fmt(t, opt.dec ?? 2), L + pw + 6, y); }
      // x labels
      ctx.textAlign = 'center'; const every = Math.ceil(view / 8);
      for (let i = s0; i < e; i += every) ctx.fillText(opt.xlabel ? opt.xlabel(d.t[i]) : i, X(i), h - B / 2);
      // VWAP band fills
      if (opt.bands) for (const [up, dn, col] of opt.bands) {
        if (!d[up] || !d[dn]) continue; ctx.fillStyle = col; ctx.beginPath();
        let started = false;
        for (let i = s0; i < e; i++) { const v = d[up][i]; if (v == null) continue; started ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)); started = true; }
        for (let i = e - 1; i >= s0; i--) { const v = d[dn][i]; if (v != null) ctx.lineTo(X(i), Y(v)); }
        ctx.closePath(); ctx.fill();
      }
      // candles
      for (let i = s0; i < e; i++) {
        const up = d.c[i] >= d.o[i], col = up ? C.up : C.down, x = X(i);
        ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, Y(d.h[i])); ctx.lineTo(Math.round(x) + .5, Y(d.l[i])); ctx.stroke();
        const yo = Y(d.o[i]), yc = Y(d.c[i]); ctx.fillStyle = col; ctx.fillRect(x - bw / 2, Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)));
      }
      // overlays
      for (const [name, o] of ov) {
        const a = d[o.key]; ctx.strokeStyle = o.color; ctx.lineWidth = o.width || 1.3; ctx.setLineDash(o.dash || []); ctx.beginPath();
        let started = false, prevSess = null;
        for (let i = s0; i < e; i++) {
          const v = a[i]; if (v == null) { started = false; continue; }
          const brk = o.breaks && i > s0 && Math.abs(a[i] - a[i - 1]) > (hi - lo) * .08;
          if (!started || brk) ctx.moveTo(X(i), Y(v)); else ctx.lineTo(X(i), Y(v)); started = true;
        }
        ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
      }
      // volume
      if (volH) {
        const vy0 = T + ph + 6, vmax = Math.max(...d.v.slice(s0, e)) || 1;
        for (let i = s0; i < e; i++) { const vh = d.v[i] / vmax * volH; ctx.fillStyle = d.c[i] >= d.o[i] ? 'rgba(34,197,94,.35)' : 'rgba(239,68,68,.35)'; ctx.fillRect(X(i) - bw / 2, vy0 + volH - vh, bw, vh); }
      }
      // last price tag
      const last = d.c[n - 1], yl = Math.max(T, Math.min(T + ph, Y(last))), lc = last >= d.o[n - 1] ? C.up : C.down;
      ctx.setLineDash([2, 3]); ctx.strokeStyle = lc; ctx.beginPath(); ctx.moveTo(L, yl); ctx.lineTo(L + pw, yl); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = lc; ctx.fillRect(L + pw + 1, yl - 9, R - 2, 18); ctx.fillStyle = '#000'; ctx.textAlign = 'left'; ctx.fillText(fmt(last, opt.dec ?? 2), L + pw + 6, yl);
      if (e < n || view < n) { ctx.fillStyle = C.axis; ctx.textAlign = 'right'; ctx.fillText(e < n ? 'scrolled back · double-click = latest' : 'wheel = zoom · drag = scroll', L + pw - 4, T + 8); }
      // legend
      ctx.textAlign = 'left'; let lx = L + 4;
      for (const [name, o] of ov) { ctx.fillStyle = o.color; ctx.fillRect(lx, 6, 10, 2); ctx.fillStyle = C.text; ctx.fillText(name, lx + 14, 7); lx += ctx.measureText(name).width + 30; }
      // crosshair
      if (m && m.x > L && m.x < L + pw && m.y > T && m.y < T + ph + volH + 6) {
        const i = Math.max(s0, Math.min(e - 1, Math.floor((m.x - L) / pw * view) + s0)), x = X(i);
        ctx.strokeStyle = C.cross; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph + volH); ctx.moveTo(L, m.y); ctx.lineTo(L + pw, m.y); ctx.stroke(); ctx.setLineDash([]);
        if (m.y < T + ph) { const pv = hi - (m.y - T) / ph * (hi - lo); ctx.fillStyle = '#263241'; ctx.fillRect(L + pw + 1, m.y - 9, R - 2, 18); ctx.fillStyle = '#e6edf3'; ctx.fillText(fmt(pv, opt.dec ?? 2), L + pw + 6, m.y); }
        const lines = [{ text: opt.xlabel ? opt.xlabel(d.t[i], true) : String(i) },
          { text: `O ${fmt(d.o[i])}  H ${fmt(d.h[i])}` }, { text: `L ${fmt(d.l[i])}  C ${fmt(d.c[i])}` },
          { text: `Vol ${fmt(d.v[i], 0)}` }, ...ov.map(([nm, o]) => ({ text: `${nm} ${fmt(d[o.key][i])}`, color: o.color }))];
        tooltip(ctx, m.x, m.y, lines, w, h);
      }
    };
    attachHover(canvas, draw); attachPanZoom(canvas); attachTools(canvas); draw(null);
  }

  // ------------------------------------------------------------------ lines
  function lines(canvas, d, opt = {}) {
    const series = d.series.filter(s => s.data && s.data.length);
    if (!series.length) return;
    const n = Math.max(...series.map(s => s.data.length));
    const draw = (m) => {
      const { ctx, w, h } = setup(canvas);
      const L = 14, R = 66, T = opt.title ? 40 : 22, B = 22, pw = w - L - R, ph = h - T - B;
      canvas._qtPlot = { L, pw };
      const z = canvas._qtZ || { a: 0, b: 1 }, i0 = z.a * (n - 1), i1 = Math.max(i0 + 1e-6, z.b * (n - 1)), ia = Math.max(0, Math.floor(i0)), ib = Math.min(n - 1, Math.ceil(i1));
      const tr = v => opt.log ? Math.log(v) : v;
      let [lo, hi] = extent(series.map(s => s.data.slice(ia, ib + 1).map(v => v == null ? null : (opt.log && v <= 0 ? null : tr(v)))));
      if (opt.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      const pad = (hi - lo) * .06 || 1; lo -= pad; hi += pad;
      const X = i => L + (i - i0) / (i1 - i0) * pw, Y = v => T + (hi - tr(v)) / (hi - lo) * ph;
      if (opt.title) { ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(opt.title, L + 2, 14); ctx.font = FONT; }
      ctx.strokeStyle = C.grid; ctx.fillStyle = C.axis; ctx.textAlign = 'left';
      const ticks = opt.log ? niceTicks(Math.exp(lo), Math.exp(hi), 6).filter(t => t > 0) : niceTicks(lo, hi, 6);
      for (const t of ticks) { const y = Math.round(Y(t)) + .5; if (y < T || y > T + ph) continue; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(opt.yfmt ? opt.yfmt(t) : fmt(t), L + pw + 6, y); }
      if (opt.zero && !opt.log) { ctx.strokeStyle = '#3b4656'; ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(L + pw, Y(0)); ctx.stroke(); }
      ctx.textAlign = 'center'; ctx.fillStyle = C.axis;
      if (d.x) { const lw = ctx.measureText(String(d.x[ia] || '').slice(0, opt.xlen || 10)).width + 22, every = Math.max(1, Math.ceil((ib - ia) / Math.max(2, Math.floor(pw / lw)))); for (let i = ia; i <= ib; i += every) { const tx = String(d.x[i]).slice(0, opt.xlen || 10), tw = ctx.measureText(tx).width / 2; ctx.fillText(tx, Math.max(L + tw, Math.min(L + pw - tw, X(i))), h - B / 2); } }
      ctx.save(); ctx.beginPath(); ctx.rect(L, T - 2, pw, ph + 4); ctx.clip();
      for (const s of series) {
        if (s.band) {   // fill between band[0] and band[1]
          ctx.fillStyle = s.color; ctx.beginPath(); s.band[0].forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)));
          for (let i = s.band[1].length - 1; i >= 0; i--) ctx.lineTo(X(i), Y(s.band[1][i])); ctx.closePath(); ctx.fill(); continue;
        }
        if (s.fill) {
          ctx.fillStyle = s.fill; ctx.beginPath(); const y0 = (opt.zero && !opt.log) ? Y(0) : T + ph;
          ctx.moveTo(X(0), y0); s.data.forEach((v, i) => v != null && ctx.lineTo(X(i), Y(v))); ctx.lineTo(X(s.data.length - 1), y0); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.5; ctx.setLineDash(s.dash || []); ctx.beginPath();
        let st = false; s.data.forEach((v, i) => { if (v == null || (opt.log && v <= 0)) { st = false; return; } st ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)); st = true; });
        ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
      }
      ctx.restore();
      // legend
      ctx.textAlign = 'left'; ctx.font = '11.5px Inter, "Segoe UI", system-ui, sans-serif'; let lx = L + 4, ly = opt.title ? 31 : 9;
      for (const s of series.filter(s => s.name)) { const tw = ctx.measureText(s.name).width; if (lx + tw + 24 > L + pw) { lx = L + 4; ly += 13; } ctx.fillStyle = s.color; ctx.fillRect(lx, ly - 1, 10, 3); ctx.fillStyle = C.text; ctx.fillText(s.name, lx + 14, ly); lx += tw + 28; }
      ctx.font = FONT;
      if (m && m.x > L && m.x < L + pw && m.y > T && m.y < T + ph) {
        const i = Math.max(0, Math.min(n - 1, Math.round(i0 + (m.x - L) / pw * (i1 - i0)))), x = X(i);
        ctx.strokeStyle = C.cross; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.stroke(); ctx.setLineDash([]);
        const tl = [{ text: d.x ? String(d.x[i]) : `#${i}` }];
        for (const s of series.filter(s => s.name && !s.band)) { const v = s.data[i]; if (v == null) continue; ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, Y(v), 3, 0, 7); ctx.fill(); tl.push({ text: `${s.name}: ${opt.yfmt ? opt.yfmt(v) : fmt(v)}`, color: s.color }); }
        tooltip(ctx, m.x, m.y, tl, w, h);
      }
    };
    canvas._qtZoom = true; attachHover(canvas, draw); attachTools(canvas); draw(null);
  }

  // ------------------------------------------------------------------ histogram
  function hist(canvas, d, opt = {}) {
    const draw = (m) => {
      const { ctx, w, h } = setup(canvas);
      const L = 8, R = 50, T = opt.title ? 30 : 12, B = 22, pw = w - L - R, ph = h - T - B;
      const { edges, counts } = d, n = counts.length, mx = Math.max(...counts);
      canvas._qtPlot = { L, pw };
      const z = canvas._qtZ || { a: 0, b: 1 }, E0 = edges[0], ER = edges[n] - edges[0], lo = E0 + z.a * ER, hi = E0 + z.b * ER;
      const X = v => L + (v - lo) / (hi - lo) * pw;
      ctx.save(); ctx.beginPath(); ctx.rect(L, 0, pw + 2, h); ctx.clip();
      if (opt.title) { ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(opt.title, L + 2, 10); ctx.font = FONT; }
      for (let i = 0; i < n; i++) { const x0 = X(edges[i]), x1 = X(edges[i + 1]), bh = counts[i] / mx * ph; ctx.fillStyle = (edges[i] + edges[i + 1]) / 2 < (opt.split ?? -Infinity) ? 'rgba(239,68,68,.7)' : 'rgba(59,130,246,.75)'; ctx.fillRect(x0 + .5, T + ph - bh, Math.max(1, x1 - x0 - 1), bh); }
      ctx.fillStyle = C.axis; ctx.textAlign = 'center';
      for (const t of niceTicks(lo, hi, 6)) ctx.fillText(opt.xfmt ? opt.xfmt(t) : fmt(t), X(t), h - B / 2);
      for (const mk of opt.markers || []) { const x = X(mk.v); ctx.strokeStyle = mk.color; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = mk.color; ctx.textAlign = 'left'; ctx.fillText(mk.label, x + 4, T + 8 + (mk.row || 0) * 13); }
      ctx.restore();
      if (m && m.x > L && m.x < L + pw) { const v = lo + (m.x - L) / pw * (hi - lo); const i = Math.min(n - 1, Math.max(0, Math.floor((v - edges[0]) / (edges[n] - edges[0]) * n))); tooltip(ctx, m.x, m.y, [{ text: `${opt.xfmt ? opt.xfmt(edges[i]) : fmt(edges[i])} → ${opt.xfmt ? opt.xfmt(edges[i + 1]) : fmt(edges[i + 1])}` }, { text: `paths: ${counts[i]}` }], w, h); }
    };
    attachHover(canvas, draw); attachTools(canvas); draw(null);
  }

  // ------------------------------------------------------------------ heatmap
  function heat(v, lo, hi) {   // black -> blue -> cyan -> yellow -> red
    if (v == null) return '#0b0f14';
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
    const stops = [[0, [13, 27, 62]], [.3, [29, 78, 216]], [.55, [6, 182, 212]], [.78, [250, 204, 21]], [1, [239, 68, 68]]];
    let a = stops[0], b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) if (t >= stops[i][0] && t <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; }
    const u = (t - a[0]) / (b[0] - a[0] || 1);
    return `rgb(${a[1].map((c, k) => Math.round(c + (b[1][k] - c) * u)).join(',')})`;
  }

  // diverging: negative blue -> neutral dark -> positive amber/green (for correlations and returns)
  function divColor(v, lo, hi) {
    if (v == null) return '#0b0f14';
    const t = Math.max(-1, Math.min(1, v >= 0 ? v / (hi || 1) : -v / (-lo || 1))) * (v >= 0 ? 1 : -1);
    const neg = [59, 130, 246], mid = [20, 26, 33], pos = [163, 230, 53], c = t >= 0 ? pos : neg, a = Math.abs(t);
    return `rgb(${mid.map((m, k) => Math.round(m + (c[k] - m) * a * .85)).join(',')})`;
  }
  function heatmap(canvas, d, opt = {}) {
    const draw = (m) => {
      const { ctx, w, h } = setup(canvas);
      const L = 86, R = 60, T = opt.title ? 30 : 10, B = 26, pw = w - L - R, ph = h - T - B;
      const ny = d.y.length, nx = d.x.length;
      const [lo, hi] = opt.range || extent(d.z);
      if (opt.title) { ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(opt.title, 8, 10); ctx.font = FONT; }
      const cw = pw / nx, ch = ph / ny;
      const hc = (v) => opt.diverge ? divColor(v, lo, hi) : heat(v, lo, hi);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { ctx.fillStyle = hc(d.z[j][i]); ctx.fillRect(L + i * cw, T + j * ch, Math.ceil(cw) - (opt.gap ? 2 : 0), Math.ceil(ch) - (opt.gap ? 2 : 0));
        if (opt.cells && d.z[j][i] != null && cw > 26) { ctx.fillStyle = '#e8f0f6'; ctx.textAlign = 'center'; ctx.font = '11px "JetBrains Mono",Consolas,monospace'; ctx.fillText(opt.cells(d.z[j][i]), L + (i + .5) * cw, T + (j + .5) * ch); ctx.font = FONT; } }
      ctx.fillStyle = C.axis; ctx.textAlign = 'right';
      d.y.forEach((y, j) => ctx.fillText(String(y), L - 6, T + (j + .5) * ch));
      ctx.textAlign = 'center'; const ev = Math.ceil(nx / 8);
      for (let i = 0; i < nx; i += ev) ctx.fillText(typeof d.x[i] === 'string' ? d.x[i] : (opt.xfmt ? opt.xfmt(d.x[i]) : fmt(d.x[i])), L + (i + .5) * cw, h - B / 2);
      if (opt.mark != null) { const i = d.x.findIndex(v => v >= opt.mark); if (i >= 0) { ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(L + i * cw, T); ctx.lineTo(L + i * cw, T + ph); ctx.stroke(); ctx.setLineDash([]); } }
      for (let k = 0; k < 60; k++) { ctx.fillStyle = hc(lo + (hi - lo) * (1 - k / 59)); ctx.fillRect(w - R + 14, T + k * ph / 60, 12, Math.ceil(ph / 60)); }
      ctx.fillStyle = C.axis; ctx.textAlign = 'left'; const lf = opt.legendFmt || (v => (v * 100).toFixed(0) + '%'); ctx.fillText(lf(hi), w - R + 30, T + 6); ctx.fillText(lf(lo), w - R + 30, T + ph - 6);
      if (m && m.x > L && m.x < L + pw && m.y > T && m.y < T + ph) {
        const i = Math.floor((m.x - L) / cw), j = Math.floor((m.y - T) / ch); const v = d.z[j]?.[i];
        tooltip(ctx, m.x, m.y, opt.tip ? opt.tip(i, j, v) : [{ text: `Expiry ${d.y[j]}` }, { text: `Strike ${fmt(d.x[i])}` }, { text: `IV ${v == null ? '—' : (v * 100).toFixed(1) + '%'}` }], w, h);
      }
    };
    attachHover(canvas, draw); attachTools(canvas); draw(null);
  }


  // ------------------------------------------------------------------ 3D surface (drag to rotate)
  function surface3d(canvas, d, opt = {}) {
    const st = canvas._s3 || (canvas._s3 = { yaw: -0.75, pitch: 0.55, auto: true, drag: null, raf: null });
    st.d = d; st.opt = opt;
    const ny = d.y.length, nx = d.x.length;
    const [zlo, zhi] = extent(d.z);
    function project(i, j, z, w, h) {
      const x = i / (nx - 1) - .5, y = j / (ny - 1) - .5, zz = ((z - zlo) / (zhi - zlo || 1)) * .7 - .35;
      const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
      const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
      const y2 = y1 * cp - zz * sp, z2 = y1 * sp + zz * cp;
      const sc = Math.min(w, h) * 1.15, persp = 1 / (1.9 + y2);
      return [w / 2 + x1 * sc * persp * 1.6, h * .56 - z2 * sc * persp * 1.6, y2];
    }
    function frame() {
      const { ctx, w, h } = setup(canvas);
      if (opt.title) { ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(opt.title, 8, 12); ctx.font = FONT; }
      ctx.fillStyle = C.axis; ctx.textAlign = 'left'; ctx.fillText('drag to rotate · double-click: auto-rotate ' + (st.auto ? 'ON' : 'OFF'), 8, h - 10);
      const quads = [];
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const zs = [d.z[j][i], d.z[j][i + 1], d.z[j + 1][i + 1], d.z[j + 1][i]];
        if (zs.some(v => v == null)) continue;
        const pts = [project(i, j, zs[0], w, h), project(i + 1, j, zs[1], w, h), project(i + 1, j + 1, zs[2], w, h), project(i, j + 1, zs[3], w, h)];
        quads.push({ pts, depth: pts.reduce((a, p) => a + p[2], 0), z: zs.reduce((a, b) => a + b) / 4 });
      }
      quads.sort((a, b) => b.depth - a.depth);
      for (const q of quads) {
        ctx.beginPath(); q.pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
        ctx.fillStyle = heat(q.z, zlo, zhi); ctx.globalAlpha = .93; ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
      }
      // axes labels
      const lab = (i, j, z, t) => { const p = project(i, j, z, w, h); ctx.fillStyle = C.text; ctx.fillText(t, p[0], p[1]); };
      ctx.textAlign = 'center';
      for (let i = 0; i < nx; i += Math.ceil(nx / 5)) lab(i, -0.8, zlo, opt.xfmt ? opt.xfmt(d.x[i]) : fmt(d.x[i]));
      for (let j = 0; j < ny; j += Math.max(1, Math.ceil(ny / 5))) lab(-1.2, j, zlo, String(d.y[j]).slice(2));
      lab(nx - 1 + 1.5, ny - 1, zhi, (zhi * 100).toFixed(0) + '%'); lab(nx - 1 + 1.5, ny - 1, zlo, (zlo * 100).toFixed(0) + '%');
      ctx.textAlign = 'left'; ctx.fillStyle = C.axis; ctx.fillText('strike →', w - 90, h - 26); ctx.fillText('expiry ↗', w - 90, h - 12);
      if (st.auto && !st.drag && document.body.contains(canvas) && canvas.offsetParent) { st.yaw += .006; st.raf = requestAnimationFrame(frame); } else st.raf = null;
    }
    if (!canvas._s3bound) {
      canvas._s3bound = true;
      canvas.addEventListener('mousedown', e => { st.drag = [e.clientX, e.clientY, st.yaw, st.pitch]; });
      window.addEventListener('mouseup', () => { if (st.drag) { st.drag = null; if (st.auto && !st.raf) frame(); } });
      canvas.addEventListener('mousemove', e => { if (!st.drag) return; st.yaw = st.drag[2] + (e.clientX - st.drag[0]) / 150; st.pitch = Math.max(.1, Math.min(1.4, st.drag[3] + (e.clientY - st.drag[1]) / 150)); frame(); });
      canvas.addEventListener('dblclick', () => { st.auto = !st.auto; if (st.auto && !st.raf) frame(); });
    }
    if (!canvas._s3ro && window.ResizeObserver) { canvas._s3ro = 1; new ResizeObserver(() => { if (canvas.offsetParent) frame(); }).observe(canvas); }
    attachTools(canvas);
    if (st.raf) cancelAnimationFrame(st.raf);
    frame();
  }

  // ------------------------------------------------------------------ labelled bar chart
  function bars(canvas, d, opt = {}) {
    const draw = (m) => {
      const { ctx, w, h } = setup(canvas);
      const L = 8, R = 56, T = opt.title ? 34 : 14, B = opt.rotate ? 44 : 22, pw = w - L - R, ph = h - T - B;
      const groups = d.series, n = d.labels.length;
      let [lo, hi] = extent(groups.map(g => g.data)); lo = Math.min(0, lo); hi = Math.max(0, hi); if (opt.max) hi = Math.max(hi, opt.max);
      const Y = v => T + (hi - v) / (hi - lo || 1) * ph, gw = pw / n, bw = gw * .8 / groups.length;
      if (opt.title) { ctx.fillStyle = '#d7dee8'; ctx.textAlign = 'left'; ctx.font = '600 13px Inter, "Segoe UI", system-ui, sans-serif'; ctx.fillText(opt.title, L + 2, 10); ctx.font = FONT; }
      ctx.strokeStyle = C.grid; ctx.fillStyle = C.axis; ctx.textAlign = 'left';
      for (const t of niceTicks(lo, hi, 5)) { const y = Y(t); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(opt.yfmt ? opt.yfmt(t) : fmt(t), L + pw + 6, y); }
      ctx.strokeStyle = '#3b4656'; ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(L + pw, Y(0)); ctx.stroke();
      groups.forEach((g, k) => g.data.forEach((v, i) => { if (v == null) return; const x = L + i * gw + gw * .1 + k * bw; ctx.fillStyle = (g.colors && g.colors[i]) || g.color; ctx.fillRect(x, Math.min(Y(v), Y(0)), Math.max(1, bw - 1), Math.abs(Y(v) - Y(0))); }));
      for (const ln of opt.hlines || []) { ctx.strokeStyle = ln.color; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(L, Y(ln.v)); ctx.lineTo(L + pw, Y(ln.v)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = ln.color; ctx.fillText(ln.label, L + 4, Y(ln.v) - 7); }
      ctx.fillStyle = C.axis;
      d.labels.forEach((l, i) => { const x = L + (i + .5) * gw; if (opt.rotate) { ctx.save(); ctx.translate(x, h - B + 6); ctx.rotate(-Math.PI / 4); ctx.textAlign = 'right'; ctx.fillText(l, 0, 0); ctx.restore(); } else { ctx.textAlign = 'center'; ctx.fillText(l, x, h - B / 2); } });
      let lx = L + 4; ctx.textAlign = 'left';
      if (groups.length > 1) for (const g of groups) { ctx.fillStyle = g.color; ctx.fillRect(lx, 22, 10, 3); ctx.fillStyle = C.text; ctx.fillText(g.name, lx + 14, 23); lx += ctx.measureText(g.name).width + 28; }
      if (m && m.x > L && m.x < L + pw) { const i = Math.floor((m.x - L) / gw); if (i >= 0 && i < n) tooltip(ctx, m.x, m.y, [{ text: d.labels[i] }, ...groups.map(g => ({ text: `${g.name || ''} ${opt.yfmt ? opt.yfmt(g.data[i]) : fmt(g.data[i], 3)}`, color: g.color }))], w, h); }
    };
    attachHover(canvas, draw); attachTools(canvas); draw(null);
  }

  return { candles, lines, hist, heatmap, surface3d, bars, heat, setup, fmt, C, FONT, attachHover, attachTools, niceTicks, extent, tooltip };
})();
