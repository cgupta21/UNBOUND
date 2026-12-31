const PCMissions = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const placement = typeof PCPlacement !== 'undefined' ? PCPlacement : require('./placement.js');
  const { stops, rooms, film, dist } = env;

  // --- Mission & Contract Definitions ---

  const roomJobs = rooms.map((r, i) => {
    const target = rooms[i === 0 || i === 4 ? 1 : 0];
    return {
      id: r.job,
      name: [
        'The velvet list',
        'First pressing',
        'Breakfast after dark',
        'Galleria opening night',
        'Arcade sound check',
      ][i],
      type: 'Local favor',
      fee: [240, 300, 160, 360, 400][i],
      desc: r.pitch,
      stages: [
        [target, 'Meet ' + target.host, 'foot'],
        [r, 'Return to ' + r.host, 'foot'],
      ],
    };
  });

  const contracts = [
    ...roomJobs,
    {
      id: 'relay',
      name: 'The midnight broadcast',
      type: 'Radio courier',
      fee: 320,
      desc: 'Meet Frankie for a demo tape, get Paz to record a beach intro, then return the master to Frankie.',
      stages: [
        ['records', 'Meet Frankie for the tape', 'foot'],
        ['beach', 'Record Paz’s introduction', 'foot'],
        ['records', 'Return the master to Frankie', 'foot'],
      ],
    },
    {
      id: 'buoy',
      name: 'The missing buoy',
      type: 'Harbor salvage',
      fee: 390,
      desc: 'Talk to skipper Nell at South Jetty. Pilot a speedboat to the offshore buoy, recover its recorder, then take it back to Nell.',
      stages: [
        [{ x: -38, z: 44, label: 'South Jetty' }, 'Speak to Nell', 'foot'],
        [{ x: -91, z: -65, label: 'Offshore buoy' }, 'Recover the recorder', 'boat'],
        [{ x: -38, z: 44, label: 'South Jetty' }, 'Give Nell the recorder', 'foot'],
      ],
    },
    {
      id: 'fare',
      name: 'Last fare to the club',
      type: 'Passenger',
      fee: 180,
      desc: 'Pick up Sol at the Palma Hotel and drive her to Ocean Club.',
      stages: [
        ['hotel', 'Pick up Sol', 'car'],
        ['club', 'Drop off Sol', 'car'],
      ],
    },
    {
      id: 'vinyl',
      name: 'The vinyl run',
      type: 'Courier',
      fee: 260,
      desc: 'Collect a record crate on foot at Bay Records, then deliver it to Coral Beach.',
      stages: [
        ['records', 'Collect the records', 'foot'],
        ['beach', 'Deliver the records', 'foot'],
      ],
    },
    {
      id: 'rally',
      name: 'Coastline time trial',
      type: 'Time trial',
      fee: 420,
      desc: 'Reach the starting line in a car, then pass four gates in 90 seconds.',
      stages: [
        ['beach', 'Start the time trial', 'car'],
        [{ x: 3.4, z: -63, label: 'Ocean Drive' }, 'Pass gate 1', 'gate'],
        [{ x: 64.5, z: -132.5, label: 'Arts Quarter' }, 'Pass gate 2', 'gate'],
        [{ x: 140, z: -137, label: 'Skyline Avenue' }, 'Pass gate 3', 'gate'],
        ['lookout', 'Cross the finish line', 'gate'],
      ],
    },
  ];

  // --- Mission Lifecycle, Objectives & Progression ---

  function waitAt(g, stop, preferred) {
    g.sol.state = 'host';
    g.sol.waitingAt = stop;
    placement.placePerson(g, g.sol, stop, preferred);
  }
  function startJob(g, id) {
    if (g.job || !contracts.some(c => c.id === id)) return false;
    g.job = { id, stage: 0, remaining: null };
    if (id === 'fare') waitAt(g, stops.hotel);
    g.dirty = true;
    g.notify('Job accepted', objective(g).label);
    return true;
  }

  function objective(g) {
    if (!g.job) return null;
    const c = contracts.find(c => c.id === g.job.id),
      [key, action, mode] = c.stages[g.job.stage];
    return { ...(typeof key === 'string' ? stops[key] : key), action, mode, contract: c };
  }

  function endJob(g) {
    if (g.job?.id === 'fare') {
      const stop = g.job.stage === 2 ? stops.club : stops.hotel;
      waitAt(g, stop);
    }
    g.job = null;
    g.dirty = true;
  }

  function advance(g) {
    const obj = objective(g);
    if (!obj) return false;
    if (obj.room ? g.room?.id !== obj.room || !g.atHost() : !g.atStreetObjective(obj)) return false;
    if ((obj.mode === 'foot') !== !g.vehicle) {
      g.notify(obj.mode === 'foot' ? 'Step out of the car' : 'Bring a car to this stop');
      return false;
    }
    if (obj.mode === 'boat' && !g.vehicle?.boat) {
      g.notify('Bring a boat');
      return false;
    }
    if (obj.mode === 'boat' && Math.abs(g.vehicle.speed) > 2) {
      g.notify('Slow down at the buoy');
      return false;
    }
    if ((obj.mode === 'car' || obj.mode === 'gate') && (g.vehicle?.heli || g.vehicle?.boat)) {
      g.notify('Bring a road vehicle');
      return false;
    }
    if (obj.mode === 'car' && Math.abs(g.vehicle.speed) > 1.7) {
      g.notify('Stop the car');
      return false;
    }
    if (g.job.id === 'fare' && g.job.stage === 1 && g.player.car !== g.job.passengerCar) {
      g.notify('Sol is in your other car', 'Return in the car you used at the hotel.');
      return false;
    }
    const line =
      g.job.id === 'relay'
        ? [
            'Frankie: Get Paz on the intro before the tide comes in.',
            'Paz: That’s the take. Bring it back to Frankie.',
          ][g.job.stage]
        : g.job.id === 'buoy'
          ? 'Nell: Bring the recorder back to the south jetty.'
          : null;
    g.job.stage++;
    g.dirty = true;
    if (g.job.stage === obj.contract.stages.length) {
      g.money += obj.contract.fee;
      if (!g.done.includes(g.job.id)) g.done.push(g.job.id);
      g.notify('Job complete', '+$' + obj.contract.fee + '  ·  ' + obj.contract.name);
      endJob(g);
    } else {
      if (g.job.id === 'fare') {
        g.sol.state = 'riding';
        g.job.passengerCar = g.player.car;
      }
      if (g.job.id === 'rally' && g.job.stage === 1) g.job.remaining = 90;
      g.notify(
        line || (obj.mode === 'gate' ? 'Gate cleared' : 'Objective complete'),
        objective(g).action + ' · ' + objective(g).label
      );
    }
    return true;
  }

  function tickTimer(g, dt, expiredDetail) {
    if (g.job?.remaining == null) return;
    g.job.remaining -= dt;
    if (g.job.remaining <= 0) {
      endJob(g);
      g.notify('Time expired', expiredDetail);
    } else if (!g.inside && g.vehicle && objective(g)?.mode === 'gate') {
      advance(g);
    }
  }

  function collectFilm(g) {
    const i = film.findIndex((f, idx) => !g.found.includes(idx) && dist(f, g.player) < 3.5);
    if (i < 0) return false;
    g.found.push(i);
    g.money += 50;
    g.dirty = true;
    g.notify('Film roll recovered', g.found.length + ' / 5   ·   +$50');
    return true;
  }

  // --- Mission State Serialization & Restoration ---

  // A cancelled first fare has neither a job nor a completion flag. Keep
  // Sol's actual waiting position when it differs from the legacy default.
  function saveHost(g) {
    const { x, z, state } = g.sol;
    const stop = g.done.includes('fare') ? stops.club : stops.hotel;
    if (state !== 'host' || (x === stop.x && z === stop.z)) return;
    // If an entire stop is full, coordinates alone cannot distinguish a
    // cancelled replay from a completed fare. Keep the v1 position fields.
    if (
      g.sol.waitingAt === stops.hotel &&
      stop === stops.club &&
      !placement.nearStop(g.sol, stops.hotel)
    )
      return { x, z, stop: 'hotel' };
    return { x, z };
  }

  function restoreMissions(g, s, carIds) {
    g.done = Array.isArray(s.done)
      ? [...new Set(s.done.filter(id => contracts.some(c => c.id === id)))]
      : [];
    g.found = Array.isArray(s.found)
      ? [...new Set(s.found.filter(i => Number.isInteger(i) && film[i]))]
      : [];
    const j = s.job,
      c = contracts.find(c => c.id === j?.id);
    if (
      c &&
      Number.isInteger(j.stage) &&
      c.stages[j.stage] &&
      (j.id !== 'rally' || j.stage === 0 || (Number.isFinite(j.remaining) && j.remaining > 0))
    ) {
      g.job = {
        id: j.id,
        stage: j.stage,
        remaining: j.id === 'rally' && j.stage > 0 ? Math.min(90, j.remaining) : null,
      };
      if (j.id === 'fare') {
        if (j.stage === 1) {
          const carId = Number.isInteger(j.passengerCar) ? carIds[j.passengerCar] : undefined;
          const ride = g.cars[carId];
          if (ride && !ride.heli && !ride.boat) {
            g.sol.state = 'riding';
            g.job.passengerCar = carId;
          } else {
            g.job.stage = 0;
          }
        }
      }
    }
    // A legacy remote fallback still records a displaced host. Regenerate
    // from the stop instead of treating Sol as fixed on top of a saved hull.
    // With no lifecycle evidence keep the original fixed-host landing rule.
    const host = s.fareHost;
    const completed = g.done.includes('fare'),
      active = g.job?.id === 'fare';
    if (
      g.sol.state === 'host' &&
      (completed || active || (Number.isFinite(host?.x) && Number.isFinite(host.z)))
    ) {
      const replay = placement.nearStop(host, stops.hotel) || host?.stop === 'hotel';
      waitAt(g, completed && !active && !replay ? stops.club : stops.hotel, host);
    }
  }

  return {
    saveHost,
    contracts,
    startJob,
    objective,
    endJob,
    advance,
    tickTimer,
    collectFilm,
    restoreMissions,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCMissions;
