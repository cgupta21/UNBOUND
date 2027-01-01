const assert = require('node:assert/strict');
const { test } = require('node:test');
const PC = require('../src/world.js');
const { vehicleGap, hullGap } = require('../src/collision.js');
const game = () => new PC.Game();
function run(g, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds * 30); i++) g.tick(1 / 30, input, 0);
}
function place(g, point) {
  const location = { x: point.x, z: point.z };
  Object.assign(g.player, location);
  if (g.vehicle) Object.assign(g.vehicle, location, { speed: 0 });
}
test('ten-minute soak keeps intersections clear and all drivers circulating', () => {
  const g = game(),
    previous = g.traffic.map(c => ({ ...c })),
    idle = g.traffic.map(() => 0);
  for (let frame = 0; frame < 18000; frame++) {
    g.tick(1 / 30);
    if (frame % 10) continue;
    g.traffic.forEach((c, i) => {
      if (PC.dist(previous[i], c) < 0.35) idle[i] += 1 / 3;
      else {
        idle[i] = 0;
        previous[i] = { x: c.x, z: c.z };
      }
      assert.ok(idle[i] < 35, 'Intersection stalled driver ' + i);
      for (let j = 0; j < i; j++) assert.ok(PC.dist(g.traffic[j], c) > 4, 'Overlapping traffic');
    });
  }
});
test('a traffic collision alerts patrol and a stopped driver is busted', () => {
  const g = game(),
    other = g.traffic[0];
  g.money = 180;
  place(g, { x: other.x, z: other.z + 3.45 });
  g.vehicle.h = 0;
  g.vehicle.speed = 14;
  g.tick(1 / 30);
  assert.equal(g.alert?.level, 1);
  const resumed = new PC.Game(g.save());
  assert.equal(resumed.alert.level, 1);
  place(g, { x: g.patrol.x + 5, z: g.patrol.z });
  for (let i = 0; i < 65; i++) g.patrolTick(1 / 30);
  assert.equal(g.alert, null);
  assert.equal(g.money, 115);
  assert.equal(g.busted.fine, 65);
});
test('Sol stays with her pickup car, then remains at the club', () => {
  const g = game();
  g.startJob('fare');
  place(g, g.objective());
  g.interact();
  g.toggleCar();
  place(g, g.cars[1]);
  g.toggleCar();
  place(g, PC.stops.club);
  assert.ok(!g.advance());
  const restored = new PC.Game(g.save());
  assert.equal(restored.job.passengerCar, 0);
  g.toggleCar();
  place(g, g.cars[0]);
  g.toggleCar();
  place(g, PC.stops.club);
  assert.ok(g.advance());
  assert.equal(new PC.Game(g.save()).sol.z, PC.stops.club.z);
});
test('the paint shop charges once for the selected car and saves its new finish', () => {
  const g = game();
  assert.ok(!g.respray(PC.carColors[1]));
  place(g, PC.garage);
  assert.ok(!g.respray(PC.carColors[1]));
  g.money = 180;
  assert.ok(g.respray(PC.carColors[1]));
  assert.ok(!g.respray(PC.carColors[1]));
  const restored = new PC.Game(g.save());
  assert.equal(restored.vehicle.color, PC.carColors[1]);
  assert.equal(restored.money, 100);
  restored.player.car = restored.cars.find(c => c.heli).id;
  place(restored, PC.garage);
  assert.equal(restored.canRespray(), false);
  assert.equal(restored.respray(PC.carColors[0]), false);
  assert.equal(restored.money, 100);
});
test('acceleration, steering, braking, car exit, walking and re-entry', () => {
  const g = game();
  run(g, 1.3, { up: true });
  assert.ok(g.player.z < 43);
  assert.equal(g.toggleCar(), true);
  assert.equal(g.toggleCar(), true);
  run(g, 0.25, { up: true, right: true });
  assert.ok(g.player.h > 0);
  run(g, 2, { brake: true });
  assert.ok(g.vehicle.speed < 0.2);
  assert.ok(g.toggleCar());
  const start = { ...g.player };
  run(g, 0.4, { left: true });
  assert.ok(PC.dist(start, g.player) > 0.2);
  assert.ok(g.toggleCar());
  assert.equal(g.player.car, 0);
});
test('passenger contract enforces pickup and stop conditions, settles once and survives reload', () => {
  const g = game();
  assert.ok(g.startJob('fare'));
  assert.ok(!g.startJob('vinyl'));
  assert.ok(!g.advance());
  place(g, g.objective());
  g.vehicle.speed = 4;
  assert.ok(!g.advance());
  g.vehicle.speed = 0;
  g.interact();
  assert.equal(g.sol.state, 'riding');
  const resumed = new PC.Game(JSON.parse(JSON.stringify(g.save())));
  assert.equal(resumed.sol.state, 'riding');
  place(resumed, resumed.objective());
  resumed.interact();
  resumed.interact();
  assert.equal(resumed.money, 180);
  assert.deepEqual(resumed.done, ['fare']);
  assert.equal(resumed.sol.state, 'host');
});
test('both courier stops require on-foot handoffs', () => {
  const g = game();
  g.startJob('vinyl');
  place(g, g.objective());
  assert.ok(!g.advance());
  assert.ok(g.toggleCar());
  place(g, g.objective());
  g.interact();
  assert.equal(g.job.stage, 1);
  place(g, g.objective());
  g.interact();
  assert.equal(g.money, 260);
  assert.equal(g.job, null);
});
test('rally checkpoints require the correct order, time out, and pay on completion', () => {
  const g = game();
  g.startJob('rally');
  place(g, g.objective());
  g.advance();
  assert.equal(g.job.remaining, 90);
  place(g, PC.stops.lookout);
  run(g, 0.1);
  assert.equal(g.job.stage, 1);
  g.job.remaining = 0.01;
  run(g, 0.1);
  assert.equal(g.job, null);
  g.startJob('rally');
  place(g, g.objective());
  g.advance();
  for (let i = 0; i < 4; i++) {
    place(g, g.objective());
    run(g, 0.1);
  }
  assert.equal(g.money, 420);
  assert.deepEqual(g.done, ['rally']);
});
test('every film roll is reachable, collectible once, and saved', () => {
  const g = game();
  g.toggleCar();
  for (const f of PC.film) {
    assert.ok(PC.allowed(f, 0.4), 'unreachable roll ' + JSON.stringify(f));
    place(g, f);
    g.interact();
    g.interact();
  }
  assert.equal(g.money, 250);
  assert.equal(new PC.Game(g.save()).found.length, 5);
});
test('the entire NPC population navigates, crosses, and stays within the playable city', () => {
  const g = game(),
    start = g.people.map(p => ({ ...p })),
    walked = new Set(),
    crossed = new Set(),
    turned = new Set(),
    trafficStarts = g.traffic.map(c => ({ ...c }));
  for (let frame = 0; frame < 5400; frame++) {
    g.tick(1 / 30);
    if (frame % 15) continue;
    for (const p of g.people) {
      assert.ok(
        Number.isFinite(p.x) &&
          Number.isFinite(p.z) &&
          p.x >= -41 &&
          p.x <= 420 &&
          p.z >= -216 &&
          p.z <= 148
      );
      assert.ok(
        !PC.buildings.some(b => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2),
        'pedestrian entered building'
      );
      if (PC.dist(start[p.id], p) > 2) walked.add(p.id);
      if (p.state === 'cross') crossed.add(p.id);
    }
    for (let i = 0; i < g.traffic.length; i++) {
      const c = g.traffic[i];
      assert.ok(Number.isFinite(c.h) && c.x >= -9 && c.x <= 417 && c.z >= -213 && c.z <= 145);
      if (c.a.i !== trafficStarts[i].a.i || c.a.j !== trafficStarts[i].a.j) turned.add(i);
    }
  }
  assert.equal(walked.size, 76);
  assert.ok(crossed.size > 15);
  assert.equal(turned.size, g.traffic.length);
  assert.equal(g.sol.state, 'host');
});
test('traffic stops at its red light and resumes on green', () => {
  const g = game(),
    c = g.traffic[0];
  g.traffic = [c];
  g.people = [];
  c.z = c.b.z - 13;
  c.speed = 0;
  g.time = 10 - (c.b.z / 68) * 2;
  for (let n = 0; n < 20; n++) g.trafficTick(c, 1 / 30);
  assert.equal(c.state, 'road');
  assert.equal(c.speed, 0);
  g.time = 3 - (c.b.z / 68) * 2;
  for (let n = 0; n < 300; n++) g.trafficTick(c, 1 / 30);
  assert.notEqual(c.a.z, -204);
});
test('pedestrian conversation, world boundaries, and guarded save recovery', () => {
  const g = game();
  g.toggleCar();
  place(g, g.sol);
  g.interact();
  assert.equal(g.notice.title, 'Sol');
  place(g, { x: -40, z: 40 });
  run(g, 5, { left: true });
  assert.ok(g.swimming && g.player.x < -42.5 && g.player.x >= -130);
  place(g, { x: -129, z: 40 });
  run(g, 1, { left: true });
  assert.ok(g.player.x >= -130 && g.player.x < -129.9);
  const malformed = new PC.Game({
    v: 1,
    player: { x: Infinity, z: NaN },
    cars: [{}],
    job: { id: 'invalid' },
    found: [-1, 100],
  });
  assert.equal(malformed.job, null);
  assert.equal(malformed.found.length, 0);
  assert.equal(malformed.player.x, 3.25);
});

