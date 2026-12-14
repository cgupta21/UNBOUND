const PCRenderLighting = (() => {
  // --- Day/Night Cycle, Headlight Uniforms & Emergency Lightbars ---

  function night(clock, clamp) {
    return clamp(Math.min((clock - 5) / 2, (20.5 - clock) / 2.3), 0, 1);
  }

  function buildHeadlights(traffic, cars, player, vehicle, dist) {
    const emitters = [...traffic, ...cars]
      .filter(c => !c.boat && !c.heli)
      .sort((a, b) => dist(a, player) - dist(b, player))
      .slice(0, 4);
    const roadCars = [],
      lamps = [];
    for (let i = 0; i < 4; i++) {
      const c = emitters[i];
      roadCars.push(c?.x ?? 3000, c?.z ?? 3000, Math.sin(c?.h || 0), -Math.cos(c?.h || 0));
      lamps.push(c && !c.lightsOff && (c === vehicle || c.a || c.cruiser) ? 1 : 0);
    }
    return { roadCars, lamps };
  }

  function emergencyBar(Geo, phase) {
    const g = new Geo();
    g.box(0, 0, 0, 1.13, 0.08, 0.34, '#22262d');
    for (const side of [-1, 1]) {
      const on = phase === (side < 0 ? 1 : 2);
      g.box(side * 0.26, 0.08, 0, 0.47, 0.14, 0.29, on ? '#ff7040' : '#cd4829', on ? 2 : 0);
    }
    return g.upload();
  }

  function drawBar(engine, x, y, z, h, phase) {
    engine.draw(
      engine.cached('fleetBar' + phase, () => emergencyBar(engine.Geo, phase)),
      x,
      y,
      z,
      h
    );
  }

  return {
    night,
    buildHeadlights,
    drawBar,
  };
})();
