const assert = require('node:assert/strict'),
  test = require('node:test');
const { Game, allowed, dist, seed, contracts } = require('../src/world.js');
const { vehicleGap, hullGap } = require('../src/collision.js');
const { saturated, corner } = require('./stress-fixtures.cjs');
const reload = g => new Game(JSON.parse(JSON.stringify(g.save())));
const play = (g, seconds, input) => {
  for (let i = 0; i < seconds * 120 && !g.busted; i++) g.tick(1 / 120, input, 0);
};
function separated(g) {
  for (const t of g.traffic)
    for (const c of [...g.cars, ...g.traffic])
      if (c !== t && dist(t, c) < 6)
        assert.ok(vehicleGap(t, c) >= -1e-6, 'overlap ' + t.id + ' / ' + c.id);
}
test('C-H01 dispatch fills all six slots even with preferred and backup lanes blocked', () => {
  for (const full of [false, true]) {
    const g = new Game({ ...saturated(full), alert: 6 });
    for (const state of [g, reload(g)]) {
      assert.equal(state.patrols.length, 6);
      assert.equal(state.patrols.filter(v => v.state === 'blocking').length, 2);
      assert.ok(Number.isFinite(state.officer.x + state.officer.z));
      separated(state);
    }
  }
});
test('C-H02 an open but isolated corner must not strand the hotel response', () => {
  for (const [x, z] of [
    [5.5, 65],
    [-5.5, 5],
    [-5.5, 65],
  ]) {
    const g = new Game(corner(x, z));
    assert.ok(g.doorway());
    play(g, 0.5);
    assert.ok(g.doorway());
    play(g, 1.45, { left: true });
    assert.ok(g.toggleCar() && g.advance());
    play(g, 20, { up: true });
    assert.equal(g.busted?.fine, 390, 'corner ' + [x, z]);
    assert.ok(!g.alert && !g.job);
  }
});
test('C-M01 saturated traffic restores and transfers ownership without duplicates', () => {
  for (const full of [false, true]) {
    const g = new Game(saturated(full));
    separated(g);
    const d = g.traffic[1],
      v = g.takeTraffic(d);
    assert.ok(v && dist(v, d) >= 4.65);
    assert.equal(g.traffic.length, 24);
    separated(g);
    separated(reload(g));
  }
});
test('C-M02 helicopter cannot descend onto a bumper at any orientation', () => {
  for (const h of [0, Math.PI / 2, Math.PI, 1.13]) {
    const s = new Game().save();
    Object.assign(s.player, { x: -24, z: 49, h: 0, car: 9 });
    s.cars[9].alt = 10;
    Object.assign(s.cars[0], { x: -24 + Math.sin(h) * 3.5, z: 49 - Math.cos(h) * 3.5, h });
    const g = new Game(s);
    play(g, 2, { descend: true });
    assert.ok(g.vehicle.alt >= 3);
    g.cars[0].x += 10;
    play(g, 1, { descend: true });
    assert.equal(g.vehicle.alt, 0);
  }
});
test('C-M03 arrest and reload select a free release point', () => {
  const g = new Game();
  Object.assign(g.cars[1], { x: 9.5, z: 32, h: 0 });
  g.money = 300;
  g.startPursuit(1, g.player);
  play(g, 20);
  assert.equal(g.busted?.fine, 65);
  for (const state of [g, reload(g)]) {
    assert.ok(allowed(state.player, 0.4));
    for (const c of [...state.cars, ...state.traffic]) assert.ok(hullGap(state.player, c) >= 0.4);
  }
});
const placement = require('../src/placement.js');
const collision = require('../src/collision.js');
const invariants = require('./invariants.cjs');
function randomState(n, r) {
  const s = new Game().save(),
    pick = arr => arr[Math.floor(r() * arr.length)];
  const size = [10, 37, 100, 250, 500][n % 5];
  const id = [null, 0, 5, 7, 9][Math.floor(n / 2) % 5];
  const pose = () => ({
    ...placement.position(pick(placement.roads), 10 + r() * 42),
    h: r() * Math.PI * 2,
  });
  const pos = id === 7 ? { x: -125 + r() * 74, z: -208 + r() * 345, h: r() * 6.28 } : pose();
  const { x, z, h } = pos;
  Object.assign(s.player, { x, z, h, car: id });
  if (id != null) Object.assign(s.cars[id], { x, z, h });
  if (id === 9) s.cars[9].alt = r() * 24;
  for (let attempt = 0; s.cars.length < size && attempt < 5000; attempt++) {
    const { x, z, h } = pose(),
      o = { x, z, h, acquired: true, style: 0, bike: r() < 0.22 };
    if (!allowed(o, 2.32) || dist(o, s.player) < 5 || s.cars.some(c => dist(c, o) < 4.8)) continue;
    s.cars.push(o);
  }
  assert.equal(s.cars.length, size);
  s.alert = n % 7;
  s.money = 800;
  s.job = { id: pick(contracts).id, stage: 0 };
  return s;
}
function scenario(n) {
  const r = seed(n);
  let g = new Game(randomState(n, r));
  const check = full => {
    const errors = invariants(g, collision, full);
    if (errors.length)
      assert.fail('seed ' + n + ' t=' + g.time + ' ' + JSON.stringify(errors.slice(0, 3)));
  };
  check(true);
  for (let j = 0; j < 12; j++) {
    const input = {
      up: r() < 0.74,
      right: r() < 0.32,
      left: r() < 0.35,
      brake: r() < 0.2,
      rise: r() < 0.27,
      descend: r() < 0.5,
    };
    if (!input.up) input.down = r() < 0.6;
    if (j === 3 || j === 8) g.toggleCar();
    if (j === 4 || j === 9) g.interact();
    if (j === 6) {
      const old = g;
      g = reload(g);
      assert.equal(g.money, old.money);
      assert.equal(g.player.car, old.player.car);
      assert.equal(g.alert?.level, old.alert?.level);
      assert.equal(g.job?.id, old.job?.id);
      assert.equal(g.cars.length, old.cars.length);
      check(true);
    }
    for (let k = 0; k < 30; k++) {
      g.tick(1 / 120, input, j * 0.19);
      if (k % 10 === 9) check(false);
      if (g.busted) {
        check(true);
        return;
      }
    }
  }
  check(true);
}
test('seeded vehicle, traffic, mission, pursuit and restore invariants', () => {
  const failures = [];
  for (
    let n = Number(process.env.UNBOUND_SEED || 1),
      end = n + Number(process.env.UNBOUND_CASES || 35);
    n < end;
    n++
  ) {
    try {
      scenario(n);
      scenario(Math.imul(n, 2654435761) >>> 0);
    } catch (e) {
      failures.push([n, e.message.slice(0, 200)]);
    }
  }
  assert.deepEqual(failures, []);
});
test('negative controls catch nonfinite units, overlaps and broken assignments', () => {
  const g = new Game();
  assert.deepEqual(invariants(g, collision, true), []);
  g.cars[0].z = NaN;
  g.job = { id: 'fare', stage: 1, passengerCar: 9 };
  Object.assign(g.traffic[0], g.cars[1]);
  const problems = invariants(g, collision, true).map(i => i[0]);
  for (const e of ['nonfinite', 'overlap', 'fare link', 'player link'])
    assert.ok(problems.includes(e));
});
test('dispatch retries and a refused takeover is atomic when all lanes are occupied', () => {
  const g = new Game(),
    driver = g.traffic[1],
    count = g.cars.length;
  // Block every candidate interval, including the narrowest allowed buffer.
  for (const road of placement.roads)
    for (let t = 9; t <= 51; t += 7) {
      g.cars.push({ ...placement.position(road, t), id: g.cars.length, style: 0, speed: 0 });
    }
  const original = { ...driver },
    people = g.people.length,
    size = g.cars.length;
  assert.equal(g.takeTraffic(driver), null);
  assert.deepEqual(driver, original);
  assert.equal(g.people.length, people);
  assert.equal(g.cars.length, size);
  g.startPursuit(6, g.player);
  assert.equal(g.patrols.length, 1);
  g.cars.length = count;
  play(g, 1.2);
  assert.equal(g.patrols.length, 6);
  separated(g);
});
test('after a fresh obstruction strands an officer, another reachable approach is used', () => {
  const g = new Game(corner());
  assert.ok(g.doorway());
  play(g, 0.5);
  assert.ok(g.doorway());
  play(g, 1.45, { left: true });
  assert.ok(g.toggleCar() && g.advance());
  // Move the existing response to an isolated legal corner after dispatch.
  const trapped = g.officer;
  Object.assign(trapped, { x: 5, z: 63 });
  assert.ok(placement.freeFoot(g, trapped, 0.32));
  play(g, 1, { up: true });
  assert.equal(g.officer, trapped);
  assert.ok(!g.busted);
  play(g, 15);
  assert.equal(g.busted?.fine, 390);
});
test('air units stay restorable near the edge and overlapping saved launches are rejected', () => {
  const s = new Game().save();
  Object.assign(s.player, { x: -55, z: 135, car: 7 });
  Object.assign(s.cars[7], { x: -55, z: 135 });
  s.alert = 6;
  s.pursuit = {
    marine: [
      { x: -55, z: 135, h: 0 },
      { x: -45, z: -145, h: 0 },
    ],
  };
  const g = new Game(s);
  play(g, 0.25);
  assert.equal(g.marine.length, 2);
  assert.ok(g.air.z <= 148);
  assert.deepEqual(invariants(g, collision, true), []);
  assert.deepEqual(reload(g).air, g.air);
});
test('restoration repairs duplicate owned hulls and foot spawns without corrupting IDs or fare', () => {
  const s = new Game().save();
  s.cars.push({ ...s.cars[0], acquired: true });
  Object.assign(s.player, { car: null });
  s.job = { id: 'fare', stage: 1, passengerCar: 10 };
  const g = new Game(s);
  assert.equal(g.cars.length, 11);
  assert.equal(g.job.passengerCar, 10);
  assert.deepEqual(invariants(g, collision, true), []);
  assert.deepEqual(reload(g).save().cars, g.save().cars);
  assert.equal(allowed({ x: NaN, z: 33 }, 0.4), false);
});
test('release never restores an active chase, job or occupied car from a conflicting save', () => {
  const s = new Game().save();
  s.alert = 5;
  s.busted = { fine: 100 };
  s.job = { id: 'fare', stage: 0 };
  const g = new Game(s);
  assert.equal(g.busted.fine, 100);
  assert.deepEqual(invariants(g, collision, true), []);
});