test('motorcycle mounts, drives, stops on dismount and restores', () => {
  const g = game();
  g.toggleCar();
  place(g, g.cars[5]);
  assert.ok(g.toggleCar());
  assert.equal(g.vehicle.bike, true);
  run(g, 1, { up: true });
  assert.ok(g.vehicle.speed > 1);
  assert.ok(g.toggleCar());
  assert.equal(g.vehicle, null);
  assert.equal(g.cars[5].speed, 0);
  assert.equal(new PC.Game(g.save()).player.car, null);
});
test('a car and motorcycle stop at signal poles, lamp posts and palm trunks', () => {
  for (const id of [0, 5])
    for (const obstacle of [
      { x: 8.75, z: 8.75 },
      PC.props.find(p => p.kind === 'lamp'),
      PC.props.find(p => p.kind === 'palm'),
    ]) {
      const g = game();
      g.player.car = id;
      place(g, { x: obstacle.x, z: obstacle.z + 6 });
      g.vehicle.h = 0;
      g.vehicle.speed = 20;
      run(g, 1, { up: true });
      assert.ok(g.vehicle.z > obstacle.z + 0.6);
      assert.ok(g.vehicle.speed < 1);
    }
});

test('shore boarding, steering, sea bounds, save, and safe disembarkation', () => {
  const g = game();
  g.toggleCar();
  place(g, { x: -38, z: 44 });
  assert.ok(g.toggleCar());
  assert.ok(g.vehicle.boat);
  run(g, 1, { up: true, left: true });
  assert.ok(g.player.z < 44 && g.player.x < -45);
  const re = new PC.Game(g.save());
  assert.ok(re.vehicle.boat);
  assert.equal(re.player.x, g.player.x);
  place(g, { x: -129, z: 0 });
  g.vehicle.h = -Math.PI / 2;
  run(g, 2, { up: true });
  assert.equal(g.player.x, -130);
  assert.ok(!g.toggleCar());
  place(g, { x: -45, z: 10 });
  assert.ok(g.toggleCar());
  assert.ok(PC.allowed(g.player, 0.4));
});
test('Nell and Frankie give missions and pay for completing their handoffs', () => {
  for (const [person, id, fee] of [
    ['Nell', 'buoy', 390],
    ['Frankie', 'relay', 320],
  ]) {
    const g = game();
    g.toggleCar();
    place(
      g,
      g.people.find(p => p.name === person)
    );
    g.interact();
    assert.equal(g.job.id, id);
    assert.equal(g.job.stage, 1);
    if (id === 'buoy') {
      place(g, g.objective());
      assert.ok(!g.advance());
      place(g, { x: -38, z: 44 });
      assert.ok(g.toggleCar());
      place(g, g.objective());
      g.interact();
      place(g, { x: -45, z: 44 });
      g.toggleCar();
    } else {
      place(g, g.objective());
      g.interact();
    }
    place(g, g.objective());
    g.interact();
    assert.equal(g.money, fee);
    assert.equal(g.job, null);
  }
});

