const assert = require('node:assert/strict');
const { matrix, pageFor } = require('./release-helpers.cjs');
matrix(async browser => {
  for (const corrupt of [false, true]) {
    // Each test gets its own ephemeral browser store. Use the real engine quota.
    const p = await pageFor(browser),
      raw = corrupt ? '{"v":1,"cars":[' : JSON.stringify({ v: 1, money: 812 });
    const filled = await p.evaluate(raw => {
      localStorage.setItem('unbound-save-1', raw);
      let size = 0,
        failures = 0;
      for (let step = 262144; step >= 1; step = Math.floor(step / 2)) {
        while (size < 32 * 1024 * 1024) {
          try {
            localStorage.setItem('fill-' + size, 'x'.repeat(step));
            size += step;
          } catch (e) {
            if (e.name !== 'QuotaExceededError') throw e;
            failures++;
            break;
          }
        }
      }
      return { size, failures };
    }, raw);
    assert.ok(filled.failures > 0 && filled.size > 0);
    await p.reload();
    if (corrupt) await p.locator('#newGame').click();
    await p.locator(corrupt ? '#driveStart' : '#begin').click();
    const primary = () => p.evaluate(() => localStorage.getItem('unbound-save-1'));
    const warning = () => p.locator('#saveWarning').textContent();
    await p.keyboard.press('j');
    await p.locator('[data-job=fare]').click();
    await p.waitForTimeout(4750);
    assert.match(await warning(), /not saved/i);
    assert.equal(await primary(), raw);
    await p.keyboard.press('Escape');
    const archive = p.locator('[data-ui=archive]');
    if (corrupt) {
      await archive.click();
      assert.equal(await primary(), raw);
      assert.ok(await archive.isVisible());
    }
    await p.evaluate(() => {
      for (const k of Object.keys(localStorage))
        if (k.startsWith('fill-')) localStorage.removeItem(k);
    });
    if (corrupt) await archive.click();
    else {
      await p.keyboard.press('Escape');
      await p.keyboard.press('Escape');
    }
    const stored = await p.snapshot();
    assert.equal(stored.job.id, 'fare');
    assert.equal(await warning(), '');
    if (corrupt)
      assert.equal(
        await p.evaluate(() =>
          localStorage.getItem(Object.keys(localStorage).find(k => k.includes('-backup-')))
        ),
        raw
      );
    else assert.equal(stored.money, 812);
    await p.startSave();
    assert.deepEqual(await p.evaluate(() => [qa.money, qa.job.id]), [stored.money, 'fare']);
    await p.verify();
    await p.close();
    console.log('PASS quota', corrupt ? 'unreadable' : 'valid', filled);
  }
});
