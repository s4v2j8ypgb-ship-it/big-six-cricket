// Game: input, ball physics, batting, bowling, fielding, cameras, replays, screens.
'use strict';
const $ = id => document.getElementById(id);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cricket.' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('cricket.' + k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { localStorage.removeItem('cricket.' + k); } catch (e) { } } };
const opt = Object.assign({ me: 0, opp: 1, overs: 2, diff: 0, time: 'day', auto: true, replay: true, sound: true, comm: true, bview: 0, scam: 0, pitch: 'any', cf: null }, store.get('opt', {}));
// win: timing window, ts: how much the ball is slowed for you, gaps: how well an unaimed shot finds space, brain: how cleverly the computer bowls
const DIFF = [
  { n: 'Easy', win: .78, ts: .62, spd: 6.4, aiSig: .073, aiCatch: .92, zone: .065, gaps: 3, brain: .45 },
  { n: 'Medium', win: .68, ts: .72, spd: 6.7, aiSig: .068, aiCatch: .96, zone: .052, gaps: 2, brain: .7 },
  { n: 'Hard', win: .58, ts: .84, spd: 6.9, aiSig: .058, aiCatch: .985, zone: .04, gaps: 1, brain: 1 }];
const LEAD = .16, ZC = 9.15, GRAV = 9.8;       // swing lead time, contact plane
let M = null;                                   // match state (plain JSON)
const g = { phase: 'menu', t: 0, ts: 1, clock: 0, stick: { x: 0, y: 0 }, keys: {}, paused: false, F: [], bats: [], umps: [], field: 0, shot: 'natural', exc: .15 };
const rec = Object.assign({ played: 0, wins: 0, six: 0, four: 0, top: 0, high: 0, wk: 0, bestW: 0, row6: 0, rowW: 0, hard: 0, cups: 0, chases: 0, supers: 0, got: [] }, store.get('rec', {}));
const D3 = () => DIFF[M.diff], userBats = () => M.local ? g.hand === 'bat' : Match.cur(M).side === 0; // local: two people sharing one phone

