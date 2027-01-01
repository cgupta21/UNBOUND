// Run after npm run build. Chrome is the default for comparing hardware and SwiftShader.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { allowed, seed } = require('../src/world.js');
const { solids } = require('../src/environment.js');

const median = samples => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];

function benchmarkGrid() {
  const rand = seed(43927);
  const queries = Array.from({ length: 100000 }, () => ({
    x: -45 + rand() * 470,
    z: -221 + rand() * 374,
    r: [0.32, 0.4, 0.52, 1.02, 1.4][Math.floor(rand() * 5)],
  }));
  const linear = (p, r) =>
    p.x >= -41 + r &&
    p.x <= 420 - r &&
    p.z >= -216 + r &&
    p.z <= 148 - r &&
    !solids.some(b => Math.abs(p.x - b.x) < b.w / 2 + r && Math.abs(p.z - b.z) < b.d / 2 + r);
  for (const p of queries) assert.equal(allowed(p, p.r), linear(p, p.r));
  const timings = new Map([
    [allowed, []],
    [linear, []],
  ]);
  for (let i = 0; i < 7; i++) {
    for (const fn of i % 2 ? [linear, allowed] : [allowed, linear]) {
      let matches = 0;
      const start = performance.now();
      for (const p of queries) matches += Number(fn(p, p.r));
      timings.get(fn).push(performance.now() - start);
      assert.ok(matches > 0 && matches < queries.length);
    }
  }
  return {
    gridQueries: queries.length,
    mismatches: 0,
    gridMedianMs: median(timings.get(allowed)),
    linearMedianMs: median(timings.get(linear)),
  };
}

function verifyRenderer() {
  const canvas = document.createElement('canvas');
  const engine = PCRenderEngine.createEngine(canvas);
  const { gl, mesh, mu, su, Geo } = engine;
  let attributePointers = 0;
  let modelBuilds = 0;
  const vertexAttribPointer = gl.vertexAttribPointer.bind(gl);
  gl.vertexAttribPointer = (...args) => {
    attributePointers++;
    vertexAttribPointer(...args);
  };
  gl.useProgram(mesh);
  for (const name of ['pos', 'col', 'uv', 'mat']) gl.enableVertexAttribArray(mu[name]);
  const model = () => {
    modelBuilds++;
    const g = new Geo();
    g.tri([0, 0, 0], [1, 0, 0], [0, 1, 0], '#ffffff');
    return g.upload();
  };
  const initial = engine.cached('audit-triangle', model);
  engine.draw(initial);
  engine.draw(engine.cached('audit-triangle', model));
  const repeatedDrawAttributePointers = attributePointers;
  gl.useProgram(engine.sky);
  engine.applyScene(su, [1, 0, 0], [0, 1, 0], [0, 0, -1], 0.5, 1, 1, 0);
  gl.useProgram(mesh);
  engine.draw(initial);

  const view = document.createElement('canvas');
  view.style.cssText = 'position:absolute;width:400px;height:280px;left:-400px';
  document.body.append(view);
  const game = new PC.Game();
  const createCamera = PCRenderCamera.createCamera;
  let disableCulling = false;
  let vectorsReused = false;
  PCRenderCamera.createCamera = options => {
    const camera = createCamera(options);
    const { visible, update } = camera;
    let previous;
    camera.update = (...args) => {
      const out = update(...args);
      if (previous)
        vectorsReused = ['eye', 'right', 'up', 'forward'].every(key => out[key] === previous[key]);
      previous = out;
      return out;
    };
    camera.visible = (...args) => disableCulling || visible(...args);
    return camera;
  };
  try {
    const renderer = createRenderer(view);
    const context = view.getContext('webgl');
    let draws = 0;
    let uploads = 0;
    const drawArrays = context.drawArrays.bind(context);
    const upload = context.bufferData.bind(context);
    context.drawArrays = (...args) => {
      draws++;
      drawArrays(...args);
    };
    context.bufferData = (...args) => {
      uploads++;
      upload(...args);
    };
    renderer.render(game, 'play', 1 / 60, 0);
    draws = uploads = 0;
    renderer.render(game, 'play', 1 / 60, 0);
    const culledDraws = draws;
    const repeatedSceneUploads = uploads;
    disableCulling = true;
    draws = 0;
    renderer.render(game, 'play', 1 / 60, 0);
    return {
      attributePointersAfterRepeatedDraw: repeatedDrawAttributePointers,
      attributePointersAfterSkyReset: attributePointers,
      modelBuilds,
      vectorsReused,
      culledDraws,
      unculledDraws: draws,
      repeatedSceneUploads,
      glError: context.getError(),
    };
  } finally {
    PCRenderCamera.createCamera = createCamera;
    view.remove();
  }
}