test('walk into all three interiors, reach staff, save, deliver, return for payment and exit', () => {
  for (const r of PC.rooms) {
    const g = game();
    g.toggleCar();
    const visit = room => {
      place(g, { x: room.x - 3, z: room.z });
      run(g, 0.65, { right: true });
      assert.equal(g.entrance()?.id, room.id);
      assert.ok(g.doorway());
      run(g, 1.7, { up: true });
      assert.ok(g.atHost());
      assert.ok(new PC.Game(g.save()).atHost());
    };
    const leave = () => {
      run(g, 2, { down: true });
      assert.ok(g.atExit());
      assert.ok(g.doorway());
      assert.equal(g.inside, null);
    };
    visit(r);
    assert.ok(g.startJob(r.job));
    assert.ok(!g.advance());
    leave();
    const destination = PC.rooms.find(x => x.id === g.objective().room);
    visit(destination);
    assert.ok(g.advance());
    leave();
    visit(r);
    assert.ok(g.advance());
    assert.equal(g.money, PC.contracts.find(c => c.id === r.job).fee);
    leave();
  }
});

test('actual pedestrian contact dispatches police, who reach and arrest a stationary suspect', () => {
  for (const id of [0, 5]) {
    const g = game();
    g.player.car = id;
    place(g, { x: g.sol.x, z: g.sol.z + 3.5 });
    g.vehicle.h = 0;
    run(g, 1.1, { up: true });
    assert.equal(g.alert?.level, 2);
    assert.ok(g.officer);
    run(g, 30);
    assert.ok(g.busted);
    assert.equal(g.player.car, null);
    assert.equal(g.alert, null);
    assert.ok(new PC.Game(g.save()).busted);
  }
});

test('six wanted tiers dispatch independent moving cars and restore reinforcements on reload', () => {
  const g = game();
  const original = g.traffic.length;
  for (let tier = 1; tier <= 6; tier++) {
    g.time += 5;
    g.reportCrash();
    assert.equal(g.alert.level, tier);
    assert.equal(g.patrols.length, tier);
    assert.equal(g.traffic.length, original + tier - 1);
  }
  const resumed = new PC.Game(g.save());
  assert.equal(resumed.patrols.length, 6);
  assert.equal(new Set(resumed.patrols.map(c => c.id)).size, 6);
  const before = resumed.patrols.map(c => ({ ...c }));
  run(resumed, 0.75);
  assert.ok(
    resumed.patrols
      .slice(1)
      .every((c, i) =>
        c.state === 'blocking'
          ? Math.abs(c.h - before[i + 1].h) > 0.01
          : PC.dist(c, before[i + 1]) > 0.01
      )
  );
});
test('driving out of sight drops stars one at a time and releases responding units', () => {
  const loc = { x: 3.25, z: 120, h: 0 };
  const g = new PC.Game({ v: 1, alert: 2, player: { ...loc, car: 0 }, cars: [loc] });
  run(g, 13, { up: true });
  assert.equal(g.alert.level, 1);
  assert.equal(g.patrols.length, 1);
  run(g, 9, { up: true });
  assert.equal(g.alert, null);
  assert.ok(!g.busted);
  assert.equal(g.notice.title, 'Escaped');
});
test('taking the roaming patrol dispatches a local replacement, even on the first star', () => {
  const g = game();
  g.toggleCar();
  place(g, { x: g.patrol.x - 2, z: g.patrol.z });
  assert.ok(g.toggleCar());
  assert.ok(g.vehicle.cruiser);
  assert.equal(g.alert.level, 1);
  assert.equal(g.patrols.length, 1);
  const gap = PC.dist(g.patrol, g.player);
  assert.ok(gap > 48 && gap < 95);
  assert.ok(g.traffic.every(c => c === g.patrol || PC.dist(c, g.patrol) >= 12));
  run(g, 2, { up: true });
  assert.ok(PC.dist(g.patrol, g.player) < gap - 5);
  assert.ok(g.alert.seen);
});

test('a yielding cruiser breaks out of its turn and catches a moving pedestrian, car or bike', () => {
  for (const id of [null, 0, 5]) {
    const g = game();
    g.player.car = id;
    place(g, { x: 139.25, z: 48 });
    Object.assign(g.patrol, { x: 139.25, z: 80, h: 0, state: 'turn', yielding: true, speed: 0 });
    g.startPursuit(1, g.player);
    Object.assign(g.officer, { x: 150, z: 90 });
    run(g, 1.5, { up: true });
    assert.equal(g.patrol.state, 'pursuit');
    assert.equal(g.patrol.yielding, false);
    assert.ok(g.player.z < 44);
    run(g, 1.5);
    assert.ok(PC.dist(g.player, g.patrol) < 20);
    assert.ok(PC.dist(g.player, g.officer) > 20);
    run(g, 3);
    assert.ok(g.busted);
    assert.equal(g.patrol.state, 'road');
    assert.equal(g.patrol.nav, undefined);
    const released = { ...g.patrol };
    g.busted = null;
    run(g, 1);
    assert.ok(PC.dist(g.patrol, released) > 1);
  }
});

