import { COLORS, PARTS, PLAIN, HATS, EYES, LINES, PURPLE, GOLD, crown } from './looks.js';
import { World, cleanName, WATER, PORT } from './game.js';
import { settings, setUpSettings, settingsOpen, openSettings, closeSettings, settingsKey, keyName } from './settings.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
let ctx = canvas.getContext('2d');
const shade = (hex, by) => `rgb(${[1, 3, 5].map((i) => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + by))).join()})`;
const DARK = COLORS.map((c) => shade(c, -60));
const LINE = COLORS.map((c) => shade(c, -18));

let ws = null;
let world = null;
let entered = false;
let mouse = { x: 0, y: 0, on: false };
const keys = new Set();
const floats = [];
let paused = null;
let pausedAt = 0;
let loose = false;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

let audio = null;
function beep(from, to, time, type = 'square', vol = 0.05) {
  if (!audio || !settings.volume) return;
  vol *= settings.volume / 10;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + time);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + time);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + time);
}

function shine() {
  [1568, 2093, 2637, 3136].forEach((f, i) => setTimeout(() => beep(f, f * 1.01, 0.35, 'sine', 0.06), i * 70));
}

const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

let pass = '';
try { pass = sessionStorage.getItem('landlordia-pass') || ''; } catch {}
let look = { ...PLAIN };
try { look = { ...PLAIN, ...JSON.parse(localStorage.getItem('landlordia-look')) }; } catch {}
for (const part of Object.keys(PARTS)) if (!Object.hasOwn(PARTS[part], look[part])) look[part] = PLAIN[part];
if (!COLORS[look.color]) look.color = null;
const saveLook = () => { try { localStorage.setItem('landlordia-look', JSON.stringify(look)); } catch {} };

let mode = 'casual';
try { if (localStorage.getItem('landlordia-mode') === 'advanced') mode = 'advanced'; } catch {}
function showMode() {
  $('mode').textContent = mode === 'advanced' ? 'Mode: Advanced' : 'Mode: Casual';
  $('mode').classList.toggle('advanced', mode === 'advanced');
}
$('mode').onclick = () => {
  mode = mode === 'advanced' ? 'casual' : 'advanced';
  try { localStorage.setItem('landlordia-mode', mode); } catch {}
  showMode();
  showTop();
};
showMode();

let top10 = null;
try { top10 = JSON.parse(localStorage.getItem('landlordia-top')); } catch {}
function showTop() {
  let list = [];
  try { list = JSON.parse(top10.data)[mode]; } catch {}
  $('top').hidden = !!paused;
  $('top-mode').textContent = mode === 'advanced' ? 'Advanced' : 'Casual';
  const me = $('name').value.trim().toLowerCase();
  const mine = list.findIndex(([name]) => name.toLowerCase() === me);
  const rows = list.slice(0, 10).map((row, i) => [i, ...row]);
  if (mine >= 10) rows.push([mine, ...list[mine]]);
  $('top-list').replaceChildren(...rows.map(([i, name, cash]) => {
    const li = document.createElement('li');
    if (i === mine) li.className = 'me';
    li.append(...[i + 1, name, `$${money(cash)}`].map((text) => Object.assign(document.createElement('span'), { textContent: text })));
    return li;
  }));
  if (!rows.length) $('top-list').append(Object.assign(document.createElement('li'), { textContent: top10 ? 'Nobody yet. Go get rich online.' : 'Loading...' }));
}
async function loadTop() {
  if (!awake) return;
  try {
    const r = await fetch(`${SERVER}/scores`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(top10 ?? {}), signal: AbortSignal.timeout(8000),
    });
    const fresh = await r.json();
    if (typeof fresh.data !== 'string') return;
    top10 = fresh;
    try { localStorage.setItem('landlordia-top', JSON.stringify(top10)); } catch {}
  } catch {}
  showTop();
}

async function unlock(code) {
  $('name').value = '';
  $('error').textContent = 'Checking...';
  try {
    const r = await fetch(`${SERVER}/unlock`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    });
    pass = (await r.json()).pass || pass;
  } catch {}
  if (!pass) { $('error').textContent = 'Names can be up to 14 letters.'; return; }
  try { sessionStorage.setItem('landlordia-pass', pass); } catch {}
  $('name').classList.add('admin');
  $('error').textContent = 'Admin on. Now type your name.';
  shine();
  $('name').focus();
}

