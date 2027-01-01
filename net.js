// Online matches. Each player's page runs the full game; the batter's page decides what happens to the ball.
// Messages ride on room presence (everyone who can join may set it): a short outbox of numbered messages plus
// the last number received, so nothing is lost if an update is skipped.
'use strict';
const num = (v, a, b, d = 0) => typeof v === 'number' && isFinite(v) ? clamp(v, a, b) : d;
const Net = {
  room: null, ch: null, opp: null, out: [], n: 0, seen: 0, box: [], gone: 0, state: 'off',
  async open() {
    if (this.room) return true; if (!window.claude || !claude.use) { try { this.room = await Link.open(); } catch (e) { this.room = null; } this.link = !!this.room; }
    else try { this.room = await Promise.race([claude.use('room'), new Promise(r => setTimeout(() => r(null), 12000))]); } catch (e) { this.room = null; }
    if (!this.room) return false;
    const end = () => { this.room = null; this.state = 'off'; if (g.phase === 'menu' && $('online')) showOnline(); };
    this.room.onPeers(() => this.lobby(), end); this.room.onConnection(() => this.lobby(), end); return true;
  },
  me() { const p = this.room && this.room.peers().find(p => p.sameTab); return p && p.peer; },
  others() { return this.room ? this.room.peers().filter(p => !p.sameTab && p.kind === 'viewer' && p.presence.v === 1) : []; },
  put(o) { if (this.room) this.room.presence(o).catch(() => { }); },
  // ---- finding a player
  enter() { this.state = 'open'; this.put({ v: 1, nick: opt.nick || '', team: opt.me, busy: false, ask: null, yes: null, no: null, x: null }); },
  exit() { if (this.state === 'open' || this.state === 'asking') { this.state = 'idle'; this.put({ v: null, ask: null, yes: null, no: null }); } },
  ask(peer) { this.state = 'asking'; this.cfg = { to: peer, code: 'm' + Math.random().toString(36).slice(2, 12), overs: opt.overs, time: opt.time, pitch: pickPitch(opt.pitch), bat: Math.random() < .5, team: opt.me }; this.put({ ask: this.cfg, yes: null }); showOnline(); },
  cancel() { this.state = 'open'; this.cfg = null; this.put({ ask: null }); showOnline(); },
  lobby() {
    if (this.state === 'asking') {
      const p = this.others().find(p => p.peer === this.cfg.to), y = p && p.presence.yes;
      const a = p && p.presence.ask; if (a && a.to === this.me() && this.me() > this.cfg.to) { this.state = 'open'; return this.accept(); } // both asked at once
      if (!p) { this.cancel(); return note('They left.'); } if (p.presence.no === this.cfg.code) { this.cancel(); return note('They said not now.'); }
      if (y && y.code === this.cfg.code) { const c = this.cfg; let t = Math.floor(num(y.team, 0, 7)); return this.begin(c.to, c, c.team, t === c.team ? (t + 1) % 8 : t, c.bat); }
    } else if (this.state === 'open') { const a = this.asked(); if ((a && a.peer) !== this.shown) { this.shown = a && a.peer; if ($('online')) showOnline(); } else if ($('online')) lobbyList(); }
  },
  asked() { const me = this.me(); return me && this.others().find(p => { const a = p.presence.ask; return a && a.to === me && typeof a.code === 'string' && /^m[a-z0-9]{4,12}$/.test(a.code) && a.code !== this.nope; }); },
  accept() { const p = this.asked(); if (!p) return showOnline(); const a = p.presence.ask, ta = Math.floor(num(a.team, 0, 7)); this.put({ yes: { code: a.code, team: opt.me } }); this.begin(p.peer, { code: a.code, overs: [1, 2, 5, 10].includes(a.overs) ? a.overs : 2, time: a.time === 'night' ? 'night' : 'day', pitch: PITCHES.includes(a.pitch) ? a.pitch : 'green' }, opt.me === ta ? (ta + 1) % 8 : opt.me, ta, !a.bat); },
  refuse() { const p = this.asked(); if (p) { this.nope = p.presence.ask.code; this.put({ no: this.nope }); } this.shown = null; showOnline(); },
  // ---- the match
  async begin(peer, c, mine, theirs, bat) {
    this.state = 'match'; this.opp = peer; this.out = []; this.n = this.seen = 0; this.box = []; this.gone = 0; this.bye = false; const p = this.others().find(p => p.peer === peer); this.name = (p && nick(p.presence.nick)) || TEAMS[theirs].n; const tk = this.tk = {};
    let ch = null; try { ch = await this.room.join(c.code); } catch (e) { } if (this.tk !== tk) { if (ch) ch.leave().catch(() => { }); return; }
    this.ch = ch || this.room; this.own = !!ch; const hear = () => this.hear(); this.off = this.ch.onPeers(hear); this.put({ busy: true, ask: null }); this.push(); this.hear();
    startMatch({ me: mine, opp: theirs, overs: c.overs, diff: 1, time: c.time, pitch: c.pitch, meBats: bat, mode: 'net', net: true }); banner(bat ? 'You bat first' : 'You bowl first', `Against ${this.name}`, TEAMS[mine].c);
  },
  send(k, d = {}) { if (this.state !== 'match') return; this.out.push({ i: ++this.n, k, d }); this.push(); },
  push() { if (this.ch) this.ch.presence({ x: { to: this.opp, o: this.out.slice(0, 8), a: this.seen } }).catch(() => { }); },
  hear() {
    if (this.state !== 'match' || !this.ch) return; const p = this.ch.peers().find(p => p.peer === this.opp); if (!p) return; const x = p.presence.x; if (!x || x.to !== this.me() || !Array.isArray(x.o)) return;
    let ch = false; const a = num(x.a, 0, this.n), l = this.out.length; this.out = this.out.filter(m => m.i > a); if (l !== this.out.length && this.out.length) ch = true;
    for (const m of x.o) if (m && m.i === this.seen + 1 && typeof m.k === 'string') { this.seen = m.i; this.box.push({ k: m.k, d: m.d && typeof m.d === 'object' ? m.d : {} }); ch = true; }
    if (ch) this.push();
  },
  leave() {
    if (this.state !== 'match') return; this.state = 'idle'; this.tk = null; if (this.off) this.off(); this.off = null; this.put({ busy: false, v: null, yes: null }); const ch = this.ch, own = this.own; this.ch = null; // stay a moment so the goodbye gets out
    if (ch) setTimeout(() => { if (own) ch.leave().catch(() => { }); else if (!this.ch) this.put({ x: null }); }, 1500); this.box = [];
  },
  // take messages in order, each once the game has reached the right moment
  pump(dt) {
    if (this.state !== 'match') return;
    const here = this.ch && this.ch.peers().some(p => p.peer === this.opp); const g0 = this.gone; this.gone = here || M.stage === 'end' ? 0 : this.gone + dt; if (g0 <= 3 && this.gone > 3) note(`Connection lost. Waiting for ${this.name} to come back.`); if (this.gone > (this.link ? 30 : 12) || this.bye) return this.lost();
    while (this.box.length && this.take(this.box[0])) this.box.shift();
  },
  take({ k, d }) {
    const ph = g.phase, bat = userBats();
    if (k === 'bye') { this.bye = M.stage !== 'end'; return true; }
    if (k === 'bw' || k === 'start') { if (ph === 'replay') { endReplay(); return false; } if (M.stage === 'break' && ph === 'idle') { ACT.inn2(); return false; } }
    if (k === 'bw') { if (!(bat && ph === 'idle' && M.needBowler)) return false; setBowler(Math.floor(num(d.i, 5, 10, 5))); setupBall(); return true; }
    if (k === 'start') { if (!(bat && ph === 'ready')) return false; g.field = Math.floor(num(d.f, 0, 2)); g.netF = goodField(d.p); positionAll(); startRun(); return true; }
    if (k === 'bowl') { if (ph !== 'runup') return false; const ks = kindsFor(); g.plan = { kind: ks.includes(d.kind) ? d.kind : ks[0], x: num(d.x, -1.6, 1.8), z: num(d.z, .5, 8.7, 4), q: num(d.q, 0, 1), r: num(d.r, 0, 1), nb: d.nb === true, hot: d.hot === true }; return true; }
    if (k === 'hit') { if (ph !== 'delivery') return false; g.hit = d; return true; }
    if (k === 'run') { if (ph === 'play') { if (d.dir === -1) { if (g.run.on) g.run.dir = -1; g.run.want = 0; } else if (g.run.on && g.run.dir < 0) g.run.dir = 1; else g.run.want++; } return ph !== 'delivery'; }
    if (k === 'fin') { if (ph !== 'delivery' && ph !== 'play') return false; const f = this.result(d); if (f) { g.fin = f; g.finT = 0; } return true; }
    return true;
  },
  result(d) { // rebuild the outcome from plain checked values
    const s = d.res || {}, r = { runs: Math.floor(num(s.runs, 0, 6)), ran: Math.floor(num(s.ran, 0, 4)) }; if (s.boundary === 4 || s.boundary === 6) r.boundary = r.runs = s.boundary; if (s.wide === true) r.wide = true; if (s.noball === true) r.noball = true;
    if (s.out && ['bowled', 'caught', 'lbw', 'run out'].includes(s.out.how)) { r.out = { how: s.out.how, by: nameF(g.F[Math.floor(num(d.by, 0, 10))]) }; if (r.out.how === 'run out') r.out.end = s.out.end === -1 ? -1 : 1; }
    return { res: r, cross: d.cross === true, fs: d.fs === 1 ? 1 : d.fs === 0 ? 0 : -1 };
  },
  lost() {
    const nm = this.name; this.leave(); M.net = false; g.waitOpp = false;
    sheet(`<h2><span id="who"></span> left the match</h2><p style="margin:0">You can finish it against the computer.</p><div class="cta"><button class="p" data-do="solo">Play on</button><button data-do="menu">Main menu</button></div>`); $('who').textContent = nm;
  }
};
const nick = s => typeof s === 'string' ? s.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 14) : '';
const remote = () => !!(M && M.net && !userBats());      // this page is only watching the batter's page
function note(t) { const b = $('toast'); b.textContent = t; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }

