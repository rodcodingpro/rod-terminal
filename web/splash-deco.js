// Loading-screen decoration: light strings in the top corners, a few snowflakes over the whole screen,
// small gingerbread men and gifts floating around. Pure decoration (no clicks, no data).
(function () {
  var s = document.getElementById('splash'); if (!s) return;
  var W = innerWidth, H = innerHeight, R = function (a, b) { return a + Math.random() * (b - a); };
  var d = document.createElement('div'); d.className = 'sp-deco'; s.insertBefore(d, s.querySelector('.sp-load'));
  // everything below uses the SAME scale as the logo artwork (930 units = stage size), so lights and snow match it exactly
  var st = s.querySelector('.sp-stage'), sr = st.getBoundingClientRect(), S = sr.width, k = S / 930;
  var SW = 750;                                   // width of one swag of lights in artwork units

  // ---- light strings: the logo's own swag, repeated to the left and right (identical bulbs, same line)
  var inn = function (t) { return t.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''); };
  Promise.all(['sp-lights.svg', 'sp-glowa.svg', 'sp-glowb.svg'].map(function (u) { return fetch(u).then(function (r) { return r.text(); }).then(inn); })).then(function (p) {
    var vx = -110 - sr.left / k, vy = -830 - sr.top / k, g = '';
    [-2, -1, 1, 2].forEach(function (n) { g += '<g transform="translate(' + (n * SW) + ' 0)">' + p[0] + '<g class="sp-ga">' + p[1] + '</g><g class="sp-gb">' + p[2] + '</g></g>'; });
    d.insertAdjacentHTML('afterbegin', '<svg class="sp-lights" width="' + innerWidth + '" height="' + innerHeight + '" viewBox="' + vx + ' ' + vy + ' ' + (innerWidth / k) + ' ' + (innerHeight / k) + '">' + g + '</svg>');
  }).catch(function () { });

  // ---- snow over the whole screen: same flakes and the SAME gentle motion as the logo's snow (no falling).
  // Flakes are placed with "best candidate" sampling so they spread evenly and fill the empty areas.
  var field = document.createElement('div'); field.className = 'sp-snowfield'; d.appendChild(field);
  var arms = [15, 11, 8, 15, 11], pts = [], N = Math.round(Math.max(22, Math.min(50, W * H / (S * S) * 22)));
  var card = s.querySelector('.sp-load').getBoundingClientRect();
  var bad = function (x, y) {
    var lx = sr.left, tp = sr.top;
    if (x > lx + .17 * S && x < lx + .83 * S && y > tp + .06 * S && y < tp + .9 * S) return true;           // the logo
    if (y < tp + .17 * S) return true;                                                                  // the lights
    if (x > card.left - 24 && x < card.right + 24 && y > card.top - 24 && y < card.bottom + 24) return true; // the loading card
    return x < 14 || y < 14 || x > W - 14 || y > H - 14;
  };
  for (var i = 0; i < N; i++) {
    var best = null, bd = -1;
    for (var c = 0; c < 28; c++) {
      var x = R(0, W), y = R(0, H); if (bad(x, y)) continue;
      var m = 1e9; pts.forEach(function (p) { m = Math.min(m, Math.hypot(p[0] - x, p[1] - y)); });
      if (m > bd) { bd = m; best = [x, y]; }
    }
    if (!best) continue; pts.push(best);
    var r = arms[i % arms.length], f = document.createElement('span'), px = (2 * r + 6) * k;
    f.className = 'sp-fl'; f.style.cssText = 'left:' + (best[0] - px / 2).toFixed(1) + 'px;top:' + (best[1] - px / 2).toFixed(1) + 'px;width:' + px.toFixed(1) + 'px;height:' + px.toFixed(1) + 'px';
    f.innerHTML = '<svg viewBox="' + (-r - 3) + ' ' + (-r - 3) + ' ' + (2 * r + 6) + ' ' + (2 * r + 6) + '"><g stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"><path d="M0 ' + (-r) + 'V' + r + '"/><path d="M0 ' + (-r) + 'V' + r + '" transform="rotate(60)"/><path d="M0 ' + (-r) + 'V' + r + '" transform="rotate(120)"/></g></svg>';
    field.appendChild(f);
  }

  // ---- gingerbread men + gifts, floating around at random
  var gm = '<svg viewBox="0 0 40 48"><g fill="#c9853f" stroke="#8f5a24" stroke-width="1.3"><circle cx="20" cy="10" r="8"/><rect x="12" y="16" width="16" height="16" rx="6"/><rect x="2" y="17" width="14" height="7" rx="3.5" transform="rotate(-20 9 20)"/><rect x="24" y="17" width="14" height="7" rx="3.5" transform="rotate(20 31 20)"/><rect x="11" y="28" width="8" height="16" rx="4" transform="rotate(8 15 36)"/><rect x="21" y="28" width="8" height="16" rx="4" transform="rotate(-8 25 36)"/></g><circle cx="17" cy="9" r="1.3" fill="#3b2412"/><circle cx="23" cy="9" r="1.3" fill="#3b2412"/><path d="M16.5 13Q20 16 23.5 13" fill="none" stroke="#3b2412" stroke-width="1.2" stroke-linecap="round"/><circle cx="20" cy="21" r="1.7" fill="#ef4444"/><circle cx="20" cy="26" r="1.7" fill="#22c55e"/><path d="M4 22l2 1M8 20l2 2M33 22l2-1M30 20l2 2" stroke="#fff7e6" stroke-width="1.4" stroke-linecap="round"/></svg>';
  var gift = function (a, b) { return '<svg viewBox="0 0 40 44"><rect x="5" y="16" width="30" height="24" rx="3" fill="' + a + '"/><rect x="5" y="16" width="30" height="7" rx="2" fill="#000" opacity=".15"/><rect x="17" y="16" width="6" height="24" fill="' + b + '"/><rect x="5" y="25" width="30" height="5" fill="' + b + '"/><path d="M20 16C12 6 6 12 14 16ZM20 16C28 6 34 12 26 16Z" fill="' + b + '"/><circle cx="20" cy="16" r="2.6" fill="' + b + '"/></svg>'; };
  var items = [gm, gm, gm, gift('#d33a3a', '#f6efe0'), gift('#2f7bd9', '#f6efe0'), gift('#2fa866', '#f5d76e'), gift('#8b5cf6', '#f6efe0'), gm, gift('#d33a3a', '#f5d76e')];
  items.forEach(function (it) {
    var x, y, tries = 0;
    do { x = R(4, 94); y = R(6, 88); tries++; } while (tries < 30 && ((x > 34 && x < 66 && y > 6 && y < 84) || (x < 24 && y < 32) || (x > 76 && y < 32)));
    var e = document.createElement('span'), sz = R(30, 46);
    e.className = 'sp-it'; e.innerHTML = it;
    e.style.cssText = 'left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%;width:' + sz.toFixed(0) + 'px;--dx:' + R(-40, 40).toFixed(0) + 'px;--dy:' + R(-34, 34).toFixed(0) + 'px;--r:' + R(8, 22).toFixed(0) + 'deg;animation-duration:' + R(4, 8).toFixed(1) + 's;animation-delay:' + (-R(0, 10)).toFixed(1) + 's';
    d.appendChild(e);
  });
})();
