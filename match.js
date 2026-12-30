// Match: teams, scoring rules, commentary. No drawing in here.
'use strict';
const TEAMS = [
  { n: 'Harbour Hawks', s: 'HAW', c: '#0b8f8a', t: '#083f46', p: 'Ellery,Vasant,Okafor,Brindle,Sathe,Marlow,Tennant,Kulasek,Dhar,Penrose,Zubair' },
  { n: 'Crimson Cobras', s: 'COB', c: '#c8182c', t: '#4d0712', p: 'Kadri,Winslow,Bhosle,Farrow,Anjum,Tolley,Rathod,Quill,Nayar,Osei,Garrick' },
  { n: 'Monsoon Kings', s: 'KNG', c: '#6b2bb8', t: '#f0b429', p: 'Iyengar,Lathom,Desai,Mbeki,Corran,Sodhani,Vane,Purohit,Hale,Wickrama,Jadav' },
  { n: 'Desert Falcons', s: 'FAL', c: '#ef7d1a', t: '#3b1d08', p: 'Haddad,Rourke,Siddiq,Alder,Menon,Thorne,Bakshi,Lowry,Qasim,Fenner,Udal' },
  { n: 'Island Sharks', s: 'SHK', c: '#1c62c9', t: '#0a2350', p: 'Baptist,Sewell,Charran,Moana,Gittens,Ferrand,Persad,Tui,Drake,Lashley,Coote' },
  { n: 'Highland Stags', s: 'STG', c: '#23803a', t: '#0c3216', p: 'Munro,Kerr,Chauhan,Baird,Sinclair,Dogra,Rennie,Pathak,Lorne,Struan,Gill' },
  { n: 'Thunder Rhinos', s: 'RHI', c: '#4b5560', t: '#ffc928', p: 'Dlamini,Vos,Harrier,Nkosi,Steyl,Botha-Lee,Reddick,Mokoena,Prinz,Gatsby,Swale' },
  { n: 'Coral Comets', s: 'COM', c: '#e0457f', t: '#5b1236', p: 'Fonseka,Avery,Ranade,Silvera,Bligh,Kapadia,Wren,Mendis,Tamsin,Oduya,Ives' }
];
TEAMS.forEach((t, ti) => {
  const nm = t.p.split(','), ini = 'ARJKTDSMNVLPCE';
  t.players = nm.map((n, i) => ({ n: ini[(ti * 5 + i * 3) % 14] + ' ' + n, bat: [.92, .9, 1, .95, .88, .82, .7, .58, .5, .42, .38][i], pow: [.8, .75, .7, .95, .9, 1, .85, .6, .55, .5, .5][i], skin: (ti * 3 + i * 2 + (i >> 1)) % 5,
    bowl: i < 5 ? null : ['medium', 'off spin', 'fast', 'leg spin', 'fast', 'fast'][i - 5] }));
});
const isSpin = k => /spin/.test(k);

