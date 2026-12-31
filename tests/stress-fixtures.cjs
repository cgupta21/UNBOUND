const { Game, xs, zs, allowed, dist, carColors } = require('../src/world.js');
const { roadNode, neighbors, lane } = require('../src/environment.js');
const assert = require('node:assert/strict');
function packed(size, blockSpawns = false, queues = []) {
  const s = new Game().save();
  const positions = [];
  const add = (x, z, h = 0) => {
    if (
      positions.length === size - 3 ||
      !allowed({ x, z }, 2.32) ||
      positions.some(q => dist(q, { x, z }) < 4.8)
    )
      return;
    positions.push({ x, z, h });
  };
  for (const z of queues) add(51, z, Math.PI / 2);
  if (blockSpawns) {
    for (const x of xs)
      for (const z of zs) for (const dx of [-5, 5]) for (const dz of [-5, 5]) add(x + dx, z + dz);
    for (let i = 0; i < xs.length; i++)
      for (let j = 0; j < zs.length; j++) {
        const a = roadNode(i, j);
        for (const b of neighbors(a)) {
          const l = lane(a, b);
          add(a.x + l.rx + 23 * l.dx, a.z + l.rz + 23 * l.dz, l.h);
        }
      }
  }
  // Concentrate on the nearest road segments around the hotel and club.
  const candidates = [];
  for (let z = -210; z <= 141; z += 5)
    for (const x of xs) for (const dx of [-5.5, 0, 5.5]) candidates.push({ x: x + dx, z, h: 0 });
  for (let x = -5; x < 416; x += 5)
    for (const z of zs)
      for (const dz of [-5.5, 0, 5.5]) candidates.push({ x, z: z + dz, h: Math.PI / 2 });
  candidates.sort((a, b) => dist(a, { x: 4, z: 30 }) - dist(b, { x: 4, z: 30 }));
  for (const { x, z, h } of candidates) {
    if (queues.some(row => x >= 3 && x <= 62 && Math.abs(z - row) < 4.8)) continue;
    add(x, z, h);
  }
  assert.equal(positions.length, size - 3);
  for (const [i, pos] of positions.entries()) {
    if (i < 7) Object.assign(s.cars[i], pos);
    else
      s.cars.push({
        ...pos,
        color: carColors[i % carColors.length],
        style: i % 3,
        acquired: true,
        bike: false,
        cruiser: false,
      });
  }
  Object.assign(s.player, { x: 12.5, z: 34, h: 0, car: null });
  s.money = 1000;
  return s;
}

// Occupy the entire road network, including the previous backup spawn offsets.
function saturated(full = true) {
  const s = new Game().save();
  let i = 0;
  for (let m = 0; m < xs.length; m++)
    for (let j = 0; j < zs.length; j++) {
      const a = roadNode(m, j);
      for (const b of neighbors(a)) {
        const l = lane(a, b);
        for (const along of full && (b.x > a.x || b.z > a.z) ? [8, 18, 34, 48] : [18, 34, 48]) {
          const spot = { x: a.x + l.rx + l.dx * along, z: a.z + l.rz + l.dz * along, h: l.h };
          assert.ok(allowed(spot, 2.32));
          if (i < 7) Object.assign(s.cars[i], spot);
          else s.cars.push({ ...spot, acquired: true, style: 0, color: carColors[0] });
          i++;
        }
      }
    }
  Object.assign(s.player, { x: 12.5, z: 34, h: 0, car: null });
  s.money = 1000;
  assert.equal(s.cars.length, full ? 500 : 429);
  return s;
}
function corner(x = 5.5, z = 65) {
  const s = packed(250);
  Object.assign(
    s.cars.find(c => c.x === x && c.z === z),
    { x: 204, z: -40 }
  );
  s.alert = 6;
  s.job = { id: 'fare', stage: 0 };
  return s;
}
module.exports = { packed, saturated, corner };

function aisle(width = 2.2, z = -40, angle = 0) {
  const s = new Game().save();
  s.alert = 6;
  s.money = 1000;
  const at = (side, t) => ({
    x: -28 + side * Math.cos(angle) - t * Math.sin(angle),
    z: z + side * Math.sin(angle) + t * Math.cos(angle),
    h: angle,
  });
  Object.assign(s.player, at(0, 13.7), { car: null });
  for (let i = -2; i <= 2; i++)
    for (const side of [-width, width])
      s.cars.push({ ...at(side, i * 4.85), acquired: true, style: 1 });
  return s;
}
function intercept() {
  const s = new Game().save();
  s.money = 1000;
  s.cars[0].z = s.player.z = 43;
  s.alert = 3;
  return s;
}
function flight(x, z, h = 0, alt = 12) {
  const s = new Game().save();
  Object.assign(s.player, { x, z, h, car: 9 });
  Object.assign(s.cars[9], { x, z, h, alt });
  return s;
}
Object.assign(module.exports, { aisle, intercept, flight });

