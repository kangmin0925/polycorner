'use strict';
const test = require('node:test'), assert = require('node:assert');
const WebSocket = require('ws');
const E = require('../src/engine.js');
const { Lobby, view, readMove, cleanName } = require('./match.js');
const { serve, settings, permitted } = require('./server.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function client(lobby) {
  const c = { log: [], link: null };
  c.link = lobby.connect((m) => { const x = JSON.parse(JSON.stringify(m)); c.log.push(x); if (x.t === 'state') c.state = x; if (x.t === 'you') c.token = x.token; });
  c.say = (m) => c.link.receive(m);
  c.last = (t) => c.log.filter((m) => m.t === t).at(-1);
  // Plays a legal move chosen from the player's own view, exactly as the page does.
  c.play = () => { const g = c.state.g, s = E.chooseMove(g, 'normal'); c.say({ t: 'move', n: g.moves, shape: s.shape, o: s.o, r: s.r, c: s.c }); return s; };
  return c;
}
function pair(options) {
  const lobby = new Lobby(options), a = client(lobby), b = client(lobby);
  a.say({ t: 'create', name: 'A' });
  b.say({ t: 'join', code: a.last('waiting').code.toLowerCase(), name: 'B' });
  const room = [...lobby.rooms.values()][0];
  return { lobby, a, b, room, turn: () => (a.state.g.turn === 0 ? a : b), rest: () => (a.state.g.turn === 0 ? b : a), stop: () => { a.say({ t: 'leave' }); b.say({ t: 'leave' }); } };
}

test('turning a move for seat 1 lands on the mirrored cells, for every piece', () => {
  for (let shape = 0; shape < E.SHAPES.length; shape++) for (let o = 0; o < 8; o++) {
    const seen = E.cellsAt(shape, o, 2, 3), m = readMove({ shape, o, r: 2, c: 3 }, 1);
    assert.deepEqual([...E.cellsAt(m.shape, m.o, m.r, m.c)].sort((x, y) => x - y), seen.map((i) => 224 - i).sort((x, y) => x - y));
  }
});

test('50 full games: both views agree with the real board to the end', () => {
  for (let k = 0; k < 50; k++) {
    const m = pair();
    for (let i = 0; !m.a.state.g.over; i++) {
      assert.ok(i < 100);
      assert.notEqual(m.a.state.g.turn, m.b.state.g.turn);
      const p = m.turn(), n = p.state.g.moves, chosen = p.play();
      assert.equal(p.state.g.moves, n + 1);
      assert.equal(p.state.g.last.p, 0);
      assert.deepEqual([...p.state.g.last.cells].sort(), [...chosen.cells].sort());
    }
    const [x, y] = [m.a.state, m.b.state];
    assert.deepEqual(x.g.cells, [...y.g.cells].reverse());
    assert.deepEqual(view(m.room.g, 0).board, x.g.board);
    const d = E.score(x.g, 0) - E.score(x.g, 1);
    assert.equal(x.result.winner, d > 0 ? 0 : d < 0 ? 1 : -1);
    assert.equal(y.result.winner, d > 0 ? 1 : d < 0 ? 0 : -1);
    m.stop();
    assert.equal(m.lobby.rooms.size + m.lobby.players.size, 0);
  }
});

test('cheating and broken moves change nothing', () => {
  const m = pair(), p = m.turn(), q = m.rest(), before = JSON.stringify(m.room.g);
  const good = E.chooseMove(p.state.g, 'normal'), base = { t: 'move', n: 0, shape: good.shape, o: good.o, r: good.r, c: good.c };
  q.say(base); // not their turn
  const held = p.state.g.hands[0], missing = E.SHAPES.findIndex((_, i) => !held.includes(i));
  for (const x of [{ n: 5 }, { shape: missing }, { shape: -1 }, { shape: 'constructor' }, { shape: 99 }, { o: 8 }, { o: 1.5 }, { r: -1 }, { r: 1e9 }, { c: null }, { r: 0, c: 0 }]) p.say({ ...base, ...x });
  for (const x of [null, 5, 'x', [], {}, { t: 'move' }, { t: 'again' }, { t: 'join', code: {} }].slice(0, 7)) p.say(x);
  assert.equal(JSON.stringify(m.room.g), before);
  assert.deepEqual(p.state.g.hands[1], []);
  m.stop();
});

test('quick match pairs two strangers and hides typed names', () => {
  const lobby = new Lobby(), a = client(lobby), b = client(lobby), c = client(lobby);
  a.say({ t: 'quick', name: 'secret' }); a.say({ t: 'quick' }); // pressing twice must not pair with oneself
  assert.equal(a.state, undefined);
  b.say({ t: 'quick' }); c.say({ t: 'quick' });
  assert.ok(a.state && b.state); assert.equal(b.state.foe, null); assert.equal(c.state, undefined);
  c.link.close();
  assert.equal(lobby.waiting, null);
  for (const x of [a, b]) x.say({ t: 'leave' });
  assert.equal(lobby.rooms.size + lobby.players.size, 0);
});

