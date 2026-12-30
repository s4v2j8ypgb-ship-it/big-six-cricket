// Online play by link, with no sign-in. Used on the game's own website; inside Claude, net.js uses Claude's room instead.
// Both phones hold the same random code (the part of the link after #). It never goes to the relay: the channel name is a
// hash of it and every message is encrypted with a key made from it, because the free relay is public.
'use strict';
const Link = {
  relay: window.RELAY || 'wss://broker.emqx.io:8084/mqtt', site: window.SITE || '',
  code() { const m = /^#play-([a-z0-9]{16})$/.exec(location.hash); return m && m[1]; },
  make() { const a = 'abcdefghijkmnpqrstuvwxyz23456789', c = [...crypto.getRandomValues(new Uint8Array(16))].map(b => a[b % 32]).join(''); try { history.replaceState(null, '', '#play-' + c); } catch (e) { location.hash = 'play-' + c; } return c; },
  url() { return (this.site || location.href.split('#')[0]) + '#play-' + this.code(); },
  async open() {
    if (!window.WebSocket || !window.crypto || !crypto.subtle) return null;
    const te = new TextEncoder(), td = new TextDecoder(), code = this.code() || this.make(), hash = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)));
    const topic = 'bigsix/' + [...(await hash('topic ' + code)).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join(''), key = await crypto.subtle.importKey('raw', await hash('key ' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const id = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''), peers = new Map(), cbs = [], cons = [];
    let mine = {}, ws = null, up = false, seq = 0, timer = 0, last = 0, wait = 800, heard = 0, inb = new Uint8Array(0);
    const fire = () => cbs.forEach(f => f()), state = v => { if (up !== v) { up = v; cons.forEach(f => f(v)); } };
    // ---- the few MQTT 3.1.1 packets this needs
    const str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
    const packet = (h, body) => { const l = []; let n = body.length; do { let d = n % 128; n = n >> 7; l.push(n ? d | 128 : d); } while (n); const o = new Uint8Array(1 + l.length + body.length); o[0] = h; o.set(l, 1); o.set(body, 1 + l.length); if (ws && ws.readyState === 1) ws.send(o); };
    const send = async () => {
      timer = 0; last = Date.now(); if (!up) return; const iv = crypto.getRandomValues(new Uint8Array(12)), s = ++seq, c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify({ id, s, p: mine })))), t = str(topic), o = new Uint8Array(t.length + 12 + c.length);
      o.set(t); o.set(iv, t.length); o.set(c, t.length + 12); packet(0x30, o);
    };
    const soon = () => { if (!timer) timer = setTimeout(send, Math.max(0, 70 - (Date.now() - last))); };
    const got = async b => {
      try {
        const m = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); if (!m || m.id === id || typeof m.id !== 'string' || !/^[0-9a-f]{16}$/.test(m.id) || typeof m.s !== 'number') return;
        const o = peers.get(m.id); if (o && m.s <= o.s) return; if (!o && peers.size > 7) return; if (m.gone) { if (peers.delete(m.id)) fire(); return; }
        peers.set(m.id, { s: m.s, t: Date.now(), p: m.p && typeof m.p === 'object' ? m.p : {} }); if (!o) soon(); fire();
      } catch (e) { }
    };
    const read = d => {
      heard = Date.now(); const j = new Uint8Array(inb.length + d.length); j.set(inb); j.set(d, inb.length); inb = j;
      for (; ;) {
        let n = 0, sh = 0, i = 1, b; if (inb.length < 2) return; do { if (i >= inb.length) return; b = inb[i++]; n += (b & 127) << sh; sh += 7; } while (b & 128); if (n > 20000) return ws.close(); if (inb.length < i + n) return;
        const type = inb[0] >> 4, body = inb.slice(i, i + n); inb = inb.slice(i + n);
        if (type === 2) { if (body[1] !== 0) return ws.close(); packet(0x82, [0, 1, ...str(topic), 0]); } else if (type === 9) { if (body[2] === 128) return ws.close(); wait = 800; state(true); send(); }
        else if (type === 3) got(body.slice(2 + (body[0] << 8 | body[1])));
      }
    };
    const dial = () => {
      inb = new Uint8Array(0); heard = Date.now(); let w; try { w = ws = new WebSocket(this.relay, 'mqtt'); } catch (e) { return; } w.binaryType = 'arraybuffer';
      w.onopen = () => packet(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str('b6' + id)]); w.onmessage = e => { if (w === ws) read(new Uint8Array(e.data)); };
      w.onclose = () => { if (w !== ws) return; ws = null; state(false); setTimeout(() => { if (!ws) dial(); }, wait); wait = Math.min(wait * 1.7, 8000); };
    };
    const beat = () => {
      const t = Date.now(); if (up && t - last > 2000) send(); if (up && t - heard > 12000) packet(0xc0, []); if (ws && t - heard > 25000) { const w = ws; ws = null; state(false); w.close(); dial(); }
      let ch = false; for (const [k, o] of peers) if (up && t - o.t > 9000) { peers.delete(k); ch = true; } if (ch) fire();
    };
    dial(); setInterval(beat, 1000);
    // coming back from Messages: reconnect at once instead of waiting for the old connection to time out
    document.addEventListener('visibilitychange', () => { if (document.hidden) return; for (const o of peers.values()) o.t = Date.now(); if (!ws || ws.readyState > 1 || Date.now() - heard > 5000) { const w = ws; ws = null; state(false); wait = 800; if (w) w.close(); dial(); } else soon(); });
    return {
      presence(p) { for (const k in p) if (p[k] === null) delete mine[k]; else mine[k] = p[k]; soon(); return Promise.resolve(); },
      peers: () => [{ peer: id, sameTab: true, kind: 'viewer', presence: mine }, ...[...peers].map(([k, o]) => ({ peer: k, sameTab: false, kind: 'viewer', presence: o.p }))],
      onPeers(f) { cbs.push(f); setTimeout(f, 0); return () => { const i = cbs.indexOf(f); if (i >= 0) cbs.splice(i, 1); }; },
      onConnection(f) { cons.push(f); return () => { }; }, connected: () => up, join: () => Promise.reject(new Error('one room per link'))
    };
  },
  async invite() {
    const url = this.url(); if (navigator.share) try { await navigator.share({ title: 'Big Six Cricket', text: 'Play me at cricket!', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); note('Link copied. Send it to your friend.'); } catch (e) { const s = $('ost'); if (s) s.textContent = 'Send your friend this link: ' + url; }
  }
};