test('a cruiser closes the final gap against a continuous sprint without driving over the player', () => {
  for (const rate of [30, 120]) {
    const g = game();
    g.toggleCar();
    Object.assign(g.player, { x: -30, z: 115, h: 0 });
    g.reportCrash();
    let close = false;
    for (let i = 0; i < rate * 12 && g.alert; i++) {
      const range = PC.dist(g.player, g.patrol);
      assert.ok(range >= 2.72);
      if (g.alert.stopped > 0) {
        close = true;
        assert.ok(range < 3.8 && PC.dist(g.player, g.officer) > 10);
      }
      g.tick(1 / rate, { up: true, brake: true }, 0);
    }
    assert.ok(close && g.busted);
  }
});

test('cruisers detour around parked cars including contact at the start of a replan', () => {
  for (const gap of [15, 4.64]) {
    const g = game();
    g.startPursuit(1, g.player);
    Object.assign(g.patrol, { x: 3.25, z: 12, h: Math.PI });
    Object.assign(g.officer, { x: 130, z: -30 });
    const parked = g.cars[1];
    Object.assign(parked, { x: 3.25, z: 12 + gap });
    let lateral = 0;
    for (let i = 0; i < 300 && g.alert; i++) {
      lateral = Math.max(lateral, Math.abs(g.patrol.x - parked.x));
      assert.ok(PC.dist(g.patrol, parked) >= 4.64 - 1e-8);
      assert.ok(PC.allowed(g.patrol, 2.32));
      g.tick(1 / 30);
    }
    assert.ok(lateral > 4.5);
    assert.ok(g.busted);
  }
});

test('officer rounds the hotel and parked traffic to reacquire and catch a hidden pedestrian', () => {
  const g = game();
  g.toggleCar();
  place(g, PC.stops.hotel);
  g.startPursuit(1, g.player);
  Object.assign(g.patrol, { x: 290, z: 22 });
  Object.assign(g.officer, { x: 48, z: 31 });
  Object.assign(g.cars[1], { x: 9.5, z: 40 });
  let lost = false,
    found = false;
  for (let i = 0; i < 400 && g.alert; i++) {
    assert.ok(PC.allowed(g.officer, 0.32));
    assert.ok(hullGap(g.officer, g.cars[1]) >= 0.32 - 1e-6);
    if (!g.alert.seen) lost = true;
    if (lost && g.alert.seen) found = true;
    g.patrolTick(1 / 30);
  }
  assert.ok(found);
  assert.ok(g.busted);
});

test('an arrest needs uninterrupted close contact, local sight and a slow target', () => {
  const g = game();
  g.money = 170;
  g.startJob('fare');
  g.reportCrash();
  Object.assign(g.officer, { x: g.player.x, z: g.player.z + 2.7 });
  g.vehicle.speed = -7;
  for (let i = 0; i < 30; i++) g.patrolTick(1 / 30);
  assert.equal(g.alert.stopped, 0);
  g.vehicle.speed = 0;
  for (let i = 0; i < 20; i++) g.patrolTick(1 / 30);
  assert.ok(g.alert.stopped > 0.6);
  g.vehicle.speed = 5;
  g.patrolTick(1 / 30);
  assert.equal(g.alert.stopped, 0);
  g.vehicle.speed = 0;
  for (let i = 0; i < 23; i++) g.patrolTick(1 / 30);
  assert.ok(!g.busted);
  g.patrolTick(1 / 30);
  assert.equal(g.busted.fine, 65);
  run(g, 1);
  assert.equal(g.money, 105);
  assert.equal(g.job, null);
  assert.equal(g.officer, null);
  assert.equal(g.player.car, null);
  // The default release marker is also Sol's pickup point.
  assert.equal(PC.dist(g.player, { x: 9.5, z: 32 }), 1);
  assert.ok(PC.dist(g.player, g.sol) >= 0.75);
  g.busted = null;
  g.reportCrash();
  assert.equal(g.alert.level, 1);
  assert.equal(g.alert.stopped, 0);
});

test('a sighting by a second unit cannot authorize an arrest through the hotel corner', () => {
  const g = game();
  place(g, { x: 14, z: 19.8 });
  g.startPursuit(1, g.player);
  Object.assign(g.patrol, { x: 18.5, z: 15.5 });
  Object.assign(g.officer, { x: 4, z: 20 });
  g.patrolTick(1 / 120);
  assert.ok(g.alert.seen);
  assert.ok(PC.dist(g.patrol, g.player) < 7);
  assert.equal(g.alert.stopped, 0);
  // A segment clipping less than one metre of a corner defeats point sampling.
  Object.assign(g.patrol, { x: 18.5, z: 15.5 });
  Object.assign(g.officer, { x: 120, z: 120 });
  assert.ok(!g.policeSee({ x: 14, z: 19.3 }));
  Object.assign(g.patrol, { x: -20, z: 86, h: Math.PI });
  assert.ok(!g.policeSee({ x: -20, z: 95 }, true));
});