test('quick match during a bot game: asked first, and nobody gets stuck', async () => {
  const lobby = new Lobby({ ask: 0.08 }), a = client(lobby), b = client(lobby), c = client(lobby);
  const idle = () => { for (const x of [a, b, c]) x.say({ t: 'leave' }); assert.equal(lobby.rooms.size + lobby.players.size, 0); assert.equal(lobby.waiting, null); for (const x of [a, b, c]) { x.log = []; x.state = undefined; } };
  const meet = () => { a.say({ t: 'quick' }); a.say({ t: 'busy' }); b.say({ t: 'quick' }); assert.ok(a.last('found')); assert.ok(b.last('asking')); assert.equal(a.state, undefined); assert.equal(b.state, undefined); };
  b.say({ t: 'ready' }); meet(); b.say({ t: 'ready' }); assert.equal(b.state, undefined); // only the one who was asked can agree
  a.say({ t: 'ready' }); assert.ok(a.state && b.state); a.say({ t: 'ready' }); assert.equal(lobby.rooms.size, 1);
  await wait(120); assert.equal(a.last('missed'), undefined); idle();
  meet(); a.say({ t: 'leave' }); assert.ok(b.last('waiting')); c.say({ t: 'quick' }); assert.ok(b.state && c.state); idle(); // declined
  meet(); await wait(120); assert.ok(a.last('missed')); assert.ok(b.last('waiting')); assert.equal(lobby.waiting.token, b.token); idle(); // no answer
  meet(); b.link.close(); assert.equal(a.log.filter((x) => x.t === 'waiting').length, 2); // the newcomer left: still looking, still in the bot game
  c.say({ t: 'quick' }); assert.equal(a.log.filter((x) => x.t === 'found').length, 2); a.say({ t: 'ready' }); assert.ok(a.state && c.state); idle();
  meet(); c.say({ t: 'quick' }); c.say({ t: 'busy' }); a.say({ t: 'leave' }); // both sides of a pair may be asked, or only one
  assert.ok(c.last('found')); assert.ok(b.log.filter((x) => x.t === 'asking').length === 2); c.say({ t: 'ready' }); assert.ok(b.state && c.state); idle();
});

test('invites: unknown code, full room, names, owner away while sharing', () => {
  const m = pair(), c = client(m.lobby);
  assert.equal(m.a.state.foe, 'B');
  c.say({ t: 'join', code: 'ZZZZZ' }); assert.equal(c.last('error').why, 'noroom');
  c.say({ t: 'join', code: m.room.code }); assert.equal(c.last('error').why, 'full');
  m.stop();
  const lobby = new Lobby(), a = client(lobby), b = client(lobby), back = client(lobby);
  a.say({ t: 'create' }); a.link.close();
  b.say({ t: 'join', code: a.last('waiting').code });
  assert.equal(b.state.here, false);
  back.say({ t: 'resume', token: a.token });
  assert.equal(back.state.game, b.state.game); assert.equal(b.last('foe').here, true);
  back.say({ t: 'leave' }); b.say({ t: 'leave' });
  assert.equal(cleanName('  a\u202e\u0000b<i>  '), 'a b<i>'); assert.equal([...cleanName('가'.repeat(50))].length, 20); assert.equal(cleanName({}), null);
});

test('the leader may stop early, but only once the opponent is out of moves', () => {
  let stopped = 0;
  for (let k = 0; k < 60 && stopped < 5; k++) {
    const m = pair();
    while (!m.a.state.g.over) {
      const p = m.turn(), q = m.rest(), can = p.state.g.done[1] && E.score(p.state.g, 0) > E.score(p.state.g, 1), n = p.state.g.moves;
      q.say({ t: 'finish', n }); // never the waiting player
      p.say({ t: 'finish', n: n + 1 }); // nor from an old board
      assert.equal(m.room.g.over, false);
      p.say({ t: 'finish', n });
      assert.equal(m.room.g.over, can);
      if (!can) { p.play(); continue; }
      stopped++;
      assert.deepEqual(p.state.result, { winner: 0, why: 'score' }); assert.deepEqual(q.state.result, { winner: 1, why: 'score' });
      assert.equal(p.state.g.moves, n);
      p.say({ t: 'finish', n }); // once more changes nothing
      p.say({ t: 'again' }); q.say({ t: 'again' });
      assert.equal(m.room.g.moves, 0);
      break;
    }
    m.stop();
  }
  assert.equal(stopped, 5);
});

