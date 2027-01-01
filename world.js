// World: stadium, lighting, crowd, and the jointed player models.
'use strict';
const V3 = THREE.Vector3, PI = Math.PI;
const R = 62;                       // boundary radius in metres
const STUMP = 10.06, CREASE = 8.84; // stump line and popping crease, from centre
const lin = h => new THREE.Color(h).convertSRGBToLinear();
const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * PI * Math.random());

const World = { crowdU: { t: { value: 0 }, e: { value: .15 } } };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

World.init = function (canvas) {
  const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.outputEncoding = THREE.sRGBEncoding;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  this.pr = Math.min(window.devicePixelRatio || 1, 2);
  const s = this.scene = new THREE.Scene();
  this.camera = new THREE.PerspectiveCamera(40, 1, .3, 900);
  this.hemi = new THREE.HemisphereLight(0xffffff, 0x3f5f2f, .7); s.add(this.hemi);
  const d = this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
  d.castShadow = true; d.shadow.mapSize.set(1536, 1536);
  Object.assign(d.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 10, far: 160 });
  d.shadow.bias = -.0006; d.shadow.normalBias = .02;
  s.add(d, d.target);
  this.buildSky(); this.buildGround(); this.buildStands(); this.buildStumps(); this.initFire();
  // ball, trail and pitch marker
  this.ball = new THREE.Mesh(new THREE.SphereGeometry(.05, 14, 10), new THREE.MeshStandardMaterial({ roughness: .35 }));
  this.ball.castShadow = true; s.add(this.ball);
  this.trail = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .32, depthWrite: false }), 22);
  this.trail.frustumCulled = false; s.add(this.trail); this.trailPts = [];
  const mk = this.marker = new THREE.Group();
  const mm = new THREE.MeshBasicMaterial({ color: lin('#ff2d3c'), transparent: true, opacity: .9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(.17, .25, 32), mm), dot = new THREE.Mesh(new THREE.CircleGeometry(.07, 20), mm);
  mk.add(ring, dot); mk.rotation.x = -PI / 2; mk.position.y = .03; mk.visible = false; s.add(mk); this.markerMat = mm;
  this.setTime('day');
};

World.buildSky = function () {
  this.skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, c: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 p;uniform vec3 a,b,c;void main(){float h=clamp(p.y*1.6,0.,1.);vec3 k=mix(c,b,smoothstep(0.,.35,h));k=mix(k,a,smoothstep(.3,1.,h));gl_FragColor=vec4(k,1.);}'
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), this.skyMat); this.scene.add(m);
};

World.setTime = function (k, pitch = 'normal') {
  const S = PITCH[pitch] || PITCH.normal; this.pitchMat.map = this.pitchTex(PITCH[pitch] ? pitch : 'normal'); this.grassMat.color.set(S.tint).convertSRGBToLinear();
  const night = this.night = k === 'night', u = this.skyMat.uniforms;
  u.a.value.set(night ? '#070a1c' : '#2f7fd0'); u.b.value.set(night ? '#141a38' : '#7db8ea'); u.c.value.set(night ? '#33304e' : '#e4eef2');
  this.scene.fog = new THREE.Fog(lin(night ? '#1a1c36' : '#cfe2ee'), 110, 420);
  this.sun.color.copy(lin(night ? '#eef4ff' : '#fff1d8')); this.sun.intensity = night ? 2.3 : 2.7;
  this.sunDir = night ? new V3(-26, 62, 30) : new V3(40, 52, 26);
  this.hemi.color.copy(lin(night ? '#b9c6ff' : '#dcecff')); this.hemi.intensity = night ? .55 : .85;
  this.renderer.toneMappingExposure = night ? .92 : .74;
  this.glows.forEach(g => g.visible = night);
  this.lampMat.color.copy(lin(night ? '#ffffff' : '#b9c0c4'));
  this.ball.material.color.copy(lin(night ? '#ffffff' : '#c3161f'));
  this.ball.material.emissive.copy(lin(night ? '#666666' : '#3a0205'));
  if (pitch === 'cloudy') { // low cloud: grey sky, soft shadows
    u.a.value.set(night ? '#15171f' : '#8794a0'); u.b.value.set(night ? '#20232d' : '#a9b3bb'); u.c.value.set(night ? '#32343d' : '#c9ced1'); this.scene.fog = new THREE.Fog(lin(night ? '#24262e' : '#c0c8cc'), 90, 380);
    if (!night) { this.sun.intensity = 1.25; this.sun.color.copy(lin('#e6ebf0')); this.hemi.intensity = 1.35; this.hemi.color.copy(lin('#dfe6ec')); }
  }
};