test('search uses the last sighting across reload and clears units without a phantom crash', () => {
  const g = game();
  g.startPursuit(1, g.player);
  g.patrolTick(1 / 30);
  const origin = { ...g.alert.origin };
  place(g, { x: 343.25, z: 120 });
  g.alert.scan = 0;
  run(g, 3);
  assert.deepEqual(g.alert.origin, origin);
  assert.ok(!g.alert.seen);
  const copy = new PC.Game(JSON.parse(JSON.stringify(g.save())));
  assert.equal(copy.notice, null);
  assert.equal(copy.alert.seen, false);
  assert.equal(PC.dist(copy.officer, g.officer), 0);
  assert.equal(PC.dist(copy.patrol, g.patrol), 0);
  run(copy, 4.9);
  assert.ok(!copy.busted && !copy.alert.seen);
  assert.deepEqual(copy.alert.origin, origin);
  run(copy, 0.1);
  assert.equal(copy.alert, null);
  assert.equal(copy.notice.title, 'Escaped');
  assert.equal(copy.officer, null);
  assert.equal(copy.patrol.state, 'road');
  assert.equal(copy.traffic.length, game().traffic.length);
});

test('entering an interior immediately cancels arrest progress and permits stepwise escape', () => {
  const g = game();
  g.toggleCar();
  place(g, PC.rooms[0]);
  g.startPursuit(2, g.player);
  Object.assign(g.officer, { x: g.player.x - 1.5, z: g.player.z });
  run(g, 0.6);
  assert.ok(g.alert.stopped > 0.5);
  assert.ok(g.doorway());
  g.tick(1 / 30);
  assert.ok(!g.alert.seen);
  assert.equal(g.alert.stopped, 0);
  run(g, 8);
  assert.equal(g.alert.level, 1);
  run(g, 8);
  assert.equal(g.alert, null);
  assert.ok(!g.busted && g.inside);
});

test('a patrol spotting the player again resets the search countdown', () => {
  const g = game();
  g.reportCrash(true);
  g.alert.unseen = 7.5;
  g.alert.scan = 0;
  place(g, { x: g.patrol.x, z: g.patrol.z + 2 });
  g.patrolTick(0.1);
  assert.equal(g.alert.unseen, 0);
  assert.equal(g.alert.level, 2);
});

test('NPC cars, ridden motorcycles and patrol cars can be taken, driven, saved and re-entered', () => {
  for (const kind of ['car', 'bike', 'patrol']) {
    const g = game(),
      npc = g.traffic.find(c =>
        kind === 'patrol' ? c.patrol : !c.patrol && !!c.bike === (kind === 'bike')
      );
    g.toggleCar();
    const before = { ...npc };
    run(g, 0.7);
    assert.ok(PC.dist(npc, before) > 0.1);
    place(g, { x: npc.x + 2, z: npc.z });
    const people = g.people.length,
      location = { ...npc };
    assert.equal(g.nearestCar(), npc);
    assert.ok(g.toggleCar());
    assert.equal(g.people.length, people + 1);
    assert.ok(g.vehicle.acquired);
    assert.equal(g.vehicle.bike, kind === 'bike');
    assert.equal(g.vehicle.cruiser, kind === 'patrol');
    assert.equal(PC.dist(location, g.vehicle), 0);
    assert.ok(PC.dist(location, npc) > 20);
    const dismounted = g.people.at(-1),
      footStart = { ...dismounted };
    run(g, 3, { up: true });
    assert.ok(PC.dist(g.vehicle, location) > 1);
    assert.ok(PC.dist(dismounted, footStart) > 0.2);
    const restored = new PC.Game(g.save()),
      id = g.vehicle.id;
    assert.equal(restored.vehicle.id, id);
    assert.equal(restored.vehicle.color, g.vehicle.color);
    assert.ok(restored.toggleCar());
    assert.ok(restored.toggleCar());
    assert.equal(restored.vehicle.id, id);
  }
});

for (const bike of [false, true])
  test(
    'Displaced ' +
      (bike ? 'rider' : 'driver') +
      ' protests; only a witnessed takeover starts a chase',
    () => {
      for (const sight of ['visible', 'behind', 'wall', 'distant']) {
        const g = game();
        g.toggleCar();
        const v = g.traffic.find(c => !c.patrol && !!c.bike === bike);
        // The café occupies x=43..53. Its walls separate the last pair of nearby observers.
        Object.assign(v, sight === 'wall' ? { x: 48, z: 10 } : { x: 0, z: 19 });
        place(g, { x: v.x + 1, z: v.z });
        Object.assign(g.patrol, {
          x: sight === 'wall' ? 48 : sight === 'distant' ? 135 : 0,
          z: sight === 'wall' ? 28 : 31,
          h: sight === 'behind' ? Math.PI : 0,
        });
        assert.ok(g.toggleCar());
        const npc = g.people.at(-1);
        assert.equal(npc.protest.vehicle, g.vehicle.id);
        assert.match(g.notice.title, bike ? /bike/ : /car/);
        assert.equal(!!g.alert, sight === 'visible');
        if (g.alert) {
          assert.equal(g.alert.level, 1);
          assert.ok(g.officer);
        }
        g.pedTick(npc, 0.1);
        assert.ok(Number.isFinite(npc.h));
        g.time += 2.1;
        g.pedTick(npc, 0.1);
        assert.ok(!npc.protest);
        g.toggleCar();
        g.toggleCar();
        assert.equal(g.alert?.level || 0, sight === 'visible' ? 1 : 0);
      }
    }
  );

