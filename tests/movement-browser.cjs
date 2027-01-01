const assert = require('node:assert/strict');
const { matrix, pageFor } = require('./release-helpers.cjs');

// Observe the real simulation at fixed-step boundaries. This also catches a
// duplicate launch hidden between two renders on software WebGL.
async function trace(p) {
  await p.evaluate(() => {
    const tick = qa.tick;
    window.steps = [];
    qa.tick = function (...args) {
      tick.apply(this, args);
      const m = this.motion;
      steps.push({
        h: m.height,
        air: m.air,
        vy: m.vy,
        land: m.land,
        x: this.player.x,
        z: this.player.z,
        swim: this.swimming,
      });
    };
  });
}

matrix(async (browser, engine) => {
  const p = await pageFor(browser);
  try {
    await p.locator('#newGame').click();
    await p.locator('#walkStart').click();
    await p.waitForFunction(() => window.qa && !qa.vehicle);
    const start = await p.snapshot();
    await trace(p);
    await p.keyboard.down('Space');
    await p.waitForFunction(() => steps.some(s => s.land > 0) && !qa.motion.land);
    await p.keyboard.down('Space'); // Repeated keydown, still held.
    await p.waitForFunction(() => steps.length > 195);
    await p.keyboard.up('Space');
    const steps = await p.evaluate(() => window.steps);
    assert.equal(steps.filter((s, i) => s.air && !steps[i - 1]?.air).length, 1);
    assert.ok(Math.max(...steps.map(s => s.h)) > 0.92);
    assert.ok(steps.every(s => s.h >= 0 && s.x === start.player.x && s.z === start.player.z));
    await p.keyboard.down('Shift');
    await p.keyboard.down('a');
    await p.keyboard.press('Space');
    await p.waitForFunction(() => qa.swimming && qa.player.x < -44);
    await p.keyboard.up('a');
    await p.keyboard.up('Shift');
    await p.waitForFunction(() => gear.innerText === 'SWIM');
    await p.keyboard.press('Space');
    assert.equal(await p.evaluate(() => qa.motion.air), false);
    await p.keyboard.press('Escape');
    const saved = await p.snapshot();
    assert.ok(saved.coastX < -42.5);
    await p.reload();
    await p.locator('#begin').click();
    await p.waitForFunction(() => window.qa && qa.swimming);
    assert.equal(await p.evaluate(() => qa.player.x), saved.coastX);
    await p.keyboard.down('d');
    await p.waitForFunction(() => qa.player.x > -40);
    await p.keyboard.up('d');
    await p.waitForFunction(() => gear.innerText === 'WALK');
    await p.verify();
    console.log(engine, 'keyboard jump, swim, save and shore OK');
  } finally {
    await p.close();
  }
  const touch = await pageFor(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    await touch.locator('#newGame').tap();
    await touch.locator('#walkStart').tap();
    await touch.waitForFunction(() => window.qa && !qa.vehicle);
    await trace(touch);
    const jump = touch.locator('#touchJump');
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [320, 568],
    ]) {
      await touch.setViewportSize({ width, height });
      const r = await jump.boundingBox();
      assert.ok(
        r && r.height >= 44 && r.width >= 44 && r.x + r.width <= width && r.y + r.height <= height
      );
      assert.ok(
        await jump.evaluate(el => {
          const r = el.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
        })
      );
      await touch.evaluate(() => {
        steps.length = 0;
      });
      await jump.tap();
      await touch.waitForFunction(() => steps.some(s => s.land > 0) && !qa.motion.land);
      assert.ok(await touch.evaluate(() => steps.some(s => s.h > 0.92)));
    }
    // Walk toward the jetty until the boat is in boarding range.
    await touch.keyboard.down('w');
    await touch.waitForFunction(() => qa.nearestCar()?.boat);
    await touch.keyboard.up('w');
    await touch.locator('#touch [data-cmd=car]').tap();
    await touch.waitForFunction(() => qa.vehicle?.boat);
    assert.ok(await jump.isHidden());
    await touch.locator('#touch [data-cmd=car]').tap();
    await jump.waitFor();
    await touch.verify();
    console.log(engine, 'touch jump, three layouts and boat transitions OK');
  } finally {
    await touch.close();
  }
});
