// Serves game.html and runs the matches over WebSocket.
//   npm start                      http://localhost:8787, reachable from this computer only
//   On Railway it listens on every address by itself; elsewhere set HOST=0.0.0.0. PORT comes from the host.
//   ORIGINS=https://a.com,*.b.com  other pages that may connect, * for any https subdomain (default: only the page this server serves)
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { Lobby } = require('./match.js');

// What the environment asks for. Only a hosted server is reachable from outside by default.
function settings(env) {
  const hosted = Object.keys(env).some((k) => k.startsWith('RAILWAY_'));
  return {
    port: env.PORT ? +env.PORT : undefined,
    host: env.HOST || (hosted ? '0.0.0.0' : undefined),
    origins: (env.ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean),
  };
}
function permitted(origin, host, origins) {
  if (!origin) return true; // not a browser
  let url;
  try { url = new URL(origin); } catch { return false; }
  if (url.host === host) return true;
  return origins.some((x) => (x.startsWith('*.') ? url.protocol === 'https:' && url.hostname.endsWith(x.slice(1)) : x === origin));
}

function serve({ port = 8787, host = '127.0.0.1', origins = [], lobby = new Lobby() } = {}) {
  const page = path.join(__dirname, '..', 'game.html');
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/health') return res.end('ok');
    if (url !== '/' || req.method !== 'GET') { res.statusCode = 404; return res.end('Not found'); }
    fs.readFile(page, (err, data) => {
      if (err) { res.statusCode = 500; return res.end('game.html is missing. Run build.ps1 first.'); }
      res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-cache'); res.end(data);
    });
  });
  const allowed = ({ origin, req }) => permitted(origin, req.headers.host, origins);
  const wss = new WebSocketServer({ server, path: '/play', maxPayload: 2048, verifyClient: allowed });
  wss.on('connection', (ws) => {
    const link = lobby.connect((m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); });
    let budget = 30, at = Date.now();
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => link.close());
    ws.on('message', (data) => {
      const now = Date.now();
      budget = Math.min(30, budget + (now - at) / 200) - 1; at = now; // about 5 messages a second, bursts of 30
      if (budget < 0) return ws.close(1008);
      let m;
      try { m = JSON.parse(data); } catch { return ws.close(1007); }
      link.receive(m);
    });
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 10000);
  server.on('close', () => clearInterval(beat));
  // Matches live in memory, so an update ends them. Tell the players instead of leaving them reconnecting.
  const retire = () => new Promise((done) => {
    for (const ws of wss.clients) { ws.send(JSON.stringify({ t: 'error', why: 'update' })); ws.close(1012); }
    wss.close(); server.close(done);
    setTimeout(done, 2000).unref();
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, host, () => ok({ port: server.address().port, lobby, close: () => { wss.clients.forEach((w) => w.terminate()); wss.close(); server.close(); }, retire })); });
}

if (require.main === module) {
  serve(settings(process.env)).then((s) => {
    console.log(`listening on port ${s.port}`);
    process.once('SIGTERM', () => s.retire().then(() => process.exit(0)));
  }, (e) => { console.error(e.message); process.exit(1); });
}
module.exports = { serve, settings, permitted };
