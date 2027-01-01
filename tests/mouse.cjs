const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    ...(process.env.CI || process.env.UNBOUND_BROWSER === 'chromium'
      ? {}
      : { channel: process.env.UNBOUND_BROWSER || 'msedge' }),
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    for (const [kind, x, z] of [
      ['car', 1.15, 48],
      ['bike', 7.7, 48],
      ['boat', -38, 44],
      ['heli', -26.1, 49],
    ]) {
      const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        let frame, t;
        window.requestAnimationFrame = cb => ((frame = cb), 1);
        window.advance = n => {
          t = Math.max(performance.now(), t || 0);
          while (n--) frame((t += 100));
        };
      });
      const url =
        process.env.UNBOUND_URL || pathToFileURL(path.resolve(__dirname, '../UNBOUND.html')).href;
      await page.goto(url);
      assert.ok(await page.locator('#error').isHidden());
      await page.locator('#newGame').click();
      await page.locator('#driveStart').click();
      const seed = await page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
      Object.assign(seed.player, { car: null, x, z, h: 0 });
      await page.addInitScript(
        s => localStorage.setItem('unbound-save-1', JSON.stringify(s)),
        seed
      );
      await page.reload();
      await page.locator('#begin').click();
      await page.keyboard.press('f');
      async function state() {
        await page.keyboard.press('Escape');
        const p = await page.evaluate(
          () => JSON.parse(localStorage.getItem('unbound-save-1')).player
        );
        await page.keyboard.press('Escape');
        return p;
      }
      const start = await state();
      assert.equal(start.car, { car: 0, bike: 5, boat: 7, heli: seed.cars.length - 1 }[kind], kind);
      if (kind === 'heli') {
        await page.keyboard.down('Space');
        await page.evaluate(() => advance(10));
        await page.keyboard.up('Space');
      }
      // 1. Moving cursor to the left without activating mouse steering must not turn left; W alone drives straight.
      await page.mouse.move(100, 320);
      await page.keyboard.down('w');
      await page.evaluate(() => advance(7));
      await page.keyboard.up('w');
      let now = await state();
      assert.ok(
        Math.abs(now.h - start.h) < 1e-6,
        kind + ' W alone with left cursor drifted: ' + now.h
      );
      assert.ok(Math.hypot(now.x - start.x, now.z - start.z) > 0.05);
      // 2. Keyboard steering (A/D and ArrowLeft/ArrowRight) is symmetric and returns to neutral.
      let previous = now;
      for (const [leftKey, rightKey] of [
        ['a', 'd'],
        ['ArrowLeft', 'ArrowRight'],
      ]) {
        await page.keyboard.down('w');
        await page.keyboard.down(leftKey);
        await page.evaluate(() => advance(4));
        await page.keyboard.up(leftKey);
        await page.keyboard.up('w');
        now = await state();
        assert.ok(previous.h - now.h > 0.015, kind + ' ' + leftKey + ' left turn');
        previous = now;
        await page.keyboard.down('w');
        await page.keyboard.down(rightKey);
        await page.evaluate(() => advance(4));
        await page.keyboard.up(rightKey);
        await page.keyboard.up('w');
        now = await state();
        assert.ok(now.h - previous.h > 0.015, kind + ' ' + rightKey + ' right turn');
        previous = now;
      }
      // 3. Explicitly activated optional mouse steering (drag) steers both directions and stops on mouse up.
      for (const direction of [1, -1]) {
        await page.keyboard.down('w');
        await page.mouse.move(450, 320);
        await page.mouse.down();
        await page.mouse.move(450 + 210 * direction, 320);
        await page.evaluate(() => advance(7));
        await page.mouse.up();
        await page.keyboard.up('w');
        now = await state();
        assert.ok(
          (now.h - previous.h) * direction > 0.025,
          kind + ' heading ' + previous.h + ' -> ' + now.h
        );
        assert.ok(Math.hypot(now.x - previous.x, now.z - previous.z) > 0.05);
        previous = now;
      }
      await page.mouse.move(460, 320);
      await page.keyboard.down('w');
      await page.evaluate(() => advance(5));
      const centered = await state();
      await page.keyboard.down('w');
      await page.evaluate(() => advance(3));
      await page.keyboard.up('w');
      assert.ok(Math.abs((await state()).h - centered.h) < 0.025, kind + ' centered heading');
      // 4. Keyboard steering takes priority over active left mouse steering.
      previous = await state();
      await page.mouse.move(450, 320);
      await page.mouse.down();
      await page.mouse.move(150, 320);
      await page.keyboard.down('w');
      await page.keyboard.down('d');
      await page.evaluate(() => advance(7));
      await page.keyboard.up('d');
      await page.keyboard.up('w');
      await page.mouse.up();
      now = await state();
      assert.ok(now.h - previous.h > 0.025, kind + ' D must override active left mouse steer');
      // 5. Stale mouse steering is cleared on pause, pointercancel, window blur, and vehicle exit/entry.
      await page.evaluate(() => advance(8));
      for (const resetEvent of ['pause', 'pointercancel', 'blur', 'exit']) {
        if (resetEvent === 'exit' && kind === 'heli') continue;
        await page.mouse.move(450, 320);
        await page.mouse.down();
        await page.mouse.move(150, 320);
        if (resetEvent === 'pause') {
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await page.mouse.up();
        } else if (resetEvent === 'pointercancel') {
          await page.evaluate(() =>
            document
              .getElementById('world')
              .dispatchEvent(
                new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })
              )
          );
          await page.mouse.up();
        } else if (resetEvent === 'blur') {
          await page.evaluate(() => window.dispatchEvent(new Event('blur')));
          await page.locator('[data-ui="resume"]').click();
          await page.mouse.up();
        } else {
          await page.keyboard.press('f');
          await page.keyboard.press('f');
          await page.mouse.up();
        }
        const beforeStraight = await state();
        await page.keyboard.down('w');
        await page.evaluate(() => advance(6));
        await page.keyboard.up('w');
        const afterStraight = await state();
        assert.ok(
          Math.abs(afterStraight.h - beforeStraight.h) < 0.025,
          kind + ' stale mouseSteer after ' + resetEvent
        );
      }
      assert.deepEqual(errors, []);
      console.log(kind + ' mouse steering passed');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
