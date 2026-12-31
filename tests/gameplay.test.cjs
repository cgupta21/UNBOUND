const { test } = require('node:test');
const assert = require('node:assert/strict');
const PC = require('../src/world.js');
const env = require('../src/environment.js');
const { hullGap } = require('../src/collision.js');
const { createCamera } = require('../src/rendering/camera.js');

function at(id, x, z, h = 0) {
  const g = new PC.Game();
  Object.assign(g.player, { car: id, x, z, h });
  if (g.vehicle) Object.assign(g.vehicle, { x, z, h });
  return g;
}
function play(g, seconds, input = {}) {
  for (let i = 0; i < Math.round(120 * seconds); i++) g.tick(1 / 120, input, 0);
}
function reload(g) {
  return new PC.Game(JSON.parse(JSON.stringify(g.save())));
}

test('street handoffs respect range and pay once per completion across reload, replay and cancellation', () => {
  let g = at(null, 80.2, 26);
  for (let completed = 1; completed <= 2; completed++) {
    assert.ok(g.startJob('vinyl'));
    assert.ok(g.entrance());
    assert.ok(g.atStreetObjective());
    g.interact();
    g = reload(g);
    assert.equal(g.job.stage, 1);
    const beach = PC.stops.beach;
    Object.assign(g.player, { x: beach.x + 3.6, z: beach.z });
    assert.ok(!g.atStreetObjective());
    assert.ok(!g.advance());
    g.player.x = beach.x + 3.5;
    assert.ok(g.atStreetObjective());
    assert.ok(g.advance());
    assert.ok(!g.advance());
    assert.equal(g.money, completed * 260);
    assert.deepEqual(g.done, ['vinyl']);
    Object.assign(g.player, { x: 80.2, z: 26 });
  }
  assert.ok(g.startJob('vinyl'));
  g.interact();
  g.endJob();
  g = reload(g);
  assert.equal(g.money, 520);
  assert.equal(g.job, null);
  assert.deepEqual(g.done, ['vinyl']);
});

test('diagonal sprint is normalized and walking stops at bumpers, not vehicle centers', () => {
  const g = at(null, -27, 20);
  const p = { ...g.player };
  play(g, 1, { up: true, right: true, brake: true });
  assert.ok(Math.abs(PC.dist(p, g.player) - 6.2) < 1e-6);
  for (const [id, x] of [
    [0, 3.25],
    [5, 6.5],
  ]) {
    const walk = at(null, x, 43);
    play(walk, 2, { down: true });
    const gap = hullGap(walk.player, walk.cars[id]);
    assert.ok(gap >= 0.4 && gap < 0.44);
    play(walk, 0.3, { up: true });
    assert.ok(hullGap(walk.player, walk.cars[id]) > 1.4);
  }
});

test('braking overrides sustained throttle for every vehicle and permits acceleration on release', () => {
  for (const id of [0, 5, 7, 9]) {
    const g = at(id, id === 7 ? -85 : 139.25, 40);
    if (g.vehicle.heli) g.vehicle.alt = 15;
    g.vehicle.speed = 10;
    play(g, 2, { up: true, brake: true });
    assert.ok(Math.abs(g.vehicle.speed) < 0.05);
    play(g, 0.5, { up: true });
    assert.ok(g.vehicle.speed > 2);
  }
});

test('a close pass beside Sol is clear for cars and motorcycles, a direct hit still alerts police', () => {
  for (const id of [0, 5]) {
    const pass = at(id, 7.5, 36);
    play(pass, 1.25, { up: true });
    assert.ok(pass.player.z < pass.sol.z && !pass.alert);
    const hit = at(id, 9.5, 36);
    play(hit, 1.25, { up: true });
    assert.equal(hit.alert?.level, 2);
    assert.equal(hit.vehicle.speed, 0);
  }
});

test('world limits stop boats and aircraft, and boats can reverse away from moored hulls', () => {
  for (const id of [7, 9]) {
    const g = at(id, -110, id === 7 ? -211 : -215);
    if (g.vehicle.heli) g.vehicle.alt = 14;
    play(g, 1, { up: true });
    assert.equal(g.vehicle.speed, 0);
    const z = g.player.z;
    play(g, 1, { down: true });
    assert.ok(g.player.z > z + 2);
  }
  for (const z of [-145, 64]) {
    const g = at(7, -45, z + 9);
    play(g, 2, { up: true });
    assert.ok(g.player.z > z + 4);
    assert.equal(g.vehicle.speed, 0);
    const stop = g.player.z;
    play(g, 1, { down: true });
    assert.ok(g.player.z > stop + 2);
  }
  const beside = at(7, -49, -144);
  play(beside, 1.5, { up: true });
  assert.ok(beside.player.z < -149);
});