// how each pitch looks, and what it does to the ball
// swing/seam/spin: sideways movement, e: bounce, v: pace through the air, v2: pace kept off the pitch, vary: uneven bounce, roll: drag of the outfield
const PITCH = {
  normal: { n: 'Normal', col: ['#b89c68', '#cdb07a', '#ab8d58'], grass: 0, cracks: 34, dust: 0, tint: '#ffffff', swing: 1, seam: 0, spin: 1, e: 1, v: 1, v2: 1, vary: 0, roll: 1 },
  green: { n: 'Green', col: ['#86985a', '#9fae6c', '#7f9152'], grass: 5200, cracks: 6, dust: 0, tint: '#d2f5c4', swing: 1.1, seam: 1.25, spin: .7, e: 1.07, v: 1, v2: 1, vary: .04, roll: 1.25, t: 'The ball darts sideways off the grass. Good for fast bowlers.' },
  cloudy: { n: 'Cloudy', col: ['#a08c62', '#b59f70', '#98824f'], grass: 900, cracks: 20, dust: 0, tint: '#c6d6cc', swing: 1.75, seam: .45, spin: .9, e: 1, v: 1, v2: .98, vary: 0, roll: 1.15, t: 'The ball swings a lot through the air.' },
  dry: { n: 'Dry', col: ['#c3a273', '#d9bd8b', '#b99763'], grass: 0, cracks: 130, dust: 46, tint: '#f3e6a2', swing: .7, seam: .25, spin: 1.55, e: .9, v: .97, v2: .9, vary: .16, roll: .85, t: 'Big spin and uneven bounce. Good for spinners.' },
  fast: { n: 'Fast', col: ['#cdb88c', '#e0cda2', '#c4ad7e'], grass: 500, cracks: 8, dust: 0, tint: '#eefbe4', swing: 1, seam: .4, spin: .85, e: 1.24, v: 1.09, v2: 1.04, vary: .03, roll: .8, t: 'Extra pace and steep bounce. The ball races away too.' }
};
World.pitchTex = function (k) {
  const S = PITCH[k] || PITCH.normal, cache = this.ptex || (this.ptex = {}); if (cache[k]) return cache[k];
  return cache[k] = canvasTex(512, 2048, (c, w, h) => {
    const X = v => (v + 1.9) / 3.8 * w, Y = z => (z + 12) / 24 * h;
    const gr = c.createLinearGradient(0, 0, w, 0); S.col.forEach((v, i) => gr.addColorStop(i / 2, v));
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) { c.fillStyle = Math.random() < .5 ? 'rgba(110,82,40,.13)' : 'rgba(255,244,210,.15)'; c.fillRect(rnd(w), rnd(h), rnd(1, 4), rnd(3, 26)); }
    c.strokeStyle = 'rgba(80,55,25,.35)'; c.lineWidth = S.cracks > 60 ? 2 : 1; for (let i = 0; i < S.cracks; i++) { c.beginPath(); let x = rnd(w), y = rnd(h); c.moveTo(x, y); for (let j = 0; j < 5; j++) c.lineTo(x += rnd(-22, 22), y += rnd(-22, 22)); c.stroke(); }
    for (let i = 0; i < S.grass; i++) { c.fillStyle = Math.random() < .5 ? 'rgba(62,120,40,.3)' : 'rgba(110,165,70,.28)'; c.fillRect(rnd(w), rnd(h), rnd(1, 4), rnd(4, 30)); }
    for (let i = 0; i < S.dust; i++) { c.fillStyle = 'rgba(240,218,170,.16)'; c.beginPath(); c.ellipse(rnd(w), rnd(h), rnd(14, 46), rnd(20, 80), 0, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(95,65,30,.28)'; for (const z of [-8.2, 8.2]) for (let i = 0; i < 60; i++) { c.beginPath(); c.ellipse(X(gauss() * .35), Y(z + gauss() * .5), 7, 14, 0, 0, 7); c.fill(); }
    c.fillStyle = '#fff'; const L = .055 / 24 * h;
    for (const e of [-1, 1]) {
      c.fillRect(X(-1.83), Y(e * CREASE) - L / 2, X(1.83) - X(-1.83), L);
      c.fillRect(X(-1.32), Y(e * STUMP) - L / 2, X(1.32) - X(-1.32), L);
      for (const x of [-1.32, 1.32]) c.fillRect(X(x) - 4, Math.min(Y(e * CREASE), Y(e * 11.4)), 8, Math.abs(Y(CREASE) - Y(11.4)));
    }
  });
};
World.buildGround = function () {
  const s = this.scene;
  const noise = canvasTex(256, 256, (c, w, h) => {
    const im = c.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 110 + Math.random() * 120; im.data.set([v, v, v, 255], i * 4); }
    c.putImageData(im, 0, 0);
    c.globalAlpha = .5; c.drawImage(c.canvas, 1, 2);
  }, true);
  const map = canvasTex(2048, 2048, (c, w) => {
    const m = w / 160, q = v => (v + 80) * m;
    c.fillStyle = '#4f9438'; c.fillRect(0, 0, w, w);
    for (let i = -10; i < 10; i++) { c.fillStyle = i & 1 ? '#478a32' : '#5aa040'; c.fillRect(q(i * 8), 0, 8 * m, w); }
    c.globalAlpha = .16; for (let i = -10; i < 10; i++) if (i & 1) { c.fillStyle = '#1f4d14'; c.fillRect(0, q(i * 8), w, 8 * m); }
    c.globalAlpha = 1; c.lineWidth = .22 * m; c.strokeStyle = '#e9f2df'; c.setLineDash([1.2 * m, 2.2 * m]);
    c.beginPath(); c.arc(q(0), q(-10), 27.4 * m, PI, 0); c.lineTo(q(27.4), q(10)); c.arc(q(0), q(10), 27.4 * m, 0, PI); c.closePath(); c.stroke();
    // worn square around the pitch
    c.setLineDash([]); c.fillStyle = '#7fae55'; c.globalAlpha = .55; c.fillRect(q(-11), q(-12.5), 22 * m, 25 * m); c.globalAlpha = 1;
  });
  const mat = new THREE.MeshLambertMaterial({ map });
  mat.onBeforeCompile = sh => {
    sh.uniforms.nz = { value: noise };
    sh.fragmentShader = 'uniform sampler2D nz;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n float n1=texture2D(nz,vUv*90.).r,n2=texture2D(nz,vUv*13.).r; diffuseColor.rgb*=.52+.5*n1+.24*n2;');
  }; this.grassMat = mat;
  const g = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), mat); g.rotation.x = -PI / 2; g.receiveShadow = true; s.add(g);

  const p = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 24), this.pitchMat = new THREE.MeshLambertMaterial({ map: this.pitchTex('normal'), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  p.rotation.x = -PI / 2; p.position.y = .008; p.receiveShadow = true; s.add(p);

  const rope = new THREE.Mesh(new THREE.TorusGeometry(R, .16, 8, 140), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  rope.rotation.x = PI / 2; rope.position.y = .12; s.add(rope);
};

World.buildStands = function () {
  const s = this.scene, lathe = (pts, mat, seg = 72) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg), mat); s.add(m); return m; };
  // advertising boards, all invented names
  const ads = [['STARFRUIT SODA', '#ffd23f', '#b3122b'], ['TUKTUK TYRES', '#111111', '#ffffff'], ['PAPAYA PHONES', '#ff7a2f', '#ffffff'], ['MOONBEAM BATS', '#ffffff', '#6a1fb0'], ['HOT CHAI CO', '#0c7a63', '#fff2c9'], ['KITE AIRWAYS', '#1a62d6', '#ffffff']];
  this.adTex = canvasTex(3072, 96, (c, w, h) => ads.forEach((a, i) => {
    const x = i * w / 6; c.fillStyle = a[1]; c.fillRect(x, 0, w / 6, h); c.fillStyle = a[2]; c.font = '800 62px "Saira Condensed","Arial Narrow",sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(a[0], x + w / 12, h / 2 + 4);
  }), true);
  this.adTex.repeat.set(-5, 1);
  const board = new THREE.Mesh(new THREE.CylinderGeometry(65, 65, 1.15, 120, 1, true), new THREE.MeshBasicMaterial({ map: this.adTex, side: THREE.BackSide }));
  board.position.y = .6; s.add(board);

  const conc = new THREE.MeshLambertMaterial({ color: lin('#8f979c'), side: THREE.DoubleSide });
  const dark = new THREE.MeshLambertMaterial({ color: lin('#2b3138'), side: THREE.DoubleSide });
  const T1 = { r: 70, y: 1.8, n: 11, dr: 1.15, dy: .62 }, T2 = { r: 84, y: 12, n: 10, dr: 1.1, dy: .82 };
  lathe([[69, 0], [69, 1.6], [83, 8.9], [83, 11.3]], conc); lathe([[82.4, 11.2], [82.4, 12.6], [83, 12.6], [83.2, 11.4], [96, 21], [96, 31]], dark);
  // fascia ribbon and roof
  lathe([[82.35, 11.2], [82.35, 12.5]], new THREE.MeshBasicMaterial({ color: lin('#c8182c'), side: THREE.DoubleSide }));
  lathe([[79, 28.4], [79, 29.2], [97, 32.2], [97, 31.2], [79, 28.4]], new THREE.MeshLambertMaterial({ color: lin('#eef2f4'), side: THREE.DoubleSide }));
  // crowd
  const spots = [];
  for (const T of [T1, T2]) for (let i = 0; i < T.n; i++) {
    const rr = T.r + i * T.dr, N = Math.floor(2 * PI * rr / 1.12);
    for (let j = 0; j < N; j++) {
      const a = j / N * 2 * PI + i * .004;
      if (j % 34 < 2 || Math.random() < .1) continue;                       // aisles and empty seats
      if (T === T1 && Math.abs(Math.sin(a)) < .1) continue;                  // sight screens
      spots.push([Math.sin(a) * rr + rnd(-.12, .12), T.y + i * T.dy, Math.cos(a) * rr, a]);
    }
  }
  const mat = u => { const m = new THREE.MeshLambertMaterial({ color: 0xffffff }); m.onBeforeCompile = sh => {
    sh.uniforms.ct = u.t; sh.uniforms.ce = u.e;
    sh.vertexShader = 'uniform float ct,ce;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n float ph=fract(sin(dot(instanceMatrix[3].xz,vec2(12.98,78.23)))*43758.5); transformed.y+=ce*step(ph,ce+.25)*abs(sin(ct*(6.+ph*3.)+ph*20.))*.5;'); }; return m; };
  const body = new THREE.CylinderGeometry(.17, .27, .72, 5, 1, true), head = new THREE.OctahedronGeometry(.17, 0); body.translate(0, .36, 0); head.translate(0, .88, 0);
  const B = this.crowdB = new THREE.InstancedMesh(body, mat(this.crowdU), spots.length), H = new THREE.InstancedMesh(head, mat(this.crowdU), spots.length);
  const m4 = new THREE.Matrix4(), skins = ['#6b4226', '#8d5a34', '#b57a4e', '#d9a67c', '#efc9a4'].map(lin);
  spots.forEach((p, i) => { m4.makeRotationY(p[3] + PI); m4.setPosition(p[0], p[1], p[2]); B.setMatrixAt(i, m4); H.setMatrixAt(i, m4); H.setColorAt(i, skins[i * 7 % 5]); });
  B.frustumCulled = H.frustumCulled = false; s.add(B, H); this.crowdN = spots.length; this.paintCrowd('#d3222a', '#1c62c9');
  // sight screens
  for (const z of [-68, 68]) { const m = new THREE.Mesh(new THREE.BoxGeometry(13, 7, .4), new THREE.MeshLambertMaterial({ color: lin('#f4f6f7') })); m.position.set(0, 4, z); s.add(m); }
  // floodlights
  this.lampMat = new THREE.MeshBasicMaterial(); this.glows = [];
  const glow = canvasTex(128, 128, c => { const g = c.createRadialGradient(64, 64, 2, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.2, 'rgba(225,235,255,.55)'); g.addColorStop(1, 'rgba(180,200,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) / 6 * 2 * PI, x = Math.sin(a) * 103, z = Math.cos(a) * 103, G = new THREE.Group(); G.position.set(x, 0, z); G.rotation.y = a + PI;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.7, 1.3, 50, 8), conc); pole.position.y = 25;
    const pan = new THREE.Mesh(new THREE.BoxGeometry(13, 8, .8), dark); pan.position.y = 53; G.add(pole, pan);
    for (let k = 0; k < 20; k++) { const l = new THREE.Mesh(this.lampGeo || (this.lampGeo = new THREE.CircleGeometry(.95, 12)), this.lampMat); l.position.set((k % 5 - 2) * 2.5, 50.2 + Math.floor(k / 5) * 1.9, .5); G.add(l); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); sp.scale.set(46, 34, 1); sp.position.set(0, 53, 2); G.add(sp); this.glows.push(sp); s.add(G);
  }
  // big screens
  this.screen = document.createElement('canvas'); this.screen.width = 512; this.screen.height = 256;
  this.screenTex = new THREE.CanvasTexture(this.screen); this.screenTex.encoding = THREE.sRGBEncoding;
  for (const a of [PI * .83, PI * 1.17, PI * .17]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), new THREE.MeshBasicMaterial({ map: this.screenTex, fog: false })), f = new THREE.Mesh(new THREE.BoxGeometry(23, 12, 1), dark); m.position.set(Math.sin(a) * 80, 37, Math.cos(a) * 80); m.rotation.y = a + PI; f.position.set(Math.sin(a) * 80.7, 37, Math.cos(a) * 80.7); f.rotation.y = a; s.add(m, f); }
};
World.paintCrowd = function (c1, c2) {
  const pal = [c1, c1, c1, c2, c2, '#f4f4f0', '#ffd23f', '#e8e2d0', '#39424c', '#e8743b'].map(lin);
  for (let i = 0; i < this.crowdN; i++) this.crowdB.setColorAt(i, pal[Math.floor(Math.random() * pal.length)]);
  this.crowdB.instanceColor.needsUpdate = true;
};
World.showScreen = function (big, small, bg = '#111418') {
  const c = this.screen.getContext('2d'); c.fillStyle = bg; c.fillRect(0, 0, 512, 256); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  let f = 130; do c.font = `800 ${f -= 4}px "Saira Condensed","Arial Narrow",sans-serif`; while (c.measureText(big).width > 480 && f > 30);
  c.fillText(big, 256, 108); c.font = '600 42px "Saira Condensed","Arial Narrow",sans-serif'; c.fillText(small, 256, 212, 490); this.screenTex.needsUpdate = true;
};

