(() => {
  // --- Application Initialization & Module Wiring ---

  const $ = id => document.getElementById(id),
    world = $('world');
  const loaded = PCSave.loadSave();
  let saved = loaded.data;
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
    input = null,
    graphicsLost = false;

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

  const saveManager = PCSave.createSaveManager({
    getGame: () => game,
    getMode: () => mode,
    getLook: () => look,
    loaded,
    onWarning: text => {
      $('saveWarning').textContent = text;
      if (dialog === 'pause' && text) {
        const note = $('panelBody').querySelector('.panelnote');
        if (note) note.textContent = 'Saving is unavailable. ' + text;
        if (!saveManager.canArchive()) $('panelBody').querySelector('[data-ui=archive]')?.remove();
      }
    },
  });

  const audio = PCAudio.createAudio({
    $,
    getGame: () => game,
    getMode: () => mode,
    getDialog: () => dialog,
    dist: PC.dist,
  });
  $('sound').onclick = audio.toggle;
  document.addEventListener('visibilitychange', () => audio.setHidden(document.hidden));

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
    getLook: () => look,
    getWaypoint: () => waypoint,
    setWaypoint: v => {
      waypoint = v;
    },
    getInput: () => input,
    getRenderer: () => renderer,
    saveManager,
    map,
    audio,
    startGame,
    district,
    onResumeTime: () => {
      last = performance.now();
    },
  });

  ui.refreshTitle(PCSave.isValidSave(saved));

  // --- Start Controls ---

  function start(heading = game.player.h) {
    game.validateStart();
    audio.start();
    mode = 'play';
    document.body.classList.add('live');
    look = heading;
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

  function startGame(choice) {
    if (choice === 'driveStart') return start();
    if (choice === 'walkStart') return walkStart();
    if (game.busted || (game.vehicle?.heli && game.vehicle.alt > 0.05)) {
      start();
      if (!game.busted) game.notify('Land before exiting', 'Hold C over clear ground.');
      return;
    }
    const ready = game.startSunset();
    start();
    if (ready) game.notify('Sunset drive', 'Skyline Heights');
  }

  $('begin').onclick = () =>
    start(!game.vehicle && Number.isFinite(saved?.look) ? saved.look : game.player.h);

  function walkStart() {
    const ready = saveManager.resetOnFoot(saved);
    const failure = game.notice;
    start();
    if (!ready) {
      game.notice = failure;
      return;
    }
    game.notify(
      'On foot',
      matchMedia('(any-pointer:coarse)').matches
        ? 'Drag to walk. Tap Board beside a vehicle.'
        : 'WASD to walk · Shift to sprint · Space to jump · F to ride'
    );
  }

  // --- Game Commands & Input Bindings ---

  function command(cmd) {
    if (game.busted || graphicsLost) return;
    if (mode !== 'play') return;
    if (['pause', 'map', 'jobs', 'help'].includes(cmd)) {
      ui.show(cmd);
      return;
    }
    if (dialog) return;
    if (cmd === 'jump') {
      game.jump();
      return;
    }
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
              : game.swimming
                ? 'Swimming'
                : 'On foot',
            game.vehicle
              ? 'F to dismount or exit'
              : game.swimming
                ? 'Swim to shore or board a nearby boat.'
                : 'Walk beside a vehicle and press F or Enter.'
          );
        look = game.player.h;
        renderer.reset();
        saveManager.save();
      }
    }
    if (cmd === 'act' && !game.motion.air && !game.swimming) {
      if (game.prioritizeStreetObjective()) game.interact();
      else if (game.room && game.atHost()) ui.show('talk');
      else if (game.room || game.entrance()) {
        if (game.doorway()) {
          renderer.reset();
          input.clear();
          saveManager.save();
        }
      } else if (game.canRespray()) ui.show('garage');
      else game.interact();
    }
    ui.updateHud();
  }

  input = createInput({
    world,
    stick: $('stick'),
    panel: ui.panel,
    clamp: PC.clamp,
    isPlaying: () => mode === 'play' && !graphicsLost,
    getDialog: () => dialog,
    isBusted: () => !!game.busted,
    getVehicle: () => game.vehicle,
    onCommand: command,
    onCloseDialog: ui.close,
    onLookDelta: delta => {
      look += delta;
    },
    onBlurPause: () => {
      if (mode === 'play' && !dialog && !game.busted) ui.show('pause');
    },
    onHiddenPause: () => {
      saveManager.save();
      if (mode === 'play' && !dialog && !game.busted) ui.show('pause');
    },
  });
  window.addEventListener('pagehide', saveManager.save);
  window.addEventListener('resize', () => {
    // The frame loop skips drawing behind dialogs. Reproject without advancing play.
    if (dialog && !graphicsLost && world.clientWidth && world.clientHeight)
      renderer.render(game, mode, 0, look);
  });

  // --- Main Simulation & Render Loop ---

  let accumulator = 0;
  const fixed = 1 / 120;
  function frame(now) {
    const dt = Math.min(0.12, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (!dialog && !graphicsLost) {
      const state = input.getState();
      accumulator += dt;
      while (accumulator >= fixed) {
        if (mode === 'play') {
          if (!game.vehicle) look += input.lookTurn() * fixed * 1.8;
          game.tick(fixed, state, look);
        } else if (!game.alert) {
          game.streetTick(fixed);
          game.time += fixed;
        }
        accumulator -= fixed;
      }
      renderer.render(game, mode, dt, look);
      if (mode === 'play' && now - lastHud > 110) {
        ui.updateHud();
        lastHud = now;
      }
      if (
        mode === 'play' &&
        ((game.dirty && saveManager.isStorageAvailable()) || now - lastSave > 4500)
      ) {
        saveManager.save();
        lastSave = now;
      }
    }
    audio.tick();
    requestAnimationFrame(frame);
  }

  world.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    graphicsLost = true;
    input.clear();
    saveManager.save();
    if (mode === 'play' && !dialog && !game.busted) ui.show('pause');
    $('error').hidden = false;
    $('error').textContent = 'Graphics interrupted. Waiting for the browser to restore WebGL.';
  });
  world.addEventListener('webglcontextrestored', () => {
    try {
      renderer = createRenderer(world);
      renderer.render(game, mode, 0, look);
      last = performance.now();
      graphicsLost = false;
      $('error').hidden = true;
      $('error').textContent = '';
    } catch {
      $('error').textContent = 'Graphics could not recover. Reload this page to continue.';
    }
  });

  renderer.render(game, 'title', 0.1, look);
  requestAnimationFrame(frame);
})();
