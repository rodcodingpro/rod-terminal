// Drag the tabs (SIGNALS, NEWS, ...) to put them in the order you like. The order is saved.
(() => {
  const nav = document.getElementById('tabs'); if (!nav) return;
  const KEY = 'rod.tabord', btns = () => [...nav.querySelectorAll(':scope > button[data-tab]')];
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(btns().map(b => b.dataset.tab))); } catch (e) { } };
  // restore the saved order (tabs not in the list keep their place)
  const ord = load();
  if (ord.length) {
    const slots = btns(), by = Object.fromEntries(slots.map(b => [b.dataset.tab, b]));
    const wanted = ord.filter(t => by[t]).concat(slots.map(b => b.dataset.tab).filter(t => !ord.includes(t)));
    const ref = slots.length ? slots[slots.length - 1].nextSibling : null;
    wanted.forEach(t => nav.insertBefore(by[t], ref));
  }
  let drag = null;
  const clear = () => btns().forEach(b => b.classList.remove('tb-a', 'tb-b'));
  const arm = b => {
    if (b._tbd) return; b._tbd = 1; b.draggable = true;
    b.addEventListener('dragstart', e => { drag = b; b.classList.add('tb-drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', b.dataset.tab); } catch (x) { } });
    b.addEventListener('dragend', () => { b.classList.remove('tb-drag'); clear(); drag = null; });
    b.addEventListener('dragover', e => { if (!drag || drag === b) return; e.preventDefault(); const r = b.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2; clear(); b.classList.add(after ? 'tb-b' : 'tb-a'); });
    b.addEventListener('drop', e => { if (!drag || drag === b) return; e.preventDefault(); const r = b.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2; nav.insertBefore(drag, after ? b.nextSibling : b); clear(); save(); });
  };
  btns().forEach(arm);
  new MutationObserver(() => btns().forEach(arm)).observe(nav, { childList: true });
})();
