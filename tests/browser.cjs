// Run with UNBOUND_PLAYWRIGHT pointing at a Playwright installation if it is not on NODE_PATH.
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createServer } = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = pathToFileURL(path.resolve(__dirname, '../UNBOUND.html')).href;
const captures = process.env.UNBOUND_CAPTURES || os.tmpdir();

async function testBrowserRecovery(browser) {
  const page = await browser.newPage({ viewport: { width: 800, height: 520 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.addInitScript(() => {
      let frame;
      let time;
      window.requestAnimationFrame = cb => ((frame = cb), 1);
      window.advance = n => {
        time = Math.max(time || 0, performance.now());
        while (n--) frame((time += 100));
      };
      window.blockedSaves = 0;
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.blockSaves && key === 'unbound-save-1') {
          window.blockedSaves++;
          throw new DOMException('Test storage unavailable', 'QuotaExceededError');
        }
        return setItem.call(this, key, value);
      };
      const resume = AudioContext.prototype.resume;
      const suspend = AudioContext.prototype.suspend;
      AudioContext.prototype.resume = function () {
        window.recoveryAudio = this;
        return resume.call(this);
      };
      AudioContext.prototype.suspend = function () {
        if (window.rejectAudioToggle)
          return Promise.reject(new DOMException('Test audio unavailable', 'InvalidStateError'));
        return suspend.call(this);
      };
    });
    await page.goto(url);
    await page.locator('#newGame').click();
    await page.locator('#walkStart').click();
    await page.waitForFunction(() => window.recoveryAudio?.state === 'running');
    await page.evaluate(() => (window.rejectAudioToggle = true));
    await page.locator('#sound').click();
    await page.evaluate(() => window.advance(2));
    assert.equal(await page.locator('#soundText').textContent(), 'Audio on');
    assert.match(await page.locator('#notification').textContent(), /Audio unavailable/);
    const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
    const initial = await snapshot();
    await page.keyboard.down('w');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.up('w');
    await page.evaluate(() => window.advance(5));
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Escape');
    assert.ok((await snapshot()).player.z < initial.player.z - 0.5);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.advance(50));

    await page.keyboard.press('j');
    await page.evaluate(() => (window.blockSaves = true));
    await page.locator('[data-job="vinyl"]').click();
    await page.evaluate(() => window.advance(5));
    assert.equal(await page.evaluate(() => window.blockedSaves), 1);
    assert.equal((await snapshot()).job, null);
    await page.evaluate(() => {
      window.blockSaves = false;
      window.advance(50);
    });
    assert.equal((await snapshot()).job.id, 'vinyl');
    await page.keyboard.press('Escape');
    assert.match(await page.locator('#panelBody').innerText(), /Progress saved/);
    await page.keyboard.press('Escape');

    await page.evaluate(async () => {
      const canvas = document.querySelector('#world');
      const gl = canvas.getContext('webgl');
      const before = gl.getParameter(gl.CURRENT_PROGRAM);
      const extension = gl.getExtension('WEBGL_lose_context');
      if (!extension) throw new Error('Test requires WEBGL_lose_context');
      const lost = new Promise(resolve =>
        canvas.addEventListener('webglcontextlost', resolve, { once: true })
      );
      const timeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Timed out waiting for WebGL recovery')), 8000)
      );
      extension.loseContext();
      await Promise.race([lost, timeout]);
      if (document.querySelector('#error').hidden) throw new Error('Missing context-loss status');
      const restored = new Promise(resolve =>
        canvas.addEventListener('webglcontextrestored', resolve, { once: true })
      );
      setTimeout(() => extension.restoreContext(), 0);
      await Promise.race([restored, timeout]);
      const after = gl.getParameter(gl.CURRENT_PROGRAM);
      if (!after || after === before || gl.getError() !== gl.NO_ERROR)
        throw new Error('WebGL scene was not rebuilt');
    });
    assert.ok(await page.locator('#error').isHidden());
    assert.equal(await page.locator('#panelTitle').textContent(), 'Paused');
    await page.locator('[data-ui="resume"]').click();
    const restored = await snapshot();
    await page.keyboard.down('w');
    await page.evaluate(() => window.advance(5));
    await page.keyboard.up('w');
    await page.keyboard.press('Escape');
    assert.ok((await snapshot()).player.z < restored.player.z - 0.5);

    await page.evaluate(() => {
      const key = 'unbound-save-1';
      const newer = JSON.parse(localStorage.getItem(key));
      newer.money = 900;
      localStorage.setItem(key, JSON.stringify(newer));
    });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.equal((await snapshot()).money, 900);
    assert.match(await page.locator('#panelBody').innerText(), /Saving is unavailable/);
    assert.deepEqual(errors, []);
    console.log(
      'Alternate keys, storage retry, stale-save guard, and restored WebGL gameplay passed'
    );
  } finally {
    await page.close();
  }
}