const Match = {
  create(o) { // o: me, opp, overs, diff, time, cup, meBats
    const m = { ...o, i: 0, inns: [], done: false };
    m.inns.push(this.newInnings(o.meBats ? 0 : 1, m)); return m;
  },
  team(m, side) { return TEAMS[side === 0 ? m.me : m.opp]; },
  newInnings(side, m = {}) { return { side, r: 0, w: m.w0 || 0, b: 0, ex: 0, s: 0, n: 1, next: 2, bw: -1, lastBw: -1, free: false, over: [], hist: [], bat: Array.from({ length: 11 }, () => ({ r: 0, b: 0, f: 0, x: 0, how: '' })), bowl: Array.from({ length: 11 }, () => ({ b: 0, r: 0, w: 0 })) }; },
  // balls: exact ball limit (challenges, super over); w0: wickets already down at the start
  lim: m => m.balls || m.overs * 6,
  cur(m) { return m.inns[m.i]; },
  target(m) { return m.i ? m.inns[0].r + 1 : 0; },
  ov: b => Math.floor(b / 6) + '.' + b % 6,
  canBowl(m) {
    const I = this.cur(m), cap = Math.max(1, Math.ceil(m.overs / 5)), T = this.team(m, 1 - I.side); let a = [];
    for (let i = 5; i < 11; i++) if (i !== I.lastBw && I.bowl[i].b < cap * 6) a.push(i);
    if (!a.length) for (let i = 5; i < 11; i++) if (i !== I.lastBw) a.push(i);
    return a.map(i => ({ i, ...T.players[i], f: I.bowl[i] }));
  },
  // res: runs off the bat, wide, noball, boundary, out:{how, end}, ran (completed runs)
  apply(m, res) {
    const I = this.cur(m), S = I.bat[I.s], B = I.bowl[I.bw], bowlT = this.team(m, 1 - I.side), ex = res.wide || res.noball ? 1 : 0;
    const runs = res.runs || 0; I.r += runs + ex; I.ex += ex; B.r += runs + ex; S.r += runs;
    if (!res.wide) S.b++; if (res.boundary === 4) S.f++; if (res.boundary === 6) S.x++;
    const legal = !ex; if (legal) { I.b++; B.b++; }
    if ((res.ran || 0) % 2) [I.s, I.n] = [I.n, I.s];
    const ev = { legal, total: runs + ex };
    if (res.out) {
      I.w++; const bn = bowlT.players[I.bw].n, o = res.out;
      let idx = I.s; if (o.how === 'run out') { idx = o.end > 0 ? I.s : I.n; } else B.w++;
      I.bat[idx].how = o.how === 'caught' ? `c ${o.by} b ${bn}` : o.how === 'run out' ? `run out (${o.by})` : o.how === 'lbw' ? `lbw b ${bn}` : `b ${bn}`;
      ev.outIdx = idx; I.bat[idx].out = true;
      if (m.mode === 'nets') { I.w = 0; I.bat[idx].out = false; } else if (I.w < 10) { const nx = I.next++; if (idx === I.s) I.s = nx; else I.n = nx; }
    }
    I.over.push(res.out ? 'W' : res.wide ? 'wd' : res.noball ? (runs ? 'nb' + runs : 'nb') : String(runs));
    I.free = !!(res.noball || (I.free && res.wide));
    const tgt = this.target(m);
    ev.innDone = I.w >= 10 || I.b >= this.lim(m) || (tgt && I.r >= tgt);
    if (legal && I.b % 6 === 0) { ev.overDone = true; I.hist.push({ r: I.over.reduce((a, x) => a + (x === 'W' ? 0 : /wd|nb/.test(x) ? 1 + (+x.slice(2) || 0) : +x), 0), w: I.over.filter(x => x === 'W').length }); [I.s, I.n] = [I.n, I.s]; I.lastBw = I.bw; }
    return ev;
  },
  result(m) {
    const [a, b] = m.inns, A = this.team(m, a.side), B = this.team(m, b.side);
    if (b.r > a.r) return { side: b.side, txt: `${B.n} win by ${10 - b.w} wicket${10 - b.w === 1 ? '' : 's'}` };
    if (b.r < a.r) return { side: a.side, txt: `${A.n} win by ${a.r - b.r} run${a.r - b.r === 1 ? '' : 's'}` };
    return { side: -1, txt: 'Match tied' };
  },
  best(m) {
    let top = null; m.inns.forEach(I => { I.bat.forEach((p, i) => add(I.side, i, p.r + p.x * 2 + p.f, p.b ? `${p.r} (${p.b})` : '')); I.bowl.forEach((p, i) => add(1 - I.side, i, p.w * 20, p.b ? `${p.w}/${p.r}` : '')); });
    function add(s, i, v, t) { if (!top || v > top.v) top = { s, i, v, t }; }
    return { ...top, n: this.team(m, top.s).players[top.i].n };
  }
};

// Chase challenges: runs needed, balls, wickets left, difficulty
const CHASES = [[6, 6, 5, 0], [10, 6, 5, 0], [14, 9, 4, 0], [12, 6, 3, 0], [18, 12, 4, 1], [15, 6, 3, 1], [24, 12, 3, 1], [18, 6, 2, 1], [30, 15, 3, 2], [20, 6, 2, 2], [36, 15, 2, 2], [30, 6, 1, 2]];
const TROPHIES = [
  ['win', 'First win', 'Win a match', r => r.wins >= 1], ['fifty', 'Half-century', 'Score 50 with one batter', r => r.top >= 50], ['six10', 'Big hitter', 'Hit 10 sixes in total', r => r.six >= 10], ['six50', 'Roof raiser', 'Hit 50 sixes in total', r => r.six >= 50],
  ['three', 'Hat-trick of sixes', 'Hit three sixes in a row', r => r.row6 >= 3], ['wk10', 'Stump hunter', 'Take 10 wickets in total', r => r.wk >= 10], ['wk50', 'Demon bowler', 'Take 50 wickets in total', r => r.wk >= 50], ['hat', 'Hat-trick', 'Take three wickets in a row', r => r.rowW >= 3],
  ['hard', 'Giant killer', 'Win a match on Hard', r => r.hard >= 1], ['cup', 'Champions', 'Win the cup', r => r.cups >= 1], ['chase', 'Ice cool', 'Win 6 chase challenges', r => r.chases >= 6], ['super', 'Super star', 'Win a super over', r => r.supers >= 1]];
