const PCMotion = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');
  const { angle, clamp, dist, docks, solids } = env;
  const gravity = 20,
    launchSpeed = 6.1;
  const umbrellas = env.props.filter(p => p.kind === 'umbrella');
  const benches = env.props.filter(p => p.kind === 'bench');
  const kiosks = env.props.filter(p => p.kind === 'kiosk');
  const buoy = { x: -91, z: -65 };

  // Player-only extension to the west of the street collision grid. Keep
  // vehicles, pedestrians and pursuing officers on their existing grids.
  function coast(x, z) {
    return (
      x < -40.6 &&
      x >= -130 &&
      z >= -211 &&
      z <= 141 &&
      (x - buoy.x) ** 2 + (z - buoy.z) ** 2 >= 1 &&
      !docks.some(d => Math.abs(x + 42) < 0.51 && Math.abs(Math.abs(z - d.z) - 1) < 0.51)
    );
  }
  function onJetty(x, z) {
    return x <= -34.7 && x >= -42.75 && docks.some(d => Math.abs(d.z - z) < 1.05);
  }
  function water(p) {
    return p.x < -42.5 && !onJetty(p.x, p.z);
  }
  // Match the walkable levels in rendering/environment.js. Paint and seams
  // share a level so crossing a road marking doesn't create a jump.
  function floor(p, inside) {
    if (inside) return 0.04;
    const { x, z } = p;
    if (x < -21) {
      if (onJetty(x, z)) return 0.28;
      if ((x + 24) ** 2 + (z - 49) ** 2 <= 4.2 ** 2) return 0.25;
      return x < -42.5 ? -0.16 : -0.04;
    }
    if (x < -8) return 0.13;
    const dx = Math.abs(x - 68 * Math.round(x / 68)),
      dz = Math.abs(z - 68 * Math.round(z / 68));
    if (dx <= 8 || dz <= 8) return 0.035;
    if (x >= 8 && x <= 400 && z >= -196 && z <= 128) return Math.min(dx, dz) < 12 ? 0.18 : 0.21;
    return -0.08;
  }
  // A jumping character still occupies the whole standing footprint. Cap
  // upward travel below overhangs, and block entry from above their rim.
  function headroom(p, nearby) {
    let ceiling = Infinity;
    if (p.x < -28 && umbrellas.some(u => dist(p, u) < 1.91)) ceiling = 2.1;
    if (Math.abs(p.x + 20) < 3.2 && kiosks.some(k => Math.abs(p.z - k.z) < 2.1)) ceiling = 2.68;
    if (nearby(p, 4.1).some(v => v.heli && v.alt < 1 && dist(p, v) < 4.1))
      ceiling = Math.min(ceiling, 2.42);
    return ceiling - floor(p, false) - 1.84;
  }
  function sceneryBlocks(a, b) {
    if (b.x < -28 && umbrellas.some(u => collision.crossesCircle(a, b, u, 0.47))) return true;
    if (b.x < -40.6 && collision.crossesCircle(a, b, buoy, 1)) return true;
    // Let legacy saves that overlap decorative seating walk out.
    return benches.some(
      o =>
        Math.abs(b.x - o.x) < 0.81 &&
        Math.abs(b.z - o.z) < 1.4 &&
        (Math.abs(a.x - o.x) >= 0.81 || Math.abs(a.z - o.z) >= 1.4)
    );
  }
  // Transient state. A saved position always restores on its support surface.
  function create() {
    return {
      height: 0,
      vy: 0,
      air: false,
      land: 0,
      phase: 0,
      weight: 0,
      run: 0,
      speed: 0,
      swim: 0,
      stroke: 0,
      lead: 1,
    };
  }
  function jump(g) {
    const m = g.motion;
    if (g.busted || g.vehicle || g.swimming || m.air || m.land > 0.09) return false;
    m.air = true;
    m.vy = launchSpeed;
    m.land = 0;
    m.lead = m.phase < 0.5 ? 1 : -1;
    return true;
  }

  function moveOutside(g, p, dx, dz, nearby) {
    const old = { x: p.x, z: p.z };
    if (Math.min(p.x, p.x + dx) < -40.6) {
      if (coast(p.x + dx, p.z) || collision.allowedXY(p.x + dx, p.z, 0.4, solids)) p.x += dx;
      if (coast(p.x, p.z + dz) || collision.allowedXY(p.x, p.z + dz, 0.4, solids)) p.z += dz;
    } else collision.move(p, dx, dz, 0.4, solids);
    const blocks = v => collision.blocksWalk(old, p, v, 0.4);
    if (
      sceneryBlocks(old, p) ||
      (g.motion.air &&
        g.motion.height + floor(old, false) > headroom(p, nearby) + floor(p, false)) ||
      nearby(p, 3.5).some(blocks) ||
      g.traffic.some(blocks) ||
      (g.harborBoat && blocks(g.harborBoat)) ||
      g.marine.some(blocks) ||
      (g.officer && collision.crossesCircle(old, p, g.officer, 0.72))
    ) {
      p.x = old.x;
      p.z = old.z;
    }
  }
  function step(g, dt, input, viewH, nearby, roomFree) {
    const inside = g.inside,
      p = inside || g.player,
      m = g.motion;
    const side = +!!input.right - +!!input.left,
      forward = +!!input.up - +!!input.down;
    const x = p.x,
      z = p.z,
      wasSwimming = g.swimming;
    const support = m.air ? floor(p, inside) : 0;
    if (side || forward) {
      const target = (inside ? 0 : viewH) + Math.atan2(side, forward);
      const fast = input.brake;
      const speed = wasSwimming
        ? fast
          ? 3.1
          : 2.1
        : inside
          ? fast
            ? 5.2
            : 3.2
          : fast
            ? 6.2
            : 3.5;
      // Start and stop immediately. Ease changes of pace without adding
      // drift to precision approaches or changing diagonal reach.
      m.speed =
        m.speed && !wasSwimming ? m.speed + clamp(speed - m.speed, -36 * dt, 30 * dt) : speed;
      const distance = m.speed * dt,
        dx = Math.sin(target) * distance,
        dz = -Math.cos(target) * distance;
      if (inside) {
        if (roomFree(p.id, x + dx, z)) p.x += dx;
        if (roomFree(p.id, p.x, z + dz)) p.z += dz;
      } else moveOutside(g, p, dx, dz, nearby);
      const facing =
        Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-7 ? Math.atan2(p.x - x, z - p.z) : target;
      const turn = (wasSwimming ? 8 : 18) * dt;
      p.h += clamp(angle(p.h, facing), -turn, turn);
    } else m.speed = 0;
    const travelled = Math.hypot(p.x - x, p.z - z);
    if (m.air) {
      m.height += support - floor(p, inside) + (m.vy - 0.5 * gravity * dt) * dt;
      m.vy -= gravity * dt;
      if (!inside && m.vy > 0) {
        const limit = headroom(p, nearby);
        if (m.height >= limit) {
          m.height = limit;
          m.vy = 0;
        }
      }
      if (m.height <= 1e-8 && m.vy <= 0) {
        m.height = m.vy = 0;
        m.air = false;
        m.land = g.swimming ? 0 : 0.18;
      } else m.height = Math.max(0, m.height);
    } else m.land = Math.max(0, m.land - dt);
    const swimming = g.swimming;
    if (wasSwimming !== swimming) g.dirty = true;
    // Stand up in the shallows before stepping onto dry sand.
    const depth = swimming ? clamp((-42.5 - p.x) * 1.6, 0, 1) : 0;
    m.swim = Math.min(depth, m.swim + dt * 4);
    m.weight += clamp(+(travelled > 1e-7) - m.weight, -dt * 7, dt * 10);
    m.run += clamp(+(!!input.brake && !swimming) - m.run, -dt * 6, dt * 6);
    if (swimming) m.stroke = (m.stroke + dt * 2.6 + travelled * 1.65) % env.TAU;
    else if (!m.air) {
      m.phase = (m.phase + travelled / (1.62 + 0.86 * m.run)) % 1;
      p.walk += travelled * 4;
    }
  }
  return { create, step, jump, floor, water, coast, launchSpeed };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCMotion;