test('a blocked door cannot teleport the player across a solid or stop a moving car', () => {
  const g = at(0, 10.7, 18);
  // Palm at (13,18) obstructs the right side. Parked cars block the left.
  Object.assign(g.cars[1], { x: 8.6, z: 18 });
  Object.assign(g.cars[2], { x: 6.5, z: 18 });
  g.vehicle.speed = 3;
  assert.equal(g.toggleCar(), false);
  assert.equal(g.vehicle.speed, 3);
  assert.equal(g.player.car, 0);
  Object.assign(g.cars[1], { x: 4, z: 80 });
  assert.ok(g.toggleCar());
  assert.ok(g.player.x < 10.7 && PC.allowed(g.player, 0.4));
});

test('curbside stock vehicles survive reload and ambient traffic does not spawn inside saves', () => {
  for (const id of [0, 5]) {
    const g = at(id, 14.3, 26);
    play(g, 0.1);
    const copy = reload(g);
    assert.equal(PC.dist(copy.vehicle, g.vehicle), 0);
    assert.equal(copy.player.car, id);
  }
  const npc = new PC.Game().traffic[0];
  for (const id of [0, null]) {
    const copy = reload(at(id, npc.x, npc.z));
    assert.ok(copy.traffic.every(c => PC.dist(c, copy.player) > 4.6));
    const start = { ...copy.player };
    play(copy, 0.1);
    assert.equal(PC.dist(copy.player, start), 0);
  }
});

test('interior recovery repairs a counter spawn and preserves the correct exterior doorway', () => {
  const g = at(null, -38, 48);
  g.inside = { id: 'lobby', x: 5, z: 0, h: 1.3 };
  const copy = reload(g);
  assert.ok(copy.atExit());
  assert.equal(copy.inside.h, 1.3);
  assert.ok(copy.doorway());
  assert.equal(PC.dist(copy.player, PC.rooms[0]), 0);
  assert.ok(copy.doorway());
  play(copy, 2, { up: true });
  const step = copy.inside.walk;
  play(copy, 1, { up: true });
  assert.equal(copy.inside.walk, step);
});

test('legacy unoccupied flying helicopters are recovered and malformed craft never become road cars', () => {
  const g = at(null, -24, 49);
  const heli = g.cars.find(c => c.heli);
  heli.alt = 12;
  assert.equal(g.nearestCar(), undefined);
  heli.x = -110;
  const s = g.save();
  s.cars.push(
    { ...s.cars[0], acquired: true, heli: true, alt: null },
    { ...s.cars[0], acquired: true, policeBoat: true }
  );
  const copy = new PC.Game(s);
  assert.equal(copy.cars.length, g.cars.length);
  assert.ok(copy.toggleCar());
  assert.ok(copy.vehicle.heli && copy.vehicle.alt === 0);
});

test('camera keeps the subject framed outside the hotel wall on foot, in a car and in flight', () => {
  for (const [id, x] of [
    [null, 15],
    [0, 14.3],
    [9, 13],
  ]) {
    const g = at(id, x, 32, -Math.PI / 2);
    const cam = createCamera({
      canvas: { clientWidth: 800, clientHeight: 500 },
      buildings: PC.buildings,
      angle: PC.angle,
    });
    for (let frame = 0; frame < 30; frame++) {
      const { eye } = cam.update(g, 'play', 1 / 60, g.player.h);
      assert.ok(eye[0] < 15.5);
      const point = cam.project(x, 1.1, 32);
      assert.ok(point && point.x > 0 && point.x < 800 && point.y > 0 && point.y < 500);
    }
    if (id === 9) {
      g.vehicle.alt = 75;
      cam.reset();
      const { eye } = cam.update(g, 'play', 1 / 60, g.player.h);
      assert.ok(eye[0] > 24);
    }
  }
});