test('high-star units cover four approach directions and physically hold a lane', () => {
  const g = game();
  place(g, { x: 139.25, z: 0 });
  g.vehicle.h = g.player.h = 0;
  for (let i = 0; i < 6; i++) {
    g.time += 5;
    g.reportCrash();
  }
  const quadrants = new Set(
    g.patrols
      .slice(1)
      .map(c =>
        Math.abs(c.x - g.player.x) > Math.abs(c.z - g.player.z)
          ? c.x > g.player.x
            ? 'E'
            : 'W'
          : c.z > g.player.z
            ? 'S'
            : 'N'
      )
  );
  assert.equal(quadrants.size, 4);
  const blockers = g.patrols.filter(c => c.state === 'blocking');
  assert.equal(blockers.length, 2);
  const b = blockers[0],
    origin = { ...b };
  for (let i = 0; i < 60; i++) g.trafficTick(b, 1 / 30);
  assert.equal(PC.dist(b, origin), 0);
  assert.ok(Math.abs(PC.angle(b.h, b.blockHeading)) < 0.02);
  place(g, { x: b.x, z: b.z + 4 });
  g.vehicle.h = 0;
  g.vehicle.speed = 12;
  for (let n = 0; n < 20; n++) g.driveContact(g.vehicle, 0, -0.2);
  assert.ok(g.vehicle.z > b.z + 1);
});
test('cars and bikes can reverse and steer away from tree, light and vehicle corners', () => {
  for (const id of [0, 5])
    for (const kind of ['palm', 'lamp', 'car']) {
      const g = game();
      g.player.car = id;
      const ob = kind === 'car' ? g.cars[2] : PC.props.find(p => p.kind === kind);
      place(g, { x: ob.x + 0.34, z: ob.z + 4.9 });
      g.vehicle.h = 0;
      g.vehicle.speed = 12;
      run(g, 0.7, { up: true });
      const start = { ...g.vehicle };
      run(g, 1.6, { down: true, right: true });
      assert.ok(PC.dist(g.vehicle, start) > 1.8, kind + ' corner blocked reverse');
    }
});

function offshore(stars) {
  const g = game(),
    position = { x: -97, z: 100, h: 0 };
  Object.assign(g.cars[7], position);
  Object.assign(g.player, position, { car: 7 });
  g.money = 390;
  g.startPursuit(stars, g.player);
  return g;
}
test('air dispatch at four stars and marine escalation at five, with moving units restored on reload', () => {
  for (const [stars, boats] of [
    [1, 1],
    [3, 1],
    [4, 1],
    [5, 2],
    [6, 2],
  ]) {
    const g = offshore(stars);
    g.tick(1 / 120);
    assert.equal(!!g.air, stars >= 4);
    assert.equal(g.marine.length, boats);
    const initial = g.marine.map(m => ({ ...m }));
    const air = g.air && { ...g.air };
    run(g, 0.5, { up: true });
    assert.ok(g.marine.every((m, i) => PC.dist(m, initial[i]) > 1 && m.x <= -44));
    if (air) assert.ok(PC.dist(air, g.air) > 1);
    const copy = new PC.Game(JSON.parse(JSON.stringify(g.save())));
    assert.deepEqual(copy.marine, g.marine);
    assert.deepEqual(copy.air, g.air);
  }
});
test('four-star helicopter and marine chase can end in a complete offshore escape', () => {
  const g = offshore(4),
    levels = [];
  for (let i = 0; i < 4800 && g.alert; i++) {
    if (levels.at(-1) !== g.alert.level) levels.push(g.alert.level);
    g.tick(1 / 120, { up: true });
  }
  assert.deepEqual(levels, [4, 3, 2, 1]);
  assert.equal(g.alert, null);
  assert.equal(g.air, null);
  assert.equal(g.marine.length, 0);
  assert.ok(!g.busted);
  assert.ok(g.vehicle.boat);
  assert.equal(g.notice.title, 'Escaped');
});
test('police boats can board a slowed speedboat offshore while land units are out of reach', () => {
  const g = offshore(4);
  run(g, 1.5, { up: true });
  let boarding = false;
  for (let n = 0; n < 1200 && !g.busted; n++) {
    for (const m of g.marine) {
      const gap = vehicleGap(m, g.vehicle);
      assert.ok(gap >= -1e-6, 'boarding must not require penetrating the hull');
      if (gap < 0.3 && g.alert.stopped > 0.75) boarding = true;
    }
    assert.ok(PC.dist(g.officer || g.patrol, g.player) > 30);
    assert.ok(g.patrols.every(c => PC.dist(c, g.player) > 30));
    g.tick(1 / 120, { brake: true });
  }
  assert.ok(boarding);
  assert.equal(g.busted?.fine, 260);
  assert.equal(g.money, 130);
  assert.equal(g.alert, null);
  assert.equal(g.air, null);
  assert.equal(g.marine.length, 0);
});

