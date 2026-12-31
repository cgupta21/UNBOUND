// A single document, normal animation frames and keyboard input for 30 real minutes.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { Game } = require('../src/world.js');
const { pageFor, digest } = require('./release-helpers.cjs');
const { checkSample, checkGrowth } = require('./endurance-limits.cjs');
const { workingSet, timing, round } = require('./stress-metrics.cjs');
const output = data => console.log(JSON.stringify(data));

function monitor() {
  const counts = () =>
    Object.fromEntries(
      ['people', 'traffic', 'cars', 'patrols', 'marine'].map(k => [k, qa[k].length])
    );
  const gl = document.querySelector('#world').getContext('webgl');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const s = (window.runStats = {
    ticks: 0,
    seconds: 0,
    meters: 0,
    peaks: counts(),
    frames: [],
    interruptions: [],
    writes: 0,
  });
  const tick = PC.Game.prototype.tick;
  PC.Game.prototype.tick = function (dt, ...args) {
    const { x, z } = this.player;
    const result = tick.call(this, dt, ...args);
    s.meters += Math.hypot(this.player.x - x, this.player.z - z);
    s.ticks++;
    s.seconds += dt;
    for (const k in s.peaks) s.peaks[k] = Math.max(s.peaks[k], this[k].length);
    return result;
  };
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    const result = write.call(this, k, v);
    if (k === 'unbound-save-1') s.writes++;
    return result;
  };
  for (const event of ['blur', 'visibilitychange', 'pagehide', 'webglcontextlost'])
    window.addEventListener(event, () => s.interruptions.push(event), true);
  let previous;
  function frame(now) {
    if (previous !== undefined) s.frames.push(now - previous);
    else s.start = now;
    previous = now;
    if (!document.querySelector('#veil').hidden || qa.busted || document.hidden) {
      if (!s.interruptions.length) s.interruptions.push('paused or hidden');
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.sample = () => ({
    elapsed: (previous - s.start) / 1000,
    simulation: s.seconds,
    ticks: s.ticks,
    meters: s.meters,
    counts: counts(),
    peaks: s.peaks,
    interruptions: s.interruptions,
    writes: s.writes,
    pos: [qa.player.x, qa.player.z],
    alt: qa.vehicle.alt,
    glError: gl.getError(),
    gaps: s.frames.splice(0),
  });
  return {
    gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
  };
}

(async () => {
  const sha = digest();
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const system = await browser.newBrowserCDPSession(),
      p = await pageFor(browser);
    const cdp = await p.context().newCDPSession(p);
    const seed = new Game().save();
    Object.assign(seed.player, { car: null, x: -22, z: 49 });
    await p.startSave(seed);
    await p.keyboard.press('f');
    assert.ok(await p.evaluate(() => qa.vehicle?.heli));
    const info = await p.evaluate(monitor);
    const start = performance.now();
    output({ sha, browser: browser.version(), ...info, start: new Date().toISOString() });
    await p.keyboard.down('Space');
    await p.waitForFunction(() => qa.vehicle.alt >= 74);
    await p.keyboard.up('Space');
    await p.keyboard.down('w');
    const course = [
      [-42, -173],
      [374, -172],
      [375, 110],
      [86, 109],
      [45, -72],
      [264, -78],
      [287, 42],
      [-65, 52],
    ];
    const all = [],
      history = [];
    let waypoints = 0,
      turn = '',
      next = 60,
      previous = 0;
    while (true) {
      const { x, z, h } = await p.evaluate(() => ({
        x: qa.player.x,
        z: qa.player.z,
        h: qa.player.h,
      }));
      const [tx, tz] = course[waypoints % course.length];
      const delta = Math.atan2(tx - x, z - tz) - h;
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      const key = Math.abs(angle) < 0.16 ? '' : angle > 0 ? 'd' : 'a';
      if (key !== turn) {
        if (turn) await p.keyboard.up(turn);
        if (key) await p.keyboard.down(key);
        turn = key;
      }
      if (Math.hypot(tx - x, tz - z) < 31) waypoints++;
      const wall = (performance.now() - start) / 1000;
      if (wall >= next) {
        assert.equal(digest(), sha);
        await p.verify();
        const { gaps, elapsed, simulation, meters, pos, ...state } = await p.evaluate(() =>
          sample()
        );
        all.push(...gaps);
        const heap = await cdp.send('Runtime.getHeapUsage');
        const dom = await cdp.send('Memory.getDOMCounters');
        const rss = await workingSet(system).catch(() => null);
        const record = {
          wall: round(wall),
          elapsed: round(elapsed),
          simulation: round(simulation),
          meters: round(meters),
          waypoints,
          ...timing(gaps),
          heapMiB: round(heap.usedSize / 1048576),
          rssMiB: rss,
          nodes: dom.nodes,
          listeners: dom.jsEventListeners,
          ...state,
        };
        output(record);
        checkSample(record);
        history.push(record);
        checkGrowth(history);
        assert.ok(record.writes > (history.at(-2)?.writes ?? 0), 'Autosaves stalled');
        assert.deepEqual(state.interruptions, []);
        assert.equal(state.glError, 0);
        assert.ok(meters - previous > 500, 'Flight stalled');
        previous = meters;
        if (elapsed >= 1800 && simulation >= 1800 && wall >= 1800) break;
        next = next >= 1800 ? wall + Math.max(25, 1802 - simulation) : next + 60;
      }
      await p.waitForTimeout(150);
    }
    await p.keyboard.up('w');
    if (turn) await p.keyboard.up(turn);
    await p.keyboard.press('Escape');
    const save = await p.snapshot();
    assert.equal(save.player.car, 9);
    assert.equal(digest(), sha);
    await p.verify();
    output({ end: new Date().toISOString(), sha, waypoints, ...timing(all) });
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