// Seed each objective independently. This verifies checkpoint restoration and
// settlement, while the live browser scenarios cover driving between stops.
test('all contract stages resume with their assigned ride and award exactly once', () => {
  const r = seed(5050401);
  for (const contract of contracts) {
    for (let round = 0; round < 10; round++) {
      let g = new Game();
      g.money = Math.floor(r() * 1000);
      const money = g.money;
      assert.ok(g.startJob(contract.id));
      const ride = r() < 0.5 ? 0 : 5;
      for (let stage = 0; stage < contract.stages.length; stage++) {
        const o = g.objective(),
          car = o.mode === 'foot' ? null : o.mode === 'boat' ? 7 : ride;
        const p = { x: o.x, z: o.z, h: r() * Math.PI * 2 };
        Object.assign(g.player, p, { car });
        if (g.vehicle) Object.assign(g.vehicle, p);
        g.inside = o.room ? { id: o.room, x: 0, z: -1, h: 0, walk: 0 } : null;
        g = reload(g);
        assert.equal(g.job.stage, stage);
        assert.ok(g.advance(), contract.id + ' ' + stage);
        assert.equal(g.money, money + (stage === contract.stages.length - 1 ? contract.fee : 0));
        assert.deepEqual(invariants(g, collision, true), []);
      }
      g = reload(g);
      assert.ok(!g.advance());
      assert.equal(g.money, money + contract.fee);
      assert.deepEqual(g.done, [contract.id]);
    }
  }
});

