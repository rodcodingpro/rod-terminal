/* MARKET BOARD: 50+ readings (trend, momentum, volatility, statistics, seasonality, cross-asset) with a signal each, plus key levels.
   Readings describe the past. They are not predictions and not advice. */
const BOARD = (() => {
  const st = { tf: LS.get('rod.bd.tf', 'd'), group: 'All', sig: 'All', q: '', open: new Set(), data: {}, key: '' };
  const SIG = { 1: ['BULL', 'buy'], '-1': ['BEAR', 'sell'], 0: ['-', 'wait'] };
  const gcol = s => s > .25 ? 'var(--green)' : s < -.25 ? 'var(--red)' : 'var(--amber)';
  async function load(force) {
    const key = S.sym + '|' + st.tf; if (!force && st.data[key] && Date.now() - st.data[key].t < 120000) return st.data[key].d;
    const d = await api(`board?s=${encodeURIComponent(S.sym)}&tf=${st.tf}`); st.data[key] = { t: Date.now(), d }; return d;
  }
  async function tab(force) {
    const body = $('#bd-body'); if (!body) return; body.innerHTML = '<div class="note">Computing 50+ readings...</div>'; let d; const sym = S.sym, tf = st.tf, old = () => sym !== S.sym || tf !== st.tf;   // old: you moved to another chart while this was loading
    try { d = await load(force); } catch (e) { if (old()) return; body.innerHTML = `<div class="note">Board error: ${e.message}</div>`; return; }
    if (old()) return;
    if (!d.ok) { body.innerHTML = `<div class="note">${S.sym}: ${d.error || 'no data'}</div>`; return; }
    st.key = S.sym + '|' + st.tf; render(d);
  }
  function render(d) {
    const body = $('#bd-body'), o = d.overall, groups = Object.keys(d.groups).filter(g => d.groups[g].n);
    const rows = d.rows.filter(r => (st.group === 'All' || r.group === st.group) && (st.sig === 'All' || String(r.signal) === st.sig) && (!st.q || (r.name + ' ' + r.note + ' ' + r.value).toLowerCase().includes(st.q)));
    const val = r => r.value == null ? '-' : typeof r.value === 'number' ? (Math.abs(r.value) >= 100 ? r.value.toFixed(1) : Math.abs(r.value) >= 1 ? r.value.toFixed(2) : r.value.toFixed(3)) : r.value;
    const tbl = rows.map((r, i) => { const [t, c] = SIG[r.signal], id = r.group + r.name; return `<tr class="bd-r" data-id="${id}"><td class="l dim">${r.group}</td><td class="l"><b>${r.name}</b></td><td>${val(r)}</td><td><span class="tg ${c}">${t}</span></td></tr>${st.open.has(id) ? `<tr class="bd-n"><td colspan="4" class="l dim">${r.note}</td></tr>` : ''}`; }).join('');
    const lv = d.levels.slice().sort((a, b) => b.price - a.price), dec = d.last >= 1000 ? 1 : 2;
    const lvr = lv.map(x => `<tr class="${x.name === 'Last close' ? 'act' : ''}" data-p="${x.price}"><td class="l">${x.name}</td><td><b>${fmt(x.price, dec)}</b></td><td class="${x.price >= d.last ? 'up' : 'down'}">${((x.price / d.last - 1) * 100).toFixed(2)}%</td></tr>`).join('');
    body.innerHTML = `
      <div class="sg-head"><div class="sg-verdict ${o.label === 'BULLISH' ? 'buy' : o.label === 'BEARISH' ? 'sell' : 'wait'}">${S.sym} board: ${o.label} lean (${o.bull} bullish vs ${o.bear} bearish readings)</div>
        <span class="dim small">${st.tf === 'd' ? 'daily bars, 10 years' : 'hourly bars, 2 years'} &middot; as of ${d.asof.slice(0, 16)} &middot; ${o.n} readings</span><span class="spacer"></span>
        <select id="bd-tf"><option value="d" ${st.tf === 'd' ? 'selected' : ''}>Daily</option><option value="h" ${st.tf === 'h' ? 'selected' : ''}>Hourly</option></select> <button class="mini" id="bd-ref"><span data-ic="refresh" data-sz="12"></span> refresh</button></div>
      <div class="tiles bd-tiles">${groups.map(g => { const x = d.groups[g]; return `<div class="tile bd-g ${st.group === g ? 'sel' : ''}" data-g="${g}"><small>${g.toUpperCase()}</small><b style="color:${gcol(x.score)}">${x.bull + x.bear ? (x.score > 0 ? '+' : '') + (x.score * 100).toFixed(0) : '-'}</b><span>${x.bull} bull / ${x.bear} bear &middot; ${x.n} readings</span></div>`; }).join('')}</div>
      <div class="controls bd-ctl"><span class="dim small">Group</span> <span id="bd-gr"><button data-g="All" class="${st.group === 'All' ? 'on' : ''}">ALL</button>${groups.map(g => `<button data-g="${g}" class="${st.group === g ? 'on' : ''}">${g.toUpperCase()}</button>`).join('')}</span>
        <span class="dim small">Signal</span> <span id="bd-sg">${[['All', 'ALL'], ['1', 'BULL'], ['-1', 'BEAR'], ['0', 'NEUTRAL']].map(([v, l]) => `<button data-s="${v}" class="${st.sig === v ? 'on' : ''}">${l}</button>`).join('')}</span>
        <input id="bd-q" placeholder="search a reading..." value="${st.q}" size="18"> <span class="dim small">${rows.length} shown &middot; click a row for the explanation</span></div>
      <div class="bd-grid"><div class="bd-main"><table class="tbl"><tr><th class="l">Group</th><th class="l">Reading</th><th>Value</th><th>Signal</th></tr>${tbl}</table></div>
        <div class="bd-lv"><div class="ph">KEY LEVELS</div><table class="tbl"><tr><th class="l">Level</th><th>Price</th><th>vs last</th></tr>${lvr}</table>
          <div class="note">Pivots come from the last bar. ATR and implied 1-sigma levels are ranges, not predictions. Readings describe the past and are not advice.</div></div></div>`;
    hydrateIcons(body);
    $('#bd-tf').onchange = e => { st.tf = e.target.value; LS.set('rod.bd.tf', st.tf); tab(); }; $('#bd-ref').onclick = () => tab(true);
    $$('#bd-gr button, .bd-g').forEach(b => b.onclick = () => { st.group = st.group === b.dataset.g ? 'All' : b.dataset.g; render(d); });
    $$('#bd-sg button').forEach(b => b.onclick = () => { st.sig = b.dataset.s; render(d); });
    $('#bd-q').oninput = e => { st.q = e.target.value.toLowerCase(); const p = e.target.selectionStart; render(d); const q = $('#bd-q'); q.focus(); q.setSelectionRange(p, p); };
    $$('.bd-r').forEach(r => r.onclick = () => { const id = r.dataset.id; st.open.has(id) ? st.open.delete(id) : st.open.add(id); render(d); });
    $('#tab-note').textContent = `${S.sym} · ${o.label.toLowerCase()} lean · ${o.n} readings`;
  }
  function init() { TABS.board = () => tab(); }
  return { init };
})();
