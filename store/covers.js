// Draws the three CrazyGames covers and the itch.io one: node store/covers.js  (needs Chrome)
// Each map is the top part of the board; the bottom is the same position turned by 180 degrees with the colours swapped.
// a-m: blue pieces, n-z: orange pieces, *: bonus cell. The layouts follow the rules of the game, and the script checks that.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// SCALE and OUT are for video.js, which needs the covers at video size.
const SCALE = +process.env.SCALE || 1, OUT = process.env.OUT || __dirname;
const C = { page: '#f8f8f8', shade: '#e3e7ee', line: '#8a91a5', edge: '#1c2440', blue: '#2f6ff2', orange: '#ff7f50', bonus: '#ffd95a' };
const COVERS = [
  { name: 'landscape', w: 1920, h: 1080, cell: 120, lines: [['PolyCorner', 292]], top: ['aaa..ccc..eee..o', 'a..b.c..dd...nn.', '..bbb.*.dd..*.nn'] },
  { name: 'portrait', w: 800, h: 1200, cell: 100, lines: [['Poly', 200], ['Corner', 200]], top: ['a..ccc.p', 'aa.c.oo.', '..b.*..n', '.bb..nnn'] },
  { name: 'square', w: 800, h: 800, cell: 100, lines: [['Poly', 200], ['Corner', 200]], top: ['aa..cc.o', 'a.bb.*n.'] },
  { name: 'itch', w: 1250, h: 1000, out: [1260, 1000], cell: 125, lines: [['PolyCorner', 196]], top: ['aa..cc..nn', 'a.bb..*.n.', '...b..oo..'] }, // 315:250, stretched by under 1%
];
const font = fs.readFileSync(path.join(__dirname, '../src/rubik.woff2')).toString('base64');

function check(cells, name) {
  const at = new Map(cells.map((x) => [x.r + ',' + x.c, x])), linked = new Map();
  for (const x of cells.filter((y) => y.id !== '*')) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const y = at.get(x.r + dr + ',' + (x.c + dc));
    if (!y || y.id === '*' || y.color !== x.color || y.id === x.id) continue;
    if (!dr || !dc) throw Error(`${name}: ${x.id} and ${y.id} share a side`);
    linked.set(x.id, 1); linked.set(y.id, 1);
  }
  for (const x of cells) if (x.id !== '*' && !linked.has(x.id)) throw Error(`${name}: ${x.id} touches no corner`);
}
for (const { name, w, h, cell, lines, top, out: [W, H] = [w, h] } of COVERS) {
  const rows = h / cell, cols = w / cell, cells = [];
  top.forEach((row, r) => { if (row.length !== cols) throw Error(name + ' row ' + r); [...row].forEach((id, c) => {
    if (id === '.') return;
    const blue = id < 'n';
    cells.push({ r, c, id, color: id === '*' ? C.bonus : blue ? C.blue : C.orange }, { r: rows - 1 - r, c: cols - 1 - c, id: id === '*' ? id : id + "'", color: id === '*' ? C.bonus : blue ? C.orange : C.blue });
  }); });
  check(cells, name);
  const band = [top.length, rows - top.length], inBand = (r) => r >= band[0] && r < band[1], e = Math.round(cell / 15), s = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!inBand(r)) s.push(`<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="${(r + c) % 2 ? C.shade : C.page}"/>`);
  for (const x of cells.filter((y) => y.id === '*')) s.push(`<rect x="${x.c * cell}" y="${x.r * cell}" width="${cell}" height="${cell}" fill="${x.color}"/>`);
  for (const x of cells.filter((y) => y.id !== '*')) s.push(`<rect x="${x.c * cell - e / 2}" y="${x.r * cell - e / 2}" width="${cell + e}" height="${cell + e}" fill="${C.edge}"/>`);
  for (const x of cells.filter((y) => y.id !== '*')) s.push(`<rect x="${x.c * cell + e / 2}" y="${x.r * cell + e / 2}" width="${cell - e}" height="${cell - e}" fill="${x.color}"/>`);
  const step = lines[0][1] * 0.86, mid = h / 2 - (step * (lines.length - 1)) / 2;
  lines.forEach(([text, size], i) => s.push(`<text x="${w / 2 - size * 0.01}" y="${mid + i * step + size * 0.35}" font-size="${size}" text-anchor="middle" fill="${C.edge}">${text}</text>`));
  const html = `<!doctype html><style>@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${font})}body{margin:0;background:${C.page}}svg{display:block}text{font:800 1px R;letter-spacing:-.02em}</style><svg width="${W}" height="${H}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${s.join('').replace(/<text ([^>]*)font-size="(\d+)"/g, '<text $1style="font-size:$2px"')}</svg>`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-')), page = path.join(tmp, 'page.html'), out = path.join(OUT, `cover-${name}-${W}x${H}.png`);
  fs.writeFileSync(page, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--force-device-scale-factor=' + SCALE, `--user-data-dir=${path.join(tmp, 'profile')}`, '--virtual-time-budget=2000', `--window-size=${W},${H}`, `--screenshot=${out}`, 'file:///' + page.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 40000 });
  const b = fs.readFileSync(out);
  console.log(path.basename(out), b.readUInt32BE(16) + 'x' + b.readUInt32BE(20), Math.round(b.length / 1024) + ' KB');
}