test('pedestrians clear lamp posts and stopped turning traffic without freezing or clipping', () => {
  const g = new PC.Game();
  const last = g.people.map(p => ({ ...p, time: 0 }));
  for (let i = 0; i < 30 * 180; i++) {
    g.tick(1 / 30);
    if (i % 6) continue;
    for (const n of g.people) {
      if (n.state === 'host') continue;
      assert.ok(PC.allowed(n, 0.32), 'pedestrian in solid ' + n.id);
      if (PC.dist(last[n.id], n) > 1) last[n.id] = { x: n.x, z: n.z, time: g.time };
      assert.ok(g.time - last[n.id].time < 20, 'blocked pedestrian ' + n.id);
      if (n.state === 'cross')
        for (const c of g.traffic) {
          if (PC.dist(c, n) < 3) assert.ok(hullGap(n, c) >= 0.32, 'crossing contact ' + n.id);
        }
    }
  }
});

test('a waiting opposite approach gets the next available turn despite traffic array order', () => {
  const g = new PC.Game();
  const b = env.roadNode(4, 2);
  const approach = (index, wait) => {
    const a = env.roadNode(index, 2),
      l = env.lane(a, b);
    return {
      ...g.traffic[0],
      a,
      b,
      x: b.x + l.rx - l.dx * 13,
      z: b.z + l.rz,
      h: l.h,
      speed: 2,
      wait,
    };
  };
  const recent = approach(3, 0),
    waiting = approach(5, 12);
  g.traffic = [recent, waiting];
  g.time = 10 - (b.i * 3 + (b.z / 68) * 2);
  g.streetTick(1 / 120);
  assert.equal(waiting.state, 'turn');
  assert.equal(recent.state, 'road');
});

test('high flight does not cause sidewalk evasions or block turning traffic below', () => {
  const g = at(9, 110, 0);
  g.vehicle.alt = 20;
  g.vehicle.speed = 15;
  const n = { ...g.people[0], x: 110, z: -2, h: 0, target: { x: 110, z: -20 }, wait: 0 };
  g.pedTick(n, 0.1);
  assert.equal(n.x, 110);
  assert.ok(n.z < -2);
  const car = Object.assign(g.traffic[0], {
    state: 'turn',
    t: 0,
    start: { x: 106, z: 0 },
    control: { x: 110, z: 0 },
    end: { x: 114, z: 0 },
    length: 8,
    speed: 5,
    x: 106,
    z: 0,
  });
  g.trafficTick(car, 0.1);
  assert.ok(car.x > 106 && !car.yielding);
});

test('M-01 reload preserves the remaining impact cooldown, including its expiry', () => {
  const g = at(0, 9.5, 35.5);
  play(g, 0.65, { up: true });
  assert.equal(g.alert.level, 2);
  const copy = reload(g);
  play(copy, 0.25, { up: true });
  assert.equal(copy.alert.level, 2);
  const remaining = 4 - (g.time - g.lastImpact) - 0.25;
  copy.time += remaining - 0.01;
  copy.reportCrash(true);
  assert.equal(copy.alert.level, 2);
  copy.time += 0.02;
  copy.reportCrash(true);
  assert.equal(copy.alert.level, 3);
});
test('M-03 arrest recovers a low helicopter on clear ground before saving', () => {
  const g = at(9, -28, 20);
  const heli = g.vehicle;
  heli.alt = 2;
  Object.assign(g.cars[0], { x: -24, z: 49 });
  g.reportCrash();
  play(g, 12);
  assert.ok(g.busted);
  assert.equal(heli.alt, 0);
  assert.ok(PC.allowed(heli, 1.5));
  assert.ok(g.cars.every(c => c === heli || PC.dist(c, heli) > 3.4));
  assert.equal(PC.dist(reload(g).cars[9], heli), 0);
});
test('M-04 landing checks the full kiosk footprint and recovers an embedded save', () => {
  const g = at(9, -22.35, -88);
  g.vehicle.alt = 10;
  play(g, 3, { descend: true });
  assert.ok(g.vehicle.alt >= 4);
  g.vehicle.alt = 0;
  const copy = reload(g);
  assert.ok(PC.allowed(copy.vehicle, 1.5));
  assert.ok(copy.toggleCar());
});
test('M-05 marine units detour past moored hulls and still board a stationary player', () => {
  const g = at(7, -70, 12);
  const moored = Object.assign(g.cars[8], { x: -79, z: 28, h: 0 });
  g.reportCrash(true);
  for (let i = 0; i < 1500 && !g.busted; i++) {
    g.tick(1 / 120);
    for (const boat of g.marine)
      for (const offset of [-1.1, 0, 1.7]) {
        const point = {
          x: boat.x + Math.sin(boat.h) * offset,
          z: boat.z - Math.cos(boat.h) * offset,
        };
        assert.ok(hullGap(point, moored) >= 1.12 - 1e-6);
      }
  }
  assert.ok(g.busted);
});
test('M-06 straight traffic yields to a perpendicular bumper and resumes after clearance', () => {
  const g = at(null, -9, 33);
  const parked = Object.assign(g.cars[0], { x: -6, z: 33, h: Math.PI / 2 });
  const npc = g.traffic[2];
  for (let i = 0; i < 600; i++) {
    g.tick(1 / 120);
    assert.ok(hullGap({ x: npc.x, z: npc.z + 1.3 }, parked) >= 1.02 - 1e-6);
  }
  assert.ok(npc.z < 33 && npc.speed < 0.5);
  parked.x = -12;
  play(g, 3);
  assert.ok(npc.z > 37);
});
test('M-07 exits cannot cross a neighboring hull to reach a clear endpoint', () => {
  const g = at(0, -26, 43);
  Object.assign(g.cars[1], { x: -28.2, z: 43, h: 0 });
  Object.assign(g.cars[2], { x: -23.8, z: 43, h: 0 });
  assert.equal(g.toggleCar(), false);
  g.cars[2].z = 53;
  assert.ok(g.toggleCar());
  assert.ok(g.player.x > -26);
});
test('M-08 invalid fare assignments restart pickup without payout or losing completion history', () => {
  for (const passengerCar of [7, 9, 900, null]) {
    const s = at(0, 3.25, 38).save();
    s.money = 90;
    s.done = ['fare'];
    s.job = { id: 'fare', stage: 1, passengerCar };
    const g = new PC.Game(s);
    assert.equal(g.job.stage, 0);
    assert.equal(g.sol.state, 'host');
    assert.equal(PC.dist(g.sol, PC.stops.hotel), 0);
    assert.equal(g.money, 90);
    assert.deepEqual(g.done, ['fare']);
    assert.ok(g.advance());
    assert.equal(reload(g).job.passengerCar, 0);
  }
});

