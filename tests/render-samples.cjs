// Compare identical simulation snapshots across builds in a fresh browser.
const { chromium } = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { url, digest } = require('./release-helpers.cjs');
(async () => {
  const b = await chromium.launch({
    channel: 'chromium',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const p = await b.newPage({ viewport: { width: 900, height: 600 } });
    await p.goto(url);
    await p.locator('#newGame').click();
    await p.locator('#driveStart').click();
    await p.keyboard.press('Escape');
    console.log(digest());
    const samples = await p.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;left:-950px;top:0;width:900px;height:600px';
      document.body.append(canvas);
      // Render the same frame with and without the optional chunk bounds.
      const create = PCRenderCamera.createCamera;
      let useBounds = false;
      PCRenderCamera.createCamera = options => {
        const camera = create(options),
          visible = camera.visible;
        camera.visible = (x, z, r, max, bounds) =>
          visible(x, z, r, max, useBounds ? bounds : undefined);
        return camera;
      };
      const renderer = createRenderer(canvas);
      PCRenderCamera.createCamera = create;
      const gl = canvas.getContext('webgl'),
        pixels = new Uint8Array(900 * 600 * 4);
      const results = [];
      const draw = gl.drawArrays.bind(gl);
      let vertices = 0;
      gl.drawArrays = (mode, start, count) => {
        vertices += count;
        draw(mode, start, count);
      };
      for (const [name, id, x, z, h, hour] of [
        ['street', 0, 3.25, 48, 0, 18.55],
        ['night', 5, 3.25, 35, 0, 23],
        ['sea', 7, -75, 40, 0, 16],
        ['air', 9, 55, 50, 1, 19],
        ['room', null, 14.3, 34, 0, 12],
      ]) {
        const game = new PC.Game();
        Object.assign(game.player, { x, z, h, car: id });
        if (id === null) game.doorway();
        else Object.assign(game.vehicle, { x, z, h });
        if (id === 9) game.vehicle.alt = 68;
        game.clock = hour;
        renderer.reset();
        useBounds = false;
        vertices = 0;
        renderer.render(game, 'play', 1 / 60, 0);
        const original = vertices;
        gl.readPixels(0, 0, 900, 600, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const reference = pixels.slice();
        useBounds = true;
        renderer.reset();
        const times = [];
        for (let i = 0; i < 24; i++) {
          vertices = 0;
          const t = performance.now();
          renderer.render(game, 'play', 1 / 60, 0);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          if (i >= 4) times.push(performance.now() - t);
        }
        gl.readPixels(0, 0, 900, 600, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)), n =>
          n.toString(16).padStart(2, '0')
        ).join('');
        results.push({
          name,
          hash,
          original,
          vertices,
          identical: pixels.every((v, i) => v === reference[i]),
          ms: times.sort((a, b) => a - b)[10],
          err: gl.getError(),
        });
      }
      return results;
    });
    for (const s of samples) {
      console.log(JSON.stringify(s));
      assert.equal(s.err, 0);
      assert.ok(s.identical && s.vertices <= s.original, s.name);
    }
    assert.ok(samples.some(s => s.vertices < s.original));
    assert.equal(new Set(samples.map(s => s.hash)).size, samples.length);
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
