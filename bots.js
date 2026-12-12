import { N, WATER, cellAt } from './game.js';

const inside = (x, y) => x > 1 && y > 1 && x < N - 1 && y < N - 1;

function nearest(p, reach, test) {
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  let best = null;
  for (let ring = 0; ring <= reach; ring++) {
    if (best && ring > best.d) break;
    for (let y = cy - ring; y <= cy + ring; y++) {
      const edge = Math.abs(y - cy) === ring;
      for (let x = cx - ring; x <= cx + ring; x += edge ? 1 : Math.max(1, ring * 2)) {
        if (x < 0 || y < 0 || x >= N || y >= N || !test(y * N + x)) continue;
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
        if (!best || d < best.d) best = { x: x + 0.5, y: y + 0.5, d };
      }
    }
  }
  return best;
}

function planLoop(world, p) {
  for (let tries = 0; tries < 25; tries++) {
    const a = Math.random() * Math.PI * 2;
    const far = 4 + Math.random() * (5 + p.brave * 8);
    const x = p.x + Math.cos(a) * far;
    const y = p.y + Math.sin(a) * far;
    if (!inside(x, y)) continue;
    const owner = world.owner[cellAt(x, y)];
    if (owner === p.id && tries < 22) continue;
    if (owner === WATER && tries < 20) continue;
    if (owner && p.cash < 40 && tries < 12) continue;
    const turn = a + (Math.random() < 0.5 ? 1 : -1) * Math.PI * 0.55;
    const side = 4 + Math.random() * 6;
    const x2 = Math.max(1.5, Math.min(N - 1.5, x + Math.cos(turn) * side));
    const y2 = Math.max(1.5, Math.min(N - 1.5, y + Math.sin(turn) * side));
    return [{ x, y }, { x: x2, y: y2 }];
  }
  return [];
}

export function steerBot(world, p) {
  const { now } = world;
  if (now < p.nextThink) return;
  p.nextThink = now + 0.12 + Math.random() * 0.1;
  const go = (t) => world.steer(p, t.x - p.x, t.y - p.y);
  const home = () => nearest(p, N, (i) => world.owner[i] === p.id);
  const onOwn = world.owner[p.cell] === p.id;

  if (onOwn) {
    const o = world.buildOption(p);
    const keen = world.advanced && o && p.cash > o.cost * 2 ? 0.3 : 0;
    const enough = world.advanced && o?.level === 0 && world.holdings(p.id).count >= 5;
    if (o && !enough && p.cash > o.cost + 40 && Math.random() < 0.03 + o.level * 0.01 + keen) world.build(p);
  }

  const reach = Math.round(2 + p.brave * 5);
  const line = p.brave > 0.6 && Math.floor(now / 4 + p.id) % 3 === 0 && nearest(p, reach, (i) => {
    const id = world.trail[i];
    if (!id || id === p.id) return false;
    const q = world.players.get(id);
    return q && !q.paused && now - q.bornAt > 12;
  });
  if (line && (p.cash > 25 || !world.owner[cellAt(line.x, line.y)])) { go(line); return; }

  if (!onOwn) {
    const scared = [...world.players.values()].some((q) => q !== p && q.alive
      && p.path.some(([x, y], k) => k % 3 === 0 && Math.hypot(q.x - x, q.y - y) < 5 - p.brave * 3));
    const broke = p.rentTo && p.cash < p.rate * (2 - p.brave * 1.5);
    if (scared || broke || p.cells.length > 30 + p.brave * 30) p.plan = [];
  }

  if (p.plan?.length) {
    const t = p.plan[0];
    if (Math.hypot(t.x - p.x, t.y - p.y) < 0.8) p.plan.shift();
    else { go(t); return; }
  }
  if (p.plan?.length) return;
  if (!onOwn) { const h = home(); if (h) go(h); return; }
  p.plan = planLoop(world, p);
}