async function join() {
  if (paused) { resume(); return; }
  if (ws || joining) return;
  const name = $('name').value.trim();
  if (name.length > 14) { unlock(name); return; }
  try { localStorage.setItem('landlord-name', name); } catch {}
  try { audio ??= new AudioContext(); } catch {}
  $('play').textContent = 'Joining...';
  $('error').textContent = '';
  joining = true;
  if (!awake) await Promise.race([waking, wait(700)]);
  if (awake) goOnline(name, () => playBots(name)); else playBots(name);
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const SERVER = document.querySelector('meta[name=server]').content || location.origin;
let joining = false;
let awake = false;
let trying = null;
let bots = false;
let offered = true;
let waking = wake();

async function wake() {
  if (location.hostname === 'localhost' && location.search === '?sleepy' && !bots) await wait(12000);
  while (!awake) {
    try {
      const r = await fetch(`${SERVER}/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(90000) });
      awake = (await r.text()) === 'ok';
    } catch {}
    if (!awake) await wait(4000);
  }
  showOffer();
  loadTop();
}

function showOffer() {
  $('offer').hidden = !(bots && awake && offered && entered && !paused && !trying);
  const key = keyName(settings.binds.cursor);
  $('offer-key').textContent = loose ? `${key} to steer again` : `${key} frees your cursor`;
}

function playBots(name) {
  const game = new World(mode === 'advanced');
  const socket = { readyState: 1, send: (s) => receive(JSON.parse(s)), close() {} };
  let me = null;
  const clock = setInterval(() => game.tick(0.05), 50);
  ws = {
    readyState: 1,
    send: (s) => { if (me) game.handle(me, JSON.parse(s)); },
    close() { clearInterval(clock); socket.readyState = 3; this.readyState = 3; },
  };
  bots = true;
  offered = true;
  me = game.join(socket, cleanName(name), look, !!pass);}

function goOnline(name, failed) {
  const sock = new WebSocket(SERVER.replace(/^http/, 'ws'));
  const early = [];
  let timer = 0;
  trying = sock;
  const fail = () => {
    if (trying !== sock) return;
    trying = null;
    clearTimeout(timer);
    sock.onclose = null;
    sock.onmessage = null;
    sock.close();
    awake = false;
    waking = wake();
    failed();
  };
  const enter = () => {
    if (trying !== sock) return;
    if (sock.readyState !== 1) { fail(); return; }
    trying = null;
    ws?.close();
    ws = sock;
    bots = false;
    if (world) {
      entered = true;
      world = null;
      floats.length = 0;
      closeSettings();
      showPaused(null);
      for (const id of ['looks', 'dead']) $(id).hidden = true;
    }
    sock.onmessage = (e) => receive(JSON.parse(e.data));
    sock.onclose = (e) => toMenu(e.code === 4000 ? 'You were kicked.' : 'Lost connection.');
    for (const data of early) receive(JSON.parse(data));
  };
  timer = setTimeout(fail, 4000);
  sock.onopen = () => sock.send(JSON.stringify({ t: 'join', name, look, pass, mode }));
  sock.onclose = fail;
  sock.onmessage = (e) => {
    early.push(e.data);
    if (early.length > 1) return;
    clearTimeout(timer);
    sock.onclose = null;
    if (world) startWipe(enter); else enter();
  };
}

$('offer-no').onclick = () => { offered = false; showOffer(); steerAgain(); };
$('offer-yes').onclick = () => {
  goOnline($('name').value.trim(), () => { toast('Online fell asleep. Waking it up again.', 3000); showOffer(); });
  showOffer();
};

function freeCursor() {
  if (loose) { steerAgain(); return; }
  loose = true;
  mouse.on = false;
  showOffer();
}
function steerAgain() {
  loose = false;
  showOffer();
}

function toMenu(message = '') {
  if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(); }
  const left = trying;
  trying = null;
  left?.close();
  ws = null;
  bots = false;
  joining = false;
  world = null;
  entered = false;
  showPaused(null);
  $('looks').hidden = true;
  keys.clear();
  floats.length = 0;
  closeSettings();
  $('error').textContent = message;
  $('play').textContent = 'Play';
  $('menu').hidden = false;
  for (const id of ['hud', 'dead', 'admin', 'corner']) $(id).hidden = true;
  loadTop();
}

function showPaused(how) {
  paused = how;
  pausedAt = performance.now();
  document.body.classList.toggle('paused', !!how);
  $('shrinking').hidden = !how;
  $('quit').hidden = !how;
  $('name').hidden = !!how;
  $('mode').hidden = !!how;
  $('top').hidden = !!how;
  $('play').textContent = how ? 'Back to game' : 'Play';
  showOffer();
}

function pause(how) {
  keys.clear();
  mouse.on = false;
  if (!world.players.has(world.id)) return;
  send({ t: 'pause' });
  world.sent = null;
  const { n, owner } = world;
  const had = [];
  for (let i = 0; i < owner.length; i++) if (owner[i] === world.id) had.push(i);
  const xs = had.map((i) => i % n);
  const ys = had.map((i) => Math.floor(i / n));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  world.had = { tiles: had, x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, size: Math.max(x1 - x0, y1 - y0) + 3 };
  showPaused(how);
  drawMyLand();
}

function resume() {
  if (!paused || wipe) return;
  const back = () => {
    if (!paused) return;
    send({ t: 'resume' });
    showPaused(null);
    world.paid = performance.now();
    showGame();
  };
  if (paused === 'settings') back(); else startWipe(back);
}

function showGame() {
  entered = true;
  joining = false;
  loose = false;
  $('error').textContent = '';
  $('menu').hidden = true;
  for (const id of ['hud', 'corner']) $(id).hidden = false;
  $('admin').hidden = !world.admin;
  showOffer();
}

function openMenu() {
  if (wipe) return;
  if (paused) { if (performance.now() - pausedAt > 400) resume(); return; }
  if (!world || !entered) return;
  if (!$('dead').hidden) { startWipe(() => toMenu()); return; }
  pause('menu');
  startWipe(() => {
    if (!paused) return;
    entered = false;
    $('menu').hidden = false;
    for (const id of ['hud', 'admin', 'corner']) $(id).hidden = true;
  });
}

function drawMyLand() {
  const { n, owner, had, id } = world;
  const c = $('my-land').getContext('2d');
  const u = 340 / had.size;
  const color = world.info.get(id)?.color ?? 0;
  const block = (i, fill, drop) => {
    c.fillStyle = fill;
    c.fillRect(170 + ((i % n) - had.x) * u - 0.3, 170 + (Math.floor(i / n) - had.y + drop) * u - 0.3, u + 0.6, u + 0.6);
  };
  const left = had.tiles.filter((i) => owner[i] === id);
  c.clearRect(0, 0, 340, 340);
  for (const i of had.tiles) block(i, owner[i] === WATER ? SEA : '#729f55', 0);
  for (const i of left) block(i, DARK[color], 0.3);
  for (const i of left) block(i, COLORS[color], 0);
  const real = [ctx, S];
  [ctx, S] = [c, u];
  c.save();
  c.translate(170 - had.x * u, 170 - had.y * u);
  for (const i of left) if (world.buildings.has(i)) drawHouse((i % n) + 0.5, Math.floor(i / n) + 0.5, world.buildings.get(i), color);
  c.restore();
  [ctx, S] = real;
  $('land-left').textContent = `Land left: ${Math.round((left.length / Math.max(1, had.tiles.length)) * 100)}%`;
}

function receive(m) {
  if (m.t === 'welcome') {
    world = {
      ...m, owner: Uint8Array.from(m.owner), buildings: new Map(m.buildings), players: new Map(), info: new Map(),
      loot: new Map(m.loot.map(([id, x, y, k]) => [id, { x, y, k }])), paths: new Map(m.trails), cam: null, rent: 0,
      board: [], shop: null, port: 0, splashes: [],
      bombs: (m.bombs ?? []).map(([i, left]) => ({ i, at: performance.now() + left * 1000 })),
    };
    const joined = world;
    const start = () => {
      if (world !== joined) return;
      showGame();
      if (m.taken) toast('Someone already has your color');
      else if (bots) toast('Playing with bots while online wakes up', 3500);
    };
    if (entered) start(); else startWipe(start);
    if (!m.admin) pass = '';
    document.activeElement?.blur();
    drawMap();
    return;
  }
  if (!world) return;
  const me = world.players.get(world.id);
  if (m.t === 'roster') {
    world.info = new Map(m.p.map(([id, name, color, worn, admin, human]) => [id, {
      name, color: color % COLORS.length, look: worn, admin, human,
    }]));
    listPlayers();
  } else if (m.t === 'admin') {
    for (const key of ['god', 'fast']) document.querySelector(`[data-do=${key}]`).classList.toggle('on', m[key]);
    $('bots').value = m.bots;
  } else if (m.t === 'taken') {
    $('error').textContent = 'Someone already has that color.';
  } else if (m.t === 'say') {
    toast(m.text, 4500);
    beep(660, 880, 0.25, 'triangle', 0.12);
  } else if (m.t === 'land') {
    for (const [i, owner, level] of m.c) {
      world.owner[i] = owner;
      if (level < 0) world.buildings.delete(i); else world.buildings.set(i, level);
    }
  } else if (m.t === 's') {
    state(m);
  } else if (m.t === 'loot') {
    world.loot.set(m.id, { x: m.x, y: m.y, k: m.k, born: performance.now() });
  } else if (m.t === 'got') {
    const l = world.loot.get(m.id);
    world.loot.delete(m.id);
    if (m.by === world.id && l) { float(l.x, l.y, `+$${m.v}`, '#fff3a0'); beep(700, 1100, 0.08); }
  } else if (m.t === 'claim') {
    if (me && m.n > 0) float(me.x, me.y - 1.6, `+${m.n} land`, '#fff');
    beep(300, 700, 0.18, 'triangle', 0.12);
  } else if (m.t === 'built') {
    toast(`Built ${BUILT[m.level]}!`);
    beep(220, 440, 0.2, 'square', 0.06);
  } else if (m.t === 'bomb') {
    world.bombs.push({ i: m.i, at: performance.now() + m.in * 1000 });
    beep(1200, 300, m.in, 'sine', 0.05);
  } else if (m.t === 'splash') {
    world.bombs = world.bombs.filter((b) => b.i !== m.i);
    world.splashes.push({ i: m.i, at: performance.now() });
    beep(140, 40, 0.9, 'sawtooth', 0.14);
    if (me && Math.hypot((m.i % world.n) - me.x, Math.floor(m.i / world.n) - me.y) < 12) beep(500, 90, 0.6, 'triangle', 0.1);
  } else if (m.t === 'guarded') {
    toast(`Your bodyguard stopped ${m.name}! Hire another one.`, 3000);
    beep(900, 400, 0.3, 'square', 0.1);
  } else if (m.t === 'kill') {
    toast(`You evicted ${m.name}! +$${money(m.cash)}`);
    beep(500, 1400, 0.3, 'triangle', 0.14);
  } else if (m.t === 'dead') {
    const why = {
      cut: `${m.by} cut your line`, broke: `You couldn't pay ${m.by}'s rent`, land: `${m.by} took all your land`,
      admin: 'An admin evicted you', idle: 'You were gone so long that your land ran out',
      water: m.by ? `${m.by}'s waterbomb sank all your land` : 'A waterbomb sank all your land',
    }[m.why];
    if (paused) { toMenu(`${why}.`); return; }
    $('why').textContent = why;
    $('stats').textContent = `Most cash: $${money(m.best)}  ·  Evicted: ${m.evictions}  ·  Lasted ${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}`;
    $('dead').hidden = false;
    world.diedAt = performance.now();
    beep(300, 50, 0.6, 'sawtooth', 0.12);
  } else if (m.t === 'alive') {
    $('dead').hidden = true;
    world.cam = null;
  }
}

function state(m) {
  const seen = new Set();
  const t = performance.now();
  for (const [id, x, y, cash, out, tiles, away, flags = 0] of m.p) {
    seen.add(id);
    let p = world.players.get(id);
    if (!p) { p = { x, y, fx: x, fy: y, look: 0 }; world.players.set(id, p); }
    if (Math.hypot(x - p.x, y - p.y) > 4) { p.x = x; p.y = y; }
    Object.assign(p, { fx: p.x, fy: p.y, tx: x, ty: y, at: t, cash, tiles, away, guard: !!(flags & 1), wall: !!(flags & 2) });
    if (out) {
      if (!world.paths.has(id)) world.paths.set(id, []);
      const path = world.paths.get(id);
      const last = path[path.length - 1];
      if (!last || Math.hypot(last[0] - x, last[1] - y) > 0.4) path.push([x, y]);
    } else {
      world.paths.delete(id);
    }
  }
  for (const id of world.players.keys()) if (!seen.has(id)) { world.players.delete(id); world.paths.delete(id); }
  const me = world.players.get(world.id);
  Object.assign(world, { rent: m.rent, build: m.build, shop: m.shop ?? null, port: m.port ?? 0 });
  $('cash').textContent = me ? `$${money(me.cash)}` : '';

  const boss = world.info.get(m.to);
  $('rent').className = m.rent ? 'owe' : '';
  $('rent').textContent = m.rent ? `-$${money(m.rent)} a second to ${boss?.name ?? 'someone'}`
    : m.free && me ? `Free rent for ${m.free}` : '';
  if (m.rent && t - (world.ticked || 0) > 260) { world.ticked = t; beep(170, 130, 0.07, 'square', 0.05); }

  const b = $('build');
  b.hidden = !me || !m.build;
  if (m.build) {
    b.textContent = `${BUILD[m.build[0]]} $${money(m.build[1])}  ·  earns $${money(world.levels[m.build[0]].pay)}/s`;
    b.classList.toggle('poor', !me || me.cash < m.build[1]);
  }
  showShop(me);
}

const BUILD = ['Build house', 'Upgrade to apartments', 'Upgrade to hotel', 'Upgrade to skyscraper', 'Upgrade to mega tower'];
const BUILT = ['a house', 'apartments', 'a hotel', 'a skyscraper', 'a mega tower', 'a port'];
const money = (n) => (n >= 999500 ? `${(n / 1000000).toFixed(1)}M` : n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(Math.floor(n)));

const SHOP = [['guard', 'Bodyguard'], ['wall', 'Wall'], ['port', 'Port'], ['bomb', 'Waterbomb']];
const buy = (what) => send({ t: 'buy', what });
const shopButtons = SHOP.map(([what]) => {
  const b = document.createElement('button');
  b.className = what;
  b.onclick = () => { buy(what); b.blur(); };
  const icon = document.createElement('canvas');
  icon.width = icon.height = 120;
  b.append(icon, document.createElement('span'));
  return b;
});
$('shop').append(...shopButtons);

function showShop(me) {
  $('shop').hidden = !world.shop || !me;
  document.body.classList.toggle('shopping', !$('shop').hidden);
  if ($('shop').hidden) return;
  SHOP.forEach(([what, name], k) => {
    const [cost, no] = world.shop[what];
    const b = shopButtons[k];
    const text = `${keyName(settings.binds[what])}  ${name}`;
    const under = no || `$${money(cost)}`;
    if (b.dataset.text !== text + under) {
      b.dataset.text = text + under;
      b.lastChild.replaceChildren(text, Object.assign(document.createElement('small'), { textContent: under }));
    }
    b.classList.toggle('poor', !!no || me.cash < cost);
  });
}

function toast(text, time = 1700) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), time);
}
const float = (x, y, text, color) => floats.push({ x, y, text, color, at: performance.now() });

