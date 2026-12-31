// Reproduce Phase 05G's concentrated aisle. Report wall times separately
// from the deterministic search, clearance and capture assertions.
const assert = require('node:assert/strict');
const { Game, allowed, dist, xs, zs } = require('../src/world.js');
const collision = require('../src/collision.js');
const invariants = require('./invariants.cjs');
const { passage, detour, curves, extended, staggered } = require('./stress-fixtures.cjs');
function sequence(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}
function fleet(size, toe, s = passage({ toe }).s, reserved = []) {
  const random = sequence(0x12bb84);
  const candidates = [];
  for (const x of xs)
    for (const z of zs)
      for (let j = 0; j < 13; j++)
        for (const d of [-5, 0, 5]) {
          const a = x + 5.2 * j,
            b = z + 5.2 * j,
            h = 0.16 * (random() - 0.5);
          candidates.push({ x: x + d, z: b, h }, { x: a, z: z + d, h: Math.PI / 2 + h });
        }
  candidates.sort((a, b) => dist(a, s.player) - dist(b, s.player));
  for (const o of candidates) {
    if (s.cars.length === size) break;
    if (
      allowed(o, 2.32) &&
      !reserved.some(p => dist(p, o) < 5) &&
      !s.cars.some(v => dist(v, o) < 5)
    )
      s.cars.push({ ...o, bike: random() < 0.23, acquired: true, style: 2 });
  }
  assert.equal(s.cars.length, size);
  return s;
}
function timing(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  const q = f => Number(ordered[Math.floor(f * (ordered.length - 1))].toFixed(3));
  return {
    count: ordered.length,
    p95: q(0.95),
    p99: q(0.99),
    max: q(1),
    over50: ordered.filter(v => v > 50).length,
  };
}
function profile(size, toe, layout) {
  const scenario = layout === 'staggered' ? staggered().s : layout && detour(layout);
  const s = fleet(size, toe, scenario, layout === 'staggered' ? [scenario.pursuit.officer] : []),
    g = new Game(s),
    unit = g.officer;
  assert.deepEqual(invariants(g, collision, true), []);
  for (const [i, v] of s.cars.entries()) assert.equal(dist(v, g.cars[i]), 0);
  const steps = [],
    searches = [],
    progress = {};
  const find = collision.findRoute;
  let peak = 0;
  collision.findRoute = (...args) => {
    const start = performance.now(),
      result = find(...args);
    if (args[3] === 0.32 && args[6] != null) searches.push(performance.now() - start);
    return result;
  };
  try {
    for (let i = 0; i < (layout?.n >= 9 ? 4320 : layout ? 2640 : 1440) && !g.busted; i++) {
      const officer = { ...g.officer },
        count = searches.length,
        start = performance.now();
      g.tick(1 / 120, !layout && i < 367 ? { up: true, brake: true } : {}, 0);
      steps.push(performance.now() - start);
      peak = Math.max(peak, searches.length - count);
      if (i === 366 && !layout) assert.ok(dist(g.player, { x: -26, z: -62 }) < 0.05);
      if (g.officer) {
        if (layout === 'staggered') assert.equal(g.officer, unit);
        assert.ok(dist(officer, g.officer) <= 6.8 / 120 + 1e-6);
        for (const v of g.cars)
          if (dist(v, g.officer) < 4)
            assert.ok(collision.pathHullGap(officer, g.officer, v) >= 0.32 - 1e-6);
      }
      if (i % 120 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
    }
  } finally {
    collision.findRoute = find;
  }
  console.log(
    JSON.stringify({
      size,
      toe,
      detour: layout === 'staggered' ? layout : layout && (layout.bend ? 'curved' : 'angled'),
      boundaryPasses: unit.nav?.boundaryPass || 0,
      local: s.cars.filter(v => dist(v, s.player) < 80).length,
      tickMs: timing(steps),
      officerSearchMs: timing(searches),
      peak,
      capture: g.busted ? Number(g.time.toFixed(3)) : null,
    })
  );
  assert.equal(peak, 1);
  if (layout === 'staggered') {
    assert.ok(unit.nav.boundaryPass > 0);
    assert.equal(g.money, 1710);
    const copy = new Game(JSON.parse(JSON.stringify(g.save())));
    assert.deepEqual(copy.save().cars, g.save().cars);
    assert.equal(copy.busted.fine, 390);
  }
  assert.equal(g.busted?.fine, 390);
  assert.deepEqual(invariants(g, collision, true), []);
}
// Independent flood fill over world axes. No route planner, authored
// centerline or assumed orientation. Every connection is a swept segment.
const { solids } = require('../src/environment.js');
function connected(s, spacing = 0.16, radius = 0.32) {
  const start = s.player,
    goal = s.pursuit.officer;
  const clear = (a, b) =>
    collision.clearPath(a, b, radius, solids) &&
    s.cars.every(
      v =>
        v.x < Math.min(a.x, b.x) - 3.3 ||
        v.x > Math.max(a.x, b.x) + 3.3 ||
        v.z < Math.min(a.z, b.z) - 3.3 ||
        v.z > Math.max(a.z, b.z) + 3.3 ||
        collision.pathHullGap(a, b, v) >= radius
    );
  const queue = [{ ...start, i: 0, j: 0 }],
    seen = new Set([0]);
  for (let head = 0; head < queue.length; head++) {
    const a = queue[head];
    if (clear(a, goal)) return true;
    if (head >= 80000) throw new Error('reachability inconclusive');
    for (let i = a.i - 1; i <= a.i + 1; i++)
      for (let j = a.j - 1; j <= a.j + 1; j++) {
        const key = i * 16384 + j;
        if (seen.has(key)) continue;
        const b = { x: start.x + i * spacing, z: start.z + j * spacing, i, j };
        if (clear(a, b)) {
          seen.add(key);
          queue.push(b);
        }
      }
  }
  return false;
}
function invalid(s) {
  for (const [i, v] of s.cars.entries()) {
    if (!v.boat && !collision.clearHull(v, solids)) return 'static ' + i;
    for (let j = 0; j < i; j++)
      if (dist(v, s.cars[j]) < 6 && collision.vehicleGap(v, s.cars[j]) < -1e-6)
        return 'overlap ' + i + '/' + j;
  }
  for (const [p, r] of [
    [s.player, 0.4],
    [s.pursuit.officer, 0.32],
  ])
    if (!collision.allowed(p, r, solids) || s.cars.some(v => collision.hullGap(p, v) < r - 1e-6))
      return 'invalid start';
}
function arrangement(seed) {
  const r = sequence(seed);
  r();
  r();
  const f = (a, b) => Number((a + (b - a) * r()).toFixed(4));
  return detour({
    parallel: false,
    z: [-43, -80, -110, -137, -165][seed % 5],
    w: f(1.53, 1.82),
    n: 3 + Math.floor(r() * 4),
    theta: f(-0.12, 0.12),
    skew: f(-0.16, 0.16),
    toe: f(0.015, 0.087),
    bend: f(-0.48, 0.48),
    k: f(0.5, 1.2),
    stagger: f(0, 0.19),
    asym: f(0, 0.05),
    bias: f(-0.05, 0.05),
    side: (seed % 2 ? 1 : -1) * f(4.5, 8),
    along: f(-2, 9),
  });
}
function staggeredVariation(id) {
  const random = require('../src/world.js').seed(id);
  const offsets = [0];
  while (offsets.length < 3 + (id % 7))
    offsets.push(offsets.at(-1) + (random() > 0.5 ? 1 : -1) * (0.11 + 0.15 * random()));
  return staggered({
    offsets,
    angle: (random() - 0.5) * 0.26,
    width: 1.45 + random() * 0.026,
    side: id % 2 ? 1 : -1,
    shift: random() * 0.08,
    toe: random() * 0.01,
    asym: random() * 0.009,
  });
}

function checkWitness(g, path) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    assert.ok(collision.clearPath(a, b, 0.4, solids));
    for (const v of [...g.cars, ...g.traffic])
      assert.ok(collision.pathHullGap(a, b, v) >= 0.4, 'blocked witness at ' + i);
  }
}

