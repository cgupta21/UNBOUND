const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Game, dist, rooms, angle, allowed } = require('../src/world.js');
const motion = require('../src/motion.js');
const { skeleton, stride } = require('../src/rendering/player.js');
const collision = require('../src/collision.js');
const invariants = require('./invariants.cjs');
const dt = 1 / 120;
function foot(x = -30, z = 30) {
  const g = new Game();
  Object.assign(g.player, { x, z, car: null });
  return g;
}
function run(g, frames, input = {}) {
  for (let i = 0; i < frames; i++) g.tick(dt, input, 0);
}
const restore = g => new Game(JSON.parse(JSON.stringify(g.save())));

test('ballistic jump has one takeoff, an exact apex and a stable landing at multiple tick rates', () => {
  for (const hz of [30, 60, 120]) {
    const g = foot();
    assert.ok(g.jump());
    let peak = 0,
      elapsed = 0;
    while (g.motion.air && elapsed < 1) {
      assert.equal(g.jump(), false);
      g.tick(1 / hz, {}, 0);
      elapsed += 1 / hz;
      peak = Math.max(peak, g.motion.height);
      assert.ok(g.motion.height >= 0);
    }
    assert.ok(Math.abs(peak - 6.1 ** 2 / 40) < 0.003);
    assert.ok(elapsed >= 0.61 && elapsed <= 0.61 + 1 / hz);
    assert.equal(g.motion.vy, 0);
    assert.equal(g.motion.height, 0);
    assert.ok(g.motion.land > 0);
    run(g, 30);
    assert.ok(g.jump());
  }
});

test('normalized travel, eased sprint and bounded heading changes stop immediately at rest', () => {
  const g = foot(),
    initial = { ...g.player };
  run(g, 120, { right: true, up: true });
  assert.ok(Math.abs(dist(initial, g.player) - 3.5) < 1e-8);
  const h = g.player.h;
  run(g, 1, { left: true, down: true, brake: true });
  assert.ok(Math.abs(angle(h, g.player.h)) <= 18 * dt + 1e-7);
  assert.ok(g.motion.speed > 3.5 && g.motion.speed < 6.2);
  run(g, 30, { left: true, down: true, brake: true });
  assert.equal(g.motion.speed, 6.2);
  const stopped = { ...g.player };
  run(g, 25);
  assert.deepEqual(g.player, stopped);
  assert.equal(g.motion.weight, 0);
});

test('airborne sprint keeps wall, post, vehicle and officer clearance and stops its gait when blocked', () => {
  for (const fixture of ['wall', 'pole', 'vehicle', 'officer']) {
    const g = foot();
    if (fixture === 'wall') Object.assign(g.player, { x: 14, z: 34 });
    if (fixture === 'pole') Object.assign(g.player, { x: -14, z: 6 });
    if (fixture === 'vehicle') Object.assign(g.cars[0], { x: -27, z: 30, h: 0.45 });
    if (fixture === 'officer') g.officer = { x: -28, z: 30, h: 0 };
    const start = { ...g.player };
    assert.ok(g.jump());
    for (let i = 0; i < 110; i++) {
      const old = { ...g.player };
      run(g, 1, { right: true, brake: true });
      assert.ok(allowed(g.player, 0.4));
      if (fixture === 'vehicle')
        assert.ok(collision.pathHullGap(old, g.player, g.cars[0]) >= 0.4 - 1e-7);
      if (g.officer) assert.ok(dist(g.player, g.officer) >= 0.72);
    }
    assert.ok(g.player.x > start.x && g.player.x < start.x + 2, fixture);
    assert.equal(g.motion.weight, 0);
    assert.equal(g.motion.phase, 0);
  }
});

test('takeoff respects umbrella and rotor headroom, including lateral approaches', () => {
  const shade = require('../src/environment.js').props.find(p => p.kind === 'umbrella');
  for (const [x, z, height] of [
    [shade.x + 1, shade.z, 2.1],
    [-21.5, 49, 2.42],
  ]) {
    const g = foot(x, z);
    assert.ok(g.jump());
    let peak = 0;
    for (let i = 0; i < 110; i++) {
      run(g, 1);
      peak = Math.max(peak, g.motion.height);
      assert.ok(motion.floor(g.player) + g.motion.height + 1.84 <= height + 1e-7);
    }
    assert.ok(peak > 0 && !g.motion.air);
  }
  const g = foot(shade.x + 2.1, shade.z);
  g.jump();
  run(g, 35);
  run(g, 10, { left: true, brake: true });
  assert.ok(dist(g.player, shade) >= 1.91);
  run(g, 100, { left: true });
  assert.ok(dist(g.player, shade) >= 0.47 && dist(g.player, shade) < 0.51);
});