test('endurance gates reject temporary population spikes and sustained heap growth', () => {
  const { checkSample, checkGrowth } = require('./endurance-limits.cjs');
  const counts = { people: 80, traffic: 24, cars: 10, patrols: 1, marine: 0 };
  const sample = { counts, peaks: counts, heapMiB: 8, rssMiB: null, nodes: 400, listeners: 90 };
  checkSample(sample);
  assert.throws(() => checkSample({ ...sample, peaks: { ...counts, people: 81 } }));
  const stable = Array.from({ length: 15 }, (_, i) => ({ ...sample, heapMiB: i % 2 ? 28 : 6 }));
  checkGrowth(stable);
  assert.throws(
    () => checkGrowth(stable.map((s, i) => ({ ...s, heapMiB: 6 + i * 3 }))),
    /sustained growth/
  );
});

test('M-06 traffic cannot coast through a bumper that just entered its stopping distance', () => {
  const g = at(null, -9, 33),
    npc = g.traffic[2];
  Object.assign(npc, { z: 29.9, speed: 6 });
  const parked = Object.assign(g.cars[0], { x: -6, z: 33, h: Math.PI / 2 });
  for (let i = 0; i < 80; i++) {
    g.tick(1 / 120);
    assert.ok(hullGap({ x: npc.x, z: npc.z + 1.3 }, parked) >= 1.02 - 1e-6);
  }
  assert.equal(npc.speed, 0);
  parked.x = -12;
  play(g, 2);
  assert.ok(npc.z > 33);
});
test('M-07 disembarking never crosses another boat to reach the shore', () => {
  const g = at(7, -47, 40);
  Object.assign(g.cars[8], { x: -44, z: 40, h: 0 });
  assert.equal(g.toggleCar(), false);
  assert.equal(g.vehicle.id, 7);
  g.cars[8].z = 50;
  assert.ok(g.toggleCar());
  assert.equal(g.player.x, -39);
});

