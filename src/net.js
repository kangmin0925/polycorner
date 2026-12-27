// The connection to server/server.js. Reconnects by itself while a match or an open invite is running.
window.Net = (function () {
  'use strict';
  const SERVER = ''; // set to wss://... when the page is hosted somewhere other than the game server
  const url = (SERVER || (location.protocol.startsWith('http') ? location.origin.replace(/^http/, 'ws') : 'ws://localhost:8787')) + '/play';
  const saved = { get: () => { try { return sessionStorage.getItem('cd.seat'); } catch { return null; } }, set: (v) => { try { if (v) sessionStorage.setItem('cd.seat', v); else sessionStorage.removeItem('cd.seat'); } catch { /* storage blocked */ } } };
  let ws = null, token = null, room = null, seated = false, tries = 0, timer, quiet = false;
  const api = { apart: !!SERVER, on() {}, begin, send, leave, restore, get room() { return room; }, savedRoom: () => (saved.get() || '').split(' ')[1] || null };

  function open(first) {
    clearTimeout(timer);
    let me;
    try { me = ws = new WebSocket(url); } catch { return api.on({ t: 'offline' }); }
    me.onopen = () => me.send(JSON.stringify(first));
    me.onmessage = (ev) => {
      if (ws !== me) return;
      const m = JSON.parse(ev.data);
      if (m.t === 'you') { token = m.token; return; }
      if (m.t === 'state' || (m.t === 'waiting' && m.code)) { if (m.code) room = m.code; seated = true; tries = 0; quiet = false; saved.set(room ? token + ' ' + room : token); }
      if (m.t === 'error') { seated = false; saved.set(null); if (quiet) { quiet = false; return api.on({ t: 'idle' }); } }
      api.on(m);
    };
    me.onclose = () => {
      if (ws !== me) return;
      ws = null;
      if (quiet) { quiet = false; return api.on({ t: 'idle' }); }
      if (!seated) return api.on({ t: 'offline' });
      if (++tries > 20) { seated = false; saved.set(null); return api.on({ t: 'offline' }); }
      api.on({ t: 'lost' });
      timer = setTimeout(() => open({ t: 'resume', token }), 1500);
    };
  }
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  function begin(m) { seated = false; room = m.code ? String(m.code).trim().toUpperCase() : null; if (ws && ws.readyState === 1) send(m); else open(m); } // quick, create or join
  function leave() {
    Site.left();
    clearTimeout(timer); send({ t: 'leave' });
    const old = ws; ws = null; seated = false; token = room = null; tries = 0; saved.set(null);
    if (old) old.close();
  }
  function restore() { [token, room = null] = (saved.get() || '').split(' '); if (token) { quiet = true; open({ t: 'resume', token }); } return !!token; } // after a page reload
  return api;
})();