test('leaving gives the win, both must agree to a rematch, and the opener alternates', () => {
  const m = pair(), first = m.room.g.first;
  m.room.g.over = true; m.a.say({ t: 'again' });
  assert.ok(m.b.last('again')); assert.equal(m.room.id, m.a.state.game);
  m.b.say({ t: 'again' });
  assert.equal(m.room.g.first, 1 - first); assert.equal(m.room.g.moves, 0);
  m.a.say({ t: 'leave' });
  assert.deepEqual(m.b.state.result, { winner: 0, why: 'left' }); assert.ok(m.b.last('gone'));
  m.b.say({ t: 'again' }); assert.equal(m.b.state.g.over, true);
  m.b.say({ t: 'leave' }); assert.equal(m.lobby.rooms.size, 0);
});

test('time: one missed turn is played automatically, two in a row lose', async () => {
  const m = pair({ first: 0.08, turn: 0.08, bank: 0.05, lag: 0 }), slow = m.turn(), fast = m.rest();
  await wait(200); // the slow player misses the first move
  assert.equal(slow.state.g.started[0], true);
  assert.equal(slow.log.filter((x) => x.t === 'state')[1].auto, true);
  if (!slow.state.g.over && fast.state.g.turn === 0) fast.play();
  await wait(700);
  assert.equal(m.a.state.g.over, true); assert.equal(m.a.state.result.why, 'time');
  m.stop();
});

test('connection: coming back keeps the seat, staying away loses it', async () => {
  const m = pair({ back: 0.15 }), again = client(m.lobby);
  m.turn().play();
  const moves = m.b.state.g.moves;
  m.a.link.close(); assert.equal(m.b.last('foe').here, false);
  await wait(60);
  again.say({ t: 'resume', token: m.a.token });
  assert.equal(again.state.g.moves, moves); assert.ok(again.state.time >= 0.05 && again.state.time < 5); // play time goes on assert.equal(m.b.last('foe').here, true);
  await wait(150); assert.equal(m.b.state.g.over, false); // the old countdown was cancelled
  again.link.close(); await wait(220);
  assert.deepEqual(m.b.state.result, { winner: 0, why: 'left' });
  again.say({ t: 'resume', token: m.a.token });
  m.b.say({ t: 'leave' });
  assert.equal(m.lobby.rooms.size + m.lobby.players.size, 0);
  const late = client(m.lobby); late.say({ t: 'resume', token: m.a.token }); assert.equal(late.last('error').why, 'expired');
});

test('over real sockets: page, origin check, a match, junk input', async () => {
  const s = await serve({ port: 0, origins: ['https://ok.example'] }), url = `ws://127.0.0.1:${s.port}/play`;
  try {
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/health`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/../package.json`)).status, 404);
    const open = (origin) => new Promise((ok) => { const w = new WebSocket(url, { origin }); w.got = []; w.on('message', (d) => w.got.push(JSON.parse(d))); w.on('open', () => ok(w)); w.on('error', () => ok(null)); });
    assert.equal(await open('https://evil.example'), null);
    const a = await open('https://ok.example'), b = await open(`http://127.0.0.1:${s.port}`), junk = await open();
    a.send('{"t":"quick"}'); await wait(50); b.send('{"t":"quick"}'); await wait(80);
    assert.ok(a.got.some((m) => m.t === 'state') && b.got.some((m) => m.t === 'state'));
    junk.send('not json'); await wait(50); assert.ok(junk.readyState >= 2);
    const flood = await open(); for (let i = 0; i < 100; i++) flood.send('{}'); await wait(100); assert.ok(flood.readyState >= 2);
  } finally { s.close(); }
});

test('hosting settings: private by default, open on Railway, only listed pages may connect', () => {
  assert.deepEqual(settings({}), { port: undefined, host: undefined, origins: [] });
  assert.deepEqual(settings({ PORT: '9000' }).host, undefined);
  assert.deepEqual(settings({ PORT: '9000', RAILWAY_SERVICE_ID: 'x', ORIGINS: 'https://a.com, *.crazygames.com' }), { port: 9000, host: '0.0.0.0', origins: ['https://a.com', '*.crazygames.com'] });
  const ok = (o) => permitted(o, 'me.up.railway.app', ['https://a.com', '*.crazygames.com']);
  for (const o of [undefined, 'https://me.up.railway.app', 'https://a.com', 'https://x.game-files.crazygames.com']) assert.equal(ok(o), true, o);
  for (const o of ['null', 'https://evilcrazygames.com', 'https://crazygames.com.evil.com', 'http://x.crazygames.com', 'https://a.com.evil.com', 'https://other.up.railway.app']) assert.equal(ok(o), false, o);
});

test('an update tells players and lets the server stop', async () => {
  const s = await serve({ port: 0 }), w = new WebSocket(`ws://127.0.0.1:${s.port}/play`), got = [];
  w.on('message', (d) => got.push(JSON.parse(d)));
  await new Promise((r) => w.on('open', r));
  await s.retire();
  assert.deepEqual(got, [{ t: 'error', why: 'update' }]);
  await assert.rejects(fetch(`http://127.0.0.1:${s.port}/health`));
});
