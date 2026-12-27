// Records the two CrazyGames preview videos from the real game: node store/video.js landscape|portrait  (needs Chrome and ffmpeg)
// The page runs on a clock this script controls, so every frame is exact and the game plays at its normal speed.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FORMATS = { landscape: { w: 960, h: 540, scale: 2, cover: [1, '1920x1080'], touch: false }, portrait: { w: 540, h: 810, scale: 2, cover: [1.35, '800x1200'], touch: true } };
// SEED and RIVAL (0-9) pick the recorded game; SEARCH=1 only looks for a close one.
const RIVAL = process.env.RIVAL || 4, SEED = process.env.SEARCH ? 0 : +process.env.SEED || 34;
const name = process.argv[2], F = FORMATS[name], FPS = 30, MAX = 19.5 * FPS;
if (!F) throw Error('landscape or portrait?');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CLOCK = `(() => { let t = 0, id = 1, seed = SEED; const timers = new Map(), rafs = [], base = 1.8e12;
  performance.now = () => t; Date.now = () => base + t;
  Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  window.setTimeout = (f, d = 0, ...a) => { timers.set(id, { at: t + d, f: () => f(...a) }); return id++; }; window.clearTimeout = (i) => timers.delete(i);
  window.requestAnimationFrame = (f) => { rafs.push(f); return 0; };
  window.__tick = (ms) => { t += ms; for (const [i, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (x.at <= t && timers.has(i)) { timers.delete(i); x.f(); } for (const f of rafs.splice(0)) f(t); };
  Element.prototype.setPointerCapture = () => {};
  for (const [k, v] of Object.entries({ lang: 'en', taught: true, cleared: RIVAL, muted: false, theme: 'basic' })) localStorage.setItem('cd.' + k, JSON.stringify(v));
})();`;
const PLAYER = `(() => { const E = window.Engine, D = (i) => document.getElementById(i), touch = TOUCH, type = touch ? 'touch' : 'mouse';
  window.__state = () => ({ screen: D('app').dataset.screen, moves: __s().g.moves, mine: D('app').dataset.screen === 'game' && !__s().g.over && __s().g.turn === 0, title: D('rTitle').textContent, me: +D('s0').textContent, foe: +D('s1').textContent, last: __s().g.last && __s().g.last.p });
  window.__plan = () => { const g = __s().g, m = E.chooseMove(g, 'hard'), i = g.hands[0].indexOf(m.shape), s = E.ORIENT[m.shape][m.o]; return { i, o: m.o, x: m.c + s.w / 2, y: m.r + s.h / 2 }; };
  window.__pick = (i) => document.querySelectorAll('#hand button')[i].click();
  window.__turn = (o) => { const now = __s().ori; if (now === o) return false; D((now >> 2) !== (o >> 2) ? 'flip' : 'rotate').click(); return true; };
  const send = (kind, x, y) => { const b = D('board'), r = b.getBoundingClientRect(), u = (r.width - 4) / E.N; b.dispatchEvent(new PointerEvent(kind, { pointerId: 1, pointerType: type, buttons: 1, bubbles: true, clientX: r.left + 2 + x * u, clientY: r.top + 2 + (y + (touch ? 2.1 : 0)) * u })); };
  window.__aim = (x, y) => send('pointermove', x, y);
  window.__drop = (x, y) => { const n = __s().g.moves; if (touch) { send('pointerup', x, y); D('place').click(); } else send('pointerdown', x, y); return __s().g.moves > n; };
  window.__theme = (k) => { D('theme').click(); document.querySelectorAll('#themeList button')[k].click(); D('themes').close(); };
  if (touch) document.body.classList.add('touch');
})();`;

