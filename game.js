import { steerBot } from './bots.js';
import { COLORS, PARTS, PLAIN } from './looks.js';
import { censor } from './names.js';

export const N = 100;
export const SPEED = 7;
export const START_CASH = 60;
export const FULL = 12;
export const MAX_HUMANS = 20;
const GRACE = 6;
const RENT = 6;
const GREED = 0.006;
const FADE = 120;
const LOOT = 70;
const LOOT_VALUE = 5;

export const LEVELS = [
  { name: 'house', cost: 30, pay: 1, rent: 2, reach: 4 },
  { name: 'apartments', cost: 90, pay: 4, rent: 4, reach: 5 },
  { name: 'hotel', cost: 250, pay: 12, rent: 8, reach: 6 },
  { name: 'skyscraper', cost: 2500, pay: 50, rent: 10, reach: 7 },
  { name: 'mega tower', cost: 20000, pay: 250, rent: 14, reach: 9 },
  { name: 'port', cost: 10000, pay: 0, rent: 8, reach: 4 },
];
export const PORT = 5;
export const WATER = 255;
const GUARD_COST = 5000;
const WALL_COST = 25000;
const WALL_TIME = 60;
export const BOMB_COST = 25000;
const BOMB_FUSE = 3;
const MOST_WATER = (N * N) / 2;
const SHOW_AFTER = 18;
const SHOW_GAP = 180;
const PRICE_UP = 0.15;

