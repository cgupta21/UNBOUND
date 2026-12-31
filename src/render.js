function createRenderer(canvas) {
  // --- Rendering Engine & Scene Orchestration ---

  const { xs, zs, clamp, seed, buildings, lots, props, docks, rooms, angle, dist } = PC,
    pi = Math.PI;
  const engine = PCRenderEngine.createEngine(canvas);
  const { gl, sky, mesh, su, mu, quadBuf, tint, Geo, cached, draw, applyScene, setLabels } = engine;

  const env = PCRenderEnv.createEnvironment({
    gl,
    Geo,
    tint,
    seed,
    xs,
    zs,
    buildings,
    lots,
    props,
    docks,
    rooms,
    setLabels,
  });
  const { baseMesh, staticMeshes, lights, interior, signalMesh, beaconMesh, filmMesh } = env;

  const models = PCRenderVehicles.createVehicleModels({ Geo, tint });
  const { carModel, speedboat, helicopter, blades, motorcycle, rider, personModel, patrolLivery } =
    models;

  const cam = PCRenderCamera.createCamera({ canvas, buildings, angle });
  const { night, buildHeadlights, drawBar } = PCRenderLighting;
  const MESH_ATTRS = ['pos', 'col', 'uv', 'mat'];
  const coarseQuery = matchMedia('(any-pointer:coarse)');

  function render(game, mode, dt, look) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      maxDpr = coarseQuery.matches ? 1.5 : 2,
      dpr = Math.min(devicePixelRatio || 1, maxDpr, 2560 / Math.max(1, w));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);

    const p = game.player,
      v = game.vehicle,
      intro = mode === 'title';
    const { eye, right, up, forward, lens, aspect } = cam.update(game, mode, dt, look, w, h);
    const light = !intro && game.room ? 1 : night(game.clock, clamp);

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(sky);
    applyScene(su, right, up, forward, lens, aspect, light, game.time);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(su.a);
    gl.vertexAttribPointer(su.a, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(su.a);

    gl.useProgram(mesh);
    gl.enable(gl.DEPTH_TEST);
    applyScene(mu, right, up, forward, lens, aspect, light, game.time);

    const { roadCars, lamps } = buildHeadlights(game.traffic, game.cars, p, v, dist);
    gl.uniform4fv(mu['roadCars[0]'], roadCars);
    gl.uniform4fv(mu.lamps, lamps);
    let lensPower = 1;
    gl.uniform1f(mu.lensPower, 1);
    gl.uniform3fv(mu.eye, eye);
    gl.uniform1i(mu.atlas, 0);
    for (let i = 0; i < MESH_ATTRS.length; i++) gl.enableVertexAttribArray(mu[MESH_ATTRS[i]]);

    if (!intro && game.room) {
      const r = game.room,
        q = game.inside;
      draw(cached('room' + r.id, () => interior(r)));
      draw(
        cached('host' + r.id, () => personModel(r.color, '#b18164', 2)),
        0,
        0.04,
        -3.35,
        Math.PI
      );
      draw(
        cached('player', () => personModel('#d77d5a', '#b68263', 1)),
        q.x,
        0.04,
        q.z,
        q.h,
        q.walk
      );
      for (let i = 0; i < MESH_ATTRS.length; i++) gl.disableVertexAttribArray(mu[MESH_ATTRS[i]]);
      return;
    }

    draw(baseMesh);
    for (let i = 0; i < staticMeshes.length; i++) {
      const c = staticMeshes[i];
      if (cam.visible(c.x, c.z, 69, 430, c.bounds)) draw(c.m);
    }

    function drawVehicle(c) {
      if (!cam.visible(c.x, c.z, 6, 148)) return;
      if (c.heli) {
        draw(cached('helicopter', helicopter), c.x, c.alt + 0.17, c.z, c.h);
        drawBar(engine, c.x, c.alt + 1.94, c.z, c.h, 0);
        draw(cached('blades', blades), c.x, c.alt + 2.42, c.z, c === v ? game.time * 25 : c.h);
        return;
      }
      if (c.policeBoat) return;
      const nextPower = !c.lightsOff && (c === v || c.a || c.cruiser) ? 1 : 0;
      if (nextPower !== lensPower) {
        lensPower = nextPower;
        gl.uniform1f(mu.lensPower, lensPower);
      }
      if (c.patrol || c.cruiser) {
        const paint = c.cruiser && PC.carColors.includes(c.color) ? c.color : '#24272d';
        draw(
          cached('interceptor' + paint, () => carModel(paint, 1)),
          c.x,
          0.08,
          c.z,
          c.h
        );
      } else
        draw(
          cached((c.boat ? 's' : c.bike ? 'b' : 'c') + c.color + c.style, () =>
            c.boat ? speedboat(c.color) : c.bike ? motorcycle(c.color) : carModel(c.color, c.style)
          ),
          c.x,
          0.08,
          c.z,
          c.h
        );
      if ((c.bike || c.boat) && (c === v || (c.bike && c.a)))
        draw(cached('rider', rider), c.x, 0.08, c.z, c.h);
    }

    for (let i = 0; i < game.traffic.length; i++) drawVehicle(game.traffic[i]);
    for (let i = 0; i < game.cars.length; i++) drawVehicle(game.cars[i]);

    for (let i = 0; i < game.cars.length; i++) {
      const c = game.cars[i];
      if (c.cruiser && cam.visible(c.x, c.z, 4, 148)) {
        draw(cached('interceptorTrim', patrolLivery), c.x, 0.08, c.z, c.h);
        drawBar(engine, c.x, 1.77, c.z, c.h, 0);
      }
    }

    const air = game.air;
    if (air && cam.visible(air.x, air.z, 20, 200)) {
      draw(cached('helicopter', helicopter), air.x, air.alt, air.z, air.h);
      drawBar(engine, air.x, air.alt + 1.77, air.z, air.h, 1 + (Math.floor(game.time * 5) % 2));
      draw(cached('blades', blades), air.x, air.alt + 2.25, air.z, game.time * 25);
    }

    function drawMarineBoat(boat, isMarine) {
      if (!cam.visible(boat.x, boat.z, 4, 160)) return;
      draw(
        cached('marineHull', () => speedboat('#252a32', true)),
        boat.x,
        0.1,
        boat.z,
        boat.h
      );
      drawBar(
        engine,
        boat.x,
        1.61,
        boat.z,
        boat.h,
        isMarine ? 1 + (Math.floor(game.time * 5) % 2) : 0
      );
    }

    for (let i = 0; i < game.marine.length; i++) drawMarineBoat(game.marine[i], true);
    if (game.harborBoat) drawMarineBoat(game.harborBoat, false);
    for (let i = 0; i < game.cars.length; i++) {
      const c = game.cars[i];
      if (c.policeBoat) drawMarineBoat(c, false);
    }

    const unit = game.officer;
    if (unit && cam.visible(unit.x, unit.z, 3, 140))
      draw(
        cached('officer', () => personModel('#334f76', '#a87961', 1)),
        unit.x,
        0.2,
        unit.z,
        unit.h,
        unit.walk
      );

    for (const cop of game.patrols)
      if (cam.visible(cop.x, cop.z, 4, 148)) {
        const flash = game.alert ? 1 + (Math.floor(game.time * 5 + cop.id) % 2) : 0;
        draw(cached('interceptorTrim', patrolLivery), cop.x, 0.08, cop.z, cop.h);
        drawBar(engine, cop.x, 1.77, cop.z, cop.h, flash);
      }

    for (const l of lights)
      if (cam.visible(l.x, l.z, 3, 100)) {
        const phase = PC.signal(l.ix, l.iz, game.time),
          ns = phase >= 0.4 && phase < 7.4 ? 2 : phase >= 7.4 && phase < 8 ? 1 : 0,
          ew = phase >= 8.4 && phase < 15.4 ? 2 : phase >= 15.4 ? 1 : 0;
        draw(
          cached('l' + ns + ew, () => signalMesh(ns, ew)),
          l.x,
          0,
          l.z,
          l.f < 0 ? pi : 0
        );
      }

    for (const n of game.people)
      if (
        n.state !== 'riding' &&
        cam.visible(n.x, n.z, 2, 110) &&
        (n.retireAfter === undefined || dist(n, p) < PC.displacedDriverRange)
      ) {
        draw(
          cached('p' + n.color + n.skin + (n.id % 3) + !!n.protest, () =>
            personModel(n.color, n.skin, n.id, !!n.protest)
          ),
          n.x,
          0.2,
          n.z,
          n.h,
          n.wait > 0 || n.state === 'host' ? 0 : n.step
        );
      }

    if (!v && !intro)
      draw(
        cached('player', () => personModel('#d77d5a', '#b68263', 1)),
        p.x,
        0.19,
        p.z,
        p.h,
        p.walk
      );

    if (!intro) {
      const o = game.objective();
      if (o) draw(beaconMesh, o.x, 0, o.z, game.time * 0.35);
      PC.film.forEach((f, i) => {
        if (!game.found.includes(i) && cam.visible(f.x, f.z, 2, 65))
          draw(filmMesh, f.x, 0.15 + Math.sin(game.time * 2) * 0.1, f.z, game.time);
      });
    }

    for (let i = 0; i < MESH_ATTRS.length; i++) gl.disableVertexAttribArray(mu[MESH_ATTRS[i]]);
  }

  return {
    render,
    project: cam.project,
    reset: cam.reset,
  };
}
