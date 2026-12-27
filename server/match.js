// Rooms, pairing, clocks and reconnects for two-player matches. Knows nothing about sockets:
// a connection is an object with send(message), and the caller feeds it messages.
'use strict';
const { randomUUID, randomInt } = require('crypto');
const E = require('../src/engine.js');

const N = E.N, LAST = N * N - 1;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const DEFAULTS = {
  turn: 20, first: 60, bank: 30, // seconds: per move, for the first piece, spare time per game
  lag: 0.5, // forgiven network delay
  back: 30, // time to come back after losing the connection
  share: 600, // how long an empty invite stays open while its owner is away sending the link
  ask: 15, // time to answer when an opponent turns up during a bot game
  rooms: 5000,
};

// Both players see themselves as seat 0, starting top left. Seat 1 gets the board turned by 180 degrees.
const turned = (list) => Array.from(list, (_, i) => list[LAST - i]);
function view(g, seat) {
  const own = (pair) => (seat ? [pair[1], pair[0]] : pair.slice());
  const board = seat ? turned(g.board).map((v) => (v ? 3 - v : 0)) : Array.from(g.board);
  return {
    board, piece: seat ? turned(g.piece) : Array.from(g.piece), bonus: seat ? turned(g.bonus) : Array.from(g.bonus),
    hands: [g.hands[seat], []], queues: [g.queues[seat].slice(0, 3), []], // the opponent's hand is never sent
    cells: own(g.cells), extra: own(g.extra), started: own(g.started), done: own(g.done),
    turn: seat ? 1 - g.turn : g.turn, over: g.over, moves: g.moves, swapped: g.swapped,
    last: g.last && { p: seat ? 1 - g.last.p : g.last.p, gained: g.last.gained, cells: seat ? g.last.cells.map((i) => LAST - i) : g.last.cells },
  };
}
function readMove(m, seat) {
  const { shape, o, r, c } = m;
  if (![shape, o, r, c].every(Number.isInteger) || !E.ORIENT[shape] || o < 0 || o > 7) return null;
  if (!seat) return { shape, o, r, c };
  const s = E.ORIENT[shape][o];
  return { shape, o: (o & 4) | ((o + 2) & 3), r: N - r - s.h, c: N - c - s.w };
}
function cleanName(x) {
  if (typeof x !== 'string') return null;
  return [...x.slice(0, 100).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, 20).join('') || null;
}

class Lobby {
  constructor(options = {}) {
    this.t = { ...DEFAULTS, ...options };
    this.rooms = new Map(); // code -> room
    this.players = new Map(); // token -> player
    this.waiting = null; // the one player looking for a quick match
    this.games = 0;
  }

  // Returns the handlers for one connection.
  connect(send) {
    const conn = { send, player: null };
    return { receive: (m) => this.receive(conn, m), close: () => { if (conn.player && conn.player.conn === conn) this.dropped(conn.player); } };
  }

  receive(conn, m) {
    if (!m || typeof m !== 'object') return;
    const p = conn.player;
    if (m.t === 'resume') return this.resume(conn, m.token);
    if (m.t === 'quick' || m.t === 'create' || m.t === 'join') return this.enter(conn, m);
    if (!p) return;
    if (m.t === 'leave') { this.leave(p); this.forget(p); conn.player = null; }
    if (m.t === 'busy' && this.waiting === p) p.busy = true; // playing a bot meanwhile: ask before pulling them out
    if (m.t === 'ready') this.ready(p);
    if (m.t === 'move') this.move(p, m);
    if (m.t === 'finish') this.finish(p, m);
    if (m.t === 'again') this.again(p);
  }