$('menu').addEventListener('submit', (e) => { e.preventDefault(); join(); });
try { $('name').value = localStorage.getItem('landlord-name') || ''; } catch {}
$('leave').onclick = () => { $('leave').blur(); openMenu(); };
$('quit').onclick = () => { if (!wipe) startWipe(() => toMenu()); };
$('again').onclick = () => send({ t: 'again' });
$('build').onclick = () => { send({ t: 'build' }); $('build').blur(); };

function point(e) {
  if (settings.noMouse || paused || loose || settingsOpen()) return;
  mouse = { x: e.clientX, y: e.clientY, on: true };
}
addEventListener('pointermove', point);
canvas.addEventListener('pointerdown', (e) => {
  if (!world || !entered) return;
  if (loose) { steerAgain(); return; }
  point(e);
  if (e.pointerType === 'mouse' && settings.click) send({ t: 'build' });
});

$('open-settings').onclick = openSettings;
$('game-settings').onclick = () => { if (wipe) return; $('game-settings').blur(); pause('settings'); openSettings(); };
setUpSettings(() => {
  resize();
  document.body.classList.toggle('nosweep', !settings.sweep);
  mouse.on = false;
  keys.clear();
  if (!settingsOpen() && paused === 'settings') resume();
});
addEventListener('contextmenu', (e) => { if (world) e.preventDefault(); });
addEventListener('keydown', (e) => {
  if (settingsOpen()) { settingsKey(e); return; }
  const { binds } = settings;
  if (e.code === 'Escape' || (e.code === binds.menu && !e.target.matches?.('input, select'))) {
    if (!$('looks').hidden) $('close-looks').click();
    else if (e.target.matches?.('input, select')) e.target.blur();
    else if (e.code === binds.menu && !e.repeat) openMenu();
    return;
  }
  if (!world || !entered || paused || e.target.matches?.('input, select')) return;
  if (!$('dead').hidden) {
    if ((e.code === 'Space' || e.code === 'Enter' || e.code === binds.build) && performance.now() - world.diedAt > 500) { e.preventDefault(); send({ t: 'again' }); }
    return;
  }
  if (e.code === binds.build) { e.preventDefault(); if (!e.repeat) send({ t: 'build' }); }
  if (e.code === binds.cursor) { if (!e.repeat) freeCursor(); return; }
  const thing = world.shop && SHOP.find(([what]) => binds[what] === e.code);
  if (thing) { e.preventDefault(); if (!e.repeat) buy(thing[0]); return; }
  if (e.repeat) return;
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

setInterval(() => {
  const me = world?.players.get(world.id);
  if (!me || !entered || paused) return;
  const held = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  const { binds } = settings;
  let x = held('ArrowRight', binds.right) - held('ArrowLeft', binds.left);
  let y = held('ArrowDown', binds.down) - held('ArrowUp', binds.up);
  if (x || y) mouse.on = false;
  if (mouse.on) {
    x = mouse.x - innerWidth / 2;
    y = mouse.y - innerHeight / 2;
    if (Math.hypot(x, y) < 30) { x = 0; y = 0; }
  }
  const key = `${x},${y}`;
  if (key !== world.sent) { world.sent = key; send({ t: 'go', x, y }); }
}, 50);

$('name').classList.toggle('admin', !!pass);
$('open-looks').onclick = () => { $('looks').hidden = false; $('menu').hidden = true; };
$('close-looks').onclick = () => {
  $('looks').hidden = true;
  $('menu').hidden = false;
  $('error').textContent = '';
  if (paused) send({ t: 'look', look });
};
{
  const h = document.createElement('h2');
  h.textContent = 'Color';
  const row = document.createElement('div');
  row.id = 'colors';
  const choices = [null, ...COLORS.keys()];
  choices.forEach((color) => {
    const b = document.createElement('button');
    if (color === null) b.textContent = 'Any';
    else { b.style.background = COLORS[color]; b.ariaLabel = `Color ${color + 1}`; }
    b.classList.toggle('on', look.color === color);
    b.onclick = () => {
      look.color = color;
      saveLook();
      for (const other of row.children) other.classList.toggle('on', other === b);
    };
    row.append(b);
  });
  $('parts').append(h, row);
}
for (const [part, title] of [['hat', 'Hat'], ['eyes', 'Eyes'], ['line', 'Line']]) {
  const h = document.createElement('h2');
  h.textContent = title;
  const row = document.createElement('div');
  for (const [id, [label]] of Object.entries(PARTS[part])) {
    const b = document.createElement('button');
    b.textContent = label;
    b.classList.toggle('on', look[part] === id);
    b.onclick = () => {
      look[part] = id;
      saveLook();
      for (const other of row.children) other.classList.toggle('on', other === b);
    };
    row.append(b);
  }
  $('parts').append(h, row);
}

$('admin-toggle').onclick = () => { $('panel').hidden = !$('panel').hidden; $('admin-toggle').blur(); };
for (const b of document.querySelectorAll('#panel [data-do]')) {
  b.onclick = () => { send({ t: 'admin', do: b.dataset.do, to: Number($('who').value) }); b.blur(); };
}
$('bots').onchange = () => { send({ t: 'admin', do: 'bots', n: Number($('bots').value) }); $('bots').blur(); };
$('say').onsubmit = (e) => {
  e.preventDefault();
  send({ t: 'admin', do: 'say', text: $('say-text').value });
  $('say-text').value = '';
  $('say-text').blur();
};

function listPlayers() {
  const chosen = $('who').value;
  $('who').replaceChildren(...[...world.info].map(([id, p]) => {
    const name = id === world.id ? `${p.name} (you)` : p.human ? p.name : `${p.name} (bot)`;
    return new Option(name, id);
  }));
  $('who').value = world.info.has(Number(chosen)) ? chosen : String(world.id);
}

let W = 0;
let H = 0;
let S = 30;
function resize() {
  const dpr = Math.min(1.5, devicePixelRatio || 1);
  W = innerWidth;
  H = innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  S = Math.max(20, Math.min(44, Math.sqrt(W * H) / 27));
}
addEventListener('resize', resize);
resize();
document.body.classList.toggle('nosweep', !settings.sweep);

function rounded(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function drawLand(cx, cy, N) {
  const x0 = Math.max(0, Math.floor(cx - W / 2 / S));
  const x1 = Math.min(N - 1, Math.ceil(cx + W / 2 / S));
  const y0 = Math.max(0, Math.floor(cy - H / 2 / S));
  const y1 = Math.min(N - 1, Math.ceil(cy + H / 2 / S));
  ctx.fillStyle = '#8cbf6d';
  ctx.fillRect(0, 0, N * S, N * S);
  ctx.fillStyle = '#84b765';
  for (let y = y0 - (y0 % 4); y <= y1; y += 4) {
    for (let x = x0 - (x0 % 4); x <= x1; x += 4) if ((x + y) % 8 === 0) ctx.fillRect(x * S, y * S, 4 * S, 4 * S);
  }
  const { owner } = world;
  const lip = S * 0.3;
  for (const pass of [0, 1]) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1;) {
        const id = owner[y * N + x];
        let end = x + 1;
        while (end <= x1 && owner[y * N + end] === id) end++;
        if (id === WATER) {
          if (pass) { ctx.fillStyle = SEA; ctx.fillRect(x * S - 0.4, y * S - 0.4, (end - x) * S + 0.8, S + 0.8); }
        } else if (id) {
          const c = world.info.get(id)?.color ?? 0;
          ctx.fillStyle = (pass ? COLORS : DARK)[c];
          ctx.fillRect(x * S - 0.4, y * S + (pass ? -0.4 : lip), (end - x) * S + 0.8, S + 0.8);
        }
        x = end;
      }
    }
  }
  if (world.advanced) drawSea(x0, x1, y0, y1, N);
}

