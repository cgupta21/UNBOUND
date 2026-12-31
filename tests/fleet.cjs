const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    ...(process.env.CI || process.env.UNBOUND_BROWSER === 'chromium'
      ? {}
      : { channel: process.env.UNBOUND_BROWSER || 'msedge' }),
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const { pageFor } = require('./release-helpers.cjs');
    const { Game } = require('../src/world.js');
    const p = await pageFor(
      browser,
      { viewport: { width: 960, height: 580 } },
      process.env.UNBOUND_URL
    );
    const dir = path.join(__dirname, '../chase-captures');
    fs.mkdirSync(dir, { recursive: true });
    const state = () =>
      p.evaluate(() => {
        const pos = ({ id, x, z }) => ({ id, x, z });
        return {
          stars: qa.alert?.level,
          time: qa.time,
          player: pos(qa.player),
          roadblocks: qa.patrols.filter(c => c.state === 'blocking').length,
          cruiser: qa.patrols.filter(c => c.state !== 'blocking').map(pos),
          helicopter: qa.air ? [pos(qa.air)] : [],
          boat: qa.marine.map(pos),
        };
      });
    const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    for (const [car, x, z] of [
      [0, 3.25, 100],
      [7, -80, 40],
    ]) {
      const seed = new Game().save();
      Object.assign(seed.cars[car], { x, z, h: 0 });
      Object.assign(seed.player, { car, x, z, h: 0 });
      seed.alert = 6;
      await p.startSave(seed);
      await p.waitForFunction(() => qa.air && (!qa.vehicle.boat || qa.marine.length === 2));
      const before = await state();
      await p.keyboard.down('w');
      await p.waitForFunction(t => qa.time > t + 1.4, before.time);
      await p.keyboard.up('w');
      const after = await state();
      assert.equal(after.stars, 6);
      assert.ok(after.roadblocks >= 1);
      assert.ok(distance(before.player, after.player) > 5);
      for (const kind of car === 7 ? ['boat'] : ['cruiser', 'helicopter']) {
        const gains = before[kind].map(u => {
          const next = after[kind].find(v => v.id === u.id);
          assert.ok(next);
          return distance(u, before.player) - distance(next, before.player);
        });
        console.log(kind, 'meters closed on original position', gains);
        assert.ok(gains.some(gain => gain > 4));
        await p.screenshot({ path: path.join(dir, kind + '.jpg'), quality: 92 });
      }
      await p.verify();
    }
    await p.close();
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
