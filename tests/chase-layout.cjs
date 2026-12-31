const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url');
const { Game } = require('../src/world.js');
const hudIssues = require('./hud-issues.cjs');
(async () => {
  const b = await chromium.launch({
    ...(process.env.CI || process.env.UNBOUND_BROWSER === 'chromium'
      ? {}
      : { channel: process.env.UNBOUND_BROWSER || 'msedge' }),
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const type of ['car', 'boat', 'heli']) {
      const p = await b.newPage({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 320, height: 568 },
      });
      const seed = new Game().save();
      const id = type === 'car' ? 0 : seed.cars.findIndex(v => v[type]);
      Object.assign(seed.player, { car: id, x: seed.cars[id].x, z: seed.cars[id].z });
      seed.alert = 6;
      await p.addInitScript(s => {
        localStorage.setItem('unbound-save-1', JSON.stringify(s));
        let frame, time;
        window.requestAnimationFrame = cb => ((frame = cb), 1);
        window.showChaseFrame = () => {
          time = Math.max(time || 0, performance.now()) + 115;
          frame(time);
        };
      }, seed);
      await p.goto(
        process.env.UNBOUND_URL || pathToFileURL(path.resolve(__dirname, '../UNBOUND.html')).href
      );
      await p.locator('#begin').tap();
      await p.evaluate(() => window.showChaseFrame());
      assert.match(await p.locator('#alertState').innerText(), /^★★★★★★ .*AIR/);
      assert.equal(await p.locator('#gear').innerText(), type === 'heli' ? '0 m' : 'P');
      if (type === 'boat') assert.match(await p.locator('#alertState').innerText(), /MARINE/);
      for (const [width, height] of [
        [320, 568],
        [568, 320],
        [390, 844],
        [667, 375],
        [844, 390],
        [768, 1024],
      ]) {
        await p.setViewportSize({ width, height });
        await p.evaluate(() => window.showChaseFrame());
        const issues = await p.evaluate(hudIssues);
        console.log(type, width, height, issues);
        assert.deepEqual(issues, []);
        await p.locator('#miniButton').tap();
        assert.equal(await p.locator('#panelTitle').innerText(), 'City map');
        await p.locator('#closePanel').tap();
      }
      await p.close();
    }
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
