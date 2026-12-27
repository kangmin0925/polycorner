// Rules + bots. No DOM: the same file can run in the browser, in Node, and later on a server.
(function (root) {
  'use strict';
  const N = 15;
  const HAND = 3;
  const STARTS = [[4, 4], [10, 10]]; // [row, col], symmetric under a 180° turn

  const SHAPES = [
    'X', 'XX', 'XXX', 'XX/X.', 'XXXX', 'XXX/X..', 'XXX/.X.', 'XX/XX', 'XX./.XX',
    '.XX/XX./.X.', 'XXXXX', 'XXXX/X...', 'XXX./..XX', 'XXX/XX.', 'XXX/.X./.X.', 'X.X/XXX',
    'X../X../XXX', 'X../XX./.XX', '.X./XXX/.X.', 'XXXX/.X..', 'XX./.X./.XX',
  ].map((s) => {
    const cells = [];
    s.split('/').forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') cells.push([r, c]); }));
    return cells;
  });

  function normalize(cells) {
    const r0 = Math.min(...cells.map((x) => x[0]));
    const c0 = Math.min(...cells.map((x) => x[1]));
    return cells.map(([r, c]) => [r - r0, c - c0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  function makeOrient(cells) {
    const n = normalize(cells);
    return { cells: n, h: Math.max(...n.map((x) => x[0])) + 1, w: Math.max(...n.map((x) => x[1])) + 1 };
  }
  // ORIENT[shape][flip * 4 + rot]; flipping mirrors what is on screen, so rotate first, then flip.
  const ORIENT = SHAPES.map((base) => {
    const out = [];
    for (let f = 0; f < 2; f++) {
      let cur = base;
      for (let rot = 0; rot < 4; rot++) {
        out[f * 4 + rot] = makeOrient(f ? cur.map(([r, c]) => [r, -c]) : cur);
        cur = cur.map(([r, c]) => [c, -r]);
      }
    }
    return out;
  });
  const UNIQUE = ORIENT.map((list) => {
    const seen = new Set();
    return list.map((o, i) => [JSON.stringify(o.cells), i])
      .filter(([k]) => !seen.has(k) && seen.add(k)).map(([, i]) => i);
  });

  const SIDES = [], DIAGS = [];
  for (let i = 0; i < N * N; i++) {
    const r = (i / N) | 0, c = i % N;
    const near = (list) => list.map(([a, b]) => [r + a, c + b])
      .filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N).map(([a, b]) => a * N + b);
    SIDES.push(near([[-1, 0], [1, 0], [0, -1], [0, 1]]));
    DIAGS.push(near([[-1, -1], [-1, 1], [1, -1], [1, 1]]));
  }

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = (rng() * (i + 1)) | 0;
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function makeBonus(rng) {
    const bonus = new Int8Array(N * N);
    const dist = (r, c, s) => Math.max(Math.abs(r - s[0]), Math.abs(c - s[1]));
    const spots = [];
    for (let i = 0; i < (N * N) / 2; i++) {
      const r = (i / N) | 0, c = i % N;
      const a = dist(r, c, STARTS[0]), b = dist(r, c, STARTS[1]);
      if (a >= 3 && b >= 3 && Math.abs(a - b) <= 5) spots.push(i); // contested ground only
    }
    shuffle(spots, rng);
    const chosen = [];
    for (const i of spots) {
      const twin = N * N - 1 - i;
      const far = (j) => Math.abs(((i / N) | 0) - ((j / N) | 0)) + Math.abs((i % N) - (j % N)) >= 3;
      if (!far(twin) || !chosen.every(far)) continue;
      bonus[i] = bonus[twin] = chosen.length === 0 ? 5 : 3;
      chosen.push(i, twin);
      if (chosen.length === 8) break;
    }
    return bonus;
  }

  function newGame(opts = {}) {
    const rng = opts.rng || Math.random;
    // Pieces under 4 cells never appear in the first six, so openings stay lively.
    const all = shuffle(SHAPES.map((_, i) => i), rng);
    const big = all.filter((s) => SHAPES[s].length >= 4);
    const order = big.slice(0, 6).concat(shuffle(big.slice(6).concat(all.filter((s) => SHAPES[s].length < 4)), rng));
    const s = {
      board: new Int8Array(N * N), piece: new Int16Array(N * N), bonus: makeBonus(rng),
      hands: [order.slice(0, HAND), order.slice(0, HAND)],
      queues: [order.slice(HAND), order.slice(HAND)],
      cells: [0, 0], extra: [0, 0], started: [false, false], done: [false, false],
      first: opts.first || 0, turn: opts.first || 0, over: false, moves: 0, swapped: false, last: null,
    };
    return s;
  }

  function cellsAt(shape, o, r, c) {
    const ori = ORIENT[shape][o];
    if (r < 0 || c < 0 || r + ori.h > N || c + ori.w > N) return null;
    return ori.cells.map(([a, b]) => (r + a) * N + c + b);
  }

  // Why a placement is refused: 'out', 'overlap', 'side', 'start', 'corner'. Null means it is legal.
  function problem(s, p, cells) {
    if (!cells) return 'out';
    const me = p + 1;
    let touch = false;
    for (const i of cells) if (s.board[i]) return 'overlap';
    for (const i of cells) {
      for (const j of SIDES[i]) if (s.board[j] === me) return 'side';
      if (!s.started[p]) { if (i === STARTS[p][0] * N + STARTS[p][1]) touch = true; }
      else if (!touch) for (const j of DIAGS[i]) if (s.board[j] === me) { touch = true; break; }
    }
    return touch ? null : s.started[p] ? 'corner' : 'start';
  }
  const isLegal = (s, p, cells) => problem(s, p, cells) === null;

  function placements(s, p, shape, o) {
    const out = [], ori = ORIENT[shape][o];
    for (let r = 0; r + ori.h <= N; r++) for (let c = 0; c + ori.w <= N; c++) {
      const cells = cellsAt(shape, o, r, c);
      if (isLegal(s, p, cells)) out.push({ shape, o, r, c, cells });
    }
    return out;
  }
  const movesFor = (s, p, shape) => UNIQUE[shape].flatMap((o) => placements(s, p, shape, o));
  const fits = (s, p, shape) => UNIQUE[shape].some((o) => placements(s, p, shape, o).length > 0);

  function corners(s, p) {
    if (!s.started[p]) return [STARTS[p][0] * N + STARTS[p][1]];
    const me = p + 1, out = [];
    for (let i = 0; i < N * N; i++) {
      if (!s.board[i] && DIAGS[i].some((j) => s.board[j] === me) && !SIDES[i].some((j) => s.board[j] === me)) out.push(i);
    }
    return out;
  }

  // Makes sure player p holds something playable, swapping from the queue if needed. False = finished.
  function prepare(s, p) {
    s.swapped = false;
    if (s.done[p]) return false;
    const hand = s.hands[p], queue = s.queues[p];
    if (hand.some((x) => x !== null && fits(s, p, x))) return true;
    const q = queue.findIndex((x) => fits(s, p, x));
    if (q < 0) { s.done[p] = true; return false; }
    let slot = 0;
    hand.forEach((x, i) => { if (hand[slot] !== null && (x === null || SHAPES[x].length > SHAPES[hand[slot]].length)) slot = i; });
    const out = hand[slot];
    hand[slot] = queue[q];
    if (out === null) queue.splice(q, 1); else queue[q] = out;
    s.swapped = true;
    return true;
  }

  function play(s, move) {
    const p = s.turn, slot = s.hands[p].indexOf(move.shape);
    const cells = cellsAt(move.shape, move.o, move.r, move.c);
    if (s.over || slot < 0 || !isLegal(s, p, cells)) return null;
    let gained = 0;
    s.moves++;
    for (const i of cells) { s.board[i] = p + 1; s.piece[i] = s.moves; gained += s.bonus[i]; }
    s.cells[p] += cells.length;
    s.extra[p] += gained;
    s.started[p] = true;
    s.hands[p][slot] = s.queues[p].length ? s.queues[p].shift() : null;
    s.last = { p, cells, gained };
    if (prepare(s, 1 - p)) s.turn = 1 - p;
    else if (!prepare(s, p)) s.over = true;
    return s.last;
  }
  const score = (s, p) => s.cells[p] + s.extra[p];
  // The opponent is out of moves and behind: playing on only adds to the lead, so p may end the game here.
  const canStop = (s, p) => !s.over && s.turn === p && s.done[1 - p] && score(s, p) > score(s, 1 - p);

  // Who reaches each empty cell first, walking only over cells that player may still use.
  function reach(s, p) {
    const me = p + 1, d = new Int8Array(N * N).fill(99), q = corners(s, p);
    for (const i of q) d[i] = 0;
    for (let k = 0; k < q.length; k++) for (const j of SIDES[q[k]]) {
      if (d[j] !== 99 || s.board[j] || SIDES[j].some((x) => s.board[x] === me)) continue;
      d[j] = d[q[k]] + 1;
      q.push(j);
    }
    return d;
  }

  // ---------- bots ----------
  // size: per cell | bonus: per bonus point | center: pull to the middle early on (negative = stay home)
  // area: own reachable ground | block: opponent's reachable ground | blunder: chance of a random move
  // noise: how far off its judgement can be
  // think: how many of its best moves it checks against your best reply
  const bot = (o) => ({ size: 1, bonus: 1, center: 0.06, area: 0, block: 0, blunder: 0, noise: 0.5, think: 0, ...o });
  const LEVELS = {
    practice: bot({ size: -1, bonus: -2, center: -0.12 }), // first visit: small pieces, avoids bonuses, stays home
    easy: bot({ blunder: 1 }),
    normal: bot({}),
    hard: bot({ area: 0.45, block: 0.45 }),
  };
  // Ordered by measured win rate; rerun simulate.html after changing a profile.
  const LADDER = [
    { id: 'pebble', bot: bot({ size: -1, bonus: 0, center: 0 }) },
    { id: 'snail', bot: bot({ size: 0.6, bonus: 0.2, center: -0.12 }) },
    { id: 'drifter', bot: bot({ blunder: 0.65 }) },
    { id: 'hammer', bot: bot({ size: 3, bonus: 0.8 }) },
    { id: 'magpie', bot: bot({ size: 0.3, bonus: 3 }) },
    { id: 'hedge', bot: bot({ block: 0.6, bonus: 0.6, noise: 8 }) },
    { id: 'gardener', bot: bot({ area: 0.5, noise: 8 }) },
    { id: 'fox', bot: bot({ bonus: 1.6, area: 0.25, block: 0.35, noise: 8 }) },
    { id: 'judge', bot: bot({ area: 0.45, block: 0.45, noise: 0.1, think: 3 }) },
    { id: 'crown', bot: bot({ area: 0.45, block: 0.45, noise: 0.05, think: 10 }) },
  ];

  const clone = (s) => ({
    ...s, board: s.board.slice(), piece: s.piece.slice(), hands: s.hands.map((x) => x.slice()), queues: s.queues.map((x) => x.slice()),
    cells: s.cells.slice(), extra: s.extra.slice(), started: s.started.slice(), done: s.done.slice(),
  });
  const allMoves = (s, p) => s.hands[p].filter((x) => x !== null).flatMap((x) => movesFor(s, p, x));

  function rate(s, p, m, b) {
    let v = 0;
    const mid = (N - 1) / 2;
    for (const i of m.cells) {
      v += b.size + b.bonus * s.bonus[i];
      if (s.moves < 10) v -= (Math.abs(((i / N) | 0) - mid) + Math.abs((i % N) - mid)) * b.center;
    }
    if (b.area || b.block) {
      const was = s.started[p];
      for (const i of m.cells) s.board[i] = p + 1;
      s.started[p] = true;
      const mine = reach(s, p), theirs = reach(s, 1 - p);
      for (let i = 0; i < N * N; i++) {
        if (s.board[i]) continue;
        const w = 1 + s.bonus[i] * 0.7;
        if (mine[i] < theirs[i]) v += b.area * w; else if (theirs[i] < mine[i]) v -= b.block * w;
      }
      for (const i of m.cells) s.board[i] = 0;
      s.started[p] = was;
    }
    return v;
  }

  // `who` is 'easy' | 'normal' | 'hard' or a bot profile from LADDER.
  function chooseMove(s, who, rng = Math.random) {
    const b = typeof who === 'string' ? LEVELS[who] : who, p = s.turn, moves = allMoves(s, p);
    if (!moves.length) return null;
    if (rng() < b.blunder) return moves[(rng() * moves.length) | 0];
    const rated = moves.map((m) => ({ m, v: rate(s, p, m, b) + rng() * b.noise })).sort((x, y) => y.v - x.v);
    if (!b.think) return rated[0].m;
    let best = null, bestV = -Infinity;
    for (const { m, v } of rated.slice(0, b.think)) {
      const next = clone(s);
      const gain = m.cells.reduce((a, i) => a + 1 + s.bonus[i], 0);
      play(next, m);
      // If the opponent still moves, judge the position after their best reply, seen from their side.
      const value = next.over || next.turn === p ? v : gain - Math.max(...allMoves(next, 1 - p).map((r) => rate(next, 1 - p, r, LEVELS.hard)));
      if (value > bestV) { bestV = value; best = m; }
    }
    return best;
  }

  const api = { N, HAND, STARTS, SHAPES, ORIENT, SIDES, LADDER, newGame, cellsAt, problem, isLegal, placements, movesFor, fits, corners, play, score, canStop, chooseMove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