World.buildStumps = function () {
  this.stumps = [];
  const wood = new THREE.MeshLambertMaterial({ color: lin('#e9b95e') }), g = new THREE.CylinderGeometry(.021, .021, .72, 8), b = new THREE.CylinderGeometry(.013, .013, .11, 6);
  g.translate(0, .36, 0);
  for (const e of [-1, 1]) {
    const set = { e, parts: [] };
    for (let i = -1; i < 2; i++) { const m = new THREE.Mesh(g, wood); m.castShadow = true; m.userData.home = [i * .095, 0, e * STUMP, 0]; set.parts.push(m); this.scene.add(m); }
    for (const x of [-.048, .048]) { const m = new THREE.Mesh(b, wood); m.userData.home = [x, .735, e * STUMP, PI / 2]; set.parts.push(m); this.scene.add(m); }
    this.stumps.push(set);
  }
  this.resetStumps();
};
World.resetStumps = function () { for (const s of this.stumps) { s.vel = null; for (const m of s.parts) { const h = m.userData.home; m.position.set(h[0], h[1], h[2]); m.rotation.set(0, 0, h[3]); } } };
World.breakStumps = function (e, power = 1, dir = e) {
  const s = this.stumps[e < 0 ? 0 : 1]; if (s.vel) return;
  s.vel = s.parts.map((m, i) => i < 3 ? { bail: 0, rx: dir * rnd(1.5, 5) * power * (Math.random() < .3 ? .15 : 1), rz: rnd(-1.5, 1.5) * power, vz: dir * rnd(.4, 2) * power } : { bail: 1, vx: rnd(-1.5, 1.5), vy: rnd(2, 4.2), vz: dir * rnd(1, 4) * power, s: rnd(8, 20) });
};
World.updateStumps = function (dt) {
  for (const s of this.stumps) if (s.vel) s.parts.forEach((m, i) => {
    const v = s.vel[i];
    if (v.bail) { if (m.position.y > .02) { v.vy -= 9.8 * dt; m.position.x += v.vx * dt; m.position.y = Math.max(.015, m.position.y + v.vy * dt); m.position.z += v.vz * dt; m.rotation.y += v.s * dt; } }
    else { const lim = PI / 2 - .03; if (Math.abs(m.rotation.x) < lim) { v.rx += Math.sin(m.rotation.x) * 14 * dt; m.rotation.x = clamp(m.rotation.x + v.rx * dt, -lim, lim); m.rotation.z += v.rz * dt * .4; m.position.z += v.vz * dt; } }
  });
};