  enter(conn, m) {
    let p = conn.player;
    if (p) this.leave(p);
    else { p = conn.player = { token: randomUUID(), conn, room: null, seat: 0, timer: null }; this.players.set(p.token, p); }
    p.busy = false;
    p.name = m.t === 'quick' ? null : cleanName(m.name); // strangers never see typed names
    this.tell(p, { t: 'you', token: p.token });
    if (m.t === 'quick') return this.seek(p);
    if (m.t === 'create') {
      const room = this.open([p]);
      return this.tell(p, room ? { t: 'waiting', code: room.code } : { t: 'error', why: 'busy' });
    }
    const room = this.rooms.get(String(m.code || '').toUpperCase().trim());
    if (!room) return this.tell(p, { t: 'error', why: 'noroom' });
    if (room.g || room.seats.length > 1) return this.tell(p, { t: 'error', why: 'full' });
    this.sit(room, p);
    this.start(room);
  }

  // ---------- quick match ----------
  seek(p) {
    const other = this.waiting;
    if (!other) { this.waiting = p; return this.tell(p, { t: 'waiting' }); }
    this.waiting = null;
    const seats = [other, p], need = new Set(seats.filter((x) => x.busy));
    if (!need.size) return this.meet(seats);
    const offer = { seats, need, timer: setTimeout(() => this.lapse(offer), this.t.ask * 1000).unref() };
    for (const x of seats) { x.offer = offer; this.tell(x, { t: need.has(x) ? 'found' : 'asking', left: this.t.ask }); }
  }
  meet(seats) {
    const room = this.open(seats);
    if (room) this.start(room); else for (const x of seats) this.tell(x, { t: 'error', why: 'busy' });
  }
  ready(p) {
    const o = p.offer;
    if (!o || !o.need.delete(p)) return;
    if (o.need.size) return this.tell(p, { t: 'asking' });
    this.close(o);
    this.meet(o.seats);
  }
  close(o) { clearTimeout(o.timer); for (const x of o.seats) x.offer = null; }
  lapse(o) { // whoever did not answer stops looking, the other goes on
    this.close(o);
    for (const x of o.need) this.tell(x, { t: 'missed' });
    for (const x of o.seats) if (!o.need.has(x)) this.seek(x);
  }

  open(players) {
    if (this.rooms.size >= this.t.rooms) return null;
    let code;
    do code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room = { code, seats: [], g: null, first: randomInt(2), again: [false, false], result: null };
    this.rooms.set(code, room);
    for (const p of players) this.sit(room, p);
    return room;
  }
  sit(room, p) { p.room = room; p.seat = room.seats.length; room.seats.push(p); }

  start(room) {
    room.g = E.newGame({ first: room.first });
    room.first = 1 - room.first;
    Object.assign(room, { id: ++this.games, bank: [this.t.bank, this.t.bank], idle: [0, 0], again: [false, false], result: null, auto: false, began: Date.now(), took: null });
    this.arm(room);
    this.share(room);
    for (const p of room.seats) if (!p.conn) this.dropped(p); // the inviter may still be in their messenger
  }

  // ---------- clock ----------
  limit(room) { return room.g.started[room.g.turn] ? this.t.turn : this.t.first; }
  arm(room) {
    clearTimeout(room.timer);
    if (room.g.over) return;
    const s = room.g.turn;
    room.since = Date.now();
    room.timer = setTimeout(() => this.timeout(room), (this.limit(room) + room.bank[s] + this.t.lag) * 1000).unref();
  }
  timeout(room) {
    const s = room.g.turn;
    room.bank[s] = 0;
    if (++room.idle[s] >= 2) return this.end(room, 1 - s, 'time');
    E.play(room.g, E.chooseMove(room.g, 'normal'));
    room.auto = true;
    this.settle(room);
  }
  move(p, m) {
    const room = p.room, g = room && room.g;
    if (!g || g.over || g.turn !== p.seat || m.n !== g.moves) return this.tell(p, g ? this.state(room, p) : { t: 'error', why: 'noroom' });
    const used = (Date.now() - room.since) / 1000 - this.limit(room), move = readMove(m, p.seat);
    if (!move || !E.play(g, move)) return this.tell(p, this.state(room, p)); // refused: show what is really on the board
    room.bank[p.seat] = Math.max(0, room.bank[p.seat] - Math.max(0, used));
    room.idle[p.seat] = 0;
    room.auto = false;
    this.settle(room);
  }
  finish(p, m) { // the leader stops early once the opponent is out of moves
    const room = p.room, g = room && room.g;
    if (!g) return;
    if (m.n !== g.moves || !E.canStop(g, p.seat)) return this.tell(p, this.state(room, p));
    g.over = true;
    room.auto = false;
    this.settle(room);
  }
  settle(room) {
    if (room.g.over) {
      room.took = Date.now() - room.began;
      const d = E.score(room.g, 0) - E.score(room.g, 1);
      room.result = { winner: d > 0 ? 0 : d < 0 ? 1 : -1, why: 'score' };
    }
    this.arm(room);
    this.share(room);
  }
  end(room, winner, why) {
    clearTimeout(room.timer);
    room.g.over = true;
    room.took = Date.now() - room.began;
    room.auto = false;
    room.result = { winner, why };
    this.share(room);
  }

