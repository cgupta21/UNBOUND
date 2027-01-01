const assert = require('node:assert/strict');
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { performance } = require('node:perf_hooks');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const output = x => console.log(JSON.stringify(x));
function instrumentation() {
  const s = {
    frames: 0,
    framesMs: [],
    ticks: 0,
    simulated: 0,
    minDt: 1,
    maxDt: 0,
    created: 0,
    deleted: 0,
    oscs: 0,
    ended: 0,
    peaks: {},
    board: 0,
    exit: 0,
    lost: 0,
    restored: 0,
    blur: 0,
    focus: 0,
  };
  window.audit = s;
  for (const [type, key] of [
    ['blur', 'blur'],
    ['focus', 'focus'],
    ['webglcontextlost', 'lost'],
    ['webglcontextrestored', 'restored'],
  ])
    window.addEventListener(type, () => s[key]++, true);
  const raf = window.requestAnimationFrame;
  let last = 0;
  window.requestAnimationFrame = cb =>
    raf.call(window, now => {
      s.frames++;
      if (last) s.framesMs.push(now - last);
      last = now;
      cb(now);
    });
  for (const name of ['createBuffer', 'deleteBuffer']) {
    const fn = WebGLRenderingContext.prototype[name];
    WebGLRenderingContext.prototype[name] = function (...args) {
      const r = fn.apply(this, args);
      if (name === 'createBuffer' && r) s.created++;
      if (name === 'deleteBuffer') s.deleted++;
      return r;
    };
  }
  const upload = WebGLRenderingContext.prototype.bufferData;
  WebGLRenderingContext.prototype.bufferData = function (target, data, ...rest) {
    s.bufferBytes = (s.bufferBytes || 0) + (data?.byteLength || 0);
    return upload.call(this, target, data, ...rest);
  };
  const osc = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function () {
    const node = osc.call(this);
    s.oscs++;
    node.addEventListener('ended', () => s.ended++, { once: true });
    return node;
  };
  // The application is the last classic script. Install the observer just before its first tick.
  const attach = () => {
    if (typeof PC === 'undefined') return;
    const tick = PC.Game.prototype.tick,
      toggle = PC.Game.prototype.toggleCar;
    PC.Game.prototype.tick = function (dt, ...args) {
      s.game = this;
      s.ticks++;
      s.simulated += dt;
      s.minDt = Math.min(s.minDt, dt);
      s.maxDt = Math.max(s.maxDt, dt);
      for (const key of ['traffic', 'people', 'cars', 'patrols', 'marine'])
        if (Array.isArray(this[key])) s.peaks[key] = Math.max(s.peaks[key] || 0, this[key].length);
      return tick.call(this, dt, ...args);
    };
    PC.Game.prototype.toggleCar = function (...args) {
      const old = this.player.car,
        r = toggle.apply(this, args);
      if (old !== this.player.car) s[this.player.car === null ? 'exit' : 'board']++;
      return r;
    };
  };
  document.addEventListener('DOMContentLoaded', attach, { once: true });
}
(async () => {
  const browser = await chromium.launch({
    channel: process.env.UNBOUND_BROWSER || 'chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const bcdp = await browser.newBrowserCDPSession();
  const c = await browser.newContext({
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 1,
  });
  await c.addInitScript(instrumentation);
  const p = await c.newPage(),
    errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('crash', () => errors.push('page crash'));
  const file = resolve(__dirname, '../UNBOUND.html');
  const url = pathToFileURL(file).href;
  const sha256 = require('node:crypto')
    .createHash('sha256')
    .update(require('node:fs').readFileSync(file))
    .digest('hex');
  output({ sha256 });
  const swaps = [];
  let cdp = await c.newCDPSession(p);
  const startPage = async () => {
    if (await p.locator('#begin').isVisible()) await p.locator('#begin').click();
    else {
      await p.locator('#newGame').click();
      await p.locator('#driveStart').click();
    }
    await p.waitForFunction(() => window.audit?.game);
  };
  const stats = async () => {
    const a = await p.evaluate(() => {
      const { game, framesMs, ...rest } = audit;
      const f = framesMs.splice(0).sort((a, b) => a - b);
      const gl = document.querySelector('#world').getContext('webgl');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ...rest,
        rangeFrames: f.length,
        p50: f[Math.floor(f.length * 0.5)] ?? null,
        p95: f[Math.floor(f.length * 0.95)] ?? null,
        p99: f[Math.floor(f.length * 0.99)] ?? null,
        renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        audioLabel: document.querySelector('#soundText').textContent,
        counts: Object.fromEntries(
          ['traffic', 'people', 'cars', 'patrols', 'marine']
            .filter(k => Array.isArray(game?.[k]))
            .map(k => [k, game[k].length])
        ),
        alert: game?.alert?.level,
        position: game && [game.player.x, game.player.z],
        car: game?.player.car,
      };
    });
    const heap = await cdp.send('Runtime.getHeapUsage');
    const processes = (await bcdp.send('SystemInfo.getProcessInfo')).processInfo;
    let rssMiB = null;
    try {
      const ids = processes.map(x => x.id).join(',');
      const out = require('node:child_process').execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          '(Get-Process -Id ' +
            ids +
            ' -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum',
        ],
        { encoding: 'utf8', timeout: 4000, windowsHide: true }
      );
      rssMiB = Number(out.trim()) / 1048576;
    } catch {}
    return { ...a, heap, processes, rssMiB };
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const closeDialog = async () => {
    if (await p.locator('#panel').isVisible()) await p.keyboard.press('Escape');
  };
  let lap = 0;
  try {
    await p.goto(url);
    await startPage();
    const from = performance.now();
    const sample = async label => {
      const s = { label, elapsed: (performance.now() - from) / 1000, ...(await stats()) };
      output(s);
    };
    await sample('start');
    const hw = await bcdp.send('SystemInfo.getInfo');
    output({ chrome: browser.version(), gpu: hw.gpu.devices, features: hw.gpu.featureStatus });
    let next = 60;
    while (performance.now() - from < 900000) {
      await p.keyboard.down('w');
      await wait(1800);
      await p.keyboard.down(lap % 2 ? 'a' : 'd');
      await wait(1100);
      await p.keyboard.up(lap % 2 ? 'a' : 'd');
      await wait(500);
      await p.keyboard.up('w');
      await p.keyboard.down(' ');
      await wait(850);
      await p.keyboard.up(' ');
      if (lap % 3 === 0) {
        await p.keyboard.press('f');
        await p.keyboard.press('f');
      }
      if (lap % 7 === 0) {
        await p.keyboard.press('Escape');
        await wait(700);
        await closeDialog();
      }
      if (lap % 11 === 5) {
        const other = await c.newPage();
        await other.bringToFront();
        await wait(400);
        await p.bringToFront();
        await other.close();
        await closeDialog();
      }
      if (lap % 13 === 6) {
        const level = (lap % 6) + 1;
        await p.evaluate(n => {
          const g = audit.game;
          if (!g.busted) g.startPursuit(n, g.player);
        }, level);
      }
      if (lap === 47) {
        await p.evaluate(() => {
          const g = audit.game;
          if (g.busted) return;
          const v = g.cars.find(c => c.boat);
          Object.assign(v, { x: -75, z: 45, h: 0, speed: 0 });
          Object.assign(g.player, { x: v.x, z: v.z, h: v.h, car: v.id });
          g.startPursuit(6, g.player);
        });
        swaps.push('offshore fixture');
      }
      if (lap === 110) {
        await p.evaluate(() => {
          const g = audit.game;
          if (g.busted) return;
          const v = g.cars.find(c => c.heli);
          Object.assign(v, { x: -24, z: 49, h: 0, speed: 0, alt: 18 });
          Object.assign(g.player, { x: v.x, z: v.z, h: v.h, car: v.id });
          g.startPursuit(5, g.player);
        });
        swaps.push('flight fixture');
      }
      if (await p.locator('#arrest').isVisible()) {
        const b = p.locator('#arrest button').first();
        await b.click();
        swaps.push('arrest');
      }
      const elapsed = (performance.now() - from) / 1000;
      if (elapsed >= next) {
        await sample('interval');
        next += 60;
      }
      if (elapsed >= 420 && !swaps.includes('reload')) {
        await sample('pre-reload');
        await closeDialog();
        await p.keyboard.press('Escape');
        const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
        await p.reload();
        await startPage();
        const loaded = await p.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
        assert.equal(loaded.money, saved.money);
        assert.equal(loaded.player.car, saved.player.car);
        assert.equal(loaded.job?.id, saved.job?.id);
        await sample('post-reload');
        swaps.push('reload');
      }
      lap++;
    }
    await sample('end');
    await closeDialog();
    // Force a genuine loss and restore event after the uninterrupted measurement window.
    const contextLoss = await p.evaluate(async () => {
      const gl = document.querySelector('#world').getContext('webgl'),
        ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return { available: false };
      const canvas = gl.canvas;
      const lost = new Promise(r =>
        canvas.addEventListener('webglcontextlost', () => r(true), { once: true })
      );
      ext.loseContext();
      if (!(await Promise.race([lost, new Promise(r => setTimeout(() => r(false), 5000))])))
        return { available: true, lost: false };
      const created = audit.created,
        frames = audit.frames;
      const restored = new Promise(r =>
        canvas.addEventListener('webglcontextrestored', () => r(true), { once: true })
      );
      setTimeout(() => ext.restoreContext(), 75);
      const ok = await Promise.race([restored, new Promise(r => setTimeout(() => r(false), 4000))]);
      await new Promise(r => setTimeout(r, 450));
      return {
        available: true,
        restored: ok,
        bufferRebuild: audit.created > created,
        error: document.querySelector('#error').textContent,
        buffersBefore: created,
        buffersAfter: audit.created,
        framesAfter: audit.frames - frames,
        glError: gl.getError(),
      };
    });
    const ended = performance.now();
    const resumed = await p.evaluate(() => audit.ticks);
    await closeDialog();
    await wait(500);
    const advancing = await p.evaluate(before => audit.ticks > before, resumed);
    output({
      done: true,
      seconds: (ended - from) / 1000,
      laps: lap,
      swaps,
      contextLoss,
      advancing,
      errors,
    });
    assert.ok(
      contextLoss.restored && contextLoss.bufferRebuild && contextLoss.glError === 0 && advancing
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