// A closed end and an open approach. Each row can turn independently of
// the player path. The final point is just outside the open end.
function passage({
  angle = 0,
  width = 1.6,
  toe = 0.07,
  stagger = 0,
  offset = 0,
  bend = 0,
  z = -62,
} = {}) {
  const s = new Game().save();
  const point = (x, t) => ({
    x: -26 + x * Math.cos(angle) - t * Math.sin(angle),
    z: z + x * Math.sin(angle) + t * Math.cos(angle),
  });
  const park = (x, t, h) => s.cars.push({ ...point(x, t), h: h + angle, acquired: true, style: 2 });
  park(0, -3.6, Math.PI / 2);
  const path = [];
  for (let j = 0; j <= 4; j++) {
    const x = bend * j * j,
      t = j === 4 ? 18.96 : j * 4.97;
    path.unshift(point(x + offset, t));
    if (j === 4) break;
    const direction = -Math.atan((2 * bend * j) / 4.97);
    for (const side of [-1, 1])
      park(
        x + side * width,
        t + side * stagger,
        direction + (j % 2 ? Math.PI - side * toe : side * toe)
      );
  }
  Object.assign(s.player, path[0], { car: null, h: angle });
  s.alert = 6;
  s.money = 1300;
  return { s, path };
}
module.exports.passage = passage;

// A restored officer outside the closed end must walk around the row.
function detour({
  x = -26,
  z = -110,
  w = 1.65,
  n = 5,
  theta = 0,
  skew = 0,
  toe = 0.08,
  bend = 0,
  k = 1,
  stagger = 0,
  bias = 0,
  asym = 0,
  parallel = true,
  side = 6,
  along = 0,
} = {}) {
  const s = new Game().save(),
    L = 5.16;
  const pt = (a, b) => ({
    x: x + a * Math.cos(theta) - b * Math.sin(theta),
    z: z + b * Math.cos(theta) + a * Math.sin(theta),
  });
  const park = (a, b, h) => s.cars.push({ ...pt(a, b), h: h + theta, acquired: true, style: 1 });
  Object.assign(s.player, pt(bias, 0), { car: null, h: theta });
  s.money = 2100;
  s.alert = 6;
  s.pursuit = { officer: { ...pt(side, along), h: 0 } };
  const axis = j => skew * j + bend * (1 - Math.cos(k * j));
  for (let j = 0; j <= n; j++) {
    const yaw = -Math.atan((skew + bend * k * Math.sin(k * j)) / L);
    for (const sign of [-1, 1]) {
      const a = axis(j) + sign * w + asym * Math.cos(j * 0.7);
      park(
        a,
        j * L + sign * stagger,
        yaw + (parallel ? 1 : sign) * (j % 2 ? -toe : toe) + (j % 3 === 1 ? Math.PI : 0)
      );
    }
  }
  park(0, -3.85, Math.PI / 2);
  return s;
}
const curves = [
  {
    x: -26,
    z: -43,
    w: 1.773,
    n: 6,
    theta: 0.091,
    skew: -0.056,
    toe: 0.085,
    bend: -0.26,
    k: 1.105,
    stagger: 0.094,
    bias: 0.039,
    asym: 0.001,
    parallel: false,
  },
  {
    x: -26,
    z: -43,
    w: 1.583,
    n: 5,
    theta: -0.016,
    skew: 0.166,
    toe: 0.074,
    bend: 0.371,
    k: 0.712,
    stagger: 0.102,
    bias: 0.043,
    asym: 0.017,
    parallel: false,
  },
  {
    x: -27,
    z: -168,
    w: 1.676,
    n: 4,
    theta: -0.065,
    skew: 0.103,
    toe: 0.022,
    bend: -0.422,
    k: 1.1,
    stagger: 0.107,
    bias: 0.046,
    asym: 0.039,
    parallel: false,
  },
];
Object.assign(module.exports, { detour, curves });

