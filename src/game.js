// Game flow and input. Rules live in engine.js, words in text.js, looks in art.js + style.css.
(function () {
  'use strict';
  const E = window.Engine, A = window.Art, N = E.N, $ = (id) => document.getElementById(id);
  const TURN = 20, BANK = 30, ME = 0, FOE = 1, LAST = E.LADDER.length - 1;

  // Saves go to the site's own save once it has loaded, otherwise to this browser.
  const early = new Set(); // keys written before the site's save arrived
  const store = {
    get(k, d) { try { return JSON.parse(Site.data ? Site.data.getItem(k) : localStorage.getItem('cd.' + k)) ?? d; } catch { return d; } },
    set(k, v) {
      try { if (Site.data) Site.data.setItem(k, JSON.stringify(v)); else { early.add(k); localStorage.setItem('cd.' + k, JSON.stringify(v)); } } catch { /* storage blocked or full */ }
    },
  };
  const NO_RECORD = { w: 0, l: 0, d: 0, time: 0 };
  let lang, muted, level, theme;
  function loadSettings() { lang = store.get('lang', 'en'); muted = store.get('muted', false); level = store.get('level', 'normal'); theme = store.get('theme', 'basic'); }
  loadSettings();
  const t = (k, ...a) => { const v = window.TEXT[lang][k]; return typeof v === 'function' ? v(...a) : v; };

  // A match is always two seats: ME and FOE.
  // screen: 'home' | 'game' | 'result'
  // net: the online match, or null when playing a bot. The server owns the board, the clock and the result.
  // mode: 'practice' (guided, untimed) | 'ladder' (ten bots in order) | 'free'
  let screen = 'home', mode = 'ladder', stage = 0, first = ME;
  let g, sel = -1, ori = 0, oris = [0, 0, 0], aim = null, ghost = null, legal = [], anyLegal = false;
  let clock = TURN, bank = BANK, idle = 0, played = 0, mine = 0, note = '', err = '', keyboard = false;
  let lesson = null; // before the practice game: { i, done }
  let seeking = false; // in the queue for a quick match while playing a bot
  let net = null, hunting = false, botTimer, dirty = true, labels = [];

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const isTouch = () => document.body.classList.contains('touch');
  const setTouch = (on) => document.body.classList.toggle('touch', on);
  setTouch(matchMedia('(pointer: coarse)').matches);

  const myTurn = () => screen === 'game' && !g.over && g.turn === ME && !(net && (net.sent || net.lost));
  const dialogOpen = () => ['rules', 'away', 'ladder', 'themes', 'online', 'quit', 'found'].some((d) => $(d).open);
  const paused = () => document.hidden || dialogOpen();
  const playerName = () => Site.name || store.get('name', '');
  const timed = () => !!net || (mode !== 'practice' && g.started[ME]); // the very first piece is untimed too
  const upTo = () => Math.min(store.get('cleared', 0), LAST);
  const botText = (i) => t('bots')[E.LADDER[i].id];
  const foeId = () => (mode === 'practice' ? 'easy' : mode === 'free' ? level : E.LADDER[stage].id);
  const foeName = () => (net ? net.foe || t('rival') : mode === 'practice' ? t('freeFoe', t('easy')) : mode === 'free' ? t('freeFoe', t(level)) : botText(stage)[0]);
  const brain = () => (mode === 'practice' ? 'practice' : mode === 'free' ? level : E.LADDER[stage].bot);
  const botStarts = (i) => i === LAST; // moving first is worth a few points, so only the last bot gets it
  const mmss = (x) => { const s = Math.round(x); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // ---------- sound ----------
  let audio;
  function tone(freq, at, len, type = 'triangle', vol = 0.13, to = freq) {
    const o = audio.createOscillator(), v = audio.createGain(), s = audio.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(freq, s); o.frequency.exponentialRampToValueAtTime(to, s + len);
    v.gain.setValueAtTime(vol, s); v.gain.exponentialRampToValueAtTime(0.001, s + len);
    o.connect(v).connect(audio.destination); o.start(s); o.stop(s + len + 0.02);
  }
  function sound(kind) {
    if (muted || Site.muted) return;
    try {
      audio ||= new AudioContext();
      if (kind === 'snap') { tone(260, 0, 0.09, 'sine', 0.35, 90); tone(1500, 0, 0.025, 'square', 0.05, 700); }
      if (kind === 'foe') { tone(190, 0, 0.1, 'sine', 0.28, 80); tone(1000, 0, 0.02, 'square', 0.03, 500); }
      if (kind === 'star') [660, 880, 1320].forEach((x, i) => tone(x, 0.06 + i * 0.07, 0.16));
      if (kind === 'no') tone(170, 0, 0.12, 'triangle', 0.16, 130);
      if (kind === 'pick') tone(520, 0, 0.04, 'sine', 0.08);
      if (kind === 'win') [523, 659, 784, 1047].forEach((x, i) => tone(x, i * 0.12, 0.26));
      if (kind === 'tie') [440, 440].forEach((x, i) => tone(x, i * 0.18, 0.2));
      if (kind === 'lose') [330, 262].forEach((x, i) => tone(x, i * 0.18, 0.3));
    } catch { /* no audio */ }
  }

  // ---------- flow ----------
  function seeded(a) { // a fixed board for the practice game
    return () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  }
  function show(name) { screen = name; $('app').dataset.screen = name; }
  function fresh(opts) {
    clearTimeout(botTimer);
    g = E.newGame(opts); lesson = null; delete $('app').dataset.lesson;
    bank = BANK; idle = 0; played = 0; mine = 0; err = ''; note = ''; labels = [];
  }

  function goHome() {
    quitOnline();
    if ($('ladder').open) $('ladder').close();
    fresh({ rng: seeded(21) }); // the picture on the home screen: a position between two bots
    for (let i = 0, rng = seeded(4); i < 17 && !g.over; i++) E.play(g, E.chooseMove(g, 'hard', rng));
    show('home'); renderHome(); dirty = true;
  }
  function enter(m, i = stage) {
    if (!seeking || m === 'practice') quitOnline(); // the search goes on from one bot to the next
    if (m !== 'practice') store.set('taught', true);
    mode = m; stage = i;
    if ($('ladder').open) $('ladder').close();
    if (m === 'practice') teach(0); else start();
  }

  // Two single-move exercises: connect at a corner, then do it again over a bonus cell.
  // have: [shape, row, col] already on the board. to: where the hand piece is shown to go.
  const LESSONS = [
    { have: [[7, 6, 5]], hand: 6, to: [8, 7] },
    { have: [[7, 8, 4], [2, 7, 6]], hand: 5, to: [5, 9], bonus: [5, 11] },
  ];
  function teach(i) {
    const L = LESSONS[i];
    show('game'); fresh({ rng: seeded(7) });
    g.bonus.fill(0);
    if (L.bonus) g.bonus[L.bonus[0] * N + L.bonus[1]] = 3;
    L.have.forEach(([shape, r, c], k) => { for (const x of E.cellsAt(shape, 0, r, c)) { g.board[x] = ME + 1; g.piece[x] = 100 + k; } });
    g.started = [true, true]; g.hands = [[L.hand, null, null], [null, null, null]]; g.queues = [[], []];
    lesson = { i, done: false, cells: E.cellsAt(L.hand, 0, ...L.to) }; $('app').dataset.lesson = i;
    renderNames(); beginTurn();
  }
  function learn(move) {
    const i = lesson.i, L = LESSONS[i];
    if (L.bonus && !ghost.cells.includes(L.bonus[0] * N + L.bonus[1])) { err = 'missed'; sound('no'); return renderStatus(); }
    g.queues[ME] = [0]; // something left to play, or the engine would end the game
    landed(E.play(g, move), ME);
    g.hands[ME] = [null, null, null]; g.queues[ME] = [];
    lesson.done = true; aim = ghost = null; legal = [];
    render();
    botTimer = setTimeout(() => (LESSONS[i + 1] ? teach(i + 1) : start()), 1500);
  }
  function start() {
    let opener = ME;
    if (mode === 'ladder') opener = botStarts(stage) ? FOE : ME;
    if (mode === 'free') { opener = first; first = 1 - first; }
    show('game');
    fresh({ first: opener, rng: mode === 'practice' ? seeded(7) : Math.random });
    if (mode === 'ladder') note = botText(stage)[1] + (opener === FOE ? ' ' + t('botFirst') : '');
    renderNames(); beginTurn();
  }

  function beginTurn() {
    clock = TURN;
    ghost = null; aim = null; legal = []; ori = 0; oris = [0, 0, 0]; sel = -1;
    if (g.over) { render(); return finish(); }
    if (myTurn()) {
      sel = g.hands[ME].findIndex((x) => x !== null && E.fits(g, ME, x));
      // Show every piece the way it is, unless it only fits when turned.
      oris = g.hands[ME].map((x) => (x === null ? 0 : Math.max(0, E.ORIENT[x].findIndex((_, o) => E.placements(g, ME, x, o).length))));
      ori = oris[sel] || 0;
      if (g.swapped) note = t('swapped');
      analyse();
    } else if (!net) schedule();
    render();
  }
  function schedule() {
    clearTimeout(botTimer);
    botTimer = setTimeout(() => {
      if (paused()) return schedule();
      commit(E.chooseMove(g, brain()));
    }, 800);
  }

  function commit(move) {
    const p = g.turn, done = E.play(g, move);
    if (!done) return false;
    landed(done, p);
    beginTurn();
    return true;
  }
  function landed(done, p) {
    if (p === ME) { note = ''; mine++; }
    err = '';
    const now = performance.now(), n = done.cells.length;
    const x = done.cells.reduce((a, i) => a + (i % N) + 0.5, 0) / n, y = done.cells.reduce((a, i) => a + ((i / N) | 0) + 0.5, 0) / n;
    labels.push({ at: now, x, y, text: '+' + (n + done.gained) });
    sound(p === ME ? 'snap' : 'foe');
    if (done.gained) sound('star');
  }
  function explain() {
    const why = E.problem(g, ME, ghost.cells);
    err = why === 'start' ? 'mustStart' : why;
    sound('no'); renderStatus();
  }
  function placeGhost() {
    if (!myTurn() || !ghost) return;
    if (!ghost.ok) return explain();
    if (lesson && lesson.done) return;
    const move = { shape: g.hands[ME][sel], o: ori, r: ghost.r, c: ghost.c };
    if (net) { net.sent = true; dirty = true; return Net.send({ t: 'move', n: g.moves, ...move }); } // the server answers with the new board
    if (lesson) return learn(move);
    idle = 0;
    commit(move);
  }

  const canFinish = () => myTurn() && E.canStop(g, ME);
  function finishNow() {
    if (!canFinish()) return;
    if (net) { net.sent = true; render(); return Net.send({ t: 'finish', n: g.moves }); }
    g.over = true; note = '';
    beginTurn();
  }

  const outcome = () => (net && net.result ? [1, -1, 0][net.result.winner < 0 ? 2 : net.result.winner] : E.score(g, ME) - E.score(g, FOE));
  function finish() {
    const d = outcome();
    if (net) { /* online games are not part of the bot record */ } else if (mode === 'practice') store.set('taught', true);
    else {
      const rec = store.get('record', NO_RECORD);
      rec[d > 0 ? 'w' : d < 0 ? 'l' : 'd']++;
      rec.time += played;
      store.set('record', rec);
    }
    if (mode === 'ladder' && d > 0) {
      const best = store.get('best', {}), id = E.LADDER[stage].id;
      best[id] = Math.max(best[id] || 0, d);
      store.set('best', best);
      store.set('cleared', Math.max(store.get('cleared', 0), stage + 1));
    }
    // Leave the finished board in view for a moment before the result card.
    botTimer = setTimeout(() => {
      sound(d > 0 ? 'win' : d < 0 ? 'lose' : 'tie');
      show('result');
      render(); renderResult();
      $('again').focus({ preventScroll: true });
    }, 1000);
  }

  // ---------- selection and aiming ----------
  function analyse() {
    const shape = g.hands[ME][sel];
    legal = shape == null ? [] : E.placements(g, ME, shape, ori);
    anyLegal = legal.length > 0 || (shape != null && E.fits(g, ME, shape));
    updateGhost();
  }
  function select(i) {
    if (!myTurn() || g.hands[ME][i] == null) return;
    if (i !== sel) { err = ''; oris[sel] = ori; sel = i; ori = oris[i]; analyse(); sound('pick'); } // each piece keeps its rotation this turn
    render();
  }
  function turnPiece(kind) {
    if (!myTurn()) return;
    // On screen: rotate is always clockwise, flip is always left-right.
    const f = ori >> 2, r = ori & 3;
    ori = kind === 'flip' ? (1 - f) * 4 + r : f * 4 + ((r + (f ? 3 : 1)) & 3);
    err = '';
    analyse(); sound('pick'); render();
  }
  function updateGhost() {
    dirty = true;
    const shape = g.hands[ME][sel];
    if (!aim || shape == null || !myTurn()) { ghost = null; return; }
    const o = E.ORIENT[shape][ori], fr = aim.y - o.h / 2, fc = aim.x - o.w / 2;
    const clamp = (v, hi) => Math.max(0, Math.min(hi, Math.round(v)));
    let r = clamp(fr, N - o.h), c = clamp(fc, N - o.w);
    let ok = legal.some((m) => m.r === r && m.c === c);
    if (!ok && aim.snap) {
      let best = 1.3;
      for (const m of legal) {
        const d = Math.hypot(m.r - fr, m.c - fc);
        if (d < best) { best = d; r = m.r; c = m.c; ok = true; }
      }
    }
    ghost = { r, c, ok, cells: E.cellsAt(shape, ori, r, c) };
    $('place').disabled = !ok;
    if (ok) err = '';
  }
  function aimAt(ev) {
    const b = board.getBoundingClientRect(), k = N / (b.width - 4), touch = ev.pointerType !== 'mouse';
    const x = (ev.clientX - b.left - 2) * k, y = (ev.clientY - b.top - 2) * k - (touch ? 2.1 : 0); // keep the piece above the finger
    const inside = x > -0.6 && y > -1.6 && x < N + 0.6 && y < N + 0.6;
    keyboard = false;
    aim = inside ? { x, y, snap: true } : touch ? aim : null;
    updateGhost(); renderStatus();
    return inside;
  }

  // ---------- board ----------
  const board = $('board'), ctx = board.getContext('2d');
  function draw(now) {
    const d = window.devicePixelRatio || 1, px = Math.round(board.clientWidth * d);
    if (!px || !g) return;
    if (board.width !== px) board.width = board.height = px;
    const m = 2 * d, u = (px - 2 * m) / N, at = A.snap(u, m), rc = (i) => [(i / N) | 0, i % N]; // m: room for the outer line
    ctx.clearRect(0, 0, px, px);
    A.grid(ctx, N, N, at, at, d);
    for (let i = 0; i < N * N; i++) if (g.bonus[i] && !g.board[i]) A.bonus(ctx, ...rc(i), at, at, d, g.bonus[i]);
    const dot = (i, r, ring) => {
      const [y, x] = rc(i); ctx.beginPath(); ctx.arc((at(x) + at(x + 1)) / 2, (at(y) + at(y + 1)) / 2, r * u, 0, 7);
      if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 0.13 * u; ctx.stroke(); } else ctx.fill();
    };
    E.STARTS.forEach(([r, c], p) => { if (!g.started[p]) dot(r * N + c, 0.27, p === ME ? A.C.me : A.C.foe); });
    const pieces = {};
    for (let i = 0; i < N * N; i++) if (g.board[i]) (pieces[g.piece[i]] ||= []).push(i);
    for (const id in pieces) A.cells(ctx, pieces[id].map(rc), at, at, d, g.board[pieces[id][0]] === ME + 1 ? A.C.me : A.C.foe);
    if (screen === 'game' && g.last && g.last.p === FOE) { ctx.fillStyle = '#fff'; g.last.cells.forEach((i) => dot(i, 0.11)); } // the opponent's latest piece

    const showing = lesson && !lesson.done && !ghost;
    if (lesson && !lesson.done && !(ghost && ghost.ok)) { ctx.globalAlpha = 0.45; A.cells(ctx, lesson.cells.map(rc), at, at, d, A.C.ghost, A.C.ghostEdge); ctx.globalAlpha = 1; for (const i of lesson.cells) if (g.bonus[i]) A.bonus(ctx, ...rc(i), at, at, d, g.bonus[i]); }
    if (myTurn() || (net && net.sent)) {
      // Dots only while looking for a spot; a valid preview speaks for itself.
      if (!(ghost && ghost.ok) && g.started[ME]) {
        const usable = new Set(legal.flatMap((q) => q.cells));
        ctx.fillStyle = A.C.me;
        for (const i of E.corners(g, ME)) if (!g.bonus[i] && usable.has(i)) dot(i, 0.13);
      }
      if (ghost && ghost.cells) { ctx.globalAlpha = ghost.ok ? 1 : 0.6; A.cells(ctx, ghost.cells.map(rc), at, at, d, ghost.ok ? A.C.ghost : A.C.off, ghost.ok ? A.C.ghostEdge : A.C.soft); ctx.globalAlpha = 1; }
    }
    if (showing && !still.matches) { // the piece travels from the hand to its place, over and over
      const k = (now % 2400) / 2400, go = Math.min(1, k / 0.45), left = (1 - go) ** 3, b = board.getBoundingClientRect(), h = $('hand').firstElementChild.getBoundingClientRect();
      const mid = lesson.cells.reduce((a, i) => [a[0] + (i % N + 0.5) / lesson.cells.length, a[1] + ((i / N | 0) + 0.5) / lesson.cells.length], [0, 0]);
      const dx = Math.round(((h.left + h.width / 2 - b.left) * d - at(mid[0])) * left), dy = Math.round(((h.top + h.height / 2 - b.top) * d - at(mid[1])) * left);
      ctx.globalAlpha = k < 0.75 ? 0.9 : Math.max(0, 0.9 - (k - 0.75) * 6);
      A.cells(ctx, lesson.cells.map(rc), (x) => at(x) + dx, (y) => at(y) + dy, d, A.C.me);
      ctx.globalAlpha = 1;
    }
    labels = labels.filter((q) => now - q.at < 800);
    for (const q of labels) { // points just scored
      const k = (now - q.at) / 800, x = m + Math.max(1, Math.min(N - 1, q.x)) * u, y = m + Math.max(0.8, q.y - (still.matches ? 0 : k * 0.8)) * u;
      ctx.globalAlpha = 1 - k ** 3; ctx.lineJoin = 'round'; ctx.lineWidth = 0.3 * u; ctx.strokeStyle = A.C.panel;
      ctx.font = A.font(1.05 * u); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeText(q.text, x, y + 1.05 * u * 0.05); A.text(ctx, q.text, x, y, 1.05 * u, A.C.ink);
      ctx.globalAlpha = 1;
    }
    dirty = labels.length > 0 || (showing && !still.matches);
  }

  // ---------- panels ----------
  function renderStatus() {
    if (screen !== 'game') return;
    const foe = foeName();
    let s;
    if (lesson) s = lesson.done ? t('taught')[lesson.i] : t('lessons', isTouch())[lesson.i];
    else if (g.turn === FOE) s = g.done[ME] ? t('youSkip', foe) : t('botTurn', foe);
    else if (!anyLegal) s = t('stuck');
    else if (!legal.length) s = t('turnIt');
    else if (g.done[FOE]) s = t('botSkip', foe);
    else if (mode === 'practice') s = t('tips', isTouch())[Math.min(mine, 5)];
    else if (!g.started[ME]) s = t('start');
    else s = g.moves < 6 ? t('grow') : t('yours');
    if (net && g.over) s = '';
    else if (net && !net.here) s = t('foeAway', Math.max(0, Math.ceil((net.until - performance.now()) / 1000)));
    if (note) s = !g.done[FOE] ? note + ' ' + s : note === t('swapped') ? t('swapSkip') : note; // short: the Finish button sits below
    if (net && net.lost) s = t('lost');
    if (err) s = t(err);
    $('status').classList.toggle('bad', !!err);
    if ($('status').textContent !== s) $('status').textContent = s;
  }
  let slots = '';
  const fit = (cells, room, max) => Math.floor(Math.min(max, room[0] / (Math.max(...cells.map((x) => x[1])) + 1), room[1] / (Math.max(...cells.map((x) => x[0])) + 1)));
  function render() {
    dirty = true;
    if (screen === 'home' || !g) return;
    $('s0').textContent = E.score(g, ME); $('s1').textContent = E.score(g, FOE);
    document.querySelector('.me').classList.toggle('on', !g.over && g.turn === ME);
    document.querySelector('.foe').classList.toggle('on', !g.over && g.turn === FOE);
    renderClock();
    if (screen !== 'game') return;
    const slot = $('hand').firstElementChild, room = [slot.clientWidth - 14, slot.clientHeight - 8];
    const key = JSON.stringify([g.hands[ME], g.queues[ME].length, sel, ori, oris, myTurn(), g.moves, room]);
    if (key !== slots) {
      slots = key;
      $('next').replaceChildren(...g.queues[ME].slice(0, 3).map((x) => { const c = E.ORIENT[x][0].cells; return A.piece(c, fit(c, [60, 20], 7), A.C.off, A.C.off); }));
      // One cell size for the whole hand, so pieces compare at a glance.
      const shapes = g.hands[ME].map((x, i) => (x === null ? null : E.ORIENT[x][myTurn() ? (i === sel ? ori : oris[i]) : 0].cells));
      const px = Math.min(...g.hands[ME].filter((x) => x !== null).map((x) => { const o = E.ORIENT[x][0], n = Math.max(o.w, o.h); return Math.floor(Math.min(24, Math.min(...room) / Math.min(n, 4), room[0] / n, room[1] / n)); }));
      [...$('hand').children].forEach((el, i) => {
        const x = g.hands[ME][i];
        el.disabled = x === null;
        el.classList.toggle('stuck', x !== null && !E.fits(g, ME, x));
        el.setAttribute('aria-pressed', myTurn() && i === sel);
        el.replaceChildren(...(x === null ? [] : [A.piece(shapes[i], px, A.C.me)]));
      });
    }
    $('place').disabled = !(ghost && ghost.ok);
    $('rotate').disabled = $('flip').disabled = !myTurn();
    $('finish').classList.toggle('on', canFinish());
    renderStatus();
  }
  function renderClock() {
    const run = (myTurn() && timed()) || (net && !g.over), over = clock <= 0, s = run ? t('left', Math.ceil(clock), over ? Math.ceil(bank) : null) : '';
    if ($('timer').textContent !== s) $('timer').textContent = s;
    $('timer').classList.toggle('low', !!run && g.turn === ME && clock < 5);
    $('timer').classList.toggle('theirs', g.turn === FOE);
  }
  function renderNames() {
    $('foeName').textContent = foeName();
    $('skip').hidden = !!net || mode !== 'practice';
    $('seek').hidden = !seeking;
    $('finish').hidden = mode === 'practice';
    $('restart').hidden = !!net;
  }
  function renderHome() {
    $('go').textContent = !store.get('taught', false) || store.get('cleared', 0) > LAST ? t('goFirst') : t('goNext', upTo() + 1, botText(upTo())[0]);
  }
  function renderResult() {
    const a = E.score(g, ME), b = E.score(g, FOE), d = outcome(), won = d > 0, up = !net && mode === 'ladder' && won, act = (id, label, fn) => { $(id).textContent = label; $(id).onclick = fn; };
    const byScore = b > a && (!net || net.result.why === 'score'); // not when a clock or a leaver decided it
    $('rTitle').textContent = up && stage === LAST ? t('champion') : won ? t('win') : d === 0 ? t('tie') : byScore ? t(b - a <= 5 ? 'nearly' : 'lostBy', b - a) : t('lose');
    $('rInfo').textContent = t('info', g.cells[ME], g.extra[ME], mmss(played));
    $('again').disabled = false;
    if (net) {
      const why = net.result.why === 'score' ? '' : t(net.result.why + (won ? 'Won' : 'Lost')), more = net.gone ? t('gone') : net.wants ? t('wants', foeName()) : '';
      $('rInfo').textContent = [why, !why && t('info', g.cells[ME], g.extra[ME], mmss(played)), more !== why && more].filter(Boolean).join(' ');
      if (net.gone) act('again', t('newFoe'), () => { goHome(); openOnline(); hunt(); });
      else { act('again', t(net.asked ? 'waitFoe' : 'again'), () => { net.asked = true; Net.send({ t: 'again' }); renderResult(); }); $('again').disabled = !!net.asked; }
      return act('other', t('leave'), goHome);
    }
    if (mode === 'practice') act('again', t('toLadder'), () => enter('ladder', upTo()));
    else if (up && stage < LAST) act('again', t('nextBot', botText(stage + 1)[0]), () => enter('ladder', stage + 1));
    else act('again', t(mode === 'ladder' && !won ? 'retry' : 'again'), start);
    if (mode === 'practice' || (up && stage < LAST)) act('other', t('again'), start);
    else act('other', t('pickShort'), openLadder);
  }
  function openLadder() {
    const cleared = store.get('cleared', 0), best = store.get('best', {});
    $('bots').replaceChildren(...E.LADDER.map((l, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), [name, desc] = botText(i);
      const mark = i < cleared ? t('best', best[l.id] || 1) : i === cleared ? t('now') : t('locked');
      b.innerHTML = `<span>${i + 1}</span><b>${name}</b><span class="mark">${mark}</span><span class="desc">${desc}</span>`;
      b.disabled = i > cleared;
      b.classList.toggle('now', i === Math.min(cleared, LAST));
      b.onclick = () => enter('ladder', i);
      li.append(b);
      return li;
    }));
    $('ladder').showModal();
    $('bots').querySelector('.now').focus({ focusVisible: false });
  }
  function setTheme(id) {
    theme = id; store.set('theme', id); A.use(id);
    slots = ''; applyText(); render();
  }
  function openThemes() {
    $('themeList').replaceChildren(...Object.keys(A.THEMES).map((id) => {
      const b = document.createElement('button'), n = document.createElement('span');
      n.textContent = t('themeNames')[id]; b.append(A.sample(id), n);
      b.setAttribute('aria-pressed', id === theme);
      b.onclick = () => { setTheme(id); $('themeList').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); };
      return b;
    }));
    if (!$('themes').open) $('themes').showModal();
  }
  function applyText() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t(n.dataset.t); });
    $('ruleList').innerHTML = t('list').map((x) => `<li>${x}</li>`).join('');
    $('figs').replaceChildren(...['corner', 'side', 'star'].map((k, i) => {
      const f = document.createElement('figure'), c = document.createElement('figcaption');
      c.textContent = t('figs')[i]; f.append(A.figure(k), c); return f;
    }));
    $('lang').textContent = lang === 'ko' ? 'English' : '한국어';
    $('rotate').innerHTML = `${t('rotate')}<kbd>Z</kbd>`;
    $('flip').innerHTML = `${t('flip')}<kbd>X</kbd>`;
    $('mute').textContent = t(muted || Site.muted ? 'soundOff' : 'soundOn'); $('mute').disabled = Site.muted;
    $('name').hidden = !!Site.name; $('account').hidden = !Site.name; $('account').textContent = Site.name ? t('asUser', Site.name) : '';
    board.setAttribute('aria-label', t('board'));
    $('name').placeholder = t('nameHint'); $('joinCode').placeholder = t('codeHint'); $('name').setAttribute('aria-label', t('nameHint')); $('joinCode').setAttribute('aria-label', t('codeHint'));
  }

  // ---------- online ----------
  function quitOnline() { if (net || hunting || seeking) Net.leave(); net = null; hunting = false; stopSeeking(); if ($('online').open) $('online').close(); if ($('quit').open) $('quit').close(); }
  function openOnline(problem = '') {
    $('wait').hidden = true; $('lobby').hidden = false; $('netError').textContent = problem;
    if (!$('online').open) $('online').showModal();
  }
  // Nobody is waiting: play the next bot and stay in the queue.
  function playMeanwhile() {
    hunting = false; seeking = true;
    if ($('online').open) $('online').close();
    Net.send({ t: 'busy' });
    enter('ladder', upTo());
    note = t('nobody'); renderStatus();
  }
  let foundTimer;
  function closeFound() { clearInterval(foundTimer); document.title = 'PolyCorner'; if ($('found').open) $('found').close(); }
  function stopSeeking(why) {
    closeFound(); seeking = false; $('seek').hidden = true;
    if (why && screen === 'game' && !g.over) { note = t(why); renderStatus(); }
  }
  function openFound(seconds) {
    const until = performance.now() + seconds * 1000, tell = () => { $('foundText').textContent = t('foundText', Math.max(0, Math.ceil((until - performance.now()) / 1000))); };
    clearInterval(foundTimer); foundTimer = setInterval(tell, 250); tell();
    $('joinFound').disabled = false; document.title = t('foundTitle'); // shows in the tab when the player is elsewhere
    if (!$('found').open) $('found').showModal();
    sound('star');
  }
  function waitRoom(code) {
    $('lobby').hidden = true; $('wait').hidden = false; $('invite').hidden = false;
    $('waitText').textContent = t(Net.apart ? 'waitCode' : 'waitFriend');
    Site.inRoom(code, true);
    $('code').textContent = code; $('link').value = location.protocol.startsWith('http') && !Net.apart ? location.origin + location.pathname + '?room=' + code : code; $('copy').textContent = t('copy');
    if (Site.present) Site.link(code).then((link) => { if (link && $('code').textContent === code) { $('link').value = link; $('waitText').textContent = t('waitFriend'); } });
  }
  function joinRoom(code) { // from an invite link, or from the site while something else is open
    if (code === Net.room && (net || hunting)) return;
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    goHome(); openOnline(); ask({ t: 'join', code, name: playerName() });
  }
  Site.onJoin = joinRoom;
  Site.onChange = () => applyText();
  Site.onData = () => { // the site's save has just replaced this browser's
    for (const k of early) {
      let v = null;
      try { v = JSON.parse(localStorage.getItem('cd.' + k)); } catch { /* storage blocked */ }
      const progress = ['cleared', 'best', 'record'].includes(k);
      if (v !== null && !(progress && store.get(k, null) !== null)) store.set(k, v); // never write over progress already in the account
    }
    early.clear();
    loadSettings();
    if (document.activeElement !== $('name')) $('name').value = store.get('name', '');
    A.use(theme); slots = ''; applyText(); renderHome(); render();
    if ($('ladder').open) { $('ladder').close(); openLadder(); }
    if (screen === 'game' && mode === 'practice' && !net && !g.moves && store.get('taught', false)) goHome(); // a returning player on a slow connection
  };
  function ask(message) {
    hunting = true; $('netError').textContent = ''; $('lobby').hidden = true; $('wait').hidden = false; $('invite').hidden = true;
    $('waitText').textContent = t('connecting'); Net.begin(message);
  }
  const hunt = () => ask({ t: 'quick' });
  const myName = () => { if (!Site.name) store.set('name', $('name').value.trim()); return playerName(); };

  function receive(m) {
    const fresh = !net || net.game !== m.game;
    if (fresh) {
      for (const d of document.querySelectorAll('dialog[open]')) if (d.id !== 'rules') d.close();
      clearTimeout(botTimer); stopSeeking(); lesson = null; delete $('app').dataset.lesson;
      hunting = false; net = { game: m.game }; mode = 'free';
      idle = 0; played = 0; mine = 0; err = ''; note = ''; labels = []; slots = '';
    }
    const before = fresh ? m.g.moves : g.moves, ended = !fresh && g.over;
    g = m.g; played = m.time || played; // the server's count survives a reload
    Object.assign(net, { foe: m.foe, here: m.here, sent: false, lost: false, result: m.result, at: performance.now(), left: m.left, bank: m.bank });
    if (m.here) net.until = 0; else if (!net.until) net.until = performance.now() + 30000;
    if (ended) return;
    if (fresh) { if (Net.room) Site.inRoom(Net.room, false); show('game'); renderNames(); sound('star'); }
    if (g.moves > before && g.last) {
      landed(g.last, g.last.p);
      if (m.auto && g.last.p === ME) note = t('auto');
    }
    beginTurn(); tickOnline();
  }
  function tickOnline() { // the server's clock, counted down locally between messages
    const gone = (performance.now() - net.at) / 1000;
    clock = Math.max(0, net.left - gone);
    bank = Math.max(0, net.bank - Math.max(0, gone - net.left));
  }
  Net.on = (m) => {
    if (m.t === 'idle') hunting = false;
    if (m.t === 'waiting' && !m.code) return seeking ? closeFound() : playMeanwhile(); // or: the player who was found left again
    if (m.t === 'found') return openFound(m.left);
    if (m.t === 'asking') { clearInterval(foundTimer); $(seeking ? 'foundText' : 'waitText').textContent = t('asking'); return; }
    if (seeking && ['missed', 'error', 'offline'].includes(m.t)) { Net.leave(); return stopSeeking(m.t === 'missed' ? 'noAnswer' : 'seekEnd'); }
    if (m.t === 'waiting') {
      if (!$('online').open) openOnline();
      hunting = true; waitRoom(m.code); }
    if (m.t === 'state') receive(m);
    if (m.t === 'error' || m.t === 'offline') { Site.left(); net = null; hunting = false; if (screen !== 'home') goHome(); openOnline(t('netErrors')[m.why || 'offline']); }
    if (m.t === 'lost' && !net) $('waitText').textContent = t('lost');
    if (!net) return;
    if (m.t === 'foe') { net.here = m.here; net.until = m.here ? 0 : performance.now() + m.left * 1000; }
    if (m.t === 'lost') { net.lost = true; aim = ghost = null; }
    if (m.t === 'gone') net.gone = true;
    if (m.t === 'again') net.wants = true;
    if (screen === 'result') renderResult(); else if (m.t !== 'state') render();
  };

  // ---------- clock ----------
  let before = performance.now();
  function frame(now) {
    const dt = Math.min(0.5, (now - before) / 1000);
    before = now;
    Site.playing(screen === 'game' && !g.over && !dialogOpen());
    if (net && screen === 'game' && !g.over) {
      played += dt;
      if (!net.lost) { tickOnline(); renderClock(); }
      if (!net.here) renderStatus();
    } else if (screen === 'game' && !g.over && !paused()) {
      if (g.started[ME]) played += dt;
      if (myTurn() && timed()) {
        if (clock > 0) clock -= dt; else bank -= dt;
        renderClock();
        if (clock <= 0 && bank <= 0) {
          bank = 0; idle++;
          commit(E.chooseMove(g, 'normal'));
          if (!g.over) { note = t('auto'); renderStatus(); }
          if (idle >= 2 && !g.over) { idle = 0; bank = BANK; $('away').showModal(); }
        }
      }
    }
    if (dirty) draw(now);
    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  for (let i = 0; i < E.HAND; i++) {
    const b = document.createElement('button');
    let from = null, dragging = false;
    b.setAttribute('aria-label', `${i + 1}`);
    b.addEventListener('pointerdown', (ev) => {
      setTouch(ev.pointerType !== 'mouse');
      if (ev.button || !myTurn()) return;
      select(i); from = [ev.clientX, ev.clientY]; dragging = false;
      b.setPointerCapture(ev.pointerId);
    });
    b.addEventListener('pointermove', (ev) => {
      if (!from) return;
      if (!dragging && Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) > 8) dragging = true;
      if (dragging) aimAt(ev);
    });
    b.addEventListener('pointerup', (ev) => {
      if (dragging && from && aimAt(ev) && ev.pointerType === 'mouse') placeGhost();
      from = null; dragging = false;
    });
    b.addEventListener('pointercancel', () => { from = null; dragging = false; });
    b.addEventListener('click', () => select(i));
    $('hand').append(b);
  }
  board.addEventListener('pointerdown', (ev) => {
    if (ev.button || !myTurn()) return;
    setTouch(ev.pointerType !== 'mouse');
    if (ev.pointerType !== 'mouse') board.setPointerCapture(ev.pointerId);
    aimAt(ev);
    if (ev.pointerType === 'mouse') placeGhost();
  });
  board.addEventListener('pointerup', (ev) => { if (ev.pointerType !== 'mouse' && ghost && !ghost.ok) explain(); });
  board.addEventListener('pointermove', (ev) => { if (screen === 'game' && (ev.pointerType === 'mouse' || ev.buttons)) aimAt(ev); });
  board.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !keyboard) { aim = null; updateGhost(); } });
  // Wheel over the board or hand: next / previous playable piece. Small trackpad deltas add up to one step.
  let wheelSum = 0, wheelAt = 0;
  const onWheel = (ev) => {
    if (ev.ctrlKey || screen !== 'game') return; // ctrl + wheel is browser zoom
    ev.preventDefault();
    if (!myTurn() || paused()) return;
    const now = performance.now(), step = ev.deltaMode ? ev.deltaY * 40 : ev.deltaY;
    if (now - wheelAt > 250 || step * wheelSum < 0) wheelSum = 0;
    wheelAt = now;
    wheelSum += step;
    if (Math.abs(wheelSum) < 50) return;
    const dir = Math.sign(wheelSum);
    wheelSum = 0;
    for (let k = 1; k < E.HAND; k++) {
      const i = (sel + dir * k + E.HAND * k) % E.HAND, x = g.hands[ME][i];
      if (x !== null && E.fits(g, ME, x)) { select(i); return; }
    }
  };
  board.addEventListener('wheel', onWheel, { passive: false });
  $('hand').addEventListener('wheel', onWheel, { passive: false });

  $('rotate').onclick = () => turnPiece('rotate');
  $('flip').onclick = () => turnPiece('flip');
  $('place').onclick = placeGhost;
  // Ask before a game in progress is thrown away.
  function leaveBy(act, title, label) {
    if (screen !== 'game' || g.over || (!net && mine < 3)) return act();
    $('quitTitle').textContent = t(title); $('quitText').textContent = t(net ? 'quitText' : 'clearText'); $('giveUp').textContent = t(label);
    $('giveUp').onclick = () => { $('quit').close(); act(); };
    $('quit').showModal();
  }
  $('home').onclick = () => leaveBy(goHome, 'quitTitle', 'leave');
  $('stay').onclick = () => $('quit').close();
  $('finish').onclick = finishNow;
  $('netplay').onclick = () => openOnline();
  $('closeOnline').onclick = () => $('online').close();
  $('online').addEventListener('close', () => { if (hunting) { Net.leave(); hunting = false; } });
  $('quick').onclick = hunt;
  $('create').onclick = () => ask({ t: 'create', name: myName() });
  $('join').onsubmit = (ev) => { ev.preventDefault(); const code = $('joinCode').value.trim(); if (code) ask({ t: 'join', code, name: myName() }); };
  $('cancel').onclick = () => { Net.leave(); hunting = false; openOnline(); };
  $('seek').onclick = () => { Net.leave(); stopSeeking('seekEnd'); };
  $('joinFound').onclick = () => { $('joinFound').disabled = true; Net.send({ t: 'ready' }); };
  $('stayBot').onclick = () => { Net.leave(); stopSeeking('seekEnd'); };
  $('found').addEventListener('cancel', (ev) => { ev.preventDefault(); $('stayBot').click(); });
  $('copy').onclick = async () => {
    $('link').select();
    try { await navigator.clipboard.writeText($('link').value); } catch { document.execCommand('copy'); }
    $('copy').textContent = t('copied');
  };
  $('restart').onclick = () => leaveBy(() => (lesson ? teach(0) : start()), 'againTitle', 'restart');
  $('all').onclick = openLadder;
  $('go').onclick = () => (store.get('taught', false) ? enter('ladder', upTo()) : enter('practice'));
  $('skip').onclick = () => enter('ladder', upTo());
  $('practice').onclick = () => enter('practice');
  document.querySelectorAll('[data-level]').forEach((b) => { b.onclick = () => { level = b.dataset.level; store.set('level', level); enter('free'); }; });
  $('help').onclick = () => $('rules').showModal();
  $('closeRules').onclick = () => $('rules').close();
  $('theme').onclick = openThemes;
  $('closeThemes').onclick = () => $('themes').close();
  $('closeLadder').onclick = () => $('ladder').close();
  $('back').onclick = () => $('away').close();
  $('mute').onclick = () => { muted = !muted; store.set('muted', muted); applyText(); };
  $('lang').onclick = () => { lang = lang === 'ko' ? 'en' : 'ko'; store.set('lang', lang); applyText(); renderHome(); };

  const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  addEventListener('keydown', (ev) => {
    if (!myTurn() || paused() || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const is = (k) => ev.key.toLowerCase() === k || ev.code === 'Key' + k.toUpperCase(); // code covers the Korean IME
    if (is('z')) turnPiece('rotate');
    else if (is('x')) turnPiece('flip');
    else if ('123'.includes(ev.key)) select(ev.key - 1);
    else if (ARROWS[ev.key]) {
      ev.preventDefault();
      const o = E.ORIENT[g.hands[ME][sel]][ori], d = ARROWS[ev.key];
      const at = ghost ? [ghost.c + d[0], ghost.r + d[1]] : [E.STARTS[0][1], E.STARTS[0][0]];
      const lim = (v, hi) => Math.max(0, Math.min(hi, v));
      keyboard = true;
      aim = { x: lim(at[0], N - o.w) + o.w / 2, y: lim(at[1], N - o.h) + o.h / 2, snap: false };
      updateGhost(); $('place').disabled = !ghost.ok;
    } else if (ev.key === 'Enter' && ev.target.tagName !== 'BUTTON') placeGhost();
  });
  new ResizeObserver(() => { dirty = true; }).observe(board);
  addEventListener('resize', render);

  A.use(theme);
  applyText();
  if (document.fonts) document.fonts.load('700 16px Rubik').then(() => { applyText(); dirty = true; }, () => {}); // the canvas needs a redraw once the font is in
  // First visit: straight into the guided game. Afterwards the home screen offers the next opponent in one click.
  $('name').value = store.get('name', '');
  const invited = new URLSearchParams(location.search).get('room');
  if (invited) history.replaceState(null, '', location.pathname);
  function begin({ room, instant }) {
    if (room && room !== Net.savedRoom()) joinRoom(room);
    else if (Net.restore()) { goHome(); hunting = true; } // the page was reloaded during a match
    else if (instant) { goHome(); openOnline(); ask({ t: 'create', name: playerName() }); } // "play with friends" on the site
    else if (store.get('taught', false)) goHome(); else enter('practice');
  }
  if (invited || !Site.present) begin({ room: invited });
  else { // give the site a moment to say how the game was opened
    goHome();
    let begun = false;
    const once = (how) => {
      const idle = screen === 'home' && !document.querySelector('dialog[open]') && !hunting;
      if (!begun && idle) begin(how); else if (how.room) joinRoom(how.room);
      begun = true;
    };
    setTimeout(() => { if (!begun) once({}); }, 2500);
    Site.ready.then(once);
  }
  requestAnimationFrame(frame);
})();