/* ---------- sound ---------- */
const Snd = {
  // iPhones mute web sound when the ring/silent switch is on silent; asking for "playback" makes it act like a video instead
  unlock() {
    try { if (navigator.audioSession) { navigator.audioSession.type = 'playback'; return; } } catch (e) { }
    if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) return;
    try { // older iPhones: a silent track playing alongside has the same effect
      if (!this.sil) { const n = 4000, b = new DataView(new ArrayBuffer(44 + n)), w = (o, t) => [...t].forEach((x, i) => b.setUint8(o + i, x.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); w(36, 'data'); b.setUint32(40, n, true); for (let i = 0; i < n; i++) b.setUint8(44 + i, 128); const a = this.sil = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }))); a.loop = true; a.setAttribute('playsinline', ''); }
      if (this.sil.paused) this.sil.play().catch(() => { });
    } catch (e) { }
  },
  start() {
    if (opt.sound) this.unlock(); if (this.c) { if (this.c.state !== 'running') this.c.resume().catch(() => { }); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    try {
      const c = this.c = new A(), n = this.buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.out = c.createGain(); this.out.gain.value = opt.sound ? 1 : 0; this.out.connect(c.destination);
      this.crowd = c.createGain(); this.crowd.gain.value = 0;
      for (const [f, q, v] of [[420, .8, 1], [950, 1.1, .5]]) { const s = c.createBufferSource(), b = c.createBiquadFilter(), k = c.createGain(); s.buffer = n; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; k.gain.value = v; s.connect(b).connect(k).connect(this.crowd); s.start(0, f / 400); }
      this.crowd.connect(this.out); const z = this.vox = c.createDynamicsCompressor(); z.threshold.value = -16; z.ratio.value = 6; z.connect(this.out); this.load('test_0'); c.resume().catch(() => { });
    } catch (e) { this.c = null; }
  },
  noise(f, q, v, len, type = 'bandpass', when = 0) { const c = this.c; if (!c) return; const t = c.currentTime + when, s = c.createBufferSource(), b = c.createBiquadFilter(), k = c.createGain(); s.buffer = this.buf; b.type = type; b.frequency.value = f; b.Q.value = q; k.gain.setValueAtTime(v, t); k.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(b).connect(k).connect(this.out); s.start(t, rnd(2)); s.stop(t + len); },
  tone(f, f2, v, len, type = 'sine', when = 0) { const c = this.c; if (!c) return; const t = c.currentTime + when, o = c.createOscillator(), k = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + len); k.gain.setValueAtTime(v, t); k.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(k).connect(this.out); o.start(t); o.stop(t + len); },
  bat(p) { this.noise(1500, 1.2, .5 + p * .6, .07); this.tone(420 + p * 160, 150, .5 + .4 * p, .1, 'triangle'); },
  bounce() { this.tone(120, 60, .25, .06); }, catch_() { this.noise(500, 1, .5, .07); },
  stumps() { for (let i = 0; i < 5; i++) { this.tone(rnd(900, 1500), 500, .3, .09, 'triangle', i * .045); this.noise(2600, 2, .35, .06, 'bandpass', i * .045); } },
  ui() { this.tone(520, 760, .08, .07, 'triangle'); },
  horn() { [392, 523, 659, 784].forEach((f, i) => this.tone(f, f, .12, .24, 'sawtooth', i * .13)); },
  // recorded commentary: files load once, a new call cuts off the old one
  clips: {}, load(id) { return this.clips[id] || (this.clips[id] = (this.pack = this.pack || fetch('commentary.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).catch(e => { this.pack = null; throw e; })).then(b => b.slice(...CLIPS[id])).then(b => new Promise((ok, no) => this.c.decodeAudioData(b, ok, no))).catch(() => { delete this.clips[id]; return null; })); },
  hush() { this.vt = (this.vt || 0) + 1; this.talk = false; if (this.vs) try { this.vs.stop(); } catch (e) { } this.vs = null; if (this.spoke) try { speechSynthesis.cancel(); } catch (e) { } this.spoke = false; },
  voice(ids) {
    this.hush(); if (!this.c || !opt.comm || !opt.sound) return; if (this.c.state !== 'running') this.c.resume().catch(() => { }); const tk = this.vt; ids.forEach(i => this.load(i[0]));
    const next = async i => {
      if (i >= ids.length) { this.talk = false; return; } const b = await this.load(ids[i][0]); if (tk !== this.vt) return; if (i) caption(ids[i][1], ids[i][2]); const done = () => { if (tk === this.vt) setTimeout(() => tk === this.vt && next(i + 1), 220); };
      if (!b) { // the recording did not load: use the phone's own voice
        try { const u = new SpeechSynthesisUtterance(ids[i][2]); u.lang = 'en-GB'; u.rate = 1.1; u.onend = u.onerror = done; this.spoke = true; speechSynthesis.speak(u); } catch (e) { done(); } return;
      }
      const s = this.c.createBufferSource(), k = this.c.createGain(); s.buffer = b; k.gain.value = 2.1; s.connect(k).connect(this.vox); s.onended = done; s.start(); this.vs = s; this.talk = true;
    };
    next(0);
  },
  tick(e) { if (this.c && this.crowd) this.crowd.gain.setTargetAtTime((.03 + e * .26) * (this.talk ? .4 : 1), this.c.currentTime, .12); }
};
// small taps through the phone, only in the installed app
function buzz(style) { try { const h = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics; if (h) h.impact({ style }).catch(() => { }); } catch (e) { } }
function speak(t) { $('say').textContent = t; $('say').style.opacity = 1; g.sayT = 3.6; }
function caption(who, t) { speak(t); const b = document.createElement('b'); b.textContent = VOICES[who]; $('say').prepend(b, document.createElement('br')); }
// commentary: first key is the call, the second (sometimes) Sunny's reply; avoids repeating the last line used
const lastLine = {};
function call(key, reply, odds = .55) {
  if (g.auto) return; const ids = [key, reply && Math.random() < odds ? reply : null].filter(Boolean).map(k => { const n = LINES[k].length; let i = Math.floor(rnd(n)); if (n > 1 && i === lastLine[k]) i = (i + 1) % n; lastLine[k] = i; const [w, t] = [LINES[k][i][0], LINES[k][i].slice(2)]; return [`${k}_${i}`, w, t]; });
  caption(ids[0][1], ids[0][2]); Snd.voice(ids);
}
function banner(t, sub = '', c = '#c8182c') { const b = $('banner'); b.children[0].textContent = t; b.children[1].textContent = sub; b.style.setProperty('--bc', c); b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }
function timing(t) { const b = $('tim'); b.textContent = t; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }

/* ---------- fields: [x, z]; off side is +x, batter at z=+10 ---------- */
// nine fielders (bowler and keeper are extra), never more than 5 on either side of the pitch
const SIDE = 5;
const FIELDS = [
  { n: 'Balanced', p: [[2.4, 18.6], [28, 5], [25, -13], [12, -27], [-13, -26], [-28, -8], [-31, 11], [-28, 47], [50, -22]] },
  { n: 'Attacking', p: [[2.3, 18.6], [4.2, 18], [22, 4], [22, -11], [11, -24], [-12, -23], [-24, -5], [-26, 11], [-27, 47]] },
  { n: 'Defensive', p: [[30, 48], [54, 8], [47, -30], [20, -54], [-20, -54], [-48, -28], [-54, 13], [19, -13], [-20, -11]] },
  { n: 'My field', p: null }];
function goodField(p) { // checks a saved field or one sent by the other phone
  if (!Array.isArray(p) || p.length !== 9) return null; const q = p.map(a => Array.isArray(a) && a.length === 2 && a.every(v => typeof v === 'number' && isFinite(v)) ? spotOk(a[0], a[1]) : null);
  return q.includes(null) || q.filter(a => a[0] > 0).length > SIDE || q.filter(a => a[0] < 0).length > SIDE ? null : q;
}
function spotOk(x, z, side) { // inside the rope and off the pitch
  const s = side || (x < 0 ? -1 : 1); x = s * Math.max(s * x, Math.abs(z) < 13.5 ? 3 : 1); const d = Math.hypot(x, z); if (d > 59) { x *= 59 / d; z *= 59 / d; } return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
}
const myField = () => goodField(opt.cf) || FIELDS[0].p;
function curField() {
  if (M.net && userBats()) return g.netF || FIELDS[g.field].p; if (userBats() && !M.local) return g.aiF || FIELDS[g.field].p; return FIELDS[g.field].p || myField();
}
// the computer's captain moves one or two fielders to where you have been scoring
function planAiField() {
  const I = Match.cur(M), d = D3(), f = FIELDS[g.field = I.b / 6 < M.overs * .3 ? 1 : Math.random() < .6 ? 0 : 2], p = f.p.map(a => a.slice()), used = new Set();
  const hot = (M.hot || []).slice(-10), bins = {}; for (const [a, r] of hot) { const k = Math.round(a / 24); bins[k] = (bins[k] || 0) + r; }
  const top = Object.entries(bins).sort((a, b) => b[1] - a[1]).slice(0, d.brain > .6 ? 2 : 1);
  for (const [k, w] of top) { if (w < 3 || Math.random() > d.brain + .2) continue; const a = k * 24 * PI / 180, r = w > 5 ? 52 : 28, x = Math.sin(a) * r, z = ZC - Math.cos(a) * r; let b = -1, bd = 1e9; p.forEach((q, i) => { const e = Math.hypot(q[0] - x, q[1] - z); if (!used.has(i) && q[0] * x > 0 && e < bd) { bd = e; b = i; } }); if (b >= 0) { used.add(b); p[b] = spotOk(x, z); } }
  g.aiF = p;
}

/* ---------- building the sides ---------- */
function buildSides() {
  [...g.F, ...g.bats, ...g.umps].forEach(p => p.dispose());
  const I = Match.cur(M), T = Match.team(M, 1 - I.side);
  g.F = T.players.map((p, i) => new Player({ shirt: T.c, pants: T.c, trim: T.t, tag: T.s, skin: p.skin, num: i + 1, keeper: i === 3 }));
  g.umps = [0, 1].map(i => new Player({ shirt: '#b9d3e6', pants: '#1c1f24', trim: '#1c1f24', skin: 1 + i * 2, umpire: true }));
  g.bats = [null, null]; newBatter(0, I.s); newBatter(1, I.n);
  World.paintCrowd(TEAMS[M.me].c, TEAMS[M.opp].c); refreshNodes();
}
function newBatter(slot, idx) {
  const I = Match.cur(M), T = Match.team(M, I.side); if (g.bats[slot]) g.bats[slot].dispose();
  const p = g.bats[slot] = new Player({ shirt: T.c, pants: T.c, trim: T.t, tag: T.s, skin: T.players[idx].skin, num: idx + 1, batter: true }); p.idx = idx; return p;
}
function refreshNodes() { g.nodes = [...g.F, ...g.bats].flatMap(p => p.nodes).concat(...World.stumps.map(s => s.parts)); g.rec = []; }

const LIFT = [new V3(-.32, 1.12, .2), new V3(-.55, .8, -.08)], REST = [new V3(-.02, .84, .3), new V3(-.28, -.92, .1)];
const SWINGS = { // [contact dir, mid dir, follow dir, mid grip, follow grip]
  drive: [new V3(.05, -1, .12), new V3(.95, .05, .1), new V3(.1, .75, -.65), new V3(.62, 1.25, .3), new V3(.25, 1.62, .1)],
  pull: [new V3(.35, -.12, .93), new V3(.95, .15, -.1), new V3(-.1, .35, -.93), new V3(.5, 1.25, .1), new V3(.12, 1.42, -.05)],
  cut: [new V3(-.05, -.2, .98), new V3(.75, -.05, .66), new V3(.75, .55, .25), new V3(.25, 1.15, .5), new V3(.35, 1.4, .3)],
  glance: [new V3(-.05, -1, .15), new V3(.35, -.6, -.6), new V3(.3, -.1, -.95), new V3(.4, 1.0, .15), new V3(.35, 1.1, 0)],
  sweep: [new V3(.3, -.3, .9), new V3(.93, -.05, .15), new V3(.1, .35, -.93), new V3(.5, .85, .1), new V3(.2, 1.2, 0)],
  reverse: [new V3(.1, -.35, .93), new V3(-.15, -.05, .98), new V3(-.7, .4, .6), new V3(.3, .8, .45), new V3(.1, 1.1, .35)],
  scoop: [new V3(.8, -.55, .25), new V3(.6, .5, .05), new V3(-.1, .95, -.3), new V3(.5, .95, .25), new V3(.25, 1.3, .1)],
  heli: [new V3(.05, -1, .12), new V3(.8, .55, -.2), new V3(-.75, .45, -.45), new V3(.55, 1.45, .2), new V3(.05, 1.85, .05)],
  cover: [new V3(.02, -1, .2), new V3(.72, -.1, .68), new V3(-.2, .78, -.5), new V3(.62, 1.2, .52), new V3(.26, 1.6, .16)],
  square: [new V3(-.05, -.55, .85), new V3(.55, .02, .84), new V3(.72, .6, .2), new V3(.34, 1.05, .62), new V3(.36, 1.42, .3)],
  block: [new V3(-.18, -1, .08), new V3(-.12, -1, .05), new V3(-.12, -1, .05), new V3(.42, .98, .36), new V3(.42, .98, .36)] };
const BP = { // body poses for a batter (left side towards the bowler)
  stance: { sx: .42, ny: 1.25, nx: -.15, lhx: -.38, rhx: -.38, lk: .62, rk: .62, lhz: .17, rhz: -.17 },
  lift: { sx: .34, sy: -.3, ny: 1.4, lhx: -.32, rhx: -.38, lk: .5, rk: .6, lhz: .22, rhz: -.16 } };
// each shot: loaded (foot down, bat high), at contact, and the finish
const F = { lhx: -.42, lhz: .58, lk: .72, rhx: .04, rhz: -.42, rk: .22 }, B = { rhx: -.3, rhz: -.34, rk: .55, lhx: -.2, lhz: .16, lk: .32 };
const BODY = {
  drive: [{ ...F, sx: .36, sz: -.2, sy: -.42 }, { ...F, sx: .44, sz: -.34, sy: -.02, lk: .95, lhx: -.52 }, { ...F, sx: .1, sz: -.24, sy: .62, lk: .8, rhx: .2, rhz: -.34, rk: .62 }],
  cover: [{ ...F, sx: .42, sz: -.16, sy: -.5, lhx: -.62 }, { ...F, sx: .54, sz: -.3, sy: -.12, lhx: -.78, lk: 1.05 }, { ...F, sx: .2, sz: -.22, sy: .5, lhx: -.7, lk: .9, rhx: .24, rk: .66 }],
  loft: [{ ...F, sx: .3, sz: -.1, sy: -.55 }, { ...F, sx: .3, sz: -.16, sy: .05, lk: .7 }, { ...F, sx: -.14, sz: -.06, sy: .95, lhz: .44, lk: .28, lhx: -.2, rhx: .24, rhz: -.3, rk: .8 }],
  pull: [{ ...B, sx: .22, sy: -.62 }, { ...B, sx: .2, sy: .3, hy: .3, lhz: .34, lhx: -.3, rk: .42 }, { ...B, sx: .06, sy: 1.0, hy: .62, lhx: -.12, lhz: .36, rhx: .12, rhz: -.3, rk: .7 }],
  cut: [{ ...B, sx: .34, sy: -.66, rhx: -.46 }, { ...B, sx: .5, sy: -.3, rhx: -.56, rk: .72 }, { ...B, sx: .34, sy: .18, rhx: -.46, rk: .6, lk: .22 }],
  square: [{ ...F, sx: .46, sz: -.08, sy: -.66, lhx: -.84, lk: .95 }, { ...F, sx: .62, sz: -.14, sy: -.28, lhx: -1.0, lk: 1.28, rhx: .22, rk: .72 }, { ...F, sx: .36, sz: -.1, sy: .26, lhx: -.95, lk: 1.2, rhx: .26, rk: .8 }],
  glance: [{ ...F, sx: .36, sz: -.12, sy: -.3, lhz: .34, lhx: -.3 }, { ...F, sx: .46, sz: -.16, sy: .08, lhz: .38, lk: .62 }, { ...F, sx: .24, sz: -.06, sy: .7, lhz: .34, lk: .5, rk: .45 }],
  sweep: [{ hy: .9, sx: .42, sy: -.55, lhx: -1.2, lk: 1.3, rhx: .05, rk: 1.6 }, { hy: 1, sx: .5, sy: -.05, lhx: -1.35, lk: 1.45, rhx: .05, rk: 1.85 }, { hy: 1.05, sx: .4, sy: .6, lhx: -1.35, lk: 1.45, rhx: .05, rk: 1.85 }],
  reverse: [{ hy: .8, sx: .45, sy: .35, lhx: -1.2, lk: 1.3, rhx: .05, rk: 1.6 }, { hy: .8, sx: .5, sy: -.1, lhx: -1.35, lk: 1.45, rhx: .05, rk: 1.85 }, { hy: .7, sx: .36, sy: -.6, lhx: -1.35, lk: 1.45, rhx: .05, rk: 1.85 }],
  scoop: [{ hy: .9, sx: .4, lhx: -1.0, lk: 1.25, rhx: -.2, rk: 1.2 }, { hy: 1.1, sx: .55, lhx: -1.2, lk: 1.5, rhx: -.1, rk: 1.5 }, { hy: 1.1, sx: .1, sy: .3, lhx: -1.0, lk: 1.2, rhx: -.1, rk: 1.3 }],
  heli: [{ ...F, sx: .34, sz: -.06, sy: -.6, lhz: .46 }, { ...F, sx: .4, sz: .02, sy: .05, lhz: .46, lk: .75 }, { ...F, sx: -.16, sz: .06, sy: .9, lhz: .38, lk: .3, lhx: -.15, rk: .6 }],
  block: [{ ...F, sx: .42, sz: -.26, sy: -.2, lhx: -.5 }, { ...F, sx: .58, sz: -.36, sy: -.12, lhx: -.62, lk: 1.0 }, { ...F, sx: .58, sz: -.36, sy: -.12, lhx: -.62, lk: 1.0 }]
};
const blend = (a, b, k) => { const o = {}; for (const n of PK) o[n] = mix(a[n] === undefined ? POSE0[n] : a[n], b[n] === undefined ? POSE0[n] : b[n], k); return o; };
const ease = k => k * k * (3 - 2 * k), qs = new THREE.Quaternion(), q0 = new THREE.Quaternion();
// swing the bat round an arc instead of a straight line between two directions
function arc(a, b, k) { const A = a.clone().normalize(), B_ = b.clone().normalize(); qs.setFromUnitVectors(A, B_); return A.applyQuaternion(q0.identity().slerp(qs, k)); }
function batShot(p, dt) {
  const S = g.swing, D = g.D, H = g.H, ph = g.phase, rp = p.root.position, live = ph === 'delivery' || ph === 'play' || ph === 'dead', kneels = S && /sweep|reverse|scoop/.test(S.shot);
  const left = D ? (D.tc - D.t) / g.ts : 9, full = D && D.pz > 4.6, back = S ? ['pull', 'cut'].includes(S.shot) : !full;
  // feet: across to the line, then forward to a full ball or back to a short one
  if (live && ph === 'delivery' && !D.done && left < .75) { const tx = clamp(g.cp.x - .54, -1.2, .28), tz = 9.5 + (S || left < .55 ? back ? .26 : -.2 : 0), k = 1 - Math.exp(-dt * 7.5); rp.x += (tx - rp.x) * k; rp.z += (tz - rp.z) * k; }
  const look = o => { // eyes on the ball the whole way
    const b = World.ball.position, a = Math.atan2(b.x - rp.x, b.z - rp.z) - p.root.rotation.y; let y = a; while (y > PI) y -= 2 * PI; while (y < -PI) y += 2 * PI; const c = p.cur; o.ny = live || ph === 'runup' ? clamp(y - c.sy - c.hy, -1.25, 1.35) : clamp(1.3 - c.sy, -1, 1.35); o.nx = (live && (D && !D.done) && left < .25 ? .28 : 0) - .3 * (o.sx || 0); return o;
  };
  if (!S) {
    const up = ph === 'delivery' || (ph === 'runup' && g.t > g.dur - .45), L = up ? LIFT : REST, k = 1 - Math.exp(-dt * (up ? 7 : 9)); let T = up ? BP.lift : BP.stance;
    if (ph === 'delivery' && left < .5) T = blend(BP.lift, BODY[full ? 'drive' : 'pull'][0], ease(clamp((.5 - left) / .3, 0, 1))); // step into the ball before the swing
    p.pose(look({ ...T }), dt, 9); p.grip.lerp(L[0], k); p.bdir.lerp(L[1], k); p.setBat(p.grip.clone(), p.bdir.clone()); if (!up) p.grip.y = L[0].y + Math.max(0, Math.sin(g.clock * 9)) * .02; return;
  }
  if (!S.g0) { S.g0 = p.grip.clone(); S.d0 = p.bdir.clone(); }
  S.t += dt; const W = SWINGS[S.shot], u = S.t / S.dur, Bd = BODY[S.type === 'loft' && /^(drive|cover)$/.test(S.shot) ? 'loft' : S.shot] || BODY.drive;
  const lb = new V3(-(ZC - rp.z), g.cp.y, g.cp.x - rp.x), cg = lb.clone().addScaledVector(W[0].clone().normalize(), -.6); cg.x = clamp(cg.x, .02, .55); cg.y = clamp(cg.y, kneels ? .5 : .68, 1.45); cg.z = clamp(cg.z, .16, .62);
  if (u < 1) { // downswing: hands lead, the blade whips through late
    const h = Math.pow(u, 1.35), d = Math.pow(u, 2.1), top = LIFT[0].clone().add(new V3(-.06, .06, 0)), m = u < .3 ? S.g0.clone().lerp(top, u / .3 * .6) : S.g0.clone().lerp(top, .6), gr = m.lerp(cg, h); gr.y -= Math.sin(h * PI) * .05;
    p.pose(look(blend(Bd[0], Bd[1], ease(u))), dt, 18); p.grip.copy(gr); p.setBat(gr, arc(S.d0, W[0], d)); return;
  }
  // follow through: quick off the ball, slowing into the finish, held, then relaxed
  const len = S.type === 'block' ? .2 : S.type === 'ground' && S.tier !== 'miss' ? .5 : .46, v = clamp((S.t - S.dur) / len, 0, 1), e = 1 - Math.pow(1 - v, 2.4), two = (a, b, c) => e < .42 ? arc(a, b, e / .42) : arc(b, c, (e - .42) / .58), tw = (a, b, c) => { const k = e, i = 1 - k; return a.clone().multiplyScalar(i * i).addScaledVector(b, 2 * i * k).addScaledVector(c, k * k); };
  const rest = S.type === 'block' ? 0 : ease(clamp((S.t - S.dur - len - .35) / .5, 0, 1));
  p.pose(look(blend(blend(Bd[1], Bd[2], ease(v)), BP.stance, rest * .6)), dt, 13);
  const gr = tw(cg, W[3], W[4]), di = two(W[0], W[1], W[2]); if (rest) { gr.lerp(new V3(.1, .95, .32), rest); di.lerp(new V3(.1, -.9, .25), rest).normalize(); } p.setBat(gr, di);
}

/* ---------- match flow ---------- */
const save = () => { if (!M.mode) store.set('match', M); };
const PITCHES = ['green', 'cloudy', 'dry', 'fast'], pickPitch = k => PITCHES.includes(k) ? k : PITCHES[Math.floor(rnd(4))], P_ = () => PITCH[M && M.pitch] || PITCH.normal;
function startMatch(o) {
  o = { ...o, pitch: pickPitch(o.pitch || opt.pitch) }; M = Match.create(o); M.stage = 'play'; M.needBowler = true; enterMatch();
}
function enterMatch() {
  g.aiF = null; g.rep = { k: '', n: 0 }; if (g.field === 3 && !opt.cf) g.field = 0; save(); g.fw = 0; g.six = g.wks = 0; World.setTime(M.time, M.pitch); buildSides(); closeSheet(); $('hud').hidden = false; g.phase = 'idle'; g.paused = false; hud(); nextBall();
}
function nextBall() {
  g.hand = 'bowl';
  $('rep').hidden = $('rtag').hidden = true;
  if (M.stage === 'break') { g.phase = 'idle'; return showBreak(); }
  if (M.stage === 'end') { g.phase = 'idle'; return showResult(); }
  if (M.needBowler) {
    if (M.net && userBats()) { g.phase = 'idle'; positionAll(); hud(); pads(); return waiting(true, 'to choose a bowler'); }
    if (userBats() || g.auto) { const c = Match.canBowl(M); setBowler(c[Math.floor(Math.random() * c.length)].i); }
    else { g.phase = 'idle'; positionAll(); return showBowlers(); }
  }
  setupBall();
}
function waiting(on, t) { g.waitOpp = on; const w = $('wait'); w.hidden = !on; if (on) w.textContent = `Waiting for ${Net.name} ${t}`; }
function setBowler(i) { if (M.net && !userBats()) Net.send('bw', { i }); const I = Match.cur(M); I.bw = i; I.over = []; M.needBowler = false; save(); }
function positionAll() {
  const I = Match.cur(M), bw = I.bw < 0 ? 7 : I.bw, spin = isSpin(Match.team(M, 1 - I.side).players[bw].bowl); g.spin = spin; g.bw = g.F[bw]; g.keep = g.F[3];
  if (userBats() && !M.net && !M.local && (!g.aiF || g.phase !== 'idle' && I.b % 6 === 0 && I.over.length === 0)) planAiField();
  const spots = curField(); let k = 0;
  for (const p of g.F) {
    p.mode = 'ready'; p.act = null; let x, z;
    if (p === g.bw) { x = .6; z = -8.9 - (spin ? 6.5 : 14); p.place(x, z, 0); } else if (p === g.keep) { x = spin ? 1.05 : .9; z = spin ? 12.1 : 20.5; } else[x, z] = spots[k++];
    if (p !== g.bw) { p.place(x, z); p.face(0, 9); } p.home.set(x, 0, z); p.pose(p === g.bw ? POSES.stand : p === g.keep ? POSES.keep : POSES.ready);
  }
  g.umps[0].place(-.95, -13.2, 0); g.umps[1].place(-25, 9, PI / 2); g.umps.forEach(u => { u.mode = 'stand'; u.pose(POSES.stand); });
}
function setupBall() {
  const I = Match.cur(M); World.resetStumps(); World.trailPts = [];
  if (g.bats[0].idx !== I.s) { if (g.bats[1].idx === I.s || g.bats[0].idx === I.n) g.bats.reverse(); if (g.bats[0].idx !== I.s) newBatter(0, I.s); }
  if (g.bats[1].idx !== I.n) newBatter(1, I.n);
  g.phase = 'ready'; g.t = 0; g.ts = 1; positionAll(); refreshNodes();
  const [s, n] = g.bats; s.place(-.42, 9.5, PI / 2); s.mode = 'stance'; n.place(-1.55, -9.3, 0); n.mode = 'non';
  g.swing = null; g.H = null; g.D = null; g.res = null; g.umpSig = null; g.celeb = null; g.cyaw = undefined; $('tim').classList.remove('on'); g.run = { n: 0, p: 0, on: false, dir: 1, want: 0 }; g.lock = null;
  World.ball.visible = true; World.marker.visible = !userBats();
  if (!g.aim || userBats()) g.aim = { x: .15, z: 4.6 };
  const kinds = kindsFor(); if (!kinds.includes(g.kind)) g.kind = kinds[0];
  g.P = g.hit = g.fin = null; g.lx = false; if (userBats() && !M.net) aiBowl(); else g.plan = null; waiting(!!(M.net && userBats()), 'to bowl');
  pads(); hud(); camSnap(userBats() ? 'bat' : 'bowl');
  if (I.b + I.ex < 1 && !g.auto && !M.hinted) { M.hinted = {}; }
  if (I.b + I.ex < 1 && !g.auto && !M.hinted[I.side]) { M.hinted[I.side] = 1; if (M.mode === 'nets') call('nets'); else if (M.mode === 'super') call('super'); else if (M.mode === 'chal') call('challenge'); else if (M.i) call('chase'); else call('intro', LINES['pitch_' + M.pitch] ? 'pitch_' + M.pitch : 'intro_s', 1); }
  else if (I.b + I.ex === 1 && !g.auto && M.i === 0) speak(userBats() ? 'Aim with the stick, then tap a shot just as the ball reaches your batter.' : 'Move the red target, tap Bowl, then tap again when the needle is in the green.');
  if (!userBats() && M.pow >= 1) timing('Power ball ready!');
  if (I.free) banner('Free hit', 'Only a run out can dismiss the batter', '#1d8a3e');
}
const kindsFor = () => g.spin ? (Match.team(M, 1 - Match.cur(M).side).players[Match.cur(M).bw].bowl === 'off spin' ? ['Off break', 'Arm ball', 'Flighted', 'Quicker'] : ['Leg break', 'Googly', 'Flighted', 'Quicker']) : ['Straight', 'Inswing', 'Outswing', 'Slower'];
const paceOf = () => ({ fast: 37.5, medium: 33.5 })[Match.team(M, 1 - Match.cur(M).side).players[Match.cur(M).bw].bowl] || 23;
function aiBowl() {
  const ks = kindsFor(), d = D3(), I = Match.cur(M), b = d.brain, kind = ks[Math.random() < .5 - .25 * b ? 0 : Math.floor(rnd(4))], late = Match.lim(M) - I.b <= 12 && !isSpinNow(); let len = Math.random(), z, xs = clamp(gauss() * .2 + .1, -.32, .55);
  if (late && Math.random() < .35 + .35 * b) z = rnd(7.7, 8.5); else z = len < .56 ? rnd(3.8, 5.6) : len < .7 ? rnd(5.6, 7.2) : len < .88 ? rnd(.6, 2.6) : rnd(7.6, 8.6);
  if (M.pitch === 'fast' && len > .56 && len < .74) z = rnd(.4, 2.4); if (M.pitch === 'green' && len < .7) z = rnd(4.2, 5.8);
  if (g.rep && g.rep.n > 1 && SHOTS[g.rep.k] && Math.random() < b) { if (/sweep|reverse|scoop|heli/.test(g.rep.k)) z = rnd(1, 2.8); else xs = xs > .1 ? -.2 : .5; } // you keep playing the same shot, so bowl away from it
  if (Math.random() < .035) xs = Math.random() < .5 ? 1.15 : -.85; if (g.spin) z = clamp(z, 3.2, 7.2);
  g.plan = { kind, x: xs, z, stump: true, nb: Math.random() < .01, q: rnd(.45 + .35 * b, 1), r: Math.random() };
}
const isSpinNow = () => isSpin(Match.team(M, 1 - Match.cur(M).side).players[Match.cur(M).bw].bowl);

/* ---------- delivery physics ---------- */
function makeDelivery(P, from) {
  const rr = P.r === undefined ? Math.random() : P.r, fr = k => { const v = Math.sin(rr * 9173.1 + k * 77.7) * 43758.5; return v - Math.floor(v); }, S = P_();
  const hot = P.hot ? 1.1 : 1, D = { hot: P.hot, kind: P.kind, nb: P.nb, t: 0, p0: from.clone(), pz: P.z, q: P.q }; let v = paceOf() * mix(.94, 1.02, P.q), ax = 0, sp = 0; const mv = mix(.6, 1.1, P.q);
  switch (P.kind) {
    case 'Inswing': ax = -9 * mv; break; case 'Outswing': ax = 9 * mv; break; case 'Slower': v *= .76; sp = mix(-.8, .8, rr); break;
    case 'Off break': sp = -2.3 * mv; break; case 'Leg break': sp = 2.4 * mv; break; case 'Googly': sp = -2 * mv; break; case 'Arm ball': ax = 1.6; break; case 'Flighted': v *= .84; sp = (kindsFor()[0] === 'Off break' ? -2.7 : 2.7) * mv; break; case 'Quicker': v *= 1.17; break; default: sp = mix(-.5, .5, rr);
  }
  ax *= S.swing; if (g.spin) sp *= S.spin; else sp += (fr(1) - .5) * 2.1 * S.seam; const ey = S.e * (1 + (fr(2) - .5) * 2 * S.vary);
  v *= hot * (g.spin ? 1 : S.v); D.v = v; D.kph = Math.round(v * 3.6);
  const set = px => { const T = D.T = (P.z - from.z) / v; D.px = px; D.ax = ax; D.vx = (px - from.x - .5 * ax * T * T) / T; D.vy = (.036 - from.y + .5 * GRAV * T * T) / T; const e = (g.spin ? .66 : .7) * ey; D.v2 = v * .88 * S.v2; D.vy2 = (GRAV * T - D.vy) * e; D.vx2 = (D.vx + ax * T) * .85 + sp; };
  const seam = g.spin ? 0 : (fr(1) - .5) * 2.1 * S.seam; sp -= seam; set(P.x); if (P.stump) { const x = delPos(D, D.T + (STUMP - P.z) / D.v2).x; set(P.x - (x - P.x)); }
  D.vx2 += seam;
  D.tc = ZC > P.z ? D.T + (ZC - P.z) / D.v2 : (ZC - from.z) / v; D.ts = D.T + (STUMP - P.z) / D.v2; return D;
}
function delPos(D, t) {
  if (t < D.T) return new V3(D.p0.x + D.vx * t + .5 * D.ax * t * t, D.p0.y + D.vy * t - .5 * GRAV * t * t, D.p0.z + D.v * t);
  const u = t - D.T; let y = .036 + D.vy2 * u - .5 * GRAV * u * u; if (y < .036) y = .036 + Math.abs(Math.sin(u * 5)) * .1; return new V3(D.px + D.vx2 * u, y, D.pz + D.v2 * u);
}
function startRun() {
  if ($('fmap')) closeSheet();
  waiting(false); if (remote()) Net.send('start', { f: g.field, p: FIELDS[g.field].p ? null : myField() }); g.phase = 'runup'; g.t = 0; g.dur = g.spin ? 1.75 : 2.5; g.exc = Math.max(g.exc, .3); $('meter').hidden = userBats(); g.lock = null; g.rec = []; g.recT = 0;
  if (!userBats()) { const z = D3().zone; $('zone').style.cssText = `left:${(86 - z * 100)}%;width:${z * 200}%`; $('red').style.width = '4%'; g.lockAt = g.auto ? clamp(.86 + gauss() * .05, .5, .99) : null; }
  pads();
}
function lockMeter() { if (g.lock !== null || g.phase !== 'runup' || g.t < .25) return; g.lock = clamp(g.t / (g.dur - .12), 0, 1); Snd.ui(); const off = Math.abs(g.lock - .86), z = D3().zone; timing(g.lock > .96 ? 'Overstepped!' : off < z * .4 ? 'Perfect!' : off < z ? 'Good release' : 'Off target'); if (M.net) bowlPlan(); pads(); }
// the finished delivery: what was chosen, blurred by how good the release was
function bowlPlan() {
  if (g.P) return g.P; const k = g.lock === null ? 1 : g.lock, off = Math.abs(k - .86), z = D3().zone, q = clamp(1 - Math.max(0, off - z * .4) / (z * 2.6), 0, 1), w = (1 - q);
  g.P = { hot: usePower(), kind: g.kind, x: g.aim.x + gauss() * .3 * w, z: clamp(g.aim.z + gauss() * 1.7 * w, .5, 8.7), nb: k > .96 && Math.random() < .5, q, r: Math.random() }; if (M.net) Net.send('bowl', g.P); return g.P;
}
function release() {
  let P = g.plan;
  if (!userBats()) P = bowlPlan();
  if (M.local && !userBats()) { // hand the phone over, then replay the run-up from the batter's end
    g.phase = 'idle'; $('meter').hidden = true; World.marker.visible = false; g.plan = P; pads(); const T = Match.team(M, Match.cur(M).side);
    return sheet(`<div class="tl" style="background:${T.c};margin:0 0 12px">${T.n}</div><h2>Pass the phone to the batter</h2><p style="margin:0">The ball is set. Get ready to swing!</p><div class="cta"><button class="p" data-do="face">I'm ready</button></div>`);
  }
  g.bw.root.updateMatrixWorld(true); const h = g.bw.handPos(new V3()); g.D = makeDelivery(P, h); g.phase = 'delivery'; g.t = 0; $('meter').hidden = true;
  World.marker.position.set(g.D.px, .03, g.D.pz); World.marker.visible = userBats() ? M.diff < 2 : true;
  g.ts = userBats() ? (g.spin ? D3().ts * 1.25 : D3().ts)   : M.net ? .5 : .62; g.bounced = false; g.cp = delPos(g.D, g.D.tc);
  if ((!userBats() || g.auto) && !remote()) g.ai = aiBat(); else g.ai = null;
  g.kph = g.D.kph; pads(); $('bgOv').textContent = `${g.D.kph} km/h ${g.D.kind.toLowerCase()}`;
}

/* ---------- shots ---------- */
// a: centre angle (0 straight, + off side), w: spread, fit: how well it suits the ball (c = ball at the bat, d = delivery)
const SHOTS = {
  natural: { n: 'Natural' },
  cover: { n: 'Cover drive', a: 44, w: 15, win: 1, anim: 'cover', call: 'cover', fit: c => c.y > .95 ? .45 : c.x < -.06 ? .6 : c.y > .75 ? .85 : 1.1 },
  point: { n: 'Square point', a: 86, w: 14, win: .96, anim: 'square', call: 'point', fit: c => c.x < .04 ? .5 : c.y < .3 ? .8 : 1.1 },
  straight: { n: 'Straight drive', a: 2, w: 13, win: 1, anim: 'drive', call: 'straight', fit: c => c.y > .9 ? .5 : Math.abs(c.x) > .4 ? .7 : 1.08 },
  pull: { n: 'Pull', a: -76, w: 22, win: .95, anim: 'pull', call: 'pull', fit: c => c.y < .6 ? .5 : c.x > .45 ? .65 : 1.1 },
  latecut: { n: 'Late cut', a: 138, w: 16, win: .92, type: 'ground', anim: 'cut', fit: c => c.x > .12 ? 1.08 : .5 },
  charge: { n: 'Step out', a: 0, w: 22, win: .84, type: 'loft', pw: 1.06, anim: 'drive', fit: c => g.spin ? 1.1 : c.y > .95 ? .45 : .82 },
  inout: { n: 'Inside out', a: 42, w: 20, win: .88, type: 'loft', anim: 'cover', fit: c => c.x < -.12 ? .55 : c.y > 1 ? .55 : 1.05 },
  slog: { n: 'Slog', a: -58, w: 26, win: .78, type: 'loft', pw: 1.08, anim: 'pull', fit: c => c.x > .4 ? .5 : 1 },
  upper: { n: 'Upper cut', a: 148, w: 18, win: .88, type: 'loft', soft: true, anim: 'cut', fit: c => c.y > .85 ? 1.12 : .45 },
  heli: { n: 'Helicopter', a: -32, w: 24, win: .82, type: 'loft', pw: 1.05, anim: 'heli', fit: c => c.y < .5 ? 1.12 : c.y < .85 ? .8 : .45 },
  scoop: { n: 'Scoop', a: -160, w: 16, win: .84, type: 'loft', soft: true, anim: 'scoop', fit: (c, d) => c.y > 1.05 ? .45 : d.v > 28 ? 1.08 : .65 },
  sweep: { n: 'Sweep', a: -92, w: 22, win: .74, type: 'ground', max: 17, rare: true, anim: 'sweep', fit: c => c.y > .9 ? .35 : g.spin ? .9 : .45 },
  reverse: { n: 'Reverse sweep', a: 96, w: 20, win: .66, type: 'ground', max: 16, rare: true, anim: 'reverse', fit: c => c.y > .9 ? .3 : g.spin ? .85 : .4 }
};
function shotName(S) {
  if (S.sp) return SHOTS[S.sp].n; if (S.type === 'block') return 'Defence'; const a = S.a, hi = g.cp.y > 1.05;
  return a > 115 ? 'Late cut' : a > 62 ? 'Square cut' : a > 25 ? (S.type === 'loft' ? 'Lofted cover drive' : 'Cover drive') : a > 9 ? 'Off drive' : a > -9 ? 'Straight drive' : a > -35 ? 'On drive' : a > -115 ? (g.cp.y < .4 ? 'Flick' : hi ? 'Hook' : 'Pull') : 'Leg glance';
}
// the TV view looks back at the batter, so the stick is turned round to match the screen
const flip = () => M && userBats() && opt.bview === 1;
function aimAngle() { const s = g.stick, k = flip() ? -1 : 1; return Math.hypot(s.x, s.y) > .3 ? Math.atan2(s.x * k, s.y * k) * 180 / PI : null; }

/* ---------- batting ---------- */
function aiBat() {
  const I = Match.cur(M), T = Match.team(M, I.side), pl = T.players[I.s], left = Match.lim(M) - I.b, tgt = Match.target(M), D = g.D, c = g.cp;
  const rr = tgt ? (tgt - I.r) / Math.max(1, left) * 6 : 0; let ag = tgt ? clamp((rr - 4) / 10, .12, .95) : clamp(.42 + (1 - left / Match.lim(M)) * .4, 0, .85); if (I.w >= 7) ag *= .75;
  const xs = delPos(D, D.ts); if ((c.x > .95 || c.x < -.75) && Math.random() < .85) return null;
  let sig = userBats() ? .055 : D3().aiSig; if (D.pz > 7.9) sig *= 1.45; else if (D.pz > 5.8) sig *= .9; else if (D.pz > 3.3) sig *= 1.15; else sig *= 1.05;
  if (D.hot) sig *= 1.55; if (!userBats()) sig *= mix(.85, 1.28, D.q); sig *= 1.75 - .8 * pl.bat; if (D.kind === 'Slower' || D.kind === 'Googly') sig *= 1.12; if (c.x > .45) sig *= 1.15;
  let type = Math.random() < .03 + .3 * ag ? 'loft' : Math.random() < .2 * (1 - ag) ? 'block' : 'ground';
  if (I.free) type = 'loft';
  if (type !== 'block' && g.spin && !userBats() && c.y < .8 && Math.random() < .03) return { err: gauss() * sig, a: null, type: 'ground', sp: 'sweep' };
  if (type !== 'block' && Math.random() < .3) { const ok = Object.keys(SHOTS).filter(k => k !== 'natural' && SHOTS[k].fit(c, D) > 1.04 && (!SHOTS[k].rare) && (SHOTS[k].type || type) === type); if (ok.length) { const k = ok[Math.floor(rnd(ok.length))]; return { err: gauss() * sig, a: null, type, sp: k }; } }
  const best = gapAngle(c.x > .2 ? -15 : -100, c.x < -.08 ? 25 : 105, 4);
  return { err: gauss() * sig, a: best, type, at: 0 };
}
// best of n random angles, scored by distance from the nearest fielder's direction
function gapAngle(lo, hi, n) {
  const c = g.cp; let best = 0, bs = -1;
  for (let i = 0; i < n; i++) { const a = rnd(lo, hi); let m = 99; for (const f of g.F) { if (f === g.bw || f === g.keep) continue; const p = f.root.position, r = Math.atan2(p.x - c.x, -(p.z - ZC)) * 180 / PI; m = Math.min(m, Math.abs(r - a)); } if (m > bs) { bs = m; best = a; } }
  return best;
}
function press(type) { if (g.phase !== 'delivery' || g.swing || g.D.done || !userBats()) return; swing((g.D.tc - g.D.t) / g.ts - LEAD, aimAngle(), type, D3().win, type === 'block' || g.shot === 'natural' ? null : g.shot); }
// the power meter fills with good play; a full meter makes the next Loft or delivery special
function usePower() { if ((M.pow || 0) < 1) return false; M.pow = 0; buzz('HEAVY'); return true; }
function addPower(v) { if (!M.local && M.stage === 'play') M.pow = clamp((M.pow || 0) + v, 0, 1); }
function swing(err, a, type, win, sk) {
  const sp = sk && SHOTS[sk]; if (sp) { win *= sp.win; type = sp.type || type; if (a === null) a = gapAngle(sp.a - sp.w, sp.a + sp.w, userBats() ? D3().gaps : 4); else { let d = a - sp.a; if (d > 180) d -= 360; if (d < -180) d += 360; a = sp.a + clamp(d, -sp.w, sp.w); } }
  if (userBats() && !M.nets) { const k = sk || ''; if (k && g.rep.k === k) { g.rep.n++; win *= Math.pow(.88, Math.min(4, g.rep.n - 1)); } else g.rep = { k, n: 1 }; } // bowlers read a shot you keep repeating
  const mega = type === 'loft' && userBats() && !g.auto && usePower(); if (mega) win *= 1.5;
  const c = g.cp, I = Match.cur(M), pl = Match.team(M, I.side).players[I.s]; let e = Math.abs(err) / win;
  if (type === 'block') e *= .72; if (c.x > 1.05 || c.x < -.95) e += .12;
  const tier = e < .045 ? 'perfect' : e < .1 ? 'good' : e < .17 ? 'ok' : 'miss';
  if (a === null) { // no aim held: play a natural shot for the line, into the widest gap there
    const [lo, hi] = c.y > .95 ? (c.x > .15 ? [55, 105] : [-100, -45]) : c.x > .14 ? [0, 75] : c.x < -.04 ? [-95, -5] : [-45, 40]; a = gapAngle(lo, hi, userBats() && !g.auto ? D3().gaps + 1 : 4);
  }
  let shot = sp ? sp.anim : type === 'block' ? 'block' : a > 58 ? 'cut' : a < -115 ? 'glance' : a < -42 ? (c.y < .4 ? 'glance' : 'pull') : a > 24 ? 'cover' : 'drive'; if (shot === 'cut' && c.y < .6) shot = 'square';
  const left = (g.D.tc - g.D.t) / g.ts; g.swing = { sp: sp ? sk : null, mega, err, tier, a, type, shot, pl, win, t: 0, dur: tier === 'miss' ? LEAD : Math.max(.04, left) };
}
function contact() {
  if (remote()) return netContact();
  const S = g.swing, c = g.cp, D = g.D; D.done = true;
  if (S && userBats() && !g.auto) timing(S.tier === 'perfect' ? `Perfect ${shotName(S).toLowerCase()}!` : S.tier === 'good' ? (S.err > 0 ? 'Good, a touch early' : 'Good, a touch late') : S.err > 0 ? 'Too early' : 'Too late');
  let edge = false;
  if (!S) return missed();
  if (S.tier === 'miss') { if (S.type === 'block' || Math.random() > .3 || Math.abs(S.err) > .34 * S.win) return missed(); edge = true; }
  const X = S.sp && SHOTS[S.sp], wrong = X ? clamp(.8 - X.fit(c, D), 0, .5) : 0; // the wrong shot for the ball is a real risk
  if (S.tier === 'ok' && S.type !== 'block' && Math.random() < .26 - .1 * S.pl.bat) edge = true;
  if (!edge && wrong && Math.random() < wrong * .9) { if (Math.random() < .5) { S.tier = 'miss'; return missed(); } edge = true; }
  let sp, el, a = S.a, q = 0;
  if (edge) { a = Math.random() < .62 ? rnd(148, 178) : rnd(-176, -140); sp = rnd(13, 24); el = rnd(2, 24); speakLater('edge'); }
  else {
    let suit = 1; if (a < -25 && c.x > .3) suit -= .26; if (a > 25 && c.x < -.08) suit -= .24; if (c.y > 1 && Math.abs(a) < 40) suit -= .18; if (c.y < .35 && Math.abs(a) > 70) suit -= .18; if (S.type === 'loft' && c.y < .2) suit -= .25; if (X) suit = X.fit(c, D);
    q = ({ perfect: 1, good: .76, ok: .45 })[S.tier] * suit * (.84 + .16 * S.pl.bat); a -= S.err / S.win * 140 + gauss() * 7 * (1.3 - q);
    if (S.type === 'block') { sp = rnd(3, 7); el = rnd(-18, -6); }
    else if (S.type === 'loft') { sp = mix(13, 33.8, q) * (.9 + .11 * S.pl.pow) + rnd(-1, 1); el = mix(55, 36, q) + rnd(-4, 4); if (S.mega) { sp *= 1.13; el = Math.min(el, 42); } if (X) { sp *= X.pw || 1; if (X.soft) sp = Math.min(sp, 30.5); } }
    else { sp = mix(9, 29, q) + rnd(-3, 3); el = rnd(-6, 3) + (1 - q) * rnd(0, 20); if (X && X.max) sp = Math.min(sp, X.max + rnd(-2, 2)); }
  }
  Snd.bat(edge ? .1 : q); if (userBats()) { buzz(q > .7 ? 'HEAVY' : 'LIGHT'); if (!g.auto && !S.mega) addPower(edge ? 0 : S.tier === 'perfect' ? .22 : S.tier === 'good' ? .1 : 0); } a *= PI / 180; el *= PI / 180;
  const v = new V3(Math.sin(a) * Math.cos(el) * sp, Math.sin(el) * sp, -Math.cos(a) * Math.cos(el) * sp), v0 = v.clone();
  const H = flight(c.clone(), v); H.v0 = [v0.x, v0.y, v0.z]; H.edge = edge; H.q = q; H.type = S.type; planField(H, edge); g.H = H; sendHit(); goPlay(H);
}
function goPlay(H) {
  g.H = H; g.phase = 'play'; g.t = 0; g.ts = .55; World.marker.visible = false; g.follow = null; g.scOn = false; g.sc = opt.scam || (g.H.bd && Math.random() < .3 ? 4 : [1, 1, 2, 2, 3][Math.floor(rnd(5))]); pads();
  g.exc = Math.max(g.exc, g.H.bd ? .85 : .45);
}
function missed() {
  const D = g.D, S = g.swing, x = delPos(D, D.ts), I = Match.cur(M);
  if (Math.abs(x.x) < .15 && x.y < .78 && !I.free && !D.nb) {
    if (D.px > -.13 && x.y < .62 && D.pz < 8.4 && Math.random() < .3) D.lbw = true; else D.bowled = true;
  } else if (Math.abs(x.x) < .15 && x.y < .78) D.bowled = true;
  if (S) speakLater('miss');
  sendHit();
}
function speakLater(k) { g.sayNext = k; }

/* ---------- ball in play ---------- */
function flight(p, v) {
  const s = [], dt = 1 / 60, H = { s, t: 0, bounce: 1e9, bd: 0, bi: 1e9 }; let roll = false, dead = false;
  for (let i = 0; i < 720; i++) {
    s.push(p.clone()); if (dead) continue;
    const sp = v.length(); if (!roll) { v.addScaledVector(v, -.005 * sp * dt); v.y -= GRAV * dt; } else { const h = Math.hypot(v.x, v.z), k = Math.max(0, h - (2.4 + h * .13) * P_().roll * dt) / (h || 1); v.x *= k; v.z *= k; if (h < .1) dead = true; }
    p.addScaledVector(v, dt);
    if (p.y < .04 && !roll) { p.y = .04; if (H.bounce > 1e8) H.bounce = i + 1; if (Math.abs(v.y) < 1.1) { roll = true; v.y = 0; } else { v.y = -v.y * .5; v.x *= .82; v.z *= .82; } }
    const r = Math.hypot(p.x, p.z); if (!H.bd && r > R) { H.bd = H.bounce > 1e8 ? 6 : 4; H.bi = i + 1; }
    if (r > 64.6 && p.y < 1.3) dead = true; if (r > 70 && p.y < 2.2 + (r - 70) * .55) dead = true; if (r > 83 && p.y < 21) dead = true;
  }
  return H;
}
function planField(H, edge) {
  let best = null; const spd = userBats() ? D3().spd : 6.2;
  for (const f of g.F) {
    const p = f.root.position, rt = f === g.bw ? .75 : f === g.keep ? .3 : .28, rch = f === g.keep ? 1.35 : 1;
    for (let i = 6; i < H.s.length; i += 2) {
      const b = H.s[i], t = i / 60; if (Math.hypot(b.x, b.z) > R - 1) break; if (b.y > 2.45) continue; if (best && i >= best.i) break;
      const d = Math.hypot(b.x - p.x, b.z - p.z), can = spd * Math.max(0, t - rt) + rch * clamp(t / .4, .3, 1); if (d > can) continue;
      best = { f, i, d, slack: can - d, air: i < H.bounce, spd }; break;
    }
  }
  if (!best) { let bd = 1e9; const e = H.s[H.s.length - 1]; if (!H.bd) for (const f of g.F) { const d = f.root.position.distanceTo(e); if (d < bd) { bd = d; best = { f, i: 700, d, slack: 2, air: false, spd }; } } }
  H.plan = best; H.tc = best ? best.i / 60 : 1e9;
  if (best && best.air) { let p = best.slack > 1.2 ? .95 : best.slack > .4 ? .78 : .55; if (H.tc < .8) p -= .12; if (userBats()) p *= D3().aiCatch; best.catch = Math.random() < p; best.drop = !best.catch; }
  H.dive = best && best.slack < .45 && best.i > 20; H.hold = best && best.drop ? 1.35 : .65; H.noise = rnd(0, .35); H.chasers = g.F.filter(f => f !== (best && best.f) && f !== g.keep && f !== g.bw).sort((a, b) => a.root.position.distanceTo(H.s[60]) - b.root.position.distanceTo(H.s[60])).slice(0, 1);
}
const RT = 2.4;
function eta() { const H = g.H; if (H.bd && H.bi / 60 < H.tc) return 9; if (H.th) return H.th.T - H.th.t; const p = H.s[H.plan.i], d = Math.min(Math.hypot(p.x, p.z - STUMP), Math.hypot(p.x, p.z + STUMP)); return H.tc - H.t + H.hold + d / 25 + .15; }
function updateRuns(dt) {
  const r = g.run, H = g.H, auto = opt.auto || !userBats() || g.auto; if (H.caught) return;
  if (r.on) { r.p += r.dir * dt / RT; if (r.p >= 1) { r.n++; r.p = 0; r.on = false; r.dir = 1; } else if (r.p <= 0) { r.p = 0; r.on = false; r.dir = 1; r.want = 0; } }
  if (!r.on && !g.res) {
    if (remote()) { if (r.want > 0) { r.want--; r.on = true; r.dir = 1; } return; }
    const e = eta(), airborne = H.plan && H.plan.catch && H.t < H.tc;
    if (r.want > 0) { r.want--; r.on = true; r.dir = 1; Net.send('run', { dir: 1 }); }
    else if (auto && !airborne && H.t > .35 && r.n < 3) { if (r.m === undefined) r.m = userBats() ? 1.07 : rnd(.99, 1.18); if (e > RT * r.m) { r.on = true; r.m = undefined; Net.send('run', { dir: 1 }); } }
  }
}
function runBtn(back) { const r = g.run; if (g.phase !== 'play' || !userBats() || g.res) return; if (back) { if (r.on) { r.dir = -1; Net.send('run', { dir: -1 }); } r.want = 0; } else if (r.on && r.dir < 0) { r.dir = 1; Net.send('run', { dir: 1 }); } else if (r.want < 2) r.want++; Snd.ui(); }
function updatePlay(dt) {
  const H = g.H, P = H.plan, b = World.ball.position, prev = H.t; H.t += dt;
  const i = Math.min(H.s.length - 1, H.t * 60), i0 = Math.floor(i), i1 = Math.min(i0 + 1, H.s.length - 1);
  if (H.t < H.tc) { b.lerpVectors(H.s[i0], H.s[i1], i - i0); if (H.bounce < 1e8 && prev * 60 < H.bounce && H.t * 60 >= H.bounce) Snd.bounce(); }
  updateRuns(dt);
  if (H.bd && H.t * 60 >= H.bi && H.t < H.tc && !g.res) return finish({ runs: H.bd, boundary: H.bd });
  if (P && H.t >= H.tc && !H.got) {
    H.got = true; Snd.catch_();
    if (P.catch) { if (Match.cur(M).free || g.D.nb) { } else { H.caught = true; return finish({ out: { how: 'caught', by: nameF(P.f) } }); } }
    if (P.drop) { call('drop', 's_drop'); g.exc = .7; }
  }
  if (H.got && !H.th) {
    const f = P.f, h = f.handPos(new V3()); if (P.drop && H.t < H.tc + .8) { const k = Math.min(1, (H.t - H.tc) / .35), c = H.s[P.i]; b.set(c.x, Math.max(.05, c.y * (1 - k * k)), c.z); } else b.copy(h);
    if (H.t > H.tc + H.hold) { const p = f.root.position, e = p.z > 0 ? 1 : -1, d = Math.hypot(p.x, p.z - e * STUMP); H.th = { from: b.clone(), e, t: 0, T: Math.max(.12, d / 25 + (g.run.on ? H.noise : .1)), d }; f.act = { p: 'fling', t: .4 }; if (d < 1.5) H.th.T = .1; }
  } else if (H.th && !g.res) {
    const T = H.th; T.t += dt; const k = Math.min(1, T.t / T.T); b.lerpVectors(T.from, new V3(0, .8, T.e * (STUMP + .15)), k); b.y += Math.sin(k * PI) * Math.min(3.5, T.d * .055);
    if (k >= 1) {
      const r = g.run; if (r.on && r.dir > 0 && r.p > .965) { r.n++; r.on = false; }
      if (r.on && !(r.dir < 0 && r.p < .035)) { if (!g.lx) { World.breakStumps(T.e, .7); Snd.stumps(); } return finish({ runs: r.n, ran: r.n, out: { how: 'run out', by: nameF(P.f), end: T.e } }); }
      return finish({ runs: r.n, ran: r.n });
    }
  }
}
const nameF = f => Match.team(M, 1 - Match.cur(M).side).players[g.F.indexOf(f)].n.slice(2);

/* ---------- end of a ball ---------- */
// m: the batter's page's verdict; the bowler's page waits for it instead of deciding
function finish(res, m) {
  if (g.res) return; if (remote() && !m) { g.lx = true; if (g.fin) finish(g.fin.res, g.fin); return; }
  if (m) { g.run.n = res.ran; g.run.on = false; if (g.H && res.out && res.out.how === 'caught') g.H.caught = true; } g.res = res; if (g.D.nb) res.noball = true; g.phase = 'dead'; g.t = 0; g.ts = 1; g.after = 1.5;
  const I = Match.cur(M), T = Match.team(M, I.side), r = g.run;
  // Who is dismissed on a run out: work out which rig was running to the broken end.
  if (m) g.fallen = m.fs < 0 ? null : g.bats[m.fs];
  else if (res.out && res.out.how === 'run out') { // after swap by completed runs, slot s stands at +z
    const e = res.out.end; const incoming = r.dir > 0 ? -e : e; res.out.end = incoming; g.fallen = g.bats[(incoming > 0) === (r.n % 2 === 0) ? 0 : 1];
  } else g.fallen = res.out ? g.bats[0] : null;
  if (userBats() && !M.net && !M.local && g.H && g.swing && res.runs) { (M.hot = M.hot || []).push([Math.round(clamp(Math.atan2(g.H.s[30].x - g.cp.x, ZC - g.H.s[30].z) * 180 / PI, -180, 180)), res.runs]); if (M.hot.length > 14) M.hot.shift(); }
  const runner = m ? m.cross : !!(res.out && res.out.how === 'run out' && r.dir > 0);
  if (M.net && !m) Net.send('fin', { res, cross: runner, fs: g.fallen ? g.bats.indexOf(g.fallen) : -1, by: g.H && g.H.plan ? g.F.indexOf(g.H.plan.f) : 0 });
  const ev = Match.apply(M, res);
  if (runner) [I.s, I.n] = [I.n, I.s];          // batters crossed on the unfinished run
  g.ev = ev; const ot = ev.outIdx !== undefined ? `${T.players[ev.outIdx].n} ${I.bat[ev.outIdx].r} (${I.bat[ev.outIdx].b})` : '';
  const mine = M.local || I.side === 0, SW = g.H && g.swing, trick = SW && SW.sp; let line, reply = null, odds = .45;
  if (res.out) { line = res.out.how === 'run out' ? 'runout' : res.out.how; reply = line === 'caught' && Math.random() < .6 ? 's_caught' : 's_wkt'; odds = .7; banner(res.out.how === 'lbw' ? 'LBW!' : 'Out!', ot, '#15120f'); g.exc = mine ? .7 : 1; g.umpSig = 'out'; g.after = 3; g.celeb = 'wkt'; World.showScreen('OUT', ot, '#c8182c'); }
  else if (res.boundary) { { const six = res.boundary === 6, ed = g.H.edge; line = SW.mega && six ? 'mega' : ed ? 'four' : trick && Math.random() < .75 ? SHOTS[trick].call || trick : six ? 'six' : ['drive', 'cut', 'pull', 'cover', 'square'].includes(SW.shot) && !trick && Math.random() < .5 ? ({ cover: 'cover', square: 'point' })[SW.shot] || SW.shot + '4' : 'four'; reply = line === 'mega' ? 's_mega' : trick && !ed && !SHOTS[trick].call ? (trick === 'sweep' ? 's_sweep' : 's_trick') : six ? 's_six' : 's_four'; odds = .6; } banner(res.boundary === 6 ? 'Six!' : 'Four!', g.H.edge ? 'Off the edge' : shotName(SW), res.boundary === 6 ? '#6b2bb8' : '#1c62c9'); g.exc = res.boundary === 6 ? 1 : .8; g.umpSig = res.boundary === 6 ? 'six' : 'wide'; g.after = res.boundary === 6 ? 3 : 2.3; if (res.boundary === 6) { Snd.horn(); if (mine) g.fw = 5; } World.showScreen(res.boundary === 6 ? 'SIX' : 'FOUR', T.n, T.c); }
  else if (res.wide) { line = 'wide'; g.umpSig = 'wide'; } else if (res.noball) { line = 'noball'; g.umpSig = 'noball'; }
  else { const n = Math.min(3, res.runs || 0); line = g.sayNext === 'miss' && !n ? 'miss' : g.sayNext === 'edge' ? 'edge' : trick && n && Math.random() < .5 ? SHOTS[trick].call || trick : ['dot', 'one', 'two', 'three'][n]; reply = line === 'miss' ? 's_miss' : n > 1 ? 's_run' : n ? null : 's_dot'; odds = .28; if (g.H && g.H.plan && g.H.plan.drop) line = null; }
  const S = I.bat[ev.outIdx === undefined ? I.s : ev.outIdx]; if (!res.out) for (const p of [I.s, I.n]) { const k = I.bat[p]; for (const n of [50, 100]) if (k.r >= n && !(k['m' + n])) { k['m' + n] = 1; banner(n === 50 ? 'Fifty!' : 'Hundred!', T.players[p].n, '#1d8a3e'); line = n === 50 ? 'fifty' : 'hundred'; reply = 's_four'; g.exc = 1; } }
  g.sayNext = null; const tg = Match.target(M), need = tg - I.r, lf = Match.lim(M) - I.b;
  if (ev.innDone && M.i === 1 && M.mode !== 'nets') { line = M.local ? (need === 1 ? 'tie' : 'win') : need <= 0 ? (mine ? 'win' : 'lose') : need === 1 && M.mode !== 'chal' ? 'tie' : mine ? 'lose' : 'win'; reply = 's_win'; odds = 1; g.after += 1; }
  else if (tg && M.mode !== 'nets' && lf <= 6 && lf > 0 && need > 0 && need <= lf * 2 && !res.out && !res.boundary && Math.random() < .35) { line = 'tight'; reply = 's_tight'; odds = .8; }
  else if (ev.overDone && !res.out && !res.boundary && Math.random() < .6) { line = 'over'; reply = 's_over'; odds = .7; }
  if (line) call(line, reply, odds);
  if (ev.overDone) { M.needBowler = true; g.after += .5; }
  if (ev.innDone) { M.stage = M.i === 0 ? 'break' : 'end'; g.after += .6; }
  tally(res); save(); g.replay = opt.replay && !g.auto && (res.out || res.boundary === 6 && Math.random() < .6 || res.boundary === 4 && Math.random() < .18); pads(); hud();
}

/* ---------- replay ---------- */
function record(dt) {
  if (!g.rec) return; g.recT += dt; const F = g.rec; if (F.length && g.recT - F[F.length - 1].t < 1 / 32) return; if (F.length > 330) return;
  const n = g.nodes, a = new Float32Array(n.length * 7 + 3); let k = 0; for (const o of n) { a[k++] = o.position.x; a[k++] = o.position.y; a[k++] = o.position.z; a[k++] = o.quaternion.x; a[k++] = o.quaternion.y; a[k++] = o.quaternion.z; a[k++] = o.quaternion.w; }
  const b = World.ball.position; a[k++] = b.x; a[k++] = b.y; a[k++] = b.z; F.push({ t: g.recT, a, hit: g.phase !== 'delivery' && g.phase !== 'runup' });
}
function startReplay() {
  g.phase = 'replay'; g.rt = Math.max(0, (g.rec.find(f => f.hit) || g.rec[0]).t - 1.0); g.ri = 0; World.trailPts = []; $('rep').hidden = $('rtag').hidden = false; $('ctl').hidden = true; World.marker.visible = false;
  g.rcam = g.res.out && g.res.out.how !== 'caught' && g.res.out.how !== 'run out' ? (Math.random() < .65 ? 1 : 3) : [0, 2, 3, 4][Math.floor(rnd(4))]; $('rtag').textContent = 'Replay: ' + ['side on', 'stump cam', 'leg side', 'down the pitch', 'overhead'][g.rcam]; g.rend = g.rec[g.rec.length - 1].t; g.rhit = (g.rec.find(f => f.hit) || g.rec[g.rec.length - 1]).t; g.snap = true;
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function updateReplay(dt) {
  g.rt += dt * (g.rt < g.rhit + .5 ? .42 : .95); const F = g.rec; while (g.ri < F.length - 2 && F[g.ri + 1].t < g.rt) g.ri++;
  const A = F[g.ri], B = F[Math.min(g.ri + 1, F.length - 1)], u = clamp((g.rt - A.t) / Math.max(.001, B.t - A.t), 0, 1), a = A.a, b = B.a; let k = 0;
  for (const o of g.nodes) { o.position.set(mix(a[k], b[k], u), mix(a[k + 1], b[k + 1], u), mix(a[k + 2], b[k + 2], u)); qa.set(a[k + 3], a[k + 4], a[k + 5], a[k + 6]); qb.set(b[k + 3], b[k + 4], b[k + 5], b[k + 6]); o.quaternion.copy(qa).slerp(qb, u); k += 7; }
  World.ball.position.set(mix(a[k], b[k], u), mix(a[k + 1], b[k + 1], u), mix(a[k + 2], b[k + 2], u));
  if (g.rt >= g.rend) endReplay();
}
function endReplay() { if (g.phase !== 'replay') return; $('ctl').hidden = false; nextBall(); }

/* ---------- animation of everyone ---------- */
function animBatter(p, dt) {
  const [s] = g.bats, r = g.run, H = g.H;
  if (p === s && !(H && (r.on || r.n || H.t > 1.1)) && p.mode !== 'gone') {
    batShot(p, dt); return;
  }
  // running, waiting at the other end, walking off
  const first = p === s, sg = first ? 1 : -1, x = first ? -1.25 : 1.35, prog = r.p + r.n;
  if (H && (r.on || r.n || H.t > .3) && p.mode !== 'gone') {
    const cyc = prog % 2, k = cyc < 1 ? cyc : 2 - cyc, z = sg * mix(9.1, -9.1, k), pos = p.root.position; pos.x += (x - pos.x) * (1 - Math.exp(-dt * 5));
    if (r.on) { const d = Math.sign(z - pos.z) || 1; pos.z += (z - pos.z) * Math.min(1, dt * 14); p.face(pos.x, pos.z + d * 5, dt); p.ph += dt * 11.5; p.pose(runPose(p.ph), dt, 18); carry(p, dt, true); }
    else { pos.z += (z - pos.z) * Math.min(1, dt * 8); if (g.celeb === 'wkt' && p === g.fallen) p.pose(POSES.sad, dt, 5); else if (g.res && g.res.boundary && first) { p.face(pos.x, -30, dt); p.pose(POSES.fist, dt, 7); return carry(p, dt, false, true); } else p.pose(POSES.stand, dt, 8); p.face(World.ball.position.x, World.ball.position.z, dt); carry(p, dt); }
    return;
  }
  if (!first && g.phase !== 'ready' && g.phase !== 'runup') p.pose({ sx: .25, lhx: -.4, lk: .5, rhx: .1, rk: .2 }, dt, 6); else p.pose(p === g.fallen && g.celeb ? POSES.sad : POSES.stand, dt, 6);
  carry(p, dt);
}
function carry(p, dt, running, up) { const k = 1 - Math.exp(-dt * 9), s = Math.sin(p.ph); p.grip.lerp(running ? new V3(-.32, .98 + s * .08, .28 + s * .16) : up ? new V3(-.3, 1.75, .15) : new V3(-.3, .82, .14), k); p.bdir.lerp(running ? new V3(-.1, .1, 1) : up ? new V3(-.1, 1, .1) : new V3(-.1, -1, .12), k); p.setBat(p.grip.clone(), p.bdir.clone(), false); }

function animBowler(p, dt) {
  const spin = g.spin, z0 = -8.9 - (spin ? 6.5 : 14), z1 = -8.75, L = .46;
  if (g.phase === 'ready' || g.phase === 'idle') return p.pose(POSES.stand, dt, 8);
  if (g.phase === 'runup') {
    const k = clamp(g.t / g.dur, 0, 1), left = g.dur - g.t; p.root.position.z = mix(z0, z1, spin ? k : k * .55 + k * k * .45); p.root.rotation.y = 0;
    if (left > L) { p.ph += dt * (spin ? 7 : 8 + 4.5 * k); p.pose(runPose(p.ph, spin ? .55 : .7 + .35 * k), dt, 18); }
    else bowlAct(p, 1 - left / L, dt);
    p.root.updateMatrixWorld(true); p.handPos(World.ball.position);
  } else if (g.D && g.D.t / g.ts < .9 && g.phase === 'delivery') { g.bwT = (g.bwT || 0) + dt; p.root.position.z += Math.max(0, 1 - g.D.t * 2) * dt * 3; bowlAct(p, 1 + Math.min(1, g.D.t / .34), dt); }
  else fieldAnim(p, dt);
}
function bowlAct(p, k, dt) { // k: 0 gather, 1 release, 2 follow through
  const a = k < 1 ? mix(-.4, 3.0, k * k * .6 + k * .4) : mix(3.0, 5.6, k - 1), b = clamp(k, 0, 1), f = clamp(k - 1, 0, 1);
  p.pose({ rsx: a, rsz: -.12, re: k < .8 ? -.35 : -.03, lsx: mix(-2.9, .6, clamp((k - .35) / .7, 0, 1)), le: -.35, sx: mix(-.22, .3, b) + f * .55, sy: mix(-.75, .15, b) + f * .5, nx: mix(.1, -.2, b), jump: Math.sin(clamp(k / .55, 0, 1) * PI) * .22, lhx: k < .55 ? -1.0 : mix(-.6, .25, f), lk: k < .55 ? 1.0 : .12, rhx: k < .55 ? -.2 : mix(.5, -.9, f), rk: k < .55 ? .7 : mix(.4, .9, f) }, dt, 40);
}
function fieldAnim(p, dt) {
  const H = g.H, b = World.ball.position, pos = p.root.position;
  if (p.act && (p.act.t -= dt) > 0) return p.pose(POSES[p.act.p], dt, 22);
  if (g.celeb === 'wkt' && g.phase === 'dead') { const star = H && H.plan && H.caught ? H.plan.f : g.bw; if (p === star) { p.pose(g.t % 1 < .5 ? POSES.cheer : { ...POSES.fist, jump: .12 }, dt, 9); return; } if (pos.distanceTo(star.root.position) < 34) { const q = star.root.position, a = g.F.indexOf(p) * .7; if (p.go(q.x + Math.sin(a) * 1.7, q.z + Math.cos(a) * 1.7, 5, dt)) { p.face(q.x, q.z, dt); p.pose(POSES.cheer, dt, 8); } return; } return p.pose(POSES.cheer, dt, 6); }
  if (!H) { if (p === g.keep) { if (g.D && (g.D.done || g.D.t > g.D.T)) { const x = delPos(g.D, g.D.tc + .1).x; pos.x += clamp(x + (g.spin ? .25 : 0) - pos.x, -3.2 * dt, 3.2 * dt); return p.pose(POSES.catchLo, dt, 9); } return p.pose(POSES.keep, dt, 8); } p.face(0, 9, dt); return p.pose(POSES.ready, dt, 6); }
  const P = H.plan;
  if (P && p === P.f) {
    if (H.t < .22) return p.pose(POSES.ready, dt, 8); const t = H.s[P.i];
    if (!H.got && H.t < H.tc) {
      const dx = t.x - pos.x, dz = t.z - pos.z, d = Math.hypot(dx, dz), off = H.dive ? .95 : .38, left = H.tc - H.t;
      if (d > off + .05) { if (H.dive && left < .3) { p.face(t.x, t.z, dt); const st = Math.min(d - off, P.spd * 1.1 * dt); pos.x += dx / d * st; pos.z += dz / d * st; return p.pose(POSES.dive, dt, 14); } return void p.go(t.x - dx / d * off, t.z - dz / d * off, clamp((d - off) / Math.max(.05, left), 2.5, P.spd * 1.12), dt); }
      const c = H.s[Math.min(H.s.length - 1, Math.floor(H.t * 60))]; p.face(c.x, c.z, dt); return p.pose(left > .5 ? POSES.ready : t.y > 1.35 ? POSES.catchHi : t.y > .5 ? POSES.catchLo : POSES.pick, dt, 12);
    }
    if (H.th) return p.pose(POSES.stand, dt, 6); const w = H.t - H.tc; if (P.drop && w < .75) return p.pose(w < .3 ? POSES.catchLo : POSES.pick, dt, 9);
    if (w > H.hold - .28) { p.face(0, pos.z > 0 ? STUMP : -STUMP, dt); return p.pose(POSES.cock, dt, 16); } return p.pose(H.dive ? POSES.dive : t.y > 1.3 ? POSES.catchHi : POSES.pick, dt, 8);
  }
  if (g.phase === 'play' && H.chasers.includes(p) && H.t > .4 && !H.got) { p.go(b.x, b.z, 5, dt); return; }
  if (p === g.keep && H.t > .3) { if (p.go(.15, STUMP + .7, 5, dt)) { p.face(b.x, b.z, dt); p.pose(H.th ? POSES.catchLo : POSES.ready, dt, 8); } return; }
  if (p === g.bw && H.t > .3) { if (p.go(.3, -STUMP - .6, 4.5, dt)) { p.face(b.x, b.z, dt); p.pose(H.th ? POSES.catchLo : POSES.ready, dt, 8); } return; }
  p.face(b.x, b.z, dt); p.pose(POSES.ready, dt, 5);
}

/* ---------- cameras ---------- */
const cam = { p: new V3(0, 30, 80), l: new V3(), f: 40, off: 0 };
function camSnap() { g.snap = true; }
const VIEWS = ['Classic', 'TV', 'Low', "Batter's eye"], SHOTCAMS = ['Mixed', 'Follow ball', 'TV', 'Sky'];
function batView(P, L) {
  const tall = innerWidth < innerHeight, v = opt.bview;
  if (v === 1) { P.set(-1.1, 6.4, -30); L.set(-.1, tall ? .2 : .9, 9); P.f = tall ? 24 : 13; P.o = tall ? .1 : 0; }
  else if (v === 2) { P.set(.5, 1.2, 14.4); L.set(-.05, .95, -3); P.f = tall ? 54 : 38; P.o = tall ? .1 : 0; }
  else if (v === 3) { const x = g.bats[0] ? g.bats[0].root.position.x : -.4; P.set(x + .22, 1.62, 9.35); L.set(0, .75, -9); P.f = tall ? 62 : 46; P.o = tall ? .08 : 0; }
  else { P.set(.12, 2.75, 15.6); L.set(.02, .75, -3); P.f = tall ? 47 : 33; P.o = tall ? .1 : .02; }
}
function updateCam(dt) {
  if (g.bats[0]) g.bats[0].head.visible = !(opt.bview === 3 && userBats() && (g.phase === 'ready' || g.phase === 'runup' || g.phase === 'delivery' || (g.phase === 'play' && g.H.t < .36)));
  const b = World.ball.position, tall = innerWidth < innerHeight, P = new V3(), L = new V3(); let f = 36, rate = 6, off = 0; const ph = g.phase;
  if (ph === 'menu' || (ph === 'idle' && !g.bats.length)) { const a = g.clock * .05 + .6; P.set(Math.sin(a) * 46, 13, Math.cos(a) * 46); L.set(0, 5, 0); f = tall ? 62 : 46; rate = 60; off = tall ? .2 : 0; }
  else if (ph === 'replay') {
    if (g.rcam === 1) { P.set(1.7, 1.15, 14.6); L.set(0, .75, 7); f = 40; } else if (g.rcam === 0) { P.set(9.5, 1.7, 6.2); L.set(b.x * .8, Math.max(.9, b.y), b.z); f = 30; } else if (g.rcam === 3) { P.set(-2.4, 1.1, 3.2); L.copy(b); L.y = Math.max(.9, b.y); f = 38; } else if (g.rcam === 4) { P.set(.4, 8.5, 12.5); L.copy(b); f = 40; } else { P.set(-6.5, 1.3, 15); L.copy(b); L.y = Math.max(.9, b.y); f = 32; }
    if (g.rt < g.rhit) L.lerp(new V3(0, .9, 8), .75); rate = 7; if (tall) f *= 1.35;
  } else if (ph === 'play' || (ph === 'dead' && g.H && !(g.celeb && g.t > .9))) {
    const H = g.H, dir = g.follow || (g.follow = (() => { const e = H.s[60], d = new V3(e.x - H.s[0].x, 0, e.z - H.s[0].z).normalize(); return d; })());
    const d = Math.hypot(b.x, b.z - ZC), back = clamp(10 + d * .12, 10, 17); P.set(b.x - dir.x * back, 3.6 + Math.min(9, d * .17) + b.y * .55, b.z - dir.z * back); const bh = Math.hypot(P.x, P.z); if (bh > 60) { P.x *= 60 / bh; P.z *= 60 / bh; }
    L.set(b.x + dir.x * 3, b.y * .85, b.z + dir.z * 3); if (H.t < .35 && ph === 'play') { P.lerp(new V3(.1, 2.7, 15.4), .8); } rate = H.t < .6 ? 3.2 : 4.5; f = tall ? 54 : 42;
    if (H.t < .35 && ph === 'play') { if (opt.bview !== 0) { batView(P, L); f = P.f; } }
    else if (g.sc > 1) {
      if (!g.scOn) { g.scOn = true; g.snap = true; } rate = 9;
      if (g.sc === 2) { P.set(-dir.x * 64, 17, -dir.z * 64); L.set(b.x * .85, b.y * .8, b.z * .85); f = tall ? 27 : 18; }
      else if (g.sc === 3) { P.set(b.x * .55 - dir.x * 12, 40, b.z * .55 - dir.z * 12); L.set(b.x, b.y * .3, b.z); f = tall ? 52 : 40; }
      else { P.set(dir.x * 60 + dir.z * 4, 1.5, dir.z * 60 - dir.x * 4); L.copy(b); f = tall ? 48 : 34; }
    }
  } else if (ph === 'dead' && g.celeb && g.t > .9) { if (g.cyaw === undefined) g.snap = true; const q = (g.H && g.H.caught ? g.H.plan.f : g.t < 1.7 ? g.bw : g.fallen || g.bw).root.position, a = (g.cyaw === undefined ? (g.cyaw = (g.H && g.H.caught ? g.H.plan.f.root.rotation.y : 0)) : g.cyaw) + .45 + g.t * .16; P.set(q.x + Math.sin(a) * 5.4, 1.9, q.z + Math.cos(a) * 5.4); L.set(q.x, 1.25, q.z); f = tall ? 48 : 34; rate = 5; }
  else if (ph === 'idle') { P.set(18, 7, 18); L.set(0, 1, 0); f = tall ? 60 : 40; }
  else if (userBats()) { batView(P, L); f = P.f; off = P.o; if (ph === 'dead' && opt.bview === 0) P.y = 2.3; }
  else { P.set(.35, 4.1, -20.5); L.set(0, .5, 7); f = tall ? 40 : 28; off = tall ? .12 : .03; if (ph !== 'ready' && ph !== 'runup') { P.set(.25, 3.1, -15.5); rate = 1.7; f = tall ? 36 : 26; } }
  const k = g.snap ? 1 : 1 - Math.exp(-dt * rate); g.snap = false; cam.p.lerp(P, k); cam.l.lerp(L, Math.min(1, k * 1.5)); cam.f += (f - cam.f) * k; cam.off += (off - cam.off) * k;
  const c = World.camera; c.position.copy(cam.p); c.lookAt(cam.l); c.fov = cam.f; c.aspect = innerWidth / innerHeight; c.setViewOffset(innerWidth, innerHeight, 0, innerHeight * cam.off, innerWidth, innerHeight);
  World.ball.scale.setScalar(clamp(cam.p.distanceTo(b) * cam.f / 36 / 15, 1, 4.5));
  const s = World.sun, t = ph === 'menu' || ph === 'idle' ? new V3() : (ph === 'play' || ph === 'dead' || ph === 'replay') ? cam.l : new V3(0, 0, userBats() ? 4 : 0); s.target.position.set(Math.round(t.x), 0, Math.round(t.z)); s.position.copy(s.target.position).add(World.sunDir);
}

/* ---------- main step ---------- */
const tm = new THREE.Matrix4();
function step(dt) {
  if (M) Net.pump(dt); if (M && g.waitOpp && g.phase !== 'idle' && g.phase !== 'ready') waiting(false);
  g.clock += dt; const sd = dt * g.ts; World.crowdU.t.value = g.clock; g.exc += ((g.phase === 'menu' ? .22 : .13) - g.exc) * dt * .45; World.crowdU.e.value = clamp((g.exc - .1) * 1.15, .02, 1); World.adTex.offset.x += dt * .012;
  World.updateFire(dt); if (g.fw > 0 && (g.fwT = (g.fwT || 0) - dt) <= 0) { g.fw--; g.fwT = .32; const a = Math.atan2(cam.l.x - cam.p.x, cam.l.z - cam.p.z) + rnd(-.45, .45); World.burst(cam.p.x + Math.sin(a) * 90, rnd(34, 54), cam.p.z + Math.cos(a) * 90, ['#ffd23f', '#ff4d5e', '#5bc8ff', '#7dff8a', '#ff8af0'][Math.floor(rnd(5))]); Snd.noise(180, .7, .3, .5, 'lowpass'); }
  if (g.sayT > 0 && (g.sayT -= dt) <= 0) $('say').style.opacity = 0;
  if (g.phase === 'replay') { updateReplay(dt); trail(); return; }
  if (!M || g.phase === 'menu') return;
  if (g.phase === 'idle') { World.updateStumps(dt); return; }
  g.t += dt;
  if (g.phase === 'ready') {
    g.bw.handPos(World.ball.position);
    if (userBats()) { if (!M.net && g.t > (g.auto ? .1 : M.local ? .7 : 1.5)) startRun(); }
    else { if (M.net && g.t > ($('fmap') && !$('wrap').hidden ? 60 : 25)) startRun(); if (g.auto) { if (g.t > .1) { g.aim = { x: rnd(-.05, .4), z: rnd(3, 8) }; g.kind = kindsFor()[Math.floor(rnd(4))]; startRun(); } } }
  }
  if (!userBats() && (g.phase === 'ready' || g.phase === 'runup')) { if (g.lock === null) { const s = g.stick; g.aim.x = clamp(g.aim.x - s.x * dt * 1.15, -1.1, 1.25); g.aim.z = clamp(g.aim.z + s.y * dt * 4.2, .5, 8.7); } World.marker.position.set(g.aim.x, .03, g.aim.z); World.marker.visible = true; World.marker.children[0].scale.setScalar(1.8); }
  if (g.phase === 'runup') {
    if (userBats()) { World.marker.visible = !!g.plan && M.diff < 2 && g.t > g.dur - .7; if (g.plan) World.marker.position.set(g.plan.x, .03, g.plan.z); World.marker.children[0].scale.setScalar(3); }
    else { const v = g.t / (g.dur - .12); if (g.lockAt && v >= g.lockAt) lockMeter(); $('needle').style.left = clamp(g.lock === null ? v : g.lock, 0, .985) * 100 + '%'; }
  }
  for (const p of g.F) if (p !== g.bw) fieldAnim(p, dt); animBowler(g.bw, dt);
  if (g.phase === 'runup' && g.t >= g.dur && userBats() && !g.plan) g.t = g.dur - .02; // online: hold until the delivery arrives
  else if (g.phase === 'runup' && g.t >= g.dur) release();
  else if (g.phase === 'delivery') {
    const D = g.D, b = World.ball.position; D.t += sd;
    if (remote() && !D.done) { if (g.hit) hitSwing(); if (D.t > D.tc - .02 && (!g.hit || (g.swing && g.swing.t < g.swing.dur))) D.t = D.tc - .02; }
    if (D.t > D.T && !g.bounced) { g.bounced = true; Snd.bounce(); }
    if (userBats() && World.marker.visible && M.diff < 1) World.marker.children[0].scale.setScalar(clamp(1 + ((D.tc - D.t) / g.ts - LEAD) * 3.2, .9, 4)); else World.marker.children[0].scale.setScalar(1);
    if (g.ai && !g.swing) { const left = (D.tc - D.t) / g.ts; if (left <= LEAD + g.ai.err || left <= .02) swing(g.ai.err, g.ai.a, g.ai.type, userBats() ? D3().win : 1, g.ai.sp); }
    if (D.lbw && D.t > D.tc + .012) { b.y = Math.max(.05, b.y - 3 * dt); if (!g.res && !g.lx) { Snd.catch_(); g.bw.act = { p: 'appeal', t: 1.4 }; g.keep.act = { p: 'appeal', t: 1.4 }; finish({ out: { how: 'lbw' } }); } }
    else { b.copy(delPos(D, D.t)); if (!D.done && D.t >= D.tc) contact(); }
    if (g.phase === 'delivery' && D.done) {
      if (g.lx) { } else if (D.bowled && D.t >= D.ts) { World.breakStumps(1, D.v / 30); Snd.stumps(); if (Match.cur(M).free || D.nb) { D.bowled = false; finish({ runs: 0 }); } else finish({ out: { how: 'bowled' } }); }
      else if (b.z > g.keep.root.position.z - .5) { Snd.catch_(); const x = delPos(D, D.ts).x; finish(!g.swing && (x > .95 || x < -.55) && !D.nb ? { wide: true } : { runs: 0 }); }
    }
  } else if (g.phase === 'play') { g.ts = Math.min(1, g.ts + dt * 1.6); updatePlay(dt * g.ts); }
  if (g.fin && !g.res && (g.phase === 'delivery' || g.phase === 'play') && (g.lx || (g.finT += dt) > 3)) finish(g.fin.res, g.fin);
  if (g.phase === 'dead') {
    const H = g.H, b = World.ball.position; if (H && H.t < H.tc && !H.th) { H.t += dt; b.copy(H.s[Math.min(H.s.length - 1, Math.floor(H.t * 60))]); } else if (H && H.caught) g.H.plan.f.handPos(b); else if (g.res.out && g.res.out.how === 'bowled') { b.z = Math.min(14, b.z + dt * 9); b.y = Math.max(.05, b.y - dt * 2); } else if (!H && !(g.res.out)) g.keep.handPos(b);
    if (g.run.on && !(g.res.out && g.res.out.how === 'run out')) { g.run.p = Math.min(.99, g.run.p + dt * .15); }
    if (g.t > g.after || g.auto && g.t > .05) { g.replay && g.rec.length > 20 ? startReplay() : nextBall(); return; }
  }
  if (!M || g.phase === 'idle' || g.phase === 'ready' && g.t === 0) return;
  g.bats.forEach(p => animBatter(p, g.phase === 'delivery' ? dt : dt * g.ts));
  g.umps[0].pose(g.phase === 'dead' && g.umpSig && g.t > .35 ? POSES[g.umpSig] : POSES.stand, dt, 7); g.umps[1].pose(POSES.stand, dt, 7);
  const pre = userBats() && (g.phase === 'ready' || g.phase === 'runup' || g.phase === 'delivery');
  g.keep.root.visible = !(pre && g.spin && opt.bview !== 1);
  g.umps[0].root.visible = pre ? opt.bview !== 1 : userBats() || g.phase === 'play' || g.phase === 'dead';
  World.updateStumps(dt); trail();
  if (g.phase !== 'ready' && !(g.phase === 'dead' && g.t > 1.1)) record(g.phase === 'delivery' || g.phase === 'play' ? dt * g.ts : dt);
}
function trail() {
  const T = World.trailPts, on = g.phase === 'delivery' || g.phase === 'play' || g.phase === 'replay'; T.unshift(World.ball.position.clone()); if (T.length > 22) T.pop();
  for (let i = 0; i < 22; i++) { const p = T[i], s = on && p ? (1 - i / 22) * World.ball.scale.x * .85 : 0; tm.makeScale(s, s, s); if (p) tm.setPosition(p); World.trail.setMatrixAt(i, tm); } World.trail.instanceMatrix.needsUpdate = true;
}

/* ---------- HUD ---------- */
function hud() {
  if (!M) return; const I = Match.cur(M), T = Match.team(M, I.side), F = Match.team(M, 1 - I.side), tgt = Match.target(M), left = Match.lim(M) - I.b;
  $('bgTeam').textContent = T.s; $('bgTeam').style.background = T.c; $('bgScore').textContent = `${I.r}/${I.w}`; $('bgOv').textContent = M.mode === 'nets' ? `Nets, ball ${I.b + 1}` : M.balls ? `${left} ball${left === 1 ? '' : 's'} left` : `${Match.ov(I.b)} of ${M.overs} overs`;
  const b = i => { const p = I.bat[i]; return `${T.players[i].n.slice(2)}${i === I.s ? '*' : ''} <i>${p.r} (${p.b})</i>`; }; $('bgBat').innerHTML = I.w < 10 ? `<span>${b(I.s)}</span><span>${b(I.n)}</span>` : 'All out';
  $('bgBowl').innerHTML = I.bw < 0 ? '' : `${F.players[I.bw].n.slice(2)} ${I.bowl[I.bw].w}/${I.bowl[I.bw].r}`; $('bgChase').hidden = !tgt; $('bug').className = tgt ? 'ch' : ''; if (tgt) $('bgChase').textContent = I.r >= tgt ? 'Target reached' : `${T.s} need ${tgt - I.r} from ${left} ball${left === 1 ? '' : 's'}`;
  $('over').style.top = ''; if (!tgt && innerHeight > 520) $('over').style.top = 'calc(var(--t) + 75px)';
  $('over').innerHTML = I.over.slice(-9).map(x => `<b class="${x === 'W' ? 'w' : x === '4' ? 'f' : x === '6' ? 'x' : ''}">${x}</b>`).join('');
  if (g.phase === 'ready') World.showScreen(`${T.s} ${I.r}/${I.w}`, tgt ? `Target ${tgt}   Overs ${Match.ov(I.b)}` : `Overs ${Match.ov(I.b)}`);
}
function pads() {
  const P = $('pads'), ub = M && userBats(), ph = g.phase; let h = '', kinds = '';
  if (!M || ph === 'idle' || ph === 'menu') h = ''; else if (ub) h = ph === 'play' ? '<button data-a="back">Back</button><button class="big go" data-a="run">Run</button>' : '<button class="sm" data-a="block">Block</button><button data-a="ground">Ground<small>safe</small></button><button class="big" data-a="loft">Loft<small>go big</small></button>';
  else if (ph === 'ready') { h = '<button class="big" data-a="bowl">Bowl</button>'; kinds = kindsFor().map(k => `<button data-k="${k}" class="${k === g.kind ? 'on' : ''}">${k}</button>`).join('') + `<button class="fld" data-a="field">Field: ${FIELDS[g.field].n}</button>`; }
  else if (ph === 'runup' && g.lock === null) h = '<button class="big go" data-a="lock">Release</button>';
  const pw = M ? M.pow || 0 : 0, full = pw >= 1; if (h) h = h.replace('Loft<small>go big', full ? 'Mega<small>full power' : 'Loft<small>go big').replace('data-a="bowl">Bowl', `data-a="bowl">${full ? 'Power<br>ball' : 'Bowl'}`);
  P.style.setProperty('--pw', pw * 360 + 'deg'); P.classList.toggle('hot', full);
  if (P.dataset.h !== h) { P.innerHTML = P.dataset.h = h; } const K = $('kinds'), pre = ub && (ph === 'ready' || ph === 'runup');
  if (pre) kinds = Object.keys(SHOTS).map(k => `<button data-s="${k}" class="${k === g.shot ? 'on' : ''}" aria-pressed="${k === g.shot}">${SHOTS[k].n}</button>`).join(''); else if (ub && ph === 'delivery' && g.shot !== 'natural') kinds = `<button class="on">${SHOTS[g.shot].n}</button>`;
  if (K.dataset.h !== kinds) { const x = pre && K.className === 'strip' ? K.scrollLeft : g.stripX || 0; if (K.className === 'strip') g.stripX = K.scrollLeft; K.className = pre ? 'strip' : ''; K.innerHTML = K.dataset.h = kinds; if (pre) K.scrollLeft = x; }
  $('stick').dataset.t = ub ? 'Aim shot' : 'Move target'; $('stick').style.visibility = h && ph !== 'play' ? '' : 'hidden';
}
// records, trophies and power after each ball
function tally(res) {
  if (g.auto) return; const I = Match.cur(M), me = I.side === 0, n = res.runs || 0; if (M.mode === 'nets') return;
  if (M.local) return; if (me) { if (res.boundary === 6) { rec.six++; g.six++; rec.row6 = Math.max(rec.row6, g.six); addPower(.15); } else if (!res.wide) g.six = 0; if (res.boundary === 4) { rec.four++; addPower(.12); } if (res.out) M.pow = 0; for (const p of I.bat) rec.top = Math.max(rec.top, p.r); if (!M.mode) rec.high = Math.max(rec.high, I.r); }
  else if (res.out) { if (res.out.how !== 'run out') { rec.wk++; g.wks++; rec.rowW = Math.max(rec.rowW, g.wks); } addPower(.4); buzz('MEDIUM'); for (const p of I.bowl) rec.bestW = Math.max(rec.bestW, p.w); } else { if (!res.wide && !res.noball) g.wks = 0; if (!n) addPower(.15); }
  trophies();
}
function trophies() {
  for (const t of TROPHIES) if (!rec.got.includes(t[0]) && t[3](rec)) { rec.got.push(t[0]); setTimeout(() => { const b = $('toast'); b.textContent = `Trophy won: ${t[1]}`; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }, 900); }
  store.set('rec', rec);
}
function drawRadar() {
  const c = $('radar').getContext('2d'); c.clearRect(0, 0, 224, 224); if (!g.F.length || g.phase === 'menu') return; const fl = userBats() && !flip() ? 1 : -1, X = x => 112 + fl * x * 1.68, Y = z => 112 + fl * z * 1.68, dot = (p, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(X(p.x), Y(p.z), r, 0, 7); c.fill(); };
  c.fillStyle = 'rgba(32,82,28,.82)'; c.beginPath(); c.arc(112, 112, 108, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke(); c.fillStyle = '#dcc492'; c.fillRect(107, 95, 10, 34);
  if (userBats() && (g.phase === 'ready' || g.phase === 'runup' || g.phase === 'delivery') && aimAngle() !== null) { const a = aimAngle() * PI / 180; c.strokeStyle = '#ffd23f'; c.lineWidth = 7; c.beginPath(); c.moveTo(112, Y(9)); c.lineTo(112 + fl * Math.sin(a) * 80, Y(9) - fl * Math.cos(a) * 80); c.stroke(); }
  const T = Match.team(M, 1 - Match.cur(M).side); g.F.forEach(f => { dot(f.root.position, 7.5, '#fff'); dot(f.root.position, 5.5, T.c); }); g.bats.forEach(b => dot(b.root.position, 5, '#ffd23f')); if (g.phase === 'play') dot(World.ball.position, 6, '#fff');
  if (userBats() && g.phase === 'play' && !opt.auto && !g.run.on) { const ok = eta() > RT * 1.08; $('pads').lastChild.style.background = ok ? '' : '#c8182c'; }
}

/* ---------- screens ---------- */
function sheet(html, menu) { $('sheet').innerHTML = html; $('wrap').hidden = false; $('wrap').className = menu ? 'menu' : 'dim'; $('logo').hidden = !menu; $('wrap').scrollTop = 0; if (!menu) $('ctl').style.visibility = $('kinds').style.visibility = 'hidden'; }
function closeSheet() { $('wrap').hidden = true; $('ctl').style.visibility = $('kinds').style.visibility = ''; }
const pick = (k, arr, cur) => `<div class="row">${arr.map(([v, l]) => `<button data-set="${k}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join('')}</div>`;
const CUP = ['Quarter-final', 'Semi-final', 'Final'];
function showMenu() {
  g.phase = 'menu'; g.snap = true; g.paused = false; $('hud').hidden = true; Snd.hush(); World.setTime(opt.time, opt.pitch); World.showScreen('BIG SIX', 'Cricket'); World.ball.visible = World.marker.visible = false; const sv = store.get('match', null), cup = store.get('cup', null);
  const T = TEAMS[opt.me]; let resume = ''; if (sv && sv.stage !== 'end') { const I = sv.inns[sv.i]; resume = `<div class="lst"><button data-do="resume"><span>Continue match</span><small>${Match.team(sv, I.side).s} ${I.r}/${I.w}, ${Match.ov(I.b)} overs</small></button></div>`; }
  sheet(`${resume}<h3>Your team</h3><div class="tms">${TEAMS.map((t, i) => `<button data-set="me" data-v="${i}" style="--c:${t.c}" class="${i === opt.me ? 'on' : ''}" aria-pressed="${i === opt.me}">${t.n}</button>`).join('')}</div>
  <div class="two"><div><h3>Overs</h3>${pick('overs', [[1, '1'], [2, '2'], [5, '5'], [10, '10']], opt.overs)}</div><div><h3>Match time</h3>${pick('time', [['day', 'Day'], ['night', 'Night']], opt.time)}</div></div>
  <h3>Pitch</h3>${pick('pitch', [['any', 'Any'], ...PITCHES.map(k => [k, PITCH[k].n])], opt.pitch)}
  <h3>Difficulty</h3>${pick('diff', DIFF.map((d, i) => [i, d.n]), opt.diff)}
  <div class="cta"><button class="p" data-do="play">Play match</button><button data-do="cup">${cup ? CUP[cup.round] : 'Play the cup'}</button></div>
  <div class="cta mini"><button data-do="online">Play online</button><button data-do="two">Share one phone</button></div>
  <div class="cta mini"><button data-do="chal">Chase challenges</button><button data-do="nets">Practice nets</button></div>
  <div class="cta mini four"><button data-do="trophies">Trophies</button><button data-do="how">Help</button><button data-do="fieldm">My field</button><button data-do="opts">Settings</button></div>`, true);
}
function showToss(o) {
  o.pitch = pickPitch(o.pitch || opt.pitch); g.next = o; World.setTime(o.time, o.pitch); const a = TEAMS[o.me], b = TEAMS[o.opp];
  sheet(`<div class="tl" style="background:${a.c};margin:0">${a.n}</div><div class="tl" style="background:${b.c};margin:0">${b.n}</div><div id="coin">Toss</div><h2 id="tt" style="text-align:center">${o.cup !== undefined ? CUP[o.cup] + '. ' : ''}Call the toss</h2><p style="margin:0;text-align:center"><b>${PITCH[o.pitch].n} pitch.</b> ${PITCH[o.pitch].t}</p><div class="cta" id="tc"><button data-do="heads">Heads</button><button data-do="tails">Tails</button></div>`);
}
function toss(call) {
  const up = Math.random() < .5 ? 'heads' : 'tails', win = up === call; $('coin').classList.add('spin'); $('tc').innerHTML = '';
  setTimeout(() => { if (!$('coin')) return; $('coin').textContent = up === 'heads' ? 'Heads' : 'Tails'; if (win) { $('tt').textContent = 'You won the toss'; $('tc').innerHTML = '<button class="p" data-do="bat">Bat first</button><button data-do="field1">Bowl first</button>'; } else { const oppBats = Math.random() < .5; $('tt').textContent = `${TEAMS[g.next.opp].n} won it and will ${oppBats ? 'bat' : 'bowl'}`; $('tc').innerHTML = `<button class="p" data-do="${oppBats ? 'field1' : 'bat'}">Start match</button>`; } }, 1100);
}
function showBowlers() { hud(); pads(); const I = Match.cur(M); sheet(`${M.local ? `<div class="tl" style="background:${Match.team(M, 1 - I.side).c};margin:0 0 12px">${Match.team(M, 1 - I.side).n}</div>` : ''}<h2>Who bowls over ${Math.floor(I.b / 6) + 1}?</h2><div class="lst">${Match.canBowl(M).map(p => `<button data-bw="${p.i}"><span>${p.n}</span><small>${p.bowl}${p.f.b ? `, ${p.f.w}/${p.f.r} (${Match.ov(p.f.b)})` : ''}</small></button>`).join('')}</div>`); }
function card() {
  return (M.mode === "chal" ? M.inns.slice(1) : M.inns).map(I => { const T = Match.team(M, I.side), F = Match.team(M, 1 - I.side); return `<div class="tl" style="background:${T.c}"><span>${T.n}</span><span>${I.r}/${I.w} (${Match.ov(I.b)})</span></div><table><tr><th>Batting</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr>${I.bat.map((p, i) => i < I.next ? `<tr><td>${T.players[i].n}<small>${p.how || 'not out'}</small></td><td>${p.r}</td><td>${p.b}</td><td>${p.f}</td><td>${p.x}</td></tr>` : '').join('')}<tr><td>Extras</td><td>${I.ex}</td><td></td><td></td><td></td></tr></table><table><tr><th>Bowling</th><th>O</th><th>R</th><th>W</th></tr>${I.bowl.map((p, i) => p.b || p.r ? `<tr><td>${F.players[i].n}</td><td>${Match.ov(p.b)}</td><td>${p.r}</td><td>${p.w}</td></tr>` : '').join('')}</table>`; }).join('');
}
function showBreak() { const I = M.inns[0], O = Match.team(M, 1 - I.side); pads(); sheet(`<h2>${M.local || I.side === 0 ? `${O.n} need ${I.r + 1} to win` : `You need ${I.r + 1} to win`}</h2><p style="margin:0">${Match.lim(M)} balls, ${10 - (M.w0 || 0)} wickets in hand.</p>${card()}<div class="cta"><button class="p" data-do="inn2">${M.local ? 'Start the chase' : I.side === 0 ? 'Start bowling' : 'Start the chase'}</button></div>`); }
function showResult() {
  const r = Match.result(M), b = Match.best(M), won = M.local ? r.side >= 0 : r.side === 0; pads(); if (M.mode === 'chal') return chaseResult(won); store.del('match');
  if (!g.auto && !M.local) { if (!M.mode || M.mode === 'net') rec.played++; if (won) { rec.wins++; if (M.diff === 2) rec.hard++; if (M.mode === 'super') rec.supers++; if (M.cup === 2) rec.cups++; } trophies(); } if (won) g.fw = 14; g.exc = won ? 1 : .3; if (won) Snd.horn(); let cta = '<button class="p" data-do="again">Play again</button>', extra = '';
  if (M.mode === 'net') cta = '<button class="p" data-do="online">Play online again</button>';
  else if (M.local) cta = '<button class="p" data-do="two">Play again</button>';
  else if (r.side === -1) cta = `<button class="p" data-do="super">Play a super over</button>`;
  else if (M.cup !== undefined) { if (won && M.cup === 2) { store.del('cup'); extra = `<p style="font-size:22px;margin:4px 0">${TEAMS[M.me].n} are the cup champions!</p>`; cta = ''; } else if (won) { const c = store.get('cup', {}); c.round = M.cup + 1; store.set('cup', c); cta = `<button class="p" data-do="cup">Play the ${CUP[c.round].toLowerCase()}</button>`; } else { store.del('cup'); extra = '<p style="margin:4px 0">Your cup run ends here.</p>'; cta = '<button class="p" data-do="cup">Start a new cup</button>'; } }
  World.showScreen(won ? 'WINNERS' : 'FULL TIME', r.txt); sheet(`<h2>${r.txt}</h2>${extra}<p style="margin:0">Player of the match: ${b.n}, ${b.t}</p>${card()}<div class="cta">${cta}<button data-do="menu">Main menu</button></div>`);
}
function chaseResult(won) {
  const I = Match.cur(M), n = M.lvl, left = Match.lim(M) - I.b, stars = won ? 1 + (left >= 1 ? 1 : 0) + (left >= Math.ceil(M.balls / 4) ? 1 : 0) : 0, st = store.get('chal', []);
  if (won) { if (!st[n]) rec.chases++; st[n] = Math.max(st[n] || 0, stars); store.set('chal', st); g.fw = 14; g.exc = 1; Snd.horn(); if (M.diff === 2) rec.hard++; } trophies();
  const next = won && n < CHASES.length - 1; sheet(`<h2>${won ? 'Chase complete!' : 'So close!'}</h2><p style="margin:0;font-size:20px">${won ? `${starRow(stars)} ${left ? `Won with ${left} ball${left === 1 ? '' : 's'} to spare.` : 'Won off the very last ball!'}` : `You finished ${Match.target(M) - I.r} short.`}</p><div class="cta">${next ? `<button class="p" data-lv="${n + 1}">Next challenge</button>` : ''}<button ${won ? '' : 'class="p"'} data-lv="${n}">${won ? 'Play it again' : 'Try again'}</button><button data-do="chal">All challenges</button></div>`);
}
const starRow = n => `<span class="st" role="img" aria-label="${n} of 3 stars">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;
function showChases() {
  clearMatch(); const st = store.get('chal', []); let open = 0; while (open < CHASES.length - 1 && st[open]) open++;
  sheet(`<h2>Chase challenges</h2><p style="margin:0 0 10px">Hit the runs before the balls run out. Finish early for more stars.</p><div class="chs">${CHASES.map((c, i) => `<button data-lv="${i}" ${i > open ? 'disabled' : ''}><b>${c[0]} off ${c[1]}</b><small>${i > open ? 'Locked' : `${c[2]} wicket${c[2] > 1 ? 's' : ''}, ${DIFF[c[3]].n.toLowerCase()}`}</small>${starRow(st[i] || 0)}</button>`).join('')}</div><div class="cta"><button data-do="menu">Main menu</button></div>`);
}
function playChase(i) {
  const c = CHASES[i]; clearMatch(); let o; do o = Math.floor(rnd(8)); while (o === opt.me);
  M = Match.create({ me: opt.me, opp: o, overs: Math.ceil(c[1] / 6), balls: c[1], diff: c[3], time: i % 2 ? 'night' : 'day', pitch: PITCHES[i % 4], meBats: false, mode: 'chal', lvl: i });
  M.inns[0].r = c[0] - 1; M.w0 = 10 - c[2]; M.inns.push(Match.newInnings(0, M)); M.i = 1; M.stage = 'play'; M.needBowler = true; enterMatch(); banner(`${c[0]} off ${c[1]}`, `${c[2]} wicket${c[2] > 1 ? 's' : ''} in hand`, '#1d8a3e');
}
function showTrophies() {
  sheet(`<h2>Trophies ${rec.got.length} of ${TROPHIES.length}</h2><div class="nums">${[['Wins', `${rec.wins}/${rec.played}`], ['Best total', rec.high], ['Top score', rec.top], ['Sixes', rec.six], ['Fours', rec.four], ['Wickets', rec.wk]].map(x => `<div><b>${x[1]}</b>${x[0]}</div>`).join('')}</div><div class="trs">${TROPHIES.map(t => `<div class="${rec.got.includes(t[0]) ? 'on' : ''}"><b>${t[1]}</b><small>${rec.got.includes(t[0]) ? 'Won' : t[2]}</small></div>`).join('')}</div><div class="cta"><button class="p" data-do="menu">Done</button></div>`);
}
function clearMatch() { if (Net.state === 'match') { Net.send('bye'); Net.leave(); } g.waitOpp = false; $('wait').hidden = true; Snd.hush(); [...g.F, ...g.bats, ...g.umps].forEach(p => p.dispose()); g.F = []; g.bats = []; g.umps = []; M = null; g.phase = 'menu'; g.D = g.H = g.res = null; $('hud').hidden = true; World.ball.visible = World.marker.visible = false; }
function showHow(back) {
  g.back = back; sheet(`<h2>How to play</h2><h3>Batting</h3><ul class="how"><li>Hold the stick where you want to hit. Up is straight back past the bowler.</li><li>Tap a shot when the big red ring shrinks onto the small one where the ball lands.</li><li>Ground keeps it safe, Loft goes for six but can be caught, Block protects your wicket.</li><li>Slide the shot row to choose a shot. Each suits certain balls: cover drive for full balls outside off, square point for width, pull for short ones, helicopter for yorkers. The wrong shot can get you out.</li><li>Play the same shot again and again and the bowler will read it.</li><li>Medium hides the timing ring. Hard hides the landing spot too.</li><li>The camera button changes your view.</li><li>The map shows the fielders. Aim for the gaps.</li><li>Good timing fills the ring on the Loft button. When it is full, your next Loft is a Mega hit.</li></ul><h3>Pitches</h3><ul class="how">${PITCHES.map(k => `<li>${PITCH[k].n}: ${PITCH[k].t}</li>`).join('')}</ul><h3>Bowling</h3><ul class="how"><li>Tap Field to choose where your fielders stand, or drag them yourself. At most 5 on each side.</li><li>Pick a delivery and move the red target with the stick.</li><li>Tap Bowl, then tap Release while the needle is in the green. Red may be a no ball.</li><li>Aim near the batter's feet for a yorker, or just outside the stumps to find the edge.</li><li>Dot balls and wickets fill the ring too. When it is full, your next ball is a faster, trickier Power ball.</li></ul><div class="keys"><h3>Keyboard</h3><p style="margin:0">Arrow keys aim. Z block, X ground, C loft. Space bowls, releases and runs. B sends runners back. Number keys pick a shot, V changes the view, P pauses.</p></div><div class="cta"><button class="p" data-do="back">Got it</button></div>`);
}
function showOpts(back) { g.back = back; const y = [[true, 'On'], [false, 'Off']]; sheet(`<h2>Settings</h2><h3>Running between the wickets</h3>${pick('auto', [[true, 'Automatic'], [false, 'I tap Run']], opt.auto)}<div class="two"><div><h3>Sound</h3>${pick('sound', y, opt.sound)}</div><div><h3>Commentators</h3>${pick('comm', y, opt.comm)}</div></div><div class="cta mini"><button data-do="testv">Test the commentary</button></div><h3>Batting view</h3>${pick('bview', VIEWS.map((v, i) => [i, v]), opt.bview)}<h3>Shot camera</h3>${pick('scam', SHOTCAMS.map((v, i) => [i, v]), opt.scam)}<h3>Replays</h3>${pick('replay', y, opt.replay)}<div class="cta"><button class="p" data-do="back">Done</button></div>`); }
// pick a ready-made field or drag your own; drawn from the bowler's end, like the small map
function showField() {
  let sel = M ? g.field : 3, p = (FIELDS[sel].p || myField()).map(a => a.slice()), hold = -1; const U = (x, z) => [150 - x * 2.3, 150 - z * 2.3];
  sheet(`<h2>Set your field</h2><p style="margin:0 0 8px" id="fmsg"></p>${M ? `<div class="row" id="fsel">${FIELDS.map((f, i) => `<button data-f="${i}">${f.n}</button>`).join('')}</div>` : ''}<svg id="fmap" viewBox="0 0 300 300" role="img" aria-label="Field map. Drag the fielders."></svg><div class="cta"><button class="p" data-do="usef">${M ? 'Use this field' : 'Done'}</button>${M ? '' : '<button id="freset">Reset</button>'}</div>`);
  const S = $('fmap'), say = t => { const o = p.filter(a => a[0] > 0).length; $('fmsg').textContent = t || `Drag fielders to move them. Off side ${o}, leg side ${9 - o} (most is ${SIDE} a side).`; };
  const draw = () => {
    const c = TEAMS[M ? (Match.cur(M).side ? M.me : M.opp) : opt.me].c, [kx, ky] = U(.6, 20), [bx, by] = U(.6, -15);
    S.innerHTML = `<circle cx="150" cy="150" r="143" fill="#3f8a2e" stroke="#fff" stroke-width="3"/><path d="M87 127a63 63 0 0 1 126 0v46a63 63 0 0 1-126 0z" fill="#4f9c3b" stroke="#fff" stroke-dasharray="4 5"/><rect x="145" y="124" width="10" height="52" fill="#dcc492"/><path d="M150 7v104M150 189v104" stroke="#fff6" stroke-dasharray="2 6"/><text x="26" y="294" class="ft dk">Off side</text><text x="272" y="294" class="ft dk">Leg side</text><text x="150" y="26" class="ft">Batter’s end</text><text x="150" y="283" class="ft">Bowler’s end</text><circle cx="${kx}" cy="${ky}" r="6" fill="#15120f"/><circle cx="${bx}" cy="${by}" r="6" fill="#15120f"/>` + p.map((a, i) => { const [x, y] = U(...a); return `<circle cx="${x}" cy="${y}" r="${i === hold ? 12 : 9}" fill="${c}" stroke="#fff" stroke-width="2.5"/>`; }).join('');
    if ($('fsel')) for (const b of $('fsel').children) b.classList.toggle('on', +b.dataset.f === sel);
  };
  const at = e => { const r = S.getBoundingClientRect(); return [(150 - (e.clientX - r.left) / r.width * 300) / 2.3, (150 - (e.clientY - r.top) / r.height * 300) / 2.3]; };
  S.addEventListener('pointerdown', e => { const [x, z] = at(e); let b = -1, bd = 13; p.forEach((a, i) => { const d = Math.hypot(a[0] - x, a[1] - z); if (d < bd) { bd = d; b = i; } }); if (b < 0) return; e.preventDefault(); hold = b; try { S.setPointerCapture(e.pointerId); } catch (x) { } draw(); });
  S.addEventListener('pointermove', e => {
    if (hold < 0) return; const [x, z] = at(e), was = p[hold][0] < 0 ? -1 : 1, want = x < 0 ? -1 : 1, full = want !== was && p.filter(a => a[0] * want > 0).length >= SIDE;
    p[hold] = spotOk(x, z, full ? was : want); sel = 3; say(full ? `That side already has ${SIDE} fielders. Move one across from it first.` : ''); draw();
  });
  const up = () => { if (hold < 0) return; hold = -1; opt.cf = p.map(a => a.slice()); store.set('opt', opt); if (M) { g.field = 3; if (g.phase === 'ready') positionAll(); } draw(); };
  S.addEventListener('pointerup', up); S.addEventListener('pointercancel', up);
  if ($('fsel')) $('fsel').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; sel = g.field = +b.dataset.f; p = (FIELDS[sel].p || myField()).map(a => a.slice()); if (g.phase === 'ready') positionAll(); say(); draw(); });
  if ($('freset')) $('freset').addEventListener('click', () => { opt.cf = null; store.set('opt', opt); p = myField().map(a => a.slice()); say(); draw(); });
  say(); draw();
}
function showPause() { if (!M || g.phase === 'menu' || !$('wrap').hidden) return; g.paused = !M.net; Snd.hush(); sheet(`<h2>${M.net ? 'Match menu' : 'Paused'}</h2>${M.net ? '<p style="margin:0 0 10px">Your friend is still playing, so the match goes on.</p>' : ''}<div class="cta" style="margin:0 0 8px"><button class="p" data-do="go">Resume</button><button data-do="how2">How to play</button><button data-do="opts2">Settings</button><button data-do="menu">Main menu</button></div>${M.mode === 'nets' ? '' : card()}`); }
const ACT = {
  play() { let o; do o = Math.floor(rnd(8)); while (o === opt.me); showToss({ me: opt.me, opp: o, overs: opt.overs, diff: opt.diff, time: opt.time }); },
  cup() { let c = store.get('cup', null); if (!c) { const a = TEAMS.map((_, i) => i).filter(i => i !== opt.me).sort(() => Math.random() - .5); c = { me: opt.me, opps: a.slice(0, 3), round: 0, overs: opt.overs, diff: opt.diff }; store.set('cup', c); } M = null; showToss({ me: c.me, opp: c.opps[c.round], overs: c.overs, diff: c.diff, time: c.round === 2 ? 'night' : opt.time, cup: c.round }); },
  heads: () => toss('heads'), tails: () => toss('tails'), bat: () => startMatch({ ...g.next, meBats: true }), field1: () => startMatch({ ...g.next, meBats: false }),
  resume() { M = store.get('match', null); if (M) enterMatch(); }, inn2() { M.pow = 0; M.inns.push(Match.newInnings(1 - M.inns[0].side, M)); M.i = 1; M.stage = 'play'; M.needBowler = true; g.field = 0; enterMatch(); },
  again() { const { me, opp, overs, diff, time } = M; showToss({ me, opp, overs, diff, time }); }, menu() { Net.exit(); clearMatch(); showMenu(); }, chal: showChases, trophies: showTrophies,
  online: () => { if (M) clearMatch(); goOnline(); }, accept: () => Net.accept(), refuse: () => Net.refuse(), unask: () => Net.cancel(), invite: () => Link.invite(),
  solo() { closeSheet(); if (g.phase === 'idle' || g.phase === 'ready' || !g.res) nextBall(); },
  two() { if (M) clearMatch(); let o; do o = Math.floor(rnd(8)); while (o === opt.me); startMatch({ me: opt.me, opp: o, overs: opt.overs, diff: opt.diff, time: opt.time, meBats: Math.random() < .5, mode: 'local', local: true }); },
  face() { closeSheet(); const P = g.plan; g.hand = 'bat'; g.phase = 'ready'; g.t = 0; positionAll(); g.plan = P; g.P = null; pads(); hud(); camSnap(); World.ball.visible = true; },
  nets() { let o; do o = Math.floor(rnd(8)); while (o === opt.me); startMatch({ me: opt.me, opp: o, overs: 999, diff: opt.diff, time: opt.time, meBats: true, mode: 'nets' }); },
  fieldm: () => { g.back = showMenu; showField(); }, testv() { Snd.start(); if (!opt.sound || !opt.comm) return note('Turn on Sound and Commentators first.'); Snd.voice([['test_0', 'm', LINES.test[0].slice(2)]]); note('You should hear a voice now. If not, turn your volume up.'); },
  usef() { if (M && g.phase === 'ready') { closeSheet(); positionAll(); pads(); } else g.back(); },
  super() { const { me, opp, diff, cup, inns, pitch } = M; startMatch({ me, opp, diff, cup, pitch, overs: 1, balls: 6, w0: 8, time: 'night', mode: 'super', meBats: inns[1].side === 0 }); banner('Super over', 'Six balls, two wickets each', '#6b2bb8'); },
  how: () => showHow(showMenu), opts: () => showOpts(showMenu), how2: () => showHow(rePause), opts2: () => showOpts(rePause), back: () => g.back(), go() { g.paused = false; closeSheet(); }
};
function rePause() { closeSheet(); showPause(); }
$('sheet').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; Snd.start(); Snd.ui(); const d = b.dataset;
  if (d.set) { let v = d.v; v = v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v; opt[d.set] = v; store.set('opt', opt); if (Snd.out) Snd.out.gain.value = opt.sound ? 1 : 0; for (const s of b.parentNode.children) { s.classList.toggle('on', s === b); s.setAttribute('aria-pressed', s === b); } if ((d.set === 'time' || d.set === 'pitch') && g.phase === 'menu') World.setTime(opt.time, opt.pitch); }
  else if (d.peer) { if (Net.state === 'open') Net.ask(d.peer); } else if (d.lv) playChase(+d.lv); else if (d.bw) { setBowler(+d.bw); closeSheet(); setupBall(); } else if (ACT[d.do]) ACT[d.do]();
});