/* ---------- fireworks ---------- */
World.fwN = 420;
World.initFire = function () {
  const g = new THREE.BufferGeometry(), n = this.fwN; this.fw = { p: new Float32Array(n * 3).fill(-999), v: new Float32Array(n * 3), c: new Float32Array(n * 3), life: 0, i: 0 };
  g.setAttribute('position', new THREE.BufferAttribute(this.fw.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.fw.c, 3));
  this.fw.m = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); this.fw.m.frustumCulled = false; this.fw.m.visible = false; this.scene.add(this.fw.m);
};
World.burst = function (x, y, z, col) {
  const f = this.fw, c = lin(col); f.life = 2.2; f.m.visible = true;
  for (let k = 0; k < 70; k++) { const i = f.i = (f.i + 1) % this.fwN, a = rnd(2 * PI), b = Math.acos(rnd(-1, 1)), s = rnd(9, 16); f.p.set([x, y, z], i * 3); f.v.set([Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s, Math.sin(b) * Math.sin(a) * s], i * 3); f.c.set([c.r, c.g, c.b], i * 3); }
  f.m.geometry.attributes.color.needsUpdate = true;
};
World.updateFire = function (dt) {
  const f = this.fw; if (f.life <= 0) return; f.life -= dt; for (let i = 0; i < f.p.length; i += 3) { f.v[i + 1] -= 6 * dt; for (let k = 0; k < 3; k++) { f.v[i + k] *= 1 - .9 * dt; f.p[i + k] += f.v[i + k] * dt; } }
  f.m.material.opacity = clamp(f.life / 1.2, 0, 1); f.m.geometry.attributes.position.needsUpdate = true; if (f.life <= 0) { f.m.visible = false; f.p.fill(-999); }
};

