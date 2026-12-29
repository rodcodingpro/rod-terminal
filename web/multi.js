/* Multi-chart layout: each pane is the same chart in its own frame (solo mode). */
const MC = (() => {
  const LAY = {
    1: { n: 1, label: '1 chart', cols: '1fr', rows: '1fr', d: '<rect x="2" y="2" width="30" height="22" rx="2"/>' },
    '3r': { n: 3, label: '2 + 1 big', cols: '1fr 1fr', rows: '1fr 1fr', d: '<rect x="2" y="2" width="14" height="10" rx="2"/><rect x="2" y="14" width="14" height="10" rx="2"/><rect x="18" y="2" width="14" height="22" rx="2"/>', big: 'grid-row:1/3;grid-column:2' },
    '2h': { n: 2, label: '2 side by side', cols: '1fr 1fr', rows: '1fr', d: '<rect x="2" y="2" width="14" height="22" rx="2"/><rect x="18" y="2" width="14" height="22" rx="2"/>' },
    '2v': { n: 2, label: '2 stacked', cols: '1fr', rows: '1fr 1fr', d: '<rect x="2" y="2" width="30" height="10" rx="2"/><rect x="2" y="14" width="30" height="10" rx="2"/>' },
    '3': { n: 3, label: '1 big + 2', cols: '2fr 1fr', rows: '1fr 1fr', d: '<rect x="2" y="2" width="18" height="22" rx="2"/><rect x="22" y="2" width="10" height="10" rx="2"/><rect x="22" y="14" width="10" height="10" rx="2"/>', big: 'grid-row:1/3' },
    '4': { n: 4, label: '4 grid', cols: '1fr 1fr', rows: '1fr 1fr', d: '<rect x="2" y="2" width="14" height="10" rx="2"/><rect x="18" y="2" width="14" height="10" rx="2"/><rect x="2" y="14" width="14" height="10" rx="2"/><rect x="18" y="14" width="14" height="10" rx="2"/>' },
    '4h': { n: 4, label: '4 in a row', cols: '1fr 1fr 1fr 1fr', rows: '1fr', d: '<rect x="2" y="2" width="6.5" height="22" rx="1.5"/><rect x="10" y="2" width="6.5" height="22" rx="1.5"/><rect x="18" y="2" width="6.5" height="22" rx="1.5"/><rect x="26" y="2" width="6.5" height="22" rx="1.5"/>' },
    '4v': { n: 4, label: '4 stacked', cols: '1fr', rows: '1fr 1fr 1fr 1fr', d: '<rect x="2" y="2" width="30" height="4.5" rx="1.5"/><rect x="2" y="8" width="30" height="4.5" rx="1.5"/><rect x="2" y="14" width="30" height="4.5" rx="1.5"/><rect x="2" y="20" width="30" height="4.5" rx="1.5"/>' },
  };
  const DEF = ['NQ=F', 'ES=F', 'YM=F', 'RTY=F'], TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
  let st = Object.assign({ lay: '1', panes: [] }, LS.get('rod.mc', {}));
  const save = () => LS.set('rod.mc', st);
  // every chart has its own id, so its indicators are saved apart from the other charts (it starts with a copy of the main chart's)
  const indKey = p => 'qt.inds.' + p.id;
  const giveId = p => { if (p.id) return; p.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); const v = LS.get('qt.inds', null); if (v) LS.set(indKey(p), v); };
  const forget = p => { if (p && p.id) try { localStorage.removeItem(indKey(p)); } catch (e) { } };
  const url = p => `?solo=1&s=${encodeURIComponent(p.s)}&tf=${p.tf}&pid=${p.id}`;
  let act = 0;   // which pane the top buttons (INDICATORS, REPLAY, LEVELS, RESET) talk to
  const pcw = () => { if (st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on')) return PC; const f = document.querySelector(`.mc-pane[data-i="${act}"] iframe`); try { return (f && f.contentWindow && f.contentWindow.eval('typeof PC!=="undefined"?PC:null')) || PC; } catch (e) { return PC; } };
  const mark = () => { document.querySelectorAll('.mc-pane').forEach(p => p.classList.toggle('act', +p.dataset.i === act)); if (window.mcActive) window.mcActive(); };
  function menu(btn) {
    document.querySelectorAll('.mc-menu').forEach(m => m.remove());
    const m = document.createElement('div'); m.className = 'mc-menu'; const r = btn.getBoundingClientRect(); m.style.top = r.bottom + 4 + 'px'; m.style.right = Math.max(8, innerWidth - r.right) + 'px';
    m.innerHTML = Object.entries(LAY).map(([k, v]) => `<button class="cbtn ${st.lay === k ? 'on' : ''}" data-l="${k}"><svg viewBox="0 0 34 26" fill="currentColor" fill-opacity=".35" stroke="currentColor">${v.d}</svg>${v.label}</button>`).join('');
    m.onclick = e => { const b = e.target.closest('button'); if (b) { setLayout(b.dataset.l); m.remove(); } };
    document.body.appendChild(m); setTimeout(() => document.addEventListener('click', function f(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', f); } }), 0);
  }
  function setLayout(k) {
    st.lay = k; const n = LAY[k].n; while (st.panes.length < n) st.panes.push({ s: st.panes.length ? DEF[st.panes.length % 4] : (window.S ? S.sym : 'NQ=F'), tf: window.S ? S.iv : '5m' });
    st.panes.splice(n).forEach(forget); if (k !== '1' && st.panes[0] && !st.panes[0].s) st.panes[0].s = S.sym; save(); render();
  }
  function render() {
    const host = document.getElementById('mc'), pc = document.getElementById('p-chart'), L = LAY[st.lay], btn = document.getElementById('btn-layout');
    if (!L || st.lay === '1') { pc.classList.remove('mc-on'); host.innerHTML = ''; btn && btn.classList.remove('on'); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); return; }
    pc.classList.add('mc-on'); btn && btn.classList.add('on');
    host.style.gridTemplateColumns = L.cols; host.style.gridTemplateRows = L.rows;
    st.panes.forEach(p => { p.s = realSym(p.s); giveId(p); }); save();
    host.innerHTML = st.panes.slice(0, L.n).map((p, i) => `<div class="mc-pane" data-i="${i}" ${L.big && i === 0 ? `style="${L.big}"` : ''}><div class="mc-h"><input value="${p.s}" spellcheck="false" title="Type a symbol and press Enter">${TFS.map(t => `<button class="mini ${p.tf === t ? 'on' : ''}" data-tf="${t}">${t}</button>`).join('')}<button class="mini x" data-x="1" title="Close this chart">x</button></div><iframe src="${url(p)}"></iframe></div>`).join('');
    if (act >= L.n) act = 0; mark();
  }
  // this chart is still starting: load only this one again with the new choice (the others stay as they are)
  function reload(i) { const p = st.panes[i], f = document.querySelector(`.mc-pane[data-i="${i}"] iframe`); if (p && f) f.src = url(p); }
  function init() {
    document.getElementById('btn-layout').onclick = e => { e.stopPropagation(); menu(e.currentTarget); };
    const host = document.getElementById('mc');
    host.addEventListener('load', e => { const f = e.target, pn = f.closest && f.closest('.mc-pane'); if (!pn || f.tagName !== 'IFRAME') return; const i = +pn.dataset.i; const go = () => { if (act !== i) { act = i; mark(); } }; try { ['mousedown'].forEach(ev => f.contentWindow.document.addEventListener(ev, go, { passive: true, capture: true })); } catch (x) { } }, true);
    window.addEventListener('blur', () => { const f = document.activeElement; const pn = f && f.closest && f.closest('.mc-pane'); if (pn && +pn.dataset.i !== act) { act = +pn.dataset.i; mark(); } });
    host.addEventListener('keydown', e => { const inp = e.target.closest('.mc-h input'); if (inp && e.key === 'Enter') { const pn = inp.closest('.mc-pane'), i = +pn.dataset.i, s = realSym(inp.value); if (!s) return; inp.value = s; st.panes[i].s = s; save(); try { pn.querySelector('iframe').contentWindow.setSymbol(s); } catch (x) { reload(i); } } });
    host.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const pn = b.closest('.mc-pane'), i = +pn.dataset.i;
      if (b.dataset.tf) { st.panes[i].tf = b.dataset.tf; save(); pn.querySelectorAll('[data-tf]').forEach(x => x.classList.toggle('on', x === b)); try { pn.querySelector('iframe').contentWindow.setTF(b.dataset.tf); } catch (x) { reload(i); } }
      else if (b.dataset.x) { st.panes.splice(i, 1).forEach(forget); const n = st.panes.length; st.lay = n >= 4 ? '4' : n === 3 ? '3' : n === 2 ? '2h' : '1'; save(); render(); } });
    if (!document.body.classList.contains('solo')) render();
  }
  // top-bar symbol box / watchlist click: with several charts it changes ONLY the selected chart (the one with the green border)
  function onTop(s) {
    if (st.lay === '1' || !document.getElementById('p-chart').classList.contains('mc-on') || window.__symSync) return false;
    const i = Math.min(act, st.panes.length - 1), pn = document.querySelector(`.mc-pane[data-i="${i}"]`); if (!pn || !st.panes[i]) return false;
    st.panes[i].s = s; save(); const inp = pn.querySelector('.mc-h input'); if (inp) inp.value = s;
    try { pn.querySelector('iframe').contentWindow.setSymbol(s); } catch (x) { reload(i); } return true;
  }
  return { init, setLayout, pcw, onTop };
})();
if (!new URLSearchParams(location.search).get('solo')) window.addEventListener('load', () => MC.init());