/* ---------- input ---------- */
function act(a) {
  switch (a) {
    case 'block': case 'ground': case 'loft': press(a); break; case 'run': runBtn(); break; case 'back': runBtn(true); break;
    case 'bowl': if (g.phase === 'ready' && !userBats()) { Snd.ui(); startRun(); } break; case 'lock': lockMeter(); break;
    case 'field': showField(); break; case 'skip': endReplay(); break;
  }
}
$('hud').addEventListener('pointerdown', e => { Snd.start(); const b = e.target.closest('button'); if (!b) return; e.preventDefault(); if (b.id === 'pause') showPause(); else if (b.id === 'cam') nextView(); else if (b.dataset.s) return; else if (b.id === 'rep') act('skip'); else if (b.dataset.k) { g.kind = b.dataset.k; pads(); } else act(b.dataset.a); });
$('kinds').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) pickShot(b.dataset.s); });
function pickShot(k) { g.shot = k; Snd.ui(); pads(); }
function nextView() { opt.bview = (opt.bview + 1) % VIEWS.length; store.set('opt', opt); g.snap = true; timing(VIEWS[opt.bview] + ' view'); }
$('hud').addEventListener('click', e => { if (e.detail === 0) { const b = e.target.closest('button'); if (b && b.id === 'pause') showPause(); else if (b && b.id === 'cam') nextView(); else if (b && b.dataset.s) return; else if (b && b.id === 'rep') act('skip'); else if (b && b.dataset.k) { g.kind = b.dataset.k; pads(); } else if (b) act(b.dataset.a); } });
{
  const s = $('stick'), k = $('knob'); let id = null;
  const mv = e => { const r = s.getBoundingClientRect(), m = r.width / 2; let x = (e.clientX - r.left - m) / (m * .8), y = (e.clientY - r.top - m) / (m * .8); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } g.stick = { x, y: -y }; k.style.transform = `translate(${x * m * .62}px,${y * m * .62}px)`; };
  s.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; try { s.setPointerCapture(id); } catch (x) { } mv(e); }); s.addEventListener('pointermove', e => e.pointerId === id && mv(e));
  const up = e => { if (e.pointerId !== id) return; id = null; g.stick = { x: 0, y: 0 }; k.style.transform = ''; }; s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
}
function keyStick() { const K = g.keys, x = (K.ArrowRight ? 1 : 0) - (K.ArrowLeft ? 1 : 0), y = (K.ArrowUp ? 1 : 0) - (K.ArrowDown ? 1 : 0), l = Math.hypot(x, y) || 1; g.stick = { x: x / l, y: y / l }; }
addEventListener('keydown', e => {
  if (e.target.id === 'nick') return;
  if (!$('wrap').hidden) return; if (/^Arrow| /.test(e.key)) e.preventDefault(); if (e.repeat) return; if (/^Arrow/.test(e.key)) { g.keys[e.key] = 1; return keyStick(); }
  const k = e.key.toLowerCase(); Snd.start(); if (k === 'z') act('block'); else if (k === 'x') act('ground'); else if (k === 'c') act('loft'); else if (k === 'b') act('back'); else if (k === 'v') nextView(); else if (/^[0-9]$/.test(k) && M && userBats()) pickShot(Object.keys(SHOTS)[(+k + 9) % 10]); else if (k === 'p' || k === 'escape') showPause();
  else if (k === ' ') act(g.phase === 'replay' ? 'skip' : userBats() ? (g.phase === 'play' ? 'run' : 'ground') : g.phase === 'ready' ? 'bowl' : 'lock');
});
addEventListener('keyup', e => { if (g.keys[e.key]) { delete g.keys[e.key]; keyStick(); } });
addEventListener('blur', () => { g.keys = {}; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { showPause(); if (Snd.sil) Snd.sil.pause(); if (Snd.c) Snd.c.suspend().catch(() => { }); } else if (Snd.c) Snd.start(); });
for (const k of ['touchend', 'click']) document.addEventListener(k, () => { if (Snd.c && (Snd.c.state !== 'running' || (Snd.sil && Snd.sil.paused))) Snd.start(); }, { passive: true });
document.addEventListener('gesturestart', e => e.preventDefault());

