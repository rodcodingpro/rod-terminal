/* 3D GLOBE (WebGL via three.js, bundled locally as three.min.js).
   - Sphere with a real satellite day texture + night lights, sun-based day/night blend, atmosphere glow, star field, country borders.
   - Country picking: point-in-polygon on countries.geo.json (Natural Earth, public domain); the picked country is tinted on the globe.
   - The 2D overlay (news pins, arcs, planes, ships) projects through the same camera, so everything stays aligned. */
const G3 = (() => {
  const RAD = Math.PI / 180, FOV = 34, TAU = Math.PI * 2;
  let readyP = Promise.resolve(0), renderer, scene, camera, globe, atmo, stars, borders, uni, W = 1, H = 1, ok = false, camDist = 3.7;
  const v = (lat, lon, r = 1) => new THREE.Vector3(r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), -r * Math.cos(lat) * Math.sin(lon));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // ---------------------------------------------------------------- countries
  let C = [];                      // [{name, rings:[[ [lon,lat]... ]], bb:[minLon,minLat,maxLon,maxLat][]}]
  let maskCv, maskG, maskTex, hoverC = -1, selC = -1;
  function loadCountries() {
    return fetch('countries.geo.json').then(r => r.json()).then(j => {
      C = j.features.map(f => {
        const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
        const parts = polys.map(p => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of p[0]) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return { rings: p, bb: [a, b, c, d] }; });
        return { name: f.properties.name, parts };
      });
      buildBorders(); drawMask(); return C.length;
    }).catch(e => { console.warn('countries', e); return 0; });
  }
  function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
  function countryAt(latDeg, lonDeg) {
    for (let i = 0; i < C.length; i++) for (const p of C[i].parts) {
      const b = p.bb; if (lonDeg < b[0] || lonDeg > b[2] || latDeg < b[1] || latDeg > b[3]) continue;
      if (!inRing(lonDeg, latDeg, p.rings[0])) continue; let hole = false; for (let k = 1; k < p.rings.length; k++) if (inRing(lonDeg, latDeg, p.rings[k])) { hole = true; break; }
      if (!hole) return i;
    }
    return -1;
  }
  function buildBorders() {
    const pos = [];
    for (const c of C) for (const p of c.parts) for (const r of p.rings) for (let i = 0; i < r.length - 1; i++) {
      const a = v(r[i][1] * RAD, r[i][0] * RAD, 1.0015), b = v(r[i + 1][1] * RAD, r[i + 1][0] * RAD, 1.0015); pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (borders) { scene.remove(borders); borders.geometry.dispose(); }
    borders = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: .28, depthWrite: false })); scene.add(borders);
  }
  function drawMask() {
    if (!maskG) return; const w = maskCv.width, h = maskCv.height; maskG.clearRect(0, 0, w, h);
    const fill = (i, col) => {
      if (i < 0) return; maskG.fillStyle = col;
      for (const p of C[i].parts) { maskG.beginPath(); for (const r of p.rings) { r.forEach(([lo, la], k) => { const x = (lo + 180) / 360 * w, y = (90 - la) / 180 * h; k ? maskG.lineTo(x, y) : maskG.moveTo(x, y); }); maskG.closePath(); } maskG.fill('evenodd'); }
    };
    fill(hoverC, 'rgba(255,255,255,.16)'); fill(selC, 'rgba(255,170,30,.42)'); maskTex.needsUpdate = true;
  }
  function setHover(i) { if (i !== hoverC) { hoverC = i; drawMask(); } }
  function setSelected(i) { if (i !== selC) { selC = i; drawMask(); } }

  // ---------------------------------------------------------------- scene
  function sphereGeo(rows, cols) {
    const pos = [], uv = [], idx = [];
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
      const lat = (y / rows - .5) * Math.PI, lon = (x / cols - .5) * TAU, p = v(lat, lon); pos.push(p.x, p.y, p.z); uv.push(x / cols, y / rows);
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = y * (cols + 1) + x, b = a + cols + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
  }
  function init(canvas) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (e) { console.warn('WebGL failed', e); return false; }
    renderer.setClearColor(0x02050a, 1); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(FOV, 1, .05, 200);
    const tl = new THREE.TextureLoader(), aniso = renderer.capabilities.getMaxAnisotropy(), load = u => { const t = tl.load(u, () => { window.WORLD && WORLD.dirty && WORLD.dirty(); }); t.anisotropy = aniso; t.colorSpace = THREE.SRGBColorSpace; return t; };
    maskCv = document.createElement('canvas'); maskCv.width = 2048; maskCv.height = 1024; maskG = maskCv.getContext('2d'); maskTex = new THREE.CanvasTexture(maskCv); maskTex.colorSpace = THREE.SRGBColorSpace;
    const blank = new THREE.DataTexture(new Uint8Array([10, 40, 80, 255]), 1, 1); blank.needsUpdate = true;
    uni = { dayT: { value: load('earth_day.jpg') }, nightT: { value: load('earth_night.jpg') }, maskT: { value: maskTex }, sun: { value: new THREE.Vector3(1, 0, 0) }, term: { value: 1 } };
    globe = new THREE.Mesh(sphereGeo(96, 192), new THREE.ShaderMaterial({
      uniforms: uni,
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv=uv; vN=normalize(position); vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
      fragmentShader: `precision highp float; uniform sampler2D dayT,nightT,maskT; uniform vec3 sun; uniform float term; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 N=normalize(vN); vec3 V=normalize(cameraPosition-vW); vec3 day=texture2D(dayT,vUv).rgb; vec3 night=texture2D(nightT,vUv).rgb;
          float d=dot(N,normalize(sun)); float s=smoothstep(-.10,.16,d); if(term<.5) s=1.0;
          vec3 c=day*(.06+.94*s)*(.82+.28*max(d,0.0)); c+=night*vec3(1.1,1.0,.8)*(1.0-s)*term;
          float rim=pow(1.0-max(dot(N,V),0.0),3.0); c+=vec3(.25,.5,1.0)*rim*(.35+.65*s);
          vec4 m=texture2D(maskT,vUv); c=mix(c,m.rgb,m.a);
          gl_FragColor=vec4(c,1.0);} `
    }));
    scene.add(globe);
    atmo = new THREE.Mesh(new THREE.SphereGeometry(1.07, 64, 48), new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { sun: uni.sun },
      vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(position); vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
      fragmentShader: 'uniform vec3 sun; varying vec3 vN; varying vec3 vW; void main(){ vec3 V=normalize(cameraPosition-vW); float k=pow(max(0.0,dot(-vN,V)*1.0+.18),2.6); float l=.45+.55*smoothstep(-.4,.5,dot(normalize(vW),normalize(sun))); gl_FragColor=vec4(vec3(.25,.55,1.0)*k*l*1.35,k*l);}'
    }));
    scene.add(atmo);
    const sp = []; for (let i = 0; i < 1400; i++) { const a = Math.random() * TAU, b = Math.acos(2 * Math.random() - 1), r = 60; sp.push(r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe3ff, size: .22, sizeAttenuation: true, transparent: true, opacity: .75, depthWrite: false })); scene.add(stars);
    ok = true; readyP = loadCountries(); return true;
  }
  function centroid(i) { const c = C[i]; if (!c) return null; let best = null, ba = -1; for (const p of c.parts) { const a = (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]); if (a > ba) { ba = a; best = p; } } const b = best.bb; return [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2, Math.max(b[2] - b[0], b[3] - b[1])]; }
  const dist = z => 1 + 3.4 / z;
  function setCam(latRad, lonRad, z) {
    camDist = dist(z); const p = v(latRad, lonRad, camDist); camera.position.copy(p); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  }
  function resize(w, h) { W = w; H = h; if (!ok) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function render(sunVec, term) {
    if (!ok) return; uni.sun.value.set(sunVec[0], sunVec[2], -sunVec[1]); uni.term.value = term ? 1 : 0;
    if (borders) borders.visible = true; renderer.render(scene, camera);
  }
  // 3D point -> screen. returns [x, y, z, 0]; z = 1 when visible, -1 when hidden behind the planet
  const tmp = new THREE.Vector3();
  function projV3(x, y, z) {
    tmp.set(x, y, z); const hid = hidden(x, y, z); tmp.project(camera);
    return [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H, hid ? -1 : 1, 0];
  }
  function hidden(x, y, z) {
    const cp = camera.position, dx = x - cp.x, dy = y - cp.y, dz = z - cp.z, a = dx * dx + dy * dy + dz * dz, b = 2 * (cp.x * dx + cp.y * dy + cp.z * dz), c = cp.x * cp.x + cp.y * cp.y + cp.z * cp.z - 1;
    const disc = b * b - 4 * a * c; if (disc < 0) return false; const t1 = (-b - Math.sqrt(disc)) / (2 * a); return t1 > 0 && t1 < .9985;
  }
  function proj(latRad, lonRad, r = 1) { const cl = Math.cos(latRad); return projV3(r * cl * Math.cos(lonRad), r * Math.sin(latRad), -r * cl * Math.sin(lonRad)); }
  function unproj(sx, sy) {      // screen -> {lat, lon} radians on the sphere, or null
    const nx = sx / W * 2 - 1, ny = 1 - sy / H * 2, o = camera.position, d = new THREE.Vector3(nx, ny, .5).unproject(camera).sub(o).normalize();
    const b = o.dot(d), c = o.dot(o) - 1, disc = b * b - c; if (disc < 0) return null; const t = -b - Math.sqrt(disc), p = o.clone().addScaledVector(d, t);
    return { lat: Math.asin(clamp(p.y, -1, 1)), lon: Math.atan2(-p.z, p.x) };
  }
  // pixels the sphere radius covers (used for drag speed)
  const pxPerRad = () => H / 2 / Math.tan(FOV * RAD / 2) * 1 / Math.max(.2, camDist - 1);
  return { init, resize, setCam, render, proj, projV3, hidden, unproj, countryAt, setHover, setSelected, pxPerRad, dist, v, centroid, get ready() { return readyP; }, get ok() { return ok; }, get camDist() { return camDist; }, name: i => i >= 0 && C[i] ? C[i].name : '', get count() { return C.length; }, get dbg() { return { globe, uni, renderer, maskCv }; }, get camera() { return camera; } };
})();
