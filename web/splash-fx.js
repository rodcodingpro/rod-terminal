// Startup screen: floating particles and small option symbols over the rotating galaxy. Pure decoration.
(function () {
  var s = document.getElementById('splash'), c = document.getElementById('sp-fx'); if (!s || !c) return;
  var x = c.getContext('2d'), W = 0, H = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
  var R = function (a, b) { return a + Math.random() * (b - a); };
  function rs() { W = innerWidth; H = innerHeight; c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; x.setTransform(dpr, 0, 0, dpr, 0, 0); }
  rs(); addEventListener('resize', rs);
  var P = [], G = [], SYM = ['Δ', 'Γ', 'Θ', 'ν', 'ρ', 'σ', '▲', '▼'];
  for (var i = 0; i < 150; i++) P.push({ x: Math.random(), y: Math.random(), r: [1, 1.3, 1.6, 2, 2.6, 3.4][i % 6], p: R(0, 6.28), a: R(6, 30), sp: R(.15, .4) });
  for (i = 0; i < 16; i++) G.push({ x: Math.random(), y: Math.random(), ch: SYM[i % SYM.length], fs: [18, 22, 28, 34][i % 4], p: R(0, 6.28), a: R(20, 55), sp: R(.08, .2) });
  var t0 = performance.now();
  (function f(now) {
    if (!document.body.contains(s)) return;
    var t = (now - t0) / 1000; x.clearRect(0, 0, W, H);
    for (var k = 0; k < P.length; k++) { var q = P[k], px = q.x * W + q.a * Math.cos(t * q.sp + q.p), py = q.y * H + q.a * .6 * Math.sin(t * q.sp + q.p), o = .3 + .65 * Math.abs(Math.sin(t * .8 + q.p));
      if (q.r > 2.5) { var g = x.createRadialGradient(px, py, 0, px, py, q.r * 6); g.addColorStop(0, 'rgba(255,255,255,' + (o * .5) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(px, py, q.r * 6, 0, 6.3); x.fill(); }
      x.fillStyle = 'rgba(255,255,255,' + o + ')'; x.beginPath(); x.arc(px, py, q.r, 0, 6.3); x.fill(); }
    x.textAlign = 'center'; x.fillStyle = 'rgba(207,227,255,.5)';
    for (k = 0; k < G.length; k++) { var u = G[k], ux = u.x * W + u.a * Math.cos(t * u.sp + u.p), uy = u.y * H + u.a * .7 * Math.sin(t * u.sp + u.p);
      x.save(); x.translate(ux, uy); x.rotate(.2 * Math.sin(t * u.sp + u.p)); x.font = u.fs + 'px Georgia,serif'; x.fillText(u.ch, 0, 0); x.restore(); }
    requestAnimationFrame(f);
  })(t0);
})();