// Phase 05K used a separate generator, including independent per-car angles.
function extended(seed, n0) {
  let h = seed ^ 0x3a5c713e;
  const r = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
  for (let i = 0; i < 5; i++) r();
  const span = (a, b) => a + (b - a) * r();
  const n = n0 ?? 4 + (seed % 5),
    len = span(4.99, 5.33),
    z = [-183, -131, -92, -61, -41, -158][seed % 6],
    x = span(-28.3, -24.5),
    theta = span(-0.115, 0.115),
    amp = span(0.1, 0.82),
    period = span(0.53, 1.21),
    phase = span(0.01, 3),
    w = span(1.5, 1.79),
    toe = span(0.012, 0.061);
  const center = j => amp * (Math.sin(phase + j * period) - Math.sin(phase));
  const der = j => (amp * period * Math.cos(phase + j * period)) / len;
  const pt = (a, b) => ({
    x: x + a * Math.cos(theta) - b * Math.sin(theta),
    z: z + a * Math.sin(theta) + b * Math.cos(theta),
  });
  const s = new Game().save();
  Object.assign(s.player, { x, z, h: theta, car: null });
  s.alert = 6;
  s.money = 2100;
  const add = (p, h) => s.cars.push({ ...p, h, acquired: true, style: 1 });
  const side = seed % 2 ? 1 : -1,
    offset = span(5.1, 9.7),
    depth = span(-1.7, n * 1.27);
  s.pursuit = { officer: { ...pt(side * offset, depth), h: theta - (side * Math.PI) / 2 } };

  for (let j = 0; j < n; j++) {
    const u = center(j),
      yaw = theta - Math.atan(der(j)),
      tilt = (j % 2 ? 1 : -1) * toe;
    for (const sign of [-1, 1]) {
      const p = pt(u + sign * (w + span(-0.036, 0.044)), len * j + span(-0.123, 0.123));
      add(
        p,
        yaw + (seed % 3 === 1 ? sign : 1) * tilt + span(-0.018, 0.018) + (r() < 0.4 ? Math.PI : 0)
      );
    }
  }
  const cap = pt(0, -3.82);
  add(cap, theta + Math.PI / 2);
  return s;
}

function denseHotel() {
  const collision = require('../src/collision.js'),
    env = require('../src/environment.js'),
    H = env.stops.hotel;
  const s = flight(H.x, H.z, 0, 0);
  s.job = { id: 'fare', stage: 1, passengerCar: 0 };
  for (let i = -15; i <= 15; i++)
    for (let j = -7; j <= 7; j++) {
      const p = {
        x: H.x + i * 1.05 + 0.1,
        z: H.z + j * 2.5 + 1.4,
        h: 0,
        bike: true,
        acquired: true,
        style: 1,
      };
      if (
        dist(p, H) < 17.2 &&
        collision.clearHull(p, env.solids) &&
        s.cars.every(b => dist(p, b) > 5.5 || collision.vehicleGap(p, b) > 0.000001)
      )
        s.cars.push(p);
    }
  s.cars[9].alt = 10;
  return s;
}
Object.assign(module.exports, { extended, denseHotel });

// The default is the seven-car release blocker. Offsets specify the spine
// between each pair, independently of the heading of either parked car.
function staggered({
  offsets = [0, 0, 0.12],
  angle = 0,
  width = 1.45,
  asym = 0,
  toe = 0,
  shift = 0,
  side = 1,
  z = -165,
  sealed = false,
} = {}) {
  const s = new Game().save();
  const point = (x, t) => ({
    x: -26 + x * Math.cos(angle) - t * Math.sin(angle),
    z: z + x * Math.sin(angle) + t * Math.cos(angle),
  });
  const park = (x, t, h) => s.cars.push({ ...point(x, t), h: h + angle, acquired: true, style: 1 });
  Object.assign(s.player, point(0, 0), { car: null, h: angle });
  s.pursuit = { officer: { ...point(6 * side, 0), h: angle } };
  s.money = 2100;
  s.alert = 6;
  park(0, -3.85, Math.PI / 2);
  const path = [point(0, 0)];
  for (const [i, x] of offsets.entries()) {
    const t = i * 5;
    for (const sign of [-1, 1])
      park(
        x + sign * width + asym * Math.sin(i),
        t + sign * shift,
        (i % 2 ? Math.PI : 0) + toe * Math.cos(i + sign)
      );
    if (i) path.push(point(x, t - 1.4));
    path.push(point(x, t + 1.4));
  }
  const end = offsets.length * 5 - 1;
  if (sealed) park(offsets.at(-1), end - 0.25, Math.PI / 2);
  path.push(point(offsets.at(-1), end), point(6 * side, end), s.pursuit.officer);
  return { s, path };
}
module.exports.staggered = staggered;
