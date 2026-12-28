// Log in / sign up screen, profile button and "Your account" page.
const AUTH = (() => {
  const E = s => document.getElementById(s);
  let me = null, user = null, resolve;
  const post = async (act, body) => {
    const r = await fetch('/api/auth/' + act, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({ error: 'No answer from the server.' }));
    if (!r.ok || j.error) throw new Error(j.error || 'Error');
    return j;
  };
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const eyeSvg = off => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${off ? '<path d="M17.9 17.9A10.7 10.7 0 0 1 12 19C5 19 1 12 1 12a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A10 10 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M1 1l22 22"/>' : '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'}</svg>`;
  const addEyes = root => root.querySelectorAll('input[type=password]').forEach(inp => {
    if (inp.parentNode.classList.contains('au-pw')) return;
    const w = document.createElement('div'); w.className = 'au-pw'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'au-eye'; b.title = 'Show / hide password'; b.innerHTML = eyeSvg(false);
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.innerHTML = eyeSvg(show); inp.focus(); };
    w.appendChild(b);
  });
  const DEFAULT_AV = '<svg viewBox="0 0 40 40" width="100%" height="100%"><rect width="40" height="40" fill="#2a2418"/><circle cx="20" cy="15" r="7" fill="#8b7a55"/><path d="M5 40c1-9 8-13 15-13s14 4 15 13z" fill="#8b7a55"/></svg>';
  const avatarHtml = u => u && u.avatar ? `<img src="${u.avatar}" alt="">` : DEFAULT_AV;

  // ------------------------------------------------------------------ log in / sign up
  let st = { mode: 'login', email: '', note: '', pw: '' };
  const html = () => {
    const m = st.mode, f = (id, label, type, ph, extra = '') => `<label>${label}<input id="au-${id}" type="${type}" placeholder="${ph}" ${extra}></label>`;
    const tabs = (m === 'login' || m === 'signup') ? `<div class="au-tabs"><button data-m="login" class="${m === 'login' ? 'on' : ''}">Log in</button><button data-m="signup" class="${m === 'signup' ? 'on' : ''}">Sign up</button></div>` : '';
    const google = (m === 'login' || m === 'signup') ? `<div class="au-or"><span>or</span></div><div id="au-google"></div>` : '';
    let body = '';
    if (m === 'login') body = `<h3>Welcome back</h3><div class="au-small">Log in to open your terminal.</div>` + f('email', 'E-mail', 'email', 'you@email.com', 'autocomplete="username" name="username"') + f('pw', 'Password', 'password', 'Your password', 'autocomplete="current-password" name="password"') + `<button class="au-go" id="au-go">Log in</button><a class="au-link" data-m="forgot">Forgot your password?</a>`;
    if (m === 'signup') body = `<h3>Create your account</h3><div class="au-small">We send a 6-digit code to your e-mail to check it is yours.</div>` + f('email', 'E-mail', 'email', 'you@email.com', 'autocomplete="username" name="username"') + f('pw', 'Password (8+ characters)', 'password', 'Choose a password', 'autocomplete="new-password" name="password"') + `<button class="au-go" id="au-go">Create account</button>`;
    if (m === 'verify') body = `<h3>Check your e-mail</h3><div class="au-small">We sent a 6-digit code to <b>${st.email}</b>.</div>` + f('code', 'Code', 'text', '123456', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code"') + `<button class="au-go" id="au-go">Confirm</button><a class="au-link" id="au-resend">Send the code again</a><a class="au-link" data-m="login">Back</a>`;
    if (m === 'saved') body = `<h3>Account confirmed</h3><div class="au-small">Do you want to save your e-mail and password on this computer, so the next log in is faster?</div><button class="au-go" id="au-save">Yes, save them</button><button class="au-ghost" id="au-nosave">No, thanks</button>`;
    if (m === 'forgot') body = `<h3>Forgot password</h3><div class="au-small">Write your e-mail. We send you a code.</div>` + f('email', 'E-mail', 'email', 'you@email.com') + `<button class="au-go" id="au-go">Send code</button><a class="au-link" data-m="login">Back</a>`;
    if (m === 'reset') body = `<h3>New password</h3><div class="au-small">Code sent to <b>${st.email}</b>.</div>` + f('code', 'Code', 'text', '123456', 'inputmode="numeric" maxlength="6"') + f('pw', 'New password (8+ characters)', 'password', 'New password', 'autocomplete="new-password"') + `<button class="au-go" id="au-go">Save password</button><a class="au-link" data-m="login">Back</a>`;
    return `<div class="au-sky"></div><div class="au-wrap"><img src="logo.svg" class="au-logo" alt="ROD"><div class="au-term">TERMINAL</div><div class="au-card">${tabs}<div class="au-note ${st.err ? 'err' : ''}" id="au-note">${st.note || ''}</div><form id="au-form">${body}</form>${google}</div></div>`;
  };
  const show = (mode, note, err) => {
    st = { ...st, mode, note: note || '', err: !!err }; E('auth').innerHTML = html(); wire();
    const em = E('au-email'); if (em && !em.value) em.value = st.email || lsGet('rod.lastEmail');
    const first = mode === 'verify' || mode === 'reset' ? E('au-code') : (em && em.value ? E('au-pw') : em); if (first) first.focus();
  };
  const devNote = j => j.dev_code ? `${j.why || ''} <b class="au-dev">Your code is ${j.dev_code}</b> <span>(shown here only because e-mail is not set up)</span>` : 'We sent you a code. Check your inbox (and spam).';
  // Google opens in the normal browser; this window waits for the answer.
  let gRun = 0;
  const G_ICON = `<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3A12 12 0 1 1 24 12c3 0 5.8 1.1 8 3l5.7-5.7A20 20 0 1 0 24 44c11 0 20-8 20-20 0-1.3-.1-2.700-.4-3.900z"/><path fill="#FF3D00" d="M6.300 14.700l6.600 4.800A12 12 0 0 1 24 12c3 0 5.800 1.100 8 3l5.700-5.700A20 20 0 0 0 6.300 14.700z"/><path fill="#4CAF50" d="M24 44c5.200 0 9.900-2 13.400-5.200l-6.200-5.200A12 12 0 0 1 12.700 28l-6.500 5C9.500 39.600 16.200 44 24 44z"/><path fill="#1976D2" d="M43.600 20.100H42V20H24v8h11.300a12 12 0 0 1-4.100 5.600l6.200 5.200C37 39.200 44 34 44 24c0-1.300-.1-2.700-.4-3.900z"/></svg>`;
  const googleBtn = () => {
    const box = E('au-google'), run = ++gRun; if (!box) return;
    box.innerHTML = `<button type="button" class="au-gbtn" id="au-gsetup">${G_ICON} Continue with Google</button>`;
    E('au-gsetup').onclick = async () => {
      const mode = st.mode;
      try {
        const b = E('au-gsetup'); b.disabled = true; const { ticket } = await post('google_start');
        if (run !== gRun) return;
        box.innerHTML = '<div class="au-wait"><b>Finish in your browser</b><span>Choose your Google account there. This window logs in by itself.</span><a class="au-link" id="au-gstop">Cancel</a></div>';
        E('au-gstop').onclick = () => show(mode);
        while (run === gRun) { await new Promise(r => setTimeout(r, 1200)); if (run !== gRun) return; const j = await post('google_poll', { ticket }); if (!j.waiting) { gRun++; return done(); } }
      } catch (e) { if (run === gRun) show(mode, e.message, 1); }
    };
  };
  const wire = () => {
    addEyes(E('auth')); googleBtn();
    E('auth').querySelectorAll('[data-m]').forEach(b => b.onclick = e => { e.preventDefault(); show(b.dataset.m); });
    const rs = E('au-resend'); if (rs) rs.onclick = async () => { try { const j = await post('resend', { email: st.email }); show('verify', devNote(j)); } catch (e) { show('verify', e.message, 1); } };
    const sv = E('au-save'); if (sv) sv.onclick = async () => {
      lsSet('rod.lastEmail', st.email);
      try { if (window.PasswordCredential && st.pw) await navigator.credentials.store(new PasswordCredential({ id: st.email, password: st.pw, name: st.email })); } catch (e) { }
      st.pw = ''; show('login', 'Saved. Now log in with your account.');
    };
    const ns = E('au-nosave'); if (ns) ns.onclick = () => { st.pw = ''; show('login', 'Account ready. Now log in.'); };
    E('au-form').onsubmit = async ev => {
      ev.preventDefault(); const g = id => (E('au-' + id) || {}).value || '', m = st.mode, btn = E('au-go'); if (!btn) return; btn.disabled = true; btn.textContent = '...';
      try {
        if (m === 'login') { st.email = g('email').trim(); const j = await post('login', { email: st.email, password: g('pw') }); lsSet('rod.lastEmail', st.email); j.need_verify ? show('verify', devNote(j)) : done(); }
        else if (m === 'signup') { st.email = g('email').trim(); st.pw = g('pw'); const j = await post('signup', { email: st.email, password: st.pw }); show('verify', devNote(j)); }
        else if (m === 'verify') { await post('verify', { email: st.email, code: g('code') }); show(st.pw ? 'saved' : 'login', st.pw ? '' : 'E-mail confirmed. Now log in.'); }
        else if (m === 'forgot') { st.email = g('email').trim(); const j = await post('forgot', { email: st.email }); show('reset', devNote(j)); }
        else if (m === 'reset') { await post('reset', { email: st.email, code: g('code'), password: g('pw') }); show('login', 'Password changed. Now log in.'); }
      } catch (e) { show(st.mode, e.message, 1); }
    };
  };

  // ------------------------------------------------------------------ profile button + logout
  const paintMe = () => { const b = E('btn-me'); if (b) { b.innerHTML = avatarHtml(user); b.title = (user && (user.name || user.email)) || 'Your account'; b.hidden = false; } };
  const done = async () => {
    try { user = await (await fetch('/api/auth/me')).json(); me = user.email; } catch (e) { }
    const a = E('auth'); if (a) { a.classList.add('out'); setTimeout(() => a.remove(), 350); }
    paintMe(); if (resolve) resolve(me);
  };
  const logout = async () => { try { await post('logout'); } catch (e) { } location.reload(); };

  // ------------------------------------------------------------------ "Your account" page (inside Settings)
  const resizeImg = file => new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), m = Math.min(img.width, img.height);
      x.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', .85)); };
    img.onerror = () => rej(new Error('That file is not a picture.')); img.src = url;
  });
  // Photo editor: drag to move, slider or mouse wheel to zoom, then "Use photo".
  const cropImg = file => new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not a picture.')); };
    img.onload = () => {
      const V = 300, ov = document.createElement('div'); ov.className = 'crop-ov';
      ov.innerHTML = `<div class="crop-box"><div class="crop-t">Move and zoom your photo</div><canvas width="${V}" height="${V}"></canvas>
        <label class="crop-z">Zoom <input type="range" min="1" max="4" step="0.01" value="1"></label>
        <div class="crop-b"><button class="ac-btn ghost" data-x>Cancel</button><button class="ac-save" data-ok>Use photo</button></div></div>`;
      document.body.appendChild(ov);
      const c = ov.querySelector('canvas'), g = c.getContext('2d'), zs = ov.querySelector('input');
      const base = Math.max(V / img.width, V / img.height); let z = 1, ox = 0, oy = 0;
      const clamp = () => { const mx = (img.width * base * z - V) / 2, my = (img.height * base * z - V) / 2; ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy)); };
      const draw = (ctx, S) => { const k = S / V, w = img.width * base * z * k, h = img.height * base * z * k; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S); ctx.drawImage(img, S / 2 - w / 2 + ox * k, S / 2 - h / 2 + oy * k, w, h); };
      const paint = () => { clamp(); draw(g, V); g.save(); g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.rect(0, 0, V, V); g.arc(V / 2, V / 2, V / 2 - 2, 0, Math.PI * 2, true); g.fill('evenodd'); g.restore(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.beginPath(); g.arc(V / 2, V / 2, V / 2 - 2, 0, Math.PI * 2); g.stroke(); };
      let drag = null;
      c.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, ox, oy }; c.setPointerCapture(e.pointerId); };
      c.onpointermove = e => { if (!drag) return; ox = drag.ox + (e.clientX - drag.x); oy = drag.oy + (e.clientY - drag.y); paint(); };
      c.onpointerup = c.onpointercancel = () => { drag = null; };
      zs.oninput = () => { z = +zs.value; paint(); };
      c.onwheel = e => { e.preventDefault(); z = Math.max(1, Math.min(4, z - e.deltaY * .002)); zs.value = z; paint(); };
      const close = () => { ov.remove(); URL.revokeObjectURL(url); };
      ov.querySelector('[data-x]').onclick = () => { close(); rej(new Error('Cancelled.')); };
      ov.querySelector('[data-ok]').onclick = () => { const o = document.createElement('canvas'); o.width = o.height = 256; draw(o.getContext('2d'), 256); const out = o.toDataURL('image/jpeg', .88); close(); res(out); };
      paint();
    };
    img.src = url;
  });
  // The photo saves as soon as it is chosen. Name, phone and password wait here until OK (Cancel forgets them).
  let draft = {}, errs = {}, acEl = null;
  const editAccount = () => { draft = {}; errs = {}; acEl = null; };
  const acMsg = (id, t, bad) => { const m = acEl && acEl.querySelector(id); if (m) { m.textContent = t || ''; m.className = 'ac-msg ' + (bad ? 'bad' : 'ok'); } };
  const showErrors = () => { acMsg('#ac-msg', errs.profile, 1); acMsg('#ac-msg2', errs.pw, 1); const m = acEl && acEl.querySelector(errs.profile ? '#ac-msg' : '#ac-msg2'); if (m) m.scrollIntoView({ block: 'center' }); };
  const putProfile = async p => { const j = await post('profile', { name: user.name || '', phone: user.phone || '', avatar: user.avatar || '', ...p }); user = { ...user, ...j }; paintMe(); };
  const putPassword = async () => { await post('password', { current: draft.cur, new: draft.pw }); user.has_password = true; draft.cur = draft.pw = ''; draft.pwOpen = false; };
  const accountDirty = () => !!user && (!!draft.pw || !!draft.cur || ['name', 'phone'].some(k => draft[k] !== undefined && draft[k].trim() !== (user[k] || '')));
  const saveAccount = async () => {
    errs = {}; if (!user) return true;
    const p = {}; ['name', 'phone'].forEach(k => { if (draft[k] !== undefined && draft[k].trim() !== (user[k] || '')) p[k] = draft[k].trim(); });
    if (Object.keys(p).length) { try { await putProfile(p); } catch (er) { errs.profile = er.message; } }
    if (draft.pw || draft.cur) { try { if (!draft.pw) throw new Error('Type the new password too, or clear the current one.'); await putPassword(); } catch (er) { errs.pw = er.message; } }
    return !errs.profile && !errs.pw;
  };
  const renderAccount = el => {
    if (!user) { el.innerHTML = '<p class="dim">Log-in is off in this session (started with --no-login).</p>'; return; }
    acEl = el; const at = v => String(v || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;'), val = k => at(draft[k] !== undefined ? draft[k] : user[k]);
    el.innerHTML = `<div class="ac">
      <div class="scard ac-top"><div class="ac-av" id="ac-av">${avatarHtml({ avatar: user.avatar })}</div>
        <div class="ac-who"><b>${user.email}</b><span>${user.provider === 'google' ? 'Signed in with Google' : 'Signed in with e-mail'}</span>
        <div class="ac-bs"><button class="ac-btn" id="ac-pick">Change photo</button><button class="ac-btn ghost" id="ac-rm" ${user.avatar ? '' : 'hidden'}>Remove</button><input type="file" id="ac-file" accept="image/*" hidden></div>
        <div class="ac-msg" id="ac-msg0" role="status"></div></div></div>
      <div class="sh2">Profile</div>
      <div class="scard"><div class="srow"><label class="sl" for="ac-name">Name</label><div class="sc"><input id="ac-name" maxlength="60" placeholder="Your name" value="${val('name')}"></div></div>
        <div class="srow"><label class="sl" for="ac-phone">Phone</label><div class="sc"><input id="ac-phone" maxlength="25" placeholder="Optional" value="${val('phone')}"></div></div>
        <div class="ac-msg" id="ac-msg" role="status"></div></div>
      <div class="sh2">Security</div>
      <div class="scard"><div class="srow"><div class="sl">Password</div><div class="sc"><button class="ac-btn" id="ac-pwo">${user.has_password ? 'Change password' : 'Set a password'}</button></div></div>
        <div id="ac-pwf" ${draft.pwOpen ? '' : 'hidden'}>
          ${user.has_password ? '<label>Current password<input id="ac-cur" type="password" autocomplete="current-password"></label>' : ''}
          <label>New password (8 characters or more)<input id="ac-new" type="password" autocomplete="new-password"></label>
          <button class="ac-btn" id="ac-pw">Save password</button></div>
        <div class="ac-msg" id="ac-msg2" role="status"></div>
        <div class="srow"><div class="sl">This computer</div><div class="sc"><button class="ac-btn danger" id="ac-out">Log out</button></div></div></div></div>`;
    addEyes(el);
    const q = s => el.querySelector(s), photo = async (av, t) => { try { await putProfile({ avatar: av }); q('#ac-av').innerHTML = avatarHtml({ avatar: av }); q('#ac-rm').hidden = !av; acMsg('#ac-msg0', t); } catch (er) { acMsg('#ac-msg0', er.message, 1); } };
    q('#ac-pick').onclick = () => q('#ac-file').click();
    q('#ac-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; let av; try { av = await cropImg(f); } catch (er) { if (er.message !== 'Cancelled.') acMsg('#ac-msg0', er.message, 1); return; } photo(av, 'Photo saved.'); };
    q('#ac-rm').onclick = () => UI.sure('Remove your photo?', 'Remove').then(y => { if (y) photo('', 'Photo removed.'); });
    [['#ac-name', 'name', '#ac-msg'], ['#ac-phone', 'phone', '#ac-msg'], ['#ac-cur', 'cur', '#ac-msg2'], ['#ac-new', 'pw', '#ac-msg2']].forEach(([s, k, m]) => { const i = q(s); if (!i) return; if (k === 'cur' || k === 'pw') i.value = draft[k] || ''; i.oninput = () => { draft[k] = i.value; acMsg(m, ''); }; });
    q('#ac-pwo').onclick = () => { draft.pwOpen = !draft.pwOpen; q('#ac-pwf').hidden = !draft.pwOpen; if (draft.pwOpen) (q('#ac-cur') || q('#ac-new')).focus(); else { draft.cur = draft.pw = ''; ['#ac-cur', '#ac-new'].forEach(s => { if (q(s)) q(s).value = ''; }); acMsg('#ac-msg2', ''); } };
    q('#ac-pw').onclick = async () => { try { await putPassword(); renderAccount(el); acMsg('#ac-msg2', 'Password changed.'); } catch (er) { acMsg('#ac-msg2', er.message, 1); } };
    q('#ac-out').onclick = logout;
  };

  // Returns when the user is logged in (or when the server has no log-in).
  const gate = async () => {
    paintMe();
    let r; try { r = await fetch('/api/auth/me'); } catch (e) { return null; }
    if (r.status !== 401) { if (r.ok) { try { user = await r.json(); me = user.email; } catch (e) { } paintMe(); } return me; }
    const a = document.createElement('div'); a.id = 'auth'; document.body.appendChild(a);
    // the startup screen must not cover the log-in form while it waits
    if (window.BOOT && BOOT.leave) setTimeout(() => BOOT.leave(false), Math.max(0, 1500 - performance.now()));
    return new Promise(res => { resolve = res; show('login'); });
  };
  return { gate, renderAccount, editAccount, accountDirty, saveAccount, showErrors, get me() { return me; }, get user() { return user; } };
})();
