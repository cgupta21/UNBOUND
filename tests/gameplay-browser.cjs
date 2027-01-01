const assert = require('node:assert/strict');
const { Game } = require('../src/world.js');

// Each scenario starts from a regular save. Drive it with the real event handlers,
// clock and frame loop, reading outcomes from the HUD and persisted game.
module.exports = async function gameplay(browser, url) {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const gain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function (...args) {
      const node = gain.apply(this, args);
      window.masterGain ??= node;
      return node;
    };
  });
  const key = k => page.keyboard.press(k);
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
  const start = async data => {
    await page.evaluate(s => localStorage.setItem('unbound-save-1', JSON.stringify(s)), data);
    await page.reload();
    await page.locator('#begin').click();
  };
  try {
    await page.goto(url);
    const s = new Game().save();
    Object.assign(s.player, { x: 80.2, z: 26, car: null });
    await start(s);
    await key('j');
    await page.locator('[data-job="vinyl"]').click();
    assert.match(await page.locator('#context').innerText(), /Collect the records/);
    await key('e');
    await key('Escape');
    const pickup = await snapshot();
    assert.equal(pickup.inside, null);
    assert.equal(pickup.job.stage, 1);
    await page.reload();
    await page.locator('#begin').click();
    assert.match(await page.locator('#context').innerText(), /Enter Bay Records/);
    await key('e');
    await key('Escape');
    assert.equal((await snapshot()).inside.id, 'vinylroom');
    console.log('Live courier pickup, reload and subsequent shop entry passed');

    Object.assign(s.player, { x: 14.3, z: 26, h: 0, car: 0 });
    Object.assign(s.cars[0], { x: 14.3, z: 26, h: 0 });
    await start(s);
    assert.equal((await snapshot()).player.x, 14.3);
    await page.keyboard.down('Space');
    await page.keyboard.down('w');
    await page.waitForTimeout(800);
    await page.keyboard.up('w');
    await page.keyboard.up('Space');
    await key('Escape');
    assert.equal((await snapshot()).player.z, 26);

    Object.assign(s.player, { x: -85, z: -211, h: 0, car: 7 });
    Object.assign(s.cars[7], { x: -85, z: -211, h: 0 });
    await start(s);
    await page.keyboard.down('w');
    await page.waitForTimeout(800);
    await page.keyboard.up('w');
    assert.equal(await page.locator('#speed').innerText(), '0');
    await key('Escape');
    const heli = s.cars.findIndex(c => c.heli);
    Object.assign(s.player, { x: -85, z: 49, h: 0, car: heli });
    Object.assign(s.cars[heli], { x: -85, z: 49, h: 0, alt: 15 });
    await start(s);
    await key('Escape');
    await page.locator('[data-ui=title]').click();
    await page.locator('#newGame').click();
    await page.locator('#walkStart').click();
    assert.equal((await snapshot()).player.car, heli);
    await page.waitForFunction(() =>
      document.querySelector('#notification').textContent.includes('Land before exiting')
    );
    await key('Escape');
    console.log('Live curbside recovery, held brake, sea boundary and flight exit guard passed');

    Object.assign(s.player, { x: -28, z: 70, h: 0, car: null });
    Object.assign(s.cars[heli], { x: -24, z: 49, alt: 0 });
    await start(s);
    await page.mouse.move(380, 260);
    await page.mouse.down();
    await page.mouse.move(500, 260, { steps: 4 });
    await page.mouse.up();
    await key('Escape');
    const turned = await snapshot();
    assert.ok(turned.look > 0.8 && turned.look < 1.3);
    await page.reload();
    await page.locator('#begin').click();
    assert.equal((await snapshot()).look, turned.look);
    await page.keyboard.down('Shift');
    await page.keyboard.down('w');
    await page.waitForFunction(() => document.querySelector('#gear').textContent === 'RUN');
    await page.waitForTimeout(650);
    await key('Escape');
    const paused = await snapshot();
    assert.ok(paused.player.x > turned.player.x + 0.5);
    await key('Escape');
    // A hardware repeat from the key held before pause must not resume motion.
    await page.keyboard.down('w');
    await page.waitForTimeout(500);
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
    await key('Escape');
    assert.deepEqual((await snapshot()).player, paused.player);
    await key('Escape');
    for (let i = 0; i < 3; i++) {
      await key('m');
      assert.ok(await page.locator('#mapFull').isVisible());
      await key('Escape');
      assert.equal(await page.locator('#mapFull').count(), 0);
    }
    await page.locator('#sound').click();
    assert.equal(await page.locator('#soundText').textContent(), 'Audio off');
    await page.locator('#sound').click();
    assert.equal(await page.locator('#soundText').textContent(), 'Audio on');
    // A background tab can lose its animation frames immediately. Check
    // the actual Web Audio graph synchronously during the visibility event.
    const levels = await page.evaluate(() => {
      const read = () => window.masterGain.gain.value;
      const before = read();
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const hidden = read();
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      return [before, hidden, read()];
    });
    assert.ok(levels[0] > 0 && levels[1] === 0 && levels[2] === levels[0]);
    assert.ok(await page.locator('#panel').isVisible());
    assert.deepEqual(errors, []);
    console.log(
      'Live mouse look, sprint, reload, pause repeat, map cleanup and audio controls passed'
    );
  } finally {
    await page.close();
  }
};
