const PCVehicles = (() => {
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');
  // --- Steering & Input Resolution ---

  function computeTurn(input, vehicle, clamp) {
    const keyTurn = +!!input.right - +!!input.left;
    return clamp(input.left || input.right ? keyTurn : vehicle ? input.mouseSteer || 0 : 0, -1, 1);
  }

  // --- Helicopter Flight, Altitude & Landing ---

  function stepHelicopter(v, p, input, forward, turn, dt, env) {
    const { clearance, clamp } = env;
    const floor = clearance(v.x, v.z),
      lift = Number(!!input.rise) - Number(!!input.descend);
    if (lift > 0) v.alt = Math.min(75, v.alt + dt * 8);
    else if (lift < 0) v.alt = Math.min(v.alt, Math.max(floor, v.alt - dt * 6));
    const previousHeading = v.h;
    v.h += turn * dt * 1.45;
    if (turn && clearance(v.x, v.z) > v.alt) v.h = previousHeading;
    if (v.alt > 0.6) {
      v.speed = clamp(
        (v.speed + (input.brake ? 0 : forward * 12 * dt)) *
          Math.exp(-dt * (input.brake ? 3 : forward ? 0.24 : 1.6)),
        -10,
        28
      );
      const x = clamp(v.x + Math.sin(v.h) * v.speed * dt, -129, 419),
        z = clamp(v.z - Math.cos(v.h) * v.speed * dt, -215, 147);
      if (v.alt >= clearance(x, z)) {
        if (Math.hypot(x - v.x, z - v.z) < 1e-7) v.speed = 0;
        v.x = x;
        v.z = z;
      } else v.speed = 0;
    } else v.speed = 0;
    Object.assign(p, { x: v.x, z: v.z, h: v.h });
  }

  // --- Boat Movement & Steering ---

  function stepBoat(v, p, input, forward, turn, dt, env) {
    const { dist, clamp, cars, harborBoat, marine } = env;
    const previous = { x: v.x, z: v.z, h: v.h, boat: true };
    v.speed = clamp(
      (v.speed + (input.brake ? 0 : forward * dt * 8)) *
        Math.exp(-dt * (input.brake ? 3 : forward ? 0.17 : 0.65)),
      -5,
      22
    );
    v.h += turn * dt * 1.35 * clamp(v.speed / 4, -1, 1);
    v.x = clamp(v.x + Math.sin(v.h) * v.speed * dt, -130, -44);
    v.z = clamp(v.z - Math.cos(v.h) * v.speed * dt, -211, 141);
    const blocked = other =>
      other !== v &&
      other.boat &&
      dist(v, other) < 5.7 &&
      collision.vehicleGap(v, other) < Math.min(0, collision.vehicleGap(previous, other));
    if (cars.some(blocked) || (harborBoat && blocked(harborBoat)) || marine.some(blocked))
      Object.assign(v, previous);
    v.waterSpeed = dist(v, previous) / Math.max(dt, 0.00001);
    if (v.waterSpeed < 1e-5) v.speed = 0;
    Object.assign(p, { x: v.x, z: v.z, h: v.h });
  }

  // --- Car & Motorcycle Acceleration, Braking & Steering ---

  function stepRoadVehicle(v, input, forward, turn, dt, clamp) {
    const accel =
      forward > 0 ? (v.speed < 0 ? 15 : 8.5) : forward < 0 ? (v.speed > 0 ? -17 : -5.5) : 0;
    if (!input.brake) v.speed += accel * dt * (v.bike ? 1.28 : 1);
    v.speed *= Math.exp(-dt * (input.brake ? 3.5 : forward ? 0.16 : 0.74));
    v.speed = clamp(v.speed, -7, v.bike ? 31 : 27);
    v.steer += (turn - v.steer) * Math.min(1, dt * 7);
    v.h +=
      v.steer *
      Math.sign(v.speed) *
      Math.min(Math.abs(v.speed) * 0.19, 1.38) *
      (input.brake ? 1.6 : 1) *
      dt;
    return {
      dx: Math.sin(v.h) * v.speed * dt,
      dz: -Math.cos(v.h) * v.speed * dt,
    };
  }

  // --- Vehicle Boarding & Exiting Helpers ---

  function findExitSpot(v, env) {
    const { clearExit, traffic, cars, marine, harborBoat } = env;
    const others = [...traffic, ...cars, ...marine];
    if (harborBoat) others.push(harborBoat);
    const spots =
      v.boat && v.x >= -47
        ? [{ x: -39, z: v.z, h: Math.PI / 2 }]
        : [-1, 1, -1.6, 1.6, -2, 2].map(n => ({
            x: v.x + Math.cos(v.h) * 2.1 * n,
            z: v.z + Math.sin(v.h) * 2.1 * n,
          }));
    return spots.find(
      s => clearExit(s) && !others.some(c => c !== v && collision.pathHullGap(v, s, c) < 0.4)
    );
  }

  function exitVehicle(v, p, spot) {
    v.speed = 0;
    v.steer = 0;
    Object.assign(p, spot, { car: null });
  }

  function enterVehicle(c, p) {
    c.steer = 0;
    Object.assign(p, { x: c.x, z: c.z, h: c.h, car: c.id });
  }

  return {
    computeTurn,
    stepHelicopter,
    stepBoat,
    stepRoadVehicle,
    findExitSpot,
    exitVehicle,
    enterVehicle,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCVehicles;
