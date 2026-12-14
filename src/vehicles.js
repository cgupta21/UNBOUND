const PCVehicles = (() => {
  // --- Steering & Input Resolution ---

  function computeTurn(input, vehicle, clamp) {
    const keyTurn = +!!input.right - +!!input.left;
    return clamp(input.left || input.right ? keyTurn : vehicle ? input.mouseSteer || 0 : 0, -1, 1);
  }

  // --- Helicopter Flight, Altitude & Landing ---

  function stepHelicopter(v, p, input, forward, turn, dt, env) {
    const { buildings, props, xs, zs, nearbyCars, traffic, dist, clamp } = env;
    const clearance = (x, z) => {
      let floor = x < -40 ? 3 : 0;
      for (const b of buildings)
        if (Math.abs(b.x - x) < b.w / 2 + 2 && Math.abs(b.z - z) < b.d / 2 + 2)
          floor = Math.max(floor, b.h + 5);
      for (const item of props)
        if (dist(item, { x, z }) < 2.1)
          floor = Math.max(floor, item.kind === 'palm' ? 12 : item.kind === 'lamp' ? 7 : 4);
      for (const laneX of xs)
        for (const laneZ of zs)
          for (const side of [-1, 1])
            if (Math.hypot(x - laneX - side * 8.75, z - laneZ - side * 8.75) < 2)
              floor = Math.max(floor, 6);
      const point = { x, z };
      const blocksLanding = c => c !== v && dist(c, point) < 3.4;
      if (nearbyCars(point, 3.4).some(blocksLanding) || traffic.some(blocksLanding))
        floor = Math.max(floor, 3);
      return floor;
    };
    const floor = clearance(v.x, v.z),
      lift = Number(!!input.rise) - Number(!!input.descend);
    if (lift > 0) v.alt = Math.min(75, v.alt + dt * 8);
    else if (lift < 0) v.alt = Math.min(v.alt, Math.max(floor, v.alt - dt * 6));
    v.h += turn * dt * 1.45;
    if (v.alt > 0.6) {
      v.speed = clamp(
        (v.speed + forward * 12 * dt) * Math.exp(-dt * (input.brake ? 3 : forward ? 0.24 : 1.6)),
        -10,
        28
      );
      const x = clamp(v.x + Math.sin(v.h) * v.speed * dt, -129, 419),
        z = clamp(v.z - Math.cos(v.h) * v.speed * dt, -215, 147);
      if (v.alt >= clearance(x, z)) {
        v.x = x;
        v.z = z;
      } else v.speed = 0;
    } else v.speed = 0;
    Object.assign(p, { x: v.x, z: v.z, h: v.h });
  }

  // --- Boat Movement & Steering ---

  function stepBoat(v, p, input, forward, turn, dt, env) {
    const { dist, clamp } = env;
    const previous = { x: v.x, z: v.z };
    v.speed = clamp(
      (v.speed + forward * dt * 8) * Math.exp(-dt * (input.brake ? 3 : forward ? 0.17 : 0.65)),
      -5,
      22
    );
    v.h += turn * dt * 1.35 * clamp(v.speed / 4, -1, 1);
    v.x = clamp(v.x + Math.sin(v.h) * v.speed * dt, -130, -44);
    v.z = clamp(v.z - Math.cos(v.h) * v.speed * dt, -211, 141);
    v.waterSpeed = dist(v, previous) / Math.max(dt, 0.00001);
    Object.assign(p, { x: v.x, z: v.z, h: v.h });
  }

  // --- Car & Motorcycle Acceleration, Braking & Steering ---

  function stepRoadVehicle(v, input, forward, turn, dt, clamp) {
    const accel =
      forward > 0 ? (v.speed < 0 ? 15 : 8.5) : forward < 0 ? (v.speed > 0 ? -17 : -5.5) : 0;
    v.speed += accel * dt * (v.bike ? 1.28 : 1);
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

  function disembarkBoat(v, p) {
    v.speed = 0;
    v.steer = 0;
    Object.assign(p, { car: null, x: -39, z: v.z, h: Math.PI / 2 });
  }

  function findExitSpot(v, env) {
    const { allowed, traffic, cars, dist } = env;
    const spots = [-1, 1, -1.6, 1.6, -2, 2].map(n => ({
      x: v.x + Math.cos(v.h) * 2.1 * n,
      z: v.z + Math.sin(v.h) * 2.1 * n,
    }));
    return spots.find(
      s => allowed(s, 0.4) && ![...traffic, ...cars].some(c => c !== v && dist(c, s) < 1.55)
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
    disembarkBoat,
    findExitSpot,
    exitVehicle,
    enterVehicle,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCVehicles;
