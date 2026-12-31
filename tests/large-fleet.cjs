const assert = require('node:assert/strict');
const { Game, xs, allowed, dist, carColors } = require('../src/world.js');
const { matrix, pageFor } = require('./release-helpers.cjs');

function fleet(size) {
  const s = new Game().save();
  // The default car otherwise stops the measured drive halfway through.
  Object.assign(s.cars[0], { x: -0.55, z: -44 });
  // Leave the main driving lane open. Populate the other streets in rows.
  outer: for (let z = -202; z <= 140; z += 6) {
    for (const center of xs.slice(1))
      for (const side of [-1, 1]) {
        const at = { x: center + side * 5, z, h: side < 0 ? Math.PI : 0 };
        if (!allowed(at, 1) || s.cars.some(c => dist(c, at) < 5)) continue;
        const n = s.cars.length;
        s.cars.push({
          ...at,
          color: carColors[n % carColors.length],
          acquired: true,
          bike: n % 4 === 0,
          cruiser: n % 9 === 1 && n % 4 !== 0,
          lightsOff: n % 3 === 0,
          style: n % 3,
        });
        if (s.cars.length === size - 1) break outer;
      }
  }
  const at = { x: 3.25, z: 105, h: 0 };
  s.cars.push({
    ...at,
    acquired: true,
    style: 2,
    color: carColors[0],
    lightsOff: true,
    bike: false,
    cruiser: false,
  });
  assert.equal(s.cars.length, size);
  Object.assign(s.player, { ...at, car: size - 1 });
  Object.assign(s, {
    money: 327,
    found: [0, 1],
    done: ['vinyl'],
    job: { id: 'fare', stage: 1, remaining: null, passengerCar: size - 1 },
  });
  return s;
}

function fields({ cars, player, money, found, done, job }) {
  return { cars, player, money, found, done, job };
}
const round = n => Math.round(n * 100) / 100;
matrix(async (browser, engine) => {
  const p = await pageFor(browser);
  const cdp = engine === 'chromium' ? await p.context().newCDPSession(p) : null;
  await p.addInitScript(() => {
    const write = Storage.prototype.setItem,
      start = performance.now();
    window.bench = {};
    Storage.prototype.setItem = function (key, value) {
      const result = write.call(this, key, value);
      if (key === 'unbound-save-1') bench.save = performance.now() - bench.start;
      return result;
    };
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        bench.ready = performance.now() - start;
        const save = PC.Game.prototype.save;
        PC.Game.prototype.save = function (...args) {
          bench.start = performance.now();
          return save.apply(this, args);
        };
      },
      { once: true }
    );
  });
  for (const size of [100, 250, 500]) {
    const seed = fleet(size);
    await p.startSave(seed);
    const initial = await p.snapshot();
    assert.equal(initial.cars.length, size);
    for (const [i, c] of seed.cars.entries()) {
      for (const [k, v] of Object.entries(c))
        if (v !== undefined) assert.equal(initial.cars[i][k], v, 'seed car ' + i + ' ' + k);
    }
    assert.deepEqual(initial.job, seed.job);
    assert.equal(initial.player.car, size - 1);
    await p.keyboard.press('l');
    await p.keyboard.down('w');
    await p.waitForFunction(() => qa.vehicle.speed > 4);
    const frames = await p.evaluate(
      () =>
        new Promise(resolve => {
          const gaps = [];
          let first, previous;
          function frame(now) {
            first ??= now;
            if (previous !== undefined) gaps.push(now - previous);
            previous = now;
            if (now - first < 6000) return requestAnimationFrame(frame);
            gaps.sort((a, b) => a - b);
            resolve([
              (1000 * gaps.length) / (now - first),
              (now - first) / gaps.length,
              gaps[Math.floor(gaps.length * 0.5)],
              gaps[Math.floor(gaps.length * 0.95)],
              gaps.at(-1),
            ]);
          }
          requestAnimationFrame(frame);
        })
    );
    await p.waitForFunction(() => qa.player.z < -36);
    await p.keyboard.up('w');
    await p.keyboard.down('Shift');
    await p.waitForFunction(() => qa.vehicle.speed < 0.1);
    await p.keyboard.up('Shift');
    await p.keyboard.press('Escape');
    const heap = cdp ? round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576) : null;
    const expected = await p.snapshot();
    assert.ok(expected.player.z < -40);
    assert.equal(expected.cars.at(-1).lightsOff, false);
    assert.deepEqual(expected.cars.slice(0, -1), initial.cars.slice(0, -1));
    const saves = [],
      loads = [];
    for (let i = 0; i < 3; i++) {
      await p.verify();
      saves.push(await p.evaluate(() => bench.save));
      await p.startSave();
      loads.push(await p.evaluate(() => bench.ready));
      const restored = await p.snapshot();
      assert.deepEqual(fields(restored), fields(expected));
      // Check the live objects independently of save() and the storage slot.
      const live = await p.evaluate(() => ({
        cars: qa.cars.map(
          ({
            id,
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            lightsOff,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
          }) => ({
            id,
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            lightsOff,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
          })
        ),
        active: qa.vehicle.id,
        passenger: qa.job.passengerCar,
        sol: qa.sol.state,
        player: qa.player,
        money: qa.money,
        done: qa.done,
        found: qa.found,
        job: qa.job,
      }));
      assert.deepEqual([live.active, live.passenger, live.sol], [size - 1, size - 1, 'riding']);
      assert.deepEqual(fields(JSON.parse(JSON.stringify(live))), {
        ...fields(expected),
        cars: expected.cars.map((c, id) => ({ ...c, id })),
      });
      await p.keyboard.press('Escape');
    }
    await p.keyboard.press('Escape');
    await p.keyboard.press('f');
    assert.equal(await p.evaluate(() => qa.player.car), null);
    const direction = await p.evaluate(() => (qa.player.z > qa.cars[0].z ? 'w' : 's'));
    await p.keyboard.down(direction);
    await p.waitForFunction(() => qa.nearestCar()?.id === 0);
    await p.keyboard.up(direction);
    await p.keyboard.press('f');
    assert.deepEqual(await p.evaluate(() => [qa.vehicle?.id, qa.job.passengerCar]), [0, size - 1]);
    await p.keyboard.down('w');
    await p.waitForFunction(() => qa.player.z < -46);
    await p.keyboard.up('w');
    await p.keyboard.press('Escape');
    const mean = a => round(a.reduce((n, m) => n + m, 0) / a.length);
    console.log(
      JSON.stringify({
        size,
        engine,
        frames: frames.map(round),
        heap,
        bytes: Buffer.byteLength(JSON.stringify(expected)),
        saveMs: mean(saves),
        readyMs: mean(loads),
        roundTrips: 3,
      })
    );
  }
  await p.verify();
  await p.close();
});
