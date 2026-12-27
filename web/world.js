/* WORLD page: slow-turning satellite globe, market news and economic calendar on the map, live aircraft, ships.
   - Globe: real 3D (WebGL, three.js bundled locally in three.min.js, see globe3d.js). Click a country to see its news.
   - News: public RSS feeds with the story photo. A place on the map is guessed from keywords (shown on each card).
   - Calendar: Forex Factory weekly data: impact High (red) / Medium (orange) / Low (yellow) / Holiday (grey), currency.
   - Aircraft: OpenSky Network (real ADS-B), moved between updates by dead reckoning.
   - Ships: REAL only with your own free aisstream.io key (Settings > World page). Otherwise SIMULATED on main lanes and labelled. */
const WORLD = (() => {
  const RAD = Math.PI / 180, TAU = Math.PI * 2;
  const IMP = { high: { c: '#ef4444', n: 'High', f: 'RED', rank: 0 }, medium: { c: '#f59e0b', n: 'Medium', f: 'ORANGE', rank: 1 }, low: { c: '#facc15', n: 'Low', f: 'YELLOW', rank: 2 }, holiday: { c: '#94a3b8', n: 'Holiday', f: 'GREY', rank: 3 } };
  const CCYS = ['USD', 'EUR', 'JPY', 'GBP', 'CHF', 'AUD', 'CAD', 'NZD', 'CNY'];
  const HUBS = [['New York', 40.71, -74.0], ['Chicago', 41.88, -87.63], ['Toronto', 43.65, -79.38], ['Sao Paulo', -23.55, -46.63], ['London', 51.51, -0.13], ['Frankfurt', 50.11, 8.68], ['Zurich', 47.37, 8.54],
    ['Lisbon', 38.72, -9.14], ['Moscow', 55.75, 37.62], ['Dubai', 25.2, 55.27], ['Mumbai', 19.08, 72.88], ['Singapore', 1.35, 103.82], ['Hong Kong', 22.32, 114.17], ['Shanghai', 31.23, 121.47],
    ['Tokyo', 35.68, 139.69], ['Seoul', 37.57, 126.98], ['Sydney', -33.87, 151.21], ['Johannesburg', -26.2, 28.05], ['Cairo', 30.04, 31.24], ['Mexico City', 19.43, -99.13], ['San Francisco', 37.77, -122.42]];
  // shipping lanes (lat, lon waypoints) used for the SIMULATED ships
  const LANES = [
    [[51.9, 4.0], [50.0, -4.5], [45, -9.5], [36.0, -9.0], [35.9, -5.6], [37.0, 0], [37.5, 10], [34, 25], [31.6, 32.4], [27, 34], [20, 38.5], [12.6, 43.3], [12.0, 51], [14, 62], [8, 76], [6.0, 80.5], [5, 95], [1.3, 103.8], [8, 108], [15, 112], [22, 116], [31.2, 122]],
    [[31.2, 122], [33, 135], [36, 148], [42, 170], [46, -160], [42, -140], [36.5, -123.5]],
    [[31.2, 122], [30, 140], [28, 170], [30, -160], [33.7, -118.3]],
    [[40.5, -73.9], [41, -60], [46, -40], [49, -20], [50, -5], [51.9, 4.0]],
    [[33.7, -118.3], [20, -108], [8, -85], [9, -79.6], [10.5, -76], [20, -70], [25, -77], [30, -78], [40.5, -73.9]],
    [[-23.9, -46.3], [-10, -30], [8, -22], [30, -15], [36, -9]],
    [[-33.9, 18.4], [-20, 8], [0, -2], [15, -17], [36, -9]],
    [[-33.9, 18.4], [-30, 40], [-15, 55], [6, 80.5]],
    [[29, 50], [26.5, 56.5], [22, 62], [14, 62], [8, 76]],
    [[1.3, 103.8], [-8, 110], [-20, 114], [-33.9, 151.2]],
    [[22, 116], [15, 130], [-5, 142], [-33.9, 151.2]],
  ];
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const wrapPi = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
  const css = n => getComputedStyle(document.body).getPropertyValue(n).trim() || '#999';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cfg = () => (window.SETTINGS ? SETTINGS.get() : {});

  // ------------------------------------------------------------------ state
  let root, stage, cv, ctx, glOk = false, VT = 0, flows = [], chain = [], sr = 0, sg = 0, sb = 0, built = false, active = false, raf = 0, lastT = 0;
  const cam = { lat: 25 * RAD, lon: -30 * RAD, z: 1 };
  const tgt = { z: 1 };
  let fly = null, drag = null, vel = { x: 0, y: 0 }, lastInteract = 0, dirty = true, cIdx = -1, hoverC = -1, size = { w: 0, h: 0, dpr: 1 };
    let news = [], cal = [], pins = [], planes = [], ships = [], aisSock = null;
  const st = { planesSrc: '', planesSim: false, planesTotal: 0, shipsSrc: 'SIMULATED', newsErr: '', newsDemo: false, calDemo: false, updated: {}, aisMsg: '' };
  let sel = null, hover = null, tourI = -1, tourAt = 0, tourPaused = false;
  const F = Object.assign({ imp: null, ccy: [], mode: 'news', lapse: 40 }, LS.get('rod.world.f', {}));

  const ccyKey = c => CCYS.includes(c) ? c : 'OTHER';
  const passes = it => F.imp[it.impact] !== false && (!F.ccy.length || F.ccy.includes(ccyKey(it.ccy)));
  const save = () => LS.set('rod.world.f', { imp: F.imp, ccy: F.ccy, mode: F.mode, lapse: F.lapse });
  function initF() {
    const c = cfg();
    if (!F.imp) F.imp = { high: c.wImpHigh !== false, medium: c.wImpMed !== false, low: c.wImpLow !== false, holiday: !!c.wImpHol };
  }

  // ------------------------------------------------------------------ DOM
  function build() {
    if (built) return; built = true; initF();
    root = $('#world');
    root.innerHTML = `
      <div class="w-stage" id="w-stage">
        <canvas id="w-gl"></canvas><canvas id="w-cv"></canvas><div class="w-nogl" id="w-nogl" style="display:none">3D needs WebGL. Turn on hardware acceleration in your browser.</div>
        <div class="w-tools" id="w-tools">
          <button data-l="news" title="News and calendar markers"><span data-ic="news"></span>News</button>
          <button data-l="planes" title="Live aircraft"><span data-ic="plane"></span>Planes</button>
          <button data-l="ships" title="Ships"><span data-ic="ship"></span>Ships</button>
          <button data-l="term" title="Day and night"><span data-ic="clock"></span>Day/Night</button>
          <button data-l="tour" title="Fly from news to news"><span data-ic="globe"></span>Tour</button>
          <button data-l="panel" title="Hide / show the news list on the right (map only)"><span data-ic="news"></span>News list</button>
          <span class="w-sep"></span>
        </div>
        <div class="w-tools w-tools2">
          <label title="Speed of planes and ships. Type any number (1 = real speed)">Plane / ship speed <input type="range" id="w-sp" min="-1" max="4" step="0.01"><input type="number" id="w-spn" min="0" step="any"><span class="dim">x</span>
            <button data-sp="1">1</button><button data-sp="10">10</button><button data-sp="100">100</button><button data-sp="1000">1000</button></label>
          <label title="How fast the globe turns by itself">Globe spin <input type="range" id="w-rot" min="0" max="20" step="0.1"><span id="w-rotv" class="dim"></span></label>
          <label title="Seconds before the tour flies to the next news">Next news every <input type="number" id="w-tsec" min="2" max="300" step="1"><span class="dim">s</span></label>
</div>
        <div class="w-zoom"><button id="w-zin" title="Zoom in">+</button><button id="w-zout" title="Zoom out">-</button><button id="w-home" title="Reset view"><span data-ic="target"></span></button></div>
        <div class="w-status" id="w-status"></div>
        <div class="w-pop" id="w-pop" style="display:none"></div>
        <div class="w-tip" id="w-tip" style="display:none"></div>
        <div class="w-legend"><i style="background:#ef4444"></i>High <i style="background:#f59e0b"></i>Medium <i style="background:#facc15"></i>Low <i style="background:#94a3b8"></i>Holiday <i class="sq"></i>Calendar <b class="pl">&#9650;</b> Plane <b class="sh">&#9670;</b> Ship</div>
      </div>
      <aside class="w-side">
        <div class="w-filters">
          <div class="w-row"><b class="w-h">IMPACT</b><span id="w-imp"></span></div>
          <div class="w-row"><b class="w-h">CURRENCY</b><span id="w-ccy"></span></div>
          <div class="w-row" id="w-cty" style="display:none"><b class="w-h">COUNTRY</b><button class="w-c on" id="w-ctyb" title="Click to show all countries again"></button></div>
          <div class="w-row"><span class="w-seg" id="w-mode"><button data-m="news">NEWS</button><button data-m="cal">CALENDAR</button></span><span class="spacer"></span><span id="w-count" class="dim small"></span></div>
        </div>
        <div class="world-feed" id="w-feed"></div>
      </aside>`;
    stage = $('#w-stage'); cv = $('#w-cv'); ctx = cv.getContext('2d');
    glOk = G3.init($('#w-gl')); if (!glOk) $('#w-nogl').style.display = 'block'; else G3.ready.then(() => { buildPins(); renderFeed(); });
    $('#w-ctyb').onclick = clearCountry;
    hydrateIcons(root);
    $$('#w-tools button').forEach(b => b.onclick = () => toggleLayer(b.dataset.l));
    const setSp = v => { F.lapse = Math.max(0, v); save(); $('#w-spn').value = +F.lapse.toPrecision(4); $('#w-sp').value = F.lapse > 0 ? Math.log10(clamp(F.lapse, .1, 10000)) : -1; };
    $('#w-sp').oninput = e => setSp(Math.pow(10, +e.target.value)); $('#w-spn').onchange = e => setSp(+e.target.value || 0);
    $$('[data-sp]').forEach(b => b.onclick = () => setSp(+b.dataset.sp)); setSp(F.lapse);
    if (!LS.get('rod.wrot10')) { SETTINGS.set('wRot', 10); LS.set('rod.wrot10', 1); }
    $('#w-rot').max = 60; $('#w-rot').step = .5; $('#w-rot').value = cfg().wRot; $('#w-rotv').textContent = cfg().wRot + 'x'; $('#w-rot').oninput = e => { SETTINGS.set('wRot', +e.target.value); $('#w-rotv').textContent = (+e.target.value) + 'x'; };
    $('#w-tsec').value = cfg().wTourSecs; $('#w-tsec').onchange = e => { SETTINGS.set('wTourSecs', clamp(+e.target.value || 9, 2, 300)); tourAt = 0; };
    $('#w-zin').onclick = () => { tgt.z = clamp(tgt.z * 1.5, .8, 9); note(); };
    $('#w-zout').onclick = () => { tgt.z = clamp(tgt.z / 1.5, .8, 9); note(); };
    $('#w-home').onclick = () => { deselect(); flyTo(25 * RAD, cam.lon, 1, 1600); };
    $$('#w-mode button').forEach(b => b.onclick = () => { F.mode = b.dataset.m; save(); refreshUI(); });
    bindPointer(); renderFilters(); refreshUI();
    new ResizeObserver(resize).observe(stage);
    document.addEventListener('keydown', e => { if (active && e.key === 'Escape') deselect(); });
  }
  function toggleLayer(l) {
    const map = { news: 'wNews', planes: 'wPlanes', ships: 'wShips', term: 'wTerm' };
    if (l === 'panel') { F.hideSide = !F.hideSide; save(); sidePanel(); return; }
    if (l === 'tour') { SETTINGS.set('wTour', !cfg().wTour); tourPaused = false; }
    else SETTINGS.set(map[l], !cfg()[map[l]]);
    syncTools(); dirty = true; if (l === 'planes' || l === 'ships') ensureData(true);
  }
  function sidePanel() { root.classList.toggle('w-nopanel', !!F.hideSide); const b = $('#w-tools [data-l=panel]'); if (b) b.classList.toggle('on', !F.hideSide); setTimeout(resize, 60); }
  function syncTools() {
    const c = cfg(), m = { news: c.wNews, planes: c.wPlanes, ships: c.wShips, term: c.wTerm, tour: c.wTour };
    $$('#w-tools button').forEach(b => { if (b.dataset.l !== 'panel') b.classList.toggle('on', !!m[b.dataset.l]); }); sidePanel();
  }
  function note() { lastInteract = performance.now(); }

  // ------------------------------------------------------------------ size / camera
  function resize() {
    if (!stage) return;
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    size = { w, h, dpr }; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; if (glOk) G3.resize(w, h); dirty = true;
  }
  function basis() { if (glOk) G3.setCam(cam.lat, cam.lon, cam.z); }
  function proj(lat, lon, r) { return glOk ? G3.proj(lat, lon, r || 1) : [0, 0, -1, 0]; }   // radians -> [x, y, visible(1/-1)]
  function unproj(sx, sy) { return glOk ? G3.unproj(sx, sy) : null; }
  function flyTo(lat, lon, z, ms) {
    const dl = wrapPi(lon - cam.lon), dist = Math.hypot(dl * Math.cos(cam.lat), lat - cam.lat);
    fly = { t0: performance.now(), dur: ms || clamp(1400 + dist * 1500, 1600, 4200), a: { lat: cam.lat, lon: cam.lon, z: cam.z }, b: { lat, lon: cam.lon + dl, z: z || cam.z }, dip: clamp(dist * .5, 0, .6) };
    tgt.z = fly.b.z; vel = { x: 0, y: 0 };
  }

  // ------------------------------------------------------------------ pointer
  function bindPointer() {
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: 0 }; fly = null; vel = { x: 0, y: 0 }; note(); tourPaused = true; });
    cv.addEventListener('pointermove', e => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        const r = G3.pxPerRad(), k = 1 / Math.max(.35, Math.cos(cam.lat));
        const vx = -dx / r * k, vy = dy / r; cam.lon += vx; cam.lat = clamp(cam.lat + vy, -1.45, 1.45); vel = { x: vx, y: vy }; dirty = true; note();
      } else { const r = cv.getBoundingClientRect(); hoverAt(e.clientX - r.left, e.clientY - r.top); }
    });
    cv.addEventListener('pointerup', e => {
      const moved = drag ? drag.moved : 99; drag = null;
      if (moved < 4) { const r = cv.getBoundingClientRect(); clickAt(e.clientX - r.left, e.clientY - r.top); vel = { x: 0, y: 0 }; }
    });
    cv.addEventListener('pointerleave', () => { hover = null; $('#w-tip').style.display = 'none'; });
    cv.addEventListener('wheel', e => { e.preventDefault(); tgt.z = clamp(tgt.z * Math.exp(-e.deltaY * .0015), .8, 9); fly = null; note(); tourPaused = true; }, { passive: false });
    cv.addEventListener('dblclick', e => {
      const r = cv.getBoundingClientRect(), p = unproj(e.clientX - r.left, e.clientY - r.top);
      if (p) flyTo(p.lat, p.lon, clamp(cam.z * 1.9, .8, 9), 1500); note();
    });
  }
  function nearestPin(x, y, maxd) {
    let best = null, bd = maxd * maxd;
    for (const p of pins) { if (!p.sx) continue; const d = (p.sx - x) ** 2 + (p.sy - y) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  function hoverAt(x, y) {
    const p = nearestPin(x, y, 11), tip = $('#w-tip'); hover = p;
    const g = !p && glOk ? unproj(x, y) : null, ci = g ? G3.countryAt(g.lat / RAD, g.lon / RAD) : -1;
    if (ci !== hoverC) { hoverC = ci; G3.setHover(ci); }
    cv.style.cursor = p || ci >= 0 ? 'pointer' : 'grab';
    if (!p && ci >= 0) { const n = (F.mode === 'cal' ? cal : news).filter(i => i._cn === ci && passes(i)).length; tip.style.display = 'block'; tip.style.left = Math.min(x + 14, size.w - 200) + 'px'; tip.style.top = (y + 14) + 'px'; tip.innerHTML = `<b>${esc(G3.name(ci))}</b><br>${n} ${F.mode === 'cal' ? 'events' : 'news'} &middot; click to open`; return; }
    if (!p) { tip.style.display = 'none'; return; }
    const it = p.it; tip.style.display = 'block'; tip.style.left = Math.min(x + 14, size.w - 270) + 'px'; tip.style.top = (y + 14) + 'px';
    tip.innerHTML = `<b style="color:${IMP[it.impact].c}">${IMP[it.impact].n.toUpperCase()}</b> ${esc(it.ccy || '')} &middot; ${esc(it.place)}<br>${esc(it.title)}`;
  }
  function clickAt(x, y) {
    const p = nearestPin(x, y, 12); if (p) { select(p.it, true); return; }
    const g = unproj(x, y), ci = g ? G3.countryAt(g.lat / RAD, g.lon / RAD) : -1;
    if (ci >= 0) { if (ci === cIdx) { deselect(); clearCountry(); } else pickCountry(ci); } else { deselect(); clearCountry(); }
  }
  function countryItems(ci) { return (F.mode === 'cal' ? cal : news).filter(i => i._cn === ci && passes(i)).sort((a, b) => IMP[a.impact].rank - IMP[b.impact].rank || b.time - a.time); }
  function pickCountry(ci) {
    sel = null; markFeed(null); cIdx = ci; G3.setSelected(ci); tourPaused = true; note();
    const c = G3.centroid(ci); if (c) flyTo(c[0] * RAD, c[1] * RAD, clamp(5.5 / Math.max(6, c[2]) * 4, 1.5, 3.4), 1300);
    $('#w-cty').style.display = 'flex'; $('#w-ctyb').textContent = G3.name(ci) + '  \u00d7'; renderFeed(); popCountry(ci);
  }
  function clearCountry() { cIdx = -1; G3.setSelected(-1); const r = $('#w-cty'); if (r) r.style.display = 'none'; $('#w-pop').style.display = 'none'; renderFeed(); }
  function popCountry(ci) {
    const el = $('#w-pop'), items = countryItems(ci); el.style.display = 'block'; el.style.opacity = 1;
    el.innerHTML = `<button class="w-x" title="Close">x</button><div class="w-pk" style="color:#ffaa1e">COUNTRY</div><div class="w-pt">${esc(G3.name(ci))}</div><div class="w-pm">${items.length} ${F.mode === 'cal' ? 'events' : 'news'} here</div>` +
      (items.length ? '<div class="w-cl">' + items.slice(0, 6).map((it, i) => `<a data-i="${i}" style="--ic:${IMP[it.impact].c}"><i></i>${esc(it.title.length > 90 ? it.title.slice(0, 88) + '...' : it.title)}</a>`).join('') + '</div>' : '<div class="w-pm">Nothing from this country in the current feed. Try other folders / currencies.</div>');
    el.querySelector('.w-x').onclick = () => { deselect(); clearCountry(); };
    el.querySelectorAll('.w-cl a').forEach(a => a.onclick = () => select(items[+a.dataset.i], true));
  }

  // ------------------------------------------------------------------ selection
  const keyOf = it => it.kind + (it.link || '') + it.title + it.time;
  function select(it, fromMap) {
    const prev = sel; sel = it; tourPaused = true; note();
    const lat = it.lat * RAD, lon = it.lon * RAD; flyTo(lat, lon, Math.max(cam.z, 1.7), 0); startFlow(prev, it);
    pop(it); markFeed(it, true);
  }
  function deselect() { sel = null; if (cIdx < 0) $('#w-pop').style.display = 'none'; markFeed(null); }
  function pop(it) {
    const el = $('#w-pop'), t = new Date(it.time * 1000);
    el.style.display = 'block';
    el.innerHTML = `<button class="w-x" title="Close">x</button><div class="w-pk" style="color:${IMP[it.impact].c}">${IMP[it.impact].f} FOLDER &middot; ${IMP[it.impact].n.toUpperCase()}</div>
      <div class="w-pt">${esc(it.title)}</div><div class="w-pm">${esc(it.source || 'Economic calendar')} &middot; ${t.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} &middot; ${esc(it.place)}${it.ccy ? ' &middot; ' + esc(it.ccy) : ''}${it.geo_matched === false ? ' <i>(place guessed: default)</i>' : ''}</div>
      ${it.kind === 'cal' ? `<div class="w-pm">Forecast <b>${esc(it.forecast || '-')}</b> &middot; Previous <b>${esc(it.previous || '-')}</b> &middot; Actual <b>${esc(it.actual || '-')}</b></div>` : (it.link && it.link !== '#' ? `<a href="${esc(it.link)}" target="_blank" rel="noopener">Open article</a>` : '')}`;
    el.querySelector('.w-x').onclick = deselect;
  }

  // ------------------------------------------------------------------ data
  async function loadNews() {
    try {
      const [n, c] = await Promise.all([api('worldnews'), api('calendar')]);
      news = (n.items || []).map(x => ({ ...x, kind: 'news' })); st.newsDemo = !!n.demo; st.newsErr = n.ok ? '' : ('News feeds unreachable' + ((n.errors || []).length ? ': ' + n.errors.join(', ') : ''));
      cal = (c.events || []).map(x => ({ ...x, kind: 'cal', source: 'Economic calendar' })); st.calDemo = !!c.demo; if (!c.ok && !st.newsErr) st.newsErr = 'Calendar unreachable: ' + (c.error || '');
      st.updated.news = Date.now(); buildPins(); renderFeed(); renderFilters();
    } catch (e) { st.newsErr = 'News error: ' + e.message; }
    statusLine();
  }
  async function loadPlanes() {
    const c = cfg(); if (!c.wPlanes) return;
    try {
      const d = await api('planes?limit=' + (c.wMaxPlanes || 1500)); const now = performance.now(), old = new Map(planes.map(p => [p.id, p]));
      st.planesSrc = d.source || ''; st.planesSim = !!d.simulated; st.planesTotal = d.total || d.planes.length;
      planes = d.planes.map(a => {
        const p = { id: a[0], cs: a[1], lon: a[2] * RAD, lat: a[3] * RAD, alt: a[4], v: a[5] || 230, h: (a[6] || 0) * RAD, vt0: VT, sim: !!d.simulated };
        const o = old.get(p.id); if (o && o.dl != null) { p.fl = o.dl; p.fn = o.dn; p.bt = now; }
        return p;
      });
      st.updated.planes = Date.now();
    } catch (e) { st.planesSrc = 'Aircraft error: ' + e.message; }
    statusLine();
  }
  function ensureData(force) {
    const now = Date.now(), c = cfg();
    if (force || !st.updated.news || now - st.updated.news > (c.wRefresh || 5) * 60000) loadNews();
    if (c.wPlanes) { const every = st.planesSim || !st.updated.planes ? 120000 : 600000; if (force || !st.updated.planes || now - st.updated.planes > every) loadPlanes(); }
    if (c.wShips) startShips();
  }

  // ------------------------------------------------------------------ pins
  function buildPins() {
    const items = (F.mode === 'cal' ? cal : news), groups = {};
    pins = []; for (const it of news.concat(cal)) if (glOk && it._cn == null || (it._cn === -1 && G3.count)) it._cn = G3.countryAt(it.lat, it.lon);
    for (const it of items) {
      if (!passes(it)) continue;
      const k = Math.round(it.lat * 2) + ',' + Math.round(it.lon * 2), g = groups[k] = (groups[k] || 0) + 1, i = g - 1;
      const a = i * 2.39996, d = i === 0 ? 0 : .45 * Math.sqrt(i) + .3;
      pins.push({ it, lat: (it.lat + Math.sin(a) * d) * RAD, lon: (it.lon + Math.cos(a) * d / Math.max(.3, Math.cos(it.lat * RAD))) * RAD, sx: 0, sy: 0 });
      it._plat = pins[pins.length - 1].lat; it._plon = pins[pins.length - 1].lon;
    }
    chain = pins.slice().sort((x, y) => x.it.time - y.it.time).slice(-16); chain.forEach(p => p._g = null);
    dirty = true;
  }

  // ------------------------------------------------------------------ ships
  function startShips() {
    const key = (cfg().wAIS || '').trim();
    if (key && !aisSock && !st.aisFail) {
      try {
        aisSock = new WebSocket('wss://stream.aisstream.io/v0/stream'); st.aisMsg = 'connecting to aisstream.io...';
        const map = new Map();
        aisSock.onopen = () => aisSock.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[-90, -180], [90, 180]]], FilterMessageTypes: ['PositionReport'] }));
        aisSock.onmessage = ev => {
          try {
            const m = JSON.parse(ev.data); if (m.error) { st.aisMsg = 'aisstream error: ' + m.error; st.aisFail = true; aisSock.close(); return; }
            const pr = m.Message && m.Message.PositionReport, md = m.MetaData; if (!pr || !md) return;
            if (map.size > 2500 && !map.has(md.MMSI)) return;
            map.set(md.MMSI, { id: md.MMSI, name: (md.ShipName || '').trim(), lat: md.latitude * RAD, lon: md.longitude * RAD, v: (pr.Sog || 0) * .5144, h: ((pr.TrueHeading < 360 ? pr.TrueHeading : pr.Cog) || 0) * RAD, vt0: VT, real: true });
            st.aisMsg = 'live'; st.shipsSrc = 'REAL (aisstream.io)'; ships = [...map.values()];
          } catch (e) { }
        };
        aisSock.onerror = () => { st.aisMsg = 'aisstream refused the connection from the browser'; st.aisFail = true; };
        aisSock.onclose = () => { aisSock = null; if (!ships.some(s => s.real)) { st.shipsSrc = 'SIMULATED'; simShips(); } };
      } catch (e) { st.aisFail = true; }
    }
    if (!ships.length) simShips();
  }
  function simShips() {
    st.shipsSrc = 'SIMULATED (no AIS key)'; ships = [];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    LANES.forEach((ln, li) => {
      const segs = [], tot = ln.slice(1).reduce((a, p, i) => { const d = gcDist(ln[i], p); segs.push(d); return a + d; }, 0);
      const n = Math.round(clamp(tot / 220, 6, 22));
      for (let i = 0; i < n; i++) ships.push({ id: 'S' + li + '_' + i, lane: li, segs, tot, s: rnd() * tot, dir: rnd() < .5 ? 1 : -1, v: (7 + rnd() * 6), sim: true, name: '' });
    });
    dirty = true;
  }
  function gcDist(a, b) {   // km
    const la1 = a[0] * RAD, la2 = b[0] * RAD, dl = (b[1] - a[1]) * RAD;
    return 6371 * Math.acos(clamp(Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(dl), -1, 1));
  }
  function slerp(a, b, f) {   // [lat,lon] deg -> [lat,lon] rad
    const la1 = a[0] * RAD, lo1 = a[1] * RAD, la2 = b[0] * RAD, lo2 = b[1] * RAD;
    const d = Math.acos(clamp(Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(lo2 - lo1), -1, 1));
    if (d < 1e-6) return [la1, lo1];
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2), y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2), z = A * Math.sin(la1) + B * Math.sin(la2);
    return [Math.atan2(z, Math.hypot(x, y)), Math.atan2(y, x)];
  }
  function shipPos(s, now) {
    if (!s.sim) return deadReckon(s, VT);
    const dist = ((s.s + s.dir * s.v * VT / 1e6) % s.tot + s.tot) % s.tot;
    let acc = 0, i = 0; while (i < s.segs.length - 1 && acc + s.segs[i] < dist) acc += s.segs[i++];
    const ln = LANES[s.lane], f = s.segs[i] ? (dist - acc) / s.segs[i] : 0, p = slerp(ln[i], ln[i + 1], clamp(f, 0, 1)), q = slerp(ln[i], ln[i + 1], clamp(f + .01 * s.dir, 0, 1));
    return [p[0], p[1], Math.atan2(Math.sin(q[1] - p[1]) * Math.cos(q[0]), Math.cos(p[0]) * Math.sin(q[0]) - Math.sin(p[0]) * Math.cos(q[0]) * Math.cos(q[1] - p[1]))];
  }
  function deadReckon(o, vt) {
    const d = (o.v * ((vt - o.vt0) / 1000)) / 6371000, sl = Math.sin(o.lat), cl = Math.cos(o.lat);
    const lat = Math.asin(clamp(sl * Math.cos(d) + cl * Math.sin(d) * Math.cos(o.h), -1, 1));
    const lon = o.lon + Math.atan2(Math.sin(o.h) * Math.sin(d) * cl, Math.cos(d) - sl * Math.sin(lat));
    return [lat, lon, o.h];
  }

  // ------------------------------------------------------------------ sun
  function sunVec() {
    const d = new Date(), doy = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, dec = -23.44 * RAD * Math.cos(TAU * (doy + 10) / 365);
    const utc = d.getUTCHours() + d.getUTCMinutes() / 60, lon = -(utc - 12) * 15 * RAD;
    return [Math.cos(dec) * Math.cos(lon), Math.cos(dec) * Math.sin(lon), Math.sin(dec)];
  }

  // ------------------------------------------------------------------ main frame
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!active || !size.w) return;
    const dt = Math.min(.1, (t - (lastT || t)) / 1000); lastT = t; const c = cfg();
    // camera
    if (fly) {
      const k = clamp((t - fly.t0) / fly.dur, 0, 1), e = ease(k);
      cam.lat = lerp(fly.a.lat, fly.b.lat, e); cam.lon = lerp(fly.a.lon, fly.b.lon, e); cam.z = Math.max(.8, lerp(fly.a.z, fly.b.z, e) - fly.dip * Math.sin(Math.PI * k));
      if (k >= 1) { fly = null; cam.z = tgt.z; } dirty = true;
    } else {
      if (Math.abs(tgt.z - cam.z) > .0005) { cam.z += (tgt.z - cam.z) * (1 - Math.exp(-dt * 7)); dirty = true; }
      if (!drag) {
        if (Math.abs(vel.x) + Math.abs(vel.y) > 1e-5) { cam.lon += vel.x; cam.lat = clamp(cam.lat + vel.y, -1.45, 1.45); vel.x *= .93; vel.y *= .93; dirty = true; }
        else if (c.wRot > 0 && cIdx < 0 && !(sel && c.wTour) && (t - lastInteract > 2500)) { cam.lon += c.wRot * 1.4 * RAD * dt; dirty = true; }
      }
    }
    basis();
    const now = performance.now(); VT += dt * 1000 * F.lapse;
    if (glOk) G3.render(sunVec(), c.wTerm !== false); dirty = false;
    paint(now, t, c);
    tour(now, c);
  }

  function paint(now, t, c) {
    const W = size.w, H = size.h, dpr = size.dpr, r = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (c.wGrid) graticule(r);
    // city labels
    if (c.wLabels !== false && cam.z > 1.35) {
      ctx.font = '600 10px ' + css('--ui'); ctx.textBaseline = 'middle';
      for (const h of HUBS) { const p = proj(h[1] * RAD, h[2] * RAD); if (p[2] < .1) continue; ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillText(h[0], p[0] + 6, p[1]); }
    }
    // ships and planes: one path each (fast even with thousands)
    const glyph = (path, p, ang, k, pts) => { const ca = Math.cos(ang), sa = Math.sin(ang); let first = true; for (const [x, y] of pts) { const X = p[0] + (x * ca - y * sa) * k, Y = p[1] + (x * sa + y * ca) * k; first ? path.moveTo(X, Y) : path.lineTo(X, Y); first = false; } path.closePath(); };
    const SHIP = [[1.3, 0], [-1, .7], [-.6, 0], [-1, -.7]], PLANE = [[1.4, 0], [.3, .3], [-.6, 1.2], [-.85, 1.2], [-.3, .0], [-.5, .35], [-.25, 0], [-.5, -.35], [-.3, 0], [-.85, -1.2], [-.6, -1.2], [.3, -.3]];
    const head = (pos, h) => proj(pos[0] + Math.cos(h) * .01, pos[1] + Math.sin(h) * .01 / Math.max(.2, Math.cos(pos[0])), 1.006);
    if (c.wShips && ships.length) {
      const k = clamp(1.2 + cam.z * .9, 2, 6), path = new Path2D();
      for (const s of ships) { const pos = shipPos(s, now), p = proj(pos[0], pos[1], 1.001); if (p[2] < .05) continue; s.dl = pos[0]; s.dn = pos[1]; const q = head(pos, pos[2]); glyph(path, p, Math.atan2(q[1] - p[1], q[0] - p[0]), k, SHIP); }
      ctx.fillStyle = 'rgba(80,220,230,.95)'; ctx.fill(path);
    }
    if (c.wPlanes && planes.length) {
      const k = clamp(1.4 + cam.z * 1.0, 2.2, 7), path = new Path2D(), trail = new Path2D(), tl = k * 3;
      for (const a of planes) {
        let pos = deadReckon(a, VT);
        if (a.bt != null) { const kk = clamp((now - a.bt) / 3000, 0, 1); if (kk >= 1) a.bt = null; else { const e = ease(kk); pos = [lerp(a.fl, pos[0], e), a.fn + wrapPi(pos[1] - a.fn) * e, pos[2]]; } }
        a.dl = pos[0]; a.dn = pos[1]; const p = proj(pos[0], pos[1], 1.012); if (p[2] < 0) continue;
        const q = head(pos, a.h), ang = Math.atan2(q[1] - p[1], q[0] - p[0]); glyph(path, p, ang, k, PLANE);
        if (cam.z > 1.3) { trail.moveTo(p[0] - Math.cos(ang) * tl, p[1] - Math.sin(ang) * tl); trail.lineTo(p[0], p[1]); }
      }
      if (cam.z > 1.3) { ctx.strokeStyle = 'rgba(255,200,90,.4)'; ctx.lineWidth = 1; ctx.stroke(trail); }
      ctx.fillStyle = '#ffd36b'; ctx.fill(path);
    }
    if (c.wNews !== false) drawFlows(t);
    // arcs from the selected item to others with the same currency
    if (sel && c.wNews !== false && sel._plat != null) {
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.28)';
      let n = 0; for (const p of pins) { if (p.it === sel || !p.it.ccy || p.it.ccy !== sel.ccy || n > 7) continue; n++; arc(sel._plat, sel._plon, p.lat, p.lon); }
    }
    // pins
    if (c.wNews !== false) {
      for (const p of pins) {
        const q = proj(p.lat, p.lon, 1.004); if (q[2] < 0) { p.sx = 0; continue; }
        p.sx = q[0]; p.sy = q[1]; const it = p.it, col = IMP[it.impact].c, rad = (it.impact === 'high' ? 4.6 : it.impact === 'medium' ? 4 : 3.4) * clamp(.8 + cam.z * .18, 1, 1.7);
        const age = (Date.now() / 1000 - it.time) / 3600, fresh = age < 4 || (it.kind === 'cal' && Math.abs(age) < 3);
        if (fresh) { const ph = ((t / 1600) + (it.time % 7) / 7) % 1; ctx.strokeStyle = col; ctx.globalAlpha = (1 - ph) * .7; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(q[0], q[1], rad + ph * 14, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
        ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 1.2; ctx.beginPath();
        if (it.kind === 'cal') ctx.rect(q[0] - rad, q[1] - rad, rad * 2, rad * 2); else ctx.arc(q[0], q[1], rad, 0, TAU);
        ctx.fill(); ctx.stroke();
        if (it === sel || p === hover) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], rad + 5, 0, TAU); ctx.stroke(); }
      }
    }
    // popup follows the selected marker on screen
    if (sel && sel._plat != null) {
      const q = proj(sel._plat, sel._plon, 1.004), el = $('#w-pop');
      if (q[2] > 0) { el.style.opacity = 1; } else el.style.opacity = .5;
    }
  }
  // ---- news travelling between places: lifted great-circle arcs, moving light packets, headline chip on the tour comet
  const vec = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  function arcPoint(A, B, d, f, lift) {
    const sd = Math.sin(d) || 1e-9, a = Math.sin((1 - f) * d) / sd, b = Math.sin(f * d) / sd, k = 1 + lift * Math.sin(Math.PI * f) * Math.min(1, d / 1.3);
    return [(A[0] * a + B[0] * b) * k, (A[1] * a + B[1] * b) * k, (A[2] * a + B[2] * b) * k, 0];
  }
  function projV(v) { return glOk ? G3.projV3(v[0], v[2], -v[1]) : [0, 0, -1, 0]; }
  function flowGeom(a, b) { const A = vec(a[0], a[1]), B = vec(b[0], b[1]), d = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1)); return { A, B, d }; }
  function drawArcPath(g, f0, f1, n) {
    ctx.beginPath(); let on = false;
    for (let i = 0; i <= n; i++) { const f = lerp(f0, f1, i / n), q = projV(arcPoint(g.A, g.B, g.d, f, .28)); const vis = q[2] > 0; if (vis) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false; }
    ctx.stroke();
  }
  function glow(x, y, rad, col) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, '#fff'); g.addColorStop(.25, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
  }
  function drawFlows(t) {
    ctx.save(); ctx.lineCap = 'round';
    // steady stream: older news -> newer news (chronological chain), packets travelling along each link
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i], b = chain[i + 1]; if (a.lat === b.lat && a.lon === b.lon) continue;
      const g = a._g || (a._g = flowGeom([a.lat, a.lon], [b.lat, b.lon])), col = IMP[b.it.impact].c;
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(160,200,255,.20)'; ctx.setLineDash([2, 5]); drawArcPath(g, 0, 1, 36); ctx.setLineDash([]);
      for (let k = 0; k < 2; k++) {
        const u = ((t / 3200) + i * .21 + k * .5) % 1, q = projV(arcPoint(g.A, g.B, g.d, u, .28)); if (q[2] < 0) continue;
        ctx.strokeStyle = col; ctx.globalAlpha = .55; ctx.lineWidth = 2; drawArcPath(g, Math.max(0, u - .07), u, 8); ctx.globalAlpha = 1; glow(q[0], q[1], 7, col);
      }
    }
    // tour comet: bright packet with headline chip, flying from the previous place to the next one
    flows = flows.filter(f => t < f.t0 + f.dur + 2600);
    for (const f of flows) {
      const k = clamp((t - f.t0) / f.dur, 0, 1), e = ease(k), fade = t > f.t0 + f.dur ? 1 - (t - f.t0 - f.dur) / 2600 : 1;
      ctx.globalAlpha = fade * .9; ctx.lineWidth = 2.4; ctx.strokeStyle = f.col; drawArcPath(f.g, 0, e, 48); ctx.globalAlpha = fade * .25; ctx.lineWidth = 1; drawArcPath(f.g, 0, 1, 48); ctx.globalAlpha = 1;
      if (k < 1) {
        const q = projV(arcPoint(f.g.A, f.g.B, f.g.d, e, .28)); if (q[2] > 0) {
          glow(q[0], q[1], 16, f.col); ctx.font = '600 11px ' + css('--ui'); const txt = f.title.length > 54 ? f.title.slice(0, 52) + '...' : f.title, w = ctx.measureText(txt).width + 14;
          const bx = clamp(q[0] + 14, 6, size.w - w - 6), by = clamp(q[1] - 28, 6, size.h - 30); ctx.fillStyle = 'rgba(8,12,18,.88)'; ctx.strokeStyle = f.col; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(bx, by, w, 22, 11); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + 7, by + 11);
        }
      }
    }
    ctx.restore();
  }
  function startFlow(prev, it) {
    if (!prev || prev._plat == null || it._plat == null || (prev.lat === it.lat && prev.lon === it.lon)) return;
    flows.push({ g: flowGeom([prev._plat, prev._plon], [it._plat, it._plon]), t0: performance.now(), dur: fly ? fly.dur : 2600, col: IMP[it.impact].c, title: it.title });
  }
  function arc(la1, lo1, la2, lo2) {
    ctx.beginPath(); let on = false;
    for (let i = 0; i <= 28; i++) {
      const p = slerp([la1 / RAD, lo1 / RAD], [la2 / RAD, lo2 / RAD], i / 28), q = proj(p[0], p[1]);
      if (q[2] > .03) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false;
    }
    ctx.stroke();
  }
  function graticule(r) {
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = .6;
    for (let la = -60; la <= 60; la += 30) { ctx.beginPath(); let on = false; for (let lo = -180; lo <= 180; lo += 4) { const q = proj(la * RAD, lo * RAD); if (q[2] > 0) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false; } ctx.stroke(); }
    for (let lo = -180; lo < 180; lo += 30) { ctx.beginPath(); let on = false; for (let la = -90; la <= 90; la += 4) { const q = proj(la * RAD, lo * RAD); if (q[2] > 0) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false; } ctx.stroke(); }
  }

  // ------------------------------------------------------------------ tour
  function tour(now, c) {
    if (!c.wTour) return;
    if (tourPaused) { if (performance.now() - lastInteract > 9000 && !drag) { tourPaused = false; tourAt = 0; } else return; }
    if (now < tourAt || fly) return;
    const list = pins.map(p => p.it).sort((a, b) => IMP[a.impact].rank - IMP[b.impact].rank || b.time - a.time).slice(0, 14);
    if (!list.length) return;
    tourI = (tourI + 1) % list.length; const it = list[tourI];
    const prev = sel; sel = it; flyTo(it.lat * RAD, it.lon * RAD, 1.9, 0); startFlow(prev, it); pop(it); markFeed(it, true);
    tourAt = now + (c.wTourSecs || 9) * 1000 + 2200;
  }

  // ------------------------------------------------------------------ feed + filters
  const folder = c => `<svg viewBox="0 0 24 24" width="14" height="14" fill="${c}" stroke="none"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
  function renderFilters() {
    const all = F.mode === 'cal' ? cal : news, cnt = {}; all.forEach(i => cnt[i.impact] = (cnt[i.impact] || 0) + 1);
    $('#w-imp').innerHTML = Object.keys(IMP).map(k => `<button class="w-imp ${F.imp[k] !== false ? 'on' : ''}" data-k="${k}" title="${IMP[k].f} folder: ${IMP[k].n}${k === 'holiday' ? ' (bank holidays)' : ''}" style="--ic:${IMP[k].c}">${folder(IMP[k].c)}<span>${IMP[k].f}</span><em>${cnt[k] || 0}</em></button>`).join('');
    $('#w-ccy').innerHTML = `<button class="w-c ${F.ccy.length ? '' : 'on'}" data-c="ALL">ALL</button>` + [...CCYS, 'OTHER'].map(k => `<button class="w-c ${F.ccy.includes(k) ? 'on' : ''}" data-c="${k}">${k}</button>`).join('');
    $$('#w-imp .w-imp').forEach(b => b.onclick = () => { F.imp[b.dataset.k] = !(F.imp[b.dataset.k] !== false); save(); refreshUI(); });
    $$('#w-ccy .w-c').forEach(b => b.onclick = () => {
      const k = b.dataset.c; if (k === 'ALL') F.ccy = []; else F.ccy = F.ccy.includes(k) ? F.ccy.filter(x => x !== k) : [...F.ccy, k]; save(); refreshUI();
    });
    $$('#w-mode button').forEach(b => b.classList.toggle('on', b.dataset.m === F.mode));
  }
  function refreshUI() { if (sel && !passes(sel)) deselect(); buildPins(); renderFilters(); renderFeed(); syncTools(); statusLine(); }
  const ago = ts => { const s = Date.now() / 1000 - ts; if (s < 0) { const m = -s / 60; return 'in ' + (m < 90 ? Math.round(m) + 'm' : m < 2880 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'); } return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
  const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  function renderFeed() {
    const feed = $('#w-feed'); if (!feed) return;
    const t0 = new Date().setHours(0, 0, 0, 0) / 1000;   // calendar starts at TODAY (earlier days are hidden, later days are below: scroll down)
    const items = (F.mode === 'cal' ? cal.filter(i => i.time >= t0) : news).filter(passes).filter(i => cIdx < 0 || i._cn === cIdx);
    $('#w-count').textContent = items.length + ' shown';
    if (!items.length) { feed.innerHTML = `<div class="note">${(F.mode === 'cal' ? cal : news).length ? 'Nothing matches the folders / currencies you selected.' : (st.newsErr || 'Loading...')}</div>`; return; }
    let h = '';
    if (F.mode === 'news') {
      h = (st.newsDemo ? '<div class="w-demo">DEMO headlines and pictures (synthetic). Real news loads when you run without --demo.</div>' : '') + (st.newsErr ? `<div class="w-demo">${esc(st.newsErr)}</div>` : '');
      h += items.slice(0, 90).map((it, i) => `<article class="w-card" data-i="${i}" data-k="${esc(keyOf(it))}" style="--ic:${IMP[it.impact].c}">
        <div class="w-ph" style="background:linear-gradient(135deg,hsl(${hue(it.source || 'x')},45%,26%),hsl(${(hue(it.source || 'x') + 50) % 360},50%,14%))"><span>${esc((it.source || '').slice(0, 14))}</span>${it.image ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(it.image)}" alt="" onerror="this.remove()">` : ''}<i class="w-badge" style="background:${IMP[it.impact].c}">${IMP[it.impact].n.toUpperCase()}</i></div>
        <div class="w-bd"><div class="w-ti">${esc(it.title)}</div><div class="w-mt"><span>${esc(it.source)}</span><span>${ago(it.time)}</span><span class="w-pl">${esc(it.place)}</span><span class="w-cc">${esc(it.ccy || '')}</span></div></div></article>`).join('');
    } else {
      const day = ts => { const d = new Date(ts * 1000), t0 = new Date(); t0.setHours(0, 0, 0, 0); const k = Math.round((new Date(d).setHours(0, 0, 0, 0) - t0) / 864e5); return k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : k === -1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }); };
      let last = '';
      h = (st.calDemo ? '<div class="w-demo">DEMO calendar (synthetic).</div>' : '');
      h += items.map((it, i) => { const d = day(it.time), hd = d !== last ? `<div class="w-day">${d}</div>` : ''; last = d; const past = it.time * 1000 < Date.now() - 36e5;
        return hd + `<article class="w-ev ${past ? 'past' : ''}" data-i="${i}" data-k="${esc(keyOf(it))}" style="--ic:${IMP[it.impact].c}"><span class="w-tm">${new Date(it.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>${folder(IMP[it.impact].c)}<span class="w-cc">${esc(it.ccy)}</span><span class="w-et">${esc(it.title)}</span><span class="w-fp">${it.actual ? 'A ' + esc(it.actual) + ' ' : ''}${it.forecast ? 'F ' + esc(it.forecast) : ''}${it.previous ? ' P ' + esc(it.previous) : ''}</span></article>`; }).join('');
    }
    const keepTop = feed.scrollTop; feed.innerHTML = h;
    const arr = items.slice(0, 90);
    $$('#w-feed [data-k]').forEach(el => { el.onclick = () => { const it = arr[+el.dataset.i]; if (it) select(it); }; });
    if (F.mode === 'cal') { feed.scrollTop = feed.dataset.m === 'cal' ? keepTop : 0; } feed.dataset.m = F.mode;
    if (sel) markFeed(sel, false);
  }
  function markFeed(it, scroll) {
    $$('#w-feed [data-k]').forEach(el => el.classList.toggle('sel', !!it && el.dataset.k === keyOf(it)));
    if (it && scroll) { const el = $('#w-feed .sel'); if (el) { const f = $('#w-feed'); f.scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: 'smooth' }); } }
  }
  function statusLine() {
    const el = $('#w-status'); if (!el) return; const c = cfg(), bits = [];
    if (c.wNews !== false) bits.push(`${pins.length} ${F.mode === 'cal' ? 'events' : 'news'} on map${st.newsDemo ? ' (DEMO)' : ''}`);
    if (c.wPlanes) bits.push(st.planesSrc ? `${planes.length} planes${st.planesTotal > planes.length ? ' of ' + st.planesTotal : ''} &middot; ${esc(st.planesSrc)}` : 'planes loading...');
    if (c.wShips) bits.push(`${ships.length} ships &middot; ${esc(st.shipsSrc)}${st.aisMsg && st.aisMsg !== 'live' ? ' (' + esc(st.aisMsg) + ')' : ''}`);
    if (F.lapse > 1 || st.planesSim) bits.push('motion sped up');
    el.innerHTML = bits.join(' &nbsp;|&nbsp; ');
  }

  // ------------------------------------------------------------------ lifecycle
  function show() {
    build(); active = true; syncTools(); resize(); ensureData(false); statusLine(); lastT = 0; dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function hide() { active = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  setInterval(() => { if (active && !document.hidden) { ensureData(false); statusLine(); } }, 20000);
  return { show, hide, get active() { return active; }, select, dirty() { dirty = true; } };
})();