(async () => {
  setTimeout(() => { console.error('took too long'); process.exit(1); }, 230000).unref();
  const page = path.join(tmp, 'game.html'), src = fs.readFileSync(path.join(__dirname, '../game.html'), 'utf8').replace(/\r/g, '');
  const end = '  requestAnimationFrame(frame);\n})();';
  if (src.split(end).length !== 2) throw Error('game.js changed: cannot find its last line');
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
  process.on('exit', () => chrome.kill());
  const portFile = path.join(tmp, 'profile', 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) && i < 100; i++) await wait(100);
  await wait(200);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0], target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1e9 }), pending = new Map();
  await new Promise((r) => ws.on('open', r));
  let n = 0;
  ws.on('message', (d) => { const m = JSON.parse(d); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((ok, no) => { pending.set(++n, (m) => (m.error ? no(Error(method + ' ' + m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async (code) => { const r = await cdp('Runtime.evaluate', { expression: code, returnByValue: true }); if (r.exceptionDetails) throw Error(code.slice(0, 80) + ': ' + (r.exceptionDetails.exception.description || '')); return r.result.value; };
  await cdp('Emulation.setDeviceMetricsOverride', { width: F.w, height: F.h, deviceScaleFactor: F.scale, mobile: false });
  await cdp('Page.enable');

  let ff = null, frames = 0, on = false;
  const shot = async () => { const { data } = await cdp('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }); if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r)); frames++; };
  const tick = async (k = 1) => { for (let i = 0; i < k; i++) { await run(`__tick(${1000 / FPS})`); if (on && frames < MAX) await shot(); } };
  let at = [4.5, 4.5];
  async function turn() { // one move by the player, the way a person does it: pick, turn, slide, place
    const p = await run('__plan()');
    if (on) await tick(5);
    await run(`__pick(${p.i})`); await run(`__aim(${at})`);
    if (on) await tick(5);
    while (await run(`__turn(${p.o})`)) if (on) await tick(4);
    const steps = on ? 14 : 1, from = at;
    for (let i = 1; i <= steps; i++) { const k = i / steps, e = k * k * (3 - 2 * k); at = [from[0] + (p.x - from[0]) * e, from[1] + (p.y - from[1]) * e]; await run(`__aim(${at})`); if (on) await tick(); }
    if (on) await tick(5);
    if (!(await run(`__drop(${at})`))) throw Error('move refused: ' + JSON.stringify(p));
    await tick();
  }
  async function load(seed) {
    fs.writeFileSync(page, src.replace('<head>', () => `<head><script>${CLOCK.replace('SEED', seed).replace('RIVAL', RIVAL)}</script>`).replace(end, () => '  window.__s = () => ({ g, ori });\n' + end));
    await cdp('Page.navigate', { url: 'file:///' + page.replace(/\\/g, '/') });
    for (let i = 0; i < 100; i++) { await wait(50); if (await run(`document.readyState === 'complete' && !!window.__s && [...document.fonts].every((f) => f.status === 'loaded')`)) break; }
    await run(PLAYER.replace('TOUCH', F.touch)); at = [4.5, 4.5];
    await tick(); await run(`document.getElementById('go').click()`); await tick();
  }
  const state = () => run('__state()');
  async function until(stop) { for (let s; !(await stop((s = await state())));) { if (s.mine) await turn(); else await tick(on ? 1 : 10); } }

  // Find a close game the player wins, with both sides still placing near the end. The same seed then plays the same game again.
  let seed = SEED ? SEED - 1 : 0, total;
  for (const t0 = Date.now(); ;) {
    let foeLast = 0;
    await load(++seed); await until((s) => { if (s.last === 1) foeLast = s.moves; return s.screen === 'result'; });
    const s = await state(), lead = s.me - s.foe; total = s.moves;
    console.log(name, 'rival', RIVAL, 'seed', seed, s.me + '-' + s.foe, 'moves', total, 'last by rival', foeLast);
    if (SEED || (lead > 0 && lead <= 9 && total - foeLast <= 2)) break;
    if (Date.now() - t0 > 50000) throw Error('no close game found');
  }
  if (process.env.SEARCH) process.exit(0);

  const out = path.join(__dirname, `preview-${name}-${F.w * F.scale}x${F.h * F.scale}.mp4`);
  ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'png', '-r', String(FPS), '-i', '-', '-an', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-crf', '15', '-preset', 'medium', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  execFileSync(process.execPath, [path.join(__dirname, 'covers.js')], { env: { ...process.env, SCALE: F.cover[0], OUT: tmp } });
  const cover = fs.readFileSync(path.join(tmp, `cover-${name}-${F.cover[1]}.png`));
  for (; frames < FPS; frames++) ff.stdin.write(cover);

  await load(seed);
  const part = async (theme, from, length) => { on = false; await until((s) => s.moves >= from && s.mine); await run(`__theme(${theme})`); await tick(from ? 45 : 2); on = true; const stop = frames + length; await until((s) => frames >= stop || s.screen === 'result'); };
  await part(0, 0, 6.5 * FPS);
  await part(1, Math.round(total * 0.4), 3.6 * FPS);
  await part(2, total - 3, 1e9);
  await tick(2.4 * FPS);
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log(path.basename(out), (frames / FPS).toFixed(1) + 's', (fs.statSync(out).size / 1e6).toFixed(1) + ' MB', JSON.stringify(await state()));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
