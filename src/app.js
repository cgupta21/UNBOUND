(() => {
  // --- Application Initialization & Module Wiring ---

  const $ = id => document.getElementById(id),
    world = $('world');
  let saved = PCSave.loadSave();
  const game = new PC.Game(saved);
  let renderer;
  try {
    renderer = createRenderer(world);
  } catch (e) {
    $('error').hidden = false;
    $('error').textContent = e.message;
    return;
  }

  let mode = 'title',
    dialog = '',
    last = performance.now(),
    lastHud = -1,
    lastSave = 0,
    look = game.player.h,
    waypoint = null,
    input = null;

  if (PCSave.isValidSave(saved)) $('begin').innerHTML = 'Continue game <span>▶</span>';

  function district(p) {
    return p.x < -8
      ? 'Coral Beach'
      : p.x < 15
        ? 'Ocean Drive'
        : p.x > 272
          ? 'Galleria District'
          : p.x > 210
            ? 'East Keys'
            : p.x > 144
              ? 'Skyline Heights'
              : p.z < -68
                ? 'Arts Quarter'
                : p.z < 0
                  ? 'Marina Gardens'
                  : 'Palma District';
  }
  $('titlePlace').textContent = district(game.cars[0]);

  const saveManager = PCSave.createSaveManager({
    getGame: () => game,
    getMode: () => mode,
  });

  const audio = PCAudio.createAudio({
    $,
    getGame: () => game,
    getMode: () => mode,
    getDialog: () => dialog,
    dist: PC.dist,
  });
  $('sound').onclick = audio.toggle;

  const map = PCMap.createMap({
    $,
    PC,
    getGame: () => game,
    getWaypoint: () => waypoint,
    setWaypoint: v => {
      waypoint = v;
    },
  });

  const ui = PCUI.createUI({
    $,
    PC,
    getGame: () => game,
    getMode: () => mode,
    setMode: v => {
      mode = v;
    },
    getDialog: () => dialog,
    setDialog: v => {
      dialog = v;
    },
    setSaved: v => {
      saved = v;
    },
    setLook: v => {
      look = v;
    },
    getWaypoint: () => waypoint,
    setWaypoint: v => {
      waypoint = v;
    },
    getInput: () => input,
    renderer,
    saveManager,
    map,
    district,
    onResumeTime: () => {
      last = performance.now();
    },
  });

  // --- Start Controls ---

  function start() {
    if (!audio.isInitialized()) audio.toggle();
    mode = 'play';
    document.body.classList.add('live');
    look = game.player.h;
    renderer.reset();
    last = performance.now();
    game.notify(
      PCSave.isValidSave(saved) ? 'Welcome back to UNBOUND' : 'Welcome to Ocean Drive',
      matchMedia('(any-pointer:coarse)').matches
        ? 'Tap Jobs to find work.'
        : 'WASD to move · Drag mouse to steer · F to board or exit'
    );
    ui.updateHud();
    saveManager.save();
  }

  $('skylineStart').onclick = () => {
    const car = game.cars[0];
    game.inside = null;
    game.clock = 18.55;
    Object.assign(car, { x: 139.25, z: 49, h: 0, speed: 0, steer: 0 });
    Object.assign(game.player, { x: car.x, z: car.z, h: 0, car: car.id });
    start();
    game.notify('Sunset drive', 'Skyline Heights');
  };

  $('begin').onclick = start;

  $('walkStart').onclick = () => {
    saveManager.resetOnFoot(saved);
    start();
    game.notify(
      'On foot',
      matchMedia('(any-pointer:coarse)').matches
        ? 'Drag to walk. Tap Board beside a vehicle.'
        : 'WASD or arrows to walk · Shift to sprint · Enter to ride'
    );
  };

  // --- Game Commands & Input Bindings ---

  function command(cmd) {
    if (game.busted) return;
    if (mode !== 'play') return;
    if (['pause', 'map', 'jobs', 'help'].includes(cmd)) {
      ui.show(cmd);
      return;
    }
    if (dialog) return;
    if (cmd === 'lights' && game.vehicle && !game.vehicle.boat && !game.vehicle.heli) {
      game.vehicle.lightsOff = !game.vehicle.lightsOff;
      game.notify(game.vehicle.lightsOff ? 'Headlights off' : 'Headlights on');
    }
    if (cmd === 'car') {
      input.endDrag();
      const before = game.notice;
      if (game.toggleCar()) {
        if (before === game.notice)
          game.notify(
            game.vehicle
              ? game.vehicle.heli
                ? 'Helicopter'
                : game.vehicle.policeBoat
                  ? 'Police launch'
                  : game.vehicle.boat
                    ? 'Speedboat'
                    : game.vehicle.bike
                      ? 'Motorcycle'
                      : 'Driving'
              : 'On foot',
            game.vehicle ? 'F to dismount or exit' : 'Walk beside a vehicle and press F or Enter.'
          );
        look = game.player.h;
        renderer.reset();
        saveManager.save();
      }
    }
    if (cmd === 'act') {
      if (game.room && game.atHost()) ui.show('talk');
      else if (game.room || game.entrance()) {
        if (game.doorway()) {
          renderer.reset();
          input.clear();
          saveManager.save();
        }
      } else if (
        game.vehicle &&
        PC.dist(game.player, PC.garage) < 10.5 &&
        Math.abs(game.vehicle.speed) < 1.7
      )
        ui.show('garage');
      else game.interact();
    }
    ui.updateHud();
  }

  input = createInput({
    world,
    stick: $('stick'),
    panel: ui.panel,
    clamp: PC.clamp,
    isPlaying: () => mode === 'play',
    getDialog: () => dialog,
    isBusted: () => !!game.busted,
    getVehicle: () => game.vehicle,
    onCommand: command,
    onCloseDialog: ui.close,
    onLookDelta: delta => {
      look += delta;
    },
    onBlurPause: () => {
      if (mode === 'play' && !dialog) ui.show('pause');
    },
    onHiddenPause: () => {
      saveManager.save();
      if (mode === 'play' && !dialog) ui.show('pause');
    },
  });
  window.addEventListener('pagehide', saveManager.save);

  // --- Main Simulation & Render Loop ---

  let accumulator = 0;
  const fixed = 1 / 120;
  function frame(now) {
    const dt = Math.min(0.12, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (!dialog) {
      const state = input.getState();
      accumulator += dt;
      while (accumulator >= fixed) {
        if (mode === 'play') {
          if (!game.vehicle) look += input.lookTurn() * fixed * 1.8;
          game.tick(fixed, state, look);
        } else {
          for (const c of game.traffic) game.trafficTick(c, fixed);
          for (const n of game.people) game.pedTick(n, fixed);
          game.time += fixed;
        }
        accumulator -= fixed;
      }
      renderer.render(game, mode, dt, look);
      if (mode === 'play' && now - lastHud > 110) {
        ui.updateHud();
        lastHud = now;
      }
      if (mode === 'play' && (game.dirty || now - lastSave > 4500)) {
        saveManager.save();
        lastSave = now;
      }
    }
    audio.tick();
    requestAnimationFrame(frame);
  }

  world.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    saveManager.save();
    $('error').hidden = false;
    $('error').textContent =
      'Graphics interrupted. Reload this page to resume from your last save.';
  });

  renderer.render(game, 'title', 0.1, look);
  requestAnimationFrame(frame);
})();
