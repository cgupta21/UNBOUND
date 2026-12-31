const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { digest, pageFor } = require('./release-helpers.cjs');
const { monitor, sample, round } = require('./stress-metrics.cjs');
const { packed, detour, curves, staggered } = require('./stress-fixtures.cjs');
const { fleet } = require('./navigation.cjs');
const { dist } = require('../src/world.js');
const assert = require('node:assert/strict');
(async () => {
  const sha = digest(),
    b = await chromium.launch({ channel: 'chromium' });
  console.log(sha, b.version());
  try {
    for (const [size, saturated] of [
      [100, false],
      [250, false],
      [500, false],
      [500, true],
    ]) {
      const s = packed(size, saturated);
      const local = s.cars.filter(c => dist(c, s.player) < 80).length;
      s.alert = 6;
      s.job = { id: 'fare', stage: 0 };
      const p = await pageFor(b),
        cdp = await p.context().newCDPSession(p);
      await p.startSave(s);
      const before = await p.snapshot();
      assert.equal(before.cars.length, size);
      assert.equal(before.pursuit.patrols.length, 6);
      assert.ok(Number.isFinite(before.pursuit.officer.x));
      await p.evaluate(monitor);
      const heapStart = round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576);
      const key = k => p.keyboard.press(k);
      await key('e');
      assert.equal((await p.snapshot()).inside.id, 'lobby');
      await p.waitForTimeout(500);
      await key('e');
      await p.keyboard.down('a');
      await p.waitForFunction(() => qa.player.x < 9.4);
      await p.keyboard.up('a');
      await key('f');
      await key('e');
      await p.waitForFunction(() => qa.job?.stage === 1, null, { timeout: 2000 });
      const ride = await p.evaluate(() => qa.player.car);
      await p.keyboard.down('w');
      await p.waitForTimeout(750);
      const blocked = await p.evaluate(() => ({ speed: qa.vehicle?.speed, z: qa.player.z }));
      assert.ok(blocked.speed < 0.1 && blocked.z > 34 && blocked.z < 35, JSON.stringify(blocked));
      await p.keyboard.up('w');
      await p.locator('#arrest').waitFor({ state: 'visible', timeout: 25000 });
      const capture = await p.evaluate(() => qa.time);
      await key('Enter');
      const released = await p.snapshot();
      assert.ok(released.money === 610 && !released.job && !released.busted && !released.alert);
      await p.keyboard.down('w');
      await p.waitForTimeout(2500);
      await p.keyboard.up('w');
      await p.keyboard.down('s');
      await p.waitForTimeout(2400);
      await p.keyboard.up('s');
      await key('Escape');
      const r = await sample(p, cdp, []);
      assert.equal(r.invalid + r.writeErrors + r.glError, 0);
      assert.deepEqual(r.interruptions, []);
      assert.equal(r.counts.traffic, 24);
      assert.equal(r.counts.cars, size);
      const saved = await p.snapshot();
      assert.deepEqual(
        saved.cars.filter((_, i) => i !== ride),
        before.cars.filter((_, i) => i !== ride)
      );
      await p.startSave();
      assert.deepEqual((await p.snapshot()).cars, saved.cars);
      await p.verify();
      await p.close();
      console.log(
        JSON.stringify({ size, saturated, local, heapStart, capture: round(capture), ...r })
      );
    }
    for (const [toe, layout] of [
      [0],
      [0.07],
      [undefined, {}],
      [undefined, curves[2]],
      [undefined, 'staggered'],
    ]) {
      const p = await pageFor(b),
        cdp = await p.context().newCDPSession(p);
      const scenario = fleet(
        500,
        toe,
        layout === 'staggered' ? staggered().s : layout && detour(layout)
      );
      await p.startSave(scenario);
      const before = await p.snapshot();
      assert.equal(before.cars.length, 500);
      for (const [i, v] of before.cars.entries()) assert.equal(dist(scenario.cars[i], v), 0);
      await p.evaluate(monitor);
      if (!layout) {
        await p.keyboard.down('Shift');
        await p.keyboard.down('w');
        await p.waitForFunction(() => qa.player.z <= -61.97, null, { timeout: 10000 });
        await p.keyboard.up('w');
        await p.keyboard.up('Shift');
        assert.ok(await p.evaluate(() => qa.alert?.level === 6 && qa.player.z > -62.6));
      } else {
        assert.equal(before.alert, 6);
        assert.equal(dist(before.player, scenario.player), 0);
        if (layout === 'staggered') {
          assert.equal(dist(before.pursuit.officer, scenario.pursuit.officer), 0);
          await p.waitForFunction(
            () => qa.officer?.nav?.complete && qa.officer.nav.boundaryPass > 0,
            null,
            { timeout: 6000 }
          );
        }
      }
      await p.locator('#arrest').waitFor({ state: 'visible', timeout: 20000 });
      const capture = await p.evaluate(() => qa.time);
      const r = await sample(p, cdp, []);
      assert.equal(r.invalid + r.writeErrors + r.glError, 0);
      assert.equal(r.arrests, 1);
      assert.equal((await p.snapshot()).busted.fine, 390);
      await p.startSave();
      assert.deepEqual((await p.snapshot()).cars, before.cars);
      await p.verify();
      await p.close();
      console.log(
        JSON.stringify({
          size: 500,
          toe,
          detour: layout === 'staggered' ? layout : layout && (layout.bend ? 'curved' : 'angled'),
          capture: round(capture),
          ...r,
        })
      );
    }
    assert.equal(digest(), sha);
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
