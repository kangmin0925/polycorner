// Flat 2D drawing. A theme is only a set of colours plus a few switches, so adding one means adding an entry here.
window.Art = (function () {
  'use strict';
  const THEMES = {
    // board: page, shade, line, bold | blocks: edge, me, foe, bonus, onBonus, ghost, off | interface: ink, soft, panel, hover, rule, main, bad
    basic: {
      page: '#f8f8f8', shade: '#e3e7ee', line: '#8a91a5', bold: '#4c5470', edge: '#1c2440', me: '#2f6ff2', foe: '#ff7f50', bonus: '#ffd95a', onBonus: '#1c2440', ghost: '#a9c2fb', ghostEdge: '#5f7fc9', off: '#b9bfcc',
      ink: '#1c2440', soft: '#69718a', panel: '#ffffff', hover: '#e6ebf5', rule: '#ccd1db', main: '#2f6ff2', bad: '#c4161c',
    },
    dark: {
      page: '#15181f', shade: '#1f242e', line: '#363d4c', bold: '#667089', edge: '#0c0e13', me: '#4d8dff', foe: '#ff8a5c', bonus: '#e9bd3d', onBonus: '#15181f', ghost: '#2b4a80', ghostEdge: '#4d8dff', off: '#4a5264',
      ink: '#eceff5', soft: '#a0a8ba', panel: '#1c2029', hover: '#2a303d', rule: '#363d4c', main: '#2f6ff2', bad: '#ff8080',
    },
    brick: { // pieces are single bricks with round studs; the board is a baseplate
      page: '#dfe3e6', shade: '#dfe3e6', line: '#dfe3e6', bold: '#8d979e', peg: '#c9cfd3', edge: '#1e2328', me: '#1668c7', foe: '#d8322b', bonus: '#f7c51e', onBonus: '#1e2328', ghost: '#8fb6e2', ghostEdge: '#1668c7', off: '#a9b1b7',
      join: true, stud: 'rgba(255,255,255,.24)', plain: true, around: '#ffffff',
      ink: '#1e2328', soft: '#5f6970', panel: '#ffffff', hover: '#eceff1', rule: '#cdd3d7', main: '#1668c7', bad: '#c4161c',
    },
  };
  let C = THEMES.basic;
  function use(id) {
    C = THEMES[id] || THEMES.basic;
    const css = document.documentElement.style;
    for (const k of ['ink', 'soft', 'panel', 'hover', 'rule', 'main', 'bad', 'me', 'foe', 'off']) css.setProperty('--' + k, C[k]);
    css.setProperty('--page', C.around || C.page);
    css.colorScheme = id === 'dark' ? 'dark' : 'light';
  }

  // Every line is snapped to whole pixels, so x(i) is the pixel position of grid line i.
  const snap = (u, o = 0) => (i) => Math.round(o + i * u);

  function grid(ctx, rows, cols, x, y, d) {
    ctx.fillStyle = C.page; ctx.fillRect(x(0), y(0), x(cols) - x(0), y(rows) - y(0));
    ctx.fillStyle = C.shade;
    for (let r = 0; r < rows; r += 3) for (let c = 0; c < cols; c += 3) if ((r + c) % 2) ctx.fillRect(x(c), y(r), x(Math.min(cols, c + 3)) - x(c), y(Math.min(rows, r + 3)) - y(r));
    if (C.peg) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) disc(ctx, r, c, x, y, 0.3, C.peg);
    for (const bold of [false, true]) {
      if (C.plain && !bold) continue;
      const w = Math.max(1, Math.round(d * (bold ? 2 : 1))), h = w >> 1;
      ctx.fillStyle = bold ? C.bold : C.line;
      for (let c = 0; c <= cols; c++) if ((c % 3 === 0 || c === cols) === bold && (!C.plain || c % cols === 0)) ctx.fillRect(x(c) - h, y(0) - h, w, y(rows) - y(0) + w);
      for (let r = 0; r <= rows; r++) if ((r % 3 === 0 || r === rows) === bold && (!C.plain || r % rows === 0)) ctx.fillRect(x(0) - h, y(r) - h, x(cols) - x(0) + w, w);
    }
  }
  function disc(ctx, r, c, x, y, size, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc((x(c) + x(c + 1)) / 2, (y(r) + y(r + 1)) / 2, size * (x(c + 1) - x(c)), 0, 7); ctx.fill();
  }
  function cells(ctx, list, x, y, d, fill, edge = C.edge) { // one piece: [[row, col]...]
    const w = Math.max(1, Math.round(d * 2)), h = w >> 1, has = new Set(list.map(([r, c]) => r * 99 + c));
    for (const [r, c] of list) { ctx.fillStyle = edge; ctx.fillRect(x(c) - h, y(r) - h, x(c + 1) - x(c) + w, y(r + 1) - y(r) + w); }
    for (const [r, c] of list) {
      const right = C.join && has.has(r * 99 + c + 1) ? w : 0, down = C.join && has.has(r * 99 + 99 + c) ? w : 0;
      const X = x(c) - h + w, Y = y(r) - h + w, W = x(c + 1) - x(c) - w, H = y(r + 1) - y(r) - w;
      ctx.fillStyle = fill; ctx.fillRect(X, Y, W + right, H); ctx.fillRect(X, Y, W, H + down);
      if (right && down && has.has(r * 99 + 100 + c)) ctx.fillRect(X, Y, W + right, H + down);
      if (C.stud && fill !== C.off) disc(ctx, r, c, x, y, 0.29, C.stud);
    }
  }
  function bonus(ctx, r, c, x, y, d, n) {
    const w = Math.max(1, Math.round(d)), u = x(c + 1) - x(c);
    ctx.fillStyle = C.bonus; ctx.fillRect(x(c) + w, y(r) + w, u - w, y(r + 1) - y(r) - w);
    text(ctx, '+' + n, (x(c) + x(c + 1)) / 2, (y(r) + y(r + 1)) / 2, u * 0.46, C.onBonus);
  }
  const font = (size) => `700 ${size}px Rubik, "Segoe UI", "Malgun Gothic", sans-serif`;
  function text(ctx, s, x, y, size, color) {
    ctx.fillStyle = color; ctx.font = font(size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y + size * 0.05);
  }
  function canvas(w, h, d) {
    const el = document.createElement('canvas');
    el.width = Math.round(w * d); el.height = Math.round(h * d); el.style.width = w + 'px'; el.style.height = h + 'px';
    return el;
  }

  function piece(list, px, fill, edge) {
    const d = window.devicePixelRatio || 1, w = Math.max(...list.map((q) => q[1])) + 1, h = Math.max(...list.map((q) => q[0])) + 1;
    const el = canvas(w * px + 2, h * px + 2, d), at = snap(px * d, d);
    cells(el.getContext('2d'), list, at, at, d, fill, edge);
    return el;
  }

  // Rule pictures.
  function figure(kind) {
    const d = window.devicePixelRatio || 1, px = 26, el = canvas(6 * px + 2, 3 * px + 2, d), ctx = el.getContext('2d'), at = snap(px * d, d);
    grid(ctx, 3, 6, at, at, d);
    const P = { corner: [[[1, 1], [1, 2], [0, 1]], [[2, 3], [2, 4]]], side: [[[0, 1], [1, 1], [1, 2]], [[1, 3], [1, 4]]], star: [[[1, 1], [1, 2], [1, 3]]] }[kind];
    for (const one of P) cells(ctx, one, at, at, d, C.me);
    if (kind === 'star') { bonus(ctx, 1, 4, at, at, d, 3); bonus(ctx, 0, 0, at, at, d, 5); }
    ctx.lineWidth = 3 * d; ctx.strokeStyle = kind === 'corner' ? '#fff' : '#d3202a';
    if (kind === 'corner') { ctx.fillStyle = '#fff'; ctx.strokeStyle = C.edge; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.arc(at(3), at(2), 5 * d, 0, 7); ctx.fill(); ctx.stroke(); }
    if (kind === 'side') { ctx.lineWidth = 5 * d; ctx.beginPath(); ctx.moveTo(at(3), at(1)); ctx.lineTo(at(3), at(2)); ctx.stroke(); }
    return el;
  }

  // A small board that shows what a theme looks like.
  function sample(id) {
    const was = C, d = window.devicePixelRatio || 1, px = 22, el = canvas(6 * px + 2, 6 * px + 2, d), ctx = el.getContext('2d'), at = snap(px * d, d);
    C = THEMES[id];
    grid(ctx, 6, 6, at, at, d);
    bonus(ctx, 4, 1, at, at, d, 3);
    cells(ctx, [[0, 0], [0, 1], [1, 1]], at, at, d, C.me); cells(ctx, [[2, 2], [3, 2], [2, 3]], at, at, d, C.me);
    cells(ctx, [[5, 3], [5, 4], [5, 5], [4, 4]], at, at, d, C.foe); cells(ctx, [[3, 5], [2, 5], [1, 5]], at, at, d, C.foe);
    C = was;
    return el;
  }

  return { get C() { return C; }, THEMES, use, sample, snap, grid, cells, bonus, font, text, piece, figure };
})();