async function benchmarkBrowser(software, seconds) {
  const browser = await chromium.launch({
    channel: process.env.UNBOUND_BROWSER || 'chrome',
    args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame;
      window.audit = { frames: [], ticks: 0, seconds: 0, stableHudMutations: 0 };
      window.requestAnimationFrame = cb =>
        raf.call(window, now => {
          if (audit.record) audit.frames.push(now);
          cb(now);
        });
      document.addEventListener('DOMContentLoaded', () => {
        const tick = PC.Game.prototype.tick;
        PC.Game.prototype.tick = function (dt, ...args) {
          if (audit.record) {
            audit.ticks++;
            audit.seconds += dt;
          }
          return tick.call(this, dt, ...args);
        };
        const observer = new MutationObserver(records => {
          if (audit.record) audit.stableHudMutations += records.length;
        });
        for (const id of ['money', 'unit', 'district', 'jobTitle', 'jobHint'])
          observer.observe(document.getElementById(id), { childList: true, subtree: true });
      });
    });
    const url = pathToFileURL(path.resolve(__dirname, '../UNBOUND.html')).href;
    await page.goto(url);
    await page.locator('#newGame').click();
    await page.locator('#driveStart').click();
    const cdp = await page.context().newCDPSession(page);
    const system = await browser.newBrowserCDPSession();
    const processes = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo;
    await new Promise(resolve => setTimeout(resolve, 5000));
    const before = await processes();
    const heapBefore = await cdp.send('Runtime.getHeapUsage');
    await page.evaluate(() => (audit.record = true));
    const start = performance.now();
    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
    const result = await page.evaluate(() => {
      audit.record = false;
      const gl = document.querySelector('#world').getContext('webgl');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const times = audit.frames
        .slice(1)
        .map((t, i) => t - audit.frames[i])
        .sort((a, b) => a - b);
      return {
        renderer: debug
          ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER),
        frames: audit.frames.length,
        frameP50Ms: times[Math.floor(times.length * 0.5)],
        frameP95Ms: times[Math.floor(times.length * 0.95)],
        ticks: audit.ticks,
        simulatedSeconds: audit.seconds,
        stableHudMutations: audit.stableHudMutations,
      };
    });
    const elapsedSeconds = (performance.now() - start) / 1000;
    const heapAfter = await cdp.send('Runtime.getHeapUsage');
    const after = await processes();
    const cpuSeconds = after.reduce(
      (sum, p) => sum + p.cpuTime - (before.find(b => b.id === p.id)?.cpuTime ?? p.cpuTime),
      0
    );
    const checks = await page.evaluate(verifyRenderer);
    assert.equal(checks.attributePointersAfterRepeatedDraw, 4);
    assert.equal(checks.attributePointersAfterSkyReset, 8);
    assert.equal(checks.modelBuilds, 1);
    assert.equal(checks.repeatedSceneUploads, 0);
    assert.equal(checks.vectorsReused, true);
    assert.ok(checks.culledDraws < checks.unculledDraws);
    assert.equal(checks.glError, 0);
    assert.equal(result.stableHudMutations, 0);
    console.log(
      JSON.stringify({
        softwareRequested: software,
        version: browser.version(),
        elapsedSeconds,
        cpuSeconds,
        jsHeapBefore: heapBefore.usedSize,
        jsHeapAfter: heapAfter.usedSize,
        ...result,
        ...checks,
      })
    );
  } finally {
    await browser.close();
  }
}

async function main() {
  console.log(JSON.stringify(benchmarkGrid()));
  const seconds = Number(process.env.UNBOUND_BENCH_SECONDS || 20);
  assert.ok(Number.isFinite(seconds) && seconds >= 10);
  for (const software of [false, true]) await benchmarkBrowser(software, seconds);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
