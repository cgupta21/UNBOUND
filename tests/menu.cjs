const assert = require('node:assert/strict');
const { matrix, pageFor } = require('./release-helpers.cjs');

function menuIssues() {
  const issues = [],
    rects = [];
  for (const el of document.querySelectorAll('#sound,.mast,.heroactions button,.location')) {
    if (el.hidden) continue;
    const a = el.getBoundingClientRect(),
      name = el.id || el.className;
    if (
      !a.width ||
      a.x < 0 ||
      a.right > innerWidth + 1 ||
      a.y < 0 ||
      a.bottom > innerHeight + 1 ||
      el.scrollWidth > el.clientWidth + 1
    )
      issues.push(name + ' clipped');
    if (
      el.matches('button') &&
      !el.contains(document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2))
    )
      issues.push(name + ' blocked');
    for (const [other, b] of rects)
      if (a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y)
        issues.push(name + ' / ' + other);
    rects.push([name, a]);
  }
  return issues;
}

matrix(async (browser, engine) => {
  const p = await pageFor(browser, { reducedMotion: 'reduce' });
  const key = k => p.keyboard.press(k),
    click = id => p.locator('#' + id).click();
  const checkSizes = async () => {
    for (const [width, height] of [
      [320, 480],
      [360, 640],
      [390, 844],
      [768, 1024],
      [480, 320],
      [568, 320],
      [844, 390],
      [1024, 768],
      [1440, 900],
    ]) {
      await p.setViewportSize({ width, height });
      const issues = await p.evaluate(menuIssues);
      assert.deepEqual(issues, [], width + 'x' + height + ' ' + issues.join(', '));
    }
  };
  assert.ok(await p.locator('#begin').isHidden());
  assert.equal(await p.locator('#newGame').innerText(), 'New Game');
  const icon = await p.evaluate(async () => {
    const image = new Image();
    image.src = document.querySelector('link[rel=icon]').href;
    await image.decode();
    const svg = new DOMParser().parseFromString(
      decodeURIComponent(image.src.split(',')[1]),
      'image/svg+xml'
    );
    return (
      svg.querySelector('path').getAttribute('d') ===
      document.querySelector('#sun path').getAttribute('d')
    );
  });
  assert.ok(icon, 'Favicon uses the UNBOUND sun');
  assert.equal(await p.evaluate(() => getComputedStyle(titleScreen).animationName), 'none');
  await checkSizes();
  await p.locator('#settingsTitle').focus();
  await key('Enter');
  assert.equal(await p.locator('#panelTitle').innerText(), 'Settings');
  const hasAudio = await p.locator('#audioSetting').isEnabled();
  if (hasAudio) {
    await click('audioSetting');
    assert.equal(await p.locator('#audioSetting').getAttribute('aria-pressed'), 'false');
  }
  if (await p.locator('#screenSetting').isEnabled()) {
    await click('screenSetting');
    await p.waitForFunction(() => !!document.fullscreenElement);
    await click('screenSetting');
    await p.waitForFunction(() => !document.fullscreenElement);
  }
  await key('Escape');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'settingsTitle');
  await click('helpTitle');
  assert.equal(await p.locator('#panelTitle').innerText(), 'Controls');
  await key('Escape');
  await click('newGame');
  assert.equal(await p.locator('#panelTitle').innerText(), 'New Game');
  assert.equal(await p.locator('.starts button').count(), 3);
  assert.equal(await p.snapshot(), null);
  await click('walkStart');
  await p.waitForFunction(() => !!window.qa);
  if (hasAudio) assert.equal(await p.locator('#soundText').innerText(), 'Audio off');
  assert.ok(await p.locator('#speed').isHidden());
  assert.equal(await p.locator('#motionIcon').getAttribute('href'), '#walk');
  await p.keyboard.down('Shift');
  await p.keyboard.down('w');
  await p.waitForFunction(() => gear.textContent === 'RUN');
  assert.equal(await p.locator('#motionIcon').getAttribute('href'), '#run');
  await p.keyboard.up('w');
  await p.keyboard.up('Shift');
  await key('Escape');
  const save = await p.snapshot();
  await p.locator('[data-ui=title]').click();
  assert.equal(await p.locator('#newGame').innerText(), 'Choose Start');
  await p.reload();
  assert.ok(await p.locator('#begin').isVisible());
  assert.equal(await p.locator('#newGame').innerText(), 'Choose Start');
  await checkSizes();
  await click('newGame');
  assert.equal(await p.locator('#panelTitle').innerText(), 'Choose Start');
  assert.equal(await p.locator('.starts button').count(), 2);
  await key('Escape');
  assert.deepEqual(await p.snapshot(), save);
  await click('begin');
  assert.equal((await p.snapshot()).player.z, save.player.z);
  await p.verify();
  console.log(engine, 'Menu navigation, layouts, settings, movement and continue passed');
  await p.close();
});
