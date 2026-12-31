const assert = require('node:assert/strict');
const pw = require(process.env.UNBOUND_PLAYWRIGHT || 'playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const html = resolve(__dirname, '../UNBOUND.html');
const url = pathToFileURL(html).href;
function digest() {
  const file = readFileSync(html);
  assert.ok(file.equals(readFileSync(resolve(__dirname, '../docs/index.html'))), 'Bundle mismatch');
  return createHash('sha256').update(file).digest('hex');
}

async function matrix(run) {
  const sha = digest();
  console.log('SHA256', sha);
  for (const engine of process.argv.length > 2
    ? process.argv.slice(2)
    : ['chromium', 'firefox', 'webkit']) {
    let browser;
    try {
      browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
      console.log(engine, browser.version());
      await run(browser, engine);
      assert.equal(digest(), sha);
    } catch (e) {
      console.error(engine, e);
      process.exitCode = 1;
    } finally {
      await browser?.close();
    }
  }
}

// Observe real fixed steps without changing the clock or supplying game input.
function observe() {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      const tick = PC.Game.prototype.tick;
      PC.Game.prototype.tick = function (...args) {
        window.qa = this;
        return tick.apply(this, args);
      };
    },
    { once: true }
  );
}
async function pageFor(browser, options = {}, source = url) {
  const p = await browser.newPage({ viewport: { width: 900, height: 600 }, ...options });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('crash', () => errors.push('page crash'));
  p.verify = async () => {
    assert.deepEqual(errors, []);
    assert.equal(await p.locator('#error').textContent(), '');
  };
  p.snapshot = () => p.evaluate(() => JSON.parse(localStorage.getItem('unbound-save-1')));
  await p.addInitScript(observe);
  await p.goto(source);
  p.startSave = async data => {
    if (data)
      await p.evaluate(s => localStorage.setItem('unbound-save-1', JSON.stringify(s)), data);
    await p.reload();
    await p.locator('#begin').click();
    await p.waitForFunction(() => !!window.qa);
  };
  return p;
}
module.exports = { matrix, pageFor, digest, url };