test('jump blocks boarding, doorways and handoffs until grounded and never leaks into a v1 save', () => {
  const g = foot(1.3, 48);
  assert.ok(g.jump());
  run(g, 32);
  assert.equal(g.toggleCar(), false);
  const copy = restore(g);
  assert.equal(copy.player.car, null);
  assert.equal(copy.motion.height, 0);
  assert.equal(g.save().v, 1);
  assert.ok(!('motion' in g.save()));
  run(g, 60);
  assert.ok(g.toggleCar());
  assert.ok(!g.jump());
  assert.ok(g.toggleCar());
  assert.deepEqual(g.motion, motion.create());
  Object.assign(g.player, { x: rooms[0].x, z: rooms[0].z });
  assert.ok(g.jump());
  assert.ok(!g.doorway());
  run(g, 100);
  assert.ok(g.doorway());
  assert.ok(g.jump());
  assert.ok(!g.doorway());
  run(g, 94, { up: true });
  assert.ok(!g.motion.air && g.inside);
  const job = foot(-38, 44);
  job.startJob('buoy');
  job.jump();
  job.interact();
  assert.equal(job.job.stage, 0);
  run(job, 100);
  job.interact();
  assert.equal(job.job.stage, 1);
});

test('jump into the sea, tread, swim, restore, and walk back out on the beach', () => {
  const g = foot(-41, 30);
  g.jump();
  run(g, 40, { left: true, brake: true });
  assert.ok(g.motion.air && !g.swimming);
  run(g, 60, { left: true });
  assert.ok(g.swimming);
  assert.ok(!g.jump());
  const x = g.player.x;
  run(g, 40);
  assert.equal(g.player.x, x);
  const saved = g.save(),
    copy = restore(g);
  assert.ok(allowed(saved.player, 0.4));
  assert.ok(copy.swimming && copy.player.x === x);
  copy.validateStart();
  assert.equal(copy.player.x, x);
  assert.deepEqual(invariants(copy, collision, true), []);
  for (const coastX of [null, NaN, -999, Infinity, 0, '-102'])
    assert.ok(!new Game({ ...saved, coastX }).swimming);
  run(copy, 200, { right: true, brake: true });
  assert.ok(!copy.swimming && copy.player.x > -40.6);
  assert.equal(copy.motion.swim, 0);
  assert.ok(copy.jump());
});

test('swimming respects the buoy, pier posts and moored hulls, with safe boarding and exit', () => {
  for (const [x, z, stop] of [
    [-89, -65, -90],
    [-41, 43, -41.49],
    [-43, 44, -43.48],
  ]) {
    const g = foot(x, z);
    run(g, 105, { left: true, brake: true });
    assert.ok(g.player.x >= stop - 1e-6 && g.player.x < stop + 0.07, String(g.player.x));
  }
  const g = foot(-62, 11);
  const boat = g.cars[7];
  Object.assign(boat, { x: -65, z: 11 });
  assert.ok(g.swimming && g.toggleCar());
  assert.ok(!g.swimming && !g.jump());
  boat.speed = 5;
  assert.ok(!g.toggleCar());
  boat.speed = 0;
  assert.ok(g.toggleCar() && g.swimming);
  assert.ok(collision.hullGap(g.player, boat) >= 0.4);
  assert.ok(g.toggleCar());
  assert.equal(g.vehicle, boat);
  assert.equal(g.motion.swim, 0);
  const s = g.save();
  Object.assign(s.player, { x: -40.6, car: null });
  s.coastX = boat.x;
  assert.equal(new Game(s).player.x, -40.6);
});

test('jumping cannot reset a legitimate arrest and release clears airborne state', () => {
  const g = foot();
  g.startPursuit(1, g.player);
  Object.assign(g.officer, { x: -29, z: 30 });
  run(g, 65);
  assert.ok(g.alert.stopped > 0.5 && g.jump());
  run(g, 30);
  assert.ok(g.motion.air && !g.busted);
  run(g, 2);
  assert.ok(g.busted && !g.alert && !g.jump());
  assert.deepEqual(g.motion, motion.create());
  assert.ok(allowed(g.player, 0.4));
  g.busted = null;
  assert.ok(g.jump());
});

test('marine pursuit restores without hull penetration or immediate arrest of a swimmer', () => {
  let g = foot(-74, 20);
  g.startPursuit(2, g.player);
  run(g, 12);
  assert.equal(g.marine.length, 1);
  g = restore(g);
  assert.ok(g.swimming && g.marine.length === 1);
  for (let i = 0; i < 1200 && !g.busted; i++) {
    run(g, 1);
    if (i < 94) assert.ok(!g.busted);
    for (const m of g.marine) assert.ok(collision.hullGap(g.player, m) >= 0.4 - 1e-7);
  }
  assert.ok(g.busted && !g.swimming);
  assert.ok(allowed(g.player, 0.4));
  assert.equal(g.motion.swim, 0);
});

test('planted feet stay fixed relative to the street and joint transforms remain finite', () => {
  const pose = skeleton(),
    m = motion.create();
  for (const run of [0, 1]) {
    m.run = run;
    m.weight = 1;
    const length = 1.62 + 0.86 * run;
    for (let i = 0; i < 240; i++) {
      m.phase = i / 240;
      const f = {};
      stride(m.phase, run, f);
      const bones = pose(m, i / 120);
      assert.ok(bones.every(Number.isFinite));
      if (m.phase * length < 0.62) {
        const z = bones[17] * 0.13 + bones[16] * 0.015 + bones[19];
        assert.ok(Math.abs(z - m.phase * length + 0.31) < 1e-6);
        assert.equal(f.lift, 0);
        assert.ok(Math.abs(bones[16] * 0.035 - bones[17] * 0.015 + bones[18]) < 1e-6);
      }
    }
  }
});