const { packed } = require('./stress-fixtures.cjs');
test('three eight-vehicle queues stop and restart among concentrated persistent fleets', () => {
  const { vehicleGap } = require('../src/collision.js');
  const lanes = [-64.75, 3.25, 71.25];
  for (const size of [100, 250, 500]) {
    const g = new PC.Game(packed(size, false, lanes));
    for (const [i, c] of g.traffic.entries()) {
      const row = Math.floor(i / 8);
      Object.assign(c, {
        x: 9 + (i % 8) * 5,
        z: lanes[row],
        h: Math.PI / 2,
        speed: 3,
        a: env.roadNode(0, row + 2),
        b: env.roadNode(1, row + 2),
      });
    }
    for (let i = 0; i < 480; i++) {
      g.tick(1 / 120);
      for (const [j, c] of g.traffic.entries()) {
        const ahead = j % 8 === 7 ? g.cars[Math.floor(j / 8)] : g.traffic[j + 1];
        assert.ok(vehicleGap(c, ahead) >= -1e-6);
      }
    }
    const fronts = [7, 15, 23].map(i => g.traffic[i]);
    assert.ok(fronts.every(c => c.speed < 0.1 && c.x > 45 && c.x < 47));
    for (let i = 0; i < 3; i++) g.cars[i].x = 60;
    play(g, 1.4);
    assert.ok(fronts.every(c => c.x > 48 && c.speed > 1));
    assert.equal(g.cars.length, size);
  }
});
test('saturated dispatch points still produce six separated patrols and a finite officer', () => {
  const s = packed(500, true);
  s.alert = 6;
  const g = new PC.Game(s);
  g.tick(1 / 120);
  assert.ok(Number.isFinite(g.officer.x) && Number.isFinite(g.officer.z));
  assert.ok(PC.allowed(g.officer, 0.32));
  assert.equal(g.patrols.length, 6);
  for (const u of [...g.patrols, g.officer]) {
    assert.ok(!g.cars.some(v => hullGap(u, v) < (u === g.officer ? 0.32 : 2.32)));
  }
  assert.ok(g.patrols.some(c => c.state === 'blocking'));
  const copy = reload(g);
  assert.equal(copy.patrols.length, 6);
  assert.ok(PC.dist(copy.officer, g.officer) < 0.01);
});
test('traffic redeploys outside occupied lanes on restore and takeover', () => {
  const g = new PC.Game(packed(500, true));
  const overlaps = () => g.traffic.some(c => g.cars.some(v => hullGap(c, v) < 2.32));
  assert.ok(!overlaps());
  const driver = g.traffic[1];
  const owned = g.takeTraffic(driver);
  assert.ok(PC.dist(owned, driver) >= 4.65);
  assert.ok(!overlaps());
  assert.equal(g.traffic.length, 24);
});

test('headlights match stable sorted reference with one distance per eligible vehicle', () => {
  const { buildHeadlights } = require('../src/rendering/lighting.js');
  const g = new PC.Game(packed(500));
  const p = { x: 0, z: 0 };
  for (const cars of [[], g.cars.slice(0, 2), g.cars]) {
    const traffic = cars.length < 3 ? [] : g.traffic;
    const road = [...traffic, ...cars].filter(c => !c.boat && !c.heli);
    let queries = 0;
    const actual = buildHeadlights(traffic, cars, p, cars[0], (...args) => {
      queries++;
      return PC.dist(...args);
    });
    assert.equal(queries, road.length);
    const sorted = road.sort((a, b) => PC.dist(a, p) - PC.dist(b, p));
    for (let i = 0; i < 4; i++) {
      const c = sorted[i];
      assert.deepEqual(actual.roadCars.slice(i * 4, i * 4 + 4), [
        c?.x ?? 3000,
        c?.z ?? 3000,
        Math.sin(c?.h || 0),
        -Math.cos(c?.h || 0),
      ]);
      assert.equal(
        actual.lamps[i],
        c && !c.lightsOff && (c === cars[0] || c.a || c.cruiser) ? 1 : 0
      );
    }
  }
});

test('dispatch reaches a stopped car via the clear hotel sidewalk when the nearest corners are occupied', () => {
  for (const size of [100, 250, 500]) {
    const s = packed(size);
    s.alert = 6;
    s.job = { id: 'fare', stage: 0 };
    const g = new PC.Game(s);
    assert.ok(g.doorway());
    play(g, 0.5);
    assert.ok(g.doorway());
    play(g, 1.45, { left: true });
    assert.ok(g.toggleCar() && g.advance());
    for (let i = 0; i < 2400 && !g.busted; i++) g.tick(1 / 120, { up: true }, 0);
    assert.ok(g.busted, 'stalled at ' + size);
    assert.equal(g.busted.fine, 390);
    assert.ok(!g.job && !g.alert);
  }
});
