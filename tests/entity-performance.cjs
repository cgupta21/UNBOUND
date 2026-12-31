const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const ticks = 1200;
const step = 1 / 120;

function takeoverFixture(Game) {
  const game = new Game();
  let takeovers = 0;
  for (let i = 0; i < 120 && takeovers < 100; i++) {
    const driver = game.traffic.find(vehicle => !vehicle.patrol);
    const x = 3.25 + 68 * Math.floor(i / 30);
    const z = -203 + (i % 30) * 11.2;
    const occupied = o => o !== driver && Math.hypot(o.x - x, o.z - z) < 5;
    if (
      game.cars.some(occupied) ||
      game.traffic.some(occupied) ||
      game.people.some(n => Math.hypot(n.x - x, n.z - z) < 2.7)
    )
      continue;
    Object.assign(driver, { x, z, h: 0, speed: 0 });
    Object.assign(game.player, { x: x + 2.1, z, h: 0, car: null });
    if (game.nearestCar() !== driver) continue;
    assert.equal(game.toggleCar(), true);
    assert.equal(game.vehicle.acquired, true);
    takeovers++;
  }
  assert.equal(takeovers, 100);
  game.alert = game.officer = game.air = null;
  game.marine.length = 0;
  game.dispatch(0);
  assert.ok(game.toggleCar());
  assert.deepEqual(require('./invariants.cjs')(game, require('../src/collision.js'), true), []);
  return game;
}

function advance(game, input) {
  for (let i = 0; i < ticks; i++) game.tick(step, input, 0);
}

function measure(Game) {
  const normal = new Game();
  const stress = takeoverFixture(Game);
  const stressStart = { cars: stress.cars.length, people: stress.people.length };
  const conditions = [
    { name: 'normal', game: normal, input: { up: true } },
    { name: 'stress', game: stress },
  ];
  return Object.fromEntries(
    conditions.map(({ name, game, input }) => {
      advance(game, input);
      const cpuStart = process.cpuUsage();
      const start = performance.now();
      advance(game, input);
      const wallMs = performance.now() - start;
      const cpu = process.cpuUsage(cpuStart);
      const saved = game.save();
      const restored = new Game(JSON.parse(JSON.stringify(saved)));
      const ownership = cars => cars.map(({ x, z, h, acquired }) => [x, z, h, !!acquired]);
      assert.deepEqual(ownership(restored.cars), ownership(saved.cars));
      return [
        name,
        {
          wallMs,
          cpuMs: (cpu.user + cpu.system) / 1000,
          cars: game.cars.length,
          people: game.people.length,
          traffic: game.traffic.length,
          restoredCars: restored.cars.length,
          saveBytes: Buffer.byteLength(JSON.stringify(saved)),
          ...(name === 'stress'
            ? { stressStart }
            : {
                stateHash: createHash('sha256')
                  .update(JSON.stringify({ saved, people: game.people, traffic: game.traffic }))
                  .digest('hex'),
              }),
        },
      ];
    })
  );
}

// Pass a second source tree to alternate versions under the same host load.
const versions = [['candidate', path.join(__dirname, '../src')]];
if (process.argv[2]) versions.unshift(['before', path.resolve(process.argv[2])]);
const simulations = versions.map(([name, src]) => [name, require(path.join(src, 'world.js')).Game]);
for (let round = 0; round < 3; round++) {
  const order = round % 2 ? [...simulations].reverse() : simulations;
  const samples = order.map(([version, Game]) => ({
    version,
    round: round + 1,
    ticks,
    ...measure(Game),
  }));
  if (samples.length === 2) assert.equal(samples[0].normal.stateHash, samples[1].normal.stateHash);
  for (const sample of samples) console.log(JSON.stringify(sample));
}