/* ---------- players ---------- */
const UA = .29, FA = .31, TH = .45, SH = .43, DOWN = new V3(0, -1, 0);
function capsule(r1, r2, len, sx = 1, sz = 1, seg = 10) {
  const p = []; for (let i = 0; i <= 4; i++) { const a = i / 4 * PI / 2; p.push(new THREE.Vector2(Math.sin(a) * r1 + 1e-4, Math.cos(a) * r1)); }
  for (let i = 0; i <= 4; i++) { const a = i / 4 * PI / 2; p.push(new THREE.Vector2(Math.cos(a) * r2 + 1e-4, -len - Math.sin(a) * r2)); }
  const g = new THREE.LatheGeometry(p.reverse(), seg); g.scale(sx, 1, sz); return g;
}
const G = {
  torso: (() => { const p = [[.001, .56], [.07, .555], [.15, .52], [.185, .45], [.185, .34], [.165, .18], [.16, .04], [.165, -.04], [.001, -.05]].reverse().map(a => new THREE.Vector2(...a)); const g = new THREE.LatheGeometry(p, 16); g.scale(1.12, 1, .72); return g; })(),
  pelvis: (() => { const g = new THREE.SphereGeometry(.17, 12, 8); g.scale(1.05, .72, .78); return g; })(),
  neck: new THREE.CylinderGeometry(.055, .065, .12, 8), head: (() => { const g = new THREE.SphereGeometry(.115, 16, 12); g.scale(.9, 1.15, 1); return g; })(),
  hair: (() => { const g = new THREE.SphereGeometry(.121, 14, 8, 0, PI * 2, 0, PI * .5); g.scale(.92, 1.1, 1.02); return g; })(),
  cap: (() => { const g = new THREE.SphereGeometry(.128, 16, 8, 0, PI * 2, 0, PI * .5); g.scale(.95, .95, 1.03); return g; })(),
  brim: (() => { const g = new THREE.CylinderGeometry(.1, .1, .014, 16, 1, false, -PI / 2, PI); g.scale(1, 1, 1.25); return g; })(),
  hat: new THREE.CylinderGeometry(.21, .21, .012, 20),
  helmet: (() => { const g = new THREE.SphereGeometry(.142, 18, 12, 0, PI * 2, 0, PI * .62); g.scale(.96, 1.08, 1.05); return g; })(),
  bar: (() => { const g = new THREE.TorusGeometry(.128, .006, 5, 16, PI); g.rotateX(PI / 2); return g; })(),
  ua: capsule(.062, .047, UA), sleeve: capsule(.073, .064, .15), fa: capsule(.046, .034, FA - .05), hand: (() => { const g = new THREE.SphereGeometry(.048, 8, 6); g.scale(.8, 1.3, 1); return g; })(),
  glove: (() => { const g = new THREE.SphereGeometry(.07, 10, 8); g.scale(.9, 1.25, 1); return g; })(),
  th: capsule(.092, .066, TH), sh: capsule(.066, .043, SH - .04), pad: capsule(.09, .082, SH - .1, 1, 1.12), padTop: (() => { const g = new THREE.SphereGeometry(.1, 10, 8); g.scale(1, 1, .8); return g; })(),
  shoe: (() => { const g = new THREE.SphereGeometry(.07, 10, 7); g.scale(.75, .7, 1.75); g.translate(0, 0, .045); return g; })(), num: new THREE.PlaneGeometry(.24, .24)
};
const numTex = [];
function numberTex(n) {
  return numTex[n] || (numTex[n] = canvasTex(64, 64, c => { c.fillStyle = '#fff'; c.font = '800 58px "Saira Condensed","Arial Narrow",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n, 32, 35); }));
}
const matCache = {};
const M_ = (hex, rough = .85) => matCache[hex] || (matCache[hex] = new THREE.MeshStandardMaterial({ color: lin(hex), roughness: rough }));
// a face drawn once per skin tone, wrapped round the head (front of the sphere is u = .25)
const faceCache = {};
function faceMat(i) {
  return faceCache[i] || (faceCache[i] = new THREE.MeshStandardMaterial({ roughness: .6, map: canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = SKIN[i]; c.fillRect(0, 0, w, h); const x = w * .25, y = h * .47;
    for (const s of [-1, 1]) {
      c.fillStyle = 'rgba(0,0,0,.14)'; c.beginPath(); c.ellipse(x + s * 21, y, 14, 9, 0, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.ellipse(x + s * 21, y + 1, 9, 6, 0, 0, 7); c.fill(); c.fillStyle = '#1b120c'; c.beginPath(); c.arc(x + s * 20, y + 1, 5, 0, 7); c.fill();
      c.lineWidth = 5; c.strokeStyle = '#1b120c'; c.beginPath(); c.moveTo(x + s * 11, y - 13); c.quadraticCurveTo(x + s * 22, y - 19, x + s * 33, y - 11); c.stroke();
    }
    c.fillStyle = 'rgba(0,0,0,.13)'; c.beginPath(); c.moveTo(x - 3, y + 2); c.lineTo(x + 9, y + 27); c.lineTo(x - 9, y + 27); c.fill();
    if (i % 2 === 0) { c.fillStyle = 'rgba(20,12,8,.72)'; c.beginPath(); c.ellipse(x, y + 52, 38, 26, 0, 0, 7); c.fill(); c.fillStyle = SKIN[i]; c.beginPath(); c.ellipse(x, y + 36, 22, 9, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(20,12,8,.72)'; c.fillRect(x - 15, y + 31, 30, 4); }
    c.fillStyle = '#8c3b34'; c.beginPath(); c.ellipse(x, y + 41, 13, 4, 0, 0, 7); c.fill();
  }) }));
}
// team shirt: side panels, chest band and collar; front of the torso is at the texture's edges
const shirtCache = {};
function shirtMat(a, b, tag) {
  const k = a + b + tag; return shirtCache[k] || (shirtCache[k] = new THREE.MeshStandardMaterial({ roughness: .8, map: canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = a; c.fillRect(0, 0, w, h); c.fillStyle = b; for (const u of [.25, .75]) { c.beginPath(); c.moveTo(w * u - 34, h); c.lineTo(w * u - 12, h * .3); c.lineTo(w * u + 12, h * .3); c.lineTo(w * u + 34, h); c.fill(); }
    c.fillRect(0, 0, w, h * .13); if (!tag) return;
    c.fillStyle = 'rgba(255,255,255,.92)'; c.font = '800 34px "Saira Condensed","Arial Narrow",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const x of [0, w]) c.fillText(tag, x, h * .5);
  }) }));
}
const SKIN = ['#7a4a2b', '#9a6238', '#c08a5c', '#dba981', '#efc7a2'];

const POSE0 = { jump: 0, hx: 0, hy: 0, sx: 0, sy: 0, sz: 0, nx: 0, ny: 0, lsx: 0, lsz: .12, le: -.25, rsx: 0, rsz: -.12, re: -.25, lhx: 0, lhz: .05, lk: .05, rhx: 0, rhz: -.05, rk: .05 };
const PK = Object.keys(POSE0);
const POSES = {
  stand: {}, hips: { lsz: .75, le: -1.75, rsz: -.75, re: -1.75, lsx: .3, rsx: .3 },
  ready: { sx: .55, nx: -.45, lhx: -.75, lk: 1.15, rhx: -.75, rk: 1.15, lhz: .2, rhz: -.2, lsx: -.75, rsx: -.75, le: -.35, re: -.35 },
  keep: { sx: .6, nx: -.55, lhx: -1.55, lk: 2.2, rhx: -1.55, rk: 2.2, lhz: .3, rhz: -.3, lsx: -.95, rsx: -.95, lsz: -.08, rsz: .08, le: -.25, re: -.25 },
  catchHi: { lsx: -2.5, rsx: -2.5, lsz: -.1, rsz: .1, le: -.4, re: -.4, nx: -.5, sx: -.1 },
  catchLo: { sx: .7, lsx: -1.1, rsx: -1.1, lsz: -.15, rsz: .15, le: -.2, re: -.2, lhx: -.9, lk: 1.3, rhx: -.3, rk: .8 },
  pick: { sx: 1.15, lsx: -1, rsx: -1, le: -.05, re: -.05, lhx: -.95, lk: 1.1, rhx: -.1, rk: .75 },
  dive: { hx: 1.35, sx: .1, nx: -.7, lsx: -2.7, rsx: -2.7, le: -.05, re: -.05, lhx: .15, rhx: -.1, lk: .4, rk: .2 },
  cock: { sy: -.7, sx: -.1, rsx: .4, rsz: -1.9, re: -1.5, lsx: -1.4, le: -.2, lhx: -.45, lk: .3, rhx: .25, rk: .3 },
  fling: { sy: .6, sx: .45, rsx: -1.9, rsz: -.2, re: -.15, lsx: .5, le: -.8, lhx: -.55, lk: .55, rhx: .4, rk: .4 },
  cheer: { lsx: -2.9, rsx: -2.9, lsz: .3, rsz: -.3, le: -.2, re: -.2, nx: -.25 },
  fist: { rsx: -2.6, re: -.7, lsx: -.4, le: -1.8, nx: -.2 },
  sad: { nx: .55, sx: .15, lsz: .1, rsz: -.1 }, appeal: { lsx: -2.4, rsx: -2.4, lsz: .5, rsz: -.5, le: -.15, re: -.15, sx: .15, lhx: -.5, lk: .8, rhx: -.5, rk: .8 },
  six: { lsx: -3.05, rsx: -3.05, lsz: .15, rsz: -.15, le: 0, re: 0 }, out: { rsx: -2.9, re: 0, rsz: -.1 }, wide: { lsz: 1.55, rsz: -1.55, le: 0, re: 0 }, noball: { rsz: -1.55, re: 0 }
};
function runPose(ph, amp = 1) {
  const s = Math.sin(ph), c = Math.cos(ph);
  return { sx: .22 * amp, nx: -.12, jump: Math.abs(c) * .05 * amp, lhx: -.95 * s * amp - .15, rhx: .95 * s * amp - .15, lk: (.35 + 1.15 * Math.max(0, c)) * amp, rk: (.35 + 1.15 * Math.max(0, -c)) * amp, lsx: 1 * s * amp, rsx: -1 * s * amp, le: -1.45, re: -1.45, sy: .18 * s * amp };
}

class Player {
  constructor(o) {
    // o: shirt, trim, pants, skin(0-4), num, batter, keeper, umpire
    const add = (p, g, m, x = 0, y = 0, z = 0, sh = true) => { const k = new THREE.Mesh(g, m); k.position.set(x, y, z); k.castShadow = sh; p.add(k); return k; };
    const grp = (p, x, y, z) => { const k = new THREE.Group(); k.position.set(x, y, z); p.add(k); return k; };
    const shirt = M_(o.shirt), pants = M_(o.pants), skin = M_(SKIN[o.skin], .6), white = M_('#f6f4ee'), trim = M_(o.trim);
    this.root = new THREE.Group(); this.o = o; World.scene.add(this.root);
    const h = this.hips = grp(this.root, 0, .93, 0); add(h, G.pelvis, pants);
    const sp = this.spine = grp(h, 0, .03, 0); add(sp, G.torso, o.umpire ? shirt : shirtMat(o.shirt, o.trim, o.tag || ''));
    if (o.num) { const n = add(sp, G.num, new THREE.MeshBasicMaterial({ map: numberTex(o.num), transparent: true, polygonOffset: true, polygonOffsetFactor: -4 }), 0, .31, -.142, false); n.rotation.y = PI; n.rotation.x = .05; }
    add(sp, G.neck, skin, 0, .58, 0);
    const hd = this.head = grp(sp, 0, .72, .015); add(hd, G.head, faceMat(o.skin));
    if (o.batter) { add(hd, G.helmet, trim, 0, .015, -.005); add(hd, G.brim, trim, 0, .035, .1); for (let i = 0; i < 3; i++) add(hd, G.bar, M_('#c9ced2', .3), 0, -.015 - i * .038, .03, false); }
    else if (o.umpire) { add(hd, G.cap, M_('#1c1f24'), 0, .03, 0); add(hd, G.hat, M_('#1c1f24'), 0, .035, 0); }
    else { add(hd, G.hair, M_('#17100c'), 0, .008, -.012); add(hd, G.cap, trim, 0, .025, 0); add(hd, G.brim, trim, 0, .03, .085); }
    const arm = s => { const a = grp(sp, s * .205, .46, 0); add(a, G.sleeve, trim); add(a, G.ua, skin); const e = grp(a, 0, -UA, 0); add(e, G.fa, skin); add(e, o.batter || o.keeper ? G.glove : G.hand, o.batter ? white : o.keeper ? trim : skin, 0, -FA, 0); return [a, e]; };
    [this.shL, this.elL] = arm(1); [this.shR, this.elR] = arm(-1);
    const leg = s => { const a = grp(h, s * .1, -.03, 0); add(a, G.th, pants); const k = grp(a, 0, -TH, 0); add(k, G.sh, pants); if (o.batter || o.keeper) { add(k, G.pad, white, 0, -.03, .02); add(k, G.padTop, white, 0, .03, .03); } add(k, G.shoe, white, 0, -SH, .02); return [a, k]; };
    [this.hipL, this.knL] = leg(1); [this.hipR, this.knR] = leg(-1);
    this.nodes = [this.root, this.hips, this.spine, this.head, this.shL, this.elL, this.shR, this.elR, this.hipL, this.knL, this.hipR, this.knR];
    if (o.batter) {
      const b = this.bat = new THREE.Group(), wood = M_('#e8c88d', .55); this.root.add(b);
      const inr = new THREE.Group(); inr.rotation.y = PI / 2; b.add(inr);
      add(inr, new THREE.CylinderGeometry(.018, .018, .32, 8), M_(o.shirt, .6), 0, -.08, 0);
      add(inr, new THREE.BoxGeometry(.108, .56, .034), wood, 0, -.5, 0); add(inr, new THREE.BoxGeometry(.04, .5, .035), wood, 0, -.5, -.02);
      add(inr, new THREE.PlaneGeometry(.07, .2), M_(o.trim, .5), 0, -.36, .0185, false);
      this.nodes.push(b); this.grip = new V3(-.05, .9, .3); this.bdir = new V3(-.3, -.9, .1).normalize();
    }
    const sh = this.blob = new THREE.Mesh(Player.blobG || (Player.blobG = new THREE.CircleGeometry(.42, 18)), Player.blobM || (Player.blobM = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .22, depthWrite: false })));
    sh.rotation.x = -PI / 2; sh.position.y = .02; this.root.add(sh);
    this.cur = { ...POSE0 }; this.ph = rnd(6); this.mode = 'stand'; this.home = new V3(); this.speed = 0;
  }
  dispose() { World.scene.remove(this.root); }
  place(x, z, yaw) { this.root.position.set(x, 0, z); if (yaw !== undefined) this.root.rotation.y = yaw; }
  face(x, z, dt) { const w = Math.atan2(x - this.root.position.x, z - this.root.position.z); let d = (w - this.root.rotation.y) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; this.root.rotation.y += d * (dt === undefined ? 1 : 1 - Math.exp(-dt * 12)); }
  pose(p, dt, rate = 12) {
    const c = this.cur, k = dt === undefined ? 1 : 1 - Math.exp(-dt * rate); for (const n of PK) c[n] += ((p[n] === undefined ? POSE0[n] : p[n]) - c[n]) * k; this.apply();
  }
  apply() {
    const c = this.cur, leg = (x, z, k) => TH * Math.cos(x) * Math.cos(z) + SH * Math.cos(x + k) * Math.cos(z) + .075;
    let y = Math.max(leg(c.lhx, c.lhz, c.lk), leg(c.rhx, c.rhz, c.rk)); y = mix(y, .32, clamp((c.hx - .4), 0, 1));
    this.hips.position.y = y + c.jump; this.hips.rotation.set(c.hx, c.hy, 0); this.spine.rotation.set(c.sx, c.sy, c.sz); this.head.rotation.set(c.nx, c.ny, 0);
    this.shL.rotation.set(c.lsx, 0, c.lsz); this.elL.rotation.set(c.le, 0, 0); this.shR.rotation.set(c.rsx, 0, c.rsz); this.elR.rotation.set(c.re, 0, 0);
    this.hipL.rotation.set(c.lhx, 0, c.lhz); this.knL.rotation.set(c.lk, 0, 0); this.hipR.rotation.set(c.rhx, 0, c.rhz); this.knR.rotation.set(c.rk, 0, 0);
  }
  // move towards a spot; returns true once there
  go(x, z, spd, dt) {
    const p = this.root.position, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), st = spd * dt;
    if (d <= Math.max(st, .04)) { p.x = x; p.z = z; return true; }
    p.x += dx / d * st; p.z += dz / d * st; this.face(x, z, dt); this.ph += dt * (3.2 + spd * 1.35); this.pose(runPose(this.ph, clamp(spd / 6, .35, 1)), dt, 18); return false;
  }
  setBat(grip, dir, both = true) {
    this.grip.copy(grip); this.bdir.copy(dir).normalize(); this.bat.position.copy(grip); this.bat.quaternion.setFromUnitVectors(DOWN, this.bdir);
    this.root.updateMatrixWorld(true);
    const g = this.root.localToWorld(grip.clone()), g2 = this.root.localToWorld(grip.clone().addScaledVector(this.bdir, .11));
    this.ik(this.shR, this.elR, g2, new V3(-.7, -.6, -.3)); if (both) this.ik(this.shL, this.elL, g, new V3(.8, -.4, .1));
  }
  ik(sh, el, world, pole) {
    const T = this.spine.worldToLocal(world), S = sh.position, v = T.sub(S), d = clamp(v.length(), .1, UA + FA - .004); v.normalize();
    const ca = clamp((UA * UA + d * d - FA * FA) / (2 * UA * d), -1, 1), sa = Math.sqrt(1 - ca * ca), pr = pole.addScaledVector(v, -pole.dot(v)).normalize();
    const E = v.clone().multiplyScalar(ca).addScaledVector(pr, sa); sh.quaternion.setFromUnitVectors(DOWN, E);
    const f = v.multiplyScalar(d).addScaledVector(E, -UA).normalize().applyQuaternion(sh.quaternion.clone().invert()); el.quaternion.setFromUnitVectors(DOWN, f);
  }
  handPos(out) { return this.elR.localToWorld(out.set(0, -FA - .05, .02)); }
}
