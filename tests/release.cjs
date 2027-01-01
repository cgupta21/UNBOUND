const assert = require('node:assert/strict');
const { Game } = require('../src/world.js');
const hudIssues = require('./hud-issues.cjs');
const { matrix, pageFor } = require('./release-helpers.cjs');

async function rotateDuringSprint(p) {
  const cdp = await p.context().newCDPSession(p);
  const touchPoints = [];
  const z = await p.evaluate(() => qa.player.z);
  for (const selector of ['#stick', '[data-hold=brake]']) {
    const b = await p.locator(selector).boundingBox();
    touchPoints.push({
      id: touchPoints.length + 1,
      x: b.x + b.width / 2,
      y: b.y + b.height * (selector === '#stick' ? 0.12 : 0.5),
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  }
  await p.waitForFunction(before => qa.player.z < before - 0.6 && gear.textContent === 'RUN', z);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForFunction(
    () => gear.textContent === 'WALK' && stick.style.getPropertyValue('--dy') === '0px'
  );
  const stopped = await p.evaluate(() => ({ ...qa.player }));
  await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(() => ({ ...qa.player })), stopped);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.setViewportSize({ width: 390, height: 844 });
  await cdp.detach();
  console.log('Live two-finger sprint released on rotation');
}

function seed(id, x, z) {
  const s = new Game().save();
  Object.assign(s.cars[id], { x, z, h: 0 });
  Object.assign(s.player, { x, z, h: 0, car: id });
  return s;
}

async function touchVehicles(p) {
  const cdp = await p.context().newCDPSession(p);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = async (selector, id, x = 0.5, y = 0.5) => {
    const b = await p.locator(selector).boundingBox();
    return { id, x: b.x + b.width * x, y: b.y + b.height * y };
  };
  for (const [id, x, z] of [
    [0, -28, 112],
    [5, -28, 112],
    [7, -85, 40],
    [9, -24, 49],
  ]) {
    await p.startSave(seed(id, x, z));
    const push = await point('#stick', 1, 0.72, 0.14);
    const hold = await point(id === 9 ? '[data-hold=rise]' : '[data-hold=brake]', 2);
    await send('touchStart', [push]);
    if (id !== 9) await p.waitForFunction(() => qa.vehicle.speed > 4 && qa.vehicle.h > 0.1);
    await send('touchStart', [push, hold]);
    if (id === 9)
      await p.waitForFunction(
        () => qa.vehicle.alt > 4 && qa.vehicle.speed > 3 && qa.vehicle.h > 0.3
      );
    else await p.waitForFunction(() => qa.vehicle.speed < 0.3, null, { timeout: 3500 });
    await send('touchCancel', []);
    await p.waitForFunction(() => stick.style.getPropertyValue('--dy') === '0px');
    const previous = await p.evaluate(() => ({ alt: qa.vehicle.alt, time: qa.time }));
    await send('touchStart', [await point('#stick', 3, 0.5, 0.14)]);
    await p.waitForFunction(t => qa.time > t + 0.45 && qa.vehicle.speed > 3, previous.time, {
      timeout: 3500,
    });
    await send('touchEnd', []);
    if (id === 9) assert.equal(await p.evaluate(() => qa.vehicle.alt), previous.alt);
    console.log('Live two-finger controls, cancellation and restart', id);
  }
  await cdp.detach();
}

async function fullscreen(p) {
  const support = await p.evaluate(
    () => !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen
  );
  if (!support) return 'unsupported';
  await p.evaluate(() => document.documentElement.requestFullscreen());
  await p.waitForFunction(() => document.fullscreenElement === document.documentElement);
  await p.waitForFunction(
    () => world.width === world.clientWidth && world.height === world.clientHeight
  );
  const time = await p.evaluate(() => qa.time);
  await p.waitForFunction(t => qa.time > t + 0.2, time);
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForFunction(() => !document.fullscreenElement);
  return 'entered, played, exited';
}

async function mobile(browser, engine) {
  const p = await pageFor(browser, {
    hasTouch: true,
    isMobile: engine !== 'firefox',
    viewport: { width: 390, height: 844 },
  });
  await p.locator('#newGame').tap();
  await p.locator('#driveStart').tap();
  await p.waitForFunction(() => !!window.qa);
  console.log('Touch fullscreen', await fullscreen(p));
  await p.locator('#touchLights').tap();
  assert.equal(await p.locator('#touchLights').getAttribute('aria-pressed'), 'false');
  await p.locator('#touch [data-cmd=car]').tap();
  assert.equal((await p.snapshot()).player.car, null);
  if (engine === 'chromium') await rotateDuringSprint(p);
  await p.locator('#touch [data-cmd=car]').tap();
  assert.equal((await p.snapshot()).player.car, 0);
  await p.locator('[data-cmd=pause]').tap();
  const frozen = await p.evaluate(() => qa.time);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForFunction(() => world.width === 844 && world.height === 390);
  assert.equal(await p.evaluate(() => qa.time), frozen);
  await p.locator('[data-ui=resume]').tap();
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [320, 568],
    [568, 320],
    [667, 375],
    [768, 1024],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForFunction(([w, h]) => world.width === w && world.height === h, [width, height]);
    const issues = await p.evaluate(hudIssues);
    assert.deepEqual(issues, [], width + 'x' + height + ' ' + issues.join(', '));
    await p.locator('#miniButton').tap();
    await p.locator('#closePanel').tap();
  }
  if (engine === 'chromium') await touchVehicles(p);
  await p.verify();
  console.log('Touch actions, paused rotation, six HUD sizes and map passed');
  await p.close();

  // Exercise the coarse-pointer DPR cap as well as the 1x layout matrix.
  const dense = await pageFor(browser, {
    hasTouch: true,
    isMobile: engine !== 'firefox',
    deviceScaleFactor: 3,
    viewport: { width: 390, height: 844 },
  });
  await dense.locator('#newGame').tap();
  await dense.locator('#driveStart').tap();
  await dense.waitForFunction(() => !!window.qa && world.width === 585 && world.height === 1266);
  await dense.locator('[data-cmd=pause]').tap();
  const paused = await dense.snapshot();
  await dense.evaluate(() => {
    window.loss = world.getContext('webgl').getExtension('WEBGL_lose_context');
    loss.loseContext();
  });
  await dense.locator('#error').waitFor({ state: 'visible' });
  await dense.setViewportSize({ width: 844, height: 390 });
  await dense.waitForTimeout(200);
  await dense.evaluate(() => loss.restoreContext());
  await dense.locator('#error').waitFor({ state: 'hidden' });
  await dense.waitForFunction(() => world.width === 1266 && world.height === 585);
  assert.deepEqual((await dense.snapshot()).player, paused.player);
  await dense.locator('[data-ui=resume]').tap();
  await dense.waitForFunction(t => qa.time > t + 0.2, await dense.evaluate(() => qa.time));
  assert.deepEqual(await dense.evaluate(hudIssues), []);
  await dense.verify();
  await dense.close();
  console.log('3x touch viewport, paused WebGL loss, rotation and recovery passed');
}

