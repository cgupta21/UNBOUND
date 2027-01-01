const { matrix, pageFor } = require('./release-helpers.cjs');
const { Game, seed, dist } = require('../src/world.js');
const assert = require('node:assert/strict');
const { corner, saturated, aisle, intercept, flight, passage } = require('./stress-fixtures.cjs');
const invariants = require('./invariants.cjs');
const hud = require('./hud-issues.cjs');
matrix(async (browser, engine) => {
  const p = await pageFor(browser),
    key = k => p.keyboard.press(k);
  const check = async () => {
    assert.deepEqual(await p.evaluate(invariants), []);
    await p.verify();
  };
  await p.startSave(flight(139.25, 49));
  await p.keyboard.down('c');
  await p.waitForFunction(() => qa.vehicle.alt === 0);
  await p.keyboard.up('c');
  await key('Escape');
  await p.reload();
  await p.locator('#newGame').click();
  await p.locator('#skylineStart').click();
  await p.waitForFunction(() => !!window.qa);
  const sunset = await p.snapshot();
  assert.ok(Math.hypot(sunset.cars[0].x - 139.25, sunset.cars[0].z - 49) > 2.5, 'Sunset autosave');
  await check();
  await key('Escape');
  await p.startSave();
  assert.deepEqual(await p.evaluate(() => [qa.cars[9].x, qa.cars[9].z]), [139.25, 49]);
  await p.startSave(flight(9.5, 32));
  await p.keyboard.down('c');
  await p.waitForFunction(() => qa.vehicle.alt <= 3);
  await p.waitForFunction(() => qa.time > 3);
  await p.keyboard.up('c');
  assert.equal(await p.evaluate(() => qa.vehicle.alt), 3);
  const boat = new Game().save();
  Object.assign(boat.player, { x: -46, z: 64, car: 7 });
  Object.assign(boat.cars[7], { x: -46, z: 64 });
  await p.startSave(boat);
  const restored = await p.snapshot();
  assert.equal(restored.player.z, restored.cars[7].z);
  await p.startSave(intercept());
  await p.keyboard.down('w');
  await p.waitForFunction(() => qa.alert?.stopped > 0.2);
  await p.keyboard.up('w');
  await key('Escape');
  const saved = await p.snapshot();
  assert.ok(saved.pursuit.stopped > 0);
  await p.startSave();
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 5000 });
  assert.deepEqual(await p.evaluate(() => [qa.busted.fine, qa.time < 1]), [260, true]);
  const balance = async amount => {
    assert.equal((await p.snapshot()).money, amount);
    assert.equal(await p.evaluate(() => qa.money), amount);
    assert.equal(await p.locator('#money').innerText(), '$' + amount);
  };
  await balance(740);
  await p.startSave();
  await p.locator('#arrest').waitFor({ state: 'visible' });
  await balance(740);
  await p.locator('#release').click();
  await balance(740);
  const vinyl = new Game().save();
  vinyl.money = 180;
  vinyl.job = { id: 'vinyl', stage: 0 };
  for (let i = 0; i < 3; i++) {
    await p.startSave(i === 0 ? vinyl : undefined);
    await balance(180);
    assert.equal(await p.locator('#jobTitle').innerText(), 'Collect the records');
    await key('Escape');
  }
  await p.startSave(aisle());
  await p.keyboard.down('Shift');
  await p.keyboard.down('w');
  await p.waitForFunction(() => qa.player.z <= -40);
  await p.keyboard.up('w');
  await p.keyboard.up('Shift');
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 22000 });
  assert.deepEqual(await p.evaluate(() => [qa.busted.fine, qa.time < 20]), [390, true]);
  await check();
  console.log('05F Sunset autosave, host, boat, roadblock reload and open aisle passed');
  for (const [x, z, h] of [
    [-3.516, 16.894, 0.568],
    [200.75, -156.8, 0.3],
    [-16.3, -64, 0.3],
  ])
    for (const exit of [false, true]) {
      await p.startSave(flight(x, z, h));
      await p.keyboard.down('c');
      await p.waitForFunction(() => qa.vehicle.alt === 0, null, { timeout: 10000 });
      await p.keyboard.up('c');
      if (exit) await key('f');
      await key('Escape');
      const landed = await p.snapshot();
      assert.deepEqual(
        [
          landed.cars[9].x,
          landed.cars[9].z,
          landed.cars[9].h,
          landed.cars[9].alt,
          landed.player.car,
        ],
        [x, z, h, 0, exit ? null : 9]
      );
      for (let n = 0; n < 3; n++) {
        await p.startSave();
        const autosave = await p.snapshot();
        assert.deepEqual(autosave.cars[9], landed.cars[9]);
        assert.deepEqual(autosave.player, landed.player);
        await check();
        await key('Escape');
      }
    }
  await p.startSave(passage().s);
  await p.keyboard.down('Shift');
  await p.keyboard.down('w');
  await p.waitForFunction(() => qa.player.z <= -61.97, null, { timeout: 10000 });
  await p.keyboard.up('w');
  await p.keyboard.up('Shift');
  await check();
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 20000 });
  assert.deepEqual(await p.evaluate(() => [qa.busted.fine, qa.time < 20]), [390, true]);
  await check();
  console.log('05H occupied and abandoned aircraft autosaves and angled passage passed');

  for (const exit of [false, true]) {
    const trip = flight(exit ? 8.4 : 9.55, 31.7, 0.09);
    trip.job = { id: 'fare', stage: 1, passengerCar: 0 };
    await p.startSave(trip);
    await p.keyboard.down('c');
    await p.waitForFunction(() => qa.vehicle.alt === 0, null, { timeout: 10000 });
    await p.keyboard.up('c');
    if (exit) await key('f');
    await key('j');
    await p.locator('[data-ui=cancel]').click();
    const home = await p.snapshot();
    assert.equal(home.job, null);
    assert.equal(home.player.car, exit ? null : 9);
    assert.equal(home.cars[9].z, 31.7);
    for (let k = 0; k < 3; k++) {
      await p.startSave();
      const saved = await p.snapshot();
      assert.deepEqual(saved.cars[9], home.cars[9]);
      assert.deepEqual(saved.player, home.player);
      assert.deepEqual(await p.evaluate(() => [qa.sol.state, qa.job]), ['host', null]);
      await check();
      await key('Escape');
    }
  }
  const { detour, curves, denseHotel, staggered } = require('./stress-fixtures.cjs');
  await p.startSave(denseHotel());
  await p.keyboard.down('c');
  await p.waitForFunction(() => qa.vehicle.alt === 0);
  await p.keyboard.up('c');
  await key('j');
  await p.locator('[data-ui=cancel]').click();
  const dense = await p.snapshot();
  assert.equal(dense.job, null);
  assert.equal(dense.cars.length, 249);
  assert.deepEqual([dense.cars[9].x, dense.cars[9].z, dense.cars[9].alt], [9.5, 32, 0]);
  assert.ok(Math.hypot(dense.fareHost.x - 9.5, dense.fareHost.z - 32) <= 16);
  for (let i = 0; i < 3; i++) {
    await p.startSave();
    const current = await p.snapshot();
    assert.deepEqual(current.cars, dense.cars);
    assert.deepEqual(current.player, dense.player);
    assert.deepEqual(current.fareHost, dense.fareHost);
    await check();
    await key('Escape');
  }
  for (const layout of [{}, curves[2], { n: 10, z: -131 }]) {
    const s = detour(layout);
    await p.startSave(s);
    const initial = await p.snapshot();
    assert.equal(initial.cars.length, s.cars.length);
    for (const [i, v] of initial.cars.entries())
      assert.deepEqual([v.x, v.z, v.h], [s.cars[i].x, s.cars[i].z, s.cars[i].h]);
    await check();
    const limit = layout.n === 10 ? 36 : 22;
    await p.locator('#arrest').waitFor({ state: 'visible', timeout: limit * 1000 + 3000 });
    assert.deepEqual(
      await p.evaluate(limit => [qa.busted.fine, qa.time > 5 && qa.time < limit], limit),
      [390, true]
    );
    await check();
  }
  console.log(
    '05L balances, fare cancellation, dense aircraft persistence and three restored pursuits passed'
  );
  for (const resume of [false, true]) {
    const { s } = staggered();
    await p.startSave(s);
    const original = await p.snapshot();
    assert.equal(original.money, 2100);
    assert.equal(dist(original.player, s.player), 0);
    assert.equal(dist(original.pursuit.officer, s.pursuit.officer), 0);
    for (const [i, v] of s.cars.entries()) assert.equal(dist(original.cars[i], v), 0);
    await p.waitForFunction(
      () => qa.officer?.nav?.complete && qa.officer.nav.boundaryPass > 0,
      null,
      { timeout: 6000 }
    );
    if (resume) {
      await p.waitForFunction(() => qa.time > 1.3);
      await key('Escape');
      const paused = await p.snapshot();
      assert.equal(paused.pursuit.stopped, 0);
      assert.deepEqual(paused.cars, original.cars);
      await p.startSave();
      const restored = await p.snapshot();
      assert.deepEqual(restored.pursuit.officer, paused.pursuit.officer);
      assert.deepEqual(restored.cars, original.cars);
    }
    await p.locator('#arrest').waitFor({ state: 'visible', timeout: 16000 });
    const capture = await p.evaluate(() => qa.time);
    assert.ok(capture > 2 && capture < 14);
    const arrested = await p.snapshot();
    assert.equal(arrested.busted.fine, 390);
    assert.equal(arrested.alert, 0);
    assert.deepEqual(arrested.cars, original.cars);
    await balance(1710);
    await check();
    console.log('05M staggered capture', { resume, capture });
  }
  const s = saturated();
  await p.startSave({ ...s, alert: 6 });
  await p.waitForFunction(() => qa.time > 0.6);
  assert.deepEqual(
    await p.evaluate(() => [qa.cars.length, qa.patrols.length, qa.alert?.level]),
    [500, 6, 6]
  );
  await check();
  await key('Escape');
  await p.startSave();
  await check();
  assert.equal(await p.evaluate(() => qa.patrols.length), 6);
  console.log('500 with full lane obstruction and reload passed');
  const theft = saturated(false),
    driver = new Game(theft).traffic[1];
  Object.assign(theft.player, { x: driver.x - 2.1, z: driver.z });
  await p.startSave(theft);
  assert.ok(await p.evaluate(() => qa.nearestCar() === qa.traffic[1]));
  await key('f');
  assert.deepEqual(
    await p.evaluate(() => [
      qa.player.car,
      qa.traffic.length,
      PC.dist(qa.vehicle, qa.traffic[1]) >= 4.65,
    ]),
    [429, 24, true]
  );
  await check();
  await key('Escape');
  await p.startSave();
  assert.equal(await p.evaluate(() => qa.player.car), 429);
  await check();
  console.log('429 takeover and restoration passed');
  await p.startSave(corner());
  await key('e');
  await p.waitForFunction(() => qa.inside && qa.time > 0.5);
  await key('e');
  await p.keyboard.down('a');
  await p.waitForFunction(() => qa.player.x < 9.4);
  await p.keyboard.up('a');
  await key('f');
  await key('e');
  await p.waitForFunction(() => qa.job?.stage === 1, null, { timeout: 2500 });
  await p.keyboard.down('w');
  await p.waitForFunction(() => qa.time > 2.8 || qa.busted);
  await p.keyboard.up('w');
  await check();
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 22000 });
  assert.deepEqual(await p.evaluate(() => [qa.busted.fine, qa.job, qa.alert, qa.time < 20]), [
    390,
    null,
    null,
    true,
  ]);
  console.log('isolated corner, fare interrupted, arrest at', await p.evaluate(() => qa.time));
  await key('Enter');
  await check();
  const heli = new Game().save();
  Object.assign(heli.player, { car: 9, x: -24, z: 49 });
  heli.cars[9].alt = 10;
  Object.assign(heli.cars[0], { x: -24, z: 45.5, h: 0 });
  await p.startSave(heli);
  await p.keyboard.down('c');
  // Startup latency varies across engines. Measure time under input and
  // keep holding past touchdown time to catch a missing clearance floor.
  const descending = await p.evaluate(() => qa.time);
  await p.waitForFunction(start => qa.time - start > 2.2, descending);
  await p.keyboard.up('c');
  assert.equal(await p.evaluate(() => qa.vehicle.alt), 3);
  await key('f');
  assert.equal(await p.evaluate(() => qa.player.car), 9);
  await check();
  const release = new Game().save();
  Object.assign(release.cars[0], { x: 9.5, z: 32, h: 0 });
  Object.assign(release.player, { x: 3.25, z: 38, car: null });
  await p.startSave({ ...release, alert: 1, money: 300 });
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 24000 });
  await p.startSave();
  await key('Enter');
  await check();
  assert.ok(
    await p.evaluate(
      () => qa.money === 235 && !qa.busted && PCCollision.hullGap(qa.player, qa.cars[0]) >= 0.4
    )
  );
  console.log('landing, obstructed arrest release and reload passed');
  await p.close();
  const m = await pageFor(browser, {
    hasTouch: true,
    isMobile: engine !== 'firefox',
    viewport: { width: 320, height: 480 },
  });
  await m.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await m.locator('#newGame').tap();
  await m.locator('#driveStart').tap();
  await m.locator('#jobCard').tap();
  await m.locator('[data-job=relay]').tap();
  const r = seed(50504);
  for (let i = 0; i < 12; i++) {
    const width = 320 + Math.floor(r() * 83),
      height = 480 + Math.floor(r() * 134);
    const size = i % 4 === 3 ? { width: height, height: width } : { width, height };
    await m.setViewportSize(size);
    await m.locator('#touch [data-cmd=car]').tap();
    await m.waitForFunction(foot => (qa.player.car === null) === foot, i % 2 === 0);
    await m.locator('#notification').waitFor();
    assert.ok(await m.locator('#saveWarning').isVisible());
    assert.deepEqual(await m.evaluate(hud), [], JSON.stringify(size));
  }
  await m.verify();
  await m.close();
  console.log('seed 50504 touch actions, warning, rotation and layout passed');
});
