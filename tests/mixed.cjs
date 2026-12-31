const assert = require('node:assert/strict');
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { pageFor, digest } = require('./release-helpers.cjs');
const { monitor, timing, sample, workingSet } = require('./stress-metrics.cjs');
const { checkGrowth } = require('./endurance-limits.cjs');
const { Game } = require('../src/world.js');
const approach = require('./boarding.cjs');
function mixedSeed() {
  const s = new Game().save();
  Object.assign(s.cars[0], { x: 5.55, z: 32 });
  Object.assign(s.cars[5], { x: 7.55, z: 26.5 });
  // Park two stock cars east of the crossing. Traffic routes around them
  // while the driver shuttles north and reverses back down the same street.
  Object.assign(s.cars[1], { x: 18, z: 3.25, h: Math.PI / 2 });
  Object.assign(s.cars[2], { x: 18, z: -3.25, h: -Math.PI / 2 });
  Object.assign(s.player, { car: null, x: 12.55, z: 39.65, h: 0 });
  s.money = 3000;
  s.alert = 4;
  s.pursuit = {
    patrols: [
      { x: 9.7, z: 39.65, h: Math.PI },
      null,
      { x: 9.7, z: 34.65, h: Math.PI, blockHeading: Math.PI, blockTime: 18 },
    ],
  };
  return s;
}