test('pilot boards, lifts off, steers, saves in flight, lands and exits on foot', () => {
  const g = game();
  g.toggleCar();
  const heli = g.cars.find(v => v.heli);
  place(g, { x: heli.x + 2, z: heli.z });
  assert.ok(g.toggleCar());
  assert.equal(g.vehicle, heli);
  run(g, 1.5, { rise: true });
  assert.ok(heli.alt > 10);
  assert.equal(g.toggleCar(), false);
  const before = { ...heli };
  run(g, 0.8, { up: true, right: true });
  assert.ok(PC.dist(before, heli) > 1);
  assert.ok(heli.h > 0);
  const resumed = new PC.Game(g.save());
  assert.equal(resumed.vehicle.alt, heli.alt);
  assert.equal(resumed.vehicle.heli, true);
  run(resumed, 3, { descend: true, brake: true });
  assert.equal(resumed.vehicle.alt, 0);
  assert.ok(resumed.toggleCar());
  assert.equal(resumed.vehicle, null);
});
test('take a docked or pursuing police launch, drive it, reload and disembark', () => {
  for (const atDock of [true, false]) {
    const g = atDock ? game() : offshore(2);
    if (atDock) {
      g.toggleCar();
      place(g, { x: -39, z: 64 });
    } else {
      g.supportTick(0);
      place(g, { x: g.marine[0].x + 1, z: g.marine[0].z });
    }
    assert.ok(g.toggleCar());
    assert.ok(g.vehicle.policeBoat);
    assert.ok(g.alert);
    const initial = { ...g.vehicle };
    run(g, 1.1, { up: true });
    assert.ok(PC.dist(initial, g.vehicle) > 2);
    const copy = new PC.Game(g.save());
    assert.ok(copy.vehicle.boat && copy.vehicle.policeBoat);
    assert.equal(copy.vehicle.id, g.vehicle.id);
    place(copy, { x: -45, z: 75 });
    assert.ok(copy.toggleCar());
    assert.equal(copy.vehicle, null);
  }
});
test('all vehicle types steer symmetrically, prioritize keyboard over mouseSteer, and clear steer on exit', () => {
  const setup = kind => {
    const g = game();
    if (kind === 'car') {
      Object.assign(g.cars[0], { x: 100, z: 0, h: 0, speed: 0, steer: 0 });
      Object.assign(g.player, { x: 100, z: 0, h: 0, car: 0 });
      return g;
    }
    g.toggleCar();
    if (kind === 'bike') {
      const v = g.cars.find(c => c.bike);
      Object.assign(v, { x: 100, z: 0, h: 0, speed: 0, steer: 0 });
      place(g, { x: 100, z: 0 });
      assert.ok(g.toggleCar());
    } else if (kind === 'boat') {
      const v = g.cars.find(c => c.boat);
      Object.assign(v, { x: -80, z: 40, h: 0, speed: 0, steer: 0 });
      place(g, { x: -80, z: 40 });
      assert.ok(g.toggleCar());
    } else {
      const v = g.cars.find(c => c.heli);
      Object.assign(v, { x: -24, z: 49, h: 0, speed: 0, steer: 0, alt: 0 });
      place(g, { x: -24, z: 49 });
      assert.ok(g.toggleCar());
      run(g, 1.2, { rise: true });
    }
    return g;
  };
  for (const kind of ['car', 'bike', 'boat', 'heli']) {
    const g1 = setup(kind);
    run(g1, 0.8, { up: true });
    assert.equal(g1.vehicle.h, 0, kind + ' should drive straight on W alone');
    const gL = setup(kind),
      gR = setup(kind);
    run(gL, 0.8, { up: true, left: true });
    run(gR, 0.8, { up: true, right: true });
    assert.ok(gL.vehicle.h < -0.1, kind + ' left turn');
    assert.ok(gR.vehicle.h > 0.1, kind + ' right turn');
    assert.ok(Math.abs(gL.vehicle.h + gR.vehicle.h) < 1e-6, kind + ' symmetric steering');
    run(gL, 0.8, { up: true });
    const afterNeutral = gL.vehicle.h;
    run(gL, 0.3, { up: true });
    assert.ok(
      Math.abs(gL.vehicle.h - afterNeutral) < (kind === 'car' || kind === 'bike' ? 0.05 : 1e-6),
      kind + ' returns toward neutral'
    );
    const gPrio = setup(kind);
    run(gPrio, 0.8, { up: true, right: true, mouseSteer: -1 });
    assert.ok(gPrio.vehicle.h > 0.1, kind + ' keyboard right overrides left mouseSteer');
    const gCancel = setup(kind);
    run(gCancel, 0.8, { up: true, left: true, right: true, mouseSteer: -1 });
    assert.equal(
      gCancel.vehicle.h,
      0,
      kind + ' simultaneous left+right not overridden by mouseSteer'
    );
    if (kind !== 'heli') {
      const gExit = setup(kind);
      run(gExit, 0.4, { up: true, left: true });
      assert.ok(gExit.vehicle.steer !== 0 || kind === 'boat');
      const v = gExit.vehicle;
      if (kind === 'boat') Object.assign(v, { x: -45, z: 10 });
      assert.ok(gExit.toggleCar());
      assert.equal(v.steer, 0, kind + ' steer cleared on exit');
    }
  }
});

test('malformed save data is safely rejected or sanitized', () => {
  const g1 = new PC.Game({
    v: 1,
    money: -500,
    clock: -3.5,
    player: { x: NaN, z: Infinity, h: 0, car: 'find' },
    cars: [{ x: 10, z: 10, h: 0 }, null, { x: NaN, z: 0, h: 0 }],
    inside: { id: 'hotel', x: 999, z: -999 },
    done: ['fare', 'bogus'],
    found: [0, 99, -1, 1.5],
  });
  assert.equal(g1.money, 0);
  assert.ok(g1.clock >= 0 && g1.clock < 24);
  assert.equal(g1.player.car, 0);
  assert.ok(Number.isFinite(g1.player.x) && Number.isFinite(g1.player.z));
  assert.deepEqual(g1.done, ['fare']);
  assert.deepEqual(g1.found, [0]);

  const g2 = new PC.Game({
    v: 1,
    player: { x: 3.25, z: 48, h: 0, car: null },
    inside: { id: 'lobby', x: 999, z: -999 },
  });
  assert.equal(g2.inside.id, 'lobby');
  assert.ok(g2.inside.x <= 6.5 && g2.inside.z >= -2.1);

  const g3 = new PC.Game('not-an-object');
  assert.ok(Number.isFinite(g3.player.x));
});

test('spatial collision grid matches linear solid checks across cell boundaries', () => {
  const { solids } = require('../src/environment.js');
  for (let x = -40; x <= 415; x += 10) {
    for (let z = -215; z <= 145; z += 10) {
      const r = 0.52;
      const expected =
        x >= -41 + r &&
        x <= 420 - r &&
        z >= -216 + r &&
        z <= 148 - r &&
        !solids.some(b => Math.abs(x - b.x) < b.w / 2 + r && Math.abs(z - b.z) < b.d / 2 + r);
      assert.equal(PC.allowed({ x, z }, r), expected, `mismatch at (${x}, ${z})`);
    }
  }
});