/* ---------- loop ---------- */
let last = 0, slow = 0, frames = 0;
function resize() { World.renderer.setPixelRatio(World.pr); World.renderer.setSize(innerWidth, innerHeight, false); }
function loop(t) {
  requestAnimationFrame(loop); const raw = (t - last) / 1000; last = t; const dt = Math.min(raw, .05);
  if (!g.paused) { step(dt); updateCam(dt); if (++frames % 3 === 0 && M) drawRadar(); Snd.tick(g.exc); } else Snd.tick(0);
  World.renderer.render(World.scene, World.camera);
  // drop the resolution, then shadows, on slower devices
  if (raw < .2 && frames > 60) { slow = slow * .98 + raw * .02; if (slow > .027 && frames > 200) { frames = 61; slow = .016; if (World.pr > 1) { World.pr = Math.max(1, World.pr - .4); resize(); } else World.sun.castShadow = false; } }
}
function boot() {
  try { World.init($('view')); } catch (e) { $('load').textContent = 'This game needs 3D graphics (WebGL), which this browser has turned off.'; return; }
  addEventListener('resize', resize); resize(); showMenu(); $('load').remove(); requestAnimationFrame(loop); if (!window.claude && Link.code()) goOnline(); // opened from an invite link
}
if (!window.THREE) $('load').textContent = 'The 3D engine did not load. Check your connection and reopen the game.';
else Promise.race([document.fonts ? document.fonts.load('800 40px "Saira Condensed"') : 0, new Promise(r => setTimeout(r, 1500))]).catch(() => { }).then(boot);