// node tests/navigation.cjs --sweep [first] [count] [extended|long|staggered]
function sweep(first = 0x5a10, count = 96, variant) {
  const excluded = [];
  let passed = 0,
    minClearance = Infinity,
    geometry = 0,
    longest = 0;
  for (let seed = first; seed < first + count; seed++) {
    const fixture = variant === 'staggered' && staggeredVariation(seed);
    const s = fixture
      ? fixture.s
      : variant === 'long'
        ? extended(seed, 8 + (seed % 4))
        : variant === 'extended'
          ? extended(seed)
          : arrangement(seed);
    const reason = invalid(s);
    if (reason) {
      excluded.push({ seed, reason });
      continue;
    }
    assert.ok(connected(s) || connected(s, 0.08), 'reachability unproved for ' + seed);
    const g = new Game(s),
      progress = {};
    if (
      g.cars.length !== s.cars.length ||
      s.cars.some((v, i) => dist(v, g.cars[i]) > 1e-6) ||
      dist(g.player, s.player) > 1e-6 ||
      dist(g.officer, s.pursuit.officer) > 1e-6 ||
      invariants(g, collision, true).length
    )
      throw new Error('unexpected restoration change for ' + seed);
    try {
      const officer = g.officer;
      if (fixture) checkWitness(g, fixture.path);
      for (let i = 0; i < (variant ? 36 : 24) * 120 && !g.busted; i++) {
        const old = { x: officer.x, z: officer.z };
        g.tick(1 / 120);
        assert.ok(g.busted || g.officer === officer, 'officer replaced');
        assert.ok(dist(old, officer) <= 6.8 / 120 + 1e-6, 'officer jumped');
        assert.ok(collision.clearPath(old, officer, 0.32, solids), 'static contact');
        for (const v of [...g.cars, ...g.traffic])
          if (dist(v, old) < 4) {
            minClearance = Math.min(minClearance, collision.pathHullGap(old, officer, v));
            assert.ok(minClearance >= 0.32 - 1e-6, 'swept contact');
          }
        if (i % 120 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
      }
      assert.equal(g.busted?.fine, 390);
      if (officer.nav?.boundaryPass) geometry++;
      longest = Math.max(longest, g.time);
      passed++;
    } catch (e) {
      throw new Error('Navigation seed ' + seed + ' at ' + g.time, { cause: e });
    }
  }
  console.log({ first, count, passed, excluded, longest, minClearance, geometry });
  assert.ok(passed > 0);
}
module.exports = { fleet, arrangement, connected, invalid, checkWitness };
if (require.main === module && process.argv[2] === '--sweep') {
  const [first, count, variant] = process.argv.slice(3);
  sweep(first && Number(first), count && Number(count), variant);
} else if (require.main === module) {
  for (const n of [100, 250, 500]) for (const toe of [0, 0.07]) profile(n, toe);
  for (const n of [100, 250, 500])
    for (const layout of [{}, curves[2]]) profile(n, undefined, layout);
  profile(500, undefined, { n: 10, z: -131 });
  for (const n of [100, 250, 500]) profile(n, undefined, 'staggered');
}