const { aisle, intercept, flight } = require('./stress-fixtures.cjs');
test('E-H01 an officer follows the player into an open aisle without clipping or jumping', () => {
  for (const [width, z, h] of [
    [2.2, -40, 0],
    [1.69, -104, 0],
    [1.82, -40, 0.24],
    [2.2, 13, -0.23],
  ]) {
    const g = new Game(aisle(width, z, h));
    const player = { ...g.player };
    const target = { x: -28, z };
    assert.ok(g.cars.every(v => collision.pathHullGap(player, target, v) >= 0.4));
    const progress = {};
    let entered = false;
    for (let i = 0; i < 20 * 120 && !g.busted; i++) {
      const old = { ...g.officer };
      g.tick(1 / 120, i < 265 ? { up: true, brake: true } : {}, h);
      if (i % 30 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
      if (i === 264) assert.ok(dist(g.player, target) < 0.1);
      if (g.officer) {
        assert.ok(dist(old, g.officer) <= 6.8 / 120 + 1e-6, 'no jump');
        for (const v of g.cars) assert.ok(collision.pathHullGap(old, g.officer, v) >= 0.32 - 1e-6);
        if (dist(g.officer, target) < 2.8) entered = true;
      }
    }
    assert.ok(entered && g.busted?.fine === 390, 'aisle ' + [width, z, h]);
  }
});
test('E-H02 real roadblock contact, elapsed timer and arrest survive multiple reloads', () => {
  let g = new Game(intercept());
  for (let i = 0; i < 900 && g.alert?.stopped < 0.25; i++) g.tick(1 / 120, { up: true });
  assert.equal(g.alert.level, 4);
  assert.ok(g.alert.stopped >= 0.25);
  for (let i = 0; i < 3; i++) {
    const r = reload(g);
    assert.equal(r.alert.stopped, g.alert.stopped);
    for (const [index, v] of g.patrols.entries()) {
      const c = r.patrols[index];
      assert.equal(dist(v, c), 0);
      assert.equal(c.state, v.state);
      if (v.state === 'blocking') assert.equal(c.blockTime, v.blockTime);
    }
    assert.deepEqual(invariants(r, collision, true), []);
    play(r, 0.1);
    assert.ok(r.alert.stopped > g.alert.stopped);
    g = r;
  }
  play(g, 0.3);
  assert.equal(g.busted?.fine, 260);
});
test('E-H02 lateral contact and a released roadblock retain their roles', () => {
  const s = intercept();
  Object.assign(s.player, { car: null, x: -24.7, z: -10 });
  s.pursuit = { patrols: [null, null, { x: -28, z: -10, h: 0, blockHeading: 0, blockTime: 12 }] };
  const g = new Game(s);
  play(g, 0.35, { left: true });
  const r = reload(g);
  assert.equal(dist(r.patrols[2], g.patrols[2]), 0);
  play(r, 0.6);
  assert.equal(r.busted?.fine, 195);
  g.patrols[2].state = 'pursuit';
  assert.equal(reload(g).patrols[2].state, 'pursuit');
});
test('E-M01 aircraft clearance includes hosts, walls, props and the land perimeter', () => {
  const env = require('../src/environment.js'),
    b = env.buildings[0];
  for (const [x, z, h] of [
    [9.5, 32, 0],
    [26, b.z + b.d / 2 + 2.05, 0],
    [-27, -214.4, 0],
    [-39, 8, Math.PI / 2],
    [-12.6, -215 + 2.25, 0],
    [418.2, 12, Math.PI / 2],
  ]) {
    const s = flight(x, z, h),
      g = new Game(s);
    play(g, 2.5, { descend: true });
    assert.ok(g.vehicle.alt >= 3, 'landing ' + [x, z]);
    s.cars[9].alt = 0;
    const copy = new Game(s);
    assert.ok(dist(copy.vehicle, { x, z }) > 1);
    assert.equal(dist(copy.vehicle, copy.player), 0);
  }
});
test('E-M02 Sunset drive reserves a free footprint before serialization', () => {
  for (const id of [9, 2, 5]) {
    const s = flight(139.25, 49, 0, 0);
    if (id !== 9) {
      Object.assign(s.cars[9], { x: -24, z: 49 });
      Object.assign(s.cars[id], { x: 139.25, z: 49, h: 0.7 });
      s.player.car = id;
    }
    const g = new Game(s),
      old = { ...g.vehicle };
    assert.ok(g.startSunset());
    assert.equal(g.player.car, 0);
    assert.deepEqual(invariants(g, collision, true), []);
    assert.equal(dist(old, reload(g).cars[id]), 0);
    assert.ok(dist(old, g.vehicle) < 12);
  }
});
test('E-L01 occupied boat follows all hull repairs even before the first tick', () => {
  for (const id of [7, 8]) {
    const s = new Game().save();
    Object.assign(s.player, { x: -46, z: 64, car: id });
    Object.assign(s.cars[id], { x: -46, z: 64, h: 1 });
    const g = new Game(s);
    assert.deepEqual(invariants(g, collision, true), []);
    const a = g.save();
    assert.equal(dist(a.player, a.cars[id]), 0);
    assert.equal(a.player.h, a.cars[id].h);
    assert.equal(dist(reload(g).player, g.player), 0);
  }
});

test('05F invariant negative controls catch static, pedestrian, ID, dispatch and temporal failures', () => {
  const g = new Game(aisle());
  const progress = {};
  assert.deepEqual(invariants(g, collision, true, progress), []);
  g.time += 13;
  assert.ok(invariants(g, collision, true, progress).some(i => i[0] === 'pursuit deadlock'));
  g.traffic[2].id = g.traffic[1].id;
  g.patrols.pop();
  Object.assign(g.cars[2], { x: 26, z: -177 });
  Object.assign(g.cars[9], { x: g.sol.x, z: g.sol.z });
  const issues = invariants(g, collision, true).map(i => i[0]);
  for (const error of ['static hull', 'duplicate id', 'missing response', 'pedestrian'])
    assert.ok(issues.includes(error), error);
});

test('E-H02 a saved response has priority over transient spawns and cannot overlap another unit', () => {
  const s = intercept(),
    origin = new Game().traffic[1];
  const poses = [
    { x: origin.x, z: origin.z, h: origin.h },
    { x: -24, z: 17, h: Math.PI * 0.5 },
  ];
  s.pursuit = { patrols: [...poses, poses[1]], officer: { x: -24, z: 18.5, h: 0 } };
  const g = new Game(s);
  for (let i = 0; i < 2; i++) assert.equal(dist(g.patrols[i], poses[i]), 0);
  assert.equal(dist(g.officer, s.pursuit.officer), 0);
  assert.deepEqual(invariants(g, collision, true), []);
});
test('E-M01 rotated body, furniture edges and moving bystanders block landing', () => {
  const env = require('../src/environment.js');
  const umbrella = env.props.find(p => p.kind === 'umbrella');
  const s = flight(umbrella.x + 3.5, umbrella.z, Math.PI / 2);
  const g = new Game(s);
  play(g, 3, { descend: true });
  assert.ok(g.vehicle.alt >= 4);
  const v = new Game(flight(-26, 17, Math.PI / 2));
  const person = v.people[1];
  Object.assign(person, { x: -23.5, z: 17, wait: 10 });
  play(v, 2.5, { descend: true });
  assert.equal(v.vehicle.alt, 3);
  person.x += 6;
  play(v, 0.75, { descend: true });
  assert.equal(v.vehicle.alt, 0);
});
test('E-M02 continue and start on foot repair invalid poses before saving', () => {
  const g = new Game();
  Object.assign(g.vehicle, { x: 26, z: -177 });
  g.validateStart();
  assert.equal(dist(g.vehicle, g.player), 0);
  assert.deepEqual(invariants(g, collision, true), []);
  Object.assign(g.player, { car: null, x: g.vehicle.x, z: g.vehicle.z });
  g.validateStart();
  assert.deepEqual(invariants(g, collision, true), []);
});

const { passage, detour, curves, extended, denseHotel } = require('./stress-fixtures.cjs');
test('K-L01 discover off-center approaches independently and reject a sealed aisle', () => {
  const { arrangement, connected, invalid } = require('./navigation.cjs');
  for (const seed of [23064, 23070, 23086, 23088, 23097, 23099, 23119, 23121, 23143]) {
    const s = arrangement(seed);
    assert.equal(invalid(s), undefined);
    assert.ok(connected(s, 0.08, 0.4) || connected(s, 0.04, 0.4), String(seed));
  }
  assert.match(invalid(arrangement(23077)), /static/);
  const s = detour();
  assert.ok(connected(s));
  s.cars.push({ x: -26, z: -80.44, h: Math.PI / 2, acquired: true, style: 1 });
  assert.equal(invalid(s), undefined);
  assert.equal(connected(s, 0.08), false);
});
test('K-M01 dense hotel placement survives cancellation and repeated Continue saves', () => {
  const s = denseHotel();
  assert.equal(s.cars.length, 249);
  let g = new Game(s);
  for (const [i, o] of s.cars.entries()) assert.equal(dist(o, g.cars[i]), 0);
  play(g, 4, { descend: true });
  assert.equal(g.vehicle.alt, 0);
  const parked = g.save().cars[9];
  g.endJob();
  const waiting = { ...g.sol };
  const legacy = new Game({ ...g.save(), fareHost: { x: 10, z: -193.4375 } });
  legacy.validateStart();
  assert.deepEqual(legacy.save().cars[9], parked);
  assert.ok(dist(legacy.sol, require('../src/world.js').stops.hotel) <= 16);
  assert.equal(dist(legacy.sol, reload(legacy).sol), 0);
  assert.deepEqual(invariants(g, collision, true), []);
  for (let j = 0; j < 5; j++) {
    g = reload(g);
    g.validateStart();
    assert.deepEqual(g.save().cars[9], parked);
    assert.equal(g.player.car, 9);
    assert.equal(dist(g.vehicle, g.player), 0);
    assert.equal(dist(g.sol, waiting), 0);
    assert.deepEqual(invariants(g, collision, true), []);
  }
  assert.ok(dist(waiting, require('../src/world.js').stops.hotel) <= 16);
});
for (const [name, s] of [
  ['angled', detour({ n: 10, z: -131 })],
  ['83407', extended(83407, 11)],
  ['83414', extended(83414, 10)],
]) {
  test('K-H01 follow the full detour past distant blockers ' + name, () => {
    const g = new Game(s),
      u = g.officer,
      env = require('../src/environment.js');
    assert.equal(dist(u, s.pursuit.officer), 0);
    assert.equal(g.cars.length, s.cars.length);
    for (const [i, v] of s.cars.entries()) assert.equal(dist(g.cars[i], v), 0);
    assert.deepEqual(invariants(g, collision, true), []);
    let contact = 0,
      calls = 0;
    const original = collision.findRoute;
    collision.findRoute = (...a) => {
      const route = original(...a);
      if (a[0] === u) {
        calls++;
        let from = u;
        for (const p of route) {
          for (const v of g.cars)
            assert.ok(collision.pathHullGap(from, p, v) >= 0.32 - 1e-7, 'planned through ' + v.id);
          from = p;
        }
      }
      return route;
    };
    try {
      for (let i = 0; i < 36 * 120 && !g.busted; i++) {
        calls = 0;
        const prev = { x: u.x, z: u.z };
        assert.ok(g.alert?.seen);
        assert.equal(g.officer, u);
        g.tick(1 / 120);
        assert.ok(calls <= 1);
        assert.ok(
          dist(prev, u) <= 6.8 / 120 + 1e-7 && collision.clearPath(prev, u, 0.32, env.solids)
        );
        for (const v of g.cars)
          if (dist(prev, v) < 4) assert.ok(collision.pathHullGap(prev, u, v) >= 0.32 - 1e-7);
        if (g.busted) assert.ok(contact >= 95);
        else if (g.alert.stopped > 0) {
          assert.ok(dist(u, g.player) < 2.8);
          contact++;
        } else contact = 0;
      }
    } finally {
      collision.findRoute = original;
    }
    assert.equal(g.busted?.fine, 390);
  });
}

test('K-H01 indexed segment tests agree with a full scan for distant and moving obstacles', () => {
  const rand = seed(510512),
    index = collision.createVehicleIndex();
  const point = () => ({ x: rand() * 551 - 131, z: rand() * 364 - 216 });
  const obstacles = Array.from({ length: 500 }, (_, i) => ({
    ...point(),
    h: rand() * Math.PI * 2,
    ...[{ bike: true }, { boat: true }, { heli: true, alt: 0 }, {}, { radius: 2.47 }][i % 5],
  }));
  for (let step = 0; step < 4; step++) {
    for (const o of obstacles.slice(0, 20)) Object.assign(o, point());
    index.prepare(obstacles);
    for (let i = 0; i < 500; i++) {
      const a = point(),
        b = i % 2 ? point() : { x: a.x + rand() * 8 - 4, z: a.z + rand() * 8 - 4 };
      const r = i % 3 ? 0.32 : 2.32;
      const expected = obstacles.some(o =>
        o.radius == null
          ? collision.blocksWalk(a, b, o, r)
          : collision.crossesCircle(a, b, o, r + o.radius)
      );
      assert.equal(index.blocked(a, b, 2.82 + r, r), expected);
    }
  }
});
test('K-H01 a partial gate invalidates inherited branches without losing a clear detour', () => {
  const env = require('../src/environment.js');
  const start = { x: -23, z: -110 };
  for (const n of [5, 10]) {
    const g = new Game(detour({ n })),
      memory = {};
    const plan = () => collision.findRoute(start, g.player, env, 0.32, g.cars, 1.8, 3, memory);
    assert.deepEqual(plan(), []);
    const inherited = [...memory.frontier.pending];
    const gate = { x: -27, z: -110 + n * 5.16 + 4.1, h: Math.PI / 2, style: 1 };
    assert.ok(collision.clearHull(gate, env.solids) && !placement.occupied(g, gate));
    g.cars.push(gate);
    const route = plan();
    assert.ok(inherited.some(node => node.rejected));
    assert.equal(route.at(-1), g.player);
    assert.equal(memory.frontier, null);
    let from = start;
    for (const to of route) {
      assert.ok(collision.clearPath(from, to, 0.32, env.solids));
      for (const v of g.cars) assert.ok(collision.pathHullGap(from, to, v) >= 0.32 - 1e-7);
      from = to;
    }
  }
});
test('K-M01 even a remote fallback remembers a cancelled replay without importing its coordinates', () => {
  const { hotel } = require('../src/world.js').stops;
  const s = flight(hotel.x, hotel.z, 0, 0);
  s.job = { id: 'fare', stage: 1, passengerCar: 0 };
  s.done = ['fare'];
  const g = new Game(s);
  // Force exhaustion of the local search with temporary crowd exclusions.
  // Restoring a fresh day clears the crowd but must leave the plane parked.
  for (let i = -16; i <= 16; i++)
    for (let j = -16; j <= 16; j++)
      g.people.push({ x: hotel.x + i, z: hotel.z + j, state: 'walk' });
  g.endJob();
  assert.ok(dist(g.sol, hotel) > 16);
  const copy = reload(g);
  assert.ok(dist(copy.sol, hotel) < 5);
  assert.equal(dist(copy.vehicle, hotel), 0);
  assert.deepEqual(invariants(copy, collision, true), []);
});
test('I-H02 a bounded frontier resumes and rejects stale routes across a newly closed gate', () => {
  const env = require('../src/environment.js');
  for (const closed of [true, false]) {
    const g = new Game(detour()),
      memory = {},
      start = { x: -23, z: -110 };
    const plan = () => collision.findRoute(start, g.player, env, 0.32, g.cars, 1.8, 3, memory);
    assert.equal(plan().length, 0);
    assert.equal(memory.frontier.slices, 1);
    assert.ok(memory.frontier.visited.size <= 1 + 360 * 8);
    if (closed) {
      const gate = { x: -26, z: -80.44, h: Math.PI / 2, style: 1 };
      assert.ok(collision.clearHull(gate, env.solids) && !placement.occupied(g, gate));
      g.cars.push(gate);
    }
    const path = plan();
    assert.equal(memory.frontier, null);
    assert.equal(path.at(-1) === g.player, !closed);
    let prev = start;
    for (const p of path) {
      for (const v of g.cars) assert.ok(collision.pathHullGap(prev, p, v) >= 0.32 - 1e-7);
      prev = p;
    }
  }
});
test('I-H03 a collision-free looping route is discarded even while the officer is moving', () => {
  const s = detour();
  s.pursuit.officer = { x: -26, z: -79.35, h: 0 };
  const g = new Game(s),
    unit = g.officer;
  const route = Array.from({ length: 10 }, (_, i) => ({ x: -26, z: i % 2 ? -79.35 : -75.95 }));
  route.push({ x: -26, z: -110 });
  unit.nav = { route, replan: 0, complete: true, attempt: 0, retry: 0, blocked: 0 };
  play(g, 0.4);
  assert.equal(unit.nav.route, route);
  play(g, 1.2);
  assert.equal(unit, g.officer);
  assert.notEqual(unit.nav.route, route);
  assert.equal(g.alert.stopped, 0);
  play(g, 8);
  assert.equal(g.busted?.fine, 390);
});
test('I-H03 swept threshold stays exact on rotated approaches for officers and players', () => {
  for (const h of [0, 0.06, -0.71, 1.39, Math.PI])
    for (const radius of [0.32, 0.4])
      for (const epsilon of [-0.0001, 0.0001]) {
        const o = { x: -26, z: -110, h };
        const p = t => ({
          x: o.x + Math.sin(h) * t + Math.cos(h) * (1.02 + radius + epsilon),
          z: o.z - Math.cos(h) * t + Math.sin(h) * (1.02 + radius + epsilon),
        });
        assert.equal(collision.blocksWalk(p(-4), p(4), o, radius), epsilon < 0);
      }
});
test('I-H01 a completed fare and a cancelled replay restore the correct waiting stop', () => {
  const { club, hotel } = require('../src/world.js').stops;
  const s = flight(club.x, club.z, 0.3);
  s.job = { id: 'fare', stage: 1, passengerCar: 0 };
  let g = new Game(s);
  play(g, 5, { descend: true });
  assert.equal(g.vehicle.alt, 0);
  const trip = g.save();
  Object.assign(trip.cars[0], { x: club.x - 6, z: club.z + 1 });
  Object.assign(trip.player, { car: 0, x: club.x - 6, z: club.z + 1 });
  g = new Game(trip);
  assert.ok(g.advance());
  const waiting = { ...g.sol };
  g = reload(g);
  assert.equal(dist(g.sol, waiting), 0);
  assert.equal(dist(g.cars[9], club), 0);
  assert.ok(g.startJob('fare'));
  g.endJob();
  g = reload(g);
  assert.equal(dist(g.sol, hotel), 0);
  assert.equal(dist(g.cars[9], club), 0);
  assert.deepEqual(invariants(g, collision, true), []);
  for (const fareHost of [
    { x: 1e12, z: 0 },
    { x: null, z: 32 },
    { x: NaN, z: 0 },
  ]) {
    const copy = new Game({ ...g.save(), fareHost });
    assert.ok(dist(copy.sol, club) < 5);
    assert.deepEqual(invariants(copy, collision, true), []);
  }
});
for (const action of ['cancel', 'exit', 'restart', 'arrest', 'complete']) {
  test('I-H01 legal hotel landing persists through ' + action, () => {
    const s = flight(action === 'exit' ? 8.4 : 9.55, 31.7, 0.09);
    s.money = 1000;
    s.job = { id: 'fare', stage: 1, passengerCar: 0 };
    let g = new Game(s);
    assert.equal(g.sol.state, 'riding');
    play(g, 5, { descend: true });
    assert.equal(g.vehicle.alt, 0);
    const parked = g.save().cars[9];
    if (action === 'arrest') {
      g.startPursuit(6, g.player);
      play(g, 20);
      assert.equal(g.busted?.fine, 390);
    } else if (action === 'complete') {
      const club = require('../src/world.js').stops.club;
      const trip = g.save();
      Object.assign(trip.cars[0], { x: club.x, z: club.z });
      Object.assign(trip.player, { car: 0, x: club.x, z: club.z });
      g = new Game(trip);
      assert.ok(g.advance() && g.done.includes('fare'));
    } else {
      if (action === 'exit') assert.ok(g.toggleCar());
      g.endJob();
      if (action === 'restart') assert.ok(g.startJob('fare'));
    }
    assert.equal(g.sol.state, 'host');
    assert.ok(hullGap(g.sol, g.cars[9]) >= 0.32);
    const before = g.save();
    for (let j = 0; j < 4; j++) {
      g = reload(g);
      g.validateStart();
      assert.deepEqual(g.save().cars[9], parked);
      assert.equal(g.player.car, before.player.car);
      assert.equal(dist(g.player, before.player), 0);
      assert.deepEqual(invariants(g, collision, true), []);
    }
  });
}
for (const [name, layout] of [
  ['I-H02 alternate alignment', {}],
  ['I-H03 curved corner', curves[2]],
  ['I-H02 long detour', curves[0]],
  ['I-H02 staggered bend', curves[1]],
  [
    'I-H02 long walk around a row, seed 23079',
    {
      z: -165,
      w: 1.5933,
      n: 6,
      theta: 0.1154,
      skew: -0.0614,
      toe: 0.0153,
      bend: -0.2479,
      k: 0.7923,
      stagger: 0.0873,
      asym: 0.0311,
      bias: 0.0227,
      side: 5.4473,
      along: 0.6085,
      parallel: false,
    },
  ],
]) {
  test(name + ' preserves swept clearance and arrest timing', () => {
    const s = detour(layout),
      g = new Game(s),
      progress = {};
    assert.equal(dist(g.officer, s.pursuit.officer), 0);
    assert.equal(g.cars.length, s.cars.length);
    for (const [i, v] of g.cars.entries()) assert.equal(dist(v, s.cars[i]), 0);
    let contact = 0;
    for (let i = 0; i < 22 * 120 && !g.busted; i++) {
      const unit = g.officer,
        from = { ...unit };
      assert.ok(g.alert?.seen);
      g.tick(1 / 120);
      assert.ok(dist(unit, from) <= 6.8 / 120 + 1e-7);
      assert.ok(collision.clearPath(from, unit, 0.32, require('../src/environment.js').solids));
      for (const v of g.cars) assert.ok(collision.pathHullGap(from, unit, v) >= 0.32 - 1e-7);
      if (g.busted) {
        assert.ok(contact >= 95);
        break;
      }
      assert.equal(g.officer, unit, 'responder replaced');
      if (g.alert.stopped > 0) {
        assert.ok(dist(g.player, unit) < 2.8);
        contact++;
      } else contact = 0;
      if (i % 120 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
    }
    assert.equal(g.busted?.fine, 390);
  });
}
for (const [x, z, h, transient] of [
  [-3.516, 16.894, 0.568, 32],
  [200.75, -156.8, 0.3, 40],
  [-16.3, -64, 0.3, 75],
]) {
  test('G-H01 a vacated landing site survives repeated saves at ' + [x, z], () => {
    // Prove the landing actually competes with an unsaved daily spawn.
    const day = new Game(),
      landed = { x, z, h, heli: true, alt: 0 };
    assert.ok(
      day.traffic.some(v => v.id === transient && vehicleGap(landed, v) < 0) ||
        day.people.some(n => n.id === transient && hullGap(n, landed) < 0.32)
    );
    for (const exit of [false, true]) {
      let g = new Game(flight(x, z, h));
      play(g, 5, { descend: true });
      assert.equal(g.vehicle.alt, 0);
      if (exit) assert.ok(g.toggleCar());
      const saved = g.save();
      for (let j = 0; j < 4; j++) {
        g = reload(g);
        g.validateStart();
        assert.deepEqual(g.save().cars[9], saved.cars[9]);
        assert.equal(g.player.car, saved.player.car);
        assert.equal(dist(g.player, saved.player), 0);
        assert.deepEqual(invariants(g, collision, true), []);
        play(g, 0.2);
      }
    }
  });
}
for (const options of [
  {},
  { angle: 0.191, width: 1.632, offset: 0.08, stagger: 0.18, toe: 0.04, z: -143 },
  { angle: -0.115, width: 1.522, toe: 0.02, stagger: 0.18 },
  { bend: 0.15, width: 1.68, stagger: 0.1, toe: 0.025 },
  { bend: -0.12, width: 1.66, toe: -0.04, offset: -0.04, z: -100 },
]) {
  test('G-H02 continuous pursuit through an open passage ' + JSON.stringify(options), () => {
    const { s, path } = passage(options);
    const g = new Game(s),
      progress = {};
    for (let j = 0; j < s.cars.length; j++) assert.equal(dist(g.cars[j], s.cars[j]), 0);
    let next = 1;
    const calls = collision.findRoute;
    let searches = 0,
      highest = 0;
    collision.findRoute = (...a) => {
      if (a[3] === 0.32 && a[6] != null) searches++;
      return calls(...a);
    };
    try {
      for (let i = 0; i < 120 * 20 && !g.busted; i++) {
        searches = 0;
        const previous = { ...g.officer },
          target = path[next];
        g.tick(
          1 / 120,
          target ? { up: true, brake: true } : {},
          target ? Math.atan2(target.x - g.player.x, g.player.z - target.z) : 0
        );
        highest = Math.max(highest, searches);
        if (target && dist(g.player, target) < 0.026) next++;
        if (g.officer) {
          assert.ok(dist(previous, g.officer) <= 6.8 / 120 + 1e-6, 'officer jumped');
          for (const v of g.cars)
            assert.ok(collision.pathHullGap(previous, g.officer, v) >= 0.32 - 1e-6);
        }
        if (i % 60 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
      }
    } finally {
      collision.findRoute = calls;
    }
    assert.equal(next, path.length);
    assert.equal(g.busted?.fine, 390);
    assert.ok(highest <= 1, 'no batch of reassignment searches');
  });
}
test('05H invariant faults reject driver heading, civilian substitution and lost air cover', () => {
  const failures = [];
  for (const [message, inject] of [
    ['player link', g => (g.player.h += 0.3)],
    ['patrol type', g => (g.patrols[2] = g.traffic.find(c => !c.patrol))],
    ['patrol type', g => (g.patrols[2].patrol = 'false')],
    ['patrol type', g => (g.patrols[2].bike = true)],
    ['missing air', g => (g.air = g.patrols[0])],
    ['missing air', g => (g.air = null)],
  ]) {
    const g = new Game();
    g.startPursuit(6, g.player);
    play(g, 0.1);
    assert.deepEqual(invariants(g, collision, true), []);
    inject(g);
    if (!invariants(g, collision, true).some(e => e[0] === message)) failures.push(message);
  }
  assert.deepEqual(failures, []);
});

test('G-L01 walk to a drifting cruiser from either side of the bike without touching bumpers', () => {
  const approach = require('./boarding.cjs'),
    env = require('../src/environment.js');
  for (const z of [33.897946, 34.65, 33.55])
    for (const [x, startZ, block] of [
      [5.45, 26.5],
      [9.65, 26.5],
      [7, 28.57, true],
    ]) {
      const s = new Game().save();
      Object.assign(s.cars[0], { x: 5.55, z: 32 });
      Object.assign(s.cars[5], { x: 7.55, z: 26.5 });
      for (const t of [39.65, z])
        s.cars.push({ x: 9.7, z: t, h: Math.PI, acquired: true, cruiser: true, style: 1 });
      Object.assign(s.player, { x, z: startZ, car: null });
      const g = new Game(s);
      assert.equal(g.cars[11].z, z);
      if (block) {
        const old = approach(11, g, collision, env);
        const bike = {
          id: g.cars.length,
          x: 8.35,
          z: 29,
          h: 0,
          bike: true,
          style: 1,
          acquired: true,
        };
        assert.ok(old && collision.pathHullGap(g.player, old, bike) < 0.4);
        g.cars.push(bike);
        assert.deepEqual(invariants(g, collision, true), []);
        const fresh = approach(11, g, collision, env);
        assert.ok(fresh && collision.pathHullGap(g.player, fresh, bike) >= 0.4);
      }
      if (z === 33.897946)
        assert.ok(
          collision.pathHullGap({ x: 10.82333, z: 24 }, { x: 10.82333, z: 31.8 }, g.cars[11]) < 0.4
        );
      for (let i = 0; i < 12 && g.nearestCar() !== g.cars[11]; i++) {
        const leg = approach(11, g, collision, env);
        const key = { a: 'left', d: 'right', w: 'up', s: 'down' }[leg.key];
        const steps = Math.ceil((dist(g.player, leg) * 120) / 6.2);
        for (let j = 0; j < steps; j++) {
          const start = { ...g.player };
          g.tick(1 / 120, { [key]: true, brake: true }, 0);
          for (const v of g.cars)
            assert.ok(collision.pathHullGap(start, g.player, v) >= 0.4 - 1e-7);
        }
      }
      assert.ok(g.toggleCar());
      assert.equal(g.player.car, 11);
    }
});

for (const [side, size, offset] of [[-1], [1], [1, 100, 0], [-1, 250, -0.02], [1, 500, 0.03]]) {
  test(
    'G-H02 a moving road vehicle reopens a passage without contact or instant arrest ' +
      [side, size ?? 'local'],
    () => {
      const { s, path } = passage(
        size ? { width: 1.65, toe: 0.065, stagger: 0.09, offset } : undefined
      );
      Object.assign(s.player, path.at(-1));
      s.pursuit = { officer: { x: -26, z: -37, h: 0 } };
      const gateId = s.cars.length;
      s.cars.push({ x: -26, z: -43.35, h: (side * Math.PI) / 2, acquired: true, style: 2 });
      if (size)
        require('./navigation.cjs').fleet(size, undefined, s, [
          s.pursuit.officer,
          { x: -26 + 6 * side, z: -43.35 },
        ]);
      const g = new Game(s),
        gate = g.cars[gateId],
        officer = g.officer;
      assert.equal(dist(officer, s.pursuit.officer), 0);
      assert.equal(g.cars.length, s.cars.length);
      for (const [i, v] of s.cars.entries()) assert.equal(dist(v, g.cars[i]), 0);
      assert.deepEqual(invariants(g, collision, true), []);
      const original = collision.findRoute,
        { solids } = require('../src/environment.js');
      let probes = 0,
        retained = 0;
      const grids = new Map(),
        approaches = new Set();
      const openAt = side < 0 && !size ? 1548 : 1068;
      collision.findRoute = (...args) => {
        if (args[3] === 0.32 && args[6] != null) {
          probes++;
          const [start, goal, env] = args;
          if (start !== g.officer) approaches.add([start.x, start.z].join(','));
          // Observe a real reverse-search edge rather than the retry number.
          // A quarter turn describes the same grid, so compare angles modulo pi/2.
          let measured = false;
          args[2] = {
            ...env,
            dist(p, q) {
              if (!measured && q === start && p.i != null && (p.i || p.j)) {
                const step = dist(p, goal) / Math.hypot(p.i, p.j);
                const angle = Math.atan2(p.z - goal.z, p.x - goal.x) - Math.atan2(p.j, p.i);
                const axis = Math.round(
                  1000 * Math.atan2(Math.sin(4 * angle), Math.cos(4 * angle))
                );
                const spacing = step.toFixed(3);
                if (!grids.has(spacing)) grids.set(spacing, new Set());
                grids.get(spacing).add(axis);
                measured = true;
              }
              return env.dist(p, q);
            },
          };
        }
        return original(...args);
      };
      try {
        let contact = 0;
        for (let i = 0; i < openAt + 12 * 120 && !g.busted; i++) {
          probes = 0;
          // Move the blocking car along its heading at 3.2 m/s. Delay the
          // opening long enough for stalled-officer recovery to run.
          if (i >= openAt && Math.abs(gate.x + 26) < 6) gate.x += (side * 3.2) / 120;
          const old = { ...g.officer },
            route = g.officer.nav?.route;
          const due = g.officer.nav?.replan <= 1 / 120;
          g.tick(1 / 120);
          if (i < openAt) assert.equal(g.alert.stopped, 0);
          if (g.busted) assert.ok(contact >= 95);
          else if (g.alert.stopped > 0) {
            assert.ok(g.alert.seen && dist(g.officer, g.player) < 2.8);
            contact++;
          } else contact = 0;
          assert.ok(probes <= 1);
          assert.ok(g.busted || g.officer === officer);
          if (due && officer.nav.complete && route === officer.nav.route) retained++;
          assert.ok(dist(old, officer) <= 6.8 / 120 + 1e-6);
          assert.ok(collision.clearPath(old, officer, 0.32, solids));
          for (const v of [...g.cars, ...g.traffic])
            if (dist(old, v) < 4) assert.ok(collision.pathHullGap(old, officer, v) >= 0.32 - 1e-6);
          if (i % 60 === 0) assert.deepEqual(invariants(g, collision, true), []);
        }
      } finally {
        collision.findRoute = original;
      }
      assert.ok(grids.size > 1, 'resolution never changed');
      assert.ok(
        [...grids.values()].some(axes => axes.size > 1),
        'alignment never changed'
      );
      if (openAt === 1548) assert.ok(approaches.size >= 2, 'repeated the same recovery approach');
      assert.ok(retained > 0);
      assert.equal(g.busted?.fine, 390);
    }
  );
}

const { staggered } = require('./stress-fixtures.cjs');
const navigation = require('./navigation.cjs');
const scene = require('../src/environment.js');

// Test the entire witness polyline, including the outside turn. It comes
// from the fixture, independently of either search or its discretization.
function verifyPassage({ s, path }) {
  assert.equal(navigation.invalid(s), undefined);
  const g = new Game(JSON.parse(JSON.stringify(s)));
  g.validateStart();
  assert.deepEqual(invariants(g, collision, true), []);
  assert.equal(dist(g.officer, s.pursuit.officer), 0);
  assert.equal(dist(g.player, s.player), 0);
  assert.equal(g.cars.length, s.cars.length);
  for (const [i, v] of s.cars.entries()) {
    assert.equal(dist(g.cars[i], v), 0);
    assert.equal(g.cars[i].h, v.h);
  }
  navigation.checkWitness(g, path);
  return g;
}

function verifyCapture(g, limit, beforeStep) {
  const unit = g.officer,
    progress = {},
    find = collision.findRoute;
  let contact = 0,
    calls = 0;
  collision.findRoute = (...args) => {
    if (args[3] === 0.32 && args[6] != null) calls++;
    return find(...args);
  };
  try {
    for (let i = 0; i < limit * 120 && !g.busted; i++) {
      assert.equal(g.officer, unit);
      assert.ok(g.alert.seen);
      beforeStep?.(i);
      const old = { x: unit.x, z: unit.z };
      calls = 0;
      g.tick(1 / 120);
      assert.ok(calls <= 1);
      assert.ok(dist(old, unit) <= 6.8 / 120 + 1e-7);
      assert.ok(collision.clearPath(old, unit, 0.32, scene.solids));
      for (const v of [...g.cars, ...g.traffic])
        if (dist(old, v) < 4) assert.ok(collision.pathHullGap(old, unit, v) >= 0.32 - 1e-7);
      if (g.busted) assert.equal(contact, 95);
      else if (g.alert.stopped) {
        assert.ok(g.alert.seen && dist(g.player, unit) < 2.8);
        contact++;
      } else contact = 0;
      if (i % 60 === 0) assert.deepEqual(invariants(g, collision, true, progress), []);
    }
  } finally {
    collision.findRoute = find;
  }
  assert.equal(g.busted?.fine, 390);
  assert.equal(g.money, 1710);
  const copy = reload(g);
  assert.deepEqual(copy.save().cars, g.save().cars);
  assert.equal(copy.money, 1710);
  assert.equal(copy.busted.fine, 390);
  assert.ok(!copy.alert && !copy.officer);
  assert.deepEqual(invariants(copy, collision, true), []);
}

for (const options of [
  {},
  { side: -1, angle: -0.123, offsets: [0, 0, -0.12, 0, 0.12] },
  { angle: 0.21, shift: 0.07, offsets: [0, -0.11, 0.04, -0.08], width: 1.46 },
  { asym: 0.015, toe: 0.019, shift: 0.06, width: 1.48, offsets: [0, 0.15, -0.08, 0.12] },
  { angle: -0.08, offsets: [0, 0.12, 0.35, 0.57, 0.68, 0.55, 0.29, 0.03], width: 1.46 },
  { angle: 0.07, side: -1, offsets: [0, -0.12, -0.27, -0.44, -0.64, -0.81], width: 1.45 },
]) {
  test('05M G-H02 reachable staggered corridor ' + JSON.stringify(options), () => {
    const fixture = staggered(options);
    const g = verifyPassage(fixture);
    if (!options.offsets) assert.ok(navigation.connected(fixture.s, 0.04, 0.4));
    const cars = g.save().cars;
    verifyCapture(g, 24);
    assert.deepEqual(g.save().cars, cars);
  });
}

test('05M G-H02 player walks into the staggered corridor during a six-star chase', () => {
  const { s, path } = staggered();
  Object.assign(s.player, path.at(-3));
  delete s.pursuit;
  const g = new Game(s);
  for (let i = path.length - 4; i >= 0; i--) {
    const target = path[i];
    for (let j = 0; j < 600 && dist(g.player, target) > 3.5 / 240; j++) {
      const old = { ...g.player };
      g.tick(1 / 120, { up: true }, Math.atan2(target.x - old.x, old.z - target.z));
      for (const v of g.cars) assert.ok(collision.pathHullGap(old, g.player, v) >= 0.4 - 1e-7);
    }
    assert.ok(dist(g.player, target) <= 3.5 / 240);
  }
  verifyCapture(g, 16);
});

test('05M G-H02 a complete detour survives replans and a mid-route Continue', () => {
  const g = verifyPassage(staggered());
  play(g, 0.75);
  const nav = g.officer.nav;
  assert.ok(nav.complete && nav.boundaryPass === 1);
  const route = nav.route;
  play(g, 0.6);
  assert.equal(g.officer.nav.route, route);
  const snapshot = g.save();
  assert.deepEqual(Object.keys(snapshot.pursuit.officer).sort(), ['h', 'x', 'z']);
  const restored = reload(g);
  assert.equal(dist(restored.officer, g.officer), 0);
  assert.deepEqual(restored.save().cars, snapshot.cars);
  assert.equal(restored.alert.stopped, 0);
  assert.equal(restored.money, 2100);
  verifyCapture(restored, 16);
});

for (const side of [-1, 1]) {
  test('05M G-H02 moving gate interrupts a retained approach and reopens ' + side, () => {
    const fixture = staggered({ side });
    fixture.s.cars.push({
      x: -25.88 - 6 * side,
      z: -151.25,
      h: Math.PI / 2,
      acquired: true,
      style: 1,
    });
    const g = verifyPassage(fixture),
      gate = g.cars.at(-1);
    let route;
    verifyCapture(g, 21, i => {
      if (i === 89) {
        assert.ok(g.officer.nav.complete);
        route = g.officer.nav.route;
      }
      // Sweep at 6 m/s, across the only entrance and then back out.
      if (i >= 90 && i < 210) gate.x += side * 0.05;
      if (i >= 1150 && i < 1270) gate.x -= side * 0.05;
      if (i < 1150) assert.equal(g.alert.stopped, 0);
      if (i === 270) {
        assert.notEqual(g.officer.nav.route, route);
        assert.equal(g.officer.nav.complete, false);
        assert.equal(navigation.connected(g.save(), 0.08), false);
      }
    });
  });
}

for (const sealed of [true, false]) {
  test('05M G-H02 no false capture through ' + (sealed ? 'a cap' : 'a narrow throat'), () => {
    const { s } = staggered({ sealed });
    if (!sealed) {
      // 2.66 m between capsule axes leaves 0.62 m for a 0.64 m officer.
      s.cars[15].x = -27.21;
      s.cars[16].x = -24.55;
    }
    assert.equal(navigation.invalid(s), undefined);
    assert.equal(navigation.connected(s, 0.04), false);
    const g = new Game(s),
      officer = g.officer,
      cars = g.save().cars;
    for (let i = 0; i < 18 * 120; i++) {
      const old = { ...officer };
      g.tick(1 / 120);
      assert.equal(g.officer, officer);
      assert.ok(g.alert.seen && !g.busted);
      assert.equal(g.alert.stopped, 0);
      assert.ok(!officer.nav.complete);
      for (const v of g.cars) assert.ok(collision.pathHullGap(old, officer, v) >= 0.32 - 1e-7);
      if (i % 120 === 0) assert.deepEqual(invariants(g, collision, true), []);
    }
    assert.ok(officer.nav.boundaryPass > 1 && officer.nav.retry > 0);
    assert.equal(g.money, 2100);
    assert.deepEqual(reload(g).save().cars, cars);
  });
}

test('05M geometric retries change sides and reject one-way or obstructed edges', () => {
  const start = { x: -26, z: -170 },
    goal = { x: -26, z: -160 };
  const blockers = [{ x: -26, z: -165, h: Math.PI / 2 }];
  const swept = (a, b) =>
    collision.clearPath(a, b, 0.32, scene.solids) &&
    blockers.every(v => collision.pathHullGap(a, b, v) >= 0.32 - 1e-7);
  const plan = (pass, clear = swept) =>
    collision.boundaryRoute(start, goal, 0.32, blockers, clear, pass);
  const first = plan(0),
    second = plan(1);
  assert.ok((first[0].x - goal.x) * (second[0].x - goal.x) < 0);
  // Inject asymmetric permission: all edges toward the goal are refused.
  assert.equal(
    plan(0, (a, b) => b.z !== goal.z && swept(a, b)),
    undefined
  );
  const sign = Math.sign(first[0].x - goal.x);
  blockers.push({ x: goal.x + sign * 3.8, z: blockers[0].z, h: 0 });
  assert.ok(!swept(start, first[0]));
  const fresh = plan(0);
  assert.ok(sign * (fresh[0].x - goal.x) < 0);
  assert.equal(fresh.at(-1), goal);
  for (const [i, p] of fresh.entries()) assert.ok(swept(i ? fresh[i - 1] : start, p));
});

test('05M fault injection saturates the geometry budget without returning partial success', () => {
  const { s } = staggered();
  // Deliberately overlaid hulls and a synthetic edge predicate force the
  // largest vertex set and exhaust its sweep budget with no connection.
  const obstacles = Array.from({ length: 500 }, (_, i) => ({
    x: -26 + i * 0.001,
    z: -165,
    h: i * 0.005,
  }));
  const points = new Set(),
    parents = new Set();
  let checks = 0;
  const route = collision.boundaryRoute(
    s.pursuit.officer,
    s.player,
    0.32,
    obstacles,
    (a, b) => {
      checks++;
      points.add(b);
      parents.add(a);
      return dist(a, s.player) === 0 && b.x < -26;
    },
    1
  );
  assert.equal(route, undefined);
  assert.equal(points.size, 512);
  assert.ok(parents.size <= 161);
  assert.equal(checks, 2048);
});