const SEA = '#3a9bd0';
const SEA_DARK = '#2b7cb0';

function drawSea(x0, x1, y0, y1, N) {
  const { owner } = world;
  const t = performance.now();
  const walled = new Set();
  for (const [id, p] of world.players) if (p.wall) walled.add(id);
  ctx.lineCap = 'round';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * N + x;
      const id = owner[i];
      if (id === WATER) {
        if (y > 0 && owner[i - N] !== WATER) { ctx.fillStyle = SEA_DARK; ctx.fillRect(x * S, y * S, S, S * 0.3); }
        if ((x * 7 + y * 13) % 4 === 0) {
          const bob = still ? 0 : Math.sin(t / 500 + x + y * 2) * S * 0.08;
          ctx.strokeStyle = '#ffffffa0';
          ctx.lineWidth = S * 0.09;
          ctx.beginPath();
          ctx.arc((x + 0.35) * S, (y + 0.6) * S + bob, S * 0.16, Math.PI * 1.1, Math.PI * 1.9);
          ctx.arc((x + 0.65) * S, (y + 0.6) * S + bob, S * 0.16, Math.PI * 1.1, Math.PI * 1.9);
          ctx.stroke();
        }
      } else if (walled.has(id)) {
        const side = (dx, dy, rx, ry, across) => {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < N && ny < N && owner[ny * N + nx] === id) return;
          for (const k of [0, 0.5]) {
            const [sx, sy, sw, sh] = across ? [x + k, y + ry, 0.5, 0.26] : [x + rx, y + k, 0.26, 0.5];
            ctx.fillStyle = '#55554f';
            ctx.fillRect(sx * S, sy * S, sw * S, sh * S);
            ctx.fillStyle = '#b4b4aa';
            ctx.fillRect(sx * S + 1.5, sy * S + 1.5, sw * S - 3, sh * S - 4);
          }
        };
        side(-1, 0, 0, 0, false);
        side(1, 0, 0.74, 0, false);
        side(0, -1, 0, 0, true);
        side(0, 1, 0, 0.74, true);
      }
    }
  }
}

