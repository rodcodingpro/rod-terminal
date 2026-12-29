/* Multi-monitor: drag MARKET / QUANT / ORDER FLOW / WORLD (or your own workspace) out of the window and drop it on
   another monitor. It opens there as its own window, with live data. Shift+click does the same without dragging.
   The symbol is shared between all windows. */
(() => {
  const Q = new URLSearchParams(location.search), POP = Q.get('pop') === '1', PW = Q.get('ws') || 'futures';
  const NAMES = { futures: 'MARKET', quant: 'QUANT', flow: 'ORDER FLOW', world: 'WORLD' };

  // ---------- this page is a popped-out window: it shows only that workspace and never changes the saved one
  if (POP) {
    document.documentElement.classList.add('pop'); document.addEventListener('DOMContentLoaded', () => document.body.classList.add('pop'));
    const g = LS.get.bind(LS), s = LS.set.bind(LS);
    LS.get = (k, d) => k === 'rod.ws' ? PW : g(k, d);
    LS.set = (k, v) => { if (k === 'rod.ws') return; return s(k, v); };
    document.title = 'Rod · ' + (NAMES[PW] || 'WORKSPACE');
    if (window.BOOT && BOOT.leave) { try { BOOT.leave(false); } catch (e) { } }
    const sp = document.getElementById('splash'); if (sp) sp.remove();
  }

  // ---------- same symbol in every window
  let bc = null; try { bc = new BroadcastChannel('rod-sync'); } catch (e) { }
  if (bc && typeof setSymbol === 'function' && !Q.get('panel') && !Q.get('solo') && !Q.get('full')) {   // the other full windows and the panels of MY SCREENS have their own symbol
    const orig = setSymbol; let mute = false;
    setSymbol = function (s) { const r = orig.apply(this, arguments); if (!mute) { try { bc.postMessage({ sym: S.sym }); } catch (e) { } } return r; };
    bc.onmessage = e => { const m = e.data || {}; if (m.sym && m.sym !== S.sym) { mute = true; try { window.__symSync = true; setSymbol(m.sym); } finally { mute = false; window.__symSync = false; } } };
  }

  // ---------- the whole app again: takes the first free window number (up to 8 more windows)
  const MAXW = 8;
  async function openFull() {
    let used = []; try { used = (await navigator.locks.query()).held.map(l => l.name); } catch (e) { }
    let soon = {}; try { soon = JSON.parse(localStorage.getItem('rod.fullsoon')) || {}; } catch (e) { }   // windows that are still opening
    const now = Date.now(); let n = 1; while (n <= MAXW && (used.includes('rod-full-' + n) || now - (soon[n] || 0) < 8000)) n++;
    if (n > MAXW) { if (window.UI && UI.toast) UI.toast(`You already have ${MAXW} extra windows open. Close one first.`); return; }
    soon[n] = now; try { localStorage.setItem('rod.fullsoon', JSON.stringify(soon)); } catch (e) { }
    popOut('full' + (n > 1 ? n : ''));
  }
  // ---------- open a workspace in a new window
  function popOut(ws, sx, sy) {
    const dpr = window.devicePixelRatio || 1, full = /^full\d*$/.test(ws); LS.set('rod.popsym', S.sym);   // the new window starts on the same symbol
    try {
      if (window.pywebview && pywebview.api && pywebview.api.popout) { pywebview.api.popout(ws, sx == null ? null : Math.round(sx * dpr), sy == null ? null : Math.round(sy * dpr)); }
      else {
        const w = 1280, h = 800, l = sx == null ? screen.availLeft + screen.availWidth : Math.round(sx - w / 2), t = sy == null ? screen.availTop : Math.round(sy - h / 2);
        const win = window.open(location.pathname + (full ? '?full=' + (ws.slice(4) || 1) : `?pop=1&ws=${encodeURIComponent(ws)}`), '_blank', `popup=yes,left=${l},top=${t},width=${w},height=${h}`);
        if (!win) { if (window.UI && UI.toast) UI.toast('Your browser blocked the new window. Allow pop-ups for this page.'); return; }
      }
    } catch (e) { return; }
    // the main window leaves that workspace, so you do not see the same thing twice
    if (!POP && typeof WS !== 'undefined' && WS.cur === ws) { const alt = ['futures', 'quant', 'flow', 'world'].find(x => x !== ws); if (alt) WS.set(alt); }
  }
  window.ROD_POPOUT = (ws, x, y) => ws === 'full' ? openFull() : popOut(ws, x, y);

  if (POP || Q.get('panel')) return;                                  // popped-out windows are not the place to drag from

  // ---------- drag a workspace button out of the window
  const bar = document.getElementById('wsw'); if (!bar) return;
  bar.title = 'Drag a workspace out of the window to open it on another monitor (or Shift+click)';
  let d = null, ghost = null;
  const outside = e => e.clientX < 4 || e.clientY < 4 || e.clientX > innerWidth - 4 || e.clientY > innerHeight - 4;
  bar.addEventListener('pointerdown', e => {
    const b = e.target.closest('button[data-ws]'); if (!b || e.button !== 0) return;
    d = { b, id: b.dataset.ws, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId };
  });
  addEventListener('pointermove', e => {
    if (!d) return;
    if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14) return; d.on = true; try { d.b.setPointerCapture(d.pid); } catch (x) { }
      ghost = document.createElement('div'); ghost.className = 'pop-ghost'; ghost.textContent = (NAMES[d.id] || d.b.textContent.trim()) + '  →  drop it on another monitor'; document.body.appendChild(ghost); document.body.classList.add('pop-drag'); }
    ghost.style.left = Math.max(8, Math.min(innerWidth - 300, e.clientX + 14)) + 'px'; ghost.style.top = Math.max(8, e.clientY + 14) + 'px';
    ghost.classList.toggle('out', outside(e));
  });
  const end = e => {
    if (!d) return; const was = d; d = null;
    if (ghost) { ghost.remove(); ghost = null; } document.body.classList.remove('pop-drag');
    if (!was.on) return;
    was.b._noclick = true; setTimeout(() => { was.b._noclick = false; }, 60);
    if (e.type === 'pointerup' && outside(e)) popOut(was.id, e.screenX, e.screenY);
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  // a drag must not count as a click (it would switch workspace)
  bar.addEventListener('click', e => {
    const b = e.target.closest('button[data-ws]'); if (!b) return;
    if (b._noclick) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (e.shiftKey) { e.stopImmediatePropagation(); e.preventDefault(); popOut(b.dataset.ws, null, null); }
  }, true);
})();