// One document. Only the initial save is staged. Feedback steers actual key
// presses, including when traffic interrupts a delivery or causes an arrest.
(async () => {
  const sha = digest(),
    browser = await chromium.launch({ channel: 'chromium' });
  const seconds = Number(process.argv[2] || 1800);
  try {
    const p = await pageFor(browser),
      cdp = await p.context().newCDPSession(p),
      system = await browser.newBrowserCDPSession();
    p.setDefaultTimeout(5000);
    await p.startSave(mixedSeed());
    assert.ok(await p.evaluate(() => qa.nearestCar() === qa.patrols[0]));
    await p.evaluate(monitor);
    const start = performance.now(),
      elapsed = () => (performance.now() - start) / 1000;
    console.log(
      JSON.stringify({ sha, browser: browser.version(), seconds, start: new Date().toISOString() })
    );
    const key = k => p.keyboard.press(k),
      wait = (f, ms = 5000) => p.waitForFunction(f, null, { timeout: ms });
    const status = () =>
      p.evaluate(() => ({
        x: qa.player.x,
        z: qa.player.z,
        car: qa.player.car,
        nearest: qa.nearestCar()?.id,
        inside: !!qa.inside,
        job: qa.job?.stage,
        busted: !!qa.busted,
        wanted: qa.alert?.level,
        money: qa.money,
        garage: [0, 5, 11].map(i => [qa.cars[i]?.x, qa.cars[i]?.z]),
      }));
    const all = [],
      history = [];
    let next = 60,
      yields = 0,
      trips = 0,
      cycles = 0,
      retrievals = 0;
    async function measure() {
      const r = await sample(p, cdp, all);
      r.rssMiB = await workingSet(system).catch(() => null);
      history.push(r);
      console.log(JSON.stringify({ ...r, trips, cycles, retrievals, yields }));
      await p.verify();
      assert.equal(digest(), sha);
      assert.equal(r.glError + r.invalid + r.writeErrors, 0);
      assert.deepEqual(r.interruptions, []);
      if (r.elapsed - (history.at(-2)?.elapsed || 0) > 5)
        assert.ok(r.writes > (history.at(-2)?.writes || 0));
      assert.equal(r.counts.cars, 12);
      assert.ok(r.peaks.people <= 82 && r.peaks.traffic <= 29 && r.peaks.patrols <= 6);
      next += 60;
    }
    async function check() {
      if (elapsed() >= next) await measure();
    }
    async function hold(k, condition, arg, timeout = 5000, sprint = false) {
      if (sprint) await p.keyboard.down('Shift');
      await p.keyboard.down(k);
      try {
        await p.waitForFunction(condition, arg, { timeout });
      } finally {
        await p.keyboard.up(k);
        if (sprint) await p.keyboard.up('Shift');
      }
    }
    async function board(id) {
      for (let attempt = 0; attempt < 24; attempt++) {
        if (await p.evaluate(i => qa.nearestCar() === qa.cars[i], id)) {
          await key('f');
          assert.equal((await status()).car, id);
          return;
        }
        const leg = await p.evaluate(approach, id);
        if (!leg) continue;
        const axis = 'ad'.includes(leg.key) ? 'x' : 'z',
          sign = 'aw'.includes(leg.key) ? -1 : 1;
        const t = await p.evaluate(() => qa.time);
        await hold(
          leg.key,
          ([axis, sign, target, id, t]) =>
            qa.busted ||
            qa.time - t > 1.5 ||
            sign * (qa.player[axis] - target) >= 0 ||
            qa.nearestCar() === qa.cars[id],
          [axis, sign, leg[axis], id, t],
          3500,
          true
        );
      }
      throw Error('Unable to reach vehicle ' + id);
    }
    async function shelter() {
      await key('e');
      await wait(() => !!qa.inside);
      await wait(() => !qa.alert, 55000);
      await key('e');
      await wait(() => !qa.inside);
      await check();
    }
    async function release() {
      await p.locator('#release').click();
      const saved = await p.snapshot();
      assert.ok(!saved.busted && !saved.pursuit && !saved.alert);
    }
    async function fare() {
      await key('j');
      await p.locator('[data-job=fare]').click();
    }
    async function incident(escape) {
      await hold('s', () => !!qa.alert, null, 2500);
      if (escape) {
        await key('f');
        await shelter();
        await key('f');
        await hold('s', () => !!qa.alert, null, 2500);
      }
      await wait(() => !!qa.busted, 35000);
      await release();
      await check();
    }
    async function brake() {
      await hold('Shift', () => qa.busted || Math.abs(qa.vehicle.speed) < 0.13, null, 4000);
    }
    async function drive(k, z) {
      const sign = k === 's' ? 1 : -1;
      for (let attempt = 0; attempt < 8; attempt++) {
        const started = await p.evaluate(() => qa.time);
        await hold(
          k,
          ([target, sign, t]) =>
            qa.busted ||
            qa.alert ||
            sign * (qa.player.z - target) >= 0 ||
            (qa.time > t + 0.9 && Math.abs(qa.vehicle.speed) < 0.3) ||
            qa.time > t + 18,
          [z, sign, started],
          30000
        );
        await brake();
        const state = await status();
        if (state.wanted || state.busted) {
          await wait(() => !!qa.busted || !qa.alert, 35000);
          if ((await status()).busted) {
            await release();
            return false;
          }
          continue;
        }
        if (sign * (state.z - z) >= 0) return true;
        // Cross traffic yields to the player. Back out of the intersection
        // so the other vehicle can complete its turn before trying again.
        yields++;
        const traffic = await p.evaluate(() =>
          qa.traffic.filter(c => PC.dist(c, qa.player) < 8).map(c => [c.state, c.x, c.z, c.speed])
        );
        console.log('Yielding', elapsed(), state.z, traffic);
        const back = await p.evaluate(() => qa.time);
        await hold(
          k === 's' ? 'w' : 's',
          ([t, origin]) =>
            qa.busted || qa.alert || Math.abs(qa.player.z - origin) > 9 || qa.time > t + 3,
          [back, state.z]
        );
        await brake();
        await p.waitForTimeout(3000);
        if ((await status()).busted) {
          await release();
          return false;
        }
      }
      throw Error('Lane still obstructed after eight approaches');
    }
    async function returnVehicle(id) {
      const goal = id === 0 ? 32 : 26.5;
      const z = await p.evaluate(() => qa.player.z);
      if (z < goal - 1 && !(await drive('s', goal - 2))) return false;
      return true;
    }
    // After an unplanned collision, leave the station on foot and fetch the
    // stranded vehicle along the clear sidewalk. Never reset the world.
    async function retrieve(id) {
      for (let n = 0; n < 5; n++) {
        retrievals++;
        await board(id);
        if (await returnVehicle(id)) return;
      }
      throw Error('Unable to recover stranded vehicle');
    }
    async function ride(id) {
      await board(id);
      await fare();
      await key('e');
      assert.equal((await status()).job, 1);
      if (await drive('w', -29)) {
        const old = await status();
        await key('e');
        const paid = await status();
        assert.equal(paid.money, old.money + 180);
        assert.equal(paid.job, undefined);
        trips++;
        if (!(await returnVehicle(id))) await retrieve(id);
      } else await retrieve(id);
      await key('f');
      assert.equal((await status()).car, null);
      await check();
    }
    try {
      await key('f');
      await key('f');
      await hold('s', () => qa.nearestCar()?.id === 102, null, 1800, true);
      await key('f');
      assert.deepEqual(
        await p.evaluate(() => [
          qa.alert.level,
          qa.patrols.length,
          qa.cars.filter(v => v.acquired && v.cruiser).length,
        ]),
        [6, 6, 2]
      );
      await key('f');
      await shelter();
      await key('f');
      await incident(false);
      console.log(
        'Two takeovers, four to six stars, escape, new pursuit, arrest and release passed'
      );
      do {
        await ride(0);
        await ride(5);
        await board(11);
        // Backing into the obstruction shifts the cruiser a little each
        // cycle. Restore room to accelerate using the normal controls.
        if ((await status()).z < 34.74) {
          await hold('w', () => qa.vehicle.z >= 34.78, null, 4000);
          await brake();
        }
        await fare();
        await incident(true);
        cycles++;
        if (elapsed() < 150) console.log('completed cycle', cycles, elapsed(), await status());
      } while (elapsed() < seconds || (await p.evaluate(() => qa.time - stats.time)) < seconds);
      if (history.at(-1)?.simulation < seconds || elapsed() > (history.at(-1)?.elapsed || 0) + 1)
        await measure();
      await key('Escape');
      const saved = await p.snapshot(),
        live = await status();
      assert.equal(saved.money, live.money);
      assert.equal(saved.cars.length, 12);
      const copy = new Game(saved);
      const normalize = cars =>
        JSON.parse(JSON.stringify(cars.map(c => ({ ...c, lightsOff: !!c.lightsOff }))));
      assert.deepEqual(normalize(copy.save().cars), normalize(saved.cars));
      assert.deepEqual(require('./invariants.cjs')(copy, require('../src/collision.js'), true), []);
      assert.ok(saved.done.includes('fare') && !saved.alert && !saved.busted);
      const r = history.at(-1);
      assert.ok(r.highest === 6 && r.arrests >= cycles + 1 && r.escapes >= cycles + 1 && trips > 0);
      assert.ok(r.runs.car > 0 && r.runs.bike > 0 && r.runs.foot > 0 && r.runs.wanted > 0);
      assert.equal(digest(), sha);
      await p.verify();
      console.log(
        JSON.stringify({
          end: new Date().toISOString(),
          sha,
          trips,
          cycles,
          retrievals,
          yields,
          money: saved.money,
          ...timing(all),
        })
      );
      for (let i = 15; i <= history.length; i++) checkGrowth(history.slice(0, i));
    } catch (e) {
      console.error('At', elapsed(), await status());
      throw e;
    }
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