// the batter's page tells the bowler's page what came off the bat
function sendHit() {
  if (!M.net || !userBats()) return; const S = g.swing, D = g.D, H = g.H, c = g.cp, d = { c: [c.x, c.y, c.z] };
  if (S) d.sw = { a: S.a, type: S.type, shot: S.shot, tier: S.tier, sp: S.sp, mega: S.mega, err: S.err };
  if (H) { const p = H.plan; d.h = { v: H.v0, edge: H.edge, q: H.q, hold: H.hold, dive: !!H.dive, p: p && { f: g.F.indexOf(p.f), i: p.i, sl: p.slack, air: p.air, c: !!p.catch, dr: !!p.drop } }; } else { d.lbw = !!D.lbw; d.bowled = !!D.bowled; }
  Net.send('hit', d);
}
function hitSwing() { // start the batter's swing here too
  const s = g.hit.sw; if (!s || g.swing) return; const I = Match.cur(M);
  g.swing = { a: num(s.a, -200, 200), type: ['ground', 'loft', 'block'].includes(s.type) ? s.type : 'ground', shot: Object.hasOwn(SWINGS, s.shot) ? s.shot : 'drive', tier: s.tier === 'miss' ? 'miss' : 'good', sp: Object.hasOwn(SHOTS, s.sp || '') ? s.sp : null, mega: s.mega === true, err: num(s.err, -1, 1), win: 1, pl: Match.team(M, I.side).players[I.s], t: 0, dur: .13 };
}
function netContact() {
  const d = g.hit, D = g.D, h = d.h; D.done = true; if (Array.isArray(d.c)) g.cp = new V3(num(d.c[0], -3, 3), num(d.c[1], 0, 3), num(d.c[2], 8, 10, ZC));
  if (!h || !Array.isArray(h.v)) { D.lbw = d.lbw === true; D.bowled = d.bowled === true; if (g.swing) speakLater('miss'); return; }
  const H = flight(g.cp.clone(), new V3(num(h.v[0], -60, 60), num(h.v[1], -60, 60), num(h.v[2], -60, 60))), p = h.p; H.edge = h.edge === true; H.q = num(h.q, 0, 1); H.type = g.swing ? g.swing.type : 'ground'; if (H.edge) speakLater('edge');
  H.plan = p && typeof p === 'object' ? { f: g.F[Math.floor(num(p.f, 0, 10))], i: Math.floor(num(p.i, 6, 719, 60)), slack: num(p.sl, 0, 9), air: p.air === true, catch: p.c === true, drop: p.dr === true, spd: 6.2, d: 0 } : null;
  H.tc = H.plan ? H.plan.i / 60 : 1e9; H.hold = num(h.hold, .3, 2, .65); H.dive = h.dive === true; H.noise = .1; H.chasers = []; Snd.bat(H.edge ? .1 : H.q); goPlay(H);
}