async function testStaleTab(browser) {
  const html = fs.readFileSync(path.resolve(__dirname, '../UNBOUND.html'));
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(request.url === '/' ? html : '<title>Navigation complete</title>');
  });
  const context = await browser.newContext();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    await context.addInitScript(() => {
      window.requestAnimationFrame = () => 1;
    });
    const older = await context.newPage();
    await older.goto(origin);
    await older.locator('#newGame').click();
    await older.locator('#driveStart').click();
    await older.keyboard.press('Escape');

    const writer = await context.newPage();
    await writer.goto(origin);
    await writer.locator('#begin').click();
    await writer.locator('#jobCard').click();
    await writer.locator('[data-job="vinyl"]').click();
    await writer.keyboard.press('Escape');
    const snapshot = page => page.evaluate(() => localStorage.getItem('unbound-save-1'));
    const newer = await snapshot(writer);
    assert.equal(JSON.parse(newer).job.id, 'vinyl');

    await older.bringToFront();
    await older.locator('[data-ui="resume"]').click();
    await older.keyboard.press('Escape');
    assert.match(await older.locator('#panelBody').innerText(), /Saving is unavailable/);
    assert.equal(await snapshot(older), newer);
    await older.goto(origin + '/away');
    assert.equal(await snapshot(writer), newer);
    console.log('A stale same-origin tab preserved the newer contract on pause and navigation');
  } finally {
    try {
      await context.close();
    } finally {
      if (server.listening)
        await new Promise((resolve, reject) =>
          server.close(error => (error ? reject(error) : resolve()))
        );
    }
  }
}