const BOT_NAMES = [
  'Big Carl', 'Aunt Deb', 'rent is due', 'Mr. Pickles', 'no pets', 'Couch Guy', 'Slumlord Steve',
  'Grandma', 'moldy wall', 'Kevin', 'late fee', 'The Basement', 'Broken Sink', 'Dwayne', 'raccoon',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const cleanName = (s) => censor(String(s ?? '').replace(/[^\p{L}\p{N} ._'!?-]/gu, '').trim().slice(0, 14) || 'Tenant');
export const cleanLook = (look) => Object.fromEntries(Object.keys(PARTS)
  .map((part) => [part, Object.hasOwn(PARTS[part], look?.[part]) ? look[part] : PLAIN[part]]));
const botLook = () => cleanLook(Object.fromEntries(Object.entries(PARTS)
  .map(([part, all]) => [part, Math.random() < 0.35 ? pick(Object.keys(all)) : PLAIN[part]])));

export const cellAt = (x, y) => Math.floor(y) * N + Math.floor(x);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class World {
  constructor(advanced = false) {
    this.advanced = advanced;
    this.bombs = [];
    this.waves = [];
    this.water = 0;
    this.bombsOff = false;
    this.show = null;
    this.lastBomb = -SHOW_GAP;
    this.players = new Map();
    this.owner = new Uint8Array(N * N);
    this.trail = new Uint8Array(N * N);
    this.buildings = new Map();
    this.loot = new Map();
    this.lootId = 1;
    this.now = 0;
    this.full = FULL;
    this.frozenUntil = 0;
    this.changed = new Set();
    for (let i = 0; i < LOOT; i++) this.dropLoot();
    this.fillBots();
  }

  get humans() { return [...this.players.values()].filter((p) => p.ws).length; }

  join(ws, name, look, admin = false) {
    const p = this.add(ws, name);
    if (!p) return null;
    p.look = cleanLook(look);
    p.admin = admin;
    const taken = !this.giveColor(p, look?.color);
    this.send(p, {
      t: 'welcome',
      id: p.id,
      admin,
      taken,
      n: N,
      speed: SPEED,
      levels: LEVELS,
      advanced: this.advanced,
      bombs: this.bombs.map((b) => [b.i, b.at - this.now]),
      owner: [...this.owner],
      buildings: [...this.buildings],
      loot: [...this.loot].map(([id, l]) => [id, l.x, l.y, l.kind]),
      trails: [...this.players.values()].filter((q) => q.out).map((q) => [q.id, q.path]),
    });
    this.fillBots();
    this.sendRoster();
    if (this.advanced && !this.show && this.now - this.lastBomb >= SHOW_GAP && this.water < N * N * 0.15) {
      this.show = { p, at: this.now + SHOW_AFTER };
    }
    return p;
  }

  handle(p, m) {
    if (m.t === 'go' && typeof m.x === 'number' && typeof m.y === 'number') this.steer(p, m.x, m.y);
    else if (m.t === 'build') this.build(p);
    else if (m.t === 'buy') this.buy(p, String(m.what));
    else if (m.t === 'pause') this.pause(p);
    else if (m.t === 'resume') this.resume(p);
    else if (m.t === 'look') this.restyle(p, m.look);
    else if (m.t === 'admin') this.command(p, m);
    else if (m.t === 'again' && !p.alive) {
      this.spawn(p);
      this.send(p, { t: 'alive' });
    }
  }

  add(ws, name) {
    let id = 1;
    while (this.players.has(id)) id++;
    if (id > 250) return null;
    const used = new Set([...this.players.values()].map((p) => p.color));
    let color = 0;
    while (used.has(color)) color++;
    const p = {
      id, ws, name, color, x: 0, y: 0, dx: 0, dy: 0, cash: 0, tiles: 0,
      alive: false, out: false, path: [], cells: [], rentTo: 0, rate: 0, evictions: 0, best: 0,
      brave: 0.2 + Math.random() * 0.6, nextThink: 0, plan: null, respawnAt: 0,
      look: ws ? { ...PLAIN } : botLook(), admin: false, god: false, fast: false, paused: false, fade: 0, fadeBy: 0,
    };
    this.players.set(id, p);
    this.spawn(p);
    return p;
  }

  giveColor(p, want) {
    if (!Number.isInteger(want) || !COLORS[want] || p.color === want) return true;
    const other = [...this.players.values()].find((q) => q.color === want);
    if (other?.ws) return false;
    if (other) other.color = p.color;
    p.color = want;
    return true;
  }

  restyle(p, look) {
    p.look = cleanLook(look);
    if (!this.giveColor(p, look?.color)) this.send(p, { t: 'taken' });
    this.sendRoster();
  }

  leave(p) {
    if (p.alive) this.release(p);
    this.players.delete(p.id);
    this.fillBots();
    this.sendRoster();
  }

  fillBots() {
    const bots = [...this.players.values()].filter((p) => !p.ws);
    const want = Math.max(0, this.full - this.humans);
    while (bots.length > want) {
      const p = bots.pop();
      if (p.alive) this.release(p);
      this.players.delete(p.id);
    }
    const used = new Set([...this.players.values()].map((p) => p.name));
    for (let n = bots.length; n < want; n++) {
      const free = BOT_NAMES.filter((name) => !used.has(name));
      const name = free.length ? pick(free) : `Tenant ${n + 1}`;
      used.add(name);
      this.add(null, name);
    }
  }

  findSpot() {
    const people = [...this.players.values()].filter((q) => q.alive);
    const closest = (x, y) => people.reduce((d, q) => Math.min(d, Math.hypot(q.x - x - 0.5, q.y - y - 0.5)), 30);
    const W = N + 1;
    const used = new Uint16Array(W * W);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const t = y * N + x;
        used[(y + 1) * W + x + 1] = (this.owner[t] || this.trail[t] ? 1 : 0)
          + used[y * W + x + 1] + used[(y + 1) * W + x] - used[y * W + x];
      }
    }
    const taken = (x, y, r) => {
      const [x0, y0, x1, y1] = [Math.max(0, x - r), Math.max(0, y - r), Math.min(N, x + r + 1), Math.min(N, y + r + 1)];
      return used[y1 * W + x1] - used[y0 * W + x1] - used[y1 * W + x0] + used[y0 * W + x0];
    };
    let free = null;
    let full = null;
    for (let y = 3; y < N - 3; y++) {
      for (let x = 3; x < N - 3; x++) {
        if (!taken(x, y, 1)) {
          const score = Math.min(15, closest(x, y)) * 6 - taken(x, y, 5) + Math.random() * 20;
          if (!free || score > free.score) free = { x, y, score };
        } else if (!free) {
          let score = closest(x, y) + Math.random();
          for (let r = y - 1; r <= y + 1; r++) {
            for (let c = x - 1; c <= x + 1; c++) {
              const t = r * N + c;
              const q = this.players.get(this.owner[t]);
              if (this.owner[t] === WATER) score -= 5000;
              if (this.trail[t] || q?.paused) score -= 1000;
              if (this.buildings.has(t) || (q && q.tiles < 30)) score -= 100;
            }
          }
          if (!full || score > full.score) full = { x, y, score };
        }
      }
    }
    return free ?? full;
  }

  spawn(p) {
    const best = this.findSpot();
    Object.assign(p, {
      x: best.x + 0.5, y: best.y + 0.5, dx: 0, dy: 0, cash: START_CASH, alive: true, out: false,
      path: [], cells: [], rentTo: 0, rate: 0, evictions: 0, best: START_CASH, plan: null, paused: false, gifted: false, guard: false, wallUntil: 0,
      graceUntil: this.now + GRACE, bornAt: this.now, cell: cellAt(best.x, best.y),
    });
    for (let r = best.y - 1; r <= best.y + 1; r++) {
      for (let c = best.x - 1; c <= best.x + 1; c++) {
        this.buildings.delete(r * N + c);
        this.setOwner(r * N + c, p.id);
      }
    }
    this.count();
    for (const q of this.players.values()) if (q.alive && q !== p && !q.tiles) this.evict(q, p, 'land');
  }

  setOwner(i, id) {
    if (this.owner[i] === id || this.owner[i] === WATER) return;
    this.owner[i] = id;
    if (!id) this.buildings.delete(i);
    this.changed.add(i);
  }

  count() {
    for (const p of this.players.values()) p.tiles = 0;
    for (const id of this.owner) if (id) { const p = this.players.get(id); if (p) p.tiles++; }
  }

  clearTrail(p) {
    for (const i of p.cells) if (this.trail[i] === p.id) this.trail[i] = 0;
    p.cells = [];
    p.path = [];
    p.out = false;
  }

  release(p, heir = 0) {
    this.clearTrail(p);
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === p.id) this.setOwner(i, heir);
    this.count();
  }

  claim(p) {
    const before = p.tiles;
    const take = (i) => {
      const q = this.players.get(this.owner[i]);
      if (q && q !== p && (q.paused || q.wallUntil > this.now)) return;
      this.setOwner(i, p.id);
    };
    const line = new Uint8Array(N * N);
    for (const i of p.cells) { line[i] = 1; take(i); }
    this.clearTrail(p);
    const seen = new Uint8Array(N * N);
    const queue = [];
    const visit = (i) => {
      if (seen[i] || line[i] || this.owner[i] === p.id) return;
      seen[i] = 1;
      queue.push(i);
    };
    for (let k = 0; k < N; k++) { visit(k); visit((N - 1) * N + k); visit(k * N); visit(k * N + N - 1); }
    while (queue.length) {
      const i = queue.pop();
      const c = i % N;
      if (c > 0) visit(i - 1);
      if (c < N - 1) visit(i + 1);
      if (i >= N) visit(i - N);
      if (i < N * (N - 1)) visit(i + N);
    }
    for (let i = 0; i < N * N; i++) if (!seen[i]) take(i);
    this.count();
    this.send(p, { t: 'claim', n: p.tiles - before });
    for (const q of this.players.values()) if (q.alive && q !== p && !q.tiles) this.evict(q, p, 'land');
  }

  pause(p) {
    if (!p.alive || p.paused) return;
    this.steer(p, 0, 0);
    p.paused = true;
    p.fade = 1;
    p.fadeBy = p.tiles / FADE;
  }

  resume(p) { p.paused = false; }

  shrink(p, dt) {
    if (p.graceUntil > this.now) p.graceUntil += dt;
    if (p.god) return;
    p.fade += p.fadeBy * dt;
    const n = Math.floor(p.fade);
    if (!n) return;
    p.fade -= n;
    const mine = (x, y) => x >= 0 && y >= 0 && x < N && y < N && this.owner[y * N + x] === p.id;
    const tiles = [];
    for (let i = 0; i < N * N; i++) {
      if (this.owner[i] !== p.id) continue;
      const x = i % N;
      const y = Math.floor(i / N);
      let held = Math.random() * 2;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (mine(x + dx, y + dy)) held++;
      if (this.buildings.has(i)) held += 20;
      if (i === p.cell) held += 40;
      tiles.push([held, i]);
    }
    tiles.sort((a, b) => a[0] - b[0]);
    for (const [, i] of tiles.slice(0, n)) this.setOwner(i, 0);
    this.count();
    if (!p.tiles) this.evict(p, null, 'idle');
  }

  rateAt(i) {
    const id = this.owner[i];
    let extra = 0;
    for (const [b, level] of this.buildings) {
      const { rent, reach } = LEVELS[level];
      if (rent <= extra || this.owner[b] !== id) continue;
      if (Math.hypot((b % N) - (i % N), Math.floor(b / N) - Math.floor(i / N)) <= reach) extra = rent;
    }
    return 1 + extra;
  }

  holdings(id) {
    let count = 0;
    let pay = 0;
    for (const [b, level] of this.buildings) {
      if (this.owner[b] !== id) continue;
      count++;
      pay += level === PORT ? this.portPay() : LEVELS[level].pay;
    }
    return { count, pay };
  }

  portPay() { return Math.min(600, 40 + Math.round(this.water / 10)); }

  hasPort(id) {
    for (const [b, level] of this.buildings) if (level === PORT && this.owner[b] === id) return true;
    return false;
  }

  buildOption(p) {
    const i = p.cell;
    if (!p.alive || this.owner[i] !== p.id) return null;
    const { count } = this.holdings(p.id);
    const price = (level) => Math.round(LEVELS[level].cost * (1 + PRICE_UP * Math.max(0, count - 1)));
    let near = null;
    for (const [b, level] of this.buildings) {
      if (this.owner[b] !== p.id || level === PORT) continue;
      const d = Math.hypot((b % N) - (i % N), Math.floor(b / N) - Math.floor(i / N));
      if (d < 3 && (!near || d < near.d)) near = { d, b, level };
    }
    if (!near) return this.buildings.has(i) ? null : { i, level: 0, cost: price(0) };
    const level = near.level + 1;
    return level < (this.advanced ? PORT : 3) ? { i: near.b, level, cost: price(level) } : null;
  }

  build(p) {
    const o = this.buildOption(p);
    if (!o || p.paused || p.cash < o.cost) return false;
    p.cash -= o.cost;
    this.buildings.set(o.i, o.level);
    this.changed.add(o.i);
    this.send(p, { t: 'built', level: o.level });
    return true;
  }

  shop(p) {
    const ports = [...this.buildings].filter(([b, level]) => level === PORT && this.owner[b] === p.id);
    const x = p.cell % N;
    const y = Math.floor(p.cell / N);
    let shore = false;
    for (let r = Math.max(0, y - 2); r <= Math.min(N - 1, y + 2); r++) {
      for (let c = Math.max(0, x - 2); c <= Math.min(N - 1, x + 2); c++) if (this.owner[r * N + c] === WATER) shore = true;
    }
    const close = ports.some(([b]) => Math.hypot((b % N) - x, Math.floor(b / N) - y) < 6);
    const wall = Math.ceil(p.wallUntil - this.now);
    return {
      guard: [GUARD_COST, p.guard ? 'hired' : ''],
      wall: [WALL_COST, wall > 0 ? `${wall}s left` : ''],
      port: [LEVELS[PORT].cost * (1 + ports.length / 2), !this.water ? 'needs water'
        : this.owner[p.cell] !== p.id || !shore ? 'go to your shore'
          : close || this.buildings.has(p.cell) ? 'too close' : ''],
      bomb: [BOMB_COST, this.bombsOff ? 'disabled' : ''],
    };
  }

  buy(p, what) {
    if (!this.advanced || !p.alive || p.paused) return false;
    const shop = this.shop(p);
    if (!Object.hasOwn(shop, what)) return false;
    const [cost, no] = shop[what];
    if (no || p.cash < cost) return false;
    p.cash -= cost;
    if (what === 'guard') p.guard = true;
    else if (what === 'wall') p.wallUntil = this.now + WALL_TIME;
    else if (what === 'port') {
      this.buildings.set(p.cell, PORT);
      this.changed.add(p.cell);
      this.send(p, { t: 'built', level: PORT });
    } else {
      this.lastBomb = this.now;
      this.bombs.push({ i: p.cell, by: p, from: this.now, at: this.now + BOMB_FUSE });
      this.broadcast({ t: 'bomb', i: p.cell, in: BOMB_FUSE });
      this.broadcast({ t: 'say', text: `${p.name} dropped a waterbomb!` });
    }
    return true;
  }

  freeBomb() {
    const { p } = this.show;
    if (!this.players.has(p.id) || this.players.get(p.id) !== p || this.bombsOff) { this.show = null; return; }
    this.show.at = this.now + 2;
    if (!p.alive || p.paused) return;
    const people = [...this.players.values()].filter((q) => q.ws && q.alive);
    let best = null;
    for (let y = 4; y < N - 4; y++) {
      for (let x = 4; x < N - 4; x++) {
        const d = Math.hypot(x - p.x, y - p.y);
        const i = y * N + x;
        if (d < 10 || d > 15 || Math.abs(y - p.y) > 6 || this.owner[i] === WATER || this.players.get(this.owner[i])?.ws) continue;
        if (people.some((q) => Math.hypot(x - q.x, y - q.y) < 10)) continue;
        let score = Math.random() * 3 - d / 2;
        for (const [b] of this.buildings) if (Math.hypot((b % N) - x, Math.floor(b / N) - y) < 6) score += 4;
        if (!best || score > best.score) best = { i, score };
      }
    }
    if (!best) return;
    this.show = null;
    this.lastBomb = this.now;
    this.bombs.push({ i: best.i, by: null, at: this.now + BOMB_FUSE });
    this.broadcast({ t: 'bomb', i: best.i, in: BOMB_FUSE });
    this.broadcast({ t: 'say', text: 'Look out, waterbomb!' });
  }

  sink(i) {
    if (this.water >= MOST_WATER) return false;
    this.owner[i] = WATER;
    this.buildings.delete(i);
    this.changed.add(i);
    this.water++;
    return true;
  }

  flood() {
    if (this.show && this.now >= this.show.at) this.freeBomb();
    const safe = (wave, i) => {
      const q = this.players.get(this.owner[i]);
      return q && (q.paused || (!wave.by && q.ws));
    };
    this.bombs = this.bombs.filter((b) => {
      if (b.at > this.now) return true;
      if (this.bombsOff) {
        if (b.by?.alive && b.by.bornAt <= b.from) b.by.cash += BOMB_COST;
        this.broadcast({ t: 'splash', i: b.i });
        return false;
      }
      this.waves.push({ by: b.by, left: (b.by ? 380 : 200) + Math.floor(Math.random() * (b.by ? 200 : 60)), front: [b.i], seen: new Set([b.i]) });
      this.broadcast({ t: 'splash', i: b.i });
      return false;
    });
    if (!this.waves.length) return;
    for (const wave of this.waves) {
      for (let n = 5; n > 0 && wave.left > 0 && wave.front.length && this.water < MOST_WATER;) {
        const k = Math.random() < 0.3 ? wave.front.length - 1 : Math.floor(Math.random() * wave.front.length);
        const i = wave.front[k];
        wave.front[k] = wave.front[wave.front.length - 1];
        wave.front.pop();
        if (safe(wave, i)) continue;
        const c = i % N;
        const next = [c > 0 && i - 1, c < N - 1 && i + 1, i >= N && i - N, i < N * (N - 1) && i + N];
        for (const j of next) if (j !== false && !wave.seen.has(j)) { wave.seen.add(j); wave.front.push(j); }
        if (this.owner[i] === WATER) continue;
        this.sink(i);
        wave.left--;
        n--;
      }
      if (!wave.front.length) wave.left = 0;
      if (wave.left > 0) continue;
      for (let again = true; again;) {
        again = false;
        for (const i of wave.front) {
          if (this.owner[i] === WATER || safe(wave, i)) continue;
          const c = i % N;
          const wet = [c > 0 && i - 1, c < N - 1 && i + 1, i - N, i + N].filter((j) => j !== false && this.owner[j] === WATER);
          if (wet.length >= 3 && this.sink(i)) again = true;
        }
      }
    }
    this.count();
    const by = this.waves[0].by;
    this.waves = this.waves.filter((w) => w.left > 0);
    for (const q of [...this.players.values()]) {
      if (q.alive && !q.tiles) this.evict(q, by && by !== q && by.alive ? by : null, 'water');
    }
    if (!this.bombsOff && this.water >= MOST_WATER) {
      this.bombsOff = true;
      this.waves = [];
      this.broadcast({ t: 'say', text: 'Waterbombs are disabled' });
    }
  }

  dropLoot(x = 2 + Math.random() * (N - 4), y = 2 + Math.random() * (N - 4), value = LOOT_VALUE, extra = false, gifted = false) {
    const id = this.lootId++;
    const l = {
      x: +clamp(x, 0.5, N - 0.5).toFixed(1), y: +clamp(y, 0.5, N - 0.5).toFixed(1),
      kind: Math.floor(Math.random() * 5), value, extra, gifted,
    };
    this.loot.set(id, l);
    this.broadcast({ t: 'loot', id, x: l.x, y: l.y, k: l.kind });
  }

  evict(p, by, why) {
    if (!p.alive || p.god) return;
    if (p.paused && why !== 'idle' && why !== 'admin') return;
    if (why === 'cut' && p.guard) {
      p.guard = false;
      this.clearTrail(p);
      this.send(p, { t: 'guarded', name: by.name });
      return;
    }
    p.alive = false;
    this.release(p, why === 'broke' && by ? by.id : 0);
    if (by) {
      by.evictions++;
      const cut = Math.floor(p.cash / 2);
      by.cash += cut;
      if (p.admin || p.gifted) by.gifted = true;
      this.send(by, { t: 'kill', name: p.name, cash: cut, why });
    }
    const pieces = clamp(Math.round(p.cash / 20), 5, 24);
    const value = Math.max(LOOT_VALUE, Math.floor(p.cash / 2 / pieces));
    for (let i = 0; i < pieces; i++) {
      const a = Math.random() * 7;
      const d = 1 + Math.random() * 3.5;
      this.dropLoot(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, value, true, p.admin || p.gifted);
    }
    this.broadcast({ t: 'evict', id: p.id, by: by?.id || 0, why, x: p.x, y: p.y });
    this.send(p, {
      t: 'dead', by: by?.name || '', why, best: Math.floor(p.best), evictions: p.evictions,
      time: Math.round(this.now - p.bornAt),
    });
    p.respawnAt = this.now + 2 + Math.random() * 3;
  }

  command(p, m) {
    if (!p.admin) return false;
    const target = this.players.get(m.to) ?? p;
    if (m.do === 'cash' || m.do === 'rich') target.gifted = true;
    if (m.do === 'cash') target.cash += 1000;
    else if (m.do === 'rich') target.cash += 1000000;
    else if (m.do === 'god') p.god = !p.god;
    else if (m.do === 'fast') p.fast = !p.fast;
    else if (m.do === 'freeze') this.frozenUntil = this.now < this.frozenUntil ? 0 : this.now + 8;
    else if (m.do === 'evict') this.evict(target, null, 'admin');
    else if (m.do === 'land' && p.alive) {
      const cx = p.cell % N;
      const cy = Math.floor(p.cell / N);
      for (let r = cy - 8; r <= cy + 8; r++) {
        for (let c = cx - 8; c <= cx + 8; c++) {
          if (r >= 0 && c >= 0 && r < N && c < N && Math.hypot(c - cx, r - cy) <= 8) this.setOwner(r * N + c, p.id);
        }
      }
      this.claim(p);
    } else if (m.do === 'hotel' && this.owner[p.cell] === p.id) {
      this.buildings.set(p.cell, 2);
      this.changed.add(p.cell);
    } else if (m.do === 'kick' && target !== p && target.ws) {
      target.ws.close(4000, 'kicked');
    } else if (m.do === 'bots' && Number.isInteger(m.n)) {
      this.full = clamp(m.n, 0, 20) + this.humans;
      this.fillBots();
      this.sendRoster();
    } else if (m.do === 'say') {
      const text = String(m.text ?? '').trim().slice(0, 60);
      if (text) this.broadcast({ t: 'say', text });
    }
    this.send(p, { t: 'admin', god: p.god, fast: p.fast, bots: this.full - this.humans });
    return true;
  }

  steer(p, dx, dy) {
    const d = Math.hypot(dx, dy);
    if (!Number.isFinite(d) || p.paused) return;
    p.dx = d > 0.05 ? dx / d : 0;
    p.dy = d > 0.05 ? dy / d : 0;
  }

  move(p, dt) {
    let speed = SPEED * (p.fast ? 1.8 : 1);
    if (this.owner[p.cell] === WATER) speed *= this.hasPort(p.id) ? 1.5 : 0.5;
    const x = clamp(p.x + p.dx * speed * dt, 0.3, N - 0.3);
    const y = clamp(p.y + p.dy * speed * dt, 0.3, N - 0.3);
    const from = p.cell;
    const to = cellAt(x, y);
    p.x = x;
    p.y = y;
    if (from !== to) {
      if (from % N !== to % N && Math.floor(from / N) !== Math.floor(to / N)) {
        this.enter(p, Math.floor(from / N) * N + (to % N));
      }
      if (p.alive) this.enter(p, to);
    }
    if (p.out) {
      const last = p.path[p.path.length - 1];
      if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 0.6) p.path.push([+p.x.toFixed(2), +p.y.toFixed(2)]);
    }
  }

  enter(p, i) {
    const line = this.trail[i];
    if (line && line !== p.id) {
      const q = this.players.get(line);
      if (q) this.evict(q, p, 'cut');
    }
    p.cell = i;
    if (this.owner[i] === p.id) {
      if (p.out) this.claim(p);
      return;
    }
    p.out = true;
    if (!this.trail[i]) { this.trail[i] = p.id; p.cells.push(i); }
  }

  charge(p, dt) {
    const id = this.owner[p.cell];
    const boss = id !== p.id && this.players.get(id);
    p.rentTo = 0;
    p.rate = 0;
    p.cash += (0.06 * p.tiles ** 0.7 + this.holdings(p.id).pay) * dt;
    if (boss && !boss.paused && this.now > p.graceUntil) {
      p.rentTo = id;
      p.rate = this.rateAt(p.cell) * (RENT + Math.min(20, boss.cash * GREED));
      const due = Math.min(p.cash, p.rate * dt);
      p.cash -= due;
      boss.cash += due;
      if (p.cash <= 0.01) { this.evict(p, boss, 'broke'); return; }
    }
    p.best = Math.max(p.best, p.cash);
  }

  collect(p) {
    for (const [id, l] of this.loot) {
      if (Math.abs(l.x - p.x) > 1.1 || Math.abs(l.y - p.y) > 1.1) continue;
      this.loot.delete(id);
      p.cash += l.value;
      if (l.gifted) p.gifted = true;
      this.broadcast({ t: 'got', id, by: p.id, v: l.value });
      if (!l.extra) this.dropLoot();
    }
  }

  tick(dt) {
    this.now += dt;
    if (this.advanced) this.flood();
    for (const p of [...this.players.values()]) {
      if (!p.ws && !p.alive && this.now > p.respawnAt) this.spawn(p);
      if (!p.alive) continue;
      if (p.paused) { p.rate = 0; p.rentTo = 0; this.shrink(p, dt); continue; }
      if (!p.ws) steerBot(this, p);
      if (this.now > this.frozenUntil || p.admin) this.move(p, dt);
      if (p.alive) this.charge(p, dt);
      if (p.alive) this.collect(p);
    }
    this.sendState();
  }

  send(p, m) { if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(m)); }

  broadcast(m) {
    const s = JSON.stringify(m);
    for (const p of this.players.values()) if (p.ws?.readyState === 1) p.ws.send(s);
  }

  sendRoster() {
    this.broadcast({ t: 'roster', p: [...this.players.values()].map((p) => [
      p.id, p.name, p.color, p.look, p.admin ? 1 : 0, p.ws ? 1 : 0,
    ]) });
  }

  sendState() {
    if (this.changed.size) {
      const tiles = [...this.changed].map((i) => [i, this.owner[i], this.buildings.get(i) ?? -1]);
      this.changed.clear();
      this.broadcast({ t: 'land', c: tiles });
    }
    const p = [...this.players.values()].filter((q) => q.alive)
      .map((q) => [q.id, +q.x.toFixed(2), +q.y.toFixed(2), Math.floor(q.cash), q.out ? 1 : 0, q.tiles, q.paused ? 1 : 0,
        (q.guard ? 1 : 0) + (q.wallUntil > this.now ? 2 : 0)]);
    for (const q of this.players.values()) {
      if (!q.ws) continue;
      const o = this.buildOption(q);
      this.send(q, {
        t: 's', p, rent: q.rate, to: q.rentTo, free: Math.max(0, Math.ceil(q.graceUntil - this.now)),
        build: o && [o.level, o.cost],
        shop: this.advanced ? this.shop(q) : undefined,
        port: this.advanced ? this.portPay() : undefined,
      });
    }
  }
}