/* ---------- online screens ---------- */
function showOnline() {
  if (g.phase !== 'menu') return; const N = Net, a = N.state === 'open' && N.asked();
  if (N.state === 'asking') return sheet(`<div id="online"></div><h2>Waiting for an answer…</h2><p style="margin:0">They need to tap Accept on their screen.</p><div class="cta"><button data-do="unask">Cancel</button></div>`);
  if (a) { sheet(`<div id="online"></div><h2><span id="who"></span> wants to play!</h2><p style="margin:0" id="what"></p><div class="cta"><button class="p" data-do="accept">Accept</button><button data-do="refuse">Not now</button></div>`); $('who').textContent = nick(a.presence.nick) || 'Someone'; const o = a.presence.ask.overs; $('what').textContent = `${[1, 2, 5, 10].includes(o) ? o : 2} over${o === 1 ? '' : 's'} each. A coin toss decides who bats first.`; return; }
  const v = $('nick') ? $('nick').value : opt.nick || '';
  sheet(`<div id="online"></div><h2>Play online</h2><p style="margin:0 0 10px" id="ost">Connecting…</p><label for="nick" style="display:block;font-size:16px">Your nickname</label><input id="nick" maxlength="14" autocomplete="off" placeholder="Player"><h3>Overs each</h3>${pick('overs', [[1, '1'], [2, '2'], [5, '5'], [10, '10']], opt.overs)}<h3>Players here now</h3><div class="lst" id="plist"></div><div class="cta">${N.link || !window.claude ? '<button class="p" data-do="invite">Send invite link</button>' : ''}<button data-do="menu">Main menu</button></div>`);
  $('nick').value = v; $('nick').addEventListener('input', e => { opt.nick = nick(e.target.value); store.set('opt', opt); if (N.room && N.state === 'open') N.put({ nick: opt.nick }); }); lobbyList();
}
function lobbyList() {
  const L = $('plist'), S = $('ost'); if (!L) return; if (!Net.room) { if (Net.state === 'none') { S.textContent = 'Online play is not available here. Both phones need to be signed in to Claude. Use the same account on both, or ask the owner of this game to invite you by email from its Share button.'; L.textContent = 'You can still pick Share one phone from the main menu.'; } return; }
  if (!Net.room.connected()) { S.textContent = 'Connecting…'; } else if (Net.link) S.textContent = Net.others().length ? 'Tap their name to start.' : 'Send your friend the invite link. No account needed. Keep this page open.'; else S.textContent = 'Now open this game on the other phone and tap Play online there too.';
  L.textContent = ''; const ps = Net.others(); if (!ps.length) { L.textContent = 'Nobody else yet. They appear here as soon as they join.'; return; }
  for (const p of ps.slice(0, 20)) { const b = document.createElement('button'), n = document.createElement('span'), s = document.createElement('small'); b.dataset.peer = p.peer; n.textContent = nick(p.presence.nick) || 'Player'; s.textContent = p.presence.busy ? 'In a match' : `${TEAMS[Math.floor(num(p.presence.team, 0, 7))].n}. Tap to play`; b.disabled = !!p.presence.busy; b.append(n, s); L.append(b); }
}
async function goOnline() { Net.state = 'joining'; Net.shown = null; showOnline(); const ok = await Net.open(); if (!$('online') || g.phase !== 'menu') return; if (ok) Net.enter(); else Net.state = 'none'; showOnline(); setTimeout(() => { if ($('ost') && Net.link && !Net.room.connected()) $('ost').textContent = 'Still trying to connect. Check your internet, or try again in a few minutes.'; }, 12000); }