  // ---------- messages ----------
  tell(p, m) { if (p && p.conn) p.conn.send(m); }
  other(p) { return p.room && p.room.seats.find((x) => x && x !== p); }
  state(room, p) {
    const s = p.seat, foe = room.seats[1 - s], used = (Date.now() - room.since) / 1000, limit = this.limit(room);
    return {
      t: 'state', game: room.id, g: view(room.g, s), auto: room.auto, foe: foe ? foe.name : null, here: !!(foe && foe.conn),
      time: (room.took ?? Date.now() - room.began) / 1000,
      left: Math.max(0, limit - used), bank: Math.max(0, room.bank[room.g.turn] - Math.max(0, used - limit)),
      result: room.result && { winner: room.result.winner < 0 ? -1 : room.result.winner === s ? 0 : 1, why: room.result.why },
    };
  }
  share(room) { for (const p of room.seats) if (p) this.tell(p, this.state(room, p)); }

  again(p) {
    const room = p.room;
    if (!room || !room.g || !room.g.over) return;
    const foe = this.other(p);
    if (!foe) return this.tell(p, { t: 'gone' });
    room.again[p.seat] = true;
    if (room.again[1 - p.seat]) this.start(room); else this.tell(foe, { t: 'again' });
  }

  // ---------- leaving and coming back ----------
  leave(p) {
    clearTimeout(p.timer);
    if (this.waiting === p) this.waiting = null;
    if (p.offer) { const o = p.offer; this.close(o); this.seek(o.seats.find((x) => x !== p)); }
    const room = p.room, foe = this.other(p);
    p.room = null;
    if (!room) return;
    room.seats[p.seat] = null;
    if (room.g && !room.g.over && foe) this.end(room, foe.seat, 'left');
    if (foe) this.tell(foe, { t: 'gone' });
    else { clearTimeout(room.timer); this.rooms.delete(room.code); }
  }
  forget(p) { clearTimeout(p.timer); this.players.delete(p.token); }
  dropped(p) {
    p.conn = null;
    clearTimeout(p.timer);
    if (!p.room) { this.leave(p); return this.forget(p); }
    const seconds = p.room.g ? this.t.back : this.t.share;
    p.timer = setTimeout(() => { this.leave(p); this.forget(p); }, seconds * 1000).unref();
    if (p.room.g) this.tell(this.other(p), { t: 'foe', here: false, left: seconds });
  }
  resume(conn, token) {
    const p = typeof token === 'string' && this.players.get(token);
    if (!p || !p.room || conn.player) return conn.send({ t: 'error', why: 'expired' });
    if (p.conn) { p.conn.player = null; p.conn.send({ t: 'error', why: 'moved' }); } // the same player opened another window
    clearTimeout(p.timer);
    p.conn = conn; conn.player = p;
    if (!p.room.g) return this.tell(p, { t: 'waiting', code: p.room.code });
    this.tell(p, this.state(p.room, p));
    const foe = this.other(p);
    if (!foe) this.tell(p, { t: 'gone' }); else this.tell(foe, { t: 'foe', here: true });
    if (p.room.g.over && p.room.again[1 - p.seat]) this.tell(p, { t: 'again' });
  }
}

module.exports = { Lobby, view, readMove, cleanName };