async function desktop(browser) {
  const p = await pageFor(browser);
  const key = k => p.keyboard.press(k),
    down = k => p.keyboard.down(k),
    up = k => p.keyboard.up(k);
  await p.locator('#newGame').click();
  await p.locator('#driveStart').click();
  await p.waitForFunction(() => !!window.qa);
  const audio = await p.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
  assert.equal(
    await p.locator('#soundText').textContent(),
    audio ? 'Audio on' : 'Audio unavailable'
  );
  assert.equal(await p.locator('#sound').isDisabled(), !audio);
  console.log('Audio', audio, 'fullscreen', await fullscreen(p));
  for (let i = 0; i < 2; i++) {
    await down('w');
    await p.waitForFunction(() => qa.vehicle.speed > 3);
    await p.evaluate(() => {
      window.loss = world.getContext('webgl').getExtension('WEBGL_lose_context');
      loss.loseContext();
    });
    await p.locator('#error').waitFor({ state: 'visible' });
    await up('w');
    await p.locator('[data-ui=resume]').waitFor();
    const paused = await p.snapshot();
    await p.waitForTimeout(200);
    await p.evaluate(() => loss.restoreContext());
    await p.locator('#error').waitFor({ state: 'hidden' });
    assert.ok(
      await p.evaluate(() => {
        const gl = world.getContext('webgl');
        return !gl.isContextLost() && !!gl.getParameter(gl.CURRENT_PROGRAM) && gl.getError() === 0;
      })
    );
    assert.deepEqual(await p.evaluate(() => ({ ...qa.player })), paused.player);
    await key('Escape');
    await down('w');
    await p.waitForFunction(z => qa.player.z < z - 1, paused.player.z);
    await up('w');
  }
  console.log('Two WebGL recoveries and resumed driving passed');
  await p.startSave(seed(0, 3.25, 38));
  await key('j');
  await p.locator('[data-job=fare]').click();
  await key('e');
  await key('Escape');
  assert.equal((await p.snapshot()).job.stage, 1);
  await p.startSave();
  assert.equal(await p.locator('#jobTitle').innerText(), 'Drop off Sol');
  await down('w');
  await p.waitForFunction(() => qa.player.z < -28);
  await up('w');
  await down('Space');
  await p.waitForFunction(() => qa.vehicle.speed < 0.4);
  await up('Space');
  await key('e');
  await key('Escape');
  const paid = await p.snapshot();
  console.log('Fare', paid.money, paid.player.z);
  assert.equal(paid.money, 180);
  assert.ok(paid.done.includes('fare') && !paid.job);
  await p.startSave();
  assert.equal((await p.snapshot()).money, 180);
  // One continuous run from on foot to payout, while actively pursued.
  const delivery = seed(0, 3.25, 38);
  Object.assign(delivery.player, { car: null, x: 1.15 });
  delivery.alert = 1;
  await p.startSave(delivery);
  await key('j');
  await p.locator('[data-job=fare]').click();
  await key('f');
  await key('e');
  assert.ok(await p.evaluate(() => qa.sol.state === 'riding' && qa.alert && qa.vehicle.id === 0));
  await down('w');
  await p.waitForFunction(() => qa.player.z < -28);
  await up('w');
  await down('Space');
  await p.waitForFunction(() => qa.vehicle.speed < 0.4);
  await up('Space');
  await key('e');
  assert.ok(
    await p.evaluate(() => qa.done.includes('fare') && qa.money === 180 && !qa.job && !qa.busted)
  );
  console.log('Uninterrupted fare with boarding, pursuit and payout passed');
  for (const [id, x, z] of [
    [0, -28, 112],
    [5, -28, 112],
    [7, -85, 40],
    [9, -24, 49],
  ]) {
    // Compare identical inputs with and without the brake. A passive coast
    // reaches the same final speed but must fail both stopping limits.
    async function measure(braking) {
      await p.startSave(seed(id, x, z));
      if (id === 9) {
        await down('Space');
        await p.waitForFunction(() => qa.vehicle.alt > 6);
        await up('Space');
        await key('f');
        assert.equal(await p.evaluate(() => qa.player.car), 9);
      }
      await down('w');
      await p.waitForFunction(() => qa.vehicle.speed > 4);
      await down('d');
      await p.waitForFunction(() => qa.vehicle.h > 0.3);
      await up('d');
      await up('w');
      const before = await p.evaluate(() => ({
        x: qa.player.x,
        z: qa.player.z,
        speed: qa.vehicle.speed,
        time: qa.time,
      }));
      if (braking) await down('Shift');
      await p.waitForFunction(() => qa.vehicle.speed < 0.4);
      if (braking) await up('Shift');
      return p.evaluate(
        before => ({
          seconds: qa.time - before.time,
          distance: PC.dist(before, qa.player),
          initialSpeed: before.speed,
        }),
        before
      );
    }
    const coast = await measure(false),
      braked = await measure(true);
    const limit = id === 9 ? 0.85 : 0.65;
    assert.ok(
      braked.seconds < 1.45 && braked.seconds < coast.seconds * limit,
      JSON.stringify({ coast, braked })
    );
    assert.ok(
      braked.distance / braked.initialSpeed < (limit * coast.distance) / coast.initialSpeed
    );
    console.log('Stop vs coast', id, braked, coast);
    if (id === 9) {
      await down('c');
      await p.waitForFunction(() => qa.vehicle.alt === 0);
      await up('c');
    }
    if (id !== 7) {
      await key('f');
      assert.equal((await p.snapshot()).player.car, null);
      await key('f');
      assert.equal((await p.snapshot()).player.car, id);
    }
    console.log('Vehicle', id, 'passed');
  }
  await p.startSave(seed(7, -85, -211));
  await down('w');
  await p.waitForTimeout(650);
  await up('w');
  assert.deepEqual(await p.evaluate(() => [qa.player.z, qa.vehicle.speed]), [-211, 0]);
  const crime = seed(0, 9.5, 35.5);
  crime.money = 200;
  await p.startSave(crime);
  await down('w');
  await p.waitForFunction(() => qa.alert?.level === 2);
  await up('w');
  await p.waitForFunction(() => qa.patrols.length >= 2);
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 60000 });
  assert.match(await p.locator('#arrestInfo').innerText(), /130/);
  await p.startSave();
  await p.locator('#release').click();
  const released = await p.snapshot();
  assert.deepEqual(
    [released.money, released.alert, released.pursuit, released.busted],
    [70, 0, null, null]
  );
  console.log('Sea boundary, pedestrian collision, pursuit, arrest reload, release passed');
  const chase = seed(0, 3.25, 120);
  chase.alert = 2;
  await p.startSave(chase);
  await p.waitForFunction(() => qa.alert?.level === 2 && qa.patrols.length >= 2);
  await down('w');
  await p.waitForFunction(() => qa.player.z < 29);
  await down('d');
  await p.waitForFunction(() => qa.vehicle.h > 1.32);
  await up('d');
  // Steer down the eastbound lane. Account for the steering decay after keyup.
  const limit = Date.now() + 40000;
  let steering = '',
    searched = false;
  while (Date.now() < limit) {
    const state = await p.evaluate(() => ({
      h: qa.vehicle?.h,
      steer: qa.vehicle?.steer,
      z: qa.player.z,
      level: qa.alert?.level,
      seen: qa.alert?.seen,
      busted: !!qa.busted,
    }));
    assert.ok(!state.busted);
    if (!state.level) break;
    if (state.level === 1 && !state.seen) searched = true;
    const error = Math.PI / 2 + Math.atan2(3.25 - state.z, 25) - state.h - state.steer * 0.186;
    const turn = Math.abs(error) < 0.055 ? '' : error > 0 ? 'd' : 'a';
    if (turn !== steering) {
      if (steering) await up(steering);
      if (turn) await down(turn);
      steering = turn;
    }
    await p.waitForTimeout(45);
  }
  if (steering) await up(steering);
  assert.ok(searched);
  assert.ok(
    await p.evaluate(
      () =>
        !qa.alert && !qa.busted && qa.player.x > 200 && qa.player.x < 410 && qa.vehicle.speed > 10
    ),
    'Must escape in motion after turning across several intersections'
  );
  await up('w');
  await key('Escape');
  const escaped = await p.snapshot();
  assert.equal(escaped.pursuit, null);
  assert.ok(escaped.player.x > 200);
  console.log('Driving escape 2 -> 1 -> clear after turn at', escaped.player);
  await p.startSave({ v: 1, money: 200, player: { x: 62.7, z: 22, h: 0, car: null } });
  await key('f');
  const theft = await p.snapshot();
  assert.ok(theft.cars[theft.player.car].cruiser);
  const range = s =>
    Math.hypot(s.player.x - s.pursuit.patrols[0].x, s.player.z - s.pursuit.patrols[0].z);
  await down('w');
  await p.waitForFunction(() => Number(speed.textContent) >= 48);
  await up('w');
  await p.waitForFunction(() => Number(speed.textContent) < 8);
  await key('f');
  const exit = await p.snapshot();
  assert.equal(exit.player.car, null);
  assert.ok(range(exit) < range(theft) - 8);
  await down('w');
  await p.locator('#arrest').waitFor({ state: 'visible', timeout: 60000 });
  await up('w');
  await key('Enter');
  assert.equal((await p.snapshot()).money, 135);
  console.log('Cruiser to foot pursuit, arrest and release', range(theft), range(exit));
  await p.verify();
  await p.close();
}
matrix(async (browser, engine) => {
  await require('./recovery-browser.cjs')(browser);
  await mobile(browser, engine);
  await desktop(browser);
});
