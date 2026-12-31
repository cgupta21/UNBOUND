const { matrix, pageFor } = require('./release-helpers.cjs'),
  assert = require('node:assert/strict'),
  { Game, dist, allowed } = require('../src/world.js');
function state(id, x, z, alt, alert) {
  const s = new Game().save();
  Object.assign(s.cars[id], { x, z, h: 0, alt });
  Object.assign(s.player, { x, z, h: 0, car: id });
  s.alert = alert;
  s.money = 500;
  return s;
}
matrix(async browser => {
  const p = await pageFor(browser);
  p.setDefaultTimeout(17000);
  const start = async s => {
    await p.startSave(s);
    await p.waitForFunction(() => qa.time > 0.1);
  };
  const key = k => p.keyboard.press(k),
    save = async () => {
      await key('Escape');
      return p.snapshot();
    };
  const ar = state(9, -28, 20, 2, 1);
  Object.assign(ar.cars[0], { x: -24, z: 49 });
  await start(ar);
  await p.locator('#arrest').waitFor({ state: 'visible' });
  const caught = await p.snapshot();
  assert.ok(
    caught.busted &&
      caught.money === 435 &&
      caught.cars[9].alt === 0 &&
      allowed(caught.cars[9], 1.5) &&
      dist(caught.cars[9], caught.cars[0]) > 3.4
  );
  await p.startSave();
  await p.locator('#release').click();
  assert.deepEqual((await p.snapshot()).cars[9], caught.cars[9]);
  console.log(
    'M-03 arrested, recovered, reloaded and released',
    caught.cars[9].x,
    caught.cars[9].z
  );
  await start(state(9, -22.35, -88, 10, 0));
  await p.keyboard.down('c');
  await p.waitForFunction(t => qa.time > t + 2, await p.evaluate(() => qa.time));
  await p.keyboard.up('c');
  const site = await save();
  assert.equal(site.cars[9].alt, 4);
  console.log('M-04 landing clearance', site.cars[9].alt);
  const sea = state(7, -70, 12, undefined, 2);
  Object.assign(sea.cars[8], { x: -79, z: 28, h: 0 });
  await start(sea);
  await p.locator('#arrest').waitFor({ state: 'visible' });
  const marine = await p.snapshot();
  assert.ok(marine.busted && marine.money === 370);
  console.log('M-05 marine capture beyond mooring', marine.money);
  const block = state(7, -47, 40, undefined, 0);
  Object.assign(block.cars[8], { x: -44, z: 40, h: 0 });
  await start(block);
  await key('f');
  assert.equal((await save()).player.car, 7);
  console.log('M-07 blocked shore exit');
  const job = state(0, 3.25, 38, undefined, 0);
  job.job = { id: 'fare', stage: 1, passengerCar: 9 };
  await start(job);
  assert.equal((await p.snapshot()).job.stage, 0);
  await key('e');
  const recovered = await save();
  assert.equal(recovered.job.passengerCar, 0);
  assert.equal(recovered.money, 500);
  console.log('M-08 valid second pickup');
  await p.verify();
  await p.close();
});
