const PCRenderLighting = (() => {
  // --- Day/Night Cycle, Headlight Uniforms & Emergency Lightbars ---

  function night(clock, clamp) {
    return clamp(Math.min((clock - 5) / 2, (20.5 - clock) / 2.3), 0, 1);
  }

  function buildHeadlights(traffic, cars, player, vehicle, dist) {
    // Keep the same stable tie order without sorting the full persistent fleet.
    const emitters = [],
      ranges = [];
    for (const vehicles of [traffic, cars])
      for (const c of vehicles) {
        if (c.boat || c.heli) continue;
        const range = dist(c, player);
        let i = 0;
        while (i < 4 && ranges[i] <= range) i++;
        if (i === 4) continue;
        for (let j = Math.min(3, ranges.length); j > i; j--) {
          ranges[j] = ranges[j - 1];
          emitters[j] = emitters[j - 1];
        }
        ranges[i] = range;
        emitters[i] = c;
      }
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
if (typeof module !== 'undefined' && module.exports) module.exports = PCRenderLighting;