// Use a normal save beside the roaming cruiser. The real frame loop, keyboard,
// HUD and save manager drive and observe the entire chase.
async function livePoliceChase(browser) {
  const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
  const range = s =>
    Math.hypot(s.player.x - s.pursuit.patrols[0].x, s.player.z - s.pursuit.patrols[0].z);
  try {
    await page.addInitScript(() =>
      localStorage.setItem(
        'unbound-save-1',
        JSON.stringify({
          v: 1,
          money: 200,
          player: { x: 62.7, z: 22, h: 0, car: null },
        })
      )
    );
    await page.goto(url);
    await page.locator('#begin').click();
    await page.keyboard.press('f');
    const theft = await saved();
    assert.ok(theft.cars[theft.player.car].cruiser);
    assert.equal(theft.alert, 1);
    assert.ok(range(theft) < 95);
    await page.keyboard.down('w');
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) >= 48);
    await page.keyboard.up('w');
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) < 8);
    await page.keyboard.press('f');
    const exit = await saved();
    assert.equal(exit.player.car, null);
    assert.ok(exit.player.z > theft.player.z + 15);
    assert.ok(range(exit) < range(theft) - 8);
    assert.match(await page.locator('#alertState').innerText(), /WANTED/);
    await page.keyboard.down('w');
    await page.locator('#arrest').waitFor({ state: 'visible', timeout: 60000 });
    await page.keyboard.up('w');
    assert.ok(await page.locator('#alertState').isHidden());
    assert.match(await page.locator('#arrestInfo').innerText(), /\$65/);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.ok(await page.locator('#veil').isHidden());
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#arrest').isHidden());
    const released = await saved();
    assert.equal(released.money, 135);
    assert.equal(released.alert, 0);
    assert.equal(released.pursuit, null);
    assert.equal(released.busted, null);
    assert.equal(released.player.car, null);
    assert.deepEqual(errors, []);
    console.log(
      'Live cruiser theft, drive, foot pursuit, arrest and release passed. Cruiser distances at theft and exit:',
      range(theft),
      range(exit)
    );
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    ...(process.env.CI || process.env.UNBOUND_BROWSER === 'chromium'
      ? {}
      : { channel: process.env.UNBOUND_BROWSER || 'msedge' }),
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    await livePoliceChase(browser);
    await require('./gameplay-browser.cjs')(browser, url);
    await testBrowserRecovery(browser);
    await testStaleTab(browser);
    const context = await browser.newContext({
      viewport: { width: 1240, height: 760 },
      deviceScaleFactor: 1,
    });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(() => {
      let frame;
      window.requestAnimationFrame = cb => ((frame = cb), 1);
      window.stepGame = seconds => {
        window.qaTime ??= performance.now();
        for (let i = 0; i < Math.ceil(seconds * 10); i++) {
          window.qaTime += 100;
          frame(window.qaTime);
        }
      };
    });
    await p.goto(url);
    assert.equal(await p.locator('#error').innerText(), '');
    const step = t => p.evaluate(t => window.stepGame(t), t);
    const press = k => p.keyboard.press(k);
    const hold = async (k, t) => {
      await p.keyboard.down(k);
      await step(t);
      await p.keyboard.up(k);
    };
    const shot = name => p.screenshot({ path: path.join(captures, 'unbound-' + name + '.png') });
    await step(0.1);
    await shot('title');
    await p.getByText('Controls', { exact: true }).first().click();
    assert.equal(await p.locator('#panelTitle').innerText(), 'Controls');
    await press('Escape');
    await p.locator('#newGame').click();
    await p.locator('#driveStart').click();
    await step(0.2);
    await shot('drive');
    await press('j');
    await p.locator('[data-job="fare"]').click();
    await step(0.1);
    assert.equal(await p.locator('#jobTitle').innerText(), 'Pick up Sol');
    await hold('w', 1.8);
    await hold('Space', 1.6);
    await press('e');
    await step(0.2);
    assert.equal(await p.locator('#jobTitle').innerText(), 'Drop off Sol');
    await hold('w', 4.1);
    await hold('Space', 1.6);
    await press('e');
    await step(0.2);
    // The exact stop depends on traffic. Save and inspect the position through the regular pause menu.
    await press('Escape');
    let s = await p.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
    console.log(
      'Passenger drive',
      JSON.stringify({ player: s.player, money: s.money, job: s.job })
    );
    await press('Escape');
    if (s.job) {
      const delta = s.player.z + 38,
        k = delta > 0 ? 'w' : 's',
        seconds = Math.sqrt((Math.abs(delta) * 2) / (delta > 0 ? 8.5 : 5.5)) * 0.87;
      await hold(k, seconds);
      await hold('Space', 1.8);
      await press('e');
      await step(0.2);
    }
    assert.equal(await p.locator('#money').innerText(), '$180');
    await press('f');
    await step(0.2);
    assert.equal(await p.locator('#unit').innerText(), 'ON FOOT');
    await shot('walk');
    await press('f');
    await step(0.2);
    assert.equal(await p.locator('#unit').innerText(), 'KM/H');
    await press('m');
    await p.locator('#mapFull').click({ position: { x: 135, y: 140 } });
    await shot('map');
    await press('Escape');
    await press('j');
    await p.locator('[data-job="vinyl"]').click();
    await step(0.2);
    await press('Escape');
    await p.reload();
    await p.locator('#begin').click();
    await step(0.2);
    const resumed = await p.evaluate(() => {
      const save = JSON.parse(localStorage.getItem('unbound-save-1'));
      return [
        document.body.classList.contains('live'),
        save?.money,
        save?.job?.id,
        document.getElementById('money').innerText,
      ];
    });
    assert.deepEqual(resumed, [true, 180, 'vinyl', '$180'], JSON.stringify({ resumed, errors }));
    assert.equal(await p.locator('#jobTitle').innerText(), 'Collect the records');
    assert.equal(await p.locator('#soundText').innerText(), 'Audio on');
    await p.locator('#sound').click();
    await press('j');
    await p.locator('[data-ui="cancel"]').click();
    await step(0.2);
    assert.equal(await p.locator('#jobTitle').innerText(), 'Available jobs');
    await press('Escape');
    await p.evaluate(() => {
      const k = 'unbound-save-1',
        s = JSON.parse(localStorage.getItem(k));
      s.player = { x: 7.7, z: 48, h: 0, car: null, walk: 0 };
      localStorage.setItem(k, JSON.stringify(s));
    });
    // Navigate through a fresh page so the outgoing page's final autosave cannot override the fixture.
    const bike = await p.context().newPage();
    await bike.goto(url);
    await bike.locator('#begin').click();
    await bike.keyboard.press('f');
    await bike.keyboard.down('w');
    await bike.waitForTimeout(1200);
    await bike.keyboard.up('w');
    await bike.keyboard.press('Escape');
    const riding = await bike.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
    assert.equal(riding.player.car, 5);
    assert.ok(riding.player.z < 48);
    await bike.keyboard.press('Escape');
    await bike.locator('.topbuttons [data-cmd="car"]').click();
    await bike.waitForFunction(() => document.querySelector('#unit').textContent === 'ON FOOT');
    await bike.close();
    assert.deepEqual(errors, []);
    console.log('Desktop browser playthrough and motorcycle mounting, riding and exit passed');
    const coast = await browser.newPage({ viewport: { width: 980, height: 680 } });
    await coast.goto(url);
    await coast.locator('#newGame').click();
    await coast.locator('#walkStart').click();
    await coast.keyboard.down('ArrowUp');
    await coast.waitForTimeout(1200);
    await coast.keyboard.up('ArrowUp');
    await coast.keyboard.press('Escape');
    const foot = await coast.evaluate(
      () => JSON.parse(localStorage.getItem('unbound-save-1')).player
    );
    assert.equal(foot.car, null);
    assert.ok(foot.z < 47.8);
    await coast.keyboard.press('Escape');
    await coast.keyboard.press('Enter');
    await coast.waitForFunction(() => document.querySelector('#unit').textContent === 'KM/H');
    await coast.keyboard.down('ArrowUp');
    await coast.waitForTimeout(1000);
    await coast.keyboard.up('ArrowUp');
    await coast.keyboard.press('Escape');
    const sailing = await coast.evaluate(
      () => JSON.parse(localStorage.getItem('unbound-save-1')).player
    );
    assert.equal(sailing.car, 7);
    assert.ok(sailing.z < 44);
    await coast.keyboard.press('Escape');
    await coast.keyboard.press('Enter');
    await coast.waitForFunction(() => document.querySelector('#unit').textContent === 'ON FOOT');
    await coast.close();
    console.log('Start on foot, arrow-key walking, boating and shore exit passed');
    const lobby = await browser.newPage({ viewport: { width: 1024, height: 700 } });
    lobby.on('pageerror', e => errors.push(e.message));
    await lobby.goto(url);
    await lobby.locator('#newGame').click();
    await lobby.locator('#driveStart').click();
    await lobby.keyboard.press('Escape');
    const hotelSave = await lobby.evaluate(() =>
      JSON.parse(localStorage.getItem('unbound-save-1'))
    );
    Object.assign(hotelSave.player, { car: null, x: 12.3, z: 34, h: Math.PI / 2 });
    await lobby.addInitScript(s => {
      if (!sessionStorage.hotelFixture) {
        localStorage.setItem('unbound-save-1', JSON.stringify(s));
        sessionStorage.hotelFixture = '1';
      }
    }, hotelSave);
    await lobby.reload();
    await lobby.locator('#begin').click();
    await lobby.keyboard.press('e');
    await lobby.waitForFunction(
      () => document.querySelector('#district').textContent === 'Palma Hotel'
    );
    await lobby.keyboard.down('ArrowUp');
    await lobby.waitForFunction(() =>
      document.querySelector('#context').textContent.includes('Talk to Alma')
    );
    await lobby.keyboard.up('ArrowUp');
    await lobby.keyboard.press('e');
    await lobby.locator('[data-job="guestlist"]').click();
    await lobby.keyboard.press('Escape');
    const lobbySave = await lobby.evaluate(() =>
      JSON.parse(localStorage.getItem('unbound-save-1'))
    );
    assert.equal(lobbySave.inside.id, 'lobby');
    assert.ok(lobbySave.inside.z < 0);
    assert.equal(lobbySave.job.id, 'guestlist');
    await lobby.reload();
    await lobby.locator('#begin').click();
    await lobby.keyboard.down('s');
    await lobby.waitForFunction(() =>
      document.querySelector('#context').textContent.includes('Exit to street')
    );
    await lobby.keyboard.up('s');
    await lobby.keyboard.press('e');
    await lobby.waitForFunction(() =>
      document.querySelector('#context').textContent.includes('Enter Palma Hotel')
    );
    await lobby.close();
    console.log(
      'Hotel doorway, continuous walking, NPC mission acceptance, indoor reload and sidewalk exit passed'
    );
    const pursuit = await browser.newPage({ viewport: { width: 800, height: 520 } });
    await pursuit.addInitScript(() => {
      localStorage.setItem(
        'unbound-save-1',
        JSON.stringify({
          v: 1,
          money: 200,
          player: { x: 9.5, z: 35.5, h: 0, car: 0 },
          cars: [{ x: 9.5, z: 35.5, h: 0 }],
        })
      );
      let cb,
        t = performance.now();
      window.requestAnimationFrame = f => ((cb = f), 1);
      window.advance = ticks => {
        for (let i = 0; i < ticks; i++) cb((t += 100));
      };
    });
    await pursuit.goto(url);
    await pursuit.locator('#begin').click();
    await pursuit.keyboard.down('w');
    await pursuit.evaluate(() => window.advance(16));
    await pursuit.keyboard.up('w');
    assert.match(await pursuit.locator('#alertState').innerText(), /WANTED/);
    await pursuit.evaluate(() => window.advance(180));
    assert.ok(await pursuit.locator('#arrest').isVisible());
    assert.match(await pursuit.locator('#arrestInfo').innerText(), /130/);
    assert.equal(await pursuit.evaluate(() => document.activeElement.id), 'release');
    await pursuit.keyboard.press('Enter');
    assert.ok(await pursuit.locator('#arrest').isHidden());
    await pursuit.close();
    console.log('NPC collision, WANTED, police capture, BUSTED and release passed');
    const escape = await browser.newPage({ viewport: { width: 720, height: 450 } });
    await escape.addInitScript(() => {
      const loc = { x: 3.25, z: 120, h: 0 };
      localStorage.setItem(
        'unbound-save-1',
        JSON.stringify({ v: 1, alert: 2, player: { ...loc, car: 0 }, cars: [loc] })
      );
      const original = AudioContext.prototype.createOscillator;
      window.sources = [];
      AudioContext.prototype.createOscillator = function () {
        window.audioCtx = this;
        const osc = original.call(this);
        window.sources.push(osc);
        return osc;
      };
      let cb,
        t = performance.now();
      window.requestAnimationFrame = f => ((cb = f), 1);
      window.advance = n => {
        for (let i = 0; i < n; i++) cb((t += 100));
      };
    });
    await escape.goto(url);
    await escape.locator('#begin').click();
    await escape.waitForFunction(() => window.audioCtx?.state === 'running');
    await escape.evaluate(() => window.advance(4));
    await escape.waitForFunction(
      () =>
        window.sources.filter(
          o => o.type === 'triangle' && o.frequency.value > 450 && o.frequency.value < 1100
        ).length === 2
    );
    assert.equal(
      await escape.evaluate(
        () =>
          window.sources.filter(
            o => o.type === 'triangle' && o.frequency.value > 450 && o.frequency.value < 1100
          ).length
      ),
      2
    );
    await escape.keyboard.down('w');
    await escape.evaluate(() => window.advance(136));
    assert.match(await escape.locator('#alertState').innerText(), /^★ SEARCHING/);
    await escape.evaluate(() => window.advance(77));
    await escape.keyboard.up('w');
    assert.ok(await escape.locator('#alertState').isHidden());
    assert.match(await escape.locator('#notification').innerText(), /Escaped/);
    assert.ok(await escape.locator('#arrest').isHidden());
    await escape.close();
    console.log('Two patrol siren voices, driving escape, stepwise star loss and all-clear passed');
    const trafficWorld = new (require('../src/world.js').Game)();
    for (const bike of [false, true])
      for (const witnessed of [false, true]) {
        const npc = trafficWorld.traffic.find(c => !c.patrol && !!c.bike === bike);
        const page = await browser.newPage({ viewport: { width: 800, height: 540 } });
        await page.addInitScript(
          ({ x, z }) => {
            if (!localStorage.getItem('unbound-save-1'))
              localStorage.setItem(
                'unbound-save-1',
                JSON.stringify({ v: 1, player: { x: x + 2.4, z, h: 0, car: null } })
              );
            let callback,
              t = performance.now();
            window.requestAnimationFrame = f => ((callback = f), 1);
            window.step = n => {
              for (let i = 0; i < n; i++) callback((t += 100));
            };
          },
          { x: npc.x, z: npc.z }
        );
        await page.goto(url);
        await page.locator('#newGame').click();
        await page.locator('#walkStart').click();
        await page.evaluate(() => window.step(3));
        // Set up a nearby observer before input, keeping takeover, visibility and dispatch on the live game path.
        if (witnessed)
          await page.evaluate(() => {
            const original = PC.Game.prototype.toggleCar;
            PC.Game.prototype.toggleCar = function () {
              const v = this.nearestCar();
              Object.assign(this.patrol, { x: v.x, z: v.z - 12, h: Math.PI });
              PC.Game.prototype.toggleCar = original;
              return original.call(this);
            };
          });
        await page.keyboard.press(bike ? 'Enter' : 'f');
        assert.match(
          await page.locator('#notification').innerText(),
          bike ? /back my bike/ : /my car/
        );
        assert.equal(await page.locator('#alertState').isVisible(), witnessed);
        if (witnessed)
          assert.match(await page.locator('#notification').innerText(), /Police witnessed/);
        await page.keyboard.down('w');
        await page.evaluate(() => window.step(13));
        await page.keyboard.up('w');
        await page.keyboard.press('Escape');
        const snapshot = () =>
          page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
        let snapshot1 = await snapshot();
        const vehicle = snapshot1.cars[snapshot1.player.car];
        assert.ok(vehicle.acquired);
        assert.equal(vehicle.bike, bike);
        assert.ok(Math.abs(vehicle.z - npc.z) > 2);
        await page.reload();
        await page.locator('#begin').click();
        await page.locator('.topbuttons [data-cmd="car"]').click();
        await page.evaluate(() => window.step(2));
        assert.equal(await page.locator('#unit').innerText(), 'ON FOOT');
        await page.locator('.topbuttons [data-cmd="car"]').click();
        assert.equal((await snapshot()).player.car, snapshot1.player.car);
        await page.close();
      }
    console.log(
      'NPC car and ridden motorcycle takeover, driving, reload, exit and re-entry passed'
    );
    for (const room of require('../src/world.js').rooms.filter(r =>
      ['mall', 'arcade'].includes(r.id)
    )) {
      const page = await browser.newPage({ viewport: { width: 850, height: 550 } });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(
        ({ x, z }) => {
          localStorage.setItem(
            'unbound-save-1',
            JSON.stringify({ v: 1, player: { x, z, h: 0, car: null } })
          );
          let cb,
            t = performance.now();
          window.requestAnimationFrame = f => ((cb = f), 1);
          window.step = n => {
            for (let i = 0; i < n; i++) cb((t += 100));
          };
        },
        { x: room.x, z: room.z }
      );
      await page.goto(url);
      await page.locator('#newGame').click();
      await page.locator('#walkStart').click();
      await page.keyboard.press('e');
      await page.keyboard.down('ArrowUp');
      await page.evaluate(() => window.step(18));
      await page.keyboard.up('ArrowUp');
      await page.keyboard.press('e');
      assert.equal(await page.locator('#panelTitle').innerText(), room.host);
      await page.locator('[data-job="' + room.job + '"]').click();
      await page.keyboard.press('Escape');
      const state = await page.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
      assert.equal(state.inside.id, room.id);
      assert.equal(state.job.id, room.job);
      await page.close();
    }
    console.log(
      'Both eastern district interiors, NPC conversations and new mission acceptances passed'
    );
    for (const outcome of ['escape', 'capture']) {
      const seaPage = await browser.newPage({ viewport: { width: 800, height: 500 } });
      seaPage.on('pageerror', e => errors.push(e.message));
      const testGame = new (require('../src/world.js').Game)(),
        loc = { x: -97, z: 100, h: 0 };
      Object.assign(testGame.cars[7], loc);
      Object.assign(testGame.player, loc, { car: 7 });
      testGame.money = 390;
      testGame.startPursuit(4, testGame.player);
      await seaPage.addInitScript(save => {
        localStorage.setItem('unbound-save-1', JSON.stringify(save));
        let cb,
          t = performance.now();
        window.requestAnimationFrame = f => ((cb = f), 1);
        window.advance = n => {
          for (let i = 0; i < n; i++) cb((t += 100));
        };
      }, testGame.save());
      await seaPage.goto(url);
      await seaPage.locator('#begin').click();
      await seaPage.keyboard.down('w');
      await seaPage.evaluate(() => window.advance(15));
      assert.match(await seaPage.locator('#alertState').innerText(), /★★★★ WANTED · AIR · MARINE/);
      if (outcome === 'escape') {
        const stages = [];
        for (let i = 0; i < 20; i++) {
          await seaPage.evaluate(() => window.advance(20));
          const hud = seaPage.locator('#alertState');
          if (await hud.isHidden()) break;
          const stars = ((await hud.innerText()).match(/★/g) || []).length;
          if (stages.at(-1) !== stars) stages.push(stars);
        }
        await seaPage.keyboard.up('w');
        assert.deepEqual(stages, [4, 3, 2, 1]);
        assert.ok(await seaPage.locator('#alertState').isHidden());
        assert.match(await seaPage.locator('#notification').innerText(), /Escaped/);
        assert.ok(await seaPage.locator('#arrest').isHidden());
      } else {
        await seaPage.keyboard.up('w');
        await seaPage.keyboard.down('Space');
        await seaPage.evaluate(() => window.advance(90));
        await seaPage.keyboard.up('Space');
        assert.ok(await seaPage.locator('#arrest').isVisible());
        assert.match(await seaPage.locator('#arrestInfo').innerText(), /260/);
        await seaPage.locator('#release').click();
        assert.equal(await seaPage.locator('#unit').innerText(), 'ON FOOT');
      }
      await seaPage.close();
      console.log('Four-star airborne and offshore pursuit browser outcome:', outcome);
    }
    for (const scenario of ['fly', 'dock', 'intercept']) {
      const pg = await browser.newPage({ viewport: { width: 830, height: 510 } });
      pg.on('pageerror', e => errors.push(e.message));
      const g = new (require('../src/world.js').Game)();
      if (scenario === 'intercept') {
        Object.assign(g.player, { x: -95, z: 110, h: 0, car: 7 });
        Object.assign(g.cars[7], { x: -95, z: 110, h: 0 });
        g.startPursuit(2, g.player);
        g.supportTick(0);
        Object.assign(g.marine[0], { x: -99, z: 111 });
      } else
        Object.assign(g.player, {
          x: scenario === 'fly' ? -26 : -39,
          z: scenario === 'fly' ? 49 : 64,
          h: 0,
          car: null,
        });
      await pg.addInitScript(save => {
        localStorage.setItem('unbound-save-1', JSON.stringify(save));
        let cb,
          t = performance.now();
        window.requestAnimationFrame = f => ((cb = f), 1);
        window.step = n => {
          for (let i = 0; i < n; i++) cb((t += 100));
        };
      }, g.save());
      await pg.goto(url);
      await pg.locator('#begin').click();
      const hold = async (key, n) => {
        await pg.keyboard.down(key);
        await pg.evaluate(n => window.step(n), n);
        await pg.keyboard.up(key);
      };
      await pg.keyboard.press('f');
      if (scenario === 'fly') {
        await hold('Space', 17);
        assert.match(await pg.locator('#gear').innerText(), /1[0-9] m/);
        await hold('w', 8);
        await pg.keyboard.press('f');
        assert.match(await pg.locator('#notification').innerText(), /Land before exiting/);
        await hold('c', 31);
        assert.equal(await pg.locator('#gear').innerText(), '0 m');
        await pg.keyboard.press('f');
        await pg.evaluate(() => window.step(2));
        assert.equal(await pg.locator('#unit').innerText(), 'ON FOOT');
      } else {
        assert.match(await pg.locator('#notification').innerText(), /Police launch taken/);
        await hold('w', 15);
        await pg.keyboard.press('Escape');
        const saved = await pg.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
        const v = saved.cars[saved.player.car];
        assert.ok(v.policeBoat && v.boat);
        assert.ok(v.z < (scenario === 'dock' ? 64 : 111) - 3);
      }
      await pg.close();
      console.log('Player vehicle browser check passed:', scenario);
    }
    const m = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    m.on('pageerror', e => errors.push(e.message));
    await m.goto(url);
    await m.locator('#newGame').tap();
    await m.locator('#driveStart').tap();
    await m.locator('#touch [data-cmd="car"]').tap();
    await m.waitForFunction(() => document.querySelector('#unit').textContent === 'ON FOOT');
    await m.locator('#miniButton').tap();
    assert.equal(await m.locator('#panelTitle').innerText(), 'City map');
    await m.locator('#closePanel').tap();
    assert.deepEqual(errors, []);
    console.log('Touch layout, vehicle exit and city map passed');
  } finally {
    await browser.close();
  }
}
main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
