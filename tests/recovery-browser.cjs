const assert = require('node:assert/strict');
const { matrix, pageFor } = require('./release-helpers.cjs');
const hudIssues = require('./hud-issues.cjs');
const { Game } = require('../src/world.js');

async function checks(browser) {
  const failures = [];
  async function test(name, fn, options = {}) {
    const p = await pageFor(browser, options);
    try {
      await fn(p);
      await p.verify();
      console.log('PASS', name);
    } catch (error) {
      console.error('FAIL', name, error.message.slice(0, 300));
      failures.push(name);
    } finally {
      await p.close();
    }
  }
  const warning = p => p.evaluate(() => document.querySelector('#saveWarning')?.innerText || '');
  await test('H-01 blocked saves survive new notices and clear on successful retry', async p => {
    await p.evaluate(() => {
      const set = Storage.prototype.setItem;
      window.block = true;
      Storage.prototype.setItem = function (...args) {
        if (window.block) throw new DOMException('full', 'QuotaExceededError');
        return set.apply(this, args);
      };
    });
    await p.locator('#newGame').click();
    await p.locator('#walkStart').click();
    await p.keyboard.press('j');
    await p.locator('[data-job=buoy]').click();
    await p.waitForTimeout(4200);
    assert.match(await warning(p), /not saved/i);
    await p.evaluate(() => (window.block = false));
    await p.keyboard.press('Escape');
    assert.equal((await p.snapshot()).job.id, 'buoy');
    await p.keyboard.press('Escape');
    assert.equal(await warning(p), '');
  });
  await test('H-01 a newer tab is protected and the conflict remains visible', async p => {
    await p.evaluate(() =>
      localStorage.setItem('unbound-save-1', JSON.stringify({ v: 1, money: 875 }))
    );
    await p.locator('#newGame').click();
    await p.locator('#skylineStart').click();
    await p.keyboard.press('f');
    assert.equal((await p.snapshot()).money, 875);
    assert.match(await warning(p), /another tab/i);
  });
  for (const raw of ['{"v":1,"money":310,"cars":[', '{"v":2,"money":310}']) {
    await test('H-02 original protected until archived ' + raw, async p => {
      await p.evaluate(raw => localStorage.setItem('unbound-save-1', raw), raw);
      await p.reload();
      await p.locator('#newGame').click();
      await p.locator('#driveStart').click();
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => localStorage.getItem('unbound-save-1')), raw);
      assert.match(await warning(p), /unreadable|unsupported/i);
      await p.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.includes('-backup-')) {
            Storage.prototype.setItem = write;
            throw new DOMException('full', 'QuotaExceededError');
          }
          return write.call(this, key, value);
        };
      });
      await p.locator('[data-ui=archive]').click();
      assert.equal(await p.evaluate(() => localStorage.getItem('unbound-save-1')), raw);
      assert.match(await warning(p), /not saved/i);
      assert.ok(await p.locator('[data-ui=archive]').isVisible());
      await p.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'unbound-save-1') {
            Storage.prototype.setItem = write;
            throw new DOMException('full', 'QuotaExceededError');
          }
          return write.call(this, key, value);
        };
      });
      await p.locator('[data-ui=archive]').click();
      assert.equal(await p.evaluate(() => localStorage.getItem('unbound-save-1')), raw);
      await p.locator('[data-ui=archive]').click();
      assert.equal(
        await p.evaluate(
          () => Object.keys(localStorage).filter(k => k.startsWith('unbound-save-1-backup-')).length
        ),
        1
      );
      assert.ok(
        await p.evaluate(
          raw =>
            Object.keys(localStorage).some(
              k => k.startsWith('unbound-save-1-backup-') && localStorage.getItem(k) === raw
            ),
          raw
        )
      );
      assert.equal((await p.snapshot()).v, 1);
      assert.equal(await warning(p), '');
    });
  }
  await test('H-03 the hotel still offers shelter on foot during a fare', async p => {
    await p.startSave({
      v: 1,
      player: { x: 14.3, z: 34, h: 0, car: null },
      money: 500,
      alert: 1,
      job: { id: 'fare', stage: 0 },
    });
    assert.match(await p.locator('#context').innerText(), /Enter Palma Hotel/);
    await p.keyboard.press('e');
    assert.equal((await p.snapshot()).inside.id, 'lobby');
    await p.waitForFunction(() => !qa.alert && !qa.busted);
    assert.deepEqual(await p.evaluate(() => [qa.money, qa.job.id, qa.job.stage]), [500, 'fare', 0]);
  });
  await test('M-02 title preview leaves the restored roadblock timer untouched', async p => {
    const g = new Game();
    g.startPursuit(3, g.player);
    const s = g.save();
    assert.ok(s.pursuit.patrols[2].blockTime > 0);
    await p.evaluate(s => localStorage.setItem('unbound-save-1', JSON.stringify(s)), s);
    await p.reload();
    await p.waitForTimeout(1600);
    await p.locator('#begin').click();
    assert.equal((await p.snapshot()).pursuit.patrols[2].blockTime, s.pursuit.patrols[2].blockTime);
    await p.waitForFunction(() => qa.patrols[2].blockTime < 17.8);
  });
  await test(
    'L-01 job, notification and prompt share a narrow touch viewport',
    async p => {
      await p.evaluate(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('full', 'QuotaExceededError');
        };
      });
      await p.locator('#newGame').tap();
      await p.locator('#driveStart').tap();
      assert.match(await warning(p), /not saved/i);
      await p.locator('#jobCard').tap();
      await p.locator('[data-job=relay]').tap();
      await p.locator('#touch [data-cmd=car]').tap();
      for (const [width, height] of [
        [320, 480],
        [360, 540],
        [320, 568],
        [480, 320],
        [568, 320],
        [390, 844],
        [844, 390],
        [768, 1024],
      ]) {
        await p.setViewportSize({ width, height });
        await p.locator('#notification').waitFor();
        await p.locator('#context').waitFor();
        assert.deepEqual(await p.evaluate(hudIssues), [], width + 'x' + height);
      }
    },
    { hasTouch: true, viewport: { width: 320, height: 568 } }
  );
  assert.deepEqual(failures, []);
}
module.exports = checks;
if (require.main === module) matrix(checks);