test('corrupt vehicle records cannot relocate a helicopter or shift saved player and passenger cars', () => {
  const base = game().save();
  const id = base.cars.length + 1;
  base.cars.push(
    { acquired: true, heli: true, x: '-23', z: 49, h: 0, alt: 20 },
    { ...base.cars[0], acquired: true, style: { value: 'coupe' } }
  );
  base.player.car = id;
  base.job = { id: 'fare', stage: 1, passengerCar: id };
  const restored = new PC.Game(JSON.parse(JSON.stringify(base)));
  assert.equal(restored.cars.filter(v => v.heli).length, 1);
  assert.equal(restored.vehicle.id, id - 1);
  assert.equal(restored.vehicle.heli, undefined);
  assert.equal(restored.vehicle.style, 0);
  assert.equal(restored.job.passengerCar, restored.vehicle.id);
});

test('save recovery keeps distinct marine units and bounds the time-trial timer', () => {
  const save = game().save();
  const boat = save.cars.findIndex(v => v.boat);
  Object.assign(save.player, { x: -45, z: 44, car: boat });
  save.alert = 5;
  save.pursuit = {
    unseen: { seconds: 6 },
    marine: [
      { x: -56, z: 48, h: 0, id: 811 },
      { x: -68, z: 30, h: 0, id: 811 },
    ],
  };
  save.job = { id: 'rally', stage: 1, remaining: 90000 };
  const restored = new PC.Game(save);
  assert.equal(restored.alert.unseen, 0);
  assert.deepEqual(
    restored.marine.map(unit => unit.id),
    [811, 810]
  );
  assert.equal(restored.job.remaining, 90);
});

test('owned vehicle indexing preserves contact order and handles the occupied vehicle crossing cells', () => {
  const { createVehicleIndex, resolveVehicleContact } = require('../src/collision.js');
  const { clamp, dist } = PC;
  const index = createVehicleIndex();
  const rand = PC.seed(916);
  const center = { x: 20, z: 20 };
  const cars = Array.from({ length: 110 }, (_, id) => ({
    id,
    x: id < 9 ? center.x - 6 + rand() * 12 : 35 + rand() * 340,
    z: id < 9 ? center.z - 6 + rand() * 12 : -210 + rand() * 350,
    h: rand() * Math.PI * 2,
    speed: 0,
    ...(id === 1 ? { heli: true, alt: 16 } : { bike: id % 3 === 0 }),
  }));
  const traffic = [{ x: 19.8, z: 17, h: 0, speed: 5, a: {} }];
  const env = { solids: [], clamp, dist, traffic };
  const active = cars[5];
  const nearby = index.prepare(cars, active);
  for (const point of [center, { x: -129, z: -211 }, { x: 419, z: 147 }]) {
    Object.assign(active, point);
    assert.deepEqual(
      nearby(point, 7),
      cars.filter(c => Math.abs(c.x - point.x) <= 7 && Math.abs(c.z - point.z) <= 7)
    );
  }
  let impacts = 0;
  for (let i = 0; i < 80; i++) {
    const linear = {
      id: 5,
      x: center.x + (rand() - 0.5) * 9,
      z: center.z + (rand() - 0.5) * 9,
      h: rand() * Math.PI * 2,
      speed: i % 2 ? 12 : -6,
      bike: i % 3 === 0,
    };
    const dx = (Math.sin(linear.h) * linear.speed) / 120;
    const dz = (-Math.cos(linear.h) * linear.speed) / 120;
    const indexed = { ...linear };
    const expected = resolveVehicleContact(linear, dx, dz, {
      ...env,
      cars: cars.filter(c => c.id !== linear.id),
    });
    const result = resolveVehicleContact(indexed, dx, dz, {
      ...env,
      cars: index
        .prepare(cars, active)(indexed, 7)
        .filter(c => c.id !== indexed.id),
    });
    assert.equal(result, expected);
    assert.deepEqual(indexed, linear);
    if (result) impacts++;
  }
  assert.ok(impacts > 0);
});

test('a displaced driver retires out of sight after the grace period without changing vehicle ownership', () => {
  const g = game();
  const ambient = [...g.people];
  const driver = g.traffic.find(c => !c.patrol);
  function acquire(x, z) {
    Object.assign(driver, { x, z, h: 0, speed: 0 });
    Object.assign(g.player, { x: x + 2.1, z, car: null });
    assert.equal(g.nearestCar(), driver);
    assert.equal(g.toggleCar(), true);
    return g.people.at(-1);
  }
  const displaced = acquire(3.25, -200);
  const originalCar = g.vehicle;
  const distant = { x: 300, z: 100, car: null };
  Object.assign(g.player, distant);
  g.time = displaced.protest.until - 0.1;
  g.streetTick(1 / 120);
  assert.ok(g.people.includes(displaced));
  g.time = displaced.retireAfter + 0.1;
  Object.assign(displaced, { state: 'cross', target: { x: displaced.x + 5, z: displaced.z } });
  g.streetTick(1 / 120);
  assert.ok(g.people.includes(displaced));
  displaced.state = 'walk';
  Object.assign(g.player, { x: displaced.x, z: displaced.z, car: null });
  g.streetTick(1 / 120);
  assert.equal(g.nearestPed(), displaced);
  Object.assign(g.player, distant);
  g.streetTick(1 / 120);
  assert.deepEqual(g.people, ambient);
  assert.equal(g.cars[originalCar.id], originalCar);
  assert.ok(acquire(71.25, -200).id > displaced.id);
  const currentId = g.vehicle.id;
  const restored = new PC.Game(JSON.parse(JSON.stringify(g.save())));
  assert.equal(restored.vehicle.id, currentId);
  assert.equal(restored.vehicle.acquired, true);
  assert.equal(restored.cars[originalCar.id].acquired, true);
  assert.equal(restored.cars.length, g.cars.length);
  assert.equal(restored.people.length, ambient.length);
});
