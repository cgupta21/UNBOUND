const PCUI = (() => {
  // --- Modal Dialogs, Panels, HUD & Arrest Overlay ---

  function createUI({
    $,
    PC,
    getGame,
    getMode,
    setMode,
    getDialog,
    setDialog,
    setSaved,
    setLook,
    getLook,
    getWaypoint,
    setWaypoint,
    getInput,
    getRenderer,
    saveManager,
    map,
    district,
    onResumeTime,
  }) {
    const panel = $('panel'),
      body = $('panelBody');
    let opener = null;
    let closeMap = null;

    function releaseMap() {
      if (!closeMap) return;
      closeMap();
      closeMap = null;
      body.replaceChildren();
    }

    function close() {
      if (!getDialog()) return;
      releaseMap();
      setDialog('');
      $('veil').hidden = true;
      getInput().clear();
      onResumeTime();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    }

    function show(which) {
      const game = getGame(),
        dialog = getDialog();
      if (which === dialog) {
        close();
        return;
      }
      if (!dialog) opener = document.activeElement;
      releaseMap();
      getInput().clear();
      if (getMode() === 'play') saveManager.save();
      setDialog(which);
      $('veil').hidden = false;
      const titles = {
        talk: [game.room?.label || '', '' + (game.room?.host || '')],
        jobs: ['COUNTY DISPATCH', 'Jobs'],
        map: ['UNBOUND', 'City map'],
        help: ['PLAYER GUIDE', 'Controls'],
        pause: ['UNBOUND', 'Paused'],
        garage: ['PALMA AUTO', 'Paint shop'],
      };
      $('panelTag').textContent = titles[which][0];
      $('panelTitle').textContent = titles[which][1];
      body.replaceChildren();
      if (which === 'talk') {
        const r = game.room,
          o = game.objective();
        const handoff = o?.room === r.id;
        const c = PC.contracts.find(c => c.id === r.job);
        const line = handoff
          ? game.job.stage === 0
            ? 'Thanks for bringing this in. Take my signed receipt back.'
            : 'You made it. Here’s the pay we agreed on.'
          : game.job
            ? 'Finish your current job, then come see me.'
            : r.pitch;
        body.innerHTML =
          '<p>' +
          line +
          '</p><div class="dialogactions">' +
          (handoff
            ? '<button class="major" data-ui="handoff">Complete handoff</button>'
            : !game.job
              ? '<button class="major" data-job="' + c.id + '">Accept · $' + c.fee + '</button>'
              : '') +
          '<button class="ghost" data-ui="resume">Leave conversation</button></div>';
      }
      if (which === 'garage') {
        const names = [
          'Sunset coral',
          'Lagoon',
          'Marigold',
          'Sea salt',
          'Orchid',
          'Pacific blue',
          'Cherry',
        ];
        body.innerHTML =
          '<p class="panelnote">A respray costs $80. Your balance is $' +
          game.money +
          '.</p><div class="paintgrid">' +
          PC.carColors
            .map(
              (c, i) =>
                '<button class="ghost" data-paint="' +
                c +
                '" ' +
                (game.money < 80 || game.vehicle?.color === c ? 'disabled' : '') +
                '><i style="background:' +
                c +
                '"></i>' +
                names[i] +
                (game.vehicle?.color === c ? ' · Current' : '') +
                '</button>'
            )
            .join('') +
          '</div>';
      }
      if (which === 'help') {
        body.innerHTML =
          '<div class="controls">' +
          [
            ['Drive or walk', 'W A S D / arrows'],
            ['Brake or sprint', 'Space / Shift'],
            ['Helicopter climb / descend', 'Space / C'],
            ['Board, take or exit a vehicle', 'Enter or F'],
            ['Talk, collect, or deliver', 'E'],
            ['Toggle headlights', 'L'],
            ['Steer with mouse (optional)', 'Drag left / right'],
            ['Look around on foot', 'Drag / Q and R'],
            ['City map', 'M'],
            ['Jobs', 'J'],
            ['Pause or resume', 'Esc'],
          ]
            .map(([n, k]) => '<div><span>' + n + '</span><kbd>' + k + '</kbd></div>')
            .join('') +
          '</div><p class="panelnote">On touchscreens, drag the joystick to move or steer and drag the street view to look around on foot. Tap the minimap for the city map.</p>';
      }
      if (which === 'pause') {
        body.innerHTML =
          '<p class="panelnote">' +
          (saveManager.isStorageAvailable()
            ? 'Progress saved on this device.'
            : 'Saving is unavailable. ' + saveManager.warning()) +
          '</p>' +
          (saveManager.canArchive()
            ? '<p>Keep a backup of the original browser data before replacing it with this game.</p><button class="ghost" data-ui="archive">Back up original and save this game</button>'
            : '') +
          '<div class="dialogactions"><button class="major" data-ui="resume">Resume game</button><button class="ghost" data-ui="help">Controls</button><button class="ghost" data-ui="map">City map</button><button class="ghost" data-ui="title">Title screen</button></div>';
      }
      if (which === 'jobs') {
        const active = game.job;
        if (active) {
          const o = game.objective();
          body.innerHTML =
            '<div class="job"><div><small>ACTIVE · ' +
            o.contract.type.toUpperCase() +
            '</small><h3>' +
            o.contract.name +
            '</h3><p>' +
            o.action +
            ' at ' +
            o.label +
            '. ' +
            (o.mode === 'foot'
              ? 'Approach on foot.'
              : o.mode === 'boat'
                ? 'Stop your boat at the buoy.'
                : o.mode === 'car'
                  ? 'Stop your car at the marker.'
                  : 'Drive through the gate.') +
            '</p></div><b>$' +
            o.contract.fee +
            '</b></div><div class="dialogactions"><button class="major" data-ui="resume">Continue job</button><button class="ghost" data-ui="cancel">Abandon job</button></div>';
        } else
          body.innerHTML = PC.contracts
            .map(
              c =>
                '<article class="job"><div><small>' +
                c.type.toUpperCase() +
                ' · $' +
                c.fee +
                (game.done.includes(c.id) ? ' · COMPLETED' : '') +
                '</small><h3>' +
                c.name +
                '</h3><p>' +
                c.desc +
                '</p></div><button class="major" data-job="' +
                c.id +
                '">' +
                (game.done.includes(c.id) ? 'Replay' : 'Accept') +
                '</button></article>'
            )
            .join('');
        body.innerHTML +=
          '<div class="sectionline">' +
          game.done.length +
          ' / ' +
          PC.contracts.length +
          ' jobs completed &nbsp; · &nbsp; ' +
          game.found.length +
          ' / 5 lost film rolls recovered</div>';
      }
      if (which === 'map') {
        body.innerHTML =
          '<canvas id="mapFull" width="800" height="760" aria-label="City map. Click or tap a location to place a waypoint."></canvas><div class="legend"><span><i>▲</i> You</span><span><b>◆</b> Objective</span><span><em>●</em> Waypoint</span><span>▰ Parked vehicle · Pink square: entrance</span></div><p class="panelnote">Drag to pan. Scroll or pinch to zoom. Tap to set a waypoint.</p><div class="maptools"><button class="ghost" id="zoomOut" aria-label="Zoom out">−</button><button class="ghost" id="fitMap">Fit city</button><button class="ghost" id="locatePlayer">Show me</button><button class="ghost" id="zoomIn" aria-label="Zoom in">+</button></div><div class="dialogactions"><button class="ghost" data-ui="clear">Clear waypoint</button><button class="major" data-ui="resume">Back to game</button></div>';
        closeMap = map.openCityMap($('mapFull'));
        const btn = document.createElement('button');
        btn.className = 'ghost';
        btn.dataset.ui = 'garageRoute';
        btn.textContent = 'Route to paint shop';
        body.querySelector('.dialogactions').append(btn);
      }
      panel.focus();
      updateHud();
    }

    body.addEventListener('click', e => {
      const game = getGame();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.job) {
        game.startJob(b.dataset.job);
        saveManager.save();
        close();
        updateHud();
        return;
      }
      if (b.dataset.paint) {
        if (game.respray(b.dataset.paint)) {
          saveManager.save();
          close();
          updateHud();
        }
        return;
      }
      switch (b.dataset.ui) {
        case 'archive':
          if (saveManager.archive()) close();
          else {
            body.querySelector('.panelnote').textContent = saveManager.warning();
            b.disabled = !saveManager.canArchive();
          }
          break;
        case 'handoff':
          game.advance();
          saveManager.save();
          close();
          updateHud();
          break;
        case 'resume':
          close();
          break;
        case 'help':
        case 'map':
          show(b.dataset.ui);
          break;
        case 'garageRoute':
          setWaypoint({ ...PC.garage });
          close();
          game.notify('Paint shop marked', 'Palma Auto · South Palma District');
          break;
        case 'clear':
          setWaypoint(null);
          map.drawMap($('mapFull'), true);
          break;
        case 'cancel':
          game.endJob();
          game.notify('Job abandoned');
          saveManager.save();
          close();
          break;
        case 'title':
          saveManager.save();
          close();
          setMode('title');
          document.body.classList.remove('live');
          $('begin').innerHTML = 'Continue game <span>▶</span>';
          setSaved({ ...game.save(), look: getLook() });
          $('titlePlace').textContent = district(game.cars[0]);
          getRenderer().reset();
          break;
      }
    });

    $('closePanel').onclick = close;
    $('helpTitle').onclick = () => show('help');
    $('veil').addEventListener('click', e => {
      if (e.target === $('veil')) close();
    });

    $('release').onclick = () => {
      const game = getGame();
      game.busted = null;
      game.dirty = true;
      getInput().clear();
      setLook(game.player.h);
      getRenderer().reset();
      saveManager.save();
      updateHud();
    };

    const hud = {
      arrest: $('arrest'),
      arrestInfo: $('arrestInfo'),
      topCar: document.querySelector('.topbuttons [data-cmd=car]'),
      district: $('district'),
      roadName: $('roadName'),
      time: $('time'),
      money: $('money'),
      alertState: $('alertState'),
      speed: $('speed'),
      unit: $('unit'),
      gear: $('gear'),
      jobType: $('jobType'),
      jobTitle: $('jobTitle'),
      jobHint: $('jobHint'),
      touchBoard: document.querySelector('#touch [data-cmd=car]'),
      touchLights: $('touchLights'),
      touchBrake: document.querySelector('#touch [data-hold=brake]'),
      context: $('context'),
      notification: $('notification'),
      pin: $('pin'),
      mini: $('mini'),
    };
    const coarseQuery = matchMedia('(any-pointer:coarse)');
    const prevText = new Map();
    let prevContext = null;
    let prevNoticeKey = '';
    let prevPinVis = false;
    let prevPinLeft = '';
    let prevPinTop = '';
    let prevPinText = '';
    let prevFlying = null;
    let prevLightsHidden = null;
    let prevLightsPressed = null;
    let prevBrakeHidden = null;
    let prevAlertHidden = null;
    let prevArrestHidden = null;

    function setText(el, val) {
      if (prevText.get(el) === val) return;
      prevText.set(el, val);
      el.textContent = val;
    }

    function updateHud() {
      const game = getGame(),
        mode = getMode();
      const arrestHidden = !game.busted || mode !== 'play';
      if (arrestHidden !== prevArrestHidden) {
        prevArrestHidden = arrestHidden;
        hud.arrest.hidden = arrestHidden;
        if (!arrestHidden) $('release').focus({ preventScroll: true });
      }
      setText(hud.money, '$' + game.money);
      if (game.busted) {
        hud.alertState.hidden = prevAlertHidden = true;
        setText(hud.arrestInfo, 'Police caught you. Fine: $' + game.busted.fine + '.');
        return;
      }
      if (mode !== 'play') return;
      setText(hud.topCar, game.vehicle ? 'Get out / walk' : 'Board / ride');
      const p = game.player,
        v = game.vehicle,
        o = game.objective(),
        dd = o ? Math.round(PC.dist(p, o)) : 0,
        t = game.clock,
        hh = Math.floor(t);
      const distName = district(p);
      setText(hud.district, distName);
      setText(hud.roadName, distName.toUpperCase());
      setText(
        hud.time,
        String(hh).padStart(2, '0') + ':' + String(Math.floor((t - hh) * 60)).padStart(2, '0')
      );
      const alertHidden = !game.alert;
      if (alertHidden !== prevAlertHidden) {
        prevAlertHidden = alertHidden;
        hud.alertState.hidden = alertHidden;
      }
      if (game.alert)
        setText(
          hud.alertState,
          '★'.repeat(game.alert.level) +
            (game.alert.seen
              ? ' WANTED'
              : ' SEARCHING · ' + Math.ceil(8 - game.alert.unseen) + 's') +
            (game.air ? ' · AIR' : '') +
            (game.marine.length ? ' · MARINE' : '')
        );
      setText(hud.speed, v ? String(Math.round(Math.abs(v.speed) * 3.6)).padStart(3, '0') : 'Foot');
      setText(hud.unit, v ? 'KM/H' : 'ON FOOT');
      setText(
        hud.gear,
        v
          ? Math.abs(v.speed) < 0.35
            ? 'P'
            : v.speed < 0
              ? 'R'
              : 'D'
          : getInput().isSprinting()
            ? 'RUN'
            : 'WALK'
      );
      setText(
        hud.jobType,
        o
          ? o.contract.type.toUpperCase() +
              (game.job.remaining != null ? ' · ' + Math.ceil(game.job.remaining) + ' s' : '')
          : 'JOB BOARD'
      );
      setText(hud.jobTitle, o ? o.action : 'Available jobs');
      setText(
        hud.jobHint,
        o
          ? o.label + ' · ' + dd + ' m'
          : game.done.length + ' / ' + PC.contracts.length + ' complete · Open jobs'
      );
      const isCoarse = coarseQuery.matches,
        use = isCoarse ? 'Use' : 'E',
        entry = isCoarse ? 'Board' : 'F';
      let prompt = '';
      const streetAction = game.prioritizeStreetObjective(o) && o.mode !== 'gate';
      const nearby = !v && !game.room ? game.nearestCar() : null;
      const launch = v?.boat && !v.policeBoat ? game.nearbyPatrolBoat() : null;
      if (streetAction) {
        prompt =
          o.mode === 'foot' && v
            ? 'Step out to ' + o.action.toLowerCase()
            : o.mode === 'boat' && !v?.boat
              ? 'Bring a speedboat'
              : o.mode === 'car' && (!v || v.boat || v.heli)
                ? 'Bring a car to this stop'
                : v && Math.abs(v.speed) > (v.boat ? 2 : 1.7)
                  ? 'Stop at the marker'
                  : '<kbd>' + use + '</kbd> ' + o.action;
      } else if (v && !v.boat && !v.heli && PC.dist(p, PC.garage) <= 10.5)
        prompt = game.canRespray()
          ? '<kbd>' + use + '</kbd> Open paint shop'
          : 'Stop for Palma Auto';
      else if (!v) {
        const film = PC.film.some((f, i) => !game.found.includes(i) && PC.dist(p, f) < 3.5),
          npc = game.nearestPed();
        prompt = film
          ? '<kbd>' + use + '</kbd> Collect film roll'
          : npc
            ? '<kbd>' + use + '</kbd> Talk to ' + npc.name
            : nearby
              ? '<kbd>' +
                entry +
                '</kbd> ' +
                (nearby.a ? 'Take NPC ' + (nearby.bike ? 'motorcycle' : 'car') : 'Board vehicle')
              : '';
      }
      setText(hud.touchBoard, launch ? 'Take boat' : v ? 'Exit' : 'Board');
      const lightsHidden = !v || v.boat || v.heli;
      if (lightsHidden !== prevLightsHidden) {
        prevLightsHidden = lightsHidden;
        hud.touchLights.hidden = lightsHidden;
      }
      const lightsPressed = String(!!v && !v.lightsOff);
      if (lightsPressed !== prevLightsPressed) {
        prevLightsPressed = lightsPressed;
        hud.touchLights.setAttribute('aria-pressed', lightsPressed);
      }
      setText(hud.touchBrake, v ? 'Brake' : 'Sprint');
      const brakeHidden = !!v?.heli;
      if (brakeHidden !== prevBrakeHidden) {
        prevBrakeHidden = brakeHidden;
        hud.touchBrake.hidden = brakeHidden;
      }
      const flying = !!v?.heli;
      if (flying !== prevFlying) {
        prevFlying = flying;
        document.body.classList.toggle('flying', flying);
      }
      if (v?.heli) {
        setText(hud.gear, Math.round(v.alt) + ' m');
        prompt = isCoarse
          ? v.alt > 0.05
            ? 'Lower to land'
            : 'Hold Climb to take off'
          : v.alt > 0.05
            ? 'Space · Climb &nbsp; C · Descend'
            : 'Space · Take off &nbsp; F · Exit';
      }
      if (!streetAction && (launch || (nearby?.boat && nearby === game.nearbyPatrolBoat())))
        prompt = '<kbd>' + entry + '</kbd> Take police launch';
      if (!streetAction && nearby?.heli) prompt = '<kbd>' + entry + '</kbd> Board helicopter';
      const r = game.room || game.entrance();
      if (r && !streetAction) {
        if (game.room) {
          setText(hud.district, r.label);
          setText(hud.roadName, r.label.toUpperCase());
          prompt = game.atHost()
            ? '<kbd>' + use + '</kbd> Talk to ' + r.host
            : game.atExit()
              ? '<kbd>' + use + '</kbd> Exit to street'
              : 'Walk to ' + r.host + ' at the counter';
        } else prompt = '<kbd>' + use + '</kbd> Enter ' + r.label;
      }
      if (prompt !== prevContext) {
        prevContext = prompt;
        hud.context.innerHTML = prompt;
      }
      const n = game.notice;
      if (n && game.time < n.until) {
        const noticeKey = n.title + '\0' + (n.detail || '');
        if (noticeKey !== prevNoticeKey) {
          prevNoticeKey = noticeKey;
          hud.notification.innerHTML = '';
          const b = document.createElement('b');
          b.textContent = n.title;
          hud.notification.append(b);
          if (n.detail) {
            const s = document.createElement('span');
            s.textContent = n.detail;
            hud.notification.append(s);
          }
        }
      } else if (prevNoticeKey !== '') {
        prevNoticeKey = '';
        hud.notification.replaceChildren();
      }
      const waypoint = getWaypoint(),
        dest = o || waypoint,
        point = !game.room && dest && getRenderer().project(dest.x, 3.7, dest.z);
      if (
        point &&
        point.dep < 125 &&
        point.x > 40 &&
        point.x < innerWidth - 45 &&
        point.y > 75 &&
        point.y < innerHeight - 65
      ) {
        if (!prevPinVis) {
          prevPinVis = true;
          hud.pin.style.display = 'block';
        }
        const left = point.x + 'px',
          top = point.y + 'px',
          pinText = (o ? '◆ ' : '● ') + Math.round(PC.dist(p, dest)) + ' m';
        if (left !== prevPinLeft) {
          prevPinLeft = left;
          hud.pin.style.left = left;
        }
        if (top !== prevPinTop) {
          prevPinTop = top;
          hud.pin.style.top = top;
        }
        if (pinText !== prevPinText) {
          prevPinText = pinText;
          hud.pin.textContent = pinText;
        }
      } else if (prevPinVis) {
        prevPinVis = false;
        hud.pin.style.display = 'none';
      }
      if (waypoint && !o && PC.dist(p, waypoint) < 4) {
        setWaypoint(null);
        game.notify('Waypoint reached');
      }
      map.drawMap(hud.mini, false);
    }

    return {
      panel,
      show,
      close,
      updateHud,
    };
  }

  return { createUI };
})();
