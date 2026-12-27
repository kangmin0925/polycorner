// Open simulate.html (optionally ?games=400): rule checks plus bot-vs-bot balance numbers
function assert(ok, msg) { if (!ok) throw new Error(msg || 'check failed'); }
assert.strictEqual = (a, b, msg) => assert(a === b, (msg || '') + ' ' + a + ' != ' + b);
const E = window.Engine, out = document.querySelector('pre');
const games = Number(new URLSearchParams(location.search).get('games')) || 200;

function seeded(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Independent check of a finished board: no two pieces of one colour share a side,
// and every piece of a colour is linked to the others through corners.
function verify(s) {
  const { N } = E;
  for (const me of [1, 2]) {
    const ids = new Set(), links = {};
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (s.board[i] !== me) continue;
      ids.add(s.piece[i]);
      for (const [a, b] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const y = r + a, x = c + b, j = y * N + x;
        if (y >= N || x >= N || x < 0 || s.board[j] !== me || s.piece[i] === s.piece[j]) continue;
        assert(a && b, 'same colour shares a side');
        (links[s.piece[i]] ||= []).push(s.piece[j]);
        (links[s.piece[j]] ||= []).push(s.piece[i]);
      }
    }
    const todo = [Math.min(...ids)], seen = new Set(todo);
    while (todo.length) for (const k of links[todo.pop()] || []) if (!seen.has(k)) { seen.add(k); todo.push(k); }
    assert.strictEqual(seen.size, ids.size, 'a piece is not corner-connected');
    assert.strictEqual(s.board.filter((x) => x === me).length, s.cells[me - 1]);
  }
  for (const p of [0, 1]) for (const x of [...s.hands[p], ...s.queues[p]]) assert(x === null || !E.fits(s, p, x), 'ended too early');
}

const who = (x) => E.LADDER.find((l) => l.id === x)?.bot || x;
function run(a, b) {
  let winA = 0, winFirst = 0, tie = 0, moves = 0, margin = 0, firstMargin = 0, swaps = 0, slow = 0, empty = 0, bonusLeft = 0, min = 99, max = 0;
  for (let g = 0; g < games; g++) {
    const rng = seeded(g * 7919 + 1), s = E.newGame({ rng, first: g % 2 }), lv = [who(a), who(b)];
    while (!s.over) {
      const t = performance.now();
      const m = E.chooseMove(s, lv[s.turn], rng);
      slow = Math.max(slow, performance.now() - t);
      assert(E.play(s, m), 'bot made an illegal move');
      if (s.swapped) swaps++;
    }
    verify(s);
    if (s.hands.some((h) => h.every((x) => x === null))) empty++;
    const d = E.score(s, 0) - E.score(s, 1), f = s.first === 0 ? d : -d;
    if (!d) tie++; else { if (d > 0) winA++; if (f > 0) winFirst++; }
    moves += s.moves; margin += Math.abs(d); firstMargin += f;
    min = Math.min(min, s.moves); max = Math.max(max, s.moves);
    s.bonus.forEach((v, i) => { if (v && !s.board[i]) bonusLeft++; });
  }
  const pct = (x) => ((100 * x) / games).toFixed(1) + '%', avg = (x) => (x / games).toFixed(1);
  out.textContent += (`${a} vs ${b}: ${a} wins ${pct(winA)} | first mover ${pct(winFirst)} (${avg(firstMargin)} pts) | ties ${pct(tie)} | moves ${avg(moves)} (${min}-${max}) | margin ${avg(margin)} | swaps ${avg(swaps)} | bonus unclaimed ${avg(bonusLeft)}/8 | ran out of pieces ${pct(empty)} | slowest ${slow.toFixed(0)}ms\n`);
}

E.ORIENT.forEach((o) => assert.strictEqual(o.length, 8));
assert.strictEqual(new Set(E.ORIENT.map((l) => l.map((o) => JSON.stringify(o.cells)).sort()[0])).size, 21, 'duplicate shape');
(async () => {
  const only = new URLSearchParams(location.search).get('bots'); // e.g. ?bots=judge,fox
  let pairs = [['normal', 'easy'], ['hard', 'easy'], ['hard', 'normal'], ['normal', 'normal'], ['hard', 'hard']];
  for (const l of E.LADDER) pairs.push([l.id, 'normal'], [l.id, 'hard']);
  if (only) pairs = pairs.filter((x) => only.split(',').includes(x[0]));
  for (const [a, b] of pairs) {
    await new Promise((r) => setTimeout(r, 30));
    try { run(a, b); } catch (e) { out.textContent += 'FAILED: ' + e.message + '\n'; return; }
  }
  out.textContent += 'ALL CHECKS PASSED\n';
})();