function drawBomb(t) {
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#33291f';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(8, -13); ctx.quadraticCurveTo(12, -23, 19, -18); ctx.stroke();
  ctx.strokeStyle = '#d9b27c';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = '#f5b921';
  ctx.beginPath();
  for (let k = 0; k < 16; k++) {
    const r = k % 2 ? 2.6 : 6 + Math.sin(t / 45 + k * 2);
    ctx.lineTo(20 + Math.cos(k * 0.3927) * r, -17 + Math.sin(k * 0.3927) * r);
  }
  ctx.fill();
  ctx.fillStyle = '#fff6c9';
  ctx.beginPath(); ctx.arc(20, -17, 2.2, 0, 7); ctx.fill();
  ctx.save();
  ctx.rotate(0.55);
  ctx.fillStyle = '#5b6472';
  ctx.strokeStyle = '#33291f';
  ctx.lineWidth = 2.5;
  rounded(-6, -19, 12, 8, 2); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#d8f1fb';
  ctx.beginPath(); ctx.arc(0, 0, 14.5, 0, 7); ctx.fill();
  ctx.save();
  ctx.clip();
  for (const [color, low, speed] of [['#8fd0f2', -3.5, 210], ['#2f8fe0', 0, 150]]) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-16, 16);
    for (let x = -16; x <= 16; x += 2) ctx.lineTo(x, low + Math.sin(x / 4.5 + t / speed) * 2);
    ctx.lineTo(16, 16); ctx.fill();
  }
  ctx.fillStyle = '#bfe6ff';
  for (const [x, y, r] of [[-5, 7, 1.7], [4, 5, 1.2], [1, 10, 1.4]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  ctx.restore();
  ctx.strokeStyle = '#33291f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 14.5, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(0, 0, 10, 3.5, 4.4); ctx.stroke();
}

function drawWallIcon() {
  ctx.fillStyle = '#33291f';
  ctx.fillRect(-19, -14, 38, 29);
  for (let r = 0; r < 3; r++) {
    for (let x = r % 2 ? -23.5 : -17; x < 17; x += 12) {
      const a = Math.max(-17, x);
      const w = Math.min(17, x + 10.5) - a;
      if (w < 2) continue;
      ctx.fillStyle = '#77776f';
      ctx.fillRect(a, -12 + r * 8.7, w, 7.4);
      ctx.fillStyle = '#c3c3b8';
      ctx.fillRect(a, -12 + r * 8.7, w, 5.2);
    }
  }
}

function drawShopIcons() {
  const real = [ctx, S];
  const art = {
    guard: () => { ctx.scale(1.55, 1.55); ctx.translate(25, 0.5); drawGuard(0); },
    wall: drawWallIcon,
    port: () => { S = 30; ctx.translate(0, 11); ctx.scale(0.66, 0.66); drawPort(0, 0, 0); },
    bomb: () => { ctx.translate(-4, 4); drawBomb(0); },
  };
  for (const b of shopButtons) {
    ctx = b.firstChild.getContext('2d');
    ctx.setTransform(3, 0, 0, 3, 60, 60);
    art[b.className]();
  }
  [ctx, S] = real;
}

function drawBombs(t) {
  const n = world.n;
  for (const b of world.bombs) {
    const x = (b.i % n) + 0.5;
    const y = Math.floor(b.i / n) + 0.5;
    const left = Math.max(0, (b.at - t) / 3000);
    ctx.fillStyle = '#0004';
    ctx.beginPath(); ctx.ellipse(x * S, y * S, S * (1.2 - left * 0.7), S * (0.5 - left * 0.3), 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#e8453c';
    ctx.lineWidth = S * 0.12;
    ctx.beginPath();
    ctx.moveTo((x - 0.3) * S, (y - 0.3) * S); ctx.lineTo((x + 0.3) * S, (y + 0.3) * S);
    ctx.moveTo((x + 0.3) * S, (y - 0.3) * S); ctx.lineTo((x - 0.3) * S, (y + 0.3) * S);
    ctx.stroke();
    const u = S / 30;
    ctx.save();
    ctx.translate(x * S, (y - left * left * 9 - 0.6) * S);
    ctx.scale(u, u);
    ctx.rotate(still ? 0 : Math.sin(t / 120) * 0.15);
    ctx.scale(1.35, 1.35);
    drawBomb(still ? 0 : t);
    ctx.restore();
  }
  world.splashes = world.splashes.filter((s) => t - s.at < 900);
  for (const s of world.splashes) {
    const x = (s.i % n) + 0.5;
    const y = Math.floor(s.i / n) + 0.5;
    const k = (t - s.at) / 900;
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = '#dff1ff';
    for (const r of [k * 4, k * 2.6]) {
      ctx.lineWidth = S * 0.25 * (1 - k);
      ctx.beginPath(); ctx.ellipse(x * S, y * S, S * (0.5 + r), S * (0.3 + r * 0.6), 0, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = '#bfe2ff';
    for (let d = 0; d < 10; d++) {
      const a = d * 0.63;
      ctx.beginPath();
      ctx.arc((x + Math.cos(a) * k * 3) * S, (y + Math.sin(a) * k * 1.6 - Math.sin(k * Math.PI) * 2) * S, S * 0.15, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function drawPath(path, p, color, style = 'road') {
  if (!path?.length) return;
  ctx.beginPath();
  ctx.moveTo(path[0][0] * S, path[0][1] * S);
  for (const [x, y] of path) ctx.lineTo(x * S, y * S);
  if (p) ctx.lineTo(p.x * S, p.y * S);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const [, fill, dash, pattern, wide = 0.13] = LINES[style] ?? LINES.road;
  ctx.strokeStyle = LINE[color];
  ctx.lineWidth = S * 0.62;
  ctx.stroke();
  if (fill === 'rainbow') {
    ['#ff5b5b', '#ffd23c', '#4fd15a', '#4aa8ff'].forEach((c, i) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = S * (0.48 - i * 0.12);
      ctx.stroke();
    });
    return;
  }
  if (fill) { ctx.strokeStyle = fill; ctx.lineWidth = S * 0.46; ctx.stroke(); }
  ctx.lineCap = 'butt';
  ctx.setLineDash(pattern.map((n) => n * S));
  ctx.strokeStyle = dash;
  ctx.lineWidth = S * wide;
  ctx.stroke();
  ctx.setLineDash([]);
}

const JUNK = [
  () => { ctx.fillStyle = '#8f4fb5'; rounded(-15, -10, 30, 14, 5); ctx.fill(); ctx.fillStyle = '#b274d6'; rounded(-17, -3, 34, 11, 5); ctx.fill(); ctx.fillStyle = '#5c2f78'; ctx.fillRect(-13, 8, 4, 4); ctx.fillRect(9, 8, 4, 4); },
  () => { ctx.fillStyle = '#e9eef2'; rounded(-10, -14, 9, 18, 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(3, 1, 11, 5, 0, 0, 7); ctx.fill(); ctx.fillRect(-4, 3, 11, 9); ctx.fillStyle = '#8fc6e8'; ctx.beginPath(); ctx.ellipse(4, 1, 7, 2.6, 0, 0, 7); ctx.fill(); },
  () => { ctx.fillStyle = '#4a372b'; rounded(-14, -10, 28, 20, 4); ctx.fill(); ctx.fillStyle = '#9fe0d6'; rounded(-11, -7, 17, 14, 3); ctx.fill(); ctx.fillStyle = '#e0b04a'; ctx.beginPath(); ctx.arc(10, -3, 2, 0, 7); ctx.arc(10, 4, 2, 0, 7); ctx.fill(); },
  () => { ctx.fillStyle = '#6b5138'; ctx.fillRect(-1.5, -4, 3, 15); ctx.fillRect(-7, 10, 14, 3); ctx.fillStyle = '#ffd75e'; ctx.beginPath(); ctx.moveTo(-6, -14); ctx.lineTo(6, -14); ctx.lineTo(11, -2); ctx.lineTo(-11, -2); ctx.fill(); },
  () => { ctx.fillStyle = '#dfe6ea'; rounded(-9, -16, 18, 29, 3); ctx.fill(); ctx.fillStyle = '#a9b5bd'; ctx.fillRect(-9, -6, 18, 1.5); ctx.fillRect(4, -13, 2, 5); ctx.fillRect(4, -2, 2, 8); },
];

function drawHouse(x, y, level, color) {
  if (level === PORT) { drawPort(x, y, color); return; }
  if (level > 2) { drawTower(x, y, level, color); return; }
  const u = S / 30;
  ctx.save();
  ctx.translate(x * S, y * S);
  ctx.scale(u, u);
  ctx.fillStyle = '#0003';
  ctx.beginPath(); ctx.ellipse(0, 13, 26 + level * 5, 9, 0, 0, 7); ctx.fill();
  const w = [30, 38, 48][level];
  const h = [20, 46, 74][level];
  ctx.fillStyle = ['#fff4dd', '#e7c9a0', '#fdfdfd'][level];
  ctx.fillRect(-w / 2, 14 - h, w, h);
  ctx.fillStyle = '#0002';
  ctx.fillRect(w / 2 - 8, 14 - h, 8, h);
  if (level === 0) {
    ctx.fillStyle = DARK[color];
    ctx.beginPath(); ctx.moveTo(-20, -5); ctx.lineTo(0, -23); ctx.lineTo(20, -5); ctx.fill();
  } else {
    ctx.fillStyle = DARK[color];
    ctx.fillRect(-w / 2 - 3, 9 - h, w + 6, 7);
    ctx.fillStyle = '#5c86a8';
    for (let r = 0; r < level * 2 + 1; r++) {
      for (let c = 0; c < 3; c++) if (c !== 1 || r < level * 2) ctx.fillRect(-w / 2 + 5 + c * (w - 17) / 2, 21 - h + r * 13, 7, 8);
    }
    if (level === 2) {
      ctx.fillStyle = '#e8453c';
      ctx.fillRect(-23, -2 - h, 46, 12);
      ctx.fillStyle = '#fff';
      ctx.font = '11px Lilita, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('HOTEL', 0, 8 - h);
    }
  }
  ctx.fillStyle = '#6b4226';
  ctx.fillRect(-4, 3, 8, 11);
  ctx.restore();
}

function drawTower(x, y, level, color) {
  const u = S / 30;
  const mega = level === 4;
  const w = mega ? 54 : 44;
  const h = mega ? 150 : 108;
  ctx.save();
  ctx.translate(x * S, y * S);
  ctx.scale(u, u);
  ctx.fillStyle = '#0003';
  ctx.beginPath(); ctx.ellipse(0, 13, w * 0.85, 11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = mega ? '#d9dde8' : '#a9c6d8';
  ctx.fillRect(-w / 2, 14 - h, w, h);
  ctx.fillStyle = '#0002';
  ctx.fillRect(w / 2 - 10, 14 - h, 10, h);
  ctx.fillStyle = DARK[color];
  for (let k = 1; k < (mega ? 4 : 3); k++) ctx.fillRect(-w / 2 - 2, 14 - (h * k) / (mega ? 4 : 3), w + 4, 5);
  ctx.fillRect(-w / 2 - 3, 8 - h, w + 6, 8);
  const parts = mega ? 4 : 3;
  for (let k = 0; k < parts; k++) {
    const top = k === parts - 1 ? 16 - h : 19 - (h * (k + 1)) / parts;
    const space = (k ? 14 - (h * k) / parts : 1) - top;
    const rows = Math.floor((space - 1) / 9);
    const gap = (space - rows * 7) / (rows + 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < parts; c++) {
        ctx.fillStyle = ((k * 3 + r) * 5 + c * 3 + level) % 7 === 0 ? '#ffe680' : '#4f7898';
        ctx.fillRect(-w / 2 + 5 + c * ((w - 18) / (parts - 1)), top + gap + r * (7 + gap), 6, 7);
      }
    }
  }
  if (mega) {
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.moveTo(-w / 2 - 3, 8 - h); ctx.lineTo(0, -16 - h); ctx.lineTo(w / 2 + 3, 8 - h); ctx.fill();
    ctx.fillStyle = '#6b6b6b';
    ctx.fillRect(-1.5, -42 - h, 3, 28);
    ctx.fillStyle = COLORS[color];
    ctx.beginPath(); ctx.moveTo(1.5, -42 - h); ctx.lineTo(18, -36 - h); ctx.lineTo(1.5, -30 - h); ctx.fill();
  } else {
    ctx.fillStyle = '#6b6b6b';
    ctx.fillRect(-1.5, -14 - h, 3, 22);
    ctx.fillStyle = Math.floor(performance.now() / 600) % 2 && !still ? '#ff4a3d' : '#7a2a24';
    ctx.beginPath(); ctx.arc(0, -15 - h, 3.5, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#6b4226';
  ctx.fillRect(-6, 1, 12, 13);
  ctx.restore();
}

function drawPort(x, y, color) {
  const u = S / 30;
  ctx.save();
  ctx.translate(x * S, y * S);
  ctx.scale(u, u);
  ctx.fillStyle = '#0003';
  ctx.beginPath(); ctx.ellipse(0, 13, 30, 9, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#9b6a3c';
  ctx.fillRect(-26, -2, 52, 14);
  ctx.fillStyle = '#7a5129';
  for (let k = -26; k < 26; k += 9) ctx.fillRect(k, -2, 2, 14);
  ctx.fillRect(-24, 12, 4, 6);
  ctx.fillRect(20, 12, 4, 6);
  ctx.fillStyle = DARK[color];
  ctx.fillRect(-20, -44, 6, 44);
  ctx.fillRect(-20, -46, 36, 5);
  ctx.strokeStyle = '#33291f';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(12, -41); ctx.lineTo(12, -22); ctx.stroke();
  ctx.fillStyle = COLORS[(color + 3) % COLORS.length];
  ctx.fillRect(6, -22, 12, 9);
  const bob = still ? 0 : Math.sin(performance.now() / 400) * 1.5;
  ctx.fillStyle = COLORS[color];
  ctx.beginPath(); ctx.moveTo(-4, 4 + bob); ctx.lineTo(28, 4 + bob); ctx.lineTo(22, 13 + bob); ctx.lineTo(2, 13 + bob); ctx.fill();
  ctx.fillStyle = '#fff8ea';
  ctx.fillRect(8, -6 + bob, 10, 10);
  ctx.restore();
}

function hasPort(id) {
  for (const [i, level] of world.buildings) if (level === PORT && world.owner[i] === id) return true;
  return false;
}

function drawPlayer(p, info, first, t) {
  const u = (S / 30) * 1.15;
  const moving = Math.hypot(p.tx - p.fx, p.ty - p.fy) > 0.05;
  const step = moving && !still ? Math.sin(t / 55) : 0;
  ctx.save();
  ctx.translate(p.x * S, p.y * S);
  ctx.scale(u, u);
  if (p.guard) drawGuard(step);
  if (p.sea) {
    const bob = still ? 0 : Math.sin(t / 260) * 2;
    ctx.translate(0, bob + (p.sea === 'swim' ? 6 : -2));
    ctx.rotate(still ? 0 : Math.sin(t / 380) * 0.05);
  } else {
    ctx.fillStyle = '#0003';
    ctx.beginPath(); ctx.ellipse(0, 15, 17, 6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#33291f';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, 6); ctx.lineTo(-6 + step * 4, 14 - Math.max(0, step) * 4);
    ctx.moveTo(6, 6); ctx.lineTo(6 - step * 4, 14 - Math.max(0, -step) * 4);
    ctx.stroke();
    ctx.translate(0, -Math.abs(step) * 3);
    ctx.rotate(step * 0.07);
  }
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#33291f';
  ctx.fillStyle = '#fff8ea';
  rounded(-14, -12, 28, 21, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = COLORS[info.color];
  ctx.fillRect(7, -31, 6, 12); ctx.strokeRect(7, -31, 6, 12);
  ctx.beginPath(); ctx.moveTo(-20, -11); ctx.lineTo(0, -30); ctx.lineTo(20, -11); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (moving) p.look = Math.atan2(p.ty - p.fy, p.tx - p.fx);
  EYES[info.look.eyes][1](ctx, p.look);
  if (p.sea === 'boat') {
    ctx.fillStyle = DARK[info.color];
    ctx.strokeStyle = '#33291f';
    ctx.beginPath(); ctx.moveTo(-24, 2); ctx.lineTo(24, 2); ctx.lineTo(17, 16); ctx.lineTo(-17, 16); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8ea';
    ctx.fillRect(-17, 6, 34, 3);
  } else if (p.sea === 'swim') {
    ctx.fillStyle = SEA;
    ctx.fillRect(-22, 2, 44, 16);
    ctx.strokeStyle = '#ffffffaa';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 3, 19, 4, 0, 0, 7); ctx.stroke();
  }
  let top = 27;
  const wear = (draw) => {
    ctx.save();
    ctx.translate(0, -top);
    top += draw();
    ctx.restore();
  };
  wear(() => HATS[info.look.hat][1](ctx, COLORS[info.color], t));
  const shineTime = still ? 0 : t;
  if (first) wear(() => crown(ctx, GOLD, true, shineTime));
  if (info.admin) wear(() => crown(ctx, PURPLE, true, shineTime));
  ctx.restore();
  if (settings.names) label(info.name, p.x * S, p.y * S + S * 1.05, S * 0.5, info.admin ? PURPLE : '#fff', info.admin ? '#fff' : '#0009');
}

function drawGuard(step) {
  ctx.save();
  ctx.translate(-25, 4 - Math.abs(step) * 2);
  ctx.fillStyle = '#0003';
  ctx.beginPath(); ctx.ellipse(0, 11, 8, 3, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#26262b';
  ctx.beginPath(); ctx.roundRect(-7, -6, 14, 17, 4); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(2, -6); ctx.lineTo(0, 0); ctx.fill();
  ctx.fillStyle = '#e8b98f';
  ctx.beginPath(); ctx.arc(0, -11, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#111';
  ctx.fillRect(-6, -13, 5, 3); ctx.fillRect(1, -13, 5, 3); ctx.fillRect(-1, -12.5, 2, 1);
  ctx.restore();
}

function label(text, x, y, size, color, edge = '#0009') {
  ctx.font = `${size}px Lilita, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = size * 0.22;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = edge;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function frame() {
  requestAnimationFrame(frame);
  const t = performance.now();
  ctx.fillStyle = '#6d9c58';
  ctx.fillRect(0, 0, W, H);
  if (wipe) drawWipe(t);
  if (paused && t - (world.drewLand || 0) > 200) { world.drewLand = t; drawMyLand(); }
  if (!world || !entered) { menuScene(t); if (!$('looks').hidden) preview(t); return; }
  for (const p of world.players.values()) {
    const k = Math.min(1.4, (t - p.at) / 55);
    p.x = p.fx + (p.tx - p.fx) * k;
    p.y = p.fy + (p.ty - p.fy) * k;
  }
  if (world.advanced) {
    const n = world.n;
    for (const [id, p] of world.players) {
      const wet = world.owner[Math.floor(p.ty) * n + Math.floor(p.tx)] === WATER;
      p.sea = wet ? (hasPort(id) ? 'boat' : 'swim') : null;
    }
  }
  const me = world.players.get(world.id);
  if (me) world.cam = { x: me.x, y: me.y };
  const cam = world.cam ?? { x: world.n / 2, y: world.n / 2 };
  ctx.save();
  ctx.translate(W / 2 - cam.x * S, H / 2 - cam.y * S);
  drawLand(cam.x, cam.y, world.n);
  const lead = [...world.players].reduce((a, b) => (b[1].cash > a[1].cash ? b : a), [0, { cash: -1 }])[0];
  if (me && lead === world.id && world.lead !== lead && t - (world.shone || 0) > 8000) { world.shone = t; shine(); }
  world.lead = lead;
  const near = (x, y, m = 3) => Math.abs(x - cam.x) < W / 2 / S + m && Math.abs(y - cam.y) < H / 2 / S + m;
  for (const [id, path] of world.paths) drawPath(path, world.players.get(id), world.info.get(id)?.color ?? 0, world.info.get(id)?.look.line);

  for (const l of world.loot.values()) {
    if (!near(l.x, l.y)) continue;
    const age = l.born ? Math.min(1, (t - l.born) / 320) : 1;
    ctx.save();
    ctx.translate(l.x * S, l.y * S - Math.sin(age * Math.PI) * S * 1.5);
    const u = (S / 30) * 0.85 * (0.3 + age * 0.7);
    ctx.scale(u, u);
    ctx.fillStyle = '#0002';
    ctx.beginPath(); ctx.ellipse(0, 12, 14, 4, 0, 0, 7); ctx.fill();
    JUNK[l.k]();
    ctx.restore();
  }

  const things = [];
  for (const [i, level] of world.buildings) {
    const x = (i % world.n) + 0.5;
    const y = Math.floor(i / world.n) + 0.5;
    if (near(x, y)) things.push([y, () => drawHouse(x, y, level, world.info.get(world.owner[i])?.color ?? 0)]);
  }
  world.paid ??= t;
  if (me && t - world.paid > 2000) {
    world.paid = t;
    for (const [i, level] of world.buildings) {
      if (world.owner[i] !== world.id) continue;
      const pay = level === PORT ? world.port : world.levels[level].pay;
      float((i % world.n) + 0.5, Math.floor(i / world.n) - [0.6, 1.4, 2.3, 3.7, 5.4, 0.9][level], `+$${money(pay * 2)}`, '#fff3a0');
    }
  }
  const ranked = [...world.players].sort((a, b) => b[1].cash - a[1].cash);
  for (const [id, p] of world.players) {
    const info = world.info.get(id);
    if (info && near(p.x, p.y)) things.push([p.y + 1000, () => {
      ctx.globalAlpha = p.away ? 0.45 : 1;
      drawPlayer(p, info, ranked[0][0] === id, t);
      ctx.globalAlpha = 1;
    }]);
  }
  things.sort((a, b) => a[0] - b[0]).forEach(([, draw]) => draw());
  drawBombs(t);

  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    const age = (t - f.at) / 900;
    if (age > 1) { floats.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - age * age;
    label(f.text, f.x * S, (f.y - age * 1.6) * S, S * 0.7, f.color);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (t - (world.drawn || 0) > 400) { world.drawn = t; drawBoard(ranked); drawMap(); }
}

function drawBoard(ranked) {
  const rows = ranked.map(([id, p], i) => ({ id, p, place: i + 1 }));
  const show = rows.slice(0, 6);
  const mine = rows.find((r) => r.id === world.id);
  if (mine && mine.place > 6) show.push(mine);
  $('board').replaceChildren(...show.map(({ id, p, place }) => {
    const li = document.createElement('li');
    li.className = `${id === world.id ? 'me' : ''} ${world.info.get(id)?.admin ? 'admin' : ''}`;
    for (const text of [place, world.info.get(id)?.name ?? '', `$${money(p.cash)}`]) {
      const s = document.createElement('span');
      s.textContent = text;
      li.append(s);
    }
    return li;
  }));
}

const small = document.createElement('canvas');
function drawMap() {
  const { n, owner } = world;
  small.width = n;
  small.height = n;
  const s = small.getContext('2d');
  s.fillStyle = '#8cbf6d';
  s.fillRect(0, 0, n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n;) {
      const id = owner[y * n + x];
      let end = x + 1;
      while (end < n && owner[y * n + end] === id) end++;
      if (id) { s.fillStyle = id === WATER ? SEA : COLORS[world.info.get(id)?.color ?? 0]; s.fillRect(x, y, end - x, 1); }
      x = end;
    }
  }
  const c = $('map').getContext('2d');
  c.imageSmoothingEnabled = false;
  c.drawImage(small, 0, 0, 150, 150);
  const me = world.players.get(world.id);
  if (!me) return;
  c.fillStyle = '#fff';
  c.strokeStyle = '#000';
  c.lineWidth = 2;
  c.beginPath(); c.arc((me.x / n) * 150, (me.y / n) * 150, 5, 0, 7); c.fill(); c.stroke();
}

const WIPE_TIME = 420;
let wipe = null;

function startWipe(change) {
  if (still || !settings.sweep) { change(); return; }
  wipe = { at: performance.now(), change };
  beep(240, 620, 0.3, 'triangle', 0.08);
}

function drawWipe(t) {
  const c = $('wipe');
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const w = c.getContext('2d');
  w.clearRect(0, 0, W, H);
  let k = (t - wipe.at) / WIPE_TIME;
  if (k >= 1 && wipe.change) {
    const { change } = wipe;
    wipe.change = null;
    wipe.at = t - WIPE_TIME;
    change();
    k = 1;
  }
  if (k >= 2) { wipe = null; return; }
  const size = Math.max(W, H) / 12;
  const cols = Math.ceil(W / size);
  const rows = Math.ceil(H / size);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const late = ((x + y) / (cols + rows)) * 0.6;
      const p = Math.max(0, Math.min(1, ((k > 1 ? k - 1 : k) - late) / 0.4));
      const grow = k > 1 ? 1 - p * p : 1 - (1 - p) * (1 - p);
      if (grow <= 0) continue;
      const s = size * grow + (grow === 1 ? 1 : 0);
      const color = (x * 3 + y * 5) % 7;
      w.fillStyle = DARK[color];
      w.fillRect((x + 0.5) * size - s / 2, (y + 0.5) * size - s / 2, s, s);
      w.fillStyle = COLORS[color];
      w.fillRect((x + 0.5) * size - s / 2, (y + 0.5) * size - s / 2, s, s * 0.9);
    }
  }
}

function menuScene(t) {
  const real = S;
  ctx.save();
  for (let y = 0; y < H / S; y += 4) {
    for (let x = 0; x < W / S; x += 4) {
      const c = ((x * 7 + y * 13) / 4) % 11;
      ctx.fillStyle = c < 8 ? COLORS[c] : '#8cbf6d';
      ctx.fillRect(x * S, y * S, 4 * S, 4 * S);
      if (c < 8 && (x + y) % 3 === 0) drawHouse(x + 2, y + 2, (x + y * 2) % 3, c);
    }
  }
  const p = { x: ((t / 260) % (W / S + 6)) - 3, y: H / S - 2.4, fx: 0, fy: 0, tx: 1, ty: 0, look: 0 };
  drawPlayer(p, { name: '', color: look.color ?? 0, look, admin: !!pass }, true, t);
  ctx.restore();
  S = real;
}

function preview(t) {
  const real = [ctx, S];
  ctx = $('preview').getContext('2d');
  S = 64;
  ctx.clearRect(0, 0, 300, 300);
  const turn = t / 900;
  drawPath([[-0.5, 4.1]], { x: 2.34, y: 4.1 }, look.color ?? 0, look.line);
  const p = { x: 2.34, y: 3.6, fx: 0, fy: 0, tx: 0, ty: 0, look: turn };
  drawPlayer(p, { name: '', color: look.color ?? 0, look, admin: !!pass }, false, t);
  [ctx, S] = real;
}

drawShopIcons();
requestAnimationFrame(frame);
showTop();
